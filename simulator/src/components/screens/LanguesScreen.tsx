import { errMsg as errText } from '../../services/errors.ts';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Card, Empty, inputStyle } from '../ui/Kit.tsx';
import { Panel, List, Item, Tabs, Meter, Bars } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// LANGUES (25/12, Kouider : « je veux parler l'espagnol et perfectionner mon anglais ») : ~10 min par jour, à voix haute.
// Leçon = écouter + répéter les nouvelles, puis retrouver de mémoire. Parler = conversation corrigée. Le micro s'éteint après chaque phrase
// (sinon l'iPhone joue le son tout bas) et rien n'est gardé.

type Lang = 'es' | 'en';
type Tab = 'lecon' | 'parler' | 'parcours' | 'fautes';
interface CardT { id: string; t: string; fr: string; tip?: string }
interface Data {
  streak: number; today: { n: number; fresh: number; talk: number }; week: Array<{ d: string; n: number }>; session: { due: CardT[]; fresh: CardT[] };
  units: Array<{ id: string; title: string; total: number; seen: number; known: number; cards: CardT[] }>; seen: number; known: number; total: number; canMore: boolean;
  mistakes: Array<{ at: number; said: string; fix: string; fr: string; why: string }>; scenes: Array<{ id: string; title: string; hint: string }>;
}
interface Said { heard: string; score: number; words: Array<{ w: string; ok: boolean }> }
interface Bubble { me: boolean; text: string; fr?: string; fix?: { text: string; fr: string; why: string } | null }
const NAME: Record<Lang, string> = { es: 'espagnol', en: 'anglais' };
const post = <R,>(path: string, body: unknown) => apiFetch<R>(`/api/langues/${path}`, { method: 'POST', body: JSON.stringify(body) });

// ── Son : un seul lecteur, débloqué au premier toucher (iPhone refuse un son lancé après une attente réseau) ──
const player = typeof Audio !== 'undefined' ? new Audio() : null;
let unlocked = false;
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const unlock = () => { if (unlocked || !player) return; unlocked = true; player.src = SILENCE; player.play().catch(() => { unlocked = false; }); };
const clips = new Map<string, Promise<string | null>>();
let turn = 0;
const clip = (lang: Lang, text: string) => {
  const k = `${lang}:${text}`;
  if (!clips.has(k)) clips.set(k, post<{ audio: string | null }>('voice', { lang, text }).then(r => { if (!r.audio) clips.delete(k); return r.audio; }).catch(() => { clips.delete(k); return null; }));
  return clips.get(k)!;
};
async function playB64(b64: string, rate = 1) { if (!player) return; player.src = `data:audio/mpeg;base64,${b64}`; player.defaultPlaybackRate = rate; player.playbackRate = rate; await player.play().catch(() => {}); }
const hush = () => { turn++; player?.pause(); try { speechSynthesis.cancel(); } catch { /* absent */ } };
async function speak(lang: Lang, text: string, rate = 1) {
  hush(); const me = turn, a = await clip(lang, text);
  if (me !== turn) return;
  if (a) return playB64(a, rate);
  try { const u = new SpeechSynthesisUtterance(text); u.lang = lang === 'es' ? 'es-ES' : 'en-GB'; u.rate = rate; speechSynthesis.speak(u); } catch { /* pas de voix */ }
}

