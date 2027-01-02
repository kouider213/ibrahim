import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { makeBreakerFetch } from './db-breaker.js';
import { makeSiteSyncFetch } from './site-sync.js';

import { randomUUID } from 'crypto';
import { inAssociateContext, leaveAssociate, ASSOCIATE_BLOCKED_TABLES, assocSince } from '../auth/associate.js';
import { setScope, getScope, sectionOpen, idsOf, itemMode, itemKey, phoneKey, type Mode, type Scope, type SectionId } from '../auth/assoc-scope.js';

const _rawSupabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: makeSiteSyncFetch(makeBreakerFetch()) },
});

// Associé : pendant SES requêtes (contexte AsyncLocalStorage, auth/associate.ts), chaque table ne montre et ne modifie que ce
// qui est à lui, partagé avec lui ou ouvert par Kouider (auth/assoc-scope.ts) ; tout le reste n'existe pas pour lui.
// Table inconnue = fermée. Hors de son contexte (Kouider, tâches de fond) : client Supabase strictement inchangé.
const normTxt = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
type PartnerLite = { share_karim?: boolean; show_karim?: boolean; offers?: Array<{ car_id?: string | null }> };
const vis = { cars: new Set<string>(), carNames: [] as string[], hiddenNames: [] as string[], bookings: new Set<string>(), derived: new Map<string, Mode>(), phones: new Set<string>() };
export const visibleCarIds = (): Set<string> => vis.cars;
/** Téléphone d'un client dont il voit une location (ou que Kouider lui a confié). */
export const visiblePhone = (p?: string | null): boolean => { const k = phoneKey(p); return !!k && (vis.phones.has(k) || !!itemMode('client', k)); };
/** Réglage d'une location confiée (directement, ou parce que son client est confié). */
export const bookingMode = (id?: string | null): Mode | null => (id ? itemMode('bookings', id) ?? vis.derived.get(id) ?? null : null);
/** Un texte (événement d'agenda…) qui cite une voiture cachée à l'associé. */
export const mentionsHiddenCar = (text: string): boolean => { const t = normTxt(text); return vis.hiddenNames.some(n => t.includes(normTxt(n))); };
/** Un texte du site qui cite une voiture à lui, et aucune voiture cachée. */
export const mentionsVisibleCar = (text: string): boolean => { const t = normTxt(text); return vis.carNames.some(n => t.includes(normTxt(n))) && !mentionsHiddenCar(text); };
const okId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]+$/.test(x);

async function refreshHiddenCars(): Promise<void> {
  try {
    const { data, error } = await _rawSupabase.from('app_kv').select('key,value').in('key', ['partners:v1', 'assoc:scope']);
    if (error) throw new Error(error.message);
    const kv = (k: string): unknown => { const v = (data as Array<{ key: string; value: unknown }>).find(r => r.key === k)?.value; return typeof v === 'string' ? JSON.parse(v || 'null') : v ?? null; };
    setScope(kv('assoc:scope') as Partial<Scope> | null);
    const partners = (kv('partners:v1') ?? []) as PartnerLite[];
    const cars = new Set([...partners.filter(p => p.share_karim === true || p.show_karim === true).flatMap(p => (p.offers ?? []).map(o => o.car_id)), ...idsOf('cars')].filter(okId));
    const [c, b] = await Promise.all([_rawSupabase.from('cars').select('id,name'), _rawSupabase.from('bookings').select('id,car_id,client_phone,created_at').gte('created_at', assocSince()).limit(2000)]);
    if (c.error || b.error) throw new Error((c.error ?? b.error)!.message);
    const all = ((c.data ?? []) as Array<{ id: string; name: string }>).map(x => ({ id: x.id, name: String(x.name ?? '').trim() })).filter(x => x.name.length >= 3);
    const bookings = new Set(idsOf('bookings')), derived = new Map<string, Mode>(), phones = new Set<string>();
    for (const r of (b.data ?? []) as Array<{ id: string; car_id: string | null; client_phone: string | null }>) {
      const m = itemMode('client', phoneKey(r.client_phone)); if (m && phoneKey(r.client_phone)) derived.set(r.id, m);
      if (m || sectionOpen('locations') || (r.car_id && cars.has(r.car_id))) bookings.add(r.id);
      if (bookings.has(r.id) && phoneKey(r.client_phone)) phones.add(phoneKey(r.client_phone));
    }
    const seen = (id: string) => cars.has(id) || sectionOpen('parc');
    Object.assign(vis, { cars, bookings, derived, phones, carNames: all.filter(x => seen(x.id)).map(x => x.name), hiddenNames: all.filter(x => !seen(x.id)).map(x => x.name) });
  } catch (e) { console.warn('[associate] portée:', e instanceof Error ? e.message : e); /* on garde la dernière (au démarrage : tout fermé) */ }
}
const hiddenReady = refreshHiddenCars();
/** Les requêtes de l'associé attendent la 1re lecture. */
export const associateFilterReady = (): Promise<void> => hiddenReady;
setInterval(() => { void refreshHiddenCars(); }, 60_000).unref();
export const refreshAssociateHiddenCars = refreshHiddenCars;

