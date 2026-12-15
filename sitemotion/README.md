# Agences clientes : site + espace privé (15/12)

Chaque agence a un SITE public (motion ou vitrine) et un ESPACE à part : demandes, messages, agenda, voitures, assistant du patron. Jamais d'agenda ni de conversation sur le site.

- Serveur : `backend/src/agences/` (engine = règles, ai = questions libres, store = une fiche + un état par agence) et `backend/src/api/routes/agences.ts`.
- Écrans : `agences/` (projet Vercel `fik-agences`). `middleware.js` ferme tout à qui n'a pas la clé de Kouider. `espace.html` est fabriqué par build.py depuis `sitemotion/espace.*`.
- Nouvelle agence : page de gestion → « Nouvelle agence ». Elle démarre avec le site vitrine et des voitures à ajouter.

## Ajouter un site motion
Un dossier par commerce (ignoré par git : photos et logos des autres).
1. `media/` : logo, vraies photos et vidéos du commerce. Jamais de voiture fabriquée par IA.
2. `film.json` : `dolly` = entrer dans une photo (profondeur : models/depth.onnx), `clip` = vraie vidéo découpée en images.
3. `site.json` : nom, slug, couleur, adresse, téléphones, textes, voitures. Faits publics vérifiés, aucun prix inventé.
4. `python frames.py <dossier>` puis `python build.py <dossier>` (pillow, numpy, onnxruntime).
5. `cd backend && npx tsx --env-file ../.env scripts/agences-e2e.mts <dossier> <captures>` : droits d'accès, parcours complet, captures. Puis `python sheet.py <captures>` et regarder.
6. `cd agences && npx vercel deploy --prod`.

## Showroom 3D (facultatif, bloc `showroom` de site.json)
`showroom/showroom.js` : tour de la voiture au défilement et au doigt, portière, vue de la banquette. Modèle `.glb` du modèle exact, licence libre avec crédit affiché, allégé par `showroom/prep.js`. Images d'attente `3d-pc.webp` et `3d-tel.webp` dans media. Traductions : `i18n.json` + `tr` de site.json. Essai sans carte graphique : lent, ne pas lancer deux rendus à la fois.

## Reste à faire
WhatsApp de chaque agence, synchronisation Google dans les deux sens (aujourd'hui : calendrier à lire), contrats, paiements, employés. Accord du commerce avant d'ouvrir un site à son nom.
