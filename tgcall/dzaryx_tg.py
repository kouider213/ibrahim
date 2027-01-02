"""Dzaryx sur Telegram — vrais appels vocaux + messages, via un compte Telegram (userbot).

- Appel sortant : dès qu'un appel est en attente côté backend (/api/call/pending, ex. outil call_me),
  Dzaryx appelle Kouider/Houari sur Telegram, dit sa phrase d'accueil puis converse.
- Appel entrant : Kouider/Houari appelle le compte Dzaryx → il décroche et converse.
- Messages privés : texte → réponse texte ; vocal → réponse vocale.

Conversation : on enregistre la voix reçue (PCM 16 kHz), détection de fin de phrase par énergie,
puis /api/transcribe → /api/call/turn (cerveau Dzaryx, synchrone) → mp3 rejoué dans l'appel.
"""
import asyncio
import audioop
import base64
import io
import json
import logging
import os
import random
import re
import socket
import subprocess
import tempfile
import time
import wave
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import aiohttp
from pyrogram import Client, enums, filters as pfilters, raw
from pyrogram.types import Message
from pytgcalls import PyTgCalls, filters as cfilters
from pytgcalls.types.raw import AudioParameters, VideoParameters
from pytgcalls.types import (
    CallConfig, ChatUpdate, Device, Direction, ExternalMedia, MediaStream, RecordStream,
    StreamEnded, StreamFrames,
)

from ntgcalls import VideoRotation
from realtime import IN_RATE, OUT_RATE, RealtimeCall, speak
import face
import speaker

HERE = Path(__file__).parent


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1)
            # 20/12 : ce fichier passe AVANT l'environnement de pm2. Un redémarrage lancé depuis le projet avait laissé
            # BACKEND_URL=localhost → messages et appels sur la copie de travail du VPS (mails illisibles) pendant 11 h.
            os.environ[k.strip()] = v.strip().strip('"').strip("'")


load_env(HERE / '.env')

API_ID = int(os.environ['TG_API_ID'])
API_HASH = os.environ['TG_API_HASH']
BACKEND = os.environ.get('BACKEND_URL', 'https://ibrahim-backend-production.up.railway.app').rstrip('/')
TOKEN = os.environ['ACCESS_TOKEN']
# actor → identifiant Telegram (id numérique ou @username)
PEERS = {a: os.environ[f'{a.upper()}_TG'] for a in ('kouider', 'houari') if os.environ.get(f'{a.upper()}_TG')}
POLL_S = float(os.environ.get('POLL_S', '4'))
RETRY_S = float(os.environ.get('RETRY_S', '600'))   # appel manqué → 2e essai 10 min plus tard (une seule fois)
RETRY_TAG = "tu n'avais pas décroché"
# Voix temps réel (OpenAI Realtime) : discussion naturelle. 0 → ancienne chaîne (transcription → Dzaryx → voix).
REALTIME = os.environ.get('REALTIME', '1') == '1'
# « appels claude on » (Telegram) : les appels passent par le cerveau Claude (tous les outils, plus intelligent, un peu plus
# lent et payant) au lieu de la voix gratuite Gemini Live. Sinon Gemini d'abord, et bascule sur Claude s'il bloque (24/10).
CLAUDE_CALLS = HERE / 'cache' / 'claude-calls'
NO_FACE = HERE / 'cache' / 'no-face'          # « visage off » : appels sans le visage animé de Dzaryx
FACE_CALLS_CMD = re.compile(r'^visage\s+(on|off|oui|non)$', re.I)
CLAUDE_CALLS_CMD = re.compile(r'^appels?\s+claude\s+(on|off|oui|non)$', re.I)

SAMPLE_RATE = 16000
SPEECH_RMS = int(os.environ.get('SPEECH_RMS', '600'))   # seuil de voix (PCM 16 bits)
END_SILENCE_S = float(os.environ.get('END_SILENCE_S', '1.1'))  # silence qui termine une phrase (0.7 coupait Kouider en pleine phrase)
MIN_SPEECH_S = 0.35
MAX_UTTERANCE_S = 30

logging.basicConfig(level=logging.INFO, format='%(asctime)s [tg] %(message)s')
log = logging.getLogger('dzaryx-tg')
logging.getLogger('pyrogram').setLevel(logging.WARNING)
if os.environ.get('TG_DEBUG') == '1':   # journaux natifs de la connexion d'appel (ICE/relais) → ntg-debug.log
    _h = logging.FileHandler(HERE / 'ntg-debug.log')
    _h.setFormatter(logging.Formatter('%(asctime)s %(name)s %(message)s'))
    for _n in ('ntgcalls', 'webrtc'):
        logging.getLogger(_n).setLevel(logging.DEBUG)
        logging.getLogger(_n).addHandler(_h)
        logging.getLogger(_n).propagate = False

app = Client('dzaryx', api_id=API_ID, api_hash=API_HASH, workdir=str(HERE))
calls = PyTgCalls(app)


class _RelayOnly:
    """Appels par les relais de Telegram uniquement (18/10 : en direct en IPv6, le téléphone n'envoyait plus que
    des paquets vides → appel muet dans les deux sens ; par relais ça marchait). TG_P2P=1 pour revenir au direct."""
    def __init__(self, binding) -> None:
        self._b = binding

    def __getattr__(self, name: str):
        return getattr(self._b, name)

    def get_protocol(self):
        # TG_VERSIONS=13.0.0,12.0.0 : versions du protocole d'appel annoncées à Telegram (vide = celles de ntgcalls)
        p = self._b.get_protocol()
        want = [v.strip() for v in os.environ.get('TG_VERSIONS', '').split(',') if v.strip()]
        if want:
            p.library_versions = want
        return p

    async def connect_p2p(self, chat_id, servers, versions, p2p_allowed, *rest):
        log.info('connexion appel : versions %s, %d serveurs relais, paramètres %s', versions, len(servers or []), rest[:1])
        return await self._b.connect_p2p(chat_id, servers, versions, False, *rest)


if os.environ.get('TG_P2P', '0') != '1':
    calls._binding = _RelayOnly(calls._binding)
http: aiohttp.ClientSession | None = None

# user_id → actor, résolu au démarrage
peer_actor: dict[int, str] = {}
actor_peer: dict[str, int] = {}


class CallState:
    def __init__(self, actor: str):
        self.actor = actor
        self.speaking_until = 0.0     # Dzaryx parle → on n'écoute pas (pas d'écho)
        self.busy = False             # un tour est en cours de traitement
        self.task: asyncio.Task | None = None
        self.turn_pcm = b''           # voix du tour en cours (si Kouider continue sa phrase → on fusionne)
        self.answered = False         # Dzaryx a commencé à répondre (au-delà du « Mmh »)
        self.rt: RealtimeCall | None = None   # voix temps réel (sinon ancienne chaîne)
        self.outgoing = False         # c'est Dzaryx qui appelle (motif en attente)
        self.greeting = ''            # ce que Dzaryx voulait dire (appel muet raccroché → message écrit)
        self.buf = bytearray()
        self.voiced_s = 0.0
        self.silence_s = 0.0
        self.in_rate = SAMPLE_RATE    # 24 kHz si l'appel a commencé en voix temps réel puis basculé (enregistrement déjà lancé)
        self.rc_state = None
        self.eye_task: asyncio.Task | None = None   # L'ŒIL : regard continu pendant un appel vidéo


EYE_EVERY_S = float(os.environ.get('EYE_EVERY_S', '8'))
EYE_NOTE = ("L'ŒIL est actif : tu vois sa caméra en continu et tu te souviens de tout ce que tu as vu (outil memoire_visuelle "
            "pour « où j'ai posé… », « c'était combien… »). S'il te demande de guetter quelque chose (« préviens-moi si tu vois … »), "
            "utilise memoire_visuelle action=watch.")


async def eye_loop(user_id: int) -> None:
    """L'ŒIL : caméra allumée pendant l'appel → une image toutes les ~8 s au backend (mémoire visuelle). S'il remarque
    quelque chose d'utile (texte étranger, courrier, danger, chose à guetter), Dzaryx le dit de lui-même — seulement
    quand personne ne parle, et seulement à Kouider."""
    noted = False
    while True:
        st = active.get(user_id)
        if not st or not st.rt or st.rt.closed or st.actor != speaker.OWNER:
            return
        rt = st.rt
        jpg = await asyncio.to_thread(rt.snapshot) if rt.who == speaker.OWNER else None
        if jpg:
            try:
                if not noted:
                    noted = True
                    await rt._send({'type': 'conversation.item.create', 'item': {'type': 'message', 'role': 'system',
                                    'content': [{'type': 'input_text', 'text': EYE_NOTE}]}})
                res = await api('/api/call/eye', {'image': jpg}, st.actor, 30)
                say = (res or {}).get('say')
                if say and not rt.responding and not rt.out and not rt.closed:
                    log.info('œil → %s', say[:120])
                    await rt._send({'type': 'response.create', 'response': {'instructions':
                                    f'Tu viens de remarquer ça à sa caméra : dis-le-lui spontanément, en une phrase naturelle et courte : « {say} »'}})
            except Exception as e:
                log.warning('œil: %s', str(e)[:160])
        await asyncio.sleep(EYE_EVERY_S)


# 18/12 15h45 : ntgcalls a planté pile au décroché (SIGSEGV) → appel perdu, aucun message. L'appel en cours est noté sur
# disque ; s'il est encore là au démarrage, c'est que le programme est mort en plein appel → le motif part par écrit.
CALL_MARK = HERE / 'cache' / 'appel-en-cours.json'
CRASH_MAX_AGE_S = 30 * 60


def mark_call(user_id: int, actor: str, greeting: str, outgoing: bool) -> None:
    try:
        CALL_MARK.parent.mkdir(exist_ok=True)
        CALL_MARK.write_text(json.dumps({'uid': user_id, 'actor': actor, 'greeting': greeting, 'outgoing': outgoing, 'at': time.time()}))
    except Exception as e:
        log.warning('appel en cours non noté: %s', e)


class ActiveCalls(dict):
    """Appels en cours : en sortir (raccroché, manqué, erreur) efface aussi la note sur disque."""
    def pop(self, *a):
        CALL_MARK.unlink(missing_ok=True)
        return super().pop(*a)


active: dict[int, CallState] = ActiveCalls()
last_call: dict[int, float] = {}   # user_id → monotonic du dernier appel (entrant ou sortant)
call_ended: dict[int, float] = {}  # user_id → monotonic de la fin du dernier appel
# Recomposer juste après un raccroché fait planter ntgcalls (SIGSEGV le 18/10 : 2e appel 3 s après le 1er).
CALL_GAP_S = float(os.environ.get('CALL_GAP_S', '15'))
ROTATION = {VideoRotation.VIDEO_ROTATION_0: 0, VideoRotation.VIDEO_ROTATION_90: 90,
            VideoRotation.VIDEO_ROTATION_180: 180, VideoRotation.VIDEO_ROTATION_270: 270}


# ── Backend ──────────────────────────────────────────────────────────────────

async def api(path: str, body: dict, actor: str, timeout: float = 90) -> dict:
    assert http is not None
    async with http.post(
        f'{BACKEND}{path}', json={**body, 'actor': actor},
        headers={'Authorization': f'Bearer {TOKEN}'},
        timeout=aiohttp.ClientTimeout(total=timeout),
    ) as r:
        if r.status >= 400:
            raise RuntimeError(f'{path} HTTP {r.status}: {(await r.text())[:200]}')
        return await r.json()


async def backend_back(max_wait: float = 240, need_db: bool = False) -> bool:
    """Attend que le backend réponde de nouveau (redémarrage Railway ~1-2 min) ; need_db : et que sa base réponde aussi."""
    assert http is not None
    end = time.monotonic() + max_wait
    while time.monotonic() < end:
        await asyncio.sleep(10)
        try:
            async with http.get(f'{BACKEND}/health', timeout=aiohttp.ClientTimeout(total=8)) as r:
                if r.status == 200 and (not need_db or (await r.json()).get('apis', {}).get('supabase') != '🔴'):
                    return True
        except Exception:
            pass
    return False


# 28/11 (veille hebdo, idée OpenClaw 2026.10.34 « un message de suite est pris une fois le tour précédent fini ») :
# 2 messages envoyés coup sur coup partaient EN MÊME TEMPS au cerveau → le 2e ne voyait pas la réponse au 1er
# (25/11 6h48 : « je commence à 13h » puis « non, en arrivant au travail à 13h mets-moi le rappel » 23 s après).
# Maintenant un tour à la fois par personne : le suivant attend la fin du précédent (au plus TURN_WAIT_S, puis part quand même).
TURN_WAIT_S = 120
turn_locks: dict[str, asyncio.Lock] = {}


def reply_target(msg: Message) -> dict:
    """27/12 (idée Hermes Agent) : il glisse UN message (Répondre) → son texte part avec la question (backend reply-to.ts)."""
    try:
        r = msg.reply_to_message
        part = getattr(getattr(msg, 'quote', None), 'text', None) or ''
        if not r or getattr(r, 'empty', False):
            return {'replyTo': {'text': str(part), 'mine': False}} if part else {}
        text = r.text or r.caption or ''
        if not text:
            text = ('(une photo)' if r.photo else '(un message vocal)' if r.voice or r.audio else '(une vidéo)' if r.video or r.video_note
                    else f'(le fichier « {r.document.file_name or "?"} »)' if r.document else '')
        if not text:
            return {}
        return {'replyTo': {'text': str(text)[:4000], 'mine': not r.outgoing, 'part': str(part)[:600],
                            'at': int(r.date.timestamp() * 1000) if r.date else 0}}
    except Exception as e:
        log.warning('message cité illisible: %s', e)
        return {}


async def quoted_photo(msg: Message) -> dict:
    """Question posée EN RÉPONSE à une photo (« c'est quoi ce voyant ? ») : la photo repart avec, pas besoin de la renvoyer."""
    r = getattr(msg, 'reply_to_message', None)
    if not r or not getattr(r, 'photo', None) or not re.search(r"\?|\b(quoi|quel(le)?s?|combien|pourquoi|comment|o[uù]|regarde|lis|traduis|analyse|vois)\b", msg.text or '', re.I):
        return {}
    path = None
    try:
        path = await asyncio.wait_for(r.download(file_name=tempfile.mktemp(prefix='dzquo_', suffix='.jpg')), 25)
        return {'image': base64.b64encode(Path(path).read_bytes()).decode(), 'imageMime': 'image/jpeg'}
    except Exception as e:
        log.warning('photo citée: %s', e)
        return {}
    finally:
        if path:
            Path(path).unlink(missing_ok=True)


async def turn_with_resume(msg: Message, body: dict, actor: str, timeout: float = 180) -> dict:
    lock = turn_locks.setdefault(actor, asyncio.Lock())
    got = False
    if lock.locked():
        log.info('tour de %s en attente : le message précédent est encore en cours', actor)
    try:
        await asyncio.wait_for(lock.acquire(), TURN_WAIT_S)
        got = True
    except asyncio.TimeoutError:
        log.warning('tour précédent de %s > %ss → ce message part sans attendre', actor, TURN_WAIT_S)
    try:
        if got:   # l'attente a pu éteindre « en train d'écrire… »
            try:
                await app.send_chat_action(msg.chat.id, enums.ChatAction.TYPING)
            except Exception:
                pass
        return await _turn_with_resume(msg, body, actor, timeout)
    finally:
        if got:
            lock.release()


