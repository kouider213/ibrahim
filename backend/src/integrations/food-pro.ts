/**
 * ANALYSE DES REPAS (30/12/2026) — Kouider : « pas assez d'info sur les calories et d'autres infos, je veux qu'elle fasse pro ».
 * Tout part de ce qu'il a VRAIMENT noté (repas, montre, balance) :
 *  - aujourd'hui : d'où viennent les calories brûlées, fibres / sucres / sel / graisses saturées / minéraux, protéines par repas ;
 *  - 28 jours : calendrier, semaine contre week-end, aliments qui pèsent le plus, vraie dépense déduite de la balance.
 * Un jour où il manque un repas n'entre dans aucune moyenne. Pas assez de données = on le dit, jamais un chiffre au hasard.
 * Les fibres, le sel, etc. sont ESTIMÉS par aliment (table pour 100 g gardée en base, une seule question à l'IA par aliment).
 */
import { ai, jsonOf, kvJson, kvPut } from './ai-util.js';
import { withKvSnapshot } from './app-store.js';
import { foodBudget, foodWeek, mealsOf, type FoodDay, type FoodPart, type MealLog, type Budget } from './forme-food.js';
import { localNow } from './morning-routine.js';
import type { Uid } from './forme.js';

export type MicroId = 'fi' | 'su' | 'sa' | 'se' | 'ca' | 'fe' | 'mg' | 'k' | 'vc';
/** Repères par jour pour un homme adulte (ANSES, OMS pour le sel). `max` = à ne pas dépasser, sinon à atteindre. */
export const MICROS: Array<{ id: MicroId; label: string; unit: string; ref: number; max?: boolean; tip: string }> = [
  { id: 'fi', label: 'Fibres', unit: 'g', ref: 30, tip: 'Elles calent et aident le ventre : légumes, lentilles, pois chiches, flocons d’avoine, pain complet, fruits.' },
  { id: 'su', label: 'Sucres', unit: 'g', ref: 100, max: true, tip: 'Le sucre des fruits et du lait compte aussi ici. Ce qui pèse : pâte à tartiner, bonbons, sodas, sirops.' },
  { id: 'sa', label: 'Graisses saturées', unit: 'g', ref: 24, max: true, tip: 'Fromage, beurre, viande grasse, chocolat. L’huile d’olive en a peu.' },
  { id: 'se', label: 'Sel', unit: 'g', ref: 5, max: true, tip: 'Trop de sel retient l’eau : la balance monte et le ventre gonfle. Charcuterie, sauces, fromage, plats tout prêts.' },
  { id: 'k', label: 'Potassium', unit: 'mg', ref: 3500, tip: 'Muscles et tension : pommes de terre, banane, tomates, légumes, poisson.' },
  { id: 'mg', label: 'Magnésium', unit: 'mg', ref: 380, tip: 'Muscles et sommeil : amandes, chocolat noir, légumes secs, céréales complètes.' },
  { id: 'ca', label: 'Calcium', unit: 'mg', ref: 950, tip: 'Os et contraction des muscles : skyr, lait, fromage, sardines.' },
  { id: 'fe', label: 'Fer', unit: 'mg', ref: 11, tip: 'L’énergie : viande rouge, lentilles, œufs. La vitamine C aide à l’absorber.' },
  { id: 'vc', label: 'Vitamine C', unit: 'mg', ref: 110, tip: 'Fabrique le collagène de la peau : poivron, kiwi, agrumes, tomates, brocoli.' },
];
export type Per100 = Record<MicroId, number>;
const TABLE_K = 'food:nutri:v1', IDS = MICROS.map(m => m.id), CAP: Per100 = { fi: 50, su: 100, sa: 95, se: 40, ca: 1500, fe: 40, mg: 600, k: 4000, vc: 300 };
const r0 = Math.round, r1 = (n: number) => Math.round(n * 10) / 10, avg = (l: number[]) => l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const nf = (n: number) => r0(n).toLocaleString('fr-FR').replace(/\u202f/g, ' ');

