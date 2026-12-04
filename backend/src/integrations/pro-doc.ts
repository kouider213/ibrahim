import { existsSync } from 'fs';
import { join } from 'path';
import axios from 'axios';
import { createAnthropic, CLAUDE_MAIN } from './anthropic-compat.js';
import { token, notConnected, googleFileRef, sendGooglePdfToTelegram } from './google-docs.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { kvGet, kvSet } from './app-store.js';
import { chartPngUrl, cleanChart, type ChartSpec } from './chart-image.js';

// Dossier de présentation soigné dans Google Docs (create_presentation_doc) :
//   page de garde avec le logo FIK → résumé + sommaire (numéros de page réels) → une partie par page.
// Claude rédige (JSON), puis on monte le document via l'API Docs. Prend 1 à 2 min : le travail tourne
// en arrière-plan et le lien est envoyé sur Telegram + dans l'app (un appel téléphonique n'attend que 90 s).

export const LOGO_URL = process.env['BRAND_LOGO_URL']
  ?? 'https://febrrgqpyqqrewcohomx.supabase.co/storage/v1/object/public/client-documents/branding/fik-logo.jpg';

export type Block =
  | { type: 'p'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'numbers'; items: string[] }
  | { type: 'chart'; chart: ChartSpec }
  | { type: 'kpis'; items: Array<{ label: string; value: string }> };
export interface Section { title: string; blocks: Block[] }
export interface DocSpec { title: string; subtitle?: string; summary: string[]; sections: Section[] }

// ── Mise en page ─────────────────────────────────────────────────────────────
const GOLD  = { red: 0.62, green: 0.48, blue: 0.13 };
const INK   = { red: 0.13, green: 0.13, blue: 0.13 };
const GREY  = { red: 0.45, green: 0.45, blue: 0.45 };
const SERIF = 'Playfair Display';
const SANS  = 'Lato';

type Align = 'START' | 'CENTER' | 'JUSTIFIED';
interface ParaStyle { named: string; align?: Align; before?: number; after?: number; lineSpacing?: number }
interface TextStyle { font: string; size: number; color: typeof INK; bold?: boolean; italic?: boolean }

const STYLE: Record<string, { para: ParaStyle; text: TextStyle }> = {
  title:    { para: { named: 'TITLE', align: 'CENTER', before: 18, after: 6 },  text: { font: SERIF, size: 30, color: GOLD, bold: true } },
  subtitle: { para: { named: 'SUBTITLE', align: 'CENTER', after: 4 },          text: { font: SANS, size: 14, color: INK } },
  cover:    { para: { named: 'NORMAL_TEXT', align: 'CENTER', after: 2 },       text: { font: SANS, size: 11, color: GREY } },
  h1:       { para: { named: 'HEADING_1', before: 0, after: 14 },               text: { font: SERIF, size: 22, color: GOLD, bold: true } },
  h2:       { para: { named: 'HEADING_2', before: 14, after: 6 },               text: { font: SERIF, size: 14, color: INK, bold: true } },
  p:        { para: { named: 'NORMAL_TEXT', align: 'JUSTIFIED', after: 8, lineSpacing: 125 }, text: { font: SANS, size: 11, color: INK } },
  li:       { para: { named: 'NORMAL_TEXT', after: 4, lineSpacing: 120 },       text: { font: SANS, size: 11, color: INK } },
  toc:      { para: { named: 'NORMAL_TEXT', after: 6 },                          text: { font: SANS, size: 12, color: INK } },
  blank:    { para: { named: 'NORMAL_TEXT' },                                    text: { font: SANS, size: 11, color: INK } },
};

const pageToken = (i: number) => `⟦P${i}⟧`;

/** « **gras** » → texte nu + plages en gras. */
function parseBold(raw: string): { text: string; bold: Array<[number, number]> } {
  const bold: Array<[number, number]> = [];
  let text = '';
  const parts = raw.split('**');
  parts.forEach((part, i) => {
    if (i % 2 === 1 && i < parts.length - 1) bold.push([text.length, text.length + part.length]);
    text += part;
  });
  return { text: text.replace(/\n+/g, ' ').trim(), bold };
}

class Builder {
  reqs: unknown[] = [];
  bullets: unknown[] = [];
  cursor = 1;
  tocLines: Array<{ start: number; end: number; section: number }> = [];

  private styleRange(start: number, end: number, s: { para: ParaStyle; text: TextStyle }, bold: Array<[number, number]> = []) {
    const p = s.para;
    this.reqs.push({ updateParagraphStyle: {
      range: { startIndex: start, endIndex: end },
      paragraphStyle: {
        namedStyleType: p.named, alignment: p.align ?? 'START',
        spaceAbove: { magnitude: p.before ?? 0, unit: 'PT' }, spaceBelow: { magnitude: p.after ?? 0, unit: 'PT' },
        lineSpacing: p.lineSpacing ?? 115,
      },
      fields: 'namedStyleType,alignment,spaceAbove,spaceBelow,lineSpacing',
    } });
    const t = s.text;
    if (end - 1 > start) {
      this.reqs.push({ updateTextStyle: {
        range: { startIndex: start, endIndex: end - 1 },
        textStyle: { weightedFontFamily: { fontFamily: t.font }, fontSize: { magnitude: t.size, unit: 'PT' },
          foregroundColor: { color: { rgbColor: t.color } }, bold: !!t.bold, italic: !!t.italic },
        fields: 'weightedFontFamily,fontSize,foregroundColor,bold,italic',
      } });
    }
    for (const [a, b] of bold) {
      if (b > a) this.reqs.push({ updateTextStyle: { range: { startIndex: start + a, endIndex: start + b }, textStyle: { bold: true }, fields: 'bold' } });
    }
  }

