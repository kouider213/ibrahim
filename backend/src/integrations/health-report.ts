// 01/12 Kouider (« le rapport de santé je le trouve pas encore assez pro ») : vrai rapport mensuel.
// En-tête, chiffres clés en cartes (avec l'écart au mois d'avant), courbes jour par jour (pas, cœur au repos, sommeil),
// poids, sport ; les mesures absentes sont regroupées en une ligne au lieu d'une liste de « — ».
// Aucune donnée ici : tout vient d'app_kv au moment de l'envoi (le dépôt est public).

export interface HealthDay { date: string; steps?: number; rhr?: number; hrv?: number; sleep_h?: number; active_kcal?: number }
export interface HealthReportData {
  month: string;                                   // YYYY-MM
  days: HealthDay[];                               // jours du mois
  prev: HealthDay[];                               // mois d'avant (pour les écarts)
  readiness: Array<{ date: string; score: number }>;
  prevReadiness: Array<{ date: string; score: number }>;
  weights: Array<{ date: string; kg: number }>;
  sessions: string[];                              // dates des séances (sport noté + montre), uniques
  prevSessions: number;
  watch: { count: number; min: number; kcal: number; z2: number; hrMax: number };
}

const NAVY = '#0B2545', BLUE = '#1D5FBF', SOFT = '#EEF3FA', INK = '#1F2933', MUTED = '#6B7785', LINE = '#D5DDE8';
const GOOD = '#1E7F4F', BAD = '#B23A3A';

