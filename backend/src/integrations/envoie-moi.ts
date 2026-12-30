// 03/12 Kouider : « si je lui dis de m'envoyer une photo de baleine, de voiture, de créatine, d'une personnalité ou
// n'importe quoi — chaque détail, un lien, un site — il peut tout m'envoyer sur Telegram ou l'application ».
// Outil envoie_moi : VRAIES photos trouvées sur internet (Wikipédia pour les gens/animaux/lieux, l'image officielle
// de la page web pour un produit/une voiture/une marque, Openverse/Pexels en secours), liens, sites, vidéos YouTube.
// Les photos sont recopiées chez nous (lien stable .jpg) puis envoyées là où il est : Telegram (album) ou le chat de l'app.
// Gratuit : aucune API payante (règle « Dzaryx à 0 € »).
import axios from 'axios';
import crypto from 'crypto';
import { env } from '../config/env.js';
import { supabase } from './supabase.js';
import { queueTelegramAlbum, queueTelegramMessage } from '../notifications/tg-outbox.js';
import { turnChannel, addTurnMedia, type TurnChannel } from './turn-channel.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
type Cand = { url: string; title: string; source: string; page?: string };
type Link = { title: string; url: string; snippet?: string };
type Genre = 'personne' | 'animal' | 'lieu' | 'produit' | 'voiture' | 'autre';

const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), new Promise<T>(r => setTimeout(() => r(fallback), ms))]);

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────────────
/** Image principale des articles Wikipédia (personnalités, animaux, lieux, marques). */
async function wikiImages(q: string, lang: 'fr' | 'en', n = 3): Promise<Cand[]> {
  const { data } = await axios.get(`https://${lang}.wikipedia.org/w/api.php`, {
    params: { action: 'query', generator: 'search', gsrsearch: q, gsrlimit: n, prop: 'pageimages|info', piprop: 'original', inprop: 'url', format: 'json' },
    headers: { 'User-Agent': 'DzaryxBot/1.0 (assistant personnel)' }, timeout: 8000,
  });
  const pages = Object.values((data?.query?.pages ?? {}) as Record<string, { index: number; title: string; fullurl?: string; original?: { source: string } }>)
    .sort((a, b) => a.index - b.index);
  return pages.filter(p => p.original?.source && !/\.svg/i.test(p.original.source))
    .map(p => ({ url: p.original!.source.split('?')[0]!, title: p.title, source: 'Wikipédia', page: p.fullurl }));
}

/** Résultats web (titre + lien) via la recherche multi-sources existante. */
export async function webLinks(q: string, n = 8): Promise<Link[]> {
  const { multiProviderWebSearch } = await import('./web-search-provider.js');
  const r = await multiProviderWebSearch(q);
  const out: Link[] = [];
  const seen = new Set<string>();
  const add = (title: string, raw: string, snippet?: string) => {
    let url = raw.trim();
    const ud = /[?&]uddg=([^&]+)/.exec(url);
    if (ud) { try { url = decodeURIComponent(ud[1]!); } catch { /* garde tel quel */ } }
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com|bing\.com\/(search|ck)|yahoo\.com\/search|google\.[a-z.]+\/search|r\.jina\.ai/i.test(url)) return;
    const key = url.replace(/[#?].*$/, '').replace(/\/$/, '');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ title: title.replace(/\*\*/g, '').trim().slice(0, 120) || new URL(url).hostname, url, snippet: snippet?.replace(/\*\*/g, '').trim().slice(0, 200) });
  };
  const lines = r.text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const md = /\[([^\]]{3,})\]\((https?:\/\/[^)\s]+)\)/.exec(lines[i]!);
    if (md) { add(md[1]!, md[2]!, lines[i + 1]); continue; }
    // 30/12 : « • Titre » puis l'adresse seule à la ligne (Jina, Bing) → aucun lien n'était lu
    const u = /^(?:(?:URL|Lien|🔗)\s*:?\s*)?(https?:\/\/\S+)$/i.exec(lines[i]!.trim());
    if (u) add((lines[i - 1] ?? '').replace(/^\s*[•*-]\s*/, ''), u[1]!, lines[i + 1]);
  }
  return out.slice(0, n);
}

