// MA SEMAINE+ (29/11, Kouider : « par rapport à tout le résumé de ma semaine, il doit faire un meilleur programme, des meilleures
// améliorations pour la semaine d'après, pour que chaque semaine soit mieux que la précédente — santé, business, liberté, pour tout
// sans rien oublier »).
//
// Dimanche ~20h50 : 1) on MESURE la semaine qui finit (vrais chiffres : Liberté, sport, sommeil, pas, famille, actions du jour,
// réservations, argent) ; 2) on compare aux OBJECTIFS posés le dimanche d'avant (tenu / pas tenu, score) ; 3) on pose les objectifs de
// la semaine qui vient, calculés par le CODE à partir de cette semaine (un cran mieux, jamais un saut irréaliste) ; 4) l'IA écrit
// seulement les actions concrètes, jour par jour, dans SA vraie semaine (travail, congés). Jeudi 13h30 (son après-midi libre) :
// point de mi-semaine. Le programme est dans son dossier : tous les cerveaux le connaissent et le poussent.
// Privé (Liberté dedans) : Kouider seulement, jamais Karim.
import { kvJson, kvPut, ai } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { supabase } from './supabase.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const wdOf = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`)).getUTCDay();
const WD = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const fmtD = (d: string) => `${WD[wdOf(d)]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
const r1 = (x: number) => Math.round(x * 10) / 10;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`;
/** Lundi de la semaine d'une date. */
const mondayOf = (d: string) => addDays(d, -((wdOf(d) + 6) % 7));

type Dir = 'min' | 'max';   // min = au moins (plus c'est mieux) ; max = au plus
interface Target { key: string; label: string; target: number; unit: string; dir: Dir; last: number | null }
interface WeekPlan { week: string; targets: Target[]; actions: string; createdAt: string; score?: { met: number; of: number } }
interface Facts {
  from: string; to: string;
  lib: null | { logged: number; inPlan: number; days: number; avgTaken: number | null; avgAllowed: number | null; shieldDays: number; shieldHeld: number; nextDrop: string | null; zero: string | null };
  sport: { done: number; missed: number };
  sleep: number | null; steps: number | null;
  esprit: { avg: number | null; famille: number; stress: number | null; days: number };
  big3: { done: number; total: number };
  books: { n: number; profit: number };
  money: number | null;
  seche: { protDays: number; weighIns: number; ecarts: number; logged: number } | null;
}

const PLAN_KEY = (monday: string) => `week:plan:${monday}`;

