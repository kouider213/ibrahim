/**
 * Notifications de l'associé (18/12/2026). Kouider : « il faut qu'il reçoive des notifs pour tout ce qu'il peut gérer,
 * comme moi avec Telegram, mais lui via l'app » + « pas de truc privé ».
 *
 * Principe : on ne recopie JAMAIS un message de Kouider. Ce module relit, DANS LE CONTEXTE DE L'ASSOCIÉ (runAsAssociate),
 * exactement ce que ses pages lui montrent, et le prévient de ce qui a changé. Ce qu'il ne peut pas ouvrir ne peut donc
 * pas arriver en notification. Dernier filtre avant l'envoi : clean().
 */
import { kvJson, kvPut } from './ai-util.js';
import { supabase, associateFilterReady, mentionsHiddenCar } from './supabase.js';
import { assocInFik, assocFikOff, runAsAssociate } from '../auth/associate.js';
import { sectionOpen } from '../auth/assoc-scope.js';
import { assocConfigReady } from '../auth/associate-config.js';
import { isPersonal, isPrivate, seenByAssociate } from './team-fik.js';

export const KINDS = { demandes: 'Demandes clients', locations: 'Locations et paiements', agenda: 'Agenda et tâches', pubs: 'Pubs TikTok et avis', affaires: 'Achat-revente et démarchage', equipe: 'Messages de Kouider', rappels: 'Mes rappels', resume: 'Résumé matin et soir' } as const;
export type Kind = keyof typeof KINDS;
export interface Notif { id: string; at: string; kind: Kind; title: string; body: string; page: string; read?: boolean }
interface State { at: number; ready: string[]; seen: Record<string, string>; said: Record<string, number> }
const K = { list: 'assoc:notifs', state: 'assoc:notifs:state', prefs: 'assoc:notifs:prefs' };
const H = 3_600_000;
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const s = (n: number) => (n > 1 ? 's' : '');

let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

// ── Lecture / réglages (app) ─────────────────────────────────────────────────
export async function notifPrefs(): Promise<Record<Kind, boolean>> {
  const p = await kvJson<Partial<Record<Kind, boolean>>>(K.prefs, {});
  return Object.fromEntries(Object.keys(KINDS).map(k => [k, p[k as Kind] !== false])) as Record<Kind, boolean>;
}
export async function setNotifPrefs(b: Record<string, unknown>): Promise<Record<Kind, boolean>> {
  const p = await notifPrefs();
  for (const k of Object.keys(KINDS) as Kind[]) if (typeof b[k] === 'boolean') p[k] = b[k] as boolean;
  await kvPut(K.prefs, p); return p;
}
export async function notifView() {
  const items = await kvJson<Notif[]>(K.list, []);
  return { items, unread: items.filter(n => !n.read).length, prefs: await notifPrefs(), kinds: KINDS };
}
export const markNotifsRead = (id?: string): Promise<void> => serial(async () => {
  await kvPut(K.list, (await kvJson<Notif[]>(K.list, [])).map(n => (!id || n.id === id ? { ...n, read: true } : n)));
});

// ── Envoi ────────────────────────────────────────────────────────────────────
/** Rien de privé ne sort, même si une source se trompait. Un message d'équipe écrit par Kouider pour lui passe tel quel (sauf snus). */
const clean = (n: Pick<Notif, 'kind' | 'title' | 'body'>): boolean => {
  const t = `${n.title} ${n.body}`;
  if (n.kind === 'rappels') return true;   // ses propres mots
  return n.kind === 'equipe' ? !isPrivate(t) : n.kind === 'demandes' ? !isPrivate(t) && !mentionsHiddenCar(t) : !isPersonal(t) && !mentionsHiddenCar(t);
};
type New = Omit<Notif, 'id' | 'at'>;
async function deliver(list: New[]): Promise<number> {
  const ok = list.filter(clean); if (!ok.length) return 0;
  const items = ok.map(n => ({ ...n, id: uid(), at: new Date().toISOString() }));
  await kvPut(K.list, [...items.slice().reverse(), ...(await kvJson<Notif[]>(K.list, []))].slice(0, 100));
  const prefs = await notifPrefs(), ring = items.filter(n => prefs[n.kind]);
  if (!ring.length) return items.length;
  const { pushToActor } = await import('../notifications/mobile-push.js');
  // Beaucoup d'un coup (retour de la nuit) : une seule sonnerie, tout est dans la page Notifications
  const out = ring.length <= 3 ? ring : [{ title: `${ring.length} nouveautés chez FIK`, body: ring.slice(0, 4).map(n => `• ${n.title}`).join('\n'), page: 'notifs' }];
  for (const n of out) await pushToActor(n.title, n.body, { text: n.title, type: 'info', deepLink: n.page }, 'karim',
    { name: 'Dzaryx:proactive', payload: { text: `${n.title} — ${cut(n.body, 120)}`, type: 'info', timestamp: new Date().toISOString(), targetActor: 'karim', deepLink: n.page } }, 12 * 3600);
  return items.length;
}
/** Envoi direct (message de Kouider, bouton « essayer »). */
export async function notifyAssociate(n: New): Promise<boolean> {
  await assocConfigReady; if (!assocInFik() || assocFikOff()) return false;   // 20/12 : FIK fermé pour lui
  await associateFilterReady();
  return serial(async () => (await deliver([n])) > 0);
}

