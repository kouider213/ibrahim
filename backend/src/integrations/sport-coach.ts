import { SESSIONS_TARGET, missIsBonus } from './session-target.js';
import { DEFAULT_MIN, DURATIONS, altsOf, applyOpts, cleanOpts, optsText, timesFor, type DayOpts } from './sport-options.js';
import { stripCtx } from './strip-ctx.js';
import { kvGet, kvSet } from './app-store.js';
import { knownExerciseId, chosenPhoto, libraryPhoto, loadPhotoIndex } from './exercise-lib.js';
import { listAgendaRange, updateAgendaEvent, deleteAgendaEvent, type AgendaEvent } from './google-calendar.js';
import { getLocation } from './location.js';
import { geocode, drive, km } from './departures.js';
import { LEG_IDS, legBlock, legWhy, pickLegDays, presence, wantsWeeklyLegs } from './forme-legs.js';
import { comebackOn, comebackText, rampDates, rampFor, rampText, type Comeback } from './forme-comeback.js';
import { getRoutineConfig, routinePausedReason, routineCalledRecently, localNow, localTs, hm, TZ, setSportTimeMove } from './morning-routine.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { callOwner, getPendingCall } from '../notifications/voice-call.js';
import { clearSportDay, checkSportDay, extraShowers, isNightTomorrow, isSportOnly, skipAgendaLine, type SkipAgendaApi, type SkipResult } from './sport-skip.js';

// COACH SPORTIF (demande de Kouider 2026-10-17) : chaque créneau sport de l'agenda FIK reçoit sa séance — PUSH DAY,
// PULL DAY, LEG DAY, CARDIO DAY… — avec les exercices, séries × répétitions, repos et la charge conseillée (progression
// d'après ses séances notées). Le programme s'adapte à l'agenda : la rotation suit les vrais créneaux, une séance ratée
// est refaite la fois suivante, un créneau raccourci (RDV qui chevauche) donne une séance plus courte.
// Rappels : au moment de partir → appel + lien Waze de la salle sur Telegram ; séance commencée et GPS loin de la salle
// → « tu as oublié le sport ? » (appel + lien Waze) ; arrivé à la salle → la séance du jour arrive sur Telegram.
// Page SPORT de l'app : mode séance (séries cochées, minuteur de repos parlé, charges pré-remplies), semaine, progrès.
// Programme adapté au dos (règles du coach dans life-coach.ts) : rien de lourd sur la colonne.

const STATE_KEY = 'kouider:sport:state';
const LOG_KEY = 'kouider:sport:log';
const MARK = '\n\n— Routine —\n';
const GYM_RADIUS_KM = 0.4;

export type Muscle = 'pecs' | 'dos' | 'epaules' | 'bras' | 'jambes' | 'abdos' | 'cardio';
export type SessionType = 'push' | 'pull' | 'legs' | 'cardio' | 'upper' | 'core';
export const ROTATION: SessionType[] = ['push', 'pull', 'legs', 'cardio', 'upper', 'core'];

export interface Exercise {
  id: string; name: string; muscle: Muscle; sets: number; reps: string; rest: number;   // reps : « 8-10 », « 40 s », « 10/côté »
  tip: string; alt: string[]; step?: number;                                           // step : kg ajoutés quand tout est réussi
  optional?: boolean;                                                                  // 02/12 : complément (abdos/biceps de fin) → il choisit de le faire ou pas
  skin?: boolean;                                                                      // 30/12 : abdo chargé du mode peau → sa place est gardée dans le temps de la séance
  link?: boolean;                                                                      // 31/12 : enchaîné avec le suivant, sans repos entre les deux (repos après le 2e)
}

const ex = (id: string, name: string, muscle: Muscle, sets: number, reps: string, rest: number, tip: string, alt: string[], step?: number): Exercise =>
  ({ id, name, muscle, sets, reps, rest, tip, alt, ...(step ? { step } : {}) });

export const SESSIONS: Record<SessionType, { label: string; emoji: string; focus: string; muscles: Muscle[]; warmup: string; exercises: Exercise[] }> = {
  push: {
    label: 'PUSH DAY', emoji: '💥', focus: 'Pecs · épaules · triceps', muscles: ['pecs', 'epaules', 'bras'],
    warmup: '8 min vélo facile + rotations d\'épaules + 2 séries légères au premier exercice',
    exercises: [
      ex('db_bench', 'Développé couché haltères', 'pecs', 4, '8-10', 90, 'Omoplates serrées, pieds au sol, descends lentement (3 s).', ['Développé machine convergente', 'Pompes'], 2),
      ex('incline_press', 'Développé incliné machine', 'pecs', 3, '10-12', 75, 'Dossier à 30°, ne verrouille pas les coudes.', ['Développé incliné haltères', 'Pompes pieds surélevés'], 2.5),
      ex('shoulder_press', 'Développé épaules assis (machine, dos calé)', 'epaules', 3, '10-12', 75, 'Dos bien collé au dossier, pas de cambrure.', ['Développé haltères assis avec dossier'], 2.5),
      ex('lateral_raise', 'Élévations latérales haltères', 'epaules', 3, '12-15', 60, 'Coudes légèrement fléchis, monte jusqu\'aux épaules, pas plus.', ['Élévations latérales poulie'], 1),
      ex('pec_deck', 'Pec deck / écarté poulie', 'pecs', 3, '12-15', 60, 'Serre 1 s en fin de mouvement.', ['Écarté haltères sur banc'], 2.5),
      ex('triceps_rope', 'Extension triceps poulie corde', 'bras', 3, '12-15', 60, 'Coudes collés au corps, écarte la corde en bas.', ['Dips machine assistée', 'Extension haltère au-dessus de la tête'], 2.5),
      ex('plank', 'Gainage planche', 'abdos', 3, '40 s', 45, 'Fessiers serrés, nombril rentré, dos plat.', ['Planche sur les genoux']),
    ],
  },
  pull: {
    label: 'PULL DAY', emoji: '🧲', focus: 'Dos · biceps', muscles: ['dos', 'bras'],
    warmup: '8 min rameur facile + tirages élastique / poulie légère',
    exercises: [
      ex('lat_pulldown', 'Tirage vertical poitrine', 'dos', 4, '8-10', 90, 'Tire vers le haut de la poitrine, buste légèrement incliné, pas d\'élan.', ['Tractions assistées (machine)'], 2.5),
      ex('seated_row', 'Rowing assis poulie (buste droit)', 'dos', 3, '10-12', 75, 'Dos droit, ramène les coudes en arrière, ne te balance pas.', ['Rowing machine poitrine appuyée'], 2.5),
      ex('db_row', 'Rowing unilatéral haltère (appui banc)', 'dos', 3, '10-12', 60, 'Main et genou sur le banc, dos plat, tire vers la hanche.', ['Rowing machine unilatéral'], 2),
      ex('face_pull', 'Face pull poulie', 'epaules', 3, '15', 60, 'Tire vers le front en écartant les mains : top pour la posture.', ['Oiseau haltères assis'], 2.5),
      ex('db_curl', 'Curl biceps haltères assis', 'bras', 3, '10-12', 60, 'Coudes fixes, descends lentement.', ['Curl poulie basse'], 1),
      ex('hammer_curl', 'Curl marteau', 'bras', 3, '12', 60, 'Prise neutre, pas d\'élan du dos.', ['Curl corde poulie'], 2),
      ex('bird_dog', 'Bird dog', 'abdos', 3, '10/côté', 45, 'À quatre pattes, bras et jambe opposés tendus, dos immobile 2 s.', ['Dead bug']),
    ],
  },
  legs: {
    label: 'LEG DAY', emoji: '🦵', focus: 'Jambes · fessiers (sans charge sur le dos)', muscles: ['jambes', 'abdos'],
    warmup: '8 min vélo + 10 squats au poids du corps + mobilité des hanches',
    exercises: [
      ex('leg_press', 'Presse à cuisses', 'jambes', 4, '10-12', 120, 'Bas du dos collé au dossier, ne descends pas au point où le bassin décolle.', ['Hack squat machine (léger)', 'Goblet squat léger'], 5),
      ex('leg_ext', 'Leg extension', 'jambes', 3, '12-15', 60, 'Monte en 1 s, tiens 1 s, descends en 3 s.', ['Fentes au poids du corps'], 2.5),
      ex('leg_curl', 'Leg curl (assis ou allongé)', 'jambes', 3, '12-15', 60, 'Bassin plaqué, mouvement contrôlé.', ['Pont ischios au sol'], 2.5),
      ex('hip_thrust', 'Hip thrust machine / pont fessier', 'jambes', 3, '12', 75, 'Pousse avec les fessiers, pas avec le bas du dos ; menton rentré.', ['Pont fessier au sol'], 5),
      ex('lunges', 'Fentes marchées haltères légers', 'jambes', 3, '10/jambe', 75, 'Buste droit, genou au-dessus de la cheville.', ['Fentes arrière au poids du corps'], 1),
      ex('calf', 'Mollets machine assis', 'jambes', 4, '15', 45, 'Amplitude complète, pause en haut.', ['Mollets debout à la presse'], 5),
      ex('dead_bug', 'Dead bug', 'abdos', 3, '10/côté', 45, 'Bas du dos plaqué au sol pendant tout le mouvement.', ['Bird dog']),
    ],
  },
  cardio: {
    label: 'CARDIO DAY', emoji: '❤️‍🔥', focus: 'Intervalles · endurance · gainage', muscles: ['cardio', 'abdos'],
    warmup: '8 min vélo ou elliptique facile, monter doucement le rythme',
    exercises: [
      ex('intervals', 'Rameur ou vélo : 10 × (40 s fort / 80 s facile)', 'cardio', 1, '20 min', 120, 'Fort = 8/10 d\'effort, tu ne peux plus parler ; facile = tu récupères.', ['Elliptique fractionné', 'Vélo fractionné']),
      ex('zone2', 'Elliptique zone 2', 'cardio', 1, '15 min', 60, 'Rythme où tu peux encore parler : c\'est là qu\'on brûle le gras.', ['Marche inclinée tapis', 'Vélo']),
      ex('plank_c', 'Gainage planche', 'abdos', 3, '45 s', 45, 'Dos plat, respire.', ['Planche sur les genoux']),
      ex('side_plank', 'Planche latérale', 'abdos', 3, '30 s/côté', 45, 'Corps aligné, hanche haute.', ['Planche latérale genoux au sol']),
      ex('mcgill_curl', 'McGill curl-up', 'abdos', 3, '8', 45, 'Une jambe pliée, mains sous le bas du dos, décolle juste la tête et les épaules.', ['Dead bug']),
      ex('incline_walk', 'Marche inclinée (retour au calme)', 'cardio', 1, '10 min', 0, 'Pente 8-10 %, 5 km/h.', ['Vélo facile']),
    ],
  },
  upper: {
    label: 'UPPER DAY', emoji: '💪', focus: 'Haut du corps complet · bras', muscles: ['pecs', 'dos', 'epaules', 'bras'],
    warmup: '8 min rameur + rotations d\'épaules',
    exercises: [
      ex('chest_press', 'Chest press machine', 'pecs', 3, '10-12', 75, 'Poignées à hauteur de poitrine.', ['Pompes'], 2.5),
      ex('assisted_pullup', 'Tractions assistées (machine)', 'dos', 3, '8-10', 90, 'Chaque semaine un peu moins d\'assistance.', ['Tirage vertical prise serrée'], -2.5),
      ex('row_machine', 'Tirage horizontal machine', 'dos', 3, '10-12', 75, 'Poitrine contre l\'appui, coudes vers l\'arrière.', ['Rowing poulie assis'], 2.5),
      ex('db_shoulder', 'Développé haltères assis (dossier)', 'epaules', 3, '10', 75, 'Dos calé, gainé.', ['Développé épaules machine'], 2),
      ex('superset_arms', 'Superset curl poulie + extension triceps poulie', 'bras', 3, '12 + 12', 60, 'Enchaîne les deux sans pause, puis repos.', ['Curl haltères + dips assistés'], 2.5),
      ex('plank_u', 'Gainage planche', 'abdos', 3, '45 s', 45, 'Fessiers serrés.', ['Planche sur les genoux']),
    ],
  },
  core: {
    label: 'CORE & MOBILITÉ', emoji: '🧘', focus: 'Dos solide · abdos · souplesse', muscles: ['abdos', 'cardio'],
    warmup: '10 min vélo ou elliptique très facile',
    exercises: [
      ex('cat_cow', 'Chat-vache', 'abdos', 2, '10', 30, 'Lentement, avec la respiration.', ['Rotations du bassin debout']),
      ex('bird_dog_c', 'Bird dog', 'abdos', 3, '10/côté', 45, 'Dos immobile, tiens 2 s.', ['Dead bug']),
      ex('dead_bug_c', 'Dead bug', 'abdos', 3, '10/côté', 45, 'Bas du dos plaqué.', ['Bird dog']),
      ex('glute_bridge', 'Pont fessier', 'jambes', 3, '15', 45, 'Serre les fessiers en haut 2 s.', ['Hip thrust machine léger']),
      ex('pallof', 'Pallof press poulie', 'abdos', 3, '12/côté', 45, 'Résiste à la rotation, bras tendus devant.', ['Planche latérale']),
      ex('side_plank_c', 'Planche latérale', 'abdos', 3, '30 s/côté', 45, 'Hanche haute.', ['Genoux au sol']),
      ex('stretch', 'Étirements ischios, psoas, pectoraux', 'abdos', 1, '8 min', 0, '30 s par position, respire, jamais de douleur.', ['Yoga mobilité']),
      ex('zone2_c', 'Elliptique zone 2', 'cardio', 1, '20 min', 0, 'Rythme confortable.', ['Marche inclinée']),
    ],
  },
};

