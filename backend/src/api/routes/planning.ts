import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';

// Page PLANNING de l'app (01/12) : voiture × jour sur la haute saison. Compte Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (!['kouider', 'karim'].includes(req.mobileActor?.id ?? '')) { res.status(403).json({ error: 'Réservé à Kouider et son associé' }); return; }   // 18/12 : ouvert à l'associé
  next();
});
const fail = (res: import('express').Response, err: unknown) => res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
const pl = () => import('../../integrations/planning.js');
const q = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

router.get('/', async (req, res) => { try { res.json(await (await pl()).buildPlanning(q(req.query['from']), q(req.query['to']))); } catch (e) { fail(res, e); } });
router.get('/libres', async (req, res) => {
  try {
    const s = q(req.query['from']), e = q(req.query['to']);
    if (!s || !e || e <= s) throw new Error('Dates invalides');
    res.json({ cars: (await (await pl()).freeCars(s, e)).map(x => ({ id: x.car.id, name: x.car.name, price: x.car.resale_price ?? null, margin: x.margin })) });
  } catch (e) { fail(res, e); }
});
router.get('/proprio', async (req, res) => { try { res.json({ text: await (await pl()).ownerText(typeof req.query['owner'] === 'string' ? req.query['owner'] : undefined) }); } catch (e) { fail(res, e); } });
router.post('/attente', async (req, res) => { try { res.json({ message: await (await pl()).planningTool({ ...(req.body ?? {}), action: 'attente_ajouter' }) }); } catch (e) { fail(res, e); } });
router.post('/attente/retirer', async (req, res) => { try { res.json({ message: await (await pl()).planningTool({ action: 'attente_retirer', id: String(req.body?.id ?? '') }) }); } catch (e) { fail(res, e); } });
router.post('/oubliees', async (_req, res) => { try { res.json({ message: await (await pl()).jobForgotten() }); } catch (e) { fail(res, e); } });
router.post('/telegram', async (_req, res) => { try { const m = await pl(); const { tg } = await import('../../integrations/ai-util.js'); await tg(await m.summaryText()); res.json({ ok: true }); } catch (e) { fail(res, e); } });

export default router;
