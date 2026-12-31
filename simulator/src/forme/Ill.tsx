// 🤒 MODE MALADE (29/12/2026, Kouider : « mets un truc que je peux activer quand je suis malade et désactiver, et il adapte ma séance quand je reprends »).
// GET/POST /api/sport/ill (backend sport-coach.ts). Activé : séances, déficit et relances en pause. Désactivé : charges remontées séance par séance.
import { useCallback, useEffect, useState } from 'react';
import { get, postJson, errText, vibrate } from './api.ts';
import { F, card, btn, ghostBtn, Sheet } from './ui.tsx';
import { Icon } from '../components/ui/Icon.tsx';
import { askOk } from '../components/ui/Dialog.tsx';

interface Entry { at: string; temp?: number; feel?: number; note?: string }
interface State { on: boolean; since: string | null; days: number; gap: number | null; next: string | null; step: { n: number; of: number; kg: number; rir: number; text: string } | null;
  ramp: Array<{ n: number; kg: number; min: number; now: boolean }>; advice: { tone: 'warn' | 'ok' | 'good'; text: string } | null; log: Entry[] }
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const FEEL = ['Très mal', 'Mal', 'Moyen', 'Mieux', 'Bien'];

/** Les marches de la reprise : 70 %, 80 %, 90 %, 95 %, puis ses vraies charges. */
function Ramp({ s }: { s: State }) {
  if (!s.ramp.length) return null;
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 76, marginTop: 14 }} role="img" aria-label={`Reprise : ${s.ramp.map(r => `${r.kg} %`).join(', ')}, puis 100 %`}>
      {[...s.ramp, { n: 99, kg: 100, min: 0, now: false }].map(r => (
        <div key={r.n} style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontSize: 12.5, fontWeight: r.now ? 700 : 550, color: r.now ? F.ink : F.muted, marginBottom: 5, fontVariantNumeric: 'tabular-nums' }}>{String(r.kg).replace('.', ',')} %</div>
          <div style={{ height: 10 + (r.kg - 60) * 1.05, borderRadius: 9, background: r.now ? F.accent : r.n === 99 ? F.green : 'var(--f-tile)' }} />
        </div>
      ))}
    </div>
  );
}

