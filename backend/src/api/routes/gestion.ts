import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import * as G from '../../integrations/gestion-biens.js';

// Page « GESTION DE BIENS » de l'app (04/12) : grille propriétaires, simulateur, message prêt, propriétaires intéressés. Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (!['kouider', 'karim'].includes(req.mobileActor?.id ?? '')) { res.status(403).json({ error: 'Réservé à Kouider et son associé' }); return; }   // 18/12 : ouvert à l'associé
  next();
});
const fail = (res: import('express').Response, err: unknown) => res.status(400).json({ error: err instanceof Error ? err.message : String(err) });

router.get('/', async (_req, res) => { try { res.json({ grille: await G.grille(), prospects: await G.prospects() }); } catch (e) { fail(res, e); } });
router.put('/grille', async (req, res) => { try { res.json({ grille: await G.saveGrille((req.body ?? {}) as Partial<G.Grille>) }); } catch (e) { fail(res, e); } });
router.post('/grille/reset', async (_req, res) => { try { res.json({ grille: await G.saveGrille({ ...G.DEFAULT_GRILLE }) }); } catch (e) { fail(res, e); } });
router.post('/simuler', async (req, res) => {
  try { const s = await G.simuler((req.body ?? {}) as G.SimIn); res.json({ sim: s, text: G.simText(s) }); } catch (e) { fail(res, e); }
});
router.post('/message', async (req, res) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const sim = b['withSim'] ? await G.simuler(b as G.SimIn) : null;
    res.json({ text: await G.offreMessage({ lang: (b['lang'] as G.Lang) || 'fr', biens: Number(b['biens']) || 0, excuse: !!b['excuse'], sim }) });
  } catch (e) { fail(res, e); }
});
router.post('/prospects', async (req, res) => {
  try {
    const b = (req.body ?? {}) as { chat?: string; text?: string; status?: G.PStatus; biens?: number; note?: string; remove?: boolean };
    if (!b.chat) throw new Error('chat manquant');
    if (b.remove) await G.deleteProspect(b.chat);
    else if (b.text && !(await G.updateProspect(b.chat, { text: b.text.slice(0, 600) }))) await G.recordProspect(b.chat, b.text, 'manuel');
    if (!b.remove && (b.status || b.biens || b.note !== undefined)) await G.updateProspect(b.chat, { ...(b.status ? { status: b.status } : {}), ...(b.biens ? { biens: b.biens } : {}), ...(b.note !== undefined ? { note: b.note } : {}) });
    res.json({ prospects: await G.prospects() });
  } catch (e) { fail(res, e); }
});
export default router;
