import { kvGet, kvSet } from './app-store.js';
import { localNow } from './morning-routine.js';
import { exerciseGroup, programForSkin, type ProgramExercise } from './sport-coach.js';

// PEAU & MUSCLE (Kouider 30/12 : « comme j'ai perdu du poids il me reste la peau que je dois transformer en muscle, abdos, pecs »).
// Vérité dite d'entrée : la peau ne devient pas du muscle. Elle se resserre seule, lentement, et le muscle construit DESSOUS la remplit.
// Le test du pli sépare ce qui est de la peau (pli fin) de ce qui est encore du gras (pli épais) : le travail n'est pas le même.
// Exercices = ceux de SON programme (kv), jamais d'exercice au sol ni de 5e séance (ses règles). Données santé : app_kv seulement.

const KEY = 'kouider:forme:skin';
export type SkinZone = 'cotes' | 'basdos' | 'ventre' | 'basventre' | 'pecs' | 'flancs' | 'bras';
export const SKIN_ZONES: Array<{ id: SkinZone; label: string; where: string; muscle: RegExp | null; group: string }> = [
  { id: 'pecs', label: 'Bas des pecs', where: 'Debout, pince le bas du pec, à mi-chemin entre le téton et l’aisselle.', muscle: /dips|d[ée]velopp[ée] (couch|d[ée]clin|inclin)|[ée]cart[ée]|papillon(?! invers)/i, group: 'pecs' },
  // 30/12 : zones du dos
  { id: 'cotes', label: 'Côtés du dos, sous les aisselles', where: 'Bras relâché, pince sur le côté, une main sous l’aisselle. Aide-toi d’un miroir.', muscle: /tractions?|tirage (poulie haute|vertical|bras tendus)|pull-?over/i, group: 'dos' },
  { id: 'basdos', label: 'Bas du dos', where: 'Pince au-dessus de la hanche, à une main de la colonne, pli en biais. Plus facile à deux.', muscle: /rowing|tirage (poulie basse|horizontal|haut inclin)|soulev[ée] de terre roumain|extension lombaire/i, group: 'dos' },
  { id: 'ventre', label: 'Ventre', where: 'Debout, ventre relâché, pince à 2 cm à côté du nombril, pli vertical.', muscle: /crunch|relev[ée]s|roue|b[ûu]cheron|pallof|abdo/i, group: 'abdos' },
  { id: 'basventre', label: 'Bas du ventre', where: 'Debout, pince 5 cm sous le nombril, pli vertical.', muscle: /relev[ée]s|crunch invers/i, group: 'abdos' },
  { id: 'flancs', label: 'Poignées d’amour', where: 'Debout, pince juste au-dessus de la hanche, sur le côté.', muscle: /tractions|tirage poulie haute|pull-over/i, group: 'dos' },
  { id: 'bras', label: 'Arrière du bras', where: 'Bras relâché, pince au milieu, derrière. Demande à quelqu’un, ou utilise un miroir.', muscle: /triceps|dips|barre au front/i, group: 'bras' },
];
interface Pinch { date: string; zone: SkinZone; mm: number }
interface Skin { pinch: Pinch[]; care: Record<string, string[]> }
const read = async (): Promise<Skin> => { const raw = await kvGet(KEY), s = JSON.parse(raw ?? 'null') as Skin | null; return { pinch: s?.pinch ?? [], care: s?.care ?? {} }; };
const n1 = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');

/** Épaisseur du pli (peau + ce qu'il y a dessous, en double) : fin = surtout de la peau, épais = encore du gras. Repères indicatifs. */
export function foldKind(mm: number): 'peau' | 'mixte' | 'gras' { return mm <= 10 ? 'peau' : mm <= 20 ? 'mixte' : 'gras'; }
export function foldAdvice(zone: SkinZone, mm: number): string {
  const k = foldKind(mm), z = SKIN_ZONES.find(x => x.id === zone)!, m = { pecs: 'les pecs', abdos: 'les abdos', dos: 'le dos', bras: 'les triceps' }[z.group]!;
  if (k === 'peau') return `Pli fin : c’est surtout de la peau. Maigrir encore ne la fera pas partir. Il faut remplir dessous : ${m}, plus lourd d’une séance à l’autre.`;
  if (k === 'mixte') return `Un peu de gras et de la peau. Continue doucement la sèche et charge ${m} en même temps.`;
  return 'Pli épais : il reste du gras à cet endroit, ce n’est pas que de la peau. C’est la bonne nouvelle : ça, ça part avec la sèche.';
}

