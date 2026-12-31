// MEILLEURE PÉRIODE DE CONGÉ (31/12/2026) : le code regarde sa vraie semaine de travail, ses rendez-vous et les voitures à remettre ou à reprendre,
// puis classe les périodes. Le moins de jours de congé à poser d'abord, puis le moins de choses à déplacer. Rien n'est posé dans l'agenda sans son oui.
import { localNow } from './morning-routine.js';

export interface Jour { date: string; travail: boolean; prevu: string[] }
export interface Periode { du: string; au: string; poser: string[]; prevu: Array<{ date: string; quoi: string }> }
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const dit = (d: string) => `${JOURS[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${Number(d.slice(8)) === 1 ? '1er' : Number(d.slice(8))} ${MOIS[Number(d.slice(5, 7)) - 1]}`;

/** Les meilleures périodes de `n` jours, sans se chevaucher. À égalité : la plus proche. */
export function meilleures(l: Jour[], n: number, max = 3): Periode[] {
  const all: Array<Periode & { i: number }> = [];
  for (let i = 0; i + n <= l.length; i++) { const w = l.slice(i, i + n); all.push({ i, du: w[0]!.date, au: w[n - 1]!.date, poser: w.filter(x => x.travail).map(x => x.date), prevu: w.flatMap(x => x.prevu.map(quoi => ({ date: x.date, quoi }))) }); }
  const out: typeof all = [];
  for (const p of all.sort((a, b) => (a.poser.length * 2 + a.prevu.length) - (b.poser.length * 2 + b.prevu.length) || a.i - b.i)) if (out.length < max && out.every(o => Math.abs(o.i - p.i) >= n)) out.push(p);
  return out.map(({ i: _i, ...p }) => p);
}
/** Ce qui revient chaque semaine (travail, sport, repas, créneaux libres) n'est pas un empêchement. */
const ROUTINE = /^🟢|travail|magasin|s[ée]ance|salle|sport|manger|repas|r[ée]veil|dodo|coucher|agence fik|cong[ée]/i;
export async function jours(from: string, days: number): Promise<{ jours: Jour[]; agenda: boolean }> {
  const [R, G, S, H] = await Promise.all([import('./morning-routine.js'), import('./google-calendar.js'), import('./supabase.js'), import('./home-day.js')]), to = add(from, days);
  const [cfg, plans, evs, books] = await Promise.all([R.getRoutineConfig(), R.datePlans().catch(() => ({} as Record<string, import('./morning-routine.js').DayPlan>)), G.listAgendaRange(`${from}T00:00:00Z`, `${to}T00:00:00Z`, 250).catch(() => null),
    S.supabase.from('bookings').select('start_date, end_date, status').or(`and(start_date.gte.${from},start_date.lt.${to}),and(end_date.gte.${from},end_date.lt.${to})`).then(r => (r.data ?? []) as Array<{ start_date: string; end_date: string; status: string }>)]);
  const m = new Map<string, string[]>(), put = (d: string, t: string) => { if (!m.get(d)?.includes(t)) m.set(d, [...(m.get(d) ?? []), t]); };
  for (const e of evs ?? []) { const t = (e.summary ?? '').trim(), d = String(e.start?.dateTime ?? e.start?.date ?? '').slice(0, 10); if (t && d && !(e as { recurringEventId?: string }).recurringEventId && !ROUTINE.test(t)) put(d, G.neutralAgendaTitle(t).slice(0, 60)); }
  for (const b of books) if (!/REJECT|CANCEL|PENDING/i.test(b.status)) { if (b.start_date >= from) put(b.start_date.slice(0, 10), 'une voiture à remettre'); if (b.end_date < to) put(b.end_date.slice(0, 10), 'une voiture à reprendre'); }
  const out: Jour[] = [];
  for (let i = 0; i < days; i++) { const d = add(from, i), p = plans[d] ?? await R.effectiveDay(cfg, d); out.push({ date: d, travail: !!H.workStart(p?.next ?? '') || /travail|magasin/i.test((p?.next ?? '').replace(/[^,]*cong[ée][^,]*/gi, '')), prevu: m.get(d) ?? [] }); }
  return { jours: out, agenda: evs !== null };
}
export async function congeText(n: number, from = add(localNow().date, 7), days = 90): Promise<string> {
  const r = await jours(from, days), l = meilleures(r.jours, n);
  return `🏖️ ${n} jours d'affilée, dans les 3 mois qui viennent :\n\n${l.map((p, i) => `${i + 1}. Du ${dit(p.du)} au ${dit(p.au)}\n   ${p.poser.length ? `${p.poser.length} jour${p.poser.length > 1 ? 's' : ''} de congé à demander : ${p.poser.map(dit).join(', ')}` : 'aucun jour à demander'}${p.prevu.length ? `\n   À déplacer : ${p.prevu.slice(0, 4).map(x => `${x.quoi} (${dit(x.date)})`).join(', ')}` : '\n   Rien de prévu ces jours-là'}`).join('\n\n')}`
    + `${r.agenda ? '' : '\n\n⚠️ Je n’ai pas pu lire ton agenda : je me base seulement sur ta semaine de travail et tes locations.'}\n\nJe n'ai rien posé. Dis « pas de travail du … au … » quand ton patron a dit oui.`;
}
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, '\'').trim();
/** « quand je peux prendre congé ? », « meilleur moment pour prendre 5 jours » → nombre de jours. */
export function parseConge(raw: string): number | null {
  const t = flat(raw); if (t.length > 120 || !/\b(quand|meilleure?s?|quelle)\b/.test(t) || !/\b(conges?|jours? off|vacances)\b/.test(t) || !/\b(prendre|poser|partir|demander|periode|moment)\b/.test(t) || /\b(ecole|scolaire|houari|karim|client)\b/.test(t)) return null;
  const j = t.match(/\b(\d{1,2}) ?(?:jours?|j)\b/), s = t.match(/\b(une|deux|trois|1|2|3) semaines?\b/), n = j ? Number(j[1]) : s ? 7 * ({ une: 1, deux: 2, trois: 3 }[s[1]!] ?? Number(s[1])) : 4;
  return n >= 1 && n <= 30 ? n : null;
}
