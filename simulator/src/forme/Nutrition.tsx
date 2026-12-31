// ANALYSE DES REPAS (30/12/2026) : tout vient de /api/forme/food/pro, calculé depuis ses vrais repas, sa montre et sa balance.
import { useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { F, card, Bar, Info, Retry, Section, Spinner } from './ui.tsx';
import type { FoodBudget, FoodPro, Micro } from './api.ts';

const nf = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/\u202f/g, '\u00a0');
const dec = (n: number) => n >= 1000 ? nf(n) : String(n).replace('.', ',');
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const TRACK = 'var(--f-line)', MUTED = { color: F.muted, fontSize: 13, lineHeight: 1.5 } as const;
const Row = ({ children }: { children: ReactNode }) => <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>{children}</div>;
const Fact = ({ v, l, color = F.ink }: { v: ReactNode; l: string; color?: string }) => (
  <div style={{ minWidth: 0 }}><div style={{ fontSize: 21, fontWeight: 680, letterSpacing: '-0.02em', color }}>{v}</div><div style={{ fontSize: 12.5, color: F.muted, lineHeight: 1.35 }}>{l}</div></div>
);

/** Une barre coupée en parts, avec sa légende chiffrée dessous. */
function Split({ parts, unit }: { parts: Array<{ label: string; v: number; color: string; why?: string }>; unit: string }) {
  const tot = parts.reduce((a, p) => a + p.v, 0) || 1;
  return (
    <>
      <div style={{ display: 'flex', gap: 3, height: 14 }}>{parts.filter(p => p.v > 0).map(p => <motion.div key={p.label} initial={{ flexGrow: 0 }} animate={{ flexGrow: p.v / tot }} transition={{ duration: 0.7 }} style={{ flexBasis: 0, background: p.color, borderRadius: 5 }} />)}</div>
      <div style={{ display: 'grid', gap: 9, marginTop: 14 }}>{parts.map(p => (
        <div key={p.label} style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 14.5 }}>
          <i style={{ width: 10, height: 10, borderRadius: 3, background: p.color, flexShrink: 0 }} /><span>{p.label}</span>{p.why && <Info text={p.why} />}
          <b style={{ marginInlineStart: 'auto', fontWeight: 650 }}>{nf(p.v)} {unit}</b>
        </div>))}</div>
    </>
  );
}

function Micros({ list, day: today }: { list: Micro[]; day: boolean }) {
  const [open, setOpen] = useState('');
  const line = (m: Micro) => {
    const r = m.value / m.ref, bad = m.max && r > 1, low = !m.max && !today && r < 0.7;
    const color = bad ? F.red : low ? F.gold : m.max ? F.blue : F.green;
    const say = m.max ? (bad ? `${dec(Math.round((m.value - m.ref) * 10) / 10)} ${m.unit} de trop` : 'sous la limite') : r >= 1 ? 'atteint' : today ? `encore ${dec(Math.round((m.ref - m.value) * 10) / 10)} ${m.unit}` : low ? 'trop bas' : 'presque';
    return (
      <button key={m.id} onClick={() => setOpen(o => o === m.id ? '' : m.id)} aria-expanded={open === m.id} style={{ display: 'block', width: '100%', minHeight: 44, padding: '9px 0', border: 'none', background: 'none', color: F.ink, fontFamily: 'inherit', textAlign: 'start', cursor: 'pointer' }}>
        <Row><span style={{ fontSize: 14.5, fontWeight: 600 }}>{m.label}</span><span style={{ fontSize: 13.5, color: F.muted }}><b style={{ color: F.ink, fontWeight: 650 }}>{dec(m.value)}</b> / {m.max ? 'max ' : ''}{nf(m.ref)} {m.unit}</span></Row>
        <div style={{ margin: '7px 0 5px' }}><Bar value={m.value} max={m.ref} color={color} track={TRACK} /></div>
        <div style={{ fontSize: 12.5, color: bad ? F.red : F.muted }}>{say}</div>
        {open === m.id && <div style={{ ...MUTED, marginTop: 5 }}>{m.tip}</div>}
      </button>
    );
  };
  return (
    <div style={{ ...card, paddingBottom: 8 }}>
      <div style={{ fontWeight: 650, fontSize: 15, marginBottom: 2 }}>À atteindre</div>{list.filter(m => !m.max).map(line)}
      <div style={{ fontWeight: 650, fontSize: 15, margin: '12px 0 2px', paddingTop: 12, borderTop: `1px solid ${F.line}` }}>À ne pas dépasser</div>{list.filter(m => m.max).map(line)}
    </div>
  );
}

