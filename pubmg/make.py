#!/usr/bin/env python3
"""30/11 PUBS « MOTION DESIGN » fabriquées par Dzaryx (même style que les pubs « Toute la famille », « 3 raisons », « Tout Oran »).

Lancé par l'agent du PC cloud (cloudpc/agent.py, événement cloud:pubmg) quand le cerveau (Railway) a écrit le script d'une pub :
  make.py <job.json>   job = {id, title, cfg: {scenes: [...], music?: 'in/xxx.mp3'}}
Étapes : voix naturelle par scène (ElevenLabs → Gemini) → horodatage des mots (Whisper Groq) → build.py (timeline + son)
→ render.cjs (Chrome, 30 i/s) → 2 mp4 (avec musique + sans musique) → stockage Supabase → POST /api/call/pub-mg-done.
Les moteurs (engine.html, build.py, render.cjs) et les images (seq/ cars/ sfx/ in/ pro/) sont dans ce dossier.
"""
import base64, difflib, json, os, re, shutil, subprocess, sys, time, traceback, unicodedata, urllib.request, wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV = {}
for line in (HERE.parent / '.env').read_text().splitlines():
    if '=' in line and not line.lstrip().startswith('#'):
        k, v = line.split('=', 1)
        ENV[k.strip()] = v.strip().strip('"').strip("'")
BACKEND = os.environ.get('CLOUDPC_BACKEND', 'https://ibrahim-backend-production.up.railway.app')
norm = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if unicodedata.category(c) != 'Mn' and c.isalnum())
log = lambda *a: print(time.strftime('%H:%M:%S'), *a, flush=True)


def http(url, data=None, headers=None, timeout=120):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method='POST' if data is not None else 'GET')
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def say_text(t):
    """Ce que la voix doit lire. Le site s'écrit fikconciergerie.com mais se dit « fik conciergerie point com ».
    30/11 Kouider : « à la fin il dit Fik Conciergerie en allemand » → la voix Rémy (multilingue) devine la langue PHRASE PAR
    PHRASE : « Fik Conciergerie. » toute seule = prononcée à l'étrangère. Une phrase de moins de 4 mots est collée à la suivante."""
    t = re.sub(r'fik ?conciergerie\.com', 'fik conciergerie point com', t, flags=re.I)
    parts = [p.strip() for p in re.split(r'(?<=[.!?…])\s+', t.strip()) if p.strip()]
    out = []
    for p in parts:
        if out and len(re.findall(r"[\wÀ-ÿ']+", out[-1])) < 4:
            out[-1] = out[-1].rstrip('.!?… ') + ', ' + p[0].lower() + p[1:]
        else:
            out.append(p)
    if len(out) > 1 and len(re.findall(r"[\wÀ-ÿ']+", out[-1])) < 4:   # dernière phrase trop courte → collée à la précédente
        last = out.pop(); out[-1] = out[-1].rstrip('.!?… ') + ', ' + last[0].lower() + last[1:]
    return ' '.join(out)


# ── 1. Voix ──────────────────────────────────────────────────────────────────
def tts_eleven(text, prev, nxt):
    key, voice = ENV.get('ELEVENLABS_API_KEY'), ENV.get('ELEVENLABS_VOICE_ID')
    if not key or not voice:
        raise RuntimeError('ElevenLabs absent')
    body = {'text': text, 'model_id': 'eleven_multilingual_v2', 'previous_text': prev, 'next_text': nxt,
            'voice_settings': {'stability': 0.42, 'similarity_boost': 0.8, 'style': 0.35, 'use_speaker_boost': True}}
    return http(f'https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128', json.dumps(body).encode(),
                {'xi-api-key': key, 'Content-Type': 'application/json'}, 90)


def tts_gemini(text, out_mp3, voice='Achird'):
    keys = [k for k in ([ENV.get('GEMINI_API_KEY')] + (ENV.get('GEMINI_API_KEYS') or '').split(',')) if k]
    last = None
    for key in keys:
        try:
            body = {'contents': [{'parts': [{'text': f'Voix off de pub TikTok, ton chaleureux et dynamique, français naturel : {text}'}]}],
                    'generationConfig': {'responseModalities': ['AUDIO'], 'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': voice}}}}}
            r = json.loads(http(f'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key={key}',
                                json.dumps(body).encode(), {'Content-Type': 'application/json'}, 120))
            pcm = base64.b64decode(r['candidates'][0]['content']['parts'][0]['inlineData']['data'])
            wav = out_mp3 + '.wav'
            with wave.open(wav, 'wb') as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-b:a', '128k', out_mp3], check=True)
            os.unlink(wav)
            return
        except Exception as e:  # clé suivante
            last = e
    raise RuntimeError(f'Gemini TTS : {last}')