// ── Micro : un toucher pour parler, un toucher pour finir ──
function useMic(onDone: (b64: string, mime: string) => void, onError: (t: string) => void) {
  const [on, setOn] = useState(false);
  const r = useRef<{ rec?: MediaRecorder; stream?: MediaStream; timer?: number; drop?: boolean; opening?: boolean }>({});
  const cb = useRef(onDone); cb.current = onDone;
  const free = () => { clearTimeout(r.current.timer); r.current.stream?.getTracks().forEach(t => t.stop()); r.current = {}; };
  const stop = (drop = false) => { r.current.drop = drop; if (r.current.rec?.state === 'recording') r.current.rec.stop(); };
  const start = async () => {
    if (r.current.opening) return;
    hush();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onError('Micro indisponible ici. Tu peux écrire à la place.'); return; }
    const cur: typeof r.current = { opening: true }; r.current = cur;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (cur.drop) { stream.getTracks().forEach(t => t.stop()); r.current = {}; return; }   // page quittée pendant la demande d'accès
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => MediaRecorder.isTypeSupported(m)) ?? '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), parts: Blob[] = [];
      Object.assign(cur, { stream, rec, opening: false });
      rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => {
        const drop = cur.drop, type = (rec.mimeType || mime || 'audio/mp4').split(';')[0]!; free(); setOn(false);
        const blob = new Blob(parts, { type }); if (drop) return;
        if (blob.size < 1200) { onError('Je n\'ai rien entendu. Parle après avoir touché le micro.'); return; }
        const fr = new FileReader(); fr.onload = () => cb.current(String(fr.result).replace(/^data:[^,]+,/, ''), type); fr.readAsDataURL(blob);
      };
      rec.start(); setOn(true); cur.timer = window.setTimeout(() => stop(), 40_000);
    } catch { free(); setOn(false); onError('Je n\'ai pas accès au micro. Autorise-le dans les réglages de l\'iPhone, ou écris.'); }
  };
  useEffect(() => () => stop(true), []);   // eslint-disable-line react-hooks/exhaustive-deps
  return { on, toggle: () => { if (on) stop(); else void start(); } };
}
function MicBtn({ on, busy, onClick, size = 72, label }: { on: boolean; busy?: boolean; onClick: () => void; size?: number; label: string }) {
  return <button type="button" aria-label={label} disabled={busy} onClick={onClick}
    style={{ width: size, height: size, borderRadius: '50%', border: 'none', cursor: 'pointer', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', background: on ? T.bad : T.accent, opacity: busy ? 0.55 : 1, animation: on ? 'dzBlink 1.2s infinite' : undefined }}>
    <Icon name={busy ? 'hourglass' : on ? 'pause' : 'mic'} size={size * 0.38} /></button>;
}
const center: CSSProperties = { textAlign: 'center' };
const Round = ({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) => <Btn onClick={onClick} style={{ minHeight: 44 }}><span style={{ display: 'inline-flex', gap: 7, alignItems: 'center' }}><Icon name={icon} size={17} />{label}</span></Btn>;

// ── Leçon ──
type Step = { kind: 'learn' | 'recall'; c: CardT; first?: boolean };
function Lesson({ lang, d, onEnd, say }: { lang: Lang; d: Data; onEnd: () => void; say: (t: string) => void }) {
  const [steps, setSteps] = useState<Step[]>(() => [...d.session.due.map(c => ({ kind: 'recall' as const, c, first: true })), ...d.session.fresh.map(c => ({ kind: 'learn' as const, c })), ...d.session.fresh.map(c => ({ kind: 'recall' as const, c, first: true }))]);
  const [i, setI] = useState(0), [shown, setShown] = useState(false), [res, setRes] = useState<Said | null>(null), [busy, setBusy] = useState(false);
  const s = steps[i], live = useRef(''); live.current = `${i}`;
  const mic = useMic(async (audio, mime) => {
    const at = live.current; setBusy(true);
    try { const r = await post<Said>('say', { lang, target: s!.c.t, audio, mime }); if (live.current === at) { if (r.heard) { setRes(r); setShown(true); } else say('Je n\'ai rien entendu. Réessaie plus près du micro.'); } } catch (e) { say(`❌ ${errText(e)}`); }
    setBusy(false);
  }, say);
  useEffect(() => { if (s?.kind === 'learn') void speak(lang, s.c.t); if (steps[i + 1]) void clip(lang, steps[i + 1]!.c.t); if (s) void clip(lang, s.c.t); }, [i]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => hush, []);
  if (!s) return <Card><div style={{ ...center, padding: '18px 0' }}>
    <div style={{ fontSize: 24, fontWeight: 700, color: T.text }}>Leçon finie</div>
    <p style={{ color: T.muted, fontSize: 15, lineHeight: 1.5, margin: '8px 0 18px' }}>Garde le rythme : une petite conversation maintenant, et ces phrases seront à toi.</p>
    <Btn variant="primary" onClick={onEnd}>Terminer</Btn></div></Card>;
  const next = () => { hush(); setShown(false); setRes(null); setI(x => x + 1); };
  const mark = async (g: 'again' | 'ok' | 'easy') => {
    const cur = s; if (g === 'again') setSteps(x => [...x, { kind: 'recall', c: cur.c }]);
    next();
    if (cur.first) try { await post('grade', { lang, id: cur.c.id, g }); } catch (e) { say(`❌ Pas enregistré : ${errText(e)}`); }
  };
  const open = s.kind === 'learn' || shown;
  return <>
    <Meter pct={i / steps.length * 100} />
    <Card style={{ marginTop: 12 }}>
      <div style={{ ...center, minHeight: 330, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: '10px 0' }}>
        <div style={{ fontSize: 13, color: T.muted, fontWeight: 600 }}>{s.kind === 'learn' ? 'Nouvelle phrase : écoute, puis répète' : `Dis-le en ${NAME[lang]}, de mémoire`}</div>
        {s.kind === 'recall' && <div style={{ fontSize: 21, fontWeight: 650, color: T.text, lineHeight: 1.3 }}>{s.c.fr}</div>}
        {open && <div lang={lang} style={{ fontSize: 27, fontWeight: 700, color: T.text, lineHeight: 1.25, overflowWrap: 'anywhere' }}>
          {res ? res.words.map((w, k) => <span key={k} style={{ color: w.ok ? T.ok : T.bad, textDecoration: w.ok ? undefined : 'underline', textUnderlineOffset: 5 }}>{w.w} </span>) : s.c.t}</div>}
        {s.kind === 'learn' && <div style={{ fontSize: 17, color: T.muted }}>{s.c.fr}</div>}
        {open && s.c.tip && <div style={{ fontSize: 14, lineHeight: 1.45, color: T.text, background: tone(T.warn, 0.13), borderRadius: 14, padding: '9px 13px' }}>{s.c.tip}</div>}
        {res && <div style={{ fontSize: 14, color: T.muted }}>{res.score >= 90 ? 'Très bien dit.' : `J'ai entendu « ${res.heard} »`}</div>}
        {open && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}><Round icon="play" label="Écouter" onClick={() => void speak(lang, s.c.t)} /><Round icon="timer" label="Lentement" onClick={() => void speak(lang, s.c.t, 0.7)} /></div>}
        <MicBtn on={mic.on} busy={busy} onClick={mic.toggle} label={mic.on ? 'J\'ai fini de parler' : 'Parler'} />
        <div style={{ fontSize: 13, color: T.muted }}>{busy ? 'J\'écoute ce que tu as dit…' : mic.on ? 'Parle, puis touche pour finir' : 'Touche pour parler'}</div>
      </div>
    </Card>
    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
      {s.kind === 'learn' ? <Btn variant="primary" onClick={next} style={{ flex: 1, minHeight: 50 }}>Suivant</Btn>
        : !shown ? <Btn onClick={() => { setShown(true); void speak(lang, s.c.t); }} style={{ flex: 1, minHeight: 50 }}>Voir la réponse</Btn>
        : <><Btn color={T.bad} onClick={() => void mark('again')} style={{ flex: 1, minHeight: 50 }}>Raté</Btn><Btn color={T.accent} onClick={() => void mark('ok')} style={{ flex: 1, minHeight: 50 }}>Trouvé</Btn><Btn color={T.ok} onClick={() => void mark('easy')} style={{ flex: 1, minHeight: 50 }}>Facile</Btn></>}
    </div>
    <div style={{ ...center, marginTop: 10 }}><button type="button" onClick={onEnd} style={{ border: 'none', background: 'none', color: T.muted, fontSize: 14, minHeight: 44, cursor: 'pointer' }}>Arrêter ici, c'est enregistré</button></div>
  </>;
}

// ── Conversation ──
function Talk({ lang, scene, onExit, say }: { lang: Lang; scene: Data['scenes'][number]; onExit: () => void; say: (t: string) => void }) {
  const [log, setLog] = useState<Bubble[]>([]), [busy, setBusy] = useState(false), [text, setText] = useState(''), [fr, setFr] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null), alive = useRef(true), started = useRef(false);
  const send = async (b: { audio?: string; mime?: string; text?: string }) => {
    setBusy(true);
    try {
      const r = await post<{ said: string; reply: string; replyFr: string; audio: string | null; fix: Bubble['fix'] }>('talk', { lang, scene: scene.id, history: log.map(({ me, text: t }) => ({ me, text: t })), ...b });
      if (!alive.current) return;
      if (!r.reply) say('Je n\'ai rien entendu. Réessaie plus près du micro.');
      else {
        setText(''); setLog(l => [...l, ...(r.said ? [{ me: true, text: r.said, fix: r.fix }] : []), { me: false, text: r.reply, fr: r.replyFr }]);
        if (r.audio) { hush(); void playB64(r.audio); } else void speak(lang, r.reply);
      }
    } catch (e) { if (alive.current) say(`❌ ${errText(e)}`); }
    if (alive.current) setBusy(false);
  };
  const mic = useMic((audio, mime) => void send({ audio, mime }), say);
  useEffect(() => { alive.current = true; if (!started.current) { started.current = true; void send({}); } return () => { alive.current = false; hush(); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [log, busy]);
  return <>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}><Btn onClick={onExit} style={{ minHeight: 44 }}>Retour</Btn><div style={{ fontWeight: 650, color: T.text }}>{scene.title}</div></div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 220 }} aria-live="polite">
      {log.map((b, k) => <div key={k} style={{ alignSelf: b.me ? 'flex-end' : 'flex-start', maxWidth: '86%' }}>
        <div lang={lang} style={{ padding: '11px 14px', borderRadius: 18, fontSize: 16.5, lineHeight: 1.4, overflowWrap: 'anywhere', background: b.me ? T.accent : T.surface2, color: b.me ? '#fff' : T.text }}>{b.text}</div>
        {!b.me && <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
          {([['Écouter', () => void speak(lang, b.text)], ['Lentement', () => void speak(lang, b.text, 0.7)], [fr === k ? 'Cacher' : 'Traduire', () => setFr(x => x === k ? null : k)]] as Array<[string, () => void]>).map(([l, f]) =>
            <button key={l} type="button" onClick={f} style={{ border: 'none', background: 'none', color: T.muted, fontSize: 13.5, fontWeight: 600, minHeight: 40, padding: '0 8px', cursor: 'pointer' }}>{l}</button>)}</div>}
        {fr === k && b.fr && <div style={{ fontSize: 14.5, color: T.muted, padding: '0 8px 4px' }}>{b.fr}</div>}
        {b.fix && <div style={{ marginTop: 6, padding: '10px 13px', borderRadius: 14, background: tone(T.warn, 0.14), fontSize: 14.5, lineHeight: 1.45, color: T.text }}>
          <button type="button" aria-label="Écouter la phrase corrigée" onClick={() => void speak(lang, b.fix!.text)} style={{ all: 'unset', cursor: 'pointer', fontWeight: 700, display: 'flex', gap: 8, alignItems: 'center' }}><span>{b.fix.text}</span><Icon name="play" size={14} style={{ flexShrink: 0 }} /></button>
          {b.fix.why && <div style={{ color: T.muted, marginTop: 3 }}>{b.fix.why}</div>}</div>}
      </div>)}
      {busy && <div style={{ color: T.muted, fontSize: 14 }}>…</div>}
    </div>
    <div style={{ ...center, padding: '16px 0 8px' }}><MicBtn on={mic.on} busy={busy} onClick={mic.toggle} label={mic.on ? 'Envoyer ma phrase' : 'Parler'} />
      <div style={{ fontSize: 13, color: T.muted, marginTop: 8 }}>{mic.on ? 'Touche pour envoyer' : 'Bloqué ? Dis-le en français, il te donne le mot'}</div></div>
    <form onSubmit={e => { e.preventDefault(); if (text.trim() && !busy) void send({ text: text.trim() }); }} style={{ display: 'flex', gap: 8 }}>
      <input aria-label="Écrire au lieu de parler" value={text} onChange={e => setText(e.target.value)} placeholder="Ou écris ici" style={{ ...inputStyle, flex: 1 }} /><Btn disabled={busy || !text.trim()} onClick={() => { if (text.trim() && !busy) void send({ text: text.trim() }); }}>Envoyer</Btn></form>
    <div ref={end} />
  </>;
}

