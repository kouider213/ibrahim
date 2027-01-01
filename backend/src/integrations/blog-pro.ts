/**
 * BLOG PRO (30/12/2026) — Kouider : « rends la page blog beaucoup plus pro ».
 * Pour chaque article : lectures réelles, place sur Google, note de qualité avec quoi corriger. Et des sujets à écrire.
 * Rien d'inventé : visites = page_views (vrais visiteurs), Google = Search Console. Pas de mesure = null, jamais 0.
 */
import { allRows } from './all-rows.js';
import { supabase } from './supabase.js';
import { gscRows } from './search-console.js';

export interface Check { ok: boolean; label: string; fix: string }
interface Post { id: number | string; slug: string; title_fr: string | null; excerpt_fr: string | null; body_fr: string | null; cover_url: string | null; published: boolean; created_at: string; updated_at: string | null }
const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\*\*/g, '').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Ce que Google et un lecteur attendent d'un bon article. Chaque point raté dit quoi faire. */
export function checks(p: Pick<Post, 'title_fr' | 'excerpt_fr' | 'body_fr' | 'cover_url'>): { score: number; words: number; minutes: number; list: Check[] } {
  const t = (p.title_fr ?? '').trim(), e = (p.excerpt_fr ?? '').trim(), b = p.body_fr ?? '', txt = plain(b), words = txt ? txt.split(' ').length : 0;
  const heads = (b.match(/<h[23]\b/gi)?.length ?? 0) + (b.match(/^\s*\*\*[^*\n]+\*\*\s*$/gm)?.length ?? 0);
  const list: Check[] = [
    { ok: t.length >= 30 && t.length <= 70, label: 'Titre entre 30 et 70 lettres', fix: t.length > 70 ? `${t.length} lettres : Google le coupe. Raccourcis-le.` : `${t.length} lettres : trop court, ajoute le lieu ou le bénéfice.` },
    { ok: /oran|alg[eé]rie/i.test(t), label: 'Oran ou Algérie dans le titre', fix: 'C’est ce que les gens tapent sur Google.' },
    { ok: e.length >= 90 && e.length <= 165, label: 'Accroche entre 90 et 165 lettres', fix: e.length > 165 ? `${e.length} lettres : la fin sera coupée.` : `${e.length} lettres : c’est le texte affiché sous le lien Google, dis ce qu’on va apprendre.` },
    { ok: words >= 450, label: 'Au moins 450 mots', fix: `${words} mots : ajoute des réponses concrètes (prix, délais, papiers).` },
    { ok: heads >= 3, label: 'Au moins 3 sous-titres', fix: `${heads} pour l’instant : on lit en diagonale sur téléphone.` },
    { ok: /<li\b|^\s*[-•]/im.test(b), label: 'Une liste à puces', fix: 'Une liste (papiers, étapes) se lit plus vite.' },
    { ok: !!p.cover_url, label: 'Une photo d’affiche', fix: 'Sans photo, l’article ressort mal quand on le partage.' },
    { ok: /whatsapp|contact|r[eé]serv/i.test(txt), label: 'Une invitation à nous écrire', fix: 'Finis par « écrivez-nous sur WhatsApp ».' },
  ];
  return { score: Math.round((list.filter(c => c.ok).length / list.length) * 100), words, minutes: Math.max(1, Math.round(words / 200)), list };
}

