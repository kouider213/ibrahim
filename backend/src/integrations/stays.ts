// 27/12 : réservations des BIENS à louer (calendrier du site). Le site décide de tout (dates libres, conflits, e-mail, agenda) :
// l'app et Dzaryx passent par la même porte, donc jamais deux clients sur les mêmes dates.
import { findListing, listingUrl, nameOf, norm } from './listings.js';
import { parseDay } from './owner-rentals.js';

export interface Stay {
  id: string; property_id: string; title: string; status: 'PENDING' | 'CONFIRMED' | 'BLOCKED' | 'REJECTED' | 'CANCELLED'; status_fr: string; from: string; to: string; length: string;
  total: number | null; total_txt: string | null; currency: string; name: string | null; phone: string | null; email: string | null; guests: number | null; notes: string | null; source: string; link: string | null; wa: string | null; created_at: string;
}
export interface StayReply { ok?: boolean; already?: boolean; stay?: Stay; emailed?: boolean; agenda?: boolean | null; error?: string; code?: string }

export async function staySite<T>(body?: Record<string, unknown>, property?: string): Promise<T> {
  const url = `${process.env['STAYS_SITE'] || 'https://fikconciergerie.com'}/api/immo-bookings${property ? `?property=${encodeURIComponent(property)}` : ''}`;
  if (!process.env['INTERNAL_API_TOKEN']) throw new Error('Le calendrier des logements passe par le serveur principal, pas par le secours. Rien n\'a été changé.');
  let r: Response;
  try {
    r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-internal-token': process.env['INTERNAL_API_TOKEN'] ?? '' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25_000) });
  } catch { throw new Error(body ? 'Le site n\'a pas répondu : regarde la liste avant de recommencer.' : 'Le site ne répond pas.'); }
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || `Le site a répondu ${r.status}`);
  return j;
}
export const listStays = async (property?: string): Promise<Stay[]> => (await staySite<{ stays: Stay[] }>(undefined, property)).stays ?? [];

const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 31 janvier + 1 mois = 28 février, comme sur le site. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number], first = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  first.setUTCDate(Math.min(day, new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate()));
  return first.toISOString().slice(0, 10);
}
export const todayOran = (t = Date.now()): string => new Date(t + 3_600_000).toISOString().slice(0, 10);
const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}${d.slice(0, 4) === todayOran().slice(0, 4) ? '' : `/${d.slice(0, 4)}`}`;
/** Trous libres entre les périodes prises, sur `days` jours. */
export function freeGaps(busy: Array<{ from: string; to: string }>, start: string, days = 90): Array<{ from: string; to: string }> {
  const end = add(start, days), out: Array<{ from: string; to: string }> = []; let cur = start;
  for (const b of busy.slice().sort((a, c) => a.from.localeCompare(c.from))) { if (b.from >= end) break; if (b.from > cur) out.push({ from: cur, to: b.from }); if (b.to > cur) cur = b.to; }
  if (cur < end) out.push({ from: cur, to: end });
  return out;
}
const HOLD = ['CONFIRMED', 'BLOCKED'];
const line = (s: Stay) => `${s.status === 'PENDING' ? '⏳' : s.status === 'BLOCKED' ? '⛔' : s.status === 'CONFIRMED' ? '✅' : '▫️'} ${s.title} — ${fr(s.from)} → ${fr(s.to)}${s.status === 'BLOCKED' ? ` · bloqué${s.notes ? ` (${s.notes})` : ''}` : ` · ${s.name ?? 'client'} · ${s.length}${s.total_txt ? ` · ${s.total_txt}` : ''} · ${s.status_fr}`}`;

/** La réservation dont il parle : numéro, client ou bien. Jamais au hasard s'il y en a plusieurs. */
export function pickStay(list: Stay[], q: { ref?: string; client?: string; property?: string; from?: string | null }, only: string[]): Stay | string {
  let l = list.filter(s => only.includes(s.status));
  if (q.ref) l = l.filter(s => s.id.startsWith(q.ref!.toLowerCase().replace(/[^0-9a-f-]/g, '') || '?'));
  if (q.client) { const w = norm(q.client).split(/\s+/).filter(Boolean); l = l.filter(s => w.every(x => norm(s.name).includes(x))); }
  if (q.property) l = l.filter(s => s.property_id === q.property);
  if (q.from) l = l.filter(s => s.from <= q.from! && s.to > q.from!);
  if (l.length === 1) return l[0]!;
  if (!l.length) return '❌ Je ne trouve pas cette réservation de logement. Rien n\'a été changé.';
  return `❓ Laquelle ?\n${l.slice(0, 8).map(s => `${line(s)} · n° ${s.id.slice(0, 8)}`).join('\n')}\nRien n'a été changé.`;
}
const after = (r: StayReply, yes: boolean) => `${r.emailed ? ' E-mail envoyé au client.' : ''}${yes && r.agenda === false ? ' ⚠️ Pas pu l\'écrire dans l\'agenda.' : yes && r.agenda ? ' C\'est dans l\'agenda.' : ''}${r.stay?.wa ? `\n💬 WhatsApp prêt à envoyer : ${r.stay.wa}` : ''}`;