export function IllCard({ toast, onChange }: { toast: (t: string) => void; onChange: () => void }) {
  const [s, setS] = useState<State | null>(null), [busy, setBusy] = useState(false), [note, setNote] = useState(false), [why, setWhy] = useState('');
  const load = useCallback(() => { get<State>('/api/sport/ill').then(setS).catch(() => undefined); }, []);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;
  const flip = async () => {
    const on = !s.on;
    if (on && !(await askOk('Activer le mode malade ? Tes séances sont enlevées et rien n\'est compté comme raté.', { ok: 'Activer' }))) return;
    vibrate(20); setBusy(true);
    try { const r = await postJson<{ msg: string; state: State }>('/api/sport/ill', { on }); setS(r.state); setWhy(r.msg); onChange(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const tone = s.advice?.tone === 'warn' ? F.red : s.advice?.tone === 'good' ? F.green : F.muted;
  return (
    <section style={{ ...card, marginTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
        <span style={{ width: 42, height: 42, borderRadius: 14, background: 'var(--f-soft)', color: F.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name={s.on ? 'bed' : s.step ? 'trend' : 'shield'} size={21} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em' }}>{s.on ? 'Je suis malade' : s.step ? 'Reprise en douceur' : 'Je suis malade'}</div>
          <div style={{ fontSize: 13, color: F.muted, lineHeight: 1.35, marginTop: 2 }}>{s.on && s.since ? `Depuis ${s.days > 1 ? `${s.days} jours` : 'aujourd\'hui'}. Séances et déficit en pause.` : s.step && s.next ? `Séance ${s.step.n} sur ${s.step.of}, ${day(s.next)}` : 'À activer quand ça ne va pas'}</div>
        </div>
        <button role="switch" aria-checked={s.on} aria-label="Mode malade" disabled={busy} onClick={() => void flip()} style={{ width: 58, height: 44, border: 'none', background: 'none', padding: '6px 0', cursor: 'pointer', flexShrink: 0, opacity: busy ? 0.5 : 1 }}>
          <span style={{ display: 'block', width: 54, height: 32, borderRadius: 16, background: s.on ? F.accent : 'var(--f-tile)', border: `1px solid ${F.line}`, boxSizing: 'border-box', position: 'relative', transition: 'background .2s' }}>
            <span style={{ position: 'absolute', top: 2, left: s.on ? 24 : 2, width: 26, height: 26, borderRadius: 13, background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.3)', transition: 'left .2s' }} />
          </span>
        </button>
      </div>
      {s.on && <>
        {s.advice && <div role="status" style={{ display: 'flex', gap: 10, fontSize: 14.5, lineHeight: 1.45, marginTop: 14 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: tone, marginTop: 7, flexShrink: 0 }} /><span>{s.advice.text}</span></div>}
        {s.log.length > 0 && <div style={{ marginTop: 12, borderTop: `1px solid ${F.line}` }}>{s.log.slice(-4).reverse().map(e => <div key={e.at} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13.5, padding: '8px 0', borderBottom: `1px solid ${F.line}` }}><span style={{ color: F.muted }}>{new Date(e.at).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' })}</span><span style={{ textAlign: 'end' }}>{[e.temp ? `${String(e.temp).replace('.', ',')} °C` : '', e.feel ? FEEL[e.feel - 1] : '', e.note ?? ''].filter(Boolean).join(' · ')}</span></div>)}</div>}
        <button onClick={() => { vibrate(8); setNote(true); }} style={{ ...ghostBtn, width: '100%', marginTop: 12, background: 'var(--f-tile)', border: 'none' }}>Noter comment je me sens</button>
      </>}
      {(s.on || s.step) && s.ramp.length > 0 && <><Ramp s={s} /><div style={{ fontSize: 13, color: F.muted, lineHeight: 1.45, marginTop: 10 }}>{s.on ? 'Quand tu seras guéri, tes charges remonteront comme ça, séance après séance.' : `Tes charges remontent à chaque séance. Garde ${s.step!.rir} reps en réserve.`}</div></>}
      <NoteSheet open={note} onClose={() => setNote(false)} toast={toast} onSaved={x => { setS(x); }} />
      <Sheet open={!!why} onClose={() => setWhy('')} title={s.on ? 'Mode malade activé' : 'Content que tu ailles mieux'}>
        <div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{why.replace(/^(🤒 Mode malade activé( \([^)]*\))?|💪 Content que tu ailles mieux !)[\s.]*/, '').trim()}</div>
        <button onClick={() => setWhy('')} style={{ ...btn, width: '100%', marginTop: 18 }}>D'accord</button>
      </Sheet>
    </section>
  );
}

function NoteSheet({ open, onClose, onSaved, toast }: { open: boolean; onClose: () => void; onSaved: (s: State) => void; toast: (t: string) => void }) {
  const [temp, setTemp] = useState<number | null>(null), [feel, setFeel] = useState(0), [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setTemp(null); setFeel(0); } }, [open]);
  const step = (d: number) => { vibrate(8); setTemp(t => Math.max(35, Math.min(42, Math.round(((t ?? 37) + d) * 10) / 10))); };
  const save = async () => { setBusy(true); try { const r = await postJson<{ msg: string; state: State }>('/api/sport/ill/note', { ...(temp ? { temp } : {}), ...(feel ? { feel } : {}) }); onSaved(r.state); toast('C\'est noté'); onClose(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };
  const round = { ...ghostBtn, width: 56, height: 56, borderRadius: 28, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };
  return (
    <Sheet open={open} onClose={onClose} title="Comment tu te sens ?">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>{FEEL.map((x, i) => <button key={x} aria-pressed={feel === i + 1} onClick={() => { vibrate(8); setFeel(i + 1); }} style={{ ...ghostBtn, padding: '13px 0', fontSize: 13, borderColor: feel === i + 1 ? F.accent : F.line, color: feel === i + 1 ? F.accent : F.ink }}>{x}</button>)}</div>
      <div style={{ fontSize: 14, color: F.muted, marginTop: 22 }}>Ta température, si tu l'as prise</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '12px 10px 24px' }}>
        <button onClick={() => step(-0.1)} aria-label="Baisser" style={round}><Icon name="minus" size={21} /></button>
        <div style={{ fontSize: 38, fontWeight: 650, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums', color: temp ? F.ink : F.muted }}>{temp ? `${temp.toFixed(1).replace('.', ',')} °C` : 'Pas prise'}</div>
        <button onClick={() => step(temp ? 0.1 : 1)} aria-label="Monter" style={round}><Icon name="plus" size={21} /></button>
      </div>
      <button disabled={busy || (!temp && !feel)} onClick={() => void save()} style={{ ...btn, width: '100%', opacity: !temp && !feel ? 0.5 : 1 }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
    </Sheet>
  );
}
