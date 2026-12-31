import { createHash, randomBytes } from 'node:crypto';
import { kvGet, kvSet, kvDel } from './app-store.js';
import { supabase } from './supabase.js';
import { createAnthropic, QUALITY, runClaudeEmergency } from './anthropic-compat.js';
import { localNow } from './morning-routine.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { sendWebPush } from '../notifications/web-push-service.js';
import type { PushSubscription } from 'web-push';

// FORME (Kouider 25/10) = depuis le 31/10 son app SPORT uniquement : séances, bibliothèque d'exercices, scanner de machines,
// photos du corps, poids, et — si le profil l'active — rappel d'un traitement GLP-1 (jamais de conseil de dose).
// Menus de la semaine et liste de courses : retirés le 31/10, REMIS le 31/12 à sa demande (forme-menu.ts, Kouider seulement).
// DEUX PROFILS : Kouider et sa femme (arabe littéraire ou français), chacun son suivi.
// Dzaryx suit Kouider (formeText → dossier) et ne lit le suivi de sa femme que si ELLE l'a autorisé.
// Sa femme se connecte avec un lien d'invitation : jeton valable UNIQUEMENT pour /api/forme, aucun accès au business.
// VIE PRIVÉE : dépôt PUBLIC → prénoms, poids, traitements, photos uniquement dans app_kv + bucket privé, jamais ici.

export type Uid = 'kouider' | 'femme' | 'ami';
export const UIDS: Uid[] = ['kouider', 'femme', 'ami'];
// 01/11 : 3e profil « ami » = un ami de Kouider (lien d'invitation comme sa femme). SON suivi à lui, rien de commun
// avec celui de Kouider, jamais lu par Dzaryx, pas de jeux du couple, pas de Telegram.
export const INVITED: Exclude<Uid, 'kouider'>[] = ['femme', 'ami'];
export type Lang = 'fr' | 'ar';
export interface Bulk {
  rate: 'lent' | 'moyen' | 'rapide';          // +0,2 / +0,3 / +0,45 kg par semaine
  level: 'debutant' | 'inter' | 'confirme';   // ancienneté en muscu
  appetite: 'petit' | 'normal' | 'gros';
  body: 'maigre' | 'normal' | 'gras';         // « je ne grossis pas » … « je prends vite du gras »
  job: 'assis' | 'debout' | 'physique';       // activité au travail
  sports: string;                             // foot, course… à côté de la salle
  at: number;
}

const PK = (u: Uid) => `${u}:forme:profile`;
const DK = (u: Uid) => `${u}:forme:days`;
const PHK = (u: Uid) => `${u}:forme:photos`;
const PROG_K = (u: Uid) => `${u}:forme:program`;
const CUSTOM_K = (u: Uid) => `${u}:forme:custom`;
const SUB_K = (u: Uid) => `mobile:web_push_sub:${u}:forme`;
const WEEKS_K = (u: Uid) => `${u}:forme:weeks`;   // dates de début des plans (7 jours chacun)
const SENT_K = (u: Uid, what: string, date: string) => `${u}:forme:sent:${what}:${date}`;
const INVITE_K = (hash: string) => `forme:invite:${hash}`;
const INVITE_OF = (u: Uid) => `forme:invite-of:${u}`;
export const BUCKET = 'forme-private';

export const STORES = ['Colruyt', 'Delhaize', 'Aldi', 'Lidl', 'Carrefour', 'Albert Heijn', 'Intermarché', 'Boucherie halal'] as const;
export const WEGOVY_DOSES = ['0,25 mg', '0,5 mg', '1 mg', '1,7 mg', '2,4 mg', '7,2 mg'];

export interface FormeProfile {
  onboarded: boolean; name: string; lang: Lang; shareWithDzaryx: boolean;
  goal: 'perte' | 'muscle' | 'recompo';
  sex: 'h' | 'f'; age: number; heightCm: number; weightKg: number; targetKg: number;
  sessionsPerWeek: number; gym: string; stores: string[]; mealsPerDay: number;
  budgetWeek: number; likes: string[]; dislikes: string[]; vegetarian: boolean;
  wegovy: { on: boolean; dose: string; day: number; hour: string; start?: string; doses?: Array<{ date: string; dose: string }> };
  photoEveryDays: number; weighDaily: boolean;
  notif: { meals: boolean; water: boolean; injection: boolean; photo: boolean; weigh: boolean; telegram?: boolean };
  waterGoal: number;
  fasting: 'off' | 'ramadan' | 'sunna';                // jeûne : Ramadan (s'hour + iftar) ou lundi/jeudi
  reminders: Array<{ id: string; label: string; time: string; days: number[] }>;   // rappels perso (vitamine D, médicament…)
  stepsGoal: number;
  restDays: number[];                                  // jours sans sport (sa femme : jeudi + dimanche)
  favorites: string[];                                 // recettes adorées (❤️) : reprises de temps en temps
  // 01/11 : questionnaire PRISE DE MASSE (objectif « muscle ») → surplus calorique au lieu du déficit
  bulk?: Bulk;
}

const DEFAULTS: Record<Uid, FormeProfile> = {
  kouider: {
    onboarded: false, name: 'Kouider', lang: 'fr', shareWithDzaryx: true, goal: 'recompo', sex: 'h', age: 30, heightCm: 178, weightKg: 90, targetKg: 80,
    sessionsPerWeek: 4, gym: 'Basic-Fit', stores: ['Colruyt', 'Boucherie halal'], mealsPerDay: 3, budgetWeek: 60,
    likes: [], dislikes: [], vegetarian: false, wegovy: { on: false, dose: '', day: 0, hour: '20:00' },
    photoEveryDays: 7, weighDaily: false, notif: { meals: true, water: true, injection: true, photo: true, weigh: true, telegram: true }, waterGoal: 8,
    fasting: 'off', reminders: [], stepsGoal: 8000, restDays: [1, 4], favorites: [],
  },
  femme: {
    onboarded: false, name: '', lang: 'ar', shareWithDzaryx: false, goal: 'perte', sex: 'f', age: 28, heightCm: 165, weightKg: 75, targetKg: 65,
    sessionsPerWeek: 3, gym: 'À la maison', stores: ['Colruyt', 'Boucherie halal'], mealsPerDay: 3, budgetWeek: 50,
    likes: [], dislikes: [], vegetarian: false, wegovy: { on: false, dose: '', day: 0, hour: '20:00' },
    photoEveryDays: 7, weighDaily: false, notif: { meals: true, water: true, injection: true, photo: true, weigh: true }, waterGoal: 8,
    fasting: 'off', reminders: [], stepsGoal: 7000, restDays: [0, 4], favorites: [],
  },
  ami: {
    onboarded: false, name: '', lang: 'fr', shareWithDzaryx: false, goal: 'recompo', sex: 'h', age: 30, heightCm: 178, weightKg: 80, targetKg: 75,
    sessionsPerWeek: 3, gym: 'Salle de sport', stores: ['Colruyt'], mealsPerDay: 3, budgetWeek: 50,
    likes: [], dislikes: [], vegetarian: false, wegovy: { on: false, dose: '', day: 0, hour: '20:00' },
    photoEveryDays: 7, weighDaily: false, notif: { meals: false, water: false, injection: false, photo: true, weigh: true }, waterGoal: 8,
    fasting: 'off', reminders: [], stepsGoal: 8000, restDays: [0], favorites: [],
  },
};

export interface FoodItem { name: string; kcal: number; p: number; c: number; f: number; at?: number; src?: string }
export interface WorkoutLog { session: number; label: string; sets: Array<{ ex: string; kg?: number; reps?: number }>; durationMin?: number; rpe?: number; at: number }
export interface FormeDay {
  meals: Record<string, boolean>;       // `${recipeId}:${slot}` → mangé
  extra: FoodItem[];
  water: number; weight?: number;
  weightAt?: string;                     // 21/11 : heure de la pesée (HH:MM) ; weightPm = pesée de l'après-midi/soir gardée à part
  weightPm?: number;
  compo?: { fat: number; muscle?: number; water?: number; at?: string };   // 23/11 : balance à impédance de la salle (capture d'écran)
  measures?: Partial<Record<'taille' | 'hanches' | 'poitrine' | 'bras' | 'cuisse' | 'cou', number>>;
  injection?: { at: number; site: string; dose?: string };
  sides?: Array<{ what: string; level: number; at: number }>;
  workout?: WorkoutLog;
  sleep?: number; steps?: number;
  activeKcal?: number;                  // calories actives de la montre (Raccourci Santé)
  watch?: Array<{ name: string; min?: number }>;   // 07/11 : TOUTES les séances vues par la montre (tapis, marche, musculation traditionnelle…)
}

export interface Recipe {
  id: string; title: string; photo: string; minutes: number; kcal: number; p: number; c: number; f: number;
  tags: string[]; ingredients: Array<{ name: string; qty: string }>; steps: string[]; tip: string; mealDbId?: string;
}
export interface ShopItem { name: string; qty: string; aisle: string; store: string; price: number; halal?: boolean; img?: string | null; brand?: string | null; checked?: boolean; label?: string }
export interface WeekPlan {
  monday: string; at: number; note: string; budget: number; total: number; wishes?: string;
  recipes: Recipe[];
  days: Array<{ date: string; meals: Array<{ slot: string; recipe: string; portion: string }> }>;
  shopping: ShopItem[];
}

// ── Lecture / écriture ───────────────────────────────────────────────────────
export const readJson = async <T,>(key: string, fallback: T): Promise<T> => {
  try { const raw = await kvGet(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
};
export const textOf = (res: { content: Array<{ type: string }> }) => res.content.filter(b => b.type === 'text').map(b => (b as unknown as { text: string }).text).join('');
/** JSON d'un modèle, réparé si besoin (virgules finales, guillemets “ ” ‘ ’, clés sans guillemets). null = illisible. */
export function jsonLoose<T>(raw: string): T | null {
  const t = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  if (!t) return null;
  try { return JSON.parse(t) as T; } catch { /* réparation */ }
  const fixed = t.replace(/[\u201C\u201D]/g, '"').replace(/,\s*([}\]])/g, '$1')
    .replace(/([{,]\s*)'([^'\n]*?)'\s*:/g, '$1"$2":').replace(/([{,]\s*)([A-Za-z_][\w]*)\s*:/g, '$1"$2":');
  try { return JSON.parse(fixed) as T; } catch { return null; }
}
export const jsonOf = <T,>(raw: string): T => JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as T;
export const LANG_RULE = (l: Lang) => l === 'ar'
  ? '\nLANGUE : écris TOUS les textes destinés à l\'utilisatrice (titres, étapes, conseils, notes, résumés) en ARABE LITTÉRAIRE (فصحى) clair et simple. Pour les produits à acheter, écris « nom arabe (nom français du rayon belge) ».'
  : '';

export async function getFormeProfile(uid: Uid = 'kouider'): Promise<FormeProfile> {
  const p = await readJson<Partial<FormeProfile>>(PK(uid), {});
  const d = DEFAULTS[uid];
  // Son AMI ne doit JAMAIS voir de traitement (Kouider 01/11 : « il ne doit jamais savoir que je prends Wegovy ») → toujours coupé
  if (uid === 'ami') return { ...d, ...p, wegovy: { ...d.wegovy, on: false, dose: '', doses: [] }, notif: { ...d.notif, ...(p.notif ?? {}), injection: false } };
  return { ...d, ...p, wegovy: { ...d.wegovy, ...(p.wegovy ?? {}) }, notif: { ...d.notif, ...(p.notif ?? {}) } };
}

export async function setFormeProfile(patch: Partial<FormeProfile>, uid: Uid = 'kouider'): Promise<FormeProfile> {
  const cur = await getFormeProfile(uid);
  const num = (v: unknown, min: number, max: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
  const w = uid === 'ami' ? undefined : patch.wegovy;
  const dose = w?.dose != null ? String(w.dose).slice(0, 30) : cur.wegovy.dose;
  const next: FormeProfile = {
    ...cur,
    ...(patch.onboarded != null ? { onboarded: !!patch.onboarded } : {}),
    ...(typeof patch.name === 'string' && patch.name.trim() ? { name: patch.name.trim().slice(0, 30) } : {}),
    ...(patch.lang === 'fr' || patch.lang === 'ar' ? { lang: patch.lang } : {}),
    ...(patch.shareWithDzaryx != null && uid !== 'kouider' ? { shareWithDzaryx: !!patch.shareWithDzaryx } : {}),
    ...(patch.goal && ['perte', 'muscle', 'recompo'].includes(patch.goal) ? { goal: patch.goal } : {}),
    ...(patch.sex === 'h' || patch.sex === 'f' ? { sex: patch.sex } : {}),
    ...(patch.age != null ? { age: num(patch.age, 14, 90, cur.age) } : {}),
    ...(patch.heightCm != null ? { heightCm: num(patch.heightCm, 130, 220, cur.heightCm) } : {}),
    ...(patch.weightKg != null ? { weightKg: num(patch.weightKg, 35, 250, cur.weightKg) } : {}),
    ...(patch.targetKg != null ? { targetKg: num(patch.targetKg, 35, 250, cur.targetKg) } : {}),
    ...(patch.sessionsPerWeek != null ? { sessionsPerWeek: num(patch.sessionsPerWeek, 0, 7, cur.sessionsPerWeek) } : {}),
    ...(typeof patch.gym === 'string' ? { gym: patch.gym.slice(0, 40) } : {}),
    ...(Array.isArray(patch.stores) ? { stores: patch.stores.map(String).filter(s => (STORES as readonly string[]).includes(s)).slice(0, 6) } : {}),
    ...(patch.mealsPerDay != null ? { mealsPerDay: num(patch.mealsPerDay, 2, 5, cur.mealsPerDay) } : {}),
    ...(patch.budgetWeek != null ? { budgetWeek: num(patch.budgetWeek, 20, 300, cur.budgetWeek) } : {}),
    ...(Array.isArray(patch.likes) ? { likes: patch.likes.map(String).slice(0, 40) } : {}),
    ...(Array.isArray(patch.dislikes) ? { dislikes: patch.dislikes.map(String).slice(0, 40) } : {}),
    ...(patch.vegetarian != null ? { vegetarian: !!patch.vegetarian } : {}),
    ...(w ? { wegovy: { ...cur.wegovy, ...(w.on != null ? { on: !!w.on } : {}), ...(w.start ? { start: String(w.start).slice(0, 10) } : {}), dose,
      day: num(w.day ?? cur.wegovy.day, 0, 6, cur.wegovy.day), hour: /^\d{2}:\d{2}$/.test(String(w.hour)) ? String(w.hour) : cur.wegovy.hour,
      // Chaque changement de dose est gardé avec sa date (son médecin la fait monter par paliers)
      doses: dose && dose !== cur.wegovy.dose ? [...(cur.wegovy.doses ?? []), { date: localNow().date, dose }].slice(-20) : cur.wegovy.doses ?? [] } } : {}),
    ...(patch.photoEveryDays != null ? { photoEveryDays: num(patch.photoEveryDays, 3, 30, cur.photoEveryDays) } : {}),
    ...(patch.weighDaily != null ? { weighDaily: !!patch.weighDaily } : {}),
    ...(patch.notif ? { notif: { ...cur.notif, ...patch.notif } } : {}),
    ...(patch.waterGoal != null ? { waterGoal: num(patch.waterGoal, 4, 16, cur.waterGoal) } : {}),
    ...(patch.fasting && ['off', 'ramadan', 'sunna'].includes(patch.fasting) ? { fasting: patch.fasting } : {}),
    ...(Array.isArray(patch.reminders) ? { reminders: patch.reminders.slice(0, 12).filter(x => x?.label && /^\d{2}:\d{2}$/.test(String(x.time))).map(x => ({ id: String(x.id || Date.now().toString(36)).slice(0, 20), label: String(x.label).slice(0, 60), time: String(x.time), days: (Array.isArray(x.days) && x.days.length ? x.days : [0, 1, 2, 3, 4, 5, 6]).map(Number).filter(d => d >= 0 && d <= 6) })) } : {}),
    ...(Array.isArray(patch.restDays) ? { restDays: [...new Set(patch.restDays.map(Number).filter(d => d >= 0 && d <= 6))] } : {}),
    ...(Array.isArray(patch.favorites) ? { favorites: patch.favorites.map(x => String(x).slice(0, 90)).slice(-40) } : {}),
    ...(patch.stepsGoal != null ? { stepsGoal: num(patch.stepsGoal, 2000, 30000, cur.stepsGoal) } : {}),
    ...(patch.bulk ? { bulk: {
      rate: (['lent', 'moyen', 'rapide'] as const).includes(patch.bulk.rate) ? patch.bulk.rate : 'moyen',
      level: (['debutant', 'inter', 'confirme'] as const).includes(patch.bulk.level) ? patch.bulk.level : 'debutant',
      appetite: (['petit', 'normal', 'gros'] as const).includes(patch.bulk.appetite) ? patch.bulk.appetite : 'normal',
      body: (['maigre', 'normal', 'gras'] as const).includes(patch.bulk.body) ? patch.bulk.body : 'normal',
      job: (['assis', 'debout', 'physique'] as const).includes(patch.bulk.job) ? patch.bulk.job : 'assis',
      sports: String(patch.bulk.sports ?? '').slice(0, 80), at: Date.now() } } : {}),
  };
  if (!next.stores.length) next.stores = ['Colruyt'];
  await kvSet(PK(uid), JSON.stringify(next));
  return next;
}

export async function readDays(uid: Uid): Promise<Record<string, FormeDay>> { return readJson(DK(uid), {}); }
async function saveDays(uid: Uid, d: Record<string, FormeDay>): Promise<void> {
  const keep = Object.keys(d).sort().slice(-200);
  await kvSet(DK(uid), JSON.stringify(Object.fromEntries(keep.map(k => [k, d[k]!]))));
}
const emptyDay = (): FormeDay => ({ meals: {}, extra: [], water: 0 });

export async function updateDay(uid: Uid, date: string, fn: (d: FormeDay) => void): Promise<FormeDay> {
  const days = await readDays(uid);
  const d = days[date] ?? emptyDay();
  fn(d);
  days[date] = d;
  await saveDays(uid, days);
  return d;
}

// ── Accès de sa femme : lien d'invitation (jeton FORME seulement) ───────────
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createInvite(uid: Uid, o: { name?: string; lang?: Lang }): Promise<string> {   // sa femme : arabe littéraire par défaut (Kouider 25/10)
  const old = await kvGet(INVITE_OF(uid));
  if (old) await kvDel(INVITE_K(old)).catch(() => {});   // un nouveau lien coupe l'ancien
  const token = randomBytes(24).toString('base64url');
  await kvSet(INVITE_K(sha(token)), uid);
  await kvSet(INVITE_OF(uid), sha(token));
  await setFormeProfile({ ...(o.name ? { name: o.name } : {}), ...(o.lang ? { lang: o.lang } : {}) }, uid);
  return token;
}
export async function revokeInvite(uid: Uid): Promise<void> {
  const old = await kvGet(INVITE_OF(uid));
  if (old) await kvDel(INVITE_K(old));
  await kvDel(INVITE_OF(uid));
}
export async function inviteActive(uid: Uid): Promise<boolean> { return !!await kvGet(INVITE_OF(uid)); }
export async function uidFromFormeToken(token: string): Promise<Uid | null> {
  if (!token || token.length < 20) return null;
  // Erreur base ≠ lien inconnu : on lève (→ 503) au lieu de renvoyer null (→ 401), sinon l'appli de sa femme
  // effaçait son lien au moindre hoquet Supabase et elle devait se reconnecter (26/10).
  for (let i = 0; ; i++) {
    const { data, error } = await supabase.from('app_kv').select('value').eq('key', INVITE_K(sha(token))).maybeSingle();
    if (!error) { const v = (data as { value: string } | null)?.value; return (INVITED as string[]).includes(v ?? '') ? v as Uid : null; }
    if (i >= 1) throw new Error(`forme token: ${error.message}`);
    await new Promise(r => setTimeout(r, 400));
  }
}

// ── Besoins (Mifflin-St Jeor) adaptés au Wegovy ──────────────────────────────
export function formeTargets(p: FormeProfile) {
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'h' ? 5 : -161);
  const tdee = bmr * (1.35 + Math.min(p.sessionsPerWeek, 6) * 0.04 + (p.bulk?.job === 'physique' ? 0.15 : p.bulk?.job === 'debout' ? 0.07 : 0));
  const factor = p.goal === 'perte' ? 0.78 : p.goal === 'muscle' ? 1.08 : 0.88;
  // Sous Wegovy l'appétit chute : on ne descend jamais trop bas (perte de muscle, fatigue) — plancher 1500 / 1200 kcal.
  const kcal = Math.round(Math.max(p.sex === 'h' ? 1500 : 1200, tdee * factor) / 10) * 10;
  // Protéines hautes pour garder le muscle pendant la perte de poids (GLP-1) : 1,8 g/kg (1,6 pour une femme) du poids visé
  const p_ = p.goal === 'muscle' ? Math.round(p.weightKg * (p.sex === 'h' ? 2 : 1.8)) : Math.round(Math.min(2.2 * p.weightKg, (p.sex === 'h' ? 1.8 : 1.6) * Math.max(p.targetKg, p.weightKg * 0.8)));
  const f = Math.round(kcal * 0.27 / 9);
  const c = Math.max(60, Math.round((kcal - p_ * 4 - f * 9) / 4));
  return { kcal, p: p_, c, f, tdee: Math.round(tdee), bmr: Math.round(bmr), fiber: p.sex === 'h' ? 30 : 25, waterL: Math.round(p.waterGoal * 0.25 * 10) / 10 };
}

