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

/** 20/12 : document Telegram → sa légende et le texte du document, séparés (sans légende, le début du document passait pour sa demande). null = pas un document. */
export function docParts(raw: string): { legende: string; texte: string } | null {
  const m = /\[Document (?:PDF )?re[çc]u sur Telegram[^\n]*\]\n([\s\S]*?)\n\n([\s\S]*)$/.exec(String(raw ?? ''));
  return m ? { legende: m[1]!.trim(), texte: m[2]!.trim() } : null;
}

/** 17/12 : retire seulement le bloc « [Notifications AUTOMATIQUES… » (ce que Dzaryx a envoyé tout seul) et garde les autres
 *  (message cité, photo…) : ses propres notifications ne doivent ni décider du sujet, ni de l'humeur, ni des données chargées. */
export function stripNotifs(raw: string): string {
  let s = String(raw ?? '').trimStart(), kept = '';
  while (s.startsWith('[')) {
    let depth = 0, i = 0;
    for (; i < s.length; i++) {
      if (s[i] === '[') depth++;
      else if (s[i] === ']' && --depth === 0) break;
    }
    if (depth !== 0) break;
    const block = s.slice(0, i + 1);
    if (!/^\[Notifications AUTOMATIQUES/.test(block)) kept += `${block} `;
    s = s.slice(i + 1).trimStart();
  }
  return (kept + s).trim();
}

/** Argent des voitures à revendre (flip-capital.ts) : ni son épargne, ni sa caisse. « je mets 200 € de côté pour les voitures » remplaçait l'épargne (20/12). */
export const isCarCapital = (s: string): boolean => /(?:capital|de c[ôo]t[ée]|mets|mis|ajoute)\b.{0,40}(?:voitures?\b|achat.{0,3}revente)|(?:voitures?\b|achat.{0,3}revente).{0,40}(?:capital|de c[ôo]t[ée])/i.test(s) && /capital|de c[ôo]t[ée]|achat.{0,3}revente/i.test(s);