/** Modifie la portée (une écriture après l'autre, sur la dernière version en base) puis la relit. */
let scopeChain: Promise<unknown> = Promise.resolve();
export function editScope(f: (s: Scope) => void): Promise<Scope> {
  const run = async () => {
    const { data, error } = await _rawSupabase.from('app_kv').select('value').eq('key', 'assoc:scope').maybeSingle();
    if (error) throw new Error(error.message);
    const v = (data as { value?: unknown } | null)?.value, cur = ((typeof v === 'string' ? JSON.parse(v || 'null') : v) ?? {}) as Partial<Scope>;
    const next: Scope = { open: [...(cur.open ?? [])], items: { ...(cur.items ?? {}) } }; f(next);
    const w = await _rawSupabase.from('app_kv').upsert({ key: 'assoc:scope', value: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (w.error) throw new Error(w.error.message);
    setScope(next); await refreshHiddenCars(); return next;
  };
  const p = scopeChain.then(run, run); scopeChain = p.catch(() => {}); return p;
}
/** Ce qu'il vient d'ajouter est à lui : visible tout de suite (mémoire), puis gardé en base. */
export function claimForAssociate(table: string, ids: Array<string | number>): void {
  const at = new Date().toISOString(), s = getScope();
  for (const id of ids) { s.items[itemKey(table, id)] ??= { m: 'mine', at }; if (table === 'cars') vis.cars.add(String(id)); if (table === 'bookings') vis.bookings.add(String(id)); }
  void editScope(x => { for (const id of ids) x.items[itemKey(table, id)] ??= { m: 'mine', at }; }).catch(e => console.error('[associate] à lui:', e instanceof Error ? e.message : e));
}

/** Lecture hors de sa portée, par le code seulement : l'appelant DOIT refiltrer avant de répondre. */
export const outsideAssociate = <T>(f: () => PromiseLike<T>): Promise<T> => leaveAssociate(async () => await f());
/** Tables sans donnée de Kouider à cacher (réglages publics du site, clé/valeur lue par le code, ses propres conversations). */
const OPEN_TABLES = new Set(['app_kv', 'conversations', 'site_settings', 'site_faq', 'site_conditions', 'legal_pages', 'job_runs', 'organizations', 'organization_members', 'google_oauth_tokens']);
/** Table fille → colonne + table mère. */
const CHILD: Record<string, [string, string]> = {
  car_photos: ['car_id', 'cars'], property_photos: ['property_id', 'properties'], property_states: ['property_id', 'properties'], vehicle_sale_photos: ['vehicle_id', 'vehicles_for_sale'],
  payments: ['booking_id', 'bookings'], payment_logs: ['booking_id', 'bookings'], payment_links: ['booking_id', 'bookings'], contracts: ['booking_id', 'bookings'], contract_signatures: ['booking_id', 'bookings'],
  invoices: ['booking_id', 'bookings'], vehicle_states: ['booking_id', 'bookings'], calendar_events: ['booking_id', 'bookings'],
};
const TABLE_SECTION: Record<string, SectionId> = {
  cars: 'parc', properties: 'immobilier', vehicles_for_sale: 'vente', client_leads: 'demandes', dossiers: 'demandes', import_orders: 'demandes', wa_booking_requests: 'demandes',
  prospects: 'demarchage', prospect_autopilot: 'demarchage', reviews: 'site', referrals: 'site', packs: 'site', pack_photos: 'site', blog_posts: 'site', newsletter_subscribers: 'site', page_views: 'site', car_views: 'site',
  client_documents: 'clients', client_deals: 'argent', expenses: 'argent', cash_entries: 'argent', quotes: 'locations', reservation_vouchers: 'locations', relance_logs: 'whatsapp', whatsapp_messages: 'whatsapp', videos: 'tiktok', media: 'tiktok',
};
/** Même rubrique ouverte : rien d'avant son arrivée (chiffres, demandes, pièces des clients). */
const DATED = new Set(['client_leads', 'dossiers', 'import_orders', 'wa_booking_requests', 'client_documents', 'client_deals', 'expenses', 'cash_entries', 'quotes', 'reservation_vouchers', 'relance_logs', 'whatsapp_messages', 'page_views', 'car_views']);
const NUMERIC_ID = new Set(['client_deals', 'blog_posts']);

type Filterable = { gte: (c: string, x: string) => Filterable; or: (f: string) => Filterable; in: (c: string, v: readonly unknown[]) => Filterable };
const inl = (l: Iterable<string>) => `(${[...l].filter(okId).join(',')})`;
function scopeQuery(q: Filterable, table: string): Filterable {
  const since = assocSince(), sec = TABLE_SECTION[table];
  if (table === 'bookings') {
    const ids = inl([...idsOf('bookings'), ...vis.derived.keys()]);
    return q.or(sectionOpen('locations') ? `id.in.${ids},created_at.gte.${since}` : `id.in.${ids},and(car_id.in.${inl(vis.cars)},created_at.gte.${since})`);
  }
  const child = CHILD[table];
  if (child) {
    if (child[1] === 'cars') return sectionOpen('parc') ? q : q.in(child[0], [...vis.cars]);
    if (child[1] === 'bookings') return q.in(child[0], [...vis.bookings]);
    return sectionOpen(TABLE_SECTION[child[1]]!) ? q : q.in(child[0], idsOf(child[1]));
  }
  if (sec && sectionOpen(sec)) return DATED.has(table) ? q.or(`id.in.${inl(idsOf(table))},created_at.gte.${since}`) : q;
  if (table === 'cars') return q.in('id', [...vis.cars]);
  if (table === 'client_documents') return q.or(`id.in.${inl(idsOf(table))},booking_id.in.${inl(vis.bookings)}`);
  return q.in('id', idsOf(table));
}
function scopedFrom(table: string) {
  const qb = _rawSupabase.from(table);
  if (!inAssociateContext()) return qb;
  if (ASSOCIATE_BLOCKED_TABLES.has(table)) throw new Error('Je ne peux pas faire ça ici.');
  if (OPEN_TABLES.has(table)) return qb;
  return new Proxy(qb, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== 'function') return v;
      if (prop === 'select' || prop === 'update' || prop === 'delete') return (...args: unknown[]) => scopeQuery((v as (...a: unknown[]) => Filterable).apply(target, args), table);
      if ((prop === 'insert' || prop === 'upsert') && !CHILD[table]) return (rows: unknown, ...rest: unknown[]) => {
        const list = (Array.isArray(rows) ? rows : [rows]) as Array<Record<string, unknown>>;
        if (NUMERIC_ID.has(table)) {   // identifiant donné par la base : relu juste après
          const t0 = new Date(Date.now() - 1000).toISOString();
          setTimeout(() => { void _rawSupabase.from(table).select('id').gte('created_at', t0).limit(list.length).order('id', { ascending: false }).then(r => claimForAssociate(table, ((r.data ?? []) as Array<{ id: number }>).map(x => x.id))); }, 1500);
          return (v as (...a: unknown[]) => unknown).call(target, rows, ...rest);
        }
        const withId = list.map(r => (r['id'] ? r : { ...r, id: randomUUID() }));
        claimForAssociate(table, withId.filter((_r, i) => !list[i]!['id']).map(r => String(r['id'])));   // une ligne qui existe déjà ne devient pas la sienne
        return (v as (...a: unknown[]) => unknown).call(target, Array.isArray(rows) ? withId : withId[0], ...rest);
      };
      return v.bind(target);
    },
  });
}

