/**
 * RAPPELS SELON LE LIEU (27/10/2026) — « quand j'arrive chez le garagiste, rappelle-moi de demander pour la courroie ».
 * Le lieu : maison / salle / travail (adresses de la routine), « ici » (position actuelle), une adresse ou un nom de lieu
 * (Google). Chaque position GPS reçue (assistant GPS) → à moins de ~200 m → message Telegram + notification app.
 * Une fois par défaut ; « à chaque fois » = répété (au plus une fois toutes les 6 h). app_kv `placerem:list`.
 */
import { kvGet, kvSet } from './app-store.js';
import { geocode, km } from './departures.js';
import { getLocation } from './location.js';
import { getRoutineConfig, localTs } from './morning-routine.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';

interface PlaceRem { id: string; text: string; place: string; lat: number; lng: number; radius: number; repeat: boolean; created: string; firedAt?: string; done?: boolean;
  /** 02/11 : « arrivé » = il faut d'abord l'avoir vu HORS de la zone (créé à la maison → ne sonne pas tout de suite) */
  armed?: boolean;
  /** pas avant (ISO) : « demain quand je rentre de la salle » */
  from?: string;
  /** 02/12 : « quand tu me vois au Colruyt, fais-moi une liste de courses » → à l'arrivée le CERVEAU fait ce travail (recherche + son dossier) */
  task?: string;
  /** 02/12 : enseigne (Colruyt, Lidl…) → toutes ses adresses autour de lui, pas seulement la plus proche au moment du rappel */
  points?: Array<{ lat: number; lng: number; label: string }>;
  /** 02/12 (« pas que les Colruyt autour de moi, même celui de Halle, et Action, Lidl, Auchan, Aldi… ») : enseignes reconnues
   *  PARTOUT — quand il s'arrête, Google dit dans quel magasin il est. */
  brands?: string[];
  /** 'leave' = quand il PART du lieu (« quand je sors de la salle… ») */
  on?: 'arrive' | 'leave';
  /** leave : il a été vu dans la zone */
  inside?: boolean }

/** Enseignes connues : « Colruyt » dans sa phrase → reconnu dans TOUS les Colruyt, pas une adresse. */
export const KNOWN_BRANDS = ['Colruyt', 'Lidl', 'Aldi', 'Action', 'Auchan', 'Carrefour', 'Delhaize', 'Intermarché', 'Okay', 'Spar', 'Albert Heijn', 'Jumbo', 'Leclerc', 'Kruidvat', 'Decathlon', 'IKEA', 'Brico', 'Hubo', 'Gamma', 'MediaMarkt', 'Fnac', 'Primark', 'Zeeman', 'Basic-Fit', 'McDonald', 'Burger King', 'Quick', 'TotalEnergies', 'Shell', 'Esso', 'Q8', 'Pharmacie', 'Bpost', 'Hema', 'Di', 'Ici Paris', 'JBC', 'C&A', 'H&M', 'Zara', 'Lunch Garden', 'Cora', 'Bio-Planet', 'Proxy Delhaize', 'Carrefour Express'];
const SHOPS = ['Colruyt', 'Lidl', 'Aldi', 'Auchan', 'Carrefour', 'Delhaize', 'Intermarché', 'Okay', 'Spar', 'Albert Heijn', 'Jumbo', 'Leclerc', 'Cora', 'Bio-Planet'];
export function brandsIn(txt: string): string[] {
  const t = normName(txt);
  if (/\b(supermarche|grande surface|magasin|courses)\b/.test(t) && !KNOWN_BRANDS.some(b => t.includes(normName(b)))) return SHOPS;
  return KNOWN_BRANDS.filter(b => normName(b).length >= 3 ? t.includes(normName(b)) : new RegExp(`\\b${normName(b)}\\b`).test(t));
}
const KEY = 'placerem:list';

async function list(): Promise<PlaceRem[]> {
  try { return JSON.parse((await kvGet(KEY)) ?? '[]') as PlaceRem[]; } catch { return []; }
}
async function save(l: PlaceRem[]): Promise<void> { await kvSet(KEY, JSON.stringify(l.slice(-60))); }

