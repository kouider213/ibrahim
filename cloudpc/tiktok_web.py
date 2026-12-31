"""TikTok de FIK (fik_conciergerie) dans le Chrome du PC cloud — 24/11/2026, demande de Kouider.

Lecture ~8 min sans ouvrir les discussions. 26/11 : réponse à un message privé (`reply`) SEULEMENT après le « oui » de Kouider.
Toutes les ~8 min : liste des messages privés (Suite entreprise) + onglet Activité → Commentaires.
Chaque nouveau message client / commentaire → `cloud:tt_new` → backend tiktok-web.ts → fiche 🎵 TikTok dans DEMANDES + Telegram.
Puzzle anti-robot ou déconnexion → `cloud:tt_state` (le backend prévient Kouider ; on ne contourne jamais le puzzle).

24/11 : `action({'action': 'publish', url, caption})` = publier UNE pub vidéo que Kouider a validée (bouton « Publier sur TikTok »).
Seul geste d'écriture sur TikTok, toujours déclenché par son choix explicite. dry=True : tout remplir puis supprimer (test).
"""
import asyncio
import json
import logging
import os
import random
import re
import time
from datetime import datetime, timedelta
from pathlib import Path

import aiohttp

from cdp import Page, cdp_json, new_tab

log = logging.getLogger('cloudpc.tt')
URL = 'https://www.tiktok.com/messages?allow_label=true&lang=fr&scene=business'
SEEN = Path(os.environ.get('CLOUDPC_DATA', '/root/cloudpc-data')) / 'tt_seen.json'
EVERY = 8 * 60


def pause(hour: int) -> int:
    """29/12 : un client TikTok attendait jusqu'à 10 min sa 1re réponse → relevé toutes les 4 min environ en journée, 8 min la nuit."""
    return 4 * 60 if 8 <= hour < 23 else EVERY


def is_known(seen: dict, key: str, time_label: str, unread, today: str) -> bool:
    """Déjà traité ? 29/12 : « Salam » réécrit un autre jour était ignoré pour toujours (même nom, même texte).
    Heure seule (« 14:02 ») = message d'aujourd'hui ; déjà vu un autre jour + non lu = nouveau message."""
    if key not in seen:
        return False
    fresh = bool(unread) and re.fullmatch(r'\d{1,2}:\d{2}', (time_label or '').strip()) is not None and str(seen[key])[:10] < today
    return not fresh
LOCK = asyncio.Lock()   # lecture et publication partagent l'onglet TikTok
UPLOAD = 'https://www.tiktok.com/tiktokstudio/upload?from=webapp&lang=fr'
UP_DIR = SEEN.parent / 'tiktok-up'

JS_DMS = r"""(() => [...document.querySelectorAll('[data-e2e=dm-new-conversation-item]')].map(e => {
  const name = ((e.querySelector('[data-e2e=dm-new-conversation-nickname]') || {}).innerText || '').trim();
  const unread = parseInt(((e.querySelector('[data-e2e=dm-new-conversation-unread]') || {}).innerText || '0').trim(), 10) || 0;
  const lines = (e.innerText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const time = lines.find(l => /^\d{1,2}:\d{2}$|^\d{1,2}\/\d{1,2}\/\d{4}$|^hier$|^\d{1,2}-\d{1,2}$/i.test(l)) || '';
  const text = lines.filter(l => l !== name && l !== time && l !== String(unread)).join(' ');
  return { name, text, time, unread };
}).filter(c => c.name))()"""

JS_STATE = r"""(() => ({
  href: location.href,
  logged: !/\/login/.test(location.href) && !!document.querySelector('[data-e2e=inbox-icon], [data-e2e=dm-new-conversation-list]'),
  captcha: /Drag the slider|fit the puzzle|Faites glisser|Fais glisser|puzzle/i.test(document.body ? document.body.innerText : ''),
}))()"""

# Activité → Commentaires : [data-e2e=inbox-list-item] = pseudo (inbox-title) + « a commenté : … · 9-26 » (inbox-content) + lien vidéo
JS_COMMENTS = r"""(() => [...document.querySelectorAll('[data-e2e=inbox-list] [data-e2e=inbox-list-item]')].map(r => {
  const name = ((r.querySelector('[data-e2e=inbox-title]') || {}).innerText || '').trim();
  const raw = ((r.querySelector('[data-e2e=inbox-content]') || {}).innerText || '').trim();
  const m = raw.match(/^(?:a commenté|commented|a répondu à ton commentaire|a répondu|replied to your comment|replied)\s*:\s*([\s\S]*?)\s*·\s*([^·]+)$/i);
  if (!name || !m) return null;   // « a aimé », mentions… : pas des commentaires
  const a = [...r.querySelectorAll('a[href*="/video/"]')].pop();
  const video = a ? a.getAttribute('href').split('/video/')[1].split('?')[0] : '';
  return { name, text: m[1].trim(), time: m[2].trim(), video };
}).filter(x => x && x.text))()"""


def _load() -> dict:
    try:
        return json.loads(SEEN.read_text())
    except Exception:
        return {}


def _save(seen: dict) -> None:
    SEEN.parent.mkdir(parents=True, exist_ok=True)
    keep = dict(sorted(seen.items(), key=lambda kv: kv[1])[-2000:])
    SEEN.write_text(json.dumps(keep, ensure_ascii=False))


def _when(t: str) -> str | None:
    """Date TikTok de la liste (« 16:46 », « 23/10/2026 ») → ISO, pour la reprise de l'historique."""
    now = datetime.now()
    try:
        if ':' in t:
            h, m = t.split(':')
            return now.replace(hour=int(h), minute=int(m), second=0, microsecond=0).isoformat()
        if t.count('/') == 2:
            d, mo, y = t.split('/')
            return datetime(int(y), int(mo), int(d), 12).isoformat()
        if len(t) <= 5 and t.count('-') == 1:   # commentaires : « 9-26 » = 26 septembre (année en cours, sinon l'an dernier)
            mo, d = t.split('-')
            dt = datetime(now.year, int(mo), int(d), 12)
            return (dt if dt <= now + timedelta(days=1) else dt.replace(year=now.year - 1)).isoformat()
        rel = __import__('re').match(r'(\d+)\s*(min|m|h|j|d)\b', t.lower().replace('il y a ', ''))
        if rel:
            n, u = int(rel.group(1)), rel.group(2)
            return (now - (timedelta(minutes=n) if u in ('min', 'm') else timedelta(hours=n) if u == 'h' else timedelta(days=n))).isoformat()
        if t.lower() == 'hier':
            return (now - timedelta(days=1)).replace(hour=12).isoformat()
    except ValueError:
        pass
    return None


