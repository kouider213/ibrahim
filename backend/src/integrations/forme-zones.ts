// 17/11 (Kouider) : « quand je clique sur une partie du corps ça me propose un entraînement de cette partie, tous les muscles
// possibles, plusieurs muscles en même temps, et je note ce que je veux pour cette partie (ex. moins graisseuse) ».
// → carte du corps cliquable dans FORME › Séance. Le CODE choisit les exercices (bibliothèque free-exercise-db + ce qu'il a déjà
// fait / scanné / mis en favori), sans IA : instantané, gratuit, toujours dispo. Objectifs par zone gardés dans app_kv.
import { kvGet, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';
import type { SessionType } from './sport-coach.js';

export type ZoneGoal = 'gras' | 'volume' | 'force' | 'dessin' | 'entretien';
export const ZONE_GOALS: Record<ZoneGoal, { label: string; emoji: string; sets: number; reps: string; rest: number }> = {
  gras: { label: 'Moins de gras', emoji: '🔥', sets: 3, reps: '15-20', rest: 45 },
  dessin: { label: 'Plus dessiné', emoji: '✨', sets: 3, reps: '12-15', rest: 60 },
  volume: { label: 'Plus gros', emoji: '💪', sets: 4, reps: '8-12', rest: 90 },
  force: { label: 'Plus fort', emoji: '🏋️', sets: 4, reps: '6-8', rest: 120 },
  entretien: { label: 'Juste entretenir', emoji: '🙂', sets: 3, reps: '10-12', rest: 75 },
};

/** Zones cliquables : muscles free-exercise-db (p = muscles principaux) + filtre de nom éventuel + case de séance pour le journal. */
export const ZONES: Array<{ id: string; label: string; m: string[]; re?: RegExp; not?: RegExp; type: SessionType; group: string }> = [
  { id: 'pecs', label: 'Pectoraux', m: ['chest'], type: 'push', group: 'pecs' },
  { id: 'epaules', label: 'Épaules', m: ['shoulders'], type: 'upper', group: 'epaules' },
  { id: 'biceps', label: 'Biceps', m: ['biceps'], type: 'pull', group: 'bras' },
  { id: 'triceps', label: 'Triceps', m: ['triceps'], type: 'push', group: 'bras' },
  { id: 'avantbras', label: 'Avant-bras', m: ['forearms'], type: 'pull', group: 'bras' },
  { id: 'abdos', label: 'Abdos', m: ['abdominals'], not: /oblique|twist|side|rotation|woodchop|lat[ée]ral/i, type: 'core', group: 'abdos' },
  { id: 'obliques', label: 'Obliques (poignées d\'amour)', m: ['abdominals'], re: /oblique|twist|side|rotation|woodchop|lat[ée]ral|saxon/i, type: 'core', group: 'abdos' },
  { id: 'trapezes', label: 'Trapèzes', m: ['traps'], type: 'pull', group: 'dos' },
  { id: 'dorsaux', label: 'Dos (largeur)', m: ['lats'], type: 'pull', group: 'dos' },
  { id: 'milieu_dos', label: 'Milieu du dos (épaisseur)', m: ['middle back'], type: 'pull', group: 'dos' },
  { id: 'lombaires', label: 'Bas du dos (lombaires)', m: ['lower back'], type: 'pull', group: 'dos' },
  { id: 'fessiers', label: 'Fessiers', m: ['glutes'], type: 'legs', group: 'jambes' },
  { id: 'quadriceps', label: 'Quadriceps (devant des cuisses)', m: ['quadriceps'], type: 'legs', group: 'jambes' },
  { id: 'ischios', label: 'Ischios (arrière des cuisses)', m: ['hamstrings'], type: 'legs', group: 'jambes' },
  { id: 'mollets', label: 'Mollets', m: ['calves'], type: 'legs', group: 'jambes' },
  { id: 'adducteurs', label: 'Adducteurs (intérieur des cuisses)', m: ['adductors'], type: 'legs', group: 'jambes' },
  { id: 'abducteurs', label: 'Abducteurs (extérieur des hanches)', m: ['abductors'], type: 'legs', group: 'jambes' },
  { id: 'cou', label: 'Cou', m: ['neck'], type: 'core', group: 'abdos' },
  { id: 'cardio', label: 'Cardio (brûler des calories)', m: [], type: 'cardio', group: 'cardio' },
];
const Z = (id: string) => ZONES.find(z => z.id === id);

export interface ZoneGoalEntry { goal: ZoneGoal; note?: string; at: number }
const GK = (uid: string) => `${uid}:forme:zonegoals`;
export async function readZoneGoals(uid = 'kouider'): Promise<Record<string, ZoneGoalEntry>> {
  try { return JSON.parse((await kvGet(GK(uid))) ?? '{}') as Record<string, ZoneGoalEntry>; } catch { return {}; }
}
export async function setZoneGoals(uid: string, zones: string[], goal: ZoneGoal | null, note?: string): Promise<Record<string, ZoneGoalEntry>> {
  const cur = await readZoneGoals(uid);
  for (const id of zones.filter(z => Z(z))) {
    if (!goal) delete cur[id];
    else cur[id] = { goal, ...(note?.trim() ? { note: note.trim().slice(0, 200) } : {}), at: Date.now() };
  }
  await kvSet(GK(uid), JSON.stringify(cur));
  return cur;
}
/** Une ligne pour les cerveaux (dossier) et le plan photo. */
export async function zoneGoalsText(uid = 'kouider'): Promise<string> {
  const g = await readZoneGoals(uid);
  const e = Object.entries(g);
  if (!e.length) return '';
  return `Ce qu'il veut par zone du corps : ${e.map(([id, x]) => `${Z(id)?.label ?? id} → ${ZONE_GOALS[x.goal].label}${x.note ? ` (« ${x.note} »)` : ''}`).join(' ; ')}.`;
}

// Petites règles de sécurité : dos à ménager → pas de soulevé de terre / good morning lourds, sauf s'il choisit les lombaires
const RISKY = /deadlift|good_?morning|clean|snatch|jerk|behind.?the.?neck|derrière la nuque/i;
const SAFE_LOW_BACK = /hyperextension|superman|bird|back_?extension|extension (du|des) dos|pont|bridge/i;
const hash = (t: string) => { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

// 15/12 — ses règles : jamais au sol, jamais à deux, debout / assis sur machine / suspendu / sur banc. Les exercices « poids du corps »
// et « autre » de la bibliothèque sont presque tous au sol : seuls ceux-ci passent.
const OFF_FLOOR = /pull-?ups?$|^chin-?up|^dips|^dip_machine|parallel_bar_dip|^hanging_(leg|pike)|knee_hip_raise|^decline_(reverse_|oblique_)?crunch$|flat_bench_(lying_)?leg|assisted_pull|^weighted_pull|hyperextensions_back|^reverse_hyperextension|^bench_dips|^bodyweight_squat$|donkey_calf|^plate_pinch|^wrist_roller|^t-bar|^trap_bar/i;
const NOT_FOR_HIM = /floor|power_partials|lying_pronation|lying_supination|kneeling|lying_cable_curl|bosu|rollout|push-?up|with_(bands|chains)|_bands?$|chain_|guillotine|neck_press|rocky|gironda|kipping|one_arm_chin|side_to_side|scapular|speed_|reverse_band|pin_press|car_drivers|landmine|jammer|anti-gravity|iron_cross|judo_flip|around_the_world|with_feet|isometric|stretch|cuban|bradford|gorilla|renegade|^front_raise_and_pullover/i;
export const fitsHisRules = (x: { id: string; eq: string; cat: string; level: string }): boolean =>
  ['strength', 'powerlifting'].includes(x.cat) && x.level !== 'expert' && !NOT_FOR_HIM.test(x.id)
  && (['machine', 'cable', 'dumbbell', 'barbell', 'e-z curl bar'].includes(x.eq) || OFF_FLOOR.test(x.id));
// Un même mouvement une seule fois (développé couché barre prise large + prise moyenne + Smith = 3× la même chose)
const moveOf = (id: string): string => {
  const t = id.toLowerCase();
  const pos = /incline/.test(t) ? 'incline ' : /decline/.test(t) ? 'decline ' : '';
  const m: Array<[RegExp, string]> = [[/pullover|straight-arm_pulldown/, 'pullover'], [/fly|crossover|butterfly/, 'ecarte'], [/bench_press|chest_press|smith_press|(incline|decline)_dumbbell_press|db_bench|palms_facing/, 'developpe'], [/dip/, 'dips'],
    [/pulldown|pull-?up|chin-?up|high_row/, 'tirage vertical'], [/one-arm.*row|one_arm.*row/, 'rowing un bras'], [/row|bench_pull/, 'rowing'], [/hammer/, 'curl marteau'], [/wrist|finger/, 'poignet'], [/reverse.*curl/, 'curl inverse'], [/preacher|spider/, 'curl pupitre'], [/incline.*curl/, 'curl incline'], [/curl/, 'curl'],
    [/overhead.*tricep|tricep.*overhead|standing.*triceps_extension|seated_triceps/, 'triceps tete'], [/pushdown|triceps_extension|tricep/, 'triceps bas'], [/skull|lying.*tricep/, 'barre au front'], [/kickback/, 'kickback'],
    [/rear_delt|reverse_(machine_)?fly|face_pull|rear_lateral/, 'arriere epaule'], [/lateral|side_laterals/, 'elevation laterale'], [/front.*raise/, 'elevation frontale'], [/shoulder_press|military|arnold|dumbbell_press|overhead/, 'developpe epaules'], [/upright/, 'menton'], [/shrug/, 'shrug'],
    [/leg_press/, 'presse'], [/squat/, 'squat'], [/lunge/, 'fente'], [/leg_extension/, 'leg extension'], [/leg_curl/, 'leg curl'], [/calf/, 'mollets'], [/leg_raise|knee_hip|leg_pull|leg_tuck|pike/, 'releve jambes'], [/crunch|sit-?up/, 'crunch'], [/side_bend/, 'inclinaison'], [/twist|wood_chop|rotation|pallof/, 'rotation']];
  return pos + (m.find(([re]) => re.test(t))?.[1] ?? t);
};
const zoneOfLib = (x: { name: string; fr: string; p: string[] }) => ZONES.find(z => x.p.some(m => z.m.includes(m)) && (!z.re || z.re.test(`${x.name} ${x.fr}`)) && (!z.not || !z.not.test(`${x.name} ${x.fr}`)))?.id ?? null;
const short = (id: string) => (Z(id)?.label ?? id).replace(/ \(.*\)$/, '');
// ordre du titre et de la séance : gros muscles d'abord (son choix de doigt ne décide plus de l'ordre)
const ORDER = ['dorsaux', 'milieu_dos', 'pecs', 'quadriceps', 'fessiers', 'ischios', 'epaules', 'trapezes', 'lombaires', 'biceps', 'triceps', 'avantbras', 'adducteurs', 'abducteurs', 'mollets', 'abdos', 'obliques', 'cou', 'cardio'];
const byOrder = (a: string, b: string) => ORDER.indexOf(a) - ORDER.indexOf(b);

const WORDS: Array<[RegExp, string[]]> = [[/avant.?bras/, ['avantbras']], [/biceps/, ['biceps']], [/triceps/, ['triceps']], [/\bbras\b/, ['biceps', 'triceps']], [/pec|poitrine/, ['pecs']], [/epaule/, ['epaules']], [/trapeze/, ['trapezes']], [/lombaire|bas du dos/, ['lombaires']], [/milieu du dos|epaisseur/, ['milieu_dos']],
  [/dorsa|largeur/, ['dorsaux']], [/\bdos\b/, ['dorsaux', 'milieu_dos']], [/oblique|poignees? d.?amour/, ['obliques']], [/abdo|ventre/, ['abdos']], [/fessier/, ['fessiers']], [/quadri/, ['quadriceps']], [/ischio/, ['ischios']], [/mollet/, ['mollets']], [/jambe|cuisse/, ['quadriceps', 'ischios']], [/cardio/, ['cardio']]];
/** « biceps, triceps et dos » → zones de la carte du corps. */
export function zonesFromWords(text: string): string[] {
  let t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const out: string[] = [];
  for (const [re, ids] of WORDS) if (re.test(t)) { out.push(...ids); t = t.replace(new RegExp(re.source, 'g'), ' '); }
  return [...new Set(out)].sort(byOrder);
}

// ── État réel de chaque muscle (pas du groupe : avant, « bras » mélangeait biceps et triceps) ─────────────────
const REC_H = (id: string) => ['abdos', 'obliques', 'mollets', 'avantbras'].includes(id) ? 24 : ['biceps', 'triceps', 'epaules', 'trapezes', 'cou'].includes(id) ? 48 : 72;
export interface ZoneStatus { pct: number; days: number | null; last: string | null; sets7: number; readyAt: string | null }
type Done = { date: string; at: number; id: string; n: number };
/** Séries faites par exercice de la bibliothèque (noms des séances → identifiant, sinon « déjà fait » n'était presque jamais vrai). */
async function doneByLib(): Promise<{ done: Done[]; hisName: Map<string, string> }> {
  const sc = await import('./sport-coach.js'); const ex = await import('./exercise-lib.js');
  await ex.loadPhotoIndex();
  const log = await sc.readSportLog(), kx = await sc.exKeyer();
  const done: Done[] = [], hisName = new Map<string, string>();
  for (const l of log) {
    const by = new Map<string, number>();
    for (const z of l.sets) { const nm = kx.name(z.ex), id = ex.knownExerciseId(nm) ?? z.ex.replace(/~.*$/, ''); by.set(id, (by.get(id) ?? 0) + 1); hisName.set(id, nm); }
    for (const [id, n] of by) done.push({ date: l.date, at: Date.parse(l.at), id, n });
  }
  return { done, hisName };
}
export async function zoneStatus(uid = 'kouider'): Promise<Record<string, ZoneStatus>> {
  if (uid !== 'kouider') return {};
  const { exerciseLibrary } = await import('./exercise-lib.js');
  const lib = new Map((await exerciseLibrary()).map(x => [x.id, x]));
  const { done } = await doneByLib();
  const now = Date.now(), today = localNow().date, from = new Date(Date.parse(`${today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const out: Record<string, ZoneStatus> = Object.fromEntries(ZONES.filter(z => z.m.length).map(z => [z.id, { pct: 100, days: null, last: null, sets7: 0, readyAt: null }]));
  const hit: Record<string, number> = {};
  for (const d of done) {
    const x = lib.get(d.id); const z = x && zoneOfLib(x); if (!z || !out[z]) continue;
    if (d.date >= from) out[z]!.sets7 += d.n;
    if (d.at > (hit[z] ?? 0)) { hit[z] = d.at; out[z]!.last = d.date; }
  }
  for (const [z, at] of Object.entries(hit)) {
    const s = out[z]!; s.pct = Math.max(0, Math.min(100, Math.round((now - at) / 3600_000 / REC_H(z) * 100)));
    s.days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${s.last}T12:00:00Z`)) / 86_400_000);
    if (s.pct < 100) s.readyAt = new Date(at + REC_H(z) * 3600_000).toISOString();
  }
  return out;
}
const UPPER = ['dorsaux', 'milieu_dos', 'pecs', 'epaules', 'biceps', 'triceps', 'avantbras', 'abdos'];
export async function zoneStatusText(uid = 'kouider'): Promise<string> {
  const st = await zoneStatus(uid);
  const ago = (z: string) => { const d = st[z]!.days; return d === null ? 'jamais noté' : d === 0 ? "aujourd'hui" : d === 1 ? 'hier' : `il y a ${d} jours`; };
  const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long' });
  const ready = UPPER.filter(z => st[z]!.pct >= 100), tired = UPPER.filter(z => st[z]!.pct < 100), late = UPPER.filter(z => st[z]!.sets7 < 6 && z !== 'abdos');
  return [`✅ Prêts : ${ready.map(z => `${short(z)} (${ago(z)})`).join(', ') || 'aucun'}`,
    tired.length ? `⏳ Pas encore récupérés : ${tired.map(z => `${short(z)} (prêt ${day(st[z]!.readyAt!)})`).join(', ')}` : '',
    late.length ? `📉 Moins de 6 séries en 7 jours : ${late.map(z => `${short(z)} (${st[z]!.sets7})`).join(', ')}` : ''].filter(Boolean).join('\n');
}

