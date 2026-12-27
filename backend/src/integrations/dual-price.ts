// 27/12 : deux prix sur une annonce (dinars ET euros), au choix de Kouider, voiture par voiture ou bien par bien.
// L'annonce garde UN vrai prix ; l'autre est calculé sur le site au taux du square relevé ici (jamais celui de la banque).
// app_kv « price:both:<id> » = option allumée · « fx:square » = dernier taux SÛR, lu par le site (caché s'il a plus de 10 jours).
import { supabase } from './supabase.js';
import { kvDel, kvGet, kvGetStrict, kvSet } from './app-store.js';

const FX = 'fx:square', PRE = 'price:both:';
export interface Square { eur: number; at: string }
export const MAX_AGE = 10 * 86_400_000;
export const goodRate = (r: Square | null, now = Date.now()): number | null => (r && r.eur >= 150 && r.eur <= 600 && now - Date.parse(r.at) < MAX_AGE ? r.eur : null);
/** Un saut de plus de 15 % d'un coup = page mal lue, sauf si l'ancien taux a plus de 5 jours. */
export const believable = (eur: number, old: Square | null, now = Date.now()): boolean => eur >= 150 && eur <= 600 && (!old || now - Date.parse(old.at) > 5 * 86_400_000 || Math.abs(eur / old.eur - 1) <= 0.15);
const parse = (raw: string | null): Square | null => { try { const r = JSON.parse(raw ?? 'null') as Square | null; return r && r.eur > 0 && r.at ? r : null; } catch { return null; } };
export const readSquare = async (): Promise<Square | null> => parse(await kvGet(FX));

/** Appelé à chaque lecture réussie du square (gold.ts, 3 fois par jour en semaine). */
export async function noteSquare(eur: number): Promise<void> {
  const old = parse(await kvGetStrict(FX));
  if (!believable(eur, old)) { console.warn(`[deux-prix] taux ${eur} refusé (dernier : ${old?.eur ?? 'aucun'})`); return; }
  if (old && old.eur === eur && Date.now() - Date.parse(old.at) < 3_600_000) return;
  await kvSet(FX, JSON.stringify({ eur, at: new Date().toISOString() }));
}
/** Le taux du jour ; relu sur internet s'il manque ou s'il date. */
export async function squareRate(): Promise<Square | null> {
  let r = await readSquare();
  if (!r || Date.now() - Date.parse(r.at) > 26 * 3_600_000) { await import('./gold.js').then(m => m.goldMarket()).catch(() => null); r = await readSquare(); }
  return goodRate(r) ? r : null;
}
const step = (v: number, l: Array<[number, number]>) => (l.find(([max]) => v < max) ?? l[l.length - 1]!)[1];
/** Même arrondi que le site (lib/priceBoth.js). */
export function convert(n: unknown, from: string | null | undefined, rate: number): { n: number; cur: 'EUR' | 'DZD' } | null {
  const a = Number(n); if (!(a > 0) || !(rate > 0)) return null;
  const eur = from === 'EUR', v = eur ? a * rate : a / rate;
  const s = eur ? step(v, [[2000, 10], [20_000, 100], [200_000, 500], [2_000_000, 5000], [Infinity, 10_000]]) : step(v, [[10, 0.1], [200, 1], [2000, 5], [10_000, 10], [100_000, 50], [Infinity, 100]]);
  return { n: Math.round(Math.round(v / s) * s * 10) / 10, cur: eur ? 'DZD' : 'EUR' };
}
export async function bothIds(): Promise<string[]> {
  const { data, error } = await supabase.from('app_kv').select('key').like('key', `${PRE}%`).limit(1000);
  if (error) throw new Error(`Lecture impossible (${error.message})`);
  return (data ?? []).map(r => String((r as { key: string }).key).slice(PRE.length));
}
export async function setBoth(id: string, on: boolean): Promise<void> {
  if (!/^[0-9a-z-]{1,60}$/i.test(id)) throw new Error('Annonce inconnue');
  if (on) await kvSet(PRE + id, '1');
  else { await kvDel(PRE + id); if (await kvGetStrict(PRE + id)) throw new Error('Pas enregistré, réessaie'); }
}

