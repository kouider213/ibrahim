// Export Excel FIK Conciergerie (01/12 refait : Kouider « le dernier Excel n'est pas pro du tout »).
// Avant : SheetJS brut — dates ISO, statuts anglais (COMPLETED/PAID), aucune mise en forme, réservations REFUSÉES comptées,
// bénéfice théorique qui ignorait le bénéfice réel noté à la main.
// Maintenant : MÊMES chiffres que l'app, le bilan du mois et Dzaryx (getFinancialReport : prorata des jours, bénéfice réel,
// locations confirmées/en cours/terminées seulement) + 3 feuilles mises en forme : Synthèse, Locations, Par voiture.
import ExcelJS from 'exceljs';
import { getFinancialReport, type FinancialBooking } from './finance.js';
import { supabase } from './supabase.js';

const NAVY = 'FF14213D', GOLD = 'FFC9A227', LIGHT = 'FFF4F6FA', LINE = 'FFD9DEE7', GREEN = 'FF1B7F4B', RED = 'FFB3261E', GREY = 'FF6B7280';
const EUR = '#,##0.00 "€";[Red]-#,##0.00 "€"';
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const STATUT: Record<string, string> = { CONFIRMED: 'Confirmée', ACTIVE: 'En cours', COMPLETED: 'Terminée', PENDING: 'En attente', REJECTED: 'Refusée', ACCEPTED: 'Confirmée' };
const PAIEMENT: Record<string, string> = { PAID: 'Payé', PARTIAL: 'Acompte versé', PENDING: 'Non payé', UNPAID: 'Non payé', REFUNDED: 'Remboursé' };

const day = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };
const r2 = (x: number) => Math.round(x * 100) / 100;
/** Jours de la location qui tombent dans [from, to] (tranches de 24 h, retour exclu) — entier, pour l'affichage. */
const daysIn = (b: { start_date: string; end_date: string; nb_days: number }, from: string, to: string) => {
  const d = (x: string) => Date.parse(`${x.slice(0, 10)}T12:00:00Z`) / 86_400_000;
  const s = d(b.start_date), e = Math.max(d(b.end_date), s + 1);
  return Math.max(0, Math.round(Math.min(e, d(to) + 1) - Math.max(s, d(from))));
};
/** +33605818630 → +33 6 05 81 86 30 ; 0664225619 → 0664 22 56 19 */
function phone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (!d) return '';
  const cc = raw.trim().startsWith('+') || d.startsWith('00') ? ['213', '33', '32', '44', '34', '49'].find(c => d.replace(/^00/, '').startsWith(c)) : undefined;
  if (cc) { const rest = d.replace(/^00/, '').slice(cc.length); return `+${cc} ${rest.slice(0, rest.length % 2 ? 1 : (cc === '213' ? 3 : 1))} ${rest.slice(rest.length % 2 ? 1 : (cc === '213' ? 3 : 1)).replace(/(\d{2})(?=\d)/g, '$1 ')}`.replace(/\s+/g, ' ').trim(); }
  if (d.length === 10 && d.startsWith('0')) return `${d.slice(0, 4)} ${d.slice(4).replace(/(\d{2})(?=\d)/g, '$1 ')}`;
  return raw.trim();
}
const thin = { style: 'thin' as const, color: { argb: LINE } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

function title(ws: ExcelJS.Worksheet, text: string, sub: string, width: number): void {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = text; t.font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 34;
  ws.mergeCells(2, 1, 2, width);
  const s = ws.getCell(2, 1);
  s.value = sub; s.font = { size: 10, italic: true, color: { argb: GREY } }; s.alignment = { indent: 1 };
  ws.getRow(2).height = 18;
}

function header(row: ExcelJS.Row): void {
  row.height = 30;
  row.eachCell(c => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = { ...box, bottom: { style: 'medium', color: { argb: GOLD } } };
  });
}

