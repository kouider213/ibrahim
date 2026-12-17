#!/usr/bin/env python3
"""Surveillance VPS du backend Railway (cron, chaque minute).

Railway peut appeler Kouider pour ses propres pannes, sauf s'il est complètement tombé : ce script le fait
à sa place. 3 échecs de suite (~3 min) → message Telegram + appel d'alarme (via tgcall/outbox, sans le backend).
Retour à la normale → message « rétabli ». Rappel si toujours en panne au bout de 2 h.
Test sans rien envoyer : watchdog.py --dry-run [--url URL]
"""
import json
import os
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
    err = check(url)
    stamp = time.strftime('%Y%m%d-%H%M%S')
    db = watch_db(st, now, stamp, dry)
    st['db'] = db

    if err is None:
        if st.get('alerted_at'):
            mins = int((now - st['down_since']) / 60)
            drop(f'{stamp}-watchdog-ok.txt', f'✅ Le serveur Dzaryx répond de nouveau (panne d\'environ {mins} min).', dry)
        st = {'fails': 0, 'down_since': None, 'alerted_at': None, 'db': db}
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
