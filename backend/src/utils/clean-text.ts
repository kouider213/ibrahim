// Nettoyage des réponses des cerveaux gratuits (Qwen, DeepSeek, Nemotron…) : ils laissent parfois
// passer leur raisonnement (<think>…</think>) ou des caractères chinois au milieu du français
// (29/10, brief du matin : « soixante-qu十四 »). Arabe/darija et emojis restent intacts.
const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯＀-｠]+/g;

export function cleanModelText(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .replace(CJK, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** 01/12 (« je dois avoir un vrai assistant ») : texte d'APPEL tel qu'une personne le dirait.
 *  Avant : « ⚠️ », « **aujourd'hui 08:00** », « haut c · pecs & bras », « +33 6 21 75 01 08 », « @halimabelhocine1998 » lus tels quels. */
export function speakable(text: string): string {
  const country: Record<string, string> = { '33': 'français', '213': 'algérien', '32': 'belge', '34': 'espagnol', '44': 'anglais', '49': 'allemand', '39': 'italien', '216': 'tunisien', '212': 'marocain' };
  return text
    .replace(/\*\*|__|`/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    // téléphone : « +33 6 21 75 01 08 » → « un numéro français qui finit par 01 08 »
    .replace(/\+(\d{2,3})[\s.\d]{7,16}\d/g, (m, cc: string) => { const d = m.replace(/\D/g, ''); return `un numéro ${country[cc] ?? 'étranger'} qui finit par ${d.slice(-4, -2)} ${d.slice(-2)}`; })
    .replace(/(?<![\w@])0[5-7](?:[\s.]?\d{2}){4}\b/g, m => { const d = m.replace(/\D/g, ''); return `un numéro qui finit par ${d.slice(-4, -2)} ${d.slice(-2)}`; })
    // pseudo : « @halimabelhocine1998 » → « halimabelhocine »
    .replace(/@([A-Za-z][A-Za-z._]*?)[._]?\d*\b/g, (_m, n: string) => n.replace(/[._]+/g, ' '))
    .replace(/\s+·\s+/g, ', ').replace(/\s*&\s*/g, ' et ').replace(/\s\+\s/g, ' et ')
    .replace(/\(([^()]{1,40})\)/g, ', $1,')
    .replace(/\.{2,}(?!\.)/g, '.').replace(/\s+([,.!?])/g, '$1').replace(/,\s*,/g, ',').replace(/,\s*\./g, '.')
    .replace(/\b(le|au|du) (un numéro)/g, '$2')
    .replace(/([.!?]\s+)([a-zà-ÿ])/g, (_m, p: string, c: string) => p + c.toUpperCase())
    .replace(/\s{2,}/g, ' ').replace(/[,\s]+$/, '').trim();
}
