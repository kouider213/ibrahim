// 27/12/2026 Kouider : « la meilleure pub pour promouvoir l'importation, que Dzaryx gère ça, et pendant plusieurs jours on partage des pubs ».
// 15 pubs écrites à la main (aucun cerveau) : que des choses vraies, sans prix ni numéro.
// 27/12 : « que des trucs qui marchent en Algérie, pas d'électrique » → seulement des essences de moins de 1,8 L (règle des −50 %) ; l'Audi RS6 ne sert que d'exemple de gros moteur.
// 27/12 : « de l'Europe jusqu'à Oran, pour le moment on n'importe pas de la Chine » → aucune marque ni départ chinois.
// Images : vraies vidéos et vraies photos libres de droits (Mixkit « Free », Wikimedia CC0 : sources dans pubmg/SOURCES.md) ; mix-* = plans d'ambiance Wan 2.2 (IA, dit dans la légende).
// Une par jour, fabriquée le matin par tt-daily-plan. Sans son accord global (auto), chaque pub garde ses boutons : rien ne part tout seul.
import { kvGetStrict, kvSet } from '../integrations/app-store.js';
import { localNow } from '../integrations/morning-routine.js';
import { SAME_VIDEO, printSimilarity, videoPrint, type PubPrint } from './pub-print.js';
import type { VScene, VScript } from './pub-variety.js';

const GO = 'sur fik conciergerie point com.';
// 28/12 : TikTok n'accepte que 5 hashtags
const TAGS = ['#importationvoiture', '#voiturealgerie', '#algerie', '#oran', '#fikconciergerie'];
const ad = (title: string, caption: string, scenes: VScene[], tag = ''): VScript => ({ title, caption, hashtags: tag ? [...TAGS.slice(0, 3), tag, TAGS[4]!] : TAGS, scenes });
// 27/12 « 2 vidéos : tu veux te lancer dans la location en Algérie, on propose des véhicules qui pourraient marcher ». Puis (27/12) : ces pubs doivent PROPOSER D'IMPORTER UN VÉHICULE,
// pas « on parle de ton projet ». JAMAIS « on importe ton parc » : les moins de 3 ans sont réservés aux particuliers, une fois tous les 3 ans, pas aux sociétés.
export const BUSINESS_IDS = ['import-business', 'import-parc'];
const BIZ = ['#importationvoiture', '#businessalgerie', '#algerie', '#oran', '#fikconciergerie'];
const biz = (title: string, caption: string, scenes: VScene[]): VScript => ({ title, caption, hashtags: BIZ, scenes });
const N = (t: string) => `<span class='goldgrad'>${t}</span>`;

const f = (k: string, say: string, shots: string[][], l1 = '', l2 = '', cues?: string[]): VScene => ({ k, type: 'film', say, shots, cap: true, ...(l1 ? { l1, l2 } : {}), ...(cues ? { cues } : {}) });
const fin = (fond: string, l1: string, l2: string, say: string, foot = 'Devis écrit · À ton nom · Suivi en ligne'): VScene => ({ k: 'cta', type: 'cta', l1, l2, say, foot, fond });
const ILLU = "\n📷 Photos d'illustration : dis-nous le modèle que tu veux.", IA = "\n🤖 Images d'ambiance créées avec l'IA.";
const LOC = 'Livraison aéroport · Réservation en ligne · Oran', PRO = 'Annonce · Voyageurs · Ménage · Suivi';
const tags = (...h: string[]) => h.map(x => `#${x}`);
const mk = (title: string, caption: string, hashtags: string[], scenes: VScene[]): VScript => ({ title, caption, hashtags, scenes });

