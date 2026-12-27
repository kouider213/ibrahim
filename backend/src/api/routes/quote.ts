// PDF de devis (conciergerie multi-service). Génère un PDF pro, l'uploade (bucket public), renvoie l'URL.
import { Router } from 'express';
import PDFDocument from 'pdfkit';
import { supabase } from '../../integrations/supabase.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { getBrandInfo, type BrandInfo } from '../../integrations/brand-info.js';
import { fetchLogoBuffer } from './reservation-voucher.js';

export { buildQuotePDF };

const router = Router();

interface Line { label: string; amount: number; currency: string; }
// Helvetica (PDF) n'a pas les flèches ni les emojis : on les remplace
const pdfSafe = (t: string) => t.replace(/\s*(→|->|⇒)\s*/g, ' – ').replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').trim();
const sym = (c: string) => (c === 'EUR' ? 'EUR' : c === 'USD' ? 'USD' : 'DA');

/** opts : texte du bas et nom du total propres à un autre service (importation : la douane est une estimation, rien n'est « tout compris »). */
function buildQuotePDF(clientName: string, lines: Line[], ref: string, brand: BrandInfo, logo: Buffer | null, opts: { note?: string; total?: string; days?: number; sections?: Array<{ h: string; items: string[] }>; sign?: boolean } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 0, bottom: 50, left: 50, right: 50 } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Même charte que le bon de réservation
    const GOLD = '#b8902f', DARK = '#15151b', INK = '#1a1a1a', SUB = '#7a7a82', LINE = '#ececef', BOX = '#f7f7f9';
    const X = 50, W = 495, R = X + W;
    const money = (n: number, c: string) => `${Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} ${sym(c)}`;

    doc.rect(0, 0, doc.page.width, 6).fill(GOLD);
    const headY = 34;
    if (logo) { try { doc.image(logo, X, headY, { fit: [56, 56] }); } catch { /* ignore */ } }
    const tx = logo ? X + 70 : X;
    doc.font('Helvetica-Bold').fontSize(19).fillColor(INK).text('FIK CONCIERGERIE', tx, headY + 4);
    doc.font('Helvetica').fontSize(8.5).fillColor(SUB)
      .text('Conciergerie premium · Location · Vente · Immobilier · Packs séjour — Oran, Algérie', tx, headY + 28, { width: R - tx })
      .text(`WhatsApp ${brand.whatsapp}   ·   fikconciergerie.com`, tx, headY + 41, { width: R - tx });

    let y = 108;
    doc.font('Helvetica-Bold').fontSize(17).fillColor(INK).text('DEVIS', X, y);
    const issued = new Date();
    const until = new Date(issued.getTime() + (opts.days ?? 7) * 86_400_000);
    doc.font('Helvetica').fontSize(9.5).fillColor(SUB).text(`N° ${ref}`, X, y + 4, { width: W, align: 'right' });
    y += 28;
    doc.font('Helvetica').fontSize(9.5).fillColor(SUB)
      .text(`Émis le ${issued.toLocaleDateString('fr-FR')}`, X, y, { continued: true })
      .text(`Valable jusqu'au ${until.toLocaleDateString('fr-FR')}`, { align: 'right' });
    y += 20;
    doc.rect(X, y, W, 1.5).fill(GOLD);
    y += 16;

    // Client
    doc.roundedRect(X, y, W, 50, 8).fill(BOX);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(GOLD).text('CLIENT', X + 16, y + 10, { characterSpacing: 0.8 });
    doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(pdfSafe(clientName) || '—', X + 16, y + 26, { width: W - 32 });
    y += 64;

    // Tableau des prestations
    doc.rect(X, y, W, 26).fill(DARK);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff')
      .text('PRESTATION', X + 16, y + 9, { characterSpacing: 0.8 })
      .text('MONTANT', R - 136, y + 9, { width: 120, align: 'right', characterSpacing: 0.8 });
    y += 26;
    const byCur: Record<string, number> = {};
    lines.forEach((l, i) => {
      doc.font('Helvetica').fontSize(10.5);
      const h = Math.max(30, doc.heightOfString(pdfSafe(l.label), { width: W - 170 }) + 16);
      if (i % 2 === 1) doc.rect(X, y, W, h).fill(BOX);
      doc.font('Helvetica').fontSize(10.5).fillColor(INK).text(pdfSafe(l.label), X + 16, y + 9, { width: W - 170 });
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(money(l.amount, l.currency), R - 136, y + 9, { width: 120, align: 'right' });
      y += h;
      byCur[l.currency] = (byCur[l.currency] || 0) + l.amount;
    });
    doc.rect(X, y, W, 1).fill(LINE);
    y += 14;

    // Total(s)
    for (const [cur, v] of Object.entries(byCur)) {
      const bw = 230, bx = R - bw;
      doc.roundedRect(bx, y, bw, 40, 8).fill(DARK);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(GOLD).text(opts.total ?? 'TOTAL', bx + 16, y + 15, { characterSpacing: 0.8 });
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#ffffff').text(money(v, cur), bx + (opts.total ? 110 : 70), y + 12, { width: bw - (opts.total ? 126 : 86), align: 'right' });
      y += 50;
    }

    y += 10;
    doc.font('Helvetica').fontSize(9).fillColor('#555').text(
      opts.note ?? 'Devis valable 7 jours. Pour confirmer, répondez simplement sur WhatsApp : nous vous envoyons ensuite votre bon de réservation. '
      + 'Prix tout compris pour les prestations listées ci-dessus.',
      X, y, { width: W, lineGap: 2 });
    y = doc.y + 18;

    // Deux colonnes : ce que comprend le service, les étapes ; puis l'accord à signer. Seulement s'il reste la place.
    const floor = doc.page.height - 75, col = (W - 24) / 2, high = (x: { h: string; items: string[] }) => { doc.font('Helvetica').fontSize(9.5); return 22 + x.items.reduce((t, i) => t + doc.heightOfString(pdfSafe(i), { width: col - 14 }) + 6, 0); };
    if (opts.sections?.length) {
      const h = Math.max(...opts.sections.slice(0, 2).map(high));
      if (y + h < floor) {
        opts.sections.slice(0, 2).forEach((s, n) => {
          const cx = X + n * (col + 24); let cy = y;
          doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(pdfSafe(s.h), cx, cy, { width: col }); cy += 20;
          for (const i of s.items) { doc.circle(cx + 3, cy + 5, 2).fill(GOLD); doc.font('Helvetica').fontSize(9.5).fillColor('#444').text(pdfSafe(i), cx + 14, cy, { width: col - 14 }); cy = doc.y + 6; }
        });
        y += h + 16;
      }
    }
    if (opts.sign && y + 78 < floor) {
      doc.roundedRect(X, y, W, 74, 8).lineWidth(1).stroke('#d9d9de');
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text('Bon pour accord', X + 16, y + 12);
      doc.font('Helvetica').fontSize(9).fillColor(SUB).text('Date :', X + 16, y + 34).text('Signature du client :', X + W / 2, y + 12);
    }

    // pas de marge basse pour le pied de page, sinon pdfkit ouvre des pages blanches
    doc.page.margins.bottom = 0;
    const footY = doc.page.height - 60;
    doc.rect(X, footY, W, 1).fill(LINE);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(DARK)
      .text(brand.name, X, footY + 10, { continued: true })
      .font('Helvetica').fillColor(SUB)
      .text(`  —  ${brand.address}${brand.legal ? `  ·  ${brand.legal}` : ''}`);
    doc.font('Helvetica').fontSize(8.5).fillColor(SUB)
      .text(`WhatsApp ${brand.whatsapp}${brand.phone ? `   ·   Tél. Algérie ${brand.phone}` : ''}   ·   fikconciergerie.com   ·   Merci de votre confiance`, X, footY + 23);
    doc.end();
  });
}

