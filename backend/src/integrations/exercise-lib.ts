import { kvGet, kvSet } from './app-store.js';
import { createAnthropic } from './anthropic-compat.js';

// BIBLIOTHÈQUE D'EXERCICES de FORME (Kouider 26/10, « comme l'appli de la vidéo ») : ~800 exercices de free-exercise-db
// (domaine public : 2 photos par exercice, muscles principaux / secondaires, consignes en anglais). Noms et fiches
// traduits en français une seule fois par Claude Haiku, gardés dans app_kv. Les schémas des muscles sont dans l'app.
const DB_URL = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json';
export const IMG_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises';
const NAMES_K = 'sport:exlib:names:fr';
const DETAIL_K = (id: string) => `sport:exlib:fr:${id}`;
const MATCH_K = 'sport:exlib:match';
const HAIKU = 'claude-haiku-5-5';

interface RawEx { id: string; name: string; level: string; equipment: string | null; category: string; primaryMuscles: string[]; secondaryMuscles: string[]; instructions: string[]; images: string[] }
export interface LibItem { id: string; name: string; fr: string; p: string[]; s: string[]; eq: string; level: string; cat: string; img: string[] }
export interface LibDetail extends LibItem { steps: string[]; mistakes: string[]; breathing: string }

let cache: { at: number; list: RawEx[] } | null = null;
async function rawDb(): Promise<RawEx[]> {
  if (cache && Date.now() - cache.at < 24 * 3600_000) return cache.list;
  const r = await fetch(DB_URL, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`bibliothèque d'exercices indisponible (${r.status})`);
  const all = await r.json() as RawEx[];
  // Haltérophilie olympique / strongman : hors sujet pour une salle classique
  // 01/12 Kouider : « je suis toujours seul » → jamais d'exercice avec un partenaire (« Overhead_Triceps » = étirement au sol à deux)
  cache = { at: Date.now(), list: all.filter(e => e.images.length && !['strongman', 'olympic weightlifting'].includes(e.category) && !/partner|parner/i.test(`${e.name} ${(e.instructions ?? []).join(' ')}`)) };
  return cache.list;
}

const textOf = (res: { content: Array<{ type: string }> }) => res.content.filter(b => b.type === 'text').map(b => (b as unknown as { text: string }).text).join('');
const arrOf = (raw: string): unknown[] => { try { return JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1)) as unknown[]; } catch { return []; } };

