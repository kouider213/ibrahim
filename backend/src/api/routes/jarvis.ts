import express, { Router, type Request, type Response, type NextFunction } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { extractBearerToken, validateToken } from '../../auth/tokens.js';
import { env } from '../../config/env.js';
import { startLive, souffleurTurn, meetingChunk, sparringTurn, endLive, type LiveKind } from '../../integrations/jarvis-live.js';

// Page JARVIS de l'app (Souffleur, Réunion, Entraînement, Protocoles, État des lieux vidéo) + vidéos Telegram (tgcall).
const router = Router();

// Kouider seulement : app (jeton appareil) ou tgcall (jeton PC)
function requireOwner(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (token && validateToken(token, 'pc-agent')) {
    req.mobileActor = { id: 'kouider', displayName: env.OWNER_NAME, ownerKey: 'kouider', role: 'owner' };
    next(); return;
  }
  requireMobileAuth(req, res, () => {
    if (req.mobileActor?.ownerKey === 'houari') { res.status(403).json({ error: 'réservé à Kouider' }); return; }
    next();
  });
}
// 🎙️ VOIX JARVIS (02/11) : le son du discours CarPlay, généré en arrière-plan (Gemini TTS gratuit, voix grave et posée).
// Lien à usage court, imprévisible → public (le raccourci « Obtenir le contenu de l'URL » + « Lire le son » sans en-tête).
router.get('/voice/:id', async (req, res) => {
  const { jarvisVoice } = await import('../../integrations/jarvis4.js');
  const wav = await jarvisVoice(String(req.params['id']));
  if (!wav) { res.status(404).end(); return; }
  res.setHeader('Content-Type', 'audio/wav'); res.setHeader('Content-Disposition', 'inline; filename="jarvis.wav"'); res.end(wav);
});
// 📲 18/11 : lien sous une réponse Telegram « touche ici » → ouvre le raccourci « Dzaryx faire » (qui récupère l'action avec SON jeton).
// Public sans risque : la page ne fait que lancer un raccourci sur l'iPhone de celui qui touche ; la file reste protégée.
router.get('/go-iphone', (_req, res) => {
  const url = 'shortcuts://run-shortcut?name=' + encodeURIComponent('Dzaryx faire');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dzaryx</title>
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#0b0b0f;color:#fff;font:17px -apple-system,system-ui,sans-serif;text-align:center;padding:24px}
a{display:block;background:#7c5cff;color:#fff;text-decoration:none;font-weight:600;padding:18px 28px;border-radius:16px;font-size:19px}</style></head>
<body><div>📲 Lancement sur ton iPhone…</div><a href="${url}">Lancer « Dzaryx faire »</a><div style="opacity:.6;font-size:14px">Si rien ne s'ouvre, touche le bouton.</div>
<script>location.href=${JSON.stringify(url)}</script></body></html>`);
});
// 15/11 : bouton cliqué sous une décision (bot des notifs FIK → site → ici), jeton interne du site
router.post('/decisions-button', async (req, res) => {
  const tok = process.env['INTERNAL_API_TOKEN'];
  if (!tok || req.headers['x-internal-token'] !== tok) { res.status(401).json({ error: 'non autorisé' }); return; }
  const b = (req.body ?? {}) as { id?: string; n?: number };
  try { res.json(await import('../../integrations/conscience.js').then(m => m.chooseDecisionByButton(String(b.id ?? ''), Number(b.n) || 0))); } catch (e) { fail(res, e); }
});
// 26/11 BOT DE SECOURS : Kouider écrit au bot des notifs FIK (hébergé avec le site, indépendant du VPS) → site → ici.
// Réponse immédiate 202, puis le même cerveau que Telegram (/api/call/turn) et la réponse repart par le bot des notifs.
router.post('/backup-chat', async (req, res) => {
  const tok = process.env['INTERNAL_API_TOKEN'];
  if (!tok || req.headers['x-internal-token'] !== tok) { res.status(401).json({ error: 'non autorisé' }); return; }
  const text = String((req.body as { text?: string } | undefined)?.text ?? '').trim().slice(0, 2000);
  if (!text) { res.status(400).json({ error: 'texte vide' }); return; }
  res.status(202).json({ ok: true });
  void import('../../integrations/backup-bot.js').then(m => m.backupTurn(text)).catch(e => console.warn('[backup-bot]', e));
});
router.use(requireOwner);

const fail = (res: Response, e: unknown) => res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
const KINDS: LiveKind[] = ['souffleur', 'reunion', 'sparring'];

router.post('/live/start', async (req, res) => {
  const { kind, goal, lang, role } = req.body as { kind?: LiveKind; goal?: string; lang?: string; role?: string };
  if (!kind || !KINDS.includes(kind)) { res.status(400).json({ error: 'kind = souffleur | reunion | sparring' }); return; }
  try { res.json(await startLive(kind, { goal, lang, role })); } catch (e) { fail(res, e); }
});

router.post('/live/:id/audio', async (req, res) => {
  const { audio, mime = 'audio/webm', kind } = req.body as { audio?: string; mime?: string; kind?: LiveKind };
  if (!audio) { res.status(400).json({ error: 'audio requis' }); return; }
  const id = String(req.params['id']);
  try {
    res.json(kind === 'souffleur' ? await souffleurTurn(id, audio, mime)
      : kind === 'sparring' ? await sparringTurn(id, audio, mime)
      : await meetingChunk(id, audio, mime));
  } catch (e) { fail(res, e); }
});

router.post('/live/:id/end', async (req, res) => {
  try { res.json(await endLive(String(req.params['id']))); } catch (e) { fail(res, e); }
});

router.get('/meetings', async (_req, res) => {
  try {
    const { kvGet } = await import('../../integrations/app-store.js');
    res.json({ meetings: JSON.parse((await kvGet('meetings')) || '[]') });
  } catch (e) { fail(res, e); }
});

router.get('/protocols', async (_req, res) => {
  try { res.json({ protocols: await import('../../integrations/protocols.js').then(m => m.listProtocols()) }); } catch (e) { fail(res, e); }
});

// État des lieux vidéo : images déjà tirées de la vidéo (app : <video> + canvas ; Telegram : ffmpeg sur le VPS)
router.post('/inspection-frames', async (req, res) => {
  const { frames, caption = '' } = req.body as { frames?: Array<{ base64: string; mime?: string }>; caption?: string };
  if (!Array.isArray(frames) || !frames.length) { res.status(400).json({ error: 'frames requis' }); return; }
  try {
    const { inspectFromFrames } = await import('../../integrations/video-inspection.js');
    res.json(await inspectFromFrames(frames.slice(0, 16).map(f => ({ base64: f.base64.replace(/^data:[^,]+,/, ''), mime: f.mime ?? 'image/jpeg' })), String(caption)));
  } catch (e) { fail(res, e); }
});

// Vidéo quelconque (Telegram) → description + voix transcrite ; le cerveau décide ensuite (sport, code, état des lieux…)
router.post('/video-read', async (req, res) => {
  const { frames, caption = '', audio, audioMime } = req.body as { frames?: Array<{ base64: string; mime?: string }>; caption?: string; audio?: string; audioMime?: string };
  if (!Array.isArray(frames) || !frames.length) { res.status(400).json({ error: 'frames requis' }); return; }
  try {
    const { understandVideo } = await import('../../integrations/video-understand.js');
    res.json(await understandVideo(frames.slice(0, 16).map(f => ({ base64: f.base64.replace(/^data:[^,]+,/, ''), mime: f.mime ?? 'image/jpeg' })), String(caption),
      audio ? { base64: audio, mime: audioMime ?? 'audio/mpeg' } : undefined));
  } catch (e) { fail(res, e); }
});

// Traducteur de visite : un vocal → la phrase dans l'autre langue
router.post('/traduire', requireOwner, async (req, res) => {
  const { audio, text, lang } = req.body as { audio?: string; text?: string; lang?: string };
  if (!audio && !text) { res.status(400).json({ error: 'audio ou text requis' }); return; }
  try { const T = await import('../../integrations/seller-talk.js'); res.json(await T.translateTurn({ audio, text, lang: T.langOf(String(lang ?? '')) })); } catch (e) { fail(res, e); }
});

// Tour de la voiture chez le vendeur : photos ou images de la vidéo → défauts, coût, compteur
router.post('/car-tour', requireOwner, async (req, res) => {
  const { images, text } = req.body as { images?: Array<{ base64: string; mime?: string }>; text?: string };
  if (!images?.length) { res.status(400).json({ error: 'images requises' }); return; }
  try { res.json(await (await import('../../integrations/car-tour.js')).carTour({ images: images.slice(0, 10).map(f => ({ base64: f.base64, mime: f.mime ?? 'image/jpeg' })), text: String(text ?? '').slice(0, 600) })); } catch (e) { fail(res, e); }
});

// L'oreille mécano (20/12) : bruit de moteur envoyé sur Telegram → cause possible, coût, prix à proposer. handled=false → Telegram continue comme avant
router.post('/car-sound', requireOwner, async (req, res) => {
  const { audio, text, frames, auto } = req.body as { audio?: string; text?: string; frames?: Array<{ base64: string; mime?: string }>; auto?: boolean };
  if (!audio) { res.status(400).json({ error: 'audio requis' }); return; }
  try { res.json(await (await import('../../integrations/car-sound.js')).carSound({ audio, text: String(text ?? '').slice(0, 600), auto: auto === true, frames: (frames ?? []).slice(0, 6).map(f => ({ base64: f.base64, mime: f.mime ?? 'image/jpeg' })) })); } catch (e) { fail(res, e); }
});

// HUD Iron Man : une image de la caméra → étiquettes posées sur l'image
router.post('/hud', async (req, res) => {
  const { image, mime } = req.body as { image?: string; mime?: string };
  if (!image) { res.status(400).json({ error: 'image requise' }); return; }
  try { res.json(await import('../../integrations/hud.js').then(m => m.hudFrame(image.replace(/^data:[^,]+,/, ''), mime ?? 'image/jpeg'))); } catch (e) { fail(res, e); }
});

// Escouade d'agents : lancer + suivre en direct
router.post('/squad', async (req, res) => {
  const goal = String((req.body as { goal?: string }).goal ?? '').trim();
  if (!goal) { res.status(400).json({ error: 'objectif requis' }); return; }
  try { res.json(await import('../../integrations/squad.js').then(m => m.startSquad(goal))); } catch (e) { fail(res, e); }
});
router.get('/squad', async (req, res) => {
  try { res.json({ squad: await import('../../integrations/squad.js').then(m => m.getSquad(String(req.query['id'] ?? '') || undefined)) }); } catch (e) { fail(res, e); }
});

// ROUTE : dashcam intelligente (panneaux, vitesse, dangers, plaques, boîte noire)
router.post('/road', async (req, res) => {
  const b = req.body as { image?: string; lat?: number; lng?: number; kmh?: number };
  try { res.json(await import('../../integrations/road.js').then(m => m.roadFrame({ image: String(b.image ?? ''), ...(typeof b.lat === 'number' ? { lat: b.lat, lng: b.lng } : {}), ...(typeof b.kmh === 'number' ? { kmh: b.kmh } : {}) }))); } catch (e) { fail(res, e); }
});

// Copilote mains libres : une phrase au volant → réponse dite ; fil des nouveaux messages WhatsApp à lire
router.post('/copilot/audio', async (req, res) => {
  const { audio, mime = 'audio/webm', wake } = req.body as { audio?: string; mime?: string; wake?: boolean };
  if (!audio) { res.status(400).json({ error: 'audio requis' }); return; }
  try { res.json(await import('../../integrations/copilot.js').then(m => m.copilotTurn(audio, mime, !!wake))); } catch (e) { fail(res, e); }
});
router.get('/copilot/feed', async (req, res) => {
  try { res.json({ items: await import('../../integrations/copilot.js').then(m => m.copilotFeed(String(req.query['since'] ?? ''))) }); } catch (e) { fail(res, e); }
});
router.post('/copilot/speak', async (req, res) => {
  const text = String((req.body as { text?: string }).text ?? '').trim();
  if (!text) { res.status(400).json({ error: 'texte requis' }); return; }
  try { res.json(await import('../../integrations/copilot.js').then(m => m.copilotSpeak(text))); } catch (e) { fail(res, e); }
});

// Jarvis santé : le Raccourci iPhone envoie les données de Santé / Apple Watch
router.post('/health', express.text({ type: 'text/*', limit: '1mb' }), async (req, res) => {
  const body = typeof req.body === 'string' ? { data: req.body } : (req.body ?? {}) as Record<string, unknown>;   // corps en texte simple accepté
  try { res.json(await import('../../integrations/jarvis-hub.js').then(m => m.receiveHealth(body))); } catch (e) { fail(res, e); }
});
// 😴 Sommeil sans montre : raccourci « Dzaryx Sommeil » (chargeur branché / débranché, appli ouverte, ou bouton) → coucher / réveil
router.post('/sleep', express.text({ type: 'text/*', limit: '10kb' }), async (req, res) => {
  const b = typeof req.body === 'string' ? { kind: req.body } : (req.body ?? {}) as Record<string, unknown>;
  try { res.json(await import('../../integrations/sleep-phone.js').then(m => m.phoneSleepMark(String(b['kind'] ?? 'auto')))); } catch (e) { fail(res, e); }
});
// Montre : automatisations Raccourcis « Entraînement Apple Watch » commence / se termine (+ relevé de pouls ponctuel)
router.post('/workout', express.text({ type: 'text/*', limit: '1mb' }), async (req, res) => {
  const body = typeof req.body === 'string' ? { data: req.body } : (req.body ?? {}) as Record<string, unknown>;
  try { res.json(await import('../../integrations/workout-live.js').then(m => m.receiveWorkout(body))); } catch (e) { fail(res, e); }
});
// COACH DE VIE+ : identités, votes, intentions, décisions, couple, eau, prières (page COACH › Ma vie)
router.get('/life', async (_req, res) => {
  try { res.json(await import('../../integrations/life-plus.js').then(m => m.lifeOverview())); } catch (e) { fail(res, e); }
});
router.post('/life/action', async (req, res) => {
  try {
    const m = await import('../../integrations/life-plus.js');
    const message = await m.lifeTool((req.body ?? {}) as Record<string, unknown>);
    res.json({ message, overview: await m.lifeOverview() });
  } catch (e) { fail(res, e); }
});
// NOUVEL HOMME 2027 (30/12) : page COACH › 2027 et carte FORME
router.get('/bord', async (req, res) => { try { const p = String(req.query['p']); res.json(await (await import('../../integrations/bord.js')).bord(p === 'jour' || p === 'mois' ? p : 'semaine')); } catch (e) { fail(res, e); } });
router.get('/memoire', async (_req, res) => { try { res.json(await (await import('../../integrations/memoire-page.js')).memoryView()); } catch (e) { fail(res, e); } });
router.post('/memoire', async (req, res) => { try { const m = await import('../../integrations/memoire-page.js'), message = await m.memoryAct((req.body ?? {}) as Record<string, unknown>); res.json({ message, view: await m.memoryView() }); } catch (e) { fail(res, e); } });
router.get('/prime', async (req, res) => { try { res.json(await import('../../integrations/prime.js').then(m => m.primeView(req.query['fresh'] === '1'))); } catch (e) { fail(res, e); } });
router.post('/prime', async (req, res) => {
  try {
    const m = await import('../../integrations/prime.js'), b = (req.body ?? {}) as { detail?: string; on?: boolean; depart?: string; back?: string | null; sure?: boolean; faux?: string };
    if (b.faux) { await (await import('../../integrations/appris.js')).wrongFact(String(b.faux)); res.json({ message: 'Noté, je ne le dirai plus.', view: await m.primeView(true) }); return; }
    const message = b.depart ? await m.setDepart(b.depart, b.back, b.sure !== false) : b.detail ? (await m.detailDone(b.detail, b.on !== false), '') : '';
    res.json({ message, view: await m.primeView(true) });
  } catch (e) { fail(res, e); }
});
// GRAND COACH : texte du jour, 3 actions, défi, piliers + toutes ses options (page COACH › Grand Coach)
router.get('/coach', async (_req, res) => {
  try { res.json(await import('../../integrations/grand-coach.js').then(m => m.grandCoachOverview())); } catch (e) { fail(res, e); }
});
router.post('/coach/action', async (req, res) => {
  try {
    const m = await import('../../integrations/grand-coach.js');
    const message = await m.grandCoachTool((req.body ?? {}) as Record<string, unknown>);
    res.json({ message, overview: await m.grandCoachOverview() });
  } catch (e) { fail(res, e); }
});
router.get('/health', async (_req, res) => {
  try { res.json({ text: [await import('../../integrations/jarvis-hub.js').then(m => m.healthText(14)), await import('../../integrations/workout-live.js').then(m => m.workoutsText(7)).catch(() => '')].filter(Boolean).join('\n\n') }); } catch (e) { fail(res, e); }
});
// « Dis Siri, Dzaryx » : le Raccourci envoie la phrase dictée → phrase à dire + action iPhone (lien à ouvrir)
router.post('/siri', express.text({ type: 'text/*', limit: '1mb' }), async (req, res) => {
  // Corps tolérant (Raccourcis) : JSON {text}, autre nom de champ, ou texte simple
  const b = req.body as unknown;
  const obj = b && typeof b === 'object' ? b as Record<string, unknown> : {};
  const pick = (v: unknown): string => typeof v === 'string' ? v : Array.isArray(v) ? v.map(pick).join(' ') : v && typeof v === 'object' ? pick((v as Record<string, unknown>)['text'] ?? Object.values(v as object)[0]) : '';
  const text = (typeof b === 'string' ? b : pick(obj['text'] ?? obj['Texte dicté'] ?? Object.values(obj).find(v => typeof v === 'string' && v.trim()))).trim();
  if (!text) {
    // Diagnostic dit à voix haute : ce que le Raccourci a réellement envoyé (jamais la clé)
    const keys = Object.keys(obj);
    const what = typeof b === 'string' ? 'un texte vide' : keys.length ? `les champs ${keys.join(', ')}, mais vides` : `rien (type ${String(req.headers['content-type'] ?? 'inconnu').split(';')[0]})`;
    // Silence pendant une conversation suivie = il a fini : on s'arrête sans bruit (listen absent → la boucle se termine)
    if (typeof b !== 'string' && keys.length) { res.json({ say: 'Je reste là.' }); return; }
    res.json({ say: `Je n'ai pas reçu ta phrase. Le raccourci m'a envoyé ${what}. Vérifie que la dictée t'a bien entendu.` });
    return;
  }
  try {
    // 29/11 : même raccourci sur l'Apple Watch → réponses courtes, pas de lien ni d'action iPhone (la montre ne peut pas les lancer)
    const ua = String(req.headers['user-agent'] ?? '');
    const watch = await import('../../integrations/watch-fast.js').then(m => m.fromWatch(obj, ua, req.query as Record<string, unknown>));
    console.log(`[siri] ${watch ? 'montre' : 'iphone'} · ua=${ua.slice(0, 80)}`);
    const out0 = await import('../../integrations/turn-channel.js').then(tc => tc.runInChannel('siri', () => import('../../integrations/jarvis-hub.js').then(m => m.siriTurn(text, { watch }))));
    if (watch) { const { url: _u, ...rest } = out0; res.json(rest); return; }
    const out = out0;
    // 📲 17/11 : actions iPhone en attente → le raccourci « Dzaryx » lance « Dzaryx Faire »
    const n = await import('../../integrations/iphone-actions.js').then(m => m.pendingPhoneCount()).catch(() => 0);
    // 18/11 : action iPhone envoyée = commande finie → pas de « listen » (sinon « jarvis » se relance et redemande)
    if (n) { const { listen: _l, ...rest } = out; res.json({ ...rest, act: '1' }); return; }
    res.json(out);
  } catch (e) { fail(res, e); }
});
// 📲 Raccourci « Dzaryx Faire » : récupère (et vide) les actions iPhone en file — alarme, minuteur, Ne pas déranger…
router.get('/phone-do', async (_req, res) => {
  try { const items = await import('../../integrations/iphone-actions.js').then(m => m.popPhoneActions()); res.json({ count: items.length, items }); } catch (e) { fail(res, e); }
});
// 👀 18/11 : à la fin de « Dzaryx faire », l'iPhone envoie son état (alarmes, batterie, photos…) → outil iphone action=status
router.post('/phone-state', express.text({ type: 'text/*', limit: '64kb' }), async (req, res) => {
  try { res.json({ ok: true, fields: await import('../../integrations/iphone-actions.js').then(m => m.savePhoneState(req.body)) }); } catch (e) { fail(res, e); }
});
// Salle de commande (TV / PC), machine à voir le futur, briefing 3D de la Carte live
router.get('/command-center', async (_req, res) => {
  try { res.json(await import('../../integrations/jarvis-hub.js').then(m => m.commandCenter())); } catch (e) { fail(res, e); }
});
router.get('/future', async (_req, res) => {
  try { res.json(await import('../../integrations/jarvis-hub.js').then(m => m.futureBase())); } catch (e) { fail(res, e); }
});
router.get('/briefing', async (_req, res) => {
  try { res.json(await import('../../integrations/jarvis-hub.js').then(m => m.briefing3d())); } catch (e) { fail(res, e); }
});
// Jarvis 4 : automatisations iPhone (CarPlay, chargeur, décisions), widget Scriptable, crise, écran
router.post('/event', express.text({ type: 'text/*', limit: '256kb' }), async (req, res) => {
  const b = (typeof req.body === 'string' ? { type: req.body } : req.body ?? {}) as Record<string, unknown>;
  const type = String(b['type'] ?? req.query['type'] ?? '').trim().toLowerCase();
  if (!type) { res.status(400).json({ error: 'type requis (carplay_on, carplay_off, charger, decisions, decide)' }); return; }
  try { res.json(await import('../../integrations/jarvis4.js').then(m => m.iphoneEvent(type, b))); } catch (e) { fail(res, e); }
});
router.get('/widget', async (_req, res) => {
  try { res.json(await import('../../integrations/jarvis4.js').then(m => m.widgetData())); } catch (e) { fail(res, e); }
});
// 🏠 06/12 Widget d'accueil (Scriptable, grand) : infos + vente snus / résa / cash / tâche
router.get('/home-widget', async (_req, res) => {
  try { res.json(await import('../../integrations/home-widget.js').then(m => m.homeWidgetData())); } catch (e) { fail(res, e); }
});
router.get('/home-now', async (_req, res) => {
  try { res.json(await import('../../integrations/home-widget.js').then(m => m.homeNow())); } catch (e) { fail(res, e); }
});
router.post('/home-widget/act', async (req, res) => {
  try { res.json(await import('../../integrations/home-widget.js').then(m => m.homeWidgetAct((req.body ?? {}) as Record<string, unknown>))); }
  catch (e) { res.status(200).json({ error: (e as Error).message || 'Erreur' }); }
});
router.get('/home-widget/script', async (_req, res) => {
  const { HOME_WIDGET_RENDER } = await import('../../integrations/home-widget-script.js');
  res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(HOME_WIDGET_RENDER);
});
router.get('/car-widget', async (_req, res) => {
  try { res.json(await import('../../integrations/jarvis4.js').then(m => m.carWidgetData())); } catch (e) { fail(res, e); }
});
router.get('/car-widget/script', async (_req, res) => {
  const { CAR_WIDGET_RENDER } = await import('../../integrations/car-widget-script.js');
  res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(CAR_WIDGET_RENDER);
});
router.get('/car-widget/photo', async (req, res) => {
  try {
    const jpg = await import('../../integrations/jarvis4.js').then(m => m.carWidgetPhoto(String(req.query['shape'] ?? '')));
    if (!jpg) { res.status(404).json({ error: 'pas de photo' }); return; }
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'private, max-age=604800'); res.end(jpg);
  } catch (e) { fail(res, e); }
});
router.get('/decisions', async (_req, res) => {
  try { res.json({ decisions: await import('../../integrations/conscience.js').then(m => m.pendingDecisions()) }); } catch (e) { fail(res, e); }
});
router.post('/decisions/:id', async (req, res) => {
  try { res.json({ text: await import('../../integrations/conscience.js').then(m => m.chooseDecision(String(req.params['id']), Number((req.body as { choice?: number }).choice) || 1)) }); } catch (e) { fail(res, e); }
});
router.get('/crisis', async (_req, res) => {
  try { const { kvGet } = await import('../../integrations/app-store.js'); res.json({ crisis: JSON.parse((await kvGet('crisis')) || 'null') }); } catch (e) { fail(res, e); }
});
router.get('/screen', async (_req, res) => {
  try { const { kvGet } = await import('../../integrations/app-store.js'); res.json({ screen: JSON.parse((await kvGet('screen:now')) || 'null') }); } catch (e) { fail(res, e); }
});
router.get('/fortune', async (_req, res) => {
  try { res.json(await import('../../integrations/brain-plus.js').then(m => m.fortune())); } catch (e) { fail(res, e); }
});

export default router;
