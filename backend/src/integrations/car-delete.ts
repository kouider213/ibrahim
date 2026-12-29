/** 20/12 : UNE seule suppression de voiture, partout (app PARC, outil de Dzaryx, offre partenaire).
 *  Efface : ville (AGENCES), exception d'âge/passeport, offre chez son partenaire, photos, vues, rappels en attente, puis la fiche.
 *  Jamais si elle a des locations ou de l'argent noté : les comptes seraient faux → { history } et rien n'est touché. */
import { supabase } from './supabase.js';

export type CarDelete = { ok: true; name: string; done: string[] } | { ok: false; name: string; history: string } | { ok: false; missing: true };

export async function deleteCarEverywhere(id: string, o: { keepPartnerOffer?: boolean } = {}): Promise<CarDelete> {
  const { data: car, error: e0 } = await supabase.from('cars').select('id, name').eq('id', id).maybeSingle();
  if (e0) throw new Error(e0.message);
  if (!car) return { ok: false, missing: true };
  const count = async (t: string) => { const r = await supabase.from(t).select('id', { count: 'exact', head: true }).eq('car_id', id); if (r.error) throw new Error(r.error.message); return r.count ?? 0; };
  const nb = await count('bookings'), nc = await count('cash_entries');
  if (nb || nc) return { ok: false, name: car.name, history: [nb && `${nb} location${nb > 1 ? 's' : ''}`, nc && `${nc} entrée${nc > 1 ? 's' : ''} d'argent`].filter(Boolean).join(', ') };
  const done: string[] = [];
  // d'abord tout ce qui la montre ailleurs, ensuite la fiche (un échec au milieu ne laisse jamais une fiche orpheline sur le site)
  await (await import('./agencies.js')).agencyForgetCar(id); done.push('ville');
  await (await import('./rental-rules.js')).forgetCarRule(id); done.push('conditions');
  if (!o.keepPartnerOffer) { const gone = await (await import('./partners.js')).forgetCar(id); if (gone.length) done.push(`offre chez ${gone.join(', ')}`); }
  await import('./mes-biens.js').then(m => m.forgetAsset(`car:${id}`)).catch(() => {});
  await import('./equip.js').then(m => m.forgetEquip(id)).catch(() => {});
  for (const t of ['car_photos', 'car_views']) { const { error } = await supabase.from(t).delete().eq('car_id', id); if (error) console.warn('[voiture] suppression', t, error.message); }
  await supabase.from('reminders').delete().like('dedup_key', `car:${id}:%`).eq('status', 'PENDING');
  const { error } = await supabase.from('cars').delete().eq('id', id);
  if (error) throw new Error(error.message);
  void import('../config/pricing.js').then(m => m.refreshPricing()).catch(() => {});
  void import('./rental-rules.js').then(m => m.syncPartnerRules()).catch(() => {});
  return { ok: true, name: car.name, done };
}
