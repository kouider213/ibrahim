import { useEffect, useState, type CSSProperties } from 'react';
import { apiFetch } from '../services/api.ts';
import { F, card, btn, ghostBtn, Sheet, Spinner, Toast, cap } from './ui.tsx';
import { errText, vibrate } from './api.ts';
import { Anim, NoPhoto, ExerciseSheet, LibraryPicker, type SessionInfo } from './Exercises.tsx';
import type { AgendaData, AgendaDay, PlanEx } from './Agenda.tsx';

// 29/11 (Kouider : « les séances à venir, je dois pouvoir cliquer dessus pour les afficher et les modifier, modifier les
// exercices si je veux, bien affiché en grand et clair »). Vue plein écran d'une séance prévue + mode « Modifier » :
// séries / reps / repos, ordre, remplacer, supprimer, ajouter → POST /api/sport/day-edit (séance de CE jour seulement).

interface EditEx { name: string; sets: number; reps: string; rest: number; muscle?: string; tip?: string; demo?: string[] }

const fr = (n: number) => String(n).replace('.', ',');
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
const toEdit = (e: PlanEx): EditEx => ({ name: e.name, sets: e.sets, reps: String(e.reps), rest: e.rest || (e.muscle === 'cardio' ? 0 : 60), muscle: e.muscle, tip: e.tip, demo: e.demo });   // 31/12 : séance écrite à la main = plus d'enchaînement, donc un vrai repos

const big: CSSProperties = { fontSize: 15, lineHeight: 1.45 };
const th: CSSProperties = { fontSize: 11.5, fontWeight: 700, color: F.muted, textTransform: 'uppercase', letterSpacing: '0.05em', padding: '0 0 6px' };
const td: CSSProperties = { fontSize: 16.5, fontWeight: 650, padding: '9px 0', borderTop: `1px solid ${F.line}`, fontVariantNumeric: 'tabular-nums' };
const stepBtn: CSSProperties = { ...ghostBtn, width: 38, height: 38, padding: 0, borderRadius: 12, fontSize: 19, lineHeight: 1 };
const smallBtn: CSSProperties = { ...ghostBtn, padding: '9px 12px', fontSize: 13.5, borderRadius: 12 };

function Stepper({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: F.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button style={stepBtn} onClick={() => { vibrate(6); onMinus(); }} aria-label={`${label} moins`}>−</button>
        <div style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
        <button style={stepBtn} onClick={() => { vibrate(6); onPlus(); }} aria-label={`${label} plus`}>+</button>
      </div>
    </div>
  );
}