// Démo animée de chaque exercice : images libres de droits (free-exercise-db, domaine public), 2 positions alternées dans l'app.
const DEMO: Record<string, string> = {
  db_bench: 'Dumbbell_Bench_Press', incline_press: 'Leverage_Incline_Chest_Press', shoulder_press: 'Leverage_Shoulder_Press', lateral_raise: 'Side_Lateral_Raise',
  pec_deck: 'Butterfly', triceps_rope: 'Triceps_Pushdown_-_Rope_Attachment', plank: 'Plank', plank_c: 'Plank', plank_u: 'Plank',
  lat_pulldown: 'Wide-Grip_Lat_Pulldown', seated_row: 'Seated_Cable_Rows', db_row: 'One-Arm_Dumbbell_Row', face_pull: 'Face_Pull',
  db_curl: 'Dumbbell_Bicep_Curl', hammer_curl: 'Hammer_Curls', leg_press: 'Leg_Press', leg_ext: 'Leg_Extensions', leg_curl: 'Seated_Leg_Curl',
  hip_thrust: 'Barbell_Hip_Thrust', lunges: 'Dumbbell_Lunges', calf: 'Seated_Calf_Raise', dead_bug: 'Dead_Bug', dead_bug_c: 'Dead_Bug',
  intervals: 'Rowing_Stationary', zone2: 'Elliptical_Trainer', zone2_c: 'Elliptical_Trainer', side_plank: 'Side_Bridge', side_plank_c: 'Side_Bridge',
  incline_walk: 'Walking_Treadmill', chest_press: 'Leverage_Chest_Press', assisted_pullup: 'Band_Assisted_Pull-Up', row_machine: 'Leverage_Iso_Row',
  db_shoulder: 'Dumbbell_Shoulder_Press', superset_arms: 'Standing_Biceps_Cable_Curl', cat_cow: 'Cat_Stretch', glute_bridge: 'Barbell_Glute_Bridge',
  pallof: 'Pallof_Press', stretch: 'Hamstring_Stretch',
};
const DEMO_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises';
export const demoOf = (id: string): string[] => (DEMO[id] ? [0, 1].map(i => `${DEMO_BASE}/${DEMO[id]}/${i}.jpg`) : []);
export const videoOf = (name: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercice technique exécution`)}`;
export const ALL_EXERCISES = (): Exercise[] => [...Object.values(SESSIONS).flatMap(s => s.exercises), ...Object.values(customMap).flatMap(c => c.exercises), ...legBlock(9)];

// ── PROGRAMME OFFICIEL de Kouider (demande du 20/10) ─────────────────────────────────────────────────────
// Par défaut le coach suit le programme ci-dessus. Quand Kouider envoie SES séances (texte, photo du programme de son
// coach…), elles remplacent ce programme PARTOUT : rotation, agenda (titres + détail), app, Telegram, appels. Chaque
// séance prend une des 6 cases (push, pull, legs… = juste des numéros internes, l'app et l'historique restent compatibles).
const PROGRAM_KEY = 'kouider:sport:program';
const DEFAULT_SESSIONS = structuredClone(SESSIONS);
const DEFAULT_ROTATION = [...ROTATION];
export interface ProgramExercise { name: string; sets?: number; reps?: string | number; rest?: number; tip?: string; muscle?: string; alt?: string[]; optional?: boolean; skin?: boolean; link?: boolean }
export interface ProgramSession { label: string; emoji?: string; focus?: string; warmup?: string; exercises: ProgramExercise[] }
interface SportProgram { sessions: ProgramSession[]; source?: string; updatedAt: string }
let programLoadedAt = 0;
let programInfo: { source?: string; updatedAt: string; count: number } | null = null;

const slug = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
function guessMuscle(name: string, hint?: string): Muscle {
  const t = slug(`${hint ?? ''} ${name}`);
  // 20/11 : « velo » trouvé dans « deVELOppé couché » → séance pecs & dos affichée « CARDIO & DOS » dans l'agenda FORME
  if (/cardio|(^|_)velo|tapis|rameur|elliptique|(^|_)course|corde_a_sauter|hiit|(^|_)marche(_|$)/.test(t)) return 'cardio';
  if (/abdo|gainage|planche|crunch|core|dead_bug|bird_dog|pallof|releve_de_jambes/.test(t)) return 'abdos';
  if (/squat|presse|fente|leg|cuisse|mollet|ischio|fessier|hip_thrust|jambe|soulev/.test(t)) return 'jambes';
  if (/curl|biceps|triceps|bras|dips|barre_au_front/.test(t)) return 'bras';
  if (/epaule|militaire|elevation|lateral|oiseau|face_pull|arnold/.test(t)) return 'epaules';
  if (/tirage|rowing|traction|dos|lombaire|pull_over|row/.test(t)) return 'dos';
  if (/pec|couche|developpe|ecarte|pompe|chest|butterfly|bench|papillon/.test(t)) return 'pecs';
  return 'abdos';
}
// 01/12 (Kouider : « rajoute abdo et biceps à chaque fois que je vais à la salle ») : COMPLÉMENTS OBLIGATOIRES.
// Chaque séance muscu (programme, séance changée au dernier moment, séance dictée) a AU MOINS N exercices de ce groupe ;
// s'il en manque, on ajoute à la fin un exercice de SON programme qui n'y est pas déjà. Jamais sur un jour abdos/cardio pour les bras.
const ADDONS_KEY = 'kouider:sport:addons';
export type AddonGroup = 'abdos' | 'biceps';
export interface SportAddon { group: AddonGroup; min: number }
let addons: SportAddon[] = [];
const ADDON_POOL: Record<AddonGroup, ProgramExercise[]> = {
  // 01/12 Kouider : « tout ce qui est au sol je veux pas le faire » → debout, assis sur machine, suspendu ou sur banc uniquement
  abdos: [
    { name: 'Machine à abdos crunch', sets: 3, reps: '12-15', rest: 45, muscle: 'abdos', tip: 'Assis, enroule le buste vers le bas, souffle en descendant ; ce sont les abdos qui tirent, pas les bras.' },
    { name: 'Relevés de genoux suspendu', sets: 3, reps: '10-15', rest: 60, muscle: 'abdos', tip: 'À la chaise romaine ou à la barre : monte les genoux en enroulant le bassin, descends lentement, sans balancer.' },
    { name: 'Rotation au câble (bûcheron)', sets: 3, reps: '12/côté', rest: 45, muscle: 'abdos', tip: 'Debout, bras tendus, la rotation vient du buste ; obliques serrés.' },
    { name: 'Pallof press au câble', sets: 3, reps: '12/côté', rest: 45, muscle: 'abdos', tip: 'Debout de profil à la poulie, pousse la poignée devant toi et résiste à la rotation : le gainage sans aller au sol.' },
    { name: 'Crunch décliné', sets: 3, reps: '12-15', rest: 45, muscle: 'abdos', tip: 'Sur le banc décliné, pieds calés : enroule le buste sans tirer sur la nuque.' },
  ],
  biceps: [
    { name: 'Curl haltère unilatéral', sets: 3, reps: '10-12', rest: 60, muscle: 'bras', tip: 'Bras droit d\'abord, puis le gauche avec le même poids et les mêmes reps. Coude collé, descente lente.' },
    { name: 'Curl marteau', sets: 3, reps: '10-12', rest: 60, muscle: 'bras', tip: 'Prise neutre, coudes fixes, bras droit en premier.' },
    { name: 'Curl pupitre (haltères)', sets: 3, reps: '10-12', rest: 60, muscle: 'bras', tip: 'Extension complète en bas, sans élan.' },
  ],
};
// 30/12 MODE PEAU (Kouider : « la peau en trop, adapte aussi des séances pour ça ») : un abdo CHARGÉ par séance, un différent à chaque
// séance de la semaine, et sa place est gardée dans le temps (avant, un créneau de 50 min faisait sauter tous les abdos).
// Il reste passable (« Pas aujourd'hui »), et le mode se coupe dans FORME › Sèche › Peau & muscle.
export const SKIN_KEY = 'kouider:forme:skin_mode';
export const SKIN_ABS: ProgramExercise[] = [
  { name: 'Machine à abdos crunch', sets: 3, reps: '8-12', rest: 45, muscle: 'abdos', tip: 'Lourd : 12 reps partout = tu montes le poids. Enroule le buste, descente en 3 s. C’est ce muscle qui remplit sous la peau du ventre.' },
  { name: 'Relevés de genoux suspendu', sets: 3, reps: '8-15', rest: 45, muscle: 'abdos', tip: 'Bas du ventre : enroule le bassin vers toi en haut, descends en 3 s sans balancer. 15 faciles = jambes presque tendues.' },
  { name: 'Crunch assis à la poulie', sets: 3, reps: '8-12', rest: 45, muscle: 'abdos', tip: 'Assis dos à la poulie, corde derrière la nuque : enroule le buste vers les cuisses. 12 reps partout = tu montes le poids.' },
  { name: 'Crunch décliné', sets: 3, reps: '8-12', rest: 45, muscle: 'abdos', tip: 'Banc décliné, pieds calés. 12 faciles = un disque léger sur la poitrine. Ne tire pas sur la nuque.' },
];
let optMap: Record<string, DayOpts> = {};   // options d'un jour (durée, version B…), rafraîchies par getState()
let skinMode = false, programLabels: string[] = [];
const isBiceps = (n: string) => { const t = norm(n); return /curl|biceps/.test(t) && !/poignet|jambe|ischio|leg/.test(t); };
const inGroup = (e: ProgramExercise, g: AddonGroup) => g === 'biceps' ? isBiceps(e.name) : guessMuscle(e.name, e.muscle) === 'abdos';
/** Ajoute les compléments manquants. Pas de muscu (cardio seul) → rien ; jour surtout abdos/cardio → pas de bras. */
export function withAddons(list: ProgramExercise[], rules: SportAddon[] = addons, label?: string, skin = skinMode): { exercises: ProgramExercise[]; added: string[] } {
  const lifts = list.filter(e => guessMuscle(e.name, e.muscle) !== 'cardio');
  if (skin && !rules.some(r => r.group === 'abdos')) rules = [...rules, { group: 'abdos', min: 1 }];
  if (!rules.length || !lifts.length) return { exercises: list, added: [] };
  const coreDay = lifts.filter(e => guessMuscle(e.name, e.muscle) === 'abdos').length > lifts.length / 2;
  const out = [...list], added: string[] = [];
  // les compléments passent AVANT le cardio de fin (on finit toujours par le cardio)
  const tail = (() => { let i = out.length; while (i > 0 && guessMuscle(out[i - 1]!.name, out[i - 1]!.muscle) === 'cardio') i--; return i; })();
  let at = tail;
  // les bras passent AVANT les abdos de fin (on finit par les abdos puis le cardio)
  let absStart = tail; while (absStart > 0 && guessMuscle(out[absStart - 1]!.name, out[absStart - 1]!.muscle) === 'abdos') absStart--;
  for (const r of [...rules].sort((a, b) => (a.group === 'biceps' ? 0 : 1) - (b.group === 'biceps' ? 0 : 1))) {
    if (r.group === 'biceps' && coreDay) continue;
    if (r.group === 'biceps') at = absStart;
    else at = Math.max(at, tail + added.length);
    let have = out.filter(e => inGroup(e, r.group)).length;
    // 01/12 : on varie selon la séance (avant : toujours le 1er de la liste → machine à abdos 4×/semaine)
    const pool = ADDON_POOL[r.group], seed = [...(label ?? '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % pool.length;
    const turn = Math.max(0, programLabels.indexOf(label ?? '')) % SKIN_ABS.length, heavy = skin && r.group === 'abdos' && !coreDay ? { ...SKIN_ABS[turn]!, skin: true } : null;
    for (const cand of [...(heavy ? [heavy] : []), ...pool.slice(seed), ...pool.slice(0, seed)]) {
      if (have >= r.min) break;
      if (out.some(e => norm(e.name) === norm(cand.name))) continue;
      out.splice(at++, 0, { ...cand, optional: true }); added.push(cand.name); have++;
    }
  }
  // 02/12 Kouider : « ces séries d'abdos doivent pas être obligées, je dois pouvoir choisir » → les abdos de fin (hors jour abdos)
  // et les compléments ajoutés sont OPTIONNELS : proposés, jamais comptés comme « non faits ».
  if (!coreDay) { let k = out.length; while (k > 0 && guessMuscle(out[k - 1]!.name, out[k - 1]!.muscle) === 'cardio') k--;
    while (k > 0 && guessMuscle(out[k - 1]!.name, out[k - 1]!.muscle) === 'abdos') { out[k - 1] = { ...out[k - 1]!, optional: true }; k--; } }
  return { exercises: out, added };
}
async function loadAddons(): Promise<void> {
  try { skinMode = (await kvGet(SKIN_KEY)) !== '0'; } catch { /* garde */ }
  try { const a = JSON.parse((await kvGet(ADDONS_KEY)) ?? '[]') as SportAddon[]; addons = Array.isArray(a) ? a.filter(x => (x?.group === 'abdos' || x?.group === 'biceps') && x.min > 0) : []; } catch { /* garde */ }
}
export async function setSportAddon(group: AddonGroup, min: number): Promise<string> {
  await loadAddons();
  const n = Math.max(0, Math.min(3, Math.round(min)));
  addons = [...addons.filter(a => a.group !== group), ...(n ? [{ group, min: n }] : [])];
  await kvSet(ADDONS_KEY, JSON.stringify(addons));
  programLoadedAt = 0;
  await setSportProgram({ sessions: undefined, reapply: true });
  return addonsText();
}
/** Allume ou coupe le mode peau, puis réécrit les séances de la semaine. */
export async function setSkinMode(on: boolean): Promise<void> {
  await kvSet(SKIN_KEY, on ? '1' : '0');
  await setSportProgram({ sessions: undefined, reapply: true });
}
/** Ses séances telles qu'il les fait (compléments et mode peau compris). */
export async function programForSkin(): Promise<{ on: boolean; minutes: number; sessions: Array<{ label: string; exercises: Array<ProgramExercise & { fits: boolean }> }> }> {
  await loadProgram(true);
  const p = JSON.parse((await kvGet(PROGRAM_KEY)) ?? 'null') as SportProgram | null; programLabels = p?.sessions?.map(x => x.label) ?? [];
  // 31/12 : son créneau du matin (≈ 50 min) ne contient pas tout. fits = l'exercice y tient vraiment ; sinon l'app le coupe, et ce n'est pas lui qui le « saute ».
  const st = await getState().catch(() => null), mins = Object.values(st?.plan ?? {}).map(x => x.minutes).filter(m => m >= 30).sort((a, b) => a - b), minutes = mins[mins.length >> 1] ?? DEFAULT_MIN;
  return { on: skinMode, minutes, sessions: (p?.sessions ?? []).map((x, i) => {
    const slot = ROTATION[i], names = new Set(slot && programInfo ? fitSession(slot, minutes, undefined, true).exercises.map(e => norm(e.name)) : []);
    return { label: x.label, exercises: withAddons(x.exercises, addons, x.label).exercises.map(e => ({ ...e, fits: !names.size || names.has(norm(e.name.slice(0, 80))) })) };
  }) };
}
export function addonsText(): string {
  return addons.length ? `➕ Compléments à CHAQUE séance muscu : ${addons.map(a => `${a.min} exercice(s) ${a.group === 'abdos' ? 'd\'abdos' : 'de biceps (pas les jours abdos/cardio)'}`).join(' · ')} — ajoutés tout seuls s'il en manque, même quand il change de séance au dernier moment. OPTIONNELS (02/12) : proposés à la fin, il choisit de les faire ou pas ; ne jamais lui reprocher de les avoir sautés.` : '➕ Aucun complément obligatoire.';
}
function toSession(p: ProgramSession, slot: SessionType): typeof SESSIONS[SessionType] {
  const used = new Set<string>();
  const exercises: Exercise[] = withAddons(p.exercises, addons, p.label).exercises.slice(0, 15).map(e => {
    const known0 = findExerciseIn(Object.values(DEFAULT_SESSIONS).flatMap(x => x.exercises), e.name, 2);
    const known = known0 && sameMove(e.name, known0.name) ? known0 : null;   // même mouvement ET même matériel, sinon c'est un autre exercice
    // 31/12 : l'identifiant de base ne sert QUE pour le même nom. Avant, « Poulie triceps (corde) » et « Extension derrière la tête » partageaient triceps_rope,
    // « Écarté poulie » et « Papillon » pec_deck… → le dernier nom noté rebaptisait tout l'historique, et les charges se mélangeaient.
    let id = known && sameName(known.name, e.name) ? known.id : `${slot}_${slug(e.name)}`;
    if (used.has(id)) id = `${slot}_${slug(e.name)}_${used.size}`;
    used.add(id);
    const muscle = (['pecs', 'dos', 'epaules', 'bras', 'jambes', 'abdos', 'cardio'] as Muscle[]).includes(e.muscle as Muscle) ? e.muscle as Muscle : known?.muscle ?? guessMuscle(e.name, e.muscle);
    const x = ex(id, e.name.slice(0, 80), muscle, Math.max(1, Math.min(10, Math.round(Number(e.sets) || 3))), String(e.reps ?? '10-12').slice(0, 20),
      e.link ? 0 : Math.max(0, Math.min(300, Math.round(Number(e.rest) || (muscle === 'cardio' || muscle === 'abdos' ? 45 : 90)))),
      (e.tip || known?.tip || 'Mouvement contrôlé, amplitude complète, pas d\'élan.').slice(0, 200), [...new Set([...altsOf(e.name), ...(e.alt ?? []), ...(altsOf(e.name).length || e.alt?.length ? [] : known?.alt ?? [])])].slice(0, 3), known?.step);
    if (e.link) x.link = true;
    return e.optional ? { ...x, optional: true, ...(e.skin ? { skin: true } : {}) } : x;
  });
  const muscles = [...new Set(exercises.map(e => e.muscle))];
  return { label: p.label.slice(0, 40).toUpperCase(), emoji: p.emoji?.slice(0, 4) || DEFAULT_SESSIONS[slot].emoji,
    focus: (p.focus || muscles.join(' · ')).slice(0, 80), muscles, warmup: (p.warmup || '8 min cardio facile + 2 séries légères au premier exercice').slice(0, 200), exercises };
}
export function applyProgram(p: SportProgram | null): void {
  for (const t of DEFAULT_ROTATION) SESSIONS[t] = structuredClone(DEFAULT_SESSIONS[t]);
  ROTATION.splice(0, ROTATION.length, ...DEFAULT_ROTATION);
  programInfo = null; programLabels = p?.sessions?.map(x => x.label) ?? [];
  if (!p?.sessions?.length) return;
  const slots = DEFAULT_ROTATION.slice(0, Math.min(6, p.sessions.length));
  slots.forEach((t, i) => { SESSIONS[t] = toSession(p.sessions[i]!, t); });
  ROTATION.splice(0, ROTATION.length, ...slots);
  programInfo = { source: p.source, updatedAt: p.updatedAt, count: slots.length };
}
async function loadProgram(force = false): Promise<void> {
  if (!force && Date.now() - programLoadedAt < 60_000) return;
  programLoadedAt = Date.now();
  await loadAddons();
  try { applyProgram(JSON.parse((await kvGet(PROGRAM_KEY)) ?? 'null') as SportProgram | null); } catch { /* garde le programme en mémoire */ }
}
/** Remplace le programme (toutes les séances) ou une seule séance (index 1…n), puis réécrit l'agenda des 7 jours. */
export async function setSportProgram(o: { sessions?: ProgramSession[]; index?: number; session?: ProgramSession; reset?: boolean; source?: string; reapply?: boolean }): Promise<string> {
  await loadProgram(true);
  if (o.reapply) { /* compléments changés : loadProgram vient de tout réappliquer */ }
  else if (o.reset) { await kvSet(PROGRAM_KEY, 'null'); applyProgram(null); }
  else {
    const cur = (JSON.parse((await kvGet(PROGRAM_KEY)) ?? 'null') as SportProgram | null)?.sessions
      ?? DEFAULT_ROTATION.map(t => ({ label: DEFAULT_SESSIONS[t].label, emoji: DEFAULT_SESSIONS[t].emoji, focus: DEFAULT_SESSIONS[t].focus, warmup: DEFAULT_SESSIONS[t].warmup,
        exercises: DEFAULT_SESSIONS[t].exercises.map(e => ({ name: e.name, sets: e.sets, reps: e.reps, rest: e.rest, tip: e.tip, muscle: e.muscle, alt: e.alt })) }));
    let next: ProgramSession[];
    if (o.sessions?.length) next = o.sessions;
    else if (o.session && o.index) { next = [...cur]; next[Math.max(0, Math.min(5, o.index - 1))] = o.session; next = next.filter(Boolean); }
    else return '❌ Donne sessions (tout le programme) ou index + session (une seule séance).';
    next = next.filter(x => x?.label && x.exercises?.length).slice(0, 6);
    if (!next.length) return '❌ Chaque séance doit avoir un nom (label) et au moins un exercice.';
    const prog: SportProgram = { sessions: next, source: o.source?.slice(0, 120), updatedAt: new Date().toISOString() };
    await kvSet(PROGRAM_KEY, JSON.stringify(prog));
    applyProgram(prog);
  }
  const st = await getState();
  st.next = st.next % ROTATION.length;
  for (const [d, t] of Object.entries(st.overrides)) if (!ROTATION.includes(t)) delete st.overrides[d];
  await saveState(st);
  const r = await planSportWeek(true);
  return `${o.reset ? '✅ Programme du coach remis par défaut' : `✅ Programme enregistré (${ROTATION.length} séance(s) en rotation)`} : ${ROTATION.map(t => `${SESSIONS[t].emoji} ${SESSIONS[t].label} (${SESSIONS[t].exercises.length} exos)`).join(' → ')}. ` +
    `Agenda : ${r.note || 'à jour'} ; l'app et les messages utilisent déjà ces séances.`;
}
// 19/11 (Kouider : « plus de jambes sauf si c'est moi qui demande ») : RÈGLES SPORT durables qu'il donne lui-même.
// Lues par tous les cerveaux (formeSnapshot) et affichées avec le programme. Jamais contournées sans sa demande.
const RULES_KEY = 'kouider:sport:rules';
export interface SportRule { text: string; at: string }
export async function readSportRules(): Promise<SportRule[]> {
  try { const r = JSON.parse((await kvGet(RULES_KEY)) ?? '[]') as SportRule[]; return Array.isArray(r) ? r.filter(x => x?.text) : []; } catch { return []; }
}
/** Un muscle exclu par ses règles l'est aussi dans les bilans et l'adaptation. */
export const rulesNoLegs = (rules: SportRule[]): boolean => rules.some(r => /\b(plus|pas|jamais|aucune?)\b[^.:]{0,15}\bjambes?\b/i.test(r.text));
export const legsExcluded = (): Promise<boolean> => readSportRules().then(rulesNoLegs);
// 22/11 Kouider : « les élévations latérales à 8 kg on m'a dit c'est trop, je veux diminuer » → une règle « <exercice> : maximum N kg »
// plafonne la charge proposée (app, coach live, objectifs de la semaine). Il la change / l'enlève lui-même via les règles sport.
export interface KgCap { words: string[]; kg: number; text: string }
let kgCaps: KgCap[] = [];
const capNorm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[_~-]+/g, ' ');
export function parseKgCaps(rules: SportRule[]): KgCap[] {
  const out: KgCap[] = [];
  for (const r of rules) {
    const m = r.text.match(/^(.+?)\s*[:,–-]?\s*(?:au\s+)?(?:max(?:imum)?|pas plus de|plafond(?:\s+[àa])?|jamais plus de)\s*(\d+(?:[.,]\d+)?)\s*kg/i);
    if (!m) continue;
    const words = capNorm(m[1]!).split(/[^a-z0-9]+/).filter(w => w.length > 3 && !/^(pour|avec|les|des|haltere|halteres|exercice)$/.test(w)).map(w => w.replace(/s$/, ''));
    if (words.length) out.push({ words, kg: Number(m[2]!.replace(',', '.')), text: r.text });
  }
  return out;
}
async function refreshKgCaps(): Promise<void> { const r = await readSportRules().catch(() => []); kgCaps = parseKgCaps(r); legsWeekly = !rulesNoLegs(r) && wantsWeeklyLegs(r); }
// 31/12 : jambes 1× par semaine, ajoutées à la séance suivie du plus long repos (forme-legs.ts). date → nombre de fois déjà faites.
let legsWeekly = false;
let legMap: Record<string, number> = {};
const legDay = (date?: string): boolean => !!date && legsWeekly && legMap[date] != null && !customMap[date];
const didLegs = (l: SessionLog): boolean => l.sets.some(x => LEG_IDS.includes(String(x.ex).replace(/~.*$/, '')));
/** Le jour de jambes prévu et pourquoi (bilan, coach, question « quand est-ce que je fais les jambes ? »). */
export async function legPlanText(): Promise<string> {
  const st = await getState();
  if (!legsWeekly) return '';
  const today = localNow().date, d = Object.keys(legMap).filter(x => x >= today && !st.skips[x] && legDay(x)).sort()[0];
  return d ? `${legWhy(d, presence(st.history, today))} Prochaine fois : ${d.slice(8)}/${d.slice(5, 7)}.` : 'Jambes 1 fois par semaine : le jour sera choisi dès que tes prochaines séances sont dans l\'agenda.';
}
export function capFor(e: { id: string; name: string }): KgCap | undefined {
  const hay = capNorm(`${e.name} ${exNamesMap[e.id.replace(/~.*$/, '')] ?? ''} ${e.id.replace(/~.*$/, '')}`).split(/[^a-z0-9]+/).map(w => w.replace(/s$/, ''));
  const en = /lateral raise/.test(capNorm(e.id)) ? ['elevation', 'laterale'] : [];
  return kgCaps.find(c => c.words.every(w => hay.some(h => h.startsWith(w) || w.startsWith(h) && h.length > 3) || en.some(x => x.startsWith(w))));
}
async function sportRuleTool(input: Record<string, unknown>): Promise<string> {
  const op = String(input['rule_op'] ?? 'list');
  const text = String(input['rule'] ?? '').trim().slice(0, 200);
  let rules = await readSportRules();
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (op === 'add') {
    if (!text) return '❌ Donne la règle (rule), dans ses mots.';
    if (/\bjambes?\b/i.test(text)) rules = rules.filter(r => !rulesNoLegs([r]) && !wantsWeeklyLegs([r]));   // 31/12 : la dernière règle sur les jambes remplace l'ancienne
    if (!rules.some(r => norm(r.text) === norm(text))) rules.push({ text, at: new Date().toISOString().slice(0, 10) });
    await kvSet(RULES_KEY, JSON.stringify(rules.slice(-15)));
  } else if (op === 'remove') {
    const n = Number(text);
    const before = rules.length;
    rules = Number.isInteger(n) && n >= 1 && n <= rules.length ? rules.filter((_, i) => i !== n - 1)
      : rules.filter(r => !norm(r.text).includes(norm(text)) && !norm(text).includes(norm(r.text)));
    if (rules.length === before) return `❌ Aucune règle ne correspond à « ${text} ». Règles actuelles :\n${rules.map((r, i) => `${i + 1}. ${r.text}`).join('\n') || '(aucune)'}`;
    await kvSet(RULES_KEY, JSON.stringify(rules));
  }
  await import('./forme-cut.js').then(m => m.clearFormeSnapshot()).catch(() => null);
  kgCaps = parseKgCaps(rules);
  return rules.length ? `${op === 'list' ? '📌' : '✅'} Règles sport de Kouider (gardées pour toujours, jusqu'à ce qu'il les enlève) :\n${rules.map((r, i) => `${i + 1}. ${r.text} (depuis le ${r.at.slice(8, 10)}/${r.at.slice(5, 7)})`).join('\n')}`
    : '✅ Aucune règle sport en cours.';
}
export function sportProgramText(): string {
  return [programInfo ? `📋 Programme OFFICIEL de Kouider${programInfo.source ? ` (${programInfo.source})` : ''}, depuis le ${programInfo.updatedAt.slice(8, 10)}/${programInfo.updatedAt.slice(5, 7)} :` : '📋 Programme du coach Dzaryx (par défaut) :',
    ...ROTATION.map((t, i) => `${i + 1}. ${SESSIONS[t].emoji} ${SESSIONS[t].label} — ${SESSIONS[t].focus}\n${SESSIONS[t].exercises.map(e => `   - ${e.name} : ${e.sets} × ${e.reps}, repos ${e.rest} s`).join('\n')}`)].join('\n');
}

export interface SetLog { ex: string; kg?: number; reps?: number; tech?: boolean }   // tech : 04/12 série faite mais technique à perfectionner (ni échec, ni record)

// 04/12 Kouider : « je fais avec les poids de Basic-Fit, c'est à chaque fois par 2 (12, 14, 16 kg) » → un exercice aux haltères
// monte / descend de 2 kg et ne propose jamais un poids impair (12 → 13 kg n'existe pas).
const DB_RX = /halt[eè]re|dumbbell|(^|_)db_|marteau|hammer|lateral_raise|[ée]l[ée]vations? lat[ée]rales|concentr|kickback|arnold|goblet/i;
const NOT_DB_RX = /poulie|c[aâ]ble|cable|machine|barre|barbell|smith|corde|rope|lever(age)?/i;
export const isDumbbell = (name: string, id = '') => DB_RX.test(`${name} ${id}`) && !NOT_DB_RX.test(name);
/** Haltères Basic-Fit : poids pairs seulement (arrondi vers le bas, jamais au-dessus de ce qui est demandé). */
// 04/12 Kouider : « tractions, relevés de genoux… : pas de poids, c'est au poids du corps, juste compter les reps »
const BW_RX = /traction|pull-?ups?|chin-?ups?|relev[ée]s? de (genoux|jambes)|knee.?(hip.?)?raises?|leg.?raises?|hanging|pompes?|push-?ups?|\bdips?\b|gainage|planche|plank|burpee|mountain.?climber|muscle.?up|l.?sit|toes.?to.?bar|crunch/i;
const NOT_BW_RX = /assist|machine|poulie|c[aâ]ble|cable|lest|weighted|halt[eè]re|dumbbell|barre guid|smith/i;
export const isBodyweight = (name: string, id = '') => BW_RX.test(`${name} ${id.replace(/_/g, ' ')}`) && !NOT_BW_RX.test(name);
export const dbKg = (k: number) => Math.max(2, Math.floor(k / 2 + 1e-9) * 2);
export interface SessionLog { date: string; type: SessionType; at: string; durationMin?: number; rpe?: number; note?: string; sets: SetLog[]; label?: string }   // label : 17/11 vrai nom (« JAMBES », « Abdos + obliques ») quand la case du programme ne correspond pas
interface PlanSlot { type: SessionType; eventId: string; start: string; end: string; minutes: number; title: string }
type DayStatus = 'done' | 'missed' | 'skip';
export interface SportSettings { callBefore: boolean; gymCheck: boolean; playlist: boolean }
interface SportState {
  next: number;                                   // index ROTATION de la prochaine séance à faire
  plan: Record<string, PlanSlot>;                 // date → séance prévue
  plannedAt?: number;
  overrides: Record<string, SessionType>;         // date → type choisi par Kouider
  skips: Record<string, string>;                  // date → raison (malade, repos…)
  history: Record<string, DayStatus>;
  arrived: Record<string, number>;                // date → heure d'arrivée détectée par GPS
  alerts: Record<string, string[]>;               // date → alertes déjà envoyées (forgot, nogps, depart…)
  settings: SportSettings;
  deload?: { start: string; end: string; why: string };   // semaine allégée prévue / en cours
  deloadLast?: string;                            // fin de la dernière semaine allégée
  trainingSince?: string;
  form: Record<string, number>;                   // date → forme au réveil 1-5 (Kouider 21/10)
  goal?: WeekGoal;                                // objectif de la semaine (fixé au bilan du dimanche)
  swapped?: Record<string, Swapped>;              // 15/12 : séance prévue remplacée par une autre (carte du corps, Telegram) — jamais une séance « ratée »
  ill?: { since: string; until?: string; why: string; asked?: string; at?: number; well?: string };   // 29/12 : interrupteur « malade » (activé / désactivé par lui, sans limite de jours)
  wellAt?: string;                                // 27/12 : jour où il s'est dit guéri → fin de l'épisode malade
  sickDays?: Record<string, 1>;   // 29/12 : jours annulés pour maladie, gardés 180 jours (les annulations, elles, s'effacent après 7)
  sickPast?: Array<{ since: string; until: string }>;   // 29/12 : maladies passées (180 jours), pour la reprise et les bilans
  opts?: Record<string, DayOpts>;                 // 31/12 : options choisies pour un jour (sport-options.ts)
  legs?: Record<string, number>;                   // 31/12 : jour de jambes de la semaine → combien de fois il les a déjà faites
  undone?: Record<string, number>;                // 07/11 : date → décochée par Kouider dans FORME (« pas faite ») : ni GPS ni montre ne la recochent
}
/** 15/12 Kouider : « quand je choisis un truc ici il remplace la séance prévue, sans échec dessus ».
 *  shift = la séance remplacée revient au prochain créneau ; skip = elle est passée cette fois. Dans les deux cas : jamais « ratée ». */
export type SwapMode = 'shift' | 'skip';
export interface Swapped { mode: SwapMode; label: string; type: SessionType; at: number; prev?: { override?: SessionType; custom?: unknown } }
const goalText = (slots: number) => `${Math.min(SESSIONS_TARGET, slots)} séance${Math.min(SESSIONS_TARGET, slots) > 1 ? 's' : ''}${slots > SESSIONS_TARGET ? ' (une de plus = bonus)' : ''}`;
interface WeekGoal { week: string; kind: 'sessions' | 'lift'; target: number; ex?: string; text: string }

const DEFAULT_STATE: SportState = { next: 0, plan: {}, overrides: {}, skips: {}, history: {}, arrived: {}, alerts: {}, form: {}, settings: { callBefore: true, gymCheck: true, playlist: true } };

async function getState(): Promise<SportState> {
  await Promise.all([loadProgram(), loadPhotoIndex()]);
  await refreshKgCaps();
  try {
    const s = JSON.parse((await kvGet(STATE_KEY)) ?? '{}') as Partial<SportState>;
    deloadWin = s.deload ?? null;
    formMap = s.form ?? {}; readComeback(s); legMap = s.legs ?? {}; optMap = s.opts ?? {};
    customMap = JSON.parse((await kvGet(CUSTOM_KEY).catch(() => null)) ?? '{}') as Record<string, CustomSession>;
    try { exNamesMap = JSON.parse((await kvGet('kouider:sport:exnames')) ?? '{}') as Record<string, string>; } catch { /* garde */ }
    // 17/12 : objectif de séances = 3 maximum (le reste = bonus), aussi pour la semaine déjà en cours (elle visait 5)
    if (s.goal?.kind === 'sessions' && s.goal.target > SESSIONS_TARGET) s.goal = { ...s.goal, target: SESSIONS_TARGET, text: goalText(s.goal.target) };
    return { ...DEFAULT_STATE, ...s, settings: { ...DEFAULT_STATE.settings, ...s.settings } };
  }
  catch { return { ...DEFAULT_STATE }; }
}
async function saveState(s: SportState): Promise<void> {
  const keep = (r: Record<string, unknown>, days: number) => {
    const min = addDays(localNow().date, -days);
    for (const k of Object.keys(r)) if (k < min) delete r[k];
  };
  for (const [d, y] of Object.entries(s.skips)) if (/malad|gripp|fi[eè]vre/i.test(y) && d <= localNow().date) (s.sickDays ??= {})[d] = 1;
  if (s.sickDays) keep(s.sickDays, 180);
  keep(s.plan, 7); keep(s.overrides, 7); keep(s.skips, 7); keep(s.arrived, 7); keep(s.alerts, 3); keep(s.form, 14); keep(s.history, 180); if (s.swapped) keep(s.swapped, 21); if (s.undone) keep(s.undone, 21);
  await kvSet(STATE_KEY, JSON.stringify(s));
}

export async function readSportLog(): Promise<SessionLog[]> {
  await refreshKgCaps();
  try { return JSON.parse((await kvGet(LOG_KEY)) ?? '[]') as SessionLog[]; } catch { return []; }
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dateOf = (iso: string) => localNow(Date.parse(iso)).date;
const isSport = (e: AgendaEvent) => !!e.start.dateTime && (/^🏋️/u.test(e.summary ?? '') || /\b(sport|muscu|gym|salle de sport|fitness)\b/i.test(e.summary ?? ''));
const isTimed = (e: Exercise) => /(s|min)\b/.test(e.reps) && !/\//.test(e.reps.replace(/s\/côté/, ''));

// ── Semaine allégée (deload) ────────────────────────────────────────────────
// Kouider 21/10 : toutes les ~7 semaines d'entraînement (ou plus tôt si les RPE notés restent ≥ 8,5), une semaine
// allégée : mêmes exercices, ~40 % de séries en moins, charges −10 %, pas de finisher. Elle commence le lundi suivant.

let deloadWin: { start: string; end: string } | null = null;     // rafraîchi à chaque getState()
export const inDeload = (date = localNow().date) => !!deloadWin && date >= deloadWin.start && date <= deloadWin.end;
// Forme au réveil (1-5) : 1-2 = mauvaise nuit / crevé → séance courte (45 min max) et légère ce jour-là.
let formMap: Record<string, number> = {};
// SÉANCE SUR MESURE d'un jour précis (Kouider 25/10) : il envoie sa photo + ce qu'il veut perdre → Dzaryx / FORME
// refait la séance du lendemain (exercices, séries) pour CE jour seulement ; le programme habituel ne bouge pas.
const CUSTOM_KEY = 'kouider:sport:custom';
// exact (28/10) : séance dictée par Kouider (vidéo + consignes) → tous ses exercices dans SON ordre, pas de coupe ni de finisher ;
// blocks = cardio prévu (tapis 20 min…) comparé ensuite aux entraînements que Santé / la montre a vus.
interface CustomSession { label: string; focus: string; why: string; exercises: Exercise[]; at: number; exact?: boolean; warmup?: string; emoji?: string; blocks?: CardioBlock[] }
export interface CardioBlock { name: string; min: number; when: 'avant' | 'apres'; flex?: boolean }   // flex : « le temps qui reste » avant de partir
let customMap: Record<string, CustomSession> = {};   // rafraîchi à chaque getState()
// 29/12 : reprise après un arrêt (forme-comeback.ts), recalculée à chaque lecture de l'état
let backState: { done: string[]; plan: string[]; ill: (d: string) => boolean; ramp: Set<string> } = { done: [], plan: [], ill: () => false, ramp: new Set() };
function readComeback(s: Partial<SportState>): void {
  const done = [...new Set([...Object.entries(s.history ?? {}).filter(([, v]) => v === 'done').map(([d]) => d), ...Object.keys(s.arrived ?? {})])].filter(d => !s.undone?.[d]).sort();
  const eps = [...(s.sickPast ?? []), ...(s.ill ? [s.ill] : [])];
  const ill = (d: string) => eps.some(e => d >= e.since && d <= (e.until ?? '9')) || !!s.sickDays?.[d] || /malad|gripp|fi[eè]vre/i.test(s.skips?.[d] ?? '');
  const today = localNow().date;
  backState = { done, plan: Object.keys(s.plan ?? {}).filter(d => d >= today && !s.skips?.[d]), ill, ramp: rampDates(done, ill) };
}
/** Marche de reprise ce jour-là ; null = séance normale. */
export const comeback = (date = localNow().date): Comeback | null => comebackOn(date, backState.done, backState.plan, backState.ill);
const backInfo = (date: string) => { const c = comeback(date); return c ? { n: c.n, of: c.of, text: comebackText(c) } : null; };
const lowForm = (date = localNow().date) => (formMap[date] ?? 5) <= 2;
const DELOAD_EVERY_WEEKS = 7;

/** Programme la prochaine semaine allégée si c'est le moment ; renvoie le message à envoyer (sinon null). */
async function checkDeload(st: SportState): Promise<string | null> {
  const today = localNow().date;
  if (st.deload && st.deload.end >= today) return null;
  if (st.deload) { st.deloadLast = st.deload.end; delete st.deload; deloadWin = null; }
  const log = await readSportLog();
  st.trainingSince ??= log[0]?.date ?? today;
  const since = st.deloadLast ?? st.trainingSince;
  const weeks = (Date.parse(today) - Date.parse(since)) / (7 * 86_400_000);
  const done = new Set([...Object.entries(st.history).filter(([d, v]) => d > since && v === 'done').map(([d]) => d), ...log.filter(l => l.date > since).map(l => l.date)]).size;
  const rpes = log.filter(l => l.date > since && l.rpe).slice(-4).map(l => l.rpe!);
  const tired = weeks >= 5 && rpes.length >= 3 && rpes.reduce((a, b) => a + b, 0) / rpes.length >= 8.5;
  if (done < 12 || !(weeks >= DELOAD_EVERY_WEEKS || tired)) return null;
  const start = addDays(today, (8 - localNow().weekday) % 7 || 7);   // lundi prochain
  st.deload = { start, end: addDays(start, 6), why: tired ? 'fatigue (RPE élevé sur les dernières séances)' : `${Math.floor(weeks)} semaines d'entraînement d'affilée` };
  deloadWin = st.deload;
  return `🪶 Semaine allégée à partir de lundi ${start.slice(8)}/${start.slice(5, 7)} (${st.deload.why}).\nMêmes exercices, ~40 % de séries en moins et charges −10 %. C'est là que le corps récupère et que tu reviens plus fort la semaine d'après. Tes séances dans l'agenda sont déjà ajustées.`;
}

// ── Charges conseillées (progression) ───────────────────────────────────────

export interface Suggestion {
  kg: number | null; last?: string; up?: boolean;
  // 17/11 Kouider : « je n'ai fait qu'1 série à ce poids → la prochaine fois 2, puis 3, puis on monte et ça recommence »
  prev?: Array<{ kg: number; reps: number | null }>;   // séries de la dernière fois, dans l'ordre (colonne PRÉCÉDENT)
  plan?: number[];                                      // charge proposée série par série
  goal?: string;                                        // la règle du jour en une phrase
}

/** Dernière perf sur l'exercice ; toutes les séries au haut de la fourchette → + step kg. */
export function suggestFor(e: Exercise, log: SessionLog[], date?: string): Suggestion {
  const back = comeback(date);
  if (isBodyweight(e.name, e.id)) { const b = bwSuggest(e, log); return back ? { ...b, goal: `Reprise ${back.n}/${back.of} : arrête ${back.rir} reps avant de ne plus pouvoir, descente lente.` } : b; }
  const now = suggestRaw(e, log), ref = backState.ramp.size ? suggestRaw(e, log.filter(l => !backState.ramp.has(l.date))) : now;   // la référence = ses charges d'avant l'arrêt
  const s = capped(e, ref.kg != null ? { ...ref, last: now.last ?? ref.last, prev: now.prev ?? ref.prev } : now);
  if (back && s.kg) {
    const top = s.up && s.plan?.length ? Math.min(...s.plan) : s.kg, k = isDumbbell(e.name, e.id) ? dbKg(top * back.kg) : Math.round(top * back.kg * 2) / 2;
    return { kg: k, last: s.last, ...(s.prev ? { prev: s.prev } : {}), plan: Array(e.sets).fill(k), goal: `Reprise ${back.n}/${back.of} : ${String(k).replace('.', ',')} kg partout, garde ${back.rir} reps en réserve. Tes ${String(top).replace('.', ',')} kg reviennent dans ${back.of - back.n + 1} séance${back.of - back.n ? 's' : ''}.` };
  }
  const db = isDumbbell(e.name, e.id);
  const r9 = (k: number) => db ? dbKg(k * 0.9) : Math.round(k * 0.9 * 2) / 2;
  return (inDeload(date) || lowForm(date)) && s.kg ? { kg: r9(s.kg), last: s.last, ...(s.prev ? { prev: s.prev } : {}), ...(s.plan ? { plan: s.plan.map(r9) } : {}), goal: 'Semaine allégée : charges −10 %.' } : s;
}
function capped(e: Exercise, s: Suggestion): Suggestion {
  const c = capFor(e);
  if (!c) return s;
  const fr = (k: number) => String(k).replace('.', ',');
  const max = isDumbbell(e.name, e.id) ? dbKg(c.kg) : c.kg;   // « maximum 5 kg » en haltères Basic-Fit (2 en 2) → 4 kg
  return { ...s, kg: s.kg == null ? max : Math.min(s.kg, max), up: false, plan: (s.plan ?? Array(e.sets).fill(max)).map(k => Math.min(k, max)),
    goal: `Maximum ${fr(max)} kg (ta règle : « ${c.text} »${max !== c.kg ? ` — ${fr(c.kg)} kg n'existe pas en haltères Basic-Fit` : ''}). Ne monte pas la charge : fais les reps lentement, sans élan, et quand ${e.reps} passent facilement, ajoute 2-3 reps ou ralentis la descente.` };
}
let exNamesMap: Record<string, string> = {};   // noms réels notés par l'appli (kouider:sport:exnames), rafraîchis par getState()
const sameName = (a: string | undefined, b: string) => !!a && norm(a).replace(/\s+/g, ' ').trim() === norm(b).replace(/\s+/g, ' ').trim();
const slotless = (id: string) => id.replace(/~.*$/, '').replace(/^(push|pull|legs|cardio|upper|core)_/, '');
// 20/11 Kouider : même exercice noté sous d'autres noms (« Tirage poulie basse assis » = « Rowing assis poulie » = « Seated Cable Rows »)
// → la colonne PRÉCÉDENT reprend quand même la dernière fois. Groupes volontairement étroits (pas d'unilatéral ni d'autre matériel).
const SAME_EX: RegExp[] = [
  /^(?!.*(unilateral|one arm|1 bras|haltere|dumbbell|barre|barbell|machine|t-bar|inverse)).*(tirage poulie basse|tirage horizontal|tirage assis|rowing (assis )?poulie|rowing assis|seated (cable )?row|cable seated row)/,
  /^(?!.*(unilateral|one arm|1 bras|serre|close|neutre|inverse|reverse)).*(tirage poulie haute|tirage vertical|wide grip lat pulldown|lat pulldown)/,
  /^(?!.*(haltere|dumbbell|poulie|cable)).*(papillon|butterfly|pec deck|ecarte (assis )?machine)/,
  // 08/12 : programme refait avec ses noms → les charges notées sous le nom anglais de la bibliothèque suivent
  /^(?!.*(haltere|dumbbell|machine|smith)).*(developpe.*decline|decline (barbell )?bench)/,
  /^(?!.*(assist|band|elastique|serre|close|inverse)).*(^| )(tractions?|pull ?ups?|pullups)( |$)/,
  /^(?!.*(tete|derriere|overhead|haltere|dumbbell|barre|bar |1 bras|one arm|unilat|inverse|reverse)).*(extensions? (des )?triceps.*corde|triceps? push ?downs?.*rope)/,
  /^(?!.*(haltere|dumbbell|poulie|cable|t bar)).*(rowing machine|iso row|leverage iso row|row machine|tirage horizontal convergent)/,
  // 17/12 : même exercice, deux noms (programme / bibliothèque)
  /^(?!.*(haltere|dumbbell|barre|barbell|machine)).*(pull ?over (a la )?poulie|tirage bras tendus|straight arm pull ?down)/,
];
const exLabel = (id: string) => exNamesMap[id.replace(/~.*$/, '')] ?? id.replace(/~.*$/, '').replace(/^(push|pull|legs|cardio|upper|core)_/, '').replace(/[_-]+/g, ' ');
/** Clé commune aux différents noms d'un même exercice (null = pas de groupe connu). */
export const exerciseGroup = (n: string): number | null => { const x = norm(n).replace(/[_-]+/g, ' '); const i = SAME_EX.findIndex(r => r.test(x)); return i < 0 ? null : i; };
export const sameExercise = (a: string, b: string) => { const x = norm(a).replace(/[_-]+/g, ' '), y = norm(b).replace(/[_-]+/g, ' '); return SAME_EX.some(r => r.test(x) && r.test(y)); };
/** Poids du corps : pas de kg — la progression, c'est 1 rep propre de plus. */
function bwSuggest(e: Exercise, log: SessionLog[]): Suggestion {
  for (let i = log.length - 1; i >= 0; i--) {
    const sets = log[i]!.sets.filter(s => (s.ex === e.id || slotless(s.ex) === slotless(e.id) || sameName(exNamesMap[s.ex.replace(/~.*$/, '')], e.name) || sameExercise(exLabel(s.ex), e.name)) && s.reps && !(s.kg && s.kg > 0));
    if (!sets.length) continue;
    const reps = sets.map(s => s.reps!);
    const d = `${log[i]!.date.slice(8)}/${log[i]!.date.slice(5, 7)}`;
    const hi = Number(e.reps.match(/\d+/g)?.at(-1) ?? 0);
    const best = Math.max(...reps);
    return { kg: null, last: `${reps.length}×${reps.join('/')} au poids du corps (${d})`, prev: reps.map(r => ({ kg: 0, reps: r })),
      goal: hi && reps.length >= e.sets && reps.every(r => r >= hi)
        ? `Poids du corps : ${reps.length} × ${hi} propres → ajoute 2 reps ou ralentis la descente (3 s).`
        : `Poids du corps : la dernière fois ${reps.join('/')} reps. Objectif : ${best + 1} sur la 1re série, parfaite (sans élan, descente contrôlée) — mieux vaut ${best} parfaites que ${best + 1} moches.` };
  }
  return { kg: null };
}
function suggestRaw(e: Exercise, log: SessionLog[]): Suggestion {
  for (let i = log.length - 1; i >= 0; i--) {
    // 17/11 : même exercice passé dans une autre séance du programme (« pull_curl_barre » → « cardio_curl_barre ») = mêmes charges
    // … mais pas un AUTRE exercice qui portait le même identifiant (« shoulder_press » noté « Écarté assis machine » ≠ « Développé épaules machine »)
    const all = log[i]!.sets.filter(s => (s.ex === e.id || slotless(s.ex) === slotless(e.id) || sameName(exNamesMap[s.ex.replace(/~.*$/, '')], e.name) || sameExercise(exLabel(s.ex), e.name)) && s.kg != null && (!exNamesMap[s.ex.replace(/~.*$/, '')] || sameMove(exNamesMap[s.ex.replace(/~.*$/, '')]!, e.name) || sameExercise(exLabel(s.ex), e.name)));
    if (!all.length) continue;
    // 04/12 : séries « technique à perfectionner » (14 kg mal fait au curl marteau) = ni un échec ni le poids de référence :
    // la progression repart des séries propres, et le poids à perfectionner est rappelé dans l'objectif.
    const techKg = Math.max(0, ...all.filter(x => x.tech).map(x => x.kg!));
    const sets = all.some(x => !x.tech) ? all.filter(x => !x.tech) : all;
    const top = Math.max(...sets.map(s => s.kg!));
    const atTop = sets.filter(s => s.kg === top);
    const lo = Number(e.reps.match(/\d+/)?.[0] ?? 0);                     // bas de la fourchette (« 10-12 » → 10) = série réussie
    const okN = atTop.filter(s => (s.reps ?? 0) >= lo).length;
    const last = `${atTop.length}×${atTop.map(s => s.reps ?? '?').join('/')} à ${top} kg (${log[i]!.date.slice(8)}/${log[i]!.date.slice(5, 7)})`;
    const prev = (all.some(x => (x as { t?: string }).t !== 'w') ? all.filter(x => (x as { t?: string }).t !== 'w') : all).map(x => ({ kg: x.kg!, reps: x.reps ?? null }));   // PRÉCÉDENT = ce qu'il a vraiment fait, séries à perfectionner comprises
    // Ressenti noté dans FORME (31/10, façon Freeletics) : « Nom : facile » → on monte ; « dur » → on redescend d'un cran
    const feel = new RegExp(`${e.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} : (facile|parfait|dur)`, 'i').exec(log[i]!.note ?? '')?.[1]?.toLowerCase();
    const db = isDumbbell(e.name, e.id);
    const step = db ? 2 : e.step || 2.5;
    const r1 = (k: number) => db ? dbKg(k) : Math.max(0, Math.round(k * 10) / 10);
    const fr = (k: number) => String(k).replace('.', ',');
    const techNote = techKg > top ? ` ${fr(techKg)} kg : technique à perfectionner — on y retourne quand tes séries à ${fr(top)} kg sont parfaites (coudes fixes, sans élan).` : '';
    const below = (() => { const o = sets.filter(x => x.kg! < top).map(x => x.kg!); return o.length ? Math.max(...o) : r1(top - step); })();
    const allOk = okN >= e.sets;
    if (feel === 'dur' && !allOk) { const k = r1(top - step); return { kg: k, last, prev, plan: Array(e.sets).fill(k), goal: `C'était dur la dernière fois → ${fr(k)} kg sur toutes les séries.${techNote}` }; }
    // Toutes les séries réussies à ce poids (ou « facile ») → on monte : 1re série au nouveau poids, les autres restent, et ça recommence
    if (allOk || feel === 'facile') {
      const up = r1(top + step);
      return { kg: up, last, up: true, prev, plan: [up, ...Array(Math.max(0, e.sets - 1)).fill(top)],
        goal: `Tes ${e.sets} séries sont passées à ${fr(top)} kg → on monte : 1re série à ${fr(up)} kg, les autres à ${fr(top)} kg. La prochaine fois, 2 séries à ${fr(up)} kg.${techNote}` };
    }
    // 04/12 : séries plus lourdes « à perfectionner » → toutes les séries au poids propre, parfaites, puis on retente le lourd
    if (techKg > top) return { kg: top, last, prev, plan: Array(e.sets).fill(top),
      goal: `Technique d'abord : ${e.sets} séries parfaites à ${fr(top)} kg (coudes fixes, sans élan, descente lente). Quand elles passent toutes proprement, on retente ${fr(techKg)} kg.` };
    // Pas encore toutes : une série de plus au poids lourd à chaque séance (1 → 2 → 3…)
    const n = Math.min(e.sets, okN === atTop.length ? okN + 1 : Math.max(1, atTop.length));
    const rest = e.sets - n;
    return { kg: top, last, prev, plan: [...Array(n).fill(top), ...Array(rest).fill(below)],
      goal: `Objectif : ${n} série${n > 1 ? 's' : ''} à ${fr(top)} kg (la dernière fois : ${okN})${rest ? `, ${rest === 1 ? 'la dernière' : `les ${rest} autres`} à ${fr(below)} kg` : ''}. Quand les ${e.sets} passent à ${fr(top)} kg (${lo}+ reps), on monte.${techNote}` };
  }
  return { kg: null };
}

// ── Séance adaptée au créneau ───────────────────────────────────────────────

const exMinutes = (e: Exercise) => {
  const m = e.reps.match(/(\d+)\s*min/);
  if (m) return Number(m[1]) + e.rest / 60;
  return e.sets * (0.9 + e.rest / 60);
};

/** Jambes juste avant les abdos / le cardio : le dos et les pecs passent d'abord, frais. */
function withLegs(list: Exercise[], done: number): Exercise[] {
  const at = list.findIndex(e => e.muscle === 'abdos' || e.muscle === 'cardio' || e.optional), i = at < 1 ? list.length : at;
  return [...list.slice(0, i), ...legBlock(done), ...list.slice(i)];
}

/** Exercices qui tiennent dans le créneau (minutes de vraie séance) ; créneau long → finisher cardio. */
export function fitSession(type: SessionType, minutes: number, date?: string, plain = false): { exercises: Exercise[]; finisher?: string; express: boolean; estMin: number; deload: boolean; low: boolean } {
  // plain = une semaine normale (ni reprise, ni semaine légère, ni petite forme) : sert à compter ce qui tient vraiment dans son créneau
  const deload = !plain && inDeload(date), low = plain ? false : lowForm(date);
  if (low) minutes = Math.min(minutes, 45);
  const back = plain ? null : comeback(date); if (back) minutes = Math.min(minutes, back.max + 13);
  const base: { exercises: Exercise[] } = date && customMap[date] ? { ...SESSIONS[type], exercises: customMap[date]!.exercises } : legDay(date) && !SESSIONS[type].exercises.some(e => e.muscle === 'jambes') ? { ...SESSIONS[type], exercises: withLegs(SESSIONS[type].exercises, legMap[date!]!) } : SESSIONS[type];
  const cut = Math.min(deload || low ? 0.6 : 1, back?.sets ?? 1);
  // reprise : jamais de fractionné « à fond » avant d'avoir retrouvé 90 % de ses charges
  if (back && back.kg < 0.9) base.exercises = base.exercises.map(e => e.muscle === 'cardio' ? { ...e, name: 'Vélo ou marche, tranquille', sets: 1, reps: `${Math.min(15, Number(/(\d+)\s*min/.exec(e.reps)?.[1] ?? 10))} min`, rest: 0, tip: 'Tu dois pouvoir parler sans être essoufflé.' } : e);
  const s = cut < 1 ? { ...base, exercises: base.exercises.map(e => ({ ...e, sets: Math.min(e.sets, Math.max(2, Math.round(e.sets * cut))) })) } : { ...base };   // copie : les options du jour ne touchent jamais le programme
  if (date && customMap[date]?.exact) return { exercises: s.exercises, express: false, estMin: Math.round(s.exercises.reduce((a, e) => a + exMinutes(e), 0) + 5), deload, low };
  // 31/12 : options du jour (jamais sur une séance écrite par lui : elle est déjà exacte)
  if (date && !customMap[date] && optMap[date]) s.exercises = applyOpts(s.exercises, optMap[date], n => `${type}_${slug(n)}`);
  const budget = Math.max(20, minutes - 8 - 5);           // échauffement + retour au calme
  const out: Exercise[] = []; let used = 0;
  // 01/12 : séance raccourcie = on coupe le reste, JAMAIS ses compléments (N abdos, 1 biceps) ni le cardio du jour abdos/cardio.
  // Avant : seul le dernier abdo était gardé → le curl ajouté et le 2e abdo sautaient dès 60-75 min, le tapis 25 min aussi.
  const nAbs = Math.max(1, addons.find(a => a.group === 'abdos')?.min ?? 1);
  const wantBi = addons.some(a => a.group === 'biceps');
  const abs = s.exercises.filter(e => e.muscle === 'abdos'), lifts = s.exercises.filter(e => e.muscle !== 'cardio');
  const coreDay = abs.length > lifts.length / 2;
  const bi = wantBi && !coreDay ? s.exercises.filter(e => isBiceps(e.name)).slice(0, 1) : [];
  const keepAbs = coreDay ? [] : abs.slice(-nAbs);
  const cardio = coreDay ? s.exercises.filter(e => e.muscle === 'cardio') : [];
  // 08/12 : les compléments OPTIONNELS ne réservent plus de place : avant, 2 abdos + 1 curl optionnels faisaient sauter
  // les élévations latérales, le développé épaules et les triceps de sa séance (créneau 65 min). Ils passent s'il reste du temps.
  const kept = new Set([...bi, ...keepAbs, ...cardio, ...(legDay(date) ? s.exercises.filter(e => e.muscle === 'jambes') : [])].filter(e => !e.optional || e.skin));
  const extra = [...bi, ...keepAbs].filter(e => e.optional && !e.skin);
  const reserve = [...kept].reduce((a, e) => a + exMinutes(e), 0);
  for (const e of s.exercises) {
    if (kept.has(e) || extra.includes(e)) continue;
    if (used + exMinutes(e) > budget - reserve && out.length >= 2) {
      // 31/12 : 3 séries ne rentrent pas mais 2 oui → 2 séries plutôt que rien (sinon 60 min = la même séance que 55)
      const two = { ...e, sets: 2 }, i = s.exercises.indexOf(e);
      if (e.link || s.exercises[i - 1]?.link || e.sets <= 2 || e.muscle === 'cardio' || used + exMinutes(two) > budget - reserve) continue;   // continue : un exercice plus court peut encore entrer
      s.exercises = s.exercises.map(x => x === e ? two : x); out.push(two); used += exMinutes(two); continue;
    }
    out.push(e); used += exMinutes(e);
  }
  for (const e of kept) { out.push(e); used += exMinutes(e); }
  const core = used;   // durée annoncée = sans les exercices en plus (il choisit de les faire ou pas)
  for (const e of extra) if (used + exMinutes(e) <= budget + 6) { out.push(e); used += exMinutes(e); }
  // même ordre que son programme (rien n'est déplacé, on retire seulement ce qui ne rentre pas)
  const chosen = new Set(out); out.splice(0, out.length, ...s.exercises.filter(e => chosen.has(e)));
  // enchaînement cassé (le 2e exercice ne rentre pas) → repos normal
  for (let i = 0; i < out.length; i++) if (out[i]!.link && s.exercises[s.exercises.indexOf(out[i]!) + 1] !== out[i + 1]) out[i] = { ...out[i]!, link: false, rest: 60 };
  const left = budget - used;
  // Objectif de Kouider (25/10) : perdre le ventre et du poids en gardant le muscle → finisher brûle-graisse à chaque séance de muscu
  const finMin = Math.max(10, Math.min(25, Math.floor(left / 5) * 5));
  // 01/12 : avec SON programme, 'cardio'/'core' ne sont que des numéros de case (HAUT C est dans la case « cardio ») →
  // on décide sur le contenu : pas de finisher le jour abdos/cardio ni s'il y a déjà ≥ 15 min de cardio dans la séance.
  const longCardio = s.exercises.some(e => e.muscle === 'cardio' && Number(/(\d+)\s*min/.exec(String(e.reps))?.[1] ?? 0) >= 15);
  // 31/12 : séance pleine = pas de cardio ajouté par-dessus (il dépassait le créneau de 10 min)
  const noFin = left < 8 && !coreDay ? true : programInfo ? coreDay || longCardio : type === 'cardio' || type === 'core';
  const finisher = !deload && !low && !legDay(date) && !(back && back.kg < 0.9) && !noFin ? (finMin >= 15 ? `Brûle-graisse : ${finMin} min de cardio zone 2 (vélo, elliptique ou marche inclinée 10 %) — c'est ce qui fait fondre le ventre` : `Brûle-graisse : 10 min de fractionné (30 s fort / 60 s facile au vélo ou rameur)`) : undefined;
  return { exercises: out, finisher, express: out.length < s.exercises.length, estMin: Math.round(core + 13 + (finisher ? finMin : 0)), deload, low };
}

export function sessionText(type: SessionType, minutes: number, log: SessionLog[], compact = false, date?: string): string {
  const c = date ? customMap[date] : undefined;
  const s = c ? { ...SESSIONS[type], label: c.label, focus: c.focus, ...(c.emoji ? { emoji: c.emoji } : {}), ...(c.warmup ? { warmup: c.warmup } : {}) } : SESSIONS[type];
  const fit = fitSession(type, minutes, date);
  const lines = fit.exercises.map((e, i) => {
    const sug = suggestFor(e, log, date);
    const kg = sug.kg != null ? ` — ${sug.kg} kg${sug.up ? ' ⬆️' : ''}` : '';
    const opt = `${e.optional ? ' (optionnel)' : ''}${e.link && fit.exercises[i + 1] ? ` 🔗 enchaîné avec ${fit.exercises[i + 1]!.name}` : ''}`;
    return compact ? `${i + 1}. ${e.name}${opt} ${e.sets}×${e.reps}${kg}` : `${i + 1}. ${e.name}${opt} — ${e.sets} × ${e.reps}, repos ${e.rest ? `${e.rest} s` : '—'}${kg}\n   💡 ${e.tip}`;
  });
  return [
    `${s.emoji} ${s.label} — ${s.focus}${fit.express ? ` (version ${minutes} min)` : ''}`,
    fit.low ? `😴 Forme ${formMap[date ?? localNow().date]}/5 ce matin : version courte (45 min max) et légère, charges −10 %. L'important c'est d'y aller, pas de tout casser.` : '',
    comeback(date) ? comebackText(comeback(date)!) : '',
    fit.deload ? '🪶 SEMAINE ALLÉGÉE : moins de séries, charges −10 %, technique parfaite. On récupère pour repartir plus fort.' : '',
    `🔥 Échauffement : ${s.warmup}`,
    ...lines,
    fit.finisher ? `🏁 ${fit.finisher}` : '',
    legDay(date) ? '🦵 Jour de jambes de la semaine (le seul) : placé ici pour récupérer avant la séance suivante.' : '',
    compact ? '' : '🧊 Retour au calme : 5 min d\'étirements. Douleur vive au dos = stop.',
    compact ? '' : '📱 Mode séance (séries, repos, charges) : app Dzaryx → SPORT',
  ].filter(Boolean).join('\n');
}

// ── Planification sur l'agenda ──────────────────────────────────────────────

/** Minutes vraiment libres dans le créneau sport (un RDV qui chevauche le raccourcit). */
function freeMinutes(e: AgendaEvent, all: AgendaEvent[]): number {
  const s = Date.parse(e.start.dateTime!), en = Date.parse(e.end.dateTime!);
  let cut = 0;
  for (const o of all) {
    if (o === e || !o.start.dateTime || !o.end.dateTime || o.transparency === 'transparent' || isSport(o)) continue;
    if (/^(🚗|🟢|🚿|⏰)/u.test(o.summary ?? '')) continue;
    const a = Math.max(s, Date.parse(o.start.dateTime)), b = Math.min(en, Date.parse(o.end.dateTime));
    if (b > a) cut += b - a;
  }
  return Math.max(0, Math.round((en - s - cut) / 60_000));
}

/** La séance de la rotation qui travaille le plus ses muscles prioritaires (FORME objectifs : 1er = plus de poids), à égalité la plus longue. */
async function bigSessionType(): Promise<SessionType | null> {
  const { kvGet } = await import('./app-store.js');
  const g = JSON.parse((await kvGet('kouider:forme:goals').catch(() => null)) ?? '{}') as { priority?: string[]; zones?: string[] };
  const prio = (g.priority?.length ? g.priority : g.zones ?? []).map(z => z.toLowerCase());
  const w = (m: string) => { const i = prio.indexOf(m.toLowerCase()); return i < 0 ? 0 : prio.length - i; };
  let best: SessionType | null = null, bestScore = -1;
  for (const t of ROTATION) {
    const s = SESSIONS[t]; if (!s) continue;
    // 08/12 : pondéré par les SÉRIES de chaque muscle (avant : simple présence → une séance pecs avec 1 pull-over battait DOS & BICEPS)
    const score = s.exercises.reduce((a, e) => a + e.sets * (w(e.muscle) || 0.2), 0);
    if (score > bestScore) { best = t; bestScore = score; }
  }
  return prio.length ? best : null;
}

/** La séance de ce jour fait-elle avancer la rotation ? `cur` = la séance qui venait normalement. */
export function advancesRotation(st: { overrides: Record<string, SessionType>; swapped?: Record<string, Swapped> }, date: string, cur: SessionType): boolean {
  const sw = st.swapped?.[date];
  if (sw) return sw.mode === 'skip';
  return !st.overrides[date] || st.overrides[date] === cur;
}
/** Nom réel de la séance d'un jour : celle qu'il a choisie / dictée, sinon celle du programme. */
const dayLabel = (date: string, type: SessionType): string => customMap[date]?.label ?? `${SESSIONS[type].label}${legDay(date) ? ' + JAMBES' : ''}`;

/** Donne une séance à chaque créneau sport des 7 prochains jours et l'écrit dans l'agenda (titre + détail). */
export async function planSportWeek(write = true): Promise<{ slots: Array<PlanSlot & { date: string }>; note: string }> {
  const st = await getState();
  const log = await readSportLog();
  const today = localNow().date;
  const evs = await listAgendaRange(new Date(localTs(today, '00:00')).toISOString(), new Date(localTs(addDays(today, 7), '23:59')).toISOString(), 250);
  if (!evs) return { slots: [], note: 'agenda FIK injoignable' };
  // 03/11 : jour annulé mais séance encore dans l'agenda (ex. 4/11 annulé sans que l'agenda suive) → on la retire ici
  if (write) for (const e of evs) {
    if (e.id && e.start.dateTime && st.skips[dateOf(e.start.dateTime)] && dateOf(e.start.dateTime) >= today
      && Date.parse(e.start.dateTime) > Date.now() && isSportOnly(e.summary)) await deleteAgendaEvent(e.id).catch(() => false);
  }
  const sport = evs.filter(isSport).filter(e => e.transparency !== 'transparent' && !st.skips[dateOf(e.start.dateTime!)]);
  const plan: Record<string, PlanSlot> = {};
  const fixed: Record<string, boolean> = {}, evOf: Record<string, AgendaEvent> = {};
  let idx = st.next; let changed = 0;
  for (const e of sport) {
    const date = dateOf(e.start.dateTime!);
    if (plan[date]) continue;                                    // un seul créneau sport par jour
    if (st.skips[date]) continue;
    if ((await routinePausedReason(date).catch(() => null))) continue;
    const doneLog = log.find(l => l.date === date);
    const type: SessionType = doneLog?.type ?? st.overrides[date] ?? ROTATION[idx % ROTATION.length]!;
    // 15/12 : séance faite ce matin mais pas encore clôturée (20h15) → elle compte déjà, sinon demain affichait la MÊME séance toute la journée
    if (st.history[date] !== 'done' && st.history[date] !== 'missed' && advancesRotation(st, date, ROTATION[idx % ROTATION.length]!)) idx++;   // séance choisie = celle qui venait → la rotation avance
    const minutes = Math.min(freeMinutes(e, evs), st.opts?.[date]?.minutes ?? 999);
    plan[date] = { type, eventId: e.id!, start: e.start.dateTime!, end: e.end.dateTime!, minutes, title: '' };
    fixed[date] = !!doneLog || !!st.overrides[date];
    evOf[date] = e;
  }
  // 05/11 Kouider : samedi = la séance prioritaire (même durée que les autres depuis le 16/12), celle qu'il a le plus besoin de développer
  // (ses priorités FORME, ex. dos > bras > pecs > abdos).
  const sat = Object.keys(plan).find(d => new Date(`${d}T12:00:00Z`).getUTCDay() === 6 && !fixed[d]);
  if (sat) {
    const big = await bigSessionType().catch(() => null);
    if (big && plan[sat]!.type !== big) {
      // Kouider : « elle peut être les autres jours aussi, si je dois la faire 2× » → le samedi la prend toujours ; elle reste aussi
      // en semaine (2×/semaine) SAUF si la séance du samedi disparaîtrait de la semaine : alors on échange les deux jours.
      const displaced = plan[sat]!.type;
      const elsewhere = Object.keys(plan).some(d => d !== sat && !st.swapped?.[d] && plan[d]!.type === displaced);   // 15/12 : sa séance à lui n'est pas celle du programme, même si elle occupe la même case
      const other = elsewhere ? undefined : Object.keys(plan).find(d => d !== sat && !fixed[d] && d >= today && plan[d]!.type === big);
      plan[sat]!.type = big;
      if (other) plan[other]!.type = displaced;
      // 11/11 : vendredi 13 ET samedi 14 = DOS & BICEPS (2 jours de suite, zéro récup) → la veille / le lendemain prend la séance remplacée
      for (const nb of [addDays(sat, -1), addDays(sat, 1)]) if (plan[nb] && !fixed[nb] && plan[nb]!.type === big) plan[nb]!.type = displaced;
    }
  }
  // 06/11 Kouider : « s'il voit que je fais moins souvent un truc il le met dans le programme » → muscle pas travaillé depuis 10 jours
  // et absent des 7 prochains jours = mis dans la prochaine séance libre (pas le samedi, pas une séance qu'il a choisie).
  const neg = await import('./forme-adapt.js').then(m => m.neglectedMuscles(10)).catch(() => [] as string[]);
  const usedNeg = new Set<string>();
  for (const m of neg) {
    if (Object.values(plan).some(p => (SESSIONS[p.type]?.muscles ?? []).includes(m as Muscle))) continue;
    const t = ROTATION.filter(r => (SESSIONS[r]?.muscles ?? []).includes(m as Muscle))
      .sort((a, b) => (SESSIONS[b]!.muscles.indexOf(m as Muscle) === 0 ? 1 : 0) - (SESSIONS[a]!.muscles.indexOf(m as Muscle) === 0 ? 1 : 0))[0];
    const d = Object.keys(plan).sort().find(x => !fixed[x] && x >= today && x !== sat && !usedNeg.has(x));
    if (t && d) { plan[d]!.type = t; usedNeg.add(d); console.log(`[sport] ${m} pas travaillé depuis 10 j → ${t} le ${d}`); }
  }
  // 31/12 : le jour de jambes de la semaine, recalculé à chaque plan (séance ratée ou déplacée → il suit). Pas le 1er jour de reprise.
  legMap = {};
  if (legsWeekly) {
    const legLogs = log.filter(didLegs).map(l => l.date).sort(), done = legLogs.length;
    const pick = pickLegDays({ planned: Object.keys(plan).filter(d => !log.some(l => l.date === d)), history: st.history, today, lastLegs: legLogs.at(-1) ?? null, horizon: addDays(today, 7),
      blocked: Object.keys(plan).filter(d => comeback(d)?.n === 1 || lowForm(d) || !!customMap[d]) });
    pick.forEach((d, i) => { legMap[d] = done + i; });
    if (st.legs) for (const [d, n] of Object.entries(st.legs)) if (d <= today && log.some(l => l.date === d)) legMap[d] = n;   // séance faite : gardée telle qu'elle était
  }
  st.legs = legMap;
  for (const [date, slot] of Object.entries(plan)) {
    const e = evOf[date]!, type = slot.type, minutes = slot.minutes;
    const lastSeg = (e.summary ?? '').includes(' — ') ? (e.summary ?? '').split(' — ').pop()!.trim() : '';
    const suffix = /salle|gym|fitness/i.test(lastSeg) ? lastSeg : 'salle';   // seul le lieu (« salle de Wemmel ») est gardé, jamais un morceau d'ancien nom de séance
    const title = `🏋️ ${dayLabel(date, type)}${comeback(date) ? ` (reprise ${comeback(date)!.n}/${comeback(date)!.of})` : inDeload(date) ? ' (allégée)' : lowForm(date) ? ' (courte)' : ''} — ${suffix}`;
    slot.title = title;
    if (write && e.id) {
      const base = (e.description ?? '').includes(MARK) ? (e.description ?? '').split(MARK).pop()! : (e.description ?? '');
      const desc = `${sessionText(type, minutes, log, true, date)}${MARK}${base}`.slice(0, 7000);
      if (e.summary !== title || e.description !== desc) {
        if (await updateAgendaEvent(e.id, { title, description: desc }).catch(() => false)) changed++;
      }
    }
  }
  st.plan = { ...Object.fromEntries(Object.entries(st.plan).filter(([d]) => d < today)), ...plan };
  st.plannedAt = Date.now();
  await saveState(st);
  return { slots: Object.entries(plan).map(([date, p]) => ({ date, ...p })), note: write ? `${changed} créneau(x) mis à jour dans l'agenda` : '' };
}

/** Clôture des jours passés : séance faite → rotation avance ; ratée → refaite au prochain créneau. */
async function closePastDays(st: SportState): Promise<string[]> {
  const today = localNow().date, now = Date.now();
  const log = await readSportLog();
  const missed: string[] = [];
  for (const [date, p] of Object.entries(st.plan).sort()) {
    if (st.history[date] || date > today || Date.parse(p.end) > now) continue;
    if (st.skips[date]) st.history[date] = 'skip';
    else if (!st.undone?.[date] && (log.some(l => l.date === date) || st.arrived[date])) { st.history[date] = 'done'; if (advancesRotation(st, date, ROTATION[st.next]!)) st.next = (st.next + 1) % ROTATION.length; }
    // 17/12 : les 3 séances de la semaine restent faites ou faisables → celle-ci était un bonus : reportée, pas « ratée »
    else if (bonusDay(st, log, date)) st.history[date] = 'skip';
    else { st.history[date] = 'missed'; if (st.swapped?.[date]?.mode === 'skip') st.next = (st.next + 1) % ROTATION.length; missed.push(`${dayLabel(date, p.type)} du ${date.slice(8)}/${date.slice(5, 7)}`); }
  }
  return missed;
}

/** Les 3 séances de la semaine sont-elles faites / encore faisables sans celle de ce jour ? */
function bonusDay(st: SportState, log: SessionLog[], date: string): boolean {
  const mon = mondayOf(date), sun = addDays(mon, 6);
  const later = Object.keys(st.plan).filter(d => d > date && d <= sun && !st.skips[d]).length;
  return missIsBonus(doneDates(st, log, mon, sun).filter(d => d !== date).length, later);
}

/** Séance prévue un jour donné (texte complet) — pour le plan du coach et l'outil. */
export async function sportSessionFor(date: string): Promise<string | null> {
  const st = await getState();
  const p = st.plan[date];
  if (!p && new Date(`${date}T12:00:00Z`).getUTCDay() === 4) return 'Jeudi : magasin, pas de séance à la salle.';   // 16/12 « pas de sport (fatigue) » un jour de travail
  if (!p) return st.skips[date] ? `Pas de sport ce jour-là (${st.skips[date]}).` : null;
  return `${hm(Date.parse(p.start))}–${hm(Date.parse(p.end))} · ${sessionText(p.type, p.minutes, await readSportLog(), false, date)}`;
}

// ── Rappels : départ, arrivée, « tu as oublié » ─────────────────────────────

async function gymPoint(): Promise<{ lat: number; lng: number; address: string } | null> {
  const cfg = await getRoutineConfig();
  const g = await geocode(cfg.addresses.gym);
  return g ? { ...g, address: cfg.addresses.gym } : null;
}
const nav = (p: { lat: number; lng: number }) => `🧭 Waze : https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`;   // Waze seulement (Kouider 20/10)
const sayTime = (ts: number) => hm(ts).replace('h', ' h ');

async function alertOnce(st: SportState, date: string, kind: string): Promise<boolean> {
  const list = st.alerts[date] ?? [];
  if (list.includes(kind)) return false;
  st.alerts[date] = [...list, kind];
  await saveState(st);
  return true;
}

/** Playlist de la séance du jour, une seule fois par jour (départ de la maison, rappel de départ ou arrivée). */
export async function sendSportPlaylist(date = localNow().date): Promise<boolean> {
  const text = await playlistOnce(date);
  if (text) await queueTelegramMessage(text);
  return !!text;
}
async function playlistOnce(date: string): Promise<string> {
  const st = await getState();
  const p = st.plan[date];
  if (!st.settings.playlist || st.skips[date] || !(await alertOnce(st, date, 'playlist'))) return '';
  const { sportPlaylistText } = await import('./presence.js');
  return sportPlaylistText(p?.type ?? 'push', p ? dayLabel(date, p.type) : undefined);
}

/** Appelée par departures.ts au moment du message « pars à… » d'un créneau sport : séance + lien Waze + appel. */
export async function sportDepartureNotice(o: { start: number; leaveBy: number; minutes: number; traffic: string; head: string }): Promise<void> {
  const st = await getState();
  const date = localNow(o.start).date;
  if (st.skips[date] || !(await alertOnce(st, date, 'depart'))) { await queueTelegramMessage(o.head); return; }
  const p = st.plan[date];
  const label = p ? { ...SESSIONS[p.type], label: dayLabel(date, p.type) } : null;
  // 17/12 : 4 messages d'un coup à 05h30 (dont Waze 2 fois) → UN seul : départ + Waze, séance, musique
  const session = p ? `🏋️ Aujourd'hui : ${sessionText(p.type, p.minutes, await readSportLog().catch(() => []), true, date)}` : '';
  const music = await playlistOnce(date).catch(() => '');
  const all = [o.head, session, music].filter(Boolean).join('\n\n');
  if (all.length <= 3900) await queueTelegramMessage(all);
  else { await queueTelegramMessage([o.head, session].filter(Boolean).join('\n\n').slice(0, 3900)); if (music) await queueTelegramMessage(music); }
  if (!st.settings.callBefore || await getPendingCall('kouider') || await routineCalledRecently(15)) return;
  await callOwner(`C'est l'heure du sport champion ! Aujourd'hui c'est ${label ? label.label.toLowerCase() : 'ta séance'}. Pars à ${sayTime(o.leaveBy)}, il y a ${o.minutes} minutes de route,${o.traffic.replace(/[🔴🟡🟢]/gu, '')}. Je t'ai envoyé le lien Waze de la salle et ta séance sur Telegram. Allez, on y va !`);
}

/** 23/11 Kouider : « tous les lundis quand j'arrive à la salle (ma position Telegram), rappelle-moi de faire la balance » →
 *  lundi, GPS frais à la salle, pas encore de composition notée ce jour → UN message Telegram (pas d'appel : lundi sans appel). */
/** 11/12 Kouider (« le rappel de pesée doit être à la salle à chaque fois que je vais m'entraîner ») : à CHAQUE arrivée à la salle,
 *  s'il n'a pas de pesée du jour → monter sur la balance de la salle AVANT l'effort. Une fois par jour (même drapeau que le rappel du lundi). */
export async function gymScaleLine(date = localNow().date): Promise<string> {
  const flag = `kouider:forme:scale_reminded:${date}`;
  if (await kvGet(flag).catch(() => null)) return '';
  const days = JSON.parse((await kvGet('kouider:forme:days').catch(() => null)) ?? '{}') as Record<string, { weight?: number; compo?: unknown }>;
  await kvSet(flag, '1').catch(() => {});
  if (days[date]?.weight) return '';
  return `⚖️ AVANT DE COMMENCER : monte sur la balance de la salle (avant l'effort, sans manger si possible).
Envoie-moi la capture (ou juste « 75,2 kg ») : je la note dans FORME → Sèche. C'est ce qui me donne ta vraie courbe.`;
}

async function mondayScaleReminder(): Promise<void> {
  const { date } = localNow();
  if (new Date(`${date}T12:00:00Z`).getUTCDay() !== 1) return;
  const flag = `kouider:forme:scale_reminded:${date}`;
  if (await kvGet(flag).catch(() => null)) return;
  const gym = await gymPoint(); if (!gym) return;
  const loc = await getLocation('kouider').catch(() => null);
  if (!loc || Date.now() - Date.parse(loc.updated_at) > 15 * 60_000 || km({ lat: loc.lat, lng: loc.lng }, gym) >= GYM_RADIUS_KM) return;
  const days = JSON.parse((await kvGet('kouider:forme:days').catch(() => null)) ?? '{}') as Record<string, { compo?: unknown }>;
  await kvSet(flag, '1').catch(() => {});
  if (days[date]?.compo) return;
  await queueTelegramMessage(`⚖️ C'est lundi : avant ta séance, passe sur la balance de la salle (composition corporelle), à jeun et avant l'effort.
Envoie-moi la capture ici : je la note dans FORME → Sèche et je te dis si tu perds bien du gras sans perdre de muscle.`);
}

/** Toutes les 5 min : arrivé à la salle → séance sur Telegram ; séance commencée et GPS loin → appel « tu as oublié ? ». */
export async function jobSportWatch(): Promise<void> {
  await import('./gym-live.js').then(m => m.liveTick()).catch(e => console.warn('[gym-live]', e instanceof Error ? e.message : e));
  await mondayScaleReminder().catch(e => console.warn('[sport] balance lundi', e instanceof Error ? e.message : e));
  let st = await getState();
  if (!st.plannedAt || Date.now() - st.plannedAt > 3 * 3600_000) { await planSportWeek(true).catch(() => null); st = await getState(); }
  await askIfWell(st).catch(e => console.warn('[sport] guéri ?', e instanceof Error ? e.message : e));
  if (!st.settings.gymCheck) return;
  const { date } = localNow();
  const p = st.plan[date];
  if (!p || st.skips[date] || st.arrived[date]) return;
  if (await routinePausedReason(date).catch(() => null)) return;
  const now = Date.now(), start = Date.parse(p.start), end = Date.parse(p.end);
  if (now < start - 25 * 60_000 || now > end) return;
  const gym = await gymPoint();
  if (!gym) return;
  const loc = await getLocation('kouider').catch(() => null);
  const fresh = loc && now - Date.parse(loc.updated_at) < 15 * 60_000 ? { lat: loc.lat, lng: loc.lng } : null;
  const s = { ...SESSIONS[p.type], label: dayLabel(date, p.type) };

  if (fresh && km(fresh, gym) < GYM_RADIUS_KM) {
    st.arrived[date] = now;
    await saveState(st);
    const live = await import('./gym-live.js').then(m => m.startLive(date, now)).catch(() => '');
    const scale = await gymScaleLine(date).catch(() => '');
    const text = `💪 Bien arrivé à la salle ! C'est parti pour ${s.label}.${scale ? `\n\n${scale}` : ''}\n\n${sessionText(p.type, p.minutes, await readSportLog(), false, date)}${live ? `\n\n${live}` : ''}`;
    await queueTelegramMessage(text);
    await sendSportPlaylist(date).catch(() => null);
    emitProactive(`💪 ${s.label} — ta séance est prête`, 'reminder', text, 'kouider', 'sport');
    return;
  }
  if (now < start + 10 * 60_000) return;
  // 27/11 : GPS figé pendant la séance (dernier point 05h30) → arrivée jamais vue ; à 07h00 sur le retour, appel
  // « tu n'es pas à la salle » alors que le bilan 9/10 était parti à 06h46. Séance notée (bilan, journal, app) = il y est allé.
  const doneToday = await import('./sport-review.js').then(m => m.getReview(date)).catch(() => null)
    || (await readSportLog()).some(l => l.date === date)
    || await import('./gym-live.js').then(m => m.appProgress()).catch(() => null);
  if (doneToday) { st.arrived[date] = st.arrived[date] ?? now; await saveState(st); return; }
  if (fresh) {
    // 17/12 : 3 séances déjà faites cette semaine = bonus → silence ; encore faisable plus tard → un message, pas d'appel
    const wkLog = await readSportLog();
    const bonus = bonusDay(st, wkLog, date);
    if (bonus && doneDates(st, wkLog, mondayOf(date), addDays(mondayOf(date), 6)).length >= SESSIONS_TARGET) return;
    if (!(await alertOnce(st, date, 'forgot'))) return;
    const dist = km(fresh, gym);
    const t = await drive(fresh, gym);
    await queueTelegramMessage(`⏰ Ta séance ${s.label} a commencé à ${hm(start)} et tu n'es pas à la salle (tu es à ${dist.toFixed(1)} km${t ? `, ${t.min} min de route` : ''}).\nTu as oublié ? Itinéraire depuis où tu es :\n${nav(gym)}\nSi tu ne peux pas aujourd'hui, dis-moi « pas de sport aujourd'hui » : je décale la séance.`);
    emitProactive(`⏰ Tu as oublié le sport ? ${s.label} a commencé à ${hm(start)}`, 'reminder', undefined, 'kouider', 'sport');
    if (!bonus && !(await getPendingCall('kouider'))) {
      await callOwner(`Kouider, c'est Dzaryx. Ta séance ${s.label.toLowerCase()} a commencé à ${sayTime(start)} et je vois que tu n'es pas à la salle, tu es à ${dist < 10 ? dist.toFixed(1).replace('.', ' virgule ') : Math.round(dist)} kilomètres${t ? `, soit ${t.min} minutes de route` : ''}. Tu as oublié le sport ? Je t'ai envoyé le lien Waze sur Telegram. Si tu ne peux pas aujourd'hui, dis-le-moi et je décale ta séance.`);
    }
  } else if (await alertOnce(st, date, 'nogps')) {
    await queueTelegramMessage(`🏋️ Ta séance ${s.label} a commencé à ${hm(start)} — tu es bien à la salle ?\nJe n'ai pas ta position : partage ta position en direct dans ce chat (📎 → Position → « jusqu'à désactivation ») et je vérifie tout seul, sans te déranger.`);
  }
}

/** Séance du jour pour l'assistant GPS (presence.ts). */
/** Séances prévues à partir d'aujourd'hui (sans relire l'agenda). */
export async function plannedSlots(): Promise<Array<PlanSlot & { date: string }>> {
  const st = await getState(), { date } = localNow();
  return Object.entries(st.plan).filter(([d]) => d >= date && !st.skips[d]).sort(([a], [b]) => a.localeCompare(b)).map(([d, p]) => ({ date: d, ...p }));
}
export async function sportToday(day?: string): Promise<{ date: string; slot: PlanSlot | null; label: string | null; arrived: boolean; skipped: boolean }> {
  const st = await getState();
  const date = day ?? localNow().date;   // 30/11 : le message du soir parlait de DEMAIN avec la séance d'AUJOURD'HUI
  const slot = st.plan[date] ?? null;
  return { date, slot, label: slot ? dayLabel(date, slot.type) : null, arrived: !!st.arrived[date], skipped: !!st.skips[date] };
}

/** 16/12 : « ta séance est quasi finie, comment tu t'es senti ? » et « séance DOS faite à 6 h » alors qu'il n'y était pas allé.
 *  Prévu ≠ fait : ce que Dzaryx a le droit d'affirmer sur la séance d'aujourd'hui. */
export async function sportStatusLine(): Promise<string> {
  const st = await getState(), { date } = localNow(), p = st.plan[date];
  if (st.skips[date]) return 'SÉANCE DU JOUR : ANNULÉE. Ne parle d\'aucune séance aujourd\'hui.';
  const review = await import('./sport-review.js').then(m => m.getReview(date)).catch(() => null);
  const allLog = await readSportLog().catch(() => [] as SessionLog[]);
  const logged = allLog.some(l => l.date === date && l.sets.length > 0);
  if (review || logged) return 'SÉANCE DU JOUR : FAITE (séries notées).';
  if (!p) return 'SÉANCE DU JOUR : aucune prévue.';
  const label = dayLabel(date, p.type), start = Date.parse(p.start), end = Date.parse(p.end);
  if (st.arrived[date]) return `SÉANCE DU JOUR (${label}) : il est ARRIVÉ à la salle${Date.now() > end ? ', séance terminée (séries pas notées)' : ', en cours'}.`;
  if (Date.now() < start + 10 * 60_000) return `SÉANCE DU JOUR (${label}) : prévue à ${hm(start)}, pas encore commencée.`;
  return `SÉANCE DU JOUR (${label}) : prévue à ${hm(start)} mais PAS FAITE (aucune arrivée à la salle, aucune série notée). ${bonusDay(st, allLog, date) ? 'Elle est en BONUS (objectif = 3 séances par semaine, encore tenable sans elle) : ce n\'est PAS une séance ratée. ' : ''}INTERDIT de dire qu'elle est faite, en cours ou finie, ou de demander comment elle s'est passée ; ne la lui reproche pas non plus.`;
}

const CHAIN = /^(🚗 Trajet → salle|🏋️|🚗 Retour maison|🚿 Douche)/u;

/** Arrivée EN AVANCE confirmée par Kouider (GPS + « oui ») : séance validée maintenant, plus d'alerte départ/« oublié »,
 *  et la matinée de l'agenda (trajet, séance, retour, douche) avancée d'autant. Le petit-déj en famille et le travail ne bougent pas. */
export async function confirmGymArrival(at = Date.now()): Promise<{ text: string; shifted: string[] }> {
  const st = await getState();
  const { date } = localNow(at);
  st.arrived[date] = at;
  st.alerts[date] = [...new Set([...(st.alerts[date] ?? []), 'depart', 'forgot', 'nogps'])];
  const p = st.plan[date];
  const shifted: string[] = [];
  if (p) {
    const delta = at - Date.parse(p.start);
    if (delta < -10 * 60_000) {
      const evs = await listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString(), 60).catch(() => null);
      for (const e of evs ?? []) {
        if (!e.id || !e.start.dateTime || !e.end.dateTime || !CHAIN.test(e.summary ?? '')) continue;
        const s = new Date(Date.parse(e.start.dateTime) + delta).toISOString(), en = new Date(Date.parse(e.end.dateTime) + delta).toISOString();
        if (await updateAgendaEvent(e.id, { start: s, end: en }).catch(() => false)) shifted.push(`${(e.summary ?? '').split(' — ')[0]} ${hm(Date.parse(s))}`);
        await kvSet(`dep:${e.id}`, JSON.stringify({ done: true }), 86_400).catch(() => {});   // plus de « pars à… » ni d'appel
        if (e.id === p.eventId) { p.start = s; p.end = en; }
      }
    }
  }
  await saveState(st);
  const s = p ? { ...SESSIONS[p.type], label: dayLabel(date, p.type) } : null;
  const live = p ? await import('./gym-live.js').then(m => m.startLive(date, at)).catch(() => '') : '';
  const scale = await gymScaleLine(date).catch(() => '');
  const text = p && s
    ? `💪 ${s.label} — validée à ${hm(at)}.${scale ? `\n\n${scale}` : ''}\n\n${sessionText(p.type, p.minutes, await readSportLog(), false, date)}${live ? `\n\n${live}` : ''}`
    : `💪 Séance hors programme notée à ${hm(at)}. Dis-moi ce que tu fais (ex. « 4×10 squat à 40 kg ») et je le note.`;
  return { text, shifted };
}

/** 20h15 : clôture du jour, planning des 7 jours dans l'agenda (avant le plan du coach de 20h30). */
export async function jobSportPlan(): Promise<void> {
  const st = await getState();
  const missed = await closePastDays(st);
  const deloadMsg = await checkDeload(st).catch(() => null);
  await saveState(st);
  const r = await planSportWeek(true);
  if (deloadMsg) await queueTelegramMessage(deloadMsg);
  if (missed.length) {
    const next = r.slots.find(s => s.date > localNow().date);
    await queueTelegramMessage(`🏋️ Séance pas faite : ${missed.join(', ')}. Pas grave, elle n'est pas perdue : elle passe ${next ? `au prochain créneau (${new Date(next.start).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long' })} ${hm(Date.parse(next.start))})` : 'au prochain créneau'}. 💪`);
  }
  console.log(`[sport] plan : ${r.slots.length} séances, ${r.note}${missed.length ? `, ratées : ${missed.join(', ')}` : ''}`);
}

// ── Notes de séance + stats ─────────────────────────────────────────────────

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ');
/** 17/11 (Kouider : « curl barre 30 kg pas noté en record ») : le même exercice a plusieurs identifiants (« pull_curl_barre » du
 *  programme, « Barbell_Curl~xyz » ajouté par photo / liste). Records et comparaisons se font sur le NOM de l'exercice. */
export async function exKeyer(extra: Record<string, string> = {}): Promise<{ key: (id: string) => string; name: (id: string) => string }> {
  let names: Record<string, string> = {};
  try { names = JSON.parse((await kvGet('kouider:sport:exnames')) ?? '{}') as Record<string, string>; } catch { /* vide */ }
  for (const [k, v] of Object.entries(extra)) names[k.replace(/~.*$/, '')] = v;
  const all = ALL_EXERCISES();
  const name = (id: string) => { const b = id.replace(/~.*$/, ''); return names[b] ?? all.find(e => e.id === b)?.name ?? b.replace(/^(push|pull|legs|lib)_/, '').replace(/_/g, ' '); };
  return { name, key: (id: string) => norm(name(id)).replace(/\s+/g, ' ').trim() || id };
}
/** 09/11 — deux noms désignent-ils VRAIMENT le même exercice ? « Développé couché (barre) » était rapproché de « Développé couché
 *  haltères » (2 mots en commun) → photo d'haltères et historique de charges mélangé ; « Écarté assis machine » prenait la photo du
 *  développé incliné. Si le matériel, le mouvement ou l'inclinaison sont nommés des deux côtés et diffèrent, ce n'est pas le même. */
const MOVE_FAMILIES: RegExp[][] = [
  [/\bbarre\b|barbell/, /haltere|dumbbell/, /machine|convergent/, /poulie|cable|corde/, /elastique|bande/, /smith/, /kettlebell/],
  [/developpe|press\b/, /ecarte|butterfly|pec deck|fly\b/, /curl/, /tirage|pulldown/, /rowing|\brow\b/, /elevation/, /extension/, /squat/, /fente/, /pompe/, /dips/, /traction/, /planche|gainage/, /crunch/, /pull ?over/, /face pull/],
  [/incline/, /decline/, /couche/, /militaire|epaules?\b/],
];
export function sameMove(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  return MOVE_FAMILIES.every(fam => { const i = fam.findIndex(r => r.test(x)), j = fam.findIndex(r => r.test(y)); return i < 0 || j < 0 || i === j; });
}
/** Nom d'origine de l'exercice de base qui porte cet identifiant (pour savoir si sa photo convient au nom affiché). */
const baseNameOf = (id: string): string | null => Object.values(DEFAULT_SESSIONS).flatMap(x => x.exercises).find(e => e.id === id)?.name ?? null;
// 20/11 Kouider : « Curl pupitre (haltères) » montrait un curl debout, « Écarté poulie vis-à-vis » le papillon → le nom précis (exercise-lib KNOWN) passe d'abord
// 12/12 « l'image correspond pas » : « Curl poignets assis » (rattaché à db_curl) gardait la photo du curl biceps → sans photo SÛRE on renvoie []
// et fillDemos cherche le nom exact ; plus jamais la photo de l'exercice de base sous un autre nom.
const demoFor = (e: { id: string; name: string }): string[] => {
  const sure = chosenPhoto(e.name) ?? libraryPhoto(e.id);
  if (sure) return sure;
  const b = baseNameOf(e.id);
  if (b && sameName(b, e.name) && DEMO[e.id]) return demoOf(e.id);
  const k = knownExerciseId(e.name);
  return k ? [0, 1].map(i => `${DEMO_BASE}/${k}/${i}.jpg`) : [];
};

function findExerciseIn(list: Exercise[], q: string, minScore = 1): Exercise | null {
  const n = norm(q);
  const byId = list.find(e => e.id === q);
  if (byId) return byId;
  let best: Exercise | null = null; let score = 0;
  for (const e of list) {
    const words = [...new Set(norm(`${e.name} ${e.alt.join(' ')}`).split(/\s+/).filter(w => w.length > 3))];
    const sc = words.filter(w => n.includes(w)).length;
    if (sc > score) { score = sc; best = e; }
  }
  return score >= minScore ? best : null;
}
export function findExercise(q: string): Exercise | null {
  return findExerciseIn(ALL_EXERCISES(), q);
}

/** Enregistre une séance (ou ajoute des séries à celle du jour). Retourne les records battus. */
/** 17/11 (Kouider : « il est encore noté comme épaule ») : la case du programme (« legs » = ÉPAULES dans son programme) ne dit pas
 *  ce qu'il a VRAIMENT fait. Ordre : nom enregistré avec la séance → séance du jour personnalisée → bilan → muscles travaillés. */
export async function sessionLabel(l: SessionLog): Promise<string> {
  if (l.label) return l.label;
  if (customMap[l.date]?.label) return customMap[l.date]!.label;
  const rv = await kvGet(`kouider:sport:review:${l.date}`).catch(() => null);
  if (rv) { try { const r = JSON.parse(rv) as { label?: string }; if (r.label) return r.label; } catch { /* */ } }
  const all = ALL_EXERCISES();
  const cnt = new Map<string, number>();
  for (const z of l.sets) { const m = all.find(e => e.id === z.ex.replace(/~.*$/, ''))?.muscle; if (m) cnt.set(m, (cnt.get(m) ?? 0) + 1); }
  const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).filter(([, n], i, arr) => i < 2 && n >= (arr[0]![1] / 3)).map(([m]) => MUSCLE_LABEL[m] ?? m);
  return top.length ? top.join(' & ').toUpperCase() : SESSIONS[l.type].label;
}
const MUSCLE_LABEL: Record<string, string> = { pecs: 'Pectoraux', dos: 'Dos', epaules: 'Épaules', bras: 'Bras', jambes: 'Jambes', abdos: 'Abdos', cardio: 'Cardio' };

export async function logSportSession(entry0: Omit<SessionLog, 'at'> & { at?: string; names?: Record<string, string> }): Promise<{ prs: string[]; total: number }> {
  const { names: _n, ...entry } = entry0; void _n;
  const log = await readSportLog();
  const prev = [...log];
  const i = log.findIndex(l => l.date === entry.date);
  // 17/11 : 2 séances différentes le même jour (« JAMBES » puis « Abdos ») → les deux noms restent
  const lab = i >= 0 && entry.label && log[i]!.label && log[i]!.label !== entry.label && entry.sets.length && log[i]!.sets.length ? `${log[i]!.label} + ${entry.label}`.slice(0, 80) : entry.label ?? (i >= 0 ? log[i]!.label : undefined);
  const merged: SessionLog = i >= 0
    ? { ...log[i]!, ...entry, sets: [...log[i]!.sets, ...entry.sets], at: log[i]!.at, ...(lab ? { label: lab } : {}) }
    : { ...entry, at: entry.at ?? new Date().toISOString() };
  if (i >= 0) log[i] = merged; else log.push(merged);
  await kvSet(LOG_KEY, JSON.stringify(log.slice(-300)));
  const st = await getState();
  if (st.undone?.[entry.date]) { delete st.undone[entry.date]; await saveState(st); }
  if (!st.history[entry.date] || st.history[entry.date] === 'missed') {
    if (st.history[entry.date] === 'missed') st.history[entry.date] = 'done';
    await saveState(st);
  }
  // 27/11 : la 1re série au-dessus du record était gardée (« Pull-over 13.5 kg ») alors que le bilan disait 15.8 kg → la plus lourde
  const best = new Map<string, { name: string; kg: number }>();
  const kx = await exKeyer(entry0.names ?? {});
  for (const s of entry.sets) {
    if (s.kg == null || s.tech) continue;   // technique à perfectionner = pas un record
    const before = prev.flatMap(l => l.sets).filter(x => kx.key(x.ex) === kx.key(s.ex) && x.kg != null).map(x => x.kg!);
    const k = kx.key(s.ex);
    // 30/11 : machine d'assistance (tractions / dips assistés) → moins de kg = moins d'aide = record
    const assisted = /assist/i.test(kx.name(s.ex));
    const beats = assisted ? s.kg < Math.min(...before) && s.kg < (best.get(k)?.kg ?? Infinity) : s.kg > Math.max(...before) && s.kg > (best.get(k)?.kg ?? 0);
    if (before.length && beats) best.set(k, { name: kx.name(s.ex), kg: s.kg });
  }
  const prs = [...best.values()].map(b => `${b.name} : ${b.kg} kg`);
  // 30/11 (Kouider : « il doit me noter tous les records que je fais dans les séances ») : au poids du corps (tractions, pompes,
  // dips…) il n'y a pas de kg → le record = le plus de répétitions sur une série. Liste complète : forme-records.ts.
  const bw = new Map<string, { name: string; reps: number }>();
  for (const s of entry.sets) {
    if ((s.kg ?? 0) > 0 || !s.reps) continue;
    const k = kx.key(s.ex);
    if (prev.flatMap(l => l.sets).some(x => kx.key(x.ex) === k && (x.kg ?? 0) > 0) && !/traction|pompe|dips|relev|gainage|crunch|abdo|planche/i.test(kx.name(s.ex))) continue;   // machine notée sans kg = oubli
    const before = prev.flatMap(l => l.sets).filter(x => kx.key(x.ex) === k && !((x.kg ?? 0) > 0) && x.reps).map(x => x.reps!);
    if (before.length && s.reps > Math.max(...before) && s.reps > (bw.get(k)?.reps ?? 0)) bw.set(k, { name: kx.name(s.ex), reps: s.reps });
  }
  prs.push(...[...bw.values()].map(b => `${b.name} : ${b.reps} répétitions (poids du corps)`));
  return { prs, total: merged.sets.length };
}

/**
 * 10/11 — corriger un ancien poids mal noté (Kouider : « 30 kg » le 09/11 au développé incliné, jamais fait → il doit pouvoir
 * le changer lui-même depuis la colonne PRÉCÉDENT). Toutes les séries de CET exercice, CE jour-là, passent au vrai poids.
 * `day` = « jj/mm » (ce que l'app affiche) ; sans date = la dernière séance où l'exercice a un poids.
 * `higher` = autres jours où un poids plus lourd reste noté (l'app demande s'ils sont faux aussi) ; `best` = record restant.
 */
export interface KgFix { date: string | null; fixed: number; higher: Array<{ date: string; kg: number }>; best: number }
export function fixKgIn<T extends { date: string; kg?: number }>(sets: T[], kg: number, o: { date?: string; day?: string }): KgFix {
  const withKg = sets.filter(x => x.kg != null);
  const md = o.day && /^\d\d\/\d\d$/.test(o.day) ? `-${o.day.slice(3)}-${o.day.slice(0, 2)}` : null;
  const date = o.date ?? [...withKg].reverse().find(x => !md || x.date.endsWith(md))?.date ?? null;
  let fixed = 0;
  if (date) for (const x of withKg) if (x.date === date && x.kg !== kg) { x.kg = kg; fixed++; }
  const tops = new Map<string, number>();
  for (const x of withKg) tops.set(x.date, Math.max(tops.get(x.date) ?? 0, x.kg!));
  return { date, fixed, higher: [...tops].filter(([d, k]) => d !== date && k > kg).map(([d, k]) => ({ date: d, kg: k })), best: Math.max(0, ...tops.values()) };
}
export async function fixSportKg(ex: string, kg: number, o: { date?: string; day?: string }): Promise<KgFix> {
  const log = await readSportLog();
  const flat = log.flatMap(l => l.sets.filter(x => x.ex === ex).map(x => ({ date: l.date, kg: x.kg, ref: x })));
  const r = fixKgIn(flat, kg, o);
  if (r.fixed) { for (const f of flat) if (f.kg != null) f.ref.kg = f.kg; await kvSet(LOG_KEY, JSON.stringify(log.slice(-300))); }
  return r;
}

const RECOVERY_H: Record<Muscle, number> = { pecs: 72, dos: 72, jambes: 72, epaules: 48, bras: 48, abdos: 24, cardio: 24 };

/** 01/01/2027 : la page attendait ~10 s que l'agenda Google soit relu, à chaque ouverture après 30 min. Planning d'AUJOURD'HUI de moins de 6 h :
 *  affiché tout de suite, et recalculé derrière. Trop vieux ou d'hier : on attend, comme avant. true = le planning vient d'être refait. */
let planning: Promise<unknown> | null = null;
export const planAge = (plannedAt: number | undefined, now = Date.now()): 'frais' | 'derriere' | 'attendre' =>
  !plannedAt || now - plannedAt > 6 * 3600_000 || localNow(plannedAt).date !== localNow(now).date ? 'attendre' : now - plannedAt > 30 * 60_000 ? 'derriere' : 'frais';
async function freshPlan(st: { plannedAt?: number }): Promise<boolean> {
  const a = planAge(st.plannedAt); if (a === 'frais') return false;
  planning ??= planSportWeek(true).catch(() => null).finally(() => { planning = null; });
  if (a === 'derriere') return false;
  await planning; return true;
}

export async function sportOverview() {
  let st = await getState();
  if (await freshPlan(st)) st = await getState();
  const log = await readSportLog();
  const today = localNow().date;
  // 07/11 Kouider : « il note ma séance d'aujourd'hui comme faite alors qu'elle est pas faite » → arrivé à la salle (GPS) = « en cours »,
  // faite seulement quand la séance est enregistrée / notée, ou une fois l'heure de fin passée ; décochée à la main = jamais faite.
  const dayStatus = (d: string): 'done' | 'missed' | 'skip' | 'en_cours' | null => {
    // 24/11 : séance MAISON faite un jour annulé (« pas de salle ») → le jour est fait ; la séance de salle reste pour la prochaine fois
    if (st.skips[d] && !st.undone?.[d] && log.some(l => l.date === d && l.sets.length)) return 'done';
    if (st.skips[d]) return 'skip';
    if (st.undone?.[d]) return d < today ? 'missed' : null;
    if (log.some(l => l.date === d)) return 'done';
    if (st.arrived[d]) { const p = st.plan[d]; return !p || Date.parse(p.end) <= Date.now() ? 'done' : 'en_cours'; }
    return st.history[d] ?? null;
  };
  const mon = addDays(today, -((localNow().weekday + 6) % 7));
  const past = Array.from({ length: 7 }, (_, i) => addDays(mon, i)).filter(d => d < today).map(d => {
    const p = st.plan[d], t = p?.type ?? (log.find(l => l.date === d)?.type ?? null);
    return { date: d, type: t, label: t ? dayLabel(d, t) : null, swapped: swapInfo(st, d), emoji: t ? SESSIONS[t].emoji : null, start: p?.start ?? null, end: p?.end ?? null, minutes: p?.minutes ?? null, skip: st.skips[d] ?? null, status: dayStatus(d) };
  });
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map(d => {
    const p = st.plan[d];
    return { date: d, type: p?.type ?? null, label: p ? dayLabel(d, p.type) : null, swapped: swapInfo(st, d), emoji: p ? customMap[d]?.emoji ?? SESSIONS[p.type].emoji : null,
      start: p?.start ?? null, end: p?.end ?? null, minutes: p?.minutes ?? null, skip: st.skips[d] ?? null,
      status: dayStatus(d) };
  });
  const sessionOf = (date: string) => {
    const p = st.plan[date];
    if (!p) return null;
    const fit = fitSession(p.type, p.minutes, date);
    // 01/12 Kouider : « je vois pas la séance cardio sur l'app FORME » → le cardio de fin devient le DERNIER exercice
    // (chrono en minutes dans le mode séance, compté dans « Cardio — … »), au lieu d'une ligne de texte jamais affichée.
    if (fit.finisher && !fit.exercises.slice(-1).some(e => e.muscle === 'cardio')) {
      const min = Number(/(\d{1,3}) min/.exec(fit.finisher)?.[1] ?? 10), hiit = /fractionn/i.test(fit.finisher);
      fit.exercises.push(hiit
        ? ex('cardio_fin_hiit', 'Cardio fin — Fractionné vélo', 'cardio', 1, `${min} min`, 0, '30 s fort / 60 s facile, au vélo ou au rameur. Ça brûle le gras sans manger ton muscle.', ['Rameur'])
        : ex('cardio_fin_tapis', 'Cardio fin — Tapis incliné', 'cardio', 1, `${min} min`, 0, 'Pente 10-12 %, 5,5 km/h, sans te tenir aux barres. Allure où tu peux parler en phrases courtes (zone 2) : c\'est ce qui fait fondre le ventre.', ['Elliptique', 'Vélo']));
      fit.finisher = undefined;
    }
    return { date, type: p.type, ...SESSIONS[p.type], ...(customMap[date] ? { label: customMap[date]!.label, focus: customMap[date]!.focus, custom: customMap[date]!.why, ...(customMap[date]!.warmup ? { warmup: customMap[date]!.warmup } : {}), ...(customMap[date]!.emoji ? { emoji: customMap[date]!.emoji } : {}) } : {}), swapped: swapInfo(st, date), opts: st.opts?.[date] ?? {}, comeback: backInfo(date), deload: fit.deload, low: fit.low, form: st.form[date] ?? null, exercises: fit.exercises.map(e => ({ ...e, suggestion: suggestFor(e, log, date), timed: isTimed(e), demo: demoFor(e), video: videoOf(e.name) })),
      finisher: fit.finisher ?? null, estMin: fit.estMin, start: p.start, end: p.end, minutes: p.minutes, arrived: st.arrived[date] ?? null };
  };
  const nextDate = week.find(w => w.type && w.status !== 'done' && (w.date > today || Date.parse(w.end!) > Date.now()))?.date;
  // Récupération par muscle (heures depuis le dernier travail)
  const lastHit: Partial<Record<Muscle, number>> = {};
  for (const l of log) {
    const t = Date.parse(l.at);
    const muscles = new Set<Muscle>(l.sets.map(s => findExercise(s.ex)?.muscle).filter(Boolean) as Muscle[]);
    if (!muscles.size) SESSIONS[l.type].muscles.forEach(m => muscles.add(m));
    for (const m of muscles) lastHit[m] = Math.max(lastHit[m] ?? 0, t);
  }
  const recovery = (Object.keys(RECOVERY_H) as Muscle[]).map(m => ({ muscle: m, pct: lastHit[m] ? Math.min(100, Math.round((Date.now() - lastHit[m]!) / 3600_000 / RECOVERY_H[m] * 100)) : 100 }));
  // Stats
  const hist = Object.entries(st.history).sort().map(([, v]) => v).filter(v => v !== 'skip');
  let streak = 0;
  for (let i = hist.length - 1; i >= 0 && hist[i] === 'done'; i--) streak++;
  const month = today.slice(0, 7);
  const volume = (l: SessionLog) => l.sets.reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    // 17/12 : vraies semaines lundi → dimanche (avant : 7 jours glissants → « 2 » ici et « 1/3 » en haut de la même page)
    const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
    const from = addDays(monday, -7 * (7 - i)), to = addDays(from, 6);
    const ls = log.filter(l => l.date >= from && l.date <= to);
    return { from, sessions: ls.length, volume: Math.round(ls.reduce((a, l) => a + volume(l), 0)) };
  });
  // 17/11 : TOUS les exercices notés (programme + photo + liste), regroupés par nom ; le record battu le plus récent en premier
  const kx = await exKeyer();
  const bestBy = new Map<string, { ex: string; kg: number; reps: number | null; date: string }>();
  for (const l of [...log].sort((a, b) => a.date.localeCompare(b.date))) for (const z of l.sets) {
    if (z.kg == null) continue;
    const k = kx.key(z.ex), cur = bestBy.get(k);
    if (cur && /assist/i.test(cur.ex) ? z.kg < cur.kg : !cur || z.kg > cur.kg || (z.kg === cur.kg && (z.reps ?? 0) > (cur.reps ?? 0))) bestBy.set(k, { ex: kx.name(z.ex), kg: z.kg, reps: z.reps ?? null, date: l.date });
  }
  const prs = [...bestBy.values()].sort((a, b) => b.date.localeCompare(a.date) || b.kg - a.kg).slice(0, 40);
  const cfg = await getRoutineConfig();
  const gym = await gymPoint().catch(() => null);
  const loc = await getLocation('kouider').catch(() => null);
  return {
    today: sessionOf(today), next: nextDate && nextDate !== today ? sessionOf(nextDate) : null, week,
    planned: [...past, ...week].filter(w => w.type).map(w => sessionOf(w.date)).filter(Boolean), past,   // toutes les séances de la semaine, pour les voir à l'avance
    objective: 'Perdre le ventre et du poids · pecs, dos, bras · tout le corps',
    recovery, stats: { streak, monthSessions: log.filter(l => l.date.startsWith(month)).length, total: log.length, weeks, prs },
    gym: gym ? { ...gym, distanceKm: loc && Date.now() - Date.parse(loc.updated_at) < 30 * 60_000 ? Math.round(km(loc, gym) * 10) / 10 : null } : { address: cfg.addresses.gym },
    sick: illOn(st, today), settings: st.settings, deload: st.deload ?? null, goal: st.goal ? { ...st.goal, ...goalProgress(st, log) } : null, sessions: Object.fromEntries(ROTATION.map(t => [t, { label: SESSIONS[t].label, emoji: SESSIONS[t].emoji, focus: SESSIONS[t].focus }])),
    recent: await Promise.all(log.slice(-12).reverse().map(async l => ({ date: l.date, type: l.type, label: await sessionLabel(l), sets: l.sets.length, volume: Math.round(volume(l)), durationMin: l.durationMin ?? null, rpe: l.rpe ?? null }))),
  };
}

// 19/11 (Kouider : « l'agenda avec toutes les séances que je dois faire et que j'ai déjà faites : poids portés, objectifs, records à battre »)
// Une seule lecture pour la page AGENDA de FORME : séances faites (séries kg × reps, records du jour), ratées, à venir (poids prévu
// série par série, objectif, record à battre). Rien d'inventé : log + plan + progression déjà calculés ailleurs.
export async function sportAgenda(days = 60) {
  const o = await sportOverview();
  const st = await getState();
  const log = await readSportLog();
  const today = localNow().date, from = addDays(today, -Math.max(7, Math.min(365, days)));
  const kx = await exKeyer();
  const vol = (l: SessionLog) => Math.round(l.sets.reduce((a, z) => a + (z.kg ?? 0) * (z.reps ?? 0), 0));
  // records : meilleur poids par exercice AVANT chaque jour → on sait quel jour un record a été battu
  const best = new Map<string, { kg: number; reps: number | null; date: string }>();
  const sorted = [...log].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
  const done: Array<Record<string, unknown>> = [];
  for (const l of sorted) {
    const exs: Array<{ id: string; name: string; sets: Array<{ kg?: number; reps?: number }>; pr: boolean; top: number | null }> = [];
    for (const z of l.sets) {
      const k = kx.key(z.ex);
      let e = exs.find(x => kx.key(x.name) === k || x.name === kx.name(z.ex));
      if (!e) { e = { id: z.ex.replace(/~.*$/, ''), name: kx.name(z.ex), sets: [], pr: false, top: null }; exs.push(e); }
      e.sets.push({ ...(z.kg != null ? { kg: z.kg } : {}), ...(z.reps != null ? { reps: z.reps } : {}) });
    }
    for (const e of exs) {
      const k = kx.key(e.name), kgs = e.sets.map(z => z.kg ?? 0), top = Math.max(0, ...kgs);
      if (!top) continue;
      e.top = top;
      const reps = Math.max(0, ...e.sets.filter(z => z.kg === top).map(z => z.reps ?? 0));
      const prev = best.get(k);
      if (prev && (top > prev.kg || (top === prev.kg && reps > (prev.reps ?? 0)))) e.pr = true;
      if (!prev || top > prev.kg || (top === prev.kg && reps > (prev.reps ?? 0))) best.set(k, { kg: top, reps: reps || null, date: l.date });
    }
    let label = await sessionLabel(l);
    if (!l.label && label === SESSIONS[l.type].label) {   // nom de la case ACTUELLE du programme ≠ ce qu'il a fait à l'époque → nom tiré des exercices notés
      const cnt = new Map<string, number>();
      for (const e of exs) { const m = guessMuscle(e.name); cnt.set(m, (cnt.get(m) ?? 0) + e.sets.length); }
      const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([m]) => MUSCLE_LABEL[m] ?? m);
      label = top.length ? top.join(' & ').toUpperCase() : 'SÉANCE FAITE';
    }
    if (l.date >= from) done.push({ date: l.date, status: 'done', label, type: l.type, durationMin: l.durationMin ?? null, rpe: l.rpe ?? null,
      note: l.note ?? null, volume: vol(l), sets: l.sets.length, prs: exs.filter(e => e.pr).map(e => e.name), exercises: exs.map(({ id, name, sets, pr }) => ({ name, sets, pr, demo: demoFor({ id, name }) })) });
  }
  const doneDates = new Set(done.map(d => d.date as string));
  const missed = Object.entries(st.history).filter(([d, v]) => d >= from && d < today && v === 'missed' && !doneDates.has(d))
    .map(([d]) => ({ date: d, status: 'missed', label: o.past?.find(p => p.date === d)?.label ?? 'Séance', exercises: [] }));
  const skipped = Object.entries(st.skips).filter(([d]) => d >= from && !doneDates.has(d)).map(([d, why]) => ({ date: d, status: 'skip', label: 'Pas de sport', reason: why, exercises: [] }));
  const upcoming = (o.planned ?? []).filter(p => p && p.date >= today && !doneDates.has(p.date)).map(p => ({
    date: p!.date, status: p!.date === today ? 'today' : 'planned', type: p!.type, custom: !!customMap[p!.date], swapped: p!.swapped, label: p!.label, emoji: p!.emoji, focus: p!.focus, start: p!.start, end: p!.end, estMin: p!.estMin,
    warmup: p!.warmup, finisher: p!.finisher, deload: p!.deload,
    exercises: p!.exercises.map(e => {
      const r = best.get(kx.key(e.name)) ?? best.get(kx.key(e.id));
      return { name: e.name, demo: e.demo, tip: e.tip, video: e.video, muscle: e.muscle, sets: e.sets, reps: e.reps, rest: e.rest, timed: e.timed, plan: e.suggestion.plan ?? (e.suggestion.kg != null ? Array(e.sets).fill(e.suggestion.kg) : null),
        up: !!e.suggestion.up, goal: e.suggestion.goal ?? null, last: e.suggestion.last ?? null, prev: e.suggestion.prev ?? null, record: r ?? null };
    }),
  }));
  // 19/11 (« avec des images pour que je sache c'est lequel ») : photo de la bibliothèque pour chaque exercice (2 images = le mouvement)
  const allEx = [...upcoming, ...done].flatMap(d => (d as { exercises: Array<{ name: string; demo: string[] }> }).exercises);
  await import('./exercise-lib.js').then(m => m.fillDemos(allEx)).catch(() => null);
  const rules = await readSportRules();
  return {
    today, goal: o.goal, streak: o.stats.streak, total: o.stats.total, monthSessions: o.stats.monthSessions,
    rules: rules.map(r => r.text),
    days: [...upcoming, ...done, ...missed, ...skipped].sort((a, b) => String(b.date).localeCompare(String(a.date))),
  };
}

export async function setSportOverride(date: string, type: SessionType | null): Promise<void> {
  const st = await getState();
  if (type) st.overrides[date] = type; else delete st.overrides[date];
  if (st.swapped?.[date]) delete st.swapped[date];
  // 01/11 (Kouider : « lundi au lieu des épaules je fais les bras ») : une séance choisie remplace AUSSI une séance
  // dictée ce jour-là (plan_day), sinon l'ancien nom restait dans l'agenda ; et un jour annulé redevient un jour de sport.
  const unskip = !!(type && st.skips[date]);
  await saveState(st);
  if (type) {
    const all = JSON.parse((await kvGet(CUSTOM_KEY).catch(() => null)) ?? '{}') as Record<string, CustomSession>;
    if (all[date]) { delete all[date]; await kvSet(CUSTOM_KEY, JSON.stringify(all)); customMap = all; }
  }
  if (unskip) await setSportSkip(date, null).catch(() => null);
  await planSportWeek(true);
}
/** Jour sans sport : trajet, séance et retour enlevés de l'agenda ce jour-là (Kouider 20/10) ; la douche et le petit-déj restent (25/12). */
const sportDayApi = (date: string): SkipAgendaApi<AgendaEvent> => ({
  list: () => listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString(), 60),
  remove: deleteAgendaEvent,
  match: e => isSportOnly(e.summary),
  label: e => `${(e.summary ?? '').split(' — ')[0]} ${hm(Date.parse(e.start.dateTime!))}`,
});

/** Annule (ou remet, reason = null) le sport d'un jour. Le résultat vient d'une RELECTURE de l'agenda (16/12 : « rien à enlever (ou injoignable) »). */
export async function setSportSkip(date: string, reason: string | null): Promise<SkipResult> {
  const st = await getState();
  const planned = st.plan[date]?.title?.replace(/ — .*/, '') ?? null;
  if (reason) st.skips[date] = reason; else delete st.skips[date];
  await saveState(st);
  if (!reason) {
    // Sport remis : on recrée les séries de la routine (le créneau revient), puis on ré-enlève les autres jours annulés
    const { syncRoutineCalendar } = await import('./morning-routine.js');
    await syncRoutineCalendar().catch(() => null);
    for (const id of extraShowers(await sportDayApi(date).list().catch(() => null) ?? [])) await deleteAgendaEvent(id).catch(() => false);
    for (const d of Object.keys(st.skips)) if (d >= localNow().date) await clearSportDay(sportDayApi(d));
    await planSportWeek(true);
    return { state: 'none', removed: [], left: [], planned };
  }
  if (date < localNow().date) { await planSportWeek(true); return { state: 'past', removed: [], left: [], planned }; }
  const { removed } = await clearSportDay(sportDayApi(date));
  await planSportWeek(true);                                   // enlève aussi ce qui resterait des jours annulés
  const check = await checkSportDay(sportDayApi(date), removed);
  if (check.state === 'left' || check.state === 'unreachable') {
    // pas confirmé → planning à refaire dès le prochain passage (5 min), qui retire les jours annulés encore affichés
    console.warn(`[sport] annulation ${date} non confirmée dans l'agenda (${check.state})`);
    const s2 = await getState(); s2.plannedAt = 0; await saveState(s2);
  }
  return { ...check, removed, planned };
}

/** « demain » écrit à 00h10 sans avoir dormi = le jour où il se réveille (16/12). Sinon : le jour demandé, tel quel. */
export async function skipDate(word: unknown, raw = String(word ?? '')): Promise<{ date: string; note: string }> {
  const asked = parseDate(word), now = localNow();
  if (asked !== addDays(now.date, 1)) return { date: asked, note: '' };
  const st = await getState();
  const waiting = !!st.plan[now.date] && !st.skips[now.date] && !st.arrived[now.date] && !st.history[now.date];
  if (!isNightTomorrow(raw, now, waiting)) return { date: asked, note: '' };
  const f = (d: string) => new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric' });
  return { date: now.date, note: `🌙 Il est ${now.hhmm.replace(':', 'h')} : j'ai compris la séance de ton réveil, ${f(now.date)}. Si tu parlais de ${f(asked)}, dis-le-moi et je corrige.` };
}

/** Arrêt en cours : on remonte les jours annulés jusqu'à une séance faite, ou 2 jours après la dernière annulation. */
export function sickFrom(skips: Record<string, string>, history: Record<string, string>, today: string): boolean {
  const days = [...new Set([...Object.keys(skips), ...Object.keys(history)])].filter(d => d <= today && d >= addDays(today, -10)).sort().reverse();
  if (!days[0] || days[0] < addDays(today, -2)) return false;
  for (const d of days) {
    if (/malad|douleur|gripp|fi[èe]vre|bless/i.test(skips[d] ?? '')) return true;
    if (!skips[d] && history[d] !== 'skip') return false;
  }
  return false;
}
export async function sickToday(): Promise<boolean> {
  const st = await getState(), d = localNow().date;
  if (st.ill && d >= st.ill.since) return !st.ill.until || d <= st.ill.until;
  return sickFrom(st.skips, st.history as Record<string, string>, d) || /malad|gripp|fi[èe]vre/i.test(await (await import('../notifications/rest-day.js')).restDayReason(d) ?? '');
}

/** Prochaines séances encore prévues après un jour donné. */
async function nextPlannedLine(after: string): Promise<string> {
  const st = await getState();
  const d = Object.keys(st.plan).filter(x => x > after && !st.skips[x]).sort()[0];
  if (!d) return '';
  const day = new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  return `➡️ La prochaine déjà prévue : ${st.plan[d]!.title ? st.plan[d]!.title.replace(/ — .*/, '') : dayLabel(d, st.plan[d]!.type)}, ${day}.`;
}

/** Réponse à une annulation : ce qui est fait, ce que dit l'agenda relu, la prochaine séance. Jamais un report inventé. */
/** 23/12 : alarmes déjà sur son iPhone pour un lever qui n'a plus lieu → le dire tout de suite. */
const alarmsLine = (date: string): Promise<string> => import('./auto-alarm.js').then(m => m.alarmsAfterCancel(date)).then(t => t ? `\n${t}` : '')
  .catch(e => { console.warn('[alarme auto]', e instanceof Error ? e.message : e); return ''; });
async function skipText(date: string, reason: string, r: SkipResult, note = ''): Promise<string> {
  const day = new Date(localTs(date, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  const empty = r.state === 'none' && !r.planned;
  // 17/12 : « pas de message ni d'appel de réveil » promis la veille d'un jour de magasin, puis réveil à 05:17 → dit la vérité
  const work = await import('./morning-routine.js').then(async m => { const p = await m.effectiveDay(await m.getRoutineConfig(), date); return p?.kind === 'work' ? p.wake ?? '' : ''; }).catch(() => '');
  const head = empty ? `ℹ️ Aucune séance n'était prévue le ${day} : rien à annuler (je note quand même pas de sport ce jour-là).`
    : `✅ C'est fait, pas de séance ${day}${/malad|gripp|douleur|bless/i.test(reason) ? '. Soigne-toi bien' : ''}.${r.state === 'past' ? '' : work ? ` Pas d'alerte de départ pour la salle. Je te réveille quand même à ${work} : tu travailles ce jour-là (dis « pas de réveil » si tu n'en veux pas).` : ' Tu ne seras pas réveillé et je ne te dirai pas de partir.'}`;
  // rien ce jour-là : il pensait peut-être à une autre séance, y compris celle d'aujourd'hui
  // agenda illisible = planning pas recalculé : on n'annonce pas de suite
  const next = r.state === 'unreachable' ? '' : await nextPlannedLine(empty ? addDays(localNow().date, -1) : date);
  return [note, head, r.state === 'past' ? '' : (await alarmsLine(date)).trim(), skipAgendaLine(r), next, empty && next ? 'Si c\'est celle-là que tu veux annuler, dis-moi le jour.' : ''].filter(Boolean).join('\n');
}
export async function sportHistory(): Promise<{ history: Record<string, 'done' | 'missed' | 'skip'>; arrived: Record<string, number> }> {
  const st = await getState();
  return { history: st.history, arrived: st.arrived };
}
/** 22/11 : jours réellement prévus (plan) ou en repos (skip) — pour les bilans FORME, au lieu des jours de repos fixes du profil. */
export async function sportDayKinds(): Promise<{ planned: Set<string>; rest: Set<string> }> {
  const st = await getState();
  // 17/12 : une séance bonus pas faite n'est pas un « jour d'entraînement » raté dans le bilan (note 0)
  const log = await readSportLog(), today = localNow().date;
  const bonus = Object.keys(st.plan ?? {}).filter(d => d <= today && st.history[d] !== 'done' && !st.arrived[d] && !log.some(l => l.date === d) && bonusDay(st, log, d));
  return { planned: new Set(Object.keys(st.plan ?? {})), rest: new Set([...Object.keys(st.skips ?? {}), ...Object.keys(st.history).filter(d => st.history[d] === 'skip'), ...bonus]) };
}
export async function isSportSkipped(date: string): Promise<boolean> {
  return !!(await getState()).skips[date];
}
/** 25/12 : malade ce jour-là (séance annulée pour maladie la veille, le jour même ou le lendemain) → ni déficit, ni reproche, ni exercices. */
export const sickIn = (skips: Record<string, string>, date: string): boolean =>
  [-1, 0, 1].some(n => /malad|gripp|fi[eè]vre/i.test(skips[addDays(date, n)] ?? ''));
/** 27/12 : « annule toutes les séances tant que je suis pas guéri » → jours suivants notés « repos », donc FORME le croyait guéri dès le lendemain
 *  (déficit remis, reproches). Tant que les séances restent annulées à la suite, il est malade ; 10 jours au plus, fini s'il dit qu'il va mieux ou s'entraîne. */
export function illOn(st: { skips: Record<string, string>; plan?: Record<string, unknown>; history?: Record<string, string>; arrived?: Record<string, number>; wellAt?: string; ill?: { since: string; until?: string }; sickPast?: Array<{ since: string; until: string }> }, date: string): boolean {
  if (st.sickPast?.some(e => date >= e.since && date <= e.until)) return true;   // bilans : ces jours-là restent des jours de maladie
  if (st.ill && date >= st.ill.since) return !st.ill.until || date <= st.ill.until;   // l'interrupteur décide
  const skips = Object.fromEntries(Object.entries(st.skips).filter(([d]) => !st.wellAt || d > st.wellAt));
  if (sickIn(skips, date)) return true;
  const last = Object.keys(skips).filter(d => d < date && /malad|gripp|fi[eè]vre/i.test(skips[d]!)).sort().pop();
  if (!last || addDays(last, 10) < date) return false;
  const until = [1, 0, -1].map(n => addDays(date, n)).find(d => d > last && skips[d]);   // encore une séance annulée autour de ce jour
  if (!until) return false;
  for (let d = addDays(last, 1); d <= (until > date ? until : date); d = addDays(d, 1))
    if (!skips[d] && (st.plan?.[d] || st.arrived?.[d] || /done|missed/.test(st.history?.[d] ?? ''))) return false;
  return true;
}
/** 29/12 : interrupteur « malade ». Activé : séances enlevées, déficit et relances en pause, sans limite de jours. Désactivé : tout revient, avec la rampe de reprise. */
export async function setIll(on: boolean, o: { why?: string; since?: string } = {}): Promise<string> {
  const st = await getState(), today = localNow().date;
  if (on) {
    if (st.ill && !st.ill.until) return `🤒 Mode malade déjà activé depuis le ${dayFr(st.ill.since)}. Repose-toi, je garde tout en pause. Quand ça va mieux : « je suis guéri ».`;
    const since = o.since && /^\d{4}-\d\d-\d\d$/.test(o.since) && o.since <= today && o.since >= addDays(today, -30) ? o.since : illSince(st, today);
    st.ill = { since, why: String(o.why || 'malade').slice(0, 60), at: Date.now(), ...(st.wellAt ? { well: st.wellAt } : {}) };
    delete st.wellAt; await saveState(st);
    const n = await skipWhileIll();
    return `🤒 Mode malade activé${since < today ? ` (depuis le ${dayFr(since)})` : ''}.\n${n ? `${n} séance${n > 1 ? 's' : ''} enlevée${n > 1 ? 's' : ''} de l'agenda. ` : ''}Déficit, défis, routine et relances sont en pause : rien ne sera compté comme raté.\nDors, bois souvent, mange même peu. Fièvre au-delà de 3 jours, gêne pour respirer ou douleur à la poitrine : un médecin, sans attendre.${await lib(true)}\nQuand ça va mieux, dis « je suis guéri » ou touche le bouton dans FORME.`;
  }
  const wasIll = illOn(st, today), since = st.ill?.since ?? illSince(st, today);
  if (!wasIll) return `👍 Le mode malade n'était pas activé.${await lib(false)}`;
  // 29/12 : activé par erreur puis coupé dans les 2 heures → tout est remis comme avant, la séance d'aujourd'hui aussi
  if (st.ill?.at && Date.now() - st.ill.at < 2 * 3_600_000 && !(await illLog()).some(e => Date.parse(e.at) >= st.ill!.at!)) {
    const mine = Object.keys(st.skips).filter(d => d >= today && st.skips[d] === ILL_SKIP); if (st.ill.well) st.wellAt = st.ill.well;
    delete st.ill; await saveState(st);
    for (const d of mine) await setSportSkip(d, null);
    if (mine.length) await planSportWeek(true).catch(() => null);
    return `↩️ Mode malade annulé, tout est comme avant.${mine.length ? ` ${mine.length > 1 ? `Tes ${mine.length} séances sont remises` : 'Ta séance est remise'}.` : ''}${await lib(false)}`;
  }
  const hot = (await illLog()).filter(e => (e.temp ?? 0) >= 38).map(e => localNow(Date.parse(e.at)).date).sort().at(-1), rest = hot && addDays(hot, 2) >= today ? addDays(hot, 2) : '';
  const until = addDays(today, -1);
  if (since <= until) st.sickPast = [...(st.sickPast ?? []).filter(x => x.since > addDays(today, -180) && x.since !== since), { since, until }];
  delete st.ill; st.wellAt = today;
  const back = Object.keys(st.skips).filter(d => d >= today && /malad|gripp|fi[eè]vre|^repos$/i.test(st.skips[d]!));
  await saveState(st);
  const { setRestDay } = await import('../notifications/rest-day.js');
  await setRestDay(today, null).catch(() => null);
  for (const d of back.filter(d => d > today && d > rest)) await setSportSkip(d, null);
  await planSportWeek(true).catch(() => null);
  if (rest) for (const d of Object.keys((await getState()).plan).filter(d => d >= today && d <= rest && !st.skips[d])) await setSportSkip(d, 'repos');   // 2 jours pleins sans fièvre avant la salle
  const s2 = await getState(), next = Object.keys(s2.plan).filter(d => d > today && !s2.skips[d]).sort()[0], c = next ? comeback(next) : null;
  return [`💪 Content que tu ailles mieux ! Mode malade coupé, tes calories et ta routine reprennent.`,
    next ? `Prochaine séance : ${s2.plan[next]!.title.replace(/ — .*/, '')}, ${dayFr(next)}.` : 'Aucune séance prévue dans les 7 jours : dis-moi quel jour tu veux reprendre.',
    rest ? `Tu avais encore de la fièvre le ${dayFr(hot!)} : pas de salle avant le ${dayFr(addDays(rest, 1))}. Si elle remonte, réactive le mode malade.` : '',
    c ? `Tu reviens après ${c.gap} jours d'arrêt, je remonte les charges petit à petit :\n${rampText(c.gap, c.sick)}\nEnsuite, tes vraies charges d'avant.` : '', (await lib(false)).trim()].filter(Boolean).join('\n');
}
/** LIBERTÉ suit le mode malade : en pause quand il l'active, reprise (7 jours stables d'abord) quand il se dit guéri. */
const lib = async (on: boolean): Promise<string> => { const t = await import('./liberte.js').then(m => on ? m.pauseLiberte() : m.resumeLiberte()).catch(e => { console.error('[liberte] pause', e); return ''; }); return t ? `\n${t}` : ''; };
const dayFr = (d: string) => new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
/** Début de la maladie : 1re séance annulée pour maladie de la suite en cours, sinon aujourd'hui. */
function illSince(st: SportState, today: string): string {
  return Object.keys(st.skips).filter(d => d <= today && d > addDays(today, -14) && (!st.wellAt || d > st.wellAt) && /malad|gripp|fi[eè]vre/i.test(st.skips[d]!)).sort()[0] ?? today;
}
const ILL_SKIP = '🤒 malade';
/** Tant que l'interrupteur est activé : toutes les séances des 7 jours sont enlevées (rejoué chaque jour). */
export async function skipWhileIll(): Promise<number> {
  const st = await getState(), today = localNow().date;
  if (!st.ill || st.ill.until) return 0;
  const days = Object.keys(st.plan).filter(d => d >= today && !st.skips[d] && st.history[d] !== 'done' && !st.arrived[d]).sort();
  for (const d of days) await setSportSkip(d, ILL_SKIP);
  return days.length;
}
export async function illState() {
  const st = await getState(), today = localNow().date, on = illOn(st, today), since = st.ill?.since ?? (on ? illSince(st, today) : null);
  const last = backState.done.at(-1) ?? null, gap = last ? Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000) : null;
  const next = Object.keys(st.plan).filter(d => d >= today && !st.skips[d]).sort()[0] ?? null, c = next ? comeback(next) : null;
  const log = await illLog(), cur = since ? log.filter(e => localNow(Date.parse(e.at)).date >= since) : [];
  const g = next && last ? Math.round((Date.parse(next) - Date.parse(last)) / 86_400_000) : gap;
  return { advice: on ? illAdvice(cur, since ? Math.round((Date.parse(today) - Date.parse(since)) / 86_400_000) + 1 : 1) : null, log: on ? cur.slice(-12) : [], on, manual: !!st.ill && !st.ill.until, since, days: since ? Math.round((Date.parse(today) - Date.parse(since)) / 86_400_000) + 1 : 0, lastSession: last, gap, next, step: c ? { n: c.n, of: c.of, kg: Math.round(c.kg * 100), rir: c.rir, text: comebackText(c) } : null,
    ramp: g ? rampFor(on || c ? c?.gap ?? g : g, on || !!c?.sick).map((x, i) => ({ n: i + 1, kg: Math.round(x.kg * 100), min: x.max, now: c?.n === i + 1 })) : [] };
}
/** Journal de maladie : température, état 1 à 5, note. Sert à dire s'il va mieux et quand il faut voir un médecin (jamais de dose ni de diagnostic). */
export interface IllEntry { at: string; temp?: number; feel?: number; note?: string }
const ILL_LOG = 'kouider:ill:log';
export async function illLog(): Promise<IllEntry[]> { try { return JSON.parse((await kvGet(ILL_LOG)) ?? '[]') as IllEntry[]; } catch { return []; } }
export function illAdvice(log: IllEntry[], days: number, now = Date.now()): { tone: 'warn' | 'ok' | 'good'; text: string } {
  const recent = log.filter(e => now - Date.parse(e.at) < 72 * 3_600_000).sort((a, b) => a.at.localeCompare(b.at)), t = recent.filter(e => e.temp), last = t.at(-1);
  const fever = new Set(t.filter(e => e.temp! >= 38).map(e => localNow(Date.parse(e.at)).date)).size, f = recent.filter(e => e.feel);
  if (last && last.temp! >= 40) return { tone: 'warn', text: `${String(last.temp).replace('.', ',')} °C : appelle un médecin maintenant. En cas de confusion, de nuque raide ou de gêne pour respirer, appelle le 112.` };
  if (fever >= 3) return { tone: 'warn', text: 'Fièvre depuis 3 jours : prends rendez-vous chez ton médecin aujourd\'hui.' };
  if (last && last.temp! >= 38) return { tone: 'warn', text: 'Tu as de la fièvre : repos complet, bois souvent. La salle attendra 2 jours pleins sans fièvre.' };
  if (days > 10) return { tone: 'warn', text: `Malade depuis ${days} jours : si ça ne s'améliore pas, montre-toi à un médecin.` };
  if (f.length >= 2 && f.at(-1)!.feel! >= 4 && f.at(-1)!.feel! >= f[0]!.feel!) return { tone: 'good', text: 'Tu remontes. Quand tu montes un escalier sans être essoufflé et sans fièvre depuis 2 jours, tu peux reprendre.' };
  return { tone: 'ok', text: 'Dors, bois souvent, mange même peu. Une marche douce si tu en as envie, rien de plus.' };
}
export async function addIllEntry(e: { temp?: unknown; feel?: unknown; note?: unknown }): Promise<string> {
  const temp = Number(String(e.temp ?? '').replace(',', '.')), feel = Math.round(Number(e.feel)), note = String(e.note ?? '').trim().slice(0, 200);
  const x: IllEntry = { at: new Date().toISOString(), ...(temp >= 34 && temp <= 43 ? { temp: Math.round(temp * 10) / 10 } : {}), ...(feel >= 1 && feel <= 5 ? { feel } : {}), ...(note ? { note } : {}) };
  if (!x.temp && !x.feel && !x.note) return '❌ Donne-moi ta température (entre 34 et 43 °C) ou comment tu te sens de 1 à 5.';
  const log = [...await illLog(), x].slice(-120); await kvSet(ILL_LOG, JSON.stringify(log));
  const s = await illState();
  return `📝 Noté${x.temp ? ` : ${String(x.temp).replace('.', ',')} °C` : ''}${x.feel ? `${x.temp ? ', ' : ' : '}état ${x.feel}/5` : ''}. ${illAdvice(log, s.days).text}${!s.on && x.temp && x.temp >= 38 ? '\nTu veux que j\'active le mode malade ? Dis « active le mode malade ».' : ''}`;
}
export async function sickOn(date = localNow().date): Promise<boolean> { return illOn(await getState(), date); }

/** 27/12 : la veille de la 1re séance après une maladie → une seule question, sinon réveil à 5 h en pleine grippe. */
async function askIfWell(st: SportState): Promise<void> {
  const { date, hhmm } = localNow(), next = addDays(date, 1), p = st.plan[next];
  // 29/12 : interrupteur activé → les séances restent enlevées, et une seule question tous les 3 jours
  if (st.ill && !st.ill.until) {
    if (Object.keys(st.plan).some(d => d >= date && !st.skips[d] && !st.arrived[d])) await skipWhileIll();
    const from = st.ill.asked ?? st.ill.since;
    if (hhmm < '18:00' || hhmm >= '20:30' || addDays(from, 3) > date) return;
    const s2 = await getState(); if (s2.ill) { s2.ill.asked = date; await saveState(s2); }
    await (await import('./conscience.js')).createDecision('🤒 Tu te sens comment ce soir ?', [
      { label: '💪 Guéri, on reprend en douceur', tool: 'sport_coach', input: { action: 'sick_off' } },
      { label: '🤒 Pas encore', tool: 'sport_coach', input: { action: 'sick_status' } },
    ]);
    return;
  }
  if (hhmm < '18:00' || hhmm >= '20:30' || !p || st.skips[next] || !illOn(st, date) || !(await alertOnce(st, next, 'gueri'))) return;
  const { createDecision } = await import('./conscience.js');
  await createDecision(`🤒 Tu étais malade ces derniers jours. Demain, ta séance reprend à ${hm(Date.parse(p.start))}. Tu te sens comment ?`, [
    { label: '💪 Guéri, reprise en douceur', tool: 'sport_coach', input: { action: 'rest_off', date: next, light: true } },
    { label: '👍 Guéri, séance normale', tool: 'sport_coach', input: { action: 'rest_off', date: next } },
    { label: '🤒 Encore malade, annule demain', tool: 'sport_coach', input: { action: 'skip', date: next, reason: 'malade' } },
  ]);
}
export async function setSportSettings(patch: Partial<SportSettings>): Promise<SportSettings> {
  const st = await getState();
  st.settings = { ...st.settings, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => typeof v === 'boolean')) };
  await saveState(st);
  return st.settings;
}

