import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { weighMsg, get, forme, errText, vibrate } from './api.ts';
import { Retry, F, card, darkCard, btn, ghostBtn, input, Ring, Bar, LineChart, Spinner, Info, dec, Seg, useStored } from './ui.tsx';
import { Ico, Icon } from '../components/ui/Icon.tsx';
import WeighIns from './WeighIns.tsx';
import { EnergyChart, useFoodWeek } from './WeekCharts.tsx';

// 🔪 SÈCHE (Kouider 01/11) — remplace « Course » pour lui seul (son ami garde Course). Musculation + sèche, le meilleur de
// 20 applis (MacroFactor, Happy Scale, RP Diet, Carbon, Hevy, Strong, Alpha Progression, Whoop, Gravl, Fitbod…), calculé
// sur ses vraies données par /api/forme/cut (backend forme-cut.ts), sans IA.
export interface Cut {
  today: string; start: string; weeksIn: number; sick?: boolean; deficit: number;
  weight: { current: number; trend?: number; last: { date: string; kg: number } | null; goalKg: number | null; toLose: number; eta: string | null; rateWeek: number | null; ratePct: number | null; points: Array<{ date: string; kg: number; trend: number }>; loggedToday: boolean };
  adaptive: { tdee: number; vsWatch: number; days: number } | null; adaptiveWhy?: string; avgEaten: number | null; avgBurnWatch: number | null;
  week: Array<{ date: string; logged: boolean; deficitOk: boolean; proteinOk: boolean }>;
  lifts: Array<{ name: string; now: number; before: number | null; pct: number | null; date: string; kg?: number; reps?: number }>; dropping: string[];
  score: number; parts: Array<{ k: string; ok: boolean; pending?: boolean; pts: number; hint: string }>;
  decision: { text: string; deficit: number | null; level: 'ok' | 'up' | 'down' | 'wait' | 'break' };
  waist: Array<{ date: string; cm: number }>; protein: { goal: number; perKg: number };
  fat?: { pct: number; fatKg: number; leanKg: number; absKg: number; atFloorPct: number | null; absEta: string | null; neck: number } | null; neck?: number | null;
  compo?: { points: Array<{ date: string; fat: number; muscle?: number; water?: number; leanKg: number | null; fatKg: number | null }>; last: { date: string; fat: number; muscle?: number; water?: number; leanKg: number | null; fatKg: number | null } | null; ref?: string | null; dFat?: number | null; dLean?: number | null; verdict?: string; suspect?: { date: string; fat: number; water?: number } | null } | null;
}
const H2 = ({ children }: { children: string }) => <div style={{ fontSize: 19, fontWeight: 700, margin: '22px 2px 10px' }}>{children}</div>;
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** 74.9 → « 74,9 » */
const n1 = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const dow = (d: string) => 'DLMMJVS'[new Date(`${d}T12:00:00Z`).getUTCDay()];

