/**
 * 27/12 : les votes du duel. La pub demande « mets ton numéro en commentaire » → on compte les numéros (sans déranger Kouider
 * pour chaque « 2 »), puis on lui propose la pub « Vous avez choisi ». Uniquement de vrais votes : une voix par personne, la dernière compte.
 */
import { kvGet, kvSet } from '../integrations/app-store.js';
import type { VCar, VScene, VScript } from './pub-variety.js';

export interface Duel { id: string; title: string; at: string; nums: Array<{ n: number; car: string; name: string }>; posted?: string; votes: Record<string, number[]>; told?: boolean }
const KEY = 'pub:duels', LIVE = 21 * 86_400_000, MIN_VOTERS = 3;
const plain = (s: string) => s.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f\u20e3\ufe0f]/g, '').toLowerCase().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** Les numéros d'une pub duel, pris dans son script. */
export function duelNums(scenes: Array<Record<string, unknown>>): Duel['nums'] {
  return scenes.filter(s => s['type'] === 'duel').flatMap(s => [s['a'], s['b']] as string[][]).filter(x => Array.isArray(x) && Number(x[2]) > 0)
    .map(x => ({ n: Number(x[2]), car: x[0]!, name: x[1]! }));
}
/** « 2 », « le 4 ! », « 1 et 3 », « 2️⃣ », « team jogger » = vote. Une question ou une vraie phrase n'en est jamais un. */
export function voteOf(text: string, nums: Duel['nums']): number[] | null {
  if (!nums.length || /[?؟]/.test(text)) return null;
  const t = plain(text).replace(/n\s*°/g, ' ').replace(/[^a-z0-9\u0600-\u06ff']+/g, ' ').trim();
  if (!t || t.length > 40) return null;
  const s = t.replace(/^(?:(?:moi|team|je|j'|prends?|choisis|vote|pour|le|la|numero|num|no|c'est|sans hesiter|direct|option) ?)+(?=[a-z0-9])/, '')
    .replace(/(?: (?:direct|sans hesiter|bien sur|evidemment|pour moi|oblige|khoya|khouya|frere|svp|bla mzia))+$/, '').trim();
  if (/^[1-9](?:(?: et | ou | )?[1-9])*$/.test(s) && !/^\d{2,}$/.test(s)) {
    const l = [...new Set((s.match(/\d/g) ?? []).map(Number))];
    // « 1 et 2 » = les deux voitures du même duel : pas un choix
    return l.every(n => nums.some(x => x.n === n)) && !l.some(n => n % 2 === 1 && l.includes(n + 1)) ? l : null;
  }
  const hit = nums.filter(x => { const n = plain(x.name).replace(/ \d places$/, ''); return s === n || (s.length >= 4 && n.split(' ').includes(s)); });
  return hit.length === 1 ? [hit[0]!.n] : null;
}
export function tally(d: Duel): { voters: number; rank: Array<{ n: number; car: string; name: string; v: number }>; tie: boolean } {
  const all = Object.values(d.votes), rank = d.nums.map(x => ({ ...x, v: all.filter(l => l.includes(x.n)).length })).sort((a, b) => b.v - a.v);
  return { voters: all.length, rank, tie: rank.length > 1 && rank[0]!.v === rank[1]!.v };
}

export async function duels(): Promise<Duel[]> { try { return JSON.parse((await kvGet(KEY)) ?? '[]') as Duel[]; } catch { return []; } }
let chain: Promise<unknown> = Promise.resolve();
/** Une écriture à la fois : deux commentaires au même moment ne s'effacent pas. */
function change<T>(f: (l: Duel[]) => Promise<T> | T): Promise<T> {
  const p = chain.then(async () => { const l = await duels(), r = await f(l); await kvSet(KEY, JSON.stringify(l.slice(0, 12)), 90 * 86_400); return r; });
  chain = p.catch(() => {}); return p;
}
export async function rememberDuel(id: string, title: string, scenes: Array<Record<string, unknown>>): Promise<void> {
  const nums = duelNums(scenes); if (!nums.length) return;
  await change(l => { l.unshift({ id, title, at: new Date().toISOString(), nums, votes: {} }); });
}
/** Le duel en ligne : publié par Dzaryx (même id), sinon le dernier fabriqué juste avant une publication (« j'ai partagé la pub », sa musique ajoutée). */
async function markLive(l: Duel[]): Promise<Duel | undefined> {
  const posted = JSON.parse((await kvGet('pub:posted').catch(() => null)) ?? '[]') as Array<{ id?: string; title?: string; at: string }>;
  for (const d of l) if (!d.posted) d.posted = (posted.find(p => p.id === d.id) ?? posted.find(p => p.title === d.title && p.at > d.at && !l.some(x => x !== d && (x.posted === p.at || x.id === p.id))))?.at;
  return l.filter(d => d.posted && Date.now() - Date.parse(d.posted) < LIVE).sort((a, b) => b.posted!.localeCompare(a.posted!))[0];
}
/** true = c'était un vote, compté en silence. */
export async function takeVote(who: string, text: string): Promise<boolean> {
  if (text.length > 60 || !(await duels()).length) return false;
  return change(async l => {
    const d = await markLive(l), v = d && voteOf(text, d.nums);
    if (!d || !v) return false;
    d.votes[who.trim().toLowerCase().slice(0, 60)] = v; return true;
  });
}
const voices = (n: number) => `${n} voix`;
export async function duelText(): Promise<string> {
  const l = await duels(), d = await markLive(l);
  if (!d) return l.length ? 'Le dernier duel n\'est pas encore publié sur TikTok, donc aucun vote.' : 'Aucun duel publié pour l\'instant. Dis « fais une pub duel » et je t\'en prépare un.';
  const t = tally(d);
  if (!t.voters) return 'Le duel est en ligne, mais personne n\'a encore voté en commentaire.';
  return `🗳️ Duel TikTok : ${t.voters} votant${t.voters > 1 ? 's' : ''}\n${t.rank.map(x => `• n°${x.n} ${x.name} : ${voices(x.v)}`).join('\n')}${t.voters < MIN_VOTERS ? `\nIl faut au moins ${MIN_VOTERS} votants pour faire la pub du résultat.` : t.tie ? '\nÉgalité en tête pour le moment.' : '\nDis « fais la pub du résultat » quand tu veux.'}`;
}
/** 48 h après la publication, avec assez de vrais votes et une gagnante claire : une seule proposition à Kouider. */
export async function offerDuelResult(): Promise<void> {
  const t = await change(async l => {
    const d = await markLive(l); if (!d || d.told || Date.now() - Date.parse(d.posted!) < 48 * 3_600_000) return null;
    const r = tally(d); if (r.voters < MIN_VOTERS || r.tie) return null;
    d.told = true; return r;
  });
  if (!t) return;
  await (await import('../integrations/conscience.js')).createDecision(`🗳️ Ton duel TikTok a sa gagnante : ${t.rank[0]!.name}, ${voices(t.rank[0]!.v)} (${t.voters} votants). Je fais la pub « Vous avez choisi » pour leur répondre ?`,
    [{ label: '🎬 Oui, fais-la', tool: 'video_studio', input: { action: 'pub_mg', pub_format: 'resultat' } }, { label: 'Non merci', say: 'D\'accord, pas de pub du résultat.' }], true);
}
export const RESULT_ASK = /r[ée]sultats? (?:du|des|de mon|de la pub) (?:duels?|votes?)|pub (?:du|avec le) r[ée]sultat|gagnante du duel/i;
/** La pub du résultat. Texte = la raison pour laquelle elle est impossible. */
export async function resultScript(cars: VCar[], line: (c: VCar) => string, end: string, foot: string): Promise<VScript | string> {
  const d = await markLive(await duels()); if (!d) return 'Aucun duel n\'est en ligne en ce moment : il faut d\'abord publier une pub duel.';
  const t = tally(d);
  if (t.voters < MIN_VOTERS) return `Il n'y a que ${t.voters} votant${t.voters > 1 ? 's' : ''} pour l'instant, il en faut au moins ${MIN_VOTERS}. Je ne vais pas inventer un résultat.`;
  if (t.tie) return 'C\'est une égalité en tête pour le moment : attends encore un peu et je ferai la pub.';
  const w = t.rank[0]!, car = cars.find(c => c.id === w.car); if (!car) return `${w.name} a gagné, mais je ne trouve plus sa fiche : la pub n'est pas possible.`;
  const fem = /^(clio|fiat|mercedes|sandero|i10|audi|peugeot|golf)/i.test(car.name), said = w.name.replace(/ \d PLACES$/, '').toLowerCase().replace(/\b([a-z])/g, m => m.toUpperCase()).replace(/\bI10\b/, 'i 10');
  const scenes: VScene[] = [
    { k: 'r1', type: 'mots', say: 'Vous avez voté. Et la gagnante, c\'est…' },
    { k: 'r2', type: 'photo', bg: `car:${car.id}`, l1: 'VOUS AVEZ CHOISI', l2: w.name, cap: true, say: `${fem ? 'La' : 'Le'} ${said} ! Merci à tous.` },
    { k: 'r3', type: 'mots', say: line(car) },
    { k: 'cta', type: 'cta', look: 'or', bg: `car:${car.id}`, cars: [car.id], l1: 'TU AVAIS VOTÉ', l2: 'POUR ELLE ?', foot, say: `Tu avais voté pour elle ? ${end}` },
  ];
  return { title: `Vous avez choisi : ${said}`, caption: `Vous avez voté, voici votre gagnante 🏆\nTu aurais pris laquelle ? Dis-le en commentaire 👇\nLocation voiture Oran, clés remises à l'aéroport.`,
    hashtags: ['#locationvoitureoran', '#oran', '#algerie', '#diaspora', '#aeroportoran', '#fikconciergerie'], scenes };
}
