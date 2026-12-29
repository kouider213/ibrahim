/**
 * 29/12 : le 26/12 un cerveau a envoyé à Kouider un FAUX QR code TikTok (« https://api.fakeqrcode.com/… »). Avant l'envoi, chaque image et
 * chaque lien de la réponse est ouvert : ce qui n'existe pas est retiré et c'est dit. Site lent ou qui refuse les robots = on laisse.
 */
const OURS = /^https?:\/\/(?:[\w-]+\.)*(?:fikconciergerie\.com|supabase\.co|wa\.me|t\.me|google\.com|goo\.gl|maps\.app\.goo\.gl|apple\.com|youtube\.com|youtu\.be|railway\.app|github\.io|tiktok\.com|instagram\.com|facebook\.com)(?:[/?#:]|$)/i;
type State = 'ok' | 'absent' | 'inconnu';
export type Probe = (url: string, image: boolean) => Promise<State>;
const probe: Probe = async (url, image) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-2047' } });
    void r.body?.cancel().catch(() => {});
    if (r.status === 404 || r.status === 410) return 'absent';
    if (image && r.ok) return /^(?:image|video|application\/octet)/i.test(r.headers.get('content-type') ?? 'image') ? 'ok' : 'absent';
    return r.ok ? 'ok' : 'inconnu';
  } catch (e) { return /ENOTFOUND|EAI_NONAME|ERR_INVALID_URL|Invalid URL/i.test(`${String(e)} ${String((e as { cause?: { code?: string } }).cause?.code ?? '')}`) ? 'absent' : 'inconnu'; }
};
const IMG = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, LINK = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, BARE = /(?<![(\["'=])https?:\/\/[^\s)<>\]"'»]+/g;
/** `given` : ce que Kouider a écrit (son propre lien n'est jamais retiré). */
export async function onlyRealLinks(text: string, given = '', test: Probe = probe): Promise<string> {
  if (!/https?:\/\//.test(text) || /^```/m.test(text)) return text;
  const imgs = new Set([...text.matchAll(IMG)].map(m => m[2]!)), clean = (u: string) => u.replace(/[.,;:!?…]+$/, '');
  const all = [...new Set([...imgs, ...[...text.matchAll(LINK)].map(m => m[2]!), ...[...text.replace(IMG, '').replace(LINK, '$1').matchAll(BARE)].map(m => clean(m[0]))])].filter(u => !OURS.test(u) && !given.includes(u)).slice(0, 12);
  if (!all.length) return text;
  const state = new Map(await Promise.all(all.map(async u => [u, await test(u, imgs.has(u))] as const)));
  const gone = (u: string) => state.get(u) === 'absent';
  if (![...state.values()].includes('absent')) return text;
  let img = false, link = false;
  let out = text.replace(IMG, (m, _a, u: string) => gone(u) ? (img = true, '') : m).replace(LINK, (m, a: string, u: string) => gone(u) ? (link = true, a) : m)
    .replace(BARE, m => { const u = clean(m); return gone(u) ? (link = true, m.slice(u.length)) : m; });
  out = out.replace(/[ \t]+$/gm, '').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return `${out}\n\n⚠️ ${img ? 'L\'image que j\'allais t\'envoyer n\'existe pas' : 'Un lien ne marchait pas'}${img && link ? ' et un lien ne marchait pas' : ''} : je ne l'envoie pas.`.trim();
}
