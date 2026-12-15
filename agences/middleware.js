// Porte d'entrée des agences FIK. Sans la clé de Kouider (lien ?k=… → cookie), rien n'est visible,
// sauf le site d'une agence rendue publique et la page de connexion d'un patron qui a un compte.
export const config = { matcher: '/((?!api/|_t/).*)' };
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const to = (req, path) => new Response(null, { headers: { 'x-middleware-rewrite': new URL(path, req.url).href, 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store' } });
const go = (url, h = {}) => new Response(null, { status: 303, headers: { Location: url, 'Cache-Control': 'no-store', ...h } });
const shut = (t = 'Page privée', p = 'Ce lien n’est pas ouvert au public.') => new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t}</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:6px;padding:24px;font:17px/1.5 system-ui;background:#111214;color:#fff"><b style="font-size:26px">${t}</b>${p}</body></html>`, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' } });
export default async function middleware(req) {
  const u = new URL(req.url), k = u.searchParams.get('k');
  if (k) { u.searchParams.delete('k'); return /^[0-9a-f]{64}$/.test(k) && await sha(k) === process.env.GATE ? go(u.href, { 'Set-Cookie': `fk=${k}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` }) : shut(); }
  const c = (req.headers.get('cookie') || '').match(/(?:^|;\s*)fk=([0-9a-f]{64})/), me = !!c && await sha(c[1]) === process.env.GATE;
  if (u.pathname === '/') return me ? to(req, '/_t/admin.html') : shut();
  const [, a, b, d] = u.pathname.split('/'), id = a === '_m' ? b : a;
  if (!/^[a-z0-9][a-z0-9-]{1,38}$/.test(id || '')) return shut();
  if (a === '_m' && me) return;
  const m = await fetch(`${process.env.API}/api/agences/public/${id}`, { headers: { 'x-forwarded-for': req.headers.get('x-forwarded-for') || '' } }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (!m) return shut(me ? 'Agence introuvable' : undefined, me ? 'Vérifiez l’adresse, ou réessayez dans une minute.' : undefined);
  if (a === '_m') return m.public && m.status === 'live' ? undefined : shut();
  if (!u.pathname.endsWith('/')) return go(`${u.pathname}/${u.search}`);
  if (b === 'espace') return me || m.login ? to(req, '/_t/espace.html') : shut();
  if (!me && !(m.public && m.status === 'live')) return shut();
  const t = b && !d ? b : m.site; if (b && !m.sites.includes(b)) return shut();
  return to(req, t === 'motion' ? `/_m/${id}/index.html` : '/_t/vitrine.html');
}
