/**
 * 28/12 Kouider : « il parle version marocain, il doit parler que darija 100 % oranais ».
 * Correcteur de mots, dans les deux alphabets, pour TOUT texte en darija (clients et Kouider).
 * On ne remplace QUE ce qui ne se dit pas à Oran : وقتاش, كلش, غادي, نبغي se disent aussi, on n'y touche pas.
 * Sources : ses corrections (22/12 : loto, nqar3, sahha, lazmek), le corpus MADOran (33 000 mots d'Oran annotés,
 * Mendeley pgr766jbhp) et J. Guerrero, « Arabic of Oran ». Fréquences dans le corpus : شا 149, شوالا 23 (واش 3) ;
 * باغي 92 ; غادي 133 ; دروك 60, دوك 25 (درك 1) ; لوطو 19 (طوموبيل 0) ; نقارع 34 (نستنى 0) ; قاع 138 ; غاية 49 ; وينتا 3.
 */
const L: Array<[RegExp, string]> = [
  [/\b(?:la |l[ae]?[- ])?t[ou]{1,2}[mn]o?bil(?:e|a)?s?\b/gi, 'loto'],
  [/\bd[iy]?y?al(i|ek|k|na|kom|koum|ha|hom|houm|o|ou)?\b/gi, 'ta3$1'],
  [/(?<!\p{L})ta[aâ]['’]?(?!\p{L}|\d)/giu, 'ta3'], [/\btaa3/gi, 'ta3'],
  [/\b(?:daba|dorka|derwek|dorwek)\b/gi, 'drouk'],
  [/\b(?:wakha|safi)\b/gi, 'saha'],
  [/\b(?:wach|wech|ach|achmen|chmen|wachmen) (?:men )?mod[èe]le?\b/gi, 'chawala le modèle'],
  [/\bt(?:7|h)[ea]b\b/gi, 'tebghi'], [/\bt(?:7|h)[ea]bb?ou\b/gi, 'tebghou'],
  [/\b(?:chno|chnou|chnu|achno|achnou|shno|shnou|wachnou|chnahowa|chnowa)\b/gi, 'chawala'],
  [/\b(?:fo[9qk]ach|fou[9qk]ach|imta|emta|wa[kq]te?h)\b/gi, 'winta'],
  [/\bkh[ae]?ss?(?:ni|sni)\b/gi, 'lazemni'], [/\bkhass?[ae]?k\b/gi, 'lazmek'], [/\bkhass?na\b/gi, 'lazemna'], [/\bkhass?kou?m\b/gi, 'lazemkom'], [/\bkhasso(?:u)?\b/gi, 'lazemlah'], [/\bkhass\b/gi, 'lazem'],
  [/\bbghit\b/gi, 'rani baghi'], [/\b(?:mezyan|mzyan|mezian|mzian)a?\b/gi, 'ghaya'], [/\b(?:zwin|zouin|zwina)\b/gi, 'chbab'], [/\b3afak\b/gi, 'svp'],
  [/\bn(?:e)?stenn?aw(?:e|a)?k\b/gi, 'nqar3ouk'], [/\bn(?:e)?stenn?aw(?:kom|koum)\b/gi, 'nqar3oukom'], [/\bn(?:e)?stenn?a(?:w|ou)\b/gi, 'nqar3ou'], [/\bt(?:e)?stenn?a(?:ch)?\b/gi, 'tqare3'],
  [/\bn[9qk]a(?:d|dd)(?:o|ou|u)\b/gi, 'nedjmou'], [/\bt[9qk]add?\b/gi, 'tnedjem'],
  [/\bk(?:an|a n)(chouf|dir|hdar|khdem|goul|9oul|jib|kri)(ou|o|w)?\b/gi, 'n$1$2'], [/\bk(?:at|a t)(chouf|dir|hdar|khdem|goul|9oul|jib|kri)(i|ou)?\b/gi, 't$1$2'],
  [/\bya (?=kh[ou]{1,2}ya\b)/gi, ''], [/\bkhoya\b/gi, 'khouya'],
];
const A0 = '(^|[^\\u0621-\\u065F])([وفبل]?)', A1 = '(?![\\u0621-\\u065F])';
const A: Array<[RegExp, string]> = ([
  ['(?:ال)?ط[وا]?[ومن]*و?بيل(?:ة|ا)?', 'لوطو'], ['ديال', 'تاع'], ['ديالي', 'تاعي'], ['ديالك', 'تاعك'], ['ديالنا', 'تاعنا'], ['ديالكم', 'تاعكم'], ['ديالو', 'تاعو'], ['ديالها', 'تاعها'],
  ['دابا', 'دروك'], ['(?:واخا|صافي)', 'صحا'], ['(?:شنو|شنوا|أشنو|اشنو|آشنو|واشنو|شنوة)', 'شوالا'],
  ['(?:واش|أش|اش) من موديل', 'شوالا الموديل'], ['تحب', 'تبغي'], ['تحبو', 'تبغو'],
  ['(?:خاصك|خصك)', 'لازمك'], ['(?:خاصني|خصني)', 'لازمني'], ['(?:خاصنا|خصنا)', 'لازمنا'], ['(?:خاصكم|خصكم)', 'لازمكم'],
  ['(?:فوقاش|إمتى|امتى)', 'وينتا'], ['(?:مزيان|مزيانة)', 'غاية'], ['زوين', 'شباب'], ['زوينة', 'شابة'], ['عافاك', 'الله يخليك'],
  ['نستناوك', 'نقارعوك'], ['نستناوكم', 'نقارعوكم'], ['نستناو', 'نقارعو'], ['نستنى', 'نقارع'], ['يا خويا', 'خويا'],
] as Array<[string, string]>).map(([a, b]) => [new RegExp(`${A0}${a}${A1}`, 'g'), `$1$2${b}`]);

/** Remplace les mots marocains (ou d'Alger) par ceux d'Oran. Majuscule du début gardée. À n'appeler que sur de la darija. */
export function oranais(text: string): string {
  let t = text;
  for (const [re, to] of L) t = t.replace(re, (m, ...g) => {
    const out = to.replace(/\$(\d)/g, (_, i) => (typeof g[Number(i) - 1] === 'string' ? g[Number(i) - 1] as string : ''));
    return out && /^\p{Lu}/u.test(m) ? out.charAt(0).toUpperCase() + out.slice(1) : out;
  });
  for (const [re, to] of A) t = t.replace(re, to);
  return t.replace(/[ \t]{2,}/g, ' ');
}
/** Mots qui trahissent une réponse marocaine : servent aux tests, et à redemander au cerveau. */
export const MOROCCAN = /\b(?:d[iy]?y?al(?:i|ek|na|kom)?|daba|wakha|bghit|khass?(?:ni|ek|na|kom)|t[ou]m[ou]bil|chno|achno|mezyan|zwin|3afak|kan(?:dir|chouf|goul))\b|ديال|دابا|واخا|شنو|خاصك|مزيان|زوين|عافاك|طوموبيل|فوقاش/i;

/** Consigne donnée au cerveau quand le client écrit en darija. */
export const ORAN_CLIENT_RULE = `TU ES D'ORAN (وهران) ET TU ÉCRIS COMME UN ORANAIS, pas comme un Marocain ni un Algérois. Mots d'Oran :
- quoi = cha / chawala (شا / شوالا), jamais « chno » ; vouloir = baghi, nebghi, tebghi (باغي) ; maintenant = drouk (دروك) ; quand = winta (وينتا) ; où = win ; combien = ch7al ; oui = wah ; d'accord = saha ; bien = ghaya (غاية), mlih ; tout = ga3 (قاع) ; aussi = tani ; seulement = ghir ; mais = bessah (بصح) ; il y a = kayen, il n'y a pas = makanch ; merci = sahit (صحيت).
- à quelqu'un = ta3, ta3ek, ta3na (تاع), jamais « dyal » ; il faut = lazem, lazmek, jamais « khassek » ; pouvoir = nedjem, tnedjem, nedjmou ; attendre = nqare3, nqar3ouk, jamais « nstenna » ; chercher = n7awes ; futur = ghadi (غادي) + verbe ; en train de = rani, rana + verbe, jamais « kan- / kat- ».
- la voiture = loto (لوطو), jamais « tomobil » ; le logement = sekna (سكنة), dar.
- Beaucoup de français dedans, comme à Oran : la dispo, les dates, le conducteur, l'assurance, les papiers, la douane, le budget, réserver, c'est bon.
- Poli avec un client : « khouya » seulement s'il l'a dit avant. Phrases courtes. Un mot dont tu n'es pas sûr → mets le mot français.
`;