async def _dismiss(p: Page) -> None:
    """Bannière cookies (shadow DOM) + fenêtre « Outils professionnels débloqués »."""
    r = await p.js(r"""(() => {
      const b = document.querySelector('tiktok-cookie-banner');
      const d = b && b.shadowRoot ? [...b.shadowRoot.querySelectorAll('button')].find(x => /Décliner|Decline/i.test(x.innerText)) : null;
      if (d) d.click();
      // 26/11 : fenêtre « Utiliser la carte de contact » (Conditions). Kouider a donné son accord (26/11 matin) → on ACCEPTE.
      // Autre fenêtre à conditions inconnue → « Plus tard » (elle bloquait le clavier de la boîte de messages).
      const dlg = [...document.querySelectorAll('[role=dialog], [data-testid*=term-modal]')].find(m => /carte de contact|contact card/i.test(m.innerText || ''));
      const ok = dlg && [...dlg.querySelectorAll('button, [role=button]')].find(x => /^(Accepter|J'accepte|Accepter et continuer|Utiliser|Continuer|Confirmer|Activer|Agree|Accept|Use|Continue|Confirm|Turn on)/i.test(x.innerText.trim()));
      if (ok) { const box = dlg.querySelector('input[type=checkbox]'); if (box && !box.checked) box.click(); ok.click(); return 'contact-card-accepted: ' + ok.innerText.trim(); }
      const later = [...document.querySelectorAll('[role=dialog] button, [data-testid*=term-modal] ')].find(x => /^(Plus tard|Later|Not now|Pas maintenant)$/i.test(x.innerText.trim()));
      if (later) { later.click(); return 'later: ' + ((later.closest('[role=dialog]') || {}).innerText || '').slice(0, 200); }
    })()""")
    if r:
        log.warning('TikTok fenêtre : %s', r)
        if str(r).startswith('contact-card'):
            try:
                import base64
                shot = await p.call('Page.captureScreenshot', {'format': 'png'})
                (SEEN.parent / f"tt-contact-card-{datetime.now():%Y%m%d-%H%M}.png").write_bytes(base64.b64decode(shot['data']))
            except Exception:
                pass


_STATE: dict = {}


async def scan(emit, first: bool) -> None:
    async with LOCK:
        await _scan(emit, first)


async def _scan(emit, first: bool) -> None:
    async with Page('https://www.tiktok.com', URL) as p:
        await p.call('Page.navigate', {'url': URL})
        await asyncio.sleep(12)
        await _dismiss(p)
        st = await p.js(JS_STATE) or {}
        if not st.get('logged'):
            # 26/11 : fausse alerte « déconnecté » (onglet resté sur TikTok Studio) → on recharge et on revérifie avant d'alerter
            await p.call('Page.navigate', {'url': URL})
            await asyncio.sleep(15)
            await _dismiss(p)
            st = await p.js(JS_STATE) or {}
        why = None
        if not st.get('logged'):
            why = await _auto_login()   # 26/12 : il se reconnecte seul avant de déranger Kouider
            if why == 'ok':
                await p.call('Page.navigate', {'url': URL})
                await asyncio.sleep(12)
                await _dismiss(p)
                st = await p.js(JS_STATE) or {}
                if st.get('logged'):
                    _telegram('✅ TikTok s\'était déconnecté. Je me suis reconnecté tout seul, tu n\'as rien à faire.')
        if not st.get('logged'):
            await emit('cloud:tt_state', {'logged_in': False, 'why': WHY.get(why or '', '')})
            _STATE['logged'] = False
            log.warning('TikTok non connecté (%s)', st.get('href'))
            return
        if _login_mem().get('fails'):   # 27/12 : reconnecté par code QR ou à la main → les 3 essais automatiques repartent à zéro (sinon bloqués pour toujours)
            LOGIN_FILE.write_text(json.dumps({**_login_mem(), 'fails': 0}))
        if _STATE.get('logged') is not True:      # remet « connecté » une fois (sinon le dernier « 0 » restait)
            _STATE['logged'] = True
            await emit('cloud:tt_state', {'logged_in': True})
        if st.get('captcha'):
            await emit('cloud:tt_state', {'logged_in': True, 'captcha': True})
        seen = _load()
        dms = await p.js(JS_DMS) or []
        cutoff = datetime.now() - timedelta(days=45)
        for c in dms:
            key = f"dm|{c['name']}|{c['text'][:120]}"
            if is_known(seen, key, c['time'], c['unread'], datetime.now().date().isoformat()):
                continue
            seen[key] = datetime.now().isoformat()
            at = _when(c['time'])
            if not c['unread']:
                # pas de pastille = notre réponse, OU un client lu sur le téléphone puis oublié (31/12) → le serveur regarde qui a parlé en dernier
                if not first and at and datetime.fromisoformat(at) > datetime.now() - timedelta(days=7):
                    await emit('cloud:tt_new', {'kind': 'dm', 'name': c['name'], 'text': c['text'], 'time': c['time'], 'unread': 0, 'quiet': True})
                continue
            if first and (not at or datetime.fromisoformat(at) < cutoff):
                continue
            # 29/11 : un client qui change de pseudo (« منتوجات رينا » → « Sherine💍 ») refaisait
            # remonter son vieux message du 1/9 comme nouveau → on ignore > 7 j et le même texte déjà vu sous un autre nom
            if not first and at and datetime.fromisoformat(at) < datetime.now() - timedelta(days=7):
                log.info('TikTok : vieux message ignoré (%s, %s)', c['name'], c['time'])
                continue
            if not first and any(k.startswith('dm|') and k.split('|', 2)[-1] == c['text'][:120] and k != key for k in seen) \
                    and len(c['text']) >= 12 and ':' not in c['time']:
                log.info('TikTok : même message sous un nouveau pseudo ignoré (%s)', c['name'])
                continue
            await emit('cloud:tt_new', {'kind': 'dm', 'name': c['name'], 'text': c['text'], 'time': c['time'],
                                        'unread': c['unread'], 'backfill': first, 'at': at if first else None})
        # Activité → Commentaires (sans ouvrir aucune vidéo)
        try:
            await p.js("document.querySelector('[data-e2e=inbox-icon]').click()")
            await asyncio.sleep(4)
            await p.js("document.querySelector('[data-e2e=comments]').click()")
            await asyncio.sleep(6)
            for c in await p.js(JS_COMMENTS) or []:
                key = f"cm|{c['name']}|{c['text'][:120]}"
                if key in seen:
                    continue
                seen[key] = datetime.now().isoformat()
                at = _when(c['time'])
                age = (datetime.now() - datetime.fromisoformat(at)).days if at else 0
                if age > 45:
                    continue
                # vieux commentaire (reprise / liste qui remonte) : dans DEMANDES mais pas de Telegram
                await emit('cloud:tt_new', {'kind': 'comment', 'name': c['name'], 'text': c['text'], 'time': c['time'],
                                            'video': c['video'], 'backfill': first or age > 2, 'at': at})
        except Exception as e:
            log.info('commentaires TikTok illisibles : %s', e)
        _save(seen)
        log.info('TikTok : %d discussions lues', len(dms))
        if dms:
            await emit('cloud:tt_seen', {'n': len(dms)})


async def watch(emit) -> None:
    await asyncio.sleep(60)
    while True:
        try:
            await scan(emit, first=not SEEN.exists())
        except Exception as e:
            log.warning('TikTok : %s', e)
        await asyncio.sleep(pause(datetime.now().hour) + random.randint(0, 60))


# ── Publication d'une pub validée par Kouider ─────────────────────────────────────

async def _key(p: Page, k: str, code: str, vk: int) -> None:
    for t in ('rawKeyDown', 'keyUp'):
        await p.call('Input.dispatchKeyEvent', {'type': t, 'key': k, 'code': code, 'windowsVirtualKeyCode': vk})


