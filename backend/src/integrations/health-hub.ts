/**
 * 🩺 SANTÉ — UN SEUL ÉTAT POUR TOUT (16/12, Kouider : « rends FORME plus pro, la connexion entre Dzaryx et la santé aussi »).
 * Avant : la récupération était cachée dans Séance › Stats, chaque cerveau refaisait son résumé, et le coach de FORME répondait
 * sans connaître la montre. Ici le CODE calcule l'état du jour (score, sommeil, cœur, effort, protéines, coucher), la décision
 * et 3 actions au maximum ; l'onglet Santé l'affiche, Dzaryx (Telegram, appels, coach FORME, conseiller santé) lit le MÊME texte.
 * Aucune IA dans les chiffres, aucune donnée inventée : donnée absente = dite absente. Rien de médical : on oriente, on ne diagnostique pas.
 * Privé : ni traitement ni prise de sang ici (écran visible par d'autres).
 */
import { kvGet } from './app-store.js';
import { localNow } from './morning-routine.js';

interface HRow { date: string; sleep_h?: number; sleep_src?: string; steps?: number; rhr?: number; hrv?: number; active_kcal?: number; active_at?: string }
export type Tone = 'good' | 'ok' | 'warn' | 'none';
export interface Vital {
  id: 'sleep' | 'hrv' | 'rhr' | 'steps' | 'active'; label: string; unit: string; value: number | null; date: string | null; today: boolean;
  usual: number | null; lo: number | null; hi: number | null; tone: Tone; note: string; series: Array<{ date: string; v: number | null }>;
}
export interface HealthAction { id: string; icon: string; title: string; why: string; cta: string; go: 'sleep' | 'weight' | 'sport' | 'food' | 'none' }

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const fr = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const hm = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
/** 05:15 → « 5 h 15 » (espaces insécables : jamais coupé en fin de ligne). */
const clock = (t: string) => `${Number(t.slice(0, 2))}\u00a0h\u00a0${t.slice(3, 5)}`;
const ddmm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
const json = async <T>(k: string, d: T): Promise<T> => { try { return (JSON.parse((await kvGet(k)) ?? 'null') as T) ?? d; } catch { return d; } };

/** Dernier envoi de la montre (ms). 16/12 : la valeur est écrite par kvPut (donc entre guillemets JSON) ; lue avec Number() elle
 *  donnait toujours « jamais » → FORME relançait le raccourci « Dzaryx Santé » alors que la montre venait d'envoyer. */
export async function lastWatchSync(): Promise<number | null> { return Number(await json<string | number>('health:lastsync', 0)) || null; }

/** Sa zone habituelle (28 jours avant, sans aujourd'hui) : moyenne ± 1 écart-type. null sous 5 mesures. */
export function usualRange(rows: HRow[], k: 'sleep_h' | 'hrv' | 'rhr' | 'steps' | 'active_kcal', today: string): { m: number; lo: number; hi: number } | null {
  const v = rows.filter(x => x.date < today && x.date >= addDays(today, -28)).map(x => Number(x[k] ?? 0)).filter(x => x > 0);
  if (v.length < 5) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
  return { m, lo: Math.max(0, m - sd), hi: m + sd };
}

