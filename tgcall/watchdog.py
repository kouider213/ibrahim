#!/usr/bin/env python3
"""Surveillance VPS du backend Railway (cron, chaque minute).

Railway peut appeler Kouider pour ses propres pannes, sauf s'il est complètement tombé : ce script le fait
à sa place. 3 échecs de suite (~3 min) → message Telegram + appel d'alarme (via tgcall/outbox, sans le backend).
Retour à la normale → message « rétabli ». Rappel si toujours en panne au bout de 2 h.
Test sans rien envoyer : watchdog.py --dry-run [--url URL]
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
OUTBOX = HERE / 'outbox'
STATE = HERE / '.watchdog.json'
FAILS_BEFORE_ALERT = 3
REMIND_S = 2 * 3600


def backend_url() -> str:
    for line in (HERE / '.env').read_text().splitlines():
        if line.startswith('BACKEND_URL='):
            return line.split('=', 1)[1].strip().strip('"\'').rstrip('/')
    raise SystemExit('BACKEND_URL absent de tgcall/.env')


def check(url: str) -> str | None:
    """None si le backend répond, sinon la raison."""
    try:
        with urllib.request.urlopen(f'{url}/health', timeout=15) as r:
            if json.load(r).get('status') == 'ok':
                return None
            return 'statut anormal'
    except Exception as e:
        return str(e)[:150]


def seen_from_outside(url: str) -> bool | None:
    """Railway répond-il ailleurs dans le monde (check-host.net) ? None si on ne sait pas."""
    try:
        h = {'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (dzaryx-watchdog)'}
        req = urllib.request.Request(f'https://check-host.net/check-http?host={url}/health&max_nodes=4', headers=h)
        with urllib.request.urlopen(req, timeout=15) as r:
            rid = json.load(r)['request_id']
        time.sleep(10)
        with urllib.request.urlopen(urllib.request.Request(f'https://check-host.net/check-result/{rid}', headers=h), timeout=15) as r:
            res = json.load(r)
        oks = [v for v in res.values() if v and v[0] and v[0][0] == 1]
        return len(oks) >= 2
    except Exception:
        return None


def check_db() -> str | None:
    """17/12 : la base Supabase a disparu 3 h et personne n'a prévenu (/health disait « ok »). None si elle répond."""
    env = {}
    for line in (HERE.parent / '.env').read_text(encoding='utf-8').splitlines():
        k, _, v = line.partition('=')
        env[k.strip()] = v.strip().strip('"\'')
    url, key = env.get('SUPABASE_URL', '').rstrip('/'), env.get('SUPABASE_SERVICE_KEY', '')
    if not url or not key:
        return None
    try:
        req = urllib.request.Request(f'{url}/rest/v1/app_kv?select=key&limit=1', headers={'apikey': key, 'Authorization': f'Bearer {key}'})
        with urllib.request.urlopen(req, timeout=15):
            return None
    except Exception as e:
        return str(e)[:150]


def watch_db(st: dict, now: float, stamp: str, dry: bool) -> dict:
    """État à part (clé « db ») : message Telegram direct, sans le backend ; jamais d'appel."""
    db = st.get('db') or {'fails': 0, 'since': None, 'alerted': None}
    err = check_db()
    if err is None:
        if db.get('alerted'):
            drop(f'{stamp}-db-ok.txt', f'✅ La base de données Dzaryx répond de nouveau (panne d\'environ {int((now - db["since"]) / 60)} min).', dry)
        return {'fails': 0, 'since': None, 'alerted': None}
    db['fails'] += 1
    db['since'] = db['since'] or now
    if db['fails'] >= FAILS_BEFORE_ALERT and (not db['alerted'] or now - db['alerted'] >= REMIND_S):
        gone = 'Name or service not known' in err or 'No address' in err
        drop(f'{stamp}-db.txt',
             f'🚨 LA BASE DE DONNÉES DZARYX NE RÉPOND PLUS depuis {max(1, int((now - db["since"]) / 60))} min.\n'
             + ('Son adresse n\'existe plus : projet en pause ou supprimé chez Supabase.\n' if gone else f'Erreur : {err}\n')
             + 'Je n\'ai plus ma mémoire : réservations, app et rappels sont coupés. Regarde WhatsApp toi-même.\n\n'
             '👉 supabase.com → ton projet : bouton « Restore » s\'il est en pause, et vérifie la facturation.', dry)
        db['alerted'] = now
    if dry:
        print(f'[dry-run] base : {err}')
    return db


