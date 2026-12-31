// 30/12 — NOUVEL HOMME 2027 : un seul fil jusqu'au départ (corps, santé, argent, FIK, famille). Même route pour la page COACH et pour FORME
// (backend prime.ts) : les chiffres sont donc toujours les mêmes. `lite` = la carte courte de FORME › Progrès.
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from './ui/Icon.tsx';

interface Row { key: string; label: string; state: 'ok' | 'possible' | 'manque' | 'inconnu'; shown: string; goal: string; dir: 'min' | 'max' }
export interface PrimeView {
  learned?: Array<{ id: string; text: string; proof: string }>;
  today: string; start: string; depart: string; sure?: boolean; back?: string | null; left: number; weeks: number; pct: number; before: boolean; since: string; sick: boolean; cutEta: string | null;
  phases: Array<{ id: string; title: string; from: string; to: string; body: string; work: string; now: boolean; past: boolean }>;
  week: { rows: Row[]; met: number; of: number; daysLeft: number; history: Array<{ week: string; met: number; of: number }>; oneThing: string } | null;
  lever: { key: string; title: string; why: string } | null;
  body: Array<{ id: string; label: string; now: string; change: string | null; goal: string; at: string | null }>;
  ladder: { level: number; steps: Array<{ id: string; title: string; now: number; target: number; unit: string; how: string; done: boolean }> } | null;
  detail: { id: string; area: string; title: string; text: string; done: boolean }; details: { done: number; of: number };
}
export interface Skin { ink: string; muted: string; line: string; tile: string; accent: string; ok: string; warn: string; font: string; card: CSSProperties }
export interface PrimeApi { load: () => Promise<PrimeView>; send: (b: { detail?: string; on?: boolean; depart?: string; back?: string | null; sure?: boolean; faux?: string }) => Promise<{ message: string; view: PrimeView }> }

const day = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { ...o, timeZone: 'UTC' }).replace(/^1 /, '1er ');
const nb = (n: number) => n.toLocaleString('fr-FR');

