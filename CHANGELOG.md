## 2026-12-30 — Habitudes mesurées, liens web lus (app v472)
- appris.ts : habitudes comptées par le code avec preuve et seuil, visibles et corrigeables dans COACH › 2027, lues par les cerveaux.
- envoie-moi.ts webLinks : lit aussi « • titre » puis adresse seule (aucun lien n'était lu avec Jina).

## 2026-12-30 — Page COACH › 2027, FORME (app v471)
- prime.ts : étapes de l'année, objectifs de la semaine via weekBoard(), levier du moment, échelle FIK, détail de la semaine. GET/POST /api/jarvis/prime. Réglages en base privée.
- FORME : deux zones de plus, volume par semaine.
- conseiller.ts : conseils tirés de comptes réels (visites, demandes, âges, villes, services), un par semaine au plus, faits partagés avec les pubs (fikFacts). Outil ma_semaine action conseils.
- snus-prix.ts : prix de vente réglables partout, avec historique. assidu.ts : relances selon les jours de silence, tâche en retard avec « aide-moi », rattrapage au comptage du stock.

## 2026-12-18 — Achat-revente : analyse complète d'une annonce (app v411)
- flip-read.ts lit toute la page (fiche, texte, photos sur demande) ; chaque défaut cité doit exister dans l'annonce ou venir d'une photo. flip-cost.ts : trajet, plaque, assurance pendant l'attente, papiers, réserve, réparations (fourchettes), délai de vente.
- Prix de vente conseillé, bénéfice net avant impôts, pire cas, prix d'achat maximum, verdict. Alerte zone basse émission, questions au vendeur.
- Lien d'annonce collé dans Telegram ou dans l'app → analyse directe. Voitures suivies : baisse de prix ou annonce retirée. Réglages assurance et lieu de garage. Test flip.test.ts.

## 2026-12-18 — Rappel quotidien créatine + protéine
- supp-reminder.ts : un message par jour, 20 min avant de partir à la salle (jours de sport) ou au travail (autres jours), avec boutons qui notent la prise dans FORME. Arrêt : forme action supp_reminder. Test supp-reminder.test.ts.

## 2026-12-18 — Conditions de location : un seul réglage partout (app v410)
- rental-rules.ts : âge minimum + passeport gardé/rendu, règle générale et exception par voiture (site_settings.content.rules, lu aussi par le site). Textes clients, contrats, bons, signature, messages et cerveaux s'adaptent. Test rental-rules.test.ts.
- Outil conditions_location (Kouider seulement) et PARC › Conditions de location + fiche voiture ; âge contrôlé par voiture à la réservation.
- Bénéfices par location et RIB rangés à part, hors des réglages du site.

## 2026-12-18 — Documents privés, widgets et FORME plus pro (app v409)
- Passeports, permis, contrats : dossiers privés, liens signés au moment de l'affichage (1 h ; 60 jours pour un devis, un bon ou une facture). private-files.ts, test private-files.test.ts.
- Auto-test du matin : privacy-check.ts se met à la place d'un inconnu et prévient si quelque chose de privé devient lisible.
- FORME : photos du corps floues par défaut, refloutées en quittant l'app ; plus d'envoi aux générateurs d'images publics ; « objectif atteint » n'apparaît plus sans repas noté ; pas non reçus ≠ 0 pas.
- CarPlay v8 : fond calme, textes blancs. Accueil : numéro de client raccourci, argent sur 7 jours quand la journée est à 0 €.

## 2026-12-18 — L'associé ne sait jamais ce qui est caché (app v408)
- Aucun texte, refus, notification, visite guidée, option ou champ de l'API ne dit qu'une chose est cachée, fermée, réservée ou partagée. Phrases neutres (associate.ts : neutralize, neutralJson, neutralTool).
- Les outils et options des parties fermées sont absents de son Dzaryx et de sa page OPTIONS, comme s'ils n'existaient pas.
- Chiffres : il ne reçoit que les bénéfices où il a une part. Une location qu'il a apportée compte en 50/50.
- Test : associe-rien.test.ts cherche aussi les mots qui trahissent, sur toutes ses pages, tous ses outils et toutes les options.

## 2026-12-18 — 100 nouvelles options FIK (198 en tout, app v407)
- options-fik-2.ts : 94 options (association 50/50, partenaires, argent, voitures, clients, terrain, immobilier, site, pub, prospects, contrôles, calendrier) + 6 messages clients en 3 langues. Lecture seule.

## 2026-12-18 — L'associé ne voit rien par défaut (app v406)
- Règle : il voit ce qu'il ajoute et ce que Kouider partage (chose par chose, partenaire 50/50 ou « il voit », ou rubrique ouverte). Jamais rien d'avant son arrivée.
- auth/assoc-scope.ts (règles), supabase.ts (toutes les tables fermées sauf liste, ajout = « à lui »), assoc-access.ts + outil acces_associe (Kouider seulement), GET/POST /api/auth/assoc-scope.
- 50/50 : plus jamais automatique sur ce que Kouider apporte ; seulement s'il le choisit ou si l'associé l'a apporté.
- Une voiture déjà réservée reste bloquée pour l'associé, sans dire par qui.
- Test : associe-rien.test.ts (toutes ses pages + tous ses outils, vraies données, aucune écriture).

## 2026-11-06 — Pub TikTok : une vraie équipe
- Producteur (données) : voitures sans réservation à 3 semaines / moins vues en pub, moment de l’année (Noël diaspora, Ramadan≈, été/mariages…), historique pub:history (20 dernières).
- Stratège : 8 angles (storytelling, POV diaspora, convoi, 3 moments, Oran by night, devine la voiture, road trip, luxe), jamais un des 3 derniers sauf si demandé.
- Comité de relecture : note hook/rétention/originalité/visuel/voix/CTA/CM sur 10 et corrige le plan ; décisions expliquées dans le pack Telegram.
- Monteur : chaque scène coupée sur son passage le plus fort mesuré.
- « crée moi une pub » sans texte = pub libre ; un message déjà utilisé n’est pas réutilisé.
- Échec du 06/11 09h35 (job 2bdd8c41) : vidéo 64 Mo > limite 50 Mo → encodage plafonné 9 Mbit/s + fitSize() ≤ 45 Mo (64,5→33,8 Mo testé).

## 2026-11-06 — Pub TikTok : vraies scènes vidéo IA
- tiktok-pub.ts : le réalisateur écrit 3-5 SCÈNES (décors réels Oran : corniche, Santa Cruz, centre de nuit, Les Andalouses…), au moins une avec 2-3 voitures ensemble (convoi), la plus spectaculaire en premier (hook).
- keyframe() : vraies photos de la flotte placées dans le décor (Nano Banana multi-photos 9:16, sinon FLUX Kontext gratuit testé OK 34 s, sinon photo d’origine) → Kling fait rouler la voiture.
- findCar ignore le suffixe « [premium] » recopié par le réalisateur.

# Changelog — Ibrahim AI Backend

All notable changes are documented here in reverse chronological order.

---

## [Phase 6] — 2026-04 — WhatsApp Client Flow

### Added
- `src/integrations/whatsapp.ts` — WhatsApp service layer: language detection (AR/FR/EN), multilingual templates for booking confirmations, 24h reminders, return reminders
- `src/api/routes/whatsapp.ts` rewritten — client flow: auto-reply for simple queries, validation requests for bookings/complaints, new `POST /api/whatsapp/send` endpoint
- Tools: `send_whatsapp_to_client`, `check_car_availability`
- Proactive jobs: `wa-booking-confirmations` (every 10 min), `wa-24h-reminders` (10h), `wa-return-reminders` (9h)

### Fixed
- `package-lock.json` out of sync with `cloudinary` dependency — caused Railway `npm ci` failure

---

## [Phase 14] — 2026-03 — Cloudinary Media Processing

### Added
- `src/integrations/media-processing.ts` — image/video processing via Cloudinary
- `src/integrations/media-executor.ts` — media tool executor
- `cloudinary` npm package

---

## [Phase 13] — 2026-03 — Continuous Learning

### Added
- `src/actions/handlers/learning.ts` — feedback recording, monthly improvement reports, learning evolution tracking, Kouider preference calibration
- `src/integrations/feedback-system.ts` — learning patterns and preference analysis
- `src/integrations/improvement-report.ts` — monthly report generator + evolution comparison

---

## [Phase 5] — 2026-02 — Financial Management

### Added
- `src/integrations/phase5-finance.ts` — payments, CA reports, PDF invoices, anomaly detection, financial dashboard
- `src/actions/handlers/finance.ts` — finance action handler
- `src/api/routes/finance.ts` — finance API endpoints
- `pdfkit` npm package for PDF generation

### Fixed
- Tool executor returning objects instead of strings caused `tool_result` malformed errors (commit `b3f27e1`)

---

## [Phase 5 — Performance] — 2026-02 — Latency Optimisation

### Changed
- Conversation history reduced from 15 to 6 messages
- Heavy data (news, calendar, finance, memories) loaded conditionally based on message content
- Rules, fleet, bookings caches: 2 min TTL
- Weather cache: 5 min TTL

---

## [Core Developer Infrastructure] — 2026-04 — Reliability & Operations

### Added
- `scripts/predeploy.ts` — 6-check pre-deploy verification script (TypeScript, package-lock sync, env vars, critical files, conflict markers, Node version)
- Structured JSON logger in `src/audit/logger.ts` — `logger.info/warn/error/debug/time()`, Railway-compatible JSON output
- `TECHNICAL_NOTES.md` — architecture decisions, deployment rules, key patterns
- `CHANGELOG.md` — this file

### Changed
- `package.json` scripts: added `typecheck`, `check`, `predeploy`
- `src/config/constants.ts`: added `SOCKET_EVENTS.PC_REGISTER`
- `src/index.ts`: fixed `validateToken` call (added `'mobile'` type arg), fixed `registerPcAgent` call signature

### Fixed
- 15 TypeScript errors post-merge: wrong import path in `learning.ts`, missing `handleLearning` export, unused imports in `telegram.ts` and `improvement-report.ts`, implicit `any` in all Supabase callback parameters

---

## Recurring Deployment Pitfall

**Always run `cd backend && npm install` after adding a package to `package.json`.**  
Railway uses `npm ci` which requires `package-lock.json` to be fully synchronized.  
This caused outages for `pdfkit` and `cloudinary`. The `predeploy` script now checks for this automatically.
