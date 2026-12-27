/**
 * 30/11 — MES RECORDS (FORME, Kouider).
 *
 * Kouider : « dans FORME je dois pouvoir noter des records personnels, ex. 2 tractions au poids du corps fait, et je dois
 * pouvoir en faire plus tard plusieurs et parfaitement ; il doit me noter tous les records que je fais dans les séances aussi ».
 *
 *  - Records notés à la main (app ou Dzaryx) : app_kv `kouider:forme:records` — répétitions au poids du corps, charge (kg × reps),
 *    temps (gainage…) ou distance. « parfaitement » = case « propre » (exécution parfaite), affichée à côté du record.
 *  - Records des séances : CALCULÉS depuis son journal (kouider:sport:log), jamais recopiés → toujours justes, même après une
 *    correction de poids. Charge = la plus lourde (à charge égale, plus de répétitions) ; poids du corps = le plus de répétitions.
 *  - Chaque exercice garde sa PROGRESSION : la liste des fois où le record a été battu (2 → 3 → 5 tractions).
 */
import { randomBytes } from 'crypto';
import { kvGet, kvSet } from './app-store.js';

export type RecordKind = 'reps' | 'kg' | 'time' | 'distance';
export interface ManualRecord { id: string; name: string; kind: RecordKind; value: number; reps?: number; date: string; clean?: boolean; note?: string; at: string }
export interface RecordPoint { date: string; value: number; reps?: number; source: 'séance' | 'noté'; clean?: boolean; id?: string; note?: string }
export interface ExerciseRecord { key: string; name: string; kind: RecordKind; best: RecordPoint; progression: RecordPoint[]; times: number; last: string; since: number }   // last = dernière fois faite, since = séances depuis le record

const KEY = 'kouider:forme:records';
const algToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** « Tractions », « traction » et « Traction au poids du corps » = même exercice. */
export const recKey = (name: string) => norm(name).replace(/\b(au )?poids du corps\b|\bpdc\b/g, '').split(' ').filter(Boolean).map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ').trim();

export const UNIT: Record<RecordKind, string> = { reps: 'rép.', kg: 'kg', time: 's', distance: 'm' };
export function fmtPoint(kind: RecordKind, p: { value: number; reps?: number }): string {
  if (kind === 'kg') return `${String(p.value).replace('.', ',')} kg${p.reps ? ` × ${p.reps}` : ''}`;
  if (kind === 'reps') return `${p.value} répétition${p.value > 1 ? 's' : ''}`;
  if (kind === 'time') return p.value >= 60 ? `${Math.floor(p.value / 60)} min ${String(p.value % 60).padStart(2, '0')} s` : `${p.value} s`;
  return p.value >= 1000 ? `${String(+(p.value / 1000).toFixed(2)).replace('.', ',')} km` : `${p.value} m`;
}
const frDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export async function listManual(): Promise<ManualRecord[]> {
  try { return JSON.parse((await kvGet(KEY)) ?? '[]') as ManualRecord[]; } catch { return []; }
}

/** Machine d'ASSISTANCE (tractions / dips assistés) : moins de kg = moins d'aide = mieux. */
export const isAssisted = (name: string) => /assist/i.test(norm(name));
/** Exercices qui se font au poids du corps (sans kg, le record = les répétitions). */
const BODYWEIGHT_RE = /traction|pompe|dips|releve|relevé|gainage|planche|crunch|burpee|chin|pull ?up|push ?up|muscle ?up|mountain|jumping|abdo|squat saute|fente|corde a sauter|toes|l ?sit|superman|hollow|russian twist|leg raise/;

/** Meilleur des deux : plus grande valeur (plus petite en machine d'assistance) ; en charge, à poids égal, plus de répétitions. */
const better = (kind: RecordKind, a: RecordPoint, b: RecordPoint | null, lower = false) =>
  !b || (lower ? a.value < b.value : a.value > b.value) || (kind === 'kg' && a.value === b.value && (a.reps ?? 0) > (b.reps ?? 0));

