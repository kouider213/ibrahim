import { AsyncLocalStorage } from 'node:async_hooks';
import axios from 'axios';
import { supabase } from './supabase.js';
import { env } from '../config/env.js';
import { redis } from '../queue/queue.js';

// Petit stockage durable dans Supabase pour ce qui DOIT survivre quand Upstash Redis est saturé :
// jetons de notification, préférences, historique des notifications, verrous des tâches planifiées.

/** Exécute du SQL (DDL) via l'API Management Supabase — le service key ne peut pas créer de table. */
export async function runSql(query: string): Promise<boolean> {
  const ref = env.SUPABASE_URL.match(/https:\/\/([^.]+)\./)?.[1];
  if (!env.SUPABASE_ACCESS_TOKEN || !ref) return false;
  const post = (q: string) => axios.post(`https://api.supabase.com/v1/projects/${ref}/database/query`, { query: q },
    { headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` }, timeout: 20_000 });
  await post(query);
  // Recharge le cache de schéma PostgREST pour que les changements soient visibles tout de suite
  await post("NOTIFY pgrst, 'reload schema';");
  return true;
}

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS app_kv (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE app_kv ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS proactive_history (
  id         BIGSERIAL PRIMARY KEY,
  actor      TEXT NOT NULL,
  type       TEXT NOT NULL,
  text       TEXT NOT NULL,
  deep_link  TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proactive_history_actor_idx ON proactive_history (actor, created_at DESC);
ALTER TABLE proactive_history ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS job_runs (
  job        TEXT NOT NULL,
  slot       TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (job, slot)
);
ALTER TABLE job_runs ENABLE ROW LEVEL SECURITY;`;

export async function ensureAppStoreTables(): Promise<void> {
  try {
    const checks = await Promise.all(['app_kv', 'proactive_history', 'job_runs'].map(t => supabase.from(t).select('*').limit(1)));
    if (checks.every(c => !c.error)) return;
    if (await runSql(CREATE_SQL)) console.log('[app-store] ✅ tables app_kv / proactive_history / job_runs créées');
    else console.warn('[app-store] tables absentes et SUPABASE_ACCESS_TOKEN manquant — création impossible');
  } catch (err) {
    console.error('[app-store] migration échouée:', err instanceof Error ? err.message : err);
  }
}

// ── Secours en mémoire quand la base ne répond pas (17/12 : base tombée → les alertes Telegram des clients étaient perdues et
// le même 1er message partait 2 fois). SEULEMENT ces clés : les autres kvSet continuent d'échouer, pour ne jamais réécrire par-dessus
// les vraies données une valeur calculée à partir d'une lecture ratée (leçon du 21/11).
const MEM_OK = /^(tg:outbox:kouider$|wa:(first|lastin|auto|handled|checked|refused|botsent):|wa:(pending|drafts)$)/;
const MEM_KEEP = /^wa:(first|lastin|auto|handled|checked|refused):/;   // valeurs simples : recopiées dans la base à son retour
const mem = new Map<string, { value: string; exp: number | null }>();
let memTimer: NodeJS.Timeout | null = null;
function memGet(key: string): string | null {
  const e = mem.get(key);
  if (!e) return null;
  if (e.exp !== null && e.exp <= Date.now()) { mem.delete(key); return null; }
  return e.value;
}
function memSet(key: string, value: string, exp: number | null): void {
  mem.set(key, { value, exp });
  memTimer ??= setInterval(() => { void memFlush(); }, 20_000);
  memTimer.unref?.();
}
async function memFlush(): Promise<void> {
  if (mem.size) {
    const { error } = await supabase.from('app_kv').select('key').limit(1);
    if (error) return;
    for (const [key, e] of [...mem]) {
      if (key.startsWith('tg:outbox:') && e.value !== '[]') continue;   // pas encore envoyé : reste lisible, effacé à l'envoi
      if (MEM_KEEP.test(key) && memGet(key) !== null) {
        const { error: err } = await supabase.from('app_kv').upsert({ key, value: e.value, expires_at: e.exp ? new Date(e.exp).toISOString() : null, updated_at: new Date().toISOString() });
        if (err) return;
      }
      if (mem.get(key) === e) mem.delete(key);
    }
  }
  if (!mem.size && memTimer) { clearInterval(memTimer); memTimer = null; }
}

// ── Clé/valeur (expiration optionnelle) ──
// 18/12 : lecture ratée puis écriture réussie (base qui clignote) = le journal d'argent remplacé par une seule ligne, car « erreur »
// passait pour « vide ». Après une lecture en erreur, ces clés refusent d'être écrites tant qu'elles n'ont pas été relues.
const PRECIOUS = /^(perso|kouider|widget):/;
const unread = new Map<string, number>();
// 18/12 : un affichage du widget relisait 16 fois la même clé (173 requêtes). Dans withKvSnapshot, une clé n'est lue qu'une fois ;
// la moindre écriture de cette clé (d'où qu'elle vienne) annule la copie, et rien n'est gardé plus de 10 s.
const snap = new AsyncLocalStorage<{ until: number; m: Map<string, { v: number; p: Promise<string | null> }>; read?: Set<string> }>();
const wrote = new Map<string, number>();
const touch = (key: string) => { wrote.set(key, (wrote.get(key) ?? 0) + 1); };
// 30/12 : chaque message de Kouider déclenchait 300 à 630 lectures, une par une. `group` = les clés lues la dernière fois par le même travail
// sont demandées ENSEMBLE dès le départ. Une clé absente du lot ou un lot en erreur → lecture normale, jamais « vide » par erreur.
const usual = new Map<string, Map<string, number>>();   // groupe → clé → tours depuis la dernière lecture
export const withKvSnapshot = <T>(fn: () => Promise<T>, group?: string): Promise<T> => {
  const store = { until: Date.now() + 10_000, m: new Map<string, { v: number; p: Promise<string | null> }>(), read: new Set<string>() };
  if (!group) return snap.run(store, fn);
  const known = usual.get(group) ?? new Map<string, number>(), keys = [...known.keys()];
  for (let i = 0; i < keys.length; i += 80) {
    const part = keys.slice(i, i + 80), lot = readMany(part);
    for (const k of part) store.m.set(k, { v: wrote.get(k) ?? 0, p: lot.then(r => (r ? r.get(k) ?? null : readKv(k))) });
  }
  return snap.run(store, fn).finally(() => {
    for (const k of keys) known.set(k, store.read.has(k) ? 0 : known.get(k)! + 1);
    for (const k of store.read) known.set(k, 0);
    for (const [k, n] of known) if (n > 3 || known.size > 480 && n > 0) known.delete(k);
    usual.set(group, known);
  });
};
async function readMany(keys: string[]): Promise<Map<string, string | null> | null> {
  try {
    const { data, error } = await supabase.from('app_kv').select('key, value, expires_at').in('key', keys);
    if (error || !data) return null;
    const out = new Map<string, string | null>();
    for (const r of data as Array<{ key: string; value: string; expires_at: string | null }>) out.set(r.key, r.expires_at && new Date(r.expires_at).getTime() < Date.now() ? null : r.value);
    for (const k of keys) { const held = memGet(k); if (held !== null) out.set(k, held); unread.delete(k); }
    return out;
  } catch { return null; }
}
export async function kvGet(key: string): Promise<string | null> {
  const s = snap.getStore();
  if (!s || Date.now() > s.until) return readKv(key);
  s.read?.add(key);
  const v = wrote.get(key) ?? 0, c = s.m.get(key);
  if (c && c.v === v) return c.p;
  const p = readKv(key);
  s.m.set(key, { v, p });
  return p;
}
async function readKv(key: string): Promise<string | null> {
  const held = memGet(key);
  if (held !== null) return held;
  const { data, error } = await supabase.from('app_kv').select('value, expires_at').eq('key', key).maybeSingle();
  if (PRECIOUS.test(key)) { if (error) unread.set(key, Date.now()); else unread.delete(key); }
  const row = data as { value: string; expires_at: string | null } | null;
  if (!row || (row.expires_at && new Date(row.expires_at).getTime() < Date.now())) return null;
  return row.value;
}

/** Comme kvGet, mais une ERREUR Supabase lève une exception au lieu de passer pour « clé absente ».
 *  21/11 : une lecture en échec le 20/11 au soir → routine:config = défaut (« Bruxelles, Belgique », réveil 6h40) ré-enregistré
 *  par-dessus la vraie → maison inconnue → alerte radar à la maison. À utiliser partout où « absent » déclenche une écriture. */
export async function kvGetStrict(key: string): Promise<string | null> {
  const { data, error } = await supabase.from('app_kv').select('value, expires_at').eq('key', key).maybeSingle();
  if (error) throw new Error(`app_kv ${key}: ${error.message}`);
  const row = data as { value: string; expires_at: string | null } | null;
  if (!row || (row.expires_at && new Date(row.expires_at).getTime() < Date.now())) return null;
  return row.value;
}

/** La base répond-elle MAINTENANT ? (vraie lecture, 6 s max) */
export async function dbAnswers(ms = 6000): Promise<boolean> {
  return Promise.race([kvGetStrict('db:ping').then(() => true, () => false), new Promise<boolean>(r => setTimeout(r, ms, false).unref?.())]);
}

export async function kvSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  if (Date.now() - (unread.get(key) ?? 0) < 2 * 60_000) throw new Error(`app_kv ${key}: lecture en erreur juste avant, rien écrit pour ne pas effacer les vraies données`);
  const expires_at = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000).toISOString() : null;
  touch(key);
  const { error } = await supabase.from('app_kv').upsert({ key, value, expires_at, updated_at: new Date().toISOString() });
  touch(key);
  if (!error) mem.delete(key);
  else if (MEM_OK.test(key)) { memSet(key, value, ttlSeconds ? Date.now() + ttlSeconds * 1000 : null); return; }
  if (error) throw new Error(`app_kv ${key}: ${error.message}`);
}

export async function kvDel(key: string): Promise<void> {
  mem.delete(key);
  touch(key);
  await supabase.from('app_kv').delete().eq('key', key);
  touch(key);
}

/**
 * Verrou anti-doublon d'une tâche planifiée : vrai pour la 1re instance qui prend ce créneau
 * (évite qu'un chevauchement de déploiement Railway lance deux fois le même job).
 * Si Supabase ne répond pas, on exécute quand même (mieux vaut un doublon rare qu'un job perdu).
 */
export async function claimJobRun(job: string, slot: string): Promise<boolean> {
  const { error } = await supabase.from('job_runs').insert({ job, slot });
  if (!error) return true;
  return error.code !== '23505';  // 23505 = déjà pris par une autre instance
}

/** Verrous du jour, marqueurs « déjà envoyé »… : même stockage que `redis` (mémoire + Supabase app_kv). */
export const durableKv = {
  get: (key: string) => redis.get(key),
  set: (key: string, value: string, ...args: Array<string | number>) => redis.set(key, value, ...args),
  del: (key: string) => redis.del(key),
};