// ── Dates ──────────────────────────────────────────────
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// Un plan = 7 jours à partir du jour où il est fait, puis chaque dimanche soir le suivant démarre le lendemain.
// « mondayOf » garde son nom dans l'API : c'est la date de début du plan.
async function planStarts(uid: Uid): Promise<string[]> { return readJson<string[]>(WEEKS_K(uid), []); }
export const mondayOf = (d = localNow().date) => d;
export async function currentStart(uid: Uid, date = localNow().date): Promise<string | null> {
  const starts = (await planStarts(uid)).sort();
  const cover = starts.filter(s => s <= date && date < addDays(s, 7)).pop();
  return cover ?? starts.find(s => s > date) ?? null;
}

// ── Séances de sa femme (Kouider a déjà son coach : sport-coach.ts, calé sur son agenda) ──
// Exercices de free-exercise-db (vraies photos, domaine public) — la démo = les 2 photos en alternance.
export const EX_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises';
const EX_LIB: Record<string, string> = {
  Bodyweight_Squat: 'jambes', Goblet_Squat: 'jambes', Dumbbell_Lunges: 'jambes', Barbell_Glute_Bridge: 'fessiers', Butt_Lift_Bridge: 'fessiers', Glute_Kickback: 'fessiers',
  Leg_Press: 'jambes', Seated_Leg_Curl: 'jambes', Leg_Extensions: 'jambes', Side_Lying_Groin_Stretch: 'mobilité', 'Step-up_with_Knee_Raise': 'jambes', Dumbbell_Step_Ups: 'jambes',
  Pushups: 'pecs', 'Incline_Push-Up': 'pecs', Dumbbell_Bench_Press: 'pecs', 'Wide-Grip_Lat_Pulldown': 'dos', Seated_Cable_Rows: 'dos', 'One-Arm_Dumbbell_Row': 'dos', 'Band_Assisted_Pull-Up': 'dos',
  Dumbbell_Shoulder_Press: 'épaules', Side_Lateral_Raise: 'épaules', Face_Pull: 'épaules', Dumbbell_Bicep_Curl: 'bras', Hammer_Curls: 'bras', 'Triceps_Pushdown_-_Rope_Attachment': 'bras', Bench_Dips: 'bras',
  Plank: 'abdos', Side_Bridge: 'abdos', Dead_Bug: 'abdos', Crunches: 'abdos', Mountain_Climbers: 'cardio', Star_Jump: 'cardio', Pallof_Press: 'abdos', Cat_Stretch: 'mobilité',
  Walking_Treadmill: 'cardio', Elliptical_Trainer: 'cardio', Rowing_Stationary: 'cardio', Bicycling_Stationary: 'cardio', Hamstring_Stretch: 'mobilité', Superman: 'dos',
};
// 01/11 : gros exercices de salle pour les HOMMES (son ami en prise de masse) — identifiants vérifiés dans free-exercise-db
const EX_MALE: Record<string, string> = {
  'Barbell_Bench_Press_-_Medium_Grip': 'pecs', Incline_Dumbbell_Press: 'pecs', Machine_Bench_Press: 'pecs', Dumbbell_Flyes: 'pecs', Cable_Crossover: 'pecs', 'Dips_-_Chest_Version': 'pecs',
  Barbell_Squat: 'jambes', Barbell_Deadlift: 'dos', Romanian_Deadlift: 'jambes', Smith_Machine_Squat: 'jambes', Standing_Calf_Raises: 'jambes', Seated_Calf_Raise: 'jambes',
  Pullups: 'dos', 'Chin-Up': 'dos', Bent_Over_Barbell_Row: 'dos', Barbell_Shrug: 'dos',
  Standing_Military_Press: 'épaules', Reverse_Flyes: 'épaules',
  Barbell_Curl: 'bras', 'EZ-Bar_Curl': 'bras', Preacher_Curl: 'bras', 'Close-Grip_Barbell_Bench_Press': 'bras', Lying_Triceps_Press: 'bras',
  Hanging_Leg_Raise: 'abdos', Cable_Crunch: 'abdos',
};
export const EX_ALL: Record<string, string> = { ...EX_LIB, ...EX_MALE };
export const exLibFor = (p: { sex: 'h' | 'f' }) => (p.sex === 'h' ? EX_ALL : EX_LIB);
/** Règles d'entraînement selon l'objectif (prise de masse = hypertrophie, charge progressive) */
const goalRule = (p: { goal: string; sex: string }) => p.goal === 'muscle'
  ? ` OBJECTIF PRISE DE MASSE : hypertrophie — chaque séance commence par 1-2 exercices de base lourds${p.sex === 'h' ? ' (développé couché, squat, rowing, développé militaire, tractions, soulevé de terre roumain)' : ''} en 6-10 reps, puis 3-4 exercices d'isolation en 10-15 reps ; repos 90-150 s sur les gros exercices ; 10 à 20 séries par muscle et par semaine ; PAS de cardio long (au plus 10 min d'échauffement), il brûlerait la prise de masse ; dans "tip", rappelle la charge progressive (+1 rep ou +2,5 kg quand toutes les séries sont réussies).`
  : '';
export interface ProgEx { id: string; name: string; muscle: string; sets: number; reps: string; rest: number; tip: string; alt: string[]; timed: boolean; demo: string[]; video: string; suggestion: { kg: number | null; last?: string; up?: boolean } }
export interface ProgSession { label: string; emoji: string; focus: string; warmup: string; estMin: number; exercises: ProgEx[] }
export interface Program { at: number; days: number[]; sessions: ProgSession[] }

export async function getProgram(uid: Uid, force = false): Promise<Program> {
  const cur = await readJson<Program | null>(PROG_K(uid), null);
  const p = await getFormeProfile(uid);
  if (cur && !force && !cur.days.some(d => p.restDays.includes(d))) return cur;   // jours de repos changés → programme refait
  const allowed = [0, 1, 2, 3, 4, 5, 6].filter(d => !p.restDays.includes(d));
  const n = Math.max(2, Math.min(5, Math.min(allowed.length, p.sessionsPerWeek || 3)));
  const res = await createAnthropic().messages.create({ model: 'claude-sonnet-5-5', max_tokens: 5000,
    system: `Tu es coach sportif. Tu crées un programme de ${n} séances/semaine pour ${p.sex === 'f' ? 'une femme' : 'un homme'} (${p.age} ans, ${p.weightKg} kg → ${p.targetKg} kg, objectif ${({ perte: 'perdre du gras', muscle: 'PRENDRE DU MUSCLE (prise de masse)', recompo: 'perdre du gras et gagner du muscle' } as Record<string, string>)[p.goal] ?? p.goal}, lieu : ${p.gym})${p.wegovy.on ? ', sous Wegovy (garder le muscle : renforcement prioritaire, intensité progressive, bien s\'hydrater)' : ''}.
Exercices UNIQUEMENT parmi ces identifiants : ${Object.entries(exLibFor(p)).map(([k, v]) => `${k} (${v})`).join(', ')}.${goalRule(p)}${p.gym === 'À la maison' ? ' À la maison : poids du corps, haltères légers, élastique — pas de machines (Leg_Press, Seated_Leg_Curl, Leg_Extensions, Wide-Grip_Lat_Pulldown, Seated_Cable_Rows, Triceps_Pushdown, Face_Pull, Walking_Treadmill, Elliptical_Trainer, Rowing_Stationary, Bicycling_Stationary interdits).' : ''}
${LANG_RULE(p.lang)}
JOURS DE REPOS (jamais de séance) : ${p.restDays.map(d => ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][d]).join(', ') || 'aucun'} → choisis les jours parmi ${allowed.join(', ')} (0=dimanche).
Réponds UNIQUEMENT en JSON : {"days":[jours de la semaine 0=dimanche…],"sessions":[{"label":"nom court","emoji":"🔥","focus":"muscles","warmup":"échauffement court","estMin":40,"exercises":[{"id":"Goblet_Squat","name":"nom affiché","sets":3,"reps":"12","rest":60,"tip":"consigne technique (≤ 100 car.)","alt":["variante"],"timed":false}]}]} — 5 à 7 exercices par séance, jours espacés.` ,
    messages: [{ role: 'user', content: 'Crée le programme.' }] }, QUALITY);
  const j = jsonOf<{ days?: number[]; sessions?: Array<Partial<ProgSession> & { exercises?: Array<Partial<ProgEx>> }> }>(textOf(res));
  const prog: Program = {
    at: Date.now(), days: (() => { const d0 = [...new Set((j.days ?? []).map(Number).filter(d => allowed.includes(d)))].slice(0, n); for (const d of [1, 3, 5, 2, 6, 0, 4]) if (d0.length < n && allowed.includes(d) && !d0.includes(d)) d0.push(d); return d0.sort(); })(),
    sessions: (j.sessions ?? []).slice(0, n).map(s => ({
      label: String(s.label ?? 'Séance').slice(0, 40), emoji: String(s.emoji ?? '🔥').slice(0, 4), focus: String(s.focus ?? '').slice(0, 80), warmup: String(s.warmup ?? '').slice(0, 160), estMin: Number(s.estMin) || 40,
      exercises: (s.exercises ?? []).filter(e => e.id && exLibFor(p)[String(e.id)]).map(e => ({
        id: String(e.id), name: String(e.name ?? e.id).slice(0, 60), muscle: EX_ALL[String(e.id)]!, sets: Number(e.sets) || 3, reps: String(e.reps ?? '12'), rest: Number(e.rest) || 60,
        tip: String(e.tip ?? '').slice(0, 140), alt: (e.alt ?? []).map(String).slice(0, 3), timed: !!e.timed,
        demo: [0, 1].map(i => `${EX_BASE}/${String(e.id)}/${i}.jpg`), video: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${String(e.id).replace(/_/g, ' ')} exercise form`)}`, suggestion: { kg: null },
      })),
    })),
  };
  await kvSet(PROG_K(uid), JSON.stringify(prog));
  return prog;
}

export async function programOverview(uid: Uid) {
  const [prog, days] = await Promise.all([getProgram(uid), readDays(uid)]);
  const today = localNow().date, wd = new Date(`${today}T12:00:00Z`).getUTCDay();
  const logs = Object.entries(days).filter(([, d]) => d.workout).sort(([a], [b]) => a.localeCompare(b));
  const doneN = logs.length;
  // La séance suivante = celle qui suit la dernière faite (on ne saute pas une séance ratée)
  const idx = prog.sessions.length ? (logs.length ? (logs[logs.length - 1]![1].workout!.session + 1) % prog.sessions.length : 0) : 0;
  const lastKg = (ex: string) => { for (let i = logs.length - 1; i >= 0; i--) { const s = logs[i]![1].workout!.sets.filter(x => x.ex === ex && x.kg); if (s.length) return Math.max(...s.map(x => x.kg!)); } return null; };
  const custom = await readJson<{ session: ProgSession; why: string; at: number } | null>(CUSTOM_K(uid), null);
  const usedCustom = !!custom && !logs.some(([, d]) => d.workout!.at > custom.at);
  const s = usedCustom ? custom!.session : prog.sessions[idx];
  const session = s ? { ...s, index: idx, custom: usedCustom ? custom!.why : undefined, exercises: s.exercises.map(e => ({ ...e, suggestion: { kg: lastKg(e.id), last: lastKg(e.id) ? `${lastKg(e.id)} kg` : undefined } })) } : null;
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - ((wd + 6) % 7))).map(d => ({ date: d, planned: prog.days.includes(new Date(`${d}T12:00:00Z`).getUTCDay()), done: !!days[d]?.workout }));
  return { session, todayPlanned: prog.days.includes(wd), doneToday: !!days[today]?.workout, week, total: doneN, sessions: prog.sessions.map(x => ({ label: x.label, emoji: x.emoji, focus: x.focus })), days: prog.days };
}

// ── « Voilà ma photo, je veux perdre le ventre » → la séance de DEMAIN refaite sur mesure ──
export async function adaptNextSession(uid: Uid, o: { focus: string; observations?: string }): Promise<{ date: string; text: string }> {
  const p = await getFormeProfile(uid);
  const photos = await readPhotos(uid);
  const lastA = [...photos].reverse().find(x => x.analysis)?.analysis;
  // Rien précisé : le coach choisit d'après la dernière analyse photo (zones « à travailler »)
  if (!o.focus.trim()) o.focus = lastA ? `${lastA.zones.filter(z => z.trend === 'à travailler').map(z => z.label).join(', ') || lastA.focus.join(', ')} (choisi par le coach d'après ses photos)` : 'perte de gras générale + renforcement du tronc (choisi par le coach)';
  const obs = [o.observations, lastA ? `Dernière analyse photo : ${lastA.summary} Zones : ${lastA.zones.map(z => `${z.label} (${z.trend})`).join(', ')}. Priorités : ${lastA.focus.join(', ')}.` : ''].filter(Boolean).join('\n');
  const sc = await import('./sport-coach.js');
  const next = uid === 'kouider' ? await sc.nextSessionDate() : null;
  const lib = uid === 'kouider' ? sc.exerciseLibraryText() : Object.entries(exLibFor(p)).map(([k, v]) => `${k} (${v})`).join(', ');
  const hist = uid === 'kouider' ? await sc.realHistoryForCoach().catch(() => ({ text: '', names: [] as string[] })) : { text: '', names: [] as string[] };
  const res = await createAnthropic().messages.create({ model: 'claude-sonnet-5-5', max_tokens: 3000,
    system: `Tu es son coach sportif. Il/elle t'a dit ce qu'il/elle veut perdre ou améliorer${obs ? ' et tu as ses photos analysées' : ''}. Tu refais SA PROCHAINE SÉANCE, exercice par exercice, précise et faisable (~${p.sex === 'h' ? '60-75' : '40-50'} min, lieu : ${p.gym}). Vérité utile : on ne « fond » pas une zone précise — la graisse part avec le déficit calorique + les protéines ; la séance renforce la zone visée, augmente la dépense (circuits, cardio en fin) et améliore la posture. Dis-le en une phrase dans "why".${uid === 'kouider' ? ' Dos à ménager : pas de charge lourde sur la colonne (pas de soulevé de terre lourd ni squat barre lourde).' : ''}${goalRule(p)}${p.wegovy.on ? ' Traitement GLP-1 : renforcement prioritaire pour garder le muscle, hydratation.' : ''}
Exercices de préférence parmi : ${lib}.${uid !== 'kouider' ? ' UNIQUEMENT ces identifiants dans "id".' : ''}${LANG_RULE(p.lang)}
Réponds UNIQUEMENT en JSON : {"label":"nom court","emoji":"🔥","focus":"zones travaillées","warmup":"échauffement","why":"pourquoi cette séance (≤ 180 car.)","exercises":[{"id":"(femme : identifiant)","name":"nom","sets":3,"reps":"12","rest":60,"tip":"consigne précise (≤ 110 car.)","muscle":"pecs|dos|epaules|bras|jambes|abdos|cardio","alt":["variante"]}]} — 6 à 8 exercices dont un finisher cardio.`,
    messages: [{ role: 'user', content: `OBJECTIF : ${o.focus.slice(0, 300)}\n${obs}${hist.text ? `\n\nSES VRAIS DERNIERS POIDS (historique FORME) :\n${hist.text}\nRÈGLE : un exercice qui est le MÊME mouvement qu'un exercice de cette liste (même matériel, même inclinaison) garde EXACTEMENT son nom de la liste (ex. « Papillon », pas « Pec deck / écarté poulie ») — ses charges seront reprises de son historique. Préfère ses exercices connus. N'écris JAMAIS de kg toi-même (ni dans "name" ni dans "tip").` : ''}` }] }, QUALITY);
  const j = jsonOf<{ label?: string; emoji?: string; focus?: string; warmup?: string; why?: string; exercises?: Array<Partial<ProgEx> & { muscle?: string }> }>(textOf(res));
  const why = String(j.why ?? o.focus).slice(0, 200);
  if (uid === 'kouider') {
    if (!next) throw new Error('aucune séance prévue dans les 7 prochains jours (dis à Dzaryx « cale mes séances »)');
    const text = await sc.setCustomSession(next.date, { label: String(j.label ?? 'Séance sur mesure'), emoji: j.emoji, focus: j.focus, warmup: j.warmup,
      exercises: (j.exercises ?? []).map(e => ({ name: sc.snapToHistoryName(String(e.name), hist.names), sets: Number(e.sets) || 3, reps: String(e.reps ?? '12'), rest: Number(e.rest) || 60, tip: e.tip ? String(e.tip).replace(/\b\d+(?:[.,]\d+)?\s?kg\b/gi, 'ta charge') : e.tip, muscle: e.muscle, alt: e.alt })) }, why, { exact: true });
    // exact : la séance COMPLÈTE est annoncée (avant, un exercice coupé « faute de temps » était dans l'app mais absent du message)
    return { date: next.date, text: `${why}\n\n${text}\n\n(Poids = calculés depuis ses vraies séances ; un exercice sans kg = jamais fait → il démarre léger et note. Annonce TOUS les exercices de la liste, tels quels, sans changer un seul poids.)` };
  }
  const session: ProgSession = { label: String(j.label ?? 'Séance sur mesure').slice(0, 40), emoji: String(j.emoji ?? '🎯').slice(0, 4), focus: String(j.focus ?? '').slice(0, 80), warmup: String(j.warmup ?? '').slice(0, 160), estMin: 45,
    exercises: (j.exercises ?? []).filter(e => e.id && exLibFor(p)[String(e.id)]).map(e => ({ id: String(e.id), name: String(e.name ?? e.id).slice(0, 60), muscle: EX_ALL[String(e.id)]!, sets: Number(e.sets) || 3, reps: String(e.reps ?? '12'), rest: Number(e.rest) || 60,
      tip: String(e.tip ?? '').slice(0, 140), alt: (e.alt ?? []).map(String).slice(0, 3), timed: false, demo: [0, 1].map(i => `${EX_BASE}/${String(e.id)}/${i}.jpg`), video: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${String(e.id).replace(/_/g, ' ')} exercise form`)}`, suggestion: { kg: null } })) };
  // Sa prochaine séance prévue à partir de demain (jamais un jour de repos)
  const prog = await getProgram(uid);
  let date = addDays(localNow().date, 1);
  for (let i = 1; i <= 7; i++) { const d = addDays(localNow().date, i); if (prog.days.includes(new Date(`${d}T12:00:00Z`).getUTCDay())) { date = d; break; } }
  await kvSet(CUSTOM_K(uid), JSON.stringify({ session, why, at: Date.now(), date }));
  return { date, text: `${why}\n\n${session.exercises.map((e, i) => `${i + 1}. ${e.name} — ${e.sets} × ${e.reps}`).join('\n')}` };
}

