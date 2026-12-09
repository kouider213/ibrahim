import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  type Agent, getAgent, saveAgent, widgetChat, handleTgUpdate, webhookSecret, login, sessionAgent, logout, changePassword,
  publicProfile, applyEdit, listDemandes, listResas, setDemandeStatus, addResa, conflicts, requestDemo,
} from '../../integrations/dzaryx-loueur.js';
import { widgetScript, demoPage, appPage, appManifest, ICON_SVG } from '../../integrations/dzaryx-loueur-ui.js';
import { kvGet, kvSet } from '../../integrations/app-store.js';

// DZARYX LOUEUR (09/12) — routes publiques (bulle du site, page démo, appli, webhook Telegram) + API de l'appli du loueur.

const router = Router();
type Authed = Request & { agent?: Agent; token?: string };
const bearer = (req: Request) => (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim();
const ip = (req: Request) => (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? req.ip ?? '';

async function auth(req: Authed, res: Response, next: NextFunction): Promise<void> {
  const token = bearer(req);
  const a = token ? await sessionAgent(token).catch(() => null) : null;
  if (!a) { res.status(401).json({ error: 'Non connecté' }); return; }
  req.agent = a; req.token = token;
  next();
}

const html = (res: Response, body: string) => {
  res.removeHeader('Content-Security-Policy');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
};

// ── Public ──
router.get('/w/:id.js', async (req, res) => {
  const a = await getAgent(String(req.params['id']));
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(a ? widgetScript(a) : '/* Dzaryx : assistant introuvable */');
});

router.post('/public/:id/chat', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const r = await widgetChat(String(req.params['id']), (req.body ?? {}) as Record<string, unknown>, ip(req));
  res.status(r.error ? 400 : 200).json(r);
});

router.post('/public/demande', async (req, res) => {
  try {
    const r = await requestDemo((req.body ?? {}) as Record<string, unknown>, ip(req));
    res.status(r.ok ? 200 : 400).json(r.ok ? { ok: true, msg: r.msg } : { error: r.msg });
  } catch (e) {
    console.error('[dzaryx-loueur] demande démo', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'Envoi impossible pour le moment, réessayez dans un instant.' });
  }
});

router.get('/demo/:id', async (req, res) => {
  const a = await getAgent(String(req.params['id']));
  if (!a) { res.status(404).send('Démo introuvable'); return; }
  html(res, demoPage(a));
});

router.get('/app/:id', async (req, res) => {
  const a = await getAgent(String(req.params['id']));
  if (!a) { res.status(404).send('Appli introuvable'); return; }
  html(res, appPage(a));
});
router.get('/app/:id/manifest.json', async (req, res) => {
  const a = await getAgent(String(req.params['id']));
  if (!a) { res.status(404).end(); return; }
  res.setHeader('Content-Type', 'application/manifest+json');
  res.send(appManifest(a));
});
router.get('/icon.svg', (_req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(ICON_SVG);
});

// Webhook Telegram du bot des loueurs (le secret dans l'adresse = seul Telegram la connaît)
router.post('/tg/:secret', async (req, res) => {
  if (String(req.params['secret']) !== webhookSecret()) { res.status(404).end(); return; }
  res.json({ ok: true });   // répondre vite à Telegram, le travail continue derrière
  const upd = (req.body ?? {}) as { update_id?: number };
  if (typeof upd.update_id === 'number') {
    const k = `dzl:upd:${upd.update_id}`;
    if (await kvGet(k).catch(() => null)) return;   // Telegram renvoie parfois la même mise à jour
    await kvSet(k, '1', 86_400).catch(() => {});
  }
  void handleTgUpdate(req.body as never).catch(e => console.error('[dzaryx-loueur] tg', e instanceof Error ? e.message : e));
});

