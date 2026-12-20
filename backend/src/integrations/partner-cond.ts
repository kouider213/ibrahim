// 20/12/2026 — CONDITIONS PAR PARTENAIRE ET PAR OFFRE (Kouider : « dans une ville, plusieurs partenaires peuvent avoir des règles différentes,
// et le même partenaire peut avoir d'autres conditions pour ses biens immobiliers, ses véhicules, ses jet-skis… »).
// Ordre : exception de la voiture (PARC) > conditions de l'offre > conditions du partenaire pour ce type d'offre > ville > pays > générales.
// Un champ absent suit le niveau du dessus.
import { cleanCond, type CondPatch } from './agencies-core.js';

export type OfferKind = 'vehicle' | 'property' | 'service' | 'activity' | 'other';
export const KINDS: OfferKind[] = ['vehicle', 'property', 'activity', 'service', 'other'];
export type OfferCond = CondPatch & { min_age?: number; passport?: boolean };
export type TypeConds = Partial<Record<OfferKind, OfferCond>>;

const ageOk = (v: unknown): number | undefined => { const n = Math.round(Number(v)); return v != null && v !== '' && typeof v !== 'boolean' && n >= 18 && n <= 80 ? n : undefined; };
/** Garde seulement ce qui est valable et réglé. Vide → null (= suit le niveau du dessus). */
export function cleanOfferCond(x: unknown): OfferCond | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>, c: OfferCond = { ...cleanCond(r) };
  const a = ageOk(r['min_age']); if (a !== undefined) c.min_age = a;
  if (typeof r['passport'] === 'boolean') c.passport = r['passport'];
  return Object.keys(c).length ? c : null;
}
export function cleanTypeConds(x: unknown): TypeConds {
  const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, o: TypeConds = {};
  for (const k of KINDS) { const c = cleanOfferCond(r[k]); if (c) o[k] = c; }
  return o;
}
/** Conditions propres à une offre : partenaire pour ce type, puis l'offre elle-même. */
export const effectiveCond = (p: { cond?: TypeConds }, o: { type: OfferKind; cond?: OfferCond | null }): OfferCond => ({ ...p.cond?.[o.type], ...(o.cond ?? {}) });

const money = (n: number, cur?: string) => `${n.toLocaleString('fr-FR')} ${cur === 'DZD' ? 'DA' : '€'}`;
/** Lignes lisibles (pour le cerveau, l'app et la fiche du bien). Seulement ce qui est réglé à ce niveau. */
export function condSummary(c: OfferCond, kind: OfferKind, cur?: string): string[] {
  const unit = kind === 'property' ? 'nuit' : kind === 'vehicle' ? 'jour' : 'fois';
  const l: string[] = [];
  if (c.min_age != null) l.push(`${c.min_age} ans minimum`);
  if (c.passport != null) l.push(c.passport ? 'passeport gardé pendant la location' : 'passeport vérifié puis rendu');
  if (c.deposit != null) l.push(c.deposit ? `caution ${money(c.deposit, c.cur ?? cur)}` : 'sans caution');
  if (c.advance != null) l.push(c.advance ? `acompte ${c.advance} ${unit}${c.advance > 1 ? 's' : ''}` : 'sans acompte');
  if (c.min_days != null) l.push(`minimum ${c.min_days} ${unit}${c.min_days > 1 ? 's' : ''}`);
  if (c.km_day != null) l.push(c.km_day ? `${c.km_day} km/jour inclus` : 'kilométrage illimité');
  if (c.insurance) l.push({ full: 'assurance tous risques', basic: 'assurance au tiers', none: 'assurance en supplément' }[c.insurance]);
  if (c.licence_years) l.push(`${c.licence_years} an${c.licence_years > 1 ? 's' : ''} de permis`);
  if (c.note) l.push(c.note);
  return l;
}
