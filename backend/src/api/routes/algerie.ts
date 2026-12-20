import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { AlgError, algeriaAct, algeriaView } from '../../integrations/algeria-partners.js';

// Page MODE ALGÉRIE (20/12) : Kouider seul.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => { if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; } next(); });
const on = (f: (b: Record<string, unknown>) => Promise<unknown>) => async (req: import('express').Request, res: import('express').Response) => {
  try { res.json(await f((req.body ?? {}) as Record<string, unknown>)); } catch (e) {
    if (e instanceof AlgError) { res.status(400).json({ error: e.message }); return; }
    console.error('[algerie]', e instanceof Error ? e.message : e); res.status(500).json({ error: 'Ça n\'a pas marché. Réessaie dans un instant.' });
  }
};
router.get('/', on(() => algeriaView()));
router.post('/act', on(async b => ({ ...(await algeriaAct(b)), view: await algeriaView() })));
export default router;
