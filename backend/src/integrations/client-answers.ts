// 27/12/2026 — RÉPONDRE À SES QUESTIONS (Kouider : « que Dzaryx lise bien le message et réponde à tout comme un humain »).
// Avant : le premier message demandait dates + âge sans répondre à « il y a une caution ? ». Ici chaque question courante a sa
// réponse exacte, tirée des conditions EN VIGUEUR (celles de la voiture nommée si elle a les siennes). Aucun modèle : rien d'inventé.
import { condFor, homeText, ownCondCars, passportFor, rules } from './rental-rules.js';
import { agencyIn, daysTxt, money, type Cond } from './agencies-core.js';
import { dateState, isWorried } from './client-signals.js';
import type { ClientLang } from './client-lang.js';

type K = 'fr' | 'en' | 'es' | 'ar' | 'dz';
const keyOf = (l: ClientLang): K => l === 'darija_latin' ? 'dz' : l === 'darija_ar' || l === 'arabe' ? 'ar' : l === 'en' || l === 'es' || l === 'fr' ? l : 'en';
type T = Record<K, string>;
const day = (n: number): T => ({ fr: daysTxt(n), en: daysTxt(n, 'en'), es: daysTxt(n, 'es'), ar: daysTxt(n, 'ar'), dz: `${n} jours` });
const eur = (n: number, c: Cond): T => ({ fr: money(n, c.cur), en: money(n, c.cur, 'en'), es: money(n, c.cur, 'es'), ar: money(n, c.cur, 'ar'), dz: money(n, c.cur) });

