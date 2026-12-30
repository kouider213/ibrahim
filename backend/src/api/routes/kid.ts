import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { getKidProfile, logKidTime } from '../../integrations/papa-time.js';
import { kvGet, kvSet } from '../../integrations/app-store.js';
import { synthesizeKidVoice } from '../../notifications/dispatcher.js';

// Page « FENNOU » de l'app : le compagnon de jeu du fils de Kouider. Seulement le prénom, la mascotte et ce qu'il aime
// (pour les jeux) + le journal des parties (pour les rappels « temps avec le petit » et le bilan du dimanche).
// Rien du business ici. Les photos de la famille restent sur l'appareil, jamais envoyées.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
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
router.get('/monde', async (_req, res) => {
  try {
    const [p, raw] = await Promise.all([getKidProfile(), kvGet(MONDE_KEY)]);
    res.json({ name: p.name === 'le petit' ? '' : p.name, born: p.born ?? '', state: raw ? JSON.parse(raw) as unknown : null });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});
router.post('/monde', async (req, res) => {
  const s = req.body as { v?: number; stars?: number; words?: unknown; games?: unknown };
  const txt = JSON.stringify(s ?? null);
  if (s?.v !== 1 || typeof s.stars !== 'number' || !s.words || !s.games || txt.length > 60_000) { res.status(400).json({ error: 'progression invalide' }); return; }
  try {
    const old = JSON.parse((await kvGet(MONDE_KEY)) ?? 'null') as { stars?: number } | null;
    if (old && (old.stars ?? 0) > s.stars) { res.json({ ok: true, kept: true }); return; }   // un appareil en retard n'écrase pas le plus avancé
    await kvSet(MONDE_KEY, txt); res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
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
