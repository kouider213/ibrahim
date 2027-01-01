/**
 * 🔪 SÈCHE (Kouider 01/11 : « remplace la page Course par une page musculation + sèche, analyse 20 applis, la nôtre doit être
 * meilleure qu'elles toutes »). Tout est calculé sur SES vraies données, sans IA (gratuit, toujours dispo) :
 *  - poids TENDANCE lissé (Happy Scale / MacroFactor / Libra) au lieu du chiffre de la balance qui saute d'un jour à l'autre
 *  - vitesse de perte en % du poids / semaine, zone sûre 0,5-1 % (RP Diet / Carbon / MacroFactor)
 *  - DÉPENSE ADAPTATIVE (MacroFactor) : mangé réel + variation de la tendance → vraie dépense, comparée à la montre
 *  - force pendant la sèche : 1RM estimé (Epley) des exos principaux (Hevy / Strong / Alpha Progression) → alerte si ça baisse
 *  - score du jour : déficit + protéines + muscu + pas + sommeil (Whoop / Gravl / Fitbod)
 *  - bilan de la semaine avec UNE décision chiffrée qu'il applique d'un bouton (Carbon / MacroFactor check-in)
 *  - date d'arrivée à l'objectif, tour de taille, pause diète conseillée après 12 semaines ou si la force chute (RP Diet)
 * Ce qu'aucune de ces applis ne fait à la fois : la montre + le coach Telegram/appel + photo du plat algérien + séance
 * adaptée à la nuit, tout au même endroit. VIE PRIVÉE : dépôt public → données dans app_kv seulement.
 */
