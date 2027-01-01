// 01/01/2027 — « Progrès fait un écran noir » : une seule carte qui plantait (Mes records) effaçait toute l'appli, et l'onglet
// mémorisé la rouvrait à chaque fois. Ici : une carte en panne = un petit message à sa place, le reste marche.
import { Component, type ReactNode } from 'react';
import { postJson } from './api.ts';
import { F, card, ghostBtn } from './ui.tsx';

const sent = new Set<string>();
function report(where: string, e: Error) {
  const k = `${where}:${e.message}`; if (sent.has(k)) return; sent.add(k);
  void postJson('/api/forme/client-error', { where, message: String(e.message).slice(0, 300), stack: String(e.stack ?? '').slice(0, 900) }).catch(() => {});
}
/** `id` change → on réessaie (changement d'onglet). `name` = ce que voit l'utilisateur. */
export class Guard extends Component<{ children: ReactNode; id: string; name?: string; onReset?: () => void }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: Error) { console.error(`[forme ${this.props.id}]`, e); report(this.props.id, e); }
  componentDidUpdate(p: { id: string }) { if (p.id !== this.props.id && this.state.bad) this.setState({ bad: false }); }
  render() {
    if (!this.state.bad) return this.props.children;
    return <div role="alert" style={{ ...card, margin: '12px 0', fontFamily: F.sans, color: F.ink }}>
      <div style={{ fontWeight: 680, fontSize: 16 }}>{this.props.name ?? 'Ce bloc'} ne s'affiche pas</div>
      <div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted, margin: '4px 0 12px' }}>Le reste marche et tes données ne sont pas touchées. L'erreur est signalée.</div>
      <button onClick={() => { this.props.onReset?.(); this.setState({ bad: false }); }} style={{ ...ghostBtn, width: '100%' }}>Réessayer</button>
    </div>;
  }
}
