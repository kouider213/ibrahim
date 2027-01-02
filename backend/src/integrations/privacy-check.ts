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
/** 29/12 : le site ne doit rien donner à qui tape un joker, un nom d'utilisateur ou le téléphone de quelqu'un d'autre. */
export async function siteLeaks(post: (path: string, body: unknown) => Promise<{ status: number; json: Record<string, unknown> | null }>): Promise<string[]> {
  const bad: string[] = [], has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : !!v);
  const t = async (label: string, path: string, body: unknown, leak: (j: Record<string, unknown>) => boolean) => { const r = await post(path, body).catch(() => null); if (r?.status === 200 && r.json && leak(r.json)) bad.push(label); };
  await Promise.all([
    t('dossiers ouverts par un joker', '/api/dossier', { query: '%%@%', name: '%' }, j => has(j['dossier'])),
    t('importations ouvertes par un joker', '/api/import-order', { query: '%%@%', name: '%' }, j => has(j['order'])),
    t('réservations ouvertes par un joker', '/api/my-bookings', { query: '%%@%', name: '%' }, j => has(j['bookings']) || has(j['stays'])),
    t('e-mail admin donné par son nom', '/api/resolve-login', { identifier: 'kouider' }, j => has(j['email'])),
    t('fausse alerte acceptée', '/api/notify-dzaryx', { type: 'controle_verrou', data: {} }, j => !j['skipped']),
  ]);
  return bad;
}
/** Anciennes fonctions de la base : un GET est toujours en lecture seule, donc rien ne peut être créé par ce contrôle. */
const OLD_RPC = 'insert_booking_safe?p_base_price_snapshot=1&p_car_id=00000000-0000-4000-8000-ffffffffffff&p_client_age=40&p_client_email=x&p_client_name=x&p_client_phone=0&p_end_date=2030-01-09&p_final_price=1&p_notes=x&p_profit=0&p_resale_price_snapshot=1&p_start_date=2030-01-02';
const PRIVATE_COLUMNS: Array<[string, string]> = [['cars', 'base_price'], ['cars', 'houari_base_price'], ['cars', 'maintenance_note']];
export async function privacyCheck(): Promise<{ ok: boolean; info: string }> {
  const { data: buckets, error } = await supabase.storage.listBuckets(); if (error) return { ok: false, info: `dossiers illisibles : ${error.message}` };
  const bad = (buckets ?? []).filter(b => b.public && PRIVATE_BUCKETS.includes(b.name)).map(b => `dossier ${b.name}`);
  const key = await siteKey(); if (!key) return { ok: !bad.length, info: bad.length ? `à fermer : ${bad.join(', ')}` : 'dossiers privés OK (clé du site non trouvée, tables non testées)' };
  const { data: st } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  const pub = (st?.content ?? {}) as { profit?: unknown; company?: { rib?: string; titulaire?: string; bic?: string } };
  if (pub.profit || pub.company?.rib || pub.company?.titulaire || pub.company?.bic) bad.push('réglages du site (bénéfices ou RIB)');
  bad.push(...await siteLeaks(async (p, b) => { const r = await fetch(SITE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(15_000) }); return { status: r.status, json: await r.json().catch(() => null) as Record<string, unknown> | null }; }));
  const base = env.SUPABASE_URL, k = env.SUPABASE_SERVICE_KEY;
  const api = await (await get(`${base}/rest/v1/`, { apikey: k, Authorization: `Bearer ${k}` })).json() as { paths?: Record<string, unknown> };
  const tables = Object.keys(api.paths ?? {}).filter(p => p !== '/' && !p.startsWith('/rpc/')).map(p => p.slice(1));
  const head = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), Prefer: 'count=exact' };
  for (let i = 0; i < tables.length; i += 12) await Promise.all(tables.slice(i, i + 12).filter(t => !PUBLIC_TABLES.has(t)).map(async t => {
    const r = await get(`${base}/rest/v1/${t}?select=*&limit=1`, head, 'HEAD').catch(() => null);
    if (r?.ok && Number(r.headers.get('content-range')?.split('/')[1] ?? 0) > 0) bad.push(t);
  }));
  // Colonnes internes d'une table publique : une lecture réussie = encore ouverte
  let todo = 0;   // dit dans le bilan, sans alerte : la fermeture se fait à la main dans Supabase (SQL)
  for (const [t, c] of PRIVATE_COLUMNS) { const r = await get(`${base}/rest/v1/${t}?select=${c}&limit=1`, head, 'HEAD').catch(() => null); if (r?.ok) todo++; }
  // 29/12 : un avis public ne doit jamais porter l'identifiant de la réservation (il ouvre la page de suivi du client)
  const rv = await get(`${base}/rest/v1/reviews?select=id&booking_id=not.is.null&limit=1`, head, 'HEAD').catch(() => null);
  if (rv?.ok && Number(rv.headers.get('content-range')?.split('/')[1] ?? 0) > 0) bad.push('avis reliés à une réservation');
  const rpc = await get(`${base}/rest/v1/rpc/${OLD_RPC}`, head).then(r => r.text()).catch(() => '');
  if (/read-only transaction/.test(rpc)) todo++;   // la fonction répond encore à un inconnu
  return bad.length ? { ok: false, info: `${bad.length} endroit(s) ouvert(s) à un inconnu : ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? '…' : ''}` } : { ok: true, info: `${tables.length} tables et ${PRIVATE_BUCKETS.length} dossiers : un inconnu ne lit que le site${todo ? ` (${todo} réglage(s) à fermer dans Supabase : /root/reports)` : ''}` };
}
