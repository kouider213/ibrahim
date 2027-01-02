// 26/11 Kouider (capture WhatsApp : client « Chendkom les voitures disponibles ?? », réponse proposée = « nos véhicules… ») :
// « faut jamais qu'il dise qu'il a un véhicule de dispo, moi-même je dois demander à chaque fois à Houari ;
//   à partir du 15 décembre on est presque au complet ».
// → AUCUNE réponse client ne dit / laisse croire qu'une voiture est libre. On dit qu'on vérifie et qu'on revient vers lui.
//   La base (check_car_availability…) n'est PAS la vérité : seul Houari sait. Houari n'est jamais nommé au client.
import { askDatesAge, detectClientLang, type ClientLang } from './client-lang.js';
import { clientAge, dateState, notRental, rentalAsked } from './client-signals.js';
import { kvGet, kvSet } from './app-store.js';

export const NO_DISPO_RULE = `RÈGLE ABSOLUE DE KOUIDER (26/11) — DISPONIBILITÉS : tu ne dis JAMAIS qu'une voiture est disponible, libre, qu'il en reste, « on a », « voici nos véhicules (disponibles) », « kayen », et tu ne donnes AUCUNE liste de voitures en réponse à « quelles voitures sont dispo ? ». Même si un outil dit qu'une voiture est libre : la base n'est pas fiable, Kouider doit vérifier lui-même à chaque fois. Quand le client a donné ses dates et son âge, la réponse dit simplement qu'on vérifie la disponibilité pour ses dates et qu'on revient vers lui très vite (sans nommer personne). À partir du 15 décembre et pendant les fêtes on est PRESQUE COMPLET : pour ces dates tu peux dire honnêtement que c'est une période très demandée et qu'on vérifie, jamais promettre.`;