/** Sujets que la diaspora cherche vraiment avant de venir. On retire ceux déjà traités. */
const TOPICS: Array<{ t: string; why: string; k: RegExp }> = [
  { t: 'Louer une voiture à l’aéroport d’Oran : comment ça se passe à l’arrivée', why: 'La question de presque tous les clients avant le vol.', k: /aeroport/ },
  { t: 'Permis étranger en Algérie : peut-on conduire avec, et combien de temps ?', why: 'Souvent demandé avant de louer.', k: /permis/ },
  { t: 'Que visiter à Oran et autour en 3 jours : l’itinéraire en voiture', why: 'Attire les gens qui préparent leur séjour.', k: /visiter|itineraire/ },
  { t: 'Plages près d’Oran : lesquelles choisir et comment y aller', why: 'À écrire avant l’été : Google met des semaines à le placer.', k: /plage/ },
  { t: 'Quelle voiture louer à Oran pour une famille avec enfants ?', why: 'Parle directement à nos clients familles.', k: /famille|enfants ?\?/ },
  { t: 'Vacances d’été en Algérie : quand réserver sa voiture ?', why: 'La haute saison se réserve tôt.', k: /ete en algerie|quand reserver/ },
  { t: 'Louer une voiture à Oran pour l’Aïd : ce qu’il faut prévoir', why: 'Gros pic de voyages chaque année.', k: /aid\b/ },
  { t: 'Acheter un appartement à Oran depuis l’étranger : les étapes', why: 'Fait connaître notre partie immobilier.', k: /appartement|depuis l.etranger/ },
  { t: 'Se faire livrer sa voiture de location à Oran : comment ça marche', why: 'Un de nos services, peu expliqué ailleurs.', k: /livrer|livraison/ },
  { t: 'Location longue durée à Oran : pour qui, et à partir de combien de jours ?', why: 'Des locations plus longues, donc moins de travail par client.', k: /longue duree/ },
];
export function topicIdeas(posts: Array<{ title_fr: string | null }>, queries: Array<{ key: string; impressions: number; position: number }>): Array<{ topic: string; why: string; google: boolean }> {
  const have = posts.map(p => norm(p.title_fr ?? '')), words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(w => w.length > 3 && !/^(oran|algerie|pour|avec|dans|location|louer|voiture|voitures)$/.test(w));
  const g = queries.filter(q => q.impressions >= 5 && q.position > 3 && !/fik|conciergerie/i.test(q.key) && words(q.key).length > 0 && !have.some(h => words(q.key).every(w => h.includes(w)))).sort((a, b) => b.impressions - a.impressions).slice(0, 3)
    .map(q => ({ topic: q.key.replace(/^./, c => c.toUpperCase()), why: `Tapé sur Google : on y apparaît ${q.impressions} fois, ${Math.round(q.position)}e. Un article peut nous faire monter.`, google: true }));
  return [...g, ...TOPICS.filter(x => !have.some(h => x.k.test(h))).map(x => ({ topic: x.t, why: x.why, google: false }))].slice(0, 6);
}

export async function blogOverview() {
  const since = new Date(Date.now() - 28 * 86_400_000).toISOString();
  const [{ data, error }, v, g, q] = await Promise.all([
    supabase.from('blog_posts').select('id, slug, title_fr, excerpt_fr, body_fr, cover_url, published, created_at, updated_at').order('created_at', { ascending: false }).limit(200),
    allRows((a, b) => supabase.from('page_views').select('page, session_id, ip_hash').like('page', '/blog/%').eq('visitor', 'visiteur').gte('created_at', since).order('created_at').order('id').range(a, b)),
    gscRows(['page'], 28, 0, 200).catch(() => 'erreur'), gscRows(['query'], 28, 0, 200).catch(() => 'erreur')]);
  if (error) throw new Error(error.message);
  const slugOf = (u: string) => { try { return decodeURIComponent(u.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]!.replace(/^\/blog\//, '').replace(/\/$/, '')); } catch { return ''; } };
  const reads = new Map<string, Set<string>>(); for (const r of (v.data ?? []) as Array<{ page: string; session_id: string | null; ip_hash: string | null }>) { const s = slugOf(r.page); if (!reads.has(s)) reads.set(s, new Set()); reads.get(s)!.add(r.session_id ?? r.ip_hash ?? '?'); }
  const goog = new Map(typeof g === 'string' ? [] : g.filter(r => /\/blog\//.test(r.key)).map(r => [slugOf(r.key), r] as const));
  const posts = ((data ?? []) as Post[]).map(({ body_fr, ...p }) => { const c = checks({ ...p, body_fr }), k = goog.get(p.slug); return { ...p, ...c, views: v.error ? null : reads.get(p.slug)?.size ?? 0, google: typeof g === 'string' ? null : { seen: k?.impressions ?? 0, clicks: k?.clicks ?? 0, pos: k ? Math.round(k.position) : null } }; });
  const last = posts.filter(p => p.published)[0]?.created_at ?? null;
  return { posts, last, googleProblem: typeof g === 'string' ? g : null, ideas: topicIdeas(posts, typeof q === 'string' ? [] : q) };
}
