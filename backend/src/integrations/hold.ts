/**
 * VOITURE BLOQUÉE OU PAS (02/01/2027, Kouider : « j'accepte la demande, mais tant qu'il ne paie pas l'acompte le véhicule n'est pas bloqué »).
 * Une seule règle, la même que lib/hold.js du site :
 *   acceptée sans acompte = on PEUT prendre la réservation, les dates restent libres ; acompte reçu = voiture bloquée pour lui.
 * Pas d'acompte demandé, location déjà commencée ou gérée par Houari : rien à attendre, la voiture est bloquée.
 */
import { supabase } from './supabase.js';
import { condFor, loadRules } from './rental-rules.js';

export interface HoldRow { car_id?: string | null; status?: string | null; start_date?: string | null; final_price?: number | null; paid_amount?: number | null; payment_status?: string | null; rented_by?: string | null }
export const HOLD_COLS = 'car_id, status, start_date, end_date, final_price, paid_amount, payment_status, rented_by';
const todayDZ = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
const day = (d?: string | null) => String(d ?? '').slice(0, 10);
const got = (b: HoldRow) => /^paid$/i.test(b.payment_status ?? '') || (b.paid_amount ?? 0) > 0;

export const awaitsDeposit = (b: HoldRow, today = todayDZ()): boolean =>
  /^(confirmed|accepted)$/i.test(b.status ?? '') && b.rented_by !== 'Houari' && !got(b) && day(b.start_date) > today && condFor(b.car_id).advance > 0;
export const isHeld = (b: HoldRow, today?: string): boolean => /^active$/i.test(b.status ?? '') || (/^(confirmed|accepted)$/i.test(b.status ?? '') && !awaitsDeposit(b, today));

export interface Other { id: string; client_name: string; client_phone: string | null; client_lang: string | null; start_date: string; end_date: string; status: string }
/** Les autres locations de cette voiture sur ces dates (retour le jour du départ suivant = pas un conflit). */
export async function othersOn(carId: string, start: string, end: string, exceptId?: string): Promise<{ held: Other[]; waiting: Other[] }> {
  await loadRules().catch(() => {});
  let q = supabase.from('bookings').select(`id, client_name, client_phone, client_lang, ${HOLD_COLS}`).eq('car_id', carId).in('status', ['PENDING', 'CONFIRMED', 'ACCEPTED', 'ACTIVE']).lt('start_date', end).gt('end_date', start);
  if (exceptId) q = q.neq('id', exceptId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const l = (data ?? []) as unknown as Array<Other & HoldRow>;
  return { held: l.filter(b => isHeld(b)), waiting: l.filter(b => !isHeld(b)) };
}
/** « Attention, X est accepté sans acompte sur ces dates » : à dire quand une voiture encore libre intéresse deux personnes. '' si personne. */
export async function waitingNote(carId: string, start: string, end: string, exceptId?: string): Promise<string> {
  const { inAssociateContext } = await import('../auth/associate.js'); if (inAssociateContext()) return '';
  const { waiting } = await othersOn(carId, start, end, exceptId).catch(() => ({ waiting: [] as Other[] }));
  return waiting.length ? `⚠️ ${waiting.map(w => `${w.client_name} (${/pending/i.test(w.status) ? 'demande en attente' : 'accepté, acompte pas reçu'})`).join(', ')} sur la même voiture à ces dates : elle sera à celui dont l'acompte arrive en premier.` : '';
}
