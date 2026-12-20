import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { listPartners, upsertPartner, deletePartner, addOffer, updateOffer, deleteOffer, linkCars, OFFER_TYPES, PARTNER_STATUS, sellOffer, partnerDebts, markPartnerPaid } from '../../integrations/partners.js';

// Page « PARTENAIRES » de l'app (Kouider) : Houari, Karim… et tout ce qu'ils proposent (véhicules, immobilier, services, activités).
const router = Router();
// 29/11 (3) : Karim (associé) voit et ajoute des partenaires ; le réglage « partagé avec Karim » reste caché pour lui.
router.use(requireMobileAuth, (req, res, next) => {
  const a = req.mobileActor?.id;
  if (a !== 'kouider' && a !== 'karim') { res.status(403).json({ error: 'Réservé à Kouider et Karim' }); return; }
  next();
});
const isKarim = (req: import('express').Request) => req.mobileActor?.id === 'karim';
const hideShare = <T extends { share_karim?: boolean; show_karim?: boolean }>(p: T): T => { const { share_karim: _s, show_karim: _v, ...rest } = p; return rest as T; };
const fail = (res: import('express').Response, err: unknown, code = 500) =>
  res.status(code).json({ error: err instanceof Error ? err.message : String(err) });
const body = (req: import('express').Request) => (req.body ?? {}) as Record<string, unknown>;

// GET /api/partners — tous les partenaires avec leurs offres (véhicules du parc = prix/photos à jour)
router.get('/', async (_req, res) => {
  try { const l = await listPartners(); res.json({ partners: isKarim(_req) ? l.map(hideShare) : l, types: OFFER_TYPES, statuses: PARTNER_STATUS }); } catch (err) { fail(res, err); }
});
// POST /api/partners { name, role, phone, … } — nouveau partenaire
router.post('/', async (req, res) => {
  try { const p = await upsertPartner(body(req), undefined, undefined, req.mobileActor?.id); res.json({ partner: isKarim(req) ? hideShare(p) : p }); } catch (err) { fail(res, err, 400); }
});
// PATCH /api/partners/:id — modifier la fiche
router.patch('/:id', async (req, res) => {
  try { const p = await upsertPartner(body(req), req.params['id'], undefined, req.mobileActor?.id); res.json({ partner: isKarim(req) ? hideShare(p) : p }); } catch (err) { fail(res, err, 400); }
});
// DELETE /api/partners/:id — retirer (les voitures/biens liés restent sur le site)
router.delete('/:id', async (req, res) => {
  if (isKarim(req)) { res.status(403).json({ error: 'Retirer un partenaire, c\'est Kouider qui le fait.' }); return; }
  try { await deletePartner(req.params['id']!); res.json({ ok: true }); } catch (err) { fail(res, err); }
});
// POST /api/partners/:id/offers { type, title, owner_price, client_price, unit, photos: base64[], add_to_fleet?, publish_site? }
router.post('/:id/offers', async (req, res) => {
  try { res.json(await addOffer(req.params['id']!, body(req))); } catch (err) { fail(res, err, 400); }
});
// PATCH /api/partners/:id/offers/:oid { …champs, photos?: base64[], remove_photos?: url[] }
router.patch('/:id/offers/:oid', async (req, res) => {
  try { res.json({ offer: await updateOffer(req.params['id']!, req.params['oid']!, body(req)) }); } catch (err) { fail(res, err, 400); }
});
// DELETE /api/partners/:id/offers/:oid?remove_linked=1
router.delete('/:id/offers/:oid', async (req, res) => {
  try { const note = await deleteOffer(req.params['id']!, req.params['oid']!, req.query['remove_linked'] === '1'); res.json({ ok: true, ...(note ? { note } : {}) }); } catch (err) { fail(res, err); }
});
// 04/12 : vente notée sur une offre { qty, total?, date? } → part partenaire + bénéfice de Kouider (Mon argent)
router.post('/:id/offers/:oid/sell', async (req, res) => {
  if (isKarim(req)) { fail(res, new Error('Réservé à Kouider'), 403); return; }
  try { const r = await sellOffer(String(req.params['id']), String(req.params['oid']), body(req) as { qty?: unknown; total?: unknown; date?: unknown; label?: unknown }); res.json({ ...r, partners: await listPartners(), debts: await partnerDebts() }); } catch (err) { fail(res, err, 400); }
});
// 04/12 : ce que Kouider doit encore à chaque partenaire ; « payé » sur un partenaire (ou une vente)
router.get('/debts', async (req, res) => { if (isKarim(req)) { res.json({ debts: [] }); return; } try { res.json({ debts: await partnerDebts() }); } catch (err) { fail(res, err); } });
router.post('/:id/paid', async (req, res) => {
  if (isKarim(req)) { fail(res, new Error('Réservé à Kouider'), 403); return; }
  try { const n = await markPartnerPaid(String(req.params['id']), body(req)['sale'] ? String(body(req)['sale']) : undefined); res.json({ n, partners: await listPartners(), debts: await partnerDebts() }); } catch (err) { fail(res, err, 400); }
});
// POST /api/partners/:id/link-cars { car_ids: [] } — rattacher des voitures existantes du parc
router.post('/:id/link-cars', async (req, res) => {
  const ids = Array.isArray(body(req)['car_ids']) ? (body(req)['car_ids'] as unknown[]).map(String) : [];
  try { res.json({ linked: await linkCars(req.params['id']!, ids) }); } catch (err) { fail(res, err, 400); }
});

export default router;