/** Tous les records : séances + notés à la main, regroupés par exercice et type, avec leur progression. */
/** Nom affiché d'un exercice du journal (« lateral_raise » → « Élévations latérales haltères »). */
export async function exNames(): Promise<(id: string) => string> {
  const [kx, raw] = await Promise.all([(await import('./sport-coach.js')).exKeyer(), kvGet('sport:exlib:names:fr').catch(() => null)]);
  let fr: Record<string, string> = {};
  try { fr = JSON.parse(raw ?? '{}') as Record<string, string>; } catch { /* noms bruts */ }
  return id => { const n = kx.name(id); return fr[n.replace(/ /g, '_')] ?? fr[n] ?? n; };
}

export async function allRecords(): Promise<ExerciseRecord[]> {
  const { readSportLog, exerciseGroup } = await import('./sport-coach.js');
  const [log, manual, name] = await Promise.all([readSportLog(), listManual(), exNames()]);
  const kx = { name };
  // 17/12 : le même exercice sous 2 noms (« Seated Cable Rows » = « Tirage poulie basse assis ») = 1 seul record
  const groupedKey = (name: string, kind: RecordKind) => { const g = exerciseGroup(name); return g == null ? `${recKey(name)}|${kind}` : `grp${g}|${kind}`; };
  const groups = new Map<string, { name: string; kind: RecordKind; points: RecordPoint[] }>();
  const add = (name: string, kind: RecordKind, p: RecordPoint) => {
    const k = groupedKey(name, kind);
    const g = groups.get(k) ?? { name, kind, points: [] };
    if (p.source === 'séance') g.name = name;   // le nom le plus récent (les anciens étaient parfois en anglais)
    g.points.push(p);
    groups.set(k, g);
  };
  // exercices qui ont déjà une charge notée : une série sans kg y est un oubli, pas un record au poids du corps
  const weighted = new Set(log.flatMap(l => l.sets).filter(s => (s.kg ?? 0) > 0).map(s => recKey(kx.name(s.ex))));
  for (const l of [...log].sort((a, b) => a.date.localeCompare(b.date))) {
    // meilleure série de la séance par exercice (une seule ligne par jour)
    const day = new Map<string, { name: string; kind: RecordKind; p: RecordPoint }>();
    for (const s of l.sets) {
      if ((!s.reps && !s.kg) || s.tech) continue;   // 04/12 : technique à perfectionner ≠ record
      const name = kx.name(s.ex);
      const kind: RecordKind = s.kg && s.kg > 0 ? 'kg' : 'reps';
      if (kind === 'reps' && weighted.has(recKey(name)) && !BODYWEIGHT_RE.test(norm(name))) continue;
      const p: RecordPoint = kind === 'kg' ? { date: l.date, value: s.kg!, reps: s.reps, source: 'séance' } : { date: l.date, value: s.reps!, source: 'séance' };
      const k = groupedKey(name, kind);
      if (better(kind, p, day.get(k)?.p ?? null, kind === 'kg' && isAssisted(name))) day.set(k, { name, kind, p });
    }
    for (const d of day.values()) add(d.name, d.kind, d.p);
  }
  for (const m of manual) add(m.name, m.kind, { date: m.date, value: m.value, reps: m.reps, source: 'noté', clean: m.clean, id: m.id, note: m.note });

  const out: ExerciseRecord[] = [];
  for (const [k, g] of groups) {
    const pts = g.points.sort((a, b) => a.date.localeCompare(b.date) || (a.source === 'noté' ? 1 : -1));
    const progression: RecordPoint[] = [];
    let best: RecordPoint | null = null;
    const lower = g.kind === 'kg' && isAssisted(g.name);
    for (const p of pts) if (better(g.kind, p, best, lower)) { best = p; progression.push(p); }
    // un nom « noté » plus parlant (« Tractions ») l'emporte sur l'identifiant de séance
    const name = pts.find(p => p.source === 'noté') ? (manual.find(m => groupedKey(m.name, m.kind) === k)?.name ?? g.name) : g.name;
    if (best) out.push({ key: k, name, kind: g.kind, best, progression, times: pts.length, last: pts[pts.length - 1]!.date, since: new Set(pts.filter(p => p.date > best!.date).map(p => p.date)).size });
  }
  return out.sort((a, b) => b.best.date.localeCompare(a.best.date) || a.name.localeCompare(b.name));
}