// ── Mesure d'une semaine (du lundi « from » au dimanche « to ») ──────────────────────────────────────────────────────────
export async function measure(from: string, to: string): Promise<Facts> {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter(d => d <= to);
  const lib = await (async () => {
    const L = await import('./liberte.js');
    const [s, log] = await Promise.all([L.getLib(), L.readLibLog()]);
    if (!s?.active || s.finishedAt) return null;
    const dayOf = (at: string) => localNow(Date.parse(at)).date;
    const ld = days.filter(d => d >= s.start && d < localNow().date);
    const logged = ld.filter(d => log.some(l => (l.day ?? dayOf(l.at)) === d || dayOf(l.at) === d));
    const inPlan = logged.filter(d => L.takenOn(log, d) <= L.allowedOn(s, d)).length;
    const sh = L.shieldStats(s, log, from, to);
    const nd = s.steps.find(st => st.from > to);
    const zero = s.steps.find(st => st.max === 0)?.from ?? null;
    return {
      logged: logged.length, inPlan, days: ld.length,
      avgTaken: avg(logged.map(d => L.takenOn(log, d))), avgAllowed: avg(logged.map(d => L.allowedOn(s, d))),
      shieldDays: sh.days, shieldHeld: sh.held,
      nextDrop: nd ? `${fmtD(nd.from)} → ${nd.max} demis/jour` : null, zero,
    };
  })().catch(() => null);
  const sp = await import('./sport-coach.js').then(m => m.weekAttendance(from, to)).catch(() => ({ done: [] as string[], missed: [] as string[] }));
  const health = await kvJson<Array<{ date: string; sleep_h?: number; steps?: number }>>('health:daily', []);
  const hw = health.filter(h => h.date >= from && h.date <= to);
  const esprit = await import('./mon-esprit.js').then(m => m.readDays()).catch(() => []);
  const ew = esprit.filter(e => e.date >= from && e.date <= to);
  let b3 = 0, b3t = 0;
  for (const d of days) {
    const b = await kvJson<{ items?: Array<{ done?: boolean }> } | null>(`gc:big3:${d}`, null);
    if (b?.items?.length) { b3t += b.items.length; b3 += b.items.filter(x => x.done).length; }
  }
  const { data: bk } = await supabase.from('bookings').select('status, profit, profit_kouider, created_at')
    .gte('created_at', `${from}T00:00:00`).lte('created_at', `${to}T23:59:59`);
  const books = ((bk ?? []) as Array<Record<string, unknown>>).filter(b => !/REJECT|CANCEL/i.test(String(b['status'] ?? '')));
  const money = await import('./mon-argent.js').then(m => m.periodMoney(addDays(from, -1), to)).then(m => m.net).catch(() => null);
  // 11/12 Kouider (« je diminue pas assez vite et je remange ») : les 3 leviers de SA sèche mesurés chaque semaine
  const seche = await (async () => {
    const fd = await kvJson<Record<string, { weight?: number }>>('kouider:forme:days', {});
    const { ECART_RE } = await import('./forme-food.js');
    let protDays = 0, ecarts = 0, logged = 0;
    for (const d of days) {
      const meals = await kvJson<Array<{ title?: string; p?: number; items?: Array<{ name?: string }> }>>(`kouider:forme:food:${d}`, []);
      if (!meals.length) continue;
      logged++;
      if (meals.reduce((a, m) => a + (Number(m.p) || 0), 0) >= 120) protDays++;
      const txt = meals.map(m => `${m.title ?? ''} ${(m.items ?? []).map(i => i.name ?? '').join(' ')}`).join(' ').toLowerCase();
      if (ECART_RE.test(txt)) ecarts++;
    }
    return logged ? { protDays, weighIns: days.filter(d => fd[d]?.weight).length, ecarts, logged } : null;
  })().catch(() => null);
  return {
    from, to, lib, seche,
    sport: { done: sp.done.length, missed: sp.missed.length },
    sleep: (() => { const a = avg(hw.map(h => h.sleep_h ?? 0).filter(x => x > 2)); return a == null ? null : r1(a); })(),
    steps: (() => { const a = avg(hw.map(h => h.steps ?? 0).filter(x => x > 300)); return a == null ? null : Math.round(a); })(),
    esprit: {
      avg: (() => { const a = avg(ew.map(e => e.score)); return a == null ? null : r1(a); })(),
      famille: ew.filter(e => e.famille?.length).length,
      stress: (() => { const a = avg(ew.map(e => e.stress).filter(x => x != null)); return a == null ? null : r1(a); })(),
      days: ew.length,
    },
    big3: { done: b3, total: b3t },
    books: { n: books.length, profit: books.reduce((s, b) => s + Number(b['profit_kouider'] ?? b['profit'] ?? 0), 0) },
    money,
  };
}

/** Valeur mesurée pour un objectif. */
function valueOf(f: Facts, key: string): number | null {
  switch (key) {
    case 'lib_inplan': return f.lib ? f.lib.inPlan : null;
    case 'lib_logged': return f.lib ? f.lib.logged : null;
    case 'lib_shield': return f.lib && f.lib.shieldDays ? Math.round(f.lib.shieldHeld / f.lib.shieldDays * 100) : null;
    case 'sport': return f.sport.done;
    case 'sleep': return f.sleep;
    case 'steps': return f.steps;
    case 'famille': return f.esprit.days ? f.esprit.famille : null;
    case 'prot': return f.seche ? f.seche.protDays : null;
    case 'pesee': return f.seche ? f.seche.weighIns : null;
    case 'ecarts': return f.seche ? f.seche.ecarts : null;
    case 'big3': return f.big3.total ? Math.round(f.big3.done / f.big3.total * 100) : null;
    default: return null;
  }
}
const met = (t: Target, v: number | null) => v != null && (t.dir === 'min' ? v >= t.target : v <= t.target);
const show = (t: Target, v: number | null) => v == null ? '—' : t.unit === 'pas' ? `${v.toLocaleString('fr-FR')}` : t.unit === 'h' ? `${String(v).replace('.', ',')} h` : t.unit === '%' ? `${v} %` : `${v}`;