/** 27/12 Kouider : « non, pas de deuxième chauffeur » → un seul conducteur par location, sur tous les canaux. */
const DRIVER2 = /(?:deuxi[èe]me|second|2\s?(?:e|[èe]me|nd|nde)|autre|plusieurs|deux|2) (?:conducteur|chauffeur)s?|conducteurs? (?:suppl|addition|en plus)|(?:second|2nd|another|additional|extra|two|2) drivers?|(?:segundo|otro|dos|2) conductor(?:es)?|conductor adicional|zweiter? fahrer|zusatzfahrer|tweede bestuurder|secondo (?:conducente|guidatore)|segundo condutor|سائق (?:ثان|آخر|اخر|إضافي|اضافي)|(?:femme|mari|fr[èe]re|s[œo]e?ur|p[èe]re|m[èe]re|fils|fille|ami|amie|cousin|cousine|quelqu'un(?: d'autre)?|autre personne)\b[^?.!]{0,25}\b(?:conduire|conduise|prendre le volant)\b|conduire (?:aussi|tous les deux|[àa] deux)|(?:wife|husband|brother|sister|father|friend|someone else)\b[^?.!]{0,20}\bdrive\b|(?:mujer|esposa|marido|hermano|amigo|padre)\b[^?.!]{0,20}\bconducir\b/i;
interface Topic { id: string; re: RegExp; say: (c: Cond, keep: boolean) => T }
const TOPICS: Topic[] = [
  { id: 'conducteur2', re: DRIVER2, say: () => ({ fr: 'Il y a un seul conducteur par location, celui du contrat : on ne propose pas de deuxième conducteur.', en: 'There is only one driver per rental, the person on the contract: we do not offer a second driver.', es: 'Solo hay un conductor por alquiler, el que figura en el contrato: no ofrecemos segundo conductor.', ar: 'سائق واحد فقط لكل كراء، وهو صاحب العقد: ماكانش سائق ثاني.', dz: 'Kayen ghir conducteur wa7ed f la location, li f le contrat : makach deuxième conducteur.' }) },
  { id: 'caution', re: /caution|d[ée]p[ôo]t de garantie|garantie|fianza|\bdeposit|kaution|cauzione|\bborg\b|cau[çc][ãa]o|depozito|كفالة|ضمان|الضمانة|كوسيون/i, say: c => { const m = eur(c.deposit, c); return c.deposit
    ? { fr: `Pour la caution : ${m.fr}, rendue au retour de la voiture.`, en: `The security deposit is ${m.en}, refunded when you return the car.`, es: `La fianza es de ${m.es} y se devuelve al entregar el coche.`, ar: `الكفالة ${m.ar} وترجع عند إعادة السيارة.`, dz: `La caution ${m.dz}, trja3lek ki traja3 loto.` }
    : { fr: 'Pour la caution : il n\'y en a pas, rien n\'est bloqué.', en: 'There is no security deposit, nothing is blocked.', es: 'No pedimos fianza, no se bloquea nada.', ar: 'ماكانش كفالة، ما نحبسو والو.', dz: 'Makach caution, ma nblokiw walou.' }; } },
  { id: 'passeport', re: /passeport|pasaporte|passport|reisepass|passaporto|paspoort|passaporte|pasaport|باسبور|پاسبور|جواز/i, say: (_c, keep) => keep
    ? { fr: 'Le passeport est gardé pendant la location et rendu dès que vous ramenez la voiture.', en: 'The passport is kept during the rental and given back as soon as you return the car.', es: 'El pasaporte se guarda durante el alquiler y se lo devolvemos en cuanto entrega el coche.', ar: 'الباسبور يبقى عندنا مدة الكراء ويرجعلك كي ترجع لوطو.', dz: 'Le passeport yab9a 3andna pendant la location w yarja3lek ki traja3 loto.' }
    : { fr: 'Le passeport est seulement vérifié, puis rendu tout de suite.', en: 'We only check the passport and give it back right away.', es: 'El pasaporte solo se comprueba y se devuelve enseguida.', ar: 'الباسبور نشوفوه غير ونرجعوهلك ديراكت.', dz: 'Le passeport nchoufouh ghir w nrej3ouhlek direct.' } },
  { id: 'papiers', re: /papiers?\b|documents?\b|pi[èe]ces? (?:d'identit|à fournir|demand)|dossier|papeles|documentos|documentaci|dokument|papieren|documenti|وثائق|الأوراق|كواغط|lawra9|l?ewra9/i, say: c => { const y = c.licence_years; return {
    fr: `Côté papiers : passeport et permis de conduire valides${y ? `, avec ${y} an${y > 1 ? 's' : ''} de permis minimum` : ''}.`, en: `For the paperwork: a valid passport and driving licence${y ? `, held for at least ${y} year${y > 1 ? 's' : ''}` : ''}.`, es: `Documentos: pasaporte y carné de conducir en vigor${y ? `, con al menos ${y} año${y > 1 ? 's' : ''} de antigüedad` : ''}.`, ar: `الوثائق: الباسبور ورخصة السياقة صالحين${y ? ` (${y} سنوات رخصة على الأقل)` : ''}.`, dz: `Les papiers : passeport w permis valides${y ? `, ${y} ans ta3 permis au minimum` : ''}.` }; } },
  { id: 'kilometres', re: /kilom[èeé]tr|kilometr|\bkm\b|mileage|chilometr|quil[oó]metr|كيلوم/i, say: c => { const x = eur(c.km_extra, c), k = c.km_day; return k
    ? { fr: `Kilomètres : ${k} km par jour compris${c.km_extra ? `, puis ${x.fr} le kilomètre en plus` : ''}.`, en: `Mileage: ${k} km per day included${c.km_extra ? `, then ${x.en} per extra km` : ''}.`, es: `Kilometraje: ${k} km al día incluidos${c.km_extra ? `, después ${x.es} por km adicional` : ''}.`, ar: `${k} كم في اليوم مشمولة${c.km_extra ? `، وبعدها ${x.ar} لكل كيلومتر` : ''}.`, dz: `${k} km f nhar inclus${c.km_extra ? `, w men b3d ${x.dz} l km` : ''}.` }
    : { fr: 'Le kilométrage est illimité.', en: 'Mileage is unlimited.', es: 'El kilometraje es ilimitado.', ar: 'الكيلومتراج غير محدود.', dz: 'Le kilométrage illimité.' }; } },
  { id: 'assurance', re: /assur|seguro|insur|versicher|assicur|verzeker|تأمين|لاصيرونس|sigorta/i, say: c => ({
    full: { fr: 'L\'assurance est comprise dans le prix.', en: 'Insurance is included in the price.', es: 'El seguro está incluido en el precio.', ar: 'التأمين داخل في السعر.', dz: 'L\'assurance incluse f le prix.' },
    basic: { fr: 'L\'assurance au tiers est comprise dans le prix.', en: 'Third-party insurance is included in the price.', es: 'El seguro a terceros está incluido en el precio.', ar: 'التأمين ضد الغير داخل في السعر.', dz: 'L\'assurance au tiers incluse f le prix.' },
    none: { fr: 'L\'assurance est en supplément.', en: 'Insurance is at extra cost.', es: 'El seguro tiene un suplemento.', ar: 'التأمين بمبلغ إضافي.', dz: 'L\'assurance en supplément.' } }[c.insurance]) },
  { id: 'retard', re: /retard|decal[ée]|d[ée]lai? de vol|\bdelay|retras|versp[äa]t|vertrag|ritardo|atras|تأخر|تتأخر|يتأخر|rotar/i, say: () => ({ fr: 'Si votre vol a du retard, pas de souci : donnez-nous le numéro de vol, on le suit et on vous attend.', en: 'If your flight is delayed, no problem: send us your flight number, we follow it and wait for you.', es: 'Si su vuelo se retrasa, no pasa nada: denos el número de vuelo, lo seguimos y le esperamos.', ar: 'إذا تأخرت الطيارة ماشي مشكل: عطينا رقم الرحلة، نتبعوها ونقارعوك.', dz: 'Ida le vol fih retard, makach mochkil : a3tina le numéro ta3 le vol, ntab3ouh w nqar3ouk.' }) },
  { id: 'nuit', re: /la nuit|de nuit|\d\s*h?\s*du matin|24\s*h?\s*\/\s*24|minuit|tard le soir|\bat night|midnight|de noche|madrugada|nachts|di notte|s nachts|في الليل|بالليل|f l?lil/i, say: () => ({ fr: 'On travaille 7j/7 et 24h/24, donc une arrivée de nuit est possible.', en: 'We work 24/7, so a night arrival is possible.', es: 'Trabajamos los 7 días, 24 horas, así que puede llegar de noche.', ar: 'نخدمو 24/24 و7/7، تنجم توصل في الليل.', dz: 'Nkhedmou 7j/7 w 24h/24, tnedjem tousel f lil.' }) },
  { id: 'aeroport', re: /a[ée]roport|aeropuerto|airport|flughafen|aeroporto|luchthaven|havaliman|المطار|مطار|livr(?:er|ez|aison)|h[ôo]tel|domicile|entrega|deliver|توصيل/i, say: c => { const f = eur(c.airport_fee, c); return {
    fr: `On vous remet la voiture à l'aéroport d'Oran (${c.airport_fee ? `${f.fr} par trajet` : 'c\'est offert'}) ou à notre agence, pas à une autre adresse.`, en: `We hand over the car at Oran airport (${c.airport_fee ? `${f.en} per trip` : 'free of charge'}) or at our agency, not at another address.`, es: `Le entregamos el coche en el aeropuerto de Orán (${c.airport_fee ? `${f.es} por trayecto` : 'gratis'}) o en nuestra agencia, no en otra dirección.`,
    ar: `نسلمو السيارة في مطار وهران (${c.airport_fee ? `${f.ar} لكل مرة` : 'مجاناً'}) أو في الوكالة، ماشي في عنوان آخر.`, dz: `N3touk la voiture f l'aéroport ta3 Oran (${c.airport_fee ? `${f.dz} par trajet` : 'gratuit'}) wela f l'agence, machi f adresse okhra.` }; } },
  { id: 'siege', re: /si[èe]ges?\b.{0,20}(?:b[ée]b|enfant|auto)|b[ée]b[ée]|rehausseur|sill(?:a|as|ita|itas)\b|child ?seat|baby ?seat|car ?seat|kindersitz|seggiolin|kinderzitje|كرسي/i, say: () => ({ fr: 'Le siège bébé ou enfant est gratuit : dites-nous juste l\'âge des enfants.', en: 'Baby and child seats are free: just tell us the children\'s ages.', es: 'Las sillas para niños son gratis: díganos solo la edad de los niños.', ar: 'كرسي الأطفال مجاني: قولنا غير عمر الدراري.', dz: 'Le siège bébé gratuit : goulna ghir l\'âge ta3 les enfants.' }) },
  { id: 'paiement', re: /\bpaie|\bpay(?:er|e|ment|é)\b|paiement|r[ée]gl(?:er|ement)|esp[èe]ces|carte bancaire|virement|acompte|avance\b|pago|pagar|anticipo|\bpay\b|payment|advance|zahl|pagare|betal|تسبيق|الدفع|نخلص|nkhal+as/i, say: c => { const d = day(c.advance); return c.advance
    ? { fr: `Pour payer : un acompte de ${d.fr} de location pour réserver, déduit du total, et le reste à la remise des clés.`, en: `Payment: an advance of ${d.en} of rental to book, deducted from the total, and the rest when you get the keys.`, es: `Pago: un anticipo de ${d.es} de alquiler para reservar, descontado del total, y el resto al recoger las llaves.`, ar: `الدفع: تسبيق ${d.ar} كراء للحجز يتنقص من المجموع، والباقي كي تاخذ المفاتيح.`, dz: `Le paiement : acompte ta3 ${d.dz} bach treservi, ytna7a men le total, w le reste ki takhod les clés.` }
    : { fr: 'Pas d\'acompte : vous payez à la remise des clés.', en: 'No advance: you pay when you get the keys.', es: 'Sin anticipo: paga al recoger las llaves.', ar: 'بدون تسبيق: تخلص كي تاخذ المفاتيح.', dz: 'Makach acompte : tkhallas ki takhod les clés.' }; } },
  { id: 'permis_etranger', re: /permis\s+(?:de conduire\s+)?(?:international|[ée]tranger|canadien|belge|fran[çc]ais|europ[ée]en|anglais|suisse|allemand|italien|espagnol|am[ée]ricain|britannique|marocain|tunisien)|internation\w* (?:driv\w+ )?licen|licen[cs]e? internation|carn[ée]\w* (?:de conducir )?(?:internacional|espa[ñn]ol|extranjero)|internationale\w* (?:f[üu]hrerschein|rijbewijs)|patente internazionale|رخصة دولية/i, say: () => ({ fr: 'Il faut un permis de conduire en cours de validité ; pour un permis étranger ou international, on vérifie et on vous confirme ce point très vite.', en: 'You need a valid driving licence; for a foreign or international licence, we check and will confirm this very soon.', es: 'Hace falta un carné de conducir en vigor; para un carné extranjero o internacional, lo comprobamos y se lo confirmamos muy pronto.', ar: 'لازم رخصة سياقة صالحة، وعلى الرخصة الأجنبية أو الدولية نتأكدو ونردو عليك في أقرب وقت.', dz: 'Lazem permis valide ; 3la le permis étranger wela international, nverifyiw w nconfirmoulek très vite.' }) },
  { id: 'duree', re: /dur[ée]e min|minimum de (?:jours|location)|(?:un|1|2|deux|3|trois) (?:seul )?jours? (?:seulement|c'est possible|possible)|minimum rental|minimum (?:of )?days|m[ií]nimo de d[ií]as|أقل مدة/i, say: c => { const d = day(c.min_days); return { fr: `La location est de ${d.fr} minimum.`, en: `The minimum rental is ${d.en}.`, es: `El alquiler mínimo es de ${d.es}.`, ar: `أقل مدة للكراء ${d.ar}.`, dz: `Le minimum ${d.dz}.` }; } },
  // 29/12 : trois questions qui n'avaient pas de réponse toute prête
  { id: 'autrui', re: /(?:passeport|permis|papiers|nom) de (?:mon|ma|mes) \w+|(?:à|a) ma place|(?:my|a) (?:cousin|friend|brother|father)'?s? (?:passport|licen)|باسبور تاع/i, say: () => ({ fr: 'Non, la personne qui loue est celle qui conduit, avec son propre passeport et son propre permis.', en: 'No, the person renting is the one driving, with their own passport and licence.', es: 'No, quien alquila es quien conduce, con su propio pasaporte y carnet.', ar: 'لا، اللي يكري هو اللي يسوق، بالباسبور والبيرمي تاعو.', dz: 'La, li yekri houwa li ysoug, b le passeport w le permis ta3o.' }) },
  { id: 'compris', re: /tout compris|tout inclus|frais (?:cach|en plus|suppl)|all inclusive|hidden (?:fees|costs)|todo incluido|gastos ocultos/i, say: (c, keep) => { void keep; const a = { full: ['l\'assurance', 'insurance', 'el seguro', 'التأمين'], basic: ['l\'assurance au tiers', 'third-party insurance', 'el seguro a terceros', 'التأمين ضد الغير'], none: null }[c.insurance];
    return { fr: `Pas de frais cachés${a ? ` : ${a[0]} est comprise dans le prix` : ''}, et la remise à l\'aéroport d\'Oran est offerte.`, en: `No hidden fees${a ? `: ${a[1]} is included` : ''}, and handover at Oran airport is free.`, es: `Sin gastos ocultos${a ? `: ${a[2]} está incluido` : ''}, y la entrega en el aeropuerto de Orán es gratis.`, ar: `ماكاش مصاريف مخبية${a ? `، ${a[3]} داخل في السعر` : ''}، والتسليم في لايروبور تاع وهران باطل.`, dz: `Makach frais cachés${a ? `, ${a[0]} incluse f le prix` : ''}, w la livraison l l'aéroport ta3 Wahran gratuite.` }; } },
  { id: 'algerie', re: /(?:hors|en dehors|sortir) d[e']? ?oran|autres? (?:wilaya|ville)s?|(?:aller|rouler|conduire|voyager|descendre) (?:à|jusqu|dans|partout|en alg)|tout(?:e)? l'alg[ée]rie|partout|(?:ir|viajar|conducir) (?:a|por)\b.{0,25}|drive (?:to|around|outside|anywhere)\b|برا وهران|كامل الجزائر|ولاية/i, say: () => ({ fr: 'Vous pouvez rouler dans toute l\'Algérie.', en: 'You can drive anywhere in Algeria.', es: 'Puede circular por toda Argelia.', ar: 'تنجم تسوق في الجزائر قاع.', dz: 'Tnedjem tsoug f l\'Algérie ga3.' }) },
];
const ASKS = /[?؟]|\b(?:est[- ]ce|faut[- ]il|y a[- ]t[- ]il|combien|comment|quels?|quelles?|peut[- ]on|puis[- ]je|hay que|se puede|puedo|cu[aá]nto|do (?:i|you|we)|can i|is there|how|what|brauche|gibt es|kann ich|wie|c'è|posso|serve|kan ik|moet ik|is er|hoeveel|wach|wech|wesh|ch7?al|kifach|kifeh)\b|واش|كيفاش|شحال|هل|لازم/i;
// prix, dispo, âge minimum, simple politesse : le premier message y répond déjà
const HANDLED = /combien|\bprix\b|tarif|how much|\bprice|cu[aá]nto|precio|kost|quanto|prezz|preis|prijs|ch[7h3]?al|شحال|سعر|dispo|avail|libre|kayen|kayna|verf[üu]g|beschikbaar|كاين|متوفر|[âa]ge|\bedad\b|vous avez (?:une?|des|la)\b|avete|ça va|ca va|labas|لاباس/i;

const WANTS = /\b(?:une?|un|a|ein|een|una|uma)\s+(?:petite\s+|grande\s+)?(?:voiture|car|coche|auto|macchina|carro|v[ée]hicule|suv)\b[^,;]{0,40}\?|es posible\s*\?$|possible\s*\?$/i;   // « une voiture svp ? » : c'est sa demande, pas une question à part
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Voiture nommée qui a SES conditions → ce sont elles qu'on donne. */
const condIn = (text: string): { c: Cond; keep: boolean } => {
  const t = ` ${plain(text)} `, own = ownCondCars().find(x => t.includes(` ${plain(x.name)} `));
  return own ? { c: own.cond, keep: passportFor(own.id) } : { c: condFor(null), keep: rules().passport };
};
/** Une question = la phrase qui finit par « ? », ou une tournure de question sans point d'interrogation. */
const sentences = (text: string): string[] => text.split(/(?<=[?؟!\n])|(?<=[a-zà-ÿ]{3}\.)\s+/i).map(s => s.trim()).filter(Boolean);

export interface Answered { lines: string[]; topics: string[]; open: string[]; price: boolean }
/** Réponses exactes à ses questions + celles qu'on ne sait pas traiter ici (`open`) → proposition à Kouider. */
export function answerQuestions(text: string, lang: ClientLang, max = 4): Answered {
  const out: Answered = { lines: [], topics: [], open: [], price: false };
  if (agencyIn(text)) return { ...out, open: sentences(text).filter(s => /[?؟]/.test(s)) };   // autre ville : le cerveau a ses infos à elle
  const { c, keep } = condIn(text), k = keyOf(lang);
  for (const s of sentences(text)) {
    const told = /vol\b.{0,30}(?:retard|d[ée]cal)|flight.{0,20}(?:delay|late)|besoin.{0,25}(?:si[èe]ge|rehausseur)/i.test(s);   // dit sans poser de question
    if (!told && !ASKS.test(s) && !DRIVER2.test(s)) continue;
    const hit = TOPICS.filter(t => t.re.test(s)).filter((t, _, l) => !(t.id !== 'autrui' && /passeport|papiers|permis/.test(t.id) && l.some(x => x.id === 'autrui')));
    if (HANDLED.test(s)) { out.price ||= /combien|\bprix\b|tarif|how much|price|cu[aá]nto|precio|kost|quanto|prezz|preis|prijs|ch[7h3]?al|شحال|سعر/i.test(s); }
    else if (!hit.length && dateState(s) === 'none' && !WANTS.test(s) && /[?؟]/.test(s) && s.replace(/[^\p{L}]/gu, '').length >= 9) out.open.push(s);
    for (const t of hit) if (!out.topics.includes(t.id)) { out.topics.push(t.id); out.lines.push(homeText(t.say(c, keep)[k])); }
  }
  if (isWorried(text) && !out.topics.includes('confiance')) { out.topics.push('confiance'); out.lines.push(homeText({
    fr: 'Je comprends votre prudence : on a une vraie agence à Hay Badr, Oran, vous pouvez y passer, et toutes nos conditions sont écrites sur fikconciergerie.com.', en: 'I understand you being careful: we have a real agency in Hay Badr, Oran, you are welcome to visit, and all our terms are written on fikconciergerie.com.', es: 'Entiendo su prudencia: tenemos una agencia real en Hay Badr, Orán, puede visitarla, y todas nuestras condiciones están escritas en fikconciergerie.com.', ar: 'عندك الحق تحذر: عندنا وكالة في حي بدر، وهران، تنجم تجي تشوفها، وكل الشروط مكتوبة في fikconciergerie.com.', dz: 'Fhamtek : 3andna agence f Hay Badr, Oran, tnedjem tji tchoufha, w les conditions ga3 mektoubin f fikconciergerie.com.' }[k])); }
  // le passeport suffit : pas deux phrases sur la même chose
  if (out.topics.includes('passeport') && out.topics.includes('papiers') && out.lines.length > max) { const i = out.topics.indexOf('papiers'); out.topics.splice(i, 1); out.lines.splice(i, 1); }
  if (out.lines.length > max) { out.open.push('…'); out.lines = out.lines.slice(0, max); }
  return out;
}
/** 29/12 : question dont on connaît la réponse exacte, oubliée par le cerveau (ou coupée par un filtre) → la réponse exacte est ajoutée devant. */
export function addMissed(reply: string, asked: string, lang: ClientLang): string {
  const { lines, topics } = answerQuestions(asked, lang);
  const miss = lines.filter((l, i) => { const re = TOPICS.find(t => t.id === topics[i])?.re; return !!re && re.test(l) && !re.test(reply); });   // le mot du sujet absent de toute la réponse
  if (!miss.length || miss.length > 2) return reply;
  const hi = /^\s*(?:bonjour|bonsoir|salut|salam|hello|hi|hola)[^.!,\n]{0,25}[.!,]\s*/i.exec(reply)?.[0] ?? '', rest = reply.slice(hi.length);
  return `${hi.trim().replace(/,$/, ' !')}${hi ? ' ' : ''}${miss.join(' ')}${rest ? ` ${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : ''}`.trim();
}
/** Pour les brouillons écrits par le cerveau : les faits exacts qui répondent à SES questions. '' s'il n'y en a pas. */
export function factsFor(text: string): string {
  const a = answerQuestions(text, 'fr', 8);
  const open = a.open.filter(x => x !== '…');
  return (a.lines.length ? `\n\nFAITS EXACTS qui répondent à ses questions (à dire dans sa langue, avec tes mots, sans en changer le sens ni un chiffre) :\n${a.lines.map(l => `- ${l}`).join('\n')}` : '')
    + (open.length ? `\n\nATTENTION, question${open.length > 1 ? 's' : ''} sans réponse toute prête : ${open.map(x => `« ${x} »`).join(' ; ')}. Si la réponse n'est pas écrite mot pour mot dans les conditions, tu ne dis NI oui NI non (surtout : loi, permis étranger, douane, assurance, prix) : tu dis simplement qu'on lui confirme ce point très vite.` : '');
}
