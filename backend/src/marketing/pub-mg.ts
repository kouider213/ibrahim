// 30/11/2026 Kouider : « il doit pouvoir créer le même style de vidéo que tu viens de me créer, je dois pouvoir choisir selon
// plusieurs propositions » + « je vais leur rajouter une musique moi-même, je dois pouvoir les renvoyer à Dzaryx (Telegram ou app),
// il la partage au bon moment, ça prend la place des pubs que lui a créées » + « il me proposera 3 trucs : il crée la pub, je lui
// envoie la pub, ou pas de pub ».
//
// 1. Choix du jour (10h15, tt-daily-plan) : [🎬 3 idées au choix] [⚡ fais-la direct] [📤 je t'envoie ma pub] [🚫 pas de pub].
// 2. PUB MOTION DESIGN (style « Toute la famille », « 3 raisons », « Tout Oran ») : le cerveau écrit le script (scènes du moteur
//    pubmg/engine.html), le VPS fait voix naturelle + animation + 2 versions (avec / sans musique) → /api/call/pub-mg-done.
// 3. SA PUB à lui (sa musique) : Telegram (« ma pub », ou n'importe quelle vidéo quand il a dit « je t'envoie ma pub ») ou page
//    MONTAGE → même suite qu'une pub de Dzaryx : légende, choix publier maintenant / au meilleur moment / non, suivi des vues.
import { ORIGIN, type Cond } from '../integrations/agencies-core.js';
import { CODE_FORMATS, END, carLine, codeScript, mechText, nextLook, nextTheme, pickFormat, rankMechanics, type Look, type VCar } from './pub-variety.js';
import { IMPORT_IDS, adLetter, autoPublish, importScript, knownAd, markReceived } from './import-ads.js';
import { RESULT_ASK, rememberDuel, resultScript } from './duel-votes.js';
import { claimsNow, currentCond, pubFoot, trueAdvantages } from './pub-cond.js';
import { randomUUID } from 'crypto';
import { askJson } from '../integrations/pro-doc.js';
import { kvGet, kvSet } from '../integrations/app-store.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import type { StudioJob } from './video-studio.js';

const CONCEPTS_KEY = 'pub:mg:concepts';
const META_KEY = (id: string) => `pub:mg:meta:${id}`;
const AWAIT_KEY = 'pub:await_mine';
const MINE_KEY = 'pub:mine';

// Ce que le moteur sait animer (pubmg/engine.html). Repères (« cues ») = un mot PRÉSENT dans « say », sans accent, minuscules.
let CARS = ['alpine', 'clio4', 'cls', 'creta', 'dduster', 'f500x', 'fiat500', 'jogger', 'jumpy', 'rduster'];
let CAR_NAMES: Record<string, string> = { alpine: 'Clio 5 Alpine', clio4: 'Clio 4', cls: 'Mercedes CLS', creta: 'Hyundai Creta', dduster: 'Dacia Duster', f500x: 'Fiat 500X', fiat500: 'Fiat 500', jogger: 'Dacia Jogger (5 places)', jumpy: 'Citroën Jumpy 9 places', rduster: 'Renault Duster' };
/** Nom seul, sans « (familiale, 5 places) » : c'est lui qui s'affiche dans la vidéo. */
const carLabel = (id: string): string => (CAR_NAMES[id] ?? '').replace(/\s*\([^)]*\)/g, '');
let CAR_URLS: Record<string, string> = {};
let CAR_INFO: VCar[] = [];
// 30/11 Kouider : « il utilise souvent les mêmes voitures, il devrait changer un peu » → toute la VRAIE flotte (photos du site,
// téléchargées par le VPS au 1er usage) + rotation : les moins montrées d'abord, celles des 2 dernières pubs évitées.
const CARS_USED_KEY = 'pub:mg:cars_used';
async function loadFleetCars(): Promise<void> {
  try {
    const { fleet } = await import('./tiktok-pub.js');
    const f = await fleet();
    if (f.length < 3) return;
    const ids = f.map(c => ({ id: norm(c.name).slice(0, 24), c })).filter((x, i, a) => x.id && a.findIndex(y => y.id === x.id) === i);
    CARS = ids.map(x => x.id);
    CAR_NAMES = Object.fromEntries(ids.map(x => [x.id, `${x.c.name}${x.c.category || x.c.seats ? ` (${[x.c.category, x.c.seats ? `${x.c.seats} places` : ''].filter(Boolean).join(', ')})` : ''}`]));
    CAR_INFO = ids.map(x => ({ id: x.id, name: x.c.name, category: x.c.category, seats: x.c.seats, transmission: x.c.transmission }));
    CAR_URLS = Object.fromEntries(ids.map(x => [x.id, x.c.url]));
  } catch (e) { console.warn('[pub-mg] flotte :', e instanceof Error ? e.message : e); }
}
let freshCars: string[] = [];
async function carRotation(): Promise<string> {
  const used = JSON.parse((await kvGet(CARS_USED_KEY).catch(() => null)) ?? '[]') as Array<{ at: string; cars: string[] }>;
  const count = (id: string) => used.slice(0, 6).filter(u => u.cars.includes(id)).length;
  const last2 = new Set(used.slice(0, 2).flatMap(u => u.cars));
  const fresh = [...CARS].sort((a, b) => count(a) - count(b) || Math.random() - 0.5).filter(id => !last2.has(id));
  freshCars = fresh;
  return `VOITURES À METTRE EN AVANT CETTE FOIS (les moins montrées) : ${fresh.slice(0, 6).map(id => `${id} = ${CAR_NAMES[id]}`).join(' ; ')}.` +
    (last2.size ? `\nVoitures des 2 dernières pubs, À ÉVITER (sauf si l'idée l'exige) : ${[...last2].filter(id => CAR_NAMES[id]).map(id => CAR_NAMES[id]).join(', ')}.` : '') +
    `\nVarie aussi les voitures en fond (bg "car:<id>") : jamais la même voiture deux fois dans la pub.`;
}
async function rememberCars(s: Script): Promise<void> {
  const ids = [...new Set(s.scenes.flatMap(sc => [...((sc['seq'] as string[][] | undefined) ?? []).map(r => r[1]!), ...(String(sc['bg'] ?? '').startsWith('car:') ? [String(sc['bg']).slice(4)] : []), ...(sc['car'] ? [String(sc['car'])] : []), ...['a', 'b'].flatMap(f => Array.isArray(sc[f]) ? [String((sc[f] as unknown[])[0])] : [])]))];
  const used = JSON.parse((await kvGet(CARS_USED_KEY).catch(() => null)) ?? '[]') as Array<{ at: string; cars: string[] }>;
  used.unshift({ at: new Date().toISOString(), cars: ids });
  await kvSet(CARS_USED_KEY, JSON.stringify(used.slice(0, 12)), 120 * 86_400).catch(() => {});
}
const CLIPS = ['home', 'list', 'dates', 'form', 'poles', 'immo', 'packs', 'vente', 'importv', 'concierge', 'entreprises'];
const TYPES = ['hook', 'strike', 'logo', 'cars', 'check', 'photo', 'site', 'urg', 'poles', 'service', 'pov', 'cta'];
const FORMATS = [
  { id: 'film', name: 'Film (le style choisi par Kouider)', how: 'une petite histoire vécue, une image par phrase, un seul avantage, puis l\'appel' },
  { id: 'probleme', name: 'Problème → solution', how: 'hook choc, ce qui énerve (strike), la solution FIK (logo), les voitures, les avantages (check), le site, CTA' },
  { id: 'raisons', name: '3 raisons', how: 'hook « 3 raisons de… », raison 1/2/3 (photo, check, site avec pill RAISON n), urgence, CTA' },
  { id: 'pov', name: 'POV', how: 'hook « POV : … », étapes vécues (check icon num), logo, voitures, avantages, photo émotion, site, CTA' },
  { id: 'vitrine', name: 'Vitrine des services (comme « Tout Oran sous une clé »)', how: 'hook « Tu rentres à Oran ? On gère tout », poles (tous les services), puis UNE scène service par service (location, immobilier, packs, vente/import, entreprises), check récap, CTA' },
  { id: 'histoire', name: 'Histoire dans le téléphone (comme « Location Oran Aéroport Sans Caution »)', how: 'TOUT en scènes pov à la 1re personne (« je ») : pov lock (notification : vol dans X jours, pas de voiture), pov search (il cherche sur Google, tombe sur FIK), pov clip home, pov clip list, pov clip dates, pov clip form (il envoie), pov chat (WhatsApp : demande → « on vérifie et on revient vers vous » → « C\'est confirmé ✅ »), photo d\'une voiture, CTA' },
  { id: 'question', name: 'Question de client sur WhatsApp', how: 'hook = la vraie question d\'un client, pov chat (le client pose la question, FIK répond avec la condition VRAIE), 1-2 scènes check/service qui la montrent, CTA' },
  { id: 'flotte', name: 'Défilé de la flotte', how: 'hook, cars (4-6 voitures nommées dans la voix), avantages, photo, site, CTA' },
  // 27/12 : écrits par le code (pub-variety.ts) — vraies fiches, vraies conditions, aucun cerveau nécessaire
  { id: 'duel', name: 'Duel de deux voitures', how: 'deux voitures face à face, « tu prends laquelle ? », réponse en commentaire' },
  { id: 'devine', name: 'Devine la voiture', how: 'gros plan mystère, compte à rebours 3-2-1, puis la voiture se dévoile' },
  { id: 'mythe', name: 'Vrai ou faux', how: 'trois idées reçues sur la location, un tampon VRAI ou FAUX tombe à chaque fois' },
  { id: 'billet', name: 'Carte d\'embarquement', how: 'la liste du voyageur se coche… il manque la voiture' },
  { id: 'resultat', name: 'Résultat du duel', how: 'la gagnante des votes en commentaire (duel-votes.ts), seulement avec de vrais votes' },
  { id: 'mots', name: 'Mots géants', how: 'texte plein écran au rythme de la voix, sans décor, puis la voiture' },
];

