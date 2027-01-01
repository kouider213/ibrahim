import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { kvGet, kvSet, kvDel } from '../../integrations/app-store.js';
import {
  getAuthUrl, exchangeCodeForTokens, listUpcomingEvents,
  createCalendarEvent, syncPendingBookings,
  listHouariEvents, createHouariCalendarEvent,
  createAgendaEvent, listAgendaRange, updateAgendaEvent, updateAgendaSeries, deleteAgendaEvent, agendaAccess,
} from '../../integrations/google-calendar.js';
import { connectKeyOk, exchangeGmailCode, getGmailAuthUrl, GMAIL_STATE_PREFIX } from '../../integrations/gmail.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { getGscAuthUrl, exchangeGscCode, GSC_STATE } from '../../integrations/search-console.js';
import { getDaysOff } from '../../integrations/kouider-dossier.js';

const router = Router();
const CAL_STATE = 'oauth:calendar:state';

// GET /api/calendar/auth — returns Google OAuth2 URL
router.get('/auth', requireMobileAuth, async (_req, res) => {
  // 20/12 : lien à usage unique (15 min) → personne d'autre ne peut brancher SON agenda à la place de celui de FIK
  const state = `cal_${randomUUID()}`;
  await kvSet(CAL_STATE, state, 900);
  res.json({ url: getAuthUrl(state) });
});

// GET /api/calendar/gmail-connect — redirige vers le consentement Google pour fikconciergerie@gmail.com
// Sans auth : n'ouvre que l'écran Google ; le token est rangé sous l'adresse réellement connectée.
const OPEN = 'oauth:google:open';
const openFor = () => kvSet(OPEN, '1', 900).catch(() => {});
const isOpen = async () => (await kvGet(OPEN).catch(() => null)) === '1';
/** 29/12 : seul Kouider ouvre la porte (lien signé donné par Dzaryx) ; ensuite 15 min pour accepter chez Google. */
router.get('/gmail-connect', async (req, res) => {
  if (!connectKeyOk(req.query['k'])) { res.status(403).send('Lien expiré : demande un nouveau lien à Dzaryx.'); return; }
  await openFor();
  res.redirect(getGmailAuthUrl('pro'));
});

// GET /api/calendar/gsc-connect — consentement Google Search Console (lecture seule) pour le rapport de 21h
router.get('/gsc-connect', async (req, res) => {
  if (!connectKeyOk(req.query['k'])) { res.status(403).send('Lien expiré : demande un nouveau lien à Dzaryx.'); return; }
  await openFor();
  res.redirect(getGscAuthUrl());
});

// GET /api/calendar/callback — OAuth2 callback
router.get('/callback', async (req, res) => {
  const code = req.query['code'] as string | undefined;
  if (!code) {
    res.status(400).send('Missing code');
    return;
  }
  // Connexion Gmail : même URI de callback, distinguée par le paramètre state
  const state = req.query['state'] as string | undefined;
  if ((state === GSC_STATE || state?.startsWith(GMAIL_STATE_PREFIX)) && !await isOpen()) { res.status(403).send('Lien expiré : demande un nouveau lien à Dzaryx.'); return; }
  if (state === GSC_STATE) {
    if (await exchangeGscCode(code)) res.send('<html><body><h2>✅ Google Search Console connecté !</h2><p>Chaque soir à 21h, Dzaryx te dira combien de fois fikconciergerie.com apparaît sur Google et sur quelles recherches. Tu peux fermer cette page.</p></body></html>');
    else res.status(500).send('Connexion Search Console échouée');
    return;
  }
  if (state?.startsWith(GMAIL_STATE_PREFIX)) {
    const address = await exchangeGmailCode(code);
    if (address) {
      res.send(`<html><body><h2>✅ Gmail connecté pour ${address.replace(/[<>&"]/g, '')} !</h2><p>Dzaryx peut maintenant lire tes mails et en envoyer (toujours après ton accord). Tu peux fermer cette page.</p></body></html>`);
    } else {
      res.status(500).send('Connexion Gmail échouée');
    }
    return;
  }
  if (!state || state !== await kvGet(CAL_STATE).catch(() => null)) { res.status(400).send('Lien expiré : recommence la connexion depuis l\'app.'); return; }
  await kvDel(CAL_STATE).catch(() => {});
  const ok = await exchangeCodeForTokens(code);
  if (ok) {
    res.send('<html><body><h2>✅ Google Calendar connecté pour fikconciergerie@gmail.com !</h2><p>Vous pouvez fermer cette page.</p></body></html>');
  } else {
    res.status(500).send('OAuth exchange failed');
  }
});

