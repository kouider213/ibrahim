// ÉQUILIBRE DES MUSCLES (31/12/2026) : ce qu'il a VRAIMENT fait sur 6 semaines, muscle contre muscle opposé, puis ce que son programme prévoit.
// Trop de pecs pour peu de dos et d'arrière d'épaule = épaules qui partent en avant. Le code compte des séries, ne parle pas de blessure, n'ajoute aucun exercice :
// « prévu mais sauté » et « pas prévu » n'ont pas la même solution. Malade = aucune remarque.
import { localNow } from './morning-routine.js';

export type Part = 'pousse' | 'tire' | 'arriere' | 'biceps' | 'triceps';
export interface Paire { id: string; label: string; a: { label: string; n: number }; b: { label: string; n: number }; ok: boolean; mot: string }
export interface Equilibre { seances: number; paires: Paire[]; conseil: string | null }
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** null = ne compte dans aucune paire (abdos, élévations latérales, avant-bras, jambes, cardio). */
export function partOf(name: string): Part | null {
  const t = norm(name);
  if (/face ?pull|oiseau|posterieur|arriere d.?epaule|deltoide arriere|reverse (fly|pec)|papillon inverse|pec ?deck inverse/.test(t)) return 'arriere';
  if (/poignet|lateral|jambe|ischio|cuisse|mollet|crunch|abdo|genoux|bucheron|pallof|tapis|\bvelo\b|\bmarche\b|hausse?ment/.test(t)) return null;
  if (/triceps|barre au front|derriere la tete|dips banc|kickback/.test(t)) return 'triceps';
  if (/curl|biceps/.test(t)) return 'biceps';
  if (/traction|tirage|rowing|pull-?over/.test(t)) return 'tire';
  if (/developpe|dips|ecarte|papillon|pompe|supine|poulie vis/.test(t)) return 'pousse';
  return null;
}
export const compter = (l: Array<{ name: string; sets: number }>): Record<Part, number> => { const o: Record<Part, number> = { pousse: 0, tire: 0, arriere: 0, biceps: 0, triceps: 0 }; for (const x of l) { const p = partOf(x.name); if (p) o[p] += x.sets; } return o; };

export function equilibre(fait: Record<Part, number>, prevu: Record<Part, number>, seances: number): Equilibre {
  if (seances < 4) return { seances, paires: [], conseil: null };   // trop peu pour conclure
  const dos = fait.tire + fait.arriere, P: Paire[] = [
    { id: 'devant', label: 'Devant et dos', a: { label: 'pecs', n: fait.pousse }, b: { label: 'dos', n: dos }, ok: fait.pousse < 12 || dos >= fait.pousse * 0.9, mot: '' },
    { id: 'arriere', label: 'Arrière d’épaule', a: { label: 'pecs', n: fait.pousse }, b: { label: 'arrière', n: fait.arriere }, ok: fait.pousse < 12 || fait.arriere >= fait.pousse * 0.2, mot: '' },
    { id: 'bras', label: 'Devant et derrière du bras', a: { label: 'biceps', n: fait.biceps }, b: { label: 'triceps', n: fait.triceps }, ok: fait.biceps + fait.triceps < 12 || (fait.triceps >= fait.biceps * 0.6 && fait.triceps <= fait.biceps * 1.8), mot: '' },
  ];
  const moins = fait.triceps < fait.biceps ? 'triceps' : 'biceps';
  P[0]!.mot = P[0]!.ok ? 'Bien réparti.' : `Tu as fait ${fait.pousse} séries de pecs pour ${dos} de dos.`;
  P[1]!.mot = P[1]!.ok ? 'Il travaille assez.' : fait.arriere ? `Seulement ${fait.arriere} série${fait.arriere > 1 ? 's' : ''} pour l’arrière de l’épaule.` : 'Aucune série notée pour l’arrière de l’épaule.';
  P[2]!.mot = P[2]!.ok ? 'Bien réparti.' : `Tes ${moins} sont en retard.`;
  const c = !P[1]!.ok ? (prevu.arriere ? 'Le face pull est déjà dans tes séances, au début : ne le passe pas. Il redresse les épaules et fait ressortir le haut du dos.' : 'Remplace un exercice de pecs par un face pull ou un oiseau à la machine, une séance sur deux.')
    : !P[0]!.ok ? (prevu.tire + prevu.arriere >= prevu.pousse * 0.9 ? 'Ton programme est équilibré : ce sont les séances dos qui sautent. La prochaine fois que tu hésites, choisis le dos.' : 'Commence tes deux prochaines séances par un exercice de dos.')
    : !P[2]!.ok ? `Commence le travail des bras par les ${moins}, deux séances de suite.` : null;
  return { seances, paires: P, conseil: c };
}
export async function equilibreView(): Promise<Equilibre> {
  const [S, R] = await Promise.all([import('./sport-coach.js'), import('./forme-records.js')]), from = new Date(Date.parse(`${localNow().date}T12:00:00Z`) - 42 * 86_400_000).toISOString().slice(0, 10);
  const [log, name, plan, sick] = await Promise.all([S.readSportLog(), R.exNames(), S.programForSkin().catch(() => ({ sessions: [] as Array<{ exercises: Array<{ name: string; sets?: number; optional?: boolean; fits?: boolean }> }> })), S.sickOn(localNow().date).catch(() => false)]);
  const l = log.filter(x => x.date >= from && (x.sets ?? []).length >= 4);
  const e = equilibre(compter(l.flatMap(x => x.sets.map(s => ({ name: name(s.ex), sets: 1 })))), compter(plan.sessions.flatMap(x => x.exercises.filter(y => !y.optional && (y as { fits?: boolean }).fits !== false).map(y => ({ name: y.name, sets: Number(y.sets) || 3 })))), l.length);
  return sick ? { ...e, conseil: e.conseil && `À la reprise : ${e.conseil[0]!.toLowerCase()}${e.conseil.slice(1)}` } : e;
}
export const equilibreText = (e: Equilibre): string => e.paires.length ? `Équilibre des muscles, séries VRAIMENT faites sur 6 semaines (${e.seances} séances) : ${e.paires.map(p => `${p.label} : ${p.a.n} ${p.a.label} / ${p.b.n} ${p.b.label}${p.ok ? ' (bon)' : ' (EN RETARD)'}`).join(' ; ')}.${e.conseil ? ` À lui conseiller : ${e.conseil}` : ''}` : '';
