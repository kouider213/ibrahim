// 01/01/2027 — MES OUTILS (FORME). Kouider : « je ne trouve pas le truc pour la peau », « rajoute plein d'outils ».
// Une loupe en haut de chaque page : tout ce que FORME sait faire, cherché avec ses mots, et les outils qui s'ouvrent ici.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { get, postJson, forme, errText, vibrate, type Overview } from './api.ts';
import type { SportOverview } from '../services/api.ts';
import { F, card, btn, ghostBtn, input, Sheet, Ring, Chip, Spinner, Retry, dec } from './ui.tsx';
import { Icon } from '../components/ui/Icon.tsx';
import { Guard } from './Guard.tsx';
import { oneRm, kgFor, roundKg, stepOf, ramp, LEVELS, LEVEL_NAMES, levelOf, weightPlan, ffmi, AREAS, match } from './calc.ts';

export type Go = (tab: string, view?: string, tool?: string) => void;
type IconName = Parameters<typeof Icon>[0]['name'];
type ToolId = 'charge' | 'niveau' | 'test' | 'chrono' | 'posture' | 'souffle' | 'douleur' | 'silhouette' | 'poids';
interface Item { label: string; sub: string; icon: IconName; words: string; tool?: ToolId; to?: [string, string?]; me?: boolean }
const TOOLS: Item[] = [
  { tool: 'charge', label: 'Quelle charge mettre', sub: 'Ton max, la charge pour chaque nombre de répétitions, l’échauffement', icon: 'dumbbell', words: 'charge max 1rm poids kg calcul repetition echauffement barre' },
  { tool: 'niveau', label: 'Mon niveau de force', sub: 'Où tu en es, et le prochain palier', icon: 'trend', words: 'niveau force palier debutant avance comparer', me: true },
  { tool: 'test', label: 'Test de forme du mois', sub: '5 tests, comparés au mois d’avant', icon: 'trophy', words: 'test forme mois pompes tractions dips chaise suspension record', me: true },
  { tool: 'chrono', label: 'Chrono', sub: 'Repos, 30/30, Tabata, ou le tien', icon: 'timer', words: 'chrono minuteur timer hiit tabata emom intervalle repos cardio' },
  { tool: 'posture', label: 'Posture, 5 minutes', sub: 'Debout, guidé à la voix', icon: 'user', words: 'posture dos droit bossu epaules en avant nuque redresser' },
  { tool: 'souffle', label: 'Respirer et se calmer', sub: 'Avant de dormir, ou entre deux choses', icon: 'wind', words: 'respiration souffle stress calme dormir sommeil coherence cardiaque' },
  { tool: 'douleur', label: 'J’ai mal quelque part', sub: 'Ce qu’il faut éviter et par quoi remplacer', icon: 'stethoscope', words: 'mal douleur blessure epaule coude poignet dos nuque genou remplacer' },
  { tool: 'silhouette', label: 'Ma silhouette', sub: 'Dos en V, taille, muscle', icon: 'columns', words: 'silhouette proportions v taille epaules mensurations bras poitrine ffmi muscle' },
  { tool: 'poids', label: 'Quand j’arrive à mon poids', sub: 'Choisis ton rythme, vois la date', icon: 'scale', words: 'poids date objectif simulateur perdre prendre kilos deficit' },
];
const PAGES: Item[] = [
  { to: ['body', 'peau'], label: 'Peau et muscle', sub: 'Peau en trop : test du pli, séances adaptées, le chemin', icon: 'layers', words: 'peau en trop relachee perte ventre pecs pli tendre raffermir flasque creme veines', me: true },
  { to: ['body', 'photos'], label: 'Photos de suivi et mensurations', sub: 'Avant et maintenant', icon: 'camera', words: 'photo avant apres corps mensurations tour de taille mesure', me: true },
  { to: ['body', 'records'], label: 'Mes records', sub: 'Séances et tests', icon: 'trophy', words: 'record pr meilleur badge calendrier seances', me: true },
  { to: ['body', 'objectif'], label: 'Mon objectif et mes bilans', sub: 'Poids, défis, bilan de la semaine', icon: 'target', words: 'objectif bilan semaine mois defi courbe poids pdf', me: true },
  { to: ['body'], label: 'Mes progrès', sub: 'Poids, photos, mensurations', icon: 'target', words: 'progres poids photo mensurations objectif bilan' },
  { to: ['sport', 'jour'], label: 'Ma séance', sub: 'Le programme du jour et ses options', icon: 'dumbbell', words: 'seance programme entrainement aujourd hui machine prise raccourcir etirements maison malade routine' },
  { to: ['sport', 'corps'], label: 'Travailler un muscle', sub: 'Touche ton corps, la séance se fait', icon: 'user', words: 'muscle corps zone ventre bras biceps abdos dos pecs epaules recuperation', me: true },
  { to: ['sport', 'stats'], label: 'Statistiques et historique', sub: 'Toutes tes séances', icon: 'chart', words: 'statistique historique volume seances passees', me: true },
  { to: ['library'], label: 'Tous les exercices', sub: '800 exercices en images', icon: 'book', words: 'exercice bibliotheque image comment faire' },
  { to: ['scan'], label: 'Scanner une machine', sub: 'Une photo, et tu sais t’en servir', icon: 'scan', words: 'scanner machine photo appareil salle' },
  { to: ['cut', 'jour'], label: 'Ma sèche', sub: 'Journée, poids, dépense', icon: 'flame', words: 'seche deficit gras maigrir depense calories', me: true },
  { to: ['cut', 'corps'], label: 'Gras, abdos, tour de taille', sub: 'Et la balance de la salle', icon: 'pie', words: 'gras ventre abdos tour taille balance composition masse force', me: true },
  { to: ['food', 'jour'], label: 'Noter un repas', sub: 'Photo, galerie ou texte', icon: 'utensils', words: 'repas manger calories proteines photo whey nourriture' },
  { to: ['food', 'menus'], label: 'Menus et courses', sub: 'Halal, selon tes objectifs', icon: 'list', words: 'menu courses liste recette halal supermarche', me: true },
  { to: ['food', 'analyse'], label: 'Analyse de mes repas', sub: 'Vitamines, fibres, habitudes', icon: 'pie', words: 'analyse vitamine fibre nutrition sucre' },
  { to: ['health'], label: 'Ma santé du jour', sub: 'Score, sommeil, cœur, pas', icon: 'heart', words: 'sante sommeil nuit coeur pas montre energie malade score', me: true },
];

