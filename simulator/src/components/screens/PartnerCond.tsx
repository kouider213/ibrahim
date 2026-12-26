import { useState } from 'react';
import { T, Field, inputStyle } from '../ui/Kit.tsx';
import { Pill } from '../ui/Pro.tsx';

// 20/12 (Kouider : « plusieurs partenaires dans une ville, chacun ses règles ; le même partenaire a d'autres conditions pour ses biens,
// ses véhicules, ses jet-skis ; et chaque véhicule peut avoir les siennes, les pas chers dès 18 ans »).
// Ordre : offre > partenaire pour ce type > ville > conditions générales. Case vide = suit le niveau du dessus.

export type Kind = 'vehicle' | 'property' | 'activity' | 'service' | 'other';
export interface OfferCond { min_age?: number; passport?: boolean; deposit?: number; advance?: number; min_days?: number; km_day?: number; insurance?: 'full' | 'basic' | 'none'; cur?: 'EUR' | 'DZD'; note?: string }
export type TypeConds = Partial<Record<Kind, OfferCond>>;
export const KIND_LABEL: Record<Kind, string> = { vehicle: 'Véhicules', property: 'Immobilier', activity: 'Activités (jet-ski…)', service: 'Services', other: 'Autre' };
type F = Record<string, string>;
const toF = (c?: OfferCond | null): F => ({ min_age: c?.min_age != null ? String(c.min_age) : '', passport: c?.passport == null ? '' : c.passport ? 'oui' : 'non',
  deposit: c?.deposit != null ? String(c.deposit) : '', advance: c?.advance != null ? String(c.advance) : '', min_days: c?.min_days != null ? String(c.min_days) : '',
  km_day: c?.km_day != null ? String(c.km_day) : '', insurance: c?.insurance ?? '', cur: c?.cur ?? '', note: c?.note ?? '' });
/** Formulaire → objet envoyé au serveur (vide = rien de réglé). */
export const fromF = (f: F): OfferCond => {
  const n = (k: string) => (f[k]!.trim() === '' ? undefined : Number(f[k]!.replace(',', '.')));
  const c: OfferCond = { min_age: n('min_age'), passport: f.passport === '' ? undefined : f.passport === 'oui', deposit: n('deposit'), advance: n('advance'), min_days: n('min_days'), km_day: n('km_day'),
    insurance: (f.insurance || undefined) as OfferCond['insurance'], cur: (f.cur || undefined) as OfferCond['cur'], note: f.note!.trim() || undefined };
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as OfferCond;
};
export const ageBad = (f: F) => f.min_age !== '' && !(Number(f.min_age) >= 18 && Number(f.min_age) <= 80);
const money = (n: number, cur?: string) => `${n.toLocaleString('fr-FR')} ${cur === 'DZD' ? 'DA' : '€'}`;
export function condShort(c: OfferCond | undefined | null, kind: Kind): string {
  if (!c) return '';
  const u = kind === 'property' ? 'nuit' : kind === 'vehicle' ? 'jour' : 'fois';
  return [c.min_age != null && `${c.min_age} ans min.`, c.passport != null && (c.passport ? 'passeport gardé' : 'passeport rendu'), c.deposit != null && (c.deposit ? `caution ${money(c.deposit, c.cur)}` : 'sans caution'),
    c.advance != null && (c.advance ? `acompte ${c.advance} ${u}${c.advance > 1 ? 's' : ''}` : 'sans acompte'), c.min_days != null && `min. ${c.min_days} ${u}${c.min_days > 1 ? 's' : ''}`,
    c.km_day != null && (c.km_day ? `${c.km_day} km/j` : 'km illimités'), c.insurance && { full: 'tous risques', basic: 'au tiers', none: 'assurance en plus' }[c.insurance], c.note].filter(Boolean).join(' · ');
}

