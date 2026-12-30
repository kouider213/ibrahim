// MON MONDE — ce que l'enfant sait, son niveau dans chaque jeu, son temps, les photos et voix de la famille.
// Tout reste sur l'appareil ; la progression (sans photo ni voix) est aussi gardée sur le serveur quand Kouider est connecté.
import { WORDS, PLACES, PLACES_BABY, word, type Cat, type Word } from './words.ts';
import { mergeMonde, partsOf, total, type MPart, type MState } from './merge.ts';

export interface Known { n: number; ok: number; box: number; at: number }
export interface GameState { lvl: number; up: number; down: number; plays: number }
export type State = Omit<MState, 'lang' | 'mode' | 'parts' | 'says'> & { lang: 'fr' | 'dz' | 'both'; mode: 'auto' | 'petit' | 'grand'; parts: Record<string, MPart>; says: Record<string, { on: boolean; at: number }> };
const KEY = 'monde:1';
const DEF: State = { v: 1, name: '', born: '', lang: 'both', mode: 'auto', mic: false, minutes: 15, music: true, gifts: 0, giftsSeen: 0, stars: 0, words: {}, games: {}, days: {}, at: 0, parts: {}, says: {}, setAt: 0, gAt: 0 };
const full = (x: unknown): State => total({ ...DEF, ...(x as State), parts: partsOf({ ...DEF, parts: undefined, ...(x as Partial<MState>) }) }) as State;
const store = { get: (k: string): string => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* mémoire pleine : on continue à jouer */ } } };
export let S: State = { ...DEF, parts: {}, says: {} };
try { S = full(JSON.parse(store.get(KEY) || '{}')); } catch { /* première fois */ }
/** Ce que CE téléphone a gagné : l'autre a sa propre part, les deux s'additionnent. */
const DEV = store.get('monde:dev') || (() => { const d = Math.random().toString(36).slice(2, 10); store.set('monde:dev', d); return d; })();
const mine = (): MPart => (S.parts[DEV] ??= { t: 0, g: 0, d: {} });

const API = 'https://ibrahim-backend-production.up.railway.app/api/kid';
const qs = new URLSearchParams(location.search);
export const TEST = qs.has('test');
// lien famille (#famille=…) : gardé dans l'adresse pour que l'icône posée sur l'écran d'accueil le garde aussi
{ const m = /famille=([\w-]{20,60})/.exec(location.hash); if (m && !TEST) store.set('monde:famille', m[1]!); if (m || store.get('monde:famille')) document.querySelector('link[rel=manifest]')?.remove(); }
const owner = () => store.get('dz:device_token'), fam = () => store.get('monde:famille');
export const isFamily = () => !owner() && !!fam();
export const connected = () => !!(owner() || fam()) && !TEST;
const api = (path: string, init: RequestInit = {}) => fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: owner() ? `Bearer ${owner()}` : `Famille ${fam()}` } });
/** État du lien entre les téléphones, pour le coin des parents. */
export const link = { ok: false, at: 0, cut: false, count: 0 };
const linked = (r: Response) => { if (r.ok) { link.ok = true; link.cut = false; link.at = Date.now(); } else { link.ok = false; if (r.status === 401 || r.status === 403) link.cut = true; } return r.ok; };

let pushT = 0;
const keep = () => store.set(KEY, JSON.stringify(S));
/** Réunit avec ce que le serveur sait. Ce qui a été gagné ici pendant l'aller-retour n'est jamais perdu. */
const join = (d: State | null | undefined) => { if (d?.v === 1) { S = full(mergeMonde(d, S)); keep(); } };
export function save(): void {
  S.at = Date.now(); keep();
  if (!connected()) return;
  clearTimeout(pushT); pushT = window.setTimeout(() => { void push(); }, 4000);
}
async function push(): Promise<void> { try { const r = await api('/monde', { method: 'POST', body: JSON.stringify(S) }); if (linked(r)) join((await r.json() as { state?: State }).state); } catch { /* hors ligne : au prochain coup */ } }
/** Un réglage changé ici s'applique aussi à l'autre téléphone. */
export function saveSettings(): void { S.setAt = Date.now(); save(); }
/** Au démarrage et au retour dans le jeu : prénom, date de naissance et progression des deux téléphones réunies. */
export async function pull(): Promise<void> {
  if (!connected()) return;
  try {
    const r = await api('/monde'); if (!linked(r)) return;
    const d = await r.json() as { name?: string; born?: string; state?: State | null; liens?: number }; link.count = d.liens ?? link.count;
    join(d.state); if (!S.name && d.name) S.name = d.name; if (!S.born && d.born) S.born = d.born;
    save();
  } catch { /* hors ligne */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) void pull(); else if (connected() && pushT) { clearTimeout(pushT); pushT = 0; void push(); } });