export function ToolsSheet({ open, onClose, o, go, toast, first }: { open: boolean; onClose: () => void; o: Overview; go: Go; toast: (t: string) => void; first?: string | null }) {
  const me = o.uid === 'kouider', man = o.profile.sex === 'h';
  const [q, setQ] = useState(''), [tool, setTool] = useState<ToolId | null>(null);
  useEffect(() => { if (open) { setQ(''); setTool(TOOLS.some(t => t.tool === first) ? first as ToolId : null); } }, [open, first]);
  const see = (l: Item[]) => l.filter(i => (!i.me || me) && !(me && i.to?.[0] === 'body' && !i.to[1]) && (i.tool !== 'niveau' || man) && (!q.trim() || match(q, `${i.label} ${i.sub} ${i.words}`)));
  const tools = see(TOOLS), pages = see(PAGES), cur = TOOLS.find(t => t.tool === tool);
  const row = (i: Item, k: number) => <button key={i.label} onClick={() => { vibrate(8); if (i.tool) setTool(i.tool); else { onClose(); go(i.to![0], i.to![1]); } }} style={{ width: '100%', minHeight: 62, display: 'flex', alignItems: 'center', gap: 13, padding: '11px 0', border: 'none', borderTop: k ? `1px solid ${F.line}` : 'none', background: 'none', textAlign: 'start', color: F.ink, fontFamily: F.sans, cursor: 'pointer' }}>
    <span style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 13, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, #ff5a1f 15%, transparent)' }}><Icon name={i.icon} size={20} color={F.accent} /></span>
    <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 620 }}>{i.label}</span><span style={{ display: 'block', fontSize: 13, lineHeight: 1.35, color: F.muted }}>{i.sub}</span></span>
    <Icon name="chevronRight" size={18} color={F.muted} /></button>;
  const title = (t: string) => <div style={{ fontSize: 17, fontWeight: 680, margin: '18px 2px 8px' }}>{t}</div>;
  return <Sheet open={open} onClose={onClose} title={cur ? cur.label : 'Mes outils'} z={60}>
    <style>{'.f-line:last-child{border-bottom:none!important}'}</style>
    {cur ? <Guard id={cur.tool!} name={cur.label}>
      <button onClick={() => setTool(null)} style={{ display: 'block', border: 'none', background: 'none', color: F.accent, fontWeight: 600, fontSize: 15, padding: '2px 0 12px', minHeight: 36, cursor: 'pointer', fontFamily: F.sans }}>‹ Tous les outils</button>
      {tool === 'charge' && <Charge me={me} />}{tool === 'niveau' && <Niveau o={o} />}{tool === 'test' && <TestForme toast={toast} />}{tool === 'chrono' && <Chrono />}
      {tool === 'posture' && <Runner steps={POSTURE} done="Fais-le 3 fois par semaine, et pense à rentrer le menton quand tu regardes ton téléphone." />}
      {tool === 'souffle' && <Souffle />}{tool === 'douleur' && <Douleur me={me} />}{tool === 'silhouette' && <Silhouette o={o} toast={toast} me={me} />}{tool === 'poids' && <Poids o={o} />}
    </Guard> : <>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cherche : peau, chrono, épaule…" aria-label="Chercher dans FORME" style={input} />
      {!!tools.length && <>{title('Outils')}<div style={{ ...card, padding: '4px 14px' }}>{tools.map(row)}</div></>}
      {!!pages.length && <>{title('Dans FORME')}<div style={{ ...card, padding: '4px 14px' }}>{pages.map(row)}</div></>}
      {!tools.length && !pages.length && <div style={{ padding: '26px 8px', textAlign: 'center', fontSize: 15, lineHeight: 1.5, color: F.muted }}>Rien avec ces mots. Essaie un mot plus court, comme « ventre » ou « repos ».</div>}
    </>}
  </Sheet>;
}

