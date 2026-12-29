/**
 * 28/12 Kouider : « que tout marche parfaitement ». Quand les cerveaux gratuits sont à sec, le client n'avait AUCUNE réponse prête sur WhatsApp.
 * Ici, des réponses écrites par le code, dans la langue du client, pour chacun de nos services. Rien n'est inventé : ni prix, ni dispo, ni délai.
 * Elles servent aussi de modèle de darija au cerveau (`darijaModel`).
 */
import { askDatesAge, detectClientLang, type ClientLang } from './client-lang.js';
import { answerQuestions } from './client-answers.js';
import { aboutCar, asksPrivate, dateState, isComplaint, isDelicate, isGrief, isStranded, talkTopic } from './client-signals.js';
import { checkingText } from './no-dispo.js';
import { daysIn, namedRates, priceLine } from './rent-prices.js';
import { topicsOf, type Topic } from './fik-services.js';
import { matchHello } from './human-style.js';
import type { Brief } from './client-brief.js';

type L = 'fr' | 'en' | 'es' | 'darija_latin' | 'darija_ar' | 'arabe';
const key = (l: ClientLang): L => (['fr', 'en', 'es', 'darija_latin', 'darija_ar', 'arabe'].includes(l) ? l : 'en') as L;

/** [ce qu'on fait, la question pour avancer] */
const SAY: Record<Exclude<Topic, 'location'>, Record<L, [string, string]>> = {
  import: {
    fr: ['Oui, on s\'occupe de l\'importation d\'une voiture d\'Europe jusqu\'à Oran, avec les papiers et la douane.', 'Vous avez déjà un modèle en tête ?'],
    en: ['Yes, we handle importing a car from Europe to Oran, including the paperwork and customs steps.', 'Do you already have a model in mind?'],
    es: ['Sí, nos ocupamos de importar un coche de Europa a Orán, con los papeles y la aduana.', '¿Ya tiene un modelo en mente?'],
    darija_latin: ['Wah, nedjmou njiboulek loto men l\'Europe hatta l Wahran, b les papiers w la douane.', 'Chawala le modèle li rak baghih ?'],
    darija_ar: ['واه، نجمو نجيبولك لوطو من أوروبا حتى لوهران، بالكواغط والديوانة.', 'شوالا الموديل اللي راك باغيه؟'],
    arabe: ['نعم، نتكفل باستيراد سيارة من أوروبا إلى وهران، مع الوثائق والجمارك.', 'هل لديكم موديل معين؟'],
  },
  ccr: {
    fr: ['Oui, on accompagne les retours définitifs avec le CCR.', 'Vous avez déjà choisi la voiture ?'],
    en: ['Yes, we help people moving back to Algeria for good with the CCR scheme.', 'Have you already chosen the car?'],
    es: ['Sí, acompañamos los regresos definitivos a Argelia con el CCR.', '¿Ya ha elegido el coche?'],
    darija_latin: ['Wah, n3awnou li rah rajea l bled définitif b le CCR.', 'Khayart loto wella mazal ?'],
    darija_ar: ['واه، نعاونو اللي راجع نهائيا للبلاد بالـ CCR.', 'خيرت لوطو ولا مازال؟'],
    arabe: ['نعم، نرافق العائدين نهائيا إلى الجزائر بنظام CCR.', 'هل اخترتم السيارة؟'],
  },
  achat: {
    fr: ['Oui, on peut vous aider à trouver une voiture d\'occasion à Oran.', 'Quel modèle cherchez-vous, et avec quel budget ?'],
    en: ['Yes, we can help you find a used car in Oran.', 'Which model are you looking for, and what is your budget?'],
    es: ['Sí, podemos ayudarle a encontrar un coche de segunda mano en Orán.', '¿Qué modelo busca y con qué presupuesto?'],
    darija_latin: ['Wah, n3awnouk tsib loto d\'occasion f Wahran.', 'Chawala le modèle li rak t7awes 3lih, w ch7al le budget ?'],
    darija_ar: ['واه، نعاونوك تصيب لوطو أوكازيون في وهران.', 'شوالا الموديل اللي راك تحوس عليه، وشحال البيدجي؟'],
    arabe: ['نعم، يمكننا مساعدتكم في إيجاد سيارة مستعملة في وهران.', 'ما الموديل الذي تبحثون عنه وما ميزانيتكم؟'],
  },
  vendre: {
    fr: ['Oui, on peut s\'occuper de vendre votre voiture.', 'C\'est quel modèle, et de quelle année ?'],
    en: ['Yes, we can take care of selling your car.', 'Which model is it, and from what year?'],
    es: ['Sí, podemos encargarnos de vender su coche.', '¿Qué modelo es y de qué año?'],
    darija_latin: ['Wah, nedjmou nbi3oulek loto ta3ek.', 'Chawala le modèle, w ta3 ch7al l\'année ?'],
    darija_ar: ['واه، نجمو نبيعولك لوطو تاعك.', 'شوالا الموديل، وتاع شحال لاني؟'],
    arabe: ['نعم، يمكننا التكفل ببيع سيارتكم.', 'ما هو الموديل وسنة الصنع؟'],
  },
  immo: {
    fr: ['Oui, on peut chercher un logement pour vous à Oran.', 'Vous pensez à quel quartier, et à quel budget ?'],
    en: ['Yes, we can look for a place for you in Oran.', 'Which area do you have in mind, and what budget?'],
    es: ['Sí, podemos buscarle una vivienda en Orán.', '¿En qué barrio y con qué presupuesto?'],
    darija_latin: ['Wah, n7awsoulek 3la sekna f Wahran.', 'Win rak baghiha, chawala le quartier, w ch7al le budget ?'],
    darija_ar: ['واه، نحوسولك على سكنة في وهران.', 'وين راك باغيها، شوالا الكارتي، وشحال البيدجي؟'],
    arabe: ['نعم، يمكننا البحث لكم عن سكن في وهران.', 'في أي حي وبأي ميزانية؟'],
  },
  proprio: {
    fr: ['Oui, on gère les biens des propriétaires à Oran : annonce, voyageurs, ménage et clés.', 'C\'est quel type de bien, et dans quel quartier ?'],
    en: ['Yes, we manage properties for owners in Oran: listing, guests, cleaning and keys.', 'What kind of property is it, and in which area?'],
    es: ['Sí, gestionamos viviendas de propietarios en Orán: anuncio, huéspedes, limpieza y llaves.', '¿Qué tipo de vivienda es y en qué barrio?'],
    darija_latin: ['Wah, n9ablou les logements ta3 les propriétaires f Wahran : l\'annonce, les clients, le ménage w les clés.', 'Chawala 3andek, appartement wella villa, w win jaya ?'],
    darija_ar: ['واه، نقابلو السكنات تاع الملاك في وهران: لانونص، الكليان، الميناج والمفاتيح.', 'شوالا عندك، أبارتومون ولا فيلا، ووين جاية؟'],
    arabe: ['نعم، ندير عقارات الملاك في وهران: الإعلان والضيوف والتنظيف والمفاتيح.', 'ما نوع العقار وفي أي حي؟'],
  },
  pack: {
    fr: ['Oui, on prépare des packs voiture et logement, sur devis.', 'Vous venez à quelles dates, et à combien ?'],
    en: ['Yes, we put together car and accommodation packages, on quote.', 'What are your dates, and how many of you are coming?'],
    es: ['Sí, preparamos packs de coche y alojamiento, con presupuesto a medida.', '¿Qué fechas y cuántas personas?'],
    darija_latin: ['Wah, nwajdou des packs loto w sekna, 3la devis.', 'Chawala les dates, w ch7al rakom ?'],
    darija_ar: ['واه، نوجدو باك لوطو وسكنة، على حساب الدوفي.', 'شوالا لي دات، وشحال راكم؟'],
    arabe: ['نعم، نحضر عروضا تجمع السيارة والسكن حسب الطلب.', 'ما هي التواريخ وكم عددكم؟'],
  },
  entreprise: {
    fr: ['Oui, on travaille avec les entreprises : voiture avec ou sans chauffeur, logement, facture au nom de la société.', 'De quoi avez-vous besoin, et à quelles dates ?'],
    en: ['Yes, we work with companies: car with or without a driver, accommodation, company invoice.', 'What do you need, and on which dates?'],
    es: ['Sí, trabajamos con empresas: coche con o sin conductor, alojamiento y factura a nombre de la empresa.', '¿Qué necesita y en qué fechas?'],
    darija_latin: ['Wah, nkhedmou m3a les entreprises : loto b chauffeur wella bla chauffeur, sekna, w la facture b esm la société.', 'Cha lazemkom, w chawala les dates ?'],
    darija_ar: ['واه، نخدمو مع الشركات: لوطو بالشيفور ولا بلا شيفور، سكنة، وفاكتورة باسم الشركة.', 'شا لازمكم، وشوالا لي دات؟'],
    arabe: ['نعم، نعمل مع الشركات: سيارة بسائق أو بدونه، سكن، وفاتورة باسم الشركة.', 'ما الذي تحتاجونه وفي أي تواريخ؟'],
  },
  mariage: {
    fr: ['Oui, on fait aussi les voitures de mariage, sur devis.', 'C\'est pour quelle date ?'],
    en: ['Yes, we also provide wedding cars, on quote.', 'What is the date?'],
    es: ['Sí, también tenemos servicio de coches de boda, con presupuesto a medida.', '¿Para qué fecha es?'],
    darija_latin: ['Wah, 3andna tani les voitures ta3 l3ers, 3la devis.', 'Winta l3ers nchallah ?'],
    darija_ar: ['واه، عندنا تاني لي فواتير تاع العرس، على حساب الدوفي.', 'وينتا العرس إن شاء الله؟'],
    arabe: ['نعم، نوفر أيضا سيارات الأعراس حسب الطلب.', 'ما هو تاريخ العرس؟'],
  },
};
const T: Record<'hello' | 'look' | 'next' | 'urgent' | 'sorry', Record<L, string>> = {
  hello: { fr: 'Bonjour, ici FIK Conciergerie 👋', en: 'Hello, this is FIK Conciergerie 👋', es: 'Hola, somos FIK Conciergerie 👋', darija_latin: 'Salam, hna FIK Conciergerie 👋', darija_ar: 'السلام عليكم، معاكم FIK Conciergerie 👋', arabe: 'السلام عليكم، معكم FIK Conciergerie 👋' },
  look: { fr: 'Bien reçu, on regarde ça et on revient vers vous.', en: 'Got it, we will look into it and get back to you.', es: 'Recibido, lo miramos y le respondemos.', darija_latin: 'Saha, wsolna le message ta3ek. Nchoufou w nroddoulek khbar.', darija_ar: 'صحا، وصلنا الميساج تاعك. نشوفو ونردولك خبر.', arabe: 'وصلت رسالتكم، سننظر في الأمر ونعود إليكم.' },
  next: { fr: 'On regarde votre demande et on revient vers vous.', en: 'We will look at your request and get back to you.', es: 'Miramos su solicitud y le respondemos.', darija_latin: 'Nchoufou la demande ta3ek w nroddoulek khbar.', darija_ar: 'نشوفو لادوموند تاعك ونردولك خبر.', arabe: 'سننظر في طلبكم ونعود إليكم.' },
  urgent: { fr: 'On a bien votre message et on s\'en occupe. Vous êtes en sécurité ? Dites-nous où vous êtes, et envoyez une photo si vous pouvez.', en: 'We have your message and we are on it. Are you safe? Tell us where you are, and send a photo if you can.', es: 'Hemos recibido su mensaje y nos ocupamos. ¿Está a salvo? Díganos dónde está y envíe una foto si puede.', darija_latin: 'Wsolna le message ta3ek, rana m3ak. Rak labas ? Goulna win rak, w ila tnedjem ab3atelna photo.', darija_ar: 'وصلت الرسالة تاعك ورانا معاك. راك لاباس؟ قولنا وين راك، وإلا تنجم ابعتلنا فوطو.', arabe: 'وصلتنا رسالتكم ونحن نهتم بالأمر. هل أنتم بخير؟ أخبرونا بمكانكم وأرسلوا صورة إن أمكن.' },
  sorry: { fr: 'Merci de nous le dire, et désolé pour ça. On regarde ce qui s\'est passé et on revient vers vous.', en: 'Thank you for telling us, and sorry about that. We will look into what happened and get back to you.', es: 'Gracias por decírnoslo, y disculpe. Miramos qué ha pasado y le respondemos.', darija_latin: 'Sahit ki goultelna, w smahlna. Nchoufou cha sra w nroddoulek khbar.', darija_ar: 'صحيت كي قلتلنا، وسمحلنا. نشوفو شا صرا ونردولك خبر.', arabe: 'شكرا لإخبارنا، ونعتذر عن ذلك. سننظر فيما حدث ونعود إليكم.' },
};

