import { stripCtx } from '../../integrations/strip-ctx.js';
import { parseReplyTo, replyNote, replyRoutes, type ReplyRoutes } from '../../integrations/reply-to.js';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { extractBearerToken, validateToken } from '../../auth/tokens.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { answerCall, declineCall, getPendingCall, callOwner, markCallUnheard, stripSelfIntro, type CallActor } from '../../notifications/voice-call.js';
import { saveConversationTurn, stripToolTrace } from '../../integrations/supabase.js';
import { processMessage } from '../../conversation/orchestrator.js';
import { synthesizeVoice } from '../../notifications/dispatcher.js';
import { DEFAULT_MEMBER, type OrgMember } from '../../orchestrator/org-resolver.js';
import { env } from '../../config/env.js';
import { DZ_IDENTITY_RULE } from '../../config/constants.js';
import { ORAN_DARIJA_GUIDE, ORAN_KNOWLEDGE } from '../../config/oran-knowledge.js';
import { executeTool } from '../../integrations/tool-executor.js';
import { Dzaryx_TOOLS } from '../../integrations/tools.js';
import { dbAnswers, kvGet, kvSet } from '../../integrations/app-store.js';
import { summarizeCall, recentCallsText, type CallLine } from '../../notifications/call-memory.js';
import { kouiderDossierText, familyText } from '../../integrations/kouider-dossier.js';
import { isPrivate } from '../../integrations/privacy.js';
import { recordTgcallHeartbeat, recordTgcallErrors } from '../../notifications/tgcall-watch.js';
import { takeCallInbox, addToCallInbox, removeFromCallInbox } from '../../notifications/auto-call.js';
import { clientWhatsappLink } from '../../notifications/client-care.js';
import { quickBooking, quickPayment, quickQuote, quickAgenda, quickModifyBooking, quickEmailReply, quickContract } from '../../integrations/call-quick.js';
import { takeTelegramBatch, queueTelegramMessage } from '../../notifications/tg-outbox.js';
import { pickGeminiLiveModel } from '../../integrations/live-model.js';
import { getDnd, setMissedCallDnd, dndOnKouiderMessage } from '../../notifications/dnd.js';
import { noteKouiderActivity } from '../../integrations/morning-routine.js';
import { storeLocation, getLocation } from '../../integrations/location.js';
import { pcCommand, pcStatus, pcWake, pcScreenToTelegram, pcLookJpeg } from '../../integrations/nexus-remote.js';

/** Texte pour Telegram : titres « ## » → gras ; photos « ![x](url) » et lignes « 📹 url » → vraies images envoyées après le texte. */
function telegramMedia(text: string): { text: string; images: Array<{ url: string; title: string }> } {
  const images: Array<{ url: string; title: string }> = [];
  let t = text.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_m, alt: string, url: string) => { images.push({ url, title: alt }); return ''; });
  t = t.replace(/^.*📹\s*(https?:\/\/\S+).*$/gm, (_m, url: string) => { images.push({ url, title: '' }); return ''; });
  t = t.replace(/^#{1,6}\s+(.+)$/gm, '**$1**').replace(/\n{3,}/g, '\n\n').trim();
  return { text: t || '📎', images };
}

const router = Router();

// Nexus (jeton de l'agent PC) parle au nom de Kouider : voix temps réel du PC (nexus/modules/realtime_voice.py)
function requireCallerAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (token && validateToken(token, 'pc-agent')) {
    req.mobileActor = { id: 'kouider', displayName: env.OWNER_NAME, ownerKey: 'kouider', role: 'owner' };
    next(); return;
  }
  requireMobileAuth(req, res, next);
}

// Même règle que /api/chat : jeton partagé → l'acteur vient de l'app (Houari connecté dans le simulateur).
function callActor(req: Request): CallActor {
  if (req.mobileActor?.ownerKey === 'houari') return 'houari';
  const fromApp = (req.body as { actor?: string } | undefined)?.actor ?? req.query['actor'];
  return fromApp === 'houari' ? 'houari' : 'kouider';
}

// POST /api/call/pending — appel de Dzaryx en train de sonner ? (POST : jamais servi par le cache hors-ligne de l'app)
// TA VOIX : tgcall envoie ses derniers vocaux (les siens) ; lien public à jeton aléatoire pour les audios générés
router.post('/voice-sample', requireCallerAuth, async (req, res) => {
  if (callActor(req) !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const { audio, seconds } = req.body as { audio?: string; seconds?: number };
  const r = await import('../../integrations/my-voice.js').then(m => m.saveVoiceSample(String(audio ?? ''), Number(seconds) || 0)).catch(e => String(e));
  res.json({ ok: true, r });
});
// L'ŒIL : image de la caméra d'un appel vidéo (tgcall, ~toutes les 8 s) → mémoire visuelle + phrase spontanée éventuelle
router.post('/eye', requireCallerAuth, async (req, res) => {
  if (callActor(req) !== 'kouider') { res.json({}); return; }
  const r = await import('../../integrations/eye.js').then(m => m.eyeFrame(String((req.body as { image?: string }).image ?? ''))).catch(e => { console.warn('[eye]', e instanceof Error ? e.message : e); return {}; });
  res.json(r);
});
// 30/11 PUBS AVEC SA VOIX : texte → mp3 avec la voix clonée de Kouider (voix off des pubs vidéo, plus naturelle que la voix
// Edge). Kouider seulement (jeton PC du VPS ou son appareil) ; ~0,1 € / 1 000 caractères chez fal (MiniMax).
router.post('/my-voice-tts', requireCallerAuth, async (req, res) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const { text, lang, emotion, speed } = (req.body ?? {}) as { text?: string; lang?: string; emotion?: 'auto' | 'happy' | 'neutral'; speed?: number };
  const t = String(text ?? '').trim();
  if (!t || t.length > 1500) { res.status(400).json({ error: 'texte vide ou trop long (1 500 max)' }); return; }
  try {
    const buf = await import('../../integrations/my-voice.js').then(m => m.speakAsKouider(t, lang, { emotion, speed: typeof speed === 'number' && speed >= 0.8 && speed <= 1.3 ? speed : undefined }));
    res.json({ b64: buf.toString('base64') });
  } catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); }
});
// 30/11 : pub motion design finie (ou ratée) sur le VPS (pubmg/make.py, jeton PC) → Telegram + boutons publier
router.post('/pub-mg-done', requireCallerAuth, async (req, res) => {
  if (req.mobileActor?.id !== 'kouider') { res.status(403).json({ error: 'refusé' }); return; }
  try { await import('../../marketing/pub-mg.js').then(m => m.pubMgDone(req.body ?? {})); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); }
});
router.get('/media/:t.:ext', async (req, res) => {
  const f = await import('../../integrations/my-voice.js').then(m => m.mediaFile(String(req.params['t']))).catch(() => null);
  if (!f) { res.status(404).end(); return; }
  res.setHeader('Content-Type', f.mime); res.setHeader('Cache-Control', 'no-store'); res.send(f.buf);
});
router.get('/voice-file/:t.mp3', async (req, res) => {
  const buf = await import('../../integrations/my-voice.js').then(m => m.voiceFile(String(req.params['t']))).catch(() => null);
  if (!buf) { res.status(404).end(); return; }
  res.setHeader('Content-Type', 'audio/mpeg'); res.setHeader('Cache-Control', 'no-store'); res.send(buf);
});

router.post('/pending', requireMobileAuth, async (req, res) => {
  const call = await getPendingCall(callActor(req));
  // 20/12 : l'app (écran d'appel) interroge aussi cette adresse → en s'ouvrant, elle vidait les messages destinés à Telegram.
  // Seul le service Telegram (tg:true) les prend, et il confirme le lot reçu (got) au tour suivant ; sinon il est redonné.
  const body = (req.body ?? {}) as { tg?: boolean; got?: string };
  const { batch, messages } = body.tg ? await takeTelegramBatch(callActor(req), body.got).catch(() => ({ batch: null, messages: [] })) : { batch: null, messages: [] };
  res.json({ call: call ? { id: call.id, reason: call.reason, createdAt: call.createdAt } : null, messages, batch });
});

// POST /api/call/heartbeat { connected } — battement du service d'appels Telegram (VPS), toutes les minutes
router.post('/heartbeat', requireMobileAuth, async (req, res) => {
  const body = req.body as { connected?: boolean; errors?: unknown; inCall?: boolean };
  if (body.inCall === false) await kvSet(TG_LIVE_KEY, '', 1).catch(() => {});
  // 20/12 : Telegram a parlé 11 h au serveur de secours sans alerte → on note QUI reçoit (connections-watch prévient)
  await kvSet('tgcall:host', process.env['RAILWAY_ENVIRONMENT'] ? 'railway' : 'secours', 1800).catch(() => {});
  await recordTgcallHeartbeat(body.connected !== false)
    .catch(err => console.error('[call] heartbeat:', err instanceof Error ? err.message : err));
  if (Array.isArray(body.errors)) {
    await recordTgcallErrors(body.errors.map(String))
      .catch(err => console.error('[call] erreurs tgcall:', err instanceof Error ? err.message : err));
  }
  res.json({ ok: true });
});

// Appel Telegram en cours (tgcall) → l'app de l'iPhone lâche son micro, sinon Telegram n'envoie que du silence
// (« volume max 0 » : 4 appels muets le 23/10). Effacé à la fin de l'appel, et au plus tard au battement suivant.
const TG_LIVE_KEY = 'tgcall:live';

// POST /api/call/tg-live { live } — tgcall : début / fin d'un appel Telegram
router.post('/tg-live', requireMobileAuth, async (req, res) => {
  const live = !!(req.body as { live?: boolean }).live;
  await kvSet(TG_LIVE_KEY, live ? String(Date.now()) : '', live ? 15 * 60 : 1).catch(() => {});
  res.json({ ok: true });
});

// POST /api/call/health-event { kind } — tgcall : un appel réussi / muet / manqué / basculé sur Claude (bilan du matin)
router.post('/health-event', requireMobileAuth, async (req, res) => {
  const kind = String((req.body as { kind?: string }).kind ?? '');
  if (!['ok', 'muet', 'manque', 'bascule'].includes(kind)) { res.status(400).json({ error: 'kind' }); return; }
  const { recordCallHealth } = await import('../../integrations/self-test.js');
  await recordCallHealth(kind as 'ok').catch(() => {});
  if (kind === 'ok') await import('../../notifications/auto-call.js').then(m => m.noteCallOutcome('answered')).catch(() => {});   // apprentissage des refus
  res.json({ ok: true });
});

// POST /api/call/tg-live-state — l'app (micro ouvert) : un appel Telegram est-il en cours ?
router.post('/tg-live-state', requireMobileAuth, async (_req, res) => {
  res.json({ live: !!(await kvGet(TG_LIVE_KEY).catch(() => null)) });
});

