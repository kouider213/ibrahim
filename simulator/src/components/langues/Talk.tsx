import { useEffect, useRef, useState } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, tone, Btn, inputStyle } from '../ui/Kit.tsx';
import { List, Item, Panel, Ring } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { hush, playB64, speak, useMic } from './audio.ts';
import { Focus, MicBtn, PlayIcon, post, wrap, type Lang, type Scene } from './shared.tsx';

// Conversation plein écran : il parle, Dzaryx joue l'autre personne, corrige, et coche les objectifs au fur et à mesure.
interface Bilan { bien: string; travail: string; phrases: Array<{ t: string; fr: string }> }
interface Bubble { me: boolean; text: string; fr?: string; fix?: { text: string; fr: string; why: string } | null }

export default function Talk({ lang, scene, onExit, say }: { lang: Lang; scene: Scene; onExit: () => void; say: (t: string) => void }) {
  const [log, setLog] = useState<Bubble[]>([]), [busy, setBusy] = useState(false), [text, setText] = useState(''), [write, setWrite] = useState(false), [fr, setFr] = useState<number | null>(null), [bilan, setBilan] = useState<Bilan | null>(null);
  const [done, setDone] = useState<number[]>([]), [ideas, setIdeas] = useState<Array<{ t: string; fr: string }> | null>(null), [seek, setSeek] = useState(false);
  const end = useRef<HTMLDivElement>(null), alive = useRef(true), started = useRef(false);
  const history = () => log.map(({ me, text: t, fix }) => ({ me, text: t, fix }));
  const send = async (b: { audio?: string; mime?: string; text?: string }) => {
    setBusy(true); setIdeas(null);
    try {
      const r = await post<{ said: string; reply: string; replyFr: string; audio: string | null; fix: Bubble['fix']; buts?: number[] }>('talk', { lang, scene: scene.id, history: log.map(({ me, text: t }) => ({ me, text: t })), ...b });
      if (!alive.current) return;
      if (!r.reply) say('Je n\'ai rien entendu. Réessaie plus près du micro.');
      else {
        setText(''); setLog(l => [...l, ...(r.said ? [{ me: true, text: r.said, fix: r.fix }] : []), { me: false, text: r.reply, fr: r.replyFr }]);
        if (r.buts?.length) setDone(x => [...new Set([...x, ...r.buts!])]);
        if (r.audio) { hush(); void playB64(r.audio); } else void speak(lang, r.reply);
      }
    } catch (e) { if (alive.current) say(`❌ ${errText(e)}`); }
    if (alive.current) setBusy(false);
  };
  const help = async () => {
    if (ideas) { setIdeas(null); return; }
    setSeek(true);
    try { const r = await post<{ idees: Array<{ t: string; fr: string }> }>('idees', { lang, scene: scene.id, history: history() }); if (alive.current) setIdeas(r.idees); } catch (e) { if (alive.current) say(`❌ ${errText(e)}`); }
    if (alive.current) setSeek(false);
  };
  const mine = log.filter(b => b.me), fixed = mine.filter(b => b.fix).length;
  const finish = async () => {
    if (mine.length < 2) { onExit(); return; }
    hush(); setBusy(true);
    try { const r = await post<Bilan>('debrief', { lang, scene: scene.id, history: history() }); if (alive.current) setBilan(r); } catch (e) { if (alive.current) say(`❌ ${errText(e)}`); }
    if (alive.current) setBusy(false);
  };
  const mic = useMic((audio, mime) => void send({ audio, mime }), say);
  useEffect(() => { alive.current = true; if (!started.current) { started.current = true; void send({}); } return () => { alive.current = false; hush(); }; }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [log, busy, ideas]);

  if (bilan) return <Focus title="Bilan" sub={scene.title} onClose={onExit} footer={<Btn variant="primary" onClick={onExit} style={{ width: '100%', minHeight: 54, fontSize: 16 }}>Terminer</Btn>}><div>
    <div style={{ display: 'flex', gap: 18, alignItems: 'center', padding: '10px 0 22px' }}><Ring pct={(mine.length - fixed) / mine.length * 100} size={92} stroke={8}><span className="dz-num" style={{ fontSize: 21, fontWeight: 660 }}>{mine.length - fixed}/{mine.length}</span></Ring>
      <div style={{ minWidth: 0 }}><div style={{ fontSize: 20, fontWeight: 650, letterSpacing: '-0.03em' }}>Phrases sans faute</div><div style={{ color: T.muted, fontSize: 15, lineHeight: 1.45, marginTop: 3 }}>{fixed ? 'Les phrases corrigées reviennent dans tes prochaines leçons.' : 'Aucune phrase à corriger.'}</div></div></div>
    <List title="Objectifs">{scene.goals.map((g, k) => <Item key={g} lead={<Icon name={done.includes(k) ? 'checkCircle' : 'minus'} size={20} color={done.includes(k) ? T.ok : 'var(--dz-faint)'} />} title={<span style={wrap}>{g}</span>} />)}</List>
    <Panel title="Ce qui va"><div style={{ fontSize: 15.5, lineHeight: 1.5 }}>{bilan.bien}</div></Panel>
    <Panel title="À travailler"><div style={{ fontSize: 15.5, lineHeight: 1.5 }}>{bilan.travail}</div></Panel>
    {!!bilan.phrases.length && <List title="À réutiliser la prochaine fois">{bilan.phrases.map(x => <Item key={x.t} title={<span lang={lang} style={wrap}>{x.t}</span>} sub={x.fr} right={<PlayIcon />} onClick={() => void speak(lang, x.t)} />)}</List>}
  </div></Focus>;

  const link = (label: string, f: () => void) => <button key={label} type="button" onClick={f} style={{ border: 'none', background: 'none', color: T.muted, fontFamily: T.font, fontSize: 14, fontWeight: 560, minHeight: 40, padding: '0 9px', cursor: 'pointer' }}>{label}</button>;
  return <Focus title={scene.title} sub={`${done.length}/${scene.goals.length} objectifs`} onClose={onExit}
    right={mine.length >= 2 ? <Btn variant="ghost" disabled={busy || mic.on} onClick={() => void finish()} style={{ minHeight: 42 }}>Bilan</Btn> : undefined}
    footer={<>
      {ideas && <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>{ideas.map(x => <button key={x.t} type="button" onClick={() => void speak(lang, x.t)} style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderRadius: 16, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: T.text, fontFamily: T.font, cursor: 'pointer' }}><span style={{ flex: 1, minWidth: 0 }}><span lang={lang} style={{ display: 'block', fontSize: 16, fontWeight: 580 }}>{x.t}</span><span style={{ display: 'block', fontSize: 14, color: T.muted, marginTop: 1 }}>{x.fr}</span></span><PlayIcon /></button>)}</div>}
      {write ? <form onSubmit={e => { e.preventDefault(); if (text.trim() && !busy) void send({ text: text.trim() }); }} style={{ display: 'flex', gap: 8 }}>
        <button type="button" aria-label="Revenir au micro" onClick={() => setWrite(false)} style={{ width: 50, height: 50, borderRadius: 25, border: 'none', background: T.accent, color: '#fff', flexShrink: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="mic" size={20} /></button>
        <input autoFocus aria-label="Écrire au lieu de parler" value={text} onChange={e => setText(e.target.value)} placeholder="Écris ta phrase" style={{ ...inputStyle, flex: 1 }} /><button type="submit" aria-label="Envoyer" disabled={busy || !text.trim()} style={{ width: 50, height: 50, borderRadius: 14, border: 'none', background: T.ink, color: T.onInk, flexShrink: 0, cursor: 'pointer', opacity: busy || !text.trim() ? 0.4 : 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="arrowRight" size={20} /></button></form>
        : <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center' }}>
          <div style={{ justifySelf: 'start' }}>{!mic.on && log.length > 0 && link(seek ? 'Je cherche' : ideas ? 'Cacher' : 'Que dire ?', () => { if (!seek && !busy) void help(); })}</div>
          <MicBtn on={mic.on} sec={mic.sec} busy={busy} onClick={mic.toggle} label={mic.on ? 'Envoyer ma phrase' : 'Parler'} size={72} />
          <div style={{ justifySelf: 'end' }}>{!mic.on && link('Écrire', () => setWrite(true))}</div>
        </div>}
      {!write && <div style={{ textAlign: 'center', fontSize: 13.5, color: T.muted, marginTop: 10 }}>{mic.on ? 'Touche pour envoyer' : busy ? 'Un instant' : 'Un mot te manque ? Dis-le en français'}</div>}
    </>}>
    <div style={{ display: 'flex', gap: 6, marginBottom: 18, flexWrap: 'wrap' }}>{scene.goals.map((g, k) => { const ok = done.includes(k); return <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 11px', borderRadius: 10, fontSize: 13, fontWeight: 540, background: ok ? tone(T.ok, 0.15) : 'rgba(var(--dz-ink-rgb),0.06)', color: ok ? T.ok : T.muted }}>{ok && <Icon name="check" size={13} stroke={2.6} />}{g}</span>; })}</div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-live="polite">
      {log.map((b, k) => <div key={k} style={{ alignSelf: b.me ? 'flex-end' : 'flex-start', maxWidth: '88%', animation: 'dzIn .3s ease both' }}>
        <div lang={lang} style={{ padding: '12px 16px', borderRadius: 20, borderBottomRightRadius: b.me ? 6 : 20, borderBottomLeftRadius: b.me ? 20 : 6, fontSize: 17, lineHeight: 1.4, letterSpacing: '-0.01em', overflowWrap: 'anywhere', background: b.me ? T.accent : 'rgba(var(--dz-ink-rgb),0.09)', color: b.me ? '#fff' : T.text }}>{b.text}</div>
        {fr === k && b.fr && <div style={{ fontSize: 15, lineHeight: 1.4, color: T.muted, padding: '7px 9px 0' }}>{b.fr}</div>}
        {!b.me && <div style={{ display: 'flex', marginLeft: 0 }}>{link('Écouter', () => void speak(lang, b.text))}{link('Lentement', () => void speak(lang, b.text, 0.7))}{b.fr && link(fr === k ? 'Cacher' : 'Traduire', () => setFr(x => (x === k ? null : k)))}</div>}
        {b.fix && <button type="button" aria-label={`Écouter la phrase corrigée : ${b.fix.text}`} onClick={() => void speak(lang, b.fix!.text)} style={{ width: '100%', textAlign: 'left', marginTop: 8, padding: '12px 14px', borderRadius: 16, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: T.text, fontFamily: T.font, cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center' }}>
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: T.warn, marginBottom: 3 }}>Plus juste</span><span lang={lang} style={{ display: 'block', fontSize: 16, fontWeight: 580, lineHeight: 1.35 }}>{b.fix.text}</span>{b.fix.why && <span style={{ display: 'block', fontSize: 14, color: T.muted, lineHeight: 1.4, marginTop: 4 }}>{b.fix.why}</span>}</span><PlayIcon /></button>}
      </div>)}
      {busy && <div role="status" aria-label="Réponse en cours" style={{ alignSelf: 'flex-start', display: 'flex', gap: 5, padding: '14px 16px', borderRadius: 20, background: 'rgba(var(--dz-ink-rgb),0.09)' }}>{[0, 1, 2].map(x => <span key={x} style={{ width: 7, height: 7, borderRadius: 4, background: T.muted, animation: `dzBlink 1.1s ${x * 0.16}s infinite` }} />)}</div>}
    </div>
    <div ref={end} style={{ height: 1 }} />
  </Focus>;
}
