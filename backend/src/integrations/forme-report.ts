// 📊 BILANS FORME (06/11/2026, Kouider : « chaque soir un récap de ma journée, ce qu'il faut améliorer, mes points forts et faibles
// pour tout — battements de cœur, séances, pas… ; à la fin de la semaine un récap de la semaine, à la fin du mois aussi ; il me note
// mon évolution, où je dois m'améliorer, augmenter les séances, le poids… ; en document avec des graphiques sur Telegram ; visible dans
// l'app FORME ; quand je clique sur un jour du calendrier je vois toutes les infos »).
// Tout est CALCULÉ par le code depuis ses vraies données (montre via health:daily, journées FORME, journal des séances, fiches
// d'exercices, repas) : notes, points forts/faibles et conseils viennent de règles, jamais inventés. Le « mot du coach » (cerveau
// gratuit) ne reçoit que ces chiffres. Données privées : rien de chiffré dans ce dépôt public.
import { kvJson, kvPut, ai } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { isDumbbell } from './sport-coach.js';
import { getFormeProfile, readDays, type FormeDay } from './forme.js';

type Kind = 'day' | 'week' | 'month';
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const wdOf = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
const r1 = (n: number) => Math.round(n * 10) / 10;
const avg = (a: number[]) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
const nums = (a: Array<number | undefined | null>) => a.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
const fr = (n: number, d = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: 0 }).replace(/[\u202F\u00A0]/g, ' ');   // espace fine : absente des polices PDF (« 20 /270 »)
const watchTxt = (w: NonNullable<DayStat['watch']>) => w.map(x => `${x.name}${x.min ? ` ${x.min} min` : ''}${x.kcal ? ` (${x.kcal} kcal)` : ''}`).join(', ');
const MUSCLE_FR: Record<string, string> = { pecs: 'pecs', dos: 'dos', epaules: 'épaules', bras: 'bras', jambes: 'jambes', abdos: 'abdos', biceps: 'biceps', triceps: 'triceps' };

export interface DayStat {
  date: string; label: string;
  steps?: number; stepsGoal: number; sleep_h?: number; rhr?: number; hrv?: number; activeKcal?: number;
  water: number; waterGoal: number; weight?: number;
  eaten?: number; protein?: number; proteinGoal?: number; target?: number; burned?: number; realDeficit?: number; deficitGoal?: number;
  session?: { type: string; label: string; sets: number; volume: number; durationMin?: number; rpe?: number; muscles: string[] };
  prs: Array<{ ex: string; kg: number; prev: number }>;
  watch?: Array<{ name: string; min?: number; kcal?: number }>;   // séances vues par la montre
}

interface HealthRow { date: string; steps?: number; sleep_h?: number; rhr?: number; hrv?: number; active_kcal?: number }

async function sources() {
  const [health, days, profile, sport] = await Promise.all([
    kvJson<HealthRow[]>('health:daily', []).catch(() => [] as HealthRow[]),
    readDays('kouider').catch(() => ({} as Record<string, FormeDay>)),
    getFormeProfile('kouider'),
    import('./sport-coach.js').then(async m => ({ log: await m.readSportLog(), mus: await m.exerciseMuscles(), sess: m.SESSIONS, kx: await m.exKeyer(), fr: await (await import('./exercise-lib.js')).frenchExerciseName() })).catch(() => null),
  ]);
  const exlog = await kvJson<Record<string, Array<{ date: string; kg?: number; reps?: number }>>>('kouider:forme:exlog', {}).catch(() => ({}));
  const live = await import('./workout-live.js').then(m => m.readWorkouts()).catch(() => []);
  const noLegs = await import('./sport-coach.js').then(m => m.readSportRules()).then(r => r.some(x => /\b(plus de|pas de|sans)\s+jambes?\b/i.test(x.text))).catch(() => false);
  return { health: Array.isArray(health) ? health : [], days, profile, sport, exlog, live, noLegs };
}
type Src = Awaited<ReturnType<typeof sources>>;

/** Muscle d'un exercice : liste du coach, sinon deviné par le nom (exercices créés dans FORME : « Butterfly~… », « Cable_Crossover~… »). */
function muscleOf(id: string, s: Src): string | undefined {
  const m = s.sport?.mus[id]?.muscle; if (m) return m;
  const n = `${id} ${s.sport?.mus[id]?.name ?? ''}`.toLowerCase().replace(/[_~-]/g, ' ');
  if (/butterfly|crossover|cross over|pec|chest|bench|couch|dips|pompe|push ?up|fly\b/.test(n) && !/reverse|rear|arri/.test(n)) return 'pecs';
  if (/triceps|biceps|curl|pushdown|extension triceps|marteau|hammer|avant[- ]bras|forearm/.test(n) && !/\bleg\b|ischio/.test(n)) return 'bras';   // « Seated Leg Curl » = jambes
  if (/squat|leg|abductor|adductor|adducteur|abducteur|thigh|cuisse|presse|press[ée] a cuisse|fente|lunge|mollet|calf|ischio|quadri|hip thrust|fessier|glute|deadlift|souleve/.test(n)) return 'jambes';
  if (/row|tirage|pull|lat\b|lats|dos|traction|chin|rowing|shrug|trap/.test(n)) return 'dos';
  if (/lateral|deltoid|delto|shoulder|epaule|elevation|raise|military|overhead|reverse fly|rear delt|face pull|arnold/.test(n)) return 'epaules';
  if (/abs|crunch|gainage|plank|abdo|oblique|relev[ée] de jambes/.test(n)) return 'abdos';
  return undefined;
}
// 17/12 : « Incline Hammer Curls », « Leverage Iso Row » s'affichaient en anglais dans la fiche du jour → nom français de la bibliothèque
const exName = (id: string, s: Src) => { const n = s.sport?.mus[id]?.name ?? s.sport?.kx.name(id) ?? id.replace(/~.*$/, '').replace(/^[a-z]+_/, '').replace(/_/g, ' '); return s.sport?.fr(n) ?? n; };

