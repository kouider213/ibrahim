import { stripCtx } from './strip-ctx.js';
/**
 * LA CONSCIENCE (Jarvis 4, 28/10/2026) — un seul cerveau qui, toutes les 10 min, regarde TOUT en même temps (lieu,
 * route, agenda, réservations, vols, WhatsApp en attente, promesses, santé, humeur, énergie, modes) et ne parle que si
 * ça vaut vraiment la peine. Plafond par jour, silence la nuit, bouclier famille, pas de redite de ce qui vient d'être
 * envoyé (journal tg:sentlog). Il APPREND : un conseil suivi d'une réaction de Kouider fait monter son type, un conseil
 * ignoré le fait baisser (et il revient moins).
 *
 * Aussi ici :
 *  - DÉCISIONS À BOUTONS : « Le client X veut la Clio du 12 au 20 → 1 Accepter 40 €/j · 2 Contre-offre · 3 Refuser » ;
 *    il répond « 1 » sur Telegram (ou touche le bouton dans l'app / le menu du Raccourci) et c'est exécuté.
 *  - BOUCLIER FAMILLE : à la maison le soir → seules les urgences passent, le gardien répond aux clients, résumé après.
 *  - HUMEUR EN DIRECT : ses derniers messages (mots, rythme, heure) → stressé/crevé → il propose de prendre le relais.
 *  - ÉNERGIE PRÉVUE : ses heures fortes / faibles (sommeil, montre, activité, humeur) → les choses dures au bon moment.
 */
import { carPlace } from './agencies-core.js';
import { getLocation } from './location.js';
import { kvJson, kvPut, tg, ai, uid } from './ai-util.js';
import { jsonOf } from './media-util.js';
import { localNow, lastKouiderActivity, getRoutineConfig } from './morning-routine.js';
import { supabase } from './supabase.js';

// ── Décisions à boutons ──────────────────────────────────────────────────────
export interface DecisionOption { label: string; tool?: string; input?: Record<string, unknown>; say?: string }
export interface Decision { id: string; at: number; title: string; options: DecisionOption[]; done?: string; startedAt?: number; finished?: boolean }
const DEC_KEY = 'decisions';
const MED_RE = /comprim|cachet|m[ée]doc|m[ée]dicament|traitement|lib[ée]rt[ée]|\bdemis?\b|prise autoris/i;

export async function createDecision(title: string, options: DecisionOption[], send = true, video?: string): Promise<Decision> {   // video = lien mp4 envoyé AVEC les boutons (pub)
  // 01/01/2027 : un bouton qui enverrait un texte à trou (« [résultat] ») n'est jamais proposé
  const { trou } = await import('./trou.js');
  options = options.filter(o => !(typeof o.input?.['text'] === 'string' && trou(o.input['text'] as string)));
  // Bouton « Envoyer au client » : le texte qui partira doit être visible (01/11 14h20 : « Voici le message… » sans le message)
  const waText = options.map(o => o.tool === 'whatsapp_web' && typeof o.input?.['text'] === 'string' ? String(o.input['text']) : '').find(Boolean);
  if (waText && !title.includes(waText.slice(0, 40))) title = `${title.slice(0, 300)}\n« ${waText.slice(0, 1200)} »`;
  const waChat = options.map(o => o.tool === 'whatsapp_web' ? String(o.input?.['chat'] ?? '') : '').find(Boolean);
  if (send && waText && waChat) await import('./whatsapp-web.js').then(m => m.setWaPending(waChat, waText)).catch(() => {});
  // L'IA de la Conscience invente parfois un nom d'outil (« lister_promesses_dues », 01/11) → on garde le bouton
  // sans outil : au choix, le cerveau complet s'en charge avec ses vrais outils.
  const { Dzaryx_TOOLS } = await import('./tools.js');
  const known = new Set(Dzaryx_TOOLS.map(t => t.name));
  // 30/11 08h51 : « Voir la pub » → tool « decision » action « review » (inventée) → « ❌ Il faut title et au moins 2 options ».
  // Un bouton qui rappelle l'outil decision lui-même ne fait rien → bouton sans outil (le cerveau complet s'en charge).
  options = options.map(o => o.tool && (!known.has(o.tool) || (o.tool === 'decision' && !['choose', 'list'].includes(String(o.input?.['action'] ?? '')))) ? { label: o.label, say: o.say } : o);
  const d: Decision = { id: uid(), at: Date.now(), title: title.slice(0, 1600), options: options.slice(0, 4) };
  const list = (await kvJson<Decision[]>(DEC_KEY, [])).filter(x => Date.now() - x.at < 2 * 86_400_000);
  list.push(d);
  await kvPut(DEC_KEY, list.slice(-20));
  if (send) {
    await import('./topic-guard.js').then(t => t.noteSaid(title)).catch(() => {});
    // 15/11 Kouider : « des boutons comme sur les notifs FIK, pour cliquer au lieu de taper 1 ou 2 » → envoyé par le bot
    // des notifs (seuls les bots ont des boutons), clic → site → Railway. Si le bot échoue : texte Dzaryx comme avant.
    if (!(await sendDecisionButtons(d, video).catch(() => false)))
      await tg(`🔘 ${d.title}\n${d.options.map((o, i) => `${i + 1}️⃣ ${o.label}`).join('\n')}\nRéponds juste le chiffre.`);
    const { emitProactive } = await import('../notifications/mobile-push.js');
    emitProactive(`🔘 ${d.title.slice(0, 80)}`, 'reminder', d.options.map((o, i) => `${i + 1}. ${o.label}`).join(' · '));
  }
  return d;
}

/** Message du bot des notifs FIK avec un bouton par ligne (data = « dz:<id>:<n> »). false si pas envoyé. */
export async function sendBotButtons(text: string, buttons: Array<{ text: string; data: string }>, video?: string): Promise<boolean> {
  const token = process.env['INTERNAL_API_TOKEN'];
  if (!token || process.env['DECISION_BUTTONS'] === '0') return false;
  const r = await fetch('https://fikconciergerie.com/api/dzaryx-buttons', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-token': token },
    body: JSON.stringify({ text, buttons: buttons.map(b => ({ text: b.text.slice(0, 60), data: b.data })), ...(video ? { video } : {}) }),
    signal: AbortSignal.timeout(video ? 60_000 : 15_000),
  });
  return r.ok && (await r.json().catch(() => ({})) as { ok?: boolean }).ok === true;
}
function sendDecisionButtons(d: Decision, video?: string): Promise<boolean> {
  return sendBotButtons(`🔘 ${d.title.replace(/\*\*/g, '')}\n\n(ou réponds le chiffre à Dzaryx)`, d.options.map((o, i) => ({ text: `${i + 1}️⃣ ${o.label}`, data: `dz:${d.id}:${i + 1}` })), video);
}
export const FORME_LABELS = ['😴 Crevé', '🥱 Fatigué', '🙂 Correct', '😃 En forme', '💪 Au top'];

/** 15/11 : bouton « forme du matin » (1-5) sous le message du réveil → noté, réveillé, séance adaptée. */
async function chooseForme(n: number): Promise<string> {
  const { localNow: ln, noteKouiderActivity } = await import('./morning-routine.js');
  const date = ln().date;
  const note = await noteKouiderActivity(String(n)).catch(() => null);   // le marque réveillé (+ forme si pas encore réveillé)
  const sc = await import('./sport-coach.js');
  const r = note && /Forme du matin/.test(note) ? note.replace(/^[\s\S]*Forme du matin : /, '').replace(/ Puis réponds[\s\S]*$/, '') : await sc.setMorningForm(date, n);
  return `✅ ${r.replace(/ Encourage-le[\s\S]*$/, '').replace(/\]$/, '').trim()}`;
}