async def _shot(p: Page) -> str:
    import base64
    try:
        return base64.b64encode(await p.screenshot()).decode()
    except Exception:
        return ''


async def publish(url: str, caption: str, dry: bool = False) -> dict:
    UP_DIR.mkdir(parents=True, exist_ok=True)
    f = UP_DIR / f'pub-{int(time.time())}.mp4'
    async with aiohttp.ClientSession() as http:
        async with http.get(url, timeout=aiohttp.ClientTimeout(total=180)) as r:
            if r.status != 200:
                return {'ok': False, 'error': f'vidéo introuvable ({r.status})'}
            f.write_bytes(await r.read())
    try:
        async with LOCK:
            # Onglet NEUF, fermé à la fin : la page d'import gelait l'onglet partagé (24/11, essai à blanc)
            for t in cdp_json('/json/list'):
                if t['type'] == 'page' and '/tiktokstudio/upload' in t['url']:
                    cdp_json(f"/json/close/{t['id']}")
            new_tab(UPLOAD)
            await asyncio.sleep(2)
            async with Page('https://www.tiktok.com/tiktokstudio/upload', UPLOAD) as p:
                await p.call('Page.bringToFront', {})   # 04/12 : onglet caché (WhatsApp devant) = clics ignorés par Chrome
                p.activate()
                tab = p.target
                await asyncio.sleep(10)
                await _dismiss(p)
                st = await p.js(JS_STATE) or {}
                if '/login' in str(st.get('href')):
                    return {'ok': False, 'error': 'TikTok déconnecté du PC cloud'}
                if st.get('captcha'):
                    return {'ok': False, 'error': 'puzzle anti-robot TikTok à faire sur MON PC'}
                await p.call('DOM.enable')
                q: dict = {}
                for _ in range(20):   # 27/12 : serveur chargé = page lente, 10 s ne suffisaient pas → jusqu'à 1 min
                    doc = await p.call('DOM.getDocument', {'depth': -1, 'pierce': True})
                    q = await p.call('DOM.querySelector', {'nodeId': doc['root']['nodeId'], 'selector': 'input[type=file]'})
                    if q.get('nodeId'):
                        break
                    await asyncio.sleep(3)
                if not q.get('nodeId'):
                    return {'ok': False, 'error': "page d'import TikTok introuvable", 'shot': await _shot(p)}
                await p.call('DOM.setFileInputFiles', {'nodeId': q['nodeId'], 'files': [str(f)]})
                # import terminé = « Importé » affiché et bouton Publier actif
                for _ in range(100):
                    await asyncio.sleep(3)
                    ready = await p.js("""(() => { const b = document.querySelector('[data-e2e=post_video_button]');
                      return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && /Importé|Uploaded/i.test(document.body.innerText)
                        && !!document.querySelector('.public-DraftEditor-content'); })()""")
                    if ready:
                        break
                else:
                    return {'ok': False, 'error': "l'import de la vidéo sur TikTok n'a pas fini (5 min)", 'shot': await _shot(p)}
                await p.js("[...document.querySelectorAll('button')].filter(b => /^(Annuler|J'ai compris)$/.test(b.innerText.trim())).forEach(b => b.click())")
                await asyncio.sleep(1)
                await p.js("""(() => { const e = document.querySelector('.public-DraftEditor-content'); e.scrollIntoView({block: 'center'}); e.focus();
                  const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()""")
                await asyncio.sleep(0.4)
                await _key(p, 'Backspace', 'Backspace', 8)
                await asyncio.sleep(0.3)
                await p.call('Input.insertText', {'text': caption.strip()[:2000] + ' '})
                await asyncio.sleep(2)
                await _key(p, 'Escape', 'Escape', 27)
                await p.js('document.body.click()')
                await asyncio.sleep(1)
                typed = (await p.js("document.querySelector('.public-DraftEditor-content').innerText") or '').strip()
                if typed[:30] != caption.strip()[:30]:
                    return {'ok': False, 'error': 'la légende ne s\'est pas écrite correctement', 'shot': await _shot(p)}
                if dry:
                    shot = await _shot(p)
                    await p.js("document.querySelector('[data-e2e=discard_post_button]').click()")
                    await asyncio.sleep(1.5)
                    await p.js("(() => { const b = [...document.querySelectorAll('button')].filter(b => b.innerText.trim() === 'Supprimer' && !b.getAttribute('data-e2e')).pop(); if (b) b.click(); })()")
                    return {'ok': True, 'dry': True, 'caption': typed, 'shot': shot}
                await p.js("document.querySelector('[data-e2e=post_video_button]').click()")
                # TikTok peut demander une confirmation (« Publier maintenant », vérification du contenu…)
                for _ in range(40):
                    await asyncio.sleep(3)
                    r = await p.js(r"""(() => {
                      const t = document.body.innerText, href = location.href;
                      const done = !/\/upload/.test(href) || /publiée|est en cours de publication|Vidéo publiée|Your video (is being|has been) (posted|uploaded)/i.test(t);
                      if (!done) { const b = [...document.querySelectorAll('[role=dialog] button, .TUXModal button')].find(b => /^(Publier maintenant|Publier|Post now|Continuer)$/i.test(b.innerText.trim())); if (b) b.click(); }
                      return { done, href, captcha: /Drag the slider|fit the puzzle|Fais glisser/i.test(t) };
                    })()""") or {}
                    if r.get('done'):
                        return {'ok': True, 'href': r.get('href')}
                    if r.get('captcha'):
                        return {'ok': False, 'error': 'puzzle anti-robot TikTok à faire sur MON PC, puis redis « publie la pub »', 'shot': await _shot(p)}
                return {'ok': False, 'error': 'pas de confirmation de TikTok après 2 min', 'shot': await _shot(p)}
    finally:
        try:
            for t in cdp_json('/json/list'):
                if t['type'] == 'page' and '/tiktokstudio/' in t['url']:
                    cdp_json(f"/json/close/{t['id']}")
        except Exception:
            pass
        try:
            f.unlink()
        except OSError:
            pass


# ── Statistiques + inspiration pour l'équipe TikTok (24/11) ─────────────────────
INSIGHT_PAGES = ['https://www.tiktok.com/tiktokstudio/analytics', 'https://www.tiktok.com/tiktokstudio/analytics/content',
                 'https://www.tiktok.com/tiktokstudio/analytics/followers']
JS_TRENDS = r"""(async (region, vertical, page) => {
  const u = new URL('https://www.tiktok.com/creator_studio/inspiration/trending/video/v2?locale=fr&aid=1988&app_name=tiktok_creator_center&app_language=fr&device_platform=web_pc&channel=tiktok_web&PageSize=12&TrendingType=0&key=x');
  u.searchParams.set('Region', region); u.searchParams.set('Vertical', vertical); u.searchParams.set('PageNum', String(page));
  const j = await (await fetch(u, {credentials: 'include'})).json();
  return (j.TrendingVideos || []).map(x => ({ id: x.ItemId, desc: x.ItemName || '', plays: x.PlayCount || 0, likes: x.LikeCount || 0, author: x.UniqueId || '' }));
})"""