/** Séries par semaine qui travaillent sous chaque zone, seulement celles qui TIENNENT dans son créneau (31/12). Repère courant pour prendre du muscle : 10 séries et plus. */
export function weekSets(sessions: Array<{ exercises: Array<ProgramExercise & { fits?: boolean }> }>, zone: SkinZone): number {
  const z = SKIN_ZONES.find(x => x.id === zone)!; if (!z.muscle) return 0;
  return sessions.reduce((n, s) => n + s.exercises.filter(e => z.muscle!.test(e.name) && (!e.optional || e.skin) && e.fits !== false).reduce((a, e) => a + (Number(e.sets) || 3), 0), 0);
}

/** Séries VRAIMENT faites, par semaine, sur les 4 semaines qui finissent à sa dernière séance (une pause maladie ne compte pas comme un oubli). */
export function doneWeekSets(log: Array<{ date: string; sets?: Array<{ ex: string }> }>, name: (id: string) => string, zone: SkinZone): number | null {
  const l = log.filter(x => (x.sets ?? []).length >= 4).sort((a, b) => a.date.localeCompare(b.date)), end = l[l.length - 1]?.date, z = SKIN_ZONES.find(x => x.id === zone)!;
  if (!end || !z.muscle) return null;
  const from = new Date(Date.parse(`${end}T12:00:00Z`) - 27 * 86_400_000).toISOString().slice(0, 10), win = l.filter(x => x.date >= from);
  return win.length < 4 ? null : Math.round(win.reduce((n, x) => n + x.sets!.filter(s => z.muscle!.test(name(s.ex))).length, 0) / 4);
}
export interface Force { name: string; pct: number; kg: number | null; reps: number | null }
/** Le muscle sous la zone devient-il plus fort ? Milieu des écarts (2 semaines et plus) de ses exercices de la zone : un seul exercice chanceux ne décide pas. */
export function zoneForce(lifts: Array<{ name: string; pct: number | null; kg?: number | null; reps?: number | null }>, zone: SkinZone): { pct: number; n: number; best: Force } | null {
  const z = SKIN_ZONES.find(x => x.id === zone)!, seen = new Set<string>();
  const l = lifts.filter(x => x.pct != null && z.muscle?.test(x.name)).filter(x => { const g = String(exerciseGroup(x.name) ?? `${x.kg}x${x.reps}x${x.pct}`); return !seen.has(g) && !!seen.add(g); }).sort((a, b) => b.pct! - a.pct!);
  if (!l.length) return null;
  const m = l.length >> 1, pct = l.length % 2 ? l[m]!.pct! : (l[m - 1]!.pct! + l[m]!.pct!) / 2;
  return { pct: Math.round(pct), n: l.length, best: { name: l[0]!.name, pct: Math.round(l[0]!.pct!), kg: l[0]!.kg ?? null, reps: l[0]!.reps ?? null } };
}
export interface Priority { id: string; title: string; text: string }
/** UNE chose à faire maintenant. L'ordre compte : santé, mesure, protéines, zone en retard, sinon continuer. */
export function skinPriority(o: { ill: boolean; measured: boolean; due: boolean; protein: { got: string; ok: boolean } | null; late: { label: string; done: number; plan: number } | null; rate: string | null }): Priority {
  if (o.ill) return { id: 'repos', title: 'Guéris d’abord', text: 'Mange à ta faim, bois et dors. Quelques jours sans sport ne font pas fondre ton muscle : tes charges remonteront petit à petit.' };
  if (!o.measured) return { id: 'pli', title: 'Fais le test du pli', text: 'Trois minutes et une règle. C’est la seule façon de savoir où il reste du gras et où c’est de la peau.' };
  if (o.rate) return { id: 'rythme', title: 'Ralentis un peu', text: o.rate };
  if (o.due) return { id: 'pli', title: 'Refais le test du pli', text: 'Deux semaines sont passées. Mesure aux mêmes endroits, le matin.' };
  if (o.late) return { id: 'zone', title: `Rattrape : ${o.late.label.toLowerCase()}`, text: `Tu en fais ${o.late.done} séries par semaine, ton programme en prévoit ${o.late.plan}. Ne passe pas ces exercices à la prochaine séance.` };
  if (o.protein && !o.protein.ok) return { id: 'proteines', title: 'Finis tes protéines', text: `${o.protein.got} aujourd’hui. C’est la matière du muscle qui remplit la peau.` };
  return { id: 'ok', title: 'Continue comme ça', text: 'Ajoute une répétition ou un peu de poids sur un exercice de chaque zone à la prochaine séance.' };
}