/** « Pain de mie (2 tranches) » et « pain de mie » = le même aliment : la portion n'a rien à faire dans la clé. */
export const foodKey = (name: string): string => name.replace(/\([^)]*\)/g, ' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b\d+([.,]\d+)?\s*(g|ml|cl|kg|pieces?)?\b/g, ' ').replace(/[^a-z]+/g, ' ').trim().slice(0, 60);
/** Apport d'une portion. Jamais plus de sucres que de glucides, ni plus de saturées que de lipides : la fiche du repas fait foi. */
export function microsOf(it: FoodPart, t: Per100 | undefined): Per100 | null {
  if (!t) return null;
  const o = {} as Per100; for (const id of IDS) o[id] = (t[id] * it.grams) / 100;
  o.su = Math.min(o.su, it.c + 0.5); o.fi = Math.min(o.fi, Math.max(it.c, 0) + 3); o.sa = Math.min(o.sa, it.f + 0.3); return o;
}
export function sumMicros(items: FoodPart[], table: Record<string, Per100>): { total: Per100; known: number } {
  const total = Object.fromEntries(IDS.map(i => [i, 0])) as Per100; let k = 0, all = 0;
  for (const it of items) { all += it.kcal; const m = microsOf(it, table[foodKey(it.name)]); if (!m) continue; k += it.kcal; for (const i of IDS) total[i] += m[i]; }
  return { total, known: all ? k / all : 1 };
}
export function cleanPer100(x: unknown): Per100 | null {
  const o = x as Record<string, unknown> | null; if (!o || typeof o !== 'object') return null;
  const out = {} as Per100; for (const id of IDS) { const v = Number(o[id]); if (o[id] == null || !Number.isFinite(v) || v < 0 || v > CAP[id]) return null; out[id] = r1(v * 10) / 10; } return out;
}
let filling: Promise<number> | null = null;
/** Demande à l'IA les aliments jamais vus (40 au plus par passage), puis les garde pour toujours. */
export async function learnFoods(names: string[]): Promise<number> {
  if (filling) return filling;
  filling = (async () => {
    const table = await kvJson<Record<string, Per100>>(TABLE_K, {}), miss = [...new Map(names.map(n => [foodKey(n), n] as const)).entries()].filter(([k]) => k && !table[k]).slice(0, 40);
    if (!miss.length) return 0;
    const out = await ai(`Table de composition des aliments (référence CIQUAL). Pour chaque aliment, donne les valeurs moyennes pour 100 g TELS QUE CONSOMMÉS :
fi = fibres (g), su = sucres (g), sa = acides gras saturés (g), se = sel (g), ca = calcium (mg), fe = fer (mg), mg = magnésium (mg), k = potassium (mg), vc = vitamine C (mg).
Aliments :
${miss.map(([, n], i) => `${i + 1}. ${n}`).join('\n')}
Réponds UNIQUEMENT par un objet JSON {"1":{"fi":0,"su":0,"sa":0,"se":0,"ca":0,"fe":0,"mg":0,"k":0,"vc":0},"2":{…}} avec tous les numéros.`, { max: 6000 });
    const j = jsonOf(out) as Record<string, unknown> | null; if (!j) return 0;
    const fresh = await kvJson<Record<string, Per100>>(TABLE_K, {}); let n = 0;
    miss.forEach(([k], i) => { const p = cleanPer100(j[String(i + 1)]); if (p) { fresh[k] = p; n++; } });
    if (n) await kvPut(TABLE_K, fresh);
    return n;
  })().catch(e => { console.warn('[food-pro] table :', e instanceof Error ? e.message.slice(0, 140) : e); return 0; }).finally(() => { filling = null; });
  return filling;
}