async def _capture(p: Page, url: str, needle: str, wait: float = 14) -> list[dict]:
    """Ouvre `url` et renvoie le JSON de chaque réponse dont l'adresse contient `needle`."""
    await p.call('Network.enable')
    p.seq += 1
    await p.ws.send_json({'id': p.seq, 'method': 'Page.navigate', 'params': {'url': url}})
    ids, end = [], asyncio.get_event_loop().time() + wait
    while asyncio.get_event_loop().time() < end:
        try:
            m = await asyncio.wait_for(p.ws.receive_json(), 2)
        except asyncio.TimeoutError:
            continue
        if m.get('method') == 'Network.loadingFinished' and m['params']['requestId'] in [i for i, _ in ids]:
            pass
        if m.get('method') == 'Network.responseReceived' and needle in m['params']['response']['url']:
            ids.append((m['params']['requestId'], m['params']['response']['url']))
    out = []
    for rid, _ in ids:
        try:
            r = await p.call('Network.getResponseBody', {'requestId': rid})
            out.append(json.loads(r.get('body') or '{}'))
        except Exception:
            pass
    await p.call('Network.disable')
    return out


async def insights() -> dict:
    merged: dict = {}
    searches = traffic = views7 = ''
    async with LOCK:
        async with Page('https://www.tiktok.com', URL) as p:
            for url in INSIGHT_PAGES:
                for body in await _capture(p, url, '/aweme/v2/data/insight/'):
                    for k, v in body.items():
                        if v is not None and k not in ('extra', 'log_pb', 'status_code', 'status_msg') and k not in merged:
                            merged[k] = v
                if url.endswith('/analytics'):
                    t = ''
                    for _ in range(12):   # 26/11 : la page se remplit après coup (sources de trafic / recherches)
                        t = await p.js('document.body.innerText') or ''
                        if 'Sources de trafic' in t and 'Recherches effectuées' in t:
                            break
                        await asyncio.sleep(1.5)
                    # 26/11 : vv_history n'arrive plus (nouvelle API) → vues 7 j lues dans le texte « Vues de la vidéo\n205 »
                    mv = re.search(r'Vues de la vid[ée]o\s*\n\s*([\d\s\u202f\u00a0.,]+[KkMm]?)\s*\n', t)
                    if mv:
                        views7 = mv.group(1).strip()
                    i = t.find('Recherches effectuées')
                    searches = t[i:i + 900] if i >= 0 else ''
                    k = t.find('Sources de trafic')
                    traffic = t[k:k + 220] if k >= 0 else ''
            st = await p.js(JS_STATE) or {}
            if st.get('captcha') or '/login' in str(st.get('href')):
                return {'ok': False, 'error': 'puzzle anti-robot ou déconnexion TikTok', 'captcha': st.get('captcha')}
            trends = {}
            for region, vertical, pages in (('FR', 'Auto_Vehicle', 2), ('All', 'Auto_Vehicle', 1), ('FR', 'All', 1)):
                lst = []
                for pg in range(pages):
                    try:
                        lst += await p.js(f'({JS_TRENDS})({json.dumps(region)}, {json.dumps(vertical)}, {pg})') or []
                    except Exception as e:
                        log.info('tendances %s/%s : %s', region, vertical, e)
                trends[f'{region}/{vertical}'] = lst
    items = []
    for it in ((merged.get('top_items') or {}).get('value') or []):
        v = it.get('value') or it
        stt = v.get('statistics') or {}
        items.append({'id': v.get('aweme_id'), 'desc': (v.get('desc') or '')[:300], 'create_time': v.get('create_time'),
                      'duration': (v.get('video') or {}).get('duration'), 'plays': stt.get('play_count'), 'likes': stt.get('digg_count'),
                      'comments': stt.get('comment_count'), 'shares': stt.get('share_count'), 'saves': stt.get('collect_count')})
    keep = {k: merged.get(k) for k in ('follower_num', 'follower_active_history_hours', 'follower_active_history_days', 'follower_gender_percent',
                                       'follower_age_distribution', 'follower_location_percent', 'follower_num_history', 'net_follower_history',
                                       'pv_history', 'vv_history', 'like_history', 'share_history', 'user_search_terms', 'unique_viewer_num', 'video_page_percent')}
    return {'ok': True, 'insight': keep, 'videos': items, 'searches': searches, 'traffic': traffic, 'views7': views7, 'trends': trends, 'all_keys': sorted(merged.keys())}


# ── Réponse à un message privé (26/11, Kouider : « comme avec WhatsApp, pour répondre au client directement ») ──
# Toujours après SON « oui » (backend tiktok-web.ts). Ouvrir la discussion la marque « lue » sur TikTok.
FRAME = "[...document.querySelectorAll('iframe')].map(f => { try { return f.contentDocument } catch(e) { return null } }).find(d => d && /\\/messages/.test(d.location.href)) || (/\\/messages/.test(location.href) ? document : null)"
JS_OPEN = r"""(async (name) => {
  const d = %s;
  if (!d) return { error: 'boîte de messages TikTok introuvable' };
  const norm = s => (s || '').normalize('NFKC').trim().toLowerCase();
  const find = () => [...d.querySelectorAll('[data-e2e=dm-new-conversation-item]')].find(e => norm((e.querySelector('[data-e2e=dm-new-conversation-nickname]') || {}).innerText) === norm(name));
  let it = find();
  // 26/11 : anciennes discussions (réveil des anciens clients) → on fait défiler la liste, qui se charge par paquets
  for (let k = 0; !it && k < 25; k++) {
    const items = d.querySelectorAll('[data-e2e=dm-new-conversation-item]');
    const before = items.length;
    const last = items[items.length - 1];
    if (!last) break;
    last.scrollIntoView({ block: 'end' });
    let sc = last.parentElement; while (sc && sc.scrollHeight <= sc.clientHeight + 4) sc = sc.parentElement;
    if (sc) sc.scrollTop = sc.scrollHeight;
    await new Promise(r => setTimeout(r, 1200));
    it = find();
    if (!it && d.querySelectorAll('[data-e2e=dm-new-conversation-item]').length === before) { await new Promise(r => setTimeout(r, 1500)); if (d.querySelectorAll('[data-e2e=dm-new-conversation-item]').length === before) break; }
  }
  if (!it) { const all = [...d.querySelectorAll('[data-e2e=dm-new-conversation-item]')]; return { error: 'discussion « ' + name + ' » introuvable (' + all.length + ' discussions parcourues)', names: all.slice(0, 30).map(e => (e.querySelector('[data-e2e=dm-new-conversation-nickname]') || {}).innerText) }; }
  it.click();
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 400));
    const n = (d.querySelector('[data-e2e=dm-new-chat-nickname]') || {}).innerText;
    if (norm(n) === norm(name) && d.querySelector('[data-e2e=dm-new-chat-item]')) break;
  }
  await new Promise(r => setTimeout(r, 800));
  // 26/11 : chaque message garde la date du dernier séparateur affiché au-dessus (« 24 novembre 2026 11:29 », « Hier 14:02 »…)
  let when = '';
  const msgs = [...d.querySelectorAll('[data-e2e=dm-new-time-separator], [data-e2e=dm-new-chat-item]')].map(e => {
    if (e.getAttribute('data-e2e') === 'dm-new-time-separator') { when = (e.innerText || '').trim(); return null; }
    const a = e.querySelector('[data-e2e=chat-avatar]');
    const href = a ? (a.getAttribute('href') || (a.closest('a') || {}).href || '') : '';
    const t = ((e.querySelector('[data-e2e=dm-new-message-text]') || {}).innerText || (e.querySelector('[data-e2e=dm-new-shared-video]') ? '[vidéo partagée]' : '')).trim();
    return { me: /@fik_conciergerie/.test(href), text: t, when };
  }).filter(m => m && m.text && m.text !== 'fik_conciergerie');
  return { ok: true, chat: (d.querySelector('[data-e2e=dm-new-chat-nickname]') || {}).innerText, handle: (d.querySelector('[data-e2e=chat-uniqueid]') || {}).innerText, messages: msgs.slice(-20) };
})""" % FRAME


