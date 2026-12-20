// 20/12/2026 — MODE ALGÉRIE : les partenaires à aller voir à Oran, triés par VRAI potentiel, et les actions qui font avancer FIK sur place.
// Tout vient de Google Maps (note, nombre d'avis, téléphone, distance) : la note sur 100 est calculée par le code, jamais par une IA.
// Dzaryx ne contacte personne : c'est Kouider qui appelle ou qui passe.
import axios from 'axios';
import { kvJson, kvPut, tg } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { companyKey } from './prospects.js';
import { algCfg, algReturn, algState, inAlgeriaNow, setAlgeria, setAlgOption } from './algeria-mode.js';

const LIST = 'algerie:partners', SEEN = 'algerie:seen', IDEAS = 'algerie:ideas', SCANS = (d: string) => `algerie:scan:${d}`;
export class AlgError extends Error {}
const ORAN = { lat: 35.6971, lng: -0.6308 };
export interface Cat { id: string; q: string; label: string; need: number; gain: string; pitch: string }
export const CATS: Cat[] = [
  { id: 'residence', q: 'résidence appart hôtel location meublé Oran', label: 'Résidence, appart-hôtel', need: 25, gain: 'Tu loges tes clients et tu prends une commission sur chaque nuit.',
    pitch: 'Bonjour, je suis Kouider de FIK Conciergerie. Je loue des voitures à des familles qui viennent d\'Europe, et beaucoup me demandent où dormir. Je peux vous envoyer ces clients. Vous me faites quel prix, et quelle commission par nuit ?' },
  { id: 'loueur', q: 'location de voiture Oran', label: 'Loueur de voitures', need: 25, gain: 'Des voitures en plus quand les tiennes sont prises, sans en acheter.',
    pitch: 'Bonjour, je suis Kouider de FIK Conciergerie. L\'été j\'ai plus de demandes que de voitures. Quand je suis complet, je peux prendre les vôtres. Vous me faites quel prix par jour si je vous amène le client ?' },
  { id: 'voyage', q: 'agence de voyage Oran', label: 'Agence de voyage', need: 21, gain: 'Elle vend des séjours, toi tu fournis la voiture à l\'aéroport.',
    pitch: 'Bonjour, je suis Kouider de FIK Conciergerie. Quand vos clients arrivent à Oran, je leur livre une voiture à l\'aéroport. Vous la vendez avec le billet et vous gagnez une commission. On essaie avec un premier client ?' },
  { id: 'immo', q: 'agence immobilière Oran', label: 'Agence immobilière', need: 20, gain: 'Des appartements meublés à louer à tes clients, et des propriétaires qui cherchent quelqu\'un pour gérer leur bien.',
    pitch: 'Bonjour, je suis Kouider de FIK Conciergerie. J\'ai des clients qui viennent d\'Europe et qui cherchent un meublé pour 1 à 4 semaines. Vous avez quoi en ce moment, et comment on partage la commission ?' },
  { id: 'hotel', q: 'hôtel Oran', label: 'Hôtel', need: 17, gain: 'La réception te recommande quand un client cherche une voiture.',
    pitch: 'Bonjour, je suis Kouider de FIK Conciergerie. Quand un de vos clients cherche une voiture, je la livre ici. Je laisse une commission à l\'hôtel pour chaque location. À qui je peux en parler ?' },
  { id: 'salle', q: 'salle des fêtes mariage Oran', label: 'Salle des fêtes', need: 16, gain: 'Voitures pour les mariés, et logement et voitures pour les invités qui viennent d\'Europe.',
    pitch: 'Bonjour, je suis Kouider de FIK Conciergerie. Pour vos mariages, je peux fournir la voiture des mariés, et des voitures et logements pour les invités qui viennent de loin. Je vous laisse une commission. On en parle ?' },
];
const cat = (id: string) => CATS.find(c => c.id === id)!;

