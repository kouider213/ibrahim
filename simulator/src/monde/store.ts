// MON MONDE — ce que l'enfant sait, son niveau dans chaque jeu, son temps, les photos et voix de la famille.
// Tout reste sur l'appareil ; la progression (sans photo ni voix) est aussi gardée sur le serveur quand Kouider est connecté.
import { WORDS, word, type Cat, type Word } from './words.ts';

export interface Known { n: number; ok: number; box: number; at: number }
export interface GameState { lvl: number; up: number; down: number; plays: number }
export interface State {
  v: 1; name: string; born: string; lang: 'fr' | 'dz' | 'both'; minutes: number; music: boolean; gifts: number; giftsSeen: number; stars: number;
  words: Record<string, Known>; games: Record<string, GameState>; days: Record<string, { s: number; r: number; extra?: number }>; at: number;
}
const KEY = 'monde:1';
const DEF: State = { v: 1, name: '', born: '', lang: 'both', minutes: 15, music: true, gifts: 0, giftsSeen: 0, stars: 0, words: {}, games: {}, days: {}, at: 0 };
export let S: State = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State> }; } catch { /* première fois */ }

const API = 'https://ibrahim-backend-production.up.railway.app/api/kid';
const token = () => { try { return localStorage.getItem('dz:device_token') ?? ''; } catch { return ''; } };
const qs = new URLSearchParams(location.search);
export const TEST = qs.has('test');
export const connected = () => !!token() && !TEST;
const api = (path: string, init: RequestInit = {}) => fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` } });

let pushT = 0;
export function save(): void {
  S.at = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* mémoire pleine : on continue à jouer */ }
  if (!connected()) return;
  clearTimeout(pushT); pushT = window.setTimeout(() => { void api('/monde', { method: 'POST', body: JSON.stringify(S) }).catch(() => {}); }, 4000);
}
/** Au démarrage : prénom et date de naissance du serveur, et la progression la plus avancée des deux. */
export async function pull(): Promise<void> {
  if (!connected()) return;
  try {
    const r = await api('/monde'); if (!r.ok) return;
    const d = await r.json() as { name?: string; born?: string; state?: State | null };
    if (d.state?.v === 1 && d.state.stars > S.stars) S = { ...DEF, ...d.state };
    if (!S.name && d.name) S.name = d.name;
    if (!S.born && d.born) S.born = d.born;
    save();
  } catch { /* hors ligne */ }
}
export function logSession(game: string, minutes: number, wins: number): void {
  if (connected() && minutes >= 0.5) void api('/session', { method: 'POST', body: JSON.stringify({ game: `Mon monde : ${game}`, minutes, wins }) }).catch(() => {});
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
  const d = today(); d.r++; S.stars++; save();
}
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
    const l = WORDS.filter(x => x.cat === c && (c !== 'family' || photos.has(x.id))), ok = l.filter(x => knows(x.id)).length;
    pool.push(...l.slice(0, Math.max(4, ok + (stage() > 1 ? 6 : 4))));
  }
  const score = (x: Word) => { const k = S.words[x.id]; return (last.includes(x.id) ? -9 : 0) + (k ? 3 - k.box * 0.7 : 1.6) + (k && k.box > 2 && Date.now() - k.at > 2 * 86400_000 ? 2.2 : 0) + Math.random() * 2.4; };
  const target = [...pool].sort((a, b) => score(b) - score(a))[0]!;
  last = [target.id, ...last].slice(0, 3);
  const same = shuffle(pool.filter(x => x.id !== target.id && x.cat === target.cat)), other = shuffle(pool.filter(x => x.id !== target.id && x.cat !== target.cat));
  return { target, all: shuffle([target, ...[...same, ...other].slice(0, n - 1)]) };
}
export { word };
