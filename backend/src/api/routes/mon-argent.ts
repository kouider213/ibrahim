import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { monArgentOverview, monArgentAdd, monArgentUndo, monArgentBalances, monArgentAdvise, fikInsights, departDetail, setGoals, setPlanBusiness, monArgentSettings, setSnusStock, snusArrivage, monArgentExpense, monArgentTransfer, monArgentTake, monArgentSetDay, monArgentIncome, monArgentRecurrentDelete, monArgentIncomeDelete, monArgentIncomeEdit, monArgentMoveDay } from '../../integrations/mon-argent.js';

// Page « MON ARGENT » de l'app (27/11) : ventes hors FIK, soldes, meilleurs jours. PRIVÉ : compte Kouider seulement.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  next();
});
const fail = (res: import('express').Response, err: unknown) => res.status(400).json({ error: err instanceof Error ? err.message : String(err) });

router.get('/', async (_req, res) => { try { res.json(await monArgentOverview()); } catch (e) { fail(res, e); } });
router.post('/add', async (req, res) => {
  try { const b = req.body ?? {}; const message = await monArgentAdd(b); res.json({ message, overview: await monArgentOverview() }); } catch (e) { fail(res, e); }
});
router.post('/undo', async (req, res) => {
  try { const ok = await monArgentUndo(req.body?.key != null ? String(req.body.key) : Number(req.body?.at)); res.json({ ok, overview: await monArgentOverview() }); } catch (e) { fail(res, e); }
});
router.post('/balances', async (req, res) => {
  try { const b = req.body ?? {}; await monArgentBalances(b.compte != null ? Number(b.compte) : undefined, b.cash != null ? Number(b.cash) : undefined); res.json({ overview: await monArgentOverview() }); } catch (e) { fail(res, e); }
});
// Conseiller : idée de business / dépense → avis chiffré avec son capital et son départ
router.post('/advise', async (req, res) => { try { res.json({ answer: await monArgentAdvise(String(req.body?.question ?? '')) }); } catch (e) { fail(res, e); } });
// Plan par étapes (maison, voiture, départ…) + leviers + 20 options ; ses étapes à lui
router.get('/plan', async (req, res) => { try { res.json(await departDetail(req.query['force'] === '1')); } catch (e) { fail(res, e); } });
router.post('/goals', async (req, res) => { try { await setGoals(Array.isArray(req.body?.goals) ? req.body.goals : []); res.json(await departDetail()); } catch (e) { fail(res, e); } });
router.post('/plan-biz', async (req, res) => { try { await setPlanBusiness(req.body ?? {}); res.json(await departDetail(true)); } catch (e) { fail(res, e); } });
// 27/11 soir : objectifs, stock, arrivage, dépense, dépôt/retrait, PDF du mois
const act = (f: (b: Record<string, unknown>) => Promise<unknown>) => async (req: import('express').Request, res: import('express').Response) => {
  try { const message = await f((req.body ?? {}) as Record<string, unknown>); res.json({ message: typeof message === 'string' ? message : 'OK', overview: await monArgentOverview() }); } catch (e) { fail(res, e); }
};
// 12/12 : ligne notée le mauvais jour (vente d'hier saisie ce matin) → déplacée, cash inchangé
router.post('/move-day', act(b => monArgentMoveDay(String(b['key'] ?? ''), String(b['date'] ?? ''))));
router.post('/settings', act(b => monArgentSettings({ dayPieces: b['dayPieces'] as number | undefined, monthEur: b['monthEur'] as number | undefined })));
router.post('/stock', act(b => setSnusStock(Number(b['pieces']))));
router.post('/arrivage', act(b => snusArrivage(Number(b['pieces']), Number(b['cost']), b['cash'] !== false)));
router.post('/depense', act(b => monArgentExpense(String(b['cat']), Number(b['amount']), b['cash'] === true, b['label'] ? String(b['label']) : undefined)));
router.post('/transfert', act(b => monArgentTransfer(b['kind'] === 'retrait' ? 'retrait' : b['kind'] === 'entree' ? 'entree' : 'depot', Number(b['amount']), b['why'] ? String(b['why']) : undefined)));
// 06/12 : argent qui entre (salaire, heures sup, virement mensuel) → compte ou cash
router.post('/entree', act(b => monArgentIncome({ amount: Number(b['amount']), to: String(b['to'] ?? 'compte'), label: b['label'] ? String(b['label']) : '', monthly: b['monthly'] === true, day: Number(b['day']) || undefined })));
router.post('/entree/delete', act(b => monArgentIncomeDelete(Number(b['at']))));
router.post('/entree/edit', act(b => monArgentIncomeEdit(Number(b['at']), { amount: b['amount'] != null ? Number(b['amount']) : undefined, to: b['to'] ? String(b['to']) : undefined, label: b['label'] != null ? String(b['label']) : undefined })));
router.post('/recurrent/delete', act(b => monArgentRecurrentDelete(String(b['id']))));
// 27/11 soir : argent du jour — « j'ai pris 20 € dessus » et « corrige le montant du jour »
router.post('/prise', act(b => monArgentTake(Number(b['amount']), b['why'] ? String(b['why']) : undefined)));
router.post('/jour', act(b => monArgentSetDay(Number(b['amount']))));
router.post('/recap', act(async () => { const { localNow } = await import('../../integrations/morning-routine.js'); const t = localNow().date; await (await import('../../integrations/argent-recap.js')).sendRecap(`${t.slice(0, 7)}-01`, t, 'de ce mois'); return '📄 Récap du mois envoyé sur Telegram'; }));
// 27/11 : stock par produit (catalogue privé), comptage, factures fournisseur, ruptures
router.get('/stock', async (_req, res) => { try { res.json(await (await import('../../integrations/stock-produits.js')).stockOverview()); } catch (e) { fail(res, e); } });
const sp = (f: (m: typeof import('../../integrations/stock-produits.js'), b: Record<string, unknown>) => Promise<unknown>) => async (req: import('express').Request, res: import('express').Response) => {
  try { const m = await import('../../integrations/stock-produits.js'); await f(m, (req.body ?? {}) as Record<string, unknown>); res.json(await m.stockOverview()); } catch (e) { fail(res, e); }
};
router.post('/stock/count', sp((m, b) => m.setCount((b['counts'] ?? {}) as Record<string, number>)));
router.post('/stock/order', sp((m, b) => m.addCommande({ d: String(b['d']), lines: (Array.isArray(b['lines']) ? b['lines'] : []).map((l: Record<string, unknown>) => ({ pid: String(l['pid']), qty: Number(l['qty']), unit: Number(l['unit']) })), shipping: Number(b['shipping'] ?? 0), taxes: Number(b['taxes'] ?? 0), total: Number(b['total'] ?? 0), ...(b['recu'] === false ? { route: true } : {}) })));
// 09/12 : colis reçu, scan de facture (photo → lignes, sans rien enregistrer), facture validée (stock + argent)
router.post('/stock/receive', sp(async (m, b) => { const r = (b['recues'] && typeof b['recues'] === 'object') ? Object.fromEntries(Object.entries(b['recues'] as Record<string, unknown>).map(([k, v]) => [k, Number(v)])) : undefined; if (!(await m.receiveCommande(b['id'] ? String(b['id']) : undefined, r))) throw new Error('Aucune commande en route'); }));
router.post('/stock/scan', async (req, res) => { try { const b = (req.body ?? {}) as Record<string, unknown>; if (!b['image']) throw new Error('Photo manquante'); res.json(await (await import('../../integrations/stock-produits.js')).scanFacture(String(b['image']), String(b['mime'] ?? 'image/jpeg'))); } catch (e) { fail(res, e); } });
router.post('/stock/facture', async (req, res) => { try { const b = (req.body ?? {}) as Record<string, unknown>; const m = await import('../../integrations/stock-produits.js');
  const lignes = (Array.isArray(b['lignes']) ? b['lignes'] : []).map((l: Record<string, unknown>) => ({ produit: String(l['produit'] ?? ''), qty: Number(l['qty']), total: Number(l['total'] ?? 0), unit: Number(l['unit'] ?? 0) }));
  const message = await m.factureApp({ d: String(b['d'] ?? ''), lignes, shipping: Number(b['shipping'] ?? 0), taxes: Number(b['taxes'] ?? 0), total: Number(b['total'] ?? 0), recu: b['recu'] === true, pay: String(b['pay'] ?? 'non') });
  res.json({ message, overview: await m.stockOverview() }); } catch (e) { fail(res, e); } });