async def _open_chat(p: Page, name: str) -> dict:
    if not await p.js(f'!!({FRAME})'):
        await p.call('Page.navigate', {'url': URL})
        await asyncio.sleep(12)
    await _dismiss(p)
    await asyncio.sleep(1)
    st = await p.js(JS_STATE) or {}
    if '/login' in str(st.get('href')):
        return {'ok': False, 'error': 'TikTok déconnecté du PC cloud'}
    if st.get('captcha'):
        return {'ok': False, 'error': 'puzzle anti-robot TikTok à faire sur MON PC'}
    return await p.js(f'({JS_OPEN})({json.dumps(name)})') or {'ok': False, 'error': 'page TikTok muette'}


async def read_chat(name: str) -> dict:
    async with LOCK:
        async with Page('https://www.tiktok.com', URL) as p:
            r = await _open_chat(p, name)
            return r if r.get('ok') else {'ok': False, **r}


async def reply(name: str, text: str, dry: bool = False) -> dict:
    text = ' '.join(text.split())[:1500]
    if not text:
        return {'ok': False, 'error': 'texte vide'}
    async with LOCK:
        async with Page('https://www.tiktok.com', URL) as p:
            await p.call('Page.bringToFront', {})   # 04/12 : onglet caché (WhatsApp devant) = clics ignorés par Chrome
            r = await _open_chat(p, name)
            if not r.get('ok'):
                return {'ok': False, **r}
            before = sum(1 for m in r['messages'] if m['me'])
            p.activate()
            await asyncio.sleep(0.5)
            ok = await p.js(f"""(() => {{ const d = {FRAME}; const e = d && d.querySelector('[data-e2e=message-input-area] .public-DraftEditor-content, .public-DraftEditor-content');
              if (!e) return false; e.focus(); const r = d.createRange(); r.selectNodeContents(e); const s = d.getSelection(); s.removeAllRanges(); s.addRange(r); return true; }})()""")
            if not ok:
                return {'ok': False, 'error': "zone d'écriture TikTok introuvable", 'shot': await _shot(p)}
            await _key(p, 'Backspace', 'Backspace', 8)
            await asyncio.sleep(0.4)
            left = (await p.js(f"(() => {{ const d = {FRAME}; return (d.querySelector('.public-DraftEditor-content') || {{}}).innerText || ''; }})()") or '').strip()
            if left:   # une fenêtre TikTok garde le clavier : on n'écrit rien par-dessus un vieux texte
                return {'ok': False, 'error': "la zone d'écriture TikTok n'a pas pu être vidée (fenêtre ouverte ?)", 'shot': await _shot(p)}
            await p.call('Input.insertText', {'text': text})
            await asyncio.sleep(1)
            typed = (await p.js(f"(() => {{ const d = {FRAME}; return (d.querySelector('.public-DraftEditor-content') || {{}}).innerText || ''; }})()") or '').strip()
            if ' '.join(typed.split())[:40] != text[:40]:
                return {'ok': False, 'error': "le message ne s'est pas écrit correctement", 'typed': typed[:200], 'shot': await _shot(p)}
            if dry:
                shot = await _shot(p)
                await p.js(f"(() => {{ const d = {FRAME}; const e = d.querySelector('.public-DraftEditor-content'); e.focus(); const r = d.createRange(); r.selectNodeContents(e); const s = d.getSelection(); s.removeAllRanges(); s.addRange(r); }})()")
                await _key(p, 'Backspace', 'Backspace', 8)
                return {'ok': True, 'dry': True, 'chat': r.get('chat'), 'typed': typed, 'messages': r['messages'], 'shot': shot}
            for t in ('keyDown', 'keyUp'):
                ev = {'type': t, 'key': 'Enter', 'code': 'Enter', 'windowsVirtualKeyCode': 13}
                if t == 'keyDown':
                    ev['text'] = '\r'
                await p.call('Input.dispatchKeyEvent', ev)
            # envoyé = un message de plus de notre côté qui commence comme le texte
            for _ in range(15):
                await asyncio.sleep(1)
                mine = await p.js(f"""(() => {{ const d = {FRAME}; return [...d.querySelectorAll('[data-e2e=dm-new-chat-item]')].filter(e => {{ const a = e.querySelector('[data-e2e=chat-avatar]');
                  return a && /@fik_conciergerie/.test(a.getAttribute('href') || (a.closest('a') || {{}}).href || ''); }}).map(e => ((e.querySelector('[data-e2e=dm-new-message-text]') || {{}}).innerText || '').trim()); }})()""") or []
                if len(mine) > before and ' '.join(mine[-1].split())[:30] == text[:30]:
                    return {'ok': True, 'chat': r.get('chat')}
            return {'ok': False, 'error': "TikTok n'a pas confirmé l'envoi (vérifie sur MON PC)", 'shot': await _shot(p)}


# 06/12 : répondre SOUS un commentaire (Kouider : « il doit pouvoir faire la même chose que WhatsApp et les messages TikTok »).
# La vidéo (id venu de Activité → Commentaires), le panneau des commentaires, le commentaire de `name` qui commence par `comment`,
# son bouton « Répondre », le texte, « Publier », puis vérification que notre réponse apparaît.
JS_FIND_COMMENT = r"""((name, snip) => {
  const norm = t => (t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const n = norm(name), s = norm(snip).slice(0, 25);
  const btns = [...document.querySelectorAll('[data-e2e^=comment-reply], span, button, div[role=button], p')]
    .filter(e => /^(Répondre|Reply)$/i.test((e.innerText || '').trim()));
  for (const b of btns) {
    let box = b;
    for (let i = 0; i < 8 && box; i++) {
      box = box.parentElement;
      const t = norm(box && box.innerText);
      if (t.includes(n) && (!s || t.includes(s))) {
        if (t.length > 1500) break;
        b.setAttribute('data-claude-reply', '1');
        return { ok: true, box: t.slice(0, 200) };
      }
    }
  }
  return { ok: false, replies: btns.length, comments: document.querySelectorAll('[data-e2e*=comment-level], [data-e2e*=comment-item]').length };
})"""

EDITOR = "document.querySelector('[data-e2e=comment-input] [contenteditable=true], [data-e2e=comment-text] [contenteditable=true], [data-e2e=comment-input] .public-DraftEditor-content')"