async function dayStat(date: string, s: Src): Promise<DayStat> {
  const h = s.health.find(x => x.date === date);
  const fd = s.days[date] as FormeDay | undefined;
  const st: DayStat = {
    date, label: `${DAYS[wdOf(date)]} ${dm(date)}`,
    steps: h?.steps ?? fd?.steps, stepsGoal: s.profile.stepsGoal || 8000, sleep_h: h?.sleep_h ?? fd?.sleep, rhr: h?.rhr, hrv: h?.hrv,
    activeKcal: h?.active_kcal ?? fd?.activeKcal, water: fd?.water ?? 0, waterGoal: s.profile.waterGoal || 8, weight: fd?.weight, prs: [],
  };
  // Séances de la montre : suivi en direct (début/fin, kcal) sinon la liste du Raccourci Santé
  const live = s.live.filter(w => localNow(Date.parse(w.end)).date === date).map(w => ({ name: w.type, min: Math.round(w.min), ...(w.kcal ? { kcal: Math.round(w.kcal) } : {}) }));
  const wl = live.length ? live : (fd?.watch ?? []);
  if (wl.length) st.watch = wl;
  // Repas / déficit (seulement si quelque chose a été mangé et noté ce jour-là)
  try {
    const { foodBudget, deficitStatus } = await import('./forme-food.js');
    const b = await foodBudget('kouider', date);
    // 17/11 : séance pas lancée sur la montre → calories actives complétées par l'estimation de la séance notée
    if (b.session?.used && b.activeSource === 'montre' && b.active > (st.activeKcal ?? 0)) st.activeKcal = b.active;
    if (b.eaten.kcal > 0) {
      const d = deficitStatus(b);
      Object.assign(st, { eaten: b.eaten.kcal, protein: Math.round(b.eaten.p), proteinGoal: b.proteinGoal, target: b.target, burned: d.burned, realDeficit: d.real, deficitGoal: d.goal });
    }
  } catch { /* pas de repas */ }
  // Séance
  const log = s.sport?.log.filter(x => x.date === date) ?? [];
  const sets = log.flatMap(x => x.sets ?? []);
  const fw = fd?.workout;
  if (log.length || fw) {
    const type = log[0]?.type ?? 'libre';
    // 22/11 : 16/11 (pecs) et 17/11 (jambes) affichés « HAUT B · ÉPAULES & BRAS » = libellé ACTUEL du créneau, pas la vraie séance
    const real = log[0] ? await import('./sport-coach.js').then(m => m.sessionLabel(log[0]!)).catch(() => null) : null;
    const label = real ?? (s.sport?.sess as Record<string, { label: string }> | undefined)?.[type]?.label ?? fw?.label ?? type;
    const all = sets.length ? sets : (fw?.sets ?? []);
    const muscles = [...new Set(all.map(x => muscleOf(x.ex, s)).filter((x): x is string => !!x))];
    st.session = { type, label, sets: all.length, volume: Math.round(all.reduce((t, x) => t + (x.kg ?? 0) * (x.reps ?? 0), 0)),
      durationMin: log[0]?.durationMin ?? fw?.durationMin, rpe: log[0]?.rpe ?? fw?.rpe, muscles };
  }
  // Records du jour : charge max de chaque exercice vs tout ce qui précède
  for (const [ex, l] of Object.entries(s.exlog)) {
    const today = nums(l.filter(x => x.date === date).map(x => x.kg));
    const before = nums(l.filter(x => x.date < date).map(x => x.kg));
    if (today.length && before.length && Math.max(...today) > Math.max(...before)) st.prs.push({ ex: exName(ex, s), kg: Math.max(...today), prev: Math.max(...before) });
  }
  return st;
}

// ── Notes (0-100) : chaque domaine a une règle simple, montrée dans le bilan ─────────────────────────────
export interface Scores { sommeil?: number; activite?: number; entrainement?: number; recuperation?: number; nutrition?: number; hydratation?: number; global: number }
function scores(ds: DayStat[], base: { hrv?: number; rhr?: number }, sessTarget: number, kind: Kind): Scores {
  const sc: Scores = { global: 0 };
  const sl = nums(ds.map(d => d.sleep_h)); if (sl.length) sc.sommeil = Math.min(100, Math.round(avg(sl) / 7.5 * 100));
  const stp = ds.filter(d => d.steps); if (stp.length) sc.activite = Math.min(100, Math.round(avg(stp.map(d => d.steps! / d.stepsGoal)) * 100));
  const done = ds.filter(d => d.session).length;
  const want = kind === 'day' ? (ds[0] && isTrainingDay(ds[0].date) ? 1 : 0) : Math.round(sessTarget * ds.length / 7);
  if (want > 0) sc.entrainement = Math.min(100, Math.round(done / want * 100));
  const hv = nums(ds.map(d => d.hrv)), rh = nums(ds.map(d => d.rhr));
  if ((hv.length && base.hrv) || (rh.length && base.rhr)) {
    const a = hv.length && base.hrv ? Math.min(1.2, avg(hv) / base.hrv) : 1, b = rh.length && base.rhr ? Math.min(1.2, base.rhr / avg(rh)) : 1;
    sc.recuperation = Math.max(0, Math.min(100, Math.round((a * 0.6 + b * 0.4) * 85)));
  }
  const fed = ds.filter(d => d.eaten);
  // 22/11 : 721 / 818 kcal notées (repas pas tous notés) = « déficit tenu » 60/60 → nutrition « point fort ». Sous LOW_KCAL le déficit
  // n'est pas mesurable : 30/60 (neutre), seules les protéines comptent vraiment.
  if (fed.length) sc.nutrition = Math.round(avg(fed.map(d => ((d.eaten ?? 0) < LOW_KCAL ? 30 : (d.realDeficit ?? 0) >= (d.deficitGoal ?? 0) - 30 ? 60 : Math.max(0, 60 * (d.realDeficit ?? 0) / Math.max(1, d.deficitGoal ?? 1))) + Math.min(40, 40 * (d.protein ?? 0) / Math.max(1, d.proteinGoal ?? 1)))));
  const wt = ds.filter(d => d.water > 0); if (wt.length) sc.hydratation = Math.round(avg(wt.map(d => Math.min(1, d.water / d.waterGoal))) * 100);
  const parts = [sc.sommeil, sc.activite, sc.entrainement, sc.recuperation, sc.nutrition, sc.hydratation].filter((x): x is number => typeof x === 'number');
  sc.global = parts.length ? Math.round(avg(parts)) : 0;
  return sc;
}
const LOW_KCAL = 1200;   // en dessous : repas sûrement pas tous notés
let restDays: number[] = [1, 4];
// 22/11 : samedi 21/11 = « repos demandé » dans le planning sport, mais restDays du profil = lundi + jeudi → « pas de séance (jour
// d'entraînement) », entraînement 0, coach « sans négocier ». Le planning du coach sportif décide d'abord ; restDays seulement s'il ne dit rien.
let dayKinds: { planned: Set<string>; rest: Set<string> } = { planned: new Set(), rest: new Set() };
const isTrainingDay = (d: string) => dayKinds.rest.has(d) ? false : dayKinds.planned.has(d) ? true : !restDays.includes(wdOf(d));
async function loadDayKinds(): Promise<void> {
  dayKinds = await import('./sport-coach.js').then(m => m.sportDayKinds()).catch(() => ({ planned: new Set<string>(), rest: new Set<string>() }));
}

export interface Report {
  kind: Kind; from: string; to: string; title: string; days: DayStat[]; scores: Scores; prevScores?: Scores;
  totals: { sessions: number; sessionsTarget: number; sets: number; volume: number; steps: number; stepsAvg: number; sleepAvg: number; sleepDebt: number;
    rhrAvg: number; hrvAvg: number; activeKcal: number; waterOkDays: number; weightStart?: number; weightEnd?: number; prs: number; trainMinutes: number;
    bestDay?: string; muscleSets: Record<string, number> };
  prev?: Report['totals'];
  strengths: string[]; weaknesses: string[]; actions: string[]; progression: string[]; coach: string; text: string;
  goal?: { lines: string[]; ifBehind: string[]; behind: boolean };
}

