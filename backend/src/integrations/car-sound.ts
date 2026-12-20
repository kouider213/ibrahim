// 20/12/2026 — L'OREILLE MÉCANO (Kouider : « il reconnaît le bruit de la voiture, il dit la panne, combien ça va me coûter, et il me l'envoie sur Telegram
// parce que je suis avec le vendeur »). ChatGPT analyse un son depuis le 11/12 ; testées sur de vrais sons étiquetés, les IA généralistes se trompaient
// plus d'une fois sur deux en se disant sûres à 90 %. Ici : une petite oreille entraînée sur 2 400 sons, jugée sur des enregistrements jamais entendus
// (ralenti 81 %, démarrage 83 %, freins 65 % → les freins ne sont PAS jugés au son ; sur une origine de son jamais vue : environ 2 sur 3).
// Donc seule, elle dit « peut-être » ; « probable » seulement si Kouider entend la même chose. Prix, offres et phrases viennent du code.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kvJson, kvPut, jsonOf } from './ai-util.js';
import { norm, offers, type Palier } from './flip-signals.js';
import { REPAIRS } from './flip-cost.js';
import { FAMS, isFam, type Fam } from './sound-causes.js';
import { features, rms, slices, SR } from './sound-features.js';

export type Quand = 'ralenti' | 'demarrage';
export interface Ear { v: number; ctx: Record<Quand, { cls: string[]; m: number[]; s: number[]; W: number[][]; b: number[]; loin: number; porte: { m: number[]; s: number[]; w: number[]; b: number } }> }
export interface Heard { fam: Fam | 'normal' | null; p: number; second: Fam | null; etrange: boolean; moteur: number; s: number }
export interface Son { at: string; quand: Quand; s: number; niveau: Niveau; fam: Fam | null; pieces: string[]; voyants?: string[] }
export type Niveau = 'probable' | 'possible' | 'rien' | 'doute';
export const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, '\u00a0')}\u00a0€`;
export const mid = (id: string) => { const c = REPAIRS[id]!; return Math.round((c[1] + c[2]) / 20) * 10; }, f50 = (n: number) => Math.max(0, Math.floor(n / 50) * 50);

const meanFeat = (x: Float32Array): number[] => { const l = slices(x).slice(0, 24).map(s => features(s)); return l[0]!.map((_, i) => Math.round(l.reduce((a, f) => a + f[i]!, 0) / l.length * 1e4) / 1e4); };
/** N'importe quel fichier (vocal, vidéo, enregistrement de l'iPhone) → son brut. Passe par un fichier : le mp4 de l'iPhone ne se lit pas en continu. */
export async function decode(base64: string): Promise<Float32Array> {
  const d = mkdtempSync(join(tmpdir(), 'son-'));
  try {
    const f = join(d, 'in'); writeFileSync(f, Buffer.from(base64.replace(/^data:[^,]+,/, ''), 'base64'));
    const r = await (await import('./media-util.js')).ffmpeg(['-i', f, '-vn', '-ac', '1', '-ar', String(SR), '-t', '60', '-f', 'f32le', 'pipe:1'], undefined, 40_000).catch(() => Buffer.alloc(0));
    return new Float32Array(r.buffer.slice(r.byteOffset, r.byteOffset + (r.length & ~3)));
  } finally { rmSync(d, { recursive: true, force: true }); }
}
export function listen(x: Float32Array, ear: Ear, quand: Quand): Heard | null {
  const l = slices(x).slice(0, 24), c = ear.ctx[quand]; if (!l.length || x.length < SR * 1.2) return null;
  const P = c.cls.map(() => 0); let far = 0, mot = 0; const g = c.porte;
  for (const s of l) {
    const f = features(s); mot += 1 / (1 + Math.exp(-f.reduce((a, v, i) => a + (v - g.m[i]!) / g.s[i]! * g.w[i]!, g.b))) / l.length;   // est-ce bien un moteur ?
    const z = f.map((v, i) => (v - c.m[i]!) / c.s[i]!); far += z.reduce((a, v) => a + Math.abs(v), 0) / z.length;
    const e = c.W.map((w, k) => w.reduce((a, v, i) => a + v * z[i]!, c.b[k]!)), top = Math.max(...e), q = e.map(v => Math.exp(v - top)), sum = q.reduce((a, v) => a + v, 0); q.forEach((v, k) => { P[k] = P[k]! + v / sum / l.length; });
  }
  const o = c.cls.map((k, i) => [k, P[i]!] as const).sort((a, b) => b[1] - a[1]), name = (k?: string) => (!k ? null : k.startsWith('normal') ? 'normal' as const : isFam(k) ? k : null);
  const two = o.slice(1).map(([k, p]) => ({ k: name(k), p })).find(y => y.k && y.k !== 'normal' && y.p >= 0.2)?.k;
  return { fam: name(o[0]![0]), p: o[0]![1], second: isFam(two) ? two : null, etrange: far / l.length > c.loin || mot < 0.3, moteur: mot, s: Math.round(x.length / SR) };
}

// ── Ce qu'il dit lui-même du bruit ───────────────────────────────────────────
const MOTS: Array<[Fam, RegExp]> = [
  ['demarre_mal', /demarr\w* (?:pas|mal|plus|difficil)|(?:mal|pas|plus|peine) (?:a |de )?demarr|demarreur|batterie (?:morte|vide|a plat)/], ['freins', /frein|plaquette/],
  ['ronfle', /ronfl|bourdonn|grond|en roulant|quand je roule|roulement/], ['souffle', /echappement|pot d|petarad|silencieux/],
  ['siffle', /siffl|couin|gemi|strident|courroie/], ['claque', /claqu|cogn|cliquet|\btape|toc.?toc|tac.?tac|ferraille|bielle|poussoir/], ['rates', /brout|trembl|\bcale|rate\b|rates\b|irregulier|pas rond|bougie|bobine/],
];
export const saidFam = (t: string): Fam | null => { const n = norm(t); return MOTS.find(([, re]) => re.test(n))?.[0] ?? null; };
export const quandOf = (t: string): Quand => (/demarr|contact|a froid|start/.test(norm(t)) ? 'demarrage' : 'ralenti');
/** Il demande vraiment d'écouter un bruit (pas « la Duster fait un bruit, rappelle le garage »). */
export const asksSound = (t: string): boolean => { const n = norm(t); return /\b(?:ecoute|analyse|diagnosti\w+|reconnais|c est quoi|quelle? (?:panne|est)|dis moi|d ou vient)\b.{0,40}\b(?:bruit|son|moteur|panne|claquement|sifflement)/.test(n) || /^\W*(?:le |un )?(?:bruit|son)(?: (?:du |de |de la )?(?:moteur|voiture|capot|frein\w*|demarrage))?\W*$/.test(n) || /\b(?:bruit|moteur)\b.{0,30}\b(?:c est quoi|quelle panne|normal)\b/.test(n); };

/** L'avis : son oreille + ses mots. Jamais « probable » si le son ne ressemble à rien de connu. Freins, roulement, échappement : ses mots seulement. */
export function decide(h: Heard | null, dit: Fam | null): { niveau: Niveau; fams: Fam[] } {
  const e = h && !h.etrange && isFam(h.fam) && h.p >= 0.55 ? h.fam : null;
  if (e && dit === e) return { niveau: 'probable', fams: [e] };
  if (e) return { niveau: 'possible', fams: [...new Set([...(dit ? [dit] : []), e, ...(h!.p < 0.8 && h!.second && !dit ? [h!.second] : [])])].slice(0, 2) };
  if (dit) return { niveau: 'possible', fams: [dit] };
  if (h && !h.etrange && h.fam === 'normal' && h.p >= 0.6 && h.moteur >= 0.5) return { niveau: 'rien', fams: [] };
  return { niveau: 'doute', fams: h && !h.etrange && isFam(h.second) ? [h.second] : [] };
}

// ── Voyants du tableau de bord ───────────────────────────────────────────────
export const VOYANTS: Record<string, { label: string; piece: string | null; stop: boolean; dire: string }> = {
  moteur: { label: 'Voyant moteur', piece: 'voyant_moteur', stop: false, dire: 'Fais lire les défauts avec un boîtier OBD (20 €) avant de payer. Clignotant : ne roule pas.' },
  huile: { label: 'Voyant d\'huile rouge', piece: 'moteur', stop: true, dire: 'Coupe le moteur tout de suite. Moteur tournant allumé = risque de casse.' },
  batterie: { label: 'Voyant batterie', piece: 'alternateur', stop: false, dire: 'Allumé moteur tournant : l\'alternateur ne charge plus.' },
  temperature: { label: 'Voyant de température', piece: 'refroidissement', stop: true, dire: 'Coupe le moteur. Regarde le niveau d\'eau, moteur froid seulement.' },
  freins: { label: 'Voyant de freins', piece: 'freins', stop: true, dire: 'Vérifie d\'abord le frein à main. S\'il reste allumé, ne l\'essaie pas.' },
  abs: { label: 'Voyant ABS', piece: 'abs', stop: false, dire: 'Refusé au contrôle technique en Belgique.' },
  airbag: { label: 'Voyant airbag', piece: 'airbag', stop: false, dire: 'Refusé au contrôle technique. Demande si elle a eu un accident.' },
  fap: { label: 'Voyant filtre à particules', piece: 'catalyseur', stop: false, dire: 'Diesel surtout roulé en ville. 20 minutes d\'autoroute le nettoient parfois.' },
  prechauffage: { label: 'Voyant de préchauffage', piece: 'demarrage', stop: false, dire: 'Diesel : bougies de préchauffage ou défaut moteur s\'il clignote.' },
  pneus: { label: 'Voyant de pression des pneus', piece: null, stop: false, dire: 'Souvent juste de l\'air à remettre.' },
  direction: { label: 'Voyant de direction', piece: 'direction', stop: false, dire: 'Direction dure ou molle : refusé au contrôle technique.' },
};
export const voyantOf = (t: string): string | null => { const n = norm(t); return Object.entries({ huile: /huile|burette/, temperature: /temperature|surchauffe|thermometre/, airbag: /airbag|srs/, abs: /\babs\b/, fap: /fap|particul/, prechauffage: /prechauff|ressort|spirale/, batterie: /batterie/, pneus: /pneu|pression/, direction: /direction|volant/, freins: /frein/, moteur: /moteur|check engine|orange/ }).find(([, re]) => re.test(n))?.[0] ?? null; };

// ── Argent ───────────────────────────────────────────────────────────────────
export interface Car { id?: string; title: string; demande?: number | null; max: number | null }
export interface Verdict { max: number | null; mieux: number | null; pire: number | null; offres: Palier[]; stop: boolean }
/** Prix à ne pas dépasser si c'est la réparation la moins chère, et si c'est la pire. Tant que rien n'est prouvé, on négocie avec la pire. */
export function money(car: Car | null, pieces: string[], grave: boolean, args: string[]): Verdict {
  const l = pieces.filter(p => REPAIRS[p]).map(mid).sort((a, b) => a - b), stop = grave;
  if (car?.max == null || !l.length) return { max: car?.max ?? null, mieux: null, pire: null, offres: [], stop };
  const mieux = f50(car.max - l[0]!), pire = f50(car.max - l.at(-1)!);
  return { max: car.max, mieux, pire, offres: stop || pire < 200 ? [] : offers(car.demande ?? car.max, pire, args), stop };
}
const price = (p: string) => `${REPAIRS[p]![1]} à ${eur(REPAIRS[p]![2])}`;
/** Le message Telegram : court, à lire d'un coup d'œil devant le vendeur. */
export function soundText(car: Car | null, d: { niveau: Niveau; fams: Fam[] }, h: Heard | null, quand: Quand, voyants: string[] = []): string {
  const out: string[] = [`🔊 ${car?.title ?? 'Bruit de voiture'}${h ? `, ${h.s} s écoutées` : ''}`], vs = voyants.filter(v => VOYANTS[v]), causes = d.fams.flatMap(f => FAMS[f].causes), grave = d.fams.some(f => FAMS[f].grave) || vs.some(v => VOYANTS[v]!.stop);
  if (d.niveau === 'probable') out.push(`👉 ${FAMS[d.fams[0]!].label}. C'est probable, à confirmer avec les tests.`);
  else if (d.niveau === 'possible') out.push(`👉 Peut-être : ${d.fams.map(f => FAMS[f].label.toLowerCase()).join(', ou ')}. À confirmer avec les tests.`);
  else if (d.niveau === 'rien') out.push(`👍 Je n'entends rien d'anormal ${quand === 'demarrage' ? 'au démarrage' : 'au ralenti'}. Attention, je peux rater un bruit : fais quand même écouter et l'essai sur route.`);
  else out.push(`🤷 Je ne suis pas sûr${d.fams.length ? `, peut-être ${FAMS[d.fams[0]!].label.toLowerCase()}` : ''}. Recommence : capot ouvert, téléphone à 50 cm, sans parler, 10 secondes au ralenti puis accélère doucement.`);
  for (const v of vs) out.push(`${VOYANTS[v]!.stop ? '⛔' : '🟠'} ${VOYANTS[v]!.label} : ${VOYANTS[v]!.dire}`);
  if (causes.length && d.niveau !== 'doute') out.push(`💶 Ce que ça peut coûter\n${causes.map(c => `• ${c.quoi} : ${price(c.piece)}\n   Test : ${c.test}`).join('\n')}`);
  const pieces = d.niveau === 'doute' ? [] : causes.map(c => c.piece), m = money(car, [...pieces, ...vs.flatMap(v => VOYANTS[v]!.piece ?? [])], grave, d.fams.map(f => FAMS[f].label.toLowerCase()));
  if (m.pire != null) out.push(`🎯 Ton prix maximum était ${eur(m.max!)}.\nSi c'est le moins cher à réparer : ${eur(m.mieux!)}.\nSi c'est le pire : ${m.pire < 200 ? 'n\'achète pas' : eur(m.pire)}.`);
  else if (pieces.length) out.push(car ? '🎯 Pas de prix maximum : envoie-moi le lien de l\'annonce et je le calcule.' : '🎯 Dis-moi quelle voiture c\'est, ou envoie le lien de l\'annonce, et je te donne ton prix maximum.');
  if (m.stop) out.push('⛔ N\'achète pas tant qu\'un garagiste ne l\'a pas écoutée.');
  else if (m.offres.length) out.push(`🤝 Propose ${m.offres.map(o => eur(o.eur)).join(', puis ')}. Pas plus.\nÀ dire : « ${d.fams[0] ? FAMS[d.fams[0]].dire : 'Il y a un voyant allumé, je dois compter la réparation.'} »`);
  if (d.niveau === 'probable' || d.niveau === 'possible') out.push(`ℹ️ Je me trompe encore environ 1 fois sur 3 : fais les tests avant de payer. ${car?.id ? 'Cause trouvée ? Écris « note » et la pièce : ton prix maximum sera refait.' : ''}`.trim());
  return out.join('\n\n');
}

