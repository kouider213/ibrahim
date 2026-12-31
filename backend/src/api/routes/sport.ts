import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import {
  sportOverview, logSportSession, setSessionDone, setSportOverride, setSportSkip, setSportSettings, planSportWeek, ROTATION, SESSIONS,
  type SessionType, type SetLog,
} from '../../integrations/sport-coach.js';
import { once, sidOf } from '../../integrations/once.js';
import { localNow } from '../../integrations/morning-routine.js';
import { queueTelegramMessage } from '../../notifications/tg-outbox.js';
import { computeGame } from '../../integrations/coach-game.js';

// Page « SPORT » de l'app (Kouider) : séance du jour, mode séance, semaine calée sur l'agenda, progrès, récupération.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  next();
});
const fail = (res: import('express').Response, err: unknown, code = 500) =>
  res.status(code).json({ error: err instanceof Error ? err.message : String(err) });
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isType = (v: unknown): v is SessionType => ROTATION.includes(v as SessionType);

// 30/11 MES RECORDS (FORME › Progrès) : records des séances (calculés) + notés à la main (2 tractions au poids du corps…)
router.get('/records', async (_req, res) => {
  try { const m = await import('../../integrations/forme-records.js'); res.json({ records: await m.allRecords() }); } catch (err) { fail(res, err); }
});
router.post('/records', async (req, res) => {
  try {
    const m = await import('../../integrations/forme-records.js');
    const b = (req.body ?? {}) as { name?: string; kind?: string; value?: number; reps?: number; date?: string; clean?: boolean; note?: string };
    const r = await m.addManualRecord({ name: String(b.name ?? ''), kind: String(b.kind ?? 'reps') as import('../../integrations/forme-records.js').RecordKind, value: Number(b.value), reps: b.reps != null ? Number(b.reps) : undefined, date: b.date, clean: b.clean === true, note: b.note });
    res.json({ ...r, records: await m.allRecords() });
  } catch (err) { fail(res, err, 400); }
});
router.delete('/records/:id', async (req, res) => {
  try { const m = await import('../../integrations/forme-records.js'); const ok = await m.removeManualRecord(String(req.params['id'])); res.json({ ok, records: await m.allRecords() }); } catch (err) { fail(res, err); }
});

// GET /api/sport — tout l'écran
router.get('/', async (_req, res) => {
  try {
    const o = await sportOverview();
    // Exercices sur mesure sans photo → photo de l'exercice le plus proche de la bibliothèque (Kouider 31/10 : « des endroits sans image »)
    const { fillDemos } = await import('../../integrations/exercise-lib.js');
    const sessions = [o.today, o.next, ...(o.planned ?? [])].filter(Boolean) as Array<{ exercises: Array<{ name: string; demo: string[] }> }>;
    await fillDemos(sessions.flatMap(x => x.exercises)).catch(() => {});
    // 24/11 : jours MAISON (séance annulée pour un empêchement, jeudi, dimanche) → visibles et cliquables dans la semaine
    const dates = [...(o.past ?? []), ...o.week].map(w => w.date);
    const homeDays = await import('../../integrations/forme-home.js').then(h => h.homeDayPlans(dates)).catch(() => ({}));
    res.json({ ...o, homeDays });
  } catch (err) { fail(res, err); }
});

// GET /api/sport/home?date= — 24/11 la MÊME séance que la salle, version maison (2 haltères + planche à pompes), même format
router.get('/home', async (req, res) => {
  try {
    const h = await import('../../integrations/forme-home.js');
    const s = await h.homeSportSession(isDate(req.query['date']) ? String(req.query['date']) : undefined);
    res.json({ session: s });
  } catch (err) { fail(res, err); }
});

