// 27/12/2026 — « MON ANNÉE » : son année de sport en cartes plein écran (on touche à droite pour avancer, à gauche pour revenir,
// on garde le doigt pour mettre en pause), puis une image à partager. Chiffres : /api/forme/annee (sport seulement).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, animate, useReducedMotion } from 'framer-motion';
import { get, errText, vibrate } from './api.ts';
import { F, card, btn, ghostBtn, Spinner, Chip } from './ui.tsx';

interface Year {
  an: number; depuis: string | null; seances: number; series: number; tonnes: number; mois: Array<{ m: string; seances: number; tonnes: number }>;
  progres: Array<{ name: string; de: number; a: number; unit: string }>; poids: { de: number; a: number; d1: string; d2: string } | null;
  pas: number | null; sommeil: number | null; nuits: number; topExo: { name: string; series: number } | null; topSeance: { date: string; label: string | null; tonnes: number } | null; jours: number;
}
const nf = (x: number, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d });
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const month = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' }).replace('.', '');
const CLIO_T = 1.1;   // une Clio pèse environ 1,1 tonne à vide

/** Du 20 décembre au 31 janvier : l'année qui se termine (ou vient de se terminer). Le reste du temps : rien. */
export function yearInSeason(now = new Date()): number | null {
  const m = now.getMonth(), d = now.getDate();
  return m === 11 && d >= 20 ? now.getFullYear() : m === 0 ? now.getFullYear() - 1 : null;
}

function Count({ to, digits = 0, still }: { to: number; digits?: number; still: boolean }) {
  const [v, setV] = useState(still ? to : 0);
  useEffect(() => { if (still) { setV(to); return; } const c = animate(0, to, { duration: 1.3, ease: [0.16, 0.84, 0.3, 1], onUpdate: setV }); return () => c.stop(); }, [to, still]);
  return <>{nf(v, digits)}</>;
}
const Big = ({ children, unit }: { children: ReactNode; unit?: string }) => (
  <div style={{ fontSize: 'clamp(76px, 25vw, 118px)', fontWeight: 720, letterSpacing: '-0.065em', lineHeight: 0.95, fontVariantNumeric: 'tabular-nums' }}>{children}{unit && <span style={{ fontSize: '0.3em', letterSpacing: '-0.03em', marginLeft: 8, opacity: 0.75 }}>{unit}</span>}</div>
);
const Lead = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 21, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.25, marginBottom: 14, opacity: 0.92 }}>{children}</div>;
const Note = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 16.5, lineHeight: 1.45, marginTop: 18, opacity: 0.85, maxWidth: 360 }}>{children}</div>;