async def _turn_with_resume(msg: Message, body: dict, actor: str, timeout: float = 180) -> dict:
    """04/11 10h57 : sa question est morte dans un redémarrage Railway (502) et il a dû la renvoyer lui-même.
    Maintenant : 502/503/504 ou connexion coupée → on attend le serveur et on renvoie la MÊME question (même turnId :
    si l'ancien serveur avait déjà répondu, le backend redonne cette réponse, jamais de doublon)."""
    body = {'turnId': f'tg:{msg.chat.id}:{msg.id}', **reply_target(msg), **body}   # message corrigé : son propre turnId (…:e<heure>)
    # 30/11 (idée Limova « sablier ») : Telegram éteint « en train d'écrire… » après 5 s → pendant un tour de 30 s il
    # croyait que Dzaryx ne faisait rien. On le relance toutes les 4 s jusqu'à la réponse.
    async def _keep_typing():
        while True:
            await asyncio.sleep(4)
            try:
                await app.send_chat_action(msg.chat.id, enums.ChatAction.TYPING)
            except Exception:
                pass
    typing = asyncio.create_task(_keep_typing())
    try:
        return await api('/api/call/turn', body, actor, timeout)
    except asyncio.TimeoutError:
        # 23/11 17h50 : cerveau gratuit saturé → réponse prête 28 s après l'abandon, jamais envoyée.
        # Le tour continue côté serveur : on va chercher sa réponse au lieu de lui dire « renvoie ».
        log.warning('tour long (> %ss) → j\'attends la réponse du serveur', timeout)
        try:
            await msg.reply_text('⏳ Les cerveaux gratuits sont lents là, je réfléchis encore — ma réponse arrive.')
        except Exception:
            pass
        for _ in range(36):   # jusqu'à 6 min de plus
            await asyncio.sleep(10)
            try:
                res = await api('/api/call/turn-result', {'turnId': body['turnId']}, actor, 15)
            except Exception:
                continue
            if res.get('done'):
                return res
            await app.send_chat_action(msg.chat.id, enums.ChatAction.TYPING)
        raise
    except (RuntimeError, aiohttp.ClientConnectionError, aiohttp.ServerDisconnectedError) as e:
        if isinstance(e, RuntimeError) and not any(f'HTTP {c}' in str(e) for c in (502, 503, 504)):
            raise
        log.warning('tour coupé (%s) → reprise automatique dès que le serveur revient', e)
        db = 'DB_DOWN' in str(e)   # 21/12 : base coupée → rien n'a été traité, le même message repart à son retour (15 min max)
        try:
            await msg.reply_text('⏳ Ma mémoire est coupée quelques minutes. Je garde ton message et je te réponds dès qu\'elle revient, pas besoin de le renvoyer.' if db else
                                 '🔄 Le serveur redémarre (mise à jour). Je garde ta question et je te réponds dès qu\'il revient.')
        except Exception:
            pass
        end = time.monotonic() + (900 if db else 240)
        while True:
            if not await backend_back(max(10, end - time.monotonic()), db):
                raise
            await app.send_chat_action(msg.chat.id, enums.ChatAction.TYPING)
            try:
                return await api('/api/call/turn', body, actor, timeout)
            except RuntimeError as again:
                if 'DB_DOWN' not in str(again) or time.monotonic() >= end:
                    raise
                db = True
    finally:
        typing.cancel()


async def api_stream(path: str, body: dict, actor: str, timeout: float = 90):
    """NDJSON : rend chaque ligne dès qu'elle arrive (1re phrase de Dzaryx avant la suite)."""
    assert http is not None
    async with http.post(
        f'{BACKEND}{path}', json={**body, 'actor': actor},
        headers={'Authorization': f'Bearer {TOKEN}'},
        timeout=aiohttp.ClientTimeout(total=timeout),
    ) as r:
        if r.status >= 400:
            raise RuntimeError(f'{path} HTTP {r.status}: {(await r.text())[:200]}')
        async for line in r.content:
            if line.strip():
                yield json.loads(line)


# Petits « Mmh… » joués dès la fin de ta phrase : on sait tout de suite qu'il a entendu,
# pendant qu'il transcrit / réfléchit / génère la voix. Générés une fois via /api/tts.
FILLERS = ['Mmh…', 'Je regarde.', 'Ok, attends.', 'Deux secondes.']
LONG_FILLERS = ['Je cherche, deux secondes.', 'Je regarde ça, un instant.']   # si la réponse tarde (> 3,5 s)
LONG_WAIT_S = 3.5
FILLER_DIR = HERE / 'fillers'


async def ensure_fillers() -> None:
    FILLER_DIR.mkdir(exist_ok=True)
    for i, text in enumerate(FILLERS + LONG_FILLERS):
        f = FILLER_DIR / (f'{i}.mp3' if i < len(FILLERS) else f'long{i - len(FILLERS)}.mp3')
        if f.exists():
            continue
        try:
            res = await api('/api/tts', {'text': text}, 'kouider', 30)
            f.write_bytes(base64.b64decode(res['audio']))
        except Exception as e:
            log.warning('filler %r: %s', text, e)


async def play_filler(user_id: int, long: bool = False) -> None:
    files = list(FILLER_DIR.glob('long*.mp3' if long else '[0-9]*.mp3'))
    if not files:
        return
    try:
        await calls.play(user_id, MediaStream(str(random.choice(files)), AudioParameters(48000, 1),
                                              video_flags=MediaStream.Flags.IGNORE))
    except Exception as e:
        log.warning('filler: %s', e)


def pcm_to_wav(pcm: bytes) -> bytes:
    out = io.BytesIO()
    with wave.open(out, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm)
    return out.getvalue()


def save_mp3(b64: str) -> str:
    f = tempfile.NamedTemporaryFile(prefix='dz_', suffix='.mp3', delete=False)
    f.write(base64.b64decode(b64))
    f.close()
    return f.name


def concat_mp3(paths: list[str]) -> str:
    """Plusieurs phrases → un seul fichier : un seul flux joué, donc pas de blanc entre les phrases."""
    if len(paths) == 1:
        return paths[0]
    out = tempfile.NamedTemporaryFile(prefix='dzc_', suffix='.wav', delete=False).name
    try:
        ins = [a for p in paths for a in ('-i', p)]
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *ins, '-filter_complex',
                        f'concat=n={len(paths)}:v=0:a=1', '-ar', '48000', '-ac', '1', out],
                       check=True, timeout=10)
        return out
    except Exception as e:
        log.warning('concat: %s', e)
        return paths[0]


def mp3_duration(path: str) -> float:
    try:
        out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                              '-of', 'csv=p=0', path], capture_output=True, text=True, timeout=10)
        return float(out.stdout.strip())
    except Exception:
        return 5.0


# ── Appel : parler / écouter ─────────────────────────────────────────────────

async def say(user_id: int, audio_b64: str | None, first: bool = False, path: str | None = None) -> None:
    st = active.get(user_id)
    if (not audio_b64 and not path) or st is None:
        return
    path = path or save_mp3(audio_b64)
    st.speaking_until = time.monotonic() + mp3_duration(path) + 0.4
    stream = MediaStream(path, AudioParameters(48000, 1), video_flags=MediaStream.Flags.IGNORE)
    if first:
        # Lance (ou décroche) l'appel avec la phrase d'accueil, puis on écoute.
        await calls.play(user_id, stream, CallConfig(timeout=45))
        st.speaking_until = time.monotonic() + mp3_duration(path) + 0.4
        await calls.record(user_id, RecordStream(True, AudioParameters(SAMPLE_RATE, 1)))
    else:
        log.info('lecture réponse (%.1fs)', mp3_duration(path))
        await calls.play(user_id, stream)
        log.info('lecture lancée')


async def handle_utterance(user_id: int, pcm: bytes) -> None:
    st = active.get(user_id)
    if st is None:
        return
    st.busy = True
    st.answered = False
    st.turn_pcm = pcm
    t0 = time.monotonic()
    try:
        await play_filler(user_id)
        wav_b64 = base64.b64encode(pcm_to_wav(pcm)).decode()
        tr = await api('/api/transcribe', {'audio': wav_b64, 'mimeType': 'audio/wav', 'provider': 'fast'},
                       st.actor, 40)
        text = (tr.get('text') or '').strip()
        log.info('%s a dit: %r', st.actor, text)
        if not text:
            return
        t1 = time.monotonic()

        # Les phrases arrivent en flux : la 1re est jouée tout de suite, les suivantes sont mises de côté
        # pendant qu'elle se joue, puis jouées ENSEMBLE (un seul fichier → pas de trou entre les phrases).
        queue: asyncio.Queue = asyncio.Queue()

        async def reader() -> None:
            try:
                async for part in api_stream('/api/call/turn', {'message': text, 'stream': True}, st.actor):
                    if part.get('audio'):
                        await queue.put(part)
            except Exception as e:
                log.error('réponse en flux: %s', e)
            finally:
                await queue.put(None)

        rtask = asyncio.create_task(reader())
        try:
            try:
                part = await asyncio.wait_for(queue.get(), LONG_WAIT_S)
            except asyncio.TimeoutError:
                await play_filler(user_id, long=True)       # « Je cherche, deux secondes. » : la ligne n'est pas morte
                part = await queue.get()
            if part is None:
                return
            log.info('Dzaryx (stt %.1fs, 1re phrase %.1fs): %r', t1 - t0, time.monotonic() - t1,
                     (part.get('text') or '')[:120])
            st.answered = True
            await say(user_id, part['audio'])
            done = False
            while not done:
                wait = st.speaking_until - 0.4 - time.monotonic()
                if wait > 0:
                    await asyncio.sleep(wait)
                if active.get(user_id) is not st:
                    return
                paths: list[str] = []
                nxt = await queue.get()                   # attend au moins la phrase suivante
                while nxt is not None:
                    paths.append(save_mp3(nxt['audio']))
                    if queue.empty():
                        break
                    nxt = queue.get_nowait()
                if nxt is None:
                    done = True
                if paths:
                    await say(user_id, None, path=concat_mp3(paths))
        finally:
            rtask.cancel()
    except asyncio.CancelledError:
        log.info('tour annulé : Kouider continuait sa phrase')
        raise
    except Exception as e:
        log.error('tour échoué: %s', e)
    finally:
        if st.task is asyncio.current_task():
            st.busy = False


def start_turn(user_id: int, pcm: bytes) -> None:
    st = active.get(user_id)
    if st is None:
        return
    st.task = asyncio.create_task(handle_utterance(user_id, pcm))


@calls.on_update(cfilters.stream_frame(Direction.INCOMING))
async def on_frames(_, update: StreamFrames) -> None:
    st = active.get(update.chat_id)
    if update.device == Device.CAMERA:       # appel vidéo : on garde la dernière image
        if st is not None and st.rt is not None and update.frames:
            fr = update.frames[-1]
            st.rt.feed_video(fr.frame, fr.info.width, fr.info.height, ROTATION.get(fr.info.rotation, 0))
            if st.eye_task is None and st.actor == speaker.OWNER:
                st.eye_task = asyncio.create_task(eye_loop(update.chat_id))
        return
    if update.device == Device.SCREEN:
        return
    if st is not None and st.rt is not None:
        for fr in update.frames:
            st.rt.feed(fr.frame)
        return
    # On écoute aussi pendant que Dzaryx réfléchit (avant sa réponse) : si Kouider reprend sa phrase,
    # on annule le tour en cours et on repart avec toute la phrase. Pendant qu'il parle : pas d'écoute (écho).
    if st is None or (st.busy and st.answered) or time.monotonic() < st.speaking_until:
        if st is not None:
            st.buf.clear(); st.voiced_s = 0.0; st.silence_s = 0.0
        return
    for fr in update.frames:
        data = fr.frame
        if st.in_rate != SAMPLE_RATE and data:
            data, st.rc_state = audioop.ratecv(data, 2, 1, st.in_rate, SAMPLE_RATE, st.rc_state)
        dur = len(data) / (2 * SAMPLE_RATE)
        rms = audioop.rms(data, 2) if data else 0
        if rms >= SPEECH_RMS:
            st.voiced_s += dur
            st.silence_s = 0.0
            st.buf.extend(data)
        elif st.buf:
            st.silence_s += dur
            st.buf.extend(data)
        total = len(st.buf) / (2 * SAMPLE_RATE)
        if st.buf and (st.silence_s >= END_SILENCE_S or total >= MAX_UTTERANCE_S):
            pcm = bytes(st.buf)
            enough = st.voiced_s >= MIN_SPEECH_S
            st.buf.clear(); st.voiced_s = 0.0; st.silence_s = 0.0
            if enough:
                if st.busy and not st.answered and st.task and not st.task.done():
                    st.task.cancel()
                    pcm = st.turn_pcm + pcm
                    log.info('Kouider continue sa phrase → je fusionne et je relance')
                start_turn(update.chat_id, pcm)
            return


@calls.on_update(cfilters.chat_update(ChatUpdate.Status.INCOMING_CALL))
async def on_incoming(_, update: ChatUpdate) -> None:
    actor = peer_actor.get(update.chat_id)
    if actor is None:
        log.info('appel entrant ignoré de %s (inconnu)', update.chat_id)
        return
    await start_call(actor, update.chat_id)


@calls.on_update(cfilters.chat_update(ChatUpdate.Status.LEFT_CALL))
async def on_left(_, update: ChatUpdate) -> None:
    st = active.pop(update.chat_id, None)
    call_ended[update.chat_id] = time.monotonic()
    if not active:
        asyncio.create_task(tg_live(False))
    if st:
        if st.rt:
            await st.rt.close()
            asyncio.create_task(remember_call(update.chat_id, st.actor, st.rt))
            # Raccroché avant le contrôle des 12 s (23/10 15h : 10 s de silence total) → même traitement qu'un appel muet
            if st.outgoing and st.rt.rms_max == 0 and st.rt.n_in >= 200:
                log.warning('appel MUET raccroché par %s : %d tranches, volume 0 → j\'écris', st.actor, st.rt.n_in)
                asyncio.create_task(missed_call(st.actor, update.chat_id, st.greeting, None, why='muet', tip=MUTE_TIP))
            # 06/12 : décroché, son OK, mais Dzaryx n'a rien dit avant qu'il raccroche → il n'a rien entendu du motif :
            # motif écrit + gardé pour son prochain appel (sinon son rappel tombait sur un autre sujet)
            elif st.outgoing and st.rt.n_voiced == 0 and st.rt.n_in >= 200:
                log.warning('appel raccroché sans que Dzaryx ait parlé → motif écrit et gardé')
                asyncio.create_task(missed_call(st.actor, update.chat_id, st.greeting, None, why='muet'))
        log.info('appel terminé avec %s', update.chat_id)


async def remember_call(user_id: int, actor: str, rt: RealtimeCall) -> None:
    """Mémoire des appels : résumé + choses à faire gardés par Dzaryx, et envoyés en message Telegram."""
    try:
        await asyncio.to_thread(rt.learn_at_end)
    except Exception as e:
        log.warning('apprentissage de la voix: %s', e)
    if any(l['role'] == 'user' for l in rt.lines):
        asyncio.create_task(call_event('ok'))
    if not rt.lines:
        return
    try:
        # toolsTracked : les outils lancés sont dans rt.lines (role 'tool') → le résumé repère les « c'est noté » sans outil
        res = await api('/api/call/summary', {'lines': rt.lines, 'durationS': time.monotonic() - rt.started,
                                              'toolsTracked': True}, actor, 60)
        mem = res.get('memory')
        if not mem:
            log.info('appel sans rien à retenir')
            return
        if mem.get('quiet'):   # appel resté sans réponse claire : motif gardé pour son prochain appel, pas de message
            log.info('appel sans réponse claire → motif gardé pour le prochain appel')
            return
        text = f"📞 Résumé de l'appel\n{mem['summary']}"
        if mem.get('todos'):
            text += '\n\nÀ faire :\n' + '\n'.join(f'• {t}' for t in mem['todos'])
        if mem.get('unverified'):
            text += ('\n\n⚠️ À vérifier (dit au téléphone, mais aucun outil ne l\'a fait) :\n'
                     + '\n'.join(f'• {t}' for t in mem['unverified'])
                     + '\nRedis-le-moi par écrit si tu le veux vraiment.')
        await app.send_message(user_id, text)
        log.info('appel retenu : %r', mem['summary'][:120])
    except Exception as e:
        log.error('mémoire de l\'appel: %s', e)


@calls.on_update(cfilters.stream_end())
async def on_end(_, update: StreamEnded) -> None:
    st = active.get(update.chat_id)
    log.info('fin de flux %s %s', update.stream_type, update.device)
    if st:
        st.speaking_until = min(st.speaking_until, time.monotonic() + 0.3)


async def hung_up_early(actor: str, user_id: int, st: CallState, ans: dict) -> bool:
    """Il a raccroché pendant que la voix se préparait : surtout ne pas composer. 20/12 12h11 : Dzaryx le rappelait au moment
    où il rappelait lui-même → « occupé », et il devait s'y reprendre à deux fois."""
    if active.get(user_id) is st:
        return False
    log.info('%s a raccroché avant la réponse → je ne compose pas', actor)
    if ans.get('incoming'):                # le motif en attente vient d'être retiré du serveur : il le reçoit par écrit
        await missed_call(actor, user_id, ans.get('text') or '', None, why='muet')
    return True