/**
 * 21/12 — DURÉE. Ses chiffres TikTok : les 13 pubs du 26/11 au 13/12 font 24 à 55 s et plafonnent toutes à 600-770 vues ; ses 2 meilleures vidéos font
 * 11 s (97 612 vues) et 18 s (71 047). Or la consigne demandait « 25 à 45 secondes » alors que l'équipe TikTok conseillait déjà du court.
 * → court par défaut (mesuré sur nos rendus : 40 mots en 5 scènes = 21,7 s ; 32 mots en 4 scènes = 16,5 s). Long seulement s'il le demande.
 */
export const SHORT_WORDS = 34;
/** Tirés au hasard quand il ne demande rien : ceux qui tiennent en 4-5 scènes (3 raisons, vitrine et histoire = plus longs, sur demande ou idée choisie). */
const SHORT_FORMATS = FORMATS.filter(f => !['raisons', 'vitrine', 'histoire', 'resultat'].includes(f.id));
const LOOK_KEY = 'pub:mg:look';
const wordsOf = (l: Array<{ say: string }>) => l.reduce((n, x) => n + x.say.split(/\s+/).filter(Boolean).length, 0);
export const wantsLong = (idea: string, format = ''): boolean => /^(vitrine|histoire)$/.test(format)
  || /\b(?:longue?s?|plus long|d[ée]taill[ée]e?|1 ?min(?:ute)?|une minute)\b/i.test(idea) || Number(/(\d{2,3})\s*(?:s|sec|secondes?)\b/i.exec(idea)?.[1] ?? 0) >= 22;
/** 4 scènes : retire des scènes du milieu (les moins utiles d'abord), jamais l'accroche, l'appel à réserver. */
export function shorten<T extends { type: string; say: string }>(scenes: T[]): T[] {
  const out = [...scenes];
  const weak = ['urg', 'site', 'logo', 'photo', 'service', 'poles', 'cars', 'strike', 'pov', 'check'];
  while (out.length > 4) {
    const mid = out.slice(1, -1).map((x, i) => ({ i: i + 1, w: weak.indexOf(x.type) })).sort((a, b) => a.w - b.w || b.i - a.i);
    out.splice(mid[0]!.i, 1);
  }
  return out;
}

const sceneGuide = (long = false) => `Chaque scène = { "k": id court unique, "type": …, "say": voix off (1 à 2 phrases courtes, parlé, naturel, tutoiement), + champs du type }.
LA VOIX DOIT JOUER : on parle à UNE personne, comme un ami qui raconte. Phrases de 4 mots ou plus (un mot seul est mal lu), une vraie question ou une exclamation par pub, contractions de l'oral (« t'as », « y a », « c'est »), aucune énumération de brochure, aucune phrase qu'on ne dirait pas à voix haute.
Types (n'utilise QUE ceux-là) :
- hook (1re scène, obligatoire) : "bg" ("seq" ou "car:<id>"), "l1" + "l2" (2 lignes écran MAJUSCULES, 1-3 mots chacune), "sub" (petite ligne MAJUSCULES), "cues": [3 mots de say].
- strike (ce qui énerve, barré) : "bg": "seq", "title" (MAJUSCULES, peut contenir <span class='gold'>MOT</span>), "rows": [["TEXTE ÉCRAN", "mot_de_say"], … 2 à 4].
- check (avantages cochés) : "bg" = "car:<id>" de préférence (la voiture s'affiche entière sous les avantages), "title", "rows" comme strike, optionnel "icon": "num" (numéros au lieu de coches), optionnel "pill" (étiquette ex. "RAISON 2").
- photo (une voiture plein écran) : "bg": "car:<id>" ou "seq", "l1", "l2", optionnel "pill", optionnel "badge": ["petit texte", "mot_de_say"], "cap": true.
- cars (défilé de voitures) : "seq": [["mot_de_say", "<id voiture>", "LIBELLÉ"], … 3 à 6], "cap": true. Chaque mot_de_say doit être DIT dans say, dans l'ordre.
- logo (logo FIK doré) : "sub" (MAJUSCULES, séparateur « · »).
- poles (grille de services) : "rows": [["LIBELLÉ", "mot_de_say", "icone"]] icônes : car, home, tag, globe, bag, key, brief, check.
- site (vidéo du vrai site fikconciergerie.com dans un téléphone) : "clip" parmi ${CLIPS.join(', ')} (home accueil, list flotte, dates calendrier, form réservation, poles/immo/packs/vente/importv/concierge/entreprises pages services), "pill", "title" (peut contenir <span class='goldgrad'>…</span>), optionnel "wa": "mot_de_say" (bulle WhatsApp), "cap": true.
- service (un service avec le vrai site dans un téléphone à droite + 2-3 puces à gauche) : "clip" (même liste que site), "pill", "title" (MAJUSCULES, peut contenir <span class='goldgrad'>…</span>), "rows": [["PUCE ≤ 18 CAR.", "mot_de_say", "icone"]] 2 à 3, "cap": true.
- pov (écran de téléphone vécu à la 1re personne, les scènes pov se suivent) : "mode" =
  · "lock" : écran verrouillé + notification. "over" (titre au-dessus, ex. "POV : <span class='gold'>TU RENTRES À ORAN</span>"), "time" ("21:47"), "date" ("lundi 15 décembre"), "napp" ("CALENDRIER"), "ntitle" ("Vol pour Oran"), "ntext" (1 ligne), "ncue" (mot de say où la notif tombe).
  · "search" : recherche Google. "query" (ce qu'il tape, en minuscules), "type0" + "type1" (mots de say : début et fin de la frappe), "rcue" (mot de say où les résultats s'affichent), "results": [["fikconciergerie.com", "titre FIK", "1 phrase vraie"], ["annonces", "titre neutre", "phrase neutre"]], "cap": true.
  · "clip" : le vrai site dans le téléphone. "clip" (home, list, dates, form…), "cap": true. Pour clip form : "tapcue" = mot de say où il appuie sur envoyer.
  · "chat" : WhatsApp avec FIK Conciergerie. "msgs": [["out" ou "in", "texte (HTML simple, <br>)", "mot_de_say où le message apparaît", "21:52"]] 2 à 4, "cap": true. Histoire de réservation : le message du client → FIK « Bien reçu ✅ On vérifie et on revient vers vous » → plus tard « <b>C'est confirmé ✅</b> ». Question de client : sa question → la réponse VRAIE de FIK (pas de « confirmé ») (chaque mot_de_say dans l'ordre où la voix le dit). Jamais « c'est dispo ». Le client n'a JAMAIS de nom.
  Une suite de scènes pov commence par "lock" ou "search" avec "over" (titre POV) ; ne mets pas un pov isolé au milieu d'autres types.
- urg (urgence, 3 tampons) : "cues": [3 mots de say].
- cta (dernière scène, obligatoire) : "l1", optionnel "l2", "foot" (avantages séparés par « · »). say finit par « fik conciergerie point com ».
Voitures (id → modèle) : ${CARS.map(c => `${c} = ${CAR_NAMES[c]}`).join(' ; ')}. Nombre de places : UNIQUEMENT celui écrit ici, jamais un autre.
Règles :
- ${long ? '6 à 9 scènes, 25 à 45 secondes de voix au total.' : `PUB COURTE (règle la plus importante) : 4 scènes, jamais plus, ${SHORT_WORDS} mots de voix AU TOTAL au maximum (12 à 18 secondes). 5 à 10 mots par scène. UNE seule idée, dite dès la 1re phrase. Si le format demande plus de scènes, garde seulement les plus fortes.`}
- Défilé (cars) : chaque voiture nommée par un mot DIFFÉRENT dans la voix (« la Clio, la Sandero, le Creta » ; pas deux fois « Clio »).
- "say" = français PARFAIT AVEC TOUS SES ACCENTS (« réserver », « cachés », « aéroport ») : c'est ce que la voix lit. Seuls les repères ("mot_de_say", "cues") s'écrivent sans accent et en minuscules (ex. "aeroport"), et chacun est un mot présent dans say de CETTE scène.
- Textes écran courts : l1, l2, sub, LIBELLÉS ≤ 18 caractères, et chaque ligne doit avoir un sens seule (jamais finir par « le », « de », « et »…) ; title ≤ 22 caractères (hors balises).
- INTERDIT : prix, promo, gratuité, « disponible », « dispo », « il reste … », « dernières places », nombre de voitures restantes, dates de dispo — on ne dit JAMAIS qu'une voiture est libre. Urgence autorisée seulement générale (« pour les fêtes, les voitures partent vite », « réserve tôt »).
- Uniquement des conditions VRAIES (liste fournie), rien d'inventé (pas de livraison gratuite, pas de « premium » non prouvé). Les galères/problèmes restent généraux et vécus (taxis, attente, valises, stress) : aucun chiffre, aucune accusation des concurrents.
- Si un client apparaît (avis, formulaire, message, POV) : il s'appelle UNIQUEMENT « Client FIK ». Jamais de prénom ni de nom (ni inventé, ni réel, ni personnage public).
- Hashtags sans année (ou l'année en cours ${new Date().getFullYear()}).
- Une pub vend des AVANTAGES : jamais les contraintes (âge minimum, documents, passeport, acompte, règles, ce qu'on ne fait pas).
- Pas d'anglais, pas d'argot, tutoiement partout (voix ET légende, jamais « vous »).`;

interface Concept { title: string; format: string; angle: string; hook: string; pitch: string; script?: Script; why?: string }
interface Scene { k: string; type: string; say: string; [f: string]: unknown }
interface Script { title: string; caption: string; hashtags: string[]; scenes: Scene[]; trans?: string; theme?: string }

