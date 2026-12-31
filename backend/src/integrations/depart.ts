// MON GRAND DÉPART (31/12/2026) : il donnera ses dates avec ses mots, quand il les saura. Le code comprend la phrase (jour, « fin juin », retour,
// durée, « peut-être »), demande en cas de doute, puis fait suivre TOUT ce qui dépend de la date. Dates en base privée (app_kv), jamais ici.
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

const KEY = 'kouider:depart';
export interface Depart { date: string; sure: boolean; back: string | null; oneWay?: boolean; ticket?: boolean; at: string; tasks?: Record<string, string>; events?: string[]; retry?: boolean; history?: Array<{ date: string; back: string | null; at: string }> }
interface Pending { date: string; back: string | null; sure: boolean; oneWay?: boolean; ticket?: boolean; at: number }
export interface Dit { date: string | null; back: string | null; sure: boolean; clear: boolean; oneWay: boolean; days?: number; cancel?: boolean; wrongDay?: string; backUnknown?: boolean }

const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const real = (y: number, m: number, d: number): string | null => { const x = new Date(Date.UTC(y, m - 1, d, 12)); return m >= 1 && m <= 12 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null; };
export const dit = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/ 1 /, ' 1er ');
const court = (d: string) => `${+d.slice(8)}${+d.slice(8) === 1 ? 'er' : ''} ${new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' })}`;

interface Found { iso: string; i: number; about: boolean; wd?: number }
const M = '(janvier|janv|fevrier|fev|mars|avril|avr|mai|juin|juillet|juil|aout|septembre|sept|octobre|oct|novembre|nov|decembre|dec)';
const mois = (s: string) => MOIS.findIndex(m => m.startsWith(s.slice(0, 4)) || m.startsWith(s)) + 1;
/** Toutes les dates d'une phrase, dans l'ordre. Sans année : la prochaine fois que ce jour arrive. */
export function datesIn(t: string, today: string, after = today): Found[] {
  const out: Found[] = [];
  const next = (m: number, d: number, y?: string) => { if (y) return real(y.length === 2 ? 2000 + +y : +y, m, d); const y0 = +today.slice(0, 4), a = real(y0, m, d); return a && a > today ? a : real(y0 + 1, m, d); };
  const push = (iso: string | null, i: number, about = false, wd?: string) => { if (iso && !out.some(o => Math.abs(o.i - i) < 3)) out.push({ iso, i, about, wd: wd ? JOURS.indexOf(wd) : undefined }); };
  let r: RegExpExecArray | null, u = t; const cut = (m: RegExpExecArray) => { u = u.slice(0, m.index) + ' '.repeat(m[0].length) + u.slice(m.index + m[0].length); };
  // « du 25 au 30 juin » : le premier jour prend le mois du second
  const span = new RegExp(`\\b(?:du|entre le|le) (\\d{1,2})(?:er)? (?:au|et le|jusqu'au) (\\d{1,2})(?:er)? ${M}\\b(?: (20\\d\\d))?`).exec(u);
  if (span && +span[1]! < +span[2]!) { push(next(mois(span[3]!), +span[1]!, span[4]), span.index); push(next(mois(span[3]!), +span[2]!, span[4]), span.index + 8); cut(span); }
  const iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/g; while ((r = iso.exec(u))) { push(real(+r[1]!, +r[2]!, +r[3]!), r.index); cut(r); }
  const lit = new RegExp(`\\b(?:(${JOURS.join('|')}) )?(?:le )?(\\d{1,2})(?:er)? ?(?:du mois de |de |d')?${M}\\b(?: (20\\d\\d))?`, 'g');
  while ((r = lit.exec(u))) { push(next(mois(r[3]!), +r[2]!, r[4]), r.index, false, r[1]); cut(r); }
  const num = new RegExp(`\\b(?:(${JOURS.join('|')}) )?(?:le )?(\\d{1,2})[/.](\\d{1,2})(?:[/.](20\\d\\d|\\d\\d))?\\b`, 'g');
  while ((r = num.exec(u))) { push(next(+r[3]!, +r[2]!, r[4]), r.index, false, r[1]); cut(r); }
  const vague = new RegExp(`\\b(debut|mi|milieu|courant|fin|en|au mois de|pour|vers)(?: du mois)?(?: de| d')?[ -]?${M}\\b(?: (20\\d\\d))?`, 'g');
  while ((r = vague.exec(u))) { const m = mois(r[2]!), d = r[1] === 'debut' ? 3 : r[1] === 'fin' ? 26 : 15; push(next(m, d, r[3]), r.index, true); cut(r); }
  out.sort((a, b) => a.i - b.i);
  // le retour est toujours après le départ (« je pars en décembre et je rentre en janvier »)
  for (let i = 1; i < out.length; i++) if (out[i]!.iso <= out[i - 1]!.iso && out[i]!.iso > after) { const [y, m, d] = out[i]!.iso.split('-').map(Number), n = real(y! + 1, m!, d!); if (n && gap(out[i - 1]!.iso, n) < 330) out[i]!.iso = n; }
  return out;
}

