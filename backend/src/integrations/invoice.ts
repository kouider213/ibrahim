// 06/12/2026 : facture d'une réservation (ou REÇU tant qu'il n'y a pas de NIF / carte auto-entrepreneur).
// Numérotation continue par année (company.ts), une seule pièce par réservation (pas de trou ni de doublon),
// HT / TVA / TTC selon la fiche société, montant en lettres, mode de paiement, RIB. Archivée dans le stockage + bookings.invoice_url.
import PDFDocument from 'pdfkit';
import { supabase } from './supabase.js';
import { getBrandInfo } from './brand-info.js';
import { getCompany, isRegistered, nextInvoiceNo, recordInvoice, invoiceList, amountInWords, type InvoiceRec } from './company.js';

const fmtD = (d?: unknown) => d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '—';
const money = (n: number, cur: string) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')} ${/eur|€/i.test(cur) ? '€' : 'DA'}`;

export interface InvoiceInput { bookingId: string; payment?: string; clientNif?: string; clientAddress?: string; force?: boolean }

export async function makeInvoice(o: InvoiceInput): Promise<{ rec: InvoiceRec; buffer?: Buffer; existing: boolean }> {
  const prev = (await invoiceList()).filter(r => r.bookingId === o.bookingId).pop();
  if (prev && !o.force) return { rec: prev, existing: true };

  const { data: b, error } = await supabase.from('bookings').select('*, cars(name)').eq('id', o.bookingId).single();
  if (error || !b) throw new Error('Réservation introuvable.');
  const c = await getCompany();
  const brand = await getBrandInfo();
  const kind: 'facture' | 'recu' = isRegistered(c) ? 'facture' : 'recu';
  const cur = String(b.currency ?? 'EUR');
  const ttc = Number(b.final_price ?? b.total_price ?? 0);
  if (/cancel|annul|reject|refus/i.test(String(b.status ?? ''))) throw new Error('Réservation annulée : pas de reçu ni de facture.');
  if (!(ttc > 0)) throw new Error('Cette réservation n\'a pas de prix total : impossible de faire la pièce.');
  const days = Number(b.nb_days) || Math.max(1, Math.round((Date.parse(String(b.end_date)) - Date.parse(String(b.start_date))) / 86_400_000));
  const rate = kind === 'facture' && c.status !== 'auto_entrepreneur' ? (c.tva ?? 0) : 0;
  const ht = rate ? Math.round((ttc / (1 + rate / 100)) * 100) / 100 : ttc;
  const tva = Math.round((ttc - ht) * 100) / 100;
  const no = await nextInvoiceNo(kind);
  const today = new Date().toISOString().slice(0, 10);
  const car = (b.cars as { name?: string } | null)?.name ?? 'véhicule';
  const payment = o.payment?.trim() || (String(b.payment_notes ?? '').match(/esp[eè]ces|cash|virement|wise|revolut|carte|ch[eè]que/i)?.[0] ?? 'Espèces');

  const buffer = await renderInvoicePdf({ b, c, brand, kind, no, today, car, payment, cur, ttc, ht, tva, rate, days, clientNif: o.clientNif, clientAddress: o.clientAddress });

  const path = `invoices/${no}.pdf`;
  await supabase.storage.createBucket('client-documents', { public: false }).catch(() => {});
  const up = await supabase.storage.from('client-documents').upload(path, buffer, { contentType: 'application/pdf', upsert: true });
  let url: string | undefined;
  if (!up.error) {
    url = supabase.storage.from('client-documents').getPublicUrl(path).data.publicUrl;
    await supabase.from('bookings').update({ invoice_url: url }).eq('id', o.bookingId);
  }
  const rec: InvoiceRec = { no, bookingId: o.bookingId, date: today, client: String(b.client_name ?? ''), ttc, currency: cur, url, kind };
  await recordInvoice(rec);
  return { rec, buffer, existing: false };
}

/** Trouve une réservation par nom du client (la plus récente) ou par id. */
export async function findBookingFor(q: string): Promise<{ id: string; client_name: string; start_date: string } | null> {
  const s = q.trim();
  if (/^[0-9a-f-]{36}$/i.test(s)) { const { data } = await supabase.from('bookings').select('id,client_name,start_date').eq('id', s).maybeSingle(); return data; }
  const { data } = await supabase.from('bookings').select('id,client_name,start_date,status').ilike('client_name', `%${s}%`).order('start_date', { ascending: false }).limit(5);
  return (data ?? []).find(r => !/annul|cancel|refus/i.test(String(r.status ?? ''))) ?? data?.[0] ?? null;
}