// POST /api/sport/log { date?, type, sets: [{ ex, kg?, reps? }], durationMin?, rpe?, note? } — fin de séance
router.post('/log', async (req, res) => {
  const b = req.body as { date?: string; type?: string; label?: string; sets?: SetLog[]; durationMin?: number; rpe?: number; note?: string; names?: Record<string, string>; planned?: number; rests?: Record<string, number[]>; challenge?: string; sid?: string };
  // 15/12 : une séance « épaules » ou « abdos » de la carte du corps portait un type absent de SON programme → refusée, rien n'était enregistré
  if (!isType(b.type)) b.type = await import('../../integrations/sport-coach.js').then(m => m.slotForExercises((b.sets ?? []).filter(s => typeof s?.ex === 'string').map(s => ({ name: String(b.names?.[s.ex] ?? s.ex), sets: 1 })))).catch(() => ROTATION[0]!);
  if (!isType(b.type)) { fail(res, 'type de séance invalide', 400); return; }
  try {
    // 20/12 : une séance n'est jamais notée dans le futur (reprise d'une séance prévue mardi, faite dimanche)
    const date = isDate(b.date) && b.date <= localNow().date ? b.date : localNow().date;
    const sets = (b.sets ?? []).filter(s => typeof s?.ex === 'string').slice(0, 80)
      .map(s => ({ ex: s.ex, ...(Number(s.kg) > 0 ? { kg: Math.round(Number(s.kg) * 10) / 10 } : {}), ...(Number(s.reps) > 0 ? { reps: Math.round(Number(s.reps)) } : {}), ...(s.tech === true ? { tech: true } : {}) }));
    const before = await computeGame().catch(() => null);
    const names0 = b.names && typeof b.names === 'object' ? Object.fromEntries(Object.entries(b.names).slice(0, 60).map(([k, v]) => [String(k).slice(0, 80), String(v).slice(0, 60)])) : undefined;
    const type = b.type, sid = sidOf(b.sid);
    const log = () => logSportSession({ date, type, sets, ...(names0 ? { names: names0 } : {}), ...(typeof b.label === 'string' && b.label.trim() ? { label: b.label.trim().slice(0, 60) } : {}),
      ...(Number(b.durationMin) > 0 ? { durationMin: Math.round(Number(b.durationMin)) } : {}),
      ...(Number(b.rpe) > 0 ? { rpe: Math.min(10, Math.round(Number(b.rpe))) } : {}),
      ...(b.note ? { note: String(b.note).slice(0, 700) } : {}) });
    const { r, dup } = sid ? await once(`sport:${sid}`, log) : { r: await log(), dup: false };
    if (dup) { res.json({ ok: true, ...r, gained: 0, level: null, levelUp: false }); return; }   // déjà notée : ni séries en double, ni 2e bilan
    const s = SESSIONS[type];
    const after = await computeGame().catch(() => null);
    const gained = before && after ? after.total - before.total : 0;
    const levelUp = before && after && after.level > before.level ? `\n🎉 NIVEAU ${after.level} — ${after.title} !` : '';
    // 07/11 : bilan complet (avis, à améliorer, notes /10, graphique vs la dernière séance pareille) → Telegram + app (GET /review)
    const extra = `🎮 +${gained} pts${levelUp}${r.prs.length ? `\n🏆 Nouveau record : ${r.prs.join(', ')} !` : ''}\nPense à bien t'étirer et à boire de l'eau. 💪`;
    const names = b.names && typeof b.names === 'object' ? Object.fromEntries(Object.entries(b.names).slice(0, 60).map(([k, v]) => [String(k).slice(0, 80), String(v).slice(0, 60)])) : undefined;
    void import('../../integrations/sport-review.js').then(m => m.buildReview(date, { names, planned: Number(b.planned) || undefined, extra, rests: b.rests && typeof b.rests === 'object' ? Object.fromEntries(Object.entries(b.rests).slice(0, 60).map(([k, v]) => [String(k).slice(0, 80), Array.isArray(v) ? v.slice(0, 30).map(Number) : []])) : undefined, challenge: typeof b.challenge === 'string' ? b.challenge.slice(0, 80) : undefined }))
      .then(async rv => { if (!rv) await queueTelegramMessage(`✅ ${s.emoji} ${s.label} terminée — ${sets.length} séries.\n${extra}`); })
      .catch(() => queueTelegramMessage(`✅ ${s.emoji} ${s.label} terminée — ${sets.length} séries.\n${extra}`).catch(() => {}));
    res.json({ ok: true, ...r, gained, level: after?.level ?? null, levelUp: !!levelUp });
  } catch (err) { fail(res, err); }
});

