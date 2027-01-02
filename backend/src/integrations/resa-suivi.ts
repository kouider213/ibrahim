/**
 * SUIVI DES RÉSERVATIONS (02/01/2027, Kouider : « quand un client veut faire une réservation, le suivi, les confirmations, tout beaucoup plus pro »).
 * Constat du jour : une demande du site (Berlingo, 10 jours) a reçu « le véhicule est bien disponible, acompte à verser »
 * alors qu'elle restait « en attente » sur le site ; et rien ne suivait ensuite l'acompte, l'arrivée ni le retour.
 *  1. siteAck : le client qui écrit juste après sa demande sur le site reçoit un accusé de réception avec SA voiture et SES dates.
 *  2. nextStep / stepText : le bon message au bon moment (acompte, acompte reçu, J-7, veille, lendemain, retour). Proposé, jamais envoyé sans son « oui ».
 *  4. 02/01 soir : accepter ne bloque PAS la voiture (hold.ts). depositReceived : acompte noté → voiture bloquée, confirmation prête, autres clients prévenus.
 *  3. jobResaAttente : une demande sans réponse est rappelée à Kouider (2 h, 1 jour, 3 jours), avec les boutons.
 */
import { supabase } from './supabase.js';
import { kvSet } from './app-store.js';
import { ibanOf } from './iban.js';
import { kvJson } from './ai-util.js';
import { condFor, loadRules } from './rental-rules.js';
import { msgLang, type MsgLang } from './client-messages.js';
import { awaitsDeposit, othersOn, waitingNote } from './hold.js';

export interface Resa {
  id: string; car_id: string | null; client_name: string | null; client_phone: string | null; client_lang?: string | null; start_date: string; end_date: string; status: string;
  final_price: number | null; paid_amount: number | null; payment_status?: string | null; client_price_per_day: number | null; currency?: string | null; notes: string | null; created_at: string; rented_by?: string | null; cars?: { name?: string } | null;
}
export type Step = 'acompte_ok' | 'acompte1' | 'acompte2' | 'acompte3' | 'j7' | 'j1' | 'plus1' | 'retour';
export type Seen = Partial<Record<Step | 'conf' | 'btn' | 'att1' | 'att2' | 'att3', number>>;
const START = '2027-01-02';
const H = 3_600_000, KEY = (id: string) => `resa:suivi:${id}`, KEEP = 400 * 86_400;
const day = (d: string) => String(d).slice(0, 10);
const gap = (a: string, b: string) => Math.round((Date.parse(day(a)) - Date.parse(day(b))) / 86_400_000);
const LOC: Record<MsgLang, string> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', ar: 'ar-DZ-u-nu-latn' };
export const longDay = (d: string, l: MsgLang = 'fr'): string => new Date(`${day(d)}T12:00:00Z`).toLocaleDateString(LOC[l], { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/ 1 (?=\p{L})/u, l === 'fr' ? ' 1er ' : ' 1 ');
/** Nom complet : sur le formulaire, certains écrivent le nom de famille d'abord (« Bonjour Dupont » ferait sec). */
const fullName = (n: string | null): string => (n ?? '').trim().replace(/\s+/g, ' ').split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');

// ── 1. Accusé de réception d'une demande faite sur le site ──────────────────
const LABEL = (w: string) => new RegExp(`^[*\\s]*(?:${w})\\s*:?\\*?\\s*:?\\s*(.+)$`, 'm');
const SITE_MSG = /demande de r[ée]servation sur votre site|booking request on your website|solicitud de reserva en su sitio|طلب حجز عبر موقعكم/i;
export function siteRequest(text: string): { lang: MsgLang; car: string; from: string; to: string; total: string; flight: string; link: string; note: string; name: string } | null {
  if (!SITE_MSG.test(text)) return null;
  const g = (w: string) => LABEL(w).exec(text)?.[1]?.replace(/\*/g, '').trim() ?? '';
  const car = g('Véhicule|Vehicle|Vehículo|السيارة'), from = g('Départ|Pick-up|Recogida|الانطلاق'), to = g('Retour|Return|Devolución|العودة');
  if (!car || !from || !to) return null;
  return { lang: /booking request/i.test(text) ? 'en' : /solicitud/i.test(text) ? 'es' : /طلب حجز/.test(text) ? 'ar' : 'fr', car, from, to,
    total: g('Total estimé|Estimated total|Total estimado|المجموع التقديري').replace(/\s*\([^)]*\)\s*$/, ''), name: fullName(g('Nom|Name|Nombre|الاسم')),
    flight: /(?:\bvol|flight|vuelo|رحلة)\s+([A-Z]{1,2}\d?\s?\d{2,4})\b/i.exec(text)?.[1]?.toUpperCase() ?? '',
    link: /https:\/\/fikconciergerie\.com\/suivi\/[0-9a-f-]{36}(?:\?lang=\w\w)?/.exec(text)?.[0] ?? '', note: g('Remarque|Note|Nota|ملاحظة') };
}
export function siteAck(text: string): string | null {
  const r = siteRequest(text); if (!r) return null;
  const T: Record<MsgLang, [hi: string, ok: string, period: string, total: string, flight: string, next: string, link: string]> = {
    fr: [`Bonjour${r.name ? ` ${r.name}` : ''}, ici FIK Conciergerie 👋`, 'Votre demande est bien enregistrée :', `Du ${r.from} au ${r.to}`, 'Total estimé', 'c\'est noté', 'On vérifie le véhicule pour vos dates et on vous répond ici. Rien à payer avant notre confirmation.', 'Votre suivi'],
    en: [`Hello${r.name ? ` ${r.name}` : ''}, this is FIK Conciergerie 👋`, 'Your request has been registered:', `From ${r.from} to ${r.to}`, 'Estimated total', 'noted', 'We are checking the vehicle for your dates and will reply to you here. Nothing to pay before our confirmation.', 'Track your request'],
    es: [`Hola${r.name ? ` ${r.name}` : ''}, somos FIK Conciergerie 👋`, 'Su solicitud está registrada:', `Del ${r.from} al ${r.to}`, 'Total estimado', 'anotado', 'Comprobamos el vehículo para sus fechas y le respondemos aquí. No hay nada que pagar antes de nuestra confirmación.', 'Su seguimiento'],
    ar: [`السلام عليكم${r.name ? ` ${r.name}` : ''}، معك FIK Conciergerie 👋`, 'تم تسجيل طلبك:', `من ${r.from} إلى ${r.to}`, 'المجموع التقديري', 'تم التسجيل', 'نتحقق من السيارة في تواريخك ونرد عليك هنا. لا تدفع أي شيء قبل تأكيدنا.', 'متابعة طلبك'],
  };
  const t = T[r.lang], vol = { fr: 'Vol', en: 'Flight', es: 'Vuelo', ar: 'رحلة' }[r.lang];
  return [t[0], t[1], `🚗 ${r.car}`, `📅 ${t[2]}`, r.total ? `💰 ${t[3]} : ${r.total}` : '', r.flight ? `✈️ ${vol} ${r.flight} : ${t[4]}` : '', '', t[5], r.link ? `\n${t[6]} : ${r.link}` : ''].filter((x, i) => x || i === 6).join('\n');
}

