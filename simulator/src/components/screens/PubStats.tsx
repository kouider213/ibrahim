// MA PUB en chiffres (30/12) : chaque pub mesurée, ce qu'on en a appris, les demandes arrivées après, et la suite programmée.
import { useState } from 'react';
import { T, Segmented, btnStyle, glass } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { InsightsBody, Tiles, useInsights, type PubLine } from '../PageInsights.tsx';

const nf = (n: number) => n.toLocaleString('fr-FR');
const box = { ...glass(), borderRadius: 20, padding: 16, marginBottom: 12 };
type Sort = 'date' | 'vues' | 'demandes';

export default function PubStats({ tick }: { tick: number }) {
  const { d, err, retry } = useInsights('pub', tick), [all, setAll] = useState(false), [open, setOpen] = useState(''), [sort, setSort] = useState<Sort>('date'), [more, setMore] = useState(false);
  if (err && !d) return <div style={box}><div style={{ fontSize: 14.5, color: T.text, marginBottom: 10 }}>{err}</div><button style={btnStyle('ghost')} onClick={retry}>Réessayer</button></div>;
  if (!d) return <div style={{ ...box, color: T.muted, fontSize: 14.5, minHeight: 150 }}>Je lis tes chiffres…</div>;
  const pubs = [...(d.pubs ?? [])].sort((a, b) => sort === 'vues' ? b.plays - a.plays : sort === 'demandes' ? (b.leads ?? -1) - (a.leads ?? -1) : b.at.localeCompare(a.at)), max = Math.max(1, ...pubs.map(p => p.plays)), shown = all ? pubs : pubs.slice(0, 4);
  const line = (p: PubLine) => <div key={p.id} style={{ borderTop: `1px solid ${T.line}` }}>
    <button aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? '' : p.id)} style={{ width: '100%', padding: '12px 0', border: 0, background: 'none', color: T.text, fontFamily: T.font, textAlign: 'left', cursor: 'pointer' }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5, fontWeight: 600, lineHeight: 1.35 }}><span>{p.title}</span><span className="dz-num" style={{ whiteSpace: 'nowrap' }}>{nf(p.plays)} vues</span></span>
      <span style={{ display: 'block', height: 6, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.07)', margin: '7px 0 6px' }}><span style={{ display: 'block', height: '100%', borderRadius: 3, width: `${(p.plays / max) * 100}%`, background: T.accent }} /></span>
      <span style={{ fontSize: 13, color: T.muted }}>{new Date(p.at).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · {p.topic}{p.sec ? ` · ${p.sec} s` : ''}{p.leads ? ` · ${p.leads} demande${p.leads > 1 ? 's' : ''} après` : ''}</span>
    </button>
    {open === p.id && <div style={{ paddingBottom: 14 }}>
      <Tiles items={[{ label: 'J’aime', value: nf(p.likes) }, { label: 'Commentaires', value: nf(p.comments) }, { label: 'Enregistrées', value: nf(p.saves) }, { label: 'Partages', value: nf(p.shares) }, { label: 'Après 7 jours', value: p.week ? nf(p.week) : '—', sub: p.week ? 'vues' : 'pas encore' }, { label: 'Demandes en 48 h', value: p.leads === null ? '—' : nf(p.leads), sub: p.leads === null ? 'trop tôt' : undefined }]} />
      {p.ratio > 0 && <div style={{ fontSize: 14, lineHeight: 1.5, color: T.text, marginTop: 12 }}>{p.ratio >= 110 ? `${p.ratio - 100} % de vues en plus que d’habitude.` : p.ratio <= 90 ? `${100 - p.ratio} % de vues en moins que d’habitude.` : 'Comme d’habitude.'}</div>}
      {p.lesson && <div style={{ fontSize: 14, lineHeight: 1.5, color: T.muted, marginTop: 6 }}>{p.lesson}</div>}
    </div>}
  </div>;
  return <>
    <div style={box}><div style={{ fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em', color: T.text, marginBottom: 14 }}>Tes pubs en chiffres</div><Tiles items={d.tiles} /></div>
    {pubs.length > 0 && <div style={box}>
      <div style={{ fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em', color: T.text }}>Pub par pub</div>
      <div style={{ fontSize: 13, color: T.muted, margin: '2px 0 12px', lineHeight: 1.4 }}>{d.since}. Touche une pub pour le détail.</div>
      <Segmented<Sort> gap={8} value={sort} onChange={setSort} items={[{ id: 'date', label: 'Récentes' }, { id: 'vues', label: 'Vues' }, { id: 'demandes', label: 'Demandes' }]} />
      {shown.map(line)}
      {pubs.length > 4 && <button style={{ ...btnStyle('ghost'), width: '100%', marginTop: 6 }} onClick={() => setAll(!all)}>{all ? 'Montrer moins' : `Voir les ${pubs.length} pubs`}</button>}
    </div>}
    <InsightsBody d={{ ...d, tiles: [], bars: more ? d.bars : [] }} />
    {d.bars.length > 0 && <button className="dz-press" onClick={() => setMore(!more)} aria-expanded={more} style={{ ...btnStyle('ghost'), width: '100%', marginBottom: 12, display: 'flex', gap: 8, justifyContent: 'center' }}><Icon name="chart" size={17} />{more ? 'Cacher le détail' : 'Public, sujets, jours, mots tapés'}</button>}
  </>;
}
