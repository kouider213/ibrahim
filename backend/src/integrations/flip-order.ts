// RECHERCHE POUR UN CLIENT (19/12/2026, Kouider : « je dois pouvoir lui donner le prix que le client va me payer, par exemple 12k maximum »).
// 20/12 : « je peux pas choisir les options que je veux, toit ouvrant, siège cuir », « il doit rechercher souvent », « beaucoup plus pro ».
// → options indispensables ou en plus, années de … à, couleur, carrosserie, puissance, distance, autres modèles acceptés ; nouveautés toutes les
// 30 minutes ; « presque ça » (une seule différence, dite) ; ce qui bloque la recherche, et le budget qu'il faudrait vraiment.
import { inAssociateContext } from '../auth/associate.js';
import { kvJson, kvPut } from './ai-util.js';
import { boxOf, clientDoubt, gear, median, redFlags, slug, type Ad, type Comp, type FlipCfg } from './flip-core.js';
import { lezBanned, roadKm, type Fiche } from './flip-cost.js';
import { marketPrice } from './flip-market.js';
import { OPTIONS, askOptions, hasOption, isFree, optLabel, optOf, readOptions, type Has } from './flip-options.js';
import { BODIES, COLORS, INTER, asList, compsAt, emList, gate, keepComps, loadBlock, saveComps, staleBlocks } from './flip-search.js';
import { norm } from './flip-signals.js';
import { FlipError, eur, flipCfg, judge, kms, line, me, ownStats, readAd, show, slim, type Offer } from './flip.js';
import { readReport } from './flip-read.js';

const MAX_READ = 24, MAX_AI = 2, KEEP = 30, TTL = 60 * 86_400, TOL_PRIX = 1.08, TOL_KM = 1.15;
export type Statut = 'envoyee' | 'plait' | 'visite' | 'refusee';
export interface Crit { yearMax: number | null; boite: '' | 'a' | 'm'; must: string[]; plus: string[]; couleurs: string[]; carros: string[]; hp: number | null; portes: number | null; vendeur: '' | 'P' | 'D'; dist: number | null; lez: boolean; finition: string; sans: string; aussi: string[]; avant: string | null; note: string; places: number | null; owners: number | null; euro: number | null; inter: string[]; since: number | null }
const CRIT: Crit = { yearMax: null, boite: '', must: [], plus: [], couleurs: [], carros: [], hp: null, portes: null, vendeur: '', dist: null, lez: false, finition: '', sans: '', aussi: [], avant: null, note: '', places: null, owners: null, euro: null, inter: [], since: null };
/** total = annonces du bon modèle et des bonnes années ; seul = combien de voitures chaque critère enlève à lui tout seul ; conseil = budget qui donnerait du choix. */
export interface Bilan { total: number; ok: number; seul: Array<{ k: string; n: number }>; marche: number | null; conseil: number | null }
export interface Order { id: string; at: string; model: string; year: number | null; yearMin: number | null; kmMax: number | null; fuel: string; auto: boolean; client: number | null; gain: number | null; doneAt?: string; plein?: string; looked: number; notes: string[]; offers: Offer[]; hide?: string[]; nom?: string; vus?: string[]; suivi?: boolean;
  crit?: Partial<Crit>; bilan?: Bilan; connus?: string[]; statuts?: Record<string, { s: Statut; d: string; why?: string; t?: string }>; neuves?: number }   // nom = repère pour lui (prénom du client) ; vus = annonces déjà dites ; connus = annonces déjà triées ; suivi = recherche refaite toute la journée
export const critOf = (c: Order): Crit => ({ ...CRIT, boite: c.auto ? 'a' : '', ...(c.crit ?? {}) });
/** Après 30 jours sans y toucher, la recherche automatique s'arrête. */
const ACTIVE = 30 * 86_400_000, AUTO_MAX = 5;
export const followed = (c: Order) => !!c.client && c.suivi !== false && Date.now() - Date.parse(c.at) < ACTIVE && !(c.crit?.avant && c.crit.avant < new Date().toISOString().slice(0, 10));