def tone(i, n, s):
    """27/12 « améliore la voix de la pub » : même voix, mais elle joue. Accroche vive, milieu rythmé, fin posée pour bien entendre l'adresse."""
    if i == 0:
        return {'rate': '+11%', 'pitch': '+5Hz'}
    if s['type'] == 'cta' or i == n - 1:
        return {'rate': '+5%', 'pitch': '+1Hz'}
    return {'rate': '+10%', 'pitch': '+4Hz' if i % 2 else '+2Hz'}


# Studio : grave inutile coupé, voix nettoyée et rapprochée, « s » adoucis, niveau égal. Les blancs de plus de 0,3 s sont raccourcis.
STUDIO = ('silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.03:stop_periods=-1:stop_duration=0.3:stop_threshold=-44dB:stop_silence=0.22,'
          'aresample=48000,highpass=f=75,equalizer=f=190:t=q:w=1:g=1.6,equalizer=f=420:t=q:w=1.2:g=-2.4,equalizer=f=3300:t=q:w=1.1:g=2.6,'
          'deesser=i=0.25:m=0.4:f=0.5,aexciter=amount=1.1:drive=5:freq=7000:blend=0,'
          'acompressor=threshold=-21dB:ratio=3:attack=6:release=110:makeup=2,loudnorm=I=-17:TP=-2:LRA=7,aresample=48000')


def studio(d, scenes):
    for s in scenes:
        f = d / 'vo' / f"vo_{s['k']}.mp3"; t = d / 'vo' / f".{s['k']}.mp3"
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(f), '-af', STUDIO, '-b:a', '192k', str(t)], capture_output=True, text=True)
        if r.returncode == 0 and t.exists() and t.stat().st_size > 3000:
            t.replace(f)
        else:   # la voix brute vaut mieux que pas de voix
            log('studio voix', s['k'], r.stderr[-200:]); t.unlink(missing_ok=True)


def voices(d, scenes):
    """Voix de toute la pub (une seule voix). 30/11 Kouider : ElevenLabs « pas bonne », Gemini « Achird » dit « sous une couil »
    au lieu de « sous une clé » (+ quota gratuit vite épuisé) → retour à l'ancienne voix Microsoft « Rémy » (+8 %) : gratuite,
    illimitée, bonne prononciation. Repli ElevenLabs si le service Microsoft ne répond pas."""
    lines = d / 'vo' / 'lines.json'
    lines.write_text(json.dumps([[s['k'], say_text(s['say']), tone(i, len(scenes), s)] for i, s in enumerate(scenes)], ensure_ascii=False))
    r = subprocess.run(['node', str(HERE / 'tts_edge.mjs'), str(d / 'vo'), str(lines)], capture_output=True, text=True, timeout=600)
    if r.returncode == 0:
        studio(d, scenes)
        return 'remy'
    log('Rémy KO → ElevenLabs :', (r.stderr or r.stdout)[-300:])
    for i, s in enumerate(scenes):
        (d / 'vo' / f"vo_{s['k']}.mp3").write_bytes(tts_eleven(say_text(s['say']), say_text(scenes[i - 1]['say']) if i else '',
                                                               say_text(scenes[i + 1]['say']) if i + 1 < len(scenes) else ''))
    return 'eleven'


