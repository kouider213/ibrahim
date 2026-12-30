import { isCarCapital, stripCtx } from './strip-ctx.js';
/**
 * IL VOIT L'AVENIR (Jarvis 4, 28/10/2026)
 *  - SIMULATION DE DEMAIN (21h) : agenda + routine + séance + locations + vols + prières + trajets + énergie → les
 *    collisions avant qu'elles arrivent et le plan B. Gardée pour le bilan « téléphone branché le soir ».
 *  - GARDIEN DES PROMESSES : tout ce qu'il promet (Telegram, appels, WhatsApp envoyés) → rappel avant l'échéance,
 *    avec « je le fais pour toi ? ».
 *  - GPS DE VIE : ses grands objectifs chiffrés → chaque dimanche, sur la route ou pas, avec une probabilité.
 *  - PLAN B PERMANENT : pour chaque location à venir, une voiture de secours libre aux mêmes dates.
 *  - CHANCES DE RÉSERVATION : chaque client WhatsApp noté (« 80 % », « touriste du prix 15 % »).
 *  - IL APPREND À MIEUX VENDRE : discussions qui finissent en réservation vs les autres → leçons chaque dimanche.
 *  - ANTI-REGRET : message énervé → version calme proposée ; prix sous son plancher → rappel (jamais bloquant).
 */
import { kvJson, kvPut, tg, ai, uid } from './ai-util.js';
import { jsonOf } from './media-util.js';
import { localNow, getRoutineConfig } from './morning-routine.js';
import { supabase } from './supabase.js';

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// ── Journal WhatsApp (pour les chances, la vente, les promesses) ─────────────
interface WaLog { chat: string; at: number; dir: 'in' | 'out'; text: string }
export async function logWa(chat: string, dir: 'in' | 'out', text: string): Promise<void> {
  if (await import('./client-test.js').then(m => m.isTestChat(chat)).catch(() => false)) return;   // 26/12 mode test client
  const l = await kvJson<WaLog[]>('wa:convlog', []);
  l.push({ chat: chat.slice(0, 80), at: Date.now(), dir, text: text.slice(0, 600) });
  await kvPut('wa:convlog', l.filter(x => Date.now() - x.at < 45 * 86_400_000).slice(-1500));
  // 06/12 : mémoire client totale — gardé pour toujours, fiche par personne
  void import('./client-memory.js').then(async m => { await m.remember('wa', chat, dir, text); if (dir === 'out') await m.closePromises('wa', chat); }).catch(() => {});
}

// ── Simulation de demain ─────────────────────────────────────────────────────
async function prayerTimes(date: string, city = 'Brussels', country = 'Belgium'): Promise<string> {
  try {
    const [y, m, d] = date.split('-');
    const r = await fetch(`https://api.aladhan.com/v1/timingsByCity/${d}-${m}-${y}?city=${city}&country=${country}&method=3`, { signal: AbortSignal.timeout(6000) });
    const t = (await r.json() as { data?: { timings?: Record<string, string> } }).data?.timings;
    return t ? `Fajr ${t['Fajr']}, Dhuhr ${t['Dhuhr']}, Asr ${t['Asr']}, Maghrib ${t['Maghrib']}, Isha ${t['Isha']}` : '';
  } catch { return ''; }
}

