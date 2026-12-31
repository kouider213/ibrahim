import { accessState as assocScopeState, itemState, shareItem, openSection, closeAll, unshareKey, AccessError, type Kind as AccessKind } from '../../integrations/assoc-access.js';
import { getScope } from '../../auth/assoc-scope.js';
import { Router } from 'express';
import { randomInt } from 'crypto';
import { extractBearerToken } from '../../auth/tokens.js';
import {
  verifyPassword, setPassword, issueDeviceToken, revokeDeviceToken, revokeAllDevices,
  listDevices, legacyMobileAllowed, isBlocked, hasPassword, type DeviceActor,
} from '../../auth/device-auth.js';
import { requireMobileAuth } from '../middleware/auth.js';
import { codeRequired, sendCode, verifyCode } from '../../auth/login-code.js';
import { queueTelegramMessage } from '../../notifications/tg-outbox.js';
import { assocCfg, assocName } from '../../auth/associate.js';
import { assocConfigReady, updateAssocConfig } from '../../auth/associate-config.js';

// Connexion de l'app : identifiant + mot de passe vérifiés côté serveur → jeton propre à l'appareil.
// Anti-devinette : 5 échecs / 15 min par adresse IP, et 20 échecs / heure au total (puis blocage 1 h + alerte Telegram).

const router = Router();
// 30/11 : l'identifiant de l'associé suit son nom (Réglages › Associé) — « karim », « houaribof »…
const userFor = (u: string): DeviceActor | undefined => (u === 'kouider' ? 'kouider' : u === 'houari' ? 'houari' : u && u === assocCfg().login ? 'karim' : undefined);

const ipFails = new Map<string, number[]>();
let globalFails: number[] = [];
let lockedUntil = 0;
let lastBlockedAlert = 0;

function tooMany(ip: string): string | null {
  const now = Date.now();
  if (now < lockedUntil) return 'Trop d’essais. Connexion bloquée pendant une heure.';
  const mine = (ipFails.get(ip) ?? []).filter(t => now - t < 15 * 60_000);
  ipFails.set(ip, mine);
  if (mine.length >= 5) return 'Trop d’essais. Réessaie dans 15 minutes.';
  return null;
}

function recordFail(ip: string, user: string): void {
  const now = Date.now();
  ipFails.set(ip, [...(ipFails.get(ip) ?? []), now]);
  globalFails = [...globalFails.filter(t => now - t < 3_600_000), now];
  if (globalFails.length >= 20 && now >= lockedUntil) {
    lockedUntil = now + 3_600_000;
    void queueTelegramMessage(`🔐 Alerte : 20 mauvais mots de passe en une heure sur l'app Dzaryx (dernier essai : « ${user} »). Les nouvelles connexions sont bloquées 1 h ; tes appareils déjà connectés continuent de marcher.`).catch(() => {});
  }
}

