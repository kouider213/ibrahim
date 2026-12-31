// 17/11 Kouider : « quand je clique sur une partie du corps ça me propose un entraînement de cette partie ; tous les muscles possibles ;
// plusieurs muscles en même temps ; je note ce que je veux pour cette partie (ex. moins graisseuse) ; un programme adapté à mon corps ».
// Carte du corps (calques wger CC BY-SA) : chaque muscle se touche (test au pixel près sur le calque), couleur = récupération,
// bleu = choisi. Backend : backend/src/integrations/forme-zones.ts (/api/forme/zones*).
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { get, postJson, errText, vibrate } from './api.ts';
import { F, card, btn, ghostBtn, input, Sheet, Spinner } from './ui.tsx';
import { forme } from './api.ts';
import { Anim, NoPhoto, ExerciseSheet, LibraryPicker, type SessionInfo } from './Exercises.tsx';
import { WhenSheet, type WhenSession } from './When.tsx';
import type { SportOverview, SportSession } from '../services/api.ts';
import { Ico } from '../components/ui/Icon.tsx';

const BASE = '/ibrahim/muscles';
export type ZoneGoal = 'gras' | 'volume' | 'force' | 'dessin' | 'entretien';
export interface ZoneExercise { id: string; name: string; zone: string; img: string[]; sets: number; reps: string; rest: number; tip: string; known: boolean; muscle?: string; suggestion?: { kg: number | null; last?: string; up?: boolean } }
export interface ZoneSession { label: string; emoji: string; type: 'push' | 'pull' | 'legs' | 'cardio' | 'upper' | 'core'; zones: string[]; minutes: number; estMin?: number; exercises: ZoneExercise[]; finisher: string | null; notes: string[] }
interface ZoneDef { id: string; label: string; group: string }
interface ZStatus { pct: number; days: number | null; sets7: number; readyAt: string | null }
interface ZonesResp { status?: Record<string, ZStatus>; zones: ZoneDef[]; goals: Record<ZoneGoal, { label: string; emoji: string }>; mine: Record<string, { goal: ZoneGoal; note?: string; at: number }> }
interface PlanResp { plan: { summary: string; seen: string; focus: { zones: string[]; why: string; split: string }; exercises: Array<{ id: string; name: string; sets: number; reps: string; why: string; img: string }>; eta: string; ideas: string[]; warning?: string } | null; adapt: string | null }

// calque wger → zone (vue de face / de dos) ; l'ordre compte : les petits muscles d'abord pour le toucher
const LAYERS: Record<'f' | 'b', Array<[number, string]>> = {
  f: [[13, 'biceps'], [1, 'biceps'], [3, 'obliques'], [2, 'epaules'], [4, 'pecs'], [14, 'obliques'], [6, 'abdos'], [10, 'quadriceps'], [15, 'mollets'], [7, 'mollets']],
  b: [[5, 'triceps'], [9, 'trapezes'], [2, 'epaules'], [4, 'milieu_dos'], [16, 'lombaires'], [12, 'dorsaux'], [8, 'fessiers'], [11, 'ischios'], [15, 'mollets'], [7, 'mollets']],
};
const recColor = (pct: number) => pct >= 100 ? 'hue-rotate(115deg) saturate(0.9)' : pct >= 60 ? 'hue-rotate(40deg) saturate(1.8) brightness(1.2)' : 'none';
const SEL = 'hue-rotate(205deg) saturate(2.2) brightness(1.25)';

const imgs = new Map<number, HTMLImageElement>();
const layerImg = (n: number) => { let i = imgs.get(n); if (!i) { i = new Image(); i.src = `${BASE}/main/muscle-${n}.svg`; imgs.set(n, i); } return i; };

