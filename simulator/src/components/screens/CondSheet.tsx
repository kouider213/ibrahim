import { useState } from 'react';
import type { RentCond } from '../../services/api.ts';
import { T, Btn, Sheet, Field, inputStyle } from '../ui/Kit.tsx';
import { Pill } from '../ui/Pro.tsx';

// Conditions de location (19/12) : la même fiche pour Oran et l'Algérie, un pays, ou une seule ville.
// Un champ vide suit la règle du dessus, écrite en gris dans la case.

export interface CondTarget {
  title: string; subtitle: string; from: string;   // from = d'où vient la règle quand le champ est vide
  min_age: number | null; passport: boolean | null; cond: Partial<RentCond>;
  base: { min_age: number; passport: boolean; cond: RentCond };
  save: (b: Record<string, unknown>) => Promise<boolean>;
}
const NUM: Array<[keyof RentCond, string, string]> = [
  ['deposit', 'Caution', '0 = sans caution'],
  ['advance', 'Acompte, en jours de location', '0 = pas d\'acompte'],
  ['min_days', 'Durée minimum, en jours', ''],
  ['km_day', 'Kilomètres compris par jour', '0 = illimité'],
  ['km_extra', 'Prix du kilomètre en plus', 'Utile seulement si les kilomètres sont limités'],
  ['airport_fee', 'Remise ou retour à l\'aéroport, par trajet', '0 = offert'],
  ['licence_years', 'Années de permis demandées', '0 = pas demandé'],
];
const NOTES: Array<[keyof RentCond, string]> = [['note', 'Autre condition, en français'], ['note_ar', 'En arabe'], ['note_en', 'En anglais'], ['note_es', 'En espagnol']];
const INS = [['full', 'Tous risques'], ['basic', 'Au tiers'], ['none', 'En supplément']] as const;
const str = (x: unknown) => (x == null ? '' : String(x).replace('.', ','));

export function CondSheet({ t, busy, onClose, error }: { t: CondTarget; busy: boolean; onClose: () => void; error?: string }) {
  const start: Record<string, string> = {
    min_age: str(t.min_age), passport: t.passport == null ? '' : t.passport ? 'oui' : 'non', insurance: t.cond.insurance ?? '', cur: t.cond.cur ?? '', pay: t.cond.pay ?? '',
    ...Object.fromEntries(NUM.map(([k]) => [k, str(t.cond[k])])), ...Object.fromEntries(NOTES.map(([k]) => [k, t.cond[k] as string ?? ''])),
  };
  const [f, setF] = useState(start);
  const set = (k: string, v: string) => setF(x => ({ ...x, [k]: v }));
  const changed = Object.keys(f).filter(k => f[k]!.trim() !== start[k]);
  const save = async () => {
    const b: Record<string, unknown> = {}, cond: Record<string, unknown> = {};
    for (const k of changed) {
      const v = f[k]!.trim();
      if (k === 'min_age') b.min_age = v || null; else if (k === 'passport') b.passport = v === '' ? null : v === 'oui'; else cond[k] = v || null;
    }
    if (Object.keys(cond).length) b.cond = cond;
    if (await t.save(b)) onClose();
  };
  const badAge = f.min_age !== '' && !(Number(f.min_age) >= 18 && Number(f.min_age) <= 80);
  const cur = (f.cur || t.base.cond.cur) === 'DZD' ? 'DA' : '€';
  const money = (k: string) => ['deposit', 'km_extra', 'airport_fee'].includes(k);
  const pills = (k: string, items: ReadonlyArray<readonly [string, string]>, inherited: string) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{[['', `${t.from} : ${inherited}`] as const, ...items].map(([v, l]) => <Pill key={v} on={f[k] === v} onClick={() => set(k, v)}>{l}</Pill>)}</div>
  );
  return (
    <Sheet title={t.title} subtitle={t.subtitle} onClose={onClose}
      footer={<><Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy || !changed.length || badAge} onClick={() => void save()} style={{ flex: 1 }}>Enregistrer</Btn></>}>
      <div style={{ fontSize: 13.5, lineHeight: 1.5, color: T.muted, margin: '0 2px 16px' }}>Case vide : {t.from.toLowerCase()}, écrite en gris.</div>
      <Field label="Âge minimum du conducteur" hint={badAge ? 'L\'âge doit être entre 18 et 80 ans.' : f.min_age && Number(f.min_age) < 25 ? 'Vérifie que l\'assurance accepte un conducteur de cet âge.' : 'Écris n\'importe quel âge de 18 à 80, ou touche un bouton.'}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>{['18', '19', '20', '21', '23', '25', '30', '35'].map(a => <Pill key={a} on={f.min_age === a} onClick={() => set('min_age', f.min_age === a ? '' : a)}>{a} ans</Pill>)}</div>
        <input aria-label={`${t.from} : ${t.base.min_age} ans`} value={f.min_age} inputMode="numeric" placeholder={`${t.from} : ${t.base.min_age} ans`} onChange={e => set('min_age', e.target.value.replace(/\D/g, '').slice(0, 2))} style={{ ...inputStyle, ...(badAge ? { borderColor: T.bad } : {}) }} /></Field>
      <Field label="Passeport du client">{pills('passport', [['oui', 'Gardé pendant la location'], ['non', 'Vérifié puis rendu']], t.base.passport ? 'gardé' : 'rendu')}</Field>
      <Field label="Paiement" hint="Comme ils veulent : espèces à l'arrivée ou virement, sans acompte obligatoire. Le site et les réponses suivent.">{pills('pay', [['free', 'Comme ils veulent']], t.base.cond.pay === 'free' ? 'comme ils veulent' : 'acompte puis le reste')}</Field>
      {NUM.map(([k, label, hint]) => (
        <Field key={k} label={`${label}${money(k) ? ` (${cur})` : ''}`} hint={hint || undefined}>
          <input value={f[k]} inputMode={money(k) ? 'decimal' : 'numeric'} placeholder={str(t.base.cond[k])} onChange={e => set(k, e.target.value.replace(money(k) ? /[^\d.,]/g : /\D/g, '').slice(0, 9))} style={inputStyle} />
        </Field>
      ))}
      <Field label="Monnaie de ces montants">{pills('cur', [['EUR', 'Euro'], ['DZD', 'Dinar']], t.base.cond.cur === 'DZD' ? 'dinar' : 'euro')}</Field>
      <Field label="Assurance">{pills('insurance', INS, INS.find(([k]) => k === t.base.cond.insurance)![1].toLowerCase())}</Field>
      {NOTES.map(([k, label], i) => (i === 0 || f.note!.trim() || t.base.cond.note) && (
        <Field key={k} label={label} hint={i === 1 ? 'Langue laissée vide : le client lit le texte français' : undefined}>
          <textarea value={f[k]} rows={2} maxLength={400} dir={k === 'note_ar' ? 'rtl' : undefined} placeholder={String(t.base.cond[k] ?? '')} onChange={e => set(k, e.target.value)} style={{ ...inputStyle, padding: '12px 15px', resize: 'vertical' }} />
        </Field>
      ))}
      {error && <div style={{ fontSize: 13.5, fontWeight: 600, color: T.bad, textAlign: 'center' }}>{error}</div>}
    </Sheet>
  );
}