# ── 2. Horodatage des mots (les animations suivent la voix) ──────────────────
def words(d, scenes):
    key = ENV.get('GROQ_API_KEY')
    out = {}
    for s in scenes:
        k, text = s['k'], s['say']
        f = d / 'vo' / f'vo_{k}.mp3'
        hw = []
        if key:
            try:
                r = subprocess.run(['curl', '-s', '--max-time', '90', 'https://api.groq.com/openai/v1/audio/transcriptions', '-H', f'Authorization: Bearer {key}',
                                    '-F', f'file=@{f}', '-F', 'model=whisper-large-v3', '-F', 'language=fr', '-F', 'response_format=verbose_json',
                                    '-F', 'timestamp_granularities[]=word'], capture_output=True, text=True)
                hw = json.loads(r.stdout).get('words') or []
            except Exception as e:
                log('whisper', k, e)
        toks = [w for w in re.split(r'\s+', text) if norm(w)]
        dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(f)], capture_output=True, text=True).stdout)
        T = [None] * len(toks)
        a, b = [norm(w) for w in toks], [norm(w['word']) for w in hw]
        for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
            if tag in ('equal', 'replace') and j2 > j1:
                for n, i in enumerate(range(i1, i2)):
                    j = min(j1 + n * (j2 - j1) // max(1, i2 - i1), j2 - 1)
                    T[i] = (hw[j]['start'], hw[j]['end'])
        if not hw:  # pas de Whisper : mots répartis au prorata des lettres
            tot, acc = sum(len(x) + 2 for x in a) or 1, 0.0
            for i, x in enumerate(a):
                t0 = 0.1 + (dur - 0.2) * acc / tot; acc += len(x) + 2
                T[i] = (t0, 0.1 + (dur - 0.2) * acc / tot)
        # 27/12 : Whisper rate parfois la fin → mots étalés jusqu'au bout du fichier → 1 à 2 s de blanc. La vraie fin de la voix fait foi.
        sil = re.findall(r'silence_(start|end): ([\d.]+)', subprocess.run(['ffmpeg', '-hide_banner', '-i', str(f), '-af', 'silencedetect=noise=-40dB:d=0.12', '-f', 'null', '-'], capture_output=True, text=True).stderr)
        vend = next((float(t) for n, t in reversed(sil) if n == 'start'), dur)
        if sil and float(sil[-1][1]) < dur - 0.15 and sil[-1][0] == 'end':
            vend = dur   # la voix va jusqu'au bout
        last = max((i for i in range(len(T)) if T[i]), default=-1)
        if 0 <= last < len(T) - 1 and vend > T[last][1] + 0.2:   # fin jamais entendue par Whisper : mots répartis selon leur longueur
            t1 = T[last][1]; tot = sum(len(x) + 2 for x in a[last + 1:])
            for i in range(last + 1, len(T)):
                t2 = t1 + (vend - T[last][1]) * (len(a[i]) + 2) / tot; T[i] = (t1, t2); t1 = t2
        for i in range(len(T)):
            if T[i] is None:
                prev = T[i - 1][1] if i and T[i - 1] else 0.0
                nxt = next((T[j][0] for j in range(i + 1, len(T)) if T[j]), dur)
                T[i] = (prev, max(prev + 0.05, (prev + nxt) / 2))
        if T and vend > 0.5 and T[-1][1] > vend + 0.05:
            i0 = next((i for i in range(len(T)) if T[i][1] > vend + 0.05 or not hw), 0); i0 = max(0, i0 - 1); a0 = min(T[i0][0], vend - 0.1); r = (vend - a0) / max(0.1, T[-1][1] - T[i0][0]); b0 = T[i0][0]
            for i in range(i0, len(T)):
                T[i] = (a0 + (T[i][0] - b0) * r, a0 + (T[i][1] - b0) * r)
        out[k] = {'text': text, 'words': [{'w': w, 't': round(t0, 3), 'd': round(max(0.03, t1 - t0), 3)} for w, (t0, t1) in zip(toks, T)]}
    (d / 'vo' / 'vo_words.json').write_text(json.dumps(out, ensure_ascii=False))


# ── 3. Script sûr pour le moteur (repère introuvable → build.py s'arrête) ────
SITE_CLIPS = sorted(p.name for p in (HERE / 'seq').iterdir() if p.is_dir())
CARS = sorted(p.stem for p in (HERE / 'cars').glob('*.jpg'))


def fetch_cars(urls):
    """30/11 : vraies photos de la flotte (site) → cars/<id>.jpg au 1er usage (1080 px de large, jpeg)."""
    for cid, url in (urls or {}).items():
        cid = re.sub(r'[^a-z0-9]', '', str(cid).lower())[:24]
        out = HERE / 'cars' / f'{cid}.jpg'
        mark = HERE / 'cars' / f'.{cid}.url'   # 09/12 : photo retouchée (nouvelle URL) → re-téléchargée (avant : vieille photo sale gardée à vie)
        if not cid or not str(url).startswith('https://'):
            continue
        if out.exists() and mark.exists() and mark.read_text().strip() == str(url):
            continue
        tmp = HERE / 'cars' / f'.{cid}.src'
        try:
            tmp.write_bytes(http(str(url), timeout=60))
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(tmp), '-vf', "scale='min(1080,iw)':-2", '-q:v', '3', str(out)], check=True, timeout=60)
            mark.write_text(str(url))
        except Exception as e:
            log('photo voiture', cid, e)
        finally:
            tmp.unlink(missing_ok=True)


