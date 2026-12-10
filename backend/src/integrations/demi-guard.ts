/** 10/12 (auto-critique 1lk32) : « 1 demi tartine fromage » était pris pour des demi-comprimés (Liberté) → repas refusé par FORME,
 *  et le cerveau a raconté un faux changement d'outil. Module SANS dépendance (importé par liberte.ts ET forme-food.ts). */
// 10/12 garde-fou (auto-critique 1lk32) : la liste d'aliments ne suffira jamais (« demi pastèque », « demi-écrémé », « demi-heure »).
// Ses vraies prises (conversations 30/10 → 10/12) : « demi » est SEUL (fin de phrase) ou suivi d'un petit mot / d'un moment
// (« 2 demi aujourd'hui », « 4 demi se matin est 2 demi a 12h », « un demi de … », « 3 demi mais je… »).
// « demi + NOM » (demi tartine, demi-portion, demi blanc de poulet, demi-heure) = un adjectif → ce « demi » n'est PAS un comprimé.
const PILL_NEXT = /^(comprim\w*|cachets?|cp|de|d|du|des|aujourd[a-z]*|aujaurd[a-z]*|auj|ajd|je|j|jai|tu|il|se|ce|cet|cette|ces|a|à|au|aux|est|et|ou|mais|donc|car|alors|puis|quand|parce|pris|prise|prit|prix|pri|autoris[a-zé]*|depuis|en|le|la|les|l|ma|mon|matin|midi|soir|soirée|nuit|hier|réveil|reveil|là|avant|après|apres|vers|pour|plus|moins|seulement|encore|maintenant|ok|déjà|deja|tout|total|sur|dans|avec|sans|pas|non|oui|aussi|seul|ensemble|chaque|par|jusqu\w*|\d+h?\d*)$/;
/** Au moins un « demi » de la phrase est un comprimé (seul ou suivi d'un petit mot), pas l'adjectif d'un nom (« demi tartine »). */
export function hasPillDemi(text: string): boolean {
  const t = text.toLowerCase().replace(/[’`]/g, "'");
  for (const m of t.matchAll(/\bdemi(?:e|s|es)?\b([\s-]*)([a-zà-ÿœ0-9]*)/g)) {
    const next = m[2] ?? '';
    if (!next) return true;                                         // « je pris 2 demi » (fin / ponctuation)
    if (/^comprim|^cachet/.test(next)) return true;                 // « demi-comprimé »
    if (m[1]!.includes('-')) continue;                              // « demi-portion », « demi-écrémé », « demi-heure »
    if (PILL_NEXT.test(next)) return true;
  }
  return false;
}