export async function exportBookingsToExcel(year?: number, month?: number): Promise<Buffer> {
  const y = year ?? new Date().getFullYear();
  const periodLabel = month ? `${MOIS[month - 1]} ${y}` : `année ${y}`;
  const rep = await getFinancialReport(y, month);
  const prev = month ? await getFinancialReport(month === 1 ? y - 1 : y, month === 1 ? 12 : month - 1).catch(() => null) : null;
  const list = [...rep.bookings].sort((a, b) => a.start_date.localeCompare(b.start_date));

  // Téléphones (pas dans le rapport financier)
  const phones = new Map<string, string>();
  if (list.length) {
    const { data } = await supabase.from('bookings').select('id, client_phone').in('id', list.map(b => b.id));
    for (const r of (data ?? []) as Array<{ id: string; client_phone: string | null }>) phones.set(r.id, r.client_phone ?? '');
  }
  const { count: fleet } = await supabase.from('cars').select('id', { count: 'exact', head: true });

  const from = month ? `${y}-${String(month).padStart(2, '0')}-01` : `${y}-01-01`;
  const to = month ? `${y}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(y, month, 0)).getUTCDate()).padStart(2, '0')}` : `${y}-12-31`;
  const daysInPeriod = month ? new Date(Date.UTC(y, month, 0)).getUTCDate() : (new Date(Date.UTC(y, 1, 29)).getUTCDate() === 29 ? 366 : 365);
  const eur = list.filter(b => b.currency !== 'DZD');
  const rentedDays = eur.reduce((s, b) => s + daysIn(b, from, to), 0);
  const occupation = fleet ? rentedDays / (fleet * daysInPeriod) : 0;
  const avgDay = rentedDays ? rep.grossCA / rentedDays : 0;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Dzaryx — FIK Conciergerie'; wb.created = new Date();
  const generated = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', dateStyle: 'long', timeStyle: 'short' });

  // ── 1. Synthèse ─────────────────────────────────────────────
  const sy = wb.addWorksheet('Synthèse', { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1 } });
  sy.columns = [{ width: 48 }, { width: 20 }, { width: 20 }, { width: 16 }];
  title(sy, `FIK Conciergerie — Rapport de ${periodLabel}`, `Location de voitures à Oran · édité le ${generated} par Dzaryx`, 4);
  sy.addRow([]);
  const kh = sy.addRow(['Indicateur', periodLabel.replace(/^./, c => c.toUpperCase()), prev ? `Mois précédent` : '', prev ? 'Évolution' : '']);
  header(kh);
  const kpis: Array<[string, number, number | null, string]> = [
    ['Locations (confirmées, en cours ou terminées)', rep.totalBookings, prev?.totalBookings ?? null, '0'],
    ['Jours loués sur la période', rentedDays, prev ? prev.bookings.filter(b => b.currency !== 'DZD').reduce((s, b) => { const pm = month === 1 ? 12 : month! - 1, py = month === 1 ? y - 1 : y, mm = String(pm).padStart(2, '0'); return s + daysIn(b, `${py}-${mm}-01`, `${py}-${mm}-${new Date(Date.UTC(py, pm, 0)).getUTCDate()}`); }, 0) : null, '0'],
    ['Taux d\'occupation du parc', occupation, null, '0.0%'],
    ['Chiffre d\'affaires (payé par les clients)', rep.grossCA, prev?.grossCA ?? null, EUR],
    ['Part des propriétaires', rep.ownerTotal, prev?.ownerTotal ?? null, EUR],
    ['Mon bénéfice', rep.kouiderProfit, prev?.kouiderProfit ?? null, EUR],
    ['Prix moyen par jour', r2(avgDay), null, EUR],
    ['Déjà encaissé', rep.encaisse, prev?.encaisse ?? null, EUR],
    ['Reste à encaisser (clients)', rep.aEncaisser, null, EUR],
  ];
  if (rep.karimShare > 0) kpis.splice(6, 0, ['Part de l\'associé', rep.karimShare, prev?.karimShare ?? null, EUR]);
  kpis.forEach(([label, v, p, fmt], i) => {
    const row = sy.addRow([label, v, p ?? '', p != null && p !== 0 ? (v - p) / Math.abs(p) : '']);
    row.height = 22;
    row.getCell(2).numFmt = fmt; row.getCell(3).numFmt = fmt; row.getCell(4).numFmt = '+0%;[Red]-0%;0%';
    const strong = /bénéfice|Chiffre/.test(label);
    row.eachCell({ includeEmpty: true }, (c, n) => {
      c.border = box; c.alignment = { vertical: 'middle', horizontal: n === 1 ? 'left' : 'right', indent: n === 1 ? 1 : 0 };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 ? 'FFFFFFFF' : LIGHT } };
      c.font = { size: 11, bold: strong, color: { argb: n === 2 && /bénéfice/.test(label) ? GREEN : 'FF111827' } };
    });
  });
  sy.addRow([]);
  const notes = [
    'Comment lire ce rapport',
    '• Les totaux comptent la part de chaque location qui tombe dans la période (une location à cheval sur deux mois est partagée au prorata des jours). Ce sont les mêmes chiffres que l\'app Dzaryx.',
    '• Un jour = une tranche de 24 h ; le jour du retour ne compte pas.',
    '• « Mon bénéfice » = prix client − part du propriétaire, ou le bénéfice réel noté à la main quand il existe.',
    '• Les demandes refusées ou en attente ne sont pas comptées.',
  ];
  if (rep.missingOwnerPrice) notes.push(`• ⚠️ ${rep.missingOwnerPrice} location(s) sans prix propriétaire : leur bénéfice n'est pas compté.`);
  if (rep.dzd.bookings) notes.push(`• Locations en dinars (à part) : ${rep.dzd.bookings} · CA ${rep.dzd.ca.toLocaleString('fr-FR')} DA.`);
  notes.forEach((t, i) => {
    const row = sy.addRow([t]);
    sy.mergeCells(row.number, 1, row.number, 4);
    row.getCell(1).font = i === 0 ? { bold: true, size: 11, color: { argb: NAVY } } : { size: 9, color: { argb: GREY } };
    row.getCell(1).alignment = { wrapText: true, vertical: 'top', indent: 1 };
    row.height = i === 0 ? 20 : t.length > 95 ? 28 : 16;
  });

  // ── 2. Locations ────────────────────────────────────────────
  const lo = wb.addWorksheet('Locations', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const cols: Array<[string, number]> = [['N°', 5], ['Client', 22], ['Téléphone', 17], ['Véhicule', 18], ['Départ', 11], ['Retour', 11], ['Jours', 7],
    ['Prix / jour', 11], ['Total client', 13], ['Part proprio', 13], ['Mon bénéfice', 13], ['Payé', 12], ['Reste dû', 11], ['Statut', 12], ['Paiement', 14], ['Part dans la période', 11]];
  lo.columns = cols.map(([, w]) => ({ width: w }));
  title(lo, `Locations — ${periodLabel}`, `${list.length} location(s) · montants entiers par location ; la dernière colonne indique la part comptée dans la période`, cols.length);
  lo.addRow([]);
  header(lo.addRow(cols.map(([h]) => h)));
  const first = 5;
  list.forEach((b: FinancialBooking, i) => {
    const due = Math.max(0, (b.final_price ?? 0) - b.paid_amount);
    const row = lo.addRow([i + 1, b.client_name, phone(phones.get(b.id) ?? ''), b.car_name, day(b.start_date), day(b.end_date), b.nb_days,
      b.client_price_per_day ?? '', b.final_price ?? '', b.owner_total ?? '', b.kouider_profit ?? '', b.paid_amount, due,
      STATUT[b.status] ?? b.status, PAIEMENT[b.payment_status] ?? b.payment_status, b.share ?? 1]);
    row.height = 20;
    const cur = b.currency === 'DZD' ? '#,##0 "DA"' : EUR;
    [5, 6].forEach(n => { row.getCell(n).numFmt = 'dd/mm/yyyy'; });
    [8, 9, 10, 11, 12, 13].forEach(n => { row.getCell(n).numFmt = cur; });
    row.getCell(16).numFmt = '0%';
    row.eachCell({ includeEmpty: true }, (c, n) => {
      c.border = box;
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 ? 'FFFFFFFF' : LIGHT } };
      c.alignment = { vertical: 'middle', horizontal: [2, 3, 4].includes(n) ? 'left' : 'center', indent: [2, 3, 4].includes(n) ? 1 : 0 };
      if (n >= 8 && n <= 13) c.alignment = { vertical: 'middle', horizontal: 'right' };
      c.font = { size: 10 };
    });
    row.getCell(11).font = { size: 10, bold: true, color: { argb: GREEN } };
    if (due > 0) row.getCell(13).font = { size: 10, bold: true, color: { argb: RED } };
    row.getCell(15).font = { size: 10, color: { argb: b.payment_status === 'PAID' ? GREEN : RED } };
  });
  if (list.length) {
    const last = first + list.length - 1;
    const tot = lo.addRow(['', 'TOTAL (locations entières)', '', '', '', '', { formula: `SUM(G${first}:G${last})` }, '',
      { formula: `SUM(I${first}:I${last})` }, { formula: `SUM(J${first}:J${last})` }, { formula: `SUM(K${first}:K${last})` },
      { formula: `SUM(L${first}:L${last})` }, { formula: `SUM(M${first}:M${last})` }, '', '', '']);
    tot.height = 24;
    tot.eachCell({ includeEmpty: true }, (c, n) => {
      c.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      c.alignment = { vertical: 'middle', horizontal: n === 2 ? 'left' : 'right', indent: n === 2 ? 1 : 0 };
      if (n >= 9 && n <= 13) c.numFmt = EUR;
    });
    lo.autoFilter = { from: { row: 4, column: 1 }, to: { row: last, column: cols.length } };
  } else {
    const r = lo.addRow(['', 'Aucune location sur cette période.']);
    r.getCell(2).font = { italic: true, color: { argb: GREY } };
  }

  // ── 3. Par voiture ─────────────────────────────────────────
  const pv = wb.addWorksheet('Par voiture', { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  pv.columns = [{ width: 24 }, { width: 12 }, { width: 12 }, { width: 16 }, { width: 16 }, { width: 14 }];
  title(pv, `Par voiture — ${periodLabel}`, 'Part de chaque location comptée dans la période, triée par bénéfice', 6);
  pv.addRow([]);
  header(pv.addRow(['Véhicule', 'Locations', 'Jours loués', 'Chiffre d\'affaires', 'Mon bénéfice', 'Occupation']));
  const byCar = new Map<string, { n: number; d: number; ca: number; p: number }>();
  for (const b of eur) {
    const s = b.share ?? 1, k = byCar.get(b.car_name) ?? { n: 0, d: 0, ca: 0, p: 0 };
    k.n += 1; k.d += daysIn(b, from, to); k.ca += (b.final_price ?? 0) * s; k.p += (b.kouider_profit ?? 0) * s;
    byCar.set(b.car_name, k);
  }
  [...byCar].sort((a, b) => b[1].p - a[1].p).forEach(([car, k], i) => {
    const row = pv.addRow([car, k.n, r2(k.d), r2(k.ca), r2(k.p), k.d / daysInPeriod]);
    row.height = 20;
    row.getCell(3).numFmt = '0'; row.getCell(4).numFmt = EUR; row.getCell(5).numFmt = EUR; row.getCell(6).numFmt = '0%';
    row.eachCell({ includeEmpty: true }, (c, n) => {
      c.border = box; c.font = { size: 10, bold: n === 5, color: { argb: n === 5 ? GREEN : 'FF111827' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 ? 'FFFFFFFF' : LIGHT } };
      c.alignment = { vertical: 'middle', horizontal: n === 1 ? 'left' : 'right', indent: n === 1 ? 1 : 0 };
    });
  });
  if (!byCar.size) pv.addRow(['Aucune location sur cette période.']).getCell(1).font = { italic: true, color: { argb: GREY } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Fichier + légende Telegram (01/12 : avant, seulement un lien Cloudinary ou « généré (19 KB) »). */
export async function sendExcelToTelegram(year: number, month?: number): Promise<{ caption: string; filename: string; size: number }> {
  const buffer = await exportBookingsToExcel(year, month);
  const rep = await getFinancialReport(year, month);
  const label = month ? `${MOIS[month - 1]} ${year}` : `l'année ${year}`;
  const money = (x: number) => `${x.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
  const filename = month ? `FIK_Conciergerie_rapport_${year}-${String(month).padStart(2, '0')}.xlsx` : `FIK_Conciergerie_rapport_${year}.xlsx`;
  const caption = `📊 Rapport FIK — ${label}
` +
    `${rep.totalBookings} location${rep.totalBookings > 1 ? 's' : ''} · chiffre d'affaires ${money(rep.grossCA)} · ton bénéfice ${money(rep.kouiderProfit)}` +
    `${rep.aEncaisser > 0 ? ` · reste à encaisser ${money(rep.aEncaisser)}` : ' · tout est encaissé'}
` +
    `3 onglets : Synthèse, Locations, Par voiture.`;
  const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
  await queueTelegramFile(buffer.toString('base64'), filename, caption);
  return { caption, filename, size: buffer.length };
}
