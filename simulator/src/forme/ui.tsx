import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { trPair } from './i18n.ts';

// Kit visuel FORME — 31/10 : refait au style de l'appli « Library » que Kouider a montrée (TikTok physio_tip) :
// fond clair lavande, tuiles grises-lavande, images d'exercices sur fond clair, muscles en rouge, bouton bleu, police système iPhone.
export const F = {
  bg: 'var(--f-bg)', bg2: 'var(--f-bg2)', card: 'var(--f-card)', tile: 'var(--f-tile)', ink: 'var(--f-ink)', dark: 'var(--f-dark)', dark2: 'var(--f-dark2)',
  muted: 'var(--f-muted)', line: 'var(--f-line)', accent: '#ff5a1f', accent2: '#ff2d6f', soft: 'var(--f-soft)',
  green: '#12b76a', blue: '#3d6bff', violet: '#8b5cf6', gold: '#f59e0b', red: '#f04438',
  sans: '"Geist", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif',
  serif: '"Geist", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Noto Naskh Arabic", sans-serif',
  mono: '"Geist Mono", ui-monospace, "SF Mono", monospace',
  grad: 'linear-gradient(135deg, #ff7a1a 0%, #ff2d55 100%)',
};

// v4 (16/11) : cartes en verre fumé avec liseré (sombre) / blanches à filet (clair), coins 22 px
export const card: CSSProperties = { background: F.card, borderRadius: 22, padding: 16, border: '1px solid var(--f-line)', backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0))', boxShadow: '0 1px 0 rgba(255,255,255,0.05) inset, 0 12px 30px -20px rgba(var(--f-shadow-rgb),0.5)' };
export const darkCard: CSSProperties = { background: 'radial-gradient(120% 90% at 100% 0%, rgba(255,122,26,0.35), transparent 55%), radial-gradient(110% 90% at 0% 100%, rgba(255,45,85,0.3), transparent 60%), linear-gradient(160deg, #1d1715, #0b0909)', color: '#fff', borderRadius: 26, padding: 18, border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 20px 40px -20px rgba(0,0,0,0.6)' };

export function Title({ a, b, size = 28, sub }: { a: string; b?: string; size?: number; sub?: string }) {
  [a, b] = trPair(a, b);
  b = b?.replace(/ ([?!:])/g, '\u00a0$1');   // jamais un « ? » seul à la ligne
  return (
    <div style={{ margin: '4px 0 14px' }}>
      <div style={{ fontSize: size + 4, fontWeight: 650, letterSpacing: '-0.045em', lineHeight: 1.02, color: F.ink }}>
        {a}{b && <> <span style={{ color: F.ink }}>{b}</span></>}
      </div>
      {sub && <div style={{ fontSize: 14, color: F.muted, marginTop: 6, lineHeight: 1.4 }}>{sub}</div>}
    </div>
  );
}

export const Kicker = ({ children, color = F.muted }: { children: ReactNode; color?: string }) =>
  <div style={{ fontFamily: F.mono, fontSize: 11, fontWeight: 500, letterSpacing: '0.09em', textTransform: 'uppercase', color }}>{children}</div>;

export function Section({ a, b, right, onRight }: { a: string; b?: string; right?: string; onRight?: () => void }) {
  [a, b] = trPair(a, b);
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '22px 2px 10px' }}>
      <div style={{ fontSize: 20, fontWeight: 650, letterSpacing: '-0.035em' }}>{a}{b && <> <span>{b}</span></>}</div>
      {right && <button onClick={onRight} style={{ ...ghostBtn, padding: '4px 0', color: F.accent, fontSize: 13, fontWeight: 700, background: 'none', border: 'none' }}>{right}</button>}
    </div>
  );
}

export const btn: CSSProperties = { background: F.grad, color: '#fff', border: 'none', borderRadius: 16, padding: '14px 20px', fontSize: 15.5, fontWeight: 650, letterSpacing: '-0.015em', fontFamily: F.sans, cursor: 'pointer', boxShadow: '0 1px 0 rgba(255,255,255,0.3) inset, 0 12px 26px -12px rgba(255,74,40,0.75)' };
export const darkBtn: CSSProperties = { ...btn, background: F.ink, color: 'var(--f-bg)', boxShadow: '0 10px 22px -12px rgba(var(--f-shadow-rgb),0.5)' };
/** Nombre écrit à la française : 73,5 et jamais 73.5 */
export const dec = (n: number | string | null | undefined) => String(n ?? '').replace('.', ',');
export const ghostBtn: CSSProperties = { background: 'var(--f-card)', color: F.ink, border: `1px solid ${F.line}`, borderRadius: 14, padding: '11px 16px', fontSize: 14, fontWeight: 600, fontFamily: F.sans, cursor: 'pointer' };
export const input: CSSProperties = { width: '100%', boxSizing: 'border-box', background: 'var(--f-card)', border: `1px solid ${F.line}`, borderRadius: 14, padding: '13px 14px', fontSize: 16, fontFamily: F.sans, color: F.ink, outline: 'none' };