export default function CutScreen({ toast, onSkin }: { toast: (t: string) => void; onSkin: () => void }) {
  const [view, setView] = useStored<'jour' | 'corps'>('forme:cut:view', 'jour', ['jour', 'corps']);
  const [c, setC] = useState<Cut | null>(null);
  const fw = useFoodWeek();
  const [err, setErr] = useState('');
  const [kg, setKg] = useState('');
  const [cm, setCm] = useState('');
  const [neck, setNeck] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => get<Cut>('/api/forme/cut').then(x => { setC(x); setErr(''); }).catch(e => setErr(errText(e)));
  useEffect(() => { void load(); }, []);

  const logW = async () => {
    const v = Number(kg.replace(',', '.')); if (!(v > 30 && v < 250)) return toast('Poids invalide');
    setBusy(true); try { const o = await forme.log('weight', { kg: v }); setKg(''); vibrate(40); toast(weighMsg(o, v)); await load(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const logWaist = async () => {
    const v = Number(cm.replace(',', '.')); if (!(v > 40 && v < 200)) return toast('Tour de taille invalide');
    setBusy(true); try { await forme.log('measures', { measures: { taille: v } }); setCm(''); toast('📏 Tour de taille noté'); await load(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const logNeck = async () => {
    const v = Number(neck.replace(',', '.')); if (!(v > 25 && v < 60)) return toast('Tour de cou invalide (cm)');
    setBusy(true); try { await forme.log('measures', { measures: { cou: v } }); setNeck(''); toast('📏 Tour de cou noté'); await load(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const apply = async (d: number) => {
    setBusy(true);
    try { await forme.cutApply(d); toast(d ? `✅ Nouveau déficit : ${d} kcal/jour` : '✅ Semaine au maintien'); await load(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };

  if (!c) return <div style={{ padding: 40, display: 'flex', justifyContent: 'center' }}>{err ? <Retry text={err} onRetry={() => { setErr(''); void load(); }} /> : <Spinner />}</div>;
  const w = c.weight;
  const nOk = c.parts.filter(p => p.ok).length;
  const sc = nOk === 0 ? 'rgba(255,255,255,0.35)' : c.score >= 80 ? F.green : c.score >= 55 ? F.gold : F.accent;
  const rateColor = w.ratePct == null ? F.muted : w.ratePct > 1.1 ? F.red : w.ratePct < 0.25 ? F.gold : F.green;
  const lvl = { ok: ['✅', F.green], up: ['🍽️', F.gold], down: ['📉', F.blue], wait: ['⏳', F.muted], break: ['🛑', F.violet] }[c.decision.level];

  return (
    <div style={{ padding: '0 14px', overflowX: 'hidden' }}>
      <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em', padding: '4px 2px' }}>Sèche</div>
      <div style={{ fontSize: 14, color: F.muted, margin: '0 2px 14px', lineHeight: 1.4, display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>Semaine {c.weeksIn + 1} · {c.sick ? 'en pause, tu guéris' : `déficit ${c.deficit} kcal`} · {c.protein.goal} g protéines<Info text={<>Perdre le gras, garder (et monter) le muscle. {c.protein.goal} g de protéines = {c.protein.perKg} g par kg.<br /><br /><b>Les 5 règles :</b> charges lourdes (baisse les séries si fatigué, jamais la charge) · {c.protein.goal} g de protéines sur 3-4 repas · 8 000 pas minimum · au lit à 23 h · photo de chaque repas.</>} /></div>

      <div style={{ marginBottom: 14 }}><Seg value={view} onChange={setView} items={[['jour', 'Ma journée'], ['corps', 'Mon corps']]} /></div>
      {view === 'jour' && <>
      {/* Score du jour */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} style={{ ...darkCard, display: 'flex', gap: 16, alignItems: 'center' }}>
        {/* 04/12 « FORME pro » : plus de « 0 / 100 » au réveil (ressemblait à un échec) → objectifs remplis au fil de la journée */}
        <Ring value={nOk} max={Math.max(1, c.parts.length)} size={Math.min(112, Math.round(window.innerWidth * 0.28))} stroke={11} color={sc}><div style={{ textAlign: 'center' }}><div style={{ fontSize: 30, fontWeight: 680 }}>{nOk}<span style={{ fontSize: 17, opacity: 0.6 }}>/{c.parts.length}</span></div><div style={{ fontSize: 11, opacity: 0.7 }}>objectifs</div></div></Ring>
        <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 5 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Ta journée de sèche</div>
          {c.parts.map(p => <div key={p.k} style={{ display: 'flex', gap: 7, fontSize: 12.5, lineHeight: 1.3, alignItems: 'flex-start' }}><span style={{ width: 15, height: 15, flexShrink: 0, display: 'flex' }}>{p.ok ? <Icon name="checkCircle" size={15} color="#34d399" /> : p.pending ? <Icon name="clock" size={15} color="rgba(255,255,255,0.6)" /> : <span style={{ width: 12, height: 12, margin: 1.5, boxSizing: 'border-box', borderRadius: 6, border: '1.5px solid rgba(255,255,255,0.3)' }} />}</span><span style={{ minWidth: 0 }}><span style={{ fontWeight: 600 }}>{p.k}</span> <span style={{ opacity: 0.65 }}>{p.hint}</span></span></div>)}
        </div>
      </motion.div>

      {/* Bilan / décision */}
      <div style={{ ...card, marginTop: 12, borderLeft: `4px solid ${lvl[1]}` }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>{lvl[0]} Bilan de la semaine</div>
        <div style={{ fontSize: 14, lineHeight: 1.45 }}>{c.decision.text}</div>
        {c.decision.deficit != null && c.decision.deficit !== c.deficit && <button disabled={busy} onClick={() => void apply(c.decision.deficit!)} style={{ ...btn, marginTop: 10, width: '100%' }}>{c.decision.deficit ? `Appliquer : déficit ${c.decision.deficit} kcal` : 'Passer 1 semaine au maintien'}</button>}
        {c.decision.level === 'break' && c.deficit === 0 && <button disabled={busy} onClick={() => void apply(500)} style={{ ...ghostBtn, marginTop: 10, width: '100%' }}>Reprendre la sèche (500 kcal)</button>}
      </div>

      {/* Poids tendance */}
      <H2>Poids</H2>
      <div style={card}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between' }}>
          {/* 02/11 : il se pèse 79,4 et voyait 80,1 (la tendance) en gros → le gros chiffre = SA pesée, la tendance en dessous */}
          <div><div style={{ fontSize: 34, fontWeight: 680, letterSpacing: '-0.02em' }}>{n1(w.last?.kg ?? w.current)}<span style={{ fontSize: 16, color: F.muted }}> kg</span></div><div style={{ fontSize: 12, color: F.muted }}>{w.last ? <>pesée du {fmt(w.last.date)}<br />tendance {n1(w.trend ?? w.current)} kg<Info text="La tendance = une moyenne qui ignore l'eau du jour. Le chiffre de la balance saute de ±1 kg (eau, sel) : on suit la tendance. Pèse-toi le matin, à jeun, après les toilettes. La courbe complète est dans Progrès." /></> : 'tendance lissée'}</div></div>
          <div style={{ textAlign: 'right', flexShrink: 0, paddingTop: 12, whiteSpace: 'nowrap' }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: rateColor }}>{w.rateWeek != null ? `${w.rateWeek > 0 ? '−' : '+'}${String(Math.abs(w.rateWeek)).replace('.', ',')} kg/sem` : '—'}</div>
            <div style={{ fontSize: 12, color: F.muted }}>{w.ratePct != null ? `${String(w.ratePct).replace('.', ',')} % par semaine` : '5 pesées sur 7 j'}</div>
          </div>
        </div>
        {w.goalKg && <div style={{ marginTop: 6 }}><div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 5 }}><span>Objectif {dec(w.goalKg)} kg · encore {n1(Math.max(0, (w.last?.kg ?? w.current) - w.goalKg))} kg</span><b>{w.eta ? `vers le ${fmt(w.eta)}` : ''}</b></div><Bar value={Math.max(0, (w.points[0]?.trend ?? w.current) - w.current)} max={Math.max(0.1, (w.points[0]?.trend ?? w.current) - w.goalKg)} color={F.violet} track={F.bg2} /></div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <input value={kg} onChange={e => setKg(e.target.value)} inputMode="decimal" placeholder={w.loggedToday ? 'Déjà pesé, corriger ?' : 'Poids ce matin (kg)'} style={{ ...input, flex: 1 }} />
          <button disabled={busy || !kg} onClick={() => void logW()} style={{ ...btn, padding: '12px 18px' }}>OK</button>
        </div>
        <WeighIns onChanged={() => load()} toast={toast} />
      </div>

      {/* Vraie dépense */}
      <H2>Ta vraie dépense</H2>
      <div style={card}>
        {c.adaptive ? <>
          <div style={{ fontSize: 30, fontWeight: 680 }}>{c.adaptive.tdee} <span style={{ fontSize: 15, color: F.muted }}>kcal/jour</span></div>
          <div style={{ fontSize: 13.5, lineHeight: 1.45, marginTop: 4 }}>Calculée sur {c.adaptive.days} jours : ce que tu as VRAIMENT mangé ({c.avgEaten} kcal en moyenne) + ce que ton poids a vraiment fait. Ta montre dit {c.avgBurnWatch} kcal → elle {c.adaptive.vsWatch >= 0 ? 'sous-estime' : 'surestime'} de {Math.abs(c.adaptive.vsWatch)} kcal.</div>
        </> : <div style={{ fontSize: 14, lineHeight: 1.45 }}><Ico e="🧮" />{c.avgBurnWatch ? <>Ta montre dit <b>{c.avgBurnWatch} kcal par jour</b>. Je vérifie ce chiffre avec tes repas et ton poids : il faut 10 jours complets et 3 pesées.</> : 'Il faut 10 jours de repas notés et 3 pesées pour calculer ta vraie dépense.'}{c.adaptiveWhy ? <Info text={c.adaptiveWhy} /> : null}</div>}
      </div>

      {/* 7 jours */}
      <H2>7 derniers jours</H2>
      {fw && <EnergyChart days={fw} title="Ton déficit" scaleKcal={w.rateWeek != null && w.rateWeek > 0 ? Math.round(w.rateWeek * 1100 / 10) * 10 : null} />}
      <div style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, textAlign: 'center' }}>
        {c.week.map(d => <div key={d.date} style={{ display: 'grid', gap: 4, fontSize: 11.5 }}>
          <div style={{ color: F.muted, fontWeight: 600 }}>{dow(d.date)}</div>
          <div title="Déficit" style={{ height: 26, borderRadius: 8, background: !d.logged ? F.bg2 : d.deficitOk ? 'color-mix(in srgb, #1f9d5c 14%, var(--f-card))' : 'color-mix(in srgb, #e5322d 14%, var(--f-card))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{!d.logged ? '·' : d.deficitOk ? <Icon name="flame" size={15} color="#1f9d5c" /> : <Icon name="x" size={14} color="#e5322d" />}</div>
          <div title="Protéines" style={{ height: 26, borderRadius: 8, background: !d.logged ? F.bg2 : d.proteinOk ? 'color-mix(in srgb, #1f63f0 14%, var(--f-card))' : 'color-mix(in srgb, #e09a12 14%, var(--f-card))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{!d.logged ? '·' : d.proteinOk ? <Icon name="check" size={15} color="#1f63f0" stroke={2.4} /> : '—'}</div>
        </div>)}
        <div style={{ gridColumn: '1 / -1', fontSize: 12, color: F.muted, marginTop: 4, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>Déficit · protéines<Info text="1re ligne : déficit tenu · 2e ligne : protéines ≥ 90 % · « · » = repas pas notés ou journée incomplète." /></div>
      </div>

      </>}
      {view === 'corps' && <>
      <button onClick={onSkin} style={{ ...card, width: '100%', display: 'flex', alignItems: 'center', gap: 12, textAlign: 'start', color: F.ink, fontFamily: F.sans, cursor: 'pointer' }}><Icon name="layers" size={21} color={F.accent} /><span style={{ flex: 1 }}><span style={{ display: 'block', fontSize: 16, fontWeight: 660 }}>Peau et muscle</span><span style={{ fontSize: 13.5, color: F.muted }}>Maintenant dans Progrès, onglet Peau</span></span><Icon name="chevronRight" size={18} color={F.muted} /></button>
      {/* Force */}
      <H2>Ta force pendant la sèche</H2>
      <div style={card}>
        {c.lifts.length ? c.lifts.map(l => <div key={l.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: `1px solid ${F.line}` }}>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600, fontSize: 14.5, lineHeight: 1.25 }}>{l.name}</div><div style={{ fontSize: 12, color: F.muted }}>{fmt(l.date)}{l.kg ? ` · max estimé ≈ ${Math.round(l.now)} kg` : ''}</div></div>
          <div style={{ fontWeight: 680, whiteSpace: 'nowrap' }}>{l.kg ? <>{String(l.kg).replace('.', ',')} kg <span style={{ color: F.muted, fontWeight: 600 }}>× {l.reps}</span></> : `${dec(l.now)} kg`}</div>
          <div style={{ minWidth: 62, textAlign: 'right', fontSize: 13, fontWeight: 700, color: l.pct == null ? F.muted : l.pct <= -5 ? F.red : l.pct >= 0 ? F.green : F.gold }}>{l.pct == null ? 'nouveau' : `${l.pct > 0 ? '+' : l.pct < 0 ? '−' : ''}${String(Math.abs(l.pct)).replace('.', ',')} %`}</div>
        </div>) : <div style={{ fontSize: 14, color: F.muted }}>Note tes séries (kg × reps) pendant la séance : je surveille que tu ne perds pas de force.</div>}
        <div style={{ fontSize: 12, color: F.muted, marginTop: 8, display: 'flex', alignItems: 'center' }}>Ta meilleure série récente<Info text="En sèche, garder ses charges = garder son muscle. Si un exercice baisse de plus de 5 % en 2 semaines, je te le dis et on ajuste." /></div>
      </div>

      {/* Tour de taille */}
      <H2>Tour de taille</H2>
      <div style={card}>
        {c.waist.length >= 2 ? <LineChart points={c.waist.map(x => ({ x: x.date, y: x.cm }))} unit="cm" color={F.green} /> : <div style={{ fontSize: 14, color: F.muted }}>{c.waist.length ? `${c.waist[0]!.cm} cm le ${fmt(c.waist[0]!.date).replace(/\.$/, '')}.` : ''} Mesure-le 1 fois par semaine au nombril : c'est LE chiffre qui prouve que tu perds du gras et pas du muscle.</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <input value={cm} onChange={e => setCm(e.target.value)} inputMode="decimal" placeholder="Tour de taille (cm)" style={{ ...input, flex: 1 }} />
          <button disabled={busy || !cm} onClick={() => void logWaist()} style={{ ...btn, padding: '12px 18px' }}>OK</button>
        </div>
      </div>

      {/* 13/11 : % de graisse (US Navy) + quand les abdos se voient */}
      <H2>Gras & abdos</H2>
      <div style={card}>
        {c.fat ? <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 34, fontWeight: 680 }}>{String(c.fat.pct).replace('.', ',')} <span style={{ fontSize: 16, color: F.muted }}>% de gras</span></div>
            <div style={{ fontSize: 13, color: F.muted }}>{String(c.fat.fatKg).replace('.', ',')} kg de gras · {String(c.fat.leanKg).replace('.', ',')} kg de muscle, os, eau</div>
          </div>
          <div style={{ height: 10, borderRadius: 5, background: `linear-gradient(90deg, ${F.green} 0%, ${F.green} 24%, #f5c542 24%, #f5c542 40%, #f08a5d 40%)`, position: 'relative', marginTop: 12 }}>
            <div style={{ position: 'absolute', left: `${Math.min(98, Math.max(0, c.fat.pct / 50 * 100))}%`, top: -4, width: 4, height: 18, borderRadius: 2, background: F.ink }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: F.muted, marginTop: 4 }}><span>abdos visibles ≤ 12 %</span><span>20 %</span><span>50 %</span></div>
          <div style={{ fontSize: 14, lineHeight: 1.45, marginTop: 10 }}>
            {c.fat.pct <= 12 ? '🔥 Abdos visibles : tu y es. Maintenant on construit (pecs, bras) sans reprendre de gras.'
              : c.fat.atFloorPct != null ? <><Ico e="🎯" />À <b>{dec(w.goalKg)} kg</b> (ton plancher) tu seras vers <b>{String(c.fat.atFloorPct).replace('.', ',')} %</b>. Pour descendre à 12 % sans passer sous {dec(w.goalKg)} kg : <b>recomposition</b> — muscle en plus, gras en moins, à poids stable.</>
              : <><Ico e="🎯" />Abdos visibles (~12 %) vers <b>{String(c.fat.absKg).replace('.', ',')} kg</b>{c.fat.absEta ? <> — à ton rythme, vers le <b>{fmt(c.fat.absEta)}</b></> : ''}, si tu gardes tes charges.</>}
          </div>
          <div style={{ fontSize: 11.5, color: F.muted, marginTop: 6, display: 'flex', alignItems: 'center' }}>Estimation ±3 %<Info text="Méthode US Navy (taille + cou + hauteur), précision ±3 %. Mesure la taille au nombril, le cou sous la pomme d'Adam." /></div>
        </> : <div style={{ fontSize: 14, color: F.muted, lineHeight: 1.45 }}>{c.waist.length ? 'Il me manque ton tour de cou (sous la pomme d\'Adam) pour calculer ton % de gras et la date de tes abdos visibles.' : 'Note ton tour de taille ci-dessus et ton tour de cou ici : je calcule ton % de gras et quand tes abdos se verront.'}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <input value={neck} onChange={e => setNeck(e.target.value)} inputMode="decimal" placeholder={c.neck ? `Tour de cou (dernier : ${c.neck} cm)` : 'Tour de cou (cm)'} style={{ ...input, flex: 1 }} />
          <button disabled={busy || !neck} onClick={() => void logNeck()} style={{ ...btn, padding: '12px 18px' }}>OK</button>
        </div>
      </div>

      {/* 23/11 : balance à impédance de la salle (capture envoyée à Dzaryx sur Telegram) */}
      <H2>Balance de la salle</H2>
      <div style={card}>
        {c.compo?.suspect && <div style={{ display: 'flex', gap: 10, fontSize: 13.5, lineHeight: 1.45, marginBottom: 14, paddingBottom: 14, borderBottom: `1px solid ${F.line}` }}><Icon name="alert" size={18} color={F.gold} /><span>La mesure du {fmt(c.compo.suspect.date)} ({n1(c.compo.suspect.fat)} % de gras{c.compo.suspect.water ? `, ${n1(c.compo.suspect.water)} % d'eau` : ''}) est impossible en si peu de temps. Je ne la compte pas : refais-la à jeun, pieds secs.</span></div>}
        {c.compo?.last ? <>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <div><div style={{ fontSize: 30, fontWeight: 680 }}>{String(c.compo.last.fat).replace('.', ',')} <span style={{ fontSize: 15, color: F.muted }}>% gras</span></div>{c.compo.last.fatKg != null && <div style={{ fontSize: 12.5, color: F.muted }}>≈ {String(c.compo.last.fatKg).replace('.', ',')} kg de gras</div>}</div>
            {c.compo.last.leanKg != null && <div><div style={{ fontSize: 22, fontWeight: 700 }}>{String(c.compo.last.leanKg).replace('.', ',')} <span style={{ fontSize: 14, color: F.muted }}>kg</span></div><div style={{ fontSize: 12.5, color: F.muted }}>masse maigre</div></div>}
            {c.compo.last.water != null && <div><div style={{ fontSize: 22, fontWeight: 700 }}>{String(c.compo.last.water).replace('.', ',')} <span style={{ fontSize: 14, color: F.muted }}>%</span></div><div style={{ fontSize: 12.5, color: F.muted }}>eau</div></div>}
          </div>
          {c.compo.points.length >= 2 && <div style={{ marginTop: 12 }}><LineChart points={c.compo.points.map(x => ({ x: x.date, y: x.fat }))} unit="%" color={F.green} /></div>}
          <div style={{ fontSize: 14, lineHeight: 1.45, marginTop: 10 }}>
            {c.compo.dFat != null ? <>Depuis le {fmt(c.compo.ref!)} : gras <b>{c.compo.dFat > 0 ? '+' : ''}{String(c.compo.dFat).replace('.', ',')} pt</b>{c.compo.dLean != null && <>, masse maigre <b>{c.compo.dLean > 0 ? '+' : ''}{String(c.compo.dLean).replace('.', ',')} kg</b></>} — {c.compo.verdict}.</> : <>Mesure du {fmt(c.compo.last.date)} = ton point de départ. Abdos visibles vers 12-14 %.</>}
          </div>
        </> : <div style={{ fontSize: 14, color: F.muted, lineHeight: 1.45 }}>Envoie à Dzaryx sur Telegram la capture « Composition corporelle » de la balance de la salle : je note ton % de gras et je trace la courbe ici.</div>}
        <div style={{ fontSize: 11.5, color: F.muted, marginTop: 8, display: 'flex', alignItems: 'center' }}>Même machine, à jeun, 1×/semaine<Info text="Ces balances varient de 3-5 points selon l'eau : même machine, le matin à jeun avant la séance, 1 fois par semaine. On juge la courbe, pas un chiffre. Le « % muscle » de la balance = tout sauf le gras : le vrai repère, c'est la masse maigre en kg qui tient pendant que le gras baisse." /></div>
      </div>
      </>}
    </div>
  );
}
