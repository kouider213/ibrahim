import { useEffect, useState } from 'react';
import { apiFetch } from '../services/api.ts';
import { T, Card, Segmented } from './ui/Kit.tsx';
import { Icon } from './ui/Icon.tsx';

// 30/12 — OÙ J'EN SUIS : corps, argent, FIK, famille. Un chiffre, son sens, une action. Même calcul que « où j'en suis » sur Telegram (backend bord.ts).
type P = 'jour' | 'semaine' | 'mois';
interface Ligne { id: string; title: string; main: string; sub: string; sens: 'mieux' | 'moins' | 'pareil' | null; act: string; page: string }
const SENS = { mieux: ['Mieux', T.ok], moins: ['Moins', T.warn], pareil: ['Pareil', T.muted] } as const;
export default function Bord({ tick, hide }: { tick: number; hide: boolean }) {
  const [p, setP] = useState<P>('semaine'), [all, setAll] = useState<Partial<Record<P, Ligne[]>>>({}), [err, setErr] = useState(false);
  useEffect(() => { let on = true; setErr(false); apiFetch<{ lignes: Ligne[] }>(`/api/jarvis/bord?p=${p}`).then(r => { if (on) setAll(a => ({ ...a, [p]: r.lignes })); }).catch(() => { if (on) setErr(true); }); return () => { on = false; }; }, [p, tick]);
  const l = all[p], mask = (t: string) => (hide ? t.replace(/\d[\d\s\u202f]*€/g, '••• €') : t);
  return <section aria-label="Où j’en suis"><h2 style={{ fontSize: 19, fontWeight: 660, letterSpacing: '-0.03em', margin: '22px 2px 10px' }}>Où j’en suis</h2>
    <Segmented<P> value={p} onChange={setP} items={[{ id: 'jour', label: 'Jour' }, { id: 'semaine', label: '7 jours' }, { id: 'mois', label: '30 jours' }]} />
    <Card pad={0} style={{ marginTop: 10, minHeight: 330 }}>{!l ? <div style={{ padding: 16, color: T.muted, fontSize: 14 }}>{err ? 'Pas chargé. Change de période pour réessayer.' : 'Chargement…'}</div> : l.map((x, i) =>
      <button key={x.id} onClick={() => window.dispatchEvent(new CustomEvent('dz:go', { detail: x.page }))} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '2px 10px', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderTop: i ? `1px solid ${T.line}` : 'none', padding: '13px 16px', color: T.text, fontFamily: 'inherit', cursor: 'pointer' }}>
        <span style={{ fontSize: 13.5, color: T.muted }}>{x.title}</span><span style={{ fontSize: 13, color: x.sens ? SENS[x.sens][1] : T.muted, fontWeight: 600 }}>{x.sens ? SENS[x.sens][0] : ''}</span>
        <span className="dz-num" style={{ fontSize: 17.5, fontWeight: 640, letterSpacing: '-0.02em' }}>{mask(x.main)}</span><span style={{ alignSelf: 'center', justifySelf: 'end', color: T.muted }}><Icon name="chevronRight" size={15} /></span>
        <span style={{ gridColumn: '1 / -1', fontSize: 13.5, color: T.muted, lineHeight: 1.4 }}>{mask(x.sub)}</span><span style={{ gridColumn: '1 / -1', fontSize: 14.5, lineHeight: 1.4, marginTop: 3 }}>{mask(x.act)}</span>
      </button>)}</Card></section>;
}