async def start_call(actor: str, user_id: int) -> None:
    if user_id in active:
        return
    last_call[user_id] = time.monotonic()
    st = active[user_id] = CallState(actor)
    asyncio.create_task(tg_live(True))
    if REALTIME and not CLAUDE_CALLS.exists() and await start_realtime(actor, user_id):
        return
    ans: dict | None = None
    try:
        # answer = phrase d'accueil (motif de l'appel en attente, sinon "je t'écoute") + retire l'attente
        ans = await api('/api/call/answer', {}, actor)
        log.info('appel %s → %r', actor, ans.get('text'))
        if await hung_up_early(actor, user_id, st, ans):
            return
        mark_call(user_id, actor, ans.get('text') or '', bool(ans.get('incoming')))
        await say(user_id, ans.get('audio'), first=True)
    except Exception as e:
        log.error('appel %s impossible: %s', actor, e)
        mine = active.get(user_id) is st      # sinon un autre appel a déjà commencé : on n'y touche pas
        if mine:
            active.pop(user_id, None)
        if ans and ans.get('incoming'):
            await missed_call(actor, user_id, ans.get('text') or '', e)
        if not mine:
            return
        try:
            await calls.leave_call(user_id)
        except Exception:
            pass


async def call_event(kind: str) -> None:
    """Santé des appels (bilan du matin) : ok / muet / manque / bascule (voix gratuite bloquée → Claude)."""
    try:
        await api('/api/call/health-event', {'kind': kind}, 'kouider', 10)
    except Exception as e:
        log.warning('santé des appels: %s', e)


async def tg_live(live: bool) -> None:
    """Appel Telegram en cours : l'app Dzaryx de l'iPhone lâche son micro (sinon Telegram n'envoie que du silence)."""
    try:
        await api('/api/call/tg-live', {'live': live}, 'kouider', 10)
    except Exception as e:
        log.warning('tg-live: %s', e)


async def missed_call(actor: str, user_id: int, reason: str, err: Exception | None, why: str = '', tip: str = '') -> None:
    """Kouider n'a pas décroché : il reçoit par écrit ce que Dzaryx voulait lui dire. Pas décroché / refusé → « ne pas
    déranger » côté serveur (hold) : plus d'appel ni de message tant qu'il n'a pas répondu (Kouider 20/10). Son muet → 2e essai."""
    why = why or ('occupé' if 'Busy' in type(err).__name__ else 'pas de réponse')
    asyncio.create_task(call_event('muet' if why == 'muet' else 'manque'))
    hold = False
    try:   # gardé pour son prochain appel (« avant tout, j'ai des choses pour toi »), retiré si le 2e essai passe
        hold = bool((await api('/api/call/missed', {'reason': strip_greeting(reason), 'why': why}, actor, 15)).get('hold'))
    except Exception as e:
        log.warning('boîte des appels: %s', e)
    retry = not hold and RETRY_TAG not in reason          # un seul nouvel essai, jamais en boucle
    try:
        if hold:
            later = ("🔕 Je n'insiste pas : silence pendant 1 h (ou jusqu'à ton message), puis je t'envoie ce que j'avais pour toi.\n"
                     "Si tu es pris plus longtemps, dis-moi à partir de quelle heure je peux te rappeler (ex. « dispo à 15h »).")
        else:
            later = (f'Je réessaie dans {int(RETRY_S // 60)} min, ou rappelle-moi quand tu veux.'
                     if retry else 'Rappelle-moi quand tu veux.')
        await app.send_message(user_id, f'📞 Appel manqué ({why}). Je voulais te dire :\n{strip_greeting(reason)}\n\n{tip}{later}')
        log.info('appel manqué → message envoyé%s', ' (ne pas déranger)' if hold else '')
    except Exception as e:
        log.error('message appel manqué: %s', e)
    if retry:
        asyncio.create_task(retry_call(actor, user_id, reason))


def strip_greeting(greeting: str) -> str:
    """« Allô Kouider, c'est Dzaryx. Je te rappelle, tu n'avais pas décroché. X » → « X »."""
    s = re.sub(r"^Allô [^,]+, c'est Dzaryx\.\s*", '', greeting).strip()
    s = re.sub(r"^Je te rappelle, tu n'avais pas décroché\.\s*", '', s).strip()
    return s or greeting


async def retry_call(actor: str, user_id: int, greeting: str) -> None:
    """2e essai, sauf si on s'est parlé entre-temps (il a rappelé, ou un autre appel a eu lieu)."""
    missed_at = time.monotonic()
    await asyncio.sleep(RETRY_S)
    if user_id in active or last_call.get(user_id, 0) > missed_at:
        log.info("2e essai annulé : on s'est parlé entre-temps")
        return
    reason = strip_greeting(greeting)
    try:
        await api('/api/call/retry', {'reason': reason}, actor)
        log.info('2e essai lancé pour %s', actor)
    except Exception as e:
        log.error('2e essai: %s', e)