export const supabase = new Proxy(_rawSupabase, {
  get(target, prop, recv) {
    if (prop === 'from') return scopedFrom;
    const v = Reflect.get(target, prop, recv);
    return typeof v === 'function' ? v.bind(target) : v;
  },
}) as typeof _rawSupabase;

/** Voitures prises sur ces dates, sans dire par qui (l'associé ne voit pas toutes les locations). */
export async function busyCarIdsAll(start: string, end: string): Promise<Set<string>> {
  // 02/01/2027 : une demande ou une location acceptée SANS acompte ne bloque pas la voiture (hold.ts)
  const { HOLD_COLS, isHeld } = await import('./hold.js'); await (await import('./rental-rules.js')).loadRules().catch(() => {});
  const { data, error } = await _rawSupabase.from('bookings').select(HOLD_COLS).in('status', ['CONFIRMED', 'ACCEPTED', 'ACTIVE']).lt('start_date', end).gt('end_date', start);
  if (error) throw new Error(error.message);
  return new Set(((data ?? []) as unknown as Array<{ car_id: string | null }>).filter(r => isHeld(r)).map(r => r.car_id).filter((x): x is string => !!x));
}

// ── Fik Conciergerie real table types ─────────────────────────

export interface Car {
  id:           string;
  name:         string;
  base_price:   number;
  resale_price: number;
  image_url:    string;
  category:     string;
  seats:        number;
  fuel:         string;
  transmission: string;
  available:    boolean;
  description?: string;
  created_at:   string;
}

