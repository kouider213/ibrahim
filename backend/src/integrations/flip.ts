// ACHAT-REVENTE AUTO (18/12/2026, Kouider : « rajoute des trucs pour l'achat-revente de voitures avec Karim, et que Dzaryx cherche sur
// AutoScout et 2ememain des voitures pas chères à revendre »).
// - 4 passages par jour : pages publiques des deux sites, uniquement celles que leur robots.txt autorise (jamais /lrp/api/search ni /lst?…),
//   une page à la fois avec une pause. Site qui refuse = on s'arrête et on le dit, jamais de contournement.
// - Rien n'est acheté, réservé ni envoyé à un vendeur. Aucun nom ni numéro de vendeur gardé.
// - Nouvelles affaires rangées dans le message groupé (digest), jamais un message de plus.
import { sectionOpen } from '../auth/assoc-scope.js';
import { kvJson, kvPut } from './ai-util.js';
import { assocActive, assocName, inAssociateContext } from '../auth/associate.js';
import { CHECKS, DEFAULT_CFG, ETAPES, cautions, cleanKm, dealMath, estimate, firstOffer, gear, median, redFlags, sameModel, sellerMessages, slug, verdict, type Ad, type Comp, type Est, type Etat, type FlipCfg, type FlipDeal, type Who } from './flip-core.js';
import { REPAIRS, costLines, lezBanned, roadKm, sumCosts, type Fiche, type Report } from './flip-cost.js';
import { priceSteps, proView, readCarPass, strengths, weakPoints } from './flip-signals.js';
import { ficheAS, ficheEM, readReport } from './flip-read.js';

const K = { cfg: 'flip:cfg', ads: 'flip:ads', cmp: 'flip:cmp', seen: 'flip:seen', hide: 'flip:hide', deals: 'flip:deals', top: 'flip:top', links: 'flip:links', sold: 'flip:sold', cmd: 'flip:cmd' };
const AS = 'https://www.autoscout24.be', EM = 'https://www.2ememain.be';
const PAUSE = 1300, CMP_DAYS = 4, MAX_CMP = 90, MAX_READ = 30, MAX_AI = 3, MAX_CHECK = 10;   // 3 lectures par le cerveau et par passage, sans photos : le quota gratuit sert d'abord à Kouider. Le reste : mots-clés, puis à fond à l'ouverture
export class FlipError extends Error {}
export interface Offer extends Omit<Ad, 'text'> { est: Est | null; flags: string[]; care: string[]; seenAt: string; checked: boolean; fiche?: Fiche; rep?: Report; was?: number; link?: boolean; aussi?: string; hist?: Array<{ d: string; p: number }>; client?: number; gain?: number }   // client = prix payé par son client, gain = bénéfice voulu pour lui ; aussi = la même voiture sur l'autre site ; was = prix d'avant s'il a baissé
interface Store { at: string; offers: Offer[]; looked: number; notes: string[] }
export const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
export const kms = (n: number | null | undefined) => (n ? `${n.toLocaleString('fr-FR').replace(/\s/g, ' ')} km` : 'km inconnus');
const clamp = (v: unknown, lo: number, hi: number, fb: number) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fb; };
export const me = (): Who => (inAssociateContext() ? 'karim' : 'kouider');

export async function flipCfg(): Promise<FlipCfg> { return { ...DEFAULT_CFG, ...(await kvJson<Partial<FlipCfg>>(K.cfg, {})) }; }
export async function setFlipCfg(b: Record<string, unknown>): Promise<FlipCfg> {
  if (inAssociateContext()) throw new FlipError('Les réglages de la recherche, c\'est Kouider qui les change.');
  const c = await flipCfg();
  const models = Array.isArray(b['models']) ? [...new Set((b['models'] as unknown[]).map(x => String(x).replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean))] : c.models;
  const bad = models.find(m => m.split(' ').length < 2);
  if (bad) throw new FlipError(`« ${bad} » : écris la marque et le modèle, par exemple « Toyota Yaris ».`);
  if (!models.length) throw new FlipError('Garde au moins un modèle.');
  if (models.length > 20) throw new FlipError('20 modèles au maximum, sinon la recherche devient trop longue.');
  const n: FlipCfg = { budget: clamp(b['budget'], 500, 50_000, c.budget), kmMax: clamp(b['kmMax'], 20_000, 400_000, c.kmMax), yearMin: clamp(b['yearMin'], 1995, new Date().getFullYear(), c.yearMin),
    frais: clamp(b['frais'], 0, 10_000, c.frais), minProfit: clamp(b['minProfit'], 0, 20_000, c.minProfit), alerts: typeof b['alerts'] === 'boolean' ? b['alerts'] : c.alerts, models,
    ...Object.fromEntries((['essence', 'particulier', 'auto', 'lez', 'vite'] as const).map(k => [k, typeof b[k] === 'boolean' ? b[k] as boolean : c[k]])) as Pick<FlipCfg, 'essence' | 'particulier' | 'auto' | 'lez' | 'vite'>,
    distMax: clamp(b['distMax'], 0, 1000, c.distMax), impot: clamp(b['impot'], 0, 60, c.impot), garde: b['garde'] === 'rue' || b['garde'] === 'prive' ? b['garde'] : c.garde, assurance: clamp(b['assurance'], 0, 500, c.assurance) };
  await kvPut(K.cfg, n); return n;
}

