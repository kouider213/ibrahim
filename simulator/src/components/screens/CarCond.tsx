// 27/12 (Kouider : « même plusieurs véhicules chez un partenaire peuvent avoir différentes conditions ») :
// toutes les conditions d'UNE voiture. Case vide = suit son partenaire, sa ville ou la règle générale.
import { useEffect, useState } from 'react';
import { business, type CarConditions, type RentalRules } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { T, Btn, Sheet } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { CondSheet } from './CondSheet.tsx';

export function CarCond({ id, name, onClose, onSaved }: { id: string; name: string; onClose: () => void; onSaved?: (r: RentalRules) => void }) {
  const [c, setC] = useState<CarConditions | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const load = () => { setErr(''); business.carConditions(id).then(setC).catch(e => setErr(errMsg(e))); };
  useEffect(load, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <Sheet title={name} subtitle="Conditions de cette voiture" onClose={onClose}>{err ? <><div style={{ fontSize: 14.5, color: T.bad, marginBottom: 12 }}>{err}</div><Btn onClick={load} style={{ width: '100%' }}>Réessayer</Btn></> : <SkeletonCards count={4} />}</Sheet>;
  return <CondSheet busy={busy} error={err} onClose={onClose} t={{
    title: name, subtitle: 'Pour cette voiture seulement : site, réponses, contrats, bons', from: c.from, ...c.own, base: c.base,
    save: async b => { setBusy(true); setErr(''); try { onSaved?.((await business.setCarRules({ car_id: id, ...b })).rules); return true; } catch (e) { setErr(errMsg(e)); return false; } finally { setBusy(false); } },
  }} />;
}

/** Liste des voitures : celles qui ont leurs propres conditions d'abord. */
export function CarCondList({ cars, rules, onPick }: { cars: Array<{ id: string; name: string }>; rules: RentalRules; onPick: (c: { id: string; name: string }) => void }) {
  const own = (id: string) => rules.cars[id], l = [...cars].sort((a, b) => Number(!!own(b.id)) - Number(!!own(a.id)) || a.name.localeCompare(b.name));
  return <div style={{ border: `1px solid ${T.line}`, borderRadius: 15, overflow: 'hidden' }}>{l.map((c, i) => (
    <button key={c.id} onClick={() => onPick(c)} style={{ width: '100%', minHeight: 50, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'transparent', border: 'none', borderTop: i ? `1px solid ${T.line}` : 'none', color: T.text, fontFamily: T.font, fontSize: 14.5, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}>{c.name}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: own(c.id) ? T.accent : T.muted }}>{own(c.id) ? 'Ses conditions' : 'Comme les autres'}</span><Icon name="chevronRight" size={15} />
    </button>))}</div>;
}