export const IMPORT_ADS: Array<{ id: string; script: VScript }> = [
  { id: 'import-reve', script: ad('La voiture de tes rêves', `Elle n'est pas en Algérie ? On va la chercher en Europe. 🚢\nTu voudrais ramener laquelle ? Dis-le en commentaire 👇${ILLU}`, [
    f('v', "La voiture de tes rêves n'est pas en Algérie ?", [['', 'f_phare'], ['pas', 'f_aile']], 'LA VOITURE DE TES RÊVES', "N'EST PAS EN ALGÉRIE ?", ['pas']),
    f('c', "On la cherche en Europe, on la vérifie, et elle traverse la mer jusqu'à Oran.", [['', 'p:p2008', 'PEUGEOT 2008'], ['europe', 'p:golf8', 'GOLF 8'], ['verifie', 'p:cla', 'MERCEDES CLA'], ['traverse', 'f_quai'], ['oran', 'o:portoran', "PORT D'ORAN"]], 'ON VA', 'LA CHERCHER'),
    { k: 'd', type: 'dossier', fond: 'o:oran', title: `TOUT EST ${N('CLAIR')}`, rows: [['PAPIERS VÉRIFIÉS', 'papiers'], ['DEVIS ÉCRIT', 'devis'], ['SUIVI EN LIGNE', 'suivi']], stamp: ['À TON NOM', 'nom'], say: 'Papiers vérifiés, devis écrit, suivi en ligne. Et la voiture est à ton nom !' },
    fin('p:a3', 'TU RAMÈNES', 'LAQUELLE ?', `Tu ramènes laquelle ? Dis-le-nous ${GO}`)]) },
  { id: 'import-test', script: ad('Tu peux importer cette voiture ?', `Avant de payer une voiture à l'étranger, fais ce test. ✅\nQuatre questions et tu sais. Tu l'as déjà en tête, ta voiture ?${ILLU}`, [
    f('a', 'Tu as trouvé ta voiture en Europe ? Attends, ne paie pas tout de suite !', [['', 'p:p308'], ['attends', 'f_compteur']], 'TU AS TROUVÉ ?', 'ATTENDS !', ['attends']),
    { k: 's', type: 'site', clip: 'importok', pill: 'QUATRE QUESTIONS', title: `TU PEUX ${N("L'IMPORTER ?")}`, cap: true, say: "Réponds à quatre questions sur notre site, et tu sais si tu peux l'importer." },
    fin('p:p308', 'FAIS LE TEST', 'AVANT DE PAYER', `Fais le test avant de payer, ${GO}`)]) },
  { id: 'import-business', script: biz('Lance-toi avec le bon véhicule', `Tu veux te lancer en Algérie ? 🚗🔑 Commence par le bon véhicule : on t'accompagne pour l'importer d'Europe jusqu'à Oran.\nTu prendrais quel modèle ?${ILLU}`, [
    f('a', 'Tu veux te lancer en Algérie ? Commence par le bon véhicule !', [['', 'f_compteur'], ['algerie', 'o:oran']], 'TU VEUX TE LANCER', 'EN ALGÉRIE ?', ['algerie']),
    f('c', 'Peugeot 2008, Seat Arona, Kia Sportage : des modèles qui plaisent là-bas.', [['', 'p:p2008', 'PEUGEOT 2008'], ['arona', 'p:arona', 'SEAT ARONA'], ['kia', 'p:sportage', 'KIA SPORTAGE']]),
    f('d', "On le cherche en Europe, on le vérifie, on l'importe avec toi jusqu'à Oran.", [['', 'p:golf8', 'ON CHERCHE'], ['verifie', 'p:p308', 'ON VÉRIFIE'], ['importe', 'f_quai'], ['oran', 'o:portoran', "PORT D'ORAN"]]),
    fin('o:oran', 'IMPORTE', 'TON VÉHICULE', `Importe ton véhicule ${GO}`)]) },
  { id: 'import-vraifaux', script: ad('Vrai ou faux : importer une voiture', `Trois idées reçues sur l'importation. Tu avais bon à combien ? 👇${ILLU}`, [
    { k: 'm0', type: 'mythe', claim: 'Petit moteur, moins de douane', verdict: 'vrai', dark: false, step: '1/3', pic: 'p2008', cues: ['vrai'], say: "Un petit moteur paie moins de douane ? C'est vrai, beaucoup moins !" },
    { k: 'm1', type: 'mythe', claim: 'Une société importe à ta place', verdict: 'faux', dark: true, step: '2/3', pic: 'bmw1', cues: ['faux'], say: "Une société peut importer à ta place ? C'est faux, la voiture est à ton nom." },
    { k: 'm2', type: 'mythe', claim: 'Tu dois tout faire tout seul', verdict: 'faux', dark: false, step: '3/3', pic: 'ceed', cues: ['faux'], say: "Tu dois tout faire tout seul ? C'est faux, on t'accompagne jusqu'à Oran." },
    fin('o:portoran', 'MAINTENANT', 'TU SAIS', `Demande ton devis ${GO}`)]) },
  { id: 'import-europe', script: ad("D'Europe jusqu'à Oran", `Tu as repéré une voiture en Europe ? On vérifie tout avant que tu paies. 🔎\nTu as repéré quel modèle ?${ILLU}`, [
    f('v', "Une voiture d'Europe, sans mauvaise surprise ?", [['', 'p:sportage', 'KIA SPORTAGE'], ['mauvaise', 'p:a3', 'AUDI A3']], "UNE VOITURE D'EUROPE", 'SANS MAUVAISE SURPRISE ?', ['mauvaise']),
    { k: 'd', type: 'dossier', fond: 'p:a3', title: `ON VÉRIFIE ${N('AVANT')}`, head: 'CONTRÔLE', rows: [['LE VENDEUR', 'vendeur'], ['LE CHÂSSIS', 'chassis'], ['PHOTOS ET VIDÉO', 'photos']], stamp: ['VÉRIFIÉ', 'paies'], say: 'On vérifie le vendeur, le châssis, les photos. Tout ça avant que tu paies !' },
    f('m', "Ensuite elle prend le bateau, et tu la suis jusqu'à Oran.", [['', 'f_quai'], ['suis', 'o:portoran']], "DE L'EUROPE", "JUSQU'À ORAN"),
    fin('p:p3008', 'TON MODÈLE', "C'EST QUOI ?", `Dis-nous ton modèle ${GO}`)]) },
  { id: 'import-douane', script: ad('La douane, ça dépend du moteur', `Même budget, douane très différente : tout dépend du moteur. ⛽\nFais ton calcul avant de choisir. Tu prends quoi, toi : petit ou gros moteur ?${ILLU}\n📸 Peugeot 208 : Vauxford, CC BY 4.0`, [
    f('a', 'Deux voitures au même prix, mais pas du tout la même douane !', [['', 'p:p208', 'PETIT MOTEUR'], ['pas', 'p:rs6', 'GROS MOTEUR']], 'MÊME BUDGET', 'PAS LA MÊME DOUANE', ['pas']),
    { k: 'b', type: 'barres', l1: 'LA RÉDUCTION', l2: 'SUR LA DOUANE', rows: [["ESSENCE JUSQU'À 1,8 L", 'petit', 50], ['PLUS DE 1,8 L', 'gros', 20]], say: "Un petit moteur essence, c'est moins cinquante pour cent. Un gros moteur, moins vingt seulement." },
    fin('o:portoran', 'CALCULE', 'LA TIENNE', `Calcule la tienne ${GO}`)], '#douanealgerie') },
  { id: 'import-parc', script: biz('Quel véhicule importer pour ton projet ?', `Un projet en Algérie ? On t'aide à choisir le véhicule, et on t'accompagne pour l'importer d'Europe. 🚢\nCompacte, familiale ou SUV ? 👇${ILLU}`, [
    f('v', 'Tu as un projet en Algérie ? Importe le bon véhicule !', [['', 'o:oran'], ['vehicule', 'f_phare']], 'TON PROJET EN ALGÉRIE', 'QUEL VÉHICULE ?', ['vehicule']),
    f('c', 'Une compacte pour la ville ? Une familiale ? Ou un SUV pour la route ?', [['', 'p:golf8', 'LA COMPACTE : GOLF 8'], ['familiale', 'p:ceed', 'LA FAMILIALE : KIA CEED'], ['suv', 'p:p3008', 'LE SUV : PEUGEOT 3008']]),
    f('d', "On te le trouve en Europe, et on l'importe avec toi jusqu'à Oran.", [['', 'f_route'], ['importe', 'f_quai'], ['oran', 'o:portoran', "PORT D'ORAN"]], "D'EUROPE", "JUSQU'À ORAN", ['oran']),
    fin('o:oran', 'IMPORTE', 'LE TIEN', `Demande ton devis ${GO}`)]) },
  { id: 'import-retour', script: ad('Tu rentres pour de bon ?', `Avec ton certificat de changement de résidence, ta voiture essence ou hybride peut entrer sans droits de douane.\nTu connais quelqu'un qui rentre ? Envoie-lui.`, [
    f('a', 'Tu rentres vivre en Algérie pour de bon ? Alors écoute bien ça !', [['', 'f_retro'], ['algerie', 'o:oran']], 'TU RENTRES', 'POUR DE BON ?'),
    { k: 'd', type: 'dossier', fond: 'o:portoran', title: `TA VOITURE ${N('RENTRE AUSSI')}`, head: 'RETOUR DÉFINITIF', rows: [['MOINS DE 5 ANS', 'cinq'], ['SANS DROITS DE DOUANE', 'droits']], stamp: ['CCR', 'consulat'], say: 'Une voiture de moins de cinq ans peut entrer sans droits de douane, avec ton certificat du consulat.' },
    fin('o:oran', 'ON PRÉPARE', 'TON RETOUR', `On prépare ton retour avec toi, ${GO}`)], '#diaspora') },
  { id: 'import-choix', script: ad('Une seule voiture à ramener', `Une seule voiture à ramener en Algérie. Tu choisis laquelle ? 👇\nLa réponse la plus folle gagne notre respect 😄${ILLU}`, [
    f('v', 'Tu as une seule voiture à ramener en Algérie. Tu prends quoi ?', [['', 'f_parking'], ['ramener', 'f_phare']], 'UNE SEULE VOITURE', 'À RAMENER', ['ramener']),
    f('a', 'Une allemande ? Une française ? Une coréenne ? Une espagnole ? Réponds en commentaire !', [['', 'p:bmw1', '1. BMW SÉRIE 1'], ['francaise', 'p:p308', '2. PEUGEOT 308'], ['coreenne', 'p:ceed', '3. KIA CEED'], ['espagnole', 'p:arona', '4. SEAT ARONA']]),
    fin('p:cla', 'ET NOUS', 'ON LA CHERCHE', `Et nous, on la cherche. Rendez-vous ${GO}`)]) },
  // ── 6 pubs mélangées avec Wan 2.2 : importation, location, propriétaires ──
  { id: 'mix-proprio', script: mk('Ton appartement à Oran est vide ?', `Ton bien dort à Oran ? 🔑 On s'occupe de tout : annonce, voyageurs, ménage, suivi. Et si le bien n'est pas loué, tu ne nous dois rien.\nIl est dans quel quartier ?${IA}`, tags('immobilieroran', 'proprietaire', 'oran', 'algerie', 'fikconciergerie'), [
    f('a', 'Ton appartement à Oran est vide ? Il pourrait travailler pour toi.', [['', 'w_salon'], ['travailler', 'w_chambre']], 'TON APPARTEMENT', 'EST VIDE ?', ['vide']),
    { k: 'd', type: 'dossier', fond: 'w_salon', title: `ON S'OCCUPE ${N('DE TOUT')}`, head: 'PROPRIÉTAIRES', rows: [["L'ANNONCE", 'annonce'], ['LES VOYAGEURS', 'voyageurs'], ['LE MÉNAGE', 'menage']], stamp: ['PAS LOUÉ = RIEN À PAYER', 'rien'], say: "L'annonce, les voyageurs, le ménage : c'est nous. Pas loué ? Tu ne paies rien." },
    fin('w_terrasse', 'CONFIE-NOUS', 'TON BIEN', `Confie-nous ton bien ${GO}`, PRO)]) },
  { id: 'mix-import-mer', script: ad("Du port jusqu'à tes clés", `Tu choisis la voiture, on t'accompagne jusqu'au port. 🚢🔑\nTu la voudrais de quelle couleur ?${ILLU}${IA}`, [
    f('a', 'Et si ta prochaine voiture arrivait par la mer ?', [['', 'w_cargo'], ['mer', 'f_quai']], 'TA PROCHAINE VOITURE', 'ARRIVE PAR LA MER', ['mer']),
    f('b', "Tu choisis, on vérifie, et tu suis chaque étape jusqu'à Oran.", [['', 'p:golf8', 'TU CHOISIS'], ['verifie', 'p:arona', 'ON VÉRIFIE'], ['suis', 'o:portoran', "PORT D'ORAN"]]),
    fin('w_corniche', 'TU COMMENCES', 'QUAND ?', `Demande ton devis ${GO}`)]) },
  { id: 'mix-location', script: mk('Tu atterris bientôt à Oran ?', `Ta voiture t'attend à la sortie de l'aéroport d'Oran. ✈️🚗\nTu viens avec qui cette fois ?${IA}`, tags('locationvoitureoran', 'aeroportoran', 'oran', 'algerie', 'fikconciergerie'), [
    f('a', "Tu atterris bientôt à Oran ? Ne cherche plus de taxi.", [['', 'w_avion'], ['cherche', 'o:oran']], 'TU ATTERRIS', 'BIENTÔT À ORAN ?'),
    { k: 'c', type: 'cars', seq: [['citadine', 'clio5alpine', 'CLIO 5'], ['familiale', 'jogger', 'JOGGER'], ['suv', 'creta', 'CRETA']], say: 'Citadine, familiale ou SUV : ta voiture vient à toi, à l\'aéroport.' },
    fin('w_corniche', 'RÉSERVE', 'AVANT DE PARTIR', `Réserve avant de partir ${GO}`, LOC)]) },
  { id: 'mix-proprio-loin', script: mk('Tu vis loin de ton bien ?', `Tu vis à l'étranger et ton bien est à Oran ? On est sur place pour toi. 🏠\nQu'est-ce qui t'inquiète le plus quand tu es loin ?${IA}`, tags('diaspora', 'immobilieralgerie', 'oran', 'gestionlocative', 'fikconciergerie'), [
    f('a', 'Tu vis à l\'étranger, et ton bien est à Oran ?', [['', 'w_avion'], ['oran', 'o:oran']], 'TOI, TU ES LOIN', 'TON BIEN EST À ORAN ?', ['oran']),
    f('b', 'Nous, on est sur place. On accueille, on nettoie, et tu suis tout à distance.', [['', 'w_terrasse', 'ON ACCUEILLE'], ['nettoie', 'w_chambre', 'ON NETTOIE'], ['distance', 'w_salon', 'TU SUIS TOUT']], 'NOUS, ON EST', 'SUR PLACE'),
    fin('o:oran', 'ON EN', 'DISCUTE ?', `Parle-nous de ton bien ${GO}`, PRO)]) },
  { id: 'mix-import-golf', script: ad('Elle te plaît ? On la ramène', `Tu l'as vue en Europe et tu y penses encore ? 👀\nDis-nous le modèle, on regarde si elle peut rentrer.${ILLU}${IA}`, [
    f('a', 'Tu l\'as vue en Europe, et tu y penses encore ?', [['', 'w_golf'], ['penses', 'f_phare']], "TU L'AS VUE", 'TU Y PENSES ENCORE ?', ['penses']),
    f('b', 'Envoie-nous l\'annonce : on vérifie si elle peut rentrer en Algérie.', [['', 'p:golf8', "L'ANNONCE"], ['verifie', 'p:p3008', 'ON VÉRIFIE'], ['rentrer', 'w_cargo', 'ELLE RENTRE']]),
    fin('w_corniche', 'ENVOIE', "L'ANNONCE", `Envoie-la ${GO}`)]) },
  { id: 'mix-tout', script: mk('Une seule adresse à Oran', `Louer, importer, faire gérer ton bien : une seule équipe à Oran. 🔑\nTu as besoin de quoi en premier ?${IA}`, tags('oran', 'algerie', 'locationvoiture', 'importationvoiture', 'fikconciergerie'), [
    f('a', 'Une voiture, un import, un appartement à Oran ?', [['', 'w_corniche', 'LOUER'], ['import', 'w_cargo', 'IMPORTER'], ['appartement', 'w_salon', 'FAIRE GÉRER']], 'TON PROJET', 'À ORAN'),
    f('b', 'Une seule équipe, sur place, qui suit ton dossier du début à la fin.', [['', 'o:oran'], ['dossier', 'o:portoran']], 'UNE SEULE', 'ÉQUIPE'),
    fin('w_corniche', 'TU AS BESOIN', 'DE QUOI ?', `Dis-nous tout ${GO}`, 'Location · Importation · Gestion de biens')]) },
];
export const IMPORT_IDS = IMPORT_ADS.map(a => a.id);
export const importScript = (id: string): VScript | null => { const a = IMPORT_ADS.find(x => x.id === id); return a ? structuredClone(a.script) : null; };