// ── Appli du loueur ──
router.post('/login', async (req, res) => {
  const { id, email, password } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || typeof email !== 'string' || typeof password !== 'string') { res.status(400).json({ error: 'E-mail et mot de passe requis' }); return; }
  try {
    const token = await login(id, email, password, ip(req));
    if (!token) { res.status(401).json({ error: 'E-mail ou mot de passe incorrect' }); return; }
    res.json({ token });
  } catch (e) { res.status(429).json({ error: e instanceof Error ? e.message : 'Trop d\'essais' }); }
});

router.get('/me', auth, async (req: Authed, res) => {
  const a = req.agent!;
  const [demandes, resas] = await Promise.all([listDemandes(a.id), listResas(a.id)]);
  res.json({ profile: publicProfile(a), demandes: demandes.slice(0, 150).map(({ sid: _s, ...d }) => d), resas: resas.slice(-400) });
});

router.put('/me', auth, async (req: Authed, res) => {
  const a = (await getAgent(req.agent!.id))!;
  const err = applyEdit(a, (req.body ?? {}) as Record<string, unknown>);
  if (err) { res.status(400).json({ error: err }); return; }
  await saveAgent(a);
  res.json({ profile: publicProfile(a) });
});

router.post('/me/demande', auth, async (req: Authed, res) => {
  const { n, status } = (req.body ?? {}) as { n?: unknown; status?: unknown };
  if (typeof n !== 'number' || !['nouvelle', 'repondue', 'reservee', 'perdue'].includes(String(status))) { res.status(400).json({ error: 'Demande invalide' }); return; }
  await setDemandeStatus(req.agent!, n, status as never);
  res.json({ demandes: (await listDemandes(req.agent!.id)).slice(0, 150).map(({ sid: _s, ...d }) => d) });
});

router.post('/me/resa', auth, async (req: Authed, res) => {
  const a = req.agent!, b = (req.body ?? {}) as Record<string, unknown>;
  const s = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : undefined);
  const o = { op: 'add_resa', car: s('car'), client: s('client'), phone: s('phone'), from: s('from'), to: s('to'), place: s('place'), note: s('note'),
    price: Number(b['price']) || undefined, paid: Number(b['paid']) || undefined };
  if (!b['force'] && (await conflicts(a, o.car, o.from, o.to)).length) {
    const r = await addResa(a, o, false);
    res.json({ conflict: true, msg: r.replace(/^⚠️ /, '').replace(/ Dis « ajoute quand même ».*$/, '') }); return;
  }
  const r = await addResa(a, o, !!b['force']);
  if (!r.startsWith('✅')) { res.status(400).json({ error: r.replace(/^⚠️ /, '') }); return; }
  const m = typeof o.note === 'string' ? o.note.match(/^D(\d+)$/) : null;
  if (m) await setDemandeStatus(a, Number(m[1]), 'reservee');
  res.json({ ok: true, msg: r, resas: (await listResas(a.id)).slice(-400) });
});

router.post('/me/resa/status', auth, async (req: Authed, res) => {
  const { n, status } = (req.body ?? {}) as { n?: unknown; status?: unknown };
  if (typeof n !== 'number' || !['prevue', 'en_cours', 'rendue', 'annulee'].includes(String(status))) { res.status(400).json({ error: 'Invalide' }); return; }
  const { listResas: lr } = await import('../../integrations/dzaryx-loueur.js');
  const list = await lr(req.agent!.id);
  const r = list.find(x => x.n === n);
  if (!r) { res.status(404).json({ error: 'Réservation introuvable' }); return; }
  r.status = status as never;
  await kvSet(`dzl:resa:${req.agent!.id}`, JSON.stringify(list.slice(-1500)));
  res.json({ resas: list.slice(-400) });
});

router.post('/me/password', auth, async (req: Authed, res) => {
  const { old, new: next } = (req.body ?? {}) as Record<string, unknown>;
  const err = await changePassword(req.agent!, String(old ?? ''), String(next ?? ''));
  if (err) { res.status(400).json({ error: err }); return; }
  res.json({ ok: true });
});

router.post('/logout', async (req, res) => {
  const t = bearer(req);
  if (t) await logout(t).catch(() => {});
  res.json({ ok: true });
});

export default router;
