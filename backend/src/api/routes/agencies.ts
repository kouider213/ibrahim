import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { AgencyError, agenciesView, agencyAdd, agencyCar, agencyClose, agencyDel, agencyEdit, agencyGoals, agencyAssign, agencyOpen, countryEdit, generalEdit } from '../../integrations/agencies.js';

// Page AGENCES (19/12) : les villes où FIK loue. Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => { if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; } next(); });
type H = (b: Record<string, unknown>, p: Record<string, string>) => Promise<unknown>;
// Chaque action renvoie la page à jour : l'app n'a pas à relire
const on = (f: H) => async (req: import('express').Request, res: import('express').Response) => {
  try { await f((req.body ?? {}) as Record<string, unknown>, req.params as Record<string, string>); res.json(await agenciesView()); } catch (e) {
    if (e instanceof AgencyError) { res.status(400).json({ error: e.message }); return; }
    console.error('[agences]', e instanceof Error ? e.message : e); res.status(500).json({ error: 'Ça n\'a pas marché. Réessaie dans un instant.' });
  }
};
router.get('/', on(async () => {}));
router.post('/', on(b => agencyAdd(b)));
router.post('/cars', on(b => agencyCar(String(b['car_id'] ?? ''), String(b['agency'] ?? ''), typeof b['hide'] === 'boolean' ? b['hide'] : undefined)));
router.put('/conditions', on(b => generalEdit(b)));
router.put('/country/:id', on((b, p) => countryEdit(p['id']!, b)));
router.post('/assign', on(b => agencyAssign(b)));   // partenaire, bien ou auto à vendre → une ville
router.put('/:id/goals', on((b, p) => agencyGoals(p['id']!, b)));
router.put('/:id', on((b, p) => agencyEdit(p['id']!, b)));
router.post('/:id/open', on((_b, p) => agencyOpen(p['id']!)));
router.post('/:id/close', on((_b, p) => agencyClose(p['id']!)));
router.delete('/:id', on((_b, p) => agencyDel(p['id']!)));
export default router;
