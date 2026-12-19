import { inAssociateContext } from '../auth/associate.js';
import { splitApplies, splitMargin, viewerShare, carOwners } from './fik-split.js';
import { assocName } from '../auth/associate.js';
import { supabase } from './supabase.js';
import { condFor } from './rental-rules.js';
import { VEHICLE_PRICING } from '../config/pricing.js';

// ── Interfaces ────────────────────────────────────────────────────────────────

export interface FinancialBooking {
  id:                    string;
  client_name:           string;
  car_id?:               string | null;
  car_name:              string;
  start_date:            string;
  end_date:              string;
  nb_days:               number;
  final_price:           number | null;       // null = non défini en base
  client_price_per_day:  number | null;       // null = données manquantes (jamais inventé)
  owner_price_per_day:   number | null;       // null = non renseigné (jamais inventé)
  owner_total:           number | null;       // null si owner_ppd manquant
  rented_by:             string;
  status:                string;
  payment_status:        string;
  paid_amount:           number;
  kouider_profit:        number | null;       // null = impossible à calculer (données manquantes)
  discount_applied:      number;
  price_source:          'explicit' | 'computed' | 'missing';
  data_complete:         boolean;
  currency:              string;             // 'EUR' (défaut) | 'DZD' (locations Houari en dinars)
  share?:                number;             // part de la location qui tombe dans la période (1 = entière)
  // 29/11 associé Karim : marge FIK entière, part de Karim, partagée 50/50 ou non. kouider_profit = part de celui qui regarde.
  fik_margin?:           number | null;
  karim_share?:          number | null;
  split?:                boolean;
  forced?:               boolean;            // location mise en 50/50 par Kouider
  solo?:                 boolean;            // voiture d'un partenaire « à moi seul » (Houari Douba)
  owner_name?:           string | null;      // 29/11 (3) : propriétaire de la voiture (partenaire), pas forcément Houari
}

export interface FinancialReport {
  period:             string;
  totalBookings:      number;
  kouiderBookings:    number;
  houariBookings:     number;
  grossCA:            number;
  ownerTotal:         number;
  houariRevenue:      number;         // revenu réel Houari : owner_total (resas Kouider) + CA direct (resas Houari)
  kouiderProfit:      number;         // somme partielle — voir missingOwnerPrice. 29/11 : = part de celui qui regarde (Kouider ou Karim)
  fikMargin:          number;         // 29/11 : marge FIK entière (avant partage avec Karim)
  karimShare:         number;         // 29/11 : part de Karim (50 % des affaires créées depuis le 29/11)
  ownersBreakdown:    Array<{ name: string; total: number }>;   // 29/11 (3) : part de chaque propriétaire (prix proprio × jours)
  encaisse:           number;
  aEncaisser:         number;
  missingOwnerPrice:  number;         // nb bookings sans owner_price_per_day
  missingClientPrice: number;         // nb bookings sans client_price_per_day (revenus non fiables)
  bookings:           FinancialBooking[];
  // CA en dinars (locations Houari en DZD) — séparé, n'affecte pas les totaux EUR ci-dessus
  dzd:                { ca: number; houariCA: number; kouiderCA: number; kouiderProfit: number; encaisse: number; aEncaisser: number; bookings: number };
}

// ── Seed pricing table ────────────────────────────────────────────────────────

export async function seedPricingTable(): Promise<void> {
  const rows = VEHICLE_PRICING.map(p => ({
    vehicle_name:  p.name,
    houari_price:  p.houariPrice,
    kouider_price: p.kouiderPrice,
    benefit:       p.benefit,
  }));
  const { error } = await supabase
    .from('pricing')
    .upsert(rows, { onConflict: 'vehicle_name' });
  if (error) console.warn('[finance] Pricing seed failed:', error.message);
  else console.log('[finance] Pricing table seeded:', rows.length, 'vehicles');
}

// ── Core computation — NO catalog fallback ────────────────────────────────────
//
// Règle stricte :
//   client_ppd  → client_price_per_day si > 0, sinon final_price/nb_days, sinon null
//   owner_ppd   → owner_price_per_day si > 0, sinon null (JAMAIS catalogue)
//   profit      → null si owner_ppd manquant (pas inventé)
//
/**
 * Nombre de jours facturés d'une location = tranches de 24 h (Kouider 2026-10-18) : 03/11 → 07/11 = 4 j.
 * Le jour où le client rend la voiture ne compte JAMAIS, même s'il la rend plus tard que l'heure de départ
 * (Kouider 2026-10-30 : 29/10 → 09/11 = 11 j × 40 € = 440 €). nb_days enregistré sur la réservation prioritaire.
 * Seule règle de calcul à utiliser partout (contrat, Houari, CA, dispo, devis).
 */