  para(raw: string, kind: keyof typeof STYLE): { start: number; end: number } {
    const { text, bold } = parseBold(raw);
    const start = this.cursor;
    this.reqs.push({ insertText: { location: { index: start }, text: text + '\n' } });
    this.cursor += text.length + 1;
    this.styleRange(start, this.cursor, STYLE[kind]!, bold);
    return { start, end: this.cursor };
  }

  list(items: string[], numbered: boolean) {
    if (!items.length) return;
    const start = this.cursor;
    for (const it of items) this.para(it.replace(/^\s*([-•*]|\d+[.)])\s+/, ''), 'li');
    this.bullets.push({ createParagraphBullets: {
      range: { startIndex: start, endIndex: this.cursor - 1 },
      bulletPreset: numbered ? 'NUMBERED_DECIMAL_ALPHA_ROMAN' : 'BULLET_DISC_CIRCLE_SQUARE',
    } });
  }

  /** Graphique en image (PNG) + légende ; sans image → les chiffres en liste. */
  chart(c: ChartSpec, url: string | null) {
    if (!url) {
      this.para(c.title, 'h2');
      this.list(c.data.map(d => `${d.label} : ${d.value.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')}${c.unit ? ` ${c.unit}` : ''}`), false);
      return;
    }
    const start = this.cursor;
    this.reqs.push({ insertInlineImage: { location: { index: start }, uri: url,
      objectSize: { width: { magnitude: 450, unit: 'PT' }, height: { magnitude: 262.5, unit: 'PT' } } } });
    this.reqs.push({ insertText: { location: { index: start + 1 }, text: '\n' } });
    this.cursor += 2;
    this.reqs.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: this.cursor },
      paragraphStyle: { namedStyleType: 'NORMAL_TEXT', alignment: 'CENTER', spaceAbove: { magnitude: 10, unit: 'PT' }, spaceBelow: { magnitude: 10, unit: 'PT' } },
      fields: 'namedStyleType,alignment,spaceAbove,spaceBelow' } });
  }

  pageBreak() {
    this.reqs.push({ insertPageBreak: { location: { index: this.cursor } } });
    this.cursor += 2;
    this.styleRange(this.cursor - 2, this.cursor, STYLE['blank']!);
  }

  image(uri: string, widthPt: number, heightPt: number) {
    const start = this.cursor;
    this.reqs.push({ insertInlineImage: { location: { index: start }, uri,
      objectSize: { width: { magnitude: widthPt, unit: 'PT' }, height: { magnitude: heightPt, unit: 'PT' } } } });
    this.reqs.push({ insertText: { location: { index: start + 1 }, text: '\n' } });
    this.cursor += 2;
    this.reqs.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: this.cursor },
      paragraphStyle: { namedStyleType: 'NORMAL_TEXT', alignment: 'CENTER', spaceAbove: { magnitude: 24, unit: 'PT' } },
      fields: 'namedStyleType,alignment,spaceAbove' } });
  }
}

function build(spec: DocSpec, withLogo: boolean, chartUrls: Map<ChartSpec, string | null>): Builder {
  const b = new Builder();
  const date = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long', year: 'numeric' });

  // 1. Page de garde
  if (withLogo) b.image(LOGO_URL, 225, 300);
  b.para(spec.title, 'title');
  if (spec.subtitle) b.para(spec.subtitle, 'subtitle');
  b.para('FIK Conciergerie — Oran', 'cover');
  b.para(date, 'cover');
  b.pageBreak();

  // 2. Résumé + sommaire
  b.para('Résumé', 'h1');
  for (const s of spec.summary) b.para(s, 'p');
  b.para('Sommaire', 'h2');
  spec.sections.forEach((s, i) => {
    const r = b.para(`${i + 1}.  ${s.title}  —  page ${pageToken(i + 1)}`, 'toc');
    b.tocLines.push({ ...r, section: i });
  });

  // 3. Une partie par page
  spec.sections.forEach((s, i) => {
    b.pageBreak();
    b.para(`${i + 1}. ${s.title}`, 'h1');
    for (const bl of s.blocks) {
      if (bl.type === 'p') b.para(bl.text, 'p');
      else if (bl.type === 'h2') b.para(bl.text, 'h2');
      else if (bl.type === 'bullets') b.list(bl.items, false);
      else if (bl.type === 'numbers') b.list(bl.items, true);
      else if (bl.type === 'chart') b.chart(bl.chart, chartUrls.get(bl.chart) ?? null);
      else if (bl.type === 'kpis') b.list(bl.items.map(k => `${k.value} — ${k.label}`), false);
    }
  });
  return b;
}

// ── Numéros de page : export PDF puis recherche des titres de partie ─────────
const compact = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

async function pdfPages(buf: ArrayBuffer): Promise<string[]> {
  // pdfjs-dist est un module ES : import() natif (sinon tsc le transforme en require)
  const pdfjs = await (new Function('s', 'return import(s)'))('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    pages.push(compact(tc.items.map((it: { str?: string }) => it.str ?? '').join('')));
  }
  return pages;
}