// ── Vision : photos du corps → évolution entourée ─
export type Img = { media: 'image/jpeg' | 'image/png' | 'image/webp'; data: string };
export function parseImage(dataUrl: string): Img {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl ?? '');
  if (!m) throw new Error('image invalide');
  if (m[2]!.length > 9_000_000) throw new Error('photo trop lourde');
  return { media: m[1] as Img['media'], data: m[2]! };
}
export const imgBlock = (i: Img) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.media, data: i.data } });

export interface Zone { label: string; x: number; y: number; r: number; bx?: number; by?: number; br?: number; trend: 'mieux' | 'pareil' | 'à travailler'; note: string }
export interface BodyAnalysis { at: number; vs: string | null; summary: string; zones: Zone[]; advice: string[]; focus: string[]; score: number; visible?: 'oui' | 'partiel' | 'non'; seen?: string; comparable?: string }
export interface BodyPhoto { id: string; date: string; pose: 'face' | 'profil' | 'dos' | 'bras' | 'ventre' | 'pecs' | 'trois_quarts' | 'biceps_face' | 'biceps_dos' | 'contracte'; path: string; weight?: number; analysis?: BodyAnalysis }

async function ensureBucket() { await supabase.storage.createBucket(BUCKET, { public: false }).catch(() => {}); }

export async function readPhotos(uid: Uid = 'kouider'): Promise<BodyPhoto[]> { return readJson<BodyPhoto[]>(PHK(uid), []); }

/** « Reprendre la photo » : l'ancienne est retirée (liste + stockage) une fois la nouvelle enregistrée. */
export async function removeBodyPhoto(uid: Uid, id: string): Promise<BodyPhoto | null> {
  const photos = await readPhotos(uid);
  const old = photos.find(p => p.id === id);
  if (!old) return null;
  await kvSet(PHK(uid), JSON.stringify(photos.filter(p => p.id !== id)));
  await supabase.storage.from(BUCKET).remove([old.path]).catch(() => {});
  return old;
}

export async function addBodyPhoto(uid: Uid, img: Img, pose: BodyPhoto['pose']): Promise<BodyPhoto> {
  await ensureBucket();
  const date = localNow().date;
  const id = `${date}-${pose}-${Date.now().toString(36)}`;
  const path = `${uid}/${id}.${img.media.split('/')[1]}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, Buffer.from(img.data, 'base64'), { contentType: img.media, upsert: true });
  if (error) throw new Error(`stockage photo : ${error.message}`);
  const days = await readDays(uid);
  const weight = [...Object.entries(days)].sort().reverse().find(([, d]) => d.weight)?.[1].weight ?? (await getFormeProfile(uid)).weightKg;
  const photos = await readPhotos(uid);
  const ph: BodyPhoto = { id, date, pose, path, weight };
  photos.push(ph);
  // 06/12 : photo de Kouider dans FORME (app) → son empreinte de visage s'enrichit aussi (avant : seulement les photos Telegram)
  if (uid === 'kouider' && pose !== 'dos') void import('../actions/handlers/cloudpc-relay.js').then(m => m.isCloudPcOnline() ? m.cloudEmit('cloud:face', { b64: img.data, learn: true }, 20_000) : null).catch(() => {});
  await kvSet(PHK(uid), JSON.stringify(photos.slice(-120)));
  return ph;
}

export async function photoB64(path: string): Promise<Img> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error('photo introuvable');
  const ext = path.split('.').pop();
  return { media: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg', data: Buffer.from(await data.arrayBuffer()).toString('base64') };
}

export async function signedPhotoUrls(photos: BodyPhoto[]): Promise<Record<string, string>> {
  if (!photos.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(photos.map(p => p.path), 3600);
  const out: Record<string, string> = {};
  (data ?? []).forEach((d, i) => { if (d.signedUrl) out[photos[i]!.id] = d.signedUrl; });
  return out;
}

/** Photo + grille graduée (0,1 … 0,9) : Claude place ses cercles beaucoup plus juste qu'à l'œil nu. */
async function gridImage(img: Img): Promise<Img> {
  try {
    const { createCanvas, loadImage } = await import('@napi-rs/canvas');
    const im = await loadImage(Buffer.from(img.data, 'base64'));
    const FONT = await import('./canvas-fonts.js').then(m => m.canvasFont());
    const s = Math.min(1, 1100 / Math.max(im.width, im.height));
    const w = Math.round(im.width * s), h = Math.round(im.height * s);
    const c = createCanvas(w, h); const g = c.getContext('2d');
    g.drawImage(im, 0, 0, w, h);
    g.lineWidth = 1; g.font = `bold 16px ${FONT}`;
    for (let i = 1; i < 10; i++) {
      g.strokeStyle = 'rgba(0,255,255,0.55)';
      g.beginPath(); g.moveTo(w * i / 10, 0); g.lineTo(w * i / 10, h); g.stroke();
      g.beginPath(); g.moveTo(0, h * i / 10); g.lineTo(w, h * i / 10); g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(w * i / 10 - 14, 0, 30, 20); g.fillRect(0, h * i / 10 - 10, 30, 20);
      g.fillStyle = '#0ff'; g.fillText(`.${i}`, w * i / 10 - 10, 15); g.fillText(`.${i}`, 3, h * i / 10 + 6);
    }
    return { media: 'image/jpeg', data: c.toBuffer('image/jpeg', 85).toString('base64') };
  } catch { return img; }
}

const bodySystem = (p: FormeProfile, uid: Uid) => `Tu es le coach physique de ${uid === 'kouider' ? 'Kouider (muscu' : p.sex === 'h' ? `${p.name || 'cet homme'} (muscu` : 'cette femme (renforcement'} + ${uid === 'kouider' ? 'SÈCHE : perdre le gras (ventre, taille, torse) en gardant et montant le muscle (épaules, pecs, bras, dos) — regarde les deux' : p.goal === 'muscle' ? 'PRISE DE MUSCLE : regarde surtout le volume des épaules, pecs, bras, dos, jambes' : p.goal === 'recompo' ? 'perte de gras et prise de muscle' : 'perte de gras'}${p.wegovy.on ? ' sous Wegovy' : ''}). On te donne sa photo AVANT (image 1) et MAINTENANT (image 2), même pose, ou une seule photo de départ.
VÉRITÉ AVANT TOUT (Kouider 01/11 : « une vraie analyse, pas une invention ») :
1) Décris d'abord dans "seen" ce que tu vois LITTÉRALEMENT : tenue (torse nu, t-shirt moulant, veste, pull…), parties du corps visibles, angle (face, 3/4, profil, dos), lumière.
2) "body_visible" : "oui" (torse nu / tenue moulante, corps visible), "partiel" (une partie seulement), "non" (habillé large, veste, cadrage visage, flou, pas une personne).
3) Tu ne parles QUE de ce qui est visible : une zone couverte par des vêtements = tu n'en dis RIEN (ni gras, ni muscle, ni « sangle abdominale »). Si "non" : zones = [], focus = [], score 50, summary = ce qui empêche de juger + comment refaire la photo.
4) Comparaison avant/maintenant seulement si même pose, tenue et cadrage comparables ; sinon dis-le et score 50. Le score ne reflète QUE des différences réellement visibles. Jamais de chiffre inventé (pas de % de gras, pas de kg de muscle). Jamais de phrase générique qui irait à n'importe qui.
CONDITIONS DE PRISE (22/11 : 26/10 pris de près, par en dessous, autre pièce vs 22/11 de plus loin → « réduction nette » alors qu'une photo plus éloignée affine toujours) : compare la DISTANCE (taille du corps dans l'image), l'ANGLE (hauteur du téléphone, vrai profil ou 3/4), la LUMIÈRE et la PIÈCE. "comparable" = "oui" (mêmes conditions), "moyen" (une ou deux différences : dis-le dans "seen" et emploie « semble », « léger », jamais « net » ni « bien visible »), "non" (pose différente, ex. 3/4 au lieu de profil, ou trop différent : pas de mieux/pareil, juste le point actuel, score 50). Si "moyen" ou "non" : le 1er conseil dit comment refaire la photo la prochaine fois (même pièce, téléphone à hauteur de poitrine, même distance que la photo de MAINTENANT, même lumière).
POIDS : les kg sont donnés pour info. Ne déduis RIEN du poids : le summary commence par ce que tu VOIS, pas par les kg perdus, et une zone n'est « mieux » que si la différence se voit sur les photos.
SCORE : 50 = pareil, 55-60 = petit changement visible, 60-70 = changement clair sur 1-2 zones, 70+ = changement évident sur plusieurs zones dans des conditions comparables. Même barème à chaque fois (ne note pas plus bas une photo qui montre autant ou plus de progrès qu'avant).
GROS PLAN (13/11, Kouider : « je lui montre mon bras pour les veines, une partie de mon dos, le ventre, les pecs ») : une photo d'UNE partie (bras, dos, ventre, côtés, pecs) est valable → body_visible "partiel" et tu analyses À FOND cette partie : muscle visible (forme, séparation, volume) vs gras qui la couvre (pli, ventre qui déborde, côtés, gras sous les pecs), et ce qui manque pour qu'elle devienne « du muscle et plus du gras ».
VEINES : s'il parle de veines / vascularité, dis honnêtement ce qui se voit (veines visibles ou non sur l'avant-bras, le biceps, l'épaule) et donne les vrais leviers : 1) moins de gras sous la peau = le levier n°1 (sa sèche, déficit raisonnable), 2) plus de muscle sur avant-bras / biceps / triceps (curls marteau, curls inversés, flexions de poignets, tractions, farmer walk), 3) la congestion : séries longues (15-20 reps) en fin de séance, 4) bien hydraté, assez de glucides autour de la séance, sel normal. JAMAIS de diurétique, de déshydratation volontaire ni de produit dopant.
PECS (22/11) : BAS des pecs = dips buste penché, développé décliné, écarté poulie haute vers le bas (mains qui se croisent devant les hanches). HAUT des pecs = développé incliné, pompes pieds surélevés (dites « déclinées »). Ne propose JAMAIS un exercice du haut pour le bas, ni l'inverse.
PROTÉINES : si tu en parles, le seul chiffre est ${formeTargets(p).p} g/jour (objectif FORME) — jamais un autre calcul. BRAS : jamais de promesse de cm de tour de bras.
Analyse objectivement et avec bienveillance ce qui a changé : épaules, bras, ventre/taille, dos, hanches, jambes, posture. Ne commente jamais le visage. Pas de jugement sur le corps, juste du concret et motivant.
Réponds UNIQUEMENT en JSON :
{"seen":"ce que tu vois vraiment (1-2 phrases)","body_visible":"oui|partiel|non","pose":"face|profil|dos|bras|ventre|pecs","comparable":"oui|moyen|non","summary":"2-3 phrases : ce qui a changé (ou point de départ)","score":0-100 (progression visible, 50 = pareil),
 "zones":[{"label":"Ventre","x":0.5,"y":0.55,"r":0.12,"bx":0.5,"by":0.55,"br":0.13,"trend":"mieux|pareil|à travailler","note":"≤ 90 car."}],
 "advice":["conseil d'entraînement ou d'habitude précis (≤ 120 car.)", "..."],"focus":["muscles à travailler en priorité"]}
Les photos portent une GRILLE cyan graduée .1 à .9 (horizontal = x, vertical = y) : sers-t'en pour placer chaque cercle EXACTEMENT sur la partie du corps (ventre = sous la poitrine au niveau du nombril, pas sur le fond ni la tête). x,y = centre du cercle sur la photo MAINTENANT (fractions 0-1 de la largeur/hauteur), r = rayon en fraction de la largeur, PETIT (0,04 à 0,12 : le cercle entoure juste la zone) ; bx,by,br = même zone sur la photo AVANT (omet-les s'il n'y a qu'une photo). 3 à 5 zones qui ne se chevauchent pas, JAMAIS sur le visage ni la tête (épaules = au bord des épaules). Le champ "trend" reste TOUJOURS en français (mieux / pareil / à travailler).${uid === 'kouider' ? ' Conseils compatibles avec un dos à ménager.' : ''}${LANG_RULE(p.lang)}`;

export async function analyzeBodyPhoto(uid: Uid, id: string, goal = '', vsId = ''): Promise<BodyAnalysis> {
  const photos = await readPhotos(uid);
  const cur = photos.find(p => p.id === id);
  if (!cur) throw new Error('photo introuvable');
  // vsId = photo « avant » choisie à la main dans l'appli ; sinon la plus ancienne de la même pose
  const before = (vsId && vsId !== id ? photos.find(p => p.id === vsId) : null) ?? photos.filter(p => p.pose === cur.pose && p.date < cur.date)[0] ?? null;
  const imgs = await Promise.all([before ? photoB64(before.path).then(gridImage) : null, photoB64(cur.path).then(gridImage)]);
  const prof = await getFormeProfile(uid);
  const t = formeTargets(prof);
  const content = [
    ...(imgs[0] ? [imgBlock(imgs[0])] : []), imgBlock(imgs[1]!),
    { type: 'text' as const, text: before
      ? `AVANT : ${before.date}${before.weight ? `, ${before.weight} kg` : ''}. MAINTENANT : ${cur.date}${cur.weight ? `, ${cur.weight} kg` : ''}. Pose : ${cur.pose}. Cibles : ${t.p} g de protéines/jour.`
      : `Photo de départ (${cur.date}${cur.weight ? `, ${cur.weight} kg` : ''}), pose ${cur.pose}. Pas de photo d'avant : décris le point de départ et les zones à travailler.` },
    { type: 'text' as const, text: goal.trim() ? `CE QU'IL/ELLE VEUT PERDRE OU AMÉLIORER : ${goal.slice(0, 300)} — entoure surtout ces zones (trend « à travailler » si c'est encore à faire) et donne des conseils précis pour ça.` : 'Il/elle n\'a rien précisé : dis TOI-MÊME, avec tact, ce qu\'il/elle devrait perdre ou travailler en priorité (zones « à travailler » entourées), et pourquoi.' },
  ];
  // 05/11 : le cerveau gratuit de secours a rendu un JSON mal formé → « Expected double-quoted property name » et analyse perdue.
  // JSON réparé (virgules en trop, guillemets typographiques/simples) + 1 nouvel essai.
  // 05/11 (Kouider « oui ») : si le gratuit rend une analyse illisible → secours Claude Haiku (~1 centime), puis gratuit une dernière fois.
  const ask = (model: string) => createAnthropic().messages.create({ model, max_tokens: 1500, system: bodySystem(prof, uid), messages: [{ role: 'user', content }] }, QUALITY)
    .then(res => jsonLoose<Partial<BodyAnalysis>>(textOf(res))).catch(() => null);
  let j = await ask('claude-sonnet-5-5');
  if (!j) j = await runClaudeEmergency(() => ask('claude-haiku-5-5'), 'tout').catch(() => null);
  if (!j) j = await ask('claude-sonnet-5-5');
  if (!j) throw new Error('analyse illisible (cerveau saturé) — la photo est gardée, redemande dans quelques minutes');
  const f01 = (v: unknown, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d; };
  const vis = (['oui', 'partiel', 'non'].includes(String((j as { body_visible?: string }).body_visible)) ? (j as { body_visible: string }).body_visible : 'partiel') as BodyAnalysis['visible'];
  if (vis === 'non') { j.zones = []; j.focus = []; j.score = 50; }
  // 22/11 : conditions de prise différentes = la note ne peut pas mesurer un vrai progrès (plafond), pose différente = 50
  const comp = String((j as { comparable?: string }).comparable ?? '');
  if (before && comp === 'non') j.score = 50;
  else if (before && comp === 'moyen') j.score = Math.min(65, Math.max(35, Number(j.score) || 50));
  const a: BodyAnalysis = {
    visible: vis, seen: String((j as { seen?: string }).seen ?? '').slice(0, 300),
    ...(before && comp ? { comparable: comp } : {}),
    at: Date.now(), vs: before?.id ?? null, summary: String(j.summary ?? '').slice(0, 500), score: Math.round(f01(Number(j.score) / 100, 0.5) * 100),
    zones: (j.zones ?? []).slice(0, 6).map(z => ({ label: String(z.label).slice(0, 30), x: f01(z.x, 0.5), y: f01(z.y, 0.5), r: Math.min(0.15, Math.max(0.04, f01(z.r, 0.1))),
      ...(before && z.bx != null ? { bx: f01(z.bx, 0.5), by: f01(z.by, 0.5), br: Math.min(0.15, Math.max(0.04, f01(z.br, 0.1))) } : {}),
      trend: (['mieux', 'pareil', 'à travailler'].includes(z.trend as string) ? z.trend : 'pareil') as Zone['trend'], note: String(z.note ?? '').slice(0, 120) })),
    advice: (j.advice ?? []).map(String).slice(0, 5), focus: (j.focus ?? []).map(String).slice(0, 5),
  };
  cur.analysis = a;
  await kvSet(PHK(uid), JSON.stringify(photos.slice(-120)));
  return a;
}