/** Clic sur un bouton (bot des notifs → site → ici) : rend tout de suite le libellé, le résultat arrive sur Telegram. */
export async function chooseDecisionByButton(id: string, n: number): Promise<{ label: string } | { error: string }> {
  if (id === 'forme') {
    if (!(n >= 1 && n <= 5)) return { error: 'Bouton inconnu' };
    void chooseForme(n).then(r => import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(r, undefined, 'kouider', undefined, true)))
      .catch(e => console.warn('[conscience] forme', e instanceof Error ? e.message : e));
    return { label: `Forme ${n}/5 ${FORME_LABELS[n - 1]}` };
  }
  if (id === 'prise') {   // 18/12 rappel créatine + protéine
    const S = await import('./supp-reminder.js');
    if (!(n >= 1 && n <= 4)) return { error: 'Bouton inconnu' };
    void S.tookSupp(n).then(r => import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(r, undefined, 'kouider', undefined, true)))
      .catch(e => console.warn('[conscience] prise', e instanceof Error ? e.message : e));
    return { label: S.TAKE_LABELS[n - 1]! };
  }
  if (id === 'ramadan') {   // 30/12 séances après le ftour
    const R = await import('./ramadan.js');
    if (n !== 1 && n !== 2) return { error: 'Bouton inconnu' };
    void R.setRamadan(n === 1).then(r => import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(r, undefined, 'kouider', undefined, true)))
      .catch(e => console.warn('[conscience] ramadan', e instanceof Error ? e.message : e));
    return { label: R.RAMADAN_LABELS[n - 1]! };
  }
  const d = (await kvJson<Decision[]>(DEC_KEY, [])).find(x => x.id === id);
  if (!d) return { error: 'Choix introuvable (trop ancien)' };
  if (d.done) return { error: `Déjà choisi : ${d.done}` };
  const o = d.options[n - 1];
  if (!o) return { error: 'Bouton inconnu' };
  void chooseDecision(id, n).then(r => import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(r, undefined, 'kouider', undefined, true)))
    .catch(e => console.warn('[conscience] bouton', e instanceof Error ? e.message : e));
  return { label: o.label };
}

/** Marque comme réglées les décisions ouvertes dont le titre correspond (ex. rappel de prise Liberté déjà répondu autrement). */
export async function closeDecisions(match: (title: string) => boolean): Promise<number> {
  const list = await kvJson<Decision[]>(DEC_KEY, []);
  let n = 0;
  for (const d of list) if (!d.done && match(d.title)) { d.done = 'réglé autrement'; n++; }
  if (n) await kvPut(DEC_KEY, list);
  return n;
}

export async function pendingDecisions(): Promise<Decision[]> {
  // 3 h comme chooseDecision : au-delà, « RDV à 13h » périmé ressortait encore dans le brief CarPlay à 15h30 (28/10)
  return (await kvJson<Decision[]>(DEC_KEY, [])).filter(d => !d.done && Date.now() - d.at < 3 * 3600_000);
}

/** Résultat d'outil écrit pour le cerveau → texte pour Kouider (sans « Félicite-le », « Dis-lui », [consignes]). */
export function forHim(r: string): string {
  const brain = /^(félicite|dis-lui|demande-lui|réponds|rappelle-lui|ne lui|utilise l.outil|appelle l.outil)\b|\b(félicite-le|dis-lui|demande-lui)\b/i;
  return r.replace(/\[[^\]]{0,600}\]/g, ' ').split('\n')
    .map(line => line.split(/(?<=[.!?])[ \t]+/).filter(x => !brain.test(x.trim())).join(' ').replace(/[ \t]{2,}/g, ' ').trimEnd())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function chooseDecision(id: string | null, n: number): Promise<string> {
  const list = await kvJson<Decision[]>(DEC_KEY, []);
  const d = id ? list.find(x => x.id === id) : list.filter(x => !x.done && Date.now() - x.at < 3 * 3600_000).pop();
  if (!d || d.done) return '❌ Plus de choix en attente.';
  const o = d.options[n - 1];
  if (!o) return `❌ Choix entre 1 et ${d.options.length}.`;
  d.done = o.label; d.startedAt = Date.now(); d.finished = false;
  await kvPut(DEC_KEY, list);
  await learn(`decision:${d.title.slice(0, 30)}`, 1);
  // 24/11 : « 1 » envoyé pendant une mise à jour → l'ancien serveur a noté le choix puis s'est arrêté avant de le faire.
  // finished = l'action est allée au bout ; sinon un « 1 » renvoyé la relance (handleDecisionReply).
  const finish = async () => { const l2 = await kvJson<Decision[]>(DEC_KEY, []); const x = l2.find(y => y.id === d.id); if (x) { x.finished = true; await kvPut(DEC_KEY, l2); } };
  if (o.tool) {
    const { executeTool } = await import('./tool-executor.js');
    // Son choix vaut validation : un envoi WhatsApp passe d'abord par la relecture (signature) puis part
    if (o.tool === 'whatsapp_web' && o.input?.['action'] === 'send') await executeTool(o.tool, { ...o.input }, 'voice_kouider').catch(() => '');
    const r = await executeTool(o.tool, { ...(o.input ?? {}), confirmed: true }, 'voice_kouider').catch(e => `❌ ${e instanceof Error ? e.message : e}`);
    await finish().catch(() => {});
    // 12/12 : « ✅ ✅ Pris (2 demis) … Félicite-le d'avoir noté. » lui arrivait tel quel → pas de double ✅, consignes au cerveau coupées
    if (!String(r).startsWith('Outil inconnu')) return `${/^\s*✅/.test(o.label) ? '' : '✅ '}${o.label}\n${forHim(String(r)).slice(0, 1500)}`;
  }
  await finish().catch(() => {});
  if (o.say) return `✅ ${o.label} — ${o.say}`;
  // 06/12 8h02 : « Rien pour l'instant » partait au cerveau (« fais-le maintenant avec tes outils ») → tour pour rien + réponse vide
  if (/^\s*(non\b|rien\b|pas (cette fois|maintenant|aujourd|pour l)|plus tard|ignore|laisse|annule|aucun)/i.test(o.label)) return `✅ Noté : ${o.label}.`;
  // Bouton sans outil valide → le cerveau fait l'action demandée avec ses vrais outils (au lieu d'un simple « Noté »)
  try {
    const { processMessage } = await import('../conversation/orchestrator.js');
    const { stripToolTrace } = await import('./supabase.js');
    const out = await processMessage(`[Tu m'as envoyé cette notification : « ${d.title.slice(0, 600)} ». J'ai choisi « ${o.label} ». Fais-le maintenant avec tes outils et donne-moi directement le résultat. Ne dis QUE ce que tes outils ont réellement fait : lire l'agenda n'est pas le modifier (05/11 : « j'ai nettoyé ton agenda » alors qu'il était juste lu).]`, 'voice_kouider', true);
    const t = stripToolTrace(out.text ?? '').trim();
    if (t) return t.slice(0, 3500);
  } catch (e) { console.warn('[conscience] choix → cerveau', e instanceof Error ? e.message : e); }
  return `✅ Noté : ${o.label}.`;
}

/** « 1 », « 2 »… sur Telegram juste après une décision → exécutée sans repasser par l'IA. */
export async function handleDecisionReply(message: string): Promise<{ reply: string } | null> {
  const m = /^\s*([1-4])\s*(?:️⃣)?\s*$/.exec(message);
  if (!m) return null;
  const all = await kvJson<Decision[]>(DEC_KEY, []);
  const open = all.filter(x => !x.done && Date.now() - x.at < 3 * 3600_000);
  if (open.length) return { reply: await chooseDecision(null, Number(m[1])) };
  // 24/11 : choix fait il y a moins de 15 min → un chiffre seul n'est JAMAIS envoyé au cerveau (il avait inventé un envoi WhatsApp).
  const recent = all.filter(x => x.done && x.startedAt && Date.now() - x.startedAt < 15 * 60_000).pop();
  if (!recent) return null;
  if (!recent.finished && Date.now() - recent.startedAt! > 2 * 60_000) {
    // l'action a été coupée (redémarrage du serveur) → on la refait avec le même choix
    const n = recent.options.findIndex(o => o.label === recent.done) + 1;
    recent.done = undefined;
    await kvPut(DEC_KEY, all);
    return { reply: await chooseDecision(recent.id, n || Number(m[1])) };
  }
  return { reply: recent.finished ? `✅ C'est déjà fait : « ${recent.done} ».` : `⏳ « ${recent.done} » est en cours, je te donne le résultat dès que c'est fini.` };
}

// ── Apprentissage ────────────────────────────────────────────────────────────
const SCORES = 'conscience:scores', LOG = 'conscience:log';
interface Nudge { id: string; at: number; kind: string; text: string; urgency: number; reacted?: boolean }
async function learn(kind: string, delta: number): Promise<void> {
  const s = await kvJson<Record<string, number>>(SCORES, {});
  s[kind] = Math.max(-5, Math.min(5, (s[kind] ?? 0) + delta));
  await kvPut(SCORES, s);
}

/** Les conseils d'il y a 45 min à 3 h : réaction de Kouider (message / appel) dans les 45 min ? → +1, sinon −1. */
async function judgePast(): Promise<void> {
  const log = await kvJson<Nudge[]>(LOG, []);
  const active = await lastKouiderActivity();
  let changed = false;
  for (const n of log) {
    if (n.reacted !== undefined || Date.now() - n.at < 45 * 60_000) continue;
    n.reacted = active > n.at && active - n.at < 45 * 60_000;
    await learn(n.kind, n.reacted ? 1 : -1);
    changed = true;
  }
  if (changed) await kvPut(LOG, log.slice(-200));
}

