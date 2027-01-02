import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { accountNow, getCompany, setCompany, companySteps, companyObligations, checkCompany, legalLine, taxMention, invoiceList, yearRevenueDA, getContact, setContact, getPhones, setPhones, AE_CEILING_DA, STATUS_LABEL, type Company } from '../../integrations/company.js';

// 06/12 : page « MA SOCIÉTÉ » de l'app — fiche unique recopiée partout (site, devis, contrats, bons, factures). Kouider seulement.
const router = Router();
/** Coordonnées publiques (les mêmes que sur le site) : bons et images faits dans l'app. */
router.get('/contact', requireMobileAuth, async (_req, res) => { try { const c = await getContact(); res.json({ whatsapp: c.whatsapp, phone: c.phone, email: c.email, address: c.address }); } catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); } });
router.use(requireMobileAuth, (req, res, next) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  next();
});
const fail = (res: import('express').Response, err: unknown) => res.status(400).json({ error: err instanceof Error ? err.message : String(err) });

async function view(c?: Company) {
  const co = c ?? await getCompany();
  const ca = await yearRevenueDA().catch(() => 0);
  return {
    account: await accountNow().catch(() => ''), company: co, statusLabels: STATUS_LABEL, legal: legalLine(co), tax: taxMention(co), warnings: checkCompany(co),
    steps: companySteps(co), obligations: companyObligations(co), invoices: (await invoiceList()).slice(-30).reverse(),
    contact: await getContact(), phones: await getPhones(),
    ae: { ca, ceiling: AE_CEILING_DA, pct: Math.round((ca / AE_CEILING_DA) * 100) },
  };
}
router.get('/', async (_req, res) => { try { res.json(await view()); } catch (e) { fail(res, e); } });
router.put('/', async (req, res) => {
  try {
    const { contact, phones, ...b } = (req.body ?? {}) as Partial<Company> & { contact?: Record<string, unknown>; phones?: unknown[] };
    if (phones) await setPhones(() => phones);
    if (contact) await setContact(contact);   // d'abord : une valeur fausse arrête tout avant d'écrire
    const co = Object.keys(b).length ? (await setCompany(b)).company : undefined;
    res.json(await view(co));
  } catch (e) { fail(res, e); }
});
// 26/12 : changer de numéro WhatsApp depuis l'app (numéro affiché + compte relié au PC cloud)
router.get('/whatsapp', async (req, res) => { try { res.json(await (await import('../../integrations/wa-number.js')).waLink(req.query['live'] === '1')); } catch (e) { fail(res, e); } });
router.post('/whatsapp/link', async (req, res) => {
  try {
    const N = await import('../../integrations/wa-number.js'), r = await N.linkWa((req.body as { change?: boolean } | undefined)?.change === true);
    if (r.error) throw new Error(r.error);
    res.json({ ...await N.waLink(), code: r.code ?? '', needChange: !!r.needChange });
  } catch (e) { fail(res, e); }
});
// Facture (ou reçu sans NIF) d'une réservation → PDF dans le stockage + bookings.invoice_url
router.post('/invoice', async (req, res) => {
  try {
    const b = (req.body ?? {}) as { bookingId?: string; client?: string; payment?: string; clientNif?: string; clientAddress?: string; force?: boolean };
    const inv = await import('../../integrations/invoice.js');
    const id = b.bookingId || (b.client ? (await inv.findBookingFor(b.client))?.id : undefined);
    if (!id) { res.status(400).json({ error: 'Réservation introuvable' }); return; }
    const r = await inv.makeInvoice({ bookingId: id, payment: b.payment, clientNif: b.clientNif, clientAddress: b.clientAddress, force: b.force });
    res.json({ invoice: r.rec, existing: r.existing });
  } catch (e) { fail(res, e); }
});
export default router;
