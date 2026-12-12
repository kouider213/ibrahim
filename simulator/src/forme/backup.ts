// 12/12 — « Machine prise ? » : pour chaque exercice qu'il fait, 3 remplaçants choisis à la main (même muscle, AUTRE matériel que la
// machine occupée). Ses règles : jamais au sol, jamais à deux. Identifiants = bibliothèque free-exercise-db (donc photo exacte).
const B: Record<string, string[]> = {
  // pecs
  'Barbell_Bench_Press_-_Medium_Grip': ['Dumbbell_Bench_Press', 'Leverage_Chest_Press', 'Smith_Machine_Bench_Press'], Dumbbell_Bench_Press: ['Leverage_Chest_Press', 'Barbell_Bench_Press_-_Medium_Grip', 'Smith_Machine_Bench_Press'],
  Leverage_Chest_Press: ['Dumbbell_Bench_Press', 'Machine_Bench_Press', 'Barbell_Bench_Press_-_Medium_Grip'], Leverage_Incline_Chest_Press: ['Incline_Dumbbell_Press', 'Smith_Machine_Incline_Bench_Press', 'Incline_Cable_Flye'],
  Incline_Dumbbell_Press: ['Leverage_Incline_Chest_Press', 'Smith_Machine_Incline_Bench_Press', 'Incline_Dumbbell_Flyes'], Decline_Barbell_Bench_Press: ['Decline_Dumbbell_Bench_Press', 'Dips_-_Chest_Version', 'Cable_Crossover'],
  Butterfly: ['Cable_Crossover', 'Dumbbell_Flyes', 'Flat_Bench_Cable_Flyes'], Cable_Crossover: ['Butterfly', 'Decline_Dumbbell_Flyes', 'Dumbbell_Flyes'], Low_Cable_Crossover: ['Incline_Dumbbell_Flyes', 'Butterfly', 'Incline_Cable_Flye'],
  'Dips_-_Chest_Version': ['Dip_Machine', 'Decline_Dumbbell_Bench_Press', 'Cable_Crossover'],
  // dos
  'Wide-Grip_Lat_Pulldown': ['Pullups', 'Leverage_High_Row', 'One_Arm_Lat_Pulldown'], 'Close-Grip_Front_Lat_Pulldown': ['V-Bar_Pulldown', 'Chin-Up', 'One_Arm_Lat_Pulldown'], Pullups: ['Wide-Grip_Lat_Pulldown', 'Band_Assisted_Pull-Up', 'Leverage_High_Row'],
  'Band_Assisted_Pull-Up': ['Wide-Grip_Lat_Pulldown', 'Pullups', 'Leverage_High_Row'], Seated_Cable_Rows: ['Leverage_Iso_Row', 'One-Arm_Dumbbell_Row', 'Dumbbell_Incline_Row'], Leverage_Iso_Row: ['Seated_Cable_Rows', 'Dumbbell_Incline_Row', 'One-Arm_Dumbbell_Row'],
  'One-Arm_Dumbbell_Row': ['Seated_Cable_Rows', 'Leverage_Iso_Row', 'Dumbbell_Incline_Row'], Dumbbell_Incline_Row: ['Leverage_Iso_Row', 'Seated_Cable_Rows', 'One-Arm_Dumbbell_Row'], 'Straight-Arm_Pulldown': ['Rope_Straight-Arm_Pulldown', 'Straight-Arm_Dumbbell_Pullover', 'One_Arm_Lat_Pulldown'],
  One_Arm_Lat_Pulldown: ['Wide-Grip_Lat_Pulldown', 'One-Arm_Dumbbell_Row', 'Leverage_High_Row'],
  // épaules
  Leverage_Shoulder_Press: ['Seated_Dumbbell_Press', 'Machine_Shoulder_Military_Press', 'Smith_Machine_Overhead_Shoulder_Press'], Dumbbell_Shoulder_Press: ['Leverage_Shoulder_Press', 'Arnold_Dumbbell_Press', 'Smith_Machine_Overhead_Shoulder_Press'], Seated_Dumbbell_Press: ['Leverage_Shoulder_Press', 'Arnold_Dumbbell_Press', 'Smith_Machine_Overhead_Shoulder_Press'],
  Side_Lateral_Raise: ['Cable_Seated_Lateral_Raise', 'Seated_Side_Lateral_Raise'], Reverse_Machine_Flyes: ['Reverse_Flyes', 'Cable_Rear_Delt_Fly', 'Face_Pull'], Face_Pull: ['Reverse_Machine_Flyes', 'Cable_Rear_Delt_Fly', 'Reverse_Flyes'],
  // bras
  Barbell_Curl: ['EZ-Bar_Curl', 'Dumbbell_Bicep_Curl', 'Standing_Biceps_Cable_Curl'], Dumbbell_Bicep_Curl: ['Standing_Biceps_Cable_Curl', 'Barbell_Curl', 'EZ-Bar_Curl'], Dumbbell_Alternate_Bicep_Curl: ['Standing_One-Arm_Cable_Curl', 'Concentration_Curls', 'One_Arm_Dumbbell_Preacher_Curl'],
  Preacher_Curl: ['Machine_Preacher_Curls', 'One_Arm_Dumbbell_Preacher_Curl', 'Cable_Preacher_Curl'], One_Arm_Dumbbell_Preacher_Curl: ['Machine_Preacher_Curls', 'Preacher_Curl', 'Concentration_Curls'], Incline_Dumbbell_Curl: ['Standing_Biceps_Cable_Curl', 'Concentration_Curls', 'Preacher_Curl'],
  Hammer_Curls: ['Cable_Hammer_Curls_-_Rope_Attachment', 'Incline_Hammer_Curls', 'Alternate_Hammer_Curl'], Reverse_Barbell_Curl: ['Standing_Dumbbell_Reverse_Curl', 'Reverse_Cable_Curl', 'Hammer_Curls'], 'Seated_Dumbbell_Palms-Up_Wrist_Curl': ['Cable_Wrist_Curl', 'Seated_Palm-Up_Barbell_Wrist_Curl', 'Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench'],
  Triceps_Pushdown: ['Triceps_Pushdown_-_Rope_Attachment', 'Machine_Triceps_Extension', 'Standing_Dumbbell_Triceps_Extension'], 'Triceps_Pushdown_-_Rope_Attachment': ['Triceps_Pushdown', 'Machine_Triceps_Extension', 'Standing_Dumbbell_Triceps_Extension'], Standing_Dumbbell_Triceps_Extension: ['Triceps_Overhead_Extension_with_Rope', 'Machine_Triceps_Extension', 'Triceps_Pushdown'],
  // abdos (debout, machine, suspendu ou banc)
  Ab_Crunch_Machine: ['Cable_Seated_Crunch', 'Decline_Crunch', 'Knee_Hip_Raise_On_Parallel_Bars'], Decline_Crunch: ['Ab_Crunch_Machine', 'Cable_Seated_Crunch', 'Knee_Hip_Raise_On_Parallel_Bars'], Pallof_Press: ['Standing_Cable_Wood_Chop', 'Ab_Crunch_Machine', 'Knee_Hip_Raise_On_Parallel_Bars'],
  Knee_Hip_Raise_On_Parallel_Bars: ['Hanging_Leg_Raise', 'Ab_Crunch_Machine', 'Decline_Crunch'], Hanging_Leg_Raise: ['Knee_Hip_Raise_On_Parallel_Bars', 'Ab_Crunch_Machine', 'Decline_Crunch'], Standing_Cable_Wood_Chop: ['Pallof_Press', 'Ab_Crunch_Machine', 'Decline_Crunch'],
  // jambes (seulement s'il en demande)
  Leg_Press: ['Hack_Squat', 'Smith_Machine_Squat', 'Goblet_Squat'], Leg_Extensions: ['Leg_Press', 'Goblet_Squat', 'Dumbbell_Lunges'], Seated_Leg_Curl: ['Lying_Leg_Curls', 'Romanian_Deadlift'],
};
export const backupsOf = (id: string | null): string[] => (id ? B[id] ?? [] : []);
export const ALL_BACKUPS = B;
