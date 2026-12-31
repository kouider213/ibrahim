// 31/12 (Kouider : « des séances de 55-60 minutes, et rajoute d'autres options pour tout »).
// OPTIONS D'UNE SÉANCE, un jour précis : durée, enchaînements, autres machines, un exercice remplacé. Le programme officiel ne bouge pas,
// sauf « toujours » (remplacement gardé). Pur : aucune lecture ici, sport-coach.ts applique.
export interface DayOpts { minutes?: number; noLink?: boolean; styleB?: boolean; swap?: Record<string, string> }
export const DURATIONS = [40, 55, 60, 75] as const;
export const DEFAULT_MIN = 55;
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Même muscle, même angle, AUTRE matériel. Le 1er sert à la version B, les autres sont proposés. Jamais au sol, jamais à deux (ses règles). */
const ALT: Record<string, string[]> = {
  'Tractions': ['Tractions assistées machine', 'Tirage vertical prise large', 'Tirage vertical unilatéral'],
  'Tractions assistées machine': ['Tirage vertical unilatéral', 'Tractions', 'Tirage poulie haute'],
  'Tirage poulie haute': ['Tirage vertical unilatéral', 'Tractions assistées machine', 'Tirage poulie haute prise serrée'],
  'Tirage poulie haute prise serrée': ['Tirage vertical unilatéral', 'Tirage poulie haute', 'Tractions assistées machine'],
  'Pull-over poulie haute': ['Pull-over poulie haute corde', 'Tirage vertical unilatéral', 'Pull-over haltère sur banc'],
  'Rowing machine': ['Tirage poulie basse assis', 'Rowing haltères poitrine appuyée', 'Rowing haltère un bras'],
  'Rowing haltères poitrine appuyée': ['Rowing machine', 'Tirage poulie basse assis', 'Rowing haltère un bras'],
  'Rowing haltère un bras': ['Rowing haltères poitrine appuyée', 'Rowing machine', 'Tirage poulie basse assis'],
  'Tirage poulie basse assis': ['Rowing machine', 'Rowing haltères poitrine appuyée', 'Rowing haltère un bras'],
  'Face pull': ['Élévations postérieures machine', 'Élévations postérieures poulie', 'Oiseau assis haltères'],
  'Élévations postérieures machine': ['Face pull', 'Élévations postérieures poulie', 'Oiseau assis haltères'],
  'Élévations latérales': ['Élévations latérales poulie', 'Élévations latérales assis haltères'],
  'Dips buste penché': ['Développé décliné machine', 'Dips machine', 'Développé décliné haltères'],
  'Développé décliné': ['Développé décliné haltères', 'Développé décliné machine', 'Dips buste penché'],
  'Écarté poulie haute vers le bas': ['Papillon', 'Écarté poulie vis-à-vis'],
  'Papillon': ['Écarté poulie vis-à-vis', 'Écarté poulie basse vers le haut'],
  'Développé incliné haltères': ['Développé incliné machine', 'Développé incliné barre', 'Écarté poulie basse vers le haut'],
  'Développé couché (barre)': ['Développé couché haltères', 'Développé couché machine'],
  'Développé épaules machine': ['Développé épaules haltères assis'],
  'Curl barre': ['Curl poulie basse', 'Curl barre EZ', 'Curl haltère unilatéral'],
  'Curl marteau': ['Curl marteau corde poulie', 'Curl marteau incliné'],
  'Curl pupitre': ['Curl haltère unilatéral', 'Curl poulie basse', 'Curl incliné haltères'],
  'Curl incliné haltères': ['Curl haltère unilatéral', 'Curl poulie basse', 'Curl pupitre'],
  'Curl haltère unilatéral': ['Curl poulie basse', 'Curl pupitre', 'Curl incliné haltères'],
  'Curl inversé barre EZ': ['Curl inversé poulie basse', 'Curl marteau'],
  'Poulie triceps (corde)': ['Tirage triceps barre droite', 'Extension derrière la tête', 'Dips machine'],
  'Tirage triceps barre droite': ['Poulie triceps (corde)', 'Extension derrière la tête', 'Dips machine'],
  'Extension derrière la tête': ['Poulie triceps (corde)', 'Tirage triceps barre droite'],
  'Machine à abdos crunch': ['Crunch assis à la poulie', 'Crunch décliné'],
  'Relevés de genoux suspendu': ['Crunch décliné', 'Machine à abdos crunch'],
  'Crunch assis à la poulie': ['Machine à abdos crunch', 'Crunch décliné'],
  'Crunch décliné': ['Machine à abdos crunch', 'Crunch assis à la poulie'],
};
const MAP = new Map(Object.entries(ALT).map(([k, v]) => [norm(k), v]));
export const altsOf = (name: string): string[] => MAP.get(norm(name)) ?? [];

/** Garde seulement ce qui est valide ; null = séance normale (rien à retenir). */
export function cleanOpts(o: DayOpts): DayOpts | null {
  const r: DayOpts = {};
  if (o.minutes && (DURATIONS as readonly number[]).includes(o.minutes) && o.minutes !== DEFAULT_MIN) r.minutes = o.minutes;
  if (o.noLink) r.noLink = true;
  if (o.styleB) r.styleB = true;
  const s = Object.entries(o.swap ?? {}).filter(([a, b]) => a && b && norm(a) !== norm(b)).slice(0, 12);
  if (s.length) r.swap = Object.fromEntries(s.map(([a, b]) => [a.slice(0, 80), b.slice(0, 80)]));
  return Object.keys(r).length ? r : null;
}
/** Applique les options à une liste d'exercices. `id` fabrique l'identifiant du nouvel exercice. Un exercice déjà dans la séance n'y est jamais mis deux fois. */
export function applyOpts<E extends { id: string; name: string; tip: string; alt: string[]; rest: number; link?: boolean; step?: number }>(list: E[], o: DayOpts | null | undefined, id: (name: string) => string): E[] {
  if (!o) return list;
  const taken = new Set(list.map(e => norm(e.name))), swap = new Map(Object.entries(o.swap ?? {}).map(([a, b]) => [norm(a), b]));
  return list.map(e0 => {
    let e = e0;
    const forced = swap.get(norm(e.name)), to = forced && !taken.has(norm(forced)) ? forced : !forced && o.styleB ? altsOf(e.name).find(a => !taken.has(norm(a))) : undefined;
    if (to) { taken.add(norm(to)); const { step: _s, ...rest } = e; e = { ...rest, id: id(to), name: to, tip: `À la place de « ${e0.name} » : même muscle. Commence léger et contrôle la descente.`, alt: [e0.name, ...altsOf(to).filter(a => norm(a) !== norm(e0.name))].slice(0, 3) } as unknown as E; }
    if (o.noLink && e.link) e = { ...e, link: false, rest: 60 };
    return e;
  });
}
const add = (hhmm: string, min: number) => { const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + min; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
/** Fin à la salle et arrivée à la maison (20 min de route) pour une durée donnée. */
export const timesFor = (start: string, minutes: number): { end: string; home: string } => ({ end: add(start, minutes), home: add(start, minutes + 20) });
export function optsText(o: DayOpts | null | undefined, start = '06:00'): string {
  const m = o?.minutes ?? DEFAULT_MIN, t = timesFor(start, m);
  return [`${m} min (fin ${t.end}, maison vers ${t.home})`, o?.noLink ? 'sans enchaînement' : 'avec enchaînements', o?.styleB ? 'version B (autres machines)' : 'version normale', ...Object.entries(o?.swap ?? {}).map(([a, b]) => `${a} → ${b}`)].join(' · ');
}
