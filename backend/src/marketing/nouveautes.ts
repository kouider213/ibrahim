/**
 * 02/01/2027 Kouider : « le jour où je change les conditions, faut que Dzaryx connaisse les nouvelles conditions sur les pubs, ou les nouveaux trucs
 * qu'on proposera : véhicule, pack, nouveauté, nouvelle agence, nouvelle ville ».
 * Toutes les 15 min : photo de ce que FIK propose (base du site) comparée à la précédente. Un changement n'est annoncé que s'il est resté le même
 * à deux passages (il est peut-être encore en train de remplir la fiche). Lecture ratée = on ne conclut rien.
 * - nouveautés gardées 45 jours → données à l'équipe pub et au cerveau ;
 * - conditions changées → chaque pub déjà programmée est relue : légende corrigée toute seule si la vidéo reste vraie, sinon signalée tout de suite.
 */
import { createHash } from 'node:crypto';
import { supabase } from '../integrations/supabase.js';
import { kvGet, kvGetStrict, kvSet } from '../integrations/app-store.js';
import type { Cond } from '../integrations/agencies-core.js';
import { claimsNow, currentCond, type CondNow } from './pub-cond.js';

export type Kind = 'car' | 'pack' | 'home' | 'sale' | 'city';
export interface Item { kind: Kind; id: string; name: string }
export interface News extends Item { at: string }
export interface Snap { items: Item[]; seen: string[]; cond: Cond; age: number }
const STATE = 'pub:offre:etat', WAIT = 'pub:offre:attente', NEWS = 'pub:nouveautes', KEEP = 45 * 86_400_000;
const WORD: Record<Kind, string> = { car: 'voiture à louer', pack: 'pack', home: 'logement', sale: 'voiture à vendre', city: 'ville' };
const key = (i: Item) => `${i.kind}:${i.id}`;

/** Différences utiles. `seen` = tout ce qui a déjà existé : une voiture remise en ligne n'est pas une nouveauté. */
export function diffSnap(a: Snap, b: Snap): { fresh: Item[]; gone: Item[]; cond: string[] } {
  const ids = new Set(b.items.map(key)), c = a.cond, d = b.cond, out: string[] = [];
  const money = (n: number, x: Cond) => n ? `${n} ${x.cur === 'EUR' ? '€' : x.cur}` : 'aucune';
  if (a.age !== b.age) out.push(`âge minimum : ${a.age} → ${b.age} ans`);
  if (c.deposit !== d.deposit) out.push(`caution : ${money(c.deposit, c)} → ${money(d.deposit, d)}`);
  if (c.min_days !== d.min_days) out.push(`durée minimum : ${c.min_days} → ${d.min_days} jours`);
  if (c.km_day !== d.km_day) out.push(`kilomètres : ${c.km_day ? `${c.km_day} km/jour` : 'illimités'} → ${d.km_day ? `${d.km_day} km/jour` : 'illimités'}`);
  if (c.airport_fee !== d.airport_fee) out.push(`livraison à l'aéroport : ${c.airport_fee ? money(c.airport_fee, c) : 'gratuite'} → ${d.airport_fee ? money(d.airport_fee, d) : 'gratuite'}`);
  if (c.insurance !== d.insurance) { const n = (x: string) => x === 'full' ? 'tous risques' : x === 'none' ? 'pas incluse' : 'de base'; out.push(`assurance : ${n(String(c.insurance))} → ${n(String(d.insurance))}`); }
  if (c.advance !== d.advance) out.push('l\'acompte');
  if (c.licence_years !== d.licence_years) out.push(`permis : ${d.licence_years ? `${d.licence_years} an(s) minimum` : 'plus d\'ancienneté demandée'}`);
  return { fresh: b.items.filter(i => !a.seen.includes(key(i))), gone: a.items.filter(i => !ids.has(key(i))), cond: out };
}

/** null = une lecture a raté : surtout ne pas croire que tout a disparu. */
async function snapshot(seen: string[] = []): Promise<Snap | null> {
  const R = await import('../integrations/rental-rules.js'), A = await import('../integrations/agencies-core.js'), now = await currentCond();
  const [c, p, h, s] = await Promise.all([
    supabase.from('cars').select('id, name, available'), supabase.from('packs').select('id, title, status'),
    supabase.from('properties').select('id, title, city, status'), supabase.from('vehicles_for_sale').select('*')]);
  if (c.error || p.error || h.error || s.error || !c.data?.length) return null;
  const off = /^(indisponible|vendu|loue|brouillon)$/i, rows = <T>(d: unknown) => (d ?? []) as T[];
  const items: Item[] = [
    ...rows<{ id: string; name: string; available: boolean | null }>(c.data).filter(x => x.available !== false && !A.isHidden(x.id)).map(x => ({ kind: 'car' as const, id: x.id, name: x.name })),
    ...rows<{ id: string; title: string; status: string }>(p.data).filter(x => !off.test(x.status ?? '')).map(x => ({ kind: 'pack' as const, id: x.id, name: x.title })),
    ...rows<{ id: string; title: string; city: string; status: string }>(h.data).filter(x => !off.test(x.status ?? '')).map(x => ({ kind: 'home' as const, id: x.id, name: [x.title, x.city].filter(Boolean).join(', ') })),
    ...rows<Record<string, unknown>>(s.data).filter(x => !off.test(String(x['status'] ?? ''))).map(x => ({ kind: 'sale' as const, id: String(x['id']), name: [x['brand'], x['model'], x['year']].filter(Boolean).join(' ') || String(x['name'] ?? 'voiture') })),
    ...A.openAgencies().map(a => ({ kind: 'city' as const, id: a.id, name: a.city })),
  ].filter(i => i.name?.trim());
  return { items, seen: [...new Set([...seen, ...items.map(key)])], cond: now.cond, age: R.rules().min_age };
}

