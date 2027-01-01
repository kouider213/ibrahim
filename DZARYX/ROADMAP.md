# DZARYX — Feuille de Route

> Mise à jour : **2026-06-14** (audit code : push natif + wake word + briefing + PDF chat = TOUS faits & live)
> Légende : ✅ Terminé | 🔄 En cours | 🔵 Planifié | ❌ Bloqué | ⚪ Won't Fix

---


> ✅ 01/01/2027 — Nouvelle année partout, 100 outils personnels, journée qui suit les heures de travail (app v484)

> ✅ 20/12/2026 — Veille hebdo : Gemini Live 1 en appel, Gemini Helium, dates justes, messages Telegram jamais perdus

> ✅ 20/12/2026 — Achat-revente : options façon AutoScout, photos et résumé à envoyer, alertes directes (app v418)
> ✅ 19/12/2026 — Achat-revente version pro (app v412)

## Santé connectée à Dzaryx (✅ 16/12/2026)
- ✅ Onglet Santé de FORME, score expliqué, même état lu par Dzaryx partout

## Carte du corps → remplacer / programmer une séance (✅ 15/12/2026)
- ✅ Remplacement sans échec, retour arrière, jour conseillé, Dzaryx par message (sport_coach replace / replace_undo / ready)

## Vocaux et appels mieux compris (✅ 13/12/2026)
- ✅ Gemini Transcribe 1 + lexique vivant (stt-vocab.ts), outil mots_vocaux

## Brouillons qui apprennent de ses coupes (✅ 06/12/2026)
- « enlève tout après X » coupé par le code ; les coupes retenues guident les brouillons WhatsApp + TikTok suivants (draft-edits.ts).

## Pubs animées + sa pub à lui (✅ 30/11/2026)
- ✅ Pub motion design par Dzaryx (style « Tout Oran », voix naturelle, 3 idées au choix) — pubmg/ + marketing/pub-mg.ts
- ✅ Sa pub (sa musique) par Telegram ou app MONTAGE › 📤 Ma pub → légende + publier maintenant / au meilleur moment
- ✅ Choix du jour 10h15 : 3 idées / fais-la direct / j'envoie ma pub / pas de pub
- ❌ Pubs avec SA voix clonée : fal.ai + Replicate sans crédit

## Grand Coach (✅ 31/10/2026)
- ✅ 10 options business quotidiennes + 10 options coach de vie (outil grand_coach, JARVIS › 🏆 Coach, app v215)
- 🔵 À valider en vrai : messages planifiés 7h15/12h30/18h30, vendredi, samedi

## Phase 10 — Site Admin WOW + Multi-Photos + Gallery Dzaryx (✅ Terminé — 2026-06-01)

### 10.1 — Admin UI Redesign Premium ✅
- ✅ Design system unifié : gradient text, accent top line, ambient glow sur toutes les cards KPI
- ✅ `KpiCard` component : icon Lucide coloré, nombre gradient, delta % vs mois précédent
- ✅ `FinanceCard` component : premium avec total gradient en bas
- ✅ `pages/admin/index.js` — Dashboard complet reécrit
- ✅ `pages/admin/bookings.js` — filter tabs premium, empty state Lucide
- ✅ `pages/admin/clients.js` — KPI gradient, layout liste+détail
- ✅ `pages/admin/reviews.js` — KPI gradient, Stars avec fill
- ✅ `pages/admin/analytics.js` — StatCard premium, period selector
- ✅ `pages/admin/cars.js` — carousel photo, grille upload, marge visible
- ✅ `components/AdminLayout.js` — logo image au lieu de FK
- ✅ 0 emoji dans tout l'admin — 100% Lucide icons
- ✅ `globals.css` mis à jour : card-dark plus sombre + classes admin

### 10.2 — Multi-Photos Véhicules ✅
- ✅ Table `car_photos` créée (Supabase migration `0004_car_photos.sql`)
- ✅ Carousel photos sur les cards voiture (desktop hover navigation)
- ✅ Formulaire admin : grille 3 colonnes, badge PRINCIPALE, réordonner, supprimer
- ✅ 10 photos max par véhicule
- ✅ `image_url` = photos[0] (rétrocompatibilité garantie)
- ✅ `get_car_photo` tool mis à jour : query `car_photos` + fallback `image_url`