export interface Booking {
  id:                    string;
  car_id:                string;
  user_id?:              string;
  client_name:           string;
  client_email?:         string;
  client_phone?:         string;
  client_age?:           number;
  client_passport?:      string;
  start_date:            string;
  end_date:              string;
  base_price_snapshot:   number;
  resale_price_snapshot: number;
  final_price:           number;
  profit:                number;
  // ── Champs financiers normalisés (migration_financial_fields.sql) ──────────
  /** Prix réellement négocié avec le client par jour */
  client_price_per_day?: number;
  /** Prix payé à Houari (propriétaire) par jour */
  owner_price_per_day?:  number;
  /** Total payé à Houari = owner_price_per_day × nb_days */
  owner_total?:          number;
  /** Bénéfice net Kouider = (client_price_per_day - owner_price_per_day) × nb_days */
  profit_kouider?:       number;
  /** Remise accordée au client */
  discount_applied?:     number;
  // ──────────────────────────────────────────────────────────────────────────
  status:                'PENDING' | 'CONFIRMED' | 'REJECTED' | 'COMPLETED' | 'ACTIVE';
  payment_status?:       'UNPAID' | 'PENDING' | 'PARTIAL' | 'PAID';
  paid_amount?:          number;
  rented_by?:            string;
  notes?:                string;
  whatsapp_sent:         boolean;
  sms_sent:              boolean;
  pdf_url?:              string;
  nb_days?:              number;
  created_at:            string;
  updated_at:            string;
}

export interface ClientDocument {
  id:          string;
  booking_id?: string;
  client_phone: string;
  client_name:  string;
  type:         'passport' | 'license' | 'contract' | 'other';
  file_url:     string;
  storage_path: string;
  notes?:       string;
  created_at:   string;
}

// ── Dzaryx internal types ─────────────────────────────────────

export type TaskStatus =
  | 'pending' | 'queued' | 'running' | 'waiting_validation'
  | 'completed' | 'failed' | 'cancelled';