const normName = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
type Spot = { lat: number; lng: number; label: string; points?: Array<{ lat: number; lng: number; label: string }> };
async function locate(place: string): Promise<Spot | null> {
  const p = place.trim().toLowerCase();
  if (/^(ici|l[àa]|o[uù] je suis)$/.test(p)) {
    const loc = await getLocation('kouider').catch(() => null);
    return loc ? { lat: loc.lat, lng: loc.lng, label: 'ici (position actuelle)' } : null;
  }
  const a = (await getRoutineConfig()).addresses;
  const alias = /maison|chez moi|domicile/.test(p) ? a.home : /salle|sport|gym/.test(p) ? a.gym : /travail|boulot|taf/.test(p) ? a.work : '';
  if (alias) { const g = await geocode(alias).catch(() => null); return g ? { ...g, label: place } : null; }
  // Nom de lieu → Google Places autour de lui, sinon géocodage simple
  const key = process.env['GOOGLE_MAPS_API_KEY'];
  if (key) {
    const loc = await getLocation('kouider').catch(() => null);
    const j = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(place)}&language=fr&key=${key}${loc ? `&location=${loc.lat},${loc.lng}&radius=20000` : ''}`)
      .then(r => r.json()).catch(() => ({})) as { results?: Array<{ name: string; formatted_address?: string; geometry: { location: { lat: number; lng: number } } }> };
    const r = j.results?.[0];
    if (r) {
      // Même enseigne (nom du lieu = 1er mot de sa phrase, ex. « Colruyt ») → toutes les adresses trouvées sonnent
      const brand = normName(place).replace(/^(le|la|les|au|aux|chez)\s+/, '').split(' ')[0] ?? '';
      const same = brand.length >= 3 ? (j.results ?? []).filter(x => normName(x.name).includes(brand)).slice(0, 15) : [];
      const points = same.length > 1 ? same.map(x => ({ ...x.geometry.location, label: `${x.name}${x.formatted_address ? `, ${x.formatted_address}` : ''}` })) : undefined;
      return { ...r.geometry.location, label: points ? `${same[0]!.name} (${points.length} magasins autour de toi)` : `${r.name}${r.formatted_address ? `, ${r.formatted_address}` : ''}`, ...(points ? { points } : {}) };
    }
  }
  const g = await geocode(place).catch(() => null);
  return g ? { ...g, label: place } : null;
}

/** Appelé à chaque position GPS de Kouider (assistant GPS).
 *  02/11 : 7 « Tu es arrivé — maison » d'un coup → positions traitées une par une (verrou) + armement hors zone. */
let chain: Promise<void> = Promise.resolve();
export function checkPlaceReminders(pos: { lat: number; lng: number }): Promise<void> {
  chain = chain.then(() => checkOnce(pos)).catch(() => {});
  return chain;
}
/** Magasin où il est arrêté (Google Places autour de lui), seulement quand il est IMMOBILE (pas en passant en voiture). */
let lastPos: { lat: number; lng: number; at: number } | null = null;
let stopChecked: { lat: number; lng: number; shops: Array<{ name: string; lat: number; lng: number; addr: string }> } | null = null;
async function shopsWhereStopped(pos: { lat: number; lng: number }): Promise<Array<{ name: string; lat: number; lng: number; addr: string }>> {
  const now = Date.now();
  const prev = lastPos;
  if (!prev || km(prev, pos) * 1000 > 60) { lastPos = { ...pos, at: now }; return stopChecked && km(stopChecked, pos) * 1000 < 150 ? stopChecked.shops : []; }
  if (now - prev.at < 90_000) return stopChecked && km(stopChecked, pos) * 1000 < 150 ? stopChecked.shops : [];   // pas encore arrêté
  if (stopChecked && km(stopChecked, pos) * 1000 < 150) return stopChecked.shops;      // déjà regardé pour cet arrêt
  const key = process.env['GOOGLE_MAPS_API_KEY'];
  if (!key) return [];
  const j = await fetch(`https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${pos.lat},${pos.lng}&radius=150&language=fr&key=${key}`, { signal: AbortSignal.timeout(8000) })
    .then(r => r.json()).catch(() => ({})) as { results?: Array<{ name: string; vicinity?: string; types?: string[]; geometry: { location: { lat: number; lng: number } } }> };
  const shops = (j.results ?? []).filter(x => !(x.types ?? []).some(t => /route|locality|political/.test(t))).map(x => ({ name: x.name, addr: x.vicinity ?? '', ...x.geometry.location }));
  stopChecked = { ...pos, shops };
  return shops;
}

async function checkOnce(pos: { lat: number; lng: number }): Promise<void> {
  const all = await list();
  let changed = false;
  const needShops = all.some(r => !r.done && r.brands?.length && (!r.from || Date.now() >= Date.parse(r.from)));
  const shops = needShops ? await shopsWhereStopped(pos).catch(() => []) : [];
  for (const r of all) {
    if (r.done) continue;
    if (r.brands?.length) {
      const hit = shops.find(x => km(pos, x) * 1000 <= 160 && r.brands!.some(b => normName(x.name).startsWith(normName(b)) || normName(x.name).includes(` ${normName(b)}`) || normName(x.name) === normName(b)));
      if (!hit) { if (r.armed === false && !shops.length) { r.armed = true; changed = true; } continue; }
      if (r.armed === false) continue;
      if (r.from && Date.now() < Date.parse(r.from)) continue;
      if (r.firedAt && Date.now() - Date.parse(r.firedAt) < 6 * 3600_000) continue;
      r.firedAt = new Date().toISOString();
      if (!r.repeat) r.done = true; else r.armed = false;
      changed = true;
      const where = `${hit.name}${hit.addr ? `, ${hit.addr}` : ''}`;
      await save(all);
      await queueTelegramMessage(`📍 Tu es au ${where}\n🔔 ${r.text}${r.task ? '\n⏳ Je te prépare ça, ça arrive dans une minute.' : ''}`).catch(() => {});
      emitProactive(`📍 ${hit.name} : ${r.text.slice(0, 80)}`, 'alert', `${where} — ${r.text}`);
      if (r.task) void runTask(r.task, where);
      continue;
    }
    const near = r.points?.length ? r.points.reduce((b, x) => km(pos, x) < km(pos, b) ? x : b, r.points[0]!) : r;
    const d = km(pos, near) * 1000;
    if (r.on === 'leave') {
      if (d <= r.radius) { if (!r.inside) { r.inside = true; changed = true; } continue; }
      if (!r.inside || d < r.radius + 150) continue;
      r.inside = false;
    } else {
      if (r.armed === false) { if (d > r.radius + 150) { r.armed = true; changed = true; } continue; }
      if (d > r.radius) continue;
    }
    if (r.from && Date.now() < Date.parse(r.from)) continue;
    if (r.firedAt && Date.now() - Date.parse(r.firedAt) < 6 * 3600_000) continue;
    r.firedAt = new Date().toISOString();
    if (!r.repeat) r.done = true; else r.armed = false;   // répété : il doit ressortir avant de re-sonner
    changed = true;
    const where = r.points?.length ? (near as { label: string }).label : r.place;
    const text = `📍 ${r.on === 'leave' ? 'Tu pars de' : 'Tu es arrivé —'} ${where}\n🔔 ${r.text}${r.task ? '\n⏳ Je te prépare ça, ça arrive dans une minute.' : ''}`;
    await save(all);   // enregistré AVANT d'envoyer : jamais deux fois
    await queueTelegramMessage(text).catch(() => {});
    emitProactive(`📍 ${where.split(',')[0]} : ${r.text.slice(0, 80)}`, 'alert', text);
    if (r.task) void runTask(r.task, where);
  }
  if (changed) await save(all);
}

/** 02/12 : le travail demandé pour l'arrivée (liste de courses…) fait par le cerveau, avec son dossier + vraie recherche internet. */
async function runTask(task: string, where: string): Promise<void> {
  try {
    const { processMessage } = await import('../conversation/orchestrator.js');
    const { stripToolTrace } = await import('./supabase.js');
    const msg = `[Rappel de lieu programmé par Kouider : il vient d'arriver à ${where}. Fais MAINTENANT ce qu'il t'avait demandé pour ce moment, avec tout ce que tu sais de lui (dossier, FORME, objectifs, produits, règles, famille) et la recherche internet si utile. Réponse prête à utiliser dans le magasin : liste claire par rayon, quantités, pas de question.]\n${task}`;
    const out = await processMessage(msg, 'voice_kouider', true);
    const t = stripToolTrace(out.text ?? '').trim();
    if (t) await queueTelegramMessage(`🛒 ${t}`.slice(0, 3900));
  } catch (e) { console.warn('[place-reminders] task', e instanceof Error ? e.message : e); }
}