export interface Hit { place_id: string; name: string; formatted_address?: string; rating?: number; user_ratings_total?: number; business_status?: string; geometry?: { location?: { lat: number; lng: number } } }
export interface Pot { id: string; cat: string; name: string; addr: string; lat: number; lng: number; rating: number; n: number; phone: string; site: string; score: number; verdict: 'fort' | 'a_voir'; why: string[]; risk: string[] }
export const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371; };

/** Note sur 100 : besoin de FIK (25) + activité réelle prouvée par les avis (30) + qualité (25) + joignable (15) + proche du centre (5). null = à ne pas proposer. */
export function potential(h: { rating?: number; n?: number; phone?: string; site?: string; dist: number; need: number }): Pick<Pot, 'score' | 'verdict' | 'why' | 'risk'> | null {
  const n = h.n ?? 0, r = h.rating ?? 0, why: string[] = [], risk: string[] = [];
  if (n >= 10 && r < 3.5) return null;                                    // mal noté par beaucoup de monde : abîme l'image de FIK
  const act = n >= 150 ? 30 : n >= 50 ? 23 : n >= 20 ? 16 : n >= 5 ? 8 : 0;
  const qual = n < 5 ? 0 : r >= 4.5 ? 25 : r >= 4.2 ? 20 : r >= 3.9 ? 13 : 6;
  let score = h.need + act + qual + (h.phone ? 10 : 0) + (h.site ? 5 : 0) + (h.dist <= 12 ? 5 : 0);
  if (n >= 5) why.push(`${String(r).replace('.', ',')}/5 sur ${n} avis`); else risk.push(n ? `seulement ${n} avis` : 'aucun avis');
  if (n >= 50) why.push('beaucoup de clients');
  if (n >= 5 && r < 3.9) risk.push('note moyenne');
  if (n > 1500) { score -= 12; risk.push('grande maison : le patron est dur à voir'); }
  if (!h.phone) risk.push('pas de téléphone trouvé');
  if (h.dist > 25) risk.push(`à ${Math.round(h.dist)} km du centre d'Oran`);
  score = Math.max(0, Math.min(100, score));
  if (score < 50) return null;
  return { score, verdict: score >= 72 && n >= 20 && r >= 3.9 && !!h.phone ? 'fort' : 'a_voir', why, risk };
}

async function maps<R>(path: string, params: Record<string, string>): Promise<R> {
  const key = process.env['GOOGLE_MAPS_API_KEY'];
  if (!key) throw new AlgError('La recherche Google Maps n\'est pas branchée.');
  const { data } = await axios.get(`https://maps.googleapis.com/maps/api/place/${path}/json`, { timeout: 15_000, params: { ...params, language: 'fr', key } });
  const d = data as { status: string };
  if (d.status !== 'OK' && d.status !== 'ZERO_RESULTS') throw new Error(`Google Places : ${d.status}`);
  return data as R;
}