export async function simulateTomorrow(send = true): Promise<string> {
  const date = addDays(localNow().date, 1);
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  const { listAgendaRange } = await import('./google-calendar.js');
  const evs = ((await listAgendaRange(`${date}T00:00:00Z`, `${date}T23:59:00Z`).catch(() => null)) ?? []) as Array<{ summary?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string } }>;
  const cfg = await getRoutineConfig();
  const oran = await import('./gps-life.js').then(m => m.oranActive()).catch(() => null);
  const [{ data: books }, sport, prayers, energy] = await Promise.all([
    supabase.from('bookings').select('client_name, start_date, end_date, status, cars(name)').or(`start_date.like.${date}%,end_date.like.${date}%`).limit(15),
    import('./sport-coach.js').then(m => m.sportSessionFor(date)).catch(() => null),
    oran ? prayerTimes(date, 'Oran', 'Algeria') : prayerTimes(date),
    kvJson<{ peak: string[]; low: string[] } | null>('energy:profile', null),
  ]);
  const trips = (await kvJson<Array<{ who: string; title: string; departAt: number }>>('trips:v1', [])).filter(t => localNow(t.departAt).date === date);
  const { geocode, drive } = await import('./departures.js');
  const legs: string[] = [];
  const pts = await Promise.all((['home', 'gym', 'work'] as const).map(k => geocode(cfg.addresses[k]).catch(() => null)));
  if (pts[0] && pts[1]) { const d = await drive(pts[0], pts[1]).catch(() => null); if (d) legs.push(`maison→salle ${d.min} min`); }
  if (pts[0] && pts[2]) { const d = await drive(pts[0], pts[2]).catch(() => null); if (d) legs.push(`maison→travail ${d.min} min`); }
  const noSport = cfg.days[wd]?.kind !== 'sport' || /^Pas de sport/i.test(sport ?? '');
  const facts = {
    date, jour: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][wd], lieu: oran ? 'Oran (Algérie)' : 'Bruxelles',
    // 21/11 : dimanche = kind 'none' mais heures sport/réveil restées dans la config → l'IA inventait « sport 06:00 à Wemmel ».
    // Pas de séance demain (routine ≠ sport, repos, séance absente) → on n'envoie AUCUNE heure de sport/réveil/départ.
    routine: (() => { const r = cfg.days[wd]; if (!r || !noSport) return r;
      if (r.kind === 'work') return { kind: r.kind, wake: r.wake, shower: r.shower, eat: r.eat, leave: r.leave, next: r.next, sport: 'AUCUNE séance (pas de salle)' };
      return { kind: r.kind, eat: r.eat, next: r.next, sport: 'AUCUNE séance demain : pas de salle, pas de trajet vers la salle, pas de réveil sport' }; })(),
    agenda: evs.map(e => `${e.start?.dateTime?.slice(11, 16) ?? 'journée'}-${e.end?.dateTime?.slice(11, 16) ?? ''} ${e.summary ?? ''}${e.location ? ` @${e.location}` : ''}`),
    seance: noSport ? 'aucune' : sport, locations: (books ?? []).filter((b: Record<string, unknown>) => !/REJECT|CANCEL/i.test(String(b['status']))),
    vols: trips.map(t => `${t.who} ${t.title} ${localNow(t.departAt).hhmm}`), prieres: prayers, trajets: noSport ? legs.filter(l => !/salle/.test(l)) : legs, energie: energy,
    // 05/11 il a corrigé le planning : « retour 07:30-07:50 » (il doit être À la maison à 07:30), « déjeuner + micro-sieste au travail » (aucune pause là-bas), « coucher 22:30 » (il dort vers 23h)
    contraintes: [
      ...(!noSport && sport ? [`séance le matin → à la maison à ${await import('./gym-live.js').then(async m => (await m.getHomeBy(date)) ?? m.defaultHomeBy(date)).catch(() => '07:15')} AU PLUS TARD (trajet retour terminé avant)`] : []),
      'au travail : AUCUNE pause (ni repas, ni sieste, ni repos) — repas avant ou après le travail',
      'coucher : 23:00 (il dort vers 23h au plus tôt), jamais plus tôt dans le planning',
      ...(!noSport ? [] : ['PAS de sport demain : n\'ajoute ni séance, ni salle de Wemmel, ni trajet vers la salle']),
    ],
  };
  const o = jsonOf<{ timeline?: string[]; collisions?: Array<{ what: string; fix: string }>; tip?: string }>(await ai(
    `Simule la journée de DEMAIN de Kouider minute par minute avec ces faits réels :\n${JSON.stringify(facts, null, 1)}\n\n`
    + `Déroule-la (réveil, trajets réels, séance, travail, clients, vols, prières, repas, famille) en RESPECTANT STRICTEMENT « contraintes » et repère les COLLISIONS : deux choses en même temps, trajet impossible, retard probable, séance qui fait rater un client, fatigue mal placée (chose difficile dans un creux d'énergie). Pour chacune : un plan B concret.\n`
    + `Réponds UNIQUEMENT : {"timeline":["6h40 réveil", "..."] (8-12 lignes),"collisions":[{"what":"…","fix":"…"}],"tip":"1 phrase pour réussir sa journée"}`, { quality: true, max: 1200 }));
  if (!o) return 'Simulation impossible pour le moment.';
  const text = `🔮 Demain (${facts.jour} ${date.slice(8)}/${date.slice(5, 7)})\n${(o.timeline ?? []).join('\n')}${o.collisions?.length ? `\n\n⚠️ Collisions repérées :\n${o.collisions.map(c => `• ${c.what}\n  → ${c.fix}`).join('\n')}` : '\n\n✅ Aucune collision.'}${o.tip ? `\n\n💡 ${o.tip}` : ''}`;
  await kvPut('tomorrow:sim', { date, text, collisions: o.collisions?.length ?? 0 }, 2 * 86_400);
  if (send && o.collisions?.length) await tg(text);
  return text;
}
export async function jobTomorrowSim(): Promise<string> { const t = await simulateTomorrow(true); return t.slice(0, 60); }

// ── Gardien des promesses ────────────────────────────────────────────────────
export interface Promise_ { id: string; to: string; what: string; due: string; source: string; done?: boolean; reminded?: boolean; draft?: string; chat?: string }