export interface IbrahimRule {
  id:           string;
  category:     string;
  rule:         string;
  conditions:   Record<string, unknown>;
  action:       Record<string, unknown>;
  confidence:   number;
  source:       string;
  active:       boolean;
  // P12a columns
  priority?:    number;
  trigger_type?: string;
  auto_apply?:  boolean;
  last_applied?: string;
  apply_count?:  number;
}

export interface IbrahimMemory {
  id:         string;
  content:    string;
  category:   string;
  created_at: string;
  updated_at: string;
}

// ── P12 Memory Engine types ───────────────────────────────────

export type MemoryDomain =
  | 'identity' | 'habit' | 'routine' | 'preference' | 'goal'
  | 'health' | 'family' | 'business' | 'vehicle' | 'client'
  | 'finance' | 'learning' | 'general';

export interface MemoryFact {
  id:          string;
  user_id:     string;
  domain:      MemoryDomain;
  key:         string;
  value:       string;
  value_type:  'text' | 'boolean' | 'number' | 'json' | 'date';
  value_json?: Record<string, unknown>;
  confidence:  number;
  source:      string;
  verified:    boolean;
  is_current:  boolean;
  valid_from?:  string;
  valid_until?: string;
  created_at:  string;
  updated_at:  string;
}

export type EpisodeType =
  | 'conversation_summary' | 'booking_event' | 'calendar_event'
  | 'financial_event' | 'vehicle_event' | 'notification_sent'
  | 'user_request' | 'proactive_trigger' | 'document_scan' | 'manual';

export interface MemoryEpisode {
  id:           string;
  episode_type: EpisodeType;
  summary:      string;
  entities:     Record<string, unknown>;
  sentiment:    'positive' | 'neutral' | 'negative' | 'urgent';
  importance:   1 | 2 | 3 | 4 | 5;
  session_id?:  string;
  source:       'telegram' | 'app' | 'cron' | 'nexus' | 'system' | 'manual';
  occurred_at:  string;
  expires_at:   string;
}

export interface MemoryHabit {
  id:             string;
  user_id:        string;
  habit_name:     string;
  schedule_type:  'daily' | 'weekly' | 'interval' | 'condition';
  schedule_cron?: string;
  interval_hours?: number;
  condition?:     string;
  description:    string;
  action_type:    'remind' | 'check' | 'notify' | 'auto_do';
  action_data:    Record<string, unknown>;
  last_done_at?:  string;
  streak_days:    number;
  missed_count:   number;
  active:         boolean;
  created_at:     string;
}

export interface UserProfile {
  id:                    string;
  user_id:               string;
  name:                  string;
  languages:             string[];
  location_primary:      string;
  location_secondary:    string;
  timezone_primary:      string;
  timezone_secondary:    string;
  work_days:             number[];
  work_start:            string;
  work_end:              string;
  flex_hours:            boolean;
  commute_mode:          string;
  commute_minutes_avg:   number;
  wake_time:             string;
  morning_vitamins:      boolean;
  morning_coffee:        boolean;
  breakfast:             boolean;
  sleep_time:            string;
  wind_down_minutes:     number;
  family_members:        unknown[];
  quality_time_gap_days: number;
  medications:           string[];
  supplements:           string[];
  health_reminders:      boolean;
  preferred_channel:     string;
  response_style:        string;
  voice_mode:            boolean;
  language_auto:         boolean;
  business_name:         string;
  business_role:         string;
  business_partner:      string;
  business_location:     string;
  profit_split_pct:      number;
  created_at:            string;
  updated_at:            string;
}

// ── Fik Conciergerie queries ───────────────────────────────────

export async function getFleet(): Promise<Car[]> {
  const { data, error } = await supabase
    .from('cars')
    .select('*')
    .order('name');
  if (error) throw new Error(`Fleet fetch failed: ${error.message}`);
  return (data ?? []) as Car[];
}

