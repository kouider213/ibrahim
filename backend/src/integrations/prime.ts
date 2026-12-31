import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

// NOUVEL HOMME 2027 : le cap de l'année. Dates, mesures et avancement en base privée (app_kv), jamais ici.
// Un seul fil pour tout : où il en est, l'étape en cours, LA chose qui change le plus maintenant. Rien n'est recalculé ici :
// objectifs de la semaine = semaine-plus.ts, corps = forme-cut.ts, argent = mon-argent.ts, réservations = la base. Tout en app_kv.

const KEY = 'kouider:prime';
interface Snap { date: string; kg: number | null; waist: number | null; sleep: number | null; have: number | null; rentals: number; clients: number; lifts: Record<string, number> }
interface State { depart: string; start: string; base?: Snap; months?: Record<string, Snap>; done?: Record<string, string>; said?: string[] }
const DEF: State = { depart: '2027-12-31', start: '2027-01-01' };
const read = async (): Promise<State> => ({ ...DEF, ...(await kvJson<Partial<State>>(KEY, {})) });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/^1 /, '1er ');
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('fr-FR');

// ── Les 5 étapes ─────────────────────────────────────────────────────────────
export interface Phase { id: string; title: string; from: string; to: string; body: string; work: string; goals: Record<string, number> }
/** goals = niveau à atteindre par semaine pendant l'étape (clés de semaine-plus). Sommeil : ses vraies limites (salle à 6 h). */
export function phasesFor(start: string, depart: string): Phase[] {
  const list: Array<Omit<Phase, 'to'>> = [
    { id: 'repartir', title: 'Repartir', from: start, body: 'Reprendre les 4 séances sans te blesser, finir la sèche, protéines presque chaque jour.', work: 'Répondre à chaque demande le jour même. Une action FIK par jour.', goals: { sport: 3, prot: 4, pesee: 3, ecarts: 3, sleep: 6.25, steps: 9000, famille: 4 } },
    { id: 'tenir', title: 'Tenir', from: '2027-02-08', body: 'Garder tes charges et ton poids. Si tu jeûnes : séances courtes, protéines au ftour et au shour.', work: 'Préparer l’été : c’est maintenant que les familles réservent.', goals: { sport: 3, prot: 4, pesee: 3, ecarts: 3, sleep: 6, steps: 8000, famille: 5 } },
    { id: 'remplir', title: 'Remplir', from: '2027-03-09', body: 'Manger à ta dépense, charges qui montent chaque semaine. C’est là que le muscle remplit la peau.', work: 'Demander un avis à chaque client, remplir juin à août.', goals: { sport: 4, prot: 5, pesee: 3, ecarts: 2, sleep: 6.5, steps: 9000, famille: 4 } },
    { id: 'dessiner', title: 'Dessiner', from: '2027-05-03', body: 'Côtés du dos, épaules, bas des pecs, avant-bras, abdos lourds. Tour de taille chaque semaine.', work: 'Tout ce qui tourne sans toi pendant l’été : réponses, contrats, remises de clés.', goals: { sport: 4, prot: 6, pesee: 3, ecarts: 2, sleep: 6.5, steps: 10_000, famille: 4 } },
    { id: 'finir', title: 'Dernière ligne', from: addDays(depart, -21), body: 'Rien de nouveau : poids stable, séances propres, sommeil, soleil avec crème. Photos finales.', work: 'Passer la main proprement avant de partir.', goals: { sport: 3, prot: 6, pesee: 3, ecarts: 1, sleep: 6.5, steps: 10_000, famille: 5 } },
  ];
  // départ avancé : la dernière ligne garde ses 3 semaines, les étapes qui n'ont plus la place disparaissent
  const last = list[list.length - 1]!, keep = [...list.slice(0, -1).filter(p => p.from < last.from), last];
  return keep.map((p, i) => ({ ...p, to: keep[i + 1] ? addDays(keep[i + 1]!.from, -1) : depart }));
}
export const phaseAt = (l: Phase[], d: string): Phase => [...l].reverse().find(p => p.from <= d) ?? l[0]!;
export async function phaseGoals(): Promise<Record<string, number>> { const s = await read(), d = addDays(localNow().date, 1); return d > s.depart ? {} : phaseAt(phasesFor(s.start, s.depart), d).goals; }