const NOTME = /\b(client|cliente|clients|houari|karim|locataire|voiture|location|reservation|conteneur|bateau du|mon fils|ma femme part|mon frere|ma soeur|mes parents|ma mere|mon pere|travail|boulot|librairie|salle|sport|seance|entrainement|courses|dormir|rdv|rendez)\b/;
const HYPO = /\b(si je|si on|imagine|admettons|supposons|j'aimerais|je voudrais|je voulais|ca serait|ce serait mieux|l'an dernier|l'annee derniere|j'etais parti|je suis parti|tu penses|tu crois|vaut mieux)\b/;
const DZ = /\b(oran|algerie|algerien|bled|dz|au pays|wahran)\b/;
const GO = /\b(?:(?:je|j'|on|nous) ?(?:re)?(?:pars|part|partons|partirai|partira|decolle|decollera|m'en vais|vais partir|va partir|m'envole)|(?:mon|notre|le grand|le) (?:grand )?(?:depart|vol|billet|avion)|date (?:de|du) (?:mon |notre )?depart|mes dates|(?:mes|les) billets|j'ai (?:pris|achete|reserve) (?:le|les|mon|mes|nos) billets?)\b/;
const BACK = /\b(?:je|on|nous) ?(?:rentre\w*|reviens|revient|revenons|reviendrai|serai de retour|serai rentre)|\b(?:mon|notre|le|avec) ?retour\b|\bretour (?:le|vers|fin|debut|mi|en|au|prevu)\b|\bjusqu'(?:au|a|en)\b/;
const MAYBE = /\b(peut[- ]etre|sans doute|surement|probablement|normalement|je pense|je crois|a peu pres|environ|vers|pas (?:encore )?(?:sur|certain|confirme)|a confirmer|en principe|possible|on verra)\b/;

/** Morceau de phrase qui parle d'un départ ou d'un retour (pour ne pas couper « je pars le … et je rentre le … »). */
export const aboutTrip = (p: string): boolean => { const t = flat(p); return GO.test(t) || BACK.test(t); };
/** Ce qu'il a dit de son départ, ou null si la phrase parle d'autre chose. `cur` = départ déjà connu (sert à deviner s'il s'agit du même). */
export function readDepart(raw: string, today: string, cur: string | null = null, curBack: string | null = null): Dit | null {
  const t = flat(raw);
  if (!t || t.length > 220 || /\?\s*$/.test(t) || HYPO.test(t)) return null;
  const go = GO.exec(t), bk = BACK.exec(t);
  if (!go && !bk) return null;
  const own = /\b(?:mon|notre) (?:grand )?depart\b|\ble grand depart\b|\bdate (?:de|du) (?:mon |notre )?depart\b|\bmes dates\b/.test(t), dz = DZ.test(t);
  if (NOTME.test(t) && !own && !dz) return null;
  if (/\b(?:client|cliente|clients|locataire|houari|karim|conteneur)\b/.test(t)) return null;
  // un autre pays ou une autre ville : c'est un autre voyage, pas le grand départ
  const where = /\b(?:pars|part|partons|partirai|vol|billets?|depart|m'en vais)\b(?: \w+){0,2}? (?:a|en|au|aux|pour|vers|chez) (?:la |le |les |l')?([a-z][a-z-]{2,})/.exec(t)?.[1];
  if (where && !dz && !MOIS.some(m => m.startsWith(where.slice(0, 4))) && !/^(vacances|avion|famille|voiture|debut|fin|mi|milieu|deux|trois|quatre|cinq|six|une?|environ|ete|matin|soir|bon|mois|semaines?|jours?|toujours|definitif\w*)$/.test(where)) return null;
  const sure = !MAYBE.test(t), oneWay = /\b(aller simple|sans retour|pas de retour|definitif|definitivement|pour toujours|je ne reviens pas|je reviens pas|je rentre pas)\b/.test(t);
  const backUnknown = /\b(?:sais pas|connais pas|pas encore)\b.{0,30}\b(?:rentre|retour|reviens)|\bretour\b.{0,25}\b(?:pas (?:encore )?(?:sur|connu|fixe|decide)|inconnu|je sais pas|on verra)\b/.test(t);
  if (/\b(?:depart|voyage|vol)\b.{0,20}\b(?:annule|repousse|reporte|decale)|\b(?:je|on) (?:ne )?(?:pars?|part) (?:plus|pas)\b|\bj'annule (?:mon|le) depart\b/.test(t) && !datesIn(t, today).length) return own || dz || cur ? { date: null, back: null, sure: false, clear: own || dz, oneWay: false, cancel: true } : null;
  // « plus le 25 juin, le 3 juillet » / « pas le 25 mais le 28 juin » : la date rejetée ne compte pas
  const kept = t.replace(new RegExp(`\\b(?:pas|plus) (?:le |vers le |fin |debut |en )*(?:\\d{1,2}(?:er)?(?: ?${M}|[/.]\\d{1,2})?|${M})(?: 20\\d\\d)?`, 'g'), m => ' '.repeat(m.length));
  const l = datesIn(kept, today);
  // « le 28 » tout seul : même mois que le départ déjà connu
  if (!l.length && cur) { const d = /\ble (\d{1,2})(?:er)?\b(?! ?(?:h|heures?|eur|€|kg|jours?|semaines?|mois))/.exec(kept); if (d) { const base = bk && !go ? curBack : cur, iso = base ? real(+base.slice(0, 4), +base.slice(5, 7), +d[1]!) : null; if (iso && iso > today) l.push({ iso, i: d.index, about: false }); } }
  const w = /\b(?:pour|pendant|durant|reste|restons|restera|environ|duree de)(?: environ)? (\d{1,3}|un|une|deux|trois|quatre|cinq|six) (jours?|semaines?|mois)\b/.exec(t);
  const n = w ? ({ un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 } as Record<string, number>)[w[1]!] ?? +w[1]! : 0, days = w ? (w[2]!.startsWith('j') ? n : w[2]!.startsWith('s') ? n * 7 : n * 30) : undefined;
  const wd = l.find(x => x.wd != null && new Date(`${x.iso}T12:00:00Z`).getUTCDay() !== x.wd);
  const wrongDay = wd ? `le ${court(wd.iso)} est un ${JOURS[new Date(`${wd.iso}T12:00:00Z`).getUTCDay()]}, pas un ${JOURS[wd.wd!]}` : undefined;
  let a: Found | undefined, b: Found | undefined;
  if (go && bk && l.length === 1) { if (l[0]!.i > bk.index && (bk.index > go.index)) b = l[0]; else a = l[0]; }
  else if (!go) b = l[0];
  else if (bk && bk.index < go.index && l.length > 1 && l[0]!.i > bk.index && l[0]!.i < go.index) { b = l[0]; a = l[1]; }
  else { a = l[0]; b = l[1]; }
  // un retour tout seul (« je rentre le 20 août ») ne veut dire quelque chose que si le départ est connu et avant
  if (!go && (!b || !cur || (b.iso <= cur && !b.about))) return null;
  if (a && b && !go!) return null;
  if (!a && !b && !oneWay && !days && !backUnknown) return null;
  if (!a && !own && !dz && !(b && cur) && !cur) return null;
  if (!a && !b && !own && !dz && !/\bdepart\b/.test(t)) return null;
  const close = !!(a && cur && Math.abs(gap(cur, a.iso)) <= 75);
  return { date: a?.iso ?? null, back: b?.iso ?? null, sure: sure && !a?.about, clear: own || dz || close || (!a && !!cur), oneWay, days, wrongDay, backUnknown };
}
/** « c'est quand mon départ », « je pars quand », « dans combien de jours je pars ». */
export const departAsk = (raw: string): boolean => { const t = flat(raw).replace(/[ ?!.]+$/, ''); return t.length < 80 && !/\b(client|houari|voiture|travail|salle|sport|bosser)\b/.test(t) && (/\b(?:c'est quand|quelle est|c'est quoi|rappelle[- ]moi|donne[- ]moi|montre[- ]moi)\b.{0,12}\b(?:mon (?:grand )?depart|ma date de depart|la date de mon depart|mes dates(?: de depart)?)$/.test(t) || /^(?:mon (?:grand )?depart|mes dates de depart)$/.test(t) || /^(?:je|on) part?s? quand(?: (?:a oran|en algerie|au bled))?$/.test(t) || /\bcombien de (?:jours|temps|semaines)\b.{0,20}\b(?:mon depart|je pars?|on part)\b(?! (?:au|a la|du))/.test(t)); };

export async function getDepart(): Promise<Depart | null> { return kvJson<Depart | null>(KEY, null); }
/** Ce jour-là, est-il parti ? Seulement avec une date SÛRE. Retour pas encore connu : un mois, puis on lui redemande. */
export function goneOn(d: Depart | null, date: string): boolean { return !!d?.sure && date >= d.date && date <= (d.back ?? add(d.date, d.oneWay ? 3650 : 30)); }

// ── Ce qu'il y a à faire avant, seulement quand la date est sûre ─────────────
interface Todo { id: string; text: string; before: number; cat: string }
export function todosFor(d: Pick<Depart, 'date' | 'back' | 'ticket' | 'oneWay'>, today: string): Array<Todo & { due: string }> {
  const when = d.back ? `du ${court(d.date)} au ${court(d.back)}` : `à partir du ${court(d.date)}`;
  const l: Todo[] = [
    { id: 'papiers', text: 'Vérifier les passeports et papiers de toute la famille pour le départ', before: 120, cat: 'admin' },
    ...(d.ticket ? [] : [{ id: 'billets', text: `Prendre les billets pour Oran (${when})`, before: 100, cat: 'admin' }]),
    { id: 'conge', text: `Demander mes jours de congé ${when}`, before: 90, cat: 'admin' },
    { id: 'sante', text: 'Ordonnances, carnets de santé et de quoi tenir tout le séjour', before: 21, cat: 'sante' },
    { id: 'relais', text: 'Mon départ : dire qui fait quoi en Belgique pendant mon absence', before: 21, cat: 'perso' },
    { id: 'maison', text: 'Avant de partir : factures, courrier, assurance et maison', before: 10, cat: 'maison' },
    { id: 'valise', text: 'Faire les valises et enregistrer le vol', before: 3, cat: 'perso' },
  ];
  // plus assez de temps : tout de suite, mais jamais le jour même du départ
  const soon = add(today, 2), last = add(d.date, -1);
  return l.map(x => { const at = add(d.date, -x.before); return { ...x, due: at > today ? at : soon < last ? soon : last > today ? last : today }; });
}

const WHEN = (d: Pick<Depart, 'date' | 'back' | 'sure' | 'oneWay'>) => `${d.sure ? 'le' : 'vers le'} ${dit(d.date)}${d.back ? `, retour le ${dit(d.back)} (${gap(d.date, d.back)} jours sur place)` : d.oneWay ? ', sans date de retour' : ''}`;

/** Fait suivre la date partout. Chaque étape est à part : si une échoue, il le sait, les autres sont faites. */
export async function applyDepart(p: { date: string; back?: string | null; sure: boolean; oneWay?: boolean; ticket?: boolean }): Promise<string> {
  const today = localNow().date, old = await getDepart(), prime = await import('./prime.js');
  const back = p.back !== undefined ? p.back : old?.back && old.back > p.date ? old.back : null;
  if (p.date <= today) return `❌ Le ${dit(p.date)} est déjà passé. Redonne-moi la date avec l'année.`;
  if (p.date > add(today, 730)) return '❌ C\'est dans plus de deux ans. Redonne-moi la date avec l\'année.';
  if (back && back <= p.date) return `❌ Le retour (${dit(back)}) est avant le départ (${dit(p.date)}). Redonne-moi les deux dates.`;
  const before = old?.date ?? (await prime.departDate());
  const d: Depart = { ...(old ?? {}), date: p.date, back, sure: p.sure, oneWay: back ? false : p.oneWay ?? old?.oneWay, ticket: p.ticket ?? (old?.ticket && old.date === p.date), at: new Date().toISOString(),
    history: [...(old?.history ?? []), ...(old && (old.date !== p.date || old.back !== back) ? [{ date: old.date, back: old.back, at: old.at }] : [])].slice(-10) };
  await kvPut(KEY, d); await kvPut(`${KEY}:q`, null);
  const did: string[] = [], bad: string[] = [];
  const step = async (name: string, f: () => Promise<string | null | void>) => { try { const r = await f(); if (r) did.push(r); } catch (e) { console.warn('[depart]', name, e instanceof Error ? e.message : e); bad.push(name); } };
  await step('ton programme 2027', async () => { await prime.moveDepart(p.date); return `Programme 2027 et objectif FORME calés sur le ${court(p.date)}`; });
  await step('ton agenda', async () => {
    const G = await import('./google-calendar.js');
    const keep: string[] = [];
    for (const id of d.events ?? []) if (!(await G.deleteAgendaEvent(id))) keep.push(id);
    d.events = keep;
    if (!d.sure) return d.events.length ? null : undefined;
    // le billet met déjà le vol dans l'agenda : pas de doublon
    if (d.ticket) return null;
    const a = await G.createAgendaEvent('✈️ Départ pour Oran', p.date, add(p.date, 1), undefined, true);
    if (!a) throw new Error('agenda injoignable');
    d.events.push(a);
    if (back) { const b = await G.createAgendaEvent('✈️ Retour d\'Oran', back, add(back, 1), undefined, true); if (!b) throw new Error('agenda injoignable'); d.events.push(b); }
    return back ? 'Départ et retour mis dans l\'agenda' : 'Départ mis dans l\'agenda';
  });
  await step('tes tâches', async () => {
    const T = await import('./taches.js'), ids = { ...(d.tasks ?? {}) };
    const list = await T.tachesList(), open = new Set([...list.today, ...list.late, ...list.upcoming, ...list.nodate].map(t => t.id)), done = new Set(list.done.map(t => t.id));
    if (!d.sure) { for (const [k, id] of Object.entries(ids)) if (open.has(id)) { await T.tacheAct(id, 'remove'); delete ids[k]; } d.tasks = ids; return null; }
    const want = todosFor(d, today); let n = 0;
    for (const x of want) {
      const id = ids[x.id];
      if (id && open.has(id)) await T.tacheAct(id, 'edit', { text: x.text, due: x.due });
      else if (id && done.has(id)) continue;                                   // déjà fait : on ne le redemande pas
      else if (!id) { const r = await T.tacheAdd({ text: x.text, due: x.due, cat: x.cat, lieu: '' }); ids[x.id] = 'dup' in r ? r.dup.id : r.id; n++; }
    }
    if (d.ticket && ids['billets'] && open.has(ids['billets'])) await T.tacheAct(ids['billets'], 'done');
    d.tasks = ids;
    return n ? `${n} choses à faire avant, chacune à sa date, dans Mes tâches` : 'Tes tâches de départ ont changé de date avec';
  });
  d.retry = bad.length > 0;
  await kvPut(KEY, d);
  const clash = d.sure ? await conflicts(d).catch(() => null) : [];
  const weeks = Math.floor(gap(today, p.date) / 7);
  return [`✅ C'est noté : tu pars ${WHEN(d)}. C'est dans ${gap(today, p.date)} jours${weeks > 3 ? ` (${weeks} semaines)` : ''}.${before && before !== p.date && old?.sure ? ` Avant, c'était le ${court(before)}.` : ''}`,
    did.length ? `\n${did.map(x => `• ${x}`).join('\n')}` : '',
    clash?.length ? `\n⚠️ Déjà prévu en Belgique pendant ton absence :\n${clash.map(x => `• ${x}`).join('\n')}\nDis-moi ce que je déplace ou ce que j'annule.` : '',
    clash === null && !bad.includes('ton agenda') ? '\n⚠️ Je n\'ai pas pu lire ton agenda pour chercher ce qui tombe pendant ton absence.' : '',
    bad.length ? `\n❌ Pas réussi : ${bad.join(', ')}. Je recommence tout seul demain matin.` : '',
    !d.sure ? '\nJe garde ça comme une date à confirmer : rien dans l\'agenda. Quand c\'est sûr, dis « je pars le … ».' : !d.back && !d.oneWay ? '\nEt tu rentres quand ? Si tu ne sais pas encore, tu me le diras plus tard.' : ''].filter(Boolean).join('\n');
}
/** Ce qui est déjà prévu en Belgique pendant qu'il n'est pas là (rien n'est déplacé sans son accord). */
async function conflicts(d: Depart): Promise<string[] | null> {
  const G = await import('./google-calendar.js'), end = add(d.back ?? add(d.date, 30), 1);
  const evs = await G.listAgendaRange(`${d.date}T00:00:00Z`, `${end}T00:00:00Z`, 250);
  if (!evs) return null;
  const mine = new Set(d.events ?? []), out: string[] = [];
  for (const e of evs) {
    const t = (e.summary ?? '').trim(), x = e as { id?: string; recurringEventId?: string };
    // les locations sont à Oran : il sera sur place ; la routine de Belgique se met en pause toute seule
    if (!t || x.recurringEventId || mine.has(x.id ?? '') || /^[🚗🔑🛬🟢✈🧳]|oran|alg[ée]rie|travail|magasin|s[ée]ance|salle|r[ée]veil|location|loyer/iu.test(t)) continue;
    out.push(`${t.slice(0, 60)}, le ${court(String(e.start?.dateTime ?? e.start?.date ?? '').slice(0, 10))}`);
  }
  return [...new Set(out)].slice(0, 6);
}

/** Texte de sa date, pour « c'est quand mon départ ». */
export async function departText(): Promise<string> {
  const today = localNow().date, d = await getDepart(), date = d?.date ?? await (await import('./prime.js')).departDate();
  if (!date || date < today) return 'Je n\'ai pas de date de départ. Dis-moi « je pars le … ».';
  const base = d ?? { date, back: null, sure: false };
  let left = '';
  if (d?.tasks) { const l = await (await import('./taches.js')).tachesList().catch(() => null), ids = new Set(Object.values(d.tasks)); const o = l ? [...l.late, ...l.today, ...l.upcoming].filter(t => ids.has(t.id)) : []; if (o.length) left = `\n\nEncore à faire avant :\n${o.map(t => `• ${t.text}${t.due ? ` (${court(t.due)})` : ''}`).join('\n')}`; }
  return `✈️ Tu pars ${WHEN(base)}, dans ${gap(today, date)} jours.${base.sure ? base.back || base.oneWay ? '' : ' Retour pas encore connu.' : ' Date à confirmer : dis « je pars le … au … » dès que tu la connais.'}${left}`;
}

const YES = /^(?:oui|ouais|yes|exact|exactement|c'est ca|voila|c'est bon|ok|d'accord|oui c'est ca|oui oran|oui c'est bon|confirme|je confirme|na3am|wah|ih)(?: (?:merci|khoya|frere|oui))?$/, NO = /^(?:non|nn|pas du tout|non non|non pas ca|c'est pas ca|la la)(?: (?:merci|khoya|frere))?$/;
/** Appelé pour chaque message de Kouider. null = la phrase ne parle pas de son départ. */
export async function departTurn(own: string): Promise<string | null> {
  const t = flat(own).replace(/[ !.,]+$/, ''), today = localNow().date;
  if (departAsk(own)) return departText();
  if (YES.test(t) || NO.test(t)) {
    const q = await kvJson<Pending | null>(`${KEY}:q`, null); if (!q || Date.now() - q.at > 15 * 60_000) return null;
    await kvPut(`${KEY}:q`, null);
    return NO.test(t) ? 'D\'accord, je ne change rien à ton grand départ. Redis-moi la bonne date si je me suis trompé.' : applyDepart(q);
  }
  if (!GO.test(t) && !BACK.test(t)) return null;                               // la plupart des messages s'arrêtent ici, sans aucune lecture
  const d = await getDepart(), prime = await import('./prime.js'), cur = d?.date ?? await prime.departDate(), known = cur && cur > today ? cur : null;
  const r = readDepart(own, today, known, d?.back ?? null); if (!r) return null;
  if (r.cancel) {
    if (!r.clear && !d?.sure) return null;
    if (d?.sure) { await applyDepart({ date: d.date, back: d.back, sure: false }); return `D'accord, ton départ du ${court(d.date)} n'est plus sûr. Je l'ai retiré de l'agenda et de tes tâches. Donne-moi la nouvelle date dès que tu la connais.`; }
    return 'D\'accord, je garde ton départ sans date sûre. Donne-moi la nouvelle dès que tu la connais.';
  }
  const date = r.date ?? known; if (!date) return 'Je n\'ai pas encore ta date de départ. Tu pars quel jour ?';
  const back = r.back ?? (r.days ? add(date, r.days) : r.oneWay || r.backUnknown ? null : undefined);
  // il ne parle que du retour : la date de départ garde sa certitude
  const sure = r.date ? r.sure : d?.sure ?? false;
  if (!r.date && r.oneWay === false && back === undefined) return null;
  if (r.clear && !r.wrongDay) return applyDepart({ date, back, sure, oneWay: r.oneWay || undefined });
  await kvPut(`${KEY}:q`, { date, back: back ?? null, sure, oneWay: r.oneWay, at: Date.now() } satisfies Pending);
  return r.wrongDay ? `Petite vérification : ${r.wrongDay}. Tu pars bien le ${dit(date)}${back ? `, retour le ${dit(back)}` : ''} ? Réponds oui ou donne-moi la bonne date.`
    : `C'est ton grand départ pour Oran, le ${dit(date)}${back ? `, retour le ${dit(back)}` : ''} ? Réponds oui et je mets tout à jour. Si c'est un autre voyage, réponds non.`;
}

/** Un vrai billet pour l'Algérie vient d'être enregistré : la date devient sûre. Trop loin de la date prévue = on demande. */
export async function departFromTicket(out: { from?: string; to?: string; departAt: number; tz: string }, back?: { departAt: number; tz: string }): Promise<string> {
  if (!/oran|alger|alg[ée]rie|\b(orn|alg|tlm|czl)\b/i.test(out.to ?? '') || /oran|alger|alg[ée]rie|\b(orn|alg)\b/i.test(out.from ?? '')) return '';
  const today = localNow().date, date = localNow(out.departAt, out.tz).date, ret = back ? localNow(back.departAt, back.tz).date : undefined;
  if (date <= today) return '';
  const d = await getDepart(), cur = d?.date ?? await (await import('./prime.js')).departDate();
  if (d?.ticket && d.date === date && (!ret || d.back === ret)) return '';
  if (cur && Math.abs(gap(cur, date)) <= 45) return applyDepart({ date, back: ret, sure: true, ticket: true });
  await kvPut(`${KEY}:q`, { date, back: ret ?? null, sure: true, ticket: true, at: Date.now() } satisfies Pending);
  return `Ce billet, c'est ton grand départ pour Oran, le ${dit(date)}${ret ? `, retour le ${dit(ret)}` : ''} ? Réponds oui et je mets tout à jour. Sinon réponds non : je le garde comme un voyage à part.`;
}
/** Chaque matin : si l'agenda ou les tâches étaient en panne le jour où il a donné sa date, on finit le travail. */
export async function departRetry(): Promise<void> { const d = await getDepart(); if (d?.retry && d.date > localNow().date) await applyDepart({ date: d.date, back: d.back, sure: d.sure }); }
/** Une ligne pour tous les cerveaux : LA date juste, quoi que disent les vieux souvenirs. */
export async function departLine(): Promise<string> {
  const today = localNow().date, k = await getDepart(), p = k ? null : await (await import('./prime.js')).departDate(), d = k ?? (p ? { date: p, back: null, sure: false, oneWay: false } : null); if (!d || (d.back ?? d.date) < today) return '';
  return `DATE DE SON GRAND DÉPART POUR ORAN (la seule juste ; une autre date dans un vieux souvenir est fausse) : ${WHEN(d)}. ${d.sure ? 'Date confirmée par lui.' : 'PAS confirmée : ne la présente jamais comme sûre.'}${d.sure && !d.back && !d.oneWay ? ' Retour inconnu.' : ''} S'il donne une nouvelle date : outil ma_semaine action date_depart.`;
}
/** Dans le message du dimanche, une fois par mois, tant que la date n'est pas sûre. */
export async function departNudge(monday: string): Promise<string> {
  if (+monday.slice(8) > 7) return '';
  const d = await getDepart(), date = d?.date ?? await (await import('./prime.js')).departDate(), left = date ? gap(monday, date) : 0;
  if (!date || left <= 0 || left > 170) return '';
  return !d?.sure ? '\n✈️ Tu connais ta date de départ ? Dis « je pars du … au … » et je m\'occupe du reste.' : !d.back && !d.oneWay ? '\n✈️ Il me manque ta date de retour. Dis « je rentre le … ».' : '';
}