/** Une carte d'exercice en GRAND (lecture) : photo animée pleine largeur, nom, séries, objectifs par série, record. */
function BigExercise({ e, n, onOpen }: { e: PlanEx; n: number; onOpen: () => void }) {
  const rows = e.plan?.length ? e.plan : null;
  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      <button onClick={onOpen} style={{ display: 'block', width: '100%', border: 'none', padding: 0, background: F.tile, cursor: 'pointer', position: 'relative' }} aria-label={`Fiche ${e.name}`}>
        {e.demo?.length ? <Anim img={e.demo} alt={e.name} h={200} style={{ width: '100%', objectFit: 'contain' }} /> : <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><NoPhoto muscle={e.muscle} h={108} /></div>}
        <span style={{ position: 'absolute', top: 10, left: 10, background: 'rgba(0,0,0,0.6)', color: '#fff', fontWeight: 680, fontSize: 14, borderRadius: 999, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>
        <span style={{ position: 'absolute', bottom: 10, right: 10, background: 'rgba(0,0,0,0.6)', color: '#fff', fontWeight: 600, fontSize: 12.5, borderRadius: 999, padding: '5px 10px' }}>Voir comment faire ›</span>
      </button>
      <div style={{ padding: '14px 16px 16px' }}>
        <div style={{ fontSize: 21, fontWeight: 680, letterSpacing: '-0.02em', lineHeight: 1.2 }}>{e.name}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {[`${e.sets} série${e.sets > 1 ? 's' : ''}`, `${e.reps}${/min|s$|côté/.test(String(e.reps)) ? '' : ' reps'}`, e.rest ? `repos ${e.rest} s` : null].filter(Boolean).map(t => (
            <span key={t} style={{ fontSize: 14.5, fontWeight: 650, background: F.bg, borderRadius: 10, padding: '7px 12px' }}>{t}</span>
          ))}
        </div>
        {e.record && <div style={{ display: 'inline-block', marginTop: 10, fontSize: 14, fontWeight: 700, color: F.gold, background: 'rgba(245,158,11,0.13)', borderRadius: 999, padding: '6px 12px' }}>🏆 Record à battre · {fr(e.record.kg)} kg{e.record.reps ? ` × ${e.record.reps}` : ''}</div>}
        {rows ? (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 14 }}>
            <thead><tr><th style={{ ...th, textAlign: 'start' }}>Série</th><th style={{ ...th, textAlign: 'center' }}>Objectif</th><th style={{ ...th, textAlign: 'end' }}>Dernière fois</th></tr></thead>
            <tbody>{rows.map((kg, i) => {
              const up = e.up && i === 0, p = e.prev?.[i];
              return (
                <tr key={i}>
                  <td style={{ ...td, color: F.muted, width: 56 }}>{i + 1}</td>
                  <td style={{ ...td, textAlign: 'center', color: up ? F.accent : F.ink }}>{fr(kg)} kg × {e.reps}{up ? ' ↑' : ''}</td>
                  <td style={{ ...td, textAlign: 'end', color: F.muted, fontWeight: 500 }}>{p ? `${fr(p.kg)} kg × ${p.reps ?? '?'}` : '—'}</td>
                </tr>
              );
            })}</tbody>
          </table>
        ) : !e.timed && e.muscle !== 'cardio' ? <div style={{ ...big, color: F.muted, marginTop: 12 }}>Première fois : trouve un poids où les dernières reps sont dures mais propres.</div> : null}
        {e.goal && <div style={{ ...big, marginTop: 12, background: 'rgba(255,90,31,0.09)', borderRadius: 12, padding: '10px 12px' }}>🎯 {e.goal}</div>}
        {e.tip && <div style={{ ...big, color: F.muted, marginTop: 10 }}>💡 {e.tip}</div>}
      </div>
    </div>
  );
}