router.post('/pdf', requireMobileAuth, async (req, res) => {
  const { client_name, lines } = (req.body ?? {}) as { client_name?: string; lines?: Line[] };
  const valid = (lines ?? []).filter(l => l && l.label && Number(l.amount) > 0).map(l => ({ label: String(l.label), amount: Number(l.amount), currency: l.currency || 'DZD' }));
  if (valid.length === 0) { res.status(400).json({ error: 'au moins une ligne requise' }); return; }
  try {
    const ref = await (await import('../../integrations/company.js')).nextQuoteNo().catch(() => 'DEV-' + Date.now().toString(36).toUpperCase().slice(-6));
    const buffer = await buildQuotePDF(client_name || 'Client', valid, ref, await getBrandInfo(), await fetchLogoBuffer());
    const path = `quotes/${ref}.pdf`;
    await supabase.storage.createBucket('client-documents', { public: false }).catch(() => {});
    const up = await supabase.storage.from('client-documents').upload(path, buffer, { contentType: 'application/pdf', upsert: true });
    if (up.error) throw new Error(up.error.message);
    const { data } = supabase.storage.from('client-documents').getPublicUrl(path);
    // Historique (best-effort, ne bloque pas si la table n'existe pas encore)
    const byCur: Record<string, number> = {};
    for (const l of valid) byCur[l.currency] = (byCur[l.currency] || 0) + l.amount;
    const mainCur = Object.keys(byCur)[0] || 'DZD';
    supabase.from('quotes').insert({ ref, client_name: client_name || null, total: byCur[mainCur] || 0, currency: mainCur, url: data.publicUrl, lines: valid }).then(() => {}, () => {});
    res.json({ url: data.publicUrl, ref });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

// GET /api/quote/list — historique des devis
router.get('/list', requireMobileAuth, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('quotes').select('id, ref, client_name, total, currency, url, created_at').order('created_at', { ascending: false }).limit(100);
    if (error) throw new Error(error.message);
    res.json({ quotes: data ?? [] });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

export default router;