function Figure({ side, h, sel, rec, onTap }: { side: 'f' | 'b'; h: number; sel: string[]; rec: Record<string, number>; onTap: (zone: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { for (const [n] of LAYERS[side]) layerImg(n); }, [side]);
  const tap = (ev: React.MouseEvent) => {
    const el = box.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const w = Math.round(r.width), hh = Math.round(r.height);
    const x = Math.round(ev.clientX - r.left), y = Math.round(ev.clientY - r.top);
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return;
    // on cherche le muscle sous le doigt, puis de plus en plus loin (doigt ≈ 10 px)
    for (const rad of [0, 4, 8, 13]) {
      for (const [n, zone] of LAYERS[side]) {
        const im = layerImg(n); if (!im.complete) continue;
        g.clearRect(0, 0, w, hh); g.drawImage(im, 0, 0, w, hh);
        const pts = rad ? [[x - rad, y], [x + rad, y], [x, y - rad], [x, y + rad]] : [[x, y]];
        if (pts.some(([px, py]) => px! >= 0 && py! >= 0 && px! < w && py! < hh && g.getImageData(px!, py!, 1, 1).data[3]! > 30)) { vibrate(12); onTap(zone); return; }
      }
    }
  };
  return (
    <div style={{ minWidth: 0 }}>
    <div ref={box} onClick={tap} role="img" aria-label={side === 'f' ? 'Corps de face' : 'Corps de dos'} style={{ position: 'relative', width: '100%', maxWidth: h, margin: '0 auto', aspectRatio: '200 / 369', cursor: 'pointer', touchAction: 'manipulation' }}>
      <img src={`${BASE}/muscular_system_${side === 'f' ? 'front' : 'back'}.svg`} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
      {LAYERS[side].map(([n, zone]) => (
        <img key={n} src={`${BASE}/main/muscle-${n}.svg`} alt="" draggable={false}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', filter: sel.includes(zone) ? SEL : recColor(rec[zone] ?? 100), opacity: sel.includes(zone) ? 1 : 0.8, transition: 'filter .2s' }} />
      ))}
    </div>
    <div style={{ textAlign: 'center', fontSize: 12, color: F.muted, marginTop: 6 }}>{side === 'f' ? 'Face' : 'Dos'}</div>
    </div>
  );
}

const SEL_K = 'forme:zones:last', OPT_K = 'forme:zones:opts';
const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T | null) ?? d; } catch { return d; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };
const UPPER = ['dorsaux', 'milieu_dos', 'pecs', 'epaules', 'biceps', 'triceps', 'avantbras', 'abdos'];
const ago = (n: number | null) => n === null ? 'pas encore noté' : n === 0 ? "aujourd'hui" : n === 1 ? 'hier' : `il y a ${n} jours`;
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-BE', { weekday: 'long', timeZone: 'Europe/Brussels' });
const minOf = (l: ZoneExercise[]) => Math.round(8 + l.reduce((a, e) => { const m = /(\d+)\s*min/.exec(e.reps); return a + (m ? Number(m[1]) : e.sets * (0.9 + e.rest / 60)); }, 0));
type Gear = 'tout' | 'machines' | 'libre' | 'poulies';
const pill = (on: boolean): CSSProperties => ({ border: 'none', borderRadius: 999, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', background: on ? F.ink : 'var(--f-card)', color: on ? 'var(--f-bg)' : F.ink });
const mini: CSSProperties = { ...ghostBtn, width: 34, height: 34, padding: 0, borderRadius: 11, fontSize: 16, lineHeight: 1, flexShrink: 0 };

export function BodyZones({ onPlay, onPlanned, toast }: { onPlay: (s: SportSession) => void; onPlanned: (o: SportOverview) => void; toast: (t: string) => void }) {
  const [defs, setDefs] = useState<ZonesResp | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [opt, setOpt] = useState<{ min: number; gear: Gear; style: ZoneGoal | null }>(() => ({ ...{ min: 60, gear: 'tout' as Gear }, ...read<Partial<{ min: number; gear: Gear }>>(OPT_K, {}), style: null }));
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState<ZoneSession | null>(null);
  const [seed, setSeed] = useState(0);
  const [edit, setEdit] = useState(false);
  const [when, setWhen] = useState<WhenSession | null>(null);
  const [sheet, setSheet] = useState<SessionInfo | null>(null);
  const [picker, setPicker] = useState<{ i: number | null } | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const [plan, setPlan] = useState<PlanResp | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const refresh = () => { get<ZonesResp>('/api/forme/zones').then(setDefs).catch(e => toast(`❌ ${errText(e)}`)); };
  useEffect(refresh, []); // eslint-disable-line react-hooks/exhaustive-deps
  const st = defs?.status ?? {};
  const recBy = useMemo(() => Object.fromEntries(Object.entries(defs?.status ?? {}).map(([k, v]) => [k, v.pct])), [defs]);
  const lab = (id: string) => defs?.zones.find(z => z.id === id)?.label.replace(/ \(.*\)$/, '') ?? '';
  const toggle = (id: string) => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const setO = (p: Partial<typeof opt>) => setOpt(o => { const n = { ...o, ...p }; keep(OPT_K, { min: n.min, gear: n.gear }); return n; });
  const create = async (sd = 0) => {
    setBusy('séance'); setSeed(sd);
    try { const r = await postJson<{ session: ZoneSession }>('/api/forme/zones/workout', { zones: sel, minutes: opt.min, gear: opt.gear, ...(opt.style ? { style: opt.style } : {}), seed: sd }); keep(SEL_K, sel); setPreview(r.session); setEdit(false); }
    catch (e) { toast(`❌ ${errText(e)}`); } finally { setBusy(''); }
  };
  const tired = sel.filter(id => (recBy[id] ?? 100) < 100);
  const goals = defs?.mine ?? {};
  const ready = UPPER.filter(z => st[z] && st[z]!.pct >= 100);
  const late = ready.filter(z => z !== 'abdos' && st[z]!.sets7 < 6).sort((a, b) => st[a]!.sets7 - st[b]!.sets7).slice(0, 4);
  const last = read<string[]>(SEL_K, []);
  const quick: Array<[string, string[]]> = ([['Choisis pour moi', late.length ? late.slice(0, 3) : ready.slice(0, 3)], ['Comme la dernière fois', last], ['Tout ce qui est prêt', ready], ['En retard cette semaine', late], ['Bras', ['biceps', 'triceps', 'avantbras']], ['Dos & biceps', ['dorsaux', 'milieu_dos', 'biceps']], ['Pecs & triceps', ['pecs', 'triceps']], ['Épaules & abdos', ['epaules', 'abdos']]] as Array<[string, string[]]>).filter(([, z]) => z.length > 0);
  const same = (z: string[]) => z.length === sel.length && z.every(x => sel.includes(x));
  const change = (f: (l: ZoneExercise[]) => ZoneExercise[]) => setPreview(p => p ? { ...p, exercises: f(p.exercises) } : p);
  const set = (i: number, p: Partial<ZoneExercise>) => change(l => l.map((e, k) => k === i ? { ...e, ...p } : e));
  const move = (i: number, d: -1 | 1) => change(l => { const c = [...l]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x!); return c; });
  const toWhen = (z: ZoneSession): WhenSession => ({ label: z.label, zones: z.zones, exercises: z.exercises.map(e => ({ name: e.name, sets: e.sets, reps: e.reps, rest: e.rest, muscle: e.muscle, tip: e.tip })) });
  const saveRoutine = async () => {
    if (!preview) return; setBusy('routine');
    try { await forme.saveRoutine({ name: preview.label, exercises: preview.exercises.map(e => ({ id: e.id, name: e.name, img: e.img, sets: e.sets, reps: e.reps, rest: e.rest })) }); toast("✅ Gardée dans Mes routines (onglet Aujourd'hui)"); } catch (e) { toast(`❌ ${errText(e)}`); } finally { setBusy(''); }
  };
  return (
    <>
      <div style={{ fontSize: 13, color: F.muted, margin: '-4px 2px 8px', lineHeight: 1.4 }}>Touche tes muscles : je compose la séance, et elle remplace celle que tu veux. Couleur = récupération de chaque muscle, <b style={{ color: '#4f8dff' }}>bleu</b> = choisi.</div>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', margin: '0 -14px 10px', padding: '0 14px' }}>
        {quick.map(([t, z]) => <button key={t} onClick={() => { vibrate(10); setSel(same(z) ? [] : z); }} style={pill(same(z))}>{t}</button>)}
      </div>
      <div style={{ ...card }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 14, direction: 'ltr' }}>
          <Figure side="f" h={175} sel={sel} rec={recBy} onTap={toggle} />
          <Figure side="b" h={175} sel={sel} rec={recBy} onTap={toggle} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 16px', fontSize: 12, color: F.muted, marginTop: 10 }}>
          <span><b style={{ color: F.green }}>●</b> Prêt</span><span><b style={{ color: F.gold }}>●</b> Bientôt</span><span><b style={{ color: F.red }}>●</b> Fatigué</span><span><b style={{ color: '#4f8dff' }}>●</b> Choisi</span>
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 12, color: F.muted }}>Tous les muscles</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          {!defs && <Spinner />}
          {(defs?.zones ?? []).map(z => { const on = sel.includes(z.id); const p = st[z.id]?.pct; return (
            <button key={z.id} onClick={() => { vibrate(8); toggle(z.id); }} aria-pressed={on} style={{ border: 'none', borderRadius: 999, padding: '9px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', background: on ? '#2f6bff' : F.bg, color: on ? '#fff' : F.ink, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {p !== undefined && <span style={{ width: 7, height: 7, borderRadius: 4, background: p >= 100 ? F.green : p >= 60 ? F.gold : F.red }} />}{z.label.replace(/ \(.*\)$/, '')}
            </button>); })}
        </div>
        {sel.length > 0 && <div style={{ marginTop: 14, padding: 12, borderRadius: 14, background: F.bg }}>
          {sel.map(id => { const x = st[id]; return (
            <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0' }}>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700, fontSize: 14.5 }}>{lab(id)}</div>
                {x && <div style={{ fontSize: 12.5, color: x.pct >= 100 ? F.muted : F.gold }}>{x.days === null ? 'Pas encore noté' : `Travaillé ${ago(x.days)} · ${x.sets7} série${x.sets7 > 1 ? 's' : ''} en 7 jours`}{x.readyAt ? ` · prêt ${day(x.readyAt)}` : ''}</div>}
                {goals[id] && <div style={{ fontSize: 12.5, color: F.muted }}>Objectif : {defs?.goals[goals[id]!.goal]?.label.toLowerCase()}</div>}</div>
              <button onClick={() => toggle(id)} aria-label={`Retirer ${lab(id)}`} style={mini}>✕</button>
            </div>); })}
          {tired.length > 0 && <div style={{ fontSize: 12.5, color: F.gold, marginTop: 6, lineHeight: 1.4 }}>Pas encore récupéré{tired.length > 1 ? 's' : ''} : {tired.map(lab).join(', ')}. Tu peux programmer la séance plus tard, ou <button onClick={() => setSel(s => s.filter(x => !tired.includes(x)))} style={{ background: 'none', border: 'none', padding: 0, color: F.accent, fontWeight: 700, fontSize: 12.5, fontFamily: 'inherit', cursor: 'pointer' }}>garder seulement les muscles prêts</button>.</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>{[30, 45, 60, 75, 90].map(m => <button key={m} onClick={() => setO({ min: m })} aria-pressed={opt.min === m} style={{ ...pill(opt.min === m), flex: 1, padding: '10px 0', borderRadius: 10 }}>{m}</button>)}<span style={{ alignSelf: 'center', fontSize: 12.5, color: F.muted }}>min</span></div>
          <button onClick={() => setMore(v => !v)} style={{ background: 'none', border: 'none', color: F.accent, fontWeight: 600, fontSize: 13.5, padding: '12px 0 2px', cursor: 'pointer', fontFamily: 'inherit' }}>{more ? 'Moins de réglages' : 'Matériel et style'}{!more && (opt.gear !== 'tout' || opt.style) ? ' · réglés' : ''}</button>
          {more && <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>{([['tout', 'Tout'], ['machines', 'Machines'], ['libre', 'Haltères & barre'], ['poulies', 'Poulies']] as const).map(([g, t]) => <button key={g} onClick={() => setO({ gear: g })} style={pill(opt.gear === g)}>{t}</button>)}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}><button onClick={() => setO({ style: null })} style={pill(!opt.style)}>Mes objectifs</button>{defs && (Object.entries(defs.goals) as Array<[ZoneGoal, { label: string }]>).map(([g, v]) => <button key={g} onClick={() => setO({ style: g })} style={pill(opt.style === g)}>{v.label}</button>)}</div>
          </>}
          <button onClick={() => void create()} disabled={!!busy} style={{ ...btn, width: '100%', marginTop: 12 }}>{busy === 'séance' ? <Spinner size={18} color="#fff" /> : 'Créer ma séance'}</button>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => setGoalOpen(true)} style={{ ...ghostBtn, flex: 1 }}><Ico e="📝" />Mon objectif ici</button>
            <button onClick={() => setSel([])} style={{ ...ghostBtn }}>Effacer</button>
          </div>
        </div>}
        <button onClick={() => setPlanOpen(true)} style={{ ...ghostBtn, width: '100%', marginTop: 12 }}><Ico e="🧬" />Mon programme sur mesure (photos + objectifs)</button>
      </div>

      {defs?.status && <div style={{ ...card, marginTop: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>Tes muscles sur 7 jours</div>
        <div style={{ fontSize: 12.5, color: F.muted, marginTop: 2 }}>Séries faites · repère : 10 par muscle. Touche une ligne pour la choisir.</div>
        {UPPER.filter(z => st[z]).map(z => { const x = st[z]!, g = goals[z]; return (
          <button key={z} onClick={() => { vibrate(8); toggle(z); }} aria-pressed={sel.includes(z)} style={{ display: 'block', width: '100%', textAlign: 'start', background: 'none', border: 'none', borderTop: `1px solid ${F.line}`, padding: '10px 0', marginTop: z === UPPER[0] ? 8 : 0, cursor: 'pointer', fontFamily: 'inherit', color: F.ink }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}><b style={{ color: sel.includes(z) ? '#4f8dff' : F.ink }}>{lab(z)}</b><span style={{ fontVariantNumeric: 'tabular-nums' }}>{x.sets7}/10</span></div>
            <div style={{ height: 6, borderRadius: 3, background: F.bg, marginTop: 6, overflow: 'hidden' }}><div style={{ width: `${Math.min(100, x.sets7 * 10)}%`, height: '100%', borderRadius: 3, background: x.sets7 >= 10 ? F.green : F.accent }} /></div>
            <div style={{ fontSize: 12, color: F.muted, marginTop: 5 }}>{x.days === null ? 'Pas encore noté' : `Dernière fois ${ago(x.days)}`} · {x.readyAt ? <span style={{ color: F.gold }}>prêt {day(x.readyAt)}</span> : <span style={{ color: F.green }}>prêt</span>}{g ? ` · ${defs.goals[g.goal]?.label.toLowerCase()}${g.note ? ` (${g.note})` : ''}` : ''}</div>
          </button>); })}
      </div>}

      <WhenSheet s={when} onClose={() => setWhen(null)} onPlay={x => { setPreview(null); onPlay(x); }} onPlanned={o => { onPlanned(o); refresh(); }} toast={toast} />
      <ExerciseSheet session={sheet} onClose={() => setSheet(null)} z={74} />
      <LibraryPicker open={!!picker} onClose={() => setPicker(null)} title={picker?.i != null ? "Remplacer l'exercice" : 'Ajouter des exercices'} multi={picker?.i == null}
        likeId={picker?.i != null ? preview?.exercises[picker.i]?.id ?? null : null} likeName={picker?.i != null ? preview?.exercises[picker.i]?.name ?? null : null}
        onPick={items => { const i = picker?.i; setPicker(null); if (!items.length) return;
          const mk = (x: typeof items[number], o?: ZoneExercise): ZoneExercise => ({ id: x.id, name: x.fr, zone: o?.zone ?? '', img: x.img, sets: o?.sets ?? 3, reps: o?.reps ?? '10-12', rest: o?.rest ?? 90, tip: '', known: false, muscle: o?.muscle });
          change(l => i != null ? l.map((e, k) => k === i ? mk(items[0]!, e) : e) : [...l, ...items.filter(x => !l.some(e => e.id === x.id)).map(x => mk(x))].slice(0, 12)); }} />

      <GoalSheet open={goalOpen} zones={sel} defs={defs} lab={lab} onClose={() => setGoalOpen(false)} onSaved={mine => { setDefs(d => d ? { ...d, mine } : d); toast('✅ Objectif noté — tes séances et ton programme en tiennent compte'); }} toast={toast} />

      <Sheet open={!!preview} onClose={() => setPreview(null)} z={60} title={<div style={{ fontSize: 20, fontWeight: 700, paddingTop: 6 }}>{preview?.label}</div>}>
        {preview && <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, fontSize: 13.5, color: F.muted }}>{preview.exercises.length} exercice{preview.exercises.length > 1 ? 's' : ''} · {preview.exercises.reduce((a, e) => a + e.sets, 0)} séries · ~{minOf(preview.exercises) + (preview.finisher ? 8 : 0)} min</div>
            <button onClick={() => setEdit(v => !v)} style={{ ...ghostBtn, padding: '8px 12px', fontSize: 13.5 }}>{edit ? 'Terminé' : 'Modifier'}</button>
          </div>
          {edit && <input value={preview.label} maxLength={40} aria-label="Nom de la séance" onChange={e => setPreview({ ...preview, label: e.target.value })} style={{ ...input, marginTop: 10 }} />}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 8, marginTop: 12 }}>
            {preview.exercises.map((e, k) => (
              <div key={e.id} style={{ background: F.bg, borderRadius: 14, padding: 8 }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <button onClick={() => setSheet({ name: e.name, demo: e.img, sets: e.sets, reps: e.reps, rest: e.rest, tip: e.tip, id: e.id })} aria-label={`Fiche ${e.name}`} style={{ width: 66, height: 66, borderRadius: 12, background: F.tile, flexShrink: 0, overflow: 'hidden', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{e.img.length ? <Anim img={e.img} alt={e.name} h={66} /> : <NoPhoto muscle={e.muscle} h={58} />}</button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 650, fontSize: 14.5, lineHeight: 1.25 }}>{k + 1}. {e.name}</div>
                    <div style={{ fontSize: 12.5, color: F.muted, marginTop: 2 }}>{e.sets} × {e.reps}{e.rest ? ` · repos ${e.rest} s` : ''}{e.suggestion?.kg ? <> · <b style={{ color: F.ink }}>{String(e.suggestion.kg).replace('.', ',')} kg</b></> : ''}</div>
                    {!edit && e.suggestion?.last && <div style={{ fontSize: 12, color: F.muted, marginTop: 2 }}>Dernière fois : {e.suggestion.last}</div>}
                  </div>
                  {edit && <button onClick={() => change(l => l.filter((_, j) => j !== k))} aria-label="Supprimer" style={{ ...mini, color: F.red }}>✕</button>}
                </div>
                {edit && <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
                  <button style={mini} aria-label="Moins de séries" onClick={() => set(k, { sets: Math.max(1, e.sets - 1) })}>−</button><b style={{ fontSize: 13.5, whiteSpace: 'nowrap' }}>{e.sets} séries</b><button style={mini} aria-label="Plus de séries" onClick={() => set(k, { sets: Math.min(10, e.sets + 1) })}>+</button>
                  <span style={{ flex: 1 }} />
                  <button style={{ ...mini, opacity: k ? 1 : 0.35 }} disabled={!k} aria-label="Monter" onClick={() => move(k, -1)}>↑</button>
                  <button style={{ ...mini, opacity: k < preview.exercises.length - 1 ? 1 : 0.35 }} disabled={k === preview.exercises.length - 1} aria-label="Descendre" onClick={() => move(k, 1)}>↓</button>
                  <button style={{ ...ghostBtn, padding: '8px 10px', fontSize: 13 }} onClick={() => setPicker({ i: k })}>Changer</button>
                </div>}
              </div>
            ))}
          </div>
          {(edit || !preview.exercises.length) && <button onClick={() => setPicker({ i: null })} style={{ ...ghostBtn, width: '100%', marginTop: 8 }}>＋ Ajouter un exercice</button>}
          {preview.finisher && <div style={{ fontSize: 13.5, marginTop: 10, fontWeight: 600 }}>{preview.finisher}</div>}
          {preview.notes.map((n, i) => <div key={i} style={{ fontSize: 12.5, color: F.muted, marginTop: 8, lineHeight: 1.4 }}>{n}</div>)}
          <button disabled={!preview.exercises.length} onClick={() => setWhen(toWhen({ ...preview, label: preview.label.trim() || 'Ma séance' }))} style={{ ...btn, width: '100%', marginTop: 14, opacity: preview.exercises.length ? 1 : 0.5 }}>Valider : choisir le jour</button>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={() => void create(seed + 1)} disabled={!!busy} style={{ ...ghostBtn, flex: 1 }}>{busy === 'séance' ? '…' : 'Autres exercices'}</button>
            <button onClick={() => void saveRoutine()} disabled={!!busy || !preview.exercises.length} style={{ ...ghostBtn, flex: 1 }}>{busy === 'routine' ? '…' : 'Garder en routine'}</button>
          </div>
        </>}
      </Sheet>

      <Sheet open={planOpen} onClose={() => setPlanOpen(false)} z={60} title={<div style={{ fontSize: 20, fontWeight: 700, paddingTop: 6 }}>🧬 Programme sur mesure</div>}>
        {!plan && busy !== 'plan' && <>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>Je regarde tes dernières <b>photos de suivi</b> (Progrès → Photos), ton poids, tes séances et <b>ce que tu veux par zone</b>, puis je refais ton programme de la semaine (agenda + FORME).</div>
          <div style={{ fontSize: 12.5, color: F.muted, marginTop: 8 }}>Pour un résultat juste : photos de face, de dos et de profil récentes, même lumière. ~1 minute.</div>
          <button onClick={async () => { setBusy('plan'); try { setPlan(await postJson<PlanResp>('/api/forme/zones/program', {})); } catch (e) { toast(errText(e)); } finally { setBusy(''); } }} style={{ ...btn, width: '100%', marginTop: 14 }}>Faire mon programme</button>
        </>}
        {busy === 'plan' && <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: 30 }}><Spinner size={28} /><div style={{ fontWeight: 600 }}>J'analyse tes photos et tes objectifs…</div><div style={{ fontSize: 12.5, color: F.muted }}>~1 minute</div></div>}
        {plan?.plan && <>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>{plan.plan.summary}</div>
          {plan.plan.warning && <div style={{ fontSize: 13, color: F.gold, marginTop: 8 }}>⚠️ {plan.plan.warning}</div>}
          <div style={{ fontWeight: 700, marginTop: 12 }}><Ico e="🎯" />Priorités</div>
          <div style={{ fontSize: 13.5, marginTop: 4 }}>{plan.plan.focus.why}</div>
          <div style={{ fontWeight: 700, marginTop: 12 }}><Ico e="📅" />Ta semaine</div>
          <div style={{ fontSize: 13.5, marginTop: 4 }}>{plan.plan.focus.split}</div>
          <div style={{ fontWeight: 700, marginTop: 12 }}><Ico e="🏋️" />Exercices clés</div>
          {plan.plan.exercises.map(e => <div key={e.id} style={{ fontSize: 13, marginTop: 4 }}>• <b>{e.name}</b> {e.sets} × {e.reps} — {e.why}</div>)}
          {plan.plan.ideas.length > 0 && <><div style={{ fontWeight: 700, marginTop: 12 }}><Ico e="💡" />À savoir</div>{plan.plan.ideas.map((x, i) => <div key={i} style={{ fontSize: 13, marginTop: 4 }}>• {x}</div>)}</>}
          {plan.adapt && <div style={{ fontSize: 13, marginTop: 12, whiteSpace: 'pre-wrap', background: F.bg, borderRadius: 12, padding: 10 }}>{plan.adapt}</div>}
          <div style={{ fontSize: 12.5, color: F.muted, marginTop: 10 }}>Résultat visible vers le {plan.plan.eta.slice(8)}/{plan.plan.eta.slice(5, 7)} si tu suis le plan. Tout est aussi dans Progrès → Mes objectifs.</div>
        </>}
      </Sheet>
    </>
  );
}