/** Le meilleur de chaque famille d'abord, puis les deuxièmes… : pas trois loueurs à la suite. */
export function mixCats(l: Pot[]): Pot[] {
  const rank = new Map<string, number>(), by = [...l].sort((a, b) => b.score - a.score), n = new Map<string, number>();
  for (const p of by) { const r = n.get(p.cat) ?? 0; rank.set(p.id, r); n.set(p.cat, r + 1); }
  return by.sort((a, b) => rank.get(a.id)! - rank.get(b.id)! || b.score - a.score);
}
let running: Promise<number> | null = null;
export const scanning = () => !!running;
/** Cherche les 6 familles de partenaires. 2 recherches par jour au plus (≈ 18 appels Google chacune). */
export function scanPartners(): Promise<number> { return running ??= scan().finally(() => { running = null; }); }
async function scan(): Promise<number> {
  const day = localNow().date, n = await kvJson<number>(SCANS(day), 0);
  if (n >= 2) throw new AlgError('Déjà cherché 2 fois aujourd\'hui. Réessaie demain : les adresses ne changent pas en une journée.');
  await kvPut(SCANS(day), n + 1, 2 * 86_400);
  const [partners, prospects] = await Promise.all([
    import('./partners.js').then(m => m.listPartners()),
    import('./supabase.js').then(m => m.supabase.from('prospects').select('company, status').in('status', ['refus', 'stop', 'client']).limit(500)).then(r => (r.data ?? []) as Array<{ company: string }>),
  ]);
  const known = new Set([...partners.map(p => companyKey(p.name)), ...prospects.map(p => companyKey(p.company))].filter(k => k.length > 3));
  const out: Pot[] = []; let failed = 0, details = 0;
  for (const c of CATS) {
    const hits = await maps<{ results?: Hit[] }>('textsearch', { query: c.q, location: `${ORAN.lat},${ORAN.lng}`, radius: '30000' }).then(r => r.results ?? []).catch(e => { failed++; console.warn('[algerie]', c.id, (e as Error).message); return [] as Hit[]; });
    const l = hits.flatMap(h => {
      const at = h.geometry?.location; if (!at || (h.business_status ?? 'OPERATIONAL') !== 'OPERATIONAL' || out.some(o => o.id === h.place_id)) return [];
      const dist = km(ORAN, at); if (dist > 60 || known.has(companyKey(h.name)) || (c.id === 'immo' && /promot(?:ion|eur)/i.test(h.name))) return [];   // promoteur = vend du neuf, pas de location
      const p = potential({ rating: h.rating, n: h.user_ratings_total, phone: 'x', site: '', dist, need: c.need });   // note provisoire : le téléphone est lu juste après
      return p ? [{ h, at, dist, s: p.score }] : [];
    }).sort((a, b) => b.s - a.s).slice(0, 2 + (c.need >= 20 ? 1 : 0));
    for (const x of l) {
      details++;
      const d = await maps<{ result?: { international_phone_number?: string; website?: string } }>('details', { place_id: x.h.place_id, fields: 'international_phone_number,website' }).then(r => r.result).catch(() => undefined);
      const phone = d?.international_phone_number ?? '', site = d?.website ?? '';
      const p = potential({ rating: x.h.rating, n: x.h.user_ratings_total, phone, site, dist: x.dist, need: c.need });
      if (p) out.push({ id: x.h.place_id, cat: c.id, name: x.h.name.slice(0, 70), addr: (x.h.formatted_address ?? '').replace(/, Algérie$/, ''), lat: x.at.lat, lng: x.at.lng, rating: x.h.rating ?? 0, n: x.h.user_ratings_total ?? 0, phone, site, ...p });
    }
  }
  if (failed === CATS.length) throw new AlgError('Google Maps ne répond pas. Réessaie dans quelques minutes.');
  console.log(`[algerie] ${out.length} partenaires, ${CATS.length + details} appels Google`);
  await kvPut(LIST, { at: Date.now(), l: mixCats(out) });
  return out.length;
}

type Seen = Record<string, { s: 'non' | 'discussion' | 'propose'; at: string }>;
export const gone = (s?: Seen[string]) => s?.s === 'non' || s?.s === 'discussion';
export async function partnerList(): Promise<Array<Pot & { label: string; gain: string; pitch: string }>> {
  const [{ l }, seen] = await Promise.all([kvJson<{ at: number; l: Pot[] }>(LIST, { at: 0, l: [] }), kvJson<Seen>(SEEN, {})]);
  return l.filter(p => !gone(seen[p.id])).map(p => { const c = cat(p.cat); return { ...p, label: c.label, gain: c.gain, pitch: c.pitch }; });
}