// 09/12 : précommandes clients (réservées, payées, livrées)
const pr = (f: (m: typeof import('../../integrations/stock-produits.js'), b: Record<string, unknown>) => Promise<string>) => async (req: import('express').Request, res: import('express').Response) => {
  try { const m = await import('../../integrations/stock-produits.js'); const message = await f(m, (req.body ?? {}) as Record<string, unknown>); if (message.startsWith('❌')) throw new Error(message.slice(2).trim()); res.json({ message, overview: await m.stockOverview() }); } catch (e) { fail(res, e); }
};
router.post('/stock/preco', pr((m, b) => m.precoAdd({ client: String(b['client'] ?? ''), pid: String(b['pid'] ?? ''), qty: Number(b['qty']), amount: Number(b['amount'] ?? 0), paye: b['paye'] === true ? true : Number(b['paye'] ?? 0) })));
router.post('/stock/credit', pr((m, b) => m.venteCredit({ client: String(b['client'] ?? ''), pid: String(b['pid'] ?? ''), qty: Number(b['qty']), amount: Number(b['amount'] ?? 0) || undefined })));
router.post('/stock/preco/pay', pr((m, b) => m.precoPay(String(b['client'] ?? ''), Number(b['amount'] ?? 0) || undefined)));
router.post('/stock/preco/deliver', pr((m, b) => m.precoDeliver(String(b['client'] ?? ''))));
router.post('/stock/preco/cancel', pr((m, b) => m.precoCancel(String(b['client'] ?? ''), b['rembourse'] === true)));
router.post('/stock/order/delete', sp((m, b) => m.deleteCommande(String(b['id']))));
router.post('/stock/product', sp(async (m, b) => { const c = await m.catalog(); const p = c.find(x => x.id === b['id']); if (!p) throw new Error('Produit inconnu'); if (b['rupture'] !== undefined) p.rupture = !!b['rupture']; if (b['remplace'] !== undefined) p.remplace = String(b['remplace']) || undefined; if (b['active'] !== undefined) p.active = !!b['active']; if (b['cost'] !== undefined) p.cost = Number(b['cost']); await m.saveCatalog(c); }));
// Analyse FIK (quand les clients écrivent, délai avant réservation, évolution par mois)
router.get('/fik-insights', async (_req, res) => { try { res.json(await fikInsights()); } catch (e) { fail(res, e); } });

