// RECHERCHE POUR UN CLIENT (19/12/2026, Kouider : « je dois pouvoir lui donner le prix que le client va me payer, par exemple 12k maximum »).
// Avant : « cherche une Audi A3 2017 » relançait la recherche générale de petites voitures, sans A3 et avec un budget de 4 000 €.
// Ici : UNE voiture précise sur les deux sites. Prix du client connu → revente = ce prix, et on calcule ce que Kouider peut payer au maximum.
// Mêmes règles que flip.ts : pages permises seulement, une à la fois par site, refus = on s'arrête et on le dit.
import { inAssociateContext } from '../auth/associate.js';
import { kvJson, kvPut } from './ai-util.js';
import { clientDoubt, gear, redFlags, slug, type Ad, type FlipCfg } from './flip-core.js';
import { Blocked, FlipError, compsFor, eur, flipCfg, judge, kms, line, me, nextData, ownStats, page, parseAS, parseEM, readAd, show, slim, type Offer } from './flip.js';
import { readReport } from './flip-read.js';

const PAUSE = 1300, MAX_READ = 14, MAX_AI = 2, KEEP = 25, TTL = 60 * 86_400;
export interface Order { id: string; at: string; model: string; year: number | null; yearMin: number | null; kmMax: number | null; fuel: string; auto: boolean; client: number | null; gain: number | null; doneAt?: string; looked: number; notes: string[]; offers: Offer[]; hide?: string[] }

/** « 12k », « 12 000 € », 12000 → 12000. Vide ou illisible → undefined. */
export function euros(v: unknown): number | undefined {
  const t = String(v ?? '').toLowerCase().replace(/[\s\u00a0\u202f€]|euros?/g, ''), m = t.match(/^(\d+(?:[.,]\d{1,2})?)k(\d{0,3})$/);
  if (m) return Math.round(Number(m[1]!.replace(',', '.')) * 1000) + (m[2] ? Number(m[2].padEnd(3, '0')) : 0);
  const n = Number(/^\d{1,3}(?:\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t.replace(',', '.'));
  return t && Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}
const BRAND: Array<[RegExp, string]> = [[/^(?:vw|volkswagen)\b/i, 'Volkswagen'], [/^mercedes(?:[ -]benz)?\b/i, 'Mercedes-Benz'], [/^alfa[ -]romeo\b/i, 'Alfa-Romeo'], [/^land[ -]rover\b/i, 'Land-Rover'], [/^ds[ -]automobiles\b/i, 'DS-Automobiles']];
/** « Audi a3 2017 » → modèle et année séparés. */
export function readModel(raw: unknown): { model: string; year: number | null } {
  let t = String(raw ?? '').replace(/\s+/g, ' ').trim(); const y = [...t.matchAll(/\b(?:19[89]\d|20[0-4]\d)\b/g)].at(-1);
  const rest = y ? `${t.slice(0, y.index)} ${t.slice(y.index + 4)}`.replace(/\s+/g, ' ').trim() : t, keep = !!y && rest.split(' ').length >= 2; if (keep) t = rest;   // « Peugeot 2008 » : le nom du modèle, pas l'année
  for (const [r, b] of BRAND) t = t.replace(r, b);
  return { model: t.slice(0, 40).split(' ').map(w => (/^[a-z]/.test(w) ? (/\d/.test(w) ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1)) : w)).join(' '), year: keep ? Number(y![0]) : null };
}

const key = (who = me()) => `${K}:${who}`, K = 'flip:cmd';   // chacun les siennes : l'associé ne voit pas les clients de Kouider
const all = (who = me()) => kvJson<Order[]>(key(who), []);
let chain: Promise<unknown> = Promise.resolve();
const change = <T>(f: (l: Order[]) => T): Promise<T> => { const who = me(), p = chain.then(async () => { const l = await all(who), r = f(l); await kvPut(key(who), l.slice(0, 8), TTL); return r; }); chain = p.catch(() => {}); return p; };
const running = new Map<string, Promise<Order>>();

