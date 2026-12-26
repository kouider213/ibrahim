import { Router } from 'express';
import { v2 as cloudinary } from 'cloudinary';
import { supabase } from '../../integrations/supabase.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { env } from '../../config/env.js';
import { kvGet, kvGetStrict, kvSet } from '../../integrations/app-store.js';
import { inAssociateContext } from '../../auth/associate.js';
import { itemMode, itemKey } from '../../auth/assoc-scope.js';
import { editScope } from '../../integrations/supabase.js';

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME ?? '',
  api_key:    env.CLOUDINARY_API_KEY    ?? '',
  api_secret: env.CLOUDINARY_API_SECRET ?? '',
});

const router = Router();

// Upload une liste de photos (base64 ou URL) vers Cloudinary → renvoie les URLs.
async function uploadPhotos(list: unknown, folder: string): Promise<string[]> {
  if (!Array.isArray(list)) return [];
  const urls: string[] = [];
  for (const raw of list.slice(0, 15)) {
    const s = String(raw ?? '');
    if (!s) continue;
    try {
      if (s.startsWith('http')) { urls.push(s); continue; }
      const dataUri = s.startsWith('data:') ? s : `data:image/jpeg;base64,${s}`;
      const up = await cloudinary.uploader.upload(dataUri, { folder });
      urls.push(up.secure_url);
    } catch { /* skip cette photo */ }
  }
  return urls;
}

// Schéma UNIFIÉ app + site : un seul stock de biens. Le site (fikconciergerie)
// lit title/transaction/price/city/status='disponible'. L'app garde en plus
// monthly_rent/tenant_name pour la gestion interne (locations Houari).
// `name` = colonne legacy NOT NULL → toujours mirror de title.
// Statuts unifiés : disponible (visible site) | loué | vendu | en_travaux.

// Champs acceptés en écriture (whitelist — évite le mass-assignment sur id/created_at).
const PROP_WRITABLE = new Set([
  'title', 'type', 'transaction', 'status', 'price', 'price_type', 'currency',
  'city', 'district', 'surface', 'rooms', 'bedrooms', 'bathrooms', 'floor',
  'image_url', 'description', 'conditions', 'featured',
  'monthly_rent', 'tenant_name', 'address', 'notes',
]);

// Normalise un statut hérité de l'app ('libre') vers le vocabulaire site.
function normStatus(s?: string | null): string | undefined {
  if (!s) return undefined;
  return s === 'libre' ? 'disponible' : s;
}