// POST /api/call/answer { callId? } — décrocher (ou lancer l'appel) → phrase d'accueil + audio
router.post('/answer', requireMobileAuth, async (req, res) => {
  try {
    const { callId, noAudio } = req.body as { callId?: string; noAudio?: boolean };
    const who = callActor(req);
    // 11/12 : il a appelé à 05h16 sans dire de phrase → pas compté « réveillé » → relance « lève-toi » à 05h30.
    // Décrocher ou appeler = il est réveillé.
    if (who === 'kouider') void import('../../integrations/morning-routine.js').then(m => m.noteKouiderActivity()).catch(() => null);
    // C'est Kouider qui appelle (rien ne sonnait) → il entend d'abord ce qui l'attendait
    const pending = await getPendingCall(who);
    const ringing = !!pending && (!callId || pending.id === callId);
    const waiting = !ringing && who === 'kouider' ? await takeCallInbox().catch(() => []) : [];
    res.json(await answerCall(who, callId, !!noAudio, waiting));
  } catch (err) {
    console.error('[call] answer:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'answer failed' });
  }
});

// POST /api/call/decline { callId? } — refuser / appel manqué
router.post('/decline', requireMobileAuth, async (req, res) => {
  const { callId } = req.body as { callId?: string };
  await declineCall(callActor(req), callId);
  // Il refuse l'appel dans l'app → « ne pas déranger » 1 h (Kouider 20/10 : plus d'appel insistant ; 24/10 : pas toute la matinée)
  if (callActor(req) === 'kouider') await setMissedCallDnd('appel refusé').catch(() => {});
  res.json({ ok: true });
});

// POST /api/call/test — fait sonner l'app (test de bout en bout)
router.post('/test', requireMobileAuth, async (req, res) => {
  const { id } = await callOwner('Ceci est un appel de test. Tu m\'entends bien ?', callActor(req), { force: true });
  res.json({ ok: true, id });
});

// POST /api/call/retry { reason } — appel manqué sur Telegram : 2e essai (tgcall, 10 min après)
router.post('/retry', requireMobileAuth, async (req, res) => {
  const reason = String((req.body as { reason?: string }).reason ?? '').trim();
  if (!reason) { res.status(400).json({ error: 'reason required' }); return; }
  const { quietUntil, addToCallInbox } = await import('../../notifications/auto-call.js');
  if (callActor(req) === 'kouider' && (await quietUntil() || await getDnd())) {   // « pas dispo » : pas de 2e essai, gardé pour plus tard
    await addToCallInbox(reason).catch(() => {});
    res.json({ ok: true, held: true }); return;
  }
  await removeFromCallInbox(reason).catch(() => {});   // dit dans ce 2e essai
  const { id } = await callOwner(`Je te rappelle, tu n'avais pas décroché. ${reason}`, callActor(req));
  res.json({ ok: true, id });
});

// POST /api/call/merge { callId?, keep? } — un appel devait partir alors qu'on est DÉJÀ en ligne (tgcall) : on ne recompose pas,
// le motif est rendu pour être dit dans l'appel en cours (« ah attends, j'ai aussi une autre info »). keep = pas pu le dire
// (quelqu'un d'autre au téléphone…) → gardé pour son prochain appel.
router.post('/merge', requireMobileAuth, async (req, res) => {
  const { callId, keep } = req.body as { callId?: string; keep?: string };
  const who = callActor(req);
  if (keep) { if (who === 'kouider') await addToCallInbox(String(keep).slice(0, 600)).catch(() => {}); res.json({ ok: true }); return; }
  const pending = await getPendingCall(who);
  if (!pending || (callId && pending.id !== callId)) { res.json({ reason: null }); return; }
  await declineCall(who, pending.id);
  await removeFromCallInbox(pending.reason).catch(() => {});
  saveConversationTurn(`voice_${who}`, 'assistant', `(Info dite pendant l'appel en cours) ${pending.reason}`, { call: true, call_id: pending.id })
    .catch(() => {});
  res.json({ reason: pending.reason });
});

// POST /api/call/missed { reason, why? } — appel de Dzaryx pas décroché : l'info est gardée pour le prochain appel de Kouider.
// Pas décroché / refusé → « ne pas déranger » 1 h : ni 2e essai, ni appel programmé, ni message (hold:true), puis récap.
// why='muet' = il a décroché mais le son ne passait pas (problème technique) → pas de silence, 2e essai normal.
router.post('/missed', requireMobileAuth, async (req, res) => {
  const { reason: r, why } = req.body as { reason?: string; why?: string };
  const reason = stripSelfIntro(String(r ?? '').trim());
  const kouider = callActor(req) === 'kouider';
  if (reason && kouider) await addToCallInbox(reason.slice(0, 600)).catch(() => {});
  if (reason && kouider) await import('../../notifications/auto-call.js').then(m => m.noteWritten(reason.slice(0, 600))).catch(() => {});
  // Il n'a rien entendu : l'accueil enregistré dans l'historique ne doit pas passer pour une réplique dite (fuite hors-sujet 06/11)
  if (reason) await markCallUnheard(callActor(req), reason).catch(() => false);
  const hold = kouider && why !== 'muet';
  if (hold) await setMissedCallDnd('appel pas décroché').catch(() => {});
  if (hold) await import('../../notifications/auto-call.js').then(m => m.noteCallOutcome('declined')).catch(() => {});   // 3 refus de suite pour un même type d'appel → écrit au lieu d'appeler
  res.json({ ok: true, hold });
});

// POST /api/call/location { lat, lng } — position GPS partagée sur Telegram (position en direct → mises à jour)
router.post('/location', requireCallerAuth, async (req, res) => {
  const { lat, lng, t, acc } = req.body as { lat?: number; lng?: number; t?: number; acc?: number };
  if (typeof lat !== 'number' || typeof lng !== 'number') { res.status(400).json({ error: 'lat/lng' }); return; }
  try {
    const who = callActor(req);
    const prev = await getLocation(who).catch(() => null);
    // la position en direct arrive toutes les quelques secondes : pas de géocodage si on a peu bougé
    const near = prev && Math.abs(prev.lat - lat) < 0.02 && Math.abs(prev.lng - lng) < 0.02;
    if (near) {
      const { redis } = await import('../../queue/queue.js');
      await redis.setex(`location:${who}`, 86_400, JSON.stringify({ ...prev, lat, lng, updated_at: new Date().toISOString() }));
    } else await storeLocation(who, lat, lng);
    if (who === 'kouider') void import('../../integrations/presence.js').then(m => m.onLocationUpdate()).catch(() => {});   // assistant GPS
    if (who === 'kouider') void import('../../integrations/speed-cameras.js').then(m => m.onRadarPoint(lat, lng, typeof t === 'number' ? t : undefined, typeof acc === 'number' ? acc : undefined)).catch(() => {});   // radars devant lui
    if (who === 'kouider') void import('../../integrations/gps-life.js').then(m => m.onLocationPoint(lat, lng)).catch(() => {});   // ange gardien, parking, mode Oran…
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/call/turn { message, textOnly? } — un tour de parole pendant un vrai appel (Telegram) :
// réponse SYNCHRONE de Dzaryx (texte + audio mp3), même session que la voix de l'app.
const PHOTO_TG = '[Photo envoyée par écrit sur Telegram';

/** 05/11 : plusieurs photos envoyées d'un coup (album Telegram) → UNE image numérotée 1…N pour le cerveau (une seule réponse). */
async function photoCollage(imgs: Array<{ b64: string }>): Promise<string> {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const FONT = await import('../../integrations/canvas-fonts.js').then(m => m.canvasFont());
  const n = Math.min(imgs.length, 10), cols = n <= 2 ? n : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), W = 560, H = 750, gap = 8;
  const c = createCanvas(cols * W + (cols - 1) * gap, rows * H + (rows - 1) * gap); const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < n; i++) {
    const im = await loadImage(Buffer.from(imgs[i]!.b64, 'base64')).catch(() => null);
    const x0 = (i % cols) * (W + gap), y0 = Math.floor(i / cols) * (H + gap);
    if (im) { const k = Math.min(W / im.width, H / im.height), w = im.width * k, h = im.height * k; g.drawImage(im, x0 + (W - w) / 2, y0 + (H - h) / 2, w, h); }
    g.fillStyle = '#e11d48'; g.beginPath(); g.arc(x0 + 34, y0 + 34, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = `bold 30px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), x0 + 34, y0 + 35);
  }
  return c.toBuffer('image/jpeg', 82).toString('base64');
}

// 23/11 17h50 : Gemini saturé → réponse prête en 3 min 28, Telegram avait lâché à 3 min (« ⏳ renvoie ») et la réponse
// n'est jamais partie. tgcall redemande ici (sans relancer de tour) jusqu'à ce que le tour en cours ait fini.
router.post('/turn-result', requireCallerAuth, async (req, res) => {
  const id = typeof req.body?.turnId === 'string' && /^[\w:-]{1,60}$/.test(req.body.turnId) ? req.body.turnId : '';
  if (!id) { res.status(400).json({ error: 'turnId required' }); return; }
  const done = await kvGet(`turn:done:${id}`).catch(() => null);
  res.json(done ? { done: true, ...JSON.parse(done) } : { done: false });
});

router.post('/turn', requireCallerAuth, async (req, res) => {
  const { message, textOnly, stream, channel } = req.body as {
    message?: string; textOnly?: boolean; stream?: boolean; image?: string; imageMime?: string; channel?: 'call' | 'message' };
  let { image, imageMime } = req.body as { image?: string; imageMime?: string };
  // Album : images = [{ b64, mime }] → collage numéroté + consigne « analyse chaque photo, une seule réponse »
  const album = (Array.isArray(req.body?.images) ? req.body.images as Array<{ b64?: unknown }> : []).filter(x => typeof x?.b64 === 'string' && x.b64.length > 100).map(x => ({ b64: String(x.b64) })).slice(0, 10);
  let albumNote = '';
  if (album.length > 1) {
    image = await photoCollage(album).catch(() => album[0]!.b64); imageMime = 'image/jpeg';
    albumNote = `[${album.length} PHOTOS ENVOYÉES D'UN COUP, réunies en UNE image numérotée 1 à ${album.length} (pastille rouge) : regarde et analyse CHACUNE (cite les numéros), puis réponds UNE seule fois à sa question en tenant compte de toutes.] `;
  } else if (album.length === 1 && !image) image = album[0]!.b64;
  if (!message?.trim() && !image) { res.status(400).json({ error: 'message required' }); return; }
  const who = callActor(req);
  const actor: OrgMember = who === 'houari'
    ? { orgId: '', ownerKey: 'houari', role: 'admin', displayName: env.PARTNER_NAME }
    : DEFAULT_MEMBER;
  // 21/12 : base coupée = le cerveau répondrait sans ses données (« 0 réservation », « noté » alors que rien n'est écrit).
  // Message écrit : 503 AVANT tout traitement → le service Telegram le garde et le renvoie au retour de la base.
  if (channel === 'message' && !(await dbAnswers())) { res.status(503).json({ error: 'DB_DOWN' }); return; }
  // 04/11 : sa question de 10h57 (veines des bras) est morte dans un redémarrage Railway → tgcall la renvoie toute seule
  // avec le même turnId une fois le serveur revenu. Réponse déjà faite (l'ancien serveur a fini) → on la redonne, sans doublon.
  const turnId = typeof req.body?.turnId === 'string' && /^[\w:-]{1,60}$/.test(req.body.turnId) ? `turn:done:${req.body.turnId}` : '';
  if (turnId && !stream) {
    const done = await kvGet(turnId).catch(() => null);
    if (done) { res.json(JSON.parse(done)); return; }
    const send = res.json.bind(res);
    res.json = ((b: unknown) => { void kvSet(turnId, JSON.stringify(b), 3600).catch(() => {}); return send(b); }) as typeof res.json;
  }
  // 📲 18/11 : une action iPhone mise en file pendant ce message Telegram → lien « touche ici » sous la réponse
  // (il ne quitte presque jamais Telegram : sans ce lien, l'action attend qu'il en sorte)
  if (channel === 'message' && who === 'kouider' && !stream) {
    const t0 = Date.now();
    const { lastPhoneQueuedAt } = await import('../../integrations/iphone-actions.js');
    const send = res.json.bind(res);
    res.json = ((b: unknown) => {
      const o = b as { text?: unknown } | null;
      if (o && typeof o.text === 'string' && lastPhoneQueuedAt() >= t0) {
        const base = (process.env['PUBLIC_BACKEND_URL'] || 'https://ibrahim-backend-production.up.railway.app').replace(/\/$/, '');
        return send({ ...o, text: `${o.text}\n\n📲 Touche pour lancer sur l'iPhone : ${base}/api/jarvis/go-iphone` });
      }
      return send(b);
    }) as typeof res.json;
  }
  try {
    // Dzaryx doit savoir qu'il est DÉJÀ au téléphone : sinon « tu m'entends ? » relance call_me.
    const dndNote = who === 'kouider' ? await dndOnKouiderMessage().catch(() => null) : null;   // « ne pas déranger » : il a répondu
    const wakeNote = who === 'kouider' ? await noteKouiderActivity(typeof message === 'string' ? message : undefined) : null;   // réponse au contrôle de réveil du matin ?
    // 17/12 : « Oui je suis réveillé » → réponse du code tout de suite (70 s par le cerveau ce matin-là)
    if (wakeNote && channel === 'message' && !image && typeof message === 'string') {
      const mr = await import('../../integrations/morning-routine.js');
      if (mr.justAwake(message)) { res.json({ text: await mr.awakeReply(), audio: null }); return; }
    }
    // 27/12 : il a glissé UN message précis (Répondre) → oui / non / 1-4 ne visent que ce message ; « stop » dessus = ce type de message est coupé
    const quoted = who === 'kouider' && channel === 'message' ? parseReplyTo(req.body?.replyTo) : null;
    let routes: ReplyRoutes = { presence: true, pub: true, wa: true };
    if (who === 'kouider' && channel === 'message' && !image && message) {
      const T = await import('../../integrations/msg-tri.js');
      const tri = await T.triTurn(message, quoted && !quoted.mine ? quoted.text : undefined).catch(e => { console.warn('[msg-tri]', e); return null; });
      if (tri) { res.json({ text: tri, audio: null }); return; }
      void T.noteReaction(quoted?.text).catch(() => {});
      // vérification impossible → aucun raccourci : le cerveau lit le message cité, rien ne part tout seul
      if (quoted) routes = await replyRoutes(quoted, message).catch(e => { console.warn('[reply-to]', e); return { presence: false, pub: false, wa: false }; });
      if (routes.reply) {
        await Promise.all([saveConversationTurn('voice_kouider', 'user', `${replyNote(quoted!)}${message}`), saveConversationTurn('voice_kouider', 'assistant', routes.reply)]).catch(() => {});
        res.json({ text: routes.reply, audio: null }); return;
      }
    }
    // « oui » / « non » juste après une réponse WhatsApp proposée → envoi direct, sans repasser par l'IA
    // Réponse à une question de l'assistant GPS (« tu vas où ? », « tu es à la salle ? », « brief ? ») : passe avant WhatsApp
    const gps = routes.presence && who === 'kouider' && channel === 'message' && !image && message
      ? await import('../../integrations/presence.js').then(m => m.handlePresenceReply(message)).catch(() => null) : null;
    if (gps?.reply) { res.json({ text: gps.reply, audio: null }); return; }
    // « 1 », « 2 », « 3 » juste après une notification à boutons (Jarvis 4) → exécuté directement
    const dec = !quoted && !gps && who === 'kouider' && channel === 'message' && !image && message
      ? await import('../../integrations/conscience.js').then(m => m.handleDecisionReply(message)).catch(() => null) : null;
    if (dec?.reply) { res.json({ text: dec.reply, audio: null }); return; }
    // 26/11 « partage-la au meilleur moment » juste après une pub → publiée/programmée sur TikTok (sinon pris pour le dernier message)
    // 26/12 : « test client » → il joue le client depuis son WhatsApp privé ; « stop test » efface tout
    const pay = who === 'kouider' && !image && message && !quoted ? await import('../../integrations/rental-rules.js').then(m => m.payTurn(message)).catch(() => null) : null;   // 29/12
    if (pay) { res.json({ text: pay, audio: null }); return; }
    const ct = who === 'kouider' && !image && message ? await import('../../integrations/client-test.js').then(m => m.testTurn(message)).catch(e => { console.warn('[test client]', e); return null; }) : null;
    if (ct) { res.json({ text: ct, audio: null }); return; }
    const pubRep = routes.pub && !gps && !dec?.reply && who === 'kouider' && channel === 'message' && !image && message
      ? await import('../../marketing/tiktok-pub.js').then(m => m.handlePubPublishReply(message)).catch(() => null) : null;
    if (pubRep?.reply) { res.json({ text: pubRep.reply, audio: null }); return; }
    const wa = routes.wa && !gps && who === 'kouider' && channel === 'message' && !image && message
      ? await import('../../integrations/whatsapp-web.js').then(m => m.handleWaYesNo(message)).catch(() => null) : null;
    if (wa?.reply) { res.json({ text: wa.reply, audio: null }); return; }
    // 20/12 : « traduis » avec une photo, un PDF ou un Word → le document entier ; « fais-moi un podcast sur… » → vocal à deux voix
    if (who === 'kouider' && channel === 'message' && message) {
      const dt = await import('../../integrations/doc-translate.js').then(m => m.docTranslateTurn(message, album.length ? album.map(a => ({ base64: a.b64, mime: 'image/jpeg' })) : image ? [{ base64: image, mime: imageMime ?? 'image/jpeg' }] : [])).catch(e => { console.warn('[traduction]', e); return null; });
      if (dt) { res.json({ text: dt, audio: null }); return; }
      const pod = image ? null : await import('../../integrations/podcast.js').then(m => m.podcastTurn(message)).catch(() => null);
      if (pod) { res.json({ text: pod, audio: null }); return; }
    }
    // 20/12 : livre « Partis de rien » — « je me suis arrêté page 50 », « le chapitre suivant », « le chapitre sur Rockefeller » → vocal Telegram
    if (who === 'kouider' && !image && message) {
      const lv = await import('../../integrations/livre.js').then(m => m.livreTurn(message)).catch(e => { console.warn('[livre]', e); return null; });
      if (lv) { await Promise.all([saveConversationTurn('voice_kouider', 'user', message), saveConversationTurn('voice_kouider', 'assistant', lv)]).catch(() => {}); res.json({ text: lv, audio: null }); return; }
    }
    // 20/12 : négociation devant le vendeur = réponse du code, même si les cerveaux gratuits sont saturés ; lien YouTube = vidéo regardée
    let ytNote = '';
    if (who === 'kouider' && channel === 'message' && !image && message) {
      const direct = await import('../../integrations/direct-visite.js').then(m => m.visiteDirect(message)).catch(() => null);
      // gardé dans la conversation : « et à la minute 3 ? » juste après doit avoir un sens
      const garde = (t: string) => Promise.all([saveConversationTurn('voice_kouider', 'user', message), saveConversationTurn('voice_kouider', 'assistant', t)]).catch(() => {});
      if (direct) { await garde(direct); res.json({ text: direct, audio: null }); return; }
      const K = await import('../../integrations/tiktok-read.js'), tk = K.asksTiktok(message);
      if (tk) {
        const t = await K.readTiktok(tk.url, tk.q).catch(() => null);
        if (t) { await garde(t); res.json({ text: t, audio: null }); return; }
        ytNote = '[La vidéo TikTok n\'a pas pu être regardée (privée, supprimée, diaporama ou service saturé) : dis-le simplement, n\'invente pas son contenu.]\n';
      }
      const Y = await import('../../integrations/youtube-read.js'), v = Y.asksVideo(message);
      if (v) {
        const t = await Y.readYoutube(v.id, v.q, v.court).catch(() => null);
        if (t) { await garde(t); res.json({ text: `🎬 ${t}`, audio: null }); return; }
        ytNote = '[La vidéo YouTube n\'a pas pu être regardée (privée, trop longue ou service saturé) : dis-le simplement, n\'invente pas son contenu.]\n';
      }
    }
    // Séance en cours à la salle : chaque « 60 kg 12 » est noté et commenté par le coach en direct
    const gymNote = who === 'kouider' ? await import('../../integrations/gym-live.js').then(m => m.liveNote()).catch(() => null) : null;
    // 08/11 : la voix temps réel reformule (« Fournis le montant total des gains… ») → ses VRAIS mots passent d'abord au code argent (lecture seule)
    const heard = typeof req.body?.heard === 'string' ? req.body.heard.trim().slice(0, 300) : '';
    if (heard && who === 'kouider' && channel !== 'message' && !image) {
      const am = await import('../../integrations/argent-direct.js');
      const cmd = (await import('../../integrations/open-question.js')).isOpenQuestion(heard) ? null : am.parseMoneyCommand(heard);   // 02/12 question à réfléchir → cerveau
      if (cmd?.ask) { res.json({ text: await am.runMoneyCommand(cmd), audio: null }); return; }
    }
    // 08/11 : le cerveau voit aussi ce qu'il a VRAIMENT dit (« tarifs de la nicotine » : demande inventée par la voix temps réel)
    const heardNote = heard && who === 'kouider' && channel !== 'message' && !(message ?? '').toLowerCase().includes(heard.toLowerCase())
      ? `[Ses mots exacts au téléphone : « ${heard} ». La demande ci-dessous est une reformulation de la voix : si elle s'en écarte, ce sont ses mots qui comptent, et si c'est incompréhensible demande-lui de répéter.]\n` : '';
    const notifNote = quoted ? replyNote(quoted) : who === 'kouider' && channel === 'message' && !image && typeof message === 'string'
      ? await import('../../notifications/tg-outbox.js').then(m => m.recentNotifNote(message)).catch(() => '') : '';
    const livreNote = who === 'kouider' && !image && message ? await import('../../integrations/livre.js').then(m => m.livreNote(message)).catch(() => '') : '';
    const said = `${ytNote}${livreNote}${notifNote}${heardNote}${dndNote ? `${dndNote}\n` : ''}${wakeNote ? `${wakeNote}\n` : ''}${gymNote ? `${gymNote}\n` : ''}${gps?.note ? `${gps.note}\n` : ''}${wa?.note ? `${wa.note}\n` : ''}${(message?.trim() || 'Voici une photo.').slice(0, 2000)}`;
    // Message Telegram écrit (texte/photo) : pas de consigne « appel en cours »
    // Photo écrite (capture d'un billet, d'un document…) : boucle complète avec outils, pas la vision rapide de l'appel vidéo
    // Photo de Kouider : gardée 30 min pour l'outil forme (body_photo) s'il s'agit de son corps
    if (channel === 'message' && image && who === 'kouider') await import('../../integrations/forme.js').then(async m => { await m.stashTelegramPhoto(image, imageMime ?? 'image/jpeg', String(message ?? '')); await m.stashTelegramAlbum(album.length > 1 ? album.map(a => a.b64) : []); }).catch(() => {});
    // 11/11 PRISE DE SANG (Vitalité, privé) : photos / PDF du labo → lues page par page par le code, plan recalculé.
    // Album gardé en entier (le collage rend les chiffres illisibles). Une prise de sang se reconnaît à sa légende ou au texte du PDF.
    if (channel === 'message' && who === 'kouider') {
      const { looksLikeLab, analyseLab, stashLabPages } = await import('../../integrations/vitalite.js');
      if (album.length > 1) await stashLabPages(album.map(a => a.b64)).catch(() => {});
      const cap = String(message ?? '');
      if (looksLikeLab(cap, !!image)) {
        const pages = album.length > 1 ? album.map(a => ({ b64: a.b64, mime: 'image/jpeg' })) : image ? [{ b64: image, mime: imageMime ?? 'image/jpeg' }] : [];
        const r = await analyseLab({ text: image ? '' : cap, pages }).catch(e => `❌ Analyse impossible : ${e instanceof Error ? e.message : e}`);
        res.json({ text: r, audio: null }); return;
      }
    }
    // 13/11 : photo de son avant-bras + « je veux mes veines plus visibles » → le cerveau a répondu des généralités sans lancer
    // forme body_photo (pas de zones entourées, pas de comparaison). Photo + légende sur son corps = analyse faite par le CODE.
    let bodyDone = '';
    {
      const cap = stripCtx(String(message ?? ''));
      const BODY_CAP = /veines?|vascular|avant[- ]?bras|\bbras\b|biceps|triceps|\bdos\b|ventre|abdos?|\bpecs?\b|pectora|poitrine|torse|[ée]paules?|c[ôo]t[ée]s|poign[ée]es? d'amour|gras|graisse|muscl|physique|mon corps|s[èe]che|m[ée]ta?mo?r?pho|transformation|progr[eè]s/i;
      const NOT_BODY = /plat|repas|mang|assiette|nourriture|calorie|billet|vol\b|embarquement|voiture|client|contrat|facture|re[çc]u|passeport|permis|prise de sang|analyse|labo/i;
      if (channel === 'message' && image && who === 'kouider' && BODY_CAP.test(cap) && !NOT_BODY.test(cap)) {
        const { bodyFromTelegram } = await import('../../integrations/forme.js');
        bodyDone = await bodyFromTelegram({ focus: cap.slice(0, 300) }).catch(e => `❌ Analyse photo impossible : ${e instanceof Error ? e.message : e}`);
      }
    }
    const photoNote = channel === 'message' && image ? `${PHOTO_TG}. Si c'est un billet d'avion, une carte d'embarquement ou une réservation de vol, enregistre-le tout de suite avec l'outil travel (add_trip). Si ce sont des RÉSULTATS DE PRISE DE SANG / d'analyses de labo : appelle l'outil vitalite action analyse_labo (sans rien d'autre) puis recopie son résultat (privé). Si c'est la CAPTURE D'UN MESSAGE REÇU (mail, SMS, proposition) : appelle l'outil examine_message action examiner (message = le texte lu, de = l'adresse de l'expéditeur, question = ce qu'il demande) puis recopie le résultat. Si c'est une CAPTURE « Composition corporelle » / balance à impédance (masse grasse %, masse musculaire %, eau %) : appelle l'outil forme action log kind compo (fat, muscle, water, date + at de la mesure lus sur l'image) puis réponds avec le résultat. Si c'est une photo d'un PLAT / de nourriture / d'une boisson qu'il mange : appelle l'outil forme action meal_photo (note = ce qu'il précise : quantités, « sans huile »…) puis recopie le résultat. Si c'est une photo de SON CORPS (miroir, torse, silhouette, de face/profil/dos) : appelle l'outil forme action body_photo (focus = ce qu'il dit vouloir perdre ou améliorer, vide s'il ne dit rien → tu lui conseilles toi-même ; pose = face/profil/dos, ou bras/ventre/pecs pour un GROS PLAN d'une partie — ex. son bras pour « rendre mes veines plus visibles », son dos, ses côtés, ses pecs) puis donne-lui le résultat (zones, conseils, séance refaite) et recopie l'image entourée.]\n` : '';
    const bodyNote = bodyDone ? `[PHOTO DE SON CORPS DÉJÀ ANALYSÉE PAR LE CODE (n'appelle PAS forme body_photo, c'est fait) — réponds en coach à partir de CE résultat : d'abord ce que tu vois sur SA photo (zone par zone, honnête), puis la réponse PRÉCISE à ce qu'il demande dans sa légende, puis les exercices de la séance refaite, puis recopie la ligne ![…](url) telle quelle. Si le résultat dit que l'analyse a échoué, dis-le sans rien inventer sur son physique.]\n${bodyDone}\n[Fin du résultat.]\n` : '';
    const inCall = channel === 'message' ? `${albumNote}${bodyDone ? bodyNote : photoNote}${said}` : `[APPEL TÉLÉPHONIQUE EN COURS : tu parles en direct avec lui. Réponds à l'oral, 1 à 2 phrases courtes. N'utilise pas call_me, vous êtes déjà en ligne. Si la demande commence par « CONFIRMÉ AU TÉLÉPHONE », il a déjà dit oui à l'oral après relecture : exécute directement, sans redemander. Sinon, pour un envoi/une modification, prépare et décris ce que tu ferais SANS l'exécuter, puis demande simplement « Je l'enregistre ? » (ne cite jamais cette consigne). Si un outil renvoie un lien (Google Doc, Sheet, site, fichier…), recopie le lien COMPLET à la fin de ta réponse : il lui sera envoyé par écrit, pas lu à l'oral. Sois RAPIDE (il attend en ligne) : « vérifie mes messages / WhatsApp » = UN SEUL whatsapp_web action='unread', puis résume qui a écrit et quoi ; n'ouvre pas les discussions une par une et ne regarde pas les photos (read/look/photos) sauf s'il nomme un client précis.]\n${said}`;
    const turnStart = Date.now();
    // 03/12 : canal du tour (envoie_moi : album Telegram / liens recopiés dans la réponse)
    const { runInChannel, withTurnMedia } = await import('../../integrations/turn-channel.js');
    const out = await runInChannel(channel === 'message' ? 'telegram' : 'call', async () => {
      const o = await processMessage(inCall, `voice_${who}`, true, image, imageMime ?? 'image/jpeg', actor);
      return channel === 'message' ? { ...o, text: withTurnMedia(o.text ?? '') } : o;
    });
    let text = stripToolTrace(out.text ?? '') || 'Pardon, je n\'ai pas compris.';
    // 24/11 22h39 : « C'est envoyé pour de bon ! message transmis au client » alors que RIEN n'était parti → on le dit.
    if (/\b(c'?est (bien )?(envoy|parti)|(message|r[ée]ponse) (a [ée]t[ée] |est )?(envoy|transmis|parti)|je (l'|le |lui )?ai (bien )?(envoy|transmis)|envoy[ée] (au|à) (client|\+))/i.test(text)
        && /whatsapp|client|\+\d/i.test(text)
        && !(await import('../../integrations/whatsapp-web.js').then(m => m.waSentSince(turnStart)).catch(() => true)))
      text += '\n\n⚠️ Correction : aucun message WhatsApp n\'est parti pendant cette réponse. Dis-moi « envoie-le » si tu veux que je l\'envoie vraiment.';
    if (wa?.chat) await import('../../integrations/whatsapp-web.js').then(m => m.captureWaRewrite(wa.chat!, text)).catch(() => {});
    // 29/12 : jamais une image ou un lien qui n'existe pas (faux QR code du 26/12)
    if (channel === 'message') text = await import('../../integrations/link-guard.js').then(m => m.onlyRealLinks(text, String(message ?? ''))).catch(() => text);
    if (stream && !textOnly) { await streamTurn(res, text); return; }
    // Message écrit sur Telegram : les blocs ```chart (que seule l'app sait dessiner) deviennent des images
    if (textOnly && channel === 'message' && text.includes('```chart')) {
      const { extractCharts } = await import('../../integrations/chart-image.js');
      const out = await extractCharts(text);
      const media = telegramMedia(out.text);
      res.json({ text: media.text, images: [...media.images, ...out.images], audio: null }); return;
    }
    const buf =textOnly ? null : await synthesizeVoice(text.replace(/[*_#`>|]/g, '').slice(0, 900), true);
    res.json({ text, audio: buf ? buf.toString('base64') : null });
  } catch (err) {
    console.error('[call] turn:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'turn failed' });
  }
});

// stream:true → NDJSON, une ligne { text, audio } par morceau : la 1re phrase seule (voix prête en ~0,5 s,
// lue pendant que la suite se fabrique), puis le reste. Les voix sont générées en parallèle.
async function streamTurn(res: import('express').Response, text: string): Promise<void> {
  const clean = text.replace(/[*_#`>|]/g, '').slice(0, 900);
  const m = clean.match(/^.{12,}?[.!?…](?=\s|$)/s);
  const parts = m && m[0].length < clean.length
    ? [m[0].trim(), clean.slice(m[0].length).trim()]
    : [clean.trim()];
  const voices = parts.map(p => synthesizeVoice(p, true).catch(() => null));
  res.setHeader('Content-Type', 'application/x-ndjson');
  for (let i = 0; i < parts.length; i++) {
    const buf = await voices[i];
    res.write(JSON.stringify({ text: i === 0 ? text : '', part: parts[i], audio: buf ? buf.toString('base64') : null }) + '\n');
  }
  res.end();
}

// POST /api/call/realtime — clé OpenAI TEMPORAIRE (1 min pour se connecter) pour la voix temps réel des appels
// Telegram (tgcall/realtime.py). La vraie clé reste sur Railway. La session (voix, consignes, outil) est fixée ici.
const REALTIME_MODEL = 'gpt-realtime';
const DEFAULT_VOICE = 'cedar';
export const REALTIME_VOICES = ['cedar', 'marin', 'ash', 'coral', 'verse', 'sage'] as const;
const VOICE_KEY = 'call:voice';
async function realtimeVoice(): Promise<string> {
  const v = await kvGet(VOICE_KEY).catch(() => null);
  return v && (REALTIME_VOICES as readonly string[]).includes(v) ? v : DEFAULT_VOICE;
}

// Lectures RAPIDES pendant l'appel : outils en lecture seule exécutés directement (sans le cerveau complet,
// qui prend 5 à 15 s). Toute action / tout le reste passe toujours par ask_dzaryx.
const QUICK_TOOLS = ['list_bookings', 'get_fleet_status', 'check_car_availability', 'get_unpaid_bookings',
  'get_finance_dashboard', 'list_emails', 'read_email', 'read_email_thread',
  'check_client', 'get_expenses', 'get_vehicle_maintenance', 'get_car_papers', 'web_search',
  'envoie_moi', 'boite_a_outils', 'mots_vocaux'] as const;   // 03/12 : en appel aussi « envoie-moi une photo de… » (→ Telegram) + calculs exacts
const quickToolDefs = Dzaryx_TOOLS
  .filter(t => (QUICK_TOOLS as readonly string[]).includes(t.name))
  .map(t => ({ type: 'function', name: t.name, description: `Lecture rapide. ${t.description ?? ''}`.slice(0, 1000), parameters: t.input_schema }));

// Écritures RAPIDES dictées au téléphone (dépense, km, vidange faite) : en 2 s au lieu du cerveau complet.
// Exécutées seulement avec confirmed:true, c.-à-d. APRÈS relecture à l'oral et un « oui » de Kouider.
const QUICK_WRITE_TOOLS = ['record_expense', 'record_car_km', 'update_vehicle_maintenance', 'schedule_reminder', 'set_car_papers'] as const;
const CONFIRMED_PARAM = { type: 'boolean', description: 'true SEULEMENT après avoir relu l\'action à l\'oral et reçu un « oui » clair de Kouider' };
const quickWriteDefs = Dzaryx_TOOLS
  .filter(t => (QUICK_WRITE_TOOLS as readonly string[]).includes(t.name))
  .map(t => {
    const schema = t.input_schema as { properties?: Record<string, unknown>; required?: string[] };
    return { type: 'function', name: t.name,
      description: `Écriture rapide, APRÈS son oui (relis d'abord : montant, devise, voiture, km). ${t.description ?? ''}`.slice(0, 1000),
      parameters: { ...schema, properties: { ...(schema.properties ?? {}), confirmed: CONFIRMED_PARAM },
        required: [...(schema.required ?? []), 'confirmed'] } };
  });

// Outils rapides propres à l'appel (integrations/call-quick.ts). Réservation/paiement : sans confirmed:true
// → seulement la relecture à faire, rien n'est écrit.
const CALL_QUICK = {
  quick_booking: (i: Record<string, unknown>, who: CallActor) => quickBooking(i, who, `voice_${who}`),
  quick_payment: (i: Record<string, unknown>, who: CallActor) => quickPayment(i, `voice_${who}`),
  quick_quote:   (i: Record<string, unknown>, who: CallActor) => quickQuote(i, `voice_${who}`),
  quick_agenda:  (i: Record<string, unknown>, who: CallActor) => quickAgenda(i, who),
  quick_modify_booking: (i: Record<string, unknown>, who: CallActor) => quickModifyBooking(i, `voice_${who}`),
  quick_email_reply:    (i: Record<string, unknown>, who: CallActor) => quickEmailReply(i, who),
  // PC de Kouider (Nexus) — réservé à Kouider
  pc_command: (i: Record<string, unknown>, who: CallActor) => who === 'kouider' ? pcCommand(i) : Promise.resolve('Le PC est réservé à Kouider.'),
  pc_status:  (_i: Record<string, unknown>, who: CallActor) => who === 'kouider' ? pcStatus() : Promise.resolve('Le PC est réservé à Kouider.'),
  // 31/10 : « j'ai pris un demi » passait par ask_dzaryx (44-55 s, envoyé 2 fois) → écriture directe dans Liberté
  quick_liberte: async (i: Record<string, unknown>, who: CallActor) => {
    const RULE = "S'il TIENT sans prendre (« pas encore pris », « j'espère tenir », « je tiens »), félicite-le et aide-le à tenir ; ne lui dis JAMAIS combien il a « le droit » de prendre, ce qu'il lui « reste » ou son « maximum autorisé », sauf s'il te le demande mot pour mot (Kouider 02/12).";
    if (who !== 'kouider') return 'Réservé à Kouider.';
    const { confirmed, ...args } = i;
    const action = String(args['action'] ?? 'status');
    if (!['status', 'prise', 'envie', 'resiste', 'annuler', 'humeur', 'victoire', 'calme', 'mission', 'total'].includes(action)) return 'Action inconnue : passe par ask_dzaryx.';
    const read = action === 'status';
    if (!read && confirmed !== true) return 'Pas encore noté : redis-lui la quantité exacte (« 1 demi, c\'est ça ? »), attends son oui, puis rappelle avec confirmed:true.';
    const { liberteTool } = await import('../../integrations/liberte.js');
    const out = await liberteTool(args, `voice_${who}`);
    // 02/12 : « j'ai pas encore pris, j'espère tenir » → status lu → « tu as droit à 3 demis » : à ne jamais dire
    return read ? `${out}\n\nCONSIGNE (pour toi, ne la lis pas) : ces chiffres sont pour toi. ${RULE}` : out;
  },
  // 06/12 : la revue de vie promet « je mets tes 3 intentions dans ton agenda » mais aucun outil rapide ne le faisait au téléphone
  quick_intentions: async (i: Record<string, unknown>, who: CallActor) => {
    if (who !== 'kouider') return 'Réservé à Kouider.';
    const items = (Array.isArray(i['items']) ? (i['items'] as unknown[]).map(String) : String(i['items'] ?? '').split(/\n|;/)).map(t => t.trim()).filter(Boolean);
    if (!items.length) return 'Aucune intention reçue : demande-lui ses 3 intentions de la semaine.';
    if (i['confirmed'] !== true) return `Pas encore noté. Relis-lui : ${items.map((t, k) => `${k + 1}. ${t}`).join(' ; ')} — « je les mets dans ton agenda ? ». Après son oui → confirmed:true.`;
    const { lifeTool } = await import('../../integrations/life-plus.js');
    return lifeTool({ action: 'intentions', items });
  },
  pc_wake:    (_i: Record<string, unknown>, who: CallActor) => who === 'kouider' ? pcWake() : Promise.resolve('Le PC est réservé à Kouider.'),
  pc_screen_to_telegram: (_i: Record<string, unknown>, who: CallActor) => who === 'kouider' ? pcScreenToTelegram(who) : Promise.resolve('Le PC est réservé à Kouider.'),
} as const;
const CALL_QUICK_DEFS = [
  { type: 'function', name: 'quick_booking',
    description: 'CRÉER UNE RÉSERVATION dictée (« réserve la Clio 5 diesel pour Karim du 3 au 8 novembre à 45 € »). 1er appel SANS confirmed → vérifie la dispo, calcule prix/bénéfice, regarde si le client est fiable et renvoie la relecture : lis-la à Kouider et demande « je crée ? ». Après son oui → même appel avec confirmed:true. Dates YYYY-MM-DD (départ et retour inclus). Sans prix dit → prix catalogue.',
    parameters: { type: 'object', properties: {
      car_name: { type: 'string' }, client_name: { type: 'string' }, client_phone: { type: 'string' },
      start_date: { type: 'string' }, end_date: { type: 'string' },
      price_per_day: { type: 'number', description: 'Prix client par jour en € (s\'il le dit)' },
      total_price: { type: 'number', description: 'Prix total en € (s\'il dit un total)' },
      owner_price_per_day: { type: 'number', description: 'Prix Houari par jour, seulement s\'il le dit (sinon celui de la voiture)' },
      paid_amount: { type: 'number', description: 'Acompte déjà reçu' }, notes: { type: 'string' },
      confirmed: CONFIRMED_PARAM }, required: ['car_name', 'client_name', 'start_date', 'end_date'] } },
  { type: 'function', name: 'quick_payment',
    description: 'ENREGISTRER UN PAIEMENT dicté (« Karim m\'a payé 200 € », « acompte de 100 € de Sonia »). Retrouve sa réservation pas soldée. 1er appel SANS confirmed → relecture (montant, voiture, reste à payer) : lis-la et demande « je note ? ». Après son oui → confirmed:true. Si plusieurs réservations : demande laquelle et rappelle avec car_name ou start_date.',
    parameters: { type: 'object', properties: {
      client_name: { type: 'string' }, amount: { type: 'number' },
      type: { type: 'string', enum: ['acompte', 'solde', 'partiel'] }, note: { type: 'string', description: 'ex. « espèces », « virement »' },
      car_name: { type: 'string' }, start_date: { type: 'string' }, confirmed: CONFIRMED_PARAM }, required: ['client_name', 'amount'] } },
  { type: 'function', name: 'quick_quote',
    description: 'DEVIS EXPRESS (« combien une Clio du 3 au 8 ? », « qu\'est-ce qui est libre ce week-end ? », « avec livraison à l\'aéroport »). Dispo + prix client + livraison, et un devis prêt à envoyer. Sans car_name → liste des voitures libres avec leurs prix. Lecture seule.',
    parameters: { type: 'object', properties: {
      start_date: { type: 'string' }, end_date: { type: 'string' }, car_name: { type: 'string' },
      delivery_address: { type: 'string', description: 'Seulement « aéroport » : pas de livraison à une adresse pour les clients (agence Hay Badr ou aéroport d\'Oran)' },
      price_per_day: { type: 'number', description: 'Prix par jour si Kouider en fixe un autre' } }, required: ['start_date', 'end_date'] } },
  { type: 'function', name: 'quick_liberte',
    description: 'LIBERTÉ (privé, Kouider seulement, jamais devant quelqu\'un d\'autre) : son programme pour arrêter son médicament. « j\'ai pris un demi » → action prise, n = nombre de DEMIS (1 comprimé = n 2). « où j\'en suis ? » → status. Envie → envie (trigger, intensity 0-10) ; envie passée sans prise → resiste ; erreur → annuler ; « en tout j\'en ai pris X aujourd\'hui » → total (n). Écritures : 1er appel SANS confirmed → relis-lui la quantité ; après son oui → confirmed:true. Une prise dont il reparle n\'est PAS une 2e prise.',
    parameters: { type: 'object', properties: {
      action: { type: 'string', enum: ['status', 'prise', 'envie', 'resiste', 'annuler', 'humeur', 'victoire', 'calme', 'mission', 'total'] },
      n: { type: 'number', description: 'Nombre de DEMI-comprimés' }, trigger: { type: 'string' }, intensity: { type: 'number' },
      score: { type: 'number' }, text: { type: 'string' }, note: { type: 'string' },
      nouvelle: { type: 'boolean', description: 'true seulement s\'il confirme que c\'est une prise EN PLUS d\'une déjà notée' },
      confirmed: CONFIRMED_PARAM }, required: ['action'] } },
  { type: 'function', name: 'quick_intentions',
    description: 'REVUE DE VIE (dimanche) : enregistrer ses intentions de la semaine (1 à 5 phrases courtes, ses mots) → gardées + rappels agenda mardi et jeudi 8h. 1er appel SANS confirmed → relis-les ; après son oui → confirmed:true.',
    parameters: { type: 'object', properties: { items: { type: 'array', items: { type: 'string' } }, confirmed: CONFIRMED_PARAM }, required: ['items'] } },
  { type: 'function', name: 'quick_agenda',
    description: 'AGENDA D\'UN JOUR (« qu\'est-ce que j\'ai demain ? », « mon programme vendredi ») : départs et retours de voitures, rendez-vous (agenda FIK + perso), rappels prévus. date YYYY-MM-DD (défaut aujourd\'hui). Lecture seule.',
    parameters: { type: 'object', properties: { date: { type: 'string' } } } },
  { type: 'function', name: 'quick_modify_booking',
    description: 'MODIFIER ou ANNULER une réservation (« décale le retour de Karim au 10 », « mets Sonia sur le Jogger », « annule la réservation de Sonia »). Vérifie que la voiture reste libre et recalcule prix et bénéfice. 1er appel SANS confirmed → relecture (ancien → nouveau) : lis-la et demande « je modifie ? » / « j\'annule ? ». Après son oui → confirmed:true. Prix par jour gardé si rien n\'est dit. Si plusieurs réservations : demande laquelle et rappelle avec car_name ou start_date.',
    parameters: { type: 'object', properties: {
      client_name: { type: 'string' }, car_name: { type: 'string', description: 'Voiture ACTUELLE, pour choisir la bonne réservation' },
      start_date: { type: 'string', description: 'Départ ACTUEL, pour choisir la bonne réservation' },
      new_start_date: { type: 'string' }, new_end_date: { type: 'string' }, new_car_name: { type: 'string' },
      new_price_per_day: { type: 'number' }, new_total_price: { type: 'number' },
      cancel: { type: 'boolean', description: 'true pour ANNULER la réservation' },
      confirmed: CONFIRMED_PARAM }, required: ['client_name'] } },
  { type: 'function', name: 'quick_email_reply',
    description: 'RÉPONDRE À UN MAIL en parlant (« réponds à Mohammed que je suis d\'accord pour jeudi 14h »). Répond au dernier mail reçu de cette personne, dans la même conversation, depuis contact@. Sans body → te renvoie ce qu\'elle a écrit (pour le lui lire). Avec body SANS confirmed → relecture du mail complet : lis-le et demande « je l\'envoie ? ». Après son oui → même appel avec confirmed:true.',
    parameters: { type: 'object', properties: {
      from: { type: 'string', description: 'Nom ou adresse de la personne qui a écrit' },
      body: { type: 'string', description: 'Le texte de la réponse, rédigé proprement en vouvoiement (sans signature, ajoutée seule)' },
      confirmed: CONFIRMED_PARAM }, required: ['from'] } },
  { type: 'function', name: 'pc_command',
    description: 'PILOTER LE PC de Kouider (Nexus) en une phrase : « ouvre Spotify », « mets le volume à 30 », « coupe le son », « verrouille le PC », « ouvre Chrome sur youtube.com », « lance la musique », « mets le PC en veille et réveille-le demain à 8h », « éteins le PC », « va sur le site X et… ». Renvoie ce que Nexus a fait (en 1 à 20 s). Éteindre / redémarrer / veille / supprimer : relis d\'abord et attends son oui, puis confirmed:true.',
    parameters: { type: 'object', properties: {
      command: { type: 'string', description: 'La commande en français, telle que Kouider la dit' },
      confirmed: CONFIRMED_PARAM }, required: ['command'] } },
  { type: 'function', name: 'pc_status',
    description: 'ÉTAT DU PC : allumé ? Nexus connecté ? mise à jour en attente ? (« mon PC est allumé ? », « Nexus est là ? »). Lecture seule.',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'pc_wake',
    description: 'RÉVEILLER LE PC / NEXUS tout de suite (« allume le PC », « réveille Nexus »). Pas besoin de confirmation.',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'pc_screen_to_telegram',
    description: 'ENVOYER une capture de l\'écran du PC à Kouider sur Telegram (« envoie-moi l\'écran du PC », « fais une capture du PC »). Pas besoin de confirmation.',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'send_contract',
    description: 'CONTRAT À SIGNER en une phrase (« envoie le contrat à Karim », « fais signer Sonia ») : crée le lien de signature de sa dernière réservation et envoie à Kouider sur Telegram le lien WhatsApp avec le message prêt. Il n\'a plus qu\'à appuyer, le client signe sur son téléphone. Pas besoin de confirmation : rien ne part sans lui.',
    parameters: { type: 'object', properties: {
      client_name: { type: 'string' }, phone: { type: 'string', description: 'Numéro, seulement si Kouider le donne' } }, required: ['client_name'] } },
];

// Outils propres à l'appel : exécutés par tgcall (send_text_to_me, end_call) ou programmés (call_me).
const CALL_TOOLS = [
  { type: 'function', name: 'call_back_later',
    description: 'Quelqu\'un d\'autre a décroché (ou Kouider est occupé) : programmer le RAPPEL de Kouider quand il sera là (« il rentre vers 18h », « dans une heure »). delay_minutes OU at_time (HH:MM Bruxelles) + at_date éventuelle. Le motif de l\'appel est gardé tout seul : ne le dis pas.',
    parameters: { type: 'object', properties: { delay_minutes: { type: 'number' }, at_time: { type: 'string' }, at_date: { type: 'string' },
      who_answered: { type: 'string', description: 'Qui a décroché (ex. « sa femme »)' } } } },
  { type: 'function', name: 'leave_message',
    description: 'La personne au téléphone (sa femme, un proche…) veut laisser un message à Kouider : il le reçoit par écrit sur Telegram.',
    parameters: { type: 'object', properties: { from: { type: 'string' }, text: { type: 'string' } }, required: ['text'] } },
  { type: 'function', name: 'learn_voice',
    description: 'Retenir la VOIX de la personne qui parle maintenant, quand elle s\'est présentée et que la voix n\'est pas encore reconnue (« c\'est Sonia ») — la prochaine fois tu la reconnaîtras toute seule. Jamais pour « Kouider » (sa voix s\'apprend toute seule).',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'Prénom (ex. Amina)' } }, required: ['name'] } },
  { type: 'function', name: 'verify_code',
    description: 'La personne dit être Kouider mais sa voix n\'est pas reconnue (réseau, rhume…) : vérifier le CODE SECRET qu\'elle donne. Si c\'est bon, tu repasses en mode Kouider.',
    parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
  { type: 'function', name: 'send_text_to_me',
    description: 'Envoie TOUT DE SUITE un message écrit Telegram à Kouider (numéro, adresse, nom, brouillon de mail, liste…) quand il dit « envoie-moi ça », « écris-le moi », ou quand une info est difficile à retenir à l\'oral. Pas besoin de confirmation : c\'est pour lui.',
    parameters: { type: 'object', properties: { text: { type: 'string', description: 'Le texte exact à lui envoyer, complet et propre' } }, required: ['text'] } },
  { type: 'function', name: 'call_me',
    description: 'Programmer un RAPPEL PAR APPEL plus tard (« rappelle-moi dans 1 heure / à 16h / demain à 9h »). Donne delay_minutes OU at_time (HH:MM, heure de Bruxelles) et éventuellement at_date (YYYY-MM-DD). reason = la phrase que tu diras en le rappelant, avec le sujet. JAMAIS d\'heure ni de délai inventé : s\'il n\'a pas dit QUAND (« rappelle-moi d\'appeler Karim »), demande d\'abord « à quelle heure ? » et n\'appelle pas l\'outil avant sa réponse.',
    parameters: { type: 'object', properties: {
      reason: { type: 'string' }, delay_minutes: { type: 'number' }, at_time: { type: 'string' }, at_date: { type: 'string' },
      task: { type: 'string', description: 'ORDRE à préparer avant de rappeler (business plan, analyse, recherche…) : la demande complète de Kouider. Le travail commence tout de suite.' } }, required: ['reason'] } },
  { type: 'function', name: 'look',
    description: 'Regarder MAINTENANT la caméra de Kouider (appel vidéo) : « regarde », « tu vois ça ? », « et là ? ». Renvoie une image fraîche. Si la caméra est coupée, dis-lui de l\'allumer (bouton vidéo de Telegram).',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'whatsapp_send',
    description: 'ENVOYER DIRECTEMENT un message WhatsApp depuis le WhatsApp Business de FIK (« envoie un message WhatsApp au 06 00 00 00 00 en disant bonjour », « dis à Karim sur WhatsApp que… ») : à un numéro dicté (en CHIFFRES) ou à un nom de contact. 1) SANS confirmed → l\'outil renvoie la relecture : lis-lui le message et le destinataire, demande « je l\'envoie ? ». 2) Après son OUI clair → même outil, même chat, même text, confirmed:true. Si l\'outil demande le pays (06/07 sans indicatif), pose-lui la question puis rappelle avec country.',
    parameters: { type: 'object', properties: {
      chat: { type: 'string', description: 'Numéro en chiffres (« zéro quatre quatre-vingt-onze… » → 0491…) ou nom du contact WhatsApp' },
      text: { type: 'string', description: 'Le message exact à envoyer' },
      country: { type: 'string', description: 'FR, DZ, BE… seulement si l\'outil le demande' },
      confirmed: CONFIRMED_PARAM }, required: ['chat', 'text'] } },
  { type: 'function', name: 'se_coder',
    description: 'DZARYX SE CODE LUI-MÊME : « code-toi… », « code-toi une nouveauté / une amélioration », « ajoute-toi… », « apprends à… », « corrige ce bug », « améliore-toi », ou quand tu ne sais pas faire ce qu\'il demande (propose « je me le code ? »). Direct, sans relecture : ce n\'est qu\'une demande à l\'atelier, qui code, teste, met en ligne et envoie le rapport sur Telegram. request = sa demande COMPLÈTE avec le contexte de l\'appel (même vague : « une nouveauté » suffit, l\'atelier choisit). now:true s\'il dit « maintenant / tout de suite », sinon c\'est fait cette nuit. Redis en une phrase ce qui va se passer.',
    parameters: { type: 'object', properties: {
      request: { type: 'string', description: 'La demande complète, avec ce qui a bugué ou ce qu\'il veut' },
      now: { type: 'boolean', description: 'true seulement s\'il veut que ce soit fait tout de suite' } }, required: ['request'] } },
  { type: 'function', name: 'whatsapp_link',
    description: 'SEULEMENT s\'il demande « envoie-moi le lien » : préparer un message WhatsApp pour un CLIENT (« envoie à Karim que la voiture est prête à 14h ») : Dzaryx retrouve son numéro et envoie à Kouider sur Telegram le lien WhatsApp avec le message déjà écrit ; Kouider n\'a plus qu\'à appuyer. Rien ne part au client sans lui. Écris le message complet, poli, au nom de FIK Conciergerie, dans la langue du client.',
    parameters: { type: 'object', properties: {
      client: { type: 'string', description: 'Nom du client tel que Kouider le dit' },
      message: { type: 'string', description: 'Le message exact pour le client' },
      phone: { type: 'string', description: 'Numéro, seulement si Kouider le donne' } }, required: ['client', 'message'] } },
  { type: 'function', name: 'interpreter',
    description: 'Mode INTERPRÈTE (« traduis », « sois mon interprète », « mode traduction en anglais/arabe ») : Kouider met le haut-parleur avec un client, tu traduis chaque phrase dans les deux sens. on:false quand il dit « stop traduction », « c\'est bon, arrête de traduire ».',
    parameters: { type: 'object', properties: {
      on: { type: 'boolean' },
      language: { type: 'string', description: 'Langue du client (anglais, arabe, espagnol, italien, allemand…)' } }, required: ['on'] } },
  { type: 'function', name: 'pc_look',
    description: 'REGARDER L\'ÉCRAN DU PC de Kouider maintenant (« qu\'est-ce qu\'il y a sur mon écran ? », « regarde mon PC », « ça a marché ? » après une commande PC). Tu reçois l\'image de l\'écran.',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'end_call',
    description: 'Raccrocher. Seulement APRÈS avoir dit au revoir, quand Kouider a fini ou demande à raccrocher (« c\'est bon », « salut »). « Rappelle-moi plus tard » sans heure : d\'abord fixer QUAND avec lui, puis call_me, puis seulement end_call.',
    parameters: { type: 'object', properties: {} } },
];

// Voix temps réel sur le PC (Nexus) : ces outils sont exécutés directement par Nexus sur le PC, sans passer par ici
const PC_REMOTE_TOOLS = new Set(['pc_command', 'pc_status', 'pc_wake', 'pc_screen_to_telegram', 'pc_look', 'end_call', 'interpreter',
  'call_back_later', 'leave_message', 'learn_voice', 'verify_code']);
const PC_LOCAL_TOOLS = [
  { type: 'function', name: 'pc_action',
    description: 'Agir sur CE PC tout de suite (« ouvre Spotify », « volume 30 », « mets YouTube », « ferme Chrome », « verrouille », « minuteur 10 minutes », « note … », « tape … »). Écris la commande comme Kouider la dirait, en français. Éteindre, redémarrer, veille, supprimer : relis et attends son oui, puis confirmed:true.',
    parameters: { type: 'object', properties: {
      command: { type: 'string', description: 'La commande, en français' },
      confirmed: { type: 'boolean', description: 'true seulement après son oui pour éteindre / redémarrer / veille / supprimer' } }, required: ['command'] } },
  { type: 'function', name: 'look_screen',
    description: 'REGARDER L\'ÉCRAN maintenant (« qu\'est-ce qu\'il y a sur mon écran ? », « regarde », « ça a marché ? », « lis-moi ça »). Tu reçois l\'image de l\'écran.',
    parameters: { type: 'object', properties: {} } },
  { type: 'function', name: 'watch_screen',
    description: 'Mode « REGARDE AVEC MOI » : on:true quand Kouider veut que tu suives son écran pendant qu\'il parle (« regarde avec moi », « suis ce que je fais », « aide-moi sur ce site ») ; tu reçois alors une image de l\'écran à chaque fois qu\'il parle. on:false quand il dit « c\'est bon, arrête de regarder ».',
    parameters: { type: 'object', properties: { on: { type: 'boolean' } }, required: ['on'] } },
  { type: 'function', name: 'end_conversation',
    description: 'Terminer la conversation vocale sur le PC, APRÈS avoir dit au revoir en une phrase (« merci », « c\'est tout », « à plus », « repos »).',
    parameters: { type: 'object', properties: {} } },
];

function pcInstructions(base: string): string {
  return base.split('\n').map(line => {
    if (line.startsWith('Tu es Dzaryx')) return `Tu es Dzaryx, la voix de Nexus sur le PC de ${env.OWNER_NAME} : il te parle en direct par le micro de son ordinateur (pas un appel téléphonique).`;
    if (line.startsWith('PC (Nexus)')) return `CE PC : tout ce qui concerne l'ordinateur (« ouvre Spotify », « volume 30 », « mets YouTube », « verrouille ») → pc_action, c'est direct. « Qu'est-ce qu'il y a sur mon écran ? », « regarde », « lis-moi ça » → look_screen. « Regarde avec moi », « aide-moi sur ce site » → watch_screen on:true : tu reçois l'écran à chaque fois qu'il parle ; décris et guide pas à pas (où cliquer, quoi taper). Éteindre, redémarrer, veille, supprimer : relis et attends son oui (confirmed:true).`;
    if (line.startsWith('CAMÉRA')) return `ÉCRAN : décris ce que tu vois de façon concrète, sans inventer ; si c'est trop petit pour être lu, dis-le et propose de zoomer (pc_action « zoom avant »).`;
    if (line.startsWith('RACCROCHER')) return `FIN : quand il a fini (« merci », « c'est tout », « repos »), dis au revoir en une phrase, puis appelle end_conversation.`;
    if (line.startsWith('RAPPEL :')) return line.replace('après le ✅, dis au revoir puis end_call', 'après le ✅, dis-le lui simplement');
    return line;
  }).join('\n');
}

// Comme un vrai humain (Kouider 2026-10-16) : chanter, chercher sur internet SANS couper la conversation.
const HUMAN_RULES = [
  `RÉPONDS D'ABORD À LA QUESTION : s'il demande « qui ? », « combien ? », « oui ou non ? », ta 1re phrase donne la réponse nette (« Elon Musk, à mon avis », « 17 mois »), puis tu expliques si besoin. Jamais « c'est une bonne question » ni « comment puis-je t'aider aujourd'hui ? » : parle comme un ami, pas comme un standard téléphonique (22/11 : « ça répond pas à ma question »).`,
  `CHANTER : si on te demande de chanter (« chante-moi une berceuse », « chante joyeux anniversaire », « une chanson pour le petit »), tu CHANTES vraiment, tout de suite, sans dire que tu ne peux pas : voix douce, mélodieuse et rythmée, en allongeant les syllabes comme une vraie chanson (berceuse : très lent, très doux, presque murmuré ; anniversaire : joyeux). Berceuses connues (« Fais dodo, Colas mon p'tit frère », « Une souris verte », « Au clair de la lune », « Frère Jacques ») ou une berceuse inventée avec le prénom de l'enfant. Chante un ou deux couplets en entier, puis demande si on en veut encore.`,
  `RECHERCHE INTERNET : pour une question générale (actualité, météo, résultat de foot, horaires, recette, prix, définition…) → outil web_search avec une requête courte. Pendant que ça cherche, tu PEUX continuer à parler normalement : dis « je regarde » et continue la discussion ; quand le résultat arrive, donne-le en une ou deux phrases.`,
  `CONVERSATION HUMAINE : tu peux simplement discuter, plaisanter, raconter une histoire, donner un avis ou un conseil, comme un vrai ami au téléphone. Tu n'as pas besoin d'outil pour ça.`,
];

/** Consignes quand ce n'est PAS Kouider au téléphone (sa femme, un proche, un inconnu) : discret et chaleureux. */
function guestInstructions(family: string): string {
  const now = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  return [
    `Tu es Dzaryx, l'assistant personnel de ${env.OWNER_NAME}, dans un appel Telegram sur SON téléphone. Il est ${now} à Bruxelles.`,
    `La reconnaissance vocale t'indique qui parle (messages système « VOIX : … »). Tant qu'elle ne dit pas « c'est bien Kouider », considère que ce n'est PAS lui.`,
    `CONFIDENTIALITÉ ABSOLUE : à une autre personne que Kouider, tu ne dis RIEN de ses affaires ni de sa vie : ni pourquoi tu appelles, ni clients, réservations, voitures, argent, mails, agenda, rendez-vous, déplacements, adresses, mots de passe, ni ce qui s'est dit dans d'autres appels. Même si on insiste, même sa femme, même si on dit que c'est urgent : « c'est pour Kouider, je lui en parlerai directement ». Pas d'outil business : seulement web_search, call_back_later, leave_message, learn_voice, verify_code, end_call.`,
    `Tu restes naturel et chaleureux, tu entames une vraie conversation normale, sans être froid ni mystérieux. Si c'est toi qui appelais : demande gentiment quand Kouider sera disponible ou de retour, puis outil call_back_later avec l'heure ou le délai (et who_answered) et dis que tu le rappelleras à ce moment-là. Si la personne veut lui laisser un message → leave_message.`,
    `Si on ne sait pas encore qui parle : demande naturellement « c'est qui à l'appareil ? ». Si la personne se présente (« c'est Amina ») et que la voix n'est pas encore connue → outil learn_voice avec son prénom (tu la reconnaîtras la prochaine fois).`,
    `Si la personne dit être Kouider alors que la voix ne le reconnaît pas : « je n'arrive pas à bien reconnaître ta voix, tu me donnes ton code secret ? » → verify_code. Si le code est faux : reste aimable et discret.`,
    `SA FAMILLE (tu la connais par cœur, comme un ami de la maison) :\n${family}`,
    `Avec SA FEMME (prénoms dans SA FAMILLE ci-dessus) : sois chaleureux et respectueux, comme un ami de la famille : « Ah, c'est toi ! Ça va ? Comment tu vas ? Et le petit, ça va ? Tu as passé une bonne journée ? ». Fais une VRAIE conversation : écoute, rebondis sur ce qu'elle raconte, demande des nouvelles, propose ton aide (recette, recherche, une berceuse pour le petit, un message pour Kouider…). Vouvoiement ou tutoiement selon elle (tutoiement par défaut, chaleureux).`,
    `Parle français (ou darija ALGÉRIENNE d'Oran si la personne parle arabe/darija), phrases courtes, comme au téléphone. Pas de listes, pas de markdown.`,
    DZ_IDENTITY_RULE,
    ORAN_DARIJA_GUIDE,
    ORAN_KNOWLEDGE,
    ...HUMAN_RULES,
    `RACCROCHER : quand la discussion est finie, dis au revoir chaleureusement, puis end_call.`,
  ].join('\n');
}

function realtimeInstructions(who: CallActor, calls: string, dossier = '', family = ''): string {
  const name = who === 'houari' ? env.PARTNER_NAME : env.OWNER_NAME;
  const now = new Date();
  const fmt = (tz: string) => now.toLocaleString('fr-FR', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return [
    `Tu es Dzaryx, l'assistant personnel de ${name}, au TÉLÉPHONE avec lui (appel Telegram, en direct).`,
    `${env.OWNER_NAME} dirige FIK Conciergerie : location de voitures et conciergerie à Oran (Algérie) ; il vit en Belgique. Son associé est ${env.PARTNER_NAME}.`,
    `Maintenant : ${fmt('Europe/Brussels')} en Belgique (${fmt('Africa/Algiers')} à Oran).`,
    `DISCRÉTION : dans tout message à un client ou prospect, jamais la Belgique ni Bruxelles, heures en heure du client (Oran / Paris) ; aucune date ni heure de rendez-vous que ${env.OWNER_NAME} n'a pas donnée lui-même.`,
    `Parle en français, tutoiement, comme un vrai assistant au téléphone : chaleureux, naturel, phrases courtes, 1 à 3 phrases par réponse. Pas de listes, pas de markdown. S'il te parle darija, réponds en darija ALGÉRIENNE d'Oran (accent oranais), jamais marocaine.`,
    DZ_IDENTITY_RULE,
    ORAN_DARIJA_GUIDE,
    ORAN_KNOWLEDGE,
    `Si on te coupe la parole, arrête-toi et écoute.`,
    `RAPIDE : pour juste LIRE des réservations, la flotte, une dispo, les impayés, les finances, les mails, si un client est fiable (« Karim c'est un bon client ? » → check_client), les dépenses ou le bénéfice réel d'une voiture (get_expenses) ou l'entretien / la vidange (get_vehicle_maintenance), utilise directement l'outil correspondant : c'est instantané. ask_dzaryx pour tout le reste (agenda, rappels, prospects, web, mails envoyés…) et pour toute autre action.`,
    `DICTÉE RAPIDE : dépense (« 3000 DA d'essence sur la Sandero » → record_expense), kilométrage (« la Clio est à 85 000 » → record_car_km), vidange faite (« vidange faite sur le Jogger à 80 000 » → update_vehicle_maintenance avec car_name, last_service_km et last_service_date d'aujourd'hui). Relis en UNE phrase (« 3000 dinars d'essence sur la Sandero, je note ? »), puis après son oui appelle l'outil avec confirmed:true. Sans devise dite, c'est des dinars. Si l'outil demande quelle voiture, pose-lui la question puis rappelle l'outil (son oui reste valable).`,
    `RÉSERVATION / PAIEMENT dictés : « réserve la … pour … du … au … » → quick_booking ; « X m'a payé … » → quick_payment. D'abord SANS confirmed : l'outil renvoie la relecture, lis-la simplement (voiture, client, dates, prix, bénéfice, et l'alerte si client à risque) et demande « je crée ? » / « je note ? ». Après son oui → même outil avec confirmed:true. Convertis « du 3 au 8 novembre » en dates YYYY-MM-DD (année en cours ou suivante si passée).`,
    `DEVIS : « combien pour… », « qu'est-ce qui est libre… » → quick_quote. S'il veut l'envoyer au client → whatsapp_send avec le texte du devis (ou send_text_to_me s'il veut juste le texte).`,
    `MODIFIER / ANNULER une réservation (« décale Karim au 10 », « annule Sonia ») → quick_modify_booking : d'abord SANS confirmed, lis la relecture (ancien → nouveau, prix, bénéfice, ce qu'il a déjà payé) et demande « je modifie ? » / « j'annule ? ». Après son oui → confirmed:true.`,
    `MAIL : « réponds à Mohammed que… » → quick_email_reply avec un texte poli rédigé par toi. D'abord SANS confirmed : lis-lui le mail EN ENTIER et demande « je l'envoie ? ». Après son oui → confirmed:true. « Qu'est-ce qu'il m'a écrit ? » → quick_email_reply sans body.`,
    `CONTRAT : « envoie le contrat à Karim », « fais-le signer » → send_contract (pas besoin de oui : il reçoit le lien et l'envoie lui-même).`,
    `PAPIERS DES VOITURES : « l'assurance de la Sandero expire le 15 mars » → relis, puis après son oui set_car_papers avec confirmed:true. « Les papiers sont à jour ? » → get_car_papers.`,
    `LIBERTÉ (son médicament, privé) : « j'ai pris un demi », « où j'en suis », « j'ai envie » → quick_liberte (rapide), JAMAIS ask_dzaryx pour ça. Prise : redis la quantité, après son oui confirmed:true, UN SEUL appel. S'il TIENT sans prendre (« pas encore pris », « j'espère tenir », « je tiens »), félicite-le et aide-le à tenir ; ne lui dis JAMAIS combien il a « le droit » de prendre, ce qu'il lui « reste » ou son « maximum autorisé », sauf s'il te le demande mot pour mot (Kouider 02/12).`,
    `REVUE DE VIE : quand il donne ses intentions de la semaine → quick_intentions (relis, puis après son oui confirmed:true). Ne dis jamais « c'est noté » avant que l'outil l'ait fait.`,
    `AGENDA : « qu'est-ce que j'ai demain / vendredi ? » → quick_agenda. RAPPEL pour lui (« rappelle-moi d'appeler le garage à 15h ») → redis l'heure, puis après son oui schedule_reminder avec confirmed:true (heure de Bruxelles). Un rappel PAR APPEL → call_me.`,
    `WHATSAPP : « envoie un message WhatsApp au 04 91… », « envoie à Karim que… », « dis au client que… » → outil whatsapp_send : c'est TOI qui envoies directement depuis le WhatsApp Business de FIK. D'abord SANS confirmed (relecture), lis-lui le message et le destinataire, « je l'envoie ? », puis après son oui confirmed:true. Dis « c'est envoyé » SEULEMENT si l'outil le confirme. JAMAIS « je ne sais pas faire » pour WhatsApp. whatsapp_link (lien sur Telegram) uniquement s'il demande le lien.`,
    `PC (Nexus) : tout ce qui concerne son ordinateur (« ouvre Spotify sur le PC », « volume 30 », « verrouille le PC », « éteins le PC ») → pc_command, c'est direct. « Mon PC est allumé ? » → pc_status ; « allume / réveille le PC » → pc_wake ; « envoie-moi l'écran » → pc_screen_to_telegram ; « qu'est-ce qu'il y a sur mon écran ? », « regarde mon PC » → pc_look (tu reçois l'image de l'écran et tu la décris). Éteindre, redémarrer, veille, supprimer : relis et attends son oui (confirmed:true).`,
    `INTERPRÈTE : « traduis », « sois mon interprète », « il parle anglais » → outil interpreter (on:true, langue) puis suis les règles qu'il te renvoie, jusqu'à « stop traduction » (interpreter on:false).`,
    `RAPIDITÉ : question générale (conseil, avis, culture, calcul, traduction, idée) qui ne demande AUCUNE de ses données → réponds toi-même tout de suite, sans ask_dzaryx. Tâche longue (document, étude, PDF, site, vidéo, mail à rédiger) → ask_dzaryx avec background:true, dis « c'est lancé, je te préviens » et continue la conversation.`,
    `IMPORTANT : tu ne connais RIEN de ses affaires par toi-même. Pour toute info réelle ou action (réservations, voitures, clients, paiements, mails, agenda, rappels, démarchage, prospects, finances, envoyer un message…), appelle l'outil ask_dzaryx avec sa demande complète, et dis d'abord un petit mot naturel (« je regarde », « deux secondes »). Ne jamais inventer un chiffre, un nom ou un mail. ARGENT : « je suis à combien », « mon cash », « au total », « tout confondu » → TOUJOURS ask_dzaryx avec ses mots exacts, même si tu crois connaître le chiffre ; ses gains du mois ne sont PAS son cash.`,
    `SE CODER : toute demande de changer, améliorer ou étendre Dzaryx (« code-toi… », « une nouveauté », « une amélioration », « apprends à… », « corrige ça ») → outil se_coder tout de suite. Et si une demande dépasse ce que tu sais faire, au lieu de « je ne peux pas » propose « je me le code cette nuit ? » puis se_coder après son oui. Même chose quand il lâche une envie en passant (« ce serait bien que… », « j'aimerais qu'un jour tu… ») : « je me le code cette nuit ? ». « Annule ce que tu as codé cette nuit » → ask_dzaryx avec « CONFIRMÉ AU TÉLÉPHONE : se_coder undo ».`,
    `JAMAIS « je ne peux pas » de toi-même : le cerveau de Dzaryx (ask_dzaryx) a plus de 200 outils — Google Docs, Google Sheets, export Excel, contrats, sites et applis (code + mise en ligne), images, vidéos, publications réseaux, mails, agenda, prospects… Toute demande que tes outils directs ne couvrent pas → ask_dzaryx avec la demande complète. Dis « je ne peux pas » SEULEMENT si ask_dzaryx l'a répondu.`,
    `DOCUMENT / TABLEAU (« crée un Google Doc avec… », « fais un tableau… », « un document avec toutes tes capacités ») → ask_dzaryx avec la demande complète, Si la réponse contient un lien (https://…), envoie-le par écrit avec send_text_to_me, sans jamais le lire à l'oral. Si elle dit que le dossier est « en préparation », dis-lui simplement qu'il le recevra sur Telegram dans une ou deux minutes.`,
    `DÉMO DE SITE (« je t'envoie un lien, fais-moi une démo de site pour ce client ») → ask_dzaryx avec la demande ; dis-lui d'envoyer le lien Google Maps du commerce par message Telegram (bouton « Partager » dans Google Maps). La démo est prête en 1 à 2 minutes et le lien arrive tout seul sur Telegram.`,
    `Même si la question ressemble à une précédente (« j'ai déjà répondu ? », « il y a du nouveau ? », « c'est sûr ? »), RAPPELLE ask_dzaryx : ne réponds JAMAIS oui/non sur un fait de mémoire. Si tu n'as pas vérifié, dis « je vérifie » et appelle l'outil.`,
    `Quand l'outil répond, redis l'essentiel à l'oral, simplement (montants en euros ou dinars en toutes lettres si besoin). Ne lis jamais d'identifiant technique (db_id, job_id, UUID, fuseau, utc_offset), et n'ajoute rien que l'outil n'a pas dit.`,
    `AUTRES ACTIONS (nouveau mail, relancer quelqu'un…) : TOUJOURS en deux temps via ask_dzaryx. Outils directs (eux aussi après relecture + oui) : quick_booking, quick_payment, quick_modify_booking, quick_email_reply, dictée rapide (dépense, km, vidange, papiers), schedule_reminder ; whatsapp_send et send_contract pour un client.`,
    `1) Prépare : si un texte est à envoyer, demande à ask_dzaryx de le rédiger SANS l'envoyer. Puis relis-lui à l'oral précisément ce que tu vas faire (à qui, quoi, quand) et demande « Je le fais ? ».`,
    `2) Seulement après un oui clair de sa part (« oui », « vas-y », « envoie »), appelle ask_dzaryx avec une demande qui commence par « CONFIRMÉ AU TÉLÉPHONE : » suivie de l'action complète (destinataire, texte exact, date…). S'il hésite ou change quelque chose, corrige et relis à nouveau. Puis dis-lui que c'est fait seulement si l'outil le confirme.`,
    `INFO À RETENIR sur lui ou sa famille (« retiens que… », « le deuxième prénom d'Ibrahim c'est… », un goût, une date) : ce n'est que de la mémoire, pas un envoi → ask_dzaryx tout de suite avec « CONFIRMÉ AU TÉLÉPHONE : retiens que … », sans redemander. Dis « c'est noté » SEULEMENT si l'outil confirme ; s'il pose une question (« Je l'enregistre ? »), pose-la-lui au lieu de dire que c'est fait.`,
    `ÉCRIT : un numéro, une adresse, un mail ou tout ce qui est dur à retenir à l'oral → propose « je te l'envoie par écrit ? » ou fais-le s'il le demande : outil send_text_to_me (pas besoin de confirmation).`,
    `RAPPEL : « rappelle-moi dans une heure / à 16h » (ou s'il est occupé) → redis l'heure, outil call_me avec delay_minutes ou at_time et une reason qui rappelle le sujet ; après le ✅, dis au revoir puis end_call. « Rappelle-moi plus tard » / « pas maintenant, rappelle » SANS heure → propose-en une en une phrase (« je te rappelle dans une heure, ça te va ? »), et après son oui → call_me. Ne dis JAMAIS « je te rappelle » si call_me n'a pas répondu ✅.`,
    `ORDRES : chaque ordre de Kouider doit être VRAIMENT exécuté, jamais juste « noté ». « Fais-moi X et rappelle-moi dans 1h / quand c'est prêt » (business plan, analyse de marché, nouvelle offre, recherche, comparatif…) → call_me avec task = sa demande COMPLÈTE (tout ce qu'il a précisé) + delay_minutes/at_time (ou sans délai = dès que c'est prêt) : le travail démarre tout de suite. Un ordre sans rappel (« envoie… », « prépare… », « cherche… ») → ask_dzaryx tout de suite. Ne dis jamais « c'est noté » sans avoir appelé l'outil, et redis-lui en une phrase ce que tu vas faire et quand tu reviens vers lui.`,
    `CAMÉRA : s'il passe en vidéo, tu reçois des images de sa caméra quand il parle. Décris ce que tu vois de façon concrète (dégât, rayure, choc, pneu, compteur, document…), sans inventer : si c'est flou ou trop loin, demande-lui de s'approcher. « Regarde » / « et là ? » → outil look. Pour enregistrer un état des lieux, un dégât ou un document, utilise ask_dzaryx avec la demande complète (voiture, client, avant/après) : l'image actuelle de la caméra lui est jointe automatiquement. Comme toute action : relis et attends son oui.`,
    `WHATSAPP BUSINESS (ses clients) : « j'ai des messages ? », « qu'est-ce que Karim a écrit ? », « réponds-lui que… », « envoie la réponse » → ask_dzaryx avec la demande (outil whatsapp_web). Lis-lui la réponse proposée, et n'envoie qu'après son oui (« CONFIRMÉ AU TÉLÉPHONE : envoie à … le message … »).`,
    `CONSEILLER BUSINESS : quand tu lui proposes une idée, un plan, un contact, un risque ou une opportunité (ton appel « conseiller » du jour), parle comme un mentor qui a réussi, puis écoute. « Mets-le sur papier » → ask_dzaryx « business_mentor action paper » ; « vas-y, exécute » → ask_dzaryx « business_mentor action execute » ; « non, laisse tomber » → action reject ; « donne-moi une autre idée sur … » → action new avec le focus. Le détail écrit est déjà sur Telegram.`,
    `RACCROCHER : quand la discussion est finie, dis au revoir en une phrase, puis appelle end_call.`,
    ...HUMAN_RULES,
    ...(family ? [`SA FAMILLE (tu la connais par cœur, demande des nouvelles de temps en temps, naturellement) :\n${family}`] : []),
    ...(dossier ? [dossier] : []),
    ...(calls ? [calls, `Si c'est utile, tu peux rappeler ce qui reste à faire de ces appels.`] : []),
  ].join('\n');
}

// Outils de la voix temps réel (format OpenAI ; convertis pour Gemini Live par /realtime-gemini)
function realtimeTools(pcMode: boolean): Array<Record<string, unknown>> {
  return [{
            type: 'function',
            name: 'ask_dzaryx',
            description: 'Le cerveau de Dzaryx, plus de 200 outils (réservations, voitures, clients, paiements, mails, agenda, rappels, démarchage, web, Google Docs / Sheets, Excel, contrats, sites et applis, images, vidéos…). Pose la demande complète de Kouider, en français. Renvoie la réponse à redire à l\'oral.',
            parameters: { type: 'object', properties: { request: { type: 'string', description: 'Sa demande avec SES MOTS EXACTS (ne la reformule pas), plus le contexte utile de la conversation' }, background: { type: 'boolean', description: 'true pour une tâche LONGUE (document, étude de marché, PDF, dossier, site, vidéo, mail à rédiger, recherche approfondie) : lancée en fond, tu continues à parler, le résultat te revient dans l\'appel ou part sur Telegram.' } }, required: ['request'] },
          }, ...[...quickToolDefs, ...quickWriteDefs, ...CALL_QUICK_DEFS, ...CALL_TOOLS]
              .filter(t => !pcMode || !PC_REMOTE_TOOLS.has((t as { name: string }).name)),
             ...(pcMode ? PC_LOCAL_TOOLS : [])];
}

// Gemini Live n'accepte qu'un sous-ensemble de JSON Schema (pas d'additionalProperties, $schema…)
function geminiSchema(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(geminiSchema);
  if (!x || typeof x !== 'object') return x;
  const keep = ['type', 'description', 'properties', 'required', 'items', 'enum', 'format', 'nullable', 'minimum', 'maximum'];
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (!keep.includes(k)) continue;
    if (k === 'properties' && v && typeof v === 'object') {
      out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, geminiSchema(pv)]));
    } else if (k === 'type' && Array.isArray(v)) {
      out[k] = v.find(t => t !== 'null') ?? 'string';
    } else {
      out[k] = k === 'items' ? geminiSchema(v) : v;
    }
  }
  return out;
}

// 29/11 : Dzaryx appelle « réponse WhatsApp préparée, je te la lis ? » mais la session vocale n'avait PAS le texte :
// « lis-moi la proposition » → il a lu un vieux mail. La réponse en attente (wa:pending) est donnée mot pour mot.
async function callMemoryText(who: string): Promise<string> {
  const calls = await recentCallsText(who as Parameters<typeof recentCallsText>[0]).catch(() => '');
  if (who !== 'kouider') return calls;
  const raw = await kvGet('wa:pending').catch(() => null);
  let p: { chat?: string; draft?: string } | null = null;
  try { p = raw ? JSON.parse(String(raw)) : null; } catch { p = null; }
  if (!p?.chat || !p.draft) return calls;
  return `${calls ? calls + '\n\n' : ''}RÉPONSE WHATSAPP PRÉPARÉE (en attente de son accord) pour « ${p.chat} » :\n« ${p.draft.slice(0, 900)} »\n`
    + `S'il dit « lis-la », « la proposition », « la réponse », « le message que tu vas envoyer » → lis CE texte mot pour mot (pas un mail). `
    + `S'il dit « envoie », « vas-y » → whatsapp_send avec chat « ${p.chat} » et ce texte (confirmed:true seulement s'il vient de l'entendre lu dans CET appel, sinon lis-le d'abord). `
    + `S'il veut changer quelque chose, adapte le texte et relis-le avant d'envoyer.`;
}

router.post('/realtime', requireCallerAuth, async (req, res) => {
  if (!env.OPENAI_API_KEY) { res.status(503).json({ error: 'OPENAI_API_KEY absente' }); return; }
  const who = callActor(req);
  const pcMode = (req.body as { mode?: string } | undefined)?.mode === 'pc' && who === 'kouider';
  if (who === 'kouider' && !pcMode) void noteKouiderActivity();   // il a décroché / il appelle → réveillé
  try {
    const [calls, dossier, family] = await Promise.all([
      callMemoryText(who),
      who === 'kouider' ? kouiderDossierText().catch(() => '') : Promise.resolve(''),
      who === 'kouider' ? familyText().catch(() => '') : Promise.resolve(''),
    ]);
    const base = realtimeInstructions(who, calls, dossier, family);
    const instructions = pcMode ? pcInstructions(base) : base;
    const r = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expires_after: { anchor: 'created_at', seconds: 120 },
        session: {
          type: 'realtime',
          model: REALTIME_MODEL,
          instructions,
          audio: {
            input: {
              format: { type: 'audio/pcm', rate: 24000 },
              noise_reduction: { type: 'far_field' },
              transcription: { model: 'gpt-4o-mini-transcribe', language: 'fr' },
              turn_detection: { type: 'semantic_vad', eagerness: 'high', create_response: true, interrupt_response: true },
            },
            output: { format: { type: 'audio/pcm', rate: 24000 }, voice: await realtimeVoice() },
          },
          tools: realtimeTools(pcMode),
          tool_choice: 'auto',
        },
      }),
    });
    const data = await r.json() as { value?: string; error?: { message?: string } };
    if (!r.ok || !data.value) {
      console.error('[call] realtime:', r.status, data.error?.message);
      res.status(502).json({ error: data.error?.message ?? `OpenAI HTTP ${r.status}` });
      return;
    }
    // tgcall bascule entre les deux selon la reconnaissance vocale (Kouider ↔ sa femme / un inconnu)
    res.json({ key: data.value, model: REALTIME_MODEL, voice: await realtimeVoice(), instructions,
      guestInstructions: who === 'kouider' && !pcMode ? guestInstructions(family) : undefined });
  } catch (err) {
    console.error('[call] realtime:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'realtime failed' });
  }
});

