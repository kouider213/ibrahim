/**
 * 27/12 : « façon de parler → outil ». Les cerveaux gratuits ne reçoivent que 40 à 80 outils sur 320, choisis par mots communs avec la
 * description. « je suis garé où ? » ne partage aucun mot avec « parcmetre » : l'outil n'était pas proposé (18 phrases sur 111 au test).
 * Ici, un sens reconnu = l'outil est TOUJOURS proposé. Le cerveau reste libre de ne pas s'en servir. Mots sans accents, fautes comprises.
 */
const I: Array<[RegExp, string[]]> = [
  // Corps, repas, sport
  [/\b(mang\w*|bouff\w*|graille\w*|sandwich|tacos|pizza|repas|dejeun\w*|dine\w*|diner|gouter|calories?|kcal|proteines?|shaker|whey|creatine|grignot\w*)\b/, ['forme']],
  [/\b(menus?|recettes?|courses|cuisin\w*|a manger)\b/, ['forme', 'boite_a_outils']],
  [/\b(dormi\w*|dodo|sommeil|sieste|couche[rz]?|insomni\w*|nuit)\b/, ['sommeil', 'sante']],
  [/\b(pas aujourd|mes pas|montre|cardiaque|recuperation|vfc)\b/, ['sante']],
  [/\b(peau (en trop|qui pend|relach\w*|molle|flasque|du ventre|des pecs?|des abdos)|ma peau|pli (du|de|des)|exces de peau)\b/, ['forme']],
  [/\b(seance|salle|sport|muscu\w*|entrain\w*|cardio|abdos?|pecs?|biceps|machine)\b/, ['sport_coach', 'forme', 'forme_programme']],
  [/\b(ramadan|ramdan|ftour|iftar|shour|suhoor|jeun|jeune)\b/, ['forme', 'sport_coach']],
  // 01/01/2027 : 100 outils sur sa vie (options-vie.ts)
  [/\b(mes outils|jours? ferie\w*|chevauch\w*|meme heure|creneaux?|trous? (dans|de)|(ai|j ai|jai) du temps|ou (placer|caser)|heures? de travail|heures? (je|j ai|jai) travail\w*|soirees? libres?|reste de l ?annee|fin de l ?annee|stagne\w*|mes disques|quels? disques?|maximum sur une|rendre la monnaie|monnaie (sur|a rendre)|zakat|quelle? heure (je dois )?partir|combien (de )?(jours|temps) (avant|entre|depuis)|mon stock tient|meilleur jour pour vendre|a quelle heure je vends|ca me coute par an|mettre de cote par)\b/, ['mes_outils']],
  [/\b(appris (quoi )?sur moi|tu me connais|mes habitudes)\b/, ['ma_semaine']],
  [/\b(tu me conseilles?|tes conseils|quoi ameliorer|m'?agrandir|je m'?agrandis)\b/, ['ma_semaine']],
  [/\b(nouvel homme|mon prime|ma transformation|programme 2027|pour 2027|en 2027|meconnaissable|mon (grand )?depart|mes dates|date de depart|(je|on) (pars?|part|partirai) (le|en|du|fin|debut|mi|vers|a oran|au bled)|(je|on) (rentre|reviens|revient) (le|en|du|fin|debut|vers))\b/, ['ma_semaine', 'grand_coach']],
  [/\b(veines?|veineux)\b/, ['forme', 'sport_coach']],
  [/\b(records?|charges?|souleve\w*|developpe)\b/, ['mes_records']],
  [/\b(prise de sang|analyses?|labo|bilan sanguin)\b/, ['vitalite']],
  [/\b(sens pas bien|sens mal|pas le moral|triste|stress\w*|angoiss\w*|j'?en peux plus|deprim\w*|seul)\b/, ['coeur', 'esprit']],
  [/\b(demis?|craqu\w*|manque|envie de|sevrage|palier|medicaments?)\b/, ['liberte']],
  [/\b(eau|bu|boire|litres?|verres?)\b/, ['vie', 'forme']],
  [/\b(malade|grippe|fievre|mal (a|au|aux)|douleurs?|fatigue\w*)\b/, ['sante', 'sport_coach', 'morning_routine']],
  // Famille, gens
  [/\b(mon fils|mon petit|le petit|ibrahim|bebe)\b/, ['papa_time', 'memoire_gens']],
  [/\b(ma femme|ma mere|mon pere|mes parents|fatima|en famille|la famille)\b/, ['family_care', 'memoire_gens']],
  [/\b(anniversaire|anniv|prenom de|c'?est qui)\b/, ['memoire_gens', 'memoire_client']],
  [/\b(promis\w*|promesses?|j'?ai dit que j)\b/, ['promesses']],
  [/\b(decid\w*|choisir|hesit\w*|tu ferais quoi)\b/, ['decision', 'conseil_sages']],
  // Rappels, agenda, téléphone
  [/\b(rap+el\w*|oublie pas|fais moi penser)\b/, ['schedule_reminder', 'rappel_lieu', 'mes_taches']],
  [/\b(quand j[e']? ?(arrive|pars|rentre|sors|suis|passe)|en arrivant|en partant|en passant|devant)\b/, ['rappel_lieu']],
  [/\b(reveil\w*|alarmes?|minuteur|chrono|lampe|torche|silencieux|bluetooth|wifi|luminosite|volume|mode avion|le son)\b/, ['iphone']],
  [/\b(rdv|rendez ?vous|agenda|calendrier|programme|planning|prevu|demain|aujourd'?hui)\b/, ['list_agenda_events', 'create_agenda_event', 'mes_taches']],
  [/\b(supprim\w*|suprim\w*|annul\w*|anul+\w*|enlev\w*|retir\w*)\b.*\b(rdv|rendez|agenda|evenement)|\b(rdv|rendez|evenement)\b.*\b(supprim\w*|suprim\w*|annul\w*|anul+\w*|enlev\w*)/, ['delete_agenda_event', 'list_agenda_events']],
  [/\b(deplac\w*|decal\w*|repouss\w*|avance[rz]?|chang\w*)\b.*\b(rdv|rendez|agenda|evenement|heure)/, ['update_agenda_event', 'list_agenda_events']],
  [/\b(derange\w*|silence|laisse[ -]moi tranquille|pas d'?appel)\b/, ['pause_calls']],
  [/\b(ap+el+e?r?[ -]moi|telephone[ -]moi)\b/, ['call_me']],
  [/\b(taches?|a faire|liste)\b/, ['mes_taches']],
  // Clients, voitures de location
  [/\b(libres?|dispo\w*)\b/, ['check_car_availability', 'planning']],
  [/\b(reserv\w*|location|loue\w*|louer)\b/, ['list_bookings', 'create_booking', 'update_booking', 'hors_dispo', 'planning']],
  [/\b(annul\w*|anul+\w*)\b.*\b(reserv\w*|location|client)/, ['cancel_booking']],
  [/\b(pay\w*|regl\w*|encaiss\w*|acompte|impaye\w*|doit)\b/, ['get_unpaid_bookings', 'record_payment', 'get_payment_status', 'mes_finances', 'partners']],
  [/\b(km|kilometr\w*|vidange|entretien|revision|pneus?|freins?|garage|garagiste)\b/, ['get_vehicle_maintenance', 'record_car_km', 'update_vehicle_maintenance']],
  [/\b(assurance|controle technique|carte grise|vignette|papiers)\b/, ['get_car_papers', 'set_car_papers']],
  [/\b(contrat|signature|signer)\b/, ['generate_contract', 'create_signature_link']],
  [/\b(recu|quittance)\b/, ['generate_receipt', 'anti_arnaque']],
  [/\b(permis|passeport|piece d'?identite|carte d'?identite|scan\w*)\b/, ['store_document', 'get_client_document', 'check_client']],
  [/\b(arnaque\w*|faux|fausse|louche|ccp|baridi\w*)\b/, ['anti_arnaque', 'examine_message']],
  [/\b(fiables?|serieu(x|se)|je (lui |leur )?repon\w* quoi|(mail|message|site|offre|proposition|partenariat)\b.*\b(confiance|bizarre|examine\w*|analyse\w*|verifi\w*))\b|\b(examine\w*|analyse\w*|verifi\w*)\b.*\b(mail|message|site|offre|proposition)\b/, ['examine_message']],
  [/\b(clients?|numero)\b/, ['memoire_client', 'get_client_profile', 'whatsapp_web']],
  [/\b(deux|2|double|les 2) prix\b|\bprix\b.*\b(aussi|en plus|et)\b.*\b(euros?|dinars?|da)\b|\b(affiche\w*|mets?|montre\w*|enleve\w*|retire\w*|cache\w*)\b.*\b(prix|euros?|dinars?)\b.*\b(euros?|dinars?|site|annonces?)\b/, ['double_prix']],
  [/\bimmo\w*|\bappart\w*|\bvilla|\bterrain|\bf[2-6]\b/, ['list_properties', 'reservation_bien', 'list_leads', 'record_lead', 'offre_gestion']],
  [/\b(appart\w*|villa|studio|logement\w*|maison|duplex|f[2-6])\b.*\b(libre|dispo\w*|reserv\w*|bloqu\w*|debloqu\w*|du \d|calendrier)|\b(libre|reserv\w*|bloqu\w*|debloqu\w*|demande|accept\w*|refus\w*)\b.*\b(appart\w*|villa|studio|logement\w*|duplex|f[2-6])\b/, ['reservation_bien']],
  [/\b(photos?|images?)\b/, ['send_photos', 'envoie_moi', 'get_car_photo', 'transform_image', 'photo_memory']],
  [/\b(conditions?|caution|age minimum)\b/, ['conditions_location', 'conditions_fik']],
  [/\b(options?|equipements?|carplay|android auto|isofix|camera de recul|toit ouvrant|climatis\w*)\b|\b(voiture|clio|creta|duster|jogger|appart\w*|villa|studio)\b.*\b(a|avec)\b.*\b(clim|wifi|parking|ascenseur|piscine|gps|bluetooth|radars?)\b/, ['equipements']],
  [/\bpacks?\b/, ['list_packs', 'update_pack', 'set_pack_status', 'create_pack']],
  [/\bavis\b.*\bgoogle\b|\bgoogle\b.*\bavis\b/, ['site_admin']],
  [/\b(remet\w*|recuper\w*|restaur\w*|annul\w*|retabli\w*)\b.*\b(site|suprim\w*|supprim\w*|efface\w*|corbeille|comme avant)\b|\bcorbeille\b/, ['site_admin']],
  [/\b(site|page d'?accueil|newsletter|abonnes?|mentions legales|cgv|bouton|titre|phrase|slogan)\b/, ['site_admin']],
  // Messages
  [/\b(whats? ?app|wtsp|wsp|watsap\w*|wathsap\w*)\b/, ['whatsapp_web', 'send_whatsapp_to_client']],
  [/\b(mails?|emails?|gmail|boite)\b/, ['list_emails', 'read_email', 'send_email', 'draft_email', 'manage_emails']],
  [/\b(message|dis a|dit a|previens|envoie a)\b/, ['whatsapp_web', 'send_telegram_message', 'send_whatsapp_to_client']],
  // Argent
  [/\b(gagn\w*|cash|depens\w*|vendu\w*|vend\w*|snus|velo|stock|epargn\w*|salaire|budget|de cote)\b/, ['mes_finances', 'fortune']],
  [/\b(l'?or|louis|carats?|square|dinars?|da|taux)\b/, ['gold_watch', 'convert_currency']],
  [/\b(factures?|devis|societe|nif|impots?|taxes?)\b/, ['ma_societe', 'courrier_admin']],
  [/\b(courriers?|lettre|administrati\w*|commune|mutuelle)\b/, ['courrier_admin']],
  [/\b(garantie|ticket|achete\w*|acheter)\b/, ['mes_achats', 'envoie_moi']],
  [/\b(droits?|legal\w*|la loi|patron|avocat|licenci\w*|plainte)\b/, ['avocat_de_poche', 'web_search']],
  [/\b(hostinger|railway|abonnement\w*|serveur|vps)\b/, ['billing']],
  [/\b(economis\w*|economies|moins cher)\b/, ['economies']],
  // Voiture à acheter, bruit, importation
  [/\b(audi|golf|bmw|mercedes|clio|polo|corsa|208|fiesta|seat|skoda|toyota|dacia|voiture)\b.*\b(19|20)\d\d\b|\b(trouv\w*|cherch\w*)\b.*\b(audi|golf|bmw|mercedes|polo|corsa|208|voiture)/, ['chasseur_voitures', 'achat_revente']],
  [/\b(bruit|voyant|panne|demarr\w*|fume|moteur)\b/, ['achat_revente']],
  [/\b(import\w*|douane|dedouan\w*)\b/, ['importation']],
  // Route, lieux
  [/\b(gar[eé]\w*|parking|parcmetre|stationn\w*)\b/, ['parcmetre', 'parking']],
  [/\b(resto\w*|restaurant|pharmacie|station|pas loin|a cote|autour|ouvert)\b/, ['gps_assistant', 'web_search']],
  [/\b(trajet|route|bouchons?|temps pour aller|distance|loin de)\b/, ['get_travel_time', 'get_my_location', 'gps_assistant']],
  [/\b(radars?|amende|flash\w*|pv)\b/, ['radars']],
  [/\b(meteo|temps (il )?(fait|fera)|pluie|pleuv\w*|chaud|froid|neige)\b/, ['get_weather', 'get_weather_alerts']],
  [/\b(vols?|avion|aeroport|billets?|valise|bagages?)\b/, ['travel', 'air_algerie_search', 'voyage', 'promos_air_algerie']],
  // Médias, pubs, site, PC
  [/\b(rib|iban|coordonnees bancaires)\b/, ['suivi_resa', 'ma_societe']],
  [/\b(compte (?:bancaire|en banque)|reference (?:du|des|de|sur le) virements?|numero de tva|service rendu)\b/, ['ma_societe', 'suivi_resa']],   // 02/01/2027 : « envoie le RIB à X »
  [/\b(suivi (de |des |d )?(mes |la |les )?(resas?|reservations?)|(ou|comment) en (sont|est) (mes|les|la|ma) (resas?|reservations?)|acomptes?|arrhes)\b/, ['suivi_resa']],
  [/\b(quels? jours? (marche\w*|fonctionne\w*|on a le plus|j ai le plus|il y a le plus)|etude (des|de mes|de|du) (jours?|pubs?|tiktok)|quel public|(le plus|plus) de demandes?)\b/, ['equipe_tiktok']],
  [/\b(pubs?|publicite|videos?|tik ?tok|montage)\b/, ['video_studio', 'equipe_tiktok', 'publish_to_socials']],
  [/\b(site|visites?|visiteurs?|avis|faq|blog)\b/, ['site_admin', 'get_site_analytics', 'list_reviews']],
  [/\b(pc|ordi\w*|chrome|navigateur|onglet)\b/, ['cloud_pc', 'browser_task']],
  [/\b(pdf|documents?|fichiers?|excel|tableau)\b/, ['mes_documents', 'export_excel', 'send_doc_pdf']],
  [/\b(match|foot\w*|score|ligue)\b/, ['get_football']],
  [/\b(actus?|nouvelles?|infos?|journal)\b/, ['get_news', 'web_search']],
  [/\b(priere|ramadan|aid|hijri|zakat|pourcent|pour cent|tva|combien fait)\b|%/, ['boite_a_outils']],
  [/\b(apprend\w*|espagnol|anglais|cours|lecon|revis\w*)\b/, ['prof']],
  [/\b(parle|parler|on a dit|t'?avais dit|tu te souviens|rappelle toi|souviens)\b/, ['search_conversations', 'recall_memory', 'remember_info', 'total_recall']],
  [/\b(demarch\w*|prospect\w*|entreprises?)\b/, ['prospect_autopilot', 'list_prospects', 'add_prospect']],
];
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ');
/** Outils à proposer d'office pour cette phrase (le plus de sens reconnus d'abord). */
export function intentTools(text: string): Map<string, number> {
  // Il colle les petits mots : « lordi », « limmobilier », « jai » → on lit aussi le mot sans la lettre collée
  const n0 = norm(text), t = `${n0} ${n0.split(/[^a-z0-9]+/).filter(w => /^[ldjnsmtc][aeiouh]\w{2,}$/.test(w)).map(w => w.slice(1)).join(' ')}`, out = new Map<string, number>();
  for (const [re, tools] of I) if (re.test(t)) tools.forEach((n, i) => out.set(n, (out.get(n) ?? 0) + 10 - i));
  return out;
}
export const INTENT_TOOL_NAMES = [...new Set(I.flatMap(x => x[1]))];
