/**
 * 20/12 (veille hebdo, en comparant les cerveaux) : « elle est dispo du 15 au 20 ? » un 5 novembre → les cerveaux gratuits cherchaient
 * en avril, février 2025 ou janvier 2026 (6 fois sur 8 pour gemini-3-flash-preview) et répondaient « oui, libre » sur des dates PASSÉES.
 * La date du jour existe dans les consignes, mais noyée dans un très long texte.
 * → dateNote : la date du jour + ses dates déjà calculées par le code, collées à sa question.
 * → pastRange : une recherche de voiture libre sur des dates passées est refusée avec la date du jour (tous cerveaux, appels compris).
 */
const MON = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const bare = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const MONTH_RE = '(janv|fev|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)[a-z]*\\.?';
const monthOf = (w: string) => MON.findIndex(m => bare(m).startsWith(bare(w).slice(0, 4).replace(/\.$/, '').slice(0, /^jui/.test(bare(w)) ? 4 : 3))) + 1;
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const todayIso = (now = new Date()) => now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });

/** Demande tournée vers l'avenir (« combien j'ai fait du 1 au 15 » ne doit PAS être déplacé). */
const AHEAD = /\b(dispo\w*|libres?|reserve[rz]?|bloque[rz]?|veut|veulent|voudrait|cherche|demande|louer|prendre)\b/;

/** « du 15 au 20 », « du 22 au 26 décembre », « du 28 au 3 janvier » → prochaine période correspondante ; null si rien de clair. */
export function nextRange(text: string, now = new Date()): { from: string; to: string } | null {
  const t = bare(text);
  if (!AHEAD.test(t)) return null;
  const m = new RegExp(`\\bdu (\\d{1,2})(?:er)?(?: ${MONTH_RE})? (?:au|jusqu'?au) (\\d{1,2})(?:er)?(?![\\d/.h€])(?: ${MONTH_RE})?`).exec(t);
  if (!m) return null;
  const d1 = Number(m[1]), d2 = Number(m[3]);
  if (!d1 || !d2 || d1 > 31 || d2 > 31) return null;
  const today = todayIso(now), [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  let m1 = m[2] ? monthOf(m[2]) : 0;
  const m2 = m[4] ? monthOf(m[4]) : 0;
  if (!m1 && m2) m1 = d1 <= d2 ? m2 : m2 === 1 ? 12 : m2 - 1;
  for (let k = 0; k < 14; k++) {   // 1re période à venir (ou en cours) qui correspond
    const mm = (tm - 1 + k) % 12 + 1, y = ty + Math.floor((tm - 1 + k) / 12);
    if (m1 && mm !== m1) continue;
    const em = m2 || (d1 <= d2 ? mm : mm % 12 + 1), ey = em < mm ? y + 1 : y;
    const from = iso(y, mm, d1), to = iso(ey, em, d2);
    const real = (s: string) => new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
    if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || !real(from) || !real(to)) continue;   // 31 février
    if (to >= today) return { from, to };
  }
  return null;
}

export function dateNote(text: string, now = new Date()): string {
  const long = now.toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const r = nextRange(text, now);
  return `[Date : aujourd'hui = ${long} (${todayIso(now)}).${r ? ` Ses dates = du ${r.from} au ${r.to} : utilise exactement celles-ci dans les outils et dans ta réponse.` : ''}]`;
}

/** Recherche de voiture libre entièrement dans le passé → message pour le cerveau ; null si les dates sont bonnes. */
export function pastRange(from: unknown, to: unknown, now = new Date()): string | null {
  const end = String(to ?? from ?? '').slice(0, 10), today = todayIso(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end >= today) return null;
  return `❌ Dates passées (${String(from ?? '').slice(0, 10)} → ${end}) : aujourd'hui = ${today}. Rien n'a été vérifié. Relance avec les PROCHAINES dates correspondantes (bon mois, bonne année).`;
}