export async function jobPromises(): Promise<string> {
  const since = Number(await kvJson<number>('promises:scan', Date.now() - 24 * 3600_000));
  const { data } = await supabase.from('conversations').select('content, created_at').eq('session_id', 'voice_kouider').eq('role', 'user').gte('created_at', new Date(since).toISOString()).order('created_at').limit(200);
  const turns = ((data ?? []) as Array<{ content: string; created_at: string }>).map(t => `[Kouider à Dzaryx ${t.created_at.slice(0, 16)}] ${stripCtx(String(t.content)).slice(0, 300)}`);
  const wa = (await kvJson<WaLog[]>('wa:convlog', [])).filter(x => x.at > since && x.dir === 'out').map(x => `[WhatsApp envoyé à ${x.chat} ${new Date(x.at).toISOString().slice(0, 16)}] ${x.text}`);
  await kvPut('promises:scan', Date.now());
  if (!turns.length && !wa.length) return 'rien';
  const now = new Date().toISOString().slice(0, 16);
  const o = jsonOf<{ promises?: Array<{ to: string; what: string; due: string; draft?: string; chat?: string }> }>(await ai(
    `Maintenant : ${now} (heure de Bruxelles). Voici des messages de Kouider et des messages WhatsApp envoyés en son nom :\n${[...turns, ...wa].join('\n').slice(-12000)}\n\n`
    + `Trouve les PROMESSES / ENGAGEMENTS de Kouider envers quelqu'un (« je vous rappelle demain », « je vous envoie le contrat », « je passe jeudi », « je lui ai promis la Clio à 27 € », « je dois rembourser Karim samedi »). Ignore les demandes faites à Dzaryx lui-même et ce qui est DÉJÀ FAIT. Une promesse = une personne PRÉCISE + une action PRÉCISE avec un mot d'engagement de Kouider (« je vais », « je te », « promis ») ; si l'objet n'est pas clair, si c'est un simple refus déjà donné ou un « au cas où », NE LA NOTE PAS. Dans le doute, pas de promesse.\n`
    + `Réponds UNIQUEMENT : {"promises":[{"to":"qui","what":"quoi, court","due":"AAAA-MM-JJTHH:MM (échéance probable ; « demain » = demain 10:00 ; sans date = dans 24 h)","chat":"nom WhatsApp si promis sur WhatsApp","draft":"message prêt à envoyer pour tenir la promesse, si c'est un message"}]}`, { max: 1200 })) ?? {};
  const list = await kvJson<Promise_[]>('promises', []);
  const taches = await kvJson<Array<{ text: string; done?: unknown }>>('perso:taches', []);
  const { mentionsTask } = await import('./topic-guard.js');
  let n = 0;
  for (const p of o.promises ?? []) {
    if (p.what && taches.some(t => !t.done && mentionsTask(t.text, `${p.what} ${p.to}`))) continue;   // 12/12 : déjà dans ses tâches
    // « Dzaryx : confirme que… (déjà fait selon Kouider) » était noté comme promesse de Kouider (28/10)
    if (!p.to || !p.what || /dzaryx|kouider/i.test(p.to) || /d[ée]j[aà] (fait|envoy|transmis|r[ée]gl)|c.est fait|non pr[ée]cis|si ce n.est pas|pas encore fait|^vous\b|interlocuteur/i.test(`${p.what} ${p.to}`) || list.some(x => !x.done && x.to.toLowerCase() === p.to.toLowerCase() && x.what.slice(0, 20).toLowerCase() === p.what.slice(0, 20).toLowerCase())) continue;
    list.push({ id: uid(), to: p.to, what: p.what, due: p.due || new Date(Date.now() + 86_400_000).toISOString().slice(0, 16), source: p.chat ? 'whatsapp' : 'telegram', draft: p.draft, chat: p.chat });
    n++;
  }
  // Échéance dans moins de 2 h, pas encore rappelée → rappel avec bouton « je le fais »
  const { createDecision } = await import('./conscience.js');
  for (const p of list.filter(x => !x.done && !x.reminded && Date.parse(x.due) - Date.now() < 2 * 3600_000)) {
    p.reminded = true;
    await createDecision(`🤝 Promesse à ${p.to} : ${p.what} (prévu ${p.due.slice(11, 16) || 'aujourd\'hui'}).`, [
      ...(p.draft && p.chat ? [{ label: `Je lui envoie : « ${p.draft.slice(0, 60)}… »`, tool: 'whatsapp_web', input: { action: 'send', chat: p.chat, text: p.draft } }] : []),
      { label: 'C\'est fait', tool: 'promesses', input: { action: 'done', id: p.id } },
      { label: 'Rappelle-moi demain', tool: 'promesses', input: { action: 'snooze', id: p.id } },
    ]);
  }
  // Rappelée une fois avec boutons, sans réponse depuis 3 jours → considérée réglée (le 01/11 : 5 « promesses en retard » déjà faites)
  for (const p of list) if (!p.done && p.reminded && Date.now() - Date.parse(p.due) > 3 * 86_400_000) p.done = true;
  await kvPut('promises', list.filter(x => !x.done || Date.now() - Date.parse(x.due) < 14 * 86_400_000).slice(-150));
  return `${n} nouvelle(s)`;
}

export async function promisesDue(): Promise<string[]> {
  return (await kvJson<Promise_[]>('promises', [])).filter(p => !p.done && Date.parse(p.due) - Date.now() < 6 * 3600_000 && Date.now() - Date.parse(p.due) < 2 * 86_400_000).map(p => `${p.to} : ${p.what} (pour ${p.due.replace('T', ' ')})`);
}

export async function promisesTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'list');
  const list = await kvJson<Promise_[]>('promises', []);
  const find = () => list.find(p => p.id === input['id']) ?? list.find(p => !p.done && input['to'] && `${p.to} ${p.what}`.toLowerCase().includes(String(input['to']).toLowerCase()));
  if (a === 'add') {
    list.push({ id: uid(), to: String(input['to'] ?? '?'), what: String(input['what'] ?? ''), due: String(input['due'] ?? new Date(Date.now() + 86_400_000).toISOString().slice(0, 16)), source: 'manuel' });
    await kvPut('promises', list);
    return `🤝 Noté : promesse à ${input['to']} — ${input['what']}. Je te la rappelle avant l'échéance.`;
  }
  if (a === 'done_all') {
    const n = list.filter(p => !p.done).length;
    for (const p of list) p.done = true;
    await kvPut('promises', list);
    return n ? `✅ ${n} promesse(s) marquée(s) tenue(s). Plus rien en attente.` : '🤝 Aucune promesse en cours.';
  }
  if (a === 'done' || a === 'snooze') {
    const p = find();
    if (!p) return '❌ Promesse introuvable.';
    if (a === 'done') p.done = true; else { p.due = new Date(Date.now() + 20 * 3600_000).toISOString().slice(0, 16); p.reminded = false; }
    await kvPut('promises', list);
    return a === 'done' ? `✅ Promesse à ${p.to} tenue.` : `⏰ Je te la rappelle demain.`;
  }
  const open = list.filter(p => !p.done).sort((x, y) => x.due.localeCompare(y.due));
  return open.length ? `🤝 Tes promesses en cours :\n${open.map(p => `• ${p.to} : ${p.what} — ${p.due.replace('T', ' ')}${Date.parse(p.due) < Date.now() ? ' ⚠️ en retard' : ''}`).join('\n')}` : '🤝 Aucune promesse en cours.';
}