const parse = <T>(s: string | null, d: T): T => { try { return s ? JSON.parse(s) as T : d; } catch { return d; } };
export async function recentNews(now = Date.now()): Promise<News[]> { return parse<News[]>(await kvGet(NEWS).catch(() => null), []).filter(n => now - Date.parse(n.at) < KEEP); }
/** Pour l'équipe pub et le cerveau ('' = rien de neuf). */
export function newsText(l: News[]): string {
  return l.length ? `NOUVEAUTÉS FIK (vraies, ajoutées récemment) : ${l.slice(0, 12).map(n => `${WORD[n.kind]} « ${n.name} » depuis le ${new Date(n.at).toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers', day: 'numeric', month: 'long' })}`).join(' ; ')}.` : '';
}

// ── Pubs déjà programmées ──
interface Ad { title: string; caption?: string; said: string }
/** Une pub face aux conditions du moment : rien à faire, légende à corriger, ou vidéo fausse. `fix` = ruleText. */
export function reviewAd(ad: Ad, now: CondNow, fix: (s: string) => string): { state: 'ok' } | { state: 'caption'; caption: string } | { state: 'false'; why: string[] } {
  const inVideo = claimsNow(`${ad.title} ${ad.said}`, now); if (inVideo.length) return { state: 'false', why: inVideo };
  const cap = ad.caption ?? ''; if (!claimsNow(cap, now).length) return { state: 'ok' };
  const c = fix(cap), left = claimsNow(c, now);
  return left.length ? { state: 'false', why: left } : { state: 'caption', caption: c };
}
/** Ce qui est dit et écrit DANS la vidéo (la légende ne le répète pas toujours). */
export async function adText(jobId: string): Promise<string> {
  const [m, s] = await Promise.all([kvGet(`pub:mg:meta:${jobId}`).catch(() => null), kvGet(`pub:said:${jobId}`).catch(() => null)]);
  return `${m ?? ''} ${s ?? ''}`.trim();
}
export async function reviewCalendar(gone: string[] = []): Promise<{ fixed: string[]; bad: Array<{ id: string; title: string; at: string; why: string[] }>; blind: number }> {
  const { pubSlots } = await import('./tiktok-pub.js'), { getStudioJob, saveCaption } = await import('./video-studio.js'), { ruleText } = await import('../integrations/rental-rules.js');
  const now = await currentCond(), out = { fixed: [] as string[], bad: [] as Array<{ id: string; title: string; at: string; why: string[] }>, blind: 0 };
  for (const x of (await pubSlots()).filter(s => Date.parse(s.at) > Date.now())) {
    const job = await getStudioJob(x.jobId); if (!job) continue;
    const said = await adText(x.jobId); if (!said) out.blind++;
    const r = reviewAd({ title: job.title, ...(job.caption ? { caption: job.caption } : {}), said }, now, ruleText), txt = `${job.title} ${job.caption ?? ''} ${said}`.toLowerCase();
    const lost = gone.filter(g => g.length > 3 && txt.includes(g.toLowerCase())).map(g => `« ${g} » qui n'est plus proposé`);
    if (r.state === 'false' || lost.length) out.bad.push({ id: x.jobId, title: job.title, at: x.at, why: [...(r.state === 'false' ? r.why : []), ...lost] });
    else if (r.state === 'caption') { await saveCaption(job.id, r.caption); out.fixed.push(job.title); }
  }
  return out;
}

const dayFr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long', day: 'numeric', month: 'long' });
export function changeMessage(d: { fresh: Item[]; gone: Item[]; cond: string[] }, r: Awaited<ReturnType<typeof reviewCalendar>>): string {
  const L: string[] = [];
  if (d.cond.length) L.push(`⚙️ Tes conditions ont changé\n${d.cond.map(x => `• ${x}`).join('\n')}`);
  if (d.fresh.length) L.push(`🆕 Nouveau chez FIK\n${d.fresh.slice(0, 8).map(i => `• ${WORD[i.kind]} : ${i.name}`).join('\n')}${d.fresh.length > 8 ? `\n• et ${d.fresh.length - 8} autres` : ''}`);
  L.push('Les prochaines pubs en tiennent compte.');
  if (r.fixed.length) L.push(`✏️ ${r.fixed.length} légende${r.fixed.length > 1 ? 's' : ''} du calendrier corrigée${r.fixed.length > 1 ? 's' : ''} : ${r.fixed.slice(0, 5).map(t => `« ${t} »`).join(', ')}${r.fixed.length > 5 ? '…' : ''}`);
  if (r.bad.length) L.push(`⚠️ Ces pubs du calendrier ne sont plus vraies. Elles ne partiront pas, il faut les refaire :\n${r.bad.map(b => `• ${dayFr(b.at)} : « ${b.title} » (${b.why.join(', ')})`).join('\n')}`);
  if (d.cond.length && r.blind) L.push(`👀 ${r.blind} pub${r.blind > 1 ? 's' : ''} : je n'ai pas le texte de la vidéo, j'ai vérifié seulement la légende.`);
  return L.join('\n\n');
}

/** 02/01 : textes, tarifs ou conditions changés sur le site (même sans passer par Dzaryx) → les réponses aux clients relisent tout de suite, au lieu d'attendre 6 h. */
export async function followSite(): Promise<boolean> {
  const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single(); if (error || !data) return false;
  const sig = createHash('sha1').update(JSON.stringify(data.content ?? {})).digest('hex'), K = 'site:contenu:sig', old = await kvGetStrict(K);
  const again = await kvGetStrict(`${K}:encore`), same = old === sig;   // le site peut servir l'ancienne page quelques minutes → on relit une 2e fois au passage suivant
  if (same && !again) return false;
  if (old) { await kvSet('nightguard:site', '', 60); await (await import('../integrations/fik-services.js')).forgetPages(); await kvSet(`${K}:encore`, same ? '' : '1', 6 * 3600); }
  if (same) return false;
  await kvSet(K, sig); return !!old;
}

export async function jobNouveautes(): Promise<string> {
  await followSite().catch(e => console.warn('[nouveautes] site', e instanceof Error ? e.message : e));
  await (await import('./pub-film.js')).nextRemake().catch(e => console.warn('[nouveautes] refaire', e instanceof Error ? e.message : e));
  const prev = parse<Snap | null>(await kvGetStrict(STATE), null), cur = await snapshot(prev?.seen);   // lecture en panne → exception : rien n'est écrit
  if (!cur) return 'lecture incomplète, rien conclu';
  if (!prev) { await kvSet(STATE, JSON.stringify(cur)); return `point de départ : ${cur.items.length} offres`; }
  const d = diffSnap(prev, cur);
  if (!d.fresh.length && !d.gone.length && !d.cond.length) { await kvSet(WAIT, '', 60); return 'rien de neuf'; }
  const sig = JSON.stringify(d);
  if (await kvGet(WAIT) !== sig) { await kvSet(WAIT, sig, 3 * 3600); return 'changement vu, j\'attends qu\'il soit stable'; }
  const r = await reviewCalendar(d.gone.map(g => g.name));
  const at = new Date().toISOString(), gone = new Set(d.gone.map(key));
  await kvSet(NEWS, JSON.stringify([...d.fresh.map(i => ({ ...i, at })), ...parse<News[]>(await kvGetStrict(NEWS), [])].filter(n => !gone.has(key(n))).slice(0, 40)), 60 * 86_400);
  await kvSet(STATE, JSON.stringify(cur)); await kvSet(WAIT, '', 60);
  if (!d.fresh.length && !d.cond.length && !r.bad.length) return 'offre retirée, aucune pub touchée';
  const { createDecision } = await import('../integrations/conscience.js');
  const note = d.fresh.length ? `Annonce la nouveauté : ${d.fresh.slice(0, 3).map(i => `${WORD[i.kind]} ${i.name}`).join(', ')}` : `Nos conditions ont changé (${d.cond.join(' ; ')}) : mets en avant un avantage encore vrai`;
  if (d.gone.length) await kvSet('pub:offre:parties', JSON.stringify(d.gone.map(g => g.name)), 30 * 86_400);
  await createDecision(changeMessage(d, r), [
    ...(r.bad.length ? [{ label: r.bad.length > 1 ? `🔁 Refais ces ${r.bad.length} pubs, mêmes dates` : '🔁 Refais cette pub, même date', tool: 'video_studio', input: { action: 'pub_refaire' } }] : []),
    { label: d.fresh.length ? '🎬 Propose-moi une pub dessus' : '🎬 Propose-moi une nouvelle pub', tool: 'video_studio', input: { action: 'pub_ideas', idea: note } },
    { label: 'Pas de pub, merci', say: 'D\'accord, pas de pub. Je garde l\'information.' }]);
  return `annoncé : ${d.fresh.length} nouveauté(s), ${d.cond.length} condition(s), ${r.bad.length} pub(s) à refaire`;
}