/** 29/12 : situations où la phrase habituelle tombait à côté (essai des 100 situations). */
const SPECIAL: Array<[(t: string, rental: boolean) => boolean, Record<L, string>]> = [
  [asksPrivate, { fr: 'Ça, on le garde pour nous, comme on ne parlera jamais de vous à un autre client 🙂 Dites-moi plutôt ce qu\'il vous faut.', en: 'We keep that to ourselves, just as we would never talk about you to another client 🙂 Tell me what you need.', es: 'Eso no lo compartimos, igual que nunca hablaremos de usted a otro cliente 🙂 Dígame qué necesita.', darija_latin: 'Hadi nkhalouha 3andna, kima ma nahadrouch 3lik m3a client wahdakhor 🙂 Goulna cha rak baghi.', darija_ar: 'هادي نخلوها عندنا، كيما ما نهدروش عليك مع كليان واحداخر 🙂 قولنا شا راك باغي.', arabe: 'هذه معلومات خاصة، كما لن نتحدث عنكم مع زبون آخر 🙂 أخبرونا بما تحتاجونه.' }],
  [isGrief, { fr: 'Toutes nos condoléances 🙏 On fait au plus vite pour vous. Vous arrivez quand, et quel est l\'âge du conducteur ?', en: 'Our sincere condolences 🙏 We will do our best to be quick. When do you arrive, and how old is the driver?', es: 'Nuestro más sentido pésame 🙏 Haremos todo lo posible por ir rápido. ¿Cuándo llega y qué edad tiene el conductor?', darija_latin: '3adama Allah ajrakoum 🙏 Rana m3akoum. Winta rakom jayin, w ch7al l\'âge ta3 le conducteur ?', darija_ar: 'عظم الله أجركم 🙏 رانا معاكم. وينتا راكم جايين، وشحال عمر الشيفور؟', arabe: 'عظم الله أجركم 🙏 سنكون سريعين قدر الإمكان. متى تصلون وكم عمر السائق؟' }],
  [isStranded, { fr: 'On s\'en occupe tout de suite. Dites-nous où vous êtes exactement (porte, parking) et gardez votre téléphone allumé.', en: 'We are on it right now. Tell us exactly where you are (gate, car park) and keep your phone on.', es: 'Nos ocupamos ahora mismo. Díganos dónde está exactamente (puerta, aparcamiento) y mantenga el teléfono encendido.', darija_latin: 'Rana nchoufou drouk. Goulna win rak exactement (la porte, le parking) w khalli téléphone ta3ek ouvert.', darija_ar: 'رانا نشوفو دروك. قولنا وين راك بالضبط (الباب، الباركينغ) وخلي التيليفون تاعك مفتوح.', arabe: 'نهتم بالأمر الآن. أخبرونا بمكانكم بالضبط (الباب، موقف السيارات) وأبقوا هاتفكم مفتوحا.' }],
  [t => /amende|\bfine\b|\bmulta\b/i.test(t) && !/accident|accroch/i.test(t), { fr: 'Merci de nous prévenir. Envoyez-nous une photo de l\'amende, on regarde et on revient vers vous.', en: 'Thank you for telling us. Send us a photo of the fine, we will look into it and get back to you.', es: 'Gracias por avisarnos. Envíenos una foto de la multa, lo miramos y le respondemos.', darija_latin: 'Sahit ki goultelna. Ab3atelna photo ta3 l\'amende, nchoufou w nroddoulek khbar.', darija_ar: 'صحيت كي قلتلنا. ابعتلنا فوطو تاع لاموند، نشوفو ونردولك خبر.', arabe: 'شكرا لإخبارنا. أرسلوا لنا صورة المخالفة، سننظر فيها ونعود إليكم.' }],
  [(t, r) => r && /\bannul|cancel|anul/i.test(t), { fr: 'C\'est noté. On regarde votre annulation et on revient vers vous. Bon courage à vous.', en: 'Noted. We will look into your cancellation and get back to you. Take care.', es: 'Anotado. Miramos su cancelación y le respondemos. Mucho ánimo.', darija_latin: 'Saha, c\'est noté. Nchoufou l\'annulation ta3ek w nroddoulek khbar.', darija_ar: 'صحا، سجلنا. نشوفو لانولاسيون تاعك ونردولك خبر.', arabe: 'تم التسجيل. سننظر في الإلغاء ونعود إليكم.' }],
  [(t, r) => r && /^\W*(?:un (?:grand|immense) )?(?:merci|thank|gracias|sahit|شكرا|صحيت)/i.test(t) && !/[?؟]|\bmais\b|\bbut\b/.test(t), { fr: 'Merci à vous, ça fait plaisir. À bientôt à Oran 🙏', en: 'Thank you, that is kind. See you soon in Oran 🙏', es: 'Gracias a usted. ¡Hasta pronto en Orán! 🙏', darija_latin: 'Sahit nta, bla jmil. Nchallah nchoufouk f Wahran 🙏', darija_ar: 'صحيت نتا، بلا جميل. إن شاء الله نشوفوك في وهران 🙏', arabe: 'شكرا لكم، إلى اللقاء في وهران 🙏' }],
];
const ASK_AGE: Record<L, string> = { fr: 'C\'est noté pour vos dates. Quel est l\'âge du conducteur ?', en: 'Your dates are noted. How old is the driver?', es: 'Fechas anotadas. ¿Qué edad tiene el conductor?', darija_latin: 'Saha, les dates rahom notées. Ch7al l\'âge ta3 le conducteur ?', darija_ar: 'صحا، سجلنا لي دات. شحال عمر الشيفور؟', arabe: 'سجلنا التواريخ. كم عمر السائق؟' };
const ASK_DATES: Record<L, string> = { fr: 'Quelles sont vos dates, début et fin ?', en: 'What are your dates, start and end?', es: '¿Cuáles son sus fechas, inicio y fin?', darija_latin: 'A3tina les dates, men winta l winta ?', darija_ar: 'عطينا لي دات، من وينتا لوينتا؟', arabe: 'ما هي التواريخ، من البداية إلى النهاية؟' };