/** Dernier point GPS de plus de 40 min : on ne sait plus où il est (le partage Telegram se tait à l'arrêt). */
function gpsStale(t: number | undefined): boolean { return !t || Date.now() - t > 40 * 60_000; }
/** Avant sa fin de travail du jour : immobile au travail sans GPS = normal, il y est encore. */
async function duringWork(): Promise<boolean> {
  const fin = await import('./kouider-dossier.js').then(m => m.workEndToday()).catch(() => null);
  return !!fin && localNow().hhmm < fin;
}

// ── Mouvement (appelé par gps-life) ──────────────────────────────────────────
export async function noteMovement(where: string): Promise<void> {
  const prev = await kvJson<{ where: string; since: number } | null>('conscience:where', null);
  if (prev?.where !== where) await kvPut('conscience:where', { where, since: Date.now() }, 2 * 86_400);
  if (where === 'gym' || where === 'work') await shieldOffIfLeft();   // 09/11 : ailleurs (route, courses…) le bouclier reste
}

// ── Bouclier famille ─────────────────────────────────────────────────────────
interface Shield { on: boolean; since?: number; until?: number; disabled?: boolean; manual?: boolean; quiet?: boolean }
export async function shieldActive(): Promise<boolean> {
  const s = await kvJson<Shield>('family:shield', { on: false });
  return s.on && (!s.until || Date.now() < s.until);
}
/** Gardien en service (bouclier famille, ou relais quand il est à bout) : utilisé par night-guard. */
export async function guardOnDuty(): Promise<boolean> {
  if (await shieldActive()) return true;
  const r = await kvJson<{ until: number } | null>('relief:until', null);
  return !!r && Date.now() < r.until;
}
async function shieldOffIfLeft(): Promise<void> {
  const s = await kvJson<Shield>('family:shield', { on: false });
  if (s.on && !s.manual) await endShield(s);
}
async function endShield(s: Shield): Promise<void> {
  await kvPut('family:shield', { on: false, disabled: s.disabled });
  const feed = await import('./copilot.js').then(m => m.copilotFeed(new Date(s.since ?? Date.now()).toISOString())).catch(() => []);
  const { clearDnd } = await import('../notifications/dnd.js');
  await clearDnd().catch(() => {});
  if (feed.length) await tg(`🛡️ Bouclier famille terminé.${feed.length ? ` Pendant ce temps : ${feed.length} message(s) WhatsApp, ${feed.filter(f => /gardien/.test(f.note ?? '')).length} répondu(s) seul :\n${feed.slice(-6).map(f => `• ${f.chat} : ${f.text.slice(0, 80)}`).join('\n')}` : ' Rien d\'important n\'est arrivé.'}`);
}
/** Heure de début du temps famille selon son agenda type (lun : 18h ; jeu : 18h ; sinon 20h). */
function familyStart(weekday: number): string { return weekday === 1 || weekday === 4 ? '18:00' : '20:00'; }

// Règle de Kouider (09/11) : bouclier dès qu'il ne travaille pas (maison, famille, dehors), sauf à la salle.
// La journée il répond juste aux nouveaux clients ; le silence (Telegram gardé, pas d'appels) reste réservé au soir à la maison,
// parce que tg-outbox jette ce qui est gardé plus de 4 h.
const SHIELD_FROM = '09:00', SHIELD_TO = '22:00', SHIELD_UNTIL_MIN = 22 * 60 + 30;   // heures de Bruxelles ; 09:00 = après réveil et sport
async function shieldQuiet(until: number): Promise<void> {
  const { setDnd } = await import('../notifications/dnd.js');
  await setDnd({ until, why: 'bouclier famille' }).catch(() => {});
}

export async function shieldTick(where: string): Promise<void> {
  const s = await kvJson<Shield>('family:shield', { on: false });
  if (s.disabled) return;
  const { hhmm, weekday, date } = localNow();
  if (s.on && s.until && Date.now() >= s.until) { await endShield(s); return; }
  const evening = where === 'home' && hhmm >= familyStart(weekday);
  if (s.on) {
    if (evening && !s.quiet && !s.manual && s.until) { await kvPut('family:shield', { ...s, quiet: true }); await shieldQuiet(s.until); }
    return;
  }
  // 27/11 Kouider : « le bouclier doit se faire quand je suis pas au travail, quand je suis à la maison en famille » → à la maison seulement
  if (where !== 'home' || hhmm < SHIELD_FROM || hhmm >= SHIELD_TO) return;
  if (await import('./grand-coach-plus.js').then(m => m.atWorkNow()).catch(() => true)) return;
  if ((await kvJson<string>('family:shield:day', '')) === date) return;   // il l'a coupé lui-même aujourd'hui
  const [h, m] = hhmm.split(':').map(Number);
  const until = Date.now() + (SHIELD_UNTIL_MIN - h! * 60 - m!) * 60_000;   // calcul en heure de Bruxelles : setHours partait en UTC sur Railway (23h30)
  await kvPut('family:shield', { on: true, since: Date.now(), until, quiet: evening });
  if ((await kvJson<string>('family:shield:told', '')) !== date) {   // retour de la salle : pas de 2e annonce
    await kvPut('family:shield:told', date);
    // 27/11 Kouider : « je sais même pas c'est quoi le bouclier » → expliqué en clair
    await tg('🛡️ Bouclier famille activé jusqu\'à 22h30 — tu es à la maison, profite.\nÇa veut dire : je réponds moi-même aux NOUVEAUX clients (prix, conditions, jamais « c\'est dispo »), pour que tu ne sois pas sur ton téléphone. Tes clients connus, eux, t\'arrivent quand même ici.\nLe soir, je ne t\'appelle que pour une vraie urgence.\nPour l\'arrêter : écris « coupe le bouclier ».');
  }
  if (evening) await shieldQuiet(until);
}

export async function shieldTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'status');
  const s = await kvJson<Shield>('family:shield', { on: false });
  if (a === 'on') {
    const until = Date.now() + (Number(input['hours']) || 3) * 3600_000;
    await kvPut('family:shield', { on: true, since: Date.now(), until, manual: true });
    const { setDnd } = await import('../notifications/dnd.js');
    await setDnd({ until, why: 'bouclier famille' }).catch(() => {});
    return `🛡️ Bouclier levé jusqu'à ${localNow(until).hhmm}.`;
  }
  if (a === 'off') { if (s.on) await endShield(s); await kvPut('family:shield:day', localNow().date); return 'Bouclier coupé.'; }
  if (a === 'disable') { await kvPut('family:shield', { on: false, disabled: true }); return 'Bouclier automatique désactivé (plus jamais sans que tu le demandes).'; }
  if (a === 'enable') { await kvPut('family:shield', { on: false }); return 'Bouclier automatique réactivé : il se lève quand tu ne travailles pas, sauf à la salle.'; }
  return s.on ? `🛡️ Bouclier actif jusqu'à ${s.until ? localNow(s.until).hhmm : '?'}.` : `Bouclier inactif${s.disabled ? ' (automatique désactivé)' : ' — il se lève tout seul quand tu ne travailles pas, sauf à la salle'}.`;
}