export function Ring({ value, max, size = 120, stroke = 11, color = F.accent, track = 'rgba(255,255,255,0.1)', children }: { value: number; max: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, pct = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct) }} transition={{ duration: 1, ease: 'easeOut' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>{children}</div>
    </div>
  );
}

export function Bar({ value, max, color = F.accent, h = 6, track = 'rgba(255,255,255,0.12)' }: { value: number; max: number; color?: string; h?: number; track?: string }) {
  return (
    <div style={{ height: h, background: track, borderRadius: h, overflow: 'hidden' }}>
      <motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, max ? value / max * 100 : 0)}%` }} transition={{ duration: 0.8 }} style={{ height: '100%', background: color, borderRadius: h }} />
    </div>
  );
}

export function Chip({ on, children, onClick, color = F.accent }: { on?: boolean; children: ReactNode; onClick?: () => void; color?: string }) {
  return <button onClick={onClick} style={{ flexShrink: 0, padding: '9px 14px', borderRadius: 12, border: `1px solid ${on ? 'transparent' : F.line}`, background: on ? (color === F.accent ? F.grad : color) : 'var(--f-card)', color: on ? '#fff' : F.ink, fontWeight: 600, fontSize: 13.5, letterSpacing: '-0.01em', fontFamily: F.sans, cursor: 'pointer', whiteSpace: 'nowrap', boxShadow: on ? '0 8px 18px -10px rgba(255,74,40,0.7)' : 'none' }}>{children}</button>;
}

/** « mardi 15 décembre » → « Mardi 15 décembre » (la 1re lettre seulement, pas chaque mot). */
/** « DOS B · MILIEU DU DOS » → « Dos B · Milieu du dos » (un titre tout en majuscules crie) */
export const calm = (s: string) => /[a-zà-ÿ]/.test(s) ? s : s.toLowerCase().replace(/(^[^a-zà-ÿ]*|· )([a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toUpperCase()).replace(/ ([a-z])(?= |$)/g, (m, l: string) => (l === 'a' || l === 'y' ? m : ` ${l.toUpperCase()}`));
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Sheet({ open, onClose, children, title, z = 50 }: { open: boolean; onClose: () => void; children: ReactNode; title?: ReactNode; z?: number }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', zIndex: Math.max(z, 40) + 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            onClick={e => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', background: F.bg, border: `1px solid ${F.line}`, borderBottom: 'none', borderRadius: '28px 28px 0 0', padding: '10px 18px calc(28px + env(safe-area-inset-bottom))', fontFamily: F.sans, color: F.ink, boxSizing: 'border-box' }}>
            <div style={{ width: 42, height: 5, borderRadius: 3, background: 'rgba(var(--f-ink-rgb),0.18)', margin: '0 auto 12px' }} />
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>{typeof title === 'string' ? <Title a={title} size={24} /> : title}</div>
              <button onClick={onClose} aria-label="Fermer" style={{ ...ghostBtn, width: 40, height: 40, padding: 0, borderRadius: 20, flexShrink: 0 }}>✕</button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function Toast({ text }: { text: string | null }) {
  return createPortal(
    <AnimatePresence>
      {text && <motion.div key={text} initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -40, opacity: 0 }}
        style={{ position: 'fixed', top: 'calc(14px + env(safe-area-inset-top))', left: '50%', transform: 'translateX(-50%)', zIndex: 80, background: F.dark, color: '#fff', padding: '12px 18px', borderRadius: 16, fontWeight: 700, fontSize: 14, fontFamily: F.sans, boxShadow: '0 10px 30px rgba(0,0,0,0.25)', maxWidth: '86vw', textAlign: 'center' }}>{text}</motion.div>}
    </AnimatePresence>,
    document.body,
  );
}

export function Img({ src, style, alt = '', fallback = '🛒' }: { src?: string | null; style?: CSSProperties; alt?: string; fallback?: ReactNode }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return src && !bad ? <img src={src} alt={alt} loading="lazy" draggable={false} onError={() => setBad(true)} style={{ objectFit: 'cover', display: 'block', background: F.bg2, ...style }} />
    : <div style={{ background: `linear-gradient(135deg, ${F.soft}, ${F.bg2})`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, ...style }}>{fallback}</div>;
}

export const Spinner = ({ size = 22, color = F.accent }: { size?: number; color?: string }) =>
  <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }} style={{ width: size, height: size, borderRadius: '50%', border: `3px solid ${color}33`, borderTopColor: color }} />;

export const Stat = ({ v, l, color = F.ink }: { v: ReactNode; l: string; color?: string }) =>
  <div style={{ ...card, padding: '12px 12px', flex: 1, minWidth: 0 }}><div style={{ fontSize: 22, fontWeight: 680, color, letterSpacing: '-0.02em' }}>{v}</div><div style={{ fontSize: 12, color: F.muted, fontWeight: 600, marginTop: 2 }}>{l}</div></div>;

/** Courbe SVG sans librairie. 09/11 : tactile (doigt posé = valeur + date), moyenne en pointillés, mini / moy. / maxi sous la courbe,
 *  prévision en pointillés jusqu'à l'objectif (forecast), dégradé à la bonne couleur (avant : toutes les courbes prenaient celui de la 1re). */
export function LineChart({ points, h = 150, color = F.accent, unit = 'kg', goal, stats = true, digits, forecast, trend }: { points: Array<{ x: string; y: number }>; h?: number; color?: string; unit?: string; goal?: number; stats?: boolean; digits?: number; forecast?: { x: string; y: number } | null; trend?: Array<{ x: string; y: number }> }) {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ref = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  if (points.length < 2) return <div style={{ height: h, display: 'flex', alignItems: 'center', justifyContent: 'center', color: F.muted, fontSize: 14, textAlign: 'center' }}>{points.length ? `${points[0]!.y} ${unit} — la courbe apparaît dès la 2e mesure` : 'Pas encore de mesure'}</div>;
  const W = 320, pad = 26;
  const vals = points.map(p => p.y);
  const lo = Math.min(...vals), hi = Math.max(...vals), avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const dg = digits ?? (hi >= 1000 ? 0 : hi - lo < 20 && vals.some(v => v % 1 !== 0) ? 1 : 0);
  const fmtV = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: dg, minimumFractionDigits: 0 });
  const fmtD = (x: string) => x.slice(5).split('-').reverse().join('/');
  const tr = trend && trend.length === points.length ? trend : null;   // 13/11 : vraies pesées (points) + tendance (ligne) comme Happy Scale
  const ys = vals.concat(goal != null ? [goal] : [], tr ? tr.map(t => t.y) : []);
  const span = Math.max(...ys) - Math.min(...ys) || 1;
  const min = Math.min(...ys) - span * 0.08, max = Math.max(...ys) + span * 0.08;
  // Avec une prévision, la courbe réelle prend ~72 % de la largeur et les pointillés filent jusqu'à l'objectif.
  const realW = forecast ? (W - pad * 2) * 0.72 : W - pad * 2;
  const X = (i: number) => pad + i * realW / (points.length - 1), Y = (v: number) => 12 + (h - 34) * (1 - (v - min) / (max - min));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const last = points.length - 1;
  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return;
    const x = (clientX - r.left) / r.width * W;
    setSel(Math.max(0, Math.min(last, Math.round((x - pad) / (realW / last)))));
  };
  const s = sel != null ? points[sel]! : null;
  const tipX = s ? Math.max(46, Math.min(W - 46, X(sel!))) : 0;
  return (
    <div>
      <svg ref={ref} viewBox={`0 0 ${W} ${h}`} style={{ width: '100%', height: h, touchAction: 'pan-y', userSelect: 'none', WebkitUserSelect: 'none' }}
        onPointerDown={e => pick(e.clientX)} onPointerMove={e => { if (e.pointerType === 'mouse' && e.buttons === 0) return; pick(e.clientX); }}
        onPointerUp={e => { if (e.pointerType !== 'mouse') window.setTimeout(() => setSel(null), 2200); }} onPointerLeave={e => { if (e.pointerType === 'mouse') setSel(null); }}>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.25" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        {goal != null && <><line x1={pad} x2={W - pad} y1={Y(goal)} y2={Y(goal)} stroke={F.green} strokeDasharray="4 4" /><text x={forecast ? pad : W - pad} y={Y(goal) - 4} fontSize="10" textAnchor={forecast ? 'start' : 'end'} fill={F.green} fontWeight="700">objectif {goal}</text></>}
        {goal == null && points.length >= 4 && <><line x1={pad} x2={W - pad} y1={Y(avg)} y2={Y(avg)} stroke={color} strokeOpacity="0.45" strokeDasharray="2 5" /><text x={W - pad} y={Y(avg) - 4} fontSize="9.5" textAnchor="end" fill={F.muted} fontWeight="600">moy. {fmtV(avg)}</text></>}
        <path d={`${d} L${X(last)},${h - 22} L${X(0)},${h - 22} Z`} fill={`url(#${gid})`} />
        <motion.path d={d} fill="none" stroke={color} strokeWidth={tr ? 1.6 : 3} strokeOpacity={tr ? 0.55 : 1} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1 }} />
        {tr && <path d={tr.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ')} fill="none" stroke={F.green} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
        {forecast && <>
          <line x1={X(last)} y1={Y(points[last]!.y)} x2={W - pad} y2={Y(forecast.y)} stroke={color} strokeWidth="2.2" strokeDasharray="3 5" strokeLinecap="round" />
          <circle cx={W - pad} cy={Y(forecast.y)} r="5" fill="#fff" stroke={F.green} strokeWidth="2.4" />
          <text x={W - pad} y={h - 6} fontSize="10" fill={F.green} fontWeight="700" textAnchor="end">{fmtD(forecast.x)} 🎯</text>
        </>}
        {points.length <= 45 && points.map((p, i) => <circle key={i} cx={X(i)} cy={Y(p.y)} r={i === last ? 5 : points.length > 20 ? 2 : 3} fill={i === last ? color : '#fff'} stroke={color} strokeWidth={points.length > 20 ? 1.4 : 2} />)}
        <text x={X(0)} y={h - 6} fontSize="10" fill={F.muted}>{fmtD(points[0]!.x)}</text>
        <text x={X(last)} y={h - 6} fontSize="10" fill={F.muted} textAnchor={forecast ? 'middle' : 'end'}>{fmtD(points[last]!.x)}</text>
        {s && <g pointerEvents="none">
          <line x1={X(sel!)} x2={X(sel!)} y1={10} y2={h - 22} stroke={F.ink} strokeOpacity="0.25" />
          <circle cx={X(sel!)} cy={Y(s.y)} r="6.5" fill={color} stroke="#fff" strokeWidth="2.5" />
          <rect x={tipX - 44} y={Y(s.y) > 52 ? Y(s.y) - 44 : Y(s.y) + 12} width="88" height="32" rx="9" fill={F.dark} />
          <text x={tipX} y={(Y(s.y) > 52 ? Y(s.y) - 44 : Y(s.y) + 12) + 14} fontSize="12" fontWeight="800" fill="#fff" textAnchor="middle">{fmtV(s.y)} {unit}</text>
          <text x={tipX} y={(Y(s.y) > 52 ? Y(s.y) - 44 : Y(s.y) + 12) + 26} fontSize="9.5" fill="rgba(255,255,255,0.72)" textAnchor="middle">{fmtD(s.x)}</text>
        </g>}
      </svg>
      {tr && <div style={{ display: 'flex', gap: 14, justifyContent: 'center', fontSize: 11.5, color: F.muted, marginTop: 2 }}><span><span style={{ color }}>●</span> tes pesées</span><span><span style={{ color: F.green, fontWeight: 740 }}>━</span> tendance (vrai gras perdu)</span></div>}
      {stats && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6, margin: '6px 0 10px' }}>
        {([['Dernier', vals[last]!, color], ['Moyenne', avg, F.ink], ['Mini', lo, F.ink], ['Maxi', hi, F.ink]] as const).map(([l, v, c]) =>
          <div key={l} style={{ background: F.bg, borderRadius: 10, padding: '6px 4px', textAlign: 'center' }}><div style={{ fontSize: 14.5, fontWeight: 680, color: c, letterSpacing: '-0.01em' }}>{fmtV(v)}</div><div style={{ fontSize: 11, color: F.muted, fontWeight: 600 }}>{l}</div></div>)}
      </div>}
    </div>
  );
}

