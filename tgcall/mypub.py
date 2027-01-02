"""Sa pub (ma vidéo + sa musique) : Telegram l'a compressée → on remet l'image d'origine en 1080p sous SA bande-son."""
import json
import logging
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

log = logging.getLogger('tg')
PUBMG_DIR = Path(__file__).resolve().parent.parent / 'pubmg'
LOUD = -14.0   # volume habituel des vidéos sur les réseaux


def loud_gain(path: str) -> float:
    """27/12 : son appli de montage baisse tout de 6 dB (-20 LUFS) → même mélange voix/musique, juste remonté (jamais baissé)."""
    out = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-vn', '-af', 'ebur128', '-f', 'null', '-'],
                         capture_output=True, text=True, timeout=120).stderr
    m = re.findall(r'I:\s+(-?[\d.]+) LUFS', out)
    return max(0.0, min(9.0, LOUD - float(m[-1]))) if m and float(m[-1]) > -45 else 0.0


def film_text(x) -> str:
    """Tout ce qui est écrit à l'écran dans films/<id>.json (pas les noms d'images)."""
    if isinstance(x, str):
        return '' if re.search(r'^(v:|p:)|\.(jpg|webp|mp4|png|wav)$', x) else x
    if isinstance(x, (list, dict)):
        return ' '.join(t for t in map(film_text, [v for k, v in x.items() if k not in ('shots', 'img', 'voix', 'musique', 'bruits', 'bruit', 'v')] if isinstance(x, dict) else x) if t)
    return ''


def mypub_film(path: str, base: Path | None = None) -> dict | None:
    """02/01/2027 : une des pubs « film » que Claude a envoyées sans musique, renvoyée avec SA musique → laquelle ? (même voix)
    Rend son titre, sa légende, son jour et le texte de la vidéo. None = pas une pub à nous."""
    try:
        import numpy as np
        film = (base or PUBMG_DIR) / 'film'
        prev = json.loads((film / 'prevues.json').read_text()) if (film / 'prevues.json').exists() else {}

        def dur(p) -> float:
            return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(p)], capture_output=True, text=True, timeout=30).stdout or 0)

        def pcm(p):
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-t', '30', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], capture_output=True, timeout=120).stdout
            return np.frombuffer(raw, np.int16).astype(np.float64)
        d, a, best = dur(path), None, None
        for k in prev:
            f = film / 'job' / k / 'pub_sans_musique.mp4'
            if not f.exists() or not -1.5 <= d - dur(f) <= 4:   # son appli ajoute parfois 2-3 s à la fin
                continue
            a = pcm(path) if a is None else a
            b = pcm(f); n = min(len(a), len(b))
            if n < 24000:
                continue
            x, y = a[:n], b[:n]
            cc = np.fft.irfft(np.fft.rfft(x, 2 * n) * np.conj(np.fft.rfft(y, 2 * n)))
            s = cc.max() / (np.sqrt((x ** 2).sum() * (y ** 2).sum()) or 1)
            if best is None or s > best[0]:
                best = (float(s), k)
        if not best or best[0] < 0.35:   # autre pub de la même voix : 0,05 environ
            log.info('mypub film: aucune (%s)', best)
            return None
        k = best[1]
        log.info('mypub film: %s reconnue (%.2f)', k, best[0])
        leg, js = film / 'legendes' / f'{k}.txt', film / 'films' / f'{k}.json'
        return {'id': k, 'title': prev[k]['title'], 'at': prev[k]['at'], 'caption': leg.read_text().strip() if leg.exists() else '',
                'said': re.sub(r'[*!/\s]+', ' ', film_text(json.loads(js.read_text()))).strip()[:3000] if js.exists() else ''}
    except Exception as e:
        log.warning('mypub film: %s', e)
        return None