/** Image officielle d'une page (og:image / twitter:image) — la photo produit d'une boutique, d'un constructeur… */
async function ogImage(pageUrl: string): Promise<string | null> {
  const { data } = await axios.get<string>(pageUrl, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9' }, timeout: 7000, maxContentLength: 3_000_000, responseType: 'text',
  });
  const html = String(data).slice(0, 600_000);
  const m = /<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*content=["']([^"']+)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i.exec(html);
  if (!m) return null;
  try { return new URL(m[1]!.replace(/&amp;/g, '&'), pageUrl).toString().replace(/^http:\/\//, 'https://'); } catch { return null; }
}

async function openverse(q: string, n: number): Promise<Cand[]> {
  const { data } = await axios.get('https://api.openverse.org/v1/images/', { params: { q, page_size: n, mature: false }, timeout: 8000 });
  return ((data?.results ?? []) as Array<{ url: string; title?: string; foreign_landing_url?: string }>)
    .map(r => ({ url: r.url, title: r.title ?? q, source: 'Openverse', page: r.foreign_landing_url }));
}

async function pexels(q: string, n: number): Promise<Cand[]> {
  if (!env.PEXELS_API_KEY) return [];
  const { data } = await axios.get('https://api.pexels.com/v1/search', { headers: { Authorization: env.PEXELS_API_KEY }, params: { query: q, per_page: n, locale: 'fr-FR' }, timeout: 8000 });
  return ((data?.photos ?? []) as Array<{ src: { large: string }; alt?: string; url: string }>).map(p => ({ url: p.src.large, title: p.alt || q, source: 'Pexels', page: p.url }));
}

async function tavilyImages(q: string): Promise<Cand[]> {
  if (!env.TAVILY_API_KEY) return [];
  const { data } = await axios.post('https://api.tavily.com/search', { query: q, include_images: true, max_results: 3 },
    { headers: { Authorization: `Bearer ${env.TAVILY_API_KEY}` }, timeout: 15000 });
  return ((data?.images ?? []) as Array<string | { url: string }>).map(i => ({ url: typeof i === 'string' ? i : i.url, title: q, source: 'Web' }));
}

/** Vidéos YouTube (page de résultats publique). */
export async function youtubeVideos(q: string, n = 3): Promise<Link[]> {
  const { data } = await axios.get<string>('https://www.youtube.com/results', {
    params: { search_query: q, hl: 'fr' }, headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR' }, timeout: 9000, responseType: 'text',
  });
  const out: Link[] = [];
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})".*?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(data))) && out.length < n) {
    if (out.some(o => o.url.endsWith(m![1]!))) continue;
    let title = m[2]!;
    try { title = JSON.parse(`"${title}"`); } catch { /* brut */ }
    out.push({ title, url: `https://youtu.be/${m[1]}` });
  }
  return out;
}

// ── Téléchargement + copie chez nous ─────────────────────────────────────────────────────────────────────
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