/** La réponse laisse-t-elle croire qu'une voiture est libre ? (« on vérifie la dispo » = OK) */
export function claimsAvailability(reply: string): boolean {
  const t = reply.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    // formulations de VÉRIFICATION, autorisées
    .replace(/(verifi\w*|regard\w*|check\w*|nchouf\w*|nverif\w*|confirm\w*|voir)\s+(la |les |l'|nos |notre )?(dispo\w*|availability)/g, ' ')
    .replace(/wa[cs]h\s+kayn?a?/g, ' ')
    // 29/12 : « un siège bébé est disponible gratuitement » était retiré → la question du client restait sans réponse
    .replace(/\b(sieges?|rehausseurs?|parking|livraison|equipe|agence|assistance)\b(\s+(bebe|enfants?|auto|gratuite?))*\s+(est|sont)\s+(\w+\s+)?(dispo\w*|libres?)/g, ' ')
    .replace(/(si|s'il|whether|if)\s+(\w+\s+){0,4}(dispo\w*|libre|available|kayn?a?)/g, ' ');
  return /\b(voici|voila|ci-dessous|here (are|is))\b[^.!?\n]{0,25}\b(dispo\w*|availabilit\w*)/.test(t)   // 27/11 « Voici nos disponibilités… »
    || /\bnos dispo\w*\b[^.!?\n]{0,60}(:|€)/.test(t)
    || /\b(voici|voila|ci-dessous|here (are|is))\b[^.!?\n]{0,50}\b(vehicules?|voitures?|cars?|modeles?|tomobil\w*)\b/.test(t)
    || /\bnos (vehicules|voitures|modeles)\b[^.!?\n]{0,30}\b(dispo\w*|libres?)\b/.test(t)
    || /\b(dispo\w*|libres?|available)\s*:/.test(t)
    || /\b(est|sont|reste|restent|encore|toujours|is|are|still)\s+(encore\s+|toujours\s+)?(dispo\w*|libres?|available)\b/.test(t)
    || /\bil (nous )?reste\b[^.!?\n]{0,25}\b(vehicule|voiture|place)/.test(t)
    || /\b(on a|nous avons|j'ai|3andna|andna|kayen|kayna)\b[^.!?\n]{0,40}\b(vehicules?|voitures?|tomobil\w*|clio|duster|creta|500x|polo|picanto|i10|sandero|logan)\b/.test(t)
    // 02/01 : « on avait une Clio 4 dispo pour aujourd'hui », « à partir du 15/01 on a plus de choix » passaient en relance
    || /\b(on a|on avait|on aura|nous (?:avons|avions|aurons)|we (?:still )?(?:have|had)|we've got|tenemos|teniamos)\b[^.!?\n]{0,45}\b(dispo|dispos|disponibles?|libres?|available|plus de choix|more choice|(?:vehicules?|voitures?|clio|duster|creta|500x|polo|picanto|i10|sandero|logan|jumpy|berlingo|golf)\b[^.!?\n]{0,25}\b(?:rentre|revient|se libere))\b/.test(t)
    || /(متوفر|متاحة|متاح|كاين[ةه]?\s+(طوموبيل|سيار)|عندنا\s+(طوموبيل|سيار))/.test(reply);
}

const CAR = '(?:voitures?|vehicules?|clio|duster|creta|500x|polo|picanto|i10|sandero|logan|jumpy|berlingo|golf|mercedes|cls|modele|car|vehicle|coche|tomobil\\w*)';
const ASKED = `(?:${CAR}|reservation|location|booking|reserva|rental|dates|elle|il|it|tout)`;
const DAYS = '(?:demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|ce soir|tout a l.heure)';
const BOOKED = [
  new RegExp(`\\b${ASKED}\\b[^.!?\\n]{0,40}\\b(?:est|sont|a ete)\\s+(?:(?:bien|deja|donc|maintenant|desormais)\\s+)*(?:reserve|confirme|bloque|valide|garde|a vous\\b|a toi\\b)`),
  /\bc.?est\s+(?:(?:bien|donc|tout)\s+)*(?:confirme|reserve|bloque|valide|bon pour (?:vous|toi|le|la|les|du|vos|tes|demain)\b)/,
  new RegExp(`\\b(?:on|nous|je)\\s+(?:vous|te)\\s+(?:la|le|l.|les)\\s?(?:ai |avons |a )?(?:garde|bloque|reserve|met)`), /\b(?:on|nous|je)\s+(?:vous|te|t.)\s?(?:a|avons|ai)\s+(?:bien\s+)?(?:reserve|bloque|garde)/,
  new RegExp(`\\b${CAR}\\b[^.!?\\n]{0,30}\\b(?:vous|t.)\\s?(?:attend|attendra|attendent)\\b`), /\b(?:on|nous)\s+(?:vous|t.)\s?(?:attend|attendra|attendons|attendrons)\b/,
  new RegExp(`(?:^|[,;:!]|\\bet|\\bsalam|\\bok|\\bparfait|\\bmerci|\\bbeaucoup)\\s*a ${DAYS}\\b`), new RegExp(`\\bon se (?:voit|retrouve)\\b`),
  new RegExp(`\\b${ASKED}\\b[^.!?\\n]{0,40}\\b(?:is|are|has been|have been)\\s+(?:(?:now|all|already)\\s+)*(?:booked|confirmed|reserved|held|set|yours)\\b`), /\byou.?(?:re| are)\s+(?:all set|booked|confirmed)\b/, /\bwe.?(?:ll| will| have|ve)\s+(?:hold|keep|held|kept|booked|reserved)\b/, /\bsee you (?:tomorrow|tonight|on|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/,
  /\b(?:coche|vehiculo|reserva|todo)\b[^.!?\n]{0,40}\b(?:esta|queda|estan)\s+(?:ya\s+)?(?:reservad|confirmad|bloquead)/, /\b(?:le|te) (?:guardamos|hemos reservado)\b/, /\bhasta manana\b/,
  /\b(?:rah?i|rah|raha)\b[^.!?\n]{0,15}\b(?:m[7h]aj?ou?z|mahjou|reserv|confirm|bloqu)/, /\b(?:ghedwa|ghodwa|ghoudwa)\b[^.!?\n]{0,20}\b(?:n?chall?ah|inch?allah|nchouf|nchoufouk|aeroport|matar)/,
];
/** Phrase au conditionnel : « réservée DÈS RÉCEPTION de l'acompte », « pas encore bloquée » = la vérité, pas une promesse. */
const NOT_YET = /\b(?:acompte|arbo?un|3arbo?un|deposit|anticipo|une fois|des que|des reception|apres|quand|lorsque|sans|si|s.il|pas|plus|jamais|avant de|pour (?:bloquer|reserver|confirmer)|once|when|after|until|as soon as|not|n.?t|if|cuando|en cuanto|aun|todavia|mazal|ki)\b/;
/** 02/01/2027 : « c'est réservé », « à demain », « on vous la garde », « la voiture vous attend » à un client qui n'a rien versé (règle du jour : pas d'acompte = pas de voiture bloquée). */
export function claimsBooked(reply: string): boolean {
  return reply.split(/(?<=[.!?؟])\s+|\n+/).some(raw => {
    if (/[?؟]\s*$/.test(raw.trim())) return false;
    if (/محجوز[ةه]?\s*(?:لك|ليك|لكم|ليكم|باسمك|باسمكم)|تم\s+(?:تأكيد|حجز|الحجز)|حجزنا\s*(?:لك|لكم)|نخلوها\s*لك/.test(raw)) return !/عربون|مازال|بعد استلام|فور/.test(raw);
    const t = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'");
    return BOOKED.some(re => re.test(t)) && !NOT_YET.test(t.replace(/\bpas de soucis?\b|\b(?:si|s'il) (?:vous|te) plait\b|\bif you like\b/g, ' '));
  });
}
/** La règle entière, pour TOUS les canaux : ni dispo sans la confirmation de Kouider, ni réservation promise sans voiture vraiment bloquée pour lui. */
export async function overPromises(reply: string, chat: string, ch: 'wa' | 'tt' = 'wa'): Promise<'dispo' | 'reserve' | null> {
  if (claimsAvailability(reply) && !(await hasConfirmation(chat).catch(() => false))) return 'dispo';
  if (!claimsBooked(reply)) return null;
  const M = await import('./client-memory.js');
  if (await M.hasHeldBooking(ch, chat).catch(() => false)) return null;
  // Kouider le lui a déjà écrit lui-même (location réglée de vive voix, pas encore notée) : on ne le contredit pas
  return (await M.sentTo(ch, chat).catch(() => [] as string[])).some(claimsBooked) ? null : 'reserve';
}

/** Réponse sûre dans la langue du client : on vérifie, on revient vers lui (+ période chargée si fêtes). */
export function checkingText(l: ClientLang, clientText = ''): string {
  // 26/12 : « très demandée » seulement quand c'est vrai (mi-décembre → 5 janvier) ; avant, tout janvier y passait
  const d = startDay(clientText), busy = d ? /-12-(1[5-9]|[23]\d)$|-01-0[1-5]$/.test(d) : /r[ée]veillon|f[êe]tes de fin|nouvel an/i.test(clientText);
  return {
    darija_latin: `Saha, c'est noté 👍 ${busy ? 'Had la période rahi demandée bezaf. ' : ''}Nchoufou la dispo 3la les dates ta3ek w nroddoulek khbar nchallah.`,
    darija_ar: `صحا، سجلنا 👍 ${busy ? 'هاد لابيريود راهي مطلوبة بزاف. ' : ''}نشوفو الديسپو على لي دات تاعك ونردولك خبر إن شاء الله.`,
    arabe: `شكرا، تم التسجيل 👍 ${busy ? 'هذه الفترة مطلوبة جدا. ' : ''}سنتحقق من التوفر في تواريخك ونعود إليك في أقرب وقت.`,
    fr: `C'est noté, merci 👍 ${busy ? 'C\'est une période très demandée. ' : ''}On regarde pour vos dates et on revient vers vous très vite.`,
    en: `Noted, thank you 👍 ${busy ? 'It\'s a very busy period. ' : ''}We're checking availability for your dates and will get back to you very soon.`,
    autre: `Noted, thank you 👍 ${busy ? 'It\'s a very busy period. ' : ''}We're checking availability for your dates and will get back to you very soon.`,
    es: `Anotado, gracias 👍 ${busy ? 'Es un periodo con mucha demanda. ' : ''}Comprobamos la disponibilidad para sus fechas y le respondemos muy pronto.`,
  }[l];
}

/** 29/12 : « Chendkom les voitures disponibles ?? » alors qu'on lui a déjà dit qu'on vérifie → il recevait les prix. Il redemande : on le lui dit franchement. */
export const ASKS_DISPO = /\bdispos?\b|disponib|availab|\blibres?\b|\bkay(?:e?n|na)\b|متوفر|كاين|متاح/i;
export const stillChecking = (l: ClientLang): string => ({
  darija_latin: 'Mazal ma jatnach la confirmation 3la les dates ta3ek. Ki tkoun 3andna, nroddoulek direct hna.', darija_ar: 'مازال ما جاتناش الكونفيرماسيون على لي دات تاعك. كي تكون عندنا، نردولك ديراكت هنا.',
  arabe: 'لم يصلنا التأكيد بعد بخصوص تواريخك. سنرد عليك هنا فور حصولنا عليه.', fr: 'On attend encore la confirmation pour vos dates. Dès qu\'on l\'a, on vous répond ici.',
  en: 'We are still waiting for confirmation for your dates. As soon as we have it, we will reply to you here.', autre: 'We are still waiting for confirmation for your dates. As soon as we have it, we will reply to you here.',
  es: 'Todavía esperamos la confirmación para sus fechas. En cuanto la tengamos, le respondemos aquí.' })[l];

/** 26/12 : une phrase laissait croire qu'une voiture est libre → TOUTE la réponse devenait « on vérifie pour vos dates ». On enlève seulement cette phrase, et on dit ce qui est vrai. `all` : tous ses messages. */
export function withoutDispo(reply: string, clientText: string, all = clientText): string {
  const l = detectClientLang(clientText || all);
  const kept = reply.split(/(?<=[.!?؟])\s+|\n+/).map(x => x.trim()).filter(x => x && !claimsAvailability(x) && !claimsBooked(x)).join(' ').trim();
  const good = /[\p{L}]{3,}.*[\p{L}]{3,}.*[\p{L}]{3,}/u.test(kept) && kept.length >= 40 && !claimsAvailability(kept);
  if (notRental(clientText) || !rentalAsked(all)) return good ? kept : {
    darija_latin: 'Saha, c\'est noté 👍 Nchoufou w nroddoulek khbar nchallah.', darija_ar: 'صحا، سجلنا 👍 نشوفو ونردولك خبر إن شاء الله.',
    arabe: 'شكرا على رسالتك 👍 سنطلع على طلبك ونعود إليك في أقرب وقت.', fr: 'Merci pour votre message 👍 On regarde votre demande et on revient vers vous très vite.',
    autre: 'Thank you for your message 👍 We\'ll look into your request and get back to you very soon.',
    en: 'Thank you for your message 👍 We\'ll look into your request and get back to you very soon.', es: 'Gracias por su mensaje 👍 Miramos su solicitud y le respondemos muy pronto.' }[l];
  const next = dateState(all) === 'full' ? checkingText(l, all) : clientAge(all) === null || dateState(all) === 'none' ? askDatesAge(l) : checkingText(l, all);
  if (!good) return next;
  return /v[ée]rifi|on regarde|nverif|nchouf|check|comprob|نشوف|dates|التواريخ|fechas/i.test(kept) ? kept : `${kept}\n${next}`;
}

// ── 17/12 Kouider : « pour le moment on est au complet jusqu'à début janvier » → réponse PROPOSÉE à tous les clients dont la location
// commence avant la fin de l'année. Sa confirmation d'une voiture (dispo:confirmed) passe avant. À partir du 01/01 : on vérifie, comme avant.
const FULL = { from: '2026-12-17', to: '2026-12-31' };
const MONTHS: Array<[RegExp, number]> = [[/^(d[ée]c|ديسمبر)/i, 12], [/^(jan|جانفي|جا\s?نفي|يناير)/i, 1], [/^(f[ée]v|feb|فيفري|فبراير)/i, 2], [/^(mars|march|مارس)/i, 3], [/^(nov|نوفمبر)/i, 11]];
const MON = '(d[ée]c[a-zé]*|jan[a-z]*|f[ée]v[a-zé]*|feb[a-z]*|mars|march|nov[a-z]*|ديسمبر|جانفي|جا\\s?نفي|يناير|فيفري|فبراير|مارس|نوفمبر)';
export const fullOn = (day: string): boolean => day >= FULL.from && day <= FULL.to;
/** Jour de DÉBUT demandé (AAAA-MM-JJ), null si pas clair. « 18 au 22 décembre », « من 29 حتي 2 », « 29/12 ». */
export function startDay(raw: string, now = new Date()): string | null {
  const t = raw.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/ى/g, 'ي');
  const iso = (d: number, m: number): string | null => {
    if (d < 1 || d > 31 || m < 1 || m > 12) return null;
    const y = now.getUTCFullYear() + (m < now.getUTCMonth() + 1 ? 1 : 0);
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  const month = (w: string) => MONTHS.find(([re]) => re.test(w))?.[1] ?? 0;
  const SEP = '\\s*(?:au|jusqu.?au|[àa]|-|to|until|hata|hatta|hta|7ata|ila|حتي|إلي|الي)\\s*(?:le\\s+|l\\s+)?';
  const M = new RegExp(`(\\d{1,2})(?:er)?\\s*${MON}?${SEP}(\\d{1,2})(?:er)?(?!\\s*[/.]?\\d)\\s*${MON}?`, 'i').exec(t);
  const S = /(?<!\d)(\d{1,2})\s*[\/.]\s*(\d{1,2})(?!\d)/.exec(t);
  const One = new RegExp(`(\\d{1,2})(?:er)?\\s*${MON}`, 'i').exec(t);
  if (S && Number(S[2]) <= 12 && (!M || S.index <= M.index)) return iso(Number(S[1]), Number(S[2]));
  if (M) {
    const a = Number(M[1]), b = Number(M[3]);
    const m1 = M[2] ? month(M[2]) : 0, m2 = M[4] ? month(M[4]) : 0;
    if (m1) return iso(a, m1);
    if (m2) return iso(a, a <= b ? m2 : m2 === 1 ? 12 : m2 - 1);
    if (One) return iso(Number(One[1]), month(One[2]!));            // « من 29 حتي 2 » puis « 29ديسمبر »
    if (a > b && a >= now.getUTCDate()) return iso(a, now.getUTCMonth() + 1);
    return null;
  }
  return One ? iso(Number(One[1]), month(One[2]!)) : null;
}
export function isFull(clientText: string, now = new Date()): boolean {
  const d = startDay(clientText, now);
  return !!d && d >= FULL.from && d <= FULL.to;
}
/** Complet sur ses dates, et Kouider n'a pas confirmé de voiture pour lui (ou en général). */
export async function fullFor(chat: string, clientText: string): Promise<boolean> {
  return isFull(clientText) && !(await hasConfirmation(chat).catch(() => false));
}
export const FULL_RE = /complet jusqu'[àa] d[ée]but janvier|complet hata l bdayet janvier|كومبلي حتى لبداية جانفي|محجوزة حتى بداية جانفي|fully booked until early January|completos hasta principios de enero|رانا كومبلي/i;
export function fullText(l: ClientLang): string {
  return {
    darija_latin: 'Salam, merci 3la le message 🙏 Malheureusement rana complet hata l bdayet janvier. Nchallah l khatra jaya. FIK Conciergerie.',
    darija_ar: 'السلام عليكم، شكرا على الرسالة 🙏 للأسف رانا كومبلي حتى لبداية جانفي. إن شاء الله الخطرة الجاية. FIK Conciergerie.',
    arabe: 'السلام عليكم، شكرا على رسالتكم 🙏 للأسف كل سياراتنا محجوزة حتى بداية جانفي. نتمنى أن نستقبلكم في إقامتكم القادمة إن شاء الله. FIK Conciergerie.',
    fr: 'Bonjour, merci pour votre message 🙏 Malheureusement, nous sommes au complet jusqu\'à début janvier. Nous espérons pouvoir vous accueillir lors de votre prochain séjour. FIK Conciergerie.',
    en: 'Hello, thank you for your message 🙏 Unfortunately we are fully booked until early January. We hope to welcome you on your next stay. FIK Conciergerie.',
    autre: 'Hello, thank you for your message 🙏 Unfortunately we are fully booked until early January. We hope to welcome you on your next stay. FIK Conciergerie.',
    es: 'Hola, gracias por su mensaje 🙏 Lamentablemente estamos completos hasta principios de enero. Esperamos poder atenderle en su próxima estancia. FIK Conciergerie.',
  }[l];
}

// ── 26/11 (suite) : quand KOUIDER confirme une dispo, Dzaryx peut la dire ─────────────────────────────────────
// « si moi je lui dis cette voiture est dispo, Dzaryx le sait et répond avec ça ; si je confirme que j'ai des voitures,
//   il demande au client s'il a des préférences ». Ses mots exacts sont gardés 72 h (kv dispo:confirmed).

const KEY = 'dispo:confirmed';
const TTL_MS = 72 * 3600_000;
export interface DispoConfirm { text: string; chat?: string; at: string; full?: boolean }

async function load(): Promise<DispoConfirm[]> {
  try { return (JSON.parse((await kvGet(KEY)) ?? '[]') as DispoConfirm[]).filter(c => Date.now() - Date.parse(c.at) < TTL_MS); } catch { return []; }
}

/** Message de Kouider = confirmation de dispo ('yes'), « c'est complet » ('full'), sinon null. */
export function dispoWords(msg: string): 'yes' | 'full' | null {
  const t = msg.toLowerCase();
  if (/complet|plus rien|rien de (dispo|libre)|aucune? (voiture|dispo)|pas de (dispo|voiture)|(est|sont) (pas|plus) (dispo|libre)|makach|ma kaynach|ما كاين/.test(t)) return 'full';
  if (/\b(dispo\w*|libres?|kayn?a?|available)\b|\b(on a|j'ai|il y a|y a)\b[^.?!]{0,30}\b(voiture|clio|duster|creta|500x|polo|picanto|i10|sandero|logan|tomobil|v[ée]hicule)/.test(t)) return 'yes';
  return null;
}

export async function confirmDispo(text: string, chat?: string): Promise<void> {
  const all = await load();
  all.unshift({ text: text.trim().slice(0, 400), chat: chat || undefined, at: new Date().toISOString(), full: dispoWords(text) === 'full' || undefined });
  await kvSet(KEY, JSON.stringify(all.slice(0, 30)), 72 * 3600);
}

/** Confirmations utiles pour ce client : les siennes + les générales (« la Clio est dispo du 18 au 22 »). */
export async function confirmationsFor(chat?: string): Promise<DispoConfirm[]> {
  const c = (chat ?? '').toLowerCase();
  return (await load()).filter(x => !x.chat || (c && x.chat.toLowerCase() === c));
}

/** Règle à mettre dans le prompt : la règle absolue + ce que Kouider a confirmé lui-même. */
export async function noDispoRule(chat?: string): Promise<string> {
  const conf = await confirmationsFor(chat);
  if (!conf.length) return NO_DISPO_RULE;
  return `${NO_DISPO_RULE}
EXCEPTION — CE QUE KOUIDER A CONFIRMÉ LUI-MÊME (seule source valable, ses mots exacts, plus récent d'abord) :
${conf.map(x => `• ${new Date(x.at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${x.chat ? ` (pour ${x.chat})` : ' (général)'} : « ${x.text} »`).join('\n')}
→ Si ça couvre les dates du client : s'il a cité des voitures précises, dis au client que CES voitures-là sont disponibles pour ses dates (rien d'autre, aucune autre voiture) et demande laquelle il préfère ; s'il a juste dit qu'il y a des voitures, dis qu'on a de la disponibilité et demande ses PRÉFÉRENCES (petite citadine ou SUV, boîte manuelle ou automatique, nombre de personnes et de valises). S'il a dit que c'est complet : excuse-toi poliment, c'est complet sur ces dates. Si ça ne couvre pas ses dates : on vérifie et on revient vers lui.`;
}

/** Kouider a confirmé quelque chose pour ce client → le filtre « dispo promise » ne s'applique plus. */
export async function hasConfirmation(chat?: string): Promise<boolean> {
  return (await confirmationsFor(chat)).some(x => !x.full);
}

/** Kouider répond à une réponse proposée par « la Clio est dispo » / « j'ai des voitures » / « c'est complet » :
 *  on retient et on réécrit la réponse au client avec ça. */
export async function draftFromConfirmation(chat: string, clientText: string, convo: string, kouider: string): Promise<string> {
  await confirmDispo(kouider, chat);
  const { runReadOnlyAgent } = await import('./readonly-agent.js');
  const CL = await import('./client-lang.js');
  const ng = await import('./night-guard.js');
  const info = await ng.publicInfo().catch(() => '');
  const system = `Tu écris la réponse (WhatsApp ou TikTok) de FIK Conciergerie (location de voitures à Oran) à un client, à la place de Kouider qui la relira.
Courte (1 à 3 phrases), chaleureuse, ne redemande pas ce que le client a déjà donné.
${CL.langRule(clientText)}
${await noDispoRule(chat)}
${CL.detectClientLang(clientText) === 'darija_latin' ? `Exemples de BONNE darija d'Oran en lettres latines (jamais de lettres arabes mélangées, jamais d'anglais) : « Saha, men 18 hata 22 décembre 3andna la Clio w la Creta disponibles 👍 Chawala li rak baghiha fihom ? » · « Saha, 3andna de la dispo l les dates ta3ek 👍 Cha rak baghi : petite citadine wella SUV, boîte manuelle wella automatique ? Ch7al rakom, w ch7al men valise ? » · « Smahli khouya, malheureusement c'est complet men 18 hata 22 décembre. »` : ''}
Prix : seulement ceux écrits dans les infos ci-dessous, sinon n'en donne pas. Ne cite jamais Houari ni la Belgique.
INFOS FIK :
${info.slice(0, 5000)}
Réponds UNIQUEMENT avec le texte du message.`;
  const r = await runReadOnlyAgent(`Discussion avec « ${chat} » :\n${(convo || clientText).slice(-2500)}\n\nKouider vient de me dire : « ${kouider} ». Écris la réponse au client.`,
    { system, sessionId: 'wa_dispo_ok', maxRounds: 1, client: true, maxTokens: 400, quality: true });
  let out = r.text.trim().replace(/^["«]\s*|\s*["»]$/g, '').slice(0, 700);
  if (out && clientText && !CL.replyMatches(clientText, out)) out = await CL.rewriteInLang(out, clientText).catch(() => out);
  return out;
}

/** Outil du cerveau : Kouider dit à Dzaryx ce qui est dispo (ou complet), même sans client en attente. */
const DISPO_WORDS = /dispo|complet|libre|plein|full|disponible|lou[ée]|r[ée]serv[ée]|reste|pas de (voiture|place|v[ée]hicule)|j['’ ]?ai (des|une|la|le|plus|pas|rien|aucune?) |prends? (la|le)|available/i;

/** Ses mots (sans les blocs [ … ] système) du dernier message de la session, s'il date de moins de 10 min. null = inconnu → on ne bloque pas. */
async function lastOwnWords(sid: string): Promise<string | null> {
  if (!sid || sid === 'unknown') return null;
  try {
    const { supabase } = await import('./supabase.js');
    const { ownWords } = await import('./agentic-fallback.js');
    const { data } = await supabase.from('conversations').select('content,created_at').eq('session_id', sid).eq('role', 'user')
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!data || Date.now() - new Date(String(data.created_at)).getTime() > 10 * 60_000) return null;
    return ownWords(String(data.content ?? ''));
  } catch { return null; }
}

export async function dispoTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'list');
  if (a === 'set') {
    const text = String(input['text'] ?? '').trim();
    if (!text) return '❌ Dis-moi ce qui est dispo (ses mots exacts dans text).';
    // 29/11 (contrôle de nuit 28/11) : « je lui ai déjà répondu » → le cerveau a inventé « complet du 18 au 22 » et l'a retenu.
    // On ne retient que si SON dernier message parle lui-même de dispo / complet.
    const said = await lastOwnWords(String(input['_sid'] ?? ''));
    if (said !== null && !DISPO_WORDS.test(said)) {
      return `❌ Pas retenu : Kouider n'a pas dit lui-même ce qui est dispo ou complet (« ${said.slice(0, 80)} »). N'invente rien : demande-lui ce qu'il a répondu au client si besoin.`;
    }
    await confirmDispo(text, input['chat'] ? String(input['chat']) : undefined);
    return `✅ Retenu 72 h${input['chat'] ? ` pour ${input['chat']}` : ''} : « ${text} ». Les prochaines réponses aux clients s'en serviront (et seulement de ça).`;
  }
  if (a === 'clear') { await kvSet(KEY, '[]', 60); return '✅ Plus aucune dispo confirmée : Dzaryx dit de nouveau « on vérifie et on revient vers vous ».'; }
  const all = await load();
  return all.length ? `Dispos confirmées par toi (72 h) :\n${all.map(x => `• ${x.chat ? `${x.chat} : ` : ''}« ${x.text} »`).join('\n')}` : 'Aucune dispo confirmée : Dzaryx répond « on vérifie et on revient vers vous ».';
}