/** « 12k », « 12 000 € », 12000 → 12000. Vide ou illisible → undefined. */
export function euros(v: unknown): number | undefined {
  const t = String(v ?? '').toLowerCase().replace(/[\s\u00a0\u202f€]|euros?/g, ''), m = t.match(/^(\d+(?:[.,]\d{1,2})?)k(\d{0,3})$/);
  if (m) return Math.round(Number(m[1]!.replace(',', '.')) * 1000) + (m[2] ? Number(m[2].padEnd(3, '0')) : 0);
  const n = Number(/^\d{1,3}(?:\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t.replace(',', '.'));
  return t && Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}
const BRAND: Array<[RegExp, string]> = [[/^(?:vw|volkswagen)\b/i, 'Volkswagen'], [/^mercedes(?:[ -]benz)?\b/i, 'Mercedes-Benz'], [/^alfa[ -]romeo\b/i, 'Alfa-Romeo'], [/^land[ -]rover\b/i, 'Land-Rover'], [/^ds[ -]automobiles\b/i, 'DS-Automobiles'], [/^bmw\b/i, 'BMW'], [/^mg\b/i, 'MG']];
/** « Audi a3 2017 » → modèle et année séparés. */
export function readModel(raw: unknown): { model: string; year: number | null } {
  let t = String(raw ?? '').replace(/\s+/g, ' ').trim(); const y = [...t.matchAll(/\b(?:19[89]\d|20[0-4]\d)\b/g)].at(-1);
  const rest = y ? `${t.slice(0, y.index)} ${t.slice(y.index + 4)}`.replace(/\s+/g, ' ').trim() : t, keep = !!y && rest.split(' ').length >= 2; if (keep) t = rest;   // « Peugeot 2008 » : le nom du modèle, pas l'année
  for (const [r, b] of BRAND) t = t.replace(r, b);
  return { model: t.slice(0, 40).split(' ').map(w => (/^[a-z]/.test(w) ? (/\d/.test(w) ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1)) : w)).join(' '), year: keep ? Number(y![0]) : null };
}
const FINITION = /\b(gti|gtd|gte|r.?line|s.?line|amg(?:.?line)?|m.?sport|m pack|st.?line|gt.?line|fr|cupra|rs|vrs|opc|ambition|ambiente|attraction|highline|comfortline|trendline|titanium|allure|feline|inscription|momentum|design|sportback)\b/i;
export interface Said { model: string; year: number | null; must: string[]; finition: string; fuel: string; boite: '' | 'a' | 'm'; couleurs: string[]; km?: number; client?: number; yearMin?: number; yearMax?: number }
/** « Audi A3 2017 à 2019 essence automatique toit ouvrant cuir noire max 12k 150 000 km » → tous les critères d'un coup. */
export function readWish(raw: unknown): Said {
  let t = ` ${String(raw ?? '').replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim()} `; const n = norm(t), out: Said = { model: '', year: null, must: readOptions(t), finition: '', fuel: /dies/.test(n) ? 'diesel' : /hybr/.test(n) ? 'hybride' : /electrique(?! )|voiture electrique/.test(n) && !/(?:siege|coffre|hayon|vitre)/.test(n) ? 'electrique' : /essen/.test(n) ? 'essence' : '', boite: /automat/.test(n.replace(/clim\w* auto\w*/g, '')) ? 'a' : /manuel/.test(n) ? 'm' : '', couleurs: [] };
  const eat = (r: RegExp): RegExpMatchArray | null => { const m = t.match(r); if (m) t = t.replace(m[0], ' '); return m; };
  const span = eat(/(?:de |entre )?\b(20\d\d|19[89]\d)\s*(?:à|a|-|et|\/)\s*(20\d\d)\b/i); if (span) { out.yearMin = Number(span[1]); out.yearMax = Number(span[2]); }
  const from = eat(/(?:à partir de|a partir de|depuis|min(?:imum)?|après|plus récente? que)\s*(20\d\d|19[89]\d)\b/i); if (from) out.yearMin = Number(from[1]);
  const k = eat(/(?:moins de |max(?:imum)? |jusqu'à )?\b(\d{2,3})[ .]?(000|k|mille)\s*(?:km|kms|kilom\w*)\b(?:\s*max\w*)?/i); if (k) out.km = Number(k[1]) * 1000;
  const p = eat(/(?:max(?:imum)?|budget|paie|pour|à|jusqu'à)?\s*\b(\d{1,3}(?:[.,]\d{1,2})?\s?k\d{0,3}|\d{1,3}[ .]?\d{3})\s*(?:€|euros?\b|eur\b|max\w*)?(?=\s)/i); if (p && (/k|€|eur|max|budget|paie/i.test(p[0]))) { const e = euros(p[1]); if (e) out.client = e; } else if (p) t = `${t} ${p[0]}`;
  for (const id of out.must) t = norm(t).replace(new RegExp(optOf(id)!.re.source, 'g'), ' ');
  const f = eat(FINITION); if (f && !/sportback/i.test(f[0])) out.finition = f[0].trim(); if (/pack sport|sport/.test(out.must.join(' ')) && out.finition) out.must = out.must.filter(x => x !== 'sport');
  for (const [c, x] of Object.entries(COLORS)) { const m = norm(t).match(new RegExp(`\\b(?:${x.re.source})\\w*`)); if (m) { out.couleurs.push(c); t = norm(t).replace(m[0], ' '); } }
  t = norm(t).replace(/\b(?:essence|diesel|hybride?|electrique|automatique?|manuelle?|boite|avec|et|un|une|des|de|la|le|les|en|voiture|toit|sieges?|couleur|maximum|max|budget|client|cherche|pour|au|options?|interieur|en cuir|sans|km)\b/g, ' ').replace(/['’]/g, ' ').replace(/\s+/g, ' ').trim();
  const r = readModel(t); out.model = r.model.replace(/ [^ ]*$/, x => x); out.year = span || from ? null : r.year; return out;
}

const key = (who = me()) => `${K}:${who}`, K = 'flip:cmd';   // chacun les siennes : l'associé ne voit pas les clients de Kouider
const all = (who = me()) => kvJson<Order[]>(key(who), []);
let chain: Promise<unknown> = Promise.resolve();
const change = <T>(f: (l: Order[]) => T): Promise<T> => { const who = me(), p = chain.then(async () => { const l = await all(who), r = f(l); await kvPut(key(who), l.slice(0, 8), TTL); return r; }); chain = p.catch(() => {}); return p; };
const running = new Map<string, Promise<Order>>();

export const orderOffer = async (id: string, order?: string): Promise<Offer | undefined> => (await all()).filter(o => !order || o.id === order).flatMap(o => o.offers).find(o => o.id === id);
export const orderOf = async (id: string): Promise<Order | undefined> => (await all()).find(o => o.id === id);
export const saveOrderOffer = (o: Offer, order?: string): Promise<void> => change(l => { for (const c of l) if (!order || c.id === order) c.offers = c.offers.map(x => (x.id === o.id ? { ...o, ...fit(o, c, o.fiche) } : x)); });
export const orderDel = (id: string): Promise<void> => change(l => { const i = l.findIndex(o => o.id === id); if (i >= 0) l.splice(i, 1); });
export const orderHide = (order: string, id: string): Promise<void> => change(l => { const c = l.find(o => o.id === order); if (c) { c.hide = [...(c.hide ?? []), id].slice(-150); c.offers = c.offers.filter(o => o.id !== id); } });
const WHY = ['Prix', 'Kilomètres', 'Couleur', 'Options', 'Année', 'État', 'Autre'];
/** Où en est le client avec cette voiture : envoyée, lui plaît, visite, refusée (avec la raison). */
export async function orderStatut(order: string, id: string, s: unknown, why: unknown): Promise<{ message: string }> {
  if (s !== '' && !['envoyee', 'plait', 'visite', 'refusee'].includes(String(s))) throw new FlipError('Réponse inconnue.');
  return change(l => { const c = l.find(o => o.id === order), o = c?.offers.find(x => x.id === id); if (!c || !o) throw new FlipError('Cette voiture n\'est plus dans la liste.');
    c.statuts ??= {}; if (!s) { delete c.statuts[id]; return { message: 'Réponse effacée.' }; }
    c.statuts[id] = { s: s as Statut, d: new Date().toISOString().slice(0, 10), t: `${o.model} ${o.year ?? ''}, ${eur(o.price)}`, ...(WHY.includes(String(why)) ? { why: String(why) } : {}) };
    if (s === 'refusee') { c.hide = [...(c.hide ?? []), id].slice(-150); c.offers = c.offers.filter(x => x.id !== id); return { message: 'Refusée : je ne la montre plus.' }; }
    return { message: 'Noté.' }; });
}
const refus = (c: Order): Array<{ why: string; n: number }> => { const m = new Map<string, number>(); for (const x of Object.values(c.statuts ?? {})) if (x.s === 'refusee') m.set(x.why ?? 'Autre', (m.get(x.why ?? 'Autre') ?? 0) + 1); return [...m].map(([why, n]) => ({ why, n })).sort((a, b) => b.n - a.n); };
export async function orderView(cfg: FlipCfg, taken: Set<string | undefined>) {
  return (await all()).map(({ connus: _c, vus: _v, hide: _h, ...c }) => ({ ...c, crit: critOf(c), titre: title(c), scanning: running.has(c.id), refus: refus(c), offers: c.offers.filter(o => !taken.has(o.url)).map(o => ({ ...show(o, cfg), order: c.id, kit: clientKit(o, c), statut: c.statuts?.[o.id]?.s ?? null })), relance: followed(c) && !inAssociateContext() && cfg.alerts }));
}
export interface Kit { acompte: number; perte: number | null; msg: string; commission: number }
/** Acompte conseillé = ce qu'il perdrait si le client se désiste et qu'il faut la revendre vite. Message au client : jamais le prix d'achat, le lien ni la ville.
 *  commission = sans acheter la voiture : le client paie le vendeur, Kouider garde la différence (trajet enlevé). */
export function clientKit(o: Offer, c?: Order, vente?: number): Kit | null {
  const e = o.est && !o.est.client && vente ? { ...o.est, client: vente, marche: o.est.resale } : o.est; if (!e?.client) return null;
  const perte = e.marche ? Math.max(0, Math.round(o.price + e.frais + e.rep.mid - e.marche * 0.92)) : null, acompte = Math.min(Math.round(e.client * 0.4 / 100) * 100, Math.max(500, Math.ceil((perte ?? e.client * 0.15) / 100) * 100)), f = o.fiche;
  const asked = c ? [...critOf(c).must, ...critOf(c).plus].filter(x => o.has?.[x] === 'oui').map(optLabel) : [], more = (f?.equip ?? []).filter(x => !asked.some(y => norm(y).includes(norm(x).split(' ').at(-1)!))).slice(0, 5);
  const l = [f?.firstReg ? `Première mise en circulation : ${f.firstReg}` : '', o.km ? `Kilomètres : ${kms(o.km)}` : '', o.fuel ? `Carburant : ${o.fuel.toLowerCase()}` : '', f?.boite ?? o.boite ? `Boîte : ${(f?.boite ?? o.boite)!.toLowerCase()}` : '', f?.hp ? `Puissance : ${f.hp} ch` : '', f?.couleur ? `Couleur : ${f.couleur.toLowerCase()}` : '', asked.length ? `Ce que vous vouliez : ${asked.join(', ').toLowerCase()}` : '', more.length ? `Équipement : ${more.join(', ')}` : ''].filter(Boolean);
  const def = o.rep?.repairs.map(r => r.label) ?? [], dem = (o.demander ?? []).map(x => optLabel(x).toLowerCase()), trajet = e.couts.find(x => x.k === 'trajet')?.eur ?? 40;
  return { acompte, perte, commission: Math.round(e.client - o.price - e.rep.mid - Math.min(trajet, 60)), msg: ['Bonjour,', '', `J'ai repéré une voiture qui correspond à votre demande : ${o.model} ${o.year ?? ''}`.trim() + '.', '', ...l.map(x => `- ${x}`), ...(dem.length ? ['', `Je vérifie encore : ${dem.join(', ')}.`] : []), ...(def.length ? ['', `À savoir : ${def.join(', ').toLowerCase()}.`] : []), '', `Prix : ${eur(e.client)}.`, 'Ces informations viennent de l\'annonce, je les vérifie sur place avant de confirmer.', '', `Si elle vous intéresse, je vous demande un acompte de ${eur(acompte)} pour avancer.`].join('\n') };
}

const ids = (v: unknown, ok: (x: string) => boolean): string[] | undefined => (Array.isArray(v) ? [...new Set(v.map(String).filter(ok))] : undefined), known = new Set(OPTIONS.map(o => o.id)), okOpt = (i: string): boolean => known.has(i) || isFree(i);
const txt = (v: unknown, n: number): string | undefined => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : undefined);
/** Formulaire de l'app (tout est envoyé) ou phrase dite à Dzaryx (seulement ce qui change). */
function readCrit(b: Record<string, unknown>, said: Said, old: Crit, fresh: boolean): Crit {
  const form = !!b['crit'], x = (form ? b['crit'] : {}) as Record<string, unknown>, base = form || fresh ? { ...CRIT } : old, voix = { must: typeof b['options'] === 'string' ? readOptions(b['options']) : [], plus: typeof b['options_plus'] === 'string' ? readOptions(b['options_plus']) : [] };
  const n = (v: unknown, lo: number, hi: number, fb: number | null) => { if (v === undefined) return fb; const z = Number(v); return v !== null && v !== '' && z >= lo && z <= hi ? Math.round(z) : null; };
  const must = [...new Set([...(ids(x['must'], okOpt) ?? base.must), ...said.must, ...voix.must])], d = norm(String(b['detail'] ?? ''));
  return { must, plus: [...new Set([...(ids(x['plus'], okOpt) ?? base.plus), ...voix.plus])].filter(i => !must.includes(i)),
    couleurs: ids(x['couleurs'], i => i in COLORS) ?? (said.couleurs.length ? said.couleurs : typeof b['couleur'] === 'string' ? Object.keys(COLORS).filter(c => COLORS[c]!.re.test(norm(String(b['couleur'])))) : base.couleurs), carros: ids(x['carros'], i => i in BODIES) ?? base.carros,
    yearMax: n(x['yearMax'] ?? b['annee_max'] ?? said.yearMax, 1990, 2100, base.yearMax), boite: (['', 'a', 'm'] as const).find(i => i === x['boite']) ?? (typeof b['auto'] === 'boolean' ? (b['auto'] ? 'a' : '') : /automat/.test(d) ? 'a' : /manuel/.test(d) ? 'm' : said.boite || base.boite),
    hp: n(x['hp'] ?? b['puissance_min'], 40, 700, base.hp), portes: n(x['portes'], 2, 7, base.portes), vendeur: (['', 'P', 'D'] as const).find(i => i === x['vendeur']) ?? (b['particuliers_seulement'] === true ? 'P' : base.vendeur), dist: n(x['dist'] ?? b['distance_max'], 5, 1000, base.dist), lez: typeof x['lez'] === 'boolean' ? x['lez'] : b['autorisee_bruxelles'] === true || base.lez,
    finition: txt(x['finition'], 40) ?? (said.finition || base.finition), sans: txt(x['sans'], 80) ?? base.sans, avant: /^\d{4}-\d{2}-\d{2}$/.test(String(x['avant'] ?? '')) ? String(x['avant']) : form ? null : base.avant, note: txt(x['note'], 200) ?? base.note,
    places: n(x['places'] ?? b['places_min'], 2, 9, base.places), owners: n(x['owners'] ?? b['proprietaires_max'], 1, 9, base.owners), euro: n(x['euro'], 1, 7, base.euro), inter: ids(x['inter'], i => i in INTER) ?? base.inter, since: n(x['since'], 1, 60, base.since),
    aussi: (Array.isArray(x['aussi']) ? x['aussi'].map(i => readModel(i).model) : typeof b['autres_modeles'] === 'string' ? b['autres_modeles'].split(/,| ou /).map(i => readModel(i).model) : base.aussi).filter(m => m.split(' ').length >= 2).slice(0, 3) };
}
/** Crée la demande (ou complète la même voiture), puis cherche en fond. */
export async function orderStart(b: Record<string, unknown>): Promise<{ order: Order; done: Promise<Order> }> {
  const cfg = await flipCfg(), said = readWish(b['model'] ?? b['voiture']), prev = await all(), byId = b['id'] ? prev.find(o => o.id === b['id']) : undefined, last = !said.model ? byId ?? prev[0] : undefined;
  if (!said.model && !last) throw new FlipError('Quelle voiture cherche ton client ? Donne la marque, le modèle et l\'année.');
  const model = last?.model ?? cfg.models.find(m => slug(m) === slug(said.model)) ?? said.model;
  if (model.split(' ').length < 2) throw new FlipError(`« ${model} » : donne la marque et le modèle, par exemple « Audi A3 ».`);
  const client = euros(b['client'] ?? b['prix_client']) ?? said.client, gain = euros(b['gain'] ?? b['benefice_min']), km = euros(b['km'] ?? b['km_max']) ?? said.km, d = String(b['fuel'] ?? b['detail'] ?? ''), now = new Date().getFullYear(), form = !!b['crit'];
  if (client != null && (client < 500 || client > 200_000)) throw new FlipError('Prix du client : écris le montant complet, par exemple 12 000.');
  const said1 = Number(b['year'] || b['annee']) || said.year || null, crit0 = b['crit'] as Record<string, unknown> | undefined, hi = Number(crit0?.['yearMax'] ?? b['annee_max'] ?? said.yearMax) || null, lo0 = Number(b['annee_min']) || said.yearMin || null;
  for (const y of [said1, lo0, hi]) if (y && (y < 1990 || y > now + 1)) throw new FlipError('Cette année n\'est pas bonne. Écris par exemple 2017.');
  if (hi && (said1 ?? lo0 ?? 0) > hi) throw new FlipError('Les années sont à l\'envers : la plus ancienne d\'abord.');
  const span = !!hi || !!lo0, year = span ? null : said1 ?? (last && !form ? last.year : null), yearMin = span ? lo0 ?? said1 : year || form ? null : last?.yearMin ?? null;
  const same = byId ?? last ?? prev.find(o => slug(o.model) === slug(model) && (o.year === year || (o.yearMin ?? 0) === (yearMin ?? 0) && span)), cur = same && running.get(same.id); if (cur) await cur.catch(() => {});   // prix donné pendant la recherche : on attend, puis on refait avec lui
  const crit = readCrit(b, said, same ? critOf(same) : CRIT, !same), fuel = /dies/i.test(d) ? 'diesel' : /hybr/i.test(d) ? 'hybride' : /[ée]lectri/i.test(d) ? 'electrique' : /essen/i.test(d) ? 'essence' : said.fuel || (form || typeof b['auto'] === 'boolean' ? '' : same?.fuel ?? '');   // formulaire complet : un choix vidé est vraiment vidé
  if (!span && !form) crit.yearMax = year ? null : same ? critOf(same).yearMax : null;
  const nom = txt(b['nom'], 40) ?? same?.nom;
  const order: Order = { ...(nom ? { nom } : {}), ...(typeof b['suivi'] === 'boolean' ? { suivi: b['suivi'] } : same?.suivi === false ? { suivi: false } : {}), ...(same?.vus ? { vus: same.vus } : {}), ...(same?.statuts ? { statuts: same.statuts } : {}), id: same?.id ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: new Date().toISOString(), model, year, yearMin, kmMax: km || (form || typeof b['auto'] === 'boolean' ? null : same?.kmMax) || null, fuel, auto: crit.boite === 'a', crit,
    client: client ?? same?.client ?? null, gain: gain ?? same?.gain ?? null, looked: 0, notes: [], offers: [], ...(same?.hide ? { hide: same.hide } : {}) };
  // Même demande relancée : les voitures d'avant restent affichées pendant la recherche
  const sig = (o: Order) => JSON.stringify([o.model, o.year, o.yearMin, o.kmMax, o.fuel, o.client, o.gain, critOf(o)]); if (same && sig(same) === sig(order)) { order.offers = same.offers; if (same.bilan) order.bilan = same.bilan; }
  await change(l => { const i = l.findIndex(o => o.id === order.id); if (i >= 0) l.splice(i, 1); l.unshift(order); });
  return { order, done: launch(order, cfg) };
}
function launch(order: Order, cfg: FlipCfg, auto = false, vite = false): Promise<Order> {
  const done = search(order, cfg, vite).then(async r => {
    if (!auto) r.vus = [...new Set([...(r.vus ?? []), ...r.offers.map(seenKey)])].slice(-400);   // montrées tout de suite : pas redites plus tard
    // Écrit pendant la recherche (annonce cachée, réponse du client, recherche effacée) : on garde ce qu'il vient de faire
    await change(l => { const i = l.findIndex(o => o.id === r.id); if (i >= 0) { const h = l[i]!.hide, st = l[i]!.statuts; l[i] = { ...r, ...(st ? { statuts: st } : {}), ...(h ? { hide: h, offers: r.offers.filter(o => !h.includes(o.id)) } : {}) }; } }); return r;
  }).finally(() => running.delete(order.id));
  running.set(order.id, done); done.catch(() => {}); return done;
}
const seenKey = (o: Offer) => `${o.id}:${o.price}`;
/** Une voiture à lui dire tout de suite : assez de bénéfice, tout ce que le client exige (ou à confirmer), pas de doute. */
export const worth = (o: ReturnType<typeof show>, c: Order, cfg: FlipCfg): boolean => !o.presque && !['non', 'verifier'].includes(o.verdict.k) && !!o.est && o.est.profit >= (c.gain ?? cfg.minProfit) && !clientDoubt(o.est, o.km);
export interface News { c: Order; offers: Array<ReturnType<typeof show>>; baisses: string[] }
/** Passage automatique : ses clients en attente. plein = tout relire (4 fois par jour), sinon seulement les nouvelles annonces. Chaque voiture est dite une seule fois par prix. */
export async function ordersAuto(plein = true): Promise<News[]> {
  const cfg = await flipCfg(), out: News[] = [];
  for (const c of (await all()).filter(x => followed(x) && !running.has(x.id)).slice(0, AUTO_MAX)) {
    const r = await launch(c, cfg, true, !plein).catch(e => { console.warn('[flip] client', (e as Error).message); return null; }); if (!r) continue;
    const vus = new Set(r.vus ?? []), fresh = r.offers.map(o => show(o, cfg)).filter(o => worth(o, r, cfg) && !vus.has(seenKey(o))).slice(0, 3);
    if (!fresh.length) continue;
    out.push({ c: r, offers: fresh, baisses: fresh.filter(o => o.was).map(o => o.id) });
    await change(l => { const x = l.find(o => o.id === r.id); if (x) x.vus = [...new Set([...(x.vus ?? []), ...fresh.map(seenKey)])].slice(-400); });
  }
  return out;
}

const years = (c: Order): [number, number] => (c.year ? [c.year, c.year] : [c.yearMin ?? 1990, critOf(c).yearMax ?? new Date().getFullYear() + 1]);
type Why = { k: string; mou?: boolean };   // mou = petite différence, acceptable si c'est la seule
/** Ce qui ne va pas par rapport à la demande, et l'état de chaque option. Ce que l'annonce ne dit pas n'élimine jamais : c'est à demander. */
function check(a: Ad & { sure?: string[] }, c: Order, f?: Fiche): { bad: Why[]; has: Record<string, Has> } {
  const r = critOf(c), [y1, y2] = years(c), bad: Why[] = [], t = norm(`${a.title} ${f?.text ?? a.text ?? ''}`), add = (no: boolean, k: string, mou = false) => { if (no) bad.push(mou ? { k, mou } : { k }); };
  if (a.year) { add(a.year < y1, `Année ${a.year}`, a.year === y1 - 1); add(a.year > y2, `Année ${a.year}`, a.year === y2 + 1); } else add(true, 'Année inconnue');
  if (c.client) add(a.price > c.client, `${eur(a.price - c.client)} de trop`, a.price <= c.client * TOL_PRIX);
  if (c.kmMax && a.km) add(a.km > c.kmMax, `${kms(a.km)}`, a.km <= c.kmMax * TOL_KM);
  if (c.fuel && a.fuel) { const x = norm(a.fuel), hyb = /hybr|elec.*ess|ess.*elec|elec.*dies/.test(x); add(!(c.fuel === 'diesel' ? /dies/.test(x) && !hyb : c.fuel === 'hybride' ? hyb : c.fuel === 'electrique' ? /elec/.test(x) && !hyb : /ess|benz/.test(x) && !hyb), a.fuel); }
  if (r.boite) { const g = gear(f?.boite ?? a.boite), dit = boxOf(a, f), x = g ?? (dit === '?' ? undefined : dit); if (x && x !== r.boite) add(true, r.boite === 'a' ? 'Boîte manuelle' : 'Boîte automatique'); else if (dit === '?') add(true, 'Boîte à confirmer avec le vendeur', true); }
  if (r.couleurs.length && f?.couleur) add(!r.couleurs.some(k => COLORS[k]!.re.test(norm(f.couleur!))), `Couleur ${f.couleur.toLowerCase()}`, true);
  const body = norm(f?.caisse ?? a.caisse ?? ''); if (r.carros.length && body) add(!r.carros.some(k => BODIES[k]!.re.test(body)), `${f?.caisse ?? a.caisse}`);
  if (r.hp && f?.hp) add(f.hp < r.hp, `${f.hp} ch`, f.hp >= r.hp * 0.9); if (r.portes && r.portes >= 4 && f?.portes) add(f.portes < 4, `${f.portes} portes`);
  if (r.places && f?.places) add(f.places < r.places, `${f.places} places`); if (r.owners && f?.owners) add(f.owners > r.owners, `${f.owners} propriétaires avant`, f.owners === r.owners + 1);
  const norme = Number(f?.euro?.match(/euro\s*(\d)/i)?.[1]) || null; if (r.euro && norme) add(norme < r.euro, `Norme Euro ${norme}`);
  if (r.inter.length && f?.inter) add(!r.inter.some(k => INTER[k]!.re.test(norm(f.inter!))), `Intérieur ${f.inter.toLowerCase()}`, true);
  const mise = f?.since ?? a.jour; if (r.since && mise) { const j = Math.floor((Date.now() - Date.parse(mise)) / 86_400_000); add(j > r.since, `En ligne depuis ${j} jours`); }
  const pro = f?.pro ?? a.pro; if (r.vendeur && pro !== undefined) add(pro === (r.vendeur === 'P'), pro ? 'Vendue par un garage' : 'Vendue par un particulier');
  const d = r.dist ? roadKm(f, a.city) : null; if (r.dist && d != null) add(d > r.dist, `À ${d} km`, d <= r.dist * 1.3);
  if (r.lez) add(lezBanned(a, f?.euro, f?.lez) === true, 'Interdite à Bruxelles');
  if (r.finition && f) add(!new RegExp(norm(r.finition).replace(/[^a-z0-9]+/g, '[^a-z0-9]?')).test(`${t} ${norm((f.equip ?? []).join(' '))}`), `Pas « ${r.finition} »`, true);
  for (const w of norm(r.sans).split(/,|\bou\b/).map(x => x.trim()).filter(x => x.length > 2)) add(t.includes(w), `Dit « ${w} »`);
  const has = Object.fromEntries([...r.must, ...r.plus].map(id => [id, hasOption(id, a, f)])) as Record<string, Has>;
  for (const id of r.must) if (has[id] === 'non') add(true, `Sans ${optLabel(id).toLowerCase()}`, true);
  return { bad, has };
}
/** Étiquettes gardées sur l'annonce : options, correspondance sur 100, seule différence, et ce qu'il faut demander. */
function fit(a: Ad & { sure?: string[]; has?: Record<string, Has> }, c: Order, f?: Fiche): Pick<Offer, 'has' | 'match' | 'presque' | 'demander'> {
  const r = critOf(c), sure = [...(a.sure ?? []), ...Object.entries(a.has ?? {}).filter(([, v]) => v === 'oui').map(([k]) => k)], { bad, has } = check({ ...a, sure }, c, f), v = (x: Has) => (x === 'oui' ? 1 : x === '?' ? 0.5 : 0), w = r.must.length * 2 + r.plus.length + 4, s = 4 + r.must.reduce((z, i) => z + 2 * v(has[i]!), 0) + r.plus.reduce((z, i) => z + v(has[i]!), 0) - bad.length * 2;
  const ask = r.must.filter(i => has[i] === '?'); return { has, match: Math.max(0, Math.round(s / w * 100)), ...(bad[0] ? { presque: bad.map(x => x.k).join(', ') } : { presque: undefined }), ...(ask.length ? { demander: ask } : { demander: undefined }) } as Pick<Offer, 'has' | 'match' | 'presque' | 'demander'>;
}

async function search(c: Order, cfg0: FlipCfg, vite: boolean): Promise<Order> {
  const cfg = { ...cfg0, minProfit: c.gain ?? cfg0.minProfit }, own = await ownStats(), notes: string[] = [], g = gate(notes), r = critOf(c), [y1, y2] = years(c), models = [c.model, ...r.aussi.filter(m => slug(m) !== slug(c.model))], seen = new Map<string, Ad & { sure?: string[] }>(), allow = `${r.finition} ${r.carros.join(' ')}`;
  if (vite && !c.plein) vite = false;
  const take = (l: Ad[], opt?: string) => { for (const a of l) { const x: Ad & { sure?: string[] } = seen.get(a.id) ?? a; if (opt) x.sure = [...new Set([...(x.sure ?? []), opt])]; seen.set(a.id, x); } };
  const wide = { y1: y1 - 1, y2: y2 + 1, price: c.client ? c.client * TOL_PRIX : null }, strict = { ...wide, km: c.kmMax ? c.kmMax * TOL_KM : null, fuel: c.fuel, boite: r.boite, seller: r.vendeur, colors: r.couleurs, bodies: r.carros, hp: r.hp, doors: r.portes, mot: r.finition, seats: r.places, owners: r.owners, euro: r.euro, inter: r.inter, since: r.since };
  const narrow = !!(c.kmMax || c.fuel || r.boite || r.vendeur || r.couleurs.length || r.carros.length || r.hp || r.portes || r.finition || r.places || r.owners || r.euro || r.inter.length || r.since), opts = [...r.must, ...r.plus].map(optOf).filter(o => !!o && (o.as.length || o.id === 'cuir'));
  let total = 0;
  await Promise.all([
    (async () => { for (const m of models) {
      if (vite) { const x = await asList(g, m, strict, allow); if (x) { take(x.l); await keepComps(m, x.l); } continue; }
      for (let p = 1; p <= 4; p++) { const x = await asList(g, m, { ...wide, page: p }, allow); if (!x) break; if (p === 1) total += x.total; take(x.l); if (!x.more) break; }
      if (narrow) for (let p = 1; p <= 3; p++) { const x = await asList(g, m, { ...strict, page: p }, allow); if (!x) break; take(x.l); if (!x.more) break; }
      // Une page par option : le site dit lui-même quelles voitures l'ont
      for (const o of opts.slice(0, 8)) for (const eq of o!.id === 'cuir' ? [undefined] : o!.as.slice(0, 3)) { const x = await asList(g, m, { ...strict, ...(eq ? { eq: [eq] } : { uph: true }) }, allow); if (x?.total) take(x.l, o!.id); }
    } })(),
    (async () => { for (const m of models) {
      const q = { fuel: c.fuel, boite: r.boite };
      for (let p = 1; p <= (vite ? 1 : 4); p++) { const x = await emList(g, m, { ...q, page: p }, allow); if (!x) break; take(x.l); await keepComps(m, x.l); if (!x.more) break; }
      if (!vite && y2 - y1 <= 4) for (let y = y1; y <= y2; y++) for (let p = 1; p <= 2; p++) { const x = await emList(g, m, { ...q, mot: String(y), page: p }, allow); if (!x) break; take(x.l); await keepComps(m, x.l); if (!x.more) break; }
    } })(),
  ]);
  if (!g.pages) return { ...c, notes: notes.length ? notes : ['Les deux sites n\'ont pas répondu. Je réessaie au prochain passage.'], doneAt: new Date().toISOString() };   // rien lu : les annonces d'avant restent
  const hide = new Set(c.hide ?? []), uniq = [...seen.values()].filter(a => a.price >= 500 && !hide.has(a.id) && !redFlags(a.text ?? a.title).length), before = new Map(c.offers.map(o => [o.id, o])), conn = new Set(c.connus ?? []), kk = (a: { id: string; price: number }) => `${a.id}:${a.price}`;
  // Tri : tout bon, ou une seule petite différence (« presque ça »). Le reste est compté, pour dire quel critère bloque.
  const rated = uniq.map(a => ({ a, ...check(a, c) })), pass = (b: Why[]) => !b.length || (b.length === 1 && !!b[0]!.mou), cand = rated.filter(x => pass(x.bad) && !(vite && (conn.has(kk(x.a)) || before.get(x.a.id)?.price === x.a.price)));
  for (const b of new Set((await Promise.all(cand.map(async x => (await staleBlocks(x.a.model, x.a.year!)).map(z => `${x.a.model}|${z}`)))).flat().slice(0, 400))) { const [m, z] = b.split('|') as [string, string]; await loadBlock(g, m, Number(z)); }
  await saveComps();
  const cmp = new Map<string, Comp[]>(); for (const { a } of rated) { const k = `${a.model}|${a.year}`; if (a.year && !cmp.has(k)) cmp.set(k, await compsAt(a.model, a.year)); } const comps = (a: Ad) => cmp.get(`${a.model}|${a.year}`) ?? [];
  // Classement réaliste : une voiture fatiguée ne se vendra pas au prix maximum du client, même si l'écart paraît énorme
  const gainOf = (x: { est: Offer['est'] }) => { const e = x.est; return !e ? -99_999 : e.client && e.marche ? e.profit - Math.max(0, e.client - Math.round(e.marche * 1.15)) : e.profit; };
  const score = (x: { est: Offer['est']; match?: number; presque?: string }) => gainOf(x) + (x.match ?? 0) * (r.must.length ? 60 : 25) - (x.presque ? 3000 : 0);
  const first = cand.map(x => ({ ...x, ...fit(x.a, c), r: judge(x.a, comps(x.a), cfg, own, undefined, undefined, c.client ?? undefined) })).sort((x, y) => score({ ...y.r, ...y }) - score({ ...x.r, ...x }) || x.a.price - y.a.price);
  let read = 0, deep = 0; const offers: Offer[] = [], dup = new Map<string, Offer>();
  for (const { a, r: r0 } of first) {
    const k = `${a.year}|${a.km}|${a.price}`, twin = a.km ? dup.get(k) : undefined; if (twin) { if (twin.site !== a.site) twin.aussi = a.url; continue; }
    const old = before.get(a.id); let j = r0, fiche = old?.fiche?.v === 2 ? old.fiche : undefined, rep = old?.rep, checked = !!fiche && !!old?.checked;
    if (!checked && read < (vite ? 10 : MAX_READ) && !g.down.has(a.site) && (!j.est || j.est.max >= a.price * 0.85)) {
      read++; const t = await g.get(a.site, async () => ({ x: await readAd(a.site, a.url) }));
      if (t) { if (!t.x) continue; fiche = t.x.fiche; checked = true; rep = undefined; }
    }
    if (fiche) {
      if (fiche.pro !== undefined) { a.pro = fiche.pro; a.priv = !fiche.pro; } if (fiche.boite) a.boite = fiche.boite;
      if (!pass(check(a, c, fiche).bad)) continue;
      j = judge(a, comps(a), cfg, own, fiche, rep, c.client ?? undefined);
      if (!rep && !j.flags.length) { rep = await readReport(a, fiche, 0, deep++ < (vite ? 1 : MAX_AI) ? 'recherche' : 'simple'); j = judge(a, comps(a), cfg, own, fiche, rep, c.client ?? undefined); }
    }
    const { text: _t, opts: _o, sure: _s, ...rest } = a, hist = old && old.price !== a.price ? [...(old.hist ?? [{ d: old.seenAt.slice(0, 10), p: old.price }]), { d: new Date().toISOString().slice(0, 10), p: a.price }].slice(-8) : old?.hist;
    const o: Offer = { ...rest, ...j, ...fit(a, c, fiche), ...(hist ? { hist } : {}), ...(old && old.price > a.price ? { was: old.price } : old?.was && old.was > a.price ? { was: old.was } : {}), seenAt: old?.seenAt ?? new Date().toISOString(), checked, ...(fiche ? { fiche: slim(fiche) } : {}), ...(rep ? { rep } : {}), ...(c.client ? { client: c.client } : {}), gain: cfg.minProfit };
    offers.push(o); if (a.km) dup.set(k, o); if (offers.length >= KEEP + 10) break;
  }
  const mine = new Set(offers.map(o => o.id)), neuves = offers.filter(o => !before.has(o.id)).length;
  if (vite) for (const o of c.offers) if (!mine.has(o.id)) offers.push(o);
  const list = offers.sort((x, y) => Number(!!x.est && !!clientDoubt(x.est, x.km)) - Number(!!y.est && !!clientDoubt(y.est, y.km)) || score(y) - score(x)).slice(0, KEEP), at = new Date().toISOString();
  return { ...c, offers: list, looked: vite ? c.looked : Math.max(uniq.length, total), notes, doneAt: at, neuves, connus: [...new Set([...rated.map(x => kk(x.a)), ...(c.connus ?? [])])].slice(0, 700), ...(vite ? {} : { plein: at, bilan: summary(c, rated, comps, cfg, list) }) };
}
/** Pourquoi si peu de voitures ? Et combien faudrait-il que le client paie ? */
function summary(c: Order, rated: Array<{ a: Ad; bad: Why[] }>, comps: (a: Ad) => Comp[], cfg: FlipCfg, offers: Offer[]): Bilan {
  const seul = new Map<string, number>(), name = (k: string) => (/^Année/.test(k) ? 'L\'année' : /de trop$/.test(k) ? 'Le prix' : /km$/.test(k) && !/^À/.test(k) ? 'Les kilomètres' : /^À \d/.test(k) ? 'La distance' : /^Boîte/.test(k) ? 'La boîte' : /^Couleur/.test(k) ? 'La couleur' : /^Sans /.test(k) ? `L'option ${k.slice(5)}` : /^Vendue/.test(k) ? 'Le type de vendeur' : /ch$/.test(k) ? 'La puissance' : /^Pas «/.test(k) ? 'La finition' : /^Interdite/.test(k) ? 'Bruxelles' : /places$/.test(k) ? 'Le nombre de places' : /propriétaires avant$/.test(k) ? 'Les propriétaires' : /^Norme/.test(k) ? 'La norme Euro' : /^Intérieur/.test(k) ? 'L\'intérieur' : /^En ligne/.test(k) ? 'La date de l\'annonce' : /ess|dies|elec|hybr/i.test(k) ? 'Le carburant' : 'Un autre critère');
  for (const x of rated) if (x.bad.length === 1) { const k = name(x.bad[0]!.k); seul.set(k, (seul.get(k) ?? 0) + 1); }
  const good = rated.filter(x => !x.bad.length), [y1, y2] = years(c), y = Math.round((Math.max(y1, y2 - 12) + Math.min(y2, new Date().getFullYear())) / 2), km = median(rated.filter(x => x.a.km).map(x => x.a.km!)), ref = rated.find(x => x.a.year === y)?.a ?? rated[0]?.a, b = critOf(c).boite;
  const m = ref && km ? marketPrice({ year: y, km: c.kmMax ? Math.min(km, c.kmMax) : km, fuel: c.fuel, ...(b ? { b } : {}) }, comps({ ...ref, year: y })) : null;
  // Budget utile : celui qui laisserait son bénéfice sur une voiture de prix moyen parmi celles qui collent (au moins 5)
  const pool = rated.filter(x => x.bad.every(z => /de trop$/.test(z.k))).map(x => x.a.price).sort((p, q) => p - q), f = median(offers.filter(o => o.est).map(o => o.est!.frais + o.est!.rep.mid)) || 450, want = pool.length >= 5 ? Math.ceil((pool[Math.floor(pool.length * 0.4)]! * 0.97 + f + cfg.minProfit) / 100) * 100 : null;
  return { total: rated.length, ok: good.length, seul: [...seul].map(([k, n]) => ({ k, n })).sort((p, q) => q.n - p.n).slice(0, 4), marche: m ? Math.round(m.prix / 50) * 50 : null, conseil: want && c.client && want > c.client * 1.02 ? want : null };
}

export const title = (c: Order) => { const r = critOf(c), [a, b] = [c.yearMin, r.yearMax]; return `${c.model}${c.year ? ` ${c.year}` : a && b ? ` ${a} à ${b}` : a ? ` à partir de ${a}` : b ? ` jusqu'à ${b}` : ''}${r.finition ? ` ${r.finition}` : ''}${c.fuel ? `, ${c.fuel === 'electrique' ? 'électrique' : c.fuel}` : ''}${r.boite === 'a' ? ', automatique' : r.boite === 'm' ? ', manuelle' : ''}${c.kmMax ? `, ${kms(c.kmMax)} maximum` : ''}`; };
const optLine = (o: Offer): string => { const h = Object.entries(o.has ?? {}); return h.length ? `\n  ${h.map(([k, v]) => `${v === 'oui' ? '✅' : v === 'non' ? '❌' : '❓'} ${optLabel(k)}`).join('  ')}` : ''; };
export function orderText(c: Order, cfg: FlipCfg): string {
  const r = critOf(c), l = c.offers.map(o => show(o, cfg)), exact = l.filter(o => !o.presque), good = exact.filter(o => o.good), mid = exact.filter(o => !o.good && o.verdict.k !== 'non'), almost = l.filter(o => o.presque && o.verdict.k !== 'non'), gain = c.gain ?? cfg.minProfit, L = [`🔎 ${title(c)}${c.client ? ` : ton client paie ${eur(c.client)} maximum` : ''}`, ...(r.must.length ? [`Il veut : ${r.must.map(optLabel).join(', ')}`] : []), ...(r.plus.length ? [`En plus si possible : ${r.plus.map(optLabel).join(', ')}`] : []), ...c.notes], show1 = (o: Offer) => `${line(o)}${optLine(o)}`;
  const best = [...l].filter(o => o.est?.client).sort((a, b) => b.est!.max - a.est!.max), hi = best[0]?.est!.max, lo = best.at(-1)?.est!.max, b = c.bilan;
  if (hi != null) L.push(`💶 Toi, ne paie pas plus de ${lo !== hi ? `${eur(lo!)} à ${eur(hi)} selon la voiture` : eur(hi)}, pour garder ${eur(gain)} une fois les frais payés.`);
  L.push(`${c.looked} annonce(s) de ce modèle regardée(s)${b ? `, ${b.ok} avec tous ses critères` : ''}.`);
  if (good.length) L.push('', `✅ À aller voir (${good.length}) :`, ...good.slice(0, 4).map(o => `• ${show1(o)}`));
  if (mid.length && good.length < 4) L.push('', '🤝 À négocier ou à vérifier :', ...mid.slice(0, good.length ? 2 : 4).map(o => `• ${o.verdict.titre}. ${show1(o)}`));
  if (almost.length && good.length + mid.length < 3) L.push('', '≈ Presque ça :', ...almost.slice(0, 3).map(o => `• ${o.presque}. ${show1(o)}`));
  if (!good.length && !mid.length && !almost.length) L.push('', l.length ? `Aucune ne te laisse ${eur(gain)}. Les plus proches :` : c.client ? 'Aucune annonce à ce prix en ce moment.' : 'Aucune annonce trouvée. Vérifie la marque, le modèle et l\'année.', ...l.slice(0, 3).map(o => `• ${o.verdict.titre}. ${show1(o)}`));
  if (b?.conseil) L.push('', `💡 Avec ${eur(c.client!)}, le choix est petit. À ≈ ${eur(b.conseil)}, tu aurais plusieurs voitures et ton bénéfice.`);
  if (b && good.length + mid.length < 3 && b.seul[0] && b.seul[0].n >= 3) L.push(`Ce qui bloque le plus : ${b.seul.slice(0, 2).map(x => `${x.k.toLowerCase()} (${x.n} voitures de plus sans ça)`).join(', ')}.`);
  const top1 = good[0] ?? mid[0], kit = top1 && clientKit(top1, c); if (kit) L.push('', `🔐 Acompte à demander au client avant d'acheter la première : ${eur(kit.acompte)}.${kit.perte ? ` S'il se désiste, tu perdrais environ ${eur(kit.perte)} en la revendant vite.` : ''}`);
  if (top1?.demander?.length) L.push(`❓ À demander au vendeur : ${top1.demander.map(optLabel).join(', ')}.`);
  L.push('', c.client ? `Va voir la voiture avant de payer. Le message prêt pour ton client est dans l'app, page Achat-revente.${followed(c) && cfg.alerts && !inAssociateContext() ? ' Je cherche les nouvelles toutes les 30 minutes en journée et je t\'envoie un message dès qu\'une colle.' : ''}` : '❓ Combien ton client te paie au maximum ? Dis-le-moi et je calcule ce que tu peux payer. Pour l\'instant je compte sur le prix du marché.');
  return L.join('\n');
}

/** 20/12 : réponse promise sur Telegram, pas encore envoyée. Un redémarrage du serveur pendant les 2-3 minutes la perdait sans un mot. */
const DUE = `${K}:promis`;
type Due = { id: string; at: string };
const due = (f: (l: Due[]) => Due[]) => kvJson<Due[]>(DUE, []).then(l => kvPut(DUE, f(l).slice(-10), 86_400)).catch(e => console.warn('[flip] promis', (e as Error).message));
async function answer(order: Order, done: Promise<Order>, cfg: FlipCfg): Promise<void> {
  const { tg } = await import('./ai-util.js');
  const text = await done.then(x => orderText(x, cfg), () => `❌ La recherche ${title(order)} n'a pas marché. Redemande-la-moi dans quelques minutes.`);
  await tg(text); console.log(`[flip] résultat envoyé : ${title(order)}`);
  await due(l => l.filter(x => x.id !== order.id));
}
/** Au démarrage : les recherches promises et restées sans réponse (5 min à 6 h) repartent et il reçoit le résultat. */
export async function resumeDue(): Promise<number> {
  const age = (d: Due) => Date.now() - Date.parse(d.at), l = (await kvJson<Due[]>(DUE, [])).filter(d => age(d) > 5 * 60_000 && age(d) < 6 * 3_600_000); if (!l.length) return 0;
  const cfg = await flipCfg(), mine = await all('kouider'); let n = 0;
  for (const d of l) { const o = mine.find(x => x.id === d.id); if (!o) { await due(x => x.filter(y => y.id !== d.id)); continue; } if (running.has(o.id)) continue; n++; await answer(o, launch(o, cfg), cfg).catch(e => console.warn('[flip] reprise', (e as Error).message)); }
  return n;
}

export async function orderTool(i: Record<string, unknown>): Promise<string> {
  const { order, done } = await orderStart(i), cfg = await flipCfg(), r = await Promise.race([done, new Promise<null>(x => setTimeout(() => x(null), 8_000))]);
  if (r) return orderText(r, cfg);
  if (inAssociateContext()) return `Je cherche ${title(order)}. Le résultat arrive dans l'app, page Achat-revente, dans 2 à 3 minutes.`;
  await due(l => [...l.filter(x => x.id !== order.id), { id: order.id, at: new Date().toISOString() }]);
  void answer(order, done, cfg).catch(e => console.warn('[flip] réponse', (e as Error).message));
  const m = critOf(order).must; return `Je cherche ${title(order)}${m.length ? ` avec ${m.map(x => optLabel(x).toLowerCase()).join(', ')}` : ''}${order.client ? `, client à ${eur(order.client)} maximum` : ''}. Le résultat arrive sur Telegram dans 2 à 3 minutes.${order.client ? '' : ' Demande-lui aussi combien son client paie au maximum.'}`;
}
export { askOptions };