// ── Un détail par semaine : ce à quoi on ne pense pas ────────────────────────
export const DETAILS: Array<{ id: string; area: string; title: string; text: string }> = [
  { id: 'photos', area: 'Corps', title: 'Tes photos repères', text: 'Face, profil, dos : même endroit, même lumière, même heure. Refais-les le 1er de chaque mois. C’est la seule preuve qui compte.' },
  { id: 'sang', area: 'Santé', title: 'Une prise de sang de contrôle', text: 'Après une grosse perte de poids, demande à ton médecin de vérifier fer, vitamine B12, vitamine D et thyroïde. Un manque explique souvent la fatigue et les cheveux qui tombent.' },
  { id: 'billets', area: 'Départ', title: 'Tes billets', text: 'L’été, c’est la haute saison pour Oran : plus tu attends, plus c’est cher. Donne-moi tes dates dès que tu les as.' },
  { id: 'posture', area: 'Allure', title: 'Ta posture', text: 'Écran à hauteur des yeux, épaules basses et en arrière. Tu parais plus grand et plus sûr de toi le jour même.' },
  { id: 'presentation', area: 'Business', title: 'FIK en 20 secondes', text: 'Écris et répète ta phrase : pour qui, quel problème, pourquoi toi. Tu dois pouvoir la dire à un client comme à une banque.' },
  { id: 'dents', area: 'Allure', title: 'Dentiste et détartrage', text: 'Un sourire propre change une première impression plus que 2 kg.' },
  { id: 'telephone', area: 'Sommeil', title: 'Le téléphone dort ailleurs', text: 'Charge-le loin du lit. C’est la façon la plus simple de gagner 20 minutes de sommeil sans toucher à ta salle.' },
  { id: 'avis', area: 'Business', title: 'Un avis par client', text: 'Un client content oublie de l’écrire. Demande-le le jour du retour, avec le lien. C’est ce que lit le client suivant.' },
  { id: 'femme', area: 'Famille', title: 'Une soirée à deux', text: 'Une soirée par semaine sans téléphone avec ta femme. C’est elle qui porte la maison pendant que tu construis.' },
  { id: 'cafeine', area: 'Énergie', title: 'Dernier café à 14 h', text: 'La caféine reste des heures dans le corps. Tu t’endors quand même, mais tu dors moins profond.' },
  { id: 'coiffeur', area: 'Allure', title: 'Coupe et barbe régulières', text: 'Une date fixe toutes les 2 à 3 semaines. Ton visage a changé : demande une coupe pour lui, pas l’ancienne.' },
  { id: 'chiffres', area: 'Business', title: 'Connaître tes chiffres par cœur', text: 'Marge par jour, coût d’un client, bénéfice du mois. Un patron les dit sans ouvrir son téléphone.' },
  { id: 'habits', area: 'Allure', title: 'Des vêtements à ta taille', text: 'Donne ce qui est trop grand : ça cache tout ton travail. Trois pièces bien coupées suffisent, une fois ton poids stable.' },
  { id: 'fils', area: 'Famille', title: '15 minutes rien qu’à ton fils', text: 'Chaque jour, téléphone dans une autre pièce. À son âge, c’est le temps qui compte, pas la sortie.' },
  { id: 'prise', area: 'Corps', title: 'La force de ta poignée', text: 'À la fin des tirages, reste suspendu ou tiens les haltères 30 secondes. Avant-bras plus épais, veines plus visibles.' },
  { id: 'passeports', area: 'Départ', title: 'Les passeports de toute la famille', text: 'Vérifie les dates maintenant. Refaire un passeport avant l’été peut prendre des semaines.' },
  { id: 'voix', area: 'Allure', title: 'Parler moins vite', text: 'Termine tes phrases, laisse un silence. Celui qui ne se presse pas est celui qu’on écoute.' },
  { id: 'soleil', area: 'Peau', title: 'Crème solaire', text: 'Le soleil sans protection abîme ce qui retend la peau. Mets-en sur ce que tu découvres, dès le printemps.' },
  { id: 'relais', area: 'Business', title: 'Qui répond quand tu n’es pas là ?', text: 'Note les 5 choses que toi seul sais faire. Chacune doit pouvoir être faite par quelqu’un d’autre, ou par moi.' },
  { id: 'respirer', area: 'Énergie', title: '5 minutes de calme', text: 'Avant de rentrer chez toi, moteur coupé : 5 secondes inspire, 5 secondes souffle. Le travail reste dans la voiture.' },
  { id: 'reseau', area: 'Business', title: 'Une rencontre utile par mois', text: 'Un hôtelier, un loueur, un entrepreneur d’Oran. Un message court, un café, une question précise.' },
  { id: 'fruits', area: 'Corps', title: 'Des légumes à chaque repas', text: 'Une perte de poids rapide laisse des manques. Un légume et un fruit par jour, c’est la peau et l’énergie.' },
  { id: 'parents', area: 'Famille', title: 'Du temps avec tes parents', text: 'Un moment seul avec chacun d’eux avant l’été. Dans dix ans, c’est ça dont tu te souviendras.' },
  { id: 'consignes', area: 'Départ', title: 'La feuille « je suis parti »', text: 'Clés, contacts, réservations, urgences : une page. Tu pars l’esprit libre, et FIK tourne.' },
  { id: 'lettre', area: 'Toi', title: 'Écris à celui du 1er janvier', text: 'Trois lignes : ce que tu as tenu, ce qui a changé, ce que tu veux maintenant. Puis tes photos finales.' },
];
export const detailFor = (start: string, d: string) => DETAILS[Math.min(DETAILS.length - 1, Math.max(0, Math.floor(gap(start, d) / 7)))]!;

