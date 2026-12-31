// 30/12 — PEAU & MUSCLE : « il me reste la peau que je dois transformer en muscle, celle des abdos, des pectoraux ».
// Page honnête : on mesure le pli (peau ou gras ?), on charge le muscle dessous avec SES exercices, on laisse le temps faire.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { get, postJson as post, errText, vibrate } from './api.ts';
import { F, card, btn, ghostBtn, input, Sheet, LineChart, Info, Retry, Spinner } from './ui.tsx';
import { Icon } from '../components/ui/Icon.tsx';

interface Pinch { date: string; mm: number }
interface Zone { id: string; label: string; where: string; last: Pinch | null; first: Pinch | null; kind: 'peau' | 'mixte' | 'gras' | null; advice: string | null; points: Pinch[]; exercises: Array<{ name: string; sets: number | string; reps: string; session: string; best: string | null }> }
interface Vol { id?: string; label: string; sets: number; done?: number | null; ok: boolean; force?: { pct: number; n: number; best: { name: string; pct: number; kg: number | null; reps: number | null } } | null }
interface Skin { priority?: { id: string; title: string; text: string }; waist?: { cm: number; date: string; diff: number | null } | null; fat?: number | null; minutes?: number; equilibre?: { seances: number; paires: Array<{ id: string; label: string; a: { label: string; n: number }; b: { label: string; n: number }; ok: boolean; mot: string }>; conseil: string | null } | null; mode?: boolean; sessions?: Array<{ label: string; fills: Array<{ name: string; sets: number; reps: string; zone: string; skin: boolean; fits?: boolean }> }>; volume?: Vol[]; works?: Array<{ ok: boolean; title: string; text: string }>; veins?: { now: string; tips: Array<{ title: string; text: string }> }; zones: Zone[]; due: boolean; steps: Array<{ title: string; when: string; text: string; now: boolean }>; care: Array<{ id: string; label: string; why: string; ok: boolean; auto: boolean }>; rate: string | null }
const KIND = { peau: ['surtout de la peau', F.blue], mixte: ['peau et gras', F.gold], gras: ['encore du gras', F.accent] } as const;
const n1 = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');
const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/** 31/12 : le savoir est replié, l'action reste devant. */
function Fold({ title, sub, first, children }: { title: string; sub: string; first?: boolean; children: ReactNode }) {
  const [on, setOn] = useState(false);
  return <div style={{ borderTop: first ? 'none' : `1px solid ${F.line}` }}>
    <button aria-expanded={on} onClick={() => setOn(o => !o)} style={{ width: '100%', minHeight: 60, display: 'flex', alignItems: 'center', gap: 10, padding: '11px 0', border: 'none', background: 'none', textAlign: 'left', color: F.ink, fontFamily: F.sans, cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 640 }}>{title}</span><span style={{ display: 'block', fontSize: 13, lineHeight: 1.35, color: F.muted }}>{sub}</span></span>
      <Icon name={on ? 'chevronDown' : 'chevronRight'} size={18} color={F.muted} />
    </button>
    {on && <div style={{ paddingBottom: 16 }}>{children}</div>}
  </div>;
}