async function fetchImage(url: string): Promise<{ buf: Buffer; mime: string } | null> {
  const r = await axios.get<ArrayBuffer>(url, {
    responseType: 'arraybuffer', timeout: 12000, maxContentLength: 12_000_000,
    headers: { 'User-Agent': UA, Accept: 'image/jpeg,image/png,image/*;q=0.8' },
  });
  const mime = String(r.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  const buf = Buffer.from(r.data);
  if (!EXT[mime] || buf.length < 6000) return null;   // icône, pixel espion, SVG, page HTML…
  return { buf, mime };
}

async function rehost(buf: Buffer, mime: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const name = `envoie/${day}/${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20)}.${EXT[mime]}`;
  const { error } = await supabase.storage.from('videos').upload(name, buf, { contentType: mime, upsert: true, cacheControl: '86400' });
  if (error) throw new Error(error.message);
  return supabase.storage.from('videos').getPublicUrl(name).data.publicUrl;
}

/** Cherche, vérifie et recopie jusqu'à n vraies photos. */
export async function findPhotos(quoi: string, n: number, genre: Genre): Promise<Array<Cand & { hosted: string }>> {
  const peopleFirst = genre === 'personne' || genre === 'animal' || genre === 'lieu';
  const [wfr, wen, links, ov, px, tv] = await Promise.all([
    withTimeout(wikiImages(quoi, 'fr'), 9000, []),
    withTimeout(wikiImages(quoi, 'en'), 9000, []),
    peopleFirst ? Promise.resolve([] as Link[]) : withTimeout(webLinks(quoi + (genre === 'produit' ? ' produit' : ''), 8), 22000, []),
    withTimeout(openverse(quoi, 6), 9000, []),
    withTimeout(pexels(quoi, 6), 9000, []),
    withTimeout(tavilyImages(quoi), 15000, []),
  ]);
  // produit : la page d'UN article (/products/, /p/, fiche…) montre le produit seul ; une page « collection » = bannière
  const productish = (u: string) => /\/(products?|produits?|p|item|dp|fiche|article)\/|[-_/]p\d{4,}|\.html?$/i.test(u) ? 0 : /collections?|categor|\/c\//i.test(u) ? 2 : 1;
  if (genre === 'produit') links.sort((a, b) => productish(a.url) - productish(b.url));
  const og: Cand[] = (await Promise.all(links.slice(0, 6).map(l => withTimeout(ogImage(l.url), 8000, null)
    .then((u): Cand | null => (u ? { url: u, title: l.title, source: new URL(l.url).hostname.replace(/^www\./, ''), page: l.url } : null)))))
    .filter((c): c is Cand => !!c);
  const wiki = [...wfr, ...wen];
  const order: Cand[] = peopleFirst
    ? [...wiki, ...tv, ...px, ...ov, ...og]
    : genre === 'autre' ? [...og, ...tv, ...wiki.slice(0, 1), ...px, ...ov] : [...og, ...tv, ...wiki.slice(0, 1), ...px, ...ov];
  const out: Array<Cand & { hosted: string }> = [];
  const seen = new Set<string>();
  for (const c of order) {
    if (out.length >= n) break;
    const key = c.url.replace(/[?#].*$/, '');
    if (seen.has(key) || /logo|favicon|sprite|placeholder|default[-_]?image/i.test(key)) continue;
    seen.add(key);
    try {
      const img = await withTimeout(fetchImage(c.url), 13000, null);
      if (!img) continue;
      const hash = crypto.createHash('sha1').update(img.buf).digest('hex');
      if (seen.has(hash)) continue;   // même photo sur deux sites
      seen.add(hash);
      out.push({ ...c, hosted: await rehost(img.buf, img.mime) });
    } catch { /* photo suivante */ }
  }
  return out;
}

// ── Outil ────────────────────────────────────────────────────────────────────────────────────────────────
type Dest = 'telegram' | 'app' | 'les_deux';
function destOf(ou: string | undefined, ch: TurnChannel | undefined, sessionId?: string): Dest {
  if (ou === 'telegram' || ou === 'app' || ou === 'les_deux') return ou;
  if (ch === 'app') return 'app';
  if (!ch && sessionId && /^(mobile|voice)_/.test(sessionId)) return 'app';
  return 'telegram';   // Telegram écrit, appel, Siri, bouton Action, tâches auto
}

const PHOTO_WORDS = /\b(photos?|images?|pics?|tof|montre|voir|à quoi (il|elle|ça) ressemble|tête de|visage)\b/i;
const VIDEO_WORDS = /\b(vid[ée]os?|youtube|clip|bande[- ]annonce|tuto(riel)?)\b/i;
const LINK_WORDS  = /\b(liens?|sites?|url|page|adresse web|o[uù] (l')?acheter|boutique)\b/i;

export async function envoieMoiTool(input: Record<string, unknown>, sessionId?: string): Promise<string> {
  const quoi = String(input['quoi'] ?? input['query'] ?? '').trim();
  if (!quoi) return '❌ Dis-moi quoi envoyer (ex. « une baleine », « la créatine ESN », « Zidane »).';
  const raw = String(input['type'] ?? 'auto').toLowerCase();
  const type = raw !== 'auto' ? raw : VIDEO_WORDS.test(quoi) ? 'video' : LINK_WORDS.test(quoi) && !PHOTO_WORDS.test(quoi) ? 'lien' : 'photo';
  const genre = (['personne', 'animal', 'lieu', 'produit', 'voiture', 'autre'].includes(String(input['genre'])) ? input['genre'] : 'autre') as Genre;
  const ch = turnChannel();
  const dest = destOf(input['ou'] as string | undefined, ch, sessionId);
  const note = String(input['message'] ?? '').trim();
  const toTg = dest !== 'app';
  const toApp = dest !== 'telegram';
  const where = dest === 'les_deux' ? 'sur Telegram et dans l\'app' : dest === 'app' ? 'dans l\'app' : ch === 'telegram' ? 'ici sur Telegram' : 'sur ton Telegram';

  if (type === 'photo' || type === 'tout') {
    const n = Math.max(1, Math.min(8, Number(input['nombre'] ?? 3) || 3));
    const photos = await findPhotos(quoi, n, genre);
    if (!photos.length) return `❌ Aucune vraie photo trouvée pour « ${quoi} » (sources : Wikipédia, sites web, Openverse). Propose de reformuler (nom exact, marque, modèle). N'invente aucun lien.`;
    const caption = `📸 ${note || quoi}${photos.length > 1 ? ` — ${photos.length} photos` : ''}\n${[...new Set(photos.map(p => p.source))].join(' · ')}`;
    if (toTg) await queueTelegramAlbum(caption, photos.map(p => p.hosted));
    if (toApp) addTurnMedia(photos.map(p => `📹 ${p.hosted}`));
    const srcs = photos.map((p, i) => `${i + 1}. ${p.title} (${p.source})${p.page ? ` — ${p.page}` : ''}`).join('\n');
    let extra = '';
    if (type === 'tout') {
      const links = await withTimeout(webLinks(quoi, 4), 22000, []);
      if (links.length) {
        const txt = `🔗 ${quoi} — liens utiles\n${links.map(l => `• ${l.title}\n${l.url}`).join('\n')}`;
        if (toTg && ch !== 'telegram') await queueTelegramMessage(txt, undefined, 'kouider', undefined, true);
        extra = `\n\nLIENS (recopie-les tels quels dans ta réponse écrite) :\n${links.map(l => `• ${l.title} — ${l.url}`).join('\n')}`;
        if (ch === 'telegram' || toApp) addTurnMedia(links.map(l => `• ${l.title} — ${l.url}`));
      }
    }
    return `✅ ${photos.length} vraie(s) photo(s) de « ${quoi} » envoyée(s) ${where}.\nSources :\n${srcs}${extra}\n\n`
      + `[Pour ta réponse : dis en une phrase ce que tu as envoyé et où (« Je t'ai envoyé ${photos.length} photo${photos.length > 1 ? 's' : ''} ${where} »), ajoute 1-2 infos utiles sur le sujet si tu les connais avec certitude. `
      + `${toApp ? 'Recopie à la fin de ta réponse les lignes 📹 suivantes telles quelles :\n' + photos.map(p => `📹 ${p.hosted}`).join('\n') : 'Ne recopie pas les liens des photos (elles sont déjà parties).'}]`;
  }

  if (type === 'video') {
    const vids = await withTimeout(youtubeVideos(quoi.replace(VIDEO_WORDS, '').trim() || quoi, Math.min(5, Number(input['nombre'] ?? 3) || 3)), 12000, []);
    if (!vids.length) return `❌ Aucune vidéo trouvée pour « ${quoi} ». N'invente aucun lien.`;
    const lines = vids.map(v => `▶️ ${v.title}\n${v.url}`);
    if (toTg && ch !== 'telegram') await queueTelegramMessage(`🎬 ${note || quoi}\n\n${lines.join('\n\n')}`, undefined, 'kouider', undefined, true);
    if (ch === 'telegram' || toApp) addTurnMedia(vids.map(v => `▶️ ${v.title} — ${v.url}`));
    return `✅ ${vids.length} vidéo(s) trouvée(s)${toTg && ch !== 'telegram' ? ' et envoyée(s) sur son Telegram' : ''} :\n${vids.map(v => `• ${v.title} — ${v.url}`).join('\n')}\n[Recopie chaque titre et lien COMPLET dans ta réponse écrite. Ne lis jamais un lien à voix haute.]`;
  }

  // lien / site
  const links = await withTimeout(webLinks(quoi, Math.min(8, Number(input['nombre'] ?? 5) || 5)), 25000, []);
  if (!links.length) return `❌ Aucun lien fiable trouvé pour « ${quoi} ». N'invente aucun lien.`;
  const body = links.map(l => `• ${l.title}${l.snippet ? `\n  ${l.snippet}` : ''}\n${l.url}`).join('\n');
  if (toTg && ch !== 'telegram') await queueTelegramMessage(`🔗 ${note || quoi}\n\n${body}`, undefined, 'kouider', undefined, true);
  if (ch === 'telegram' || toApp) addTurnMedia(links.slice(0, 5).map(l => `• ${l.title} — ${l.url}`));
  return `✅ ${links.length} lien(s) vérifié(s) pour « ${quoi} »${toTg && ch !== 'telegram' ? ' — déjà envoyés sur son Telegram' : ''} :\n${links.map(l => `• ${l.title} — ${l.url}${l.snippet ? ` (${l.snippet})` : ''}`).join('\n')}\n`
    + `[Dans ta réponse : le lien officiel en premier (site de la marque / de la personne), avec son titre et le lien COMPLET. N'invente aucun lien. À l'oral, ne lis pas les liens : dis « je te les ai envoyés par écrit ».]`;
}