// 12/12 : « Rowing iso Leverage », « Développé pectoraux Leverage »… = traductions ratées → les mots de la salle
const FR_FIX: Record<string, string> = { Leverage_Iso_Row: 'Rowing machine', Leverage_Chest_Press: 'Développé couché machine convergente', Leverage_Incline_Chest_Press: 'Développé incliné machine', Leverage_Decline_Chest_Press: 'Développé décliné machine',
  Leverage_High_Row: 'Tirage haut machine convergente', Leverage_Shoulder_Press: 'Développé épaules machine', Leverage_Shrug: "Haussement d'épaules machine", Leverage_Deadlift: 'Soulevé de terre machine', Band_Hip_Adductions: 'Adduction de hanche avec élastique',
  // 15/12 : les 784 exercices revus un par un avec leur photo → noms qui disaient AUTRE CHOSE que l'image (« incliné » sur un banc décliné, « bras tendus » bras fléchis…)
  Neck_Press: 'Développé couché barre au cou', 'Wide-Grip_Decline_Barbell_Bench_Press': 'Développé décliné barre prise large', 'Wide-Grip_Decline_Barbell_Pullover': 'Pullover barre décliné prise large', Cable_Incline_Pushdown: 'Pull-over poulie sur banc incliné', Alternate_Heel_Touchers: 'Touches de talons alternées', London_Bridges: 'Montée à la corde (London bridges)', 'Two-Arm_Dumbbell_Preacher_Curl': 'Curl pupitre deux haltères', 'Bent-Arm_Dumbbell_Pullover': 'Pullover haltère bras fléchis', 'Bent-Arm_Barbell_Pullover': 'Pullover barre bras fléchis', 'Bent_Over_Two-Dumbbell_Row_With_Palms_In': 'Rowing haltères penché prise neutre', Double_Leg_Butt_Kick: 'Talons-fesses deux jambes', Alternating_Deltoid_Raise: 'Élévations alternées (devant puis côté)', Seated_Triceps_Press: 'Extension triceps haltère assis', 'Decline_Close-Grip_Bench_To_Skull_Crusher': 'Développé serré puis barre au front décliné', Incline_Barbell_Triceps_Extension: 'Barre au front inclinée', 'EZ-Bar_Skullcrusher': 'Barre au front EZ', Band_Skull_Crusher: "Barre au front à l'élastique", Snatch_Pull: "Tirage d'arraché", Wind_Sprints: 'Montées de genoux suspendu alternées', Power_Clean: 'Épaulé (power clean)', Clean_and_Press: 'Épaulé-développé', 'Bottoms-Up_Clean_From_The_Hang_Position': 'Épaulé kettlebell tête en bas', Plie_Dumbbell_Squat: 'Squat sumo haltère', 'Butt-Ups': 'Montées de bassin en planche', 'Press_Sit-Up': 'Relevé de buste avec développé', Chain_Press: 'Développé aux chaînes', Fast_Skipping: 'Pas sautés rapides', Drop_Push: 'Pompes avec chute', Overhead_Slam: 'Slam medecine ball', Adductor: 'Auto-massage adducteurs', Worlds_Greatest_Stretch: 'Grand étirement complet', Seated_Cable_Rows: 'Tirage poulie basse assis', 'Leg-Over_Floor_Press': 'Développé au sol jambe croisée', Cable_Hip_Adduction: 'Adduction de hanche au câble', Ball_Leg_Curl: 'Leg curl sur swiss ball', Smith_Machine_Reverse_Calf_Raises: 'Relevés de pointes Smith (tibial)', 'Dumbbell_Seated_One-Leg_Calf_Raise': 'Mollet assis une jambe haltère', Calf_Raise_On_A_Dumbbell: 'Mollets debout sur haltère', Windmills: 'Moulin (étirement au sol)', 'Peroneals-SMR': 'Auto-massage péroniers', 'Piriformis-SMR': 'Auto-massage piriforme', 'Iliotibial_Tract-SMR': 'Auto-massage bandelette ilio-tibiale', 'Anterior_Tibialis-SMR': 'Auto-massage tibial antérieur', 'Brachialis-SMR': 'Auto-massage brachial', 'Latissimus_Dorsi-SMR': 'Auto-massage grand dorsal', 'Lower_Back-SMR': 'Auto-massage bas du dos', 'Rhomboids-SMR': 'Auto-massage rhomboïdes', 'Neck-SMR': 'Auto-massage nuque', 'Quadriceps-SMR': 'Auto-massage quadriceps', Cable_Iron_Cross: 'Croix de fer à la poulie' };
async function frNames(list: RawEx[]): Promise<Record<string, string>> {
  let map: Record<string, string> = {};
  try { map = JSON.parse((await kvGet(NAMES_K)) ?? '{}') as Record<string, string>; } catch { /* vide */ }
  const todo = list.filter(e => !map[e.id]);
  if (!todo.length) return map;
  // Par paquets de 60 en parallèle (une seule fois) : tableau ordonné, Haiku abîme les clés d'un objet
  const chunks = Array.from({ length: Math.ceil(todo.length / 60) }, (_, i) => todo.slice(i * 60, i * 60 + 60));
  await Promise.all(chunks.map(async c => {
    const res = await createAnthropic().messages.create({ model: HAIKU, max_tokens: 6000,
      system: 'Tu traduis des noms d\'exercices de musculation en français, comme on les dit en salle en France/Belgique (ex. « Dumbbell Bench Press » → « Développé couché haltères », « Lat Pulldown » → « Tirage vertical », « Romanian Deadlift » → « Soulevé de terre roumain »). Court, sans article. Réponds UNIQUEMENT par un tableau JSON de chaînes, même ordre, même longueur.',
      messages: [{ role: 'user', content: JSON.stringify(c.map(e => e.name)) }] }).catch(() => null);
    const out = res ? arrOf(textOf(res)) : [];
    if (out.length === c.length) c.forEach((e, i) => { if (typeof out[i] === 'string' && out[i]) map[e.id] = String(out[i]).slice(0, 80); });
  }));
  await kvSet(NAMES_K, JSON.stringify(map)).catch(() => {});
  return map;
}

