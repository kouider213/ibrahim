import { supabase } from './supabase.js';
import { allRows } from './all-rows.js';
import { runSql } from './app-store.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';

// Visites du site fikconciergerie.com, triées : vrais visiteurs / nous (équipe, Dzaryx, PC cloud) / robots (20/10/2026).
// Le tri est fait par le site (pages/api/track.js du repo autolux-location) dans la colonne page_views.visitor.
// Bilan envoyé chaque soir à 21h + ligne du brief du matin.

const COLUMNS_SQL = `ALTER TABLE page_views ADD COLUMN IF NOT EXISTS visitor TEXT,
  ADD COLUMN IF NOT EXISTS ip_hash TEXT, ADD COLUMN IF NOT EXISTS ua TEXT;`;

export async function ensureTrafficColumns(): Promise<void> {
  const { error } = await supabase.from('page_views').select('visitor, ip_hash, ua').limit(1);
  if (error && await runSql(COLUMNS_SQL)) console.log('[site-traffic] ✅ colonnes visitor / ip_hash / ua créées');
}

interface View { page: string | null; session_id: string | null; visitor: string | null; ip_hash: string | null;
  country: string | null; referrer: string | null; created_at: string }

export interface DayTraffic {
  visitors: number; pages: number; fromMails: number; us: number; robots: number; unknown: number;
  topPages: Array<[string, number]>; countries: Array<[string, number]>; sources: Array<[string, number]>;
  // Parcours (24/10) : visiteurs qui ont vu une voiture → ouvert la réservation → envoyé une demande ; contacts WhatsApp/tél.
  funnel: { car: number; resa: number; sent: number; contact: number };
  // Visites sans aucun geste humain (ni défilement, ni toucher) : robots probables (24/10 : 9 « visiteurs » US sur 16)
  passive: number;
}

/** Début du jour à Alger (UTC+1, pas d'heure d'été), décalé de `offsetDays`. */
function algiersDayStart(offsetDays = 0): number {
  const d = new Date(Date.now() + 3600_000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + offsetDays) - 3600_000;
}

const top = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