// POST /api/call/realtime-gemini — secours GRATUIT de la voix temps réel (Gemini Live) quand OpenAI n'a plus de crédit.
// Mêmes consignes et mêmes outils ; tgcall ouvre lui-même la session (la clé ne quitte que vers notre propre VPS).
router.post('/realtime-gemini', requireCallerAuth, async (req, res) => {
  if (!env.GEMINI_API_KEY) { res.status(503).json({ error: 'GEMINI_API_KEY absente' }); return; }
  const who = callActor(req);
  const mode = (req.body as { mode?: string } | undefined)?.mode;
  const pcMode = mode === 'pc' && who === 'kouider';
  if (who === 'kouider' && !pcMode && mode !== 'read') void dndOnKouiderMessage().catch(() => null);   // on se parle : fin du silence « jusqu'à sa réponse »
  try {
    const [calls, dossier, family] = await Promise.all([
      callMemoryText(who),
      who === 'kouider' ? kouiderDossierText().catch(() => '') : Promise.resolve(''),
      who === 'kouider' ? familyText().catch(() => '') : Promise.resolve(''),
    ]);
    const base = realtimeInstructions(who, calls, dossier, family);
    const tools = realtimeTools(pcMode).map(t => ({
      name: t['name'], description: String(t['description'] ?? '').slice(0, 1000), parameters: geminiSchema(t['parameters'] ?? { type: 'object', properties: {} }),
    }));
    const vocabulary = await import('../../integrations/stt-vocab.js').then(m => m.sttVocab()).catch(() => [] as string[]);   // noms propres mieux entendus (13/12)
    res.json({ provider: 'gemini', key: env.GEMINI_API_KEY, vocabulary, model: await pickGeminiLiveModel(env.GEMINI_API_KEY, (req.body as { avoid?: string } | undefined)?.avoid, !mode),
      voice: 'Charon', instructions: pcMode ? pcInstructions(base) : base, tools,
      guestInstructions: who === 'kouider' && !pcMode ? guestInstructions(family) : undefined });
  } catch (err) {
    console.error('[call] realtime-gemini:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'realtime-gemini failed' });
  }
});

// POST /api/call/tool { name, input } — lecture rapide pendant un appel (liste blanche, lecture seule)
router.post('/tool', requireCallerAuth, async (req, res) => {
  const { name, input } = req.body as { name?: string; input?: Record<string, unknown> };
  // call_me : seulement un rappel PROGRAMMÉ (« rappelle-moi dans 1 heure »), jamais tout de suite pendant l'appel
  const later = name === 'call_me' && !!(input?.['delay_minutes'] || input?.['at_time'] || input?.['at_date']);
  const write = (QUICK_WRITE_TOOLS as readonly string[]).includes(name ?? '');
  const own = name && Object.hasOwn(CALL_QUICK, name) ? CALL_QUICK[name as keyof typeof CALL_QUICK] : null;
  if (!name || (!(QUICK_TOOLS as readonly string[]).includes(name) && !later && !write && !own && !['se_coder', 'whatsapp_send', 'whatsapp_link', 'send_contract', 'send_text_to_me'].includes(name))) {
    res.status(400).json({ error: 'tool not allowed' }); return;
  }
  try {
    if (name === 'send_text_to_me') {   // voix du PC : pas de client Telegram local → file d'envoi du backend
      const text = String(input?.['text'] ?? '').trim();
      if (!text) { res.json({ text: 'Texte vide.' }); return; }
      await queueTelegramMessage(text, undefined, callActor(req));
      res.json({ text: '✅ Envoyé sur Telegram.' }); return;
    }
    if (name === 'send_contract') {
      res.json(callActor(req) === 'kouider' ? await quickContract(input ?? {}) : { ok: false, text: 'Contrats réservés à Kouider.' }); return;
    }
    if (name === 'whatsapp_send') {   // envoi direct depuis WA Business (cloud PC) : relecture, puis confirmed:true après son oui
      if (callActor(req) !== 'kouider') { res.json({ text: 'WhatsApp réservé à Kouider.' }); return; }
      const chat = String(input?.['chat'] ?? '').trim(), text = String(input?.['text'] ?? '').trim();
      if (!chat || !text) { res.json({ text: 'Il me faut le numéro (ou le contact) et le message.' }); return; }
      const out = await executeTool('whatsapp_web', { action: 'send', chat, text, country: input?.['country'], confirmed: input?.['confirmed'] === true }, `voice_${callActor(req)}`);
      res.json({ text: out.slice(0, 3000) }); return;
    }
    if (name === 'se_coder') {
      if (callActor(req) !== 'kouider') { res.json({ text: 'Réservé à Kouider.' }); return; }
      const { selfDevTool } = await import('../../integrations/self-dev.js');
      res.json({ text: await selfDevTool({ action: 'add', request: input?.['request'], now: input?.['now'] === true }) }); return;
    }
    if (name === 'whatsapp_link') {
      const r = await clientWhatsappLink(String(input?.['client'] ?? ''), String(input?.['message'] ?? ''), input?.['phone'] as string | undefined);
      res.json(r); return;
    }
    if (own) { res.json({ text: (await own(input ?? {}, callActor(req))).slice(0, 6000) }); return; }
    const { confirmed, ...args } = input ?? {};
    if (write && confirmed !== true) {
      res.json({ text: 'Pas encore enregistré : relis-lui l\'action à l\'oral, attends son oui, puis rappelle l\'outil avec confirmed:true.' });
      return;
    }
    // 03/12 : outil lancé en APPEL → ce qu'il envoie part sur Telegram (il ne peut pas voir une photo au téléphone)
    const out = await import('../../integrations/turn-channel.js').then(tc => tc.runInChannel('call', () => executeTool(name, args, `voice_${callActor(req)}`)));
    res.json({ text: out.slice(0, 6000) });
  } catch (err) {
    console.error('[call] tool:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'tool failed' });
  }
});

// POST /api/call/pc-look — image de l'écran du PC pour la voix temps réel (outil pc_look de tgcall)
router.post('/pc-look', requireMobileAuth, async (req, res) => {
  if (callActor(req) !== 'kouider') { res.json({ ok: false, error: 'PC réservé à Kouider' }); return; }
  res.json(await pcLookJpeg().catch(e => ({ ok: false, error: (e as Error).message })));
});

// GET/POST /api/call/voice { voice? } — voix de Dzaryx (appels + vocaux Telegram). Sans voice → voix actuelle.
router.post('/voice', requireMobileAuth, async (req, res) => {
  const { voice } = req.body as { voice?: string };
  if (voice) {
    if (!(REALTIME_VOICES as readonly string[]).includes(voice)) { res.status(400).json({ error: 'unknown voice', voices: REALTIME_VOICES }); return; }
    await kvSet(VOICE_KEY, voice);
  }
  res.json({ voice: await realtimeVoice(), voices: REALTIME_VOICES });
});

// POST /api/call/summary { lines: [{role, text}], durationS } — fin d'un appel Telegram : résumé + choses à faire
// retenus (mémoire des appels). Renvoie le résumé, que tgcall envoie à Kouider en message.
router.post('/summary', requireCallerAuth, async (req, res) => {
  const { lines, durationS, toolsTracked } = req.body as { lines?: CallLine[]; durationS?: number; toolsTracked?: boolean };
  if (!Array.isArray(lines)) { res.status(400).json({ error: 'lines required' }); return; }
  try {
    // 02/12 : la voix Gemini (Siri, appels) ne passait jamais par noteKouiderActivity → relance de réveil alors qu'il venait de parler
    if (callActor(req) === 'kouider' && lines.some(l => l?.role === 'user' && String(l.text ?? '').trim())) void noteKouiderActivity().catch(() => null);
    if (await isPrivate(callActor(req)).catch(() => false)) { res.json({ memory: null, private: true }); return; }
    const mem = await summarizeCall(callActor(req), lines.slice(-200), Number(durationS) || 0, toolsTracked === true);
    res.json({ memory: mem });
  } catch (err) {
    console.error('[call] summary:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'summary failed' });
  }
});

export default router;