// Le drapeau et le lieu sur chaque scène (sauf l'écran du site, déjà chargé en haut) : on importe EN ALGÉRIE, ça doit se voir tout de suite.
for (const a of IMPORT_ADS) for (const x of a.script.scenes) if (x.type !== 'site') x['dz'] = a.id === 'import-reve' || a.id.startsWith('mix-import') ? "DIRECTION L'ALGÉRIE" : 'ORAN · ALGÉRIE';
// La vraie photo du port d'Oran demande un crédit dans la légende.
for (const a of IMPORT_ADS) if (JSON.stringify(a.script.scenes).includes('o:portoran')) a.script.caption += "\n📸 Port d'Oran : Bernard Gagnon, CC BY 4.0";

// 28/12 : 86 % de nos vues viennent de la RECHERCHE TikTok → la description commence par ce que les gens tapent.
// Débuts tous différents : findOnTiktok reconnaît une pub en ligne à ses 45 premiers caractères.
const SEARCH: Record<string, string> = {
  'import-reve': "Ramener une voiture d'Europe en Algérie 🇩🇿",
  'import-test': "Voiture de moins de 3 ans en Algérie : tu peux l'importer ? 🇩🇿",
  'import-business': 'Importer un véhicule pour travailler en Algérie 🇩🇿',
  'import-vraifaux': 'Importation voiture Algérie : vrai ou faux ? 🇩🇿',
  'import-europe': "Acheter une voiture en Europe pour l'Algérie 🇩🇿",
  'import-douane': 'Douane voiture Algérie : petit ou gros moteur ? 🇩🇿',
  'import-parc': 'Quel véhicule importer en Algérie pour ton projet ? 🇩🇿',
  'import-retour': 'Retour définitif en Algérie avec ta voiture 🇩🇿',
  'import-choix': 'Quelle voiture importer en Algérie ? 🇩🇿',
  'mix-proprio': 'Faire louer son appartement à Oran 🇩🇿',
  'mix-import-mer': 'Importer une voiture en Algérie par bateau 🇩🇿',
  'mix-location': 'Location voiture Oran aéroport sans caution 🇩🇿',
  'mix-proprio-loin': "Gestion d'appartement à Oran depuis l'étranger 🇩🇿",
  'mix-import-golf': "Importer une voiture d'Europe vers Oran 🇩🇿",
  'mix-tout': 'Location voiture Oran, importation et conciergerie 🇩🇿',
};
for (const a of IMPORT_ADS) a.script.caption = `${SEARCH[a.id]}\n${a.script.caption}`;