async function facts(): Promise<string> {
  const [cond, growth] = await Promise.all([
    import('../integrations/night-guard.js').then(m => m.exactConditions()).catch(() => ''),
    import('./tiktok-growth.js').then(m => m.growthContext()).catch(() => ''),
  ]);
  const { pubHistory, momentOfYear, pubRefusals, refusalFact } = await import('./tiktok-pub.js');
  const refus = refusalFact(await pubRefusals().catch(() => []));
  const hist = await pubHistory().catch(() => []);
  const mo = momentOfYear();
  const news = await import('./nouveautes.js').then(async m => m.newsText(await m.recentNews())).catch(() => '');
  return [`CONDITIONS VRAIES (ne rien promettre d'autre) :\n${cond.slice(0, 2500)}`,
    news ? `\n${news} À mettre en avant si ça colle à l'idée, sans jamais inventer de détail.` : '',
    growth ? `\nCE QUI MARCHE SUR NOTRE TIKTOK :\n${growth.slice(0, 2500)}` : '',
    `\nMoment de l'année : ${mo.label} (${mo.hints.join(' ; ')})`,
    hist.length ? `\nDernières pubs (ne pas refaire le même angle/hook) : ${hist.slice(0, 8).map(h => `« ${h.title} » (${h.hook})`).join(' · ')}` : '', refus].join('\n');
}

const SYS = `Tu es la meilleure équipe pub TikTok du marché (directeur créatif, copywriter, motion designer, community manager) pour FIK Conciergerie : location de voitures à l'aéroport d'Oran, immobilier, vente et import auto, packs séjour, conciergerie ; clients = diaspora en France + Algériens. Tu réponds UNIQUEMENT en JSON valide.`;

/** Ce qui a déjà été fait + ce qui marche dehors (27/12). */
async function variety(): Promise<{ hist: string[]; themes: string[]; mech: ReturnType<typeof rankMechanics>; look: Look | null }> {
  const { pubHistory } = await import('./tiktok-pub.js');
  const [h, g, l] = await Promise.all([pubHistory().catch(() => []), import('./tiktok-growth.js').then(async m => m.seenOf(await m.getGrowth())).catch(() => []), kvGet(LOOK_KEY).catch(() => null)]);
  return { hist: h.map(x => x.angle).filter(Boolean), themes: h.map(x => (x as { theme?: string }).theme ?? '').filter(Boolean), mech: rankMechanics(g), look: l ? JSON.parse(l) as Look : null };
}
const freshInfo = (): VCar[] => [...CAR_INFO].sort((a, b) => (freshCars.includes(b.id) ? 1 : 0) - (freshCars.includes(a.id) ? 1 : 0) || freshCars.indexOf(a.id) - freshCars.indexOf(b.id));

/** Page ÉQUIPE TIKTOK : ce qui marche sur les réseaux en ce moment + les styles que Dzaryx sait faire (et quand ils ont servi). */
export async function pubStyles(): Promise<{ watch: Array<{ name: string; net: string; desc: string; plays: number; styles: string[] }>; styles: Array<{ id: string; name: string; how: string; ago: number | null }> }> {
  const v = await variety(), nm = (id: string) => FORMATS.find(f => f.id === id)?.name ?? id;
  return { watch: v.mech.slice(0, 5).map(m => ({ name: m.name, net: m.best.net, desc: m.best.desc.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 110), plays: m.best.plays, styles: m.formats.map(nm) })),
    styles: FORMATS.filter(f => CODE_FORMATS.includes(f.id)).map(f => { const i = v.hist.indexOf(f.id); return { id: f.id, name: f.name, how: f.how, ago: i < 0 ? null : i }; }) };
}

/** 3 idées de pub au choix (boutons). note = consigne de Kouider (facultative). */
export async function proposePubConcepts(note = ''): Promise<string> {
  const f = await facts();
  await loadFleetCars(); await carRotation();
  const v = await variety(), cond = (await currentCond()).cond;
  // 2 idées écrites par le code dans des formats pas vus récemment (sauf si Kouider a donné une consigne précise), le reste par l'équipe
  const coded: Concept[] = [];
  for (let i = 0; i < 6 && coded.length < (note.trim().length > 25 ? 1 : 2); i++) {
    const id = pickFormat(CODE_FORMATS.filter(x => !coded.some(c => c.format === x)), v.hist, v.mech);
    const sc = codeScript(id, freshInfo(), cond, nextLook(v.look), note), fm = FORMATS.find(x => x.id === id)!;
    if (sc && !coded.some(c => c.format === id)) coded.push({ title: sc.title, format: id, angle: fm.name, hook: String(sc.scenes[0]!.say).split(/(?<=[?.!…])\s/)[0]!, pitch: fm.how, script: sc, why: v.mech.find(m => m.formats.includes(id))?.name });
  }
  const r = await askJson<{ concepts: Concept[] }>(SYS, `${f}\n\nThème conseillé cette fois : ${nextTheme(v.themes).text}.\nFormats possibles : ${FORMATS.filter(x => !CODE_FORMATS.includes(x.id) && !v.hist.slice(0, 3).includes(x.id)).map(x => `${x.id} = ${x.name} (${x.how})`).join(' ; ')}.
${note ? `Consigne de Kouider : « ${note} »\n` : ''}Propose 3 idées de pub TRÈS DIFFÉRENTES (3 formats différents), chacune avec un potentiel viral réel.
JSON : {"concepts":[{"title":"titre court","format":"id du format","angle":"l'angle en 6 mots","hook":"la 1re phrase dite (≤ 10 mots, arrête le swipe)","pitch":"ce qu'on voit, en 1 phrase simple"}]}`, 1500).catch(() => ({ concepts: [] as Concept[] }));
  const list = [...coded, ...(r.concepts ?? []).filter(c => c?.title && c?.hook && !CODE_FORMATS.includes(c.format)).map(c => ({ ...c, script: undefined }))].slice(0, 3);
  if (!list.length) return '❌ Pas réussi à trouver des idées de pub, réessaie dans un moment.';
  await kvSet(CONCEPTS_KEY, JSON.stringify({ at: Date.now(), list }), 3 * 86_400);
  const { createDecision } = await import('../integrations/conscience.js');
  await createDecision(`🎬 ${list.length} idées de pub, ${list.length} styles différents${v.mech[0] ? `. En ce moment, ce qui fait le plus de vues : ${mechText(v.mech[0])}` : ''}. Laquelle je fabrique ?\n\n${list.map((c, i) => `${i + 1}. « ${c.title} » — ${c.pitch}\n   Elle commence par : « ${c.hook} »`).join('\n\n')}`, [
    ...list.map((c, i) => ({ label: `${i + 1}. ${c.title}`.slice(0, 60), tool: 'video_studio', input: { action: 'pub_mg', concept: i + 1 } })),
    { label: '🔄 3 autres idées', tool: 'video_studio', input: { action: 'pub_ideas' } },
  ]);
  return `🎬 Je t'ai envoyé ${list.length} idées de pub avec des boutons :\n${list.map((c, i) => `${i + 1}. « ${c.title} » — ${c.pitch}`).join('\n')}\nChoisis-en une (bouton, ou « fais la 2 ») et je la fabrique (prête en 10 min environ).`;
}