// 27/11 MON ANALYSE (objectifs + 20 options « si tu fais ça ») et MES VOYAGES (plan + PDF + 30 options)
router.get('/analyse', async (_req, res) => { try { res.json(await (await import('../../integrations/analyse-vie.js')).analyseVie()); } catch (e) { fail(res, e); } });
router.get('/analyse/avis', async (req, res) => { try { res.json({ text: await (await import('../../integrations/analyse-vie.js')).analyseAvis(req.query['force'] === '1') }); } catch (e) { fail(res, e); } });
router.post('/analyse/engage', async (req, res) => { try { res.json({ engaged: await (await import('../../integrations/analyse-vie.js')).engage(String(req.body?.id ?? ''), req.body?.on !== false) }); } catch (e) { fail(res, e); } });
const vp = () => import('../../integrations/voyage-plan.js');
router.get('/voyages', async (_req, res) => { try { res.json({ voyages: await (await vp()).voyages() }); } catch (e) { fail(res, e); } });
router.post('/voyages', async (req, res) => {
  try { const b = (req.body ?? {}) as Record<string, unknown>; const r = String(b['request'] ?? '').trim(); if (r.length < 10) throw new Error('Décris ton voyage (où, comment, combien de temps)');
    res.json({ voyage: await (await vp()).startVoyage({ request: r, days: Number(b['days']) || undefined, last_cost: Number(b['last_cost']) || undefined, budget: Number(b['budget']) || undefined, start: b['start'] ? String(b['start']) : undefined }) }); }
  catch (e) { fail(res, e); }
});
router.post('/voyages/tick', async (req, res) => {
  try { const b = (req.body ?? {}) as Record<string, unknown>; const k = String(b['kind']); if (!['option', 'objectif', 'check'].includes(k)) throw new Error('kind ?');
    res.json({ voyage: await (await vp()).tickVoyage(String(b['id']), k as 'option', Number(b['i']), (['done', 'no', 'undo'].includes(String(b['value'])) ? b['value'] : 'done') as 'done') }); }
  catch (e) { fail(res, e); }
});
const vAct = (fn: (m: Awaited<ReturnType<typeof vp>>, b: Record<string, unknown>) => Promise<unknown>) => async (req: import('express').Request, res: import('express').Response) => {
  try { const m = await vp(); const r = await fn(m, (req.body ?? {}) as Record<string, unknown>); res.json(r && typeof r === 'object' && 'added' in (r as object) ? r : { voyage: r }); } catch (e) { fail(res, e); }
};
router.post('/voyages/modify', vAct((m, b) => m.modifyVoyage(String(b['id']), String(b['instruction'] ?? ''))));
router.post('/voyages/options', vAct((m, b) => m.moreOptions(String(b['id']))));
router.post('/voyages/spend', vAct((m, b) => m.voyageSpend(String(b['id']), Number(b['amount']), String(b['label'] ?? ''), b['remove'] ? String(b['remove']) : undefined)));
router.post('/voyages/start', vAct((m, b) => m.setVoyageStart(String(b['id']), String(b['start'] ?? ''))));
router.post('/voyages/tasks', vAct((m, b) => m.checklistToTasks(String(b['id']))));
router.post('/voyages/delete', async (req, res) => { try { await (await vp()).deleteVoyage(String(req.body?.id ?? '')); res.json({ ok: true }); } catch (e) { fail(res, e); } });
router.post('/voyages/pdf', async (req, res) => {
  try { const m = await vp(); const v = await m.getVoyage(String(req.body?.id ?? '')); if (!v || v.status !== 'ready') throw new Error('Plan pas prêt');
    const pdf = await m.voyagePdf(v);
    if (req.body?.telegram) { const { queueTelegramFile } = await import('../../actions/handlers/nexus-relay.js'); await queueTelegramFile(pdf.toString('base64'), `Voyage-${(v.dest || 'vacances').replace(/[^\w-]+/g, '_')}.pdf`, `🧳 ${v.title}`); res.json({ ok: true }); return; }
    res.json({ ok: true, name: `Voyage-${(v.dest || 'vacances').replace(/[^\w-]+/g, '_')}.pdf`, base64: pdf.toString('base64') }); }
  catch (e) { fail(res, e); }
});
export default router;
