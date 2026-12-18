// ACHAT-REVENTE AUTO (18/12/2026, Kouider : « rajoute des trucs pour l'achat-revente de voitures avec Karim, et que Dzaryx cherche sur
// AutoScout et 2ememain des voitures pas chères à revendre »).
// - 4 passages par jour : pages publiques des deux sites, uniquement celles que leur robots.txt autorise (jamais /lrp/api/search ni /lst?…),
//   une page à la fois avec une pause. Site qui refuse = on s'arrête et on le dit, jamais de contournement.
// - Rien n'est acheté, réservé ni envoyé à un vendeur. Aucun nom ni numéro de vendeur gardé.
// - Nouvelles affaires rangées dans le message groupé (digest), jamais un message de plus.
import { sectionOpen } from '../auth/assoc-scope.js';
import { kvJson, kvPut } from './ai-util.js';
import { assocActive, assocName, inAssociateContext } from '../auth/associate.js';
import { CHECKS, DEFAULT_CFG, cautions, cleanKm, dealMath, estimate, firstOffer, redFlags, sameModel, sellerMessages, slug, type Ad, type Comp, type Est, type Etat, type FlipCfg, type FlipDeal, type Who } from './flip-core.js';

const K = { cfg: 'flip:cfg', ads: 'flip:ads', cmp: 'flip:cmp', seen: 'flip:seen', hide: 'flip:hide', deals: 'flip:deals', top: 'flip:top' };
const AS = 'https://www.autoscout24.be', EM = 'https://www.2ememain.be';
const PAUSE = 1300, CMP_DAYS = 4, MAX_CMP = 70, MAX_READ = 24;
export class FlipError extends Error {}
export interface Offer extends Omit<Ad, 'text'> { est: Est; flags: string[]; care: string[]; seenAt: string; checked: boolean }
interface Store { at: string; offers: Offer[]; looked: number; notes: string[] }
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
const kms = (n: number | null | undefined) => (n ? `${n.toLocaleString('fr-FR').replace(/\s/g, ' ')} km` : 'km inconnus');
const clamp = (v: unknown, lo: number, hi: number, fb: number) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fb; };
const me = (): Who => (inAssociateContext() ? 'karim' : 'kouider');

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
    frais: clamp(b['frais'], 0, 10_000, c.frais), minProfit: clamp(b['minProfit'], 0, 20_000, c.minProfit), alerts: typeof b['alerts'] === 'boolean' ? b['alerts'] : c.alerts, models };
  await kvPut(K.cfg, n); return n;
}