// ── Lecture des pages ────────────────────────────────────────────────────────
export class Blocked extends Error {}
export async function page(url: string): Promise<string | null> {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'fr-BE,fr;q=0.9' }, signal: AbortSignal.timeout(25_000) });
  if (r.status === 404 || r.status === 410) return null;
  if ([401, 403, 429].includes(r.status)) throw new Blocked(`refus ${r.status}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
type J = Record<string, any>;
export const nextData = (h: string | null): J | null => { const m = h?.match(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s); if (!m) return null; try { return (JSON.parse(m[1]!) as J)['props']?.['pageProps'] ?? null; } catch { return null; } };

export function parseAS(p: J | null, model: string): Ad[] {
  return ((p?.['listings'] ?? []) as J[]).flatMap(x => {
    const v = x['vehicle'] ?? {}, t = x['tracking'] ?? {}, price = Number(x['price']?.['priceRaw'] ?? t['price']), year = Number(String(t['firstRegistration'] ?? '').slice(-4)) || null;
    if (!x['url'] || !(price > 0) || v['isCurrentlyDamaged']) return [];
    const title = `${v['make'] ?? ''} ${v['model'] ?? ''} ${v['modelVersionInput'] ?? ''}`.replace(/\s+/g, ' ').trim();
    if (!sameModel(model, title, String(v['modelGroup'] ?? v['model'] ?? ''))) return [];
    return [{ id: `as:${x['id']}`, site: 'autoscout24' as const, url: `${AS}${x['url']}`, model, title: title.slice(0, 90), price, year, km: cleanKm(t['mileage'], year), fuel: String(v['fuel'] ?? ''),
      city: String(x['location']?.['city'] ?? ''), priv: x['seller']?.['type'] === 'PrivateSeller', pro: x['seller']?.['type'] !== 'PrivateSeller', ...(v['transmission'] ? { boite: String(v['transmission']) } : {}), ...(x['images']?.[0] ? { img: String(x['images'][0]) } : {}), text: title }];
  });
}
export function parseEM(p: J | null, model: string): Ad[] {
  return ((p?.['searchRequestAndResponse']?.['listings'] ?? []) as J[]).flatMap(x => {
    const a = (k: string) => (x['attributes'] as J[] | undefined)?.find(y => y['key'] === k)?.['value'] as string | undefined;
    const pi = x['priceInfo'] ?? {}, price = Number(pi['priceCents']) / 100, year = Number(a('constructionYear')) || null, title = String(x['title'] ?? '').replace(/\s+/g, ' ').trim();
    if (!['FIXED', 'MIN_BID'].includes(pi['priceType']) || !(price > 0) || !x['vipUrl'] || !sameModel(model, title, a('model'))) return [];
    const img = x['imageUrls']?.[0] as string | undefined, adv = ((x['extendedAttributes'] ?? []) as J[]).find(y => y['key'] === 'advertiser')?.['value'] as string | undefined;   // 19/12 : avant, les garages étaient tous pris pour des particuliers
    return [{ id: `em:${x['itemId']}`, site: '2ememain' as const, url: `${EM}${x['vipUrl']}`, model, title: title.slice(0, 90), price, year, km: cleanKm(a('mileage'), year), fuel: a('fuel') ?? '',
      city: String(x['location']?.['cityName'] ?? ''), priv: adv === 'Particulier', ...(adv ? { pro: adv === 'Entreprise' } : {}), ...(a('transmission') ? { boite: a('transmission')! } : {}), ...(img ? { img: img.startsWith('//') ? `https:${img}` : img } : {}), ...(pi['priceType'] === 'MIN_BID' ? { start: true } : {}),
      ...(a('carPassUrl') ? { carpass: a('carPassUrl') } : {}), text: `${title} ${x['categorySpecificDescription'] ?? x['description'] ?? ''}` }];
  });
}
const emConfig = (h: string): J | null => { const i = h.indexOf('window.__CONFIG__ = '); if (i < 0) return null; const t = h.slice(i + 20), e = t.search(/;?\s*(?:<\/script>|;window\.|\n\s*window\.)/); try { return (JSON.parse(t.slice(0, e).replace(/;\s*$/, '')) as J)['listing'] ?? null; } catch { return null; } };
/** Toute la page de l'annonce, pas seulement la liste. null = annonce retirée. */
export async function readAd(site: Ad['site'], url: string): Promise<{ fiche: Fiche; d: J } | null> {
  const h = await page(url);
  if (!h) return null;
  if (site === 'autoscout24') { const d = nextData(h)?.['listingDetails'] as J | undefined; return d ? { fiche: ficheAS(d), d } : null; }
  // 19/12 : le texte complet est dans le bloc « description » de la page ; les autres « description » sont coupées à 150 lettres
  const i = h.indexOf('data-collapsable="description">'), full = i < 0 ? '' : h.slice(i + 31, h.indexOf('</div>', i)), d = emConfig(h) ?? {};
  if (!full && !d['itemId']) return null;   // plus une annonce
  const desc = full || ([...h.matchAll(/"description":"((?:[^"\\]|\\.)*)"/g)].map(m => { try { return JSON.parse(`"${m[1]}"`) as string; } catch { return ''; } }).sort((x, y) => y.length - x.length)[0] ?? '');
  return { fiche: ficheEM(d, desc), d };
}
const priceOf = (site: Ad['site'], d: J): number => (site === 'autoscout24' ? Number(d['prices']?.['public']?.['priceRaw']) : Number(d['priceInfo']?.['priceCents']) / 100) || 0;
interface Own { own: number | null; ratio: number | null; parti: (model: string) => number | null }
interface Gone { id: string; model: string; year: number | null; km: number | null; price: number; jours: number; d: string }
/** Ses vraies ventes (dès 3) : durée, et prix obtenu par rapport au prix prévu. Plus les annonces du marché qui ont disparu (dès 4 du même modèle). */
export async function ownStats(): Promise<Own> {
  const [all, gone] = await Promise.all([raw(), kvJson<Gone[]>(K.sold, [])]), l = all.filter(d => d.etat === 'vendue' && d.achatLe && d.venduLe), dd = l.map(d => Math.max(1, Math.round((Date.parse(d.venduLe!) - Date.parse(d.achatLe!)) / 86_400_000))), q = l.filter(d => d.plan?.resale && d.vendu).map(d => d.vendu! / d.plan!.resale);
  return { own: dd.length >= 3 ? Math.round(dd.reduce((a, b) => a + b, 0) / dd.length) : null, ratio: q.length >= 3 ? Math.min(1.08, Math.max(0.8, median(q))) : null,
    parti: m => { const j = gone.filter(g => g.model === m && g.jours > 0).map(g => g.jours); return j.length >= 4 ? Math.round(median(j)) : null; } };
}
/** Ses filtres. Ce qu'on ne sait pas encore (distance, vendeur) ne fait pas disparaître une annonce. */
const fits = (a: Omit<Ad, 'text'>, c: FlipCfg, f?: Fiche) => a.price <= c.budget && (a.year ?? 9999) >= c.yearMin && (a.km ?? 0) <= c.kmMax && !(c.essence && /dies/i.test(a.fuel)) && !(c.particulier && (f?.pro ?? a.pro) === true) && !(c.auto && gear(f?.boite ?? a.boite) !== 'a')
  && !(c.lez && lezBanned(a, f?.euro, f?.lez) === true) && !(c.distMax && (roadKm(f, a.city) ?? 0) > c.distMax);
/** Fiche gardée en base : le texte y reste (il sert à revérifier les défauts), le reste est raccourci. */
export const slim = (f: Fiche): Fiche => { const { equip, ...r } = f; return { ...r, text: f.text.slice(0, 4000), photos: f.photos.slice(0, 8), ...(equip ? { equip: equip.slice(0, 14) } : {}) }; };
export const judge = (a: Ad, comps: Comp[], cfg: FlipCfg, own: Own, fiche?: Fiche, rep?: Report, client?: number) => {
  const est = estimate(a, comps, cfg, { ...(fiche ? { fiche } : {}), repairs: rep?.repairs ?? [], own: own.own, ratio: own.ratio, parti: own.parti(a.model), ...(client ? { client } : {}) }), flags = redFlags(`${a.title} . ${fiche?.text ?? a.text ?? ''}`);
  if (fiche?.accident === 'oui' && !flags.includes('accidentée')) flags.push('accidentée');
  if (fiche?.roule === false && !flags.includes('ne roule pas')) flags.push('ne roule pas');
  return { est, flags, care: cautions(a, est, fiche?.text, fiche) };
};

let running: Promise<Store> | null = null;
export const flipScanning = () => !!running;
/** Une seule recherche à la fois, même si l'app, Telegram et l'horloge la demandent ensemble. */
export function flipScan(): Promise<Store> { running ??= scan().finally(() => { running = null; }); return running; }

async function scan(): Promise<Store> {
  const cfg = await flipCfg(), own = await ownStats(), notes: string[] = [], ads: Ad[] = [], down = new Set<Site>();
  type Site = Ad['site'];
  const name: Record<Site, string> = { autoscout24: 'AutoScout24', '2ememain': '2ememain' };
  const last: Record<string, number> = {};
  /** Une page à la fois par site, avec une pause ; un refus coupe ce site jusqu'au prochain passage. */
  const get = async <T>(site: Site, f: () => Promise<T>): Promise<T | null> => {
    if (down.has(site)) return null;
    const w = (last[site] ?? 0) + PAUSE - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w));
    last[site] = Date.now();
    try { return await f(); } catch (e) {
      if (e instanceof Blocked) { down.add(site); notes.push(`${name[site]} a refusé la recherche cette fois-ci.`); } else console.warn(`[flip] ${site}`, (e as Error).message);
      return null;
    }
  };
  const path = (m: string) => { const [b, ...r] = m.split(' '); return `${AS}/fr/lst/${slug(b!)}/${slug(r.join(' '))}`; };
  const found = new Map<string, number>();
  await Promise.all([
    (async () => { for (const m of cfg.models) { const l = parseAS(nextData(await get('autoscout24', () => page(`${path(m)}/pr_${cfg.budget}`))), m); ads.push(...l); found.set(m, (found.get(m) ?? 0) + l.length); } })(),
    (async () => { for (const m of cfg.models) for (const p of ['', 'p/2/']) { const l = parseEM(nextData(await get('2ememain', () => page(`${EM}/l/autos/q/${encodeURIComponent(m.toLowerCase()).replace(/%20/g, '+')}/${p}`))), m); ads.push(...l); found.set(m, (found.get(m) ?? 0) + l.length); } })(),
  ]);
  if (!ads.length) { const old = await kvJson<Store | null>(K.ads, null); const s = { at: new Date().toISOString(), looked: 0, offers: old?.offers ?? [], notes: notes.length ? notes : ['Les deux sites n\'ont rien renvoyé. Les affaires affichées datent du passage d\'avant.'] }; await kvPut(K.ads, s, 14 * 86_400); return s; }
  if (!down.size) for (const [m, n] of found) if (!n) notes.push(`Rien trouvé pour « ${m} » : vérifie l'orthographe dans les réglages.`);

  // Prix du marché : annonces 2ememain à prix fixe du passage + page AutoScout24 de la même année (gardée 4 jours)
  const cache = await kvJson<Record<string, { at: number; l: Comp[] }>>(K.cmp, {});
  const okComp = (a: Ad) => !!a.year && !a.start && !redFlags(a.text ?? a.title).length;
  const toComp = (a: Ad): Comp => ({ id: a.id, p: a.price, y: a.year!, km: a.km, f: a.fuel, priv: a.priv, ...(gear(a.boite) ? { b: gear(a.boite)! } : {}) });
  const live = new Map<string, Comp[]>();
  for (const a of ads) if (a.site === '2ememain' && okComp(a)) live.set(a.model, [...(live.get(a.model) ?? []), toComp(a)]);
  const uniq = [...new Map(ads.map(a => [a.id, a])).values()];
  const cand = uniq.filter(a => a.price >= 500 && a.year && fits(a, cfg) && !redFlags(a.text ?? a.title).length);
  const need = new Map<string, number>();
  for (const a of cand) for (const y of [a.year! - 1, a.year!, a.year! + 1]) { const k = `${a.model}|${y}`; need.set(k, (need.get(k) ?? 0) + (y === a.year ? 2 : 1)); }
  const stale = [...need].filter(([k]) => Date.now() - (cache[k]?.at ?? 0) > CMP_DAYS * 86_400_000).sort((a, b) => b[1] - a[1]).slice(0, MAX_CMP);
  for (const [k] of stale) {
    const [m, y] = k.split('|') as [string, string], h = await get('autoscout24', () => page(`${path(m)}/re_${y}`));
    if (h) cache[k] = { at: Date.now(), l: parseAS(nextData(h), m).filter(okComp).map(toComp) };
  }
  for (const k of Object.keys(cache)) if (Date.now() - cache[k]!.at > 14 * 86_400_000) delete cache[k];
  await kvPut(K.cmp, cache);
  const compsOf = (a: Ad) => [...[a.year! - 1, a.year!, a.year! + 1].flatMap(y => cache[`${a.model}|${y}`]?.l ?? []), ...(live.get(a.model) ?? [])];

  const prev = new Map(((await kvJson<Store | null>(K.ads, null))?.offers ?? []).map(o => [o.id, o]));
  const dup = new Map<string, Offer | null>(), offers: Offer[] = [];
  const ranked = cand.map(a => ({ a, e: estimate(a, compsOf(a), cfg, { own: own.own, ratio: own.ratio, parti: own.parti(a.model) }) })).filter((x): x is { a: Ad; e: Est } => !!x.e && x.e.profit > -300 && !(x.a.start && x.a.price < x.e.resale * 0.5)).sort((x, y) => y.e.profit - x.e.profit);
  let read = 0, deep = 0;
  for (const { a, e } of ranked) {
    const k = `${a.model}|${a.year}|${a.km}|${a.price}`; if (a.km && dup.has(k)) { const o = dup.get(k); if (o && o.site !== a.site) o.aussi = a.url; continue; } dup.set(k, null);
    const old = prev.get(a.id), same = old?.checked && old.price === a.price;
    const v2 = old?.fiche?.v === 2; let fiche = v2 ? old!.fiche : undefined, rep = v2 ? old!.rep : undefined, checked = v2 && !!old!.checked;   // lue avant le 19/12 = texte peut-être coupé : on relit. prix changé : même voiture, on garde la lecture et on recalcule
    // Lue si elle peut devenir une affaire, au besoin en négociant (fiche et défauts ne sont que dans la page)
    if ((!checked || !fiche) && e.max >= a.price * 0.85 && read < MAX_READ && !down.has(a.site)) {
      read++; const t = await get(a.site, async () => ({ t: await readAd(a.site, a.url) }));
      if (t) { if (t.t === null) continue; fiche = t.t.fiche; checked = true; }
    }
    if (fiche?.pro !== undefined) { a.pro = fiche.pro; a.priv = !fiche.pro; } if (fiche?.boite) a.boite = fiche.boite;
    if (!fits(a, cfg, fiche)) continue;
    let r = judge(a, compsOf(a), cfg, own, fiche, rep);
    if (fiche && rep?.by !== 'ia' && !r.flags.length && r.est && r.est.max >= a.price * 0.85) {
      rep = await readReport(a, fiche, 0, deep++ < MAX_AI ? 'recherche' : 'simple');
      r = judge(a, compsOf(a), cfg, own, fiche, rep);
    }
    const { text: _t, ...rest } = a;
    const hist = old && old.price !== a.price ? [...(old.hist ?? [{ d: old.seenAt.slice(0, 10), p: old.price }]), { d: day(), p: a.price }].slice(-8) : old?.hist;
    const o: Offer = { ...rest, ...r, ...(hist ? { hist } : {}), seenAt: old?.seenAt ?? new Date().toISOString(), checked, ...(fiche ? { fiche: slim(fiche) } : {}), ...(rep ? { rep } : {}), ...(old && !same && old.price > a.price ? { was: old.price } : old?.was && old.was > a.price ? { was: old.was } : {}) };
    offers.push(o); dup.set(k, o);
    if (offers.length >= 60) break;
  }
  // Annonces lues au passage d'avant et plus dans les listes : toujours en ligne → on la garde ; retirée → on note en combien de jours elle est partie
  const here = new Set(uniq.map(a => a.id)), gone: Gone[] = [];
  for (const o of [...prev.values()].filter(x => x.checked && x.fiche?.v === 2 && !here.has(x.id) && !x.flags.length && x.year && fits(x, cfg, x.fiche)).sort((x, y) => (y.est?.profit ?? 0) - (x.est?.profit ?? 0)).slice(0, MAX_CHECK)) {
    const t = await get(o.site, async () => ({ t: await readAd(o.site, o.url) })); if (!t) continue;
    if (!t.t) { if (o.fiche!.since) gone.push({ id: o.id, model: o.model, year: o.year, km: o.km, price: o.price, jours: Math.max(0, Math.round((Date.now() - Date.parse(o.fiche!.since)) / 86_400_000)), d: day() }); continue; }
    const p = priceOf(o.site, t.t.d), a: Ad = { ...o, price: p || o.price }, r = judge({ ...a, text: a.title }, compsOf(a), cfg, own, t.t.fiche, o.rep);
    if (fits(a, cfg, t.t.fiche)) offers.push({ ...o, price: a.price, ...r, fiche: slim(t.t.fiche), ...(a.price < o.price ? { was: o.price, hist: [...(o.hist ?? [{ d: o.seenAt.slice(0, 10), p: o.price }]), { d: day(), p: a.price }].slice(-8) } : {}) });
  }
  if (gone.length) { const l = await kvJson<Gone[]>(K.sold, []), ids = new Set(l.map(g => g.id)); await kvPut(K.sold, [...l, ...gone.filter(g => !ids.has(g.id))].slice(-400)); }
  offers.sort((x, y) => (y.est?.profit ?? -9999) - (x.est?.profit ?? -9999));
  await watchFollowed(get);
  const s: Store = { at: new Date().toISOString(), looked: uniq.length, offers, notes };
  await kvPut(K.ads, s, 14 * 86_400);
  await saveTop(s, cfg);
  return s;
}

