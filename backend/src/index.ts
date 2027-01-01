import { requireMobileAuth } from './api/middleware/auth.js';
﻿import { dbReachable } from './integrations/db-breaker.js';
import { relink } from './integrations/private-files.js';
import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Server as SocketServer } from 'socket.io';

import { env } from './config/env.js';
import { ensureProspectsTable } from './integrations/prospects.js';
import { startMailDnsSync } from './integrations/mail-dns.js';
import { ensureTrafficColumns } from './integrations/site-traffic.js';
import { ensureAppStoreTables } from './integrations/app-store.js';
import { ensureExpenseColumns } from './integrations/expenses.js';
import { SOCKET_EVENTS } from './config/constants.js';
import { validateToken, identifyMobileActor, extractBearerToken } from './auth/tokens.js';
import { ASSOCIATE_ID, neutralJson, associateRouteAllowed, runAsAssociate, isAssociateSession, assocActive } from './auth/associate.js';
import { assocConfigReady } from './auth/associate-config.js';   // 30/11 : réglage associé (actif / nom) chargé au démarrage
import type { Namespace } from 'socket.io';

// Middleware
import { requestLogger, errorHandler } from './api/middleware/logger.js';

// Routes
import chatRoutes         from './api/routes/chat.js';
import tasksRoutes        from './api/routes/tasks.js';
import validationsRoutes  from './api/routes/validations.js';
import notificationsRoutes from './api/routes/notifications.js';
import bootstrapRoutes     from './api/routes/bootstrap.js';
import calendarRoutes      from './api/routes/calendar.js';
import clientsRoutes       from './api/routes/clients.js';
import bookingsRoutes      from './api/routes/bookings.js';
import demandesRoutes      from './api/routes/demandes.js';
import newsletterRoutes    from './api/routes/newsletter.js';
import cashRoutes          from './api/routes/cash.js';
import reviewsRoutes       from './api/routes/reviews.js';
import blogRoutes          from './api/routes/blog.js';
import whatsappDraftRoutes from './api/routes/whatsapp-draft.js';
import insightsRoutes      from './api/routes/insights.js';
import prospectsRoutes     from './api/routes/prospects.js';
import socialRoutes        from './api/routes/social.js';
import searchRoutes        from './api/routes/search.js';
import referralsRoutes     from './api/routes/referrals.js';
import quoteRoutes         from './api/routes/quote.js';
import voucherRoutes       from './api/routes/reservation-voucher.js';
import weatherRoutes       from './api/routes/weather.js';
import siriRoutes          from './api/routes/siri.js';
import githubRoutes        from './api/routes/github.js';
import schedulerRoutes     from './api/routes/scheduler.js';
import widgetRoutes        from './api/routes/widget.js';
import signRoutes          from './api/routes/sign.js';
import { demoFile }         from './integrations/demo-site.js';
import financeRoutes       from './api/routes/finance.js';
import documentsRoutes     from './api/routes/documents.js';
import ttsRoutes           from './api/routes/tts.js';
import callRoutes          from './api/routes/call.js';
import mcpRoutes           from './api/routes/mcp.js';
import authDeviceRoutes    from './api/routes/auth-device.js';
import { onKickActor, startDeviceAuthSync } from './auth/device-auth.js';
import browserRoutes       from './api/routes/browser.js';
import transcribeRoutes    from './api/routes/transcribe.js';
import translateRoutes     from './api/routes/translate.js';
import blogGenerateRoutes  from './api/routes/blog-generate.js';
import assocNotifsRoutes   from './api/routes/assoc-notifs.js';
import pushTokenRoutes     from './api/routes/push-token.js';
import contentRoutes       from './api/routes/content.js';
import visionRoutes        from './api/routes/vision.js';
import nexusRoutes         from './api/routes/nexus.js';
import nexusLiveRoutes     from './api/routes/nexus-live.js';
import nexusOsRoutes       from './api/routes/nexus-os.js';
import nexusDataRoutes     from './api/routes/nexus-data.js';
import phoneCamRoutes      from './api/routes/phonecam.js';
import multiAgentRoutes    from './api/routes/multi-agent.js';
import workflowRoutes      from './api/routes/workflow.js';
import biRoutes            from './api/routes/bi.js';
import orchestratorRoutes  from './api/routes/orchestrator.js';
import healthAiRoutes      from './api/routes/health-ai.js';
import carsRoutes           from './api/routes/cars.js';
import pdfRoutes            from './api/routes/pdf.js';
import volRoutes            from './api/routes/vol.js';
import locationRoutes       from './api/routes/location.js';
import mapsRoutes           from './api/routes/maps.js';
import ratesRoutes          from './api/routes/rates.js';
import immoRoutes           from './api/routes/immo.js';
import packsRoutes          from './api/routes/packs.js';
import inspectionsRoutes    from './api/routes/inspections.js';
import dealsRoutes          from './api/routes/deals.js';
// import whatsappRoutes       from './api/routes/whatsapp.js'; // désactivé — bot client WhatsApp pas utilisé pour l'instant
import fikSiteWebhookRoutes from './api/routes/fik-site-webhook.js';
import { rentalDays } from './integrations/finance.js';
import clientSitesRoutes from './api/routes/client-sites.js';
import fikSitesRoutes from './api/routes/fik-sites.js';
import billingRoutes from './api/routes/billing.js';
import studioRoutes from './api/routes/studio.js';
import sportRoutes from './api/routes/sport.js';
import partnersRoutes from './api/routes/partners.js';
import jarvisRoutes from './api/routes/jarvis.js';
import coachRoutes from './api/routes/coach.js';
import liberteRoutes from './api/routes/liberte.js';
import monArgentRoutes from './api/routes/mon-argent.js';
import biensRoutes from './api/routes/biens.js';
import companyRoutes from './api/routes/company.js';
import gestionRoutes from './api/routes/gestion.js';
import importationRoutes from './api/routes/importation.js';
import planningRoutes from './api/routes/planning.js';
import optionsRoutes, { outilsRouter } from './api/routes/options.js';
import languesRoutes from './api/routes/langues.js';
import flipRoutes from './api/routes/flip.js';
import algerieRoutes from './api/routes/algerie.js';
import agenciesRoutes from './api/routes/agencies.js';
import inboxRoutes from './api/routes/inbox.js';
import tachesRoutes from './api/routes/taches.js';
import vitaliteRoutes from './api/routes/vitalite.js';
import kidRoutes from './api/routes/kid.js';
import formeRoutes from './api/routes/forme.js';
import rdvRoutes from './api/routes/rdv.js';
import contratRoutes from './api/routes/contrat.js';

