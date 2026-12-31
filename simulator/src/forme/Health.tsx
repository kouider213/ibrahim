// 🩺 SANTÉ (16/12/2026, Kouider : « rends FORME plus pro, la connexion entre Dzaryx et la santé aussi ») — 1er onglet de son app.
// Tout vient de GET /api/forme/health (backend health-hub.ts) : le MÊME état que Dzaryx lit sur Telegram et au téléphone.
// Ordre voulu : comment je vais → pourquoi → quoi faire → mes mesures → mon sommeil → je demande à Dzaryx. Aucun calcul ici.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { forme, get, errText, vibrate } from './api.ts';
import { F, card, btn, ghostBtn, input, Sheet, Spinner } from './ui.tsx';
import { Icon } from '../components/ui/Icon.tsx';
import { IllCard } from './Ill.tsx';
import { WatchGuide } from './Watch.tsx';

type Tone = 'good' | 'ok' | 'warn' | 'none';
interface Vital { id: 'sleep' | 'hrv' | 'rhr' | 'steps' | 'active'; label: string; unit: string; value: number | null; date: string | null; today: boolean; usual: number | null; lo: number | null; hi: number | null; tone: Tone; note: string; series: Array<{ date: string; v: number | null }> }
// Mesure absente de la réponse : tuile « — », jamais d'écran cassé
const BLANK: Omit<Vital, 'id'> = { label: '', unit: '', value: null, date: null, today: false, usual: null, lo: null, hi: null, tone: 'none', note: 'Pas encore de mesure', series: [] };
interface Action { id: string; icon: string; title: string; why: string; cta: string; go: 'sleep' | 'weight' | 'sport' | 'food' | 'none' }
interface HealthData {
  ok: boolean; date: string; hhmm: string; score: number | null; partial: boolean; energy: number | null; from: string | null;
  decision: { title: string; text: string; tone: Tone }; parts: Array<{ id: string; label: string; pts: number; max: number; value: string; usual: string }>;
  series: Array<{ date: string; score: number }>; vitals: Vital[]; actions: Action[]; alerts: string[];
  sleep: { last: number | null; src: string | null; avg7: number | null; debt: number; nights: number; short: number; bed: string | null; wake: string | null; hours?: number | null } | null;
  food: { p: number; goal: number; kcal: number; target: number; left: number } | null; session: { label: string; home: boolean; done: boolean } | null; load: string;
  sync: { at: number | null; coverage: Array<{ k: string; label: string; days: number }> };
}

const TONE: Record<Tone, string> = { good: F.green, ok: '#e9b949', warn: '#ff6b57', none: 'var(--f-muted)' };
const ICON: Record<Vital['id'], string> = { sleep: 'moon', hrv: 'activity', rhr: 'heart', steps: 'route', active: 'flame' };
const WHY: Record<Vital['id'], string> = {
  sleep: 'Le sommeil est ce qui change le plus ta récupération, ta faim et ta force. Avec ta salle du matin, le plus utile : être au lit dès 23 h, faire une sieste de 20 min après une nuit courte, et garder ta nuit longue du dimanche.',
  hrv: 'C\'est la petite variation de temps entre deux battements. Plus haut que ton habitude = corps reposé. Une seule mesure bouge beaucoup : on regarde la tendance sur 3 jours.',
  rhr: 'Ton pouls quand tu ne bouges pas. Plus bas = cœur en forme. S\'il monte plusieurs jours de suite : fatigue, stress ou début de maladie.',
  steps: 'Marcher brûle du gras sans fatiguer tes muscles. 8 000 pas par jour suffisent pour ta sèche.',
  active: 'Les calories brûlées en bougeant, mesurées par ta montre. Elle se trompe souvent de 10 à 20 % : sers-t\'en pour comparer tes jours.',
};
const hm = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const clock = (t: string) => `${Number(t.slice(0, 2))}\u00a0h\u00a0${t.slice(3, 5)}`;
const show = (id: Vital['id'], v: number) => id === 'sleep' ? hm(v) : Math.round(v).toLocaleString('fr-FR');
const dayL = (d: string) => 'DLMMJVS'[new Date(`${d}T12:00:00Z`).getUTCDay()]!;
const dateFr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const num = { fontVariantNumeric: 'tabular-nums' as const };
const H2 = ({ children, right }: { children: ReactNode; right?: ReactNode }) => <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '26px 4px 10px' }}><h2 style={{ fontSize: 19, fontWeight: 650, letterSpacing: '-0.03em', margin: 0 }}>{children}</h2>{right}</div>;