async function sectionPages(docId: string, headers: Record<string, string>, spec: DocSpec): Promise<number[] | null> {
  try {
    // Lien d'export de Docs (marche sans l'API Drive, non activée dans le projet Google)
    const { data } = await axios.get(`https://docs.google.com/document/d/${docId}/export`,
      { headers, params: { format: 'pdf' }, responseType: 'arraybuffer', timeout: 60_000 });
    const pages = await pdfPages(data as ArrayBuffer);
    // Le sommaire contient aussi les titres : on cherche après sa dernière page
    let from = pages.reduce((last, txt, i) => (txt.includes('p1') && txt.includes('sommaire') ? i : last), 1) + 1;
    const out: number[] = [];
    spec.sections.forEach((s, i) => {
      const needle = compact(`${i + 1}. ${s.title}`).slice(0, 40);
      let found = -1;
      for (let p = from; p < pages.length; p++) if (pages[p]!.includes(needle)) { found = p; break; }
      out.push(found >= 0 ? found + 1 : 0);
      if (found >= 0) from = found;
    });
    return out.every(n => n > 0) ? out : null;
  } catch (err) {
    console.warn('[pro-doc] numéros de page:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function renderProDoc(spec: DocSpec, withLogo = true, withImages = true): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const t = await token();
  if (!t) return { ok: false, error: notConnected() };
  const headers = { Authorization: `Bearer ${t}` };
  const api = (id: string, requests: unknown[]) =>
    axios.post(`https://docs.googleapis.com/v1/documents/${id}:batchUpdate`, { requests }, { headers, timeout: 60_000 });

  try {
    const { data: created } = await axios.post('https://docs.googleapis.com/v1/documents', { title: spec.title }, { headers, timeout: 15_000 });
    const id = (created as { documentId: string }).documentId;
    // Graphiques → PNG publics (Google les télécharge pendant le montage)
    const charts = spec.sections.flatMap(s => s.blocks.flatMap(bl => (bl.type === 'chart' ? [bl.chart] : [])));
    const urls = withImages ? await Promise.all(charts.map(chartPngUrl)) : charts.map(() => null);
    const chartUrls = new Map(charts.map((c, i) => [c, urls[i] ?? null] as const));
    const b = build(spec, withLogo, chartUrls);
    try { await api(id, [...b.reqs, ...b.bullets]); }
    catch (err) {
      // Logo ou graphique injoignable par Google → on refait sans images plutôt que d'échouer
      if (!withLogo && !withImages) throw err;
      console.warn('[pro-doc] rendu avec images refusé, nouvel essai sans images:', axios.isAxiosError(err) ? JSON.stringify(err.response?.data ?? '').slice(0, 200) : String(err));
      await axios.delete(`https://www.googleapis.com/drive/v3/files/${id}`, { headers }).catch(() => {});
      return renderProDoc(spec, false, false);
    }

    // Pied de page (pas sur la page de garde) + sommaire cliquable vers chaque partie
    const { data: foot } = await api(id, [
      { updateDocumentStyle: { documentStyle: { useFirstPageHeaderFooter: true }, fields: 'useFirstPageHeaderFooter' } },
      { createFooter: { type: 'DEFAULT' } },
    ]);
    const footerId = (foot as { replies: Array<{ createFooter?: { footerId: string } }> }).replies[1]?.createFooter?.footerId;
    const { data: doc } = await axios.get(`https://docs.googleapis.com/v1/documents/${id}`, { headers, timeout: 30_000 });
    const headingIds = new Map<string, string>();
    for (const el of (doc as { body: { content: Array<{ paragraph?: { paragraphStyle?: { headingId?: string; namedStyleType?: string }; elements?: Array<{ textRun?: { content?: string } }> } }> } }).body.content) {
      const ps = el.paragraph?.paragraphStyle;
      if (ps?.namedStyleType === 'HEADING_1' && ps.headingId) {
        headingIds.set((el.paragraph!.elements ?? []).map(e => e.textRun?.content ?? '').join('').trim(), ps.headingId);
      }
    }
    const second: unknown[] = [];
    if (footerId) {
      const text = `FIK Conciergerie  ·  ${spec.title}`;
      second.push({ insertText: { location: { segmentId: footerId, index: 0 }, text } });
      second.push({ updateTextStyle: { range: { segmentId: footerId, startIndex: 0, endIndex: text.length },
        textStyle: { weightedFontFamily: { fontFamily: SANS }, fontSize: { magnitude: 9, unit: 'PT' }, foregroundColor: { color: { rgbColor: GREY } } },
        fields: 'weightedFontFamily,fontSize,foregroundColor' } });
      second.push({ updateParagraphStyle: { range: { segmentId: footerId, startIndex: 0, endIndex: text.length },
        paragraphStyle: { alignment: 'CENTER' }, fields: 'alignment' } });
    }
    for (const line of b.tocLines) {
      const hid = headingIds.get(`${line.section + 1}. ${spec.sections[line.section]!.title}`.replace(/\*\*/g, '').trim());
      if (hid) second.push({ updateTextStyle: { range: { startIndex: line.start, endIndex: line.end - 1 },
        textStyle: { link: { headingId: hid }, foregroundColor: { color: { rgbColor: INK } }, underline: false },
        fields: 'link,foregroundColor,underline' } });
    }
    if (second.length) await api(id, second);

    // Numéros de page réels (sinon on retire la mention de page)
    const pages = await sectionPages(id, headers, spec);
    await api(id, spec.sections.map((_, i) => ({ replaceAllText: {
      containsText: { text: `  —  page ${pageToken(i + 1)}`, matchCase: true },
      replaceText: pages ? `  —  page ${pages[i]}` : '',
    } })));

    return { ok: true, url: `https://docs.google.com/document/d/${id}/edit` };
  } catch (err) {
    const msg = axios.isAxiosError(err) ? JSON.stringify(err.response?.data ?? err.message).slice(0, 400) : String(err);
    return { ok: false, error: `❌ Création du dossier échouée : ${msg}` };
  }
}

// 04/12 (Escouade « devenir riche ») : Google refusait de créer le Doc (403, compte Google pro plein) → Kouider recevait
// « ❌ Création du dossier échouée ». Secours : le même dossier en PDF fait ici (pdfkit), envoyé sur Telegram.
const strip = (t: string) => t.replace(/\*\*/g, '').replace(/≈\s?/g, '~');   // ≈ absent de la police de titre
// 04/12 bis : « rends le dossier plus propre, plus pro » → mise en page soignée (couverture sombre + logo or, sommaire
// avec pages réelles, chiffres clés en cartes, parties qui s'enchaînent sans pages à moitié vides, listes alignées).
const ASSETS = [join(process.cwd(), 'assets'), join(process.cwd(), 'backend/assets')].find(d => existsSync(d)) ?? 'assets';
const FONT_DIR = join(ASSETS, 'fonts'), LOGO_PNG = join(ASSETS, 'logo.png');
export async function renderLocalPdf(spec: DocSpec): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const M = 62, TOP = 78, BOTTOM = 70;
  const doc = new PDFDocument({ size: 'A4', margins: { top: TOP, bottom: BOTTOM, left: M, right: M }, bufferPages: true,
    info: { Title: strip(spec.title), Author: 'FIK Conciergerie' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>(r => doc.on('end', () => r()));
  const F = { R: 'Helvetica', B: 'Helvetica-Bold', I: 'Helvetica-Oblique', S: 'Times-Bold' };
  try {
    for (const [k, f] of [['R', 'NotoSans-Regular'], ['B', 'NotoSans-Bold'], ['I', 'NotoSans-Italic'], ['S', 'NotoSerif-Bold']] as const) {
      const file = join(FONT_DIR, `${f}.ttf`);
      if (existsSync(file)) { doc.registerFont(k, file); F[k] = k; }
    }
  } catch { /* polices absentes : Helvetica */ }
  const C = { ink: '#16150f', body: '#2e2c27', muted: '#77736a', gold: '#b08a2e', goldSoft: '#f7f2e6', line: '#e7e1d4', night: '#14120d', cream: '#d9d1bf' };
  const PW = doc.page.width, PH = doc.page.height, W = PW - 2 * M, maxY = () => PH - BOTTOM;
  const date = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
  const title = strip(spec.title);

  const ensure = (h: number) => { if (doc.y + h > maxY()) doc.addPage(); };
  /** Texte avec **gras** : segments enchaînés (continued). */
  const rich = (text: string, x: number, width: number, size: number, color: string, gap = 8) => {
    const parts = text.split('**').map((t, i) => ({ t, b: i % 2 === 1 })).filter(p => p.t);
    if (!parts.length) return;
    doc.fillColor(color).fontSize(size);
    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      doc.font(p.b ? F.B : F.R);
      if (i === 0) doc.text(p.t, x, doc.y, { width, lineGap: 3.2, continued: !last, paragraphGap: last ? gap : 0 });
      else doc.text(p.t, { continued: !last, paragraphGap: last ? gap : 0 });
    });
  };
  const hOf = (text: string, width: number, size: number) => doc.font(F.R).fontSize(size).heightOfString(strip(text), { width, lineGap: 3.2 });

  // ── Couverture ──
  doc.rect(0, 0, PW, PH).fill(C.night);
  doc.rect(0, 0, PW, 6).fill(C.gold);
  doc.font(F.B).fontSize(8.5).fillColor(C.gold).text('FIK CONCIERGERIE', M, 46, { characterSpacing: 2.4, lineBreak: false });
  doc.font(F.R).fontSize(8.5).fillColor(C.cream).text('DOSSIER', M, 46, { width: W, align: 'right', characterSpacing: 2.4, lineBreak: false });
  if (existsSync(LOGO_PNG)) doc.image(LOGO_PNG, (PW - 96) / 2, 150, { fit: [96, 170], align: 'center' });
  doc.font(F.S).fontSize(30).fillColor('#ffffff');
  const tY = 372;
  doc.text(title, M + 20, tY, { width: W - 40, align: 'center', lineGap: 2 });
  let y = doc.y + 18;
  doc.rect(PW / 2 - 22, y, 44, 2).fill(C.gold);
  if (spec.subtitle) doc.font(F.R).fontSize(12).fillColor(C.cream).text(strip(spec.subtitle), M + 40, y + 22, { width: W - 80, align: 'center', lineGap: 3 });
  doc.font(F.R).fontSize(9.5).fillColor(C.cream).text(`Oran  ·  ${date}`, M, PH - 92, { width: W, align: 'center', characterSpacing: 0.6, lineBreak: false });
  doc.rect(0, PH - 6, PW, 6).fill(C.gold);

  // ── En bref + sommaire ──
  doc.addPage();
  const label = (t: string) => { doc.font(F.B).fontSize(8.5).fillColor(C.gold).text(t.toUpperCase(), M, doc.y, { characterSpacing: 2, width: W }); doc.moveDown(0.7); };
  if (spec.summary.length) {
    label('En bref');
    const pad = 16, inner = W - 2 * pad - 4;
    const h = spec.summary.reduce((s, p) => s + hOf(p, inner, 11) + 8, 0) + 2 * pad - 8;
    const y0 = doc.y;
    doc.rect(M, y0, W, h).fill(C.goldSoft); doc.rect(M, y0, 3, h).fill(C.gold);
    doc.y = y0 + pad;
    for (const p of spec.summary) rich(p, M + pad + 4, inner, 11, C.body);
    doc.y = y0 + h + 34;
  }
  label('Sommaire');
  const tocY = doc.y, starts: number[] = [];

  // ── Parties ──
  let first = true;
  for (const [i, sec] of spec.sections.entries()) {
    if (first || doc.y > PH * 0.6) doc.addPage(); else doc.y += 30;
    first = false;
    starts.push(doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1);
    doc.font(F.S).fontSize(12).fillColor(C.gold).text(String(i + 1).padStart(2, '0'), M, doc.y, { width: W });
    doc.moveDown(0.15);
    doc.font(F.S).fontSize(20).fillColor(C.ink).text(strip(sec.title), M, doc.y, { width: W, lineGap: 1 });
    doc.rect(M, doc.y + 8, 36, 2).fill(C.gold);
    doc.y += 24;
    for (const bl of sec.blocks) {
      if (bl.type === 'p') { ensure(Math.min(60, hOf(bl.text, W, 10.5))); rich(bl.text, M, W, 10.5, C.body, 9); }
      else if (bl.type === 'h2') {
        ensure(70); doc.y += 6;
        doc.font(F.B).fontSize(12).fillColor(C.ink).text(strip(bl.text), M, doc.y, { width: W }); doc.y += 6;
      } else if (bl.type === 'bullets' || bl.type === 'numbers') {
        bl.items.forEach((it, k) => {
          const ind = bl.type === 'numbers' ? 26 : 16, h = hOf(it, W - ind, 10.5);
          ensure(Math.min(h, 40));
          const y0 = doc.y;
          if (bl.type === 'numbers') {
            doc.circle(M + 8, y0 + 7.5, 8).fill(C.gold);
            doc.font(F.B).fontSize(8).fillColor('#ffffff').text(String(k + 1), M, y0 + 3.2, { width: 16, align: 'center', lineBreak: false });
          } else doc.rect(M + 2, y0 + 6, 4.5, 4.5).fill(C.gold);
          doc.y = y0;
          rich(it, M + ind, W - ind, 10.5, C.body, 6);
        });
        doc.y += 6;
      } else if (bl.type === 'kpis') {
        const n = bl.items.length, gap = 10, cw = (W - gap * (n - 1)) / n;
        const lh = Math.max(...bl.items.map(k => doc.font(F.R).fontSize(9).heightOfString(strip(k.label), { width: cw - 24 })));
        const ch = 58 + lh;
        ensure(ch + 10); doc.y += 4;
        const y0 = doc.y;
        bl.items.forEach((k, j) => {
          const x = M + j * (cw + gap);
          doc.rect(x, y0, cw, ch).fill(C.goldSoft); doc.rect(x, y0, cw, 2.5).fill(C.gold);
          doc.font(F.B).fontSize(n > 3 ? 16 : 18).fillColor(C.ink).text(strip(k.value), x + 12, y0 + 16, { width: cw - 24, lineBreak: false, ellipsis: true });
          doc.font(F.R).fontSize(9).fillColor(C.muted).text(strip(k.label), x + 12, y0 + 46, { width: cw - 24 });
        });
        doc.x = M; doc.y = y0 + ch + 18;
      } else if (bl.type === 'chart') {
        // Dessiné ici, en vectoriel (avant : image Cloudinary, absente sans clé → graphiques perdus).
        const c = bl.chart, data = c.data.slice(0, 10), unit = c.unit ? ` ${c.unit}` : '';
        const fmt = (v: number) => `${Math.round(v * 10) / 10}`.replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + unit;
        const isLine = c.type === 'line' && data.length >= 2;
        const h = isLine ? 190 : 40 + data.length * 26;
        ensure(h + 30); doc.y += 4;
        const y0 = doc.y;
        doc.rect(M, y0, W, h + 14).fill('#fbf9f4');
        doc.font(F.B).fontSize(10).fillColor(C.ink).text(strip(c.title), M + 16, y0 + 14, { width: W - 32, lineBreak: false, ellipsis: true });
        const total = data.reduce((t, d) => t + d.value, 0) || 1;
        if (!isLine) {
          const lw = 130, bx = M + 16 + lw, bw = W - 32 - lw - 70, max = Math.max(...data.map(d => d.value), 1);
          data.forEach((d, j) => {
            const ry = y0 + 42 + j * 26;
            doc.font(F.R).fontSize(9).fillColor(C.body).text(strip(d.label), M + 16, ry + 3, { width: lw - 10, lineBreak: false, ellipsis: true });
            doc.rect(bx, ry + 1, bw, 14).fill('#efe9dc');
            doc.rect(bx, ry + 1, Math.max(2, bw * (c.type === 'pie' ? d.value / total : d.value / max)), 14).fill(d.value === max && c.type !== 'pie' ? C.gold : '#d4b874');
            const val = c.type === 'pie' ? `${Math.round(d.value / total * 100)} %` : fmt(d.value);
            doc.font(F.B).fontSize(9).fillColor(C.ink).text(val, bx + bw + 8, ry + 3, { width: 62, lineBreak: false });
          });
        } else {
          const px = M + 40, pw = W - 70, py = y0 + 46, ph = h - 70;
          const vals = data.map(d => d.value), lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
          const X = (j: number) => px + (pw * j) / (data.length - 1), Y = (v: number) => py + ph - ((v - lo) / (hi - lo || 1)) * ph;
          doc.moveTo(px, py + ph).lineTo(px + pw, py + ph).lineWidth(0.6).strokeColor(C.line).stroke();
          data.forEach((d, j) => { if (j) doc.moveTo(X(j - 1), Y(data[j - 1]!.value)).lineTo(X(j), Y(d.value)).lineWidth(2).strokeColor(C.gold).stroke(); });
          data.forEach((d, j) => {
            doc.circle(X(j), Y(d.value), 3).fill(C.gold);
            if (data.length <= 8 || j % 2 === 0 || j === data.length - 1) {
              doc.font(F.B).fontSize(7.5).fillColor(C.ink).text(fmt(d.value), X(j) - 30, Y(d.value) - 13, { width: 60, align: 'center', lineBreak: false });
              doc.font(F.R).fontSize(7.5).fillColor(C.muted).text(strip(d.label), X(j) - 30, py + ph + 6, { width: 60, align: 'center', lineBreak: false, ellipsis: true });
            }
          });
        }
        doc.x = M; doc.y = y0 + h + 30;
      }
    }
  }

  // ── Sommaire (pages réelles) ──
  const total = doc.bufferedPageRange().count;
  doc.switchToPage(1);
  spec.sections.forEach((sec, i) => {
    const ry = tocY + i * 30;
    doc.font(F.S).fontSize(11).fillColor(C.gold).text(String(i + 1).padStart(2, '0'), M, ry, { lineBreak: false });
    doc.font(F.R).fontSize(11).fillColor(C.ink).text(strip(sec.title), M + 32, ry, { width: W - 80, lineBreak: false, ellipsis: true });
    doc.font(F.R).fontSize(10.5).fillColor(C.muted).text(String((starts[i] ?? 0) + 1), M, ry, { width: W, align: 'right', lineBreak: false });
    doc.moveTo(M, ry + 20).lineTo(M + W, ry + 20).lineWidth(0.5).strokeColor(C.line).stroke();
  });

  // ── En-têtes et pieds de page ──
  for (let i = 1; i < total; i++) {
    doc.switchToPage(i);
    const mb = doc.page.margins.bottom, mt = doc.page.margins.top;
    doc.page.margins.bottom = 0; doc.page.margins.top = 0;   // sinon pdfkit ajoute une page blanche
    doc.font(F.B).fontSize(7.5).fillColor(C.gold).text('FIK CONCIERGERIE', M, 36, { characterSpacing: 1.8, lineBreak: false });
    doc.font(F.R).fontSize(8).fillColor(C.muted).text(title.slice(0, 80), M, 36, { width: W, align: 'right', lineBreak: false });
    doc.moveTo(M, 52).lineTo(M + W, 52).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.moveTo(M, PH - 50).lineTo(M + W, PH - 50).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.font(F.R).fontSize(8).fillColor(C.muted).text(date, M, PH - 40, { lineBreak: false });
    doc.font(F.B).fontSize(8).fillColor(C.ink).text(`${i + 1} / ${total}`, M, PH - 40, { width: W, align: 'right', lineBreak: false });
    doc.page.margins.bottom = mb; doc.page.margins.top = mt;
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

// ── Rédaction ────────────────────────────────────────────────────────────────
const anthropic = createAnthropic();
const MODEL = process.env['DOSSIER_MODEL'] ?? CLAUDE_MAIN;

const WRITER_SYSTEM = `Tu es le rédacteur de FIK Conciergerie (location de voitures et conciergerie à Oran, Algérie ; fondateur Kouider, qui gère FIK à distance depuis l'étranger ; les voitures appartiennent à des PARTENAIRES propriétaires, Houari Douba aujourd'hui, qui n'est PAS un associé).
Tu rédiges des DOSSIERS DE PRÉSENTATION à remettre (partenaires, clients, investisseurs, banque) : français impeccable, ton professionnel et chaleureux, phrases claires, vouvoiement du lecteur.
Règles absolues :
- PARC : les propriétaires partenaires louent AUSSI leurs voitures eux-mêmes, sans prévenir Kouider. N'écris JAMAIS « parc à l'arrêt », « 0 % d'occupation », « X véhicules libres » ni « remplir le parc à 100 % » à partir des réservations FIK : peu de réservations FIK ne veut pas dire voitures libres.
- Démarchage FIK Sites : France et Algérie seulement (jamais la Belgique ni Bruxelles).
- N'ajoute JAMAIS une ville, un pays ou un lieu qui n'est pas écrit à côté de ce nom dans les faits (04/12 : des salons d'Alger devenus « coiffeurs d'Oran »).
- N'utilise QUE les faits fournis. N'invente aucun chiffre, nom, prix, date ni client. S'il manque une info, n'en parle pas.
- Pas de markdown sauf **gras** pour quelques mots-clés. Pas d'émojis. Pas de titres dans les paragraphes.
- Chaque partie est vraiment rédigée : un paragraphe d'introduction, puis des développements (paragraphes, sous-titres h2, listes). Pas de style télégraphique.
- GRAPHIQUES : dès que les faits contiennent des chiffres comparables (revenus, répartition, évolution, projection, comparaison), ajoute un bloc chart là où il éclaire le propos (2 à 5 dans un dossier chiffré, aucun sinon). chart.type = "bar" (comparer), "pie" (répartition d'un total), "line" (évolution dans le temps). Valeurs = uniquement les chiffres fournis ; si ce sont des hypothèses, écris-le dans le titre du graphique. Le texte autour commente le graphique.
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, de la forme :
{"title": "...", "subtitle": "...", "summary": ["paragraphe", "..."], "sections": [{"title": "...", "blocks": [{"type":"p","text":"..."},{"type":"h2","text":"..."},{"type":"bullets","items":["..."]},{"type":"numbers","items":["..."]},{"type":"kpis","items":[{"label":"...","value":"..."}]},{"type":"chart","chart":{"type":"bar","title":"...","unit":"€","data":[{"label":"...","value":123}]}}]}]}
CHIFFRES CLÉS : dans la 1re partie (et au plus une autre), un bloc kpis de 3 ou 4 chiffres qui comptent (value courte comme « 785 € » ou « 9 % », label de 2 à 6 mots), valeurs copiées des faits uniquement.\nsummary = 2 ou 3 paragraphes qui présentent le dossier et annoncent ce que contient chaque partie. sections = 3 à 8 parties, titres courts (sans numéro).`;

// Schéma imposé à l'API (sortie structurée) : la réponse est TOUJOURS un JSON valide de cette forme
const STR = { type: 'string' } as const;
const strs = { type: 'array', items: STR } as const;
const block = (type: string, props: Record<string, unknown>) => ({
  type: 'object', additionalProperties: false, required: ['type', ...Object.keys(props)],
  properties: { type: { type: 'string', enum: [type] }, ...props },
});
const DOSSIER_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['title', 'subtitle', 'summary', 'sections'],
  properties: {
    title: STR, subtitle: STR, summary: strs,
    sections: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'blocks'], properties: {
      title: STR,
      blocks: { type: 'array', items: { anyOf: [
        block('p', { text: STR }), block('h2', { text: STR }),
        block('bullets', { items: strs }), block('numbers', { items: strs }),
        block('kpis', { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'value'], properties: { label: STR, value: STR } } } }),
        block('chart', { chart: { type: 'object', additionalProperties: false, required: ['type', 'title', 'unit', 'data'], properties: {
          type: { type: 'string', enum: ['bar', 'pie', 'line'] }, title: STR, unit: STR,
          data: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'value'],
            properties: { label: STR, value: { type: 'number' } } } },
        } } }),
      ] } },
    } } },
  },
};