export default function Prime({ api, s, toast, lite, sport }: { api: PrimeApi; s: Skin; toast: (t: string) => void; lite?: boolean; sport?: () => void }) {
  const [v, setV] = useState<PrimeView | null>(null), [err, setErr] = useState(false), [open, setOpen] = useState<string | null>(null), [edit, setEdit] = useState(false), [date, setDate] = useState(''), [back, setBack] = useState(''), [sure, setSure] = useState(true), [busy, setBusy] = useState(false);
  const load = useCallback(() => { setErr(false); api.load().then(x => { if (!x?.phases?.length) throw new Error('réponse incomplète'); setV(x); }).catch(() => setErr(true)); }, [api]);
  useEffect(load, [load]);
  const small: CSSProperties = { fontSize: 13.5, lineHeight: 1.45, color: s.muted }, h: CSSProperties = { fontSize: 19, fontWeight: 660, letterSpacing: '-0.03em', margin: '28px 2px 10px' };
  const plain: CSSProperties = { background: 'none', border: 'none', color: s.ink, fontFamily: s.font, textAlign: 'left', padding: 0, cursor: 'pointer', width: '100%' };
  const act: CSSProperties = { minHeight: 44, padding: '10px 16px', borderRadius: 14, border: 'none', background: s.ink, color: 'var(--prime-on, #fff)', fontFamily: s.font, fontSize: 15, fontWeight: 620, cursor: 'pointer' };
  if (!v) return <div style={{ ...s.card, minHeight: lite ? 120 : 220, display: 'grid', placeItems: 'center', ...small }}>{err ? <button onClick={load} style={{ ...act, background: s.tile, color: s.ink }}>Impossible de charger, réessayer</button> : 'Je rassemble tes chiffres…'}</div>;
  const ph = v.phases.find(p => p.now) ?? v.phases[0]!;
  const save = async (b: Parameters<PrimeApi['send']>[0]) => { setBusy(true); try { const r = await api.send(b); setV(r.view); if (r.message) toast(r.message.split('\n')[0]!.replace(/^[✅❌]\s*/u, '')); if (b.depart && !r.message.startsWith('❌')) setEdit(false); } catch { toast('Pas enregistré, réessaie.'); } finally { setBusy(false); } };

  const road = <div role="img" aria-label={`Étape ${v.phases.indexOf(ph) + 1} sur ${v.phases.length}`} style={{ display: 'flex', gap: 4, marginTop: 16 }}>
    {v.phases.map(p => { const len = (Date.parse(p.to) - Date.parse(p.from)) / 86_400_000 + 1, done = p.past ? 1 : p.now ? Math.min(1, Math.max(0, (Date.parse(v.today) - Date.parse(p.from)) / 86_400_000 / len)) : 0;
      return <span key={p.id} style={{ flex: len, height: 6, borderRadius: 3, background: s.line, overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${Math.max(p.now ? 6 : 0, done * 100)}%`, background: s.accent, borderRadius: 3 }} /></span>; })}
  </div>;
  const head = <div style={s.card}>
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: lite ? 44 : 60, fontWeight: 680, letterSpacing: '-0.065em', lineHeight: 0.95, fontVariantNumeric: 'tabular-nums' }}>{v.left}</div>
        <div style={{ fontSize: 15, marginTop: 6 }}>jours avant ton départ, {v.sure ? 'le' : 'vers le'} {day(v.depart)}</div>
        {!lite && <div style={{ ...small, marginTop: 2 }}>{v.back ? `Retour le ${day(v.back)}` : v.sure ? 'Retour pas encore connu' : 'Date à confirmer'}</div>}
      </div>
      {!lite && <button onClick={() => { setDate(v.depart); setBack(v.back ?? ''); setSure(true); setEdit(!edit); }} aria-label="Changer la date du départ" style={{ ...plain, width: 44, height: 44, display: 'grid', placeItems: 'center', color: s.muted }}><Icon name="edit" size={19} /></button>}
    </div>
    {edit && <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
      {([['Je pars le', date, setDate, 'Date du départ'], ['Je rentre le (si tu le sais)', back, setBack, 'Date du retour']] as const).map(([l, val, set, aria]) => <label key={aria} style={{ ...small, display: 'block' }}>{l}<input type="date" aria-label={aria} value={val} min={aria === 'Date du retour' ? date : undefined} onChange={e => set(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 5, minHeight: 46, boxSizing: 'border-box', borderRadius: 14, border: `1px solid ${s.line}`, background: s.tile, color: s.ink, fontFamily: s.font, fontSize: 16, padding: '0 12px' }} /></label>)}
      <button role="switch" aria-checked={sure} onClick={() => setSure(!sure)} style={{ ...plain, minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, fontSize: 15 }}><span style={{ width: 24, height: 24, borderRadius: 8, flexShrink: 0, display: 'grid', placeItems: 'center', border: `1.5px solid ${sure ? s.ok : s.line}`, background: sure ? s.ok : 'transparent' }}><Icon name="check" size={15} color={sure ? '#fff' : 'transparent'} stroke={2.6} /></span>C’est sûr, mets tout à jour</button>
      <button disabled={busy || !date} onClick={() => void save({ depart: date, back: back || null, sure })} style={{ ...act, opacity: busy || !date ? 0.45 : 1 }}>Enregistrer</button>
    </div>}
    {road}
    <div style={{ marginTop: 14, fontSize: 16, fontWeight: 640 }}>{ph.title} <span style={{ fontWeight: 450, color: s.muted }}>{v.before ? `dès le ${day(v.start)}` : `jusqu’au ${day(ph.to)}`}</span></div>
    <div style={{ fontSize: 15, lineHeight: 1.5, marginTop: 4 }}>{ph.body}</div>
    {!lite && <div style={{ ...small, marginTop: 6 }}>FIK : {ph.work}</div>}
  </div>;
  const lever = v.lever && <div style={{ ...s.card, marginTop: 12, borderColor: s.accent }}>
    <div style={{ ...small, color: s.accent, fontWeight: 600 }}>Ce qui change le plus, maintenant</div>
    <div style={{ fontSize: 22, fontWeight: 660, letterSpacing: '-0.035em', marginTop: 4 }}>{v.lever.title}</div>
    <div style={{ fontSize: 15, lineHeight: 1.5, marginTop: 6 }}>{v.lever.why}</div>
    {sport && ['prot', 'sport', 'pesee', 'ecarts', 'repos'].includes(v.lever.key) && <button onClick={sport} style={{ ...act, marginTop: 14 }}>Ouvrir FORME</button>}
  </div>;
  if (lite) return <div>{head}{lever}</div>;

  const COL = { ok: s.ok, possible: s.ink, manque: s.warn, inconnu: s.muted } as const;
  const line = (i: number): CSSProperties => i ? { borderTop: `1px solid ${s.line}` } : {};
  const Toggle = ({ on, id, label }: { on: boolean; id: string; label: string }): ReactNode => <button aria-label={label} aria-pressed={on} disabled={busy} onClick={() => void save({ detail: id, on: !on })} style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 14, border: `1.5px solid ${on ? s.ok : s.line}`, background: on ? s.ok : 'transparent', display: 'grid', placeItems: 'center', cursor: 'pointer' }}><Icon name="check" size={20} color={on ? '#fff' : s.muted} stroke={2.4} /></button>;
  return <div style={{ fontFamily: s.font, color: s.ink }}>
    {head}{lever}

    {v.week && <><div style={h}>Cette semaine</div><div style={s.card}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span style={{ fontSize: 30, fontWeight: 670, letterSpacing: '-0.05em' }}>{v.week.met}<span style={{ color: s.muted }}> sur {v.week.of}</span></span><span style={small}>{v.week.daysLeft > 0 ? `encore ${v.week.daysLeft} jour${v.week.daysLeft > 1 ? 's' : ''}` : 'dernier jour'}</span></div>
      <div style={{ marginTop: 6 }}>{v.week.rows.map((r, i) => <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', ...line(i) }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 15, lineHeight: 1.35 }}>{r.label}</span>
        <span style={{ textAlign: 'right', maxWidth: '58%' }}><b style={{ fontSize: 16, fontWeight: 660, color: COL[r.state] }}>{r.shown}</b><span style={{ ...small, display: 'block', fontSize: 12.5 }}>{r.dir === 'min' ? 'objectif' : 'au plus'} {r.goal}</span></span>
        <span style={{ width: 20, display: 'grid', placeItems: 'center' }}>{r.state === 'ok' ? <Icon name="check" size={18} color={s.ok} stroke={2.6} /> : r.state === 'manque' ? <Icon name="alert" size={17} color={s.warn} /> : null}</span>
      </div>)}</div>
      {v.week.history.length > 1 && <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 54, marginTop: 12 }} role="img" aria-label="Objectifs tenus les semaines passées">{v.week.history.map(x => <span key={x.week} style={{ flex: 1, textAlign: 'center' }}><span style={{ display: 'block', height: Math.max(3, x.met / Math.max(1, x.of) * 34), borderRadius: 4, background: s.accent, opacity: 0.85 }} /><span style={{ ...small, fontSize: 11 }}>{day(x.week, { day: 'numeric', month: 'numeric' })}</span></span>)}</div>}
    </div></>}

    <div style={h}>Toi depuis le {day(v.since)}</div>
    <div style={{ ...s.card, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '18px 14px' }}>{v.body.map(b => <div key={b.id}>
      <div style={small}>{b.label}</div>
      <div style={{ fontSize: b.now.length > 9 ? 17 : 22, fontWeight: 660, letterSpacing: '-0.035em', marginTop: 2 }}>{b.now}</div>
      <div style={{ fontSize: 13, lineHeight: 1.35, color: b.change ? s.ink : s.muted }}>{b.change ?? b.goal}{b.at && (Date.parse(v.today) - Date.parse(b.at)) / 86_400_000 > 4 ? <span style={{ color: s.warn }}> · mesuré le {day(b.at)}</span> : ''}</div>
    </div>)}</div>

    {!!v.learned?.length && <><div style={h}>Ce que j’ai appris sur toi</div>
      <div style={s.card}>{v.learned.map((f, i) => <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: i ? `1px solid ${s.line}` : 'none' }}>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, lineHeight: 1.45 }}>{f.text}</div><div style={{ ...small, marginTop: 2 }}>{f.proof}</div></div>
        <button disabled={busy} aria-label={`C’est faux : ${f.text}`} onClick={() => void save({ faux: f.id })} style={{ minHeight: 44, padding: '0 12px', borderRadius: 14, border: 'none', background: s.tile, color: s.muted, fontFamily: s.font, fontSize: 14, cursor: 'pointer', flexShrink: 0 }}>C’est faux</button></div>)}</div></>}

    <div style={h}>Le détail de la semaine</div>
    <div style={{ ...s.card, display: 'flex', gap: 14 }}>
      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 17, fontWeight: 650, letterSpacing: '-0.02em' }}>{v.detail.title}</div><div style={{ fontSize: 15, lineHeight: 1.5, marginTop: 4 }}>{v.detail.text}</div><div style={{ ...small, marginTop: 8 }}>{v.detail.area}{v.details.done ? ` · ${v.details.done} fait${v.details.done > 1 ? 's' : ''} sur ${v.details.of}` : ''}</div></div>
      <Toggle on={v.detail.done} id={v.detail.id} label={`${v.detail.title} : fait`} />
    </div>

    {v.ladder && <><div style={h}>L’entrepreneur</div><div style={s.card}>{v.ladder.steps.map((x, i) => { const now = i === v.ladder!.level, on = open === x.id || (open === null && now); return <div key={x.id} style={line(i)}>
      <button aria-expanded={on} onClick={() => setOpen(on ? '' : x.id)} style={{ ...plain, minHeight: 52, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 26, height: 26, flexShrink: 0, borderRadius: 13, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 650, background: x.done ? s.ok : now ? s.accent : s.tile, color: x.done || now ? '#fff' : s.muted }}>{x.done ? <Icon name="check" size={15} color="#fff" stroke={2.8} /> : i + 1}</span>
        <span style={{ flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: now ? 650 : 520, color: x.done || now ? s.ink : s.muted }}>{x.title}</span>
        <Icon name={on ? 'chevronDown' : 'chevronRight'} size={17} color={s.muted} />
      </button>
      {on && <div style={{ padding: '0 0 14px 38px' }}>
        <div style={{ height: 6, borderRadius: 3, background: s.line, overflow: 'hidden' }}><div style={{ width: `${Math.min(100, x.now / Math.max(1, x.target) * 100)}%`, height: '100%', background: x.done ? s.ok : s.accent }} /></div>
        <div style={{ ...small, marginTop: 7 }}>{nb(x.now)} sur {nb(x.target)} {x.unit}</div><div style={{ fontSize: 14.5, lineHeight: 1.45, marginTop: 3 }}>{x.how}</div>
      </div>}
    </div>; })}</div></>}

    <div style={h}>Les étapes</div>
    <div style={s.card}>{v.phases.map((p, i) => <div key={p.id} style={{ padding: '12px 0', ...line(i), opacity: p.past ? 0.55 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b style={{ fontSize: 15.5, fontWeight: 650, color: p.now ? s.accent : s.ink }}>{p.title}</b><span style={{ ...small, whiteSpace: 'nowrap' }}>{day(p.from, { day: 'numeric', month: 'short' })} au {day(p.to, { day: 'numeric', month: 'short' })}</span></div>
      {!p.now && <div style={{ ...small, marginTop: 3 }}>{p.body}</div>}
    </div>)}</div>
  </div>;
}