// ── L'échelle de l'entrepreneur (vrais chiffres de FIK) ───────────────────────
export interface Step { id: string; title: string; now: number; target: number; unit: string; how: string; done: boolean }
export function ladder(f: { rentals: number; best3: number; reviews: number; papers: number; papersOf: number; profit3: number; cities: number; abroad: number }): { steps: Step[]; level: number } {
  const S = (id: string, title: string, now: number, target: number, unit: string, how: string): Step => ({ id, title, now, target, unit, how, done: now >= target });
  const steps = [
    S('preuve', 'Prouver que ça marche', f.rentals, 10, 'locations terminées', 'De vrais clients ont payé, roulé et rendu la voiture.'),
    S('regulier', 'Être régulier', f.best3, 5, 'locations par mois, 3 mois de suite', 'Répondre vite, être visible sur Google et TikTok, faire revenir les anciens.'),
    S('confiance', 'Être le plus fiable d’Oran', f.reviews, 30, 'avis de vrais clients', 'Un avis demandé à chaque retour.'),
    S('regle', 'Être en règle en Algérie', f.papers, f.papersOf, 'démarches', 'Statut, registre du commerce, caisse : une par une, avec un comptable sur place.'),
    S('salaire', 'FIK te paie un salaire', f.profit3, 1500, '€ de bénéfice par mois', 'Ce jour-là, tu choisis où tu vis.'),
    S('villes', 'Une deuxième ville', f.cities, 2, 'villes ouvertes', 'Un responsable sur place, la même qualité, tes règles.'),
    S('pays', 'Tout le pays', f.cities, 10, 'villes ouvertes', 'Un nom qu’on cite tout seul quand on parle de location en Algérie.'),
    S('monde', 'Hors d’Algérie', f.abroad, 1, 'pays de plus', 'L’Espagne d’abord : la base est déjà prête dans Dzaryx.'),
  ];
  const i = steps.findIndex(s => !s.done);
  return { steps, level: i < 0 ? steps.length : i };
}

