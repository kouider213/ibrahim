/**
 * LEXIQUE DES VOCAUX (veille 13/12/2026, Gemini Transcribe 1) — les noms que la reconnaissance vocale écorchait
 * (« Dzarik, ça va ? Pod9 », « Adéblu », le nom d'un proche devenu « Werybov ») sont donnés d'avance au moteur :
 * mots fixes + voitures du parc + personnes connues + clients récents + mots appris (outil mots_vocaux).
 * Sert aux vocaux Telegram / app (transcribe.ts), aux vocaux des clients et aux appels (Gemini Live, call.ts).
 * Les noms de personnes viennent de la base, jamais du code (repo public).
 */
import { supabase } from './supabase.js';
import { kvJson, kvPut } from './ai-util.js';
import { kvGetStrict } from './app-store.js';

const KEY = 'stt:mots';
const IGNORE = 'stt:ignore';   // noms enregistrés MAL ENTENDUS (fiche d'un proche créée à partir d'un vocal mal compris) : jamais resoufflés
const FIXED = ['Dzaryx', 'Kouider', 'Houari', 'Ibrahim', 'Fatima', 'FIK', 'FIK Conciergerie', 'FIK Sites', 'Sitek', 'Oran', 'Es-Sénia',
  'WhatsApp', 'TikTok', 'AdBlue', 'Basic-Fit', 'VELO', 'Air Algérie', 'Ouedkniss', 'BaridiMob'];
/** Vocal d'un client : seulement ce qu'un client peut dire (pas les proches de Kouider). */
const CLIENT_FIXED = ['FIK Conciergerie', 'Kouider', 'Houari', 'Oran', 'Es-Sénia', 'aéroport d\'Oran', 'caution', 'Air Algérie'];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
/** Nom utilisable : 3 à 40 caractères, au moins 3 lettres, pas un numéro ni un mail ; sans « — détail » ni parenthèses. */
export function cleanWord(s: unknown): string {
  const t = String(s ?? '').replace(/\(.*?\)/g, ' ').split(/\s[—–-]\s|[,;/|]/)[0]!.replace(/\s+/g, ' ').trim();
  return t.length >= 3 && t.length <= 40 && !/@|\d{4,}/.test(t) && (t.match(/\p{L}/gu) ?? []).length >= 3 ? t : '';
}
export function uniq(words: unknown[], max: number): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const w of words.map(cleanWord)) { const n = norm(w); if (w && !seen.has(n)) { seen.add(n); out.push(w); } if (out.length >= max) break; }
  return out;
}

/** « Dacia Duster » en bloc faisait entendre « Dacia » tout court (test 13/12) → le nom que les gens disent : « Duster », « Clio 4 ». */
export function carWord(name: string): string {
  const short = name.split(/\s[—–-]\s/)[0]!.replace(/\b(dacia|fiat|renault|mercedes|citro[eë]n|hyundai|diesel|essence|\d+ places)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return cleanWord(short) || cleanWord(name);
}

let cache: { at: number; mine: string[]; client: string[] } | null = null;

async function build(): Promise<{ mine: string[]; client: string[] }> {
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
  const [learned, ignored, people, cars, books] = await Promise.all([
    kvJson<string[]>(KEY, []),
    kvJson<string[]>(IGNORE, []),
    kvJson<Array<{ name: string; aka?: string[] }>>('people', []),
    supabase.from('cars').select('name').limit(60).then(r => (r.data ?? []) as Array<{ name: string }>),
    supabase.from('bookings').select('client_name').gte('end_date', since).order('start_date', { ascending: false }).limit(60)
      .then(r => (r.data ?? []) as Array<{ client_name: string }>),
  ]);
  const carNames = cars.map(c => carWord(c.name));
  const bad = new Set(ignored.map(norm));
  const ok = (w: unknown) => !bad.has(norm(cleanWord(w)));
  // Google : meilleur résultat avec ~100 mots au plus → l'ordre compte (appris, proches, voitures, puis clients)
  return {
    mine: uniq([...FIXED, ...learned, ...people.flatMap(p => [p.name, ...(p.aka ?? [])]), ...carNames, ...books.map(b => b.client_name)].filter(ok), 100),
    client: uniq([...CLIENT_FIXED, ...carNames], 50),
  };
}

/** Lexique prêt (gardé 10 min). Ne bloque jamais un vocal : base lente ou en panne → mots fixes. */
export async function sttVocab(client = false): Promise<string[]> {
  if (!cache || Date.now() - cache.at > 600_000) {
    const fresh = await Promise.race([build().catch(() => null), new Promise<null>(r => { setTimeout(() => r(null), 1500).unref(); })]);
    if (fresh) cache = { at: Date.now(), ...fresh };
  }
  return client ? cache?.client ?? CLIENT_FIXED : cache?.mine ?? FIXED;
}

/** Outil mots_vocaux : « apprends le nom Chéraga », « non, j'ai dit X pas Y », « quels mots tu connais ? » */
export async function motsVocauxTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'add');
  let learned: string[];
  // lecture stricte : une panne de la base ne doit jamais effacer les mots déjà appris
  try { learned = JSON.parse((await kvGetStrict(KEY)) ?? '[]') as string[]; } catch { return '❌ Je n\'arrive pas à lire mon lexique pour l\'instant, redis-le-moi dans une minute.'; }
  if (action === 'list') {
    cache = null;
    const all = await sttVocab();
    return `🎤 ${all.length} noms donnés d'avance à mon oreille (voitures, proches, clients récents : tout seul).\nAppris avec toi : ${learned.length ? learned.join(', ') : 'aucun pour l\'instant'}.`;
  }
  const raw = Array.isArray(input['mots']) ? input['mots'] : String(input['mots'] ?? '').split(/[,;\n]/);
  const words = uniq(raw, 20);
  if (!words.length) return '❌ Quel mot ou quel nom ? (au moins 3 lettres)';
  const keys = new Set(words.map(norm));
  const rest = learned.filter(w => !keys.has(norm(w)));
  let ignored: string[];
  try { ignored = JSON.parse((await kvGetStrict(IGNORE)) ?? '[]') as string[]; } catch { return '❌ Je n\'arrive pas à lire mon lexique pour l\'instant, redis-le-moi dans une minute.'; }
  const kept = ignored.filter(w => !keys.has(norm(w)));
  if (action === 'remove') {
    await kvPut(KEY, rest); await kvPut(IGNORE, [...words, ...kept].slice(0, 60)); cache = null;   // même s'il vient d'une fiche ou d'un client
    return `✅ Retiré de mon oreille : ${words.join(', ')}.`;
  }
  if (kept.length !== ignored.length) await kvPut(IGNORE, kept);
  await kvPut(KEY, [...words, ...rest].slice(0, 60)); cache = null;   // les plus récents d'abord
  return `✅ Retenu : ${words.join(', ')}. Je le reconnaîtrai dans tes vocaux et au téléphone.`;
}
