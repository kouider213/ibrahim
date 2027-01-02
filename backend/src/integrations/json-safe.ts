/** 02/01/2027 : un texte coupé au milieu d'un emoji (slice) laisse un demi-caractère. NVIDIA et OpenRouter refusent alors TOUTE la demande
 *  (400 « unexpected end of hex escape ») → deux cerveaux de secours perdus d'un coup. Réparé au départ de chaque requête, pas à chaque slice. */
import axios from 'axios';
const HALF = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
export const wholeText = (s: string): string => BAD.test(s) ? s.replace(HALF, '') : s;
/** Pour JSON.stringify(x, wholeJson) */
export const wholeJson = (_k: string, v: unknown): unknown => typeof v === 'string' ? wholeText(v) : v;
/** Même objet s'il n'y a rien à réparer ; sinon une copie réparée. Ne touche ni aux fichiers ni aux formulaires. */
export function wholeBody<T>(v: T): T {
  if (typeof v === 'string') return wholeText(v) as T;
  if (Array.isArray(v)) { let ch = false; const r = v.map(x => { const y = wholeBody(x); if (y !== x) ch = true; return y; }); return ch ? r as T : v; }
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    let r: Record<string, unknown> | null = null;
    for (const [k, x] of Object.entries(v)) { const y = wholeBody(x); if (y !== x) (r ??= { ...v } as Record<string, unknown>)[k] = y; }
    return (r ?? v) as T;
  }
  return v;
}
axios.interceptors.request.use(c => { if (c.data && typeof c.data === 'object') c.data = wholeBody(c.data); return c; });
