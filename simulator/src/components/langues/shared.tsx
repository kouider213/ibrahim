import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../../services/api.ts';
import { T, tone } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';

export type Lang = 'es' | 'en';
export type Grade = 'again' | 'ok' | 'easy';
/** b = boîte de mémoire (-1 jamais vue, 3 et plus = solide) ; dans = jours avant la prochaine révision selon le bouton. */
export interface CardT { id: string; t: string; fr: string; tip?: string; ear?: boolean; b?: number; dans?: Record<Grade, number> }
export interface Unit { id: string; title: string; total: number; seen: number; known: number; cards: CardT[] }
export interface Scene { id: string; title: string; hint: string; goals: string[]; fois: number }
export interface Mistake { at: number; said: string; fix: string; fr: string; why: string }
export interface Data {
  streak: number; today: { n: number; fresh: number; talk: number }; week: Array<{ d: string; n: number; ok: boolean }>; session: { due: CardT[]; fresh: CardT[] };
  units: Unit[]; current: string | null; demain: number; dites: number; seen: number; known: number; total: number; canMore: boolean;
  mistakes: Mistake[]; mots: Array<{ w: string; ko: number; card: CardT }>; scenes: Scene[];
}
export const NAME: Record<Lang, string> = { es: 'espagnol', en: 'anglais' };
export const SOLID = 3;
export const post = <R,>(path: string, body: unknown) => apiFetch<R>(`/api/langues/${path}`, { method: 'POST', body: JSON.stringify(body) });
export const s = (n: number) => (n > 1 ? 's' : '');
export const wrap: CSSProperties = { whiteSpace: 'normal', overflowWrap: 'anywhere' };

/** Plein écran : pendant une leçon ou une conversation, rien d'autre à l'écran. */
export function Focus({ title, sub, progress, onClose, right, children, footer }: { title?: ReactNode; sub?: ReactNode; progress?: number; onClose: () => void; right?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return createPortal(
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'var(--dz-bg)', color: T.text, fontFamily: T.font, display: 'flex', flexDirection: 'column', paddingTop: 'env(safe-area-inset-top, 0px)', animation: 'dzFade .2s ease both' }}>
      <div style={{ width: '100%', maxWidth: 620, margin: '0 auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', minHeight: 60, boxSizing: 'border-box', flexShrink: 0 }}>
          <button type="button" aria-label="Fermer" onClick={onClose} style={{ width: 44, height: 44, margin: '0 -8px 0 -8px', borderRadius: 22, border: 'none', background: 'none', color: T.muted, cursor: 'pointer', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={22} stroke={2.2} /></button>
          <div style={{ flex: 1, minWidth: 0 }}>
            {progress != null ? <div role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 8, background: 'rgba(var(--dz-ink-rgb),0.09)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${progress}%`, borderRadius: 8, background: T.accent, transition: 'width .45s cubic-bezier(.16,.84,.3,1)' }} /></div>
              : <><div style={{ fontSize: 16, fontWeight: 640, letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>{sub != null && <div style={{ fontSize: 13, color: T.muted, marginTop: 1 }}>{sub}</div>}</>}
          </div>
          {right}
        </div>
        <div className="dz-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 20px 20px' }}><div style={{ minHeight: '100%', display: 'flex', flexDirection: 'column' }}>{children}</div></div>
        {footer && <div style={{ flexShrink: 0, padding: '12px 16px calc(14px + env(safe-area-inset-bottom, 0px))', borderTop: '1px solid var(--dz-line)' }}>{footer}</div>}
      </div>
    </div>, document.body);
}

/** Gros bouton micro. Pendant l'enregistrement : carré « stop », secondes, onde. */
export function MicBtn({ on, busy, sec, onClick, size = 76, label }: { on: boolean; busy?: boolean; sec?: number; onClick: () => void; size?: number; label: string }) {
  return <button type="button" aria-label={label} disabled={busy} onClick={onClick}
    style={{ width: size, height: size, borderRadius: '50%', border: 'none', cursor: 'pointer', flexShrink: 0, position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', background: on ? T.bad : T.accent, opacity: busy ? 0.6 : 1, boxShadow: on ? `0 0 0 8px ${tone(T.bad, 0.16)}` : '0 0 0 0 transparent', transition: 'box-shadow .25s, background .2s' }}>
    {busy ? <span style={{ display: 'flex', animation: 'dzSpin 1s linear infinite' }}><Icon name="refresh" size={size * 0.34} /></span> : on ? <span style={{ width: size * 0.29, height: size * 0.29, borderRadius: 6, background: '#fff' }} /> : <Icon name="mic" size={size * 0.38} />}
    {on && sec != null && <span className="dz-num" style={{ position: 'absolute', left: '100%', marginLeft: 18, fontSize: 15, fontWeight: 600, color: T.text, whiteSpace: 'nowrap' }}>0:{String(sec).padStart(2, '0')}</span>}
  </button>;
}
/** Bouton rond discret : écouter, lentement, traduire. */
export const Round = ({ icon, label, onClick, on }: { icon: string; label: string; onClick: () => void; on?: boolean }) =>
  <button type="button" onClick={onClick} style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, border: 'none', cursor: 'pointer', background: on ? tone(T.accent, 0.18) : 'rgba(var(--dz-ink-rgb),0.07)', color: T.text, fontFamily: T.font, fontSize: 14, fontWeight: 580, letterSpacing: '-0.01em', display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon name={icon} size={16} />{label}</button>;
/** Où en est une phrase dans sa mémoire : 4 petits traits. */
export function Memo({ b = -1 }: { b?: number }) {
  const n = b < 0 ? 0 : Math.min(4, b + 1), txt = b < 0 ? 'Jamais vue' : b >= SOLID ? 'Solide' : 'En cours';
  return <span role="img" aria-label={txt} title={txt} style={{ display: 'inline-flex', gap: 2.5, flexShrink: 0 }}>{[0, 1, 2, 3].map(i => <span key={i} style={{ width: 4, height: 13, borderRadius: 2, background: i < n ? (b >= SOLID ? T.ok : T.accent) : 'rgba(var(--dz-ink-rgb),0.13)' }} />)}</span>;
}
export const PlayIcon = () => <span style={{ width: 34, height: 34, borderRadius: 17, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(var(--dz-ink-rgb),0.07)', color: T.text }}><Icon name="play" size={14} /></span>;