// GET /api/immo/properties
router.get('/properties', requireMobileAuth, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const costs = await loadCosts();
    res.json({ properties: (data ?? []).map(p => ({ ...p, ...(costs[`p:${p.id}`] ?? {}), solo: !['mine', '50'].includes(itemMode('properties', p.id) ?? '') })) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/immo/properties — crée un bien visible app + site
router.post('/properties', requireMobileAuth, async (req, res) => {
  const b = req.body as Record<string, any>;
  const title = (b.title ?? b.name)?.toString().trim();
  if (!title) { res.status(400).json({ error: 'title (ou name) requis' }); return; }

  const transaction = b.transaction === 'vente' ? 'vente' : 'location';
  // Prix canonique = price ; en location le loyer mensuel = price (miroir monthly_rent).
  const price = b.price != null ? Number(b.price)
              : b.monthly_rent != null ? Number(b.monthly_rent)
              : null;
  const num = (v: unknown) => (v != null && v !== '' ? Number(v) : null);
  // Location : loyer par mois (défaut) ou par jour.
  const perDay = transaction === 'location' && b.price_type === 'jour';
  try {
    const { data, error } = await supabase.from('properties').insert({
      title,
      name:         title,                                  // legacy NOT NULL = mirror
      type:         b.type   || 'appartement',
      transaction,
      status:       normStatus(b.status) || 'disponible',
      price,
      price_type:   transaction === 'vente' ? 'total' : perDay ? 'jour' : 'mois',
      currency:     b.currency?.toString().trim() || 'DZD',
      city:         b.city?.toString().trim()     || 'Oran',
      district:     b.district?.toString().trim() || null,
      address:      b.address?.toString().trim()  || null,
      surface:      num(b.surface),
      rooms:        num(b.rooms),
      bedrooms:     num(b.bedrooms),
      bathrooms:    num(b.bathrooms),
      floor:        num(b.floor),
      description:  b.description?.toString().trim() || null,
      conditions:   b.conditions?.toString().trim()  || null,
      featured:     b.featured === true || b.featured === 'true',
      image_url:    b.image_url?.toString().trim() || null,
      monthly_rent: transaction === 'location' && !perDay ? price : null,
      tenant_name:  b.tenant_name?.toString().trim() || null,
      notes:        b.notes?.toString().trim()       || null,
    }).select().single();
    if (error) throw error;

    // Photos jointes (base64/URL) → Cloudinary + property_photos + image_url principale
    const urls = await uploadPhotos(b.photos, `properties/${data.id}`);
    if (urls.length) {
      await supabase.from('property_photos').insert(urls.map((url, i) => ({ property_id: data.id, url, position: i })));
      await supabase.from('properties').update({ image_url: urls[0] }).eq('id', data.id);
      data.image_url = urls[0];
    }
    res.status(201).json({ property: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// PATCH /api/immo/properties/:id
router.patch('/properties/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as Record<string, unknown>;
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) if (PROP_WRITABLE.has(k)) updates[k] = v;

  if ('status' in updates) updates['status'] = normStatus(updates['status'] as string);
  if ('title' in updates && updates['title']) updates['name'] = updates['title']; // garde le mirror legacy
  // En location, garde monthly_rent synchro avec price si le prix change.
  if ('price' in updates && !('transaction' in body)) { const { data: cur } = await supabase.from('properties').select('transaction, price_type').eq('id', id).maybeSingle(); if ((cur as { transaction?: string } | null)?.transaction === 'vente') body['transaction'] = 'vente'; else if ((cur as { price_type?: string } | null)?.price_type === 'jour') updates['price_type'] ??= 'jour'; }
  if ('price' in updates && (body['transaction'] ?? '') !== 'vente') updates['monthly_rent'] = updates['price'];
  if (updates['price_type'] === 'jour') updates['monthly_rent'] = null;
  updates['updated_at'] = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from('properties')
      .update(updates)
      .eq('id', id)
      .select().single();
    if (error) throw error;
    res.json({ property: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// DELETE /api/immo/properties/:id
router.delete('/properties/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  try {
    const { error } = await supabase.from('properties').delete().eq('id', id);
    if (error) throw error;
    await import('../../integrations/partners.js').then(m => m.forgetProperty(id)).catch(e => console.warn('[immo] offre partenaire', e));
    await import('../../integrations/mes-biens.js').then(m => m.forgetAsset(`immo:${id}`)).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/immo/properties/:id/photos — ajoute des photos à un bien EXISTANT
router.post('/properties/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const photos = (req.body as { photos?: unknown }).photos;
  try {
    const urls = await uploadPhotos(photos, `properties/${id}`);
    if (!urls.length) { res.status(400).json({ error: 'aucune photo valide' }); return; }
    const { count } = await supabase.from('property_photos').select('*', { count: 'exact', head: true }).eq('property_id', id);
    const base = count ?? 0;
    await supabase.from('property_photos').insert(urls.map((url, i) => ({ property_id: id, url, position: base + i })));
    const { data: prop } = await supabase.from('properties').select('image_url').eq('id', id).single();
    if (!(prop as { image_url?: string } | null)?.image_url) await supabase.from('properties').update({ image_url: urls[0] }).eq('id', id);
    res.json({ ok: true, added: urls.length, count: base + urls.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/immo/:kind/:id/photos/cover { url } — photo principale d'un bien (properties) ou d'une voiture à vendre (vehicles-for-sale)
router.post('/:kind(properties|vehicles-for-sale)/:id/photos/cover', requireMobileAuth, async (req, res) => {
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  const kind = req.params['kind'] === 'properties' ? 'property' : 'sale';
  try { const { setMediaCover } = await import('../../integrations/media-photos.js'); await setMediaCover(kind, String(req.params['id']), url); res.json({ ok: true }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// GET /api/immo/properties/:id/photos — liste les photos d'un bien
router.get('/properties/:id/photos', requireMobileAuth, async (req, res) => {
  try {
    const { data, error } = await supabase.from('property_photos').select('url, position').eq('property_id', req.params['id']).order('position', { ascending: true });
    if (error) throw error;
    res.json({ photos: data ?? [] });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// DELETE /api/immo/properties/:id/photos  body { url }
router.delete('/properties/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  try {
    await supabase.from('property_photos').delete().eq('property_id', id).eq('url', url);
    const { data: rest } = await supabase.from('property_photos').select('url').eq('property_id', id).order('position', { ascending: true }).limit(1);
    await supabase.from('properties').update({ image_url: (rest as { url?: string }[] | null)?.[0]?.url ?? null }).eq('id', id);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// ── VENTE VÉHICULES (vehicles_for_sale) ──────────────────────────────────────

// GET /api/immo/vehicles-for-sale
router.get('/vehicles-for-sale', requireMobileAuth, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('vehicles_for_sale')
      .select('id, brand, model, year, price, currency, status, mileage, image_url, fuel, transmission, city, description, condition, featured, created_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const costs = await loadCosts();
    res.json({ vehicles: (data ?? []).map(v => ({ ...v, ...(costs[`v:${v.id}`] ?? {}), solo: !['mine', '50'].includes(itemMode('vehicles_for_sale', v.id) ?? '') })) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/immo/vehicles-for-sale  (créer)
router.post('/vehicles-for-sale', requireMobileAuth, async (req, res) => {
  const b = req.body as Record<string, unknown>;
  if (!b['brand'] || !b['model']) { res.status(400).json({ error: 'brand et model requis' }); return; }
  try {
    const { data, error } = await supabase.from('vehicles_for_sale').insert([{
      brand:        b['brand'],
      model:        b['model'],
      year:         b['year']         ?? null,
      price:        b['price']        ?? null,
      currency:     b['currency']     ?? 'DZD',
      mileage:      b['mileage']      ?? null,
      fuel:         b['fuel']         ?? null,
      transmission: b['transmission'] ?? null,
      city:         b['city']         ?? null,
      description:  b['description']  ?? null,
      condition:    b['condition']    ?? null,
      featured:     b['featured'] === true || b['featured'] === 'true',
      status:       b['status']       ?? 'disponible',
    }]).select().single();
    if (error) throw error;

    const urls = await uploadPhotos(b['photos'], `vehicles_sale/${data.id}`);
    if (urls.length) {
      await supabase.from('vehicle_sale_photos').insert(urls.map((url, i) => ({ vehicle_id: data.id, url, position: i })));
      await supabase.from('vehicles_for_sale').update({ image_url: urls[0] }).eq('id', data.id);
      data.image_url = urls[0];
    }
    res.status(201).json({ vehicle: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// PATCH /api/immo/vehicles-for-sale/:id  (ex: marquer vendu)
const VFS_WRITABLE = new Set([
  'brand', 'model', 'year', 'price', 'currency', 'mileage', 'fuel', 'transmission',
  'city', 'description', 'condition', 'featured', 'status', 'image_url',
]);
router.patch('/vehicles-for-sale/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as Record<string, unknown>;
  const updates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) if (VFS_WRITABLE.has(k)) updates[k] = v;
  try {
    const { data, error } = await supabase
      .from('vehicles_for_sale')
      .update(updates)
      .eq('id', id)
      .select().single();
    if (error) throw error;
    res.json({ vehicle: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/immo/vehicles-for-sale/:id/photos — ajoute des photos à un véhicule EXISTANT
router.post('/vehicles-for-sale/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const photos = (req.body as { photos?: unknown }).photos;
  try {
    const urls = await uploadPhotos(photos, `vehicles_sale/${id}`);
    if (!urls.length) { res.status(400).json({ error: 'aucune photo valide' }); return; }
    const { count } = await supabase.from('vehicle_sale_photos').select('*', { count: 'exact', head: true }).eq('vehicle_id', id);
    const base = count ?? 0;
    await supabase.from('vehicle_sale_photos').insert(urls.map((url, i) => ({ vehicle_id: id, url, position: base + i })));
    const { data: v } = await supabase.from('vehicles_for_sale').select('image_url').eq('id', id).single();
    if (!(v as { image_url?: string } | null)?.image_url) await supabase.from('vehicles_for_sale').update({ image_url: urls[0] }).eq('id', id);
    res.json({ ok: true, added: urls.length, count: base + urls.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/immo/vehicles-for-sale/:id/photos
router.get('/vehicles-for-sale/:id/photos', requireMobileAuth, async (req, res) => {
  try {
    const { data, error } = await supabase.from('vehicle_sale_photos').select('url, position').eq('vehicle_id', req.params['id']).order('position', { ascending: true });
    if (error) throw error;
    res.json({ photos: data ?? [] });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// DELETE /api/immo/vehicles-for-sale/:id/photos  body { url }
router.delete('/vehicles-for-sale/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  try {
    await supabase.from('vehicle_sale_photos').delete().eq('vehicle_id', id).eq('url', url);
    const { data: rest } = await supabase.from('vehicle_sale_photos').select('url').eq('vehicle_id', id).order('position', { ascending: true }).limit(1);
    await supabase.from('vehicles_for_sale').update({ image_url: (rest as { url?: string }[] | null)?.[0]?.url ?? null }).eq('id', id);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// ── 29/11 : prix d'achat / prix proprio + « avec Houari » (app_kv, pas de colonne SQL) et VENDU / LOUÉ → bénéfice ──
// cost = ce que la voiture / le bien coûte (prix d'achat ou prix du propriétaire), solo = affaire avec Houari Douba / Houari bof
// → bénéfice à Kouider seul (pas de 50/50 avec Karim, fik-split.ts).
type Cost = { cost?: number | null; solo?: boolean; sold_price?: number | null; profit?: number | null; done_at?: string };
const COSTS_KEY = 'immo:costs';
async function loadCosts(): Promise<Record<string, Cost>> {
  try { return JSON.parse((await kvGet(COSTS_KEY)) ?? '{}') as Record<string, Cost>; } catch { return {}; }
}
async function patchCost(key: string, c: Cost): Promise<Cost> {
  const all = JSON.parse((await kvGetStrict(COSTS_KEY)) ?? '{}') as Record<string, Cost>;   // lecture en erreur = on n'écrit rien
  all[key] = { ...(all[key] ?? {}), ...c };
  await kvSet(COSTS_KEY, JSON.stringify(all));
  return all[key]!;
}
const numOrNull = (v: unknown) => (v === '' || v == null ? null : Number.isFinite(Number(v)) ? Number(v) : null);

// PATCH /api/immo/costs/:kind/:id { cost, solo }
router.patch('/costs/:kind(v|p)/:id', requireMobileAuth, async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const c: Cost = {};
  if ('cost' in b) c.cost = numOrNull(b['cost']);
  if ('solo' in b && req.mobileActor?.id !== 'karim') c.solo = b['solo'] !== false;   // seul Kouider choisit « à moi seul » (par défaut)
  try {
    const table = req.params['kind'] === 'v' ? 'vehicles_for_sale' : 'properties', id = String(req.params['id']);
    if (inAssociateContext() && !(await supabase.from(table).select('id').eq('id', id).maybeSingle()).data) { res.status(404).json({ error: 'Introuvable' }); return; }
    if (c.solo != null && (c.solo ? itemMode(table, id) === '50' : itemMode(table, id) !== 'mine')) await editScope(s => { if (c.solo) delete s.items[itemKey(table, id)]; else s.items[itemKey(table, id)] = { m: '50', at: new Date().toISOString() }; });   // partagé = l'associé le voit
    res.json({ cost: await patchCost(`${req.params['kind']}:${req.params['id']}`, c) });
  }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// DELETE /api/immo/vehicles-for-sale/:id
router.delete('/vehicles-for-sale/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  try {
    await supabase.from('vehicle_sale_photos').delete().eq('vehicle_id', id);
    const { error } = await supabase.from('vehicles_for_sale').delete().eq('id', id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

/** Note le bénéfice : Kouider → Mon argent (qui note aussi le partage), Karim → partage 50/50 seulement. */
async function recordProfit(actor: string | undefined, p: { cat: 'vente-voiture' | 'appartement'; label: string; profit: number; solo: boolean; client?: number; owner?: number; kind?: string; ref?: { src: string; id: string; title: string } }): Promise<string> {
  if (!(p.profit > 0)) return '';
  if (actor === 'karim') {
    const d = await (await import('../../integrations/fik-split.js')).addSplitDeal({ who: 'karim', cat: p.cat, label: p.label, margin: p.profit, houari_bof: p.solo });
    return d.houari_bof ? 'C\'est noté.' : `Bénéfice ${p.profit} € → ${d.karim} € pour toi, ${d.kouider} € pour Kouider.`;
  }
  const ma = await import('../../integrations/mon-argent.js');
  return p.cat === 'appartement' && p.client != null
    ? await ma.monArgentAdd({ cat: 'appartement', client: p.client, owner: p.owner ?? 0, kind: p.kind, label: p.label, ref: p.ref, houari_bof: p.solo })
    : await ma.monArgentAdd({ cat: 'vente-voiture', amount: p.profit, label: p.label, ref: p.ref, houari_bof: p.solo });
}

// POST /api/immo/vehicles-for-sale/:id/sold { sold_price, cost, profit_eur, solo } — voiture vendue + bénéfice noté
router.post('/vehicles-for-sale/:id/sold', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const { data: v, error } = await supabase.from('vehicles_for_sale').update({ status: 'vendu' }).eq('id', id).select('id, brand, model, year').single();
    if (error) throw error;
    const profit = Math.round((numOrNull(b['profit_eur']) ?? 0) * 100) / 100;
    // Karim ne choisit pas : le réglage posé par Kouider sur la voiture s'applique
    const solo = req.mobileActor?.id === 'karim' ? !['mine', '50'].includes(itemMode('vehicles_for_sale', id) ?? '') : b['solo'] !== false;
    const label = `${v.brand} ${v.model}${v.year ? ` ${v.year}` : ''} vendue`.slice(0, 60);
    await patchCost(`v:${id}`, { cost: numOrNull(b['cost']), sold_price: numOrNull(b['sold_price']), profit, solo, done_at: new Date().toISOString() });
    const msg = await recordProfit(req.mobileActor?.id, { cat: 'vente-voiture', label, profit, solo, ref: { src: 'import', id, title: label } });
    res.json({ ok: true, message: msg || 'Voiture marquée vendue.' });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// POST /api/immo/properties/:id/deal { client, owner, solo, status } — bien loué / vendu + bénéfice (prix client − prix proprio)
router.post('/properties/:id/deal', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const b = (req.body ?? {}) as Record<string, unknown>;
  const client = numOrNull(b['client']), owner = numOrNull(b['owner']) ?? 0;
  if (client == null || client <= 0 || owner < 0 || owner > client) { res.status(400).json({ error: 'Prix client et prix propriétaire (en €), client ≥ propriétaire' }); return; }
  try {
    const status = b['status'] === 'vendu' ? 'vendu' : 'loue';
    const { data: p, error } = await supabase.from('properties').update({ status, updated_at: new Date().toISOString() }).eq('id', id).select('id, title, name, type').single();
    if (error) throw error;
    const title = String(p.title || p.name || 'Bien');
    const solo = req.mobileActor?.id === 'karim' ? !['mine', '50'].includes(itemMode('properties', id) ?? '') : b['solo'] !== false;
    const profit = Math.round((client - owner) * 100) / 100;
    await patchCost(`p:${id}`, { cost: owner, sold_price: client, profit, solo, done_at: new Date().toISOString() });
    const kind = ['appartement', 'maison', 'villa', 'studio'].includes(String(p.type)) ? String(p.type) : 'appartement';
    const msg = await recordProfit(req.mobileActor?.id, { cat: 'appartement', label: title.slice(0, 60), profit, solo, client, owner, kind, ref: { src: 'property', id, title } });
    res.json({ ok: true, message: msg || `Bien marqué ${status === 'vendu' ? 'vendu' : 'loué'}.` });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// POST /api/immo/direct-deal { cat: 'vente-voiture'|'appartement', label, client_price, cost, solo }
// 29/11 (3) : achat-revente sans annonce (« un client cherche une voiture à 10 000 €, je la trouve à 8 000 € → 2 000 € »).
router.post('/direct-deal', requireMobileAuth, async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const client = numOrNull(b['client_price']), cost = numOrNull(b['cost']) ?? 0;
  const label = String(b['label'] ?? '').trim().slice(0, 60);
  const cat = b['cat'] === 'appartement' ? 'appartement' : 'vente-voiture';
  if (!label || client == null || client <= 0 || cost < 0 || cost > client) { res.status(400).json({ error: 'Ce que c\'est, prix client et prix d\'achat (en €), client ≥ achat' }); return; }
  try {
    const profit = Math.round((client - cost) * 100) / 100;
    const solo = req.mobileActor?.id === 'karim' ? false : b['solo'] !== false;
    const msg = await recordProfit(req.mobileActor?.id, cat === 'appartement'
      ? { cat, label, profit, solo, client, owner: cost, kind: 'appartement' }
      : { cat, label, profit, solo });
    res.json({ ok: true, profit, message: msg || `Bénéfice ${profit} € noté.` });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

/** Prix du propriétaire d'un bien (page IMMOBILIER) réglé depuis MES BIENS. */
export const setPropertyCost = (id: string, cost: number | null) => patchCost(`p:${id}`, { cost, solo: true });
export default router;
