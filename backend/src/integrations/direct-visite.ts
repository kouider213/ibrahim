// 20/12/2026 — RÉPONSES SANS IA : devant un vendeur, « il dit 2300 » ne doit jamais attendre un cerveau gratuit saturé (vu au banc d'essai).
// Le code reconnaît la phrase et répond tout de suite. Au moindre doute → null : le cerveau normal répond.
import { stripCtx } from './strip-ctx.js';
import { norm } from './flip-signals.js';
export type Direct = { action: 'il_dit'; montant: number; mon_offre?: number } | { action: 'sur_place' } | { action: 'comparer' };
const num = (s: string) => Number(s.replace(/\D/g, '')), N = '(\\d{1,2}[ .]?\\d{3}|\\d{3})';
const IL = new RegExp(`\\b(?:il|elle|(?:le vendeur|la vendeuse)(?: (?:de la|de l|du|de) \\w+(?: \\w+)?)?) (?:me |m |en )?(?:dit|demande|veut|propose|descend|reste|bloque|accepte)(?: plus| maintenant| toujours)?(?: a| de)? ?${N}\\b(?! ?(?:km|kilo|da\\b|dinar|jour|min|fois|pour cent))`);
const MOI = new RegExp(`\\b(?:(?:moi )?j ai (?:propose|offert|dit)|je (?:propose|lui ai dit|lui ai propose)|mon offre(?: est| c est)?)(?: a| de)? ?${N}\\b`);
export function parseVisite(raw: string): Direct | null {
  const brut = stripCtx(raw).trim(); if (!brut || brut.length > 160) return null;
  const t = norm(brut).replace(/[^\w.]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/ +/g, ' ').trim(); if (/\b(?:client|location|louer|loue|houari|maison|appart|terrain|snus|caution|reservation)\b/.test(t)) return null;
  if (/^(?:ca y est )?je suis (?:arrive |la )?(?:devant|avec|chez|a cote de) (?:la voiture|le vendeur|la vendeuse)$/.test(t)) return { action: 'sur_place' };
  if (/^(?:alors )?(?:laquelle|quelle voiture)(?: est ce que)? (?:je prends|je choisis|j achete|tu prendrais|tu me conseilles|est la mieux|est la meilleure)(?: entre| parmi| des)?(?: (?:les|mes))?(?: voitures?)?(?: (?:a voir|que je (?:dois |vais )?(?:aller )?voir|que je suis))?$/.test(t)) return { action: 'comparer' };
  const il = IL.exec(t); if (!il) return null;
  const a = num(il[1]!), m = MOI.exec(t), b = m ? num(m[1]!) : 0;
  return a >= 300 && a <= 60_000 ? { action: 'il_dit', montant: a, ...(b >= 100 && b <= 60_000 ? { mon_offre: b } : {}) } : null;
}
/** Réponse du code, ou null s'il n'a aucune voiture à voir (« il dit 2300 » parle alors d'autre chose). */
export async function visiteDirect(raw: string): Promise<string | null> {
  const d = parseVisite(raw); if (!d) return null;
  const F = await import('./flip.js'), l = (await F.flipDeals()).filter(x => x.etat === 'a_voir'); if (!l.length) return null;
  const t = norm(stripCtx(raw)).replace(/[^\w]+/g, ' '), hit = l.filter(x => norm(x.title).split(' ').some(w => w.length > 2 && !/^\d+$/.test(w) && t.split(' ').includes(w)));
  // « il dit 2300 » sans voiture nommée ni mot de vente, et sans visite aujourd'hui : ce n'est peut-être pas une voiture
  const jour = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
  if (d.action === 'il_dit' && !hit.length && !/vendeu|voiture|annonce/.test(t) && !d.mon_offre && !l.some(x => x.visite?.d === jour)) return null;
  return F.flipTool({ ...d, ...(hit.length === 1 ? { voiture: hit[0]!.id } : {}) });
}
