// PLANNING HAUTE SAISON (01/12/2026, Kouider : « rajoute des fonctions qui nous seront utiles, 20 au total »).
// Constat : 3 réservations seulement en base pour nov-déc alors qu'il est presque plein dès le 15/12 → CA, Excel du mois
// et alertes « voiture sans location » faux. Tout part des VRAIES réservations (table bookings) + hors dispo (cars:hors_dispo).
//
//  1 Réservations oubliées   : chaque soir 21h, discussions WhatsApp/TikTok confirmées sans réservation → « je la crée ? » Oui/Non
//  2 Planning                : page PLANNING (voiture × jour) + GET /api/planning
//  3 Saisie rapide           : « Duster 18-25/12 Samir 0661… 35 € » → réservation créée (fr-commands → quickBooking)
//  4 Arrivées de la semaine  : dimanche 18h40, arrivées/retours des 7 jours à l'aéroport d'Oran + acompte + à préparer
//  5 Doubles réservations sur toute la saison     6 Trous à remplir (≥ 2 j libres entre deux locations)
//  7 Remplissage jour par jour + jours complets    8 Liste d'attente (client qui attend une voiture sur des dates)
//  9 Paiement de chaque location (payé / acompte / rien)  10 Enchaînements le même jour (retour + départ même voiture)
// 11 Jours chargés à l'aéroport (≥ 3 mouvements)  12 Prévision du chiffre et du bénéfice de la saison
// 13 Fiches incomplètes (téléphone, prix, prix proprio)  14 Planning par propriétaire (texte prêt à transférer)
// 15 Client déjà venu (saisie rapide + oubliées)  16 Hors dispo visibles dans le planning
// 17 « Qui a la Duster le 22/12 ? »                18 Voitures libres sur des dates, triées par bénéfice/jour (pour LUI, jamais au client)
// 19 Annulation → la liste d'attente est proposée tout de suite   20 Résumé du planning sur Telegram
//
// Règles : 1 jour = 24 h, le jour du retour ne compte jamais (rentalDays) ; jamais de dispo annoncée au client sans son oui
// (no-dispo-clients) → tout passe par des boutons qu'il touche ; locations au départ/retour de l'aéroport d'Oran.
import { isHeld } from './hold.js';
import { agencyOf, openAgencies } from './agencies-core.js';
import { supabase } from './supabase.js';
import { kvJson, kvPut, tg, ai, uid, jsonOf } from './ai-util.js';
import { computeBookingFinancials, paidOf, acompteOf, rentalDays } from './finance.js';
import { listHorsDispo, parseDay } from './owner-rentals.js';

export interface PCar { id: string; name: string; category?: string | null; available?: boolean | null; base_price?: number | null; resale_price?: number | null }
export interface PBook {
  id: string; car_id: string; client_name: string; client_phone?: string | null; start_date: string; end_date: string;
  status: string; payment_status?: string | null; final_price?: number | null; paid_amount?: number | null; nb_days?: number | null;
  client_price_per_day?: number | null; owner_price_per_day?: number | null; notes?: string | null; created_at?: string | null;
  rented_by?: string | null; discount_applied?: number | null; currency?: string | null;
}
export type PayState = 'payé' | 'acompte' | 'rien';
export interface Segment { id: string; client: string; phone: string | null; start: string; end: string; days: number; pay: PayState; due: number; acompte: number; conflict: boolean; held?: boolean; hors?: boolean; note?: string }
export interface CarRow { car: PCar; segments: Segment[]; bookedDays: number; gaps: Array<{ from: string; to: string; days: number }> }

const DEAD = /^(REJECTED|CANCELLED|CANCELED)$/i;
const d10 = (s: string) => String(s ?? '').slice(0, 10);
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const algiersToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const WD = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const wd = (d: string) => WD[new Date(`${d}T12:00:00Z`).getUTCDay()]!;
/** Jours occupés d'une location : [start, end) — le jour du retour est libre pour la suivante. */
const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start < b.end && b.start < a.end;
const marginPerDay = (c: PCar) => (Number(c.resale_price) || 0) - (Number(c.base_price) || 0);
const normPhone = (p?: string | null) => String(p ?? '').replace(/\D/g, '').replace(/^(00)?(33|213)/, '').replace(/^0/, '').slice(-9);

/** Période par défaut : la haute saison décembre-janvier (à partir d'aujourd'hui si on est déjà dedans). */
export function defaultPeriod(): { from: string; to: string } {
  const t = algiersToday();
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const start = m === 12 || m === 1 ? t : `${y}-12-01`;
  const endY = m === 1 ? y : y + 1;
  return { from: start > t ? start : t, to: `${endY}-02-01` };
}

export async function loadData(from: string, to: string): Promise<{ cars: PCar[]; books: PBook[] }> {
  const [{ data: cars }, { data: books }] = await Promise.all([
    supabase.from('cars').select('id, name, category, available, base_price, resale_price').order('name'),
    supabase.from('bookings').select('id, car_id, client_name, client_phone, start_date, end_date, status, payment_status, final_price, paid_amount, nb_days, client_price_per_day, owner_price_per_day, notes, created_at, rented_by, discount_applied, currency')
      .lt('start_date', to).gte('end_date', from),
  ]);
  return { cars: (cars ?? []) as PCar[], books: ((books ?? []) as PBook[]).filter(b => !DEAD.test(b.status ?? '')) };
}

function payState(b: PBook): PayState {
  const fp = Number(b.final_price) || 0, paid = paidOf(b);
  if (fp > 0 && paid >= fp) return 'payé';
  return paid > 0 ? 'acompte' : 'rien';
}