/** 27/12 : une LETTRE par pub, pour qu'il sache laquelle il a déjà enregistrée. */
export const adLetter = (id: string): string => { const i = IMPORT_IDS.indexOf(id); return i < 0 ? '' : String.fromCharCode(65 + i); };

// ── La campagne ──
export interface Campaign { on: boolean; start: string; auto: boolean; last?: string; done: Array<{ d: string; id: string }> }
const K = 'pub:campagne:import';
export async function getCampaign(): Promise<Campaign | null> { const v = await kvGetStrict(K); return v ? JSON.parse(v) as Campaign : null; }
const save = (c: Campaign) => kvSet(K, JSON.stringify(c));
/** Première pub pas encore faite ni reçue avec sa musique. */
export const nextAd = (c: Campaign): string | null => IMPORT_IDS.find(id => !c.done.some(d => d.id === id)) ?? null;
/** La pub importation du jour, ou null : campagne arrêtée, finie, ou déjà faite aujourd'hui. */
export function dueAd(c: Campaign | null, today: string): string | null { return !c?.on || c.last === today ? null : nextAd(c); }
export function advance(c: Campaign, today: string, id = nextAd(c)): Campaign {
  const done = id && !c.done.some(d => d.id === id) ? [...c.done, { d: today, id }] : c.done;
  return { ...c, last: today, on: c.on && done.length < IMPORT_IDS.length, done };
}

