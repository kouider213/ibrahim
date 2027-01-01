// 01/01/2027 — calculs des outils FORME (sans réseau, testés dans calc.test.ts)
/** Max estimé sur 1 répétition (Epley). Fiable jusqu'à 12 répétitions environ. */
export const oneRm = (kg: number, reps: number): number => reps <= 1 ? kg : kg * (1 + Math.min(reps, 20) / 30);
export const kgFor = (rm: number, reps: number): number => reps <= 1 ? rm : rm / (1 + reps / 30);
/** Arrondi à une charge qui existe : haltères de 2 en 2 (Basic-Fit), le reste de 2,5 en 2,5. */
export const roundKg = (kg: number, step: number): number => Math.max(step, Math.round(kg / step) * step);
export const stepOf = (name: string): number => /halt[eè]re|marteau|hammer|lat[eé]rale/i.test(name) ? 2 : 2.5;
/** Montée en charge avant les vraies séries : jamais égale ou au-dessus de la charge de travail. */
export function ramp(kg: number, step: number): Array<{ kg: number; reps: number }> {
  const out: Array<{ kg: number; reps: number }> = [];
  for (const [p, reps] of [[0.5, 10], [0.7, 6], [0.85, 3]] as const) { const k = roundKg(kg * p, step); if (k < kg && !out.some(x => x.kg === k)) out.push({ kg: k, reps }); }
  return out;
}
/** Repères pour un homme : débutant, à l'aise, solide, avancé. `bw` = part du poids du corps, sinon répétitions. */
export const LEVELS: Array<{ id: string; label: string; re: RegExp; bw: boolean; at: [number, number, number, number] }> = [
  { id: 'couche', label: 'Développé couché barre', re: /^d[eé]velopp[eé] couch[eé] \(?barre\)?$/i, bw: true, at: [0.5, 0.75, 1.25, 1.75] },
  { id: 'couche-h', label: 'Développé couché haltères', re: /^d[eé]velopp[eé] couch[eé] halt[eè]res?$/i, bw: true, at: [0.2, 0.35, 0.5, 0.75] },
  { id: 'incline-h', label: 'Développé incliné haltères', re: /^d[eé]velopp[eé] inclin[eé] halt[eè]res?$/i, bw: true, at: [0.2, 0.3, 0.5, 0.7] },
  { id: 'row-h', label: 'Rowing haltère un bras', re: /^rowing halt[eè]re un bras$/i, bw: true, at: [0.2, 0.35, 0.55, 0.8] },
  { id: 'curl', label: 'Curl barre', re: /^curl barre$/i, bw: true, at: [0.2, 0.4, 0.6, 0.85] },
  { id: 'marteau', label: 'Curl marteau', re: /^curl (marteau|hammer)/i, bw: true, at: [0.1, 0.2, 0.3, 0.5] },
  { id: 'laterale', label: 'Élévations latérales', re: /^[eé]l[eé]vations? lat[eé]rales?$/i, bw: true, at: [0.05, 0.1, 0.2, 0.3] },
  { id: 'tractions', label: 'Tractions', re: /^tractions?$/i, bw: false, at: [1, 5, 12, 20] },
  { id: 'dips', label: 'Dips', re: /^dips/i, bw: false, at: [1, 8, 18, 30] },
  { id: 'pompes', label: 'Pompes', re: /^pompes?$/i, bw: false, at: [5, 18, 35, 55] },
];
export const LEVEL_NAMES = ['Tu démarres', 'Débutant', 'À l’aise', 'Solide', 'Avancé'];
/** 0 à 4 : nombre de paliers passés ; next = valeur du palier suivant (null au sommet). */
export function levelOf(v: number, at: readonly number[]): { n: number; next: number | null; pct: number } {
  const n = at.filter(x => v >= x).length, next = at[n] ?? null, from = n ? at[n - 1]! : 0;
  return { n, next, pct: next == null ? 1 : Math.max(0, Math.min(1, (v - from) / (next - from))) };
}
/** Projection de poids : jamais sous le plancher réglé. `pct` = % du poids par semaine. */
export function weightPlan(kg: number, goal: number, pct: number, floor: number | null): { goal: number; weeks: number; perWeek: number; kcal: number; gain: boolean } {
  const g = floor && goal < floor ? floor : goal, perWeek = kg * pct / 100;
  return { goal: g, weeks: perWeek > 0 ? Math.max(0, Math.ceil(Math.abs(kg - g) / perWeek - 1e-9)) : 0, perWeek, kcal: Math.round(perWeek * 7700 / 7 / 10) * 10, gain: g > kg };
}
/** Muscle par rapport à la taille (FFMI corrigé à 1,80 m). */
export const ffmi = (kg: number, fatPct: number, cm: number): number => { const m = cm / 100; return kg * (1 - fatPct / 100) / (m * m) + 6.1 * (1.8 - m); };

export const AREAS: Array<{ id: string; label: string; avoid: RegExp; instead: string[]; tip: string }> = [
  { id: 'epaule', label: 'Épaule', avoid: /dips|d[eé]velopp[eé]|[eé]cart[eé]|papillon|lat[eé]rale|frontale|nuque|militaire/i, instead: ['Face pull léger', 'Tirage poulie basse coudes serrés', 'Curl marteau'], tip: 'Garde les coudes près du corps et ne descends pas sous la ligne des épaules.' },
  { id: 'coude', label: 'Coude', avoid: /triceps|extension|curl barre|larry|tractions?(?! assist)|dips/i, instead: ['Curl marteau léger', 'Tirage avec sangles', 'Papillon'], tip: 'Prise neutre (pouces vers le haut), descente lente, rien qui pince.' },
  { id: 'poignet', label: 'Poignet', avoid: /barre|poignets?|pompes?|dips/i, instead: ['Haltères en prise neutre', 'Poulie avec corde', 'Papillon'], tip: 'Poignet droit, dans la ligne de l’avant-bras.' },
  { id: 'dos', label: 'Bas du dos', avoid: /soulev[eé]|squat|good morning|rowing barre|b[uû]cheron|rotation|presse/i, instead: ['Rowing poitrine appuyée', 'Tirage poulie haute', 'Machines avec dossier'], tip: 'Choisis ce qui soutient le dos : dossier ou poitrine posée.' },
  { id: 'nuque', label: 'Nuque', avoid: /nuque|shrug|haussement|militaire|crunch|lat[eé]rale/i, instead: ['Tirage poulie basse', 'Face pull léger', 'Papillon'], tip: 'Regard devant, épaules basses, ne tire jamais sur la tête.' },
  { id: 'genou', label: 'Genou', avoid: /squat|fente|presse|leg extension|hack|course|tapis|corde/i, instead: ['Leg curl', 'Hip thrust', 'Vélo doux'], tip: 'Reste dans la partie du mouvement qui ne fait pas mal.' },
];
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');
const PETIT = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'en', 'un', 'une', 'mon', 'ma', 'mes', 'et', 'ou', 'pour', 'd', 'l', 'je', 'truc', 'trop']);
/** Recherche tolérante : chaque mot utile doit se retrouver (singulier ou pluriel). */
export function match(q: string, text: string): boolean {
  const t = norm(text), w = norm(q).split(/[^a-z0-9]+/).filter(x => x && !PETIT.has(x));
  return w.every(x => t.includes(x.length > 3 ? x.replace(/[sx]$/, '') : x));
}