/** Jauge ouverte (270°) : le score et sa couleur. */
function Gauge({ score, color, partial }: { score: number | null; color: string; partial: boolean }) {
  const S = 148, sw = 11, r = (S - sw) / 2, c = 2 * Math.PI * r, arc = 0.75 * c;
  return (
    <div style={{ position: 'relative', width: S, height: S, flexShrink: 0 }} role="img" aria-label={score == null ? 'Score indisponible' : `Récupération ${score} sur 100`}>
      <svg width={S} height={S} style={{ transform: 'rotate(135deg)' }}>
        <circle cx={S / 2} cy={S / 2} r={r} fill="none" stroke="var(--f-tile)" strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${arc} ${c}`} />
        {score != null && <motion.circle cx={S / 2} cy={S / 2} r={r} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" initial={{ strokeDasharray: `0 ${c}` }} animate={{ strokeDasharray: `${arc * score / 100} ${c}` }} transition={{ duration: 1, ease: [0.16, 0.84, 0.3, 1] }} />}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 50, fontWeight: 650, letterSpacing: '-0.06em', lineHeight: 1, ...num }}>{score ?? '—'}</div>
        <div style={{ fontSize: 12, color: F.muted, fontWeight: 550, marginTop: 4 }}>{partial && score != null ? 'score partiel' : 'récupération'}</div>
      </div>
    </div>
  );
}

/** Mini courbe 14 jours avec la zone habituelle en fond. */
function Spark({ v, h = 40 }: { v: Vital; h?: number }) {
  const pts = v.series.slice(-14), W = 140;
  const known = pts.filter(p => p.v != null).map(p => p.v!);
  if (known.length < 2) return <div style={{ height: h }} />;
  const lo = Math.min(...known, v.lo ?? Infinity), hi = Math.max(...known, v.hi ?? -Infinity), span = hi - lo || 1;
  const x = (i: number) => 5 + i * (W - 10) / 13, y = (n: number) => 4 + (h - 8) * (1 - (n - lo) / span);
  let d = '', pen = false;
  pts.forEach((p, i) => { if (p.v == null) return; d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`; pen = true; });
  let last = -1; pts.forEach((p, i) => { if (p.v != null) last = i; });
  return (
    <svg viewBox={`0 0 ${W} ${h}`} width="100%" height={h} preserveAspectRatio="none" style={{ display: 'block' }} aria-hidden>
      {v.lo != null && v.hi != null && <rect x={0} width={W} y={y(v.hi)} height={Math.max(2, y(v.lo) - y(v.hi))} fill="rgba(var(--f-ink-rgb),0.06)" />}
      <path d={d} fill="none" stroke={F.muted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {last >= 0 && <line x1={x(last)} x2={x(last)} y1={y(pts[last]!.v!)} y2={y(pts[last]!.v!)} stroke={TONE[v.tone] === TONE.none ? F.muted : TONE[v.tone]} strokeWidth={8} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** Grande courbe 30 jours (fiche d'une mesure) : zone habituelle, jour touché. */
function Big({ v }: { v: Vital }) {
  const [sel, setSel] = useState<number | null>(null);
  const W = 340, H = 190, L = 4, B = 24, T = 14;
  const known = v.series.map((p, i) => ({ ...p, i })).filter(p => p.v != null) as Array<{ date: string; v: number; i: number }>;
  if (known.length < 2) return <div style={{ color: F.muted, fontSize: 14, padding: '20px 0' }}>La courbe apparaît dès la 2e mesure.</div>;
  const lo0 = Math.min(...known.map(p => p.v), v.lo ?? Infinity), hi0 = Math.max(...known.map(p => p.v), v.hi ?? -Infinity), pad = (hi0 - lo0 || 1) * 0.1;
  const lo = lo0 - pad, hi = hi0 + pad;
  const x = (i: number) => L + 6 + i * (W - 2 * L - 12) / 29, y = (n: number) => T + (H - T - B) * (1 - (n - lo) / (hi - lo));
  const cur = sel != null ? known.reduce((a, b) => Math.abs(b.i - sel) < Math.abs(a.i - sel) ? b : a) : known[known.length - 1]!;
  const pick = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setSel(Math.round((e.clientX - r.left) / r.width * 29)); };
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 36, fontWeight: 650, letterSpacing: '-0.05em', ...num }}>{show(v.id, cur.v)}</span><span style={{ color: F.muted, fontSize: 15 }}>{v.id === 'sleep' ? '' : v.unit}</span>
        <span style={{ marginLeft: 'auto', color: F.muted, fontSize: 13 }}>{dateFr(cur.date)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', touchAction: 'pan-y', marginTop: 8 }} onPointerDown={pick} onPointerMove={pick}>
        {v.lo != null && v.hi != null && <><rect x={0} width={W} y={y(v.hi)} height={y(v.lo) - y(v.hi)} rx={6} fill="rgba(var(--f-ink-rgb),0.07)" /></>}
        <path d={known.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')} fill="none" stroke={F.accent} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        <line x1={x(cur.i)} x2={x(cur.i)} y1={T} y2={H - B} stroke="var(--f-ink)" strokeOpacity={0.25} />
        {known.map(p => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={p.i === cur.i ? 5.5 : 2.2} fill={F.accent} stroke={p.i === cur.i ? 'var(--f-bg)' : 'none'} strokeWidth={2.5} />)}
        {v.lo != null && v.hi != null && <text x={W / 2} y={H - 6} fontSize={11} fill="var(--f-muted)" textAnchor="middle">bande grise = ton habitude</text>}
        <text x={L} y={H - 6} fontSize={11} fill="var(--f-muted)">{v.series[0]!.date.slice(8)}/{v.series[0]!.date.slice(5, 7)}</text>
        <text x={W - L} y={H - 6} fontSize={11} fill="var(--f-muted)" textAnchor="end">aujourd'hui</text>
      </svg>
    </div>
  );
}

function VitalTile({ v, onOpen }: { v: Vital; onOpen: () => void }) {
  return (
    <button onClick={onOpen} style={{ ...card, padding: 14, textAlign: 'start', cursor: 'pointer', color: F.ink, fontFamily: F.sans, display: 'block', width: '100%', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: F.muted, fontSize: 12.5, fontWeight: 550, whiteSpace: 'nowrap' }}><Icon name={ICON[v.id]} size={15} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.label}</span></div>
      <div style={{ margin: '8px 0 6px', fontSize: 25, fontWeight: 650, letterSpacing: '-0.045em', lineHeight: 1, ...num }}>{v.value != null ? show(v.id, v.value) : '—'}{v.value != null && v.id !== 'sleep' && v.unit && <span style={{ fontSize: 13, color: F.muted, fontWeight: 500, letterSpacing: 0 }}> {v.unit}</span>}</div>
      <Spark v={v} />
      <div style={{ fontSize: 12, marginTop: 8, color: v.tone === 'warn' || v.tone === 'good' ? TONE[v.tone] : F.muted, fontWeight: 550, lineHeight: 1.3 }}>{v.note}</div>
    </button>
  );
}

/** Noter / corriger la nuit : 15 min près, enregistré partout (FORME, montre, Dzaryx). */
function SleepSheet({ open, start, onClose, onSaved, toast }: { open: boolean; start: number; onClose: () => void; onSaved: () => void; toast: (t: string) => void }) {
  const [h, setH] = useState(start); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setH(start); }, [open, start]);
  const step = (d: number) => { vibrate(8); setH(x => Math.max(1, Math.min(14, Math.round((x + d) * 4) / 4))); };
  const save = async () => { setBusy(true); try { await forme.log('sleep', { hours: h }); vibrate(40); toast(`Nuit notée : ${hm(h)}`); onSaved(); onClose(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };
  const round = { ...ghostBtn, width: 60, height: 60, borderRadius: 30, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <Sheet open={open} onClose={onClose} title="Ta nuit">
      <div style={{ color: F.muted, fontSize: 14, lineHeight: 1.45 }}>Combien de temps as-tu dormi cette nuit ?</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '26px 10px' }}>
        <button onClick={() => step(-0.25)} aria-label="15 minutes de moins" style={round}><Icon name="minus" size={22} /></button>
        <div style={{ fontSize: 46, fontWeight: 650, letterSpacing: '-0.05em', ...num }}>{hm(h)}</div>
        <button onClick={() => step(0.25)} aria-label="15 minutes de plus" style={round}><Icon name="plus" size={22} /></button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, marginBottom: 18 }}>{[5, 6, 7, 8, 9].map(x => <button key={x} onClick={() => { vibrate(8); setH(x); }} style={{ ...ghostBtn, padding: '10px 0', borderColor: h === x ? F.accent : F.line }}>{x} h</button>)}</div>
      <button disabled={busy} onClick={() => void save()} style={{ ...btn, width: '100%' }}>{busy ? 'Enregistrement…' : 'Enregistrer ma nuit'}</button>
    </Sheet>
  );
}

