// 27/12 : le bon outil est-il proposé aux cerveaux gratuits (40 à 60 outils sur 320) ? Phrases inventées, fautes d'orthographe comprises.
// npx tsx src/tests/tool-pick.test.ts
import { pickFallbackTools } from '../integrations/agentic-fallback.js';
import { INTENT_TOOL_NAMES } from '../integrations/tool-intents.js';
import { Dzaryx_TOOLS } from '../integrations/tools.js';
const T: Array<[string, string]> = [
  // 01/01/2027 : mes outils
  ['ya des truc qui se chevauche dans mon agenda', 'mes_outils'], ['cest quand les prochain jour ferié', 'mes_outils'], ['jai fais combien dheure de travail ce mois', 'mes_outils'], ['quel exercice stagne', 'mes_outils'], ['mon stock tient combien de temp', 'mes_outils'], ['ou placer 1h cette semaine', 'mes_outils'], ['mon meilleur jour pour vendre', 'mes_outils'], ['quels disques je met pour 80 kilo', 'mes_outils'],
  // 29/12 : tout le site
  ['met le pack evasion a 60000', 'update_pack'], ['suprime le pack prestige', 'update_pack'], ['change la photo du pack mariage', 'update_pack'], ['change la phrase pret a reserver sur le site', 'site_admin'], ['montre moi les cgv', 'site_admin'], ['ya combien dabonné a la newsletter', 'site_admin'],
  // 27/12 : annonces du site
  ['jai une golf 8 a vendre met la sur le site', 'add_vehicle_for_sale'], ['ajoute un appart a louer a hay badr 60000 par mois', 'create_property'], ['met la villa en vente sur le site', 'create_property'],
  ['baisse le prix de la golf a vendre a 230 millions', 'update_vehicle_details'], ['change la description de lappart de canastel', 'update_property'], ['met la caution a 50000 pour le f3', 'update_property'],
  ['la golf est vendu', 'mark_vehicle_sold'], ['lappart hay badr est louer', 'update_property_status'], ['enleve lannonce de la golf a vendre', 'remove_listing'], ['suprime la villa du site', 'remove_listing'],
  ['affiche aussi le prix en euro pour la clio a vendre', 'double_prix'], ['met les 2 prix sur la villa', 'double_prix'], ['enleve le prix en dinars sur le site pour la 208', 'double_prix'], ['je veut les deux prix sur toute mes voiture a louer', 'double_prix'],
  ['lappart de hay badr est libre du 5 au 12 ?', 'reservation_bien'], ['bloque la villa du 10 au 20 ya des travaux', 'reservation_bien'], ['jai louer le studio a samir du 3 au 8', 'reservation_bien'], ['accepte la demande pour lappart', 'reservation_bien'],
  ['qui a reserver la villa', 'reservation_bien'], ['anule la reservation du studio', 'reservation_bien'],
  ['quelles voiture jai en vente', 'list_vehicles_for_sale'], ['ajoute ces photo a la villa', 'update_property'],
  ['met moi un reveil demain a 6h', 'iphone'], ['allume la lampe de mon tel', 'iphone'], ['baisse le son du telephone', 'iphone'],
  ['rapelle moi dacheter du lait quand jarrive a la maison', 'rappel_lieu'], ['rappel moi demain a 9h', 'schedule_reminder'],
  ['jai manger un couscous', 'forme'], ['combien de calorie il me reste', 'forme'], ['decale ma seance a demain', 'sport_coach'], ['cest quoi mon record au developpé couché', 'mes_records'],
  ['jai dormi 6h', 'sommeil'], ['jai mal dormi cette nuit pourquoi', 'sommeil'], ['mes pas aujourdhui', 'sante'], ['regarde ma prise de sang', 'vitalite'],
  ['vend 10 velo a 50 euro', 'mes_finances'], ['jai depenser 30 euro en cash', 'mes_finances'], ['combien jai gagner ce mois', 'mes_finances'], ['combien il me reste de stock', 'mes_finances'],
  ['a combien est leuro au square', 'gold_watch'], ['convertis 500 euro en dinar', 'convert_currency'], ['prix de lor aujourdhui', 'gold_watch'],
  ['quelle voiture est libre du 5 au 12 janvier', 'check_car_availability'], ['ajoute une reservation pour samir', 'create_booking'], ['anulle la reservation de samir', 'cancel_booking'], ['qui ma pas payer', 'get_unpaid_bookings'],
  ['fais le contrat de samir', 'generate_contract'], ['envoie moi le bon de reservation', 'generate_reservation_voucher'], ['fais un recu pour samir', 'generate_receipt'], ['samir a payer 200', 'record_payment'],
  ['la clio elle a combien de km', 'get_vehicle_maintenance'], ['la vidange de la clio cest quand', 'get_vehicle_maintenance'], ['lassurance de la creta elle expire quand', 'get_car_papers'],
  ['la clio est louer par houari du 3 au 8', 'hors_dispo'], ['quels trous jai dans le planning', 'planning'], ['change le prix de la clio a 35', 'update_car'], ['ajoute une voiture au site', 'add_car'],
  ['repond au client sur whatsapp que cest ok', 'whatsapp_web'], ['jai des message whatsapp', 'whatsapp_web'], ['envoie un message a houari', 'send_telegram_message'], ['envoie un mail a lassurance', 'send_email'], ['jai recu des mail', 'list_emails'],
  ['cest quoi ce client', 'memoire_client'], ['ce numero cest une arnaque ?', 'anti_arnaque'], ['verifie ce recu ccp', 'anti_arnaque'],
  ['fais une pub pour la creta', 'video_studio'], ['quelle video part demain sur tiktok', 'video_studio'], ['les stat de mon tiktok', 'equipe_tiktok'], ['fais une image avec ma voiture devant la mer', 'transform_image'],
  ['cherche moi un vol pour oran en mars', 'air_algerie_search'], ['mon vol est a lheure', 'travel'], ['prepare mon voyage a oran', 'voyage'], ['quest ce que je mets dans ma valise', 'travel'],
  ['trouve moi une audi a3 2017', 'chasseur_voitures'], ['combien vaut une golf 7 de 2015', 'achat_revente'], ['ma voiture fait un bruit bizarre au demarrage', 'achat_revente'], ['il y a un voyant orange allumer', 'achat_revente'],
  ['combien coute dimporter une clio en algerie', 'importation'], ['la douane pour une voiture de 3 ans', 'importation'], ['combien de client on a pour limmobilier', 'list_leads'], ['quel appart on a a louer', 'list_properties'],
  ['ou est ce que je suis garer', 'parcmetre'], ['combien de temps pour aller a laeroport', 'get_travel_time'], ['je suis a combien de la maison', 'get_my_location'], ['il ya un radar ici', 'radars'], ['jai recu une amende', 'radars'],
  ['trouve moi un resto ouvert pas loin', 'gps_assistant'], ['quel temps il fait a oran', 'get_weather'], ['resultat du match algerie', 'get_football'], ['les nouvelle en algerie', 'get_news'], ['heure de la priere', 'boite_a_outils'], ['cest quand le ramadan', 'boite_a_outils'], ['20 pourcent de 350', 'boite_a_outils'],
  ['apprend moi lespagnol', 'prof'], ['jai un courrier des impots', 'courrier_admin'], ['mon patron peut faire ca legalement ?', 'avocat_de_poche'], ['trouve moi des economie a faire', 'economies'], ['jai acheter une tele garde la garantie', 'mes_achats'],
  ['jai promis a samir de lappeler', 'promesses'], ['cest quand lanniversaire de ma femme', 'memoire_gens'], ['jai jouer avec ibrahim', 'papa_time'], ['une idee de sortie avec mon fils', 'papa_time'], ['ma femme est fatiguer', 'family_care'],
  ['note ma journee 7 sur 10', 'esprit'], ['aide moi a decider entre deux voiture', 'decision'], ['je me sens pas bien', 'coeur'], ['jai envie de craquer', 'liberte'], ['ne me derange pas jusqua 14h', 'pause_calls'], ['appel moi dans 10 min', 'call_me'],
  ['combien je vais payer pour hostinger', 'billing'], ['ajoute 3 tache pour demain', 'mes_taches'], ['mets un rdv dentiste mardi 15h', 'create_agenda_event'], ['jai quoi demain', 'list_agenda_events'], ['suprime le rdv de mardi', 'delete_agenda_event'],
  ['redonne moi le pdf dhier', 'mes_documents'], ['envoie moi une photo de la creta', 'send_photos'], ['parle avec ma voix', 'ma_voix'], ['souviens toi que samir est un ami', 'remember_info'], ['tu te souviens de quoi on a parler hier', 'search_conversations'],
  ['ouvre le site sur le pc', 'cloud_pc'], ['trouve des entreprise a demarcher', 'prospect_autopilot'], ['combien de visite sur le site', 'get_site_analytics'], ['les avis du site', 'list_reviews'], ['ajoute une question dans la faq du site', 'site_admin'],
  ['fais une facture pour la societe', 'ma_societe'], ['combien je dois a karim', 'partners'], ['je pars quand en algerie', 'mode_algerie'], ['cest quoi nos condition de location', 'conditions_location'], ['les promo air algerie', 'promos_air_algerie'],
  ['fais le menage dans mes mail', 'manage_emails'], ['cherche sur internet le prix dun iphone', 'web_search'], ['fais moi un tableau excel des locations', 'export_excel'], ['scanne ce permis', 'store_document'],
  // 2e série, écrite après la table : vérifie qu'elle marche aussi sur des phrases qu'elle n'a jamais vues
  ['je bouffe un sandwich la', 'forme'], ['jarrive pas a dormir', 'sommeil'], ['mets un minuteur 10 min', 'iphone'], ['quand je rentre dis moi de sortir la poubelle', 'rappel_lieu'], ['oublie pas que je dois passer a la poste vendredi', 'schedule_reminder'],
  ['ya qui qui a la mercedes en ce moment', 'list_bookings'], ['on a combien de voiture libre ce weekend', 'check_car_availability'], ['le client veut prolonger de 3 jours', 'update_booking'], ['prix de la creta pour un client 10 jours', 'check_margin'],
  ['la clio doit passer au garage', 'update_vehicle_maintenance'], ['cherche moi une 208 diesel pas cher', 'chasseur_voitures'], ['ce vendeur me demande 4000 je lui dis combien', 'achat_revente'], ['prends une photo de la voiture avant le depart', 'save_vehicle_state_before'],
  ['ecrit a la proprietaire que je passe demain', 'send_whatsapp_to_client'], ['lis moi le dernier mail', 'read_email'], ['cest fiable ce mail', 'examine_message'], ['ce site est serieux', 'examine_message'], ['examine le message que jai recu', 'examine_message'], ['reponds a ce mail', 'draft_email'], ['quel client dois je relancer', 'relances'],
  ['jai retirer 200 du compte', 'mes_finances'], ['je suis a combien au total', 'mes_finances'], ['combien fait 3 millions en euro', 'convert_currency'], ['je dois payer la taxe quand', 'courrier_admin'],
  ['ya des bouchon sur le ring', 'get_travel_time'], ['je me suis garer rue haute', 'parcmetre'], ['il va pleuvoir ce soir', 'get_weather'], ['le bebe a dit papa', 'papa_time'], ['jai mal a la tete depuis hier', 'sante'], ['donne moi une idee de cadeau pour ma femme', 'family_care'],
  // 3e série (après correction)
  ['jai mal au genou', 'sante'], ['lavion de ma mere arrive a quelle heure', 'travel'], ['jai grignoter des chips', 'forme'], ['le moteur chauffe cest grave', 'achat_revente'], ['donne lassurance du duster', 'get_car_papers'], ['enleve la seance de vendredi', 'sport_coach'],
  ['envoi le contrat a signer', 'create_signature_link'], ['combien de personne ont vu le site', 'get_site_analytics'], ['efface ma derniere depense', 'mes_finances'], ['leau jen ai bu combien', 'vie'], ['il ma flasher sur lautoroute', 'radars'], ['on mange ou ce soir', 'gps_assistant'],
  ['programme la video de demain', 'video_studio'], ['pourquoi mes video marche pas', 'equipe_tiktok'], ['modifie le numero sur le site', 'site_admin'], ['remet la clio que jai suprimer', 'site_admin'], ['anule le dernier changement du site', 'site_admin'], ['ya quoi dans la corbeille', 'site_admin'], ['cache lavis google de samir', 'site_admin'], ['jai des nouveau avis google', 'site_admin'], ['resume moi ce pdf', 'mes_documents'], ['ouvre whatsapp sur lordi', 'cloud_pc'],
  ['le barca a gagner', 'get_football'], ['traduis ca en arabe', 'web_search'], ['cest quoi mes objectif', 'gps_vie'], ['je veux arreter de fumer', 'liberte'], ['jai pas envie daller au sport', 'sport_coach'], ['quest ce que tu sais faire', 'list_my_capabilities'],
];
const at = (max: number) => T.filter(([q, t]) => !pickFallbackTools(Dzaryx_TOOLS, q, max).some(x => x.name === t));
const unknown = T.filter(([, t]) => !Dzaryx_TOOLS.some(x => x.name === t));
if (unknown.length) console.log('outils inconnus :', unknown.map(x => x[1]).join(', '));
const ghost = INTENT_TOOL_NAMES.filter(n => !Dzaryx_TOOLS.some(x => x.name === n));
if (ghost.length) { console.log('table : outils qui n\'existent pas :', ghost.join(', ')); process.exit(1); }
const m60 = at(60), m40 = at(40);
console.log(`${T.length} phrases · bon outil proposé : ${T.length - m60.length} sur 60 outils, ${T.length - m40.length} sur 40`);
for (const [q, t] of m60) console.log('  ✗60', q, '→', t); for (const x of m40) if (!m60.includes(x)) console.log('  ✗40', x[0], '→', x[1]);
if (process.env.STRICT !== '0' && m40.length) process.exit(1);
process.exit(0);
