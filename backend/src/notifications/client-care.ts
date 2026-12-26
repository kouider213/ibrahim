// Soin des clients et du parc, avec les appels de Dzaryx quand ça compte :
// - clientRisk : historique d'un client (notes, impayés, dégâts) affiché à chaque nouvelle réservation
// - recordCarKm : kilométrage relevé (état des lieux / dicté) → prochaine vidange, alerte + appel si proche
// - jobBirthdays : anniversaires des clients (date de naissance lue sur passeport/permis) → message WhatsApp prêt + appel
// - jobReviewWhatsapp : remerciement + lien d'avis Google envoyé tout seul sur WhatsApp le lendemain du retour (05/11)
// - fidélité : à partir de la 3e location, -LOYALTY_DISCOUNT % (signalé à chaque nouvelle réservation + message prêt
//   au client après sa 2e location terminée, dans jobReviewWhatsapp)
// - jobFlashOffer : voiture libre le week-end qui vient → offre flash prête pour les anciens clients de ce type de voiture
import { isOwnWa } from '../integrations/rental-rules.js';
import { supabase } from '../integrations/supabase.js';
import { kvGet, kvSet } from '../integrations/app-store.js';
import { emitProactive } from './mobile-push.js';
import { autoCall } from './auto-call.js';

const TZ = 'Africa/Algiers';
const GOOGLE_REVIEW_URL = 'https://g.page/r/CSluTI58e1CwEBM/review';  // même lien que le site (lib/google.js)
export const BIRTHDAY_DISCOUNT = 10;  // % proposé dans le message d'anniversaire
export const LOYALTY_DISCOUNT = 10;   // % à partir de la 3e location
export const FLASH_DISCOUNT = 10;     // % de l'offre flash « voiture libre ce week-end »
const SERVICE_WARN_KM = 1000;

const phoneKey = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : ''; };

/** 16/12 : clients de test (« 1340101104104 »), numéro de FIK saisi à la place du client → pas de lien. */
export function realPhone(d: string): boolean {
  if (d.length < 9 || d.length > 14 || d.startsWith('0') || isOwnWa(d)) return false;
  if (d.startsWith('213')) return /^213[5-7]\d{8}$/.test(d);
  if (d.startsWith('33') || d.startsWith('32')) return d.length === 11 || (d.startsWith('32') && d.length === 10);
  return d.startsWith('1') ? d.length === 11 : true;
}

/** Lien wa.me avec message pré-rempli (numéro local algérien 0X… → +213). '' si pas de numéro. */
export function waLink(phone: string | null | undefined, text: string): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 10 && /^04[5-9]/.test(d)) d = `32${d.slice(1)}`;   // 16/12 : 0491… = mobile belge, pas algérien
  else if (d.length === 10 && d.startsWith('0')) d = `213${d.slice(1)}`;
  if (!realPhone(d)) return '';
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

function today(): { ymd: string; dd: number; mm: number; yyyy: number } {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const [yyyy, mm, dd] = ymd.split('-').map(Number) as [number, number, number];
  return { ymd, dd, mm, yyyy };
}

// ── 1. Client à risque ───────────────────────────────────────────────────────

type PastBooking = { id: string; client_name: string; client_phone: string | null; status: string; end_date: string; payment_status: string | null; notes: string | null; cars?: { name: string } | { name: string }[] | null };

export interface ClientRisk { level: 'nouveau' | 'ok' | 'attention' | 'risque'; text: string; spoken: string }

