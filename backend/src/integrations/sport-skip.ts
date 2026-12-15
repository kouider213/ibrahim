// ANNULATION D'UNE SÉANCE, VÉRIFIÉE (16/12 00h10 : « Annule ma séance de demain car je pas encore dormis » → jeudi 17 annulé, un jour
// sans séance, alors qu'il parlait de mercredi 16 à son réveil ; et la réponse disait « rien à enlever (ou agenda injoignable) »).
// Deux règles ici : la nuit, « demain » = le jour où il va se réveiller ; et on relit l'agenda après coup, on ne devine jamais.

export interface SkipAgendaEvent { id?: string; summary?: string; start: { dateTime?: string } }
export interface SkipAgendaApi<E extends SkipAgendaEvent> {
  list: () => Promise<E[] | null>;            // null = agenda injoignable
  remove: (id: string) => Promise<boolean>;
  match: (e: E) => boolean;                   // trajet, séance, retour, douche
  label: (e: E) => string;
  wait?: (ms: number) => Promise<void>;
}
/** removed = enlevé et vérifié · none = rien ce jour-là · left = des créneaux résistent · unreachable = agenda illisible · past = jour passé */
export interface SkipResult { state: 'removed' | 'none' | 'left' | 'unreachable' | 'past'; removed: string[]; left: string[]; planned: string | null }

/** Avant cette heure il n'a pas encore dormi (réveil à 5h) : « demain » désigne le jour déjà commencé. */
export const NIGHT_END = '04:00';
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** « demain » dit entre minuit et 4h = aujourd'hui, si une séance l'attend encore ce jour-là et qu'il n'a pas nommé un autre jour. */
export function isNightTomorrow(raw: string, now: { hhmm: string; weekday: number }, sessionToday: boolean): boolean {
  if (now.hhmm >= NIGHT_END || !sessionToday) return false;
  const s = raw.toLowerCase();
  if (!/\b(demain|tomorrow)\b/.test(s) || /apr[eè]s[- ]demain/.test(s)) return false;
  return !s.includes(DAYS[(now.weekday + 1) % 7]!);      // « demain jeudi » = vraiment jeudi
}

/** Enlève les créneaux sport d'un jour (un 2e essai si l'agenda ne répond pas). */
export async function clearSportDay<E extends SkipAgendaEvent>(api: SkipAgendaApi<E>): Promise<{ read: boolean; removed: string[] }> {
  const wait = api.wait ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  let evs = await api.list().catch(() => null);
  if (!evs) { await wait(1500); evs = await api.list().catch(() => null); }
  const removed: string[] = [];
  for (const e of evs ?? []) if (e.id && e.start.dateTime && api.match(e) && await api.remove(e.id).catch(() => false)) removed.push(api.label(e));
  return { read: !!evs, removed };
}

/** Relit l'agenda : c'est CETTE lecture qui dit si l'annulation est vraie, pas la réponse à la suppression. */
export async function checkSportDay<E extends SkipAgendaEvent>(api: SkipAgendaApi<E>, removed: string[]): Promise<Pick<SkipResult, 'state' | 'left'>> {
  const evs = await api.list().catch(() => null);
  if (!evs) return { state: 'unreachable', left: [] };
  const left = evs.filter(e => e.start.dateTime && api.match(e)).map(api.label);
  return { state: left.length ? 'left' : removed.length ? 'removed' : 'none', left };
}

/** La phrase sur l'agenda, une seule possibilité à la fois. */
export function skipAgendaLine(r: SkipResult): string {
  const gone = r.removed.length ? `enlevé ${r.removed.join(', ')}` : '';
  if (r.state === 'removed') return `📅 Agenda relu : ${gone}, il ne reste rien du sport ce jour-là.`;
  if (r.state === 'none') return r.planned ? '📅 Agenda relu : la séance n\'y est plus.' : '📅 Agenda relu : il n\'y avait pas de séance ce jour-là.';
  if (r.state === 'left') return `⚠️ Agenda : ${gone ? `${gone}, mais ` : ''}il reste encore ${r.left.join(', ')}. Je réessaie tout seul.`;
  if (r.state === 'unreachable') return `⚠️ L'agenda Google ne répond pas : je n'ai pas pu vérifier, la séance peut encore y être affichée${gone ? ` (déjà ${gone})` : ''}. Je réessaie tout seul.`;
  return '';
}