function parseJson<T>(text: string): T | null {
  const t = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const a = t.indexOf('{'), z = t.lastIndexOf('}');
  if (a < 0 || z <= a) return null;
  try { return JSON.parse(t.slice(a, z + 1)) as T; } catch { return null; }
}

/**
 * Réponse JSON de Claude, fiable :
 *  - schema fourni → sortie structurée de l'API (JSON valide garanti) ;
 *  - réponse coupée (max_tokens) → on relance avec 2× plus de place ;
 *  - JSON cassé (guillemet non échappé…) → Claude répare sa propre réponse.
 * Le 18/10 le dossier « gagner de l'argent avec Dzaryx » est mort sur « réponse non JSON ».
 */
export async function askJson<T>(system: string, user: string, maxTokens: number, schema?: object): Promise<T> {
  let max = maxTokens, last = '', why = '';
  const ask = async (content: string) => {
    const res = await anthropic.messages.stream({ model: MODEL, max_tokens: max, system,
      messages: [{ role: 'user', content }],
      ...(schema ? { output_config: { format: { type: 'json_schema', schema } } } : {}) } as never).finalMessage();
    const u = res.usage as { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
    void import('../monitoring/cost-tracker.js').then(c => c.trackTokenUsage(res.model, u.input_tokens, u.output_tokens,
      u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0, 'pro-doc')).catch(() => {});
    if (res.stop_reason === 'refusal') throw new Error('demande refusée par l\'IA');
    return { text: res.content.filter(c => c.type === 'text').map(c => (c as { text: string }).text).join(''), cut: res.stop_reason === 'max_tokens' };
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await ask(attempt && why === 'json' && !schema
      ? `${user}\n\nTa réponse précédente n'était pas du JSON valide (souvent un guillemet " non échappé dans un texte : écris « » à la place). Réponds UNIQUEMENT avec le JSON complet et valide.`
      : attempt && why === 'cut' ? `${user}\n\n(Sois un peu plus concis : ta réponse précédente était trop longue et a été coupée.)` : user);
    last = r.text;
    const out = r.cut ? null : parseJson<T>(r.text);
    if (out) return out;
    why = r.cut ? 'cut' : 'json';
    if (r.cut) max = Math.min(64_000, max * 2);
    console.warn(`[askJson] essai ${attempt + 1} : ${r.cut ? 'réponse coupée' : 'JSON invalide'} (${r.text.length} car.)`);
  }
  throw new Error(why === 'cut' ? 'réponse trop longue, coupée 3 fois' : `réponse non JSON : ${last.slice(0, 200)}`);
}

function cleanSpec(raw: DocSpec, fallbackTitle: string): DocSpec {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const sections = (Array.isArray(raw.sections) ? raw.sections : []).map(s => ({
    title: str(s?.title).replace(/^\d+[.)]\s*/, ''),
    blocks: (Array.isArray(s?.blocks) ? s.blocks : []).flatMap((bl): Block[] => {
      if ((bl.type === 'p' || bl.type === 'h2') && str(bl.text)) return [{ type: bl.type, text: str(bl.text) }];
      if ((bl.type === 'bullets' || bl.type === 'numbers') && Array.isArray(bl.items)) {
        const items = bl.items.map(str).filter(Boolean);
        return items.length ? [{ type: bl.type, items }] : [];
      }
      if (bl.type === 'kpis' && Array.isArray(bl.items)) {
        const items = bl.items.map(k => ({ label: str(k?.label), value: str(k?.value) })).filter(k => k.label && k.value).slice(0, 4);
        return items.length >= 2 ? [{ type: 'kpis', items }] : [];
      }
      if (bl.type === 'chart') {
        const chart = cleanChart(bl.chart);
        return chart ? [{ type: 'chart', chart }] : [];
      }
      return [];
    }),
  })).filter(s => s.title && s.blocks.length);
  return { title: str(raw.title) || fallbackTitle, subtitle: str(raw.subtitle) || undefined,
    summary: (Array.isArray(raw.summary) ? raw.summary : []).map(str).filter(Boolean), sections };
}