// ── LA chose qui change le plus, maintenant ──────────────────────────────────
interface Row { key: string; value: number | null; target: number; dir: 'min' | 'max'; state: string }
const WEIGHT: Record<string, number> = { prot: 10, sport: 9, sleep: 7, ecarts: 6, famille: 6, pesee: 5, big3: 4, steps: 2 };
export function leverOf(rows: Row[], o: { whey?: { brand: string; p: number } | null; protGoal: number; sick?: boolean }): { key: string; title: string; why: string } | null {
  if (o.sick) return { key: 'repos', title: 'Guérir d’abord', why: 'Aucun objectif sport tant que tu es malade. Dors, bois, mange à ta faim.' };
  const lack = (r: Row) => r.state === 'ok' || r.state === 'inconnu' || r.value == null ? 0 : r.dir === 'min' ? Math.max(0, 1 - r.value / (r.target || 1)) : Math.min(1, Math.max(0, (r.value - r.target) / Math.max(1, r.target)));
  const top = rows.map(r => ({ r, s: lack(r) * (WEIGHT[r.key] ?? 1) })).filter(x => x.s > 0.4).sort((a, b) => b.s - a.s)[0]?.r;
  if (!top) return null;
  const w = o.whey?.p ? `Une dose de ${o.whey.brand} ajoute ${Math.round(o.whey.p)} g` : 'Un shaker ajoute environ 25 g';
  const T: Record<string, [string, string]> = {
    prot: ['Tes protéines', `Vise ${o.protGoal} g par jour. ${w} : une le matin, une après le travail. Sans elles, tu perds du muscle avec le gras et la peau reste vide.`],
    sport: ['Ta prochaine séance', 'Ce ne sont pas de nouveaux exercices qu’il te faut, ce sont les mêmes, chaque semaine, un peu plus lourds.'],
    sleep: ['Ta nuit', 'Au lit à 23 h au lieu de 23 h 30, et une sieste de 20 minutes à la maison après une nuit courte.'],
    ecarts: ['Le sucre et le fast-food', 'Garde-les pour les jours choisis. C’est ce qui efface le plus vite ta semaine.'],
    famille: ['Un vrai moment en famille', 'Un soir cette semaine, téléphone rangé, avec les tiens.'],
    pesee: ['Te peser', 'Trois matins par semaine, à jeun. Sans ça, je ne peux pas te dire quand tu arrives.'],
    big3: ['Tes actions du jour', 'Une seule, finie avant midi, vaut mieux que trois commencées.'],
    steps: ['Marcher', 'Dix minutes après chaque repas, avec ton fils si tu peux.'],
  };
  const t = T[top.key]; return t ? { key: top.key, title: t[0], why: t[1] } : null;
}