export async function clientRisk(name: string, phone?: string | null): Promise<ClientRisk> {
  if (!name?.trim()) return { level: 'nouveau', text: '', spoken: '' };
  const pk = phoneKey(phone);
  const cleanName = name.replace(/[,()"%*]/g, ' ').replace(/\s+/g, ' ').trim();
  const { data } = await supabase.from('bookings')
    .select('id, client_name, client_phone, status, end_date, payment_status, notes, cars(name)')
    .in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED'])
    .or(pk ? `client_phone.ilike.%${pk},client_name.ilike.${cleanName}` : `client_name.ilike.${cleanName}`)
    .order('start_date', { ascending: false }).limit(30);
  const past = (data ?? []) as PastBooking[];
  if (!past.length) return { level: 'nouveau', text: `🆕 ${cleanName} : nouveau client (aucune location passée).`, spoken: '' };

  const { ymd } = today();
  const issues: string[] = [];
  const unpaid = past.filter(b => b.end_date < ymd && (b.payment_status ?? 'UNPAID') !== 'PAID');
  if (unpaid.length) issues.push(`${unpaid.length} location(s) terminée(s) pas soldée(s)`);

  const stars: number[] = [];
  for (const b of past) {
    const m = (b.notes ?? '').match(/\[NOTE CLIENT\]\s*(⭐+)/u);
    if (m) stars.push([...m[1]!].filter(c => c === '⭐').length);
  }
  const low = stars.filter(s => s <= 2).length;
  if (low) issues.push(`${low} mauvaise(s) note(s)`);

  // Mots inquiétants dans les notes, sauf si la note client est bonne (≥ 4 ⭐ : « sans retard, caution rendue »…)
  const flagged = past.filter(b => {
    const n = b.notes ?? '';
    const s = n.match(/\[NOTE CLIENT\]\s*(⭐+)/u);
    if (s && [...s[1]!].filter(c => c === '⭐').length >= 4) return false;
    return /retard|impay|d[ée]g[âa]t|accident|probl[eè]me|arnaque/i.test(n.replace(/sans (retard|probl[eè]me|d[ée]g[âa]t)|aucun (retard|probl[eè]me|d[ée]g[âa]t)/gi, ''));
  });
  const { data: states } = await supabase.from('vehicle_states').select('id').eq('state_type', 'after').eq('damage_detected', true).ilike('client_name', cleanName);
  if (states?.length) issues.push(`${states.length} dégât(s) constaté(s) au retour`);

  const avg = stars.length ? (stars.reduce((a, b) => a + b, 0) / stars.length).toFixed(1) : null;
  const history = `${past.length} location(s)${avg ? `, note moyenne ${avg}/5` : ''}`;
  // Fidélité : ≥ 2 locations terminées → la prochaine (la 3e, 4e…) a droit à la remise
  const done = past.filter(b => b.status === 'COMPLETED' || b.end_date < ymd).length;
  const loyal = done >= 2
    ? `\n🎁 FIDÉLITÉ : ce sera sa ${done + 1}e location → -${LOYALTY_DISCOUNT} % à appliquer (montant en € dans discount_applied) et à lui annoncer.` : '';
  if (issues.length) {
    return {
      level: 'risque',
      text: `⚠️ CLIENT À RISQUE — ${cleanName} : ${history}. ${issues.join(', ')}.\n👉 Conseil : caution plus haute ou paiement d'avance avant de remettre les clés.`,  // pas de remise fidélité
      spoken: `Attention, ${cleanName} est un client à risque : ${issues.join(', ')}.`,
    };
  }
  if (flagged.length) {
    const notes = flagged.slice(0, 2).map(b => (b.notes ?? '').slice(0, 80)).join(' | ');
    return { level: 'attention', text: `🟡 ${cleanName} : ${history}. Remarques passées : ${notes}${loyal}`, spoken: `Petite remarque sur ${cleanName} dans ses anciennes locations.` };
  }
  return { level: 'ok', text: `✅ ${cleanName} : client connu, ${history}, rien à signaler.${loyal}`,
    spoken: past.length > 1 ? `C'est un client fidèle, ${past.length} locations sans problème${loyal ? `, il a droit à ${LOYALTY_DISCOUNT} pour cent de remise fidélité` : ''}.` : `Il a déjà loué une fois chez toi, sans problème.` };
}

/**
 * Lien WhatsApp prêt à envoyer à un client (pendant un appel : « envoie à Karim que la voiture est prête »).
 * Le numéro vient de ses réservations. Plusieurs clients du même nom → on demande lequel.
 */
export async function clientWhatsappLink(name: string, text: string, phone?: string | null): Promise<{ ok: boolean; text: string; link?: string; client?: string }> {
  const msg = text.trim();
  if (!msg) return { ok: false, text: 'Message vide : que faut-il lui écrire ?' };
  if (phone && waLink(phone, msg)) return { ok: true, text: `Lien prêt pour ${name || phone}.`, link: waLink(phone, msg), client: name || phone };
  const clean = name.replace(/[,()"%*]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return { ok: false, text: 'Quel client ?' };
  const { data } = await supabase.from('bookings').select('client_name, client_phone, start_date')
    .ilike('client_name', `%${clean}%`).not('client_phone', 'is', null)
    .order('start_date', { ascending: false }).limit(40);
  const byPhone = new Map<string, { name: string; phone: string }>();
  for (const b of (data ?? []) as { client_name: string; client_phone: string }[]) {
    const k = phoneKey(b.client_phone);
    if (k && !byPhone.has(k)) byPhone.set(k, { name: b.client_name, phone: b.client_phone });
  }
  const found = [...byPhone.values()];
  if (!found.length) return { ok: false, text: `Je n'ai pas de numéro pour « ${clean} » dans les réservations. Demande-lui le numéro.` };
  const exact = found.filter(f => f.name.trim().toLowerCase() === clean.toLowerCase());
  const pick = exact.length === 1 ? exact[0]! : found.length === 1 ? found[0]! : null;
  if (!pick) return { ok: false, text: `Plusieurs clients « ${clean} » : ${found.slice(0, 5).map(f => `${f.name} (…${phoneKey(f.phone).slice(-3)})`).join(', ')}. Lequel ?` };
  const link = waLink(pick.phone, msg);
  if (!link) return { ok: false, text: `Le numéro de ${pick.name} n'est pas valide (${pick.phone}).` };
  return { ok: true, text: `Lien prêt pour ${pick.name}.`, link, client: pick.name };
}

// ── 2. Kilométrage → prochaine vidange ───────────────────────────────────────

type CarKm = { id: string; name: string; current_km: number | null; last_service_km: number | null; next_service_km: number | null; service_interval_km: number | null };

/** Enregistre le km au compteur et retourne une ligne sur la prochaine vidange (alerte + appel si ≤ 1000 km ou dépassée). */
export async function recordCarKm(carName: string, km: number): Promise<string> {
  if (!Number.isFinite(km) || km <= 0) return '';
  // 05/11 banc : « fiat 500x » ne trouvait pas « Fiat 500 X » (ilike avec espace) → comparaison sans espaces ni accents
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const { data: allCars } = await supabase.from('cars').select('id, name, current_km, last_service_km, next_service_km, service_interval_km');
  const want = norm(carName);
  const all = (allCars ?? []) as CarKm[];
  const cars = want ? (all.filter(c => norm(c.name) === want).length ? all.filter(c => norm(c.name) === want) : all.filter(c => norm(c.name).includes(want) || want.includes(norm(c.name)))) : [];
  const car = cars.find(c => norm(c.name) === want) ?? (cars.length === 1 ? cars[0] : undefined);
  if (!car) return cars.length ? `⚠️ Km non enregistré : plusieurs voitures « ${carName} » (${cars.map(c => c.name).join(', ')}). Laquelle ?` : `⚠️ Km non enregistré : voiture « ${carName} » introuvable.`;
  if (car.current_km && km < car.current_km - 50) return `⚠️ Km non enregistré : ${km.toLocaleString('fr-FR')} km est inférieur au dernier relevé (${car.current_km.toLocaleString('fr-FR')} km). Vérifie le compteur.`;

  const { error } = await supabase.from('cars').update({ current_km: Math.round(km) }).eq('id', car.id);
  if (error) return `⚠️ Km non enregistré : ${error.message}`;
  const kmTxt = `${Math.round(km).toLocaleString('fr-FR')} km`;

  const nextKm = car.next_service_km ?? (car.last_service_km != null ? car.last_service_km + (car.service_interval_km ?? 10_000) : null);
  if (nextKm == null) return `🔧 ${car.name} : ${kmTxt} enregistrés. Je ne connais pas sa dernière vidange : dis-moi à combien de km elle a été faite pour que je te prévienne de la prochaine.`;

  const left = nextKm - km;
  if (left > SERVICE_WARN_KM) return `🔧 ${car.name} : ${kmTxt} enregistrés. Prochaine vidange dans ${Math.round(left).toLocaleString('fr-FR')} km.`;
  const line = left <= 0
    ? `🔴 ${car.name} : ${kmTxt} — vidange DÉPASSÉE de ${Math.round(-left).toLocaleString('fr-FR')} km (prévue à ${nextKm.toLocaleString('fr-FR')} km).`
    : `🟡 ${car.name} : ${kmTxt} — vidange dans ${Math.round(left).toLocaleString('fr-FR')} km (à ${nextKm.toLocaleString('fr-FR')} km).`;
  emitProactive(line, 'alert', `${line}\nPrévois-la avant la prochaine location. Une fois faite, dis-moi « vidange faite sur la ${car.name} à X km ».`, 'kouider', 'fleet');
  void autoCall(`service-km:${car.id}:${nextKm}`, left <= 0
    ? `La ${car.name} a dépassé sa vidange de ${Math.round(-left)} kilomètres. Il faut la faire avant de la relouer.`
    : `La ${car.name} arrive à sa vidange, il reste ${Math.round(left)} kilomètres. Pense à la prévoir.`, { level: 'normal' });
  return line;
}

// ── 3. Anniversaires ─────────────────────────────────────────────────────────

/** Jour/mois d'une date de naissance lue par OCR : 07.12.1987, 07/12/1987, 1987-12-07. */
export function parseDob(s: unknown): { dd: number; mm: number; yyyy: number } | null {
  const v = String(s ?? '').trim();
  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return { yyyy: +m[1]!, mm: +m[2]!, dd: +m[3]! };
  m = v.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/);
  if (m) { const y = +m[3]!; return { dd: +m[1]!, mm: +m[2]!, yyyy: y < 100 ? (y > 30 ? 1900 + y : 2000 + y) : y }; }
  return null;
}

function birthdayText(first: string, lang: string): string {
  if (lang === 'ar') return `عيد ميلاد سعيد ${first}! 🎂 كل فريق Fik Conciergerie يتمنى لك يوماً رائعاً. بهذه المناسبة: خصم ${BIRTHDAY_DISCOUNT}% على إيجارك القادم. — Kouider, Fik Conciergerie`;
  if (lang === 'en') return `Happy birthday ${first}! 🎂 The whole Fik Conciergerie team wishes you a great day. As a gift: ${BIRTHDAY_DISCOUNT}% off your next rental. — Kouider, Fik Conciergerie`;
  return `Joyeux anniversaire ${first} ! 🎂 Toute l'équipe Fik Conciergerie vous souhaite une excellente journée. Pour l'occasion : -${BIRTHDAY_DISCOUNT}% sur votre prochaine location. — Kouider, Fik Conciergerie`;
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase());

export async function jobBirthdays(): Promise<void> {
  const { dd, mm, yyyy } = today();
  const { data } = await supabase.from('client_documents').select('client_name, client_phone, booking_id, extracted_data').not('extracted_data', 'is', null).limit(2000);
  const seen = new Set<string>();
  const found: Array<{ name: string; first: string; age: number | null; phone: string | null; lang: string }> = [];
  for (const d of (data ?? []) as Array<{ client_name: string; client_phone: string | null; booking_id: string | null; extracted_data: Record<string, unknown> | string | null }>) {
    const x = (typeof d.extracted_data === 'string' ? (() => { try { return JSON.parse(d.extracted_data as string); } catch { return {}; } })() : d.extracted_data ?? {}) as Record<string, unknown>;
    const dob = parseDob(x['date_naissance'] ?? x['dob'] ?? x['birth_date']);
    if (!dob || dob.dd !== dd || dob.mm !== mm) continue;
    const surname = String(x['nom'] ?? '').trim();
    const first = titleCase(String(x['prénom'] ?? x['prenom'] ?? d.client_name).split(/[,\s]/)[0] || d.client_name);
    const key = `${dob.dd}-${dob.mm}-${dob.yyyy}|${first}`.toLowerCase();  // passeport + permis du même client = 1 seul
    if (seen.has(key)) continue;
    seen.add(key);

    // Téléphone + langue : réservation liée, sinon dernière réservation au même nom
    let phone = phoneKey(d.client_phone) ? d.client_phone : null;
    let lang = 'fr';
    const q = d.booking_id
      ? supabase.from('bookings').select('client_phone, client_lang').eq('id', d.booking_id)
      : supabase.from('bookings').select('client_phone, client_lang').ilike('client_name', `%${surname || d.client_name}%`).order('start_date', { ascending: false });
    const { data: bk } = await q.limit(1);
    const b = (bk ?? [])[0] as { client_phone: string | null; client_lang: string | null } | undefined;
    if (b) { phone ??= b.client_phone; lang = b.client_lang ?? 'fr'; }
    found.push({ name: titleCase(`${first} ${surname}`.trim()), first, age: dob.yyyy > 1900 ? yyyy - dob.yyyy : null, phone, lang });
  }
  if (!found.length) return;

  const fresh = [];
  for (const f of found) {
    const k = `birthday:${yyyy}:${f.name.toLowerCase()}`;
    if (await kvGet(k)) continue;
    await kvSet(k, '1', 2 * 86_400);
    fresh.push(f);
  }
  if (!fresh.length) return;

  const lines = fresh.map(f => {
    const link = waLink(f.phone, birthdayText(f.first, f.lang));
    return `🎂 ${f.name}${f.age ? ` (${f.age} ans)` : ''}\n${link ? `👉 Envoyer sur WhatsApp : ${link}` : `Pas de numéro connu — message :\n${birthdayText(f.first, f.lang)}`}`;
  });
  const text = [`🎂 Anniversaire${fresh.length > 1 ? 's' : ''} de client${fresh.length > 1 ? 's' : ''} aujourd'hui — message prêt (-${BIRTHDAY_DISCOUNT}% sur la prochaine location) :`, ...lines].join('\n\n');
  emitProactive(`🎂 Anniversaire : ${fresh.map(f => f.name).join(', ')}`, 'reminder', text, 'kouider');
  const names = fresh.map(f => f.name);
  void autoCall(`birthdays:${yyyy}-${mm}-${dd}`,
    `Aujourd'hui c'est l'anniversaire de ${names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0]}, un de tes clients. Je t'ai préparé le message WhatsApp avec ${BIRTHDAY_DISCOUNT} pour cent de remise, tu n'as qu'à l'envoyer.`, { level: 'normal' });
}

// ── 4. Demande d'avis par WhatsApp (clients sans email) ──────────────────────

function reviewText(first: string, _id: string, lang: string): string {
  const link = GOOGLE_REVIEW_URL;
  if (lang === 'ar') return `مرحباً ${first}، شكراً جزيلاً لثقتك في Fik Conciergerie 🙏 إذا كنت راضياً عن خدماتنا، لا تتردد في ترك تقييم على Google، فهو يساعدنا كثيراً: ${link}\n⭐ إذا أحد من عائلتك أو أصحابك كرى عندنا من طرفك (يعطينا اسمك)، تولي عندك الأولوية في الحجز في الصيف والعيد والعطل.\nنتمنى رؤيتك قريباً!`;
  if (lang === 'en') return `Hello ${first}, thank you so much for choosing Fik Conciergerie 🙏 If you were satisfied with our services, feel free to leave us a Google review, it really helps us: ${link}\n⭐ If a friend or relative rents with us on your behalf (they just give us your name), you get priority booking for summer, Eid and holidays.\nHope to see you again soon!`;
  return `Bonjour ${first}, merci beaucoup d'avoir choisi Fik Conciergerie pour votre location 🙏 Si vous avez été satisfait de nos services, n'hésitez pas à nous laisser un avis Google, ça nous aide énormément : ${link}\n⭐ Si un proche ou un ami loue chez nous de votre part (il nous donne simplement votre nom), vous aurez la priorité pour réserver l'été, à l'Aïd et pendant les vacances.\nAu plaisir de vous revoir très bientôt !`;
}

/** Location terminée hier → remerciement + lien d'avis Google ENVOYÉ AUTOMATIQUEMENT sur WhatsApp (Kouider 05/11).
 *  Tous les clients avec un numéro (avec ou sans email). PC cloud / WhatsApp injoignable → lien prêt à envoyer en 1 clic. */
export async function jobReviewWhatsapp(): Promise<void> {
  const y = new Date(Date.now() - 86_400_000);
  const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(y);
  const { data } = await supabase.from('bookings')
    .select('id, client_name, client_phone, client_email, client_lang, cars(name)')
    .eq('end_date', yesterday).is('review_request_sent_at', null)
    .in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED']);
  const ended = (data ?? []) as Array<{ id: string; client_name: string; client_phone: string | null; client_email: string | null; client_lang: string | null; cars?: { name: string } | { name: string }[] | null }>;
  await loyaltyNudges(ended).catch(e => console.error('[loyalty]', e));
  const todo = ended.filter(b => phoneKey(b.client_phone));
  if (!todo.length) return;

  const { sendWaDirect } = await import('../integrations/whatsapp-web.js');
  const sent: string[] = [], manual: string[] = [];
  for (const b of todo) {
    const first = titleCase(b.client_name.split(/\s/)[0] ?? b.client_name);
    const text = reviewText(first, b.id, b.client_lang ?? 'fr');
    const link = waLink(b.client_phone, text);
    if (!link) continue;
    const car = Array.isArray(b.cars) ? b.cars[0]?.name : b.cars?.name;
    const who = `${b.client_name}${car ? ` (${car})` : ''}`;
    const num = new URL(link).pathname.slice(1);   // numéro international déjà normalisé par waLink
    try {
      await sendWaDirect(num, text);
      sent.push(`✅ ${who}`);
    } catch (e) {
      console.error('[review-wa] envoi auto:', e instanceof Error ? e.message : e);
      manual.push(`⭐ ${who}\n👉 ${link}`);
    }
    await supabase.from('bookings').update({ review_request_sent_at: new Date().toISOString() }).eq('id', b.id);
  }
  if (!sent.length && !manual.length) return;
  const parts: string[] = [];
  if (sent.length) parts.push(`⭐ Location terminée hier : message de remerciement + lien d'avis Google envoyé sur WhatsApp à :\n${sent.join('\n')}`);
  if (manual.length) parts.push(`⚠️ WhatsApp injoignable, envoi pas fait. Appuie sur le lien, le message est prêt :\n\n${manual.join('\n\n')}`);
  emitProactive(`⭐ Avis Google : ${sent.length} envoyé(s)${manual.length ? `, ${manual.length} à envoyer` : ''}`, 'info', parts.join('\n\n'), 'kouider', 'bookings');
}

// ── 5. Fidélité : message après la 2e location terminée ──────────────────────

function loyaltyText(first: string, lang: string): string {
  if (lang === 'ar') return `شكراً ${first} على ثقتك المتجددة! 🙏 كعميل وفي، إيجارك القادم عند Fik Conciergerie بخصم ${LOYALTY_DISCOUNT}%. فقط أخبرنا بالتواريخ. — Kouider`;
  if (lang === 'en') return `Thank you ${first} for renting with us again! 🙏 As a loyal client, your next rental at Fik Conciergerie is ${LOYALTY_DISCOUNT}% off. Just send us your dates. — Kouider`;
  return `Merci ${first} pour votre fidélité ! 🙏 Comme vous avez déjà loué 2 fois chez nous, votre prochaine location chez Fik Conciergerie est à -${LOYALTY_DISCOUNT} %. Envoyez-nous simplement vos dates. — Kouider`;
}

/** Locations terminées hier : si c'est la 2e location du client, message « -10 % sur la prochaine » prêt à envoyer. */
async function loyaltyNudges(ended: Array<{ client_name: string; client_phone: string | null; client_lang: string | null }>): Promise<void> {
  const lines: string[] = [];
  for (const b of ended) {
    const pk = phoneKey(b.client_phone);
    if (!pk) continue;
    const { count } = await supabase.from('bookings').select('id', { count: 'exact', head: true })
      .in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED']).ilike('client_phone', `%${pk}`);
    if (count !== 2) continue;
    const k = `loyalty:${pk}`;
    if (await kvGet(k)) continue;
    await kvSet(k, '1', 365 * 86_400);
    const first = titleCase(b.client_name.split(/\s/)[0] ?? b.client_name);
    const link = waLink(b.client_phone, loyaltyText(first, b.client_lang ?? 'fr'));
    if (link) lines.push(`🎁 ${b.client_name} (2 locations)\n👉 ${link}`);
  }
  if (!lines.length) return;
  emitProactive(`🎁 Fidélité : ${lines.length} client(s) à prévenir de leur -${LOYALTY_DISCOUNT} %`, 'info',
    [`🎁 Ces clients viennent de finir leur 2e location : leur prochaine est à -${LOYALTY_DISCOUNT} %. Appuie sur le lien, WhatsApp s'ouvre avec le message :`, ...lines].join('\n\n'), 'kouider', 'bookings');
}

// ── 6. Offre flash : voiture libre le week-end qui vient ─────────────────────

type FlashCar = { id: string; name: string; category: string | null; base_price: number | null; resale_price: number | null; currency: string | null };

function flashText(first: string, car: string, price: string, lang: string): string {
  if (lang === 'ar') return `مرحباً ${first}! 🚗 ${car} متاحة نهاية هذا الأسبوع عند Fik Conciergerie: عرض خاص -${FLASH_DISCOUNT}% → ${price} في اليوم. أجبنا للحجز. — Kouider`;
  if (lang === 'en') return `Hello ${first}! 🚗 The ${car} this weekend at Fik Conciergerie: flash offer -${FLASH_DISCOUNT}% → ${price}/day. Reply to book it. — Kouider`;
  return `Bonjour ${first} ! 🚗 La ${car} ce week-end chez Fik Conciergerie : offre flash -${FLASH_DISCOUNT} % → ${price}/jour. Répondez à ce message pour la réserver. — Kouider`;
}

/**
 * Voitures libres du jeudi au samedi qui viennent (week-end algérien) → pour chacune, message prêt pour les anciens
 * clients qui ont loué ce type de voiture (même catégorie), sans ceux qui ont déjà une location à venir.
 * Rien n'est envoyé : Kouider appuie sur le lien s'il est d'accord.
 */
export async function flashOffers(maxPerCar = 4): Promise<{ text: string; count: number }> {
  const now = new Date();
  const dow = new Date(`${today().ymd}T12:00:00+01:00`).getUTCDay();
  const thu = new Date(now.getTime() + ((4 - dow + 7) % 7) * 86_400_000);
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
  const from = ymd(thu), to = ymd(new Date(thu.getTime() + 2 * 86_400_000));

  const [{ data: cars }, { data: busy }, { data: past }] = await Promise.all([
    supabase.from('cars').select('id, name, category, base_price, resale_price, currency').eq('available', true),
    supabase.from('bookings').select('car_id').in('status', ['PENDING', 'CONFIRMED', 'ACTIVE']).lte('start_date', to).gte('end_date', from),
    supabase.from('bookings').select('client_name, client_phone, client_lang, car_id, start_date, end_date, status').in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED']).order('start_date', { ascending: false }).limit(1000),
  ]);
  const taken = new Set(((busy ?? []) as { car_id: string }[]).map(b => b.car_id));
  // 16/12 : −10 % mangeait toute la marge (4 € de remise pour quelques euros de marge) → seulement si le bénéfice reste ≥ 3 €/jour
  const keepsMargin = (c: FlashCar) => !!c.resale_price && (!c.base_price || c.resale_price * (100 - FLASH_DISCOUNT) / 100 - c.base_price >= 3);
  const free = ((cars ?? []) as FlashCar[]).filter(c => !taken.has(c.id) && c.resale_price).filter(keepsMargin);
  if (!free.length) return { text: `Pas d'offre flash du ${from} au ${to} : soit les voitures sont louées, soit −${FLASH_DISCOUNT} % ne laisse plus assez de bénéfice.`, count: 0 };

  const catOf = new Map(((cars ?? []) as FlashCar[]).map(c => [c.id, (c.category ?? '').toLowerCase()]));
  const rows = (past ?? []) as Array<{ client_name: string; client_phone: string | null; client_lang: string | null; car_id: string; end_date: string; status: string }>;
  const upcoming = new Set(rows.filter(b => b.end_date >= today().ymd).map(b => phoneKey(b.client_phone)).filter(Boolean));
  const used = new Set<string>();  // un client = une seule offre
  const blocks: string[] = [];
  let count = 0;
  for (const car of free) {
    const cat = (car.category ?? '').toLowerCase();
    const price = `${Math.round(car.resale_price! * (100 - FLASH_DISCOUNT) / 100)} ${car.currency === 'DZD' ? 'DA' : '€'}`;
    const lines: string[] = [];
    for (const b of rows) {
      const pk = phoneKey(b.client_phone);
      if (!pk || used.has(pk) || upcoming.has(pk)) continue;
      if (b.car_id !== car.id && (!cat || catOf.get(b.car_id) !== cat)) continue;
      const first = titleCase(b.client_name.trim());   // nom complet : « Delli Faycel » = nom de famille d'abord
      const link = waLink(b.client_phone, flashText(first, car.name, price, b.client_lang ?? 'fr'));
      if (!link) continue;
      used.add(pk);
      lines.push(`• ${b.client_name} 👉 ${link}`);
      if (lines.length >= maxPerCar) break;
    }
    if (!lines.length) continue;
    count += lines.length;
    blocks.push(`🚗 ${car.name} (${car.category ?? '—'}) → ${price}/jour au lieu de ${car.resale_price} :\n${lines.join('\n')}`);
  }
  return {
    count,
    text: [`⚡ OFFRE FLASH — voitures sans location FIK du ${from} au ${to} (-${FLASH_DISCOUNT} %). Vérifie d'abord avec le propriétaire que la voiture est libre. Rien n'est envoyé : appuie sur un lien si tu es d'accord, WhatsApp s'ouvre avec le message.`, ...blocks].join('\n\n'),
  };
}

/** Mercredi matin : offre flash du week-end prête, si au moins un client à contacter. */
export async function jobFlashOffer(): Promise<string> {
  // 16/12 : fêtes (15/12 → 10/01) et été = presque complet, pas de remise
  const md = today().ymd.slice(5);
  if (md >= '12-10' || md <= '01-10' || (md >= '06-25' && md <= '09-05')) return 'haute saison : pas de remise';
  // 17/12 : aucune location enregistrée dans les 14 derniers jours = on ne SAIT pas ce qui est libre (les propriétaires louent aussi) → pas d'offre
  const { count: known } = await supabase.from('bookings').select('id', { count: 'exact', head: true }).in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED'])
    .gte('end_date', new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)).lte('start_date', today().ymd);
  if (!known) return 'aucune location enregistrée récemment : dispo réelle inconnue, pas d\'offre';
  const { text, count } = await flashOffers();
  if (!count) return `aucune offre (${text.slice(0, 80)})`;
  emitProactive(`⚡ Offre flash prête : ${count} ancien(s) client(s) à contacter pour ce week-end`, 'reminder', text, 'kouider', 'bookings');
  return `${count} message(s) prêts`;
}
