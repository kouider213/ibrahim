// 🌙 RAMADAN (30/12) : la carte apparaît 14 jours avant et disparaît après. L'interrupteur met les séances après le ftour, l'agenda suit.
import { useEffect, useState } from 'react';
import { get, postJson, errText, vibrate } from './api.ts';
import { F, card, btn, Sheet } from './ui.tsx';
import { Icon } from '../components/ui/Icon.tsx';

interface View { show: boolean; on: boolean; now: boolean; start: string; end: string; in: number; days: Array<{ date: string; iftar: string; start?: string; moved: boolean; busy?: string }>; example: { iftar: string; start: string } }
const day = (d: string, w = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { ...(w ? { weekday: 'long' as const } : {}), day: 'numeric', month: 'long', timeZone: 'UTC' });
const h = (t: string) => t.replace(':', ' h ');

export function RamadanCard({ toast, onChange }: { toast: (t: string) => void; onChange: () => void }) {
  const [v, setV] = useState<View | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  useEffect(() => { get<View>('/api/sport/ramadan').then(setV).catch(() => undefined); }, []);
  if (!v?.show) return null;
  const flip = async () => { vibrate(20); setBusy(true); try { const r = await postJson<{ msg: string; state: View }>('/api/sport/ramadan', { on: !v.on }); setV(r.state); setMsg(r.msg); onChange(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };
  return (
    <section style={{ ...card, marginTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
        <span style={{ width: 42, height: 42, borderRadius: 14, background: 'var(--f-soft)', color: F.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name="moon" size={21} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em' }}>Séances après le ftour</div>
          <div style={{ fontSize: 13, color: F.muted, lineHeight: 1.35, marginTop: 2 }}>{v.now ? `Ramadan jusqu'au ${day(v.end, false)} environ` : `Ramadan vers le ${day(v.start, false)}, dans ${v.in} jour${v.in > 1 ? 's' : ''}`}</div>
        </div>
        <button role="switch" aria-checked={v.on} aria-label="Séances après le ftour" disabled={busy} onClick={() => void flip()} style={{ width: 58, height: 44, border: 'none', background: 'none', padding: '6px 0', cursor: 'pointer', flexShrink: 0, opacity: busy ? 0.5 : 1 }}>
          <span style={{ display: 'block', width: 54, height: 32, borderRadius: 16, background: v.on ? F.accent : 'var(--f-tile)', border: `1px solid ${F.line}`, boxSizing: 'border-box', position: 'relative', transition: 'background .2s' }}>
            <span style={{ position: 'absolute', top: 2, left: v.on ? 24 : 2, width: 26, height: 26, borderRadius: 13, background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.3)', transition: 'left .2s' }} />
          </span>
        </button>
      </div>
      {v.on && v.days.length > 0 ? <div style={{ marginTop: 12, borderTop: `1px solid ${F.line}` }}>
        {v.days.map(d => <div key={d.date} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, padding: '10px 0', borderBottom: `1px solid ${F.line}`, fontSize: 14 }}>
          <div style={{ minWidth: 0 }}><div style={{ fontWeight: 580 }}>{day(d.date)}</div><div style={{ fontSize: 13, color: F.muted, marginTop: 2 }}>{d.busy ? `Pas déplacée : ${d.busy}` : `Ftour ${h(d.iftar)}`}</div></div>
          <div style={{ fontWeight: 650, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: d.busy ? F.muted : F.ink }}>{d.start ? h(d.start) : ''}</div>
        </div>)}
        <div style={{ fontSize: 13, color: F.muted, lineHeight: 1.45, marginTop: 10 }}>1 h maximum, mêmes charges, moins de séries. Bois régulièrement entre le ftour et le shour. Tête qui tourne ou malaise : tu arrêtes.</div>
      </div> : <div style={{ fontSize: 14, color: F.muted, lineHeight: 1.5, marginTop: 12 }}>{v.on ? 'C\'est prêt. Chaque séance se placera toute seule selon l\'heure du ftour et ton agenda.' : `Ftour à ${h(v.example.iftar)}, séance vers ${h(v.example.start)}, 1 h maximum. Ton agenda est vérifié chaque jour avant de la placer.`}</div>}
      <Sheet open={!!msg} onClose={() => setMsg('')} title={v.on ? 'C\'est activé' : 'C\'est coupé'}>
        <div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{msg.replace(/^✅ /, '')}</div>
        <button onClick={() => setMsg('')} style={{ ...btn, width: '100%', marginTop: 18 }}>D'accord</button>
      </Sheet>
    </section>
  );
}
