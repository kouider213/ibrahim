import { Router } from 'express';
import { v2 as cloudinary } from 'cloudinary';
import { supabase } from '../../integrations/supabase.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { env } from '../../config/env.js';
import { kvGet, kvGetStrict, kvSet } from '../../integrations/app-store.js';
import { inAssociateContext } from '../../auth/associate.js';
import { itemMode, itemKey } from '../../auth/assoc-scope.js';
import { editScope } from '../../integrations/supabase.js';
import { cleanListing, deleteListing, derived, refreshSoon } from '../../integrations/listings.js';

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
    } catch (e) { console.warn('[immo] photo refusée', e instanceof Error ? e.message : e); }
  }
  return urls;
}

// Schéma UNIFIÉ app + site : un seul stock de biens. Le site (fikconciergerie)
// lit title/transaction/price/city/status='disponible'. L'app garde en plus
// monthly_rent/tenant_name pour la gestion interne (locations Houari).
// `name` = colonne legacy NOT NULL → toujours mirror de title.
// Statuts unifiés : disponible (visible site) | loué | vendu | en_travaux.

// Annonce écrite (fiche, statut, photos) → pages du site refaites tout de suite
router.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => {
    if (res.statusCode < 400 && /^\/(properties|vehicles-for-sale)(\/|$)/.test(req.path)) refreshSoon(req.path.startsWith('/properties') ? 'property' : 'sale');
  });
  next();
});
const FIELD_FR: Record<string, string> = { price: 'prix', year: 'année', mileage: 'kilométrage', surface: 'surface', rooms: 'pièces', bedrooms: 'chambres', bathrooms: 'salles de bain', floor: 'étage', deposit: 'caution', charges_amount: 'charges', status: 'statut' };
const badMsg = (bad: string[]) => `Pas compris : ${bad.map(k => FIELD_FR[k] ?? k).join(', ')}. Rien n'a été enregistré.`;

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
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// POST /api/immo/properties — crée un bien visible app + site
router.post('/properties', requireMobileAuth, async (req, res) => {
  const b = req.body as Record<string, any>;
  const title = (b.title ?? b.name)?.toString().trim();
  if (!title) { res.status(400).json({ error: 'title (ou name) requis' }); return; }

  const { fields, bad } = cleanListing('property', { transaction: 'location', type: 'appartement', status: 'disponible', currency: 'DZD', city: 'Oran', ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null && v !== '')), title, price: b.price ?? b.monthly_rent ?? null });
  if (bad.length) { res.status(400).json({ error: badMsg(bad) }); return; }
  try {
    const { data, error } = await supabase.from('properties').insert(derived(fields)).select().single();
    if (error) throw error;

    // Photos jointes (base64/URL) → Cloudinary + property_photos + image_url principale
    const urls = await uploadPhotos(b.photos, `properties/${data.id}`);
    if (urls.length) {
      await supabase.from('property_photos').insert(urls.map((url, i) => ({ property_id: data.id, url, position: i })));
      await supabase.from('properties').update({ image_url: urls[0] }).eq('id', data.id);
      data.image_url = urls[0];
    }
    res.status(201).json({ property: data, photos_failed: Array.isArray(b.photos) ? b.photos.filter(Boolean).length - urls.length : 0 });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// PATCH /api/immo/properties/:id
router.patch('/properties/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as Record<string, unknown>;
  const { fields, bad } = cleanListing('property', body);
  if (bad.length) { res.status(400).json({ error: badMsg(bad) }); return; }
  const { data: before } = await supabase.from('properties').select('price, transaction, price_type').eq('id', id).maybeSingle();
  const updates: Record<string, unknown> = derived(fields, before ?? {});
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
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// DELETE /api/immo/properties/:id
router.delete('/properties/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  try {
    await deleteListing('property', id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// POST /api/immo/properties/:id/photos — ajoute des photos à un bien EXISTANT
router.post('/properties/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const photos = (req.body as { photos?: unknown }).photos;
  try {
    const urls = await uploadPhotos(photos, `properties/${id}`);
    if (!urls.length) { res.status(400).json({ error: 'aucune photo valide' }); return; }
    const { data: last } = await supabase.from('property_photos').select('position').eq('property_id', id).order('position', { ascending: false }).limit(1);
    const base = last?.length ? Number(last[0]!.position) + 1 : 0;
    await supabase.from('property_photos').insert(urls.map((url, i) => ({ property_id: id, url, position: base + i })));
    const { data: prop } = await supabase.from('properties').select('image_url').eq('id', id).single();
    if (!(prop as { image_url?: string } | null)?.image_url) await supabase.from('properties').update({ image_url: urls[0] }).eq('id', id);
    res.json({ ok: true, added: urls.length, count: base + urls.length, failed: (photos as unknown[]).filter(Boolean).length - urls.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// POST /api/immo/:kind/:id/photos/cover { url } — photo principale d'un bien (properties) ou d'une voiture à vendre (vehicles-for-sale)
router.post('/:kind(properties|vehicles-for-sale)/:id/photos/cover', requireMobileAuth, async (req, res) => {
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  const kind = req.params['kind'] === 'properties' ? 'property' : 'sale';
  try { const { setMediaCover } = await import('../../integrations/media-photos.js'); await setMediaCover(kind, String(req.params['id']), url); res.json({ ok: true }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
});

// GET /api/immo/properties/:id/photos — liste les photos d'un bien
router.get('/properties/:id/photos', requireMobileAuth, async (req, res) => {
  try {
    const { data, error } = await supabase.from('property_photos').select('url, position').eq('property_id', req.params['id']).order('position', { ascending: true });
    if (error) throw error;
    res.json({ photos: data ?? [] });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
});

// DELETE /api/immo/properties/:id/photos  body { url }
router.delete('/properties/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  try {
    await (await import('../../integrations/media-photos.js')).deleteMediaPhoto('property', id, url);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
});

// ── CALENDRIER DES BIENS À LOUER (27/12) : le site garde les réservations, l'app passe par la même porte que Dzaryx ──
// GET /api/immo/stays?property=<id>   ·   POST /api/immo/stays { action, id | property_id, from, to, name, phone, total, notes }
router.get('/stays', requireMobileAuth, async (req, res) => {
  if (inAssociateContext()) { res.json({ stays: [] }); return; }
  try { res.json({ stays: await (await import('../../integrations/stays.js')).listStays(String(req.query['property'] ?? '') || undefined) }); }
  catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : String(err) }); }
});
router.post('/stays', requireMobileAuth, async (req, res) => {
  if (inAssociateContext()) { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  try { res.json(await (await import('../../integrations/stays.js')).staySite({ ...(req.body as Record<string, unknown>), source: 'app' })); }
  catch (err) { res.status(409).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// ── DEUX PRIX SUR LE SITE (27/12) : GET = taux du square + annonces concernées, POST { id, on } ──
router.get('/both', requireMobileAuth, async (_req, res) => {
  if (inAssociateContext()) { res.json({ rate: null, at: null, ids: [] }); return; }
  try { const m = await import('../../integrations/dual-price.js'); const [r, ids] = await Promise.all([m.squareRate(), m.bothIds()]); res.json({ rate: r?.eur ?? null, at: r?.at ?? null, ids }); }
  catch (err) { res.status(503).json({ error: err instanceof Error ? err.message : String(err) }); }
});
router.post('/both', requireMobileAuth, async (req, res) => {
  if (inAssociateContext()) { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const b = req.body as { id?: unknown; on?: unknown };
  if (typeof b.on !== 'boolean' || !b.id) { res.status(400).json({ error: 'id et on requis' }); return; }
  try { await (await import('../../integrations/dual-price.js')).setBoth(String(b.id), b.on); res.json({ ok: true }); }
  catch (err) { res.status(503).json({ error: err instanceof Error ? err.message : String(err) }); }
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
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// POST /api/immo/vehicles-for-sale  (créer)
router.post('/vehicles-for-sale', requireMobileAuth, async (req, res) => {
  const b = req.body as Record<string, unknown>;
  if (!b['brand'] || !b['model']) { res.status(400).json({ error: 'Marque et modèle obligatoires' }); return; }
  const { fields, bad } = cleanListing('sale', b);
  if (bad.length) { res.status(400).json({ error: badMsg(bad) }); return; }
  try {
    const { data, error } = await supabase.from('vehicles_for_sale').insert([{ currency: 'DZD', status: 'disponible', city: 'Oran', ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v != null)) }]).select().single();
    if (error) throw error;

    const urls = await uploadPhotos(b['photos'], `vehicles_sale/${data.id}`);
    if (urls.length) {
      await supabase.from('vehicle_sale_photos').insert(urls.map((url, i) => ({ vehicle_id: data.id, url, position: i })));
      await supabase.from('vehicles_for_sale').update({ image_url: urls[0] }).eq('id', data.id);
      data.image_url = urls[0];
    }
    res.status(201).json({ vehicle: data, photos_failed: Array.isArray(b['photos']) ? (b['photos'] as unknown[]).filter(Boolean).length - urls.length : 0 });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// PATCH /api/immo/vehicles-for-sale/:id  (ex: marquer vendu)
router.patch('/vehicles-for-sale/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as Record<string, unknown>;
  const { fields: updates, bad } = cleanListing('sale', body);
  if (bad.length) { res.status(400).json({ error: badMsg(bad) }); return; }
  try {
    const { data, error } = await supabase
      .from('vehicles_for_sale')
      .update(updates)
      .eq('id', id)
      .select().single();
    if (error) throw error;
    res.json({ vehicle: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// POST /api/immo/vehicles-for-sale/:id/photos — ajoute des photos à un véhicule EXISTANT
router.post('/vehicles-for-sale/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const photos = (req.body as { photos?: unknown }).photos;
  try {
    const urls = await uploadPhotos(photos, `vehicles_sale/${id}`);
    if (!urls.length) { res.status(400).json({ error: 'aucune photo valide' }); return; }
    const { data: last } = await supabase.from('vehicle_sale_photos').select('position').eq('vehicle_id', id).order('position', { ascending: false }).limit(1);
    const base = last?.length ? Number(last[0]!.position) + 1 : 0;
    await supabase.from('vehicle_sale_photos').insert(urls.map((url, i) => ({ vehicle_id: id, url, position: base + i })));
    const { data: v } = await supabase.from('vehicles_for_sale').select('image_url').eq('id', id).single();
    if (!(v as { image_url?: string } | null)?.image_url) await supabase.from('vehicles_for_sale').update({ image_url: urls[0] }).eq('id', id);
    res.json({ ok: true, added: urls.length, count: base + urls.length, failed: (photos as unknown[]).filter(Boolean).length - urls.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) });
  }
});

// GET /api/immo/vehicles-for-sale/:id/photos
router.get('/vehicles-for-sale/:id/photos', requireMobileAuth, async (req, res) => {
  try {
    const { data, error } = await supabase.from('vehicle_sale_photos').select('url, position').eq('vehicle_id', req.params['id']).order('position', { ascending: true });
    if (error) throw error;
    res.json({ photos: data ?? [] });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
});

// DELETE /api/immo/vehicles-for-sale/:id/photos  body { url }
router.delete('/vehicles-for-sale/:id/photos', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  try {
    await (await import('../../integrations/media-photos.js')).deleteMediaPhoto('sale', id, url);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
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
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
});

// DELETE /api/immo/vehicles-for-sale/:id
router.delete('/vehicles-for-sale/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  try {
    await deleteListing('sale', id);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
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
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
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
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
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
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err) }); }
});

/** Prix du propriétaire d'un bien (page IMMOBILIER) réglé depuis MES BIENS. */
export const setPropertyCost = (id: string, cost: number | null) => patchCost(`p:${id}`, { cost, solo: true });
export default router;