// Coupe à `max` caractères SANS laisser un petit mot pendant (« TRAVAIL LE » → bug 01/12).
const DANGLING = /^(le|la|les|l'|de|du|des|d'|un|une|et|ou|à|a|au|aux|en|on|tu|ton|ta|tes|ce|ces|pour|par|sur|avec|sans|dans|qui|que|si|ne|pas|plus|vous|nous|je|il|ils)$/i;
const clampWords = (t: string, max: number) => {
  if (t.trim().length <= max) return t.trim();
  const ws: string[] = []; for (const w of t.split(/\s+/)) { if ([...ws, w].join(' ').length > max) break; ws.push(w); }
  while (ws.length > 1 && DANGLING.test(ws[ws.length - 1]!)) ws.pop();
  return ws.join(' ') || t.slice(0, max);
};
// 26/11 règle : jamais dire qu'une voiture est disponible / qu'il en reste → scène retirée si le script le fait quand même
export const DISPO_RE = /\b(dispo(nible)?s?|il (en )?reste|derni[eè]res? (places?|voitures?)|plus que \d|reste \d|gratuit[e]?s?|promo|offert[e]?s?)\b|\d[\d\s.,]*\s?(€|euros?\b|da\b|dinars?\b)|\b(mille|cent|cents) (euros?|dinars?)\b/i;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Script sûr : types connus, scène hook en 1er et cta en dernier, repères présents dans la voix (sinon le rendu s'arrête). */
export function cleanScript(raw: Partial<Script>, cond: Cond = ORIGIN): Script {
  const seen = new Set<string>();
  let scenes = (Array.isArray(raw.scenes) ? raw.scenes : []).filter(s => s && TYPES.includes(String(s.type)) && String(s.say ?? '').trim())
    .map((s, i) => {
      let k = norm(String(s.k ?? '')) || `s${i}`; while (seen.has(k)) k += 'x'; seen.add(k);
      const say = String(s.say).trim().replace(/fik ?conciergerie\.com/gi, 'fik conciergerie point com');
      const words = say.split(/\s+/).map(norm).filter(Boolean);
      const fb = (n: number) => { const w = words.filter(x => x.length >= 4); return (w.length ? w : words)[Math.min(n, (w.length ? w : words).length - 1)] ?? 'fik'; };
      const cue = (c: unknown, n: number) => { const x = norm(String(c ?? '')); return x && words.some(w => w.includes(x)) ? x : fb(n); };
      const o: Scene = { ...s, k, say, type: String(s.type) };
      for (const f of ['l1', 'l2', 'sub', 'pill']) if (typeof o[f] === 'string') o[f] = clampWords(String(o[f]), f === 'sub' ? 34 : 24); // le rendu (.fit) rétrécit la police : 24 car. restent lisibles
      if (Array.isArray(o['cues'])) o['cues'] = (o['cues'] as unknown[]).slice(0, 3).map(cue);
      if ((o.type === 'hook' || o.type === 'urg')) { const c = (o['cues'] as string[] | undefined) ?? []; while (c.length < 3) c.push(fb(c.length)); o['cues'] = c; }
      if (Array.isArray(o['rows'])) o['rows'] = (o['rows'] as unknown[][]).filter(Array.isArray).slice(0, 6).map((r, n) => [String(r[0] ?? '').toUpperCase(), cue(r[1], n), ...(r[2] ? [String(r[2])] : [])]);
      const carCue = (c: unknown, id: string, n: number) => {   // repère raté → un mot du nom du modèle dit dans la voix (« Duster »)
        const x = norm(String(c ?? '')); if (x.length >= 3 && words.some(w => w.includes(x))) return x;
        const m = carLabel(id).split(/\s+/).map(norm).find(p => p.length >= 3 && words.some(w => w.includes(p)));
        return m ?? fb(n);
      };
      if (Array.isArray(o['seq'])) o['seq'] = (o['seq'] as unknown[][]).filter(r => Array.isArray(r) && CARS.includes(String(r[1]))).slice(0, 6).map((r, n) => [carCue(r[0], String(r[1]), n), String(r[1]), String(r[2] ?? carLabel(String(r[1]))).toUpperCase()]);
      // Deux voitures sur le même mot (« la Clio 4 … la Clio 5 ») : le moteur prend la 1re fois que le mot est dit → la 2e voiture
      // prend le mot qui suit sa propre mention (« 5 ») s'il n'a pas été dit avant ; sinon elle est retirée du défilé.
      if (Array.isArray(o['seq'])) {
        const seen = new Map<string, number>();
        o['seq'] = (o['seq'] as string[][]).filter(r => {
          const k = r[0]!; const nth = (seen.get(k) ?? 0) + 1; seen.set(k, nth);
          if (nth === 1) return true;
          const pos = words.map((w, i) => w.includes(k) ? i : -1).filter(i => i >= 0)[nth - 1];
          const next = pos !== undefined ? words[pos + 1] : undefined;
          if (!next || words.slice(0, pos! + 1).some(w => w.includes(next))) return false;
          r[0] = next; return true;
        });
      }
      if (o.type === 'cars' && !(o['seq'] as unknown[] | undefined)?.length) o.type = 'photo';
      if (Array.isArray(o['badge'])) o['badge'] = [String((o['badge'] as unknown[])[0] ?? ''), cue((o['badge'] as unknown[])[1], 0)];
      if (o['wa']) o['wa'] = cue(o['wa'], 0);
      if ((o.type === 'site' || o.type === 'service' || (o.type === 'pov' && o['mode'] === 'clip')) && !CLIPS.includes(String(o['clip']))) o['clip'] = 'home';
      if (o.type === 'service' && !(o['rows'] as unknown[] | undefined)?.length) o.type = 'site';
      if (o.type === 'service') { o['rows'] = (o['rows'] as unknown[][]).slice(0, 3); o['cap'] = true; o['maxf'] = 0.85; }
      if (o.type === 'pov') {
        const mode = String(o['mode'] ?? '');
        if (!['lock', 'search', 'clip', 'chat'].includes(mode)) o.type = 'photo';
        else {
          o['cap'] = mode !== 'lock'; o['time'] = /^\d{1,2}:\d{2}$/.test(String(o['time'] ?? '')) ? o['time'] : '21:48';
          if (typeof o['over'] === 'string') o['over'] = String(o['over']).slice(0, 80);
          if (mode === 'lock') { o['date'] = String(o['date'] ?? 'lundi 15 décembre').slice(0, 30); o['napp'] = String(o['napp'] ?? 'CALENDRIER').slice(0, 20).toUpperCase();
            o['ntitle'] = String(o['ntitle'] ?? 'Vol pour Oran').slice(0, 40); o['ntext'] = String(o['ntext'] ?? '').slice(0, 60); o['ncue'] = cue(o['ncue'], 1); o['mind'] = 3.6; }
          if (mode === 'search') {
            o['query'] = String(o['query'] ?? 'location voiture aéroport oran').toLowerCase().slice(0, 50);
            o['type0'] = cue(o['type0'], 0); o['type1'] = cue(o['type1'], 1); o['rcue'] = cue(o['rcue'], 2);
            if (words.indexOf(String(o['type1'])) <= words.indexOf(String(o['type0']))) { o['type0'] = words[0] ?? 'fik'; o['type1'] = fb(1); }
            const r = Array.isArray(o['results']) ? (o['results'] as unknown[][]).filter(Array.isArray) : [];
            o['results'] = [['fikconciergerie.com', String(r[0]?.[1] ?? `Fik Conciergerie — Location voiture Oran${cond.deposit ? '' : ' sans caution'}`).slice(0, 60), String(r[0]?.[2] ?? "Ta voiture t'attend à l'aéroport d'Oran.").slice(0, 90)],
              ['annonces', String(r[1]?.[1] ?? 'Location voiture Oran — annonces').slice(0, 60), String(r[1]?.[2] ?? 'Contactez chaque loueur pour connaître ses conditions.').slice(0, 90)]];
            o['taps'] = [[o['rcue'], 50, 27]];
          }
          if (mode === 'clip') { o['mind'] = o['clip'] === 'form' ? 6 : 4; o['taps'] = o['clip'] === 'form' ? [[cue(o['tapcue'], words.length), 83, 95]] : []; delete o['tapcue']; }
          if (mode === 'chat') {
            const ms = (Array.isArray(o['msgs']) ? o['msgs'] as unknown[][] : []).filter(m => Array.isArray(m) && m[1]).slice(0, 4)
              .map((m, n) => [m[0] === 'in' ? 'in' : 'out', String(m[1]).replace(/<(?!\/?(br|b)\b)[^>]*>/gi, '').slice(0, 160), cue(m[2], n), /^\d{1,2}:\d{2}$/.test(String(m[3] ?? '')) ? String(m[3]) : String(o['time'])]);
            const at = (c: string) => words.findIndex(w => w.includes(c));
            ms.sort((x, y) => at(x[2]!) - at(y[2]!));   // les bulles apparaissent dans l'ordre où la voix dit leur mot
            const pos = ms.map(m => at(m[2]!));   // 2 bulles sur le même mot (« confirmé » ×2) → réparties sur la phrase
            if (pos.some((p, i) => p < 0 || (i > 0 && p <= pos[i - 1]!))) {
              const idx = words.map((w, i) => (w.length >= 3 ? i : -1)).filter(i => i >= 0);
              ms.forEach((m, i) => { m[2] = words[idx[Math.min(idx.length - 1, Math.floor(i * idx.length / ms.length))] ?? 0] ?? m[2]!; });
            }
            if (!ms.length) o.type = 'photo'; else { o['msgs'] = ms; o['mind'] = 6.5; }
          }
        }
      }
      const bg = String(o['bg'] ?? '');
      if (!bg || (bg.startsWith('car:') && !CARS.includes(bg.slice(4))) || (!bg.startsWith('car:') && bg !== 'seq')) o['bg'] = 'seq';
      if (['strike', 'check', 'poles'].includes(o.type) && !(o['rows'] as unknown[] | undefined)?.length) o.type = 'photo';
      if (o.type === 'photo' && !o['l1']) o['l1'] = (say.split(/[,.:!?]/)[0] ?? '').toUpperCase().split(/\s+/).slice(0, 3).join(' ');
      return o;
    }).filter(o => !DISPO_RE.test([o.say, o['l1'], o['l2'], o['sub'], o['title'], o['foot'], JSON.stringify(o['rows'] ?? ''), JSON.stringify(o['badge'] ?? ''), o['over'], o['ntext'], o['ntitle'], o['query'], JSON.stringify(o['results'] ?? ''), JSON.stringify(o['msgs'] ?? '')].join(' ')) || o.type === 'cta')
    .map(o => o.type === 'cta' && DISPO_RE.test(`${o.say} ${o['l1'] ?? ''} ${o['l2'] ?? ''} ${o['foot'] ?? ''}`) ? { ...o, say: 'Réserve maintenant sur fik conciergerie point com.', l1: 'RÉSERVE', l2: '', foot: pubFoot(cond) } : o)
    .slice(0, 10);
  if (scenes[0]?.type !== 'hook' && scenes[0]?.type !== 'pov') {   // une histoire dans le téléphone commence par un écran pov
    const first = scenes[0];
    if (first) { first.type = 'hook'; first['l1'] = first['l1'] ?? first.say.toUpperCase().split(/\s+/).slice(0, 2).join(' '); first['l2'] = first['l2'] ?? ''; first['cues'] = first.say.split(/\s+/).map(norm).filter(w => w.length >= 3).slice(0, 3); }
  }
  if (scenes.length && scenes[scenes.length - 1]!.type !== 'cta')
    scenes.push({ k: 'cta', type: 'cta', say: 'Réserve maintenant sur fik conciergerie point com.', l1: 'RÉSERVE', foot: pubFoot(cond) });
  scenes = scenes.filter((s, i) => s.type !== 'hook' || i === 0).filter((s, i, a) => s.type !== 'cta' || i === a.length - 1);
  return { title: String(raw.title ?? 'Pub FIK').slice(0, 70), caption: String(raw.caption ?? '').slice(0, 1500),
    hashtags: (Array.isArray(raw.hashtags) ? raw.hashtags : []).map(h => `#${String(h).replace(/^#+/, '').replace(/\s+/g, '')}`).filter(h => h.length > 1 && !/20(1\d|2[0-5])/.test(h)).slice(0, 8), scenes };
}

/** Le script de la pub (scènes du moteur), validé. */
export async function writeScript(input: Record<string, unknown>): Promise<{ script: Script; concept?: Concept; fmt: (typeof FORMATS)[number]; idea: string }> {
  let concept: Concept | undefined;
  const n = Number(input['concept']);
  if (n >= 1 && n <= 3) {
    const saved = JSON.parse((await kvGet(CONCEPTS_KEY).catch(() => null)) ?? 'null') as { list: Concept[] } | null;
    concept = saved?.list?.[n - 1];
  }
  const idea = String(input['idea'] ?? '').trim();
  await loadFleetCars();
  // 01/12 : « comme Tout Oran » = vitrine ; « histoire / dans le téléphone / comme la pub sans caution » = histoire ; « question de client » = question
  const asked = String(input['pub_format'] ?? input['format'] ?? '').replace(/^(9:16|1:1|16:9)$/, '') || (/tout oran|sous une cl[ée]|tous (les|nos) services/i.test(idea) ? 'vitrine'
    : /histoire|t[ée]l[ée]phone|iphone|sans caution.{0,20}(pub|comme)|comme (la|ma) (derni[eè]re|pub)/i.test(idea) ? 'histoire'
    : /question (d.un |de )?client|whatsapp/i.test(idea) ? 'question' : '');
  const long = wantsLong(idea, asked);
  const now = await currentCond(), { cond } = now;
  const v = await variety(), look = nextLook(v.look);
  const said0 = codeFormatAsked(idea);
  // consigne libre = le cerveau écrit SON idée ; rien de demandé = format neuf, poussé par ce qui marche sur les réseaux
  // 02/01 : sans style demandé = « film », comme les pubs du calendrier ; duel, devine, billet… viennent des idées ou sur demande
  const want = asked || said0 || (concept?.format && [...CODE_FORMATS, 'histoire', 'vitrine', 'question'].includes(concept.format) ? concept.format : 'film');
  const fmt = FORMATS.find(x => x.id === want) ?? SHORT_FORMATS[0]!;
  if (CODE_FORMATS.includes(fmt.id)) {
    await carRotation();
    const ready = concept?.script && !claimsNow(JSON.stringify(concept.script), now).length ? concept.script : null;
    const sc = ready ?? codeScript(fmt.id, freshInfo(), cond, look, idea);
    if (sc) { console.log(`[pub-mg] format ${fmt.id} écrit par le code, habillage ${look.trans}/${look.end || 'nuit'}`); await kvSet(LOOK_KEY, JSON.stringify(look)).catch(() => {}); return { script: { ...sc, trans: look.trans }, concept, fmt, idea }; }
  }
  const theme = nextTheme(v.themes);
  const said = (x: Script) => claimsNow(`${x.title} ${x.caption} ${x.hashtags.join(' ')} ${JSON.stringify(x.scenes)}`, now);
  if (fmt.id === 'film') {
    const F = await import('./pub-film.js'), R = await import('../integrations/rental-rules.js'), { pubHistory } = await import('./tiktok-pub.js');
    const hist = (await pubHistory().catch(() => [])) as Array<{ hook?: string; theme?: string }>, sujet0 = concept || idea ? '' : F.filmSubject(hist.slice(0, 6).map(h => h.theme ?? ''));
    const sujet = concept ? `IDÉE CHOISIE PAR KOUIDER : « ${concept.title} » : ${concept.pitch}. 1re phrase : « ${concept.hook} ».` : idea ? `Consigne de Kouider (corrige l'orthographe, garde son sens) : « ${idea} ».` : `Sujet : ${sujet0}.`;
    const base = { facts: await facts(), vrais: trueAdvantages(cond), sujet, deja: hist.slice(0, 6).map(h => h.hook ?? '').filter(Boolean) };
    let fix = '', out: Script | null = null;
    for (let i = 0; i < 3 && !out; i++) {
      const t = F.filmText(await askJson<Record<string, unknown>>(SYS, F.filmPrompt({ ...base, fix }), 2000));
      const rental = /voiture|location|lou(?:er|e)\b|a[ée]roport|route|cl[ée]s/i.test(t.says.join(' ')) && !/import|occasion|douane|d['’]europe|vendre|appartement|ton bien/i.test(t.says.join(' '));
      const s = cleanScript({ title: t.title, caption: F.filmCaption(t.caption, { age: R.minAgeFor(), days: cond.min_days, rental }), hashtags: t.hashtags, scenes: F.filmScenes(t.says, pubFoot(cond), t.ecrans) }, cond);
      const bad = [...F.filmIssues(t.says), ...F.filmLabelIssues(t), ...said(s).map(x => `${x} n'est plus vrai`), ...(s.scenes.length < t.says.length ? ['une phrase interdite (prix, gratuit, disponible, offert)'] : [])];
      if (bad.length) { fix = `\nTA VERSION PRÉCÉDENTE ÉTAIT REFUSÉE : ${bad.join(' ; ')}. Corrige.`; console.warn('[pub-film] refusé :', bad.join(' ; ')); } else out = s;
    }
    if (out) { out.trans = look.trans; if (sujet0) out.theme = sujet0; return { script: out, concept, fmt, idea }; }
    return { script: { title: '', caption: '', hashtags: [], scenes: [] }, concept, fmt, idea };   // → « script raté, réessaie »
  }
  const write = async (fix = ''): Promise<Script> => { const raw = await askJson<Partial<Script>>(SYS, `${await facts()}
AVANTAGES À DIRE (les seuls vrais aujourd'hui) : ${trueAdvantages(cond).join(', ')}. Une ancienne pub ou un ancien chiffre qui dit autre chose n'est plus valable.${fix}

${concept ? `IDÉE CHOISIE PAR KOUIDER : « ${concept.title} » — ${concept.pitch}. Angle : ${concept.angle}. 1re phrase : « ${concept.hook} ».` : idea ? `Consigne de Kouider (corrige l'orthographe, garde son sens) : « ${idea} »` : 'Pas de consigne : choisis la pub la plus forte pour le moment.'}
${concept || idea ? '' : `Thème de cette pub : ${theme.text}.\n`}${v.mech[0] ? `Mécanique qui marche en ce moment sur les réseaux (à reprendre à notre façon, jamais le texte) : ${v.mech.slice(0, 2).map(mechText).join(' ; ')}.\n` : ''}Format : ${fmt.name} — ${fmt.how}.

${sceneGuide(long)}
${await carRotation()}

Exemple de scène check : {"k":"ben","type":"check","bg":"car:jumpy","say":"Siège bébé sur demande. Clim et chauffage. Service sept jours sur sept.","title":"POUR <span class='gold'>VOUS</span>","rows":[["SIÈGE BÉBÉ","siege"],["CLIM ET CHAUFFAGE","clim"],["SERVICE 7J/7","service"]]}

JSON : {"title":"titre court","caption":"légende TikTok (2-3 lignes, tutoiement, accroche + appel à réserver, emojis sobres, AUCUN numéro de téléphone, aucune contrainte)","hashtags":["5 à 7 hashtags sans #"],"scenes":[…]}`, 4000);
  const x = cleanScript(raw, cond); if (!long) x.scenes = shorten(x.scenes); return x; };
  let script = await write();
  let bad = said(script);
  if (bad.length) { script = await write(`\nINTERDIT, ce n'est plus vrai : ${bad.join(', ')}.`); bad = said(script); }
  if (bad.length) { console.warn('[pub-mg] conditions fausses 2 fois :', bad.join(', ')); script.scenes = []; }   // jamais une pub qui ment → « script raté, réessaie »
  console.log(`[pub-mg] script ${long ? 'long' : 'court'} : ${script.scenes.length} scènes, ${wordsOf(script.scenes)} mots`);
  const end = script.scenes[script.scenes.length - 1];
  if (end?.type === 'cta' && look.end) { end['look'] = look.end; if (!String(end['bg'] ?? '').startsWith('car:')) end['bg'] = `car:${freshCars[0] ?? CARS[0]}`; }
  script.trans = look.trans; if (!concept && !idea) script.theme = theme.id;
  await kvSet(LOOK_KEY, JSON.stringify(look)).catch(() => {});
  return { script, concept, fmt, idea };
}
/** « fais une pub devine la voiture », « un duel », « vrai ou faux »… */
export const codeFormatAsked = (t: string): string => /\bdevine/i.test(t) ? 'devine' : /\bduel\b|laquelle|\bvs\b|versus/i.test(t) ? 'duel' : /vrai (?:ou|et|\/) ?faux|mythe|id[ée]es? re[çc]ues?/i.test(t) ? 'mythe' : /carte d['’]embarquement|billet d['’]avion|\bvalises?\b.*\bpub|pub\b.*\bvalises?/i.test(t) ? 'billet' : /mots g[ée]ants|que du texte|texte g[ée]ant/i.test(t) ? 'mots' : '';

/** video_studio action=pub_mg : concept = n° d'une des 3 idées, idea = consigne libre, rien = la meilleure idée du moment. */
export async function createMgPub(input: Record<string, unknown>, actor = 'kouider',
  emit?: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>): Promise<string> {   // emit = lancement direct sur le VPS (script local)
  const { cloudEmit, isCloudPcOnline } = await import('../actions/handlers/cloudpc-relay.js');
  if (!emit && !isCloudPcOnline()) return '❌ Le serveur qui fabrique les vidéos ne répond pas en ce moment : réessaie dans quelques minutes.';
  const { listStudioJobs, registerJob, saveJob } = await import('./video-studio.js');
  const busy = (await listStudioJobs().catch(() => ({ jobs: [] as StudioJob[] }))).jobs
    .find(j => j.remote && !['done', 'error'].includes(j.status) && Date.now() - Date.parse(j.createdAt) < 45 * 60_000);
  if (busy && input['force'] !== true) return `⏳ La pub « ${busy.title} » est déjà en fabrication : je te l'envoie dès qu'elle est prête. Pour en lancer une 2e quand même, dis « fais une autre pub ».`;
  let ready: Awaited<ReturnType<typeof writeScript>> | undefined;
  if (String(input['pub_format'] ?? '') === 'resultat' || RESULT_ASK.test(String(input['idea'] ?? ''))) {   // 27/12 : la gagnante du duel
    await loadFleetCars();
    const { cond } = await currentCond(), s = await resultScript(CAR_INFO, carLine, END, pubFoot(cond));
    if (typeof s === 'string') return `🗳️ ${s}`;
    ready = { script: s, fmt: FORMATS.find(x => x.id === 'resultat')!, idea: '' };
  }
  const imp = importScript(String(input['pub_format'] ?? ''));   // 27/12 : pubs importation, écrites à la main
  if (imp) { await loadFleetCars(); ready = { script: { ...imp, trans: nextLook((await variety()).look).trans }, fmt: { id: String(input['pub_format']), name: 'Importation', how: '' } as (typeof FORMATS)[number], idea: '' }; }
  const { script, concept, fmt, idea } = ready ?? await writeScript(input);
  // 27/12 : duel, devine, billet et mots géants ont 3 scènes, exprès : « moins de 4 = raté » les bloquait tous
  if (script.scenes.length < (CODE_FORMATS.includes(fmt.id) || imp ? 2 : 4)) return '❌ Le script de la pub est raté (trop court). Réessaie (« crée la pub »).';
  const now = new Date().toISOString();
  const job: StudioJob = { id: randomUUID().slice(0, 8), planId: 'pub', title: script.title, model: 'gratuit', status: 'montage', remote: true,
    step: '🖥️ Voix + animation sur le serveur…', progress: 10, estimateUsd: 0, costUsd: 0, shotsDone: 0, shotsTotal: script.scenes.length,
    createdAt: now, updatedAt: now, actor, caption: `${script.caption}\n\n${script.hashtags.join(' ')}`.trim() };
  await registerJob(job);
  const rep = input['remplace'] as { id: string; title: string; at: string } | undefined;   // 02/01 : refait une pub du calendrier (pub-film.ts)
  if (rep?.id && rep.at) await (await import('./pub-film.js')).setReplace(job.id, rep);
  await kvSet(META_KEY(job.id), JSON.stringify({ script, concept: concept ?? null, idea, format: fmt.id }), 200 * 86_400);   // 02/01 : 7 j → une pub placée loin au calendrier n'était plus relue quand les conditions changeaient
  const payload = { id: job.id, title: script.title, cfg: { scenes: script.scenes, trans: script.trans }, cars: CAR_URLS };
  const r = await (emit ? emit(payload) : cloudEmit<{ ok: boolean; error?: string }>('cloud:pubmg', payload, 30_000))
    .catch(e => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  if (!r.ok) { Object.assign(job, { status: 'error', step: 'Échec', error: r.error }); await saveJob(job); return `❌ Pas pu lancer la fabrication : ${r.error ?? 'erreur'}.`; }
  await rememberPub(script, concept?.format ?? fmt.id);
  await rememberDuel(job.id, job.title, script.scenes).catch(() => {});
  await rememberCars(script);
  return `🎬 C'est parti : pub « ${script.title} » (style : ${fmt.name}, voix naturelle). Prête dans 10 à 15 min sur Telegram, avec les boutons pour la publier au meilleur moment.\nElle commence par : « ${script.scenes[0]!.say} »`;
}

async function rememberPub(s: Script, angle: string): Promise<void> {
  const list = JSON.parse((await kvGet('pub:history').catch(() => null)) ?? '[]') as unknown[];
  list.unshift({ at: new Date().toISOString(), title: s.title, angle, hook: s.scenes[0]?.say ?? '', cars: [], decors: [], brief: 'motion design', ...(s.theme ? { theme: s.theme } : {}) });
  await kvSet('pub:history', JSON.stringify(list.slice(0, 20)), 120 * 86_400).catch(() => {});
}

/** Retour du VPS (pubmg/make.py). */
export async function pubMgDone(b: { id?: string; ok?: boolean; url?: string; url_nm?: string; seconds?: number; error?: string; voice?: string }): Promise<void> {
  const { getStudioJob, saveJob } = await import('./video-studio.js');
  const job = b.id ? await getStudioJob(String(b.id)) : null;
  if (!job) return;
  if (!b.ok || !b.url) {
    Object.assign(job, { status: 'error', step: 'Échec', error: String(b.error ?? 'erreur').slice(0, 400) }); await saveJob(job);
    await queueTelegramMessage(`❌ La pub « ${job.title} » a raté pendant la fabrication : ${String(b.error ?? '').slice(0, 160)}\nDis « refais la pub » et je relance.`).catch(() => {});
    return;
  }
  Object.assign(job, { status: 'done', step: 'Terminé ✅', progress: 100, url: b.url }); await saveJob(job);
  const meta = JSON.parse((await kvGet(META_KEY(job.id)).catch(() => null)) ?? '{}') as Record<string, unknown>;
  await kvSet(META_KEY(job.id), JSON.stringify({ ...meta, url_nm: b.url_nm }), 200 * 86_400).catch(() => {});
  const { bestPostSlots, loadLearnedSlots, offerPubChoice } = await import('./tiktok-pub.js');
  await loadLearnedSlots().catch(() => {});
  const slots = bestPostSlots(); const prime = await (await import('./tiktok-pub.js')).planSlot('', job.id).catch(() => slots.find(s => s.prime) ?? slots[0]);   // 30/11 : 1 pub par jour
  // 02/12 Kouider : « il m'a renvoyé 2x la même pub » + « le texte est trop long » → UN seul message : la vidéo (sans musique) + les boutons.
  // Plus de vidéo en double dans le chat Dzaryx, plus de pavés (musique, pack TikTok, conseils) : la légende de l'équipe est gardée en silence.
  const sc = (meta['script'] as Script | undefined)?.scenes ?? [];
  const isImport = IMPORT_IDS.includes(String(meta['format'] ?? ''));   // légende écrite pour l'importation : l'équipe la remplacerait par des arguments de location
  const isFilm = meta['format'] === 'film';   // 02/01 : sa légende est écrite avec le film (conditions du moment + images IA signalées)
  const pack = isImport || isFilm ? null : await teamPack(`Pub animée de Dzaryx « ${job.title} ». Voix off : ${sc.map(x => x.say).join(' ').slice(0, 1500)}`);
  if (pack) { job.caption = `${pack.caption}\n\n${pack.hashtags.join(' ')}`.trim(); await saveJob(job); }
  void slots; void packText;
  if (isImport && prime && await autoPublish(String(meta['format']))) {
    const { publishPubTool } = await import('./tiktok-pub.js'), { createDecision } = await import('../integrations/conscience.js');
    const said = await publishPubTool({ job_id: job.id, at: prime.at.toISOString() });
    await createDecision(`🚢 Campagne importation : « ${job.title} ». ${said}`, [{ label: '👍 Parfait', say: 'Parfait, elle part toute seule.' }, { label: '❌ Ne pas la publier', tool: 'video_studio', input: { action: 'publish_tiktok', job_id: job.id, decline: true } }], true, b.url_nm ?? b.url);
    return;
  }
  const rep = await (await import('./pub-film.js')).replaceOf(job.id).catch(() => null);
  await offerPubChoice(job, prime, b.url_nm ?? b.url, rep ?? undefined).catch(e => console.warn('[pub-mg] choix :', e instanceof Error ? e.message : e));
}

// ── L'équipe TikTok sur chaque pub (la sienne ou celle de Dzaryx) ───────────
// 30/11 Kouider : « qu'il utilise tout ce qui est de l'équipe TikTok » → légende SEO (vraies recherches), hashtags, commentaire
// à épingler, texte de miniature, réponses types, conseils, à partir des stats réelles (growthContext) et des conditions vraies.
interface Pack { title: string; caption: string; hashtags: string[]; pinned_comment: string; cover_text: string; replies: string[]; tips: string[] }
export async function teamPack(what: string): Promise<Pack | null> {
  try {
    const [cond, growth] = await Promise.all([
      import('../integrations/night-guard.js').then(m => m.exactConditions()).catch(() => ''),
      import('./tiktok-growth.js').then(m => m.growthContext()).catch(() => ''),
    ]);
    const r = await askJson<Partial<Pack>>(`${SYS}\nRôles : Head of Social, Copywriter, SEO TikTok (75 % de nos vues viennent de la RECHERCHE), Community Manager.`, `${what}

CE QUE L'ÉQUIPE TIKTOK SAIT DE NOTRE COMPTE (stats réelles, recherches, tendances, résultats des dernières pubs) :
${growth.slice(0, 3500) || '(pas de stats)'}

CONDITIONS VRAIES (ne rien promettre d'autre, jamais de prix, jamais « disponible ») :
${cond.slice(0, 2000)}

Rends le pack de publication :
JSON : {"title":"titre court (3-6 mots)","caption":"légende 2-3 lignes, tutoiement, commence par les MOTS QUE LES GENS RECHERCHENT (ex. location voiture Oran aéroport), appel à réserver, emojis sobres, aucun numéro","hashtags":["5 à 7, mélange recherche + niche, sans année passée"],"pinned_comment":"commentaire à épingler (question qui fait répondre ou info réservation)","cover_text":"texte de miniature 2-4 mots","replies":["3 réponses types aux commentaires probables (prix ? dispo ? où ?) sans prix ni date, qui renvoient vers le site ou WhatsApp en bio"],"tips":["2 conseils concrets pour CE post (1re heure, son tendance, etc.)"]}`, 1500);
    const tags = (Array.isArray(r.hashtags) ? r.hashtags : []).map(h => `#${String(h).replace(/^#+/, '').replace(/\s+/g, '')}`).filter(h => h.length > 1 && !/20(1\d|2[0-5])/.test(h)).slice(0, 8);
    const clean = (x: unknown) => String(x ?? '').trim();
    const pack: Pack = { title: clean(r.title).slice(0, 60), caption: clean(r.caption), hashtags: tags, pinned_comment: clean(r.pinned_comment), cover_text: clean(r.cover_text),
      replies: (r.replies ?? []).map(clean).filter(Boolean).slice(0, 3), tips: (r.tips ?? []).map(clean).filter(Boolean).slice(0, 3) };
    // 30/11 : « (0 € caution, km illimité) » → le filtre prix retirait « 0 € » → « ( caution » = l'inverse. « 0 € / zéro caution » = « sans caution ».
    const zero = (x: string) => x.replace(/\b(0|z[ée]ro)\s?(€|euros?|da|dinars?)?\s*(de\s+)?(caution|d[ée]p[oô]t de garantie)/gi, 'sans caution');
    pack.caption = zero(pack.caption); pack.pinned_comment = zero(pack.pinned_comment); pack.replies = pack.replies.map(zero);
    if (DISPO_RE.test(`${pack.caption} ${pack.pinned_comment}`)) { pack.caption = pack.caption.replace(new RegExp(DISPO_RE.source, 'gi'), '').replace(/\(\s+/g, '(').replace(/\s{2,}/g, ' ').trim(); pack.pinned_comment = ''; }
    pack.replies = pack.replies.filter(x => !DISPO_RE.test(x));
    return pack.caption ? pack : null;
  } catch (e) { console.warn('[pub-mg] pack :', e instanceof Error ? e.message : e); return null; }
}
function packText(p: Pack, slots: Array<{ label: string; why: string; prime: boolean }>): string {
  const prime = slots.find(s => s.prime) ?? slots[0];
  return ['📲 PACK TIKTOK (équipe TikTok)', '',
    `✍️ Légende :\n${p.caption}\n\n${p.hashtags.join(' ')}`,
    p.cover_text ? `🖼️ Texte de miniature : « ${p.cover_text} »` : '',
    p.pinned_comment ? `📌 Commentaire à épingler : ${p.pinned_comment}` : '',
    prime ? `⏰ Meilleur moment : ${prime.label} — ${prime.why}.${slots.filter(s => s !== prime).slice(0, 2).map(s => `\n   Autre créneau : ${s.label}`).join('')}` : '',
    p.replies.length ? `💬 Réponses toutes prêtes :\n${p.replies.map(r => `• ${r}`).join('\n')}` : '',
    p.tips.length ? `🧠 Conseils pour ce post :\n${p.tips.map(t => `• ${t}`).join('\n')}` : '',
    '📈 Le lendemain je te fais le bilan des vues, et l\'équipe en tire la leçon pour les prochaines pubs.',
  ].filter(Boolean).join('\n\n');
}

// ── Sa pub à lui ─────────────────────────────────────────────────────────────

export async function pubMineWaiting(): Promise<boolean> {
  return !!(await kvGet(AWAIT_KEY).catch(() => null));
}

/** « Je t'envoie ma pub » : la prochaine vidéo qu'il envoie sur Telegram (sans rien écrire) est sa pub. */
export async function waitMyPub(jobId = '', plan = ''): Promise<string> {
  // 30/11 : « je vais t'envoyer mes pubs de la semaine » → toutes les vidéos des 18 h suivantes = ses pubs, réparties 1 par jour
  if (plan && !jobId) {
    await kvSet(AWAIT_KEY, `plan:${plan.slice(0, 60)}`, 18 * 3600);
    return `📅 OK ! Envoie-moi tes vidéos ici sur Telegram, une par une, sans rien écrire (ou avec le jour : « jeudi », « demain »…).\nJe les répartis sur la semaine, une par jour, au meilleur moment de chaque jour, avec la légende de l'équipe TikTok. Je te montre le planning à chaque vidéo.`;
  }
  let title = '';
  if (jobId) {
    const { getStudioJob } = await import('./video-studio.js');
    const j = await getStudioJob(jobId).catch(() => null);
    if (j) { title = j.title; await (await import('./tiktok-pub.js')).dropPubSlots(jobId).catch(() => {}); }
  }
  await kvSet(AWAIT_KEY, title ? `job:${jobId}` : '1', 18 * 3600);
  if (title) return `🎵 OK ! Ajoute ta musique à « ${title} » (CapCut, TikTok…), puis renvoie-moi la vidéo ici sur Telegram, sans rien écrire.\nJe la mets à la place de ma version, je lui écris la légende avec l'équipe TikTok, et je la publie moi-même au meilleur moment. Je ne publie rien avant de l'avoir reçue.`;
  return `📤 OK, j'attends ta pub. Envoie-la ici sur Telegram (pas besoin d'écrire quoi que ce soit), ou dans l'app : MONTAGE › 📤 Ma pub.\nJe lui écris la légende, et je te propose de la publier maintenant ou au meilleur moment, comme mes pubs.`;
}

export async function skipPubToday(): Promise<string> {
  await kvSet(`tt:dailyplan:${new Date().toISOString().slice(0, 10)}`, 'skip', 2 * 86_400).catch(() => {});
  await kvSet(AWAIT_KEY, '', 1).catch(() => {});
  return '👍 Pas de pub aujourd\'hui. Je te repropose demain matin.';
}

/** Vidéo de Kouider (sa musique) → pub prête : légende, remplace la pub de Dzaryx pas encore publiée, boutons publier. */
// 01/12 : il envoie 3 pubs d'un coup (album Telegram / plusieurs fichiers dans l'app) → traitées une par une,
// sinon les 3 lisaient les mêmes créneaux libres et tombaient le même jour.
let myPubChain: Promise<unknown> = Promise.resolve();
/** 02/01/2027 : pub « film » reconnue par le VPS (tgcall/mypub.py) : titre, légende, jour et texte de la vidéo déjà connus. */
export interface FilmPub { id: string; title: string; caption: string; at: string; said?: string }
export function importMyPub(url: string, note = '', describe = '', at = '', film?: FilmPub): Promise<string> {
  const run = myPubChain.then(() => importMyPubOne(url, note, describe, at, film?.title && film.caption ? film : undefined));
  myPubChain = run.catch(() => {});
  return run;
}
async function importMyPubOne(url: string, note = '', describe = '', at = '', film?: FilmPub): Promise<string> {
  // Son jour prévu, sauf s'il dit autre chose avec la vidéo ou si le jour est déjà pris (on ne déplace pas une autre pub)
  if (film && !at && Date.parse(film.at) > Date.now() + 10 * 60_000 && !/\b(maintenant|tout de suite|demain|ce soir|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\d{1,2} (?:janvier|f[ée]vrier|mars))\b/i.test(note)) {
    const { dayTaken, pubSlots } = await import('./tiktok-pub.js'); if (!dayTaken(await pubSlots(), '', film.at)) at = film.at;
  }
  const { registerJob } = await import('./video-studio.js');
  const known = film ? null : await knownAd(url).catch(e => { console.warn('[campagne] reconnaissance :', e); return null; });   // 27/12 : une pub de la campagne avec sa musique
  if (known) {   // la loi a changé depuis la vidéo : on ne publie pas une règle fausse
    const L = await import('../integrations/import-law.js'); if (L.staleAds(await L.loadLaw()).includes(known.id)) return `⛔ Je ne publie pas la pub ${adLetter(known.id)} : la loi a changé et elle dit l'ancienne règle. Prends-en une autre, celle-ci est à refaire.`;
  }
  if (known) await markReceived(known.id).catch(e => console.warn('[campagne]', e));
  const pack = known || film ? null : await teamPack(`Kouider a fait SA pub TikTok (vidéo avec sa musique) pour FIK Conciergerie.
${describe ? `Ce qu'on voit/entend dans la vidéo : ${describe.slice(0, 1500)}\n` : ''}${note ? `Ce qu'il a écrit avec : « ${note} »` : ''}`);
  let title = film?.title ?? known?.script.title ?? pack?.title ?? '', caption = film ? film.caption : known ? `${known.script.caption}\n\n${known.script.hashtags.join(' ')}` : pack ? `${pack.caption}\n\n${pack.hashtags.join(' ')}`.trim() : '';
  if (!title) title = `Ta pub du ${new Date().toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers', day: 'numeric', month: 'long' })}`;
  if (!caption) caption = '🚗 Ta voiture t\'attend à l\'aéroport d\'Oran. Réserve sur fikconciergerie.com\n\n#oran #algerie #locationvoiture #diaspora #fikconciergerie';
  const now = new Date().toISOString();
  const job: StudioJob = { id: randomUUID().slice(0, 8), planId: 'pub', title, model: 'gratuit', status: 'done', step: 'Ta pub ✅', progress: 100,
    estimateUsd: 0, costUsd: 0, shotsDone: 0, shotsTotal: 0, createdAt: now, updatedAt: now, actor: 'kouider', url, caption };
  await registerJob(job);
  if (film?.said) await kvSet(`pub:said:${job.id}`, film.said, 200 * 86_400).catch(() => {});   // relu si les conditions changent (nouveautes.ts)
  const mine = JSON.parse((await kvGet(MINE_KEY).catch(() => null)) ?? '[]') as Array<{ id: string; at: string; title: string }>;
  mine.unshift({ id: job.id, at: now, title });
  await kvSet(MINE_KEY, JSON.stringify(mine.slice(0, 30)), 180 * 86_400).catch(() => {});
  const waited = at ? '' : String((await kvGet(AWAIT_KEY).catch(() => null)) ?? '');   // date choisie dans le calendrier : rien à deviner
  const forJob = waited.startsWith('job:') ? waited.slice(4) : '';
  // 30/11 : un jour dans son message (« pour jeudi », « demain », « pour la semaine »…) ou mode « mes pubs de la semaine » → programmée directement
  const DAY_RE = /\b(demain|apr[eè]s[- ]demain|ce soir|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|semaine|programme|pr[eé]vois|planifie)/i;
  // 01/12 Kouider : « il prépare les autres pour le reste de la semaine au bon moment » → SES pubs sont toujours programmées
  // toutes seules (1 par jour, meilleur créneau, jour déjà pris = jour suivant) ; plus de boutons à choisir.
  // « maintenant » dans son mot = publiée tout de suite.
  void DAY_RE;
  const nowWanted = /\b(maintenant|tout de suite|direct(ement)?)\b/i.test(note);
  // 01/12 : la même vidéo qu'une pub déjà publiée ou déjà programmée → ni programmée ni publiée
  const { sameVideoAs, dupText } = await import('./tiktok-pub.js');
  const dup = await sameVideoAs(job, 'both', forJob).catch(() => null);
  const { videoHeight } = await import('./pub-print.js');
  const myH = await videoHeight(url).catch(() => 0);
  // 01/12 : même pub renvoyée alors qu'elle est déjà programmée → elle REMPLACE la vidéo prévue
  if (dup?.kind === 'planned') {
    const { getStudioJob, saveJob } = await import('./video-studio.js');
    const old = await getStudioJob(dup.id).catch(() => null);
    const oldH = old?.url ? await videoHeight(old.url).catch(() => 0) : 0;
    // 30/12 : la même pub renvoyée avec SA musique (même taille, ou réduite par Telegram) était refusée comme doublon → elle prend la place, même jour, même texte
    if (old) {
      old.url = url; await saveJob(old);
      const { savePrint, videoPrint } = await import('./pub-print.js');
      const p = await videoPrint(url).catch(() => null); if (p) await savePrint(old.id, p);
      if (!forJob) await kvSet(AWAIT_KEY, waited.startsWith('plan:') ? waited : 'plan:suite', waited.startsWith('plan:') ? 18 * 3600 : 600).catch(() => {});
      const when = new Date(dup.at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const low = myH > 0 && myH < oldH - 100 ? `\n⚠️ Telegram l'a réduite (${myH} px au lieu de ${oldH}). Pour la meilleure qualité, renvoie-la en 📎 › Fichier : je la remplace encore.` : '';
      return `✅ Bien reçue : ta version remplace « ${old.title} », toujours prévue ${when} (heure d'Oran). Légende et agenda inchangés.${low}`;
    }
  }
  if (dup) {
    if (!forJob) await kvSet(AWAIT_KEY, waited.startsWith('plan:') ? waited : 'plan:suite', waited.startsWith('plan:') ? 18 * 3600 : 600).catch(() => {});
    return `${dupText(title, dup)}\nEnvoie-moi une autre vidéo si tu veux une pub ce jour-là.`;
  }
  const planned = !forJob && !nowWanted;
  // Les vidéos suivantes (album de 3, la légende n'est que sur la 1re) restent prises comme ses pubs pendant 10 min
  if (!forJob) await kvSet(AWAIT_KEY, waited.startsWith('plan:') ? waited : 'plan:suite', waited.startsWith('plan:') ? 18 * 3600 : 600).catch(() => {});
  else await kvSet(AWAIT_KEY, '', 1).catch(() => {});
  // Elle prend la place des pubs de Dzaryx pas encore publiées (48 h) : leurs rappels / publications programmées sont retirés.
  const { replacePendingPubs, bestPostSlots, loadLearnedSlots, offerPubChoice } = await import('./tiktok-pub.js');
  const replaced = await replacePendingPubs(job.id, mine.map(m => m.id)).catch(() => [] as string[]);   // ses autres pubs à lui restent
  await loadLearnedSlots().catch(() => {});
  const slots = bestPostSlots(); const prime = await (await import('./tiktok-pub.js')).planSlot('', job.id).catch(() => slots.find(s => s.prime) ?? slots[0]);   // 30/11 : 1 pub par jour
  if (planned) {
    const { planSlot, publishPubTool, plannedPubsText } = await import('./tiktok-pub.js');
    if (Date.parse(at) > Date.now() + 10 * 60_000) return `📅 « ${title} »\n${await publishPubTool({ job_id: job.id, at })}\n\n✍️ Légende :\n${caption}`;
    const slot = await planSlot(note, job.id);
    await publishPubTool({ job_id: job.id, at: slot.at.toISOString() });
    if (pack) await queueTelegramMessage(packText(pack, slots), undefined, 'kouider', undefined, true).catch(() => {});
    const lowQ = myH > 0 && myH < 1000
      ? `⚠️ Qualité basse (${myH} px de haut au lieu de 1920) : Telegram l'a compressée. Pour la HD, renvoie la même vidéo en 📎 › Fichier (ou par l'app, MONTAGE › Ma pub) : je remplace celle-ci automatiquement, même jour même heure.`
      : '';
    return [`📅 Bien reçu, ta pub « ${title} » est programmée.`, lowQ,
      `⏰ Je la publie moi-même sur ton TikTok ${slot.label} — ${slot.why}.${slot.clash ? ' 🔁 Celle qui était prévue ce jour-là passe à un autre jour (1 par jour).' : ''}`,
      `✍️ Légende (équipe TikTok) :\n${caption}`,
      await plannedPubsText(),
      `Pour changer : « publie-la maintenant », « mets-la vendredi » ou « ne publie pas la pub ».`].filter(Boolean).join('\n\n');
  }
  if (forJob) {
    // Il a choisi « 🎵 J'ajoute ma musique et je te la renvoie » : sa décision est déjà prise → publiée au meilleur moment, sans re-demander.
    const { getStudioJob } = await import('./video-studio.js');
    const orig = await getStudioJob(forJob).catch(() => null);
    const { dropPubSlots, planSlot, publishPubTool } = await import('./tiktok-pub.js');
    await dropPubSlots(forJob).catch(() => {});
    const PF = await import('./pub-film.js'), rep = await PF.replaceOf(forJob).catch(() => null);   // 02/01 : refaite pour remplacer une pub → elle garde la date de l'ancienne
    if (rep) await PF.setReplace(job.id, rep);
    if (orig?.caption && !known && !film) { const text = await (await import('./nouveautes.js')).adText(forJob).catch(() => ''); if (text) await kvSet(`pub:said:${job.id}`, text.slice(0, 6000), 200 * 86_400).catch(() => {}); }
    const slot = rep ? { at: new Date(rep.at), label: new Date(rep.at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) } : await planSlot(note, job.id);
    await publishPubTool({ job_id: job.id, at: slot.at });
    if (pack) await queueTelegramMessage(packText(pack, slots), undefined, 'kouider', undefined, true).catch(() => {});
    return [`🎵 Bien reçu, ta version avec ta musique${orig ? ` remplace « ${orig.title} »` : ''}.`,
      `✍️ Légende (équipe TikTok) :\n${caption}`,
      `⏰ Je la publie moi-même sur ton TikTok ${slot.label}, le moment où tes followers sont le plus actifs (1 pub par jour), et je te préviens quand elle est en ligne.`,
      `Tu préfères tout de suite ? Dis « publie-la maintenant ». Tu changes d'avis ? « ne publie pas la pub ».`].join('\n\n');
  }
  if (nowWanted) {
    const { publishPubTool } = await import('./tiktok-pub.js');
    const r = await publishPubTool({ job_id: job.id }).catch(e => `❌ ${e instanceof Error ? e.message : e}`);
    return [`🎬 Bien reçu, ta pub « ${title} » part maintenant sur TikTok.`, `✍️ Légende :\n${caption}`, r].filter(Boolean).join('\n\n');
  }
  await offerPubChoice(job, prime).catch(e => console.warn('[pub-mg] choix :', e instanceof Error ? e.message : e));
  if (pack) await queueTelegramMessage(packText(pack, slots), undefined, 'kouider', undefined, true).catch(() => {});
  return [`🎬 Bien reçu, ta pub « ${title} » est prête à partir.`,
    replaced.length ? `Elle remplace ${replaced.length > 1 ? 'mes pubs' : 'ma pub'} ${replaced.map(t => `« ${t} »`).join(', ')} (je ne ${replaced.length > 1 ? 'les' : 'la'} publierai pas).` : '',
    `✍️ Légende :\n${caption}`,
    prime ? `⏰ Meilleur moment pour la publier : ${prime.label}. Choisis avec les boutons (ou dis « publie-la maintenant » / « au meilleur moment »). Après, je te fais le bilan des vues comme pour mes pubs.` : 'Dis « publie-la maintenant » ou « au meilleur moment ».',
  ].filter(Boolean).join('\n\n');
}

/** Pour le cerveau : ses choix possibles (dans le contexte des pubs). */
export const PUB_CHOICES_HELP = 'Pubs : « propose-moi des pubs » (3 idées au choix), « fais la pub direct », « je t\'envoie ma pub » (sa vidéo avec sa musique), « je t\'envoie mes pubs de la semaine / prévois mes pubs pour mercredi et jeudi » = pub_mine_wait avec plan="semaine" (chaque vidéo programmée 1 par jour au meilleur créneau), « mets-la vendredi » (déplacer), « pas de pub aujourd\'hui ».';

/** 10h15 : le choix du jour au lieu de fabriquer une pub d'office. */
export async function offerDailyPubChoice(why = ''): Promise<void> {
  const { createDecision } = await import('../integrations/conscience.js');
  await createDecision(`🎬 La pub TikTok du jour${why ? ` (${why})` : ''} : on fait comment ?`, [
    { label: '🎬 Propose-moi 3 idées', tool: 'video_studio', input: { action: 'pub_ideas' } },
    { label: '⚡ Fais-la direct (ton meilleur choix)', tool: 'video_studio', input: { action: 'pub_mg' } },
    { label: '📤 Je t\'envoie ma pub', tool: 'video_studio', input: { action: 'pub_mine_wait' } },
    { label: '🚫 Pas de pub aujourd\'hui', tool: 'video_studio', input: { action: 'pub_skip' } },
  ]);
}

/** « Crée une pub » : style animé par défaut ; ses vraies vidéos de voitures (rushes) ou serveur vidéo absent → ancienne pub voitures. */
export async function makePub(input: Record<string, unknown>, actor = 'kouider'): Promise<string> {
  const idea = String(input['idea'] ?? '');
  const { tiktokPubTool } = await import('./tiktok-pub.js');
  if (/\b(rush|film[ée]|vraies? vid[ée]os?|mes vid[ée]os)\b/i.test(idea)) return tiktokPubTool(input, actor);
  const r = await createMgPub({ ...input, idea: idea.slice(0, 800) }, actor);
  return r.startsWith('❌ Le serveur qui fabrique') ? tiktokPubTool(input, actor) : r;
}