/** Une ligne en mode MODIFIER : séries / reps / repos, monter / descendre, remplacer, supprimer. */
function EditRow({ e, i, count, onChange, onMove, onReplace, onDelete }: { e: EditEx; i: number; count: number; onChange: (p: Partial<EditEx>) => void; onMove: (d: -1 | 1) => void; onReplace: () => void; onDelete: () => void }) {
  return (
    <div style={{ ...card, padding: 14 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <div style={{ width: 58, height: 58, borderRadius: 14, background: F.tile, flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {e.demo?.length ? <Anim img={e.demo} alt={e.name} h={52} /> : <NoPhoto muscle={e.muscle} h={50} />}
        </div>
        <div style={{ flex: 1, minWidth: 0, fontSize: 16.5, fontWeight: 700, lineHeight: 1.25 }}><span style={{ color: F.muted }}>{i + 1}.</span> {e.name}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button style={{ ...stepBtn, width: 34, height: 30, fontSize: 14, opacity: i === 0 ? 0.35 : 1 }} disabled={i === 0} onClick={() => onMove(-1)} aria-label="Monter">▲</button>
          <button style={{ ...stepBtn, width: 34, height: 30, fontSize: 14, opacity: i === count - 1 ? 0.35 : 1 }} disabled={i === count - 1} onClick={() => onMove(1)} aria-label="Descendre">▼</button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
        <Stepper label="Séries" value={String(e.sets)} onMinus={() => onChange({ sets: Math.max(1, e.sets - 1) })} onPlus={() => onChange({ sets: Math.min(10, e.sets + 1) })} />
        <Stepper label="Repos" value={`${e.rest} s`} onMinus={() => onChange({ rest: Math.max(0, e.rest - 15) })} onPlus={() => onChange({ rest: Math.min(300, e.rest + 15) })} />
      </div>
      <div style={{ marginTop: 12 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: F.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Reps (ou durée)</div>
        <input value={e.reps} onChange={x => onChange({ reps: x.target.value.slice(0, 20) })} placeholder="10-12, 20 min, 30 s/côté…"
          style={{ width: '100%', boxSizing: 'border-box', background: F.bg, border: `1px solid ${F.line}`, borderRadius: 12, padding: '11px 12px', fontSize: 16, fontWeight: 600, fontFamily: F.sans, color: F.ink, outline: 'none' }} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button style={{ ...smallBtn, flex: 1 }} onClick={onReplace}>🔄 Remplacer</button>
        <button style={{ ...smallBtn, flex: 1, color: F.red }} onClick={onDelete}>🗑 Supprimer</button>
      </div>
    </div>
  );
}

export function SessionEditor({ day, onClose, onSaved }: { day: AgendaDay | null; onClose: () => void; onSaved: (a: AgendaData) => void }) {
  const [edit, setEdit] = useState(false);
  const [items, setItems] = useState<EditEx[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [ex, setEx] = useState<SessionInfo | null>(null);
  const [picker, setPicker] = useState<{ mode: 'add' } | { mode: 'replace'; i: number } | null>(null);
  const exs = (day?.exercises ?? []) as PlanEx[];
  const reset = () => { setItems(exs.map(toEdit)); setLabel(day?.label ?? ''); };
  useEffect(() => { setEdit(false); reset(); }, [day?.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2600); };

  const save = async (body: Record<string, unknown>, msg: string) => {
    if (!day) return;
    setBusy(true);
    try {
      const a = await apiFetch<AgendaData>('/api/sport/day-edit', { method: 'POST', body: JSON.stringify({ date: day.date, ...body }) });
      vibrate(15); onSaved(a); setEdit(false); flash(msg);
    } catch (e) { flash(`❌ ${errText(e)}`); } finally { setBusy(false); }
  };
  const change = (i: number, p: Partial<EditEx>) => setItems(l => l.map((x, k) => k === i ? { ...x, ...p } : x));
  const move = (i: number, d: -1 | 1) => setItems(l => { const c = [...l]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x!); return c; });
  const time = day?.start ? new Date(day.start).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <Sheet open={!!day} onClose={onClose} z={66} title={day ? (
      <div style={{ paddingTop: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11.5, fontWeight: 680, color: '#fff', background: F.accent, borderRadius: 999, padding: '4px 10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{day.status === 'today' ? "Aujourd'hui" : 'À venir'}</span>
          <span style={{ fontSize: 14, color: F.muted, display: 'inline-block' }}>{cap(longDay(day.date))}{time ? ` · ${time}` : ''}</span>
        </div>
        <div style={{ fontSize: 27, fontWeight: 680, letterSpacing: '-0.03em', marginTop: 8, lineHeight: 1.15 }}>{day.emoji ? `${day.emoji} ` : ''}{day.label}</div>
      </div>
    ) : null}>
      {day && !edit && <>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {[`${exs.length} exercices`, day.estMin ? `⏱ ~${day.estMin} min` : null, day.custom ? '✏️ modifiée par toi' : null].filter(Boolean).map(t => (
            <span key={t} style={{ fontSize: 14, fontWeight: 600, background: F.card, border: `1px solid ${F.line}`, borderRadius: 999, padding: '6px 12px' }}>{t}</span>
          ))}
        </div>
        <button style={{ ...btn, width: '100%', marginTop: 14, fontSize: 16.5, padding: '15px 20px' }} onClick={() => { vibrate(10); reset(); setEdit(true); }}>✏️ Modifier la séance</button>
        {day.deload && <div style={{ ...big, color: F.gold, fontWeight: 600, marginTop: 14 }}>🪶 Semaine allégée : charges −10 %</div>}
        {day.warmup && <div style={{ ...card, ...big, marginTop: 14, padding: '12px 14px' }}>🔥 <b>Échauffement :</b> {day.warmup}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, marginTop: 14 }}>
          {exs.map((e, i) => <BigExercise key={`${e.name}-${i}`} e={e} n={i + 1} onOpen={() => setEx({ name: e.name, demo: e.demo, sets: e.sets, reps: e.reps, rest: e.rest, tip: e.tip, video: e.video })} />)}
        </div>
        {day.finisher && <div style={{ ...card, ...big, marginTop: 14, padding: '12px 14px' }}>🏁 <b>Pour finir :</b> {day.finisher}</div>}
      </>}

      {day && edit && <>
        <div style={{ ...big, color: F.muted, marginTop: 10 }}>Change uniquement la séance de ce jour-là. Ton programme habituel ne bouge pas.</div>
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: F.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Nom de la séance</div>
          <input value={label} onChange={x => setLabel(x.target.value.slice(0, 40))}
            style={{ width: '100%', boxSizing: 'border-box', background: F.card, border: `1px solid ${F.line}`, borderRadius: 14, padding: '12px 14px', fontSize: 17, fontWeight: 700, fontFamily: F.sans, color: F.ink, outline: 'none' }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10, marginTop: 14 }}>
          {items.map((e, i) => <EditRow key={`${e.name}-${i}`} e={e} i={i} count={items.length} onChange={p => change(i, p)} onMove={d => move(i, d)}
            onReplace={() => setPicker({ mode: 'replace', i })} onDelete={() => { vibrate(10); setItems(l => l.filter((_, k) => k !== i)); }} />)}
          {items.length === 0 && <div style={{ ...big, color: F.muted, textAlign: 'center', padding: 16 }}>Plus aucun exercice : ajoutes-en au moins un.</div>}
        </div>
        <button style={{ ...ghostBtn, width: '100%', marginTop: 12, padding: '14px 16px', fontSize: 15.5, borderStyle: 'dashed' }} onClick={() => setPicker({ mode: 'add' })}>＋ Ajouter un exercice</button>
        {day.custom && <button style={{ ...ghostBtn, width: '100%', marginTop: 10, fontSize: 14.5 }} disabled={busy} onClick={() => save({ reset: true }, '↺ Séance du programme remise')}>↺ Revenir à la séance du programme</button>}
        <div style={{ position: 'sticky', bottom: -28, display: 'flex', gap: 10, marginTop: 16, padding: '12px 0 4px', background: F.bg }}>
          <button style={{ ...ghostBtn, flex: 1, padding: '15px 16px', fontSize: 15.5 }} disabled={busy} onClick={() => { reset(); setEdit(false); }}>Annuler</button>
          <button style={{ ...btn, flex: 2, fontSize: 16, opacity: busy || !items.length ? 0.6 : 1 }} disabled={busy || !items.length}
            onClick={() => save({ label: label.trim() || day.label, warmup: day.warmup, exercises: items.map(({ demo: _d, ...x }) => x) }, '✅ Séance enregistrée')}>
            {busy ? <Spinner size={18} color="#fff" /> : 'Enregistrer'}
          </button>
        </div>
      </>}

      <ExerciseSheet session={ex} onClose={() => setEx(null)} z={72} />
      <LibraryPicker open={!!picker} z={74} multi={picker?.mode === 'add'} title={picker?.mode === 'replace' ? `Remplacer ${items[picker.i]?.name ?? ''}` : 'Ajouter des exercices'}
        likeName={picker?.mode === 'replace' ? items[picker.i]?.name ?? null : null}
        onClose={() => setPicker(null)}
        onPick={l => {
          const mk = (x: (typeof l)[number], base?: EditEx): EditEx => ({ name: x.fr || x.name, sets: base?.sets ?? 3, reps: base?.reps ?? '10-12', rest: base?.rest ?? 90, demo: x.img });
          if (picker?.mode === 'replace') { const i = picker.i; setItems(s => s.map((y, k) => k === i && l[0] ? mk(l[0], y) : y)); }
          else setItems(s => [...s, ...l.map(x => mk(x))]);
          setPicker(null);
        }} />
      <Toast text={toast} />
    </Sheet>
  );
}