export interface Planning {
  from: string; to: string; days: string[]; rows: CarRow[];
  fill: Array<{ d: string; pct: number; busy: number; cars: number; moves: number }>;
  conflicts: Array<{ car: string; a: string; b: string; from: string; to: string }>;
  turnarounds: Array<{ d: string; car: string; out: string; in: string }>;
  heavyDays: Array<{ d: string; arrivals: string[]; returns: string[] }>;
  incomplete: Array<{ id: string; client: string; car: string; start: string; missing: string[] }>;
  forecast: { ca: number; profit: number; owners: number; due: number; bookings: number; missingPrice: number; byMonth: Array<{ m: string; ca: number; profit: number }> };
  waitlist: Wait[];
}

/** Le planning complet d'une période (une seule lecture de la base, tout le reste est calculé). */
export async function buildPlanning(from?: string, to?: string): Promise<Planning> {
  const p = defaultPeriod();
  from = from || p.from; to = to || p.to;
  const { cars, books } = await loadData(from, to);
  const hors = (await listHorsDispo()).filter(h => h.from < to! && h.to > from!);
  const days: string[] = [];
  for (let d = from; d < to && days.length < 120; d = addDays(d, 1)) days.push(d);
  const conflicts: Planning['conflicts'] = [];
  const rows: CarRow[] = cars.map(car => {
    const mine = books.filter(b => b.car_id === car.id).sort((a, b) => a.start_date.localeCompare(b.start_date));
    const segments: Segment[] = mine.map(b => {
      const start = d10(b.start_date), end = d10(b.end_date);
      const fp = Number(b.final_price) || 0;
      return { id: b.id, client: b.client_name, phone: b.client_phone ?? null, start, end, days: rentalDays(start, end, b.nb_days), pay: payState(b), due: Math.max(0, fp - paidOf(b)), acompte: acompteOf(b), conflict: false, held: isHeld(b) || /completed/i.test(b.status ?? '') };
    });
    for (let i = 0; i < segments.length; i++) for (let j = i + 1; j < segments.length; j++) {
      const a = segments[i]!, b = segments[j]!;
      if (overlaps(a, b) && a.held && b.held) {   // sans acompte, la voiture n'est pas bloquée : pas un conflit
        a.conflict = b.conflict = true;
        conflicts.push({ car: car.name, a: a.client, b: b.client, from: a.start > b.start ? a.start : b.start, to: a.end < b.end ? a.end : b.end });
      }
    }
    for (const h of hors.filter(h => h.car_id === car.id)) segments.push({ id: `hors:${h.id}`, client: 'Hors dispo (loué par le propriétaire)', phone: null, start: h.from, end: h.to, days: rentalDays(h.from, h.to), pay: 'payé', due: 0, acompte: 0, conflict: false, hors: true, note: h.note });
    segments.sort((a, b) => a.start.localeCompare(b.start));
    const busy = (d: string) => segments.some(s => s.start <= d && d < s.end);
    const bookedDays = days.filter(busy).length;
    // trous : ≥ 2 jours libres de suite (entre deux locations, ou avant/après) dans la période — la voiture doit être en service
    const gaps: CarRow['gaps'] = [];
    if (car.available !== false) {
      let run: string[] = [];
      const flush = () => { if (run.length >= 2) gaps.push({ from: run[0]!, to: addDays(run[run.length - 1]!, 1), days: run.length }); run = []; };
      for (const d of days) { if (busy(d)) flush(); else run.push(d); }
      flush();
    }
    return { car, segments, bookedDays, gaps };
  });
  const live = rows.filter(r => r.car.available !== false);
  const fill = days.map(d => {
    const busy = live.filter(r => r.segments.some(s => s.start <= d && d < s.end)).length;
    const moves = books.filter(b => d10(b.start_date) === d || d10(b.end_date) === d).length;
    return { d, pct: live.length ? Math.round(busy / live.length * 100) : 0, busy, cars: live.length, moves };
  });
  const turnarounds: Planning['turnarounds'] = [];
  for (const r of rows) for (const s of r.segments) {
    if (s.hors) continue;
    const next = r.segments.find(x => !x.hors && x.id !== s.id && x.start === s.end);
    if (next && s.end >= from && s.end < to) turnarounds.push({ d: s.end, car: r.car.name, out: s.client, in: next.client });
  }
  const heavyDays = days.map(d => ({
    d,
    arrivals: books.filter(b => d10(b.start_date) === d).map(b => `${b.client_name} (${cars.find(c => c.id === b.car_id)?.name ?? '?'})`),
    returns: books.filter(b => d10(b.end_date) === d).map(b => `${b.client_name} (${cars.find(c => c.id === b.car_id)?.name ?? '?'})`),
  })).filter(x => x.arrivals.length + x.returns.length >= 3);
  const incomplete = books.filter(b => d10(b.start_date) >= algiersToday()).map(b => {
    const missing: string[] = [];
    if (!String(b.client_phone ?? '').replace(/\D/g, '')) missing.push('téléphone');
    if (!(Number(b.final_price) > 0) && !(Number(b.client_price_per_day) > 0)) missing.push('prix client');
    if (!(Number(b.owner_price_per_day) > 0)) missing.push('prix propriétaire');
    return { id: b.id, client: b.client_name, car: cars.find(c => c.id === b.car_id)?.name ?? '?', start: d10(b.start_date), missing };
  }).filter(x => x.missing.length);
  // prévision : locations qui COMMENCENT dans la période (comme le CA du mois), en euros
  const byMonth = new Map<string, { ca: number; profit: number }>();
  let ca = 0, profit = 0, owners = 0, due = 0, missingPrice = 0, n = 0;
  for (const b of books.filter(b => d10(b.start_date) >= from! && d10(b.start_date) < to! && String(b.currency ?? 'EUR').toUpperCase() !== 'DZD')) {
    const f = computeBookingFinancials({ ...b, final_price: b.final_price ?? null, client_price_per_day: b.client_price_per_day ?? null, owner_price_per_day: b.owner_price_per_day ?? null });
    n++;
    const c = f.final_price ?? 0;
    if (!c) missingPrice++;
    ca += c; profit += f.fik_margin ?? 0; owners += f.owner_total ?? 0; due += Math.max(0, c - paidOf(b));
    const m = d10(b.start_date).slice(0, 7);
    const cur = byMonth.get(m) ?? { ca: 0, profit: 0 };
    cur.ca += c; cur.profit += f.fik_margin ?? 0; byMonth.set(m, cur);
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    from, to, days, rows, fill, conflicts, turnarounds, heavyDays, incomplete,
    forecast: { ca: r2(ca), profit: r2(profit), owners: r2(owners), due: r2(due), bookings: n, missingPrice, byMonth: [...byMonth].sort().map(([m, v]) => ({ m, ca: r2(v.ca), profit: r2(v.profit) })) },
    waitlist: await listWait(),
  };
}