// ── Ce qui fait avancer FIK sur place ────────────────────────────────────────
export interface Idea { id: string; title: string; why: string; min: number; page?: string }
/** Faits réels → idées, de la plus utile à la moins utile. `again` : jours avant de la reproposer une fois faite (0 = une fois par an). */
export function buildIdeas(f: { recup: number; late: string[]; talk: string[]; moves: string[]; tasks: string[]; societe: boolean }): Array<Idea & { again: number }> {
  const l: Array<Idea & { again: number }> = [];
  if (f.moves.length) l.push({ id: 'avis', title: 'Demande un avis Google à ton client du jour', why: `${f.moves.slice(0, 2).join(', ')} : en face, presque tout le monde dit oui. Les avis font venir les prochains clients.`, min: 2, again: 1 });
  if (f.tasks.length) l.push({ id: 'taches', title: f.tasks.length > 1 ? `Règle tes ${f.tasks.length} tâches notées pour l'Algérie` : f.tasks[0]!, why: f.tasks.length > 1 ? `À commencer par : ${f.tasks[0]}` : 'Tu l\'avais gardée pour ton séjour.', min: 30, page: 'aujourdhui', again: 1 });
  if (f.recup >= 20) l.push({ id: 'recup', title: 'Fais le point avec Houari', why: `≈ ${Math.round(f.recup).toLocaleString('fr-FR')} € à récupérer sur tes locations.`, min: 15, page: 'revenue', again: 5 });
  if (f.talk.length) l.push({ id: 'discussion', title: `Va voir ${f.talk[0]} en vrai`, why: 'Vous êtes en discussion. Une rencontre de 15 minutes vaut 20 messages.', min: 30, page: 'partners', again: 4 });
  l.push(
    { id: 'film', title: 'Filme 3 voitures du parc, 20 secondes chacune', why: 'Les vraies vidéos d\'Oran marchent mieux que les photos. De quoi faire tes pubs du mois depuis la Belgique.', min: 20, page: 'studio', again: 7 },
    { id: 'saison', title: 'Vois avec Houari les voitures sûres pour l\'été', why: 'Lesquelles, combien, à quel prix. Tu sauras combien de réservations tu peux prendre.', min: 20, page: 'fleet', again: 0 },
    { id: 'proprio', title: 'Parle à 3 propriétaires qui vivent en Europe l\'hiver', why: 'Leur appartement est vide une partie de l\'année. Tu le gères et tu prends ta part.', min: 30, page: 'gestion', again: 10 },
    { id: 'prix', title: 'Note les prix de 3 loueurs près de l\'aéroport', why: 'Tu sauras si tu es trop cher ou pas assez, avec de vrais prix.', min: 20, page: 'pricing', again: 60 },
    { id: 'aeroport', title: 'Filme le chemin de la sortie de l\'aéroport jusqu\'à la voiture', why: 'Une seule vidéo, envoyée à chaque client : moins de retards et moins d\'appels.', min: 10, again: 0 },
    { id: 'etat', title: 'Photographie l\'état des voitures garées', why: '4 côtés, le compteur et l\'intérieur. En cas de rayure, tu as la preuve.', min: 20, page: 'fleet', again: 14 },
    ...(f.societe ? [] : [{ id: 'societe', title: 'Passe voir un notaire pour ta société', why: 'Demande le prix, les papiers et le délai. Ton dossier est déjà prêt dans l\'app.', min: 40, page: 'societe', again: 0 }]),
  );
  return l;
}
type IdeaLog = Record<string, { s: 'fait' | 'non'; at: string }>;
/** Une idée faite revient après son délai, une idée refusée attend le prochain séjour (60 jours). */
export const ideaOpen = (i: { id: string; again: number }, log: IdeaLog, today: string) => { const x = log[i.id]; if (!x) return true; const d = Math.round((Date.parse(today) - Date.parse(x.at)) / 86_400_000); return x.s === 'non' ? d >= 60 : d >= (i.again || 300); };
export async function ideaList(): Promise<Idea[]> {
  const today = localNow().date;
  const [recup, partners, t, societe, log] = await Promise.all([
    import('./real-profit.js').then(m => m.profitLedger()).then(l => l.toCollect).catch(() => 0),
    import('./partners.js').then(m => m.listPartners()).catch(() => []),
    import('./taches.js').then(m => m.tachesList()).catch(() => null),
    import('./company.js').then(m => m.getCompany()).then(s => !!(s.rc || s.nif)).catch(() => false),
    kvJson<IdeaLog>(IDEAS, {}),
  ]);
  const dz = t ? [...t.late, ...t.today, ...t.nodate, ...t.upcoming, ...t.ailleurs].filter(x => x.lieu === 'algerie' && !x.done).map(x => x.text) : [];
  return buildIdeas({ recup, late: [], talk: partners.filter(p => p.status === 'en discussion').map(p => p.name), societe,
    moves: (t?.moves ?? []).filter(m => m.date === today).map(m => m.client.split(/\s+/)[0]!), tasks: dz }).filter(i => ideaOpen(i, log, today)).map(({ again: _a, ...i }) => i);
}