// ── Devis de garage ──────────────────────────────────────────────────────────
/** « embrayage 1450, plaquettes 180 » → cher ou pas, ligne par ligne, contre la table des prix. */
export function quoteCheck(text: string): { lignes: Array<{ label: string; eur: number; avis: 'cher' | 'ok' | 'bas' | '?'; min?: number; max?: number }>; total: number; trop: number } {
  const lignes = text.split(/[\n;]+|,(?!\d{1,2}(?:\D|$))/).map(x => x.trim()).flatMap(x => {
    const m = x.match(/^(.*?)[\s:=-]*(\d[\d\s.]*(?:,\d{1,2})?)\s*(?:€|eur|euros)?\s*$/i); if (!m || !/[a-zà-ÿ]{3}/i.test(m[1]!) || /\b(?:total|tva|sous.?total)\b/i.test(m[1]!)) return [];
    const n = Number(m[2]!.replace(/\s/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')); if (!(n > 0)) return [];
    const t = norm(m[1]!), hits = Object.entries(REPAIRS).filter(([k, c]) => !['autre', 'accident', 'symptome'].includes(k) && c[3].test(t)), hit = hits.find(([k]) => k !== 'moteur') ?? hits[0];   // « vidange moteur » = un entretien
    return [{ label: m[1]!.trim().slice(0, 50), eur: n, ...(hit ? { min: hit[1][1], max: hit[1][2], avis: n > hit[1][2] * 1.1 ? 'cher' as const : n < hit[1][1] * 0.6 ? 'bas' as const : 'ok' as const } : { avis: '?' as const }) }];
  });
  return { lignes, total: lignes.reduce((s, l) => s + l.eur, 0), trop: lignes.reduce((s, l) => s + (l.avis === 'cher' ? l.eur - l.max! : 0), 0) };
}
export function quoteText(text: string): string {
  const q = quoteCheck(text); if (!q.lignes.length) return 'Donne-moi les lignes du devis avec les prix, par exemple « embrayage 900, plaquettes 180 ».';
  return [`🧾 Devis : ${eur(q.total)}`, ...q.lignes.map(l => `${l.avis === 'cher' ? '🔴' : l.avis === 'ok' ? '🟢' : '🟠'} ${l.label} : ${eur(l.eur)}${l.avis === 'cher' ? `, cher (d'habitude ${l.min} à ${eur(l.max!)})` : l.avis === 'ok' ? ', prix normal' : l.avis === 'bas' ? `, très bas (d'habitude ${l.min} à ${eur(l.max!)}) : demande si la pièce et la main-d'œuvre sont comprises` : ', je ne connais pas ce prix'}`),
    q.trop >= 20 ? `👉 Tu peux demander environ ${eur(q.trop)} de moins, ou un deuxième devis.` : '👉 Rien d\'anormal sur les prix que je connais.', 'Prix habituels pour une petite voiture, pièces et main-d\'œuvre. Une grosse voiture coûte plus.'].join('\n');
}

// ── Entrée unique (Telegram, app) ────────────────────────────────────────────
const LAST = 'bruit:last';
export const lastSound = () => kvJson<{ at: number; car: string | null; title: string; resume: string; pieces: string[]; f?: number[] } | null>(LAST, null);
/** Cause trouvée en vrai : le son et sa vraie panne sont gardés pour le prochain entraînement de l'oreille (les mesures seulement, pas l'enregistrement). */
export async function learnSound(piece: string): Promise<boolean> {
  const s = await lastSound(); if (!s?.f?.length) return false;
  const l = (await kvJson<Array<{ at: number; piece: string; f: number[] }>>('oreille:appris', [])).filter(x => x.at !== s.at); await kvPut('oreille:appris', [...l, { at: s.at, piece, f: s.f }].slice(-200)); return true;
}
let earMem: Ear | null = null;
const loadEar = async () => (earMem ??= await kvJson<Ear | null>('oreille:v1', null));
/** Voiture concernée : celle qu'il nomme, sinon la visite du moment, sinon la seule à voir. */
export async function carFor(id: string | undefined, text: string) {
  const F = await import('./flip.js'), l = (await F.flipDeals()).filter(d => d.etat !== 'vendue' && d.etat !== 'laissee'); if (id) return l.find(d => d.id === id) ?? null;
  const n = norm(text), named = l.filter(d => norm(d.title).split(' ').some(w => w.length > 3 && !/^\d+$/.test(w) && n.includes(w))); if (named.length === 1) return named[0]!;
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' }), v = l.filter(d => d.etat === 'a_voir' && d.visite?.d === day); if (v.length) return near(v);
  const a = l.filter(d => d.etat === 'a_voir'); return a.length === 1 ? a[0]! : null;
}
const now = () => new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
const mins = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const near = <D extends { visite?: { h: string } }>(l: D[]): D => [...l].sort((a, b) => Math.abs(mins(a.visite!.h) - mins(now())) - Math.abs(mins(b.visite!.h) - mins(now())))[0]!;

/** Images d'une vidéo : seulement les voyants allumés et la fumée, rien d'autre. */
async function look(frames: Array<{ base64: string; mime: string }>): Promise<{ voyants: string[]; fumee: boolean }> {
  if (!frames.length) return { voyants: [], fumee: false };
  const { vision } = await import('./media-util.js');
  const j = await vision(frames.slice(0, 6), `Images d'une vidéo de voiture d'occasion. JSON : {"voyants":[],"fumee":false}. voyants = seulement ceux NETTEMENT allumés au tableau de bord moteur tournant, parmi : ${Object.keys(VOYANTS).join(', ')}. Doute ou contact juste mis : liste vide. fumee = fumée épaisse visible à l'échappement.`, { maxTokens: 200 }).then(r => jsonOf<{ voyants?: unknown[]; fumee?: boolean }>(r)).catch(() => null);
  return { voyants: (j?.voyants ?? []).map(String).filter(v => Object.hasOwn(VOYANTS, v)).slice(0, 4), fumee: j?.fumee === true };
}
export async function carSound(b: { audio: string; text?: string; quand?: Quand; deal?: string; frames?: Array<{ base64: string; mime: string }>; auto?: boolean }): Promise<{ handled: boolean; text: string; son?: Son }> {
  const text = b.text ?? '', ask = asksSound(text), x = await decode(b.audio);
  // Envoyé sans un mot : on ne prend la main que pendant une visite
  const car = await carFor(b.deal, text).catch(() => null);
  if (b.auto && !ask && !(car?.visite?.d === new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' }) && Math.abs(mins(car.visite.h) - mins(now())) <= 150)) return { handled: false, text: '' };
  if (x.length < SR * 2 || rms(x) < 0.0015) return { handled: ask || !!b.deal, text: '🔇 Je n\'entends presque rien. Capot ouvert, téléphone à 50 cm du moteur, 10 secondes, sans parler.' };
  const ear = await loadEar(); if (!ear) throw new Error('oreille pas chargée');
  const quand = b.quand ?? quandOf(text), h = listen(x, ear, quand), dit = saidFam(text), d = decide(h, dit), seen = await look(b.frames ?? []);
  const c: Car | null = car ? { id: car.id, title: car.title, demande: car.demande ?? null, max: car.max } : null;
  let out = soundText(c, d, h, quand, seen.voyants);
  if (seen.fumee) out += '\n\n💨 Je vois de la fumée à l\'échappement. Blanche et qui continue : joint de culasse. Bleue : le moteur brûle de l\'huile. Dans les deux cas, pars.';
  const pieces = d.niveau === 'doute' ? [] : [...new Set([...d.fams.flatMap(f => FAMS[f].causes.map(y => y.piece)), ...seen.voyants.flatMap(v => VOYANTS[v]!.piece ?? [])])];
  const son: Son = { at: new Date().toISOString(), quand, s: h?.s ?? 0, niveau: d.niveau, fam: d.fams[0] ?? null, pieces, ...(seen.voyants.length ? { voyants: seen.voyants } : {}) };
  if (car) await (await import('./flip.js')).flipSon(car.id, son).catch(e => console.warn('[bruit]', (e as Error).message));
  const { inAssociateContext } = await import('../auth/associate.js');
  if (!inAssociateContext()) await kvPut(LAST, { at: Date.now(), car: car?.id ?? null, title: car?.title ?? 'voiture non précisée', resume: d.niveau === 'rien' ? 'rien d\'anormal' : d.fams.map(f => FAMS[f].label).join(' ou ') || 'pas sûr', pieces, f: meanFeat(x) }, 7 * 86_400);
  console.log(`[bruit] ${quand} ${h?.s ?? 0}s → ${h?.fam} ${h?.p.toFixed(2)}${h?.etrange ? ' (inconnu)' : ''} moteur=${h?.moteur.toFixed(2)} dit=${dit} → ${d.niveau} ${d.fams.join(',')}`);
  return { handled: true, text: out, son };
}