/** Les voitures « à voir » : le prix a baissé ? l'annonce a disparu ? (8 au maximum par passage) */
async function watchFollowed(get: <T>(s: Ad['site'], f: () => Promise<T>) => Promise<T | null>): Promise<void> {
  const l = (await raw()).filter(d => d.etat === 'a_voir' && d.url && URL_OK.test(d.url) && !d.partie).slice(-8), up = new Map<string, Partial<FlipDeal>>();
  for (const d of l) {
    const site: Ad['site'] = /autoscout24/i.test(d.url!) ? 'autoscout24' : '2ememain', r = await get(site, async () => ({ x: await readAd(site, d.url!) }));
    if (!r) continue;
    if (!r.x) { up.set(d.id, { partie: day() }); continue; }
    const p = priceOf(site, r.x.d);
    if (p > 0 && d.demande && p !== d.demande) up.set(d.id, { demande: p, avant: d.demande, changeLe: day() });
  }
  if (up.size) await lock(async () => { const all = await raw(); for (const d of all) { const u = up.get(d.id); if (u && d.etat === 'a_voir') Object.assign(d, u); } await kvPut(K.deals, all); });
}

/** Voiture cherchée pour un client : son bénéfice voulu à lui, pas le réglage général. */
const cfgFor = <C extends Pick<FlipCfg, 'minProfit'>>(o: Offer, c: C): C => (o.gain != null ? { ...c, minProfit: o.gain } : c);
const verdictOf = (o: Offer, c0: Pick<FlipCfg, 'minProfit'>) => { const cfg = cfgFor(o, c0); return verdictIn(o, cfg); };
const verdictIn = (o: Offer, cfg: Pick<FlipCfg, 'minProfit'>) => (o.care.some(c => /ne dit rien/.test(c)) && o.est && o.est.profit >= cfg.minProfit && !o.flags.length ? { k: 'verifier' as const, titre: 'Intéressante, à vérifier', why: 'L\'annonce ne dit rien sur son état.' } : verdict(o, o.est, o.flags, o.checked && o.fiche?.v === 2, cfg.minProfit, o.fiche, o.rep?.repairs));
/** Bonne affaire = bénéfice FINAL voulu atteint (frais et réparations enlevés), 10 annonces comparées, annonce lue, aucun gros défaut, vrai prix et kilométrage affichés. */
export const isGood = (o: Offer, cfg: Pick<FlipCfg, 'minProfit'>) => verdictOf(o, cfg).k === 'oui';
async function saveTop(s: Store, cfg: FlipCfg): Promise<void> {
  const hide = new Set(await kvJson<string[]>(K.hide, [])), o = s.offers.find(x => isGood(x, cfg) && !hide.has(x.id));
  await kvPut(K.top, o ? { id: o.id, title: `${o.model} ${o.year}`, price: o.price, profit: o.est!.profit, url: o.url, at: s.at } : null, 2 * 86_400);
}

const pro = (o: Offer, c0: FlipCfg) => { const cfg = cfgFor(o, c0); return proIn(o, cfg); };
const proIn = (o: Offer, cfg: FlipCfg) => proView(o, o.est, { minProfit: cfg.minProfit, impot: cfg.impot, ...(o.fiche ? { fiche: o.fiche } : {}), ...(o.rep ? { rep: o.rep } : {}), flags: o.flags, care: o.care, checked: o.checked && o.fiche?.v === 2, frais: j => sumCosts(costLines(cfg, j, o.fiche, o.rep?.repairs, o.city)) });
export const show = (o: Offer, cfg: FlipCfg) => {
  const p = pro(o, cfg), first = p?.offres[0]?.eur ?? (o.est ? firstOffer(o.price, o.est.max) : 0), plus = o.rep?.plus?.length ? o.rep.plus : strengths(o, o.fiche);
  return { ...o, ...(o.fiche ? { fiche: { ...o.fiche, text: '' } } : {}), verdict: verdictOf(o, cfg), good: isGood(o, cfg), offer: first, ana: p, atouts: plus, dist: roadKm(o.fiche, o.city), neuf: Date.now() - Date.parse(o.seenAt) < 86_400_000,
    messages: sellerMessages(`${o.model} ${o.year ?? ''}`.trim(), o.price, first, o.rep?.questions?.length ? o.rep.questions : p?.faibles.length ? ['Le Car-Pass et le contrôle technique pour la vente sont-ils prêts ?', 'La distribution a-t-elle été faite, à combien de km ?', 'Y a-t-il un voyant allumé ou une réparation à prévoir ?', 'Pourquoi la vendez-vous ?'] : [], o.rep?.repairs.map(r => r.label)) };
};
/** Ce que le marché dit, modèle par modèle : d'après les annonces lues, pas des ventes. */
async function market(s: Store | null, cfg: FlipCfg) {
  const [cmp, gone] = await Promise.all([kvJson<Record<string, { l: Comp[] }>>(K.cmp, {}), kvJson<Gone[]>(K.sold, [])]), old = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  return cfg.models.map(m => { const c = Object.entries(cmp).filter(([k]) => k.startsWith(`${m}|`)).flatMap(([, v]) => v.l), o = (s?.offers ?? []).filter(x => x.model === m && x.est && !x.flags.length), g = gone.filter(x => x.model === m && x.d >= old), ok = o.filter(x => isGood(x, cfg));
    return { model: m, annonces: c.length, prix: c.length >= 5 ? Math.round(median(c.map(x => x.p)) / 50) * 50 : null, offres: o.length, bonnes: ok.length, gain: o.length ? Math.round(median(o.slice().sort((x, y) => y.est!.profit - x.est!.profit).slice(0, 3).map(x => x.est!.profit))) : null, parties: g.length, jours: g.length >= 3 ? Math.round(median(g.map(x => x.jours))) : null };
  }).sort((a, b) => b.bonnes - a.bonnes || (b.gain ?? -9999) - (a.gain ?? -9999));
}
/** Chacun ses annonces collées : l'un ne voit jamais celles de l'autre. */
const linksKey = () => `${K.links}:${me()}`;