// ── 2. Les étapes d'une réservation acceptée ────────────────────────────────
const paidOf = (b: Resa) => /^paid$/i.test(b.payment_status ?? '') ? Math.max(b.paid_amount ?? 0, b.final_price ?? 0) : b.paid_amount ?? 0;
export function nextStep(b: Resa, seen: Seen, today: string, now: number, advance: number): Step | null {
  if (!/^(confirmed|accepted|active)$/i.test(b.status)) return null;
  const d = gap(b.start_date, today), back = gap(b.end_date, today);
  if (d > 0) {
    // Sans acompte, la voiture n'est pas à lui : jamais « votre voiture vous attend », seulement le rappel de l'acompte
    if (paidOf(b) <= 0 && advance > 0 && b.rented_by !== 'Houari') {
      if (d <= 7) return d > 1 && !seen.acompte3 ? 'acompte3' : null;
      if (!seen.acompte1) return seen.conf && now - seen.conf >= 48 * H ? 'acompte1' : null;
      return !seen.acompte2 && now - seen.acompte1 >= 5 * 24 * H ? 'acompte2' : null;
    }
    if (d === 1) return seen.j1 ? null : 'j1';
    if (paidOf(b) > 0 && !seen.acompte_ok) return 'acompte_ok';
    return d <= 7 && !seen.j7 ? 'j7' : null;
  }
  if (back === 1 && !seen.retour) return 'retour';
  return d === -1 && back > 1 && !seen.plus1 ? 'plus1' : null;
}
export const STEP_LABEL: Record<Step, string> = { acompte_ok: 'acompte reçu', acompte1: 'acompte pas encore reçu', acompte2: 'acompte toujours pas reçu', acompte3: 'dernier rappel de l\'acompte', j7: 'préparer son arrivée', j1: 'il arrive demain', plus1: 'prendre des nouvelles', retour: 'retour demain' };