// ── 18 : voitures libres sur des dates (pour Kouider) ──────────────────────────
export async function freeCars(start: string, end: string): Promise<Array<{ car: PCar; margin: number }>> {
  const { cars, books } = await loadData(start, end);
  const hors = await listHorsDispo(), { inAssociateContext } = await import('../auth/associate.js');
  const busy = inAssociateContext() ? await (await import('./supabase.js')).busyCarIdsAll(start, end) : new Set<string>();
  return cars
    .filter(c => !busy.has(c.id))
    .filter(c => c.available !== false)
    .filter(c => !books.some(b => b.car_id === c.id && (isHeld(b) || /completed/i.test(b.status ?? '')) && overlaps({ start: d10(b.start_date), end: d10(b.end_date) }, { start, end })))
    .filter(c => !hors.some(h => h.car_id === c.id && overlaps({ start: h.from, end: h.to }, { start, end })))
    .map(car => ({ car, margin: marginPerDay(car) }))
    .sort((a, b) => b.margin - a.margin);
}

// ── 17 : qui a la voiture X le jour D ──────────────────────────────────────────
export async function whoHas(carName: string, day: string): Promise<string> {
  const { findCar } = await import('./expenses.js');
  const m = await findCar(carName);
  const list = !m ? [] : Array.isArray(m) ? m : [m];
  if (!list.length) return `❌ Voiture « ${carName} » introuvable.`;
  const { books } = await loadData(day, addDays(day, 1));
  const hors = await listHorsDispo();
  return list.map(c => {
    const b = books.find(x => x.car_id === c.id && d10(x.start_date) <= day && day < d10(x.end_date));
    const h = hors.find(x => x.car_id === c.id && x.from <= day && day < x.to);
    const back = books.find(x => x.car_id === c.id && d10(x.end_date) === day);
    if (b) return `🚗 ${c.name} le ${dm(day)} : ${b.client_name}${b.client_phone ? ` (${b.client_phone})` : ''}, du ${dm(d10(b.start_date))} au ${dm(d10(b.end_date))}.`;
    if (h) return `🚗 ${c.name} le ${dm(day)} : hors dispo, louée par le propriétaire (${dm(h.from)} → ${dm(h.to)}).`;
    return `🚗 ${c.name} le ${dm(day)} : libre${back ? ` (${back.client_name} la rend ce jour-là)` : ''}.`;
  }).join('\n');
}

// ── 8 + 19 : liste d'attente ───────────────────────────────────────────────────
export interface Wait { id: string; name: string; phone?: string; from: string; to: string; want?: string; at: string; notified?: string }
const WAIT_KEY = 'planning:attente';
export async function listWait(): Promise<Wait[]> {
  const t = algiersToday();
  const { inAssociateContext } = await import('../auth/associate.js'), { isPersonal } = await import('./team-fik.js'), { mentionsHiddenCar } = await import('./supabase.js');
  return (await kvJson<Wait[]>(WAIT_KEY, [])).filter(w => w.to > t && (!inAssociateContext() || (!isPersonal(JSON.stringify(w)) && !mentionsHiddenCar(JSON.stringify(w)))));
}
async function saveWait(l: Wait[]): Promise<void> { await kvPut(WAIT_KEY, l.slice(-100)); }

/** Voitures qui conviennent à une attente (catégorie ou nom demandé, sinon n'importe laquelle). */
function fits(car: PCar, want?: string): boolean {
  if (!want) return true;
  const w = want.toLowerCase();
  return car.name.toLowerCase().includes(w) || String(car.category ?? '').toLowerCase().includes(w) || w.includes(String(car.category ?? '#').toLowerCase());
}