def fix_cfg(cfg):
    global CARS
    CARS = sorted(p.stem for p in (HERE / 'cars').glob('*.jpg'))
    def cue_ok(c, say):
        return any(norm(c) and norm(c) in norm(w) for w in say.split())

    def fallback(say, n):
        ws = [w for w in say.split() if len(norm(w)) >= 4] or [w for w in say.split() if norm(w)]
        return norm(ws[min(n, len(ws) - 1)]) if ws else 'fik'

    for s in cfg['scenes']:
        say = s['say']
        if s.get('cues'):
            s['cues'] = [c if cue_ok(c, say) else fallback(say, i) for i, c in enumerate(s['cues'])]
            while s['type'] in ('hook', 'urg') and len(s['cues']) < 3:
                s['cues'].append(fallback(say, len(s['cues'])))
        for i, r in enumerate(s.get('rows', [])):
            if not cue_ok(r[1], say):
                r[1] = fallback(say, i)
        if s.get('seq'):
            s['seq'] = [x for x in s['seq'] if x[1] in CARS] or [[fallback(say, 0), CARS[0], CARS[0].upper()]]
            for i, x in enumerate(s['seq']):
                if not cue_ok(x[0], say):
                    x[0] = fallback(say, i)
        for f in ('a', 'b'):   # duel : photo absente → une autre voiture
            if s['type'] == 'duel' and s[f][0] not in CARS:
                s[f] = [next(c for c in CARS if c != s['b' if f == 'a' else 'a'][0]), s[f][1]]; s[f][1] = s[f][0].upper()
        if s['type'] == 'mythe' and s.get('car') and s['car'] not in CARS:   # voiture décorative : sans photo, on s'en passe
            s.pop('car')
        if s.get('cars'):
            s['cars'] = [c for c in s['cars'] if c in CARS]
        if s['type'] == 'devine' and s['car'] not in CARS:
            raise RuntimeError('photo de la voiture à deviner absente')
        if isinstance(s.get('badge'), list) and not cue_ok(s['badge'][1], say):
            s['badge'][1] = fallback(say, 0)
        if s.get('wa') and not cue_ok(s['wa'], say):
            s.pop('wa')
        here = lambda v: (HERE / 'seq/photos' / f'{v[2:]}.jpg').exists() if v[1:2] == ':' else v in SITE_CLIPS
        if s['type'] == 'film':   # 27/12 : vraies vidéos et photos
            s['shots'] = [x for x in s['shots'] if here(x[1])]
            if not s['shots']:
                raise RuntimeError('images de la scène absentes : ' + s['k'])
            for i, x in enumerate(s['shots']):
                if i and not cue_ok(x[0], say):
                    x[0] = fallback(say, i)
        if s.get('fond') and not here(s['fond']):
            s.pop('fond')
        if s.get('clip') and s['clip'] not in SITE_CLIPS:
            s['clip'] = 'home'
        bg = s.get('bg')
        if isinstance(bg, str) and bg.startswith('car:') and bg[4:] not in CARS:
            s['bg'] = 'seq'
    return cfg


# ── 4. Rendu + vidéos + envoi ────────────────────────────────────────────────
def upload(local, name):
    url, key = ENV['SUPABASE_URL'].rstrip('/'), ENV['SUPABASE_SERVICE_KEY']
    http(f'{url}/storage/v1/object/videos/{name}', Path(local).read_bytes(),
         {'Authorization': f'Bearer {key}', 'apikey': key, 'Content-Type': 'video/mp4', 'x-upsert': 'true', 'cache-control': '3600'}, 600)
    return f'{url}/storage/v1/object/public/videos/{name}'


def report(payload):
    http(f'{BACKEND}/api/call/pub-mg-done', json.dumps(payload).encode(),
         {'Authorization': f"Bearer {ENV['PC_AGENT_TOKEN']}", 'Content-Type': 'application/json'}, 120)


def encode(name, d, wav, out, music):
    main = d / f'main_{name}.mp4'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', '30', '-i', str(d / 'out' / '%05d.jpg'), '-i', str(d / wav),
                    '-af', 'loudnorm=I=-14:TP=-1.2:LRA=9', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '8M', '-bufsize', '16M',
                    '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', str(main)], check=True)
    outro = HERE / 'pro' / 'outro_court.mp4'   # 27/12 : 1,7 s avec un son (avant : 4,3 s de silence, les gens partaient)
    fc = '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(main), '-i', str(outro), '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
                    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '8M', '-bufsize', '16M', '-pix_fmt', 'yuv420p',
                    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', str(out)], check=True)