async def comment_reply(video: str, name: str, comment: str, text: str, dry: bool = False) -> dict:
    text = ' '.join(text.split())[:150 * 4]
    if not (video and name and text):
        return {'ok': False, 'error': 'vidéo, nom ou texte manquant'}
    url = f'https://www.tiktok.com/@fik_conciergerie/video/{video}'
    async with LOCK:
        async with Page('https://www.tiktok.com/@fik_conciergerie/video/', url) as p:
            keep = False   # puzzle : l'onglet reste ouvert pour que Kouider le fasse glisser sur MON PC
            try:
                await p.call('Page.bringToFront', {})
                await p.call('Page.navigate', {'url': url})
                await asyncio.sleep(10)
                await _dismiss(p)
                st = await p.js(JS_STATE) or {}
                if st.get('captcha'):
                    keep = True
                    return {'ok': False, 'captcha': True, 'error': 'puzzle anti-robot TikTok à faire sur MON PC', 'shot': await _shot(p)}
                if not await p.js(EDITOR.replace("document.querySelector", "!!document.querySelector")):
                    await p.js("(() => { const i = document.querySelector('[data-e2e=comment-icon]'); if (i) (i.closest('button') || i).click(); })()")
                    await asyncio.sleep(6)
                found = {'ok': False}
                for _ in range(4):
                    found = await p.js(f'({JS_FIND_COMMENT})({json.dumps(name)}, {json.dumps(comment)})') or {'ok': False}
                    if found.get('ok'):
                        break
                    await p.js("(() => { const l = document.querySelector('[class*=CommentListContainer], [class*=comment-list], [data-e2e=comment-list]'); if (l) l.scrollBy(0, 800); })()")
                    await asyncio.sleep(3)
                if not found.get('ok'):
                    st = await p.js(JS_STATE) or {}
                    keep = bool(st.get('captcha'))
                    why = 'puzzle anti-robot TikTok à faire sur MON PC' if keep else "commentaire introuvable sous la vidéo"
                    return {'ok': False, 'captcha': keep, 'error': why, 'debug': found, 'shot': await _shot(p)}
                p.activate()
                await p.js("document.querySelector('[data-claude-reply]').click()")
                await asyncio.sleep(2)
                ok = await p.js(f"(() => {{ const e = {EDITOR}; if (!e) return false; e.focus(); const r = document.createRange(); r.selectNodeContents(e); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; }})()")
                if not ok:
                    return {'ok': False, 'error': 'zone de réponse introuvable', 'shot': await _shot(p)}
                await p.call('Input.insertText', {'text': text})
                await asyncio.sleep(1.2)
                typed = (await p.js(f"(() => ({EDITOR} || {{}}).innerText || '')()") or '').strip()
                if ' '.join(text.split())[:25].lower() not in ' '.join(typed.split()).lower():
                    return {'ok': False, 'error': "la réponse ne s'est pas écrite correctement", 'typed': typed[:200], 'shot': await _shot(p)}
                if dry:
                    shot = await _shot(p)
                    await p.js(f"(() => {{ const e = {EDITOR}; e.focus(); const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }})()")
                    await _key(p, 'Backspace', 'Backspace', 8)
                    return {'ok': True, 'dry': True, 'typed': typed, 'found': found.get('box'), 'shot': shot}
                await p.js("(() => { const b = document.querySelector('[data-e2e=comment-post]'); if (b) b.click(); })()")
                snip = ' '.join(text.split())[:30].lower()
                for _ in range(12):
                    await asyncio.sleep(1)
                    left = (await p.js(f"(() => ({EDITOR} || {{}}).innerText || '')()") or '').strip()
                    body = ' '.join((await p.js("document.body.innerText") or '').split()).lower()
                    if not left and snip in body:
                        return {'ok': True}
                return {'ok': False, 'error': "TikTok n'a pas confirmé la publication (vérifie sur MON PC)", 'shot': await _shot(p)}
            finally:
                try:
                    if not keep:
                        cdp_json(f'/json/close/{p.target}')   # l'onglet vidéo ne doit pas devenir « l'onglet TikTok » du scan
                except Exception:
                    pass


PROFILE = 'https://www.tiktok.com/@fik_conciergerie'


STUDIO_CONTENT = 'https://www.tiktok.com/tiktokstudio/content'


def _int(v) -> int:
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _studio_items(bodies: list[dict]) -> list[dict]:
    """Réponses de Studio (…/manage/item_list) → vidéos sans doublon, chiffres en nombres (Studio les envoie en texte)."""
    out: dict = {}
    for b in bodies:
        for it in (b.get('item_list') or []):
            vid = str(it.get('item_id') or '')
            if vid:
                out[vid] = {'id': vid, 'desc': (it.get('desc') or '')[:300], 'create_time': _int(it.get('create_time')), 'duration': _int(it.get('duration')),
                            'plays': _int(it.get('play_count')), 'likes': _int(it.get('like_count')), 'comments': _int(it.get('comment_count')),
                            'shares': _int(it.get('share_count')), 'saves': _int(it.get('favorite_count'))}
    return sorted(out.values(), key=lambda v: -v['create_time'])


async def _capture_tab(url: str, needle: str, wait: float) -> list[dict]:
    async with Page(url, url) as p:
        try:
            return await _capture(p, url, needle, wait)
        finally:
            try:
                cdp_json(f'/json/close/{p.target}')
            except Exception:
                pass


async def recent() -> dict:
    """27/11 : les DERNIÈRES vidéos avec leurs chiffres (les analyses de Studio ne donnent que les plus vues → la pub d'hier manquait).
    21/12 : TikTok ne sert plus la page du profil au PC cloud (« Une erreur est survenue », bilans des pubs arrêtés depuis le 17/12)
    → la liste « Publications » de Studio d'abord, le profil en secours."""
    async with LOCK:
        items = _studio_items(await _capture_tab(STUDIO_CONTENT, '/creator/manage/item_list/', 14))
        if items:
            return {'ok': True, 'videos': items}
        bodies = await _capture_tab(PROFILE, '/api/post/item_list/', 18)
    for b in bodies:
        for it in (b.get('itemList') or []):
            s = it.get('stats') or {}
            items.append({'id': it.get('id'), 'desc': (it.get('desc') or '')[:300], 'create_time': it.get('createTime'),
                          'duration': ((it.get('video') or {}).get('duration') or 0) * 1000, 'plays': s.get('playCount'), 'likes': s.get('diggCount'),
                          'comments': s.get('commentCount'), 'shares': s.get('shareCount'), 'saves': s.get('collectCount')})
    if not items:
        return {'ok': False, 'error': 'vidéos illisibles (Studio et profil)'}
    return {'ok': True, 'videos': items}


# ── Reconnexion (26/12 : l'alerte promettait « connecte TikTok », mais rien n'y répondait) ──────────────────