export function rentalDays(startDate: string, endDate: string, nbDays?: number | null, startTime?: string | null, endTime?: string | null): number {
  if (nbDays != null && nbDays > 0) return nbDays;
  const diff = Math.round((Date.parse(String(endDate ?? '').slice(0, 10)) - Date.parse(String(startDate ?? '').slice(0, 10))) / 86_400_000);
  if (!Number.isFinite(diff)) return 1;
  void startTime; void endTime; // heures gardées dans la signature : le jour du retour n'est plus jamais facturé
  return Math.max(1, diff);
}

/** Argent réellement reçu / encore dû (15/11, règles de Kouider) :
 *  - acompte = 3 jours de location, déduit du total ;
 *  - le jour où le client RÉCUPÈRE la voiture (date de départ atteinte, résa acceptée), il a TOUT payé ;
 *  - une résa « PAID » est payée en entier, même si paid_amount est resté sur l'acompte (Belarbi 75/150).
 *  À utiliser partout au lieu de final_price − paid_amount. */
type PayLike = { final_price?: number | null; paid_amount?: number | null; payment_status?: string | null; start_date?: string | null; status?: string | null };
const algiersToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
export function pickedUp(b: PayLike): boolean {
  return !!b.start_date && String(b.start_date).slice(0, 10) <= algiersToday() && /^(CONFIRMED|ACCEPTED|ACTIVE|COMPLETED)$/i.test(b.status ?? '');
}
export function paidOf(b: PayLike): number {
  const fp = Number(b.final_price) || 0, pa = Number(b.paid_amount) || 0;
  return String(b.payment_status ?? '').toUpperCase() === 'PAID' || pickedUp(b) ? Math.max(fp, pa) : pa;
}
export function dueOf(b: PayLike): number {
  return Math.max(0, (Number(b.final_price) || 0) - paidOf(b));
}
/** Acompte demandé pour confirmer = 3 jours au prix client (ou la règle de la ville), jamais plus que le total. */
export function acompteOf(b: { car_id?: string | null; final_price?: number | null; client_price_per_day?: number | null; nb_days?: number | null }): number {
  const fp = Number(b.final_price) || 0;
  const ppd = Number(b.client_price_per_day) || (Number(b.nb_days) > 0 ? fp / Number(b.nb_days) : 0);
  return Math.round(Math.min(fp, ppd * condFor(b.car_id).advance) * 100) / 100;
}

/** Réparation auto (toutes les 15 min) : voiture récupérée → PAID ; PAID → paid_amount = prix total + amount_remaining = 0 ; sinon amount_remaining
 *  = prix − payé. Corrige ce que le site, l'app ou Dzaryx écrivent, pour que TOUS les écrans/rappels lisent le même chiffre. */
export async function repairPayments(): Promise<string> {
  const { data, error } = await supabase.from('bookings').select('id, client_name, status, start_date, final_price, paid_amount, amount_remaining, payment_status').not('final_price', 'is', null);
  if (error) return `erreur ${error.message}`;
  const fixed: string[] = [];
  for (const b of (data ?? []) as Array<{ id: string; client_name: string; status: string | null; start_date: string | null; final_price: number | null; paid_amount: number | null; amount_remaining: number | null; payment_status: string | null }>) {
    const dead = /^(REJECTED|CANCELLED)$/i.test(b.status ?? '');   // demande refusée/annulée : personne ne doit rien
    const paid = paidOf(b), due = dead ? 0 : dueOf(b);
    const patch: Record<string, number | string> = {};
    // voiture récupérée = tout payé → le statut passe « Payé » (les rappels d'impayés s'arrêtent tout seuls)
    if (pickedUp(b) && String(b.payment_status ?? '').toUpperCase() !== 'PAID') patch['payment_status'] = 'PAID';
    if ((Number(b.paid_amount) || 0) !== paid) patch['paid_amount'] = paid;
    if (b.amount_remaining == null || Number(b.amount_remaining) !== due) patch['amount_remaining'] = due;
    if (!Object.keys(patch).length) continue;
    const { error: e } = await supabase.from('bookings').update(patch).eq('id', b.id);
    if (!e) fixed.push(`${b.client_name} ${JSON.stringify(patch)}`);
  }
  return fixed.length ? `${fixed.length} corrigée(s) : ${fixed.join(' ; ')}` : 'rien à corriger';
}

