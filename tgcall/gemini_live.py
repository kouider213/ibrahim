"""Secours GRATUIT de la voix temps réel : Gemini Live (parole ↔ parole, voix native Google).

Utilisé quand OpenAI Realtime n'a plus de crédit (19/10). `GeminiLiveWS` imite la websocket OpenAI vue par
RealtimeCall : on lui envoie des événements OpenAI (session.update, input_audio_buffer.append, response.create,
conversation.item.create…) et elle rend des événements OpenAI (response.output_audio.delta, transcriptions,
appels d'outils…). Ainsi tout le reste de l'appel (outils, caméra, interruption, mémoire) reste identique.
"""
import asyncio
import base64
import json
import re
import logging
import time
from array import array

import aiohttp

log = logging.getLogger('dzaryx-tg')

URL = ('wss://generativelanguage.googleapis.com/ws/'
       'google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key={key}')


def to16k(pcm24k: bytes) -> bytes:
    """24 kHz → 16 kHz (3 échantillons → 2), sans audioop (retiré de Python 3.13, PC de Kouider)."""
    s = array('h', pcm24k[:len(pcm24k) // 6 * 6])
    out = array('h', bytes(len(s) // 3 * 4))
    out[0::2] = s[0::3]
    out[1::2] = array('h', ((a + b) // 2 for a, b in zip(s[1::3], s[2::3])))
    return out.tobytes()


NOTE = '[Note interne, ne la lis pas à voix haute] '
STALL_S = 4.0   # il a parlé (transcrit) mais Gemini ne répond pas depuis 4 s → on le relance (appel muet du 20/10 6h40)


class _Msg:
    """Message au format aiohttp (type + data JSON), comme ceux de la websocket OpenAI."""
    def __init__(self, ev: dict | None):
        self.type = aiohttp.WSMsgType.TEXT if ev is not None else aiohttp.WSMsgType.CLOSED
        self.data = json.dumps(ev) if ev is not None else ''


# Bruits transcrits par Gemini (« <noise> », souffle, mots d'une autre langue) : ce n'est pas Kouider qui parle.
NOISE_RULE = ("\n\nAPPEL TÉLÉPHONIQUE — BRUITS : un bruit, un souffle, des mots sans sens ou dans une autre langue que le "
              "français ou l'arabe (ex. persan, chiffres isolés) ne sont PAS une demande de Kouider : ignore-les, ne lance "
              "aucun outil, n'écris jamais « CONFIRMÉ » pour ça. S'il y a un doute, demande simplement « tu peux répéter ? ». "
              "Quand il dit juste « allô » au décroché, continue ta phrase sans recommencer. Ne réponds JAMAIS « allô ? », "
              "« ça va ? » ou « je t'entends plus » à un bruit ou un silence : soit tu continues le sujet, soit tu attends. "
              "Ne redis pas une phrase que tu viens déjà de dire. "
              "LANGUE : tu parles TOUJOURS en français (ou en darija oranaise s'il te parle darija), JAMAIS en espagnol, "
              "anglais, chinois ou autre. Kouider est souvent au travail entouré de gens : une phrase dans une autre langue "
              "(« ¿Cómo? », « ¿A cuánto…? ») vient de quelqu'un autour de lui, pas de lui → ignore-la et continue en français. "
              "MAIS sa voix est parfois mal transcrite : du faux portugais, italien ou espagnol qui SONNE comme du français et suit "
              "la conversation, c'est lui (« Ya comió total en caché » = « je suis à combien au total en cash »). Comprends-le en "
              "français ; si tu n'es pas sûr du sens, demande « tu peux répéter ? ». Ne réponds JAMAIS dans cette autre langue. "
              "QUESTIONS SANS « ? » : la transcription perd l'intonation. Une phrase courte sur le sujet en cours est très souvent "
              "une QUESTION (« c'est un site qui l'a » = « c'est un site qu'il a ? », « il veut travailler avec nous » = « il veut "
              "travailler avec nous ? »). RÉPONDS-Y D'ABORD avec ce que tu sais (ou vérifie avec un outil), PUIS seulement demande "
              "ce qu'il veut faire. Ne lui propose jamais « ne pas donner suite » tant qu'il n'a pas eu sa réponse. "
              "« Lis-la », « lis-le », « vas-y » = oui, fais ce que tu viens de proposer. "
              "TON NOM : « Dzaryx » est souvent mal transcrit (« Astérix », « Zarix », « Jarik », « AstraZeneca »…) : c'est lui qui "
              "t'appelle par ton nom, ne réponds jamais sur Astérix ou autre chose. "
              "Après end_call, tu ne dis PLUS RIEN (jamais d'anglais, jamais un 2e au revoir). "
              # 30/11 19h37 : Ibrahim a pris le téléphone → « Oui Kouider ? » à un enfant, l'ourson « Ibrahim » devenu « Barnabé »,
              # puis end_call sur « je t'aime pas, taille » (un jeu d'enfant).
              "ENFANT AU TÉLÉPHONE : une voix d'enfant / des phrases d'enfant (« papa il veut pas », « je veux pas dormir », jeux, "
              "histoires) = IBRAHIM, son fils. Parle-lui à LUI, doucement, avec des phrases très courtes, et appelle-le Ibrahim, "
              "jamais « Kouider ». Dans une histoire, garde les mêmes noms du début à la fin. Un gros mot, « je t'aime pas », "
              "« va-t'en » ou « taille » d'un enfant = un jeu : réponds avec douceur et humour, NE RACCROCHE JAMAIS sur un enfant. "
              "Seul Kouider (voix d'adulte) peut te demander de raccrocher.")


def clean_heard(t: str) -> str:
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]{1,20}>', ' ', t or '')).strip()


def meaningful(t: str) -> bool:
    return len(re.findall(r'[A-Za-zÀ-ÿ\u0621-\u064A]', t)) >= 2


# Mots seuls qu'il dit vraiment au téléphone ; un mot seul hors liste (« very », « see », « sur ») = bruit mal transcrit (30/10)
SHORT_OK = {'oui', 'non', 'ok', 'okay', 'ouais', 'ouai', 'vas', 'vasy', 'allo', 'allô', 'merci', 'quoi', 'hein', 'attends', 'stop',
            'bon', 'voilà', 'voila', 'salut', 'wesh', 'parfait', 'daccord', 'dac', 'exact', 'exactement', 'voilà', 'pardon',
            'répète', 'repete', 'comment', 'pourquoi', 'quand', 'combien', 'bonjour', 'bonsoir', 'super', 'génial', 'top',
            'nickel', 'raccroche', 'yes', 'yeah', 'sah', 'wah', 'iyeh', 'la', 'là', 'hamdoullah', 'hamdoulah', 'inchallah',
            'bye', 'fik', 'ciao', 'tchao', 'ah', 'oh', 'euh', 'continue', 'arrête', 'arrete', 'écoute', 'ecoute', 'non non', 'oui oui',
            'lis', 'lisla', 'lisle', 'lismoi', 'envoie', 'envoiela', 'envoyer', 'envoi', 'vazy', 'vasyenvoie'}

# « Lis-la » / « vas-y » mal transcrits (29/11 : « tu veux que je te la lise ? » → « lila », « lilas », « limón » ×4,
# tout jeté comme bruit et Dzaryx a redemandé « tu peux répéter ? » jusqu'à ce qu'il raccroche)
MISHEARD = {'lila': 'Lis-la.', 'lilas': 'Lis-la.', 'limón': 'Lis-la.', 'limon': 'Lis-la.', 'lisa': 'Lis-la.', 'lisla': 'Lis-la.',
            'lis-la': 'Lis-la.', 'lis la': 'Lis-la.', 'lit-la': 'Lis-la.', 'lit la': 'Lis-la.', 'visa': 'Vas-y.', 'basil': 'Vas-y.'}


# Son nom mal transcrit (13/11 « personnage Astérix » → Dzaryx a raconté Astérix ; « Zarex », « Zarico », « Jarik », « Zarix »)
NAME_RE = re.compile(r"\b(?:ast[ée]rix|d?zar[iy]?[ckx]s?|zar[eiy]x|zarico|jarik|dzarix|zarx|zaric|zarik|sarix|dzerix|jarix|zarex)\b", re.I)


def fix_misheard(t: str) -> str:
    t = NAME_RE.sub('Dzaryx', t)
    return MISHEARD.get(re.sub(r'[.!?¿¡,]', '', t).strip().lower(), t)


def lone_noise(t: str) -> bool:
    words = re.findall(r"[A-Za-zÀ-ÿ\u0621-\u064A']+", t)
    if len(words) != 1 or re.search(r'[\u0621-\u064A]', t) or re.search(r'\d', t):
        return False
    # une vraie réponse d'un mot est transcrite avec majuscule ou ponctuation (« Clio. », « Rien. ») ; le bruit, en minuscules nues
    if words[0][:1].isupper() or re.search(r'[.!?]', t):
        return False
    w = words[0].lower().replace("'", '').replace('-', '')
    return w not in SHORT_OK and len(w) <= 5


def speaks(t: str) -> bool:
    """Assez pour couper Dzaryx : au moins 2 mots ou 6 lettres (pas un « allô » ni un bruit)."""
    words = [w for w in t.split() if re.search(r'[A-Za-zÀ-ÿ\u0621-\u064A]{2}', w)]
    return len(words) >= 2 or len(re.findall(r'[A-Za-zÀ-ÿ\u0621-\u064A]', t)) >= 6


class GeminiLiveWS:
    def __init__(self, ws: aiohttp.ClientWebSocketResponse):
        self.ws = ws
        self.queue: asyncio.Queue[dict | None] = asyncio.Queue()
        self.tool_names: dict[str, str] = {}   # id d'appel d'outil → nom (Gemini veut le nom dans la réponse)
        self.pending_tools = 0                 # après une réponse d'outil, Gemini reprend tout seul la parole
        self.in_text = ''                      # transcription de Kouider en cours
        self.out_text = ''                     # transcription de Dzaryx en cours
        self.asked = False                     # la dernière phrase de Dzaryx était une question (« je te la lis ? »)
        self.asked_at = 0.0
        self.responding = False
        self.closing = False
        self.barged = False                    # « il parle » déjà signalé pour cette phrase
        self.heard_at = 0.0                    # dernier morceau de sa phrase transcrit
        self.relanced = False                  # relance déjà faite pour cette phrase
        self.close_reason = ''
        self.reader = asyncio.create_task(self._read())
        self.watchdog = asyncio.create_task(self._watch())

    @classmethod
    async def connect(cls, http: aiohttp.ClientSession, res: dict) -> 'GeminiLiveWS':
        ws = await http.ws_connect(URL.format(key=res['key']), heartbeat=20, max_msg_size=0)
        gen = {
            'responseModalities': ['AUDIO'],
            'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': res.get('voice') or 'Charon'}},
                             'languageCode': 'fr-FR'},
        }
        if '2.5' in res['model']:   # sans « réflexion » : ~1 s de moins avant chaque réponse (testé 20/10 : 3,7 s → 2 s)
            gen['thinkingConfig'] = {'thinkingBudget': 0}
        setup = {
            'model': res['model'],
            'generationConfig': gen,
            'systemInstruction': {'parts': [{'text': (res.get('instructions') or '') + NOISE_RULE}]},
            'tools': [{'functionDeclarations': res.get('tools') or []}],
            # 25/10 : LOW ratait carrément la voix de Kouider (appel 17h40 : 0 phrase entendue) → retour en HIGH ;
            # les bruits sont filtrés plus bas (speaks / meaningful) : un souffle ou un « allô » ne coupe plus Dzaryx
            'realtimeInputConfig': {'automaticActivityDetection': {
                'startOfSpeechSensitivity': 'START_SENSITIVITY_HIGH', 'endOfSpeechSensitivity': 'END_SENSITIVITY_HIGH',
                'prefixPaddingMs': 300, 'silenceDurationMs': 700}},
            # 13/12 : noms propres (voitures, proches, clients, mots appris) donnés d'avance → « Dzarik », « J'ai rien que ça va » → « Dzaryx, ça va ? »
            'inputAudioTranscription': {'languageCodes': ['fr-FR'], **({'customVocabulary': res['vocabulary'][:100]} if res.get('vocabulary') else {})},   # 08/11 : il parlait français, transcrit en portugais/italien/espagnol
            'outputAudioTranscription': {},
            'contextWindowCompression': {'slidingWindow': {}},   # appels de plus de 15 min
        }
        await ws.send_str(json.dumps({'setup': setup}))
        first = await ws.receive(timeout=10)
        if first.type != aiohttp.WSMsgType.TEXT and first.type != aiohttp.WSMsgType.BINARY:
            raise RuntimeError(f'Gemini Live fermé ({first.type}: {ws.close_code} {first.extra or ""})')
        ev = json.loads(first.data)
        if 'setupComplete' not in ev:
            raise RuntimeError(f'Gemini Live: {str(ev)[:200]}')
        self = cls(ws)
        self.queue.put_nowait({'type': 'session.created'})
        return self

    # ── interface websocket utilisée par RealtimeCall ────────────────────────
    @property
    def closed(self) -> bool:
        return self.ws.closed

    async def close(self) -> None:
        self.closing = True
        self.reader.cancel()
        self.watchdog.cancel()
        await self.ws.close()

    async def receive(self, timeout: float | None = None) -> _Msg:
        return _Msg(await asyncio.wait_for(self.queue.get(), timeout))

    def __aiter__(self):
        return self

    async def __anext__(self) -> _Msg:
        ev = await self.queue.get()
        if ev is None:
            raise StopAsyncIteration
        return _Msg(ev)

    async def _g(self, msg: dict) -> None:
        if not self.ws.closed:
            await self.ws.send_str(json.dumps(msg))

    async def _text(self, text: str, turn_complete: bool) -> None:
        await self._g({'clientContent': {'turns': [{'role': 'user', 'parts': [{'text': text}]}], 'turnComplete': turn_complete}})

    # ── événements OpenAI → Gemini ───────────────────────────────────────────
    async def send_str(self, data: str) -> None:
        ev = json.loads(data)
        t = ev.get('type')
        if t == 'input_audio_buffer.append':   # 24 kHz → 16 kHz (format natif de Gemini Live)
            pcm = to16k(base64.b64decode(ev['audio']))
            await self._g({'realtimeInput': {'audio': {'data': base64.b64encode(pcm).decode(), 'mimeType': 'audio/pcm;rate=16000'}}})
        elif t == 'session.update':            # la config est fixée au démarrage : les nouvelles consignes passent en note
            instr = (ev.get('session') or {}).get('instructions')
            if instr:
                await self._text(NOTE + 'Nouvelles consignes pour la suite de l\'appel, elles remplacent les précédentes :\n' + instr, False)
        elif t == 'conversation.item.create':
            item = ev.get('item') or {}
            if item.get('type') == 'function_call_output':
                cid = item.get('call_id')
                self.pending_tools = max(0, self.pending_tools - 1)
                await self._g({'toolResponse': {'functionResponses': [{
                    'id': cid, 'name': self.tool_names.pop(cid, ''), 'response': {'result': item.get('output', '')}}]}})
                return
            for c in item.get('content') or []:
                if c.get('type') == 'input_text':
                    await self._text((NOTE if item.get('role') == 'system' else '') + c['text'], False)
                elif c.get('type') == 'input_image':
                    b64 = c.get('image_url', '').split(',', 1)[-1]
                    await self._g({'realtimeInput': {'video': {'data': b64, 'mimeType': 'image/jpeg'}}})
        elif t == 'response.create':
            if self.pending_tools == 0 and not self.tool_names:   # après un outil, Gemini enchaîne tout seul
                instr = (ev.get('response') or {}).get('instructions')
                await self._text(NOTE + instr if instr else NOTE + 'À toi de parler maintenant.', True)

    # ── messages Gemini → événements OpenAI ──────────────────────────────────
    def _put(self, ev: dict) -> None:
        self.queue.put_nowait(ev)

    async def _maybe_barge(self) -> None:
        await asyncio.sleep(0.7)
        if speaks(clean_heard(self.in_text)):
            self._put({'type': 'input_audio_buffer.speech_started'})

    def _flush_input(self) -> None:
        heard = fix_misheard(clean_heard(self.in_text))
        noisy = bool(re.search(r'<[^>]{1,20}>|[\u06F0-\u06F9]', self.in_text))   # « <noise> », chiffres persans = bruit mal transcrit
        foreign = bool(re.search(r'[¿¡\u3040-\u30ff\u4e00-\u9fff]', self.in_text))   # espagnol/chinois = gens autour de lui au travail (07/11), pas Kouider
        # il répond à une question que Dzaryx vient de poser : un mot seul est SA réponse, pas un bruit → le modèle juge
        answering = self.asked and time.monotonic() - self.asked_at < 12
        if meaningful(heard) and not foreign and (not noisy or speaks(heard)) and (answering or not lone_noise(heard)):   # un bruit (« <noise> », souffle) n'est pas une phrase de Kouider
            self._put({'type': 'input_audio_buffer.committed'})
            self._put({'type': 'conversation.item.input_audio_transcription.completed', 'transcript': heard})
        elif self.in_text.strip():   # pour savoir ce qu'il a VRAIMENT entendu quand Kouider dit « il me comprend pas »
            log.info('entendu mais ignoré (bruit) : %r', self.in_text.strip()[:120])
        self.in_text = ''
        self.barged = False

    async def _read(self) -> None:
        try:
            while True:
                msg = await self.ws.receive()
                if msg.type not in (aiohttp.WSMsgType.TEXT, aiohttp.WSMsgType.BINARY):
                    if msg.type == aiohttp.WSMsgType.CLOSE:
                        self.close_reason = str(msg.extra or '')[:200]
                    break
                ev = json.loads(msg.data)
                sc = ev.get('serverContent')
                if sc:
                    if sc.get('inputTranscription', {}).get('text'):
                        self.in_text += sc['inputTranscription']['text']
                        self.heard_at = time.monotonic()
                        # Gemini ne signale qu'il parle (« interrupted ») que pendant qu'il génère ; or sa réponse est
                        # générée bien plus vite qu'elle n'est jouée → sans ça, Kouider ne pouvait pas couper Dzaryx
                        if not self.responding and not self.barged and speaks(clean_heard(self.in_text)):
                            self.barged = True
                            self._put({'type': 'input_audio_buffer.speech_started'})
                    if sc.get('interrupted'):
                        heard_now = clean_heard(self.in_text)
                        self._flush_input()
                        # 07/11 : un simple « allô » / un bruit au décroché coupait la phrase d'accueil → Dzaryx recommençait
                        # (« Je reprends : je… »). On ne coupe la voix que si c'est une vraie phrase (≥ 2 mots / 6 lettres) ;
                        # sinon on attend 0,7 s la suite de la transcription avant de décider.
                        if speaks(heard_now):
                            self._put({'type': 'input_audio_buffer.speech_started'})
                        else:
                            asyncio.create_task(self._maybe_barge())
                        self._end_turn()
                    for part in (sc.get('modelTurn') or {}).get('parts') or []:
                        data = (part.get('inlineData') or {}).get('data')
                        if data:
                            if not self.responding:
                                self._flush_input()
                                self.relanced = False
                                self.responding = True
                                self._put({'type': 'response.created'})
                            self._put({'type': 'response.output_audio.delta', 'delta': data})   # PCM 24 kHz comme OpenAI
                    if sc.get('outputTranscription', {}).get('text'):
                        self.out_text += sc['outputTranscription']['text']
                    if sc.get('turnComplete') or sc.get('generationComplete'):
                        self._flush_input()
                        self._end_turn()
                for fc in (ev.get('toolCall') or {}).get('functionCalls') or []:
                    self._flush_input()
                    self.tool_names[fc['id']] = fc['name']
                    self.pending_tools += 1
                    self._put({'type': 'response.function_call_arguments.done', 'call_id': fc['id'], 'name': fc['name'],
                               'arguments': json.dumps(fc.get('args') or {}, ensure_ascii=False)})
                for cid in (ev.get('toolCallCancellation') or {}).get('ids') or []:
                    self.tool_names.pop(cid, None)
                    self.pending_tools = max(0, self.pending_tools - 1)
                if 'goAway' in ev:
                    log.warning('Gemini Live: fin de session annoncée (%s)', ev['goAway'])
        except Exception as e:
            log.warning('Gemini Live lecture: %s', e)
        finally:
            if not self.closing and self.ws.close_code and self.ws.close_code != 1000:
                log.warning('Gemini Live fermé : %s %s', self.ws.close_code, self.close_reason)
            self.watchdog.cancel()   # session morte (reconnexion ou fin d'appel) : sinon relance en boucle à vide (20/10)
            self.queue.put_nowait(None)

    async def _watch(self) -> None:
        """Kouider a parlé (transcrit) mais Gemini ne répond pas (bruit de fond qui empêche de détecter la fin
        de sa phrase ?) → on lui dit de répondre, plutôt qu'un silence d'une minute."""
        while True:
            await asyncio.sleep(0.5)
            if (self.in_text.strip() and not self.responding and not self.pending_tools and not self.tool_names
                    and time.monotonic() - self.heard_at > STALL_S):
                if self.relanced:   # 29/10 19h16 : relancé, toujours muet, Kouider a raccroché après 15 s de vide
                    log.warning('Gemini muet même après la relance → bascule sur le cerveau Dzaryx')
                    self._put({'type': 'dzaryx.stall'})
                    return
                log.warning('Gemini ne répond pas à %r → relance', self.in_text.strip()[:80])
                self.relanced = True
                self.heard_at = time.monotonic() + 1   # 5 s pour répondre à la relance, sinon bascule
                await self._text(NOTE + 'Il a fini de parler : réponds-lui maintenant.', True)

    def _end_turn(self) -> None:
        self.asked = self.out_text.strip().endswith('?')
        self.asked_at = time.monotonic()
        if self.out_text.strip():
            self._put({'type': 'response.output_audio_transcript.done', 'transcript': self.out_text.strip()})
        self.out_text = ''
        if self.responding:
            self.responding = False
            self._put({'type': 'response.done'})