export interface SkinStatus {
  priority: Priority; waist: { cm: number; date: string; diff: number | null } | null; fat: number | null;
  equilibre: import('./forme-equilibre.js').Equilibre | null;
  mode: boolean; sessions: Array<{ label: string; fills: Array<{ name: string; sets: number; reps: string; zone: string; skin: boolean; fits: boolean }> }>; minutes: number; volume: Array<{ id: string; label: string; sets: number; done: number | null; ok: boolean; force: ReturnType<typeof zoneForce> }>;
  works: Array<{ ok: boolean; title: string; text: string }>;
  zones: Array<{ id: SkinZone; label: string; where: string; last: Pinch | null; first: Pinch | null; kind: string | null; advice: string | null; points: Pinch[]; exercises: Array<{ name: string; sets: number | string; reps: string; session: string; best: string | null }> }>;
  veins: { now: string; tips: Array<{ title: string; text: string }> }; due: boolean; steps: Array<{ title: string; when: string; text: string; now: boolean }>; care: Array<{ id: string; label: string; why: string; ok: boolean; auto: boolean }>; days: number; rate: string | null;
}
const WORKS: SkinStatus['works'] = [
  { ok: true, title: 'Du muscle dessous', text: 'C’est le plus efficace : pecs et abdos chargés, un peu plus lourd chaque semaine.' },
  { ok: true, title: 'Un poids stable après la sèche', text: 'La peau se resserre pendant 12 à 24 mois si tu ne regrossis pas.' },
  { ok: true, title: 'Protéines, sommeil, crème solaire', text: 'La matière et le temps de réparation. Le soleil sans protection abîme ce qui la retend.' },
  { ok: true, title: 'Moins de nicotine', text: 'Elle resserre les petits vaisseaux qui nourrissent la peau. Le snus aussi.' },
  { ok: false, title: 'Crèmes « raffermissantes »', text: 'Elles hydratent, elles ne retendent pas.' },
  { ok: false, title: 'Ceinture de sudation, film plastique', text: 'Tu perds de l’eau, pas de la peau. Elle revient au premier verre.' },
  { ok: false, title: 'Des centaines d’abdos légers', text: 'Ils ne font fondre ni le ventre ni la peau. Mieux vaut 3 séries lourdes.' },
];
/** Veines : surtout le taux de gras. Repères indicatifs, jamais une raison de descendre sous son plancher. */
export function veinStage(fat: number | null): string {
  if (fat == null) return 'Mesure ton tour de taille et ton tour de cou (plus bas) : je te dirai où tu en es.';
  if (fat > 20) return `Autour de ${n1(fat)} % de gras : les veines sortent seulement pendant la séance. Elles viennent avec la fin de la sèche.`;
  if (fat > 15) return `Autour de ${n1(fat)} % de gras : avant-bras et biceps commencent à marquer, surtout à chaud.`;
  if (fat > 11) return `Autour de ${n1(fat)} % de gras : avant-bras, biceps et épaules marquent même au repos.`;
  return `Autour de ${n1(fat)} % de gras : elles sont là. Ne descends pas plus bas, construis.`;
}
const VEINS = [
  { title: 'Finir la sèche, sans passer sous ton plancher', text: 'C’est ce qui compte le plus : une veine est cachée par le gras, pas par la peau.' },
  { title: 'Avant-bras et biceps lourds', text: 'Curl marteau, curl inversé, curl poignets : ils sont déjà dans tes séances. Un muscle plus gros pousse la veine vers l’extérieur.' },
  { title: 'Marcher beaucoup', text: 'Ton cœur et tes petits vaisseaux s’adaptent. Tes pas comptent pour ça aussi.' },
  { title: 'Boire normalement', text: 'Se priver d’eau aplatit les veines et vide le muscle. Jamais de diurétique, jamais de journée sans eau.' },
  { title: 'Pour une photo', text: 'Après la séance, au chaud, bras le long du corps, lumière de côté.' },
];
export async function skinStatus(): Promise<SkinStatus> {
  const today = localNow().date;
  const [log, name, ill, s, cut, plan, eq] = await Promise.all([import('./sport-coach.js').then(m => m.readSportLog()).catch(() => []), import('./forme-records.js').then(m => m.exNames()).catch(() => (id: string) => id), import('./sport-coach.js').then(m => m.sickOn(today)).catch(() => false), read(), import('./forme-cut.js').then(m => m.cutStatus('kouider')).catch(() => null), programForSkin().catch(() => ({ on: false, minutes: 50, sessions: [] as Array<{ label: string; exercises: Array<ProgramExercise & { fits: boolean }> }> })), import('./forme-equilibre.js').then(m => m.equilibreView()).catch(() => null)]);
  const best = (name: string) => { const l = cut?.allLifts.find(x => { const g = exerciseGroup(name); return x.name.toLowerCase() === name.toLowerCase() || (g != null && g === exerciseGroup(x.name)); }); return l?.kg ? `${n1(l.kg)} kg × ${l.reps ?? '?'}` : null; };
  const all = plan.sessions.flatMap(x => x.exercises.map(e => ({ name: e.name, sets: e.sets ?? 3, reps: String(e.reps), session: x.label.split(' · ')[0]!, best: best(e.name) })));
  // les abdos sont ajoutés automatiquement à chaque séance (réserve « compléments ») : ils ne sont pas toujours écrits dans le programme
  const ABS = [{ name: 'Machine à abdos crunch', sets: 3, reps: '12-15' }, { name: 'Relevés de genoux suspendu', sets: 3, reps: '10-15' }].map(e => ({ ...e, session: 'Fin de séance', best: best(e.name) }));
  const zones = SKIN_ZONES.map(z => {
    const points = s.pinch.filter(p => p.zone === z.id).sort((a, b) => a.date.localeCompare(b.date)), last = points[points.length - 1] ?? null, seen = new Set<string>();
    let ex = all.filter(e => z.muscle?.test(e.name) && !seen.has(e.name) && seen.add(e.name)).slice(0, 3);
    if (!ex.length && z.group === 'abdos') ex = z.id === 'basventre' ? ABS.slice(1) : ABS;
    return { id: z.id, label: z.label, where: z.where, last, first: points.length > 1 ? points[0]! : null, kind: last ? foldKind(last.mm) : null, advice: last ? foldAdvice(z.id, last.mm) : null, points: points.slice(-12), exercises: ex };
  });
  const lastDate = s.pinch.map(p => p.date).sort().pop(), cur = cut?.weight.current ?? null, goal = cut?.weight.goalKg ?? null, reached = cur != null && goal != null && cur <= goal + 0.3;
  const protein = cut?.parts.find(p => /prot/i.test(p.k)), sleep = cut?.parts.find(p => /sommeil|sleep|dormi|nuit/i.test(p.k + p.hint)), mine = s.care[today] ?? [], pct = cut?.weight.ratePct ?? null;
  const volume = ([['Pecs', 'pecs'], ['Côtés du dos', 'cotes'], ['Milieu du dos', 'basdos'], ['Abdos', 'ventre'], ['Arrière des bras', 'bras']] as const).map(([label, id]) => { const n = weekSets(plan.sessions, id); return { id, label, sets: n, done: doneWeekSets(log, name, id), ok: n >= 10, force: zoneForce(cut?.allLifts ?? [], id) }; });
  // en retard = moins de 60 % du prévu ; la plus en retard d'abord
  const late = volume.filter(v => v.done != null && v.sets > 0 && v.done < v.sets * 0.6).sort((a, b) => a.done! / a.sets - b.done! / b.sets)[0];
  const rate = pct != null && pct > 0.95 ? `Tu perds ${n1(pct)} % de ton poids par semaine : c’est rapide pour la peau et le muscle. Vise plutôt 0,5 à 0,8 %.` : null;
  const due = !lastDate || Date.parse(today) - Date.parse(lastDate) >= 14 * 86_400_000, w = cut?.waist ?? [], wl = w[w.length - 1];
  return {
    priority: skinPriority({ ill: !!ill, measured: !!lastDate, due, protein: protein ? { got: protein.hint, ok: !!protein.ok } : null, late: late ? { label: late.label, done: late.done!, plan: late.sets } : null, rate }),
    waist: wl ? { cm: wl.cm, date: wl.date, diff: w.length > 1 ? Math.round((wl.cm - w[0]!.cm) * 10) / 10 : null } : null, fat: cut?.fat?.pct ?? cut?.compo?.last?.fat ?? null,
    mode: plan.on, minutes: plan.minutes, equilibre: eq,
    sessions: plan.sessions.map(x => ({ label: x.label, fills: x.exercises.filter(e => !e.optional || e.skin).flatMap(e => { const z = SKIN_ZONES.find(q => q.id !== 'flancs' && q.muscle?.test(e.name) && !(q.id === 'ventre' && /relev[ée]s/i.test(e.name))); return z ? [{ name: e.name, sets: Number(e.sets) || 3, reps: String(e.reps), zone: z.id === 'basdos' ? 'Milieu du dos' : z.label, skin: !!e.skin, fits: e.fits }] : []; }) })),
    volume,
    works: WORKS, veins: { now: veinStage(cut?.fat?.pct ?? cut?.compo?.last?.fat ?? null), tips: VEINS },
    zones, due, days: Object.values(s.care).filter(x => x.length >= 2).length,
    steps: [
      { title: 'Finir la sèche sans courir', when: goal ? `jusqu’à ${n1(goal)} kg` : 'jusqu’à ton poids visé', text: 'Au plus 0,5 à 0,7 kg par semaine : une perte plus rapide prend du muscle et laisse la peau plus vide.', now: !reached },
      { title: 'Remplir', when: 'les 6 à 12 mois suivants', text: 'Tu remontes doucement en poids, avec des charges qui augmentent : pecs, dos, épaules et abdos poussent sous la peau. C’est là que ça change le plus.', now: reached },
      { title: 'Laisser la peau se resserrer', when: '12 à 24 mois', text: 'Elle le fait seule si ton poids reste stable. À ton âge, tu as de bonnes chances. Le yo-yo est ce qui l’abîme le plus.', now: false },
    ],
    care: [
      { id: 'proteines', label: `${cut?.protein.goal ?? 150} g de protéines`, why: 'La matière du muscle, et aussi celle de la peau.', ok: !!protein?.ok, auto: true },
      ...(sleep ? [{ id: 'sommeil', label: 'Ta nuit', why: 'La réparation se fait surtout la nuit.', ok: !!sleep.ok, auto: true }] : []),
      { id: 'eau', label: '2 litres d’eau', why: 'Une peau sèche marque plus.', ok: mine.includes('eau'), auto: false },
      { id: 'creme', label: 'Crème sur ventre et pecs après la douche', why: 'Elle assouplit et calme les frottements. Aucune crème ne retend la peau : n’en achète pas une chère pour ça.', ok: mine.includes('creme'), auto: false },
    ],
    rate,
  };
}
export async function logPinch(zone: string, mm: number, date = localNow().date): Promise<string> {
  const z = SKIN_ZONES.find(x => x.id === zone); if (!z) throw new Error('zone inconnue');
  if (!(mm >= 2 && mm <= 80)) throw new Error('Épaisseur en millimètres, entre 2 et 80');
  const s = await read(), prev = s.pinch.filter(p => p.zone === z.id && p.date !== date).sort((a, b) => a.date.localeCompare(b.date)).pop();
  s.pinch = [...s.pinch.filter(p => !(p.zone === z.id && p.date === date)), { date, zone: z.id, mm: Math.round(mm * 10) / 10 }].slice(-300);
  await kvSet(KEY, JSON.stringify(s));
  const d = prev ? mm - prev.mm : 0;
  return `${z.label} : pli de ${n1(mm)} mm noté${prev ? ` (${d === 0 ? 'pareil que' : `${d > 0 ? '+' : '−'}${n1(Math.abs(d))} mm depuis`} le ${prev.date.slice(8)}/${prev.date.slice(5, 7)})` : ''}. ${foldAdvice(z.id, mm)}`;
}
export async function setMode(on: boolean): Promise<void> { await (await import('./sport-coach.js')).setSkinMode(on); }
export async function toggleCare(id: string, on: boolean): Promise<void> {
  if (!['eau', 'creme'].includes(id)) throw new Error('soin inconnu');
  const s = await read(), d = localNow().date, l = new Set(s.care[d] ?? []); if (on) l.add(id); else l.delete(id); s.care[d] = [...l];
  for (const k of Object.keys(s.care).sort().slice(0, -120)) delete s.care[k];
  await kvSet(KEY, JSON.stringify(s));
}
/** Texte pour Dzaryx (Telegram, voix). */
export async function skinText(): Promise<string> {
  const s = await skinStatus(), done = s.zones.filter(z => z.last), now = s.steps.find(x => x.now);
  return ['LA PEAU APRÈS LA PERTE DE POIDS (app FORME › Sèche › Peau & muscle). À dire honnêtement : la peau ne se transforme pas en muscle ; elle se resserre seule en 12 à 24 mois à poids stable, et le muscle construit dessous la remplit. Aucune crème ne la retend.',
    now ? `Étape en cours : ${now.title} (${now.when}). ${now.text}` : '', s.rate ?? '',
    done.length ? `Ses plis : ${done.map(z => `${z.label} ${n1(z.last!.mm)} mm (${z.kind})`).join(' · ')}.` : 'Aucun pli mesuré : propose le test du pli (7 zones, 3 minutes), en mm, à noter dans FORME ou à te dicter (« ventre 14 mm »).',
    `Exercices de SON programme par zone : ${s.zones.filter(z => z.exercises.length).map(z => `${z.label} → ${z.exercises.map(e => `${e.name}${e.best ? ` (${e.best})` : ''}`).join(', ')}`).join(' ; ')}. Ne propose jamais d'exercice au sol ni de 5e séance.`,
    `Séances adaptées (mode peau) : ${s.mode ? 'ACTIF, un abdo chargé par séance, place gardée, il peut le passer sans reproche' : 'coupé'}. Séries par semaine, FAITES (moyenne des 4 semaines avant sa dernière séance) / prévues dans son créneau de ${s.minutes} min : ${s.volume.map(v => `${v.label} ${v.done ?? '?'}/${v.sets}${v.force ? `, force ${v.force.pct >= 0 ? '+' : ''}${v.force.pct} %` : ''}`).join(' ; ')}. « Prévu » n'est pas « fait » : ne les confonds jamais.`,
    `SA PRIORITÉ MAINTENANT (la même que dans l'app) : ${s.priority.title}. ${s.priority.text}`,
    s.waist ? `Tour de taille : ${n1(s.waist.cm)} cm le ${s.waist.date}.` : '',
    'Sur une photo, ne dis jamais « c\'est de la peau » ou « c\'est du gras » avec certitude : seul le pli le montre.',
    s.equilibre ? (await import('./forme-equilibre.js')).equilibreText(s.equilibre) : '',
    `Ce qui marche : ${s.works.filter(w => w.ok).map(w => w.title).join(', ')}. Ce qui ne marche pas : ${s.works.filter(w => !w.ok).map(w => w.title).join(', ')}.`,
    `Veines (il les veut) : ${s.veins.now} ${s.veins.tips.map(t => t.title).join(', ')}.`,
    'Peau qui frotte, rougit ou s’infecte dans un pli → médecin. Toujours gênante après 18 mois de poids stable → avis d’un chirurgien plasticien.'].filter(Boolean).join('\n');
}
/** Une ligne pour l'état physique lu par tous les cerveaux. 31/12 : présente même sans mesure (avant, Dzaryx ne savait rien du sujet tant qu'aucun pli n'était noté). */
export async function skinLine(): Promise<string> {
  const [s, plan] = await Promise.all([read(), programForSkin().catch(() => ({ on: false }))]);
  const last = SKIN_ZONES.map(z => s.pinch.filter(p => p.zone === z.id).sort((a, b) => a.date.localeCompare(b.date)).pop()).filter((p): p is Pinch => !!p);
  return `peau après la perte de poids (il veut qu'elle se remplisse de muscle, bien tracé) : ${last.length ? `plis mesurés ${last.map(p => `${SKIN_ZONES.find(z => z.id === p.zone)!.label} ${n1(p.mm)} mm (${foldKind(p.mm)})`).join(', ')}` : 'aucun pli mesuré, donc peau ou gras = PAS ENCORE SU'} ; séances adaptées ${plan.on ? 'ACTIVES (un abdo lourd dans chacune)' : 'coupées'} ; la peau ne devient pas du muscle, le muscle dessous la remplit et elle se resserre en 12 à 24 mois à poids stable ; détails = outil forme action skin`;
}
