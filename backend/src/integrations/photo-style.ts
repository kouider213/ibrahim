// « Ma photo ou le style du site ? » (27/12, Kouider) : quand il ajoute une voiture, la même photo est préparée sur le fond studio
// clair des voitures du site (cloudpc/car_studio.py : vraie voiture détourée, rien d'inventé). Il voit les deux et choisit.
// Bien immobilier ou intérieur de voiture → même photo, mieux éclairée. Rien ne change sur le site sans son choix.
import { createHash } from 'node:crypto';
import { supabase } from './supabase.js';
import { kvGet, kvSet } from './app-store.js';
import { resolveMedia, type MediaKind, type MediaTarget } from './media-photos.js';

export type PhotoStyle = 'studio' | 'lumiere';
export interface Styled { b64: string; style: PhotoStyle; warn: string | null }
const TABLES = { car: ['cars', 'car_photos', 'car_id', 'cars'], property: ['properties', 'property_photos', 'property_id', 'properties'], sale: ['vehicles_for_sale', 'vehicle_sale_photos', 'vehicle_id', 'vehicles'] } as const;
export const kindOf = (k: unknown): MediaKind => (['car', 'property', 'sale'].includes(String(k)) ? k : 'car') as MediaKind;
export const styleFor = (k: MediaKind): PhotoStyle => k === 'property' ? 'lumiere' : 'studio';
const beforeKey = (url: string) => `photo:avant:${createHash('sha1').update(url).digest('hex').slice(0, 20)}`;

/** Seulement nos propres images (Cloudinary, photos du site) : jamais une adresse quelconque lue par le serveur. */
export function ourImage(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'res.cloudinary.com' || u.hostname === new URL(process.env['SUPABASE_URL'] ?? 'https://x.invalid').hostname); } catch { return false; }
}