function sourceOf(referrer: string | null, page: string | null): string {
  if (page && /[?&]ref=/.test(page)) return 'mail de démarchage';
  if (page && /[?&]utm_source=(?:chatgpt|openai|perplexity|claude|gemini|copilot)/i.test(page)) return 'une IA (ChatGPT…)';   // ChatGPT n'envoie souvent que ce repère
  if (!referrer) return 'direct';
  const host = (() => { try { return new URL(referrer).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  if (!host || /fikconciergerie\.com|autolux-location/.test(host)) return 'direct';
  if (/google\./.test(host)) return 'Google';
  if (/facebook|instagram|fb\.|t\.co|twitter|x\.com|tiktok|linkedin|snapchat/.test(host)) return 'réseaux sociaux';
  if (/whatsapp|wa\.me|telegram|t\.me/.test(host)) return 'WhatsApp / Telegram';
  if (/bing|yahoo|duckduckgo|qwant|ecosia/.test(host)) return 'autre moteur';
  if (/chatgpt|openai|perplexity|claude\.ai|gemini|copilot/.test(host)) return 'une IA (ChatGPT…)';
  return host;
}

/** Visites d'un jour (0 = aujourd'hui, -1 = hier), heure d'Alger. */
export async function dayTraffic(offsetDays = 0): Promise<DayTraffic> {
  const from = new Date(algiersDayStart(offsetDays)).toISOString(), to = new Date(algiersDayStart(offsetDays + 1)).toISOString();
  let { data, error }: { data: View[] | null; error: { message: string } | null } = await allRows<View>((a, b) => supabase.from('page_views').select('page, session_id, visitor, ip_hash, country, referrer, created_at')
    .gte('created_at', from).lt('created_at', to).order('created_at').order('id').range(a, b));
  if (error) {   // colonnes pas encore créées : tout passe en « avant le tri »
    ({ data } = await supabase.from('page_views').select('page, session_id, country, referrer, created_at')
      .gte('created_at', from).lt('created_at', to).order('created_at').limit(5000) as unknown as { data: View[] | null; error: null });
  }
  const views = (data ?? []) as View[];
  // Un autre appareil sur la même connexion qu'un appareil « nous » ce jour-là (ex. le téléphone de Kouider sur le wifi) = nous
  const ourIps = new Set(views.filter(v => v.visitor === 'nous' && v.ip_hash).map(v => v.ip_hash!));
  const kind = (v: View) => v.visitor === 'visiteur' && v.ip_hash && ourIps.has(v.ip_hash) ? 'nous' : v.visitor ?? 'inconnu';

  const sessions = { visiteur: new Set<string>(), nous: new Set<string>(), robot: new Set<string>(), inconnu: new Set<string>() } as Record<string, Set<string>>;
  const mails = new Set<string>(), seen = new Set<string>();
  const pages = new Map<string, number>(), countries = new Map<string, number>(), sources = new Map<string, number>();
  const step = { car: new Set<string>(), resa: new Set<string>(), sent: new Set<string>(), contact: new Set<string>() };
  const engaged = new Set<string>();
  let pageCount = 0;
  // Signal « engaged » envoyé par le site depuis le 24/10 : s'il existe ce jour-là, seuls les vrais gestes humains comptent.
  // 27/12 : les visites sans geste étaient retirées du total mais pas du parcours (« 5 visiteurs → 6 ont regardé une voiture »).
  const sidOf = (v: View): string => v.session_id ?? v.ip_hash ?? v.created_at;
  for (const v of views) if (v.page === '#event:engaged' && kind(v) === 'visiteur') engaged.add(sidOf(v));
  for (const v of views) {
    const k = kind(v), sid = sidOf(v);
    const ev = v.page?.startsWith('#event:') ? v.page.slice(7) : null;   // évènement envoyé par le site (lib/tracker.js)
    if (!ev) (sessions[k] ?? sessions.inconnu).add(sid);
    if (k !== 'visiteur' || (engaged.size && !engaged.has(sid))) continue;
    if (ev) {
      if (/reservation_complete|import_order|lead/.test(ev)) step.sent.add(sid);
      else if (/whatsapp_click|phone_click|contact/.test(ev)) step.contact.add(sid);
      continue;
    }
    if (/^\/cars\/./.test(v.page ?? '')) step.car.add(sid);
    if (/^\/reservation/.test(v.page ?? '')) step.resa.add(sid);
    pageCount++;
    bump(pages, (v.page ?? '/').split('?')[0] || '/');
    if (v.page && /[?&]ref=/.test(v.page)) mails.add(sid);
    if (seen.has(sid)) continue;   // pays et provenance : une fois par visiteur, sur sa 1re page
    seen.add(sid);
    if (v.country) bump(countries, v.country);
    bump(sources, sourceOf(v.referrer, v.page));
  }
  const passive = engaged.size ? [...sessions.visiteur].filter(sid => !engaged.has(sid)).length : 0;
  return {
    passive,
    visitors: sessions.visiteur.size - passive, pages: pageCount, fromMails: mails.size,
    us: sessions.nous.size, robots: sessions.robot.size, unknown: sessions.inconnu.size,
    topPages: top(pages, 5), countries: top(countries, 4), sources: top(sources, 4),
    funnel: { car: step.car.size, resa: step.resa.size, sent: step.sent.size, contact: step.contact.size },
  };
}

/** 30/12 : le site n'a jamais envoyé d'évènement « demande » → « 0 demande envoyée » affiché à tort. On compte les vraies demandes reçues en base. */
export async function siteRequests(days: number): Promise<number> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const n = await Promise.all(['client_leads', 'dossiers', 'import_orders', 'bookings'].map(async t => {
    const q = supabase.from(t).select('id', { count: 'exact', head: true }).gte('created_at', since);
    return (await (t === 'bookings' ? q.or('status.eq.PENDING,rented_by.is.null') : q)).count ?? 0;   // une réservation créée à la main n'est pas une demande du site
  }));
  return n.reduce((x, y) => x + y, 0);
}

/** Total des vrais visiteurs sur `days` jours (même tri que le bilan de 21h). */
export async function periodTraffic(days: number): Promise<{ visitors: number; google: number; car: number; contact: number; sent: number }> {
  const out = { visitors: 0, google: 0, car: 0, contact: 0, sent: 0 };
  for (let i = 0; i < days; i += 7) {   // par paquets de 7 jours : ni trop lent, ni 28 lectures d'un coup
    const w = await Promise.all(Array.from({ length: Math.min(7, days - i) }, (_, k) => dayTraffic(-(i + k))));
    for (const t of w) { out.visitors += t.visitors; out.google += t.sources.find(([s]) => s === 'Google')?.[1] ?? 0; out.car += t.funnel.car; out.contact += t.funnel.contact; out.sent += t.funnel.sent; }
  }
  out.sent = Math.max(out.sent, await siteRequests(days).catch(() => 0));
  return out;
}

const list = (a: Array<[string, number]>) => a.map(([k, n]) => `${k} ${n}`).join(', ');

/** Texte du bilan (utilisé par le message de 21h, le brief du matin et l'outil stats du site). */
export function formatTraffic(t: DayTraffic, label: string): string {
  const lines = [
    `🌐 Site fikconciergerie.com — ${label}`,
    `👤 Vrais visiteurs : ${t.visitors}${t.visitors ? ` (${t.pages} pages vues)` : ''}${t.fromMails ? `, dont ${t.fromMails} venu${t.fromMails > 1 ? 's' : ''} d'un mail de démarchage` : ''}`,
    `🏠 Nous (toi, l'équipe, Dzaryx) : ${t.us}`,
    `🤖 Robots (Google, aperçus de liens…) : ${t.robots}${t.passive ? ` + ${t.passive} visite${t.passive > 1 ? 's' : ''} sans aucun geste (ni défilement ni clic : robots probables)` : ''}`,
  ];
  if (t.unknown) lines.push(`❔ Avant la mise en place du tri : ${t.unknown}`);
  if (t.visitors) {
    const f = t.funnel;
    lines.push(`🛒 Parcours : ${t.visitors} visiteurs → ${f.car} ont regardé une voiture → ${f.resa} ont ouvert la réservation → ${f.sent} demande${f.sent > 1 ? 's' : ''} envoyée${f.sent > 1 ? 's' : ''}` +
      (f.contact ? ` · ${f.contact} t'ont contacté (WhatsApp/tél.)` : ''));
    if (f.resa >= 2 && !f.sent) lines.push(`  ⚠️ ${f.resa} ont ouvert la réservation sans l'envoyer : le formulaire bloque peut-être (prix, champs, confiance ?)`);
  }
  if (t.topPages.length) lines.push(`📄 Pages les plus vues : ${list(t.topPages)}`);
  if (t.sources.length) lines.push(`🔗 Arrivés par : ${list(t.sources)}`);
  if (t.countries.length) lines.push(`📍 Pays : ${list(t.countries)}`);
  return lines.join('\n');
}

/** Ligne courte pour le brief du matin. */
export function trafficBriefLine(t: DayTraffic): string {
  return `${t.visitors} vrais visiteurs (${t.pages} pages vues${t.fromMails ? `, ${t.fromMails} via les mails de démarchage` : ''}) ; ` +
    `sans compter nous (${t.us}) ni les robots (${t.robots})${t.unknown ? ` ; ${t.unknown} visites d'avant le tri (on ne sait pas qui)` : ''}${t.topPages.length ? ` ; pages : ${list(t.topPages.slice(0, 3))}` : ''}`;
}

/** 21h : bilan du jour sur Telegram + app. */
export async function jobSiteTraffic(): Promise<void> {
  const { gscSection } = await import('./search-console.js');
  const text = formatTraffic(await dayTraffic(0), "aujourd'hui") + await gscSection().catch(() => '');
  const etude = await import('../marketing/etude-jour.js').then(m => m.etudeText(false)).catch(e => { console.warn('[etude]', e); return ''; });   // 02/01/2027 : l'étude d'hier, dans le même message
  await queueTelegramMessage(etude ? `${text}\n\n${etude}` : text, undefined, 'kouider', undefined, true);   // le bilan de 21h part à 21h, pas dans le point
  emitProactive(text, 'info', undefined, 'kouider', undefined, true);
}