TG_LOG = Path('/root/.pm2/logs/dzaryx-tg-error.log')
TG_ERR = re.compile(r'^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d),\d+ \[tg\] (.*)$')


def tg_stuck(text: str, now: float) -> int:
    """18/12 : le module Telegram bouclait sur « socket.send() raised exception » (connexion morte) en se croyant connecté, donc
    plus AUCUNE alerte n'arrivait. Nombre de minutes de blocage, 0 = tout va bien. Une seule ligne normale depuis = pas bloqué."""
    first = last = None
    for line in reversed(text.splitlines()):
        m = TG_ERR.match(line)
        if not m:
            continue
        if 'socket.send() raised' not in m[2] and 'Connection lost' not in m[2]:
            break
        t = time.mktime(time.strptime(m[1], '%Y-%m-%d %H:%M:%S'))
        if first is not None and first - t > 60:
            break                                            # vieille série, pas la même coupure
        last = last or t
        first = t
    if last is None or now - last > 45 or last - first < 180:
        return 0
    return int((now - first) / 60)


def in_call() -> bool | None:
    """Appel Telegram en cours ? None si la base ne répond pas."""
    env = {}
    for line in (HERE.parent / '.env').read_text(encoding='utf-8').splitlines():
        k, _, v = line.partition('=')
        env[k.strip()] = v.strip().strip('"\'')
    url, key = env.get('SUPABASE_URL', '').rstrip('/'), env.get('SUPABASE_SERVICE_KEY', '')
    try:
        req = urllib.request.Request(f'{url}/rest/v1/app_kv?select=value,expires_at&key=eq.tgcall:live', headers={'apikey': key, 'Authorization': f'Bearer {key}'})
        with urllib.request.urlopen(req, timeout=10) as r:
            rows = json.load(r)
        return bool(rows and rows[0]['value'] and time.time() * 1000 - float(rows[0]['value']) < 15 * 60_000)
    except Exception:
        return None