/** 30/12 : la semaine EN COURS, objectif par objectif (page « Nouvel homme 2027 », FORME, cerveaux) : mêmes chiffres que le message du dimanche. */
export interface BoardRow { key: string; label: string; value: number | null; target: number; unit: string; dir: Dir; state: 'ok' | 'possible' | 'manque' | 'inconnu'; shown: string; goal: string }
export async function weekBoard(): Promise<{ rows: BoardRow[]; met: number; of: number; daysLeft: number; history: Array<{ week: string; met: number; of: number }>; oneThing: string }> {
  const today = localNow().date, mon = mondayOf(today), left = 6 - (wdOf(today) + 6) % 7;
  const [plan, f, ...old] = await Promise.all([kvJson<WeekPlan | null>(PLAN_KEY(mon), null), measure(mon, today), ...Array.from({ length: 8 }, (_, i) => kvJson<WeekPlan | null>(PLAN_KEY(addDays(mon, -7 * (8 - i))), null))]);
  const targets = (plan?.targets ?? await nextTargets(f)).filter(t => !t.key.startsWith('lib_'));   // le programme privé a sa page, pas ici
  const rows = targets.map(t => {
    const v = valueOf(f, t.key), cumul = ['j', 'séances', 'pesées'].includes(t.unit);
    const ok = t.dir === 'max' ? met(t, v) && left === 0 : met(t, v), possible = v != null && (t.dir === 'max' ? v <= t.target : cumul && v + left >= t.target);
    return { key: t.key, label: t.label.replace(/^[^\p{L}]+/u, ''), value: v, target: t.target, unit: t.unit, dir: t.dir, state: (v == null ? 'inconnu' : ok ? 'ok' : possible ? 'possible' : 'manque') as BoardRow['state'], shown: show(t, v), goal: show(t, t.target) };
  });
  return { rows, met: rows.filter(r => r.state === 'ok').length, of: rows.length, daysLeft: left, history: old.filter((p): p is WeekPlan => !!p?.score?.of).map(p => ({ week: p.week, met: p.score!.met, of: p.score!.of })),
    oneThing: (plan?.actions.match(/🎯[^\n]*/)?.[0] ?? '').replace(/^🎯\s*LA chose de la semaine\s*:\s*/i, '').replace(/\*\*/g, '') };
}

