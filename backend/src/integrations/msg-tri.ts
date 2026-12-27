/**
 * 27/12 (veille hebdo, idée OpenClaw « améliorer tes automatismes d'après ce qui s'est vraiment passé ») :
 * Kouider coupe lui-même un type de message automatique : il y répond « stop » (plus jamais) ou « regroupe » (rangé dans « Le point »).
 * Une fois par semaine, dans « Le point » du dimanche soir, Dzaryx lui montre ceux auxquels il n'a jamais répondu. Rien n'est coupé sans lui.
 * Jamais coupés : clients, demandes, paiements, alertes, radars, appels, vols, programme privé, ses propres rappels.
 */
import { kvGetStrict } from './app-store.js';
import { kvJson, kvPut } from './ai-util.js';

type Mode = 'off' | 'digest';
interface Mute { mode: Mode; label: string; at: number }
interface Stat { label: string; days: Record<string, number>; reacted: number; first: number }
const MUTED = 'msg:muted', STATS = 'msg:kinds', ASK = 'msg:ask', DAY = 86_400_000;

const PROTECTED = /^(📲|📩|✉️|📧|🎵|💳|🚨|🕊️|💉|🩺|💊|🥤|📞|✈️|🛫|🛬|📸 Radar|🚓|🆕|✅|❌|✍️|🔐|🔘|🧪|📋 Le point|🔔 Pendant ton silence|🧹|🛠️|⏱|📱 Touche|🔕|🔔 (?!Relance)|⏰)|comprim|\bdemis?\b|wegovy|libert[ée]|whats ?app|nouvelle (demande|r[ée]servation)|paiement|pay[ée]r?\b|\bcaution|^⚠️ (?!Risque|D[ée]marchage)/iu;
const HIS_REMINDER = /^(⏰|🔔 (?!Relance|Pendant))|\brappel\b.*(que tu|demand)/iu;