/** Vraie dépense par jour, déduite de la balance : ce qu'il a mangé + ce que son corps a puisé (7 700 kcal par kg). Il faut 14 jours et 4 pesées. */
export function realBurn(weights: Array<{ date: string; kg: number }>, days: Array<{ date: string; eaten: number; ok: boolean }>): { kcal: number; kgWeek: number; from: string; to: string; logged: number; span: number } | null {
  const w = [...weights].sort((a, b) => a.date.localeCompare(b.date)); if (w.length < 4) return null;
  const x = w.map(p => Date.parse(p.date) / 86_400_000), span = x[x.length - 1]! - x[0]!; if (span < 14) return null;
  const mx = avg(x), my = avg(w.map(p => p.kg)), slope = x.reduce((a, v, i) => a + (v - mx) * (w[i]!.kg - my), 0) / x.reduce((a, v) => a + (v - mx) ** 2, 0);
  const from = w[0]!.date, to = w[w.length - 1]!.date, inside = days.filter(d => d.date >= from && d.date <= to && d.ok);
  if (inside.length < span * 0.5) return null;
  const kcal = avg(inside.map(d => d.eaten)) - slope * 7700; if (kcal < 1200 || kcal > 5000) return null;
  return { kcal: r0(kcal / 10) * 10, kgWeek: r1(slope * 70) / 10, from, to, logged: inside.length, span: r0(span) };
}

export interface FoodPro {
  today: { burn: Array<{ label: string; kcal: number; why: string }>; micros: Array<{ id: MicroId; label: string; unit: string; ref: number; max: boolean; tip: string; value: number }>; known: number; protein: Array<{ slot: string; time: string; p: number }>; energy: { p: number; c: number; f: number } | null; byMeal: Record<string, Per100>; sick: boolean };
  month: { days: Array<{ date: string; state: 'ok' | 'over' | 'missing' | 'none'; eaten: number; burn: number; p: number }>; logged: number; missing: number; none: number; eaten: number; burn: number; deficit: number; protein: number; proteinGoal: number; proteinDays: number } | null;
  metabolism: { kcal: number; watch: number; kgWeek: number; from: string; to: string; logged: number } | null; metabolismWhy: string;
  micros: Array<{ id: MicroId; label: string; unit: string; ref: number; max: boolean; value: number }>;
  top: Array<{ name: string; kcal: number; share: number; n: number }>; topProtein: Array<{ name: string; p: number; per100: number; n: number }>;
  slots: Array<{ label: string; share: number }>; habits: Array<{ label: string; value: string; sub?: string }>; notes: string[];
}
const memo = new Map<string, { at: number; v: Omit<FoodPro, 'today'> }>();
const microRows = (t: Per100, kcal?: number) => MICROS.map(({ id, label, unit, ref, max, tip }) => ({ id, label, unit, ref: id === 'sa' && kcal ? r0((kcal * 0.12) / 9) : ref, max: !!max, tip, value: ['ca', 'k', 'mg', 'vc'].includes(id) ? r0(t[id]) : r1(t[id]) }));
export function todayPart(b: Budget, table: Record<string, Per100>): FoodPro['today'] {
  const items = b.meals.flatMap(m => m.items), { total, known } = sumMicros(items, table), sess = Math.min(b.active, b.session?.kcal ?? 0), e = b.eaten, en = e.p * 4 + e.c * 4 + e.f * 9;
  return {
    burn: [{ label: 'Corps au repos', kcal: b.bmr, why: 'Ce que ton corps brûle sans bouger : cœur, cerveau, chaleur, muscles.' }, { label: 'Vie de tous les jours', kcal: Math.max(0, b.burn - b.bmr - sess), why: 'Marcher, travailler, porter, monter les escaliers.' }, ...(sess > 0 ? [{ label: 'Ta séance', kcal: sess, why: 'Ta séance de sport du jour.' }] : [])],
    micros: microRows(total, b.target), known, energy: en > 0 ? { p: r0((e.p * 400) / en), c: r0((e.c * 400) / en), f: r0((e.f * 900) / en) } : null, sick: !!b.sick,
    protein: [...b.meals].sort((x, y) => x.at - y.at).map(m => ({ slot: m.title, time: m.time, p: m.p })),
    byMeal: Object.fromEntries(b.meals.map(m => [m.id, sumMicros(m.items, table)] as const).filter(([, s]) => s.known > 0.6).map(([id, s]) => [id, s.total])),
  };
}
const SLOT: Record<string, string> = { matin: 'Matin', midi: 'Midi', collation: 'Collations', soir: 'Soir' };
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), hhmm = (m: number) => `${Math.floor(m / 60)} h ${String(r0(m % 60)).padStart(2, '0')}`;