export const orderOffer = async (id: string, order?: string): Promise<Offer | undefined> => (await all()).filter(o => !order || o.id === order).flatMap(o => o.offers).find(o => o.id === id);
export const saveOrderOffer = (o: Offer, order?: string): Promise<void> => change(l => { for (const c of l) if (!order || c.id === order) c.offers = c.offers.map(x => (x.id === o.id ? o : x)); });
export const orderDel = (id: string): Promise<void> => change(l => { const i = l.findIndex(o => o.id === id); if (i >= 0) l.splice(i, 1); });
export const orderHide = (order: string, id: string): Promise<void> => change(l => { const c = l.find(o => o.id === order); if (c) { c.hide = [...(c.hide ?? []), id].slice(-100); c.offers = c.offers.filter(o => o.id !== id); } });
export async function orderView(cfg: FlipCfg, taken: Set<string | undefined>) {
  return (await all()).map(c => ({ ...c, scanning: running.has(c.id), offers: c.offers.filter(o => !taken.has(o.url)).map(o => ({ ...show(o, cfg), order: c.id })) }));
}

/** Crée la demande (ou complète la même voiture), puis cherche en fond. */
export async function orderStart(b: Record<string, unknown>): Promise<{ order: Order; done: Promise<Order> }> {
  const cfg = await flipCfg(), said = readModel(b['model'] ?? b['voiture']), prev = await all(), last = !said.model ? prev.find(o => o.id === b['id']) ?? prev[0] : undefined;
  if (!said.model && !last) throw new FlipError('Quelle voiture cherche ton client ? Donne la marque, le modèle et l\'année.');
  const model = last?.model ?? cfg.models.find(m => slug(m) === slug(said.model)) ?? said.model;
  if (model.split(' ').length < 2) throw new FlipError(`« ${model} » : donne la marque et le modèle, par exemple « Audi A3 ».`);
  const client = euros(b['client'] ?? b['prix_client']), gain = euros(b['gain'] ?? b['benefice_min']), km = euros(b['km'] ?? b['km_max']), d = String(b['fuel'] ?? b['detail'] ?? ''), now = new Date().getFullYear();
  if (client != null && (client < 500 || client > 200_000)) throw new FlipError('Prix du client : écris le montant complet, par exemple 12 000.');
  const year = Number(b['year'] || b['annee']) || said.year || last?.year || null, yearMin = Number(b['annee_min']) || last?.yearMin || null;
  for (const y of [year, yearMin]) if (y && (y < 1990 || y > now + 1)) throw new FlipError('Cette année n\'est pas bonne. Écris par exemple 2017.');
  const same = last ?? prev.find(o => slug(o.model) === slug(model) && o.year === year), fuel = /dies/i.test(d) ? 'diesel' : /hybr/i.test(d) ? 'hybride' : /essen/i.test(d) ? 'essence' : typeof b['auto'] === 'boolean' ? '' : same?.fuel ?? '';   // « auto » envoyé = formulaire de l'app, complet : un choix vidé est vraiment vidé
  const cur = same && running.get(same.id); if (cur) await cur.catch(() => {});   // prix donné pendant la recherche : on attend, puis on refait avec lui
  const order: Order = { id: same?.id ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: new Date().toISOString(), model, year, yearMin: year ? null : yearMin, kmMax: km || (typeof b['auto'] === 'boolean' ? null : same?.kmMax) || null, fuel, auto: typeof b['auto'] === 'boolean' ? b['auto'] : /automat/i.test(d) || !!same?.auto,
    client: client ?? same?.client ?? null, gain: gain ?? same?.gain ?? null, looked: 0, notes: [], offers: [], ...(same?.hide ? { hide: same.hide } : {}) };
  await change(l => { const i = l.findIndex(o => o.id === order.id); if (i >= 0) l.splice(i, 1); l.unshift(order); });
  const done = search(order, cfg).then(async r => { await change(l => { const i = l.findIndex(o => o.id === r.id); if (i >= 0) l[i] = { ...r, ...(l[i]!.hide ? { hide: l[i]!.hide } : {}) }; }); return r; }).finally(() => running.delete(order.id));
  running.set(order.id, done); done.catch(() => {});
  return { order, done };
}