/** Chargement raté : on le dit, avec un bouton (jamais « rien de noté » ni un chargement sans fin). */
export const Retry = ({ onRetry, text = 'Impossible de charger pour le moment.' }: { onRetry: () => void; text?: string }) => (
  <div role="alert" style={{ padding: '22px 12px', textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>
    <div style={{ fontSize: 14, color: F.muted, lineHeight: 1.45 }}>{text}</div>
    <button onClick={onRetry} style={{ ...ghostBtn, minHeight: 44 }}>Réessayer</button>
  </div>
);

/** 03/12 « FORME pro » : sélecteur segmenté façon iOS (sous-onglets d'un écran), choix gardé par clé. */
export function Seg<T extends string>({ value, onChange, items, sticky = true }: { value: T; onChange: (v: T) => void; items: Array<[T, string]>; sticky?: boolean }) {
  return (
    <div style={{ position: sticky ? 'sticky' : 'static', top: 'calc(env(safe-area-inset-top) + 66px)', zIndex: 19, margin: '12px 0 2px', padding: 3, borderRadius: 14, display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, gap: 2, background: 'color-mix(in srgb, var(--f-bg2) 92%, transparent)', backdropFilter: 'blur(18px) saturate(1.6)', WebkitBackdropFilter: 'blur(18px) saturate(1.6)', border: `1px solid ${F.line}` }}>
      {items.map(([v, l]) => {
        const on = v === value;
        return <button key={v} onClick={() => { try { navigator.vibrate?.(6); } catch { /* */ } onChange(v); }} aria-pressed={on} style={{ border: 'none', borderRadius: 11, minHeight: 40, padding: '8px 0', fontSize: 13.5, fontWeight: on ? 640 : 540, letterSpacing: '-0.01em', cursor: 'pointer', fontFamily: F.sans, background: on ? 'var(--f-card)' : 'transparent', color: on ? F.ink : F.muted, boxShadow: on ? '0 1px 0 rgba(255,255,255,0.06) inset, 0 4px 12px -6px rgba(var(--f-shadow-rgb),0.6)' : 'none', transition: 'background .18s, color .18s' }}>{l}</button>;
      })}
    </div>
  );
}
export function useStored<T extends string>(key: string, def: T, ok: readonly T[]): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const s = localStorage.getItem(key) as T | null; return s && ok.includes(s) ? s : def; } catch { return def; } });
  return [v, (n: T) => { setV(n); try { localStorage.setItem(key, n); } catch { /* */ } }];
}