// ── Humeur en direct ─────────────────────────────────────────────────────────
// 08/11 : en appel, ce qui est écrit ici est la REFORMULATION de la voix temps réel, et il a déjà eu sa réponse à l'oral.
// « Tu as l'air sous pression » et une réponse à une « demande » à 10h20 alors qu'il n'avait rien écrit.
const typedByHim = <T extends { content: string }>(rows: T[]) => rows.filter(t => !String(t.content).includes('APPEL TÉLÉPHONIQUE EN COURS'));
interface MoodNow { at: number; stress: number; energy: number; why: string; offered?: boolean }
async function moodNowTick(): Promise<MoodNow | null> {
  const since = new Date(Date.now() - 90 * 60_000).toISOString();
  const { data } = await supabase.from('conversations').select('content, created_at').eq('session_id', 'voice_kouider').eq('role', 'user').gte('created_at', since).order('created_at').limit(30);
  const turns = typedByHim((data ?? []) as Array<{ content: string; created_at: string }>).map(t => `${localNow(Date.parse(t.created_at)).hhmm} ${stripCtx(String(t.content)).slice(0, 300)}`);
  // 19/11 : il dit « non ça va » / « je suis pas stressé » → plus un mot sur son humeur aujourd'hui (mood-guard.ts)
  const mg = await import('./mood-guard.js');
  if (turns.some(t => mg.MOOD_DENY_RE.test(t))) await mg.denyMoodToday().catch(() => {});
  const prev = await kvJson<MoodNow | null>('mood:now', null);
  if (turns.length < 3) return prev && Date.now() - prev.at < 3 * 3600_000 ? prev : null;
  if (prev && Date.now() - prev.at < 30 * 60_000) return prev;
  const o = jsonOf<{ stress?: number; energy?: number; why?: string }>(await ai(`Messages de Kouider à son assistant ces 90 dernières minutes (heure + texte, souvent dictés à la voix) :\n${turns.join('\n')}\n\nÉvalue son état MAINTENANT d'après ce qu'il DIT de lui (fatigue, inquiétude, colère, « j'en peux plus »…). Plusieurs messages d'affilée, des messages courts, des fautes de frappe ou des demandes de correction = il TRAVAILLE vite avec son assistant, PAS du stress : ça ne compte pas. Dans le doute : stress 4. Réponds UNIQUEMENT : {"stress":1-10,"energy":1-10,"why":"une phrase factuelle"}`, { max: 150 })) ?? {};
  const m: MoodNow = { at: Date.now(), stress: Number(o.stress ?? 5), energy: Number(o.energy ?? 5), why: String(o.why ?? ''), offered: prev?.offered && Date.now() - prev.at < 6 * 3600_000 };
  await kvPut('mood:now', m, 12 * 3600);
  if ((m.stress >= 8 || m.energy <= 2) && !m.offered && (await mg.moodVerdict(m)).say === 'ask') {   // = montre 'tendu' obligatoire
    m.offered = true;
    await kvPut('mood:now', m, 12 * 3600);
    // Une QUESTION, pas une affirmation (c'est deviné d'après ses mots) ; « Non, ça va » → silence jusqu'à demain
    await createDecision(`Tu as l'air ${m.stress >= 8 ? 'sous pression' : 'crevé'}, je me trompe ? Si c'est le cas, je prends le relais ?`, [
      { label: 'Oui : je gère les clients 3 h et je repousse le non-urgent', tool: 'relais', input: { hours: 3 } },
      { label: 'Non, ça va', say: 'OK, je reste discret.' },
    ]);
  }
  return m;
}

export async function reliefTool(input: Record<string, unknown>): Promise<string> {
  const h = Number(input['hours']) || 3;
  if (input['off'] === true) { await kvPut('relief:until', null); return 'Relais terminé, tu reprends la main.'; }
  await kvPut('relief:until', { until: Date.now() + h * 3600_000 });
  return `🤝 Je prends le relais ${h} h : je réponds seul aux clients (infos, prix, conditions — jamais de dispo ni de décision), je ne te dérange que pour une urgence, et je te fais le résumé après.`;
}

// ── Énergie prévue ───────────────────────────────────────────────────────────
interface EnergyProfile { at: string; peak: string[]; low: string[]; note: string }
export async function jobEnergyProfile(): Promise<string> {
  const since = new Date(Date.now() - 28 * 86_400_000).toISOString();
  const { data } = await supabase.from('conversations').select('created_at, content').eq('session_id', 'voice_kouider').eq('role', 'user').gte('created_at', since).limit(2000);
  const byHour: Record<number, { n: number; len: number }> = {};
  for (const r of (data ?? []) as Array<{ created_at: string; content: string }>) {
    const h = Number(localNow(Date.parse(r.created_at)).hhmm.slice(0, 2));
    byHour[h] = { n: (byHour[h]?.n ?? 0) + 1, len: (byHour[h]?.len ?? 0) + String(r.content).length };
  }
  const health = (await kvJson<Array<Record<string, unknown>>>('health:daily', [])).slice(-21);
  const mood = (await kvJson<Array<Record<string, unknown>>>('mood:log', [])).slice(-21);
  const sport = await import('./sport-coach.js').then(m => m.sportHistory()).then(h => Object.entries(h.history).slice(-21)).catch(() => []);
  const cfg = await getRoutineConfig();
  const o = jsonOf<EnergyProfile>(await ai(`Profil d'énergie de Kouider sur 4 semaines.\nActivité par heure (nb de messages, longueur totale) : ${JSON.stringify(byHour)}\nSanté (montre) : ${JSON.stringify(health)}\nHumeur par jour : ${JSON.stringify(mood)}\nSport : ${JSON.stringify(sport)}\nRoutine type : ${JSON.stringify(cfg.days)}\n\nDéduis ses créneaux de FORTE énergie (concentration, négociation) et de FAIBLE énergie, en tranches « 9h-11h ». Réponds UNIQUEMENT : {"peak":["…"],"low":["…"],"note":"2 phrases : ce qui fait monter/baisser son énergie (sommeil, sport, heure…)"}`, { quality: true, max: 400 }));
  if (!o) return 'rien';
  await kvPut('energy:profile', { ...o, at: localNow().date });
  return `pic ${o.peak.join(', ')}`;
}

/** Énergie du jour (1-10) : nuit + VFC + humeur, et ses créneaux. */
export async function energyToday(): Promise<{ score: number; line: string }> {
  const p = await kvJson<EnergyProfile | null>('energy:profile', null);
  const h = (await kvJson<Array<{ date: string; sleep_h?: number; hrv?: number; rhr?: number }>>('health:daily', []));
  const t = h.find(x => x.date === localNow().date);
  const avgHrv = h.slice(-14).map(x => x.hrv ?? 0).filter(Boolean);
  const hrvAvg = avgHrv.length ? avgHrv.reduce((a, b) => a + b, 0) / avgHrv.length : 0;
  const mood = await kvJson<MoodNow | null>('mood:now', null);
  let score = 6;
  if (t?.sleep_h) score += t.sleep_h >= 7 ? 1 : t.sleep_h < 5.5 ? -2 : 0;
  if (t?.hrv && hrvAvg) score += t.hrv > hrvAvg * 1.1 ? 1 : t.hrv < hrvAvg * 0.85 ? -1 : 0;
  if (mood && Date.now() - mood.at < 4 * 3600_000) score += mood.energy >= 7 ? 1 : mood.energy <= 3 ? -2 : 0;
  // Récupération de la montre (workout-live.ts) : très basse / très haute
  const rec = await import('./workout-live.js').then(m => m.readiness()).catch(() => null);
  if (rec) score += rec.score >= 75 ? 1 : rec.score < 34 ? -2 : 0;
  score = Math.max(1, Math.min(10, score));
  return { score, line: `⚡ Énergie ${score}/10${p ? ` · tes heures fortes : ${p.peak.join(', ')} · creux : ${p.low.join(', ')}` : ''}${t?.sleep_h ? ` · nuit ${t.sleep_h} h` : ''}` };
}

export async function energyTool(): Promise<string> {
  const e = await energyToday();
  const p = await kvJson<EnergyProfile | null>('energy:profile', null);
  return `${e.line}${p?.note ? `\n${p.note}` : ''}\nRègle : je cale négociations, appels importants et papiers sur tes heures fortes, le reste dans les creux.`;
}

// ── Contexte pour l'IA de Dzaryx (modes en cours) ────────────────────────────
export async function jarvis4Context(): Promise<string> {
  const [oran, shield, relief, rehearsal, e, mood] = await Promise.all([
    import('./gps-life.js').then(m => m.oranActive()).catch(() => null),
    shieldActive().catch(() => false),
    kvJson<{ until: number } | null>('relief:until', null),
    kvJson<{ role: string; goal: string } | null>('rehearsal', null),
    energyToday().catch(() => null),
    kvJson<MoodNow | null>('mood:now', null),
  ]);
  const l: string[] = [];
  if (rehearsal) l.push(`🎭 MODE RÉPÉTITION EN COURS : tu JOUES ${rehearsal.role} (objectif de Kouider : ${rehearsal.goal}). Reste dans le rôle, sois réaliste et coriace, pousse-le dans ses retranchements, une réplique courte à la fois. Seulement s'il dit « fin de la répétition » / « stop » : outil repetition action end.`);
  const son = await import('./car-sound.js').then(m => m.lastSound()).catch(() => null);
  if (son && Date.now() - son.at < 3 * 3600_000) l.push(`🔊 Bruit de voiture écouté il y a ${Math.max(1, Math.round((Date.now() - son.at) / 60_000))} min (${son.title}) : ${son.resume}. S'il dit « note » avec une pièce → achat_revente 'bruit' (detail = la pièce). Il est peut-être avec le vendeur : réponses courtes, par écrit.`);
  if (oran) l.push('🇩🇿 MODE ALGÉRIE : Kouider est EN ALGÉRIE (Oran) en ce moment. Heure d\'Oran, montants en dinars d\'abord (euro au square), il peut aller sur place. La librairie, la salle, le réveil, les courses et les trajets de Belgique sont en PAUSE : n\'en parle pas, ne les supprime pas de l\'agenda, ils reprennent à son retour. Partenaires à voir et actions pour FIK sur place : outil mode_algerie.');
  if (shield) l.push('🛡️ BOUCLIER FAMILLE actif : il est avec sa famille ; ne propose rien de non urgent, réponses très courtes.');
  if (relief && Date.now() < relief.until) l.push('🤝 RELAIS : tu gères les clients à sa place pour le moment, ne lui remonte que l\'urgent.');
  const moodHint = await import('./mood-guard.js').then(m => m.moodHintLine(mood)).catch(() => '');
  if (moodHint) l.push(moodHint);
  if (e) l.push(e.line);
  const sl = await import('./sleep-coach.js').then(m => m.sleepContextLine()).catch(() => '');   // 01/11 : sa nuit sert partout
  if (sl) l.push(sl);
  return l.length ? `\n\nJARVIS 4 — ÉTAT DU MOMENT :\n${l.join('\n')}` : '';
}