// ── Mesures ──────────────────────────────────────────────────────────────────
async function business() {
  const { supabase } = await import('./supabase.js');
  const [{ data: bk }, { count }] = await Promise.all([supabase.from('bookings').select('status, start_date, end_date, client_phone, profit, profit_kouider'), supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('verified', true)]);
  const today = localNow().date, ok = ((bk ?? []) as Array<Record<string, unknown>>).filter(b => !/REJECT|CANCEL|PENDING/i.test(String(b['status'])) && String(b['start_date'] ?? '') <= today);
  const ym = (k: number) => { const d = new Date(`${today.slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - k); return d.toISOString().slice(0, 7); };
  const perMonth = [1, 2, 3].map(k => ok.filter(b => String(b['start_date']).startsWith(ym(k))));   // 3 derniers mois COMPLETS
  const { STATUT_STEPS } = await import('./grand-coach-sages.js'), st = await kvJson<Record<string, string>>('gc:statut', {});
  const ag = await kvJson<{ list?: Array<{ open?: boolean; status?: string; country?: string }> }>('agencies:v1', {}), open = (ag.list ?? []).filter(a => a.open === true || a.status === 'open');
  return {
    rentals: ok.filter(b => String(b['end_date'] ?? '9') <= today).length, clients: new Set(ok.map(b => b['client_phone']).filter(Boolean)).size, best3: Math.min(...perMonth.map(l => l.length)), reviews: count ?? 0,
    papers: STATUT_STEPS.filter(x => st[x.id]).length, papersOf: STATUT_STEPS.length, profit3: Math.round(perMonth.flat().reduce((a, b) => a + Number(b['profit_kouider'] ?? b['profit'] ?? 0), 0) / 3),
    cities: 1 + open.length, abroad: new Set(open.map(a => a.country).filter(c => c && !/^dz$/i.test(c))).size,
  };
}
let cache: { at: number; v: Awaited<ReturnType<typeof build>> & { learned: Array<{ id: string; text: string; proof: string }> } } | null = null;
export const clearPrime = () => { cache = null; };
async function build() {
  const today = localNow().date, s = await read();
  const [board, cut, sleep, money, biz, whey, sick] = await Promise.all([
    import('./semaine-plus.js').then(m => m.weekBoard()).catch(() => null),
    import('./forme-cut.js').then(m => m.cutStatus('kouider')).catch(() => null),
    import('./sleep-coach.js').then(m => m.sleepStats()).catch(() => null),
    import('./mon-argent.js').then(m => m.departDetail()).catch(() => null),
    business().catch(() => null),
    import('./forme-food.js').then(m => m.myProducts('kouider')).then(l => l.find(p => p.slot === 'whey' && p.p > 0) ?? null).catch(() => null),
    import('./sport-coach.js').then(m => m.sickOn(today)).catch(() => false),
  ]);
  const snap: Snap = { date: today, kg: cut?.weight.last?.kg ?? null, waist: cut?.waist.at(-1)?.cm ?? null, sleep: sleep?.avg7 ?? null, have: money?.have ?? null, rentals: biz?.rentals ?? 0, clients: biz?.clients ?? 0,
    lifts: Object.fromEntries((cut?.allLifts ?? []).slice(0, 12).map(l => [l.name, l.now])) };
  // point de départ et photo du mois : écrits seulement si tout a été lu (jamais un « 0 » dû à une panne)
  const ym = today.slice(0, 7);
  if (cut && biz && money && (!s.base || !s.months?.[ym])) {
    const fresh = await read();
    fresh.base ??= snap; fresh.months = { ...fresh.months, [ym]: fresh.months?.[ym] ?? snap };
    await kvPut(KEY, fresh); s.base = fresh.base; s.months = fresh.months;
  }
  const dep = await import('./depart.js').then(m => m.getDepart()).catch(() => null);
  const base = s.base ?? snap, list = phasesFor(s.start, s.depart), ph = phaseAt(list, today), left = Math.max(0, gap(today, s.depart));
  const common = Object.keys(base.lifts).filter(k => snap.lifts[k] && base.lifts[k]), force = common.length ? common.reduce((a, k) => a + (snap.lifts[k]! / base.lifts[k]! - 1), 0) / common.length * 100 : null;
  const diff = (a: number | null, b: number | null, u: string) => a == null || b == null || Math.abs(b - a) < 0.05 ? null : `${b > a ? '+' : '−'}${n1(Math.abs(b - a))}${u}`;
  const goalKg = cut?.weight.goalKg ?? null;
  const body = [
    { id: 'poids', label: 'Poids', now: snap.kg != null ? `${n1(snap.kg)} kg` : '—', change: diff(base.kg, snap.kg, ' kg'), goal: goalKg ? `${n1(goalKg)} kg, puis du muscle` : '', at: cut?.weight.last?.date ?? null },
    { id: 'taille', label: 'Tour de taille', now: snap.waist != null ? `${n1(snap.waist)} cm` : 'pas mesuré', change: diff(base.waist, snap.waist, ' cm'), goal: 'le plus fin possible à poids égal', at: null },
    { id: 'force', label: 'Force', now: force == null ? 'pas encore' : Math.abs(force) < 0.5 ? 'point de départ' : `${force > 0 ? '+' : '−'}${n1(Math.abs(force))} %`, change: null, goal: 'plus lourd chaque mois', at: null },
    { id: 'sommeil', label: 'Sommeil', now: snap.sleep != null ? `${n1(snap.sleep)} h` : 'pas mesuré', change: diff(base.sleep, snap.sleep, ' h'), goal: '6 h 30 par nuit', at: null },
    { id: 'argent', label: 'Argent de côté', now: snap.have != null ? `${n1(Math.round(snap.have))} €` : '—', change: base.have != null && snap.have != null && Math.round(snap.have) !== Math.round(base.have) ? diff(Math.round(base.have), Math.round(snap.have), ' €') : null, goal: money?.thisMonth ? `${n1(money.thisMonth?.target ?? 0)} € à garder ce mois` : '', at: null },
    { id: 'clients', label: 'Clients FIK', now: biz ? String(biz.clients) : '—', change: biz && biz.clients !== base.clients ? `+${biz.clients - base.clients}` : null, goal: 'des clients qui reviennent', at: null },
  ];
  const d = detailFor(s.start, today);
  return {
    today, start: s.start, depart: s.depart, sure: !!dep?.sure, back: dep?.back ?? null, left, weeks: Math.floor(left / 7), pct: Math.min(100, Math.max(0, Math.round(gap(s.start, today) / Math.max(1, gap(s.start, s.depart)) * 100))), before: today < s.start,
    phases: list.map(p => ({ id: p.id, title: p.title, from: p.from, to: p.to, body: p.body, work: p.work, now: p.id === ph.id, past: p.to < today })), week: board, sick: !!sick,
    lever: board ? leverOf(board.rows, { whey, protGoal: Math.round(cut?.protein.goal ?? 150), sick: !!sick }) : null,
    body, since: base.date, cutEta: cut?.weight.eta ?? null,
    ladder: biz ? ladder(biz) : null, detail: { ...d, done: !!s.done?.[d.id] }, details: { done: Object.keys(s.done ?? {}).length, of: DETAILS.length },
  };
}
export async function primeView(force = false) {
  if (!force && cache && Date.now() - cache.at < 5 * 60_000) return cache.v;
  const [v0, learned] = await Promise.all([build(), import('./appris.js').then(m => m.learned()).catch(() => [])]), v = { ...v0, learned: learned.map(f => ({ id: f.id, text: f.text, proof: f.proof })) }; cache = { at: Date.now(), v }; return v;
}
export async function detailDone(id: string, on: boolean): Promise<void> {
  if (!DETAILS.some(d => d.id === id)) throw new Error('détail inconnu');
  const s = await read(); s.done = { ...s.done }; if (on) s.done[id] = localNow().date; else delete s.done[id];
  await kvPut(KEY, s); cache = null;
}
/** Sa date de départ telle qu'il l'a dite, ou null s'il n'en a jamais donné. */
export async function departDate(): Promise<string | null> { return (await kvJson<Partial<State>>(KEY, {})).depart ?? null; }
/** La date a changé (depart.ts) : étapes de l'année, objectif physique et note de FORME suivent. */
export async function moveDepart(date: string): Promise<void> {
  const s = await read(); s.depart = date; await kvPut(KEY, s); cache = null;
  const g = await kvJson<{ note?: string } | null>('kouider:forme:goals', null), note = g?.note?.replace(/(d[ée]part[^.\n]{0,25}?)\b\d{1,2}\/\d{1,2}\/\d{4}\b/i, (_m, a: string) => `${a}${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)}`);
  await (await import('./forme-goals.js')).setGoalPrefs('kouider', { wantBy: date, ...(note && note !== g?.note ? { note } : {}) });
}
/** Date choisie dans l'app ou donnée par un cerveau : même chemin que « je pars le … » dit sur Telegram. */
export async function setDepart(date: string, back?: string | null, sure = true): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || (back && (!/^\d{4}-\d{2}-\d{2}$/.test(back) || Number.isNaN(Date.parse(back))))) return '❌ Donne-moi une vraie date (exemple : le 20 juin 2027).';
  return (await import('./depart.js')).applyDepart({ date, back, sure });
}

// ── Textes ───────────────────────────────────────────────────────────────────
export async function primeText(): Promise<string> {
  const v = await primeView(), ph = v.phases.find(p => p.now)!, step = v.ladder?.steps[v.ladder.level];
  return [`🎯 NOUVEL HOMME 2027 : ${v.before ? `ça commence le ${fmt(v.start)}, ` : ''}départ dans ${v.left} jours (${fmt(v.depart)})`,
    `Étape « ${ph.title} », jusqu’au ${fmt(ph.to)}. ${ph.body} Côté FIK : ${ph.work}`,
    v.lever ? `\n👉 Ce qui change le plus, maintenant : ${v.lever.title}. ${v.lever.why}` : '',
    v.week ? `\nCette semaine : ${v.week.met}/${v.week.of} objectifs tenus, ${v.week.daysLeft} jour(s) devant toi.\n${v.week.rows.map(r => `${r.state === 'ok' ? '✅' : r.state === 'inconnu' ? '▫️' : r.state === 'possible' ? '🟢' : '🟠'} ${r.label} : ${r.shown} (${r.dir === 'min' ? 'objectif' : 'au plus'} ${r.goal})`).join('\n')}` : '',
    `\nToi depuis le ${fmt(v.since)} : ${v.body.map(b => `${b.label} ${b.now}${b.change ? ` (${b.change})` : ''}`).join(' · ')}`,
    step ? `\n🚀 Entrepreneur, marche ${v.ladder!.level + 1} sur ${v.ladder!.steps.length} : ${step.title}, ${n1(step.now)} sur ${n1(step.target)} ${step.unit}. ${step.how}` : '',
    `\n🔎 Le détail de la semaine : ${v.detail.title}. ${v.detail.text}`].filter(Boolean).join('\n');
}
/** Une ligne lue par TOUS les cerveaux (Telegram, appels, coach FORME) : même cap partout. Lecture légère. */
export async function primeLine(): Promise<string> {
  const s = await read(), t = localNow().date; if (t > s.depart) return '';
  const p = phaseAt(phasesFor(s.start, s.depart), t), d = detailFor(s.start, t);
  return `NOUVEL HOMME 2027 (son cap, à servir dans chaque conseil sport, santé, argent, FIK, famille) : grand départ vers le ${fmt(s.depart)} ${s.depart.slice(0, 4)} (J-${gap(t, s.depart)} : ce n’est plus l’Aïd), changement voulu au plus vite. Étape « ${p.title} » jusqu’au ${fmt(p.to)} : ${p.body} FIK : ${p.work} Détail de la semaine : ${d.title}. Rappelle-toi : un conseil à la fois, mesuré, jamais un reproche ; son programme complet = outil ma_semaine action nouvel_homme.\n${await import('./depart.js').then(m => m.departLine()).catch(() => '')}`.trim();
}
/** Dans LE message du dimanche (via MA SEMAINE+), jamais un message de plus. */
export async function primeSunday(nextMonday: string): Promise<string> {
  const s = await read(); if (nextMonday > s.depart) return '';
  const l = phasesFor(s.start, s.depart), p = phaseAt(l, nextMonday), d = detailFor(s.start, nextMonday);
  return `🎯 NOUVEL HOMME 2027 : J-${gap(nextMonday, s.depart)}, étape « ${p.title} ». ${p.body}\n🔎 Le détail de la semaine : ${d.title}. ${d.text}${await import('./depart.js').then(m => m.departNudge(nextMonday)).catch(() => '')}`;
}
/** Dans le message du matin, seulement le jour où une étape commence. */
export async function primeMorning(date: string): Promise<string> {
  await import('./depart.js').then(m => m.departRetry()).catch(e => console.warn('[depart]', e instanceof Error ? e.message : e));
  const s = await read(), l = phasesFor(s.start, s.depart), p = l.find(x => x.from === date) ?? (date === s.depart ? null : undefined);
  if (p === undefined) return '';
  if (p === null) return `\n🕊️ C’est le jour du départ. Regarde tes photos du 1er janvier avant de partir.`;
  return p.id === l[0]!.id
    ? `\n🎯 Ton nouveau toi commence aujourd’hui : ${gap(date, s.depart)} jours jusqu’au départ. Première étape, « ${p.title} » : ${p.body} Ce matin, une seule chose : tes photos repères et ta pesée.`
    : `\n🎯 Nouvelle étape, « ${p.title} », jusqu’au ${fmt(p.to)} : ${p.body}`;
}