export async function placeReminderTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'list');
  const all = await list();
  if (action === 'add') {
    const text = String(input['text'] ?? '').trim(), place = String(input['place'] ?? '').trim();
    if (!text || !place) return '❌ Il me faut le rappel (text) ET le lieu (place).';
    const fromRaw0 = String(input['from'] ?? '').trim();
    const from0 = /^\d{4}-\d{2}-\d{2}/.test(fromRaw0) ? new Date(localTs(fromRaw0.slice(0, 10), /\d{2}:\d{2}$/.test(fromRaw0) ? fromRaw0.slice(-5) : '00:00')).toISOString() : undefined;
    const task0 = String(input['task'] ?? '').trim();
    const brands = Array.isArray(input['brands']) && (input['brands'] as unknown[]).length ? (input['brands'] as unknown[]).map(String).filter(Boolean).slice(0, 20) : brandsIn(place);
    if (brands.length && input['exact_address'] !== true) {
      const r: PlaceRem = { id: Math.random().toString(36).slice(2, 8), text, place: brands.join(', '), lat: 0, lng: 0, radius: 160, repeat: input['repeat'] === true, created: new Date().toISOString(), brands,
        ...(from0 ? { from: from0 } : {}), ...(task0 ? { task: task0.slice(0, 1500) } : {}) };
      await save([...all, r]);
      return `✅ Rappel enregistré : dans N'IMPORTE QUEL ${brands.join(' / ')} (Belgique, France, Algérie, partout — reconnu quand tu t'y arrêtes), je te dis « ${text} »${r.repeat ? ' — à chaque fois' : ''}${from0 ? ` (pas avant ${fromRaw0})` : ''}${task0 ? ` — et je te prépare : ${task0.slice(0, 160)}` : ''}.\n(Il faut que ta position soit partagée : app ou position en direct Telegram.)`;
    }
    const p = await locate(place);
    if (!p) return `❌ Je ne trouve pas « ${place} » sur la carte. Donne une adresse, ou dis « ici » quand tu y es.`;
    const radius = Math.min(Math.max(Number(input['radius_m']) || 200, 80), 2000);
    const here = await getLocation('kouider').catch(() => null);
    const inside = !!here && km({ lat: here.lat, lng: here.lng }, p) * 1000 <= radius + 150;
    const fromRaw = String(input['from'] ?? '').trim();
    const from = /^\d{4}-\d{2}-\d{2}/.test(fromRaw) ? new Date(localTs(fromRaw.slice(0, 10), /\d{2}:\d{2}$/.test(fromRaw) ? fromRaw.slice(-5) : '00:00')).toISOString() : undefined;
    const r: PlaceRem = { id: Math.random().toString(36).slice(2, 8), text, place: p.label, lat: p.lat, lng: p.lng, radius, repeat: input['repeat'] === true, created: new Date().toISOString(),
      ...(inside && input['on'] !== 'leave' ? { armed: false } : {}), ...(inside && input['on'] === 'leave' ? { inside: true } : {}), ...(from ? { from } : {}),
      ...(input['on'] === 'leave' ? { on: 'leave' as const } : {}),
      ...(String(input['task'] ?? '').trim() ? { task: String(input['task']).trim().slice(0, 1500) } : {}), ...(p.points ? { points: p.points } : {}) };
    await save([...all, r]);
    return `✅ Rappel de lieu enregistré : en arrivant à ${p.label} (à ${radius} m), je te dis « ${text} »${r.repeat ? ' — à chaque passage' : ''}${from ? ` (pas avant ${fromRaw})` : ''}${inside ? ' — tu y es déjà : il sonnera la prochaine fois que tu y arrives' : ''}${r.task ? ` — en arrivant, je te prépare : ${r.task.slice(0, 160)}` : ''}.\n(Il faut que ta position soit partagée : app ou position en direct Telegram.)`;
  }
  if (action === 'delete') {
    const q = String(input['id'] ?? input['text'] ?? '').toLowerCase();
    const keep = all.filter(r => !(r.id === q || (q && (r.text.toLowerCase().includes(q) || r.place.toLowerCase().includes(q)))));
    await save(keep);
    return `🗑️ ${all.length - keep.length} rappel(s) de lieu supprimé(s).`;
  }
  const open = all.filter(r => !r.done);
  return open.length ? `📍 Rappels de lieu actifs :\n${open.map(r => `• [${r.id}] ${r.place} → « ${r.text} »${r.repeat ? ' (à chaque fois)' : ''}${r.task ? ` + je prépare : ${r.task.slice(0, 100)}` : ''}`).join('\n')}` : 'Aucun rappel de lieu actif.';
}
