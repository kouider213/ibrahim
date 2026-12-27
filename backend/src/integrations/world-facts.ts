/**
 * 06/11 — FAITS DU MONDE faits par le CODE. La règle du prompt (« web_search d'abord ») était suivie une fois sur deux par les
 * cerveaux gratuits (banc : banques belges → aucune recherche, grève → recherche « novembre 2024 », devises → pas de source).
 * Pour une question d'actu / loi / économie, le code cherche lui-même AVANT le cerveau et lui pose les résultats à côté de la question.
 */
import { multiProviderWebSearch } from './web-search-provider.js';
import { stripCtx } from './strip-ctx.js';

const WORLD = /\b(actu|actualit|news|info(s)? du jour|gr[eè]ve|loi\b|lois\b|d[ée]cret|douane|devise|inflation|[ée]conomi|banque|bancaire|crise|r[ée]cession|dette|guerre|conflit|[ée]lection|pr[ée]sident|gouvernement|ministre|p[ée]trole|carburant|essence|gasoil|bourse|crypto|bitcoin|hack|pirat|cyber|[ée]pid[ée]mie|virus|vaccin|visa|imp[ôo]t|taxe|tva|smic|retraite|ch[ôo]mage|sanction|nouvelle r[èe]gle|interdit|autoris[ée])/i;
const ASK = /\?|est.?ce|c'?est quoi|combien|peu(t|vent)|quel|quand|pourquoi|comment|\bsi\b|vrai|il y a|y a.?t.?il|dis.?moi|explique/i;
// business / perso → la base ou ses outils, jamais internet ; taux Square et or ont leurs propres outils
const OWN = /r[ée]sa\b|r[ée]serv|location|loue|client|flotte|fik|caisse|b[ée]n[ée]fice|mes finances|mon salaire|ma s[ée]ance|calorie|square|\bor\b|gold|liber|m[ée]dica|vol\b|billet d'avion|air alg[ée]rie/i;

// 27/12 : « mon patron peut m'obliger à travailler le dimanche ? » → réponse de mémoire, sans source. Question de droit = recherche, dans le bon pays.
const LEGAL = /\b(?:ai-je|j'ai|t'as|tu as|on a|a|ont|avoir|as) (?:pas )?(?:le |un |du )?droit\b|\b(?:mes|les) droits\b|\b(?:il)?l[ée]gal(?:e|ement)?\b|\bpeu(?:t|vent)[- ](?:il |elle |ils |on )?(?:me |m'|nous )(?:oblig|forc|vir|licenci|refus|sanction|retir|suppr|impos|interdi|chang|retenir|baiss)|\b(?:suis|est|on est)[- ]?(?:je |il |on )?(?:vraiment )?oblig[ée]e?s?\b|\bpr[ée]avis\b|\blicenci|\bcontrat de travail\b|\bheures? sup\w*.{0,30}(?:pay|major|oblig)|\bjours? f[ée]ri[ée]s?\b.{0,40}(?:pay|travail|oblig)|\bcong[ée]s? (?:pay|maladie|parental|paternit)|\bcertificat m[ée]dical\b|\bprud'?hom|\bpermis de travail\b/i;
const COUNTRY = /belg|bruxelles|france|fran[çc]ais|alg[ée]r|oran\b|espagn|maroc|tunis|europ/i;
export function isLegalQuestion(msg: string): boolean {
  const m = ownWords(msg);
  return m.length >= 12 && m.length <= 600 && LEGAL.test(m) && ASK.test(m) && !/liber|m[ée]dica(?!l)|air alg[ée]rie|\bvol\b/i.test(m);
}

/** Ses mots à lui, sans les blocs [Notifications…] / [Contexte…] ajoutés par le code (02/12 : la requête internet partait avec ces blocs). */
const ownWords = (raw: string) => stripCtx(raw).replace(/\[[^\]]*\]/g, ' ').replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim();

/** 14/12 : « Non je parle d'eux <lien recherche Google> » → comptes Instagram / TikTok inventés. Ce qu'il a cherché = le q= du lien ;
 *  « tu connais X à Oran ? » = une entreprise précise → le code cherche avant de répondre. */
