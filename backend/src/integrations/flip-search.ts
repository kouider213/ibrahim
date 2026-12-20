// RECHERCHE (20/12/2026, Kouider : « il recherche pas tout le temps, je vois toujours les mêmes véhicules qu'hier »).
// Cause : on ne lisait que les premières annonces, celles que le site met en avant, donc toujours les mêmes. Maintenant : les plus RÉCENTES
// d'abord, toutes les pages, et les vrais filtres des sites (année, km, boîte, couleur, options).
// Règles : robots.txt relus le 20/12/2026. AutoScout24 interdit /lst? et /fr/lst? (sans modèle), pas les pages d'un modèle ; 2ememain interdit
// /lrp/api/search. Une seule page à la fois par site pour TOUT Dzaryx, avec une pause ; refus du site = on s'arrête et on le dit.
import { kvJson, kvPut } from './ai-util.js';
import { cleanKm, gear, redFlags, sameModel, slug, type Ad, type Comp, type Site } from './flip-core.js';
import { norm } from './flip-signals.js';

export const AS = 'https://www.autoscout24.be', EM = 'https://www.2ememain.be';
const PAUSE = process.env['FLIP_TEST'] && !process.env['LIVE'] ? 0 : 1300, DAY = 86_400_000;
const NAME: Record<Site, string> = { autoscout24: 'AutoScout24', '2ememain': '2ememain' };
type J = Record<string, any>;

export class Blocked extends Error {}
export async function page(url: string): Promise<string | null> {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'fr-BE,fr;q=0.9' }, signal: AbortSignal.timeout(25_000) });
  if (r.status === 404 || r.status === 410) return null;
  if ([401, 403, 429].includes(r.status)) throw new Blocked(`refus ${r.status}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
export const nextData = (h: string | null): J | null => { const m = h?.match(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s); if (!m) return null; try { return (JSON.parse(m[1]!) as J)['props']?.['pageProps'] ?? null; } catch { return null; } };

// File d'attente commune : deux recherches en même temps ne doublent jamais la cadence sur un site
const line: Record<Site, Promise<unknown>> = { autoscout24: Promise.resolve(), '2ememain': Promise.resolve() }, last: Record<Site, number> = { autoscout24: 0, '2ememain': 0 }, blocked: Record<Site, number> = { autoscout24: 0, '2ememain': 0 };
export interface Gate { down: Set<Site>; pages: number; get: <T>(site: Site, f: () => Promise<T>) => Promise<T | null> }
/** Un site qui refuse n'est plus demandé pendant 2 heures. */
export function gate(notes: string[]): Gate {
  const g: Gate = { down: new Set(), pages: 0, get: <T>(site: Site, f: () => Promise<T>): Promise<T | null> => {
    const run = async (): Promise<T | null> => {
      if (g.down.has(site)) return null;
      if (Date.now() - blocked[site] < 2 * 3_600_000) { g.down.add(site); notes.push(`${NAME[site]} a refusé la recherche tout à l'heure : je réessaie un peu plus tard.`); return null; }
      const w = last[site] + PAUSE - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w));
      last[site] = Date.now();
      try { const x = await f(); g.pages++; return x; } catch (e) {
        if (e instanceof Blocked) { blocked[site] = Date.now(); g.down.add(site); notes.push(`${NAME[site]} a refusé la recherche cette fois-ci.`); } else console.warn(`[flip] ${site}`, (e as Error).message);
        return null;
      }
    };
    const p = line[site].then(run, run); line[site] = p.catch(() => {}); return p;
  } };
  return g;
}