const ADVICE = '🧠 Conseils spontanés';
/** « 🔥 Belle affaire : Opel Corsa 2014 » → « 🔥 Belle affaire » : le type, sans ce qui change d'un jour à l'autre. '' = pas un type. */
export function kindOf(text: string): string {
  const l = text.trim().split('\n')[0]!.replace(/[*_`#]/g, '').trim();
  if (!/^\p{Extended_Pictographic}/u.test(l)) return '';   // les messages automatiques commencent tous par un emoji
  // Conseils de la Conscience : phrase écrite par l'IA, jamais deux fois la même → un seul type, sinon « stop » ne coupait que cette phrase-là (27/12)
  if (/^🧠/u.test(l) && !/^🧠 (Tu as validé|Dans moins d'une heure|Autonomie|TA SEMAINE|MON ESPRIT|Aujourd'hui, pour l'instant|MÉMOIRE|CERVEAU|SOUVENIRS)/u.test(l)) return ADVICE;
  const emoji = /^\S+/.exec(l)![0].replace(/[\p{L}\p{N}].*$/u, '');
  for (const seg of l.slice(emoji.length).replace(/\([^)]*\)/g, ' ').split(/\s[—–-]\s|\s?:\s|[!?.]\s|«/)) {   // « 🍽️ 11h00 : c'est l'heure de manger » → le 1er morceau qui a des mots
    const w = seg.replace(/\b(lun|mar|mer|jeu|ven|sam|dim)(di|credi|dredi|edi|anche)?\b\.?/giu, ' ').replace(/\S*\d\S*/g, ' ').replace(/\s+/g, ' ').replace(/[\s:,;.!?…]+$/u, '').trim();
    if (/\p{L}{3}/u.test(w)) return `${emoji} ${w.split(' ').slice(0, 6).join(' ')}`;
  }
  return '';
}
const id = (kind: string) => kind.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\ufe0f]/g, '');
export const isProtected = (text: string): boolean => PROTECTED.test(text.trim().split('\n')[0]!);

// Lu à chaque envoi : gardé en mémoire (1 min). Base illisible = on garde la dernière version connue, jamais un message perdu.
let mem: { at: number; m: Record<string, Mute> } = { at: 0, m: {} };
async function muted(): Promise<Record<string, Mute>> {
  if (Date.now() - mem.at < 60_000) return mem.m;
  try { mem = { at: Date.now(), m: JSON.parse((await kvGetStrict(MUTED)) || '{}') as Record<string, Mute> }; } catch { mem.at = Date.now(); }
  return mem.m;
}
/** Avant d'écrire : relu pour de vrai. Base en panne = erreur, jamais ses autres réglages effacés. */
const fresh = async (): Promise<Record<string, Mute>> => JSON.parse((await kvGetStrict(MUTED)) || '{}') as Record<string, Mute>;
async function save(m: Record<string, Mute>): Promise<void> { mem = { at: Date.now(), m }; await kvPut(MUTED, m); }

/** Son choix pour ce message : 'off' (jamais envoyé), 'digest' (rangé dans Le point) ou null (comme d'habitude). */
export async function choiceFor(text: string): Promise<Mode | null> {
  const k = kindOf(text);
  if (!k || isProtected(text)) return null;
  return (await muted())[id(k)]?.mode ?? null;
}

const today = (t = Date.now()) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
let last: { id: string; at: number } | null = null;

/** Compte ce qui part vraiment, par type (30 jours). Rien de privé : les types protégés ne sont pas notés. */
export async function noteKind(text: string): Promise<void> {
  const k = kindOf(text);
  if (!k || isProtected(text)) { last = null; return; }
  const all = await kvJson<Record<string, Stat>>(STATS, {}), s = all[id(k)] ??= { label: k, days: {}, reacted: 0, first: Date.now() };
  s.days[today()] = (s.days[today()] ?? 0) + 1;
  const old = today(Date.now() - 30 * DAY);
  for (const [key, x] of Object.entries(all)) { for (const d of Object.keys(x.days)) if (d < old) delete x.days[d]; if (!Object.keys(x.days).length) delete all[key]; }
  last = { id: id(k), at: Date.now() };
  await kvPut(STATS, all);
}
/** Il a écrit : le message automatique cité, ou le dernier s'il date de moins de 20 min, lui a servi. */
export async function noteReaction(quoted?: string): Promise<void> {
  const k = quoted ? id(kindOf(quoted)) : last && Date.now() - last.at < 20 * 60_000 ? last.id : '';
  if (!quoted) last = null;
  if (!k) return;
  const all = await kvJson<Record<string, Stat>>(STATS, {});
  if (all[k]) { all[k].reacted++; await kvPut(STATS, all); }
}

const F = '(?:\\s*(?:stp|svp|s\'il te pla[iî]t|merci|dzaryx|frere|fr[èe]re))*[\\s.!]*$';
const THIS = '(?:[çc]a|[çc]a l[àa]|celui[- ]l[àa]|ce (?:type|genre) de messages?|ces? messages?(?:[- ]l[àa])?|(?:de )?m[\'e ]?\\s?envoyer (?:[çc]a|ce (?:type|genre) de messages?|ces? messages?(?:[- ]l[àa])?))';
const NUM = '(?:\\s*(?:le |la |les )?(?:n[°o]\\s*)?(\\d))';
const OFF_RE = new RegExp(`^(?:stop|arr[eê]te|coupe)(?:\\s+(?:avec |de )?${THIS}|${NUM})?${F}`, 'i');
const OFF2_RE = new RegExp(`^(?:(?:ne |n')?m['e]\\s?envoies? plus (?:jamais )?${THIS}|(?:je )?(?:ne |n')?(?:en )?veux plus (?:de |recevoir )?${THIS}|plus (?:jamais )?(?:de )?${THIS}|j'en veux plus)${F}`, 'i');
const GROUP_RE = new RegExp(`^(?:regroupe|range|mets)(?:[- ]?(?:les?|la))?(?:\\s+${THIS}|${NUM})?(?:\\s+(?:dans|avec) le point)?${F}`, 'i');
const LIST_RE = /^(?:quels?|liste|montre)\b.{0,20}messages?.{0,25}(?:coup[ée]s?|arr[êe]t[ée]s?|regroup[ée]s?)[\s?.!]*$/i;
const BACK_RE = /^(?:remets|r[ée]active|renvoie)(?:[- ]moi)?\s+(?:(tous les messages|les messages coup[ée]s)|(?:les? |la )?messages?\s+(.{3,60}?))[\s.!]*$/i;

const parts = (q: string): string[] => q.split(/\n+\s*[—–-](?:\s*[—–-]){2}\s*\n+/).map(p => p.replace(/^📋 Le point[^\n]*\n+/u, '').trim()).filter(p => kindOf(p));

/** Réponse directe si son message règle un type de message automatique, sinon null (le cerveau répond). */
export async function triTurn(message: string, quoted?: string): Promise<string | null> {
  const m = message.trim();
  if (m.length > 90) return null;
  if (LIST_RE.test(m)) {
    const l = Object.values(await muted());
    return l.length ? `🔕 Tes réglages :\n${l.map(x => `• ${x.label} : ${x.mode === 'off' ? 'coupé' : 'rangé dans « Le point »'}`).join('\n')}\n\nPour en remettre un : « remets le message ${l[0]!.label.replace(/^\S+\s/, '')} ».` : '🔔 Aucun message coupé. Pour en couper un, réponds « stop » dessus (ou « regroupe » pour l\'avoir dans « Le point »).';
  }
  const back = BACK_RE.exec(m);
  if (back) {
    const all = await fresh();
    const hit = Object.keys(all).filter(k => back[1] || k.includes(id(back[2]!.trim())));
    if (!hit.length) return null;   // « renvoie le message à Karim » : pas pour nous
    const names = hit.map(k => all[k]!.label);
    for (const k of hit) delete all[k];
    await save(all);
    return `🔔 Remis comme avant : ${names.join(', ')}.`;
  }
  const off = OFF_RE.exec(m) ?? OFF2_RE.exec(m), group = off ? null : GROUP_RE.exec(m);
  if (!off && !group) return null;
  const n = Number((off ?? group)![1] ?? 0);
  const ask = await kvJson<{ at: number; kinds: string[] } | null>(ASK, null);
  const asked = ask && Date.now() - ask.at < 3 * DAY ? ask.kinds : [];
  let kind = '';
  if (n && asked[n - 1] && (!quoted || quoted.includes('🧹'))) kind = asked[n - 1]!;
  else if (!quoted) return null;   // « stop » tout seul : autre chose (traducteur, livre, test client…)
  else {
    const p = parts(quoted);
    if (p.length > 1 || (/^📋 Le point/u.test(quoted) && p.length)) {   // message groupé : lequel ?
      if (!n && p.length > 1) return `Ce message en réunit ${p.length}. Lequel ?\n${p.map((x, i) => `${i + 1}. ${kindOf(x)}${isProtected(x) ? ' (je le garde toujours)' : ''}`).join('\n')}\n\nRéponds encore sur le même message : « stop 1 » ou « regroupe 2 ».`;
      const x = p[(n || 1) - 1];
      if (!x) return `Il n'y a que ${p.length} infos dans ce message.`;
      quoted = x;
    }
    if (HIS_REMINDER.test(quoted.trim())) return null;   // un rappel qu'il a demandé : le cerveau l'annule avec ses outils
    if (isProtected(quoted)) return /^✅|^✍️|^❌/u.test(quoted.trim()) ? null : '🔒 Celui-là, je ne le coupe pas : clients, paiements, alertes et santé passent toujours. Dis-moi ce qui te gêne dedans et je le corrige.';
    kind = kindOf(quoted);
    if (!kind) return null;   // une réponse normale, pas un message automatique
    // Une réponse du cerveau peut commencer par un emoji : seulement les types que Dzaryx envoie vraiment de lui-même
    if (!(await kvJson<Record<string, Stat>>(STATS, {}))[id(kind)] && !(await inHistory(kind))) return null;
  }
  const mode: Mode = off ? 'off' : 'digest';
  await save({ ...await fresh(), [id(kind)]: { mode, label: kind, at: Date.now() } });
  const back1 = `« remets le message ${kind.replace(/^\S+\s/, '')} »`;
  return mode === 'off' ? `🔕 C'est coupé : je ne t'envoie plus « ${kind} ».\nPour le remettre : ${back1}.`
    : `📋 Rangé : « ${kind} » arrive maintenant dans « Le point » (12h30 ou 21h15), plus tout seul.\nPour le remettre : ${back1}.`;
}

async function inHistory(kind: string): Promise<boolean> {
  const { supabase } = await import('./supabase.js');
  const { data } = await supabase.from('proactive_history').select('text').eq('actor', 'kouider')
    .gte('created_at', new Date(Date.now() - 30 * DAY).toISOString()).like('text', `${kind.split(' ').slice(0, 2).join(' ').replace(/[%_]/g, '')}%`).limit(20);
  return (data ?? []).some(x => id(kindOf(String((x as { text: string }).text))) === id(kind));
}

/** Types envoyés au moins 6 fois en 14 jours sans la moindre réaction. */
export function quietKinds(all: Record<string, Stat>, skip: Set<string>, now = Date.now()): Array<{ id: string; label: string; n: number }> {
  const from = today(now - 14 * DAY);
  return Object.entries(all).filter(([k, s]) => !skip.has(k) && !s.reacted && now - s.first >= 10 * DAY)
    .map(([k, s]) => ({ id: k, label: s.label, n: Object.entries(s.days).reduce((t, [d, c]) => t + (d >= from ? c : 0), 0) }))
    .filter(x => x.n >= 6).sort((a, b) => b.n - a.n).slice(0, 3);
}

/** Dimanche soir, dans « Le point » : jamais un message de plus. Un type gardé n'est pas reproposé avant 60 jours. */
export async function weeklyTri(): Promise<string> {
  const told = await kvJson<Record<string, number>>('msg:asked', {});
  const skip = new Set([...Object.keys(await muted()), ...Object.entries(told).filter(([, t]) => Date.now() - t < 60 * DAY).map(([k]) => k)]);
  const q = quietKinds(await kvJson<Record<string, Stat>>(STATS, {}), skip);
  if (!q.length) return '';
  await kvPut('msg:asked', { ...told, ...Object.fromEntries(q.map(x => [x.id, Date.now()])) });
  await kvPut(ASK, { at: Date.now(), kinds: q.map(x => x.label) }, 3 * 86_400);
  return `🧹 Je te parle trop ? Ces messages reviennent souvent et tu n'as jamais répondu juste après :\n${q.map((x, i) => `${i + 1}. ${x.label} (${x.n} fois en 2 semaines)`).join('\n')}\n« stop 1 » = plus jamais · « regroupe 1 » = dans Le point · rien = je continue.`;
}