/** 18362 → « 18 362 » avec une espace normale (l'espace fine de toLocaleString s'affichait « 18 /362 » dans le PDF). */
export const fmtN = (n: number, dec = 0) => {
  const [i, d] = n.toFixed(dec).split('.');
  return `${i!.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${d ? `,${d}` : ''}`;
};
const avg = (v: number[]) => v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
const vals = (d: HealthDay[], k: keyof HealthDay, min = 0.01) => d.map(x => Number(x[k] ?? 0)).filter(x => x >= min);
const hm = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export async function renderHealthReport(r: HealthReportData): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Rapport santé ${r.month}`, Author: 'Dzaryx' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>(res => doc.on('end', () => res(Buffer.concat(chunks))));
  const W = 595.28, M = 42, CW = W - 2 * M;
  const [y0, m0] = r.month.split('-').map(Number) as [number, number];
  const nDays = new Date(Date.UTC(y0, m0, 0)).getUTCDate();
  const monthName = new Date(Date.UTC(y0, m0 - 1, 15)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Brussels' });

  // ── En-tête ──
  doc.rect(0, 0, W, 96).fill(NAVY);
  doc.font('Helvetica-Bold').fontSize(22).fillColor('#FFFFFF').text('Rapport santé mensuel', M, 28);
  doc.font('Helvetica').fontSize(12).fillColor('#BFD0EA').text(monthName.charAt(0).toUpperCase() + monthName.slice(1), M, 58);
  doc.fontSize(9).fillColor('#BFD0EA').text(`Kouider · du 1er au ${nDays} · édité le ${today}`, M, 58, { width: CW, align: 'right' });
  let y = 116;

  // ── Cartes ──
  const steps = vals(r.days, 'steps', 1), pSteps = vals(r.prev, 'steps', 1);
  const sleep = vals(r.days, 'sleep_h', 2), pSleep = vals(r.prev, 'sleep_h', 2);
  const rhr = vals(r.days, 'rhr', 30), pRhr = vals(r.prev, 'rhr', 30);
  const hrv = vals(r.days, 'hrv', 1), pHrv = vals(r.prev, 'hrv', 1);
  const rd = r.readiness.map(x => x.score), pRd = r.prevReadiness.map(x => x.score);
  type Card = { label: string; value: string; sub: string; delta?: { d: number; unit: string; goodUp: boolean; dec?: number } };
  const dl = (a: number[], b: number[]) => a.length && b.length ? avg(a) - avg(b) : NaN;
  const cards: Card[] = [
    { label: 'PAS PAR JOUR', value: steps.length ? fmtN(avg(steps)) : '—', sub: steps.length ? `max ${fmtN(Math.max(...steps))} · ${steps.filter(s => s >= 8000).length} jours à 8 000 et plus` : 'non mesuré', delta: { d: dl(steps, pSteps), unit: '', goodUp: true } },
    { label: 'SOMMEIL MOYEN', value: sleep.length ? hm(avg(sleep)) : '—', sub: sleep.length ? `${sleep.length} nuits mesurées · ${sleep.filter(s => s >= 7).length} de 7 h et plus` : 'non mesuré', delta: { d: dl(sleep, pSleep) * 60, unit: ' min', goodUp: true } },
    { label: 'CŒUR AU REPOS', value: rhr.length ? `${Math.round(avg(rhr))} bpm` : '—', sub: rhr.length ? `min ${Math.min(...rhr)} · max ${Math.max(...rhr)}` : 'non mesuré', delta: { d: dl(rhr, pRhr), unit: ' bpm', goodUp: false } },
    { label: 'VARIABILITÉ (VFC)', value: hrv.length ? `${Math.round(avg(hrv))} ms` : '—', sub: hrv.length ? `min ${Math.round(Math.min(...hrv))} · max ${Math.round(Math.max(...hrv))}` : 'non mesuré', delta: { d: dl(hrv, pHrv), unit: ' ms', goodUp: true } },
    { label: 'RÉCUPÉRATION', value: rd.length ? `${Math.round(avg(rd))}/100` : '—', sub: rd.length ? `${rd.filter(s => s >= 67).length} j bons · ${rd.filter(s => s < 34).length} j bas` : 'non calculée', delta: { d: dl(rd, pRd), unit: ' pts', goodUp: true } },
    { label: 'SÉANCES DE SPORT', value: String(r.sessions.length), sub: r.watch.count ? `${r.watch.count} suivies par la montre · ${fmtN(r.watch.min)} min` : `soit ${fmtN(r.sessions.length / (nDays / 7), 1)} par semaine`, delta: { d: r.prevSessions ? r.sessions.length - r.prevSessions : NaN, unit: '', goodUp: true } },
  ];
  const cw = (CW - 2 * 10) / 3, ch = 74;
  cards.forEach((c, i) => {
    const x = M + (i % 3) * (cw + 10), yy = y + Math.floor(i / 3) * (ch + 10);
    doc.roundedRect(x, yy, cw, ch, 6).fill(SOFT);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(MUTED).text(c.label, x + 12, yy + 10, { width: cw - 24, characterSpacing: 0.6 });
    doc.font('Helvetica-Bold').fontSize(19).fillColor(NAVY).text(c.value, x + 12, yy + 24, { width: cw - 24 });
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(c.sub, x + 12, yy + 52, { width: cw - 24 });
    if (c.delta && Number.isFinite(c.delta.d) && Math.abs(c.delta.d) >= 0.5) {
      const up = c.delta.d > 0, good = up === c.delta.goodUp;
      doc.font('Helvetica-Bold').fontSize(8).fillColor(good ? GOOD : BAD)
        .text(`${up ? '+' : '-'}${fmtN(Math.abs(c.delta.d))}${c.delta.unit}`, x + 12, yy + 31, { width: cw - 24, align: 'right' });
      doc.font('Helvetica').fontSize(6.5).fillColor(MUTED).text('vs mois préc.', x + 12, yy + 41, { width: cw - 24, align: 'right' });
    }
  });
  y += 2 * (ch + 10) + 8;

  // ── Courbes ──
  const byDay = new Map(r.days.map(d => [Number(d.date.slice(8, 10)), d]));
  const chart = (title: string, note: string, get: (d: HealthDay) => number | undefined, kind: 'bar' | 'line', color: string, guide?: { v: number; label: string }, fmt = (v: number) => fmtN(v)) => {
    const H = 80, top = y + 18, left = M + 34, w = CW - 34;
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(title, M, y);
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`${note}${guide ? `${note ? '  ·  ' : ''}pointillé vert = ${guide.label}` : ''}`, M, y + 1.5, { width: CW, align: 'right' });
    const pts: Array<[number, number]> = [];
    for (let d = 1; d <= nDays; d++) { const v = byDay.get(d) ? get(byDay.get(d)!) : undefined; if (v != null && v > 0) pts.push([d, v]); }
    if (!pts.length) { doc.fontSize(9).fillColor(MUTED).text('Pas de mesure ce mois-ci.', left, top + 30); y = top + H + 26; return; }
    let lo = kind === 'bar' ? 0 : Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]), guide?.v ?? 0);
    if (kind === 'line') { const pad = Math.max(2, (hi - lo) * 0.2); lo = Math.floor((lo - pad) / 10) * 10; hi = Math.ceil((hi + pad) / 10) * 10; }
    else { const raw = hi / 2, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw)!; hi = step * 2; }
    if (hi === lo) hi = lo + 1;
    const X = (d: number) => left + (d - 0.5) * (w / nDays), Y = (v: number) => top + H - ((v - lo) / (hi - lo)) * H;
    for (const t of [lo, (lo + hi) / 2, hi]) {
      doc.moveTo(left, Y(t)).lineTo(left + w, Y(t)).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(fmt(t), M - 4, Y(t) - 3.5, { width: 34, align: 'right' });
    }
    if (kind === 'bar') {
      const bw = (w / nDays) * 0.66;
      for (const [d, v] of pts) doc.rect(X(d) - bw / 2, Y(v), bw, top + H - Y(v)).fill(color);
    } else {
      doc.moveTo(X(pts[0]![0]), Y(pts[0]![1]));
      for (const [d, v] of pts.slice(1)) doc.lineTo(X(d), Y(v));
      doc.lineWidth(1.6).strokeColor(color).stroke();
      for (const [d, v] of pts) doc.circle(X(d), Y(v), 1.8).fill(color);
    }
    if (guide) {
      doc.moveTo(left, Y(guide.v)).lineTo(left + w, Y(guide.v)).lineWidth(0.8).dash(3, { space: 3 }).strokeColor(GOOD).stroke().undash();
    }
    for (const d of [1, 5, 10, 15, 20, 25, nDays]) doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(String(d), X(d) - 8, top + H + 4, { width: 16, align: 'center' });
    y = top + H + 24;
  };
  chart('Pas par jour', steps.length ? `moyenne ${fmtN(avg(steps))}` : '', d => d.steps, 'bar', BLUE, { v: 8000, label: 'repère 8 000 pas' });
  chart('Sommeil (heures par nuit)', sleep.length ? `moyenne ${hm(avg(sleep))}` : '', d => (d.sleep_h ?? 0) > 2 ? d.sleep_h : undefined, 'bar', '#5B4FB5', { v: 7, label: 'repère 7 h' }, v => `${fmtN(v)} h`);
  chart('Cœur au repos (bpm)', rhr.length ? 'plus bas = mieux récupéré' : '', d => (d.rhr ?? 0) > 30 ? d.rhr : undefined, 'line', BAD);

  // ── Poids + sport ──
  const rows: Array<[string, string]> = [];
  if (r.weights.length) {
    const a = r.weights[0]!, b = r.weights[r.weights.length - 1]!;
    rows.push(['Poids', r.weights.length >= 2 ? `${fmtN(a.kg, 1)} kg au début, ${fmtN(b.kg, 1)} kg à la fin (${b.kg - a.kg <= 0 ? '-' : '+'}${fmtN(Math.abs(b.kg - a.kg), 1)} kg, ${r.weights.length} pesées)` : `${fmtN(a.kg, 1)} kg (1 pesée)`]);
  }
  rows.push(['Jours avec données de la montre', `${r.days.length} sur ${nDays}`]);
  if (r.watch.count) {
    rows.push(['Entraînements suivis par la montre', `${r.watch.count} · ${fmtN(r.watch.min)} min · ${fmtN(r.watch.kcal)} kcal`]);
    if (r.watch.z2) rows.push(['Minutes en zone 2 (endurance)', fmtN(r.watch.z2)]);
    if (r.watch.hrMax) rows.push(['Cœur max en séance', `${r.watch.hrMax} bpm`]);
  }
  const kcal = vals(r.days, 'active_kcal', 1);
  if (kcal.length) rows.push(['Calories actives (moyenne par jour)', `${fmtN(avg(kcal))} kcal`]);
  if (y + 34 + rows.length * 18 > 796) { doc.addPage(); y = M; }
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text('Détails', M, y); y += 18;
  rows.forEach(([k, v], i) => {
    if (i % 2 === 0) doc.rect(M, y - 4, CW, 18).fill(SOFT);
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(k, M + 8, y, { width: CW / 2 });
    doc.font('Helvetica-Bold').fontSize(9).fillColor(NAVY).text(v, M + CW / 2, y, { width: CW / 2 - 8, align: 'right' });
    y += 18;
  });
  const missing = [!r.weights.length && 'poids', !r.watch.count && 'entraînements montre', !sleep.length && 'sommeil'].filter(Boolean) as string[];
  if (missing.length) { y += 4; doc.font('Helvetica-Oblique').fontSize(8).fillColor(MUTED).text(`Pas de mesure ce mois-ci : ${missing.join(', ')}.`, M, y, { width: CW }); y += 14; }

  // ── Pied de page ──
  doc.moveTo(M, 800).lineTo(W - M, 800).lineWidth(0.5).strokeColor(LINE).stroke();
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text('Sources : Apple Watch / app Santé (iPhone) et séances notées dans Dzaryx. Document informatif, ne remplace pas un avis médical.', M, 806, { width: CW, align: 'center' });
  doc.end();
  return done;
}
