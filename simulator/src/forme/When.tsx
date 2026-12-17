// 15/12 (Kouider : « quand je choisis un truc ici il remplace la séance prévue, sans cause d'échec, et il propose de la programmer
// sur mes prochaines séances en remplaçant celle que je choisis »). UNE feuille pour tout : carte du corps, routine, ancienne séance.
// Serveur : /api/forme/zones/slots · /api/sport/replace · /api/sport/restore.
import { useEffect, useState } from 'react';
import { apiFetch, type SportOverview, type SportSession } from '../services/api.ts';
import { F, btn, ghostBtn, Sheet, Spinner, cap } from './ui.tsx';
import { postJson, errText, vibrate } from './api.ts';
import { Ico } from '../components/ui/Icon.tsx';

export interface WhenEx { name: string; sets: number; reps: string; rest: number; muscle?: string; tip?: string }
export interface WhenSession { label: string; exercises: WhenEx[]; zones?: string[] }
interface Slot { date: string; label: string; start: string; minutes: number; today: boolean; swapped: { label: string } | null; exercises: string[]; clash: string[]; best: boolean }
interface Slots { slots: Slot[]; doneToday: boolean; weekDone: number }
type Mode = 'shift' | 'skip';

const long = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
const hour = (t: string) => new Date(t).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' });