// GET /api/calendar/events — list upcoming events
router.get('/events', requireMobileAuth, async (_req, res) => {
  try {
    const events = await listUpcomingEvents(30);
    res.json({ events });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/calendar/sync — sync all pending bookings
router.post('/sync', requireMobileAuth, async (_req, res) => {
  try {
    const count = await syncPendingBookings();
    res.json({ synced: count, message: `${count} réservation(s) synchronisée(s) avec Google Agenda` });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/calendar/events — create a manual event
router.post('/events', requireMobileAuth, async (req, res) => {
  const { bookingId, clientName, carName, startDate, endDate, notes } = req.body as {
    bookingId: string; clientName: string; carName: string;
    startDate: string; endDate: string; notes?: string;
  };
  try {
    const eventId = await createCalendarEvent(bookingId, clientName, carName, startDate, endDate, notes);
    res.json({ eventId, success: !!eventId });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ── Bonhomme Kouider sur la Carte live : son agenda (= agenda FIK, jamais l'agenda perso) du jour + 7 jours ──
const ownerOf = (req: unknown) => (req as { mobileActor?: { ownerKey?: string } }).mobileActor?.ownerKey ?? 'kouider';
router.get('/me', requireMobileAuth, async (req, res) => {
  if (ownerOf(req) === 'houari') { res.status(403).json({ error: 'Agenda de Kouider seulement' }); return; }
  try {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(new Date());
    const from = new Date(`${day}T00:00:00+01:00`), to = new Date(from.getTime() + 8 * 86_400_000);
    const [evs, daysOff] = await Promise.all([listAgendaRange(from.toISOString(), to.toISOString(), 80), getDaysOff().catch(() => [1, 4, 0])]);
    const access = evs === null ? await agendaAccess() : { ok: true, calendar: 'fikconciergerie@gmail.com' };
    const events = (evs ?? []).filter(e => !(e.summary ?? '').startsWith('🚗'))      // les locations sont déjà sur la carte
      .map(e => ({ id: e.id, title: e.summary, location: e.location ?? null, start: e.start.dateTime ?? e.start.date ?? null, end: e.end?.dateTime ?? e.end?.date ?? null, allDay: !e.start.dateTime }));
    res.json({ day, access, events, daysOff });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
router.patch('/agenda/:id', requireMobileAuth, async (req, res) => {
  if (ownerOf(req) === 'houari') { res.status(403).json({ error: 'Agenda de Kouider seulement' }); return; }
  const b = req.body as { title?: string; start?: string; end?: string; location?: string; description?: string; allDay?: boolean; series?: boolean; startTime?: string; endTime?: string };
  // series=true : toute la série (titre / heures HH:MM), sinon cet événement seulement
  const ok = b.series ? await updateAgendaSeries(String(req.params['id']), b) : await updateAgendaEvent(String(req.params['id']), b);
  // 01/01/2027 : heures de travail changées dans l'appli → le reste de ce jour-là suit, comme quand il le dit à Dzaryx
  const day = /^\d{4}-\d\d-\d\d/.exec(b.start ?? b.end ?? '')?.[0];
  const suite = ok && !b.series && day && !b.allDay ? await (async () => {
    const ev = (await listAgendaRange(new Date(`${day}T00:00:00+01:00`).toISOString(), new Date(`${day}T23:59:00+01:00`).toISOString(), 80))?.find(e => e.id === String(req.params['id']));
    if (!ev || !/belgique.*travail/i.test(ev.summary ?? '')) return '';
    (await import('../../integrations/kouider-dossier.js')).forgetAgendaWork();
    return (await import('../../integrations/agenda-suivi.js')).followWork(day, undefined, ev.id);
  })().catch(e => { console.error('[agenda-suivi]', e); return ''; }) : '';
  res.status(ok ? 200 : 502).json({ success: ok, suite });
});
router.delete('/agenda/:id', requireMobileAuth, async (req, res) => {
  if (ownerOf(req) === 'houari') { res.status(403).json({ error: 'Agenda de Kouider seulement' }); return; }
  const ok = await deleteAgendaEvent(String(req.params['id']));
  res.status(ok ? 200 : 502).json({ success: ok });
});

// GET /api/calendar/all — multi-calendar events, actor-aware
router.get('/all', requireMobileAuth, async (req, res) => {
  const actor = (req.query['actor'] as string) === 'houari' ? 'houari' : 'kouider';
  const { agendaHorizon: horizon, isLifeBlock } = await import('../../integrations/agenda-horizon.js');
  try {
    const [fikRaw, kouiderRaw, houariRaw] = await Promise.all([
      // 01/01/2027 : 500 lignes = l'agenda s'arrêtait au 26 février (le planning de vie remplit tout) → vrais événements sur 13 mois + le mois passé
      horizon().then(l => l ?? []),
      Promise.resolve([]),          // agenda perso de Kouider : jamais lu (agenda FIK seulement)
      listHouariEvents(20),
    ]);
    type Source = 'fik' | 'kouider' | 'houari';
    interface RawEvent {
      id?: string; summary: string; description?: string; location?: string;
      start: { dateTime?: string; date?: string; timeZone?: string };
      end:   { dateTime?: string; date?: string; timeZone?: string };
      colorId?: string;
    }
    const tag = <S extends Source>(evts: RawEvent[], s: S) =>
      evts.map(e => ({ ...e, source: s }));
    const events = [
      ...tag(fikRaw as RawEvent[],     'fik'),
      ...tag(kouiderRaw as RawEvent[], 'kouider'),
      ...tag(houariRaw as RawEvent[],  'houari'),
    ].sort((a, b) => {
      const aT = (a.start.dateTime ?? a.start.date ?? '');
      const bT = (b.start.dateTime ?? b.start.date ?? '');
      return aT.localeCompare(bT);
    });
    // 29/11 : Karim (associé) → agenda FIK seulement, sans la vie privée de Kouider
    const { inAssociateContext } = await import('../../auth/associate.js');
    if (inAssociateContext()) {
      const { seenByAssociate } = await import('../../integrations/team-fik.js');
      // Les copies Google des réservations sont retirées : ses locations viennent déjà de la base (filtrées pour lui)
      res.json({ events: events.filter(e => e.source === 'fik' && seenByAssociate(e)), actor: 'karim' });
      return;
    }
    // Son planning de vie (salle, trajets, repas…) est marqué : l'app ne le compte pas comme des rendez-vous
    res.json({ events: events.map(e => isLifeBlock(e) ? { ...e, routine: true } : e), actor });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/calendar/add — create event in specific calendar (fik | kouider | houari)
router.post('/add', requireMobileAuth, async (req, res) => {
  // 29/11 : Karim n'écrit que dans l'agenda FIK
  if ((await import('../../auth/associate.js')).inAssociateContext()) (req.body as { calendar?: string }).calendar = 'fik';
  const { calendar, title, startDateTime, endDateTime, description, allDay } = req.body as {
    calendar: 'fik' | 'kouider' | 'houari';
    title: string;
    startDateTime: string;
    endDateTime:   string;
    description?:  string;
    allDay?:       boolean;
    location?:     string;
  };
  if (!calendar || !title || !startDateTime || !endDateTime) {
    res.status(400).json({ error: 'calendar, title, startDateTime, endDateTime requis' });
    return;
  }
  try {
    let eventId: string | null = null;
    // 20/12 : un RDV ajouté dans « FIK » devenait une fausse location « 🚗 … » de 9 h à 18 h, sans son heure → vrai RDV
    if (calendar === 'fik' || calendar === 'kouider') {
      const x = req.body as { location?: string; recurrence?: string[]; transparent?: boolean; timeZone?: string };
      eventId = await createAgendaEvent(title, startDateTime, endDateTime, description ?? (calendar === 'fik' ? 'RDV FIK' : undefined), allDay, x.location, { recurrence: x.recurrence, transparent: x.transparent, timeZone: x.timeZone }); // « mon agenda » = agenda FIK
    } else {
      eventId = await createHouariCalendarEvent(title, startDateTime, endDateTime, description, allDay);
    }
    res.json({ eventId, success: !!eventId });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