/** Jours OFFERTS au client (note « 🎁 N jour(s) offert(s) » posée par update_booking free_days) :
 *  le client ne les paie pas, mais le propriétaire est payé par Kouider → déduits de SON bénéfice (Kouider 07/11). */
export function offeredDays(notes?: string | null): number {
  let n = 0;
  for (const m of String(notes ?? '').matchAll(/🎁\s*(\d+)\s*jours?\s*offerts?/gi)) n += Number(m[1]);
  return n;
}

export function computeBookingFinancials(b: {
  final_price:          number | null;
  client_price_per_day: number | null;
  owner_price_per_day:  number | null;
  start_date:           string;
  end_date:             string;
  nb_days?:             number | null;
  paid_amount?:         number | null;
  rented_by?:           string | null;
  discount_applied?:    number | null;
  notes?:               string | null;
  created_at?:          string | null;
  solo?:                boolean;
  forced?:              boolean;            // location mise en 50/50 par Kouider
}): {
  nb_days:              number;
  client_price_per_day: number | null;
  owner_price_per_day:  number | null;
  final_price:          number | null;
  owner_total:          number | null;
  kouider_profit:       number | null;
  fik_margin:           number | null;
  karim_share:          number | null;
  split:                boolean;
  paid_amount:          number;
  discount_applied:     number;
  price_source:         'explicit' | 'computed' | 'missing';
  data_complete:        boolean;
} {
  // Jours = tranches de 24 h (rentalDays). Fallback si nb_days absent.
  const nb_days = rentalDays(b.start_date, b.end_date, b.nb_days);
  const paid_amount     = b.paid_amount     ?? 0;
  const discount_applied = b.discount_applied ?? 0;
  const rentedBy        = b.rented_by       ?? 'Kouider';

  // ── client_ppd (prix négocié réel — jamais catalogue) ──
  let client_price_per_day: number | null;
  let price_source: 'explicit' | 'computed' | 'missing';

  if (b.client_price_per_day != null && b.client_price_per_day > 0) {
    client_price_per_day = b.client_price_per_day;
    price_source = 'explicit';
  } else if (b.final_price != null && b.final_price > 0) {
    client_price_per_day = Math.round((b.final_price / nb_days) * 100) / 100;
    price_source = 'computed';
  } else {
    client_price_per_day = null;
    price_source = 'missing';
  }

  // ── owner_ppd (prix Houari réel — jamais catalogue) ──
  const owner_price_per_day: number | null =
    (b.owner_price_per_day != null && b.owner_price_per_day > 0)
      ? b.owner_price_per_day
      : null;

  // ── Totaux ──
  const final_price = client_price_per_day != null
    ? Math.round(client_price_per_day * nb_days * 100) / 100
    : (b.final_price ?? null);

  const freeDays = offeredDays(b.notes);   // payés au proprio par Kouider, pas par le client
  const owner_total = owner_price_per_day != null
    ? Math.round(owner_price_per_day * (nb_days + freeDays) * 100) / 100
    : null;

  // Profit Kouider = 0 pour les résa Houari (connu); null si owner_ppd manquant
  const fik_margin =
    rentedBy === 'Houari'
      ? 0
      : (client_price_per_day != null && owner_price_per_day != null)
        ? Math.round(((client_price_per_day - owner_price_per_day) * nb_days - owner_price_per_day * freeDays) * 100) / 100
        : null;

  const data_complete = client_price_per_day != null && owner_price_per_day != null;

  // 29/11 : marge partagée 50/50 avec Karim pour ce qui est créé depuis le 29/11 (hors Houari bof) — fik-split.ts
  const split = splitApplies({ created_at: b.created_at, notes: b.notes, rented_by: rentedBy, solo: b.solo, forced: b.forced });
  const karim_share = splitMargin(fik_margin, split).karim;
  const kouider_profit = viewerShare(fik_margin, split);

  return {
    nb_days, client_price_per_day, owner_price_per_day,
    final_price, owner_total, kouider_profit, fik_margin, karim_share, split,
    paid_amount, discount_applied, price_source, data_complete,
  };
}

// ── Financial report ──────────────────────────────────────────────────────────

/** Part d'une location qui tombe dans la période (tranches de 24 h, le jour du retour ne compte pas) — même règle que l'outil
 *  de Dzaryx (phase5-finance periodShare). */