/** Toutes les 30 min : une voiture qui convient est libre sur les dates d'une attente → bouton pour lui (jamais envoyé seul). */
export async function jobWaitlist(): Promise<string> {
  const list = await kvJson<Wait[]>(WAIT_KEY, []);
  const t = algiersToday();
  let n = 0;
  for (const w of list) {
    if (w.to <= t || w.from < t) continue;
    const free = (await freeCars(w.from, w.to)).filter(x => fits(x.car, w.want));
    const key = free.map(x => x.car.id).sort().join(',');
    if (!free.length) { if (w.notified) w.notified = ''; continue; }
    if (w.notified === key) continue;
    w.notified = key; n++;
    const best = free[0]!.car;
    const { createDecision } = await import('./conscience.js');
    const msg = `Bonjour ${w.name.split(' ')[0]}, bonne nouvelle : une ${best.name} peut se libérer pour vos dates du ${dm(w.from)} au ${dm(w.to)}. Vous êtes toujours intéressé(e) ? Je vous la garde dès votre confirmation.`;
    await createDecision(`⏳ Liste d'attente : ${w.name} attendait une voiture du ${dm(w.from)} au ${dm(w.to)}${w.want ? ` (${w.want})` : ''}. Libre maintenant : ${free.slice(0, 4).map(x => x.car.name).join(', ')}.`, [
      ...(w.phone ? [{ label: `Prévenir ${w.name.split(' ')[0]} (${best.name})`, tool: 'whatsapp_web', input: { action: 'send', chat: w.phone, text: msg } }] : []),
      { label: 'Retirer de la liste', tool: 'planning', input: { action: 'attente_retirer', id: w.id } },
      { label: 'Plus tard', say: 'OK, je le garde dans la liste d\'attente.' },
    ]);
  }
  await saveWait(list.filter(w => w.to > t));
  return `${n} attente(s) proposée(s)`;
}

// ── 3 + 15 : saisie rapide « Duster 18-25/12 Samir 0661… 35 € » ────────────────
const MOIS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
export interface Quick { car: string; start: string; end: string; name: string; phone?: string; ppd?: number; total?: number; currency: 'EUR' | 'DZD' }

/** Lit un message de saisie rapide. null = ce n'est pas une saisie rapide (le cerveau normal répond). */
export function parseQuick(raw: string, today = algiersToday()): Quick | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (s.length > 160 || /\?|\b(combien|est-ce|libre|dispo|qui a)\b/i.test(s)) return null;
  const norm = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // dates : « 18-25/12 », « 18/12-25/12 », « du 18 au 25/12 », « 28/12 au 3/01 », « 18 au 25 decembre »
  const re = /(?:du )?(\d{1,2})(?:[/.](\d{1,2}))?(?:[/.]\d{2,4})?\s*(?:-|au|a|→|>)\s*(\d{1,2})(?:[/.](\d{1,2})(?:[/.]\d{2,4})?|\s+([a-z]{3,9}))/;
  const m = norm.match(re);
  if (!m) return null;
  const m2 = m[4] ? Number(m[4]) : m[5] ? MOIS.findIndex(p => m[5]!.startsWith(p)) + 1 : 0;
  if (!m2) return null;
  const m1 = m[2] ? Number(m[2]) : m2;
  const y0 = Number(today.slice(0, 4));
  const iso = (y: number, mo: number, d: number) => `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let start = iso(y0, m1, Number(m[1])), end = iso(y0, m2, Number(m[3]));
  if (start < addDays(today, -60)) { start = iso(y0 + 1, m1, Number(m[1])); end = iso(y0 + 1, m2, Number(m[3])); }
  // Début janvier, « 28/12-4/01 » sans année = les vacances en cours, pas dans un an. Une année écrite gagne toujours.
  else if (start > addDays(today, 305)) { start = iso(y0 - 1, m1, Number(m[1])); end = iso(y0 - 1, m2, Number(m[3])); }
  const yr = (t?: string) => (t ? (t.length === 2 ? 2000 + Number(t) : Number(t)) : 0);
  const ys = yr(m[0].match(/^(?:du )?\d{1,2}[/.]\d{1,2}[/.](\d{4}|\d{2})(?!\d)/)?.[1]), ye = yr(m[0].match(/\d{1,2}[/.]\d{1,2}[/.](\d{4}|\d{2})$/)?.[1]);
  if (ys) { start = iso(ys, m1, Number(m[1])); end = iso(ye || ys, m2, Number(m[3])); }
  else if (ye) { end = iso(ye, m2, Number(m[3])); start = iso(ye, m1, Number(m[1])); if (start >= end) start = iso(ye - 1, m1, Number(m[1])); }
  if (end <= start) end = iso(Number(end.slice(0, 4)) + 1, m2, Number(m[3]));
  if (!parseDay(start) || !parseDay(end) || end <= start) return null;
  const before = s.slice(0, norm.indexOf(m[0])).trim();
  const after = s.slice(norm.indexOf(m[0]) + m[0].length).trim();
  if (!before || before.split(' ').length > 3) return null;               // la voiture vient en premier : « Duster », « Clio 5 »
  // le prix d'abord (« 35 € », « 45€ », « 4000 DA », sinon un nombre de 2-3 chiffres en dernier), puis le téléphone dans ce qui reste
  const priceM = after.match(/(\d+(?:[.,]\d+)?)\s*(€|euros?|eur|da|dzd)(?=[\s.,!;]|$)/i) ?? after.match(/(?:^|\s)(\d{2,3})\s*$/);
  if (!priceM) return null;                                              // sans prix : on laisse le cerveau demander
  const price = Number(priceM[1]!.replace(',', '.'));
  const currency: 'EUR' | 'DZD' = /da|dzd/i.test(priceM[2] ?? '') ? 'DZD' : 'EUR';
  const rest = after.replace(priceM[0], ' ');
  const phoneM = rest.match(/(\+?\d[\d .]{7,16}\d)/);
  const total = /total|tout compris|en tout/i.test(after) || (currency === 'EUR' ? price > 400 : price > 40000);
  let name = rest.replace(phoneM?.[0] ?? '§', ' ').replace(/\b(total|tout compris|en tout|par jour|le jour|la journee|la journée)\b|\/j\b/gi, ' ').replace(/[,;:·-]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 40 || /\d{3,}/.test(name)) return null;
  name = name.replace(/\b\w/g, c => c.toUpperCase());
  return { car: before, start, end, name, phone: phoneM?.[1]?.replace(/[ .]/g, ''), currency, ...(total ? { total: price } : { ppd: price }) };
}

/** Clients déjà venus (même téléphone, sinon même nom) → « déjà venu 2 fois ». */
export async function pastVisits(name: string, phone?: string | null): Promise<number> {
  const { data } = await supabase.from('bookings').select('client_name, client_phone, status').lt('end_date', algiersToday());
  const p = normPhone(phone);
  const n = name.trim().toLowerCase();
  return ((data ?? []) as Array<{ client_name: string; client_phone: string | null; status: string }>)
    .filter(b => !DEAD.test(b.status ?? '') && (p ? normPhone(b.client_phone) === p : String(b.client_name ?? '').trim().toLowerCase() === n)).length;
}

export async function quickBooking(raw: string, sessionId?: string): Promise<string | null> {
  const q = parseQuick(raw);
  if (!q) return null;
  const { findCar } = await import('./expenses.js');
  const car = await findCar(q.car);
  if (!car) return null;                                                 // 1er mot qui n'est pas une voiture → pas une saisie rapide
  if (Array.isArray(car)) return `❓ « ${q.car} » = ${car.map(c => c.name).join(', ')}. Laquelle ? Réécris la ligne avec le nom exact (rien n'est créé).`;
  const days = rentalDays(q.start, q.end);
  const input: Record<string, unknown> = {
    car_id: car.id, client_name: q.name, start_date: q.start, end_date: q.end, status: 'CONFIRMED', currency: q.currency,
    ...(q.phone ? { client_phone: q.phone } : {}),
    ...(q.ppd ? { client_price_per_day: q.ppd, final_price: Math.round(q.ppd * days * 100) / 100 } : { final_price: q.total }),
    notes: 'Saisie rapide (Telegram)',
  };
  const { executeTool } = await import('./tool-executor.js');
  const out = await executeTool('create_booking', input, sessionId);
  if (/^❌/.test(out.trim())) return out;
  const visits = await pastVisits(q.name, q.phone).catch(() => 0);
  const total = q.ppd ? Math.round(q.ppd * days * 100) / 100 : q.total!;
  const cur = q.currency === 'DZD' ? 'DA' : '€';
  return `✅ Réservation créée : ${car.name}, ${q.name}${q.phone ? ` (${q.phone})` : ''}, du ${dm(q.start)} au ${dm(q.end)} = ${days} j, ${total} ${cur}${q.ppd ? ` (${q.ppd} ${cur}/j)` : ''}.`
    + (visits ? `\n⭐ Client déjà venu ${visits} fois.` : '')
    + (/⚠️/.test(out) ? `\n${out.split('\n').filter(l => /⚠️/.test(l)).join('\n')}` : '');
}