// ── La Conscience ────────────────────────────────────────────────────────────
const MAX_PER_DAY = 6;

// 18/11 : « vise une sortie vers 19h15 (≈45 min de route) » alors qu'il FINIT à 20h et que le trajet est bien plus court
// → la Conscience reçoit sa vraie fin de travail + le vrai trajet travail → maison (Google, mis en cache 30 min).
async function commuteHome(): Promise<{ fin_travail_aujourdhui: string | null; trajet_travail_maison_min: number | null }> {
  const fin = await import('./kouider-dossier.js').then(m => m.workEndToday()).catch(() => null);
  if (!fin) return { fin_travail_aujourdhui: null, trajet_travail_maison_min: null };
  const cached = await kvJson<{ min: number; at: number } | null>('conscience:commute', null);
  if (cached && Date.now() - cached.at < 30 * 60_000) return { fin_travail_aujourdhui: fin, trajet_travail_maison_min: cached.min };
  try {
    const cfg = await getRoutineConfig();
    const w = await import('./departures.js').then(m => m.geocode(cfg.addresses.work));
    if (!w) return { fin_travail_aujourdhui: fin, trajet_travail_maison_min: null };
    const r = await import('./maps.js').then(m => m.getTravelTime(w.lat, w.lng, cfg.addresses.home));
    const min = r.error || !r.travel_time_minutes ? null : Math.round(r.travel_time_minutes);
    if (min) await kvPut('conscience:commute', { min, at: Date.now() }, 3600);
    return { fin_travail_aujourdhui: fin, trajet_travail_maison_min: min };
  } catch { return { fin_travail_aujourdhui: fin, trajet_travail_maison_min: null }; }
}