function vitalsOf(rows: HRow[], today: string): Vital[] {
  const defs = [
    { id: 'sleep', k: 'sleep_h', label: 'Sommeil', unit: 'h', fresh: 0 },
    { id: 'hrv', k: 'hrv', label: 'Variabilité du cœur', unit: 'ms', fresh: 2 },
    { id: 'rhr', k: 'rhr', label: 'Cœur au repos', unit: 'bpm', fresh: 2 },
    { id: 'steps', k: 'steps', label: 'Pas', unit: '', fresh: 0 },
    { id: 'active', k: 'active_kcal', label: 'Activité', unit: 'kcal', fresh: 0 },
  ] as const;
  return defs.map(d => {
    const series = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29)).map(date => ({ date, v: rows.find(x => x.date === date)?.[d.k] || null }));
    const hit = [...series].reverse().find(x => x.v != null && x.date >= addDays(today, -d.fresh)) ?? null;
    const u = usualRange(rows, d.k, today), v = hit?.v ?? null;
    let tone: Tone = 'none', note = 'Pas reçu aujourd\'hui';
    if (v != null) {
      tone = 'ok'; note = 'Dans ta zone habituelle';
      if (d.id === 'sleep') { tone = v >= 7 ? 'good' : v >= 6 ? 'ok' : 'warn'; note = v >= 7 ? 'Bonne nuit' : v >= 6 ? 'Normal avec ta salle du matin' : 'Nuit courte'; }
      else if (!u) note = 'Encore peu de jours pour comparer';
      else if (d.id === 'hrv') { if (v > u.hi) { tone = 'good'; note = 'Plus haut que d\'habitude'; } else if (v < u.lo) { tone = 'warn'; note = 'Plus bas que d\'habitude'; } }
      else if (d.id === 'rhr') { if (v < u.lo) { tone = 'good'; note = 'Plus calme que d\'habitude'; } else if (v > u.hi) { tone = 'warn'; note = 'Plus rapide que d\'habitude'; } }
      else if (d.id === 'steps') { tone = v >= 8000 ? 'good' : 'ok'; note = v >= 8000 ? 'Objectif 8 000 atteint' : `Encore ${fr(8000 - v)} pour 8 000`; }
      else note = 'Depuis ce matin';
      if (hit!.date !== today) note = `Mesure du ${ddmm(hit!.date)}`;
    }
    return { id: d.id, label: d.label, unit: d.unit, value: v, date: hit?.date ?? null, today: hit?.date === today, usual: u ? Math.round(u.m * 10) / 10 : null, lo: u ? Math.round(u.lo * 10) / 10 : null, hi: u ? Math.round(u.hi * 10) / 10 : null, tone, note, series };
  });
}

