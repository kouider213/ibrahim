import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { getKidProfile, logKidTime } from '../../integrations/papa-time.js';
import { kvGet, kvSet } from '../../integrations/app-store.js';
import { mergeMonde, type MState } from '../../integrations/monde-merge.js';
import { synthesizeKidVoice } from '../../notifications/dispatcher.js';

// Page « FENNOU » de l'app : le compagnon de jeu du fils de Kouider. Seulement le prénom, la mascotte et ce qu'il aime
// (pour les jeux) + le journal des parties (pour les rappels « temps avec le petit » et le bilan du dimanche).
// Rien du business ici. Les photos de la famille restent sur l'appareil, jamais envoyées.
const router = Router();

// 30/12 « Jouer à deux téléphones » : un lien privé pour la famille (maman). Il n'ouvre QUE la progression du jeu et la voix qui dit
// le prénom — jamais le reste de Dzaryx. On ne garde que l'empreinte du code, et Kouider peut couper tous les liens d'un geste.
const FAM_KEY = 'kouider:kid:monde:famille';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
async function famList(): Promise<Array<{ h: string; at: string }>> {
  try { const l = JSON.parse((await kvGet(FAM_KEY)) ?? '[]') as unknown; return Array.isArray(l) ? l as Array<{ h: string; at: string }> : []; } catch { return []; }
}
const family = new WeakSet<object>();   // requêtes venues d'un lien famille
router.use((req, res, next) => {
  const m = /^Famille ([\w-]{20,60})$/.exec(req.headers.authorization ?? '');
  if (!m) { next(); return; }
  if (!['/monde', '/voice'].includes(req.path)) { res.status(403).json({ error: 'Ce lien sert seulement au jeu' }); return; }
  void famList().then(l => {
    if (!l.some(x => x.h === hash(m[1]!))) { res.status(401).json({ error: 'lien coupé' }); return; }
    family.add(req); next();
  }).catch(next);
});
router.use((req, res, next) => { if (family.has(req)) next(); else requireMobileAuth(req, res, next); }, (req, res, next) => {
  if (family.has(req)) { next(); return; }
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  next();
});

// GET /api/kid/profile
router.get('/profile', async (_req, res) => {
  try { const p = await getKidProfile(); res.json({ name: p.name, mascot: p.mascot, likes: p.likes }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// POST /api/kid/session { game, minutes, wins } — une partie jouée dans l'app
router.post('/session', async (req, res) => {
  const b = req.body as { game?: string; minutes?: number; wins?: number };
  const minutes = Number(b.minutes);
  if (!(minutes > 0)) { res.status(400).json({ error: 'durée invalide' }); return; }
  try {
    await logKidTime({ kind: 'jeu', minutes, what: String(b.game ?? 'jeu').slice(0, 40), wins: Math.max(0, Math.round(Number(b.wins) || 0)) });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// 30/12 « Mon monde » (jeu éducatif 3D, /ibrahim/monde/) : la progression, gardée ici pour ne pas être perdue si le
// téléphone efface la page. Jamais de photo ni de voix : elles restent sur l'appareil.
const MONDE_KEY = 'kouider:kid:monde';
const readMonde = async (): Promise<MState | null> => { const s = JSON.parse((await kvGet(MONDE_KEY)) ?? 'null') as MState | null; return s?.v === 1 ? s : null; };
router.get('/monde', async (req, res) => {
  try {
    const [p, state] = await Promise.all([getKidProfile(), readMonde()]), fam = family.has(req);
    res.json({ name: p.name === 'le petit' ? '' : p.name, born: (p.born ?? '').slice(0, 7), state, ...(fam ? { famille: true } : { liens: (await famList()).length }) });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});
// Les téléphones se complètent : on réunit, on n'écrase jamais. Une écriture à la fois.
let queue: Promise<unknown> = Promise.resolve();
router.post('/monde', async (req, res) => {
  const s = req.body as MState | undefined, txt = JSON.stringify(s ?? null), obj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (s?.v !== 1 || typeof s.stars !== 'number' || !obj(s.words) || !obj(s.games) || !obj(s.days) || (s.parts && Object.keys(s.parts).length > 12) || txt.length > 90_000) { res.status(400).json({ error: 'progression invalide' }); return; }
  const job = queue.then(async () => { const out = mergeMonde(await readMonde(), s); await kvSet(MONDE_KEY, JSON.stringify(out)); return out; });
  queue = job.catch(() => {});
  try { res.json({ ok: true, state: await job }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// POST /api/kid/famille → nouveau lien ; DELETE → tous les liens coupés (Kouider seulement)
router.post('/famille', async (_req, res) => {
  try {
    const t = randomBytes(18).toString('base64url'), l = [...await famList(), { h: hash(t), at: new Date().toISOString() }].slice(-5);
    await kvSet(FAM_KEY, JSON.stringify(l));
    res.json({ url: `https://kouider213.github.io/ibrahim/monde/#famille=${t}`, liens: l.length });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});
router.delete('/famille', async (_req, res) => {
  try { await kvSet(FAM_KEY, '[]'); res.json({ ok: true, liens: 0 }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// GET /api/kid/voice?k=hi|bravo|night — son prénom dit par la même voix que le jeu (gratuite)
router.get('/voice', async (req, res) => {
  try {
    const { name } = await getKidProfile(), k = String(req.query['k'] ?? '');
    const text = name === 'le petit' ? '' : ({ hi: `Coucou ${name} ! On joue ?`, bravo: `Bravo ${name} !`, night: `Bonne nuit ${name}. Fais de beaux rêves.` } as Record<string, string>)[k];
    const mp3 = text ? await synthesizeKidVoice(text) : null;
    if (!mp3) { res.status(404).json({ error: 'voix indisponible' }); return; }
    res.setHeader('Content-Type', 'audio/mpeg'); res.send(mp3);
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

export default router;