OUTBOX = Path(__file__).resolve().parent.parent / 'tgcall' / 'outbox'   # envoyé à Kouider sur Telegram
QR_URL = 'https://www.tiktok.com/login/qrcode?lang=fr&redirect_url=https%3A%2F%2Fwww.tiktok.com%2Fmessages%3Flang%3Dfr'
_CONNECT: dict = {'task': None}
JS_QR = """(() => {
  const c = document.querySelector('[data-e2e=qr-code] canvas'); const r = c && c.getBoundingClientRect();
  const t = document.body ? document.body.innerText : '';
  return { qr: r && r.width > 60 ? { x: r.x, y: r.y, w: r.width, h: r.height } : null, href: location.href,
    scanned: /scann[ée]|scanned|confirme(r|z)? (la connexion )?sur ton/i.test(t) && !(r && r.width > 60),
    verify: /vérifi(e|er|cation)[^\\n]{0,40}(identité|compte|code|e-mail)|verify (it|your)|code (à|de) \\d chiffres/i.test(t) };
})()"""


def _telegram(text: str, jpg: bytes | None = None) -> None:
    OUTBOX.mkdir(exist_ok=True)
    stamp = str(time.time_ns())
    if jpg:
        (OUTBOX / f'{stamp}.jpg').write_bytes(jpg)
    tmp = OUTBOX / f'{stamp}.tmp'
    tmp.write_text(text, encoding='utf-8')
    tmp.rename(OUTBOX / f'{stamp}.txt')


async def _qr_shot(p: Page, box: dict) -> bytes:
    import base64
    m = 14
    r = await p.call('Page.captureScreenshot', {'format': 'jpeg', 'quality': 95, 'clip': {
        'x': box['x'] - m, 'y': box['y'] - m, 'width': box['w'] + 2 * m, 'height': box['h'] + 2 * m, 'scale': 4}})
    return base64.b64decode(r['data'])


# ── Reconnexion toute seule (26/12, demande de Kouider) : identifiant → code reçu dans la boîte mail FIK → connecté ──
# Identifiant et mot de passe : .env du serveur (TIKTOK_USER, TIKTOK_PASSWORD), jamais dans le dépôt ni dans les journaux.
LOGIN_URL = 'https://www.tiktok.com/login/phone-or-email/email?lang=fr'
MAILS = os.environ.get('CLOUDPC_BACKEND', 'https://ibrahim-backend-production.up.railway.app') + '/api/nexus/data/emails?max=6'
LOGIN_FILE = SEEN.parent / 'tt_login.json'
JS_LOGIN = r"""(() => {
  const v = e => e.offsetParent !== null && e.getBoundingClientRect().width > 0, t = document.body ? document.body.innerText : '';
  return { href: location.href,
    form: !!document.querySelector('input[name=username]') && !!document.querySelector('input[type=password]'),
    wrong: /ne correspondent pas|mot de passe (est )?incorrect|incorrect (account|password)|doesn.t match our records/i.test(t),
    limit: /trop de tentatives|nombre maximal|maximum number of attempts|too many attempts|réessaie plus tard/i.test(t),
    captcha: /Drag the slider|fit the puzzle|(Faites|Fais) glisser|puzzle/i.test(t),
    email: [...document.querySelectorAll('[class*=pc-home-item-content]')].some(e => v(e) && /@/.test(e.innerText)),
    code: [...document.querySelectorAll('input')].some(i => v(i) && /6 (chiffres|digits)|6-digit/i.test(i.placeholder)) };
})()"""


def _login_mem() -> dict:
    try:
        return json.loads(LOGIN_FILE.read_text())
    except Exception:
        return {}


def _pw_id() -> str:
    """Empreinte courte : savoir si le mot de passe a changé depuis un refus, sans jamais l'écrire."""
    import hashlib
    return hashlib.sha256(('tt:' + os.environ.get('TIKTOK_PASSWORD', '')).encode()).hexdigest()[:10]


def auto_allowed(mem: dict, now: float, manual: bool = False) -> bool:
    """Seul : 1 essai par 6 h, 3 échecs de suite au plus. Mot de passe refusé = plus jamais avant qu'il change."""
    if not os.environ.get('TIKTOK_USER') or not os.environ.get('TIKTOK_PASSWORD') or mem.get('refused') == _pw_id():
        return False
    return manual or (now - mem.get('last', 0) >= 6 * 3600 and mem.get('fails', 0) < 3)


def pick_code(mails: list, since: float) -> str | None:
    """Code à 6 chiffres du mail de TikTok (adresse exacte) arrivé après la demande."""
    from email.utils import parsedate_to_datetime
    for m in mails:
        if not re.search(r'@account\.tiktok\.com>?\s*$', m.get('from') or '', re.I):
            continue
        try:
            if parsedate_to_datetime(m['date']).timestamp() < since - 20:
                continue
        except Exception:
            continue
        x = re.search(r'(?<!\d)(\d{6})(?!\d)', f"{m.get('subject') or ''} {m.get('snippet') or ''}")
        if x:
            return x[1]
    return None


async def _mail_code(since: float, wait: int = 100) -> str | None:
    end = time.monotonic() + wait
    async with aiohttp.ClientSession(headers={'Authorization': 'Bearer ' + os.environ.get('PC_AGENT_TOKEN', '')}) as http:
        while time.monotonic() < end:
            await asyncio.sleep(6)
            try:
                async with http.get(MAILS, timeout=aiohttp.ClientTimeout(total=20)) as r:
                    c = pick_code((await r.json()).get('emails') or [], since)
            except Exception as e:
                log.info('boîte mail illisible : %s', str(e)[:80])
                continue
            if c:
                return c
    return None


async def _login_steps() -> str:
    """« ok » ou la raison de l'échec. Un seul envoi du mot de passe et un seul code ; jamais de puzzle contourné."""
    async with Page(LOGIN_URL, LOGIN_URL) as p:
        try:
            await p.call('Page.bringToFront')
            sent = emailed = 0.0
            coded = False
            end = time.monotonic() + 200
            while time.monotonic() < end:
                await asyncio.sleep(2)
                try:
                    st = await p.js(JS_LOGIN) or {}
                except RuntimeError:
                    continue   # page en train de changer
                if '/login' not in st.get('href', '/login'):
                    return 'ok'
                if st.get('captcha'):
                    return 'puzzle'
                if st.get('limit'):
                    return 'limite'
                if not sent:
                    if not st.get('form'):
                        continue
                    await asyncio.sleep(3)
                    for sel, val in (('input[name=username]', os.environ['TIKTOK_USER']), ('input[type=password]', os.environ['TIKTOK_PASSWORD'])):
                        await p.js(f"(() => {{ const i = document.querySelector('{sel}'); i.focus(); i.select(); }})()")
                        await asyncio.sleep(random.uniform(.4, .9))
                        await p.call('Input.insertText', {'text': val})
                        await asyncio.sleep(random.uniform(.6, 1.2))
                    await p.js("document.querySelector('[data-e2e=login-button], button[type=submit]').click()")
                    sent = time.monotonic()
                elif st.get('wrong') and not emailed:
                    return 'refuse'
                elif st.get('email') and not emailed:
                    emailed = time.time()
                    await p.js("[...document.querySelectorAll('[class*=pc-home-item-content]')].find(e => /@/.test(e.innerText)).click()")
                    await asyncio.sleep(4)
                elif st.get('code') and not coded:
                    c = await _mail_code(emailed or time.time())
                    if not c:
                        return 'mail'
                    await p.js("[...document.querySelectorAll('input')].find(i => i.offsetParent && /6 (chiffres|digits)|6-digit/i.test(i.placeholder)).focus()")
                    await p.call('Input.insertText', {'text': c})
                    await asyncio.sleep(1)
                    await p.js("[...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.disabled && /^(suivant|next)$/i.test(b.innerText.trim())).pop()?.click()")
                    coded = True
                    end = time.monotonic() + 30
            return 'temps'
        finally:
            try:
                cdp_json(f'/json/close/{p.target}')
            except Exception:
                pass


