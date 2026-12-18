// Définition seule (chargée par tools.ts au démarrage, sans boucle d'imports). Code : assoc-access.ts
import { SECTIONS } from '../auth/assoc-scope.js';
export const accesAssocieTool = {
  name: 'acces_associe',
  description: "Ce que l'associé de Kouider (Karim) a le droit de VOIR dans son app. Par défaut il ne voit RIEN de Kouider. « qu'est-ce que Karim voit ? » → voir ; « montre / confie à Karim le client X, la Creta, l'appartement… » → partager (mode voir = il voit, bénéfice à Kouider ; mode 50 = bénéfice 50/50, SEULEMENT si Kouider le dit) ; « cache-lui X » → cacher ; « ouvre-lui l'agenda / toutes les demandes » → ouvrir ; « ferme… » → fermer ; « cache-lui tout » → tout_fermer. Kouider seulement.",
  input_schema: { type: 'object' as const, properties: {
    action: { type: 'string', enum: ['voir', 'partager', 'cacher', 'ouvrir', 'fermer', 'tout_fermer'] },
    type: { type: 'string', enum: ['client', 'location', 'voiture', 'bien', 'voiture_a_vendre', 'demande', 'partenaire'], description: 'partager / cacher : ce que c\'est' },
    nom: { type: 'string', description: 'partager / cacher : nom du client, de la voiture, du bien, du partenaire, ou téléphone' },
    mode: { type: 'string', enum: ['voir', '50'], description: 'partager : voir (défaut) ou 50 = bénéfice partagé' },
    rubrique: { type: 'string', enum: SECTIONS.map(s => s.id), description: 'ouvrir / fermer' },
  }, required: ['action'] },
};
