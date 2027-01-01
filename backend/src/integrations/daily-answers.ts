// QUESTIONS DE TOUS LES JOURS (27/12, Kouider : « booste le cerveau au maximum ») : « qui arrive demain », « c'est quoi le plan »,
// « la Clio elle est où », « il me reste combien de snus », « annule ce que tu viens de faire », « merci ».
// Les vraies données sont déjà là : le code répond tout de suite, exactement, même quand les cerveaux gratuits sont saturés.
import { campAsk, type CampAsk } from '../marketing/import-ads.js';
import { localNow } from './morning-routine.js';

type Direct = { text: string; direct: boolean };
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const say = (d: string, today: string) => d === today ? "aujourd'hui" : d === add(today, 1) ? 'demain' : new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const h = (x: string) => x.replace(':', 'h');

export type Ask = { k: 'moves'; from: number; days: number } | { k: 'plan'; from: number; days: number } | { k: 'car'; car: string } | { k: 'stock' | 'undo' | 'merci' | 'la' | 'rappels' | 'msgs' | 'unpaid' | 'did' | 'style' | 'duel' | 'duelpub' } | { k: 'camp'; what: CampAsk };
/** Phrase courte et sans ambiguïté seulement ; tout le reste part au cerveau. */
export function dailyAsk(raw: string, cars: string[] = []): Ask | null {
  const t = norm(raw).replace(/^(?:(?:dis|hey|salut|dis moi|dzaryx|stp|au fait|khouya|frere|bon|et)[ ,]+)+/, '').replace(/[ ,]*(?:stp|s'il te plait|dzaryx|khouya|frere)?[ ?!.…]*$/, '');
  if (!t || t.length > 75) return null;
  if (/^(?:merci|mercii+|mrc|saha|sahit|nickel merci|ok merci|super merci|parfait merci|c'est bon merci|merci (?:beaucoup|a toi|bcp|bien|pour tout))$/.test(t)) return { k: 'merci' };
  if (/^(?:t'?es|tu es|es tu|t es) (?:la|dispo|reveille|toujours la)$/.test(t)) return { k: 'la' };
  if (/^(?:annule|efface|supprime|enleve|retire) (?:(?:ce que tu viens de (?:faire|mettre|noter|creer))|(?:le|ton) dernier rappel|le rappel que tu viens de (?:mettre|creer|faire))$/.test(t)) return { k: 'undo' };
  if (/^(?:c'est quoi |quels sont |montre(?:[ -]moi)? |liste(?:[ -]moi)? |donne(?:[ -]moi)? )?(?:mes|tous mes) rappels(?: en cours| prevus)?$/.test(t)) return { k: 'rappels' };
  if (/^(?:donne[- ]moi |prepare(?:[- ]moi)? |envoie[- ]moi |c'est quoi |quels sont )?(?:les |mes )?messages? (?:a envoyer|prets?|pour)(?: (?:aux|les|a mes|mes) clients?)?(?: (?:de |d')?(?:demain|aujourd'?hui|cette semaine))?$/.test(t) || /^(?:a )?quels? clients? (?:je dois|dois[- ]je|il faut) (?:ecrire|relancer|contacter)$/.test(t)) return { k: 'msgs' };
  if (/^(?:c'est )?qui (?:n'a |a )(?:pas |toujours pas |pas encore )(?:tout )?(?:paye|regle)$/.test(t) || /^qui (?:me )?doit (?:encore )?(?:de l'argent|payer|me payer)$/.test(t)) return { k: 'unpaid' };
  if (/^(?:qu'est[- ]ce que )?(?:tu as|t'as|ta) fait (?:quoi )?(?:aujourd'?hui|ce matin|pour moi aujourd'?hui)$/.test(t)) return { k: 'did' };
  if (/^(?:refais|fais|cree|donne)[- ]?(?:moi |la |moi la )?(?:une )?(?:autre )?(?:pub|video)? ?(?:avec |dans |en )(?:un )?(?:autre|nouveau) style$/.test(t)) return { k: 'style' };
  if (/^(?:fais|cree|lance)(?:[ -]moi)? (?:la |une )?(?:pub|video) (?:du |avec le )resultat(?: du duel| des votes)?$/.test(t)) return { k: 'duelpub' };
  const camp = campAsk(t); if (camp) return { k: 'camp', what: camp };
  if (/^(?:c'est quoi |donne[- ]moi |montre[- ]moi )?(?:le |les )?(?:resultats?|votes?|score) (?:du|des|de mon|sur le|pour le) (?:duel|votes?)(?: tiktok)?$/.test(t) || /^(?:c'est )?(?:qui|quelle voiture) (?:gagne|a gagne|mene) (?:le |dans le )?duel$/.test(t)) return { k: 'duel' };
  if (/^(?:il )?(?:me |nous )?manque quoi (?:pour )?(?:demain|aujourd'?hui)$/.test(t)) return { k: 'moves', from: /demain/.test(t) ? 1 : 0, days: 1 };
  const when = /\bapres[- ]demain\b/.test(t) ? { from: 2, days: 1 } : /\bdemain\b/.test(t) ? { from: 1, days: 1 } : /\b(?:cette semaine|la semaine|7 (?:prochains )?jours|prochains jours|bientot)\b/.test(t) ? { from: 0, days: 7 } : /\b(?:aujourd'?hui|ce soir|ce matin|cet aprem|la journee|du jour|ma journee)\b/.test(t) ? { from: 0, days: 1 } : null;
  if (/^(?:il y a |y a )?(?:qui|quel(?:s)? clients?) (?:est[- ]ce qui |c'est qui )?(?:arrive(?:nt)?|atterri(?:t|ssent)|vien(?:t|nent)|rentre(?:nt)?|rend(?:ent)?(?: (?:la|une|sa) voiture)?|part(?:ent)?|recupere(?:nt)?(?: une voiture)?)(?: (?:aujourd'?hui|demain|apres[- ]demain|ce soir|ce matin|cet aprem|cette semaine|la semaine|bientot|dans les prochains jours))?$/.test(t) && (when || t.split(' ').length <= 3)) return { k: 'moves', ...(when ?? { from: 0, days: 7 }) };
  if (/^(?:(?:c'est quoi|quels sont|donne[- ]moi|montre[- ]moi) )?(?:les |mes )?(?:arrivees|retours|departs|arrivees et (?:les )?retours)(?: clients?| des clients)? (?:de |d')?(?:aujourd'?hui|demain|apres demain|cette semaine|la semaine)$/.test(t)) return { k: 'moves', ...when! };
  if (/^(?:c'est quoi |quel est |donne[- ]moi |montre[- ]moi )?(?:le |mon |ma )?(?:plan|programme|planning|journee) (?:de |d'|pour |du )?(?:aujourd'?hui|demain|apres demain|la journee|jour|ce soir)$/.test(t) || /^(?:resume|raconte)[- ]?(?:moi)? (?:ma|la) journee$/.test(t) || /^(?:qu'est[- ]ce que|quoi|kesk|qu'est ce que) (?:j'ai|je fais|on a|on fait)(?: de prevu)? (?:aujourd'?hui|demain|apres demain)$/.test(t) || /^j'ai quoi(?: de prevu)? (?:aujourd'?hui|demain|apres demain)$/.test(t)) return { k: 'plan', from: when?.from ?? 0, days: 1 };
  if (/\bsnus\b/.test(t) && /^(?:(?:il |y )?(?:me |m'en )?reste (?:combien|quoi)|combien (?:il |y )?(?:me )?reste|combien (?:de snus )?(?:il )?(?:me )?reste|combien j'ai|j'ai combien|c'est quoi mon stock|mon stock|stock|etat du stock)\b/.test(t) && !/\bvend|argent|benef|euro|€/.test(t)) return { k: 'stock' };
  const m = /^(?:(?:elle|il) est ou|ou (?:est|elle est|se trouve)|c'est qui qui a|qui a|elle est ou) (?:la |le |l')?(.{2,24})$/.exec(t) ?? /^(?:la |le |l')?(.{2,24}?) (?:elle est|il est|est) (?:ou|chez qui|avec qui)$/.exec(t);
  if (m) { const q = m[1]!.trim(), c = cars.find(x => norm(x) === q) ?? (cars.filter(x => (` ${norm(x)} `).includes(` ${q} `)).length === 1 ? cars.find(x => (` ${norm(x)} `).includes(` ${q} `)) : undefined); if (c) return { k: 'car', car: c }; }
  return null;
}

let carMemo: { at: number; v: string[] } = { at: 0, v: [] };
async function carNames(): Promise<string[]> {
  if (Date.now() - carMemo.at < 10 * 60_000) return carMemo.v;
  const { supabase } = await import('./supabase.js');
  const { data } = await supabase.from('cars').select('name');
  if (data) carMemo = { at: Date.now(), v: data.map(c => String(c.name)) };
  return carMemo.v;
}
type Mv = { kind: string; client: string; car: string; date: string; time: string | null; missing: string[]; flags: Array<{ icon: string; text: string }> };
/** Une arrivée ou un retour, en français normal. */
export const moveLine = (m: Mv) => `${m.kind === 'arrivee' ? '🛬' : '🔑'} ${m.client} ${m.kind === 'arrivee' ? 'prend' : 'rend'} ${/^(?:la|le|une?)\s/i.test(m.car) ? m.car : `la voiture (${m.car})`}${m.time ? ` à ${h(m.time)}` : ', heure à demander'}${m.missing.length ? `. Il manque : ${m.missing.slice(0, 4).map(x => x.toLowerCase()).join(', ')}` : ''}`;

async function moves(from: number, days: number): Promise<string> {
  const { clientMoves } = await import('./taches-lies.js');
  const today = localNow(Date.now(), 'Africa/Algiers').date, a = add(today, from), b = add(today, from + days - 1);
  const l = (await clientMoves(from + days)).filter(m => m.date >= a && m.date <= b) as Mv[];
  if (!l.length) return days > 1 ? 'Personne dans les 7 prochains jours : ni arrivée, ni retour.' : `Personne ${say(a, today)} : ni arrivée, ni retour.`;
  if (days === 1) return `${say(a, today).replace(/^./, c => c.toUpperCase())} :\n${l.map(moveLine).join('\n')}`;
  return [...new Set(l.map(m => m.date))].map(d => `${say(d, today).replace(/^./, c => c.toUpperCase())} :\n${l.filter(m => m.date === d).map(moveLine).join('\n')}`).join('\n\n');
}

async function plan(off: number): Promise<string | null> {
  const { listAgendaRange } = await import('./google-calendar.js');
  const now = localNow(), d = add(now.date, off);
  const evs = await listAgendaRange(new Date(Date.parse(`${d}T00:00:00Z`) - 3 * 3600_000).toISOString(), new Date(Date.parse(`${d}T00:00:00Z`) + 26 * 3600_000).toISOString(), 60);
  if (!evs) return null;   // agenda muet : jamais « rien de prévu » au hasard
  const rows: Array<{ at: string; end: string; s: string }> = [], all: string[] = [];
  for (const e of evs as Array<{ summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }>) {
    const s = (e.summary ?? '').trim(); if (!s) continue;
    if (e.start?.dateTime) { const a = localNow(Date.parse(e.start.dateTime)), z = localNow(Date.parse(e.end?.dateTime ?? e.start.dateTime)); if (a.date === d) rows.push({ at: a.hhmm, end: z.date === d ? z.hhmm : '23:59', s }); }
    else if (e.start?.date && e.start.date <= d && (e.end?.date ?? '9') > d) all.push(s);
  }
  rows.sort((a, b) => a.at.localeCompare(b.at));
  const left = off === 0 ? rows.filter(r => r.end > now.hhmm) : rows, passed = rows.length - left.length;
  const { tachesList } = await import('./taches.js');
  const L = await tachesList().catch(() => null);
  const todo = !L ? [] : off === 0 ? [...L.late, ...L.today] : L.upcoming.filter(x => x.due === d);
  const { clientMoves } = await import('./taches-lies.js');
  const mv = (await clientMoves(off + 1).catch(() => [])).filter(m => m.date === d) as Mv[];
  const out = [
    ...(all.length ? [all.map(x => `• ${x} (toute la journée)`).join('\n')] : []),
    ...(left.length ? [left.map(r => `${r.at <= now.hhmm && off === 0 ? '▶️' : '•'} ${h(r.at)} ${r.s}${r.at <= now.hhmm && off === 0 ? ` (jusqu'à ${h(r.end)})` : ''}`).join('\n')] : []),
    ...(mv.length ? [`Clients :\n${mv.map(moveLine).join('\n')}`] : []),
    ...(todo.length ? [`À faire :\n${todo.slice(0, 6).map(x => `• ${x.text}${x.late ? ' (en retard)' : x.time ? ` à ${h(x.time)}` : ''}`).join('\n')}${todo.length > 6 ? `\n… et ${todo.length - 6} autres` : ''}`] : []),
  ];
  if (!out.length) return off === 0 ? (passed ? 'Tout ce qui était prévu aujourd\'hui est passé. Le reste de la journée est à toi.' : 'Rien de prévu aujourd\'hui, la journée est à toi.') : `Rien de prévu ${say(d, now.date)}.`;
  return `${off === 0 ? (passed ? 'Ce qui te reste aujourd\'hui' : 'Ta journée') : say(d, now.date).replace(/^./, c => c.toUpperCase())} :\n${out.join('\n\n')}`;
}

async function whereCar(car: string): Promise<string | null> {
  const { supabase } = await import('./supabase.js');
  const today = localNow(Date.now(), 'Africa/Algiers').date;
  const { data: c } = await supabase.from('cars').select('id').eq('name', car).limit(1).maybeSingle(); if (!c) return null;
  const { data, error } = await supabase.from('bookings').select('client_name, start_date, end_date, status').eq('car_id', c.id).in('status', ['CONFIRMED', 'ACCEPTED', 'ACTIVE']).gte('end_date', today).order('start_date').limit(3);
  if (error) return null;
  const now = data?.find(b => String(b.start_date).slice(0, 10) <= today), next = data?.find(b => String(b.start_date).slice(0, 10) > today);
  const nx = next ? ` Ensuite ${next.client_name} la prend ${say(String(next.start_date).slice(0, 10), today)}.` : '';
  if (now) return `${car} : avec ${now.client_name}, retour ${say(String(now.end_date).slice(0, 10), today)}.${nx}`;
  return `${car} : aucune location en cours aujourd'hui.${nx.replace(' Ensuite ', ' La prochaine : ')}`;
}

async function undo(sessionId: string): Promise<string | null> {
  const { redis } = await import('../queue/queue.js');
  const last = (await redis.lrange(`action:history:${sessionId}`, 0, 0).catch(() => [] as string[]))[0];
  const { listReminders, updateReminderStatus } = await import('../db/reminders.js');
  const r = (await listReminders(10)).find(x => x.status === 'PENDING' && x.session_id === sessionId && Date.now() - Date.parse(x.created_at) < 30 * 60_000);
  // seulement si le rappel est bien la DERNIÈRE chose faite ; sinon le cerveau regarde ce qu'il faut annuler
  if (!r) return null;
  if (last) { try { const a = JSON.parse(last) as { toolName: string; timestamp: number }; if (a.toolName !== 'schedule_reminder' && a.timestamp > Date.parse(r.created_at) + 5000) return null; } catch { return null; } }
  await updateReminderStatus(r.id, 'CANCELLED');
  const back = (await listReminders(20)).find(x => x.id === r.id);
  if (back?.status !== 'CANCELLED') return '⚠️ Je n\'ai pas réussi à l\'annuler, il est encore prévu. Redemande-moi dans une minute.';
  const at = localNow(Date.parse(r.remind_at));
  return `C'est annulé : je ne te rappellerai pas « ${r.message.slice(0, 90)} » (${say(at.date, localNow().date)} à ${h(at.hhmm)}).`;
}
async function reminders(): Promise<string> {
  const { listReminders } = await import('../db/reminders.js'), now = localNow().date;
  const l = (await listReminders(100)).filter(r => r.status === 'PENDING' && Date.parse(r.remind_at) > Date.now() && /kouider/.test(r.session_id ?? 'kouider')).sort((a, b) => a.remind_at.localeCompare(b.remind_at));
  if (!l.length) return 'Tu n\'as aucun rappel en attente.';
  return `Tes rappels :\n${l.slice(0, 12).map(r => { const a = localNow(Date.parse(r.remind_at)); return `• ${say(a.date, now)} à ${h(a.hhmm)} : ${r.message.slice(0, 90)}`; }).join('\n')}${l.length > 12 ? `\n… et ${l.length - 12} autres` : ''}`;
}

/** Les bons messages au bon moment, prêts à envoyer : un lien par client, WhatsApp s'ouvre, Kouider envoie. */
type Bk = { client_name: string | null; client_phone: string | null; client_lang?: string | null; start_date: string; end_date: string; nb_days: number | null; final_price: number | null; paid_amount: number | null; payment_status: string | null; status: string; currency?: string | null; cars?: { name?: string } | null };
async function nearBookings(back: number, ahead: number): Promise<Bk[]> {
  const { supabase } = await import('./supabase.js'), today = localNow(Date.now(), 'Africa/Algiers').date;
  const { data, error } = await supabase.from('bookings').select('*, cars(name)').in('status', ['CONFIRMED', 'ACCEPTED', 'ACTIVE', 'COMPLETED']).gte('end_date', add(today, -back)).lte('start_date', add(today, ahead)).order('start_date').limit(60);
  if (error) throw new Error('réservations illisibles');
  return (data ?? []) as unknown as Bk[];
}
const restOf = (b: Bk, today: string) => (b.payment_status ?? '').toUpperCase() === 'PAID' || String(b.start_date).slice(0, 10) <= today ? 0 : Math.max(0, (b.final_price ?? 0) - (b.paid_amount ?? 0));   // voiture récupérée = tout payé
async function clientMsgs(): Promise<string> {
  const { readyMessages, msgLang } = await import('./client-messages.js'), { supabase } = await import('./supabase.js');
  const today = localNow(Date.now(), 'Africa/Algiers').date, l = await nearBookings(7, 7);
  const tel = [...new Set(l.map(b => b.client_phone).filter(Boolean))] as string[];
  const { data: docs } = tel.length ? await supabase.from('client_documents').select('client_phone, type').in('client_phone', tel) : { data: [] };
  const out: string[] = [], seen = new Set<string>();
  for (const b of l) {
    const who = b.client_phone ?? b.client_name ?? ''; if (!who || seen.has(who)) continue;
    const mine = l.filter(x => (x.client_phone ?? x.client_name) === who), has = (t: string) => (docs ?? []).some(d => d.client_phone === b.client_phone && d.type === t);
    const ms = readyMessages(b.client_name ?? '', mine.map(x => ({ car: x.cars?.name, start: x.start_date, end: x.end_date, days: x.nb_days, total: x.final_price, rest: restOf(x, today), currency: x.currency, status: x.status })), today, { passport: has('passport'), license: has('license') }).filter(m => !/^(?:va|recap)$/.test(m.id));
    if (!ms.length) continue; seen.add(who);
    const n = (b.client_phone ?? '').replace(/\D/g, '').replace(/^00/, ''), num = n.length > 9 && !n.startsWith('0') ? n : '';
    out.push(`**${b.client_name ?? 'Client'}** (${b.cars?.name ?? 'voiture'})\n${ms.slice(0, 2).map(m => `• ${m.title}, ${m.why.toLowerCase()}${num ? ` : [ouvrir WhatsApp](https://wa.me/${num}?text=${encodeURIComponent(m.text[msgLang(b.client_lang)])})` : `\n« ${m.text[msgLang(b.client_lang)]} »`}`).join('\n')}`);
  }
  return out.length ? `${out.length === 1 ? 'Un client' : `${out.length} clients`} à qui écrire. Tu touches, tu relis, tu envoies :\n\n${out.slice(0, 8).join('\n\n')}` : 'Personne à qui écrire en ce moment : aucune arrivée dans les 7 jours, aucun retour récent.';
}
async function unpaid(): Promise<string> {
  const today = localNow(Date.now(), 'Africa/Algiers').date, l = (await nearBookings(0, 120)).filter(b => restOf(b, today) > 0), c = (b: Bk) => b.currency === 'DZD' ? 'DA' : '€', f = (n: number) => Math.round(n).toLocaleString('fr-FR');
  if (!l.length) return 'Côté locations, personne ne te doit rien : tout ce qui est à venir est réglé.';
  return `${l.length === 1 ? 'Un client doit' : `${l.length} clients doivent`} encore régler :\n${l.map(b => `• ${b.client_name} (${b.cars?.name ?? 'voiture'}, départ ${say(String(b.start_date).slice(0, 10), today)}) : reste ${f(restOf(b, today))} ${c(b)}${(b.paid_amount ?? 0) > 0 ? '' : ', aucun acompte reçu'}`).join('\n')}`;
}
async function didToday(sessionId: string): Promise<string> {
  const { redis } = await import('../queue/queue.js'), today = localNow().date;
  const h = (await redis.lrange(`action:history:${sessionId}`, 0, 80)).map(x => { try { return JSON.parse(x) as { toolName: string; success: boolean; timestamp: number; result?: string }; } catch { return null; } })
    .filter((x): x is NonNullable<typeof x> => !!x && x.success && localNow(x.timestamp).date === today && !/^(list|get|check|read|search|recall|show|find|fetch|watch|web_search|demain|esprit|travel)/.test(x.toolName)).reverse();
  const rows = h.map(a => { const r = (a.result ?? '').replace(/\[[^\]]*\]?/g, '').split('\n').map(s => s.trim()).filter(Boolean)[0] ?? ''; return r.length > 6 && !/^[{["❌]/.test(r) ? `• ${localNow(a.timestamp).hhmm.replace(':', 'h')} ${r.slice(0, 130)}` : ''; }).filter(Boolean);
  return rows.length ? `Ce que j'ai fait pour toi aujourd'hui dans cette discussion :\n${rows.slice(-12).join('\n')}` : "Aujourd'hui, tu ne m'as encore rien demandé à faire dans cette discussion, à part des questions.";
}

const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)]!;
export async function dailyAnswer(raw: string, sessionId: string): Promise<Direct | null> {
  const t = norm(raw); if (t.length > 95) return null;
  if (/what?s? ?app?/.test(t) && !/houari|karim|assoc/i.test(sessionId)) {
    const M = await import('./wa-montre.js'), k = M.waShowAsk(raw), text = k ? await M.waShow(k).catch(() => null) : null;
    if (text) return { text, direct: true };
  }
  const a = dailyAsk(raw, /\bou\b|\bqui\b/.test(t) ? await carNames().catch(() => []) : []);
  if (!a) return null;
  const text = a.k === 'merci' ? pick(['Avec plaisir khouya.', 'De rien, c\'est fait pour ça.', 'T\'inquiète, c\'est normal.', 'Quand tu veux.'])
    : a.k === 'la' ? pick(['Oui, je suis là. Dis-moi.', 'Toujours là. Tu as besoin de quoi ?', 'Oui khouya, je t\'écoute.'])
      : a.k === 'undo' ? await undo(sessionId) : a.k === 'rappels' ? await reminders()
        : a.k === 'stock' ? await (await import('./stock-produits.js')).stockText() : a.k === 'car' ? await whereCar(a.car)
          : a.k === 'msgs' ? await clientMsgs() : a.k === 'unpaid' ? await unpaid() : a.k === 'did' ? await didToday(sessionId)
          : a.k === 'camp' ? await (await import('../marketing/import-ads.js')).campaignTool(a.what)
          : a.k === 'duel' ? await (await import('../marketing/duel-votes.js')).duelText() : a.k === 'duelpub' ? await (await import('../marketing/pub-mg.js')).makePub({ pub_format: 'resultat' }, 'kouider')
          : a.k === 'style' ? await (await import('../marketing/pub-mg.js')).makePub({}, 'kouider') : a.k === 'plan' ? await plan(a.from) : a.k === 'moves' ? await moves(a.from, a.days) : null;
  return text ? { text, direct: true } : null;
}