// ── Ce qui a changé ──────────────────────────────────────────────────────────
export interface Snap {
  demandes?: Array<{ id: string; source: string; title: string; client_name?: string; status?: string; created_at?: string; meta?: string; fields?: Record<string, unknown> }>;
  bookings?: Array<{ id: string; client_name: string; status: string; start_date: string; end_date: string; paid: number; due: number; payment: string; created_at: string; car: string }>;
  reviews?: Array<{ id: string; client_name: string; rating: number; comment: string; created_at: string }>;
  tasks?: Array<{ id: string; text: string; due: string | null; time: string | null; done?: string; created: string }>;
  events?: Array<{ id: string; summary: string; start: string; allDay: boolean }>;
  planned?: Array<{ id: string; title: string; at: string }>; posted?: Array<{ key: string; title: string; at: string }>;
  jobs?: Array<{ id: string; title: string; status: string; updatedAt: string }>;
  deals?: Array<{ id: string; title: string; etat: string; at: string }>;
  prospects?: Array<{ id: string; company: string; status: string; replied_at: string }>;
  demos?: Array<{ slug: string; name: string; createdAt: string }>;
  siteMsgs?: Array<{ id: string; site: string; name: string; at: string }>;
}
const SRC: Record<string, string> = { whatsapp: 'WhatsApp', tiktok: 'TikTok', booking: 'Réservation site', lead: 'Demande site', dossier: 'Dossier', import: 'Importation' };
const CLOSED = /^(conclu|perdu|refusé|sans suite|cancelled|rejected|closed|done)$/i;
const ETAT: Record<string, string> = { a_voir: 'à aller voir', achetee: 'achetée', en_vente: 'mise en vente', vendue: 'vendue', laissee: 'laissée de côté' };
const ST: Record<string, string> = { CONFIRMED: 'confirmée', ACCEPTED: 'acceptée', ACTIVE: 'en cours', COMPLETED: 'terminée', REJECTED: 'refusée', CANCELLED: 'annulée' };
const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const oran = (t: number | string) => new Date(t).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`;

/** Compare avec la dernière fois. Pur : testé sans réseau. `now` = instant, `date`/`hm` = heure d'Oran. */
export function diff(snap: Snap, st: State, now: number, date: string, hm: string): New[] {
  const out: New[] = [], recent = (iso: string | undefined, h: number) => !!iso && now - Date.parse(iso) < h * H && now - Date.parse(iso) > -H;
  const changed = (k: string, v: string): 'new' | 'change' | null => { const o = st.seen[k]; st.seen[k] = v; return o === undefined ? 'new' : o !== v ? 'change' : null; };
  const once = (k: string): boolean => { if (st.said[k]) return false; st.said[k] = now; return true; };
  const first = (domain: string) => { if (st.ready.includes(domain)) return false; st.ready.push(domain); return true; };   // 1er passage : on apprend, sans tout renvoyer
  const run = <T>(domain: string, l: T[] | undefined, f: (x: T) => New | null | undefined) => {
    if (!l) return; const learn = first(domain);
    for (const x of l) { const n = f(x); if (n && !learn) out.push(n); }
  };
  run('demandes', snap.demandes, d => {
    const c = changed(`d:${d.id}`, d.created_at ?? ''), name = d.client_name || 'Client', closed = CLOSED.test(d.status ?? '');
    const last = String(d.fields?.['text'] ?? '').split('\n').filter(Boolean).pop() ?? d.title;
    if (c && !closed && recent(d.created_at, 48)) return { kind: 'demandes', title: `${SRC[d.source] ?? 'Demande'} — ${name}`, body: cut([last, d.source === 'booking' ? d.meta : ''].filter(Boolean).join(' · '), 160), page: 'leads' };
    if (!c && !closed && /^(nouveau|new|pending)$/i.test(d.status ?? '') && recent(d.created_at, 24) && now - Date.parse(d.created_at!) > H && once(`w:${d.id}:${d.created_at}`))
      return { kind: 'demandes', title: `${name} attend une réponse`, body: cut(`Depuis plus d'une heure : « ${last} »`, 160), page: 'leads' };
    return null;
  });
  run('bookings', snap.bookings, b => {
    const a = changed(`b:${b.id}`, b.status), p = changed(`p:${b.id}`, String(b.paid)), line = `${b.car} · ${day(b.start_date)} → ${day(b.end_date)}`;
    if (a === 'new') return recent(b.created_at, 48) && b.status !== 'PENDING' ? { kind: 'locations', title: `Nouvelle location — ${b.client_name}`, body: line, page: 'bookings' } : null;
    if (a === 'change') return { kind: 'locations', title: `Location ${ST[b.status] ?? 'modifiée'} — ${b.client_name}`, body: line, page: 'bookings' };
    if (p === 'change') return { kind: 'locations', title: `Paiement noté — ${b.client_name}`, body: `${eur(b.paid)} reçus${b.due > 0 ? `, reste ${eur(b.due)}` : ', tout est payé'}`, page: 'bookings' };
    return null;
  });
  run('reviews', snap.reviews, r => (changed(`r:${r.id}`, '1') && recent(r.created_at, 72) ? { kind: 'pubs', title: `Nouvel avis ${r.rating}/5 — ${r.client_name}`, body: cut(r.comment, 160), page: 'reviews' } : null));
  run('tasks', snap.tasks, t => {
    const c = changed(`t:${t.id}`, '1');
    if (t.done) return null;
    if (t.due === date && t.time && hm >= t.time && hm <= addMin(t.time, 30) && once(`tt:${t.id}:${t.due}`)) return { kind: 'agenda', title: 'Tâche FIK : c\'est l\'heure', body: t.text, page: 'aujourdhui' };
    return c ? { kind: 'agenda', title: 'Nouvelle tâche FIK', body: `${t.text}${t.due ? ` · ${day(t.due)}` : ''}`, page: 'aujourdhui' } : null;
  });
  run('events', snap.events, e => {
    const c = changed(`e:${e.id}`, e.start), left = Date.parse(e.start) - now;
    if (!e.allDay && left > 0 && left <= H && once(`e1:${e.id}:${e.start}`)) return { kind: 'agenda', title: `Dans ${Math.max(5, Math.round(left / 300_000) * 5)} min : ${cut(e.summary, 70)}`, body: oran(e.start), page: 'calendar' };
    // Agenda lu sur une fenêtre de 14 jours : un événement qui entre dans la fenêtre n'est pas un « nouveau » rendez-vous
    return c === 'change' || (c === 'new' && left < 12 * 24 * H) ? { kind: 'agenda', title: c === 'new' ? 'Nouveau rendez-vous FIK' : 'Rendez-vous déplacé', body: `${cut(e.summary, 90)} · ${e.allDay ? day(e.start) : oran(e.start)}`, page: 'calendar' } : null;
  });
  run('planned', snap.planned, p => (changed(`v:${p.id}`, p.at) ? { kind: 'pubs', title: 'Pub TikTok programmée', body: `« ${cut(p.title, 80)} » · ${oran(p.at)}`, page: 'tiktok' } : null));
  run('posted', snap.posted, p => (changed(`vp:${p.key}`, '1') && recent(p.at, 48) ? { kind: 'pubs', title: 'Pub publiée sur TikTok', body: `« ${cut(p.title, 80)} »`, page: 'tiktok' } : null));
  run('jobs', snap.jobs, j => {
    if (!/^(done|error)$/.test(j.status) || !changed(`j:${j.id}`, j.status) || !recent(j.updatedAt, 24)) return null;
    return { kind: 'pubs', title: j.status === 'done' ? 'Vidéo prête' : 'Vidéo ratée', body: `« ${cut(j.title, 80)} »${j.status === 'done' ? ' · regarde-la et publie-la dans Montage' : ' · relance-la dans Montage'}`, page: 'studio' };
  });
  run('deals', snap.deals, d => {
    const c = changed(`f:${d.id}`, d.etat);
    return c ? { kind: 'affaires', title: c === 'new' ? 'Nouvelle voiture à suivre' : `Voiture ${ETAT[d.etat] ?? 'mise à jour'}`, body: d.title, page: 'flip' } : null;
  });
  run('prospects', snap.prospects, p => (changed(`s:${p.id}`, p.replied_at) && recent(p.replied_at, 48) ? { kind: 'affaires', title: `${p.company} a répondu`, body: p.status === 'interesse' ? 'Intéressé : réponse à valider.' : p.status === 'refus' ? 'Pas intéressé.' : 'Réponse à lire.', page: 'demarchage' } : null));
  run('demos', snap.demos, d => (changed(`x:${d.slug}`, '1') && recent(d.createdAt, 24) ? { kind: 'affaires', title: 'Démo de site prête', body: `${d.name} : le lien est dans Sites clients`, page: 'sites' } : null));
  run('siteMsgs', snap.siteMsgs, m => (changed(`m:${m.id}`, '1') && recent(m.at, 48) ? { kind: 'affaires', title: `Message sur le site ${m.site}`, body: `De ${m.name}`, page: 'sites' } : null));
  return out;
}
const addMin = (hm: string, n: number) => { const [h, m] = hm.split(':').map(Number) as [number, number], t = Math.min(1439, h * 60 + m + n); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

/** 1er passage : ses pages existent déjà, mais sa liste est vide → les dernières demandes et derniers messages y sont rangés (déjà arrivés : sans sonner). */
export function backlog(snap: Snap, now: number): Notif[] {
  return (snap.demandes ?? []).filter(d => !CLOSED.test(d.status ?? '') && d.created_at && now - Date.parse(d.created_at) < 14 * 24 * H)
    .sort((a, b) => b.created_at!.localeCompare(a.created_at!)).slice(0, 25).map(d => ({
      id: uid(), at: new Date(d.created_at!).toISOString(), kind: 'demandes' as const, title: `${SRC[d.source] ?? 'Demande'} — ${d.client_name || 'Client'}`,
      body: cut(String(d.fields?.['text'] ?? '').split('\n').filter(Boolean).pop() ?? d.title, 160), page: 'leads', read: !/^(nouveau|new|pending)$/i.test(d.status ?? '') })).filter(clean);
}

/** Résumé du matin (8 h) et du soir (19 h) : seulement s'il y a quelque chose. */
export function digest(snap: Snap, date: string, which: 'matin' | 'soir'): New | null {
  const d = which === 'matin' ? date : new Date(Date.parse(`${date}T12:00:00Z`) + 24 * H).toISOString().slice(0, 10);
  const live = (snap.bookings ?? []).filter(b => /^(CONFIRMED|ACCEPTED|ACTIVE)$/.test(b.status)), l: string[] = [];
  const out = live.filter(b => b.start_date.slice(0, 10) === d), back = live.filter(b => b.end_date.slice(0, 10) === d);
  if (out.length) l.push(`${out.length} départ${s(out.length)} : ${out.map(b => `${b.client_name} (${b.car})`).join(', ')}`);
  if (back.length) l.push(`${back.length} retour${s(back.length)} : ${back.map(b => `${b.client_name} (${b.car})`).join(', ')}`);
  const ev = (snap.events ?? []).filter(e => new Date(e.start).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' }) === d);
  if (ev.length) l.push(`${ev.length} rendez-vous : ${ev.slice(0, 3).map(e => cut(e.summary, 50)).join(', ')}`);
  if (which === 'matin') {
    const late = live.filter(b => b.end_date.slice(0, 10) < date); if (late.length) l.push(`${late.length} retour${s(late.length)} en retard : ${late.map(b => b.client_name).join(', ')}`);
    const due = live.filter(b => b.due > 0 && b.start_date.slice(0, 10) <= date); if (due.length) l.push(`À encaisser : ${eur(due.reduce((a, b) => a + b.due, 0))}`);
    const tk = (snap.tasks ?? []).filter(t => !t.done && t.due && t.due <= date); if (tk.length) l.push(`${tk.length} tâche${s(tk.length)} FIK`);
    const w = (snap.demandes ?? []).filter(x => /^(nouveau|new|pending)$/i.test(x.status ?? '')); if (w.length) l.push(`${w.length} demande${s(w.length)} sans réponse`);
  }
  return l.length ? { kind: 'resume', title: which === 'matin' ? 'Ta journée FIK' : 'Demain chez FIK', body: l.join('\n'), page: 'aujourdhui' } : null;
}

// ── Lecture des pages de l'associé (contexte associé : anciens chiffres, voitures et tâches privées déjà retirés) ──
let calAt = 0, calCache: Snap['events'];
async function read(): Promise<Snap> {
  const safe = async <T>(name: string, f: () => Promise<T>): Promise<T | undefined> => { try { return await f(); } catch (e) { console.warn(`[assoc-notifs] ${name}:`, e instanceof Error ? e.message : e); return undefined; } };
  const rows = async <T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => { const { data, error } = await q; if (error) throw new Error(error.message); return (data ?? []) as T[]; };
  const weekAgo = new Date(Date.now() - 7 * 24 * H).toISOString();
  const [demandes, bookings, reviews, tasks, events, pubs, jobs, deals, prospects, demos, siteMsgs] = await Promise.all([
    safe('demandes', async () => (await import('../api/routes/demandes.js')).collectDemandes()),
    safe('bookings', async () => (await rows<Record<string, unknown> & { cars?: { name?: string } }>(supabase.from('bookings')
      .select('id, client_name, status, start_date, end_date, final_price, paid_amount, payment_status, created_at, cars(name)').order('start_date', { ascending: false }).limit(150)))
      .map(b => { const total = Number(b['final_price'] ?? 0), full = /^paid$/i.test(String(b['payment_status'] ?? '')), paid = full ? total : Number(b['paid_amount'] ?? 0);
        return { id: String(b['id']), client_name: String(b['client_name'] ?? 'Client'), status: String(b['status'] ?? '').toUpperCase(), start_date: String(b['start_date']), end_date: String(b['end_date']), paid, due: full ? 0 : Math.max(0, total - paid), payment: String(b['payment_status'] ?? ''), created_at: String(b['created_at']), car: b.cars?.name ?? 'Voiture' }; })),
    safe('reviews', () => rows<NonNullable<Snap['reviews']>[number]>(supabase.from('reviews').select('id, client_name, rating, comment, created_at').gte('created_at', weekAgo).limit(50))),
    !sectionOpen('taches') ? Promise.resolve(undefined) : safe('tasks', async () => { const t = await (await import('./taches.js')).tachesFik(); return [...t.late, ...t.today, ...t.upcoming, ...t.nodate, ...t.done] as unknown as NonNullable<Snap['tasks']>; }),
    !sectionOpen('agenda') ? Promise.resolve(undefined) : Date.now() - calAt < 10 * 60_000 ? Promise.resolve(calCache) : safe('events', async () => {
      const end = Date.now() + 14 * 24 * H, l = await (await import('./google-calendar.js')).listUpcomingEvents(500);
      calCache = l.filter(e => e.id && seenByAssociate(e)).map(e => ({ id: String(e.id), summary: String(e.summary ?? ''), start: String(e.start?.dateTime ?? `${(e.start as { date?: string } | undefined)?.date}T08:00:00+01:00`), allDay: !e.start?.dateTime })).filter(e => Date.parse(e.start) < end);
      calAt = l.length ? Date.now() : 0; return l.length ? calCache : undefined;   // agenda vide = lecture ratée, jamais « tout est nouveau » ensuite
    }),
    safe('pubs', async () => (await import('../marketing/tiktok-pub.js')).plannedPubsList()),
    safe('jobs', async () => (await (await import('../marketing/video-studio.js')).listStudioJobs()).jobs),
    safe('deals', async () => (await (await import('./flip.js')).flipDeals()).map(d => ({ id: d.id, title: d.title, etat: d.etat, at: d.at }))),
    safe('prospects', () => rows<NonNullable<Snap['prospects']>[number]>(supabase.from('prospects').select('id, company, status, replied_at').gte('replied_at', weekAgo).limit(50))),
    safe('demos', async () => !sectionOpen('sites') ? [] : kvJson<NonNullable<Snap['demos']>>('demo:sites', [])),
    safe('siteMsgs', async () => {
      if (!sectionOpen('sites')) return [];
      const sites = await kvJson<Array<{ id: string; name: string }>>('fik:sites', []), { listMessages } = await import('./client-sites.js');
      return (await Promise.all(sites.map(async x => (await listMessages(x.id)).slice(0, 10).map(m => ({ id: m.id, site: x.name, name: m.name, at: m.at }))))).flat();
    }),
  ]);
  return { demandes, bookings, reviews, tasks, events, jobs, deals, prospects, demos, siteMsgs,
    planned: pubs?.planned.map(p => ({ id: p.id, title: p.title, at: p.at })), posted: pubs?.posted.map(p => ({ key: p.id ?? `${p.at}`, title: p.title ?? 'Pub FIK', at: p.at })) };
}

const clock = (now = Date.now()) => ({ date: new Date(now).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' }), hm: new Date(now).toLocaleTimeString('fr-FR', { timeZone: 'Africa/Algiers', hour: '2-digit', minute: '2-digit' }) });
async function tickNow(): Promise<string> {
  await assocConfigReady; if (!assocInFik()) return 'associé éteint';
  const now = Date.now(), { date, hm } = clock(now);
  await associateFilterReady();
  const mine = await (await import('./assoc-own.js')).dueReminders(now).catch(() => [] as string[]);
  if (mine.length) await deliver(mine.map(t => ({ kind: 'rappels' as const, title: 'Rappel', body: t, page: 'notifs' })));
  if (hm < '07:00' || hm >= '23:00') return 'nuit : tout sort au matin';   // sauf ses rappels, ci-dessus
  let st = await kvJson<State | null>(K.state, null);
  if (!st || now - st.at > 24 * H) st = { at: now, ready: [], seen: {}, said: {} };   // 1re fois, ou associé resté éteint : on repart de maintenant
  const snap = await runAsAssociate(() => read()), newcomer = !!snap.demandes && !st.ready.includes('demandes');
  if (newcomer && !(await kvJson<Notif[]>(K.list, [])).some(n => n.kind === 'demandes')) await kvPut(K.list, [...(await kvJson<Notif[]>(K.list, [])), ...backlog(snap, now)].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100));
  const list = diff(snap, st, now, date, hm);
  const full = !!snap.bookings && !!snap.demandes;   // résumé seulement si les pages ont vraiment été lues
  for (const [which, at] of [['matin', '08:00'], ['soir', '19:00']] as const) if (full && hm >= at && hm < addMin(at, 120) && !st.said[`${which}:${date}`]) {
    st.said[`${which}:${date}`] = now; const g = digest(snap, date, which); if (g) list.push(g);
  }
  st.at = now;
  for (const [k, t] of Object.entries(st.said)) if (now - t > 4 * 24 * H) delete st.said[k];
  const keys = Object.keys(st.seen); if (keys.length > 2500) for (const k of keys.slice(0, keys.length - 2500)) delete st.seen[k];
  await kvPut(K.state, st);   // avant l'envoi : jamais deux fois la même notification
  const n = await deliver(list);
  return `${n} notification(s)`;
}
export const jobAssocNotifs = (): Promise<string> => serial(tickNow);
/** Quelque chose vient d'arriver (message client, réservation) : on regarde dans 4 s au lieu d'attendre le prochain passage. */
let soon: NodeJS.Timeout | null = null;
export function assocSoon(): void {
  if (soon || !assocInFik()) return;
  soon = setTimeout(() => { soon = null; void jobAssocNotifs().catch(e => console.error('[assoc-notifs]', e instanceof Error ? e.message : e)); }, 4000);
  soon.unref?.();
}
