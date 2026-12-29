// 26/11 Kouider : un client écrit « 18 hata 22 décembre » (darija en lettres latines) et Dzaryx a proposé une réponse
// en français. Règle : on répond TOUJOURS comme le client écrit — darija en lettres latines → darija en lettres latines,
// lettres arabes → lettres arabes, français → français, anglais → anglais. Darija d'Oran, jamais marocaine.

import { minAgeFor } from './rental-rules.js';
import { MOROCCAN, ORAN_CLIENT_RULE, oranais } from '../utils/oranais.js';
export type ClientLang = 'darija_latin' | 'darija_ar' | 'arabe' | 'fr' | 'en' | 'es' | 'autre';   // 27/12 autre = allemand, italien, néerlandais… : textes prêts en anglais, puis traduits (toNative)

const strip = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
// mots darija courants écrits en lettres latines (arabizi)
const DARIJA_LATIN = /\b(n[ea]?khal+[ae]s|tkhal+[ae]s|drahem|drahm|bla|ch?e?a?nd(?:kom|koum|ek)|3?andkou?m|rakou?m|wahran|khass?ni|khsn[ai]|khassna|nkriw|nekriw|hata|hatta|wach|wech|wesh|kayen|kayn|kayna|makach|makanch|nheb|nhab|nhebb|habit|bghit|chhal|ch?hal|bch?al|9adech|qadech|kadech|bezaf|bzaf|rani|raha|rah|rak|raki|ana|nta|nti|ntouma|khouya|khoya|kho|sahbi|sahbe|wela|wala|walla|kima|kifach|kifeh|wakteh|waqtach|wa9tach|winta|wayenta|chawala|bessah|ghadi|baghi|baghya|nebghi|tebghi|nedjem|tnedjem|sahit|ga3|drouk|sekna|mlih|mliha|labas|lbas|nchallah|inchallah|insha?allah|hamdoullah|hamdolah|sah|saha|yaatik|ya3tik|saha ftorek|tomobil|tonobil|loto|lwalid|lyoum|ghodwa|ghedwa|elyoum|nkri|nekri|kra|kiraa?|lkra|chi|chwiya|chouia|dork|drok|dorka|bach|besh|mazal|ndirou|ndir|tdir|yji|tji|nji|njib|n?jibha|matar|lmatar|smahli|smahlia|khalas|khlas|jma3a|3la|3lik|3andek|3andi|andek|andi|m3a|ma3a|wahed|wahda|zouj|tlata|yamat|iyam|ayam|lyam|sbah|lil|l3id|el3id)\b/;
const DIGIT_WORD = /\b[a-z]+[2379][a-z]+\b|\b[2379](?!i?eme\b|er\b|e\b|jours?\b|jrs?\b|mois\b|semaines?\b|ans\b|nuits?\b|places?\b|pers|portes?\b|valises?\b|euros?\b|days?\b|weeks?\b|janv|fev|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)[a-z]{3,}\b/;
// 26/12 : mots qu'un client écrit AUSSI en parlant français (« le 5 janvier inchallah ») : seuls, ils ne font pas de la darija
const DARIJA_SHARED = /\b(nchallah|inchallah|insha?allah|hamdoullah|hamdolah|khouya|khoya|kho|sahbi|sah|saha|ana|chi|bach|lil|loto|andi|wala|walla|habit|sbah)\b/g;
// grammaire française : sans elle, « kayen voiture disponible ? » reste de la darija (voiture, prix, dispo se disent pareil)
const FRENCH_GRAMMAR = /\b(bonjour|bonsoir|salut|je|vous|merci|s'il|combien|est-ce|pour|avec|une|serai|suis|voudrais)\b/;   // 3andi, ya3tik, 9adech, m3a
const ARABIC = /[؀-ۿ]/;
const DARIJA_AR = /(واش|راني|كاين|بزاف|نحب|شحال|قداش|حتى|ديالي|تاعي|تاع|غدوة|ضرك|دروك|بلاك|مازال|غادي|باغي|باغية|نبغي|تبغي|شوالا|بصح|وينتا|لوطو|صحيت|سكنة|نكري|طوموبيل|كيفاش|وقتاش|خويا|صحا|يعطيك)/;
const ENGLISH = /\b(do you|you|the|is|my|what|where|when|can|keep|need|have|does|hello|hi|good|morning|your|could|check|send|moring|evening|sir|we|our|company|cars|are|please|price|available|how much|car|rent|rental|days?|thanks|thank you|airport|i want|i need|book|booking)\b/;
// 20/12 : futurs clients d'Espagne. Seulement des mots qui n'existent ni en français ni en darija latine.
const SPANISH = /\b(hola|buenos|buenas|gracias|coches?|alquil\w+|quiero|quisiera|necesito|precios?|cuanto|cuesta|disponibles? para|dias?|desde|hasta|aeropuerto|tengo|anos|por favor|recoger|devolver|tienen|teneis|fechas?|edad|puede|puedo|nuestro|seguro|lamentablemente|mensaje|semana|manana|enero|febrero|marzo|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/;
const FRENCH = /\b(bonjour|bonsoir|salut|je|vous|voiture|prix|disponible|merci|location|jours?|svp|s'il|combien|est-ce|pour|avec|aeroport)\b/;

// 27/12 : les autres langues. Mots courants de chacune, sans accents (strip). Il en faut deux, et plus que dans les langues déjà connues.
const OTHERS: Array<[string, RegExp]> = [
  ['allemand', /\b(guten|hallo|tag|ich|bin|mochte|ein|eine|einen|auto|mieten|mietwagen|vom|bis|brauche|wir|sind|und|fur|preis|wie|viel|kostet|gibt|kaution|danke|bitte|haben|sie|nicht|jahre|alt|flughafen|fuhrerschein|januar|konnen)\b/g],
  ['néerlandais', /\b(hallo|goedendag|ik|ben|een|het|van|tot|wil|graag|huren|auto|wij|zijn|jaar|oud|hoeveel|kost|prijs|voor|met|borg|bedankt|dank|luchthaven|kan|moet|januari|februari|maart|mei|heb|jullie|dagen|niet)\b/g],
  ['italien', /\b(ciao|buongiorno|buonasera|salve|avete|macchina|vorrei|noleggiare|noleggio|dal|ho|anni|sono|quanto|costa|grazie|giorni|aeroporto|gennaio|febbraio|agosto|luglio|giugno|cauzione|posso|arrivo|bisogno|per|una|con|del|alle|passaporto|perche)\b/g],
  ['portugais', /\b(ola|bom|boa|dia|tarde|carro|alugar|aluguel|preciso|quero|gostaria|obrigad[oa]|quanto|custa|ate|tenho|anos|aeroporto|janeiro|fevereiro|voces|voce|para|com|uma|um|caucao|passaporte|nao)\b/g],
  ['turc', /\b(merhaba|selam|araba|kiralamak|kiralik|istiyorum|kac|gun|fiyat|fiyati|havalimani|yasindayim|tesekkurler|ocak|subat|icin|bir|ve|mi|var)\b/g],
  ['polonais', /\b(dzien|dobry|czesc|samochod|wynajac|wynajem|chce|chcialbym|ile|kosztuje|dni|dziekuje|prosze|lotnisko|stycznia|jest|mam|lat)\b/g],
];
const SCRIPTS: Array<[string, RegExp]> = [['russe', /[а-яё]/gi], ['chinois', /[\u4e00-\u9fff]/g], ['japonais', /[\u3040-\u30ff]/g], ['coréen', /[\uac00-\ud7af]/g], ['grec', /[α-ωά-ώ]/gi], ['hébreu', /[\u05d0-\u05ea]/g]];
/** Nom de la langue quand ce n'est ni français, arabe, darija, anglais, espagnol. null sinon. */
export function otherLang(text: string): string | null {
  const raw = text.replace(/https?:\S+/g, ''), letters = (raw.match(/\p{L}/gu) ?? []).length || 1;
  for (const [n, re] of [...SCRIPTS].reverse()) if ((raw.match(re) ?? []).length / letters > 0.4) return n;
  const t = strip(raw).replace(/ß/g, 'ss').replace(/ı/g, 'i').replace(/ł/g, 'l');
  const count = (re: RegExp) => new Set(t.match(new RegExp(re.source, 'g')) ?? []).size;
  const known = Math.max(count(FRENCH), count(new RegExp(FRENCH_GRAMMAR.source)), count(ENGLISH), count(SPANISH), count(DARIJA_LATIN));
  const [best] = OTHERS.map(([n, re]) => [n, count(re)] as const).sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 2 && best[1] > known ? best[0] : null;
}
/** Langue du client d'après SES messages (le plus récent compte le plus). */
export function detectClientLang(clientText: string): ClientLang {
  const raw = clientText.trim();
  if (!raw) return 'fr';
  if (ARABIC.test(raw)) {
    const ar = (raw.match(/[؀-ۿ]/g) ?? []).length, lat = (raw.match(/[a-zA-Z]/g) ?? []).length;
    if (ar >= lat) return DARIJA_AR.test(raw) ? 'darija_ar' : 'arabe';
  }
  if (otherLang(raw)) return 'autre';
  const t = strip(raw);
  const dz = (t.match(new RegExp(DARIJA_LATIN.source, 'g')) ?? []).length + (DIGIT_WORD.test(t) ? 1 : 0);
  const fr = (t.match(new RegExp(FRENCH.source, 'g')) ?? []).length;
  const en = (t.match(new RegExp(ENGLISH.source, 'g')) ?? []).length;
  const es = (t.match(new RegExp(SPANISH.source, 'g')) ?? []).length;
  if (es > 0 && es > dz && es > fr && es >= en) return 'es';
  const strong = dz - (t.match(DARIJA_SHARED) ?? []).length;
  if (dz > 0 && (fr === 0 || strong > 0) && (dz >= fr || !FRENCH_GRAMMAR.test(t)) && en <= dz) return 'darija_latin';
  if (en > fr && en > 0) return 'en';
  return 'fr';
}

/** Le texte qui dit sa langue : « from 10 to 20 July, 5 people » ou « Clio 4 2019 » n'ont aucun mot connu → on regarde ses messages d'avant. */
export function langBasis(said: string, before: string[]): string {
  if (detectClientLang(said) !== 'fr' || FRENCH.test(strip(said))) return said;
  const prev = before.filter(b => b.trim() && b.trim() !== said.trim()).reverse().find(b => detectClientLang(b) !== 'fr' || FRENCH.test(strip(b)));
  return prev ?? said;
}

export function langLabel(l: ClientLang, text = ''): string {
  return {
    autre: `${otherLang(text) ?? 'la langue exacte du client'} (la langue de SON message, vouvoiement)`,
    darija_latin: 'darija algérienne d\'Oran écrite en LETTRES LATINES (comme le client : « hata », « wach », « rani »…)',
    darija_ar: 'darija algérienne d\'Oran écrite en lettres arabes',
    arabe: 'arabe',
    fr: 'français',
    en: 'anglais',
    es: 'espagnol (d\'Espagne, vouvoiement « usted »)',
  }[l];
}

/** Consigne à ajouter au prompt d'une réponse client. */
export function langRule(clientText: string): string {
  const l = detectClientLang(clientText);
  return `LANGUE OBLIGATOIRE DE LA RÉPONSE : ${langLabel(l, clientText)}. Le client écrit ainsi, tu réponds EXACTEMENT de la même façon (même langue, même alphabet). ` +
    (l.startsWith('darija') ? DARIJA_GUIDE(l) : '');
}

/** La réponse proposée est-elle dans la langue du client ? (sinon on la réécrit) */
export function replyMatches(clientText: string, reply: string): boolean {
  const want = detectClientLang(clientText);
  const got = detectClientLang(reply);
  if (want === got) return want !== 'autre' || otherLang(clientText) === otherLang(reply);
  if (want === 'darija_ar' || want === 'arabe') return ARABIC.test(reply);
  return false;
}

/** Phrase « dates + âge » dans la langue du client (règle du 01/11). */
export function askDatesAge(l: ClientLang): string {
  return {
    darija_latin: 'Bach nchoufoulek, a3tina les dates (men winta l winta) w l\'âge ta3 le conducteur svp.',
    darija_ar: 'باش نشوفولك، عطينا لي دات (من وينتا لوينتا) وعمر الشيفور الله يخليك.',
    arabe: 'للتحقق، من فضلك أرسل لنا التواريخ (البداية والنهاية) وعمر السائق.',
    fr: 'Pour vérifier, pouvez-vous m\'indiquer vos dates (début et fin) et l\'âge du conducteur ?',
    en: 'To check, could you send us your dates (start and end) and the driver\'s age?',
    autre: 'To check, could you send us your dates (start and end) and the driver\'s age?',
    es: 'Para comprobarlo, ¿puede indicarnos sus fechas (inicio y fin) y la edad del conductor?',
  }[l];
}

const DARIJA_GUIDE = (l: ClientLang) => ORAN_CLIENT_RULE +
  (l === 'darija_latin'
    ? `Exemples de bon style : « Saha, c'est noté men 18 hata 22 décembre 👍 Ch7al l'âge ta3 le conducteur svp ? L'assurance ta3na tetlab ${minAgeFor()} ans minimum. » · « Salam khouya, a3tini les dates w nchoufoulek cha kayen. » · « Saha, nchoufou w nroddoulek khbar. » `
    : `Exemple : « صحا، سجلنا من 18 حتى 22 ديسمبر 👍 شحال عمر الشيفور الله يخليك؟ لاسورونص تاعنا تطلب ${minAgeFor()} سنة على الأقل. » `);

/** Réécrit une réponse proposée dans la langue / l'alphabet du client (même fond, rien d'ajouté). */
export async function rewriteInLang(reply: string, clientText: string, force?: ClientLang): Promise<string> {
  const l = force ?? detectClientLang(clientText);
  const { runReadOnlyAgent } = await import('./readonly-agent.js');
  const r = await runReadOnlyAgent(`Message du client : « ${clientText.slice(-600)} »\nRéponse à réécrire : « ${reply} »`, {
    sessionId: 'client_lang', maxRounds: 1, client: true, maxTokens: 500,
    system: `Tu réécris la réponse de FIK Conciergerie (location de voitures à Oran) en ${langLabel(l, clientText)}, comme le client écrit. ` +
      `Même sens exact, mêmes infos (dates, âge, conditions), rien d'ajouté, rien d'inventé, poli et court. ` +
      (l.startsWith('darija') ? DARIJA_GUIDE(l) : '') +
      'Réponds UNIQUEMENT avec le texte réécrit.',
  });
  const t0 = String(r.text ?? '').trim().replace(/^[«"“]\s*|\s*[»"”]$/g, '');
  const t = l.startsWith('darija') ? oranais(t0) : t0;
  const moroccan = l.startsWith('darija') && MOROCCAN.test(t);
  const ok = force ? (force === 'darija_ar' || force === 'arabe' ? ARABIC.test(t) : detectClientLang(t) === force) : replyMatches(clientText, t);
  return t && !moroccan && t.length < reply.length * 3 + 200 && ok ? t : reply;
}

const nums = (s: string) => (s.match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b).join();
/** 27/12 : texte prêt (anglais) → la langue du client quand on n'a pas de texte tout fait. Un chiffre changé, une langue ratée = on garde l'anglais. */
export async function toNative(text: string, clientText: string): Promise<string> {
  const want = otherLang(clientText); if (!want || otherLang(text) === want) return text;
  const t = await rewriteInLang(text, clientText, 'autre').catch(() => text);
  return nums(t) === nums(text) && otherLang(t) === want ? t : text;
}
/** « écris-la en darija / en arabe / en français / comme lui » → la langue voulue (null = pas une demande de langue). */
export function askedLang(message: string, clientText: string): ClientLang | null {
  const m = strip(message);
  if (m.length > 80 || !/\b(ecri[st]?|mets?|met|change|traduis|reecri[st]?|fais|en|reponds?)\b/.test(m)) return null;
  const clientAr = ARABIC.test(clientText);
  if (/\b(darija|derja|dardja|dialecte|algerien)\b/.test(m)) return /lettres? arabes?|en arabe/.test(m) || clientAr ? 'darija_ar' : 'darija_latin';
  if (/\b(comme (lui|elle|eux|le client)|sa (langue|facon)|meme langue)\b/.test(m)) return detectClientLang(clientText);
  if (/\ben arabe\b/.test(m)) return 'arabe';
  if (/\ben (francais|fr)\b/.test(m)) return 'fr';
  if (/\ben anglais\b/.test(m)) return 'en';
  if (/\ben espagnol\b/.test(m)) return 'es';
  if (/\ben (allemand|italien|neerlandais|portugais|turc|polonais|russe|chinois)\b/.test(m)) return 'autre';
  return null;
}

/** 26/11 Kouider : « il me traduit pas le message » (TikTok en arabe). Traduction française du message du client et/ou
 *  de la réponse proposée quand ils ne sont pas en français. Champs vides = déjà en français. */
export async function frTranslations(client: string, reply = ''): Promise<{ client: string; reply: string }> {
  const needC = !!client.trim() && detectClientLang(client) !== 'fr';
  const needR = !!reply.trim() && detectClientLang(reply) !== 'fr';
  if (!needC && !needR) return { client: '', reply: '' };
  const { runReadOnlyAgent } = await import('./readonly-agent.js');
  const r = await runReadOnlyAgent(
    `${needC ? `MESSAGE DU CLIENT :\n${client.slice(0, 1200)}\n\n` : ''}${needR ? `RÉPONSE PROPOSÉE :\n${reply.slice(0, 1200)}` : ''}`,
    { sessionId: 'client_lang_fr', maxRounds: 1, noTools: true, maxTokens: 600,
      system: 'Traduis fidèlement en français simple (quelle que soit la langue → français). Ne réponds pas au message, traduis seulement. Réponds UNIQUEMENT en JSON : {"client":"traduction du message du client ou vide","reply":"traduction de la réponse proposée ou vide"}' });
  try {
    const t = String(r.text ?? ''); const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)) as { client?: string; reply?: string };
    return { client: needC ? String(o.client ?? '').trim() : '', reply: needR ? String(o.reply ?? '').trim() : '' };
  } catch { return { client: '', reply: '' }; }
}

/** Lignes à coller sous le message Telegram (vide si tout est en français). */
export async function frLines(client: string, reply = '', clientAlready = ''): Promise<{ client: string; reply: string }> {
  const t = await frTranslations(clientAlready ? '' : client, reply).catch(() => ({ client: '', reply: '' }));
  return { client: t.client ? `🇫🇷 Traduction : ${t.client}\n` : '', reply: t.reply ? `🇫🇷 En français : ${t.reply}\n` : '' };
}

/** Fourchette de prix (accord de Kouider : TikTok privé 29/11, WhatsApp 26/12). Jamais en commentaire public. */
export const PRICE_LINE: Record<string, string> = {
  fr: 'Nos prix vont de 25 € à 55 € par jour selon la voiture.',
  darija_latin: 'Les prix men 25 € l 55 € f nhar, 3la 7sab loto.',
  darija_ar: 'الأسعار من 25 € حتى 55 € لليوم، على حساب لوطو.',
  arabe: 'الأسعار من 25 € إلى 55 € لليوم حسب السيارة.',
  autre: 'Our prices range from 25 € to 55 € per day depending on the car.',
  en: 'Our prices range from 25 € to 55 € per day depending on the car.',
  es: 'Nuestros precios van de 25 € a 55 € al día según el coche.',
};
