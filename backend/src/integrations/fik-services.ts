/**
 * TOUT CE QUE FIK PROPOSE (28/12, Kouider : « il ne doit pas parler que de la location, on propose tout ce qu'il y a sur le site »).
 * 1. CATALOGUE : la liste courte, donnée à chaque réponse client ; 2. serviceInfo() : pour le sujet dont parle le client, le texte
 * exact de la page du site (relu toutes les 6 h) et les annonces réellement en ligne. Rien n'est recopié ici : ni prix ni règle qui change.
 */
import { kvGet, kvSet } from './app-store.js';
import { supabase } from './supabase.js';

const SITE = 'https://fikconciergerie.com';
export type Topic = 'import' | 'ccr' | 'achat' | 'vendre' | 'immo' | 'proprio' | 'pack' | 'entreprise' | 'mariage' | 'location';

export const CATALOGUE = `TOUT CE QUE FIK CONCIERGERIE PROPOSE (à Oran, pour les gens sur place et la diaspora) :
- Location de voitures, dont voiture de mariage : ${SITE}/cars
- Importation d'une voiture d'Europe jusqu'à Oran, achetée au nom du client, papiers et douane accompagnés : ${SITE}/importation-voiture-algerie (retour définitif avec CCR : ${SITE}/voiture-ccr-algerie)
- Voitures d'occasion : on en cherche une pour l'acheteur, on vend celle du vendeur : ${SITE}/vente-voitures
- Immobilier : trouver un appartement, une villa ou un local à louer ou à acheter : ${SITE}/immo
- Gestion de biens pour propriétaires (annonce, voyageurs, ménage, clés, relevé) : ${SITE}/proprietaires
- Packs séjour voiture + logement, sur devis : ${SITE}/packs
- Entreprises : voiture avec ou sans chauffeur, logement, facturation société, sur devis : ${SITE}/entreprises
COMMENT T'EN SERVIR : réponds sur LE service dont il parle. Ne ramène JAMAIS à la location quelqu'un qui parle d'autre chose, et ne demande dates + âge du conducteur QUE pour une location de voiture. Nouveau client qui ne dit pas ce qu'il cherche → « Comment peut-on vous aider ? », sans parler de location ; « je cherche une voiture » sans préciser → « C'est pour louer, acheter ou importer une voiture ? » ; « c'est pour louer » sans dire quoi → « C'est pour louer une voiture, un appartement, ou autre chose ? » (les dates et l'âge du conducteur, seulement une fois que c'est bien une voiture). Un autre service se propose seulement s'il aide vraiment sa demande, une fois, en une phrase ; ne récite pas la liste (sauf s'il demande ce que vous faites).`;