def call_tools(user_id: int) -> dict:
    """Outils de la voix temps réel exécutés ici : message écrit et raccrocher."""
    async def send_text_to_me(args: dict) -> tuple[str, bool]:
        text = (args.get('text') or '').strip()
        if not text:
            return 'Texte vide, rien envoyé.', True
        await app.send_message(user_id, text)
        return '✅ Envoyé sur Telegram.', True

    async def end_call(_: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        # 31/10 12h56 : Kouider appelle, rien de lui n'est transcrit, Gemini imagine « sa femme a décroché » et raccroche.
        # Il ne raccroche jamais sur quelqu'un dont il n'a compris aucune phrase.
        if st and st.rt and not any(l['role'] == 'user' for l in st.rt.lines):
            return ('PAS RACCROCHÉ : tu n\'as encore compris aucune phrase de lui (ligne ou bruit). Ne raccroche pas : '
                    'dis « je t\'entends mal, tu peux répéter ? » et attends.'), True
        asyncio.create_task(hang_up(user_id))
        return 'Raccroché.', False

    async def look(_: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        if st and st.rt and await st.rt.show_camera(force=True):
            return 'Image de la caméra ajoutée : décris ce que tu vois.', True
        return 'Caméra coupée : aucune image. Demande-lui d\'activer la vidéo dans Telegram.', True

    async def pc_look(_: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        if not st or not st.rt:
            return 'Vue du PC indisponible.', True
        res = await api('/api/call/pc-look', {}, st.actor, 30)
        if not res.get('ok') or not res.get('image'):
            return f"Je ne vois pas l'écran du PC : {res.get('error') or 'capture impossible'}.", True
        await st.rt.show_image(res['image'])
        return "Image de l'écran du PC ajoutée : décris ce que tu vois (fenêtres, textes lisibles), sans inventer.", True

    async def whatsapp_link(args: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        actor = st.actor if st else 'kouider'
        res = await api('/api/call/tool', {'name': 'whatsapp_link', 'input': args}, actor, 20)
        if not res.get('ok') or not res.get('link'):
            return res.get('text') or 'Lien impossible.', True
        await app.send_message(user_id, f"💬 WhatsApp pour {res.get('client')} — appuie pour envoyer :\n\n"
                                        f"{args.get('message', '').strip()}\n\n👉 {res['link']}",
                               disable_web_page_preview=True)
        return f"✅ Lien WhatsApp pour {res.get('client')} envoyé à Kouider sur Telegram. Il n'a plus qu'à appuyer.", True

    async def send_contract(args: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        actor = st.actor if st else 'kouider'
        res = await api('/api/call/tool', {'name': 'send_contract', 'input': args}, actor, 30)
        if not res.get('ok') or not res.get('link'):
            return res.get('text') or 'Contrat impossible.', True
        await app.send_message(user_id, f"✍️ Contrat à signer pour {res.get('client')} — appuie pour l'envoyer sur WhatsApp :\n\n"
                                        f"{res.get('message', '')}\n\n👉 {res['link']}",
                               disable_web_page_preview=True)
        return f"✅ Lien WhatsApp du contrat pour {res.get('client')} envoyé à Kouider sur Telegram. Il n'a plus qu'à appuyer.", True

    async def interpreter(args: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        if not st or not st.rt:
            return 'Mode interprète indisponible.', True
        log.info('interprète %s (%s)', 'ON' if args.get('on') else 'OFF', args.get('language', ''))
        return await st.rt.set_interpreter(bool(args.get('on')), str(args.get('language') or '')), True

    async def call_back_later(args: dict) -> tuple[str, bool]:
        """Quelqu'un d'autre a décroché : on rappelle Kouider plus tard avec le VRAI motif (jamais dit à la personne)."""
        st = active.get(user_id)
        if st and not st.outgoing:   # c'est LUI qui appelle : personne d'autre « n'a décroché » (31/10 12h56)
            return ('REFUSÉ : c\'est Kouider qui t\'appelle lui-même depuis son Telegram, personne d\'autre n\'a décroché. '
                    'Ne raccroche pas : demande-lui ce qu\'il veut (« je t\'écoute, vas-y »).'), True
        held = strip_greeting(st.rt.held_greeting) if st and st.rt and st.rt.held_greeting else ''
        who = (args.get('who_answered') or '').strip()
        reason = held or 'Je te rappelle comme prévu.'
        if who:
            reason = f"{who} m'a dit que tu serais là. {reason}"
        inp = {k: args[k] for k in ('delay_minutes', 'at_time', 'at_date') if args.get(k)}
        if not inp:
            return 'Il me faut une heure ou un délai (« vers 18h », « dans une heure »). Demande-le gentiment.', True
        res = await api('/api/call/tool', {'name': 'call_me', 'input': {**inp, 'reason': reason}}, st.actor if st else 'kouider', 20)
        return (res.get('text') or 'Rappel programmé.') + ' Dis simplement que tu rappelleras Kouider à ce moment-là, sans dire pourquoi.', True

    async def leave_message(args: dict) -> tuple[str, bool]:
        text = (args.get('text') or '').strip()
        if not text:
            return 'Message vide.', True
        frm = (args.get('from') or '').strip() or 'quelqu\'un'
        await app.send_message(user_id, f'📝 Message de {frm} (au téléphone avec Dzaryx) :\n{text}')
        return '✅ Message transmis à Kouider par écrit.', True

    async def learn_voice(args: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        return (await st.rt.learn_voice(str(args.get('name') or '')) if st and st.rt else 'Indisponible.'), True

    async def verify_code(args: dict) -> tuple[str, bool]:
        st = active.get(user_id)
        if not st or not st.rt:
            return 'Indisponible.', True
        out = await st.rt.verify_code(str(args.get('code') or ''))
        return out, not out.startswith('✅')   # code bon → la bascule relance elle-même la parole

    return {'send_text_to_me': send_text_to_me, 'end_call': end_call, 'look': look, 'pc_look': pc_look,
            'whatsapp_link': whatsapp_link, 'send_contract': send_contract, 'interpreter': interpreter,
            'call_back_later': call_back_later, 'leave_message': leave_message, 'learn_voice': learn_voice,
            'verify_code': verify_code}


async def hang_up(user_id: int) -> None:
    st = active.get(user_id)
    if st and st.rt:
        await st.rt.wait_silent()          # finir son « au revoir »
    st = active.pop(user_id, None)
    call_ended[user_id] = time.monotonic()
    if not active:
        asyncio.create_task(tg_live(False))
    try:
        await calls.leave_call(user_id)
    except Exception as e:
        log.warning('raccrocher: %s', e)
    if st and st.rt:
        await st.rt.close()
        asyncio.create_task(remember_call(user_id, st.actor, st.rt))
    log.info('Dzaryx a raccroché')


async def start_realtime(actor: str, user_id: int) -> bool:
    """Appel en voix temps réel. False → on bascule sur l'ancienne chaîne."""
    st = active[user_id]
    assert http is not None
    rt = RealtimeCall(calls, http, api, user_id, actor, call_tools(user_id))
    try:
        # connexion OpenAI pendant que le téléphone sonne
        ans, _ = await asyncio.gather(api('/api/call/answer', {'noAudio': True}, actor), rt.connect())
    except Exception as e:
        log.error('voix temps réel indisponible (%s) → ancienne voix', e)
        await rt.close()
        return active.get(user_id) is not st      # raccroché entre-temps : rien à basculer sur l'ancienne voix
    if await hung_up_early(actor, user_id, st, ans):
        await rt.close()
        return True
    st.rt = rt
    rt.on_stall = lambda why: switch_to_claude(user_id, rt, why)
    rt.send_text = lambda text: app.send_message(user_id, text[:4000])
    st.outgoing = bool(ans.get('incoming'))   # Dzaryx appelle (motif en attente) ≠ Kouider qui appelle
    greeting = ans.get('text') or 'Oui, je t\'écoute.'
    log.info('appel %s (temps réel) → %r', actor, greeting)
    st.greeting = greeting
    mark_call(user_id, actor, greeting, st.outgoing)
    try:
        # Le visage animé de Dzaryx passe par la « caméra » (« visage off » sur Telegram pour revenir au son seul)
        rt.show_face = False   # visage retiré (Kouider 27/10 : « il va nous servir à rien »)
        if rt.show_face:
            from avatar_cute import FPS, H, W
            stream = MediaStream(ExternalMedia.AUDIO | ExternalMedia.VIDEO, AudioParameters(OUT_RATE, 1),
                                 VideoParameters(W, H, FPS, False))
        else:
            stream = MediaStream(ExternalMedia.AUDIO, AudioParameters(OUT_RATE, 1), video_flags=MediaStream.Flags.IGNORE)
        try:
            await calls.play(user_id, stream, CallConfig(timeout=45))
        except Exception as e:
            if not rt.show_face:
                raise
            log.warning('appel avec visage refusé (%s) → son seul', e)   # jamais d'appel perdu à cause de la vidéo
            rt.show_face = False
            await calls.play(user_id, MediaStream(ExternalMedia.AUDIO, AudioParameters(OUT_RATE, 1),
                                                  video_flags=MediaStream.Flags.IGNORE), CallConfig(timeout=45))
        await calls.record(user_id, RecordStream(True, AudioParameters(IN_RATE, 1), camera=os.environ.get('TG_CAMERA', '1') == '1'))
        rt.start_audio()
        await rt.greet(greeting, st.outgoing)
        asyncio.create_task(mute_guard(actor, user_id, rt, greeting, st.outgoing))
        asyncio.create_task(greet_guard(user_id, rt, greeting))
    except Exception as e:
        log.error('appel %s impossible: %s', actor, e)
        await rt.close()
        mine = active.get(user_id) is st
        if mine:
            active.pop(user_id, None)
        if st.outgoing:
            await missed_call(actor, user_id, greeting, e)
        if not mine:                              # un nouvel appel est déjà en ligne : ne pas le couper
            return True
        try:
            await calls.leave_call(user_id)
        except Exception:
            pass
    return True


MUTE_CHECK_S = float(os.environ.get('MUTE_CHECK_S', '12'))
MUTE_TIP = ('🔇 L\'appel était muet : ton téléphone n\'envoyait aucun son (micro/haut-parleur bloqués côté iPhone). '
            'Ferme l\'app Dzaryx (et toute app qui utilise le micro), vérifie le Bluetooth, puis rappelle-moi.\n\n')


GREET_WAIT_S = float(os.environ.get('GREET_WAIT_S', '6'))


async def greet_guard(user_id: int, rt: RealtimeCall, greeting: str) -> None:
    """06/12 18h00 : appel de la revue de vie décroché, Gemini n'a JAMAIS dit l'accueil (0 tranche de voix en 14 s),
    Kouider a dit « Allô. » puis raccroché. Si la voix temps réel n'a rien dit 6 s après le décroché, l'appel passe
    sur l'ancienne chaîne et l'accueil est dit par la voix de secours."""
    await asyncio.sleep(GREET_WAIT_S)
    st = active.get(user_id)
    if st is None or st.rt is not rt or rt.closed or rt.n_voiced or rt.responding:
        return
    log.warning('accueil muet (%.0f s sans voix de Gemini) → voix de secours', GREET_WAIT_S)
    await switch_to_claude(user_id, rt, 'accueil muet', phrase=greeting)


async def switch_to_claude(user_id: int, rt: RealtimeCall, why: str, phrase: str | None = None) -> None:
    """La voix temps réel (Gemini) ne répond plus en plein appel : l'appel continue sur l'ancienne chaîne
    (transcription → cerveau Claude avec tous ses outils → voix), au lieu de laisser Kouider parler dans le vide."""
    st = active.get(user_id)
    if st is None or st.rt is not rt:
        return
    log.warning('appel %s : voix temps réel %s → je passe sur le cerveau Claude', st.actor, why)
    asyncio.create_task(call_event('bascule'))
    st.rt = None
    st.in_rate, st.rc_state = IN_RATE, None
    await rt.close()
    asyncio.create_task(remember_call(user_id, st.actor, rt))
    try:
        tts = await api('/api/tts', {'text': phrase or 'Pardon, je t\'entendais mal. C\'est bon, je t\'écoute : tu peux répéter ?'}, st.actor, 30)
        await say(user_id, tts.get('audio'))
    except Exception as e:
        log.warning('phrase de reprise: %s', e)


async def mute_guard(actor: str, user_id: int, rt: RealtimeCall, greeting: str, outgoing: bool) -> None:
    """Appel décroché mais 100 % silence reçu (volume 0 — même un micro au repos capte du bruit) :
    le son est bloqué côté téléphone (19/10). On ne laisse pas Kouider dans un appel muet : on raccroche,
    il reçoit le message par écrit + l'astuce, et un 2e essai (appel sortant)."""
    if rt.show_face:
        # 27/10 : 2 appels muets juste après l'ajout du visage animé → si rien n'arrive en 6 s, on retire la vidéo
        # SANS raccrocher (même flux, son seul) ; si le son revient, c'était la vidéo : on la coupe pour les appels suivants
        await asyncio.sleep(6)
        if rt.closed or active.get(user_id) is None or active[user_id].rt is not rt:
            return
        if rt.n_in >= 300 and rt.rms_max == 0:
            log.warning('appel avec visage MUET après 6 s → je passe en son seul sans raccrocher')
            rt.show_face = False
            try:
                await calls.play(user_id, MediaStream(ExternalMedia.AUDIO, AudioParameters(OUT_RATE, 1),
                                                      video_flags=MediaStream.Flags.IGNORE))
            except Exception as e:
                log.warning('passage en son seul : %s', e)
            await asyncio.sleep(MUTE_CHECK_S)
            if rt.closed or active.get(user_id) is None or active[user_id].rt is not rt:
                return
            if rt.rms_max > 0:
                log.warning('le son est revenu sans la vidéo → visage coupé pour les prochains appels (« visage on » pour réessayer)')
                NO_FACE.parent.mkdir(exist_ok=True)
                NO_FACE.touch()
                return
        else:
            await asyncio.sleep(max(0.0, MUTE_CHECK_S - 6))
    else:
        await asyncio.sleep(MUTE_CHECK_S)
    if rt.closed or active.get(user_id) is None or active[user_id].rt is not rt:
        return
    if rt.n_in < MUTE_CHECK_S * 50 or rt.rms_max > 0:   # 100 tranches/s attendues ; du son → tout va bien
        return
    # 09/11 : on raccrochait net à 12 s — le 07/11 en pleine phrase de Dzaryx, le 08/11 avant même qu'il ait parlé. Or Kouider,
    # lui, ENTEND Dzaryx (seul son micro est bloqué) : on laisse donc Dzaryx finir de dire son message (ou commencer, 40 s max),
    # on revérifie si le son du téléphone arrive en retard, et on ne raccroche qu'ensuite.
    waited, last_voiced = 0.0, -1
    while waited < 40:
        await asyncio.sleep(2.5)
        waited += 2.5
        if rt.closed or active.get(user_id) is None or active[user_id].rt is not rt:
            return
        if rt.rms_max > 0:
            log.warning('appel : le son du téléphone est arrivé en retard (%.0f s après le décroché) → on continue', MUTE_CHECK_S + waited)
            return
        if rt.n_voiced > 0 and rt.n_voiced == last_voiced:   # Dzaryx a parlé et n'ajoute plus rien : le message est dit
            break
        last_voiced = rt.n_voiced
    log.warning('appel MUET : %d tranches reçues, volume 0 après %.0f s (message dit : %s) → je raccroche et j\'écris', rt.n_in, MUTE_CHECK_S + waited, 'oui' if rt.n_voiced > 0 else 'non')
    st = active.pop(user_id, None)
    call_ended[user_id] = time.monotonic()
    if not active:
        asyncio.create_task(tg_live(False))
    try:
        await calls.leave_call(user_id)
    except Exception as e:
        log.warning('raccrocher (muet): %s', e)
    await rt.close()
    if outgoing:
        await missed_call(actor, user_id, greeting, None, why='muet', tip=MUTE_TIP)
    else:
        try:
            await app.send_message(user_id, MUTE_TIP.strip())
        except Exception as e:
            log.error('message appel muet: %s', e)


async def send_outbox_message(uid: int, m: dict) -> None:
    # 04/11 : messages automatiques (soirée à deux…) arrivaient avec « ### » et « * » bruts → même nettoyage que les réponses
    text = tg_format(m.get('text') or '')[:4000]
    if m.get('album'):     # photos d'une voiture / d'un bien : album(s) de 10 max, légende sur la 1re
        from pyrogram.types import InputMediaPhoto
        urls = [x['url'] for x in m['album'] if x.get('url')]
        for i in range(0, len(urls), 10):
            chunk = urls[i:i + 10]
            media = [InputMediaPhoto(u, caption=(text[:1000] if i == 0 and j == 0 else '')) for j, u in enumerate(chunk)]
            try:
                if len(media) == 1:
                    await app.send_photo(uid, chunk[0], caption=(text[:1000] if i == 0 else None) or None)
                else:
                    await app.send_media_group(uid, media)
            except Exception as e:   # lien refusé par Telegram : on envoie au moins les liens
                log.warning('album → Telegram: %s', e)
                await app.send_message(uid, (text + '\n' if i == 0 and text else '') + '\n'.join(chunk), disable_web_page_preview=True)
    elif m.get('file'):      # pièce jointe d'un mail… : lien temporaire du backend → document Telegram
        async with aiohttp.ClientSession() as http:
            async with http.get(m['file']['url'], timeout=aiohttp.ClientTimeout(total=300)) as r:   # APK ~40 Mo
                r.raise_for_status()
                doc = io.BytesIO(await r.read())
        doc.name = (m['file'].get('name') or 'fichier')[:120]
        sent = False
        if m['file'].get('voice'):   # 06/12 : vocal du matin / du coach = VRAI message vocal (OGG Opus), pas un fichier
            ogg = tempfile.mktemp(prefix='dzv_', suffix='.ogg')
            try:
                await asyncio.to_thread(subprocess.run, ['ffmpeg', '-y', '-loglevel', 'error', '-i', '-', '-ac', '1', '-c:a', 'libopus', '-b:a', '48k', ogg],
                                        input=doc.getvalue(), check=True, timeout=60)
                await app.send_voice(uid, ogg, caption=text[:1000] or None)
                sent = True
            except Exception as e:
                log.warning('vocal → fichier audio : %s', e)
            finally:
                try:
                    os.unlink(ogg)
                except OSError:
                    pass
        if not sent:
            doc.seek(0)
            await app.send_document(uid, doc, caption=text[:1000] or None)
    elif m.get('location'):  # point GPS épinglé (salle de sport…) : s'ouvre dans Maps / Waze
        loc = m['location']
        await app.send_venue(uid, float(loc['lat']), float(loc['lng']), (loc.get('title') or 'Lieu')[:100],
                             (loc.get('address') or '')[:200])
    elif m.get('image'):
        photo = io.BytesIO(base64.b64decode(m['image'])); photo.name = 'pc.jpg'
        await app.send_photo(uid, photo, caption=text[:1000] or None)
    elif text:
        for t, u in MD_IMAGE.findall(text):
            try:
                await app.send_photo(uid, u, caption=t[:1000] or None)
            except Exception as e:
                log.warning('image → Telegram: %s', e)
        await send_text_safe(uid, MD_IMAGE.sub('', text).strip() or '📷')


# 20/12 (veille hebdo, idée OpenClaw) : un message du backend était pris puis envoyé UNE fois ; « Connection lost » (17-18/12) ou un
# redémarrage du service = message perdu. Le lot est d'abord écrit sur le disque, confirmé au backend (got), puis renvoyé jusqu'à réussite.
SPOOL = HERE / 'spool'
SPOOL_MAX_S = 4 * 3600      # au-delà l'info est périmée (même règle que les messages gardés pendant « ne me dérange pas »)
SPOOL_RETRY_S = 10
got_batch: dict[str, str] = {}    # actor → dernier lot reçu (confirmé au backend au tour suivant)


def spool_seen() -> list[str]:
    try:
        return json.loads((SPOOL / 'seen.json').read_text())
    except Exception:
        return []


def spool_batch(actor: str, uid: int, batch: str, messages: list[dict]) -> list[Path]:
    """Écrit le lot sur le disque ; lot déjà reçu (confirmation perdue) → rien."""
    seen = spool_seen()
    if batch in seen:
        return []
    SPOOL.mkdir(mode=0o700, exist_ok=True)
    files = []
    for i, m in enumerate(messages):
        f = SPOOL / f'{batch}-{i:02d}.msg'
        f.write_text(json.dumps({'uid': uid, 'at': time.time(), 'm': m}))
        files.append(f)
    (SPOOL / 'seen.json').write_text(json.dumps((seen + [batch])[-50:]))
    return files


async def deliver_spooled(f: Path) -> None:
    """Coupure réseau : réessaie tant que l'info est fraîche ; autre erreur (lien mort…) : 3 essais. Jamais 2 fois après réussite."""
    try:
        d = json.loads(f.read_text())
    except Exception as e:
        log.error('message gardé illisible %s: %s', f.name, e)
        f.unlink(missing_ok=True)
        return
    tries = 0
    while True:
        late = time.time() - d['at']
        if late > SPOOL_MAX_S:
            log.error('message backend abandonné après %.0f h sans réseau', late / 3600)
            break
        m = d['m']
        if late > 600 and m.get('text'):
            m = {**m, 'text': f"⏱ Message de {datetime.fromtimestamp(d['at'], ZoneInfo('Europe/Brussels')):%Hh%M} (Telegram était coupé)\n\n{m['text']}"}
        try:
            await send_outbox_message(d['uid'], m)
            break
        except Exception as e:
            tries += 0 if isinstance(e, (OSError, asyncio.TimeoutError)) else 1
            log.error('message backend → Telegram: %s%s', e, '' if tries >= 3 else ' → nouvel essai')
            if tries >= 3:
                if m.get('text') and (m.get('file') or m.get('image') or m.get('album')):   # pièce jointe impossible : au moins le texte
                    try:
                        await send_text_safe(d['uid'], tg_format(m['text'])[:4000])
                    except Exception:
                        pass
                break
        await asyncio.sleep(SPOOL_RETRY_S)
    f.unlink(missing_ok=True)


def split_text(text: str, limit: int = 4000) -> list[str]:
    """Telegram refuse les messages > 4096 caractères : on coupe aux paragraphes."""
    parts, cur = [], ''
    for para in text.split('\n\n'):
        while len(para) > limit:                     # paragraphe géant : coupe brute
            parts.append(para[:limit]); para = para[limit:]
        if cur and len(cur) + len(para) + 2 > limit:
            parts.append(cur); cur = para
        else:
            cur = f'{cur}\n\n{para}' if cur else para
    if cur:
        parts.append(cur)
    return parts or ['…']


VIDEO_TEXT_WAIT_S = 15                     # vidéo : sa consigne arrive souvent juste après (ou pendant l'envoi)
PHOTO_TEXT_WAIT_S = 8                       # délai pour qu'un texte envoyé juste après une photo parte avec elle
photo_wait: dict[int, asyncio.Future] = {}   # uid → légende attendue pour la photo en cours
# 05/11 : plusieurs photos envoyées d'un coup (album) → UNE seule demande avec toutes les photos, UNE seule réponse
album_buf: dict[str, dict] = {}   # media_group_id → {'imgs': [...], 'pending': n, 'caption': str}

# 28/11 (veille hebdo, idées Hermes Agent « /rewind : corriger et renvoyer un message » + OpenClaw) :
# - message CORRIGÉ (modifié dans Telegram, ≤ EDIT_WINDOW_S) → Dzaryx répond à la nouvelle version et répare ce qu'il
#   avait fait avec l'ancienne (dictée mal comprise : « 20h » → « 21h ») au lieu de l'ignorer ;
# - même texte renvoyé pendant que Dzaryx répond encore au premier → pas une 2e réponse (21/11 9h07 : 2× la même question).
EDIT_WINDOW_S = 15 * 60
DUP_WINDOW_S = 90
recent_texts: dict[tuple[int, int], tuple[str, float]] = {}   # (uid, id du message) → (texte, heure de réception)
running_texts: dict[tuple[int, str], float] = {}              # (uid, texte normalisé) → début du tour encore en cours


def norm_text(t: str) -> str:
    return re.sub(r'\s+', ' ', re.sub(r'[^\w\s]', ' ', (t or '').lower())).strip()


def remember_text(uid: int, msg_id: int, text: str) -> None:
    now = time.monotonic()
    for k in [k for k, (_, t) in recent_texts.items() if now - t > EDIT_WINDOW_S]:
        recent_texts.pop(k, None)
    recent_texts[(uid, msg_id)] = (text, now)


def edit_body(old: str, new: str) -> str:
    """Note entre crochets (le backend ne prend comme « ses mots » que le texte hors crochets = la nouvelle version)."""
    q = lambda t: t.replace('[', '(').replace(']', ')').strip()[:600]
    return (f"[Message CORRIGÉ : Kouider vient de modifier son message précédent. Avant : « {q(old)} ». "
            f"Réponds à la NOUVELLE version ci-dessous. Si tu avais déjà fait quelque chose à partir de l'ancienne "
            f"(rappel, agenda, tâche, réservation, brouillon, dépense), modifie-le ou remplace-le avec tes outils au lieu "
            f"d'en créer un 2e. Si la correction ne change rien, dis-le en une phrase.]\n{new.strip()}")

MD_IMAGE = re.compile(r'!\[([^\]]*)\]\((https?://[^)\s]+)\)')


def tg_format(text: str) -> str:
    """Markdown du cerveau → ce que Telegram affiche (03/11 : « ### 1. Titre », « --- » et « * » apparaissaient bruts)."""
    # 05/12 : un texte coupé côté backend au milieu d'un emoji (slice JS) laissait un demi-emoji → Pyrogram plantait
    # (« utf-16-le can't decode… ») et le message de 20h00 n'est jamais parti → on retire les demi-emojis
    text = re.sub('[\ud800-\udfff]', '', text)
    out = []
    for line in text.split('\n'):
        if re.fullmatch(r'\s*([-*_—])\1{2,}\s*', line):          # --- / *** : ligne de séparation → rien
            continue
        m = re.match(r'^\s*#{1,6}\s+(.*)$', line)                 # ### Titre → **Titre**
        if m:
            t = m.group(1).replace('**', '').strip()
            line = f'**{t}**' if t else ''
        line = re.sub(r'^(\s*)[*-]\s+', lambda mm: f"{mm.group(1)}• ", line)   # * puce / - puce → •
        line = re.sub(r'(?<![*\w])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![*\w])', r'__\1__', line)   # 28/12 : *« … »* s'affichait avec ses étoiles → italique
        out.append(line)
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(out)).strip()


async def send_text_safe(chat_id: int, text: str, reply_to: Message | None = None) -> None:
    """Texte → Telegram ; si le markdown casse (lien bizarre…), on renvoie en texte brut au lieu de « souci technique »."""
    try:
        if reply_to:
            await reply_to.reply_text(text, disable_web_page_preview=True)
        else:
            await app.send_message(chat_id, text, disable_web_page_preview=True)
    except Exception as e:
        log.warning('texte → Telegram (markdown refusé, envoi brut): %s', e)
        await app.send_message(chat_id, text, disable_web_page_preview=True, parse_mode=enums.ParseMode.DISABLED)


async def dead_hosts(urls: list[str]) -> set[str]:
    """Sites qui n'existent pas = liens inventés par le cerveau (« api.fakeqrcode.com », 26/12). Panne réseau = on garde le lien."""
    async def dead(h: str) -> bool:
        try:
            await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(h, 443), 4)
            return False
        except socket.gaierror as e:
            return e.errno == socket.EAI_NONAME
        except Exception:
            return False
    hosts = sorted({m[1].lower() for u in urls if (m := re.match(r'https?://([^/\s:?#)\]]+)', u))})[:12]
    return {h for h, d in zip(hosts, await asyncio.gather(*map(dead, hosts))) if d}


def drop_dead(text: str, dead: set[str]) -> str:
    for h in dead:
        text = re.sub(r'\[([^\]]*)\]\(https?://' + re.escape(h) + r'[^)]*\)', r'\1', text, flags=re.I)
        text = re.sub(r'https?://' + re.escape(h) + r'(?![\w.-])[^\s)\]]*', '', text, flags=re.I)
    return text


async def reply_out(msg: Message, out: dict) -> None:
    """Réponse du cerveau → Telegram : texte (coupé si long) puis les graphiques en images."""
    text = (out.get('text') or '…').strip()
    # « ![Avant / maintenant](https://…) » dans le texte : Pyrogram le prend pour un emoji perso et plante (int(url), 27/10)
    # → l'image part en photo, le texte sans elle
    images = [{'title': t, 'url': u} for t, u in MD_IMAGE.findall(text)] + list(out.get('images') or [])
    dead = await dead_hosts(re.findall(r'https?://\S+', text) + [str(i.get('url') or '') for i in images])
    if dead:
        log.warning('lien inventé retiré : %s', ', '.join(sorted(dead)))
        images = [i for i in images if not any(re.match(r'https?://' + re.escape(h) + r'(?![\w.-])', str(i.get('url') or ''), re.I) for h in dead)]
        text = drop_dead(MD_IMAGE.sub('', text), dead).strip() + "\n\n⚠️ J'ai retiré un lien qui n'existe pas."
    text = tg_format(MD_IMAGE.sub('', text)) or ('📷' if images else '…')
    for i, part in enumerate(split_text(text)):
        await send_text_safe(msg.chat.id, part, msg if i == 0 else None)
    for img in images:
        try:
            await app.send_photo(msg.chat.id, img['url'], caption=(img.get('title') or '')[:1000] or None)
        except Exception as e:
            log.warning('image → Telegram: %s', e)
            try:   # photo refusée par Telegram (lien signé, format…) : au moins le lien, jamais rien
                await app.send_message(msg.chat.id, f"{img.get('title') or '📎'} : {img['url']}", disable_web_page_preview=False)
            except Exception:
                pass


async def poll_pending() -> None:
    for f in sorted(SPOOL.glob('*.msg')):      # messages pas encore partis avant un redémarrage du service
        asyncio.create_task(deliver_spooled(f))
    while True:
        for actor, uid in actor_peer.items():
            try:
                res = await api('/api/call/pending', {'tg': True, 'got': got_batch.get(actor)}, actor, 15)
                if res.get('messages'):      # résultats arrivés après coup (mise à jour Nexus, écran du PC…), même en plein appel
                    batch = res.get('batch') or f'sans-{time.time_ns()}'
                    for f in spool_batch(actor, uid, batch, res['messages']):
                        asyncio.create_task(deliver_spooled(f))
                    got_batch[actor] = batch
                # déjà en ligne avec lui : on ne recompose pas après, Dzaryx le dit dans l'appel en cours (Kouider 20/10)
                if res.get('call') and uid in active and res['call'].get('id') not in merging:
                    merging.add(res['call']['id'])
                    asyncio.create_task(merge_into_call(actor, uid, res['call']['id']))
                # l'appel reste en attente côté serveur tant qu'on n'a pas composé : on le prend au tour suivant
                elif res.get('call') and uid not in active and time.monotonic() - call_ended.get(uid, -1e9) >= CALL_GAP_S:
                    log.info('appel en attente pour %s → je compose', actor)
                    asyncio.create_task(start_call(actor, uid))
            except Exception as e:
                log.warning('pending %s: %s', actor, e)
        await asyncio.sleep(POLL_S)


merging: set[str] = set()


async def merge_into_call(actor: str, user_id: int, call_id: str) -> None:
    """Appel demandé pendant un appel en cours → l'info est dite dans cet appel (ou gardée), jamais un 2e appel."""
    try:
        reason = (await api('/api/call/merge', {'callId': call_id}, actor, 15)).get('reason')
        if not reason:
            return
        st = active.get(user_id)
        said = bool(st and st.rt and await st.rt.announce(strip_greeting(reason)))
        if not said:   # ancienne voix / quelqu'un d'autre au téléphone / appel fini → gardé pour son prochain appel
            await api('/api/call/merge', {'keep': strip_greeting(reason)}, actor, 15)
            log.info('info gardée pour plus tard (pas dite dans l\'appel) : %r', reason[:80])
    except Exception as e:
        log.warning('info pendant l\'appel: %s', e)
    finally:
        await asyncio.sleep(120)
        merging.discard(call_id)


class _ErrorCollector(logging.Handler):
    """Garde les erreurs du service pour les remonter au backend (auto-test quotidien)."""
    def __init__(self) -> None:
        super().__init__(logging.ERROR)
        self.items: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        if len(self.items) < 20:
            self.items.append(f'{record.name}: {record.getMessage()}'[:300])


_errors = _ErrorCollector()
logging.getLogger().addHandler(_errors)


async def heartbeat() -> None:
    """Signe de vie au backend toutes les minutes (alerte à Kouider s'il s'arrête) + erreurs récentes."""
    while True:
        try:
            errs, _errors.items = _errors.items, []
            await api('/api/call/heartbeat', {'connected': app.is_connected, 'errors': errs, 'inCall': bool(active)}, 'kouider', 15)
        except Exception as e:
            log.warning('heartbeat: %s', e)
        await asyncio.sleep(60)


# ── Messages privés ──────────────────────────────────────────────────────────

FACE_CMD = re.compile(r'\b(retiens|m[ée]morise|apprends|enregistre)\b.*\b(visage|t[êe]te|face)\b', re.I)
GUARD_CMD = re.compile(r'^v[ée]rif(?:ication)?\s+(?:de\s+la\s+)?voix\s+(on|off|oui|non)$', re.I)
PASSCODE_CMD = re.compile(r'^code secret\s*[:=]?\s*(\S.{1,40})$', re.I)


OFFICE_EXT = ('.docx', '.xlsx', '.csv', '.txt')
SPORT_CODE_CMD = re.compile(r'sport|s[ée]ance|muscu|salle|tapis|elliptique|programme|code|coder|appli|site|bug', re.I)
# 25/11 : vidéo d'une voiture pour les pubs (« pub Clio », « rush duster », « pour les pubs CLS »)
RUSH_CMD = re.compile(r'^\s*(pub|rush)\b|\brush(es)?\b|pour (la |les )?pubs?\b|vid[ée]o (de |pour )?pub', re.I)

# 30/11 : SA pub à lui (sa musique) → Dzaryx la publie au bon moment (« ma pub », « voilà la pub avec ma musique »…)
MYPUB_GROUPS: dict = {}   # media_group_id → album de ses pubs
MYPUB_CMD = re.compile(r"\bma (propre )?pub\b|\bmon (montage|clip)\b|voil[aà] (la|ma) (pub|vid[ée]o)|pub (finie|pr[eê]te|termin[ée]e|avec (la |ma )?musique)|"
                       r"avec (ma|la|une) musique|[aà] publier|publie[- ]la|partage[- ]la|remplace|"
                       r"\bpub\b.{0,25}\b(demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|semaine)\b", re.I)


def mypub_compress(path: str) -> str | None:
    """Sa pub telle quelle (son compris). Trop lourde pour le stockage (> 45 Mo) → réencodée en gardant la musique."""
    if os.path.getsize(path) <= 45 * 1024 * 1024:
        return None
    out = tempfile.mktemp(prefix='dzmypub_', suffix='.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-t', '180',
                    '-vf', "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'",
                    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', '5M', '-bufsize', '10M',
                    '-c:a', 'aac', '-b:a', '160k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], check=True, timeout=900)
    return out


import mypub as pubq   # file d'attente des pubs (sur disque)
from mypub import mypub_film, mypub_hd   # image HD d'origine + sa musique au bon volume

VIDEO_LOCK = asyncio.Semaphore(1)   # 02/01 : 10 vidéos d'un coup = 10 ffmpeg en même temps = mémoire pleine, tout tombait
VIDEO_BUSY = 0                      # vidéos reçues pas encore triées : le bilan attend la dernière
PUB_WAKE = asyncio.Event()
PUB_ACK: dict[int, float] = {}


async def mypub_enqueue(msg: Message, path: str, caption: str, frames: list[str], audio: str | None, actor: str, film: dict | None) -> None:
    uid = msg.from_user.id
    await asyncio.to_thread(pubq.queue_add, path, {'uid': uid, 'actor': actor, 'caption': caption, 'film': film, 'frames': [] if film else frames[:10], 'audio': None if film else audio})
    if time.monotonic() - PUB_ACK.get(uid, -999) > 60:   # un album = un seul accusé de réception
        PUB_ACK[uid] = time.monotonic()
        await msg.reply_text("🎬 Bien reçu. Je prépare ta pub pour TikTok (HD, son, légende, jour). S'il y en a plusieurs, je les fais une par une et je te fais un seul bilan à la fin.")
    PUB_WAKE.set()


async def mypub_worker() -> None:
    """Une pub à la fois. La file est sur le disque : une coupure ou un redémarrage ne perd rien."""
    bilan = pubq.QUEUE_DIR / 'bilan.txt'
    done: list[dict] = json.loads(bilan.read_text()) if bilan.exists() else []
    uid = None
    while True:
        try:
            item = await asyncio.to_thread(pubq.queue_next)
            if not item:
                if done and not VIDEO_BUSY:
                    who = uid or done[0].get('uid')
                    for part in split_text(pubq.recap(done)):
                        await app.send_message(who, part)
                    done = []; bilan.unlink(missing_ok=True)
                PUB_WAKE.clear()
                try:
                    await asyncio.wait_for(PUB_WAKE.wait(), 5 if done else 60)
                except asyncio.TimeoutError:
                    pass
                continue
            mp4, meta = item
            uid, film = meta['uid'], meta.get('film')
            if meta['tries'] > pubq.MAX_TRIES:   # elle a déjà fait tomber le bot plusieurs fois
                pubq.queue_fail(mp4)
                done.append({'uid': uid, 'text': "❌ Je n'arrive pas à la préparer. Je garde la vidéo de côté, tu n'as rien à renvoyer.", 'film': film, 'title': (film or {}).get('title') or ''})
                continue
            for _ in range(20):   # pas assez de mémoire (rendu en cours…) → on patiente, 10 min au plus
                if pubq.free_mb() > 1200:
                    break
                await asyncio.sleep(30)
            try:
                async with VIDEO_LOCK:
                    out = await save_mypub(str(mp4), meta.get('caption') or '', meta.get('frames') or [], meta.get('audio'), meta['actor'], film)
                text = str(out.get('text') or out.get('error') or 'OK')
            except Exception as e:
                log.warning('mypub %s essai %s: %s', mp4.name, meta['tries'], e)
                if meta['tries'] < pubq.MAX_TRIES:   # serveur qui redémarre, réseau : on réessaie tout seul
                    await asyncio.sleep(45 * meta['tries'])
                    continue
                pubq.queue_fail(mp4)
                text = f"❌ Je n'ai pas réussi à la préparer ({str(e)[:120]}). Je garde la vidéo de côté, tu n'as rien à renvoyer."
            else:
                pubq.queue_done(mp4)
            done.append({'uid': uid, 'text': text, 'film': film, 'title': (film or {}).get('title') or ''})
            bilan.write_text(json.dumps(done, ensure_ascii=False))
            log.info('mypub: %s', text[:120].replace('\n', ' '))
        except Exception as e:
            log.warning('mypub_worker: %s', e)
            await asyncio.sleep(20)


async def save_mypub(path: str, caption: str, frames: list[str], audio: str | None, actor: str, film: dict | None = None) -> dict:
    film = film or await asyncio.to_thread(mypub_film, path)
    hd = await asyncio.to_thread(mypub_hd, path)
    if hd:
        path = hd
    small = await asyncio.to_thread(mypub_compress, path)
    try:
        up = await api('/api/studio/upload-url', {'name': 'ma-pub.mp4'}, actor, 30)
        assert http is not None
        async with http.put(up['uploadUrl'], data=Path(small or path).read_bytes(), headers={'Content-Type': 'video/mp4', 'x-upsert': 'true'},
                            timeout=aiohttp.ClientTimeout(total=600)) as r:
            if r.status >= 400:
                raise RuntimeError(f'stockage HTTP {r.status}: {(await r.text())[:150]}')
        describe = ''
        if film:   # pub à nous : titre, légende et jour déjà connus
            return await api('/api/studio/my-pub', {'url': up['publicUrl'], 'text': caption, 'describe': f"{film['title']}. {film['said'][:900]}", 'film': film}, actor, 180)
        try:   # ce qu'on voit / entend → légende fidèle (facultatif)
            seen = await api('/api/jarvis/video-read', {'frames': [{'base64': f, 'mime': 'image/jpeg'} for f in frames[:10]], 'caption': caption,
                                                        **({'audio': audio, 'audioMime': 'audio/mpeg'} if audio else {})}, actor, 120)
            describe = f"{seen.get('description') or ''} {('Voix : ' + seen['speech'][:600]) if seen.get('speech') else ''}".strip()
        except Exception as e:
            log.warning('mypub describe: %s', e)
        return await api('/api/studio/my-pub', {'url': up['publicUrl'], 'text': caption, 'describe': describe}, actor, 180)
    finally:
        if small:
            os.unlink(small)
        if hd:
            os.unlink(hd)


def rush_compress(path: str) -> str:
    """Vidéo de téléphone → mp4 léger pour le stockage (≤ 60 s, côté long ≤ 1920 px, sans son, < 50 Mo)."""
    out = tempfile.mktemp(prefix='dzrush_', suffix='.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-t', '60', '-an',
                    '-vf', "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'",
                    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-maxrate', '6M', '-bufsize', '12M',
                    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], check=True, timeout=600)
    return out


async def save_rush(path: str, caption: str, frames: list[str], actor: str) -> dict:
    small = await asyncio.to_thread(rush_compress, path)
    try:
        up = await api('/api/studio/upload-url', {'name': 'rush.mp4'}, actor, 30)
        assert http is not None
        async with http.put(up['uploadUrl'], data=Path(small).read_bytes(), headers={'Content-Type': 'video/mp4', 'x-upsert': 'true'},
                            timeout=aiohttp.ClientTimeout(total=300)) as r:
            if r.status >= 400:
                raise RuntimeError(f'stockage HTTP {r.status}: {(await r.text())[:150]}')
        mid = len(frames) // 2
        pick = [frames[i] for i in sorted({len(frames) // 5, mid, max(0, len(frames) * 4 // 5 - 1)}) if 0 <= i < len(frames)]
        return await api('/api/studio/rush', {'text': caption, 'url': up['publicUrl'], 'frames': pick}, actor, 180)
    finally:
        os.unlink(small)


EDL_CMD = re.compile(r'[ée]tat|edl|d[ée]part|retour|inspection|lieux|livraison|rendu', re.I)


def video_audio(path: str) -> str | None:
    """Voix de la vidéo (2 min max, mp3 mono) en base64 — None si la vidéo est muette."""
    out = tempfile.mktemp(prefix='dzvid_', suffix='.mp3')
    try:
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-t', '120', out],
                           capture_output=True, timeout=120)
        if r.returncode != 0 or not os.path.exists(out) or os.path.getsize(out) < 4000:
            return None
        return base64.b64encode(Path(out).read_bytes()).decode()
    finally:
        if os.path.exists(out):
            os.unlink(out)


# 20/12 : « c'est quoi ce bruit », « écoute le moteur », ou juste « bruit » avec la vidéo / le vocal → l'oreille mécano
SOUND_CMD = re.compile(r"\b(?:[ée]coute|analyse|diagnosti\w+|reconnais|c['’ ]?est quoi|quelle? (?:panne|est)|dis[- ]moi|d['’ ]?o[uù] vient)\b.{0,40}\b(?:bruit|son|moteur|panne|claquement|sifflement)"
                       r"|^\W*(?:le |un )?(?:bruit|son)(?: (?:du |de |de la )?(?:moteur|voiture|capot|frein\w*|d[ée]marrage))?\W*$|\b(?:bruit|moteur)\b.{0,30}\b(?:c['’ ]?est quoi|quelle panne|normal)\b", re.I)
# « traducteur », « traducteur anglais » : pendant 45 min, chaque VOCAL est traduit (les messages écrits restent pour Dzaryx). « stop traducteur » = fini
TRAD_CMD = re.compile(r'^\W*(?:mode |active (?:le )?)?traducteur(?: (?:en )?(\w+))?\W*$', re.I)
TRAD_STOP = re.compile(r'^\W*(?:stop|arr[êe]te|fin|coupe|[ée]teins)(?: (?:le|du))? ?(?:mode )?traducteur\W*$|^\W*traducteur (?:off|stop|fini)\W*$', re.I)
trad_until: dict[int, tuple[float, str]] = {}
last_sound: dict[int, tuple[float, str]] = {}   # dernier vocal sans paroles : « c'est quoi ce bruit ? » peut arriver juste après


def sound_audio(path: str) -> str | None:
    """Son pour l'oreille mécano : 60 s, sans l'écraser comme pour une voix."""
    out = tempfile.mktemp(prefix='dzson_', suffix='.mp3')
    try:
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-vn', '-ac', '1', '-ar', '32000', '-b:a', '128k', '-t', '60', out], capture_output=True, timeout=60)
        return base64.b64encode(Path(out).read_bytes()).decode() if r.returncode == 0 and os.path.exists(out) and os.path.getsize(out) > 4000 else None
    finally:
        if os.path.exists(out):
            os.unlink(out)


# « tour », « regarde la carrosserie », « elle a des défauts ? » avec des photos ou une vidéo → défauts et coût (pas l'état des lieux d'une location)
TOUR_CMD = re.compile(r"^\W*(?:le |fais le |fais )?tour(?: (?:de la voiture|complet|du vendeur))?\W*$|\b(?:regarde|v[ée]rifie|analyse|contr[ôo]le|inspecte)\b.{0,25}\b(?:carrosserie|d[ée]fauts?|la voiture|cette voiture)\b|\bd[ée]fauts?\b.{0,30}\?", re.I)
NOT_TOUR = re.compile(r'[ée]tat des lieux|d[ée]part|retour|location|client', re.I)


async def car_tour(msg: Message, actor: str, images: list[str], text: str) -> bool:
    if actor != speaker.OWNER or not images or not TOUR_CMD.search(text) or NOT_TOUR.search(text):
        return False
    try:
        out = await api('/api/jarvis/car-tour', {'images': [{'base64': x, 'mime': 'image/jpeg'} for x in images[:10]], 'text': text}, actor, 150)
        for part in split_text(str(out.get('text') or '')):
            await msg.reply_text(part)
    except Exception as e:
        log.warning('tour voiture: %s', e)
        await msg.reply_text('❌ Je n\'ai pas réussi à lire ces images. Renvoie-les dans une minute.')
    return True


async def car_sound(msg: Message, actor: str, audio: str | None, text: str, frames: list[str] | None = None, auto: bool = False) -> bool:
    """Toujours par ÉCRIT : il est à côté du vendeur. False = pas un bruit de voiture, la suite normale continue."""
    if not audio or actor != speaker.OWNER:
        return False
    try:
        out = await api('/api/jarvis/car-sound', {'audio': audio, 'text': text, 'auto': auto, 'frames': [{'base64': f, 'mime': 'image/jpeg'} for f in (frames or [])[:6]]}, actor, 90)
    except Exception as e:
        log.warning('bruit: %s', e)
        if not auto:
            await msg.reply_text('❌ Je n\'ai pas réussi à écouter ce bruit. Renvoie-le dans une minute.')
        return not auto
    if not out.get('handled'):
        return False
    for part in split_text(str(out.get('text') or '')):
        await msg.reply_text(part)
    return True


def video_frames(path: str, n: int = 12) -> list[str]:
    """État des lieux vidéo : n images réparties sur toute la vidéo (1280 px), en base64 JPEG."""
    out = tempfile.mkdtemp(prefix='dzvid_')
    try:
        probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                               capture_output=True, text=True, timeout=30)
        dur = max(1.0, float(probe.stdout.strip() or 0))
        subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'fps={n / dur:.4f},scale=1280:-2', '-frames:v', str(n),
                        '-q:v', '3', f'{out}/f%02d.jpg'], check=True, timeout=180)
        return [base64.b64encode(f.read_bytes()).decode() for f in sorted(Path(out).glob('f*.jpg'))]
    finally:
        for f in Path(out).glob('*'):
            f.unlink()
        os.rmdir(out)


def office_text(path: str, name: str) -> str:
    """Texte d'un Word / Excel / CSV / TXT envoyé sur Telegram (menu, liste de prix…), sans bibliothèque en plus."""
    import zipfile
    from html import unescape
    low = name.lower()
    if low.endswith(('.csv', '.txt')):
        return Path(path).read_text(errors='ignore')
    with zipfile.ZipFile(path) as z:
        if low.endswith('.docx'):
            xml = z.read('word/document.xml').decode('utf8', 'ignore')
            xml = re.sub(r'</w:p>|<w:tab/>|<w:br/>', lambda m: '\n' if m.group(0) != '<w:tab/>' else '\t', xml)
            return unescape(re.sub(r'<[^>]+>', '', xml))
        shared = [unescape(re.sub(r'<[^>]+>', '', x)) for x in re.findall(r'<si>(.*?)</si>', z.read('xl/sharedStrings.xml').decode('utf8', 'ignore'), re.S)] \
            if 'xl/sharedStrings.xml' in z.namelist() else []
        out = []
        for sheet in sorted(n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml$', n)):
            for row in re.findall(r'<row[^>]*>(.*?)</row>', z.read(sheet).decode('utf8', 'ignore'), re.S):
                cells = []
                for attrs, inner in re.findall(r'<c\b([^>]*?)(?:/>|>(.*?)</c>)', row, re.S):
                    v = ''.join(re.findall(r'<v>(.*?)</v>', inner, re.S)) or ''.join(re.findall(r'<t[^>]*>(.*?)</t>', inner, re.S))
                    cells.append(shared[int(v)] if 't="s"' in attrs and v.isdigit() and int(v) < len(shared) else unescape(v))
                if any(c.strip() for c in cells):
                    out.append(' | '.join(cells))
        return '\n'.join(out)


VOICE_DIR = HERE / 'voice-samples'   # ses propres vocaux (privé, hors dépôt) → « TA VOIX » (backend my-voice.ts)
VOICE_KEEP_S = 150.0


def build_voice_sample(path: str) -> tuple[str, float] | None:
    """Ajoute ce vocal à ses échantillons, garde les plus récents (~2 min 30), renvoie (mp3 base64, secondes)."""
    VOICE_DIR.mkdir(exist_ok=True)
    dst = VOICE_DIR / f'{int(time.time() * 1000)}.mp3'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path, '-ac', '1', '-ar', '44100', '-b:a', '128k', str(dst)], check=True)
    dur = lambda f: float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(f)],
                                         capture_output=True, text=True).stdout.strip() or 0)
    keep, total = [], 0.0
    for f in sorted(VOICE_DIR.glob('*.mp3'), reverse=True):
        if total >= VOICE_KEEP_S:
            f.unlink(missing_ok=True)
            continue
        d = dur(f)
        if d < 2:      # vocal vide / trop court : inutile pour la voix
            f.unlink(missing_ok=True)
            continue
        keep.append(f); total += d
    if not keep:
        return None
    lst = VOICE_DIR / 'list.txt'
    lst.write_text(''.join(f"file '{f}'\n" for f in reversed(keep)))
    out = Path(tempfile.mktemp(prefix='voice_', suffix='.mp3'))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy', str(out)], check=True)
    b64 = base64.b64encode(out.read_bytes()).decode()
    out.unlink(missing_ok=True)
    return b64, total