// ── 1 + 15 : réservations oubliées (discussions confirmées sans réservation) ──
interface Found { confirmed: boolean; car?: string; start?: string; end?: string; name?: string; price_per_day?: number; total?: number }
const ASKED_KEY = 'planning:oubliees';

export async function jobForgotten(maxChats = 12): Promise<string> {
  const { listWaDemandes } = await import('./wa-demandes.js');
  const recent = Date.now() - 10 * 86_400_000;
  const all: Array<{ ch: 'whatsapp' | 'tiktok'; chat: string; phone?: string; updated_at: string; status: string }> = [];
  for (const ch of ['whatsapp', 'tiktok'] as const) {
    for (const d of await listWaDemandes(ch).catch(() => [])) {
      // Ouvrir une discussion la marque « lue » chez le client : on ne lit QUE celles où on a déjà répondu après son dernier
      // message (rien de non lu à cacher à Kouider).
      const answered = !!d.replied_at && d.replied_at >= d.updated_at;
      if (answered && Date.parse(d.updated_at) > recent && !/perdu|refus|sans suite/i.test(d.status)) all.push({ ch, chat: d.chat, phone: d.phone, updated_at: d.updated_at, status: d.status });
    }
  }
  if (!all.length) return 'aucune discussion récente';
  const asked = await kvJson<string[]>(ASKED_KEY, []);
  const { books } = await loadData(addDays(algiersToday(), -30), addDays(algiersToday(), 365));
  let proposed = 0, read = 0;
  for (const d of all.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, maxChats)) {
    let convo = '';
    try {
      if (d.ch === 'whatsapp') {
        const msgs = await (await import('./whatsapp-web.js')).readWaChat(d.chat, 25);
        convo = (msgs ?? []).map(m => `${m.me ? 'FIK' : 'CLIENT'} : ${m.text}`).join('\n');
      } else {
        const msgs = await (await import('./tiktok-web.js')).readTtChat(d.chat);
        convo = (msgs ?? []).slice(-25).map(m => `${m.me ? 'FIK' : 'CLIENT'} : ${m.text}`).join('\n');
      }
    } catch { /* PC cloud indisponible : on passe */ }
    if (convo.length < 40) continue;
    read++;
    const out = await ai(`Discussion ${d.ch} entre l'agence de location FIK (Oran) et un client. Aujourd'hui = ${algiersToday()}.\n${convo.slice(-4000)}\n\n`
      + `La location est-elle CONFIRMÉE par les deux côtés (voiture + dates fixées, client d'accord, pas juste une demande de prix) ? `
      + `Réponds UNIQUEMENT en JSON : {"confirmed":true|false,"car":"nom de la voiture","start":"AAAA-MM-JJ","end":"AAAA-MM-JJ","name":"prénom/nom du client si dit","price_per_day":nombre|null,"total":nombre|null}. `
      + `Dans le doute → confirmed:false. N'invente aucune date ni prix.`, { max: 300 }).catch(() => '');
    const f = jsonOf<Found>(out);
    if (!f?.confirmed || !f.start || !f.end || !/^\d{4}-\d{2}-\d{2}$/.test(f.start) || !/^\d{4}-\d{2}-\d{2}$/.test(f.end) || f.end <= f.start) continue;
    const key = `${d.chat}:${f.start}:${f.end}`;
    if (asked.includes(key)) continue;
    const p = normPhone(d.phone ?? d.chat);
    const nm = (f.name ?? '').trim().toLowerCase();
    const exists = books.some(b => overlaps({ start: d10(b.start_date), end: d10(b.end_date) }, { start: f.start!, end: f.end! })
      && ((p && normPhone(b.client_phone) === p) || (nm && String(b.client_name).toLowerCase().includes(nm.split(' ')[0]!))));
    if (exists) continue;
    asked.push(key); proposed++;
    const { findCar } = await import('./expenses.js');
    const car = f.car ? await findCar(f.car).catch(() => null) : null;
    const carOk = car && !Array.isArray(car) ? car : null;
    const name = f.name?.trim() || d.chat;
    const visits = await pastVisits(name, d.phone).catch(() => 0);
    const days = rentalDays(f.start, f.end);
    const final = f.total ?? (f.price_per_day ? f.price_per_day * days : undefined);
    const input: Record<string, unknown> = {
      ...(carOk ? { car_id: carOk.id } : { car_name: f.car ?? '' }), client_name: name, start_date: f.start, end_date: f.end, status: 'CONFIRMED',
      ...(d.phone ? { client_phone: d.phone } : /^\+?\d[\d\s]{7,}$/.test(d.chat) ? { client_phone: d.chat.replace(/\s/g, '') } : {}),
      ...(f.price_per_day ? { client_price_per_day: f.price_per_day } : {}), ...(final ? { final_price: final } : {}),
      notes: `Réservation retrouvée dans ${d.ch === 'whatsapp' ? 'WhatsApp' : 'TikTok'}`,
    };
    const { createDecision } = await import('./conscience.js');
    await createDecision(`📝 Réservation oubliée ? ${name} (${d.ch === 'whatsapp' ? 'WhatsApp' : 'TikTok'}) a confirmé la ${carOk?.name ?? f.car ?? 'voiture ?'} du ${dm(f.start)} au ${dm(f.end)} (${days} j${final ? `, ${final} €` : ''}), mais rien n'est enregistré.${visits ? ` ⭐ Déjà venu ${visits} fois.` : ''}${!carOk ? ' ⚠️ Voiture à préciser.' : ''} Je la crée ?`, [
      ...(carOk || f.car ? [{ label: 'Oui, crée-la', tool: 'create_booking', input }] : []),
      { label: 'Non, pas confirmée', say: 'OK, je ne crée rien.' },
    ]);
  }
  await kvPut(ASKED_KEY, asked.slice(-300));
  return `${read} discussion(s) lue(s), ${proposed} réservation(s) proposée(s)`;
}