// ── GPS de vie ───────────────────────────────────────────────────────────────
interface LifeGoal { id: string; name: string; target: number; unit: string; deadline: string; metric: 'fortune' | 'poids' | 'ca_mois' | 'manuel'; start: number; startDate: string; history: Array<{ date: string; value: number }> }

async function metricValue(g: LifeGoal): Promise<number | null> {
  if (g.metric === 'fortune') return import('./brain-plus.js').then(m => m.fortune()).then(f => f.total).catch(() => null);
  if (g.metric === 'poids') {
    // 30/12 : la même dernière pesée que FORME (Sèche, Progrès, Analyse), jamais une autre source
    const d = Object.entries(await kvJson<Record<string, { weight?: number }>>('kouider:forme:days', {})).filter(([, x]) => x.weight).sort(([a], [b]) => a.localeCompare(b)).pop();
    if (d) return d[1].weight!;
    return (await kvJson<{ weightKg?: number }>('kouider:forme:profile', {})).weightKg ?? null;
  }
  if (g.metric === 'ca_mois') return import('./jarvis-hub.js').then(m => m.commandCenter()).then(c => Number(c['revenue'] ?? 0)).catch(() => null);
  return g.history.length ? g.history[g.history.length - 1]!.value : null;
}

/** « 62 % de chances », ou « trop tôt pour juger » les 2 premières semaines (28/10 : « 3 % de chances » le jour même de l'ajout). */
function chances(g: LifeGoal, now: number): string {
  if (Date.now() - Date.parse(g.startDate) < 14 * 86_400_000) return `trop tôt pour juger, premier vrai bilan le ${new Date(Date.parse(g.startDate) + 14 * 86_400_000).toISOString().slice(8, 10)}/${new Date(Date.parse(g.startDate) + 14 * 86_400_000).toISOString().slice(5, 7)}`;
  return `${probability(g, now)} % de chances`;
}

function probability(g: LifeGoal, now: number): number {
  const total = Date.parse(g.deadline) - Date.parse(g.startDate), spent = Date.now() - Date.parse(g.startDate);
  if (total <= 0 || g.target === g.start) return 50;
  const done = (now - g.start) / (g.target - g.start);
  const timeShare = Math.max(0.02, spent / total);
  const pace = done / timeShare;   // 1 = pile dans les temps
  return Math.round(Math.max(3, Math.min(97, 50 + (pace - 1) * 60)));
}

export async function lifeGpsTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'check');
  const list = await kvJson<LifeGoal[]>('lifegps', []);
  if (a === 'add') {
    const g: LifeGoal = { id: uid(), name: String(input['name'] ?? ''), target: Number(input['target']), unit: String(input['unit'] ?? ''), deadline: String(input['deadline'] ?? ''), metric: (['fortune', 'poids', 'ca_mois'].includes(String(input['metric'])) ? input['metric'] : 'manuel') as LifeGoal['metric'], start: 0, startDate: localNow().date, history: [] };
    if (!g.name || !Number.isFinite(g.target) || !/^\d{4}-\d{2}-\d{2}$/.test(g.deadline)) return '❌ Il me faut name, target (nombre), deadline (AAAA-MM-JJ) et metric (fortune | poids | ca_mois | manuel).';
    const v = g.metric === 'manuel' ? Number(input['current'] ?? 0) : await metricValue(g);
    g.start = Number(v ?? input['current'] ?? 0);
    g.history.push({ date: g.startDate, value: g.start });
    list.push(g); await kvPut('lifegps', list);
    return `🧭 Objectif ajouté : ${g.name} — de ${g.start} à ${g.target} ${g.unit} avant le ${g.deadline}. Je te dis chaque dimanche si tu es sur la route.`;
  }
  if (a === 'update') {
    const g = list.find(x => x.name.toLowerCase().includes(String(input['name'] ?? '').toLowerCase()));
    if (!g) return '❌ Objectif introuvable.';
    g.history.push({ date: localNow().date, value: Number(input['current']) }); await kvPut('lifegps', list);
    return `🧭 ${g.name} : ${input['current']} ${g.unit} noté (${chances(g, Number(input['current']))}).`;
  }
  if (a === 'remove') { await kvPut('lifegps', list.filter(x => !x.name.toLowerCase().includes(String(input['name'] ?? '').toLowerCase()))); return 'Objectif retiré.'; }
  if (!list.length) return '🧭 Aucun grand objectif. Dis par ex. « objectif : 50 000 € de fortune avant le 31/12/2027 » ou « 80 kg avant l\'été ».';
  if (a === 'decision') {
    return ai(`Grands objectifs de Kouider : ${JSON.stringify(list.map(g => ({ name: g.name, target: g.target, unit: g.unit, deadline: g.deadline, last: g.history.at(-1)?.value })))}\nIl hésite : « ${input['question']} ». Est-ce que ça le rapproche ou l'éloigne de chaque objectif ? Chiffre l'impact si possible, puis verdict en 1 phrase. 6 lignes max.`, { quality: true, max: 500 });
  }
  const lines: string[] = [], quiet = await import('./rentals-quiet.js').then(m => m.rentalsQuiet()).catch(() => false);
  for (const g of list) {
    const v = await metricValue(g) ?? g.start;
    if (g.metric === 'ca_mois' && !v && quiet) { lines.push(`• ${g.name} : en pause, aucune location notée (c'est ton choix en ce moment)`); continue; }
    if (g.metric !== 'manuel') { g.history.push({ date: localNow().date, value: v }); g.history = g.history.slice(-60); }
    const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    // 22/11 : un CA « du mois » repart de 0 chaque mois → pas de progression vers une échéance en 2028 ni de « % de chances »
    if (g.metric === 'ca_mois') lines.push(`• ${g.name} : ${Math.round(v)} € ce mois-ci (but : ${g.target} €/mois d'ici le ${fr(g.deadline)})`);
    else lines.push(`• ${g.name} : ${Math.round(v * 10) / 10}/${g.target} ${g.unit} (échéance ${fr(g.deadline)}) → ${chances(g, v)}`);
  }
  await kvPut('lifegps', list);
  // 27/12 : conseillait « choisis ta destination » alors que c'est Oran depuis longtemps
  const lever = await ai(`Objectifs de Kouider et où il en est :\n${lines.join('\n')}\nDÉJÀ DÉCIDÉ, ne le propose jamais : son départ, c'est s'installer à ORAN avec sa famille (aucune destination à choisir, aucun visa ni dossier d'expatriation). Ne lui propose jamais de dépenser son épargne. Un objectif « en pause » est son choix : n'en parle pas. N'invente aucun chiffre sur ses revenus.\nPour l'objectif le plus en retard, donne LA chose concrète cette semaine qui ferait le plus monter ses chances (chiffre l'effet : « passe à ~85 % »). 2 phrases.`, { max: 250 });
  return `🧭 GPS de vie\n${lines.join('\n')}\n\n${lever}`;
}
// ── GPS de vie en phrases normales ──
export type LifeGoalCommand = { kind: 'epargne'; value: number; add: boolean } | { kind: 'poids'; value: number } | { kind: 'depart'; value: number } | { kind: 'check' };

