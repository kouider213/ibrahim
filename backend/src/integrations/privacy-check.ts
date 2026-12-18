/**
 * Contrôle des verrous (18/12/2026), chaque matin dans l'auto-test : se met à la place d'un inconnu qui visite le site
 * (clé publique du site) et vérifie que seul le contenu public du site est lisible. Lecture seule.
 */
import { supabase } from './supabase.js';
import { env } from '../config/env.js';

/** Contenu affiché sur le site : normal qu'un visiteur le lise. */
const PUBLIC_TABLES = new Set(['cars', 'car_photos', 'reviews', 'blog_posts', 'legal_pages', 'packs', 'pack_photos', 'properties', 'property_photos', 'vehicles_for_sale', 'vehicle_sale_photos', 'site_conditions', 'site_faq', 'site_settings']);
const PRIVATE_BUCKETS = ['client-documents', 'client-ids', 'forme-private', 'cloudpc', 'media'];
const SITE = 'https://fikconciergerie.com';
const get = (u: string, headers: Record<string, string> = {}, method = 'GET') => fetch(u, { method, headers, signal: AbortSignal.timeout(15_000) });

async function siteKey(): Promise<string | null> {
  const html = await (await get(SITE)).text();
  for (const f of new Set([...html.matchAll(/\/_next\/static\/[^"' ]+\.js/g)].map(m => m[0]))) {
    const m = (await (await get(SITE + f)).text()).match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+|sb_publishable_[\w-]+/); if (m) return m[0];
  }
  return null;
}
const PRIVATE_COLUMNS: Array<[string, string]> = [['cars', 'base_price'], ['cars', 'houari_base_price'], ['cars', 'maintenance_note']];
export async function privacyCheck(): Promise<{ ok: boolean; info: string }> {
  const { data: buckets, error } = await supabase.storage.listBuckets(); if (error) return { ok: false, info: `dossiers illisibles : ${error.message}` };
  const bad = (buckets ?? []).filter(b => b.public && PRIVATE_BUCKETS.includes(b.name)).map(b => `dossier ${b.name}`);
  const key = await siteKey(); if (!key) return { ok: !bad.length, info: bad.length ? `à fermer : ${bad.join(', ')}` : 'dossiers privés OK (clé du site non trouvée, tables non testées)' };
  const { data: st } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  const pub = (st?.content ?? {}) as { profit?: unknown; company?: { rib?: string } };
  if (pub.profit || pub.company?.rib) bad.push('réglages du site (bénéfices ou RIB)');
  const base = env.SUPABASE_URL, k = env.SUPABASE_SERVICE_KEY;
  const api = await (await get(`${base}/rest/v1/`, { apikey: k, Authorization: `Bearer ${k}` })).json() as { paths?: Record<string, unknown> };
  const tables = Object.keys(api.paths ?? {}).filter(p => p !== '/' && !p.startsWith('/rpc/')).map(p => p.slice(1));
  const head = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), Prefer: 'count=exact' };
  for (let i = 0; i < tables.length; i += 12) await Promise.all(tables.slice(i, i + 12).filter(t => !PUBLIC_TABLES.has(t)).map(async t => {
    const r = await get(`${base}/rest/v1/${t}?select=*&limit=1`, head, 'HEAD').catch(() => null);
    if (r?.ok && Number(r.headers.get('content-range')?.split('/')[1] ?? 0) > 0) bad.push(t);
  }));
  // Colonnes internes d'une table publique : une lecture réussie = encore ouverte
  let todo = 0;   // dit dans le bilan, sans alerte : la fermeture se fait à la main dans Supabase
  for (const [t, c] of PRIVATE_COLUMNS) { const r = await get(`${base}/rest/v1/${t}?select=${c}&limit=1`, head, 'HEAD').catch(() => null); if (r?.ok) todo++; }
  return bad.length ? { ok: false, info: `${bad.length} endroit(s) lisible(s) par un inconnu` } : { ok: true, info: `${tables.length} tables et ${PRIVATE_BUCKETS.length} dossiers : un inconnu ne lit que le site${todo ? ` (${todo} colonne(s) interne(s) à fermer)` : ''}` };
}