export function stepText(b: Resa, s: Step, advance: number): string {
  const l = msgLang(b.client_lang), n = fullName(b.client_name), car = b.cars?.name ?? '', cur = b.currency === 'DZD' ? 'DA' : '€', m = (x: number) => `${Math.round(x).toLocaleString('fr-FR')} ${cur}`;
  const total = b.final_price ?? 0, paid = paidOf(b), rest = Math.max(0, total - paid), dep = b.client_price_per_day ? Math.min(total || Infinity, Math.round(b.client_price_per_day * advance)) : 0;
  const notes = b.notes ?? '', fl = /(?:[Vv]ol|[Ff]light|[Vv]uelo|رحلة)\s*:?\s*([A-Z0-9]{2,3} ?\d{2,4})\b/.exec(notes)?.[1]?.trim() ?? '', hour = fl ? /(?:arriv[ée]e|arrival|llegada|الوصول)\s*:?\s*(\d{1,2}[:h]\d{2})/i.exec(notes)?.[1] ?? '' : '';
  const line = notes.split('\n').find(x => /📍\s*(?:Prise|Pick-?up|Recogida|الاستلام)/i.test(x)) ?? '', air = /a[ée]roport|airport|aeropuerto|مطار/i.test(line), age = !air && !!line;
  const where = { fr: air ? ' à l\'aéroport d\'Oran' : age ? ' à notre agence' : '', en: air ? ' at Oran airport' : age ? ' at our agency' : '', es: air ? ' en el aeropuerto de Orán' : age ? ' en nuestra agencia' : '', ar: air ? ' في مطار وهران' : age ? ' في وكالتنا' : '' }[l];
  const S = longDay(b.start_date, l), E = longDay(b.end_date, l), c = car ? { fr: ` (${car})`, en: ` (${car})`, es: ` (${car})`, ar: ` (${car})` }[l] : '';
  const hi = { fr: `Bonjour${n ? ` ${n}` : ''},`, en: `Hello${n ? ` ${n}` : ''},`, es: `Hola${n ? ` ${n}` : ''},`, ar: `السلام عليكم${n ? ` ${n}` : ''}،` }[l];
  const due = rest > 0 && total > 0;
  const T: Record<Step, Record<MsgLang, string>> = {
    acompte_ok: {
      fr: `nous avons bien reçu votre paiement de ${m(paid)}, merci 🙏 Votre voiture${c} est réservée à votre nom du ${S} au ${E}.${due ? `\nReste à régler à la remise des clés : ${m(rest)}.` : ''}\nNous revenons vers vous une semaine avant votre arrivée pour tout préparer.`,
      en: `we have received your payment of ${m(paid)}, thank you 🙏 Your car${c} is reserved in your name from ${S} to ${E}.${due ? `\nLeft to pay when you get the keys: ${m(rest)}.` : ''}\nWe will contact you one week before your arrival to prepare everything.`,
      es: `hemos recibido su pago de ${m(paid)}, gracias 🙏 Su coche${c} está reservado a su nombre del ${S} al ${E}.${due ? `\nPendiente al recoger las llaves: ${m(rest)}.` : ''}\nLe escribiremos una semana antes de su llegada para prepararlo todo.`,
      ar: `وصلنا الدفع تاعك ${m(paid)}، شكراً 🙏 السيارة${c} محجوزة باسمك من ${S} إلى ${E}.${due ? `\nالباقي عند تسليم المفاتيح: ${m(rest)}.` : ''}\nنتواصلو معك أسبوع قبل الوصول باش نحضرو كلش.` },
    acompte1: {
      fr: `votre demande${c} du ${S} au ${E} est acceptée. Le véhicule n'est pas encore bloqué : il sera réservé à votre nom dès réception de l'acompte de ${advance} jours${dep ? ` (${m(dep)})` : ''}, déduit du total. Souhaitez-vous que nous vous renvoyions nos coordonnées bancaires ?`,
      en: `your request${c} from ${S} to ${E} is accepted. The vehicle is not held yet: it will be reserved in your name as soon as we receive the ${advance}-day deposit${dep ? ` (${m(dep)})` : ''}, deducted from the total. Would you like us to send our bank details again?`,
      es: `su solicitud${c} del ${S} al ${E} está aceptada. El vehículo aún no está bloqueado: quedará reservado a su nombre en cuanto recibamos el anticipo de ${advance} días${dep ? ` (${m(dep)})` : ''}, descontado del total. ¿Desea que le enviemos de nuevo nuestros datos bancarios?`,
      ar: `الطلب تاعك${c} من ${S} إلى ${E} مقبول. السيارة مازال ماشي محجوزة: تتحجز باسمك غير يوصلنا العربون تاع ${advance} أيام${dep ? ` (${m(dep)})` : ''}، يتنقص من المجموع. تحب نعاودو نبعثولك المعلومات البنكية؟` },
    acompte2: {
      fr: `nous préparons les arrivées du ${S} et nous n'avons pas encore reçu l'acompte pour votre réservation${c}. Est-elle toujours d'actualité pour vous ? Si vos dates ont changé, dites-le-nous simplement.`,
      en: `we are preparing the arrivals of ${S} and have not received the deposit for your booking${c} yet. Is it still on for you? If your dates have changed, just let us know.`,
      es: `estamos preparando las llegadas del ${S} y aún no hemos recibido el anticipo de su reserva${c}. ¿Sigue en pie? Si sus fechas han cambiado, díganoslo sin problema.`,
      ar: `رانا نحضرو الوصول تاع ${S} ومازال ما وصلناش العربون على الحجز تاعك${c}. مازال يصلح لك؟ إذا تبدلو التواريخ، قولنا برك.` },
    acompte3: {
      fr: `votre arrivée du ${S} approche et nous n'avons pas encore reçu l'acompte${dep ? ` (${m(dep)})` : ''} : le véhicule${c} n'est donc pas bloqué à votre nom. Souhaitez-vous le garder ? Dites-le-nous aujourd'hui et nous vous renvoyons nos coordonnées bancaires.`,
      en: `your arrival on ${S} is coming up and we have not received the deposit${dep ? ` (${m(dep)})` : ''} yet, so the vehicle${c} is not reserved in your name. Would you like to keep it? Let us know today and we will send our bank details again.`,
      es: `se acerca su llegada del ${S} y aún no hemos recibido el anticipo${dep ? ` (${m(dep)})` : ''}: el vehículo${c} no está reservado a su nombre. ¿Desea mantenerlo? Díganoslo hoy y le enviamos de nuevo nuestros datos bancarios.`,
      ar: `قرب الوصول تاعك يوم ${S} ومازال ما وصلناش العربون${dep ? ` (${m(dep)})` : ''}: السيارة${c} ماشي محجوزة باسمك. تحب تخليها؟ قولنا اليوم ونعاودو نبعثولك المعلومات البنكية.` },
    j7: {
      fr: `votre arrivée approche : votre voiture${c} vous attend le ${S}${where}. ${fl ? `Nous avons noté le vol ${fl}${hour ? `, arrivée à ${hour}` : ''} : est-ce toujours bon ?` : 'Pouvez-vous nous donner votre numéro de vol et l\'heure d\'arrivée ?'} Nous suivons le vol, même en cas de retard.\nÀ prendre avec vous : passeport et permis de conduire.`,
      en: `your arrival is coming up: your car${c} will be waiting for you on ${S}${where}. ${fl ? `We have flight ${fl}${hour ? `, arriving at ${hour}` : ''}: is that still correct?` : 'Could you send us your flight number and arrival time?'} We follow the flight, even if it is late.\nPlease bring your passport and driving licence.`,
      es: `se acerca su llegada: su coche${c} le espera el ${S}${where}. ${fl ? `Tenemos anotado el vuelo ${fl}${hour ? `, llegada a las ${hour}` : ''}: ¿sigue siendo correcto?` : '¿Puede indicarnos su número de vuelo y la hora de llegada?'} Seguimos el vuelo, aunque se retrase.\nTraiga su pasaporte y su carné de conducir.`,
      ar: `قرب الوصول تاعك: السيارة${c} تستناك يوم ${S}${where}. ${fl ? `سجلنا الرحلة ${fl}${hour ? `، الوصول ${hour}` : ''}: مازال صحيح؟` : 'ممكن تبعثلنا رقم الرحلة وساعة الوصول؟'} نتابعو الرحلة حتى لو تأخرت.\nجيب معاك الباسبور ورخصة السياقة.` },
    j1: {
      fr: `c'est demain ! Tout est prêt pour votre arrivée ${S}${where}${fl ? `, vol ${fl}${hour ? ` (${hour})` : ''}` : ''}.\n• Passeport et permis de conduire à portée de main${due ? `\n• Reste à régler à la remise des clés : ${m(rest)}` : ''}\n• Écrivez-nous ici dès que vous avez atterri\nBon voyage, et à demain.`,
      en: `see you tomorrow! Everything is ready for your arrival on ${S}${where}${fl ? `, flight ${fl}${hour ? ` (${hour})` : ''}` : ''}.\n• Keep your passport and driving licence at hand${due ? `\n• Left to pay when you get the keys: ${m(rest)}` : ''}\n• Write to us here as soon as you land\nHave a good trip.`,
      es: `¡nos vemos mañana! Todo está listo para su llegada el ${S}${where}${fl ? `, vuelo ${fl}${hour ? ` (${hour})` : ''}` : ''}.\n• Tenga a mano su pasaporte y su carné de conducir${due ? `\n• Pendiente al recoger las llaves: ${m(rest)}` : ''}\n• Escríbanos aquí en cuanto aterrice\nBuen viaje.`,
      ar: `غدوة إن شاء الله! كلش واجد للوصول تاعك ${S}${where}${fl ? `، رحلة ${fl}${hour ? ` (${hour})` : ''}` : ''}.\n• خلي الباسبور ورخصة السياقة قدامك${due ? `\n• الباقي عند تسليم المفاتيح: ${m(rest)}` : ''}\n• اكتبلنا هنا غير توصل\nطريق السلامة.` },
    plus1: {
      fr: `tout se passe bien avec la voiture${c} ? Si vous avez la moindre question pendant votre séjour, écrivez-nous ici, nous sommes sur place. Bon séjour à Oran.`,
      en: `is everything going well with the car${c}? If you have any question during your stay, write to us here, we are on site. Enjoy Oran.`,
      es: `¿todo va bien con el coche${c}? Si tiene cualquier duda durante su estancia, escríbanos aquí, estamos en la ciudad. Disfrute de Orán.`,
      ar: `كلش مليح مع السيارة${c}؟ إذا عندك أي سؤال، اكتبلنا هنا، رانا في وهران. إقامة طيبة.` },
    retour: {
      fr: `le retour de la voiture${c} est prévu demain, ${E}. À quelle heure vous arrange-t-il, et à quel endroit ? Pensez à vérifier que vous n'oubliez rien à bord.`,
      en: `the car${c} is due back tomorrow, ${E}. What time and place suit you? Please check that you leave nothing inside.`,
      es: `la devolución del coche${c} está prevista mañana, ${E}. ¿A qué hora y en qué lugar le viene bien? Compruebe que no se deja nada dentro.`,
      ar: `إرجاع السيارة${c} غدوة، ${E}. وقتاش ووين يساعدك؟ شوف مليح باش ما تنسى والو فالداخل.` },
  };
  return `${hi} ${T[s][l]}`;
}