export function namedSearch(msg: string): string {
  const m = stripCtx(msg);
  const g = m.match(/https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/search|bing\.com\/search|duckduckgo\.com\/)\S*?[?&]q=([^&\s#]+)/i);
  if (g) { try { return decodeURIComponent(g[1]!.replace(/\+/g, ' ')).slice(0, 150); } catch { return ''; } }
  const k = ownWords(m).match(/\b(?:tu connais|connais[- ]tu|c'est qui|tu as entendu parler de)\s+(.{3,80}?)\s*\??$/i);
  return k && !/ma femme|mon (?:fils|p[èe]re|fr[èe]re)|ma (?:m[èe]re|s[œo]e?ur)|houari|\bclients?\b|ibrahim|fatima/i.test(k[1]!) ? k[1]! : '';
}

export function isWorldQuestion(msg: string): boolean {
  const m = ownWords(msg);
  return m.length >= 12 && m.length <= 600 && WORLD.test(m) && ASK.test(m) && !OWN.test(m);
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Consigne + résultats à mettre à côté de la question, ou '' si ce n'est pas une question du monde. */
export async function worldFactsHint(msg: string): Promise<string> {
  const named = namedSearch(msg);
  if (named) {
    const rs = await Promise.all([named, `${named} avis contact instagram facebook`].map(q => Promise.race([multiProviderWebSearch(q, 'named').catch(() => null), new Promise<null>(res => setTimeout(() => res(null), 9000))])));
    const txt = rs.filter(r => r && r.results_count > 0 && !/^NO_DATA/.test(r.text)).map(r => r!.text.slice(0, 2200)).join('\n---\n');
    return `Il parle de « ${named} ». Ne décris cette personne / entreprise QU'AVEC les résultats ci-dessous : aucun compte Instagram / TikTok, numéro, adresse, prix ou service absent des résultats. `
      + 'Si les résultats parlent d\'une AUTRE entreprise au nom proche, dis-le au lieu de la présenter comme la bonne.\n'
      + (txt ? `RÉSULTATS RECHERCHE INTERNET (faite par le code) :\n${txt}` : 'RÉSULTATS : aucun → dis « je n\'ai rien trouvé de sûr sur eux » et propose d\'ouvrir le navigateur pour chercher.');
  }
  if (isShoppingRequest(msg)) return shoppingHint(msg);
  const legal = isLegalQuestion(msg);
  if (!legal && !isWorldQuestion(msg)) return knowledgeHint(msg);
  const now = new Date();
  const today = now.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
  // sans pays dit : son travail et sa maison = droit belge ; la location de voitures = droit algérien
  const land = legal && !COUNTRY.test(ownWords(msg)) ? (/\bfik\b|clients?\b|louer|location de voiture/i.test(msg) ? 'Algérie' : 'Belgique') : '';
  const query = legal ? `${ownWords(msg).slice(0, 200)} loi règle ${land} ${now.getFullYear()}` : `${ownWords(msg).slice(0, 200)} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const r = await Promise.race([
    multiProviderWebSearch(query, 'world-facts').catch(() => null),
    new Promise<null>(res => setTimeout(() => res(null), 9000)),
  ]);
  const found = r && r.results_count > 0 && !/^NO_DATA/.test(r.text);
  const rules = `Nous sommes le ${today}. Question sur le monde (actu / loi / économie) : réponds à partir des RÉSULTATS ci-dessous, pas de ta mémoire. `
    + `Donne le PAYS, la DATE et la SOURCE (nom du site) de chaque fait. Une info d'un autre pays ou ancienne : dis-le clairement, ne la présente pas comme nouvelle ni comme algérienne/belge. `
    + `Sépare « ce qui est sûr (source) » de « mon avis ». N'invente aucun chiffre, date, numéro de téléphone ni événement passé absent des résultats. `
    + (legal ? `QUESTION DE DROIT${land ? ` (pays retenu : ${land})` : ''} : commence par la réponse en une phrase (oui / non / ça dépend de quoi), puis les conditions, puis la source. Dis le pays. Si les résultats ne répondent pas, dis-le et indique qui peut confirmer (syndicat, inspection du travail, notaire, avocat) ; jamais une règle de mémoire donnée comme sûre. ` : '')
    + `Tu peux relancer web_search avec une meilleure requête (année ${now.getFullYear()}) si les résultats ne répondent pas.`;
  if (!found) return `${rules}\nRÉSULTATS : aucun (recherche vide). Si web_search ne trouve rien non plus : dis « je n'ai pas de source sûre » et ne donne que des principes généraux, sans chiffres ni dates inventés.`;
  return `${rules}\nRÉSULTATS RECHERCHE INTERNET (faite par le code, ${r!.source}) :\n${r!.text.slice(0, 3500)}`;
}

// 02/12 Kouider : « je veux qu'il puisse répondre à toute question de n'importe quoi avec des vraies recherches, avec aussi toutes
// les infos qu'il a sur moi ». La recherche du code ne partait que pour l'actu/loi/économie ; une question de sport
// a eu une réponse de mémoire avec « Sources : Healthline, Journal of Nutrition » inventées. Maintenant toute question ouverte ou
// de connaissance (santé, sport, nutrition, culture, technique, démarches, achats…) a une vraie recherche à côté de son dossier.
const KNOW = /\bc'?est quoi\b|\bqu'est.?ce\b|\bpourquoi\b|\bcomment\b|\bexplique|\bquel(?:le)?s? (?:est|sont|serait)\b|\bdiff[ée]rence\b|\bcombien (?:co[ûu]te|de temps|de calories|de prot)|\bque (?:dois|devrais)-je\b|\bje dois faire quoi\b|\bje devrais\b|\bconseil|\banalys|\bmeilleur|\best.?ce (?:que|qu)\b|\bvaut.?il\b|\bc'est (?:bien|bon|mauvais|dangereux|normal)\b/i;
// (17/12 : « ça va comment les résas ? » et « ma journée était comment ? » partaient encore sur internet)
// sa vie privée et ses chiffres à lui → ses outils / sa base, jamais une requête internet
const PRIVATE = /\bfik\b|r[ée]sas?\b|\b(?:du|mon) business\b|\bma (?:journ[ée]e|soir[ée]e)\b|r[ée]serv|\bclients?\b|flotte|caisse|b[ée]n[ée]fice|mes gains|mon argent|mes finances|mon salaire|\bsnus\b|\bstock\b|square|\bor\b|gold|liber|m[ée]dica|injection|\bdose|traitement|associ|mon fils|ma femme|agenda|rappel|rdv\b|rendez|note[rz]? |envoie|appelle|publie|\bvol\b|billet d'avion|air alg[ée]rie|mot de passe|mon code\b/i;
let kDay = '', kCount = 0;
const K_MAX = 25;   // Tavily gratuit = 1 000 / mois : 25 par jour pour ces questions, l'actu garde le reste

// 02/12 revue : « comment ça va ? », « est-ce que tu peux m'envoyer… » = bavardage / ordre → pas de recherche ni de réponse « ChatGPT »
const SMALLTALK = /\bcomment (?:ça|ca|tu) va|\bcomment vas|\bcomment tu t'appelles|\bça va\b.{0,12}$|\btu fais quoi\b|\bt'es o[uù]\b/i;
const ORDER = /\b(?:tu peux|peux-tu|tu pourrais|pourrais-tu|envoie|envoyer|mets|mettre|ajoute|supprime|annule|programme|r[ée]serve|appelle|rappelle|note|enregistre|ouvre|lance|publie)\b/i;
const EXPLAIN = /\bpourquoi\b|\bexplique|\bc'?est quoi\b|\bdiff[ée]rence\b|\bqu'est.?ce que c'est\b|\bconseill|\bmeilleur/i;
export function isKnowledgeQuestion(msg: string): boolean {
  const m = ownWords(msg);
  if (SMALLTALK.test(m) || (ORDER.test(m) && !EXPLAIN.test(m))) return false;
  return m.length >= 15 && m.length <= 500 && KNOW.test(m) && !PRIVATE.test(m);
}

async function knowledgeHint(msg: string): Promise<string> {
  if (!isKnowledgeQuestion(msg)) return '';
  const day = new Date().toISOString().slice(0, 10);
  if (kDay !== day) { kDay = day; kCount = 0; }
  if (kCount >= K_MAX) return '';
  kCount++;
  const now = new Date();
  const r = await Promise.race([
    multiProviderWebSearch(`${ownWords(msg).slice(0, 200)} ${now.getFullYear()}`, 'knowledge').catch(() => null),
    new Promise<null>(res => setTimeout(() => res(null), 8000)),
  ]);
  const found = r && r.results_count > 0 && !/^NO_DATA/.test(r.text);
  const rules = 'RECHERCHE : réponds comme ChatGPT/Gemini, complètement, en mélangeant (1) ce que tu sais de LUI (dossier, FORME, montre, mémoire : ses vrais chiffres priment) et (2) les résultats internet ci-dessous pour les faits généraux. '
    + 'Si ses chiffres contredisent son ressenti, regarde les DATES des données (ex. pesées espacées) avant de le contredire. '
    + 'Cite seulement des sources qui sont DANS les résultats (nom du site) ; n\'invente JAMAIS de source, d\'étude ni de chiffre. Si les résultats ne disent rien d\'utile, réponds sans écrire de ligne « Sources ».';
  if (!found) return `${rules}\nRÉSULTATS : aucun (recherche vide) → pas de ligne « Sources ».`;
  return `${rules}\nRÉSULTATS RECHERCHE INTERNET (faite par le code, ${r!.source}) :\n${r!.text.slice(0, 3000)}`;
}

// 09/12 Kouider (lit au sol pour Ibrahim) : « cherche-moi un modèle, je veux lui acheter… » → réponse de mémoire avec des noms de
// magasins (« Vertbaudet, Tikamoon, Amazon ») mais AUCUN lien. Une demande d'achat a maintenant une vraie recherche faite par le
// code, et la réponse doit donner des produits réels avec leur lien exact (copié des résultats, jamais inventé).
// 10/12 : plus de « prendre » ni de « cherche-moi un … » (« prendre rendez-vous », « cherche un restaurant » ≠ achat)
const SHOP = /\b(?:cherche|trouve|chercher|trouver)[- ]?(?:moi|nous|lui)?\b.{0,80}\b(?:mod[eè]les?|produits?)\b|\b(?:cherche|trouve)[- ]?(?:moi|nous|lui)?\b.{0,60}\b(?:pas cher|en promo|moins cher|meilleur prix)|\bje (?:veux|voudrais|vais|compte|aimerais) (?:lui |leur |m'|me |nous |t')?(?:acheter|offrir|commander)\b|\bo[uù] (?:acheter|commander|trouver)\b|\b(?:envoie|donne)[- ]?moi (?:les |des |le )?liens?\b|\bavec (?:les |des )?liens\b|\bcompare(?:r)? (?:les )?prix\b/i;
const NOT_SHOP = /\bsnus\b|\bvelo\b|\bstock\b|r[ée]sa\b|r[ée]serv|\bclients?\b|billet d'avion|\bvols?\b|air alg[ée]rie|\bfik\b|\bflotte\b|appart|maison [àa] vendre|immobil/i;
let sDay = '', sCount = 0;
const S_MAX = 15;

export function isShoppingRequest(msg: string): boolean {
  const m = ownWords(msg);
  return m.length >= 12 && m.length <= 500 && SHOP.test(m) && !NOT_SHOP.test(m);
}

async function shoppingHint(msg: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  if (sDay !== day) { sDay = day; sCount = 0; }
  if (sCount >= S_MAX) return knowledgeHint(msg);   // 10/12 : quota d'achats atteint → recherche normale, pas rien
  sCount++;
  const words = ownWords(msg).replace(/\b(?:oui|ok|stp|svp|s'il te pla[iî]t|dzaryx|cherche[- ]?moi|trouve[- ]?moi|je (?:veux|voudrais|vais) (?:lui |leur |m'|me )?(?:acheter|offrir|commander))\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const query = `${words.slice(0, 160)} acheter prix`;
  const [a, b] = await Promise.all([query, `${words.slice(0, 160)} meilleur modèle avis`].map(q => Promise.race([
    multiProviderWebSearch(q, 'shopping').catch(() => null),
    new Promise<null>(res => setTimeout(() => res(null), 9000)),
  ])));
  const ok = (r: typeof a) => !!r && r.results_count > 0 && !/^NO_DATA/.test(r.text) && /https?:\/\//.test(r.text);
  const rules = 'DEMANDE D\'ACHAT : propose 3 à 5 produits RÉELS tirés des résultats ci-dessous. Pour CHAQUE produit : le nom, pourquoi il lui convient '
    + '(sa famille, l\'âge de l\'enfant, ce qu\'il a dit), le site, le prix SEULEMENT s\'il est écrit dans les résultats, et le LIEN EXACT copié tel quel depuis les résultats '
    + '(une ligne « 🔗 https://… » par produit). Il vit en Belgique : privilégie les sites qui livrent en Belgique ou en France. '
    + 'INTERDIT : un lien qui n\'est pas dans les résultats, un lien inventé ou « raccourci », un magasin cité sans lien, un prix inventé. '
    + 'Si les résultats n\'ont pas assez de produits, relance web_search avec une requête plus précise ; s\'il n\'y a toujours rien, dis-le simplement.';
  const parts = [a, b].filter(ok).map(r => r!.text.slice(0, 2600));
  if (!parts.length) return `${rules}\nRÉSULTATS : aucun (recherche vide) → utilise web_search ; sans résultat, dis « je n'ai pas trouvé de lien sûr » au lieu de citer des magasins de mémoire.`;
  return `${rules}\nRÉSULTATS RECHERCHE INTERNET (faite par le code) :\n${parts.join('\n\n---\n\n')}`;
}
