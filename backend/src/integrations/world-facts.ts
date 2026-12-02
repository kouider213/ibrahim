/**
 * 06/11 — FAITS DU MONDE faits par le CODE. La règle du prompt (« web_search d'abord ») était suivie une fois sur deux par les
 * cerveaux gratuits (banc : banques belges → aucune recherche, grève → recherche « novembre 2024 », devises → pas de source).
 * Pour une question d'actu / loi / économie, le code cherche lui-même AVANT le cerveau et lui pose les résultats à côté de la question.
 */
import { multiProviderWebSearch } from './web-search-provider.js';

const WORLD = /\b(actu|actualit|news|info(s)? du jour|gr[eè]ve|loi\b|lois\b|d[ée]cret|douane|devise|inflation|[ée]conomi|banque|bancaire|crise|r[ée]cession|dette|guerre|conflit|[ée]lection|pr[ée]sident|gouvernement|ministre|p[ée]trole|carburant|essence|gasoil|bourse|crypto|bitcoin|hack|pirat|cyber|[ée]pid[ée]mie|virus|vaccin|visa|imp[ôo]t|taxe|tva|smic|retraite|ch[ôo]mage|sanction|nouvelle r[èe]gle|interdit|autoris[ée])/i;
const ASK = /\?|est.?ce|c'?est quoi|combien|peu(t|vent)|quel|quand|pourquoi|comment|\bsi\b|vrai|il y a|y a.?t.?il|dis.?moi|explique/i;
// business / perso → la base ou ses outils, jamais internet ; taux Square et or ont leurs propres outils
const OWN = /r[ée]sa\b|r[ée]serv|location|loue|client|flotte|fik|caisse|b[ée]n[ée]fice|mes finances|mon salaire|ma s[ée]ance|calorie|square|\bor\b|gold|liber|m[ée]dica|vol\b|billet d'avion|air alg[ée]rie/i;

/** Ses mots à lui, sans les blocs [Notifications…] / [Contexte…] ajoutés par le code (02/12 : la requête internet partait avec ces blocs). */
const ownWords = (raw: string) => raw.replace(/\[[^\]]*\]/g, ' ').replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim();

export function isWorldQuestion(msg: string): boolean {
  const m = ownWords(msg);
  return m.length >= 12 && m.length <= 600 && WORLD.test(m) && ASK.test(m) && !OWN.test(m);
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Consigne + résultats à mettre à côté de la question, ou '' si ce n'est pas une question du monde. */
export async function worldFactsHint(msg: string): Promise<string> {
  if (!isWorldQuestion(msg)) return knowledgeHint(msg);
  const now = new Date();
  const today = now.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
  const query = `${ownWords(msg).slice(0, 200)} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const r = await Promise.race([
    multiProviderWebSearch(query, 'world-facts').catch(() => null),
    new Promise<null>(res => setTimeout(() => res(null), 9000)),
  ]);
  const found = r && r.results_count > 0 && !/^NO_DATA/.test(r.text);
  const rules = `Nous sommes le ${today}. Question sur le monde (actu / loi / économie) : réponds à partir des RÉSULTATS ci-dessous, pas de ta mémoire. `
    + `Donne le PAYS, la DATE et la SOURCE (nom du site) de chaque fait. Une info d'un autre pays ou ancienne : dis-le clairement, ne la présente pas comme nouvelle ni comme algérienne/belge. `
    + `Sépare « ce qui est sûr (source) » de « mon avis ». N'invente aucun chiffre, date, numéro de téléphone ni événement passé absent des résultats. `
    + `Tu peux relancer web_search avec une meilleure requête (année ${now.getFullYear()}) si les résultats ne répondent pas.`;
  if (!found) return `${rules}\nRÉSULTATS : aucun (recherche vide). Si web_search ne trouve rien non plus : dis « je n'ai pas de source sûre » et ne donne que des principes généraux, sans chiffres ni dates inventés.`;
  return `${rules}\nRÉSULTATS RECHERCHE INTERNET (faite par le code, ${r!.source}) :\n${r!.text.slice(0, 3500)}`;
}

// 02/12 Kouider : « je veux qu'il puisse répondre à toute question de n'importe quoi avec des vraies recherches, avec aussi toutes
// les infos qu'il a sur moi ». La recherche du code ne partait que pour l'actu/loi/économie ; une question de sport
// a eu une réponse de mémoire avec « Sources : Healthline, Journal of Nutrition » inventées. Maintenant toute question ouverte ou
// de connaissance (santé, sport, nutrition, culture, technique, démarches, achats…) a une vraie recherche à côté de son dossier.
const KNOW = /\bc'?est quoi\b|\bqu'est.?ce\b|\bpourquoi\b|\bcomment\b|\bexplique|\bquel(?:le)?s? (?:est|sont|serait)\b|\bdiff[ée]rence\b|\bcombien (?:co[ûu]te|de temps|de calories|de prot)|\bque (?:dois|devrais)-je\b|\bje dois faire quoi\b|\bje devrais\b|\bconseil|\banalys|\bmeilleur|\best.?ce (?:que|qu)\b|\bvaut.?il\b|\bc'est (?:bien|bon|mauvais|dangereux|normal)\b/i;
// sa vie privée et ses chiffres à lui → ses outils / sa base, jamais une requête internet
const PRIVATE = /\bfik\b|r[ée]sa\b|r[ée]serv|\bclients?\b|flotte|caisse|b[ée]n[ée]fice|mes gains|mon argent|mes finances|mon salaire|\bsnus\b|\bstock\b|square|\bor\b|gold|liber|m[ée]dica|injection|\bdose|traitement|associ|mon fils|ma femme|agenda|rappel|rdv\b|rendez|note[rz]? |envoie|appelle|publie|\bvol\b|billet d'avion|air alg[ée]rie|mot de passe|mon code\b/i;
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