export async function addManualRecord(r: { name: string; kind: RecordKind; value: number; reps?: number; date?: string; clean?: boolean; note?: string }): Promise<{ rec: ManualRecord; beat: RecordPoint | null; isRecord: boolean }> {
  const name = r.name.trim().slice(0, 60);
  if (!name) throw new Error('Nom de l\'exercice manquant');
  if (!['reps', 'kg', 'time', 'distance'].includes(r.kind)) throw new Error('Type de record inconnu');
  const value = Math.round(Number(r.value) * 100) / 100;
  if (!(value > 0) || value > 100_000) throw new Error('Valeur invalide');
  const date = r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= algToday() ? r.date : algToday();
  const { exerciseGroup } = await import('./sport-coach.js');
  const grp = exerciseGroup(name);
  const before = (await allRecords()).find(x => x.key === (grp == null ? `${recKey(name)}|${r.kind}` : `grp${grp}|${r.kind}`)) ?? null;
  const rec: ManualRecord = { id: randomBytes(5).toString('hex'), name, kind: r.kind, value, ...(r.kind === 'kg' && r.reps ? { reps: Math.round(r.reps) } : {}), date, ...(r.clean ? { clean: true } : {}), ...(r.note ? { note: r.note.trim().slice(0, 120) } : {}), at: new Date().toISOString() };
  const list = await listManual();
  list.push(rec);
  await kvSet(KEY, JSON.stringify(list.slice(-1000)));
  const isRecord = !before || better(r.kind, { date, value, reps: rec.reps, source: 'noté' }, before.best, r.kind === 'kg' && isAssisted(name));
  return { rec, beat: before?.best ?? null, isRecord };
}

export async function removeManualRecord(id: string): Promise<boolean> {
  const list = await listManual();
  const next = list.filter(x => x.id !== id);
  if (next.length === list.length) return false;
  await kvSet(KEY, JSON.stringify(next));
  return true;
}

const MEAL_RX = /\b(repas|mang[ée]s?|manger|d[üu]r[üu]m|kebab|tacos|pizza|burger|sandwich|salade|frites?|sauces?|samoura[iï]|poulet|riz|p[âa]tes|petit[- ]d[ée]j|d[ée]jeuner|d[îi]ner|go[ûu]ter|kcal|calories?)\b/i;
const SPORT_RX = /\b(tractions?|pompes?|gainage|planche|squat|d[ée]velopp[ée]|curl|dips|course|km|rameur|v[ée]lo|soulev[ée]|rowing|presse)\b/i;
export function looksLikeMeal(t: string): boolean { return MEAL_RX.test(t) && !SPORT_RX.test(t); }

// ── Outil du cerveau ──────────────────────────────────────────────────────────────────────────────────────────
export const mesRecordsTool = {
  name: 'mes_records',
  description: "RECORDS PERSONNELS de sport de Kouider (FORME). action='noter' quand il dit avoir fait un record ou une perf à retenir (« note record : 2 tractions au poids du corps », « 1 min 30 de gainage », « 100 kg au développé couché × 3 », « 5 km ») : name = exercice, kind = reps (répétitions au poids du corps) | kg (charge, reps = répétitions) | time (secondes) | distance (mètres), clean=true s'il dit « parfaitement / propre ». action='liste' : tous ses records (séances + notés) avec leur progression. action='exercice' : la progression d'un exercice (name). action='effacer' : id d'un record noté par erreur. Les records battus en séance sont déjà notés tout seuls. JAMAIS pour un REPAS / aliment (« dürum salade frites », « j'ai mangé… ») → outil forme action=meal_text.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['noter', 'liste', 'exercice', 'effacer'] },
      name:   { type: 'string', description: 'Exercice (« Tractions », « Gainage », « Développé couché »)' },
      kind:   { type: 'string', enum: ['reps', 'kg', 'time', 'distance'] },
      value:  { type: 'number', description: 'reps : nombre de répétitions ; kg : charge ; time : secondes ; distance : mètres' },
      reps:   { type: 'number', description: 'kind=kg : répétitions faites avec cette charge' },
      date:   { type: 'string', description: 'AAAA-MM-JJ, défaut aujourd\'hui' },
      clean:  { type: 'boolean', description: 'true = exécution parfaite / propre' },
      note:   { type: 'string' },
      id:     { type: 'string', description: 'effacer : id du record noté' },
    },
    required: ['action'],
  },
};

