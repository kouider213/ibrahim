/**
 * VARIÉTÉ DES PUBS (27/12, Kouider : « c'est toujours le même thème, le même style » + « qu'il regarde ce qui marche le mieux sur les réseaux »).
 * 1. Cinq formats écrits PAR LE CODE avec les vraies fiches et les vraies conditions : duel, devine, vrai ou faux, carte d'embarquement, mots géants.
 *    Rien d'inventé, et ils marchent même quand les cerveaux gratuits sont saturés.
 * 2. Choix du format : jamais un des 4 derniers ; les mécaniques qui font le plus de vues (TikTok « Véhicules » + YouTube Shorts de location) pèsent plus lourd.
 * 3. Habillage (passage, fin) et thème changent aussi à chaque pub.
 */
import type { Cond } from '../integrations/agencies-core.js';
import { pubFoot } from './pub-cond.js';

export interface VCar { id: string; name: string; category: string; seats?: number | null; transmission?: string | null }
export interface VScene { k: string; type: string; say: string; [f: string]: unknown }
export interface VScript { title: string; caption: string; hashtags: string[]; scenes: VScene[] }
export interface Seen { desc: string; plays: number; net: 'TikTok' | 'YouTube'; author?: string }

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const word = (s: string) => plain(s).replace(/[^a-z0-9]/g, '');
const pick = <T,>(l: T[], rnd: () => number): T => l[Math.floor(rnd() * l.length)]!;
const shuffle = <T,>(l: T[], rnd: () => number): T[] => l.map(x => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);