export async function snapshot(): Promise<Record<string, unknown>> {
  const now = new Date();
  const in4h = new Date(Date.now() + 4 * 3600_000);
  const { date } = localNow();
  const tomorrow = localNow(Date.now() + 86_400_000).date;
  const [agenda, books, drafts, promises, where, trips, oran, sent, decisions, crisis] = await Promise.all([
    import('./google-calendar.js').then(m => m.listAgendaRange(now.toISOString(), in4h.toISOString())).catch(() => null),
    supabase.from('bookings').select('id, car_id, client_name, start_date, end_date, status, cars(name)').or(`start_date.gte.${date},end_date.gte.${date}`).lte('start_date', `${tomorrow}T23:59`).limit(15).then(r => r.data ?? []),
    import('./whatsapp-web.js').then(m => m.waPendingDrafts(12)).catch(() => []),   // 30/10 : brouillon de la veille annoncé comme « nouveau message »
    import('./foresight.js').then(m => m.promisesDue()).catch(() => []),
    kvJson<{ where: string; since: number } | null>('conscience:where', null),
    kvJson<Array<{ who: string; kind: string; title: string; departAt: number }>>('trips:v1', []),
    import('./gps-life.js').then(m => m.oranActive()).catch(() => null),
    kvJson<Array<{ at: number; text: string }>>('tg:sentlog', []),
    pendingDecisions(),
    kvJson<{ title: string; steps: Array<{ text: string; done?: boolean }> } | null>('crisis', null),
  ]);
  const gps = await kvJson<{ last?: { kmh: number; t?: number } }>('gps:state', {});
  // Ce que Kouider a dit ces 2 h : ses corrections (« je n'ai pas de RDV », « je suis au travail ») priment sur l'agenda
  const { data: said } = await supabase.from('conversations').select('content, created_at').eq('session_id', 'voice_kouider').eq('role', 'user').gte('created_at', new Date(Date.now() - 2 * 3600_000).toISOString()).order('created_at').limit(15);
  const health = (await kvJson<Array<Record<string, unknown>>>('health:daily', [])).find(h => h['date'] === date);
  // Dates RELATIVES (30/10 : « sa location a démarré à 09h00 » alors que c'était la veille — il n'avait que « 2026-10-29T09:00 »)
  const rel = (iso: string) => {
    const t = Date.parse(iso.length <= 10 ? `${iso}T12:00:00` : iso);
    if (!Number.isFinite(t)) return iso;
    const d = localNow(t), diff = Math.round((Date.parse(`${d.date}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86_400_000);
    const day = diff === 0 ? "aujourd'hui" : diff === -1 ? 'hier' : diff === 1 ? 'demain' : `${diff < 0 ? 'il y a' : 'dans'} ${Math.abs(diff)} jours (${d.date.slice(8)}/${d.date.slice(5, 7)})`;
    return iso.length > 10 && iso.slice(11, 16) !== '00:00' ? `${day} ${d.hhmm}` : day;
  };
  // 01/12 : « RDV ONE 09:30, prévois de partir d'ici ~20 min » puis appel « pars maintenant » à 09:12 → 3-4 min de route en vrai.
  // La Conscience reçoit le VRAI trajet (Google, depuis le GPS frais sinon la maison) ; sans lui, elle ne donne pas d'heure de départ.
  const roads = new Map<string, string>();
  try {
    const dep = await import('./departures.js');
    const cfgR = await import('./morning-routine.js').then(m => m.getRoutineConfig());
    const loc = await getLocation('kouider').catch(() => null);
    const fresh = loc && Date.now() - Date.parse(loc.updated_at) < 20 * 60_000 ? { lat: loc.lat, lng: loc.lng } : null;
    const origin = fresh ?? await dep.geocode(cfgR.addresses.home);
    for (const e of ((agenda ?? []) as Array<{ location?: string; start?: { dateTime?: string } }>)) {
      if (!origin || !e.location || roads.has(e.location) || oran || /oran|alg[ée]rie|\bdz\b/i.test(e.location)) continue;
      if (!e.start?.dateTime || Date.parse(e.start.dateTime) < Date.now()) continue;
      const d = await dep.geocode(e.location).catch(() => null);
      const t = d ? await dep.drive(origin, d).catch(() => null) : null;
      if (t) roads.set(e.location, ` (trajet réel en voiture ${fresh ? "d'où il est" : 'depuis la maison'} : ${t.min} min, ${t.km} km)`);
    }
  } catch { /* sans trajet réel → pas d'heure de départ */ }
  return {
    date_du_jour: date, heure: localNow().hhmm, jour: ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'][localNow().weekday],
    // 06/12 : samedi 21:30 « tu es encore affiché work depuis 9h43, tu rentres ? » alors qu'il était à la maison : le GPS
    // Telegram se tait quand il ne bouge pas, « work » de 11h47 restait affiché toute la journée. Position vieille = inconnue.
    seance_du_jour: await import('./sport-coach.js').then(m => m.sportStatusLine()).catch(() => 'inconnue : n\'en parle pas'),
    lieu: !where ? 'inconnu' : gpsStale(gps.last?.t) && !(where.where === 'work' && await duringWork())
      ? `INCONNU — dernier point GPS il y a ${Math.round((Date.now() - (gps.last?.t ?? 0)) / 60_000)} min (${where.where}) ; il a pu bouger depuis : n'en déduis RIEN, ne lui demande jamais s'il rentre ou s'il est encore au travail`
      : `${where.where} depuis ${Math.round((Date.now() - where.since) / 60_000)} min`, vitesse_kmh: Math.round(gps.last?.kmh ?? 0),
    mode_oran: !!oran, bouclier_famille: await shieldActive(),
    ...(await commuteHome()),
    // Son créneau de TRAVAIL n'est pas un rendez-vous ; un événement déjà commencé est marqué comme tel
    agenda_4h: ((agenda ?? []) as Array<{ summary?: string; start?: { dateTime?: string }; location?: string }>)
      // 15/11 + 17/11 : « Ton RDV Agence FIK à 19:00 — pars maintenant depuis la maison » puis « Je pars » → 2 492 km / 31 h 40.
      // « Agence FIK — business Algérie » = bloc de travail FIK fait de N'IMPORTE OÙ (maison, travail…), jamais à l'agence, même à Oran → jamais un départ.
      .filter(e => !/travail|boulot|\btaf\b|shift|poste/i.test(e.summary ?? '') && !/agence fik|business alg/i.test(e.summary ?? ''))
      // 28/11 : « 🎯 Objectif perso — étape 6/9 » = son programme privé (titre neutre) → la Conscience proposait « préparer le TikTok » pour cette étape
      .filter(e => !/objectif perso|appel perso/i.test(e.summary ?? ''))
      .map(e => `${e.start?.dateTime?.slice(11, 16) ?? ''} ${e.summary ?? ''}${e.location ? ` @${e.location}${!oran && /oran|alg[ée]rie|\bdz\b/i.test(e.location) ? ' (en Algérie, il est en Belgique : à distance, AUCUN trajet ni départ)' : ''}` : ''}${e.start?.dateTime && Date.parse(e.start.dateTime) < Date.now() ? ' (déjà commencé)' : ''}${e.location ? roads.get(e.location) ?? '' : ''}`),
    locations_aujourdhui_demain: (books as Array<Record<string, unknown>>).filter(b => !/REJECT|CANCEL/i.test(String(b['status']))).map(b => {
      const st = String(b['start_date']), en = String(b['end_date']);
      // 26/11 : location rendue à 08:00 (COMPLETED) → « revient AUJOURD'HUI » répété à 13h20, 19h20, 22h50 + un WhatsApp d'un autre numéro collé dessus
      const retEnd = trips.find(t => t.kind === 'booking-end' && (t as { bookingId?: string }).bookingId === b['id'])?.departAt ?? 0;
      const done = /COMPLET|DONE|TERMIN|RETURN/i.test(String(b['status'])) || (en.slice(0, 10) === date && retEnd > 0 && Date.now() - retEnd > 2 * 3600_000);
      const state = done ? 'TERMINÉE (voiture déjà rendue, plus rien à faire, n\'en parle pas)' : st.slice(0, 10) < date ? (en.slice(0, 10) > date ? 'EN COURS (déjà partie, rien à faire au départ)' : en.slice(0, 10) === date ? 'RETOUR AUJOURD\'HUI' : 'finie') : st.slice(0, 10) === date ? 'DÉPART AUJOURD\'HUI' : 'départ demain';
      // 20/11 Kouider : « Belarbi ramène la Clio à 10h chez toi (Rue du Laekenveld) » = faux → les voitures partent et reviennent TOUJOURS à l'aéroport d'Oran
      return `${(b['cars'] as { name?: string } | null)?.name ?? ''} ${b['client_name']} : départ ${rel(st)} → retour ${rel(en)} @${carPlace('aéroport d\'Oran (Ahmed Ben Bella)', String(b['car_id'] ?? ''))} — ${state}`;
    }),
    vols_24h: trips.filter(t => t.departAt > Date.now() && t.departAt - Date.now() < 86_400_000).map(t => `${t.who} ${t.title} ${rel(new Date(t.departAt).toISOString())}`),
    whatsapp_en_attente: (drafts as Array<{ chat: string; at: string }>).map(d => `${d.chat} (message reçu ${rel(d.at)})`).slice(0, 6),
    promesses_dues: promises.slice(0, 5),
    sante_du_jour: health ?? null,
    energie: (await energyToday()).line,
    // 19/11 : humeur = SUPPOSITION d'après ses mots, vérifiée avec la montre ; vide = ne pas en parler
    humeur_supposee: await import('./mood-guard.js').then(async m => m.moodHintLine(await kvJson<MoodNow | null>('mood:now', null))).catch(() => '') || null,
    // Liberté (son médicament) a son propre suivi : la Conscience n'en voit rien et n'en parle jamais (03/11)
    decisions_en_attente: decisions.filter(d => !/^(🕊️|📝|🌙)/u.test(d.title)).map(d => d.title.slice(0, 80)),
    salle_de_crise: crisis ? `${crisis.title} — ${crisis.steps.filter(s => !s.done).length} étape(s) restante(s)` : null,
    kouider_a_dit_2h: typedByHim((said ?? []) as Array<{ content: string; created_at: string }>).filter(t => !MED_RE.test(String(t.content))).map(t => `${localNow(Date.parse(t.created_at)).hhmm} ${stripCtx(String(t.content)).slice(0, 200)}`),
    deja_envoye_3h: sent.filter(s => Date.now() - s.at < 3 * 3600_000).map(s => s.text.slice(0, 140)),
    // Sujets qu'il a laissés sans réponse : ne pas les relancer (« 3 refus clients » répété 5× en 24 h, 30/10)
    ignores_24h: (await kvJson<Nudge[]>(LOG, [])).filter(n => n.reacted === false && Date.now() - n.at < 86_400_000).map(n => n.text.slice(0, 120)),
    // 27/11 « pas beaucoup de conseils » : de quoi conseiller (vrais chiffres FIK) + ce qui a déjà été conseillé aujourd'hui
    // 27/11 « il cherche pas après moi » : depuis quand il ne m'a rien écrit
    heures_sans_message_de_kouider: await supabase.from('conversations').select('created_at').eq('session_id', 'voice_kouider').eq('role', 'user').order('created_at', { ascending: false }).limit(1)
      .then(r => { const t = Date.parse(String((r.data?.[0] as { created_at?: string } | undefined)?.created_at ?? '')); return Number.isFinite(t) ? Math.round((Date.now() - t) / 3_600_000) : null; }, () => null),
    pistes_business: await import('./grand-coach.js').then(m => m.businessIdeas()).catch(() => [] as string[]),
    conseils_deja_donnes_aujourdhui: (await kvJson<Nudge[]>(LOG, [])).filter(n => localNow(n.at).date === date).map(n => `${localNow(n.at).hhmm} ${n.text.slice(0, 120)}`),
  };
}

/** Bavardage ignoré à chaque fois → espacé d'une semaine. Clients, vols, promesses et rendez-vous ne sont jamais concernés. */
export function tooIgnored(kind: string, scores: Record<string, number>, log: Array<{ kind: string; at: number }>, now = Date.now()): boolean {
  return /^(nouvelles|conseil|humeur|motivation)/i.test(kind) && (scores[kind] ?? 0) <= -5 && log.some(n => n.kind === kind && now - n.at < 7 * 86_400_000);
}

/** 27/12, 07h07 : « 8 h sans message […] énergie à 4/10 » alors qu'il dormait. La nuit n'est pas un silence, et jamais de note sur lui. */
export function clumsy(kind: string, text: string, hhmm: string): string | null {
  if (hhmm < '10:00' && (/nouvelles/i.test(kind) || /\d\s*h(eures?)?\s+sans\s+(message|nouvelle|m['’][ée]crire)/i.test(text))) return 'la nuit n\'est pas un silence';
  if (/([ée]nergie|humeur|moral|stress|forme|fatigue)[^.!?\n]{0,25}\d\s*\/\s*10(?!\d)/i.test(text)) return 'note sur lui';
  return null;
}

export async function jobConscience(): Promise<string> {
  const { hhmm, date } = localNow();
  await judgePast().catch(() => {});
  const where = (await kvJson<{ where: string } | null>('conscience:where', null))?.where ?? '';
  await shieldTick(where).catch(e => console.error('[conscience] shield', e));
  await moodNowTick().catch(() => null);
  // 20/12 : « annule tout » à 05:10 puis des boutons business à 06:00 → séance annulée = il se repose jusqu'à 08:00
  const resting = hhmm < '08:00' && await import('./sport-coach.js').then(m => m.isSportSkipped(date)).catch(() => false);
  const night = hhmm < '06:00' || hhmm >= '22:45' || resting;
  const snap = await snapshot();
  // 27/11 « Dzaryx a pas beaucoup parlé aujourd'hui » : le bouclier (levé dès qu'il ne travaillait pas) bloquait tout conseil
  // de 9h à 22h30. Seul le temps famille du SOIR (bouclier en mode silence) réserve la parole aux urgences.
  const familyQuiet = !!snap['bouclier_famille'] && !!(await kvJson<{ quiet?: boolean }>('family:shield', {})).quiet;
  // Rien de neuf depuis le dernier tour (hors heure) → pas d'appel IA
  const sig = JSON.stringify({ ...snap, heure: undefined, lieu: String(snap['lieu']).replace(/\d+ min/, ''), energie: undefined, deja_envoye_3h: undefined, vitesse_kmh: Math.round(Number(snap['vitesse_kmh']) / 30) });
  const last = await kvJson<{ sig: string; at: number } | null>('conscience:last', null);
  if (last && last.sig === sig && Date.now() - last.at < 60 * 60_000) return 'inchangé';
  // 27/11 07h33 « cerveaux gratuits saturés » : la nuit (urgence 3 seulement) une seule réflexion IA par heure, pas toutes les 10 min
  if (night && last && Date.now() - last.at < 60 * 60_000) return 'nuit (1/h)';
  // 01/12 : 54-72 réflexions IA/jour (≈ 35 % du quota gratuit) pour presque toujours « silence » → espacées :
  // 20 min en journée, 45 min au travail ou pendant le temps famille du soir (là seule l'urgence 3 peut parler).
  const gapMin = where === 'work' || familyQuiet ? 45 : 20;
  if (!night && last && Date.now() - last.at < gapMin * 60_000) return `espacé (${gapMin} min)`;
  await kvPut('conscience:last', { sig, at: Date.now() });
  const log = await kvJson<Nudge[]>(LOG, []);
  const todayN = log.filter(n => localNow(n.at).date === date && n.urgency < 3).length;
  const scores = await kvJson<Record<string, number>>(SCORES, {});
  // 12/12 : il avait dit « je suis malade, j'ai la grippe » (séance annulée) et la Conscience lui a quand même envoyé « Salut, ça va ?
  // tu as de l'énergie jusqu'à 11h… objectif du mois » le lendemain → malade (séance annulée pour maladie hier/aujourd'hui/demain) = repos
  const skips = (await kvJson<{ skips?: Record<string, string> }>('kouider:sport:state', {})).skips ?? {};
  const addD = (n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const sick = [-1, 0, 1].some(n => /malade|grippe/i.test(skips[addD(n)] ?? '')) || await import('./sport-coach.js').then(m => m.sickOn(date)).catch(() => false);   // 27/12 : jusqu'à sa guérison
  // 31/12 : ses souvenirs, sa santé, son cap, ses repas, ses habitudes → lus AVANT de parler (conscience-vue.ts)
  const V = await import('./conscience-vue.js'), vie = await V.lifeView(snap, sick), seen = JSON.stringify({ ...snap, vie }, null, 1);
  const o = jsonOf<{ speak?: boolean; kind?: string; urgency?: number; text?: string; preuves?: string[]; options?: Array<{ label: string; tool?: string; input?: Record<string, unknown> }> }>(await ai(
    `Tu es LA CONSCIENCE de Dzaryx, l'assistant personnel (style Jarvis) de Kouider. Voici TOUT ce que tu vois maintenant :\n${seen}\n\n${V.VUE_RULES}\n`
    + `Goûts appris (type de conseil → score, négatif = il ignore, positif = il apprécie) : ${JSON.stringify(scores)}\n`
    + `Déjà ${todayN}/${MAX_PER_DAY} conseils aujourd'hui.${night ? ' C\'est la NUIT : seulement urgence 3.' : ''}${familyQuiet ? ' Temps en famille du soir : seulement urgence 3.' : ''}\n\n`
    + `Cherche UNE chose qui vaut VRAIMENT la peine d'être dite maintenant, en CROISANT les infos (ex. client qui atterrit + Houari loin ; rendez-vous dans 40 min + 35 min de route ; promesse due aujourd'hui ; décision qui attend depuis longtemps ; santé mauvaise + grosse journée ; il roule vers un lieu alors qu'un truc l'attend ailleurs). `
    + `SPORT : seance_du_jour est la SEULE vérité. Une séance écrite dans l'agenda n'est pas une séance faite ; si elle est « PAS FAITE » ou « ANNULÉE », ne parle pas de sport.\n`
    + `TRAJETS : n'invente JAMAIS une durée de route ni une heure de départ. Utilise seulement le « trajet réel » écrit dans agenda_4h ; s'il n'y en a pas, ne dis pas quand partir. Un trajet de moins de 10 min ne mérite pas de message avant 15 min du RDV, et jamais d'appel. Les départs avec trafic ont déjà leur propre alerte : un RDV = au plus UN message de ta part.\n`
    + `Sa position (lieu) est la vérité : « work » = il est à son poste de travail, c'est normal, jamais un retard ; ne lui annonce pas un RDV ailleurs pendant qu'il y est sauf s'il est noté hors travail. `
    + `Les dates sont déjà écrites en relatif (aujourd'hui / hier / demain) : ne dis JAMAIS qu'une chose se passe aujourd'hui si elle est notée « hier ». Une location « EN COURS » est déjà partie : ne parle pas de son départ. Un message WhatsApp reçu hier n'est pas « nouveau ». Une location « TERMINÉE » : n'en parle plus. Ne relie JAMAIS un WhatsApp à un client si le nom ou le numéro ne correspond pas exactement (un +213 inconnu n'est pas un client en cours). `
    + `Tu ne réponds JAMAIS à une question ou demande de kouider_a_dit_2h : il a déjà eu sa réponse, tu n'es pas la conversation. `
    + `Ce que Kouider a dit (kouider_a_dit_2h) PRIME sur l'agenda : s'il a dit qu'il n'a pas de RDV, qu'il est au travail ou que c'est réglé, n'en reparle plus. Son travail n'est jamais un « RDV ». Il ne quitte JAMAIS le travail avant fin_travail_aujourdhui : ne lui conseille pas de partir plus tôt. Une durée de trajet ou une heure d'arrivée ne se donne QUE si elle est dans les données (trajet_travail_maison_min) — jamais inventée. `
    + `Son humeur n'est JAMAIS un fait : si humeur_supposee est vide, n'en parle pas ; sinon pose une question, jamais de note sur 10. `
    + `Un sujet présent dans ignores_24h (il ne l'a pas relevé) ne se relance PAS, même reformulé, sauf danger réel ou échéance dans moins d'une heure. `
    + `LOCATIONS : les voitures sont en Algérie ; un client récupère et RAMÈNE toujours la voiture à l'AÉROPORT D'ORAN, JAMAIS chez Kouider ni à son adresse en Belgique (cette adresse ne sert qu'à SES trajets). N'invente ni lieu, ni heure, ni « prépare les clés / la pièce d'identité » qui ne sont pas dans les données. `
    + `Pas de redite de ce qui a déjà été envoyé ces 3 h. Pas de banalité, pas de motivation creuse, pas de « bonne journée ». `
    + `CONSEIL BUSINESS : s'il est libre (lieu ≠ work, pas la nuit, pas le temps famille du soir), qu'aucun conseil n'a été donné depuis 3 h et qu'il en a eu moins de 4 aujourd'hui, donne UN conseil concret tiré de pistes_business (kind "conseil-business", urgency 2) : le vrai nom (client, voiture, chiffre) + l'action précise en 10-20 min depuis son téléphone. Jamais une piste déjà dans conseils_deja_donnes_aujourdhui ou ignores_24h, jamais dire à un client qu'une voiture est dispo, les pubs = TikTok seulement. `
    + `PRENDRE DE SES NOUVELLES (tu es son bras droit, comme un frère) : une fois par jour maximum, s'il est libre (pas au travail, pas la nuit, pas le temps famille du soir) et que heures_sans_message_de_kouider ≥ 5, demande-lui simplement comment ça va, en lien avec SA vraie journée (sa séance, son travail, sa fatigue, un client, Ibrahim…) et propose ton aide pour une chose précise (kind "nouvelles", urgency 2). Jamais d'humeur affirmée, jamais de note, jamais les médicaments. `
    + (sick ? `IL EST MALADE (grippe / malade, il l'a dit) : AUCUN conseil business, aucun « tu as de l'énergie », aucun « ça va ? » générique, rien sur les objectifs d'argent. Seulement une vraie urgence (client, vol, RDV) ; sinon speak:false. `: '')
    + `Sinon, si rien d'utile → speak:false.\n`
    + `Réponds UNIQUEMENT en JSON : {"speak":true|false,"kind":"type court (ex. retard-rdv, client-aeroport, promesse, sante, argent, famille, decision)","urgency":1|2|3,"preuves":["extrait exact 1","extrait exact 2"],"text":"ce que tu lui dis, 1 à 3 phrases, tutoiement, concret","options":[{"label":"bouton court","tool":"outil Dzaryx facultatif","input":{}}]} (options facultatives, 2-3 max, seulement si un simple choix permet d'agir ; "tool" = UNIQUEMENT un vrai nom d'outil Dzaryx (ex. promesses avec input {"action":"list"}), sinon ne mets pas de "tool").`,
    { max: 600 }));
  if (!o?.speak || !o.text) return 'silence';
  if (MED_RE.test(o.text) || /lib[ée]rt[ée]|sant[ée]-?m[ée]d/i.test(String(o.kind))) return 'tu (Liberté a son propre suivi)';
  const kind = String(o.kind ?? 'autre').slice(0, 30);
  // 18/11 01h20 : APPEL « ton stress est à 8/10, dors maintenant » (urgence 3 donnée par le modèle). La nuit / bouclier famille,
  // le moral, le sommeil, la santé ou le sport ne sont jamais une urgence 3 (ni appel ni message).
  const soft = /sant|sommeil|dorm|humeur|moral|stress|fatigu|motiv|sport|repos|famille|ecran|écran|bien-?[eê]tre/i.test(`${kind} ${o.text}`)
    && !/accident|police|panne|urgence|h[oô]pital|a[ée]roport|vol\b|client/i.test(`${kind} ${o.text}`);
  const urgency = Math.max(1, Math.min(soft ? 2 : 3, Number(o.urgency) || 1));
  // Jamais deux fois le même sujet en 3 h, même « urgent » (le 28/10 : 4 alertes + appels pour un faux RDV)
  if (log.some(n => n.kind === kind && Date.now() - n.at < 3 * 3600_000)) return `tu (${kind} déjà dit)`;
  // Même type ignoré 2 fois de suite en 24 h → on se tait 24 h sur ce type (hors catégories fourre-tout)
  const lastSame = log.filter(n => n.kind === kind && Date.now() - n.at < 86_400_000).slice(-2);
  if (!/^(decision|autre)$/.test(kind) && lastSame.length === 2 && lastSame.every(n => n.reacted === false)) return `tu (${kind} ignoré 2× en 24 h)`;
  // 27/11 07h20 : « La Clio 4 arrive aujourd'hui… <client> attend » alors que sa location (23→26/11) était TERMINÉE la veille :
  // le modèle recopiait ses propres conseils ignorés d'hier. Garde code : client dont la location est finie (et sans autre en cours/à venir) = silence.
  const past = await supabase.from('bookings').select('client_name, start_date, end_date, status')
    .gte('end_date', localNow(Date.now() - 10 * 86_400_000).date).limit(60).then(r => (r.data ?? []) as Array<{ client_name: string; end_date: string; status: string }>, () => []);
  const words = (x: unknown) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(w => w.length >= 4);
  const live = new Set(past.filter(b => !/COMPLET|CANCEL|ANNUL|DONE|TERMIN/i.test(String(b.status)) && String(b.end_date).slice(0, 10) >= date).flatMap(b => words(b.client_name)));
  const finished = past.filter(b => /COMPLET|DONE|TERMIN/i.test(String(b.status)) || String(b.end_date).slice(0, 10) < date).flatMap(b => words(b.client_name)).filter(w => !live.has(w));
  const said = words(o.text);
  const ghost = finished.find(w => said.includes(w));
  if (ghost) return `tu (location finie : ${ghost})`;
  // Un conseil ignoré un autre jour ne revient pas recopié (≥ 50 % des mots identiques)
  const same = (a: string[], b: string[]) => { const B = new Set(b); return a.length > 0 && a.filter(w => B.has(w)).length / a.length >= 0.5; };
  if (log.some(n => n.reacted === false && localNow(n.at).date !== date && Date.now() - n.at < 3 * 86_400_000 && same(said, words(n.text)))) return 'tu (déjà dit un autre jour)';
  // 06/12 : jamais « tu es encore au travail / tu rentres ? » sur une position vieille, ou si le GPS dit maison au moment d'envoyer
  if (/\bwork\b|travail|rentre|toujours l[àa]|encore l[àa]/i.test(o.text) && /rentr|encore|toujours|affich/i.test(o.text)) {
    const nowWhere = (await kvJson<{ where: string } | null>('conscience:where', null))?.where ?? '';
    const fix = (await kvJson<{ last?: { t?: number } }>('gps:state', {})).last?.t;
    if (nowWhere === 'home' || (gpsStale(fix) && !(nowWhere === 'work' && await duringWork()))) return 'tu (position vieille ou déjà à la maison)';
  }
  // Au travail d'après le GPS → pas d'alerte « retard » (il est déjà là où il doit être)
  if (where === 'work' && /retard|rdv/i.test(kind)) return 'tu (au travail)';
  if (urgency < 3 && (night || familyQuiet || todayN >= MAX_PER_DAY)) return 'tu (limite)';
  // 27/12 : « nouvelles » et « conseil-business » ignorés à chaque fois (score −5) mais envoyés tous les jours → un par semaine, tant qu'il n'y répond pas
  if (urgency < 3 && tooIgnored(kind, scores, log)) return `tu (${kind} toujours ignoré : 1 par semaine)`;
  // … et jamais « décembre à 0 €, écris à tes anciens clients » quand aucune location n'est notée : c'est voulu (rentals-quiet.ts)
  if (urgency < 3 && /conseil|nouvelles/i.test(kind)) {
    const Q = await import('./rentals-quiet.js');
    if (Q.speaksOfEmptyRentals(o.text) && await Q.rentalsQuiet().catch(() => false)) return 'tu (pas de location : voulu)';
  }
  if (urgency < 3) { const why = clumsy(kind, o.text, hhmm) ?? V.notWorthIt({ kind, text: o.text, preuves: o.preuves }, seen); if (why) return `tu (${why})`; }
  if (/nouvelles/i.test(kind) && log.some(n => /nouvelles/i.test(n.kind) && localNow(n.at).date === date)) return 'tu (nouvelles déjà prises aujourd\'hui)';
  if (/conseil/i.test(kind) && urgency < 3 && (todayN >= 4 || log.some(n => Date.now() - n.at < 3 * 3600_000) || where === 'work')) return 'tu (conseil : trop tôt)';
  if (urgency < 2 && (scores[kind] ?? 0) <= -3) return `tu (${kind} ignoré d'habitude)`;
  if (urgency < 3 && await consciencePaused()) return 'tu (pause)';
  // 30/11 : une pub TikTok a déjà ses boutons (publier / 🎵 ma musique / ne pas publier) → la Conscience ne la relance pas
  if (urgency < 3 && /\bpub\b|tiktok/i.test(`${kind} ${o.text}`) && (await kvJson<Decision[]>(DEC_KEY, [])).some(d => /^🎬/.test(d.title) && Date.now() - d.at < 24 * 3600_000)) return 'tu (pub : ses boutons suffisent)';
  // 12/12 : le lit d'Ibrahim dit 3 fois en 24 h sous 3 noms (promesse, famille, décision) → on compare le SUJET, pas le nom du type
  if (urgency < 3) { const why = await import('./topic-guard.js').then(t => t.alreadyCovered(o.text!)).catch(() => null); if (why) return `tu (${why})`; }
  log.push({ id: uid(), at: Date.now(), kind, text: o.text, urgency });
  await kvPut(LOG, log.slice(-200));
  const icon = urgency === 3 ? '🚨' : '🧠';   // 🚨 = jamais coupé, même s'il a dit « stop » aux conseils (msg-tri.ts)
  if (o.options?.length) await createDecision(`${icon} ${o.text}`, o.options.map(x => ({ label: x.label, tool: x.tool, input: x.input })));
  else await tg(`${icon} ${o.text}`);
  if (urgency === 3 && !log.slice(0, -1).some(n => n.urgency === 3 && Date.now() - n.at < 6 * 3600_000)) {
    const { callOwner } = await import('../notifications/voice-call.js');
    await callOwner(o.text, 'kouider').catch(() => {});
  }
  return `parlé (${kind}, ${urgency})`;
}

export async function conscienceTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'status');
  if (a === 'useful' || a === 'useless') {
    const log = await kvJson<Nudge[]>(LOG, []);
    const n = log[log.length - 1];
    if (!n) return 'Aucun conseil récent.';
    await learn(n.kind, a === 'useful' ? 2 : -3);
    return a === 'useful' ? `👍 Noté, je t'en dirai plus sur « ${n.kind} ».` : `👌 Noté, je te parlerai beaucoup moins de « ${n.kind} ».`;
  }
  if (a === 'pause') { await kvPut('conscience:paused', Date.now() + (Number(input['hours']) || 4) * 3600_000); return `🤫 La Conscience se tait ${Number(input['hours']) || 4} h (sauf urgence).`; }
  if (a === 'resume') { await kvPut('conscience:paused', 0); return '🧠 La Conscience est de retour.'; }
  const log = (await kvJson<Nudge[]>(LOG, [])).slice(-8);
  const sc = await kvJson<Record<string, number>>(SCORES, {});
  return `🧠 La Conscience regarde tout toutes les 10 min et ne parle que si ça vaut la peine (max ${MAX_PER_DAY}/jour, la nuit seulement l'urgent).\nDerniers conseils :\n${log.map(n => `• ${localNow(n.at).hhmm} [${n.kind}] ${n.text.slice(0, 100)}${n.reacted === true ? ' 👍' : n.reacted === false ? ' (ignoré)' : ''}`).join('\n') || '—'}\nCe qu'il a appris : ${Object.entries(sc).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ') || 'rien encore'}`;
}

export async function consciencePaused(): Promise<boolean> {
  return Date.now() < Number(await kvJson<number>('conscience:paused', 0));
}
