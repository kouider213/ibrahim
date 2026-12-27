import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import * as I from '../../integrations/importation.js';

// Page « IMPORTATION » de l'app (26/12) : coûts, paiements, bateau, papiers, marge. PRIVÉ : Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => { if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; } next(); });
type Fn = (id: string, b: Record<string, unknown>) => Promise<unknown>;
/** Fait le changement puis renvoie toute la page à jour. */
const act = (f: Fn): import('express').RequestHandler => async (req, res) => {
  try { await f(String(req.params['id'] ?? ''), (req.body ?? {}) as Record<string, unknown>); res.json(await I.importOverview()); }
  catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
};
router.get('/', act(async () => {}));
router.put('/rates', act((_i, b) => I.saveImportRates(b)));
router.post('/calc', async (req, res) => { try { const r = await I.getImportRates(); const b = (req.body ?? {}) as I.CalcIn; res.json(I.calc({ ...b, service: I.serviceOf(b.service, r) }, r, await I.euro(r))); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
// 27/12 : les deux outils de Dzaryx, en boutons
router.post('/check', async (req, res) => { try { res.json(await I.checkForApp((req.body ?? {}) as Record<string, unknown>)); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
router.post('/quote', async (req, res) => { try { const text = await I.importQuote((req.body ?? {}) as Record<string, unknown>); if (!text.startsWith('✅')) throw new Error(text.replace(/^\S+\s*/, '')); res.json({ text }); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
router.post('/', act((_i, b) => I.createOrder(b)));
router.put('/:id', act(async (id, b) => { const { pub, ...p } = b; if (Object.keys(p).length) await I.saveFields(id, p); if (pub) await I.savePublic(id, pub as Record<string, unknown>); }));
router.post('/:id/line', act(I.saveLine));
router.post('/:id/pay', act(I.savePay));
router.post('/:id/doc', act((id, b) => I.saveDoc(id, String(b['k'] ?? ''), b['on'] === true)));
router.delete('/:id', act(id => I.deleteOrder(id)));
router.get('/:id/message', async (req, res) => { try { const o = (await I.orders()).find(x => x.id === req.params['id']); if (!o) throw new Error('Dossier introuvable.'); res.json({ text: I.clientMessage(o, String(req.query['k'] ?? ''), await I.privOf(o.id)) }); } catch (e) { res.status(400).json({ error: (e as Error).message }); } });
export default router;