/** Objectifs de la semaine qui vient : un cran mieux que celle qui finit (calculé par le code, jamais par l'IA). */
async function nextTargets(f: Facts): Promise<Target[]> {
  const t: Target[] = [];
  if (f.lib) {
    t.push({ key: 'lib_inplan', label: '🕊️ Jours dans ton plan Liberté', target: 7, unit: 'j', dir: 'min', last: f.lib.inPlan });
    t.push({ key: 'lib_logged', label: '🕊️ Jours notés (la vérité, chaque soir)', target: 7, unit: 'j', dir: 'min', last: f.lib.logged });
    t.push({ key: 'lib_shield', label: '🛡️ Jours bouclier anti-rebond tenus', target: 100, unit: '%', dir: 'min', last: valueOf(f, 'lib_shield') });
  }
  const planned = await import('./sport-coach.js').then(m => m.planSportWeek(false)).then(p => p.slots.length).catch(() => 0);
  const sportT = planned ? Math.min(planned, Math.max(f.sport.done + 1, Math.min(planned, 3))) : Math.max(2, f.sport.done);
  t.push({ key: 'sport', label: '💪 Séances de sport', target: sportT, unit: 'séances', dir: 'min', last: f.sport.done });
  if (f.sleep != null) t.push({ key: 'sleep', label: '😴 Sommeil moyen', target: Math.min(7.5, Math.round((f.sleep + 0.25) * 4) / 4), unit: 'h', dir: 'min', last: f.sleep });
  if (f.steps != null) t.push({ key: 'steps', label: f.steps >= 10_000 ? '🚶 Pas par jour (garde ton niveau)' : '🚶 Pas par jour', target: Math.min(10_000, Math.max(f.steps, Math.round(f.steps * 1.1 / 500) * 500)), unit: 'pas', dir: 'min', last: f.steps });
  if (f.seche) {
    t.push({ key: 'prot', label: '🥩 Jours à 120 g de protéines ou plus', target: Math.min(7, Math.max(3, f.seche.protDays + 2)), unit: 'j', dir: 'min', last: f.seche.protDays });
    t.push({ key: 'pesee', label: '⚖️ Pesées (balance de la salle)', target: 4, unit: 'pesées', dir: 'min', last: f.seche.weighIns });
    t.push({ key: 'ecarts', label: '🍫 Jours avec sucre ou fast-food', target: Math.max(2, f.seche.ecarts - 2), unit: 'j', dir: 'max', last: f.seche.ecarts });
  }
  t.push({ key: 'famille', label: '👨‍👩‍👦 Jours avec un vrai moment famille', target: Math.min(7, Math.max(4, f.esprit.famille + 1)), unit: 'j', dir: 'min', last: f.esprit.days ? f.esprit.famille : null });
  const b3 = valueOf(f, 'big3');
  // 30/12 « Nouvel homme 2027 » : chaque étape a son niveau à atteindre ; on monte jusque-là, sans jamais demander l'impossible (SLEEP_LIMITS)
  const cap = await import('./prime.js').then(m => m.phaseGoals()).catch(() => ({} as Record<string, number>));
  for (const x of t) { const c = cap[x.key]; if (c != null) x.target = x.dir === 'min' ? Math.min(x.target, c) : Math.max(x.target, c); }
  t.push({ key: 'big3', label: '💼 Actions business du jour faites', target: Math.min(100, Math.max(60, (b3 ?? 50) + 10)), unit: '%', dir: 'min', last: b3 });
  return t;
}

/** Bilan de la semaine qui finit face au programme posé le dimanche d'avant. */
function verdict(plan: WeekPlan | null, f: Facts): { lines: string[]; met: number; of: number } {
  if (plan && !f.lib) plan = { ...plan, targets: plan.targets.filter(t => !t.key.startsWith('lib_')) };   // programme privé terminé : plus de « ❔ »
  if (!plan?.targets.length) return { lines: [], met: 0, of: 0 };
  const lines = plan.targets.map(t => { const v = valueOf(f, t.key); return `${met(t, v) ? '✅' : v == null ? '❔' : '❌'} ${t.label} : ${show(t, v)} (objectif ${t.dir === 'min' ? '≥' : '≤'} ${show(t, t.target)})`; });
  const known = plan.targets.filter(t => valueOf(f, t.key) != null);
  return { lines, met: known.filter(t => met(t, valueOf(f, t.key))).length, of: known.length };
}

function factsText(f: Facts): string {
  const L = f.lib;
  return [
    L ? `Liberté (privé) : ${L.inPlan}/${L.days} jours dans le plan, ${L.logged} notés, moyenne ${L.avgTaken != null ? r1(L.avgTaken) : '?'} demis pour ${L.avgAllowed != null ? r1(L.avgAllowed) : '?'} autorisés, jours bouclier anti-rebond ${L.shieldHeld}/${L.shieldDays} tenus${L.nextDrop ? `, prochaine baisse ${L.nextDrop}` : ''}${L.zero ? `, zéro prévu le ${L.zero}` : ''}.` : '',
    `Sport : ${f.sport.done} séance(s) faite(s), ${f.sport.missed} ratée(s).`,
    f.sleep != null ? `Sommeil moyen ${f.sleep} h.` : 'Sommeil non mesuré.',
    f.steps != null ? `Pas moyens ${f.steps}/jour.` : '',
    f.esprit.days ? `Journal : note moyenne des jours ${f.esprit.avg}/10, stress moyen ${f.esprit.stress ?? '?'}/10, ${f.esprit.famille} jour(s) avec un vrai moment famille.` : '',
    f.big3.total ? `Actions business du jour : ${f.big3.done}/${f.big3.total} faites.` : 'Actions business du jour : pas utilisées.',
    `FIK : ${f.books.n} réservation(s) créée(s), bénéfice ${eur(f.books.profit)}.`,
    f.money != null ? `Hors location (Mon argent) : ${eur(f.money)} gardés.` : '',
  ].filter(Boolean).join('\n');
}

