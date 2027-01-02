// 02/01/2027 Kouider : « les clients indiquent tous service rendu tant que j'ai pas rajouté un autre compte ; le jour où je mets mon compte,
// je le remplace depuis Dzaryx et il change partout ». UN seul compte : fiche société (company.ts, rangé en privé) ; sinon le compte provisoire (resa:banque).
import { kvGet } from './app-store.js';
import { getCompany, type Company } from './company.js';
import { ibanOf } from './iban.js';

export const REF_TEMP = 'Service rendu';
export type Account = Pick<Company, 'rib' | 'banque' | 'titulaire' | 'bic' | 'refVirement'>;

/** IBAN (clé vérifiée) ou RIB algérien (20 chiffres), bien espacé. null = numéro faux ou incomplet. */
export function cleanRib(raw: string): string | null {
  const id = ibanOf(raw.toUpperCase().replace(/[-.]/g, ' '));
  if (id) return /^\d+$/.test(id) ? `${id.slice(0, 3)} ${id.slice(3, 8)} ${id.slice(8, 18)} ${id.slice(18)}` : id.replace(/(.{4})(?=.)/g, '$1 ');
  const c = raw.replace(/[\s.-]/g, '').toUpperCase();
  return ibanOf(c) ? cleanRib(c.replace(/(.{4})(?=.)/g, '$1 ')) : null;
}
/** « titulaire : X, IBAN : …, BIC : …, banque : … » (texte libre) → les cases. */
export function parseAccount(text: string): Account | null {
  const rib = cleanRib(text) ?? cleanRib(/(?:iban|rib)\s*:?\s*([A-Z0-9 .-]{15,45})/i.exec(text)?.[1] ?? '');
  if (!rib) return null;
  const f = (re: RegExp) => re.exec(text)?.[1]?.trim() || undefined;
  return { rib, titulaire: f(/(?:titulaire|au nom de)\s*:?\s*([^\n,;]+)/i), bic: f(/(?:bic|swift)(?:\s*\/\s*swift)?\s*:?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/i)?.toUpperCase(),
    banque: f(/banque\s*:\s*([^\n,;]+)/i), refVirement: f(/r[ée]f[ée]rence\s*:\s*([^\n,;]+)/i) };
}
export const isIban = (rib?: string): boolean => /^[A-Z]{2}\d/.test(rib ?? '');
/** Le compte tel que le client le lit. */
export const accountText = (a: Account): string => [a.titulaire && `Titulaire : ${a.titulaire}`, `${isIban(a.rib) ? 'IBAN' : 'RIB'} : ${a.rib}`, a.bic && `BIC / SWIFT : ${a.bic}`, a.banque && `Banque : ${a.banque}`].filter(Boolean).join('\n');
/** Ce que le client écrit sur le virement : son réglage ; sinon « Service rendu » (compte provisoire) ou le numéro de réservation (compte de la société). */
export function payRef(a: Account, bookingRef: string): string {
  const r = a.refVirement?.trim();
  return !r ? (a.rib ? bookingRef : REF_TEMP) : /^(?:le )?num[ée]ro(?: de (?:la )?r[ée]servation)?$/i.test(r) ? bookingRef : r;
}
/** Le compte à donner aujourd'hui. null = aucun compte enregistré. Base muette = erreur (jamais un ancien compte à la place du nouveau). */
export async function payAccount(): Promise<{ text: string; own: boolean; ref: (bookingRef: string) => string } | null> {
  const c = await getCompany(), text = c.rib ? accountText(c) : await kvGet('resa:banque');
  return text ? { text, own: !!c.rib, ref: b => payRef(c, b) } : null;
}
export const refText = (a: Account): string => { const r = payRef(a, '#'); return r === '#' ? 'le numéro de réservation' : `« ${r} »`; };
/** Image du compte, fabriquée depuis la fiche : elle suit donc tout changement. */
export async function accountImage(a: Account): Promise<string> {
  const { createCanvas } = await import('@napi-rs/canvas'), F = await import('./canvas-fonts.js');
  const font = await F.canvasFont(), rows = accountText(a).split('\n').map(l => l.split(' : ') as [string, string]);
  const W = 1080, H = 230 + rows.length * 130, c = createCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#0f1115'; x.fillRect(0, 0, W, H); x.fillStyle = '#d4af37'; x.fillRect(0, 0, W, 10);
  x.font = `bold 46px ${font}`; x.fillText('FIK Conciergerie', 60, 95);
  x.fillStyle = '#a8adb7'; x.font = `28px ${font}`; x.fillText('Coordonnées bancaires', 60, 142);
  rows.forEach(([k, v], i) => {
    const y = 220 + i * 130; x.fillStyle = '#a8adb7'; x.font = `26px ${font}`; x.fillText(k, 60, y);
    let s = 44; x.fillStyle = '#ffffff'; do x.font = `bold ${s}px ${font}`; while (x.measureText(v).width > W - 120 && --s > 20); x.fillText(v, 60, y + 52);
  });
  return c.toBuffer('image/jpeg').toString('base64');
}