/** « j'ai épargné 17 000 » / « épargne 17k » / « 17 000 de côté » (total), « j'ai mis 500 de côté » (ajout) ; « je pèse 78,5 » ;
 *  « départ 20 % » / « prêt à 30 % pour quitter la Belgique » ; « où j'en suis de mes objectifs / GPS de vie ? ». Sinon null.
 *  Pas « économisé » : « 300 € sur les courses » écrasait l'épargne. */
export function parseLifeGoalCommand(raw: string): LifeGoalCommand | null {
  // Siri / appel : la consigne [SIRI …] / [APPEL …] devant contient des chiffres et « combien » → on ne lit que ce qu'il a dit
  // (28/10 9h52 : « CONFIRMÉ AU TÉLÉPHONE : mets à jour le poids à 80 kg » n'avait rien fait)
  let msg = raw;
  msg = stripCtx(msg);
  msg = msg.replace(/^CONFIRM[ÉE] AU T[ÉE]L[ÉE]PHONE\s*:\s*/i, '');
  const num = (re: RegExp): number | null => {
    const m = msg.match(re); if (!m) return null;
    let v = parseFloat(m[1]!.replace(/[\s.\u202f](?=\d{3}\b)/g, '').replace(',', '.'));
    if (m[2]) v *= 1000;
    return Number.isFinite(v) ? v : null;
  };
  const question = /\?\s*$|combien|o[ùu] j.en suis|bilan|point sur/i.test(msg);
  if (!question && !isCarCapital(msg) && /[ée]parg|de c[ôo]t[ée]/i.test(msg) && !/heure|minute|\bmin\b|\bkm\b|calorie|\bkg\b/i.test(msg)) {
    const v = num(/(\d{1,3}(?:[\s.\u202f]\d{3})+|\d+(?:[.,]\d+)?)\s*(k\b)?/i);
    if (v !== null && v >= 10 && v <= 10_000_000) return { kind: 'epargne', value: Math.round(v), add: /\b(mis|mets?|mettre|remis|remets?|rajout|ajout|ajoute|plus)\b|\+/i.test(msg) };
  }
  if (!question && /je p[eè]se|\bpoids\b|pes[ée]e?\b/i.test(msg)) {
    const v = num(/(\d{2,3}(?:[.,]\d{1,2})?)\s*()(?:kg|kilos?)?/i);
    if (v !== null && v >= 40 && v <= 200) return { kind: 'poids', value: v };
  }
  if (!question && /\bd[ée]part\b|pr[eê]t.{0,25}partir|quitter la belgique/i.test(msg) && !/remise|r[ée]duc|promo|acompte|client|commission|tva/i.test(msg)) {
    const v = num(/(\d{1,3})\s*()%/);
    if (v !== null && v <= 100) return { kind: 'depart', value: v };
  }
  if (/gps de vie|mes (grands )?objectifs/i.test(msg) && question) return { kind: 'check' };
  return null;
}

export async function runLifeGoalCommand(c: LifeGoalCommand): Promise<string> {
  if (c.kind === 'check') return lifeGpsTool({ action: 'check' });
  if (c.kind === 'poids') {
    // Le poids de l'objectif vient du profil FORME : on le met à jour là, comme ça l'app FORME suit aussi
    // 30/12 : c'est une vraie pesée (avant : seul le profil changeait, la courbe et la Sèche gardaient l'ancien poids)
    await import('./forme.js').then(async m => { await m.logForme('weight', { kg: c.value }); await m.freshHealth(); });
    return lifeGpsTool({ action: 'update', name: 'kg', current: c.value });
  }
  if (c.kind === 'depart') return lifeGpsTool({ action: 'update', name: 'quitter', current: c.value });
  const prev = await lifeGoalValue('pargne');
  // 02/11 : même chiffre dans ses finances perso (total « tout confondu » = épargne + cash) — une seule vérité
  const fin = await kvJson<Record<string, unknown>>('perso:finances', {});
  if (fin['salary']) await kvPut('perso:finances', { ...fin, savings: c.add ? Number(fin['savings'] ?? 0) + c.value : c.value, savingsAt: localNow().date, savingsTs: Date.now() });
  return lifeGpsTool({ action: 'update', name: 'pargne', current: c.add && prev !== null ? prev + c.value : c.value });
}