### 10.3 — Gallery Photos Dzaryx Mobile ✅
- ✅ `Dzaryx:proactive` socket event désormais géré dans `api.ts`
- ✅ Accumulation photos séquentielles (timer 1.2s)
- ✅ Gallery overlay fullscreen : grille 2 colonnes
- ✅ Tap photo → fullscreen avec navigation ‹ ›
- ✅ Bouton WhatsApp (partage message avec liens)
- ✅ Bouton Enregistrer (ouvre dans Safari)

### 10.4 — Protection Propriété Intellectuelle ✅
- ✅ Repos GitHub mis en PRIVÉ
- ✅ LICENSE All Rights Reserved dans les deux repos
- ✅ Watermark `DZX-FK-OAN-2024-K7X9M2Q1` dans tool-executor.ts
- ✅ Token exposé supprimé de git remote

---

---

## Phase 1 — Socle (✅ Terminé)

- ✅ Backend Express + TypeScript
- ✅ Connexion Supabase (bookings, cars, profiles)
- ✅ Bot Telegram fonctionnel
- ✅ Gestion réservations (créer, modifier, annuler)
- ✅ Disponibilité véhicules
- ✅ Calcul prix de base
- ✅ Schéma DB initial (`schema-phase1.sql`)

---

## Phase 2 — Intelligence (✅ Terminé)