export async function getAvailableCars(startDate: string, endDate: string): Promise<Car[]> {
  // 02/01/2027 : l'ancienne fonction de la base n'existe plus sous cette forme, toutes les voitures sortaient « libres »
  const [{ data: cars }, busy] = await Promise.all([supabase.from('cars').select('*').eq('available', true), busyCarIdsAll(startDate, endDate > startDate ? endDate : new Date(Date.parse(startDate) + 86_400_000).toISOString().slice(0, 10))]);
  return withoutHorsDispo(((cars ?? []) as Car[]).filter(c => !busy.has(c.id)), startDate, endDate);
}

// 01/12 : voitures louées par Houari hors FIK (owner-rentals.ts) → jamais « libres » sur ces dates
async function withoutHorsDispo(cars: Car[], start: string, end: string): Promise<Car[]> {
  const blocked = await (await import('./owner-rentals.js')).blockedCarIds(start, end).catch(() => new Set<string>());
  return blocked.size ? cars.filter(c => !blocked.has((c as { id: string }).id)) : cars;
}

export async function checkCarAvailability(
  carId: string,
  startDate: string,
  endDate: string,
  excludeBookingId?: string,
): Promise<boolean> {
  const { HOLD_COLS, isHeld } = await import('./hold.js'); await (await import('./rental-rules.js')).loadRules().catch(() => {});
  let query = _rawSupabase   // toutes les locations, même celles que l'associé ne voit pas : jamais deux clients sur la même voiture
    .from('bookings')
    .select(HOLD_COLS)
    .eq('car_id', carId)
    .in('status', ['CONFIRMED', 'ACCEPTED', 'ACTIVE'])
    .lt('start_date', endDate)
    .gt('end_date', startDate);

  if (excludeBookingId) query = query.neq('id', excludeBookingId);

  const { data: on, error } = await query;
  if (error) throw new Error(`Availability check failed: ${error.message}`);
  if (((on ?? []) as unknown as Array<{ car_id: string | null }>).some(b => isHeld(b))) return false;   // acceptée sans acompte = encore libre
  const blocked = await (await import('./owner-rentals.js')).blockedCarIds(startDate, endDate).catch(() => new Set<string>());
  return !blocked.has(carId);
}

export async function getBookings(filters?: {
  status?: string;
  clientPhone?: string;
  carId?: string;
  limit?: number;
  q?: string;
  rentedBy?: string;
}): Promise<Booking[]> {
  let query = supabase
    .from('bookings')
    .select('*, cars(name, category)')
    .order('created_at', { ascending: false })
    .limit(filters?.limit ?? 50);

  if (filters?.status) query = query.eq('status', filters.status);
  if (filters?.clientPhone) query = query.eq('client_phone', filters.clientPhone);
  if (filters?.carId) query = query.eq('car_id', filters.carId);
  if (filters?.q) query = query.ilike('client_name', `%${filters.q}%`);
  if (filters?.rentedBy) query = query.eq('rented_by', filters.rentedBy);

  const { data, error } = await query;
  if (error) throw new Error(`Bookings fetch failed: ${error.message}`);
  return (data ?? []) as Booking[];
}

export async function getClientHistory(phone: string): Promise<{
  bookings: Booking[];
  totalSpent: number;
  bookingCount: number;
  isVip: boolean;
}> {
  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .eq('client_phone', phone)
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Client history fetch failed: ${error.message}`);
  const bookings = (data ?? []) as Booking[];
  const confirmed = bookings.filter(b => b.status === 'CONFIRMED' || b.status === 'COMPLETED');
  const totalSpent = confirmed.reduce((sum, b) => sum + (b.final_price ?? 0), 0);
  const isVip = confirmed.length >= 5 || totalSpent > 1000;

  return { bookings, totalSpent, bookingCount: confirmed.length, isVip };
}

export async function createBooking(booking: Omit<Booking, 'id' | 'created_at' | 'updated_at'>): Promise<Booking> {
  // Anti-doublon: check availability before creating
  const available = await checkCarAvailability(booking.car_id, booking.start_date, booking.end_date);
  if (!available) {
    throw new Error(`Le véhicule n'est pas disponible du ${booking.start_date} au ${booking.end_date}.`);
  }

  const { data, error } = await supabase
    .from('bookings')
    .insert(booking)
    .select()
    .single();

  if (error) throw new Error(`Booking creation failed: ${error.message}`);
  return data as Booking;
}