export function WhenSheet({ s, onClose, onPlay, onPlanned, toast }: { s: WhenSession | null; onClose: () => void; onPlay: (x: SportSession) => void; onPlanned: (o: SportOverview) => void; toast: (t: string) => void }) {
  const [d, setD] = useState<Slots | null>(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('shift');
  const [see, setSee] = useState(false);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState<{ date: string; replaced: string; mode: Mode; session: SportSession | null } | null>(null);
  const load = () => { if (!s) return; setErr(''); setD(null); postJson<Slots>('/api/forme/zones/slots', { zones: s.zones ?? [], exercises: s.exercises.map(e => e.name) })
    .then(r => { setD(r); setPick((r.slots.find(x => x.today) ?? r.slots.find(x => x.best) ?? r.slots[0])?.date ?? null); }).catch(e => setErr(errText(e))); };
  useEffect(() => { setDone(null); setSee(false); setMode('shift'); setPick(null); load(); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const slot = d?.slots.find(x => x.date === pick) ?? null;
  const body = () => ({ label: s!.label, exercises: s!.exercises });
  const now = async () => {
    setBusy('now'); vibrate(10);
    try { const r = await postJson<{ session: SportSession }>('/api/sport/replace', { ...body(), date: null }); onClose(); onPlay({ ...r.session, focus: 'zones' }); } catch (e) { toast(`❌ ${errText(e)}`); } finally { setBusy(''); }
  };
  const replace = async () => {
    if (!slot) return;
    setBusy('rep'); vibrate(15);
    try {
      const r = await postJson<{ replaced: string; mode: Mode; overview: SportOverview; session: SportSession | null }>('/api/sport/replace', { ...body(), date: slot.date, mode });
      onPlanned(r.overview); setDone({ date: slot.date, replaced: r.replaced, mode: r.mode, session: r.session });
    } catch (e) { toast(`❌ ${errText(e)}`); } finally { setBusy(''); }
  };
  const undo = async () => {
    if (!done) return;
    setBusy('undo');
    try { const r = await postJson<{ label: string | null; overview: SportOverview }>('/api/sport/restore', { date: done.date }); onPlanned(r.overview); toast(`↩️ ${r.label ?? 'Séance prévue'} remise`); setDone(null); load(); } catch (e) { toast(`❌ ${errText(e)}`); } finally { setBusy(''); }
  };
  const isToday = !!done && !!d?.slots.find(x => x.date === done.date)?.today;
  return (
    <Sheet open={!!s} onClose={onClose} z={72} title={<div style={{ fontSize: 20, fontWeight: 700, paddingTop: 6 }}>{done ? 'C\'est noté' : 'Quand tu la fais ?'}</div>}>
      {s && done && <>
        <div style={{ fontSize: 16, fontWeight: 650, lineHeight: 1.4 }}><span style={{ display: 'inline-block' }}>{cap(long(done.date))}</span> : {s.label}</div>
        <div style={{ fontSize: 14, color: F.muted, marginTop: 8, lineHeight: 1.45 }}>À la place de <b style={{ color: F.ink }}>{done.replaced}</b>. {done.mode === 'shift' ? 'Elle revient à ta séance suivante.' : 'Elle est passée pour cette fois.'} Rien n'est compté comme raté. Ton agenda et Dzaryx sont à jour.</div>
        {isToday && done.session && <button onClick={() => { const x = done.session!; onClose(); onPlay(x); }} style={{ ...btn, width: '100%', marginTop: 16 }}>▶ Démarrer maintenant</button>}
        <button onClick={onClose} style={{ ...(isToday && done.session ? ghostBtn : btn), width: '100%', marginTop: 8 }}>Fermer</button>
        <button onClick={() => void undo()} disabled={!!busy} style={{ ...ghostBtn, width: '100%', marginTop: 8 }}>{busy ? '…' : 'Remettre la séance prévue'}</button>
      </>}
      {s && !done && <>
        {!d && !err && <div style={{ display: 'flex', justifyContent: 'center', padding: 30 }}><Spinner /></div>}
        {err && <div style={{ color: F.red, fontSize: 14 }}>{err}<button onClick={load} style={{ ...ghostBtn, width: '100%', marginTop: 10 }}>Réessayer</button></div>}
        {d && <>
          <div style={{ fontSize: 13.5, color: F.muted, lineHeight: 1.4 }}>{d.slots.length ? <>Choisis la séance que <b style={{ color: F.ink }}>{s.label}</b> remplace.</> : 'Aucune séance à remplacer dans les 7 jours : lance-la maintenant.'}{d.doneToday ? ' Ta séance du jour est déjà faite.' : ''} {d.weekDone > 0 ? `${d.weekDone} séance${d.weekDone > 1 ? 's' : ''} faite${d.weekDone > 1 ? 's' : ''} cette semaine.` : ''}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 8, marginTop: 12 }}>
            {d.slots.map(x => { const on = pick === x.date; return (
              <button key={x.date} onClick={() => { vibrate(8); setPick(x.date); setSee(false); }} aria-pressed={on} style={{ textAlign: 'start', border: on ? `2px solid ${F.accent}` : `1px solid ${F.line}`, margin: on ? 0 : 1, borderRadius: 16, padding: '12px 14px', background: 'var(--f-card)', color: F.ink, cursor: 'pointer', fontFamily: 'inherit' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: F.muted }}><span style={{ display: 'inline-block' }}>{x.today ? "Aujourd'hui" : cap(long(x.date))} · {hour(x.start)}</span>{x.best && <b style={{ color: F.green }}>Conseillé</b>}</div>
                <div style={{ fontWeight: 700, fontSize: 15, marginTop: 3, lineHeight: 1.25 }}>{x.label}</div>
                {x.swapped && <div style={{ fontSize: 12, color: F.muted, marginTop: 3 }}>Déjà changée (avant : {x.swapped.label})</div>}
                {x.clash.length > 0 && <div style={{ fontSize: 12.5, color: F.gold, marginTop: 4 }}>{x.clash.slice(0, 3).join(', ')} : récupération courte</div>}
              </button>); })}
          </div>
          {slot && <>
            <button onClick={() => setSee(v => !v)} style={{ background: 'none', border: 'none', color: F.accent, fontWeight: 600, fontSize: 13.5, padding: '12px 0 4px', cursor: 'pointer', fontFamily: 'inherit' }}>{see ? 'Masquer' : 'Voir'} les exercices remplacés</button>
            {see && <div style={{ fontSize: 13, color: F.muted, lineHeight: 1.5 }}>{slot.exercises.join(' · ') || 'Aucun'}</div>}
            <div style={{ fontSize: 13.5, fontWeight: 650, marginTop: 12 }}>Et la séance remplacée ?</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8, marginTop: 8 }}>
              {([['shift', 'Je la fais après', 'Elle revient à la séance suivante'], ['skip', 'Je la passe', 'Le programme continue sans elle']] as const).map(([m, t, u]) => (
                <button key={m} onClick={() => { vibrate(8); setMode(m); }} aria-pressed={mode === m} style={{ textAlign: 'start', border: mode === m ? `2px solid ${F.accent}` : `1px solid ${F.line}`, borderRadius: 14, padding: 11, background: 'var(--f-card)', color: F.ink, cursor: 'pointer', fontFamily: 'inherit' }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{t}</div><div style={{ fontSize: 12, color: F.muted, marginTop: 2, lineHeight: 1.3 }}>{u}</div>
                </button>))}
            </div>
            <div style={{ position: 'sticky', bottom: 0, zIndex: 2, padding: '12px 0 4px', background: 'linear-gradient(to top, var(--f-bg) 75%, transparent)' }}><button onClick={() => void replace()} disabled={!!busy} style={{ ...btn, width: '100%' }}>{busy === 'rep' ? <Spinner size={18} color="#fff" /> : slot.today ? "Remplacer la séance d'aujourd'hui" : `Programmer ${new Date(`${slot.date}T12:00:00Z`).toLocaleDateString('fr-BE', { weekday: 'long' })}`}</button></div>
          </>}
          <button onClick={() => void now()} disabled={!!busy} style={{ ...(slot ? ghostBtn : btn), width: '100%', marginTop: 8 }}>{busy === 'now' ? '…' : <><Ico e="▶" />Maintenant, sans rien remplacer</>}</button>
        </>}
      </>}
    </Sheet>
  );
}

/** Bandeau d'une séance choisie à la place du programme + retour en arrière en 1 geste. */
export function SwappedLine({ date, label, done, onD, toast }: { date: string; label: string; done: boolean; onD: (o: SportOverview) => void; toast: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  const back = async () => { setBusy(true); try { const r = await apiFetch<{ label: string | null; overview: SportOverview }>('/api/sport/restore', { method: 'POST', body: JSON.stringify({ date }) }); onD(r.overview); toast(`↩️ ${r.label ?? 'Séance prévue'} remise`); } catch (e) { toast(`❌ ${errText(e)}`); } finally { setBusy(false); } };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, padding: '10px 14px', borderRadius: 14, border: `1px solid ${F.line}`, background: 'var(--f-card)' }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: F.muted, lineHeight: 1.35 }}>À la place de <b style={{ color: F.ink }}>{label}</b></div>
      {!done && <button onClick={() => void back()} disabled={busy} style={{ ...ghostBtn, padding: '8px 12px', fontSize: 13, flexShrink: 0 }}>{busy ? '…' : 'Remettre'}</button>}
    </div>
  );
}
