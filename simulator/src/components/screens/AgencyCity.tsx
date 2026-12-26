import { useState } from 'react';
import { type AgenciesView, type CityAssets, type CityThing } from '../../services/api.ts';
import { T, Btn, Sheet, Field, inputStyle, Empty, Toggle } from '../ui/Kit.tsx';
import { List, Item, Meter, StatStrip, Pill } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';

// 19/12 (Kouider : « chaque ville a ses véhicules, ses biens, ses partenaires, ses objectifs ») : ce qu'une ville a, et où elle en est.
// Tout est privé : rien d'ici n'est montré aux clients.

const num = (n: number) => n.toLocaleString('fr-FR');
const price = (t: CityThing) => (t.price == null ? undefined : `${num(t.price)} ${t.currency === 'DZD' ? 'DA' : '€'}`);
const go = (page: string, partner?: string) => { if (partner) sessionStorage.setItem('dz:partner', partner); window.dispatchEvent(new CustomEvent('dz:go', { detail: page })); };
const Face = ({ url, round }: { url: string | null; round?: boolean }) => url ? <img src={url} alt="" loading="lazy" style={{ width: 40, height: 40, borderRadius: round ? 20 : 10, objectFit: 'cover', flexShrink: 0 }} /> : undefined;

/** Objectifs, partenaires, biens, autos à vendre et services d'une ville. */
export type KarimMode = '50' | 'voir' | null;
const KM: Array<[KarimMode, string, string]> = [[null, 'Ne voit rien', 'Tout reste à toi'], ['voir', 'Il voit et gère', 'Le bénéfice reste à toi'], ['50', 'Partagé 50/50', 'Il voit et le bénéfice est partagé']];
/** 20/12 : Karim dans une ville = le réglage de chacun de ses partenaires ; « Mélangé » si tous ne sont pas pareils. */
export const karimOf = (c: CityAssets): KarimMode | 'mix' | 'none' => { const l = c.partners.filter(p => p.home); if (!l.length) return 'none'; const m = l[0]!.karim ?? null; return l.every(p => (p.karim ?? null) === m) ? m : 'mix'; };
export const karimLabel = (k: KarimMode | 'mix' | 'none', name: string) => k === 'none' ? '' : k === 'mix' ? `${name} : selon le partenaire` : k === '50' ? `${name} : 50/50` : k === 'voir' ? `${name} voit` : `${name} ne voit rien`;
export function CityContent({ c, cars, onCars, onGoals, onPartners, karim }: { c: CityAssets; cars: string[]; onCars?: () => void; onGoals: () => void; onPartners: () => void; karim?: { name: string; busy: boolean; set: (m: KarimMode) => void } }) {
  const goals = c.goals.filter(g => g.target), km = karimOf(c), mine = c.partners.filter(p => p.home);
  const things = (title: string, icon: string, l: CityThing[], page: string) => l.length > 0 && (
    <List title={`${title} · ${l.length}`}>{l.map(t => <Item key={t.id} icon={icon} color={T.accent} lead={<Face url={t.image_url} /> } title={t.title} sub={t.sub} value={price(t)} onClick={() => go(page)} chevron />)}</List>
  );
  return (
    <>
      <StatStrip items={[{ label: 'Voitures', value: cars.length, sub: 'dans cette ville', onClick: onCars }, { label: 'Locations', value: c.month.rentals, sub: 'ce mois-ci' }, { label: 'Bénéfice', value: `${num(c.month.profit)} €`, sub: c.month.profit_da ? `+ ${num(c.month.profit_da)} DA` : 'ce mois-ci' }]} />
      <List title="Objectifs">
        {goals.map(g => {
          const pct = Math.round(g.now / g.target! * 100), done = g.now >= g.target!;
          return (
            <div key={g.key} style={{ padding: '12px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 14, color: T.text, marginBottom: 8 }}>
                <span>{g.label}{g.month ? ' ce mois-ci' : ''}</span>
                <span className="dz-num" style={{ fontWeight: 600, color: done ? T.ok : T.text, whiteSpace: 'nowrap' }}>{num(g.now)} / {num(g.target!)}{g.unit ? ` ${g.unit}` : ''}</span>
              </div>
              <Meter pct={pct} color={done ? T.ok : T.accent} />
            </div>
          );
        })}
        <Item icon="target" color={T.accent} title={goals.length ? 'Changer les objectifs' : 'Fixer les objectifs'} sub={goals.length ? undefined : 'Voitures, partenaires, biens, locations, bénéfice'} onClick={onGoals} chevron />
      </List>
      <List title={`Partenaires · ${c.partners.length}`}>
        {c.partners.map(p => <Item key={p.id} icon="handshake" color={T.accent} lead={<Face url={p.photo} round />} title={p.name} sub={[p.role, p.status !== 'actif' && p.status, !p.home && `basé à ${p.city || 'Oran'}`, p.offers].filter(Boolean).join(' · ') || 'Aucune offre'} onClick={() => go('partners', p.id)} chevron />)}
        <Item icon="plus" color={T.accent} title="Ajouter un partenaire" onClick={onPartners} chevron />
      </List>
      {karim && mine.length > 0 && (
        <List title={`${karim.name} dans cette ville`}>
          {KM.map(([m, t, sub]) => <Item key={String(m)} icon={km === m ? 'check' : 'user'} color={km === m ? T.ok : T.muted} title={t} sub={`${sub} · ${mine.length} partenaire${mine.length > 1 ? 's' : ''} de la ville`} onClick={() => { if (!karim.busy && km !== m) karim.set(m); }} right={km === m ? <span style={{ fontSize: 12.5, fontWeight: 620, color: T.ok }}>Actuel</span> : undefined} />)}
          {km === 'mix' && <div style={{ padding: '10px 14px', fontSize: 13, lineHeight: 1.45, color: T.muted }}>Aujourd'hui, c'est différent selon le partenaire. Touche un choix pour mettre toute la ville pareil, ou règle chacun dans PARTENAIRES.</div>}
        </List>
      )}
      {things('Biens immobiliers', 'home', c.properties, 'immo')}
      {things('Autos à vendre', 'tag', c.sales, 'vente')}
      {things('Services et activités', 'sparkles', c.services, 'partners')}
    </>
  );
}

export function GoalsSheet({ title, c, busy, onClose, onSave }: { title: string; c: CityAssets; busy: boolean; onClose: () => void; onSave: (b: Record<string, string>) => void }) {
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(c.goals.map(g => [g.key, g.target ? String(g.target) : ''])));
  return (
    <Sheet title={`Objectifs ${title}`} subtitle="Pour cette ville seulement. Vide = pas d'objectif." onClose={onClose}
      footer={<><Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} onClick={() => onSave(f)} style={{ flex: 1 }}>Enregistrer</Btn></>}>
      {c.goals.map(g => (
        <Field key={g.key} label={`${g.label}${g.month ? ' par mois' : ''}${g.unit ? ` (${g.unit})` : ''}`} hint={`Aujourd'hui : ${num(g.now)}${g.unit ? ` ${g.unit}` : ''}${g.month ? ' ce mois-ci' : ''}`}>
          <input value={f[g.key] ?? ''} inputMode="numeric" aria-label={g.label} onChange={e => setF(x => ({ ...x, [g.key]: e.target.value.replace(/[^\d]/g, '') }))} style={inputStyle} />
        </Field>
      ))}
    </Sheet>
  );
}

