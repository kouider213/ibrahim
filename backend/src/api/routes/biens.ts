import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { biensOverview, mesBiens } from '../../integrations/mes-biens.js';

// Page « MES BIENS » de l'app (04/12) : à qui est chaque voiture / bien, dépenses, documents, bilan. PRIVÉ : Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  next();
});
const fail = (res: import('express').Response, err: unknown) => res.status(400).json({ error: err instanceof Error ? err.message : String(err) });

router.get('/', async (req, res) => { try { res.json(await biensOverview(Number(req.query['year']) || undefined)); } catch (e) { fail(res, e); } });
// Même logique que l'outil mes_biens (une seule source de règles) : { action, asset, … } → message + vue à jour
router.get('/owners', async (_req, res) => { try { res.json({ owners: await (await import('../../integrations/mes-biens.js')).ownersNoted() }); } catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); } });
router.post('/action', async (req, res) => {
  try {
    const text = await mesBiens((req.body ?? {}) as Record<string, unknown>);
    if (text.startsWith('❌')) { res.status(400).json({ error: text.replace(/^❌\s*/, '') }); return; }
    res.json({ text, ...(await biensOverview()) });
  } catch (e) { fail(res, e); }
});
export default router;
