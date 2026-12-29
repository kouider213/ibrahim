/**
 * LE RESTE DU SITE DEPUIS TELEGRAM (29/12, Kouider : « que rien ne soit écrit en dur, que je gère chaque chose en détail via Dzaryx »).
 * Modifier ou supprimer un pack, pages légales, abonnés à la newsletter, photo d'une page avec une photo qu'il vient d'envoyer.
 */
import { supabase } from './supabase.js';
import { redis } from '../queue/queue.js';
type R = Record<string, unknown>;
const flat = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const txt = (v: unknown) => (v == null ? undefined : String(v).trim());

/** Photos qu'il vient d'envoyer dans cette discussion (Telegram, app). */
export async function sentPhotos(sessionId?: string): Promise<string[]> {
  if (!sessionId) return [];
  try { const l = JSON.parse((await redis.get(`session:photos:${sessionId}`)) ?? '[]') as unknown; return Array.isArray(l) ? l.filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u)) : []; } catch { return []; }
}
export const forgetPhotos = async (sessionId?: string): Promise<void> => { if (sessionId) await redis.del(`session:photos:${sessionId}`).catch(() => {}); };

type Pack = R & { id: string; title: string; price: number | null; currency: string | null; features: string[] | null };
async function findPack(q: string): Promise<Pack | string> {
  const { data, error } = await supabase.from('packs').select('*').limit(100);
  if (error) return `❌ Packs illisibles : ${error.message}`;
  const all = (data ?? []) as Pack[], k = flat(q).replace(/^(?:le |mon )?pack /, ''), exact = all.filter(p => flat(p.title).replace(/^pack /, '') === k), l = exact.length ? exact : all.filter(p => k && flat(p.title).includes(k));
  if (!l.length) return `❌ Aucun pack « ${q} ». Packs : ${all.map(p => p.title).join(', ') || 'aucun'}.`;
  return l.length > 1 ? `⚠️ Plusieurs packs : ${l.map(p => p.title).join(', ')}. Lequel ?` : l[0]!;
}
export async function updatePack(input: R, sessionId?: string): Promise<string> {
  const q = txt(input['pack_query']); if (!q) return '❌ pack_query requis.';
  const p = await findPack(q); if (typeof p === 'string') return p;
  if (input['delete'] === true) {
    if (input['confirm'] !== true) return `Supprimer pour toujours le pack « ${p.title} » du site ? DEMANDE-LUI, puis confirm:true après son oui. (Pour le cacher seulement : set_pack_status indisponible.)`;
    const { error } = await supabase.from('packs').delete().eq('id', p.id);
    return error ? `❌ Pas supprimé : ${error.message}` : `✅ Pack « ${p.title} » supprimé du site.`;
  }
  const up: R = {};
  for (const k of ['title', 'tagline', 'description', 'duration'] as const) { const v = txt(input[k]); if (v !== undefined) { if (k === 'title' && !v) return '❌ Un pack garde toujours un nom.'; up[k] = v || null; } }
  if (input['price'] !== undefined) { const n = Number(input['price']); if (!Number.isFinite(n) || n < 0) return '❌ Prix impossible.'; up['price'] = n || null; if (!n) up['price_type'] = 'sur_devis'; else if (p['price_type'] === 'sur_devis' && !input['price_type']) up['price_type'] = 'sejour'; }
  for (const [k, ok] of [['price_type', ['sejour', 'jour', 'semaine', 'sur_devis']], ['currency', ['DZD', 'EUR']], ['tier', ['entree', 'medium', 'premium', 'entreprise']]] as const) { const v = txt(input[k]); if (v) { if (!(ok as readonly string[]).includes(v)) return `❌ ${k} : ${ok.join(', ')}.`; up[k] = v; } }
  for (const k of ['inc_car', 'inc_apartment', 'inc_villa', 'inc_jetski', 'inc_driver', 'featured'] as const) if (typeof input[k] === 'boolean') up[k] = input[k];
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/\n|;/) : []).map(s => s.trim()).filter(Boolean);
  if (input['features'] !== undefined) up['features'] = list(input['features']);
  const add = list(input['add_features']), del = list(input['remove_features']).map(flat);
  if (add.length || del.length) { const cur = (up['features'] as string[] | undefined) ?? p.features ?? []; up['features'] = [...cur.filter(f => !del.some(d => flat(f).includes(d))), ...add.filter(a => !cur.some(f => flat(f) === flat(a)))]; }
  for (const [arg, table, col, id, inc] of [['car_name', 'cars', 'name', 'car_id', 'inc_car'], ['property_title', 'properties', 'title', 'property_id', '']] as const) {
    const v = txt(input[arg]); if (v === undefined) continue;
    if (!v) { up[id] = null; continue; }
    const { data } = await supabase.from(table).select(`id, ${col}`).ilike(col, `%${v}%`).limit(5), l = (data ?? []) as unknown as R[];
    if (l.length !== 1) return l.length ? `⚠️ Plusieurs « ${v} » : ${l.map(x => x[col]).join(', ')}. Lequel ?` : `❌ « ${v} » introuvable : rien n'est changé.`;
    up[id] = l[0]!['id']; if (inc) up[inc] = true;
  }
  const photo = input['add_photos'] === true ? (await sentPhotos(sessionId)).at(-1) : txt(input['image_url']);
  if (input['add_photos'] === true && !photo) return '❌ Je n\'ai reçu aucune photo dans cette discussion : envoie-la, puis redemande.';
  if (photo) { if (!/^https:\/\//.test(photo)) return '❌ Il faut une adresse de photo complète.'; up['image_url'] = photo; }
  if (!Object.keys(up).length) return `❌ Rien à changer. Pack « ${p.title} » : ${p.price ? `${p.price.toLocaleString('fr-FR')} ${p.currency === 'EUR' ? '€' : 'DA'}` : 'sur devis'}. Dis ce qu'il faut modifier.`;
  const { error } = await supabase.from('packs').update(up).eq('id', p.id);
  if (error) return `❌ Pas changé : ${error.message}`;
  if (input['add_photos'] === true) await forgetPhotos(sessionId);
  const N: Record<string, string> = { title: 'nom', tagline: 'accroche', description: 'description', duration: 'durée', price: 'prix', price_type: 'unité du prix', currency: 'monnaie', tier: 'gamme', features: 'contenu', car_id: 'voiture', property_id: 'logement', image_url: 'photo', featured: 'mis en avant', inc_car: 'voiture incluse', inc_apartment: 'appartement inclus', inc_villa: 'villa incluse', inc_jetski: 'jet-ski inclus', inc_driver: 'chauffeur inclus' };
  return `✅ Pack « ${String(up['title'] ?? p.title)} » modifié sur le site :\n${Object.entries(up).map(([k, v]) => `• ${N[k] ?? k} : ${/_id$|image/.test(k) ? (v ? 'changé' : 'retiré') : Array.isArray(v) ? v.join(' · ') : k === 'price' && v ? `${Number(v).toLocaleString('fr-FR')} ${(up['currency'] ?? p.currency) === 'EUR' ? '€' : 'DA'}` : k === 'price_type' ? ({ sejour: 'par séjour', jour: 'par jour', semaine: 'par semaine', sur_devis: 'sur devis' } as Record<string, string>)[String(v)] : v === true ? 'oui' : v === false ? 'non' : v ?? 'vidé'}`).join('\n')}`;
}

const PAGES: Record<string, [string, RegExp]> = { cgv: ['Conditions générales', /cgv|condition/], 'a-propos': ['Qui sommes-nous', /propos|qui som/], 'mentions-legales': ['Mentions légales', /mention/], confidentialite: ['Confidentialité', /confid|donnees|rgpd/] };
export async function sitePage(action: string, input: R): Promise<string> {
  const asked = flat(input['key'] ?? input['title'] ?? input['section']), slug = Object.entries(PAGES).find(([s, [, re]]) => s === asked || re.test(asked))?.[0];
  if (!slug) return `❌ Quelle page ? ${Object.values(PAGES).map(p => p[0]).join(', ')}.`;
  const name = PAGES[slug]![0];
  const { data, error } = await supabase.from('legal_pages').select('*').eq('slug', slug).maybeSingle();
  if (error) return `❌ Page illisible : ${error.message}`;
  const cur = String((data as R | null)?.['body_fr'] ?? '');
  if (action === 'page_show') return cur ? `📄 ${name} (texte à toi) :\n${cur}` : `📄 ${name} : texte d'origine du site. Pour changer UNE phrase : text_find puis text_set. Pour écrire toute la page : page_set + body.`;
  const save = async (body: string | null) => { const { error: e } = await supabase.from('legal_pages').upsert({ slug, title_fr: (data as R | null)?.['title_fr'] ?? null, body_fr: body, body_ar: null, body_en: null, updated_at: new Date().toISOString() }, { onConflict: 'slug' }); return e ? `❌ Pas changé : ${e.message}` : ''; };
  if (action === 'page_reset') {
    if (!cur) return `✅ ${name} : c'est déjà le texte d'origine.`;
    if (input['confirmed'] !== true) return `Remettre le texte d'origine de « ${name} » ? Son texte à lui sera effacé. DEMANDE-LUI, puis confirmed:true.`;
    return (await save(null)) || `✅ ${name} : texte d'origine remis.`;
  }
  const from = txt(input['text']), to = txt(input['value']), full = txt(input['body']);
  if (from && to !== undefined) {
    if (!cur) return `⚠️ « ${name} » est encore le texte d'origine : utilise text_find avec « ${from} », puis text_set.`;
    if (cur.split(from).length !== 2) return `❌ ${cur.includes(from) ? 'Cette phrase y est plusieurs fois : donne-la plus longue' : 'Phrase introuvable : page_show pour la lire mot pour mot'}. Rien n'est changé.`;
    return (await save(cur.replace(from, () => to))) || `✅ ${name} : phrase changée. L'arabe et l'anglais se refont tout seuls.`;
  }
  if (!full || full.length < 80) return '❌ Donne la phrase actuelle (text) et la nouvelle (value), ou toute la page (body).';
  if (input['confirmed'] !== true) return `Remplacer TOUTE la page « ${name} » par ce texte ? MONTRE-LUI le texte et DEMANDE, puis confirmed:true :\n${full.slice(0, 1500)}`;
  return (await save(full)) || `✅ ${name} : page remplacée. L'arabe et l'anglais se refont tout seuls.`;
}
export async function subscribers(input: R): Promise<string> {
  const mail = flat(input['value'] ?? input['text']);
  if (mail) {
    if (!/^\S+@\S+\.\S+$/.test(mail)) return '❌ Il faut l\'adresse complète.';
    const { data, error } = await supabase.from('newsletter_subscribers').delete().ilike('email', mail.replace(/[%_\\]/g, '\\$&')).select('email');
    return error ? `❌ ${error.message}` : data?.length ? `✅ ${mail} ne recevra plus la newsletter.` : `❌ ${mail} n'est pas dans la liste.`;
  }
  const { data, error } = await supabase.from('newsletter_subscribers').select('*').limit(500);
  if (error) return `❌ ${error.message}`;
  const l = (data ?? []) as R[];
  return l.length ? `📧 ${l.length} abonné${l.length > 1 ? 's' : ''} à la newsletter :\n${l.slice(0, 40).map(x => `• ${x['email']}`).join('\n')}${l.length > 40 ? `\n… et ${l.length - 40} autres` : ''}` : 'Aucun abonné à la newsletter pour l\'instant.';
}