async def push_voice_sample(path: str) -> None:
    try:
        built = await asyncio.to_thread(build_voice_sample, path)
        if built:   # envoi en arrière-plan : l'apprentissage (~1 min) ne retarde pas la réponse au vocal
            async def send() -> None:
                try:
                    await api('/api/call/voice-sample', {'audio': built[0], 'seconds': built[1]}, speaker.OWNER, 240)
                except Exception as e:
                    log.warning('échantillon de voix (envoi): %s', e)
            asyncio.create_task(send())
    except Exception as e:
        log.warning('échantillon de voix: %s', e)


def learn_owner_voice(path: str) -> None:
    """Vocal Telegram de Kouider → sa voix s'apprend (reconnaissance au téléphone)."""
    if not speaker.available():
        return
    v = speaker.voiced(speaker.ogg_to_pcm(path, 16000), 16000)
    if len(v) / 32000 < speaker.MIN_ENROLL_S:
        return
    vec = speaker.embed(v, 16000)
    if vec is None:
        return
    if speaker.known() >= 3 and speaker.identify(vec)[2] < speaker.REJECT:   # pas sa voix (quelqu'un d'autre a parlé)
        log.info('vocal : voix différente de Kouider, pas apprise')
        return
    speaker.enroll(speaker.OWNER, vec)