// ── Dzaryx conversation helpers ───────────────────────────────

export async function getActiveRules(): Promise<IbrahimRule[]> {
  const { data, error } = await supabase
    .from('Dzaryx_rules')
    .select('*')
    .eq('active', true)
    .order('category');
  if (error) throw new Error(`Rules fetch failed: ${error.message}`);
  return (data ?? []) as IbrahimRule[];
}

export async function getRecentUserMessages(limit = 40): Promise<string[]> {
  const { data } = await supabase
    .from('conversations')
    .select('content')
    .eq('role', 'user')
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []).map((r: { content: string }) => r.content).reverse();
}

export async function getConversationHistory(sessionId: string, limit = 20) {
  const { data, error } = await supabase
    .from('conversations')
    .select('role, content, created_at, metadata')
    .eq('session_id', sessionId)
    .in('role', ['user', 'assistant'])
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Conversation fetch failed: ${error.message}`);
  return (data ?? []).reverse();
}

/** Trace des outils lancés à un tour (metadata.tools) → note pour le cerveau : sans elle, au message suivant Dzaryx
 *  ne voyait que « C'est fait » sans preuve et s'accusait à tort de ne pas l'avoir fait (22/10, pause_calls). */
export function withToolTrace(m: { role: string; content: string; metadata?: { tools?: string[] } | null }): string {
  const tools = m.role === 'assistant' ? m.metadata?.tools : undefined;
  if (!Array.isArray(tools)) return m.content;
  return `${m.content}\n\n[note interne, ne pas recopier — outils réellement lancés à ce tour : ${tools.length ? tools.join(', ') : 'aucun'}]`;
}

/** Le cerveau de secours recopiait parfois cette note dans sa réponse (23/10, appel) → retirée avant envoi. */
export function stripToolTrace(text: string): string {
  return text.replace(/\s*\[note interne, ne pas recopier[^\]]*\]?/g, '').trim();
}

export async function saveConversationTurn(
  sessionId: string,
  role: 'user' | 'assistant' | 'system',
  content: string,
  metadata: Record<string, unknown> = {},
) {
  const { error } = await supabase
    .from('conversations')
    // Le cerveau recopiait parfois la note interne dans sa réponse (06/11) → jamais gardée dans l'historique
    .insert({ session_id: sessionId, role, content: role === 'assistant' ? stripToolTrace(content) : content, metadata });
  if (error) throw new Error(`Conversation save failed: ${error.message}`);
}

// ── Client documents ───────────────────────────────────────────

export async function saveClientDocument(doc: Omit<ClientDocument, 'id' | 'created_at'>): Promise<ClientDocument> {
  const { data, error } = await supabase
    .from('client_documents')
    .insert(doc)
    .select()
    .single();
  if (error) throw new Error(`Document save failed: ${error.message}`);
  return data as ClientDocument;
}

export async function getClientDocuments(clientPhone: string, clientName?: string): Promise<ClientDocument[]> {
  // Récupère par téléphone ET par nom : beaucoup de pièces scannées n'ont pas de
  // téléphone (scan via chat) → sans le nom, la fiche client ne les voyait pas.
  const { data, error } = await supabase
    .from('client_documents')
    .select('*')
    .eq('client_phone', clientPhone)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Documents fetch failed: ${error.message}`);
  const rows = (data ?? []) as ClientDocument[];
  if (clientName && clientName.trim().length > 1) {
    const { data: byName } = await supabase
      .from('client_documents')
      .select('*')
      .ilike('client_name', `%${clientName.trim()}%`)
      .order('created_at', { ascending: false });
    const seen = new Set(rows.map(d => (d as { id: string }).id));
    for (const d of (byName ?? []) as ClientDocument[]) {
      const did = (d as { id: string }).id;
      if (!seen.has(did)) { rows.push(d); seen.add(did); }
    }
  }
  return rows;
}

