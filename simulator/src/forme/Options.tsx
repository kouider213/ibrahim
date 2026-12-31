// 31/12 — « des séances de 55-60 minutes, et rajoute d'autres options » : durée, enchaînements, autres machines, un exercice remplacé.
import { useEffect, useState } from 'react';
import { apiFetch, type SportExercise, type SportOverview, type SportSession } from '../services/api.ts';
import { F, card, btn, ghostBtn, Sheet } from './ui.tsx';
import { errText, vibrate } from './api.ts';
import { Icon } from '../components/ui/Icon.tsx';
import { LibraryPicker } from './Exercises.tsx';

export interface DayOpts { minutes?: number; noLink?: boolean; styleB?: boolean; swap?: Record<string, string> }
export const optsOf = (s: SportSession): DayOpts | null => (s as SportSession & { opts?: DayOpts }).opts ?? null;
const TIMES = [40, 55, 60, 75], clock = (iso: string, plus: number) => new Date(Date.parse(iso) + plus * 60_000).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' }).replace(':', ' h ');
type Props = { s: SportSession; toast: (t: string) => void; onD: (d: SportOverview) => void };
const send = (b: Record<string, unknown>) => apiFetch<{ msg: string; overview: SportOverview }>('/api/sport/options', { method: 'POST', body: JSON.stringify(b) });

