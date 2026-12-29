/**
 * PRIX DE LOCATION DITS AUX CLIENTS (29/12) : la fourchette « 25 € à 55 € » était écrite dans le code et restait fausse après un prix changé.
 * Elle vient maintenant du parc affiché sur le site. Une voiture nommée (« une Clio 5 ») → SON prix, le même que sur le site. Jamais une dispo.
 */
import { supabase } from './supabase.js';
import { isCar } from './vehicle-kinds.js';
export interface Rate { name: string; price: number }
let rates: Rate[] = [], at = 0;
export const setRates = (l: Rate[]): void => { rates = l; at = Date.now(); };
export const lastRates = (): Rate[] => rates;
export async function loadRates(): Promise<void> {
  if (Date.now() - at < 300_000) return;
  const { data, error } = await supabase.from('cars').select('name, resale_price, currency, available, category').limit(500);
  if (error || !data) return;   // base muette : les derniers prix connus
  setRates((data as Array<{ name: string; resale_price: number | null; currency: string | null; available: boolean | null; category: string | null }>)
    .filter(c => c.available !== false && Number(c.resale_price) > 0 && (c.currency ?? 'EUR') === 'EUR' && isCar(c.category)).map(c => ({ name: c.name, price: Number(c.resale_price) })));
}
const AR: Record<string, string> = { 'كليو': 'clio', 'داستر': 'duster', 'دوستر': 'duster', 'كريتا': 'creta', 'جوغر': 'jogger', 'فيات': 'fiat', 'سانديرو': 'sandero', 'برلنغو': 'berlingo' };
const words = (s: string): string[] => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u0620-\u064a]+/g, w => AR[w.replace(/^(?:ال|لا)/, '')] ?? w).replace(/\b500 ?x\b/g, '500 x').replace(/\b(clio|i)(\d+)\b/g, (m, a: string, b: string) => a === 'i' ? m : `${a} ${b}`).split(/[^a-z0-9\u0620-\u064a]+/).filter(Boolean);
const BRAND = /^(?:renault|dacia|mercedes|hyundai|peugeot|citroen|volkswagen|vw|kia|toyota|seat|skoda|nissan|opel|ford|audi|bmw|suzuki|chery|geely)$/;
const keyOf = (n: string): string => { const w = words(n); return w.find(x => !BRAND.test(x) && (/^[a-z]{3,}$/.test(x) || /^[a-z]\d+$/.test(x))) ?? w[0] ?? ''; };
/** Les voitures du parc qu'il nomme. Un modèle qu'on n'a pas (« Clio 3 ») → rien. */
export function namedRates(text: string, list = rates): Rate[] {
  const t = words(text), out: Rate[] = [];
  for (const key of new Set(list.map(r => keyOf(r.name)))) {
    const i = t.indexOf(key); if (!key || i < 0) continue;
    const same = list.filter(r => keyOf(r.name) === key), next = t[i + 1] ?? '', after = t[i + 2] ?? '';
    const isDate = /^(?:au|a|jusqu|hata|7ata|to|jan\w*|fev\w*|feb\w*|mars|march|avr\w*|apr\w*|mai|may|juin|june|juil\w*|july|aou\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|jours?|days?|places?|personnes?|voitures?)$/.test(after);
    const num = /^\d{1,3}$/.test(next) && !isDate ? next : '';
    const pool = num ? same.filter(r => words(r.name).includes(num)) : same;
    const near = t.slice(Math.max(0, i - 2), i + 5), score = (r: Rate) => words(r.name).filter(w => w !== key && !/^\d+$/.test(w) && near.includes(w)).length, best = Math.max(0, ...pool.map(score));
    out.push(...pool.filter(r => score(r) === best));
  }
  return out;
}
type L = 'fr' | 'en' | 'es' | 'dz' | 'ar';
const S: Record<L, { day: string; one: (l: string) => string; many: (n: string, a: number, b: number) => string; and: string; at: string; range: (a: number, b: number) => string }> = {
  fr: { day: ' par jour', and: ' et ', at: ' à ', one: l => `Pour info, ${l}.`, many: (n, a, b) => `Pour info, ${n} entre ${a} € et ${b} € par jour selon le modèle.`, range: (a, b) => `Nos prix vont de ${a} € à ${b} € par jour selon la voiture.` },
  en: { day: ' per day', and: ' and ', at: ' at ', one: l => `For information, ${l}.`, many: (n, a, b) => `For information, ${n} from ${a} € to ${b} € per day depending on the model.`, range: (a, b) => `Our prices range from ${a} € to ${b} € per day depending on the car.` },
  es: { day: ' al día', and: ' y ', at: ' a ', one: l => `Para su información, ${l}.`, many: (n, a, b) => `Para su información, ${n} entre ${a} € y ${b} € al día según el modelo.`, range: (a, b) => `Nuestros precios van de ${a} € a ${b} € al día según el coche.` },
  dz: { day: ' f nhar', and: ' w ', at: ' b ', one: l => `Bach tkoun 3la bal, ${l}.`, many: (n, a, b) => `Bach tkoun 3la bal, ${n} men ${a} € l ${b} € f nhar, 3la 7sab le modèle.`, range: (a, b) => `Les prix men ${a} € l ${b} € f nhar, 3la 7sab loto.` },
  ar: { day: ' لليوم', and: ' و', at: ' بـ ', one: l => `السعر: ${l}.`, many: (n, a, b) => `السعر: ${n} من ${a} € إلى ${b} € لليوم حسب الموديل.`, range: (a, b) => `الأسعار من ${a} € إلى ${b} € لليوم حسب السيارة.` },
};
/** « 5 jours » écrit par le client. */
export const daysIn = (t: string): number => { const n = Number(/(?<![\d.,])(\d{1,2})\s*(?:jours?|jrs?|days?|d[ií]as?|nhar|yam|youm|أيام|ايام|يوم)(?!\p{L})/iu.exec(t)?.[1] ?? 0); return n <= 60 ? n : 0; };
/** « la moins chère ? », « le prix le plus bas ? » */
export const ASKS_CHEAPEST = /(?:la |le |les |plus )moins ch[eèé]r|prix (?:le |les )?plus bas|cheapest|lowest price|m[áa]s barat|\brkhis|\brkhiss|\brkhissa|ar?khass|رخيص|أرخص|الأرخص/iu;
/** Prix le plus bas du site, jamais un nom de voiture (on ne dit pas qu'elle est libre). '' si les prix ne sont pas lus. */
export function cheapestLine(lang: string, text = ''): string {
  const all = rates.map(r => r.price); if (!all.length) return '';
  const a = Math.min(...all), d = daysIn(text), t = d > 1 ? a * d : 0;
  if (lang === 'en') return `Our lowest price is ${a} € per day${t ? `, so ${t} € for ${d} days` : ''}.`;
  if (lang === 'es') return `Nuestro precio más bajo es de ${a} € al día${t ? `, es decir, ${t} € por ${d} días` : ''}.`;
  if (lang === 'darija_latin') return `Arkhas prix 3andna ${a} € f nhar${t ? `, ya3ni ${t} € l ${d} jours` : ''}.`;
  if (lang === 'darija_ar' || lang === 'arabe') return `أرخص سعر عندنا ${a} € لليوم${t ? `، يعني ${t} € لـ ${d} أيام` : ''}.`;
  return lang === 'autre' ? `Our lowest price is ${a} € per day.` : `Notre prix le plus bas est de ${a} € par jour${t ? `, soit ${t} € pour ${d} jours` : ''}.`;
}
/** Phrase de prix, dans sa langue. `days` : le total avec (une seule voiture, ou le même prix). */
export function priceLine(lang: string, text = '', days = 0): string {
  const s = S[lang === 'fr' || lang === 'en' || lang === 'es' ? lang : lang === 'darija_latin' ? 'dz' : lang === 'darija_ar' || lang === 'arabe' ? 'ar' : lang === 'autre' ? 'en' : 'fr'];
  const named = namedRates(text), p = named.map(r => r.price), lo = Math.min(...p), hi = Math.max(...p);
  if (days > 1 && named.length && lo === hi) { const n = named.length === 1 ? named[0]!.name : keyOf(named[0]!.name); return s.one(`${n}${s.at}${lo} €${s.day}, ${{ fr: `soit ${lo * days} € pour ${days} jours`, en: `so ${lo * days} € for ${days} days`, es: `es decir, ${lo * days} € por ${days} días`, dz: `ya3ni ${lo * days} € l ${days} jours`, ar: `يعني ${lo * days} € لـ ${days} أيام` }[lang === 'autre' ? 'en' : lang === 'darija_latin' ? 'dz' : lang === 'darija_ar' || lang === 'arabe' ? 'ar' : lang === 'en' || lang === 'es' ? lang : 'fr']}`); }
  if (named.length && named.length <= 3) return s.one(named.map((r, i) => `${r.name}${s.at}${r.price} €${i === named.length - 1 || named.length === 1 ? s.day : ''}`).reduce((a, b, i, l) => a + (i === l.length - 1 ? s.and : ', ') + b));
  if (named.length && new Set(named.map(r => keyOf(r.name))).size === 1) { const k = keyOf(named[0]!.name), n = k.charAt(0).toUpperCase() + k.slice(1); return lo === hi ? s.one(`${n}${s.at}${lo} €${s.day}`) : s.many(n, lo, hi); }
  const all = rates.map(r => r.price);
  if (lang === 'darija_ar' && all.length < 2) return 'الأسعار من 25 € حتى 55 € لليوم، على حساب لوطو.';
  const line = s.range(all.length > 1 ? Math.min(...all) : 25, all.length > 1 ? Math.max(...all) : 55);
  return lang === 'darija_ar' ? line.replace('إلى', 'حتى').replace(' لليوم حسب السيارة', ' لليوم، على حساب لوطو') : line;
}