def remy_lines(textes, out):
    """Voix de secours (Rémy) pour le style film : out/<n>.wav"""
    out.mkdir(parents=True, exist_ok=True)
    sc = [{'k': str(n), 'say': t, 'type': 'x'} for n, t in enumerate(textes)]
    lines = out / 'lines.json'; lines.write_text(json.dumps([[s['k'], say_text(s['say']), tone(1, 9, s)] for s in sc], ensure_ascii=False))
    subprocess.run(['node', str(HERE / 'tts_edge.mjs'), str(out), str(lines)], check=True, capture_output=True, timeout=300)
    for s in sc:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(out / f"vo_{s['k']}.mp3"), '-af', STUDIO, '-ac', '1', '-ar', '48000', str(out / f"{s['k']}.wav")], check=True)


def livre(job, jid, with_music, no_music, voice, t0):
    url = upload(with_music, f'studio/pub-{jid}.mp4')
    url_nm = upload(no_music, f'studio/pub-{jid}-sans-musique.mp4')
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(with_music)], capture_output=True, text=True).stdout)
    report({'id': job['id'], 'ok': True, 'url': url, 'url_nm': url_nm, 'seconds': round(dur, 1), 'voice': voice, 'render_s': round(time.time() - t0)})
    log('OK', url)


def main():
    job = json.loads(Path(sys.argv[1]).read_text())
    jid = re.sub(r'[^a-zA-Z0-9_-]', '', str(job['id']))[:24]
    ad = f'job_{jid}'
    d = HERE / ad
    shutil.rmtree(d, ignore_errors=True)
    (d / 'vo').mkdir(parents=True)
    t0 = time.time()
    try:
        fetch_cars(job.get('cars'))
        cfg = fix_cfg(job['cfg'])
        music = cfg.get('music') if cfg.get('music') and (HERE / cfg['music']).exists() else None
        musics = sorted(str(p.relative_to(HERE)) for p in (HERE / 'in').glob('*.mp3'))
        cfg['music'] = music or (musics[hash(jid) % len(musics)] if musics else None)
        (d / 'cfg.json').write_text(json.dumps(cfg, ensure_ascii=False))
        # 30/12 : style « film » (voix Algieba choisie par Kouider) ; l'ancien moteur ne sert plus que de secours
        try:
            sys.path.insert(0, str(HERE / 'film'))
            import auto
            with_music, no_music, voice = auto.fabrique({**job, 'cfg': cfg}, d, ENV, remy_lines)
            return livre(job, jid, with_music, no_music, voice, t0)
        except Exception:
            log('style film KO → ancien moteur :', traceback.format_exc()[-900:]); os.chdir(HERE)
        voice = voices(d, cfg['scenes']); log('voix', voice)
        words(d, cfg['scenes']); log('mots ok')
        subprocess.run(['python3', 'build.py', ad, 'mix'], cwd=HERE, check=True, capture_output=True, text=True)
        end = json.loads((d / 'timeline.json').read_text())['end']
        log('durée', end)
        (d / 'out').mkdir(exist_ok=True)
        r = subprocess.run(['nice', '-n', '19', 'node', 'render.cjs', str(end)], cwd=HERE, capture_output=True, text=True,
                           env={**os.environ, 'HTML': f'{ad}_built.html', 'OUT': f'{ad}/out'}, timeout=4 * 3600)
        n = len(list((d / 'out').glob('*.jpg')))
        if n < end * 30 - 2:
            log('sortie rendu', (r.stdout + r.stderr)[-1500:])
            raise RuntimeError(f'rendu coupé à {n}/{round(end * 30)} images (Chrome a planté 5 fois de suite)')
        log('rendu ok', n)
        with_music, no_music = d / 'pub.mp4', d / 'pub_sans_musique.mp4'
        encode('music', d, 'mix.wav', with_music, True)
        encode('nm', d, 'mix_nm.wav', no_music, False)
        livre(job, jid, with_music, no_music, voice, t0)
    except Exception as e:
        log('ERREUR', traceback.format_exc()[-1500:])
        try:
            report({'id': job['id'], 'ok': False, 'error': str(e)[:400]})
        except Exception as e2:
            log('report KO', e2)
    finally:
        shutil.rmtree(d / 'out', ignore_errors=True)
        (HERE / f'{ad}_built.html').unlink(missing_ok=True)


if __name__ == '__main__':
    main()