// ── Page de l'app ────────────────────────────────────────────────────────────
export async function algeriaView(): Promise<Record<string, unknown>> {
  const [s, c, pos, back, meta, partners, ideas] = await Promise.all([algState(), algCfg(), inAlgeriaNow(), algReturn().catch(() => null), kvJson<{ at: number }>(LIST, { at: 0 }), partnerList(), ideaList()]);
  const from = pos?.here ? pos : null;
  return { on: !!s, by: s?.by ?? 'gps', since: s?.since ?? null, here: pos?.here ?? null, back, cfg: { auto: c.auto, partners: c.partners, ideas: c.ideas }, offStay: !!c.offStay, scannedAt: meta.at || null, scanning: scanning(),
    partners: partners.map(p => ({ ...p, km: from ? Math.round(km(from, p) * 10) / 10 : null })), ideas };
}
export async function algeriaAct(b: Record<string, unknown>): Promise<{ message: string }> {
  const a = String(b['action'] ?? ''), id = String(b['id'] ?? '');
  if (a === 'on' || a === 'off') {
    const here = !!(await inAlgeriaNow())?.here;
    await setAlgeria(a === 'on', here);
    if (a === 'on') void ensureList();
    return { message: a === 'on' ? 'Mode Algérie allumé. Réveil, travail et salle de Belgique sont en pause.' : here ? 'Mode Algérie éteint pour ce séjour.' : 'Mode Algérie éteint. Retour à la vie en Belgique.' };
  }
  if (a === 'option') {
    const k = String(b['key'] ?? ''); if (!['auto', 'partners', 'ideas'].includes(k)) throw new AlgError('Réglage inconnu.');
    await setAlgOption(k as 'auto', b['value'] === true); return { message: 'Enregistré.' };
  }
  if (a === 'chercher') { await scanPartners(); const l = await partnerList(), f = l.filter(p => p.verdict === 'fort').length; return { message: l.length ? `${l.length} adresses gardées, dont ${f} avec un vrai potentiel.` : 'Rien d\'assez solide trouvé cette fois.' }; }
  if (a === 'partenaire_non' || a === 'partenaire_discussion') {
    const p = (await partnerList()).find(x => x.id === id); if (!p) throw new AlgError('Ce partenaire n\'est plus dans la liste.');
    if (a === 'partenaire_discussion') await (await import('./partners.js')).upsertPartner({ name: p.name, role: p.label, status: 'en discussion', phone: p.phone, address: p.addr, city: 'Oran', notes: `Trouvé par le mode Algérie : ${p.why.join(', ')}. ${p.gain}` });
    const seen = await kvJson<Seen>(SEEN, {}); seen[id] = { s: a === 'partenaire_non' ? 'non' : 'discussion', at: localNow().date }; await kvPut(SEEN, seen);
    return { message: a === 'partenaire_non' ? `${p.name} ne te sera plus proposé.` : `${p.name} est dans tes partenaires, « en discussion ».` };
  }
  if (a === 'idee_fait' || a === 'idee_non') {
    const log = await kvJson<IdeaLog>(IDEAS, {}); log[id.slice(0, 20)] = { s: a === 'idee_fait' ? 'fait' : 'non', at: localNow().date }; await kvPut(IDEAS, log);
    return { message: a === 'idee_fait' ? 'Bien joué, c\'est noté.' : 'D\'accord, je ne te la repropose pas pendant ce séjour.' };
  }
  throw new AlgError('Action inconnue.');
}
/** Liste vide ou vieille de plus de 10 jours → une recherche. */
export async function ensureList(): Promise<void> {
  const m = await kvJson<{ at: number }>(LIST, { at: 0 });
  if (Date.now() - m.at > 10 * 86_400_000) await scanPartners().catch(e => console.warn('[algerie] recherche', (e as Error).message));
}

