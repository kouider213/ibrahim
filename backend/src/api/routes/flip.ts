import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { FlipError, flipAct, flipAdd, flipHide, flipScan, flipScanning, flipView, setFlipCfg } from '../../integrations/flip.js';

// Page ACHAT-REVENTE (18/12) : Kouider + son associé (qui ne voit que les voitures partagées).
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (!['kouider', 'karim'].includes(req.mobileActor?.id ?? '')) { res.status(403).json({ error: 'Réservé à Kouider et son associé' }); return; }
  next();
});
type H = (b: Record<string, unknown>, p: Record<string, string>) => Promise<unknown>;
const on = (f: H) => async (req: import('express').Request, res: import('express').Response) => {
  try { res.json(await f((req.body ?? {}) as Record<string, unknown>, req.params as Record<string, string>)); } catch (e) {
    if (e instanceof FlipError) { res.status(400).json({ error: e.message }); return; }
    console.error('[flip]', e instanceof Error ? e.message : e); res.status(500).json({ error: 'Ça n\'a pas marché. Réessaie dans un instant.' });
  }
};
router.get('/', on(() => flipView()));
router.post('/scan', on(async () => { const already = flipScanning(); if (!already) void flipScan().catch(e => console.error('[flip] recherche', e)); return { scanning: true, already }; }));
router.post('/hide', on(async b => { await flipHide(String(b['id'] ?? '')); return { ok: true }; }));
router.post('/cfg', on(async b => ({ cfg: await setFlipCfg(b) })));
router.post('/deals', on(b => flipAdd(b)));
router.post('/deals/:id/:act', on((b, p) => flipAct(p['id']!, p['act']!, b)));
export default router;