// Ses versions avec SA musique : reconnues à l'image, la musique ne change rien. Sans ça, l'équipe TikTok leur réécrivait une légende de location.
const PRINTS = 'pub:campagne:prints';
export async function knownAd(url: string, print?: PubPrint | null): Promise<{ id: string; script: VScript } | null> {
  const all = JSON.parse((await kvGetStrict(PRINTS)) ?? '{}') as Record<string, PubPrint>;
  if (!Object.keys(all).length) return null;
  const me = print ?? await videoPrint(url); if (!me) return null;
  const best = Object.entries(all).map(([id, p]) => ({ id, s: printSimilarity(me, p) })).sort((a, b) => b.s - a.s)[0];
  const script = best && best.s >= SAME_VIDEO ? importScript(best.id) : null;
  return script ? { id: best!.id, script } : null;
}
export async function rememberAdPrint(id: string, p: PubPrint): Promise<void> {
  const all = JSON.parse((await kvGetStrict(PRINTS)) ?? '{}') as Record<string, PubPrint>; all[id] = p; await kvSet(PRINTS, JSON.stringify(all));
}
/** Il l'a renvoyée avec sa musique : la campagne ne la refabriquera pas. */
export async function markReceived(id: string): Promise<void> {
  const c = await getCampaign(), today = localNow().date; await save({ ...advance(c ?? { on: false, start: today, auto: false, done: [] }, today, id), last: c?.last });
}

