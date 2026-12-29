/**
 * 29/12/2026 — ACTUALITÉS DU JOUR (outil get_news).
 * Avant : une recherche « actualités Algérie aujourd'hui » dans Google Actualités, qui trie par ressemblance et non par date :
 * des articles d'août, de septembre ou du début du mois étaient donnés comme les nouvelles du jour, sans date.
 * Ici : seulement les articles récents (48 h au plus), datés, avec leur source, sans répéter 3 fois la même histoire.
 */
const G = 'https://news.google.com/rss', FR = 'hl=fr&gl=FR&ceid=FR:fr', BE = 'hl=fr&gl=BE&ceid=BE:fr';
const s = (q: string, zone = FR) => `${G}/search?q=${encodeURIComponent(q)}&${zone}`;
/** Pour chaque source : l'adresse principale, puis une plus large si elle ne donne presque rien. */
const FEEDS: Record<string, { label: string; urls: string[] }> = {
  algerie:  { label: 'Algérie', urls: [s('Algérie when:1d'), s('Algérie when:2d')] },
  oran:     { label: 'Oran', urls: [s('Oran Algérie when:2d'), s('wilaya Oran when:2d')] },
  belgique: { label: 'Belgique', urls: [`${G}?${BE}`, s('Belgique when:1d', BE)] },
  france:   { label: 'France', urls: [`${G}?${FR}`, s('France when:1d')] },
  monde:    { label: 'monde', urls: [`${G}/headlines/section/topic/WORLD?${FR}`, s('monde international when:1d')] },
};
export interface Actu { title: string; source: string; at: number }

const unx = (t: string) => t.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const STOP = /^(?:algerie|algerien|algerienne|algeriens|oran|belgique|france|monde|direct|video|apres|avant|avec|dans|pour|cette|leur|leurs|sont|entre|contre|etre|plus|tout|comme|selon|voici|fait|deux|trois|nouveau|nouvelle)$/;
const words = (t: string) => new Set(t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3 && !STOP.test(w)));
/** Même histoire racontée par deux journaux : au moins 2 mots importants en commun, soit 40 % du titre le plus court. */
const same = (a: string, b: string) => { const x = words(a), y = words(b), c = [...x].filter(w => y.has(w)).length; return c >= 2 && c / Math.max(1, Math.min(x.size, y.size)) >= 0.4; };

export function parseActus(xml: string, now = Date.now(), max = 7): Actu[] {
  const out: Actu[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const g = (t: string) => unx(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(m[1]!)?.[1] ?? '');
    const source = g('source'), at = Date.parse(g('pubDate')); let title = g('title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -source.length - 3).trim();
    if (!title || !Number.isFinite(at) || now - at > 48 * 3_600_000 || at - now > 3_600_000) continue;
    if (out.some(o => same(o.title, title))) continue;
    out.push({ title, source, at });
    if (out.length >= max) break;
  }
  return out;
}

const day = (t: number) => new Date(t).toLocaleDateString('fr-CA', { timeZone: 'Europe/Brussels' });
export function whenOf(at: number, now = Date.now()): string {
  const h = new Date(at).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
  return day(at) === day(now) ? `aujourd'hui ${h}` : day(at) === day(now - 86_400_000) ? `hier ${h}` : `le ${new Date(at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long' })}`;
}

export async function getActus(source = 'algerie', get: (url: string) => Promise<string> = fetchFeed): Promise<string> {
  const f = FEEDS[source] ?? FEEDS['algerie']!;
  let best: Actu[] = [], read = false;
  for (const u of f.urls) {
    let xml = await get(u).catch(() => '');
    if (!xml) xml = await get(u).catch(() => '');   // Google coupe parfois une seule fois : on réessaie
    if (xml.includes('<rss')) read = true;
    const l = parseActus(xml); if (l.length > best.length) best = l;
    if (best.length >= 4) break;
  }
  if (best.length) return `📰 Actualités ${f.label} (moins de 48 h, titres seulement) :\n${best.map((a, i) => `${i + 1}. ${a.title} (${[a.source, whenOf(a.at)].filter(Boolean).join(', ')})`).join('\n')}`;
  return read ? `Aucune actualité récente trouvée (${f.label}).` : 'Impossible de récupérer les actualités.';
}
async function fetchFeed(url: string): Promise<string> {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7_000) });
  return r.ok ? r.text() : '';
}
