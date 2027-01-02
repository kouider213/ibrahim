/** IBAN dans un texte (02/01/2027) : sert à ne jamais le lire en vocal et à joindre la photo du même compte. Sans import : utilisable partout. */
export function ibanOf(text: string): string | null {
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?:[ \u00a0]?[A-Z0-9]{2,4}){3,8}/g)) {
    for (let c = m[0].replace(/\s/g, ''); c.length >= 15; c = c.slice(0, -1)) {   // « … 4600 BIC » : on retire ce qui dépasse jusqu'à une clé juste
      let r = 0; for (const ch of c.slice(4) + c.slice(0, 4)) for (const d of String(parseInt(ch, 36))) r = (r * 10 + +d) % 97;
      if (r === 1) return c;
    }
  }
  // RIB algérien : 20 chiffres (banque 3, agence 5, compte 10, clé 2)
  return /(?<![\d+][ \u00a0]?)(?<![A-Za-z])\d(?:[ \u00a0]?\d){19}(?![ \u00a0]?\d)/.exec(text)?.[0].replace(/\s/g, '') ?? null;
}
export const hasIban = (text: string): boolean => ibanOf(text) !== null;
