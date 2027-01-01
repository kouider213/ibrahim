import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { weighMsg, get, postJson, forme, errText, compressImage, type Overview, type Photo, type Analysis, vibrate } from './api.ts';
import { F, Title, Section, card, darkCard, btn, darkBtn, ghostBtn, Sheet, Spinner, LineChart, Ring, Stat, input, Chip, Seg, useStored, More, dec } from './ui.tsx';
import { beep } from './Sport.tsx';
import Insights from './Insights.tsx';
import { GoalsCard } from './Goals.tsx';
import Prime, { type PrimeView } from '../components/Prime.tsx';
import { Ico } from '../components/ui/Icon.tsx';
import { MeasureLine } from './WeekCharts.tsx';
import WeighIns from './WeighIns.tsx';
import YearCard from './YearStory.tsx';   // 27/12 Mon année
import { Guard } from './Guard.tsx';
import SkinCard from './Skin.tsx';   // 01/01 : la peau a son onglet (avant : cachée au milieu de Sèche)
import RecordsCard from './Records.tsx';   // 30/11 Mes records

// Onglet CORPS : poids, mensurations et PHOTOS DE SUIVI. Caméra avec la photo d'avant en transparence pour se placer
// pareil, minuteur 3 s par défaut (10 s / off au choix), photo « avant » au choix, puis Claude compare avant / maintenant et entoure ce qui a changé.
const TREND = { 'mieux': F.green, 'pareil': F.gold, 'à travailler': F.accent } as const;
const POSES: Array<{ id: Photo['pose']; label: string; tip: string }> = [
  { id: 'face', label: 'Face', tip: 'Bras légèrement écartés, pieds largeur d\'épaules' },
  { id: 'profil', label: 'Profil', tip: 'De côté, bras le long du corps, regard devant' },
  { id: 'dos', label: 'Dos', tip: 'Dos à l\'appareil, bras légèrement écartés' },
];

function Circles({ zones, before }: { zones: Analysis['zones']; before?: boolean }) {
  return <>{zones.map((z, i) => {
    const x = before ? z.bx : z.x, y = before ? z.by : z.y, r = before ? z.br : z.r;
    if (x == null || y == null || r == null) return null;
    const c = TREND[z.trend];
    return (
      <motion.div key={i} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.3 + i * 0.15, type: 'spring' }}
        style={{ position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: `${r * 200}%`, aspectRatio: '1', transform: 'translate(-50%, -50%)', borderRadius: '50%', border: `3px solid ${c}`, boxShadow: `0 0 0 2px rgba(255,255,255,0.7), 0 0 18px ${c}88`, pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', top: -11, left: -11, width: 22, height: 22, borderRadius: 11, background: c, color: '#fff', fontSize: 12, fontWeight: 740, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #fff' }}>{i + 1}</div>
      </motion.div>
    );
  })}</>;
}

function Framed({ url, zones, before, label }: { url: string | null; zones: Analysis['zones']; before?: boolean; label: string }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden', background: F.dark }}>
        {url ? <img data-priv="" src={url} alt={label} style={{ width: '100%', display: 'block' }} /> : <div style={{ aspectRatio: '3/4' }} />}
        <Circles zones={zones} before={before} />
        <div style={{ position: 'absolute', left: 8, bottom: 8, background: before ? 'rgba(0,0,0,0.6)' : F.accent, color: '#fff', borderRadius: 999, padding: '4px 10px', fontSize: 11.5, fontWeight: 740, letterSpacing: '0.08em' }}>{label}</div>
      </div>
    </div>
  );
}