// ── 4 + 9 + 10 + 11 + 13 : arrivées de la semaine (dimanche soir) ─────────────
export async function weekText(start = algiersToday(), n = 7): Promise<string> {
  const end = addDays(start, n);
  const p = await buildPlanning(start, end);
  const { books, cars } = await loadData(start, end);
  const name = (id: string) => `${cars.find(c => c.id === id)?.name ?? '?'}${agencyOf(id) ? ` (${agencyOf(id)!.city})` : ''}`;
  const lines: string[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) {
    const arr = books.filter(b => d10(b.start_date) === d);
    const ret = books.filter(b => d10(b.end_date) === d);
    if (!arr.length && !ret.length) continue;
    lines.push(`\n📅 ${wd(d)} ${dm(d)}`);
    for (const b of arr) {
      const ps = payState(b), fp = Number(b.final_price) || 0;
      const pay = ps === 'payé' ? '✅ payé' : ps === 'acompte' ? `🟡 acompte reçu, reste ${Math.round(fp - paidOf(b))} €` : `🔴 aucun acompte (${acompteOf(b)} € attendus)`;
      lines.push(`  🛬 ${b.client_name} → ${name(b.car_id)}${b.client_phone ? ` · ${b.client_phone}` : ''} · ${pay}`);
    }
    for (const b of ret) lines.push(`  🔁 ${b.client_name} rend la ${name(b.car_id)}`);
    for (const t of p.turnarounds.filter(t => t.d === d)) lines.push(`  ⚡ ${t.car} : rendue par ${t.out} et reprise par ${t.in} le même jour → lavage + plein vite`);
  }
  if (!lines.length) return `🗓️ Semaine du ${dm(start)} : aucune arrivée ni retour enregistré.\n⚠️ Si tu as des clients cette semaine, ils ne sont pas dans Dzaryx : écris-les en une ligne (« Duster 18-25/12 Samir 0661… 35 € »).`;
  const heavy = p.heavyDays.map(h => `${wd(h.d)} ${dm(h.d)} (${h.arrivals.length + h.returns.length} passages)`);
  const inc = p.incomplete.filter(i => i.start < end);
  return `🗓️ Arrivées et retours de la semaine${openAgencies().length ? '' : ' (aéroport d\'Oran)'}${lines.join('\n')}`
    + (heavy.length ? `\n\n🧳 Jours chargés : ${heavy.join(', ')} → prévois de l'aide.` : '')
    + (p.conflicts.length ? `\n\n🚨 Doubles réservations : ${p.conflicts.map(c => `${c.car} (${c.a} / ${c.b})`).join(' ; ')}` : '')
    + (inc.length ? `\n\n✏️ À compléter : ${inc.map(i => `${i.client} (${i.missing.join(', ')})`).join(' ; ')}` : '');
}