/** La décision du jour : une phrase de titre + ce que ça change pour la séance. */
export function decide(o: { score: number | null; partial: boolean; session: boolean; done: boolean; sleep: number | null; bed?: string | null; sick?: boolean }): { title: string; text: string; tone: Tone } {
  const { score, partial, session, done, sleep } = o;
  // 27/12 : Repas le savait malade, mais Santé lui proposait quand même « Séance maison »
  if (o.sick && !done) return { title: 'Repose-toi, tu es malade', text: 'Pas de séance aujourd\'hui : bois, mange à ta faim et dors. Dis « je suis guéri » à Dzaryx quand ça va mieux.', tone: 'warn' };
  if (score == null) return { title: 'En attente de ta montre', text: 'Je n\'ai encore aucune mesure récente. Porte ta montre et ouvre FORME : les chiffres arrivent tout seuls.', tone: 'none' };
  // le soir, la seule décision qui compte encore est l'heure du coucher
  if (o.bed && !done) return { title: 'Place au repos', text: `La journée est finie. Au lit à ${clock(o.bed)} : c'est ce qui fera ton score de demain.`, tone: score < 45 ? 'warn' : 'good' };
  if (done) return { title: 'Séance faite, place à la récupération', text: score < 45 ? 'Ton corps est fatigué : mange tes protéines, et au lit dès 23 h.' : 'Mange tes protéines et garde ton heure de coucher : c\'est là que le muscle se construit.', tone: 'good' };
  if (score < 45) return { title: 'Ton corps récupère', text: `${sleep != null && sleep < 6 ? `${hm(sleep)} de sommeil, c'est court. ` : ''}${session ? 'Fais ta séance en plus léger : une série de moins par exercice, sans forcer.' : 'Marche, bois, et au lit dès 23 h ce soir.'}`, tone: 'warn' };
  if (partial) return { title: score >= 67 ? 'Bons signes' : 'Journée normale', text: `Je ne connais pas ta nuit : ${session ? 'commence avec tes charges habituelles et monte au ressenti.' : 'note-la pour un score complet.'}`, tone: score >= 67 ? 'good' : 'ok' };
  if (score >= 67) return { title: 'Feu vert', text: session ? 'Tu as bien récupéré : c\'est le bon jour pour monter tes charges.' : 'Tu as bien récupéré. Profites-en pour les tâches difficiles.', tone: 'good' };
  return { title: 'Journée normale', text: session ? 'Garde tes charges habituelles, avec une technique propre.' : 'Rien à changer : garde ton rythme.', tone: 'ok' };
}

export async function healthToday() {
  const { date: today, hhmm } = localNow();
  const [rows, rd, series, sleep, bed, budget, home, day, weights, sync, loadLine, sick] = await Promise.all([
    json<HRow[]>('health:daily', []),
    import('./workout-live.js').then(m => m.readiness()).catch(() => null),
    import('./workout-live.js').then(m => m.readinessSeries()).catch(() => []),
    import('./sleep-coach.js').then(m => m.sleepStats()).catch(() => null),
    import('./forme-food.js').then(m => m.bedtimeTonight()).catch(() => null),
    import('./forme-food.js').then(m => m.foodBudget('kouider')).catch(() => null),
    import('./forme-home.js').then(m => m.homeDayPlan(today)).catch(() => null),
    import('./sport-coach.js').then(async m => ({ t: await m.sportToday(today), log: await m.readSportLog() })).catch(() => null),
    json<Record<string, { weight?: number }>>('kouider:forme:days', {}),
    lastWatchSync().catch(() => null),
    import('./workout-live.js').then(m => m.loadLine()).catch(() => ''),
    import('./sport-coach.js').then(m => m.sickOn(today)).catch(() => false),
  ]);
  const h = Number(hhmm.slice(0, 2));
  const done = !!day?.log.some(l => l.date === today) || !!day?.t.arrived;
  // home non nul = vrai jour maison (pas de salle, ou séance de salle annulée / ratée ce matin) → il passe devant
  const session = sick && !done ? null : home ? { label: home.label, home: true } : day?.t.label && !day.t.skipped ? { label: day.t.label, home: false } : null;
  const vitals = vitalsOf(rows, today);
  const lastNight = vitals.find(v => v.id === 'sleep')!.value;
  const decision = decide({ score: rd?.score ?? null, partial: rd?.partial ?? true, session: !!session && h < 20, done, sleep: lastNight, bed: h >= 20 ? bed?.bed ?? null : null, sick });

  // Protéines : ce qui manque et UN geste qui tient dans ses calories restantes
  const food = budget ? { p: Math.round(budget.eaten.p), goal: budget.proteinGoal, kcal: budget.eaten.kcal, target: budget.target, left: Math.max(0, budget.left) } : null;
  const gap = food ? food.goal - food.p : 0;
  let snack = '';
  if (food && gap > 20) {
    const q = await import('./forme-food.js').then(m => m.quickFoodsFor('kouider')).catch(() => ({} as Record<string, { label: string; items: Array<{ kcal: number; p: number }>; supp?: boolean }>));
    const best = Object.entries(q).filter(([k, x]) => !x.supp && k !== 'pdj').map(([, x]) => ({ l: x.label, k: x.items.reduce((a, i) => a + i.kcal, 0), p: x.items.reduce((a, i) => a + i.p, 0) }))
      .filter(x => x.p >= 15 && x.k <= food.left + 20).sort((a, b) => b.p - a.p)[0];
    if (best) snack = `${best.l} : +${Math.round(best.p)} g pour ${Math.round(best.k)} kcal.`;
  }
  const lastW = Object.keys(weights).filter(d => weights[d]!.weight).sort().pop() ?? null;
  const wAgo = lastW ? Math.round((Date.parse(today) - Date.parse(lastW)) / 86_400_000) : null;

  const actions: HealthAction[] = [];
  if (lastNight == null && h >= 5) actions.push({ id: 'sleep', icon: 'moon', title: 'Note ta nuit', why: 'Sans elle, ton score reste partiel.', cta: 'Noter', go: 'sleep' });
  if (session && !done && h < 20) actions.push({ id: 'sport', icon: session.home ? 'home' : 'dumbbell', title: session.home ? 'Séance maison' : 'Séance à la salle', why: `${session.label}${(rd?.score ?? 60) < 45 ? ' · version légère' : ''}`, cta: 'Ouvrir', go: 'sport' });
  // 16/12 : nuit courte → la sieste est son seul vrai rattrapage en semaine (coucher avant 23 h et réveil plus tard = impossibles)
  if (lastNight != null && lastNight < 5.75 && h >= 8 && h < 16) actions.push({ id: 'nap', icon: 'moon', title: 'Sieste de 20 min', why: `Nuit de ${hm(lastNight)}. À la maison, avant 16 h, avec un réveil.`, cta: '', go: 'none' });
  // tard le soir, si rien ne tient dans ses calories restantes : on ne le pousse pas à dépasser
  if (food && gap > 20 && h >= 9 && h < 23 && (snack || h < 19)) actions.push({ id: 'protein', icon: 'utensils', title: `Encore ${Math.round(gap)} g de protéines`, why: snack || 'Répartis-les sur tes prochains repas.', cta: 'Ajouter', go: 'food' });
  if (h >= 19 && bed?.bed) actions.push({ id: 'bed', icon: 'bed', title: `Au lit à ${clock(bed.bed)}`, why: `Réveil à ${clock(bed.wake!)}${bed.hours != null ? ` : environ ${hm(bed.hours)} de sommeil` : ''}. Téléphone posé un quart d'heure avant.${rows.filter(x => x.date > addDays(today, -7) && x.sleep_h).length < 4 ? ' Garde ta montre au poignet : il me manque plusieurs de tes nuits.' : ''}`, cta: '', go: 'none' });
  if (h < 12 && (wAgo == null || wAgo >= 3)) actions.push({ id: 'weight', icon: 'scale', title: 'Pèse-toi à jeun', why: wAgo != null ? `Dernière pesée il y a ${wAgo} jours.` : 'Aucune pesée notée.', cta: 'Noter', go: 'weight' });

  // Signaux qui durent (2 jours de suite) : jamais une alerte sur une seule mesure
  const alerts: string[] = [];
  const u = usualRange(rows, 'rhr', addDays(today, -1));
  const two = [today, addDays(today, -1)].map(d => rows.find(x => x.date === d)?.rhr ?? 0);
  if (u && two.every(x => x >= u.m + 8)) alerts.push(`Cœur au repos élevé 2 jours de suite (${two[0]} bpm, d'habitude ${Math.round(u.m)}). Fatigue, stress ou maladie possible : lève le pied. Si ça dure ou si tu te sens mal, vois ton médecin.`);
  if (sleep && sleep.nights >= 3 && sleep.avg7 != null && sleep.avg7 < 5.6) alerts.push(`Moyenne de ${hm(sleep.avg7)} par nuit cette semaine, sous ton rythme habituel : fais une sieste de 20 min à la maison et protège ta nuit du dimanche.`);
  if (/1,[5-9]|[2-9],\d+ ×/.test(loadLine) && /trop d'un coup/.test(loadLine)) alerts.push('Ta charge d\'entraînement a beaucoup augmenté cette semaine : garde 2 jours plus légers.');

  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, -i));
  const coverage = (['sleep_h', 'hrv', 'rhr', 'steps'] as const).map(k => ({ k, label: { sleep_h: 'Sommeil', hrv: 'Variabilité du cœur', rhr: 'Cœur au repos', steps: 'Pas' }[k], days: last7.filter(d => rows.find(x => x.date === d)?.[k]).length }));
  // le soir, l'heure du coucher passe avant le reste ; 3 actions au maximum
  const rank = (a: HealthAction) => a.id === 'bed' && h >= 20 ? 0 : 1;
  actions.sort((a, b) => rank(a) - rank(b));
  return {
    ok: true as const, date: today, hhmm, score: rd?.score ?? null, partial: rd?.partial ?? true, energy: rd?.energy ?? null, from: rd?.from ?? null,
    decision, parts: rd?.parts ?? [], series: series.filter(x => x.date > addDays(today, -30)), vitals, actions: actions.slice(0, 3), alerts,
    sleep: sleep ? { last: lastNight, src: rows.find(x => x.date === today)?.sleep_src ?? null, avg7: sleep.avg7, debt: sleep.debt, nights: sleep.nights, short: sleep.short, bed: bed?.bed ?? null, wake: bed?.wake ?? null, hours: bed?.hours ?? null } : null,
    food, session: session ? { ...session, done } : null, load: loadLine.replace(/^📈\s*/, ''), sync: { at: sync, coverage },
  };
}
export type HealthToday = Awaited<ReturnType<typeof healthToday>>;

