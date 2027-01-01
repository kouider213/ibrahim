// 01/01/2027 — son planning de vie fait ~10 lignes par jour dans l'agenda. « Les 10 prochains événements » = aujourd'hui seulement :
// un rendez-vous dans deux semaines était invisible pour Dzaryx, et la page Agenda s'arrêtait au 26 février.
// Ici : le planning de vie sur 2 mois, et les VRAIS événements sur 13 mois (+ le mois passé).
import { isKouiderRoutine, seenByAssociate } from './team-fik.js';
import type { AgendaEvent } from './google-calendar.js';

const DAY = 86_400_000, NEAR = 62, FAR = 400, PAST = 31;
const LIFE = /^\s*(?:🍳|🍽️|🥜|🍲|🧠|😴|🏋️|🚿|⏰|🟢|🏢\s*Agence FIK|🏠\s*Maison —|✈️\s*Belgique —|🚗\s*(?:Trajet|Retour maison))/u;
/** Un bloc de son planning (pas un rendez-vous). « Banque à Bruxelles » ou « Dentiste Jette », notés une fois, sont de vrais rendez-vous. */
export const isLifeBlock = (e: { summary?: string | null; recurringEventId?: string | null }): boolean =>
  LIFE.test(e.summary ?? '') || (!!e.recurringEventId && isKouiderRoutine(e.summary ?? ''));
/** Publications programmées par Dzaryx : dans l'agenda, mais ce n'est pas un rendez-vous. */
export const isAutoNote = (e: { summary?: string | null }): boolean => /^\s*(?:🎬|🎯|💧|💊)/u.test(e.summary ?? '');

type Pages = (fromIso: string, toIso: string) => Promise<AgendaEvent[] | null>;
const at = (x?: { dateTime?: string; date?: string }) => Date.parse(x?.dateTime ?? (x?.date ? `${x.date}T00:00:00Z` : ''));
let far: { at: number; v: AgendaEvent[] } | null = null;
/** Dès que l'agenda est modifié, la partie gardée en mémoire est oubliée. */
export const forgetHorizon = (): void => { far = null; };

/** null = agenda illisible. `read` : remplaçable pour les tests. */
export async function agendaHorizon(read?: Pages, now = Date.now()): Promise<AgendaEvent[] | null> {
  const pages: Pages = read ?? (await import('./google-calendar.js')).listAgendaPages;
  const iso = (t: number) => new Date(t).toISOString(), cut = now + NEAR * DAY;
  const old = async () => {
    if (!read && far && now - far.at < 10 * 60_000) return far.v;
    const [a, b] = await Promise.all([pages(iso(now - PAST * DAY), iso(now)), pages(iso(cut), iso(now + FAR * DAY))]);
    const v = [...(a ?? []), ...(b ?? [])].filter(e => !isLifeBlock(e));
    if (!read && a && b) far = { at: now, v };
    return v;
  };
  const [near, rest] = await Promise.all([pages(iso(now - DAY), iso(cut)), old().catch(() => [] as AgendaEvent[])]);
  if (!near) return null;
  const seen = new Set<string>();
  return [...near, ...rest].filter(e => { const k = e.id ?? `${e.summary}${at(e.start)}`; return seen.has(k) ? false : !!seen.add(k); }).sort((a, b) => at(a.start) - at(b.start));
}

/** Ses vrais rendez-vous à venir (sans planning de vie ni pubs). */
export async function realEvents(days: number, max = 40, read?: Pages, now = Date.now()): Promise<AgendaEvent[]> {
  const l = await agendaHorizon(read, now), assoc = (await import('../auth/associate.js')).inAssociateContext();
  return (l ?? []).filter(e => (!assoc || seenByAssociate(e)) && !isLifeBlock(e) && !isAutoNote(e) && at(e.end ?? e.start) > now && at(e.start) < now + days * DAY).slice(0, max);
}

/** Réponse de l'outil « agenda » : tout sur 3 jours, sinon les vrais rendez-vous d'abord et le planning seulement s'il tient. */
export function pickForTool<T extends { summary?: string | null; recurringEventId?: string | null }>(l: T[], days: number, max: number): { list: T[]; note: string } {
  if (days <= 3 || l.length <= max) return { list: l, note: '' };
  const real = l.filter(e => !isLifeBlock(e));
  return { list: real.slice(0, Math.max(max, 100)), note: `\n(${l.length - real.length} blocs de son planning habituel — travail, sport, repas, famille — non listés ici ; demande un jour précis avec date pour les voir.)` };
}