import { kvGet, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';
import { getFormeProfile, type Uid } from './forme.js';
import { isIncompleteDay } from './session-target.js';

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const json = async <T,>(k: string, f: T): Promise<T> => { try { return (JSON.parse((await kvGet(k)) ?? 'null') as T) ?? f; } catch { return f; } };
const r1 = (n: number) => Math.round(n * 10) / 10;
const frN = (n: number | null) => n == null ? '?' : String(Number(n.toFixed(2))).replace('.', ',');
const START_K = (u: Uid) => `${u}:forme:cutstart`;

interface Day { weight?: number; measures?: Record<string, number>; workout?: { label: string }; compo?: { fat: number; muscle?: number; water?: number; at?: string } }

/** 23/11 Kouider (capture « Composition corporelle » de la salle) : courbe % gras / muscle / eau d'une balance à impédance.
 *  Le vrai repère de la sèche = MASSE MAIGRE en kg (poids × (1 − gras %)) : si elle tient pendant que le gras baisse, il ne perd pas de muscle.
 *  Ces balances varient de 3-5 points selon l'eau → on compare des mesures à ≥ 6 jours d'écart, jamais un chiffre seul. */
export async function compoTrend(uid: Uid = 'kouider', days0?: Record<string, Day>) {
  const days = days0 ?? await json<Record<string, Day>>(`${uid}:forme:days`, {});
  const dates = Object.keys(days).sort();
  const wAt = (d: string) => { const w = dates.filter(x => x <= d && days[x]!.weight).pop() ?? dates.find(x => days[x]!.weight); return w ? days[w]!.weight! : null; };
  const raw = dates.filter(d => days[d]!.compo?.fat).map(d => { const c = days[d]!.compo!, kg = wAt(d); return { date: d, ...c, kg, leanKg: kg ? r1(kg * (1 - c.fat / 100)) : null, fatKg: kg ? r1(kg * c.fat / 100) : null }; });
  // 16/12 : une mesure aberrante de la balance faisait annoncer un faux progrès. Un corps ne perd pas plus de ~1 pt de gras par semaine : au-delà de 3,5 pts + 1 pt/semaine, la
  // mesure est montrée à part (« à refaire ») et ne compte ni dans la courbe ni dans le verdict.
  const points: typeof raw = [], suspect: typeof raw = [];
  for (const p of raw) { const prev = points[points.length - 1]; (prev && Math.abs(p.fat - prev.fat) > 3.5 + dayDiff(prev.date, p.date) / 7 ? suspect : points).push(p); }
  const off = suspect[suspect.length - 1] ?? null;
  if (!points.length) return { points, last: null, line: '', suspect: off };
  const last = points[points.length - 1]!, ref = [...points].reverse().find(x => dayDiff(x.date, last.date) >= 6) ?? null;
  const dFat = ref ? r1(last.fat - ref.fat) : null, dLean = ref && last.leanKg != null && ref.leanKg != null ? r1(last.leanKg - ref.leanKg) : null;
  const verdict = dFat == null ? 'première mesure = point de départ' : dFat <= -0.5 && (dLean ?? 0) >= -0.5 ? 'le gras baisse sans perte de muscle : la sèche marche'
    : dFat <= -0.5 ? 'le gras baisse mais la masse maigre aussi : protéines hautes, charges lourdes, pas plus de déficit'
    : dFat >= 1 ? 'le gras remonte : regarde le déficit et les pesées de la semaine (ou mesure prise dans d\'autres conditions)' : 'stable (dans la marge d\'erreur de la balance)';
  const line = `Composition (balance salle, ${last.date}) : gras ${last.fat} %${last.fatKg != null ? ` (≈ ${last.fatKg} kg)` : ''}${last.leanKg != null ? `, masse maigre ≈ ${last.leanKg} kg` : ''}${last.water ? `, eau ${last.water} %` : ''}${ref ? ` ; depuis le ${ref.date} : gras ${dFat! > 0 ? '+' : ''}${dFat} pt${dLean != null ? `, masse maigre ${dLean > 0 ? '+' : ''}${dLean} kg` : ''}` : ''} → ${verdict}. Abdos visibles vers 12-14 %.${off && off.date > last.date ? ` ⚠️ La mesure du ${off.date} (${off.fat} % de gras, ${off.water ?? '?'} % d'eau) est IMPOSSIBLE en si peu de temps : erreur de la balance, ne la cite jamais comme un résultat.` : ''}`;
  return { points: points.slice(-26), suspect: off && off.date > last.date ? off : null, last, ref: ref?.date ?? null, dFat, dLean, verdict, line };
}
interface Lift { name: string; now: number; before: number | null; pct: number | null; date: string; kg: number; reps: number }

/** Tendance lissée (moyenne mobile exponentielle, ~10 % par jour, trous comblés) */
function trendOf(w: Array<{ date: string; kg: number }>) {
  const out: Array<{ date: string; kg: number; trend: number }> = [];
  let t = 0, last = '';
  for (const x of w) {
    if (!last) t = x.kg;
    else { const gap = Math.max(1, dayDiff(last, x.date)); const a = 1 - Math.pow(0.9, gap); t = t + a * (x.kg - t); }
    out.push({ ...x, trend: Number(t.toFixed(2)) }); last = x.date;   // 13/11 : r1(t*10)/10 donnait des 78.60999999
  }
  return out;
}
const trendAt = (tr: Array<{ date: string; trend: number }>, date: string) => [...tr].reverse().find(x => x.date <= date)?.trend ?? null;

/** 09/11 — UN SEUL rythme de perte pour toute l'app (Progrès disait « 2 kg/sem, arrivée le 16/11 », Sèche « 1,17 kg/sem, le 21/11 ») :
 *  vitesse sur la tendance lissée des 7 derniers jours (l'eau du jour ne compte pas), pas « 1re pesée − dernière pesée ». */
export function weightPace(weights: Array<{ date: string; kg: number }>, today: string, fallbackKg: number): { rateWeek: number | null; trend: number; real: number } {
  const tr = trendOf(weights);
  const cur = tr.length ? tr[tr.length - 1]!.trend : fallbackKg;
  const wAgo = trendAt(tr, addDays(today, -7));
  // 26/11 : dernière pesée le 17/11 → tendance plate → « 0 kg/sem » affiché (faux) : pas de vitesse sans pesée depuis > 5 jours
  const fresh = weights.length > 0 && dayDiff(weights[weights.length - 1]!.date, today) <= 5;
  // 02/12 : pesées espacées → la tendance « d'il y a 7 j » datait en fait de bien plus longtemps → vitesse presque doublée,
  // et une fausse décision « tu perds trop vite ». Vitesse = écart ramené aux VRAIS jours écoulés entre pesées.
  const anchor = [...tr].reverse().find(x => x.date <= addDays(today, -7));
  const lastD = weights.length ? weights[weights.length - 1]!.date : today;
  const span = anchor ? dayDiff(anchor.date, lastD) : 0;
  const rateWeek = fresh && wAgo != null && anchor && span >= 5 && weights.length >= 5 && dayDiff(weights[0]!.date, today) >= 7 ? Number(((anchor.trend - cur) / span * 7).toFixed(2)) : null;   // 13/11 : « 0.8099999999999999 kg/semaine » affiché
  return { rateWeek, trend: cur, real: weights.length ? weights[weights.length - 1]!.kg : fallbackKg };
}

export async function cutStatus(uid: Uid = 'kouider') {
  const today = localNow().date;
  // 10/11 : toutes les lectures indépendantes partent en même temps (avant : ~10 lectures en file → ~0,8 s par réponse).
  const logP = uid === 'kouider' ? import('./sport-coach.js').then(m => m.readSportLog()).catch(() => []) : Promise.resolve([]);
  const exlogP = json<Record<string, Array<{ date: string; kg?: number; reps?: number; name?: string }>>>(`${uid}:forme:exlog`, {});
  const healthP = json<Array<{ date: string; steps?: number; sleep_h?: number }>>('health:daily', []);
  const startP = kvGet(START_K(uid)).catch(() => null);
  const [p, days] = await Promise.all([getFormeProfile(uid), json<Record<string, Day>>(`${uid}:forme:days`, {})]);
  const weights = Object.entries(days).filter(([, d]) => d.weight).map(([date, d]) => ({ date, kg: d.weight! })).sort((a, b) => a.date.localeCompare(b.date));
  const tr = trendOf(weights);
  const pace = weightPace(weights, today, p.weightKg);
  const cur = pace.trend;          // tendance lissée → sert seulement à la vitesse
  // 07/11 Kouider : « il dit 79,4 alors que je me suis pesé à 78 hier » → le poids affiché = sa DERNIÈRE vraie pesée, pas la tendance
  const real = pace.real;
  const wAgo = trendAt(tr, addDays(today, -7)), w2Ago = trendAt(tr, addDays(today, -14));
  const rateWeek = pace.rateWeek;          // kg perdus / semaine (+ = perte)
  const ratePct = rateWeek != null ? Math.round(rateWeek / cur * 1000) / 10 : null;
  const prevRate = w2Ago != null && wAgo != null ? Math.round((w2Ago - wAgo) * 100) / 100 : null;

  // Mangé + dépense des 14 derniers jours (jours où il a noté au moins 2 repas = jour « complet »)
  const f = await import('./forme-food.js');
  const cfgP = f.foodCfg(uid);
  const hist: Array<{ date: string; eaten: number; p: number; burn: number; target: number; pGoal: number; complete: boolean }> = [];
  // 10/11 : les 14 jours se lisaient l'un après l'autre (≈2 s avant chaque réponse du cerveau) → en parallèle, même ordre.
  const dates = Array.from({ length: 14 }, (_, k) => addDays(today, k - 13));
  const [cfg, ...budgets] = await Promise.all([cfgP, ...dates.map(d => f.foodBudget(uid, d))]);
  dates.forEach((d, k) => { const b = budgets[k]!; hist.push({ date: d, eaten: b.eaten.kcal, p: b.eaten.p, burn: b.burn, target: b.target, pGoal: b.proteinGoal, complete: b.meals.length >= 2 && !isIncompleteDay(b.eaten.kcal, b.meals.length) }); });   // 17/12 : < 850 kcal = il manque un repas, ce jour ne compte pas
  const full = hist.filter(h => h.complete && h.date < today);
  const avgEaten = full.length ? Math.round(full.reduce((a, h) => a + h.eaten, 0) / full.length) : null;
  const avgBurnWatch = full.length ? Math.round(full.reduce((a, h) => a + h.burn, 0) / full.length) : null;
  // Dépense adaptative : il faut ≥ 10 jours notés ET ≥ 10 jours de tendance de poids
  let adaptive: { tdee: number; vsWatch: number; days: number } | null = null;
  let adaptiveWhy = '';
  if (full.length >= 10 && tr.length >= 4) {
    const a = full[0]!.date, z = full[full.length - 1]!.date;
    const ta = trendAt(tr, a), tz = trendAt(tr, z), n = dayDiff(a, z);
    // 26/11 (Kouider : « regarde que tout ce qui est kcal brûlées est vrai ») : « vraie dépense 1625, la montre surestime de 884 »
    // = plus de pesée depuis le 17/11 (ses repas, eux, sont tous notés). Affiché SEULEMENT si les pesées couvrent
    // la période et si le résultat est crédible (≥ 1,25 × métabolisme de base) ; sinon on dit pourquoi.
    const inWin = weights.filter(w => w.date >= addDays(a, -3) && w.date <= addDays(z, 3));
    const lastW = weights[weights.length - 1]?.date ?? '';
    const bmr = budgets[budgets.length - 1]?.bmr ?? 0;
    if (ta != null && tz != null && n >= 9) {
      const tdee = Math.round(avgEaten! + (ta - tz) * 7700 / n);
      if (inWin.length < 3 || !lastW || dayDiff(lastW, z) > 4) adaptiveWhy = `Il me manque des pesées : la dernière date du ${lastW ? lastW.slice(8, 10) + '/' + lastW.slice(5, 7) : '—'}. Pèse-toi le matin à jeun 2-3 fois par semaine.`;
      // 26/11 Kouider : « tous mes repas sont notés, je note vraiment tout » → jamais l'accuser d'oublier des repas
      else if (bmr && tdee < bmr * 1.25) adaptiveWhy = `Pas encore fiable : le poids bouge aussi avec l'eau et le sel d'un jour à l'autre. Encore quelques pesées et le calcul se stabilise.`;
      else adaptive = { tdee, vsWatch: tdee - avgBurnWatch!, days: full.length };
    }
  }

  // 7 derniers jours : déficit tenu ? protéines ? (aujourd'hui compris pour l'affichage)
  const week = hist.slice(-7).map(h => ({ date: h.date, logged: h.complete, deficitOk: h.complete && h.eaten <= h.target + 50, proteinOk: h.p >= h.pGoal * 0.9 }));

  // Force pendant la sèche : 1RM estimé (Epley) — journal du coach + fiches FORME
  // 16/11 (Kouider : « je n'ai pas fait 92 kg au butterfly ») : on garde aussi la vraie meilleure série (66 kg × 12) ; l'id « ~mwiuf57z0 » des fiches est retiré du nom
  const best = new Map<string, Array<{ date: string; e1: number; kg: number; reps: number }>>();
  // 03/12 : le journal du coach a parfois des noms anglais (« Lateral raise ») → même nom français que les fiches (sinon 2 lignes pour 1 exercice)
  const EN_FR: Array<[RegExp, string]> = [[/^(dumbbell )?lateral raises?$/i, 'Élévation latérale'], [/^élévations? latérales?$/i, 'Élévation latérale'], [/^incline (bench |dumbbell |chest )?press$/i, 'Développé incliné'], [/^(barbell )?bench press$/i, 'Développé couché'],
    [/^(wide grip )?lat pull ?downs?$/i, 'Tirage vertical prise large'], [/^(seated )?cable rows?$/i, 'Tirage horizontal'], [/^(dumbbell )?shoulder press$/i, 'Développé épaules'], [/^leg press$/i, 'Presse à cuisses'],
    [/^(barbell |dumbbell )?bicep?s? curls?$/i, 'Curl biceps'], [/^hammer curls?$/i, 'Curl marteau'], [/^triceps? push ?downs?( rope)?$/i, 'Extension triceps poulie'], [/^chest press$/i, 'Développé machine'],
    [/^(pec deck|butterfly|chest fly|dumbbell flyes?)$/i, 'Papillon'], [/^(rear delt fly|reverse fly(es)?)$/i, 'Oiseau'], [/^(barbell )?squat$/i, 'Squat'], [/^(barbell )?deadlift$/i, 'Soulevé de terre'], [/^pull ?ups?$/i, 'Tractions'], [/^face pulls?$/i, 'Face pull']];
  const pretty = (n: string) => { const t = n.replace(/~.*$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(); const fr = EN_FR.find(([re]) => re.test(t))?.[1]; if (fr) return fr; return t.charAt(0).toUpperCase() + t.slice(1); };
  // 17/12 : un exercice noté sous 2 noms = 1 seule ligne, sous le nom le plus récent (sinon fausse « baisse » de force)
  const { exerciseGroup, exKeyer } = await import('./sport-coach.js');
  const lastName = new Map<string, { date: string; name: string }>();
  const keyOf = (name: string) => { const g = exerciseGroup(name); return g == null ? name : `grp${g}`; };
  const push = (raw: string, date: string, kg?: number, reps?: number) => {
    if (!kg || !reps || reps > 15 || kg < 5) return;
    const shownName = pretty(raw), name = keyOf(shownName);
    if ((lastName.get(name)?.date ?? '') <= date) lastName.set(name, { date, name: shownName });
    const e1 = kg * (1 + reps / 30);
    const l = best.get(name) ?? []; const same = l.find(x => x.date === date);
    if (same) { if (e1 > same.e1) Object.assign(same, { e1, kg, reps }); } else l.push({ date, e1, kg, reps }); best.set(name, l);
  };
  if (uid === 'kouider') {
    // 17/12 : vrai nom de l'exercice, pas l'identifiant (« triceps_rope » est devenu « Extension derrière la tête », « push_rowing_machine » = Rowing machine)
    const [log, kx] = await Promise.all([logP, exKeyer()]);
    for (const s of log) for (const x of s.sets ?? []) push(kx.name(x.ex), s.date, x.kg, x.reps);
  }
  const exlog = await exlogP;
  // 03/12 : « Wide Grip Lat Pulldown baisse » dans le bilan → nom FRANÇAIS de la bibliothèque (même nom que le journal du coach)
  let frNames: Record<string, string> = {};
  try { frNames = JSON.parse((await kvGet('sport:exlib:names:fr')) ?? '{}') as Record<string, string>; } catch { /* noms bruts */ }
  const frOf = (id: string, name?: string) => { const base = id.replace(/~.*$/, ''); return frNames[base] ?? (name && !/^[A-Z][\w-]*(_[\w-]+)+$/.test(name) ? name : null) ?? frNames[(name ?? '').replace(/ /g, '_')] ?? name ?? base.replace(/_/g, ' '); };
  for (const [id, l] of Object.entries(exlog)) for (const x of l) push(frOf(id, x.name), x.date, x.kg, x.reps);
  const allLifts: Lift[] = [...best.entries()].map(([key, l]) => {
    const name = lastName.get(key)?.name ?? key;
    l.sort((a, b) => a.date.localeCompare(b.date));
    // 17/12 : meilleure série des 10 derniers jours d'entraînement de cet exercice → une seule séance plus légère n'est pas une « baisse de force »
    const end = l[l.length - 1]!.date;
    const last = l.filter(x => dayDiff(x.date, end) <= 10).reduce((a, b) => (b.e1 >= a.e1 ? b : a));
    const old = [...l].reverse().find(x => dayDiff(x.date, last.date) >= 14) ?? null;
    return { name, now: r1(last.e1), before: old ? r1(old.e1) : null, pct: old && Math.abs((last.e1 - old.e1) / old.e1) <= 0.4 ? Math.round((last.e1 - old.e1) / old.e1 * 1000) / 10 : null, date: last.date, kg: last.kg, reps: last.reps, n: l.length };
  }).filter(x => dayDiff(x.date, today) <= 35).sort((a, b) => (b as Lift & { n: number }).n - (a as Lift & { n: number }).n).map(({ name, now, before, pct, date, kg, reps }) => ({ name, now, before, pct, date, kg, reps }));
  const lifts = allLifts.slice(0, 6);
  const dropping = lifts.filter(l => l.pct != null && l.pct <= -5);

  // Score du jour (0-100) : déficit 30, protéines 25, muscu ou 8 000 pas 20, sommeil 15, pesée 10
  const health = await healthP;
  const h = health.find(x => x.date === today);
  const t = hist[hist.length - 1]!;
  const trained = !!days[today]?.workout || (uid === 'kouider' && (await logP).some(s => s.date === today));
  const evening = localNow().hhmm >= '20:00';
  // 16/12 il se couche à 23 h et se lève à 5 h pour la salle → 7 h est impossible en semaine : 6 h la semaine, 7 h le dimanche
  const sleepGoal = uid === 'kouider' && new Date(`${today}T12:00:00Z`).getUTCDay() !== 0 ? 6 : 7;
  const hm = (x: number) => { const m = Math.round(x * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
  const parts: Array<{ k: string; ok: boolean; pending?: boolean; pts: number; hint: string }> = [
    // 17/12 : « Déficit ✅ » à 9 h du matin après un petit-déj ne voulait rien dire → jugé le soir (20 h) seulement, « en cours » avant
    { k: 'Déficit', ok: evening && t.complete && t.eaten <= t.target + 50, pending: !evening && t.eaten <= t.target + 50, pts: 30, hint: t.eaten ? `${t.eaten}/${t.target} kcal${evening ? '' : ', en cours'}` : 'aucun repas noté' },
    { k: 'Protéines', ok: t.p >= t.pGoal * 0.9, pts: 25, hint: `${t.p}/${t.pGoal} g` },
    { k: 'Muscu ou 8 000 pas', ok: trained || (h?.steps ?? 0) >= 8000, pts: 20, hint: trained ? 'séance faite' : h?.steps == null ? 'pas reçu' : `${h.steps.toLocaleString('fr-FR')} pas` },
    { k: `Sommeil ${sleepGoal} h`, ok: (h?.sleep_h ?? 0) >= sleepGoal - 0.1, pts: 15, hint: h?.sleep_h ? hm(h.sleep_h) : 'pas reçu' },
    { k: 'Pesée', ok: !!days[today]?.weight, pts: 10, hint: days[today]?.weight ? `${days[today]!.weight} kg` : 'pas pesé ce matin' },
  ];
  const score = parts.reduce((a, x) => a + (x.ok ? x.pts : 0), 0);

  // Début de la sèche (1er repas noté, ou réglé à la main) → durée, pause diète
  let start = await startP;
  if (!start) { start = hist.find(x => x.eaten > 0)?.date ?? today; await kvSet(START_K(uid), start).catch(() => {}); }
  const weeksIn = Math.floor(dayDiff(start, today) / 7);
  const goalKg = p.targetKg && p.targetKg < real ? p.targetKg : null;
  const toLose = goalKg ? r1(real - goalKg) : 0;
  const eta = goalKg && rateWeek && rateWeek > 0.05 ? addDays(today, Math.ceil(toLose / rateWeek * 7)) : null;
  const waist = Object.entries(days).filter(([, d]) => d.measures?.taille).sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({ date, cm: d.measures!.taille! }));
  // 13/11 Kouider « plus booster » : % de graisse estimé (méthode US Navy : taille + cou + hauteur, ±3 %) et quand les abdos se voient (~12 %).
  const neck = Object.entries(days).filter(([, d]) => d.measures?.cou).sort(([a], [b]) => a.localeCompare(b)).map(([, d]) => d.measures!.cou!).pop() ?? null;
  const hcm = Number(p.heightCm) || null, wcm = waist.length ? waist[waist.length - 1]!.cm : null;
  let fat: { pct: number; fatKg: number; leanKg: number; absKg: number; atFloorPct: number | null; absEta: string | null; neck: number } | null = null;
  if (neck && hcm && wcm && wcm - neck > 5) {
    const pct = Math.round((495 / (1.0324 - 0.19077 * Math.log10(wcm - neck) + 0.15456 * Math.log10(hcm)) - 450) * 10) / 10;
    if (pct > 3 && pct < 50) {
      const kgNow = real, leanKg = r1(kgNow * (1 - pct / 100)), fatKg = r1(kgNow - leanKg);
      const absKg = r1(leanKg / 0.88);                       // poids où il serait à 12 % (abdos visibles) en gardant son muscle
      const floor = goalKg ?? 72;
      const atFloorPct = absKg < floor ? Math.round((1 - leanKg / floor) * 1000) / 10 : null;   // plancher 75 kg : % de gras à 75 kg
      const toGo = Math.max(0, kgNow - Math.max(absKg, floor));
      const absEta = atFloorPct == null && rateWeek && rateWeek > 0 ? addDays(today, Math.ceil(toGo / rateWeek * 7)) : null;
      fat = { pct, fatKg, leanKg, absKg, atFloorPct, absEta, neck };
    }
  }

  // Bilan de la semaine : UNE décision (règles RP Diet / MacroFactor), qu'il applique d'un bouton
  let decision: { text: string; deficit: number | null; level: 'ok' | 'up' | 'down' | 'wait' | 'break' } = { text: '', deficit: null, level: 'wait' };
  const logged7 = week.filter(x => x.logged).length;
  // 🛑 09/11 Kouider : « 75 kg c'est le minimum et en même temps le maximum : je veux juste me muscler, rentrer le ventre, abdos, gros bras
  // et pecs ». Son poids visé est donc un PLANCHER : à l'approche on freine, arrivé on arrête le déficit (maintien) — et ça passe avant
  // toutes les autres règles. À 75 le déficit est coupé d'office (pas besoin d'appuyer) : une sèche oubliée ne le fait pas maigrir plus.
  const floor = uid === 'kouider' && p.targetKg ? p.targetKg : null;
  const lowest = Math.min(real, cur);
  const atFloor = floor != null && lowest <= floor + 0.3;
  const nearFloor = floor != null && !atFloor && real <= floor + 1.5;
  if (atFloor && cfg.deficit > 0) {
    await f.setFoodCfg({ deficit: 0 }, uid).catch(() => {});
    cfg.deficit = 0;
    if (!(await kvGet(`${uid}:forme:cut:floor_told`).catch(() => null))) {
      await kvSet(`${uid}:forme:cut:floor_told`, today).catch(() => {});
      await import('./ai-util.js').then(m => m.tg(`🎯 ${floor} kg atteint (pesée ${real} kg) : c'est ton plancher, on ne descend plus.\nJ'ai arrêté le déficit tout seul : tu manges maintenant à ta dépense (maintien), protéines hautes.\nLa suite, c'est de la construction : abdos, bras, pecs — charges qui montent, ventre qui rentre, même poids sur la balance.`)).catch(() => {});
    }
  }
  if (atFloor) decision = { level: 'break', deficit: null, text: real < floor! - 0.5
    ? `Tu es à ${real} kg, SOUS ton plancher de ${floor} kg : mange 200 kcal de plus par jour (féculents autour de la séance) jusqu'à revenir à ${floor}. Pas de déficit. On construit : abdos, bras, pecs.`
    : `${floor} kg atteint : c'est ton plancher, on ne descend plus. Déficit arrêté — tu manges à ta dépense, ${t.pGoal} g de protéines, et on construit : abdos, bras, pecs. Le chiffre à suivre maintenant, c'est ton tour de taille et tes charges, plus la balance.` };
  else if (nearFloor && cfg.deficit > 250) decision = { level: 'up', deficit: 250, text: `Plus que ${r1(real - floor!)} kg avant ton plancher de ${floor} kg : on freine pour arriver en douceur sans perdre de muscle. Déficit ramené à 250 kcal/jour.` };
  else if (rateWeek == null && weights.length >= 5 && dayDiff(weights[weights.length - 1]!.date, today) > 5) decision = { level: 'wait', deficit: null, text: `Ta dernière pesée date du ${weights[weights.length - 1]!.date.slice(8, 10)}/${weights[weights.length - 1]!.date.slice(5, 7)} : pèse-toi demain matin (à jeun, après les toilettes), puis 2-3 fois par semaine, pour que je voie si tu perds vraiment.` };
  else if (rateWeek == null) decision = { level: 'wait', deficit: null, text: `Pèse-toi chaque matin (à jeun, après les toilettes) : il me faut 5 pesées sur au moins 7 jours pour calculer ta vraie vitesse de sèche (tu en as ${weights.length}).` };
  else if (logged7 < 4) decision = { level: 'wait', deficit: null, text: `Seulement ${logged7} jour(s) noté(s) sur 7 : note tous tes repas (photo) cette semaine, sinon on ne peut pas savoir si c'est le déficit ou les oublis.` };
  else if (weeksIn >= 12 || (dropping.length >= 2 && (ratePct ?? 0) > 0.7)) decision = { level: 'break', deficit: 0, text: weeksIn >= 12 ? `${weeksIn} semaines de sèche : fais 1 semaine de PAUSE DIÈTE au maintien (même sport, même protéines). Ton corps récupère, ta faim se calme, et la perte repart mieux après.` : `Ta force baisse sur ${dropping.length} exercices et tu perds vite : 1 semaine au maintien pour protéger ton muscle.` };
  else if (ratePct != null && ratePct > 1.1) decision = { level: 'up', deficit: Math.max(250, cfg.deficit - 150), text: `Tu perds ${frN(rateWeek)} kg/semaine (${frN(ratePct)} %) : trop vite, tu risques de perdre du muscle. On mange 150 kcal de plus par jour.` };
  else if (ratePct != null && ratePct < 0.25 && prevRate != null && prevRate < cur * 0.0025 && logged7 >= 5) decision = { level: 'down', deficit: Math.min(750, cfg.deficit + 100), text: `Ça stagne depuis 2 semaines (${frN(rateWeek ?? 0)} kg/sem) alors que tu notes bien : −100 kcal par jour OU +2 000 pas par jour (ton choix).` };
  else if (dropping.length) decision = { level: 'ok', deficit: null, text: `Bonne vitesse, mais ${dropping[0]!.name} baisse (${String(dropping[0]!.pct).replace('.', ',').replace('-', '−')} %) : garde les charges lourdes, 2 g de protéines/kg, dors le plus possible. On ne touche pas aux calories.` };
  else decision = { level: 'ok', deficit: null, text: rateWeek != null ? `Parfait : ${frN(rateWeek)} kg/semaine (${frN(ratePct)} %), dans la zone 0,5-1 %. On ne change rien, continue.` : 'Continue comme ça cette semaine.' };
  // 01/01/2027 : malade = sèche en pause partout (la carte proposait « Appliquer : déficit 250 » alors que Séance disait « déficit en pause »)
  const sick = uid === 'kouider' && await import('./sport-coach.js').then(m => m.sickOn(today)).catch(() => false);
  if (sick) decision = { level: 'wait', deficit: null, text: 'Tu es malade : la sèche est en pause. Mange à ta faim, bois et dors. On reprend les calculs quand tu es guéri.' };

  return {
    today, start, weeksIn, sick, deficit: cfg.deficit,
    weight: { current: r1(real), trend: r1(cur), last: weights[weights.length - 1] ?? null, goalKg, toLose, eta, rateWeek, ratePct, points: tr.slice(-60), loggedToday: !!days[today]?.weight },
    adaptive, adaptiveWhy, avgEaten, avgBurnWatch, week, lifts, allLifts, dropping: dropping.map(x => x.name),
    score, parts, decision, waist: waist.slice(-12), fat, neck, compo: await compoTrend(uid, days).catch(() => null), protein: { goal: t.pGoal, perKg: r1(t.pGoal / cur) },
  };
}
export type CutStatus = Awaited<ReturnType<typeof cutStatus>>;

/** Applique la décision du bilan (nouveau déficit) */
export async function applyCutDecision(uid: Uid, deficit: number): Promise<number> {
  const f = await import('./forme-food.js');
  return (await f.setFoodCfg({ deficit }, uid)).deficit;
}

/** Ligne pour Dzaryx (dossier, appels) */
export async function cutText(): Promise<string> {
  const c = await cutStatus('kouider');
  return `SÈCHE (FORME → Sèche) : semaine ${c.weeksIn + 1}, poids ${c.weight.current} kg (dernière pesée)${c.weight.rateWeek != null ? ` (${c.weight.rateWeek} kg/sem, ${c.weight.ratePct} %)` : ''}${c.weight.eta ? `, objectif ${c.weight.goalKg} kg vers le ${c.weight.eta}` : ''}. Score du jour ${c.score}/100. ${c.adaptive ? `Vraie dépense mesurée ${c.adaptive.tdee} kcal (montre ${c.adaptive.vsWatch >= 0 ? 'sous-estime' : 'surestime'} de ${Math.abs(c.adaptive.vsWatch)}). ` : ''}${c.dropping.length ? `Force en baisse : ${c.dropping.join(', ')}. ` : ''}Bilan : ${c.decision.text}`;
}

// ── 🧠 ÉTAT PHYSIQUE pour TOUS les cerveaux (Kouider 01/11 : « Dzaryx doit utiliser toutes les infos de FORME, aussi
// pour le coach de vie et le reste ») : une ligne courte, en cache 10 min (le calcul complet prend ~3 s).
let snapCache: { at: number; text: string } | null = null;
export function clearFormeSnapshot(): void { snapCache = null; }
export async function formeSnapshot(): Promise<string> {
  if (snapCache && Date.now() - snapCache.at < 10 * 60_000) return snapCache.text;
  const today = localNow().date;
  const [c, sport, ready, sleep, ins, photos] = await Promise.all([
    cutStatus('kouider').catch(() => null),
    import('./sport-coach.js').then(async m => { const log = await m.readSportLog(); const done = log.find(l => l.date === today); const planned = await m.sportSessionFor(today).catch(() => null); return { done, planned }; }).catch(() => null),
    import('./health-hub.js').then(m => m.healthBrief()).then(t => t.replace(/\n/g, ' ')).catch(() => ''),   // 16/12 : le même état que l'onglet Santé
    import('./sleep-coach.js').then(m => m.sleepContextLine()).catch(() => ''),
    import('./forme-insights.js').then(m => m.formeInsights('kouider')).catch(() => null),
    import('./forme.js').then(m => m.readPhotos('kouider')).catch(() => []),
  ]);
  const lastPh = [...photos].reverse().find(p => p.analysis && p.analysis.visible !== 'non');
  const noLegs = await import('./sport-coach.js').then(m => m.legsExcluded()).catch(() => false);
  const notTrained = ins ? Object.entries(ins.sets).filter(([m, n]) => n === 0 && !(noLegs && /jambes/i.test(m))).map(([m]) => m) : [];
  const ill = await import('./sport-coach.js').then(m => m.sickOn(today)).catch(() => false);
  const bits = [
    ill ? 'IL EST MALADE : séances en pause, mange à sa faim, AUCUN reproche sur le sport, le déficit, les protéines ou la pesée' : '',
    sport?.done ? `Sport aujourd'hui : FAIT (${sport.done.note?.startsWith('Fait en vrai') ? sport.done.note.split('·')[0]!.replace('Fait en vrai : ', '') : await import('./sport-coach.js').then(m => m.sessionLabel(sport.done!)).catch(() => 'séance')}${sport.done.durationMin ? `, ${sport.done.durationMin} min` : ''})` : /^(Pas de sport|Jeudi : magasin)/.test(String(sport?.planned ?? '')) ? `Sport aujourd'hui : ${sport!.planned}` : sport?.planned ? `Sport aujourd'hui : prévu, pas encore fait (${String(sport.planned).split('\n')[0]!.slice(0, 80)})` : 'Pas de sport prévu aujourd\'hui',
    ins ? `semaine ${ins.week.done}/${ins.week.target} séances${notTrained.length && !ill ? `, muscles pas travaillés en 7 j : ${notTrained.join(', ')}` : ''}` : '',
    c ? `sèche semaine ${c.weeksIn + 1} : poids ${c.weight.current} kg (dernière pesée)${c.weight.rateWeek != null ? ` (${c.weight.rateWeek > 0 ? '−' : '+'}${Math.abs(c.weight.rateWeek)} kg/sem)` : ''}, objectif ${c.weight.goalKg ?? '?'} kg${c.weight.eta ? ` vers le ${c.weight.eta}` : ''} ; ${ill ? 'score du jour en pause (malade)' : `score du jour ${c.score}/100 (${c.parts.filter(p => !p.ok).map(p => `${p.k} manquant : ${p.hint}`).join(', ') || 'tout bon'})`}` : '',
    c?.dropping.length ? `force en baisse : ${c.dropping.join(', ')}` : '',
    c?.compo?.line ?? '',
    c?.lifts?.length ? `meilleures séries réelles (dernière séance) : ${c.lifts.slice(0, 5).map((l: { name: string; now: number; pct: number | null; kg?: number; reps?: number }) => `${l.name} ${l.kg ? `${l.kg} kg × ${l.reps}` : `${l.now} kg (max estimé)`}${l.pct != null ? ` (${l.pct > 0 ? '+' : ''}${l.pct} % en 2 sem.)` : ''}`).join(', ')}` : '',
    c ? `déficit visé ${c.deficit} kcal/j, protéines visées ${c.protein.goal} g/j` : '',
    await import('./forme-skin.js').then(m => m.skinLine()).catch(() => ''),   // 30/12 : peau & muscle
    ready, sleep,
    lastPh ? `dernière photo du corps (${lastPh.date}) : ${lastPh.analysis!.summary.slice(0, 160)}` : '',
  ].filter(Boolean);
  const text = `ÉTAT PHYSIQUE (app FORME + montre, à jour) : ${bits.join(' · ')}. UTILISE-LE partout (coach de vie, moral, business, planning) : nuit courte / récupération basse = journée plus douce et pas de grosses décisions le soir ; séance pas faite = propose le meilleur moment ; protéines ou déficit manquants = rappel au bon moment, sans sermon. Jamais de nourriture/repas dans l'agenda. VÉRITÉS FIXES (21/11, réponse « gros biceps » vérifiée) : 1) POIDS : 1 à 2 kg d'écart matin/soir est NORMAL (eau, nourriture, sel, glucides) — seule la pesée du matin à jeun compte, on juge sur la tendance de la semaine, jamais sur un chiffre du soir ; 2) BRAS EN SÈCHE : ne promets jamais « X cm de tour de bras » — en sèche le gras qui part peut faire baisser le tour ; parle de bras plus dessinés et de charges qui montent (repère = force + photos) ; 3) BICEPS : le curl barre travaille les DEUX portions (pas « la courte ») ; la courte portion = curl pupitre/Larry Scott, la longue = curl incliné, l'épaisseur = curl marteau (brachial) ; 4) PROTÉINES : utilise UNIQUEMENT le chiffre « protéines visées » ci-dessus, aucun autre (pas 1,8 g/kg d'une analyse photo) ; 5) PLANNING : pas de séance prévue = pas de salle (dimanche il travaille), n'invente aucune séance ; 6) LEVIERS DE SA SÈCHE (analyse du 11/12 sur ses vrais repas : peu de protéines, sucre presque tous les jours, gros repas fast-food, jours trop bas puis il remange) — quand il parle de manger, de faim ou d'un écart, ramène-le à CES règles, sans sermon : protéines à chaque repas (petit-déj whey/œufs/skyr plutôt que tartine chocolat), sucre seulement après une séance, fruits secs 30 g max, fast-food 1 fois/semaine choisi, jamais sous ~1 400-1 600 kcal même sans faim, pesée à la balance de la salle à chaque séance. Rythme sain près du but = 0,4-0,6 kg/semaine : ne le pousse jamais à manger moins pour aller plus vite.`;
  // Plancher de poids (09/11) : dit à TOUS les cerveaux, pour qu'aucun conseil ne le pousse sous son poids visé.
  // 16/11 (« commence les jambes ? » → « absolument, effet hormonal » alors qu'il a ÉCRIT « d'abord le haut, ensuite le bas »,
  // et « demain c'était BRAS » alors que c'était ÉPAULES) : ses objectifs écrits + les vraies prochaines séances, pour tous les cerveaux.
  const goalsLine = await (async () => {
    const g = JSON.parse((await kvGet('kouider:forme:goals').catch(() => null)) ?? 'null') as { note?: string; priority?: string[] } | null;
    if (!g?.note && !g?.priority?.length) return '';
    return ` SES OBJECTIFS SPORT ÉCRITS PAR LUI (app FORME) : ${g.note ? `« ${g.note.slice(0, 300)} »` : ''}${g.priority?.length ? ` · priorités : ${g.priority.join(', ')}` : ''}. Tout conseil sport/programme part de là : si tu conseilles autre chose, dis-lui franchement que ça change SON plan et pourquoi, sans arguments de salle non prouvés (ex. « les jambes font grossir les bras par les hormones » = faux).`;
  })().catch(() => '');
  const nextLine = await (async () => {
    const m = await import('./sport-coach.js');
    const out: string[] = [];
    for (const n of [1, 2, 3]) {
      const d = new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
      const t = await m.sportSessionFor(d).catch(() => null);
      out.push(`${d} : ${t ? String(t).split('\n')[0]!.replace(/\*\*/g, '').slice(0, 70) : 'pas de séance'}`);
    }
    return ` PROCHAINES SÉANCES (vraies, ne les invente jamais) : ${out.join(' · ')}.`;
  })().catch(() => '');
  // 19/11 : ses RÈGLES SPORT (« plus de jambes sauf si je demande ») — vues par tous les cerveaux.
  const rulesLine = await import('./sport-coach.js').then(m => m.readSportRules()).then(r => r.length
    ? ` RÈGLES SPORT DONNÉES PAR KOUIDER (OBLIGATOIRES : ne propose, ne programme, ne conseille JAMAIS l'inverse ; seule exception = il le demande lui-même dans son message) : ${r.map(x => `« ${x.text} »`).join(' · ')}.` : '').catch(() => '')
    + await import('./sport-coach.js').then(m => m.legPlanText()).then(t => t ? ` JAMBES : ${t}` : '').catch(() => '')
    + await import('./forme-menu.js').then(m => m.menuLine()).then(t => t ? ` ${t}` : '').catch(() => '');
  const fl = c?.weight.goalKg ?? (await getFormeProfile('kouider').catch(() => null))?.targetKg;
  const rule = fl ? ` RÈGLE DE POIDS (décidée par Kouider) : ${fl} kg est son MINIMUM et sa cible — ne lui conseille JAMAIS de descendre dessous ni de « perdre encore ». Son but est la forme du corps : ventre plat, abdos visibles, gros bras, pecs. Arrivé à ${fl} kg : maintien des calories, protéines hautes, charges qui montent.` : '';
  // 01/12 « assez de cardio et d'abdos ? » → réponse inventée (« séance CORE & MOBILITÉ », « 20 min de cardio après chaque séance »).
  // Le VRAI programme en une ligne : séances, exercices abdos et cardio de chacune.
  const progLine = await (async () => {
    try {
      // 31/12 : programForSkin = ses séances telles qu'il les voit (abdos ajoutés compris). Avant, le programme brut disait « abdos : aucun ».
      const p = await import('./sport-coach.js').then(m => m.programForSkin());
      if (!p?.sessions?.length) return '';
      const ABS = /abdo|crunch|gainage|relev|roue|bûcheron|planche/i, CARDIO = /tapis|\bv[ée]lo\b|elliptique|rameur|marche|course|cardio/i;
      return ` · PROGRAMME RÉEL (${p.sessions.length} séances, n'en invente aucune autre) : ${p.sessions.map(x => { const ex = x.exercises ?? []; const a = ex.filter(e => ABS.test(e.name)).map(e => `${e.name}${e.sets ? ` ${e.sets} × ${e.reps}` : ''}${e.optional && !e.skin ? ' (en plus, s\'il reste du temps)' : ''}`), c = ex.filter(e => CARDIO.test(e.name)).map(e => `${e.name}${e.reps ? ` ${e.reps}` : ''}`); return `${x.label} [abdos : ${a.join(', ') || 'aucun'} ; cardio : ${c.join(', ') || 'aucun (seulement l\'échauffement)'}]`; }).join(' / ')}. Son cardio quotidien = ses pas au travail (montre).`;
    } catch { return ''; }
  })();
  snapCache = { at: Date.now(), text: text + progLine + goalsLine + rulesLine + nextLine + rule };
  return snapCache.text;
  return text;
}

// ── 🖼️ « Ce que j'ai VRAIMENT fait » en images (Kouider 01/11 : « parfois je connais pas les noms ») ─────────────
// Il choisit les exercices en photo (bibliothèque ou photo de la machine) → séries dans l'historique de chaque exercice,
// séance du jour corrigée partout (sport_coach did : journal, FORME, agenda ; la séance prévue reste pour la prochaine fois).
const LIB_TO_COACH: Record<string, string> = { chest: 'pecs', shoulders: 'epaules', biceps: 'bras', triceps: 'bras', forearms: 'bras', lats: 'dos', 'middle back': 'dos',
  'lower back': 'dos', traps: 'dos', abdominals: 'abdos', quadriceps: 'jambes', hamstrings: 'jambes', glutes: 'jambes', calves: 'jambes', adductors: 'jambes', abductors: 'jambes' };
const MUS_FR: Record<string, string> = { pecs: 'Pecs', dos: 'Dos', epaules: 'Épaules', bras: 'Bras', jambes: 'Jambes', abdos: 'Abdos' };
export interface DidEx { id: string; name: string; p: string[]; sets: number; kg?: number; reps?: number }
export async function logDidByImages(uid: Uid, date: string, list: DidEx[]): Promise<string> {
  const exs = list.filter(x => x.id && x.name).slice(0, 20);
  if (!exs.length) throw new Error('Choisis au moins un exercice.');
  const { addExSets } = await import('./forme.js');
  const rows = exs.flatMap(x => Array.from({ length: Math.max(1, Math.min(10, Math.round(x.sets) || 3)) }, () => ({ id: x.id, kg: x.kg, reps: x.reps })));
  await addExSets(uid, rows, date);
  // Muscles travaillés (séries) → séance du programme la plus proche
  const mus: Record<string, number> = {};
  for (const x of exs) { const m = LIB_TO_COACH[x.p[0] ?? '']; if (m) mus[m] = (mus[m] ?? 0) + (Math.round(x.sets) || 3); }
  const muscles = Object.entries(mus).sort((a, b) => b[1] - a[1]).map(([m]) => m);
  const label = `${muscles.map(m => MUS_FR[m]).join(' + ') || 'Séance'} : ${exs.map(x => x.name).join(', ')}`.slice(0, 150);
  if (uid !== 'kouider') {
    const { updateDay } = await import('./forme.js');
    await updateDay(uid, date, d => { d.workout = { ...(d.workout ?? { session: 0, sets: [], at: Date.now() }), label: label.slice(0, 60) }; });
    return `✅ Noté : ${label}`;
  }
  const sc = await import('./sport-coach.js');
  await sc.exerciseMuscles();   // charge le programme officiel (SESSIONS)
  const total = Object.values(mus).reduce((a, b) => a + b, 0) || 1;
  // séance du programme qui correspond dans les DEUX sens : ses séries tombent dans la séance (cover) ET la séance a été
  // vraiment faite (recall) — « juste biceps » ≠ « Dos & Biceps »
  let best: { type: string; score: number } | null = null;
  for (const t of sc.ROTATION) {
    const ms = (sc.SESSIONS[t].muscles as string[]).filter(m => m !== 'cardio' && m !== 'abdos');
    if (!ms.length) continue;
    const cover = Object.entries(mus).filter(([m]) => ms.includes(m)).reduce((a, [, n]) => a + n, 0) / total;
    const recall = ms.filter(m => mus[m]).length / ms.length;
    if (cover >= 0.7 && recall >= 0.5 && (!best || cover * recall > best.score)) best = { type: t, score: cover * recall };
  }
  const type = best?.type;
  const r = await sc.sportCoachTool({ action: 'did', date, ...(type ? { type } : {}), note: label });
  snapCache = null;
  return `${r}\n🖼️ ${exs.length} exercice(s) ajouté(s) à ton historique (${rows.length} séries)${type ? '' : ` — ${label}`}.`;
}
