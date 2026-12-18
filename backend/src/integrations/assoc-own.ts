/**
 * Les affaires à LUI de l'associé (18/12, Kouider : « les trucs privés à moi, et lui il a ses trucs à lui »).
 * Ses rappels et ses notes : rangés à part (kv `assoc:own`), jamais mélangés à la mémoire ni aux rappels de Kouider.
 * Mêmes noms d'outils que Kouider (schedule_reminder, remember_info…), détournés ici dans executeTool quand c'est lui qui parle.
 */
import { kvJson, kvPut } from './ai-util.js';

const KEY = 'assoc:own', TZ = 'Africa/Algiers';
interface Rem { id: string; at: number; text: string; done?: boolean }
interface Note { id: string; at: string; text: string }
interface Own { rems: Rem[]; notes: Note[] }
const uid = () => Math.random().toString(36).slice(2, 7);
let chain: Promise<unknown> = Promise.resolve();
const edit = <T>(f: (o: Own) => T): Promise<T> => { const p = chain.then(async () => { const o = await load(), r = f(o); await kvPut(KEY, o); return r; }); chain = p.catch(() => {}); return p; };
const load = async (): Promise<Own> => { const o = await kvJson<Partial<Own>>(KEY, {}); return { rems: o.rems ?? [], notes: o.notes ?? [] }; };
const when = (t: number) => new Date(t).toLocaleString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
/** Heure d'Oran (UTC+1 toute l'année) → instant. */
const instant = (date: string, hm: string) => Date.parse(`${date}T${hm}:00+01:00`);

export const OWN_TOOLS = new Set(['schedule_reminder', 'list_intentions', 'cancel_intention', 'remember_info', 'recall_memory', 'forget_memory_fact']);
export async function ownTool(name: string, i: Record<string, unknown>, now = Date.now()): Promise<string> {
  const s = (k: string) => String(i[k] ?? '').trim();
  if (name === 'schedule_reminder') {
    const text = s('message').slice(0, 300); if (!text) return '❌ Rappeler quoi ?';
    let at = NaN; const today = new Date(now).toLocaleDateString('en-CA', { timeZone: TZ }), m = s('at_time').match(/^(\d{1,2})[:h](\d{2})?$/i), hm = m ? `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}` : '';
    if (s('at_time') && !hm) return '❌ Heure pas comprise (exemple : 18:00).';
    if (Number(i['delay_minutes']) > 0) at = now + Number(i['delay_minutes']) * 60_000;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(s('at_date'))) at = instant(s('at_date'), hm || '09:00');
    else if (hm) { at = instant(today, hm); if (at <= now) at += 86_400_000; }
    if (!Number.isFinite(at)) return '❌ Pour quand ? (heure ou date)';
    if (at <= now) return '❌ Cette date est déjà passée.';
    await edit(o => { o.rems.push({ id: uid(), at, text }); o.rems = o.rems.filter(r => !r.done).slice(-100); });
    return `✅ Rappel noté : « ${text} », ${when(at)} (heure d'Oran). Il recevra une notification dans l'app.`;
  }
  if (name === 'remember_info') {
    const text = s('content').slice(0, 500); if (!text) return '❌ Retenir quoi ?';
    await edit(o => { if (!o.notes.some(n => n.text === text)) o.notes.push({ id: uid(), at: new Date(now).toISOString(), text }); o.notes = o.notes.slice(-200); });
    return `✅ Retenu pour lui (privé à lui) : « ${text} »`;
  }
  const key = (s('id') || s('query') || s('what') || s('text') || s('content') || s('fact')).toLowerCase();
  if (name === 'cancel_intention' || name === 'forget_memory_fact') {
    if (!key) return '❌ Lequel ?';
    const gone = await edit(o => { const hit = (x: { id: string; text: string }) => x.id === key || x.text.toLowerCase().includes(key); const list = name === 'cancel_intention' ? o.rems : o.notes, n = list.filter(hit); if (n.length === 1) { if (name === 'cancel_intention') o.rems = o.rems.filter(x => x !== n[0]); else o.notes = o.notes.filter(x => x !== n[0]); } return n; });
    return gone.length === 1 ? `✅ Enlevé : « ${gone[0]!.text} »` : gone.length ? `❓ Plusieurs : ${gone.map(g => `${g.id} « ${g.text} »`).join(' ; ')}` : '❌ Rien trouvé avec ces mots.';
  }
  const o = await load();
  if (name === 'list_intentions') { const l = o.rems.filter(r => !r.done).sort((a, b) => a.at - b.at); return l.length ? `⏰ Ses rappels :\n${l.map(r => `• ${r.id} : ${r.text}, ${when(r.at)}`).join('\n')}` : 'Aucun rappel prévu.'; }
  const l = o.notes.filter(n => !key || key.split(/\s+/).some(w => w.length > 2 && n.text.toLowerCase().includes(w)));
  return l.length ? `🧠 Ses notes :\n${l.slice(-30).map(n => `• ${n.text}`).join('\n')}` : 'Rien noté là-dessus.';
}
/** Rappels arrivés à l'heure (appelé toutes les 3 min). Marqués faits avant l'envoi : jamais deux fois. */
export async function dueReminders(now = Date.now()): Promise<string[]> {
  if (!(await load()).rems.some(r => !r.done && r.at <= now)) return [];
  return edit(o => { const l = o.rems.filter(r => !r.done && r.at <= now); for (const r of l) r.done = true; return l.map(r => r.text); });
}
export async function ownContext(): Promise<string> {
  const o = await load(); if (!o.notes.length) return '';
  return `🧠 CE QU'IL T'A DEMANDÉ DE RETENIR (ses notes à lui) :\n${o.notes.slice(-25).map(n => `• ${n.text}`).join('\n')}`;
}