// ── Forme au réveil ─────────────────────────────────────────────────────────

/** Note de forme du matin (1-5) : 1-2 → séance du jour courte et légère (agenda réécrit). */
export async function setMorningForm(date: string, score: number): Promise<string> {
  const n = Math.max(1, Math.min(5, Math.round(score)));
  const st = await getState();
  st.form[date] = n; formMap = st.form;
  await saveState(st);
  const p = st.plan[date];
  if (p) await planSportWeek(true).catch(() => null);
  if (!p) return `Forme ${n}/5 notée (pas de séance prévue ce jour-là).`;
  const s = SESSIONS[p.type];
  return n <= 2 ? `😴 Forme ${n}/5 : ${s.label} passe en version courte (45 min max) et légère, charges −10 % (agenda mis à jour). Encourage-le à y aller quand même ; s'il est malade → sport_coach rest.`
    : n === 3 ? `Forme 3/5 : ${s.label} normale, sans forcer les charges max.` : `💪 Forme ${n}/5 : ${s.label} à fond, c'est le jour pour monter les charges.`;
}

/** Réponse au message du réveil : « 2 », « 4/5 », « forme 3 »… → note de forme (seulement un chiffre clair). */
export function parseFormScore(msg: string): number | null {
  // « 2 min j'arrive », « 1 seconde », « 3h » : une durée, pas une note de forme
  if (/^\s*[1-5]\s*(?:min|mn|sec|s\b|h\b|heure|km|fois|jour|x\b)/i.test(msg)) return null;
  const m = /^\s*(?:forme\s*:?\s*)?([1-5])(?:\s*\/\s*5)?(?:\s|[.!,]|$)/i.exec(msg) ?? /\b(?:forme|nuit)\s*:?\s*([1-5])\s*(?:\/\s*5)?\b/i.exec(msg) ?? /(?:^|\s)([1-5])\s*\/\s*5\b/.exec(msg);
  return m ? Number(m[1]) : null;
}