export async function jobWeekArrivals(): Promise<string> {
  const t = await weekText(addDays(algiersToday(), 1));
  if (/aucune arrivée ni retour/.test(t) && await import('./rentals-quiet.js').then(m => m.rentalsQuiet()).catch(() => false)) return 'rien de noté : voulu, pas de message';   // 20/12, c'est son choix
  await tg(t);
  return 'envoyé';
}

// ── 5 : doubles réservations sur toute la saison (le plan B ne regarde que 3 jours) ──
export async function jobConflicts(): Promise<string> {
  const p = await buildPlanning();
  const warned = await kvJson<string[]>('planning:conflicts', []);
  const fresh = p.conflicts.filter(c => !warned.includes(`${c.car}:${c.a}:${c.b}:${c.from}`));
  if (fresh.length) {
    await tg(`🚨 Double réservation dans le planning :\n${fresh.map(c => `• ${c.car} : ${c.a} et ${c.b} se chevauchent du ${dm(c.from)} au ${dm(c.to)}`).join('\n')}\nOuvre PLANNING dans l'app pour déplacer l'un des deux.`);
    await kvPut('planning:conflicts', [...warned, ...fresh.map(c => `${c.car}:${c.a}:${c.b}:${c.from}`)].slice(-200));
  }
  return `${fresh.length} nouveau(x) conflit(s)`;
}

// ── 14 : planning d'un propriétaire (texte prêt à lui transférer) ──────────────
export async function ownerText(owner?: string): Promise<string> {
  const p = await buildPlanning();
  const { carOwners } = await import('./fik-split.js');
  const map = await carOwners().catch(() => new Map<string, { name: string }>());
  const groups = new Map<string, string[]>();
  for (const r of p.rows) {
    const o = map.get(r.car.id)?.name ?? 'Houari';
    if (owner && !o.toLowerCase().includes(owner.toLowerCase())) continue;
    const segs = r.segments.filter(s => !s.hors);
    if (!segs.length) continue;
    const l = groups.get(o) ?? [];
    l.push(`${r.car.name} :\n${segs.map(s => `  • du ${dm(s.start)} au ${dm(s.end)} (${s.days} j)`).join('\n')}`);
    groups.set(o, l);
  }
  if (!groups.size) return owner ? `Aucune location enregistrée pour ${owner} sur la saison.` : 'Aucune location enregistrée sur la saison.';
  return [...groups].map(([o, l]) => `📋 Planning FIK pour ${o} (${dm(p.from)} → ${dm(p.to)}) :\n${l.join('\n')}`).join('\n\n');
}

// ── 20 : résumé texte du planning ──────────────────────────────────────────────
export async function summaryText(from?: string, to?: string): Promise<string> {
  const p = await buildPlanning(from, to);
  const avg = p.fill.length ? Math.round(p.fill.reduce((s, x) => s + x.pct, 0) / p.fill.length) : 0;
  const full = p.fill.filter(f => f.pct >= 100);
  const lines = p.rows.filter(r => r.segments.length).map(r => `🚗 ${r.car.name} : ${r.segments.map(s => s.hors ? `[hors dispo ${dm(s.start)}→${dm(s.end)}]` : `${s.client.split(' ')[0]} ${dm(s.start)}→${dm(s.end)}${s.conflict ? ' 🚨' : ''}`).join(' · ')}`);
  const gaps = p.rows.flatMap(r => r.gaps.filter(g => g.days >= 3).map(g => `${r.car.name} ${dm(g.from)}→${dm(g.to)} (${g.days} j)`)).slice(0, 10);
  const f = p.forecast;
  return `🗓️ Planning du ${dm(p.from)} au ${dm(p.to)} — remplissage moyen ${avg} %${full.length ? `, complet ${full.length} jour(s) (${full.slice(0, 6).map(x => dm(x.d)).join(', ')}${full.length > 6 ? '…' : ''})` : ''}\n`
    + (lines.length ? lines.join('\n') : '⚠️ Aucune location enregistrée sur la période : si tu as déjà des clients, écris chacun en une ligne (« Duster 18-25/12 Samir 0661… 35 € ») pour que le planning et le chiffre soient justes.')
    + `\n\n💶 Prévision (${f.bookings} location(s) qui commencent sur la période) : ${f.ca} € de chiffre, ${f.profit} € de bénéfice FIK, ${f.due} € encore à encaisser${f.missingPrice ? ` (⚠️ ${f.missingPrice} sans prix)` : ''}.`
    + (gaps.length && lines.length ? `\n\n🕳️ Trous à remplir : ${gaps.join(' ; ')}` : '')
    + (p.conflicts.length ? `\n🚨 ${p.conflicts.length} double(s) réservation(s)` : '')
    + (p.waitlist.length ? `\n⏳ ${p.waitlist.length} client(s) en liste d'attente` : '');
}