async function search(c: Order, cfg0: FlipCfg): Promise<Order> {
  const cfg = { ...cfg0, minProfit: c.gain ?? cfg0.minProfit }, own = await ownStats(), notes: string[] = [], ads: Ad[] = [], down = new Set<string>(), last: Record<string, number> = {}, [br, ...mo] = c.model.split(' ');
  const get = async <T>(site: Ad['site'], f: () => Promise<T>): Promise<T | null> => {
    if (down.has(site)) return null;
    const w = (last[site] ?? 0) + PAUSE - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); last[site] = Date.now();
    try { return await f(); } catch (e) { if (e instanceof Blocked) { down.add(site); notes.push(`${site === 'autoscout24' ? 'AutoScout24' : '2ememain'} a refusé la recherche cette fois-ci.`); } else { console.warn(`[flip] client ${site}`, (e as Error).message); } return null; }
  };
  const base = `https://www.autoscout24.be/fr/lst/${slug(br!)}/${slug(mo.join(' '))}${c.year ? `/re_${c.year}` : ''}`, top = c.client ?? null;
  // 20 annonces par page : plusieurs plafonds de prix pour en voir plus, sans les adresses interdites
  const as = top ? [1, 0.9, 0.8].map(x => `${base}/pr_${Math.round(top * x / 100) * 100}`) : [base];
  const q = encodeURIComponent(`${c.model.replace(/-/g, ' ')}${c.year ? ` ${c.year}` : ''}`.toLowerCase()).replace(/%20/g, '+');
  let pages = 0;
  await Promise.all([
    (async () => { for (const u of as) { const h = await get('autoscout24', () => page(u)); if (h) { pages++; ads.push(...parseAS(nextData(h), c.model)); } } })(),
    (async () => { for (const p of ['', 'p/2/']) { const h = await get('2ememain', () => page(`https://www.2ememain.be/l/autos/q/${q}/${p}`)); if (h) { pages++; ads.push(...parseEM(nextData(h), c.model)); } } })(),
  ]);
  const uniq = [...new Map(ads.map(a => [a.id, a])).values()].filter(a => (c.year ? a.year === c.year : a.year != null && a.year >= (c.yearMin ?? 0)) && a.price >= 500), hide = new Set(c.hide ?? []);
  if (!pages && !notes.length) notes.push('Les deux sites n\'ont pas répondu. Relance dans quelques minutes.');
  const fits = (a: Ad) => !hide.has(a.id) && (!c.kmMax || (a.km ?? 0) <= c.kmMax) && (!c.fuel || (c.fuel === 'diesel' ? /dies/i : c.fuel === 'hybride' ? /hybr|elec.*ess/i : /ess|benz/i).test(a.fuel) && !(c.fuel === 'essence' && /elec|hybr/i.test(a.fuel))) && !(c.auto && gear(a.boite) === 'm') && (!top || a.price <= top);
  const cand = uniq.filter(a => fits(a) && !redFlags(a.text ?? a.title).length), cmp = new Map<number, Awaited<ReturnType<typeof compsFor>>>();
  for (const y of new Set(cand.map(a => a.year!).sort((a, b) => cand.filter(x => x.year === b).length - cand.filter(x => x.year === a).length).slice(0, c.year ? 1 : 60))) { if (cmp.size >= 4) break; cmp.set(y, down.has('autoscout24') ? [] : await compsFor({ model: c.model, year: y })); }
  const comps = (a: Ad) => cmp.get(a.year!) ?? [];
  // Classement réaliste : une voiture fatiguée ne se vendra pas au prix maximum du client, même si l'écart paraît énorme
  const score = (r: { est: Offer['est'] }) => { const e = r.est; return !e ? -99_999 : e.client && e.marche ? e.profit - Math.max(0, e.client - Math.round(e.marche * 1.15)) : e.profit; };
  const ranked = cand.map(a => ({ a, r: judge(a, comps(a), cfg, own, undefined, undefined, c.client ?? undefined) })).sort((x, y) => score(y.r) - score(x.r) || x.a.price - y.a.price);
  let read = 0, deep = 0; const offers: Offer[] = [], dup = new Map<string, Offer>();
  for (const { a, r: r0 } of ranked) {
    const k = `${a.year}|${a.km}|${a.price}`, twin = a.km ? dup.get(k) : undefined; if (twin) { if (twin.site !== a.site) twin.aussi = a.url; continue; }
    let r = r0, fiche: Offer['fiche'], rep: Offer['rep'], checked = false;
    if (read < MAX_READ && !down.has(a.site) && (!r.est || r.est.max >= a.price * 0.88)) {
      read++; const t = await get(a.site, async () => ({ x: await readAd(a.site, a.url) }));
      if (t) { if (!t.x) continue; fiche = t.x.fiche; checked = true; if (fiche.pro !== undefined) { a.pro = fiche.pro; a.priv = !fiche.pro; } if (fiche.boite) a.boite = fiche.boite; if (c.auto && gear(a.boite) === 'm') continue;
        r = judge(a, comps(a), cfg, own, fiche, undefined, c.client ?? undefined);
        if (!r.flags.length) { rep = await readReport(a, fiche, 0, deep++ < MAX_AI ? 'recherche' : 'simple'); r = judge(a, comps(a), cfg, own, fiche, rep, c.client ?? undefined); } }
    }
    const { text: _t, ...rest } = a, o: Offer = { ...rest, ...r, seenAt: new Date().toISOString(), checked, ...(fiche ? { fiche: slim(fiche) } : {}), ...(rep ? { rep } : {}), ...(c.client ? { client: c.client } : {}), gain: cfg.minProfit };
    offers.push(o); if (a.km) dup.set(k, o); if (offers.length >= KEEP) break;
  }
  return { ...c, offers: offers.sort((x, y) => Number(!!x.est && !!clientDoubt(x.est, x.km)) - Number(!!y.est && !!clientDoubt(y.est, y.km)) || score(y) - score(x)), looked: uniq.length, notes, doneAt: new Date().toISOString() };
}