def mypub_hd(path: str) -> str | None:
    """30/11 : sa pub = souvent MA pub pubmg (1080p) + sa musique, mais Telegram l'a compressée (464×848).
    → retrouve la pub d'origine (même durée, même voix), recale le son (corrélation) et remet l'image HD sous SA bande-son."""
    try:
        import numpy as np

        def probe(p: str) -> tuple[float, int]:
            out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height:format=duration',
                                  '-of', 'json', p], capture_output=True, text=True, timeout=30).stdout
            j = json.loads(out or '{}')
            return float(j.get('format', {}).get('duration') or 0), int((j.get('streams') or [{}])[0].get('height') or 0)

        def pcm(p: str) -> 'np.ndarray':
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-t', '30', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'],
                                 capture_output=True, timeout=120).stdout
            return np.frombuffer(raw, np.int16).astype(np.float64)

        dur, h = probe(path)
        if not dur:
            return None
        if h >= 1000:   # 02/01 : déjà en HD → image intacte, mais son remonté comme les autres (il restait à -20 LUFS)
            gain = loud_gain(path)
            if gain < 0.5:
                return None
            out = tempfile.mktemp(prefix='dzmypubhd_', suffix='.mp4')
            subprocess.run(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-i', path, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy',
                            '-af', f'volume={gain:.1f}dB,alimiter=limit=0.84:level=false', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-movflags', '+faststart', out], check=True, timeout=300)
            log.info('mypub hd: déjà en HD, son %+.1f dB', gain)
            return out
        cands = []
        for f in [*PUBMG_DIR.glob('job_*/pub_sans_musique.mp4'), *PUBMG_DIR.glob('film/job/*/pub_sans_musique.mp4')]:   # 02/01 : pubs « film » aussi
            if time.time() - f.stat().st_mtime > 90 * 86_400:
                continue
            d, fh = probe(str(f))
            if fh >= 1000 and abs(d - dur) <= 1.0:
                cands.append(f)
        if not cands:
            log.info('mypub hd: aucune originale de %.1f s', dur)
            return None
        a = pcm(path)
        best = None
        for f in cands:
            b = pcm(str(f))
            n = min(len(a), len(b))
            if n < 8000 * 3:
                continue
            fa, fb = np.fft.rfft(a[:n], 2 * n), np.fft.rfft(b[:n], 2 * n)
            cc = np.fft.irfft(fa * np.conj(fb))
            k = int(np.argmax(cc)); k = k if k < n else k - 2 * n
            score = cc.max() / (np.sqrt((a[:n] ** 2).sum() * (b[:n] ** 2).sum()) or 1)
            if abs(k) <= 8000 * 1.5 and (best is None or score > best[0]):
                best = (score, k / 8000, f)
        if not best or best[0] < 0.5:
            log.info('mypub hd: pas de pub d\'origine reconnue (%s)', best and round(best[0], 2))
            return None
        score, off, src = best
        # off < 0 : son de sa version en avance → on coupe le début de l'image d'origine ; off > 0 : on retarde l'image
        vf = f'trim=start={-off:.3f},setpts=PTS-STARTPTS' if off < 0 else f'tpad=start_duration={off:.3f}:start_mode=clone'
        gain = loud_gain(path)
        out = tempfile.mktemp(prefix='dzmypubhd_', suffix='.mp4')
        subprocess.run(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-threads', '2', '-i', str(src), '-i', path, '-filter_complex', f'[0:v]{vf}[v];[1:a]volume={gain:.1f}dB,alimiter=limit=0.84:level=false[a]',
                        '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-threads', '2', '-pix_fmt', 'yuv420p',
                        '-r', '30', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], check=True, timeout=900)
        log.info('mypub hd: %s recalée (%.2f s, corr %.2f, son %+.1f dB) → 1080p', src.parent.name, off, score, gain)
        return out
    except Exception as e:
        log.warning('mypub hd: %s', e)
        return None


# ── File d'attente sur disque ────────────────────────────────────────────────
# 02/01/2027 : 10 pubs envoyées d'un coup → 10 ré-encodages HD en même temps → mémoire pleine, tout est tombé et les 10 pubs
# ont été perdues. Maintenant : une seule à la fois, et la file est sur le disque (reprise après une coupure).
QUEUE_DIR = Path(__file__).resolve().parent / 'pubs_attente'
MAX_TRIES = 5


def _height(path) -> int:
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height', '-of', 'csv=p=0', str(path)],
                         capture_output=True, text=True, timeout=30).stdout.strip().split('\n')[0]
    return int(out) if out.isdigit() else 0


def _write(f: Path, d) -> None:
    t = f.with_suffix('.tmp'); t.write_text(json.dumps(d, ensure_ascii=False)); t.replace(f)