export type Gear = 'tout' | 'machines' | 'libre' | 'poulies';
const GEAR: Record<Gear, string[]> = { tout: [], machines: ['machine', 'cable'], libre: ['dumbbell', 'barbell', 'e-z curl bar'], poulies: ['cable'] };
type Deco = Awaited<ReturnType<typeof import('./sport-coach.js')['previewExercises']>>[number];
export interface ZoneExercise { id: string; name: string; zone: string; img: string[]; sets: number; reps: string; rest: number; tip: string; known: boolean; muscle: string; suggestion?: Deco['suggestion'] }
export interface ZoneSession { label: string; emoji: string; type: SessionType; zones: string[]; minutes: number; estMin: number; exercises: ZoneExercise[]; finisher: string | null; notes: string[] }
const UNILATERAL = /un_arm|one-arm|one_arm|single-arm|alternate|concentration/i;

/** Séance pour les zones choisies, en ~`minutes`. `seed` change à chaque « Autres exercices » ; `style` remplace l'objectif noté pour cette fois. */
export async function zoneWorkout(uid: string, zoneIds: string[], minutes = 60, o: { gear?: Gear; style?: ZoneGoal; seed?: number } = {}): Promise<ZoneSession> {
  const zones = [...new Set(zoneIds)].sort(byOrder).map(Z).filter(Boolean) as typeof ZONES;
  if (!zones.length) throw new Error('Touche au moins un muscle sur le corps');
  const goals = await readZoneGoals(uid);
  const { exerciseLibrary } = await import('./exercise-lib.js');
  const sc = await import('./sport-coach.js');
  const lib = await exerciseLibrary();
  // Ce qu'il connaît déjà : exercices notés, machines scannées, favoris → passent en premier (il sait les faire, il a les charges)
  const { done: rows, hisName } = uid === 'kouider' ? await doneByLib() : { done: [] as Done[], hisName: new Map<string, string>() };
  const done = new Map<string, number>(); for (const r of rows) done.set(r.id, (done.get(r.id) ?? 0) + r.n);
  let scans: string[] = [], favs: string[] = [];
  try { scans = (JSON.parse((await kvGet(`${uid}:forme:machines`)) ?? '[]') as Array<{ exercises: Array<{ id: string | null }> }>).flatMap(m => m.exercises.map(e => e.id ?? '')).filter(Boolean); } catch { /* */ }
  try { const f = JSON.parse((await kvGet(`${uid}:forme:exfav`)) ?? '[]') as unknown; favs = Array.isArray(f) ? f.map(x => typeof x === 'string' ? x : String((x as { id?: string }).id ?? '')) : Object.keys(f as object); } catch { /* */ }
  const seed = `${localNow().date}${o.seed ?? 0}`;
  const lift = zones.filter(z => z.id !== 'cardio'), cardio = zones.length !== lift.length;
  const budget = Math.max(20, minutes - (cardio ? 15 : 0)) - 8;
  const params = (z: typeof ZONES[number]) => ZONE_GOALS[o.style ?? goals[z.id]?.goal ?? 'entretien'];
  const cost = (z: typeof ZONES[number]) => params(z).sets * (0.9 + params(z).rest / 60);
  const notes: string[] = [];
  const used = new Set<string>(), moves = new Set<string>();
  const queue = new Map(lift.map(z => {
    const ok = (gear: string[]) => lib.filter(x => fitsHisRules(x) && zoneOfLib(x) === z.id && x.img.length > 0 && (!gear.length || gear.includes(x.eq))
      && (z.id === 'lombaires' ? SAFE_LOW_BACK.test(`${x.id} ${x.fr}`) : !RISKY.test(`${x.id} ${x.fr}`)));
    let c = ok(GEAR[o.gear ?? 'tout']);
    if (!c.length && o.gear && o.gear !== 'tout') { c = ok([]); if (c.length) notes.push(`${short(z.id)} : rien avec ce matériel, j'ai pris un autre appareil.`); }
    const score = (x: typeof lib[number]) => (done.get(x.id) ? 5 + Math.min(4, done.get(x.id)! / 4) : 0) + (scans.includes(x.id) ? 3 : 0) + (favs.includes(x.id) ? 4 : 0)
      + (['machine', 'cable', 'dumbbell'].includes(x.eq) ? 2 : 1.5) + (x.level === 'beginner' ? 0.5 : 0) + (hash(seed + x.id) % 100) / (o.seed ? 14 : 60);
    return [z.id, c.sort((a, b) => score(b) - score(a))] as const;
  }));
  // Chaque muscle à son tour, tant qu'il reste du TEMPS RÉEL (séries × effort + repos), jamais deux fois le même mouvement
  const SMALL = ['abdos', 'obliques', 'cou', 'avantbras', 'mollets', 'adducteurs', 'abducteurs', 'trapezes', 'lombaires'];
  const per = new Map<string, number>(); const picked: Array<{ x: typeof lib[number]; z: typeof ZONES[number] }> = [];
  let spent = 0;
  for (let round = 0; round < 5; round++) for (const z of lift) {
    const n = per.get(z.id) ?? 0, cap = SMALL.includes(z.id) ? (lift.length === 1 ? 4 : 2) : lift.length === 1 ? 6 : 4;
    if (n !== round || n >= cap || picked.length >= 12 || (round > 0 && spent + cost(z) > budget + 2)) continue;
    const x = queue.get(z.id)!.find(c => !used.has(c.id) && !moves.has(moveOf(c.id))) ?? (round === 0 ? queue.get(z.id)!.find(c => !used.has(c.id)) : undefined);
    if (!x) { if (!round) notes.push(`${short(z.id)} : pas d'exercice sûr pour toi (rien au sol, rien à deux), je l'ai laissé de côté.`); continue; }
    used.add(x.id); moves.add(moveOf(x.id)); per.set(z.id, n + 1); picked.push({ x, z }); spent += cost(z);
  }
  if (lift.length && spent > budget + 8) notes.push(`${lift.length} muscles en ${minutes} min, c'est serré : compte plutôt ${Math.round(spent + 8)} min, ou enlève un muscle.`);
  // Les gros mouvements d'abord, l'isolation ensuite, avant-bras et abdos à la fin
  const rank = (p: typeof picked[number]) => (['abdos', 'obliques', 'cou'].includes(p.z.id) ? 40 : ['avantbras', 'mollets'].includes(p.z.id) ? 30 : 0) + (p.x.s.length ? 0 : 10) + ORDER.indexOf(p.z.id) / 10;
  picked.sort((a, b) => rank(a) - rank(b));
  const base = picked.map(({ x, z }) => {
    const p = params(z), g = goals[z.id];
    const tip = g?.note && !o.style ? `Ton objectif : ${p.label.toLowerCase()} (« ${g.note} »)` : `${p.emoji} ${p.label}`;
    return { id: x.id, name: ((n?: string) => n && n.length <= 45 && /^[A-ZÀ-Ý0-9]/.test(n) ? n : x.fr)(hisName.get(x.id)), zone: z.id, img: x.img, sets: p.sets, reps: p.reps, rest: p.rest, muscle: z.group, known: !!done.get(x.id),
      tip: (z.id === 'biceps' && UNILATERAL.test(x.id) ? `Bras droit d'abord, puis le gauche : même poids, mêmes reps. ${tip}` : tip).slice(0, 200) };
  });
  const deco = uid === 'kouider' && base.length ? await sc.previewExercises(base).catch(() => []) : [];
  // cardio choisi = un vrai bloc dans la séance (avant : séance « Cardio » vide, impossible à lancer)
  const cardioMin = lift.length ? 15 : Math.max(20, minutes - 5);
  const exercises: ZoneExercise[] = base.map((e, i) => deco[i] ? { ...e, suggestion: deco[i]!.suggestion } : e);
  if (cardio) exercises.push({ id: 'Walking_Treadmill', name: 'Marche inclinée sur tapis', zone: 'cardio', img: lib.find(x => x.id === 'Walking_Treadmill')?.img ?? [], sets: 1, reps: `${cardioMin} min`, rest: 0, muscle: 'cardio', known: true, tip: 'Pente 10-12 %, 5,5 km/h, sans tenir les barres. Elliptique possible.' });
  const wantsFatLoss = !o.style && lift.some(z => goals[z.id]?.goal === 'gras') || o.style === 'gras';
  const finisher = wantsFatLoss && !cardio ? ('Pour finir, 8 min : 40 s d\'effort / 20 s de repos (vélo ou rameur)') : null;
  if (lift.some(z => (o.style ?? goals[z.id]?.goal) === 'gras')) notes.push('On ne peut pas faire fondre le gras d\'une seule zone : il part partout grâce au déficit (repas, pas, cardio). La séance muscle ce qu\'il y a dessous.');
  const type = base.length ? await sc.slotForExercises(base) : 'cardio';
  return { label: labelOf(zones.map(z => z.id)), emoji: '🎯', type, zones: zones.map(z => z.id), minutes, estMin: sc.estMinutes(exercises) + (finisher ? 8 : 0), exercises, finisher, notes };
}
/** Nom lisible et complet : « Dos, Pectoraux, Biceps & Triceps » (avant : « Dos + Triceps + 3 autres »). 40 caractères maxi. */
export function labelOf(ids: string[]): string {
  const has = (x: string) => ids.includes(x);
  const n: string[] = [];
  if (has('dorsaux') || has('milieu_dos')) n.push('Dos');
  for (const id of [...ids].sort(byOrder)) {
    if (['dorsaux', 'milieu_dos'].includes(id)) continue;
    if (id === 'biceps' && has('triceps')) { n.push('Bras'); continue; }
    if (id === 'triceps' && has('biceps')) continue;
    n.push(id === 'pecs' ? 'Pecs' : short(id));
  }
  const t = n.length > 1 ? `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}` : n[0] ?? 'Séance';
  return t.length <= 40 ? t : n.length > 5 ? 'Corps complet' : `${t.slice(0, 39)}…`;
}