const RE: Record<Topic, RegExp> = {
  import: /\bimport(?!an|e\b)|\bj['’ ]?importe\b|\bramener une (?:voiture|auto)|d[ée]douan|\bdouane|moins de (?:3|trois) ans|acheter .{0,25}en (?:europe|france|belgique|allemagne|espagne)|voiture .{0,20}(?:d['’]europe|de france|de belgique|d['’]allemagne)|\bnjib|\bnejbed|استيراد|نجيب|جمارك|ديوانة/i,
  ccr: /\bccr\b|changement de r[ée]sidence|retour d[ée]finitif|rentrer? (?:d[ée]finitivement|pour de bon)|شهادة تغيير/i,
  achat: /\bacheter\b|\bachat\b|\b(?:voitures?|v[ée]hicules?) (?:à|a) vendre|d['’]?occasion|vous vendez|\bnechri|\bnchri|\bbuy\b|comprar|نشري|شراء/i,
  vendre: /\bvendre (?:ma|mon|notre|une|un)\b|\bje vends\b|\b(?:la|le) vendre\b|\bnbi3|\bsell my\b|نبيع/i,
  immo: /appart|\bchambres?\b|\bmeubl[ée]|\bvilla|\bstudio\b|\bmaison\b|logement|h[ée]bergement|\bf[2-6]\b|\bimmo|\blocal\b|terrain|\bdar\b|\bs[eo]kna\b|\bapartment|\bhouse\b|شقة|دار|فيلا|سكنة|سكن(?![\u0621-\u064A])/i,
  proprio: /propri[ée]taire|airbnb|j['’]ai (?:un|une|des|2|deux) (?:appart\w*|biens?|villas?|maisons?|logements?|studios?|f[2-6])\b.{0,60}(?:louer|location|g[ée]r|vendre|confier|occuper|\bvide)|confier|gestion (?:locative|de biens?|compl[eè]te)|\b(?:mon|ma|mes|notre|nos) (?:appart\w*|biens?|villas?|maisons?|logements?|studios?|f[2-6])\b|\bdari\b|شقتي|عقاري|داري(?![\u0621-\u064A])/i,
  pack: /\bpacks?\b|s[ée]jour|voiture (?:et|\+|avec) (?:un |une )?(?:appart|logement|villa|h[ôo]tel)|jet ?ski/i,
  entreprise: /entreprise|soci[ée]t[ée]|\bnos [ée]quipes|d[ée]l[ée]gation|chauffeur|facturation|\bcompany\b/i,
  mariage: /mariage|cort[èe]ge|\b(?:l|el )?3ers\b|\bwedding\b|\bboda\b|عرس/i,
  location: /\blou(?:er|e|ez)\b|\bbo[iî]te (?:auto|manu)|\bune automatique|\bvoitur\b|\bcar rental|\bpar jour\b|\b(?:à|a|pour) la journ[ée]e\b|\bper day\b|f(?:e| ?)nhar|\blocations?\b|\bl?e?kra(?:ya)?\b|\bnekri|\brent\b|alquil|كراء|نكري/i,
};
const PAGE: Partial<Record<Topic, string>> = { import: 'importation-voiture-algerie', ccr: 'voiture-ccr-algerie', achat: 'vente-voitures', vendre: 'vente-voitures',
  immo: 'immo', proprio: 'proprietaires', pack: 'packs', entreprise: 'entreprises', mariage: 'location/voiture-mariage-oran' };
/** Ce qu'il faut savoir pour avancer : une seule de ces questions à la fois. */
const ASK: Record<Topic, string> = {
  import: '(s\'il donne une année ou un moteur : dis d\'abord si ça respecte l\'âge maximum, compté le jour de l\'ARRIVÉE en Algérie et depuis la 1re immatriculation, donc le mois exact compte, et le carburant accepté) le modèle ou le lien de l\'annonce ; puis son budget ; puis s\'il réside en Algérie ou s\'il rentre définitivement',
  ccr: 's\'il rentre définitivement ; puis le modèle, l\'année et le moteur de la voiture',
  achat: 'le modèle cherché et le budget', vendre: 'modèle, année, kilométrage, prix souhaité et photos',
  immo: 'louer ou acheter, quel type de bien, quel quartier, quel budget (et les dates si c\'est pour un séjour)',
  proprio: 'le type de bien et le quartier, puis s\'il veut le louer à des voyageurs, à l\'année ou le vendre',
  pack: 'les dates, le nombre de personnes et ce qu\'il veut dedans', entreprise: 'les dates, le nombre de personnes et les besoins (voiture, chauffeur, logement)',
  mariage: 'la date du mariage', location: 'les dates (début et fin) et l\'âge du conducteur',
};

/** « ramener une Golf de France », « ship a car from Germany » : une voiture + un déplacement + un pays d'Europe = importation (28/12 : seul « une voiture » était reconnu). */
export const CAR_WORD = /voiture|v[ée]hicule|\bauto\b|tomobil|\bloto\b|طوموبيل|لوطو|سيارة|\bcar\b|\bcoche\b|\b(?:golf|polo|clio|megane|m[ée]gane|captur|austral|duster|sandero|logan|jogger|208|2008|207|308|3008|5008|c3|c4|tucson|creta|i10|i20|i30|sportage|picanto|rio|ibiza|leon|ateca|arona|octavia|fabia|tiguan|t-?roc|audi|bmw|mercedes|classe [a-e]|peugeot|renault|citro[ëe]n|volkswagen|seat|skoda|kia|hyundai|toyota|yaris|corolla|fiat|tipo|500x?|ford|focus|puma|kuga|opel|corsa|nissan|qashqai|juke|dacia|range ?rover)\b/i;
const FROM_EU = /\b(?:ramen|rapport|faire (?:venir|rentrer|entrer)|envoy|exp[ée]di|achemin|transport|trouv|cherch|ship|bring|import|llev|tra(?:er|iga)|njib|tjib|yjib|jibou)\w*\b.{0,60}?\b(?:de|d['’]|depuis|en|from|in|desde|men|mn)\s*(?:la |l['’])?(?:france|fran[çc]a|belgique|belgium|b[ée]lgica|europe?a?|allemagne|germany|alemania|almagne|espagne|spain|espa[ñn]a|italie|italy|hollande|pays[- ]bas)\b/i;
export function topicsOf(text: string): Topic[] {
  const t = (Object.keys(RE) as Topic[]).filter(k => RE[k].test(text));
  if (!t.includes('import') && CAR_WORD.test(text) && FROM_EU.test(text) && !RE.location.test(text)) t.unshift('import');
  const has = (k: Topic) => t.includes(k);
  // « acheter une voiture en Europe » = importation, pas nos occasions ; « mon appartement » = propriétaire, pas quelqu'un qui cherche ;
  // « acheter un appartement » = immobilier, pas une voiture
  return t.filter(k => !(k === 'immo' && has('pack') && /\bpack/i.test(text)) && !(k === 'achat' && (has('import') || (has('immo') && !/voiture|v[ée]hicule|tomobil|\bloto\b|سيارة|لوطو/i.test(text)))) && !(k === 'immo' && has('proprio')) && !(k === 'vendre' && has('proprio') && !CAR_WORD.test(text)) && !(k === 'location' && (has('immo') || has('proprio')) && !/voiture|v[ée]hicule|tomobil|\bloto\b|سيارة|\bcar\b/i.test(text)));
}
// ── « Que proposez-vous ? » ─────────────────────────────────────────────────
/** 29/12 : « Que propose vous » a reçu « Dites-nous de quoi il s'agit », puis une liste avec « location de voitures et de mariages ». La liste est écrite ici, une fois pour toutes. */
const SERVICES: Record<'fr' | 'en' | 'es' | 'dz' | 'ar', { no: string; head: string; rows: string[]; ask: string }> = {
  fr: { no: 'Non, pas seulement. ', head: 'Voici ce qu\'on fait à Oran :', ask: 'Qu\'est-ce qui vous intéresse ?', rows: ['Location de voitures, y compris pour un mariage', 'Importation d\'une voiture d\'Europe jusqu\'à Oran', 'Achat et vente de voitures d\'occasion', 'Appartements, villas et locaux, à louer ou à acheter', 'Gestion de votre logement si vous êtes propriétaire', 'Packs séjour voiture + logement', 'Services aux entreprises, avec ou sans chauffeur'] },
  en: { no: 'No, not only that. ', head: 'Here is what we do in Oran:', ask: 'What are you interested in?', rows: ['Car rental, weddings included', 'Importing a car from Europe to Oran', 'Buying and selling used cars', 'Apartments, villas and business premises, to rent or buy', 'Managing your property if you are an owner', 'Car + accommodation packages', 'Business services, with or without a driver'] },
  es: { no: 'No, no solo eso. ', head: 'Esto es lo que hacemos en Orán:', ask: '¿Qué le interesa?', rows: ['Alquiler de coches, también para bodas', 'Importación de un coche de Europa a Orán', 'Compra y venta de coches de ocasión', 'Pisos, villas y locales, para alquilar o comprar', 'Gestión de su vivienda si es propietario', 'Packs de estancia coche + alojamiento', 'Servicios para empresas, con o sin chófer'] },
  dz: { no: 'La, machi ghir hada. ', head: 'Hada wach ndirou f Wahran :', ask: 'Wach li yhemmek ?', rows: ['Location ta3 les voitures, 7ata lel 3ers', 'Importation ta3 loto men Europe l Wahran', 'Achat w vente ta3 les voitures d\'occasion', 'Appartements, villas w locaux, kra wella chra', 'Gestion ta3 dar ta3ek ida kount propriétaire', 'Packs séjour : loto + logement', 'Services lel les entreprises, b chauffeur wella bla'] },
  ar: { no: 'لا، ماشي غير هادي. ', head: 'هادا واش نديرو في وهران:', ask: 'واش اللي يهمك؟', rows: ['كراء السيارات، حتى للعرس', 'استيراد سيارة من أوروبا لوهران', 'شراء وبيع السيارات المستعملة', 'شقق، فيلات ومحلات، للكراء ولا للشراء', 'تسيير السكنة تاعك إذا كنت مالك', 'باك إقامة: سيارة + سكنة', 'خدمات للشركات، بالشيفور ولا بلا'] },
};
const WHAT_WE_DO = /\b(?:que|quoi|qu['’ ]?es?t?[- ]?ce que?|c['’ ]?est quoi|kes ?ke?|keske)\b.{0,14}\b(?:propos|fai[st]|faite|offr)\w*|\b(?:vous|tu) (?:propos\w*|fai[st]\w*|offr\w*) (?:quoi|que|juste|seulement|uniquement)\b|(?:quels?|c['’ ]?est quoi|connaître|voir|liste de) (?:sont )?(?:tous )?(?:vos|les) (?:diff[ée]rents )?(?:services?|prestations?)|\bwhat (?:do you (?:do|offer)|services)|\bwhich services|\bqu[ée] (?:hacen|ofrecen|servicios)|\b(?:wach|wech|wesh|chawala) (?:t?dirou|tkhedmou|les services|services?)|(?:واش|شا|شوالا) (?:تديرو|تخدمو|ديرو)|واش .{0,12}(?:الخدمات|سيرفيس)|ما هي خدمات/i;
const ONLY = /\b(?:juste|seulement|uniquement|only|just|solo|ghir)\b|\bque (?:de )?(?:la |des |le )?loc|غير/i;
export const asksServices = (raw: string): boolean => {
  const t = raw.replace(/(?:je vous contacte depuis votre site|fik conciergerie)[.,!]*/gi, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > 110 || !WHAT_WE_DO.test(t) || topicsOf(t).some(k => k !== 'location')) return false;
  if (/\b(?:si|if|comme|pour|prix|tarif|panne|accident|caution|retard|apr[èe]s|avec|quand)\b/i.test(t)) return false;   // « vous faites quoi si je tombe en panne ? » = une autre question
  return !CAR_WORD.test(t) || ONLY.test(t);
};
export function servicesText(lang: string, said = ''): string {
  const s = SERVICES[lang === 'darija_latin' ? 'dz' : lang === 'darija_ar' || lang === 'arabe' ? 'ar' : lang === 'fr' || lang === 'es' ? lang : 'en'];
  return `${ONLY.test(said) ? s.no : ''}${s.head}\n${s.rows.map(r => `• ${r}`).join('\n')}\n${s.ask}`;
}
/** La liste lui a déjà été envoyée. */
export const servicesListed = (t: string): boolean => Object.values(SERVICES).some(s => t.includes(s.rows[1]!));

export const nextQuestion = (t: Topic): string => ASK[t];

export function pageToText(html: string): string {
  const s = html.replace(/<(script|style|nav|footer|header|svg|select)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const out = s.split('\n').map(x => x.trim()).filter(x => x.length > 1 || /\d|€/.test(x)).join(' | ');
  return out.replace(/^.*?Aller au contenu \| /, '').replace(/ \| Nous utilisons des cookies[\s\S]*$/, '');
}
/** Le site vient de changer : les pages gardées 6 h sont relues à la prochaine question. */
export const forgetPages = (): Promise<unknown> => Promise.all([...new Set(Object.values(PAGE))].map(p => kvSet(`services:page:${p}`, '', 60)));
async function page(path: string): Promise<string> {
  const k = `services:page:${path}`;
  const old = await kvGet(k).catch(() => null);
  if (old) return old;
  const t = await fetch(`${SITE}/${path}?moi=1`, { signal: AbortSignal.timeout(8_000) }).then(async r => (r.ok ? pageToText(await r.text()) : '')).catch(() => '');
  if (t.length > 200) { await kvSet(k, t.slice(0, 9000), 6 * 3600).catch(() => {}); await kvSet(`services:last:${path}`, t.slice(0, 9000), 30 * 86_400).catch(() => {}); return t; }
  return (await kvGet(`services:last:${path}`).catch(() => null)) ?? t;   // 29/12 : site injoignable → la dernière copie lue
}
/** 29/12 (Kouider : « quand je rajoute un bien, il doit le connaître par cœur ») : tout ce qui est public sur la fiche. Jamais les notes, le locataire ni le partenaire. */
export function listingDetails(kind: 'sale' | 'property', r: Record<string, unknown>, opts = ''): string {
  const v = (k: string) => (r[k] == null || r[k] === '' ? '' : String(r[k]).replace(/\s+/g, ' ').trim()), cur = r['currency'] === 'EUR' ? '€' : 'DA', n = (k: string) => (v(k) ? Number(r[k]).toLocaleString('fr-FR') : '');
  const l = kind === 'sale'
    ? [v('mileage') && `${n('mileage')} km`, v('fuel'), v('transmission') && `boîte ${v('transmission').toLowerCase()}`, v('city'), v('condition') && `état : ${v('condition')}`]
    : [r['transaction'] === 'vente' ? 'à vendre' : 'à louer', v('type'), [v('district'), v('city')].filter(Boolean).join(', '), v('surface') && `${v('surface')} m²`, v('rooms') && `${v('rooms')} pièces`, v('bedrooms') && `${v('bedrooms')} chambres`, v('bathrooms') && `${v('bathrooms')} salle(s) de bain`,
      v('floor') && (Number(r['floor']) === 0 ? 'rez-de-chaussée' : `étage ${v('floor')}`), v('deposit') && `caution ${n('deposit')} ${cur}`, v('min_duration') && `durée minimum ${v('min_duration')}`, r['charges_included'] === true ? 'charges comprises' : v('charges_amount') && `charges ${n('charges_amount')} ${cur}`];
  return [l.filter(Boolean).join(', '), opts && `options : ${opts}`, v('conditions') && kind === 'property' && `conditions : ${v('conditions').slice(0, 220)}`, v('description') && v('description').slice(0, 220)].filter(Boolean).join(' ; ');
}
async function packsOnline(): Promise<string> {
  const { data, error } = await supabase.from('packs').select('title, tagline, price, price_type, currency, duration, status').limit(20);
  const rows = error ? [] : ((data ?? []) as Array<Record<string, unknown>>).filter(p => (p['status'] ?? 'disponible') === 'disponible');
  return rows.length ? `Packs en ligne :\n${rows.map(p => `• ${p['title']}${p['duration'] ? `, ${p['duration']}` : ''} — ${!p['price'] || p['price_type'] === 'sur_devis' ? 'sur devis' : `${p['price']} ${p['currency'] === 'DZD' ? 'DA' : '€'}`}${p['tagline'] ? ` — ${p['tagline']}` : ''}`).join('\n')}` : '';
}
async function online(t: Topic, text: string): Promise<string> {
  if (t === 'pack') return packsOnline();
  const table = t === 'achat' ? 'vehicles_for_sale' : t === 'immo' ? 'properties' : '';
  if (!table) return '';
  const { data, error } = await supabase.from(table).select('*').order('created_at', { ascending: false }).limit(40);
  if (error) return '';
  const rows = ((data ?? []) as Array<Record<string, unknown>>).filter(r => !/vendu|lou[ée]|sold|rented/i.test(String(r['status'] ?? '')));
  if (!rows.length) return `Annonces en ligne en ce moment : AUCUNE. Ne dis pas qu'on en a : on cherche pour lui selon ses critères.`;
  const { nameOf, priceText, listingUrl } = await import('./listings.js');
  const kind = t === 'achat' ? 'sale' as const : 'property' as const, E = await import('./equip.js'), eq = await E.loadEquip().catch(() => ({} as Record<string, string[]>));
  return `Annonces en ligne (à faire confirmer, ne promets pas que c'est encore libre) :\n${rows.slice(0, 12).map(r => `• ${nameOf(kind, r)} — ${priceText(r)} — ${listingDetails(kind, r, E.labels(eq[String(r['id'])]))} — ${listingUrl(kind, String(r['id']))}`).join('\n')}${E.askedFacts(kind, text, rows.map(r => ({ id: String(r['id']), name: nameOf(kind, r) })), eq)}`;
}
/** Catalogue + le détail exact des services dont parle le client (2 au maximum : le cerveau gratuit a une petite mémoire). */
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/**
 * Import de moins de 3 ans : la date limite est calculée ici, jamais par l'IA (28/12 : « Golf de mars 2024, c'est parfait »,
 * alors qu'elle doit arriver en Algérie avant mars 2027). '' = aucune année de voiture dans le message.
 */
export function ageFact(text: string, now = new Date()): string {
  const t = plain(text), y0 = now.getFullYear(), m0 = now.getMonth();
  const m = [...t.matchAll(/(?:\b(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+|\b(0?[1-9]|1[0-2])\s*[/.-]\s*)?\b(20[12]\d)\b(?!\s*(?:€|eur|da\b|km))/g)].at(-1);
  if (!m) return '';
  const year = Number(m[3]), mon = m[1] ? MOIS.findIndex(x => plain(x) === m[1]) : m[2] ? Number(m[2]) - 1 : null;
  if (year > y0) return '';
  const label = `${mon != null ? `${MOIS[mon]} ` : ''}${year}`;
  const left = (year + 3 - y0) * 12 + ((mon ?? 11) - m0);   // mois restants avant ses 3 ans (année seule : au mieux, décembre)
  if (left <= 0) return `CALCUL EXACT (import neuf ou moins de 3 ans) : une voiture de ${label} a 3 ans ou plus → plus possible. Dis-le clairement et propose une année plus récente.`;
  if (mon == null) return `CALCUL EXACT (import neuf ou moins de 3 ans) : une voiture de ${year} doit ARRIVER en Algérie avant ses 3 ans, donc courant ${year + 3} au plus tard, selon le mois de sa 1re immatriculation. Ne dis pas qu'elle passe : dis cette limite et demande le mois exact.`;
  return `CALCUL EXACT (import neuf ou moins de 3 ans) : une voiture de ${label} doit ARRIVER en Algérie avant ${MOIS[mon]} ${year + 3}, soit dans ${left} mois.${left <= 5 ? ' C\'est COURT (achat, papiers et bateau compris) : préviens-le clairement et conseille une voiture plus récente.' : ''} Dis cette limite au client.`;
}

/** 29/12 : « Une voiture de 2024 c'est bon pour l'âge » alors que la consigne disait de ne pas l'affirmer → corrigé par le code. */
export function importAgeSafe(reply: string, text: string, now = new Date()): string {
  const y = /une voiture de (?:\p{L}+ )?(20\d\d) doit ARRIVER/u.exec(ageFact(text, now))?.[1];
  if (!y) return reply;
  return reply.replace(/(^|[.!?,\n]\s*)(?:[^.!?,\n]{0,45}?\s)?(?:c['’]est|est|elle est|[çc]a|sera)\s+(?:tout [àa] fait |tr[èe]s |bien )?(?:bon(?:ne)?|ok|parfait|bien|passe|dans les r[èe]gles)\s+(?:pour|niveau|c[ôo]t[ée]|au niveau de) l['’][âa]ge/giu,
    (_m, a: string) => `${a}${/,\s*$/.test(a) ? 'u' : 'U'}ne voiture de ${y} doit arriver en Algérie avant ses 3 ans (le mois de la 1re immatriculation compte)`);
}

export async function serviceInfo(text: string): Promise<string> {
  const topics = topicsOf(text).filter(t => t !== 'location').slice(0, 2);
  const parts = await Promise.all(topics.map(async t => {
    const [p, l] = await Promise.all([page(PAGE[t]!), online(t, text).catch(() => '')]);
    return `DÉTAIL « ${t} » (texte exact du site, ne dis rien d'autre) :\n${p.slice(0, 4200) || '(page illisible : dis qu\'on lui confirme)'}\n${l}\nPour avancer, à savoir (UNE question à la fois, jamais ce qu'il a déjà dit) : ${ASK[t]}.`;
  }));
  const age = topics.includes('import') ? ageFact(text) : '';
  // Il parle de louer une voiture (ou d'aucun autre service) : les options qu'il demande, sur nos vraies voitures
  const opt = topics.length && !topicsOf(text).includes('location') ? '' : await import('./equip.js').then(m => m.rentalOptionFacts(text)).catch(() => '');
  return [CATALOGUE, ...parts, age, opt].filter(Boolean).join('\n\n');
}

/** 29/12 : « il me faut quels papiers ? » d'un retour définitif recevait passeport + permis, les papiers de la LOCATION. */
export const SERVICE_ONLY = `

⚠️ CE CLIENT NE LOUE PAS DE VOITURE : il parle d'un autre service. Âge, papiers, acompte, prix et assurance des CONDITIONS DE LOCATION ne le concernent pas, n'en cite aucun. Réponds avec le DÉTAIL du service ; ce qui n'y est pas écrit, « on vous confirme ce point ». Si FIK a déjà posé une question dans la discussion, ne la repose pas : réponds seulement à ce qu'il vient de dire.`;

// ── Jamais deux fois la même chose ──────────────────────────────────────────
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/https?:\S+/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(w => w.length > 1);
/** Même idée dans les mêmes mots (75 % en commun). Les phrases courtes doivent être identiques. */
export function sameSentence(a: string, b: string): boolean {
  const x = new Set(words(a)), y = new Set(words(b));
  if (!x.size || !y.size) return false;
  const both = [...x].filter(w => y.has(w)).length;
  return Math.min(x.size, y.size) < 5 ? both === x.size && x.size === y.size : both / Math.min(x.size, y.size) >= 0.75 && both / Math.max(x.size, y.size) >= 0.6;
}
export const sentences = (t: string): string[] => t.match(/[^.!?؟\n]+(?:[.!?؟]+(?=\s|$)|\.(?=\S)[^.!?؟\n]*)*[^\p{L}\p{N}\n]*|\n+/gu) ?? [t];
const HELLO = /^\s*(?:re)?(?:bonjour|bonsoir|salut|salam|oualikoum salam|hello|hi|hola|السلام عليكم|وعليكم السلام)[^\p{L}\p{N}]*(?:,?\s*(?:ici|c['’]est|hna|this is|somos)\s+(?:l['’][ée]quipe\s+(?:de\s+)?)?fik conciergerie[^\p{L}\p{N}]*)?/iu;
// 29/12 : l'acompte jamais dit était coupé avec la phrase des dates → le message commençait par « Le reste se paie… »
const ADVANCE = /acompte|advance|anticipo|تسبيق/i;
/** Retire le bonjour répété et les phrases déjà envoyées à ce client. '' = tout a déjà été dit. */
export function dropRepeats(reply: string, sent: string[], said = ''): string {
  if (!sent.length) return reply;
  const before = sent.flatMap(sentences);
  // 29/12 : « Bonjour Samir. On regarde… » devenait « Samir. On regarde… » → le prénom part avec le bonjour, et on salue si le client vient de saluer
  const hello = HELLO.exec(reply)?.[0] ?? '', after = reply.slice(hello.length);
  const name = /\p{L}[ \t]+$/u.test(hello) ? /^\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)?(?=\s*[.,!])/u.exec(after)?.[0] ?? '' : '';
  const greet = hello && HELLO.test(said) ? `${/^\s*(?:re)?([\p{L}]+(?: (?:salam|عليكم|السلام))?)/iu.exec(hello)?.[1] ?? 'Bonjour'}${name ? ` ${name}` : ''} ! ` : '';
  const body = after.slice(name.length).replace(name ? /^[\s.,!]+/ : /^\s+/, '').trim() || reply;
  const out = sentences(body).filter(s => /^\n+$/.test(s) || !before.some(b => sameSentence(s, b) && (!ADVANCE.test(s) || ADVANCE.test(b)))).join('').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return out && words(out).length ? greet + out.charAt(0).toUpperCase() + out.slice(1) : '';
}
