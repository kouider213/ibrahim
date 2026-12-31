/**
 * EN CHIFFRES (30/12/2026) — Kouider : « améliore Ma pub et les leads, que j'aie un maximum d'infos, et pas que pour les leads, pour tout ».
 * Un bloc commun par page : quelques chiffres, des barres, et « À savoir » (ce qu'il n'aurait pas pensé à regarder).
 * Rien d'inventé : tout est compté sur les vraies données. Peu de données = on le dit, jamais de pourcentage sur 3 clients.
 * Compte de Kouider seulement (les chiffres de FIK sont à lui seul).
 */
import { supabase } from './supabase.js';
import { kvJson } from './ai-util.js';
import { clientAge, dateState } from './client-signals.js';
import { rentalDays } from './finance.js';

export interface Tile { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' | 'bad' }
export interface Bars { title: string; note?: string; unit?: string; rows: Array<{ label: string; n: number; sub?: string }> }
export interface PubLine { id: string; title: string; at: string; plays: number; likes: number; saves: number; shares: number; comments: number; ratio: number; sec: number; topic: string; lesson: string; leads: number | null; week?: number }
export interface Insights { tiles: Tile[]; bars: Bars[]; notes: string[]; pubs?: PubLine[]; since?: string }

const DAY = 86_400_000;
const nf = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/\u202f/g, ' ');
const pl = (n: number, w: string) => `${nf(n)} ${w}${Math.abs(n) >= 2 ? 's' : ''}`;
const oran = (iso: string | number, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', ...o });
export const median = (l: number[]): number => { const s = l.filter(Number.isFinite).sort((a, b) => a - b), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
export function tally(list: Array<string | null | undefined>, max = 6): Bars['rows'] {
  const m = new Map<string, number>(); for (const x of list) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).slice(0, max).map(([label, n]) => ({ label, n }));
}
const CC: Array<[RegExp, string]> = [[/^(33|0033)/, 'France'], [/^(213|00213)/, 'Algérie'], [/^(32|0032)/, 'Belgique'], [/^(34|0034)/, 'Espagne'], [/^(41|0041)/, 'Suisse'], [/^(44|0044)/, 'Royaume-Uni'], [/^(49|0049)/, 'Allemagne'], [/^(39|0039)/, 'Italie'], [/^(31|0031)/, 'Pays-Bas'], [/^(352|00352)/, 'Luxembourg'], [/^(1|001)\d{10}$/, 'Canada / USA'], [/^(212|00212)/, 'Maroc'], [/^(216|00216)/, 'Tunisie'], [/^(971|00971)/, 'Émirats']];
/** Pays d'après l'indicatif. '' si le numéro n'en a pas (jamais deviné, sauf 05/06/07 + 8 chiffres écrits « 0… » qui existent en France ET en Algérie → vide). */
export function countryOfPhone(p?: string | null): string { const d = String(p ?? '').replace(/\D/g, ''); return d.length < 9 ? '' : CC.find(([r]) => r.test(d))?.[1] ?? ''; }

const TOPICS: Array<[string, RegExp]> = [
  ['Le prix', /prix|tarif|combien|ch[7h]al|شحال|بشحال|price|cu[áa]nto|\bdevis\b/i], ['La caution', /caution|garantie|d[ée]p[ôo]t|ضمان|deposit/i], ['L’aéroport', /a[ée]roport|airport|\bvol\b|atterri|مطار/i],
  ['Une disponibilité', /dispo|libre|kayen|كاين|متوفر|available/i], ['Un logement', /appart|logement|villa|studio|maison|chambre|شقة|دار للكراء/i], ['Importer une voiture', /import/i], ['Acheter', /achat|acheter|\bvente\b|à vendre|للبيع/i],
  ['7 à 9 places', /\b[789]\s*places|familiale|van|trafic|minibus/i], ['Boîte automatique', /automatique|\bauto\b|أوتوماتيك/i], ['Avec chauffeur', /chauffeur/i],
];
export const topicsOf = (t: string): string[] => TOPICS.filter(([, r]) => r.test(t)).map(([n]) => n);
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const BRAND = new Set(['renault', 'dacia', 'peugeot', 'citroen', 'fiat', 'volkswagen', 'vw', 'hyundai', 'kia', 'seat', 'skoda', 'opel', 'ford', 'toyota', 'nouvelle', 'nouveau']);
/** « Clio 5 Alpine » et « Clio campus » → « Clio » ; « Fiat 500 X » → « 500 ». */
export function carFamily(name: string): string { const w = name.split(/[^\p{L}\p{N}]+/u).filter(x => x && !BRAND.has(flat(x))), m = w[0] ?? name; return /^[a-z]\w*\d/.test(m) ? m : m.replace(/^./, c => c.toUpperCase()); }
/** Modèles de la flotte cités dans un texte, une fois par modèle (jamais « Clio » comptée cinq fois). */
export function carsIn(text: string, names: string[]): string[] {
  const t = ` ${flat(text).replace(/\d+\s*(?:€|euros?|da)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ')} `;
  return [...new Set(names.map(carFamily))].filter(f => t.includes(` ${flat(f)} `) || (/^\d+$/.test(f) && t.includes(` ${f}x `)));
}
const pubTopic = (t: string) => /import|douane|port d|ramener|ramène|moins de 3/i.test(t) ? 'Importation' : /appart|bien[^ v]|ton bien|gestion|propri[ée]taire|loin de ton/i.test(t) ? 'Gestion de biens' : /location|louer|a[ée]roport|caution|voiture|500x|duster|clio|places/i.test(t) ? 'Location' : 'FIK en général';
export { pubTopic };

type Dem = { id: string; source: string; title: string; status?: string; created_at?: string; client_name?: string; client_phone?: string; lang?: string; kind?: string; fields?: Record<string, unknown> };
const first = (d: Dem) => String(d.fields?.['first_at'] ?? d.created_at ?? '');
const textOf = (d: Dem) => `${d.title} ${String(d.fields?.['text'] ?? '')}`;
const WON = /^(conclu|DELIVERED|FINALIZED|COMPLETED|won)$/i, LOST = /^(perdu|sans suite|lost|CANCELLED|REJECTED|DECLINED)$/i, AGE = /^refus[ée]e?$/i;
const SRC: Record<string, string> = { lead: 'Site', booking: 'Réservation du site', dossier: 'Dossier', import: 'Importation', whatsapp: 'WhatsApp', tiktok: 'TikTok' };
const carNames = async () => ((await supabase.from('cars').select('name')).data ?? []).map(c => String((c as { name?: string }).name ?? '')).filter(Boolean);
const slot = (h: number) => h < 7 ? 'Nuit (0 h – 7 h)' : h < 12 ? 'Matin (7 h – 12 h)' : h < 18 ? 'Après-midi (12 h – 18 h)' : 'Soir (18 h – minuit)';

export async function demandesInsights(): Promise<Insights> {
  const all = (await (await import('../api/routes/demandes.js')).collectDemandes()) as Dem[], now = Date.now(), names = await carNames();
  const age = (d: Dem) => now - Date.parse(first(d)), l90 = all.filter(d => age(d) < 90 * DAY), l30 = l90.filter(d => age(d) < 30 * DAY), prev = l90.filter(d => age(d) >= 30 * DAY && age(d) < 60 * DAY);
  const isNew = (d: Dem) => /^(new|nouveau|PENDING)$/i.test(d.status ?? ''), todo = all.filter(isNew), won = l90.filter(d => WON.test(d.status ?? '')), young = l90.filter(d => AGE.test(d.status ?? '')), lost = l90.filter(d => LOST.test(d.status ?? ''));
  const topics = l90.flatMap(d => topicsOf(textOf(d))), cars = l90.flatMap(d => carsIn(textOf(d), names)), notes: string[] = [];
  const oldest = todo.map(d => Date.parse(d.created_at ?? '')).filter(Number.isFinite).sort((a, b) => a - b)[0];
  if (oldest && now - oldest > DAY) notes.push(`La plus ancienne demande sans réponse attend depuis ${pl(Math.floor((now - oldest) / DAY), 'jour')}.`);
  if (young.length >= 3) notes.push(`${nf(young.length)} demandes refusées pour l’âge en 90 jours : autant de temps perdu si l’âge minimum n’est pas dit dès la pub.`);
  const silent = lost.filter(d => d.status === 'sans suite'); if (silent.length >= 5) notes.push(`${nf(silent.length)} personnes ont écrit puis n’ont plus donné de nouvelles. C’est là que tu perds le plus de monde, bien plus que sur un vrai « non ».`);
  const noDate = l90.filter(d => ['whatsapp', 'tiktok'].includes(d.source) && dateState(textOf(d)) === 'none').length, chat = l90.filter(d => ['whatsapp', 'tiktok'].includes(d.source)).length;
  if (chat >= 8 && noDate / chat > 0.5) notes.push(`${nf(noDate)} messages sur ${nf(chat)} ne donnent aucune date : c’est la première question à poser.`);
  const twice = new Map<string, Set<string>>(); for (const d of l90) { const k = String(d.client_phone ?? '').replace(/\D/g, '').slice(-9); if (k.length === 9) (twice.get(k) ?? twice.set(k, new Set()).get(k)!).add(d.source); }
  const multi = [...twice.values()].filter(s => s.size > 1).length; if (multi) notes.push(`${pl(multi, 'client')} ${multi > 1 ? 'ont' : 'a'} écrit par plusieurs canaux : regarde la fiche avant de répondre deux fois.`);
  const slots = tally(l90.filter(d => first(d)).map(d => slot(Number(oran(first(d), { hour: '2-digit', hour12: false }).replace(/\D/g, '')) % 24)));
  return {
    since: '90 derniers jours',
    tiles: [
      { label: 'À traiter', value: nf(todo.length), sub: todo.length ? 'nouvelles' : 'tout est répondu', tone: todo.length ? 'warn' : 'ok' },
      { label: 'Reçues en 30 j', value: nf(l30.length), sub: `${nf(prev.length)} le mois d’avant` },
      { label: 'Conclues', value: nf(won.length), sub: `sur ${nf(l90.length)} en 90 j` },
    ],
    bars: [
      { title: 'D’où elles viennent', rows: tally(l90.map(d => SRC[d.source] ?? d.source)) },
      { title: 'Comment elles finissent', rows: [{ label: 'En cours', n: l90.length - won.length - young.length - lost.length }, { label: 'Conclues', n: won.length }, { label: 'Sans nouvelles', n: silent.length }, { label: 'Refus pour l’âge', n: young.length }, { label: 'Perdues ou annulées', n: lost.length - silent.length }].filter(r => r.n) },
      { title: 'Ce qu’ils demandent', note: 'Un message peut parler de plusieurs choses.', rows: tally(topics, 7) }, { title: 'Voitures citées', rows: tally(cars) },
      { title: 'Quand ils écrivent', note: 'Heure d’Oran.', rows: slots }, { title: 'D’où ils appellent', note: 'D’après l’indicatif du numéro, quand il y en a un.', rows: tally(l90.map(d => countryOfPhone(d.client_phone))) },
    ].filter(b => b.rows.length > (b.title.startsWith('Voitures') ? 0 : 1)), notes,
  };
}

interface Res { id: string; title: string; at: string; caption?: string; duration?: number; plays: number; likes: number; comments: number; shares: number; saves: number; ratio: number; lesson: string; d7?: number }
/** Demandes arrivées dans les 48 h après une pub. null tant que les 48 h ne sont pas passées. */
export function leadsAfter(at: string, firsts: number[], now = Date.now()): number | null { const t = Date.parse(at); return now - t < 2 * DAY ? null : firsts.filter(x => x >= t && x < t + 2 * DAY).length; }
export async function pubInsights(): Promise<Insights> {
  const [res, cal, g, dem] = await Promise.all([
    kvJson<Res[]>('tt:pub:results', []), import('../marketing/tiktok-pub.js').then(m => m.plannedPubsList()), import('../marketing/tiktok-growth.js').then(m => m.getGrowth()).catch(() => null),
    import('../api/routes/demandes.js').then(m => m.collectDemandes()).then(l => (l as Dem[]).map(d => Date.parse(first(d))).filter(Number.isFinite)).catch(() => [] as number[]),
  ]);
  const now = Date.now(), pubs: PubLine[] = [...res].sort((a, b) => b.at.localeCompare(a.at)).map(r => ({ id: r.id, title: r.title, at: r.at, plays: r.plays, likes: r.likes, saves: r.saves, shares: r.shares, comments: r.comments, ratio: r.ratio, sec: Math.round((r.duration ?? 0) / 1000), topic: pubTopic(`${r.title} ${r.caption ?? ''}`), lesson: r.lesson, leads: leadsAfter(r.at, dem, now), ...(r.d7 ? { week: r.d7 } : {}) }));
  const m30 = pubs.filter(p => now - Date.parse(p.at) < 30 * DAY), posted30 = cal.posted.filter(p => now - Date.parse(p.at) < 30 * DAY).length, last = cal.posted[0]?.at, next = cal.planned[0], notes: string[] = [];
  const group = (key: (p: PubLine) => string) => { const m = new Map<string, number[]>(); for (const p of pubs) { const k = key(p); if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(p.plays); } return [...m].filter(([, l]) => l.length >= 2).map(([label, l]) => ({ label, n: Math.round(median(l)), sub: pl(l.length, 'pub') })).sort((a, b) => b.n - a.n); };
  const best = [...pubs].sort((a, b) => b.plays - a.plays)[0], saves = m30.reduce((s, p) => s + p.saves, 0), plays = m30.reduce((s, p) => s + p.plays, 0), com = m30.reduce((s, p) => s + p.comments, 0);
  const r10 = pubs.slice(0, 10).map(p => p.plays), flatNow = r10.length >= 6 && Math.max(...r10) < Math.min(...r10) * 1.6;
  if (flatNow) notes.push(`Tes 10 dernières pubs font toutes à peu près pareil (de ${nf(Math.min(...r10))} à ${nf(Math.max(...r10))} vues). Le sujet, la durée et le jour n’y changent presque rien pour l’instant : c’est la première seconde qu’il faut changer pour de bon.`);
  if (best && pubs.length >= 3) notes.push(`Ta meilleure pub mesurée : « ${best.title} », ${nf(best.plays)} vues le lendemain.`);
  if (m30.length >= 3 && plays) notes.push(saves + com === 0 ? `Personne n’a enregistré ni commenté tes ${m30.length} dernières pubs. Une vue sans geste ramène rarement un client : termine par une vraie question.` : `Sur ${nf(plays)} vues, ${pl(saves, 'enregistrement')} et ${pl(com, 'commentaire')}. Un enregistrement, c’est quelqu’un qui prépare son voyage.`);
  const styles = await import('../marketing/pub-styles.js').then(m => m.stylesText([...res].sort((a, b) => b.at.localeCompare(a.at)))).catch(() => ''); if (styles && !flatNow) notes.push(styles);
  const withLeads = pubs.filter(p => p.leads !== null), top = [...withLeads].sort((a, b) => b.leads! - a.leads!)[0];
  if (top?.leads) notes.push(`Le plus de demandes dans les 48 h : après « ${top.title} » (${nf(top.leads)}). Elles peuvent aussi venir d’ailleurs.`);
  if (last && now - Date.parse(last) > 3 * DAY) notes.push(`Rien de publié depuis ${pl(Math.floor((now - Date.parse(last)) / DAY), 'jour')}.`);
  const gaps: string[] = []; for (let i = 0; i < 7; i++) { const k = oran(now + i * DAY, { year: 'numeric', month: '2-digit', day: '2-digit' }); if (![...cal.planned, ...cal.posted].some(p => oran(p.at, { year: 'numeric', month: '2-digit', day: '2-digit' }) === k)) gaps.push(oran(now + i * DAY, { weekday: 'long' })); }
  if (gaps.length) notes.push(gaps.length === 7 ? 'Aucune pub prévue pour les 7 prochains jours.' : `Sans pub cette semaine : ${gaps.join(', ')}.`);
  notes.push('Tes anciennes vidéos à plus de 40 000 vues avaient de la publicité payée derrière. Ici on ne compare que tes pubs récentes entre elles, au même âge.');
  const share = [...String(g?.traffic ?? '').matchAll(/(Pour toi|Recherche|Profil personnel|Suivi\(e\)s)\s+([\d.,]+)\s*%/g)].map(m => ({ label: m[1] === 'Profil personnel' ? 'Ton profil' : m[1] === 'Suivi(e)s' ? 'Tes abonnés' : m[1]!, n: Math.round(Number(m[2]!.replace(',', '.'))) })).filter(r => r.n > 0);
  const part = (re: RegExp, map: (x: string) => string = x => x) => { const s = String(g?.audience ?? '').match(re)?.[1]; return s ? [...s.matchAll(/([^\s,:·][^,:·]*?)\s+(\d+)\s*%/g)].map(m => ({ label: map(m[1]!.trim()), n: Number(m[2]) })).filter(r => r.n > 0) : []; };
  const NAMES: Record<string, string> = { FR: 'France', DZ: 'Algérie', BE: 'Belgique', ES: 'Espagne', CH: 'Suisse', CA: 'Canada', DE: 'Allemagne', GB: 'Royaume-Uni' };
  return {
    since: pubs.length ? `${pl(pubs.length, 'pub')} mesurée${pubs.length > 1 ? 's' : ''}, vues au lendemain` : 'Aucune pub mesurée pour l’instant', pubs,
    tiles: [
      { label: 'Publiées en 30 j', value: nf(posted30), sub: last ? `dernière : ${oran(last, { day: 'numeric', month: 'short' })}` : undefined },
      { label: 'Vues par pub', value: m30.length ? nf(median(m30.map(p => p.plays))) : '—', sub: 'en général, le lendemain' },
      { label: 'Abonnés', value: g?.followers ? nf(g.followers) : '—', sub: g?.followers7 != null ? `${g.followers7 >= 0 ? '+' : ''}${nf(g.followers7)} en 7 j` : undefined, ...(g?.followers7 ? { tone: g.followers7 > 0 ? 'ok' as const : 'bad' as const } : {}) },
      { label: 'Prochaine', value: next ? oran(next.at, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'aucune', sub: next?.title.slice(0, 40), ...(next ? {} : { tone: 'warn' as const }) },
      { label: 'Déjà programmées', value: nf(cal.planned.length), sub: cal.planned.length ? `jusqu’au ${oran(cal.planned.at(-1)!.at, { day: 'numeric', month: 'short' })}` : undefined },
      { label: 'Prêtes, sans date', value: nf(cal.ready?.length ?? 0) },
    ],
    bars: [
      { title: 'Vues selon le sujet', note: 'Vues habituelles d’une pub de ce sujet, le lendemain.', rows: group(p => p.topic) },
      { title: 'Vues selon la durée', rows: group(p => !p.sec ? '' : p.sec <= 12 ? '12 s ou moins' : p.sec <= 18 ? '13 à 18 s' : 'Plus de 18 s') },
      { title: 'Vues selon le jour', rows: group(p => oran(p.at, { weekday: 'long' })) },
      { title: 'Comment ils te trouvent', unit: '%', note: '« Recherche » : ils ont tapé des mots comme « location voiture oran ».', rows: share },
      { title: 'Où ils sont', unit: '%', rows: part(/Pays\s*:\s*([^·]+)/, x => NAMES[x] ?? x) }, { title: 'Leur âge', unit: '%', rows: part(/Âges\s*:\s*([^·]+)/, x => `${x} ans`) },
      { title: 'Ce qu’ils tapent pour te trouver', note: 'À remettre mot pour mot dans la légende.', rows: (g?.searches ?? []).slice(0, 6).map((label, i) => ({ label, n: 0, sub: `${i + 1}` })) },
    ].filter(b => b.rows.length > 1), notes,
  };
}

type Bk = { car_id: string | null; client_name: string | null; client_phone: string | null; start_date: string; end_date: string; nb_days: number | null; final_price: number | null; profit_kouider: number | null; status: string; created_at: string; notes: string | null; rented_by: string | null; passport_expiry: string | null; cars?: { name?: string } | null };
const bookings = async (): Promise<Bk[]> => ((await supabase.from('bookings').select('car_id, client_name, client_phone, start_date, end_date, nb_days, final_price, profit_kouider, status, created_at, notes, rented_by, passport_expiry, cars(name)').order('start_date', { ascending: false }).limit(500)).data ?? []) as unknown as Bk[];
const real = (b: Bk) => /^(CONFIRMED|ACCEPTED|ACTIVE|COMPLETED)$/i.test(b.status);
const daysOf = (b: Bk) => rentalDays(b.start_date, b.end_date, b.nb_days);
const few = (n: number) => n < 20 ? `Calculé sur ${pl(n, 'location')} seulement : une tendance, pas une règle.` : '';

export async function bookingsInsights(): Promise<Insights> {
  const all = await bookings(), l = all.filter(real), notes: string[] = []; if (!l.length) return { tiles: [], bars: [], notes: ['Aucune location enregistrée pour l’instant.'] };
  const days = l.map(daysOf), total = l.reduce((s, b) => s + (Number(b.final_price) || 0), 0), mine = l.filter(b => b.profit_kouider != null), margin = mine.reduce((s, b) => s + Number(b.profit_kouider), 0), mDays = mine.reduce((s, b) => s + daysOf(b), 0);
  const refused = all.filter(b => /REJECT|CANCEL/i.test(b.status)).length;
  if (few(l.length)) notes.push(few(l.length));
  if (refused) notes.push(`${pl(refused, 'réservation')} refusée${refused > 1 ? 's' : ''} ou annulée${refused > 1 ? 's' : ''} depuis le début.`);
  return {
    since: 'Depuis le début', notes,
    tiles: [{ label: 'Locations', value: nf(l.length), sub: pl(days.reduce((a, b) => a + b, 0), 'jour') }, { label: 'Durée habituelle', value: `${nf(median(days))} j` }, { label: 'Prix moyen par jour', value: `${nf(total / Math.max(1, days.reduce((a, b) => a + b, 0)))} €` }, ...(mDays ? [{ label: 'Ton gain par jour', value: `${(Math.round(margin / mDays * 10) / 10).toString().replace('.', ',')} €`, sub: `sur ${pl(mine.length, 'location')}` }] : [])],
    bars: [{ title: 'Mois de départ', rows: (() => { const m = new Map<string, number>(); for (const b of [...l].sort((a, c) => a.start_date.localeCompare(c.start_date))) { const k = oran(`${b.start_date.slice(0, 7)}-15`, { month: 'long', year: 'numeric' }); m.set(k, (m.get(k) ?? 0) + 1); } return [...m].slice(-12).map(([label, n]) => ({ label, n })); })() }, { title: 'Jour de départ', rows: tally(l.map(b => oran(`${b.start_date.slice(0, 10)}T12:00:00Z`, { weekday: 'long' })), 7) }, { title: 'D’où viennent tes clients', note: 'D’après l’indicatif de leur numéro.', rows: tally(l.map(b => countryOfPhone(b.client_phone))) }].filter(b => b.rows.length > 1),
  };
}

export async function fleetInsights(): Promise<Insights> {
  const [bk, dem, { data }] = await Promise.all([bookings(), import('../api/routes/demandes.js').then(m => m.collectDemandes()).catch(() => []), supabase.from('cars').select('id, name, available, base_price, resale_price, image_url, description, seats, fuel, transmission, currency')]);
  const cars = (data ?? []) as Array<{ id: string; name: string; available: boolean; base_price: number | null; resale_price: number | null; image_url: string | null; description: string | null; seats: number | null; fuel: string | null; transmission: string | null; currency: string | null }>, l = bk.filter(real), names = cars.map(c => c.name), notes: string[] = [];
  const by = (id: string) => l.filter(b => b.car_id === id), never = cars.filter(c => !by(c.id).length), asked = tally((dem as Dem[]).flatMap(d => carsIn(textOf(d), names)));
  const miss = cars.map(c => ({ name: c.name, m: [!c.image_url && 'photo', !c.description && 'description', !c.seats && 'places', !c.fuel && 'carburant', !c.transmission && 'boîte', !c.resale_price && 'prix'].filter(Boolean) as string[] })).filter(x => x.m.length);
  if (few(l.length)) notes.push(few(l.length));
  if (never.length) notes.push(`${nf(never.length)} voiture${never.length > 1 ? 's' : ''} sur ${nf(cars.length)} jamais louée${never.length > 1 ? 's' : ''} : ${never.slice(0, 6).map(c => c.name).join(', ')}${never.length > 6 ? '…' : ''}.`);
  const hot = asked.find(a => cars.filter(c => carFamily(c.name) === a.label).every(c => !by(c.id).length)); if (hot) notes.push(`On te demande des ${hot.label} (${pl(hot.n, 'message')}) mais tu n’en as jamais loué : regarde le prix.`);
  const got = l.filter(b => b.profit_kouider != null), gd = got.reduce((s, b) => s + daysOf(b), 0); if (gd) notes.push(`En vrai, après remises, il t’est resté ${(Math.round(got.reduce((s, b) => s + Number(b.profit_kouider), 0) / gd * 10) / 10).toString().replace('.', ',')} € par jour loué. Compare avec le tableau « au prix affiché ».`);
  if (miss.length) notes.push(`Fiches incomplètes : ${miss.slice(0, 5).map(x => `${x.name} (${x.m.join(', ')})`).join(' ; ')}${miss.length > 5 ? '…' : ''}.`);
  const EUR = cars.filter(c => (c.currency ?? 'EUR') === 'EUR' && c.base_price && c.resale_price), gain = EUR.map(c => ({ label: c.name, n: Math.round(Number(c.resale_price) - Number(c.base_price)) })).filter(r => r.n > 0).sort((a, b) => b.n - a.n);
  return {
    since: 'Depuis le début', notes,
    tiles: [{ label: 'Voitures', value: nf(cars.length), sub: `${nf(cars.filter(c => c.available).length)} affichées` }, { label: 'Déjà louées', value: nf(cars.length - never.length) }, { label: 'Fiches à compléter', value: nf(miss.length), tone: miss.length ? 'warn' : 'ok' }],
    bars: [{ title: 'Jours loués par voiture', unit: 'j', rows: cars.map(c => ({ label: c.name, n: by(c.id).reduce((s, b) => s + daysOf(b), 0) })).filter(r => r.n).sort((a, b) => b.n - a.n).slice(0, 8) }, { title: 'Les plus demandées en message', rows: asked }, { title: 'Ce que chacune te laisse par jour', unit: '€', note: 'Au prix affiché, sans remise.', rows: gain.slice(0, 8) }].filter(b => b.rows.length > 1),
  };
}

export async function clientsInsights(): Promise<Insights> {
  const [bk, idx] = await Promise.all([bookings(), kvJson<Array<{ names: string[]; phones: string[]; tt: string[]; last: number; n: number }>>('cmem:idx', [])]), l = bk.filter(real), notes: string[] = [], now = Date.now();
  const key = (b: Bk) => String(b.client_phone ?? '').replace(/\D/g, '').slice(-9) || String(b.client_name ?? '').toLowerCase().trim(), m = new Map<string, Bk[]>(); for (const b of l) { const k = key(b); if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(b); }
  const people = [...m.values()], back = people.filter(x => x.length > 1), exp = new Map<string, string>(); for (const b of l) if (b.passport_expiry && b.client_name) { const t = Date.parse(b.passport_expiry) - now; if (t < 180 * DAY && t > -365 * DAY) exp.set(b.client_name, b.passport_expiry); }
  if (back.length) notes.push(`${pl(back.length, 'client')} sur ${nf(people.length)} ${back.length > 1 ? 'sont revenus' : 'est revenu'} : ${back.slice(0, 5).map(x => x[0]!.client_name).join(', ')}.`); else if (people.length) notes.push('Aucun client n’est encore revenu une deuxième fois. C’est souvent le plus facile à gagner : ils te connaissent déjà.');
  if (exp.size) notes.push(`Passeport périmé ou bientôt : ${[...exp].slice(0, 4).map(([n, d]) => `${n} (${oran(d, { month: 'short', year: 'numeric' })})`).join(', ')}. À prévenir s’ils veulent relouer.`);
  const only = idx.filter(x => !x.phones.length && x.tt.length).length; if (only >= 3) notes.push(`${nf(only)} personnes ne sont joignables que par TikTok : demande-leur leur WhatsApp, un message TikTok se perd vite.`);
  return {
    since: 'Depuis le début', notes,
    tiles: [{ label: 'Ont loué', value: nf(people.length) }, { label: 'Revenus', value: nf(back.length) }, { label: 'Ont écrit', value: nf(idx.length), sub: 'dans ta mémoire client' }, { label: 'Actifs ce mois-ci', value: nf(idx.filter(x => now - x.last < 30 * DAY).length) }],
    bars: [{ title: 'Ce qu’ils ont dépensé', unit: '€', rows: people.map(x => ({ label: x[0]!.client_name ?? 'Client', n: Math.round(x.reduce((s, b) => s + (Number(b.final_price) || 0), 0)), sub: pl(x.length, 'location') })).sort((a, b) => b.n - a.n).slice(0, 6) }, { title: 'D’où ils viennent', note: 'D’après l’indicatif, clients et contacts.', rows: tally([...idx.map(x => countryOfPhone(x.phones[0])), ...(idx.length ? [] : people.map(x => countryOfPhone(x[0]!.client_phone)))]) }].filter(b => b.rows.length > 1),
  };
}

export async function siteInsights(): Promise<Insights> {
  const { dayTraffic, siteRequests } = await import('./site-traffic.js'), sent = await siteRequests(28);
  const D = [] as Awaited<ReturnType<typeof dayTraffic>>[];
  for (let i = 0; i < 28; i += 7) D.push(...await Promise.all(Array.from({ length: 7 }, (_, k) => dayTraffic(-(i + k)))));
  const sum = (f: (d: typeof D[number]) => number, a = 0, b = 28) => D.slice(a, b).reduce((s, d) => s + f(d), 0), add = (f: (d: typeof D[number]) => Array<[string, number]>, name: (s: string) => string = s => s) => { const m = new Map<string, number>(); for (const d of D) for (const [k, n] of f(d)) m.set(name(k), (m.get(name(k)) ?? 0) + n); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([label, n]) => ({ label, n })); };
  const v = sum(d => d.visitors), car = sum(d => d.funnel.car), resa = sum(d => d.funnel.resa), wa = sum(d => d.funnel.contact), w1 = sum(d => d.visitors, 0, 7), w2 = sum(d => d.visitors, 7, 14), notes: string[] = [];
  const page = (p: string) => p === '/' ? 'Accueil' : /^\/cars\/./.test(p) ? 'Fiche d’une voiture' : ({ '/cars': 'Toutes les voitures', '/reservation': 'Réservation', '/contact': 'Contact', '/packs': 'Packs', '/import': 'Importation', '/immo': 'Immobilier', '/blog': 'Blog' } as Record<string, string>)[p] ?? p;
  if (v >= 10) notes.push(car < v / 2 ? `${nf(v - car)} visiteurs sur ${nf(v)} n’ouvrent aucune fiche de voiture.` : `${nf(car)} visiteurs sur ${nf(v)} ouvrent une voiture, ${nf(resa)} commencent à réserver, ${nf(sent)} envoient une demande.`);
  const rob = sum(d => d.robots + d.passive); if (rob > v) notes.push(`${nf(rob)} passages de robots ont été retirés : les chiffres ici ne comptent que de vraies personnes.`);
  return {
    since: '28 derniers jours, vraies personnes', notes,
    tiles: [{ label: 'Visiteurs', value: nf(v) }, { label: 'Cette semaine', value: nf(w1), sub: `${nf(w2)} la semaine d’avant`, ...(w1 !== w2 ? { tone: w1 > w2 ? 'ok' as const : 'bad' as const } : {}) }, { label: 'Clics WhatsApp / appel', value: nf(wa) }, { label: 'Demandes reçues', value: nf(sent), sub: 'par le site' }],
    bars: [{ title: 'Ce qu’ils font', rows: [{ label: 'Arrivent sur le site', n: v }, { label: 'Ouvrent une voiture', n: car }, { label: 'Ouvrent la réservation', n: resa }, { label: 'Envoient une demande', n: sent }] }, { title: 'Pages les plus vues', rows: add(d => d.topPages, page) }, { title: 'D’où ils arrivent', rows: add(d => d.sources) }, { title: 'Pays', rows: add(d => d.countries, c => { try { return new Intl.DisplayNames(['fr'], { type: 'region' }).of(c) ?? c; } catch { return c; } }) }].filter(b => b.rows.length > 1),
  };
}

const PAGES: Record<string, () => Promise<Insights>> = { demandes: demandesInsights, pub: pubInsights, reservations: bookingsInsights, parc: fleetInsights, clients: clientsInsights, site: siteInsights };
const cache = new Map<string, { at: number; p: Promise<Insights> }>();
export function pageInsights(page: string): Promise<Insights> | null {
  const f = PAGES[page]; if (!f) return null; const c = cache.get(page), keep = page === 'site' ? 30 * 60_000 : 2 * 60_000;
  if (c && Date.now() - c.at < keep) return c.p; const p = f(); cache.set(page, { at: Date.now(), p }); p.catch(() => cache.delete(page)); return p;
}

// ── Une demande en détail ──────────────────────────────────────────────────────
export interface DemandeDetail { facts: Array<{ label: string; value: string }>; missing: string[]; next: string; others: Array<{ title: string; sub: string }>; rentals: Array<{ title: string; sub: string }> }
/** Ce qui manque pour avancer, dans l'ordre où le demander. */
export function missingFor(text: string, known: { age?: boolean; car?: boolean } = {}): string[] {
  const s = dateState(text); return [s === 'none' ? 'ses dates' : s === 'start' ? 'sa date de retour' : '', known.age || clientAge(text) !== null ? '' : 'l’âge du conducteur', known.car ? '' : 'le type de voiture'].filter(Boolean);
}
export async function demandeDetail(id: string): Promise<DemandeDetail | null> {
  const all = (await (await import('../api/routes/demandes.js')).collectDemandes()) as Array<Dem & { client_email?: string; meta?: string; ref?: string }>, d = all.find(x => x.id === id); if (!d) return null;
  const { clientSheet, EMPTY } = await import('./client-sheet.js'), [names, bk, mem] = await Promise.all([carNames(), bookings(), clientSheet(d.client_name ?? '', d.client_phone ?? '').catch(() => EMPTY)]);
  const text = [textOf(d), ...mem.msgs.filter(m => m.dir === 'in').slice(-20).map(m => m.text)].join('\n'), k = String(d.client_phone ?? '').replace(/\D/g, '').slice(-9), same = (p?: string | null, n?: string | null) => (k.length === 9 && String(p ?? '').replace(/\D/g, '').slice(-9) === k) || (!k && !!n && n.trim().includes(' ') && n.trim().toLowerCase() === String(d.client_name ?? '').trim().toLowerCase());
  const mine = bk.filter(b => b.status !== 'PENDING' && same(b.client_phone, b.client_name)), others = all.filter(x => x.id !== id && same(x.client_phone, x.client_name)), rental = ['whatsapp', 'tiktok'].includes(d.source) || /location/i.test(d.meta ?? '');
  const age = clientAge(text), cars = carsIn(text, names), when = (iso: string) => oran(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), facts: DemandeDetail['facts'] = [], put = (label: string, value?: string | number | null) => { if (value !== undefined && value !== null && value !== '') facts.push({ label, value: String(value) }); };
  put('Premier message', first(d) && when(first(d))); if (d.created_at && d.created_at.slice(0, 16) !== first(d).slice(0, 16)) put('Dernier message', when(d.created_at));
  put('Pays du numéro', countryOfPhone(d.client_phone)); put('E-mail', d.client_email); put('Âge donné', age ? `${age} ans` : ''); put('Voiture citée', cars.join(', ')); put('Il demande', topicsOf(text).map(x => x.replace(/^(La|Le|Une?|L’)\s*/, '').toLowerCase()).join(', '));
  if (d.source === 'booking') { const { data: b } = await supabase.from('bookings').select('start_date, end_date, nb_days, final_price, currency, client_age, client_price_per_day, owner_price_per_day, notes, created_at').eq('id', id.replace(/^booking-/, '')).maybeSingle(); if (b) { const n = rentalDays(b.start_date, b.end_date, b.nb_days), away = Math.ceil((Date.parse(b.start_date) - Date.now()) / DAY); put('Durée', pl(n, 'jour')); put('Départ', away >= 0 ? `dans ${pl(away, 'jour')}` : 'date passée'); put('Prix par jour', b.final_price ? `${(Math.round(Number(b.final_price) / n * 100) / 100).toString().replace('.', ',')} ${b.currency === 'DZD' ? 'DA' : '€'}` : ''); put('Ton gain', b.client_price_per_day && b.owner_price_per_day ? `${nf((Number(b.client_price_per_day) - Number(b.owner_price_per_day)) * n)} €` : ''); if (!age) put('Âge donné', b.client_age ? `${b.client_age} ans` : ''); put('Notes', String(b.notes ?? '').slice(0, 300)); } }
  const missing = rental ? missingFor(text, { age: !!age || !!mine.length, car: !!cars.length }) : [], closed = WON.test(d.status ?? '') || LOST.test(d.status ?? '') || AGE.test(d.status ?? ''), days = d.created_at ? Math.floor((Date.now() - Date.parse(d.created_at)) / DAY) : 0, todo = mem.todos[0]?.text;
  const next = closed ? 'Rien à faire, cette demande est terminée.' : d.source === 'booking' ? 'Accepte ou refuse, il attend ta décision.' : todo ? `${todo}.` : days > 7 ? 'Plus d’une semaine sans nouvelles : tu peux la classer.' : missing.length ? `Demande-lui ${missing.slice(0, 2).join(' et ')}.` : rental ? 'Tu as tout ce qu’il faut pour lui répondre.' : 'Réponds-lui et propose un moment pour en parler.';
  return { facts, missing, next, others: others.slice(0, 6).map(o => ({ title: o.title.slice(0, 90), sub: [SRC[o.source], o.created_at && oran(o.created_at, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ') })), rentals: mine.slice(0, 6).map(b => ({ title: b.cars?.name ?? 'Location', sub: `${oran(b.start_date, { day: 'numeric', month: 'short' })} au ${oran(b.end_date, { day: 'numeric', month: 'short', year: 'numeric' })} · ${pl(daysOf(b), 'jour')}${b.final_price ? ` · ${nf(Number(b.final_price))} €` : ''}` })) };
}
