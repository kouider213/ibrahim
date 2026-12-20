// 01/12 Kouider : « oui pour les hors dispo, car Houari a déjà loué ces voitures mais pas avec moi, donc je gagne rien ».
// → Une voiture louée par le propriétaire en dehors de FIK est HORS DISPO sur ces dates :
//   jamais proposée, jamais « inactive », mais AUCUN euro dans le chiffre FIK (ce n'est pas une réservation).
// Stockage : app_kv « cars:hors_dispo » = [{ id, car_id, car_name, from, to, note }] (dates AAAA-MM-JJ, retour exclu comme partout).
import { kvGet, kvSet } from './app-store.js';

export interface HorsDispo { id: string; car_id: string; car_name: string; from: string; to: string; note?: string }
const KEY = 'cars:hors_dispo';

export async function listHorsDispo(): Promise<HorsDispo[]> {
  try { return JSON.parse((await kvGet(KEY)) ?? '[]') as HorsDispo[]; } catch { return []; }
}

/** Voitures bloquées sur au moins un jour de [start, end) — même règle que les réservations (le jour du retour ne compte pas). */
export async function blockedCarIds(start: string, end: string): Promise<Set<string>> {
  const e = end > start ? end : start;
  const list = await listHorsDispo();
  return new Set(list.filter(h => h.from < (e === start ? addDay(e) : e) && h.to > start).map(h => h.car_id));
}

function addDay(d: string): string { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); }

/** « 15/12 », « 15/12/2026 », « 2026-12-15 », « 3 janvier » → AAAA-MM-JJ (année suivante si la date est déjà passée de plus de 2 mois). */
export function parseDay(raw: string, today = new Date().toISOString().slice(0, 10)): string | null {
  const s = raw.trim().toLowerCase();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return s;
  const MOIS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
  let d: number, mo: number, y: number | undefined;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) { d = +m[1]!; mo = +m[2]!; y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : undefined; }
  else {
    const n = s.normalize('NFD').replace(/[̀-ͯ]/g, '').match(/^(\d{1,2})(?:er)?\s+([a-z]+)\.?(?:\s+(\d{4}))?$/);
    if (!n) return null;
    const i = MOIS.findIndex(p => n[2]!.startsWith(p));
    if (i < 0) return null;
    d = +n[1]!; mo = i + 1; y = n[3] ? +n[3] : undefined;
  }
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
  if (y === undefined) {
    y = +today.slice(0, 4);
    const cand = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (Date.parse(cand) < Date.parse(today) - 60 * 86_400_000) y++;
    else if (Date.parse(cand) > Date.parse(today) + 305 * 86_400_000) y--;   // début janvier : « 28/12 » = il y a quelques jours
  }
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export async function horsDispoTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'list');
  const today = new Date().toISOString().slice(0, 10);
  let list = await listHorsDispo();
  // les périodes finies disparaissent seules
  const kept = list.filter(h => h.to >= today);
  if (kept.length !== list.length) { list = kept; await kvSet(KEY, JSON.stringify(list)); }

  if (action === 'list') {
    if (!list.length) return 'Aucune voiture hors dispo (louée sans FIK) en ce moment.';
    return `🔴 Voitures hors dispo (louées sans toi, 0 € pour FIK) :\n` +
      list.sort((a, b) => a.from.localeCompare(b.from)).map((h, i) => `${i + 1}. ${h.car_name} — du ${fr(h.from)} au ${fr(h.to)}${h.note ? ` (${h.note})` : ''}`).join('\n');
  }

  if (action === 'remove') {
    const q = String(input['car'] ?? '').toLowerCase().trim();
    const n = Number(input['n'] ?? 0);
    const sorted = list.sort((a, b) => a.from.localeCompare(b.from));
    const target = n ? sorted[n - 1] : sorted.find(h => q && h.car_name.toLowerCase().includes(q));
    if (!target) return `❌ Je ne trouve pas cette période. ${list.length ? 'Dis « hors dispo » pour voir la liste numérotée.' : ''}`;
    await kvSet(KEY, JSON.stringify(list.filter(h => h.id !== target.id)));
    return `✅ ${target.car_name} n'est plus hors dispo du ${fr(target.from)} au ${fr(target.to)}.`;
  }

  if (action !== 'add') return '❌ Action inconnue (add, list, remove).';
  const from = parseDay(String(input['from'] ?? ''), today);
  const to = parseDay(String(input['to'] ?? ''), today);
  if (!from || !to) return '❌ Il me faut les deux dates (début et retour), ex. du 15/12 au 03/01.';
  if (to <= from) return `❌ La date de retour (${fr(to)}) doit être après le début (${fr(from)}).`;
  const q = String(input['car'] ?? '').trim();
  if (!q) return '❌ Quelle voiture ? (ou « toutes »)';
  const { supabase } = await import('./supabase.js');
  const { data: cars } = await supabase.from('cars').select('id, name');
  const all = (cars ?? []) as Array<{ id: string; name: string }>;
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let picked: typeof all;
  if (/^(toutes?|tout|all|toute la flotte)$/i.test(q)) picked = all;
  else {
    const words = q.split(/[,;]|\bet\b/).map(norm).filter(Boolean);
    picked = [];
    const unknown: string[] = [];
    for (const w of words) {
      const hits = all.filter(c => norm(c.name).includes(w) || w.includes(norm(c.name)));
      if (hits.length === 1) picked.push(hits[0]!);
      else if (hits.length > 1) return `❓ « ${w} » correspond à plusieurs voitures : ${hits.map(c => c.name).join(', ')}. Laquelle ?`;
      else unknown.push(w);
    }
    if (unknown.length) return `❌ Je ne trouve pas « ${unknown.join(', ')} » dans le parc. Voitures : ${all.map(c => c.name).join(', ')}.`;
  }
  const note = input['note'] ? String(input['note']).slice(0, 120) : 'louée par Houari, hors FIK';
  for (const c of picked) list.push({ id: `${c.id}:${from}:${Date.now()}`, car_id: c.id, car_name: c.name, from, to, note });
  await kvSet(KEY, JSON.stringify(list));
  return `✅ Hors dispo du ${fr(from)} au ${fr(to)} (retour le ${fr(to)}) : ${picked.map(c => c.name).join(', ')}.\n` +
    `Elles ne seront ni proposées ni signalées « sans réservation », et ne comptent pas dans ton chiffre FIK (0 € pour toi).`;
}