const item = (e: RawEx, fr: Record<string, string>): LibItem => ({ id: e.id, name: e.name, fr: FR_FIX[e.id] ?? fr[e.id] ?? e.name, p: e.primaryMuscles, s: e.secondaryMuscles,
  eq: e.equipment ?? 'none', level: e.level, cat: e.category, img: e.images.slice(0, 2).map(i => `${IMG_BASE}/${i}`) });

/** Nom français d'un exercice à partir de son identifiant ou de son nom anglais (« Leverage Iso Row » → « Rowing machine »). Inconnu = rendu tel quel. */
export async function frenchExerciseName(): Promise<(idOrName: string) => string> {
  let map: Record<string, string> = {};
  try { map = JSON.parse((await kvGet(NAMES_K)) ?? '{}') as Record<string, string>; } catch { /* noms bruts */ }
  const flat = (t: string) => t.replace(/~.*$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const byFlat = new Map(Object.entries({ ...map, ...FR_FIX }).map(([k, v]) => [flat(k), v]));
  return (x: string) => byFlat.get(flat(x)) ?? x;
}

export async function exerciseLibrary(): Promise<LibItem[]> {
  const list = await rawDb();
  const fr = await frNames(list);
  return list.map(e => item(e, fr));
}

/** Fiche complète : étapes, erreurs fréquentes, respiration (en français, faite une fois puis gardée). */
export async function exerciseDetail(id: string): Promise<LibDetail | null> {
  const list = await rawDb();
  const e = list.find(x => x.id === id);
  if (!e) return null;
  const base = item(e, await frNames([e]));
  try { const c = JSON.parse((await kvGet(DETAIL_K(id))) ?? 'null') as Pick<LibDetail, 'steps' | 'mistakes' | 'breathing'> | null; if (c?.steps?.length) return { ...base, ...c }; } catch { /* refaite */ }
  const res = await createAnthropic().messages.create({ model: HAIKU, max_tokens: 1500,
    system: 'Tu es coach de musculation. À partir des consignes (en anglais) d\'un exercice, écris la fiche EN FRANÇAIS, tutoiement, phrases courtes. Réponds UNIQUEMENT en JSON : {"steps":["3 à 6 étapes : position de départ, mouvement, retour"],"mistakes":["2 ou 3 erreurs fréquentes à éviter (dos, élan, amplitude…)"],"breathing":"une phrase sur la respiration"}',
    messages: [{ role: 'user', content: `${e.name} (${e.equipment ?? 'sans matériel'})\n${e.instructions.join('\n')}` }] });
  const raw = textOf(res);
  let j: { steps?: unknown[]; mistakes?: unknown[]; breathing?: unknown } = {};
  try { j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as typeof j; } catch { /* consignes brutes ci-dessous */ }
  const d = { steps: (j.steps ?? e.instructions).map(String).slice(0, 8), mistakes: (j.mistakes ?? []).map(String).slice(0, 4), breathing: String(j.breathing ?? '').slice(0, 200) };
  if (j.steps?.length) await kvSet(DETAIL_K(id), JSON.stringify(d)).catch(() => {});
  return { ...base, ...d };
}

/** 09/11 — exercices courants reconnus PAR LE CODE (du plus précis au plus général) : la bonne photo sort tout de suite, sans IA
 *  (qui peut être en panne de quota, ou se tromper de matériel : « développé couché barre » montrait des haltères). */
const KNOWN: Array<[RegExp, string]> = [
  // ── 12/12 Kouider : « leur image parfois correspond pas à l'exercice » — cas PRÉCIS d'abord (position, prise, matériel) ; '' = aucune bonne photo
  // 15/12 : « Étirements ischios, psoas, pectoraux » montrait la machine leg curl (le mot « ischios ») → pas de fausse photo
  [/etirement|stretch|assouplissement/, ''], [/superset/, ''],
  [/bird dog/, ''], [/mcgill/, 'Crunches'], [/chat vache/, 'Cat_Stretch'],
  // avant-bras (« Curl poignets assis » montrait un curl biceps)
  [/poignets?\b.*(poulie|cable)/, 'Cable_Wrist_Curl'], [/poignets?\b.*invers|poignets?\b.*pronation/, 'Seated_Dumbbell_Palms-Down_Wrist_Curl'], [/poignets?\b.*(sur|appui).*banc/, 'Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench'],
  [/(curl|flexion).*poignets?\b.*barre/, 'Seated_Palm-Up_Barbell_Wrist_Curl'], [/(curl|flexions?).*poignets?\b/, 'Seated_Dumbbell_Palms-Up_Wrist_Curl'],
  // curls
  [/curl.*(invers|pronation).*pupitre/, 'Reverse_Barbell_Preacher_Curls'], [/curl.*(invers|pronation).*(poulie|cable)/, 'Reverse_Cable_Curl'], [/curl.*(invers|pronation).*halter/, 'Standing_Dumbbell_Reverse_Curl'], [/curl.*(invers|pronation)|reverse curl/, 'Reverse_Barbell_Curl'],
  [/^(?=.*curl)(?=.*(marteau|hammer))(?=.*incline)/, 'Incline_Hammer_Curls'], [/^(?=.*curl)(?=.*incline)(?=.*altern)/, 'Alternate_Incline_Dumbbell_Curl'], [/curl.*incline/, 'Incline_Dumbbell_Curl'],
  [/^(?=.*curl)(?!.*(leg|jambe|ischio))(?=.*(poulie|cable|corde))(?=.*(corde|marteau|hammer))/, 'Cable_Hammer_Curls_-_Rope_Attachment'], [/^(?=.*curl)(?=.*(poulie|cable))(?=.*(pupitre|larry))/, 'Cable_Preacher_Curl'],
  [/^(?=.*curl)(?!.*(leg|jambe|ischio))(?=.*(poulie|cable))(?=.*(un bras|1 bras|unilateral))/, 'Standing_One-Arm_Cable_Curl'], [/^(?=.*curl)(?!.*(leg|jambe|ischio))(?=.*(poulie|cable))/, 'Standing_Biceps_Cable_Curl'],
  [/^(?=.*curl)(?=.*(marteau|hammer))(?=.*altern)/, 'Alternate_Hammer_Curl'], [/^(?=.*curl)(?=.*(un bras|1 bras|unilateral|altern))(?!.*(leg|jambe|ischio|marteau|hammer|pupitre|larry|concentr))/, 'Dumbbell_Alternate_Bicep_Curl'],
  [/curl.*barre ez|curl.*\bez\b/, 'EZ-Bar_Curl'],
  // dos (« Rowing machine » montrait le rameur de cardio)
  [/(rowing|tirage horizontal).*(machine|convergent)/, 'Leverage_Iso_Row'], [/tirage.*(vertical|haut).*convergent/, 'Leverage_High_Row'], [/tirage.*(vertical|haut|poitrine).*(unilateral|un bras|1 bras)/, 'One_Arm_Lat_Pulldown'],
  [/tirage.*(triangle|prise neutre)/, 'V-Bar_Pulldown'], [/tirage.*(haut|vertical|poitrine).*supination/, 'Underhand_Cable_Pulldowns'], [/tractions?.*assist/, 'Band_Assisted_Pull-Up'],
  [/(rowing|tirage).*menton/, 'Upright_Barbell_Row'], [/(shrug|haussement).*halter/, 'Dumbbell_Shrug'],
  // pecs
  [/ecarte.*(poulie.*basse|vers le haut|bas en haut)/, 'Low_Cable_Crossover'], [/ecarte.*(couche|banc).*(poulie|cable)/, 'Flat_Bench_Cable_Flyes'], [/ecarte.*incline.*(poulie|cable)/, 'Incline_Cable_Flye'], [/ecarte.*incline/, 'Incline_Dumbbell_Flyes'], [/ecarte.*decline/, 'Decline_Dumbbell_Flyes'],
  [/developpe.*incline.*smith/, 'Smith_Machine_Incline_Bench_Press'], [/developpe.*decline.*halter/, 'Decline_Dumbbell_Bench_Press'], [/developpe.*decline.*smith/, 'Smith_Machine_Decline_Press'], [/developpe.*decline.*(machine|convergent)/, 'Leverage_Decline_Chest_Press'],
  [/developpe.*couche.*serre/, 'Close-Grip_Barbell_Bench_Press'], [/chest press|supine press/, 'Leverage_Chest_Press'],
  [/pompes?\b.*(serre|triceps|diamant)/, 'Push-Ups_-_Close_Triceps_Position'], [/pompes?\b.*pieds sur/, 'Push-Ups_With_Feet_Elevated'], [/pompes?\b.*mains sur/, 'Incline_Push-Up'], [/pompes?\b.*large/, 'Push-Up_Wide'],
  [/dips.*machine/, 'Dip_Machine'], [/dips.*triceps/, 'Dips_-_Triceps_Version'],
  // épaules
  [/(oiseau|posterieure?s?|arriere d epaule|pec deck inverse).*machine|pec deck inverse/, 'Reverse_Machine_Flyes'], [/(oiseau|posterieure?s?).*(poulie|cable)/, 'Cable_Rear_Delt_Fly'], [/oiseau.*(assis|penche)/, 'Seated_Bent-Over_Rear_Delt_Raise'],
  [/elevations?.*laterale.*(poulie|cable)/, 'Cable_Seated_Lateral_Raise'], [/elevations?.*laterale.*assis/, 'Seated_Side_Lateral_Raise'], [/developpe.*(epaule|militaire|halter).*halter.*assis|developpe.*assis.*halter|developpe.*halter.*assis/, 'Seated_Dumbbell_Press'],
  // triceps
  [/kick ?back/, 'Tricep_Dumbbell_Kickback'], [/extension.*(nuque|tete).*(un bras|1 bras|unilateral)/, 'Dumbbell_One-Arm_Triceps_Extension'], [/(extension|triceps).*machine/, 'Machine_Triceps_Extension'],
  // jambes
  [/hack.*barre/, 'Barbell_Hack_Squat'], [/hack/, 'Hack_Squat'], [/squat.*smith/, 'Smith_Machine_Squat'], [/squat.*(avant|front)|front squat/, 'Front_Barbell_Squat'], [/mollets?.*presse/, 'Calf_Press_On_The_Leg_Press_Machine'], [/mollets?.*assis/, 'Seated_Calf_Raise'],
  [/presse.*serre/, 'Narrow_Stance_Leg_Press'], [/abducteur/, 'Thigh_Abductor'], [/adducteur/, 'Thigh_Adductor'], [/(pont|bridge).*fessier|glute bridge/, 'Butt_Lift_Bridge'],
  // abdos
  [/(bucheron|wood ?chop|rotation).*(poulie|cable)|(poulie|cable).*(bucheron|wood ?chop|rotation)/, 'Standing_Cable_Wood_Chop'], [/bucheron/, ''], [/crunch.*assis.*(poulie|cable)/, 'Cable_Seated_Crunch'], [/crunch.*leste/, 'Weighted_Crunches'], [/crunch.*decline.*invers/, 'Decline_Reverse_Crunch'], [/crunch.*oblique/, 'Oblique_Crunches'],
  // ── règles d'origine
  [/developpe.*(epaule|militaire).*machine|machine.*epaule/, 'Leverage_Shoulder_Press'], [/machine.*(abdo|crunch)|crunch.*machine/, 'Ab_Crunch_Machine'],
  [/developpe.*incline.*(barre|smith)/, 'Barbell_Incline_Bench_Press_-_Medium_Grip'], [/developpe.*incline.*halter/, 'Incline_Dumbbell_Press'], [/developpe.*incline/, 'Leverage_Incline_Chest_Press'],
  [/developpe.*decline/, 'Decline_Barbell_Bench_Press'], [/developpe.*couche.*halter/, 'Dumbbell_Bench_Press'], [/developpe.*couche.*smith/, 'Smith_Machine_Bench_Press'],
  [/developpe.*(couche.*)?(machine|convergent)/, 'Leverage_Chest_Press'], [/developpe.*couche|bench press/, 'Barbell_Bench_Press_-_Medium_Grip'],
  [/developpe.*(militaire|epaule).*halter|developpe.*halter.*epaule/, 'Dumbbell_Shoulder_Press'], [/developpe.*militaire/, 'Standing_Military_Press'], [/arnold/, 'Arnold_Dumbbell_Press'],
  [/ecarte.*(poulie|cable|vis a vis)|cable cross/, 'Cable_Crossover'], [/ecarte.*halter/, 'Dumbbell_Flyes'], [/ecarte|butterfly|pec deck|papillon/, 'Butterfly'],
  [/pompes?\b/, 'Pushups'], [/dips.*banc/, 'Bench_Dips'], [/\bdips\b/, 'Dips_-_Chest_Version'],
  // 23/11 Kouider : « Pull-over poulie haute » montrait la photo du face pull (vidéo YouTube = le vrai pull-over debout)
  [/pull ?over.*corde|corde.*pull ?over/, 'Rope_Straight-Arm_Pulldown'], [/pull ?over.*(poulie|cable)|(poulie|cable).*pull ?over|tirage.*bras tendus|straight arm pulldown/, 'Straight-Arm_Pulldown'],
  [/pull ?over.*halter|halter.*pull ?over/, 'Straight-Arm_Dumbbell_Pullover'], [/pull ?over/, 'Bent-Arm_Barbell_Pullover'],
  [/rowing.*(poitrine|banc incline)|tirage haut incline|chest supported/, 'Dumbbell_Incline_Row'],
  [/tirage.*(serre|supination)/, 'Close-Grip_Front_Lat_Pulldown'], [/tirage.*(haut|vertical|poitrine|nuque)|lat pulldown/, 'Wide-Grip_Lat_Pulldown'], [/tirage.*(bas|horizontal|assis)|rowing.*(assis|poulie)/, 'Seated_Cable_Rows'],
  [/rowing.*barre.*t|t bar/, 'T-Bar_Row_with_Handle'], [/rowing.*barre/, 'Bent_Over_Barbell_Row'], [/rowing.*(halter|un bras|1 bras)/, 'One-Arm_Dumbbell_Row'],
  [/tractions?.*supination|chin up/, 'Chin-Up'], [/tractions?\b/, 'Pullups'], [/face pull/, 'Face_Pull'], [/shrug|haussement/, 'Barbell_Shrug'], [/lombaire|hyperextension|banc a lombaires/, 'Hyperextensions_Back_Extensions'],
  // 01/12 : « Extension derrière la tête » tombait (IA) sur un étirement au sol avec partenaire
  [/extension.*(derriere la tete|nuque|au dessus).*(corde|poulie)|(corde|poulie).*derriere la tete/, 'Triceps_Overhead_Extension_with_Rope'], [/extension.*(derriere la tete|nuque|au dessus de la tete)|overhead.*triceps/, 'Standing_Dumbbell_Triceps_Extension'],
  [/elevations?.*laterale/, 'Side_Lateral_Raise'], [/elevations?.*frontale/, 'Front_Dumbbell_Raise'], [/oiseau|elevations?.*posterieure.*halter/, 'Reverse_Flyes'],
  [/curl.*(pupitre|larry scott).*halter|halter.*(pupitre|larry scott)/, 'One_Arm_Dumbbell_Preacher_Curl'], [/curl.*(pupitre|larry scott)/, 'Preacher_Curl'], [/curl.*(marteau|hammer)/, 'Hammer_Curls'], [/curl.*concentr/, 'Concentration_Curls'], [/curl.*barre/, 'Barbell_Curl'], [/curl.*halter/, 'Dumbbell_Bicep_Curl'],
  [/(triceps|poulie haute).*corde|corde.*triceps/, 'Triceps_Pushdown_-_Rope_Attachment'], [/barre au front|skull/, 'EZ-Bar_Skullcrusher'], [/(extension|tirage).*triceps.*(poulie|barre)|pushdown/, 'Triceps_Pushdown'],
  [/squat.*goblet|goblet/, 'Goblet_Squat'], [/squat.*bulgare|fente.*bulgare/, 'Split_Squat_with_Dumbbells'], [/\bsquat/, 'Barbell_Squat'], [/presse.*(cuisse|jambe)|leg press/, 'Leg_Press'],
  [/leg extension|extension.*(jambe|cuisse)/, 'Leg_Extensions'], [/leg curl.*allonge|ischio.*allonge/, 'Lying_Leg_Curls'], [/leg curl|ischio/, 'Seated_Leg_Curl'],
  [/souleve de terre.*(roumain|jambes tendues)/, 'Romanian_Deadlift'], [/souleve de terre|deadlift/, 'Barbell_Deadlift'], [/fentes?\b/, 'Dumbbell_Lunges'], [/hip thrust/, 'Barbell_Hip_Thrust'], [/mollet/, 'Standing_Calf_Raises'],
  [/planche laterale|gainage lateral/, 'Side_Bridge'], [/planche|gainage/, 'Plank'], [/dead bug/, 'Dead_Bug'], [/pallof/, 'Pallof_Press'], [/releve.*jambes.*(suspendu|barre)/, 'Hanging_Leg_Raise'],
  [/releve.*jambes/, 'Flat_Bench_Lying_Leg_Raise'], [/crunch.*decline/, 'Decline_Crunch'], [/releve.*genoux.*(suspendu|chaise|barres?)/, 'Knee_Hip_Raise_On_Parallel_Bars'], [/crunch.*(poulie|cable)/, 'Cable_Crunch'], [/crunch.*invers/, 'Reverse_Crunch'], [/crunch.*machine/, 'Ab_Crunch_Machine'], [/crunch/, 'Crunches'],
  [/russian twist|rotation russe/, 'Russian_Twist'], [/roue abdo|ab wheel/, 'Ab_Roller'], [/mountain climber/, 'Mountain_Climbers'],
  // cardio
  [/rameur/, 'Rowing_Stationary'], [/ellipti/, 'Elliptical_Trainer'], [/stepper|escaliers? (mecanique|machine)|stairmaster/, 'Stairmaster'], [/\bvelo\b/, 'Bicycling_Stationary'], [/(tapis|treadmill)/, 'Walking_Treadmill'], [/marche inclinee/, 'Walking_Treadmill'], [/marche/, 'Trail_Running_Walking'],
];

// 12/12 — ordre de confiance pour la photo : 1. celle que Kouider a CHOISIE (« Changer la photo ») 2. nom EXACT de la bibliothèque
// (« Remplacer par X » n'envoie que le nom : 339 exercices sur 824 changeaient de photo après) 3. règles KNOWN 4. IA (matchExerciseId).
const PHOTO_K = 'sport:exlib:photo';
const keyOf = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\([^)]*\bkg\b[^)]*\)/g, ' ').replace(/\s[—–-]\s*bras droit.*$/, '').replace(/^(echauffement|cardio fin)\s*[—–-]\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 80);
let choices: Record<string, string> = {};
let exact = new Map<string, string>(), libIds = new Set<string>(), indexAt = 0;
const photosOf = (id: string): string[] => [0, 1].map(i => `${IMG_BASE}/${id}/${i}.jpg`);
/** Charge en mémoire les photos choisies + les noms exacts (une fois par heure) : les fonctions synchrones ci-dessous s'en servent. */
export async function loadPhotoIndex(): Promise<void> {
  if (Date.now() - indexAt < 3600_000) return;
  indexAt = Date.now();
  try {
    const [c, n] = await Promise.all([kvGet(PHOTO_K), kvGet(NAMES_K)]);
    if (c) choices = JSON.parse(c) as Record<string, string>;
    const names = JSON.parse(n ?? '{}') as Record<string, string>;
    const m = new Map<string, string>(), dup = new Set<string>();
    for (const [id, fr] of Object.entries(names)) for (const k of new Set([keyOf(fr), keyOf(id), keyOf(FR_FIX[id] ?? fr)])) { if (m.has(k) && m.get(k) !== id) dup.add(k); m.set(k, id); }
    for (const k of dup) m.delete(k);   // deux exercices du même nom → on laisse les règles décider
    if (m.size) { exact = m; libIds = new Set(Object.keys(names)); }
  } catch { indexAt = 0; }
}
/** Photo choisie à la main pour cet exercice (null = enlever le choix). */
export async function setPhotoChoice(name: string, id: string | null): Promise<string[]> {
  const k = keyOf(name);
  if (!k) throw new Error('exercice sans nom');
  if (id && !(await rawDb()).some(e => e.id === id)) throw new Error('photo inconnue');
  const raw = await kvGet(PHOTO_K);
  const cur = JSON.parse(raw ?? '{}') as Record<string, string>;
  if (id) cur[k] = id; else delete cur[k];
  await kvSet(PHOTO_K, JSON.stringify(cur));
  choices = cur;
  return id ? photosOf(id) : demoForName(name);
}
export const chosenPhoto = (name: string): string[] | null => { const id = choices[keyOf(name)]; return id ? photosOf(id) : null; };
/** Identifiant de séance (« Barbell_Curl~m1x ») qui est déjà celui de la bibliothèque → sa photo, sans deviner. */
export const libraryPhoto = (id: string): string[] | null => { const b = id.replace(/~.*$/, ''); return libIds.has(b) ? photosOf(b) : null; };