/** 28 jours finis (aujourd'hui exclu). Fonction pure : testée avec des repas inventés. */
export function monthPart(days: FoodDay[], meals: MealLog[], weights: Array<{ date: string; kg: number }>, table: Record<string, Per100>): Omit<FoodPro, 'today'> {
  const past = days.filter(d => !d.today).sort((a, b) => a.date.localeCompare(b.date)), full = past.filter(d => d.meals > 0 && !d.incomplete), okDates = new Set(full.map(d => d.date)), good = meals.filter(m => okDates.has(m.date));
  const state = (d: FoodDay) => !d.meals ? 'none' as const : d.incomplete ? 'missing' as const : (d.mode === 'surplus' ? d.real <= 0 : d.real >= 0) ? 'ok' as const : 'over' as const;
  const kcal = good.reduce((a, m) => a + m.kcal, 0), n = full.length, eaten = avg(full.map(d => d.eaten)), prot = avg(full.map(d => d.p)), goalP = full[n - 1]?.proteinGoal ?? past[past.length - 1]?.proteinGoal ?? 0;
  const foods = new Map<string, { name: string; kcal: number; p: number; g: number; n: number }>();
  for (const it of good.flatMap(m => m.items)) { const k = foodKey(it.name) || it.name, f = foods.get(k) ?? { name: it.name.replace(/\s*\([^)]*\)/g, '').trim() || it.name, kcal: 0, p: 0, g: 0, n: 0 }; f.kcal += it.kcal; f.p += it.p; f.g += it.grams; f.n++; foods.set(k, f); }
  const all = [...foods.values()], rb = realBurn(weights, past.map(d => ({ date: d.date, eaten: d.eaten, ok: okDates.has(d.date) }))), watchDays = past.filter(d => d.measured && (!rb || (d.date >= rb.from && d.date <= rb.to))), watch = r0(avg(watchDays.map(d => d.burn)) / 10) * 10;
  const we = full.filter(d => [0, 6].includes(new Date(`${d.date}T12:00:00Z`).getUTCDay())), wd = full.filter(d => !we.includes(d));
  const byDay = new Map<string, MealLog[]>(); for (const m of good) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m]);
  const spans = [...byDay.values()].filter(l => l.length > 1).map(l => { const t = l.map(m => mins(m.time)); return [Math.min(...t), Math.max(...t)] as const; });
  const strong = good.filter(m => m.p >= 25).length, micro = sumMicros(good.flatMap(m => m.items), table), per = Object.fromEntries(IDS.map(i => [i, n ? micro.total[i] / n : 0])) as Per100, micros = n >= 4 && micro.known > 0.75 ? microRows(per, eaten) : [];
  const evening = good.filter(m => m.slot === 'soir' || m.time >= '18:00').reduce((a, m) => a + m.kcal, 0), slots = Object.keys(SLOT).map(s => ({ label: SLOT[s]!, share: kcal ? r0((good.filter(m => m.slot === s).reduce((a, m) => a + m.kcal, 0) / kcal) * 100) : 0 })).filter(s => s.share > 0);
  const top = all.filter(f => f.kcal > 0).sort((a, b) => b.kcal - a.kcal).slice(0, 6).map(f => ({ name: f.name, kcal: r0(f.kcal), share: kcal ? r0((f.kcal / kcal) * 100) : 0, n: f.n }));
  const none = past.filter(d => !d.meals).length, missing = past.filter(d => d.incomplete).length, notes: string[] = [];
  if (missing + none >= 3) notes.push(`${missing + none} jours sur ${past.length} n’ont pas tous les repas : ils ne comptent dans aucune moyenne. Une photo par repas suffit.`);
  if (rb && watch) { const gap = rb.kcal - watch; notes.push(Math.abs(gap) <= 200 ? `Ta balance et ta montre disent la même chose (${nf(rb.kcal)} et ${nf(watch)} kcal par jour) : tu peux te fier à ton objectif.` : gap < 0 ? `D’après ta balance, tu brûles ${nf(-gap)} kcal de moins par jour que ne le dit ta montre. Soit elle compte trop, soit il manque des choses dans tes repas notés.` : `D’après ta balance, tu brûles ${nf(gap)} kcal de plus par jour que ne le dit ta montre.`); }
  if (n >= 5 && goalP && prot < goalP * 0.8) notes.push(`Protéines : ${r0(prot)} g par jour en moyenne pour ${goalP} g visés. ${full[n - 1]!.mode === 'surplus' ? 'C’est ce qui construit le muscle' : 'En sèche, c’est ce qui protège le plus ton muscle'} : il manque l’équivalent de ${r1((goalP - prot) / 25).toString().replace('.', ',')} doses de whey.`);
  if (we.length >= 2 && wd.length >= 4) { const g = avg(we.map(d => d.eaten)) - avg(wd.map(d => d.eaten)); if (Math.abs(g) >= 150) notes.push(`Le week-end tu manges ${nf(Math.abs(g))} kcal de ${g > 0 ? 'plus' : 'moins'} par jour qu’en semaine.`); }
  if (kcal && evening / kcal >= 0.5) notes.push(`${r0((evening / kcal) * 100)} % de tes calories arrivent après 18 h. Avancer un peu de protéines au matin coupe la faim du soir.`);
  for (const m of micros) { if (m.id === 'fi' && m.value < 20) notes.push(`Fibres : environ ${r0(m.value)} g par jour pour 30 conseillés. Une portion de légumes ou de lentilles de plus par jour change la faim et le ventre.`); if (m.id === 'se' && m.value > 7) notes.push(`Sel : environ ${String(m.value).replace('.', ',')} g par jour pour 5 conseillés. Il retient l’eau et peut cacher ta perte sur la balance.`); }
  return {
    month: n ? { days: past.map(d => ({ date: d.date, state: state(d), eaten: d.eaten, burn: d.burn, p: d.p })), logged: n, missing, none, eaten: r0(eaten), burn: r0(avg(full.map(d => d.burn))), deficit: r0(avg(full.map(d => d.real))), protein: r0(prot), proteinGoal: goalP, proteinDays: full.filter(d => d.p >= d.proteinGoal * 0.9).length } : null,
    metabolism: rb ? { kcal: rb.kcal, watch, kgWeek: rb.kgWeek, from: rb.from, to: rb.to, logged: rb.logged } : null,
    metabolismWhy: rb ? '' : weights.length < 4 ? `Il faut au moins 4 pesées sur 14 jours, il y en a ${weights.length}.` : 'Il faut au moins un jour sur deux avec tous les repas notés entre tes pesées.',
    micros, top, topProtein: all.filter(f => f.p >= 15 && f.g > 0).sort((a, b) => b.p - a.p).slice(0, 5).map(f => ({ name: f.name, p: r0(f.p), per100: r0((f.p / f.g) * 100), n: f.n })), slots,
    habits: spans.length >= 4 ? [{ label: 'Premier repas', value: hhmm(avg(spans.map(s => s[0]))), sub: 'en moyenne' }, { label: 'Dernier repas', value: hhmm(avg(spans.map(s => s[1]))), sub: 'en moyenne' }, { label: 'Repas à 25 g de protéines et plus', value: `${strong} sur ${good.length}`, sub: 'la dose qui construit du muscle' }] : [], notes,
  };
}

