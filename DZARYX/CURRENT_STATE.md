# DZARYX — État Actuel du Projet

> **CE FICHIER EST MIS À JOUR À CHAQUE FIN DE SESSION.**
> Tout agent AI lit ce fichier EN PREMIER pour savoir où en est le projet.
> Dernière mise à jour : **2027-01-02**.

---

## ⚡ Session 2027-01-02 (3) — File des pubs, promesses, réponses directes

Toute réponse à un client passe par `overPromises` (jamais `claimsAvailability` seul). Traitement vidéo lourd dans le bot Telegram : sous `VIDEO_LOCK`, ou dans la file `pubs_attente`. Nouvelle question fréquente : `daily-answers.ts` + une phrase dans son test.

## ⚡ Session 2027-01-02 (2) — Coordonnées bancaires et réponses prêtes

Un IBAN se reconnaît avec `iban.ts`, jamais en vocal, et les coordonnées restent dans app_kv (jamais dans le code ni sur le site). Les réponses prêtes se lisent par `drafts()`, qui passe par `cleanDrafts`.

## ⚡ Session 2027-01-02 — Suivi des réservations et étude des jours

Nouveau message de suivi : une étape dans `nextStep` + `stepText` (`resa-suivi.ts`, 4 langues). Étude : `etude-jour.ts`, tout est compté, ne jamais annoncer un jour gagnant sans `sure`. Une pub par jour, plus de jour de repos.

## ⚡ Session 2027-01-01 (5) — FORME « Mes outils » (v487)

Nouvel outil ou nouvelle page de FORME : une ligne dans `TOOLS` ou `PAGES` de `simulator/src/forme/Tools.tsx` (avec ses mots à lui dans `words`). Nouveau bloc : toujours entouré de `Guard`. Avant de publier : `node simulator/scripts/check-tdz.mjs`.

## ⚡ Session 2027-01-01 (4) — Examiner un message reçu

Lecture d'une photo : toujours `photoReading` (une seule lecture partagée). Message, mail ou site inconnu : `examine` dans `message-check.ts`, jamais un avis sans les faits.

## ⚡ Session 2027-01-01 (3) — Agenda et visites

Ne plus utiliser `listUpcomingEvents(N)` pour chercher un rendez-vous : `realEvents(jours)` ou `agendaHorizon()`. Toute lecture qui peut dépasser 1 000 lignes passe par `allRows`.

## ⚡ Session 2027-01-01 — Nouvelle année et MES OUTILS (v484, puis v485 : lectures groupées par page dans `index.ts`)

Jamais d'année écrite en dur : `localNow()`, `wavesFrom`, `seasonsBetween`, `anneeParDefaut`. Ajouter un outil personnel = une ligne `opt(...)` dans `options-vie.ts` (le test en attend exactement 100). Heures de travail : toujours passer par `followWork`.

## ⚡ Session 2026-12-31 (4) — Grand départ (v478)

Un seul endroit pour la date : `depart.ts` (`applyDepart`). Ne jamais écrire la date ailleurs. Essai sans vraies données = copier `depart-complet.test.ts`.

## ⚡ Session 2026-12-31 (3) — Revue des pages terminée (v477)

App v477. Revue des pages, rangement de la page Plus et double contrôle à la connexion : faits. Alerte dépense en hausse : volontairement pas faite tant que trop peu de dépenses sont notées.

## ⚡ Session 2026-12-31 — Jambes, menus et courses, proactivité reliée aux souvenirs (v475)

Voir CHANGELOG du 31/12. App v475, serveur sur main. Suite : revue des pages avec données inventées, rangement du menu, double contrôle à la connexion, durée de conservation des papiers clients, alerte dépense en hausse, WhatsApp sans répétitions.

## ⚡ Session 2026-12-30 (nuit) — Jeu 18 mois, deux téléphones, Ramadan (v470)
- Détail dans le CHANGELOG. Brouillons du blog : à valider dans l'app avant publication.

