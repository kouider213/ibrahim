import { errMsg as errText } from '../../services/errors.ts';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Empty, Sheet } from '../ui/Kit.tsx';
import { Panel, List, Item, Tabs, Meter, Ring, StatStrip } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { hush, speak, unlock } from '../langues/audio.ts';
import Lesson, { type Run } from '../langues/Lesson.tsx';
import Talk from '../langues/Talk.tsx';
import Carnet from '../langues/Carnet.tsx';
import { Memo, NAME, post, s, wrap, type CardT, type Data, type Lang, type Scene, type Unit } from '../langues/shared.tsx';

// LANGUES (25/12, Kouider : « je veux parler l'espagnol et perfectionner mon anglais » ; 26/12 : « beaucoup plus pro »).
// Environ 10 min par jour, à voix haute. Quatre vues : aujourd'hui, parler, parcours, carnet. Leçon et conversation = plein écran (components/langues/).
type Tab = 'jour' | 'parler' | 'parcours' | 'carnet';

// ── Audio voiture : un vrai fichier avec le lecteur de l'iPhone, il continue écran éteint et sort par CarPlay ──
function CarAudio({ lang, say }: { lang: Lang; say: (t: string) => void }) {
  const [url, setUrl] = useState(''), [info, setInfo] = useState(''), [busy, setBusy] = useState(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const make = async () => {
    hush(); setBusy(true);
    try {
      const r = await post<{ audio: string; seconds: number; count: number }>('audio', { lang });
      if (!alive.current) return;
      const bin = atob(r.audio), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
      setUrl(URL.createObjectURL(new Blob([b], { type: 'audio/mpeg' }))); setInfo(`${r.count} phrases, ${Math.max(1, Math.round(r.seconds / 60))} min`);
    } catch (e) { if (alive.current) say(`❌ ${errText(e)}`); }
    if (alive.current) setBusy(false);
  };
  const meta = () => { hush(); try { navigator.mediaSession.metadata = new MediaMetadata({ title: `Leçon d'${NAME[lang]}`, artist: 'Dzaryx' }); } catch { /* ancien iPhone */ } };
  return <Panel title="En voiture" right={info ? <span className="dz-num" style={{ color: T.muted, fontSize: 14 }}>{info}</span> : undefined}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <p style={{ flex: 1, color: T.muted, fontSize: 14.5, lineHeight: 1.45, margin: 0 }}>Tu entends le français, tu réponds, il donne la phrase. Lance-le avant de démarrer.</p>
      {!url && <Btn variant="ghost" disabled={busy} onClick={() => void make()} style={{ flexShrink: 0 }}>{busy ? '10 secondes' : 'Préparer'}</Btn>}
    </div>
    {url && <audio controls src={url} onPlay={meta} style={{ width: '100%', marginTop: 14 }} />}
  </Panel>;
}

/** Les 7 derniers jours : rempli = journée faite. */
function Week({ d }: { d: Data }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>{d.week.map((w, i) => { const now = i === 6, day = new Date(`${w.d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'narrow', timeZone: 'UTC' });
    return <div key={w.d} role="img" aria-label={`${new Date(`${w.d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'UTC' })} : ${w.ok ? 'fait' : w.n ? 'commencé' : 'rien'}`} style={{ textAlign: 'center' }}>
      <span style={{ width: 34, height: 34, borderRadius: 17, display: 'inline-flex', verticalAlign: 'top', alignItems: 'center', justifyContent: 'center', color: '#fff', background: w.ok ? T.accent : w.n ? tone(T.accent, 0.28) : 'rgba(var(--dz-ink-rgb),0.06)', outline: now ? `2px solid ${tone(T.accent, 0.55)}` : 'none', outlineOffset: 2 }}>{w.ok && <Icon name="check" size={16} stroke={2.6} />}</span>
      <span style={{ display: 'block', fontSize: 12.5, color: now ? T.text : T.muted, fontWeight: now ? 620 : 500, marginTop: 7 }}>{day}</span></div>; })}</div>;
}

function UnitSheet({ lang, u, onClose, onRun }: { lang: Lang; u: Unit; onClose: () => void; onRun: (title: string, cards: CardT[]) => void }) {
  return <Sheet title={u.title} subtitle={`${u.seen}/${u.total} vues, ${u.known} solide${s(u.known)}`} onClose={onClose} footer={<Btn variant="primary" onClick={() => onRun(u.title, u.cards)} style={{ flex: 1, minHeight: 52 }}>M'entraîner sur cette unité</Btn>}>
    <List>{u.cards.map(c => <Item key={c.id} title={<span lang={lang} style={wrap}>{c.t}</span>} sub={<span style={wrap}>{c.fr}</span>} right={<Memo b={c.b} />} onClick={() => void speak(lang, c.t)} />)}</List>
    <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.45 }}>Touche une phrase pour l'écouter. Quatre traits verts : elle est solide.</div>
  </Sheet>;
}

export default function LanguesScreen() {
  const [lang, setLang] = useState<Lang>(() => { try { return localStorage.getItem('dz:langue') === 'en' ? 'en' : 'es'; } catch { return 'es'; } });
  const [tab, setTab] = useState<Tab>('jour'), [d, setD] = useState<Data | null>(null), [err, setErr] = useState(''), [toast, setToast] = useState('');
  const [run, setRun] = useState<Run | null>(null), [scene, setScene] = useState<Scene | null>(null), [unit, setUnit] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const want = useRef(lang), timer = useRef(0); want.current = lang;
  const say = useCallback((t: string) => { clearTimeout(timer.current); setToast(t); timer.current = window.setTimeout(() => setToast(''), 3200); }, []);
  const load = useCallback(async (l: Lang) => { try { const r = await apiFetch<Data>(`/api/langues?lang=${l}`); if (want.current === l) { setD(r); setErr(''); } } catch (e) { if (want.current === l) setErr(errText(e)); } }, []);
  useEffect(() => { setD(null); setUnit(null); void load(lang); try { localStorage.setItem('dz:langue', lang); } catch { /* privé */ } }, [lang, load]);
  const back = () => { setRun(null); setScene(null); void load(lang); };
  const more = async () => { setBusy(true); try { const r = await post<{ title: string }>('more', { lang, topic: '' }); say(`Nouvelle unité : ${r.title}`); await load(lang); } catch (e) { say(`❌ ${errText(e)}`); } setBusy(false); };
  const train = (title: string, cards: CardT[]) => { setUnit(null); setRun({ due: cards, fresh: [], free: title }); };

  let body: ReactNode;
  if (err && !d) body = <Empty icon="⚠️" title="Impossible de charger" text={err} action={<Btn onClick={() => void load(lang)}>Réessayer</Btn>} />;
  else if (!d) body = <SkeletonCards count={3} height={110} />;
  else {
    const { due, fresh } = d.session, n = due.length + fresh.length, min = Math.max(1, Math.round((due.length * 14 + fresh.length * 40) / 60)), talked = d.today.talk >= 3, done = !n && talked;
    const cur = d.units.find(u => u.id === d.current), idee = [...d.scenes].sort((a, b) => a.fois - b.fois)[0]!;   // la situation la moins travaillée
    if (tab === 'jour') body = <>
      <Panel pad={20}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, color: T.muted, fontWeight: 540 }}>{done ? 'Journée réussie' : n ? 'Leçon du jour' : 'Leçon faite'}</div>
            <div style={{ fontSize: 25, fontWeight: 660, letterSpacing: '-0.035em', lineHeight: 1.15, marginTop: 5 }}>{done ? 'À demain' : n ? (fresh.length && cur ? cur.title : 'Révision') : idee.title}</div>
            <div className="dz-num" style={{ color: T.muted, fontSize: 14.5, lineHeight: 1.45, marginTop: 6 }}>{done ? (d.demain ? `${d.demain} phrase${s(d.demain)} à revoir demain.` : 'La suite du cours t\'attend.') : n ? [fresh.length ? `${fresh.length} nouvelle${s(fresh.length)}` : '', due.length ? `${due.length} à revoir` : '', `${min} min`].filter(Boolean).join(', ') : `Il te reste ${3 - d.today.talk} phrase${s(3 - d.today.talk)} à dire en conversation.`}</div>
          </div>
          <Ring pct={((n ? 0 : 1) + Math.min(1, d.today.talk / 3)) / 2 * 100} size={64} stroke={7} color={done ? T.ok : T.accent}><Icon name={done ? 'check' : n ? 'book' : 'chat'} size={21} color={done ? T.ok : T.text} /></Ring>
        </div>
        <Btn variant="primary" onClick={() => { if (n) setRun({ due, fresh }); else if (done) setTab('parler'); else setScene(idee); }} style={{ width: '100%', minHeight: 54, fontSize: 16.5, marginTop: 20 }}>{n ? (d.today.n ? 'Continuer' : 'Commencer') : done ? 'Parler encore' : 'Commencer à parler'}</Btn>
      </Panel>
      {n > 0 && <List><Item lead={<Icon name={talked ? 'checkCircle' : 'chat'} size={22} color={talked ? T.ok : T.muted} />} title={talked ? 'Conversation faite' : `Ensuite : ${idee.title.toLowerCase()}`} sub={talked ? `${d.today.talk} phrases dites aujourd'hui` : `${d.today.talk}/3 phrases dites`} onClick={() => setScene(idee)} chevron /></List>}
      <Panel title="Ta semaine" right={<span className="dz-num" style={{ color: T.muted, fontSize: 14 }}>{d.streak ? `${d.streak} jour${s(d.streak)} d'affilée` : 'La série commence aujourd\'hui'}</span>}><Week d={d} /></Panel>
      <StatStrip items={[{ label: 'Phrases vues', value: d.seen }, { label: 'Solides', value: d.known, color: d.known ? T.ok : undefined }, { label: 'Dites en vrai', value: d.dites }]} />
      <CarAudio key={lang} lang={lang} say={say} />
    </>;
    else if (tab === 'parler') body = <>
      <List title="Choisis une situation">{d.scenes.map(x => <Item key={x.id} title={x.title} sub={x.goals.join(', ').replace(/, (.)/g, (_m, c: string) => `, ${c.toLowerCase()}`)} value={x.fois ? <Icon name="checkCircle" size={19} color={T.ok} /> : undefined} onClick={() => setScene(x)} chevron />)}</List>
    </>;
    else if (tab === 'parcours') body = <>
      <Panel><div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12 }}><span className="dz-num" style={{ fontSize: 30, fontWeight: 660, letterSpacing: '-0.045em' }}>{d.known}</span><span style={{ fontSize: 15, color: T.muted }}>phrase{s(d.known)} solide{s(d.known)} sur {d.total}</span></div>
        <div style={{ position: 'relative' }}><Meter pct={d.seen / Math.max(1, d.total) * 100} color={tone(T.accent, 0.4)} height={8} /><div style={{ position: 'absolute', inset: 0 }}><div style={{ height: 8, borderRadius: 8, width: `${d.known / Math.max(1, d.total) * 100}%`, background: T.ok }} /></div></div>
        <p style={{ color: T.muted, fontSize: 14, margin: '12px 0 0', lineHeight: 1.45 }}>Solide : retrouvée plusieurs fois, à des jours différents. {d.seen} déjà vue{s(d.seen)}.</p></Panel>
      <div style={{ position: 'relative', paddingTop: 4 }}>{d.units.map((u, k) => { const all = u.seen >= u.total, here = u.id === d.current, last = k === d.units.length - 1;
        return <button key={u.id} type="button" onClick={() => setUnit(u.id)} style={{ width: '100%', textAlign: 'left', display: 'flex', gap: 14, padding: 0, background: 'none', border: 'none', cursor: 'pointer', color: T.text, fontFamily: T.font }}>
          <span style={{ width: 40, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <span className="dz-num" style={{ width: 40, height: 40, borderRadius: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 620, flexShrink: 0, background: all ? T.ok : here ? T.accent : 'rgba(var(--dz-ink-rgb),0.07)', color: all || here ? '#fff' : T.muted }}>{all ? <Icon name="check" size={18} stroke={2.6} /> : k + 1}</span>
            {!last && <span style={{ flex: 1, width: 2, minHeight: 18, margin: '5px 0', borderRadius: 2, background: all ? T.ok : 'rgba(var(--dz-ink-rgb),0.09)' }} />}
          </span>
          <span style={{ flex: 1, minWidth: 0, paddingBottom: last ? 14 : 22, display: 'flex', alignItems: 'center', gap: 10, alignSelf: 'flex-start', minHeight: 40 }}>
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 16.5, fontWeight: here ? 640 : 560, letterSpacing: '-0.02em', color: all || here || u.seen ? T.text : T.muted }}>{u.title}</span>
              <span className="dz-num" style={{ display: 'block', fontSize: 13.5, color: T.muted, marginTop: 2 }}>{u.seen ? `${u.seen}/${u.total} vues, ${u.known} solide${s(u.known)}` : `${u.total} phrases`}</span></span>
            <Icon name="chevronRight" size={16} color="var(--dz-faint)" stroke={2.2} /></span>
        </button>; })}</div>
      {d.canMore && <Btn variant="primary" disabled={busy} onClick={() => void more()} style={{ width: '100%', minHeight: 52 }}>{busy ? 'J\'écris la suite' : 'Écrire l\'unité suivante'}</Btn>}
    </>;
    else body = <Carnet key={lang} lang={lang} d={d} say={say} reload={() => load(lang)} onRun={train} />;
  }
  const open = d?.units.find(u => u.id === unit);
  return <Screen toast={toast} header={<>
    <PageHeader title="Langues" right={<div role="radiogroup" aria-label="Langue" style={{ display: 'flex', padding: 3, borderRadius: 14, background: 'rgba(var(--dz-ink-rgb),0.07)' }}>{(['es', 'en'] as const).map(l => <button key={l} type="button" role="radio" aria-checked={lang === l} onClick={() => { hush(); setLang(l); }} style={{ minHeight: 40, padding: '0 15px', borderRadius: 11, border: 'none', cursor: 'pointer', fontFamily: T.font, fontSize: 14, fontWeight: lang === l ? 620 : 520, letterSpacing: '-0.01em', color: lang === l ? T.onInk : T.muted, background: lang === l ? T.ink : 'transparent' }}>{NAME[l][0]!.toUpperCase() + NAME[l].slice(1)}</button>)}</div>} />
    <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'jour', label: 'Aujourd\'hui' }, { id: 'parler', label: 'Parler' }, { id: 'parcours', label: 'Parcours' }, { id: 'carnet', label: 'Carnet', count: d?.mistakes.length || undefined }]} />
  </>}><div onPointerDown={unlock} onClick={unlock} style={{ paddingTop: 8 }}>
    {body}
    {open && <UnitSheet lang={lang} u={open} onClose={() => setUnit(null)} onRun={train} />}
    {run && <Lesson lang={lang} run={run} onEnd={back} onTalk={() => { setRun(null); void load(lang); setScene([...(d?.scenes ?? [])].sort((a, b) => a.fois - b.fois)[0] ?? null); }} say={say} />}
    {scene && <Talk key={scene.id} lang={lang} scene={scene} onExit={back} say={say} />}
  </div></Screen>;
}