@app.on_message(pfilters.private & pfilters.incoming)
async def on_message(_, msg: Message) -> None:
    uid = msg.from_user.id if msg.from_user else 0
    if app.me and uid == app.me.id:                        # ses propres messages (notes, résumés) : rien à faire
        return
    actor = peer_actor.get(uid)
    if actor is None:
        log.info('message de %s (@%s) ignoré — ajoute son id dans .env', uid,
                 msg.from_user.username if msg.from_user else '?')
        return
    try:
        if msg.location:                                     # position : traitée par on_raw_geo (voir plus bas)
            return
        if msg.document and ((msg.document.mime_type or '') == 'application/pdf' or (msg.document.file_name or '').lower().endswith('.pdf')):
            await app.send_chat_action(uid, enums.ChatAction.TYPING)
            path = await msg.download(file_name=tempfile.mktemp(prefix='dzpdf_', suffix='.pdf'))
            try:
                text = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True, timeout=30).stdout
            finally:
                os.unlink(path)
            name = msg.document.file_name or 'document.pdf'
            body = (f"[Document PDF reçu sur Telegram : « {name} ». Si c'est un billet d'avion / une carte d'embarquement, "
                    f"enregistre-le avec l'outil travel (add_trip). Si c'est un menu / une liste de produits ou de prix pour un site client, "
                    f"recopie TOUT dans manage_client_site edit.]\n{msg.caption or ''}\n\n{text.strip()[:15000]}")
            if text.strip():
                out = await api('/api/call/turn', {'message': body, 'textOnly': True, 'channel': 'message'}, actor, 120)
            else:   # PDF scanné (photo d'un menu…) : la 1re page part en image, Claude la lit
                path = await msg.download(file_name=tempfile.mktemp(prefix='dzpdf_', suffix='.pdf'))
                # 11/11 : toutes les pages (max 6) — une prise de sang scannée tient souvent sur 3-4 pages
                pages = []
                try:
                    subprocess.run(['pdftoppm', '-r', '130', '-l', '6', '-jpeg', path, path[:-4]], timeout=90, check=True)
                    for f in sorted(Path(path).parent.glob(Path(path[:-4]).name + '-*.jpg')):
                        pages.append(base64.b64encode(f.read_bytes()).decode())
                        f.unlink()
                finally:
                    if os.path.exists(path):
                        os.unlink(path)
                body_pdf = {'message': body + f'(PDF scanné : {len(pages)} page(s) en image)', 'textOnly': True, 'channel': 'message'}
                if len(pages) > 1:
                    body_pdf['images'] = [{'b64': b, 'mime': 'image/jpeg'} for b in pages]
                elif pages:
                    body_pdf.update({'image': pages[0], 'imageMime': 'image/jpeg'})
                out = await api('/api/call/turn', body_pdf, actor, 180)
            await reply_out(msg, out)
            return
        if msg.document and (msg.document.file_name or '').lower().endswith(OFFICE_EXT):
            await app.send_chat_action(uid, enums.ChatAction.TYPING)
            name = msg.document.file_name
            path = await msg.download(file_name=tempfile.mktemp(prefix='dzdoc_', suffix=Path(name).suffix))
            try:
                text = office_text(path, name)
            except Exception as e:
                log.warning('document %s: %s', name, e)
                text = ''
            finally:
                os.unlink(path)
            body = (f"[Document reçu sur Telegram : « {name} ». Si c'est un menu / une liste de produits ou de prix pour un site client, "
                    f"recopie TOUT dans manage_client_site edit.]\n{msg.caption or ''}\n\n{text.strip()[:15000] or '(document vide ou illisible)'}")
            out = await api('/api/call/turn', {'message': body, 'textOnly': True, 'channel': 'message'}, actor, 120)
            await reply_out(msg, out)
            return
        if msg.voice or msg.audio:
            path = await msg.download(file_name=tempfile.mktemp(prefix='dzin_', suffix='.ogg'))
            b64 = base64.b64encode(Path(path).read_bytes()).decode()
            if msg.voice and actor == speaker.OWNER and not msg.forward_origin:   # son propre vocal (pas transféré)
                try:
                    await asyncio.to_thread(learn_owner_voice, path)
                except Exception as e:
                    log.warning('voix du vocal: %s', e)
                await push_voice_sample(path)   # « TA VOIX » : Dzaryx apprend à parler avec sa voix
            son = await asyncio.to_thread(sound_audio, path) if actor == speaker.OWNER else None
            os.unlink(path)
            trad = trad_until.get(uid)
            if trad and trad[0] > time.monotonic() and actor == speaker.OWNER:
                trad_until[uid] = (time.monotonic() + 2700, trad[1])
                out = await api('/api/jarvis/traduire', {'audio': b64, 'lang': trad[1]}, actor, 60)
                await msg.reply_text(str(out.get('text') or 'Je n\'ai pas réussi à traduire, renvoie le vocal.'))
                if out.get('audio'):
                    mp3 = save_mp3(out['audio'])
                    ogg = mp3[:-4] + '.ogg'
                    await asyncio.to_thread(subprocess.run, ['ffmpeg', '-y', '-loglevel', 'error', '-i', mp3, '-c:a', 'libopus', '-b:a', '48k', ogg], check=True)
                    await msg.reply_voice(ogg)
                    os.unlink(mp3); os.unlink(ogg)
                return
            tr = await api('/api/transcribe', {'audio': b64, 'mimeType': 'audio/ogg'}, actor, 40)
            text = (tr.get('text') or '').strip()
            said = ' '.join(x for x in (msg.caption or '', text) if x)
            if SOUND_CMD.search(said) and await car_sound(msg, actor, son, said):
                return
            if not text:
                if await car_sound(msg, actor, son, '', auto=True):
                    return
                if son:
                    last_sound[uid] = (time.monotonic(), son)
                await msg.reply_text("Je n'ai pas bien entendu, tu peux répéter ? Si c'est un bruit de voiture, écris juste « bruit ».")
                return
            await app.send_chat_action(uid, enums.ChatAction.RECORD_AUDIO)
            # 30/11 18h43 : « Pod9 » (mot mal transcrit) → le cerveau a inventé « Pod9 = Claude/Anthropic » + vieilles infos.
            note = ("[🎤 Vocal transcrit automatiquement (darija + français) : un mot inconnu ou qui ne veut rien dire = sûrement MAL ENTENDU. "
                    "N'invente jamais ce qu'il désigne : réponds au reste et, si ce mot compte, demande-lui en une ligne ce qu'il a dit.] ")
            out = await turn_with_resume(msg, {'message': note + text, 'textOnly': True, 'channel': 'message'}, actor, 180)
            reply = out.get('text') or '…'
            try:   # même voix que les appels
                await reply_voice_pcm(msg, await speak(http, api, re.sub(r'[*_#`>|]', '', reply)[:900], actor))
                return
            except Exception as e:   # même réponse relue par la voix de secours (ElevenLabs → Gemini → Google), sans redemander au cerveau
                log.warning('voix temps réel pour le vocal: %s → voix de secours', str(e)[:160])
                try:
                    out = {**out, 'audio': (await api('/api/tts', {'text': re.sub(r'[*_#`>|]', '', reply)[:900]}, actor, 60)).get('audio')}
                except Exception as e2:
                    log.warning('voix de secours: %s → réponse écrite', e2)
            if out.get('audio'):
                mp3 = save_mp3(out['audio'])
                ogg = mp3[:-4] + '.ogg'
                subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', mp3, '-c:a', 'libopus', '-b:a', '48k', ogg], check=True)
                await msg.reply_voice(ogg)
                os.unlink(mp3); os.unlink(ogg)
            else:
                await reply_out(msg, out)
        elif (msg.video or msg.video_note or (msg.document and (msg.document.mime_type or '').startswith('video/'))) and actor == speaker.OWNER:
            # 30/11 18h45 : la vidéo RONDE (video_note) n'avait aucune branche → silence total. Elle passe maintenant ici.
            # 28/10 : N'IMPORTE QUELLE vidéo (séance de sport, bug d'appli à coder, site à copier…) → images + voix transcrite
            # → description, puis le cerveau normal agit avec ta consigne (texte avec la vidéo ou envoyé juste après).
            # État des lieux (27/10) : légende « départ Clio Benali », ou vidéo de voiture sans consigne.
            caption = msg.caption or ''
            caption_wait, t_vid = None, time.monotonic()
            if not caption and uid not in photo_wait:
                caption_wait = asyncio.get_running_loop().create_future()
                photo_wait[uid] = caption_wait
            if not (caption and EDL_CMD.search(caption) and not SPORT_CODE_CMD.search(caption)):
                await app.send_chat_action(uid, enums.ChatAction.TYPING)
                global VIDEO_BUSY
                VIDEO_BUSY += 1
                path = ''
                try:
                    path = await msg.download(file_name=tempfile.mktemp(prefix='dzvid_', suffix='.mp4'))

                    async def extract():
                        async with VIDEO_LOCK:
                            return (await asyncio.to_thread(video_frames, path, 16), await asyncio.to_thread(video_audio, path), await asyncio.to_thread(sound_audio, path))
                    film = None
                    if not msg.video_note and not (caption and (RUSH_CMD.search(caption) or EDL_CMD.search(caption))):
                        async with VIDEO_LOCK:
                            film = await asyncio.to_thread(mypub_film, path)   # 02/01 : une de nos pubs revenue avec sa musique, même sans un mot
                    frames, audio, son = ([], None, None) if film else await extract()
                    if caption_wait is not None:
                        try:
                            caption = await asyncio.wait_for(asyncio.shield(caption_wait), max(0.5, VIDEO_TEXT_WAIT_S - (time.monotonic() - t_vid)))
                        except asyncio.TimeoutError:
                            caption = ''
                        finally:
                            if photo_wait.get(uid) is caption_wait:
                                del photo_wait[uid]
                    # 30/11 : SA pub (sa musique) — « ma pub », ou n'importe quelle vidéo quand il a dit « je t'envoie ma pub »
                    mine = bool(caption and MYPUB_CMD.search(caption))
                    # 01/12 : 3 pubs envoyées ensemble (album) → la légende n'est que sur la 1re ; les autres suivent
                    gid = getattr(msg, 'media_group_id', None)
                    if gid and mine:
                        MYPUB_GROUPS[gid] = time.monotonic()
                    elif gid and gid in MYPUB_GROUPS:
                        mine = True
                    if not mine and not msg.video_note and not (caption and (RUSH_CMD.search(caption) or EDL_CMD.search(caption))):
                        try:
                            mine = bool((await api('/api/studio/my-pub/waiting', {}, actor, 15)).get('waiting'))
                        except Exception as e:
                            log.warning('mypub waiting: %s', e)
                    if film and caption and (RUSH_CMD.search(caption) or EDL_CMD.search(caption)):   # consigne arrivée après : pas pour TikTok
                        film = None
                        frames, audio, son = await extract()
                    mine = mine or bool(film)
                    if mine:
                        await mypub_enqueue(msg, path, caption, frames, audio, actor, film)
                        return
                    # 25/11 : « pub Clio » = VRAIE vidéo de la voiture pour les pubs TikTok → stockage FIK + bibliothèque
                    if caption and RUSH_CMD.search(caption):
                        await msg.reply_text('🎥 Vidéo pour les pubs : je la range (30 s environ)…')
                        try:
                            out = await save_rush(path, caption, frames, actor)
                        except Exception as e:
                            log.warning('rush: %s', e)
                            out = {'text': f'❌ Vidéo pas rangée : {str(e)[:150]}'}
                        await msg.reply_text(str(out.get('text') or out.get('error') or 'OK'))
                        return
                finally:
                    VIDEO_BUSY -= 1
                    if path:
                        Path(path).unlink(missing_ok=True)
                if caption and not mine and await car_tour(msg, actor, frames[::max(1, -(-len(frames) // 10))], caption):
                    return
                if caption and SOUND_CMD.search(caption) and await car_sound(msg, actor, son, caption, frames):
                    return
                seen = await api('/api/jarvis/video-read', {'frames': [{'base64': f, 'mime': 'image/jpeg'} for f in frames], 'caption': caption,
                                                            **({'audio': audio, 'audioMime': 'audio/mpeg'} if audio else {})}, actor, 240)
                # Il le demande à voix haute dans la vidéo, ou vidéo de voiture sans un mot pendant une visite
                said = str(seen.get('speech') or '')
                if seen.get('kind') == 'car' and not EDL_CMD.search(caption) and (SOUND_CMD.search(said) or not caption) \
                        and await car_sound(msg, actor, son, f'{caption} {said}'.strip(), frames, auto=not SOUND_CMD.search(said)):
                    return
                if seen.get('kind') == 'car' and (not caption or EDL_CMD.search(caption)):
                    await msg.reply_text('🎥 État des lieux vidéo : je regarde la voiture sous tous les angles et le tableau de bord (1 min environ)…')
                    out = await api('/api/jarvis/inspection-frames', {'frames': [{'base64': f, 'mime': 'image/jpeg'} for f in frames[:14]],
                                                                      'caption': caption}, actor, 240)
                    for part in split_text(str(out.get('text') or out.get('error') or 'Analyse impossible.')):
                        await msg.reply_text(part)
                    return
                speech = f"\nVoix dans la vidéo : « {seen.get('speech')[:1500]} »" if seen.get('speech') else ''
                if msg.video_note:   # vidéo ronde = il te PARLE face caméra : ce qu'il dit EST sa demande
                    note = (f"[🎥 Kouider t'a envoyé une VIDÉO RONDE (il te parle face caméra). Ce qu'on y voit : {seen.get('description', '')}{speech}]\n"
                            + (f'Sa consigne : {caption}' if caption else
                               "Ce qu'il dit dans la vidéo = SA DEMANDE : réponds-y directement comme à un vocal, sans décrire la vidéo. "
                               "S'il ne dit rien d'audible, dis-le en une ligne et demande ce qu'il voulait."))
                else:
                    note = (f"[🎥 Kouider t'a envoyé une VIDÉO ({seen.get('title') or seen.get('kind')}). Ce qu'on y voit : {seen.get('description', '')}{speech}]\n"
                            + (f'Sa consigne : {caption}' if caption else 'Pas de consigne : résume ce que tu vois en 2 lignes et demande-lui ce qu\'il veut en faire.'))
                # 30/11 19h22 : vidéo ronde + image jointe → consignes « photo » + pas de relance anti-fantôme (désactivée avec image)
                # → réponse morte « ⚠️ Je n'ai pas exécuté cette action ». Vidéo ronde = sa VOIX compte : pas d'image, tour normal.
                if msg.video_note:
                    out = await turn_with_resume(msg, {'message': note, 'textOnly': True, 'channel': 'message'}, actor, 240)
                else:
                    out = await api('/api/call/turn', {'message': note, 'image': frames[len(frames) // 2] if frames else None, 'imageMime': 'image/jpeg',
                                                       'textOnly': True, 'channel': 'message'}, actor, 240)
                await reply_out(msg, out)
                return
            if caption_wait is not None and photo_wait.get(uid) is caption_wait:
                del photo_wait[uid]
            await msg.reply_text('🎥 État des lieux vidéo : je regarde la voiture sous tous les angles et le tableau de bord (1 min environ)…')
            await app.send_chat_action(uid, enums.ChatAction.TYPING)
            path = await msg.download(file_name=tempfile.mktemp(prefix='dzvid_', suffix='.mp4'))
            try:
                frames = await asyncio.to_thread(video_frames, path)
            finally:
                os.unlink(path)
            out = await api('/api/jarvis/inspection-frames', {'frames': [{'base64': f, 'mime': 'image/jpeg'} for f in frames],
                                                              'caption': caption}, actor, 240)
            for part in split_text(str(out.get('text') or out.get('error') or 'Analyse impossible.')):
                await msg.reply_text(part)
        elif msg.photo or (msg.document and (msg.document.mime_type or '').startswith('image/')):
            gid = msg.media_group_id
            album = album_buf.get(gid) if gid else None
            if gid and album is not None:   # photo suivante d'un album déjà en cours : ajoutée, pas de réponse à part
                album['pending'] += 1
                try:
                    path = await msg.download(file_name=tempfile.mktemp(prefix='dzimg_', suffix='.jpg'))
                    album['imgs'].append({'b64': base64.b64encode(Path(path).read_bytes()).decode(), 'id': msg.id})
                    os.unlink(path)
                    if msg.caption:
                        album['caption'] = msg.caption
                finally:
                    album['pending'] -= 1
                return
            if gid:
                album = album_buf[gid] = {'imgs': [], 'pending': 0, 'caption': ''}
            await app.send_chat_action(uid, enums.ChatAction.TYPING)
            # Photo sans légende : le texte qui suit dans les secondes d'après en fait partie
            # (27/10 22h06 : photo puis « c'était comment j'étais avant » traités séparément → texte sans la photo)
            caption_wait, t_photo = None, time.monotonic()
            if not msg.caption and uid not in photo_wait:
                caption_wait = asyncio.get_running_loop().create_future()
                photo_wait[uid] = caption_wait
            path = await msg.download(file_name=tempfile.mktemp(prefix='dzimg_', suffix='.jpg'))
            pic = Path(path).read_bytes()
            b64 = base64.b64encode(pic).decode()
            os.unlink(path)
            mime = 'image/jpeg' if msg.photo else msg.document.mime_type
            if actor == speaker.OWNER and FACE_CMD.search(msg.caption or ''):   # « retiens mon visage » + selfie
                vecs = await asyncio.to_thread(face.embed, pic)
                if vecs:
                    n = face.enroll(face.OWNER, vecs[0])
                    await msg.reply_text(f'🙂 C\'est noté, je retiens ton visage ({n} photo{"s" if n > 1 else ""} de toi). '
                                         'Quand tu me montres ta tête, je saurai que c\'est toi.')
                else:
                    await msg.reply_text('Je ne vois pas bien de visage sur cette photo — renvoie un selfie de face, bien éclairé.')
                return
            seen = await asyncio.to_thread(face.hint, pic, actor == speaker.OWNER)
            caption = msg.caption or ''
            if caption_wait is not None:
                try:
                    caption = await asyncio.wait_for(asyncio.shield(caption_wait), max(0.5, PHOTO_TEXT_WAIT_S - (time.monotonic() - t_photo)))
                except asyncio.TimeoutError:
                    caption = ''
                finally:
                    if photo_wait.get(uid) is caption_wait:
                        del photo_wait[uid]
            payload = {'image': b64, 'imageMime': mime}
            if album is not None:
                album['imgs'].append({'b64': b64, 'id': msg.id})
                for _ in range(40):   # toutes les photos de l'album arrivées et téléchargées (2 s sans nouvelle)
                    n = len(album['imgs'])
                    await asyncio.sleep(2)
                    if album['pending'] == 0 and len(album['imgs']) == n:
                        break
                album_buf.pop(gid, None)
                caption = caption or album['caption']
                imgs = sorted(album['imgs'], key=lambda x: x['id'])
                if len(imgs) > 1:
                    payload = {'images': [{'b64': x['b64']} for x in imgs[:10]]}
                    log.info('album de %d photos → une seule demande', len(imgs))
            if caption and await car_tour(msg, actor, [x['b64'] for x in payload.get('images', [])] or [b64], caption):
                return
            out = await api('/api/call/turn', {'message': f'{seen}\n{caption}'.strip() if seen else caption,
                                               **payload, **reply_target(msg),
                                               'textOnly': True, 'channel': 'message'}, actor, 180)
            await reply_out(msg, out)
        elif msg.text and PASSCODE_CMD.match(msg.text.strip()) and actor == speaker.OWNER:
            speaker.set_passcode(PASSCODE_CMD.match(msg.text.strip()).group(1))
            try:
                await msg.delete()   # le code ne reste pas écrit dans la conversation
            except Exception:
                pass
            await app.send_message(uid, '🔐 Code secret enregistré (message effacé). Si un jour je ne reconnais pas ta voix '
                                        'au téléphone, je te le demanderai.')
        elif msg.text and GUARD_CMD.match(msg.text.strip()) and actor == speaker.OWNER:
            on = GUARD_CMD.match(msg.text.strip()).group(1).lower() in ('on', 'oui')
            speaker.set_guard(on)
            await app.send_message(uid, '🔐 Vérification de la voix ACTIVÉE : au téléphone je vérifie que c\'est toi avant de parler affaires.'
                                   if on else '🔓 Vérification de la voix désactivée : ton compte Telegram suffit, je te parle direct.')
        elif msg.text and FACE_CALLS_CMD.match(msg.text.strip()) and actor == speaker.OWNER:
            on = FACE_CALLS_CMD.match(msg.text.strip()).group(1).lower() in ('on', 'oui')
            NO_FACE.parent.mkdir(exist_ok=True)
            NO_FACE.unlink(missing_ok=True) if on else NO_FACE.touch()
            await app.send_message(uid, '🙂 Visage activé : pendant nos appels tu me vois (petit bonhomme qui parle et t\'écoute).'
                                   if on else '🔈 Visage désactivé : appels en son seul. « visage on » pour me revoir.')
        elif msg.text and CLAUDE_CALLS_CMD.match(msg.text.strip()) and actor == speaker.OWNER:
            on = CLAUDE_CALLS_CMD.match(msg.text.strip()).group(1).lower() in ('on', 'oui')
            CLAUDE_CALLS.parent.mkdir(exist_ok=True)
            CLAUDE_CALLS.touch() if on else CLAUDE_CALLS.unlink(missing_ok=True)
            await app.send_message(uid, '🧠 Appels sur le cerveau Claude : je t\'entends et je réfléchis avec tous mes outils '
                                        '(réponse ~2-3 s, utilise ton crédit Claude). « appels claude off » pour revenir à la voix gratuite.'
                                   if on else '⚡ Appels sur la voix gratuite (Gemini), avec bascule automatique sur Claude si elle bloque. '
                                              '« appels claude on » pour tout passer sur Claude.')
        elif msg.text and actor == speaker.OWNER and TRAD_STOP.match(msg.text):
            trad_until.pop(uid, None)
            await msg.reply_text('Traducteur arrêté.')
        elif msg.text and actor == speaker.OWNER and TRAD_CMD.match(msg.text):
            trad_until[uid] = (time.monotonic() + 2700, TRAD_CMD.match(msg.text).group(1) or 'néerlandais')
            await msg.reply_text(f'🌍 Traducteur prêt ({trad_until[uid][1]}). Envoie un vocal quand tu parles, un autre quand il parle. '
                                 'Tes messages écrits restent entre nous. Pour finir : « stop traducteur ».')
        elif msg.text and VOICE_CMD.match(msg.text.strip()):
            await voice_command(msg, actor, VOICE_CMD.match(msg.text.strip()).group(1))
        elif msg.text:
            waiting = photo_wait.get(uid)
            if waiting is not None and not waiting.done():   # légende de la photo qui vient d'arriver : partira avec elle
                waiting.set_result(msg.text)
                return
            kept = last_sound.get(uid)
            if kept and time.monotonic() - kept[0] < 600 and SOUND_CMD.search(msg.text):
                last_sound.pop(uid, None)
                if await car_sound(msg, actor, kept[1], msg.text):
                    return
            key = (uid, norm_text(msg.text))
            started = running_texts.get(key)
            if key[1] and started is not None and time.monotonic() - started < DUP_WINDOW_S:
                log.info('même message renvoyé pendant le tour en cours → pas de 2e réponse')
                await msg.reply_text('👍 Bien reçu, je réponds déjà à ce message — deux secondes.')
                return
            remember_text(uid, msg.id, msg.text)
            running_texts[key] = time.monotonic()
            try:
                await app.send_chat_action(uid, enums.ChatAction.TYPING)
                # 180 s : sans crédit Claude, le cerveau de secours peut dépasser 90 s (23/10 6h42 : 2 × « souci technique »)
                out = await turn_with_resume(msg, {'message': msg.text, **await quoted_photo(msg), 'textOnly': True, 'channel': 'message'}, actor, 180)
            finally:
                running_texts.pop(key, None)
            await reply_out(msg, out)
        else:
            # 30/11 : plus AUCUN message sans réponse (la vidéo ronde de 18h45 était tombée dans ce trou).
            # Tout ce qui n'a pas de branche (sticker, GIF, contact, fichier inconnu, vidéo d'un associé…) part au cerveau
            # avec une description, ou reçoit au moins une réponse honnête.
            what = None
            if msg.contact:
                c = msg.contact
                what = f"[Il t'a partagé un CONTACT : {' '.join(x for x in (c.first_name, c.last_name) if x)} — {c.phone_number or 'sans numéro'}. Demande ce qu'il veut en faire (l'enregistrer, lui écrire…) si ce n'est pas clair.]"
            elif msg.sticker:
                what = f"[Il t'a envoyé un sticker {msg.sticker.emoji or ''} : réponds brièvement et naturellement, comme à cet emoji.]"
            elif msg.animation:
                what = '[Il t\'a envoyé un GIF : réponds brièvement et naturellement.]'
            elif msg.dice:
                what = f'[Il a lancé un dé Telegram {msg.dice.emoji} → {msg.dice.value}. Réponds en une ligne, avec humour.]'
            elif msg.poll:
                what = f"[Il t'a envoyé un sondage : « {msg.poll.question} » — options : {', '.join(o.text for o in msg.poll.options)}. Donne ton avis.]"
            elif msg.document:
                what = f"[Il t'a envoyé un fichier « {msg.document.file_name or '?'} » ({msg.document.mime_type or 'type inconnu'}) que tu ne peux pas ouvrir : dis-le en une ligne et propose qu'il l'envoie en PDF, photo ou texte.]"
            if what:
                await app.send_chat_action(uid, enums.ChatAction.TYPING)
                body_txt = what + (f'\nSon texte : {msg.caption}' if msg.caption else '')
                out = await turn_with_resume(msg, {'message': body_txt, 'textOnly': True, 'channel': 'message'}, actor, 180)
                await reply_out(msg, out)
            elif msg.video or msg.video_note:
                await msg.reply_text('🎥 Je ne lis les vidéos que pour Kouider. Écris-moi ce que tu veux en texte ou en vocal.')
            elif msg.media is not None and not msg.service:   # 30/11 19h41 : la ligne « Appel sortant » (media None) n'est pas un message
                log.warning('message de type inconnu reçu (%s) → réponse honnête', msg.media)
                await msg.reply_text("Je n'arrive pas à lire ce type de message. Envoie-le moi en texte, vocal ou photo 🙏")
    except Exception as e:
        log.error('message échoué: %s %r', e, e)
        # 01/11 13h19 : 502 « Application failed to respond » = Railway redémarrait (mise à jour poussée à la même seconde) ;
        # le tour continue souvent côté serveur → on ne renvoie pas tout seul (doublon), on le dit clairement
        restarting = isinstance(e, RuntimeError) and any(f'HTTP {c}' in str(e) for c in (502, 503, 504))
        await msg.reply_text('⚠️ Ma mémoire est toujours coupée, je n\'ai pas pu traiter ton message. Renvoie-le un peu plus tard.' if 'DB_DOWN' in str(e) else
                             '⏳ Je n\'ai pas réussi à te répondre à temps (serveur lent). Renvoie ton message, je le reprends.'
                             if isinstance(e, asyncio.TimeoutError) else
                             '🔄 Le serveur redémarrait (mise à jour) pendant ton message. Si ma réponse n\'arrive pas d\'ici une minute, renvoie-le.'
                             if restarting else 'Petit souci technique, réessaie dans un instant.')


@app.on_edited_message(pfilters.private & pfilters.incoming & pfilters.text)
async def on_edited(_, msg: Message) -> None:
    """Message texte modifié dans Telegram → nouvelle réponse sur la version corrigée (voir EDIT_WINDOW_S)."""
    uid = msg.from_user.id if msg.from_user else 0
    actor = peer_actor.get(uid)
    prev = recent_texts.get((uid, msg.id))
    if actor is None or prev is None or time.monotonic() - prev[1] > EDIT_WINDOW_S:
        return   # ancien message, commande, ou message pas passé par le cerveau
    old, t0 = prev
    new = msg.text or ''
    if norm_text(new) == norm_text(old) or not norm_text(new):
        return   # réaction / mise en forme seulement : le texte n'a pas changé
    recent_texts[(uid, msg.id)] = (new, t0)
    log.info('message %s corrigé par %s → nouvelle réponse', msg.id, actor)
    try:
        await app.send_chat_action(uid, enums.ChatAction.TYPING)
        ts = int((msg.edit_date.timestamp() if getattr(msg, 'edit_date', None) else time.time()))
        out = await turn_with_resume(msg, {'message': edit_body(old, new), 'textOnly': True, 'channel': 'message',
                                           'turnId': f'tg:{msg.chat.id}:{msg.id}:e{ts}'}, actor, 180)
        if out.get('text'):
            out = {**out, 'text': '✏️ ' + out['text']}
        await reply_out(msg, out)
    except Exception as e:
        log.error('message corrigé échoué: %s %r', e, e)


@app.on_raw_update(group=-1)
async def on_raw_geo(client, update, users, chats) -> None:
    """Position (et position EN DIRECT) lue en brut : Pyrogram ne parse pas une position en direct
    « jusqu'à ce que je l'arrête » (période infinie) → msg.location vide. Telegram modifie le même
    message à chaque déplacement (UpdateEditMessage)."""
    if not isinstance(update, (raw.types.UpdateNewMessage, raw.types.UpdateEditMessage)):
        return
    m = update.message
    media = getattr(m, 'media', None)
    if getattr(m, 'out', True) or not isinstance(media, (raw.types.MessageMediaGeo, raw.types.MessageMediaGeoLive)):
        return
    if not isinstance(getattr(m, 'peer_id', None), raw.types.PeerUser):
        return
    geo = media.geo
    actor = peer_actor.get(m.peer_id.user_id)
    if actor is None or not isinstance(geo, raw.types.GeoPoint):
        return
    try:
        # 07/11 : heure RÉELLE de la position (Telegram) + précision → vitesse radar juste (avant : heure d'arrivée au serveur)
        ts = getattr(m, 'edit_date', None) or getattr(m, 'date', None)
        body = {'lat': geo.lat, 'lng': geo.long}
        if ts:
            body['t'] = int(ts.timestamp() * 1000) if hasattr(ts, 'timestamp') else int(ts) * 1000
        if getattr(geo, 'accuracy_radius', None):
            body['acc'] = int(geo.accuracy_radius)
        await api('/api/call/location', body, actor, 15)
        if isinstance(update, raw.types.UpdateNewMessage):
            live = isinstance(media, raw.types.MessageMediaGeoLive)
            log.info('position %s reçue de %s', 'en direct' if live else 'fixe', actor)
            await client.send_message(m.peer_id.user_id, '📍 Position en direct reçue. Je calcule tes trajets avec le trafic '
                                      'depuis là où tu es et je vois si tu es bien parti.' if live else
                                      '📍 Position reçue. Pour que je suive tes départs, partage-la « en direct » '
                                      '(jusqu\'à ce que tu l\'arrêtes).')
    except Exception as e:
        log.warning('position: %s', e)


async def reply_voice_pcm(msg: Message, pcm: bytes) -> None:
    ogg = tempfile.mktemp(prefix='dzv_', suffix='.ogg')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(IN_RATE), '-ac', '1', '-i', '-',
                    '-c:a', 'libopus', '-b:a', '48k', ogg], input=pcm, check=True, timeout=30)
    try:
        await msg.reply_voice(ogg)
    finally:
        os.unlink(ogg)


# « voix » → échantillons ; « voix 3 » / « voix marin » → la choisir (appels + vocaux)
VOICE_CMD = re.compile(r'^voix(?:\s+(\w+))?\s*$', re.I)
VOICE_SAMPLE = 'Salut Kouider, c\'est Dzaryx. Tu as deux nouvelles réservations aujourd\'hui, je te les lis ?'


async def voice_command(msg: Message, actor: str, choice: str | None) -> None:
    cur = await api('/api/call/voice', {}, actor, 15)
    voices: list[str] = cur['voices']
    if choice:
        v = voices[int(choice) - 1] if choice.isdigit() and 0 < int(choice) <= len(voices) else choice.lower()
        if v not in voices:
            await msg.reply_text(f'Je ne connais pas cette voix. Choix : 1 à {len(voices)}.')
            return
        await api('/api/call/voice', {'voice': v}, actor, 15)
        await msg.reply_text(f'C\'est noté : voix {voices.index(v) + 1} ({v}) pour les appels et les vocaux.')
        return
    await msg.reply_text(f'Voici {len(voices)} voix. Réponds « voix 2 » (par exemple) pour choisir. Actuelle : {voices.index(cur["voice"]) + 1}.')
    for i, v in enumerate(voices, 1):
        try:
            await app.send_chat_action(msg.chat.id, enums.ChatAction.RECORD_AUDIO)
            pcm = await speak(http, api, VOICE_SAMPLE, actor, voice=v)
            ogg = tempfile.mktemp(prefix='dzs_', suffix='.ogg')
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(IN_RATE), '-ac', '1', '-i', '-',
                            '-c:a', 'libopus', '-b:a', '48k', ogg], input=pcm, check=True, timeout=30)
            await app.send_voice(msg.chat.id, ogg, caption=f'Voix {i}' + (' (actuelle)' if v == cur['voice'] else ''))
            os.unlink(ogg)
        except Exception as e:
            log.error('échantillon %s: %s', v, e)


# ── Boîte d'envoi : messages à Kouider déposés par d'autres scripts du VPS (récap de session…) ──
OUTBOX = HERE / 'outbox'


ALARM_MP3 = FILLER_DIR / 'alarm.mp3'
ALARM_TEXT = ("Allô Kouider, c'est Dzaryx. Alerte : le serveur principal ne répond plus depuis plusieurs minutes. "
              "Je ne peux plus répondre ni aux clients ni à toi. Les détails sont sur Telegram.")


async def alarm_call(uid: int, text: str) -> None:
    """Appel d'alarme SANS le backend (surveillance VPS : Railway en panne) : sonne, lit un message, raccroche.
    Voix générée si le backend répond, sinon le message préenregistré alarm.mp3."""
    if uid in active:
        log.info('alarme : déjà en appel, message écrit seulement')
        return
    path = str(ALARM_MP3)
    if text and text != ALARM_TEXT:
        try:
            path = save_mp3((await api('/api/tts', {'text': text}, 'kouider', 20))['audio'])
        except Exception as e:
            log.warning('alarme : voix indisponible (%s) → message préenregistré', e)
    if not Path(path).exists():
        log.error('alarme : aucun message audio')
        return
    last_call[uid] = time.monotonic()
    try:
        await calls.play(uid, MediaStream(path, AudioParameters(48000, 1), video_flags=MediaStream.Flags.IGNORE),
                         CallConfig(timeout=45))
        await asyncio.sleep(mp3_duration(path) * 2 + 2)     # le temps de décrocher puis d'écouter
        log.info('alarme : appel passé')
    except Exception as e:
        log.warning('alarme : pas décroché (%s)', e)
    finally:
        try:
            await calls.leave_call(uid)
        except Exception:
            pass


outbox_tries: dict[str, int] = {}


async def outbox_loop() -> None:
    """Toutes les 3 s : envoie à Kouider, dans l'ordre des noms, les fichiers tgcall/outbox/*.txt
    (avec la photo <même nom>.jpg si elle existe), puis les supprime. Un fichier *.call (texte à dire,
    vide = alarme serveur) le fait appeler en plus."""
    OUTBOX.mkdir(exist_ok=True)
    while True:
        await asyncio.sleep(3)
        uid = actor_peer.get('kouider')
        if not uid:
            continue
        for call in sorted(OUTBOX.glob('*.call')):
            text = call.read_text(encoding='utf-8').strip() or ALARM_TEXT
            call.unlink(missing_ok=True)
            log.info('outbox → appel d\'alarme : %s', call.name)
            asyncio.create_task(alarm_call(uid, text))
        for txt in sorted(OUTBOX.glob('*.txt')):
            img = txt.with_suffix('.jpg')
            # document joint : même nom, autre extension (pdf, docx, xlsx… — déposé par le PC cloud)
            docs = [f for f in OUTBOX.glob(txt.stem + '.*') if f.suffix.lower() not in ('.txt', '.jpg', '.call')]
            try:
                text = txt.read_text(encoding='utf-8').strip()
                if docs:
                    for doc in docs:
                        if doc.suffix.lower() in ('.mp4', '.mov', '.m4v'):
                            # 30/11 : vidéo = vraie vidéo lisible dans Telegram (avant : fichier « mp4 » que l'iPhone n'ouvrait pas)
                            meta = await _video_meta(doc)
                            await app.send_video(uid, str(doc), caption=text[:1000], supports_streaming=True,
                                                 file_name=f'{txt.stem}{doc.suffix.lower()}', **meta)
                            continue
                        await app.send_document(uid, str(doc), caption=text[:1000],
                                                file_name=doc.name[len(txt.stem) + 1:] or doc.name)   # « <stamp>.<nom d'origine> »
                elif img.exists():
                    await app.send_photo(uid, str(img), caption=text[:1000])
                elif text:
                    await app.send_message(uid, text[:4000])
                log.info('outbox → kouider : %s', txt.name)
                await asyncio.sleep(1.5)
            except Exception as e:
                # 18/12 : un envoi raté supprimait le message (alerte de panne perdue) → gardé et renvoyé.
                # Coupure réseau : tant qu'elle dure ; autre erreur (fichier illisible…) : 5 essais puis abandon.
                net = isinstance(e, (OSError, asyncio.TimeoutError))
                outbox_tries[txt.name] = outbox_tries.get(txt.name, 0) + (0 if net else 1)
                log.error('outbox %s: %s', txt.name, e)
                if outbox_tries[txt.name] < 5:
                    await asyncio.sleep(10)
                    continue
            outbox_tries.pop(txt.name, None)
            txt.unlink(missing_ok=True)
            img.unlink(missing_ok=True)
            for doc in docs:
                doc.unlink(missing_ok=True)


async def _video_meta(path) -> dict:
    """Durée / largeur / hauteur (ffprobe) pour que Telegram affiche la vidéo en lecture directe."""
    try:
        proc = await asyncio.create_subprocess_exec(
            'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration',
            '-of', 'default=nw=1', str(path), stdout=asyncio.subprocess.PIPE)
        out, _ = await asyncio.wait_for(proc.communicate(), 20)
        kv = dict(l.split('=', 1) for l in out.decode().splitlines() if '=' in l)
        return {'width': int(kv['width']), 'height': int(kv['height']), 'duration': int(float(kv['duration']))}
    except Exception:
        return {}


# ── Démarrage ────────────────────────────────────────────────────────────────

async def catch_up_missed() -> None:
    """30/11 19h43 : « Annule ma séance de demain… » envoyé pendant un redémarrage de dzaryx-tg → jamais reçu, jamais
    répondu. Au démarrage : tout message reçu dans les 30 dernières minutes APRÈS la dernière parole de Dzaryx est traité.
    (Même turnId côté serveur → si une réponse était déjà calculée, pas de doublon.)"""
    await asyncio.sleep(3)
    import datetime as _dt
    for uid in list(peer_actor):
        try:
            pending = []
            async for m in app.get_chat_history(uid, limit=15):
                if m.outgoing:          # Dzaryx a parlé après : tout ce qui est avant a eu sa réponse
                    break
                d = m.date
                if d is None:
                    continue
                age = (_dt.datetime.now(d.tzinfo) - d).total_seconds() if d.tzinfo else time.time() - d.timestamp()
                if age > 1800:
                    break
                if m.service or (m.media is None and not m.text):
                    continue
                pending.append(m)
            for m in reversed(pending):
                log.info('rattrapage : message de %s reçu pendant le redémarrage → je le traite', peer_actor.get(uid))
                await on_message(app, m)
        except Exception as e:
            log.warning('rattrapage %s: %s', uid, e)


async def crashed_call() -> None:
    """Appel coupé par un plantage : ce que Dzaryx voulait dire part par écrit, une seule fois, sans rappeler."""
    if not CALL_MARK.exists():
        return
    try:
        m = json.loads(CALL_MARK.read_text())
        CALL_MARK.unlink(missing_ok=True)   # effacé AVANT l'envoi : jamais deux fois
        if time.time() - float(m['at']) > CRASH_MAX_AGE_S or m['uid'] not in peer_actor:
            return
        reason = strip_greeting(m.get('greeting') or '')
        if m.get('outgoing') and reason:
            await app.send_message(m['uid'], f"📞 Mon appel a coupé, c'était un bug de mon côté. Je voulais te dire :\n{reason}\n\nRéponds-moi ici ou rappelle-moi.")
        else:
            await app.send_message(m['uid'], "📞 L'appel a coupé, c'était un bug de mon côté. Tu peux me rappeler.")
        log.warning('appel coupé par un plantage → message écrit envoyé')
    except Exception as e:
        log.error('appel coupé: %s', e)


async def main() -> None:
    global http
    http = aiohttp.ClientSession()
    await calls.start()
    me = await app.get_me()
    log.info('connecté en tant que %s (@%s)', me.first_name, me.username)
    for actor, ref in PEERS.items():
        try:
            u = await app.get_users(int(ref) if ref.lstrip('-').isdigit() else ref)
            peer_actor[u.id] = actor
            actor_peer[actor] = u.id
            log.info('%s = %s (id %s)', actor, u.first_name, u.id)
        except Exception as e:
            log.error('%s introuvable (%s): %s — il doit d\'abord écrire au compte Dzaryx', actor, ref, e)
    await crashed_call()
    await ensure_fillers()
    if not ALARM_MP3.exists():
        try:
            ALARM_MP3.write_bytes(base64.b64decode((await api('/api/tts', {'text': ALARM_TEXT}, 'kouider', 30))['audio']))
        except Exception as e:
            log.warning('message d\'alarme non généré: %s', e)
    asyncio.create_task(poll_pending())
    asyncio.create_task(heartbeat())
    asyncio.create_task(outbox_loop())
    asyncio.create_task(mypub_worker())
    asyncio.create_task(catch_up_missed())
    await asyncio.Event().wait()


if __name__ == '__main__':
    app.run(main())