/** Lien pour l'autre téléphone (Kouider seulement). */
export async function familyLink(cut = false): Promise<string> { const r = await api('/famille', { method: cut ? 'DELETE' : 'POST' }); if (!r.ok) throw new Error(String(r.status)); const d = await r.json() as { url?: string; liens?: number }; link.count = d.liens ?? 0; return d.url ?? ''; }
export function logSession(game: string, minutes: number, wins: number): void {
  if (connected() && !isFamily() && minutes >= 0.5) void api('/session', { method: 'POST', body: JSON.stringify({ game: `Mon monde : ${game}`, minutes, wins }) }).catch(() => {});
}

// ── Prénom dit par la vraie voix (fabriqué par le serveur, gardé sur l'appareil) ──
export async function nameClip(k: 'hi' | 'bravo' | 'night'): Promise<Blob | null> {
  const id = `name:${k}:${S.name}`, had = await idb.get(id); if (had) return had;
  if (!connected() || !S.name) return null;
  try { const r = await api(`/voice?k=${k}`); if (!r.ok) return null; const b = await r.blob(); if (b.size < 1500) return null; await idb.put(id, b); return b; } catch { return null; }
}

// ── Base de l'appareil : photos de famille, voix enregistrées ──
const db = new Promise<IDBDatabase | null>(res => { try { const r = indexedDB.open('monde', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
export const idb = {
  get: async (k: string): Promise<Blob | null> => { const d = await db; return d ? new Promise(res => { const q = d.transaction('f').objectStore('f').get(k); q.onsuccess = () => res((q.result as Blob) ?? null); q.onerror = () => res(null); }) : null; },
  put: async (k: string, v: Blob | null): Promise<void> => { const d = await db; if (d) await new Promise<void>(res => { const t = d.transaction('f', 'readwrite'); if (v) t.objectStore('f').put(v, k); else t.objectStore('f').delete(k); t.oncomplete = () => res(); t.onerror = () => res(); }); },
  keys: async (): Promise<string[]> => { const d = await db; return d ? new Promise(res => { const q = d.transaction('f').objectStore('f').getAllKeys(); q.onsuccess = () => res(q.result.map(String)); q.onerror = () => res([]); }) : []; },
};
export const photos = new Map<string, string>();   // papa, maman… → adresse locale de la photo
export async function loadPhotos(): Promise<void> {
  for (const k of await idb.keys()) if (k.startsWith('photo:')) { const b = await idb.get(k); if (b) photos.set(k.slice(6), URL.createObjectURL(b)); }
}

// ── Âge et niveau ──
export function months(): number {
  const m = /^(\d{4})-(\d{2})/.exec(S.born); if (!m) return 20;
  const n = new Date(); return Math.max(10, Math.min(110, (n.getFullYear() - +m[1]!) * 12 + n.getMonth() + 1 - +m[2]!));
}
export const MAX = 15;
/** 1-2 ans → 1 · 2 ans → 2 · 3 ans → 3 · 4 ans → 4 · 5 ans et + → 5 */
export const stage = () => Math.max(1, Math.min(5, Math.floor(months() / 12)));
/** Tout-petit (avant 2 ans) : planète, jeux, voix et aide différents. Les parents peuvent choisir. */
export const baby = (): boolean => (S.mode === 'petit' ? true : S.mode === 'grand' ? false : months() < 24);
export const places = () => (baby() ? PLACES_BABY : PLACES);
export function game(id: string): GameState {
  const st = stage(), g = (S.games[id] ??= { lvl: (st - 1) * 3 + 1, up: 0, down: 0, plays: 0 });
  if (qs.has('lvl') && TEST) g.lvl = +qs.get('lvl')!;
  return g;
}
/** Le jeu suit l'enfant : 3 réussites du premier coup → plus dur ; 2 manches difficiles → plus facile. L'âge met un plafond souple. */
export function round(id: string, first: boolean): void {
  const g = game(id), top = Math.min(MAX, stage() * 3 + 2);
  g.plays++;
  if (first) { g.down = 0; if (++g.up >= 3) { g.up = 0; if (g.lvl < top) g.lvl++; } }
  else { g.up = 0; if (++g.down >= 2) { g.down = 0; if (g.lvl > 1) g.lvl--; } }
  bump('r'); S.stars++; mine().t++; save();
}
/** Une seconde de jeu (s) ou une manche (r), comptée sur ce téléphone et dans le total du jour. */
export function bump(k: 's' | 'r', n = 1): void { today()[k] += n; const d = (mine().d[day()] ??= { s: 0, r: 0 }); d[k] += n; for (const o of Object.keys(mine().d).sort().slice(0, -60)) delete mine().d[o]; }
export function addGift(): void { S.gifts++; mine().g++; save(); }
export function extraTime(min: number): void { today().extra = min; (mine().d[day()] ??= { s: 0, r: 0 }).extra = min; save(); }
/** Mot entendu en jouant librement : il l'a touché et entendu, ça ne prouve pas qu'il le connaît. */
export function heard(id: string): void { const k = (S.words[id] ??= { n: 0, ok: 0, box: 0, at: 0 }); k.n++; k.at = Date.now(); }
export const says = (id: string) => !!S.says[id]?.on;
export function learn(id: string, ok: boolean): void {
  const k = (S.words[id] ??= { n: 0, ok: 0, box: 0, at: 0 });
  k.n++; k.at = Date.now();
  if (ok) { k.ok++; k.box = Math.min(5, k.box + 1); } else k.box = Math.max(0, k.box - 1);
}
export const knows = (id: string) => (S.words[id]?.box ?? 0) >= 3;

export const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function today() {
  const k = day(); if (!S.days[k]) { S.days[k] = { s: 0, r: 0 }; for (const o of Object.keys(S.days).sort().slice(0, -60)) delete S.days[o]; }
  return S.days[k]!;
}
export const tired = () => S.minutes > 0 && today().s >= (S.minutes + (today().extra ?? 0)) * 60;

// ── Choix des mots : on révise ce qui est fragile, on ajoute un mot nouveau à la fois ──
export const rnd = (n: number) => Math.floor(Math.random() * n);
export const shuffle = <T,>(a: T[]): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = rnd(i + 1); [b[i], b[j]] = [b[j]!, b[i]!]; } return b; };
export const one = <T,>(a: T[]): T => a[rnd(a.length)]!;
let last: string[] = [];
export function choose(cats: Cat[], n: number): { target: Word; all: Word[] } {
  const pool: Word[] = [];
  for (const c of cats) {
    const l = WORDS.filter(x => x.cat === c && (c !== 'family' || photos.has(x.id))), ok = l.filter(x => knows(x.id) || (S.words[x.id]?.n ?? 0) >= 8).length;
    pool.push(...l.slice(0, Math.max(4, ok + (stage() > 1 ? 6 : 4))));
  }
  const score = (x: Word) => { const k = S.words[x.id]; return (last.includes(x.id) ? -9 : 0) + (k ? 3 - k.box * 0.7 : 1.6) + (k && k.box > 2 && Date.now() - k.at > 2 * 86400_000 ? 2.2 : 0) + Math.random() * 2.4; };
  const target = [...pool].sort((a, b) => score(b) - score(a))[0]!;
  last = [target.id, ...last].slice(0, 3);
  const same = shuffle(pool.filter(x => x.id !== target.id && x.cat === target.cat)), other = shuffle(pool.filter(x => x.id !== target.id && x.cat !== target.cat));
  return { target, all: shuffle([target, ...[...same, ...other].slice(0, n - 1)]) };
}
export { word };