/** Photo (base64 ou adresse du site) → version préparée par le serveur (7 à 15 s). Erreur = phrase claire pour lui. */
export async function stylePhoto(image: string, style: PhotoStyle): Promise<Styled> {
  let b64 = image.replace(/^data:[^,]*,/, '');
  if (/^https?:/.test(image) && !ourImage(image)) throw new Error('Cette photo ne vient pas du site.');
  const { cloudEmit, isCloudPcOnline } = await import('../actions/handlers/cloudpc-relay.js');
  if (!isCloudPcOnline()) throw new Error('Le serveur photo ne répond pas. Réessaie dans quelques minutes.');
  if (/^https?:/.test(image)) {
    const r = await fetch(image, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error('Je n\'arrive pas à ouvrir cette photo.');
    b64 = Buffer.from(await r.arrayBuffer()).toString('base64');
  }
  if (b64.length < 200) throw new Error('Photo vide.');
  const r = await cloudEmit<{ ok: boolean; b64?: string; style?: PhotoStyle; warn?: string | null; error?: string }>('cloud:photo', { b64, style }, 75_000)
    .catch(() => ({ ok: false, error: 'La préparation a pris trop de temps. Réessaie.' }) as { ok: boolean; b64?: string; style?: PhotoStyle; warn?: string | null; error?: string });
  if (!r.ok || !r.b64) throw new Error(r.error ?? 'Photo impossible à préparer.');
  return { b64: r.b64, style: r.style ?? style, warn: r.warn ?? null };
}

/** Remplace une photo de l'annonce par une autre (même place ; photo principale comprise). L'ancienne reste notée pour « remets ma photo ». */
export async function swapPhoto(kind: MediaKind, id: string, from: string, to: string, remember = true): Promise<void> {
  const [main, photos, fk] = TABLES[kind];
  const { data: hit, error } = await supabase.from(photos).update({ url: to }).eq(fk, id).eq('url', from).select('url');
  if (error) throw new Error('La photo n\'a pas pu être changée.');
  const { data: row } = await supabase.from(main).select('image_url').eq('id', id).maybeSingle();
  const cover = (row as { image_url?: string | null } | null)?.image_url ?? null;
  if (!hit?.length && cover !== from) throw new Error('Cette photo n\'est plus sur l\'annonce.');
  if (!hit?.length) await supabase.from(photos).insert({ [fk]: id, url: to, position: 0 });
  if (!cover || cover === from) { const { error: e } = await supabase.from(main).update({ image_url: to }).eq('id', id); if (e) throw new Error('La photo principale n\'a pas pu être changée.'); }
  if (remember) await kvSet(beforeKey(to), from).catch(() => {});
  await import('./listings.js').then(m => m.refreshSoon(kind)).catch(() => {});
}

export async function uploadStyled(kind: MediaKind, id: string, b64: string): Promise<string> {
  const [url] = await (await import('./partners.js')).uploadPhotos([`data:image/jpeg;base64,${b64.replace(/^data:[^,]*,/, '')}`], `${TABLES[kind][3]}/${id}`);
  if (!url) throw new Error('La photo n\'a pas pu être enregistrée.');
  return url;
}

/** Prépare la photo, l'envoie à côté de la sienne sur Telegram, avec deux boutons. */
export async function offerPhotoStyle(t: MediaTarget, url = t.cover ?? t.urls[0] ?? ''): Promise<string> {
  if (!url) return `⚠️ ${t.name} n'a pas encore de photo. Envoie-la-moi d'abord.`;
  if (await kvGet(beforeKey(url)).catch(() => null)) return `✅ La photo de ${t.name} est déjà dans le style du site. Dis « remets ma photo » pour revenir à la tienne.`;
  const r = await stylePhoto(url, styleFor(t.kind)), styled = await uploadStyled(t.kind, t.id, r.b64);
  const label = r.style === 'studio' ? 'Le style du site' : 'La photo éclaircie';
  const { queueTelegramAlbum } = await import('../notifications/tg-outbox.js'), { createDecision } = await import('./conscience.js');
  await queueTelegramAlbum(`📸 ${t.name}\n1 = ta photo\n2 = ${label.toLowerCase()}${r.warn ? `\n⚠️ ${r.warn}` : ''}`, [url, styled]);
  await createDecision(`📸 ${t.name} : quelle photo sur le site ? Pour l'instant c'est la tienne.`, [
    { label: '1 · Ma photo', tool: 'photo_style', input: { action: 'garder', name: t.name, kind: t.kind } },
    { label: `2 · ${label}`, tool: 'photo_style', input: { action: 'choisir', kind: t.kind, id: t.id, url, styled } },
  ]);
  return `📸 Je t'envoie les deux photos de ${t.name} avec les boutons pour choisir.${r.warn ? ` ⚠️ ${r.warn}` : ''}`;
}

/** Après un ajout par message : ne bloque jamais la réponse, ne dit rien en cas de panne (sa photo est déjà en ligne). */
export function offerAfterAdd(kind: MediaKind, id: string): void {
  void resolveMedia(kind, id).then(t => t ? offerPhotoStyle(t) : '').catch(e => console.warn('[photo-style]', e instanceof Error ? e.message : e));
}

/** Outil photo_style (Kouider seulement). */
export async function photoStyleTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'proposer'), kind = kindOf(input['kind']);
  try {
    if (action === 'garder') return `✅ On garde ta photo pour ${String(input['name'] ?? 'cette annonce')}.`;
    const t = await resolveMedia(kind, String(input['id'] ?? input['name'] ?? ''));
    if (!t) return `❌ Je ne trouve pas « ${String(input['name'] ?? '')} ». Donne-moi son nom exact.`;
    if (action === 'choisir') {
      const from = String(input['url'] ?? ''), to = String(input['styled'] ?? '');
      if (!ourImage(from) || !ourImage(to)) return '❌ Photo inconnue. Dis « mets la photo en style du site » et je recommence.';
      await swapPhoto(kind, t.id, from, to);
      return `✅ La photo de ${t.name} est dans le style du site (visible d'ici une minute). « Remets ma photo » pour revenir en arrière.`;
    }
    if (action === 'remettre') {
      const cur = [t.cover, ...t.urls].filter((u): u is string => !!u);
      for (const u of cur) { const old = await kvGet(beforeKey(u)); if (old) { await swapPhoto(kind, t.id, u, old, false); return `✅ Ta photo d'origine est revenue pour ${t.name}.`; } }
      return `⚠️ ${t.name} : c'est déjà ta photo.`;
    }
    return await offerPhotoStyle(t);
  } catch (e) { return `❌ ${e instanceof Error ? e.message : String(e)}`; }
}