/** Éditeur de conditions d'un niveau. `inherit` = ce qui s'applique si la case reste vide (affiché en gris). */
export function CondEditor({ kind, value, onChange, inherit, from }: { kind: Kind; value: F; onChange: (f: F) => void; inherit?: OfferCond; from: string }) {
  const set = (k: string, v: string) => onChange({ ...value, [k]: v });
  const u = kind === 'property' ? 'nuits' : kind === 'vehicle' ? 'jours' : 'fois';
  const ph = (k: keyof OfferCond, d: string) => (inherit?.[k] != null ? `${from} : ${String(inherit[k])}` : d);
  const pill = (k: string, items: Array<[string, string]>) => <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{items.map(([v, l]) => <Pill key={v} on={value[k] === v} onClick={() => set(k, value[k] === v && v !== '' ? '' : v)}>{l}</Pill>)}</div>;
  const num = (k: string, label: string, hint: string, dec = false) => (
    <Field label={label} hint={hint}><input value={value[k]} inputMode={dec ? 'decimal' : 'numeric'} placeholder={ph(k as keyof OfferCond, 'comme au-dessus')} onChange={e => set(k, e.target.value.replace(dec ? /[^\d.,]/g : /\D/g, '').slice(0, 9))} style={inputStyle} /></Field>
  );
  return <>
    <Field label="Âge minimum du client" hint={ageBad(value) ? 'L\'âge doit être entre 18 et 80 ans.' : 'Touche un âge ou écris-le (18 à 80). Vide = comme au-dessus.'}>
      {pill('min_age', ['18', '19', '20', '21', '23', '25', '30', '35'].map(a => [a, `${a} ans`]))}
      <input aria-label={ph('min_age', 'comme au-dessus')} value={value.min_age} inputMode="numeric" placeholder={ph('min_age', 'comme au-dessus')} onChange={e => set('min_age', e.target.value.replace(/\D/g, '').slice(0, 2))} style={{ ...inputStyle, marginTop: 8, ...(ageBad(value) ? { borderColor: T.bad } : {}) }} />
    </Field>
    <Field label="Passeport">{pill('passport', [['', inherit?.passport != null ? `${from} : ${inherit.passport ? 'gardé' : 'rendu'}` : 'Comme au-dessus'], ['oui', 'Gardé'], ['non', 'Vérifié puis rendu']])}</Field>
    {num('deposit', 'Caution', '0 = sans caution', true)}
    <Field label="Monnaie de la caution">{pill('cur', [['', 'Comme au-dessus'], ['EUR', 'Euro'], ['DZD', 'Dinar']])}</Field>
    {num('advance', `Acompte, en ${u}`, '0 = sans acompte')}
    {num('min_days', `Durée minimum, en ${u}`, '')}
    {kind === 'vehicle' && num('km_day', 'Kilomètres compris par jour', '0 = illimité')}
    {kind === 'vehicle' && <Field label="Assurance">{pill('insurance', [['', 'Comme au-dessus'], ['full', 'Tous risques'], ['basic', 'Au tiers'], ['none', 'En supplément']])}</Field>}
    <Field label="Autre condition" hint="Écrite telle quelle pour les clients"><textarea value={value.note} rows={2} maxLength={300} placeholder={inherit?.note ?? ''} onChange={e => set('note', e.target.value)} style={{ ...inputStyle, padding: '12px 15px', resize: 'vertical' }} /></Field>
  </>;
}

/** Fiche partenaire : un onglet par type d'offre. */
export function TypeCondEditor({ value, onChange, kinds }: { value: Record<Kind, F>; onChange: (v: Record<Kind, F>) => void; kinds: Kind[] }) {
  const [k, setK] = useState<Kind>(kinds[0] ?? 'vehicle');
  return <div style={{ marginTop: 14 }}>
    <div style={{ fontSize: 13, lineHeight: 1.5, color: T.muted, marginBottom: 10 }}>Ses conditions pour chaque type d'offre. Une offre peut encore avoir les siennes (par exemple une petite voiture dès 18 ans). Case vide = conditions de la ville.</div>
    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10 }}>{(Object.keys(KIND_LABEL) as Kind[]).map(x => <Pill key={x} on={k === x} onClick={() => setK(x)}>{KIND_LABEL[x]}{condShort(fromF(value[x]), x) ? ' •' : ''}</Pill>)}</div>
    <CondEditor kind={k} value={value[k]} onChange={f => onChange({ ...value, [k]: f })} from="Ville" />
  </div>;
}
export const condForm = (c?: OfferCond | null) => toF(c);
export const typeForms = (c?: TypeConds): Record<Kind, F> => Object.fromEntries((Object.keys(KIND_LABEL) as Kind[]).map(k => [k, toF(c?.[k])])) as Record<Kind, F>;