// ── Bilan du dimanche + objectif de la semaine ──────────────────────────────
// Kouider 21/10 : chaque dimanche 20h, un message : la semaine (séances, records, volume), la semaine qui vient,
// l'objectif de la semaine passée (atteint ou pas) et le nouvel objectif, niveau du jeu.

const mondayOf = (date: string) => addDays(date, -((localNow(localTs(date, '12:00')).weekday + 6) % 7));
const volumeOf = (l: SessionLog) => l.sets.reduce((a, x) => a + (x.kg ?? 0) * (x.reps ?? 0), 0);
function doneDates(st: SportState, log: SessionLog[], from: string, to: string): string[] {
  const d = new Set<string>();
  for (const l of log) if (l.date >= from && l.date <= to) d.add(l.date);
  for (const [k, v] of Object.entries(st.history)) if (v === 'done' && k >= from && k <= to) d.add(k);
  for (const k of Object.keys(st.arrived)) if (k >= from && k <= to) d.add(k);
  for (const k of Object.keys(st.undone ?? {})) d.delete(k);
  return [...d].sort();
}
function goalProgress(st: SportState, log: SessionLog[]): { done: number; reached: boolean } {
  const g = st.goal!;
  const to = addDays(g.week, 6);
  if (g.kind === 'sessions') { const n = doneDates(st, log, g.week, to).length; return { done: n, reached: n >= g.target }; }
  const best = Math.max(0, ...log.filter(l => l.date >= g.week && l.date <= to).flatMap(l => l.sets).filter(x => x.ex === g.ex && x.kg != null).map(x => x.kg!));
  return { done: best, reached: best >= g.target };
}

