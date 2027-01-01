// 01/01/2027 — une réponse client était prête à partir avec « nous avons vérifié les disponibilités : [résultat] ».
// Un texte à trou ne part JAMAIS chez un client, quel que soit le chemin (WhatsApp, TikTok, « oui », bouton).
/** Le trou trouvé (« [résultat] », « {{nom}} », « XX € »), ou null. Les [1] et les liens markdown ne comptent pas. */
export function trou(text: string): string | null {
  return /\[(?!\d+\])[^\]\n]{2,60}\](?!\()/.exec(text)?.[0] ?? /\{\{?\s*[\p{L}_ ]{2,40}\s*\}?\}/u.exec(text)?.[0] ?? /(?<![\p{L}\d])X{2,}\s*(?:€|euros?|DA|h\b|jours?)/u.exec(text)?.[0] ?? null;
}
export const trouMsg = (t: string): string => `il reste un trou à remplir dans le message : ${t}. Rien n'est parti.`;