export interface InvoiceDraw { b: Record<string, unknown>; c: import('./company.js').Company; brand: import('./brand-info.js').BrandInfo; kind: 'facture' | 'recu'; no: string; today: string; car: string; payment: string; cur: string; ttc: number; ht: number; tva: number; rate: number; days: number; clientNif?: string; clientAddress?: string }
/** Dessin seul (aucune écriture) — aussi utilisé pour l'aperçu. */
export function renderInvoicePdf(d: InvoiceDraw): Promise<Buffer> {
  const { b, c, brand, kind, no, today, car, payment, cur, ttc, ht, tva, rate, days } = d;
  const o = { clientNif: d.clientNif, clientAddress: d.clientAddress };
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 0, bottom: 0, left: 50, right: 50 } });
    const chunks: Buffer[] = [];
    doc.on('data', (x: Buffer) => chunks.push(x)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const GOLD = '#b8902f', INK = '#1a1a1a', SUB = '#6f6f78', LINE = '#e6e6ea', BOX = '#f7f7f9';
    const X = 50, W = 495, R = X + W;
    doc.rect(0, 0, doc.page.width, 6).fill(GOLD);
    // Vendeur
    doc.font('Helvetica-Bold').fontSize(17).fillColor(INK).text(brand.name, X, 34, { width: 300 });
    let vy = doc.y + 2;
    for (const l of [brand.address, brand.legal, `WhatsApp ${brand.whatsapp}${brand.phone ? ` · Tél. ${brand.phone}` : ''}`, c.emailPro || 'contact@fikconciergerie.com'].filter(Boolean)) {
      doc.font('Helvetica').fontSize(8.5).fillColor(SUB).text(l, X, vy, { width: 300 }); vy = doc.y + 1;
    }
    // Titre
    doc.font('Helvetica-Bold').fontSize(20).fillColor(INK).text(kind === 'facture' ? 'FACTURE' : 'REÇU', R - 200, 34, { width: 200, align: 'right' });
    doc.font('Helvetica').fontSize(9.5).fillColor(SUB).text(`N° ${no}`, R - 200, 60, { width: 200, align: 'right' })
      .text(`Date : ${fmtD(today)}`, R - 200, 74, { width: 200, align: 'right' });
    if (kind === 'recu') doc.font('Helvetica-Oblique').fontSize(8).fillColor(SUB).text('Reçu de paiement — ne vaut pas facture', R - 200, 88, { width: 200, align: 'right' });
    // Client
    let y = Math.max(vy, 110) + 14;
    doc.roundedRect(X, y, W, 62, 8).fill(BOX);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(GOLD).text('CLIENT', X + 14, y + 10, { characterSpacing: 0.8 });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(String(b.client_name ?? '—'), X + 14, y + 24, { width: W - 28 });
    doc.font('Helvetica').fontSize(9).fillColor(SUB).text([b.client_phone, o.clientAddress, o.clientNif ? `NIF ${o.clientNif}` : ''].filter(Boolean).join(' · ') || ' ', X + 14, y + 40, { width: W - 28 });
    y += 78;
    // Lignes
    const cols = [X + 10, X + 290, X + 350, X + 425];
    doc.rect(X, y, W, 24).fill(INK);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#fff')
      .text('Désignation', cols[0]!, y + 8).text('Qté', cols[1]!, y + 8, { width: 50, align: 'right' })
      .text(rate ? 'PU HT' : 'Prix unit.', cols[2]!, y + 8, { width: 70, align: 'right' }).text(rate ? 'Total HT' : 'Total', cols[3]!, y + 8, { width: 60, align: 'right' });
    y += 30;
    // forfait = 1 ligne (7 × prix/jour arrondi ne retombait pas au centime sur le total)
    const pu = ht;
    doc.font('Helvetica').fontSize(9.5).fillColor(INK)
      .text(`Location ${car} — ${days} jour${days > 1 ? 's' : ''}, du ${fmtD(b.start_date)} au ${fmtD(b.end_date)}`, cols[0]!, y, { width: 270 })
      .text('1', cols[1]!, y, { width: 50, align: 'right' }).text(money(pu, cur), cols[2]!, y, { width: 70, align: 'right' })
      .text(money(ht, cur), cols[3]!, y, { width: 60, align: 'right' });
    y = Math.max(doc.y, y + 14) + 10;
    doc.rect(X, y, W, 1).fill(LINE); y += 12;
    // Totaux
    const tot = (label: string, val: string, bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11.5 : 9.5).fillColor(INK)
        .text(label, R - 260, y, { width: 150, align: 'right' }).text(val, R - 100, y, { width: 100, align: 'right' });
      y += bold ? 20 : 16;
    };
    if (rate) { tot('Total HT', money(ht, cur)); tot(`TVA ${rate} %`, money(tva, cur)); }
    tot(rate ? 'Total TTC' : 'Total', money(ttc, cur), true);
    // règle FIK : voiture récupérée (début passé + confirmée/en cours/terminée) ou PAID = tout payé
    const picked = String(b.start_date ?? '').slice(0, 10) <= today && /^(confirmed|accepted|active|completed)$/i.test(String(b.status ?? ''));
    const paid = picked || /^paid$/i.test(String(b.payment_status ?? '')) ? ttc : Number(b.total_paid ?? b.amount_paid ?? b.paid_amount ?? 0);
    if (paid > 0 && paid < ttc) { tot('Déjà payé', money(paid, cur)); tot('Reste à payer', money(ttc - paid, cur)); }
    y += 8;
    doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(`Arrêté${kind === 'facture' ? 'e la présente facture' : ' le présent reçu'} à la somme de : `, X, y, { continued: true })
      .font('Helvetica-Bold').text(`${amountInWords(ttc, cur)}${rate ? ' TTC' : ''}.`, { width: W });
    y = doc.y + 10;
    doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(`Mode de paiement : ${payment}`, X, y); y = doc.y + 4;
    if (brand.tax) { doc.font('Helvetica').fontSize(9).fillColor(SUB).text(brand.tax, X, y); y = doc.y + 4; }
    if (brand.rib) { doc.font('Helvetica').fontSize(9).fillColor(SUB).text(`Paiement par virement : ${brand.rib}`, X, y); y = doc.y + 4; }
    // Signature / cachet
    doc.font('Helvetica').fontSize(9).fillColor(SUB).text('Cachet et signature', R - 160, y + 20, { width: 160, align: 'center' });
    doc.roundedRect(R - 160, y + 34, 160, 60, 6).lineWidth(0.8).stroke(LINE);
    // Pied
    const fy = doc.page.height - 46;
    doc.rect(X, fy, W, 1).fill(LINE);
    doc.font('Helvetica').fontSize(7.5).fillColor(SUB).text(`${brand.name} — ${brand.address}${brand.legal ? ` — ${brand.legal}` : ''} — fikconciergerie.com`, X, fy + 8, { width: W, align: 'center' });
    doc.end();
  });

}