export async function staysTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'list'), today = todayOran(), str = (k: string) => String(input[k] ?? '').trim();
  let prop: Record<string, unknown> | null = null;
  if (str('property')) { const f = await findListing('property', str('property')); if (typeof f === 'string') return f; prop = f; }
  const pid = prop ? String(prop['id']) : undefined, pname = prop ? nameOf('property', prop) : '';
  const from = str('from') ? parseDay(str('from'), today) : null;
  if (str('from') && !from) return '❌ Je n\'ai pas compris la date d\'arrivée. Rien n\'a été changé.';
  const n = (k: string) => { const x = Math.round(Number(input[k])); return x > 0 ? x : 0; };
  let to = str('to') ? parseDay(str('to'), from ?? today) : from && n('months') ? addMonths(from, n('months')) : from && n('nights') ? add(from, n('nights')) : null;
  if (str('to') && !to) return '❌ Je n\'ai pas compris la date de départ. Rien n\'a été changé.';
  if (from && to && to <= from && !/\d{4}/.test(str('to'))) to = `${Number(to.slice(0, 4)) + 1}${to.slice(4)}`;   // « du 28 décembre au 4 janvier »
  try {
    if (action === 'list' || action === 'free') {
      const all = (await listStays(pid)).filter(s => s.to > today), held = all.filter(s => HOLD.includes(s.status));
      if (from && to) {
        if (!prop) return '❓ Quel bien ? Dis-moi son nom ou son quartier.';
        const hit = held.filter(s => from < s.to && to! > s.from);
        return hit.length ? `❌ ${pname} n'est pas libre du ${fr(from)} au ${fr(to)} :\n${hit.map(line).join('\n')}` : `✅ ${pname} est libre du ${fr(from)} au ${fr(to)}.`;
      }
      const wait = all.filter(s => s.status === 'PENDING');
      if (!all.length) return `📅 Aucune réservation de logement à venir${prop ? ` pour ${pname}` : ''}.${prop ? ` Tout est libre. Calendrier : ${listingUrl('property', pid!)}#dates` : ''}`;
      const gaps = prop ? freeGaps(held, today) : [];
      return [wait.length ? `⏳ À décider :\n${wait.map(s => `${line(s)}${s.phone ? ` · ${s.phone}` : ''}`).join('\n')}` : '', held.length ? `📅 Pris :\n${held.map(line).join('\n')}` : '',
        prop ? `🟢 Libre (3 mois) : ${gaps.length ? gaps.map(g => `${fr(g.from)} → ${fr(g.to)}`).join(' ; ') : 'rien'}` : ''].filter(Boolean).join('\n\n');
    }
    if (action === 'add' || action === 'block') {
      if (!prop) return '❓ Quel bien ? Dis-moi son nom ou son quartier.';
      if (!from || !to) return '❌ Il me faut l\'arrivée et le départ (ou la durée). Rien n\'a été changé.';
      const total = input['total'] == null || input['total'] === '' ? undefined : Number(input['total']);
      const r = await staySite<StayReply>({ action, property_id: pid, from, to, name: str('client') || undefined, phone: str('phone') || undefined, notes: str('note') || undefined, currency: str('currency') || undefined, ...(total != null && total >= 0 ? { total } : {}), source: 'dzaryx' });
      return action === 'block' ? `⛔ ${pname} : du ${fr(from)} au ${fr(to)}, plus personne ne peut réserver sur le site.` : `✅ ${pname} réservé pour ${r.stay?.name} du ${fr(from)} au ${fr(to)}${r.stay?.total_txt ? ` · ${r.stay.total_txt}` : ''}. Dates prises sur le site.${after(r, true)}`;
    }
    if (!['accept', 'refuse', 'cancel'].includes(action)) return '❌ Action inconnue.';
    const s = pickStay((await listStays(pid)).filter(x => x.to > today), { ref: str('ref'), client: str('client'), property: pid, from }, action === 'cancel' ? ['CONFIRMED', 'BLOCKED', 'PENDING'] : ['PENDING']);
    if (typeof s === 'string') return s;
    const r = await staySite<StayReply>({ action, id: s.id });
    if (r.already) return `ℹ️ C'était déjà fait : ${line(r.stay ?? s)}`;
    if (action === 'accept') return `✅ Accepté : ${s.name}, ${s.title}, du ${fr(s.from)} au ${fr(s.to)}. Dates bloquées sur le site.${after(r, true)}`;
    return `${action === 'refuse' ? '❌ Refusé' : s.status === 'BLOCKED' ? '🟢 Débloqué' : '🗑️ Annulé'} : ${s.name ? `${s.name}, ` : ''}${s.title}, du ${fr(s.from)} au ${fr(s.to)}.${s.status === 'PENDING' ? '' : ' Dates de nouveau libres sur le site.'}${after(r, false)}`;
  } catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
}