const line = (p: Pot & { label: string; gain: string }) => `${p.name} (${p.label.toLowerCase()}, ${p.why[0] ?? 'à vérifier'}${p.addr ? `, ${p.addr.split(',').slice(0, 2).join(',')}` : ''})`;
/** Le partenaire et l'idée du jour. Vendredi : presque tout est fermé → pas de visite proposée. */
export async function algeriaToday(): Promise<{ partner: (Pot & { label: string; gain: string; pitch: string }) | null; idea: Idea | null }> {
  const c = await algCfg(), { date, weekday } = localNow();
  const [l, seen, ideas] = await Promise.all([c.partners && weekday !== 5 ? partnerList() : [], kvJson<Seen>(SEEN, {}), c.ideas ? ideaList() : []]);
  const fort = l.filter(p => p.verdict === 'fort');
  // celui du jour reste le même toute la journée, puis le suivant jamais proposé
  const partner = fort.find(p => seen[p.id]?.s === 'propose' && seen[p.id]!.at === date) ?? fort.find(p => !seen[p.id]) ?? fort.sort((a, b) => (seen[a.id]?.at ?? '').localeCompare(seen[b.id]?.at ?? ''))[0] ?? null;
  return { partner, idea: ideas[0] ?? null };
}
/** 7h10 : une rubrique dans l'unique message du matin. */
export async function jobAlgeriaMorning(): Promise<string> {
  if (!(await algState())) return 'éteint';
  if (await import('./kouider-dossier.js').then(m => m.isHardDay()).catch(() => false)) return 'journée dure';
  if ((await algCfg()).partners) await ensureList();
  const { partner: p, idea: i } = await algeriaToday();
  if (!p && !i) return 'rien';
  if (p) { const seen = await kvJson<Seen>(SEEN, {}); seen[p.id] = { s: 'propose', at: localNow().date }; await kvPut(SEEN, seen); }
  const t = ['🇩🇿 En Algérie aujourd\'hui', p ? `Partenaire à voir : ${line(p)}.\n${p.gain}${p.phone ? `\nTéléphone : ${p.phone}` : ''}` : '', i ? `Pour FIK (${i.min} min) : ${i.title}. ${i.why}` : ''].filter(Boolean).join('\n\n');
  await (await import('../notifications/digest.js')).addToMorning(t);
  return 'ajouté au matin';
}
/** Arrêté à moins de 400 m d'un vrai potentiel : 2 messages par jour au plus, une fois par adresse. Aucun appel Google. */
export async function partnerNearby(pos: { lat: number; lng: number }): Promise<void> {
  if (!(await algState()) || !(await algCfg()).partners || localNow().weekday === 5) return;
  const p = (await partnerList()).filter(x => x.verdict === 'fort').map(x => ({ x, d: km(pos, x) })).filter(y => y.d <= 0.4).sort((a, b) => a.d - b.d)[0];
  if (!p) return;
  const K = 'algerie:near', near = await kvJson<{ d: string; n: number; ids: string[] }>(K, { d: '', n: 0, ids: [] }), today = localNow().date;
  if (near.ids.includes(p.x.id) || (near.d === today && near.n >= 2)) return;
  await kvPut(K, { d: today, n: near.d === today ? near.n + 1 : 1, ids: [...near.ids, p.x.id].slice(-200) });
  await tg(`🤝 Tu es à ${Math.max(50, Math.round(p.d * 1000 / 50) * 50)} m d'un partenaire intéressant : ${line(p.x)}.\n${p.x.gain}\n\nÀ dire :\n« ${p.x.pitch} »`);
}