let cache: { at: number; text: string } | null = null;
export function clearHealthCache(): void { cache = null; }
/** Le même état, en texte, pour tous les cerveaux de Dzaryx (5 min de cache). */
export async function healthBrief(): Promise<string> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.text;
  const t = await healthToday();
  const v = (id: Vital['id']) => t.vitals.find(x => x.id === id)!;
  const say = (id: Vital['id'], f: (n: number) => string) => { const x = v(id); return x.value == null ? `${x.label} : PAS REÇU aujourd'hui` : `${x.label} : ${f(x.value)}${x.today ? '' : ` (mesure du ${ddmm(x.date!)})`}${x.usual != null ? `, d'habitude ${f(x.usual)}` : ''} → ${x.note}`; };
  const text = [
    `SANTÉ DU JOUR (calculée par le code, la même que l'onglet Santé de FORME ; à ${t.hhmm}) :`,
    t.score != null ? `Récupération ${t.score}/100${t.partial ? ' (PARTIELLE : nuit inconnue, dis-le)' : ''}, énergie maintenant ${t.energy}/100. ${t.decision.title} : ${t.decision.text}` : t.decision.text,
    t.parts.length ? `Pourquoi ce score : ${t.parts.map(p => `${p.label} ${p.value} (d'habitude ${p.usual}) ${p.pts >= 0 ? '+' : ''}${p.pts}`).join(' · ')}.` : '',
    [say('sleep', hm), say('hrv', n => `${Math.round(n)} ms`), say('rhr', n => `${Math.round(n)} bpm`), say('steps', fr), say('active', n => `${fr(n)} kcal`)].join(' · '),
    t.sleep?.avg7 != null ? `Sommeil 7 jours : moyenne ${hm(t.sleep.avg7)} sur ${t.sleep.nights} nuit(s) connue(s), dette ${hm(t.sleep.debt)}.${t.sleep.bed ? ` Coucher conseillé ce soir ${t.sleep.bed} (réveil ${t.sleep.wake}${t.sleep.hours != null ? `, environ ${hm(t.sleep.hours)} de sommeil` : ''}).` : ''}` : '',
    t.food ? `Protéines ${t.food.p}/${t.food.goal} g, ${fr(t.food.kcal)}/${fr(t.food.target)} kcal.` : '',
    t.load, t.alerts.length ? `À SURVEILLER : ${t.alerts.join(' ')}` : '',
    t.actions.length ? `Priorités affichées dans l'app : ${t.actions.map(a => `${a.title} (${a.why})`).join(' ; ')}.` : '',
    await import('./sleep-coach.js').then(m => m.SLEEP_LIMITS).catch(() => ''),
    'Règle : cite ces chiffres tels quels, n\'en calcule pas d\'autres ; une donnée « pas reçue » se dit, ne se devine pas ; jamais de diagnostic.',
  ].filter(Boolean).join('\n');
  cache = { at: Date.now(), text };
  return text;
}