// ── Lecture des listes ───────────────────────────────────────────────────────
export function parseAS(p: J | null, model: string, allow = ''): Ad[] {
  return ((p?.['listings'] ?? []) as J[]).flatMap(x => {
    const v = x['vehicle'] ?? {}, t = x['tracking'] ?? {}, price = Number(x['price']?.['priceRaw'] ?? t['price']), year = Number(String(t['firstRegistration'] ?? '').slice(-4)) || null;
    if (!x['url'] || !(price > 0) || v['isCurrentlyDamaged']) return [];
    const title = `${v['make'] ?? ''} ${v['model'] ?? ''} ${v['modelVersionInput'] ?? ''}`.replace(/\s+/g, ' ').trim();
    if (!sameModel(model, title, String(v['modelGroup'] ?? v['model'] ?? ''), allow)) return [];
    return [{ id: `as:${x['id']}`, site: 'autoscout24' as const, url: `${AS}${x['url']}`, model, title: title.slice(0, 140), price, year, km: cleanKm(t['mileage'], year), fuel: String(v['fuel'] ?? ''),
      city: String(x['location']?.['city'] ?? ''), priv: x['seller']?.['type'] === 'PrivateSeller', pro: x['seller']?.['type'] !== 'PrivateSeller', ...(v['transmission'] ? { boite: String(v['transmission']) } : {}), ...(x['images']?.[0] ? { img: String(x['images'][0]) } : {}),
      ...(v['variant'] ? { caisse: String(v['variant']) } : {}), ...([1, 2, 3].includes(x['price']?.['priceEvaluation']) ? { avis: Number(x['price']['priceEvaluation']) } : {}), text: `${title} . ${v['subtitle'] ?? ''}` }];
  });
}
const MOIS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
/** « Aujourd'hui », « Hier », « 15 déc. 26 » → 2026-12-15. */
export function emDay(s: unknown, now = Date.now()): string | undefined {
  const t = norm(String(s ?? '')).trim(), iso = (d: number) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
  if (/^aujourd/.test(t)) return iso(now); if (/^hier/.test(t)) return iso(now - DAY); if (/^avant-hier/.test(t)) return iso(now - 2 * DAY);
  const m = t.match(/^(\d{1,2}) ([a-z]+)\.? (\d{2})$/), k = m ? MOIS.findIndex(x => m[2]!.startsWith(x)) : -1; return m && k >= 0 ? `20${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : undefined;
}
export function parseEM(p: J | null, model: string, allow = ''): Ad[] {
  return ((p?.['searchRequestAndResponse']?.['listings'] ?? []) as J[]).flatMap(x => {
    const at = (k: string) => (x['attributes'] as J[] | undefined)?.find(y => y['key'] === k), a = (k: string) => at(k)?.['value'] as string | undefined;
    const pi = x['priceInfo'] ?? {}, price = Number(pi['priceCents']) / 100, year = Number(a('constructionYear')) || null, title = String(x['title'] ?? '').replace(/\s+/g, ' ').trim();
    if (!['FIXED', 'MIN_BID'].includes(pi['priceType']) || !(price > 0) || !x['vipUrl'] || !sameModel(model, title, a('model'), allow)) return [];
    const img = x['imageUrls']?.[0] as string | undefined, adv = ((x['extendedAttributes'] ?? []) as J[]).find(y => y['key'] === 'advertiser')?.['value'] as string | undefined, jour = emDay(x['date']), opts = at('options')?.['values'] as string[] | undefined;   // 19/12 : avant, les garages étaient tous pris pour des particuliers
    return [{ id: `em:${x['itemId']}`, site: '2ememain' as const, url: `${EM}${x['vipUrl']}`, model, title: title.slice(0, 140), price, year, km: cleanKm(a('mileage'), year), fuel: a('fuel') ?? '',
      city: String(x['location']?.['cityName'] ?? ''), priv: adv === 'Particulier', ...(adv ? { pro: adv === 'Entreprise' } : {}), ...(a('transmission') ? { boite: a('transmission')! } : {}), ...(img ? { img: img.startsWith('//') ? `https:${img}` : img } : {}), ...(pi['priceType'] === 'MIN_BID' ? { start: true } : {}),
      ...(a('body') ? { caisse: a('body')! } : {}), ...(jour ? { jour } : {}), ...(opts?.length ? { opts } : {}), ...(a('carPassUrl') ? { carpass: a('carPassUrl') } : {}), text: `${title} ${x['categorySpecificDescription'] ?? x['description'] ?? ''}` }];
  });
}

// ── Adresses ─────────────────────────────────────────────────────────────────
export interface Q { y1?: number | null; y2?: number | null; price?: number | null; km?: number | null; fuel?: string; boite?: '' | 'a' | 'm'; seller?: '' | 'P' | 'D'; colors?: string[]; bodies?: string[]; hp?: number | null; doors?: number | null; eq?: number[]; uph?: boolean; mot?: string; page?: number; seats?: number | null; owners?: number | null; euro?: number | null; inter?: string[]; since?: number | null }
/** Couleurs et carrosseries : codes AutoScout24 + mots pour relire les fiches. */
export const COLORS: Record<string, { as: number[]; re: RegExp }> = { noir: { as: [11], re: /noir|zwart/ }, blanc: { as: [14], re: /blanc|\bwit/ }, gris: { as: [6, 12], re: /gris|argent|zilver|grijs/ }, bleu: { as: [2], re: /bleu|blauw/ }, rouge: { as: [10], re: /rouge|rood/ }, vert: { as: [7], re: /vert|groen/ }, brun: { as: [3, 4, 1], re: /brun|bruin|beige|bronze/ }, jaune: { as: [5, 15], re: /jaune|geel|orange/ } };
export const BODIES: Record<string, { as: number[]; re: RegExp; label: string }> = { citadine: { as: [1], re: /citadine|hatchback|compacte/, label: 'Citadine' }, berline: { as: [6], re: /berline|sedan|limousine|hatchback/, label: 'Berline' }, break: { as: [5], re: /break|station/, label: 'Break' }, suv: { as: [4], re: /suv|4x4|terrein|tout.?terrain/, label: 'SUV' }, coupe: { as: [3], re: /coupe/, label: 'Coupé' }, cabriolet: { as: [2], re: /cabrio/, label: 'Cabriolet' }, monospace: { as: [12], re: /mpv|monovolume|monospace/, label: 'Monospace' } };
export const INTER: Record<string, { as: number; re: RegExp }> = { noir: { as: 2, re: /noir|zwart/ }, gris: { as: 3, re: /gris|grijs/ }, beige: { as: 1, re: /beige/ }, brun: { as: 4, re: /brun|bruin|marron|cognac/ }, rouge: { as: 7, re: /rouge|rood/ }, blanc: { as: 11, re: /blanc|\bwit/ }, bleu: { as: 6, re: /bleu|blauw/ } };
const asPath = (m: string) => { const [b, ...r] = m.split(' '); return `${AS}/fr/lst/${slug(b!)}/${slug(r.join(' '))}`; };
export function asUrl(model: string, q: Q = {}): string {
  const p: Array<[string, string | number | null | undefined]> = [['fregfrom', q.y1], ['fregto', q.y2], ['priceto', q.price ? Math.round(q.price) : null], ['kmto', q.km], ['fuel', q.fuel === 'diesel' ? 'D' : q.fuel === 'hybride' ? '2,3' : q.fuel === 'essence' ? 'B' : q.fuel === 'electrique' ? 'E' : null], ['gear', q.boite === 'a' ? 'A,S' : q.boite === 'm' ? 'M' : null], ['custtype', q.seller],
    ['bcol', q.colors?.flatMap(c => COLORS[c]?.as ?? []).join(',')], ['body', q.bodies?.flatMap(c => BODIES[c]?.as ?? []).join(',')], ['powerfrom', q.hp ? Math.floor(q.hp / 1.36) : null], ['powertype', q.hp ? 'kw' : null], ['doorfrom', q.doors && q.doors >= 4 ? 4 : null], ['seatsfrom', q.seats], ['prevownersid', q.owners], ['emclass', q.euro], ['icol', q.inter?.map(c => INTER[c]?.as).filter(Boolean).join(',')], ['adage', q.since && q.since <= 14 ? q.since : null], ['eq', q.eq?.join(',')], ['uph', q.uph ? 'FL,PL' : null], ['version0', q.mot?.trim() ? encodeURIComponent(q.mot.trim()).replace(/%20/g, '+') : null], ['sort', 'age'], ['desc', 1], ['page', q.page && q.page > 1 ? q.page : null]];
  return `${asPath(model)}?${p.filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${v}`).join('&')}`;
}
const FUEL_EM: Record<string, [string, number]> = { essence: ['essence', 473], diesel: ['diesel', 474], hybride: ['hybride-electrique-essence', 13838], electrique: ['electrique', 11756] };
type EmIds = Record<string, { at: number; m: Record<string, number> }>;
let emIds: EmIds | null = null;
/** Numéro du modèle chez 2ememain (une page par marque, gardé 60 jours) : sans lui, la recherche par mots rate les annonces mal titrées. */
async function emModel(g: Gate, model: string): Promise<number | null> {
  const [b, ...r] = model.split(' '), brand = slug(b!), want = slug(r.join(' ')); const ids: EmIds = emIds ??= await kvJson<EmIds>('flip:emid', {});
  if (!ids[brand] || Date.now() - ids[brand]!.at > 60 * DAY) {
    const d = nextData(await g.get('2ememain', () => page(`${EM}/l/autos/${brand}/`))), f = ((d?.['searchRequestAndResponse']?.['facets'] ?? []) as J[]).find(x => x['key'] === 'model');
    if (!f) return null;
    ids[brand] = { at: Date.now(), m: Object.fromEntries(((f['attributeGroup'] ?? []) as J[]).flatMap(x => [[slug(String(x['attributeValueLabel'])), Number(x['attributeValueId'])], [slug(String(x['attributeValueKey'])), Number(x['attributeValueId'])]])) }; await kvPut('flip:emid', ids);
  }
  return ids[brand]!.m[want] ?? null;
}
/** Adresse 2ememain, annonces les plus récentes d'abord. mot = mots en plus (une année, une finition). */
export async function emUrl(g: Gate, model: string, q: { fuel?: string; boite?: '' | 'a' | 'm'; mot?: string; page?: number } = {}): Promise<string> {
  const id = await emModel(g, model), [b, ...r] = model.split(' '), p = q.page && q.page > 1 ? `p/${q.page}/` : '', w = (s: string) => encodeURIComponent(s.toLowerCase().replace(/-/g, ' ')).replace(/%20/g, '+');
  if (!id) return `${EM}/l/autos/q/${w(`${model}${q.mot ? ` ${q.mot}` : ''}`)}/${p}`;
  const f: Array<[string, number]> = [[slug(r.join(' ')), id], ...(q.fuel && FUEL_EM[q.fuel] ? [FUEL_EM[q.fuel]!] : []), ...(q.boite === 'a' ? [['automatique', 534] as [string, number]] : q.boite === 'm' ? [['boite-manuelle', 535] as [string, number]] : [])];
  return `${EM}/l/autos/${slug(b!)}/f/${f.map(x => x[0]).join('+')}/${f.map(x => x[1]).join('+')}/${q.mot ? `q/${w(q.mot)}/` : ''}${p}`;
}
/** Une page AutoScout24 : annonces, nombre total, et s'il reste des pages. */
export async function asList(g: Gate, model: string, q: Q, allow = ''): Promise<{ l: Ad[]; total: number; more: boolean } | null> {
  const d = nextData(await g.get('autoscout24', () => page(asUrl(model, q)))); if (!d) return null;
  return { l: parseAS(d, model, allow), total: Number(d['numberOfResults']) || 0, more: (Number(d['numberOfPages']) || 1) > (q.page ?? 1) && ((d['listings'] ?? []) as J[]).length > 0 };
}
export async function emList(g: Gate, model: string, q: { fuel?: string; boite?: '' | 'a' | 'm'; mot?: string; page?: number }, allow = ''): Promise<{ l: Ad[]; more: boolean } | null> {
  const u = await emUrl(g, model, q), d = nextData(await g.get('2ememain', () => page(u))), s = d?.['searchRequestAndResponse']; if (!s) return null;
  return { l: parseEM(d, model, allow), more: (Number(s['maxAllowedPageNumber']) || 1) > (q.page ?? 1) && ((s['listings'] ?? []) as J[]).length > 0 };
}

// ── Prix du marché : toutes les annonces d'un modèle, par tranche de 3 ans ───
interface Block { at: number; l: Comp[] }
interface Cmp { b: Record<string, Block>; em: Array<Comp & { at: number }> }
const CMP_DAYS = 4, mem = new Map<string, Cmp>(), cmpKey = (m: string) => `flip:cmp2:${slug(m)}`, slot = (y: number) => Math.floor(y / 3) * 3;
const cmpOf = async (m: string): Promise<Cmp> => { const k = cmpKey(m); let c = mem.get(k); if (!c) { c = await kvJson<Cmp>(k, { b: {}, em: [] }); mem.set(k, c); } return c; };
const okComp = (a: Ad) => !!a.year && !a.start && a.price >= 600 && !redFlags(a.text ?? a.title).length;
const toComp = (a: Ad): Comp => ({ id: a.id, p: a.price, y: a.year!, km: a.km, f: a.fuel, priv: a.priv, ...(gear(a.boite) ? { b: gear(a.boite)! } : {}), u: a.url });
const dirty = new Set<string>();
/** Annonces 2ememain croisées pendant les passages : elles servent aussi à comparer (gardées 12 jours). */
export async function keepComps(model: string, ads: Ad[]): Promise<void> {
  const c = await cmpOf(model), l = new Map(c.em.filter(x => Date.now() - x.at < 12 * DAY).map(x => [x.id, x])), n = l.size;
  for (const a of ads) if (a.site === '2ememain' && okComp(a)) l.set(a.id, { ...toComp(a), at: Date.now() });
  c.em = [...l.values()].slice(-150); if (l.size !== n) dirty.add(model);
}
export const saveComps = async (): Promise<void> => { const l = [...dirty]; dirty.clear(); for (const m of l) await kvPut(cmpKey(m), mem.get(cmpKey(m))!, 30 * 86_400).catch(e => console.warn('[flip] marché', (e as Error).message)); };
/** Tranches de prix à relire pour chiffrer cette année-là. */
export async function staleBlocks(model: string, year: number): Promise<number[]> { const c = await cmpOf(model); return [...new Set([year - 1, year + 1].map(slot))].filter(b => Date.now() - (c.b[b]?.at ?? 0) > CMP_DAYS * DAY); }
export async function loadBlock(g: Gate, model: string, b: number): Promise<void> {
  const c = await cmpOf(model), l: Ad[] = []; let ok = false;
  for (const seller of ['P', 'D'] as const) for (let p = 1; p <= 2; p++) { const r = await asList(g, model, { y1: b, y2: b + 2, seller, page: p }); if (!r) break; ok = true; l.push(...r.l); if (!r.more) break; }
  if (!ok) return;
  c.b[b] = { at: Date.now(), l: [...new Map(l.filter(okComp).map(a => [a.id, toComp(a)])).values()] }; for (const k of Object.keys(c.b)) if (Date.now() - c.b[k]!.at > 20 * DAY) delete c.b[k];
  dirty.add(model);
}
export async function compsAt(model: string, year: number | null): Promise<Comp[]> {
  if (!year) return []; const c = await cmpOf(model); return [...[...new Set([year - 1, year + 1].map(slot))].flatMap(b => c.b[b]?.l ?? []), ...c.em];
}
/** Tout ce qu'on sait d'un modèle (page Marché). */
export async function compsAll(model: string): Promise<Comp[]> { const c = await cmpOf(model); return [...new Map([...Object.values(c.b).flatMap(x => x.l), ...c.em].map(x => [x.id, x])).values()]; }
export async function compsFor(a: Pick<Ad, 'model' | 'year'>, g = gate([])): Promise<Comp[]> {
  if (a.model.split(' ').length < 2 || !a.year) return [];
  for (const b of await staleBlocks(a.model, a.year)) await loadBlock(g, a.model, b);
  if (!(await cmpOf(a.model)).em.length) { const r = await emList(g, a.model, {}); if (r) await keepComps(a.model, r.l); }
  await saveComps(); return compsAt(a.model, a.year);
}
export function _resetSearch(): void { mem.clear(); dirty.clear(); emIds = null; blocked.autoscout24 = blocked['2ememain'] = 0; }
