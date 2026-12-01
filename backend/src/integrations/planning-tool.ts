// Définition seule (aucun import) : jarvis4-tools l'ajoute sans charger planning.ts au démarrage.
export const PLANNING_TOOL = {
  name: 'planning',
  description: "PLANNING DES LOCATIONS (haute saison, voiture par voiture) — Kouider seulement. 'resume' = qui a quelle voiture + remplissage + prévision + trous (from/to optionnels, défaut déc-janv) ; "
    + "'semaine' = arrivées/retours des 7 jours à l'aéroport d'Oran avec acompte reçu ou pas ; 'trous' = jours libres à remplir ; 'doubles' = doubles réservations ; 'remplissage' = % par semaine et jours complets ; "
    + "'prevision' = chiffre/bénéfice prévus ; 'incompletes' = fiches sans téléphone/prix ; 'qui' (car, date) = « qui a la Duster le 22/12 ? » ; 'libres' (from, to) = voitures libres triées par bénéfice — POUR KOUIDER, jamais annoncé au client sans son oui ; "
    + "'proprio' (owner optionnel) = planning à transférer au propriétaire ; 'oubliees' = cherche maintenant les réservations confirmées sur WhatsApp/TikTok mais pas enregistrées ; "
    + "LISTE D'ATTENTE : 'attente_ajouter' (name, phone, from, to, car = modèle/catégorie voulue) quand un client veut des dates où tout est pris, 'attente', 'attente_retirer' (n ou id). Dates : 18/12, 2026-12-18, 3 janvier.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action: { type: 'string', enum: ['resume', 'semaine', 'trous', 'doubles', 'remplissage', 'prevision', 'incompletes', 'qui', 'libres', 'proprio', 'oubliees', 'attente_ajouter', 'attente', 'attente_retirer'] },
      from: { type: 'string' }, to: { type: 'string' }, date: { type: 'string' }, car: { type: 'string' }, owner: { type: 'string' },
      name: { type: 'string' }, phone: { type: 'string' }, n: { type: 'number' }, id: { type: 'string' },
    },
    required: ['action'],
  },
};
