// EN CHIFFRES (30/12) — « un maximum d'infos, pas que pour les leads mais pour tout, et ce que j'oublie ».
// Un seul bloc pour toutes les pages : une ligne en haut de la page, tout le détail dans une feuille (Ma pub l'affiche en entier).
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { apiFetch, getSimActor } from '../services/api.ts';
import { errMsg } from '../services/errors.ts';
import { T, Sheet, btnStyle, glass } from './ui/Kit.tsx';
import { Icon } from './ui/Icon.tsx';
import ClientMemoryCard from './ClientMemoryCard.tsx';

export interface PubLine { id: string; title: string; at: string; plays: number; likes: number; saves: number; shares: number; comments: number; ratio: number; sec: number; topic: string; lesson: string; leads: number | null; week?: number }
export interface Insights { since?: string; tiles: Array<{ label: string; value: string; sub?: string; tone?: 'ok' | 'warn' | 'bad' }>; bars: Array<{ title: string; note?: string; unit?: string; rows: Array<{ label: string; n: number; sub?: string }> }>; notes: string[]; pubs?: PubLine[] }
export type InsightPage = 'demandes' | 'pub' | 'reservations' | 'parc' | 'clients' | 'site';
const nf = (n: number) => n.toLocaleString('fr-FR');
const TONE = { ok: T.ok, warn: T.warn, bad: T.bad };
const box: CSSProperties = { ...glass(), borderRadius: 20, padding: 16, marginBottom: 12 };
const head: CSSProperties = { fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em', color: T.text };

export function useInsights(page: InsightPage, tick = 0): { d: Insights | null; err: string; retry: () => void } {
  const [d, setD] = useState<Insights | null>(null), [err, setErr] = useState(''), [n, setN] = useState(0), on = getSimActor() === 'kouider';
  useEffect(() => { if (!on) return; let off = false; setErr(''); apiFetch<Insights>(`/api/insights/page/${page}`).then(x => { if (!off) setD(x); }).catch(e => { if (!off) setErr(errMsg(e, 'Chiffres pas chargés.')); }); return () => { off = true; }; }, [page, n, tick, on]);
  return { d, err, retry: () => setN(x => x + 1) };
}

export function Tiles({ items }: { items: Insights['tiles'] }) {
  return <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length === 3 || items.length > 4 ? 3 : 2}, minmax(0, 1fr))`, gap: '16px 12px' }}>
    {items.map(t => <div key={t.label} style={{ minWidth: 0 }}>
      <div className="dz-num" style={{ fontSize: t.value.length > 8 ? 16 : 24, lineHeight: '28px', fontWeight: 640, letterSpacing: '-0.035em', color: t.tone ? TONE[t.tone] : T.text }}>{t.value}</div>
      <div style={{ fontSize: 13, color: T.text, lineHeight: 1.3 }}>{t.label}</div>
      {t.sub && <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{t.sub}</div>}
    </div>)}
  </div>;
}
function BarBlock({ b }: { b: Insights['bars'][number] }) {
  const max = Math.max(...b.rows.map(r => r.n)), ranked = max === 0;
  return <div style={box}>
    <div style={head}>{b.title}</div>{b.note && <div style={{ fontSize: 13, color: T.muted, marginTop: 2, lineHeight: 1.4 }}>{b.note}</div>}
    <div style={{ marginTop: 12, display: 'grid', gap: 11 }}>
      {b.rows.map((r, i) => ranked ? <div key={r.label} style={{ fontSize: 14.5, color: T.text, display: 'flex', gap: 10 }}><span className="dz-num" style={{ color: T.muted, width: 14 }}>{i + 1}</span><span>{r.label}</span></div>
        : <div key={r.label}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14, color: T.text }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{r.label}{r.sub && <span style={{ color: T.muted, fontSize: 12.5 }}> · {r.sub}</span>}</span><b className="dz-num" style={{ fontWeight: 620, whiteSpace: 'nowrap' }}>{nf(r.n)}{b.unit ? ` ${b.unit}` : ''}</b></div>
          <div style={{ height: 7, borderRadius: 4, background: 'rgba(var(--dz-ink-rgb),0.07)', marginTop: 5, overflow: 'hidden' }}><div style={{ height: '100%', width: `${Math.max(r.n ? 2 : 0, (r.n / max) * 100)}%`, borderRadius: 4, background: T.accent }} /></div>
        </div>)}
    </div>
  </div>;
}
export function Notes({ list, title = 'À savoir' }: { list: string[]; title?: string }) {
  return list.length ? <div style={box}><div style={head}>{title}</div><div style={{ marginTop: 8, display: 'grid', gap: 11 }}>
    {list.map(n => <div key={n} style={{ display: 'flex', gap: 10, fontSize: 14.5, lineHeight: 1.5, color: T.text }}><span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, background: T.accent, marginTop: 8, flexShrink: 0 }} /><span>{n}</span></div>)}
  </div></div> : null;
}
export function InsightsBody({ d, children }: { d: Insights; children?: ReactNode }) {
  return <>{d.tiles.length > 0 && <div style={box}><Tiles items={d.tiles} /></div>}<Notes list={d.notes} />{children}{d.bars.map(b => <BarBlock key={b.title} b={b} />)}</>;
}

/** La ligne « En chiffres » en haut d'une page. Kouider seulement : les autres comptes ne voient rien. */
export default function PageInsights({ page, style }: { page: InsightPage; style?: CSSProperties }) {
  const { d, err, retry } = useInsights(page), [open, setOpen] = useState(false);
  if (getSimActor() !== 'kouider' || (!d && !err) || (d && !Array.isArray(d.tiles))) return null;
  return <>
    <button className="dz-press" onClick={() => (d ? setOpen(true) : retry())} style={{ ...glass(), width: '100%', borderRadius: 18, padding: '13px 14px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', color: T.text, fontFamily: T.font, cursor: 'pointer', ...style }}>
      <span style={{ width: 38, height: 38, borderRadius: 12, background: 'rgba(var(--dz-ink-rgb),0.06)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name="chart" size={19} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 620 }}>En chiffres</span>
        <span style={{ fontSize: 13, color: T.muted, lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{d ? d.notes.find(n => !n.startsWith('Calculé')) ?? d.tiles.map(t => `${t.label} : ${t.value}`).join(', ') : `${err} Touche pour réessayer.`}</span></span>
      <Icon name="chevronRight" size={18} color={T.muted} />
    </button>
    {open && d && <Sheet title="En chiffres" subtitle={d.since} onClose={() => setOpen(false)}><InsightsBody d={d} /></Sheet>}
  </>;
}

interface Detail { facts: Array<{ label: string; value: string }>; missing: string[]; next: string; others: Array<{ title: string; sub: string }>; rentals: Array<{ title: string; sub: string }> }
/** Tout ce qu'on sait sur une demande : quoi faire, ce qui manque, ses locations, ses autres demandes, la mémoire de Dzaryx. */
export function DemandeSheet({ id, name, phone, title, onClose }: { id: string; name: string; phone?: string; title: string; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null), [err, setErr] = useState(''), [n, setN] = useState(0);
  useEffect(() => { let off = false; setErr(''); apiFetch<Detail>(`/api/insights/demande?id=${encodeURIComponent(id)}`).then(x => { if (!off) setD(x); }).catch(e => { if (!off) setErr(errMsg(e)); }); return () => { off = true; }; }, [id, n]);
  const h = (t: string, right?: ReactNode) => <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, ...head }}><span>{t}</span>{right}</div>;
  const rows = (l: Detail['others']) => l.map(o => <div key={o.title + o.sub} style={{ padding: '7px 0', fontSize: 14.5, color: T.text, lineHeight: 1.4 }}>{o.title}<div style={{ fontSize: 13, color: T.muted }}>{o.sub}</div></div>);
  return <Sheet title={name || 'Client'} subtitle={title.slice(0, 80)} onClose={onClose}>
    {err && <div role="alert" style={box}><div style={{ fontSize: 14.5, color: T.text, marginBottom: 10 }}>{err}</div><button style={btnStyle('ghost')} onClick={() => setN(x => x + 1)}>Réessayer</button></div>}
    {!d && !err && <div style={{ ...box, color: T.muted, fontSize: 14.5 }}>Je rassemble tout ce qu’on sait…</div>}
    {d && <>
      <div style={{ ...box, borderColor: T.accent }}>{h('À faire maintenant')}<div style={{ fontSize: 15.5, fontWeight: 600, lineHeight: 1.45, color: T.text }}>{d.next}</div>
        {d.missing.length > 0 && <div style={{ fontSize: 13.5, color: T.muted, marginTop: 6 }}>Il manque : {d.missing.join(', ')}.</div>}</div>
      <div style={box}>{h('La demande')}{d.facts.map(f => <div key={f.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '7px 0', fontSize: 14.5, lineHeight: 1.4 }}><span style={{ color: T.muted, flexShrink: 0 }}>{f.label}</span><span style={{ color: T.text, textAlign: 'right', overflowWrap: 'anywhere' }}>{f.value}</span></div>)}</div>
      {d.rentals.length > 0 && <div style={box}>{h('Ses locations')}{rows(d.rentals)}</div>}
      {d.others.length > 0 && <div style={box}>{h('Ses autres demandes')}{rows(d.others)}</div>}
      {name && <ClientMemoryCard name={name} phone={phone} box={box} title={h} />}
    </>}
  </Sheet>;
}