// ── Où placer cette séance ? ─────────────────────────────────────────────────────────────────────────────
export interface SlotChoice { date: string; label: string; start: string; minutes: number; today: boolean; swapped: { label: string; mode: string } | null; exercises: string[]; clash: string[]; ok: boolean; best: boolean }
/** Ses séances à venir, avec pour chacune : muscles déjà travaillés la veille / le lendemain, et la meilleure. */
export async function slotChoices(zoneIds: string[]): Promise<{ slots: SlotChoice[]; doneToday: boolean; weekDone: number }> {
  const sc = await import('./sport-coach.js'); const ex = await import('./exercise-lib.js');
  const [up, lib, { done }] = [await sc.upcomingSlots(), new Map((await ex.exerciseLibrary()).map(x => [x.id, x])), await doneByLib()];
  const today = localNow().date, shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const want = zoneIds.filter(z => !['abdos', 'obliques', 'cardio'].includes(z));
  const on = new Map<string, Map<string, number>>();
  const add = (d: string, id: string | null, n: number) => { const x = id ? lib.get(id) : null, z = x && zoneOfLib(x); if (!z) return; const m = on.get(d) ?? new Map<string, number>(); m.set(z, (m.get(z) ?? 0) + n); on.set(d, m); };
  for (const r of done) if (r.date >= shift(today, -2)) add(r.date, r.id, r.n);
  for (const s of up) for (const n of s.exercises) add(s.date, ex.knownExerciseId(n), 3);
  const slots = up.map(s => {
    // un muscle compte comme « déjà travaillé » à partir de 5 séries la veille ou le lendemain
    const near = (d: string, t: string) => want.filter(z => (on.get(d)?.get(z) ?? 0) >= 5).map(z => `${short(z)} ${t}`);
    const clash = [...near(shift(s.date, -1), 'la veille'), ...near(shift(s.date, 1), 'le lendemain')];
    return { date: s.date, label: s.label, start: s.start, minutes: s.minutes, today: s.today, swapped: s.swapped, exercises: s.exercises, clash, ok: !clash.length, best: false };
  });
  const best = [...slots].sort((a, b) => a.clash.length - b.clash.length || a.date.localeCompare(b.date))[0];
  if (best && slots.length > 1) best.best = true;
  const mon = shift(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  return { slots, doneToday: done.some(r => r.date === today), weekDone: new Set(done.filter(r => r.date >= mon).map(r => r.date)).size };
}
/** Zones travaillées par une liste d'exercices (routine, séance de l'historique à refaire). */
export async function zonesOfNames(names: string[]): Promise<string[]> {
  const ex = await import('./exercise-lib.js'); await ex.loadPhotoIndex();
  const lib = new Map((await ex.exerciseLibrary()).map(x => [x.id, x]));
  return [...new Set(names.map(n => { const x = lib.get(ex.knownExerciseId(n) ?? ''); return x ? zoneOfLib(x) : null; }).filter((z): z is string => !!z))];
}