const ASK = ['Je m\'entraîne ou je me repose ?', 'Pourquoi ce score ?', 'Comment mieux dormir ce soir ?', 'Qu\'est-ce qui freine ma sèche ?'];
interface QA { q: string; a: string }
/** « Demande à Dzaryx » : même cerveau que Telegram, avec tout son dossier santé. */
function AskBox() {
  const [q, setQ] = useState(''); const [list, setList] = useState<QA[]>([]); const [wait, setWait] = useState<string | null>(null); const [err, setErr] = useState('');
  const send = async (text: string) => {
    const t = text.trim(); if (!t || wait) return;
    vibrate(10); setWait(t); setErr(''); setQ('');
    try { const prev = list[list.length - 1]; const r = await forme.ask(prev ? `(Juste avant il a demandé : « ${prev.q.slice(0, 120)} » et tu as répondu : « ${prev.a.slice(0, 260)} »)\n${t}` : t); setList(l => [...l, { q: t, a: r.answer }].slice(-4)); }
    catch (e) { setErr(errText(e)); setQ(t); } finally { setWait(null); }
  };
  const bubble = (t: string) => <div style={{ justifySelf: 'end', maxWidth: '86%', background: 'var(--f-tile)', borderRadius: '16px 16px 4px 16px', padding: '9px 13px', fontSize: 14.5, lineHeight: 1.4 }}>{t}</div>;
  return (
    <div style={{ ...card }}>
      {(list.length > 0 || wait) && <div style={{ display: 'grid', gap: 12, marginBottom: 14 }}>
        {list.map((x, i) => <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>{bubble(x.q)}<div style={{ fontSize: 15, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{x.a.replace(/\*\*/g, '')}</div></div>)}
        {wait && <>{bubble(wait)}<div style={{ display: 'flex', alignItems: 'center', gap: 10, color: F.muted, fontSize: 14 }}><Spinner size={16} />Dzaryx regarde tes données…</div></>}
      </div>}
      {!list.length && !wait && <div style={{ display: 'grid', gap: 0, marginBottom: 12 }}>{ASK.map((x, i) => <button key={x} onClick={() => void send(x)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'start', background: 'none', border: 'none', borderTop: i ? `1px solid ${F.line}` : 'none', padding: '12px 2px', color: F.ink, fontFamily: F.sans, fontSize: 15, cursor: 'pointer' }}><span style={{ flex: 1 }}>{x}</span><Icon name="chevronRight" size={16} color="var(--f-muted)" /></button>)}</div>}
      {err && <div role="alert" style={{ color: F.red, fontSize: 13.5, marginBottom: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void send(q); }} placeholder="Pose ta question" aria-label="Question à Dzaryx" style={{ ...input, flex: 1, background: 'var(--f-tile)', border: 'none' }} />
        <button disabled={!q.trim() || !!wait} onClick={() => void send(q)} aria-label="Envoyer" style={{ ...btn, width: 50, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="send" size={19} /></button>
      </div>
    </div>
  );
}

export default function HealthScreen({ toast, go }: { toast: (t: string) => void; go: (t: 'sport' | 'food' | 'cut') => void }) {
  const [d, setD] = useState<HealthData | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<Vital['id'] | null>(null);
  const [night, setNight] = useState(false); const [why, setWhy] = useState(false); const [guide, setGuide] = useState(false);
  const alive = useRef(true);
  const load = useCallback(() => get<HealthData>('/api/forme/health').then(x => { if (alive.current) { setD(x); setErr(''); } }).catch(e => { if (alive.current) setErr(errText(e)); }), []);
  useEffect(() => {
    alive.current = true; void load();
    const f = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', f); const t = setInterval(f, 120_000);
    return () => { alive.current = false; document.removeEventListener('visibilitychange', f); clearInterval(t); };
  }, [load]);

  if (!d) return <div style={{ padding: '0 14px' }}>
    <h1 style={{ fontSize: 30, fontWeight: 650, letterSpacing: '-0.045em', margin: '4px 4px 14px' }}>Santé</h1>
    {err ? <div style={{ ...card }}><div style={{ marginBottom: 12 }}>Je n'arrive pas à lire tes données santé. {err}</div><button onClick={() => void load()} style={{ ...btn, width: '100%' }}>Réessayer</button></div>
      : [190, 150, 220].map((h, i) => <motion.div key={i} animate={{ opacity: [0.5, 0.9, 0.5] }} transition={{ repeat: Infinity, duration: 1.6, delay: i * 0.15 }} style={{ ...card, height: h, marginBottom: 12 }} />)}
  </div>;

  const v = (id: Vital['id']) => d.vitals.find(x => x.id === id) ?? { ...BLANK, id };
  const color = d.score == null ? TONE.none : d.score >= 67 ? TONE.good : d.score >= 45 ? TONE.ok : TONE.warn;
  const act = (a: Action) => { vibrate(10); if (a.go === 'sleep') setNight(true); else if (a.go === 'weight') go('cut'); else if (a.go !== 'none') go(a.go); };
  const s = d.sleep, nights = v('sleep').series.slice(-7), cur = open ? v(open) : null;
  const min = d.sync.at ? Math.max(0, Math.round((Date.now() - d.sync.at) / 60_000)) : null;
  const ago = min == null ? 'Aucun envoi récent' : min < 2 ? 'À jour' : min < 60 ? `Mise à jour il y a ${min} min` : min < 1440 ? `Mise à jour il y a ${Math.round(min / 60)} h` : `Dernier envoi il y a ${Math.round(min / 1440)} j`;

  return (
    <div style={{ padding: '0 14px' }}>
      <div style={{ margin: '4px 4px 14px' }}>
        <div style={{ fontSize: 13.5, color: F.muted }}>{dateFr(d.date).replace(/^./, c => c.toUpperCase())}</div>
        <h1 style={{ fontSize: 30, fontWeight: 650, letterSpacing: '-0.045em', margin: 0, lineHeight: 1.15 }}>Santé</h1>
      </div>

      {/* 1. Comment je vais */}
      <section style={{ ...card, padding: 18, borderRadius: 26 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <Gauge score={d.score} color={color} partial={d.partial} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 21, fontWeight: 650, letterSpacing: '-0.035em', lineHeight: 1.15 }}>{d.decision.title}</div>
            {d.energy != null && <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: F.muted, marginBottom: 6 }}><span>Énergie</span><span style={{ color: F.ink, fontWeight: 600, ...num }}>{d.energy} %</span></div>
              <div style={{ height: 6, borderRadius: 3, background: 'var(--f-tile)', overflow: 'hidden' }}><motion.div initial={{ width: 0 }} animate={{ width: `${d.energy}%` }} transition={{ duration: 0.9 }} style={{ height: '100%', borderRadius: 3, background: F.ink }} /></div>
            </div>}
          </div>
        </div>
        <div style={{ fontSize: 15, lineHeight: 1.5, marginTop: 14 }}>{d.decision.text}</div>
        {d.parts.length > 0 && <>
          <button onClick={() => { vibrate(8); setWhy(x => !x); }} aria-expanded={why} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: '12px 0 0', color: F.muted, fontFamily: F.sans, fontSize: 13.5, fontWeight: 550, cursor: 'pointer' }}>Pourquoi ce score<Icon name="chevronDown" size={15} style={{ transform: why ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} /></button>
          {why && <div style={{ marginTop: 8 }}>
            {d.parts.map(p => {
              const w = Math.min(50, Math.abs(p.pts) / p.max * 50), c = p.pts > 0 ? TONE.good : p.pts < 0 ? TONE.warn : F.muted;
              return <div key={p.id} style={{ padding: '11px 0', borderTop: `1px solid ${F.line}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 560 }}><span>{p.label}</span><span style={{ color: c, ...num }}>{p.pts > 0 ? '+' : p.pts < 0 ? '−' : ''}{Math.abs(p.pts)} pts</span></div>
                <div style={{ position: 'relative', height: 5, borderRadius: 3, background: 'var(--f-tile)', margin: '8px 0 7px' }}><div style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 3, background: c, width: `${w}%`, ...(p.pts >= 0 ? { left: '50%' } : { right: '50%' }) }} /><div style={{ position: 'absolute', left: '50%', top: -2, width: 1, height: 9, background: 'var(--f-muted)' }} /></div>
                <div style={{ fontSize: 12.5, color: F.muted }}>{p.value}, d'habitude {p.usual}</div>
              </div>;
            })}
            <div style={{ fontSize: 12.5, color: F.muted, lineHeight: 1.45, paddingTop: 10, borderTop: `1px solid ${F.line}` }}>Départ à 60. Chaque mesure est lissée sur 3 jours et comparée à tes 28 derniers jours.{d.partial ? ' Sans ta nuit, le score s\'arrête à 75.' : ''}</div>
          </div>}
        </>}
      </section>

      <IllCard toast={toast} onChange={() => void load()} />

      {d.alerts.map(a => <div key={a} role="status" style={{ ...card, marginTop: 10, display: 'flex', gap: 11, fontSize: 14, lineHeight: 1.45, borderColor: `color-mix(in srgb, ${TONE.warn} 45%, transparent)` }}><Icon name="alert" size={19} color={TONE.warn} style={{ marginTop: 1 }} /><span>{a}</span></div>)}

      {/* 2. Quoi faire */}
      {d.actions.length > 0 && <>
        <H2>À faire maintenant</H2>
        <div style={{ ...card, padding: '2px 16px' }}>
          {d.actions.map((a, i) => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 13, padding: '13px 0', borderTop: i ? `1px solid ${F.line}` : 'none' }}>
              <span style={{ width: 40, height: 40, borderRadius: 13, background: 'var(--f-soft)', color: F.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name={a.icon} size={20} /></span>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15.5, fontWeight: 600, letterSpacing: '-0.02em' }}>{a.title}</div><div style={{ fontSize: 13, color: F.muted, lineHeight: 1.35, marginTop: 2 }}>{a.why}</div></div>
              {a.cta && <button onClick={() => act(a)} style={{ ...ghostBtn, flexShrink: 0, maxWidth: '40%', minHeight: 40, padding: '9px 14px', background: 'var(--f-tile)', border: 'none' }}>{a.cta}</button>}
            </div>
          ))}
        </div>
      </>}

      {/* 3. Mes mesures */}
      <H2>Tes mesures</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>{(['hrv', 'rhr', 'steps', 'active'] as const).map(id => <VitalTile key={id} v={v(id)} onOpen={() => { vibrate(8); setOpen(id); }} />)}</div>

      {/* 4. Sommeil */}
      <H2 right={<button onClick={() => setNight(true)} style={{ background: 'none', border: 'none', color: F.accent, fontFamily: F.sans, fontSize: 14, fontWeight: 600, padding: '4px 0', cursor: 'pointer' }}>{s?.last != null ? 'Corriger' : 'Noter ma nuit'}</button>}>Sommeil</H2>
      <div style={{ ...card }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div><div style={{ fontSize: 27, fontWeight: 650, letterSpacing: '-0.045em', ...num }}>{s?.last != null ? hm(s.last) : '—'}</div><div style={{ fontSize: 12.5, color: F.muted }}>{s?.last == null ? 'cette nuit, pas reçue' : s.src === 'telephone' ? 'cette nuit, estimée par ton téléphone' : 'cette nuit'}</div></div>
          <div><div style={{ fontSize: 27, fontWeight: 650, letterSpacing: '-0.045em', ...num }}>{s?.avg7 != null ? hm(s.avg7) : '—'}</div><div style={{ fontSize: 12.5, color: F.muted }}>{s ? `en moyenne, ${s.nights} nuit${s.nights > 1 ? 's' : ''} sur 7 connue${s.nights > 1 ? 's' : ''}` : 'en moyenne'}</div></div>
        </div>
        <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8, marginTop: 18, height: 116 }}>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 20 + 96 * 7.5 / 10, borderTop: `1.5px dashed color-mix(in srgb, ${F.green} 65%, transparent)` }} />
          <div style={{ position: 'absolute', right: 0, bottom: 20 + 96 * 7.5 / 10 + 3, fontSize: 11, color: F.green, fontWeight: 600 }}>7 h 30</div>
          {nights.map((n, i) => (
            <div key={n.date} title={n.v ? hm(n.v) : 'pas reçue'} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
              {n.v ? <motion.div initial={{ height: 0 }} animate={{ height: Math.min(96, n.v / 10 * 96) }} transition={{ duration: 0.6, delay: i * 0.04 }} style={{ width: '100%', maxWidth: 30, borderRadius: 8, background: n.v >= 6 ? F.violet : `color-mix(in srgb, ${F.violet} 55%, transparent)` }} /> : <div style={{ width: '100%', maxWidth: 30, height: 10, borderRadius: 5, border: `1.5px dashed ${F.line}`, boxSizing: 'border-box' }} />}
              <div style={{ fontSize: 11, height: 14, color: i === 6 ? F.ink : F.muted, fontWeight: i === 6 ? 650 : 500 }}>{dayL(n.date)}</div>
            </div>
          ))}
        </div>
        {s?.bed && <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderTop: `1px solid ${F.line}`, marginTop: 14, paddingTop: 13, fontSize: 14.5 }}><Icon name="bed" size={18} color={F.violet} /><span>Ce soir, au lit à <b style={{ fontWeight: 650 }}>{clock(s.bed)}</b> pour un réveil à {clock(s.wake!)}{s.hours != null ? `, environ ${hm(s.hours)} de sommeil` : ''}</span></div>}
      </div>

      {/* 5. Dzaryx */}
      <H2>Demande à Dzaryx</H2>
      <AskBox />

      {/* 6. Connexion montre */}
      <H2>Ta montre</H2>
      <div style={{ ...card }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}><span style={{ width: 9, height: 9, borderRadius: 5, background: min != null && min < 720 ? F.green : TONE.ok }} /><span style={{ fontSize: 15, fontWeight: 600 }}>{ago}</span></div>
        {d.sync.coverage.map(c => <div key={c.k} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', fontSize: 14 }}><span style={{ flex: 1 }}>{c.label}</span><span style={{ display: 'flex', gap: 4 }} aria-hidden>{Array.from({ length: 7 }, (_, i) => <span key={i} style={{ width: 7, height: 7, borderRadius: 4, background: i < c.days ? F.green : 'rgba(var(--f-ink-rgb),0.15)' }} />)}</span><span style={{ width: 52, textAlign: 'end', color: F.muted, fontSize: 13, ...num }}>{c.days} / 7 j</span></div>)}
        {d.sync.coverage.some(c => c.k === 'sleep_h' && c.days < 5) && <div style={{ fontSize: 13, color: F.muted, lineHeight: 1.45, marginTop: 8 }}>Ta nuit manque souvent. Dis « bonne nuit » à Dzaryx en te couchant, ou note-la ici le matin.</div>}
        <button onClick={() => setGuide(true)} style={{ ...ghostBtn, width: '100%', marginTop: 12, background: 'var(--f-tile)', border: 'none' }}>Parler à Dzaryx depuis ma montre</button>
      </div>

      <div style={{ fontSize: 12, color: F.muted, lineHeight: 1.45, textAlign: 'center', margin: '18px 14px 0' }}>Repères de forme, pas un avis médical. Si un symptôme dure ou t'inquiète, vois ton médecin.</div>

      <SleepSheet open={night} start={Math.round((s?.last ?? s?.avg7 ?? 7) * 4) / 4} onClose={() => setNight(false)} onSaved={() => void load()} toast={toast} />
      <Sheet open={!!cur} onClose={() => setOpen(null)} title={cur?.label ?? ''}>
        {cur && <><Big v={cur} />
          {cur.usual != null && <div style={{ ...card, marginTop: 14, display: 'flex', justifyContent: 'space-between', fontSize: 14.5 }}><span style={{ color: F.muted }}>D'habitude</span><span style={{ fontWeight: 600, ...num }}>{show(cur.id, cur.lo!)} à {show(cur.id, cur.hi!)} {cur.id === 'sleep' ? '' : cur.unit}</span></div>}
          <div style={{ fontSize: 14.5, lineHeight: 1.55, marginTop: 14 }}>{WHY[cur.id]}</div></>}
      </Sheet>
      <WatchGuide open={guide} onClose={() => setGuide(false)} />
    </div>
  );
}