const pct = (a: number, b: number) => b ? Math.round((a - b) / b * 100) : 0;
const arrow = (a: number, b: number, higherIsBetter = true) => !b || !a ? '' : Math.abs(pct(a, b)) < 3 ? ' (=)' : `${(a > b) === higherIsBetter ? ' ↗' : ' ↘'} ${pct(a, b) > 0 ? '+' : ''}${pct(a, b)} %`;

function totals(ds: DayStat[], sessTarget: number, s: Src): Report['totals'] {
  const sl = nums(ds.map(d => d.sleep_h)), st = nums(ds.map(d => d.steps));
  const muscleSets: Record<string, number> = {};
  for (const d of ds) for (const x of s.sport?.log.filter(l => l.date === d.date).flatMap(l => l.sets ?? []) ?? []) { const m = muscleOf(x.ex, s); if (m) muscleSets[m] = (muscleSets[m] ?? 0) + 1; }
  const w = ds.filter(d => d.weight);
  const best = [...ds].filter(d => d.steps || d.session).sort((a, b) => ((b.session ? 1 : 0) * 10_000 + (b.steps ?? 0)) - ((a.session ? 1 : 0) * 10_000 + (a.steps ?? 0)))[0];
  return {
    sessions: ds.filter(d => d.session).length, sessionsTarget: Math.round(sessTarget * ds.length / 7), sets: ds.reduce((t, d) => t + (d.session?.sets ?? 0), 0),
    volume: ds.reduce((t, d) => t + (d.session?.volume ?? 0), 0), steps: st.reduce((t, x) => t + x, 0), stepsAvg: Math.round(avg(st)),
    sleepAvg: r1(avg(sl)), sleepDebt: r1(sl.reduce((t, x) => t + Math.max(0, 7.5 - x), 0)), rhrAvg: Math.round(avg(nums(ds.map(d => d.rhr)))), hrvAvg: Math.round(avg(nums(ds.map(d => d.hrv)))),
    activeKcal: ds.reduce((t, d) => t + (d.activeKcal ?? 0), 0), waterOkDays: ds.filter(d => d.water >= d.waterGoal).length,
    weightStart: w[0]?.weight, weightEnd: w.at(-1)?.weight, prs: ds.reduce((t, d) => t + d.prs.length, 0), trainMinutes: ds.reduce((t, d) => t + (d.session?.durationMin ?? 0), 0),
    bestDay: best?.label, muscleSets,
  };
}