// POST /api/auth/login { user, password, label? } → { token, actor }
router.post('/login', async (req, res) => {
  // Derrière le proxy Railway : la dernière adresse de X-Forwarded-For est celle ajoutée par le proxy (non falsifiable)
  const ip = String(req.headers['x-forwarded-for'] ?? '').split(',').map(x => x.trim()).filter(Boolean).pop() ?? req.ip ?? 'unknown';
  const blocked = tooMany(ip);
  if (blocked) { res.status(429).json({ error: blocked }); return; }

  const body = (req.body ?? {}) as { user?: string; password?: string; label?: string; code?: string };
  await assocConfigReady;
  const actor = userFor(String(body.user ?? '').toLowerCase().replace(/\s+/g, '').trim());
  const password = String(body.password ?? '');
  if (!actor || !password || !(await verifyPassword(actor, password))) {
    recordFail(ip, String(body.user ?? '').slice(0, 30));
    res.status(401).json({ error: 'Identifiants incorrects' });
    return;
  }

  if (isBlocked(actor)) {
    if (Date.now() - lastBlockedAlert > 3_600_000) {
      lastBlockedAlert = Date.now();
      void queueTelegramMessage(`🔒 ${assocName()} a essayé de se connecter à l’app, mais il n’est pas associé actif (Réglages › Associé).`).catch(() => {});
    }
    res.status(403).json({ error: 'Ton accès à l’app est suspendu pour le moment. Vois avec Kouider.' });
    return;
  }

  const label = String(body.label ?? req.headers['user-agent'] ?? 'appareil').slice(0, 80);
  // 31/12 : le compte du propriétaire ouvre TOUT (argent, clients, santé) → mot de passe + code reçu sur son Telegram
  if (actor === 'kouider' && codeRequired()) {
    try {
      const code = String(body.code ?? '').trim();
      if (!code) { res.status(401).json({ needCode: true, error: await sendCode(label.replace(/\s*—.*$/, '')) }); return; }
      const v = await verifyCode(code);
      if (v !== 'ok') {
        recordFail(ip, 'code');
        res.status(401).json({ needCode: true, error: v === 'faux' ? 'Ce code n’est pas le bon.' : 'Ce code n’est plus valable. Demande un nouveau code.' });
        return;
      }
    } catch (err) { console.error('[auth] code', err); res.status(503).json({ error: 'Impossible d’envoyer le code pour le moment, réessaie dans une minute.' }); return; }
  }
  const token = await issueDeviceToken(actor, label);
  console.log(`[auth] connexion ${actor} — ${label}`);
  if (actor === 'karim') {
    const n = listDevices('karim').filter(d => !d.label.startsWith('service:')).length;
    void queueTelegramMessage(`🔑 ${assocName()} vient de se connecter à l’app (${label.replace(/\s*—.*$/, '')}) · ${n} appareil${n > 1 ? 's' : ''} connecté${n > 1 ? 's' : ''}. Tu peux le désactiver dans Réglages › Associé.`).catch(() => {});
  }

  if (actor === 'kouider') void queueTelegramMessage(`🔐 Nouvel appareil connecté à ton app Dzaryx : ${label.replace(/\s*—.*$/, '')}. Si ce n’est pas toi : Réglages, Appareils connectés, déconnecte-le.`).catch(() => {});

  res.json({ token, actor });
});

// GET /api/auth/me → { actor }
router.get('/me', requireMobileAuth, (req, res) => {
  const c = assocCfg();   // 30/11 : nom de l'associé + actif (l'app affiche son nom, cache le 50/50 s'il est inactif)
  res.json({ actor: req.mobileActor?.id, legacy: legacyMobileAllowed(), associate: req.mobileActor?.id === 'karim'
    ? { name: c.name, login: c.login, active: c.active, since: c.since, menu: c.fik_off ? [] : getScope().open, ...(c.fik_off ? { lite: true } : {}) }   // 20/12 : réglage « FIK à moi seul » = discussion seule
    : { name: c.name, login: c.login, active: c.active && !c.fik_off, since: c.since, ...(c.fik_off ? { fik_off: true } : {}) } });   // Kouider : pas de boutons de partage avec ce réglage
});

