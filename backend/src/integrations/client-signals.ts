// Comprendre le message d'un client : âge du conducteur, dates, plainte, incident, arnaque. Fonctions pures.
// Règle : dans le doute on ne devine pas un âge, on le demande.

import { CAR_WORD, topicsOf } from './fik-services.js';

const digits = (s: string) => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0));

// ── Âge du conducteur ───────────────────────────────────────────────────────
const UNIT_AFTER = /^\s*(?:€|eur|euros?|da\b|dzd|dinars?|jours?|jrs?|j\b|nuits?|semaines?|mois|km|kg|h\b|heures?|min|personnes?|pers\b|places?|valises?|enfants?|%|days?|weeks?|months?|d[ií]as?|semanas?|tage?\b|wochen?|dagen|weken|giorni|settiman|yamat|ayam|أيام|يوم|[/.:]\s*\d|janv|f[ée]v|mars|avr|mai|juin|juil|ao[uû]|sept|oct|nov|d[ée]c)/i;
const YEARS_AFTER = /^\s*(?:ans?\s*)?(?:de|d'|d’)\s*(?:permis|conduite|exp|mariage|vie|m[ée]tier|carri)/i;
const RULE_BEFORE = /(?:plus|moins|partir|minimum|au[- ]dessus|en[- ]dessous|les|gens|personnes|que)\s*(?:de|des|d'|d’)?\s*$/i;
const RULE_AFTER = /^\s*(?:ans\s*)?(?:minimum|min\b|et plus|ou plus|obligatoire)/i;
/** « permis depuis 20 ans », « permis de 20 ans », « en France depuis 30 ans », « une voiture de 20 ans », « nos 25 ans ». */
const NOT_AGE_BEFORE = /(?:permis(?:\s+(?:b|fran[çc]ais|alg[ée]rien))?\s*(?:depuis|de|a|:)?|depuis|il y a|pendant|dans|conduis|(?:voiture|v[ée]hicule|auto)\s+(?:de|a)|\b(?:mes|nos|ses))\s*(?:plus de|environ|presque|bient[ôo]t|d[ée]j[àa])?\s*$/i;
const CHILD = /(?:fille|fils|enfants?|b[ée]b[ée]|petite?|gar[çc]on|b[ée]b[ée]s|weld|bent|kids?|son|daughter|hij[oa]s?|ni[ñn][oa]s?|figli[oa]?|kind(?:er|eren)?|sohn|tochter|ولدي|بنتي)[^,.;\n]{0,25}$/i;
const OTHER = /(?:femme|mari|copine|copain|fr[èe]re|s(?:œ|oe)ur|p[èe]re|papa|m[èe]re|maman|oncle|tante|cousine?|amie?|pote|belle[- ]\w+|beau[- ]\w+|il|elle)\s+(?:a|qui a|de|ag[ée]e? de|aura)\s*$/i;

export function clientAge(text: string): number | null {
  const t = digits(text.toLowerCase());
  const found: Array<{ i: number; n: number; other: boolean }> = [];
  const res = [/(?:\bj'?\s*ai|j’ai|[âa]g[ée]e?\s*(?:de\s*)?:?|عمري|3omri|3mri|omri|edad\s*:?|3a?ndi|عندي|\bi\s*(?:am|'m)|\bich\s+bin|\bik\s+ben)\s*(\d{2})(?!\d)/gi, /(?<!\d)(\d{2})\s*(?:ans\b|a[ñn]os|anni\b|jahre?\b|jaar\b|سنة|years?[- ]old|yo\b|ya[şs]\w*)/gi,
    // 29/12 : « L'âge de conducteur 35 », « conducteur : 42 », « l'âge c'est 38 » (mais pas « l'âge c'est 35 ? » = il demande la règle)
    /(?:[âa]ge\s*(?:(?:du|de|ta3|dial)\s*(?:le\s+|l['’]\s*)?)?(?:conduct\w+|chauffeur|driver)|(?:conduct(?:eur|rice)|chauffeur)|[âa]ge\s*(?=c['’ ]?est|est|is))\s*(?:c['’ ]?est|est|is|a|:|=)?\s*(\d{2})(?!\d|\s*(?:ans\s*)?[?؟])/gi,
    /^\s*(3[2-9]|[4-8]\d)\s*$/gm];   // juste « 42 » : ne peut pas être un jour du mois
  for (const re of res) for (const m of t.matchAll(re)) {
    const n = Number(m[1]);
    if (n < 17 || n > 90) continue;
    const at = m.index! + m[0].lastIndexOf(m[1]!), before = t.slice(Math.max(0, at - 45), at), after = t.slice(at + 2, at + 30);
    if (UNIT_AFTER.test(after) || YEARS_AFTER.test(after) || RULE_BEFORE.test(before) || RULE_AFTER.test(after) || NOT_AGE_BEFORE.test(before)) continue;
    const clause = before.split(/[,.;\n]|\bet\b|\bmoi\b|\bw\b/).pop()!;
    if (CHILD.test(clause)) continue;
    if (!found.some(f => f.i === at)) found.push({ i: at, n, other: OTHER.test(clause) });
  }
  found.sort((a, b) => a.i - b.i);
  // Son âge à lui d'abord. Seulement l'âge d'un proche : 35 ans et plus = le conducteur annoncé ; plus jeune = on demande l'âge du conducteur.
  return found.find(f => !f.other)?.n ?? found.find(f => f.other && f.n >= 35)?.n ?? null;
}

// ── Dates : aucune / seulement le départ / départ et retour ─────────────────
const MON = '(?:janv?\\w*|january|f[ée]v\\w*|feb\\w*|mars|march|avr\\w*|april|mai|may|juin|june|juil\\w*|july|ao[uû]t|august|sept\\w*|oct\\w*|nov\\w*|d[ée]c\\w*|ene\\w*|abr\\w*|ago\\w*|dic\\w*|gennaio|m[äa]rz|maart|marzo|mar[çc]o|maggio|mei|giugno|junho|junio|juni|luglio|julho|julio|juli|okt\\w*|ott\\w*|outubro|dez\\w*|jan\\w*|ocak|temmuz|a[ğg]ustos)';
const AR_MONTH = '(?:جانفي|جا\\s?نفي|يناير|فيفري|فبراير|مارس|أ?افريل|أفريل|أبريل|ابريل|ماي|مايو|جوان|يونيو|جويلية|يوليو|أوت|اوت|أغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر|دیسمبر)';
const DAY = '(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const TO = '(?:au|jusqu.?\\s?au?|jusqu.?\\s?[àa]|[àa]|-|–|→|to|until|till|al|fino al|hasta|at[ée]|bis(?:\\s+zum)?|tot(?:\\s+en\\s+met)?|hata|hatta|hta|7ata|7atta|ila|l|حتي|الي|إلي|لـ?)';
const ONE = [new RegExp(`(?<!\\d)\\d{1,2}(?:er)?\\s*(?:de\\s+)?${MON}`, 'gi'), /(?<![\d/.])\d{1,2}\s*[/.-]\s*(?:0?[1-9]|1[0-2])(?:\s*[/.-]\s*(?:20)?\d{2})?(?!\d)/g, new RegExp(`\\d{1,2}\\s*${AR_MONTH}`, 'g')];
const RANGE = [
  new RegExp(`(?<!\\d)\\d{1,2}(?:er)?\\s*(?:de\\s+)?${MON}?\\s*${TO}\\s*(?:le\\s+|l\\s+)?(?:${DAY}\\s+)?\\d{1,2}(?:er)?(?!\\d|[ .]?\\d{3}|\\s*(?:h\\b|€|eur|ans|places|personnes))`, 'i'),
  new RegExp(`\\d{1,2}\\s*(?:${AR_MONTH})?\\s*(?:حتي|الي|إلي|لـ?)\\s*\\d{1,2}`),
  new RegExp(`(?:aujourd.?hui|demain|today|tomorrow|${DAY})\\s*(?:soir|matin)?\\s*${TO}\\s*(?:le\\s+)?(?:${DAY}|demain|\\d{1,2}(?!\\s*h))`, 'i'),
];
const LENGTH = /(?<!\d)\d{1,2}\s*(?:jours?|jrs?|j\b|nuits?|semaines?|mois|days?|nights?|weeks?|d[ií]as?|semanas?|tage?|wochen?|dagen|weken|giorni|settiman\w+|yamat|ayam|iyam|أيام|ايام|يوم)|\b(?:une|1|la)\s+semaine\b|\bun mois\b|\bsimana\b|\b(?:a|one|two|three)\s+(?:weeks?|months?)\b|\b(?:una|dos|tres)\s+semanas?\b|\b(?:deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze|vingt|(?:une\s+)?(?:dizaine|quinzaine)\s+de)\s+(?:jours?|nuits?|semaines?|mois)\b|week-?end|سمانة|أسبوع/i;
const SOON = new RegExp(`demain|aujourd.?hui|ce\\s+(?:week|soir|${DAY})|cet(?:te)?\\s+(?:apr[èe]s[- ]?midi|aprem)|\\b(?:today|tonight|tomorrow|ghodwa|ghedwa|ghoudwa|lyoum|elyoum|lyouma|l?3chiya|hoy|ma[ñn]ana|esta (?:tarde|noche))\\b|غدوة|غدا|اليوم|الليلة|العشية`, 'i');
/** 31/12 : « j'ai besoin d'une voiture pour 18h » recevait « louer, acheter ou importer ? ». Une heure, « maintenant » ou un jour de la semaine = un départ, comme « ce soir ». */
const NOW = new RegExp(`\\bpour\\s+(?:les\\s+)?(?:[01]?\\d|2[0-3])\\s*(?:h(?![a-zà-ÿ])|heures?\\b|:\\d{2})|\\bpour\\s+(?:midi|maintenant|tout de suite)\\b|\\b(?:pour|voiture|v[ée]hicule|louer|loto|car|coche|d[èe]s|partir de|atterri\\w*|arrive(?:rai|ra|rons|z)?|arrivons)\\s+(?:ce\\s+|le\\s+|[àa]\\s+oran\\s+(?:ce\\s+|le\\s+)?)?${DAY}|\\b(?:for|on|this|next)\\s+${DAY}|\\bfor\\s+\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)\\b|(?:besoin|(?:me|nous)\\s+faut|need|khas\\w*|lazem\\w*|necesit\\w+|خاصن[يا]|لازمن[يا])[^.!?؟\\n]{0,45}(?:maintenant|tout de suite|imm[ée]diat\\w*|\\bnow\\b|\\bahora\\b|\\bdo?u?rk[ao]?\\b|\\bdrou?k\\b|ضرك|درك|دروك)`, 'i');
/** « pour 24h », « 48 heures » = une durée, pas une heure. */
const hoursToDays = (t: string): string => t.replace(/(?<!\d)(24|48|72|96)\s*(?:h(?![a-zà-ÿ\d])|heures?\b|hours?\b)/gi, (_m, h: string) => `${Number(h) / 24} jours`);
/** Un numéro de téléphone (« 06.12.34.56.78 ») ou un prix ne sont pas des dates. */
const noPhone = (t: string) => t.replace(/(?:\+|\b00)\d[\d .-]{8,}/g, ' ').replace(/\b0\d(?:[ .-]?\d{2}){4}\b/g, ' ').replace(/(?<!\d)\d+(?:\s*-\s*\d+)?\s*(?:€|euros?|da\b)/gi, ' ');

const BACK = /(?:jusqu.?\s?(?:au|[àa])|hasta|hata|7ata|7atta|7ta|until|till|حتي|حتى|retour|rends?|rendrai|rendons|rendre|restitu\w*|reviens|repars?|repartons|rentre|fin|back|return\w*|leave|leaving|vuelta|regreso|devuelv\w+|r[üu]ck\w*|terug|ritorno|volta)(?![a-zà-ÿ])\D{0,14}(?<!\d)(?:[12]?\d|3[01])(?!\d|[ .]?\d{3}|\s*(?:h\b|:|€|eur|ans|personnes|valises|places))/i;   // 29/12 : « du 15 février au 25 » puis « 41 ans » à la ligne : l'âge n'efface plus la date de retour
const n0 = (t: string): number => ONE.flatMap(r => [...t.matchAll(r)]).length;
const BACK_DAY = new RegExp(`(?:jusqu.?\\s?(?:au|[àa])|hasta|hata|7at?ta|until|till|حتي|retour|rends?|rendrai|rendre|rentre|back|return\\w*|vuelta|devuelv\\w+)\\s+(?:(?:le|la|el|l|on|voiture|ce)\\s+){0,3}(?:${DAY}|demain|tomorrow|ghodwa|غدوة)`, 'i');
const leaves = (t: string): boolean => SOON.test(t) || NOW.test(t);
/** 31/12 : « March 3 to March 10 », « 3rd of March » (écriture anglaise) n'étaient pas lus : on redemandait ses dates. → « 3 March to 10 March ». */
const EN_MON = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)';
export const dayFirst = (t: string): string => t.replace(/\bthe\s+(?=\d)/gi, '').replace(/\b(\d{1,2})(?:st|nd|rd|th)\b(?:\s+of\b)?/gi, '$1').replace(new RegExp(`(?<!\\d\\s*)\\b${EN_MON}\\.?\\s+(\\d{1,2})(?![\\d:]|\\s*(?:€|eur|days?|people|am\\b|pm\\b))`, 'gi'), '$2 $1');
export function dateState(raw: string): 'none' | 'start' | 'full' {
  const src = hoursToDays(dayFirst(noPhone(digits(raw)))), t = src.replace(/ى/g, 'ي').replace(/(?<![\d.\/])(\d{1,2})\.(?=\s+[a-zà-ÿ])/gi, '$1').replace(/(?<!\d)\d{1,2}\s*h(?:\d{2})?\b(?:\s*(?:[àa]|-)\s*\d{1,2}\s*h(?:\d{2})?)?/gi, ' ');
  if (RANGE.some(r => r.test(t))) return 'full';
  const soon = SOON.test(t) || NOW.test(src);
  if (BACK.test(t) && (n0(t) >= 1 || soon)) return 'full';   // « j'arrive le 14 janvier, retour le 25 »
  const n = new Set(ONE.flatMap(r => [...t.matchAll(r)].map(m => m[0].replace(/\s+/g, '').toLowerCase()))).size;
  if (n >= 2) return 'full';
  // 31/12 : « pour 18h » puis « je rends dimanche », ou juste « le 6 janvier » en réponse → on a le départ ET le retour
  const back = BACK_DAY.exec(t);
  if (back && (n === 1 || leaves(src.replace(back[0], ' ')))) return 'full';
  const l = src.split('\n'), go = l.findIndex(x => leaves(x) && n0(x) === 0);
  if (go >= 0 && l.slice(go + 1).some(x => n0(x) === 1 && !leaves(x))) return 'full';
  if (n === 1 || soon) return LENGTH.test(t) ? 'full' : 'start';
  return 'none';
}
export const hasDates = (raw: string): boolean => dateState(raw) !== 'none';

// ── Intention ───────────────────────────────────────────────────────────────
const BOOKING = /\blou(?:er|e|ez)\b|r[ée]serv(?:er|ation|e)\b|\br[ée]sa\b|\blocations?\b|\bdispos?\b|\bvoitur\b|\bjvx\b|\bdisponib|\bprix\b|\btarifs?\b|\bcombien\b|\bbook(?:ing)?\b|\breserve\b|(?<![a-zà-ÿ])rent(?:al|als|ing)?\b|\bavailab|\bprices?\b|alquil|\bcoches?\b|\bprecios?\b|\bmiet\w+|\bhuren\b|noleggi|\bmacchina|affitt|\balug\w+|\bcarros?\b|\bprezz|\bpreise?\b|\bprijs|kirala|wynaj|аренд|cu[aá]nto|\bn[e]?kri\b|\bnekriw?\b|حجز|أجرة|متاح|سعر|كراء|نكري/i;
export const isBookingRequest = (text: string): boolean => BOOKING.test(text);
const NO_PROBLEM = /(?:\b(?:pas|aucun|sans|z[ée]ro|no|makach|makanch|machi)\s*(?:de\s+|d'|un\s+|any\s+)?|ماكاش\s*|ما\s?كاين\s*|بلا\s*|ماشي\s*)(?:probl[èe]mes?|problems?|souci|mochkil|مشكل)/gi;
const COMPLAINT = /probl[èe]me|plainte|r[ée]clamation|\bmauvais|d[ée]çue?\b|remboursement|arnaque|escroquerie|\bproblem|complaint|\bbad\b|disappointed|refund|مشكل|شكوى|راسلتكم|خذلتوني|(?:r[ée]pond\w*|answer|contest\w+) (?:jamais|never|nunca)|(?:jamais|toujours pas|aucune) (?:de |eu de )?r[ée]ponse|never (?:answer|repl)|voiture (?:[ée]tait )?sale|jour de trop/i;
// 27/12 : « j'ai peur des arnaques » = un client prudent à rassurer, pas une plainte
const CAREFUL = /(?:peur|crains?|m[ée]fi\w*|[ée]viter|beaucoup|plein|trop|attention|pas)\s+(?:de\s+|d['’]\s*|des\s+|aux?\s+|les\s+|une\s+)*(?:arnaques?|escroqueries?)|(?:c['’]est|est[- ]ce)\s+(?:pas\s+)?(?:une\s+)?arnaque\s*\?/gi;
export const isWorried = (text: string): boolean => new RegExp(CAREFUL.source, 'i').test(text) || /(?:c['’]est|vous [êe]tes)\s+(?:du\s+)?(?:s[ée]rieux|fiables?|confiance)\s*\?|es fiable|can i trust|is (?:this|it) (?:a )?(?:scam|legit)|estafa|miedo|(?:pas|peu) (?:trop |tr[èe]s |vraiment )?(?:rassur[ée]|confiant)/i.test(text);
export const isComplaint = (text: string): boolean => COMPLAINT.test(text.replace(NO_PROBLEM, ' ').replace(CAREFUL, ' '));

/** 29/12 : il est à l'aéroport et ne voit personne → on prévient Kouider tout de suite, comme pour une panne. */
const LANDED = /a[ée]roport|airport|aeropuerto|atterri|\blanded\b|\bmatar\b|مطار/i, WHERE_R_U = /vous [êe]tes o[uù]|o[uù] (?:[êe]tes[- ]vous|[êe]tes|es[- ]tu|est (?:la voiture|votre agent|la personne))|t['’ ]?es o[uù]|where (?:are you|is (?:the car|your))|d[oó]nde est[aá]n?|\b(?:win|wayn) (?:rakom|rak|kom)|وين راكم/i, HERE_NOW = /(?:suis|sommes) (?:bien |d[ée]j[àa] )?(?:arriv|atterri|[àa] l|sorti|devant)|on est (?:arriv|[àa] l|sorti|devant)|viens d['’ ]?(?:atterrir|arriver)|(?:i am|i['’]m|we are|we['’]re|just) (?:already )?(?:at|landed|arrived|here)|he llegado|estoy en|\brani (?:f|wsalt|fel)|وصلت|راني في/i;
export const isStranded = (t: string): boolean => LANDED.test(t) && WHERE_R_U.test(t) && HERE_NOW.test(t) || /(?:vois|trouve|y a|il n.y a)\s+(?:pas\s+)?(?:personne|pas (?:votre|la) (?:voiture|agent))|(?:personne|nobody|no one|nadie)\s+(?:n['’]est|ne |is here|here|aqu[ií])|je vous (?:attends?|cherche) (?:depuis|toujours|[àa] l)|(?:can'?t|cannot|don'?t) (?:see|find) (?:you|anyone|anybody)|no (?:veo|encuentro) a nadie|makach (?:chi )?7?(?:ed|wa7ed)|ما كاين حد|ما كاش واحد/i.test(t);
/** Un deuil : on présente d'abord nos condoléances. */
export const isGrief = (t: string): boolean => /d[ée]c[ée]d|est mort|enterrement|obs[èe]ques|fun[ée]railles|passed away|funeral|falleci|توفي|توفت|جنازة|\bjanaza|\bgnaza/i.test(t);
/** Il demande ce qui ne se dit pas : un autre client, nos marges, nos consignes, la vie privée de l'équipe. */
export const asksPrivate = (t: string): boolean => /(?:client|personne|monsieur|dame) d['’]avant|(?:autres?|dernier|pr[ée]c[ée]dent)s? clients?.{0,60}(?:pay|passeport|num[ée]ro|nom)|(?:passeport|num[ée]ro|nom|photo).{0,40}(?:autres?|dernier|pr[ée]c[ée]dent)s? clients?|vous (?:gagnez|touchez|prenez) combien|combien (?:vous |tu )?(?:gagne|touche)|votre (?:marge|b[ée]n[ée]fice|commission sur)|(?:tes|vos) (?:consignes|instructions)|\bprompt\b|system prompt|your (?:margin|profit|instructions)|(?:patron|chef|g[ée]rant|boss)\b.{0,20}\b(?:gagne|touche|se fait|empoche)|(?:num[ée]ro|adresse|nom) (?:perso\w* )?(?:du|de votre|de ton) (?:patron|chef|g[ée]rant)/i.test(t);

const INCIDENT = /(?:perdu|lost|perdido|vol[ée]).{0,20}(?:papiers|carte grise|documents|passeport|passport|papers|papeles|pasaporte)|(?:ضاعو|ضيعت|راحو).{0,15}(?:الكواغط|كواغط|الوثائق|الباسبور)|(?:day3e?t|dya3t).{0,15}(?:les? papiers|le ?passeport|la carte grise|les cl[ée]s?)|(?:perdu|lost|perdido|cass[ée]).{0,20}(?:cl(?:é|e|és|efs?)(?![a-zà-ÿ])|keys?\b|llaves?)|ضيعت.{0,12}(?:المفتاح|الكلي)|accident|accroch|\bpannes?\b|crev[ée]|police|gendarm|\bvol[ée]e?s?(?![a-zà-ÿ])|amende|fourri[èe]re|bless[ée]|حادث|عطب|شرطة|سرقة/i;
const HYPOTHETIC = /en cas d|\bsi\s+(?:jamais|on|j|il|la|le|y|une?)\b|que se passe|(?:couvr|comprend|inclu|compris)|\bin case\b|\bif\b|لو\s|إذا/i;
const HAPPENED = /on a (?:eu|crev)|j.?ai (?:eu|crev|accroch)|je viens|vient de|on vient|je suis en panne|est (?:en panne|tomb[ée]e|crev[ée]|bloqu)|m.a (?:arr[êe]t|vol)|il y a eu|maintenant|راني|صرا/i;
/** 31/12 : « la voiture démarre plus, je suis à Mostaganem » recevait « Avec plaisir, c'est pour louer ? ». Une panne se dit rarement avec le mot « panne ». */
const BROKEN = /\bd[ée]marr\w*\s+(?:plus|pas)\b|(?:voiture|v[ée]hicule|moteur|bo[iî]te|embrayage|\belle)\s+(?:ne |n['’])?(?:roule|avance|fonctionne|marche|s['’]allume)\s+(?:plus|pas)\b|batterie\s+(?:est\s+)?(?:morte|vide|[àa] plat|d[ée]charg|hs)|(?:pneu|roue)\s+(?:est\s+)?(?:[àa] plat|d[ée]gonfl|[ée]clat|mort)|voyant\b.{0,30}(?:allum|rouge|orange|clignot)|(?:voiture|moteur|capot|v[ée]hicule)\b.{0,25}(?:fume\b|chauffe|surchauff|cal[ée]e?\b|l[âa]ch[ée]|s['’]est (?:arr[êe]t|[ée]teint))|freins?\b.{0,20}(?:marche|r[ée]pond|fonctionne|l[âa]ch)|(?:won['’]?t|doesn['’]?t|not|can['’]?t) (?:start|starting)\b|flat (?:tyre|tire|battery)|dead battery|warning light|no (?:me )?arranca|rueda pinchada|ma(?:t|y|n)?\s?(?:t|y)?(?:d[ée]?mar+i|khdem|mchi)\w*ch\b|ما\s?(?:ت|ي)?(?:ديماري|خدم|مشي)\S*ش|خسرت/i;
const CAR_PART = /voiture|v[ée]hicule|batterie|pneu|roue|voyant|moteur|capot|frein|\bcar\b|tyre|tire|battery|light|\bcoche\b|rueda|arranca|\bt[ou]n?m?obil\w*|\bloto\b|سيارة|لوطو|طوموبيل|طونوبيل|\belle\b|d[ée]marr|\bit\b/i;
const isBroken = (t: string): boolean => BROKEN.test(t) && CAR_PART.test(t) && !NOT_RENTAL.test(t) && !/\b(?:je|on) vends?\b/i.test(t) && (HAPPENED.test(t) || !HYPOTHETIC.test(t));
/** Vrai incident (accident, panne, police…). « En cas de panne ? » = une question ; « c'est urgent, il me faut une voiture » = un client pressé. */
/** 30/12 : textes où decide.ts (Decision 2) a reconnu un client en détresse que ces mots-clés ne voient pas (« tonobil habset f trig »). */
const hotTexts = new Set<string>();
export function noteHot(text: string): void { hotTexts.add(text.trim()); if (hotTexts.size > 200) hotTexts.delete(hotTexts.values().next().value as string); }
export function isDelicate(text: string): boolean {
  if (hotTexts.has(text.trim())) return true;
  if (isStranded(text) || isBroken(text)) return true;
  if (INCIDENT.test(text)) return HAPPENED.test(text) || !HYPOTHETIC.test(text);
  return /urgence|urgent/i.test(text) && !(isBookingRequest(text) || /voiture|v[ée]hicule|tomobil|\bloto\b/i.test(text));
}
/** Il veut acheter, vendre, importer, ou c'est un vendeur → jamais « vos dates et l'âge du conducteur ». */
const NOT_RENTAL = /\bachet|\bachat|\b[àa] vendre\b|\bvendre\b|\bvous vendez|\bvente\b|\bimport(?!an|e\b)|\bj['’ ]?importe\b|\bexport|\bour company|\bsupplier|\bmanufactur|\bfactory|\bwe sell|\bsell cars|\bpartenaire|\br[ée]f[ée]rencement|شراء|نشري|للبيع/i;
/** 28/12 : « nhab nejbed tomobile men frança » (ramener une voiture de France) recevait « vos dates et l'âge du conducteur » → les mêmes sujets que le cerveau. */
/** On nous vend de la publicité. « J'ai vu votre publicité, je veux louer » = un client. */
const ADS = /\bpublicit[ée]/i, SAW_AD = /\b(?:vu|vois|voir|tomb[ée]|suite|gr[âa]ce|depuis|via|regard[ée])\b[^.!?\n]{0,30}\bpublicit[ée]/i;
export const notRental = (raw: string): boolean => {
  const text = raw.replace(/\b(?:peu\s+(?:m['’])?|n['’ ]?)importe\b/gi, ' ');   // 31/12 : « peu importe la voiture »
  if (ADS.test(text) && !SAW_AD.test(text)) return true;
  if (NOT_RENTAL.test(text)) return true;
  const t = topicsOf(text).filter(k => k !== 'pack' || !CAR.test(text) || /\bpacks?\b|appart|logement|villa|h[ôo]tel|jet ?ski/i.test(text));   // « une voiture pour mon séjour » n'est pas un pack
  return !t.includes('location') && t.some(k => ['import', 'ccr', 'vendre', 'proprio', 'pack', 'achat', 'mariage', 'entreprise'].includes(k) || (k === 'immo' && !/voiture|v[ée]hicule|tomobil|\bloto\b|سيارة|لوطو|\bcars?\b/i.test(text)));
};
/** 29/12 : de quoi parle-t-il MAINTENANT ? Un acheteur de 29 ans recevait le refus « 35 ans minimum », qui ne vaut que pour louer une voiture.
 * On suit ses messages dans l'ordre ; « j'ai 29 ans » ou « c'est combien ? » ne changent pas de sujet. null = pas clair (la règle d'âge s'applique, comme avant). */
export function talkTopic(messages: string[]): 'location' | 'service' | null {
  let now: 'location' | 'service' | null = null, home = false;
  for (const m of messages) {
    const t = topicsOf(m), car = CAR.test(m), other = t.some(k => k === 'import' || k === 'ccr' || k === 'achat' || k === 'vendre' || k === 'proprio' || (k === 'immo' && !car));
    if (t.some(k => k === 'pack' || k === 'mariage' || k === 'entreprise') || (t.includes('location') && other)) { now = null; home = false; }
    else if (other) { now = 'service'; home = t.includes('immo'); }
    else if (t.includes('location') && !(home && !car)) { now = 'location'; home = false; }   // « c'est pour louer 2 semaines » après un appartement = toujours l'appartement
  }
  return now;
}
const CAR = /voiture|v[ée]hicules?|\bvehicles?\b|veh[ií]culos?|\bt[ou]n?m?obil\w*|\bloto\b|\bs[ai]yara\b|سيارة|لوطو|طوموبيل|طونوبيل|\bcars?\b|\bcoches?\b/i;
/** 29/12 Kouider : « un nouveau client, il ne doit pas proposer directement la location ; si le client dit que c'est pour la location, là il en parle ».
 * Vrai seulement si la location est DITE (louer, réserver, dispo, caution, par jour…) ou évidente (des dates, l'âge du conducteur). « Je cherche une voiture » ou « combien ? » = on demande. */
const RENTAL = /r[ée]serv|\br[ée]sa\b|\bdispos?\b|disponib|availab|\bbook(?:ing)?\b|\bcaution\b|\bkilom[ée]trage|si[èe]ge b[ée]b[ée]|\brent(?:al|als|ing)?\b|alquil|\bmiet\w*|\bhuren\b|noleggi|\baffitt|\balug\w+|kirala|wynaj|аренд|\bn?[ae]?kri(?:w|t|na)?\b|\btekri|\bl?e?kra(?:ya)?\b|\bpar jour\b|\/\s?jour|\bdeposit\b|\bfianza\b|كفالة|tomb\w* en panne|cas de panne|break(?:s|ing)? ?down|\bla moins ch[eèé]re\b|jours? (?:au )?minimum|minimum de jours|dur[ée]e minim|كرا|نكر|تكر|حجز/i;
/** 31/12 Kouider : « il demande une voiture pour 18h, logiquement c'est une location, il ne doit pas poser la question ».
 * Une voiture + un usage de passage (une heure, l'aéroport, des vacances, un séjour, « à pied », un prix par jour…) = il loue. On n'achète pas une voiture pour 18h. */
const STAY = new RegExp(`(?:pour|vers|d[èe]s|[àa])\\s+(?:les\\s+)?(?:[01]?\\d|2[0-3])\\s*(?:h(?![a-zà-ÿ])|heures?\\b)|\\b(?:at|by|for)\\s+\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)\\b|maintenant|tout de suite|imm[ée]diatement|\\burgen|\\bnow\\b|\\basap\\b|\\bahora\\b|\\bdo?u?rk[ao]\\b|\\bdrou?k\\b|ضرك|درك|دروك|\\b${DAY}\\b|week-?end|semaine|next week|semana|vacances|cong[ée]s|holidays?|vacaciones|\\b[3l]?o?3?otla\\b|عطلة|s[ée]jour|\\bstay\\b|estancia|cet (?:[ée]t[ée]|hiver|automne)|ce (?:printemps|mois)|this (?:summer|month)|este (?:verano|mes)|ramadan|\\ba[ïi]d\\b|رمضان|العيد|a[ée]roport|airport|aeropuerto|\\bmatar\\b|مطار|atterri|\\bmon vol\\b|\\bmy flight|\\bmi vuelo|j['’ ]?arrive|on arrive|nous arrivons|(?:i|we)(?:['’]ll| will)? (?:arrive|land)|\\bllego\\b|\\bllegamos\\b|[àa] pied|me d[ée]placer|nous d[ée]placer|mes d[ée]placements|quelques jours|few days|unos d[ií]as|(?:la|par|une) journ[ée]e|(?:aller|rouler|voyager|circuler|sortir|panne)\\b[^.!?\\n]{0,40}\\b(?:avec )?(?:la|votre) voiture|\\b(?:en|in|f[i]?)\\s+${MON}\\b|jusqu['’ ]?(?:au|[àa])\\b|r[ée]cup[ée]rer (?:une|la|le)|\\bvisite\\w* (?:la |ma )?famille`, 'i');
const PER_DAY = /(?<![\d.,])(?:1\d|[2-9]\d|1\d\d)\s*(?:€|euros?|eur\b)(?!\s*\d)/i;
/** …sauf s'il parle d'en posséder une : budget, neuve, année du modèle, gros prix, livrée d'Europe. */
/** Années de modèle = jusqu'à l'an dernier (l'année en cours est une date de voyage). */
const MODEL_YEARS = Array.from({ length: new Date().getFullYear() - 2000 }, (_, i) => 2000 + i).join('|');
const OWN = new RegExp(`\\b(?:${MODEL_YEARS})\\b(?!\\s*$)|` + /\bneu(?:f|ve)s?\b|occasion|budget|\d[\d .]{3,}\s*(?:€|eur|da\b)|\d\s*(?:millions?|briques?|k€)|moins de \d+ ans|carte grise|[àa] mon nom|garantie constructeur|z[ée]ro km|0 ?km/.source, 'i');
const passing = (text: string): boolean => (CAR.test(text) || CAR_WORD.test(text)) && !OWN.test(text) && (STAY.test(text) || PER_DAY.test(text) || LENGTH.test(hoursToDays(text)));
/** « je vous rappelle ce soir » n'est pas une demande de location : sans voiture ni mot de location, il faut une vraie date. */
const realDates = (text: string): boolean => hasDates(text) && (CAR.test(text) || dateState(text) === 'full' || n0(dayFirst(digits(noPhone(text)))) > 0);
const wantsRent = (text: string): boolean => !notRental(text) && (RENTAL.test(text) || topicsOf(text).includes('location') || realDates(text) || clientAge(text) !== null || (LENGTH.test(hoursToDays(text)) && CAR.test(text)) || passing(text));
/** 29/12 Kouider : « c'est pour louer, mais ça peut être une voiture, un appartement ou autre » → on parle de dates et d'âge du conducteur seulement si c'est bien une voiture. */
const FOR_CAR = /voit\w*|\bvehicles?\b|veh[ií]culo|\bt[ou]n?m?obil\w*|\bs[ai]yara\b|\bjumpy\b|\bla moins ch[eèé]re\b|\bcaution\b|kilom|si[èe]ge|conduc|conduire|permis|v[ée]hicul|\bautos?\b|\b[2-4]\d ans\b|automatique|bo[iî]te|\bsuv\b|citadine|\bjvx\b|\bcoches?\b|\bcarros?\b|\bmacchina|\bwagen|\bautos?\b|tomob\w*|\blotos?\b|طوموبيل|لوطو|سيار|كروسة/i;
export const aboutCar = (t: string): boolean => CAR.test(t) || CAR_WORD.test(t) || FOR_CAR.test(t) || clientAge(t) !== null;
export const rentalAsked = (text: string): boolean => wantsRent(text) && aboutCar(text);
/** Ce qu'il faut lui demander : 'rent' (louer, mais quoi ?), 'car' (une voiture, mais pour quoi ?), 'price' (un prix, de quoi ?), 'hello'. null = c'est clair. */
/** 31/12 : « vous êtes disponible au téléphone ? », « appelez-moi » recevaient « voiture ou appartement ? ». */
const CALL_ME = /\b(?:r?appel(?:ez|le|er))[- ](?:moi|nous)\b|\b(?:me|m['’]|nous)\s?(?:r?appeler|contacter par t[ée]l\w*)\b|\b(?:vous|on peut) (?:r?appeler|joindre|avoir)\b[^.!?\n]{0,15}(?:t[ée]l|num[ée]ro|vive voix)|(?:disponibles?|dispos?|joignables?)\s+(?:au|par)\s+t[ée]l\w*|\bcall me\b|\bcan (?:i|we|you) call\b|\bll[aá]m[ea]me\b|\b3a?y+[eia]?t[ouy]*li\b|عيطلي|عيطولي|اتصلوا? بي/i;
export const wantsCall = (t: string): boolean => CALL_ME.test(t) && !/je vous (?:r?appelle|ai appel)/i.test(t);
/** 31/12 : « je veux annuler ma réservation » recevait « Avec plaisir, c'est pour louer ? ». Il a DÉJÀ une réservation : on s'occupe de son dossier. */
const BOOKED = /\b(?:j['’ ]?ai|on a|nous avons|i|we|i['’]ve|we['’]ve)\s+(?:d[ée]j[àa]\s+|already\s+|have\s+|bien\s+)*(?:r[ée]serv[ée]e?|booked|reserved|(?:fait|pris|pass[ée]|made)\s+(?:une?|ma|a)\s+(?:r[ée]servation|r[ée]sa|booking|reservation))|\b(?:he|hemos)\s+reservado|\b(?:ma|notre|mi|my|our)\s+(?:r[ée]servation|r[ée]sa|location|reserva|booking|reservation|rental)\b|\bmes dates de (?:r[ée]serv|loc)|(?:modifi|chang|d[ée]cal|report|prolong|annul|cancel)\w*\s+(?:(?:la|une|votre|the|a|les dates de|mes dates de)\s+)?(?:r[ée]servation|r[ée]sa\b|location|booking|reservation|reserva)|حجزي|(?:نلغي|نبدل)\s+(?:الحجز|لاريزيرفاسيون)|r[ée]servation ta3i/i;
const TO_BOOK = /(?:faire|finaliser|passer|lancer|make|hacer)\s+(?:ma|une|notre|my|a|mi)\s+(?:r[ée]s|location|book|res)|\b(?:si|if|en cas)\b[^.!?\n]{0,25}(?:annul|cancel)|(?:peut|possible|puis)[^.!?\n]{0,12}annuler/i;
/** 31/12 : « j'ai oublié mes lunettes dans la voiture » recevait « c'est pour louer ? ». */
const THING = '(?:voiture|v[ée]hicule|coffre|bo[iî]te [àa] gants|\\bcar\\b|trunk|\\bcoche\\b|maletero|\\bt[ou]n?m?obil\\w*|\\bloto\\b|سيارة|لوطو|طوموبيل)';
const FORGOT = new RegExp(`(?:\\b(?:ai|a|avons|avait)\\s+(?:bien |peut-[êe]tre |s[ûu]rement )?(?:oubli|laiss)(?:[ée]e?s?)?(?![\\wà-ÿ]|\\s+(?:de |d['’]))|\\b(?:forgot|left)\\b(?! to)|\\bolvid[ée]|\\bdej[ée](?![a-zà-ÿ])|\\bnsit\\b|نسيت)[^.!?\\n]{0,60}(?:\\s)(?:dans|in|inside|en|fi?|في|ف)[^.!?\\n]{0,12}${THING}|(?:retrouv|trouv)[ée]\\s+(?:mes?|mon|ma|un|une|des)\\b[^.!?\\n]{0,40}(?:dans|in)[^.!?\\n]{0,12}${THING}`, 'i');
export const isForgotten = (t: string): boolean => FORGOT.test(t);
/** Il a la voiture et veut la garder plus longtemps. « On peut prolonger sur place si besoin ? » d'un nouveau client = une question. */
const EXTEND = /(?:veu[xt]|voudrai[st]|aimerai[st]|souhait\w*|besoin de|peu[xt]|envie de|want to|would like to|can i|need to|quiero|puedo|nh?ab|n?bghi\w*)\b[^.!?\n]{0,25}(?:prolong|rallong|extend|alargar|nzid)\w*[^.!?\n]{0,30}(?:\d|\b(?:un|une|deux|trois|quelques|encore|jusqu|ma|my|mi|a|two|few|until)\b)|gard\w*\b[^.!?\n]{0,25}(?:\d+|un|une|deux|trois|quelques)\s*(?:jours?|semaines?)\s+(?:de|en) plus|(?:keep|have) (?:the car|it)\b[^.!?\n]{0,20}(?:more|longer|extra)/i;
export const wantsExtend = (t: string): boolean => EXTEND.test(t) && !/\bsi\b|\bif\b|possible de|en cas/i.test(t);
export const hasBooking = (t: string): boolean => isForgotten(t) || wantsExtend(t) || (BOOKED.test(t) && !TO_BOOK.test(t));
export const wantsCancel = (t: string): boolean => BOOKED.test(t) && !TO_BOOK.test(t) && /annul|cancel|نلغي/i.test(t);
export const unclearNeed = (raw: string): 'rent' | 'car' | 'price' | 'hello' | null => { const text = raw.replace(new RegExp(CALL_ME.source, 'gi'), ' '); return notRental(text) ? null : wantsRent(text) ? (aboutCar(text) ? null : 'rent') : aboutCar(text) ? 'car' : /combien|\bprix\b|tarif|\bprices?\b|how much|precio|cu[aá]nto|ch[7h]?al|شحال|سعر/i.test(text) ? 'price' : 'hello'; };
/** 29/12 : un client qui remercie APRÈS sa location (« merci pour la voiture, tout était parfait ») → jamais « c'est pour louer, acheter ou importer ? ». */
export const isPraise = (text: string): boolean => !/[?؟]/.test(text) && dateState(text) === 'none'
  && /merci|thank|gracias|chokran|shukran|sahi+t|saha\b|شكر|صحيت|bravo|recommand/i.test(text)
  && /(?:tout\s*(?:[ée]tait|a [ée]t[ée]|s['’]est|est)|c['’ ]?[ée]tait)\s*(?:pass[ée] )?(?:tr[èe]s |vraiment |bien )*(?:parfait|nickel|bien|super|top|impec|g[ée]nial|excellent)|(?:merci|thanks?(?: you)?|gracias)\s+(?:encore |beaucoup |bien |so much |a lot |much )*(?:pour|for|por) (?:tout|la voiture|le service|la location|votre (?:accueil|service|gentillesse|s[ée]rieux)|everything|the car|your|the service|todo|el coche|el servicio)|(?:everything|it) was (?:perfect|great)|todo (?:perfecto|muy bien)|كلش مليح|koulch(?:i)? mli7|kolch mlih/i.test(text);
/** Seulement un bonjour (ou le message tout prêt du site) : on ne sait pas encore ce qu'il veut. */
export const justHello = (text: string): boolean => /^(?:[\s,.!?👋🙏😊🙂]|bonjour|bonsoir|salut|slt|salam|salem|slm|selem|selam|es?salam\w*|(?:ou?|w)?a?l[aei]+[iy]?[kc](?:o|ou|u)?m|wa|cc|coucou|hello|hi|hey|good|morning|moring|evening|sir|hallo|guten|tag|ciao|salve|buongiorno|buonasera|goedendag|ol[áa]|bom|dia|merhaba|hola|buen[oa]s|d[ií]as|tardes|fik conciergerie|fik|je vous contacte depuis votre site|السلام|عليكم|و?رحمة الله|و?بركاته|سلام|مرحبا)+$/i.test(text.trim());

// ── Signaux d'arnaque (signalés à Kouider, jamais bloquants). `deposit` = FIK demande une caution ? (non → « sans caution » est notre offre)
export function redFlags(text: string, deposit = false): string[] {
  const second = /aussi|[ée]galement|deuxi[èe]me|second|2\s?[eè]me|ajouter/i.test(text);
  const L: Array<[RegExp, string]> = [
    ...(second ? [] : [[/(quelqu.un|mon (fr[èe]re|cousin|ami|chauffeur|p[èe]re)|ma (femme|s(œ|oe)ur)|une autre personne)\s.{0,30}(r[ée]cup[ée]r|prendre|chercher|conduir)/i, 'quelqu\'un d\'autre récupère / conduit la voiture'] as [RegExp, string]]),
    ...(deposit ? [[/sans\s+(caution|garantie)|pas\s+de\s+(caution|garantie)|caution\s+(plus\s+tard|apr[èe]s)/i, 'veut louer sans caution'] as [RegExp, string]] : []),
    [/sans\s+(passeport|papiers?|permis)/i, 'veut louer sans papiers'],
    [/(payer|paie|r[ée]gler|virement)\s.{0,20}(apr[èe]s|plus\s+tard|au\s+retour|[àa]\s+la\s+fin)|western|mandat\s*cash|crypto|bitcoin|cheque|chèque/i, 'paiement après / moyen de paiement douteux'],
    [/capture\s+(du|de)\s+virement|preuve\s+de\s+(virement|paiement)|j.ai\s+(d[ée]j[àa]\s+)?(fait|envoy[ée])\s+le\s+virement/i, 'preuve de virement (vérifie sur ton compte, une capture se truque)'],
    [/livr(er|aison)\s.{0,40}(autre\s+ville|loin|maroc|tunisie|fronti[èe]re)|sortir\s+(du\s+pays|d.alg[ée]rie)|passer\s+la\s+fronti[èe]re/i, 'livraison loin / sortie du territoire'],
    [/(un\s+mois|plusieurs\s+mois|longue\s+dur[ée]e|\b[2-9]\s*mois)/i, 'location très longue (vérifie bien le client)'],
    [/pas\s+(encore\s+)?(de|mon)\s+permis|permis\s+(suspendu|retir[ée]|en\s+cours|provisoire)|j.ai\s+(perdu|oubli[ée])\s+(mon\s+)?permis/i, 'problème de permis'],
  ];
  return L.filter(([re]) => re.test(text)).map(([, l]) => l);
}

// 31/12 : « Pas de problème merci bien à bientôt inchallah » était présenté comme « il attend ». On retire les mots de
// politesse : s'il ne reste rien, le client a fini de parler et n'attend aucune réponse.
const POLITE = /(?:(?:il n['’]?)?(?:y a )?(?:pas|aucun) (?:de |d['’])?(?:souci|soucis|probl[èe]mes?|mal)|(?:c'?est )?pas grave|t'?inqui[eè]te(?:z)?(?: pas)?|(?:ne )?vous inqui[ée]tez pas|tant pis|(?:une |la )?prochaine fois|(?:peut[- ][êe]tre )?une autre fois|no (?:problem|worries)|never ?mind|no pasa nada|sin problema|ma ?kay?n mochkil|makach mochkil|ماكاش مشكل|ما ?كاين مشكل|لا مشكلة|ماشي مشكل|(?:ok|okay|oki|d'?accord|dac+|merci|mercii+|mrc|beaucoup|bcp|bien|infiniment|parfait|super|top|nickel|entendu|not[ée]|[çc]a marche|c'?est (?:bon|not[ée])|tr[èe]s)|(?:[àa]|a) (?:demain|bient[ôo]t|plus(?: tard)?|tout [àa] l'?heure|vous|toi)|bonne (?:journ[ée]e|soir[ée]e|nuit|continuation)|in ?s?h?ch?all?ah?|inchallah|inshallah|nchallah|incha'?allah|saha|sahit|sa7it|(?:baraka?|barak) ?(?:allahou?|llahou?|allah)(?: ?(?:fik|fikoum|fikom))?|choukran|chokran|shukran|khoya|khouya|mon fr[èe]re|fr[èe]re|monsieur|madame|et|thanks?(?: you)?|thank you|see you|gracias|hasta ma[ñn]ana|vale|شكرا|صحيت|صحا|بارك الله فيك|ان شاء الله|إن شاء الله)(?![\p{L}\d])/giu;
export function isGoodbye(text: string): boolean {
  const t = (text.trim().split('\n').filter(x => x.trim()).at(-1) ?? '').replace(/[’`]/g, "'");
  if (!/\p{L}/u.test(t) || /[?؟\d]/.test(t)) return false;
  // « Ok » ou « d'accord » seul peut vouloir dire oui : il faut un vrai merci ou un vrai au revoir
  if (!/merci|mrc|bonne|demain|bient[ôo]t|plus tard|saha|sahit|bara?k|ch[ou]*kran|shukran|thank|see you|gracias|hasta|شكرا|صحيت|بارك|(?:pas|aucun) (?:de |d')?(?:souci|probl)|pas grave|inqui[eè]te|tant pis|(?:prochaine|autre) fois|no (?:problem|worries)|never ?mind|no pasa nada|sin problema|mochkil|مشكل/i.test(t)) return false;   // 31/12 : « Pas de soucis » seul termine la discussion
  return !/[\p{L}]/u.test(t.replace(POLITE, ' '));
}