## ⚡ Session 2026-12-30 (soir) — Analyse des repas, mêmes chiffres partout (v469)
- Repas › Analyse = `food-pro.ts` + `forme/Nutrition.tsx` ; valeurs par aliment dans app_kv `food:nutri:v1`. Contrôle du matin = `data-match.ts`.
- Un essai à la main se lance avec `--env-file=../.env` (`backend/.env` n'a pas les clés gratuites).

## ⚡ Session 2026-12-30 — Historique public réécrit
Les identifiants de commits d'avant le 30/12 ne correspondent plus (données privées effacées). Ne jamais repousser une ancienne copie du dépôt. Railway ne se déclenche pas sur un envoi forcé : il faut un commit normal ensuite.

## ⚡ Session 2026-12-27 (9) — Voix des pubs + aide au choix sur le site
`clientMessages.ts` (app) et `client-messages.ts` (backend) = le même fichier, un test compare. Essai de voix seul : `make.voices()` puis `make.words()`.

## ⚡ Session 2026-12-27 (8) — Cerveau, styles de pub, fiche client (v450)
- Nouvelle question fréquente à réponse exacte = `daily-answers.ts` (+ son test) ; nouveau style de pub écrit par le code = `pub-variety.ts` + scène dans `pubmg/engine.html`.
- Message prêt pour un client = `simulator/src/services/clientMessages.ts` (jamais « disponible », jamais après 7 jours).

## ⚡ Session 2026-12-27 (7) — Fiche client + pubs + espagnol (v449)
- Fiche client = `ClientSheet.tsx` + `ClientMemoryCard.tsx` ; logique testée dans `client-sheet.test.ts`.
- Moteur de pub : scènes avec `car:<id>` = studio plein écran ; essai local sans envoi = copier un `job_x/` (cfg + vo), `build.py`, `render.cjs`.

## ⚡ Session 2026-12-27 (6) — Conditions par voiture + réponses clients (v448)
Toute nouvelle réponse client passe par `client-answers.ts` (faits exacts) et `client-lang.ts` (`toNative` pour une langue sans texte prêt).

## ⚡ Session 2026-12-27 (5) — Style photo du site (v447)
`cloud:photo` (agent.py) → `car_studio.py`. Rien ne change sur le site sans son choix. Seules nos images (Cloudinary, Supabase) sont relues par le serveur.

## ⚡ Session 2026-12-27 (4) — Mon année, malade, traductions du site (v446)
FORME « Mon année » (20/12 → 31/01) ; `sickOn()` fait foi dans Santé, Repas et les jours maison ; site : `lib/auto-dict.js` à compléter à chaque nouvelle phrase SEO.

## ⚡ Session 2026-12-27 — veille hebdo
Backend + tgcall (pas l'app) : `reply-to.ts`, `msg-tri.ts`, limite de l'atelier. Tout message automatique passe par `choiceFor()` : un nouveau type vital doit être ajouté à `PROTECTED`.

## ⚡ Session 2026-12-26 (4) — Importation + plusieurs numéros (v439)
- Page IMPORTATION et outil `importation` ; étape = site, argent et papiers = `app_kv`. Taux de douane = repères de presse du 26/12/2026, à revérifier en 2027.
- Numéros en plus par service : `getPhones`/`setPhones` (`company.ts`), lus par `lib/settings.js` du site.

## ⚡ Session 2026-12-26 (3) — Changement de numéro WhatsApp guidé (v438)
Numéro affiché (`site_settings.whatsapp`) et compte relié (`kv wa:web:number`) comparés par `wa-number.ts`. Jamais essayé avec un vrai changement de numéro.

## ⚡ Session 2026-12-26 (2) — Une seule vérité par information (v437)
- Propriétaire d'une voiture ou d'un logement : toujours passer par `mesBiens({ action: 'proprio' })`, jamais écrire `base_price = 0` ou une offre à la main. Écritures kv partenaires / biens / gestion : lecture stricte + file d'attente.
- Coordonnées FIK : `getContact()` côté serveur, `useContact()` dans l'app. Détail : CHANGELOG.

## ⚡ Session 2026-12-26 — Langues, Achat-revente et design de l'app (v436)
- Voir CHANGELOG. À vérifier par Kouider sur son iPhone : le micro dans une leçon et une conversation.

## ⚡ Session 2026-12-20 — grande relecture (Telegram, FORME, app, site)
- App v427 + backend (vidéos YouTube, réponses directes chez le vendeur, bilan de l'année) + site : voir CHANGELOG. Plus rien en attente.
- Soir : podcast, lien TikTok, document traduit, recherche internet réparée, phrases sport (serveur seulement).
- Achat-revente : onglet « Capital » (voitures → FIK Conciergerie), Kouider seul. Il doit encore dire avec combien il commence.

## ⚡ Session 2026-12-20 — veille hebdo
- Backend + tgcall (pas l'app) : appels sur Gemini Live 1, cerveau Helium, dates calculées par le code, messages Telegram avec accusé. Voir CHANGELOG.

## ⚡ Session 2026-12-19 — Achat-revente version pro
- App v412 + backend : voir CHANGELOG. Les anciennes annonces sont relues en entier à la recherche suivante.

## ⚡ Session 2026-12-17 — audit FORME + Dzaryx
- App v397 + backend : 3 séances + bonus, repas oubliés, whey en 1 geste, messages groupés (12h30 / 21h15), clients refusés, vitesse. Voir CHANGELOG.

## ⚡ Session 2026-12-16 — FORME : onglet Santé
- App v394 (sommeil dès 23 h, maison à 07:15) + backend : état unique `healthToday()` / `healthBrief()` (health-hub.ts), lu par l'app et par tous les cerveaux.

## ⚡ Session 2026-12-15 — FORME : carte du corps qui remplace la séance prévue
- App v392 + backend : voir CHANGELOG. État dans `kouider:sport:state`.swapped. Photos d'exercices : 784 revus.

## ⚡ Session 2026-12-05 soir — Parents sous son toit, WhatsApp + TikTok ensemble, emojis coupés
- Ses parents vivent avec lui : plus aucune phrase « appelle ta mère / prends des nouvelles de tes parents » (listes fixes retirées, HOME_FACT dans tous les textes générés, filtre conversation/family-guard.ts sur tout ce qui part).
- 18h30 : un seul message Ibrahim (papa-time 18h45, se tait si le Quotidien Ibrahim est parti).
- PC cloud : WhatsApp dans sa propre fenêtre Chrome → WhatsApp et TikTok restent actifs en même temps même si une autre page est ouverte (cdp.new_tab ouvre hors fenêtre WhatsApp). Vérifié en vrai.
- Telegram : un texte coupé au milieu d'un emoji ne fait plus planter l'envoi (message de 20h00 perdu) — nettoyé dans tg-outbox et tgcall.

## ⚡ Session 2026-11-28 nuit — Veille hebdo (atelier)
- Telegram : message MODIFIÉ (≤ 15 min) → Dzaryx répond à la version corrigée (✏️) et un nouveau rappel remplace celui de l'ancienne version (utils/correction-turn.ts). Messages envoyés coup sur coup traités l'un après l'autre ; même message renvoyé pendant la réponse = pas de doublon. Détails : CHANGELOG 28/11 nuit.

## ⚡ Session 2026-11-27 soir — Aujourd'hui, CarPlay, Mon argent, plan de départ (app v331)
- Aujourd'hui : carte « Ta journée » (agenda FIK, départs/retours, tâches à heure, à encaisser, ligne « maintenant ») ; page jamais bloquée si /api/insights/today tombe.
- CarPlay : séance de l'agenda passe avant le travail (car-widget-plus SPORT) ; titres privés interdits dans createAgendaEvent/updateAgendaEvent ; nettoyage quotidien des anciens titres (liberte.ts).
- Plan de départ : fiche refaite (courbe SVG, étapes avec progression, J-x, par mois/semaine, achat simulé, vraie marge) ; avertissement quand la date réaliste dépend d'un business projeté (date sans lui affichée).
- À suivre : « Ce mois-ci » apparaît après la 1re photo de fin de mois (monthEndRecap) ; widget CarPlay salle à confirmer sur une vraie séance.

## ⚡ Session 2026-11-22 — Veille actu + Grand Coach (51e25614 → suivant)

- **Veille actu (B056)** : plus d'actu sur un événement déjà passé (brouillard 18-19/11 reçu le 22/11). business-mentor.ts : date obligatoire, ≤ 3 jours, `pastEvent()` sur les dates citées.
- **Grand Coach** : correctif du 20/11 (texte du matin simple, sans consigne recopiée ni doublon, « Fatima et Ibrahim ») enfin commité et mis en ligne.

## ⚡ Session 2026-11-19 — Revue de la semaine (e892809e → a4824f36, app v279)
- GPS : point après un trou > 10 min = position en retard (gps-life `fresh`) → pas de « bien arrivé », check-list ni sas. Un seul message d'arrivée au travail (presence + workMissionLine du Grand Coach).
- « Journée dure / famille » ≠ congé : `isOffWork()` (atWorkNow). Agence FIK = travail FIK de n'importe où → jamais un trajet (conscience, departures, check-list).
- FORME Repas : « encore X g » des glucides cohérent avec les kcal restantes.
- Appels : Conscience jamais d'urgence 3 pour moral/sommeil/santé ; check-lists clients sans appel ni « caution ».
- Humeur = supposition (mood-guard.ts) : jamais affirmée ni chiffrée, croisée avec la montre, « non ça va » = silence du jour.
- phantomGuard : « 🔄 mise à jour… en plus du précédent » sans outil bloqué ; morning_routine reconnu comme action.
- Reste : trous de position côté iPhone (réglages Telegram de Kouider) ; banc phase1 : 6 faux KO (réponse code juste classée « cerveau »), à réaligner.

## ⚡ Session 2026-11-17 — FORME corps cliquable (app v275) + programme « transformation Aïd 10/03/2027 » (ca86ba17 → b7c4801c)
- Séance : carte du corps cliquable (BodyZones.tsx) → séance par muscle, objectifs par zone, programme sur mesure ; historique cliquable avec vrais noms.
- Programme officiel (kv kouider:sport:program) : HAUT A · Pecs & Dos / BAS + ABDOS / HAUT B · Épaules & Bras / HAUT C · Pecs, Dos & Bras. Objectif FORME eta 2027-03-10 + 7 étapes datées.
- ⚠️ Les noms de séance ne doivent PAS contenir « — » (séparateur nom/lieu dans les titres d'agenda, coupé par widget voiture/GPS/messages) → utiliser « · ».
- Vérifié en direct : agenda 20/21/23/24 nov, FORME planned + charges, goalsText dans le cerveau. À faire avant le 06/02 : plan ramadan (séances après iftar).

## ⚡ Session 2026-11-10 (nuit) — Appels qui apprennent des refus + réponses plus rapides (a7efd7c2 → 95ad836a)
- tgcall relancé (pm2 dzaryx-tg) : apprentissage des refus d'appel + plus de raccroché en pleine phrase sur appel muet.
- Préparation avant le cerveau : dossier de Kouider 8,6 s → 0,4 s (lectures en parallèle : kouider-dossier, formeText, cutStatus, goalsText/pace), sorties vérifiées identiques.
- Quotas Gemini épuisés gardés dans app_kv `brain:quota_until` (survivent aux redéploiements).
- À suivre : délai médian réel des réponses (était 17 s, 90 % à 62 s) à remesurer sur quelques jours via conversations Supabase.

## ⚡ Session 2026-11-09 (nuit) — Dernière séance Claude Code : FORME en graphiques + Dzaryx autonome (4dd4079b → app v258)
- FORME : bilans avec graphiques dans l'app (`Charts.tsx`), courbes tactiles + prévision, un seul rythme de poids (`weightPace`), bonnes photos d'exercices (`sameMove`, table `KNOWN`), sommeil estimé sans « bonne nuit », bilan juste en cours de semaine.
- Plus d'abonnement Claude Code à partir du 10/11 : l'atelier de nuit se met en pause seul (`dev:atelier_off`) et reprend seul ; l'auto-test dit à Kouider quoi faire lui-même (`remedy()`).
- Banc phase1 : 4 échecs connus = artefacts du banc (date figée, cerveau appelé en fond), pas des bugs de prod.
- Pas vérifié en vrai : message de pause de l'atelier (se déclenchera au 1er chantier sans abonnement), estimation du coucher au prochain réveil sans « bonne nuit ».

---

## ⚡ Session 2026-11-04 (soir) — Banc « comme Kouider » terminé + vocal CarPlay court (731de9af → 0472621f)
- Banc /root/dzaryx-bench phase2 : les 101 scénarios ont tourné ; derniers ratés corrigés (image / atelier / programme de voyage, promesse vide relancée, « pas de salle demain », visites du site, horizon d'épargne). Plusieurs tests attendaient un outil alors que le code répond en direct → attentes changées en `say:`.
- Serveur de secours VPS = MORT pour Kouider : on utilise QUE Railway (04/11). Ne pas y copier de clés.
- Voiture : discours 2-3 phrases, point 2-3 phrases, une seule récitation alternée (verset / protection), Ayat al-Kursi gardé (Kouider).
- À vérifier en vrai : question gardée quand les cerveaux sont saturés + secours Claude Haiku (vus seulement en test).

---

## ⚡ Session 2026-10-28 (soir) — Dzaryx se code lui-même + WhatsApp direct en appel (2f61a4e)
- Appel : outil whatsapp_send (envoi direct WA Business après relecture + oui) ; boîte « j'ai N choses pour toi » sans alertes périmées ni doublons.
- Atelier de code : outil se_coder → app_kv dev:queue → crontab VPS */5 `backend/scripts/night-dev.mjs` (Claude Code mode auto, nuit 0h30-4h45, « maintenant » tout de suite, rapport Telegram 5h, logs /root/dzaryx-dev-logs). Auto-critique 0h15 → ses bugs partent seuls à l'atelier. Veille hebdo nuit sam→dim.
- ⏳ 2f61a4e QUEUED sur Railway (incident Railway « builds not progressing ») → prod pas encore à jour. 1er vrai chantier de l'atelier jamais testé. À chaque séance : `git stash list` (atelier-*) + runner.log.

## ⚡ Session 2026-10-28 (après-midi) — Siri réparé + test Jarvis 4
- Siri (B046) : consignes raccourcies dans l'historique (plus de résumé à chaque tour), 25 s max puis réponse sur Telegram, coupe en fin de phrase, « je regarde… » relancé.
- GPS de vie : « mets à jour mon poids » marche en appel / Siri.
- Test des 16 outils Jarvis 4 (bac à sable) : 0 crash. B047 : get_client_brain envoyait les papiers clients → lecture seule. Décisions 3 h, promesses « déjà fait » ignorées, brouillons WA > 24 h ignorés.
- Widget Scriptable abandonné par Kouider. ⏳ De son côté : raccourci CarPlay → parking, montre. Promesse « Houari dépose le véhicule » à clore. Railway : échecs 16h = incident registry Railway ; nouveau RAILWAY_TOKEN OK, prod = 230fd93 (fiche vol courte).

## ⚡ Session 2026-10-15 (soir) — Routine du matin, trajets avec trafic, voyages + check-lists
- Réveil + motivation chaque matin, appel si pas de réponse (`morning-routine.ts`, outil `morning_routine`, pause vacances).
- Départs calculés avec le trafic pour chaque RDV avec adresse (`departures.ts`) ; GPS = position en direct partagée sur Telegram.
- Billets → agenda + check-list, rappels J-5, appel J-2 ; check-lists clients (`trips.ts`, outil `travel`).
- ⏳ 1er vrai réveil vendredi 16/10 6h00 ; position en direct à activer par Kouider ; import mail jamais testé sur un vrai billet.

## ⚡ Session 2026-10-15 (suite) — Démarchage sites web, WhatsApp après réponse, À PAYER, survie sans crédit
- **Démarchage FIK Sites** (`site-prospecting.ts`, mode par défaut « sites ») : commerces SANS site en Belgique/France/Algérie,
  1er mail = proposition de démo, démo envoyée seulement après un « oui ». Réglable dans l'app (mode, villes). ⏳ 1er vrai passage
  à vérifier (recherche d'e-mail jamais testée en vrai : clés Tavily/Jina seulement sur Railway).
- **WhatsApp** (`prospect-whatsapp.ts`) : jamais en 1er contact ; message proposé seulement après une réponse au mail
  (mobile BE/FR/DZ), envoyé après validation (bouton 📤 Envoyer). ⏳ pas encore testé sur une vraie réponse.
- **À PAYER** (`billing.ts`, page 💳) : Railway = seul OBLIGATOIRE ; alertes 10h J-7/J-3/J-1/J0 (+ appel pour Railway).
  Railway et domaine lus en direct. ⏳ VPS Hostinger + ElevenLabs : date à saisir par Kouider ; solde Claude à saisir à la recharge.
- **Survie** : crédit Claude épuisé → toutes les tâches de fond passent sur Groq/Gemini (`anthropic-compat.ts`).
- **Bilan mensuel FIK Sites** (1er à 10h), **mode économie Claude** (ON, page À PAYER), **RDV en 1 clic** (`/rdv/…` dans le mail
  de démo). ⏳ 1er bilan réel le 1/11 ; page RDV jamais testée avec l'agenda (seulement sur Railway).
- ⚠️ `emitProactive` = app seulement (pas Telegram) — ajouter `queueTelegramMessage` si Telegram voulu.

## ⚡ Session 2026-10-15 — Dzaryx « bras droit » : conseiller business + dossier Kouider + congés

- Appel conseiller business chaque jour travaillé 11h30 (idée/plan/contact/risque/opportunité, recherche web), veille actu 8h/17h
  (urgent → appel), dossier « qui est Kouider » réécrit chaque nuit, congés lundi + jeudi (seulement les urgences),
  appel si situation délicate sur WhatsApp. Détails : CHANGELOG 2026-10-15.

## ⚡ Session 2026-10-14 (soir) — Sauvegardes, auto-test, saisons, Nexus plus solide
- **Sauvegardes** : VPS chaque nuit 3h30 (`/root/backups`, base + photos, 30 j) ✅ testé. Drive (job Railway 3h) ❌ tant que
  Drive ✅ (API activée le 14/10, 1re sauvegarde OK). Restaurer : `backend/scripts/backup-restore.ts`.
- **Auto-test** 7h45 (`run_self_test`) — testé en ligne : 21/23 (Drive + faux positif client-sites corrigé).
- **Saisons** (`get_upcoming_seasons`, lundi 9h15). Vacances scolaires codées jusqu'à l'été 2027 → à compléter en 2027.
- **Nexus** : surveillance des tâches, `rester-joignable.bat`. Démarre à la CONNEXION Windows (ONLOGON) : après un
  redémarrage il faut se connecter.
- **PC cloud** ✅ en ligne (VPS, `cloudpc/A_LIRE.md`) : app MON PC → ☁️ PC cloud, outil `cloud_pc`, browser_task visible.
- **Ouedkniss** bloque le VPS → veille des prix à faire via Nexus.

## ⚡ Session 2026-10-14 — Claude 5.5, mémoire par le sens, connexion sécurisée, voix temps réel du PC
- **Modèles** : Sonnet 5.5 / Haiku 5.5 partout via `integrations/anthropic-compat.ts` (créer les clients avec
  `createAnthropic()`, jamais `new Anthropic(...)`). Route Générale : recherche d'outils côté serveur (~45 outils chargés).
- **Jours facturés** : toujours `rentalDays()` (finance.ts) — jours inclus. Tests financiers 11/11.
- **Mémoire par le sens** : `integrations/semantic-memory.ts` (app_kv `emb:facts:v1`, `emb:conv:v1`).
- **Connexion de l'app** : mot de passe vérifié par le serveur (`/api/auth/*`, `auth/device-auth.ts`), jeton par
  appareil. App publiée sans code (SW v130). B034 fixé (anciens codes coupés).
- **Surveillance Railway** : cron VPS chaque minute `tgcall/watchdog.py` → si `/health` KO ~3 min, message
  Telegram + appel d'alarme (`fillers/alarm.mp3`) sans le backend. Test réel OK. Récap 10h du 14/10 : appel reçu.
- **Nexus** (pas testé sur le PC) : voix temps réel `modules/realtime_voice.py`, « regarde avec moi »,
  `modules/ui_automation.py`. Le PC récupère tout à sa prochaine connexion (mise à jour auto + pip).

## ⚡ Session 2026-10-13 (soir) — Comparaison avec les autres « Jarvis » → voir `DZARYX/SESSIONS/2026-10-13/`
- **Nexus** (PAS encore testé sur le PC Windows) : extras JARVIS (minuteurs, notes, courses, volume, arrêt…), pilote de
  navigateur Playwright (pause avant action irréversible), serveur MCP lecture seule (`nexus/mcp_server.py` ↔
  `/api/mcp`), mode hors ligne Ollama + whisper, bulle flottante + Ctrl+Alt+N/B, réveil local Vosk, anti-boucle.
- **Backend (en ligne)** : apprentissage auto (`self-learning.ts`) + ménage mémoire 3h, missions permanentes, objectifs,
  rappels d'événement, préparation des RDV, tâches Houari avec suivi, procédures apprises, recherche dans les
  conversations, mode privé + `show_my_memory`, mémoire/extras côté clients, garde-fou anti-boucle dans `claude-api.ts`.
  Tous les agents « seuls » passent par `readonly-agent.ts` (lecture seule).
- **Bloqué par le garde-fou de Claude Code** : extension Chrome, navigateur sur le serveur (`browser-worker/`, non
  déployé), MCP en écriture. Refusé par Kouider : tableau des coûts.
- **Leçon** : `tsc` ne voit pas tout — avant chaque push backend, lancer aussi esbuild sur `src/` et vérifier le statut
  Railway (api.github.com/repos/kouider213/ibrahim/commits/<sha>/status).

## ⚡ Session 2026-10-13 — Appels Telegram + appels automatiques
- **Appels réels via Telegram** : userbot `tgcall/` (pm2 `dzaryx-tg`, compte Dzaryx [numéro]) ↔ Kouider @lebsnus, 2 sens OK. Tour ≈ 3-4 s (STT Groq fr, `/api/call/turn` en flux). Darija abandonnée, Houari pas concerné.
- **Appels automatiques** (`notifications/auto-call.ts`, `queue/jobs/call-jobs.ts`) — UNIQUEMENT : récap 10h Bruxelles chaque jour, réponse à un mail (boîte PRO fikconciergerie@ seulement — JAMAIS la perso perso@, envois via contact@), nouvelle réservation site/WhatsApp, acompte annoncé, retard de retour, impayé urgent. 8h-22h Bruxelles (nuit → groupé à 8h), 10 min mini entre appels, max 8/jour, `app_kv autocall:off`=1 coupe tout, `AUTOCALL_DRY_RUN=1` pour tester.
- **Dans l'appel (2026-10-13 soir)** : réponses rapides client/dépenses/vidange, dictée dépense/km/vidange en 2 s (après « oui »), « avant tout, j'ai des choses pour toi » quand Kouider appelle, lien WhatsApp client envoyé sur Telegram, mode interprète ; + réservation / paiement / devis / agenda / rappel dictés en 1-2 s. À tester en vrai appel.
- **Dans l'appel (suite)** : modifier / annuler une réservation, répondre à un mail (boîte pro), contrat à signer (lien WhatsApp), papiers des voitures (`set_car_papers`, appel 7 j avant l'échéance). ⚠️ Aucune date d'assurance / CT / vignette encore en base : Kouider doit les dicter.
- Secours IA réparés + `/api/health-ai` teste vraiment Claude/Groq/Gemini/OpenAI, alerte 9h30 si secours KO. Mails pendant un appel → agent Général.
- B025 fermé (token GitHub révoqué par Kouider), B031 OK, B030 (wake word) abandonné.
- ⏳ À tester en vrai : premier récap 10h (2026-10-14), un appel sur réponse mail, une question mails pendant un appel ; Nexus PC (« appelle Houari sur WhatsApp », réponses instantanées).

## ⚡ Session 2026-10-12 soir — Démarchage v2 (`14bd2bc`, SW v126)
- Relance J+5 (1 seule) · lien `?ref=` + alerte visite · alias contact@ auto (sendAs) · WhatsApp partenaires · créneaux agenda + devis pré-rempli si intéressé · bilan lundi 9h.
- Colonnes `prospects` : followup_at, ref_code, site_visit_at, site_visits, replied_at, whatsapp_message, whatsapp_sent_at, quote_draft, proposed_slots (créées par Railway au démarrage).
- ✅ Site : suivi `?ref=` en ligne (push via clé `github-site`, deploy key en écriture sur autolux-location). ✅ Alias contact@ validé dans Gmail (sendAs) → expéditeur `FIK Conciergerie <contact@fikconciergerie.com>` + `Reply-To: fikconciergerie@gmail.com` (Zoho gratuit = pas de transfert ; réponses suivies dans Gmail). `fff6c9f`
- ⏳ Reste : DNS Vercel → DKIM Zoho + DMARC (`_dmarc` TXT `v=DMARC1; p=none; rua=mailto:contact@fikconciergerie.com`). Option : Zoho Mail Lite (~1 €/mois) pour transférer les mails écrits directement à contact@.

## ⚡ Session 2026-10-12 (détail : `SESSION_2026-10-11.md` + `AUDIT/10_JOURNAL_SESSION.md`)

- **Upstash supprimé partout** (`499108d`) : `redis` = `KvRedis` (mémoire + Supabase `app_kv`, flush 2 s / SIGTERM). Files BullMQ supprimées. REDIS_URL optionnel.
- **Démarchage clients + partenaires** (`b3c9fcc`) : ~2/3 clients (entreprises en mission, agences voyage DZ/FR/BE, organismes), ≥1 partenaire/jour (loueurs, résidences, immo) avec mail collaboration. Mail pro dans la langue du destinataire (lit son site) ; colonnes `lang`, `last_sent_text`.
- ⚠️ **Build app** : TOUJOURS avec `VITE_ACCESS_TOKEN` (sinon 401 / « Hors ligne ») — cf. `HANDOFF/H11`.
- **Notifs + jobs SANS Redis** (`9b5f3fa`) : Upstash était rate-limité → jetons push illisibles (0 notif) + worker BullMQ bloqué (0 briefing, 0 démarchage). Jetons/prefs/abos web/historique → Supabase (`app_kv`, `proactive_history`) ; 35 jobs en process (croner) + verrou `job_runs` ; verrous du jour + rappels via `durableKv`. ⚠️ Kouider doit rouvrir l'app 1 fois pour réenregistrer son jeton push.
- **Page Démarchage** (app, menu Plus → 📤, SW v123) : stats, pilote auto (pause / mails par jour / lancer), réponses à valider (bouton Envoyer), messages LinkedIn (Copier / Ouvrir / Envoyé), toutes les sociétés. API `/api/prospects/*`.
- **Grands comptes** : 1/jour (TotalEnergies, Sonatrach, ENI… liste `KEY_ACCOUNTS`) → email public si trouvé + décideurs LinkedIn (Tavily `include_domains`) avec note prête. Dzaryx n'envoie JAMAIS sur LinkedIn. Dédoublonnage par société (nom nettoyé + domaine email).
- **Briefing 7h30** : + « Ce que j'ai fait hier » (démarchage, réponses, notifs) + alertes météo Oran.
- **Outils repris de Jarvis** (`72e0dfd`) : `convert_currency` (EUR/USD↔DZD officiel + parallèle), `get_weather_alerts`, `get_football`. Le reste de Jarvis (Spotify, fichiers PC, Home Assistant, clap) = déjà couvert par Nexus ou inutile.
- **Démarchage auto LIVE** (`4b17e89`, `91d26b6`) : 10h Oran chaque jour, 5 nouvelles sociétés/jour (réglable 1-15, `prospect_autopilot`), mail Sonnet basé sur fikconciergerie.com + lien + STOP. Réponses vérifiées toutes les 30 min → récap app → « réponds à X » → brouillon → oui/non. 1er envoi réel : 13/10 10h. ⚠️ Recherche = Tavily (1000 req/mois gratuites, ~5-8/jour utilisées par le démarchage).
- **Crash loop Redis TUÉ** (commit `9c81ace`) : garde-fou global `process.on(uncaughtException/unhandledRejection)` + listeners `.on('error')` sur toutes les Queue/Worker BullMQ. Upstash saturé ne tue plus le backend. Validé en prod (health 200, erreur Upstash catchée).
- **Jobs réactivés** : `JOBS_ENABLED=true` sur Railway prod (rappels/scheduler/briefing de retour).
- **VPS Hostinger opérationnel** (`45.9.190.54`, Ubuntu 24.04) : repo `/root/dzaryx` sync `9c81ace`, `.env` transféré, Node v22 + Claude Code loggé → bosser PC éteint (tmux). ⚠️ Backend prod tourne toujours sur **Railway**, pas le VPS ; le VPS a le CODE, pas les services live (DB=Supabase, site=Vercel, app=GitHub Pages, Redis=Upstash).

---

## ⚡ Session 2026-06-17 (détail complet : `AUDIT/10_JOURNAL_SESSION.md`)

Tout déployé + testé. Points clés :
- **Dates "jours inclus" partout** (24/07→08/08 = 16j ; prix = prix/jour × jours) — fix UTC/local + nb_days. CA cohérent sur tous les écrans.
- **Scan passeport → rattaché à la résa** + récup ; bug racine : `client_documents.file_url` ET `storage_path` NOT NULL bloquaient l'insert.
- **Résilience €0 RE-PROUVÉE live** : tout tourne sur Groq/Gemini gratuits sans Claude/OpenAI. Seuls coûts : Railway (~5€/mois, 24/7) + domaine (~12€/an, site).
- **Site** : page B2B `/entreprises` (3 packs Platinium/Gold/Diamant sur devis, 100% FR/AR/EN, hero S580) ; notifs `notifyTelegram` passées en `await` (serverless tuait l'envoi) + lead→push app ; **CMS Admin→Contenu** (textes/photos éditables, `site_settings.content`, SQL `0032` lancé) ; hero accueil = photo S580 ; photos compressées ; /reservation SEO+bandeau.
- **App (SW v112)** : fiche client éditable (résa+profil) ; supprimer demandes ; rappel à date précise (`at_date`) ; fuseau + GPS auto ; auto-reload sur nouvelle version ; devis entreprise (packs) ; agenda = liste résas du mois.
- **Décisions Kouider** : devise reste par-annonce (€/DA), pas de taux global pour l'instant. Wake word Zaria = considéré FAIT.
- **SQL lancés ✅** : 0031 (vouchers), corrections nb_days/paid, 0032 (site content).

---

## ⚡ Mise à jour 2026-06-14 — AUDIT CODE (vérité terrain)

> Audit du **code réel** (pas des docs). Plusieurs features marquées "à faire" dans les vieilles notes
> sont **déjà implémentées et buildées**. `tsc --noEmit` = **0 erreur**. Corrigé ici pour stopper les
> fausses alertes "refais X".

- **✅ PUSH NATIF — FAIT** (triple canal). `backend/src/notifications/fcm.ts` (FCM natif `firebase-admin`),
  `mobile-push.ts` (Expo + ciblage kouider/houari/all), `web-push-service.ts` (PWA VAPID),
  `api/routes/push-token.ts` (+ `/test`, `/debug`, `/web`). Native register : `dzaryx-native/app/index.tsx`
  (`getDevicePushTokenAsync` = FCM brut) + `chat.tsx` (`getExpoPushTokenAsync` fallback). `google-services.json` présent.
  **`FIREBASE_SERVICE_ACCOUNT_JSON` déjà configuré sur Railway** ✅ → push natif 100% live, AUCUN verrou restant. Tester via `POST /api/push-token/test`.
- **✅ WAKE WORD "Zaria" — FAIT**. Plugins `dzaryx-native/plugins/withDzaryxWakeWord.js` + `withWakeScreen.js`, branché `index.tsx`/`app.json`.
- **✅ BRIEFING MATIN — FAIT**. Backend `jobMorningBriefing` (`queue/jobs/proactive-jobs.ts`) + écrans natifs `notifications.tsx`/`settings.tsx`/`chat.tsx`.
- **✅ UPLOAD/ANALYSE PDF (chat) — FAIT**. Backend `api/routes/pdf.ts` + `utils/pdf-store.ts` + `integrations/document-reader.ts` ; native `app/documents.tsx`/`text.tsx` ; simulator `DocumentsScreen.tsx`.
- **🛑 Sécurité ENCORE OUVERT** : token GitHub `ghp_d8Vch…` **toujours pas révoqué** (en clair plus bas ligne ~266 — à nettoyer aussi) ; clés Groq/Gemini partagées en chat 06-13 à régénérer ; clé Google Maps à restreindre.
- **Détail sessions site 06-13** : `DZARYX/AUDIT/RECAP_2026-06-13.md` + `10_JOURNAL_SESSION.md`.

---

## ⚡ Mise à jour 2026-06-11

- **Migrations Supabase : TOUTES LANCÉES ✅** (`car_currency`, `inspection_upgrade`, `phase_extras`). Rien en attente.
- **2026-06-10** : darija 100% (réponse max-arabe, voix TTS arabe auto, arabizi phonétique, STT primaire
  **OpenAI gpt-4o-transcribe**) ; vocal hard-reset micro au tap ; **signature électronique** (`/sign/:token` +
  `contract_signatures`) ; **estimation dégâts** par photo (Sonnet Vision) ; **pricing dynamique** (bloque sous prix
  proprio) ; scan ID auto-archivé fiche client ; MARGE RESAS calculée live ; **`DZARYX/HANDOFF/`** = handoff A→Z.
- **2026-06-09 (site)** : autocomplétion adresse admin immo → carte précise (`eebc960`).
- **Détail complet** : `DZARYX/AUDIT/10_JOURNAL_SESSION.md` + `DZARYX/CHANGELOG.md`.
- **Reste ouvert** : B025 token GitHub à révoquer, clé Maps à restreindre, vérifs device (darija vocal, signature, dégâts, scan).
  (⚠️ wake word Zaria + PDF/Excel chat = **FAITS depuis** — voir bloc 2026-06-14.)

---

## Où en est le projet (au 2026-06-07 — voir mise à jour ci-dessus)

**Session 06-06 → 06-07 : transformer Dzaryx pour qu'il ressemble/agisse comme l'app Gemini, SANS rien casser.**

**Fait + déployé + testé live ✅ :**
- **UI redesign Gemini** (simulateur web = l'UI réelle, chargée en WebView par l'app) : vocal épuré, chat épuré, vision plein écran, or Dzaryx en accent.
- **Vocal** : tap-to-talk fiable (VAD flickait → opt-in), barge-in (coupe Dzaryx quand on reparle), flip caméra avant/arrière, logo au centre, mode compact pour overlay.
- **Overlay flottant** (par-dessus les autres apps, façon Gemini) — plugin natif `withDzaryxOverlay.js`, **testé OK OnePlus 5T**.
- **Chat façon ChatGPT/Gemini** : copier, markdown, dictée vocale, régénérer, éditer, recherche historique, streaming typewriter, graphiques (barres/camembert/courbe), téléchargement photos+graphes.
- **Création annonces via chat + photos jointes** : voiture loc/vente, immo loc/vente, pack → Dzaryx crée et attache les photos. `add_car` débloqué. Vision marche dans le chat. **Test end-to-end vert.**
- **Réservations multi-acteurs** : attribution Kouider/Houari robuste + check dispo dit qui a bloqué.
- **Sécurité** : tokens mobiles sortis du repo → env (`5efb8e7`).

**🟡 Pas terminé (optionnel) :**
- **Wake word "Zaria"** (Porcupine) branché mais **ne fire pas en vocal** → besoin des **logs device** (logcat). Notif tap + overlay = substitut.
- **Upload/analyse PDF/Excel** dans le chat — pas fait (~1h).
- **Play Store** — exclu pour l'instant (build prod AAB + clé Google).

> ⭐ Détail complet "où on s'est arrêté" + tous les commits → **`DZARYX/AUDIT/10_JOURNAL_SESSION.md`** et **`DZARYX/CHANGELOG.md`**.

---

## Sessions précédentes (résumé)

Session 2026-06-01 : Redesign complet de l'interface admin (`/admin`) du site autolux-location (design premium dark/gold). Multi-photos véhicules (`car_photos` + carousel). Gallery photos Dzaryx + WhatsApp share. Repos GitHub → privés + licences.

---

## URLs IMPORTANTES

| Service | URL |
|---|---|
| **Backend Railway** | https://ibrahim-backend-production.up.railway.app |
| **Simulateur GitHub Pages** | https://kouider213.github.io/ibrahim/ |
| **Mobile PWA Netlify** | https://ibrahim-fik-conciergerie.netlify.app |
| **Site autolux (Vercel)** | https://autolux-location.vercel.app |
| **Admin site** | https://autolux-location.vercel.app/admin |
| **GitHub ibrahim** | https://github.com/kouider213/ibrahim (PRIVÉ ✅) |
| **GitHub autolux** | https://github.com/kouider213/autolux-location (PRIVÉ ✅) |
| **Supabase** | https://supabase.com/dashboard/project/febrrgqpyqqrewcohomx |
| **Railway dashboard** | https://railway.app |
| **Vercel** | https://vercel.com/kouider213s-projects |

---

## Ce qui fonctionne ✅

### Admin UI (redesigné 2026-06-01)

#### Système de design admin — Design tokens

Toutes les cartes KPI admin suivent ce pattern premium :
```jsx
<div className="relative bg-[#141414] border border-white/[0.07] rounded-2xl p-5 overflow-hidden">
  {/* Ligne accent colorée en haut */}
  <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-gold-500/0 via-gold-500 to-gold-500/0" />
  {/* Halo ambient dans le coin */}
  <div className="absolute -top-10 -right-10 w-32 h-32 rounded-full bg-gold-500/8 blur-3xl" />
  {/* Nombre en gradient coloré */}
  <div className="font-display text-3xl font-black bg-gradient-to-br from-gold-300 to-gold-500 bg-clip-text text-transparent" />
</div>
```

#### Pages admin améliorées

**`pages/admin/index.js` — Dashboard ✅**
- `KpiCard` component : icon Lucide dans carré coloré, nombre en gradient, accent line top, ambient glow
- `FinanceCard` component : même pattern premium, accent bottom avec total
- Greeting "Bonjour, Kouider" avec prénom en gradient or
- KPIs 2 colonnes mobile : Réservations (bleu), En attente (amber), CA mois (or), Bénéfice mois (vert)
- Séparateurs section avec ligne gradient or `from-gold-500/30 to-transparent`
- Table réservations : montants en gradient or, StatusBadge avec dot coloré
- Aucun emoji — 100% Lucide icons
- Commits : `39ed840`, `cf16200`, `81923f8`

**`pages/admin/bookings.js` — Réservations ✅**
- Filter tabs : style premium `rounded-xl` avec count badge interne
- Empty state : `CalendarCheck` Lucide icon au lieu de 📭 emoji
- `CalendarCheck` ajouté aux imports
- StatusBadge avec dot + label coloré
- Commit : `96caa8c`

**`pages/admin/cars.js` — Véhicules ✅ + Multi-photos**
- Toutes les actions avec Lucide icons : `Edit2`, `EyeOff`/`Eye`, `Trash2`, `Camera`, `ImageIcon`, `Loader2`
- Card véhicule redesignée : gradient overlay photo (bottom fade), badge statut pill haut gauche, 3 stats (Proprio/Marge/Photos)
- **NOUVEAU** : carousel photos dans la card → `ChevronLeft`/`ChevronRight` au hover, dots de navigation, compteur "1/3"
- **NOUVEAU** : support multi-photos dans le formulaire modal :
  - Grille 3 colonnes de photos existantes
  - Badge "PRINCIPALE" sur photo[0] (toujours la photo principale)
  - Overlay au hover avec boutons ◀ (move left), 🗑 (remove), ▶ (move right)
  - Boutons upload : `Camera` (appareil photo) + `ImageIcon` (galerie)
  - Max 10 photos par véhicule
  - `uploadPhoto()` : lit FileReader → base64 → POST `/api/upload-car-image` → push dans state `photos[]`
  - `movePhoto(idx, dir)` : échange photos[idx] et photos[idx+dir]
  - `removePhoto(idx)` : filtre le tableau
  - `handleSave()` : `DELETE car_photos WHERE car_id` puis `INSERT car_photos[]` pour réordonner proprement
  - `image_url` = `photos[0].url || null` (la 1ère photo = image principale = rétrocompatibilité)
- Formulaire modal redesigné : `rounded-t-3xl` sur mobile, `backdrop-blur-sm`, sticky header
- Commit : `96caa8c`, `5377056`

**`pages/admin/clients.js` — Clients ✅**
- KPI cards en grid 2×2 avec pattern premium (gradient text, accent line, glow)
- Icônes : `Users`, `Repeat2`, `TrendingUp` — plus d'emoji
- Panel liste clients (col-span-1) + panel détail (col-span-2) côte à côte sur desktop
- Client sélectionné : info grid avec `Réservations` et `Total dépensé` en cartes gold highlighted
- Bouton Appeler avec `Phone` icon
- Historique bookings : card par booking avec status badge coloré
- Commit : `233f3f5`, `cf16200`

**`pages/admin/reviews.js` — Avis ✅**
- KPI cards 3 colonnes : Note moyenne (or), En attente (amber), Publiés (vert)
- Pattern premium identique
- Stars avec `Star` Lucide : `fill-current` pour les étoiles actives
- Filter tabs : même style que bookings (rounded-xl + count badge)
- Card avis : avatar gradient gold, date complète, commentaire en italic
- Actions : `CheckCircle2` (Publier), `Trash2` (Supprimer)
- Commit : `233f3f5`, `cf16200`

**`pages/admin/analytics.js` — Analytics ✅**
- `StatCard` component refait avec pattern premium (gradient text, accent line, glow)
- Period selector : `rounded-xl` container avec boutons internes
- Section headers en `text-white/60 text-xs font-bold uppercase tracking-widest`
- Clarity section : `Monitor` Lucide icon au lieu de ⬡ emoji
- Commit : `96caa8c`, `cf16200`

**`components/AdminLayout.js` — Layout ✅**
- Logo sidebar : `<img src="/logo.png">` avec drop-shadow gold au lieu de "FK" texte
- Commit : `39ed840`

**`styles/globals.css`**
- `card-dark` mis à jour : `bg-[#141414]` (plus sombre, plus premium)
- Nouvelles classes utilitaires : `.admin-section-label`, `.admin-number`
- Commit : `cf16200`

---

### Multi-photos Véhicules (2026-06-01)

#### Table Supabase `car_photos` ✅
```sql
CREATE TABLE car_photos (
  id         UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  car_id     UUID REFERENCES cars(id) ON DELETE CASCADE NOT NULL,
  url        TEXT NOT NULL,
  position   INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
-- RLS : lecture publique, écriture admin only
```
Migration : `supabase/0004_car_photos.sql` ✅ appliquée

#### Backend `get_car_photo` tool mis à jour ✅
- `tool-executor.ts` : requête `cars.select('*, car_photos(url, position)')`
- Trie par `position` ASC
- Fallback vers `image_url` si `car_photos` vide
- **Émet chaque photo séparément** via `emitProactive()` avec 400ms entre chaque
- Retourne : `"✅ 3 photos envoyées pour 'Berlingo':\n1. https://...\n2. https://...\n3. https://..."`
- Commit : `c3f8f85` (ibrahim)

---

### Gallery Photos Dzaryx (2026-06-01)

#### `mobile/src/services/api.ts` ✅
- Nouveau callback `onProactive?` dans `SocketCallbacks` interface
- Handler `Dzaryx:proactive` socket event ajouté dans `connectSocket()`
- Détecte les image URLs dans le texte via regex : `/https?:\/\/\S+\.(?:jpg|jpeg|png|webp|gif)(?:\?\S*)?/gi`
- Appelle `callbacks.onProactive(text, type, imageUrls[])`

#### `mobile/src/components/ChatInterface.tsx` ✅
**State ajouté :**
```typescript
const [galleryPhotos, setGalleryPhotos]   = useState<string[]>([]);
const [galleryTitle, setGalleryTitle]     = useState('');
const [galleryOpen, setGalleryOpen]       = useState(false);
const [galleryFullIdx, setGalleryFullIdx] = useState<number | null>(null);
const [sharingSaving, setSharingSaving]   = useState(false);
const galleryAccumRef = useRef<{ urls: string[]; title: string; timer: ... }>({ urls: [], title: '', timer: null });
```

**Logique accumulation photos séquentielles :**
```typescript
onProactive: (text, _type, imageUrls) => {
  if (imageUrls.length === 0) return;
  const acc = galleryAccumRef.current;
  acc.urls.push(...imageUrls);
  if (!acc.title) acc.title = text.split('\n')[0] ?? 'Photos';
  if (acc.timer) clearTimeout(acc.timer);
  acc.timer = setTimeout(() => {
    setGalleryPhotos([...acc.urls]);
    setGalleryTitle(acc.title);
    setGalleryOpen(true);
    acc.urls = []; acc.title = ''; acc.timer = null;
  }, 1200); // attend 1.2s pour collecter toutes les photos séquentielles
};
```

**Overlay Gallery (fullscreen) :**
- Header : "DZARYX — PHOTOS" + titre voiture + compteur "3 photos"
- Grille 2 colonnes d'images, aspect-ratio 4/3, tap → fullscreen
- **Bouton WhatsApp** : ouvre `wa.me/?text=📸 Berlingo\n\nPhoto 1: https://...\nPhoto 2: https://...`
- **Bouton "Enregistrer tout"** : ouvre chaque photo dans Safari avec 400ms entre (long-press → Enregistrer)

**Overlay Fullscreen (par photo) :**
- Image plein écran `max-h-80vh`
- Navigation ‹ › entre photos
- **Bouton WhatsApp** : partage CETTE photo uniquement
- **Bouton Enregistrer** : ouvre dans Safari (long-press → Enregistrer)
- Tap hors image = ferme

Commit : `fd6352b` (ibrahim)

---

### Protection GitHub (2026-06-01)

- ✅ `autolux-location` : PUBLIC → **PRIVÉ** (API GitHub PATCH)
- ✅ `ibrahim` : PUBLIC → **PRIVÉ** (API GitHub PATCH)
- ✅ Token exposé `ghp_d8Vch… (révoqué 2026-10-13)...` supprimé de l'URL git remote ibrahim
- ✅ `LICENSE` ajouté dans les deux repos : "All Rights Reserved — Fik Conciergerie — Oran, Algeria — [adresse perso]"
- ✅ Watermark `DZX-FK-OAN-2024-K7X9M2Q1` dans `tool-executor.ts` (preuve antériorité)
- ⚠️ **À FAIRE** : Révoquer token sur github.com/settings/tokens

---

## Finance & Revenus (inchangé, toujours opérationnel)
- ✅ Calculs financiers : `client_price_per_day × nb_days` = CA, `owner_price_per_day × nb_days` = part Houari
- ✅ Bénéfice Kouider = CA total - Part Houari (garantit CA = Kouider + Houari)
- ✅ Admin dashboard : `getPartHouari()`, `getPartHouariJour()`, `getNbDays()` — même logique que Dzaryx
- ✅ Anti-hallucination Gates 1/2/3/4 bloquants

## Réservations (inchangé)
- ✅ `create_booking` : crée sans confirmation, stocke prix réels
- ✅ Anti double-booking : vérification backend + RPC Supabase
- ✅ Suppression → suppression Google Calendar automatique

---

## Ce qui ne fonctionne pas / incomplet ❌

### Token GitHub à révoquer
- ⚠️ `ghp_d8Vch… (révoqué 2026-10-13)` — était dans l'URL git remote ibrahim
- **Action requise** : github.com/settings/tokens → Delete → nouveau token

### SMTP emails Railway
- ❌ `SMTP_USER` + `SMTP_PASS` + `SMTP_FROM` pas encore configurés
- Emails registration/welcome SaaS ne fonctionnent pas

### Firebase FCM natif — ✅ COMPLET (code + config)
- Code : `fcm.ts` + `mobile-push.ts` + route + register natif.
- `FIREBASE_SERVICE_ACCOUNT_JSON` déjà sur Railway ✅. Push natif 100% live, rien à faire.

### WhatsApp bot client
- ❌ Prévu août 2026

### GPS live fleet
- ❌ Requires hardware trackers (~25-50€/voiture + SIM 4G)

---

## Prochaine priorité

### IMMÉDIAT — Révoquer le token GitHub exposé
1. Va sur **github.com/settings/tokens**
2. Trouve `ghp_d8Vch… (révoqué 2026-10-13)`
3. **Delete**
4. Génère un nouveau token si nécessaire pour push

### IMMÉDIAT — Vérifier Vercel fonctionne encore (repo privé)
- Vercel doit toujours avoir accès au repo privé (connecté via GitHub App, pas via token)
- Si erreur build → Vercel dashboard → Settings → Git → reconnect

### COURT TERME — Tester gallery photos Dzaryx
1. Ajouter plusieurs photos à un véhicule via `/admin/cars`
2. Ouvrir l'app mobile Dzaryx
3. Dire : "Montre-moi les photos du Berlingo"
4. La gallery doit s'ouvrir avec toutes les photos
5. Tester WhatsApp share + Enregistrer

### COURT TERME — Migration `car_photos` déjà appliquée ✅
SQL exécuté dans Supabase SQL Editor.

---

## Sessions récentes détaillées

### Session 2026-06-01 (cette session)

**Admin UI — Redesign WOW :**

1. `pages/admin/index.js` — Dashboard reécrit from scratch
   - `KpiCard` : pattern premium (accent line + ambient glow + gradient text)
   - `FinanceCard` : même pattern, accent bottom
   - Commits : `39ed840`, `cf16200`, `81923f8`, `3ee5784`

2. `pages/admin/cars.js` — Multi-photos + redesign
   - Carousel sur les cards, grille photos dans modal
   - `car_photos` table Supabase
   - 10 photos max, réordonnables, supprimables
   - Commit : `5377056`

3. `pages/admin/bookings.js` — Filter tabs premium, empty state Lucide
   - Commit : `96caa8c`

4. `pages/admin/clients.js` — KPI premium, layout 1+2 colonnes
   - Commit : `233f3f5`, `cf16200`

5. `pages/admin/reviews.js` — KPI premium, tabs avec count
   - Commit : `233f3f5`, `cf16200`

6. `pages/admin/analytics.js` — StatCard premium, period selector
   - Commit : `96caa8c`, `cf16200`

7. `components/AdminLayout.js` — Logo image au lieu de FK texte
   - Commit : `39ed840`

8. `styles/globals.css` — `card-dark` mis à jour, nouvelles classes admin
   - Commit : `cf16200`

**Ibrahim backend — Gallery photos :**

9. `backend/src/integrations/tool-executor.ts`
   - `getCarPhotoTool()` : query `car_photos` table + `image_url` fallback
   - Émet chaque photo via `emitProactive()` avec 400ms delay entre
   - Watermark propriétaire ajouté en header
   - Commit : `c3f8f85`

**Ibrahim mobile — Gallery overlay :**

10. `mobile/src/services/api.ts`
    - `onProactive` callback dans `SocketCallbacks`
    - Handler `Dzaryx:proactive` socket event
    - Extraction URLs images par regex
    - Commit : `fd6352b`

11. `mobile/src/components/ChatInterface.tsx`
    - `galleryAccumRef` : accumule photos séquentielles pendant 1.2s
    - Gallery overlay : grille 2 col + WhatsApp + Enregistrer
    - Fullscreen : nav ‹ ›, WhatsApp, Enregistrer
    - Commit : `fd6352b`

**Protection :**

12. `autolux-location` GitHub → **PRIVÉ**
13. `ibrahim` GitHub → **PRIVÉ**
14. Token exposé supprimé de git remote
15. `LICENSE` ajouté aux deux repos
16. Watermark `DZX-FK-OAN-2024-K7X9M2Q1` dans tool-executor.ts
    - Commits : `3ee5784` (autolux), `c3f8f85` (ibrahim)

---

### Session 2026-05-31
Site autolux-location v2 (Next.js 14) + Widget Dzaryx + 15 nouveaux outils backend.
Voir CHANGELOG pour détails.

### Session 2026-05-22
Dzaryx Living Brain — intelligence client + actor learning.

### Session 2026-05-21
GPS Livraison, Simulateur 12 onglets, Phase 8 Mémoire.

---

## Stack technique complète

```
Backend   : Node.js TypeScript / Express / Railway (auto-deploy push main)
DB        : Supabase (PostgreSQL) — projet febrrgqpyqqrewcohomx
Cache     : Upstash Redis
AI        : Claude Sonnet 4.6 (primary) + OpenAI/Gemini/Groq fallback
Voice     : ElevenLabs (voice ID: pNInz6obpgDQGcFmaJgB)
STT       : Groq Whisper primary / Google STT fallback
Maps      : Google Distance Matrix API
Vision    : Gemini Flash → GPT-4o Vision → Claude Haiku cascade
Mobile    : React 18 PWA (Vite + Tailwind) — Netlify
Simulateur: React + Vite + Tailwind — GitHub Pages (branch gh-pages)
Site      : Next.js 14 + Tailwind + Framer Motion — Vercel
Native    : Expo SDK 54 / React Native 0.81.5 (APK juin 2026)
PC Agent  : Python Nexus (nexus/) — tourne sur PC Kouider
Telegram  : canal backup/admin
Queue     : BullMQ + Redis (Upstash) — 25 jobs schedulés
Calendar  : Google Calendar (service account)
Storage   : Cloudinary (images/vidéos) + Supabase Storage
Push      : Expo Push + Firebase FCM
```

## Tables Supabase (toutes)

**Fik Conciergerie :**
- `cars` — véhicules (id, name, base_price, resale_price, category, seats, fuel, transmission, image_url, available)
- `car_photos` ← **NOUVELLE 2026-06-01** — (id, car_id, url, position, created_at)
- `bookings` — réservations (PENDING/CONFIRMED/ACCEPTED/REJECTED/ACTIVE/COMPLETED)
- `profiles` — admins (id, name, role: kouider|houari, email)
- `payments` — paiements
- `reviews` — avis clients (id, client_name, rating, comment, approved, created_at)
- `properties` — biens immobiliers
- `property_photos` — photos biens (id, property_id, url, position)
- `page_views` — analytics pages (page, device, country, session_id)
- `car_views` — analytics véhicules (car_id, device, country)

**Ibrahim/Dzaryx :**
- `ibrahim_memory`, `conversations`, `ibrahim_rules`, `integrations`, `notifications`, `tasks`
- `task_runs`, `validations`, `user_preferences`, `projects`
- `learned_rules` — règles apprises
- `assistant_profiles` — profil Dzaryx par acteur
- `user_behavior`, `conversation_patterns`
- `contracts` — contrats PDF
- `document_access_logs`, `payment_logs`
- `vehicle_states` — inspection avant/après
- `client_intelligence` — score VIP/FREQUENT + arrival_patterns + ai_insights
- `dzaryx_observations` — mémoire libre
- `actor_brain` — vocabulaire/style Kouider/Houari

## Règles de code (JAMAIS déroger)

```
1. cd backend && node_modules/.bin/tsc --noEmit → 0 erreurs AVANT commit
2. Profit = (client_price_per_day - owner_price_per_day) × nb_days — JAMAIS catalogue
3. Si owner_price_per_day NULL → profit = null (jamais inventé)
4. git add <fichiers spécifiques> — JAMAIS git add -A ou git add .
5. Tool executor : TOUJOURS retourner string, jamais objet/array
6. image_url = photos[0].url (rétrocompatibilité avec ancien code)
7. car_photos se réordonne via position (0 = principale)
8. emitProactive pour chaque photo avec 400ms delay (évite congestion socket)
```