// Dernier dossier rédigé (titre, but, matière) : « refais-le avec telle hypothèse » repart de la même base.
const LAST_KEY = 'dossier:last';
type LastDossier = { title: string; brief: string; material: string; url?: string; at: string };
async function getLastDossier(): Promise<LastDossier | null> {
  try { return JSON.parse((await kvGet(LAST_KEY)) ?? 'null') as LastDossier | null; } catch { return null; }
}

export async function writeDossier(title: string, brief: string, material: string): Promise<DocSpec> {
  await kvSet(LAST_KEY, JSON.stringify({ title, brief, material: material.slice(0, 60_000), at: new Date().toISOString() } satisfies LastDossier)).catch(() => {});
  const raw = await askJson<DocSpec>(WRITER_SYSTEM,
    `Titre souhaité : ${title}\nObjectif / public : ${brief || 'dossier de présentation'}\n\nFAITS À UTILISER (seule source autorisée) :\n${material}`, 32000, DOSSIER_SCHEMA);
  const spec = cleanSpec(raw, title);
  if (!spec.sections.length) throw new Error('aucune partie rédigée');
  return spec;
}

// ── Travail en arrière-plan + envoi du lien ─────────────────────────────────
const running = new Set<string>();

export function startDossierJob(title: string, make: () => Promise<DocSpec>): string {
  const key = title.toLowerCase();
  if (running.has(key)) return `⏳ Le dossier « ${title} » est déjà en préparation : le lien arrive sur Telegram et dans l'app dès qu'il est prêt.`;
  running.add(key);
  void (async () => {
    let msg: string;
    let okUrl = '';
    let docTitle = title;
    try {
      const spec = await make();
      const r = await renderProDoc(spec);
      const nCharts = spec.sections.reduce((n, s) => n + s.blocks.filter(bl => bl.type === 'chart').length, 0);
      okUrl = r.ok ? r.url : '';
      docTitle = spec.title;
      if (r.ok) {
        const last = await getLastDossier();
        if (last) await kvSet(LAST_KEY, JSON.stringify({ ...last, url: r.url })).catch(() => {});
      }
      if (!r.ok) {
        console.warn('[pro-doc] Google Docs refusé, PDF local :', r.error.slice(0, 200));
        try {
          const pdf = await renderLocalPdf(spec);
          const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
          const name = `${spec.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '_').slice(0, 80) || 'dossier'}.pdf`;
          const cap = `📄 Ton dossier « ${spec.title} » (${spec.sections.length} parties) — en PDF.`;
          await queueTelegramFile(pdf.toString('base64'), name, cap);
          console.log('[pro-doc]', cap);
          emitProactive(cap.slice(0, 100), 'info', `${cap} Envoyé sur Telegram.`);
          return;
        } catch (e) { console.warn('[pro-doc] PDF local raté :', e instanceof Error ? e.message : String(e)); }
      }
      msg = r.ok ? `📄 Ton dossier « ${spec.title} » est prêt (page de garde, résumé, sommaire, ${spec.sections.length} parties${nCharts ? `, ${nCharts} graphique${nCharts > 1 ? 's' : ''}` : ''}) :\n${r.url}` : r.error;
    } catch (err) {
      msg = `❌ Le dossier « ${title} » n'a pas pu être fait : ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      running.delete(key);
    }
    console.log('[pro-doc]', msg.replace(/\n/g, ' '));
    // Prêt → le PDF arrive directement sur Telegram (légende = le lien Google Docs) ; export raté → lien seul.
    const ref = okUrl ? googleFileRef(okUrl) : null;
    const sentPdf = ref ? await sendGooglePdfToTelegram(ref.id, ref.kind, docTitle, msg) : false;
    if (!sentPdf) await queueTelegramMessage(msg).catch(() => {});
    emitProactive(msg.split('\n')[0]!.slice(0, 100), 'info', msg);
  })();
  return `⏳ Dossier « ${title} » en préparation (1 à 2 minutes) : page de garde avec le logo FIK, résumé, sommaire avec les pages, une partie par page. Le PDF (avec le lien Google Docs) sera envoyé sur Telegram, et le lien dans l'app, dès qu'il est prêt.`;
}

export async function createPresentationDoc(input: Record<string, unknown>): Promise<string> {
  let title = String(input['title'] ?? '').trim() || 'Dossier de présentation';
  let brief = String(input['brief'] ?? '').trim();
  let material = String(input['material'] ?? '').trim();
  if (input['revise_last'] === true) {
    // « Refais le dernier dossier avec cette hypothèse » : même matière + les changements, prioritaires.
    const last = await getLastDossier();
    if (!last) return "❌ Je n'ai pas gardé la matière du dernier dossier. Récupère les infos avec les autres outils et rappelle create_presentation_doc sans revise_last.";
    const changes = String(input['changes'] ?? '').trim();
    if (!changes && !material) return '❌ Dis-moi ce qui change (changes) : l\'hypothèse ou les modifications voulues par Kouider.';
    title = String(input['title'] ?? '').trim() || `${last.title.replace(/ — (hypothèse|version).*$/i, '')} — hypothèse`;
    brief = `${brief || last.brief}. Nouvelle version du dossier « ${last.title} » : intègre l'hypothèse ci-dessous partout (chiffres, graphiques, plan d'action) et compare-la à la situation actuelle.`;
    material = `${last.material}\n\n=== HYPOTHÈSE / MODIFICATIONS DEMANDÉES PAR KOUIDER (PRIORITAIRES : elles remplacent les chiffres ci-dessus quand ils se contredisent) ===\n${changes}${material ? `\n\nCALCULS ET FAITS DE L'HYPOTHÈSE :\n${material}` : ''}`;
  }
  if (material.length < 80) {
    return "❌ Il me faut la matière du dossier dans material : récupère d'abord les vraies infos avec les autres outils (ou demande-les à Kouider), puis rappelle create_presentation_doc.";
  }
  return startDossierJob(title, () => writeDossier(title, brief, material));
}