def queue_add(path: str, meta: dict, base: Path | None = None) -> bool:
    """Range la vidéo dans la file. La même pub déjà en attente (envoyée 2 fois) : on garde la meilleure image. False = déjà là en mieux."""
    base = base or QUEUE_DIR; base.mkdir(exist_ok=True)
    fid = (meta.get('film') or {}).get('id')
    meta = {**meta, 'height': _height(path), 'tries': 0}
    for j in sorted(base.glob('*.json')) if fid else []:
        try:
            old = json.loads(j.read_text())
        except Exception:
            continue
        if (old.get('film') or {}).get('id') != fid or old.get('tries'):
            continue   # autre pub, ou déjà en cours de préparation
        if old.get('height', 0) < meta['height']:
            shutil.move(path, j.with_suffix('.mp4')); _write(j, {**meta, 'caption': meta.get('caption') or old.get('caption', '')})
            return True
        Path(path).unlink(missing_ok=True)
        return False
    stem = base / f'{time.time_ns()}'
    shutil.move(path, stem.with_suffix('.mp4'))
    _write(stem.with_suffix('.json'), meta)   # écrit en dernier : sans lui, la vidéo n'existe pas pour la file
    return True


def queue_next(base: Path | None = None) -> tuple[Path, dict] | None:
    """La plus ancienne. L'essai est compté AVANT le travail : une vidéo qui fait tout tomber ne tourne pas en boucle."""
    for j in sorted((base or QUEUE_DIR).glob('*.json')):
        mp4 = j.with_suffix('.mp4')
        try:
            meta = json.loads(j.read_text())
        except Exception as e:
            log.warning('pubs_attente %s illisible: %s', j.name, e); j.rename(j.with_suffix('.abime')); continue
        if not mp4.exists():
            j.unlink(missing_ok=True); continue
        meta['tries'] = int(meta.get('tries') or 0) + 1
        _write(j, meta)
        return mp4, meta
    return None


def queue_done(mp4: Path) -> None:
    mp4.with_suffix('.json').unlink(missing_ok=True); mp4.unlink(missing_ok=True)


def queue_fail(mp4: Path) -> Path:
    """Trop d'échecs : mise de côté (jamais effacée)."""
    d = mp4.parent / 'echec'; d.mkdir(exist_ok=True)
    mp4.with_suffix('.json').replace(d / f'{mp4.stem}.json'); mp4.replace(d / mp4.name)
    return d / mp4.name


def free_mb() -> int:
    m = re.search(r'MemAvailable:\s+(\d+)', Path('/proc/meminfo').read_text())
    return int(m.group(1)) // 1024 if m else 9999


JOURS = ('lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.')
MOIS = ('janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre')


def recap(done: list[dict]) -> str:
    """Une seule pub : la réponse complète. Plusieurs : UN message, dans l'ordre des dates, puis ce qui a un souci."""
    if len(done) == 1:
        return done[0]['text']
    ok, bad = [], []
    for d in done:
        m = re.search(r'TikTok (?:\w+ )?(\d{1,2}) (\w+)', d['text']) or re.search(r'pr[ée]vue (?:\w+ )?(\d{1,2})()\b', d['text'])
        (ok if re.match(r'[📅✅]', d['text']) and m and '⚠️' not in d['text'] else bad).append(d)
        at = ((d.get('film') or {}).get('at') or '')[:10]
        if m and at and int(at[8:]) == int(m.group(1)):
            t = time.strptime(at, '%Y-%m-%d'); d['day'] = at; d['label'] = f"{JOURS[t.tm_wday]} {t.tm_mday} {MOIS[t.tm_mon - 1]}"
        elif m:
            d['day'] = f"z{int(m.group(1)):02d}"; d['label'] = ' '.join(x for x in m.groups() if x)
    out = []
    if ok:
        ok.sort(key=lambda d: d['day'])
        out.append(f"✅ {'Ta pub est' if len(ok) == 1 else f'Tes {len(ok)} pubs sont'} au calendrier, en HD avec ta musique :\n"
                   + '\n'.join(f"• {d['label']} : {d.get('title') or 'ta pub'}" for d in ok)
                   + '\n\nUne par jour, légendes déjà écrites. Je te préviens à chaque mise en ligne. Pour changer une date : app, MONTAGE › Ma pub.')
    if bad:
        out.append('\n\n'.join(f"« {d.get('title') or 'Ta pub'} » : {d['text']}" for d in bad))
    return '\n\n'.join(out)