/** 13/11 : ce qui s'est passé cette semaine (faites / ratées / annulées avec la raison) — pour adapter la suivante. */
export async function weekAttendance(from: string, to: string): Promise<{ done: string[]; missed: string[]; skipped: Array<[string, string]> }> {
  const st = await getState();
  const log = await readSportLog();
  return {
    done: doneDates(st, log, from, to),
    missed: Object.entries(st.history).filter(([d, v]) => v === 'missed' && d >= from && d <= to).map(([d]) => d),
    skipped: Object.entries(st.skips).filter(([d]) => d >= from && d <= to),
  };
}
/** Séances non faites avec une raison donnée : annulées, plus « ratées ». */
export async function excuseMissed(from: string, to: string, why: string): Promise<string[]> {
  const st = await getState(), d = Object.keys(st.history).filter(x => st.history[x] === 'missed' && x >= from && x <= to).sort();
  for (const x of d) { st.history[x] = 'skip'; st.skips[x] = why.slice(0, 60); }
  if (d.length) await saveState(st);
  return d;
}
/** Reprise en douceur après une semaine coupée : les premiers jours en mode allégé (moins de séries, charges −10 %). */
export async function setReprise(start: string, end: string, why: string): Promise<boolean> {
  const st = await getState();
  if (st.deload && st.deload.end >= start) return false;
  st.deload = { start, end, why: why.slice(0, 60) };
  await saveState(st); deloadWin = st.deload;
  return true;
}

