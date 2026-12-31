import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { T, PageHeader, Screen, Btn, Card, Segmented, SectionTitle, Empty, HeadBtn } from '../ui/Kit.tsx';
import { SearchPill, SkeletonCards } from '../ui/Premium.tsx';
import { askOk, askText } from '../ui/Dialog.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// 30/12 — MA MÉMOIRE : ce que Dzaryx sait de lui (corriger, oublier, ajouter), ce qu'il a deviné, et tout ce qui est connecté.
interface Fact { id: string; text: string; at: string; sure: 'sûr' | 'ancien' }
interface View { groups: Array<{ name: string; facts: Fact[] }>; total: number; guesses: Array<{ id: string; text: string; proof: string }>; suites: Array<{ question: string; le: string }>; links: Array<{ id: string; name: string; reads: string; does: string; asks: string; state: string }> }
type Tab = 'sait' | 'devine' | 'liens';
const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const small = { fontSize: 13.5, lineHeight: 1.45, color: T.muted } as const;
const link = { background: 'none', border: 'none', padding: '0 2px', minHeight: 44, color: T.text, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' } as const;

export default function MemoireScreen() {
  const [v, setV] = useState<View | null>(null), [err, setErr] = useState(''), [toast, setToast] = useState(''), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('sait'), [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => { apiFetch<View>('/api/jarvis/memoire').then(x => { setV(x); setErr(''); }).catch(e => setErr(errMsg(e))); }, []);
  useEffect(() => { firstLoad(load); }, [load]); useLive(load);
  const send = async (b: Record<string, unknown>) => {
    setBusy(true);
    try { const r = await apiFetch<{ message: string; view: View }>('/api/jarvis/memoire', { method: 'POST', body: JSON.stringify(b) }); setV(r.view); setToast(r.message); setOpen(null); } catch (e) { setToast(errMsg(e)); } finally { setBusy(false); setTimeout(() => setToast(''), 3000); }
  };
  const add = async () => { const t = await askText('Qu’est-ce que je dois retenir ?', '', { ok: 'Retenir', placeholder: 'Une phrase complète' }); if (t?.trim()) await send({ add: true, text: t }); };
  const fix = async (f: Fact) => { const t = await askText('Écris la bonne version', f.text, { ok: 'Corriger' }); if (t?.trim() && t.trim() !== f.text) await send({ id: f.id, text: t }); };
  const forget = async (f: Fact) => { if (await askOk(`Oublier « ${f.text.slice(0, 140)} » ? Je ne m’en servirai plus.`, { ok: 'Oublier', danger: true })) await send({ id: f.id, remove: true }); };

  const header = <PageHeader title="Ma mémoire" subtitle="Ce que Dzaryx sait de toi" right={<HeadBtn icon="+" label="Ajouter" onClick={() => void add()} />} />;
  if (err && !v) return <Screen header={header}><Empty icon="⚠️" title="Mémoire indisponible" text={err} action={<Btn onClick={load}>Réessayer</Btn>} /></Screen>;
  if (!v) return <Screen header={header}><SkeletonCards /></Screen>;
  const groups = v.groups.map(g => ({ ...g, facts: g.facts.filter(f => norm(f.text).includes(norm(q.trim()))) })).filter(g => g.facts.length), cut = v.links.filter(l => l.state === 'coupé').length;

  return <Screen header={header} toast={toast}>
    <Segmented<Tab> value={tab} onChange={setTab} items={[{ id: 'sait', label: 'Il sait', count: v.total }, { id: 'devine', label: 'Il devine', count: v.guesses.length }, { id: 'liens', label: 'Connecté', count: v.links.length }]} />
    <div style={{ height: 16 }} />
    {tab === 'sait' && <>
      <SearchPill value={q} onChange={setQ} placeholder="Chercher un souvenir" />
      {!groups.length && <Empty title="Rien trouvé" text="Essaie un autre mot, ou ajoute ce souvenir avec le +." />}
      {groups.map(g => <section key={g.name}><SectionTitle>{g.name}</SectionTitle>
        <Card pad={0}>{g.facts.map((f, i) => <div key={f.id} style={{ padding: '0 16px', borderTop: i ? `1px solid ${T.line}` : 'none' }}>
          <button aria-expanded={open === f.id} onClick={() => setOpen(open === f.id ? null : f.id)} style={{ ...link, width: '100%', textAlign: 'left', padding: '12px 0', fontWeight: 480, fontSize: 15, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
            {f.text}<span style={{ ...small, display: 'block', fontWeight: 400, marginTop: 2 }}>{day(f.at)}{f.sure === 'ancien' ? ' · ancien, à vérifier' : ''}</span></button>
          {open === f.id && <div style={{ display: 'flex', gap: 20, paddingBottom: 8 }}><button disabled={busy} onClick={() => void fix(f)} style={link}>Corriger</button><button disabled={busy} onClick={() => void forget(f)} style={{ ...link, color: T.bad }}>Oublier</button></div>}
        </div>)}</Card></section>)}
    </>}
    {tab === 'devine' && <>
      <p style={{ ...small, margin: '0 2px 12px' }}>Des suppositions tirées de tes vrais chiffres. Si c’est faux, dis-le : il ne le redira plus.</p>
      {!v.guesses.length && <Empty title="Rien pour l’instant" text="Il lui faut quelques semaines de données." />}
      {v.guesses.map(g => <Card key={g.id} style={{ marginBottom: 10 }}><div style={{ fontSize: 15, lineHeight: 1.45 }}>{g.text}</div><div style={small}>{g.proof}</div><button disabled={busy} onClick={() => void send({ guess: g.id })} style={link}>C’est faux</button></Card>)}
      {!!v.suites.length && <><SectionTitle>Il te demandera des nouvelles</SectionTitle>{v.suites.map(s => <Card key={s.question} style={{ marginBottom: 10 }}><div style={{ fontSize: 15, lineHeight: 1.45 }}>{s.question}</div><div style={small}>{day(s.le)}</div><button disabled={busy} onClick={() => void send({ suite: s.question })} style={link}>Ne pas demander</button></Card>)}</>}
    </>}
    {tab === 'liens' && <>
      <p style={{ ...small, margin: '0 2px 12px' }}>{cut ? `${cut} connexion${cut > 1 ? 's' : ''} à remettre.` : 'Tout fonctionne.'} Aucune information privée ne part vers un client.</p>
      {v.links.map(l => <Card key={l.id} style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', marginBottom: 6 }}><strong style={{ fontSize: 16, fontWeight: 640 }}>{l.name}</strong><span style={{ ...small, color: l.state === 'coupé' ? T.bad : T.muted, whiteSpace: 'nowrap' }}>{l.state === 'ok' ? 'Connecté' : l.state === 'coupé' ? 'Coupé' : 'Pas encore vérifié'}</span></div>
        {([['Il lit', l.reads], ['Il fait', l.does], ['Il te demande', l.asks]] as const).map(([k, t]) => <div key={k} style={{ display: 'grid', gridTemplateColumns: '104px 1fr', gap: 8, padding: '3px 0' }}><span style={small}>{k}</span><span style={{ fontSize: 14, lineHeight: 1.45 }}>{t}</span></div>)}
      </Card>)}
    </>}
  </Screen>;
}