const STATE = { ok: { c: F.green, l: 'en déficit' }, over: { c: F.red, l: 'au-dessus' }, missing: { c: F.gold, l: 'repas manquant' }, none: { c: 'var(--f-line)', l: 'rien de noté' } } as const;
function Month({ m, bulk }: { m: NonNullable<FoodPro['month']>; bulk: boolean }) {
  const [sel, setSel] = useState<string | null>(null);
  const s = m.days.find(d => d.date === sel), pad = (new Date(`${m.days[0]!.date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return (
    <div style={card}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '14px 12px' }}>
        <Fact v={`${nf(m.eaten)} kcal`} l="mangées par jour" /><Fact v={`${nf(m.burn)} kcal`} l="brûlées par jour" />
        <Fact v={`${nf(Math.abs(m.deficit))} kcal`} l={m.deficit >= 0 ? 'de déficit par jour' : 'de surplus par jour'} color={(m.deficit >= 0) !== bulk ? F.green : F.red} /><Fact v={`${m.protein} g`} l={`de protéines pour ${m.proteinGoal} g visés`} color={m.protein >= m.proteinGoal * 0.9 ? F.green : F.gold} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6, margin: '18px 0 10px' }}>
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((l, i) => <div key={i} style={{ textAlign: 'center', fontSize: 12, color: F.muted }}>{l}</div>)}
        {Array.from({ length: pad }, (_, i) => <span key={`p${i}`} />)}
        {m.days.map(d => <button key={d.date} onClick={() => setSel(x => x === d.date ? null : d.date)} aria-label={`${day(d.date)} : ${STATE[d.state].l}`} style={{ height: 38, border: `2px solid ${sel === d.date ? F.ink : 'transparent'}`, borderRadius: 11, background: d.state === 'none' ? STATE.none.c : `color-mix(in srgb, ${STATE[d.state].c} 24%, transparent)`, color: d.state === 'none' ? F.muted : F.ink, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', padding: 0 }}>{Number(d.date.slice(8))}</button>)}
      </div>
      {s ? <div style={{ ...MUTED, color: F.ink }}><b>{day(s.date).replace(/^./, c => c.toUpperCase())}</b><br />{s.state === 'none' ? 'Aucun repas noté ce jour-là.' : `${nf(s.eaten)} kcal mangées, ${nf(s.burn)} brûlées, ${s.p} g de protéines.${s.state === 'missing' ? ' Il manque sûrement un repas : ce jour ne compte pas.' : ''}`}</div>
        : <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 12.5, color: F.muted }}>{(['ok', 'over', 'missing', 'none'] as const).map(k => <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: 3, background: STATE[k].c }} />{k === 'ok' && bulk ? 'en surplus' : k === 'over' && bulk ? 'en dessous' : STATE[k].l}</span>)}</div>}
    </div>
  );
}

const Ranked = ({ rows, color }: { rows: Array<{ name: string; v: number; right: string; sub: string }>; color: string }) => {
  const max = Math.max(...rows.map(r => r.v), 1);
  return <div style={{ ...card, display: 'grid', gap: 14 }}>{rows.map(r => <div key={r.name}><Row><span style={{ fontSize: 14.5, fontWeight: 600, minWidth: 0 }}>{r.name}</span><b style={{ fontSize: 14.5, fontWeight: 650, whiteSpace: 'nowrap' }}>{r.right}</b></Row><div style={{ margin: '6px 0 4px' }}><Bar value={r.v} max={max} color={color} track={TRACK} /></div><div style={{ fontSize: 12.5, color: F.muted }}>{r.sub}</div></div>)}</div>;
};

export function MealMicros({ m }: { m: Record<string, number> }) {
  const rows = [['fi', 'Fibres', 'g'], ['su', 'Sucres', 'g'], ['sa', 'Gras saturé', 'g'], ['se', 'Sel', 'g']] as const;
  return <div style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginBottom: 12, padding: 14 }}>{rows.map(([k, l, u]) => <div key={k}><div style={{ fontSize: 16, fontWeight: 660 }}>{dec(Math.round((m[k] ?? 0) * 10) / 10)} {u}</div><div style={{ fontSize: 12, color: F.muted }}>{l}</div></div>)}</div>;
}

export default function Nutrition({ d, err, onRetry, b }: { d: FoodPro | null; err: string; onRetry: () => void; b: FoodBudget }) {
  if (!d) return err ? <Retry text={err} onRetry={onRetry} /> : <div style={{ padding: 50, display: 'grid', placeItems: 'center' }}><Spinner /></div>;
  const t = d.today, m = d.month, x = d.metabolism, bulk = b.mode === 'surplus', C = [F.accent, F.gold, F.violet], slotMax = Math.max(...d.slots.map(s => s.share), 1);
  return (
    <div>
      {d.notes.length > 0 && !t.sick && <><Section a="À savoir" /><div style={{ ...card, display: 'grid', gap: 12 }}>{d.notes.slice(0, 5).map(n => <div key={n} style={{ fontSize: 14.5, lineHeight: 1.5 }}>{n}</div>)}</div></>}
      {t.sick && <div style={{ ...card, fontSize: 14.5, lineHeight: 1.5 }}>Tu es malade : mange à ta faim et bois souvent. Les chiffres sont là pour information, sans objectif à tenir.</div>}

      <Section a="Tes calories brûlées" /><div style={card}><div style={{ fontSize: 26, fontWeight: 680, letterSpacing: '-0.03em', marginBottom: 12 }}>{nf(b.burn)} kcal <span style={{ fontSize: 14, fontWeight: 500, color: F.muted, letterSpacing: 0 }}>sur la journée</span></div><Split unit="kcal" parts={t.burn.map((p, i) => ({ label: p.label, v: p.kcal, color: C[i]!, why: p.why }))} /></div>

      <Section a="Dans ton assiette aujourd’hui" />
      {!t.energy ? <div style={{ ...card, ...MUTED, fontSize: 14 }}>Rien de noté aujourd’hui. Prends ton premier plat en photo et tout s’affiche ici.</div> : <>
        <div style={{ ...card, marginBottom: 10 }}><div style={{ fontWeight: 650, fontSize: 15, marginBottom: 12 }}>D’où viennent tes calories</div><Split unit="%" parts={[{ label: 'Protéines', v: t.energy.p, color: F.blue }, { label: 'Glucides', v: t.energy.c, color: F.gold }, { label: 'Lipides', v: t.energy.f, color: F.accent }]} /></div>
        <div style={{ ...card, marginBottom: 10 }}><div style={{ fontWeight: 650, fontSize: 15 }}>Protéines à chaque repas</div><div style={{ ...MUTED, marginBottom: 12 }}>25 g ou plus par repas : la dose qui construit du muscle.</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>{t.protein.map((p, i) => <div key={i}><Row><span style={{ fontSize: 14, minWidth: 0 }}><span style={{ color: F.muted }}>{p.time.replace(/^0/, '').replace(':', ' h ')}</span> {p.slot}</span><b style={{ fontSize: 14.5, whiteSpace: 'nowrap', color: p.p >= 25 ? F.green : F.ink }}>{p.p} g</b></Row><div style={{ marginTop: 6 }}><Bar value={p.p} max={40} color={p.p >= 25 ? F.green : F.blue} track={TRACK} /></div></div>)}</div></div>
        {t.known > 0.6 ? <Micros list={t.micros} day /> : <div style={{ ...card, ...MUTED }}>Fibres, sucres et sel : Dzaryx cherche encore les valeurs de ces aliments. Reviens dans une minute.</div>}
        <div style={{ ...MUTED, margin: '8px 2px 0', fontSize: 12.5 }}>Fibres, sucres, sel et minéraux sont estimés aliment par aliment. Touche une ligne pour savoir où en trouver.</div></>}

      <Section a={bulk ? 'Ton mois' : 'Ton mois de sèche'} />
      {m ? <><Month m={m} bulk={bulk} /><div style={{ ...MUTED, margin: '8px 2px 0', fontSize: 12.5 }}>Moyennes sur les {m.logged} jours où tous les repas sont notés.</div></> : <div style={{ ...card, ...MUTED }}>Le mois s’affiche dès le premier jour complet noté.</div>}

      <Section a="Ta vraie dépense" />
      <div style={card}>{x ? <><div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}><Fact v={`${nf(x.kcal)} kcal`} l="par jour, d’après ta balance" color={F.accent} />{x.watch > 0 && <Fact v={`${nf(x.watch)} kcal`} l="par jour, d’après ta montre" />}</div>
        <div style={{ ...MUTED, marginTop: 12 }}>Du {short(x.from)} au {short(x.to)}, tu as {x.kgWeek <= 0 ? 'perdu' : 'pris'} {dec(Math.abs(x.kgWeek))} kg par semaine en mangeant ce que tu as noté. Un kilo de gras vaut 7 700 kcal : le calcul donne ce que ton corps brûle vraiment.</div></> : <div style={MUTED}>Ta balance peut dire ce que ton corps brûle vraiment. {d.metabolismWhy}</div>}</div>

      {d.top.length > 0 && <><Section a="Ce qui pèse le plus" /><Ranked color={F.accent} rows={d.top.map(f => ({ name: f.name, v: f.kcal, right: `${nf(f.kcal)} kcal`, sub: `${f.share} % de tes calories, mangé ${f.n} fois en 28 jours` }))} /></>}
      {d.topProtein.length > 0 && <><Section a="Tes meilleures protéines" /><Ranked color={F.blue} rows={d.topProtein.map(f => ({ name: f.name, v: f.p, right: `${nf(f.p)} g`, sub: `${f.per100} g pour 100 g, mangé ${f.n} fois` }))} /></>}
      {d.micros.length > 0 && <><Section a="Ta moyenne sur 28 jours" /><Micros list={d.micros} day={false} /></>}
      {d.slots.length > 0 && <><Section a="Quand tu manges" /><div style={card}><div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 11 }}>{d.slots.map(s => <div key={s.label} style={{ display: 'grid', gridTemplateColumns: '84px 1fr 44px', alignItems: 'center', gap: 10, fontSize: 14 }}><span>{s.label}</span><Bar value={s.share} max={slotMax} color={F.violet} track={TRACK} h={8} /><b style={{ textAlign: 'end', fontWeight: 650 }}>{s.share} %</b></div>)}</div>
        {d.habits.length > 0 && <div style={{ display: 'grid', gap: 9, marginTop: 14, paddingTop: 14, borderTop: `1px solid ${F.line}` }}>{d.habits.map(h => <Row key={h.label}><span style={{ fontSize: 14 }}>{h.label}<span style={{ display: 'block', fontSize: 12.5, color: F.muted }}>{h.sub}</span></span><b style={{ fontSize: 15, fontWeight: 660, whiteSpace: 'nowrap' }}>{h.value}</b></Row>)}</div>}</div></>}
      <div style={{ height: 10 }} />
    </div>
  );
}
