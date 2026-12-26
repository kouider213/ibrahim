import { useState } from 'react';
import { showPhone } from '../../services/contact.ts';
import { askOk } from '../ui/Dialog.tsx';
import { T, Btn, Sheet, Field, inputStyle, Badge } from '../ui/Kit.tsx';
import { List, Item, Pill, Choice, LinkBtn } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';

// 26/12 (Kouider : « si un jour je veux mettre 2 numéros ou même plusieurs ») : numéros en plus sur le site, un par service.
// Le WhatsApp principal ne bouge pas : c'est le seul que Dzaryx lit. Enregistré par /api/company (phones).
export type Service = 'general' | 'location' | 'vente' | 'import' | 'immo' | 'entreprise';
export interface ExtraPhone { id?: string; label: string; number: string; wa: boolean; call: boolean; service: Service }
const SV: Array<[Service, string, string]> = [['general', 'Général', 'Page Contact et bas de page'], ['location', 'Location', 'Boutons WhatsApp des pages location et réservation'], ['vente', 'Vente de voitures', 'Boutons WhatsApp des pages vente'],
  ['import', 'Importation', 'Boutons WhatsApp des pages importation'], ['immo', 'Immobilier', 'Boutons WhatsApp des pages immobilier'], ['entreprise', 'Entreprises', 'Boutons WhatsApp de la page entreprises']];
export const svName = (s: Service) => SV.find(x => x[0] === s)?.[1] ?? 'Général';

export default function PhonesList({ phones, busy, onSave }: { phones: ExtraPhone[]; busy: boolean; onSave: (l: ExtraPhone[], done: string) => Promise<boolean> }) {
  const [e, setE] = useState<{ i: number; p: ExtraPhone } | null>(null);
  const set = (x: Partial<ExtraPhone>) => setE(v => (v ? { ...v, p: { ...v.p, ...x } } : v));
  const save = async () => { if (!e) return; const l = e.i < 0 ? [...phones, e.p] : phones.map((p, i) => (i === e.i ? e.p : p)); if (await onSave(l, e.i < 0 ? 'Numéro ajouté sur le site' : 'Numéro modifié sur le site')) setE(null); };
  const remove = async () => { if (!e || !(await askOk(`Enlever ${showPhone(e.p.number)} du site ?`, { danger: true, ok: 'Enlever' }))) return; if (await onSave(phones.filter((_, i) => i !== e.i), 'Numéro enlevé du site')) setE(null); };
  const add = () => setE({ i: -1, p: { label: '', number: '', wa: true, call: false, service: 'general' } });
  return <>
    <List title="Autres numéros sur le site" right={phones.length < 8 ? <LinkBtn color={T.accent} onClick={add}><Icon name="plus" size={13} stroke={2.4} /> Ajouter</LinkBtn> : undefined}>
      {phones.length ? phones.map((p, i) => <Item key={p.number} icon={p.wa ? 'whatsapp' : 'phone'} color={T.accent} title={p.label || svName(p.service)} sub={<span style={{ color: T.text }}>{showPhone(p.number)}</span>} right={<Badge color={T.muted}>{svName(p.service)}</Badge>} chevron onClick={() => setE({ i, p: { ...p } })} />)
        : <div style={{ padding: 16, fontSize: 14, color: T.muted, lineHeight: 1.5 }}>Un seul numéro pour tout. Tu peux en ajouter un par service, par exemple un pour l'importation.</div>}
    </List>
    {e && <Sheet title={e.i < 0 ? 'Ajouter un numéro' : 'Modifier le numéro'} subtitle="Affiché sur le site, en plus du principal" onClose={() => setE(null)}
      footer={<>{e.i >= 0 && <Btn onClick={() => void remove()} disabled={busy} color={T.bad} style={{ flex: 1 }}>Enlever</Btn>}<Btn variant="primary" disabled={busy || !e.p.number.trim() || (!e.p.wa && !e.p.call)} style={{ flex: 2 }} onClick={() => void save()}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn></>}>
      <Field label="Numéro" hint="Avec l'indicatif du pays, ou 05… pour l'Algérie."><input autoFocus={e.i < 0} style={inputStyle} inputMode="tel" value={e.p.number} placeholder="+213 5…" onChange={x => set({ number: x.target.value })} /></Field>
      <Field label="Il sert à"><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{SV.map(([k, l]) => <Pill key={k} on={e.p.service === k} onClick={() => set({ service: k })}>{l}</Pill>)}</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 8, lineHeight: 1.45 }}>{SV.find(x => x[0] === e.p.service)?.[2]}</div></Field>
      <Field label="Nom affiché" hint="Laisse vide pour écrire le nom du service."><input style={inputStyle} value={e.p.label} placeholder={svName(e.p.service)} maxLength={40} onChange={x => set({ label: x.target.value })} /></Field>
      <Choice on={e.p.wa} onClick={() => set({ wa: !e.p.wa })} title="WhatsApp" sub="Le client peut écrire à ce numéro" icon="whatsapp" />
      <Choice on={e.p.call} onClick={() => set({ call: !e.p.call })} title="Appel" sub="Le client peut appeler ce numéro" icon="phone" />
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, marginTop: 10 }}>Dzaryx lit seulement le WhatsApp principal. Les messages envoyés à ce numéro arrivent sur son téléphone, pas dans Demandes.</div>
    </Sheet>}
  </>;
}
