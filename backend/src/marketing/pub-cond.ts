/**
 * 21/12 Kouider : « quand on va changer les conditions, les vidéos vont changer aussi ? » → les pubs suivent le réglage unique (rental-rules.ts).
 * - nouvelles pubs : avantages écrits d'après les conditions en vigueur, script contrôlé par le code (falseClaims) ;
 * - pubs déjà fabriquées : une vidéo ne se modifie pas → contrôle juste avant de publier, elle est bloquée si elle promet quelque chose de faux.
 */
import type { Cond } from '../integrations/agencies-core.js';

/** Les avantages VRAIS aujourd'hui, prêts pour l'écran. */
export function trueAdvantages(c: Cond): string[] {
  return [c.deposit ? '' : 'Sans caution', c.km_day ? '' : 'Km illimité', c.insurance === 'none' ? '' : 'Assurance incluse', "Aéroport d'Oran"].filter(Boolean);
}
export const pubFoot = (c: Cond): string => trueAdvantages(c).filter(x => x !== 'Assurance incluse').join(' · ');

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** Promesses d'un texte de pub qui ne sont PLUS vraies (vide = tout est bon). minAge = l'âge le plus bas accepté. */
export function falseClaims(text: string, c: Cond, ages: number[]): string[] {
  const t = plain(text), out: string[] = [];
  if (c.deposit && /\b(sans|aucune?|zero|0 ?(€|euros?)?( de)?|pas de|ni) ?(caution|depot)|#?\w*sanscaution/.test(t)) out.push('« sans caution »');
  if (c.km_day && /(km|kilometrage|kilometres?) (100 ?% )?illimite|illimite\w* (en )?(km|kilom)|kmillimite|kilometrageillimite/.test(t)) out.push('« kilométrage illimité »');
  if (c.insurance === 'none' && /assurance (tous risques )?(est )?(incluse|comprise)|assuranceincluse/.test(t)) out.push('« assurance incluse »');
  if (c.insurance !== 'full' && /tous risques/.test(t)) out.push('« tous risques »');
  if (c.airport_fee && /(livraison|remise|retour|recuperation)[^.!?]{0,30}(gratuit|offert)/.test(t)) out.push('« livraison gratuite à l\'aéroport »');
  if (!c.advance ? /acompte de \d/.test(t) : /(sans|aucun|zero) acompte/.test(t)) out.push('l\'acompte');
  for (const m of t.matchAll(/(?:age minimum|a partir de|des|minimum)[^.\d]{0,12}(\d{2}) ans|(\d{2}) ans (?:minimum|min\b|et plus)/g)) {
    const n = Number(m[1] ?? m[2]); if (n >= 18 && !ages.includes(n)) { out.push(`« ${n} ans »`); break; }
  }
  for (const m of t.matchAll(/(\d{1,2}) jours?(?: de location)? (?:minimum|min\b)|minimum(?: de)? (\d{1,2}) jours?|(?:location|louer?) (?:a partir de|des) (\d{1,2}) jours?/g)) {   // 02/01
    const n = Number(m[1] ?? m[2] ?? m[3]); if (n !== c.min_days) { out.push(`« ${n} jours minimum »`); break; }
  }
  return out;
}

/** Conditions générales en vigueur + âges acceptés (règle générale et exceptions). */
export interface CondNow { cond: Cond; ages: number[]; cars: Array<{ name: string; cond: Cond; min_age: number }> }
export async function currentCond(): Promise<CondNow> {
  const r = await import('../integrations/rental-rules.js');
  const cur = await r.loadRules(true);
  return { cond: r.condFor(null, cur), ages: [cur.min_age, r.minAgeAny(cur)], cars: r.ownCondCars(cur) };
}
/** 27/12 : promesses fausses d'une pub, en tenant compte des voitures NOMMÉES qui ont leurs propres conditions. */
export function claimsNow(text: string, now: CondNow): string[] {
  const t = ` ${plain(text).replace(/[^a-z0-9]+/g, ' ')} `, named = now.cars.filter(c => t.includes(` ${plain(c.name).replace(/[^a-z0-9]+/g, ' ').trim()} `));
  return [...new Set([...falseClaims(text, now.cond, now.ages), ...named.flatMap(c => falseClaims(text, c.cond, [...now.ages, c.min_age]).map(x => `${x} (${c.name})`))])];
}
