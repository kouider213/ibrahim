import { Router, type Request, type Response } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { asLang, carAudio, commentDire, debrief, garder, grade, idees, LangError, moreUnit, oublier, overview, say, talk, voice, type Turn } from '../../integrations/langues.js';
import type { Grade } from '../../integrations/langues-core.js';

// Page LANGUES (25/12) : Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => { if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; } next(); });
const run = (fn: (b: Record<string, unknown>, req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn((req.body ?? {}) as Record<string, unknown>, req)); } catch (e) {
    if (e instanceof LangError) { res.status(400).json({ error: e.message }); return; }
    console.error('[langues]', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'Ça n\'a pas marché. Réessaie dans un instant.' });
  }
};
const S = (v: unknown) => (typeof v === 'string' ? v : '');
router.get('/', run((_b, req) => overview(asLang(req.query['lang']))));
router.post('/grade', run(b => grade(asLang(b['lang']), S(b['id']), S(b['g']) as Grade)));
router.post('/voice', run(b => voice(asLang(b['lang']), S(b['text']))));
router.post('/say', run(b => say(asLang(b['lang']), S(b['target']), S(b['audio']), S(b['mime']) || 'audio/mp4')));
router.post('/talk', run(b => talk(asLang(b['lang']), { scene: S(b['scene']), history: b['history'] as Turn[], audio: S(b['audio']), mime: S(b['mime']), text: S(b['text']) })));
router.post('/debrief', run(b => debrief(asLang(b['lang']), b['history'] as Turn[], S(b['scene']))));
router.post('/idees', run(b => idees(asLang(b['lang']), S(b['scene']), b['history'] as Turn[])));
router.post('/dire', run(b => commentDire(asLang(b['lang']), S(b['text']))));
router.post('/garder', run(b => garder(asLang(b['lang']), S(b['t']), S(b['fr']), S(b['tip']))));
router.post('/oublier', run(b => oublier(asLang(b['lang']), Number(b['at']))));
router.post('/audio', run(b => carAudio(asLang(b['lang']))));
router.post('/more', run(b => moreUnit(asLang(b['lang']), S(b['topic']))));
export default router;