// Legacy compatibility
export async function checkVehicleAvailability(
  vehicleId: string,
  startDate: string,
  endDate: string,
  excludeId?: string,
): Promise<boolean> {
  return checkCarAvailability(vehicleId, startDate, endDate, excludeId);
}

export async function isVipClient(phone: string): Promise<boolean> {
  const { isVip } = await getClientHistory(phone);
  return isVip;
}

// ── P12 Memory Engine helpers ──────────────────────────────────

export async function getUserProfile(userId = 'kouider'): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from('user_profile')
    .select('*')
    .eq('user_id', userId)
    .single();
  if (error) return null;
  return data as UserProfile;
}

export async function getMemoryFacts(filters?: {
  domain?: MemoryDomain;
  is_current?: boolean;
  limit?: number;
  user_id?: string;
}): Promise<MemoryFact[]> {
  let query = supabase
    .from('memory_facts')
    .select('*')
    .eq('user_id', filters?.user_id ?? 'kouider')
    .order('confidence', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(filters?.limit ?? 50);

  if (filters?.domain)     query = query.eq('domain', filters.domain);
  if (filters?.is_current !== undefined) query = query.eq('is_current', filters.is_current);

  const { data, error } = await query;
  if (error) throw new Error(`memory_facts fetch failed: ${error.message}`);
  return (data ?? []) as MemoryFact[];
}

export async function upsertMemoryFact(
  domain: MemoryDomain,
  key: string,
  value: string,
  opts?: Partial<Pick<MemoryFact, 'value_type' | 'value_json' | 'confidence' | 'source' | 'verified' | 'valid_from' | 'valid_until'>>,
  userId = 'kouider',
): Promise<void> {
  const { error } = await supabase
    .from('memory_facts')
    .upsert(
      {
        user_id:    userId,
        domain,
        key,
        value,
        value_type:  opts?.value_type  ?? 'text',
        value_json:  opts?.value_json,
        confidence:  opts?.confidence  ?? 1.0,
        source:      opts?.source      ?? 'explicit',
        verified:    opts?.verified    ?? true,
        valid_from:  opts?.valid_from,
        valid_until: opts?.valid_until,
        is_current:  true,
        updated_at:  new Date().toISOString(),
      },
      { onConflict: 'user_id,domain,key' },
    );
  if (error) throw new Error(`upsertMemoryFact failed [${domain}/${key}]: ${error.message}`);
}

export async function addMemoryEpisode(
  episode: Omit<MemoryEpisode, 'id' | 'occurred_at' | 'expires_at'> & {
    occurred_at?: string;
    expires_at?: string;
  },
): Promise<MemoryEpisode> {
  const { data, error } = await supabase
    .from('memory_episodes')
    .insert(episode)
    .select()
    .single();
  if (error) throw new Error(`addMemoryEpisode failed: ${error.message}`);
  return data as MemoryEpisode;
}

export async function getRecentEpisodes(options?: {
  episode_type?: EpisodeType;
  min_importance?: number;
  limit?: number;
}): Promise<MemoryEpisode[]> {
  let query = supabase
    .from('memory_episodes')
    .select('*')
    .gt('expires_at', new Date().toISOString())
    .order('occurred_at', { ascending: false })
    .limit(options?.limit ?? 20);

  if (options?.episode_type)    query = query.eq('episode_type', options.episode_type);
  if (options?.min_importance)  query = query.gte('importance', options.min_importance);

  const { data, error } = await query;
  if (error) throw new Error(`getRecentEpisodes failed: ${error.message}`);
  return (data ?? []) as MemoryEpisode[];
}

export async function getActiveHabits(userId = 'kouider'): Promise<MemoryHabit[]> {
  const { data, error } = await supabase
    .from('memory_habits')
    .select('*')
    .eq('user_id', userId)
    .eq('active', true)
    .order('created_at');
  if (error) throw new Error(`getActiveHabits failed: ${error.message}`);
  return (data ?? []) as MemoryHabit[];
}