export async function sportWeeklyReport(send = false): Promise<string> {
  const st = await getState();
  const log = await readSportLog();
  const today = localNow().date;
  const from = mondayOf(today), to = addDays(from, 6);
  const done = doneDates(st, log, from, to);
  const missed = Object.entries(st.history).filter(([d, v]) => v === 'missed' && d >= from && d <= to).map(([d]) => d);
  const planned = Math.min(SESSIONS_TARGET, new Set([...done, ...missed, ...Object.keys(st.plan).filter(d => d >= from && d <= to && !st.skips[d])]).size);   // 17/12 : au-delà de 3 = bonus
  const week = log.filter(l => l.date >= from && l.date <= to), prevW = log.filter(l => l.date >= addDays(from, -7) && l.date < from);
  const vol = Math.round(week.reduce((a, l) => a + volumeOf(l), 0)), prevVol = Math.round(prevW.reduce((a, l) => a + volumeOf(l), 0));
  const prs: string[] = [];
  const kxW = await exKeyer();
  for (const k of new Set(week.flatMap(l => l.sets).map(x => kxW.key(x.ex)))) {
    const kgs = (ls: SessionLog[]) => ls.flatMap(l => l.sets).filter(x => kxW.key(x.ex) === k && x.kg != null).map(x => x.kg!);
    const now = kgs(week), before = kgs(log.filter(l => l.date < from));
    const nm = kxW.name(week.flatMap(l => l.sets).find(x => kxW.key(x.ex) === k)!.ex);
    if (now.length && before.length && Math.max(...now) > Math.max(...before)) prs.push(`${nm} ${Math.max(...now)} kg`);
  }
  const fmtD = (d: string) => new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric' });
  // Objectif de la semaine passée
  let goalLine = '';
  if (st.goal && st.goal.week === from) {
    const g = goalProgress(st, log);
    goalLine = `🎯 Objectif de la semaine : ${st.goal.text} → ${g.reached ? '✅ ATTEINT, bravo !' : `❌ pas cette fois (${st.goal.kind === 'sessions' ? `${g.done}/${st.goal.target} séances` : g.done ? `meilleur ${g.done} kg` : 'pas noté'})`}`;
  }
  // Semaine prochaine (séances déjà calées sur l'agenda)
  const r = await planSportWeek(send).catch(() => ({ slots: [] as Array<PlanSlot & { date: string }>, note: '' }));
  const next = r.slots.filter(x => x.date > today);
  // Nouvel objectif : régularité d'abord ; si la semaine est pleine, une charge à battre
  const nextMon = addDays(from, 7);
  let goal: WeekGoal = { week: nextMon, kind: 'sessions', target: Math.min(SESSIONS_TARGET, Math.max(1, next.length)), text: goalText(Math.max(1, next.length)) };
  if (planned && done.length >= planned) {
    const nextTypes = new Set(next.map(x => x.type));
    const up = ALL_EXERCISES().map(e => ({ e, sug: suggestFor(e, log, nextMon) })).find(x => x.sug.up && x.sug.kg && [...nextTypes].some(t => SESSIONS[t].exercises.some(y => y.id === x.e.id)));
    if (up && !inDeload(nextMon)) goal = { week: nextMon, kind: 'lift', target: up.sug.kg!, ex: up.e.id, text: `${up.e.name} à ${up.sug.kg} kg` };
  }
  if (send) { const fresh = await getState(); fresh.goal = goal; await saveState(fresh); }   // planSportWeek vient de réécrire le plan
  const game = await (await import('./coach-game.js')).computeGame().catch(() => null);
  const health = await import('./jarvis-hub.js').then(m => m.healthWeekLine()).catch(() => '');
  const weekScore = await import('./sport-review.js').then(m => m.weekScoreLine(from)).catch(() => '');   // 07/11 : note /10 de la semaine
  const text = [
    `📊 Bilan sport de la semaine`,
    `✅ Séances : ${done.length}/${planned || done.length}${done.length > SESSIONS_TARGET ? ` (dont ${done.length - SESSIONS_TARGET} bonus 🎁)` : ''}${missed.length ? ` (pas faite : ${missed.map(fmtD).join(', ')})` : ''}`,
    vol ? `🏋️ Volume soulevé : ${vol.toLocaleString('fr-FR')} kg${prevVol ? ` (${vol >= prevVol ? '+' : ''}${Math.round((vol - prevVol) / prevVol * 100)} % vs semaine d'avant)` : ''}` : '',
    prs.length ? `🏆 Records battus : ${prs.join(' · ')}` : '',
    goalLine,
    weekScore,
    health,
    '',
    next.length ? `🗓️ Semaine prochaine${inDeload(nextMon) ? ' — 🪶 SEMAINE ALLÉGÉE' : ''} :\n${next.map(x => `- ${fmtD(x.date)} ${hm(Date.parse(x.start))} : ${SESSIONS[x.type].emoji} ${SESSIONS[x.type].label}${x.minutes < 60 ? ` (${x.minutes} min)` : ''}`).join('\n')}` : '🗓️ Pas de séance calée la semaine prochaine.',
    `🎯 Nouvel objectif : ${goal.text}`,
    game ? `🎮 Niveau ${game.level} — ${game.title} · ${game.total} pts` : '',
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();
  return text;
}

export async function jobSportWeekly(): Promise<void> {
  if (await routinePausedReason(localNow().date).catch(() => null)) return;
  const text = await sportWeeklyReport(true);
  await queueTelegramMessage(text);
  emitProactive('📊 Ton bilan sport de la semaine', 'reminder', text, 'kouider', 'sport');
}

// ── Outil sport_coach ───────────────────────────────────────────────────────

export const parseDate = (v: unknown): string => {
  const today = localNow().date;
  const s = String(v ?? '').toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (s === 'tomorrow' || s === 'demain') return addDays(today, 1);
  const days = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const d = days.findIndex(n => s.startsWith(n.slice(0, 3)));
  if (d >= 0) return addDays(today, ((d - localNow().weekday + 7) % 7));
  return today;
};
// 09/11 : « abdo et pectoraux » tombait sur Pectoraux & Triceps (mot trouvé) → muscles absents de la séance : séance composée pour ce jour
const MUSCLE_WORDS: Array<[RegExp, Muscle, string]> = [[/pec|poitrine/, 'pecs', 'Pectoraux'], [/\bdos\b/, 'dos', 'Dos'], [/epaule/, 'epaules', 'Épaules'], [/bras|biceps|triceps/, 'bras', 'Bras'], [/jambe|cuisse/, 'jambes', 'Jambes'], [/abdo|gainage/, 'abdos', 'Abdos']];
const musclesIn = (t: string) => MUSCLE_WORDS.filter(([r]) => r.test(norm(t)));
function composeFromMuscles(raw: unknown): { label: string; exercises: ProgramExercise[] } | null {
  if (!programInfo) return null;
  const text = String(raw ?? ''), wanted = musclesIn(text);
  if (!wanted.length) return null;
  const direct = parseType(text);
  if (direct && wanted.every(([, m]) => musclesIn(SESSIONS[direct].label).some(([, x]) => x === m))) return null;
  const exercises = wanted.flatMap(([, m]) => {
    const mine = ROTATION.flatMap(t => SESSIONS[t].exercises).filter(e => e.muscle === m);
    // 16/11 : son programme n'a pas de jambes → on prend les exercices jambes du coach (avant : seulement 'core' → rien)
    const pool = mine.length ? mine : Object.values(DEFAULT_SESSIONS).flatMap(x => x.exercises).filter(e => e.muscle === m && !['stretch', 'cat_cow'].includes(e.id));
    return [...new Map(pool.map(e => [e.name, e])).values()].slice(0, 4).map(e => ({ name: e.name, sets: e.sets, reps: e.reps, rest: e.rest, tip: e.tip, muscle: e.muscle }));
  });
  return exercises.length ? { label: wanted.map(w => w[2]).join(' & ').toUpperCase(), exercises } : null;
}

const parseType = (v: unknown): SessionType | null => {
  const s = norm(String(v ?? ''));
  if (!s.trim()) return null;
  if ((ROTATION as string[]).includes(s.trim())) return s.trim() as SessionType;
  // Programme officiel : « séance A », « haut du corps », « 2 » (numéro dans la rotation)
  const num = /^\s*(?:seance\s*)?(\d)\s*$/.exec(s);
  if (num && ROTATION[Number(num[1]) - 1]) return ROTATION[Number(num[1]) - 1]!;
  const byLabel = ROTATION.find(t => { const l = norm(SESSIONS[t].label).trim(); return l && (s.includes(l) || l.includes(s.trim())); });
  if (byLabel) return byLabel;
  if (programInfo) return ROTATION.find(t => norm(`${SESSIONS[t].label} ${SESSIONS[t].focus}`).split(/\s+/).some(w => w.length > 3 && s.includes(w))) ?? null;
  if (/push|pec|poitrine/.test(s)) return 'push';
  if (/pull|dos|tirage/.test(s)) return 'pull';
  if (/leg|jambe/.test(s)) return 'legs';
  if (/cardio/.test(s)) return 'cardio';
  if (/upper|haut|bras/.test(s)) return 'upper';
  if (/core|abdo|mobil|gainage|souplesse/.test(s)) return 'core';
  return null;
};

export async function sportCoachTool(input: Record<string, unknown>, sessionId?: string): Promise<string> {
  if (/houari/i.test(sessionId ?? '')) return '❌ Réservé à Kouider.';
  const action = String(input['action'] ?? 'week');
  const date = parseDate(input['date']);
  const fmt = (d: string) => new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });

  if (action === 'session' || action === 'today') {
    // 04/11 (« je suis pas allé aujourd'hui, c'est mauvais ? ») : un jour ANNULÉ par lui était dit « aucune séance programmée »
    // → on dit qu'il l'a annulée, pourquoi, et où en est sa semaine (faites / prévues), pour juger vraiment
    const st = await getState();
    const log = await readSportLog().catch(() => []);
    const { weekday } = localNow();
    const monday = addDays(localNow().date, -((weekday + 6) % 7));
    const sunday = addDays(monday, 6);
    const done = log.filter(l => l.date >= monday && l.date <= sunday).map(l => l.date);
    const planned = Object.keys(st.plan).filter(d => d >= localNow().date && d <= sunday && !st.skips[d] && !done.includes(d));
    const cancelled = Object.keys(st.skips).filter(d => d >= monday && d <= sunday);
    const dd = (d: string) => new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'short', day: 'numeric' });
    const week = `\n📅 Semaine : ${done.length} séance(s) faite(s)${done.length ? ` (${done.map(dd).join(', ')})` : ''}, ${cancelled.length} annulée(s) à ta demande${cancelled.length ? ` (${cancelled.map(dd).join(', ')})` : ''}, ${planned.length} encore prévue(s)${planned.length ? ` (${planned.map(dd).join(', ')})` : ''}.`;
    if (st.skips[date]) return `🛌 ${fmt(date)} : séance ANNULÉE à ta demande (${st.skips[date]}) — ce n'est pas un oubli.${week}`;
    const t = await sportSessionFor(date);
    return (t ? `🏋️ ${fmt(date)} — ${t}${await homeLine(date)}` : `Pas de séance prévue le ${fmt(date)} (jour de repos du programme).`) + week;
  }
  if (action === 'swap') {
    await loadProgram();   // sinon le 1er appel après redémarrage ne connaît pas encore SES séances
    // 16/11 (« oui passe demain en legs » → type='legs' = la case interne qui porte « Épaules » dans SON programme :
    // rien n'a changé et Dzaryx a dit « LEG DAY ») : avec son programme, les noms anglais du coach = des muscles.
    let raw: unknown = input['type'];
    if (programInfo) {
      const k = norm(String(raw ?? '')).trim();
      if (/^(leg ?day|legs?|lower)$/.test(k)) raw = 'Jambes';
      else if (/^(core|abs)$/.test(k)) raw = 'Abdos';
      else if (/^(cardio|upper)$/.test(k) && !ROTATION.some(t => norm(SESSIONS[t].label).includes(k))) return `❌ « ${k} » n'est pas une séance de SON programme (${ROTATION.map(t => SESSIONS[t].label).join(', ')}). Pour du cardio ou une séance libre → plan_day avec les exercices ; pour des muscles → type = les muscles en français (« Jambes », « Pectoraux & Abdos »). Rien n'a été changé : ne dis pas que c'est fait.`;
    }
    const combo = composeFromMuscles(raw);
    if (combo) return `${await planCustomDay({ date, ...combo, source: 'séance demandée par Kouider' })}\n(Dis à Kouider le nom EXACT de la séance écrit ci-dessus : « ${combo.label} ».)`;
    const type = parseType(raw);
    if (!type) return `❌ Je ne connais pas la séance « ${String(input['type'] ?? '')} ». Séances du programme : ${ROTATION.map(t => `${SESSIONS[t].emoji} ${SESSIONS[t].label}`).join(', ')}. Redemande avec type = le NOM exact d'une de ces séances.`;
    await setSportOverride(date, type);
    return `✅ ${fmt(date)} : ${SESSIONS[type].emoji} ${SESSIONS[type].label} (agenda mis à jour). Dis EXACTEMENT ce nom « ${SESSIONS[type].label} » — si ce n'est pas ce qu'il a demandé, dis-le-lui au lieu de prétendre le contraire.`;
  }
  // 01/11 (Kouider : « je ne suis pas ce que tu dis, je fais juste les bras → modifie partout ») : APRÈS COUP, la séance
  // vraiment faite remplace la prévue dans le journal, FORME et l'agenda ; la séance prévue reste dans la rotation.
  if (action === 'did') {
    const type = parseType(input['type']);
    const what = String(input['note'] ?? input['type'] ?? '').slice(0, 120);
    if (!type && !what) return '❌ Dis-moi ce qu\'il a vraiment fait (type = nom de la séance du programme, ou note = « juste les bras »).';
    const st = await getState();
    const planned = st.overrides[date] ?? st.plan[date]?.type ?? null;
    if (type) await setSportOverride(date, type).catch(() => null);
    const label = type ? SESSIONS[type].label : what;
    const log = await readSportLog();
    const i = log.findIndex(l => l.date === date);
    if (i >= 0) { log[i] = { ...log[i]!, ...(type ? { type } : {}), note: `Fait en vrai : ${label}${log[i]!.note ? ` · ${log[i]!.note}` : ''}`.slice(0, 200) }; await kvSet(LOG_KEY, JSON.stringify(log.slice(-300))); }
    else await logSportSession({ date, type: type ?? planned ?? ROTATION[st.next]!, sets: [], note: `Fait en vrai : ${label}`.slice(0, 200), ...(Number(input['duration_min']) > 0 ? { durationMin: Number(input['duration_min']) } : {}) });
    await import('./forme.js').then(f => f.updateDay('kouider', date, d => { d.workout = { ...(d.workout ?? { session: 0, sets: [], at: Date.now() }), label }; })).catch(() => {});
    const keep = planned && type && planned !== type ? ` ${SESSIONS[planned].label} n'est pas perdue : elle reste pour ta prochaine séance.` : '';
    return `✅ ${fmt(date)} : noté que tu as fait ${type ? `${SESSIONS[type].emoji} ${label}` : `« ${label} »`} — journal du coach, app FORME${type ? ' et agenda' : ''} mis à jour.${keep}${!type ? ' (Pas une séance du programme : si c\'est « Bras », « Épaules »… redis-le avec ce nom.)' : ''}`;
  }
  // 15/12 : même chose que la carte du corps de FORME, à la voix / par message
  if (action === 'replace') {
    const z = await import('./forme-zones.js');
    const zones = z.zonesFromWords(String(input['type'] ?? input['label'] ?? ''));
    if (!zones.length) return '❌ Dis-moi les muscles (ex. « biceps, triceps et dos ») : type = ces muscles.';
    const w = await z.zoneWorkout('kouider', zones, Number(input['minutes']) || 60);
    const r = await replaceDaySession(date, { label: w.label, exercises: w.exercises }, input['mode'] === 'skip' ? 'skip' : 'shift', 'demandée par toi à Dzaryx').catch(e => e instanceof Error ? e.message : String(e));
    if (typeof r === 'string') { const l = await upcomingSlots(); return `❌ ${r}. Séances qu'il peut remplacer : ${l.map(x => `${fmt(x.date)} (${x.label})`).join(', ') || 'aucune cette semaine'}.`; }
    return `✅ ${fmt(date)} : « ${w.label} » à la place de ${r.replaced}. Aucune séance ratée : ${r.mode === 'shift' ? `${r.replaced} revient au prochain créneau` : `${r.replaced} est passée cette fois`}. Agenda et FORME à jour.\n${w.exercises.map((e, k) => `${k + 1}. ${e.name} ${e.sets} × ${e.reps}${e.suggestion?.kg ? ` à ${e.suggestion.kg} kg` : ''}`).join('\n')}${w.notes.length ? `\n💡 ${w.notes.join(' ')}` : ''}\n(Pour annuler : « remets la séance prévue ».)`;
  }
  if (action === 'replace_undo') {
    const st = await getState();
    const d = st.swapped?.[date] ? date : input['date'] ? null : Object.keys(st.swapped ?? {}).filter(x => x >= localNow().date).sort()[0] ?? null;
    const back = d ? await restoreDaySession(d) : null;
    return back && d ? `✅ ${fmt(d)} : ${back} est remise (agenda et FORME à jour).` : `Aucune séance remplacée ${input['date'] ? `le ${fmt(date)}` : 'à venir'} : rien à remettre.`;
  }
  if (action === 'ready') { await loadProgram(); return (await import('./forme-zones.js')).zoneStatusText('kouider'); }
  if (action === 'skip') {
    const reason = String(input['reason'] ?? 'repos').slice(0, 60);
    const d = await skipDate(input['date'], String(input['said'] ?? input['date'] ?? ''));
    return skipText(d.date, reason, await setSportSkip(d.date, reason), d.note);
  }
  if (action === 'sick_on') return setIll(true, { why: String(input['reason'] ?? ''), since: input['date'] ? date : undefined });
  if (action === 'sick_off') return setIll(false);
  if (action === 'sick_note') return addIllEntry({ temp: input['temp'], feel: input['score'], note: input['reason'] });
  if (action === 'sick_status') { const s = await illState(); return s.on ? `🤒 Mode malade activé depuis ${s.days} jour${s.days > 1 ? 's' : ''}. Repose-toi, rien n'est compté. Dis « je suis guéri » quand tu veux reprendre.` : s.step ? s.step.text : '👍 Pas malade, séances normales.'; }
  if (action === 'rest' || action === 'rest_off') {
    const { setRestDay, restDayReason } = await import('../notifications/rest-day.js');
    if (action === 'rest_off') {
      const was = await restDayReason(date);
      const s0 = await getState(), today = localNow().date, ill = illOn(s0, today);
      if (ill) { s0.wellAt = today; await saveState(s0); }   // 27/12 : guéri → déficit, conseils et séances reprennent
      await setRestDay(date, null);
      if ((await getState()).skips[date]?.startsWith('🛌')) await setSportSkip(date, null);
      if (ill) {
        const planned = !!(await getState()).plan[date];
        if (input['light'] === true && planned) await setMorningForm(date, 2);
        return `💪 Content que tu ailles mieux.${planned ? ` Séance du ${fmt(date)} : ${input['light'] === true ? 'version courte et légère, charges −10 %' : 'normale'}.` : ''} Tes calories reprennent comme avant.${await lib(false)}`;
      }
      return was ? `✅ Fin du mode repos le ${fmt(date)} : sport, appels et routine reprennent.` : `Pas de mode repos le ${fmt(date)}.`;
    }
    const reason = String(input['reason'] ?? 'repos').slice(0, 50);
    await setRestDay(date, reason);
    const sk = await setSportSkip(date, `🛌 ${reason}`);
    const agenda = skipAgendaLine(sk);
    return `🛌 Mode repos le ${fmt(date)} (${reason}) : pas de sport, pas de réveil ni de routine du matin, aucun appel de ta part (gardés pour plus tard). Les messages passent toujours. Souhaite-lui bon rétablissement en une phrase, sans conseil de nutrition.${agenda ? `\n${agenda}` : ''}${await alarmsLine(date)}`;
  }
  if (action === 'form') {
    const n = Number(input['score']);
    if (!(n >= 1 && n <= 5)) return '❌ score de 1 (crevé) à 5 (au top).';
    return setMorningForm(date, n);
  }
  if (action === 'weekly') return sportWeeklyReport(false);
  if (action === 'deload') {
    const st = await getState();
    const mode = String(input['mode'] ?? 'status');
    if (mode === 'on') {
      st.deload = { start: date, end: addDays(date, 6), why: String(input['reason'] ?? 'demandée par Kouider').slice(0, 60) };
      await saveState(st); deloadWin = st.deload;
      await planSportWeek(true);
      return `🪶 Semaine allégée du ${fmt(date)} au ${fmt(st.deload.end)} : ~40 % de séries en moins, charges −10 %, pas de finisher. Agenda mis à jour.`;
    }
    if (mode === 'off') {
      if (st.deload) { st.deloadLast = localNow().date; delete st.deload; deloadWin = null; await saveState(st); await planSportWeek(true); return '✅ Semaine allégée annulée : retour au programme normal (agenda mis à jour).'; }
      return 'Pas de semaine allégée prévue.';
    }
    const since = st.deloadLast ?? st.trainingSince ?? (await readSportLog())[0]?.date;
    return st.deload ? `🪶 Semaine allégée prévue du ${fmt(st.deload.start)} au ${fmt(st.deload.end)} (${st.deload.why}).`
      : `Pas de semaine allégée prévue. Elle arrive toute seule après ~${DELOAD_EVERY_WEEKS} semaines d'entraînement${since ? ` (compteur depuis le ${fmt(since)})` : ''}, ou plus tôt si tes RPE restent ≥ 8,5.`;
  }
  if (action === 'playlist') {
    const st = await getState();
    const type = parseType(input['type']) ?? st.plan[date]?.type ?? ROTATION[st.next]!;
    const { sportPlaylistText } = await import('./presence.js');
    return sportPlaylistText(type, SESSIONS[type].label);
  }
  if (action === 'unskip') { await setSportSkip(date, null); return `✅ Sport remis le ${fmt(date)} (créneau remis dans l'agenda).`; }
  if (action === 'log') {
    const done = input['done'] === true || input['done'] === 'true';
    const exName = String(input['exercise'] ?? '');
    const st = await getState();
    const type = parseType(input['type']) ?? st.plan[date]?.type ?? ROTATION[st.next]!;
    const sets: SetLog[] = [];
    if (exName) {
      const e = findExercise(exName);
      if (!e) return `❌ Exercice « ${exName} » inconnu — dis-le autrement (ex. « développé couché », « presse »).`;
      const n = Math.max(1, Math.min(10, Number(input['sets'] ?? 1)));
      for (let i = 0; i < n; i++) sets.push({ ex: e.id, ...(Number(input['kg']) > 0 ? { kg: Number(input['kg']) } : {}), ...(Number(input['reps']) > 0 ? { reps: Number(input['reps']) } : {}) });
    } else if (!done) return '❌ Donne l\'exercice (+ séries, reps, kg) ou done=true pour noter la séance faite.';
    const r = await logSportSession({ date, type, sets, ...(Number(input['rpe']) > 0 ? { rpe: Number(input['rpe']) } : {}), ...(input['note'] ? { note: String(input['note']).slice(0, 200) } : {}),
      ...(Number(input['duration_min']) > 0 ? { durationMin: Number(input['duration_min']) } : {}) });
    return `✅ Noté (${SESSIONS[type].label}, ${r.total} série(s) aujourd'hui).${r.prs.length ? ` 🏆 NOUVEAU RECORD : ${r.prs.join(', ')} — félicite-le !` : ''}`;
  }
  if (action === 'settings') {
    const s = await setSportSettings({
      ...(input['call_before'] !== undefined ? { callBefore: input['call_before'] === true || input['call_before'] === 'true' } : {}),
      ...(input['gym_check'] !== undefined ? { gymCheck: input['gym_check'] === true || input['gym_check'] === 'true' } : {}),
      ...(input['playlist'] !== undefined ? { playlist: input['playlist'] === true || input['playlist'] === 'true' } : {}),
    });
    return `✅ Appel avant le sport : ${s.callBefore ? 'oui' : 'non'} · vérif GPS « tu as oublié ? » : ${s.gymCheck ? 'oui' : 'non'} · playlist de séance : ${s.playlist ? 'oui' : 'non'}.`;
  }
  if (action === 'progress') {
    const o = await sportOverview();
    const game = await (await import('./coach-game.js')).computeGame().catch(() => null);
    return [
      game ? `🎮 Niveau ${game.level} — ${game.title} · ${game.total} pts (${game.pct}% vers le niveau ${game.level + 1}) · aujourd'hui +${game.today}` : '',
      `🔥 Série en cours : ${o.stats.streak} séance(s) d'affilée · ce mois : ${o.stats.monthSessions} · total : ${o.stats.total}`,
      o.stats.prs.length ? `🏆 Records : ${o.stats.prs.map(p => `${p!.ex} ${p!.kg} kg`).join(' · ')}` : '🏆 Pas encore de charges notées.',
      `🔋 Récupération : ${o.recovery.map(r => `${r.muscle} ${r.pct}%`).join(' · ')}`,
      o.goal ? `🎯 Objectif de la semaine : ${o.goal.text} — ${o.goal.reached ? '✅ atteint' : o.goal.kind === 'sessions' ? `${o.goal.done}/${o.goal.target}` : `meilleur ${o.goal.done} kg`}` : '',
    ].join('\n');
  }
  if (action === 'live') return (await import('./gym-live.js')).liveTool(input);
  if (action === 'home_by') {
    const { setHomeBy } = await import('./gym-live.js');
    const h = String(input['home_by'] ?? '');
    if (/^(non|off|aucune?)$/i.test(h)) { await setHomeBy(date, null); return `✅ Plus d'heure de retour imposée le ${fmt(date)}.`; }
    if (!/^\d{1,2}[:h]\d{2}$/.test(h)) return '❌ Donne l\'heure où il doit être à la maison (HH:MM).';
    await setHomeBy(date, h.replace('h', ':').padStart(5, '0'));
    return `✅ ${fmt(date)} : à la maison à ${h.replace(':', 'h')}. À la salle je calcule le départ avec le trafic, je l'appelle pour partir et le cardio de fin prend le temps qui reste.`;
  }
  if (action === 'options') {   // 31/12 : « demain séance de 60 min », « autres machines », « remplace les dips par… »
    const st = await getState(), d = input['date'] ? parseDate(String(input['date'])) ?? '' : Object.keys(st.plan).sort().find(x => x >= localNow().date && !st.skips[x]) ?? '';
    if (!d) return '❌ Pas de séance prévue : donne une date.';
    const has = ['minutes', 'linked', 'version_b', 'ex_from', 'reset'].some(k => input[k] !== undefined);
    if (!has) return `Options de la séance du ${fmt(d)} : ${optsText(st.opts?.[d], st.plan[d] ? hm(Date.parse(st.plan[d]!.start)).replace('h', ':').padStart(5, '0') : undefined)}. Durées possibles : ${DURATIONS.join(', ')} min.`;
    if (input['ex_from'] && input['ex_to'] && input['always'] === true) return await replaceForever(String(input['ex_from']), String(input['ex_to']));
    return await setDayOptions(d, input['reset'] === true ? { reset: true } : { ...(input['minutes'] !== undefined ? { minutes: Number(input['minutes']) } : {}), ...(input['linked'] !== undefined ? { noLink: input['linked'] === false } : {}),
      ...(input['version_b'] !== undefined ? { styleB: input['version_b'] === true } : {}), ...(input['ex_from'] && input['ex_to'] ? { swap: { [String(input['ex_from'])]: String(input['ex_to']) } } : {}) });
  }
  if (action === 'sync') { const r = await planSportWeek(true); return `✅ ${r.slots.length} séance(s) planifiées, ${r.note}.`; }
  if (action === 'program') { await getState(); const rules = await readSportRules(); return sportProgramText() + `\n\n${addonsText()}` + (rules.length ? `\n\n📌 RÈGLES de Kouider (à respecter) :\n${rules.map(r => `- ${r.text}`).join('\n')}` : ''); }
  if (action === 'rule') return sportRuleTool(input);
  if (action === 'always') {
    const g = /bicep|bras|curl/i.test(String(input['group'] ?? '')) ? 'biceps' : /abdo|core|gainage/i.test(String(input['group'] ?? '')) ? 'abdos' : null;
    if (!g) { await loadProgram(true); return addonsText(); }
    return setSportAddon(g, Number(input['min'] ?? 1));
  }
  // 11/11 (10/11 : « déplace ma séance de demain à jeudi et enlève mon jour de travail jeudi », redit 4 fois, « je le vois pas »)
  if (action === 'move_day') {
    const from = parseDate(input['from'] ?? input['date']);
    const to = input['to'] ? parseDate(input['to']) : '';
    if (!to || to === from) return '❌ Il manque le jour d\'arrivée : sport_coach move_day avec from (jour de la séance) et to (nouveau jour).';
    if (to < localNow().date) return '❌ Ce jour-là est déjà passé.';
    const { setOneDay } = await import('./morning-routine.js');
    const cfg = await getRoutineConfig();
    const wd = (d: string) => localNow(localTs(d, '12:00')).weekday;
    const toPlan = cfg.days[wd(to)], fromPlan = cfg.days[wd(from)];
    const noWork = input['no_work'] === true;
    if (toPlan?.kind === 'work' && !noWork) return `❓ Le ${fmt(to)} est un jour de TRAVAIL (${toPlan.next ?? 'magasin'}). Rien n'est changé. Demande-lui s'il travaille ce jour-là ; s'il a dit qu'il ne travaille pas (« enlève mon jour de travail »), rappelle move_day avec no_work:true.`;
    const tpl = fromPlan?.kind === 'sport' && fromPlan.sport ? fromPlan : cfg.days.find(d => d.kind === 'sport' && d.sport);
    if (!tpl) return '❌ Aucune séance type dans sa routine.';
    const st = await getState();
    const type = st.plan[from]?.type ?? st.overrides[from] ?? null;
    const movedCustom = customMap[from], movedSwap = st.swapped?.[from];   // 15/12 : une séance composée déplacée garde SES exercices
    await setSportSkip(from, `séance déplacée au ${fmt(to)}`);
    if (noWork) await import('./kouider-dossier.js').then(m => m.setDateOff(to, 'jour de travail enlevé par Kouider')).catch(() => {});
    const next = noWork ? '09:35 petit-déj en famille (jour de congé)' : (toPlan?.kind === 'sport' ? toPlan.next : tpl.next);
    const r = await setOneDay(to, { ...tpl, kind: 'sport', next }, noWork);
    if (type) await setSportOverride(to, type); else await planSportWeek(true);
    if (movedCustom) await carryCustom(from, to, movedCustom, movedSwap);
    const slot = (await getState()).plan[to];
    if (!r.ok) return `⚠️ Séance enlevée le ${fmt(from)} et réveil du ${fmt(to)} recalé, MAIS l'agenda FIK ne répond pas : rien n'a changé dans l'agenda. Dis-lui-le franchement.`;
    return `✅ Séance déplacée : plus de sport le ${fmt(from)} (pas de réveil salle ce jour-là) → ${fmt(to)} : ${slot ? slot.title.replace(/ — .*/, '') : 'séance'} ${tpl.sport![0]}, réveil ${tpl.wake}, départ ${tpl.leave}.`
      + `${noWork ? `\n🏖️ ${fmt(to)} = jour de congé (une seule fois, la semaine type ne change pas) : travail enlevé de l'agenda.` : ''}`
      + `\nAgenda : enlevé ${r.removed.join(', ') || 'rien'} ; ajouté ${r.created.join(', ') || 'rien'}.`;
  }
  if (action === 'move_time') return moveSportTime({ start: String(input['start'] ?? ''), ...(input['week'] ? { week: true } : { date }) });
  if (action === 'plan_day') {
    await loadProgram();
    const arr = <T,>(v: unknown): T[] => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } } return Array.isArray(v) ? v as T[] : []; };
    if (!arr(input['exercises']).length && !arr(input['before']).length && !arr(input['after']).length) {   // 09/11 : plan_day sans exercices = ❌ puis « C'est fait »
      const combo = composeFromMuscles(input['label'] ?? input['type']);
      if (combo) return planCustomDay({ date, ...combo, source: 'séance demandée par Kouider' });
    }
    return planCustomDay({ date, ...(input['start'] ? { start: String(input['start']) } : {}), ...(input['home_by'] ? { homeBy: String(input['home_by']) } : {}), ...(input['label'] ? { label: String(input['label']) } : {}),
      exercises: arr<ProgramExercise>(input['exercises']), before: arr(input['before']), after: arr(input['after']), ...(input['source'] ? { source: String(input['source']) } : {}) });
  }
  if (action === 'set_program' || action === 'edit_session' || action === 'reset_program') {
    const asArr = (v: unknown) => { if (typeof v === 'string') { try { return JSON.parse(v) as unknown; } catch { return null; } } return v; };
    const sessions = asArr(input['sessions']) as ProgramSession[] | null;
    const session = asArr(input['session']) as ProgramSession | null;
    return setSportProgram({ reset: action === 'reset_program', source: input['source'] ? String(input['source']) : undefined,
      ...(Array.isArray(sessions) ? { sessions } : {}), ...(session && typeof session === 'object' ? { session, index: Number(input['index'] ?? 0) || (parseType(input['type']) ? ROTATION.indexOf(parseType(input['type'])!) + 1 : 0) } : {}) });
  }
  // week
  const r = await planSportWeek(action === 'sync_week');
  if (!r.slots.length) return `Aucun créneau sport dans les 7 prochains jours${r.note ? ` (${r.note})` : ''}.`;
  return ['🗓️ Ton programme sport (calé sur ton agenda) :', ...r.slots.map(s => `- ${fmt(s.date)} ${hm(Date.parse(s.start))}–${hm(Date.parse(s.end))} : ${customMap[s.date] ? `${customMap[s.date]!.emoji ?? '🎯'} ${customMap[s.date]!.label} (${customMap[s.date]!.focus})` : `${SESSIONS[s.type].emoji} ${SESSIONS[s.type].label} (${SESSIONS[s.type].focus})`}${s.minutes < 60 ? ` — version ${s.minutes} min` : ''}`)].join('\n');
}