/** Pour la carte « Maintenant » (app + widget). */
export async function algeriaNext(): Promise<Array<{ k: string; tag: string; title: string; why: string }>> {
  if (!(await algState())) return [];
  const { partner: p, idea: i } = await algeriaToday();
  return [...(p ? [{ k: `dz:p:${p.id}`, tag: 'PARTENAIRE', title: `Va voir ${p.name}`, why: `${p.label} · ${p.why[0] ?? ''}` }] : []), ...(i ? [{ k: `dz:i:${i.id}`, tag: 'POUR FIK', title: i.title, why: `${i.min} minutes sur place` }] : [])];
}

export async function algeriaTool(i: Record<string, unknown>): Promise<string> {
  const a = String(i['action'] ?? 'etat');
  try {
    if (a === 'on' || a === 'off' || a === 'chercher') return `✅ ${(await algeriaAct({ action: a })).message}`;
    if (a === 'reglage') return `✅ ${(await algeriaAct({ action: 'option', key: ({ auto: 'auto', partenaires: 'partners', idees: 'ideas' } as Record<string, string>)[String(i['quoi'] ?? '')] ?? '', value: i['valeur'] === true })).message}`;
    if (a === 'partenaires') {
      const l = (await partnerList()).slice(0, 6); if (!l.length) return 'Pas encore de liste. Appelle chercher (30 secondes).';
      return l.map((p, n) => `${n + 1}. ${line(p)} — ${p.score}/100, ${p.verdict === 'fort' ? 'vrai potentiel' : 'à voir'}\n${p.gain}${p.phone ? `\nTél. ${p.phone}` : ''}${p.risk.length ? `\nAttention : ${p.risk.join(', ')}` : ''}`).join('\n\n');
    }
    if (a === 'idees') return (await ideaList()).slice(0, 6).map((x, n) => `${n + 1}. ${x.title} (${x.min} min) — ${x.why}`).join('\n') || 'Rien à proposer pour le moment.';
    if (a === 'interesse' || a === 'pas_interesse') {
      const q = companyKey(String(i['nom'] ?? '')), m = (await partnerList()).filter(p => q && companyKey(p.name).includes(q));
      if (m.length !== 1) return m.length ? `Lequel ? ${m.map(p => p.name).join(', ')}` : '❌ Je ne trouve pas ce partenaire dans la liste.';
      return `✅ ${(await algeriaAct({ action: a === 'interesse' ? 'partenaire_discussion' : 'partenaire_non', id: m[0]!.id })).message}`;
    }
    const [s, c, back] = await Promise.all([algState(), algCfg(), algReturn().catch(() => null)]);
    return `Mode Algérie ${s ? `allumé${back ? `, retour le ${back.slice(8)}/${back.slice(5, 7)}` : ''}` : `éteint${c.auto ? ' : il s\'allume tout seul quand tu arrives' : ' : allumage automatique coupé'}`}.\nPartenaires : ${c.partners ? 'oui' : 'non'}. Idées pour FIK : ${c.ideas ? 'oui' : 'non'}.`;
  } catch (e) { if (e instanceof AlgError) return `❌ ${e.message}`; throw e; }
}