// ── Outil « planning » du cerveau ──────────────────────────────────────────────
export async function planningTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'resume');
  const day = (k: string) => input[k] ? parseDay(String(input[k])) : null;
  switch (a) {
    case 'resume': return summaryText(day('from') ?? undefined, day('to') ?? undefined);
    case 'semaine': return weekText(day('from') ?? algiersToday());
    case 'trous': {
      const p = await buildPlanning(day('from') ?? undefined, day('to') ?? undefined);
      if (!p.rows.some(r => r.segments.some(x => !x.hors))) return '⚠️ Aucune location enregistrée sur la période : toutes les voitures paraissent libres. Écris tes clients en une ligne (« Duster 18-25/12 Samir 0661… 35 € ») et je calcule les vrais trous.';
      const g = p.rows.flatMap(r => r.gaps.map(x => ({ car: r.car.name, ...x, m: marginPerDay(r.car) }))).sort((a, b) => b.days * b.m - a.days * a.m);
      return g.length ? `🕳️ Trous à remplir (${dm(p.from)} → ${dm(p.to)}), les plus rentables d'abord :\n${g.slice(0, 20).map(x => `• ${x.car} : ${dm(x.from)} → ${dm(x.to)} (${x.days} j, ~${x.m * x.days} € de bénéfice possible)`).join('\n')}` : '✅ Aucun trou : tout est loué sur la période.';
    }
    case 'doubles': {
      const p = await buildPlanning();
      return p.conflicts.length ? `🚨 Doubles réservations :\n${p.conflicts.map(c => `• ${c.car} : ${c.a} / ${c.b} du ${dm(c.from)} au ${dm(c.to)}`).join('\n')}` : '✅ Aucune double réservation sur la saison.';
    }
    case 'remplissage': {
      const p = await buildPlanning(day('from') ?? undefined, day('to') ?? undefined);
      const weeks: string[] = [];
      for (let i = 0; i < p.fill.length; i += 7) {
        const w = p.fill.slice(i, i + 7);
        weeks.push(`• semaine du ${dm(w[0]!.d)} : ${Math.round(w.reduce((s, x) => s + x.pct, 0) / w.length)} %`);
      }
      const full = p.fill.filter(f => f.pct >= 100).map(f => dm(f.d));
      return `📊 Remplissage (${p.rows.filter(r => r.car.available !== false).length} voitures en service) :\n${weeks.join('\n')}${full.length ? `\nJours complets : ${full.join(', ')}` : ''}`;
    }
    case 'prevision': {
      const f = (await buildPlanning(day('from') ?? undefined, day('to') ?? undefined)).forecast;
      return `💶 Prévision : ${f.bookings} location(s), ${f.ca} € de chiffre, ${f.owners} € pour les propriétaires, ${f.profit} € de bénéfice FIK, ${f.due} € encore à encaisser.\n${f.byMonth.map(m => `• ${m.m} : ${m.ca} € (bénéfice ${m.profit} €)`).join('\n')}${f.missingPrice ? `\n⚠️ ${f.missingPrice} location(s) sans prix → chiffre sous-estimé.` : ''}`;
    }
    case 'incompletes': {
      const p = await buildPlanning(algiersToday(), addDays(algiersToday(), 120));
      return p.incomplete.length ? `✏️ Fiches à compléter :\n${p.incomplete.map(i => `• ${i.client} (${i.car}, ${dm(i.start)}) : ${i.missing.join(', ')}`).join('\n')}` : '✅ Toutes les fiches à venir sont complètes.';
    }
    case 'qui': {
      const d = day('date') ?? algiersToday();
      if (!input['car']) return '❌ Donne la voiture (car).';
      return whoHas(String(input['car']), d);
    }
    case 'libres': {
      const s = day('from'), e = day('to');
      if (!s || !e) return '❌ Donne les dates (from, to).';
      const past = (await import('./date-note.js')).pastRange(s, e);   // 20/12
      if (past) return past;
      const l = await freeCars(s, e);
      const n = rentalDays(s, e);
      return l.length ? `🔓 Libres du ${dm(s)} au ${dm(e)} (${n} j), les plus rentables d'abord — POUR TOI, ne pas l'annoncer au client sans ton oui :\n${l.map(x => `• ${x.car.name} : ${x.car.resale_price ?? '?'} €/j client, ~${x.margin * n} € de bénéfice`).join('\n')}` : `❌ Aucune voiture libre du ${dm(s)} au ${dm(e)}.`;
    }
    case 'proprio': return ownerText(input['owner'] ? String(input['owner']) : undefined);
    case 'oubliees': return jobForgotten();
    case 'attente_ajouter': {
      const s = day('from'), e = day('to');
      if (!input['name'] || !s || !e) return '❌ Il faut name, from, to (et phone si possible).';
      const l = await kvJson<Wait[]>(WAIT_KEY, []);
      const w: Wait = { id: uid(), name: String(input['name']), phone: input['phone'] ? String(input['phone']) : undefined, from: s, to: e, want: input['car'] ? String(input['car']) : undefined, at: new Date().toISOString() };
      l.push(w); await saveWait(l);
      const free = (await freeCars(s, e)).filter(x => fits(x.car, w.want));
      return `⏳ ${w.name} ajouté(e) à la liste d'attente du ${dm(s)} au ${dm(e)}${w.want ? ` (${w.want})` : ''}. Je te préviens dès qu'une voiture se libère.${free.length ? `\nℹ️ Déjà libres aujourd'hui (pour toi) : ${free.slice(0, 4).map(x => x.car.name).join(', ')}.` : ''}`;
    }
    case 'attente': {
      const l = await listWait();
      return l.length ? `⏳ Liste d'attente :\n${l.map((w, i) => `${i + 1}. ${w.name}${w.phone ? ` (${w.phone})` : ''} : ${dm(w.from)} → ${dm(w.to)}${w.want ? `, ${w.want}` : ''}`).join('\n')}` : 'Liste d\'attente vide.';
    }
    case 'attente_retirer': {
      const l = await kvJson<Wait[]>(WAIT_KEY, []);
      const live = await listWait();
      const target = input['id'] ? l.find(w => w.id === input['id']) : live[Number(input['n']) - 1];
      if (!target) return '❌ Pas trouvé dans la liste d\'attente.';
      await saveWait(l.filter(w => w.id !== target.id));
      return `✅ ${target.name} retiré(e) de la liste d'attente.`;
    }
    default: return `❌ Action inconnue : ${a}`;
  }
}