/** Heure de retour à la maison calculée (jamais devinée par le cerveau) : « à quelle heure je rentre après le sport ? ». */
async function homeLine(date: string): Promise<string> {
  try {
    const p = (await getState()).plan[date];
    if (!p) return '';
    const { getHomeBy, gymToHomeMin } = await import('./gym-live.js');
    const [homeBy, road] = await Promise.all([getHomeBy(date, Date.parse(p.start)), gymToHomeMin().catch(() => 20)]);
    const end = Date.parse(p.end);
    if (homeBy) {
      const leave = localTs(date, homeBy) - (road + 3) * 60_000;
      return `\n\n🏠 RETOUR (calculé, à redire tel quel) : il doit être à la maison à ${homeBy.replace(':', 'h')} → départ de la salle à ${hm(leave)} (≈ ${road} min de route + 3 min, trafic revérifié le jour même).${end > leave ? ` La séance prévue finit à ${hm(end)} : je l'appelle à ${hm(leave)} pour partir, le reste est raccourci.` : ''}`;
    }
    return `\n\n🏠 RETOUR (calculé, à redire tel quel) : fin de séance ${hm(end)} + ≈ ${road} min de route → à la maison vers ${hm(end + road * 60_000)}.`;
  } catch { return ''; }
}

/** Prochain jour avec une séance prévue à partir de demain (pour « adapte ma séance de demain »). */
export async function nextSessionDate(from = addDays(localNow().date, 1)): Promise<{ date: string; type: SessionType } | null> {
  const st = await getState();
  await freshPlan(st);
  const plan = (await getState()).plan;
  const d = Object.keys(plan).filter(x => x >= from).sort()[0];
  return d ? { date: d, type: plan[d]!.type } : null;
}

const FULL_KEY = 'kouider:sport:timemove_full';   // durée d'origine (ms) des séances déplacées, par date
type DayMove = { ok: true; start: number; end: number; moves: Array<{ id: string; start: number; end: number }>; shortened: boolean; full: number } | { ok: false; why: string };
/** Calcule le déplacement d'un jour (sans rien écrire) : la séance et sa chaîne (trajet, retour, douche), sans empiéter sur ce qui suit. */
export function computeDayMove(evs: AgendaEvent[], newStart: number, hardLimit: number | null, fullMs?: number): DayMove {
  const timed = evs.filter(e => e.id && e.start.dateTime && e.end?.dateTime);
  const sport = timed.find(e => isSport(e) && e.transparency !== 'transparent');
  if (!sport) return { ok: false, why: 'pas de créneau sport dans l\'agenda' };
  const s0 = Date.parse(sport.start.dateTime!), e0 = Date.parse(sport.end.dateTime!), delta = newStart - s0;
  const span = (e: AgendaEvent) => [Date.parse(e.start.dateTime!), Date.parse(e.end.dateTime!)] as const;
  // 09/11 : une location (« 🚗 Client — Voiture ») ne l'occupe pas : ni conflit ni limite, seuls les trajets 🚗 comptent
  const others = timed.filter(e => !CHAIN.test(e.summary ?? '') && e.transparency !== 'transparent' && !/^🚗 (?!Trajet|Retour)/u.test(e.summary ?? ''));
  const clash = others.find(e => { const [a, b] = span(e); return a <= newStart && b > newStart; });
  if (clash) return { ok: false, why: `${clash.summary ?? 'un RDV'} est déjà à cette heure` };
  const nexts = [...others.map(e => span(e)[0]).filter(a => a > newStart), ...(hardLimit && hardLimit > newStart ? [hardLimit] : [])];
  const limit = nexts.length ? Math.min(...nexts) - 25 * 60_000 : Infinity;   // 20 min de route + 5 de marge
  const full = fullMs ?? e0 - s0;   // durée d'origine : une séance raccourcie par un déplacement la retrouve au retour
  const end = Math.min(newStart + full, limit);
  if (end - newStart < 45 * 60_000) return { ok: false, why: 'moins de 45 min avant ton prochain engagement' };
  const moves = [{ id: sport.id!, start: newStart, end }];
  let retourEnd = end;
  for (const e of timed.filter(x => /^🚗 Trajet → salle/u.test(x.summary ?? ''))) { const [a, b] = span(e); moves.push({ id: e.id!, start: a + delta, end: b + delta }); }
  for (const e of timed.filter(x => /^🚗 Retour maison/u.test(x.summary ?? ''))) { const [a, b] = span(e); retourEnd = end + (b - a); moves.push({ id: e.id!, start: end, end: retourEnd }); }
  for (const e of timed.filter(x => /^🚿 Douche/u.test(x.summary ?? ''))) {
    const [a, b] = span(e), shift = delta < 0 ? 0 : Math.max(0, retourEnd - a);   // plus tôt : la douche reste à sa place…
    if (shift) moves.push({ id: e.id!, start: a + shift, end: b + shift });
    const o = delta < 0 && e.recurringEventId ? /_(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})\d{2}Z$/.exec(e.id!) : null;   // …sauf si un déplacement l'avait repoussée : retour à son heure habituelle (dans l'id de l'occurrence)
    const back = o ? Math.max(Date.UTC(+o[1]!, +o[2]! - 1, +o[3]!, +o[4]!, +o[5]!), retourEnd) : a;
    if (back < a) moves.push({ id: e.id!, start: back, end: back + (b - a) });
  }
  return { ok: true, start: newStart, end, moves, shortened: end < newStart + full, full };
}

/** « Cette semaine ma séance à 8h » : séance, trajet, retour, réveil et départ déplacés, seulement ces jours-là. */
export async function moveSportTime(o: { start: string; date?: string; week?: boolean; weekday?: number; minutes?: number }): Promise<string> {
  const m = /^(\d{1,2})[:h](\d{2})?$/.exec(o.start.trim());
  const hhmm = m && Number(m[1]) >= 4 && Number(m[1]) <= 22 ? `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}` : null;
  if (!hhmm) return `❌ Je n'ai pas compris l'heure « ${o.start} ».`;
  await loadProgram();
  await planSportWeek(false);
  const { date: today, weekday } = localNow();
  const st = await getState(), cfg = await getRoutineConfig();
  const sunday = addDays(today, (7 - weekday) % 7);
  const target = o.weekday != null ? addDays(today, (o.weekday - weekday + 7) % 7) : o.date;   // « vendredi » = le prochain vendredi
  const label = (d: string) => new Date(localTs(d, '12:00')).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric' });
  const dates = Object.keys(st.plan).sort().filter(d => (o.week ? d >= today && d <= sunday : d === target) && Date.parse(st.plan[d]!.start) > Date.now() && !st.skips[d]);
  if (!dates.length) return `❌ Pas de séance à venir ${o.week ? 'cette semaine' : target ? `le ${label(target)}` : ''}.`;
  const fulls = JSON.parse((await kvGet(FULL_KEY)) ?? '{}') as Record<string, number>;
  const done: string[] = [], failed: string[] = [];
  for (const d of dates) {   // un jour après l'autre : Google Agenda refuse les écritures simultanées
    const evs = await listAgendaRange(new Date(localTs(d, '00:00')).toISOString(), new Date(localTs(d, '23:59')).toISOString(), 60).catch(() => null);
    if (!evs) { failed.push(`${label(d)} : agenda injoignable`); continue; }
    const day = cfg.days[localNow(localTs(d, '12:00')).weekday];
    const fixed = /(\d{2}:\d{2})\s+(?!petit)/.exec(day?.next ?? '')?.[1];
    const orig = fulls[d] ?? Date.parse(st.plan[d]!.end) - Date.parse(st.plan[d]!.start);   // durée normale, retrouvée au retour
    const mv = computeDayMove(evs, localTs(d, hhmm), fixed ? localTs(d, fixed) : null, o.minutes ? Math.min(orig, o.minutes * 60_000) : fulls[d]);
    if (!mv.ok) { failed.push(`${label(d)} : ${mv.why}`); continue; }
    let ok = true;
    for (const x of mv.moves) ok = await updateAgendaEvent(x.id, { start: new Date(x.start).toISOString(), end: new Date(x.end).toISOString() }).catch(() => false) && ok;
    if (!ok) { failed.push(`${label(d)} : l'agenda a refusé une partie du changement`); continue; }
    const toM = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const min = day?.sport ? toM(hhmm) - toM(day.sport[0]) : 0;
    await setSportTimeMove(d, min);
    if (min) fulls[d] ??= orig; else delete fulls[d];
    done.push(`${label(d)} ${hm(mv.start)}–${hm(mv.end)}${mv.shortened ? ' (raccourcie pour ton engagement suivant)' : ''}`);
  }
  await kvSet(FULL_KEY, JSON.stringify(Object.fromEntries(Object.entries(fulls).filter(([d]) => d >= today))), 30 * 86_400);
  await planSportWeek(true);
  if (!done.length) return `❌ Rien n'a changé. ${failed.join(' ; ')}.`;
  return `✅ Séance déplacée :\n${done.map(x => `• ${x}`).join('\n')}\nRéveil, départ et trajet suivent ces jours-là ; les semaines suivantes ne changent pas.${failed.length ? `\n⚠️ Pas déplacé : ${failed.join(' ; ')}.` : ''}`;
}

/** Phrase directe : « change ma séance de cette semaine par une séance à 8h », « demain ma séance à 8h30 ». */
export function parseSportMove(raw: string): { start: string; week?: boolean; tomorrow?: boolean; weekday?: number } | null {
  let t = raw;
  t = stripCtx(t);
  if (t.length > 120 || t.includes('?')) return null;
  const n = norm(t).replace(/\s+/g, ' ').trim();
  const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const named = DAYS.map((d, i) => (new RegExp(`\\b${d}\\b`).test(n) ? i : -1)).filter(i => i >= 0);
  const terse = new RegExp(`^(le )?(demain |)(${DAYS.join('|')}|demain) (ma )?(seance|sport|muscu|salle)\\b`).test(n);   // « vendredi sport à 8h »
  if (!/\b(seances?|sport|muscu|salle)\b/.test(n) || (!terse && !/\b(change|changer|mets?|mettre|met|deplace|deplacer|decale|decaler|passe|passer|remets?|fais|ferai|veux|avance|recule)\b/.test(n))) return null;
  if (/\b(maison|rentre|rentrer|retour|partir|pars|quelle heure)\b/.test(n)) return null;
  const tomorrow = /\bdemain\b/.test(n);
  // 09/11 : un jour précis (un seul), sauf habitude (« chaque vendredi ») ou phrase sur autre chose (« chez Houari après la salle »)
  const oneDay = !tomorrow && named.length === 1 && !/\b(chaque|tous les|toujours|desormais|apres|avant|rdv|rendez vous|client)\b/.test(n) ? named[0]! : null;
  const week = oneDay == null && /\bcette semaine\b/.test(n);
  if (oneDay == null && week === tomorrow) return null;
  const at = /\b(\d{1,2}) ?h ?(\d{2})?\b|\b(\d{1,2}) (\d{2})\b/.exec(n);
  if (!at) return null;
  const start = `${(at[1] ?? at[3])!.padStart(2, '0')}:${at[2] ?? at[4] ?? '00'}`;
  return { start, ...(oneDay != null ? { weekday: oneDay } : week ? { week } : { tomorrow }) };
}

/** Séance sur mesure pour UN jour (photo + objectif) : remplace les exercices de ce jour-là, agenda réécrit. */
export async function setCustomSession(date: string, p: ProgramSession, why: string, opts: { exact?: boolean; blocks?: CardioBlock[] } = {}): Promise<string> {
  const st = await getState();
  const type = st.plan[date]?.type ?? 'core';
  const sess = toSession(p, type);
  const all = JSON.parse((await kvGet(CUSTOM_KEY)) ?? '{}') as Record<string, CustomSession>;
  for (const k of Object.keys(all)) if (k < addDays(localNow().date, -3)) delete all[k];
  all[date] = { label: sess.label, focus: sess.focus, why: why.slice(0, 200), exercises: sess.exercises, at: Date.now(),
    ...(opts.exact ? { exact: true, emoji: sess.emoji, ...(p.warmup ? { warmup: sess.warmup } : {}) } : {}), ...(opts.blocks?.length ? { blocks: opts.blocks } : {}) };
  await kvSet(CUSTOM_KEY, JSON.stringify(all));
  customMap = all;
  await planSportWeek(true).catch(() => null);
  const log = await readSportLog();
  return sessionText(type, st.plan[date]?.minutes ?? 75, log, false, date);
}

/** 31/12 — options d'UN jour (app et Telegram). Durée changée → séance et retour recalés dans l'agenda, heure de retour à la maison suivie. */
export async function setDayOptions(date: string, o: DayOpts & { reset?: boolean }): Promise<string> {
  const st = await getState(), p = st.plan[date], today = localNow().date;
  if (date < today) return '❌ Ce jour est passé.';
  if (!p || st.skips[date]) return '❌ Pas de séance prévue ce jour-là.';
  if (o.minutes !== undefined && !(DURATIONS as readonly number[]).includes(o.minutes)) return `❌ Durées possibles : ${DURATIONS.join(', ')} min.`;
  const all = SESSIONS[st.overrides[date] ?? p.type].exercises, swap = { ...(o.reset ? {} : st.opts?.[date]?.swap) };
  for (const [a, b] of Object.entries(o.swap ?? {})) {
    const from = all.find(e => sameName(e.name, a)) ?? all.find(e => sameExercise(e.name, a)) ?? findExerciseIn(all, a, 1);
    if (!from) return `❌ « ${a} » n'est pas dans cette séance : ${all.map(e => e.name).join(', ')}.`;
    if (all.some(e => sameName(e.name, b) && e !== from)) return `❌ « ${b} » est déjà dans cette séance.`;
    if (sameName(from.name, b)) delete swap[from.name]; else swap[from.name] = b;
  }
  const { reset: _r, ...given } = o, before = st.opts?.[date]?.minutes ?? DEFAULT_MIN, next = o.reset ? null : cleanOpts({ ...st.opts?.[date], ...given, swap });
  st.opts = Object.fromEntries(Object.entries(st.opts ?? {}).filter(([d]) => d >= today && d !== date)); if (next) st.opts[date] = next;
  optMap = st.opts; await saveState(st);
  const min = next?.minutes ?? DEFAULT_MIN, start = hm(Date.parse(p.start)).replace('h', ':').padStart(5, '0'), t = timesFor(start, min);
  let warn = '';
  if (min !== before) {
    const evs = await listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString(), 60).catch(() => null);
    const iso = (x: string) => new Date(localTs(date, x)).toISOString(), back = evs?.find(e => e.id && /^🚗 Retour maison/u.test(e.summary ?? ''));
    const ok = !!evs && await updateAgendaEvent(p.eventId, { end: iso(t.end) }).catch(() => false) && (!back || await updateAgendaEvent(back.id!, { start: iso(t.end), end: iso(t.home) }).catch(() => false));
    if (!ok) warn = '\n⚠️ L\'agenda n\'a pas pris la nouvelle heure de fin.';
    if (start < '07:15') await import('./gym-live.js').then(m => m.setHomeBy(date, min > DEFAULT_MIN ? t.home : null)).catch(() => {});
  }
  await planSportWeek(true).catch(() => null);
  return `✅ ${dayLabel(date, p.type)} du ${date.slice(8)}/${date.slice(5, 7)} : ${optsText(next, start)}.${warn}`;
}
/** Remplacement gardé dans le programme officiel (toutes les semaines), partout où l'exercice est prévu. */
export async function replaceForever(from: string, to: string): Promise<string> {
  const p = JSON.parse((await kvGet(PROGRAM_KEY)) ?? 'null') as SportProgram | null; if (!p?.sessions?.length) return '❌ Pas de programme enregistré.';
  const name = to.trim().slice(0, 80); if (!name) return '❌ Par quel exercice ?';
  let n = 0;
  const sessions = p.sessions.map(s => s.exercises.some(e => sameName(e.name, name)) ? s : { ...s, exercises: s.exercises.map(e => { if (!sameName(e.name, from)) return e; n++; const { tip: _t, alt: _a, ...rest } = e; return { ...rest, name, alt: [e.name, ...altsOf(name)].filter((a, i, l) => l.indexOf(a) === i).slice(0, 3) }; }) });
  if (!n) return `❌ « ${from} » n'est pas dans ton programme, ou « ${name} » est déjà dans la même séance.`;
  await kvSet(`${PROGRAM_KEY}:avant`, JSON.stringify(p), 60 * 86_400);   // filet
  await setSportProgram({ sessions, source: p.source });
  return `✅ Programme : « ${from} » devient « ${name} » (${n} séance${n > 1 ? 's' : ''}), chaque semaine.`;
}

/** 29/11 (Kouider : « cliquer sur les séances à venir, les afficher en grand et modifier les exercices ») :
 *  séance d'UN jour réécrite depuis l'agenda FORME — ses exercices, dans SON ordre (exact), échauffement et cardio gardés. */
export async function editDaySession(date: string, o: { label?: string; warmup?: string; exercises: ProgramExercise[] }): Promise<void> {
  const st = await getState();
  const type = st.overrides[date] ?? st.plan[date]?.type ?? 'core';
  const cur = customMap[date];
  const exs = (o.exercises ?? []).filter(e => e?.name).slice(0, 15);
  if (!exs.length) throw new Error('au moins un exercice');
  await setCustomSession(date, { label: (o.label || cur?.label || SESSIONS[type].label).slice(0, 40), ...(cur?.emoji ? { emoji: cur.emoji } : {}), warmup: (o.warmup || cur?.warmup || SESSIONS[type].warmup) ?? undefined, exercises: exs },
    'séance modifiée dans FORME', { exact: true, ...(cur?.blocks?.length ? { blocks: cur.blocks } : {}) });
}
/** Revenir à la séance normale du programme pour ce jour (annule la modification). */
export async function resetDaySession(date: string): Promise<void> {
  if ((await getState()).swapped?.[date]) { await restoreDaySession(date); return; }
  const all = JSON.parse((await kvGet(CUSTOM_KEY).catch(() => null)) ?? '{}') as Record<string, CustomSession>;
  if (all[date]) { delete all[date]; await kvSet(CUSTOM_KEY, JSON.stringify(all)); customMap = all; }
  await planSportWeek(true).catch(() => null);
}

