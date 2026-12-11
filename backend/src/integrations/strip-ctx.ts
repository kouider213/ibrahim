/**
 * 11/12 : retire TOUS les blocs de contexte [..] ajoutés devant son message (notifications, séance en cours, WhatsApp…),
 * même imbriqués (« [Contexte : … « [x] » …] »). Avant : seul le 1er bloc (ou 3) était retiré → « Je suis à la salle »
 * lu avec « envoie… WhatsApp… Santé » du bloc séance = refus « 🔒 je le garde entre nous ».
 * Ne touche pas aux crochets que Kouider tape lui-même APRÈS le début de son message.
 */
export function stripCtx(raw: string): string {
  let s = String(raw ?? '').trimStart();
  while (s.startsWith('[')) {
    let depth = 0, i = 0;
    for (; i < s.length; i++) {
      if (s[i] === '[') depth++;
      else if (s[i] === ']' && --depth === 0) break;
    }
    if (depth !== 0) break;   // bloc jamais fermé : on laisse tel quel
    s = s.slice(i + 1).trimStart();
  }
  return s.trim();
}
