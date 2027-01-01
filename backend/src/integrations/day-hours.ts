// Heures de travail d'UN jour, dites en phrase normale : le code change l'agenda (travail + repas d'avant).
import { localNow, localTs } from './morning-routine.js';

const strip = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/’/g, "'");
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const H = '(\\d{1,2})\\s*(?:h|:)\\s*(\\d{2})?';
export interface DayHours { date: string; start: string; end: string }

/** `alone` : la phrase ne parle que de ça (sinon une autre demande serait perdue → on laisse le cerveau répondre). */
export function parseDayHours(raw: string, today: string, alone = true): DayHours | null {
  const t = strip(raw).replace(/\s+/g, ' ').replace(/\bau?j+[aou]+r+d?'?\s?h?ui\b/g, "aujourd'hui");
  if (t.length > 220 || /\?|chaque|tous les|toutes les|d'habitude|toujours|\bhier\b|j'ai (?:travaille|commence|bosse)|\bsi je\b/.test(t)) return null;
  if (!/travai|boulot|\btaf\b|boss(?:e|er)\b|librairie|magasin/.test(t)) return null;
  // 01/01 « je fait 10h 15h aujaurdhui », « 10h-15h », « de 10h à 15 » : non compris → le cerveau changeait une seule case de l'agenda
  const h2 = '(\\d{1,2})\\s*(?:(?:h|:)\\s*(\\d{2})?)?', sep = "\\s*(?:a|et|-|–|→|jusqu'a|jusque)\\s*";
  const m = new RegExp(`(?:de|entre) ${H} (?:a|et|jusqu'a) ${H}`).exec(t) ?? new RegExp(`commence\\w* (?:(?:le|mon|au) (?:travail|boulot|taf) )?(?:a )?${H}.{0,30}?(?:termin|fini|arret|sor[st]|jusqu)\\w*(?:'?a)? (?:a )?${H}`).exec(t)
    ?? new RegExp(`\\b${H}${sep}${h2}(?![\\d/€%])\\b`).exec(t) ?? new RegExp(`\\b${H}\\s*${H}(?!\\d)`).exec(t) ?? new RegExp(`\\b(?:de|entre) (\\d{1,2})() ?(?:a|et|-) ?${h2}(?![\\d/€%])\\b`).exec(t);
  if (!m) return null;
  if (alone && /\b(?:rdv|rendez|rappel|ajoute|mets|met|appelle|envoie|combien|client|location|seance|salle|sport)\b/.test(t)) return null;
  const day = new RegExp(`\\b(aujourd'hui|demain|${DAYS.join('|')})\\b`).exec(t)?.[1];
  if (!day) return null;
  const f = (h: string, mn?: string) => `${h.padStart(2, '0')}:${mn || '00'}`, start = f(m[1]!, m[2]), end = f(m[3]!, m[4]);
  if (start >= end || end > '23:59' || start < '05:00') return null;
  const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
  const date = day === "aujourd'hui" ? today : day === 'demain' ? addDays(today, 1) : addDays(today, (DAYS.indexOf(day) - wd + 7) % 7);
  return { date, start, end };
}

/** `agenda` : remplacé dans le test. */
export async function applyDayHours(d: DayHours, agenda?: Pick<typeof import('./google-calendar.js'), 'listAgendaRange' | 'updateAgendaEvent' | 'deleteAgendaEvent' | 'agendaSeriesSpan' | 'restoreAgendaRange'>): Promise<string> {
  const G = agenda ?? await import('./google-calendar.js'), D = await import('./kouider-dossier.js');
  const evs = await G.listAgendaRange(new Date(localTs(d.date, '00:00')).toISOString(), new Date(localTs(d.date, '23:59')).toISOString(), 60);
  const jour = new Date(`${d.date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const heures = `${d.start.replace(':', 'h')} → ${d.end.replace(':', 'h')}`;
  if (!agenda) await D.setWorkEndOn(d.date, d.end);
  if (!evs) return `⚠️ Agenda injoignable : j'ai retenu que tu finis à ${d.end.replace(':', 'h')} ${jour}, mais l'agenda n'est pas changé. Redis-le-moi dans un moment.`;
  const work = evs.find(e => e.start?.dateTime && /belgique.*travail/i.test(e.summary ?? ''));
  if (!work) return `⚠️ Je n'ai pas trouvé ton créneau de travail ${jour} dans l'agenda. J'ai retenu que tu finis à ${d.end.replace(':', 'h')}. Je l'ajoute à l'agenda (${heures}) ?`;
  if (!work.id || !await G.updateAgendaEvent(work.id, { start: new Date(localTs(d.date, d.start)).toISOString(), end: new Date(localTs(d.date, d.end)).toISOString() })) return `❌ L'agenda a refusé le changement de ton travail ${jour}. Rien n'est modifié.`;
  D.forgetAgendaWork();
  const suite = await import('./agenda-suivi.js').then(m => m.followWork(d.date, agenda, work.id, d)).catch(e => { console.error('[agenda-suivi]', e); return '⚠️ Le reste de ta journée n\'a pas pu être ajusté. Redis-le-moi dans un moment.'; });
  return [`✅ Travail ${jour} : ${heures}. J'ai ajusté le reste de ta journée :`, suite || 'rien d\'autre à changer, tout colle déjà.'].join('\n');
}
export const dayHoursNow = (raw: string, alone = true): DayHours | null => parseDayHours(raw, localNow().date, alone);