export default function LanguesScreen() {
  const [lang, setLang] = useState<Lang>(() => { try { return localStorage.getItem('dz:langue') === 'en' ? 'en' : 'es'; } catch { return 'es'; } });
  const [tab, setTab] = useState<Tab>('lecon'), [d, setD] = useState<Data | null>(null), [err, setErr] = useState(''), [toast, setToast] = useState('');
  const [run, setRun] = useState(false), [scene, setScene] = useState<Data['scenes'][number] | null>(null), [unit, setUnit] = useState(''), [busy, setBusy] = useState(false);
  const want = useRef(lang); want.current = lang;
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3200); };
  const load = useCallback(async (l: Lang) => { try { const r = await apiFetch<Data>(`/api/langues?lang=${l}`); if (want.current === l) { setD(r); setErr(''); } } catch (e) { if (want.current === l) setErr(errText(e)); } }, []);
  useEffect(() => { setD(null); void load(lang); try { localStorage.setItem('dz:langue', lang); } catch { /* privé */ } }, [lang, load]);
  const back = () => { setRun(false); setScene(null); void load(lang); };
  const more = async () => { setBusy(true); try { const r = await post<{ title: string }>('more', { lang, topic: '' }); say(`Nouvelle unité : ${r.title}`); await load(lang); } catch (e) { say(`❌ ${errText(e)}`); } setBusy(false); };

  let body: ReactNode;
  if (err && !d) body = <Empty icon="⚠️" title="Impossible de charger" text={err} action={<Btn onClick={() => void load(lang)}>Réessayer</Btn>} />;
  else if (!d) body = <SkeletonCards count={3} height={110} />;
  else if (run) body = <Lesson key={lang} lang={lang} d={d} onEnd={back} say={say} />;
  else if (scene) body = <Talk key={scene.id} lang={lang} scene={scene} onExit={back} say={say} />;
  else {
    const { due, fresh } = d.session, n = due.length + fresh.length, min = Math.max(1, Math.round((due.length * 14 + fresh.length * 40) / 60));
    body = <>
      <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'lecon', label: 'Leçon' }, { id: 'parler', label: 'Parler' }, { id: 'parcours', label: 'Parcours' }, { id: 'fautes', label: 'Mes fautes', count: d.mistakes.length || undefined }]} />
      <div style={{ height: 14 }} />
      {tab === 'lecon' && <>
        <Card><div style={{ ...center, padding: '14px 0' }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: T.text }}>{n ? 'Leçon du jour' : 'C\'est fait pour aujourd\'hui'}</div>
          <p style={{ color: T.muted, fontSize: 15.5, lineHeight: 1.5, margin: '8px 0 18px' }}>{n ? [fresh.length ? `${fresh.length} nouvelle${fresh.length > 1 ? 's' : ''} phrase${fresh.length > 1 ? 's' : ''}` : '', due.length ? `${due.length} à revoir` : '', `environ ${min} min`].filter(Boolean).join(' · ') : 'Tes prochaines révisions arrivent demain. Une conversation, si tu as 5 minutes ?'}</p>
          <Btn variant="primary" onClick={() => (n ? setRun(true) : setTab('parler'))} style={{ minHeight: 52, padding: '0 30px', fontSize: 16.5 }}>{n ? 'Commencer' : 'Parler 5 minutes'}</Btn></div></Card>
        <Panel title="Ta semaine" right={<span style={{ color: T.muted, fontSize: 14 }}>{d.streak ? `${d.streak} jour${d.streak > 1 ? 's' : ''} d'affilée` : 'La série commence aujourd\'hui'}</span>} style={{ marginTop: 14 }}>
          <Bars height={90} cols={d.week.map((w, i) => ({ key: w.d, hi: i === 6, label: new Date(`${w.d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'narrow', timeZone: 'UTC' }), value: w.n }))} /></Panel>
      </>}
      {tab === 'parler' && <List title="Choisis une situation">{d.scenes.map(x => <Item key={x.id} icon="chat" color={T.accent} title={x.title} sub={x.hint} onClick={() => setScene(x)} />)}</List>}
      {tab === 'parcours' && <>
        <Panel title={`${d.known} phrases solides sur ${d.total}`}><Meter pct={d.known / Math.max(1, d.total) * 100} color={T.ok} /><p style={{ color: T.muted, fontSize: 14, margin: '10px 0 0', lineHeight: 1.45 }}>Solide = retrouvée de mémoire plusieurs fois, sur au moins une semaine. Déjà vues : {d.seen}.</p></Panel>
        <div style={{ height: 14 }} />
        {d.units.map((u, k) => <div key={u.id} style={{ marginBottom: 10 }}><List>
          <Item title={`${k + 1}. ${u.title}`} sub={u.seen ? `${u.seen}/${u.total} vues · ${u.known} solides` : 'Pas encore commencée'} onClick={() => setUnit(x => x === u.id ? '' : u.id)} right={<Icon name={unit === u.id ? 'chevronDown' : 'chevronRight'} size={17} color={T.muted} />} />
          {unit === u.id && u.cards.map(c => <Item key={c.id} title={<span lang={lang} style={{ whiteSpace: 'normal' }}>{c.t}</span>} sub={<span style={{ whiteSpace: 'normal' }}>{c.fr}</span>} right={<Icon name="play" size={16} color={T.muted} />} onClick={() => void speak(lang, c.t)} />)}
        </List></div>)}
        {d.canMore && <Btn variant="primary" disabled={busy} onClick={() => void more()} style={{ width: '100%', minHeight: 50 }}>{busy ? 'J\'écris la suite…' : 'Écrire l\'unité suivante'}</Btn>}
      </>}
      {tab === 'fautes' && (d.mistakes.length ? <List title="Touche pour écouter la bonne phrase">{d.mistakes.map(m => <Item key={m.at} title={<span lang={lang} style={{ whiteSpace: 'normal' }}>{m.fix}</span>} right={<Icon name="play" size={16} color={T.muted} />}
        sub={<span style={{ whiteSpace: 'normal' }}>Tu as dit « {m.said} »{m.why ? `. ${m.why}` : ''}</span>} onClick={() => void speak(lang, m.fix)} />)}</List> : <Empty icon="✨" title="Aucune faute notée" text="Lance une conversation : tes phrases corrigées arrivent ici." />)}
    </>;
  }
  return <Screen toast={toast} header={<>
    <PageHeader eyebrow="Dzaryx" title="Langues" compact subtitle={run || scene ? undefined : 'Dix minutes par jour, à voix haute'} />
    {!run && !scene && <Tabs<Lang> value={lang} onChange={l => { hush(); setLang(l); }} items={[{ id: 'es', label: 'Espagnol' }, { id: 'en', label: 'Anglais' }]} />}
  </>}><div onPointerDown={unlock} onClick={unlock}>{body}</div></Screen>;
}