export const seenOf = (id: string): Promise<Seen> => kvJson<Seen>(KEY(id), {});
export async function markStep(id: string, s: keyof Seen, at = Date.now()): Promise<void> { await kvSet(KEY(id), JSON.stringify({ ...await seenOf(id), [s]: at }), KEEP); }
const COLS = 'id, car_id, client_name, client_phone, client_lang, start_date, end_date, status, final_price, paid_amount, payment_status, client_price_per_day, currency, notes, created_at, rented_by, cars(name)';

export interface ResaRelance { key: string; kind: 'resa'; chat: string; label: string; why: string; draft: string; ask?: boolean }
/** Les messages de suivi à proposer aujourd'hui (appelé par relance-clients, qui les montre un par un). */
export async function resaSuivis(today: string): Promise<ResaRelance[]> {
  const { isDemoName, isFakePhone, waPhone } = await import('./relance-clients.js');
  await loadRules().catch(() => {});
  const { data, error } = await supabase.from('bookings').select(COLS).in('status', ['CONFIRMED', 'ACCEPTED', 'ACTIVE']).gte('end_date', today).order('start_date').limit(80);
  if (error) throw new Error(error.message);
  const out: ResaRelance[] = [];
  for (const b of (data ?? []) as unknown as Resa[]) {
    if (isFakePhone(b.client_phone) || isDemoName(b.client_name)) continue;
    const seen = await seenOf(b.id);
    if (!seen.conf) {
      seen.conf = Date.now(); await markStep(b.id, 'conf', seen.conf);
      if (b.created_at < START && paidOf(b) > 0) { seen.acompte_ok = seen.conf; await markStep(b.id, 'acompte_ok', seen.conf); }   // payé bien avant ce suivi : pas de « on vient de recevoir »
    }
    const adv = condFor(b.car_id).advance, s = nextStep(b, seen, today, Date.now(), adv); if (!s) continue;
    const phone = waPhone(b.client_phone);
    out.push({ key: `resa:${b.id}:${s}`, kind: 'resa', chat: phone ?? b.client_phone ?? '', ask: !phone, label: `${b.client_name} : ${STEP_LABEL[s]}`,
      why: `${b.cars?.name ?? 'Voiture'}, du ${longDay(b.start_date)} au ${longDay(b.end_date)}.`, draft: stepText(b, s, adv) });
  }
  return out;
}

// ── 3. Demandes du site qui attendent la réponse de Kouider ─────────────────
export function waitStep(b: Resa, seen: Seen, today: string, now: number): 'att1' | 'att2' | 'att3' | null {
  if (!/^pending$/i.test(b.status) || day(b.start_date) < today) return null;
  const h = (now - Date.parse(b.created_at)) / H;
  return h >= 72 && !seen.att3 ? 'att3' : h >= 24 && h < 72 && !seen.att2 ? 'att2' : h >= 2 && h < 24 && !seen.att1 ? 'att1' : null;
}
/** On a déjà dit « oui » au client (voiture disponible, acompte, RIB) alors que le site affiche toujours « en attente ». */
export const PROMISED = /acompte|coordonn[ée]es bancaires|\brib\b|virement|bank details|deposit|anticipo|(?:est|is|está) (?:bien )?(?:disponible|available|confirm)/i;
export function waitText(b: Resa, promised: boolean, now: number): string {
  const h = Math.round((now - Date.parse(b.created_at)) / H), since = h < 24 ? `${h} h` : `${Math.round(h / 24)} jour${h >= 36 ? 's' : ''}`, n = gap(b.end_date, b.start_date);
  return `📋 Réservation à confirmer : ${b.client_name}\n${b.cars?.name ?? 'Voiture'}, du ${longDay(b.start_date)} au ${longDay(b.end_date)} (${n} jours), ${Math.round(b.final_price ?? 0)} ${b.currency === 'DZD' ? 'DA' : '€'}\n\n`
    + (promised ? `Sur WhatsApp, on lui a déjà parlé de l'acompte ou dit que c'était bon, mais sa page de suivi affiche encore « en attente » depuis ${since}. Accepte-la : il verra que c'est bon pour nous. La voiture, elle, ne sera bloquée qu'à l'acompte.`
      : `Il attend une réponse depuis ${since}. Dès que tu as vérifié la voiture, accepte ou refuse : le message pour lui est prêt. Accepter ne bloque pas la voiture, c'est l'acompte qui la bloque.`);
}
export async function jobResaAttente(): Promise<string> {
  const { isDemoName, isFakePhone } = await import('./relance-clients.js');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' }), now = Date.now();
  const { data, error } = await supabase.from('bookings').select(COLS).eq('status', 'PENDING').gte('start_date', today).limit(30);
  if (error) throw new Error(error.message);
  const log = await kvJson<Array<{ chat: string; at: number; dir: string; text: string }>>('wa:convlog', []);
  let n = 0;
  for (const b of (data ?? []) as unknown as Resa[]) {
    if (isFakePhone(b.client_phone) || isDemoName(b.client_name)) continue;
    const s = waitStep(b, await seenOf(b.id), today, now); if (!s) continue;
    const tel = (b.client_phone ?? '').replace(/\D/g, '').slice(-9), t0 = Date.parse(b.created_at);
    const promised = tel.length === 9 && log.some(m => m.dir === 'out' && m.at > t0 && m.chat.replace(/\D/g, '').endsWith(tel) && PROMISED.test(m.text));
    await markStep(b.id, s);
    const note = b.car_id ? await waitingNote(b.car_id, day(b.start_date), day(b.end_date), b.id) : '';
    await (await import('./conscience.js')).createDecision(waitText(b, promised, now) + (note ? `\n\n${note}` : ''), [
      { label: '✅ Accepter', tool: 'site_admin', input: { action: 'accept', id: b.id } },
      { label: '❌ Refuser', tool: 'site_admin', input: { action: 'reject', id: b.id } },
      { label: '⏳ Je vérifie encore', say: 'D\'accord, je te le redemande plus tard.' },
    ]);
    n++;
  }
  // Acceptées : acompte noté depuis l'admin du site → même suite que par Telegram ; pas encore noté → le bouton « acompte reçu », une seule fois
  const { data: ok } = await supabase.from('bookings').select(COLS).in('status', ['CONFIRMED', 'ACCEPTED']).gt('start_date', today).limit(60);
  let k = 0;
  for (const b of (ok ?? []) as unknown as Resa[]) {
    if (isFakePhone(b.client_phone) || isDemoName(b.client_name)) continue;
    const seen = await seenOf(b.id);
    if (paidOf(b) > 0) { if (b.created_at >= START && !seen.acompte_ok && await depositReceived(b.id)) k++; }
    else if (!seen.btn && awaitsDeposit(b, today) && await askDeposit(b)) k++;
  }
  return `${n} demande(s) rappelée(s), ${k} acompte(s)`;
}