type Item = { id: string; kind: 'car' | 'sale' | 'property'; name: string; price: number | null; currency: string | null; per: string };
const KIND = { car: 'voiture à louer', sale: 'voiture à vendre', property: 'bien immobilier' } as const;
const fmt = (n: number, c: string | null) => `${String(n).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${c === 'EUR' ? '€' : 'DA'}`;
async function items(kinds: Item['kind'][]): Promise<Item[]> {
  const { nameOf } = await import('./listings.js'), out: Item[] = [];
  const read = async (table: string, f: (r: Record<string, any>) => Item) => { const { data, error } = await supabase.from(table).select('*').limit(500); if (error) throw new Error(`Je n'ai pas pu lire les annonces (${error.message})`); for (const r of data ?? []) out.push(f(r as Record<string, any>)); };
  if (kinds.includes('car')) await read('cars', r => ({ id: r['id'], kind: 'car', name: r['name'], price: r['resale_price'], currency: r['currency'], per: '/jour' }));
  if (kinds.includes('sale')) await read('vehicles_for_sale', r => ({ id: r['id'], kind: 'sale', name: nameOf('sale', r), price: r['price'], currency: r['currency'], per: '' }));
  if (kinds.includes('property')) await read('properties', r => ({ id: r['id'], kind: 'property', name: `${nameOf('property', r)}${r['district'] ? ` — ${r['district']}` : ''}`, price: r['price'], currency: r['currency'], per: r['transaction'] === 'vente' ? '' : r['price_type'] === 'jour' ? '/jour' : '/mois' }));
  return out;
}
const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w && !/^(le|la|les|l|un|une|de|du|des|d|en|a|au|vendre|vente|louer|location|voiture|voitures|bien|annonce)$/.test(w));
export function pickItems<T extends { name: string }>(list: T[], q: string): T[] {
  const w = words(q); if (!w.length) return [];
  const hit = list.filter(i => { const b = words(i.name); return w.every(x => b.some(y => y === x || (x.length >= 4 && !/\d/.test(x) && y.startsWith(x)))); });
  const exact = hit.filter(i => words(i.name).length === w.length); return exact.length === 1 ? exact : hit;
}

export async function bothTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'list'), k = String(input['kind'] ?? ''), kinds = (['car', 'sale', 'property'] as const).filter(x => !k || x === k);
  try {
    const r = await squareRate(), rate = r?.eur ?? null;
    const shown = (i: Item) => { const c = rate ? convert(i.price, i.currency, rate) : null; return `${i.name} : ${i.price ? `${fmt(i.price, i.currency)}${i.per}` : 'prix sur demande'}${c ? ` ≈ ${fmt(c.n, c.cur)}${i.per}` : ''}`; };
    const tail = rate ? `Taux du square : 1 € = ${String(rate).replace('.', ',')} DA, relevé tout seul.` : '⚠️ Pas de taux du square sûr en ce moment : le site ne montre que le vrai prix, le deuxième reviendra tout seul.';
    const all = await items([...kinds]);
    if (action === 'list') { const ids = new Set(await bothIds()), l = all.filter(i => ids.has(String(i.id))); return `${l.length ? `💶 Affichées en dinars et en euros :\n${l.map(i => `• ${shown(i)}`).join('\n')}` : 'Aucune annonce n\'affiche les deux prix.'}\n${tail}`; }
    if (action !== 'on' && action !== 'off') return '❌ Action inconnue.';
    let l: Item[];
    if (input['all'] === true || input['all'] === 'true') l = all;
    else {
      const q = String(input['name'] ?? '').trim();
      if (!q) return '❓ Pour quelle annonce ? Ou dis « toutes ».';
      l = pickItems(all, q);
      if (!l.length) return `❌ Je ne trouve pas « ${q} » dans les annonces. Rien n'a été changé.`;
      if (l.length > 1) return `❓ Laquelle ?\n${l.slice(0, 8).map(i => `• ${i.name} (${KIND[i.kind]})`).join('\n')}\nRien n'a été changé.`;
    }
    if (!l.length) return 'ℹ️ Aucune annonce de ce type.';
    const res = await Promise.allSettled(l.map(i => setBoth(String(i.id), action === 'on'))), bad = l.filter((_, i) => res[i]!.status === 'rejected');
    const done = l.length - bad.length, who = l.length === 1 ? l[0]!.name : `${done} annonce${done > 1 ? 's' : ''}`;
    if (!done) return '❌ Pas enregistré, la base ne répond pas. Réessaie dans un instant.';
    return `${action === 'on' ? `✅ ${who} : les deux prix sont affichés sur le site.${l.length <= 5 ? `\n${l.map(i => `• ${shown(i)}`).join('\n')}` : ''}\n${tail}` : `✅ ${who} : un seul prix sur le site.`}${bad.length ? `\n⚠️ Pas passé pour : ${bad.map(i => i.name).join(', ')}` : ''}`;
  } catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
}
