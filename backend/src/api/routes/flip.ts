import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { FlipError, flipAct, flipAdd, flipAnalyse, flipCote, flipDeal, flipDeals, flipHide, flipPartage, flipPhoto, flipScan, flipScanning, flipShow, flipUnhide, flipView, setFlipCfg } from '../../integrations/flip.js';
import { orderDel, orderHide, orderStart, orderStatut, readWish } from '../../integrations/flip-order.js';
import { contractPdf, registerXlsx, saleAd } from '../../integrations/flip-docs.js';
import { capitalAct } from '../../integrations/flip-capital.js';
import { assocActive, assocName, inAssociateContext } from '../../auth/associate.js';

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
// Lecture à fond : 20 à 60 s. Pas fini en 20 s → l'app redemande, la même analyse continue
router.post('/analyse', on(async b => { const r = await Promise.race([flipAnalyse(b), new Promise<null>(x => setTimeout(() => x(null), 20_000))]); return r ? { offer: await flipShow(r) } : { pending: true }; }));
// Recherche pour un client : part en fond, la page redemande l'état
router.post('/client', on(async b => { const { order, done } = await orderStart(b); done.catch(e => console.error('[flip] client', e instanceof Error ? e.message : e)); return { id: order.id }; }));
// « A3 2017 toit ouvrant cuir max 12k » → formulaire rempli tout seul
router.post('/client/lire', on(async b => readWish(String(b['texte'] ?? '').slice(0, 300))));
router.post('/client/:id/statut', on((b, p) => orderStatut(p['id']!, String(b['offre'] ?? ''), b['s'] ?? '', b['why'])));
router.post('/client/:id/supprimer', on(async (_b, p) => { await orderDel(p['id']!); return { ok: true }; }));
router.post('/hide', on(async b => { if (b['order']) { await orderHide(String(b['order']), String(b['id'] ?? '')); return { ok: true }; } await flipHide(String(b['id'] ?? '')); return { ok: true }; }));
// Photos et textes à envoyer (client ou associé)
router.post('/partage', on(b => flipPartage(b)));
router.post('/photo', on(b => flipPhoto(b['u'])));
router.post('/unhide', on(() => flipUnhide()));
router.post('/cote', on(b => flipCote(b)));
// Documents : annonce prête, contrat PDF (rien n'est gardé), registre Excel
router.post('/registre', on(async () => registerXlsx(await flipDeals(), assocActive() ? assocName() : null)));
router.post('/deals/:id/annonce', on(async (_b, p) => saleAd(await flipDeal(p['id']!))));
router.post('/deals/:id/contrat', on(async (b, p) => contractPdf(await flipDeal(p['id']!), b)));
router.post('/cfg', on(async b => ({ cfg: await setFlipCfg(b) })));
// Son capital : Kouider seul (l'associé reçoit la même réponse que pour une adresse inconnue)
router.post('/capital', (req, res, next) => { if (req.mobileActor?.id !== 'kouider') { res.status(404).json({ error: 'Not found' }); return; } next(); }, on(b => capitalAct(b)));
router.post('/deals', on(b => flipAdd(b)));
// Bruit enregistré dans l'app : le résultat part aussi sur Telegram, il est devant le vendeur (l'associé le lit dans l'app)
router.post('/deals/:id/bruit', on(async (b, p) => {
  const d = await flipDeal(p['id']!), audio = String(b['audio'] ?? ''); if (audio.length < 2000) throw new FlipError('Je n\'ai pas reçu de son. Autorise le micro, puis recommence.');
  const r = await (await import('../../integrations/car-sound.js')).carSound({ audio, deal: d.id, quand: b['quand'] === 'demarrage' ? 'demarrage' : 'ralenti' });
  if (!inAssociateContext() && r.son) await (await import('../../notifications/tg-outbox.js')).queueTelegramMessage(r.text, undefined, 'kouider', undefined, true);
  return { text: r.text, ok: !!r.son };
}));
router.post('/deals/:id/:act', on((b, p) => flipAct(p['id']!, p['act']!, b)));
export default router;