// GET /api/sport/review?date= — 07/11 bilan de la séance (null tant qu'il n'est pas prêt)
router.get('/review', async (req, res) => {
  const date = isDate(req.query['date']) ? String(req.query['date']) : localNow().date;
  try { res.json({ review: await import('../../integrations/sport-review.js').then(m => m.getReview(date)) }); } catch (err) { fail(res, err); }
});

// GET /api/sport/session?date= — 17/11 détail d'une séance de l'historique (séries par exercice + bilan, fait à la demande si absent)
router.get('/session', async (req, res) => {
  const date = isDate(req.query['date']) ? String(req.query['date']) : localNow().date;
  try {
    const sc = await import('../../integrations/sport-coach.js');
    const l = (await sc.readSportLog()).find(x => x.date === date);
    if (!l) { res.json({ session: null }); return; }
    const kx = await sc.exKeyer();
    const ex: Array<{ id: string; name: string; sets: Array<{ kg?: number; reps?: number }> }> = [];
    for (const z of l.sets) { const k = kx.key(z.ex); let e = ex.find(x => kx.key(x.id) === k); if (!e) { e = { id: z.ex, name: kx.name(z.ex), sets: [] }; ex.push(e); } e.sets.push({ ...(z.kg ? { kg: z.kg } : {}), ...(z.reps ? { reps: z.reps } : {}) }); }
    const rv = await import('../../integrations/sport-review.js');
    const review = (await rv.getReview(date)) ?? (l.sets.length ? await rv.buildReview(date, { send: false }).catch(() => null) : null);
    res.json({ session: { date, type: l.type, label: await sc.sessionLabel(l), durationMin: l.durationMin ?? null, rpe: l.rpe ?? null, note: l.note ?? null, exercises: ex }, review });
  } catch (err) { fail(res, err); }
});

// GET /api/sport/agenda?days=60 — 19/11 page AGENDA de FORME : séances faites (kg × reps, records), ratées, à venir (objectifs, records à battre)
router.get('/agenda', async (req, res) => {
  try { const sc = await import('../../integrations/sport-coach.js'); res.json(await sc.sportAgenda(Number(req.query['days']) || 60)); } catch (err) { fail(res, err); }
});

// POST /api/sport/swap { date, type|null } — changer la séance d'un jour
router.post('/swap', async (req, res) => {
  const b = req.body as { date?: string; type?: string | null };
  if (!isDate(b.date) || (b.type != null && !isType(b.type))) { fail(res, 'date ou type invalide', 400); return; }
  try { await setSportOverride(b.date, b.type ?? null); res.json(await sportOverview()); } catch (err) { fail(res, err); }
});

// POST /api/sport/day-edit { date, label?, warmup?, exercises:[{name,sets,reps,rest,muscle?,tip?}] } | { date, reset: true } — 29/11 modifier une séance à venir depuis l'agenda FORME
router.post('/day-edit', async (req, res) => {
  const b = req.body as { date?: string; label?: string; warmup?: string; reset?: boolean; exercises?: Array<Record<string, unknown>> };
  if (!isDate(b.date) || b.date < localNow().date) { fail(res, 'date invalide ou passée', 400); return; }
  try {
    const sc = await import('../../integrations/sport-coach.js');
    if (b.reset) await sc.resetDaySession(b.date);
    else await sc.editDaySession(b.date, { label: typeof b.label === 'string' ? b.label : undefined, warmup: typeof b.warmup === 'string' ? b.warmup : undefined,
      exercises: (Array.isArray(b.exercises) ? b.exercises : []).map(e => ({ name: String(e['name'] ?? '').slice(0, 80), sets: Number(e['sets']) || 3, reps: String(e['reps'] ?? '10-12').slice(0, 20),
        rest: Number(e['rest']) > 0 || e['muscle'] === 'cardio' ? Number(e['rest']) || 0 : Number(e['rest']) === 0 ? 60 : 90, ...(e['muscle'] ? { muscle: String(e['muscle']) } : {}), ...(e['tip'] ? { tip: String(e['tip']).slice(0, 200) } : {}) })) });
    res.json(await sc.sportAgenda(120));
  } catch (err) { fail(res, err); }
});