/** Charge à augmenter : dernière séance de chaque exercice, toutes les séries à ≥ 12 répétitions au même poids → +2,5 kg (haltères Basic-Fit : +2 kg). */
function progression(s: Src, to: string): string[] {
  const out: Array<{ t: string; at: string }> = [];
  for (const [ex, l] of Object.entries(s.exlog)) {
    if (s.noLegs && muscleOf(ex, s) === 'jambes') continue;   // 22/11 : « Leg Extensions → passe à 41,5 kg » malgré sa règle « plus de jambes »
    const dates = [...new Set(l.filter(x => x.date <= to).map(x => x.date))].sort();
    const last = dates.at(-1); if (!last || last < addDays(to, -21)) continue;
    const sets = l.filter(x => x.date === last && x.kg && x.reps && !(x as { tech?: boolean }).tech);
    if (sets.length < 2) continue;
    const kg = Math.max(...sets.map(x => x.kg!));
    const top = sets.filter(x => x.kg === kg);
    if (top.length >= 2 && top.every(x => (x.reps ?? 0) >= 12)) {
      const step = isDumbbell(exName(ex, s), ex) ? 2 : kg < 12 ? 1 : 2.5;   // 04/12 haltères Basic-Fit : de 2 en 2
      out.push({ t: `${exName(ex, s)} : ${fr(kg, 1)} kg × ${top[0]!.reps} sur toutes tes séries → passe à ${fr(kg + step, 1)} kg (8-10 reps), puis remonte à 12.`, at: last });
    }
    // Plateau : même charge max sur les 3 dernières séances sans atteindre 12 reps → changer quelque chose
    else if (dates.length >= 3) {
      const maxOf = (d: string) => Math.max(...nums(l.filter(x => x.date === d).map(x => x.kg)), 0);
      const last3 = dates.slice(-3).map(maxOf);
      if (last3[0] && last3.every(v => v === last3[0])) out.push({ t: `${exName(ex, s)} : bloqué à ${fr(last3[0], 1)} kg depuis 3 séances → fais 4 séries de 8 avec 1 min 30 de repos, ou change de variante (haltères ↔ machine) pendant 2 semaines.`, at: last });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6).map(x => x.t);
}

function analyse(r: Omit<Report, 'strengths' | 'weaknesses' | 'actions' | 'coach' | 'text'>): { strengths: string[]; weaknesses: string[]; actions: string[] } {
  const S: string[] = [], W: string[] = [], A: string[] = [];
  const t = r.totals, sc = r.scores, one = r.kind === 'day', d0 = r.days[0];
  // Sommeil
  if (t.sleepAvg) {
    const sN = one ? '' : r.days.filter(d => d.sleep_h).length < r.days.length ? ` (${r.days.filter(d => d.sleep_h).length} nuit${r.days.filter(d => d.sleep_h).length > 1 ? 's' : ''} mesurée${r.days.filter(d => d.sleep_h).length > 1 ? 's' : ''} sur ${r.days.length})` : '';
    if (t.sleepAvg >= 7) S.push(`Sommeil : ${fr(t.sleepAvg, 1)} h${one ? '' : ' en moyenne'}${sN} — c'est là que le muscle se construit.`);
    else { W.push(`Sommeil court : ${fr(t.sleepAvg, 1)} h${one ? '' : ` en moyenne (dette ${fr(t.sleepDebt, 1)} h)`}${sN} (l'idéal : 7 h 30, difficile avec ta salle du matin).`); A.push(one ? 'Sommeil : au lit dès 23 h ce soir, et une sieste de 20 min à la maison si la nuit a été courte.' : 'Sommeil : au lit dès 23 h les veilles de salle, et garde ta nuit longue du dimanche.'); }
  } else if (!one && r.days.length >= 3) W.push('Sommeil pas mesuré la plupart des nuits : garde la montre ou dis « bonne nuit » / un message au réveil.');
  // Pas
  if (t.stepsAvg) {
    const g = r.days[0]?.stepsGoal ?? 8000;
    const nS = r.days.filter(d => d.steps).length, pN = one || nS >= r.days.length ? '' : ` (${nS} jour${nS > 1 ? 's' : ''} mesuré${nS > 1 ? 's' : ''} sur ${r.days.length} — envoie « Dzaryx Santé » chaque soir)`;
    if (t.stepsAvg >= g) S.push(`Activité : ${fr(t.stepsAvg)} pas${one ? '' : '/jour'} (objectif ${fr(g)})${pN}.`);
    else { W.push(`Pas : ${fr(t.stepsAvg)}${one ? '' : '/jour'} pour ${fr(g)} visés${pN}.`); A.push(`Pas : ajoute une marche de 15 min après le repas (~2 000 pas).`); }
  }
  // Cœur / récupération
  if (sc.recuperation !== undefined) {
    if (sc.recuperation >= 80) S.push(`Récupération bonne (${heart(t)}).`);
    else if (sc.recuperation < 65) { W.push(`Récupération basse : ${heart(t)} (moins bien que ta moyenne).`); A.push(`Récup : ${one ? 'demain' : 'les 2 prochains jours'} séance plus légère (-20 % de charge ou moins de séries), eau + sommeil.`); }
  }
  // Séances
  if (one) {
    if (d0?.session) S.push(`Séance ${d0.session.label} faite : ${d0.session.sets} séries, ${fr(d0.session.volume)} kg soulevés${d0.session.durationMin ? ` en ${d0.session.durationMin} min` : ''}.`);
    else if (d0 && isTrainingDay(d0.date)) W.push('Pas de séance notée aujourd\'hui (jour d\'entraînement).');
  } else {
    // 09/11 : période EN COURS (bilan de la semaine ouvert un lundi, mois ouvert le 9) → on ne compare pas un total partiel à une
    // période entière (« volume −70 % », « muscles pas travaillés » dès le lundi) : on dit ce qu'il reste à faire.
    const full = r.kind === 'week' ? 7 : new Date(Date.UTC(Number(r.from.slice(0, 4)), Number(r.from.slice(5, 7)), 0)).getUTCDate();
    const partial = r.days.length < full;
    if (t.sessions >= t.sessionsTarget && t.sessionsTarget) S.push(`Régularité : ${t.sessions} séance${t.sessions > 1 ? 's' : ''} sur ${t.sessionsTarget} prévue${t.sessionsTarget > 1 ? 's' : ''}${partial ? ' à ce jour' : ''}.`);
    else if (t.sessionsTarget) { W.push(`Séances : ${t.sessions} sur ${t.sessionsTarget} prévues.`); A.push(`Séances : bloque tes ${t.sessionsTarget} créneaux dans l'agenda dès dimanche soir, sac prêt la veille.`); }
    if (!partial && r.prev && t.volume && r.prev.volume) (t.volume >= r.prev.volume ? S : W).push(`Volume soulevé : ${fr(t.volume)} kg${arrow(t.volume, r.prev.volume)} vs ${r.kind === 'week' ? 'semaine' : 'mois'} d'avant.`);
    const zero = ['pecs', 'dos', 'epaules', 'bras', 'jambes'].filter(m => !t.muscleSets[m] && !(noLegs && m === 'jambes'));
    const low = Object.entries(t.muscleSets).filter(([m, n]) => n < (m === 'jambes' ? (r.kind === 'week' ? 4 : 16) : r.kind === 'week' ? 10 : 40) && MUSCLE_FR[m] && !(noLegs && m === 'jambes')).map(([m]) => m);
    if (zero.length && partial) { if (r.kind === 'week' && t.sessions) A.push(`Reste à travailler cette semaine : ${zero.map(m => MUSCLE_FR[m]).join(', ')}.`); }
    else if (zero.length) { W.push(`Muscles pas travaillés : ${zero.map(m => MUSCLE_FR[m]).join(', ')}.`); A.push(`Ajoute ${zero.map(m => MUSCLE_FR[m]).join(', ')} : 2 exercices × 3 séries chacun dans tes prochaines séances.`); }
    else if (low.length && r.kind === 'week') A.push(`Pour grossir : vise 10 à 20 séries par semaine sur ${low.map(m => MUSCLE_FR[m]).join(', ')} (tu es en dessous).`);
  }
  if (t.prs) S.push(`${t.prs} record${t.prs > 1 ? 's' : ''} de charge battu${t.prs > 1 ? 's' : ''} 💪`);
  // Nutrition / eau / poids
  const fed = r.days.filter(d => d.eaten);
  // 22/11 : « Nutrition 82 (déficit et protéines) » en point fort + « tu es sous 80 % en protéines » dans le même bilan → chiffres séparés
  const pRatio = fed.length ? avg(fed.map(d => (d.protein ?? 0) / Math.max(1, d.proteinGoal ?? 1))) : 0;
  const pTxt = one && d0?.protein !== undefined ? `${d0.protein}/${d0.proteinGoal} g` : `${Math.round(pRatio * 100)} % de l'objectif en moyenne`;
  const lowLog = fed.filter(d => (d.eaten ?? 0) < LOW_KCAL);
  if (sc.nutrition !== undefined) (sc.nutrition >= 75 && pRatio >= 0.8 ? S : W).push(`Nutrition : note ${sc.nutrition}/100 — protéines ${pTxt}.`);
  if (lowLog.length) W.push(one ? `Seulement ${fr(d0?.eaten ?? 0)} kcal notées : il manque sûrement des repas, ton déficit réel n'est pas mesurable.` : `${lowLog.length} jour${lowLog.length > 1 ? 's' : ''} avec moins de ${fr(LOW_KCAL)} kcal notées : repas sûrement pas tous notés, déficit pas mesurable ces jours-là.`);
  if (fed.length && pRatio < 0.8) A.push('Protéines : ajoute 1 portion par repas (poulet, œufs, thon, skyr) — tu es sous 80 % de ton objectif.');
  if (!one && r.days.length - fed.length > r.days.length / 2) A.push('Repas : photographie au moins le repas du soir, sinon je ne peux pas suivre ton déficit.');
  if (sc.hydratation !== undefined) ((one ? sc.hydratation >= 90 : t.waterOkDays >= r.days.length * 0.7) ? S : W).push(`Eau : ${one ? `${fr((d0?.water ?? 0) * 0.25, 2)} L` : `objectif tenu ${t.waterOkDays}/${r.days.length} jours`}.`);
  if (t.weightStart && t.weightEnd && t.weightStart !== t.weightEnd) (t.weightEnd < t.weightStart ? S : W).push(`Poids : ${fr(t.weightStart, 1)} → ${fr(t.weightEnd, 1)} kg.`);
  return { strengths: S.slice(0, 6), weaknesses: W.slice(0, 6), actions: [...new Set(A)].slice(0, 6) };
}

function periodOf(kind: Kind, end: string): { from: string; to: string; title: string; prevFrom: string; prevTo: string } {
  if (kind === 'day') return { from: end, to: end, title: `Bilan du ${DAYS[wdOf(end)]} ${Number(end.slice(8))} ${MONTHS[Number(end.slice(5, 7)) - 1]}`, prevFrom: addDays(end, -1), prevTo: addDays(end, -1) };
  if (kind === 'week') { const mon = addDays(end, -((wdOf(end) + 6) % 7)); return { from: mon, to: addDays(mon, 6) > end ? end : addDays(mon, 6), title: `Bilan de la semaine du ${dm(mon)} au ${dm(addDays(mon, 6))}`, prevFrom: addDays(mon, -7), prevTo: addDays(mon, -1) }; }
  const from = `${end.slice(0, 7)}-01`;
  const pm = new Date(`${from}T12:00:00Z`); pm.setUTCMonth(pm.getUTCMonth() - 1);
  const prevFrom = pm.toISOString().slice(0, 10), prevTo = addDays(from, -1);
  return { from, to: end, title: `Bilan du mois de ${MONTHS[Number(end.slice(5, 7)) - 1]} ${end.slice(0, 4)}`, prevFrom, prevTo };
}
const range = (a: string, b: string) => { const o: string[] = []; for (let d = a; d <= b && o.length < 40; d = addDays(d, 1)) o.push(d); return o; };

/** 09/11 — séries jour par jour pour les graphiques de l'app (Kouider : « les bilans manquent de graphiques », ils n'étaient que dans le PDF).
 *  Bilan du jour → les 7 derniers jours ; semaine / mois → la période. Chaque jour porte sa note globale. */
export async function reportSeries(kind: Kind, end = localNow().date) {
  const s = await sources();
  restDays = s.profile.restDays?.length ? s.profile.restDays : [1, 4]; await loadDayKinds();
  const sessTarget = s.profile.sessionsPerWeek || 4;
  const p = periodOf(kind, end);
  const from = kind === 'day' ? addDays(p.to, -6) : p.from;
  const baseRows = s.health.filter(h => h.date < from && h.date >= addDays(from, -21));
  const base = { hrv: avg(nums(baseRows.map(h => h.hrv))) || undefined, rhr: avg(nums(baseRows.map(h => h.rhr))) || undefined };
  const today = localNow().date;
  const to = kind === 'week' ? addDays(p.from, 6) : p.to;   // semaine : toujours lundi → dimanche (les jours à venir restent vides)
  const ds = await Promise.all(range(from, to).map(d => dayStat(d, s)));
  return ds.map(d => {
    if (d.date > today) return { date: d.date, volume: 0, stepsGoal: d.stepsGoal, waterGoal: d.waterGoal };   // jours à venir : la place est gardée, vide
    const sc = scores([d], base, sessTarget, 'day');
    const any = d.steps || d.sleep_h || d.session || d.eaten || d.water;
    return { date: d.date, score: any ? sc.global : undefined, steps: d.steps, stepsGoal: d.stepsGoal, sleep_h: d.sleep_h, rhr: d.rhr, hrv: d.hrv, activeKcal: d.activeKcal,
      volume: d.session?.volume ?? 0, session: d.session?.label, weight: d.weight, water: d.water, waterGoal: d.waterGoal, eaten: d.eaten, burned: d.burned, protein: d.protein, proteinGoal: d.proteinGoal };
  });
}

let noLegs = false;   // sa règle « plus de jambes », relue à chaque bilan
/** Seulement les mesures qui existent (plus de « cœur au repos — bpm »). */
export const heart = (t: { rhrAvg?: number | null; hrvAvg?: number | null }): string => [t.rhrAvg ? `cœur au repos ${t.rhrAvg} bpm` : '', t.hrvAvg ? `VFC ${t.hrvAvg} ms` : ''].filter(Boolean).join(', ') || 'mesure de la montre';
export async function buildReport(kind: Kind, end = localNow().date, withCoach = true): Promise<Report> {
  noLegs = await import('./sport-coach.js').then(m => m.legsExcluded()).catch(() => false);
  const s = await sources();
  restDays = s.profile.restDays?.length ? s.profile.restDays : [1, 4]; await loadDayKinds();
  const sessTarget = s.profile.sessionsPerWeek || 4;
  const p = periodOf(kind, end);
  const days = await Promise.all(range(p.from, p.to).map(d => dayStat(d, s)));
  const prevDays = await Promise.all(range(p.prevFrom, p.prevTo).map(d => dayStat(d, s)));
  const baseRows = s.health.filter(h => h.date < p.from && h.date >= addDays(p.from, -21));
  const base = { hrv: avg(nums(baseRows.map(h => h.hrv))) || undefined, rhr: avg(nums(baseRows.map(h => h.rhr))) || undefined };
  const core = { kind, from: p.from, to: p.to, title: p.title, days, scores: scores(days, base, sessTarget, kind), prevScores: scores(prevDays, base, sessTarget, kind),
    totals: totals(days, sessTarget, s), prev: totals(prevDays, sessTarget, s), progression: progression(s, p.to) };
  const an = analyse(core);
  // 22/11 : raccourci « Dzaryx Santé » muet depuis le 16/11 13h16 → pas/cœur/sommeil vides 6 jours sans que personne le dise
  const lastH = s.health.filter(h => h.steps || h.active_kcal).map(h => h.date).sort().at(-1);
  if (lastH && lastH < addDays(p.to, -1)) an.weaknesses.unshift(`Montre : rien reçu depuis le ${dm(lastH)} (pas, cœur, calories). Sur l'iPhone, lance le raccourci « Dzaryx Santé » et vérifie l'automatisation de 22 h.`);
  const gs = await import('./forme-adapt.js').then(m => m.goalStatus()).catch(() => null);
  const goal = gs && (gs.lines.length || gs.ifBehind.length) ? { lines: gs.lines, ifBehind: gs.ifBehind, behind: gs.behind } : undefined;
  let coach = '';
  if (withCoach) {
    const facts = { objectif: goal?.lines, si_pas_assez: goal?.ifBehind, periode: p.title, notes: core.scores, notes_avant: core.prevScores, totaux: core.totals, avant: core.prev, forts: an.strengths, faibles: an.weaknesses, actions: an.actions, charges: core.progression };
    const brain = await import('./forme-brain.js');
    coach = (await ai(`${brain.FORME_STYLE}\n\nTu es le coach sportif et de vie de Kouider (grand frère exigeant et bienveillant, tutoiement, français simple). Voici SES chiffres réels :\n${JSON.stringify(facts)}\n\n`
      + `Écris 3 à 4 phrases : ce qui progresse (avec un chiffre), le point n°1 à améliorer et COMMENT concrètement, une phrase de motivation liée à sa femme et son fils. N'invente AUCUN chiffre. Pas de médicament. Pas de liste, pas de titre.`,
      { max: 300 }).catch(() => '')).trim().replace(/^["«]|["»]$/g, '');
  }
  const r = { ...core, ...an, coach, goal, text: '' } as Report;
  r.text = reportText(r);
  return r;
}

const NOTE: Array<[keyof Scores, string]> = [['sommeil', 'Sommeil'], ['activite', 'Activité'], ['entrainement', 'Entraînement'], ['recuperation', 'Récupération'], ['nutrition', 'Nutrition'], ['hydratation', 'Eau']];
export function reportText(r: Report): string {
  const t = r.totals, p = r.prev;
  const notes = NOTE.filter(([k]) => typeof r.scores[k] === 'number').map(([k, l]) => `${l} ${r.scores[k]}${r.prevScores && typeof r.prevScores[k] === 'number' ? arrow(r.scores[k] as number, r.prevScores[k] as number).replace(/ [+-]?\d+ %/, '') : ''}`).join(' · ');
  const one = r.kind === 'day', d = r.days[0];
  const lines = [
    `📊 ${r.title}`,
    `⭐ Note globale : ${r.scores.global}/100${r.prevScores?.global ? arrow(r.scores.global, r.prevScores.global) : ''}`,
    notes ? `(${notes})` : '',
    '',
    one && d ? [
      d.steps ? `👣 ${fr(d.steps)} pas` : '', d.sleep_h ? `😴 ${fr(d.sleep_h, 1)} h` : '', d.rhr ? `❤️ repos ${d.rhr} bpm` : '', d.hrv ? `VFC ${d.hrv} ms` : '',
      d.activeKcal ? `🔥 ${fr(d.activeKcal)} kcal actives` : '', d.eaten ? `🍽️ ${fr(d.eaten)} kcal mangées` : '', d.water ? `💧 ${fr(d.water * 0.25, 2)} L` : '',
      d.session ? `🏋️ ${d.session.label} : ${d.session.sets} séries · ${fr(d.session.volume)} kg` : '',
      d.watch?.length ? `⌚ Montre : ${watchTxt(d.watch)}` : '',
    ].filter(Boolean).join(' · ') : [
      `🏋️ ${t.sessions}/${t.sessionsTarget} séances · ${t.sets} séries · ${fr(t.volume)} kg${p?.volume ? arrow(t.volume, p.volume) : ''}`,
      r.days.some(d => d.watch?.length) ? `⌚ Montre : ${r.days.filter(d => d.watch?.length).map(d => `${d.label.split(' ')[0]} ${watchTxt(d.watch!)}`).join(' · ')}` : '',
      t.stepsAvg ? `👣 ${fr(t.stepsAvg)} pas/jour${p?.stepsAvg ? arrow(t.stepsAvg, p.stepsAvg) : ''}` : '',
      t.sleepAvg ? `😴 ${fr(t.sleepAvg, 1)} h/nuit${p?.sleepAvg ? arrow(t.sleepAvg, p.sleepAvg) : ''}${t.sleepDebt ? ` (dette ${fr(t.sleepDebt, 1)} h)` : ''}` : '',
      t.rhrAvg ? `❤️ repos ${t.rhrAvg} bpm${p?.rhrAvg ? arrow(t.rhrAvg, p.rhrAvg, false) : ''} · VFC ${t.hrvAvg || '—'} ms` : '',
      t.weightStart && t.weightEnd ? `⚖️ ${fr(t.weightStart, 1)} → ${fr(t.weightEnd, 1)} kg` : '',
      t.bestDay ? `🏆 Meilleur jour : ${t.bestDay}` : '',
    ].filter(Boolean).join('\n'),
    '',
    r.strengths.length ? `✅ Points forts :\n${r.strengths.map(x => `• ${x}`).join('\n')}` : '',
    r.weaknesses.length ? `⚠️ À améliorer :\n${r.weaknesses.map(x => `• ${x}`).join('\n')}` : '',
    r.actions.length ? `🎯 ${one ? 'Demain' : 'La suite'} :\n${r.actions.map(x => `• ${x}`).join('\n')}` : '',
    r.goal?.lines.length ? `${r.goal.lines.join('\n')}${r.goal.ifBehind.length ? `\n💡 Pour y arriver plus vite :\n${r.goal.ifBehind.map(x => `• ${x}`).join('\n')}` : ''}${r.goal.behind ? '\n👉 Dis « adapte mon programme » (ou le bouton dans FORME › Progrès) et je change tout.' : ''}` : '',
    r.progression.length && !one ? `📈 Charges à augmenter :\n${r.progression.slice(0, 4).map(x => `• ${x}`).join('\n')}` : '',
    r.coach ? `\n🗣️ ${r.coach}` : '',
  ];
  return lines.filter((x, i, a) => x !== '' || (a[i - 1] !== '' && i > 0)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ── PDF avec graphiques (pdfkit) ───────────────────────────────────────────────────────────────────────
// 22/11 : ⏳ (U+23F3) sortait « #ò » dans le PDF → plage 2300-23FF retirée aussi
const ASCII = (s: string) => s.replace(/[\u{1F300}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '').replace(/↗/g, '+').replace(/↘/g, '-').replace(/→/g, '->').replace(/[   ]/g, ' ').replace(/—/g, '-').replace(/≈/g, 'env.').replace(/×/g, 'x').trim();

export async function reportPdf(r: Report): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>(res => doc.on('end', () => res(Buffer.concat(chunks))));
  const NAVY = '#0B2545', ACC = '#6C4CF1', GREEN = '#1F9D5C', RED = '#D64545', GOLD = '#C98A00', GREY = '#666666', GRID = '#E6E2EE';
  const X0 = 40, WID = 515;
  const say = (t: string, o: { size?: number; color?: string; bold?: boolean; gap?: number } = {}) => {
    doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size ?? 10.5).fillColor(o.color ?? '#222222').text(ASCII(t), { width: WID });
    if (o.gap) doc.moveDown(o.gap);
  };
  const room = (h: number) => { if (doc.y + h > 800) doc.addPage(); };
  // 22/11 : graduations rondes (avant : 12 132 / 9 099 / 6 066…)
  const nice = (v: number) => { const raw = Math.max(v, 1e-9) / 4, mag = 10 ** Math.floor(Math.log10(raw)); const st = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw)!; return { step: st, top: st * 4 }; };
  /** Barres (une par jour) avec ligne d'objectif. */
  const bars = (title: string, vals: Array<{ l: string; v: number; missing?: boolean }>, unit: string, goal?: number, color = ACC) => {
    room(190);
    const miss = vals.filter(x => x.missing).length;
    say(`${title}${miss ? `   (${vals.length - miss}/${vals.length} jours mesurés)` : ''}`, { bold: true, size: 12, color: NAVY });
    const y0 = doc.y + 6, h = 120, w = WID, n = Math.max(1, vals.length);
    const { step, top } = nice(Math.max(goal ?? 0, ...vals.map(x => x.v), 1) * 1.05), max = top;
    doc.save().strokeColor(GRID).lineWidth(0.5);
    for (let i = 0; i <= 4; i++) { const y = y0 + h - h * i / 4; doc.moveTo(X0, y).lineTo(X0 + w, y).stroke(); doc.fontSize(7).fillColor(GREY).text(fr(step * i, step < 1 ? 1 : 0), X0 - 34, y - 4, { width: 30, align: 'right' }); }
    doc.restore();
    const bw = Math.min(36, w / n * 0.65);
    vals.forEach((x, i) => {
      const cx = X0 + w * (i + 0.5) / n, bh = h * x.v / max;
      if (x.missing && n <= 16) { doc.fontSize(6.5).fillColor('#AAAAAA').text('pas de donnée', cx - 35, y0 + h - 10, { width: 70, align: 'center', lineBreak: false }); }
      doc.rect(cx - bw / 2, y0 + h - bh, bw, Math.max(0, bh)).fill(goal && x.v < goal ? `${color}88` : color);
      if (x.v && n <= 16) doc.fontSize(7).fillColor('#222222').text(fr(x.v, x.v < 20 ? 1 : 0), cx - 22, y0 + h - bh - 10, { width: 44, align: 'center' });
      if (n <= 16 || i % 3 === 0) doc.fontSize(7).fillColor(GREY).text(x.l, cx - 22, y0 + h + 4, { width: 44, align: 'center' });
    });
    if (goal) { const y = y0 + h - h * goal / max; doc.save().strokeColor(GREEN).dash(4, { space: 3 }).moveTo(X0, y).lineTo(X0 + w, y).stroke().undash().restore(); doc.fontSize(7).fillColor(GREEN).text(`objectif ${fr(goal, goal < 20 ? 1 : 0)} ${unit}`, X0 + w - 120, y - 10, { width: 120, align: 'right' }); }
    doc.x = X0; doc.y = y0 + h + 22;
  };
  /** Courbes (1 ou 2 séries). */
  const lines = (title: string, labels: string[], series: Array<{ name: string; v: Array<number | undefined>; color: string; weak?: boolean[] }>, note = '') => {
    const pts = series.flatMap(s => nums(s.v)); if (pts.length < 2) return;
    room(190);
    say(title, { bold: true, size: 12, color: NAVY });
    const y0 = doc.y + 6, h = 120, w = WID, n = Math.max(2, labels.length);
    const mn = Math.min(...pts), mx = Math.max(...pts);
    const span = nice((mx - mn) * 1.1 || mx * 0.2 || 1);
    const lo = Math.max(0, Math.floor(mn / span.step) * span.step - span.step), hi = Math.ceil(mx / span.step) * span.step + span.step;
    const ticks = Math.max(1, Math.round((hi - lo) / span.step));
    doc.save().strokeColor(GRID).lineWidth(0.5);
    for (let i = 0; i <= ticks; i++) { const y = y0 + h - h * i / ticks; doc.moveTo(X0, y).lineTo(X0 + w, y).stroke(); doc.fontSize(7).fillColor(GREY).text(fr(lo + span.step * i, span.step < 1 ? 1 : 0), X0 - 34, y - 4, { width: 30, align: 'right' }); }
    doc.restore();
    for (const s of series) {
      const P = s.v.map((v, i) => v ? { x: X0 + w * i / (n - 1), y: y0 + h - h * (v - lo) / (hi - lo) } : null);
      doc.save().strokeColor(s.color).lineWidth(2);
      let started = false;
      for (const p of P) { if (!p) continue; if (!started) { doc.moveTo(p.x, p.y); started = true; } else doc.lineTo(p.x, p.y); }
      doc.stroke().restore();
      P.forEach((p, i) => { if (!p) return; if (s.weak?.[i]) doc.save().circle(p.x, p.y, 3.5).lineWidth(1.2).fillAndStroke('#FFFFFF', s.color).restore(); else doc.circle(p.x, p.y, 2.5).fill(s.color); });
    }
    labels.forEach((l, i) => { if (labels.length <= 16 || i % 3 === 0) doc.fontSize(7).fillColor(GREY).text(l, X0 + w * i / (n - 1) - 20, y0 + h + 4, { width: 40, align: 'center' }); });
    let lx = X0; for (const s of series) { doc.rect(lx, y0 + h + 16, 8, 8).fill(s.color); doc.fontSize(8).fillColor('#222222').text(s.name, lx + 11, y0 + h + 16); lx += 130; }
    if (note) doc.fontSize(8).fillColor(GREY).text(ASCII(note), lx, y0 + h + 16, { width: X0 + WID - lx });
    doc.x = X0; doc.y = y0 + h + (note ? 40 : 32);
  };

  // En-tête
  doc.rect(0, 0, 595, 88).fill(NAVY);
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#FFFFFF').text(ASCII(r.title), X0, 26, { width: WID });
  doc.font('Helvetica').fontSize(10).fillColor('#C9C2F5').text('FORME · Dzaryx, ton coach — chiffres réels de ta montre, de tes séances et de tes repas', X0, 56, { width: WID });
  doc.x = X0; doc.y = 106;
  // Notes
  say(`Note globale : ${r.scores.global}/100${r.prevScores?.global ? `   (avant : ${r.prevScores.global})` : ''}`, { bold: true, size: 15, color: r.scores.global >= 75 ? GREEN : r.scores.global >= 55 ? GOLD : RED, gap: 0.4 });
  for (const [k, l] of NOTE) {
    const v = r.scores[k]; if (typeof v !== 'number') continue;
    const y = doc.y; doc.font('Helvetica').fontSize(10).fillColor('#222222').text(l, X0, y, { width: 100 });
    doc.rect(X0 + 105, y + 1, 300, 9).fill('#EEEAF6'); doc.rect(X0 + 105, y + 1, 3 * Math.min(100, v), 9).fill(v >= 75 ? GREEN : v >= 55 ? GOLD : RED);
    const pv = r.prevScores?.[k];
    doc.fontSize(10).fillColor('#222222').text(`${v}/100${typeof pv === 'number' ? `  (avant ${pv})` : ''}`, X0 + 415, y, { width: 110 });
    doc.x = X0; doc.y = y + 16;
  }
  doc.moveDown(0.6);
  const block = (title: string, items: string[], color: string) => { if (!items.length) return; room(30 + items.length * 26); say(title, { bold: true, size: 12, color }); for (const x of items) say(`•  ${x}`, { size: 10 }); doc.moveDown(0.5); };
  block('Points forts', r.strengths, GREEN);
  block('À améliorer', r.weaknesses, RED);
  block(r.kind === 'day' ? 'Demain' : 'Plan pour la suite', r.actions, ACC);
  if (r.progression.length) block('Charges à augmenter (surcharge progressive)', r.progression, GOLD);
  if (r.goal?.lines.length) block('Ton objectif', r.goal.lines, NAVY);
  if (r.goal?.ifBehind.length) block('Pour y arriver plus vite', r.goal.ifBehind, ACC);
  if (r.coach) { room(80); say('Le mot du coach', { bold: true, size: 12, color: NAVY }); say(r.coach, { size: 10.5, gap: 0.6 }); }

  // Graphiques (période ; pour un jour : les 7 derniers jours pour voir la tendance)
  const ds = r.kind === 'day' ? await Promise.all(range(addDays(r.to, -6), r.to).map(async d => d === r.to ? r.days[0]! : dayStat(d, await sources()))) : r.days;
  const lab = ds.map(d => r.kind === 'month' ? d.date.slice(8) : `${DAYS[wdOf(d.date)].slice(0, 3)} ${d.date.slice(8)}`);
  doc.addPage();
  say(r.kind === 'day' ? 'Tes 7 derniers jours' : 'Graphiques de la période', { bold: true, size: 15, color: NAVY, gap: 0.4 });
  const past = (d: DayStat) => d.date <= localNow().date;
  bars('Pas par jour', ds.map((d, i) => ({ l: lab[i]!, v: d.steps ?? 0, missing: !d.steps && past(d) })), 'pas', ds[0]?.stepsGoal, ACC);
  bars('Sommeil (heures)', ds.map((d, i) => ({ l: lab[i]!, v: d.sleep_h ?? 0, missing: !d.sleep_h && past(d) })), 'h', 7.5, '#2E86AB');
  lines('Cœur : fréquence au repos (bpm) et VFC (ms)', lab, [{ name: 'Repos (bpm)', v: ds.map(d => d.rhr), color: RED }, { name: 'VFC (ms)', v: ds.map(d => d.hrv), color: GREEN }]);
  bars('Calories actives (montre)', ds.map((d, i) => ({ l: lab[i]!, v: d.activeKcal ?? 0, missing: !d.activeKcal && past(d) })), 'kcal', undefined, '#F18F01');
  if (ds.some(d => d.session)) bars('Volume soulevé par séance (kg × répétitions)', ds.map((d, i) => ({ l: lab[i]!, v: d.session?.volume ?? 0 })), 'kg', undefined, '#6A4C93');
  // 22/11 : jours à 721-818 kcal notées = repas manquants, pas un vrai déficit → point vide + légende
  const weakE = ds.map(d => !!d.eaten && d.eaten < LOW_KCAL);
  if (ds.some(d => d.eaten)) lines('Calories : mangées vs brûlées', lab, [{ name: 'Mangées', v: ds.map(d => d.eaten), color: GOLD, weak: weakE }, { name: 'Brûlées', v: ds.map(d => d.burned), color: ACC }],
    weakE.some(Boolean) ? 'Point vide = moins de 1 200 kcal notées : repas sûrement pas tous notés' : '');
  if (ds.filter(d => d.weight).length >= 2) lines('Poids (kg)', lab, [{ name: 'Poids', v: ds.map(d => d.weight), color: NAVY }]);
  if (ds.some(d => d.water)) bars('Eau (litres)', ds.map((d, i) => ({ l: lab[i]!, v: r1(d.water * 0.25) })), 'L', r1((ds[0]?.waterGoal ?? 8) * 0.25), '#1B998B');
  const noLegs = (await sources()).noLegs;   // 22/11 : jambes retirées du programme → plus dans le graphique
  const ms = Object.entries(r.totals.muscleSets).filter(([m]) => MUSCLE_FR[m] && !(noLegs && m === 'jambes'));
  if (ms.length && r.kind !== 'day') bars('Séries par muscle (10 à 20 / semaine pour progresser)', ms.map(([m, n]) => ({ l: MUSCLE_FR[m]!, v: n })), 'séries', r.kind === 'week' ? 10 : undefined, '#5B7F95');
  // Tableau des séances
  const sess = r.days.filter(d => d.session);
  if (sess.length) {
    room(60); say('Tes séances', { bold: true, size: 12, color: NAVY });
    for (const d of sess) say(`${d.label} — ${d.session!.label} : ${d.session!.sets} séries, ${fr(d.session!.volume)} kg${d.session!.durationMin ? `, ${d.session!.durationMin} min` : ''}${d.session!.rpe ? `, effort ${d.session!.rpe}/10` : ''}${d.prs.length ? ` — record : ${d.prs.map(p => `${p.ex} ${fr(p.kg, 1)} kg (avant ${fr(p.prev, 1)})`).join(', ')}` : ''}`, { size: 9.5 });
  }
  const wd = r.days.filter(d => d.watch?.length);
  if (wd.length) {
    room(60); say('Vu par ta montre', { bold: true, size: 12, color: NAVY });
    for (const d of wd) say(`${d.label} — ${watchTxt(d.watch!)}`, { size: 9.5 });
  }
  doc.end();
  return done;
}

// ── Envoi + stockage pour l'app ───────────────────────────────────────────────────────────────────────
const STORE = (kind: Kind, end: string) => `kouider:forme:report:${kind}:${end}`;
export async function sendReport(kind: Kind, end = localNow().date, send = true): Promise<string> {
  const r = await buildReport(kind, end);
  await kvPut(STORE(kind, r.to), { at: new Date().toISOString(), title: r.title, text: r.text, scores: r.scores }, 120 * 86_400).catch(() => {});
  if (send) {
    const pdf = await reportPdf(r);
    const { queueTelegramFile } = await import('../actions/handlers/nexus-relay.js');
    const name = `FORME-${kind === 'day' ? 'jour' : kind === 'week' ? 'semaine' : 'mois'}-${r.to}.pdf`;
    await queueTelegramFile(pdf.toString('base64'), name, r.text.slice(0, 1000));
  }
  return r.text;
}

/** Jobs : chaque soir 21h (avant son « bonne nuit » ; gardé pendant un silence), dimanche 20h la semaine, le 1er du mois le mois d'avant. */
export async function jobFormeDaily(): Promise<void> {
  const { dndAllowsMessage } = await import('../notifications/dnd.js');
  if (!(await dndAllowsMessage().catch(() => true))) { console.log('[forme-report] silence : bilan du jour gardé dans l\'app'); await sendReport('day', localNow().date, false); return; }
  await sendReport('day');
}
export async function jobFormeWeekReport(): Promise<void> { await sendReport('week'); }
export async function jobFormeMonthReport(): Promise<void> { await sendReport('month', addDays(localNow().date, -1)); }

/** Pour l'app : un jour du calendrier en détail (+ bilan déjà fait ce jour-là). */
export async function formeDayDetail(date: string) {
  const s = await sources();
  restDays = s.profile.restDays?.length ? s.profile.restDays : [1, 4]; await loadDayKinds();
  const d = await dayStat(date, s);
  const r = await buildReport('day', date, false);
  const saved = await kvJson<{ text: string } | null>(STORE('day', date), null).catch(() => null);
  const sets = (s.sport?.log.filter(x => x.date === date).flatMap(x => x.sets ?? []) ?? []).map(x => ({ ex: exName(x.ex, s), kg: x.kg, reps: x.reps }));
  // même exercice, même nom partout dans la fiche (la série dit « Pull-over poulie haute », le record disait « Tirage bras tendus »)
  const { exerciseGroup } = await import('./sport-coach.js');
  const prs = d.prs.map(p => { const g = exerciseGroup(p.ex); return { ...p, ex: (g == null ? undefined : sets.find(x => exerciseGroup(x.ex) === g)?.ex) ?? p.ex }; });
  return { day: { ...d, prs }, scores: r.scores, strengths: r.strengths, weaknesses: r.weaknesses, actions: r.actions, sets, report: saved?.text ?? null };
}

/** Outil / commande : « bilan du jour / de la semaine / du mois ». */
export async function formeReportTool(input: Record<string, unknown>): Promise<string> {
  const k = String(input['kind'] ?? input['periode'] ?? 'day');
  const kind: Kind = /sem|week/i.test(k) ? 'week' : /mois|month/i.test(k) ? 'month' : 'day';
  const end = /^\d{4}-\d{2}-\d{2}$/.test(String(input['date'] ?? '')) ? String(input['date']) : localNow().date;
  const txt = await sendReport(kind, end, input['send'] !== false);
  return `${txt}\n\n📄 PDF avec les graphiques envoyé sur Telegram (aussi dans FORME › Stats).`;
}