/* ───────── petites pièces ───────── */
const P = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 14, lineHeight: 1.5, color: F.muted, marginTop: 12 }}>{children}</div>;
const num = (s: string) => Number(s.replace(',', '.'));
const Line = ({ l, v, sub, color = F.ink }: { l: ReactNode; v: ReactNode; sub?: ReactNode; color?: string }) => <div className="f-line" style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '11px 0', borderBottom: `1px solid ${F.line}` }}><span style={{ fontSize: 15, minWidth: 0 }}>{l}{sub && <span style={{ display: 'block', fontSize: 13, color: F.muted }}>{sub}</span>}</span><b style={{ fontSize: 17, fontWeight: 680, whiteSpace: 'nowrap', color }}>{v}</b></div>;
const Head = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 16, fontWeight: 680, margin: '0 0 2px' }}>{children}</div>;
interface Rec { key: string; name: string; kind: string; best: { value: number; reps?: number; date: string }; progression: Array<{ value: number; date: string }>; last?: string }
function useRecs(on = true) {
  const [r, setR] = useState<Rec[] | null>(null), [err, setErr] = useState('');
  const load = () => { setErr(''); void get<{ records: Rec[] }>('/api/sport/records').then(x => setR(x.records)).catch(e => setErr(errText(e))); };
  useEffect(() => { if (on) load(); }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { r, err, load, setR };
}

/* ───────── charge et échauffement ───────── */
function Charge({ me }: { me: boolean }) {
  const { r } = useRecs(me), [name, setName] = useState(''), [kg, setKg] = useState(''), [reps, setReps] = useState('10');
  const list = (r ?? []).filter(x => x.kind === 'kg' && !/assist/i.test(x.name)).sort((a, b) => (b.last ?? b.best.date).localeCompare(a.last ?? a.best.date)).slice(0, 12);
  const k = num(kg), n = Math.round(num(reps)), ok = k > 0 && k < 500 && n >= 1 && n <= 20, step = stepOf(name), rm = ok ? oneRm(k, n) : 0;
  return <>
    {!!list.length && <div style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 10 }}>{list.map(x => <Chip key={x.key} on={name === x.name} onClick={() => { setName(x.name); setKg(dec(x.best.value)); setReps(String(x.best.reps ?? 10)); }}>{x.name}</Chip>)}</div>}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <label style={{ fontSize: 13.5, color: F.muted }}>Charge (kg)<input value={kg} onChange={e => setKg(e.target.value)} inputMode="decimal" placeholder="ex. 50" style={{ ...input, marginTop: 5 }} /></label>
      <label style={{ fontSize: 13.5, color: F.muted }}>Répétitions faites<input value={reps} onChange={e => setReps(e.target.value)} inputMode="numeric" style={{ ...input, marginTop: 5 }} /></label>
    </div>
    {ok ? <>
      <div style={{ ...card, marginTop: 12 }}><div style={{ fontSize: 36, fontWeight: 700, letterSpacing: '-0.03em' }}>{Math.round(rm)}<span style={{ fontSize: 17, color: F.muted }}> kg</span></div><div style={{ fontSize: 14, color: F.muted }}>ton maximum estimé sur une seule répétition. Ne le tente pas seul.</div></div>
      <div style={{ ...card, marginTop: 12, paddingBottom: 6 }}><Head>Quelle charge pour quoi</Head>
        {([[5, 'Force'], [8, 'Force et muscle'], [10, 'Muscle'], [12, 'Muscle'], [15, 'Fin de séance']] as const).map(([x, l]) => <Line key={x} l={`${x} répétitions`} sub={l} v={`${dec(roundKg(kgFor(rm, x), step))} kg`} />)}</div>
      {ramp(k, step).length > 0 && <div style={{ ...card, marginTop: 12, paddingBottom: 6 }}><Head>Échauffement avant {dec(k)} kg</Head>{ramp(k, step).map(x => <Line key={x.kg} l={`${x.reps} répétitions`} v={`${dec(x.kg)} kg`} />)}</div>}
      <P>{n > 12 ? 'Au-delà de 12 répétitions, l’estimation devient moins précise. ' : ''}Arrondi de {dec(step)} en {dec(step)} kg. Garde 1 ou 2 répétitions en réserve.</P>
    </> : <P>{list.length ? 'Touche un de tes exercices, ou écris ce que tu viens de faire.' : 'Écris ce que tu viens de faire, par exemple 50 kg pour 10 répétitions.'}</P>}
  </>;
}