function shareIn(start: string, end: string, from: string, to: string): number {
  const d = (x: string) => Date.parse(`${x.slice(0, 10)}T12:00:00Z`) / 86_400_000;
  const s = d(start), e = Math.max(d(end), d(start) + 1);
  const inside = Math.max(0, Math.min(e, d(to) + 1) - Math.max(s, d(from)));
  return e - s > 0 ? Math.min(1, inside / (e - s)) : 1;
}

export async function getFinancialReport(year: number, month?: number): Promise<FinancialReport> {
  let startDate: string;
  let endDate:   string;
  let period:    string;

  if (month) {
    const mm = String(month).padStart(2, '0');
    startDate = `${year}-${mm}-01`;
    endDate   = `${year}-${mm}-${new Date(year, month, 0).getDate()}`;
    period    = `${mm}/${year}`;
  } else {
    startDate = `${year}-01-01`;
    endDate   = `${year}-12-31`;
    period    = String(year);
  }

  const { data, error } = await supabase
    .from('bookings')
    .select('id, client_name, start_date, end_date, nb_days, final_price, client_price_per_day, owner_price_per_day, discount_applied, paid_amount, payment_status, rented_by, status, currency, notes, created_at, car_id, cars(name)')
    .in('status', ['CONFIRMED', 'COMPLETED', 'ACTIVE'])
    .lte('start_date', endDate)
    .gte('end_date',   startDate)
    .order('start_date');

  if (error) throw new Error(`Financial report failed: ${error.message}`);

  const raw = (data ?? [] as unknown[]) as Array<{
    id: string; client_name: string; start_date: string; end_date: string;
    nb_days?: number | null; final_price: number | null;
    client_price_per_day?: number | null; owner_price_per_day?: number | null;
    discount_applied?: number | null; notes?: string | null; created_at?: string | null; car_id?: string | null;
    paid_amount?: number | null; payment_status?: string | null;
    rented_by?: string | null; status: string; currency?: string | null;
    cars?: { name: string } | { name: string }[] | null;
  }>;

  // 13/11 (Kouider) : bénéfice réel noté à la main sur le site (ex. 15 000 DA) = le bénéfice que Dzaryx utilise aussi
  const rp = await import('./real-profit.js').catch(() => null);
  const pcfg = rp ? await rp.profitCfg().catch(() => null) : null;
  const manualById = new Map<string, number>();
  if (rp && pcfg) for (const b of raw) { const m = rp.manualProfitEur(pcfg, b.id); if (m != null) manualById.set(b.id, m); }
  const owners = await carOwners();   // 29/11 : propriétaire de chaque voiture ; « à moi seul » (Houari Douba) → pas de partage Karim
  const { itemMode } = await import('../auth/assoc-scope.js'), { bookingMode } = await import('./supabase.js');
  const sharedCar = (id: string) => owners.get(id)?.share_karim === true || ['mine', '50'].includes(itemMode('cars', id) ?? '');   // 18/12 soir : rien n'est partagé par défaut
  const result: FinancialBooking[] = raw.map(b => {
    const carObj = Array.isArray(b.cars) ? b.cars[0] : b.cars;
    const calc   = computeBookingFinancials({
      ...b,
      solo:                 !b.car_id || !sharedCar(b.car_id),
      forced:               ['mine', '50'].includes(bookingMode(b.id) ?? ''),   // choisi par Kouider, ou amené par l'associé
      client_price_per_day: b.client_price_per_day ?? null,
      owner_price_per_day:  b.owner_price_per_day  ?? null,
      discount_applied:     b.discount_applied      ?? null,
    });
    return {
      id:                   b.id,
      client_name:          b.client_name,
      car_id:               b.car_id ?? null,
      car_name:             carObj?.name ?? 'Inconnu',
      start_date:           b.start_date,
      end_date:             b.end_date,
      nb_days:              calc.nb_days,
      final_price:          calc.final_price,
      client_price_per_day: calc.client_price_per_day,
      owner_price_per_day:  calc.owner_price_per_day,
      owner_total:          calc.owner_total,
      rented_by:            b.rented_by ?? 'Kouider',
      status:               b.status,
      payment_status:       b.payment_status ?? 'PENDING',
      // 15/11 : paid_amount reste figé sur l'acompte quand la résa passe « Payé » (Belarbi 75/150, Abdelkader 120/720 PAID)
      // → une résa PAID est encaissée en entier, sinon « reste à encaisser » invente des dettes.
      paid_amount:          paidOf({ final_price: calc.final_price, paid_amount: calc.paid_amount, payment_status: b.payment_status, start_date: b.start_date, status: b.status }),
      // bénéfice réel noté à la main = marge entière → partagée pareil
      kouider_profit:       manualById.has(b.id) ? viewerShare(manualById.get(b.id)!, calc.split) : calc.kouider_profit,
      fik_margin:           manualById.get(b.id) ?? calc.fik_margin,
      karim_share:          manualById.has(b.id) ? splitMargin(manualById.get(b.id)!, calc.split).karim : calc.karim_share,
      split:                calc.split,
      solo:                 !calc.split,
      owner_name:           (b.car_id && owners.get(b.car_id)?.name) || null,
      discount_applied:     calc.discount_applied,
      price_source:         calc.price_source,
      data_complete:        calc.data_complete,
      currency:             (b.currency ?? 'EUR').toUpperCase(),
    };
  }).filter(b => !inAssociateContext() || b.split);   // l'associé : seulement les bénéfices où il a une part

  // Séparation par devise : les totaux EUR (historique) excluent les locations DZD,
  // pour ne RIEN changer aux chiffres existants. Le DZD est compté à part.
  const eur = result.filter(b => b.currency !== 'DZD');
  const dzdList = result.filter(b => b.currency === 'DZD');

  // 09/11 : une location à cheval sur 2 mois (29/10 → 10/11, 440 €) était comptée EN ENTIER dans octobre ET dans novembre sur
  // l'écran CA de l'app (880 € au total pour 440 €), alors que Dzaryx annonçait 330 € au téléphone (outil au prorata).
  // Même règle partout : les TOTAUX de la période sont au prorata des jours ; la liste des réservations garde les montants entiers.
  const sh = new Map(result.map(b => [b.id, shareIn(b.start_date, b.end_date, startDate, endDate)]));
  const w = (b: FinancialBooking) => sh.get(b.id) ?? 1;
  for (const b of result) b.share = Math.round(w(b) * 1000) / 1000;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const kouiderBookings   = eur.filter(b => b.rented_by !== 'Houari').length;
  const houariBookings    = eur.filter(b => b.rented_by === 'Houari').length;
  const grossCA           = r2(eur.reduce((s, b) => s + (b.final_price ?? 0) * w(b), 0));
  const ownerTotal        = r2(eur.reduce((s, b) => s + (b.owner_total ?? 0) * w(b), 0));
  // Houari revenue = owner_total des resas Kouider + CA complet des resas Houari directes
  const houariRevenue     = r2(eur.reduce((s, b) => {
    if (b.owner_total != null) return s + b.owner_total * w(b);
    if (b.rented_by === 'Houari') return s + (b.final_price ?? 0) * w(b);
    return s;
  }, 0));
  const kouiderProfit     = r2(eur.reduce((s, b) => s + (b.kouider_profit ?? 0) * w(b), 0));
  const fikMargin         = r2(eur.reduce((s, b) => s + (b.fik_margin ?? 0) * w(b), 0));
  const karimShare        = r2(eur.reduce((s, b) => s + (b.karim_share ?? 0) * w(b), 0));
  const byOwner = new Map<string, number>();
  for (const b of eur) if (b.owner_total != null && b.rented_by !== 'Houari') byOwner.set(b.owner_name || 'Propriétaire', (byOwner.get(b.owner_name || 'Propriétaire') ?? 0) + b.owner_total * w(b));
  const ownersBreakdown = [...byOwner].map(([name, total]) => ({ name, total: r2(total) })).sort((a, b) => b.total - a.total);
  const encaisse          = r2(eur.reduce((s, b) => s + b.paid_amount * w(b), 0));
  // « à encaisser » = ce que le client doit encore, en entier : une dette ne se découpe pas par mois
  const aEncaisser        = eur.reduce((s, b) => s + Math.max(0, (b.final_price ?? 0) - b.paid_amount), 0);
  const missingOwnerPrice = eur.filter(b => b.owner_price_per_day === null && b.rented_by !== 'Houari').length;
  const missingClientPrice = eur.filter(b => b.price_source === 'missing').length;

  const dzd = {
    ca:            Math.round(dzdList.reduce((s, b) => s + (b.final_price ?? 0), 0) * 100) / 100,
    houariCA:      Math.round(dzdList.filter(b => b.rented_by === 'Houari').reduce((s, b) => s + (b.final_price ?? 0), 0) * 100) / 100,
    // CA + bénéfice DZD de Kouider (locations Kouider en dinars — déduit le prix proprio)
    kouiderCA:     Math.round(dzdList.filter(b => b.rented_by !== 'Houari').reduce((s, b) => s + (b.final_price ?? 0), 0) * 100) / 100,
    kouiderProfit: Math.round(dzdList.reduce((s, b) => s + (b.kouider_profit ?? 0), 0) * 100) / 100,
    encaisse:      Math.round(dzdList.reduce((s, b) => s + b.paid_amount, 0) * 100) / 100,
    aEncaisser:    Math.round(dzdList.reduce((s, b) => s + Math.max(0, (b.final_price ?? 0) - b.paid_amount), 0) * 100) / 100,
    bookings:      dzdList.length,
  };

  return {
    period, totalBookings: result.length,
    kouiderBookings, houariBookings,
    grossCA, ownerTotal, houariRevenue, kouiderProfit, fikMargin, karimShare, ownersBreakdown,
    encaisse, aEncaisser,
    missingOwnerPrice, missingClientPrice,
    bookings: result,
    dzd,
  };
}