const depOf = (b: Resa) => b.client_price_per_day ? Math.min(b.final_price || Infinity, Math.round(b.client_price_per_day * condFor(b.car_id).advance)) : 0;
const curOf = (b: Resa) => b.currency === 'DZD' ? 'DA' : '€';
/** Message qui reste dans Telegram avec « 💶 Acompte reçu » : un appui (puis « oui ») note l'argent et bloque la voiture. */
export async function askDeposit(b: Resa): Promise<boolean> {
  await loadRules().catch(() => {});
  const dep = depOf(b); if (!dep || !awaitsDeposit(b)) return false;
  const others = b.car_id ? await waitingNote(b.car_id, day(b.start_date), day(b.end_date), b.id) : '';
  const sent = await (await import('./conscience.js')).sendBotButtons(
    `🟡 Acceptée, voiture PAS encore bloquée : ${b.client_name}\n${b.cars?.name ?? 'Voiture'}, du ${longDay(b.start_date)} au ${longDay(b.end_date)}, ${Math.round(b.final_price ?? 0)} ${curOf(b)}\n\nLes dates restent libres sur le site. Quand son acompte de ${dep} ${curOf(b)} arrive, appuie ici et la voiture est à lui.${others ? `\n\n${others}` : ''}\n\nAutre montant ? Dis à Dzaryx « ${String(b.client_name ?? '').trim()} a payé 200 € d'acompte ».`,
    [{ text: `💶 Acompte reçu (${dep} ${curOf(b)})`, data: `bk:dep:${b.id}` }]).catch(() => false);
  if (sent) await markStep(b.id, 'btn');
  return sent;
}

/** L'acompte vient d'être noté : la voiture est bloquée. Confirmation prête pour lui, et autre voiture proposée à ceux qui attendaient la même. true = Kouider prévenu. */
export async function depositReceived(id: string, clientTold = false): Promise<boolean> {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  const { data } = await supabase.from('bookings').select(COLS).eq('id', id).maybeSingle();
  const b = data as unknown as Resa | null;
  if (!b || !/^(confirmed|accepted)$/i.test(b.status) || paidOf(b) <= 0 || day(b.start_date) <= today || (await seenOf(id)).acompte_ok) return false;
  await markStep(id, 'acompte_ok');
  await loadRules().catch(() => {});
  const { waPhone, isDemoName, isFakePhone } = await import('./relance-clients.js'), { createDecision } = await import('./conscience.js');
  if (isFakePhone(b.client_phone) || isDemoName(b.client_name)) return false;
  const phone = waPhone(b.client_phone), car = b.cars?.name ?? 'Voiture', { held, waiting } = b.car_id ? await othersOn(b.car_id, day(b.start_date), day(b.end_date), id) : { held: [], waiting: [] };
  const clash = held.length ? `\n\n⛔ Attention : ${held.map(h => h.client_name).join(', ')} a déjà cette voiture bloquée sur ces dates. Il faut changer la voiture de l'un des deux.` : '';
  const head = `🔒 Voiture bloquée : ${car} pour ${b.client_name}, du ${longDay(b.start_date)} au ${longDay(b.end_date)}. ${Math.round(paidOf(b))} ${curOf(b)} reçus.${clash}`;
  if (!clientTold && phone && !held.length) await createDecision(`${head}\n\nJe lui envoie sa confirmation ?`, [
    { label: '📲 Envoyer sur WhatsApp', tool: 'whatsapp_web', input: { action: 'send', chat: phone, text: stepText(b, 'acompte_ok', condFor(b.car_id).advance) } },
    { label: 'Non, je m\'en occupe', say: 'D\'accord, je ne lui écris pas.' }]);
  else if (!clientTold || held.length) await (await import('../notifications/tg-outbox.js')).queueTelegramMessage(head, undefined, 'kouider', undefined, true);
  for (const w of waiting.slice(0, 3)) {
    const p = waPhone(w.client_phone); if (!p || isDemoName(w.client_name)) continue;
    await createDecision(`↪️ ${w.client_name} voulait la même voiture (${car}) à ces dates, sans acompte payé. Je lui propose un autre véhicule ?`, [
      { label: '📲 Lui proposer', tool: 'whatsapp_web', input: { action: 'send', chat: p, text: otherCarText(w, car) } },
      { label: 'Pas maintenant', say: 'D\'accord, je ne lui écris pas.' }]);
  }
  return true;
}
export function otherCarText(w: { client_name: string | null; client_lang?: string | null; start_date: string; end_date: string }, car: string): string {
  const l = msgLang(w.client_lang), n = fullName(w.client_name), S = longDay(w.start_date, l), E = longDay(w.end_date, l);
  return { fr: `Bonjour${n ? ` ${n}` : ''}, le véhicule que vous aviez choisi (${car}) vient d'être réservé du ${S} au ${E} : un acompte a été versé avant le vôtre. Nous pouvons vous proposer un autre véhicule pour les mêmes dates. Souhaitez-vous que nous vous envoyions les modèles ?`,
    en: `Hello${n ? ` ${n}` : ''}, the vehicle you chose (${car}) has just been reserved from ${S} to ${E}: another deposit arrived before yours. We can offer you another vehicle for the same dates. Would you like us to send you the models?`,
    es: `Hola${n ? ` ${n}` : ''}, el vehículo que eligió (${car}) acaba de ser reservado del ${S} al ${E}: llegó antes otro anticipo. Podemos proponerle otro vehículo para las mismas fechas. ¿Desea que le enviemos los modelos?`,
    ar: `السلام عليكم${n ? ` ${n}` : ''}، السيارة اللي خيرتها (${car}) تحجزت من ${S} إلى ${E}: وصلنا عربون آخر قبل تاعك. نقدرو نقترحو عليك سيارة أخرى في نفس التواريخ. تحب نبعثولك الموديلات؟` }[l];
}