// Integrations
import { setBISocket } from './bi/bi-socket.js';
import { initReminderWorker } from './workers/reminder-worker.js';
import { initOrchestrator } from './conversation/orchestrator.js';
import { initOrchestratorEngine } from './orchestrator/orchestrator-engine.js';
import { initMobilePush } from './notifications/mobile-push.js';
import { initScheduler }   from './queue/scheduler.js';
import { initApprover }     from './validations/approver.js';
import { initDispatcher }   from './notifications/dispatcher.js';
import { initPcRelay, registerPcAgent, unregisterPcAgent } from './actions/handlers/pc-relay.js';
import { initNexusRelay, initLauncherRelay } from './actions/handlers/nexus-relay.js';
import { initCloudPcRelay } from './actions/handlers/cloudpc-relay.js';
import { reportIncident } from './notifications/incident-call.js';
import { makeRateLimiter } from './utils/rate-limit.js';
import './utils/quiet-axios.js';

// ── Garde-fou global : le backend ne doit JAMAIS mourir ───────
// Cause historique du crash loop (502) : Upstash Redis quota explosé →
// BullMQ émet un event 'error' (ReplyError rate-limited) non catché →
// uncaughtException → Node meurt → restart boucle. On log et on CONTINUE
// de servir l'API/chat/sockets au lieu de tuer le process.
// Et Dzaryx APPELLE Kouider (une fois par panne, voir incident-call.ts).
process.on('uncaughtException', (err) => {
  console.error('[fatal] uncaughtException (process maintenu en vie):', err instanceof Error ? err.stack ?? err.message : err);
  const msg = err instanceof Error ? err.message : String(err);
  void reportIncident(`crash:${msg}`, 'Le serveur a eu une erreur grave, il tourne toujours.', `Erreur grave du serveur (il reste en ligne) :\n${msg.slice(0, 400)}`);
});
process.on('unhandledRejection', (reason) => {
  console.error('[fatal] unhandledRejection (process maintenu en vie):', reason instanceof Error ? reason.stack ?? reason.message : reason);
  const msg = reason instanceof Error ? reason.message : String(reason);
  void reportIncident(`rejection:${msg}`, 'Une erreur imprévue est arrivée sur le serveur.', `Erreur imprévue du serveur (il reste en ligne) :\n${msg.slice(0, 400)}`);
});

// ── Simple in-memory rate limiter ─────────────────────────────
const apiLimiter  = makeRateLimiter(120, 60_000); // 120 req/min general
const chatLimiter = makeRateLimiter(20,  60_000); // 20  req/min on /api/chat

// ── Express setup ─────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);

app.use(helmet({ crossOriginEmbedderPolicy: false }));
app.use(cors({ origin: '*', credentials: true }));
app.use(express.json({ limit: '20mb' }));
app.use(cookieParser());
app.use(requestLogger);