// ── Ce qui marche : on lit la MÉCANIQUE d'une vidéo dans son titre, jamais son texte ni sa musique ──
export const MECHANICS: Array<{ id: string; name: string; re: RegExp; formats: string[] }> = [
  { id: 'choix', name: 'faire choisir', re: /\b(laquelle|lequel|tu (?:le |la )?prends|tu pr[ée]f[èe]res|versus|vs|ou bien|which one)\b/i, formats: ['duel'] },
  { id: 'devine', name: 'faire deviner', re: /\b(devine[zr]?|guess|trouve[zr]? (?:la|le)|quelle voiture)\b/i, formats: ['devine'] },
  { id: 'verite', name: 'démonter une idée reçue', re: /\b(vrai|faux|mythe|pi[èe]ges?|arnaques?|erreurs?|ce qu['’]il faut savoir|saviez|savais|pourquoi|c['’]est malin|vraie cause|avant de)\b/i, formats: ['mythe', 'question'] },
  { id: 'combien', name: 'répondre à « combien »', re: /\b(combien|co[ûu]te|prix|cher)\b/i, formats: ['question', 'mythe'] },
  { id: 'vecu', name: 'montrer un moment vécu', re: /\b(pov|quand (?:tu|on)|a[ée]roport|arriv[ée]e|r[ée]cup[ée]r|livraison|cl[ée]s|bled|atterri)\b/i, formats: ['billet', 'pov'] },
  { id: 'liste', name: 'faire une liste', re: /(?:^|\s)(?:\d{1,2}|trois|cinq|dix) (?:voitures?|raisons?|choses?|bruits?|erreurs?|astuces?|conseils?)\b/i, formats: ['flotte', 'mots'] },
  { id: 'surprise', name: 'créer la surprise', re: /\b(surprise|incroyable|imagine[zr]?|et si|j['’]offre|cadeau)\b/i, formats: ['devine', 'mots'] },
];
export interface Mech { id: string; name: string; formats: string[]; n: number; best: Seen; share: number }
/** Classe les mécaniques : meilleure vidéo de chacune, ramenée à son réseau (1 M de vues TikTok ≠ 1 M de vues Shorts de niche). */
export function rankMechanics(seen: Seen[]): Mech[] {
  const max = { TikTok: 1, YouTube: 1 };
  for (const s of seen) max[s.net] = Math.max(max[s.net], s.plays);
  const score = (s: Seen) => Math.log10(1 + s.plays) / Math.log10(1 + max[s.net]);
  return MECHANICS.flatMap(m => {
    const l = seen.filter(s => m.re.test(s.desc.replace(/#\S+/g, ' ')));
    if (!l.length) return [];
    const best = [...l].sort((a, b) => score(b) - score(a))[0]!;
    return [{ id: m.id, name: m.name, formats: m.formats, n: l.length, best, share: score(best) + Math.min(l.length, 5) * 0.08 }];
  }).sort((a, b) => b.share - a.share);
}
const kv = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1000 ? `${Math.round(n / 1000)} k` : String(n);
export const mechText = (m: Mech): string => `${m.name} (ex. ${m.best.net} : « ${m.best.desc.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 70)} », ${kv(m.best.plays)} vues)`;

/** YouTube Shorts « location voiture » en Algérie et en France : page de recherche publique, sans compte. [] si YouTube refuse. */
export async function ytShorts(): Promise<Seen[]> {
  const out: Seen[] = [];
  for (const q of ['location voiture oran shorts', 'location voiture algerie aeroport shorts', 'location voiture shorts']) {
    const h = await fetch(`https://www.youtube.com/results?hl=fr&gl=FR&search_query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140 Safari/537.36', Cookie: 'SOCS=CAI', 'Accept-Language': 'fr' } }).then(r => r.text()).catch(() => '');
    out.push(...parseShorts(h));
  }
  // « on a saisi mon argent à l'aéroport » n'est pas notre métier
  return out.filter(x => /locat|lou(?:er|eur|é)|voiture|clio|duster/i.test(x.desc)).filter((x, i, a) => a.findIndex(y => y.desc === x.desc) === i).sort((a, b) => b.plays - a.plays).slice(0, 40);
}
export function parseShorts(html: string): Seen[] {
  return [...html.matchAll(/"accessibilityText":"((?:[^"\\]|\\.)*?), ([\d\s,.\u00a0\u202f]+)(mille|million|millions|k|M)?[\s\u00a0\u202f]*(?:de )?vues?, il y a/g)].map(m => {
    let t = m[1]!; try { t = JSON.parse(`"${m[1]}"`) as string; } catch { /* brut */ }
    const n = Number(m[2]!.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')) * (/mille|k/.test(m[3] ?? '') ? 1000 : /^m/i.test(m[3] ?? '') ? 1e6 : 1);
    return { desc: t.replace(/\b0\d(?:[ .]?\d\d){4}\b/g, '').slice(0, 160), plays: Math.round(n) || 0, net: 'YouTube' as const };
  }).filter(x => x.plays > 0);
}

// ── Choix du format ──
export const CODE_FORMATS = ['duel', 'devine', 'mythe', 'billet', 'mots'];
/** Jamais un des 4 derniers formats. Ensuite tirage au sort pondéré : jamais fait = +2, mécanique qui marche = jusqu'à +3. */
export function pickFormat(all: string[], history: string[], mech: Mech[], rnd: () => number = Math.random): string {
  const last = history.slice(0, 4);
  const free = all.filter(f => !last.includes(f));
  const pool = (free.length ? free : all).map(f => {
    const i = mech.findIndex(m => m.formats.includes(f));
    return { f, w: 1 + (history.includes(f) ? 0 : 2) + (i >= 0 ? Math.max(0, 3 - i) : 0) };
  });
  let r = rnd() * pool.reduce((s, x) => s + x.w, 0);
  for (const x of pool) { r -= x.w; if (r <= 0) return x.f; }
  return pool[pool.length - 1]!.f;
}
export interface Look { trans: 'lame' | 'or' | 'zoom'; end: '' | 'or' | 'studio' }
export function nextLook(last: Look | null, rnd: () => number = Math.random): Look {
  const t = (['lame', 'or', 'zoom'] as const).filter(x => x !== last?.trans), e = (['', 'or', 'studio'] as const).filter(x => x !== last?.end);
  return { trans: pick([...t], rnd), end: pick([...e], rnd) };
}
/** Un thème différent à chaque pub pour les formats écrits par le cerveau. */
export const THEMES: Array<{ id: string; text: string; until?: (d: Date) => boolean }> = [
  { id: 'famille', text: 'venir en famille avec les enfants et beaucoup de valises' }, { id: 'weekend', text: 'un court séjour à deux à Oran' },
  { id: 'mariage', text: 'un mariage au bled : la voiture des mariés et celle des invités' }, { id: 'route', text: 'rouler dans toute l\'Algérie, au-delà d\'Oran' },
  { id: 'nuit', text: 'le vol qui arrive tard le soir ou qui a du retard' }, { id: 'parents', text: 'rendre visite aux parents et les emmener partout' },
  { id: 'travail', text: 'un déplacement professionnel à Oran' }, { id: 'ville', text: 'une petite voiture facile à garer en ville' },
  { id: 'liberte', text: 'ne plus dépendre du cousin, du taxi ou du bus' }, { id: 'confiance', text: 'louer à distance sans mauvaise surprise : tout est écrit à l\'avance' },
];
export function nextTheme(used: string[], rnd: () => number = Math.random): (typeof THEMES)[number] {
  const free = THEMES.filter(t => !used.slice(0, 6).includes(t.id));
  return pick(free.length ? free : THEMES, rnd);
}

// ── Les cinq formats écrits par le code ──
export const END = 'Réserve sur fik conciergerie point com.';
const short = (n: string) => n.replace(/\s*[—-]\s*mariage$/i, '').replace(/\b(essence|diesel)\b/gi, '').replace(/\s+/g, ' ').trim();
const spoken = (n: string) => short(n).replace(/\bi10\b/i, 'i 10').replace(/\bCLS\b/, 'C L S');
const label = (c: VCar) => { const s = short(c.name).toUpperCase(); return (c.seats ?? 5) >= 7 && !/PLACES/.test(s) ? `${s} ${c.seats} PLACES` : s; };
const fem = (n: string) => /^(clio|fiat|mercedes|sandero|i10|audi|peugeot|golf)/i.test(n);
const art = (c: VCar) => `${fem(c.name) ? 'la' : 'le'} ${spoken(c.name)}`;
const cueOf = (c: VCar, say: string) => { const ws = say.split(/\s+/).map(word); return spoken(c.name).split(' ').map(word).find(w => w.length >= 3 && ws.filter(x => x.includes(w)).length === 1) ?? ''; };

function duel(cars: VCar[], rnd: () => number): VScene[] | null {
  const by = (f: (c: VCar) => boolean) => shuffle(cars.filter(f), rnd);
  const small = by(c => /citadine/i.test(c.category)), suv = by(c => /suv/i.test(c.category)), big = by(c => (c.seats ?? 0) >= 7 || /familiale/i.test(c.category));
  const all: Array<[string, string, VCar | undefined, VCar | undefined]> = [
    ['UN WEEK-END À ORAN ?', 'Pour un week-end, tu prends quoi ?', small[0], suv[0]], ['AVEC TOUTE LA FAMILLE ?', 'En famille, tu prends quoi ?', big[0], big[1]],
    ['POUR LA ROUTE ?', 'Pour la route, tu prends quoi ?', suv[1] ?? suv[0], big[0]], ['POUR LA VILLE ?', 'Pour la ville, tu prends quoi ?', small[1], small[2]],
    ['TU PRENDS LAQUELLE ?', 'Franchement, tu prends quoi ?', suv[0], suv[1]],
  ];
  const out: VScene[] = [], seen = new Set<string>();
  for (const [title, start, a, b] of shuffle(all, rnd)) {
    if (!a || !b || a.id === b.id || seen.has(a.id) || seen.has(b.id)) continue;
    const la = art(a), say = `${la.charAt(0).toUpperCase()}${la.slice(1)}, ou ${art(b)} ? ${start}`,   // les deux voitures dans les 2 premières secondes
      cues = [cueOf(a, say), cueOf(b, say)];
    if (!cues[0] || !cues[1] || cues[0] === cues[1]) continue;
    seen.add(a.id); seen.add(b.id);
    out.push({ k: `d${out.length}`, type: 'duel', title, a: [a.id, label(a), String(out.length * 2 + 1)], b: [b.id, label(b), String(out.length * 2 + 2)], cues, say });
    if (out.length === 2) break;
  }
  if (!out.length) return null;
  return [...out, { k: 'cta', type: 'cta', nums: true, cars: out.flatMap(o => [(o.a as string[])[0], (o.b as string[])[0]]), l1: 'TON NUMÉRO', l2: 'EN COMMENTAIRE', say: `Mets ton numéro en commentaire ! ${END}` }];
}
export const carLine = (c: VCar): string => {
  const auto = /auto/i.test(c.transmission ?? '');
  const l = [auto ? 'Boîte automatique' : '', (c.seats ?? 0) >= 7 ? `${c.seats === 9 ? 'neuf' : 'sept'} places` : '', /citadine/i.test(c.category) ? 'facile à garer à Oran' : /suv/i.test(c.category) ? 'haute et confortable sur la route' : /familiale/i.test(c.category) ? 'de la place pour les valises' : 'elle fait tourner les têtes'].filter(Boolean);
  const s = l.join(', '); return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
};
function devine(c: VCar, rnd: () => number): VScene[] | null {
  const say = `${pick(['Tu as trois secondes pour deviner cette voiture.', 'Regarde bien. C\'est quelle voiture ?', 'Personne ne trouve du premier coup.'], rnd)} Trois, deux, un… ${art(c)} !`, cue = cueOf(c, say);
  if (!cue) return null;
  return [{ k: 'dv', type: 'devine', title: 'DEVINE LA VOITURE', car: c.id, label: label(c), cues: [cue], say }, { k: 'mt', type: 'mots', say: carLine(c) },
    { k: 'cta', type: 'cta', look: 'studio', bg: `car:${c.id}`, l1: 'TU AVAIS', l2: 'TROUVÉ ?', say: `Tu avais trouvé ? ${END}` }];
}
/** Chaque affirmation dépend des conditions en vigueur : si elles changent, la phrase change ou disparaît. */
export function myths(c: Cond): Array<{ claim: string; say: string; ok: boolean }> {
  const f = (claim: string, q: string, ok: boolean) => ({ claim, say: `${q} ${ok ? 'Oui, ça c\'est vrai !' : 'Eh non, c\'est faux !'}`, ok });
  return [
    c.deposit ? null : f('IL FAUT LAISSER UNE CAUTION', 'Il faut laisser une caution ?', false),
    c.km_day ? null : f('LES KILOMÈTRES SONT LIMITÉS', 'Les kilomètres sont limités ?', false),
    c.insurance === 'none' ? null : f('L\'ASSURANCE EST EN PLUS', 'L\'assurance est en plus ?', false),
    f('ON SUIT TON VOL, MÊME EN RETARD', 'Ton vol a du retard, on t\'attend ?', true),
    f('TU DOIS RESTER À ORAN', 'Tu dois rester à Oran ?', false),
    f('ON TE REMET LES CLÉS À L\'AÉROPORT', 'On te donne les clés à l\'aéroport ?', true),
    f('ON TRAVAILLE 7 JOURS SUR 7', 'On travaille aussi le week-end ?', true),
  ].filter((x): x is NonNullable<typeof x> => !!x);
}
function mythe(c: Cond, cars: VCar[], rnd: () => number): VScene[] {
  const all = shuffle(myths(c), rnd), l = [all.find(x => !x.ok)!, all.find(x => x.ok)!].filter(Boolean); l.push(all.find(x => !l.includes(x))!);
  const pics = shuffle(cars.filter(x => !/mariage/i.test(x.name)), rnd).map(x => x.id);
  return [...l.map((m, i) => ({ k: `m${i}`, type: 'mythe', claim: m.claim, verdict: m.ok ? 'vrai' : 'faux', dark: i % 2 === 1, step: `${i + 1}/3`, car: pics[i % pics.length], cues: [m.ok ? 'vrai' : 'faux'], say: m.say })),
    { k: 'cta', type: 'cta', cars: pics.slice(3, 5), l1: 'MAINTENANT', l2: 'TU SAIS', say: END }];
}
const FROM = [['ORY', 'Paris'], ['LYS', 'Lyon'], ['MRS', 'Marseille'], ['LIL', 'Lille'], ['TLS', 'Toulouse'], ['ALC', 'Alicante']];
function billet(c: VCar, rnd: () => number): VScene[] {
  return [{ k: 'bi', type: 'billet', title: 'LE VOL, C\'EST FAIT', from: pick(FROM, rnd), rows: [['VALISES PRÊTES', 'valises'], ['CADEAUX POUR LA FAMILLE', 'cadeaux'], ['ET LA VOITURE ?', 'voiture', 'non']],
    say: 'Billet, c\'est bon. Valises, c\'est bon. Cadeaux pour la famille, c\'est bon. Et la voiture ?' },
    { k: 'ph', type: 'photo', bg: `car:${c.id}`, l1: 'TES CLÉS', l2: 'À L\'AÉROPORT', cap: true, say: pick(['Nous, on te la remet dès la sortie de l\'aéroport.', 'On t\'attend avec les clés à la sortie de l\'aéroport.'], rnd) },
    { k: 'cta', type: 'cta', look: 'or', l1: 'IL MANQUE', l2: 'JUSTE ÇA', say: END }];
}
function mots(cond: Cond, c: VCar, rnd: () => number): VScene[] {
  const yes = [cond.deposit ? '' : 'Pas de caution.', cond.km_day ? '' : 'Pas de limite de kilomètres.', 'Pas de taxi à chercher.', 'Pas de cousin à appeler.'].filter(Boolean);
  return [{ k: 'm1', type: 'mots', say: `${pick(['Stop. Tu rentres à Oran ?', 'Écoute bien. Tu rentres à Oran ?', 'Tu atterris bientôt à Oran ?'], rnd)} ${shuffle(yes, rnd).slice(0, 3).join(' ')}` },
    { k: 'ph', type: 'photo', bg: `car:${c.id}`, l1: 'JUSTE', l2: 'TA VOITURE', cap: true, say: 'Juste ta voiture, et tes clés en main.' }, { k: 'cta', type: 'cta', l1: 'RÉSERVE', l2: 'AVANT DE PARTIR', say: `Réserve avant de partir. ${END}` }];
}
const NAMES: Record<string, string> = { duel: 'Tu prends laquelle ?', devine: 'Devine la voiture', mythe: 'Vrai ou faux : louer à Oran', billet: 'Le vol, c\'est fait', mots: 'Tu rentres à Oran ?' };
const CAPS: Record<string, string> = {
  duel: 'Tu prends laquelle ? 🚗 Mets ton numéro en commentaire 👇\nLocation voiture Oran, clés remises à l\'aéroport.', devine: 'Tu avais trouvé avant la fin ? 👀 Dis-le en commentaire.\nLocation voiture Oran, clés remises à l\'aéroport.',
  mythe: 'Louer une voiture à Oran : le vrai et le faux ✅❌\nQuelle question tu te poses encore ? Écris-la en commentaire.', billet: 'Billet ✅ Valises ✅ Voiture… ❓\nEnvoie-la à celui qui rentre avec toi et qui oublie toujours la voiture 😅', mots: 'Tu rentres bientôt à Oran ? Pense à ta voiture avant de partir ✈️\nLocation voiture aéroport Oran.' };
/** null = pas assez de voitures ou phrase impossible → un autre format est pris. */
export function codeScript(format: string, cars: VCar[], cond: Cond, look: Look, wish = '', rnd: () => number = Math.random): VScript | null {
  if (!cars.length) return null;
  const w = plain(wish), car = cars.find(c => { const s = plain(short(c.name)); return s.length >= 3 && w.includes(s); }) ?? pick(cars.slice(0, 6), rnd);
  const scenes = format === 'duel' ? duel(cars, rnd) : format === 'devine' ? [car, ...shuffle(cars, rnd)].reduce<VScene[] | null>((r, c) => r ?? devine(c, rnd), null) : format === 'mythe' ? mythe(cond, cars, rnd) : format === 'billet' ? billet(car, rnd) : format === 'mots' ? mots(cond, car, rnd) : null;
  if (!scenes) return null;
  const cta = scenes[scenes.length - 1]!;
  cta['foot'] = pubFoot(cond); cta['bg'] ??= `car:${car.id}`; if (cta['look'] === undefined && look.end) cta['look'] = look.end;
  return { title: NAMES[format]!, caption: CAPS[format]!, hashtags: ['#locationvoitureoran', '#oran', '#algerie', '#diaspora', '#aeroportoran', '#fikconciergerie'], scenes };
}