function Switch({ on, title, sub, disabled, onChange }: { on: boolean; title: string; sub: string; disabled: boolean; onChange: (v: boolean) => void }) {
  return <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 0', borderTop: `1px solid ${F.line}` }}>
    <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{title}</span><span style={{ display: 'block', fontSize: 13, lineHeight: 1.4, color: F.muted }}>{sub}</span></span>
    <button role="switch" aria-checked={on} aria-label={title} disabled={disabled} onClick={() => { vibrate(12); onChange(!on); }} style={{ width: 52, height: 32, flexShrink: 0, borderRadius: 16, border: 'none', padding: 3, background: on ? F.green : F.line, cursor: 'pointer' }}><span style={{ display: 'block', width: 26, height: 26, borderRadius: 13, background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.3)', transform: on ? 'translateX(20px)' : 'none', transition: 'transform .2s' }} /></button>
  </div>;
}

export function OptionsCard({ s, toast, onD }: Props) {
  const [busy, setBusy] = useState(false), [want, setWant] = useState<number | null>(null);
  const o = optsOf(s) ?? {}, min = want ?? o.minutes ?? 55, swaps = Object.entries(o.swap ?? {}), changed = !!(o.minutes || o.noLink || o.styleB || swaps.length);
  const go = async (b: Record<string, unknown>, ok: string) => { setBusy(true); try { const r = await send({ date: s.date, ...b }); onD(r.overview); toast(r.msg.includes('⚠️') ? 'Séance changée, mais pas l’heure dans l’agenda' : ok); } catch (e) { toast(errText(e)); } finally { setBusy(false); setWant(null); } };
  return <div style={{ ...card, marginTop: 12, opacity: busy ? 0.7 : 1, transition: 'opacity .2s' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}><span style={{ fontWeight: 680, fontSize: 16 }}>Options de cette séance</span>
      {changed && <button disabled={busy} onClick={() => void go({ reset: true }, 'Séance normale remise')} style={{ border: 'none', background: 'none', padding: '6px 0', color: F.accent, fontFamily: F.sans, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Tout remettre</button>}</div>
    <div role="group" aria-label="Durée" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 7, marginTop: 10 }}>
      {TIMES.map(t => <button key={t} disabled={busy} aria-pressed={min === t} onClick={() => { if (min === t) return; vibrate(12); setWant(t); void go({ minutes: t }, `Séance de ${t} min`); }} style={{ minHeight: 48, borderRadius: 14, border: `1px solid ${min === t ? F.accent : F.line}`, background: min === t ? F.accent : 'transparent', color: min === t ? '#fff' : F.ink, fontFamily: F.sans, fontSize: 15, fontWeight: 650, cursor: 'pointer' }}>{t} min</button>)}
    </div>
    <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted, margin: '9px 0 13px' }}>Fin à {clock(s.start, min)}, à la maison vers {clock(s.start, min + 20)}{(s as { comeback?: unknown }).comeback && min >= 55 ? '. Tu reprends en douceur : le contenu reste allégé jusqu’à la fin de ta reprise.' : ''}</div>
    <Switch on={!o.noLink} disabled={busy} title="Enchaînements" sub="Deux exercices à la suite, puis repos. Plus de travail dans le même temps." onChange={v => void go({ noLink: !v }, v ? 'Enchaînements remis' : 'Un exercice à la fois')} />
    <Switch on={!!o.styleB} disabled={busy} title="Autres machines" sub="Mêmes muscles, autre matériel. Pour un jour où la salle est pleine : pour progresser, garde tes exercices habituels." onChange={v => void go({ styleB: v }, v ? 'Autres machines choisies' : 'Tes exercices habituels sont revenus')} />
    {swaps.map(([a, b]) => <div key={a} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 0', borderTop: `1px solid ${F.line}`, fontSize: 14.5 }}><span style={{ flex: 1, lineHeight: 1.35 }}>{b}<span style={{ display: 'block', fontSize: 13, color: F.muted }}>à la place de {a}</span></span><button aria-label={`Remettre ${a}`} disabled={busy} onClick={() => void go({ from: a, to: a }, `${a} est revenu`)} style={{ ...ghostBtn, padding: '9px 13px' }}>Remettre</button></div>)}
  </div>;
}

/** Changer UN exercice : 3 choix proches, toute la bibliothèque, pour ce jour ou pour toujours. */
export function ReplaceSheet({ s, ex, toast, onD, onClose }: Props & { ex: SportExercise | null; onClose: () => void }) {
  const [to, setTo] = useState<string | null>(null), [lib, setLib] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { setTo(null); setLib(false); }, [ex?.name]);
  if (!ex) return null;
  const orig = Object.entries(optsOf(s)?.swap ?? {}).find(([, b]) => b === ex.name)?.[0] ?? (optsOf(s)?.styleB && /À la place de « (.+?) »/.exec(ex.tip)?.[1]) ?? ex.name;
  const here = new Set(s.exercises.map(e => e.name.toLowerCase())), list = [...new Set([...ex.alt, ...(to && !ex.alt.includes(to) ? [to] : [])])].filter(a => !here.has(a.toLowerCase()));
  const go = async (always: boolean) => { if (!to) return; setBusy(true); vibrate(15); try { const r = await send({ date: s.date, from: orig || ex.name, to, always }); onD(r.overview); toast(always ? `${to} : gardé chaque semaine` : `${to} : pour cette séance`); onClose(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };
  return <>
    <Sheet open={!lib} onClose={onClose} title={`Changer : ${ex.name}`}>
      <div style={{ fontFamily: F.sans }}>
        <div style={{ fontSize: 14, color: F.muted, marginBottom: 10 }}>Même muscle, autre matériel</div>
        {list.map(a => <button key={a} aria-pressed={to === a} onClick={() => { vibrate(8); setTo(a); }} style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '0 14px', marginBottom: 8, borderRadius: 14, border: `1.5px solid ${to === a ? F.accent : F.line}`, background: 'transparent', color: F.ink, fontFamily: F.sans, fontSize: 15, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}><span style={{ flex: 1 }}>{a}</span>{to === a && <Icon name="check" size={18} color={F.accent} stroke={2.6} />}</button>)}
        <button onClick={() => setLib(true)} style={{ ...ghostBtn, width: '100%', minHeight: 48 }}>Chercher dans tous les exercices</button>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 16 }}>
          <button disabled={!to || busy} onClick={() => void go(false)} style={{ ...btn, opacity: to && !busy ? 1 : 0.45 }}>Ce jour-là</button>
          <button disabled={!to || busy} onClick={() => void go(true)} style={{ ...ghostBtn, opacity: to && !busy ? 1 : 0.45 }}>Toujours</button>
        </div>
      </div>
    </Sheet>
    <LibraryPicker open={lib} onClose={() => setLib(false)} title="Remplacer par…" likeId={ex.id} likeName={ex.name} onPick={i => { if (i[0]) setTo(i[0].fr); setLib(false); }} />
  </>;
}