/** Lance la pub du jour. true = elle est en fabrication. Un échec ne consomme pas la pub : elle repassera. */
export async function runCampaignDay(make?: (id: string) => Promise<string>): Promise<{ started: boolean; text: string } | null> {
  const c = await getCampaign(), today = localNow().date, id = dueAd(c, today); if (!c || !id) return null;
  const text = await (make ?? (async x => (await import('./pub-mg.js')).createMgPub({ pub_format: x })))(id);
  if (!text.startsWith('🎬')) return { started: false, text };
  await save(advance(c, today));
  return { started: true, text: `🚢 Campagne, pub ${adLetter(id)} (${c.done.length + 1} sur ${IMPORT_IDS.length}).\n${text}` };
}
/** La campagne publie-t-elle toute seule cette pub ? Seulement s'il l'a dit clairement. */
export async function autoPublish(format: string): Promise<boolean> { return IMPORT_IDS.includes(format) && (await getCampaign().catch(() => null))?.auto === true; }

export type CampAsk = 'lance' | 'stop' | 'auto' | 'manuel' | 'etat';
/** « lance la campagne importation », « où en est la campagne », « publie la campagne toute seule »… (texte déjà normalisé, sans accent). */
export function campAsk(t: string): CampAsk | null {
  if (!/\bcampagne\b/.test(t) || t.length > 80 || /whatsapp|mail|prospect|client|google/.test(t)) return null;
  if (/^(?:arrete|stop|stoppe|annule|coupe)\b/.test(t)) return 'stop';
  if (/demande[- ]moi (?:avant|a chaque)|avec mon accord|plus toute seule/.test(t)) return 'manuel';
  if (/^(?:publie|poste|partage)\b.*\b(?:toute seule|tout seul|automatiquement|sans me demander)$/.test(t)) return 'auto';
  if (/^(?:lance|relance|demarre|reprends|commence|continue)\b/.test(t)) return 'lance';
  if (/^(?:ou en est|c'est quoi|montre|etat de|quel est l'etat de)\b/.test(t)) return 'etat';
  return null;
}
export async function campaignTool(what: CampAsk): Promise<string> {
  const c = await getCampaign(), n = IMPORT_IDS.length, title = (id: string | null) => IMPORT_ADS.find(a => a.id === id)?.script.title ?? '';
  if (what === 'stop') { if (!c?.on) return 'La campagne est déjà arrêtée.'; await save({ ...c, on: false }); return '🛑 Campagne importation arrêtée. Les pubs déjà programmées restent programmées : dis « enlève la pub » si tu veux en retirer une.'; }
  if (what === 'auto' || what === 'manuel') {
    if (!c?.on) return "La campagne n'est pas lancée. Dis « lance la campagne importation » d'abord.";
    await save({ ...c, auto: what === 'auto' });
    return what === 'auto' ? '✅ Compris : chaque pub de la campagne importation sera publiée toute seule à la meilleure heure. Je te l\'envoie avant, avec un bouton pour la bloquer.' : '✅ Compris : je te demande avant chaque pub de la campagne.';
  }
  if (what === 'lance') {
    if (c?.on) return `La campagne est déjà en route : ${c.done.length} pub${c.done.length > 1 ? 's' : ''} sur ${n}. La prochaine : ${adLetter(nextAd(c) ?? '')} « ${title(nextAd(c))} ».`;
    const again = !c || c.done.length >= n, x: Campaign = again ? { on: true, start: localNow().date, auto: c?.auto ?? false, done: [] } : { ...c, on: true };
    await save(x); const r = await runCampaignDay();
    return `🚢 Campagne lancée : ${n - x.done.length} pubs, une par jour. ${x.auto ? 'Elles partent toutes seules à la meilleure heure.' : 'Je te demande avant chaque publication.'}${r ? `\n${r.started ? r.text : `La première attend un peu : ${r.text.replace(/^[❌⏳]\s*/u, '')}`}` : '\nLa prochaine arrive demain matin.'}`;
  }
  if (!c) return 'Aucune campagne importation pour l\'instant. Dis « lance la campagne importation ».';
  return `🚢 Campagne ${c.on ? 'en cours' : c.done.length >= n ? 'terminée' : 'arrêtée'} : ${c.done.length} pub${c.done.length > 1 ? 's' : ''} sur ${n}.\n${IMPORT_ADS.map(a => `${c.done.some(d => d.id === a.id) ? '✅' : a.id === nextAd(c) && c.on ? '⏭️' : '▫️'} ${adLetter(a.id)} · ${a.script.title}`).join('\n')}\n${c.auto ? 'Publication toute seule à la meilleure heure.' : 'Je te demande avant chaque publication.'}`;
}