// 31/12 — POST /api/sport/options { date, minutes?, noLink?, styleB?, from?, to?, always?, reset? } : durée, enchaînements, autres machines, un exercice remplacé
router.post('/options', async (req, res) => {
  const b = req.body as { date?: string; minutes?: number; noLink?: boolean; styleB?: boolean; from?: string; to?: string; always?: boolean; reset?: boolean };
  if (!isDate(b.date)) { fail(res, 'date invalide', 400); return; }
  try {
    const sc = await import('../../integrations/sport-coach.js'), from = String(b.from ?? '').slice(0, 80), to = String(b.to ?? '').slice(0, 80);
    const msg = b.always && from && to ? await sc.replaceForever(from, to) : await sc.setDayOptions(b.date, b.reset === true ? { reset: true } : { ...(b.minutes !== undefined ? { minutes: Number(b.minutes) } : {}), ...(typeof b.noLink === 'boolean' ? { noLink: b.noLink } : {}),
      ...(typeof b.styleB === 'boolean' ? { styleB: b.styleB } : {}), ...(from && to ? { swap: { [from]: to } } : {}) });
    if (msg.startsWith('❌')) { fail(res, msg.slice(2), 400); return; }
    const o = await sportOverview(); await import('../../integrations/exercise-lib.js').then(m => m.fillDemos([o.today, o.next, ...(o.planned ?? [])].flatMap(x => x?.exercises ?? []))).catch(() => {});
    res.json({ msg, overview: o });
  } catch (err) { fail(res, err); }
});

// 15/12 — POST /api/sport/replace { date|null, label, exercises[], mode: 'shift'|'skip' } : sa séance à la place de celle d'un jour.
// date null = maintenant, sans rien remplacer (jour de repos, séance du jour déjà faite) → renvoie la séance habillée, prête à lancer.
router.post('/replace', async (req, res) => {
  const b = req.body as { date?: string | null; label?: string; mode?: string; exercises?: Array<Record<string, unknown>> };
  const exercises = (Array.isArray(b.exercises) ? b.exercises : []).filter(e => typeof e?.['name'] === 'string').slice(0, 12).map(e => ({ name: String(e['name']).slice(0, 80), sets: Math.max(1, Math.min(10, Number(e['sets']) || 3)), reps: String(e['reps'] ?? '10-12').slice(0, 20),
    rest: Number(e['rest']) > 0 || e['muscle'] === 'cardio' ? Number(e['rest']) || 0 : Number(e['rest']) === 0 ? 60 : 90, ...(e['muscle'] ? { muscle: String(e['muscle']).slice(0, 12) } : {}), ...(e['tip'] ? { tip: String(e['tip']).slice(0, 200) } : {}) }));
  const label = String(b.label ?? '').trim().slice(0, 40) || 'Ma séance';
  if (!exercises.length) { fail(res, 'Ajoute au moins un exercice', 400); return; }
  if (b.date != null && !isDate(b.date)) { fail(res, 'date invalide', 400); return; }
  try {
    const sc = await import('../../integrations/sport-coach.js');
    if (!b.date) { res.json({ session: await sc.looseSession({ label, exercises }) }); return; }
    const r = await sc.replaceDaySession(b.date, { label, exercises }, b.mode === 'skip' ? 'skip' : 'shift');
    const o = await sportOverview();
    res.json({ ...r, overview: o, session: (o.planned ?? []).find(x => x?.date === b.date) ?? null });
  } catch (err) { fail(res, err, 400); }
});
// POST /api/sport/restore { date } — « remettre la séance prévue »
router.post('/restore', async (req, res) => {
  const b = req.body as { date?: string };
  if (!isDate(b.date)) { fail(res, 'date invalide', 400); return; }
  try { const label = await (await import('../../integrations/sport-coach.js')).restoreDaySession(b.date); res.json({ label, overview: await sportOverview() }); } catch (err) { fail(res, err); }
});

