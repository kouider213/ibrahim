/** 18/12 : chaque page se charge à part (démarrage plus rapide) et une page qui plante n'éteint plus toute l'app. */
import { Component, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { T, Btn } from './Kit.tsx';

const loaders: Array<() => Promise<unknown>> = [];
const RELOAD = 'dz:chunk-reload';
/** Page chargée à la demande. Fichier d'une ancienne version disparu → l'app se recharge une seule fois. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function page<C extends ComponentType<any>>(load: () => Promise<{ default: C }>): LazyExoticComponent<C> {
  loaders.push(load);
  return lazy(async () => {
    try { const m = await load(); try { sessionStorage.removeItem(RELOAD); } catch { /* privé */ } return m; }
    catch (e) {
      let first = false; try { first = !sessionStorage.getItem(RELOAD); if (first) sessionStorage.setItem(RELOAD, '1'); } catch { /* privé */ }
      if (first && navigator.onLine) { window.location.reload(); return new Promise<never>(() => {}); }
      throw e;
    }
  });
}
/** Une fois l'app affichée : les autres pages se chargent une par une, au calme → ouverture immédiate, même sans réseau ensuite. */
export function preloadPages(): () => void {
  let stop = false; const l = [...loaders];
  const next = () => { const f = l.shift(); if (stop || !f) return; void f().catch(() => {}).finally(() => setTimeout(next, 120)); };
  const t = setTimeout(next, 2500); return () => { stop = true; clearTimeout(t); };
}
export function PageSkeleton() {
  return <div role="status" aria-label="Chargement" style={{ padding: '14px 16px' }}>
    <style>{'@keyframes dzSk{50%{opacity:.45}}@media (prefers-reduced-motion:reduce){.dz-sk{animation:none!important}}'}</style>
    {[64, 150, 92, 92, 92].map((h, i) => <div key={i} className="dz-sk" style={{ height: h, width: i ? '100%' : '62%', borderRadius: 20, marginBottom: 12, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', boxSizing: 'border-box', animation: `dzSk 1.3s ease ${i * 0.08}s infinite` }} />)}
  </div>;
}
export class PageGuard extends Component<{ children: ReactNode; id: string; onHome: () => void }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: Error) { console.error(`[page ${this.props.id}]`, e); }
  componentDidUpdate(p: { id: string }) { if (p.id !== this.props.id && this.state.bad) this.setState({ bad: false }); }
  render() {
    if (!this.state.bad) return this.props.children;
    return <div role="alert" style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '0 28px 90px', fontFamily: T.font }}>
      <div style={{ fontFamily: T.display, fontSize: 21, fontWeight: 650, letterSpacing: '-0.03em', color: T.text }}>Cette page n'a pas pu s'afficher</div>
      <div style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.5, margin: '8px 0 20px' }}>Le reste de l'app marche. Tes données ne sont pas touchées.</div>
      <div style={{ display: 'flex', gap: 10 }}><Btn variant="ghost" onClick={this.props.onHome}>Retour</Btn><Btn variant="primary" onClick={() => window.location.reload()}>Réessayer</Btn></div>
    </div>;
  }
}
