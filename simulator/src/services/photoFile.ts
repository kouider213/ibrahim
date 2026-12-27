// 27/12 : photos et nombres des fiches d'annonces (VENTE AUTO, IMMOBILIER).
import { shrinkPhoto } from '../components/ui/PhotoChoice.tsx';

/** Réduites (une photo d'iPhone = 3 à 5 Mo, l'envoi dépassait la limite du serveur dès 5 photos), l'une après l'autre : quinze ensemble font fermer Safari. */
export async function photoDataUrls(files: File[], max = 15): Promise<string[]> {
  const out: string[] = [];
  for (const f of files.slice(0, max)) out.push(await shrinkPhoto(f, 1920));
  return out;
}
/** « 2 450 000 », « 2.450.000 », « 85,5 » → nombre ; vide → null ; illisible → NaN. */
export function readNum(v: string): number | null {
  let s = v.replace(/[\s\u00a0\u202f']/g, ''); if (!s) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  return Number(s.replace(',', '.'));
}
/** En Algérie on parle en centimes : 2 450 000 DA = « 245 millions ». Pour voir tout de suite un zéro de trop. */
export function millions(v: string, currency: string): string {
  const n = readNum(v); if (n == null || !(n >= 10_000) || currency === 'EUR') return '';
  const m = n / 10_000, f = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');
  return m >= 1000 ? `= ${f(m / 1000)} milliard${m >= 2000 ? 's' : ''} (en centimes)` : `= ${f(m)} million${m >= 2 ? 's' : ''} (en centimes)`;
}