// ── Formatted report ──────────────────────────────────────────────────────────

export function formatFinancialReport(report: FinancialReport): string {
  const lines: string[] = [
    `📊 RAPPORT FINANCIER — ${report.period}`,
    `Total: ${report.totalBookings} réservations (Kouider: ${report.kouiderBookings} | Houari: ${report.houariBookings})`,
    ``,
    `💰 CA BRUT (prix réels clients):   ${report.grossCA}€`,
    `🏢 Part des propriétaires (prix proprio × jours): ${report.ownerTotal}€${report.ownersBreakdown.length ? ` — ${report.ownersBreakdown.map(o => `${o.name} ${o.total}€`).join(', ')}` : ''}`,
    ...(report.karimShare > 0
      ? [`🤝 MARGE FIK (avant partage):       ${report.fikMargin}€`, `👤 Part ${assocName()} (50 % pendant qu'il est associé): ${report.karimShare}€`]
      : []),
    `✅ BÉNÉFICE KOUIDER NET:            ${report.kouiderProfit}€`,
    ``,
    `📥 Encaissé:    ${report.encaisse}€`,
    `⏳ À encaisser: ${report.aEncaisser}€`,
  ];

  if (report.missingOwnerPrice > 0) {
    lines.push(
      ``,
      `⚠️ DONNÉES MANQUANTES: ${report.missingOwnerPrice} réservation(s) sans owner_price_per_day`,
      `   → bénéfice partiel (les réservations sans prix Houari sont exclues du calcul)`,
      `   → renseignez owner_price_per_day dans Supabase pour un calcul complet`,
    );
  }
  if (report.missingClientPrice > 0) {
    lines.push(
      ``,
      `❌ PRIX CLIENT MANQUANT: ${report.missingClientPrice} réservation(s) sans client_price_per_day ni final_price`,
      `   → Impossible de calculer sans données financières réelles`,
    );
    const missing = report.bookings.filter(b => b.price_source === 'missing');
    for (const b of missing) {
      lines.push(`  → ${b.client_name} | ${b.car_name} | ${b.start_date}`);
    }
  }

  lines.push(``, `DÉTAIL:`);
  for (const b of report.bookings) {
    const srcTag    = b.price_source === 'explicit' ? '' : b.price_source === 'computed' ? ' [calculé]' : ' [❌MANQUANT]';
    const profitTag = b.rented_by === 'Houari'
      ? 'Houari 100%'
      : b.kouider_profit != null
        ? (b.split ? `marge ${b.fik_margin}€ → K+${b.kouider_profit}€ / ${assocName()}+${b.karim_share}€` : `K+${b.kouider_profit}€`)
        : '❓profit inconnu (owner_ppd manquant)';
    const clientPpd = b.client_price_per_day != null ? `${b.client_price_per_day}€/j` : '❓';
    const ownerPpd  = b.owner_price_per_day  != null ? `${b.owner_price_per_day}€/j`  : '❓';
    lines.push(
      `- ${b.client_name} | ${b.car_name} | ${b.nb_days}j` +
      ` | client: ${clientPpd} — Houari: ${ownerPpd}` +
      ` | Total: ${b.final_price ?? '?'}€ | [${profitTag}]${srcTag}`,
    );
  }

  return lines.join('\n');
}