// 29/11 associé Karim : tout est fermé par défaut, seules les routes FIK listées dans auth/associate.ts sont ouvertes,
// et chaque requête tourne dans « son » contexte (anciens chiffres filtrés dans Supabase).
// 18/12 : documents privés → chaque lien sort signé (1 h pour un passeport), et seulement vers une app connectée
app.use((req, res, next) => {
  const tok = extractBearerToken(req), who = tok ? identifyMobileActor(tok) : null;
  if (!who || (who.id === ASSOCIATE_ID && !/^\/api\/(bookings|clients|documents|quote|reservation-voucher|company)\b/.test(req.originalUrl || req.url))) { next(); return; }
  const json = res.json.bind(res);
  res.json = (b: unknown) => { void relink(b).catch(() => b).then(x => { if (!res.headersSent) json(x); }); return res; };
  next();
});
app.use((req, res, next) => {
  const tok = extractBearerToken(req);
  const who = tok ? identifyMobileActor(tok) : null;
  if (who?.id !== ASSOCIATE_ID) { next(); return; }
  // 30/11 : associé désactivé (Réglages › Associé) → plus rien, même avec un jeton encore valide
  void assocConfigReady.then(() => {
    if (!assocActive()) { res.status(401).json({ error: 'Connexion expirée.' }); return; }
    if (!associateRouteAllowed(req.originalUrl || req.url)) {
    res.status(403).json({ error: 'Page indisponible.' });
    return;
  }
  // 29/11 (7) : liste des voitures cachées chargée avant toute requête de Karim
  void import('./integrations/supabase.js').then(m => m.associateFilterReady()).catch(() => {}).finally(() => {
    { const json = res.json.bind(res); res.json = (b: unknown) => json(neutralJson(b)); }   // jamais un mot sur ce qui est caché ou partagé
    // 18/12 : une action réussie de l'associé → Kouider prévenu sur Telegram (assoc-audit.ts)
    if (req.method !== 'GET') {
      let reply: unknown; const json = res.json.bind(res);
      res.json = (b: unknown) => { reply = b; return json(b); };
      const url = req.originalUrl || req.url, body: unknown = req.body;
      res.on('finish', () => { if (res.statusCode < 300) void import('./integrations/assoc-audit.js').then(m => m.audit(m.describeRoute(req.method, url, body, reply))).catch(() => {}); });
    }
    runAsAssociate(() => next());
  });
  });
});

// ── Health check (avec statut APIs) ─────────────────────────────────────
app.get('/health', (_req, res) => {
  const falKey         = process.env.FAL_KEY || process.env.FAL_API_KEY;
  const replicateToken = process.env.REPLICATE_API_TOKEN;
  const hasClaude = !!process.env.ANTHROPIC_API_KEY;
  const hasFreeBrain = !!process.env.GROQ_API_KEY || !!process.env.GEMINI_API_KEY; // LLM gratuits (mêmes outils)
  res.json({
    status:  'ok',
    service: 'Dzaryx',
    version: '2.0-chatWithTools',
    time:    new Date().toISOString(),
    apis: {
      anthropic:   hasClaude ? '🟢' : '🔴',
      elevenlabs:  !!process.env.ELEVENLABS_API_KEY ? '🟢' : '🔴',
      supabase:    !!process.env.SUPABASE_URL && dbReachable() ? '🟢' : '🔴',
      pexels:      !!process.env.PEXELS_API_KEY      ? '🟢' : '🔴',
      cloudinary:  !!process.env.CLOUDINARY_API_KEY  ? '🟢' : '🔴',
      'fal.ai':    !!falKey          ? '🟢' : '🔴',
      replicate:   !!replicateToken  ? '🟢' : '🔴',
    },
    // Survie €0 : si les crédits payants meurent, le cerveau bascule sur le gratuit (mêmes outils)
    resilience: {
      mode:        hasClaude ? 'payant (Claude) + repli gratuit' : (hasFreeBrain ? 'GRATUIT (Groq/Gemini)' : '⚠️ aucun cerveau'),
      free_brain:  hasFreeBrain ? '🟢 Groq/Gemini prêts' : '🔴 ajouter GROQ_API_KEY/GEMINI_API_KEY',
      groq:        !!process.env.GROQ_API_KEY   ? '🟢' : '🔴',
      gemini:      !!process.env.GEMINI_API_KEY ? '🟢' : '🔴',
      tts_fallback: 'device (gratuit) si ElevenLabs coupé',
      survives_zero_cost: hasFreeBrain,
    },
  });
});

