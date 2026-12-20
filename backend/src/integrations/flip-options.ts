// OPTIONS DEMANDÉES PAR UN CLIENT (20/12/2026, Kouider : « je peux pas choisir les options que je veux, exemple toit ouvrant, siège cuir »).
// Trois réponses possibles, jamais devinées : « oui » = cochée ou écrite par le vendeur, « non » = écrite comme absente, ou fiche bien remplie
// sans elle, « ? » = le vendeur n'en parle pas → question prête à lui poser. as = codes AutoScout24, em = codes 2ememain (relevés le 20/12/2026).
import { norm } from './flip-signals.js';
import type { Ad } from './flip-core.js';
import type { Fiche } from './flip-cost.js';

export interface Opt { id: string; g: string; label: string; as: number[]; em: number[]; re: RegExp }
const o = (g: string, id: string, label: string, as: number[], em: number[], re: RegExp): Opt => ({ g, id, label, as, em, re });
export const OPTIONS: Opt[] = [
  o('Confort', 'toit', 'Toit ouvrant ou panoramique', [4, 50], [11560, 11809], /toit (?:ouvrant|pano\w*|en verre)|\btoit o\b|panorami\w*|pano\b|open ?dak|schuifdak|sunroof/),
  o('Confort', 'cuir', 'Sièges en cuir', [6], [11550, 13979, 13980], /(?:sellerie|interieur|sieges?|full|tout|semi|demi|simili)[ -]?(?:en )?cuir|(?<!volant (?:\w+ )?(?:en )?|pommeau (?:en )?)\bcuir\b|\bleder(?:en|e)?\b|lederen? (?:zetels|interieur|bekleding)|leather/),
  o('Confort', 'chauffants', 'Sièges chauffants', [34], [11563], /sieges? (?:avant )?chauff\w*|zetelverwarming|stoelverwarming|verwarmde (?:zetels|stoelen)/),
  o('Confort', 'elec_sieges', 'Sièges électriques', [16], [11793], /sieges? (?:\w+ )?electriques?|elektrische (?:zetels|stoelen)|elektrisch verstelbare/),
  o('Confort', 'ventiles', 'Sièges ventilés', [154], [11911], /sieges? ventiles?|geventileerde (?:zetels|stoelen)/),
  o('Confort', 'massants', 'Sièges massants', [145], [11912], /sieges? massants?|massage/),
  o('Confort', 'volant_ch', 'Volant chauffant', [136], [11916], /volant chauffant|stuurverwarming|verwarmd stuur/),
  o('Confort', 'clim', 'Climatisation', [5, 30, 241, 242, 243], [11553, 11602, 443365], /\bclim\w*|\bairco\b|air conditionne|airconditioning/),
  o('Confort', 'clim_auto', 'Climatisation automatique', [30, 241, 242, 243], [11602, 443365], /clim\w* (?:auto\w*|bi.?zone|tri.?zone)|bi-?zone|automatische airco|climate control|climatronic/),
  o('Confort', 'hayon', 'Coffre électrique', [139], [11803], /(?:hayon|coffre) (?:arriere )?electrique|elektrische (?:achterklep|koffer)/),
  o('Confort', 'sans_cle', 'Ouverture et démarrage sans clé', [153], [11913], /sans cle|keyless|mains libres acces|acces mains libres/),
  o('Confort', 'vitres_t', 'Vitres teintées', [54], [], /(?:vitres?|glaces?) (?:arriere )?(?:sur)?teintees?|surteintees|getinte (?:ramen|ruiten)|privacy glass/),
  o('Conduite', 'regul', 'Régulateur de vitesse', [38], [11565], /regulateur|cruise/),
  o('Conduite', 'regul_dist', 'Régulateur avec distance', [133], [11914], /regulateur (?:de vitesse )?(?:de distance|adaptatif)|adaptive cruise|\bacc\b|distronic/),
  o('Conduite', 'camera', 'Caméra de recul', [130, 187], [13974, 13975, 11791], /camera/),
  o('Conduite', 'radars', 'Capteurs de stationnement', [40, 128, 129], [11561], /\bpdc\b|parktronic|(?:radars?|capteurs?|aide)s? (?:de |au |d aide au )?(?:recul|parking|stationnement)|parkeersensor\w*/),
  o('Conduite', 'park_auto', 'Stationnement automatique', [131], [11795], /park ?assist|stationnement automatique|parkeerassistent/),
  o('Conduite', 'angle', 'Alerte angle mort', [158], [11910], /angles? morts?|dode ?hoek|blind ?spot/),
  o('Conduite', 'lignes', 'Aide au maintien de voie', [157], [13968, 13969], /(?:franchissement|maintien|sortie)\w* (?:\w+ )?(?:de )?(?:ligne|voie|file)s?|lane ?assist/),
  o('Conduite', 'q4', 'Quatre roues motrices', [11], [11787, 13945], /\b4x4\b|\b4wd\b|\bawd\b|quattro|4 ?matic|x-?drive|4motion|quatre roues motrices/),
  o('Conduite', 'palettes', 'Palettes au volant', [151], [], /palettes|paddle/),
  o('Conduite', 'hud', 'Affichage tête haute', [123], [13967], /tete haute|head.?up/),
  o('Multimédia', 'gps', 'GPS intégré', [23], [11559], /\bgps\b|\bnavi(?:gation|gatie\w*)?\b/),
  o('Multimédia', 'carplay', 'Apple CarPlay', [221], [13964], /car ?play/),
  o('Multimédia', 'android', 'Android Auto', [222], [13963], /android ?auto/),
  o('Multimédia', 'bluetooth', 'Bluetooth', [122], [11790], /blue ?tooth/),
  o('Multimédia', 'cockpit', 'Compteur numérique', [224], [443370], /virtual cockpit|compteurs? (?:numerique|digital)|cockpit (?:numerique|digital)|digital cockpit/),
  o('Multimédia', 'son', 'Son haut de gamme', [155], [443381], /harman|\bbose\b|\bb ?& ?o\b|bang ?& ?olufsen|burmester|beats audio|sound ?system/),
  o('Multimédia', 'induction', 'Recharge téléphone sans fil', [223], [443373], /induction|chargeur sans fil|draadloos (?:op)?laden/),
  o('Extérieur', 'led', 'Phares LED', [140, 239], [13961, 443374], /(?:phares?|feux|full|matrix|eclairage)(?: (?:au|full|matrix|entierement))? led|led ?(?:koplampen|verlichting)/),
  o('Extérieur', 'xenon', 'Phares xénon', [39, 230], [11802, 443367], /\bxenon/),
  o('Extérieur', 'jantes', 'Jantes alliage', [15], [11557], /jantes? (?:en )?(?:alliage|alu\w*|\d{2})|\bjantes\b|velgen/),
  o('Extérieur', 'attache', 'Attache-remorque', [20], [11564], /attache[ -]?(?:remorque|caravane)|crochet (?:d )?attelage|trekhaak/),
  o('Extérieur', 'barres', 'Barres de toit', [27], [13966], /barres? de toit|dakrails|rails de toit/),
  o('Extérieur', 'sport', 'Pack sport (S line, AMG, M, R-Line)', [112], [11797], /pack (?:sport|m\b|amg|s.?line|r.?line|gt)|s.?line|r.?line|amg.?(?:line|pack)|m.?pack|\bm.?sport|fr.?line|gt.?line|st.?line/),
  o('Extérieur', 'sieges_sport', 'Sièges sport', [117], [11562], /sieges? (?:sport|baquets?)|sport ?(?:zetels|stoelen)/),
  o('Famille', 'isofix', 'Fixations Isofix', [125], [11556], /isofix/),
  o('Famille', 'coulissante', 'Porte coulissante', [152, 244, 245], [11807], /portes? (?:\w+ )?coulissantes?|schuifdeur/),
  o('Papiers', 'carnet', 'Carnet d\'entretien', [49], [13183, 13184], /carnet|onderhoudsboek\w*|historique (?:complet|d ?entretien)|entretien (?:suivi|chez)/),
  o('Papiers', 'garantie', 'Garantie', [37], [13182], /garantie|waarborg/),
  o('Papiers', 'premier', 'Premier propriétaire', [], [], /(?:1er|premier|1ere|premiere|eerste|1ste|1e) (?:proprietaire|proprio|main|eigenaar)/),
  o('Papiers', 'carpass', 'Car-Pass montré', [], [], /car.?pass/),
  o('Papiers', 'sans_acc', 'Jamais accidentée', [], [], /(?:jamais|non|pas|sans|geen|nooit|niet) (?:ete |eu d ?)?(?:accident\w*|schade\w*|ongeval\w*)|ongevalvrij|schadevrij/),
  o('Confort', 'accoudoir', 'Accoudoir', [134], [], /accoudoir|armsteun/),
  o('Confort', 'lombaire', 'Réglage lombaire', [143], [], /lombaire|lendesteun/),
  o('Confort', 'ch_arriere', 'Sièges arrière chauffants', [248], [443384], /sieges? arrieres? chauff\w*/),
  o('Confort', 'parebrise', 'Pare-brise chauffant', [135], [], /pare.?brise (?:avant )?(?:chauff|degivr)\w*|verwarmde voorruit/),
  o('Confort', 'chauff_aux', 'Chauffage stationnaire', [52], [443382], /chauffage (?:auxiliaire|stationnaire|d appoint|de stationnement)|webasto|standverwarming/),
  o('Confort', 'ambiance', 'Éclairage d\'ambiance', [219], [], /eclairage (?:d )?.?ambian\w*|sfeerverlichting|ambient/),
  o('Confort', 'volant_cuir', 'Volant en cuir', [142], [], /volant (?:\w+ )?(?:en )?cuir|lederen stuur/),
  o('Confort', 'volant_multi', 'Volant multifonction', [114], [443378], /volant multi.?fonctions?|multifunctioneel stuur/),
  o('Confort', 'vitres_el', 'Vitres électriques', [13], [11554], /vitres? (?:avant |arriere )?electriques?|elektrische (?:ramen|ruiten)/),
  o('Confort', 'retros_el', 'Rétroviseurs électriques', [121], [11792], /retro\w* (?:\w+ )?electriques?|elektrische spiegels/),
  o('Confort', 'retros_ch', 'Rétroviseurs chauffants', [], [11801], /retro\w* (?:\w+ )*(?:chauffants?|degivrants?)|verwarmde spiegels/),
  o('Confort', 'retro_jour', 'Rétroviseur jour et nuit automatique', [225], [], /retro\w* (?:\w+ )*(?:electrochrome|jour.?nuit|anti.?eblouiss\w*)/),
  o('Confort', 'centralise', 'Verrouillage centralisé', [17, 47], [11552], /(?:verrouillage|fermeture) centrali?\w*|centrale vergrendeling/),
  o('Confort', 'rabattable', 'Banquette arrière en deux parties', [21], [], /banquette (?:arriere )?(?:\w+ )?(?:rabattable|fractionn\w*|1\/3)/),
  o('Confort', 'ski', 'Trappe à ski', [119], [443380], /trappe a skis?/),
  o('Confort', 'pluie', 'Essuie-glaces automatiques', [127], [13971], /(?:capteur|detecteur)s? (?:de )?pluie|essuie.?glaces? auto\w*|regensensor/),
  o('Confort', 'lumiere', 'Allumage automatique des phares', [126], [13970], /(?:capteur|detecteur)s? (?:de )?lumiere|allumage auto\w*|lichtsensor/),
  o('Conduite', 'limiteur', 'Limiteur de vitesse', [227], [], /limiteur/),
  o('Conduite', 'cam360', 'Caméra 360°', [187], [13975], /camera 360|360 ?° ?camera|vue 360/),
  o('Conduite', 'cote', 'Aide au démarrage en côte', [137], [443372], /demarrage en cote|hill ?(?:hold|assist|start)/),
  o('Conduite', 'start_stop', 'Start and stop', [113], [11799], /start ?(?:and|&|et|\/|-)? ?stop/),
  o('Conduite', 'frein_el', 'Frein à main électrique', [240], [443369], /frein (?:a main|de stationnement|de parking) elec\w*|elektrische handrem/),
  o('Conduite', 'ordi', 'Ordinateur de bord', [41], [11551], /ordinateur de bord|boordcomputer/),
  o('Conduite', 'susp_sport', 'Suspension sport', [116], [], /(?:suspension|chassis) sport|sportonderstel/),
  o('Conduite', 'susp_air', 'Suspension pneumatique', [144], [], /suspension (?:pneumatique|a air)|luchtvering|air ?suspension/),
  o('Multimédia', 'tactile', 'Écran tactile', [159], [], /ecran (?:\w+ )?tactile|touch ?screen/),
  o('Multimédia', 'usb', 'Prise USB', [161], [11808], /\busb\b/),
  o('Multimédia', 'mains_libres', 'Téléphone mains libres', [124], [], /(?:kit|telephone|dispositif)s? mains? libres?|handsfree/),
  o('Multimédia', 'dab', 'Radio numérique (DAB)', [138], [443368], /\bdab\b|radio numerique/),
  o('Multimédia', 'vocale', 'Commande vocale', [156], [11915], /commandes? vocales?|spraakbediening/),
  o('Multimédia', 'wifi', 'Wi-Fi à bord', [220], [], /wi.?fi/),
  o('Extérieur', 'jour_led', 'Feux de jour LED', [115, 141], [443376], /feux (?:de )?(?:jour|diurnes?)|dagrijverlichting/),
  o('Extérieur', 'directionnels', 'Phares directionnels', [118], [11788, 13965], /(?:phares|feux) directionnels?|bochtverlichting/),
  o('Extérieur', 'matrix', 'Phares laser ou anti-éblouissement', [213, 214], [443375, 443383], /matrix|phares? laser|anti.?eblouissement/),
  o('Extérieur', 'feux_route', 'Feux de route automatiques', [189], [443371], /feux de route auto\w*|assistant feux de route|high ?beam/),
  o('Extérieur', 'brouillard', 'Antibrouillards', [19], [11794], /anti.?brouillards?|mistlampen/),
  o('Extérieur', 'metal', 'Peinture métallisée', [], [11558], /metallis\w*|metaalkleur/),
  o('Extérieur', 'pneus_hiver', 'Pneus hiver', [25], [], /pneus? (?:hiver|neige)|winterbanden/),
  o('Extérieur', 'pneus_4s', 'Pneus 4 saisons', [211], [], /(?:4|quatre|toutes?) saisons|all ?season/),
  o('Extérieur', 'secours', 'Roue de secours', [215, 216], [], /roue de (?:secours|urgence)|reservewiel/),
  o('Sécurité', 'abs', 'ABS', [1], [11548], /\babs\b/),
  o('Sécurité', 'esp', 'ESP', [42], [11555], /\besp\b|electronic stability/),
  o('Sécurité', 'airbags', 'Airbags latéraux', [32], [], /airbags? later\w*/),
  o('Sécurité', 'alarme', 'Alarme', [18], [11789], /\balarme?\b/),
  o('Sécurité', 'antidem', 'Anti-démarrage', [26], [11800], /anti.?demarrage|startonderbreker/),
  o('Sécurité', 'freinage', 'Freinage d\'urgence automatique', [148], [11804], /freinage (?:d )?.?urgence|noodrem/),
  o('Sécurité', 'panneaux', 'Lecture des panneaux', [162], [11805], /(?:lecture|detection|reconnaissance) (?:des |de )?panneaux|verkeersbord/),
  o('Sécurité', 'fatigue', 'Détection de fatigue', [146], [11806], /(?:detect\w*|alerte|systeme de detection) (?:de |de la )?(?:fatigue|somnolence)/),
  o('Sécurité', 'pression', 'Pression des pneus surveillée', [150], [], /pression (?:des )?pneus|bandenspanning|\btpms\b/),
  o('Sécurité', 'nuit', 'Vision de nuit', [147], [443379], /vision (?:de nuit|nocturne)|night ?vision/),
  o('Famille', 'separateur', 'Séparateur de coffre', [226], [], /separat\w+ (?:pour |de )?coffre|(?:grille|filet) (?:a |pour )?chien|hondenrek/),
  o('Famille', 'handicap', 'Adaptée au handicap', [36], [13962], /handicap\w*|mindervalid\w*|\bpmr\b/),
  o('Électrique', 'pompe', 'Pompe à chaleur', [249], [443385], /pompe a chaleur|warmtepomp/),
  o('Électrique', 'batterie', 'Certificat de batterie', [251], [], /certificat (?:de )?batterie|\bsoh\b/),
  o('Papiers', 'non_fumeur', 'Voiture non-fumeur', [110], [], /non.?fumeur|niet.?rokers?/),
  o('Papiers', 'ct', 'Contrôle technique en ordre', [], [], /controle technique (?:\w+ )?(?:ok|en ordre|vierge|valable|neuf|recent|fait)|\bct (?:ok|vierge|en ordre|neuf)|gekeurd/),
  o('Papiers', 'factures', 'Factures d\'entretien', [], [], /factures?|facturen/),
  o('Papiers', 'cles', 'Deux clés', [], [], /(?:2|deux|double) (?:des )?cles?\b|2 sleutels/),
];
const BY = new Map(OPTIONS.map(x => [x.id, x]));
export const optOf = (id: string): Opt | undefined => BY.get(id);
/** Option écrite par lui, absente du catalogue (20/12 : « je peux tout rajouter ») : « x:Audi Exclusive ». Cherchée mot à mot dans l'annonce. */
export const isFree = (id: string): boolean => /^x:[\p{L}\p{N}][\p{L}\p{N} .'’+/-]{1,39}$/u.test(id);
export const optLabel = (id: string): string => BY.get(id)?.label ?? (isFree(id) ? id.slice(2) : id);
/** « toit ouvrant et cuir » → identifiants du catalogue. Le plus précis gagne (clim automatique plutôt que clim). */
export function readOptions(text: string): string[] {
  const t = norm(text), l = OPTIONS.filter(x => x.re.test(t) || t.includes(norm(x.label))).map(x => x.id);
  return l.filter(id => !(id === 'clim' && l.includes('clim_auto')) && !(id === 'regul' && l.includes('regul_dist')) && !(id === 'camera' && l.includes('cam360')) && !(id === 'cuir' && l.includes('volant_cuir') && !/(?:sieges?|sellerie|interieur)[^,.]{0,14}cuir/.test(t)) && !(id === 'chauffants' && l.includes('ch_arriere') && !/sieges? (?:avant )?chauff/.test(t)));
}
const NO = /(?:pas|sans|aucune?|ni|geen|zonder|non|niet)\s+(?:de |d |d'|le |la |les |du |en |equipee? (?:de |d )?|avec )?$/;
export type Has = 'oui' | 'non' | '?';
/** sure = options déjà confirmées par la page filtrée du site. */
export function hasOption(id: string, a: Pick<Ad, 'title' | 'text'> & { id?: string; opts?: string[]; sure?: string[]; carpass?: string }, f?: Fiche): Has {
  if (isFree(id)) {
    const w = norm(id.slice(2)).split(/[^a-z0-9]+/).filter(Boolean); if (!w.length) return '?';
    const re = new RegExp(`(?<![a-z0-9])${w.join('[^a-z0-9]{0,3}')}(?![a-z0-9])`, 'g'), t = norm(`${a.title} . ${[...(a.opts ?? []), ...(f?.equip ?? [])].join(' . ')} . ${f?.text ?? a.text ?? ''}`), all = [...t.matchAll(re)];
    return !all.length ? '?' : all.every(m => NO.test(t.slice(Math.max(0, m.index - 22), m.index))) ? 'non' : 'oui';   // jamais « non » par simple silence
  }
  const x = BY.get(id); if (!x) return '?';
  if (a.sure?.includes(id)) return 'oui';
  const list = [...(a.opts ?? []), ...(f?.equip ?? [])];
  if (list.some(y => x.re.test(norm(y)) || norm(y) === norm(x.label))) return 'oui';
  if (id === 'carnet' && f?.carnet || id === 'garantie' && f?.garantie || id === 'premier' && f?.owners === 1 || id === 'carpass' && (f?.carpass || a.carpass) || id === 'sans_acc' && f?.accident === 'non') return 'oui';
  if (id === 'premier' && (f?.owners ?? 0) > 1 || id === 'sans_acc' && (f?.accident === 'oui' || f?.accident === 'repare')) return 'non';
  const t = norm(`${a.title} . ${f?.text ?? a.text ?? ''}`), all = [...t.matchAll(new RegExp(x.re.source, 'g'))];
  if (id === 'sans_acc') return all.length ? 'oui' : '?';
  if (all.length) return all.every(m => NO.test(t.slice(Math.max(0, m.index - 22), m.index))) ? 'non' : 'oui';
  // Fiche bien remplie (10 options cochées ou plus) et celle-ci n'y est pas : sans doute absente. Papiers : jamais déduits.
  // Seulement si ce site propose la case : 2ememain n'a pas de case « accoudoir », son silence ne veut rien dire.
  const box = a.id?.startsWith('em:') ? x.em.length : a.id?.startsWith('as:') ? x.as.length : x.as.length || x.em.length;
  return x.g !== 'Papiers' && box && list.length >= 10 ? 'non' : '?';
}
/** Question à poser au vendeur pour ce que l'annonce ne dit pas. */
export const askOptions = (ids: string[]): string => `Pouvez-vous me confirmer : ${ids.map(i => optLabel(i).toLowerCase()).join(', ')} ?`;
/** Choix rapides. */
export const PACKS: Array<{ id: string; label: string; opts: string[] }> = [
  { id: 'cuir_toit', label: 'Toit et cuir', opts: ['toit', 'cuir'] }, { id: 'hiver', label: 'Hiver', opts: ['chauffants', 'clim_auto'] },
  { id: 'ville', label: 'Ville', opts: ['camera', 'radars'] }, { id: 'route', label: 'Grande route', opts: ['regul', 'gps', 'bluetooth'] },
  { id: 'famille', label: 'Famille', opts: ['isofix', 'clim', 'radars'] }, { id: 'sport', label: 'Look sport', opts: ['sport', 'led', 'jantes'] }, { id: 'confiance', label: 'Papiers clairs', opts: ['carnet', 'carpass', 'sans_acc'] },
];