/** 29/12 : « vendre ma maison » recevait « on peut vendre votre voiture ». */
const SELLS = /\bvendre\b|\bje vends\b|\bnbi3|\bsell\b|\bvender\b|نبيع|بيع/i;
const SELL_HOME: Record<L, string> = { fr: 'Oui, on peut s\'occuper de vendre votre bien à Oran.', en: 'Yes, we can take care of selling your property in Oran.', es: 'Sí, podemos encargarnos de vender su vivienda en Orán.', darija_latin: 'Wah, nedjmou nbi3oulek la propriété ta3ek f Wahran.', darija_ar: 'واه، نجمو نبيعولك السكنة تاعك في وهران.', arabe: 'نعم، يمكننا التكفل ببيع عقاركم في وهران.' };
export interface SafeInput { price?: boolean; message: string; all?: string; brief?: Pick<Brief, 'phase' | 'age'> | null; age?: number | null; already?: boolean }
/** Réponse sûre et complète, sans IA. `message` = ce qu'il vient d'écrire, `all` = tout ce qu'il a écrit. */
export function safeReply(i: SafeInput): string {
  const said = i.all || i.message, lang = detectClientLang(i.message.length > 12 ? i.message : said), l = key(lang);
  const out: string[] = i.already ? [] : [matchHello(T.hello[l], i.message)];
  const sp = SPECIAL.find(([is]) => is(i.message, !!i.brief && ['avant', 'pendant', 'apres'].includes(i.brief.phase))); if (sp) return [...out, sp[1][l]].join('\n');
  if (isDelicate(i.message) || (i.brief?.phase === 'pendant' && /voyant|\bpanne|batterie|pneu|crev|d[ée]marre|fum[ée]e|frein|remorqu|breakdown|flat tyre|warning light|ضو|خسرت/i.test(i.message))) return [...out, T.urgent[l]].join('\n');
  if (isComplaint(i.message)) return [...out, T.sorry[l]].join('\n');
  const service = talkTopic(said.split('\n')) === 'service';   // 29/12 : les réponses de location ne vont pas à un acheteur ou un retour CCR
  const qa = answerQuestions(i.message, lang, 2), facts = service ? qa.lines.filter((_, n) => qa.topics[n] === 'commission') : qa.lines; out.push(...facts);
  const topics = topicsOf(i.message), svc = topics.filter((t): t is Exclude<Topic, 'location'> => t !== 'location').slice(0, 2);
  const inRental = i.brief && ['avant', 'pendant', 'apres'].includes(i.brief.phase);
  if (svc.length) {
    out.push(...svc.map(t => t === 'proprio' && SELLS.test(i.message) ? SELL_HOME[l] : SAY[t][l][0]));
    // il a déjà donné des précisions (budget, année, dates) → on ne les lui redemande pas
    out.push(/(?<![\p{L}\d])\d{2,}(?!\p{L})/u.test(i.message) || svc.length > 1 ? T.next[l] : SAY[svc[0]!][l][1]);
  } else if (inRental) { if (!facts.length) out.push(T.look[l]); }
  else if (!service && (topics.includes('location') || dateState(said) !== 'none')) {
    const age = i.age ?? i.brief?.age ?? null, full = dateState(said) === 'full';
    out.push(full && age !== null ? checkingText(lang, said) : full ? ASK_AGE[l] : age !== null ? ASK_DATES[l] : askDatesAge(lang));
  } else if (!facts.length) out.push(T.look[l]);
  // 29/12 : « c'est combien la Clio ? » recevait « on regarde » sans aucun prix. WhatsApp seulement (jamais de prix par voiture sur TikTok), location seulement.
  if (i.price && qa.price && !service && !svc.length && !inRental && (aboutCar(said) || namedRates(said).length)) out.push(priceLine(lang, namedRates(i.message).length ? i.message : said, daysIn(i.message)));
  return out.filter(Boolean).join('\n');
}
/** Une phrase juste en darija d'Oran sur le sujet du client : le cerveau s'en inspire au lieu d'inventer des mots. */
export function darijaModel(text: string): string {
  const l = detectClientLang(text); if (!l.startsWith('darija')) return '';
  const t = topicsOf(text).find((x): x is Exclude<Topic, 'location'> => x !== 'location');
  return t ? `\nMODÈLE DE BONNE DARIJA SUR CE SUJET (inspire-t'en, garde ces mots simples, n'invente pas de mot) : « ${SAY[t][l as L].join(' ')} »` : '';
}