/** Construit (et enregistre) le programme de la semaine qui vient. */
export async function buildWeekPlan(send = true): Promise<string> {
  const today = localNow().date;
  // Dimanche : la semaine = lundi → aujourd'hui. Un autre jour (à la demande) : les 7 derniers jours.
  const thisMon = wdOf(today) === 0 ? addDays(today, -6) : mondayOf(today);
  const from = wdOf(today) === 0 ? thisMon : addDays(today, -6), to = today;
  const nextMon = addDays(thisMon, 7);
  const [f, prevF, plan, prevPlan] = await Promise.all([
    measure(from, to), measure(addDays(from, -7), addDays(to, -7)),
    kvJson<WeekPlan | null>(PLAN_KEY(thisMon), null), kvJson<WeekPlan | null>(PLAN_KEY(addDays(thisMon, -7)), null),
  ]);
  const v = verdict(plan, f);
  const targets = await nextTargets(f);
  const week = await import('./kouider-dossier.js').then(m => m.weekScheduleText()).catch(() => '');
  const nf = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const delta = (a: number | null, b: number | null, u = '') => a == null || b == null ? '' : a > b ? ` (↗ ${nf(b)}${u} avant)` : a < b ? ` (↘ ${nf(b)}${u} avant)` : ' (=)';

  const { assocCfg, assocInFik } = await import('../auth/associate.js'), ac = assocCfg();
  const assoc = assocInFik() ? `${ac.name} est son associé FIK (il peut lui déléguer des tâches FIK, jamais le snus ni sa vie privée)` : 'il travaille SEUL sur FIK (aucun associé)';
  const actions = await ai([
    `Tu es le bras droit et coach de Kouider. Voici SA semaine qui se termine, en vrais chiffres :`,
    factsText(f),
    `Semaine d'avant, pour comparer :\n${factsText(prevF)}`,
    v.of ? `Ses objectifs de cette semaine : ${v.met}/${v.of} tenus.\n${v.lines.join('\n')}` : 'Première semaine du programme : pas encore d\'objectifs à comparer.',
    `Objectifs de la semaine prochaine (déjà fixés, ne les change pas) :\n${targets.map(t => `- ${t.label} : ${t.dir === 'min' ? 'au moins' : 'au plus'} ${show(t, t.target)}`).join('\n')}`,
    week,
    `Règles fixes : sa famille (sa femme et son fils Ibrahim, 1 an et demi) passe avant tout ; au travail il n'a JAMAIS de pause ; lundi = pas d'appels ; jambes 1 fois par semaine seulement, le jour que le programme a choisi (jamais une 5e séance) ; ${assoc} ; le programme Liberté reste privé ; Dzaryx ne propose jamais d'augmenter les prises.`,
    `Écris en français très simple, tutoiement, sans jargon, sans citation. ${f.lib ? '' : 'Ne parle pas du programme Liberté : il est terminé. '}Pour chaque partie, 2 actions CONCRÈTES maximum, chacune avec un JOUR précis où il est libre et pourquoi (le chiffre de cette semaine qui la justifie). Parties, dans cet ordre, avec ces titres exacts :`,
    `${f.lib ? '🕊️ LIBERTÉ\n' : ''}💪 SANTÉ & FORME\n💼 BUSINESS FIK\n👨‍👩‍👦 FAMILLE\n💰 ARGENT`,
    `Termine par une ligne « 🎯 LA chose de la semaine : … » = l'action qui changera le plus de choses. N'invente aucun chiffre. 1500 caractères maximum.`,
  ].filter(Boolean).join('\n\n'), { max: 900, emergency: 'chat' }).catch(() => '');

  const newPlan: WeekPlan = { week: nextMon, targets, actions: actions.trim(), createdAt: new Date().toISOString() };
  if (plan && v.of) plan.score = { met: v.met, of: v.of };
  if (send) {
    await kvPut(PLAN_KEY(nextMon), newPlan, 60 * 86_400);
    if (plan) await kvPut(PLAN_KEY(thisMon), plan, 60 * 86_400);
  }
  const better = plan?.score && prevPlan?.score ? (plan.score.met / plan.score.of) - (prevPlan.score.met / prevPlan.score.of) : null;

  const text = [
    `🗓️ MA SEMAINE+ — bilan de la semaine du ${fmtD(from)} et programme de la semaine du ${fmtD(nextMon)}`,
    '§',
    '📊 TA SEMAINE EN VRAIS CHIFFRES',
    f.lib ? `🕊️ Liberté : ${f.lib.inPlan}/${f.lib.days} jours dans le plan${delta(f.lib.inPlan, prevF.lib?.inPlan ?? null)}${f.lib.shieldDays ? ` · bouclier anti-rebond ${f.lib.shieldHeld}/${f.lib.shieldDays}` : ''}` : '',
    `💪 Sport : ${f.sport.done} séance(s)${delta(f.sport.done, prevF.sport.done)}`,
    f.sleep != null ? `😴 Sommeil : ${String(f.sleep).replace('.', ',')} h/nuit${delta(f.sleep, prevF.sleep, ' h')}` : '',
    f.steps != null ? `🚶 Pas : ${f.steps.toLocaleString('fr-FR')}/jour${delta(f.steps, prevF.steps)}` : '',
    f.esprit.days ? `🧠 Tes journées : ${String(f.esprit.avg).replace('.', ',')}/10${delta(f.esprit.avg, prevF.esprit.avg)} · famille ${f.esprit.famille} jour(s)` : '',
    f.big3.total ? `💼 Actions du jour : ${f.big3.done}/${f.big3.total}` : '',
    `🚗 FIK : ${f.books.n} réservation(s), ${eur(f.books.profit)} de bénéfice${delta(f.books.n, prevF.books.n)}`,
    v.of ? `\n🎯 TES OBJECTIFS DE LA SEMAINE : ${v.met}/${v.of} tenus${better == null ? '' : better > 0 ? ' — MIEUX que la semaine d\'avant 📈' : better < 0 ? ' — moins bien que la semaine d\'avant, on corrige 👇' : ' — pareil que la semaine d\'avant'}\n${v.lines.join('\n')}` : '\n🎯 Première semaine du programme : à partir de maintenant, chaque dimanche je compare aux objectifs ci-dessous.',
    '§',
    `📈 OBJECTIFS DE LA SEMAINE PROCHAINE (un cran mieux que celle-ci)`,
    ...targets.map(t => `• ${t.label} : ${t.dir === 'min' ? '' : 'au plus '}${show(t, t.target)}${t.last != null ? ` (cette semaine ${show(t, t.last)})` : ''}`),
    '§',
    actions.trim() || '🗒️ Les actions détaillées n\'ont pas pu être écrites ce soir (IA indisponible) : demande-moi « mon programme de la semaine » demain.',
    '§',
    await import('./prime.js').then(m => m.primeSunday(nextMon)).catch(() => ''),
    '§',
    '📍 Jeudi 13h30 je te fais le point de mi-semaine.',
  ].filter(Boolean).map(l => l === '§' ? '' : l).join('\n').replace(/\n{3,}/g, '\n\n');

  if (send) {
    await queueTelegramMessage(text);
    emitProactive('🗓️ Ton programme de la semaine', 'info', text, 'kouider');
  }
  return text;
}