/** 04/12 « FORME pro » : l'explication ne s'affiche plus en phrase sous le chiffre — petite icône (i), le texte s'ouvre au toucher. */
export function Info({ text, light }: { text: ReactNode; light?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: 'relative', display: 'inline-flex', verticalAlign: 'middle' }}>
      <button onClick={e => { e.stopPropagation(); setOpen(o => !o); }} aria-label="Explication" style={{ width: 18, height: 18, borderRadius: 9, border: `1.3px solid ${light ? 'rgba(255,255,255,0.55)' : F.muted}`, background: 'none', color: light ? 'rgba(255,255,255,0.75)' : F.muted, fontSize: 11, fontWeight: 700, fontStyle: 'italic', fontFamily: 'Georgia, serif', lineHeight: 1, padding: 0, cursor: 'pointer', marginInlineStart: 6 }}>i</button>
      {open && <span onClick={e => { e.stopPropagation(); setOpen(false); }} style={{ position: 'absolute', top: 24, insetInlineStart: -8, zIndex: 40, width: 'min(270px, 76vw)', background: F.dark, color: '#fff', borderRadius: 12, padding: '10px 12px', fontSize: 12.5, fontWeight: 500, lineHeight: 1.4, boxShadow: '0 14px 30px -10px rgba(0,0,0,0.6)', textAlign: 'start', whiteSpace: 'normal' }}>{text}</span>}
    </span>
  );
}

/** 04/12 : un seul bouton « Plus d'options » au lieu de 7 blocs empilés. */
export function More({ label = "Plus d'options", children }: { label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 14 }}>
      <button onClick={() => setOpen(o => !o)} style={{ ...ghostBtn, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: F.muted }}>
        <span style={{ fontSize: 18, lineHeight: 1, letterSpacing: 1 }}>⋯</span>{open ? 'Moins d\'options' : label}
      </button>
      {open && <div>{children}</div>}
    </div>
  );
}