// ── Lecture des pages ────────────────────────────────────────────────────────
class Blocked extends Error {}
async function page(url: string): Promise<string | null> {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'fr-BE,fr;q=0.9' }, signal: AbortSignal.timeout(25_000) });
  if (r.status === 404 || r.status === 410) return null;
  if ([401, 403, 429].includes(r.status)) throw new Blocked(`refus ${r.status}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
type J = Record<string, any>;
const nextData = (h: string | null): J | null => { const m = h?.match(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s); if (!m) return null; try { return (JSON.parse(m[1]!) as J)['props']?.['pageProps'] ?? null; } catch { return null; } };

export function parseAS(p: J | null, model: string): Ad[] {
  return ((p?.['listings'] ?? []) as J[]).flatMap(x => {
    const v = x['vehicle'] ?? {}, t = x['tracking'] ?? {}, price = Number(x['price']?.['priceRaw'] ?? t['price']), year = Number(String(t['firstRegistration'] ?? '').slice(-4)) || null;
    if (!x['url'] || !(price > 0) || v['isCurrentlyDamaged']) return [];
    const title = `${v['make'] ?? ''} ${v['model'] ?? ''} ${v['modelVersionInput'] ?? ''}`.replace(/\s+/g, ' ').trim();
    if (!sameModel(model, title, String(v['modelGroup'] ?? v['model'] ?? ''))) return [];
    return [{ id: `as:${x['id']}`, site: 'autoscout24' as const, url: `${AS}${x['url']}`, model, title: title.slice(0, 90), price, year, km: cleanKm(t['mileage'], year), fuel: String(v['fuel'] ?? ''),
      city: String(x['location']?.['city'] ?? ''), priv: x['seller']?.['type'] === 'PrivateSeller', ...(x['images']?.[0] ? { img: String(x['images'][0]) } : {}), text: title }];
  });
}
export function parseEM(p: J | null, model: string): Ad[] {
  return ((p?.['searchRequestAndResponse']?.['listings'] ?? []) as J[]).flatMap(x => {
    const a = (k: string) => (x['attributes'] as J[] | undefined)?.find(y => y['key'] === k)?.['value'] as string | undefined;
    const pi = x['priceInfo'] ?? {}, price = Number(pi['priceCents']) / 100, year = Number(a('constructionYear')) || null, title = String(x['title'] ?? '').replace(/\s+/g, ' ').trim();
    if (!['FIXED', 'MIN_BID'].includes(pi['priceType']) || !(price > 0) || !x['vipUrl'] || !sameModel(model, title, a('model'))) return [];
    const img = x['imageUrls']?.[0] as string | undefined, si = x['sellerInformation'] ?? {};
    return [{ id: `em:${x['itemId']}`, site: '2ememain' as const, url: `${EM}${x['vipUrl']}`, model, title: title.slice(0, 90), price, year, km: cleanKm(a('mileage'), year), fuel: a('fuel') ?? '',
      city: String(x['location']?.['cityName'] ?? ''), priv: !si['showWebsiteUrl'], ...(img ? { img: img.startsWith('//') ? `https:${img}` : img } : {}), ...(pi['priceType'] === 'MIN_BID' ? { start: true } : {}),
      ...(a('carPassUrl') ? { carpass: a('carPassUrl') } : {}), text: `${title} ${x['categorySpecificDescription'] ?? x['description'] ?? ''}` }];
  });
}
/** Texte complet d'une annonce : les défauts y sont écrits, pas dans la liste. null = annonce retirée. */
async function readAd(o: Ad): Promise<string | null> {
  const h = await page(o.url);
  if (!h) return null;
  const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&\w+;/g, ' ');
  if (o.site === 'autoscout24') { const d = nextData(h)?.['listingDetails']; return d ? strip(`${d['description'] ?? ''}`) : null; }
  // Plusieurs « description » dans la page, dont une coupée : on garde la plus longue
  return [...h.matchAll(/"description":"((?:[^"\\]|\\.)*)"/g)].map(m => { try { return strip(JSON.parse(`"${m[1]}"`) as string); } catch { return ''; } }).sort((a, b) => b.length - a.length)[0] ?? '';
}

let running: Promise<Store> | null = null;
export const flipScanning = () => !!running;
/** Une seule recherche à la fois, même si l'app, Telegram et l'horloge la demandent ensemble. */
export function flipScan(): Promise<Store> { running ??= scan().finally(() => { running = null; }); return running; }

async function scan(): Promise<Store> {
  const cfg = await flipCfg(), notes: string[] = [], ads: Ad[] = [], down = new Set<Site>();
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
  const toComp = (a: Ad): Comp => ({ id: a.id, p: a.price, y: a.year!, km: a.km, f: a.fuel, priv: a.priv });
  const live = new Map<string, Comp[]>();
  for (const a of ads) if (a.site === '2ememain' && okComp(a)) live.set(a.model, [...(live.get(a.model) ?? []), toComp(a)]);
  const uniq = [...new Map(ads.map(a => [a.id, a])).values()];
  const cand = uniq.filter(a => a.price <= cfg.budget && a.price >= 500 && a.year && a.year >= cfg.yearMin && (a.km ?? 0) <= cfg.kmMax && !redFlags(a.text ?? a.title).length);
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
  const dup = new Set<string>(), offers: Offer[] = [];
  const ranked = cand.map(a => ({ a, e: estimate(a, compsOf(a), cfg) })).filter((x): x is { a: Ad; e: Est } => !!x.e && x.e.profit > 0 && !(x.a.start && x.a.price < x.e.resale * 0.5)).sort((x, y) => y.e.profit - x.e.profit);
  let read = 0;
  for (const { a, e } of ranked) {
    const k = `${a.model}|${a.year}|${a.km}|${a.price}`; if (a.km && dup.has(k)) continue; dup.add(k);
    const old = prev.get(a.id); let flags: string[] = [], checked = false, care = cautions(a, e);
    if (old?.checked && old.price === a.price) { flags = old.flags; care = old.care; checked = true; }
    else if (e.profit >= cfg.minProfit && read < MAX_READ && !down.has(a.site)) {
      read++; const t = await get(a.site, async () => ({ t: await readAd(a) }));
      if (t) { if (t.t === null) continue; flags = redFlags(`${a.title} . ${t.t}`); care = cautions(a, e, t.t); checked = true; }
    }
    const { text: _t, ...rest } = a;
    offers.push({ ...rest, est: e, flags, care, seenAt: old?.seenAt ?? new Date().toISOString(), checked });
    if (offers.length >= 60) break;
  }
  const s: Store = { at: new Date().toISOString(), looked: uniq.length, offers, notes };
  await kvPut(K.ads, s, 14 * 86_400);
  await saveTop(s, cfg);
  return s;
}

/** Bonne affaire = bénéfice voulu atteint, au moins 10 annonces comparées, annonce lue en entier, aucun défaut écrit, prix crédible et vrai prix affiché. */
export const isGood = (o: Offer, cfg: Pick<FlipCfg, 'minProfit'>) => o.checked && o.est.sure && !o.care.some(c => /ne dit rien/.test(c)) && !o.flags.length && !o.start && !!o.km && o.est.profit >= cfg.minProfit && o.price >= o.est.resale * 0.5;
async function saveTop(s: Store, cfg: FlipCfg): Promise<void> {
  const hide = new Set(await kvJson<string[]>(K.hide, [])), o = s.offers.find(x => isGood(x, cfg) && !hide.has(x.id));
  await kvPut(K.top, o ? { id: o.id, title: `${o.model} ${o.year}`, price: o.price, profit: o.est.profit, url: o.url, at: s.at } : null, 2 * 86_400);
}

export async function flipView() {
  const [cfg, s, hide, deals] = await Promise.all([flipCfg(), kvJson<Store | null>(K.ads, null), kvJson<string[]>(K.hide, []), flipDeals()]);
  const h = new Set(hide), taken = new Set(deals.map(d => d.url).filter(Boolean));
  const offers = (s?.offers ?? []).filter(o => !h.has(o.id) && !taken.has(o.url)).map(o => ({ ...o, good: isGood(o, cfg), offer: firstOffer(o.price, o.est.max), messages: sellerMessages(`${o.model} ${o.year ?? ''}`.trim(), o.price, firstOffer(o.price, o.est.max)) }));
  if (inAssociateContext() && !sectionOpen('vente')) return { cfg, at: null, looked: 0, notes: [], scanning: false, offers: [], deals, checks: CHECKS, me: me(), associe: assocName(), total: totals(deals) };   // les annonces cherchées par Kouider : fermées
  return { cfg, at: s?.at ?? null, looked: s?.looked ?? 0, notes: s?.notes ?? [], scanning: flipScanning(), offers, deals, checks: CHECKS, me: me(), associe: assocActive() ? assocName() : null, total: totals(deals) };
}
export async function flipHide(id: string): Promise<void> {
  const l = await kvJson<string[]>(K.hide, []);
  await kvPut(K.hide, [...new Set([...l, id])].slice(-400));
  const s = await kvJson<Store | null>(K.ads, null); if (s) await saveTop(s, await flipCfg());
}

// ── Ses voitures ─────────────────────────────────────────────────────────────
type View = FlipDeal & { shared: boolean; math: ReturnType<typeof dealMath> };
const shared = (d: FlipDeal) => !d.solo && assocActive();
const view = (d: FlipDeal): View => ({ ...d, shared: shared(d), math: dealMath(d, shared(d)) });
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
export async function flipAdd(b: Record<string, unknown>): Promise<{ message: string; deal: View }> {
  return lock(async () => {
    const o = b['offer'] ? (await kvJson<Store | null>(K.ads, null))?.offers.find(x => x.id === b['offer']) : undefined;
    const title = (o ? `${o.model} ${o.year ?? ''}` : String(b['title'] ?? '')).trim().slice(0, 60);
    if (!title) throw new FlipError('Quelle voiture ? Écris la marque et le modèle.');
    const l = await raw(), url = o?.url ?? (/^https:\/\//.test(String(b['url'] ?? '')) ? String(b['url']).slice(0, 300) : undefined);
    if (url && l.some(x => x.url === url)) throw new FlipError('Cette voiture est déjà dans ta liste.');
    const who = me(), dem = o?.price ?? (b['demande'] != null && b['demande'] !== '' ? money(b['demande'], 'Prix demandé', 1) : undefined);
    // Associé pas activé par Kouider = voiture à lui seul, même s'il l'active plus tard
    const d: FlipDeal = { id: uid(), at: new Date().toISOString(), by: who, title, etat: 'a_voir', solo: !assocActive() || (who === 'kouider' && b['solo'] !== false), frais: [], ...(url ? { url } : {}),
      year: o?.year ?? (Number(b['year']) || null), km: o?.km ?? (Number(b['km']) || null), ...(dem != null ? { demande: dem } : {}) };
    l.push(d); await kvPut(K.deals, l.slice(-300)); return { message: `${title} est dans tes voitures à voir.`, deal: view(d) };
  });
}
export async function flipAct(id: string, act: string, b: Record<string, unknown>): Promise<{ message: string; deal?: View }> {
  const who = me();
  if (act === 'supprimer') return lock(async () => {
    const l = await raw(), d = l.find(x => x.id === id && (!inAssociateContext() || !x.solo)); if (!d) throw new FlipError('Voiture introuvable.');
    if (d.etat === 'vendue') throw new FlipError('Elle est vendue et le bénéfice est noté : je la garde dans l\'historique.');
    await kvPut(K.deals, l.filter(x => x.id !== id)); return { message: `${d.title} retirée.` };
  });
  return edit(id, async d => {
    if (d.etat === 'vendue' && act !== 'note') throw new FlipError('Cette voiture est déjà vendue.');
    switch (act) {
      case 'achetee': {
        const p = money(b['achat'], 'Prix payé', 1), k = b['karim'] == null || b['karim'] === '' ? (who === 'karim' ? p : 0) : money(b['karim'], 'Part de l\'associé');
        if (k > p) throw new FlipError('La part de l\'associé dépasse le prix payé.');
        const a = shared(d) ? k : 0;
        Object.assign(d, { achat: p, achatPar: { kouider: Math.round((p - a) * 100) / 100, karim: a }, achatLe: d.achatLe ?? day(), etat: d.etat === 'en_vente' ? 'en_vente' : 'achetee' }); return `${d.title} achetée ${eur(p)}.`;
      }
      case 'frais': { const e = money(b['eur'], 'Montant des frais', 0.01), label = String(b['label'] ?? '').trim().slice(0, 40) || 'Frais'; d.frais.push({ id: uid(), label, eur: e, par: shared(d) && (b['par'] === 'karim' || (b['par'] == null && who === 'karim')) ? 'karim' : 'kouider', d: day() }); return `${label} : ${eur(e)} ajoutés au coût.`; }
      case 'frais_retirer': d.frais = d.frais.filter(x => x.id !== b['frais']); return 'Frais retirés.';
      case 'en_vente': { if (d.achat == null) throw new FlipError('Note d\'abord le prix que tu as payé.'); d.prix = money(b['prix'], 'Prix de vente', 1); d.etat = 'en_vente'; d.venteLe ??= day(); return `${d.title} en vente à ${eur(d.prix)}.`; }
      case 'laissee': if (d.achat != null) throw new FlipError('Tu l\'as déjà achetée : note plutôt la vente.'); d.etat = 'laissee'; return `${d.title} laissée de côté.`;
      case 'a_voir': if (d.achat != null) throw new FlipError('Elle est déjà achetée.'); d.etat = 'a_voir'; return `${d.title} à voir.`;
      case 'check': { const c = String(b['check'] ?? ''); if (!CHECKS.some(x => x.id === c)) throw new FlipError('Contrôle inconnu.'); d.checks = d.checks?.includes(c) ? d.checks.filter(x => x !== c) : [...(d.checks ?? []), c]; return 'Noté.'; }
      case 'note': d.note = String(b['note'] ?? '').trim().slice(0, 400); return 'Note gardée.';
      case 'solo': if (who === 'karim') throw new FlipError('C\'est Kouider qui choisit.'); if (!assocActive()) throw new FlipError('Aucun associé actif : cette voiture est déjà à toi seul.'); d.solo = b['solo'] === true; return d.solo ? 'À toi seul.' : `Partagée avec ${assocName()}.`;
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
const line = (o: Offer) => `${o.model} ${o.year} · ${kms(o.km)} · ${eur(o.price)} (${o.site === 'autoscout24' ? 'AutoScout24' : '2ememain'}, ${o.city || 'ville ?'})\n  Revente prudente ≈ ${eur(o.est.resale)} (${o.est.n} annonces comparées), frais ${eur(o.est.frais)} → bénéfice possible ≈ ${eur(o.est.profit)}\n  Ne paie pas plus de ${eur(o.est.max)}${[...o.flags, ...o.care].length ? `\n  ⚠️ ${[...o.flags, ...o.care].join(' ; ')}` : ''}\n  ${o.url}`;
export async function jobFlip(): Promise<string> {
  const cfg = await flipCfg(); if (!cfg.alerts) return 'éteint';
  const s = await flipScan(), seen = new Set(await kvJson<string[]>(K.seen, [])), hide = new Set(await kvJson<string[]>(K.hide, []));
  const fresh = s.offers.filter(o => isGood(o, cfg) && !seen.has(o.id) && !hide.has(o.id)).slice(0, 3);
  if (fresh.length) {
    await (await import('../notifications/digest.js')).addToDigest(`🚘 Voitures à revendre : ${fresh.map(o => `${o.model} ${eur(o.price)}`).join(', ')}\n${fresh.map(o => `• ${line(o)}`).join('\n')}\nEstimation sur des prix demandés : va la voir avant de payer.`);
    await kvPut(K.seen, [...seen, ...fresh.map(o => o.id)].slice(-500));
  }
  return `${s.looked} annonces, ${s.offers.filter(o => isGood(o, cfg)).length} bonne(s), ${fresh.length} nouvelle(s)${s.notes.length ? ` — ${s.notes.join(' ')}` : ''}`;
}
/** Widget d'accueil : une seule chose. D'abord une voiture à lui qui dort, sinon la meilleure affaire du moment. */
export async function flipNext(): Promise<{ k: string; tag: string; title: string; why: string; url?: string } | null> {
  const l = (await raw()).filter(d => ['achetee', 'en_vente'].includes(d.etat)).map(view), today = Date.parse(day());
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
      case 'chercher': case 'affaires': {
        if (i['action'] === 'chercher') { const r = await Promise.race([flipScan(), new Promise<null>(x => setTimeout(() => x(null), 45_000))]); if (!r) return 'La recherche est lancée, elle prend 2 à 4 minutes. Le résultat sera dans l\'app, page Achat-revente. Dernier passage terminé :\n' + await flipTool({ action: 'affaires' }); }
        const v = await flipView(), good = v.offers.filter(o => o.good), l = (good.length ? good : v.offers).slice(0, 5);
        if (!v.at) return 'Aucune recherche encore terminée.';
        return `${v.looked} annonces regardées (${new Date(v.at).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', dateStyle: 'short', timeStyle: 'short' })}), budget ${eur(v.cfg.budget)}.${v.notes.length ? ` ${v.notes.join(' ')}` : ''}\n${good.length ? `${good.length} bonne(s) affaire(s) :` : l.length ? 'Aucune vraie bonne affaire. Les moins mauvaises, à vérifier :' : 'Rien d\'intéressant en ce moment.'}\n${l.map(o => `• ${line(o)}`).join('\n')}`;
      }
      case 'mes_voitures': { const l = await flipDeals(), t = totals(l); return l.length ? `${l.filter(d => d.etat !== 'laissee').map(d => `• ${d.title} — ${LABEL[d.etat]}${d.achat != null ? `, coût ${eur(d.math.cout)}` : ''}${d.math.gain != null ? `, bénéfice ${eur(d.math.gain)}` : d.math.prevu != null ? `, bénéfice prévu ${eur(d.math.prevu)}` : ''}${d.shared ? ', partagée' : ''}`).join('\n')}\nTotal : ${t.vendues} vendue(s), bénéfice ${eur(t.gain)}, argent bloqué ${eur(t.bloque)}.` : 'Aucune voiture suivie pour le moment.'; }
      case 'ajouter': return (await flipAdd({ title: i['voiture'], demande: i['montant'], url: i['url'], year: i['annee'], km: i['km'], solo: i['solo'] })).message;
      case 'achetee': return (await flipAct((await find()).id, 'achetee', { achat: i['montant'], karim: i['part_associe'] })).message;
      case 'frais': return (await flipAct((await find()).id, 'frais', { eur: i['montant'], label: i['detail'] })).message;
      case 'en_vente': return (await flipAct((await find()).id, 'en_vente', { prix: i['montant'] })).message;
      case 'vendue': return (await flipAct((await find()).id, 'vendue', { vendu: i['montant'] })).message;
      case 'laissee': return (await flipAct((await find()).id, 'laissee', {})).message;
      case 'reglages': { const c = await flipCfg(), add = String(i['modele_plus'] ?? '').trim(), del = slug(String(i['modele_moins'] ?? '')); const n = await setFlipCfg({ budget: i['budget'], kmMax: i['km_max'], yearMin: i['annee_min'], frais: i['frais'], minProfit: i['benefice_min'], alerts: i['alertes'], models: [...c.models.filter(m => !del || slug(m) !== del), ...(add ? [add] : [])] });
        return `Recherche : budget ${eur(n.budget)}, ${kms(n.kmMax)} maximum, à partir de ${n.yearMin}, frais ${eur(n.frais)}, bénéfice voulu ${eur(n.minProfit)}, alertes ${n.alerts ? 'allumées' : 'éteintes'}. Modèles : ${n.models.join(', ')}.`; }
      default: return 'Action inconnue.';
    }
  } catch (e) { if (e instanceof FlipError) return `❌ ${e.message}`; throw e; }
}
const LABEL: Record<Etat, string> = { a_voir: 'à voir', achetee: 'achetée', en_vente: 'en vente', vendue: 'vendue', laissee: 'laissée' };