/** Jeudi : où il en est face aux objectifs (lundi → hier). */
export async function midWeek(send = true): Promise<string> {
  const today = localNow().date, mon = mondayOf(today);
  const plan = await kvJson<WeekPlan | null>(PLAN_KEY(mon), null);
  if (!plan?.targets.length) return '';
  const f = await measure(mon, addDays(today, -1));
  const daysGone = Math.max(1, (wdOf(today) + 6) % 7), left = 7 - daysGone;
  const lines = plan.targets.filter(t => f.lib || !t.key.startsWith('lib_')).map(t => {
    const v = valueOf(f, t.key);
    // objectifs « en jours / séances » : on compare au rythme attendu ; moyennes et % : on compare direct
    const cumul = t.unit === 'j' || t.unit === 'séances' || t.unit === 'pesées';
    const onTrack = v != null && (t.dir === 'max' ? v <= t.target : cumul ? v + left >= t.target : met(t, v));
    return `${onTrack ? '🟢' : '🟠'} ${t.label} : ${show(t, v)}${cumul ? ` sur ${daysGone} jour(s)` : ''} — objectif ${show(t, t.target)}`;
  });
  const text = [`📍 MI-SEMAINE — où tu en es`, ...lines, '', plan.actions ? `Rappel de LA chose de la semaine : ${(plan.actions.match(/🎯[^\n]*/)?.[0] ?? '').replace(/^🎯\s*LA chose de la semaine\s*:\s*/i, '') || 'voir ton programme de dimanche'}` : '', `Il reste ${left} jour(s) : 🟠 = c'est là qu'on rattrape.`].filter(Boolean).join('\n');
  if (send) { await queueTelegramMessage(text); emitProactive('📍 Mi-semaine', 'info', text, 'kouider'); }
  return text;
}

