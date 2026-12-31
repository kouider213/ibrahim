import { useEffect, useRef, useState, type ReactNode } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, Btn } from '../ui/Kit.tsx';
import { Ring } from '../ui/Pro.tsx';
import { clip, hush, speak, useMic } from './audio.ts';
import { Focus, MicBtn, NAME, Round, post, s as pl, type CardT, type Grade, type Lang } from './shared.tsx';

// Leçon plein écran : écouter + répéter les nouvelles, puis retrouver de mémoire. `free` = entraînement choisi par lui, sans toucher au calendrier de révision.
interface Said { heard: string; score: number; words: Array<{ w: string; ok: boolean }> }
type Step = { kind: 'learn' | 'recall'; c: CardT; first?: boolean };
export interface Run { due: CardT[]; fresh: CardT[]; free?: string }
const dans = (n?: number) => (n == null ? '' : n === 1 ? 'demain' : `dans ${n} j`);

export default function Lesson({ lang, run, onEnd, onTalk, say }: { lang: Lang; run: Run; onEnd: () => void; onTalk: () => void; say: (t: string) => void }) {
  const [steps, setSteps] = useState<Step[]>(() => [...run.due.map(c => ({ kind: 'recall' as const, c, first: true })), ...run.fresh.map(c => ({ kind: 'learn' as const, c })), ...run.fresh.map(c => ({ kind: 'recall' as const, c, first: true }))]);
  const [i, setI] = useState(0), [shown, setShown] = useState(false), [res, setRes] = useState<Said | null>(null), [busy, setBusy] = useState(false), [good, setGood] = useState(0), [hard, setHard] = useState<CardT[]>([]);
  const s = steps[i], firsts = run.due.length + run.fresh.length, live = useRef(0); live.current = i;
  const mic = useMic(async (audio, mime) => {
    const at = live.current; setBusy(true);
    try { const r = await post<Said>('say', { lang, target: s!.c.t, audio, mime }); if (live.current === at) { if (r.heard) { setRes(r); setShown(true); } else say('Je n\'ai rien entendu. Réessaie plus près du micro.'); } } catch (e) { say(`❌ ${errText(e)}`); }
    setBusy(false);
  }, say);
  useEffect(() => { if (s?.kind === 'learn' || s?.c.ear) void speak(lang, s.c.t); if (steps[i + 1]) void clip(lang, steps[i + 1]!.c.t); if (s) void clip(lang, s.c.t); }, [i]);
  useEffect(() => hush, []);

  if (!s) return <Focus title={run.free ?? 'Leçon du jour'} onClose={onEnd} footer={run.free ? <Btn variant="primary" onClick={onEnd} style={{ width: '100%', minHeight: 54, fontSize: 16 }}>Terminer</Btn>
    : <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}><Btn variant="primary" onClick={onTalk} style={{ width: '100%', minHeight: 54, fontSize: 16 }}>Les utiliser en conversation</Btn><Btn variant="ghost" onClick={onEnd} style={{ width: '100%' }}>Terminer</Btn></div>}>
    <div style={{ textAlign: 'center', padding: '34px 0 26px' }}>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 20 }}><Ring pct={good / Math.max(1, firsts) * 100} size={132} stroke={10}><span className="dz-num" style={{ fontSize: 30, fontWeight: 660, letterSpacing: '-0.04em' }}>{good}/{firsts}</span></Ring></div>
      <div style={{ fontSize: 26, fontWeight: 660, letterSpacing: '-0.035em' }}>{good === firsts ? 'Sans faute' : 'C\'est fait'}</div>
      <p style={{ color: T.muted, fontSize: 15.5, lineHeight: 1.5, margin: '8px auto 0', maxWidth: 320 }}>{good === firsts ? 'Tout trouvé du premier coup.' : run.free ? `${good} trouvée${pl(good)} du premier coup.` : `${good} trouvée${pl(good)} du premier coup. Les autres reviennent demain.`}</p>
    </div>
    {hard.length > 0 && <><div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>À réécouter</div>{hard.map(c => <button key={c.id} type="button" onClick={() => void speak(lang, c.t)} style={{ textAlign: 'left', width: '100%', padding: '13px 0', background: 'none', border: 'none', borderTop: '1px solid var(--dz-line)', color: T.text, fontFamily: T.font, cursor: 'pointer' }}><span lang={lang} style={{ display: 'block', fontSize: 16, fontWeight: 580 }}>{c.t}</span><span style={{ display: 'block', fontSize: 14, color: T.muted, marginTop: 2 }}>{c.fr}</span></button>)}</>}
  </Focus>;

  const next = () => { hush(); setShown(false); setRes(null); setI(x => x + 1); };
  const mark = async (g: Grade) => {
    const cur = s; if (cur.first && g !== 'again') setGood(x => x + 1);
    if (g === 'again') { setSteps(x => [...x, { kind: 'recall', c: cur.c }]); setHard(x => (x.some(c => c.id === cur.c.id) ? x : [...x, cur.c])); }
    next();
    if (cur.first && !run.free) try { await post('grade', { lang, id: cur.c.id, g }); } catch (e) { say(`❌ Pas enregistré : ${errText(e)}`); }
  };
  const open = s.kind === 'learn' || shown, blind = !!s.c.ear && !shown;
  // Le micro a tout reconnu → « Trouvé » est mis en avant. Il reste seul juge.
  const best: Grade | null = res ? (res.score >= 85 ? 'ok' : res.score < 50 ? 'again' : null) : null;
  const G = ({ g, label }: { g: Grade; label: string }) => <button type="button" onClick={() => void mark(g)} style={{ flex: 1, minHeight: 60, borderRadius: 16, cursor: 'pointer', fontFamily: T.font, border: 'none', background: best === g ? T.ink : 'rgba(var(--dz-ink-rgb),0.08)', color: best === g ? T.onInk : T.text }}>
    <span style={{ display: 'block', fontSize: 15.5, fontWeight: 620, letterSpacing: '-0.015em' }}>{label}</span>{!run.free && s.first && <span className="dz-num" style={{ display: 'block', fontSize: 12.5, opacity: 0.62, marginTop: 1 }}>{dans(s.c.dans?.[g])}</span>}</button>;
  let foot: ReactNode;
  if (s.kind === 'learn') foot = <Btn variant="primary" onClick={next} style={{ width: '100%', minHeight: 56, fontSize: 16 }}>Continuer</Btn>;
  else if (!shown) foot = <Btn variant="ghost" onClick={() => { setShown(true); void speak(lang, s.c.t); }} style={{ width: '100%', minHeight: 56, fontSize: 16 }}>Voir la réponse</Btn>;
  else foot = <div style={{ display: 'flex', gap: 8 }}><G g="again" label="Raté" /><G g="ok" label="Trouvé" /><G g="easy" label="Facile" /></div>;

  return <Focus progress={i / steps.length * 100} onClose={onEnd} right={<span className="dz-num" style={{ fontSize: 14, color: T.muted, fontWeight: 560, minWidth: 44, textAlign: 'right' }}>{i + 1}/{steps.length}</span>} footer={foot}>
    <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', animation: 'dzIn .32s cubic-bezier(.16,.84,.3,1) both' }}>
      <div style={{ fontSize: 15, color: T.muted, fontWeight: 540, padding: '10px 0 0' }}>{s.kind === 'learn' ? 'Écoute, puis répète' : s.c.ear ? 'Que veut dire cette phrase ?' : `Dis-le en ${NAME[lang]}`}</div>
      <div style={{ flex: 1, minHeight: 200, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14, padding: '16px 0' }}>
        {s.kind === 'recall' && !blind && <div style={{ fontSize: open ? 18 : 30, fontWeight: open ? 500 : 640, letterSpacing: '-0.03em', color: open ? T.muted : T.text, lineHeight: 1.25, transition: 'font-size .2s' }}>{s.c.fr}</div>}
        {blind && <div><Round icon="play" label="Réécouter" onClick={() => void speak(lang, s.c.t)} /></div>}
        {open && <div lang={lang} style={{ fontSize: 32, fontWeight: 660, letterSpacing: '-0.035em', lineHeight: 1.2, overflowWrap: 'anywhere' }}>
          {res ? res.words.map((w, k) => <span key={k} style={w.ok ? undefined : { color: T.warn, textDecoration: 'underline', textDecorationThickness: 2, textUnderlineOffset: 6 }}>{w.w} </span>) : s.c.t}</div>}
        {s.kind === 'learn' && <div style={{ fontSize: 18, color: T.muted, lineHeight: 1.35 }}>{s.c.fr}</div>}
        {res && <div role="status" style={{ fontSize: 15, lineHeight: 1.45, color: res.score >= 85 ? T.ok : T.text }}>{res.score >= 85 ? 'Bien dit, tout est compris.' : <>J'ai entendu « {res.heard} »{res.words.some(w => !w.ok) ? '. Réécoute les mots soulignés.' : ''}</>}</div>}
        {open && s.c.tip && <div style={{ fontSize: 15, lineHeight: 1.45, background: 'rgba(var(--dz-ink-rgb),0.055)', borderRadius: 14, padding: '11px 14px' }}>{s.c.tip}</div>}
        {open && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}><Round icon="play" label="Écouter" onClick={() => void speak(lang, s.c.t)} /><Round icon="timer" label="Lentement" onClick={() => void speak(lang, s.c.t, 0.7)} /></div>}
      </div>
      {!blind && <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, paddingBottom: 6 }}>
        <MicBtn on={mic.on} sec={mic.sec} busy={busy} onClick={mic.toggle} label={mic.on ? 'J\'ai fini de parler' : 'Parler'} />
        <div style={{ fontSize: 14, color: mic.on ? T.text : T.muted }}>{busy ? 'J\'écoute ce que tu as dit' : mic.on ? 'Parle, puis touche pour finir' : res ? 'Touche pour redire' : 'Touche pour parler'}</div>
      </div>}
    </div>
  </Focus>;
}