// ── 15/12 (Kouider, carte du corps) : « quand je choisis un truc ici il remplace la séance prévue sans échec dessus, et il propose de
// le programmer sur mes prochaines séances et remplace celle que je choisis ». Une seule porte pour l'app ET Telegram. ──────────────
const swapInfo = (st: SportState, date: string) => { const w = st.swapped?.[date]; return w ? { label: w.label, mode: w.mode } : null; };
/** Retient la séance remplacée (la 1re : remplacer deux fois garde toujours la vraie séance d'origine). */
function markSwapped(st: SportState, date: string, mode: SwapMode): void {
  const old = st.swapped?.[date], type = st.overrides[date] ?? st.plan[date]?.type ?? ROTATION[st.next]!;
  (st.swapped ??= {})[date] = old ? { ...old, mode, at: Date.now() }
    : { mode, label: dayLabel(date, type), type, at: Date.now(), prev: { ...(st.overrides[date] ? { override: st.overrides[date] } : {}), ...(customMap[date] ? { custom: customMap[date] } : {}) } };
}
async function writeCustom(date: string, c: CustomSession | null): Promise<void> {
  const all = JSON.parse((await kvGet(CUSTOM_KEY)) ?? '{}') as Record<string, CustomSession>;
  if (c) all[date] = c; else delete all[date];
  await kvSet(CUSTOM_KEY, JSON.stringify(all)); customMap = all;
}
async function carryCustom(from: string, to: string, c: CustomSession, w?: Swapped): Promise<void> {
  await writeCustom(from, null); await writeCustom(to, c);
  const st = await getState();
  if (st.swapped?.[from]) delete st.swapped[from];
  if (w) (st.swapped ??= {})[to] = { ...w, prev: undefined };
  await saveState(st);
  await planSportWeek(true).catch(() => null);
}
/** Case du programme la plus proche de ces exercices (sert aux statistiques et à la récupération ; le nom affiché reste le sien). */
export async function slotForExercises(list: ProgramExercise[]): Promise<SessionType> {
  await loadProgram();
  const want = new Map<string, number>();
  for (const e of list) { const m = guessMuscle(e.name, e.muscle); want.set(m, (want.get(m) ?? 0) + (Number(e.sets) || 3)); }
  let best = ROTATION[0]!, top = -1;
  for (const t of ROTATION) {
    const tot = SESSIONS[t].exercises.reduce((a, e) => a + e.sets, 0) || 1;
    const sc = [...want].reduce((a, [m, n]) => a + n * SESSIONS[t].exercises.filter(e => e.muscle === m).reduce((b, e) => b + e.sets, 0) / tot, 0);
    if (sc > top) { top = sc; best = t; }
  }
  return best;
}
export interface UpcomingSlot { date: string; type: SessionType; label: string; start: string; end: string; minutes: number; today: boolean; swapped: { label: string; mode: SwapMode } | null; exercises: string[] }
/** Séances encore à faire (aujourd'hui compris), celles qu'il peut remplacer. */
export async function upcomingSlots(): Promise<UpcomingSlot[]> {
  let st = await getState();
  if (await freshPlan(st)) st = await getState();
  const today = localNow().date, log = await readSportLog();
  return Object.keys(st.plan).sort().filter(d => d >= today && !st.skips[d] && !log.some(l => l.date === d)).map(d => {
    const p = st.plan[d]!;
    return { date: d, type: p.type, label: dayLabel(d, p.type), start: p.start, end: p.end, minutes: p.minutes, today: d === today, swapped: swapInfo(st, d), exercises: fitSession(p.type, p.minutes, d).exercises.filter(e => !e.optional).map(e => e.name) };
  });
}
/** Remplace la séance prévue d'un jour par la sienne. Agenda, app, appel du matin et coach en direct suivent. */
export async function replaceDaySession(date: string, p: { label: string; exercises: ProgramExercise[]; warmup?: string }, mode: SwapMode = 'shift', why = 'choisie par toi sur la carte du corps'): Promise<{ replaced: string; mode: SwapMode }> {
  const exs = p.exercises.filter(e => e?.name).slice(0, 12);
  if (!exs.length) throw new Error('Ajoute au moins un exercice');
  const slot = (await upcomingSlots()).find(x => x.date === date);
  if (!slot) throw new Error('Pas de séance à remplacer ce jour-là (déjà faite, annulée ou jour de repos)');
  const type = await slotForExercises(exs);
  const st = await getState();
  markSwapped(st, date, mode);
  const replaced = st.swapped![date]!.label;
  st.overrides[date] = type;
  if (st.history[date] === 'missed') delete st.history[date];
  await saveState(st);
  await setCustomSession(date, { label: p.label.slice(0, 40), emoji: '🎯', ...(p.warmup ? { warmup: p.warmup } : {}), exercises: exs }, `${why} — à la place de ${replaced}`, { exact: true });
  return { replaced, mode };
}
/** « Remets la séance prévue » : le jour retrouve exactement ce qu'il y avait avant le remplacement. */
export async function restoreDaySession(date: string): Promise<string | null> {
  const st = await getState();
  const w = st.swapped?.[date];
  if (!w) return null;
  delete st.swapped![date];
  if (w.prev?.override) st.overrides[date] = w.prev.override; else delete st.overrides[date];
  await saveState(st);
  await writeCustom(date, (w.prev?.custom as CustomSession | undefined) ?? null);
  await planSportWeek(true).catch(() => null);
  return w.label;
}
/** Séance hors créneau (jour de repos, 2e séance) : mêmes exercices habillés (charges, photos), sans toucher au programme. */
export async function looseSession(p: { label: string; exercises: ProgramExercise[] }) {
  const date = localNow().date, type = await slotForExercises(p.exercises);
  await getState();
  const keep = addons; let sess: ReturnType<typeof toSession>;
  try { addons = []; sess = toSession({ label: p.label, emoji: '🎯', exercises: p.exercises }, type); } finally { addons = keep; }
  return { date, type, ...sess, deload: false, low: false, form: null, custom: 'choisie par toi sur la carte du corps', swapped: null, exercises: await decorateExercises(sess.exercises, date),
    finisher: null, estMin: estMinutes(sess.exercises), start: new Date().toISOString(), end: new Date(Date.now() + 75 * 60_000).toISOString(), minutes: 75, arrived: null };
}
export const estMinutes = (l: Array<{ sets: number; reps: string; rest: number }>): number => Math.round(l.reduce((a, e) => a + exMinutes(e as Exercise), 0) + 8);
/** Habille une liste d'exercices nommés (charge conseillée, dernière fois, photo) — aperçu avant de choisir. */
export async function previewExercises(list: ProgramExercise[]) {
  const t = await slotForExercises(list); await getState();
  const keep = addons; let x: Exercise[];
  try { addons = []; x = toSession({ label: 'x', exercises: list }, t).exercises; } finally { addons = keep; }
  return decorateExercises(x, localNow().date);
}

// ── Séance dictée (28/10) : « vendredi 20 min tapis, puis dos + triceps de la vidéo, 20 min elliptique » ──────
const CARDIO_KIND: Array<[string, RegExp]> = [
  ['tapis', /tapis|treadmill|course|running|\brun\b|marche|walk/i], ['elliptique', /ellipti/i], ['vélo', /v[ée]lo|cycl|bike|spinning/i],
  ['rameur', /rameur|rowing|\brow/i], ['escalier', /escalier|stair|stepper/i],
];
const cardioKind = (n: string) => CARDIO_KIND.find(([, re]) => re.test(n))?.[0] ?? null;
const LIFT_RE = /strength|renfo|muscu|force|functional|fonctionnel|halt[ée]ro|weight|poids/i;

/** Programme une séance précise un jour donné (agenda créé ou mis à jour, app, Telegram) + cardio avant / après à vérifier avec Santé. */
export async function planCustomDay(o: { date: string; start?: string; label?: string; exercises: ProgramExercise[]; before?: Array<{ name: string; min: number; flex?: boolean }>; after?: Array<{ name: string; min: number; flex?: boolean }>; source?: string; homeBy?: string }): Promise<string> {
  const { date } = o;
  if (date < localNow().date) return '❌ Cette date est passée.';
  // Pas d'heure donnée → on garde celle déjà demandée pour ce jour (une séance changée ne fait pas oublier « maison à 7h20 »)
  const homeBy = /^\d{1,2}[:h]\d{2}$/.test(o.homeBy ?? '') ? o.homeBy!.replace('h', ':').padStart(5, '0') : await (await import('./gym-live.js')).getHomeBy(date);
  // min 0 / flex = « le temps qui me reste » : calé en direct sur l'heure où il doit partir (gym-live.ts)
  const blk = (l: Array<{ name: string; min: number; flex?: boolean }> | undefined, when: CardioBlock['when']): CardioBlock[] =>
    (l ?? []).filter(b => b?.name).map(b => { const flex = !!b.flex || Number(b.min) === 0; return { name: String(b.name).slice(0, 40), min: flex ? 15 : Math.max(1, Math.min(120, Math.round(Number(b.min) || 20))), when, ...(flex ? { flex } : {}) }; });
  const blocks = [...blk(o.before, 'avant'), ...blk(o.after, 'apres')];
  const cardioEx = (b: CardioBlock): ProgramExercise => ({ name: b.name, sets: 1, reps: `${b.min} min`, rest: 0, muscle: 'cardio', tip: b.when === 'avant' ? 'Échauffement : allure régulière, tu dois pouvoir parler.' : 'Zone 2 : allure où tu peux parler en phrases courtes — c\'est ce qui fait fondre le ventre.' });
  await loadAddons();
  const lifts = withAddons((o.exercises ?? []).filter(e => e?.name).slice(0, 12), addons, o.label).exercises.slice(0, 14);
  if (!lifts.length && !blocks.length) return '❌ Donne-moi les exercices (ceux de la vidéo / photo) et/ou le cardio.';
  const st = await getState();
  if (st.skips[date]) await setSportSkip(date, null);
  // Type de la journée (pour la rotation et les stats) d'après les muscles dominants — le jour garde SES exercices
  const ms = lifts.map(e => guessMuscle(e.name, e.muscle));
  const has = (m: Muscle) => ms.filter(x => x === m).length;
  // Programme officiel : la séance du même nom (« Épaules ») garde SA case de rotation, sinon on devine par les muscles
  const named = o.label ? ROTATION.find(t => slug(SESSIONS[t].label) === slug(o.label!)) : undefined;
  const type: SessionType = named ?? (!lifts.length ? 'cardio' : has('jambes') > lifts.length / 2 ? 'legs' : has('dos') && (has('pecs') || has('epaules')) ? 'upper'
    : has('dos') ? 'pull' : has('pecs') || has('epaules') ? 'push' : has('abdos') > lifts.length / 2 ? 'core' : 'upper');
  const st2 = await getState();
  // 15/12 : séance dictée à la place de celle du programme → celle-ci revient au prochain créneau, jamais « ratée », et se remet en 1 phrase
  if (!named && st2.plan[date]) markSwapped(st2, date, 'shift'); else if (st2.swapped?.[date]) delete st2.swapped[date];
  st2.overrides[date] = type; await saveState(st2);
  const label = (o.label || (lifts.length ? [...new Set(ms.filter(m => m !== 'cardio'))].map(m => ({ pecs: 'Pecs', dos: 'Dos', epaules: 'Épaules', bras: 'Bras', jambes: 'Jambes', abdos: 'Abdos', cardio: 'Cardio' })[m]).join(' + ') : 'Cardio')).slice(0, 40);
  const p: ProgramSession = { label, emoji: '🎯', ...(blocks.some(b => b.when === 'avant') ? { warmup: `${blocks.filter(b => b.when === 'avant').map(b => `${b.min} min ${b.name}`).join(' + ')} (fait l'échauffement) + 1 série légère au 1er exercice` } : {}),
    exercises: [...blocks.filter(b => b.when === 'avant').map(cardioEx), ...lifts, ...blocks.filter(b => b.when === 'apres').map(cardioEx)] };
  // Durée réelle : cardio + muscu (séries × (effort + repos)) + 5 min de battement, arrondie au quart d'heure
  const est = blocks.reduce((a, b) => a + b.min, 0) + lifts.reduce((a, e) => a + (Number(e.sets) || 3) * (0.9 + (Number(e.rest) || 90) / 60), 0) + 5;
  const total = Math.max(30, Math.ceil(est / 15) * 15);
  const evs = await listAgendaRange(new Date(localTs(date, '00:00')).toISOString(), new Date(localTs(date, '23:59')).toISOString(), 60).catch(() => null);
  const slot = (evs ?? []).find(e => isSport(e) && e.transparency !== 'transparent');
  const cfg = await getRoutineConfig();
  const dow = new Date(localTs(date, '12:00')).getUTCDay();
  const hhmm = /^\d{1,2}[:h]\d{2}$/.test(o.start ?? '') ? o.start!.replace('h', ':').padStart(5, '0') : null;
  const startMs = hhmm ? localTs(date, hhmm) : slot?.start.dateTime ? Date.parse(slot.start.dateTime) : localTs(date, cfg.days[dow]?.sport?.[0] ?? '06:00');
  let endMs = startMs + total * 60_000;
  let homeNote = '';
  if (homeBy) {
    const { setHomeBy, gymToHomeMin } = await import('./gym-live.js');
    await setHomeBy(date, homeBy);
    const road = await gymToHomeMin().catch(() => 20);
    const leave = localTs(date, homeBy) - (road + 3) * 60_000;
    if (leave > startMs + 20 * 60_000) endMs = leave;
    homeNote = `\n\n🏠 À la maison à ${homeBy.replace(':', 'h')} : départ de la salle vers ${hm(leave)} (≈ ${road} min de route, recalculé avec le trafic le jour même). À la salle je te suis en direct : je te dis ce qu'il reste, je te demande tes charges à chaque série et je t'appelle quand il faut partir.`;
  }
  let agenda: string;
  if (slot?.id) {
    const ok = await updateAgendaEvent(slot.id, { start: new Date(startMs).toISOString(), end: new Date(Math.max(endMs, hhmm ? 0 : Date.parse(slot.end.dateTime!))).toISOString() }).catch(() => false);
    agenda = ok ? 'créneau sport de l\'agenda mis à jour' : 'agenda injoignable (séance gardée quand même)';
  } else {
    const { createAgendaEvent } = await import('./google-calendar.js');
    const id = await createAgendaEvent(`🏋️ ${label.toUpperCase()} — salle`, new Date(startMs).toISOString(), new Date(endMs).toISOString()).catch(() => null);
    agenda = id ? 'créneau créé dans ton agenda' : 'agenda injoignable (séance gardée quand même)';
  }
  const text = await setCustomSession(date, p, o.source ?? 'séance dictée par Kouider', { exact: true, blocks });
  const fmt = new Date(startMs).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  const check = [...blocks.map(b => `${b.name} ${b.flex ? 'le temps qui reste' : `${b.min} min`}`), ...(lifts.length ? ['la muscu'] : [])].join(', ');
  return `✅ ${fmt}, ${hm(startMs)}–${hm(endMs)} (${Math.round((endMs - startMs) / 60_000)} min) : ${agenda}, séance aussi dans l'app et dans ton appel du matin.\n\n${text}${homeNote}\n\n⌚ Je vérifierai avec Santé / Forme de l'iPhone : ${check}. Lance un entraînement par partie sur ta montre (Tapis / Muscu / Elliptique) pour que je voie chaque bloc.`;
}

/** Séance du jour découpée pour le coach en direct (gym-live.ts) : cardio avant, muscu, cardio après. */
export async function liveSessionPlan(date: string): Promise<{ type: SessionType; label: string; exercises: Exercise[]; before: CardioBlock[]; after: CardioBlock[] }> {
  const st = await getState();
  const p = st.plan[date], c = customMap[date];
  const type = st.overrides[date] ?? p?.type ?? ROTATION[st.next]!;
  const blocks = c?.blocks ?? [];
  const exercises = fitSession(type, p?.minutes ?? 75, date).exercises.filter(e => !(e.muscle === 'cardio' && blocks.some(b => b.name === e.name)));
  // coach à la voix : il compte un exercice après l'autre → repos court sur le 1er d'un enchaînement
  return { type, label: dayLabel(date, type), exercises: exercises.map(e => e.link ? { ...e, rest: 45 } : e), before: blocks.filter(b => b.when === 'avant'), after: blocks.filter(b => b.when === 'apres') };
}

/** Ce que Santé a vu ce jour-là comparé à la séance dictée (bloc par bloc). null si rien de dicté ou déjà dit. */
export async function compareWithWatch(date: string, items: Array<{ name: string; min: number }>): Promise<string | null> {
  await getState();
  const c = customMap[date];
  if (!c?.exact || !items.length) return null;
  const sig = items.map(i => `${i.name}:${Math.round(i.min)}`).join('|');
  if ((await kvGet(`kouider:sport:watchcheck:${date}`).catch(() => null)) === sig) return null;
  await kvSet(`kouider:sport:watchcheck:${date}`, sig, 3 * 86_400);
  const used = new Set<number>();
  const lines: string[] = []; let missing = 0;
  const take = (ok: (n: string) => boolean) => { const i = items.findIndex((x, k) => !used.has(k) && ok(x.name)); if (i >= 0) used.add(i); return i >= 0 ? items[i]! : null; };
  for (const b of c.blocks ?? []) {
    const kind = cardioKind(b.name);
    const w = take(n => kind ? cardioKind(n) === kind : !LIFT_RE.test(n));
    if (!w) { lines.push(`❌ ${b.name} ${b.min} min : pas vu`); missing++; }
    else if (w.min > 0 && w.min < b.min * 0.8) lines.push(`⚠️ ${b.name} : ${Math.round(w.min)} min sur ${b.min}`);
    else lines.push(`✅ ${b.name}${w.min > 0 ? ` ${Math.round(w.min)} min` : ''}`);
  }
  if (c.exercises.some(e => e.muscle !== 'cardio')) {
    const w = take(n => LIFT_RE.test(n) || !cardioKind(n));
    if (w) lines.push(`✅ Muscu (${c.label})${w.min > 0 ? ` ${Math.round(w.min)} min` : ''}`); else { lines.push(`❌ Muscu (${c.label}) : pas vue`); missing++; }
  }
  const head = !missing ? '🎯 Séance faite comme prévu, bravo !' : missing === lines.length ? '🤔 Rien de ta séance prévue dans Santé' : '📋 Séance faite en partie';
  return `${head}\n${lines.join('\n')}${missing ? '\nSi tu l\'as faite sans la montre, dis-le-moi et je la coche.' : ''}`;
}

export const exerciseLibraryText = () => Object.values(DEFAULT_SESSIONS).flatMap(x => x.exercises).map(e => `${e.name} (${e.muscle})`).filter((v, i, a) => a.indexOf(v) === i).join(', ');

// ── Apple Watch (Raccourci Santé, 28/10) ─────────────────────────────────────
/** Note de forme donnée par la montre (cœur / VFC) — seulement s'il ne l'a pas donnée lui-même ce matin. */
export async function setFormFromWatch(date: string, score: number): Promise<string | null> {
  const st = await getState();
  if (st.form[date] != null) return null;
  return setMorningForm(date, score);
}

/** Entraînement enregistré par la montre → séance cochée (journal + FORME), sans qu'il ait à le dire. */
export async function markWatchWorkout(date: string, minutes: number, name: string): Promise<string | null> {
  const log = await readSportLog();
  if (log.some(l => l.date === date)) return null;            // déjà notée (par lui ou un envoi précédent)
  const st = await getState();
  if (st.undone?.[date]) return null;                          // il l'a décochée lui-même dans FORME
  const type: SessionType = st.overrides[date] ?? st.plan[date]?.type ?? (/cardio|course|run|marche|walk|vélo|cycl|elliptique|rameur|row/i.test(name) ? 'cardio' : ROTATION[st.next] ?? 'push');
  await logSportSession({ date, type, ...(minutes > 0 ? { durationMin: Math.round(minutes) } : {}), note: `Apple Watch : ${name}`.slice(0, 80), sets: [] });
  await import('./forme.js').then(f => f.updateDay('kouider', date, d => {
    if (!d.workout) d.workout = { session: 0, label: SESSIONS[type].label, sets: [], ...(minutes > 0 ? { durationMin: Math.round(minutes) } : {}), at: Date.now() };
  })).catch(() => {});
  return `🏋️ Séance${minutes > 0 ? ` de ${Math.round(minutes)} min` : ''} (${name}) vue par ta montre → ${SESSIONS[type].label} cochée dans ton coach.`;
}

/** id d'exercice du coach → muscle + nom (programme officiel + séances sur mesure), pour les stats de FORME. */
export async function exerciseMuscles(): Promise<Record<string, { muscle: string; name: string }>> {
  await getState();
  return Object.fromEntries(ALL_EXERCISES().map(e => [e.id, { muscle: e.muscle, name: e.name }]));
}

// 03/11 : « annulé ma séance de sport de demain je me repose » → le cerveau a répondu « ✅ annulée » SANS appeler l'outil
// (tools: []) et l'agenda gardait la séance. → l'annulation est faite par le CODE, avant le cerveau, qui reçoit le résultat.
export function parseSportCancel(raw: string): { date: string; reason: string } | null {
  // 05/11 : avec « [Contexte : ne pas déranger…] » devant (trop long, et la consigne parle de « séance sport ») → on ne lit que ce qu'il a dit
  raw = stripCtx(raw);
  if (raw.includes('?') || raw.length > 400) return null;
  const s = norm(raw);
  if (/remet|reprend|unskip|annule l.annulation|finalement je (vais|fais)/.test(s)) return null;
  // 21/11 : « j'ai pas été à la salle ce matin », « je suis pas allé au sport aujourd'hui » = séance pas faite
  const notGone = /\b(pas|jamais) (ete|alle|allee|pu aller|pu y aller|pu m.?entrainer)( (m.?entrainer|a la (salle|muscu|gym)|au (sport|gym)|a l.?entrainement|faire (du sport|ma seance)))?\b/.test(s)
    && /\b(seance|sport|salle|muscu|gym|entrainer|entrainement|training)\b/.test(s);
  const cancel = notGone || /\b(annul\w*|supprim\w*|enl[eè]v\w*|retir\w*|saut\w*|pas de (sport|salle|seance|muscu)|je (ne )?(fais|vais) pas (a la )?(sport|salle|seance|muscu)|pas (a la )?salle|je (ne )?(vais|peux|pourrai|pourrais|serai) pas (aller|y aller|pouvoir aller|la)\b|je (ne )?(peux|pourrai) pas (aussi |non plus )?(pour )?(la |le |ma |au |a la )(sport|salle|seance|muscu))\b/.test(s);   // 23/11 « je vais pas aller demain à la salle »
  const sport = /\b(seance|sport|salle|muscu|gym|entrainer|entrainement|training)\b/.test(s);
  if (!cancel || !sport) return null;
  // le jour le plus PROCHE du mot séance/sport (« prise de sang lundi … ma séance de demain » → demain)
  const at = s.search(/\b(seance|sport|salle|muscu|entrainement|training)\b/);
  const ds = [...s.matchAll(/\b(demain|aujourd.?hui|ce matin|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/g)]
    .sort((a, b) => Math.abs(a.index! - at) - Math.abs(b.index! - at));
  const dw = ds[0]?.[1];
  if (!dw) return null;
  const date = /aujourd|ce matin/.test(dw) ? localNow().date : parseDate(dw);
  const reason = /malade|grippe|fievre|\bpas (?:tres |trop )?bien\b/.test(s) ? 'malade' : /fatigu|creve/.test(s) ? 'fatigué' : notGone ? 'pas allé' : /regl|occup|truc|chose|rdv|rendez|boulot|travail/.test(s) ? 'empêché' : 'repos demandé';
  return { date, reason };
}
/** 27/12 : « lundi je peux pas aussi » juste après une séance annulée = annuler aussi ce jour-là (la phrase seule ne dit pas « sport »). */
const CANCEL_AT = 'kouider:sport:cancel_at';
export function parseCancelAgain(raw: string): { date: string; reason: string } | null {
  if (raw.includes('?')) return null;
  const s = norm(stripCtx(raw)).replace(/[^a-z' ]+/g, ' ').replace(/ +/g, ' ').trim();
  const m = /^(?:et )?(demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?: aussi| non plus)? (?:je |j )?(?:ne )?(?:peux|peu|pourrai|vais) pas(?: y aller)?(?: aussi| non plus)?$/.exec(s)
    ?? /^(?:et )?(?:je |j )?(?:ne )?(?:peux|peu|pourrai|vais) pas(?: y aller)? (demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?: aussi| non plus)?$/.exec(s)
    ?? /^(?:et )?(demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) (?:aussi|non plus)$/.exec(s);
  return m ? { date: parseDate(m[1]!), reason: 'empêché' } : null;
}
export async function sportCancelAgain(raw: string): Promise<{ date: string; reason: string } | null> {
  const c = parseCancelAgain(raw);
  if (!c) return null;
  const at = Number(await kvGet(CANCEL_AT).catch(() => null)) || 0;
  return Date.now() - at < 10 * 60_000 ? c : null;
}
export async function runSportCancel(c: { date: string; reason: string }, raw = ''): Promise<{ date: string; text: string }> {
  const d = await skipDate(c.date, stripCtx(raw));
  await kvSet(CANCEL_AT, String(Date.now())).catch(() => {});
  return { date: d.date, text: await skipText(d.date, c.reason, await setSportSkip(d.date, c.reason), d.note) };
}

/** Dates décochées par Kouider (« pas faite ») — pour FORME (calendrier, objectif, bilans). */
export async function undoneDates(): Promise<Set<string>> {
  return new Set(Object.keys((await getState()).undone ?? {}));
}

/** 07/11 Kouider : « je dois pouvoir cocher les séances de la semaine si elles sont faites ou pas ; si je la décoche il me donne
 *  les exercices à faire ». Décocher = journal, FORME, arrivée GPS effacés (gardés de côté pour recocher), séance remise dans la
 *  rotation (refaite au prochain créneau). Cocher = séance notée « faite » (ou ce qui avait été effacé remis). */
export async function setSessionDone(date: string, done: boolean): Promise<string> {
  const today = localNow().date;
  if (date > today) return 'On ne peut pas cocher une séance du futur.';
  const BK = `kouider:sport:undo:${date}`;
  const st = await getState();
  const log = await readSportLog();
  const f = await import('./forme.js');
  const L = ROTATION.length;
  const wasDone = st.history[date] === 'done';
  const type: SessionType = st.plan[date]?.type ?? st.overrides[date] ?? log.find(l => l.date === date)?.type ?? ROTATION[st.next % L] ?? 'push';
  if (!done) {
    const days = await f.readDays('kouider').catch(() => ({} as Record<string, { workout?: unknown }>));
    await kvSet(BK, JSON.stringify({ log: log.filter(l => l.date === date), workout: days[date]?.workout ?? null, arrived: st.arrived[date] ?? null, history: st.history[date] ?? null })).catch(() => {});
    await kvSet(LOG_KEY, JSON.stringify(log.filter(l => l.date !== date)));
    await f.updateDay('kouider', date, d => { delete d.workout; }).catch(() => {});
    delete st.arrived[date];
    (st.undone ??= {})[date] = Date.now();
    // elle avait fait avancer la rotation → on recule : c'est elle qui revient au prochain créneau
    if (wasDone && st.swapped?.[date]?.mode !== 'shift' && (st.swapped?.[date] || ROTATION[(st.next - 1 + L) % L] === type)) st.next = (st.next - 1 + L) % L;
    if (date < today) st.history[date] = 'missed'; else delete st.history[date];
    await saveState(st);
    await planSportWeek(true).catch(() => null);
    return `${dayLabel(date, type)} du ${date.slice(8)}/${date.slice(5, 7)} décochée : pas faite. Elle revient au prochain créneau.`;
  }
  if (st.undone) delete st.undone[date];
  await saveState(st);
  const bk = await kvGet(BK).then(x => JSON.parse(x ?? 'null') as { log: SessionLog[]; workout: unknown; arrived: number | null } | null).catch(() => null);
  if (bk?.log.length) {
    const cur = await readSportLog();
    await kvSet(LOG_KEY, JSON.stringify([...cur.filter(l => l.date !== date), ...bk.log].sort((a, b) => a.date.localeCompare(b.date)).slice(-300)));
    if (bk.workout) await f.updateDay('kouider', date, d => { (d as { workout?: unknown }).workout = bk.workout; }).catch(() => {});
  } else {
    await logSportSession({ date, type, sets: [], note: 'Cochée à la main dans FORME' });
    await f.updateDay('kouider', date, d => { if (!d.workout) d.workout = { session: 0, label: SESSIONS[type].label, sets: [], at: Date.now() }; }).catch(() => {});
  }
  const st2 = await getState();
  if (bk?.arrived) st2.arrived[date] = bk.arrived;
  const closed = date < today || (st2.plan[date] && Date.parse(st2.plan[date]!.end) <= Date.now());
  if (closed && st2.history[date] !== 'done') {
    if (st2.swapped?.[date] ? st2.swapped[date]!.mode === 'skip' : ROTATION[st2.next % L] === type) st2.next = (st2.next + 1) % L;
    st2.history[date] = 'done';
  }
  await saveState(st2);
  await kvSet(BK, 'null').catch(() => {});
  await planSportWeek(true).catch(() => null);
  return `✅ ${dayLabel(date, type)} du ${date.slice(8)}/${date.slice(5, 7)} cochée : faite.`;
}

/** 23/11 : séance prévue (ou qui aurait eu lieu) ce jour-là → type + nom du programme, pour la version maison. */
export async function plannedSessionLabel(date: string): Promise<{ type: SessionType; label: string }> {
  await loadProgram();
  const st = await getState();
  const type: SessionType = st.overrides[date] ?? st.plan[date]?.type ?? (await nextSessionDate(date))?.type ?? ROTATION[st.next % ROTATION.length] ?? 'push';
  return { type, label: SESSIONS[type]?.label ?? type };
}

/** 24/11 — séance MAISON dans l'app : mêmes exercices habillés comme ceux de la salle (dernière fois, photos, vidéo). */
export async function decorateExercises(exs: Exercise[], date: string) {
  const log = await readSportLog();
  return exs.map(e => ({ ...e, suggestion: suggestFor(e, log, date), timed: isTimed(e), demo: demoFor(e), video: videoOf(e.name) }));
}

/** 24/11 — séance d'un TYPE donné pour une date sans créneau (jour MAISON : mardi annulé, jeudi, dimanche). */
export async function sessionForType(type: SessionType, date: string) {
  await Promise.all([loadProgram(), loadPhotoIndex()]);
  const log = await readSportLog();
  const fit = fitSession(type, 75, date);
  return { date, type, ...SESSIONS[type], comeback: backInfo(date), deload: fit.deload, low: fit.low, form: null, exercises: fit.exercises.map(e => ({ ...e, suggestion: suggestFor(e, log, date), timed: isTimed(e), demo: demoFor(e), video: videoOf(e.name) })),
    finisher: fit.finisher ?? null, estMin: fit.estMin, start: `${date}T09:00:00.000Z`, end: `${date}T10:15:00.000Z`, minutes: 75, arrived: null };
}
/** Ce qui est prévu / fait ce jour-là (pour éviter les mêmes muscles 2 jours de suite). */
export type DayInfo = { type: SessionType | null; skip: string | null; planned: boolean; logged: SessionType | null; missed: boolean };
export async function dayInfos(dates: string[]): Promise<Record<string, DayInfo>> {
  const st = await getState();
  const log = await readSportLog();
  const today = localNow().date;
  return Object.fromEntries(dates.map(date => {
    const l = log.find(x => x.date === date && x.sets.length);
    const p = st.plan[date];
    // séance de salle ratée AUJOURD'HUI (créneau passé, pas venu à la salle, rien noté, rien dit) → la maison est encore possible ce soir
    const missed = !!p && !st.skips[date] && date === today && Date.parse(p.end) < Date.now() && !st.arrived[date] && !l && !log.some(x => x.date === date);
    return [date, { type: st.overrides[date] ?? p?.type ?? null, skip: st.skips[date] ?? null, planned: !!p && !st.skips[date] && !missed, logged: l?.type ?? null, missed }];
  }));
}
export async function dayInfo(date: string): Promise<DayInfo> { return (await dayInfos([date]))[date]!; }
export const sessionMuscles = (t: SessionType): string[] => SESSIONS[t]?.muscles ?? [];

// 06/12 (vérif de sa séance du 7/12) : le coach photo avait mis « Pec deck 11,5 kg » et « développé haltères 16 kg × 8 »
// alors qu'il fait 66 kg au papillon et 18 kg au développé incliné → les poids ne venaient pas de son historique
// (noms différents = aucun lien avec ses vraies séances). Le coach reçoit maintenant ses VRAIS derniers poids, et chaque
// exercice qui est le même mouvement qu'un exercice déjà fait reprend son nom exact (→ les charges suivent son historique).
export async function realHistoryForCoach(days = 45): Promise<{ text: string; names: string[] }> {
  const log = await readSportLog();
  const k = await exKeyer();
  const from = addDays(localNow().date, -days);
  const last = new Map<string, { name: string; kg: number; reps: number | null; date: string }>();
  for (const s of log) {
    if (s.date < from) continue;
    for (const x of s.sets) {
      if (x.kg == null || !(x.kg > 0)) continue;
      const name = k.name(x.ex), key = k.key(x.ex);
      const cur = last.get(key);
      if (!cur || s.date > cur.date || (s.date === cur.date && x.kg > cur.kg)) last.set(key, { name, kg: x.kg, reps: x.reps ?? null, date: s.date });
    }
  }
  const rows = [...last.values()].sort((a, b) => b.date.localeCompare(a.date));
  const fr = (n: number) => String(n).replace('.', ',');
  return {
    names: rows.map(r => r.name),
    text: rows.length ? rows.slice(0, 40).map(r => `« ${r.name} » : ${fr(r.kg)} kg${r.reps ? ` × ${r.reps}` : ''} (${r.date.slice(8)}/${r.date.slice(5, 7)})`).join('\n') : '',
  };
}
/** Nom déjà utilisé dans son historique pour le MÊME mouvement (même matériel, même inclinaison) — sinon le nom donné. */
export function snapToHistoryName(name: string, names: string[]): string {
  if (names.some(n => sameName(n, name))) return name;
  const cand = names.filter(n => sameMove(n, name) && (sameExercise(n, name) || (() => {
    const w = (t: string) => new Set(norm(t).split(/\s+/).filter(x => x.length > 3));
    const a = w(n), b = w(name); let c = 0; for (const x of a) if (b.has(x)) c++;
    return c >= 2 || (c >= 1 && Math.min(a.size, b.size) <= 1);
  })()));
  return cand[0] ?? name;
}
