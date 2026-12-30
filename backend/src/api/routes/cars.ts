import { Router } from 'express';
import { z } from 'zod';
import { v2 as cloudinary } from 'cloudinary';
import { supabase } from '../../integrations/supabase.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { redis } from '../../queue/queue.js';
import { env } from '../../config/env.js';
import { insertReminder, updateReminderStatus } from '../../db/reminders.js';
import { resolveTimezone, getUTCOffsetString, toLocalISO } from '../../utils/timezone.js';
import { carDescription } from '../../integrations/car-describe.js';
import { resolveMedia, deleteMediaPhoto, setMediaCover, sendMediaToTelegram, type MediaKind } from '../../integrations/media-photos.js';

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME ?? '',
  api_key:    env.CLOUDINARY_API_KEY    ?? '',
  api_secret: env.CLOUDINARY_API_SECRET ?? '',
});

const router = Router();

// POST /api/cars/photos — upload multi-photos d'un véhicule → Cloudinary + car_photos
// Body: { message?, car_name?, images: base64[] }. Reconnaît la voiture via car_name ou le message.
const photosSchema = z.object({
  message:  z.string().optional().default(''),
  car_name: z.string().optional(),
  car_id:   z.guid().optional(),   // 27/12 : deux voitures du même nom → les photos allaient sur la première
  images:   z.array(z.string().min(10)).min(1).max(15),
});
router.post('/photos', requireMobileAuth, async (req, res) => {
  const parsed = photosSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid request' }); return; }
  const { message, car_name, car_id, images } = parsed.data;
  try {
    const { data: cars } = await supabase.from('cars').select('id, name, image_url');
    const list = (cars ?? []) as { id: string; name: string; image_url: string | null }[];
    const hint = (car_name ?? message).toLowerCase();
    const sorted = [...list].sort((a, b) => b.name.length - a.name.length);
    // 1) nom complet présent dans le message → match direct
    let car = car_id ? list.find(c => c.id === car_id) ?? null : sorted.find(c => c.name && hint.includes(c.name.toLowerCase())) ?? null;
    // 2) sinon score = nb de tokens distinctifs (≥3 lettres) du nom présents dans le message
    if (!car && !car_id) {
      let best: { car: typeof list[number]; score: number } | null = null;
      for (const c of sorted) {
        if (!c.name) continue;
        const toks = c.name.toLowerCase().split(/\s+/).filter(t => t.length >= 3);
        if (!toks.length) continue;
        const score = toks.filter(t => hint.includes(t)).length;
        if (score > 0 && (!best || score > best.score)) best = { car: c, score };
      }
      car = best?.car ?? null;
    }
    if (!car) { res.json({ text: '❌ Je n\'ai pas reconnu la voiture. Précise le nom exact (ex: "Clio 5 Alpine", "Jumpy").' }); return; }

    const { data: existing } = await supabase.from('car_photos').select('position').eq('car_id', car.id).order('position', { ascending: false }).limit(1);
    let pos = existing && existing.length ? Number((existing[0] as { position: number }).position) + 1 : 0;
    const firstPos = pos;

    const urls: string[] = [];
    for (const b64 of images) {
      const dataUri = b64.startsWith('data:') ? b64 : `data:image/jpeg;base64,${b64}`;
      const up = await cloudinary.uploader.upload(dataUri, { folder: `cars/${car.id}` });
      urls.push(up.secure_url);
      await supabase.from('car_photos').insert({ car_id: car.id, url: up.secure_url, position: pos++ });
    }
    // Si la voiture n'a pas de photo principale → mettre la première
    if (!car.image_url && urls.length && firstPos === 0) {
      await supabase.from('cars').update({ image_url: urls[0] }).eq('id', car.id);
    }
    res.json({ text: `✅ ${urls.length} photo(s) enregistrée(s) pour ${car.name}. Dis "montre les photos du ${car.name}" pour les revoir/envoyer.`, count: urls.length, car: car.name });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/cars/session-photos — upload des photos jointes dans le chat → Cloudinary,
// puis cache des URLs en Redis (clé session). Quand Dzaryx crée une annonce
// (add_car / create_property / add_vehicle_for_sale / create_pack) il récupère
// ces photos et les attache automatiquement à la nouvelle annonce.
const sessionPhotosSchema = z.object({
  sessionId: z.string().min(1).max(128),
  images:    z.array(z.string().min(10)).min(1).max(15),
});
router.post('/session-photos', requireMobileAuth, async (req, res) => {
  const parsed = sessionPhotosSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid request' }); return; }
  const { sessionId, images } = parsed.data;
  try {
    const urls: string[] = [];
    for (const b64 of images) {
      const dataUri = b64.startsWith('data:') ? b64 : `data:image/jpeg;base64,${b64}`;
      const up = await cloudinary.uploader.upload(dataUri, { folder: `pending/${sessionId}` });
      urls.push(up.secure_url);
    }
    await redis.set(`session:photos:${sessionId}`, JSON.stringify(urls), 'EX', 900);
    res.json({ count: urls.length });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ── « Ma photo ou le style du site ? » (27/12) ───────────────────────────────
// POST /api/cars/style-photo { kind, image: base64 | adresse du site } → { image, style, warn } : rien n'est publié
router.post('/style-photo', requireMobileAuth, async (req, res) => {
  const b = req.body as { kind?: string; image?: string };
  if (typeof b.image !== 'string' || b.image.length < 20) { res.status(400).json({ error: 'Photo manquante.' }); return; }
  const m = await import('../../integrations/photo-style.js');
  try { const r = await m.stylePhoto(b.image, m.styleFor(m.kindOf(b.kind))); res.json({ image: `data:image/jpeg;base64,${r.b64}`, style: r.style, warn: r.warn }); }
  catch (err) { res.status(422).json({ error: err instanceof Error ? err.message : String(err) }); }
});
// POST /api/cars/style-photo/use { kind, id, url, image } → remplace cette photo de l'annonce par la version préparée
router.post('/style-photo/use', requireMobileAuth, async (req, res) => {
  const b = req.body as { kind?: string; id?: string; url?: string; image?: string };
  const m = await import('../../integrations/photo-style.js'), kind = m.kindOf(b.kind);
  if (!/^[0-9a-f-]{36}$/i.test(String(b.id)) || !b.url || !b.image?.startsWith('data:image/jpeg;base64,')) { res.status(400).json({ error: 'Demande incomplète.' }); return; }
  try { const url = await m.uploadStyled(kind, b.id!, b.image); await m.swapPhoto(kind, b.id!, b.url, url); res.json({ ok: true, url }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// ── Galerie photos (voiture, bien, voiture à vendre) ─────────────────────────
// POST /api/cars/send-photos { kind: car|property|sale, id } → album sur le Telegram de Kouider
router.post('/send-photos', requireMobileAuth, async (req, res) => {
  const b = req.body as { kind?: string; id?: string };
  const kind = (['car', 'property', 'sale'].includes(String(b.kind)) ? b.kind : 'car') as MediaKind;
  if (!b.id) { res.status(400).json({ error: 'id requis' }); return; }
  try { res.json({ text: await sendMediaToTelegram(kind, b.id) }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// GET /api/cars/:id/photos — photos d'une voiture du parc (la 1re = photo principale du site)
router.get('/:id/photos', requireMobileAuth, async (req, res) => {
  const t = await resolveMedia('car', String(req.params['id'])).catch(() => null);
  if (!t) { res.status(404).json({ error: 'Véhicule introuvable' }); return; }
  res.json({ photos: t.urls.map((url, position) => ({ url, position })), cover: t.cover });
});

// DELETE /api/cars/:id/photos { url }
router.delete('/:id/photos', requireMobileAuth, async (req, res) => {
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  try { await deleteMediaPhoto('car', String(req.params['id']), url); res.json({ ok: true }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// POST /api/cars/:id/photos/cover { url } — photo principale (site + app)
router.post('/:id/photos/cover', requireMobileAuth, async (req, res) => {
  const url = (req.body as { url?: string }).url;
  if (!url) { res.status(400).json({ error: 'url requise' }); return; }
  try { await setMediaCover('car', String(req.params['id']), url); res.json({ ok: true }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// GET /api/cars — full car list with all fields
router.get('/', requireMobileAuth, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('cars')
      .select('*')
      .order('name', { ascending: true });
    if (error) { res.status(500).json({ error: error.message }); return; }
    // 29/11 : Houari (proprio) ne voit que SES voitures — pas celles d'un autre partenaire
    if (req.mobileActor?.id === 'houari') {
      const mine = await (await import('../../integrations/fik-split.js')).houariCarIds();
      if (mine) { res.json({ cars: (data ?? []).filter((c: { id: string }) => mine.has(c.id)) }); return; }
    }
    res.json({ cars: data ?? [] });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// 18/12 : conditions de location (âge, passeport) — un seul réglage pour le site, les messages et les documents
router.get('/rules', requireMobileAuth, async (_req, res) => {
  const { loadRules } = await import('../../integrations/rental-rules.js');
  res.json({ rules: await loadRules(true) });
});
const rulesSchema = z.object({ car_id: z.string().optional(), min_age: z.number().int().min(18).max(80).nullable().optional(), passport: z.boolean().nullable().optional(), cond: z.record(z.string(), z.unknown()).optional() });
// 27/12 : toutes les conditions d'une voiture (ce qui est réglé pour elle + ce qu'elle suit sinon)
router.get('/rules/:id', requireMobileAuth, async (req, res) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  try { const { carConditions } = await import('../../integrations/rental-rules.js'); res.json(await carConditions(String(req.params['id']))); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});
router.put('/rules', requireMobileAuth, async (req, res) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const p = rulesSchema.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: 'L\'âge doit être entre 18 et 80 ans.' }); return; }
  try {
    const { setRules } = await import('../../integrations/rental-rules.js');
    let car: { id: string; name: string } | undefined;
    if (p.data.car_id) {
      const { data } = await supabase.from('cars').select('id, name').eq('id', p.data.car_id).single();
      if (!data) { res.status(404).json({ error: 'Véhicule introuvable' }); return; }
      car = data as { id: string; name: string };
    }
    const { min_age, passport, cond } = p.data;
    res.json({ rules: await setRules({ ...(min_age !== undefined ? { min_age } : {}), ...(passport !== undefined ? { passport } : {}), ...(cond ? { cond } : {}) }, car) });
  } catch (err) { res.status(/impossible|entre 18/.test(String(err)) ? 400 : 500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// 29/12 : options d'une voiture (à louer / à vendre) ou d'un logement
router.get('/equip/:kind/:id', requireMobileAuth, async (req, res) => {
  const E = await import('../../integrations/equip.js'), kind = String(req.params['kind']);
  if (kind !== 'car' && kind !== 'sale' && kind !== 'property') { res.status(400).json({ error: 'Type inconnu' }); return; }
  try { res.json({ all: E.optsFor(kind).map(o => [o[0], o[1]]), on: (await E.loadEquip(true))[String(req.params['id'])] ?? [] }); }
  catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});
router.put('/equip/:kind/:id', requireMobileAuth, async (req, res) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const kind = String(req.params['kind']), id = String(req.params['id']), keys = (req.body as { keys?: unknown })?.keys;
  if ((kind !== 'car' && kind !== 'sale' && kind !== 'property') || !/^[0-9a-f-]{36}$/i.test(id) || !Array.isArray(keys)) { res.status(400).json({ error: 'Demande incomplète' }); return; }
  try {
    const on = await (await import('../../integrations/equip.js')).setEquip(id, keys.map(String));
    void import('../../integrations/listings.js').then(l => l.refreshSite(kind)).catch(() => {});
    res.json({ on });
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }); }
});

// GET /api/cars/:id — single car
router.get('/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  try {
    const { data, error } = await supabase.from('cars').select('*').eq('id', id).single();
    if (error) { res.status(404).json({ error: 'Véhicule introuvable' }); return; }
    res.json({ car: data });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

const carCreateSchema = z.object({
  name:         z.string().min(1),
  category:     z.string().optional(),
  available:    z.boolean().optional().default(true),
  base_price:   z.number().min(0),
  resale_price: z.number().min(0).optional().default(0),
  description:  z.string().optional(),
  seats:        z.number().int().min(1).optional(),
  fuel:         z.string().optional(),
  transmission: z.string().optional(),
  image_url:    z.string().url().optional(),
  featured:     z.boolean().optional(),
  houari_base_price: z.number().min(0).nullable().optional(),
  agency:       z.string().max(50).optional(),   // 19/12 : ville de la voiture (page AGENCES), absente = Oran
});

// POST /api/cars/describe — description prête à coller (bouton « ✨ Écrire pour moi » de l'app)
router.post('/describe', requireMobileAuth, (req, res) => {
  const b = (req.body ?? {}) as { name?: string; category?: string; fuel?: string; transmission?: string; seats?: number };
  if (!b.name) { res.status(400).json({ error: 'name requis' }); return; }
  res.json({ description: carDescription({ name: b.name, category: b.category, fuel: b.fuel, transmission: b.transmission, seats: b.seats }) });
});

// POST /api/cars — create a new car
router.post('/', requireMobileAuth, async (req, res) => {
  const parsed = carCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });
    return;
  }
  try {
    const { agency, ...car } = parsed.data, ag = agency && agency !== 'oran' && req.mobileActor?.id === 'kouider' ? await import('../../integrations/agencies.js') : null;
    if (ag && !(await ag.agencyExists(agency!))) { res.status(400).json({ error: 'Cette ville n\'est pas dans la page AGENCES.' }); return; }
    const { data, error } = await supabase
      .from('cars')
      // Location = toujours en euros (sinon le site affiche « 25 DA ») + description auto si vide
      .insert({ ...car, ...(ag ? { available: false } : {}), currency: 'EUR', description: car.description?.trim() || carDescription(car), created_at: new Date().toISOString() })
      .select()
      .single();
    if (error) throw new Error(error.message);
    void import('../../config/pricing.js').then(m => m.refreshPricing()).catch(() => {});   // 20/12 : Dzaryx connaît la nouvelle voiture tout de suite (avant : au prochain rafraîchissement)
    if (car.category) { const w = await (await import('../../integrations/vehicle-kinds.js')).afterCreate({ id: String(data.id), name: car.name, category: car.category }); if (w) console.warn('[cars]', w); }   // buggy, jet-ski, bateau… : 1 jour minimum
    if (ag) { const at = await ag.carToCity(String(data.id), agency!, car.available); data.available = car.available; res.json({ car: data, message: `Véhicule ajouté, pour ${at.city}` }); return; }
    res.json({ car: data, message: 'Véhicule ajouté' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

const carUpdateSchema = z.object({
  name:                z.string().min(1).optional(),
  category:            z.string().optional(),
  available:           z.boolean().optional(),
  featured:            z.boolean().optional(),   // mise en avant sur l'accueil du site
  base_price:          z.number().min(0).optional(),
  resale_price:        z.number().min(0).optional(),
  owner_price_per_day: z.number().min(0).optional(),
  houari_base_price:   z.number().min(0).nullable().optional(),
  houari_resale_price: z.number().min(0).nullable().optional(),
  currency:            z.enum(['EUR', 'DZD']).optional(),
  description:         z.string().optional(),
  seats:               z.number().int().min(1).optional(),
  fuel:                z.string().optional(),
  transmission:        z.string().optional(),
  // Entretien / papiers (modifiables depuis la Carte live)
  maintenance_note:    z.string().max(500).nullable().optional(),
  service_notes:       z.string().max(1000).nullable().optional(),
  current_km:          z.number().int().min(0).nullable().optional(),
  next_service_km:     z.number().int().min(0).nullable().optional(),
  next_service_date:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  insurance_expiry:    z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  technical_expiry:    z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  vignette_expiry:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

// PATCH /api/cars/:id — update car fields (availability, price, etc.)
router.patch('/:id', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const parsed = carUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.issues });
    return;
  }

  const updates: Record<string, unknown> = { ...parsed.data };
  // 04/12 : voiture « en % » chez un partenaire → nouveau prix client = nouveau prix partenaire calculé seul
  if (typeof updates['resale_price'] === 'number' && !('base_price' in updates)) {
    const bp = await import('../../integrations/partners.js').then(m => m.carPctOwner(id, updates['resale_price'] as number)).catch(() => null);
    if (bp != null) updates['base_price'] = bp;
  }

  try {
    const { data, error } = await supabase
      .from('cars')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    // Prix changé depuis l'app → la grille de Dzaryx suit tout de suite (table cars = seule source)
    if ('base_price' in updates || 'resale_price' in updates || 'name' in updates) {
      void import('../../config/pricing.js').then(m => m.refreshPricing());
    }
    if (typeof updates['base_price'] === 'number') await import('../../integrations/partners.js').then(m => m.carPriceSet(id, (data as { resale_price: number | null }).resale_price, updates['base_price'] as number)).catch(e => console.warn('[voiture] prix partenaire', e));
    if (typeof updates['name'] === 'string') void import('../../integrations/rental-rules.js').then(m => m.renameCarRule(id, updates['name'] as string)).catch(() => {});
    res.json({ car: data, message: 'Véhicule mis à jour' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// DELETE /api/cars/:id — 20/12 (Kouider : « supprimer une voiture du parc, pour sûr de partout »).
// Sans historique : effacée partout (site, PARC, conditions, ville, partenaire, photos, rappels, vues).
// Avec des locations ou de l'argent noté : jamais effacée (les comptes seraient faux) → 409, l'app propose de la retirer du site.
router.delete('/:id', requireMobileAuth, async (req, res) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Je ne peux pas faire ça ici.' }); return; }
  const { id } = req.params as { id: string };
  try {
    const r = await (await import('../../integrations/car-delete.js')).deleteCarEverywhere(id);
    if (!r.ok && 'missing' in r) { res.status(404).json({ error: 'Voiture introuvable' }); return; }
    if (!r.ok) { res.status(409).json({ error: `${r.name} a un historique (${r.history}) : la supprimer fausserait tes comptes. Retire-la plutôt du site.`, history: true }); return; }
    res.json({ ok: true, message: `${r.name} supprimée partout : site, PARC, Dzaryx (${r.done.join(', ')}).` });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ── Rappels liés à une voiture (« vidange à prévoir », « passer au CT »…) ─────
// Passent par le système de rappels normal (Telegram + notif app à l'heure dite).
// GET /api/cars/:id/reminders — rappels en attente pour cette voiture
router.get('/:id/reminders', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const { data, error } = await supabase.from('reminders').select('id, message, remind_at, local_time_iso, status')
    .like('dedup_key', `car:${id}:%`).eq('status', 'PENDING').order('remind_at', { ascending: true });
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json({ reminders: data ?? [] });
});

// POST /api/cars/:id/reminders { message, date: AAAA-MM-JJ, time?: HH:MM (défaut 09:00) }
router.post('/:id/reminders', requireMobileAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const { message, date, time } = (req.body ?? {}) as { message?: string; date?: string; time?: string };
  if (!message?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) { res.status(400).json({ error: 'Message et date requis' }); return; }
  try {
    const { data: car } = await supabase.from('cars').select('name').eq('id', id).single();
    const storedTz = await redis.get('user:tz').catch(() => null);
    const tz = resolveTimezone(null, storedTz ?? null);
    const hm = /^\d{2}:\d{2}$/.test(time ?? '') ? time! : '09:00';
    // Heure locale de Kouider → instant UTC
    const guess = new Date(`${date}T${hm}:00Z`);
    const off = getUTCOffsetString(tz.timezone, guess); // ex. +02:00
    const remindAt = new Date(`${date}T${hm}:00${off}`);
    if (remindAt.getTime() < Date.now() - 60_000) { res.status(400).json({ error: 'Cette date est déjà passée' }); return; }
    const row = await insertReminder({
      message: `🚗 ${(car as { name?: string } | null)?.name ?? 'Voiture'} : ${message.trim()}`,
      remind_at: remindAt, timezone: tz.timezone, utc_offset: off, local_time_iso: toLocalISO(remindAt, tz.timezone),
      timezone_source: tz.source, created_by: 'carte_live', dedup_key: `car:${id}:${Date.now()}`,
      telegram_target: env.TELEGRAM_CHAT_ID ?? undefined,
    });
    if (!row) { res.status(500).json({ error: 'Rappel non enregistré' }); return; }
    res.json({ reminder: { id: row.id, message: row.message, remind_at: row.remind_at, local_time_iso: row.local_time_iso } });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// DELETE /api/cars/:id/reminders/:rid — annule un rappel
router.delete('/:id/reminders/:rid', requireMobileAuth, async (req, res) => {
  const { id, rid } = req.params as { id: string; rid: string };
  const { data } = await supabase.from('reminders').select('dedup_key').eq('id', rid).single();
  if (!(data as { dedup_key?: string } | null)?.dedup_key?.startsWith(`car:${id}:`)) { res.status(404).json({ error: 'Rappel introuvable' }); return; }
  await updateReminderStatus(rid, 'CANCELLED');
  res.json({ ok: true });
});

export default router;