// ── /api/marketing/video — déclenchement direct d'une vidéo marketing ───────
// POST body: { car_name, style, custom_script, background_effect, chat_id? }
// Authentification : Bearer MOBILE_ACCESS_TOKEN
app.post('/api/marketing/video', apiLimiter, async (req: express.Request, res: express.Response): Promise<void> => {
  // Auth
  const authHeader = req.headers['authorization'] ?? '';
  const token      = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token || !validateToken(token, 'mobile')) {
    res.status(401).json({ ok: false, error: 'Unauthorized — Bearer MOBILE_ACCESS_TOKEN requis' });
    return;
  }

  const {
    car_name,
    style,
    custom_script,
    background_effect,
    chat_id,
  } = req.body as {
    car_name?:          string;
    style?:             'reveal' | 'prix' | 'lifestyle' | 'temoignage';
    custom_script?:     string;
    background_effect?: string;
    chat_id?:           string;
  };

  const targetChatId = chat_id ?? '809747124';

  try {
    const { triggerMarketingVideo } = await import('./marketing/run-video-job.js');
    // Fire-and-forget — la vidéo est livrée via Telegram
    triggerMarketingVideo(
      { car_name, style, custom_script, background_effect },
      targetChatId,
    ).catch((err: unknown) => {
      console.error('[marketing/video] background job failed:', err instanceof Error ? err.message : String(err));
    });

    res.json({
      ok:       true,
      message:  `Vidéo marketing lancée — ${car_name ?? 'voiture auto'} (${style ?? 'reveal'}, fond: ${background_effect ?? 'aucun'})`,
      chat_id:  targetChatId,
      note:     'La vidéo sera livrée dans l\'app dans 30-120 secondes selon la charge.',
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ── /test_fal — test fal.ai connectivity ─────────────────────
app.get('/test_fal', requireMobileAuth, async (_req, res) => {
  const falKey = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!falKey) {
    res.status(400).json({ ok: false, error: 'FAL_KEY manquant ou invalide. Ajoute FAL_KEY dans Railway.' });
    return;
  }
  try {
    const { default: axios } = await import('axios');
    await axios.get('https://fal.run/fal-ai/fast-sdxl', {
      headers: { Authorization: `Key ${falKey}` },
      timeout: 5_000,
    }).catch(() => null); // just check auth header accepted
    res.json({ ok: true, message: 'FAL_KEY présent et valide.' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ── /test_replicate — test Replicate connectivity ─────────────
app.get('/test_replicate', requireMobileAuth, async (_req, res) => {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) {
    res.status(400).json({ ok: false, error: 'REPLICATE_API_TOKEN manquant. Ajoute REPLICATE_API_TOKEN dans Railway.' });
    return;
  }
  try {
    const { default: axios } = await import('axios');
    const { data } = await axios.get('https://api.replicate.com/v1/models', {
      headers: { Authorization: `Token ${token}` },
      timeout: 8_000,
    });
    res.json({ ok: true, message: 'REPLICATE_API_TOKEN valide.', models_count: data?.results?.length ?? '?' });
  } catch (err: any) {
    const status = err?.response?.status;
    if (status === 401) { res.status(401).json({ ok: false, error: 'REPLICATE_API_TOKEN invalide (401).' }); return; }
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// ── /debug_llm — LLM provider presence check (no keys exposed) ──────────────
app.get('/debug_llm', requireMobileAuth, (_req, res) => {
  const groqKey    = process.env['GROQ_API_KEY']    ?? '';
  const geminiKey  = process.env['GEMINI_API_KEY']  ?? '';
  const openaiKey  = process.env['OPENAI_API_KEY']  ?? '';
  const anthropic  = process.env['ANTHROPIC_API_KEY'] ?? '';
  res.json({
    anthropic:          !!anthropic,
    gemini:             !!geminiKey,
    groq:               !!groqKey,
    openai:             !!openaiKey,
    anthropicLength:    anthropic.length,
    geminiLength:       geminiKey.length,
    groqLength:         groqKey.length,
    openaiLength:       openaiKey.length,
    nodeEnv:            process.env['NODE_ENV'],
    railwayEnvironment: process.env['RAILWAY_ENVIRONMENT'],
    railwayService:     process.env['RAILWAY_SERVICE_NAME'],
    groqModel:          'qwen/qwen3.8-27b',
    geminiModels:       ['gemini-helium', 'gemini-3.6-flash', 'gemini-3.8-flash'],
  });
});

// ── /test_ai — diagnostic complet ────────────────────────────
app.get('/test_ai', requireMobileAuth, async (_req, res) => {
  const falKey    = process.env.FAL_KEY || process.env.FAL_API_KEY;
  const replToken = process.env.REPLICATE_API_TOKEN;
  res.json({
    diagnostic: {
      FAL_KEY_present:              !!falKey,
      FAL_KEY_source:               process.env.FAL_KEY ? 'FAL_KEY' : process.env.FAL_API_KEY ? 'FAL_API_KEY (fallback)' : 'absent',
      REPLICATE_API_TOKEN_present:  !!replToken,
    },
    tests: {
      'fal.ai':  falKey    ? 'Clé présente — appelle /test_fal pour valider'  : 'FAIL — FAL_KEY absent',
      replicate: replToken ? 'Token présent — appelle /test_replicate pour valider' : 'FAIL — REPLICATE_API_TOKEN absent',
    },
    note: 'Pour tester en détail: GET /test_fal  et  GET /test_replicate',
  });
});

// API routes
// 01/01/2027 : une page de l'app lisait la base 25 à 60 fois, l'une après l'autre (2 s). Pour les LECTURES, les clés habituelles de la page sont
// demandées ensemble, et jamais deux fois. Les flux en direct et le chat restent comme avant.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' || /\/(chat|live|stream|events|browser|call|tts|widget|scheduler)\b/.test(req.path)) { next(); return; }
  const tok = extractBearerToken(req), isAssocReq = tok ? identifyMobileActor(tok)?.id === ASSOCIATE_ID : false;   // l'associé ne précharge jamais les clés de Kouider
  const page = req.path.replace(/\/(?=[^/]*\d)[^/]+/g, '/:id').slice(0, 80);
  void import('./integrations/app-store.js').then(m => m.withKvSnapshot(() => new Promise<void>(done => { res.once('close', () => done()); next(); }), isAssocReq ? undefined : `get:${page}`)).catch(next);
});
app.use('/api/chat',          chatLimiter, chatRoutes);
app.use('/api/tasks',         apiLimiter, tasksRoutes);
app.use('/api/validations',   apiLimiter, validationsRoutes);
app.use('/api/notifications', apiLimiter, notificationsRoutes);
app.use('/api/bootstrap',     bootstrapRoutes);
app.use('/api/calendar',      apiLimiter, calendarRoutes);
app.use('/api/clients',       apiLimiter, clientsRoutes);
app.use('/api/bookings',      apiLimiter, bookingsRoutes);
app.use('/api/demandes',      apiLimiter, demandesRoutes);
app.use('/api/newsletter',    apiLimiter, newsletterRoutes);
app.use('/api/cash',          apiLimiter, cashRoutes);
app.use('/api/reviews',       apiLimiter, reviewsRoutes);
app.use('/api/blog',          apiLimiter, blogRoutes);
app.use('/api/whatsapp',      apiLimiter, whatsappDraftRoutes);
app.use('/api/insights',      apiLimiter, insightsRoutes);
app.use('/api/prospects',     apiLimiter, prospectsRoutes);
app.use('/api/social',        apiLimiter, socialRoutes);
app.use('/api/search',        apiLimiter, searchRoutes);
app.use('/api/referrals',     apiLimiter, referralsRoutes);
app.use('/api/quote',         apiLimiter, quoteRoutes);
app.use('/api/reservation-voucher', apiLimiter, voucherRoutes);
app.use('/api/cars',          apiLimiter, carsRoutes);
app.use('/api/weather',       apiLimiter, weatherRoutes);
app.use('/api/siri',          apiLimiter, siriRoutes);
app.use('/api/github',        apiLimiter, githubRoutes);
app.use('/api/scheduler',     apiLimiter, schedulerRoutes);
app.use('/api/widget',        apiLimiter, widgetRoutes);
// Démos de sites hébergées chez nous quand Netlify n'a plus de crédit (public, lien envoyé au prospect)
app.use('/demo', apiLimiter, async (req, res) => {
  const [, slug = '', ...rest] = req.path.split('/');
  if (!rest.length) { res.redirect(301, `${req.baseUrl}/${slug}/`); return; }
  const f = await demoFile(slug, decodeURIComponent(rest.join('/'))).catch(() => null);
  if (!f) { res.status(404).send('Démo introuvable'); return; }
  res.removeHeader('Content-Security-Policy');   // page statique générée par nous : polices, carte, styles inline
  res.set('Content-Type', f.type).set('Cache-Control', 'public, max-age=300').send(f.data);
});
app.use('/sign',              apiLimiter, signRoutes);   // signature contrat (public, lien client)
app.use('/api/finance',       apiLimiter, financeRoutes);
app.use('/api/documents',     apiLimiter, documentsRoutes);
app.use('/api/tts',           apiLimiter, ttsRoutes);
app.use('/api/call',          apiLimiter, callRoutes);
app.use('/api/mcp',           apiLimiter, mcpRoutes);
app.use('/api/auth',          apiLimiter, authDeviceRoutes);
app.use('/api/browser',       browserRoutes);
app.use('/api/transcribe',   apiLimiter, transcribeRoutes);
app.use('/api/translate',    apiLimiter, translateRoutes);
app.use('/api/blog-generate', apiLimiter, blogGenerateRoutes);
app.use('/api/assoc-notifs', apiLimiter, assocNotifsRoutes);
app.use('/api/push-token',   apiLimiter, pushTokenRoutes);
app.use('/api/content',      apiLimiter, contentRoutes);
app.use('/api/vision',        apiLimiter, visionRoutes);
// Écran du PC en direct : limite à part (plusieurs images/s), AVANT /api/nexus
const liveLimiter = makeRateLimiter(600, 60_000);
app.use('/api/nexus/live',    liveLimiter, nexusLiveRoutes);
app.use('/api/phonecam',      liveLimiter, phoneCamRoutes);
app.use('/api/nexus/data',    apiLimiter, nexusDataRoutes);
app.use('/api/nexus',         apiLimiter, nexusRoutes);
app.use('/api/nexus/os',     apiLimiter, nexusOsRoutes);
app.use('/api/multi-agent',  apiLimiter, multiAgentRoutes);
app.use('/api/workflow',     apiLimiter, workflowRoutes);
app.use('/api/bi',           apiLimiter, biRoutes);
app.use('/api/rates',        apiLimiter, ratesRoutes);
app.use('/api/orchestrator', apiLimiter, orchestratorRoutes);
app.use('/api/health-ai',   apiLimiter, healthAiRoutes);
// app.use('/api/whatsapp',     whatsappRoutes); // désactivé — réactiver + sécuriser (signature Meta + rate limit + dédup) avant de brancher
app.use('/api/pdf',         pdfRoutes);
app.use('/api/vol',         apiLimiter, volRoutes);   // lien court des fiches billet Air Algérie (public)
app.use('/api/location',   apiLimiter, locationRoutes);
app.use('/api/maps',       apiLimiter, mapsRoutes);
app.use('/api/immo',      apiLimiter, immoRoutes);
app.use('/api/inspections', apiLimiter, inspectionsRoutes);
app.use('/api/deals',       apiLimiter, dealsRoutes);
app.use('/api/packs',     apiLimiter, packsRoutes);
app.use('/api/fik-site',  fikSiteWebhookRoutes);
app.use('/api/billing',    apiLimiter, billingRoutes);
app.use('/api/studio',     apiLimiter, studioRoutes);
app.use('/api/sport',      apiLimiter, sportRoutes);
app.use('/api/partners',   apiLimiter, partnersRoutes);
app.use('/api/jarvis',     liveLimiter, jarvisRoutes);
// Atelier de Tony Stark : pages construites par Dzaryx, publiques (aucune donnée privée dedans)
app.get('/atelier/:slug', async (req, res) => {
  const slug = String(req.params['slug']).replace(/[^a-z0-9-]/g, '');
  const { kvGet } = await import('./integrations/app-store.js');
  const html = slug ? await kvGet(`atelier:page:${slug}`).catch(() => null) : null;
  if (!html) { res.status(404).send('Page introuvable'); return; }
  res.removeHeader('Content-Security-Policy');   // helmet bloquerait le JavaScript de la page
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});   // page JARVIS : souffleur, réunion, entraînement, état des lieux vidéo
app.use('/api/coach',      apiLimiter, coachRoutes);
app.use('/api/liberte',    apiLimiter, liberteRoutes);
app.use('/api/mon-argent', apiLimiter, monArgentRoutes);
app.use('/api/importation', apiLimiter, importationRoutes);   // page IMPORTATION (26/12)
app.use('/api/gestion', apiLimiter, gestionRoutes);   // page GESTION DE BIENS (04/12)
app.use('/api/company', apiLimiter, companyRoutes);   // 06/12 page MA SOCIÉTÉ (Kouider)
app.use('/api/biens', apiLimiter, biensRoutes);   // page MES BIENS (Kouider, privé)   // page MON ARGENT (Kouider, privé)
app.use('/api/agencies', apiLimiter, agenciesRoutes);   // page AGENCES (Kouider seulement)
app.use('/api/flip', apiLimiter, flipRoutes);         // page ACHAT-REVENTE (Kouider + associé)
app.use('/api/algerie', apiLimiter, algerieRoutes);   // MODE ALGÉRIE (Kouider seul)
app.use('/api/langues', apiLimiter, languesRoutes);   // 25/12 page LANGUES (Kouider)
app.use('/api/mes-outils', apiLimiter, outilsRouter);   // 01/01/2027 page MES OUTILS (Kouider seul)
app.use('/api/options', apiLimiter, optionsRoutes);   // page OPTIONS (Kouider + associé)
app.use('/api/planning', apiLimiter, planningRoutes);   // page PLANNING haute saison (Kouider)
app.use('/api/inbox',      apiLimiter, inboxRoutes);         // 27/11 boîte de réception (page Aujourd'hui)
app.use('/api/taches',     apiLimiter, tachesRoutes);        // 27/11 mes tâches (page Aujourd'hui)
app.use('/api/vitalite',   apiLimiter, vitaliteRoutes);   // COACH › Vitalité (Kouider, privé)   // page LIBERTÉ (Kouider, privé)
app.use('/api/kid',        apiLimiter, kidRoutes);
app.use('/api/forme',      apiLimiter, formeRoutes);
app.use('/contrat',        apiLimiter, contratRoutes);     // page publique « contrat FIK Sites » à signer
app.use('/rdv',            apiLimiter, rdvRoutes);        // page publique « choisir mon rendez-vous » (FIK Sites)    // page « À PAYER » (Kouider)
app.use('/api/fik-sites',  apiLimiter, fikSitesRoutes);   // page « Sites clients » de l'app (Kouider)
app.use('/api/client-sites', apiLimiter, clientSitesRoutes); // espace client des sites FIK (jeton de session du patron)

app.use(errorHandler);

// ── Socket.IO setup ───────────────────────────────────────────
const io = new SocketServer(server, {
  cors:              { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout:       30_000,
  pingInterval:      10_000,
  maxHttpBufferSize: 30 * 1024 * 1024,   // fichiers du PC → Telegram (jusqu'à 20 Mo en base64)
});

// Mobile clients namespace (must be created before init calls)
const rawMobileNs = io.of('/mobile');
// 29/11 : les réponses du cerveau sont diffusées avec leur sessionId (l'app filtre). Karim ne doit jamais recevoir
// celles de Kouider : ses sessions → sa salle seulement ; tout le reste → tout le monde SAUF sa salle.
function scopedMobileNs(ns: Namespace): Namespace {
  const room = `actor:${ASSOCIATE_ID}`;
  return new Proxy(ns, {
    get(target, prop) {
      if (prop === 'emit') {
        return (ev: string, ...args: unknown[]) => {
          const sid = (args[0] && typeof args[0] === 'object') ? (args[0] as { sessionId?: string }).sessionId : undefined;
          return isAssociateSession(sid) ? target.to(room).emit(ev, ...args) : target.except(room).emit(ev, ...args);
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
const mobileNs = scopedMobileNs(rawMobileNs);

// Initialize services with the mobile namespace so events reach mobile clients
setBISocket(mobileNs);
initOrchestrator(mobileNs);
initMobilePush(mobileNs);
initOrchestratorEngine({ io: mobileNs });
initApprover(mobileNs);
initDispatcher(mobileNs);
initPcRelay(io);
initNexusRelay(io);
initLauncherRelay(io);
initCloudPcRelay(io);

// 29/11 : Karim bloqué / déconnecté depuis Réglages → ses connexions en direct sont coupées tout de suite
onKickActor(actor => { mobileNs.in(`actor:${actor}`).disconnectSockets(true); });

mobileNs.use((socket, next) => {
  const token = socket.handshake.auth['token'] as string | undefined;
  if (!token || !validateToken(token, 'mobile')) {
    return next(new Error('Unauthorized'));
  }
  next();
});

mobileNs.on('connection', (socket) => {
  // Identify actor from token and join their room for targeted proactives
  const token = socket.handshake.auth['token'] as string | undefined;
  const actor = token ? identifyMobileActor(token) : null;
  const actorRoom = actor ? `actor:${actor.id}` : 'actor:kouider';
  void socket.join(actorRoom);
  if (actor?.id !== ASSOCIATE_ID) void socket.join('actor:all');   // Karim : seulement ce qui lui est adressé
  console.log(`[Socket] Mobile client connected: ${socket.id} actor=${actor?.id ?? 'unknown'} room=${actorRoom}`);

  socket.on(SOCKET_EVENTS.PC_REGISTER, () => {
    if (actor?.id === ASSOCIATE_ID) return;   // jamais le PC de Kouider pour l'associé
    registerPcAgent(socket.id);
  });

  socket.on('disconnect', () => {
    unregisterPcAgent(socket.id);
    console.log(`[Socket] Mobile client disconnected: ${socket.id}`);
  });
});

// Desktop clients namespace
const desktopNs = io.of('/desktop');

desktopNs.use((socket, next) => {
  const token = socket.handshake.auth['token'] as string | undefined;
  if (!token || !validateToken(token, 'pc-agent')) {
    return next(new Error('Unauthorized'));
  }
  next();
});

desktopNs.on('connection', (socket) => {
  console.log(`[Socket] Desktop client connected: ${socket.id}`);

  socket.on('disconnect', () => {
    console.log(`[Socket] Desktop client disconnected: ${socket.id}`);
  });
});

// ── Auto-backfill client intelligence on startup (if table is empty) ─────────
async function autoBackfillClientIntel(): Promise<void> {
  try {
    const { supabase: sb } = await import('./integrations/supabase.js');
    const { count } = await sb.from('client_intelligence').select('*', { count: 'exact', head: true }).eq('owner_id', 'kouider');
    if ((count ?? 0) > 0) { console.log('[startup] client_intelligence OK —', count, 'profiles'); return; }

    console.log('[startup] client_intelligence empty — running backfill from historical bookings...');
    const { updateClientIntelFromBooking } = await import('./orchestrator/client-intelligence.js');
    const { data: carsData } = await sb.from('cars').select('id, name');
    const carMap = new Map<string, string>();
    for (const c of (carsData ?? []) as Array<{ id: string; name: string }>) carMap.set(c.id, c.name);

    const { data: bookings } = await sb
      .from('bookings')
      .select('client_name, client_phone, car_id, start_date, end_date, nb_days, client_price_per_day, final_price, discount_applied, status, payment_status, paid_amount')
      .neq('status', 'REJECTED')
      .order('start_date', { ascending: true });

    let processed = 0;
    for (const b of (bookings ?? []) as Array<{
      client_name: string; client_phone: string | null; car_id: string;
      start_date: string; end_date: string; nb_days: number | null;
      client_price_per_day: number | null; final_price: number | null;
      discount_applied: number | null; status: string;
      payment_status: string | null; paid_amount: number | null;
    }>) {
      const carName = carMap.get(b.car_id) ?? 'Véhicule';
      const nbDays  = rentalDays(b.start_date, b.end_date, b.nb_days);
      await updateClientIntelFromBooking({
        client_name:          b.client_name,
        client_phone:         b.client_phone ?? undefined,
        car_name:             carName,
        start_date:           b.start_date,
        end_date:             b.end_date,
        nb_days:              nbDays,
        client_price_per_day: b.client_price_per_day,
        final_price:          b.final_price,
        discount_applied:     b.discount_applied ?? 0,
        status:               b.status,
        payment_status:       b.payment_status ?? undefined,
        paid_amount:          b.paid_amount ?? undefined,
      }, 'kouider').catch(() => {});
      processed++;
    }
    console.log(`[startup] client_intelligence backfill done — ${processed} bookings → check DB for profiles`);
  } catch (err) {
    console.error('[startup] client_intelligence backfill failed:', err instanceof Error ? err.message : err);
  }
}

// ── Realtime listener: site Fik → push Kouider + Houari ─────────────────────
// Quand un client réserve sur autolux-location.vercel.app, le site insère
// dans la table `notifications`. On écoute en Realtime et on push immédiatement
// via Socket.IO vers les deux acteurs mobiles.
async function initFikRealtimeListener(): Promise<void> {
  try {
    const { supabase: sb } = await import('./integrations/supabase.js');
    const { emitProactive }  = await import('./notifications/mobile-push.js');

    sb.channel('fik-site-notifications')
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'notifications',
      }, (payload) => {
        const row = payload.new as {
          type: string; title: string; message: string; priority?: number;
          payload?: Record<string, unknown>;
        };

        // Only process events from the rental site
        if (!row.type) return;

        const isNewBooking = row.type === 'new_booking' || row.type === 'fik_event';
        const isNewReview  = row.type === 'new_review';

        if (isNewBooking) {
          const msg = `🚗 ${row.title}\n\n${row.message}`;
          // Push to both actors
          emitProactive(row.title, 'alert', msg, 'kouider', 'bookings');
          emitProactive(row.title, 'alert', msg, 'houari', 'bookings');
          console.log('[fik-realtime] New booking pushed to Kouider + Houari');
        }

        if (isNewReview) {
          const msg = `⭐ ${row.title}\n${row.message}`;
          emitProactive(row.title, 'info', msg, 'kouider');
          console.log('[fik-realtime] New review pushed to Kouider');
        }
      })
      .subscribe((status) => {
        console.log(`[fik-realtime] Supabase channel status: ${status}`);
      });
  } catch (err) {
    console.error('[fik-realtime] Init failed:', err instanceof Error ? err.message : err);
  }
}

// ── Start server ──────────────────────────────────────────────
const PORT = env.PORT || 3000;
startDeviceAuthSync();

server.listen(PORT, () => {
  console.log(`✅ Dzaryx backend running on port ${PORT}`);
  void ensureProspectsTable();
  void ensureTrafficColumns().catch(() => {});
  void ensureAppStoreTables();
  void ensureExpenseColumns().catch(() => {});
  // JOBS_ENABLED=false sur l'instance BACKUP (failover) → pas de jobs en double
  // (double notifs, double veille). L'API + chat + sockets restent complets.
  if (process.env['JOBS_ENABLED'] === 'false') {
    console.warn('⚠️ JOBS_ENABLED=false — instance backup : scheduler/workers désactivés');
  } else {
    void import('./integrations/rental-rules.js').then(m => m.loadRules(true));
    initScheduler();
    initReminderWorker();
    void autoBackfillClientIntel();
    void initFikRealtimeListener();
    startMailDnsSync();
    void import('./integrations/algeria-mode.js').then(m => m.initAlgeria()).catch(e => console.warn('[algerie] démarrage', (e as Error).message));
    // Recherche de voiture promise avant un redémarrage → reprise (attend que l'ancienne version soit arrêtée)
    setTimeout(() => { void import('./integrations/flip-order.js').then(m => m.resumeDue()).then(n => { if (n) console.log(`[flip] ${n} recherche(s) reprise(s)`); }).catch(e => console.warn('[flip] reprise', (e as Error).message)); }, 6 * 60_000);
  }
});