function GoalSheet({ open, zones, defs, lab, onClose, onSaved, toast }: { open: boolean; zones: string[]; defs: ZonesResp | null; lab: (id: string) => string; onClose: () => void; onSaved: (m: ZonesResp['mine']) => void; toast: (t: string) => void }) {
  const [goal, setGoal] = useState<ZoneGoal | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { const g = zones.map(z => defs?.mine[z]).find(Boolean); setGoal(g?.goal ?? null); setNote(g?.note ?? ''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (gl: ZoneGoal | null) => {
    setBusy(true);
    try { const r = await postJson<{ mine: ZonesResp['mine'] }>('/api/forme/zones/goals', { zones, goal: gl, note }); onSaved(r.mine); onClose(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} z={65} title={<div style={{ fontSize: 20, fontWeight: 700, paddingTop: 6 }}>📝 Ce que tu veux : {zones.map(lab).join(' + ')}</div>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
        {defs && (Object.entries(defs.goals) as Array<[ZoneGoal, { label: string; emoji: string }]>).map(([id, g]) => (
          <button key={id} onClick={() => setGoal(id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 14, border: goal === id ? `2px solid ${F.accent}` : `1px solid ${F.line}`, background: 'var(--f-card)', color: F.ink, fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'start' }}>
            <span style={{ fontSize: 20 }}>{g.emoji}</span>{g.label}
          </button>
        ))}
      </div>
      <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Avec tes mots (ex. « je veux que le ventre soit plat », « bras plus épais »)" rows={2} style={{ ...input, marginTop: 12, resize: 'none' }} />
      {goal === 'gras' && <div style={{ fontSize: 12.5, color: F.muted, marginTop: 8, lineHeight: 1.4 }}>💡 Le gras ne part pas d'une seule zone en la travaillant : il part partout avec le déficit (repas, pas, cardio). Tes séances de cette zone auront plus de répétitions + un finisher cardio, et le muscle dessous sera prêt quand le gras partira.</div>}
      <button disabled={!goal || busy} onClick={() => void save(goal)} style={{ ...btn, width: '100%', marginTop: 12, opacity: goal ? 1 : 0.5 }}>{busy ? '…' : 'Enregistrer'}</button>
      {zones.some(z => defs?.mine[z]) && <button onClick={() => void save(null)} style={{ ...ghostBtn, width: '100%', marginTop: 8, color: F.red }}>Retirer l'objectif</button>}
    </Sheet>
  );
}
