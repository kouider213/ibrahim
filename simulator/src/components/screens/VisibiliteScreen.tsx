import { useCallback, useEffect, useState } from 'react';
import { business } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import PageInsights from '../PageInsights.tsx';
import { T, PageHeader, Screen, Btn, Empty, Segmented } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip } from '../ui/Pro.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// VISIBILITÉ (26/12, Kouider : « les gens doivent venir vers nous ») : notre place sur Google et ce que font les vrais visiteurs, 28 jours.
// Chiffres et conseils : serveur (google-visibility.ts). Google a 2 à 3 jours de retard.
interface Totals { clicks: number; seen: number; pos: number }
export interface Visibility {
  google: { now: Totals; before: Totals } | null; problem: string | null;
  site: { visitors: number; google: number; car: number; contact: number; sent: number };
  top3: number; page1: number; total: number;
  queries: Array<{ q: string; clicks: number; seen: number; pos: number; before: number | null }>;
  pages: Array<{ url: string; path: string; clicks: number; seen: number; pos: number }>;
  tips: Array<{ level: 'ok' | 'warn' | 'info'; title: string; text: string }>;
}
const n0 = (n: number) => n.toLocaleString('fr-FR');
const pl = (n: number, w: string) => `${n0(n)} ${w}${n > 1 ? 's' : ''}`;
const place = (p: number) => { const n = Math.max(1, Math.round(p)); return n === 1 ? '1re' : `${n}e`; };
const colOf = (p: number) => (p <= 3.4 ? T.ok : p <= 10.4 ? T.accent : T.muted);
const diff = (a: number, b: number) => (a === b ? 'comme avant' : `${a > b ? '+' : '−'}${n0(Math.abs(a - b))} en 28 j`);
/** Mouvement de place : monter = un numéro plus petit. */
const move = (pos: number, before: number | null) => { if (before === null) return { t: 'nouveau', c: T.accent }; const d = Math.round(before) - Math.round(pos); return d > 0 ? { t: `▲ ${d}`, c: T.ok } : d < 0 ? { t: `▼ ${-d}`, c: T.bad } : { t: 'stable', c: T.muted }; };
const nice = (p: string) => (p === '/' ? 'Accueil' : p.replace(/^\//, '').replace(/-[0-9a-f]{8}-[0-9a-f-]{27}$/, '').replace(/^(cars|blog|location)\//, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()));

export default function VisibiliteScreen() {
  const [v, setV] = useState<Visibility | null>(null), [err, setErr] = useState(''), [tab, setTab] = useState<'q' | 'p'>('q');
  const load = useCallback(async () => { try { setV(await business.insightsVisibility()); setErr(''); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  const header = <PageHeader title="Visibilité" subtitle="Notre place sur Google, 28 derniers jours" />;
  if (err && !v) return <Screen header={header}><Empty icon="⚠️" title="Chargement impossible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /></Screen>;
  if (!v) return <Screen header={header}><SkeletonCards /></Screen>;
  const g = v.google, s = v.site;
  return (
    <Screen header={header}>
      {g ? <StatStrip items={[
        { label: 'Vus sur Google', value: n0(g.now.seen), sub: diff(g.now.seen, g.before.seen) },
        { label: 'Clics', value: n0(g.now.clicks), sub: diff(g.now.clicks, g.before.clicks) },
        { label: 'En 1re page', value: v.page1, sub: `sur ${pl(v.total, 'recherche')}` },
      ]} /> : <Panel title="Google"><div style={{ fontSize: 14, color: T.muted, lineHeight: 1.5 }}>{v.problem}. Les visites du site restent à jour.</div></Panel>}

      <List title="À faire">
        {v.tips.map(t => <Item key={t.title} icon={t.level === 'warn' ? '⚠️' : t.level === 'ok' ? '✅' : '💡'} color={t.level === 'warn' ? T.warn : t.level === 'ok' ? T.ok : T.accent} title={t.title} sub={t.text} />)}
      </List>

      <PageInsights page="site" />
      <List title="Sur le site">
        <Item title="Vrais visiteurs" sub="Sans les robots ni nous" value={n0(s.visitors)} />
        <Item title="Venus de Google" value={n0(s.google)} />
        <Item title="Ont regardé une voiture" value={n0(s.car)} />
        <Item title="Ont écrit ou appelé" value={n0(s.contact)} />
        <Item title="Ont envoyé une demande" value={n0(s.sent)} />
      </List>

      {g && <>
        <Segmented gap={12} value={tab} onChange={setTab} items={[{ id: 'q', label: 'Recherches' }, { id: 'p', label: 'Pages' }]} />
        {tab === 'q' ? (v.queries.length ? <List>
          {v.queries.map(q => { const m = move(q.pos, q.before); return <Item key={q.q} title={q.q} sub={`Vue ${n0(q.seen)} fois, ${pl(q.clicks, 'clic')}`} value={place(q.pos)} valueColor={colOf(q.pos)} valueSub={<span style={{ color: m.c }}>{m.t}</span>} />; })}
        </List> : <Empty icon="🔎" title="Aucune recherche" text="Google ne nous a encore montrés pour aucune recherche." />)
          : (v.pages.length ? <List>
            {v.pages.map(p => <Item key={p.url} title={nice(p.path)} sub={`Vue ${n0(p.seen)} fois, ${pl(p.clicks, 'clic')}`} value={place(p.pos)} valueColor={colOf(p.pos)} chevron onClick={() => window.open(p.url, '_blank', 'noopener')} />)}
          </List> : <Empty icon="🔎" title="Aucune page" text="Google n'a encore montré aucune page." />)}
        <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.5, padding: '0 4px 8px' }}>La flèche compare aux 28 jours d'avant. Google donne ses chiffres avec 2 à 3 jours de retard.</div>
      </>}
    </Screen>
  );
}