interface Slide { id: string; bg: string; body: ReactNode }
function slides(y: Year, still: boolean): Slide[] {
  const out: Slide[] = [], max = Math.max(1, ...y.mois.map(m => m.seances)), up = { initial: still ? false as const : { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 } };
  out.push({ id: 'intro', bg: 'linear-gradient(160deg, #ff7a1a, #ff2d55 70%, #b3134f)', body: <>
    <Lead>Ton année</Lead><Big>{y.an}</Big>
    <Note>{y.depuis && y.depuis > `${y.an}-01-10` ? `Tout ce que tu as noté depuis le ${day(y.depuis)}, soit ${y.jours} jours.` : 'Tout ce que tu as noté depuis janvier.'}</Note></> });
  if (y.seances) out.push({ id: 'seances', bg: 'linear-gradient(165deg, #17131f, #3a1420 60%, #7a1f2c)', body: <>
    <Lead>Tu es allé t'entraîner</Lead><Big unit="fois"><Count to={y.seances} still={still} /></Big>
    {y.mois.length > 1 && <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 150, marginTop: 34 }}>{y.mois.map((m, i) => (
      <div key={m.m} style={{ flex: 1, maxWidth: 64, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
        <span style={{ fontSize: 15, fontWeight: 650, marginBottom: 6 }}>{m.seances}</span>
        <motion.div initial={still ? false : { height: 0 }} animate={{ height: Math.max(4, m.seances / max * 100) }} transition={{ duration: 0.8, delay: 0.25 + i * 0.08 }} style={{ width: '100%', borderRadius: 10, background: F.grad }} />
        <span style={{ fontSize: 13, opacity: 0.75, marginTop: 7 }}>{month(m.m)}</span>
      </div>))}</div>}
    {y.series > 0 && <Note>{nf(y.series)} séries notées{y.topExo ? <>. Ton exercice le plus fait : <b>{y.topExo.name}</b>, {y.topExo.series} séries.</> : '.'}</Note>}</> });
  if (y.tonnes >= 1) out.push({ id: 'tonnes', bg: 'linear-gradient(160deg, #0d1b3d, #1d3fae 65%, #3d6bff)', body: <>
    <Lead>Tu as soulevé</Lead><Big unit="tonnes"><Count to={y.tonnes} still={still} /></Big>
    <Note>{y.tonnes >= CLIO_T * 2 ? `C'est le poids d'environ ${nf(y.tonnes / CLIO_T)} Clio.` : ''}{y.topSeance ? ` Ta plus grosse séance : ${nf(y.topSeance.tonnes, 1)} tonnes, le ${day(y.topSeance.date)}.` : ''}</Note></> });
  if (y.poids && Math.abs(y.poids.a - y.poids.de) >= 0.5) out.push({ id: 'poids', bg: 'linear-gradient(160deg, #06251a, #0b6b45 65%, #12b76a)', body: <>
    <Lead>Sur la balance</Lead><Big unit="kg">{y.poids.a < y.poids.de ? '−' : '+'}<Count to={Math.abs(y.poids.a - y.poids.de)} digits={1} still={still} /></Big>
    <Note>De {nf(y.poids.de, 1)} kg le {day(y.poids.d1)} à {nf(y.poids.a, 1)} kg le {day(y.poids.d2)}.</Note></> });
  if (y.progres.length) out.push({ id: 'progres', bg: 'linear-gradient(160deg, #1c0f33, #4c2a9c 65%, #8b5cf6)', body: <>
    <Lead>Tu es plus fort</Lead>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>{y.progres.map((p, i) => (
      <motion.div key={p.name} {...up} transition={{ delay: 0.15 + i * 0.16 }} style={{ background: 'rgba(255,255,255,0.12)', borderRadius: 20, padding: '15px 17px' }}>
        <div style={{ fontSize: 15.5, fontWeight: 560, lineHeight: 1.3 }}>{p.name}</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 9, marginTop: 5, fontVariantNumeric: 'tabular-nums' }}><span style={{ fontSize: 19, opacity: 0.7 }}>{nf(p.de, 1)}</span><span style={{ opacity: 0.6 }}>→</span><span style={{ fontSize: 33, fontWeight: 700, letterSpacing: '-0.045em' }}>{nf(p.a, 1)} {p.unit}</span></div>
      </motion.div>))}</div></> });
  if (y.pas || y.sommeil) out.push({ id: 'jours', bg: 'linear-gradient(165deg, #10141f, #123c46 60%, #0e7c86)', body: <>
    <Lead>{y.pas ? 'Chaque jour, tu as marché' : 'Chaque nuit, tu as dormi'}</Lead>
    {y.pas ? <Big><span style={{ fontSize: '0.78em' }}><Count to={Math.round(y.pas / 100) * 100} still={still} /></span></Big> : <Big unit="h"><Count to={y.sommeil!} digits={1} still={still} /></Big>}
    <Note>{y.pas ? 'pas en moyenne.' : `en moyenne, sur ${y.nuits} nuits mesurées.`}{y.pas && y.sommeil ? ` Et ${nf(y.sommeil, 1)} h de sommeil par nuit, sur ${y.nuits} nuits mesurées.` : ''}</Note></> });
  return out;
}