export interface NewPartner { name: string; role: string; phone: string; karim?: KarimMode }
/** Plusieurs partenaires par ville : en créer un nouveau, ou ranger ici un partenaire déjà enregistré. */
export function PartnerSheet({ id, city, v, busy, onClose, onCreate, onMove, karimName }: { id: string; city: string; v: AgenciesView; busy: boolean; onClose: () => void; onCreate: (p: NewPartner) => void; onMove: (partner: string, name: string, to: string) => void; karimName?: string }) {
  // 20/12 : un nouveau partenaire suit le réglage Karim de la ville (s'il est le même pour tous), sinon « ne voit rien »
  const town = v.content?.cities[id], k0 = town ? karimOf(town) : 'none';
  const [f, setF] = useState<NewPartner>({ name: '', role: '', phone: '', karim: k0 === '50' || k0 === 'voir' ? k0 : null });
  const all = v.content ? [...Object.entries(v.content.cities).flatMap(([c, x]) => x.partners.filter(p => p.home).map(p => ({ ...p, at: c }))), ...v.content.loose.partners.map(p => ({ ...p, at: '' }))] : [];
  return (
    <Sheet title={`Partenaires ${city}`} subtitle="Autant que tu veux par ville" onClose={onClose}>
      <Field label="Nouveau partenaire"><input value={f.name} placeholder="Nom" onChange={e => setF({ ...f, name: e.target.value })} style={inputStyle} /></Field>
      <Field label="Ce qu'il fait"><input value={f.role} placeholder="Loueur de voitures, agent immobilier…" onChange={e => setF({ ...f, role: e.target.value })} style={inputStyle} /></Field>
      <Field label="Téléphone"><input value={f.phone} inputMode="tel" onChange={e => setF({ ...f, phone: e.target.value })} style={inputStyle} /></Field>
      {karimName && <Field label={`${karimName} et ce partenaire`}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{KM.map(([m, t]) => <Pill key={String(m)} on={(f.karim ?? null) === m} onClick={() => setF({ ...f, karim: m })}>{t}</Pill>)}</div></Field>}
      <Btn variant="primary" disabled={busy || !f.name.trim()} onClick={() => onCreate(f)} style={{ width: '100%', marginBottom: 18 }}><Icon name="plus" size={17} /> Ajouter ici</Btn>
      {all.length > 0 && <List title="Déjà enregistrés">{all.map(p => {
        const here = p.at === id;
        // À Oran, on ne peut pas « décocher » : on range le partenaire dans une autre ville depuis cette ville
        return <Item key={p.id} icon="user" color={T.accent} title={p.name} sub={here ? 'Dans cette ville' : `Actuellement : ${p.city || 'Oran'}`} right={here && id === 'oran' ? <Icon name="check" size={18} color={T.ok} /> : <Toggle on={here} colorOff={T.muted} busy={busy} label={p.name} onChange={() => onMove(p.id, p.name, here ? 'oran' : id)} />} />;
      })}</List>}
      {!v.content && <Empty icon="⚠️" title="Liste indisponible" text="Réessaie dans un instant." />}
      <div style={{ fontSize: 13, lineHeight: 1.5, color: T.muted, margin: '4px 4px 0' }}>Changer un partenaire de ville ne déplace pas ses voitures. Pour les déplacer, touche « Voitures » dans la ville voulue.</div>
    </Sheet>
  );
}
