// 01/01 — bandeau « Fin vers 6 h 53 » pendant la séance + feuille « Raccourcir » (il voit ce qui change avant d'accepter).
import { useState } from 'react';
import { F, btn, ghostBtn, Sheet } from './ui.tsx';
import { vibrate } from './api.ts';
import { deadline, minutesLeft, shortenPlan, type Cut, type PaceEx, type PaceRow } from './pace.ts';
const at = (t: number) => new Date(t).toLocaleTimeString('fr-BE', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Brussels' }).replace(':', ' h ');
export function PaceBar({ s, start, now, exs, rows, ss, current, onCut }: { s: { end?: string; minutes?: number }; start: number; now: number; exs: PaceEx[]; rows: Record<string, PaceRow[]>; ss: Record<string, boolean>; current: string; onCut: (c: Cut[]) => void }) {
  const [open, setOpen] = useState(false);
  const goal = deadline(s, start), rest = minutesLeft(exs, rows, ss);
  if (!goal || rest <= 0) return null;
  const fin = now + rest * 60_000, over = Math.round((fin - goal) / 60_000), late = over >= 3;
  const plan = late ? shortenPlan(exs, rows, ss, current, over) : { cuts: [], saved: 0 };
  return <>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, margin: '0 14px 10px', padding: '4px 6px 4px 14px', borderRadius: 14, background: 'var(--f-card)', border: `1px solid ${F.line}`, fontSize: 14 }}>
      <span style={{ width: 8, height: 8, flexShrink: 0, borderRadius: 4, background: late ? F.accent : F.green }} />
      <span style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}><b>Fin vers {at(fin)}</b><span style={{ color: F.muted }}> · {late ? `${over} min de trop` : 'dans les temps'}</span></span>
      {plan.cuts.length > 0 && <button onClick={() => { vibrate(12); setOpen(true); }} style={{ minHeight: 40, padding: '0 14px', border: 'none', borderRadius: 11, background: F.soft, color: F.accent, fontFamily: F.sans, fontSize: 14, fontWeight: 650, cursor: 'pointer' }}>Raccourcir</button>}
    </div>
    <Sheet open={open && plan.cuts.length > 0} onClose={() => setOpen(false)} title={`Finir vers ${at(fin - plan.saved * 60_000)}`} z={80}>
      <div style={{ fontFamily: F.sans }}>
        <div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted, marginBottom: 8 }}>Tes 3 premiers exercices et celui en cours ne changent pas.{plan.saved < over - 1 ? ' Même comme ça, tu dépasses un peu : écourte aussi tes repos.' : ''}</div>
        {plan.cuts.map(c => <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '12px 0', borderTop: `1px solid ${F.line}`, fontSize: 15 }}><span style={{ fontWeight: 600 }}>{c.name}</span><span style={{ color: F.muted, whiteSpace: 'nowrap' }}>{c.to ? `${c.to} séries au lieu de ${c.from}` : 'retiré'}</span></div>)}
        <button onClick={() => { vibrate(20); onCut(plan.cuts); setOpen(false); }} style={{ ...btn, width: '100%', marginTop: 14, minHeight: 50 }}>Raccourcir ma séance</button>
        <button onClick={() => setOpen(false)} style={{ ...ghostBtn, width: '100%', marginTop: 8, minHeight: 46 }}>Garder comme prévu</button>
      </div>
    </Sheet>
  </>;
}