/** Image 1080×1920 (format story). Le poids n'y est que s'il le demande. */
function shareImage(y: Year, withWeight: boolean): Promise<Blob | null> {
  const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, font = (w: number, s: number) => { g.font = `${w} ${s}px Geist, -apple-system, "SF Pro Display", sans-serif`; };
  const bg = g.createLinearGradient(0, 0, W * 0.6, H); bg.addColorStop(0, '#ff7a1a'); bg.addColorStop(0.42, '#ff2d55'); bg.addColorStop(1, '#3a0f2a'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; font(650, 54); g.fillText('Mon année de sport', 90, 250); font(760, 270); g.fillText(String(y.an), 76, 490);
  const rows: Array<[string, string]> = [];
  if (y.seances) rows.push([nf(y.seances), y.seances > 1 ? 'séances' : 'séance']);
  if (y.tonnes >= 1) rows.push([`${nf(y.tonnes)} t`, 'soulevées']);
  if (y.pas) rows.push([nf(Math.round(y.pas / 100) * 100), 'pas par jour']);
  if (withWeight && y.poids && Math.abs(y.poids.a - y.poids.de) >= 0.5) rows.push([`${y.poids.a < y.poids.de ? '−' : '+'}${nf(Math.abs(y.poids.a - y.poids.de), 1)} kg`, 'sur la balance']);
  const p = y.progres[0]; if (p) rows.push([`${nf(p.de, 1)} → ${nf(p.a, 1)} ${p.unit}`, p.name]);
  rows.forEach(([v, l], i) => {
    const Y = 660 + i * 212;
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(90, Y - 34, W - 180, 2);
    g.fillStyle = '#fff'; font(720, 104); g.fillText(v, 86, Y + 80); g.fillStyle = 'rgba(255,255,255,0.86)'; font(520, 40);
    let t = l; while (t.length > 4 && g.measureText(t).width > W - 180) t = `${t.slice(0, -2).trimEnd()}…`;
    g.fillText(t, 90, Y + 140);
  });
  g.fillStyle = 'rgba(255,255,255,0.9)'; font(700, 44); g.fillText('FORME', 90, H - 110);
  if (y.depuis && y.depuis > `${y.an}-01-10`) { g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,0.75)'; font(500, 34); g.fillText(`depuis le ${day(y.depuis)}`, W - 90, H - 110); }
  return new Promise(r => c.toBlob(r, 'image/png'));
}

const SLIDE_MS = 6500;
function Viewer({ y, onClose, toast }: { y: Year; onClose: () => void; toast: (t: string) => void }) {
  const still = !!useReducedMotion(), list = slides(y, still), total = list.length + 1;
  const [i, setI] = useState(0), [hold, setHold] = useState(false), [weight, setWeight] = useState(false), [busy, setBusy] = useState(false);
  const [img, setImg] = useState<{ url: string; file: File } | null>(null), down = useRef(0), left = useRef(SLIDE_MS), last = i === total - 1;
  const step = useCallback((d: number) => { vibrate(6); left.current = SLIDE_MS; setI(x => Math.max(0, Math.min(total - 1, x + d))); }, [total]);
  useEffect(() => {   // avance seule ; le doigt posé met en pause et reprend où elle en était
    if (last || hold || still) return;
    const t0 = Date.now(), t = setTimeout(() => step(1), left.current);
    return () => { clearTimeout(t); left.current = Math.max(400, left.current - (Date.now() - t0)); };
  }, [i, hold, last, still, step]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); };
    const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; window.addEventListener('keydown', k);
    return () => { document.body.style.overflow = o; window.removeEventListener('keydown', k); };
  }, [onClose, step]);
  useEffect(() => {   // image prête AVANT le toucher : l'iPhone refuse le partage si on la fabrique après
    if (!last) return; let url = '', on = true;
    void shareImage(y, weight).then(b => { if (!b || !on) return; url = URL.createObjectURL(b); setImg({ url, file: new File([b], `mon-annee-${y.an}.png`, { type: 'image/png' }) }); });
    return () => { on = false; if (url) URL.revokeObjectURL(url); };
  }, [last, weight, y]);
  const share = async () => {
    if (!img || busy) return; setBusy(true);
    try {
      if (navigator.canShare?.({ files: [img.file] })) await navigator.share({ files: [img.file] });
      else { const a = document.createElement('a'); a.href = img.url; a.download = img.file.name; a.click(); toast('Image enregistrée'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') toast(errText(e)); } finally { setBusy(false); }
  };
  const s = list[i];
  return createPortal(
    <motion.div role="dialog" aria-modal="true" aria-label={`Mon année ${y.an}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      style={{ position: 'fixed', inset: 0, zIndex: 1200, background: s?.bg ?? '#120d16', color: '#fff', fontFamily: F.sans, overflow: 'hidden', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}>
      <style>{'@keyframes yearFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}'}</style>
      <div style={{ position: 'absolute', top: 'calc(10px + env(safe-area-inset-top))', left: 14, right: 14, zIndex: 3 }}>
        <div style={{ display: 'flex', gap: 4 }}>{Array.from({ length: total }, (_, k) => (
          <div key={k} style={{ flex: 1, height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.3)', overflow: 'hidden' }}>
            <div key={`${k}-${k === i}`} style={{ height: '100%', background: '#fff', transformOrigin: 'left', transform: k < i || (k === i && (last || still)) ? 'none' : 'scaleX(0)', animation: k === i && !last && !still ? `yearFill ${SLIDE_MS}ms linear forwards` : 'none', animationPlayState: hold ? 'paused' : 'running' }} />
          </div>))}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}><button onClick={onClose} aria-label="Fermer" style={{ width: 44, height: 44, borderRadius: 22, border: 'none', background: 'rgba(0,0,0,0.22)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>
      </div>
      {!last && <>
        {([-1, 1] as const).map(d => (
          <button key={d} aria-label={d < 0 ? 'Carte précédente' : 'Carte suivante'}
            onPointerDown={() => { down.current = Date.now(); setHold(true); }} onPointerUp={() => setHold(false)} onPointerCancel={() => { setHold(false); down.current = 0; }} onPointerLeave={() => setHold(false)}
            onClick={e => { if (e.detail === 0 || Date.now() - down.current < 350) step(d); }}
            style={{ position: 'absolute', top: 0, bottom: 0, [d < 0 ? 'left' : 'right']: 0, width: d < 0 ? '32%' : '68%', zIndex: 2, background: 'none', border: 'none', cursor: 'pointer', touchAction: 'manipulation' }} />
        ))}
        <AnimatePresence mode="wait">
          <motion.div key={s!.id} initial={still ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.28 }}
            style={{ height: '100%', maxWidth: 520, margin: '0 auto', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 'calc(90px + env(safe-area-inset-top)) 28px calc(50px + env(safe-area-inset-bottom))' }}>{s!.body}</motion.div>
        </AnimatePresence>
      </>}
      {last && <div style={{ height: '100%', maxWidth: 520, margin: '0 auto', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 'calc(74px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom))' }}>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center' }}>{img ? <img src={img.url} alt={`Mon année ${y.an} : image à partager`} style={{ maxHeight: '100%', maxWidth: '100%', borderRadius: 22, boxShadow: '0 30px 60px -20px rgba(0,0,0,0.7)' }} /> : <Spinner />}</div>
        {y.poids && <div style={{ display: 'flex', gap: 6 }}><Chip on={!weight} onClick={() => setWeight(false)}>Sans mon poids</Chip><Chip on={weight} onClick={() => setWeight(true)}>Avec mon poids</Chip></div>}
        <button onClick={() => void share()} disabled={!img || busy} style={{ ...btn, width: '100%', opacity: img ? 1 : 0.6 }}>Partager l'image</button>
        <button onClick={() => { left.current = SLIDE_MS; setI(0); }} style={{ ...ghostBtn, width: '100%', background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff' }}>Revoir depuis le début</button>
      </div>}
    </motion.div>, document.body);
}

/** Carte dans Progrès, seulement en saison (20 décembre → 31 janvier). */
export default function YearCard({ toast }: { toast: (t: string) => void }) {
  const an = yearInSeason();
  const [y, setY] = useState<Year | null>(null), [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  if (!an) return null;
  const go = async () => {
    if (busy) return; vibrate(10); setBusy(true);
    try { const d = y ?? await get<Year>(`/api/forme/annee?an=${an}`); setY(d); if (d.seances) setOpen(true); else toast(`Pas encore assez de séances notées en ${an}.`); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  return <>
    <button onClick={() => void go()} style={{ ...card, width: '100%', display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12, border: 'none', backgroundImage: 'linear-gradient(135deg, #ff7a1a, #ff2d55 70%, #b3134f)', color: '#fff', fontFamily: F.sans, textAlign: 'left', cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 20, fontWeight: 680, letterSpacing: '-0.035em' }}>Mon année {an}</span><span style={{ display: 'block', fontSize: 14, lineHeight: 1.35, marginTop: 3, opacity: 0.92 }}>Tes séances, tes kilos et tes progrès, avec une image à partager.</span></span>
      <span style={{ width: 42, height: 42, borderRadius: 21, background: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{busy ? <Spinner size={18} color="#fff" /> : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" /></svg>}</span>
    </button>
    <AnimatePresence>{open && y && <Viewer y={y} onClose={() => setOpen(false)} toast={toast} />}</AnimatePresence>
  </>;
}