// ── Photo entourée (avant | maintenant) pour Telegram ───────────────────────
export async function annotatePhoto(uid: Uid, id: string): Promise<string | null> {
  const photos = await readPhotos(uid);
  const cur = photos.find(p => p.id === id);
  if (!cur?.analysis) return null;
  const before = cur.analysis.vs ? photos.find(p => p.id === cur.analysis!.vs) ?? null : null;
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const FONT = await import('./canvas-fonts.js').then(m => m.canvasFont());
  const imgs = await Promise.all([before ? photoB64(before.path) : null, photoB64(cur.path)]);
  const load = async (i: Img | null) => i ? loadImage(Buffer.from(i.data, 'base64')) : null;
  const [bi, ci] = await Promise.all([load(imgs[0]), load(imgs[1])]);
  if (!ci) return null;
  const H = 1000, wOf = (im: { width: number; height: number }) => Math.round(im.width * H / im.height);
  const cw = wOf(ci), bw = bi ? wOf(bi) : 0, gap = bi ? 16 : 0, top = 90;
  const c = createCanvas(bw + gap + cw, H + top + 10);
  const g = c.getContext('2d');
  g.fillStyle = '#211d1c'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff'; g.font = `bold 46px ${FONT}`;
  g.fillText(bi ? 'AVANT' : 'POINT DE DÉPART', 20, 62);
  if (bi) { g.fillStyle = '#ff7a45'; g.fillText('MAINTENANT', bw + gap + 20, 62); }
  const COL: Record<string, string> = { 'mieux': '#22c55e', 'pareil': '#f2a516', 'à travailler': '#ff4b2b' };
  const draw = (im: Awaited<ReturnType<typeof loadImage>>, x0: number, w: number, isBefore: boolean) => {
    g.drawImage(im, x0, top, w, H);
    cur.analysis!.zones.forEach((z, i) => {
      const x = isBefore ? z.bx : z.x, y = isBefore ? z.by : z.y, rr = isBefore ? z.br : z.r;
      if (x == null || y == null || rr == null) return;
      const cx = x0 + x * w, cy = top + y * H, rad = rr * w;
      g.lineWidth = 9; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 6; g.strokeStyle = COL[z.trend] ?? '#ff4b2b'; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.stroke();
      g.fillStyle = COL[z.trend] ?? '#ff4b2b'; g.beginPath(); g.arc(cx - rad * 0.72, cy - rad * 0.72, 24, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = `bold 28px ${FONT}`; g.fillText(String(i + 1), cx - rad * 0.72 - 8, cy - rad * 0.72 + 10);
    });
  };
  if (bi) draw(bi, 0, bw, true);
  draw(ci, bw + gap, cw, false);
  const path = `${uid}/annot-${id}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, c.toBuffer('image/jpeg', 85), { contentType: 'image/jpeg', upsert: true });
  if (error) return null;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 86_400);
  return data?.signedUrl ?? null;
}

/** Dernière photo reçue sur Telegram (gardée 30 min, privée) → pour « voilà ma photo, je veux perdre le ventre ». */
const TG_PHOTO_KEY = 'kouider:forme:tg-photo';
export async function stashTelegramPhoto(b64: string, mime: string, caption = ''): Promise<void> {
  if (b64.length > 9_000_000) return;
  await kvSet(TG_PHOTO_KEY, JSON.stringify({ b64, mime, at: Date.now(), caption: caption.slice(0, 300) }), 1800);
}

/** Dernière photo envoyée à Dzaryx sur Telegram (30 min) — sans la consommer (ex. la transférer sur WhatsApp). */
export async function lastTelegramPhoto(): Promise<{ b64: string; mime: string; caption?: string } | null> {
  const raw = await kvGet(TG_PHOTO_KEY).catch(() => null);
  return raw ? JSON.parse(raw) as { b64: string; mime: string; caption?: string } : null;
}

// 06/12 (vérif de ses 7 photos de 20h22) : l'album était collé en UNE image puis comparé à UNE photo de face d'avant →
// cadrages incomparables, score bloqué à 65, cercles sur sa tête et ses poings. Maintenant chaque photo de l'album est rangée
// avec SA pose et comparée à la même pose d'avant (face avec face, profil avec profil, double biceps avec double biceps).
const TG_ALBUM_KEY = 'kouider:forme:tg-album';
const POSES: BodyPhoto['pose'][] = ['face', 'profil', 'dos', 'bras', 'ventre', 'pecs', 'trois_quarts', 'biceps_face', 'biceps_dos', 'contracte'];
const POSE_FR: Record<string, string> = { face: 'de face', profil: 'de profil', dos: 'de dos', bras: 'gros plan bras', ventre: 'gros plan ventre', pecs: 'gros plan pecs', trois_quarts: '3/4', biceps_face: 'double biceps de face', biceps_dos: 'double biceps de dos', contracte: 'contracté (most muscular)' };
export async function stashTelegramAlbum(imgs: string[]): Promise<void> {
  if (imgs.length < 2) { await kvDel(TG_ALBUM_KEY).catch(() => {}); return; }
  const list = imgs.filter(b => b.length < 9_000_000).slice(0, 10);
  await kvSet(TG_ALBUM_KEY, JSON.stringify({ imgs: list, at: Date.now() }), 1800);
}
async function smallImg(b64: string, max = 640): Promise<Img> {
  try {
    const { createCanvas, loadImage } = await import('@napi-rs/canvas');
    const im = await loadImage(Buffer.from(b64, 'base64'));
    const k = Math.min(1, max / Math.max(im.width, im.height));
    const c = createCanvas(Math.round(im.width * k), Math.round(im.height * k));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return { media: 'image/jpeg', data: c.toBuffer('image/jpeg', 80).toString('base64') };
  } catch { return { media: 'image/jpeg', data: b64 }; }
}
async function albumPoses(imgs: string[]): Promise<Array<BodyPhoto['pose'] | null>> {
  const small = await Promise.all(imgs.map(b => smallImg(b)));
  const content = [...small.flatMap((im, i) => [{ type: 'text' as const, text: `Photo ${i + 1} :` }, imgBlock(im)]),
    { type: 'text' as const, text: `Pour CHAQUE photo, sa pose parmi : face (debout de face, bras relâchés), profil (vrai profil), dos (de dos relâché), trois_quarts, biceps_face (double biceps de face), biceps_dos (double biceps de dos), contracte (most muscular / tout contracté), bras, ventre, pecs (gros plans). "aucune" si ce n'est pas une photo de son corps. Réponds UNIQUEMENT en JSON : [{"n":1,"pose":"face"}, …]` }];
  const ask = (model: string) => createAnthropic().messages.create({ model, max_tokens: 400, messages: [{ role: 'user', content }] }, QUALITY)
    .then(r => jsonLoose<Array<{ n?: number; pose?: string }>>(textOf(r))).catch(() => null);
  const j = (await ask('claude-haiku-5-5')) ?? (await ask('claude-sonnet-5-5')) ?? [];
  return imgs.map((_, i) => { const x = (Array.isArray(j) ? j : []).find(y => Number(y.n) === i + 1); const ps = String(x?.pose ?? ''); return ps === 'aucune' ? null : (POSES.includes(ps as BodyPhoto['pose']) ? ps as BodyPhoto['pose'] : 'face'); });
}
async function bodyAlbum(imgs: string[], o: { focus?: string; adapt?: boolean }): Promise<string> {
  const poses = await albumPoses(imgs);
  const stored: Array<{ n: number; id: string; pose: BodyPhoto['pose'] }> = [];
  for (let i = 0; i < imgs.length; i++) {
    const pose = poses[i]; if (!pose) continue;
    const ph = await addBodyPhoto('kouider', { media: 'image/jpeg', data: imgs[i]! }, pose);
    stored.push({ n: i + 1, id: ph.id, pose });
  }
  await kvDel(TG_ALBUM_KEY).catch(() => {});
  await kvDel(TG_PHOTO_KEY).catch(() => {});
  if (!stored.length) return '📸 Aucune de ces photos ne montre ton corps : rien rangé dans FORME.';
  const res: Array<{ n: number; id: string; pose: string; a: BodyAnalysis | null }> = [];
  for (let i = 0; i < stored.length; i += 3) {
    const part = await Promise.all(stored.slice(i, i + 3).map(async x => ({ ...x, a: await analyzeBodyPhoto('kouider', x.id, o.focus ?? '').catch(() => null) })));
    res.push(...part);
  }
  const ok = res.filter(r => r.a && r.a.visible !== 'non');
  const compared = ok.filter(r => r.a!.vs && (r.a!.comparable === 'oui' || r.a!.comparable === 'moyen'));
  const score = compared.length ? Math.round(compared.reduce((t, r) => t + r.a!.score, 0) / compared.length) : null;
  const photos = await readPhotos('kouider');
  const dOf = (id: string | null) => { const d = photos.find(p => p.id === id)?.date; return d ? `${d.slice(8)}/${d.slice(5, 7)}` : ''; };
  // Photos entourées : d'abord les vraies comparaisons (même pose), 4 au plus
  const order = [...compared, ...ok.filter(r => !compared.includes(r))].slice(0, 4);
  const urls = (await Promise.all(order.map(r => annotatePhoto('kouider', r.id).then(u => u ? { u, r } : null).catch(() => null)))).filter(Boolean) as Array<{ u: string; r: typeof ok[number] }>;
  let session = '';
  if (o.adapt !== false && ok.length) {
    const obs = ok.map(r => `${POSE_FR[r.pose]} : ${r.a!.summary} Zones : ${r.a!.zones.map(z => `${z.label} (${z.trend})`).join(', ')}.`).join('\n');
    const r = await adaptNextSession('kouider', { focus: o.focus ?? '', observations: obs }).catch(e => ({ date: '', text: `(séance non modifiée : ${e instanceof Error ? e.message : e})` }));
    session = r.date ? `\n\n🏋️ SÉANCE DU ${r.date} REFAITE (programme, agenda et app FORME mis à jour) :\n${r.text}` : `\n\n${r.text}`;
  }
  return [
    `📸 ${stored.length} photos rangées dans FORME, chacune avec SA pose et comparée à la MÊME pose d'avant (jamais une pose avec une autre).`,
    score != null ? `Score de progression : ${score}/100 (moyenne des ${compared.length} pose(s) vraiment comparable(s) : ${compared.map(r => POSE_FR[r.pose]).join(', ')}).` : 'Pas de score cette fois : aucune pose n\'a de photo d\'avant prise dans des conditions comparables (c\'est le point de départ pour ces poses).',
    ...res.map(r => {
      if (!r.a) return `Photo ${r.n} (${POSE_FR[r.pose]}) : analyse impossible (cerveau saturé), photo gardée.`;
      if (r.a.visible === 'non') return `Photo ${r.n} (${POSE_FR[r.pose]}) : corps pas assez visible, pas jugé.`;
      const head = r.a.vs ? `comparée au ${dOf(r.a.vs)} (${r.a.comparable === 'oui' ? 'mêmes conditions' : r.a.comparable === 'moyen' ? 'conditions un peu différentes : prudence' : 'pas comparable : point actuel seulement'})` : 'première photo de cette pose = point de départ';
      return `Photo ${r.n} — ${POSE_FR[r.pose]}, ${head} :\n${r.a.seen ? `Ce que je vois : ${r.a.seen}\n` : ''}${r.a.summary}\n${r.a.zones.map((z, i) => `  ${i + 1}. ${z.label} — ${z.trend} : ${z.note}`).join('\n')}`;
    }),
    `CONSEILS :\n${[...new Set(ok.flatMap(r => r.a!.advice))].slice(0, 5).map(x => `• ${x}`).join('\n')}`,
    'RÈGLE : ne dis RIEN qui ne soit pas écrit ci-dessus (pas de « ventre plat » ni « abdos qui se dessinent » si ce n\'est pas dans l\'analyse).',
    session,
    urls.length ? `\nRecopie TEL QUEL à la fin de ta réponse (photos entourées, elles partiront en images) :\n${urls.map(x => `![${POSE_FR[x.r.pose]}](${x.u})`).join('\n')}` : '',
  ].filter(Boolean).join('\n');
}

/** Photo de lui envoyée à Dzaryx : stockée, analysée (avant / maintenant), séance de demain refaite partout, photo entourée. */
export async function bodyFromTelegram(o: { focus?: string; pose?: string; adapt?: boolean }): Promise<string> {
  const album = await kvGet(TG_ALBUM_KEY).catch(() => null);
  if (album) { const al = JSON.parse(album) as { imgs: string[] }; if (al.imgs?.length > 1) return await bodyAlbum(al.imgs, o); }
  const raw = await kvGet(TG_PHOTO_KEY);
  if (!raw) return '❌ Je n\'ai pas de photo récente (30 min max) : renvoie-moi ta photo.';
  const stash = JSON.parse(raw) as { b64: string; mime: string; photoId?: string; pose?: string };
  // 13/11 : gros plan d'une partie (bras pour les veines, ventre, pecs) = sa propre « pose » → comparé au gros plan d'avant, pas au corps entier
  const guess = /veine|bras|biceps|avant-bras|triceps/i.test(o.focus ?? '') ? 'bras' : /ventre|abdo|poign[ée]es? d'amour|c[ôo]t[ée]s?/i.test(o.focus ?? '') ? 'ventre' : /pecs?|pectoraux|poitrine/i.test(o.focus ?? '') ? 'pecs' : /\bdos\b/i.test(o.focus ?? '') ? 'dos' : 'face';
  const pose = (POSES.includes(String(o.pose) as BodyPhoto['pose']) ? o.pose : guess) as BodyPhoto['pose'];
  // 05/11 : la photo était effacée AVANT l'analyse → l'analyse plante, le 2e essai disait « pas de photo récente ».
  // Maintenant : rangée une seule fois dans FORME, et gardée 30 min tant que l'analyse n'a pas réussi.
  const ph = stash.photoId ? { id: stash.photoId } : await addBodyPhoto('kouider', { media: (/png|webp/.test(stash.mime) ? stash.mime : 'image/jpeg') as Img['media'], data: stash.b64 }, pose);
  if (!stash.photoId) await kvSet(TG_PHOTO_KEY, JSON.stringify({ ...stash, photoId: ph.id }), 1800);
  let a: BodyAnalysis;
  try { a = await analyzeBodyPhoto('kouider', ph.id, o.focus ?? ''); }
  catch (e) { return `📸 Photo rangée dans FORME, mais l'analyse n'a pas marché (${e instanceof Error ? e.message : e}). La photo reste gardée : rappelle l'outil dans quelques minutes, sans redemander la photo. Dis-le-lui honnêtement et n'invente AUCUNE analyse de son physique.`; }
  await kvDel(TG_PHOTO_KEY);
  if (a.visible === 'non') return `📸 Photo rangée dans FORME, mais je ne peux PAS analyser ton corps dessus : ${a.seen || 'le corps n\'est pas visible'}.\n${a.summary}\nPour une vraie analyse : torse nu (ou t-shirt moulant), de face, bras le long du corps, bonne lumière, toujours au même endroit. Ta séance n'a pas été modifiée. (Dis-le-lui honnêtement, n'invente aucune zone ni conseil sur son physique.)`;
  const url = await annotatePhoto('kouider', ph.id).catch(() => null);
  let session = '';
  if (o.adapt !== false) {
    const r = await adaptNextSession('kouider', { focus: o.focus ?? '', observations: `${a.summary} Zones : ${a.zones.map(z => `${z.label} (${z.trend})`).join(', ')}.` }).catch(e => ({ date: '', text: `(séance non modifiée : ${e instanceof Error ? e.message : e})` }));
    session = r.date ? `\n\n🏋️ SÉANCE DU ${r.date} REFAITE (programme, agenda et app FORME mis à jour) :\n${r.text}` : `\n\n${r.text}`;
  }
  return [
    `📸 Photo enregistrée dans FORME (${pose}) et analysée${a.vs ? ' — comparée à la précédente' : ''}. Score de progression : ${a.score}/100.`,
    a.seen ? `Ce que je vois : ${a.seen}${a.visible === 'partiel' ? ' (corps seulement en partie visible : je ne juge que ce qui se voit)' : ''}` : '',
    a.summary,
    `ZONES (numéros sur la photo) :\n${a.zones.map((z, i) => `${i + 1}. ${z.label} — ${z.trend} : ${z.note}`).join('\n')}`,
    `CONSEILS :\n${a.advice.map(x => `• ${x}`).join('\n')}`,
    session,
    url ? `\nRecopie TEL QUEL à la fin de ta réponse (c'est la photo entourée, elle partira en image) : ![Avant / maintenant](${url})` : '',
  ].filter(Boolean).join('\n');
}

/** Bilan à montrer au médecin (suivi du traitement) : poids, doses, injections, effets, mensurations. */
export async function doctorReport(uid: Uid): Promise<string> {
  const [p, days] = await Promise.all([getFormeProfile(uid), readDays(uid)]);
  const e = Object.entries(days).sort(([a], [b]) => a.localeCompare(b));
  const w = e.filter(([, d]) => d.weight);
  const inj = e.filter(([, d]) => d.injection);
  const sides = e.flatMap(([date, d]) => (d.sides ?? []).map(s => `${date} : ${s.what} (${['léger', 'moyen', 'fort'][s.level - 1]})`));
  const m = e.filter(([, d]) => d.measures?.taille);
  const t = formeTargets(p);
  const weeks = w.length >= 2 ? (Date.parse(w[w.length - 1]![0]) - Date.parse(w[0]![0])) / 604_800_000 : 0;
  return [
    `BILAN DE SUIVI — ${p.name || ''} — ${localNow().date}`,
    `Taille ${p.heightCm} cm · âge ${p.age} ans · objectif ${p.targetKg} kg`,
    w.length ? `Poids : ${w[0]![1].weight} kg (${w[0]![0]}) → ${w[w.length - 1]![1].weight} kg (${w[w.length - 1]![0]})${weeks >= 1 ? ` · ${((w[0]![1].weight! - w[w.length - 1]![1].weight!) / weeks).toFixed(2)} kg/semaine` : ''} · IMC ${(w[w.length - 1]![1].weight! / (p.heightCm / 100) ** 2).toFixed(1)}` : 'Poids : pas encore de pesée notée',
    m.length ? `Tour de taille : ${m[0]![1].measures!.taille} cm → ${m[m.length - 1]![1].measures!.taille} cm` : '',
    p.wegovy.on ? `Traitement : dose actuelle ${p.wegovy.dose || '?'} ; paliers : ${(p.wegovy.doses ?? []).map(x => `${x.dose} (${x.date})`).join(' → ') || '—'}` : '',
    p.wegovy.on ? `Injections notées : ${inj.length}${inj.length ? ` (dernière le ${inj[inj.length - 1]![0]})` : ''}` : '',
    `Effets ressentis (30 derniers) : ${sides.slice(-30).join(' ; ') || 'aucun noté'}`,
    `Apports visés : ${t.kcal} kcal/j, ${t.p} g de protéines/j · activité : ${p.sessionsPerWeek} séances/semaine`,
    'Généré par l\'app FORME (données notées par le patient).',
  ].filter(Boolean).join('\n');
}

// ── Traduction à la volée (mode arabe) : tout texte français encore à l'écran → arabe littéraire, mis en cache ──
const TR_KEY = 'forme:tr:ar';
let trMem: Record<string, string> | null = null;
export async function translateAr(texts: string[]): Promise<Record<string, string>> {
  trMem ??= await readJson<Record<string, string>>(TR_KEY, {});
  const want = [...new Set(texts.map(t => String(t).trim()).filter(t => t.length >= 2 && t.length <= 600))].slice(0, 80);
  const out: Record<string, string> = {};
  const todo = want.filter(t => { const h = trMem![t]; if (h) out[t] = h; return !h; });
  for (let i = 0; i < todo.length; i += 40) {
    const part = todo.slice(i, i + 40);
    try {
      const res = await createAnthropic().messages.create({ model: 'claude-haiku-5-5', max_tokens: 6000,
        system: 'Traduis ces textes d\'une application de sport (séances, exercices, machines de salle, suivi du corps) du français vers l\'ARABE LITTÉRAIRE MODERNE (فصحى), simple et naturel ; l\'utilisatrice est une femme (féminin). Garde tels quels : emojis, nombres, unités (kg, g, kcal, cm, min, €, mg), noms de marques et de magasins (Colruyt, Delhaize, Aldi, Lidl, Boni, Wegovy, Dzaryx, Basic-Fit), les marqueurs comme « · ». On te donne une liste numérotée : réponds UNIQUEMENT par un objet JSON {"ar": ["traduction 1", "traduction 2", …]} avec EXACTEMENT le même nombre d\'éléments, dans le même ordre.',
        messages: [{ role: 'user', content: JSON.stringify(part) }] });
      const arr = jsonOf<{ ar?: unknown[] }>(textOf(res)).ar ?? [];
      if (arr.length === part.length) part.forEach((t, k) => { const v = arr[k]; if (typeof v === 'string' && v.trim()) { out[t] = v; trMem![t] = v; } });
    } catch { /* on réessaiera au prochain affichage */ }
  }
  if (todo.length) {
    const keys = Object.keys(trMem);
    if (keys.length > 6000) for (const k of keys.slice(0, keys.length - 6000)) delete trMem[k];
    await kvSet(TR_KEY, JSON.stringify(trMem)).catch(() => {});
  }
  return out;
}

// ── Coach sport à qui poser une question (technique, machine, douleur, récup) ──
export async function askFormeCoach(question: string, uid: Uid = 'kouider', mode = ''): Promise<string> {
  const p = await getFormeProfile(uid);
  let ctx = await formeText(uid);
  if (p.goal === 'muscle') { const bp = await import('./forme-food.js').then(m => m.bulkPlan(uid)).catch(() => null); if (bp) ctx += `\nPLAN PRISE DE MASSE : ${bp.kcal} kcal/jour (dépense ${bp.tdee} + ${bp.surplus}), protéines ${bp.prot} g, +${bp.kgWeek} kg/semaine visé, ${bp.weightKg} → ${bp.targetKg} kg.`; }
  // 16/12 : pour Kouider, « Demande à Dzaryx » = son coach santé complet (montre, sommeil, séances, repas, sèche, dossier) — avant,
  // il ne voyait pas la montre et refusait toute question de nourriture alors que le compteur Repas est dans l'app.
  if (uid === 'kouider') {
    const [live, snap, dossier] = await Promise.all([
      import('./forme-brain.js').then(m => m.formeLiveContext()).catch(() => ''),
      import('./forme-cut.js').then(m => m.formeSnapshot()).catch(() => ''),
      import('./health-advisor.js').then(m => m.isHealthQuestion(question) ? m.healthDossier() : '').catch(() => ''),
    ]);
    const { FORME_STYLE } = await import('./forme-brain.js');
    const r = await createAnthropic().messages.create({ model: 'claude-sonnet-5-5', max_tokens: 900,
      system: `Tu es Dzaryx, le coach santé et sport personnel de Kouider, dans son app FORME. Tu as sous les yeux ses vraies données.\n${FORME_STYLE}\n- Réponds D'ABORD à sa question en une phrase, puis relie à SES chiffres (2 ou 3, pas plus), puis UNE action pour aujourd'hui.\n- Donnée « pas reçue » ou partielle : dis-le, ne la devine pas.\n- Nourriture : seulement des idées simples, halal, qui tiennent dans ses calories restantes ; jamais manger moins que sa cible ; une seule dose de whey à la fois ; après 21 h, on ne rattrape pas les protéines du jour, on prépare demain.\n- Donne l'heure exacte quand tu parles du coucher. Ton calme et juste : pas d'exagération (« détruit tes gains », « ton corps mange ton muscle »), une cause n'est dite certaine que si ses chiffres la montrent.\n- Son traitement est privé : tiens-en compte pour les interactions, mais écris seulement « ton traitement », jamais son nom ni sa dose.\n- Douleur, malaise, essoufflement, symptôme qui dure → médecin ; urgence → 112. Jamais de diagnostic.`,
      messages: [{ role: 'user', content: `${[live, snap, dossier ? `DOSSIER SANTÉ :\n${dossier}` : '', ctx].filter(Boolean).join('\n\n')}\n\nQUESTION DE KOUIDER : ${question.slice(0, 800)}` }] }, QUALITY);
    return textOf(r).trim();
  }
  const res = await createAnthropic().messages.create({ model: 'claude-sonnet-5-5', max_tokens: 900,
    system: `Tu es le coach SPORT FORME de ${p.name || 'cette personne'} (musculation, cardio, technique, récupération, salle), qui vit à Bruxelles. ${p.goal === 'muscle' ? 'Son objectif : PRENDRE DU MUSCLE (prise de masse, surplus calorique) — tu peux conseiller sur l\'alimentation pour la prise de masse (assez de calories et de protéines, aliments halal simples), jamais de régime restrictif.' : 'Tu ne donnes AUCUN conseil de régime / recettes : si on t\'en demande, renvoie vers l\'onglet Repas (photo du plat).'}\nRéponds simplement, concret, chaleureux, ${mode ? '20' : '8'} lignes max. Questions médicales (dose, effets graves : douleur au ventre forte et persistante, vomissements répétés, malaise) → son médecin ou le 112 en urgence.${p.lang === 'ar' ? ' Réponds en arabe littéraire.' : ' Réponds en français.'}`,
    messages: [{ role: 'user', content: `${ctx}\n\nQUESTION : ${question.slice(0, 800)}` }] }, QUALITY);
  return textOf(res).trim();
}

// ── Vue d'ensemble pour l'app ────────────────────────────────────────────────
/** Une « dose » qui parle de comprimés / demis = Liberté, jamais une injection Wegovy. */
export const INJ_NOT_WEGOVY = /comprim|cachet|\bdemis?\b|m[ée]doc/i;
const SITES = ['ventre gauche', 'ventre droit', 'cuisse gauche', 'cuisse droite', 'bras gauche', 'bras droit'];

export function nextInjection(p: FormeProfile, days: Record<string, FormeDay>) {
  if (!p.wegovy.on) return null;
  const today = localNow().date;
  const last = Object.entries(days).filter(([, d]) => d.injection).sort(([a], [b]) => a.localeCompare(b)).pop();
  let next = today;
  for (let i = 0; i < 8; i++) { const d = addDays(today, i); if (new Date(`${d}T12:00:00Z`).getUTCDay() === p.wegovy.day) { next = d; break; } }
  if (last && last[0] === next) next = addDays(next, 7);
  const lastSite = last?.[1].injection?.site;
  const site = SITES[(SITES.indexOf(lastSite ?? '') + 1) % SITES.length]!;
  return { date: next, hour: p.wegovy.hour, inDays: Math.round((Date.parse(next) - Date.parse(today)) / 86_400_000), site, last: last ? { date: last[0], site: lastSite ?? '' } : null };
}

export async function formeOverview(uid: Uid = 'kouider') {
  const today = localNow().date;
  const [p, days, photos, femmeInvite, amiInvite] = await Promise.all([getFormeProfile(uid), readDays(uid), readPhotos(uid), uid === 'kouider' ? inviteActive('femme') : Promise.resolve(false), uid === 'kouider' ? inviteActive('ami') : Promise.resolve(false)]);
  const day = days[today] ?? emptyDay();
  // Journée très active (montre) : la cible de base compte déjà une activité normale (~400 kcal) → on rend la moitié
  // du surplus, plafonné à +300 kcal, en glucides (énergie pour la séance)
  const t00 = formeTargets(p);
  // 03/12 audit : le tableau de bord montrait 2 770 kcal (calcul « prise de masse » du profil) alors que le compteur Repas
  // visait 2 040 (sèche, déficit 500). UNE seule vérité : l'objectif du compteur (dépense réelle − déficit, ou + surplus).
  const fb = await import('./forme-food.js').then(m => m.foodBudget(uid, today)).catch(() => null);
  const t0 = fb ? { ...t00, kcal: fb.target, f: Math.round(fb.target * 0.27 / 9), c: Math.max(60, Math.round((fb.target - t00.p * 4 - Math.round(fb.target * 0.27 / 9) * 9) / 4)) } : t00;
  // la dépense réelle (montre) est déjà dans l'objectif du compteur → pas de bonus en plus
  const bonusKcal = fb ? 0 : Math.min(300, Math.max(0, Math.round(((day.activeKcal ?? 0) - 400) * 0.5 / 10) * 10));
  const t = bonusKcal ? { ...t0, kcal: t0.kcal + bonusKcal, c: t0.c + Math.round(bonusKcal / 4), bonusKcal, activeKcal: day.activeKcal } : t0;
  const weights = Object.entries(days).filter(([, d]) => d.weight).map(([date, d]) => ({ date, kg: d.weight! })).sort((a, b) => a.date.localeCompare(b.date));
  const measures = Object.entries(days).filter(([, d]) => d.measures && Object.keys(d.measures).length).map(([date, d]) => ({ date, ...d.measures })).sort((a, b) => a.date.localeCompare(b.date));
  const injections = Object.entries(days).filter(([, d]) => d.injection).map(([date, d]) => ({ date, ...d.injection! })).sort((a, b) => a.date.localeCompare(b.date)).slice(-12);
  const sides = Object.entries(days).flatMap(([date, d]) => (d.sides ?? []).map(s => ({ date, ...s }))).sort((a, b) => b.at - a.at).slice(0, 15);
  // Série = jours de suivi d'affilée (poids, séance, pas, photo) — plus de repas depuis le 31/10
  let streak = 0;
  for (let i = 0; i < 200; i++) { const d = days[addDays(today, -i)]; if (d && (d.weight || d.workout || d.steps || d.injection)) streak++; else if (i > 0) break; }
  // 16/11 : la nuit et les pas de la montre / du téléphone sont dans health:daily (pas dans le jour FORME) → graphiques FORME vides
  const health = uid === 'kouider' ? await readJson<Array<{ date: string; sleep_h?: number; steps?: number }>>('health:daily', []) : [];
  const hOf = (d: string) => health.find(x => x.date === d);
  const week7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map(d => ({ date: d, sleep: days[d]?.sleep ?? hOf(d)?.sleep_h ?? null, steps: days[d]?.steps ?? hOf(d)?.steps ?? null, workout: !!days[d]?.workout }));
  const shown = photos.slice(-24);
  const urls = await signedPhotoUrls(shown).catch(() => ({} as Record<string, string>));
  const lastPhoto = photos[photos.length - 1];
  const photoDue = !lastPhoto || (Date.parse(today) - Date.parse(lastPhoto.date)) / 86_400_000 >= p.photoEveryDays;
  // Perte trop rapide (> 1,2 %/semaine sur 3 semaines) = risque de perdre du muscle → alerte douce
  // 09/11 : même rythme que l'onglet Sèche (tendance lissée) — avant, « 1re pesée − dernière » sur 21 j donnait 2 kg/sem ici et 1,17 là-bas.
  const pace = await import('./forme-cut.js').then(m => m.weightPace(weights, today, p.weightKg)).catch(() => null);
  const w21 = weights.filter(w => w.date >= addDays(today, -21));
  const ratePerWeek = pace?.rateWeek ?? (w21.length >= 2 ? (w21[0]!.kg - w21[w21.length - 1]!.kg) / Math.max(1, (Date.parse(w21[w21.length - 1]!.date) - Date.parse(w21[0]!.date)) / 604_800_000) : null);
  const curW = weights[weights.length - 1]?.kg ?? p.weightKg;
  const badges = [
    { id: 'start', label: 'Premier pas', emoji: '🚀', ok: p.onboarded },
    { id: 'streak7', label: '7 jours de suivi', emoji: '🔥', ok: streak >= 7 },
    { id: 'workout', label: 'Séance de la semaine', emoji: '🏋️', ok: week7.some(d => d.workout) },
    { id: 'photo', label: 'Avant / après', emoji: '📸', ok: photos.length >= 2 },
    { id: 'kg2', label: '−2 kg', emoji: '⚖️', ok: weights.length > 0 && weights[0]!.kg - curW >= 2 },
    { id: 'kg5', label: '−5 kg', emoji: '🏅', ok: weights.length > 0 && weights[0]!.kg - curW >= 5 },
    ...(uid === 'ami' ? [] : [{ id: 'inj4', label: '4 injections notées', emoji: '💉', ok: injections.length >= 4 }]),
  ];
  // 25/11 (Kouider : « pourquoi les protéines sont pas notées là ») : la carte Séance lisait o.eaten, jamais renvoyé → 0 g
  // pour toujours. Même source que FORME → Repas (compteur calories), objectif protéines compris.
  const food = await import('./forme-food.js').then(async m => {
    const meals = await m.mealsOf(uid, today);
    const s = meals.reduce((a, x) => ({ kcal: a.kcal + (x.kcal || 0), p: a.p + (x.p || 0), c: a.c + (x.c || 0), f: a.f + (x.f || 0) }), { kcal: 0, p: 0, c: 0, f: 0 });
    return { kcal: Math.round(s.kcal), p: Math.round(s.p), c: Math.round(s.c), f: Math.round(s.f) };
  }).catch(() => ({ kcal: 0, p: 0, c: 0, f: 0 }));
  return {
    uid, today, profile: p, targets: t, day, week7, streak, badges, eaten: food,
    weights, measures, ...(uid === 'ami' ? { injections: [], sides: [], nextInjection: null, doses: [] } : { injections, sides, nextInjection: nextInjection(p, days), doses: WEGOVY_DOSES }),
    photos: shown.map(ph => ({ ...ph, url: urls[ph.id] ?? null })).reverse(), photoDue,
    weightRate: ratePerWeek != null ? Math.round(ratePerWeek * 100) / 100 : null,
    tooFast: ratePerWeek != null && ratePerWeek > curW * 0.012,
    // Date estimée pour atteindre le poids visé, au rythme des 3 dernières semaines
    eta: ratePerWeek && ratePerWeek > 0.05 && curW > p.targetKg ? addDays(today, Math.ceil((curW - p.targetKg) / ratePerWeek * 7)) : null,
    ...(uid === 'kouider' ? { femme: { active: femmeInvite, name: (await getFormeProfile('femme')).name }, ami: { active: amiInvite, name: (await getFormeProfile('ami')).name } } : {}),
  };
}

/** Vide les caches de l'état physique (nuit, poids, montre… viennent de changer). */
export async function freshHealth(): Promise<void> {
  await Promise.all([import('./health-hub.js').then(m => m.clearHealthCache()), import('./forme-cut.js').then(m => m.clearFormeSnapshot()), import('./forme-brain.js').then(m => m.clearFormeContext())]).catch(() => {});
}
export async function logForme(kind: string, b: Record<string, unknown>, date = localNow().date, uid: Uid = 'kouider'): Promise<FormeDay> {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  let pmKept = false;
  if (uid === 'kouider' && (kind === 'water' || kind === 'water-set')) await import('./water-nudge.js').then(m => m.waterLogged()).catch(() => {});
  const d = await updateDay(uid, date, d => {
    if (kind === 'water') d.water = Math.max(0, Math.min(30, d.water + (n(b.delta) || 1)));
    else if (kind === 'water-set') d.water = Math.max(0, Math.min(30, Math.round(n(b.glasses))));
    else if (kind === 'weight' && n(b.kg) > 30) {
      // 21/11 : une pesée de l'après-midi/soir n'écrase plus celle du matin (la seule qui compte)
      const kg = Math.round(n(b.kg) * 10) / 10, now = localNow();
      const pm = date === now.date && now.hhmm >= '12:00' && b.force !== true;
      if (pm && d.weight && (!d.weightAt || d.weightAt < '12:00')) { d.weightPm = kg; pmKept = true; }
      else { d.weight = kg; d.weightAt = date === now.date ? now.hhmm : undefined; }
    }
    else if (kind === 'weight-del') delete d.weight;   // 17/11 : pesée tapée par erreur → supprimée
    else if (kind === 'meal') d.meals[String(b.key)] = !!b.eaten;
    else if (kind === 'food') d.extra.push({ name: String(b.name ?? 'Aliment').slice(0, 60), kcal: Math.round(n(b.kcal)), p: Math.round(n(b.p)), c: Math.round(n(b.c)), f: Math.round(n(b.f)), at: Date.now(), src: String(b.src ?? 'manuel').slice(0, 20) });
    else if (kind === 'food-del') d.extra.splice(n(b.index), 1);
    else if (kind === 'protein') d.extra.push({ name: String(b.name ?? 'Protéines').slice(0, 60), kcal: Math.round(n(b.p) * 4.5), p: Math.round(n(b.p)), c: 0, f: 0, at: Date.now(), src: 'rapide' });
    else if (kind === 'measures') d.measures = { ...(d.measures ?? {}), ...Object.fromEntries(Object.entries(b.measures as Record<string, unknown> ?? {}).filter(([k, v]) => ['taille', 'hanches', 'poitrine', 'bras', 'cuisse', 'cou'].includes(k) && n(v) > 10).map(([k, v]) => [k, n(v)])) };
    // 23/11 : composition corporelle (balance impédance de la salle) — % de gras / muscle / eau
    else if (kind === 'compo' && n(b.fat) > 3 && n(b.fat) < 60) d.compo = { fat: Math.round(n(b.fat) * 10) / 10, ...(n(b.muscle) > 20 && n(b.muscle) < 95 ? { muscle: Math.round(n(b.muscle) * 10) / 10 } : {}), ...(n(b.water) > 30 && n(b.water) < 80 ? { water: Math.round(n(b.water) * 10) / 10 } : {}), ...(/^\d{2}:\d{2}$/.test(String(b.at ?? '')) ? { at: String(b.at) } : {}) };
    else if (kind === 'compo-del') delete d.compo;
    // 11/12 : le 30/10 et le 02/11, des prises Liberté (« 0.5 comprimé », « 6 demi ») avaient été notées comme injections Wegovy
    else if (kind === 'injection' && uid !== 'ami' && !INJ_NOT_WEGOVY.test(String(b.dose ?? ''))) d.injection = { at: Date.now(), site: String(b.site ?? '').slice(0, 30), ...(b.dose ? { dose: String(b.dose).slice(0, 20) } : {}) };
    else if (kind === 'injection-del') delete d.injection;
    else if (kind === 'side') (d.sides ??= []).push({ what: String(b.what ?? '').slice(0, 40), level: Math.min(3, Math.max(1, n(b.level) || 1)), at: Date.now() });
    else if (kind === 'sleep' && n(b.hours) > 0) d.sleep = Math.min(14, Math.round(n(b.hours) * 4) / 4);
    else if (kind === 'steps' && n(b.steps) >= 0) d.steps = Math.min(80000, Math.round(n(b.steps)));
    else if (kind === 'workout') d.workout = { session: n(b.session), label: String(b.label ?? '').slice(0, 40), sets: (Array.isArray(b.sets) ? b.sets as WorkoutLog['sets'] : []).slice(0, 80).map(s => ({ ex: String(s.ex), ...(n(s.kg) > 0 ? { kg: n(s.kg) } : {}), ...(n(s.reps) > 0 ? { reps: n(s.reps) } : {}) })), ...(n(b.durationMin) > 0 ? { durationMin: n(b.durationMin) } : {}), ...(n(b.rpe) > 0 ? { rpe: n(b.rpe) } : {}), at: Date.now() };
  });
  // 07/11 : une pesée oubliée notée après coup ne remplace pas le poids actuel s'il y a une pesée plus récente
  if (kind === 'weight' && n(b.kg) > 30 && !pmKept) {
    const later = Object.entries(await readDays(uid).catch(() => ({} as Record<string, FormeDay>))).some(([k, x]) => k > date && x.weight);
    if (!later) await setFormeProfile({ weightKg: Math.round(n(b.kg) * 10) / 10 }, uid).catch(() => {});
  }
  // 17/11 : pesée supprimée → le poids actuel redevient la dernière pesée qui reste
  if (kind === 'weight-del') {
    const last = Object.entries(await readDays(uid).catch(() => ({} as Record<string, FormeDay>))).filter(([, x]) => x.weight).sort(([a], [z]) => a.localeCompare(z)).pop();
    if (last) await setFormeProfile({ weightKg: last[1].weight! }, uid).catch(() => {});
  }
  // 07/11 Kouider : « si j'oublie de noter, je le rajoute plus tard et c'est enregistré partout » → sommeil / pas d'un jour
  // aussi dans health:daily (coach sommeil, bilans, objectif lisent la montre d'abord) : sa correction l'emporte.
  if (uid === 'kouider' && ((kind === 'sleep' && n(b.hours) > 0) || (kind === 'steps' && n(b.steps) >= 0))) {
    const all = JSON.parse((await kvGet('health:daily').catch(() => null)) ?? '[]') as Array<Record<string, unknown> & { date: string }>;
    let h = all.find(x => x.date === date); if (!h) { h = { date }; all.push(h); }
    if (kind === 'sleep') { h['sleep_h'] = d.sleep; h['sleep_src'] = 'manuel'; } else h['steps'] = d.steps;
    all.sort((a, z) => a.date.localeCompare(z.date));
    await kvSet('health:daily', JSON.stringify(all.slice(-120))).catch(() => {});
  }
  // 16/12 : ce qu'il vient de noter est connu tout de suite par l'onglet Santé ET par Dzaryx (avant : jusqu'à 10 min de retard)
  if (uid === 'kouider') await freshHealth();
  return d;
}

// ── Ce que Dzaryx sait (dossier : chat, appels, message du matin) ───────────
export async function formeText(uid: Uid = 'kouider'): Promise<string> {
  // 31/10 : FORME = SPORT seulement (Kouider : « enlève tout ce qui concerne la nourriture ») → plus de repas, kcal, eau ni courses ici.
  const [p, days, photos, machines] = await Promise.all([getFormeProfile(uid), readDays(uid), readPhotos(uid), machineHistory(uid)]);
  const who = uid === 'kouider' ? 'Kouider' : p.name || 'sa femme';
  if (!p.onboarded && !Object.keys(days).length) return uid === 'kouider' ? 'APP FORME (sport) : pas encore configurée — propose-lui d\'ouvrir la page FORME de l\'app.' : '';
  const today = localNow().date;
  const lastDays = Array.from({ length: 7 }, (_, i) => addDays(today, -i)).map(d => {
    const x = days[d]; if (!x) return null;
    const bits = [x.weight ? `${x.weight} kg` : '', x.injection ? `💉 injection (${x.injection.site}${x.injection.dose ? `, ${x.injection.dose}` : ''})` : '', x.workout ? `séance ${x.workout.label}` : '', x.sleep ? `sommeil ${x.sleep} h` : '', x.steps != null ? `${x.steps} pas` : '', x.sides?.length ? `effets : ${x.sides.map(s => `${s.what} ${s.level}/3`).join(', ')}` : ''].filter(Boolean);
    return bits.length ? `- ${d} : ${bits.join(', ')}` : null;
  }).filter(Boolean);
  const weights = Object.entries(days).filter(([, d]) => d.weight).sort(([a], [b]) => a.localeCompare(b));
  const inj = nextInjection(p, days);
  const lastA = [...photos].reverse().find(ph => ph.analysis);
  const lines = [
    uid === 'kouider'
      ? 'APP FORME (son app SPORT : séances, bibliothèque d\'exercices, scan des machines de la salle, photos du corps — page FORME de l\'app Dzaryx et appli à part). Il y a aussi ses MENUS de la semaine et sa LISTE DE COURSES (onglet Repas, Menus ; actions menu / courses) et le COMPTEUR CALORIES (onglet Repas : photo du plat → kcal/protéines, objectif déficit selon sa montre). Outil `forme` pour lire/noter.'
      : uid === 'ami' ? `SUIVI FORME DE ${who.toUpperCase()} (objectif : ${({ perte: 'perdre du gras', muscle: 'prendre du muscle (prise de masse)', recompo: 'perdre du gras et prendre du muscle' } as Record<string, string>)[p.goal]}) :` : `SUIVI FORME DE ${who.toUpperCase()} (elle a accepté de le partager avec Dzaryx ; reste discret et bienveillant, n'en parle qu'à Kouider ou à elle) :`,
    `Objectif : ${p.goal} · ${weights.length ? `${weights[0]![1].weight} kg au départ → ${weights[weights.length - 1]![1].weight} kg aujourd'hui` : `${p.weightKg} kg`} → visé ${p.targetKg} kg.`,
    p.wegovy.on ? `TRAITEMENT WEGOVY (privé ; jamais de conseil de dose → médecin) : ${p.wegovy.dose ? `dose actuelle ${p.wegovy.dose}, ` : ''}injection le ${['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][p.wegovy.day]} ${p.wegovy.hour}${inj ? `, prochaine ${inj.inDays === 0 ? "AUJOURD'HUI" : `dans ${inj.inDays} j`} (site conseillé : ${inj.site})` : ''}.` : '',
    lastDays.length ? `7 DERNIERS JOURS :\n${lastDays.join('\n')}` : '',
    lastA?.analysis ? `DERNIÈRE ANALYSE PHOTO (${lastA.date}) : ${lastA.analysis.summary} À travailler : ${lastA.analysis.focus.join(', ')}.` : '',
    machines.length ? `Machines scannées récemment : ${machines.slice(0, 5).map(m => `${m.machine} (${m.date})`).join(', ')}.` : '',
    p.reminders.length ? `Rappels perso : ${p.reminders.map(x => `${x.label} ${x.time}`).join(', ')}.` : '',
    `Photos de suivi : ${photos.length}${photos.length ? `, dernière le ${photos[photos.length - 1]!.date}` : ''} (rappel tous les ${p.photoEveryDays} j).`,
  ];
  let out = lines.filter(Boolean).join('\n');
  if (uid === 'kouider') {
    // 10/11 : ces 4 lectures se faisaient l'une après l'autre (≈2,2 s avant chaque réponse) → en parallèle.
    const [ft, gt, rt, fp] = await Promise.all([
      import('./forme-food.js').then(m => m.foodText()).catch(() => ''),
      import('./forme-goals.js').then(m => m.goalsText('kouider')).catch(() => ''),
      import('./forme-runs.js').then(m => m.runText('kouider')).catch(() => ''),
      getFormeProfile('femme').catch(() => null),
    ]);
    out += `\n${ft}`;
    if (gt) out += `\n${gt}`;
    if (rt) out += `\n${rt}`;
    if (fp?.onboarded && fp.shareWithDzaryx) out += `\n${await formeText('femme')}`;
  }
  return out;
}

// ── SCAN DE MACHINE (Kouider 31/10, « je prends une machine en photo → il me dit les exercices en image + un lien vidéo ») ──
// Une photo (machine, banc, poulie, haltères…) → la vision (gratuite par défaut, cf. anthropic-compat) reconnaît l'appareil et
// choisit dans la bibliothèque (free-exercise-db : photos + muscles) les exercices faisables dessus. Lien YouTube = recherche.
export interface MachineEx { id: string | null; name: string; muscles: string[]; tip: string; img: string[]; video: string }
export interface MachineScan { id: string; at: number; date: string; machine: string; what: string; setup: string; exercises: MachineEx[]; thumb?: string; rid?: string }
const MACH_K = (uid: Uid) => `${uid}:forme:machines`;
export async function machineHistory(uid: Uid): Promise<MachineScan[]> { return readJson<MachineScan[]>(MACH_K(uid), []); }
const ytSearch = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${q} technique musculation`)}`;

// 04/12 Kouider (Supine Press) : « il reste chargé et il le trouve pas » — le serveur avait reconnu la machine 5 fois, mais la
// réponse ne revenait pas au téléphone. Chaque photo a un rid : un 2e essai ou l'app qui « vient chercher » reçoit le scan déjà fait.
export async function scanByRid(uid: Uid, rid: string): Promise<MachineScan | null> { return (await machineHistory(uid)).find(h => h.rid === rid) ?? null; }
export async function scanMachine(uid: Uid, img: Img, thumb?: string, rid?: string): Promise<MachineScan> {
  rid = rid && /^[a-z0-9]{6,24}$/i.test(rid) ? rid : undefined;
  if (rid) { const done = await scanByRid(uid, rid); if (done) return done; }
  const { exerciseLibrary } = await import('./exercise-lib.js');
  const { vision, jsonOf } = await import('./media-util.js');
  const lib = await exerciseLibrary();
  const gym = lib.filter(e => e.cat === 'strength' || e.cat === 'powerlifting' || e.cat === 'stretching' || e.cat === 'cardio');
  const ids = gym.map(e => e.id).join(' ');
  const lang = (await getFormeProfile(uid)).lang;
  const raw = await vision([{ base64: img.data, mime: img.media }], `Voici une photo prise à la salle de sport (une machine, une poulie, un banc, des haltères, une barre, un appareil de cardio…).
1) Lis d'abord ce qui est ÉCRIT sur l'appareil (autocollant, plaque : ex. « SUPINE PRESS », « CHEST PRESS », marque) et sers-t'en. Reconnais l'appareil (nom courant en salle${lang === 'ar' ? ', en arabe' : ' en français'}).
2) Choisis de 4 à 8 exercices qu'on peut faire DESSUS (ou avec), du plus classique au plus avancé. Pour chacun, prends l'identifiant EXACT le plus proche dans cette liste (même mouvement, même matériel), ou null s'il n'y en a pas :
${ids}
Tutoie (« règle », « place-toi »). Réponds UNIQUEMENT en JSON : {"machine":"nom de l'appareil","what":"à quoi il sert en 1 phrase","setup":"comment le régler / se placer en 1-2 phrases (siège, coussins, poids, prise)","exercises":[{"id":"Identifiant_Exact ou null","name":"nom ${lang === 'ar' ? 'en arabe' : 'en français'} comme on le dit en salle","muscles":["muscles principaux${lang === 'ar' ? ' en arabe' : ' en français'}"],"tip":"le conseil clé en 1 phrase"}]}
Si la photo ne montre aucun matériel de sport : {"machine":"","what":"pas de matériel de sport visible","setup":"","exercises":[]}`, { maxTokens: 1500, fast: true });
  const j = jsonOf<{ machine?: string; what?: string; setup?: string; exercises?: Array<{ id?: string | null; name?: string; muscles?: string[]; tip?: string }> }>(raw);
  if (!j) throw new Error('Je n\'ai pas réussi à lire la photo — réessaie de plus près, avec toute la machine dans le cadre.');
  const byId = new Map(lib.map(e => [e.id, e]));
  const exercises: MachineEx[] = (j.exercises ?? []).slice(0, 8).map(x => {
    const e = x.id ? byId.get(String(x.id)) : undefined;
    const name = String(x.name || e?.fr || '').slice(0, 80);
    return { id: e?.id ?? null, name, muscles: (x.muscles ?? []).map(String).slice(0, 4), tip: String(x.tip ?? '').slice(0, 220), img: e?.img ?? [], video: ytSearch(e?.name ?? name) };
  }).filter(x => x.name);
  const scan: MachineScan = { id: Math.random().toString(36).slice(2, 10), at: Date.now(), date: localNow().date, machine: String(j.machine ?? '').slice(0, 80), what: String(j.what ?? '').slice(0, 240), setup: String(j.setup ?? '').slice(0, 400), exercises, thumb: thumb && thumb.length < 60_000 ? thumb : undefined, ...(rid ? { rid } : {}) };
  if (scan.machine && exercises.length) {
    const hist = await machineHistory(uid);
    await kvSet(MACH_K(uid), JSON.stringify([scan, ...hist.filter(h => h.machine.toLowerCase() !== scan.machine.toLowerCase())].slice(0, 30)));
  }
  return scan;
}
export async function deleteMachine(uid: Uid, id: string): Promise<MachineScan[]> {
  const hist = (await machineHistory(uid)).filter(h => h.id !== id);
  await kvSet(MACH_K(uid), JSON.stringify(hist));
  return hist;
}

// ── Historique / progrès par exercice de la bibliothèque (onglets « Historique » et « Progrès » de la fiche) ──
export interface ExSet { at: number; date: string; kg?: number; reps?: number; fb?: 'easy' | 'ok' | 'hard' | 'tech'; tech?: boolean }
const EXLOG_K = (uid: Uid) => `${uid}:forme:exlog`;
export async function readExLog(uid: Uid): Promise<Record<string, ExSet[]>> { return readJson<Record<string, ExSet[]>>(EXLOG_K(uid), {}); }
export async function exHistory(uid: Uid, id: string): Promise<ExSet[]> { return (await readExLog(uid))[id] ?? []; }
export async function addExSet(uid: Uid, id: string, kg?: number, reps?: number): Promise<ExSet[]> {
  const all = await readExLog(uid);
  const row: ExSet = { at: Date.now(), date: localNow().date, ...(kg && kg > 0 ? { kg: Math.round(kg * 10) / 10 } : {}), ...(reps && reps > 0 ? { reps: Math.round(reps) } : {}) };
  all[id] = [...(all[id] ?? []), row].slice(-300);
  await kvSet(EXLOG_K(uid), JSON.stringify(all));
  return all[id]!;
}
export async function delExSet(uid: Uid, id: string, at: number): Promise<ExSet[]> {
  const all = await readExLog(uid);
  all[id] = (all[id] ?? []).filter(x => x.at !== at);
  await kvSet(EXLOG_K(uid), JSON.stringify(all));
  return all[id]!;
}

/** 10/11 — corrige un ancien poids mal noté dans l'historique d'un exercice de la bibliothèque (voir fixSportKg). */
export async function fixExKg(uid: Uid, id: string, kg: number, o: { date?: string; day?: string }): Promise<import('./sport-coach.js').KgFix> {
  const { fixKgIn } = await import('./sport-coach.js');
  const all = await readExLog(uid);
  const r = fixKgIn(all[id] ?? [], kg, o);
  if (r.fixed) await kvSet(EXLOG_K(uid), JSON.stringify(all));
  return r;
}
/** Plusieurs séries d'un coup (fin de séance) → historique de chaque exercice de la bibliothèque. */
export async function addExSets(uid: Uid, sets: Array<{ id: string; kg?: number; reps?: number; fb?: ExSet['fb']; tech?: boolean }>, onDate?: string): Promise<number> {
  const all = await readExLog(uid);
  const date = onDate && /^\d{4}-\d{2}-\d{2}$/.test(onDate) ? onDate : localNow().date; let n = 0; const t = Date.now();
  for (const x of sets.slice(0, 120)) {
    if (!x.id) continue;
    const row: ExSet = { at: t + n, date, ...(x.kg && x.kg > 0 ? { kg: Math.round(x.kg * 10) / 10 } : {}), ...(x.reps && x.reps > 0 ? { reps: Math.round(x.reps) } : {}), ...(x.fb && ['easy', 'ok', 'hard', 'tech'].includes(x.fb) ? { fb: x.fb } : {}), ...(x.tech === true ? { tech: true } : {}) };
    all[x.id] = [...(all[x.id] ?? []), row].slice(-300); n++;
  }
  await kvSet(EXLOG_K(uid), JSON.stringify(all));
  return n;
}
/** Dernière séance notée pour chaque exercice (colonne « Précédent » des routines). */
export async function exLast(uid: Uid, ids: string[]): Promise<Record<string, ExSet[]>> {
  const all = await readExLog(uid); const out: Record<string, ExSet[]> = {};
  for (const id of ids) { const l = all[id] ?? []; const d = l[l.length - 1]?.date; if (d) out[id] = l.filter(x => x.date === d); }
  return out;
}

// ── MES ROUTINES (façon Hevy) : séances perso composées depuis la bibliothèque ──
export interface RoutineEx { id: string; name: string; img: string[]; sets: number; reps: string; rest: number }
export interface Routine { id: string; name: string; at: number; exercises: RoutineEx[] }
const ROUT_K = (uid: Uid) => `${uid}:forme:routines`;
export async function routines(uid: Uid): Promise<Routine[]> { return readJson<Routine[]>(ROUT_K(uid), []); }
export async function saveRoutine(uid: Uid, r: Partial<Routine> & { name: string; exercises: RoutineEx[] }): Promise<Routine[]> {
  const list = await routines(uid);
  const clean: Routine = { id: r.id && /^[\w-]{4,20}$/.test(r.id) ? r.id : Math.random().toString(36).slice(2, 10), name: String(r.name).slice(0, 60), at: Date.now(),
    exercises: r.exercises.slice(0, 20).map(e => ({ id: String(e.id).slice(0, 100), name: String(e.name).slice(0, 80), img: (e.img ?? []).slice(0, 2).map(String), sets: Math.min(10, Math.max(1, Number(e.sets) || 3)), reps: String(e.reps || '10').slice(0, 10), rest: Math.min(600, Math.max(15, Number(e.rest) || 90)) })) };
  const next = [clean, ...list.filter(x => x.id !== clean.id)].slice(0, 30);
  await kvSet(ROUT_K(uid), JSON.stringify(next));
  return next;
}
export async function deleteRoutine(uid: Uid, id: string): Promise<Routine[]> {
  const next = (await routines(uid)).filter(x => x.id !== id);
  await kvSet(ROUT_K(uid), JSON.stringify(next));
  return next;
}

// ── Exercices favoris (le petit marque-page de la vidéo) ──
const EXFAV_K = (uid: Uid) => `${uid}:forme:exfav`;
export async function exFavs(uid: Uid): Promise<string[]> { return readJson<string[]>(EXFAV_K(uid), []); }
export async function toggleExFav(uid: Uid, id: string, on: boolean): Promise<string[]> {
  const cur = (await exFavs(uid)).filter(x => x !== id);
  const next = on ? [id, ...cur].slice(0, 200) : cur;
  await kvSet(EXFAV_K(uid), JSON.stringify(next));
  return next;
}

// ── Notifications (push de l'appli FORME de chacun ; Kouider : aussi l'app Dzaryx) ──
export async function storeFormeSub(sub: PushSubscription, uid: Uid = 'kouider') { await kvSet(SUB_K(uid), JSON.stringify(sub)); }

const MSG = {
  fr: {
    custom: ['⏰ Rappel', (t: string) => t],
    inj: ['💉 Wegovy ce soir', (site: string) => `C'est le jour de ton injection. Site conseillé : ${site}. Note-la dans FORME une fois faite.`],
    weigh: ['⚖️ Pesée du matin', () => 'À jeun, après les toilettes : 10 secondes et c\'est noté.'],
    lunch: ['🍽️ Ton déjeuner', (t: string) => `${t} — petites bouchées, arrête-toi dès que tu n'as plus faim.`],
    dinner: ['🍽️ Ce soir', (t: string) => `${t}. Coche-le dans FORME quand c'est mangé.`],
    water: ['💧 Bois un verre', (n: string) => `Tu es à ${n} verres — l'eau aide contre la nausée et la fatigue.`],
    photo: ['📸 Photo de suivi', () => 'Même endroit, même lumière : face, profil et dos. L\'app te montre ce qui a changé.'],
  },
  ar: {
    custom: ['⏰ تذكير', (t: string) => t],
    inj: ['💉 موعد حقنة ويغوفي', (site: string) => `اليوم موعد حقنتك. الموضع المقترح: ${site}. سجّليها في التطبيق بعد أخذها.`],
    weigh: ['⚖️ وزن الصباح', () => 'على الريق وبعد دخول الحمّام: عشر ثوانٍ فقط.'],
    lunch: ['🍽️ غداؤك', (t: string) => `${t} — لقيمات صغيرة، وتوقّفي عند الشعور بالشبع.`],
    dinner: ['🍽️ عشاء الليلة', (t: string) => `${t}. ضعي علامة في التطبيق بعد الأكل.`],
    water: ['💧 اشربي كوب ماء', (n: string) => `وصلتِ إلى ${n} أكواب — الماء يخفّف الغثيان والتعب.`],
    photo: ['📸 صورة المتابعة', () => 'نفس المكان ونفس الإضاءة: من الأمام والجانب والخلف.'],
  },
} as const;

/** Notification directe sur le téléphone (appli FORME), même fermée — ex. invitation à jouer. */
export async function pushForme(uid: Uid, title: string, body: string, url: string, type = 'forme'): Promise<boolean> {
  const sub = await readJson<PushSubscription | null>(SUB_K(uid), null);
  if (!sub) return false;
  await sendWebPush(sub, title, body, { url, type }, { urgency: 'high', TTL: 600 }).catch(() => {});
  return true;
}

async function notify(uid: Uid, what: keyof typeof MSG.fr, arg: string, date = localNow().date, tag = ''): Promise<boolean> {
  if (await kvGet(SENT_K(uid, what + tag, date))) return false;
  await kvSet(SENT_K(uid, what + tag, date), '1', 2 * 86_400);
  const lang = (await getFormeProfile(uid)).lang;
  const [title, body] = [MSG[lang][what][0], (MSG[lang][what][1] as (a: string) => string)(arg)];
  const sub = await readJson<PushSubscription | null>(SUB_K(uid), null);
  if (sub) await sendWebPush(sub, title, body, { url: 'https://kouider213.github.io/ibrahim/forme/', type: 'forme' }).catch(() => {});
  if (uid === 'kouider') {
    emitProactive(`${title} — ${body}`, 'reminder', undefined, 'kouider', 'sport', true);
    if ((await getFormeProfile(uid)).notif.telegram !== false) await queueTelegramMessage(`${title}\n${body}`).catch(() => {});
  }
  return true;
}

// ── 11/12 Kouider (« perfectionne ma sèche ») : tour de taille du dimanche + faim selon le jour Wegovy ──
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Évolution du tour de taille (cm), en une phrase. '' si aucune mesure. */
export async function waistTrendLine(uid: Uid = 'kouider'): Promise<string> {
  const w = Object.entries(await readDays(uid)).filter(([, d]) => d.measures?.taille).sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({ date, cm: d.measures!.taille! }));
  if (!w.length) return '';
  if (w.length === 1) return 'Première mesure : on compare dimanche prochain.';
  const last = w[w.length - 1]!, prev = w[w.length - 2]!, first = w[0]!;
  const diff = Math.round((last.cm - prev.cm) * 10) / 10, tot = Math.round((last.cm - first.cm) * 10) / 10;
  const since = w.length > 2 ? ` (${tot > 0 ? '+' : ''}${tot} cm depuis le ${ddmm(first.date)})` : '';
  if (diff < 0) return `${diff} cm depuis le ${ddmm(prev.date)}${since} : c'est du gras de ventre en moins, même si la balance bouge peu.`;
  if (diff === 0) return `Pareil que le ${ddmm(prev.date)}${since} : normal sur une semaine, on juge sur 3 semaines.`;
  return `+${diff} cm depuis le ${ddmm(prev.date)}${since} : mesure toujours au nombril, le matin à jeun, ventre relâché. On juge sur 3 semaines.`;
}
/** « taille 91 », « tour de taille : 90,5 cm », « mon ventre fait 91 cm » → cm, sinon null. */
export function parseWaist(raw: string): number | null {
  const t = raw.replace(/\s+/g, ' ').trim();
  const m = /^(?:mon |ma )?(?:tour de (?:taille|ventre)|taille|ventre)(?: (?:fait|est de|est à|=))?\s*[:=]?\s*(\d{2,3}(?:[.,]\d)?)\s*(?:cm|centim[eè]tres?)?\s*[.!]?$/i.exec(t);
  if (!m) return null;
  const cm = Number(m[1]!.replace(',', '.'));
  return cm >= 50 && cm <= 160 ? cm : null;
}
/** Jours après l'injection (J+0 = jour de l'injection) pour une date : injections notées, sinon le jour prévu du profil (supposé). */
function injOffset(date: string, injDates: string[], wday: number): { j: number; sure: boolean } {
  const lastInj = injDates.filter(d => d <= date).pop();
  if (lastInj) { const j = Math.round((Date.parse(date) - Date.parse(lastInj)) / 86_400_000); if (j <= 7) return { j: Math.min(j, 6), sure: true }; }
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return { j: (wd - wday + 7) % 7, sure: false };
}
/** Faim / écarts selon le jour après l'injection, sur ses vrais repas des 8 dernières semaines. */
export async function injectionHunger(uid: Uid = 'kouider') {
  const p = await getFormeProfile(uid);
  if (!p.wegovy.on) return null;
  const days = await readDays(uid);
  const injDates = Object.entries(days).filter(([, d]) => d.injection).map(([d]) => d).sort();
  const ff = await import('./forme-food.js');
  const today = localNow().date;
  const rows: Array<{ j: number; kcal: number; ecart: boolean; sure: boolean }> = [];
  for (let i = 1; i <= 56; i++) {
    const date = addDays(today, -i);
    const meals = await ff.mealsOf(uid, date);
    if (meals.length < 2) continue;   // journée pas assez notée
    const txt = meals.map(m => `${m.title} ${m.items.map(x => x.name).join(' ')}`).join(' ').toLowerCase();
    const o = injOffset(date, injDates, p.wegovy.day);
    rows.push({ j: o.j, kcal: meals.reduce((a, m) => a + m.kcal, 0), ecart: ff.ECART_RE.test(txt), sure: o.sure });
  }
  const byDay = Array.from({ length: 7 }, (_, j) => {
    const r = rows.filter(x => x.j === j);
    return { j, days: r.length, kcal: r.length ? Math.round(r.reduce((a, x) => a + x.kcal, 0) / r.length) : 0, ecart: r.length ? Math.round(100 * r.filter(x => x.ecart).length / r.length) : 0 };
  });
  const ok = byDay.filter(x => x.days >= 2);
  const avg = ok.length ? ok.reduce((a, x) => a + x.kcal, 0) / ok.length : 0;
  // jours « faim » = au-dessus de la moyenne de 10 % en kcal OU écarts plus fréquents que d'habitude
  const avgE = ok.length ? ok.reduce((a, x) => a + x.ecart, 0) / ok.length : 0;
  const hungry = ok.filter(x => x.days >= 3 && (x.kcal > avg * 1.15 || x.ecart >= avgE + 25)).sort((a, b) => b.kcal - a.kcal).slice(0, 2).map(x => x.j);
  const logged = injDates.filter(d => d >= addDays(today, -56)).length;
  const assumed = rows.some(x => !x.sure);
  const label = (j: number) => j === 0 ? 'le jour de l\'injection' : `J+${j}`;
  const line = !ok.length ? '' : hungry.length
    ? `Faim selon le jour Wegovy (${rows.length} jours de repas${assumed ? `, injection supposée le ${['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][p.wegovy.day]} quand elle n'est pas notée` : ''}) : il mange le plus ${hungry.map(label).join(' et ')} (${hungry.map(j => `${byDay[j]!.kcal} kcal, écarts ${byDay[j]!.ecart} %`).join(' ; ')}) contre ${Math.round(avg)} kcal en moyenne.`
    : `Faim selon le jour Wegovy : pas de jour qui ressort (${rows.length} jours de repas).`;
  return { byDay, hungry, line, logged, assumed, today: injOffset(today, injDates, p.wegovy.day).j };
}
/** Ligne pour le message du réveil : aujourd'hui = un de ses jours de faim ? '' sinon. */
export async function hungerDayHint(uid: Uid = 'kouider'): Promise<string> {
  const h = await injectionHunger(uid).catch(() => null);
  if (!h || !h.hungry.includes(h.today)) return '';
  return `WEGOVY / FAIM : aujourd'hui = J+${h.today} après son injection, un de SES jours où il mange le plus (${h.byDay[h.today]!.kcal} kcal en moyenne, écarts ${h.byDay[h.today]!.ecart} % de ces jours). Préviens-le en une phrase : petit-déj solide en protéines (whey + œufs) et protéines à chaque repas aujourd'hui, ça coupe la faim. Jamais de conseil de dose.`;
}

/** Toutes les 15 min, 7h-22h, pour chacun : injection, pesée, photo, rappels perso. Une seule fois par jour pour chaque. */
export async function jobFormeReminders(): Promise<string> {
  const out: string[] = [];
  for (const uid of UIDS) {
    const p = await getFormeProfile(uid);
    if (!p.onboarded) continue;
    const { date, hhmm } = localNow();
    const days = await readDays(uid);
    const d = days[date] ?? emptyDay();
    const sent: string[] = [];
    const at = (h: string) => hhmm >= h;
    const inj = nextInjection(p, days);
    // 11/12 : Kouider → boutons « Faite / Pas cette semaine » (1 seule injection notée en 7 semaines avec le simple rappel texte)
    if (uid === 'kouider' && p.notif.injection && inj?.inDays === 0 && !d.injection && at(p.wegovy.hour) && !(await kvGet(SENT_K(uid, 'inj', date)))) {
      await kvSet(SENT_K(uid, 'inj', date), '1', 2 * 86_400);
      await askInjection(p, inj.site, date).catch(e => console.warn('[forme] inj :', e));
      sent.push('injection');
    }
    else if (uid !== 'kouider' && p.notif.injection && inj?.inDays === 0 && !d.injection && at(p.wegovy.hour) && await notify(uid, 'inj', inj.site)) sent.push('injection');
    // Le lendemain matin, pas notée → on redemande une fois (il a pu la faire sans cliquer)
    const yest = addDays(date, -1);
    if (uid === 'kouider' && p.wegovy.on && p.notif.injection && new Date(`${yest}T12:00:00Z`).getUTCDay() === p.wegovy.day && !days[yest]?.injection && !d.injection
      && at('09:00') && !at('12:00') && await kvGet(SENT_K(uid, 'inj', yest)) && !(await kvGet(SENT_K(uid, 'inj-late', date)))) {
      await kvSet(SENT_K(uid, 'inj-late', date), '1', 2 * 86_400);
      await askInjection(p, inj?.site ?? SITES[0]!, yest, true).catch(e => console.warn('[forme] inj-late :', e));
      sent.push('injection (rappel)');
    }
    // 11/12 : tour de taille le dimanche matin (la mesure la plus fiable en sèche) si aucune depuis 6 jours
    const wdNow = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (uid === 'kouider' && wdNow === 0 && at('08:30') && !at('12:00') && ![0, 1, 2, 3, 4, 5].some(i => days[addDays(date, -i)]?.measures?.taille)
      && !(await kvGet(SENT_K(uid, 'waist', date)))) {
      await kvSet(SENT_K(uid, 'waist', date), '1', 2 * 86_400);
      const w = await waistTrendLine(uid);
      await queueTelegramMessage(`📏 Tour de taille du dimanche (10 secondes)\nMètre ruban au niveau du NOMBRIL, à jeun, ventre relâché (ne rentre pas le ventre).\nRéponds juste « taille 91 » et c'est noté dans FORME.${w ? `\nDernière fois : ${w}` : ''}`).catch(() => {});
      sent.push('tour de taille');
    }
    if (p.notif.weigh && at('07:30') && !at('10:00') && !d.weight && (p.weighDaily || new Date(`${date}T12:00:00Z`).getUTCDay() === 1) && await notify(uid, 'weigh', '')) sent.push('pesée');
    // 31/10 : plus de rappels repas / eau (FORME = sport seulement)
    const photos = await readPhotos(uid);
    const last = photos[photos.length - 1];
    // 17/12 : envoyée TOUS les matins dès que la photo avait du retard → 2 fois par semaine maximum (lundi et jeudi, ses jours off)
    if (p.notif.photo && at('09:00') && [1, 4].includes(new Date(`${date}T12:00:00Z`).getUTCDay()) && (!last || (Date.parse(date) - Date.parse(last.date)) / 86_400_000 >= p.photoEveryDays) && await notify(uid, 'photo', '')) sent.push('photo');
    // Rappels perso (vitamine D, médicament…) : à l'heure dite, les jours choisis
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    for (const rm of p.reminders) if (rm.days.includes(wd) && at(rm.time) && hhmm < `${String(Math.min(23, Number(rm.time.slice(0, 2)) + 2)).padStart(2, '0')}${rm.time.slice(2)}` && await notify(uid, 'custom', rm.label, date, rm.id)) sent.push(rm.label);
    if (sent.length) out.push(`${uid}: ${sent.join(', ')}`);
  }
  return out.join(' · ') || 'rien';
}

const otherSide = (s: string) => /gauche/.test(s) ? s.replace('gauche', s.startsWith('cuisse') ? 'droite' : 'droit') : s.replace(/droite?/, 'gauche');
/** Lit une réponse à un rappel. ctx = blocs [..] devant son message (dernières notifications), pending = un rappel attend sa réponse. */
export function parseInjection(msg: string, ctx: string, pending: boolean): { site: string; yesterday: boolean } | null {
  const t = msg.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").trim();
  if (!t || t.length > 120 || /\?/.test(t)) return null;
  const m = /\b(ventre|cuisse|bras)\s+(?:a\s+)?(gauche|droite?)\b/.exec(t), site = m ? `${m[1]} ${m[2]!.startsWith('g') ? 'gauche' : m[1] === 'cuisse' ? 'droite' : 'droit'}` : '';
  const inj = /\b(injection|piqure|pique)\b/.test(t), asked = /injection|ventre gauche\/droit/i.test(ctx), yesterday = /\bhier\b/.test(t);
  if (/\b(pas|jamais|plus|oubli\w*|demain|vais|dois|faut|rappelle|quand|mal|douleur)\b/.test(t) || /\bdemis?\b|comprim/.test(t)) return null;
  const done = /\b(fait|faite|faites|c'est bon|notee?)\b/.test(t);
  if (inj && (done || site)) return { site, yesterday };
  if (!asked && !pending) return null;
  if (site && t.replace(m![0], '').replace(/\b(a|au|sur|dans|le|la|cote|oui|faite?|fait|je|l'ai|c'est|elle|est|hier|soir|du)\b|[^a-z]/g, '') === '') return { site, yesterday };
  // Simple « oui » : seulement si c'est bien la question posée juste avant
  if (asked && /n'est pas not[ée]e/i.test(ctx) && /^(oui|ouais|ok|yes)?[ ,]*(elle est|c'est|je l'ai|je l ai)?[ ,]*(faite?|bon)?\b[ !.]*(hier( soir)?)?[ !.]*$/.test(t) && (done || (ctx.match(/\?/g) ?? []).length === 1)) return { site: '', yesterday: true };
  return null;
}
/** Réponse à un rappel → notée par le code, jamais seulement « dite » notée. */
export async function injectionSaid(msg: string, raw: string): Promise<string | null> {
  if (msg.length > 120) return null;
  const { date, hhmm } = localNow(), yest = addDays(date, -1), days = await readDays('kouider');
  const askedOn = (await kvGet(SENT_K('kouider', 'inj', date))) ? date : (await kvGet(SENT_K('kouider', 'inj', yest))) ? yest : null;
  const open = !!askedOn && !days[askedOn]?.injection?.site && !(askedOn === yest && days[date]?.injection?.site);   // pas notée, ou notée sans endroit
  const p = parseInjection(msg, raw.slice(0, Math.max(0, raw.length - msg.length)), open);
  if (!p) return null;
  const prof = await getFormeProfile('kouider'); if (!prof.wegovy.on) return null;
  const day = p.yesterday || hhmm < '04:00' ? yest : askedOn && open ? askedOn : date, had = days[day]?.injection;
  if (had && (!p.site || had.site === p.site)) return `Déjà notée : injection du ${ddmm(day)}${had.site ? `, ${had.site}` : ''}. Rien ajouté.`;
  await logForme('injection', { site: p.site, ...(prof.wegovy.dose ? { dose: prof.wegovy.dose } : {}) }, day);
  return p.site ? `✅ Injection notée : ${p.site}, le ${ddmm(day)}. La prochaine est dans 7 jours.` : `✅ Injection du ${ddmm(day)} notée. C'était où ? Ventre, cuisse ou bras, et quel côté.`;
}

async function askInjection(p: FormeProfile, site: string, date: string, late = false): Promise<void> {
  const { createDecision } = await import('./conscience.js');
  const h = await injectionHunger('kouider').catch(() => null);
  const title = late
    ? `💉 Ton injection Wegovy d'hier soir (${ddmm(date)}) n'est pas notée. Tu l'as faite ?`
    : `💉 Wegovy ce soir. Site conseillé : ${site}.${p.wegovy.dose ? ` Dose : ${p.wegovy.dose}.` : ''}\nUn clic une fois faite : je vois ensuite quels jours ta faim revient.${h?.hungry.length ? `\n(${h.line})` : ''}`;
  await createDecision(title, [
    { label: `✅ Faite (${site})`, tool: 'forme', input: { action: 'log', kind: 'injection', site, ...(p.wegovy.dose ? { dose: p.wegovy.dose } : {}), ...(late ? { date } : {}) } },
    { label: `✅ Faite (${otherSide(site)})`, tool: 'forme', input: { action: 'log', kind: 'injection', site: otherSide(site), ...(p.wegovy.dose ? { dose: p.wegovy.dose } : {}), ...(late ? { date } : {}) } },
    { label: '📍 Faite, autre endroit', say: 'Dis-moi où (ventre gauche/droit, cuisse, bras) et je la note.' },
    { label: '⏭️ Pas cette semaine', say: 'D\'accord, rien de noté. Si ton médecin a changé le jour ou la dose, dis-le-moi.' },
  ]);
}

/** Dimanche 19h : avant, bilan nutrition + semaine de repas. 31/10 : nutrition retirée de FORME → plus rien ici
 * (le bilan sport du dimanche, c'est sport-weekly à 20h). Gardé pour ne pas casser le planning. */
export async function jobFormeWeekly(): Promise<void> {
  // 02/11 : suivi automatique des OBJECTIFS (avance / retard → ajuste séance + déficit, prévient Kouider)
  await import('./forme-goals.js').then(m => m.goalsWeekly('kouider')).catch(e => console.warn('[forme-goals] hebdo :', e));
}

// ── Outil Dzaryx `forme` (Kouider seulement : son suivi à lui) ───────────────
export async function formeTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input.action ?? 'status');
  if (a === 'status') return await formeText('kouider');
  if (a === 'log') {
    const kind = String(input.kind ?? '');
    if (!['weight', 'weight-del', 'injection', 'injection-del', 'side', 'measures', 'compo', 'compo-del'].includes(kind)) return 'kind invalide (weight, weight-del, injection, injection-del, side, measures, compo, compo-del) — FORME ne suit plus la nourriture';
    if (kind === 'injection' && INJ_NOT_WEGOVY.test(String(input.dose ?? ''))) return '❌ Pas noté : des comprimés / demis, ce n\'est PAS une injection Wegovy. C\'est le suivi privé (outil liberte, action prise).';
    if (kind === 'compo' && !(Number(input.fat) > 3 && Number(input.fat) < 60)) return 'compo : il faut fat (% de masse grasse lu sur la capture, ex. 19).';
    // 17/11 : « je me suis trompé, c'est 76,9 » → kind weight + kg (même date = remplace) ; date YYYY-MM-DD pour un autre jour ; weight-del = supprimer
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? '')) ? String(input.date) : undefined;
    const day = await logForme(kind, input, date);
    const kg = Math.round(Number(input.kg) * 10) / 10;
    if (kind === 'weight' && day.weightPm === kg && day.weight !== kg)
      return `✅ Pesée du soir ${kg} kg notée à part. Ta pesée du matin (${day.weight} kg) reste la référence : 1 à 2 kg de plus le soir, c'est normal (eau, repas, sel). Si c'était une CORRECTION de la pesée du matin, refais avec force: true.`;
    if (kind === 'compo') {
      // 29/11 : la capture de la balance de la salle affiche aussi le POIDS — le 23/11 seul le % de gras était gardé, pas la pesée
      // (dernière pesée 17/11 → la sèche ne pouvait plus se régler). Poids lu → pesée du jour si aucune n'est notée.
      const capKg = Math.round(Number(input.kg) * 10) / 10;
      if (capKg >= 40 && capKg <= 200 && !day.weight) await logForme('weight', { kg: capKg }, date).catch(() => null);
      const c = await import('./forme-cut.js').then(m => { m.clearFormeSnapshot(); return m.compoTrend('kouider'); }).catch(() => null);
      return `✅ Composition du ${date ?? 'jour'} notée dans FORME (onglet Sèche) : gras ${day.compo?.fat} %${day.compo?.muscle ? `, « muscle » ${day.compo.muscle} %` : ''}${day.compo?.water ? `, eau ${day.compo.water} %` : ''}.${c?.line ? ` ${c.line}` : ''} Rappel à lui dire en une phrase : ces balances varient de 3-5 points selon l'eau → même machine, le matin à jeun avant la séance, 1 fois/semaine ; on juge la courbe, pas un chiffre. Le « % muscle » de ces balances = tout sauf le gras (muscle + eau + organes), pas du vrai muscle.`;
    }
    if (kind === 'compo-del') return `✅ Mesure de composition du ${date ?? 'jour'} supprimée.`;
    if (kind === 'injection') return `✅ Injection Wegovy notée dans FORME (${date ?? "aujourd'hui"}${day.injection?.site ? `, ${day.injection.site}` : ''}). Prochaine dans 7 jours.`;
    if (kind === 'injection-del') return `✅ Injection du ${date ?? 'jour'} supprimée dans FORME.`;
    if (kind === 'measures' && day.measures?.taille) { const w = await waistTrendLine('kouider'); return `✅ Tour de taille ${day.measures.taille} cm noté dans FORME (onglet Sèche).${w ? ` ${w}` : ''}`; }
    return kind === 'weight-del' ? `✅ Pesée du ${date ?? "jour"} supprimée dans FORME.` : kind === 'weight' ? `✅ Poids ${input.kg} kg noté dans FORME pour le ${date ?? "jour"} (remplace l'ancienne pesée de ce jour).` : `✅ Noté dans FORME (${kind}).`;
  }
  if (a === 'machines') {
    const h = await machineHistory('kouider');
    return h.length ? h.slice(0, 10).map(m => `${m.date} · ${m.machine} : ${m.exercises.map(e => e.name).join(', ')}`).join('\n') : 'Aucune machine scannée pour l\'instant (FORME → Scanner).';
  }
  if (a === 'ask') return await askFormeCoach(String(input.question ?? ''));
  // 23/11 : SES produits (whey, créatine…) — changement de marque, prise du complément
  if (a === 'my_product' || a === 'supp_taken') {
    const f = await import('./forme-food.js');
    if (a === 'supp_taken') { const slot = String(input.slot ?? 'creatine'); await f.takeSupp('kouider', slot, input.on !== false); return `✅ ${slot} ${input.on === false ? 'décoché' : 'coché pris aujourd\'hui'} dans FORME.`; }
    if (!input.slot && !input.brand && !input.label) return (await f.myProducts('kouider')).map(x => `• ${x.slot} : ${x.brand} — ${x.dose} ${x.unit}${x.kind === 'food' ? ` = ${x.kcal} kcal · ${x.p} g P` : ' (complément)'}`).join('\n') || 'Aucun produit.';
    return await f.setMyProduct('kouider', { slot: input.slot as string | undefined, brand: input.brand as string | undefined, label: input.label as string | undefined, dose: Number(input.dose_g ?? input.dose) || undefined, unit: input.unit as string | undefined, kcal: input.kcal as number | undefined, p: input.p as number | undefined, c: input.c as number | undefined, f: input.f as number | undefined, kind: input.product_kind as 'food' | 'supp' | undefined, remove: !!input.remove });
  }
  if (a === 'menu' || a === 'courses' || a === 'menu_new' || a === 'menu_change') {   // 31/12 : menus et courses remis à sa demande
    const M = await import('./forme-menu.js'), date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date)) ? String(input.date) : null, slot = String(input.slot ?? 'soir') as import('./forme-menu.js').Slot;
    try { return await M.menuText(a === 'courses' ? { k: 'courses' } : a === 'menu_new' ? { k: 'new' } : a === 'menu_change' ? { k: input.refuse === true ? 'refuse' : 'swap', date: date ?? localNow().date, slot } : date ? { k: 'jour', date } : { k: 'semaine' }); }
    catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
  }
  if (a === 'ramadan') {   // 30/12
    const R = await import('./ramadan.js'), v = await R.ramadanView();
    if (input.on !== undefined) return await R.setRamadan(input.on !== false && String(input.on) !== 'false');
    return `Ramadan ${v.now ? 'en cours' : `dans ${v.in} jours`} (du ${v.start} au ${v.end}, à un jour près). Séances après le ftour : ${v.on ? 'ACTIVÉ' : 'pas activé (action ramadan on=true après son oui)'}. Ftour ≈ ${v.example.iftar}, séance ≈ ${v.example.start}, 1 h max.${v.days.map(d => `\n- ${d.date} : ftour ${d.iftar}, séance ${d.start}${d.busy ? ` (pas déplacée : ${d.busy})` : ''}`).join('')}`;
  }
  if (a === 'supp_reminder') return await import('./supp-reminder.js').then(m => m.suppReminderTool(input.on));   // 18/12
  if (a === 'skin') {   // 30/12 : peau après la perte de poids
    const k = await import('./forme-skin.js'), z = String(input.zone ?? ''), mm = Number(input.mm);
    if (!z && typeof input.on === 'boolean') { await k.setMode(input.on); return input.on ? '✅ Mode peau activé : un abdo chargé dans chaque séance.' : '✅ Mode peau coupé : les abdos redeviennent un simple bonus de fin de séance.'; }
    if (z && Number.isFinite(mm) && mm > 0) { const t = await k.logPinch(z, mm); await import('./forme-cut.js').then(m => m.clearFormeSnapshot()); return t; }
    return await k.skinText();
  }
  if (a === 'food_analysis') return await import('./food-pro.js').then(m => m.foodProText('kouider'));   // 30/12
  if (a === 'whey_dose') return await import('./forme-food.js').then(m => m.wheyDose('kouider', Number(input.n ?? 1)));   // 17/12 : bouton « 1 dose de whey »
  // 🍽️ Compteur calories (31/10)
  if (a.startsWith('food') || a.startsWith('meal')) {
    const f = await import('./forme-food.js');
    if (a === 'meal_photo') return await f.mealFromTelegram(String(input.note ?? input.question ?? ''));
    if (a === 'meal_text' || a === 'meal_fix' || a === 'food_check') {
      const txt = String(input.text ?? input.question ?? '');
      // 10/12 (1lk32) : « Utilise l'outil liberte » → le cerveau a narré un faux changement d'outil sur une demi-tartine → il demande au lieu d'affirmer
      if ((await import('./liberte.js')).looksLikeMedText(txt)) return `❌ RIEN enregistré dans FORME : « ${txt.slice(0, 80)} » ressemble à ses DEMI-COMPRIMÉS (Liberté), pas à de la nourriture. Si son message parlait clairement d'une prise → note-la avec liberte (n = nombre de demis). Si c'était un repas ou si tu as un doute → pose-lui UNE question courte (« c'était à manger ou un demi-comprimé ? »). Ne lui parle JAMAIS d'outil ni de « je passe sur Liberté », et ne dis pas que c'est noté.`;
    }
    if (a === 'meal_text' && Date.now() - f.codeMeal.at < 3 * 60_000) return `${f.codeMeal.message}\n\n(DÉJÀ enregistré par le code il y a moins de 3 min — pas une 2e fois ; ne le re-note pas)`;
    if (a === 'meal_text') { const r = await f.logMealText('kouider', String(input.text ?? input.question ?? ''), undefined, undefined, { coach: false }); return `${r.message}\n\n(enregistré dans FORME et déjà envoyé sur son Telegram)${r.ask ? `\n\n[TON COMMENTAIRE DE COACH, à toi de l'écrire : ${r.ask}]` : ''}${f.dinnerNote(r.meal)}`; }
    if (a === 'wegovy_faim') { const h = await injectionHunger('kouider'); if (!h) return 'Wegovy pas activé dans FORME.'; return `${h.line || 'Pas assez de repas notés.'}\nDétail (J+0 = jour de l'injection) : ${h.byDay.filter(x => x.days).map(x => `J+${x.j} ${x.kcal} kcal / écarts ${x.ecart} % (${x.days} j)`).join(' · ')}.\nInjections notées sur 8 semaines : ${h.logged}. Jamais de conseil de dose → médecin.`; }
    if (a === 'food_cut') return await import('./forme-cut.js').then(m => m.cutText());
    if (a === 'meal_fix') return await f.fixMeal('kouider', String(input.text ?? input.question ?? ''), { date: typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : undefined });
    if (a === 'food_check') return await f.checkFood(String(input.text ?? input.question ?? ''));
    if (a === 'food_today') return `${await f.foodText()}\n${f.budgetFacts(await f.foodBudget('kouider', typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : undefined))}`;
    if (a === 'food_settings') { const c = await f.setFoodCfg({ ...(input.deficit != null ? { deficit: Number(input.deficit) } : {}), ...(input.on != null ? { on: !!input.on } : {}), ...(input.telegram != null ? { telegram: !!input.telegram } : {}) }); return `✅ Calories : ${c.on ? 'actif' : 'coupé'}, déficit visé ${c.deficit} kcal/j, messages Telegram ${c.telegram ? 'oui' : 'non'}.`; }
    if (a === 'home_burn') return (await f.deficitCheckText('kouider')) ?? 'Pas de bilan.';
    // 23/11 : pas de salle ce jour-là → la séance prévue refaite À LA MAISON avec son matériel (haltères 7 kg + planche à pompes)
    if (a === 'home_session' || a === 'home_gear') {
      const h = await import('./forme-home.js');
      if (a === 'home_gear') {
        const g = await h.setHomeGear({ ...(input.dumbbell_kg != null ? { dumbbellKg: Number(input.dumbbell_kg) } : {}), ...(input.pushup_board != null ? { pushupBoard: !!input.pushup_board } : {}), ...(typeof input.text === 'string' && input.text ? { note: String(input.text).slice(0, 200) } : {}) });
        return `✅ Matériel maison : ${g.dumbbells} haltères de ${g.dumbbellKg} kg${g.pushupBoard ? ' + planche à pompes' : ''}${g.note ? ` + ${g.note}` : ''}.`;
      }
      const d = typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : localNow().date;
      return `${h.homeSessionText(await h.homeSessionFor(d))}\n\n(Recopie la séance telle quelle.)`;
    }
    if (a === 'food_morning') return (await f.morningSleepMessage(true)) ?? 'Pas de message (cerveau indisponible).';
  }
  if (a === 'profile') {
    const patch = input as Partial<FormeProfile> & { dose?: string };
    if (patch.dose) patch.wegovy = { ...(await getFormeProfile()).wegovy, dose: patch.dose };
    // 🛑 Plancher de poids (Kouider 09/11 : « 75 kg c'est le minimum et le maximum, je veux pas perdre plus »). Au banc, le cerveau
    // acceptait « je veux descendre à 72 » et changeait l'objectif sans un mot : la règle est maintenant tenue PAR LE CODE.
    // Il reste maître de sa règle : s'il confirme clairement, le cerveau rappelle l'outil avec floor_change_confirmed: true.
    if (patch.targetKg != null) {
      const floor = Number(await kvGet('kouider:forme:floor_kg').catch(() => null)) || 75;
      const want = Number(patch.targetKg);
      if (Number.isFinite(want) && want < floor) {
        if (input['floor_change_confirmed'] !== true) return `🛑 REFUSÉ — rien n'a été changé. Kouider a lui-même fixé ${floor} kg comme poids MINIMUM (« je ne veux pas perdre plus, je veux juste me muscler, rentrer le ventre, abdos, bras, pecs »). Ne fais AUCUN plan pour descendre à ${want} kg. Rappelle-lui sa règle en une phrase, explique que sous ${floor} kg il perdrait du muscle (l'inverse de son but), et propose à la place le plan pour sécher le ventre À poids stable (maintien, protéines, abdos, charges qui montent). S'il insiste et dit clairement qu'il change sa règle, rappelle cet outil avec floor_change_confirmed: true.`;
        await kvSet('kouider:forme:floor_kg', String(want)).catch(() => {});
      }
    }
    await setFormeProfile(patch); return '✅ Profil FORME mis à jour.';
  }
  if (a === 'body_photo') return await bodyFromTelegram({ focus: input.focus ? String(input.focus) : '', pose: input.pose ? String(input.pose) : undefined, adapt: input.adapt !== false });
  if (a === 'doctor') return await doctorReport('kouider');
  if (a === 'adapt_tomorrow') {
    const r = await adaptNextSession('kouider', { focus: String(input.focus ?? input.question ?? ''), observations: input.observations ? String(input.observations) : undefined });
    return `✅ Séance du ${r.date} refaite sur mesure (agenda + app FORME mis à jour) :\n${r.text}`;
  }
  if (a === 'photos') {
    const ph = (await readPhotos()).filter(x => x.analysis).slice(-3);
    return ph.length ? ph.map(x => `${x.date} (${x.pose}) : ${x.analysis!.summary}\nConseils : ${x.analysis!.advice.join(' · ')}`).join('\n\n') : 'Aucune photo analysée pour l\'instant.';
  }
  return 'action inconnue';
}