- ✅ Multi-agent orchestration (core-router.ts)
- ✅ LLM Router (Claude + OpenAI + Gemini + Groq)
- ✅ Context builder (charge données avant réponse AI)
- ✅ Intent detector (comprend ce que veut l'utilisateur)
- ✅ Business Intelligence (revenue-intelligence.ts)
- ✅ Scoring clients (VIP / Frequent / Regular / New)
- ✅ Proactive engine (rappels automatiques)
- ✅ Schéma DB phase 2 (`schema-phase2.sql`)

---

## Phase 3 — Sécurité & Stabilisation (✅ Terminé — Sprint 2026-05)

- ✅ **Gate 1 Phantom Guard** — bloque write claims sans outil Write réel
- ✅ **Gates 2&3 Anti-hallucination** — hard block (étaient log-only → fixé)
- ✅ **document_access_logs** — table Supabase + log non-silencieux
- ✅ **Nonce anti-replay** — Redis NX EX 600 (était RAM, reset sur restart)
- ✅ **SSE streaming terminal** — nexus:terminal_chunk par ligne
- ✅ **11 tests anti-hallucination** — tous passent
- ✅ **5 tests document_access_logs** — tous passent

---

## Phase 4 — Nexus PC Agent (✅ Terminé — core fonctionnel)

- ✅ WebSocket client Python connecté
- ✅ Exécution commandes terminal
- ✅ Streaming SSE terminal live
- ✅ Gestion fichiers
- ✅ Git manager
- ✅ Vision (capture écran)
- ✅ Wake on LAN
- ✅ Morning briefing proactif (KOUIDER_SCHEDULE embarqué, notifications per-day)
- ⚪ Voice wake word — Kouider n'en a pas besoin (B030, 2026-10-13)
- ⚪ Auto-unlock PC — retiré 2026-10-13 (décision Kouider)
- ⚪ TikTok automation — ⚪ Retiré 2026-10-13 (payant — décision Kouider)
- ⚪ Music control (Spotify) — retiré 2026-10-13 (décision Kouider)

---

## Phase 5 — Finance Normalisée (✅ Terminé — 2026-05-14)

- ✅ Colonnes Supabase : `client_price_per_day`, `owner_price_per_day`, `owner_total`, `profit_kouider`, `discount_applied`
- ✅ Backfill `client_price_per_day` depuis `final_price` existant
- ✅ Backfill `owner_price_per_day` pour réservations existantes
- ✅ `computeBookingFinancials()` — calcul strict sans catalogue
- ✅ `resolveFinancials()` — zéro catalogue fallback
- ✅ Revenue Intelligence — vraies colonnes financières
- ✅ Filtres dates overlap (start ≤ période ≤ end)
- ✅ Revenus prorabilisés (today/week/month = jours réels × tarif journalier)
- ✅ 9 tests financiers — tous passent
- ✅ Profit = null si owner_ppd absent (jamais inventé)
- ✅ create_booking stocke client_price_per_day + owner_price_per_day (B001 fixé)
- ✅ Recherche documents clients + envoi Telegram (passeport, permis, contrat)
- ✅ Recherche web réelle (SearXNG + Jina Reader, sans clé API)
- ✅ GENERAL_AGENT (web_search toujours actif, min 2 tentatives)
- ✅ Veille concurrents multi-sources réelle
- ✅ Création vidéo marketing 720×1280 livrée Telegram (B005 fixé)
- ✅ Interface saisie `owner_price_per_day` depuis mobile native (formulaire nouvelle résa)
- ✅ Alert Telegram automatique si nouvelle résa sans owner_ppd

---

## Phase 6.5 — Simulateur Web Complet (✅ Terminé — 2026-05-21)

- ✅ Simulateur Android web (GitHub Pages) : **https://kouider213.github.io/ibrahim/**
- ✅ 12 onglets : VOIX/CHAT/DZARYX/RESAS/PARC/CA/CLIENTS/AGENDA/ALERTES/RAPPELS/DOCS/CONFIG
- ✅ Boot simulation : locked → home → login (kouider/houari) → app
- ✅ Power button animation : power-off → DZARYX logo → arrêt
- ✅ Session persistée localStorage (auto-login)
- ✅ CapacitesScreen : 14 agents, proactif timeline, 40+ capacités
- ✅ Design cyberpunk HUD uniforme (Orbitron + Share Tech Mono + corner brackets)
- ✅ Connexions réelles Railway API + Socket.IO
- ✅ Multi-acteur Kouider (cyan #00e5ff) / Houari (violet #7c3aed)
- ✅ **GPS LIVRAISON panel** (RESAS) : adresse → distance/temps/frais DZD/Waze/GMaps
- ✅ **Contrat PDF panel** (DOCS) : génération contrat simulée — Phase 8
- ✅ **Règles Apprises panel** (CONFIG) : 6 règles seed — Phase 8
- ⚠️ Tab Telegram SUPPRIMÉ — décision Kouider définitive (backup/admin seulement)

---

## Phase 6 — Mobile Native (✅ Terminé — dzaryx-native — 2026-05-18)

- ✅ App Expo SDK 54 / React Native / EAS Build APK
- ✅ Orb JARVIS animé (idle/listen/think/speak)
- ✅ Voice mode (Whisper → Claude → ElevenLabs)
- ✅ Push notifications acteur-scoped
- ✅ Écrans : bookings, new-booking, booking-detail, fleet, revenue, reminders, clients, settings, **documents**
- ✅ Saisie `client_price_per_day` + `owner_price_per_day` à la création (1 POST)
- ✅ Gestion clients avancée (scoring VIP, search, profil intelligence)
- ✅ Client intelligence backfill automatique (historique → profils IA)
- ✅ Rappels smart (HIGH/MEDIUM/LOW) dans app + contexte AI matinal
- ✅ **Bouton SCAN OCR** dans voice.tsx (caméra → OCR → AI → TTS)
- ✅ **Token acteur-scoped corrigé** dans voice.tsx (B020 fixé)
- ✅ **Écran Documents** : fetch passeport/permis/contrat + scan caméra OCR (B022 fixé)
- ✅ **Simulateur web parité complète** : 9 onglets identiques à l'APK — https://dzaryx-simulator.netlify.app

---

## Phase 7 — APK Android & iOS (❌ Bloqué EAS — Reset 1er juin 2026)

> Objectif : quitter Telegram + simulateur web → APK natif iOS + Android

- ❌ **APK Android** — EAS Free plan épuisé ce mois → reset 1er juin 2026
  - Commande : `EXPO_TOKEN=G7nmf_7VE1RreEeM3E5orMQJiVvGhLYt7Ze1jCN6 npx eas build --platform android --profile preview --non-interactive`
  - Résultat : fichier `.apk` à installer sur les téléphones Kouider + Houari
- ⚪ **App Store iOS** — ⚪ Retiré 2026-10-13 (payant — décision Kouider)
  - Nécessite compte Apple Developer (99$/an) + provisioning profile
  - Alternative : distribution via TestFlight pour test interne
- ✅ Code `dzaryx-native/` prêt — 9 écrans, voix, push notifs, OCR, multi-acteur

### Checklist avant lancement APK
- ✅ Railway : `MOBILE_TOKEN_HOUARI` ajouté 2026-05-21
- ✅ Railway : `GOOGLE_MAPS_API_KEY` ajouté 2026-05-21
- [ ] Tester APK android sur téléphone Kouider + Houari
- [ ] Valider voix → Whisper → Claude → TTS end-to-end
- ✅ Push notifications app fermée (FCM natif live sur Railway — 2026-06-14)
- [ ] Valider scan OCR passeport
- [ ] Google Maps API restreindre à Distance Matrix only (Google Cloud Console)
- [ ] Révoquer EAS token `G7nmf_7VE1RreEeM3E5orMQJiVvGhLYt7Ze1jCN6` après build

---

## Phase 8 — Automatisation Avancée (🔄 Partiellement terminé — 2026-05-21)

> Objectif : Dzaryx gère 100% du business de façon autonome

### 8.0 — Mémoire & Apprentissage (✅ Terminé — 2026-05-21)
- ✅ Table `learned_rules` : règles apprises par conversation
- ✅ Outils `save_learned_rule` / `list_learned_rules`
- ✅ Règles injectées automatiquement dans contexte Claude (`context-builder.ts`)
- ✅ "Dzaryx retiens que..." → sauvegarde immédiate
- ✅ Table `assistant_profiles` : profil Dzaryx par acteur (Kouider/Houari)
- ✅ Tables `user_behavior` + `conversation_patterns`
- ✅ Migration Phase 8 SQL appliquée Supabase (7 tables)

### 8.1 — WhatsApp Bot Vitrine (⚪ Retiré 2026-10-13 (payant — décision Kouider))
- ⚪ Bot vitrine SEULEMENT : liste véhicules dispo + tarifs + promotions
- ⚪ PAS de réservation automatique (info uniquement)
- ⚪ Twilio WhatsApp Cloud API
- ⚪ Variables Railway à ajouter : `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`
- ⚪ Table `whatsapp_messages` déjà créée (Phase 8 migration)

### 8.2 — Contrats PDF Automatiques (✅ Terminé — 2026-05-21)
- ✅ `generate_contract` tool : contrat PDF signable avec CGV + zones signature
- ✅ `backend/src/integrations/generate-contract.ts`
- ✅ Table `contracts` créée (Phase 8 migration)
- ✅ Simulateur : panel "GÉNÉRER CONTRAT PDF" dans DOCS
- ⚪ Envoi WhatsApp automatique — ⚪ Retiré 2026-10-13 (payant — décision Kouider)

### 8.3 — Signature Électronique (✅ Terminé — déjà en place, roadmap mise à jour 2026-10-13)
- ✅ Outil `create_signature_link` → page publique `/sign/<token>` (`backend/src/api/routes/sign.ts`) : le client signe au doigt, PDF signé
- ✅ Lien envoyé à la main par Kouider (WhatsApp perso / SMS) — pas d'API payante

### 8.4 — Paiement Chargily (⚪ Won't Fix — décision Kouider)
- ⚪ Chargily Pay API — Kouider a décidé de ne pas faire pour l'instant
- ⚪ Table `payment_links` créée mais non utilisée

### 8.5 — Export Comptable Excel (✅ Terminé — 2026-05-26)
- ✅ `export_excel` tool : rapport .xlsx envoyé Telegram (3 feuilles : resas, bilan, par voiture)
- ✅ `backend/src/integrations/excel-export.ts`
- ✅ Package `xlsx` installé
- ✅ `jobMonthlyExcel` BullMQ — cron `30 9 1 * *` → 9h30 le 1er du mois, envoi Telegram + Cloudinary

### 8.6 — GPS & Livraison (✅ Terminé — 2026-05-21)
- ✅ `maps.ts` : Google Distance Matrix API + fallback vol d'oiseau
- ✅ `calculate_delivery_fee` tool : dépôt Es Sénia → adresse client, 200 DZD/km
- ✅ `get_travel_time` tool : temps trajet + trafic + Waze + Google Maps
- ✅ 8 landmarks Oran préchargés (aéroport, centre, port, Bir El Djir, Ain Turk, Arzew...)
- ✅ `GOOGLE_MAPS_API_KEY` configuré Railway
- ✅ Simulateur : panel GPS LIVRAISON interactif dans RESAS
- ⚪ Suivi flotte GPS live (trackers ~25-50€/voiture) — ⚪ Retiré 2026-10-13 (payant — décision Kouider)

### 8.7 — Firebase FCM Natif (✅ Terminé — 2026-06-14)
- ✅ `fcm.ts` : Firebase Admin SDK, triple push Expo/FCM/WebPush, ciblage acteur
- ✅ `FIREBASE_SERVICE_ACCOUNT_JSON` configuré sur Railway → push natif 100% live
- ✅ Register natif (`getDevicePushTokenAsync`/`getExpoPushTokenAsync`), route `/api/push-token` (+`/test`)

### 8.8 — Google STT (✅ Terminé — 2026-05-21)
- ✅ `/api/transcribe` : Google STT provider + fallback Groq Whisper automatique

### 8.9 — TikTok Auto-post (⚪ Retiré 2026-10-13 (payant — décision Kouider))
- ⚪ Publication automatique vidéos TikTok (via Apify ou TikTok Business API)
- ⚪ Nexus PC peut lancer script Python de post automatique
- ⚪ Calendrier : 1 vidéo/semaine, timing optimal (17h-19h vendredi)

---

---

## Phase 9 — Ultimate IoT (⚪ Retiré 2026-10-13 — matériel payant, pas de domotique)

> Plan 19 900 DA/mois = Enterprise + contrôle maison + voiture

### 9.1 — Maison connectée (⚪ Retiré)
- ⚪ Raspberry Pi 4 + Zigbee dongle (CC2531 ou ConBee II)
- ⚪ Home Assistant OS sur le Pi (open source, local)
- ⚪ Agent Python `nexus-iot/` → API Home Assistant → relais Dzaryx
- ⚪ Commandes vocales : "Dzaryx éteins les lumières du salon", "quelle est la température ?"
- ⚪ Capteurs : température, humidité, présence, fenêtres, prises intelligentes
- ⚪ Tableau de bord IoT temps réel dans SaasPortal

### 9.2 — Voiture connectée (⚪ Retiré)
- ⚪ Dongle OBD-II Bluetooth/WiFi (ELM327, ~20-50€)
- ⚪ App mobile → Bluetooth → lecture données CAN bus
- ⚪ Stats : carburant, vitesse, RPM, codes erreurs DTC, kilométrage
- ⚪ Alertes : niveau carburant bas, entretien à prévoir, codes pannes

### 9.3 — Hardware bundle (⚪ Retiré)
- ⚪ Matériel vendu séparément à l'inscription Ultimate (~150-300€ one-time)
- ⚪ Guide d'installation automatique envoyé par email
- ⚪ Support téléphonique pour installation (SLA Ultimate)

---

## Bugs prioritaires à corriger (voir [[BUGS]])

1. ~~`create_booking` ne stocke pas les prix réels~~ → ✅ FIXÉ (B001 — 2026-05-14)
2. ~~Revenus sur contrat entier au lieu de jours réels~~ → ✅ FIXÉ (proratedCA — 2026-05-15)
3. ~~"Donne moi les revenu" bloqué anti-hallucination~~ → ✅ FIXÉ (B006 — 2026-05-15)
4. **B003** 🔴 `checkAnomalies()` filtre start_date seulement (pas overlap) — PRIORITÉ 1
5. **B002** 🔴 Cache Redis 30 min trop long — PRIORITÉ 2

---

## Notes stratégiques

- **Phase 6 mobile** : priorité suivante — formulaire réservation avec saisie prix client + propriétaire
- **TikTok posting automatique** : Phase 4 restant — nécessite Apify ou API TikTok
- **Objectif long terme** : Dzaryx gère 100% du business de façon autonome (relances, facturation, contrats, posting TikTok)
