// Styles communs du MONTAGE (Studio, Éditeur, Retouche IA, Ma pub) — 02/12 : alignés sur le kit Pro
// (Geist, surfaces --dz-card, bouton principal encre, puces encre, graisses 600). Avant : chaque fichier avait sa copie.
import type { CSSProperties } from 'react';
import { T } from './Kit.tsx';

export const C = {
  surface: 'var(--dz-card)', border: 'var(--dz-card-line)', accent: '#3d6bff', green: '#12b76a', gold: '#f59e0b', red: '#f04438',
  text: 'var(--dz-text)', muted: 'var(--dz-muted)', font: T.font, ink: 'var(--dz-ink)', onInk: 'var(--dz-on-ink)',
};
/** Bouton : `btn(C.accent, …)` ou `btn(C.green, …)` = bouton principal (encre) ; sinon fond/couleur donnés. */
export const btn = (bg: string, color: string): CSSProperties => {
  const primary = bg === C.accent || bg === C.green, amber = bg === C.gold;
  return { background: primary ? C.ink : amber ? 'rgba(245,158,11,0.14)' : bg, color: primary ? C.onInk : amber ? '#fbbf24' : color, ...(amber ? { boxShadow: 'inset 0 0 0 1px rgba(245,158,11,0.35)' } : {}), border: 'none', borderRadius: 14, padding: '12px 16px', minHeight: 46, fontSize: 14, fontWeight: 600,
    letterSpacing: '-0.01em', cursor: 'pointer', fontFamily: C.font, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, boxSizing: 'border-box' };
};
export const chip = (on: boolean): CSSProperties => ({ background: on ? C.ink : 'var(--dz-card)', color: on ? C.onInk : C.text, border: `1px solid ${on ? 'transparent' : C.border}`,
  borderRadius: 11, padding: '8px 13px', minHeight: 36, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: C.font, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, letterSpacing: '-0.01em' });
export const card: CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 16, marginBottom: 12 };
export const input: CSSProperties = { width: '100%', boxSizing: 'border-box', background: 'var(--dz-track)', color: C.text, border: '1px solid var(--dz-line-strong)', borderRadius: 14,
  padding: '12px 14px', fontSize: 16, fontFamily: C.font, outline: 'none' };
export const label: CSSProperties = { fontFamily: T.mono, fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, margin: '18px 0 9px' };
export const small: CSSProperties = { fontSize: 12, color: C.muted };
export const title: CSSProperties = { fontSize: 16, fontWeight: 600, letterSpacing: '-0.02em', color: C.text, marginBottom: 5 };
export const sub: CSSProperties = { fontSize: 13, color: C.muted, lineHeight: 1.5, marginBottom: 12 };
export const ghost: CSSProperties = { ...btn('var(--dz-card)', C.text), border: '1px solid var(--dz-line-strong)', width: '100%' };