// POST /api/sport/live-app { current, left[], done, total, finished? } | { abandon: true } — 07/11 l'app FORME mène la séance en direct
router.post('/live-app', async (req, res) => {
  const b = req.body as { current?: unknown; left?: unknown; done?: unknown; total?: unknown; finished?: unknown; abandon?: unknown };
  try {
    const g = await import('../../integrations/gym-live.js');
    await g.setAppProgress(b.abandon ? null : { current: typeof b.current === 'string' ? b.current.slice(0, 80) : null, left: Array.isArray(b.left) ? b.left.slice(0, 30).map(x => String(x).slice(0, 80)) : [], done: Number(b.done) || 0, total: Number(b.total) || 0, ...(b.finished ? { finished: true } : {}) });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// POST /api/sport/done { date, done } — 07/11 cocher / décocher une séance de la semaine
router.post('/done', async (req, res) => {
  const b = req.body as { date?: string; done?: boolean };
  if (!isDate(b.date) || typeof b.done !== 'boolean') { fail(res, 'date ou done invalide', 400); return; }
  try { const msg = await setSessionDone(b.date, b.done); res.json({ ...(await sportOverview()), msg }); } catch (err) { fail(res, err); }
});

// POST /api/sport/skip { date, reason|null } — pas de sport ce jour-là
router.post('/skip', async (req, res) => {
  const b = req.body as { date?: string; reason?: string | null };
  if (!isDate(b.date)) { fail(res, 'date invalide', 400); return; }
  try { await setSportSkip(b.date, b.reason ? String(b.reason).slice(0, 60) : null); res.json(await sportOverview()); } catch (err) { fail(res, err); }
});

// 29/12 MODE MALADE : GET = état, conseils, marches de reprise ; POST { on } = l'interrupteur ; POST /note { temp, feel, note }
const SC = () => import('../../integrations/sport-coach.js');
router.get('/ill', async (_req, res) => { try { res.json(await (await SC()).illState()); } catch (err) { fail(res, err); } });
router.post('/ill', async (req, res) => {
  const on = (req.body as { on?: unknown })?.on; if (typeof on !== 'boolean') { fail(res, 'on : vrai ou faux', 400); return; }
  try { const m = await SC(), msg = await m.setIll(on); res.json({ msg, state: await m.illState() }); } catch (err) { fail(res, err); }
});
// 30/12 RAMADAN : GET = dates, ftour, séances ; POST { on }
const RM = () => import('../../integrations/ramadan.js');
router.get('/ramadan', async (_req, res) => { try { res.json(await (await RM()).ramadanView()); } catch (err) { fail(res, err); } });
router.post('/ramadan', async (req, res) => {
  const on = (req.body as { on?: unknown })?.on; if (typeof on !== 'boolean') { fail(res, 'on : vrai ou faux', 400); return; }
  try { const m = await RM(), msg = await m.setRamadan(on); res.json({ msg, state: await m.ramadanView() }); } catch (err) { fail(res, err); }
});
router.post('/ill/note', async (req, res) => {
  try { const m = await SC(), msg = await m.addIllEntry((req.body ?? {}) as Record<string, unknown>); if (msg.startsWith('❌')) { fail(res, msg.slice(2), 400); return; } res.json({ msg, state: await m.illState() }); } catch (err) { fail(res, err); }
});

// POST /api/sport/settings { callBefore?, gymCheck? }
router.post('/settings', async (req, res) => {
  try { res.json({ settings: await setSportSettings(req.body as Record<string, boolean>) }); } catch (err) { fail(res, err); }
});

// POST /api/sport/sync — réécrit les séances dans l'agenda
router.post('/sync', async (_req, res) => {
  try { const r = await planSportWeek(true); res.json({ ok: true, message: `${r.slots.length} séance(s), ${r.note}` }); } catch (err) { fail(res, err); }
});

export default router;