// 18/12 soir : ce que l'associé voit (assoc-access.ts). GET = état ; POST { section, open } | { kind, id, mode: 'voir'|'50'|null } | { remove } | { closeAll: true }
const scopeFail = (res: import('express').Response, err: unknown) => { res.status(err instanceof AccessError ? 400 : 500).json({ error: err instanceof Error ? err.message : String(err) }); };
router.get('/assoc-scope', requireMobileAuth, async (req, res) => {
  if (!kouiderOnly(req)) { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  try { res.json(req.query['kind'] ? await itemState(String(req.query['kind']) as AccessKind, String(req.query['id'] ?? '')) : await assocScopeState()); } catch (err) { scopeFail(res, err); }
});
router.post('/assoc-scope', requireMobileAuth, async (req, res) => {
  if (!kouiderOnly(req)) { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const mode = b['mode'] === '50' ? '50' as const : b['mode'] === 'voir' ? 'voir' as const : null;
    const message = b['closeAll'] === true ? await closeAll() : b['remove'] ? await unshareKey(String(b['remove'])) : b['section'] ? await openSection(String(b['section']), b['open'] === true)
      : (await shareItem(String(b['kind']) as AccessKind, String(b['id'] ?? ''), mode)).message;
    res.json({ message, state: await assocScopeState() });
  } catch (err) { scopeFail(res, err); }
});

// POST /api/auth/password { current, next, logoutOthers? } — changer son mot de passe
router.post('/password', requireMobileAuth, async (req, res) => {
  const actor = req.mobileActor?.id as DeviceActor;
  const { current, next, logoutOthers } = (req.body ?? {}) as { current?: string; next?: string; logoutOthers?: boolean };
  if (!next || next.length < 6) { res.status(400).json({ error: 'Le nouveau mot de passe doit faire au moins 6 caractères.' }); return; }
  if (!current || !(await verifyPassword(actor, current))) { res.status(401).json({ error: 'Mot de passe actuel incorrect' }); return; }
  await setPassword(actor, next);
  const n = logoutOthers ? await revokeAllDevices(actor, extractBearerToken(req) ?? undefined) : 0;
  res.json({ ok: true, loggedOut: n });
});

// POST /api/auth/logout — déconnecte cet appareil
router.post('/logout', requireMobileAuth, async (req, res) => {
  const token = extractBearerToken(req) ?? '';
  res.json({ ok: await revokeDeviceToken(token) });
});

// GET /api/auth/devices — appareils connectés (Kouider voit tout)
router.get('/devices', requireMobileAuth, (req, res) => {
  const actor = req.mobileActor?.id as DeviceActor;
  const list = listDevices(actor === 'kouider' ? undefined : actor)
    .map(d => ({ id: d.h.slice(0, 10), actor: d.actor, label: d.label, created: d.created, last: d.last ?? null }));
  res.json({ devices: list });
});

// ── 29/11 : Réglages › Accès de Karim (Kouider seulement) ───────────────────────────────────
const APP_URL = 'https://kouider213.github.io/ibrahim/';
const kouiderOnly = (req: { mobileActor?: { id?: string } }) => req.mobileActor?.id === 'kouider';

async function accessState() {
  const devs = listDevices('karim').filter(d => !d.label.startsWith('service:'))
    .map(d => ({ id: d.h.slice(0, 10), label: d.label, created: d.created, last: d.last ?? null }));
  const c = assocCfg();
  return { appUrl: APP_URL, user: c.login, name: c.name, lien: c.lien, active: c.active, fik_off: c.fik_off === true, since: c.since, periods: c.periods, blocked: isBlocked('karim'), hasPassword: await hasPassword('karim'), devices: devs };
}

// Mot de passe facile à dicter / taper sur iPhone : fik-1234-5678
function newPassword(): string {
  const d = () => String(randomInt(1000, 10000));
  return `fik-${d()}-${d()}`;
}

// GET /api/auth/access → état de l'accès de Karim
router.get('/access', requireMobileAuth, async (req, res) => {
  if (!kouiderOnly(req)) { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  res.json(await accessState());
});

// POST /api/auth/access { action: 'block' | 'unblock' | 'new_password' | 'logout' }
//  - block        : bloque Karim + déconnecte tous ses appareils
//  - unblock      : redonne l'accès (même mot de passe)
//  - new_password : nouveau mot de passe (renvoyé UNE fois pour le partager), débloque, déconnecte ses anciens appareils
//  - logout       : déconnecte ses appareils sans bloquer
router.post('/access', requireMobileAuth, async (req, res) => {
  if (!kouiderOnly(req)) { res.status(403).json({ error: 'Réservé à Kouider' }); return; }
  const action = String((req.body ?? {}).action ?? '');
  let password: string | undefined;
  let loggedOut = 0;
  let notes: string[] = [];
  // 30/11 : bouton associé actif / inactif + nom (« block / unblock » = désactiver / activer, gardés pour les anciennes apps)
  if (action === 'config' || action === 'block' || action === 'unblock') {
    const b = (req.body ?? {}) as { active?: boolean; name?: string; lien?: string; since?: string; newPerson?: boolean };
    const r = await updateAssocConfig(action === 'config' ? b : { active: action === 'unblock' });
    loggedOut = r.loggedOut; notes = r.notes;
  }
  else if (action === 'logout') loggedOut = await revokeAllDevices('karim');
  else if (action === 'new_password') {
    password = newPassword();
    await setPassword('karim', password);
    if (!assocCfg().active) await updateAssocConfig({ active: true });
    loggedOut = await revokeAllDevices('karim');
  } else if (action !== 'config' && action !== 'block' && action !== 'unblock') { res.status(400).json({ error: 'action inconnue' }); return; }
  console.log(`[auth] associé (${assocName()}) : ${action}${loggedOut ? ` (${loggedOut} appareil(s) déconnecté(s))` : ''}`);
  res.json({ ...(await accessState()), loggedOut, notes, ...(password ? { password } : {}) });
});

export default router;