/** Identifiant reconnu sans IA : '' = exercice connu SANS bonne photo (on n'en montre pas une fausse), null = inconnu. */
function codeMatch(name: string): string | null {
  const k = keyOf(name);
  if (!choices[k] && k === 'velo') return 'Bicycling_Stationary';   // salle : vélo fixe, pas le vélo de route de la bibliothèque
  return choices[k] ?? exact.get(k) ?? KNOWN.find(([re]) => re.test(k))?.[1] ?? null;
}
/** 20/11 : identifiant reconnu par le code seul (sans IA), ou null — sert à corriger la photo des exercices du programme. */
export const knownExerciseId = (name: string): string | null => codeMatch(name) || null;

/** Nom libre d'exercice (« Élévations frontales alternées ») → identifiant de la bibliothèque le plus proche (cache app_kv). */
export async function matchExerciseId(name: string): Promise<string | null> {
  const key = keyOf(name);
  if (!key) return null;
  await loadPhotoIndex();
  const known = codeMatch(name);
  if (known !== null) return known || null;
  let map: Record<string, string> = {};
  try { map = JSON.parse((await kvGet(MATCH_K)) ?? '{}') as Record<string, string>; } catch { /* vide */ }
  const lib = await rawDb().catch(() => null);
  if (map[key] && lib && !lib.some(e => e.id === map[key])) delete map[key];   // id retiré (ex. exercice à 2)
  if (!(key in map)) {
    const list = lib ?? await rawDb();
    const res = await createAnthropic().messages.create({ model: HAIKU, max_tokens: 60,
      system: 'On te donne un exercice de musculation (souvent en français) et une liste d\'identifiants d\'exercices. Réponds UNIQUEMENT par l\'identifiant EXACT le plus proche (même mouvement, même matériel si possible ; sinon le même mouvement avec un autre matériel), ou "none" si rien ne correspond.',
      messages: [{ role: 'user', content: `Exercice : ${name}\nListe : ${list.map(e => e.id).join(' ')}` }] }).catch(() => null);
    const got = res ? textOf(res).trim().split(/\s+/)[0]!.replace(/["'`.]/g, '') : '';
    if (!res) return null;   // panne : on réessaiera, sans mémoriser « rien »
    map[key] = list.some(e => e.id === got) ? got : '';
    try { const cur = JSON.parse((await kvGet(MATCH_K)) ?? '{}') as Record<string, string>; map = { ...cur, [key]: map[key]! }; } catch { /* */ }
    await kvSet(MATCH_K, JSON.stringify(map)).catch(() => {});
  }
  return map[key] || null;
}

/** Photos (2 images = mouvement) de la bibliothèque pour un exercice nommé librement — [] si introuvable. */
export async function demoForName(name: string): Promise<string[]> {
  const id = await matchExerciseId(name);
  if (!id) return [];
  const e = (await rawDb()).find(x => x.id === id);
  return e ? e.images.slice(0, 2).map(i => `${IMG_BASE}/${i}`) : [];
}

/** Exercice d'une séance (nom libre, ex. « Développé incliné haltères ») → fiche de la bibliothèque la plus proche. */
export async function matchExercise(name: string): Promise<LibDetail | null> {
  const id = await matchExerciseId(name);
  return id ? exerciseDetail(id) : null;
}

/** Remplit les images manquantes (exercices sur mesure sans photo) — en parallèle, plafonné à ~9 s pour ne pas bloquer l'écran.
 *  Ce qui n'est pas trouvé à temps sera prêt (cache) à la prochaine ouverture. */
export async function fillDemos(exs: Array<{ name: string; demo: string[] }>): Promise<void> {
  const todo = exs.filter(e => !e.demo?.length && e.name);
  if (!todo.length) return;
  const byName = new Map<string, Array<{ name: string; demo: string[] }>>();
  for (const e of todo) byName.set(e.name, [...(byName.get(e.name) ?? []), e]);
  await Promise.race([
    Promise.all([...byName].map(async ([name, list]) => { const d = await demoForName(name).catch(() => []); if (d.length) for (const e of list) e.demo = d; })),
    new Promise(r => setTimeout(r, 9000)),
  ]);
}