const title = (c: Order) => `${c.model}${c.year ? ` ${c.year}` : c.yearMin ? ` à partir de ${c.yearMin}` : ''}${c.fuel ? `, ${c.fuel}` : ''}${c.auto ? ', automatique' : ''}${c.kmMax ? `, ${kms(c.kmMax)} maximum` : ''}`;
export function orderText(c: Order, cfg: FlipCfg): string {
  const l = c.offers.map(o => show(o, cfg)), good = l.filter(o => o.good), mid = l.filter(o => !o.good && o.verdict.k !== 'non'), gain = c.gain ?? cfg.minProfit, L = [`🔎 ${title(c)}${c.client ? ` : ton client paie ${eur(c.client)} maximum` : ''}`, ...c.notes];
  const best = [...l].filter(o => o.est?.client).sort((a, b) => b.est!.max - a.est!.max), hi = best[0]?.est!.max, lo = best.at(-1)?.est!.max;
  if (hi != null) L.push(`💶 Toi, ne paie pas plus de ${lo !== hi ? `${eur(lo!)} à ${eur(hi)} selon la voiture` : eur(hi)}, pour garder ${eur(gain)} une fois les frais payés.`);
  L.push(`${c.looked} annonce(s) de ce modèle regardée(s).`);
  if (good.length) L.push('', `✅ À aller voir (${good.length}) :`, ...good.slice(0, 4).map(o => `• ${line(o)}`));
  if (mid.length && good.length < 4) L.push('', '🤝 À négocier ou à vérifier :', ...mid.slice(0, good.length ? 2 : 4).map(o => `• ${o.verdict.titre}. ${line(o)}`));
  if (!good.length && !mid.length) L.push('', l.length ? `Aucune ne te laisse ${eur(gain)}. Les plus proches :` : c.client ? 'Aucune annonce à ce prix en ce moment.' : 'Aucune annonce trouvée. Vérifie la marque, le modèle et l\'année.', ...l.slice(0, 3).map(o => `• ${o.verdict.titre}. ${line(o)}`));
  L.push('', c.client ? 'Va voir la voiture avant de payer, et demande un acompte au client avant de l\'acheter. Tout est dans l\'app, page Achat-revente.' : '❓ Combien ton client te paie au maximum ? Dis-le-moi et je calcule ce que tu peux payer. Pour l\'instant je compte sur le prix du marché.');
  return L.join('\n');
}

export async function orderTool(i: Record<string, unknown>): Promise<string> {
  const { order, done } = await orderStart(i), cfg = await flipCfg(), r = await Promise.race([done, new Promise<null>(x => setTimeout(() => x(null), 45_000))]);
  if (r) return orderText(r, cfg);
  if (inAssociateContext()) return `Je cherche ${title(order)}. Le résultat arrive dans l'app, page Achat-revente, dans 1 à 2 minutes.`;
  const { tg } = await import('./ai-util.js');
  done.then(x => tg(orderText(x, cfg)), () => tg(`❌ La recherche ${title(order)} n'a pas marché. Redemande-la-moi dans quelques minutes.`)).catch(() => {});
  return `Je cherche ${title(order)}${order.client ? `, client à ${eur(order.client)} maximum` : ''}. Le résultat arrive sur Telegram dans 1 à 2 minutes.${order.client ? '' : ' Demande-lui aussi combien son client paie au maximum.'}`;
}