/** « X a payé l'acompte » : trouve SA réservation, note le montant (par défaut l'acompte prévu) et bloque la voiture. */
export async function acompteRecu(client: string, amount?: number): Promise<string> {
  await loadRules().catch(() => {});
  const q = client.replace(/[,()"%*]/g, ' ').trim(); if (q.length < 2) return '❓ Quel client a payé son acompte ?';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  const { data, error } = await supabase.from('bookings').select(COLS).ilike('client_name', `%${q}%`).in('status', ['PENDING', 'CONFIRMED', 'ACCEPTED']).gt('start_date', today).order('start_date').limit(10);
  if (error) return '❌ Réservations illisibles pour le moment, rien n\'est noté.';
  const all = (data ?? []) as unknown as Resa[], l = all.filter(b => paidOf(b) <= 0);
  if (!l.length) return all.length ? `${all[0]!.client_name} a déjà ${Math.round(paidOf(all[0]!))} ${curOf(all[0]!)} notés : sa voiture est bloquée. Pour un paiement en plus, dis-moi le montant et « solde ».` : `❌ Aucune réservation à venir au nom de « ${q} ». Rien n'est noté.`;
  if (l.length > 1) return `❓ Plusieurs réservations, laquelle ?\n${l.map(b => `• ${b.client_name}, ${b.cars?.name ?? 'voiture'}, du ${longDay(b.start_date)} au ${longDay(b.end_date)}`).join('\n')}`;
  const b = l[0]!, sum = amount && amount > 0 ? amount : depOf(b);
  if (!sum) return `❓ Combien ${b.client_name} a payé ?`;
  if (/pending/i.test(b.status)) return `⚠️ La demande de ${b.client_name} n'est pas encore acceptée. Accepte-la d'abord (« accepte ${b.client_name} »), puis redis-moi que l'acompte est reçu. Rien n'est noté.`;
  const { held } = b.car_id ? await othersOn(b.car_id, day(b.start_date), day(b.end_date), b.id) : { held: [] };
  if (held.length) return `⛔ Rien n'est noté : la ${b.cars?.name ?? 'voiture'} est déjà bloquée pour ${held[0]!.client_name} sur ces dates. Change d'abord la voiture de ${b.client_name}.`;
  const r = await (await import('./phase5-finance.js')).recordPayment(b.id, sum, 'acompte', 'acompte reçu');
  return /Paiement enregistré/.test(r) ? `🔒 C'est noté : ${sum} ${curOf(b)} d'acompte pour ${b.client_name}. La ${b.cars?.name ?? 'voiture'} est bloquée du ${longDay(b.start_date)} au ${longDay(b.end_date)}. Reste à régler : ${Math.max(0, Math.round((b.final_price ?? 0) - sum))} ${curOf(b)}. Sa confirmation arrive avec un bouton pour l'envoyer.` : `❌ Pas noté : ${r}`;
}

// ── Coordonnées bancaires données aux clients (gardées en privé, jamais dans le code) ──
const BANK_PHOTO = 'resa:banque:photo';   // photo : { iban, b64 }, numéro d'identité masqué
/** La photo du compte, seulement si c'est bien l'IBAN écrit dans ce texte (coordonnées changées = plus de photo). */
export async function bankPhotoFor(text: string): Promise<string | null> {
  const p = await kvJson<{ iban: string; b64: string } | null>(BANK_PHOTO, null);
  const id = ibanOf(text); if (!id) return null;
  if (p && p.iban === id) return p.b64;
  // compte de la société : image fabriquée depuis la fiche, elle suit donc tout changement
  const c = await (await import('./company.js')).getCompany().catch(() => null);
  return c?.rib && ibanOf(c.rib) === id ? (await import('./pay-account.js')).accountImage(c).catch(() => null) : null;
}
export async function banque(text?: string, client?: string): Promise<string> {
  const P = await import('./pay-account.js');
  if (text?.trim()) {
    const a = P.parseAccount(text); if (!a) return '❌ Je ne trouve pas de numéro de compte juste dans ce texte (IBAN, ou RIB de 20 chiffres). Rien n\'est changé.';
    return (await import('./company.js')).maSociete({ action: 'modifier', ...a });
  }
  const pay = await P.payAccount(), coord = pay?.text;
  if (!pay || !coord) return '❓ Je n\'ai pas encore tes coordonnées bancaires pour les clients. Écris-les une fois : « mes coordonnées bancaires : titulaire, IBAN, BIC », et je prépare le message à chaque fois.';
  const q = (client ?? '').replace(/[,()"%*]/g, ' ').trim();
  const photo = await bankPhotoFor(coord);
  if (!q) {
    if (photo) await (await import('../notifications/tg-outbox.js')).queueTelegramMessage('🏦 La photo de ton compte (numéro d\'identité caché)', photo).catch(() => {});
    return `${await (await import('./company.js')).accountNow()}${photo ? '\nLa photo arrive sur Telegram.' : ''}`;
  }
  await loadRules().catch(() => {});
  const { data } = await supabase.from('bookings').select(COLS).ilike('client_name', `%${q}%`).in('status', ['CONFIRMED', 'ACCEPTED']).gte('end_date', new Date().toISOString().slice(0, 10)).order('start_date').limit(5);
  const l = (data ?? []) as unknown as Resa[];
  if (l.length !== 1) return l.length ? `❓ Plusieurs réservations : ${l.map(b => b.client_name).join(', ')}. Laquelle ?` : `❌ Aucune réservation acceptée au nom de « ${q} ».`;
  const b = l[0]!, { waPhone } = await import('./relance-clients.js');
  return `Message prêt pour ${b.client_name} (${waPhone(b.client_phone) ?? b.client_phone ?? 'numéro à demander'}). Montre-le, et envoie-le avec whatsapp_web seulement après son oui${photo ? ' (la photo du RIB partira toute seule juste après le texte, dis-le-lui)' : ''} :\n« ${bankText(b, coord, depOf(b), pay.ref(b.id.slice(0, 8).toUpperCase()))} »`;
}
/** 02/01/2027 Kouider : « il doit toujours demander que le client envoie la preuve du virement ». Dans chaque message de RIB, toutes langues. */
export function bankText(b: Resa, coord: string, dep: number, ref: string): string {
  const l = msgLang(b.client_lang), n = fullName(b.client_name), a = dep ? ` : ${dep} ${curOf(b)}` : '', car = b.cars?.name ?? '', S = longDay(b.start_date, l), E = longDay(b.end_date, l);
  return { fr: `Bonjour${n ? ` ${n}` : ''},\n\nVoici nos coordonnées bancaires pour régler l'acompte de votre réservation.\n\n🚗 ${car}, du ${S} au ${E}\n💶 Acompte${a}\n\n${coord}\n\nRéférence à indiquer sur le virement : « ${ref} »\n\nUne fois le virement instantané effectué, merci de nous envoyer ici la preuve du virement (capture d'écran ou reçu de votre banque). Dès que le paiement est bien arrivé sur notre compte, le véhicule est réservé à votre nom et nous vous envoyons votre confirmation.\n\nMerci de votre confiance,\nL'équipe FIK Conciergerie`,
    en: `Hello${n ? ` ${n}` : ''},\n\nHere are our bank details to pay the deposit for your rental.\n\n🚗 ${car}, from ${S} to ${E}\n💶 Deposit${a}\n\n${coord}\n\nReference to include with the transfer: « ${ref} »\n\nOnce you have made the instant transfer, please send us the proof of transfer here (screenshot or bank receipt). As soon as the payment has arrived in our account, the vehicle is reserved in your name and we send you your confirmation.\n\nThank you for your trust,\nThe FIK Conciergerie team`,
    es: `Hola${n ? ` ${n}` : ''}:\n\nAquí tiene nuestros datos bancarios para pagar el anticipo de su alquiler.\n\n🚗 ${car}, del ${S} al ${E}\n💶 Anticipo${a}\n\n${coord}\n\nReferencia que debe indicar en la transferencia: « ${ref} »\n\nUna vez hecha la transferencia inmediata, envíenos aquí el justificante (captura de pantalla o recibo del banco), por favor. En cuanto el pago haya llegado a nuestra cuenta, el vehículo queda reservado a su nombre y le enviamos su confirmación.\n\nGracias por su confianza,\nEl equipo de FIK Conciergerie`,
    ar: `السلام عليكم${n ? ` ${n}` : ''}،\n\nهاذي المعلومات البنكية تاعنا باش تخلص العربون.\n\n🚗 ${car}، من ${S} إلى ${E}\n💶 العربون${a}\n\n${coord}\n\nالمرجع لي تكتبو في التحويل: « ${ref} »\n\nكي تدير التحويل الفوري، من فضلك ابعثلنا هنا إثبات التحويل (صورة الشاشة ولا وصل البنك). غير يوصل المبلغ لحسابنا، السيارة تتحجز باسمك ونبعثولك التأكيد.\n\nشكرا على ثقتك،\nفريق FIK Conciergerie` }[l];
}
/** Il dit avoir payé, sans rien joindre → on lui demande la preuve, poliment. Jamais « c'est réservé » ici. */
export function proofText(b: Resa): string {
  const l = msgLang(b.client_lang), n = fullName(b.client_name);
  return { fr: `Merci${n ? ` ${n}` : ''}. Pour suivre votre paiement, pouvez-vous nous envoyer ici la preuve du virement (capture d'écran ou reçu de votre banque) ? Dès que le paiement est bien arrivé sur notre compte, nous vous envoyons votre confirmation.`,
    en: `Thank you${n ? ` ${n}` : ''}. So we can follow your payment, could you please send us the proof of transfer here (screenshot or bank receipt)? As soon as the payment has arrived in our account, we will send you your confirmation.`,
    es: `Gracias${n ? ` ${n}` : ''}. Para seguir su pago, ¿puede enviarnos aquí el justificante de la transferencia (captura de pantalla o recibo del banco)? En cuanto el pago haya llegado a nuestra cuenta, le enviamos su confirmación.`,
    ar: `شكرا${n ? ` ${n}` : ''}. باش نتبعو الدفع تاعك، تقدر تبعثلنا هنا إثبات التحويل (صورة الشاشة ولا وصل البنك)؟ غير يوصل المبلغ لحسابنا، نبعثولك التأكيد.` }[l];
}

// ── WhatsApp : le client demande le RIB, ou dit avoir payé (02/01/2027) ──
const RIB_ASK = /\b(?:rib|iban)\b|coordonn[ée]e?s?\s+bancaires?|num[ée]ro\s+de\s+compte|(?:où|comment|sur quel compte)\b.{0,30}\b(?:virement|verser|envoyer|payer|r[ée]gler)\b.{0,25}\b(?:acompte|avance)|bank\s+(?:details|account)|account\s+number|datos\s+bancarios|n[úu]mero\s+de\s+cuenta|رقم الحساب|المعلومات البنكية/i;
const PAID_SAID = /\b(?:j.?ai|je viens de?|on a|nous avons|c.?est)\b.{0,25}\b(?:fait|faire|envoy\p{L}*|vers\p{L}*|pay\p{L}*|effectu\p{L}*|parti)\b.{0,30}\b(?:virement|acompte|avance)|\b(?:virement|acompte)\b.{0,15}\b(?:est |bien )*(?:fait|effectu[ée]|envoy[ée]|parti|pay[ée]|vers[ée])|(?:preuve|capture|justificatif|re[çc]u)\s+(?:du |de |d.)?(?:virement|paiement|acompte)|(?:sent|made|done)\b.{0,20}\b(?:transfer|deposit)|(?:transfer|deposit)\b.{0,12}\b(?:done|sent|paid)|(?:hice|he hecho|he enviado)\b.{0,15}\btransferencia/iu;
/** « Voici la preuve » : elle est là, ou elle arrive. */
const PROOF_SENT = /preuve|capture|justificatif|re[çc]u (?:du|de)|ci-joint|screenshot|proof|receipt|justificante|comprobante|إثبات|وصل/i;
const NOT_YET = /\b(?:pas|ferai|vais|ferons|demain|quand|apr[èe]s|d[èe]s que|si|will|not|when|ma[ñn]ana|cuando)\b/iu;
/** Ce que dit un client à qui on attend l'acompte : il veut le RIB, il dit avoir payé, ou rien de tout ça. */
export function bankWish(text: string): 'rib' | 'paye' | null {
  for (const part of text.split(/[\n.!;]+/)) if (PAID_SAID.test(part) && !NOT_YET.test(part) && !/\?/.test(part)) return 'paye';
  return RIB_ASK.test(text) ? 'rib' : null;
}
/** Sa seule réservation acceptée sans acompte (numéro WhatsApp, ou nom exact du contact). null = aucune, ou doute. */
async function dueOf(chat: string): Promise<Resa | null> {
  await loadRules().catch(() => {});
  const d9 = chat.replace(/\D/g, '').slice(-9), nm = (x?: string | null) => String(x ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z]+/).filter(Boolean).sort().join(' ');
  const { data } = await supabase.from('bookings').select(COLS).in('status', ['CONFIRMED', 'ACCEPTED']).gt('start_date', new Date().toISOString().slice(0, 10)).limit(100);
  const l = ((data ?? []) as unknown as Resa[]).filter(b => awaitsDeposit(b) && (/^\+?[\d\s().-]{8,}$/.test(chat) ? d9.length === 9 && (b.client_phone ?? '').replace(/\D/g, '').endsWith(d9) : nm(chat).includes(' ') && nm(b.client_name) === nm(chat)));
  return l.length === 1 ? l[0]! : null;
}
async function payButton(b: Resa, head: string): Promise<boolean> {
  const dep = depOf(b); if (!dep) return false;
  return (await import('./conscience.js')).sendBotButtons(`${head}\n${b.cars?.name ?? 'Voiture'}, du ${longDay(b.start_date)} au ${longDay(b.end_date)}\nAcompte attendu : ${dep} ${curOf(b)}\n\nRegarde d'abord sur ton compte que l'argent est arrivé : une capture peut être fausse. Ensuite appuie ici et la voiture est bloquée pour lui.`,
    [{ text: `💶 Acompte reçu (${dep} ${curOf(b)})`, data: `bk:dep:${b.id}` }]).catch(() => false);
}
/** Message WhatsApp d'un client. true = la demande de RIB est traitée, pas besoin d'un autre brouillon. Rien ne part sans le oui de Kouider. */
export async function bankMessage(chat: string, text: string): Promise<boolean> {
  const w = bankWish(text); if (!w) return false;
  const b = await dueOf(chat); if (!b) return false;
  const K = `resa:banque:${w}:${b.id}`, { kvGet } = await import('./app-store.js');
  if (await kvGet(K).catch(() => null)) return false;
  if (w === 'paye') { if (await payButton(b, `💶 ${b.client_name} dit avoir payé son acompte.\n« ${text.trim().slice(0, 200)} »`)) await kvSet(K, '1', 6 * 3600);
    const to = (await import('./relance-clients.js')).waPhone(b.client_phone);
    if (!to || PROOF_SENT.test(text)) return false;
    const ask = proofText(b);
    await (await import('./conscience.js')).createDecision(`🧾 ${b.client_name} n'a pas joint la preuve du virement. Je la lui demande ? (Inutile si sa capture arrive juste après.)\n\n${ask}`, [
      { label: '📲 Demander la preuve', tool: 'whatsapp_web', input: { action: 'send', chat: to, text: ask } },
      { label: 'Non, pas besoin', say: 'D\'accord, je ne lui demande rien.' }]);
    return text.trim().length < 140;
  }
  const pay = await (await import('./pay-account.js')).payAccount().catch(() => null), coord = pay?.text, phone = (await import('./relance-clients.js')).waPhone(b.client_phone);
  if (!pay || !coord || !phone) return false;
  await kvSet(K, '1', 6 * 3600);
  const msg = bankText(b, coord, depOf(b), pay.ref(b.id.slice(0, 8).toUpperCase()));
  await (await import('./conscience.js')).createDecision(`🏦 ${b.client_name} demande tes coordonnées bancaires pour l'acompte.\n« ${text.trim().slice(0, 200)} »\n\nMessage prêt${await bankPhotoFor(msg) ? ' (la photo du RIB part avec)' : ''} :\n${msg}`, [
    { label: '📲 Envoyer sur WhatsApp', tool: 'whatsapp_web', input: { action: 'send', chat: phone, text: msg } },
    { label: 'Non, je m\'en occupe', say: 'D\'accord, je ne lui envoie rien.' }]);
  return text.trim().length < 140;
}
/** Photo d'un client dont on attend l'acompte : preuve de virement ? → montant lu, bouton pour bloquer. Ne note jamais l'argent tout seul. */
export async function bankPhoto(chat: string, b64: string): Promise<boolean> {
  const b = await dueOf(chat); if (!b) return false;
  const t = (await (await import('./llm-router.js')).readDocVision('Cette image est-elle une preuve de virement ou de paiement (application bancaire, reçu de banque) ? Si NON, réponds seulement NON. Si OUI, réponds UNE ligne : OUI | montant et devise | date | bénéficiaire.', b64, 'image/jpeg', 80).catch(() => '')).replace(/\s+/g, ' ').trim();
  if (!/^oui\b/i.test(t)) return false;
  const [, sum = '', date = '', to = ''] = t.split('|').map(x => x.trim().slice(0, 60));
  return payButton(b, `🧾 ${b.client_name} a envoyé une preuve de virement sur WhatsApp.\nLu sur l'image : ${[sum, date, to && `vers ${to}`].filter(Boolean).join(', ') || 'rien de lisible'}`);
}

/** « où en sont mes réservations ? » : chaque réservation à venir et ce qui reste à faire. */
export async function suiviText(): Promise<string> {
  await loadRules().catch(() => {});
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  const { data, error } = await supabase.from('bookings').select(COLS).in('status', ['PENDING', 'CONFIRMED', 'ACCEPTED', 'ACTIVE']).gte('end_date', today).order('start_date').limit(30);
  if (error) return '❌ Réservations illisibles pour le moment.';
  const l = (data ?? []) as unknown as Resa[]; if (!l.length) return 'Aucune réservation en cours ou à venir.';
  const rows = await Promise.all(l.map(async b => {
    const seen = await seenOf(b.id), cur = b.currency === 'DZD' ? 'DA' : '€', paid = paidOf(b), d = gap(b.start_date, today), total = Math.round(b.final_price ?? 0);
    const todo = /pending/i.test(b.status) ? '🟠 à accepter ou refuser' : d <= 0 ? `🟢 en cours, retour ${longDay(b.end_date)}` : paid <= 0 && condFor(b.car_id).advance > 0 ? `🟡 acceptée, voiture pas bloquée : acompte${depOf(b) ? ` de ${depOf(b)} ${cur}` : ''} pas encore reçu` : `🔒 voiture bloquée, ${Math.round(paid)} ${cur} reçus`;
    const sent = (Object.keys(STEP_LABEL) as Step[]).filter(s => seen[s]).map(s => STEP_LABEL[s]);
    return `**${b.client_name}**, ${b.cars?.name ?? 'voiture'}\n• Du ${longDay(b.start_date)} au ${longDay(b.end_date)}, ${total} ${cur}\n• ${todo}${d > 0 ? `, arrive dans ${d} jour${d > 1 ? 's' : ''}` : ''}${sent.length ? `\n• Messages déjà proposés : ${sent.join(', ')}` : ''}`;
  }));
  return `Tes réservations (${l.length}) :\n\n${rows.join('\n\n')}`;
}