export async function foodPro(uid: Uid): Promise<FoodPro> {
  const today = localNow().date, b = await foodBudget(uid), key = `${uid}:${today}`, old = memo.get(key);
  let table = await kvJson<Record<string, Per100>>(TABLE_K, {});
  const missing = b.meals.flatMap(m => m.items.map(i => i.name)).filter(n => foodKey(n) && !table[foodKey(n)]);
  if (missing.length) { await Promise.race([learnFoods(missing), new Promise(r => setTimeout(r, 12_000))]); table = await kvJson<Record<string, Per100>>(TABLE_K, {}); }
  let rest = old && Date.now() - old.at < 15 * 60_000 ? old.v : null;
  if (!rest) {
    const [week, raw] = await Promise.all([withKvSnapshot(() => foodWeek(uid, 29)), kvJson<Record<string, { weight?: number }>>(`${uid}:forme:days`, {})]);
    const meals = (await Promise.all(week.days.filter(d => !d.today && d.meals).map(d => mealsOf(uid, d.date)))).flat(), from = addDays(today, -35);
    const weights = Object.entries(raw).filter(([d, x]) => d >= from && Number(x.weight) > 0).map(([date, x]) => ({ date, kg: Number(x.weight) }));
    rest = monthPart(week.days, meals, weights, table);
    const unseen = meals.flatMap(m => m.items.map(i => i.name)).filter(n => foodKey(n) && !table[foodKey(n)]);
    memo.clear(); memo.set(key, { at: Date.now(), v: rest });
    if (unseen.length) void learnFoods(unseen).then(n => { if (n) memo.delete(key); });   // le reste s'apprend en fond, la prochaine ouverture l'a
  }
  return { today: todayPart(b, table), ...rest };
}
export const clearFoodPro = (): void => memo.clear();
/** Pour Dzaryx (Telegram, voix) : les mêmes chiffres que la page. */
export async function foodProText(uid: Uid = 'kouider'): Promise<string> {
  const d = await foodPro(uid), m = d.month, t = d.today, v = (n: number) => String(n).replace('.', ',');
  return ['ANALYSE DES REPAS (app FORME › Repas › Analyse). Fibres, sucres, sel et minéraux sont des estimations par aliment : dis « environ ».',
    `Aujourd'hui : brûlé ${t.burn.map(x => `${x.label.toLowerCase()} ${x.kcal}`).join(' + ')} kcal. ${t.known > 0.6 && t.protein.length ? t.micros.map(x => `${x.label} ${v(x.value)}/${x.ref} ${x.unit}${x.max ? ' maximum' : ''}`).join(', ') : 'Pas encore assez de repas notés pour les fibres, le sel, etc.'}${t.sick ? ' Il est malade : aucun reproche, il mange pour guérir.' : ''}`,
    m ? `28 derniers jours (${m.logged} jours complets, ${m.missing + m.none} avec des repas manquants) : mangé ${m.eaten}, brûlé ${m.burn}, déficit ${m.deficit} kcal par jour, protéines ${m.protein}/${m.proteinGoal} g, objectif protéines tenu ${m.proteinDays} jour${m.proteinDays > 1 ? 's' : ''}.` : 'Pas encore de jour complet noté.',
    d.metabolism ? `Vraie dépense déduite de sa balance (${d.metabolism.from} → ${d.metabolism.to}) : ${d.metabolism.kcal} kcal par jour, sa montre dit ${d.metabolism.watch}.` : `Vraie dépense : pas calculable. ${d.metabolismWhy}`,
    d.top.length ? `Aliments qui apportent le plus de calories : ${d.top.map(x => `${x.name} ${x.share} %`).join(', ')}.` : '', d.notes.length ? `À savoir : ${d.notes.join(' ')}` : ''].filter(Boolean).join('\n');
}