def watch_tg(st: dict, now: float, stamp: str, dry: bool) -> dict:
    """Relance le module bloqué : jamais pendant un appel, 10 min entre deux essais, 3 fois au plus en 6 h."""
    tg = st.get('tg') or {'restarts': []}
    tg['restarts'] = [t for t in tg['restarts'] if now - t < 6 * 3600]
    try:
        with TG_LOG.open('rb') as f:
            f.seek(max(0, TG_LOG.stat().st_size - 20_000))
            mins = tg_stuck(f.read().decode('utf-8', 'ignore'), now)
    except OSError:
        return tg
    if not mins or len(tg['restarts']) >= 3 or (tg['restarts'] and now - tg['restarts'][-1] < 600):
        return tg
    call = in_call()
    if call or (call is None and mins < 10):                 # base muette : on attend 10 min, par prudence
        return tg
    if dry:
        print(f'[dry-run] module Telegram bloqué depuis {mins} min → relance')
        return tg
    tg['restarts'].append(now)
    env = {**os.environ, 'HOME': '/root', 'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}
    r = subprocess.run(['/usr/bin/pm2', 'restart', 'dzaryx-tg'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=50)
    print(f'{stamp} module Telegram bloqué depuis {mins} min → relancé (code {r.returncode})', flush=True)
    drop(f'{stamp}-tg.txt', f'🩺 Ma connexion Telegram était bloquée depuis {mins} min : je me suis relancé tout seul. Ce qui attendait arrive maintenant.', dry)
    return tg


LOW_MB, LOW_MIN = 300, 10


def mem_free() -> int:
    for line in Path('/proc/meminfo').read_text().splitlines():
        if line.startswith('MemAvailable:'):
            return int(line.split()[1]) // 1024
    return 10**6


def watch_mem(st: dict, stamp: str, now: float, free: int, dry: bool) -> dict:
    """27/12 : 325 Mo libres sur 8 Go et personne ne le savait. Sous 300 Mo pendant 10 min → un message, une fois par jour au plus."""
    m = st.get('mem') or {'low': 0, 'told': 0}
    m['low'] = m['low'] + 1 if free < LOW_MB else 0
    if m['low'] >= LOW_MIN and now - m['told'] >= 86400:
        drop(f'{stamp}-mem.txt', f'⚠️ La mémoire du serveur est presque pleine ({free} Mo libres). WhatsApp, TikTok ou Telegram peuvent se couper.\n'
             'Demande à Claude Code : « libère la mémoire du serveur ».', dry)
        m['told'] = now
    return m


def drop(name: str, text: str, dry: bool) -> None:
    """Écrit d'abord ailleurs puis déplace : tgcall ne lit jamais un fichier à moitié écrit."""
    if dry:
        print(f'[dry-run] {name}: {text!r}')
        return
    OUTBOX.mkdir(exist_ok=True)
    tmp = HERE / f'.{name}.tmp'
    tmp.write_text(text, encoding='utf-8')
    os.replace(tmp, OUTBOX / name)


def main() -> None:
    dry = '--dry-run' in sys.argv
    url = sys.argv[sys.argv.index('--url') + 1] if '--url' in sys.argv else backend_url()
    try:
        st = json.loads(STATE.read_text())
    except Exception:
        st = {'fails': 0, 'down_since': None, 'alerted_at': None}
    now = time.time()
    stamp = time.strftime('%Y%m%d-%H%M%S')
    try:
        st['tg'] = tg = watch_tg(st, now, stamp, dry)          # en premier : c'est lui qui porte toutes les autres alertes
    except Exception as e:
        print(f'{stamp} surveillance Telegram : {e}', flush=True)
        tg = st.get('tg')
    if not dry and tg:
        STATE.write_text(json.dumps(st))                      # relance notée tout de suite : jamais deux d'affilée
    err = check(url)
    db = watch_db(st, now, stamp, dry)
    st['db'] = db
    st['mem'] = mem = watch_mem(st, stamp, now, mem_free(), dry)

    if err is None:
        if st.get('alerted_at'):
            mins = int((now - st['down_since']) / 60)
            drop(f'{stamp}-watchdog-ok.txt', f'✅ Le serveur Dzaryx répond de nouveau (panne d\'environ {mins} min).', dry)
        st = {'fails': 0, 'down_since': None, 'alerted_at': None, 'db': db, 'tg': tg, 'mem': mem}
    else:
        st['fails'] = st.get('fails', 0) + 1
        st['down_since'] = st.get('down_since') or now
        due = st['fails'] >= FAILS_BEFORE_ALERT and (
            not st.get('alerted_at') or now - st['alerted_at'] >= REMIND_S)
        if due:
            mins = max(1, int((now - st['down_since']) / 60))
            if seen_from_outside(url):
                # 04/11 : Railway marchait, c'est le réseau de l'hébergeur VPS qui ne routait plus vers lui
                drop(f'{stamp}-watchdog.txt',
                     f'⚠️ Le VPS ne joint plus Railway depuis {mins} min (réseau de l\'hébergeur VPS).\n'
                     'Railway marche : l\'app et le site répondent. Mais les appels Telegram, WhatsApp '
                     '(PC cloud) et le navigateur du VPS ne parlent plus au cerveau.', dry)
                st['alerted_at'] = now
                if not dry:
                    STATE.write_text(json.dumps(st))
                return
            drop(f'{stamp}-watchdog.txt',
                 f'🚨 SERVEUR DZARYX EN PANNE\nRailway ne répond plus depuis {mins} min.\nErreur : {err}\n\n'
                 'L\'app et les réponses aux clients sont coupées. Vérifie Railway (railway.app → Deployments).', dry)
            drop(f'{stamp}-watchdog.call', '', dry)
            st['alerted_at'] = now
        if dry:
            print(f'[dry-run] échec {st["fails"]}: {err}')
    if not dry:
        STATE.write_text(json.dumps(st))


if __name__ == '__main__':
    main()