export async function mesRecords(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'liste');
  if (a === 'noter') {
    // 05/12 : replay du 04/12 — « Durum salade tomate oignon samurai… » noté en record « 19 min 46 s ». Un repas va au compteur calories.
    const said = `${String(input['name'] ?? '')} ${String(input['note'] ?? '')}`;
    if (looksLikeMeal(said)) {
      const txt = String(input['name'] ?? '').replace(/^repas\s*[-:–]\s*/i, '').trim() || said.trim();
      const r = await (await import('./forme.js')).formeTool({ action: 'meal_text', text: txt });
      return `ℹ️ Ce n'est pas un record de sport, c'est un REPAS → enregistré dans le compteur calories FORME (rien noté dans les records).\n\n${r}`;
    }
    const kind = String(input['kind'] ?? 'reps') as RecordKind;
    const r = await addManualRecord({ name: String(input['name'] ?? ''), kind, value: Number(input['value']), reps: input['reps'] != null ? Number(input['reps']) : undefined, date: input['date'] ? String(input['date']) : undefined, clean: input['clean'] === true, note: input['note'] ? String(input['note']) : undefined });
    const now = fmtPoint(kind, r.rec);
    if (!r.beat) return `🏆 Premier record noté : ${r.rec.name} — ${now}${r.rec.clean ? ' (propre)' : ''}. Il est dans FORME › Progrès › Mes records. (id ${r.rec.id})`;
    return r.isRecord
      ? `🏆 NOUVEAU RECORD : ${r.rec.name} — ${now} (avant : ${fmtPoint(kind, r.beat)} le ${frDate(r.beat.date)}). Noté dans FORME. (id ${r.rec.id})`
      : `✅ Noté : ${r.rec.name} — ${now}. Ton record reste ${fmtPoint(kind, r.beat)} (le ${frDate(r.beat.date)}). (id ${r.rec.id})`;
  }
  if (a === 'effacer') return (await removeManualRecord(String(input['id'] ?? ''))) ? '🗑️ Record effacé.' : 'Record introuvable (seuls les records notés à la main s\'effacent).';
  const all = await allRecords();
  if (a === 'exercice') {
    const k = recKey(String(input['name'] ?? ''));
    const { exerciseGroup } = await import('./sport-coach.js');
    const grp = exerciseGroup(String(input['name'] ?? ''));
    const hits = all.filter(r => (grp != null && r.key.startsWith(`grp${grp}|`)) || r.key.includes(k) || recKey(r.name).includes(k));
    if (!hits.length) return `Aucun record pour « ${String(input['name'] ?? '')} ».`;
    return hits.map(r => `🏆 ${r.name} (${r.kind === 'kg' ? 'charge' : r.kind === 'reps' ? 'poids du corps' : r.kind === 'time' ? 'temps' : 'distance'}) : ${fmtPoint(r.kind, r.best)} le ${frDate(r.best.date)}\nProgression : ${r.progression.map(p => `${frDate(p.date)} ${fmtPoint(r.kind, p)}${p.source === 'noté' ? ' ✍️' : ''}`).join(' → ')}`).join('\n\n');
  }
  if (!all.length) return 'Aucun record pour l\'instant.';
  return [`🏆 TES RECORDS (${all.length}) — séances + notés ✍️ :`, ...all.slice(0, 40).map(r => `• ${r.name} : ${fmtPoint(r.kind, r.best)} (${frDate(r.best.date)}${r.best.source === 'noté' ? ' ✍️' : ''})${r.progression.length > 1 ? ` · battu ${r.progression.length - 1} fois` : ''}`)].join('\n');
}