WHY = {'refuse': 'TikTok refuse le mot de passe enregistré (il a peut-être changé)', 'puzzle': 'TikTok demande un puzzle anti-robot',
       'limite': 'TikTok dit qu\'il y a eu trop d\'essais', 'mail': 'le code de TikTok n\'est pas arrivé dans la boîte mail FIK',
       'temps': 'TikTok n\'a pas fini la connexion'}


async def _auto_login(manual: bool = False) -> str | None:
    """None = pas d'essai permis. À appeler avec LOCK déjà pris."""
    mem = _login_mem()
    if not auto_allowed(mem, time.time(), manual):
        return None
    mem['last'] = time.time()
    LOGIN_FILE.write_text(json.dumps(mem))   # noté avant : un plantage ne relance pas la connexion en boucle
    try:
        why = await _login_steps()
    except Exception as e:
        log.warning('connexion seule : %s', str(e)[:120])
        why = 'temps'
    mem['fails'] = 0 if why == 'ok' else mem.get('fails', 0) + 1
    mem['refused'] = _pw_id() if why == 'refuse' else None
    LOGIN_FILE.write_text(json.dumps(mem))
    log.info('TikTok, connexion seule : %s', why)
    return why


def _close(p: Page) -> None:
    """27/12 : la page du code QR, restée ouverte, se rafraîchit sans fin et avait pris 2,2 Go de mémoire en une nuit."""
    try:
        cdp_json(f'/json/close/{p.target}')
    except Exception:
        pass


async def _connect(emit, rounds: int = 4, send=_telegram) -> bool:
    """Un code vit ~60 s : on en envoie un neuf à chaque expiration (4 au plus), et on s'arrête dès que TikTok est connecté."""
    async with LOCK:
        async with Page('https://www.tiktok.com/login', QR_URL) as p:
            asked = False
            for n in range(1, rounds + 1):
                await p.call('Page.navigate', {'url': QR_URL})
                box = None
                for _ in range(20):
                    await asyncio.sleep(1)
                    st = await p.js(JS_QR) or {}
                    if '/login' not in st.get('href', '/login'):
                        break
                    if st.get('qr'):
                        await asyncio.sleep(1.5)   # le dessin du code finit d'apparaître
                        box = (await p.js(JS_QR) or {}).get('qr')
                        break
                if box:
                    send(f'🎵 Code TikTok {n}/{rounds} (valable 1 minute)\n'
                         'TikTok → Profil → ☰ → Mon code QR → scanner. Affiche ce code sur un autre écran, '
                         'ou enregistre la photo et choisis-la dans la galerie du scanner. Puis « Confirmer ».', await _qr_shot(p, box))
                end = time.monotonic() + (56 if box else 5)
                while time.monotonic() < end:
                    await asyncio.sleep(2)
                    try:
                        st = await p.js(JS_QR) or {}
                    except RuntimeError:
                        continue   # page en train de changer
                    if '/login' not in st.get('href', '/login'):
                        await asyncio.sleep(8)
                        if (await p.js(JS_STATE) or {}).get('logged'):
                            _STATE['logged'] = True
                            await emit('cloud:tt_state', {'logged_in': True})
                            send('✅ TikTok est reconnecté. Je relis tes messages et tes commentaires.')
                            log.info('TikTok reconnecté par code QR')
                            _close(p)
                            return True
                    if st.get('verify') or st.get('scanned'):
                        if st.get('verify') and not asked:
                            asked = True
                            send('🔐 TikTok demande une vérification de plus. Ouvre l\'app → MON PC → écran du PC cloud, '
                                 'et termine là-bas : je t\'attends 5 minutes.', await p.screenshot())
                            end = time.monotonic() + 300
                        elif not asked:
                            end = max(end, time.monotonic() + 45)   # scanné : lui laisser le temps de confirmer
                if asked:
                    break
            send('⌛ TikTok n\'est toujours pas connecté. Quand tu es prêt, dis « connecte TikTok » et je renvoie des codes neufs.')
            if not asked:   # vérification en cours : il peut encore finir sur MON PC
                _close(p)
            return False


async def connect(emit) -> dict:
    t = _CONNECT['task']
    if t and not t.done():
        return {'ok': True, 'running': True}
    async with LOCK:
        async with Page('https://www.tiktok.com', URL) as p:
            await p.call('Page.navigate', {'url': URL})
            await asyncio.sleep(9)
            if (await p.js(JS_STATE) or {}).get('logged'):
                _STATE['logged'] = True
                await emit('cloud:tt_state', {'logged_in': True})
                return {'ok': True, 'logged_in': True}

    async def run():
        try:
            async with LOCK:
                why = await _auto_login(manual=True)
                if why == 'ok':
                    async with Page('https://www.tiktok.com', URL) as p:
                        await p.call('Page.navigate', {'url': URL})
                        await asyncio.sleep(12)
                        if (await p.js(JS_STATE) or {}).get('logged'):
                            _STATE['logged'] = True
                            await emit('cloud:tt_state', {'logged_in': True})
                            _telegram('✅ TikTok est reconnecté, tu n\'as rien à faire.')
                            return
            if why:
                _telegram(f'Je n\'ai pas pu me connecter seul : {WHY.get(why, WHY["temps"])}. Je t\'envoie un code à scanner.')
            await _connect(emit)
        except Exception as e:
            log.warning('connexion TikTok : %s', e)
            _telegram('⚠️ La page de connexion TikTok n\'a pas répondu. Redis « connecte TikTok » dans une minute.')
    _CONNECT['task'] = asyncio.create_task(run())
    return {'ok': True, 'started': True}


async def action(d: dict, emit=None) -> dict:
    if d.get('action') == 'connect' and emit:
        return await connect(emit)
    if d.get('action') == 'read_chat':
        return await read_chat(str(d.get('name') or ''))
    if d.get('action') == 'comment_reply':
        return await comment_reply(str(d.get('video') or ''), str(d.get('name') or ''), str(d.get('comment') or ''), str(d.get('text') or ''), bool(d.get('dry')))
    if d.get('action') == 'reply':
        return await reply(str(d.get('name') or ''), str(d.get('text') or ''), bool(d.get('dry')))
    if d.get('action') == 'insights':
        r = await insights()
        if r.get('ok'):
            try:
                r['recent'] = (await recent()).get('videos') or []
            except Exception as e:
                log.info('vidéos récentes : %s', e)
        return r
    if d.get('action') == 'recent':
        return await recent()
    if d.get('action') == 'publish':
        return await publish(str(d.get('url') or ''), str(d.get('caption') or ''), bool(d.get('dry')))
    if d.get('action') == 'status':
        async with LOCK:
            async with Page('https://www.tiktok.com', URL) as p:
                return {'ok': True, **(await p.js(JS_STATE) or {})}
    return {'ok': False, 'error': 'action TikTok inconnue'}