/** Dernière valeur notée d'un objectif (nom partiel), null s'il n'existe pas. */
export async function lifeGoalValue(name: string): Promise<number | null> {
  const g = (await kvJson<LifeGoal[]>('lifegps', [])).find(x => x.name.toLowerCase().includes(name.toLowerCase()));
  return g ? g.history.at(-1)?.value ?? g.start : null;
}
export async function jobLifeGps(): Promise<string> {
  if (!(await kvJson<LifeGoal[]>('lifegps', [])).length) return 'aucun objectif';
  await tg(await lifeGpsTool({ action: 'check' }));
  return 'envoyé';
}

// ── Plan B permanent ─────────────────────────────────────────────────────────
interface Car { id: string; name: string; category?: string; available?: boolean; resale_price?: number }
interface Book { id: string; car_id: string; client_name: string; client_phone?: string; start_date: string; end_date: string; status: string }
const overlap = (a: Book, s: string, e: string) => a.start_date.slice(0, 10) <= e.slice(0, 10) && a.end_date.slice(0, 10) >= s.slice(0, 10);

export async function planB(days = 14): Promise<Array<{ b: Book; car: Car; backup: Car | null; problem: string }>> {
  const today = localNow().date;
  const [{ data: cars }, { data: books }] = await Promise.all([
    supabase.from('cars').select('id, name, category, available, resale_price'),
    supabase.from('bookings').select('id, car_id, client_name, client_phone, start_date, end_date, status').gte('end_date', today).lte('start_date', addDays(today, days + 30)),
  ]);
  const C = (cars ?? []) as Car[];
  const B = ((books ?? []) as Book[]).filter(b => !/REJECT|CANCEL/i.test(b.status));
  return B.filter(b => b.start_date.slice(0, 10) <= addDays(today, days) && b.start_date.slice(0, 10) >= today).map(b => {
    const car = C.find(c => c.id === b.car_id) ?? { id: b.car_id, name: '?' };
    const free = C.filter(c => c.id !== b.car_id && c.available !== false && !B.some(x => x.car_id === c.id && overlap(x, b.start_date, b.end_date)));
    const backup = free.sort((x, y) => Number(x.category !== car.category) - Number(y.category !== car.category) || Math.abs(Number(x.resale_price ?? 0) - Number(car.resale_price ?? 0)) - Math.abs(Number(y.resale_price ?? 0) - Number(car.resale_price ?? 0)))[0] ?? null;
    const double = B.some(x => x.id !== b.id && x.car_id === b.car_id && overlap(x, b.start_date, b.end_date));
    return { b, car, backup, problem: car.available === false ? 'voiture indisponible (atelier / panne)' : double ? 'voiture réservée deux fois sur ces dates' : '' };
  });
}

export async function planBTool(): Promise<string> {
  const l = await planB(14);
  if (!l.length) return 'Aucune location dans les 14 prochains jours.';
  return `🅱️ Plan B des 14 prochains jours :\n${l.map(x => `• ${x.b.start_date.slice(5, 10)} ${x.car.name} — ${x.b.client_name} → secours : ${x.backup?.name ?? 'AUCUNE voiture libre ⚠️'}${x.problem ? `\n  🚨 ${x.problem}` : ''}`).join('\n')}`;
}

export async function jobPlanB(): Promise<string> {
  const l = (await planB(3)).filter(x => x.problem);
  const warned = await kvJson<string[]>('planb:warned', []);
  const { createDecision } = await import('./conscience.js');
  let n = 0;
  for (const x of l) {
    const k = `${x.b.id}:${x.problem}`;
    if (warned.includes(k)) continue;
    warned.push(k); n++;
    const msg = x.backup ? `Bonjour ${x.b.client_name.split(' ')[0]}, petite modification pour votre location du ${x.b.start_date.slice(8, 10)}/${x.b.start_date.slice(5, 7)} : nous vous remettrons une ${x.backup.name} à la place de la ${x.car.name}, aux mêmes conditions. Merci de votre confiance, FIK Conciergerie.` : '';
    await createDecision(`🚨 Location du ${x.b.start_date.slice(5, 10)} (${x.b.client_name}) : la ${x.car.name} pose problème — ${x.problem}. ${x.backup ? `Plan B prêt : la ${x.backup.name} est libre aux mêmes dates.` : 'Aucune autre voiture libre !'}`, [
      ...(x.backup && x.b.client_phone ? [{ label: `Prévenir le client (${x.backup.name})`, tool: 'whatsapp_web', input: { action: 'send', chat: x.b.client_phone, text: msg } }] : []),
      { label: 'Je gère moi-même', say: 'OK, je te laisse gérer.' },
    ]);
  }
  await kvPut('planb:warned', warned.slice(-200));
  return `${n} alerte(s)`;
}

