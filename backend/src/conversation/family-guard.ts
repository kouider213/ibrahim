/**
 * 05/12 Kouider : « les parents vivent avec moi, il doit arrêter de dire prends des nouvelles de tes parents ».
 * Ses parents, sa femme et Ibrahim vivent sous son toit → toute phrase qui lui dit d'APPELER ses parents / sa mère / son père
 * ou de « prendre de leurs nouvelles » est retirée de ce qui part (Telegram, réponses du cerveau).
 * « La famille à Oran » = belle-famille : non concernée.
 */
const WHO = String.raw`(?:tes|vos|ses)\s+parents|ta\s+m[èe]re|ton\s+p[èe]re|ta\s+maman|ton\s+papa|tes\s+vieux`;
const ACT = String.raw`appel(?:le|les|er|ez)?|t[ée]l[ée]phon\w*|prend(?:s|re|ez)?\s+(?:des|de\s+leurs|de\s+ses)\s+nouvelles|des\s+nouvelles|(?:un\s+)?(?:petit\s+)?(?:message|sms|coup\s+de\s+fil|vocal)\s+(?:à|a)`;
const SENT = new RegExp(String.raw`[^.!?\n]*(?:\b(?:${ACT})\b[^.!?\n]{0,50}?(?:${WHO})|(?:${WHO})[^.!?\n]{0,30}?\b(?:appel\w*|des\s+nouvelles)\b)[^.!?\n]*[.!?…]*`, 'gi');

export const HOME_FACT = 'FAIT FIXE SUR KOUIDER : il vit sous le même toit que sa femme Fatima, leur fils Ibrahim ET SES PARENTS (en Belgique). Ne lui propose JAMAIS d\'appeler ses parents, sa mère ou son père, ni de « prendre de leurs nouvelles » ou de leur écrire : il les voit chaque jour. Pas de « loin de ta famille ». HALAL UNIQUEMENT : Kouider et sa famille sont musulmans. Idée de repas, recette, courses ou restaurant = jamais de porc (jambon, lardons, bacon, chorizo, saucisson) ni d\'alcool (vin, bière), même dans une sauce.';

export function scrubParentCalls(text: string): string {
  if (!text || !/parent|m[èe]re|p[èe]re|maman|papa|vieux/i.test(text)) return text;
  const out = text.replace(SENT, ' ')
    .split('\n').filter(l => !/^\s*(?:[-•*▫️✅]+|\d+[.)])\s*[.!?…]*\s*$/.test(l)).join('\n')
    .replace(/[ \t]{2,}/g, ' ').replace(/ +([.,])/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
  return out.length >= 3 ? out : text;
}
