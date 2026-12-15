import { Router, type Request, type Response, type NextFunction } from 'express';
import { randomBytes } from 'crypto';
import { agencies, okId, type Deps } from '../../agences/store.js';
import { hashPassword, checkPassword, sha256 } from '../../auth/device-auth.js';

// API des agences clientes. Le site et l'espace sont sur Vercel (projet fik-agences), qui renvoie /api/* ici.
// Deux clés : cookie « fk » = Kouider (toutes les agences) ; cookie « as » = le patron d'UNE agence.
// L'id de l'agence vient de l'adresse et il est TOUJOURS comparé à la session : jamais d'accès à une autre agence.

const DAYS = 60;
export function agencesRouter(deps: Deps): Router {
  const r = Router(), A = agencies(deps), { kv } = deps;
  const cookie = (q: Request, n: string) => { const v = (q.cookies as Record<string, unknown> | undefined)?.[n]; return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : ''; };
  let owner = { h: '', at: 0 };
  const isOwner = async (q: Request) => {
    const k = cookie(q, 'fk'); if (!k) return false;
    if (Date.now() - owner.at > 60_000) owner = { h: (await kv.get('agc:owner')) ?? '', at: Date.now() };
    return !!owner.h && sha256(k) === owner.h;
  };
  const session = async (q: Request) => {
    const t = cookie(q, 'as'); if (!t) return null;
    const s = JSON.parse((await kv.get(`agc:sess:${sha256(t)}`)) ?? 'null') as { id: string; v: string } | null;
    const a = s && await A.get(s.id);
    return a?.account && sha256(a.account.pw) === s!.v ? a.id : null;   // mot de passe changé = sessions fermées
  };
  const wrap = (fn: (q: Request, s: Response) => Promise<unknown>) => (q: Request, s: Response, _n: NextFunction) => {
    s.set('Cache-Control', 'private, no-store');
    fn(q, s).catch(e => { console.error('[agences]', e instanceof Error ? e.message : e); if (!s.headersSent) s.status(500).json({ err: 'Petit souci technique, réessayez.' }); });
  };
  const hits = new Map<string, { n: number; t: number }>();
  const limit = (key: string, max: number, ms: number) => { const now = Date.now(), h = hits.get(key); if (hits.size > 5000) hits.clear(); if (!h || h.t < now) { hits.set(key, { n: 1, t: now + ms }); return false; } return ++h.n > max; };
  const ip = (q: Request) => String(q.headers['x-forwarded-for'] ?? q.ip ?? '').split(',')[0]!.trim();
  const id = (q: Request) => String(q.params['id'] ?? '');
  const can = async (q: Request) => okId(id(q)) && (await isOwner(q) || await session(q) === id(q));
  const no = (s: Response) => s.status(401).json({ err: 'Connectez-vous.' });

  // ── Site public : l'étiquette (pour la porte Vercel), puis la fiche si l'agence est ouverte au public ──
  r.get('/public/:id', wrap(async (q, s) => {
    const a = await A.get(id(q)); if (!a) return s.status(404).json({ err: 'Introuvable' });
    const base = { id: a.id, site: a.site, sites: a.sites, public: a.public, status: a.status, login: !!a.account };
    if (!a.public && !await isOwner(q)) return s.json(base);
    return s.json({ ...base, name: a.name, city: a.city, address: a.address, hours: a.hours, phones: a.phones, map: a.map, instagram: a.instagram, tiktok: a.tiktok, logo: a.logo, accent: a.accent, demo: !a.public,
      conditions: a.conditions, cars: a.cars.filter(c => !c.off).map(({ id: i, name, tag, info, img, pos }) => ({ id: i, name, tag, info, img, pos })) });
  }));
  r.post('/public/:id/demande', wrap(async (q, s) => {
    const a = await A.get(id(q)); if (!a || a.status !== 'live' || (!a.public && !await isOwner(q))) return s.status(404).json({ err: 'Introuvable' });
    if (limit(`d:${ip(q)}`, 8, 600_000)) return s.status(429).json({ err: 'Trop de demandes. Réessayez dans quelques minutes.' });
    const err = await A.fromSite(a.id, q.body); return err ? s.status(400).json({ err }) : s.json({ ok: true });
  }));
  r.get('/cal/:id/:key', wrap(async (q, s) => {
    const t = await A.ics(id(q), String(q.params['key']).replace(/\.ics$/, '')); return t ? s.type('text/calendar; charset=utf-8').send(t) : s.status(404).end();
  }));

  // ── Connexion du patron ──
  r.post('/login', wrap(async (q, s) => {
    const b = (q.body ?? {}) as Record<string, unknown>, a = await A.get(String(b['id'] ?? ''));
    if (limit(`l:${ip(q)}`, 10, 900_000) || limit(`l:${String(b['id']).slice(0, 40)}`, 30, 900_000)) return s.status(429).json({ err: 'Trop d’essais. Réessayez dans 15 minutes.' });
    if (!a?.account || a.status !== 'live' || a.account.email !== String(b['email'] ?? '').trim().toLowerCase() || !checkPassword(String(b['password'] ?? '').slice(0, 200), a.account.pw)) return s.status(401).json({ err: 'E-mail ou mot de passe incorrect.' });
    const t = randomBytes(32).toString('hex'); await kv.set(`agc:sess:${sha256(t)}`, JSON.stringify({ id: a.id, v: sha256(a.account.pw) }), DAYS * 86_400);
    s.cookie('as', t, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: DAYS * 864e5 }); return s.json({ ok: true });
  }));
  r.post('/logout', wrap(async (q, s) => { const t = cookie(q, 'as'); if (t) await kv.del(`agc:sess:${sha256(t)}`); s.clearCookie('as', { path: '/' }); return s.json({ ok: true }); }));

  // ── Espace de l'agence ──
  r.get('/a/:id', wrap(async (q, s) => {
    if (!await can(q)) return no(s); const o = await isOwner(q), v = await A.view(id(q)); if (!v) return s.status(404).json({ err: 'Introuvable' });
    return !o && v.agency.status !== 'live' ? s.status(403).json({ err: 'Espace suspendu. Contactez FIK.' }) : s.json({ ...v, owner: o });
  }));
  r.post('/a/:id', wrap(async (q, s) => {
    if (!await can(q)) return no(s); if (!await isOwner(q) && (await A.get(id(q)))?.status !== 'live') return s.status(403).json({ err: 'Espace suspendu. Contactez FIK.' });
    if (limit(`o:${id(q)}`, 150, 60_000)) return s.status(429).json({ err: 'Doucement, réessayez dans une minute.' });
    const out = await A.op(id(q), q.body ?? {}); return s.json({ ...out, state: { ...await A.view(id(q)), owner: await isOwner(q) } });
  }));

  // ── Page de Kouider ──
  r.use('/fik', (q, s, n) => { isOwner(q).then(ok => (ok ? n() : no(s)), () => no(s)); });
  r.get('/fik', wrap(async (_q, s) => s.json({ list: await A.list() })));
  r.post('/fik', wrap(async (q, s) => { const o = await A.create(q.body ?? {}); return s.status(o.err ? 400 : 200).json(o); }));
  r.post('/fik/:id', wrap(async (q, s) => {
    const b = (q.body ?? {}) as Record<string, unknown>, a = await A.get(id(q)); if (!a) return s.status(404).json({ err: 'Introuvable' });
    if (b['action'] === 'status') await A.patch(a.id, x => { x.status = b['v'] === 'paused' ? 'paused' : 'live'; });
    else if (b['action'] === 'site' && a.sites.includes(String(b['v']))) await A.patch(a.id, x => { x.site = String(b['v']); });
    else if (b['action'] === 'public') await A.patch(a.id, x => { x.public = b['v'] === true; });
    else if (b['action'] === 'account') {
      const e = String(b['email'] ?? '').trim().toLowerCase(); if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(e) || e.length > 120) return s.status(400).json({ err: 'E-mail incorrect.' });
      const pw = randomBytes(9).toString('base64url'); await A.patch(a.id, x => { x.account = { email: e, pw: hashPassword(pw) }; }); return s.json({ email: e, password: pw });
    } else return s.status(400).json({ err: 'Action inconnue.' });
    return s.json({ ok: true });
  }));
  return r;
}