// ── Chances de réservation ───────────────────────────────────────────────────
interface Score { pct: number; why: string; at: number }
export async function scoreChat(chat: string, convo: string): Promise<Score | null> {
  const lessons = await kvJson<string>('sales:lessons', '');
  const o = jsonOf<{ pct?: number; why?: string }>(await ai(`Discussion WhatsApp entre un client et FIK (location de voitures à Oran) :\n${convo.slice(-2500)}\n${lessons ? `\nCe qu'on a appris de nos clients : ${lessons.slice(0, 800)}\n` : ''}\nProbabilité qu'il RÉSERVE vraiment (dates précises, urgence, questions concrètes = chaud ; « c'est combien ? » seul, compare, négocie dur, pas de dates = froid). Réponds UNIQUEMENT : {"pct":0-100,"why":"5 mots (ex. dates précises + passeport envoyé)"}`, { max: 120 }));
  if (!o?.pct && o?.pct !== 0) return null;
  const s: Score = { pct: Math.round(Number(o.pct)), why: String(o.why ?? ''), at: Date.now() };
  const all = await kvJson<Record<string, Score>>('wa:scores', {});
  all[chat.toLowerCase()] = s;
  await kvPut('wa:scores', Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 150)));
  return s;
}

export async function chancesTool(): Promise<string> {
  const log = (await kvJson<WaLog[]>('wa:convlog', [])).filter(x => Date.now() - x.at < 4 * 86_400_000);
  const chats = [...new Set(log.filter(x => x.dir === 'in').map(x => x.chat))].slice(-12);
  if (!chats.length) return 'Aucun client WhatsApp ces 4 derniers jours.';
  const scores = await kvJson<Record<string, Score>>('wa:scores', {});
  const out: Array<{ chat: string; s: Score; waiting: boolean }> = [];
  for (const c of chats) {
    const msgs = log.filter(x => x.chat === c);
    let s: Score | undefined = scores[c.toLowerCase()];
    if (!s || msgs.some(m => m.at > s!.at)) s = await scoreChat(c, msgs.map(m => `${m.dir === 'in' ? 'Client' : 'FIK'} : ${m.text}`).join('\n')) ?? undefined;
    if (s) out.push({ chat: c, s, waiting: msgs[msgs.length - 1]?.dir === 'in' });
  }
  out.sort((a, b) => b.s.pct - a.s.pct);
  return `🎯 Chances de réservation (réponds d'abord aux plus chauds) :\n${out.map(o => `• ${o.s.pct >= 60 ? '🔥' : o.s.pct >= 30 ? '🙂' : '🧊'} ${o.chat} — ${o.s.pct} % (${o.s.why})${o.waiting ? ' · attend ta réponse' : ''}`).join('\n')}`;
}

// ── Il apprend à mieux vendre ────────────────────────────────────────────────
export async function salesLessons(send = true): Promise<string> {
  const log = (await kvJson<WaLog[]>('wa:convlog', [])).filter(x => Date.now() - x.at < 30 * 86_400_000);
  if (log.length < 20) return 'Pas encore assez de discussions WhatsApp enregistrées (il en faut quelques semaines).';
  const { data } = await supabase.from('bookings').select('client_name, client_phone, created_at, final_price, cars(name)').gte('created_at', new Date(Date.now() - 35 * 86_400_000).toISOString());
  const booked = ((data ?? []) as Array<{ client_name: string; client_phone?: string }>);
  const chats = [...new Set(log.map(x => x.chat))];
  const digits = (s: string) => s.replace(/\D/g, '').slice(-9);
  const lines = chats.map(c => {
    const m = log.filter(x => x.chat === c);
    const firstIn = m.find(x => x.dir === 'in'), firstOut = m.find(x => x.dir === 'out' && firstIn && x.at > firstIn.at);
    const did = booked.some(b => (digits(c).length >= 8 && digits(b.client_phone ?? '') === digits(c)) || b.client_name.toLowerCase().split(' ')[0] === c.toLowerCase().split(' ')[0]);
    return `### ${did ? 'RÉSERVÉ' : 'PAS RÉSERVÉ'} — délai 1re réponse ${firstIn && firstOut ? Math.round((firstOut.at - firstIn.at) / 60_000) : '?'} min\n${m.slice(0, 10).map(x => `${x.dir === 'in' ? 'C' : 'FIK'}: ${x.text.slice(0, 160)}`).join('\n')}`;
  });
  const text = await ai(`Voici ${chats.length} discussions WhatsApp de FIK (location de voitures, Oran) sur 30 jours, marquées RÉSERVÉ ou PAS RÉSERVÉ, avec le délai de la 1re réponse :\n${lines.join('\n').slice(-28000)}\n\nCompare les deux groupes : ton, prix annoncé, délai de réponse, questions posées, voitures demandées, offres (livraison, sans caution…). Donne 4 leçons CHIFFRÉES et concrètes (« quand on répond en moins de 5 min, X fois plus de réservations »), puis 2 phrases types à utiliser. Pas de théorie. Message Telegram en texte simple : phrases courtes et puces « • », JAMAIS de ###, de tableau (|), de --- ni de **.`, { quality: true, max: 1000 });
  // 22/11 : arrivé brut avec ### et un tableau → filet de sécurité côté code
  const plain = text.replace(/^[ \t]*#{1,6}[ \t]*/gm, '').replace(/^[ \t]*\|[ \t]*:?-{3,}.*\n?/gm, '').replace(/^[ \t]*-{3,}[ \t]*$/gm, '').replace(/\*\*/g, '')
    .replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_m, row: string) => `• ${row.split('|').map(c => c.trim()).filter(Boolean).join(' · ')}`).replace(/\n{3,}/g, '\n\n').trim();
  await kvPut('sales:lessons', plain.slice(0, 2000));
  if (send) await tg(`📈 Ce que j'ai appris de tes ventes cette semaine :\n\n${plain}`);
  return plain;
}
export async function jobSalesLessons(): Promise<string> { const t = await salesLessons(true); return t.slice(0, 50); }