/** Pour son dossier (tous les cerveaux) : le programme de la semaine en cours. */
let cache: { at: number; txt: string } | null = null;
export async function weekPlanText(): Promise<string> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.txt;
  const plan = await kvJson<WeekPlan | null>(PLAN_KEY(mondayOf(localNow().date)), null);
  const txt = plan?.targets.length
    ? `PROGRAMME DE SA SEMAINE (MA SEMAINE+, posé dimanche) — objectifs : ${plan.targets.map(t => `${t.label.replace(/^\S+\s/, '')} ${show(t, t.target)}`).join(' ; ')}.${plan.actions ? ` Actions prévues : ${plan.actions.replace(/\n+/g, ' ').slice(0, 900)}` : ''} Quand c'est utile, rappelle-lui SES objectifs de la semaine et aide-le à les tenir (sans en rajouter).`
    : '';
  cache = { at: Date.now(), txt };
  return txt;
}

/** Outil ma_semaine. */
export async function semaineTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'voir');
  if (a === 'appris') return (await import('./appris.js')).learnedText();
  if (a === 'conseils') return (await import('./conseiller.js')).conseilsText();
  if (a === 'nouvel_homme') return (await import('./prime.js')).primeText();
  if (a === 'date_depart') return (await import('./prime.js')).setDepart(String(input['date'] ?? ''), typeof input['retour'] === 'string' && input['retour'] ? input['retour'] : undefined, input['confirme'] !== false);
  if (a === 'annee') return (await import('./annee.js')).monAnnee(Number(input['an']) || undefined);
  if (a === 'refaire') { cache = null; return buildWeekPlan(true); }
  if (a === 'point') return (await midWeek(false)) || 'Pas encore de programme cette semaine : dis « refais mon programme de la semaine ».';
  const plan = await kvJson<WeekPlan | null>(PLAN_KEY(mondayOf(localNow().date)), null);
  if (!plan) return 'Pas encore de programme pour cette semaine. Il arrive chaque dimanche vers 20h50 ; action « refaire » pour le faire maintenant.';
  return [`🗓️ Programme de la semaine du ${fmtD(plan.week)}`, ...plan.targets.map(t => `• ${t.label} : ${show(t, t.target)}`), '', plan.actions, '', await midWeek(false)].filter(Boolean).join('\n');
}

/** Tâche planifiée : dimanche 20h50 (programme), jeudi 13h30 (mi-semaine). */
export async function jobSemainePlus(kind: 'dimanche' | 'jeudi'): Promise<void> {
  const today = localNow().date;
  const k = `week:sent:${kind}:${today}`;
  if (await kvJson<string | null>(k, null)) return;
  await kvPut(k, '1', 3 * 86_400);
  cache = null;
  if (kind === 'dimanche') await buildWeekPlan(true);
  else await midWeek(true);
}
