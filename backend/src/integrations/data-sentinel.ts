/**
 * 22/12/2026 — SENTINELLE DES CHIFFRES.
 * Né d'un vrai bug : la page ExchangeDZ a changé de format, Dzaryx est passé en silence sur un taux de secours périmé,
 * et le taux de l'euro est resté figé à 274,5 DA du 28/10 au 22/12 (puis une fausse alerte « achète de l'or » avec appel).
 * Personne ne l'a vu pendant 2 mois. Chaque source lue sur internet dit ici si la lecture a marché et quelle valeur elle a lue :
 *  - une valeur qui devrait bouger et qui reste IDENTIQUE trop longtemps = figée ;
 *  - une lecture ratée ou de secours trop longtemps = cassée.
 * Dans les deux cas : la source n'est plus « fiable » (les alertes qui en dépendent se taisent), Kouider le sait UNE fois
 * (dans le message du matin), le bug est noté pour la prochaine séance de développement, et le retour à la normale est dit aussi.
 */
import { kvJson, kvPut, tg } from './ai-util.js';

interface Src { label: string; frozenDays?: number; badHours: number; effect: string }
export const SOURCES = {
  'or':          { label: "le prix de l'or en Algérie (ExchangeDZ)", frozenDays: 6, badHours: 20, effect: "plus d'alerte d'achat ou de revente d'or tant que ce n'est pas réparé" },
  'square-eur':  { label: "le taux de l'euro au square", frozenDays: 8, badHours: 30, effect: "plus d'alerte « bon moment pour changer tes euros »" },
  'voitures':    { label: 'les annonces de voitures (2ememain / AutoScout)', badHours: 30, effect: 'plus de bonnes affaires annoncées' },
  'air-algerie': { label: 'les offres du site Air Algérie', badHours: 48, effect: "plus d'alerte promo Air Algérie" },
} satisfies Record<string, Src>;
export type SourceName = keyof typeof SOURCES;

export interface St { v?: number; same?: string; ok?: string; bad?: string; why?: string; told?: string }
const KEY = 'sentinel:state';
const H = 3_600_000;

/** À appeler après chaque lecture. value = le chiffre lu (s'il y en a un) ; ok = false si lecture ratée ou de secours. */
export async function sentinel(name: SourceName, o: { ok: boolean; value?: number; why?: string }): Promise<void> {
  try {
    const all = await kvJson<Record<string, St>>(KEY, {});
    const s = all[name] ?? {}, now = new Date().toISOString();
    if (o.ok) {
      s.ok = now; delete s.bad; delete s.why;
      if (o.value != null && Number.isFinite(o.value)) {
        if (s.v == null || Math.abs(o.value - s.v) > 1e-9) { s.v = o.value; s.same = now; }
      }
    } else { s.bad ??= now; s.why = (o.why ?? '').slice(0, 160); }
    all[name] = s;
    await kvPut(KEY, all);
  } catch { /* la sentinelle ne casse jamais la lecture */ }
}

export function sourceProblem(name: SourceName, s: St | undefined, now = Date.now()): string | null {
  const src: Src = SOURCES[name];
  if (!s) return null;
  if (s.bad && now - Date.parse(s.bad) > src.badHours * H) return `je n'arrive plus à le lire depuis le ${fr(s.bad)}${s.why ? ` (${s.why})` : ''}`;
  if (src.frozenDays && s.same && s.ok && now - Date.parse(s.same) > src.frozenDays * 86_400_000)
    return `il affiche exactement le même chiffre (${s.v}) depuis le ${fr(s.same)} : il est sûrement figé`;
  return null;
}
const fr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit' });

/** false = ne pas utiliser ce chiffre pour une alerte (figé ou cassé depuis trop longtemps). */
export async function sourceTrusted(name: SourceName): Promise<boolean> {
  const all = await kvJson<Record<string, St>>(KEY, {}).catch(() => ({} as Record<string, St>));
  return !sourceProblem(name, all[name]);
}

/** Job du matin (7h05, dans le message du matin) : dit une seule fois ce qui est cassé, et quand c'est réparé. */
export async function jobSentinel(now = Date.now()): Promise<string> {
  const all = await kvJson<Record<string, St>>(KEY, {});
  const broken: string[] = [], back: string[] = [], dev: string[] = [];
  for (const name of Object.keys(SOURCES) as SourceName[]) {
    const s = all[name]; if (!s) continue;
    const p = sourceProblem(name, s, now);
    if (p && !s.told) { broken.push(`• ${SOURCES[name].label} : ${p}. Je ne m'en sers plus → ${SOURCES[name].effect}.`); dev.push(`${name} : ${p}`); s.told = new Date(now).toISOString(); }
    else if (!p && s.told) { back.push(`• ${SOURCES[name].label} se relit correctement : tout reprend normalement.`); delete s.told; }
  }
  if (!broken.length && !back.length) return 'tout est lu correctement';
  await kvPut(KEY, all);
  if (dev.length) {
    const list = await kvJson<Array<{ kind: string; text: string; why: string; at: string }>>('improve:dev', []);
    for (const d of dev) list.push({ kind: 'bug', text: `Sentinelle : ${d}`, why: 'data-sentinel.ts', at: new Date(now).toISOString() });
    await kvPut('improve:dev', list.slice(-60));
  }
  // « 🩺 Bilan santé de Dzaryx » = rangé dans le message unique du matin (digest.ts)
  await tg(`🩺 Bilan santé de Dzaryx — chiffres lus sur internet\n${[...broken, ...back].join('\n')}` +
    (broken.length ? `\n\nMieux vaut ne rien te dire qu'un faux chiffre. C'est noté pour la réparation.` : ''));
  return `${broken.length} cassée(s), ${back.length} réparée(s)`;
}