// ── Anti-regret ──────────────────────────────────────────────────────────────
/** Message à un client / pro dicté sous le coup de l'énervement → version calme (null si le message est OK). */
export async function calmVersion(text: string): Promise<string | null> {
  if (text.length < 20) return null;
  if (!/[!?]{2,}|\b[A-ZÉÈ]{5,}\b|n'importe quoi|arnaque|honte|menteur|inadmissible|dernière fois|foutez|marre|ridicule|incompétent|vous moquez|c'est pas sérieux|tant pis pour vous|j'en ai rien|débrouillez/i.test(text)) return null;
  const o = jsonOf<{ angry?: boolean; calm?: string }>(await ai(`Message que Kouider (gérant d'une agence de location) veut envoyer à un client ou un pro :\n« ${text} »\nEst-il écrit sous le coup de l'énervement au point de risquer de perdre le client / la relation ? Si oui, réécris-le ferme mais calme et pro, même fond, même langue. Réponds UNIQUEMENT : {"angry":true|false,"calm":"…"}`, { max: 400 }));
  return o?.angry && o.calm ? o.calm : null;
}

/** Prix sous son plancher (prix propriétaire, ou plancher qu'il a réglé) → rappel ajouté au résultat. */
/** 22/11 (Kouider : « préviens-moi AVANT de proposer un jour offert ou une remise ») : ce que coûte un prix sous le catalogue,
 *  un jour offert ou une longue location, en euros de SON bénéfice. Code pur, jamais bloquant. Sert à check_margin (avant)
 *  et après create_booking / update_booking. */
export async function marginCheck(o: { car_id?: string; car_name?: string; price_per_day?: number; total?: number; days?: number; start_date?: string; end_date?: string; free_days?: number; owner_price_per_day?: number }): Promise<string> {
  const q = supabase.from('cars').select('id, name, base_price, resale_price').limit(1);
  const { data } = o.car_id ? await q.eq('id', o.car_id) : await q.ilike('name', `%${String(o.car_name ?? '').trim()}%`);
  const car = (data ?? [])[0] as { name: string; base_price?: number | null; resale_price?: number | null } | undefined;
  if (!car) return `❌ Voiture « ${o.car_name ?? o.car_id ?? '?'} » introuvable.`;
  const { rentalDays } = await import('./finance.js');
  const free = Math.max(0, Math.round(Number(o.free_days) || 0));
  const real = o.start_date && o.end_date ? rentalDays(o.start_date.slice(0, 10), o.end_date.slice(0, 10)) : Math.max(1, Math.round(Number(o.days) || 0) + free);
  const billed = Math.max(1, real - free);
  const cat = Number(car.resale_price) || 0;
  const owner = Number(o.owner_price_per_day) || Number(car.base_price) || 0;
  const ppd = Number(o.price_per_day) || (Number(o.total) ? Number(o.total) / billed : cat);
  if (!owner || !ppd) return '';
  const r = (n: number) => Math.round(n * 100) / 100;
  const profit = r(ppd * billed - owner * real);
  const lines = [`📊 ${car.name} · ${real} j${free ? ` (${billed} payés + ${free} offert${free > 1 ? 's' : ''})` : ''} à ${r(ppd)} €/j, propriétaire ${owner} €/j → ton bénéfice ${profit} € (${r(profit / real)} €/jour)`];
  if (cat && ppd < cat - 0.01) {
    const lost = r((cat - ppd) * billed);
    lines.push(`⚠️ Sous le prix du site (${cat} €/j) : tu perds ${lost} € sur cette location (au prix du site : ${r(profit + lost)} €).`);
  }
  if (free) lines.push(`🎁 ${free} jour${free > 1 ? 's' : ''} offert${free > 1 ? 's' : ''} = ${r(owner * free)} € payés au propriétaire de ta poche${profit + owner * free > 0 ? `, soit ${Math.round(owner * free / (profit + owner * free) * 100)} % de ce que tu aurais gagné` : ''}. Geste gratuit à la place : livraison à l'aéroport, heure de retour souple.`);
  if (profit <= 0) lines.push('🛑 Tu PERDS de l\'argent sur cette location.');
  if (real >= 10) lines.push(`💡 ${real} jours : demande au propriétaire 2-3 €/jour de moins (location longue, paiement sûr) → +${2 * real} à ${3 * real} € pour toi.`);
  return lines.join('\n').replace(/(\d)\.(\d)/g, '$1,$2');   // 55,04 € à la française
}

export async function priceFloorNote(input: Record<string, unknown>): Promise<string> {
  const total = Number(input['final_price']);
  const s = String(input['start_date'] ?? ''), e = String(input['end_date'] ?? '');
  if (!total || !s || !e) return '';
  const q = supabase.from('cars').select('id, name, base_price, resale_price').limit(1);
  const { data } = input['car_id'] ? await q.eq('id', String(input['car_id'])) : await q.ilike('name', `%${String(input['car_name'] ?? '').trim()}%`);
  const car = (data ?? [])[0] as { id: string; name: string; base_price?: number; resale_price?: number } | undefined;
  if (!car) return '';
  const floors = await kvJson<Record<string, number>>('price:floors', {});
  const { rentalDays } = await import('./finance.js');
  const days = rentalDays(s.slice(0, 10), e.slice(0, 10));
  const perDay = Number(input['client_price_per_day']) || total / days;
  const floor = floors[car.name.toLowerCase()] ?? Number(car.base_price ?? 0);
  const m = await marginCheck({ car_id: car.id, price_per_day: perDay, start_date: s, end_date: e, owner_price_per_day: Number(input['owner_price_per_day']) || undefined }).catch(() => '');
  const warn = /⚠️|🛑|💡/.test(m) ? `\n\n${m}` : '';
  if (floor && perDay < floor) return `\n\n🧯 ANTI-REGRET : ${Math.round(perDay)}/jour pour la ${car.name}, c'est SOUS ton plancher (${floor}/jour). Tu es sûr ? (je n'ai rien bloqué)${warn}`;
  return warn;
}