export function Compare({ photo, before, a, onReanalyze, onRetake, photos, onPickBefore, picking }: { photo: Photo; before: Photo | null; a: Analysis; onReanalyze?: () => void; onRetake?: () => void; photos?: Photo[]; onPickBefore?: (id: string) => void; picking?: boolean }) {
  const [mode, setMode] = useState<'side' | 'slide'>('side');
  const [pos, setPos] = useState(50);
  // Toutes les autres photos, même pose d'abord, puis par date (la plus ancienne en premier)
  const others = (photos ?? []).filter(p => p.id !== photo.id && p.url).sort((x, y) => (x.pose === photo.pose ? 0 : 1) - (y.pose === photo.pose ? 0 : 1) || x.date.localeCompare(y.date));
  return (
    <div>
      {onPickBefore && others.length > 0 && <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 680, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8 }}><Ico e="👆" />Choisis ta photo AVANT {picking && <><Spinner size={14} /> <span style={{ fontWeight: 600, color: F.muted }}>nouvelle comparaison…</span></>}</div>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
          {others.map(p => {
            const on = before?.id === p.id;
            return <button key={p.id} disabled={picking} onClick={() => !on && onPickBefore(p.id)} style={{ position: 'relative', flexShrink: 0, width: 64, aspectRatio: '3/4', padding: 0, borderRadius: 10, overflow: 'hidden', border: on ? `3px solid ${F.accent}` : '3px solid transparent', background: F.dark, cursor: 'pointer', opacity: picking && !on ? 0.5 : 1 }}>
              <img data-priv="" src={p.url!} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.65)', color: '#fff', fontSize: 11, fontWeight: 680, padding: '2px 0' }}>{p.date.slice(8)}/{p.date.slice(5, 7)} · {p.pose}</div>
            </button>;
          })}
        </div>
      </div>}
      {before && <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {(['side', 'slide'] as const).map(m => <button key={m} onClick={() => setMode(m)} style={{ ...ghostBtn, flex: 1, padding: '8px', background: mode === m ? F.dark : 'var(--f-card)', color: mode === m ? '#fff' : F.ink }}>{m === 'side' ? 'Côte à côte' : 'Glisser avant / après'}</button>)}
      </div>}
      {!before || mode === 'side' ? (
        <div style={{ display: 'flex', gap: 8 }}>
          {before && <Framed url={before.url} zones={a.zones} before label={`AVANT · ${before.date.slice(8)}/${before.date.slice(5, 7)}`} />}
          <Framed url={photo.url} zones={a.zones} label={before ? `MAINTENANT · ${photo.date.slice(8)}/${photo.date.slice(5, 7)}` : 'DÉPART'} />
        </div>
      ) : (
        <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden', touchAction: 'none' }}
          onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') { const r = e.currentTarget.getBoundingClientRect(); setPos(Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100))); } }}>
          <img data-priv="" src={photo.url ?? ''} alt="" style={{ width: '100%', display: 'block' }} />
          <Circles zones={a.zones} />
          <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
            <img data-priv="" src={before.url ?? ''} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </div>
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${pos}%`, width: 3, background: 'var(--f-card)', transform: 'translateX(-50%)', boxShadow: '0 0 8px rgba(0,0,0,0.4)' }}>
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: 36, height: 36, borderRadius: 18, background: 'var(--f-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 740 }}>⇆</div>
          </div>
          <div style={{ position: 'absolute', left: 8, top: 8, background: 'rgba(0,0,0,0.6)', color: '#fff', borderRadius: 999, padding: '4px 10px', fontSize: 11.5, fontWeight: 740 }}>AVANT</div>
          <div style={{ position: 'absolute', right: 8, top: 8, background: F.accent, color: '#fff', borderRadius: 999, padding: '4px 10px', fontSize: 11.5, fontWeight: 740 }}>MAINTENANT</div>
        </div>
      )}
      <div style={{ ...darkCard, marginTop: 12, display: 'flex', gap: 14, alignItems: 'center' }}>
        <Ring value={a.score} max={100} size={78} stroke={8} color={a.score >= 55 ? F.green : a.score >= 45 ? F.gold : F.accent}><div style={{ fontSize: 20, fontWeight: 740 }}>{a.score}</div></Ring>
        <div style={{ fontSize: 14, lineHeight: 1.45 }}>{a.summary}</div>
      </div>
      <Section a="Ce qui a" b="changé" />
      {a.zones.map((z, i) => (
        <div key={i} style={{ ...card, display: 'flex', gap: 12, alignItems: 'flex-start', padding: 12, marginBottom: 8 }}>
          <div style={{ width: 28, height: 28, borderRadius: 14, background: TREND[z.trend], color: '#fff', fontWeight: 740, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</div>
          <div><div style={{ fontWeight: 680 }}>{z.label} <span style={{ fontSize: 12, color: TREND[z.trend], fontWeight: 680 }}>· {z.trend}</span></div><div style={{ fontSize: 13.5, color: F.muted, marginTop: 2 }}>{z.note}</div></div>
        </div>
      ))}
      <Section a="Mes" b="conseils" />
      <div style={{ ...card }}>
        {a.advice.map((x, i) => <div key={i} style={{ display: 'flex', gap: 10, padding: '7px 0', fontSize: 14.5, lineHeight: 1.4 }}><span>🎯</span><span>{x}</span></div>)}
        {a.focus.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{a.focus.map(f => <span key={f} style={{ background: F.soft, color: F.accent, borderRadius: 999, padding: '5px 11px', fontSize: 12.5, fontWeight: 680 }}>💪 {f}</span>)}</div>}
      </div>
      <div style={{ fontSize: 12, color: F.muted, textAlign: 'center', marginTop: 10 }}>Analyse par Claude · envoyée à Dzaryx · photos privées (jamais partagées)</div>
      {onRetake && <button onClick={onRetake} style={{ ...btn, width: '100%', marginTop: 10 }}><Ico e="📸" />Reprendre la photo</button>}
      {onReanalyze && <button onClick={onReanalyze} style={{ ...ghostBtn, width: '100%', marginTop: 8 }}><Ico e="🔄" />Refaire l'analyse (même photo)</button>}
    </div>
  );
}

function Camera({ ghost, onShot, onClose }: { ghost: string | null; onShot: (dataUrl: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [count, setCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [showGhost, setShowGhost] = useState(true);
  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 }, ...({ zoom: 1 } as MediaTrackConstraints) }, audio: false })
      .then(s => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play(); } })
      .catch(() => setFailed(true));
    return () => stream?.getTracks().forEach(t => t.stop());
  }, [facing]);
  const snap = () => {
    const v = video.current; if (!v?.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d')!;
    if (facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0);
    vibrate(80); beep();
    c.toBlob(b => { if (b) void compressImage(b).then(onShot); }, 'image/jpeg', 0.92);
  };
  // Minuteur : 3 s par défaut (le temps de reculer), 10 s ou sans — appliqué au gros bouton
  const [delay, setDelay] = useState<0 | 3 | 10>(() => { try { const v = Number(localStorage.getItem('forme_cam_delay')); return v === 0 || v === 10 ? v : 3; } catch { return 3; } });
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (tick.current) clearInterval(tick.current); }, []);
  const cycleDelay = () => setDelay(d => { const n = d === 3 ? 10 : d === 10 ? 0 : 3; try { localStorage.setItem('forme_cam_delay', String(n)); } catch { /* */ } return n; });
  const shoot = () => {
    if (count != null) { if (tick.current) clearInterval(tick.current); tick.current = null; setCount(null); return; }   // re-appui = annuler
    if (!delay) { snap(); return; }
    let n: number = delay; setCount(n); beep();
    tick.current = setInterval(() => { n--; if (n > 0) { setCount(n); if (n <= 3) beep(); } else { if (tick.current) clearInterval(tick.current); tick.current = null; setCount(null); snap(); } }, 1000);
  };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 70, background: '#000', display: 'flex', flexDirection: 'column' }}>
      <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
        {!failed ? <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'contain', transform: facing === 'user' ? 'scaleX(-1)' : 'none' }} />
          : <div style={{ color: '#fff', padding: 30, textAlign: 'center', marginTop: 80 }}>Caméra indisponible ici. Utilise le bouton « Galerie / appareil photo » en bas.</div>}
        {ghost && showGhost && !failed && <img src={ghost} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: 0.32, pointerEvents: 'none' }} />}
        {!ghost && !failed && <svg viewBox="0 0 100 160" preserveAspectRatio="xMidYMid meet" style={{ position: 'absolute', inset: '8% 18%', width: '64%', height: '84%', opacity: 0.45, pointerEvents: 'none' }}>
          <g fill="none" stroke="#fff" strokeWidth="1.2" strokeDasharray="3 3"><circle cx="50" cy="16" r="10" /><path d="M30 34 Q50 28 70 34 L76 80 M30 34 L24 80 M36 34 L38 92 L36 150 M64 34 L62 92 L64 150 M38 92 L62 92" /></g>
        </svg>}
        {count != null && <motion.div key={count} initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 120, fontWeight: 740, textShadow: '0 4px 30px rgba(0,0,0,0.6)' }}>{count}</motion.div>}
        <button aria-label="Fermer" onClick={onClose} style={{ position: 'absolute', top: 'calc(14px + env(safe-area-inset-top))', left: 14, ...ghostBtn, width: 42, height: 42, padding: 0, borderRadius: 21 }}>✕</button>
        {ghost && <button onClick={() => setShowGhost(g => !g)} style={{ position: 'absolute', top: 'calc(14px + env(safe-area-inset-top))', right: 14, ...ghostBtn, padding: '8px 12px', fontSize: 12.5 }}>{showGhost ? 'Masquer' : 'Afficher'} l'ancienne</button>}
      </div>
      <div style={{ background: '#000', padding: '14px 18px calc(18px + env(safe-area-inset-bottom))', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <button onClick={() => file.current?.click()} style={{ ...ghostBtn, background: '#222', color: '#fff', border: 'none', fontSize: 12.5 }}>Galerie</button>
        <button onClick={shoot} disabled={failed} aria-label={count != null ? 'Annuler' : 'Prendre la photo'} style={{ width: 74, height: 74, borderRadius: 37, border: '5px solid #fff', background: count != null ? '#444' : F.accent, color: '#fff', fontWeight: 740, fontSize: 13, cursor: 'pointer' }}>{count != null ? '✕' : delay ? `${delay} s` : ''}</button>
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={cycleDelay} disabled={failed || count != null} style={{ ...ghostBtn, background: delay ? F.accent : '#222', color: '#fff', border: 'none', fontSize: 12.5 }}>⏱ {delay ? `${delay} s` : 'off'}</button>
          <button onClick={() => setFacing(f => f === 'user' ? 'environment' : 'user')} aria-label="Retourner" style={{ ...ghostBtn, background: '#222', color: '#fff', border: 'none', fontSize: 15 }}>⟲</button>
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) onShot(await compressImage(f)); }} />
      </div>
    </div>
  );
}

// 30/12 : le même cap que la page COACH de Dzaryx (départ, étape, ce qui compte maintenant)
const PRIME_API = { load: () => get<PrimeView>('/api/jarvis/prime'), send: (b: object) => postJson<{ message: string; view: PrimeView }>('/api/jarvis/prime', b) };
const PRIME_SKIN = { ink: F.ink, muted: F.muted, line: F.line, tile: F.tile, accent: F.accent, ok: F.green, warn: F.gold, font: F.sans, card };
export default function BodyScreen({ o, onO, toast }: { o: Overview; onO: (o: Overview) => void; toast: (t: string) => void }) {
  // 17/12 : 9 écrans à faire défiler → 3 vues (Objectif / Photos / Records). Les autres profils gardent la page entière.
  const me = o.uid === 'kouider';
  const [tab, setTab] = useStored<'objectif' | 'peau' | 'photos' | 'records'>('forme:body:view', 'objectif', ['objectif', 'peau', 'photos', 'records']);
  const show = (t: typeof tab) => !me || tab === t;
  const [allPh, setAllPh] = useState(false);
  const [pose, setPose] = useState<Photo['pose']>('face');
  const [cam, setCam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<{ photo: Photo; a: Analysis } | null>(null);
  const [picking, setPicking] = useState(false);
  // « Reprendre la photo » : même pose, l'ancienne est remplacée, même photo AVANT
  const [retake, setRetake] = useState<{ id: string; pose: Photo['pose']; vs: string } | null>(null);
  const pickBefore = async (vs: string) => {
    if (!view) return;
    setPicking(true);
    try { const r = await forme.analyze(view.photo.id, vs); setView({ ...view, a: r.analysis }); onO(await forme.overview()); vibrate(40); } catch (e) { toast(errText(e)); } finally { setPicking(false); }
  };
  const openPhoto = async (ph: Photo) => {
    if (ph.analysis) { setView({ photo: ph, a: ph.analysis }); return; }
    setBusy(true);
    try { const r = await forme.analyze(ph.id); setView({ photo: ph, a: r.analysis }); onO(await forme.overview()); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const [mOpen, setMOpen] = useState(false);
  const [m, setM] = useState<Record<string, string>>({});
  const [kg, setKg] = useState('');
  const [goal, setGoal] = useState('');
  const [adapted, setAdapted] = useState<{ date: string; text: string } | null>(null);
  const [adapting, setAdapting] = useState(false);
  const [adaptAfter, setAdaptAfter] = useState(false);
  // 02/11 : photo DÉJÀ PRISE (galerie) — sans « capture », l'iPhone propose la photothèque
  const gal = useRef<HTMLInputElement>(null);
  const fromGallery = (adaptToo: boolean) => { setAdaptAfter(adaptToo); gal.current?.click(); };
  const adapt = async () => {
    setAdapting(true);
    try { setAdapted(await forme.adapt(goal.trim())); vibrate(60); } catch (e) { toast(errText(e)); } finally { setAdapting(false); }
  };
  const start = o.weights[0]?.kg ?? o.profile.weightKg, cur = o.weights[o.weights.length - 1]?.kg ?? o.profile.weightKg;
  // 01/01 : dernière pesée vieille de plus d'une semaine → plus de vitesse ni de date (la page disait « trop vite » et « pas assez de pesées » en même temps)
  const lastW = o.weights[o.weights.length - 1], old = !lastW || Date.parse(`${o.today}T12:00:00Z`) - Date.parse(`${lastW.date}T12:00:00Z`) > 7 * 86_400_000;
  const lastOf = (p: Photo['pose']) => o.photos.find(x => x.pose === p) ?? null;
  const beforeOf = (ph: Photo) => (ph.analysis?.vs ? o.photos.find(x => x.id === ph.analysis!.vs) : null) ?? null;

  const shot = async (dataUrl: string) => {
    setCam(false); setBusy(true);
    try {
      const rt = retake; setRetake(null);
      const r = await forme.bodyPhoto(dataUrl, rt?.pose ?? pose, goal.trim(), adaptAfter, rt?.id ?? '', rt?.vs ?? '');
      const fresh = await forme.overview(); onO(fresh);
      const ph = fresh.photos.find(x => x.id === r.photo.id) ?? { ...r.photo, url: dataUrl };
      if ('error' in r.analysis) toast(`Photo gardée, analyse impossible : ${r.analysis.error}`);
      else { setView({ photo: ph, a: r.analysis }); vibrate(60); }
      if (r.adapted?.date) { setAdapted(r.adapted); toast('🎯 Séance de demain refaite (agenda compris)'); }
      setAdaptAfter(false);
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const logKg = async () => { const v = Number(kg.replace(',', '.')); if (!(v > 30 && v < 250)) return toast('Poids invalide'); if (busy) return; setBusy(true); try { const x = await forme.log('weight', { kg: v }); onO(x); setKg(''); toast(weighMsg(x, v)); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };

  return (
    <div style={{ padding: '6px 18px 0' }}>
      <Title a="Ton" b="évolution" />
      {me && <div style={{ marginTop: -4, marginBottom: 14 }}><Seg value={tab} onChange={setTab} items={[['objectif', 'Objectif'], ['peau', 'Peau'], ['photos', 'Photos'], ['records', 'Records']]} /></div>}
      {me && tab === 'objectif' && <Guard id="annee" name="Mon année"><YearCard toast={toast} /></Guard>}
      {show('objectif') && <>
      {me && <div style={{ marginBottom: 12 }}><Guard id="prime" name="Ton plan 2027"><Prime lite api={PRIME_API} s={PRIME_SKIN} toast={toast} /></Guard></div>}
      <div style={{ marginTop: me ? 0 : -6, marginBottom: 12 }}><Guard id="objectifs" name="Objectifs et défis"><GoalsCard toast={toast} /></Guard></div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Stat v={`${cur}`.replace('.', ',')} l="kg aujourd'hui" />
        <Stat v={`${cur - start > 0 ? '+' : ''}${(cur - start).toFixed(1).replace('.', ',')}`} l="kg depuis le début" color={cur <= start ? F.green : F.accent} />
        {o.profile.targetKg ? <Stat v={`${Math.max(0, cur - o.profile.targetKg).toFixed(1).replace('.', ',')}`} l={`kg avant ${dec(o.profile.targetKg)}`} color={F.accent} /> : <Stat v="—" l="objectif à régler (profil)" />}
      </div>
      {o.eta && !me && !old && <div style={{ ...card, marginTop: 10, display: 'flex', gap: 12, alignItems: 'center' }}><span style={{ fontSize: 30 }}>🎯</span><div><b>{dec(o.profile.targetKg)} kg vers le {o.eta.slice(8)}/{o.eta.slice(5, 7)}/{o.eta.slice(0, 4)}</b><div style={{ fontSize: 13, color: F.muted }}>à ton rythme actuel ({String(o.weightRate).replace('.', ',')} kg/semaine) — continue comme ça</div></div></div>}
      {o.tooFast && !old && <div style={{ ...card, marginTop: 10, background: 'color-mix(in srgb, #e09a12 14%, var(--f-card))', fontSize: 13.5, lineHeight: 1.4 }}><Ico e="⚠️" />Tu perds {String(o.weightRate).replace('.', ',')} kg/semaine : un peu vite. Pour garder ton muscle : atteins tes {o.targets.p} g de protéines chaque jour et ne saute pas la muscu. {o.uid !== 'ami' ? 'Parles-en à ton médecin au prochain contrôle.' : ''}</div>}
      <div style={{ ...card, marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><div style={{ fontWeight: 680 }}><Ico e="⚖️" />Courbe de poids</div>{o.weightRate != null && !old && <div style={{ fontSize: 12.5, color: F.muted, fontWeight: 700 }}>{o.weightRate > 0 ? '−' : '+'}{String(Math.abs(o.weightRate)).replace('.', ',')} kg/sem.</div>}</div>
        <LineChart points={o.weights.slice(-30).map(w => ({ x: w.date, y: w.kg }))} goal={o.profile.targetKg} digits={1} forecast={o.eta && !old ? { x: o.eta, y: o.profile.targetKg } : null} />
        <div style={{ display: 'flex', gap: 8 }}>
          <input inputMode="decimal" value={kg} onChange={e => setKg(e.target.value)} placeholder="Poids du jour (kg)" style={input} />
          <button onClick={logKg} style={{ ...btn, padding: '0 18px' }}>OK</button>
        </div>
        <WeighIns weights={o.weights} onChanged={onO} toast={toast} />
      </div>

      <Guard id="bilans" name="Mes bilans"><Insights part={me ? 'bilans' : undefined} toast={toast} /></Guard>
      </>}
      {me && tab === 'records' && <><Guard id="records" name="Mes records"><RecordsCard toast={toast} /></Guard><Guard id="regularite" name="Ta régularité"><Insights part="regularite" /></Guard></>}
      {me && tab === 'peau' && <Guard id="peau" name="Peau et muscle"><SkinCard toast={toast} /></Guard>}
      {show('photos') && <>
      <Section a="Photos" b="de suivi" right={o.photoDue ? '📸 à faire' : undefined} />
      <div style={{ ...darkCard }}>
        <div style={{ fontSize: 14.5, lineHeight: 1.45, color: 'rgba(255,255,255,0.8)' }}>Même endroit, même lumière. Ta photo d'avant s'affiche en transparence pour te placer pareil.</div>
        <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
          {POSES.map(p => <button key={p.id} onClick={() => setPose(p.id)} style={{ ...ghostBtn, flex: 1, background: pose === p.id ? F.accent : 'rgba(255,255,255,0.08)', color: '#fff', border: 'none' }}>{p.label}</button>)}
        </div>
        <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.55)', marginTop: 8 }}>{POSES.find(p => p.id === pose)!.tip}</div>
        <button disabled={busy} onClick={() => setCam(true)} style={{ ...btn, width: '100%', marginTop: 12, display: 'flex', justifyContent: 'center', gap: 10, alignItems: 'center' }}>{busy ? <><Spinner size={18} color="#fff" /> Analyse en cours… (~20 s)</> : `📸 Prendre ma photo ${POSES.find(p => p.id === pose)!.label.toLowerCase()}`}</button>
        <button disabled={busy} onClick={() => fromGallery(false)} style={{ ...ghostBtn, width: '100%', marginTop: 8, background: 'rgba(255,255,255,0.08)', color: '#fff', border: 'none' }}><Ico e="🖼️" />Choisir une photo {POSES.find(p => p.id === pose)!.label.toLowerCase()} dans ma galerie</button>
        <input ref={gal} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await shot(await compressImage(f)); else setAdaptAfter(false); }} />
      </div>
      <More label="Adapter ma séance à mes photos">
      <div style={{ ...card, marginTop: 12 }}>
        <div style={{ fontWeight: 680, fontSize: 16 }}><Ico e="🎯" />Ce que je veux perdre ou améliorer</div>
        <div style={{ fontSize: 13, color: F.muted, margin: '4px 0 10px', lineHeight: 1.4 }}>Avec tes photos analysées, le coach refait ta prochaine séance exercice par exercice (programme + agenda).</div>
        <textarea value={goal} onChange={e => setGoal(e.target.value)} rows={2} placeholder="ex. le ventre et les poignées d'amour, plus de pecs" style={{ ...input, resize: 'none', fontFamily: 'inherit' }} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>{['Le ventre', "Les poignées d'amour", 'Le bas du dos', 'Plus de pecs', 'Les bras', 'Les cuisses', 'Le dos plus large'].map(x => <Chip key={x} onClick={() => setGoal(g => g ? `${g}, ${x.toLowerCase()}` : x)}>{x}</Chip>)}</div>
        <button disabled={busy} onClick={() => { setAdaptAfter(true); setCam(true); }} style={{ ...darkBtn, width: '100%', marginBottom: 8, display: 'flex', justifyContent: 'center', gap: 10, alignItems: 'center' }}>{busy && adaptAfter ? <><Spinner size={18} color="#fff" /> Analyse + nouvelle séance…</> : `📸 Photo ${POSES.find(p => p.id === pose)!.label.toLowerCase()} + adapter ma séance`}</button>
        <button disabled={busy} onClick={() => fromGallery(true)} style={{ ...ghostBtn, width: '100%', marginBottom: 8 }}><Ico e="🖼️" />Photo de ma galerie + adapter ma séance</button>
        <button disabled={adapting} onClick={adapt} style={{ ...btn, width: '100%', display: 'flex', justifyContent: 'center', gap: 10, alignItems: 'center' }}>{adapting ? <><Spinner size={18} color="#fff" /> Le coach prépare ta séance…</> : goal.trim() ? '🎯 Adapter ma séance de demain' : '🎯 Le coach choisit pour moi (sans photo)'}</button>
        <div style={{ fontSize: 12.5, color: F.muted, marginTop: 8, lineHeight: 1.4 }}>Sans rien écrire, le coach regarde tes photos et te dit lui-même quoi perdre. Tu peux aussi envoyer ta photo à Dzaryx sur Telegram : il répond avec ta photo entourée ⭕ et refait ta séance.</div>
      </div>
      </More>
      {o.photos.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: F.muted, marginTop: 14 }}><Ico e="🔒" />Photos privées, floues par défaut. Touche une photo pour les voir.</div>}
      {o.photos.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 12 }}>
          {(allPh ? o.photos : o.photos.slice(0, 6)).map(ph => (
            <button key={ph.id} onClick={() => void openPhoto(ph)} style={{ position: 'relative', padding: 0, border: 'none', borderRadius: 14, overflow: 'hidden', aspectRatio: '3/4', background: F.dark, cursor: 'pointer' }}>
              {ph.url && <img data-priv="" src={ph.url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '14px 6px 5px', background: 'linear-gradient(transparent, rgba(0,0,0,0.75))', color: '#fff', fontSize: 11, fontWeight: 680, textAlign: 'left' }}>{ph.date.slice(8)}/{ph.date.slice(5, 7)} · {ph.pose}{ph.weight ? <span style={{ display: 'block' }}>{String(ph.weight).replace('.', ',')} kg</span> : ''}</div>
              {ph.analysis && <div style={{ position: 'absolute', top: 5, right: 5, background: F.accent, color: '#fff', borderRadius: 8, padding: '2px 6px', fontSize: 11, fontWeight: 740 }}>⭕ {ph.analysis.score}</div>}
            </button>
          ))}
        </div>
      )}
      {o.photos.length > 6 && <button onClick={() => setAllPh(x => !x)} style={{ ...ghostBtn, width: '100%', marginTop: 8 }}>{allPh ? 'Réduire' : `Voir toutes mes photos (${o.photos.length})`}</button>}

      <Section a="Mensurations" right="+ Noter" onRight={() => setMOpen(true)} />
      <MeasureLine label="Tour de taille" points={o.measures.filter(m => m['taille'] != null).map(m => ({ date: String(m['date']), v: Number(m['taille']) }))} />
      <div style={{ ...card }}>
        {o.measures.length ? (() => {
          const first = o.measures[0]!, last = o.measures[o.measures.length - 1]!;
          return ['taille', 'epaules', 'hanches', 'poitrine', 'bras', 'cuisse'].filter(k => last[k] != null).map(k => {
            const d = Number(last[k]) - Number(first[k] ?? last[k]);
            return <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: `1px solid ${F.line}`, fontSize: 14.5 }}><span style={{ textTransform: 'capitalize', fontWeight: 700 }}>{k === 'epaules' ? 'épaules' : k}</span><span><b>{last[k]} cm</b> {d !== 0 && <span style={{ color: (k === 'bras' || k === 'epaules' || k === 'poitrine') === d > 0 ? F.green : F.accent, fontWeight: 680, fontSize: 13 }}>{d > 0 ? '+' : ''}{d.toFixed(1)}</span>}</span></div>;
          });
        })() : <div style={{ color: F.muted, fontSize: 14 }}>Le tour de taille dit souvent mieux la vérité que la balance (le muscle pèse lourd). Note-le toutes les 2 semaines.</div>}
      </div>
      </>}

      <Sheet open={!!adapted} onClose={() => setAdapted(null)} title={<Title a="Ta séance" b="sur mesure" size={24} />}>
        {adapted && <><div style={{ ...card, fontSize: 14.5, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{adapted.text}</div>
          <div style={{ fontSize: 13, color: F.muted, marginTop: 10 }}>📅 {adapted.date.slice(8)}/{adapted.date.slice(5, 7)} · déjà dans ton onglet Sport{o.uid === 'kouider' ? ' et ton agenda' : ''}.</div></>}
      </Sheet>
      <Sheet open={mOpen} onClose={() => setMOpen(false)} title="Mensurations">
        <div style={{ fontSize: 13.5, color: F.muted, marginBottom: 10 }}>Mètre ruban, le matin, sans serrer. Taille = au niveau du nombril.</div>
        {['taille', 'epaules', 'hanches', 'poitrine', 'bras', 'cuisse'].map(k => <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}><span style={{ width: 80, flexShrink: 0, fontWeight: 700, textTransform: 'capitalize' }}>{k === 'epaules' ? 'épaules' : k}</span><input inputMode="decimal" placeholder="cm" value={m[k] ?? ''} onChange={e => setM({ ...m, [k]: e.target.value })} style={input} /></label>)}
        <button disabled={busy || !Object.values(m).some(v => Number(v.replace(',', '.')) > 10)} onClick={async () => { setBusy(true); try { onO(await forme.log('measures', { measures: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.replace(',', '.'))])) })); setM({}); setMOpen(false); toast('📏 Mensurations notées'); } catch (e) { toast(errText(e)); } finally { setBusy(false); } }} style={{ ...btn, width: '100%', marginTop: 8, opacity: busy || !Object.values(m).some(v => Number(v.replace(',', '.')) > 10) ? 0.5 : 1 }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </Sheet>
      <Sheet open={!!view} onClose={() => setView(null)} title={<Title a="Avant /" b="maintenant" size={24} />}>
        {view && <Compare photo={view.photo} before={(view.a.vs ? o.photos.find(x => x.id === view.a.vs) : null) ?? beforeOf(view.photo)} a={view.a} photos={o.photos} onPickBefore={pickBefore} picking={picking} onRetake={() => { setRetake({ id: view.photo.id, pose: view.photo.pose, vs: view.a.vs ?? '' }); setView(null); setCam(true); }} onReanalyze={async () => { setBusy(true); try { const r = await forme.analyze(view.photo.id); setView({ ...view, a: r.analysis }); onO(await forme.overview()); } catch (e) { toast(errText(e)); } finally { setBusy(false); } }} />}
      </Sheet>
      {cam && <Camera ghost={retake ? (o.photos.find(x => x.id === retake.vs) ?? o.photos.find(x => x.id === retake.id))?.url ?? null : lastOf(pose)?.url ?? null} onShot={shot} onClose={() => { setCam(false); setRetake(null); }} />}
    </div>
  );
}