export default function SkinCard({ toast }: { toast: (t: string) => void }) {
  const [d, setD] = useState<Skin | null>(null), [err, setErr] = useState(''), [open, setOpen] = useState<string | null>(null), [mm, setMm] = useState(''), [busy, setBusy] = useState(false), [day, setDay] = useState(-1);
  const load = useCallback(() => get<Skin>('/api/forme/skin').then(x => { setD(x); setErr(''); }).catch(e => setErr(errText(e))), []);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <div style={card}>{err ? <Retry text={err} onRetry={() => { setErr(''); void load(); }} /> : <Spinner />}</div>;
  const z = d.zones.find(x => x.id === open), idx = d.zones.findIndex(x => x.id === open), next = d.zones[idx + 1];
  const save = async (then: boolean) => {
    const v = Number(mm.replace(',', '.')); if (!(v >= 2 && v <= 80)) return toast('Épaisseur en millimètres, entre 2 et 80');
    setBusy(true); try { await post('/api/forme/skin', { zone: open, mm: v }); vibrate(20); setMm(''); await load(); if (then && next) setOpen(next.id); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const mode = async (on: boolean) => { vibrate(15); setD(x => x && { ...x, mode: on }); try { await post('/api/forme/skin', { mode: on }); toast(on ? 'Tes prochaines séances sont adaptées' : 'Mode peau coupé'); await load(); } catch (e) { toast(errText(e)); void load(); } };
  const care = async (id: string, on: boolean) => { vibrate(10); setD(x => x && { ...x, care: x.care.map(c => c.id === id ? { ...c, ok: on } : c) }); try { await post('/api/forme/skin', { care: id, on }); } catch (e) { toast(errText(e)); void load(); } };
  const si = Math.max(0, d.steps.findIndex(x => x.now)), step = d.steps[si], facts = [
    { l: 'Zones mesurées', v: `${d.zones.filter(x => x.last).length}/${d.zones.length}` },
    ...(d.waist ? [{ l: d.waist.diff ? `Taille (${d.waist.diff < 0 ? '−' : '+'}${n1(Math.abs(d.waist.diff))} cm)` : `Taille, ${fmt(d.waist.date)}`, v: `${n1(d.waist.cm)} cm` }] : []),
    ...(d.fat != null ? [{ l: 'Gras estimé', v: `${n1(d.fat)} %` }] : []),
  ];
  return <>
    {d.priority && <div style={{ ...card, marginBottom: 12 }}>
      {step && <><div style={{ display: 'flex', gap: 5 }} aria-hidden>{d.steps.map((x, i) => <span key={x.title} style={{ flex: 1, height: 5, borderRadius: 3, background: i <= si ? F.accent : F.line }} />)}</div>
        <div style={{ fontSize: 13.5, color: F.muted, marginTop: 9 }}>Étape {si + 1} sur {d.steps.length} : {step.title.toLowerCase()}, {step.when}</div></>}
      <div style={{ fontSize: 21, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.2, marginTop: 14 }}>{d.priority.title}</div>
      <div style={{ fontSize: 15, lineHeight: 1.5, marginTop: 5 }}>{d.priority.text}</div>
      {d.priority.id === 'pli' && <button onClick={() => { setMm(''); setOpen(d.zones[0]!.id); }} style={{ ...btn, width: '100%', marginTop: 14 }}>Commencer, 3 minutes</button>}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))`, gap: 10, marginTop: 16, paddingTop: 14, borderTop: `1px solid ${F.line}` }}>{facts.map(f => <div key={f.l}><div style={{ fontSize: 19, fontWeight: 680, letterSpacing: '-0.02em' }}>{f.v}</div><div style={{ fontSize: 12.5, lineHeight: 1.3, color: F.muted }}>{f.l}</div></div>)}</div>
    </div>}
    <div style={card}>
      <div style={{ fontWeight: 680, fontSize: 16 }}>Peau ou gras ?</div>
      <div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted, marginTop: 2 }}>Le pli fin, c’est de la peau : le muscle la remplit. Le pli épais, c’est encore du gras : la sèche l’enlève.</div>
      {d.rate && d.priority?.id !== 'rythme' && <div style={{ display: 'flex', gap: 9, marginTop: 12, fontSize: 14, lineHeight: 1.45 }}><Icon name="alert" size={18} color={F.gold} /><span>{d.rate}</span></div>}
      <div style={{ marginTop: 10 }}>
        {d.zones.map(x => <button key={x.id} onClick={() => { setMm(''); setOpen(x.id); }} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '13px 0', border: 'none', borderBottom: `1px solid ${F.line}`, background: 'none', textAlign: 'left', color: F.ink, fontFamily: F.sans, cursor: 'pointer' }}>
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 600 }}>{x.label}</span><span style={{ display: 'block', fontSize: 13, color: x.kind ? KIND[x.kind][1] : F.muted }}>{x.kind ? KIND[x.kind][0] : 'pas encore mesuré'}</span></span>
          {x.last && <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><b style={{ fontSize: 17, fontWeight: 680 }}>{n1(x.last.mm)} mm</b>{x.first && <span style={{ display: 'block', fontSize: 12.5, color: x.last.mm <= x.first.mm ? F.green : F.muted }}>{x.last.mm === x.first.mm ? 'stable' : `${x.last.mm < x.first.mm ? '−' : '+'}${n1(Math.abs(x.last.mm - x.first.mm))} mm`}</span>}</span>}
          <Icon name="chevronRight" size={18} color={F.muted} />
        </button>)}
      </div>
      {d.due && d.priority?.id !== 'pli' && <button onClick={() => { setMm(''); setOpen(d.zones[0]!.id); }} style={{ ...btn, width: '100%', marginTop: 14 }}>Faire le test du pli</button>}
    </div>
    {!!d.volume?.length && <div style={{ ...card, marginTop: 12 }}>
      <div style={{ fontWeight: 680, fontSize: 16 }}>Le muscle sous la peau</div>
      <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted, margin: '2px 0 14px' }}>Séries par semaine : faites sur tes 4 dernières semaines de sport, et prévues dans {d.minutes ?? 50} min</div>
      {d.volume.map(v => { const max = Math.max(1, v.sets, v.done ?? 0), low = v.done != null && v.done < v.sets * 0.6; return <div key={v.label} style={{ marginBottom: 15 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 15 }}><span style={{ fontWeight: 600 }}>{v.label}</span><span style={{ whiteSpace: 'nowrap' }}><b style={{ color: low ? F.gold : F.ink }}>{v.done ?? '–'}</b><span style={{ color: F.muted }}> sur {v.sets}</span></span></div>
        <div aria-hidden style={{ height: 8, borderRadius: 4, background: F.line, margin: '6px 0', overflow: 'hidden' }}><div style={{ width: `${(v.done ?? 0) / max * 100}%`, height: '100%', borderRadius: 4, background: low ? F.gold : F.green }} /></div>
        {v.force && <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted }}>{v.force.pct >= 3 ? `Force +${v.force.pct} %` : v.force.pct <= -3 ? `Force −${Math.abs(v.force.pct)} %` : 'Force stable'}{v.force.best.pct >= 3 && v.force.best.kg ? `, le mieux : ${v.force.best.name.toLowerCase()}, ${n1(v.force.best.kg)} kg × ${v.force.best.reps ?? '?'}` : ''}</div>}
      </div>; })}
      <div style={{ fontSize: 13.5, lineHeight: 1.45, color: F.muted, borderTop: `1px solid ${F.line}`, paddingTop: 12 }}>Vise au moins 10 séries par semaine et par zone. Une force qui monte pendant la sèche veut dire que ton muscle est gardé.</div>
    </div>}
    {!!d.equilibre?.paires.length && <div style={{ ...card, marginTop: 12 }}>
      <div style={{ fontWeight: 680, fontSize: 16 }}>Équilibre des muscles</div>
      <div style={{ fontSize: 13.5, color: F.muted, margin: '2px 0 12px' }}>Séries vraiment faites en 6 semaines, sur {d.equilibre.seances} séances</div>
      {d.equilibre.paires.map(p => { const t = Math.max(1, p.a.n + p.b.n); return <div key={p.id} style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5, fontWeight: 600 }}><span>{p.a.n} {p.a.label}</span><span style={{ color: p.ok ? F.ink : F.gold }}>{p.b.n} {p.b.label}</span></div>
        <div aria-hidden style={{ display: 'flex', gap: 3, height: 8, margin: '6px 0' }}><span style={{ width: `${p.a.n / t * 100}%`, borderRadius: 4, background: F.line }} /><span style={{ flex: 1, minWidth: 4, borderRadius: 4, background: p.ok ? F.green : F.gold }} /></div>
        <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted }}>{p.mot}</div>
      </div>; })}
      {d.equilibre.conseil && <div style={{ fontSize: 14.5, lineHeight: 1.45, borderTop: `1px solid ${F.line}`, paddingTop: 12 }}>{d.equilibre.conseil}</div>}
    </div>}
    {!!d.sessions?.length && <div style={{ ...card, marginTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><div style={{ fontWeight: 680, fontSize: 16 }}>Tes séances adaptées</div><div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted, marginTop: 2 }}>{d.mode ? 'Un exercice d’abdos lourd dans chaque séance, jamais au sol. Tu peux toujours le passer.' : 'Coupé : tes abdos sautent quand la séance est courte.'}</div></div>
        <button role="switch" aria-checked={!!d.mode} aria-label="Séances adaptées pour la peau" onClick={() => void mode(!d.mode)} style={{ width: 52, height: 32, flexShrink: 0, borderRadius: 16, border: 'none', padding: 3, background: d.mode ? F.green : F.line, cursor: 'pointer' }}><span style={{ display: 'block', width: 26, height: 26, borderRadius: 13, background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,.3)', transform: d.mode ? 'translateX(20px)' : 'none', transition: 'transform .2s' }} /></button>
      </div>
      {d.sessions.map((x, i) => <div key={x.label} style={{ borderTop: `1px solid ${F.line}` }}>
        <button aria-expanded={day === i} onClick={() => setDay(day === i ? -1 : i)} style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', border: 'none', background: 'none', textAlign: 'left', color: F.ink, fontFamily: F.sans, cursor: 'pointer' }}>
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{x.label.split(' · ')[0]!.replace(/^(.)(.*)$/, (_, a: string, b: string) => a + b.toLowerCase()).replace(/ ([ab])$/, y => y.toUpperCase())}</span><span style={{ fontSize: 13, color: F.muted }}>{x.fills.filter(f => f.fits !== false).reduce((n, f) => n + f.sets, 0)} séries sous la peau</span></span>
          <Icon name={day === i ? 'chevronDown' : 'chevronRight'} size={18} color={F.muted} />
        </button>
        {day === i && <div style={{ paddingBottom: 8 }}>{x.fills.map(f => <div key={f.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', opacity: f.fits === false ? 0.6 : 1 }}><span style={{ fontSize: 14.5, lineHeight: 1.35 }}>{f.name}<span style={{ display: 'block', fontSize: 13, color: f.skin ? F.green : F.muted }}>{f.fits === false ? 'seulement si tu as plus de temps' : f.skin ? 'ajouté pour la peau du ventre' : f.zone}</span></span><span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>{f.sets} × {f.reps}</span></div>)}</div>}
      </div>)}
    </div>}
    <div style={{ ...card, marginTop: 12 }}>
      <div style={{ fontWeight: 680, fontSize: 16, marginBottom: 4 }}>Aujourd’hui</div>
      {d.care.map(c => <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0' }}>
        <button disabled={c.auto} aria-label={c.label} aria-pressed={c.ok} onClick={() => void care(c.id, !c.ok)} style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 10, border: `1.5px solid ${c.ok ? F.green : F.line}`, background: c.ok ? F.green : 'transparent', display: 'grid', placeItems: 'center', padding: 0, opacity: 1, cursor: c.auto ? 'default' : 'pointer' }}>{c.ok && <Icon name="check" size={17} color="#fff" stroke={2.6} />}</button>
        <span style={{ flex: 1, fontSize: 15, lineHeight: 1.35 }}>{c.label}{c.auto && <span style={{ color: F.muted, fontSize: 13 }}> · coché tout seul</span>}</span><Info text={c.why} />
      </div>)}
    </div>
    <div style={{ ...card, marginTop: 12, paddingTop: 4, paddingBottom: 4 }}><div style={{ marginTop: -1 }}>
      {d.veins && <Fold first title="Tes veines" sub={d.veins.now}>
        {d.veins.tips.map((t, i) => <div key={t.title} style={{ marginTop: i ? 13 : 2 }}><div style={{ fontSize: 15, fontWeight: 600 }}>{t.title}</div><div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted }}>{t.text}</div></div>)}
      </Fold>}
      {!!d.works?.length && <Fold title="Ce qui marche, ce qui ne sert à rien" sub="Avant d’acheter une crème ou une ceinture">
        {([['Ce qui resserre vraiment', true], ['Ce qui ne sert à rien', false]] as const).map(([t, ok]) => <div key={t} style={{ marginBottom: ok ? 18 : 0 }}><div style={{ fontWeight: 640, fontSize: 14.5 }}>{t}</div>
          {d.works!.filter(w => w.ok === ok).map(w => <div key={w.title} style={{ display: 'flex', gap: 11, marginTop: 11 }}><Icon name={ok ? 'check' : 'x'} size={18} color={ok ? F.green : F.muted} stroke={2.4} style={{ marginTop: 1, flexShrink: 0 }} /><div><div style={{ fontSize: 15, fontWeight: 600 }}>{w.title}</div><div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted }}>{w.text}</div></div></div>)}</div>)}
      </Fold>}
      <Fold title="Le chemin complet" sub="La peau se resserre en 12 à 24 mois, à poids stable">
        {d.steps.map((s, i) => <div key={s.title} style={{ display: 'flex', gap: 12, paddingBottom: i < 2 ? 16 : 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}><span style={{ width: 13, height: 13, marginTop: 4, borderRadius: 7, boxSizing: 'border-box', background: s.now ? F.accent : 'transparent', border: `2px solid ${s.now ? F.accent : F.muted}` }} />{i < 2 && <span style={{ flex: 1, width: 2, background: F.line, marginTop: 4 }} />}</div>
          <div style={{ flex: 1 }}><div style={{ fontWeight: 640, fontSize: 15 }}>{s.title}{s.now && <span style={{ color: F.accent }}> · tu es ici</span>}</div><div style={{ fontSize: 13, color: F.muted }}>{s.when}</div><div style={{ fontSize: 14, lineHeight: 1.45, marginTop: 3 }}>{s.text}</div></div>
        </div>)}
        <div style={{ fontSize: 13, lineHeight: 1.45, color: F.muted, marginTop: 14 }}>Un pli de peau qui frotte, rougit ou s’infecte : montre-le à un médecin. Si elle te gêne encore après 18 mois de poids stable, un chirurgien plasticien peut te donner un avis.</div>
      </Fold>
    </div></div>
    <Sheet open={!!z} onClose={() => setOpen(null)} title={z?.label ?? ''}>
      {z && <div style={{ fontFamily: F.sans }}>
        <div style={{ fontSize: 15, lineHeight: 1.5 }}>{z.where} Pince la peau entre le pouce et l’index, tire un peu, et mesure l’épaisseur du pli avec une règle.</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><input value={mm} onChange={e => setMm(e.target.value)} inputMode="decimal" placeholder={z.last ? `Dernier : ${n1(z.last.mm)} mm` : 'Épaisseur (mm)'} style={{ ...input, flex: 1 }} /><button disabled={busy || !mm} onClick={() => void save(false)} style={{ ...btn, padding: '12px 20px' }}>OK</button></div>
        {next && !!mm && <button disabled={busy} onClick={() => void save(true)} style={{ ...ghostBtn, width: '100%', marginTop: 8 }}>Noter et passer à : {next.label}</button>}
        {z.advice && <div style={{ marginTop: 16, fontSize: 15, lineHeight: 1.5 }}><b style={{ color: KIND[z.kind!][1] }}>{n1(z.last!.mm)} mm le {fmt(z.last!.date)} :</b> {z.advice}</div>}
        {z.points.length > 1 && <div style={{ marginTop: 12 }}><LineChart points={z.points.map(p => ({ x: p.date, y: p.mm }))} unit="mm" color={F.blue} /></div>}
        {z.exercises.length > 0 && <div style={{ marginTop: 18 }}><div style={{ fontWeight: 680, fontSize: 15.5, marginBottom: 4 }}>Ce qui remplit dessous, dans ton programme</div>{z.exercises.map(e => <div key={e.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: `1px solid ${F.line}` }}><span style={{ fontSize: 15 }}>{e.name}<span style={{ display: 'block', fontSize: 13, color: F.muted }}>{e.session} · {e.sets} × {e.reps}</span></span>{e.best && <span style={{ textAlign: 'right', fontSize: 14.5, fontWeight: 640, whiteSpace: 'nowrap' }}>{e.best}<span style={{ display: 'block', fontSize: 12, fontWeight: 400, color: F.muted }}>à battre</span></span>}</div>)}</div>}
        {z.id === 'flancs' && <div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted, marginTop: 12 }}>Aucun exercice ne fait fondre les poignées. Un dos plus large rend la taille plus fine à l’œil.</div>}
      </div>}
    </Sheet>
  </>;
}
