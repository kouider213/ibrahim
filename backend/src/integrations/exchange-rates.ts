import { kvGet, kvSet } from './app-store.js';

// Taux de change DZD : officiel (open.er-api.com) + marché parallèle (« square », même relevé que l'or et le site,
// ou taux saisi à la main par Kouider dans l'app). Utilisé par la page Devises et l'outil convert_currency.

const MANUAL_KEY = 'dzaryx:parallel_rate_manual';
const CACHE_MS   = 30 * 60_000;
let cache: { at: number; value: RatesResult } | null = null;

export interface RatesResult {
  official: {
    eur_to_dzd: number;
    usd_to_dzd: number;
    eur_to_usd: number;
    updated_at: string;
  };
  parallel: {
    eur_to_dzd: number | null;
    usd_to_dzd: number | null;
    source: string;
    updated_at: string;
  } | null;
}

export async function fetchOfficialRates(): Promise<RatesResult['official'] | null> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/EUR', { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json() as { rates?: Record<string, number>; time_last_update_utc?: string };
    if (!data.rates?.DZD) return null;
    return {
      eur_to_dzd: Math.round(data.rates['DZD'] * 100) / 100,
      usd_to_dzd: Math.round((data.rates['DZD'] / (data.rates['USD'] ?? 1)) * 100) / 100,
      eur_to_usd: Math.round((data.rates['USD'] ?? 1) * 10000) / 10000,
      updated_at: data.time_last_update_utc ?? new Date().toISOString(),
    };
  } catch { return null; }
}

/** 29/12 : les deux API d'avant (dinarco, algerie360) n'existent plus → « pas de taux » alors que Dzaryx relève le square 3 fois par jour
 *  (gold.ts → dual-price.ts, taux vérifié, jamais plus vieux que 10 jours). Une seule source partout. */
export async function fetchParallelRate(): Promise<RatesResult['parallel']> {
  try {
    const m = await import('./dual-price.js');
    // relecture sur internet si le relevé date : 6 s au plus, sinon le dernier relevé sûr
    const late = new Promise<null>(r => { setTimeout(() => r(null), 6000).unref(); });
    let sq = await Promise.race([m.squareRate(), late]);
    if (!sq) { const last = await m.readSquare(); sq = m.goodRate(last) ? last : null; }
    if (!sq) return null;
    const usd = await import('./gold.js').then(g => g.lastUsdSquare()).catch(() => null);
    return { eur_to_dzd: sq.eur, usd_to_dzd: usd, source: 'square, ExchangeDZ', updated_at: sq.at };
  } catch { return null; }
}

/** Le taux saisi par Kouider passe devant pendant 24 h ; ensuite le relevé automatique reprend, et le sien reste en secours (7 jours). */
export function pickParallel(auto: RatesResult['parallel'], manual: RatesResult['parallel'], now = Date.now()): RatesResult['parallel'] {
  if (manual && (!auto || now - Date.parse(manual.updated_at) < 24 * 3_600_000)) return manual;
  return auto;
}

/** Taux officiels + parallèles (voir pickParallel). Cache 30 min. */
export async function getRates(): Promise<RatesResult | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const [official, auto] = await Promise.all([fetchOfficialRates(), fetchParallelRate()]);
  if (!official) return null;
  let manual: RatesResult['parallel'] = null;
  const raw = await kvGet(MANUAL_KEY).catch(() => null);
  if (raw) { try { manual = JSON.parse(raw) as RatesResult['parallel']; } catch { /* ignore */ } }
  const value: RatesResult = { official, parallel: pickParallel(auto, manual) };
  cache = { at: Date.now(), value };
  return value;
}

export async function setManualParallelRate(eur_to_dzd: number, usd_to_dzd: number | null): Promise<NonNullable<RatesResult['parallel']>> {
  const parallel = { eur_to_dzd, usd_to_dzd, source: 'Manuel', updated_at: new Date().toISOString() };
  await kvSet(MANUAL_KEY, JSON.stringify(parallel), 86400 * 7);
  cache = null;
  return parallel;
}