export async function flipView() {
  const [cfg, s, hide, deals] = await Promise.all([flipCfg(), kvJson<Store | null>(K.ads, null), kvJson<string[]>(K.hide, []), flipDeals()]);
  const h = new Set(hide), taken = new Set(deals.map(d => d.url).filter(Boolean));
  const offers = (s?.offers ?? []).filter(o => o.est?.couts && !h.has(o.id) && !taken.has(o.url) && fits(o, cfg, o.fiche)).map(o => show(o, cfg));
  const links = (await kvJson<Offer[]>(linksKey(), [])).filter(o => !taken.has(o.url)).map(o => show(o, cfg));
  const { orderView } = await import('./flip-order.js'), clients = await orderView(cfg, taken);
  const plus = { clients, etapes: ETAPES, pieces: Object.entries(REPAIRS).filter(([k]) => k !== 'autre' && k !== 'accident').map(([id, c]) => ({ id, label: c[0], min: c[1], max: c[2] })), bilan: bilan(deals), caches: hide.length };
  if (inAssociateContext() && !sectionOpen('vente')) return { ...plus, caches: 0, marche: [], cfg, at: null, looked: 0, notes: [], scanning: false, offers: [], links, deals, checks: CHECKS, me: me(), associe: assocName(), total: totals(deals) };   // les annonces cherchées par Kouider : fermées
  return { ...plus, marche: await market(s, cfg), cfg, at: s?.at ?? null, looked: s?.looked ?? 0, notes: s?.notes ?? [], scanning: flipScanning(), offers, links, deals, checks: CHECKS, me: me(), associe: assocActive() ? assocName() : null, total: totals(deals) };
}
// ── Analyse complète d'une annonce (bouton, lien collé, Telegram) ────────────
const URL_OK = /^https:\/\/(?:www\.)?(?:(autoscout24\.(?:be|fr|de|nl|it|lu|com))|(2ememain\.be|2dehands\.be))\/[^\s?#]+/i;
/** Lien d'annonce envoyé seul ou avec une courte question (« elle vaut le coup ? »). « ajoute-la », « je l'ai achetée »… → le cerveau. */
export function adLink(msg: string): string | null {
  const u = msg.match(/https?:\/\/\S+/)?.[0], rest = msg.replace(/https?:\/\/\S+/g, ' ').trim();
  if (!u || !URL_OK.test(u.replace(/^http:/, 'https:')) || !/\/(?:offres|aanbod|angebote|offers|annunci|v)\//.test(u) || rest.length > 160) return null;
  return /\b(ajoute|achet[ée]e?|vendu|suis|garde|enl[eè]ve|supprime|[ée]cris|message|n[ée]gocie)/i.test(rest) && !/analys|vaut|bonne affaire/i.test(rest) ? null : u;
}
/** Annonces semblables d'un modèle, aux 3 années autour : les mêmes pages que la recherche, gardées 4 jours. */
export async function compsFor(a: Pick<Ad, 'model' | 'year'>): Promise<Comp[]> {
  if (a.model.split(' ').length < 2 || !a.year) return [];
  const cache = await kvJson<Record<string, { at: number; l: Comp[] }>>(K.cmp, {}), comps: Comp[] = [], [br, ...mo] = a.model.split(' '); let fresh = false;
  const add = (l: Ad[]) => l.filter(x => !!x.year && !x.start && !redFlags(x.text ?? x.title).length).map((x): Comp => ({ id: x.id, p: x.price, y: x.year!, km: x.km, f: x.fuel, priv: x.priv, ...(gear(x.boite) ? { b: gear(x.boite)! } : {}) }));
  for (const y of [a.year - 1, a.year, a.year + 1]) {
    const k = `${a.model}|${y}`;
    if (!cache[k] || Date.now() - cache[k]!.at > CMP_DAYS * 86_400_000) { const h = await page(`${AS}/fr/lst/${slug(br!)}/${slug(mo.join(' '))}/re_${y}`).catch(() => null); if (h) { cache[k] = { at: Date.now(), l: add(parseAS(nextData(h), a.model)) }; fresh = true; } await new Promise(z => setTimeout(z, PAUSE)); }
    comps.push(...(cache[k]?.l ?? []));
  }
  const e = await page(`${EM}/l/autos/q/${encodeURIComponent(a.model.toLowerCase()).replace(/%20/g, '+')}/`).catch(() => null); if (e) comps.push(...add(parseEM(nextData(e), a.model)));
  if (fresh) await kvPut(K.cmp, cache);
  return comps;
}
/** « Combien vaut une Yaris 2012, 140 000 km ? » : sans annonce ni lien. */
export async function flipCote(b: Record<string, unknown>) {
  const cfg = await flipCfg(), model = String(b['model'] ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), year = Number(b['year']) || 0, km = b['km'] ? Number(String(b['km']).replace(/\D/g, '')) || null : null, price = b['price'] ? money(b['price'], 'Prix demandé', 1) : 0;
  if (model.split(' ').length < 2) throw new FlipError('Écris la marque et le modèle, par exemple « Toyota Yaris ».');
  if (year < 1990 || year > new Date().getFullYear()) throw new FlipError('Écris l\'année de la voiture, par exemple 2012.');
  const own = await ownStats(), a = { id: 'cote', model: cfg.models.find(m => slug(m) === slug(model)) ?? model, year, km, fuel: String(b['fuel'] ?? ''), price, title: model }, est = estimate(a, await compsFor(a), cfg, { own: own.own, ratio: own.ratio, parti: own.parti(a.model) });
  if (!est) throw new FlipError('Moins de 5 voitures semblables en vente : je préfère ne pas inventer un prix. Vérifie l\'orthographe du modèle.');
  return { model: a.model, year, km, price: price || null, est, faibles: weakPoints(a) };
}
const doing = new Map<string, Promise<Offer>>();
/** Analyse à fond (texte + photos). Une seule à la fois par annonce ; le résultat est gardé. */
export function flipAnalyse(b: Record<string, unknown>): Promise<Offer> {
  const key = `${me()}|${String(b['id'] ?? b['url'] ?? '')}|${b['order'] ?? ''}|${b['client'] ?? ''}|${b['gain'] ?? ''}`, cur = doing.get(key); if (cur) return cur;
  const p = analyse(b).finally(() => setTimeout(() => doing.delete(key), 60_000)); p.catch(() => doing.delete(key)); doing.set(key, p); return p;
}
async function analyse(b: Record<string, unknown>): Promise<Offer> {
  const cfg = await flipCfg(), own = await ownStats(), links = await kvJson<Offer[]>(linksKey(), []), canList = !inAssociateContext() || sectionOpen('vente');
  const store = canList ? await kvJson<Store | null>(K.ads, null) : null;
  const ord = await import('./flip-order.js'), fromOrder = b['id'] ? await ord.orderOffer(String(b['id']), b['order'] ? String(b['order']) : undefined) : undefined;
  const known = b['id'] ? [...(fromOrder && (b['order'] || ![...(store?.offers ?? []), ...links].some(o => o.id === b['id'])) ? [fromOrder] : []), ...(store?.offers ?? []), ...links].find(o => o.id === b['id']) : undefined;
  const client = ord.euros(b['client']) ?? known?.client, gain = ord.euros(b['gain']) ?? known?.gain, cfgA = gain != null ? { ...cfg, minProfit: gain } : cfg;
  const raw0 = known?.url ?? String(b['url'] ?? '').match(/https?:\/\/\S+/)?.[0]?.replace(/^http:/, 'https:') ?? '', m = raw0.match(URL_OK);
  if (!m) throw new FlipError('Colle le lien d\'une annonce AutoScout24 ou 2ememain.');
  const site: Ad['site'] = m[1] ? 'autoscout24' : '2ememain', url = m[0];
  if (site === 'autoscout24' ? !/\/(?:offres|aanbod|angebote|offers|annunci)\//.test(url) : !/\/v\//.test(url)) throw new FlipError('Ce lien n\'est pas une annonce. Ouvre la voiture, puis copie son lien.');
  const wrap = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e) { throw e instanceof FlipError ? e : new FlipError(e instanceof Blocked ? 'Le site refuse la lecture en ce moment. Réessaie plus tard.' : 'Je n\'arrive pas à ouvrir cette annonce. Vérifie le lien.'); } };
  const r = await wrap(() => readAd(site, url)); if (!r) throw new FlipError('Cette annonce n\'existe plus : la voiture est sans doute vendue.');
  const { fiche, d } = r; let a: Ad;
  if (known) a = { ...known, text: known.title };
  else if (site === 'autoscout24') {
    const v = d['vehicle'] ?? {}, year = Number(String(v['firstRegistrationDateRaw'] ?? '').slice(0, 4)) || null;
    a = { id: `as:${d['id']}`, site, url, model: `${v['make'] ?? ''} ${v['modelGroup'] ?? v['model'] ?? ''}`.trim(), title: `${v['make'] ?? ''} ${v['model'] ?? ''} ${v['modelVersionInput'] ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 90), price: Number(d['prices']?.['public']?.['priceRaw']) || 0, year, km: cleanKm(v['mileageInKmRaw'], year),
      fuel: String(v['fuelCategory']?.['formatted'] ?? ''), city: fiche.city ?? '', priv: !d['seller']?.['isDealer'] };
  } else {
    const c = d['carDetails'] ?? {}, at = ((d['carAttributes']?.['groupedWithIcons'] ?? []) as J[]).flatMap(g => (g['attributes'] ?? []) as J[]), val = (k: string) => at.find(x => x['key'] === k)?.['value'], year = Number(c['constructionYear'] ?? val('constructionYear')) || null, pi = d['priceInfo'] ?? {};
    a = { id: `em:${d['itemId'] ?? url.slice(-12)}`, site, url, model: `${c['brand'] ?? ''} ${c['model'] ?? ''}`.trim(), title: String(d['title'] ?? '').slice(0, 90), price: Number(pi['priceCents']) / 100 || 0, year, km: cleanKm(String(val('mileage') ?? '').replace(/\D/g, ''), year), fuel: String(val('fuel') ?? ''), city: fiche.city ?? '', priv: d['seller']?.['sellerType'] !== 'TRADER', ...(pi['priceType'] === 'MIN_BID' ? { start: true } : {}) };
  }
  if (!known && fiche.photos[0]) a.img = fiche.photos[0]; if (fiche.carpass) a.carpass = fiche.carpass;
  if (!a.title) throw new FlipError('Je n\'arrive pas à lire cette annonce.');
  // Prix du marché : les mêmes pages que la recherche, gardées 4 jours
  const job = a.price > 0 ? compsFor(a) : Promise.resolve([] as Comp[]);
  const [rep, comps] = await Promise.all([known?.rep?.by === 'ia' && known.rep.photos && known.fiche?.v === 2 ? known.rep : readReport(a, fiche, 4), job]);
  if (fiche.pro !== undefined) { a.pro = fiche.pro; a.priv = !fiche.pro; } if (fiche.boite) a.boite = fiche.boite;
  if (known) { const p = priceOf(site, d); if (p && p !== known.price) { if (p < known.price) known.was = known.price; known.hist = [...(known.hist ?? [{ d: known.seenAt.slice(0, 10), p: known.price }]), { d: day(), p }].slice(-8); a.price = p; } }
  const j = judge(a, comps, cfgA, own, fiche, rep, client), { text: _t, ...rest } = a;
  if (!a.price) j.care.unshift('Pas de prix affiché : demande-le, puis refais le calcul');
  const o: Offer = { ...rest, ...j, seenAt: known?.seenAt ?? new Date().toISOString(), checked: true, fiche: slim(fiche), rep, ...(known?.was ? { was: known.was } : {}), ...(known?.hist ? { hist: known.hist } : {}), ...(client ? { client } : {}), ...(gain != null ? { gain } : {}), ...(known && !known.link ? {} : { link: true }) };
  if (fromOrder && known === fromOrder) { await ord.saveOrderOffer(o, b['order'] ? String(b['order']) : undefined); return o; }
  // On relit avant d'écrire : une recherche a pu finir pendant l'analyse
  if (known && !known.link) { const s = await kvJson<Store | null>(K.ads, null), i = s?.offers.findIndex(x => x.id === o.id) ?? -1; if (s && i >= 0) { s.offers[i] = o; await kvPut(K.ads, s, 14 * 86_400); await saveTop(s, cfg); } }
  else await kvPut(linksKey(), [o, ...(await kvJson<Offer[]>(linksKey(), [])).filter(x => x.id !== o.id)].slice(0, 15), 60 * 86_400);
  return o;
}
export const flipShow = async (o: Offer) => show(o, await flipCfg());

export async function flipHide(id: string): Promise<void> {
  const mine = await kvJson<Offer[]>(linksKey(), []);
  if (mine.some(x => x.id === id)) { await kvPut(linksKey(), mine.filter(x => x.id !== id), 60 * 86_400); return; }
  const l = await kvJson<string[]>(K.hide, []);
  await kvPut(K.hide, [...new Set([...l, id])].slice(-400));
  const s = await kvJson<Store | null>(K.ads, null); if (s) await saveTop(s, await flipCfg());
}

/** Les annonces écartées reviennent. */
export async function flipUnhide(): Promise<{ message: string }> { const n = (await kvJson<string[]>(K.hide, [])).length; await kvPut(K.hide, []); const s = await kvJson<Store | null>(K.ads, null); if (s) await saveTop(s, await flipCfg()); return { message: n ? 'Les annonces cachées sont de retour.' : 'Aucune annonce cachée.' }; }

// ── Ses voitures ─────────────────────────────────────────────────────────────
interface Suite { max: number | null; trouveEur: number; paliers: ReturnType<typeof priceSteps>; conseil: { prix: number; jours: number } | null }
export type View = FlipDeal & { shared: boolean; math: ReturnType<typeof dealMath> } & Suite;
const shared = (d: FlipDeal) => !d.solo && assocActive();
const mid = (id: string) => { const c = REPAIRS[id]; return c ? Math.round((c[1] + c[2]) / 20) * 10 : 0; };
/** Défauts trouvés sur place → prix maximum recalculé. Voiture qui ne part pas → baisse conseillée, jamais faite toute seule. */
function suite(d: FlipDeal, cout: number): Suite {
  const trouveEur = (d.trouve ?? []).reduce((s, x) => s + mid(x), 0), start = d.baisses?.[0]?.p ?? d.prix, on = d.venteLe ? Math.floor((Date.parse(day()) - Date.parse(d.venteLe)) / 86_400_000) : 0;
  const paliers = d.etat === 'en_vente' && start ? priceSteps(start, d.plan?.rapide, cout) : [], due = [...paliers].reverse().find(p => on >= p.jour && p.prix < (d.prix ?? 0));
  return { max: d.plan ? Math.max(0, Math.floor((d.plan.max - trouveEur) / 50) * 50) : null, trouveEur, paliers, conseil: due ? { prix: due.prix, jours: on } : null };
}
const view = (d: FlipDeal): View => { const m = dealMath(d, shared(d)); return { ...d, shared: shared(d), math: m, ...suite(d, m.cout) }; };
/** Le bilan de ses ventes : ce que l'argent a rapporté, et si les prévisions étaient justes. */
export function bilan(l: View[]) {
  const v = l.filter(d => d.math.gain != null), mis = v.reduce((s, d) => s + d.math.cout, 0), gain = v.reduce((s, d) => s + d.math.gain!, 0), p = v.filter(d => d.plan), mois = new Map<string, number>();
  for (const d of v) if (d.venduLe) mois.set(d.venduLe.slice(0, 7), (mois.get(d.venduLe.slice(0, 7)) ?? 0) + d.math.gain!);
  const best = [...v].sort((a, b) => b.math.gain! - a.math.gain!)[0];
  return { rendement: mis > 0 ? Math.round(gain / mis * 100) : null, pertes: v.filter(d => d.math.gain! < 0).length, ecart: p.length ? Math.round(p.reduce((s, d) => s + d.math.gain! - d.plan!.profit, 0) / p.length) : null, mieux: best ? { title: best.title, gain: best.math.gain! } : null, mois: [...mois].sort().slice(-6).map(([m, g]) => ({ m, gain: Math.round(g) })) };
}
const raw = () => kvJson<FlipDeal[]>(K.deals, []);
/** L'associé ne voit que les voitures partagées. */
export async function flipDeals(): Promise<View[]> { return (await raw()).filter(d => !inAssociateContext() || !d.solo).map(view).sort((a, b) => ORDER.indexOf(a.etat) - ORDER.indexOf(b.etat) || b.at.localeCompare(a.at)); }
const ORDER: Etat[] = ['en_vente', 'achetee', 'a_voir', 'vendue', 'laissee'];
export const totals = (l: View[]) => { const v = l.filter(d => d.math.gain != null), g = v.reduce((s, d) => s + d.math.gain!, 0), j = v.filter(d => d.math.jours != null);
  return { vendues: v.length, gain: Math.round(g * 100) / 100, moyen: v.length ? Math.round(g / v.length) : null, jours: j.length ? Math.round(j.reduce((s, d) => s + d.math.jours!, 0) / j.length) : null, bloque: l.filter(d => ['achetee', 'en_vente'].includes(d.etat)).reduce((s, d) => s + d.math.cout, 0) }; };

let chain: Promise<unknown> = Promise.resolve();
/** Deux modifications en même temps (Kouider + associé) : l'une après l'autre. */
const lock = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => {}); return p; };
const money = (v: unknown, what: string, min = 0): number => { const n = Number(String(v ?? '').replace(/\s|€/g, '').replace(',', '.')); if (v == null || v === '' || !Number.isFinite(n) || n < min || n > 200_000) throw new FlipError(`${what} : écris un montant en euros.`); return Math.round(n * 100) / 100; };
const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function edit(id: string, f: (d: FlipDeal) => Promise<string> | string): Promise<{ message: string; deal: View }> {
  return lock(async () => {
    const l = await raw(), d = l.find(x => x.id === id && (!inAssociateContext() || !x.solo));
    if (!d) throw new FlipError('Voiture introuvable.');
    const message = await f(d); await kvPut(K.deals, l); return { message, deal: view(d) };
  });
}
const infosOf = (o: Offer): NonNullable<FlipDeal['infos']> => { const f = o.fiche, m = f?.lat != null && f.lon != null ? `https://www.google.com/maps/dir/?api=1&destination=${f.lat.toFixed(3)},${f.lon.toFixed(3)}` : undefined;
  return Object.fromEntries(Object.entries({ carburant: o.fuel, boite: f?.boite, ch: f?.hp, euro: f?.euro, couleur: f?.couleur, portes: f?.portes, plus: strengths(o, f), fait: o.rep?.done, equip: f?.equip?.slice(0, 14), faibles: weakPoints(o, f), img: o.img, maps: m, ct: o.rep?.ct }).filter(([, v]) => v !== undefined && v !== '')) as NonNullable<FlipDeal['infos']>; };
export async function flipAdd(b: Record<string, unknown>): Promise<{ message: string; deal: View }> {
  return lock(async () => {
    const o = b['offer'] ? [...(b['order'] ? [await (await import('./flip-order.js')).orderOffer(String(b['offer']), String(b['order']))].filter((x): x is Offer => !!x) : []), ...(await kvJson<Offer[]>(linksKey(), [])), ...(inAssociateContext() && !sectionOpen('vente') ? [] : (await kvJson<Store | null>(K.ads, null))?.offers ?? [])].find(x => x.id === b['offer']) : undefined;
    const title = (o ? `${o.model} ${o.year ?? ''}` : String(b['title'] ?? '')).trim().slice(0, 60);
    if (!title) throw new FlipError('Quelle voiture ? Écris la marque et le modèle.');
    const l = await raw(), url = o?.url ?? (/^https:\/\//.test(String(b['url'] ?? '')) ? String(b['url']).slice(0, 300) : undefined);
    if (url && l.some(x => x.url === url)) throw new FlipError('Cette voiture est déjà dans ta liste.');
    const who = me(), dem = o?.price ?? (b['demande'] != null && b['demande'] !== '' ? money(b['demande'], 'Prix demandé', 1) : undefined);
    // Associé pas activé par Kouider = voiture à lui seul, même s'il l'active plus tard
    const d: FlipDeal = { id: uid(), at: new Date().toISOString(), by: who, title, etat: 'a_voir', solo: !assocActive() || (who === 'kouider' && b['solo'] !== false), frais: [], ...(url ? { url } : {}),
      year: o?.year ?? (Number(b['year']) || null), km: o?.km ?? (Number(b['km']) || null), ...(dem != null ? { demande: dem } : {}),
      ...(o?.est ? { plan: { affiche: o.est.affiche, resale: o.est.resale, rapide: o.est.rapide, frais: o.est.frais, rep: o.est.rep.mid, profit: o.est.profit, jours: o.est.delai.jours, max: o.est.max } } : {}),
      ...(o ? { infos: infosOf(o) } : {}) };
    l.push(d); await kvPut(K.deals, l.slice(-300)); return { message: `${title} est dans tes voitures à voir.`, deal: view(d) };
  });
}
const past = (v: unknown): string | null => { const x = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && x <= day() ? x : null; };
/** Rendez-vous d'une heure. Voiture à lui seul : titre neutre, l'associé voit aussi l'agenda FIK. */
async function agenda(d: FlipDeal, D: string, h: string): Promise<string | null> {
  if (process.env['FLIP_TEST']) return 'test';
  const g = await import('./google-calendar.js'), end = `${String((Number(h.slice(0, 2)) + 1) % 24).padStart(2, '0')}${h.slice(2)}`, D2 = h >= '23:00' ? new Date(Date.parse(D) + 86_400_000).toISOString().slice(0, 10) : D;
  if (d.visite?.ev) await g.deleteAgendaEvent(d.visite.ev).catch(() => {});
  return g.createAgendaEvent(d.solo && assocActive() ? '🚘 RDV perso' : `🚘 Voir ${d.title}`, `${D}T${h}:00`, `${D2}T${end}:00`, d.solo && assocActive() ? undefined : d.url, false, undefined, { timeZone: 'Europe/Brussels' }).catch(() => null);
}
/** Une voiture à lui, pour ses documents (annonce, contrat). L'associé n'ouvre que les voitures partagées. */
export async function flipDeal(id: string): Promise<View> { const d = (await flipDeals()).find(x => x.id === id); if (!d) throw new FlipError('Voiture introuvable.'); return d; }
export async function flipAct(id: string, act: string, b: Record<string, unknown>): Promise<{ message: string; deal?: View }> {
  const who = me();
  if (act === 'supprimer') return lock(async () => {
    const l = await raw(), d = l.find(x => x.id === id && (!inAssociateContext() || !x.solo)); if (!d) throw new FlipError('Voiture introuvable.');
    if (d.etat === 'vendue') throw new FlipError('Elle est vendue et le bénéfice est noté : je la garde dans l\'historique.');
    await kvPut(K.deals, l.filter(x => x.id !== id)); return { message: `${d.title} retirée.` };
  });
  return edit(id, async d => {
    if (d.etat === 'vendue' && !['note', 'etape'].includes(act)) throw new FlipError('Cette voiture est déjà vendue.');
    switch (act) {
      case 'achetee': {
        const p = money(b['achat'], 'Prix payé', 1), k = b['karim'] == null || b['karim'] === '' ? (who === 'karim' ? p : 0) : money(b['karim'], 'Part de l\'associé');
        if (k > p) throw new FlipError('La part de l\'associé dépasse le prix payé.');
        const a = shared(d) ? k : 0;
        Object.assign(d, { achat: p, achatPar: { kouider: Math.round((p - a) * 100) / 100, karim: a }, achatLe: past(b['le']) ?? d.achatLe ?? day(), etat: d.etat === 'en_vente' ? 'en_vente' : 'achetee' }); return `${d.title} achetée ${eur(p)}.`;
      }
      case 'frais': { const e = money(b['eur'], 'Montant des frais', 0.01), label = String(b['label'] ?? '').trim().slice(0, 40) || 'Frais'; d.frais.push({ id: uid(), label, eur: e, par: shared(d) && (b['par'] === 'karim' || (b['par'] == null && who === 'karim')) ? 'karim' : 'kouider', d: day() }); return `${label} : ${eur(e)} ajoutés au coût.`; }
      case 'frais_retirer': d.frais = d.frais.filter(x => x.id !== b['frais']); return 'Frais retirés.';
      case 'en_vente': { if (d.achat == null) throw new FlipError('Note d\'abord le prix que tu as payé.'); const p = money(b['prix'], 'Prix de vente', 1); if (p !== d.prix) d.baisses = [...(d.baisses ?? []), { d: day(), p }].slice(-12); d.prix = p; d.etat = 'en_vente'; d.venteLe ??= day(); return `${d.title} en vente à ${eur(d.prix)}.`; }
      case 'laissee': if (d.achat != null) throw new FlipError('Tu l\'as déjà achetée : note plutôt la vente.'); d.etat = 'laissee'; return `${d.title} laissée de côté.`;
      case 'a_voir': if (d.achat != null) throw new FlipError('Elle est déjà achetée.'); d.etat = 'a_voir'; return `${d.title} à voir.`;
      case 'check': { const c = String(b['check'] ?? ''); if (!CHECKS.some(x => x.id === c)) throw new FlipError('Contrôle inconnu.'); d.checks = d.checks?.includes(c) ? d.checks.filter(x => x !== c) : [...(d.checks ?? []), c]; return 'Noté.'; }
      case 'defaut': {
        const id = String(b['piece'] ?? ''), c = REPAIRS[id]; if (!c || id === 'autre') throw new FlipError('Défaut inconnu.');
        d.trouve = d.trouve?.includes(id) ? d.trouve.filter(x => x !== id) : [...(d.trouve ?? []), id]; const v = view(d);
        return d.trouve.includes(id) ? `${c[0]} : ${c[1]} à ${c[2]} €.${v.max != null ? ` Ne paie plus que ${eur(v.max)}.` : ''}` : `${c[0]} retiré.`;
      }
      case 'etape': { const e = String(b['etape'] ?? ''); if (!ETAPES.some(x => x.id === e)) throw new FlipError('Étape inconnue.'); d.etapes = d.etapes?.includes(e) ? d.etapes.filter(x => x !== e) : [...(d.etapes ?? []), e]; return 'Noté.'; }
      case 'offre': { if (d.achat == null) throw new FlipError('Note d\'abord le prix que tu as payé.'); const e = money(b['eur'], 'Offre reçue', 1), g = e - dealMath(d, false).cout; d.offres = [...(d.offres ?? []), { id: uid(), eur: e, d: day() }].slice(-20); return `Offre de ${eur(e)} notée : ${g >= 0 ? `il te resterait ${eur(g)}` : `tu perdrais ${eur(-g)}`}.`; }
      case 'offre_retirer': d.offres = (d.offres ?? []).filter(x => x.id !== b['offre']); return 'Offre retirée.';
      case 'carpass': { const c = readCarPass(String(b['texte'] ?? '').slice(0, 20_000), { km: d.km ?? null, year: d.year ?? null }); if (!c) throw new FlipError('Je ne trouve pas les kilomètres et les dates. Copie toute la page du Car-Pass, puis colle-la ici.'); d.carpass = c; return `${c.titre}.`; }
      case 'modifier': {
        const t = String(b['title'] ?? d.title).trim().slice(0, 60); if (!t) throw new FlipError('Quelle voiture ? Écris la marque et le modèle.'); d.title = t;
        if (b['year'] !== undefined) d.year = Number(b['year']) || null; if (b['km'] !== undefined) d.km = Number(String(b['km']).replace(/\D/g, '')) || null;
        if (b['demande'] !== undefined && b['demande'] !== '') d.demande = money(b['demande'], 'Prix demandé', 1); return 'Fiche corrigée.';
      }
      case 'visite': {
        const D = String(b['d'] ?? ''), h = String(b['h'] ?? ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(D) || Number.isNaN(Date.parse(D)) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) throw new FlipError('Choisis le jour et l\'heure.'); if (D < day()) throw new FlipError('Ce jour est déjà passé.');
        const ok = who === 'kouider' ? await agenda(d, D, h) : false; d.visite = { ...d.visite, d: D, h, ...(ok ? { ev: ok } : {}) };
        return `Visite notée le ${new Date(`${D}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })} à ${h.replace(':', 'h')}${ok ? ', et dans ton agenda' : who === 'kouider' ? ', mais l\'agenda n\'a pas répondu' : ''}.`;
      }
      case 'visite_retirer': if (d.visite?.ev && who === 'kouider' && !process.env['FLIP_TEST']) await (await import('./google-calendar.js')).deleteAgendaEvent(d.visite.ev).catch(() => {}); delete d.visite; return 'Visite annulée.';
      case 'note': d.note = String(b['note'] ?? '').trim().slice(0, 400); return 'Note gardée.';
      case 'solo': if (who === 'karim') throw new FlipError('Action impossible ici.'); if (!assocActive()) throw new FlipError('Aucun associé actif : cette voiture est déjà à toi seul.'); d.solo = b['solo'] === true; return d.solo ? 'À toi seul.' : `Partagée avec ${assocName()}.`;
      case 'vendue': return sell(d, money(b['vendu'], 'Prix de vente', 1), who);
      default: throw new FlipError('Action inconnue.');
    }
  });
}
/** Vente : le bénéfice part là où va déjà « Vente auto » (Mon argent de Kouider + partage si associé actif). Jamais deux fois : l'état « vendue » bloque. */
async function sell(d: FlipDeal, p: number, who: Who): Promise<string> {
  if (d.achat == null) throw new FlipError('Note d\'abord le prix que tu as payé.');
  const g = Math.round((p - d.achat - d.frais.reduce((s, x) => s + x.eur, 0)) * 100) / 100, sh = shared(d), label = `${d.title} (achat-revente)`.slice(0, 60);
  if (g > 0) {
    if (who === 'karim') await (await import('./fik-split.js')).addSplitDeal({ who, cat: 'vente-voiture', label, margin: g });
    else await (await import('./mon-argent.js')).monArgentAdd({ cat: 'vente-voiture', amount: g, label, houari_bof: !sh });
  }
  Object.assign(d, { vendu: p, venduLe: day(), etat: 'vendue' });
  const m = dealMath(d, sh);
  if (g <= 0) return `${d.title} vendue ${eur(p)} : ${g === 0 ? 'ni gain ni perte' : `perte de ${eur(-g)}, pas notée dans Mon argent${sh ? `. Décidez à deux comment la partager` : ''}`}.`;
  return `${d.title} vendue ${eur(p)} : bénéfice ${eur(g)}${sh ? `, ${eur(m.parts!.kouider)} pour Kouider et ${eur(m.parts!.karim)} pour ${assocName()}` : ''}.`;
}

// ── Horloge, widget, outil ───────────────────────────────────────────────────
const head = (o: Offer) => `${o.model} ${o.year ?? ''} · ${kms(o.km)} · ${o.price ? eur(o.price) : 'prix non dit'}${o.was ? ` (avant ${eur(o.was)})` : ''} (${o.site === 'autoscout24' ? 'AutoScout24' : '2ememain'}, ${o.city || 'ville ?'})`;
export const line = (o: Offer) => `${head(o)}${o.est ? `\n  ${o.est.client ? `Ton client paie ${eur(o.est.client)}${o.est.marche ? ` (prix du marché ≈ ${eur(o.est.marche)})` : ''}` : `À afficher ${eur(o.est.affiche)}, à vendre ≈ ${eur(o.est.resale)} en ${o.est.delai.jours} jours environ (${o.est.n} annonces comparées)`}\n  Frais ${eur(o.est.frais)}${o.est.rep.mid ? `, réparations ≈ ${eur(o.est.rep.mid)}` : ''} → bénéfice final ≈ ${eur(o.est.profit)}. Ne paie pas plus de ${eur(o.est.max)}` : ''}${[...o.flags, ...(o.rep?.repairs.map(r => r.label) ?? []), ...o.care].length ? `\n  ⚠️ ${[...o.flags, ...(o.rep?.repairs.map(r => r.label) ?? []), ...o.care].slice(0, 4).join(' ; ')}` : ''}\n  ${o.url}`;
/** L'analyse complète, en texte (Telegram, voix). */
export function dossierText(o: Offer, cfg: FlipCfg): string {
  const v = verdictOf(o, cfg), e = o.est, r = o.rep, f = o.fiche, p = pro(o, cfg), L: string[] = [`🚘 ${head(o)}`, `➡️ ${v.titre}. ${v.why}`, ...(p ? [`Note ${p.score}/100, estimation ${p.confiance}${p.pourquoi.length ? ` (${p.pourquoi.join(', ')})` : ''}`] : [])];
  if (r?.resume) L.push('', r.resume);
  if (e) L.push('', '💶 Le calcul', e.client ? `• Ton client paie : ${eur(e.client)}${e.marche ? ` (sans lui, elle se revendrait ≈ ${eur(e.marche)})` : ''}` : `• Vente prudente : ${eur(e.resale)} (${e.n} annonces semblables, la plupart entre ${eur(e.bas)} et ${eur(e.haut)}${e.median ? `, AutoScout24 dit ${eur(e.median)}` : ''})`, `• Prix demandé : −${eur(o.price)}`, ...e.couts.map(c => `• ${c.label} : −${eur(c.eur)}${c.why ? ` (${c.why})` : ''}`), ...(e.rep.mid ? [`• Réparations : −${eur(e.rep.mid)} (entre ${eur(e.rep.min)} et ${eur(e.rep.max)})`] : []),
    `= Bénéfice final ≈ ${eur(e.profit)} avant impôts, en ${e.delai.jours} jours environ. Si tout va mal : ${eur(e.pire)}`, '', ...(e.client ? [] : [`🏷️ Prix conseillé : affiche ${eur(e.affiche)}, accepte jusqu'à ${eur(e.resale)}, ${eur(e.rapide)} pour vendre vite`]), `🤝 Ne paie pas plus de ${eur(e.max)}. À ${eur(p!.zero)} tu ne gagnes plus rien`, `💼 À sortir en tout : ${eur(p!.cash)}, pour ${p!.rendement} % de gain${p!.net != null ? `. Après ${cfg.impot} % d'impôts : ${eur(p!.net)}` : ''}`,
    ...(p!.offres.length ? ['', '🗣️ Pour négocier', ...p!.offres.map(x => `• ${x.label} : ${eur(x.eur)}. ${x.dire}`)] : []), ...(p!.args.length ? [`Arguments : ${p!.args.join(' ; ')}`] : []));
  const bad = [...o.flags.map(x => `• ${x}`), ...(r?.repairs.map(x => `• ${x.label} : ${x.min} à ${x.max} € (${x.src === 'photo' ? 'vu sur une photo, à confirmer' : 'écrit'} : « ${x.quote} »)`) ?? [])];
  L.push('', '🔧 Défauts', ...(bad.length ? bad : ['• Aucun défaut écrit dans l\'annonce. Ça ne veut pas dire qu\'il n\'y en a pas']));
  if (r?.done.length) L.push('', '✅ Déjà fait', ...r.done.map(x => `• ${x}`));
  if (o.care.length) L.push('', '⚠️ Attention', ...o.care.map(x => `• ${x}`));
  if (p?.faibles.length) L.push('', '🔎 Points faibles connus de ce modèle', ...p.faibles.map(x => `• ${x}`));
  const q = r?.questions ?? []; if (q.length) L.push('', '❓ À demander', ...q.map(x => `• ${x}`));
  if (r?.by === 'simple') L.push('', 'Lecture rapide par mots-clés : le cerveau n\'était pas disponible, relance l\'analyse plus tard.');
  if (f?.carpass) L.push('', `Car-Pass : ${f.carpass}`);
  return `${L.join('\n')}\n${o.url}`;
}
export async function jobFlip(): Promise<string> {
  const cfg = await flipCfg(); if (!cfg.alerts) return 'éteint';
  const forClients = await (await import('./flip-order.js')).ordersAuto().catch(e => { console.warn('[flip] clients', (e as Error).message); return null; });
  if (forClients) await (await import('../notifications/digest.js')).addToDigest(forClients);
  const s = await flipScan(), seen = new Set(await kvJson<string[]>(K.seen, [])), hide = new Set(await kvJson<string[]>(K.hide, []));
  // Voitures suivies : baisse de prix ou annonce retirée, dites une fois (Kouider seul reçoit ce message)
  const moved = (await raw()).filter(d => d.etat === 'a_voir' && ((d.changeLe === day() && d.avant && d.demande && d.demande < d.avant) || d.partie === day()) && !seen.has(`m:${d.id}:${d.partie ?? d.demande}`));
  if (moved.length) {
    await (await import('../notifications/digest.js')).addToDigest(`🚘 Voitures que tu suis :\n${moved.map(d => (d.partie ? `• ${d.title} : annonce retirée, sans doute vendue` : `• ${d.title} : baissée de ${eur(d.avant!)} à ${eur(d.demande!)}\n  ${d.url}`)).join('\n')}`);
    moved.forEach(d => seen.add(`m:${d.id}:${d.partie ?? d.demande}`)); await kvPut(K.seen, [...seen].slice(-500));
  }
  // Réglage « alerte immédiate », éteint par défaut : seulement la perle rare, une par passage
  const rare = cfg.vite ? s.offers.find(o => isGood(o, cfg) && !seen.has(o.id) && !hide.has(o.id) && o.est!.profit >= cfg.minProfit * 2 && (pro(o, cfg)?.score ?? 0) >= 75) : undefined;
  if (rare) { const { tg } = await import('./ai-util.js'); await tg(`🚘 Belle affaire, va vite :\n• ${line(rare)}\nEstimation sur des prix demandés : va la voir avant de payer.`); seen.add(rare.id); await kvPut(K.seen, [...seen].slice(-500)); }
  // Bonne affaire déjà vue dont le prix baisse : dite une fois par prix
  const lower = s.offers.filter(o => isGood(o, cfg) && seen.has(o.id) && !hide.has(o.id) && o.was && o.hist?.at(-1)?.d === day() && !seen.has(`p:${o.id}:${o.price}`)).slice(0, 2);
  if (lower.length) { await (await import('../notifications/digest.js')).addToDigest(`🚘 Prix en baisse : ${lower.map(o => `${o.model} ${o.year ?? ''}, ${eur(o.was!)} → ${eur(o.price)}`).join(' ; ')}\n${lower.map(o => o.url).join('\n')}`); lower.forEach(o => seen.add(`p:${o.id}:${o.price}`)); await kvPut(K.seen, [...seen].slice(-500)); }
  const fresh = s.offers.filter(o => isGood(o, cfg) && !seen.has(o.id) && !hide.has(o.id)).slice(0, 3);
  if (fresh.length) {
    await (await import('../notifications/digest.js')).addToDigest(`🚘 Voitures à revendre : ${fresh.map(o => `${o.model} ${eur(o.price)}`).join(', ')}\n${fresh.map(o => `• ${line(o)}`).join('\n')}\nEstimation sur des prix demandés : va la voir avant de payer.`);
    await kvPut(K.seen, [...seen, ...fresh.map(o => o.id)].slice(-500));
  }
  return `${s.looked} annonces, ${s.offers.filter(o => isGood(o, cfg)).length} bonne(s), ${fresh.length} nouvelle(s)${s.notes.length ? ` — ${s.notes.join(' ')}` : ''}`;
}
/** Widget d'accueil : une seule chose. D'abord une voiture à lui qui dort, sinon la meilleure affaire du moment. */
export async function flipNext(): Promise<{ k: string; tag: string; title: string; why: string; url?: string } | null> {
  const all = await raw(), v = all.filter(d => d.etat === 'a_voir' && d.visite?.d === day()).sort((a, b) => a.visite!.h.localeCompare(b.visite!.h))[0];
  if (v) return { k: `auto:${v.id}`, tag: 'VISITE AUJOURD\'HUI', title: `${v.visite!.h.replace(':', 'h')} · ${v.title}`, why: v.plan ? `ne paie pas plus de ${eur(view(v).max!)}` : 'prends la liste des contrôles', ...(v.infos?.maps ? { url: v.infos.maps } : {}) };
  const l = all.filter(d => ['achetee', 'en_vente'].includes(d.etat)).map(view), today = Date.parse(day());
  const down = l.find(d => d.conseil); if (down) return { k: `auto:${down.id}`, tag: 'VOITURE À VENDRE', title: `Baisse à ${eur(down.conseil!.prix)} : ${down.title}`, why: `en vente depuis ${down.conseil!.jours} jours` };
  const slow = l.find(d => d.etat === 'en_vente' && d.venteLe && today - Date.parse(d.venteLe) >= 21 * 86_400_000), idle = l.find(d => d.etat === 'achetee' && (d.math.jours ?? 0) >= 5);
  if (slow) return { k: `auto:${slow.id}`, tag: 'VOITURE À VENDRE', title: `Baisse le prix : ${slow.title}`, why: `en vente depuis ${Math.round((today - Date.parse(slow.venteLe!)) / 86_400_000)} jours` };
  if (idle) return { k: `auto:${idle.id}`, tag: 'VOITURE À VENDRE', title: `Mets en vente : ${idle.title}`, why: `achetée il y a ${idle.math.jours} jours` };
  const t = await kvJson<{ id: string; title: string; price: number; profit: number; url: string } | null>(K.top, null);
  return t ? { k: `affaire:${t.id}`, tag: 'VOITURE À REVENDRE', title: `${t.title} à ${eur(t.price)}`, why: `≈ ${eur(t.profit)} à gagner, à vérifier`, url: t.url } : null;
}

export async function flipTool(i: Record<string, unknown>): Promise<string> {
  const find = async () => { const q = slug(String(i['voiture'] ?? '')); const l = await flipDeals(); const d = l.filter(x => x.etat !== 'laissee' && (x.id === i['voiture'] || (q && slug(x.title).includes(q)))); const open = d.filter(x => x.etat !== 'vendue');
    const r = open.length ? open : d; if (!r.length) throw new FlipError(`Je ne trouve pas cette voiture. Tes voitures : ${l.map(x => x.title).join(', ') || 'aucune'}.`); if (r.length > 1) throw new FlipError(`Laquelle ? ${r.map(x => `${x.title} (${x.id})`).join(', ')}`); return r[0]!; };
  try {
    switch (i['action']) {
      case 'chercher': case 'affaires': case 'client': {
        // Une voiture précise (« cherche une Audi A3 2017 ») ou un prix de client : recherche sur mesure, jamais le passage général
        if (i['action'] === 'client' || i['prix_client'] || (i['action'] === 'chercher' && i['voiture'])) return await (await import('./flip-order.js')).orderTool(i);
        if (i['action'] === 'chercher') { const r = await Promise.race([flipScan(), new Promise<null>(x => setTimeout(() => x(null), 45_000))]); if (!r) return 'La recherche est lancée, elle prend 2 à 4 minutes. Le résultat sera dans l\'app, page Achat-revente (pas de message Telegram : ne le promets pas). Dernier passage terminé :\n' + await flipTool({ action: 'affaires' }); }
        const v = await flipView(), good = v.offers.filter(o => o.good), l = (good.length ? good : v.offers).slice(0, 5);
        if (!v.at) return 'Aucune recherche encore terminée.';
        return `${v.looked} annonces regardées (${new Date(v.at).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', dateStyle: 'short', timeStyle: 'short' })}), budget ${eur(v.cfg.budget)}.${v.notes.length ? ` ${v.notes.join(' ')}` : ''}\n${good.length ? `${good.length} bonne(s) affaire(s) :` : l.length ? 'Aucune vraie bonne affaire. Les moins mauvaises, à vérifier :' : 'Rien d\'intéressant en ce moment.'}\n${l.map(o => `• ${line(o)}`).join('\n')}`;
      }
      case 'analyser': {
        const q = String(i['voiture'] ?? ''), v = i['url'] ? null : await flipView(), hit = v ? [...v.clients.flatMap(c => c.offers), ...v.links, ...v.offers].find(o => o.id === q || slug(`${o.model} ${o.year}`).includes(slug(q))) : null;
        if (!i['url'] && !hit) return 'Envoie-moi le lien de l\'annonce AutoScout24 ou 2ememain, et je l\'analyse en entier.';
        return dossierText(await flipAnalyse({ ...(i['url'] ? { url: i['url'] } : { id: hit!.id, order: v!.clients.find(c => c.offers.some(o => o === hit))?.id }), client: i['prix_client'], gain: i['benefice_min'] }), await flipCfg());
      }
      case 'cote': { const c = await flipCote({ model: i['voiture'], year: i['annee'], km: i['km'], price: i['montant'] }), e = c.est;
        return `${c.model} ${c.year}${c.km ? `, ${kms(c.km)}` : ''} : à vendre ≈ ${eur(e.resale)} (affiche ${eur(e.affiche)}, ${eur(e.rapide)} pour vendre vite), en ${e.delai.jours} jours environ. ${e.n} voitures semblables, la plupart entre ${eur(e.bas)} et ${eur(e.haut)}.\nPour la revendre, ne paie pas plus de ${eur(e.max)} (sans réparation).${c.price ? ` À ${eur(c.price)} : bénéfice ≈ ${eur(e.profit)}.` : ''}${c.faibles.length ? `\nÀ vérifier : ${c.faibles.join(' ; ')}` : ''}\nEstimation sur des prix demandés.`; }
      case 'marche': { const v = await flipView(), l = v.marche.filter(m => m.offres || m.prix).slice(0, 8); return l.length ? `Les modèles qui rapportent le plus en ce moment :\n${l.map(m => `• ${m.model} : ${m.bonnes ? `${m.bonnes} à aller voir, ` : ''}${m.gain != null ? `≈ ${eur(m.gain)} net sur les meilleures` : 'rien d\'intéressant'}${m.jours != null ? `, annonces parties en ${m.jours} jours environ` : ''}`).join('\n')}` : 'Pas encore de données : lance une recherche.'; }
      case 'visite': { const m = String(i['quand'] ?? '').match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/); if (!m) return 'Quel jour et à quelle heure ?'; return (await flipAct((await find()).id, 'visite', { d: m[1], h: m[2] })).message; }
      case 'defaut': { const q = slug(String(i['detail'] ?? '')), hit = Object.entries(REPAIRS).find(([k, c]) => k !== 'autre' && (slug(c[0]).includes(q) || q.includes(slug(k)) || c[3].test(q.replace(/-/g, ' ')))); if (!q || !hit) return 'Quel défaut ? Par exemple : pneus, embrayage, freins, rouille.';
        const d = await find(); if (d.trouve?.includes(hit[0])) return `${hit[1][0]} est déjà noté${d.max != null ? `. Ne paie pas plus de ${eur(d.max)}` : ''}.`; return (await flipAct(d.id, 'defaut', { piece: hit[0] })).message; }
      case 'offre': return (await flipAct((await find()).id, 'offre', { eur: i['montant'] })).message;
      case 'carpass': { const d = await find(), r = await flipAct(d.id, 'carpass', { texte: i['detail'] }), c = r.deal!.carpass!; return [`${c.titre}.`, ...c.alertes.map(x => `⚠️ ${x}`), ...c.lignes].join('\n'); }
      case 'annonce': { const a = (await import('./flip-docs.js')).saleAd(await find()); return `${a.titre}\n\n${a.fr}\n\n— Néerlandais —\n${a.nl}${a.manque.length ? `\n\nÀ compléter avant de publier : ${a.manque.join(', ')}.` : ''}`; }
      case 'contrat': case 'registre': {
        if (inAssociateContext()) return 'Le document se télécharge dans l\'app, page Achat-revente.';
        const D = await import('./flip-docs.js'), f = i['action'] === 'contrat' ? await D.contractPdf(await find(), { type: i['detail'] === 'achat' ? 'achat' : 'vente', prix: i['montant'] }) : await D.registerXlsx(await flipDeals(), assocName());
        await (await import('../actions/handlers/nexus-relay.js')).queueTelegramFile(f.base64, f.name, i['action'] === 'contrat' ? '🚘 Contrat à compléter et signer en deux exemplaires' : '🚘 Registre de tes achats et ventes'); return 'Le document part sur Telegram.'; }
      case 'bilan': { const l = await flipDeals(), t = totals(l), b = bilan(l); if (!t.vendues) return `Aucune voiture vendue pour le moment. Argent bloqué : ${eur(t.bloque)}.`; return `${t.vendues} vendue(s), bénéfice ${eur(t.gain)} (${eur(t.moyen ?? 0)} par voiture)${b.rendement != null ? `, ${b.rendement} % de l'argent mis` : ''}${t.jours != null ? `, ${t.jours} jours en moyenne` : ''}.${b.ecart != null ? ` Par rapport aux prévisions : ${b.ecart >= 0 ? '+' : '−'}${eur(Math.abs(b.ecart))} par voiture.` : ''}${b.mieux ? ` Meilleure : ${b.mieux.title}, ${eur(b.mieux.gain)}.` : ''} Argent bloqué : ${eur(t.bloque)}.`; }
      case 'mes_voitures': { const l = await flipDeals(), t = totals(l); return l.length ? `${l.filter(d => d.etat !== 'laissee').map(d => `• ${d.title} — ${LABEL[d.etat]}${d.achat != null ? `, coût ${eur(d.math.cout)}` : ''}${d.math.gain != null ? `, bénéfice ${eur(d.math.gain)}` : d.math.prevu != null ? `, bénéfice prévu ${eur(d.math.prevu)}` : ''}${d.shared ? ', partagée' : ''}`).join('\n')}\nTotal : ${t.vendues} vendue(s), bénéfice ${eur(t.gain)}, argent bloqué ${eur(t.bloque)}.` : 'Aucune voiture suivie pour le moment.'; }
      case 'ajouter': return (await flipAdd({ title: i['voiture'], demande: i['montant'], url: i['url'], year: i['annee'], km: i['km'], solo: i['solo'] })).message;
      case 'achetee': return (await flipAct((await find()).id, 'achetee', { achat: i['montant'], karim: i['part_associe'] })).message;
      case 'frais': return (await flipAct((await find()).id, 'frais', { eur: i['montant'], label: i['detail'] })).message;
      case 'en_vente': return (await flipAct((await find()).id, 'en_vente', { prix: i['montant'] })).message;
      case 'vendue': return (await flipAct((await find()).id, 'vendue', { vendu: i['montant'] })).message;
      case 'laissee': return (await flipAct((await find()).id, 'laissee', {})).message;
      case 'reglages': { const c = await flipCfg(), add = String(i['modele_plus'] ?? '').trim(), del = slug(String(i['modele_moins'] ?? '')); const n = await setFlipCfg({ budget: i['budget'], kmMax: i['km_max'], yearMin: i['annee_min'], frais: i['frais'], minProfit: i['benefice_min'], alerts: i['alertes'], vite: i['alerte_immediate'], essence: i['essence_seulement'], particulier: i['particuliers_seulement'], auto: i['automatique_seulement'], lez: i['autorisee_bruxelles'], distMax: i['distance_max'], impot: i['impot'], assurance: i['assurance'], garde: i['garde'], models: [...c.models.filter(m => !del || slug(m) !== del), ...(add ? [add] : [])] });
        return `Recherche : budget ${eur(n.budget)}, ${kms(n.kmMax)} maximum, à partir de ${n.yearMin}, réserve pour imprévus ${eur(n.frais)}, assurance ${eur(n.assurance)} par mois, voiture gardée ${n.garde === 'rue' ? 'dans la rue (plaque et assurance comptées)' : 'sur un terrain privé (plateau compté, pas d\'assurance)'}, bénéfice final voulu ${eur(n.minProfit)}${[n.essence ? 'sans diesel' : '', n.particulier ? 'particuliers seulement' : '', n.auto ? 'boîte automatique seulement' : '', n.lez ? 'autorisées à Bruxelles seulement' : '', n.distMax ? `à ${n.distMax} km au plus` : '', n.impot ? `${n.impot} % d'impôts comptés` : ''].filter(Boolean).map(x => `, ${x}`).join('')}, alertes ${n.alerts ? 'allumées' : 'éteintes'}. Modèles : ${n.models.join(', ')}.`; }
      default: return 'Action inconnue.';
    }
  } catch (e) { if (e instanceof FlipError) return `❌ ${e.message}`; throw e; }
}
const LABEL: Record<Etat, string> = { a_voir: 'à voir', achetee: 'achetée', en_vente: 'en vente', vendue: 'vendue', laissee: 'laissée' };