/* ───────── niveau ───────── */
function Niveau({ o }: { o: Overview }) {
  const { r, err, load } = useRecs(), kg = o.weights[o.weights.length - 1]?.kg ?? o.profile.weightKg;
  if (!r) return err ? <Retry text={err} onRetry={load} /> : <div style={{ display: 'grid', placeItems: 'center', padding: 30 }}><Spinner /></div>;
  const rows = LEVELS.flatMap(l => { const c = r.filter(x => l.re.test(x.name) && x.kind === (l.bw ? 'kg' : 'reps')); if (!c.length) return [];
    const v = Math.max(...c.map(x => l.bw ? oneRm(x.best.value, x.best.reps ?? 1) : x.best.value)), b = c.find(x => (l.bw ? oneRm(x.best.value, x.best.reps ?? 1) : x.best.value) === v)!; return [{ l, v, b, s: levelOf(l.bw ? v / kg : v, l.at) }]; });
  if (!rows.length) return <P>Note tes séries avec la charge : ton niveau s’affichera ici.</P>;
  return <>
    {rows.map(({ l, v, b, s }) => { const aim = s.next == null ? null : l.bw ? `${dec(roundKg(kgFor(s.next * kg, 10), stepOf(l.label)))} kg × 10` : `${s.next} répétitions`;
      return <div key={l.id} style={{ ...card, marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}><b style={{ fontSize: 15.5, fontWeight: 640 }}>{l.label}</b><span style={{ fontSize: 14, fontWeight: 640, color: s.n >= 3 ? F.green : s.n >= 2 ? F.gold : F.accent, whiteSpace: 'nowrap' }}>{LEVEL_NAMES[s.n]}</span></div>
        <div aria-hidden style={{ display: 'flex', gap: 4, margin: '10px 0 8px' }}>{l.at.map((_, i) => <span key={i} style={{ flex: 1, height: 7, borderRadius: 4, background: F.line, overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${i < s.n ? 100 : i === s.n ? s.pct * 100 : 0}%`, background: F.accent }} /></span>)}</div>
        <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted }}>{l.bw ? `${dec(b.best.value)} kg × ${b.best.reps ?? 1}, max estimé ${Math.round(v)} kg` : `${v} d’affilée`}{aim && <>. Prochain palier : <b style={{ color: F.ink, whiteSpace: 'nowrap' }}>{aim}</b></>}</div>
      </div>; })}
    <P>Repères approximatifs pour un homme de ton poids ({dec(kg)} kg). Les machines ne sont pas comptées : leurs kilos changent d’une salle à l’autre. En sèche, garder ton niveau est déjà une réussite.</P>
  </>;
}

/* ───────── test du mois ───────── */
const TESTS: Array<{ name: string; kind: 'reps' | 'time'; how: string; re: RegExp }> = [
  { name: 'Tractions', kind: 'reps', how: 'Bras tendus en bas, menton au-dessus de la barre.', re: /^tractions?$/i },
  { name: 'Dips', kind: 'reps', how: 'Descends jusqu’à avoir le bras parallèle au sol.', re: /^dips$/i },
  { name: 'Pompes', kind: 'reps', how: 'Corps droit, poitrine près du sol. Arrête quand la forme casse.', re: /^pompes?$/i },
  { name: 'Suspension à la barre', kind: 'time', how: 'Accroché, bras tendus, épaules basses.', re: /^suspension/i },
  { name: 'Chaise contre le mur', kind: 'time', how: 'Dos au mur, genoux pliés comme sur une chaise.', re: /^chaise/i },
];
function TestForme({ toast }: { toast: (t: string) => void }) {
  const { r, err, load, setR } = useRecs(), [v, setV] = useState<Record<string, string>>({}), [busy, setBusy] = useState(''), [run, setRun] = useState<{ n: string; at: number } | null>(null), [, tick] = useState(0);
  useEffect(() => { if (!run) return; const t = setInterval(() => tick(x => x + 1), 250); return () => clearInterval(t); }, [run]);
  if (!r) return err ? <Retry text={err} onRetry={load} /> : <div style={{ display: 'grid', placeItems: 'center', padding: 30 }}><Spinner /></div>;
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const save = async (t: typeof TESTS[number]) => {
    const x = Math.round(num(v[t.name] ?? '')); if (!(x > 0)) return toast('Écris ton résultat'); setBusy(t.name);
    try { const a = await postJson<{ isRecord: boolean; records: Rec[] }>('/api/sport/records', { name: t.name, kind: t.kind, value: x, note: 'Test du mois' }); setR(a.records); setV(y => ({ ...y, [t.name]: '' })); vibrate(50); toast(a.isRecord ? 'Nouveau record, bravo' : 'C’est noté'); } catch (e) { toast(errText(e)); } finally { setBusy(''); }
  };
  return <>
    <div style={{ fontSize: 14.5, lineHeight: 1.5, color: F.muted, marginBottom: 12 }}>Une fois par mois, reposé et échauffé, avec 3 minutes entre deux tests. Saute ceux que tu ne veux pas faire, et attends d’être guéri si tu es malade.</div>
    {TESTS.map(t => { const old = r.filter(x => t.re.test(x.name) && x.kind === t.kind).sort((a, b) => b.best.value - a.best.value)[0], on = run?.n === t.name, s = on ? Math.floor((Date.now() - run!.at) / 1000) : 0, u = t.kind === 'time' ? ' s' : '';
      return <div key={t.name} style={{ ...card, marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}><b style={{ fontSize: 15.5, fontWeight: 640 }}>{t.name}</b>{old && <span style={{ fontSize: 13.5, color: F.muted, whiteSpace: 'nowrap' }}>record <b style={{ color: F.ink }}>{old.best.value}{u}</b>, {day(old.best.date)}</span>}</div>
        <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted, margin: '2px 0 10px' }}>{t.how}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          {t.kind === 'time' && <button onClick={() => { vibrate(20); if (on) { setV(y => ({ ...y, [t.name]: String(s) })); setRun(null); } else setRun({ n: t.name, at: Date.now() }); }} style={{ ...ghostBtn, minWidth: 104, color: on ? F.accent : F.ink }}>{on ? `Stop, ${s} s` : 'Démarrer'}</button>}
          <input value={v[t.name] ?? ''} onChange={e => setV(y => ({ ...y, [t.name]: e.target.value }))} inputMode="numeric" placeholder={t.kind === 'time' ? 'secondes' : 'répétitions'} style={{ ...input, flex: 1, minWidth: 0 }} />
          <button disabled={!!busy || !v[t.name]} onClick={() => void save(t)} style={{ ...btn, padding: '12px 18px', opacity: v[t.name] ? 1 : 0.5 }}>OK</button>
        </div>
      </div>; })}
  </>;
}

/* ───────── moteur guidé : chrono, posture ───────── */
interface Step { name: string; sec: number; how?: string; rest?: boolean }
let actx: AudioContext | null = null;
/** iPhone : le son n'est permis que si le contexte est réveillé par un toucher → un seul contexte, réveillé au départ. */
function wake() { try { actx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)(); void actx.resume(); } catch { /* */ } }
function bip(f = 880, d = 0.25) { try { if (!actx) return; const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime; o.frequency.value = f; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + d); o.start(); o.stop(t + d); } catch { /* */ } }
function say(t: string) { try { if (localStorage.getItem('forme:voice') === '0') return; const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* */ } }
const mmss = (s: number) => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
function useAwake(on: boolean) {
  useEffect(() => { if (!on) return; let off = false, l: { release: () => Promise<void> } | null = null;
    const w = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    const ask = () => { if (document.visibilityState === 'visible') void w?.request('screen').then(x => { if (off) void x.release(); else l = x; }).catch(() => {}); };
    ask(); document.addEventListener('visibilitychange', ask); return () => { off = true; document.removeEventListener('visibilitychange', ask); void l?.release().catch(() => {}); }; }, [on]);
}
function Runner({ steps, done, auto, onEnd }: { steps: Step[]; done: string; auto?: boolean; onEnd?: () => void }) {
  const [i, setI] = useState(-1), [end, setEnd] = useState(0), [left, setLeft] = useState(0), [, tick] = useState(0), last = useRef(-1);
  const st = steps[i], fin = i >= steps.length, total = steps.reduce((a, s) => a + s.sec, 0);
  useAwake(!!end);
  useEffect(() => () => { try { speechSynthesis.cancel(); } catch { /* */ } }, []);
  const begin = (k: number) => { last.current = -1; setI(k); const s = steps[k]; if (!s) { setEnd(0); vibrate(80); bip(1175, 0.6); say('Terminé. Bien joué.'); return; } setEnd(Date.now() + s.sec * 1000); vibrate(s.rest ? 20 : 50); bip(s.rest ? 520 : 1046, 0.35); say(s.how ? `${s.name}. ${s.how}` : s.name); };
  useEffect(() => { if (auto) { wake(); begin(0); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!end) return; const t = setInterval(() => { const r = Math.ceil((end - Date.now()) / 1000); if (r <= 0) { begin(i + 1); return; } if (r <= 3 && last.current !== r) { last.current = r; bip(700, 0.12); } tick(x => x + 1); }, 200); return () => clearInterval(t); }, [end, i]); // eslint-disable-line react-hooks/exhaustive-deps
  if (i < 0) return <>
    <div style={{ ...card, padding: '4px 14px' }}>{steps.map((s, k) => <div key={k} style={{ padding: '11px 0', borderTop: k ? `1px solid ${F.line}` : 'none' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b style={{ fontSize: 15, fontWeight: 620 }}>{s.name}</b><span style={{ color: F.muted, fontSize: 14, whiteSpace: 'nowrap' }}>{s.sec} s</span></div>{s.how && <div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted }}>{s.how}</div>}</div>)}</div>
    <button onClick={() => { wake(); begin(0); }} style={{ ...btn, width: '100%', marginTop: 14 }}>Commencer, {Math.round(total / 60)} min</button></>;
  if (fin) return <div style={{ textAlign: 'center', padding: '18px 4px' }}><Icon name="checkCircle" size={44} color={F.green} /><div style={{ fontSize: 21, fontWeight: 700, marginTop: 8 }}>C’est fait</div><div style={{ fontSize: 14.5, lineHeight: 1.5, color: F.muted, margin: '6px 0 18px' }}>{done}</div><button onClick={() => { if (onEnd) onEnd(); else setI(-1); }} style={{ ...ghostBtn, width: '100%' }}>Recommencer</button></div>;
  const rest = end ? Math.max(0, Math.ceil((end - Date.now()) / 1000)) : left, next = steps[i + 1];
  return <div style={{ textAlign: 'center' }}>
    <div style={{ display: 'grid', placeItems: 'center', margin: '6px 0 14px' }}><Ring value={rest} max={st!.sec} size={210} stroke={14} color={st!.rest ? F.blue : F.accent} track="var(--f-line)"><div role="timer" style={{ fontSize: 62, fontWeight: 700, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums' }}>{mmss(rest)}</div></Ring></div>
    <div style={{ fontSize: 23, fontWeight: 700 }}>{st!.name}</div>{st!.how && <div style={{ fontSize: 15, lineHeight: 1.5, color: F.muted, marginTop: 4 }}>{st!.how}</div>}
    <div style={{ fontSize: 14, color: F.muted, margin: '10px 0 16px' }}>{i + 1} sur {steps.length}{next ? `, ensuite : ${next.name.toLowerCase()}` : ', dernier'}</div>
    <div style={{ display: 'flex', gap: 8 }}><button onClick={() => { if (end) { setLeft(rest); setEnd(0); } else { wake(); setEnd(Date.now() + left * 1000); } }} style={{ ...btn, flex: 1 }}>{end ? 'Pause' : 'Reprendre'}</button><button onClick={() => begin(i + 1)} style={{ ...ghostBtn, flex: 1 }}>Passer</button></div>
    <button onClick={() => { setEnd(0); try { speechSynthesis.cancel(); } catch { /* */ } if (onEnd) onEnd(); else setI(-1); }} style={{ border: 'none', background: 'none', color: F.muted, fontFamily: F.sans, fontSize: 14, padding: 14, cursor: 'pointer' }}>Arrêter</button>
  </div>;
}
const POSTURE: Step[] = [
  { name: 'Menton rentré', sec: 40, how: 'Recule la tête tout droit, comme pour faire un double menton. Tiens 3 secondes, relâche.' },
  { name: 'Ange au mur', sec: 60, how: 'Dos et bras contre le mur, monte et descends les bras sans les décoller.' },
  { name: 'Pecs à la porte, bras droit', sec: 30, how: 'Avant-bras contre le cadre, avance doucement la poitrine.' },
  { name: 'Pecs à la porte, bras gauche', sec: 30, how: 'Pareil de l’autre côté.' },
  { name: 'Omoplates serrées', sec: 40, how: 'Serre les omoplates vers le bas, 5 secondes, puis relâche.' },
  { name: 'Haut du dos ouvert', sec: 40, how: 'Mains derrière la tête, coudes ouverts, lève la poitrine vers le plafond.' },
  { name: 'Grandis-toi', sec: 60, how: 'Dos au mur, épaules basses, ventre légèrement rentré. Respire lentement.' },
];
function Chrono() {
  const [w, setW] = useState(30), [r, setR] = useState(30), [n, setN] = useState(10), [go, setGo] = useState<Step[] | null>(null);
  const make = (w: number, r: number, n: number): Step[] => [...(n > 1 ? [{ name: 'Prépare-toi', sec: 5, rest: true }] : []), ...Array.from({ length: n }, (_, k) => [{ name: n > 1 ? `Effort ${k + 1}` : 'Repos', sec: w, rest: n === 1 }, ...(r && k < n - 1 ? [{ name: 'Récupère', sec: r, rest: true }] : [])]).flat()];
  if (go) return <Runner steps={go} auto done="Bois un peu et reprends ton souffle." onEnd={() => setGo(null)} />;
  const st = (l: string, v: number, set: (x: number) => void, by: number, min: number, max: number, u: string) => <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: `1px solid ${F.line}` }}><span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{l}</span><button aria-label={`Moins de ${l}`} onClick={() => set(Math.max(min, v - by))} style={{ ...ghostBtn, width: 44, height: 44, padding: 0, fontSize: 20 }}>−</button><b style={{ minWidth: 62, textAlign: 'center', fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{v}{u}</b><button aria-label={`Plus de ${l}`} onClick={() => set(Math.min(max, v + by))} style={{ ...ghostBtn, width: 44, height: 44, padding: 0, fontSize: 20 }}>+</button></div>;
  const quick: Array<[string, string, number, number, number]> = [['Repos 1 min 30', 'Entre deux séries', 90, 0, 1], ['Repos 2 min 30', 'Série lourde', 150, 0, 1], ['30/30', '10 tours, 10 min', 30, 30, 10], ['Tabata', '8 tours, 4 min', 20, 10, 8], ['Tapis vite/lent', '1 min vite, 2 min lent', 60, 120, 7], ['Chaque minute', '10 séries en 10 min', 60, 0, 10]];
  return <>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{quick.map(([l, s, a, b, c]) => <button key={l} onClick={() => { wake(); setGo(make(a, b, c)); }} style={{ ...card, textAlign: 'start', color: F.ink, fontFamily: F.sans, cursor: 'pointer', padding: 14 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 650 }}>{l}</span><span style={{ fontSize: 13, color: F.muted }}>{s}</span></button>)}</div>
    <div style={{ ...card, marginTop: 12 }}><Head>Le tien</Head>{st('Effort', w, setW, 5, 5, 600, ' s')}{st('Récupération', r, setR, 5, 0, 600, ' s')}{st('Tours', n, setN, 1, 2, 40, '')}<button onClick={() => { wake(); setGo(make(w, r, n)); }} style={{ ...btn, width: '100%', marginTop: 14 }}>Démarrer, {Math.max(1, Math.round((w * n + r * (n - 1)) / 60))} min</button></div>
  </>;
}

/* ───────── respiration ───────── */
const SOUFFLE: Array<{ id: string; label: string; sub: string; p: Array<[string, number, number]> }> = [
  { id: 'calme', label: 'Se calmer', sub: '4 s inspire, 6 s souffle', p: [['Inspire', 4, 1], ['Souffle', 6, 0.55]] },
  { id: 'dormir', label: 'S’endormir', sub: '4, 7, 8 secondes', p: [['Inspire', 4, 1], ['Garde l’air', 7, 1], ['Souffle', 8, 0.55]] },
  { id: 'carre', label: 'Se concentrer', sub: '4 temps égaux', p: [['Inspire', 4, 1], ['Garde l’air', 4, 1], ['Souffle', 4, 0.55], ['Attends', 4, 0.55]] },
];
function Souffle() {
  const [id, setId] = useState('calme'), [min, setMin] = useState(3), [t0, setT0] = useState(0), [, tick] = useState(0), ph = useRef(-1), fin = useRef(false), s = SOUFFLE.find(x => x.id === id)!;
  useAwake(!!t0);
  useEffect(() => { if (!t0) return; const t = setInterval(() => tick(x => x + 1), 100); return () => clearInterval(t); }, [t0]);
  const cyc = s.p.reduce((a, x) => a + x[1], 0), el = t0 ? Math.max(0, (Date.now() - t0) / 1000) : 0, total = Math.ceil(min * 60 / cyc) * cyc, over = !!t0 && el >= total;
  let c = el % cyc, k = 0; while (c >= s.p[k]![1]) { c -= s.p[k]![1]; k++; }
  const phase = Math.floor(el / cyc) * 10 + k;
  useEffect(() => { if (t0 && !over && ph.current !== phase) { ph.current = phase; vibrate(15); } if (over && !fin.current) { fin.current = true; vibrate(60); } }, [phase, t0, over]);
  const go = () => { ph.current = -1; fin.current = false; setT0(Date.now()); };
  if (!t0) return <>
    <div style={{ display: 'grid', gap: 8 }}>{SOUFFLE.map(x => <button key={x.id} aria-pressed={id === x.id} onClick={() => setId(x.id)} style={{ ...card, border: `2px solid ${id === x.id ? F.accent : 'transparent'}`, textAlign: 'start', color: F.ink, fontFamily: F.sans, cursor: 'pointer' }}><span style={{ display: 'block', fontSize: 16, fontWeight: 650 }}>{x.label}</span><span style={{ fontSize: 13.5, color: F.muted }}>{x.sub}</span></button>)}</div>
    <div style={{ display: 'flex', gap: 7, margin: '14px 0' }}>{[2, 3, 5, 10].map(m => <Chip key={m} on={min === m} onClick={() => setMin(m)}>{m} min</Chip>)}</div>
    <button onClick={go} style={{ ...btn, width: '100%' }}>Commencer</button><P>Si la tête te tourne, arrête et respire normalement.</P></>;
  if (over) return <div style={{ textAlign: 'center', padding: '20px 0' }}><div style={{ fontSize: 21, fontWeight: 700 }}>C’est fini</div><div style={{ fontSize: 14.5, color: F.muted, margin: '6px 0 18px' }}>Reste encore un instant tranquille.</div><button onClick={() => setT0(0)} style={{ ...ghostBtn, width: '100%' }}>Recommencer</button></div>;
  const [l, sec, size] = s.p[k]!;
  return <div style={{ textAlign: 'center' }}>
    <div style={{ height: 280, display: 'grid', placeItems: 'center' }}><div style={{ width: 240, height: 240, borderRadius: 120, display: 'grid', placeItems: 'center', background: 'radial-gradient(circle, rgba(61,107,255,0.5), rgba(61,107,255,0.14) 70%)', transform: `scale(${size})`, transition: `transform ${sec}s ease-in-out` }} />
      <div style={{ position: 'absolute' }}><div style={{ fontSize: 24, fontWeight: 700 }}>{l}</div><div style={{ fontSize: 34, fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>{Math.ceil(sec - c)}</div></div></div>
    <div style={{ fontSize: 14, color: F.muted, marginBottom: 14 }}>Encore {mmss(Math.ceil(total - el))}{total - el < 60 ? ' s' : ''}</div><button onClick={() => setT0(0)} style={{ ...ghostBtn, width: '100%' }}>Arrêter</button></div>;
}

/* ───────── douleur ───────── */
function Douleur({ me }: { me: boolean }) {
  const [id, setId] = useState<string | null>(null), [s, setS] = useState<SportOverview | null>(null), a = AREAS.find(x => x.id === id);
  useEffect(() => { if (me) void get<SportOverview>('/api/sport').then(setS).catch(() => {}); }, [me]);
  const ses = s?.today ?? s?.next ?? null, bad = a && ses ? ses.exercises.filter(e => a.avoid.test(e.name)) : [];
  return <>
    <div style={{ fontSize: 15, marginBottom: 10 }}>Où as-tu mal ?</div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{AREAS.map(x => <Chip key={x.id} on={id === x.id} onClick={() => setId(x.id)}>{x.label}</Chip>)}</div>
    {a && <>
      <div style={{ ...card, marginTop: 14, borderInlineStart: `4px solid ${F.red}` }}><Head>Arrête et vois un médecin si</Head><div style={{ fontSize: 14.5, lineHeight: 1.5, marginTop: 4 }}>la douleur est vive, ça gonfle, tu perds de la force, tu as des fourmis, ou ça dure plus d’une semaine.{a.id === 'epaule' || a.id === 'nuque' ? ' Une douleur dans le bras ou la mâchoire avec une gêne dans la poitrine : appelle le 112.' : ''}</div></div>
      {ses && <div style={{ ...card, marginTop: 12 }}><Head>Dans ta prochaine séance</Head>{bad.length ? <>{bad.map(e => <div key={e.id + e.name} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 0', borderBottom: `1px solid ${F.line}`, fontSize: 15 }}><Icon name="ban" size={17} color={F.red} />{e.name}</div>)}<div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted, marginTop: 10 }}>Laisse-les de côté ce jour-là. Dans la séance, ouvre l’exercice et touche « Remplacer ».</div></> : <div style={{ fontSize: 14.5, lineHeight: 1.45, color: F.muted, marginTop: 4 }}>Rien à éviter à première vue. Arrête quand même tout mouvement qui fait mal.</div>}</div>}
      <div style={{ ...card, marginTop: 12 }}><Head>À la place</Head>{a.instead.map(x => <div key={x} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 0', fontSize: 15 }}><Icon name="check" size={17} color={F.green} />{x}</div>)}<div style={{ fontSize: 14, lineHeight: 1.45, color: F.muted }}>{a.tip}</div></div>
      <P>Conseils généraux, pas un avis médical. Règle simple : si ça fait mal, tu ne forces pas.</P></>}
  </>;
}

/* ───────── silhouette ───────── */
function Silhouette({ o, toast, me }: { o: Overview; toast: (t: string) => void; me: boolean }) {
  const [x, setX] = useState(o), [v, setV] = useState<Record<string, string>>({}), [fat, setFat] = useState<number | null>(null), [busy, setBusy] = useState(false), cm = o.profile.heightCm, man = o.profile.sex === 'h';
  useEffect(() => { if (me) void get<{ fat?: { pct: number } | null; compo?: { last: { fat: number } | null } | null }>('/api/forme/cut').then(c => setFat(c.fat?.pct ?? c.compo?.last?.fat ?? null)).catch(() => {}); }, [me]);
  const last = (k: string) => { for (let i = x.measures.length - 1; i >= 0; i--) { const n = Number(x.measures[i]![k]); if (n) return n; } return null; };
  const t = last('taille'), e = last('epaules'), kg = x.weights[x.weights.length - 1]?.kg ?? x.profile.weightKg, n2 = (n: number) => n.toFixed(2).replace('.', ',');
  const save = async () => { const m = Object.fromEntries(Object.entries(v).map(([k, s]) => [k, num(s)]).filter(([, n]) => (n as number) > 10 && (n as number) < 250)); if (!Object.keys(m).length) return toast('Écris au moins une mesure en cm'); setBusy(true); try { setX(await forme.log('measures', { measures: m })); setV({}); vibrate(40); toast('Mesures notées'); } catch (er) { toast(errText(er)); } finally { setBusy(false); } };
  const m = fat != null ? ffmi(kg, fat, cm) : null;
  return <>
    <div style={{ ...card, paddingTop: 6, paddingBottom: 6 }}>
      <Line l="Taille par rapport à ta hauteur" sub={t ? t / cm < 0.5 ? 'Sous 0,50 : c’est bon pour la santé' : `Vise moins de 0,50, soit ${Math.floor(cm * 0.5 - 0.01)} cm` : 'Note ton tour de taille'} v={t ? n2(t / cm) : '–'} color={t ? t / cm < 0.5 ? F.green : F.gold : F.muted} />
      {man && <Line l="Dos en V" sub={t && e ? e / t >= 1.5 ? 'Très marqué' : e / t >= 1.35 ? 'Ça se voit. Vise 1,50' : 'Élargis le dos et les épaules, affine la taille' : 'Épaules divisées par taille : note les deux'} v={t && e ? n2(e / t) : '–'} color={t && e ? e / t >= 1.35 ? F.green : F.gold : F.muted} />}
      {me && m != null && <Line l="Ton muscle pour ta taille" sub={`${m >= 23 ? 'Très musclé' : m >= 21 ? 'Bien musclé' : m >= 19 ? 'Dans la moyenne' : 'De la marge pour construire'}. Calculé avec ${dec(fat)} % de gras, environ`} v={dec(m.toFixed(1))} />}
      {me && t && <Line l={`Encore à perdre pour passer sous 0,50`} v={t / cm < 0.5 ? 'Atteint' : `${dec(Math.round((t - cm * 0.5) * 10) / 10)} cm`} />}
    </div>
    <div style={{ ...card, marginTop: 12 }}><Head>Noter mes mesures</Head><div style={{ fontSize: 13.5, lineHeight: 1.4, color: F.muted, marginBottom: 10 }}>Le matin, mètre ruban sans serrer. Épaules : le plus large, bras le long du corps.</div>
      {(['epaules', 'poitrine', 'taille', 'bras', 'cuisse'] as const).map(k => <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}><span style={{ width: 82, fontSize: 15, fontWeight: 600 }}>{{ epaules: 'Épaules', poitrine: 'Poitrine', taille: 'Taille', bras: 'Bras', cuisse: 'Cuisse' }[k]}</span><input value={v[k] ?? ''} onChange={ev => setV(y => ({ ...y, [k]: ev.target.value }))} inputMode="decimal" placeholder={last(k) ? `Dernier : ${dec(last(k))} cm` : 'cm'} style={{ ...input, flex: 1, minWidth: 0 }} /></label>)}
      <button disabled={busy} onClick={() => void save()} style={{ ...btn, width: '100%', marginTop: 4 }}>Enregistrer</button></div>
  </>;
}

/* ───────── poids ───────── */
function Poids({ o }: { o: Overview }) {
  const w = o.weights[o.weights.length - 1], kg = w?.kg ?? o.profile.weightKg, floor = o.profile.targetKg || null, [goal, setGoal] = useState(dec(floor ?? Math.round(kg))), [pct, setPct] = useState(0.5);
  const g = num(goal), ok = g > 35 && g < 200, p = ok ? weightPlan(kg, g, pct, g < kg ? floor && floor <= kg ? floor : null : null) : null;
  const gain = !!p?.gain, rates = gain ? [[0.15, 'Lent'], [0.25, 'Normal'], [0.4, 'Rapide']] as const : [[0.3, 'Doux'], [0.5, 'Normal'], [0.8, 'Rapide']] as const;
  useEffect(() => { setPct(gain ? 0.25 : 0.5); }, [gain]);
  const date = p ? new Date(Date.now() + p.weeks * 7 * 86_400_000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return <>
    <label style={{ fontSize: 14, color: F.muted }}>Tu es à {dec(kg)} kg. Poids voulu (kg)<input value={goal} onChange={e => setGoal(e.target.value)} inputMode="decimal" style={{ ...input, marginTop: 6 }} /></label>
    <div style={{ display: 'flex', gap: 7, margin: '12px 0' }}>{rates.map(([v, l]) => <Chip key={v} on={pct === v} onClick={() => setPct(v)}>{l}</Chip>)}</div>
    {p && (p.weeks ? <div style={card}>
      <div style={{ fontSize: 14, color: F.muted }}>Tu y serais vers le</div><div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.03em', marginBottom: 6 }}>{date}</div>
      <Line l="Durée" v={`${p.weeks} semaine${p.weeks > 1 ? 's' : ''}`} /><Line l="Par semaine" v={`${gain ? '+' : '−'}${dec(Math.round(p.perWeek * 100) / 100)} kg`} /><Line l={gain ? 'À manger en plus' : 'À manger en moins'} sub="par rapport à ce que tu brûles" v={`${p.kcal} kcal/jour`} />
      {p.goal !== g && <div style={{ fontSize: 14, lineHeight: 1.45, marginTop: 12 }}>Je m’arrête à {dec(p.goal)} kg : c’est le plancher réglé dans ton profil, pour ne pas perdre ton muscle.</div>}
      {!gain && pct >= 0.8 && <div style={{ fontSize: 14, lineHeight: 1.45, color: F.gold, marginTop: 12 }}>À ce rythme, tu risques de perdre du muscle et la peau a moins le temps de suivre.</div>}
    </div> : <P>Tu es déjà à ce poids.</P>)}
    <P>Une estimation : ton corps s’adapte, la date bouge avec tes pesées.{w ? ` Dernière pesée le ${w.date.slice(8)}/${w.date.slice(5, 7)}.` : ''} Malade, ne cherche pas à manger moins.</P>
  </>;
}
