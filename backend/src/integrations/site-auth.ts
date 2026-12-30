/**
 * 30/12 : UNE seule façon de se présenter au site. Le site n'accepte que le jeton interne (depuis le 13/11) ; cinq endroits envoyaient
 * encore l'ancienne clé → « accepter une réservation », les dossiers, l'importation et les photos étaient refusés (401) depuis l'app.
 */
export const SITE_URL = process.env['FIK_SITE_URL'] || 'https://fikconciergerie.com';
export function siteHeaders(): Record<string, string> {
  const token = process.env['INTERNAL_API_TOKEN'];
  if (!token) throw new Error('Cette action passe par le serveur principal, pas par le secours. Rien n’a été changé.');
  return { 'Content-Type': 'application/json', 'x-internal-token': token };
}
