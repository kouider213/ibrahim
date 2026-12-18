import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { ASSOCIATE_ID } from '../../auth/associate.js';
import { notifView, markNotifsRead, setNotifPrefs, notifyAssociate } from '../../integrations/assoc-notifs.js';

// 18/12 : la page Notifications de l'associé (lui seul : ses notifs, ses réglages)
const router = Router();
router.use(requireMobileAuth, (req, res, next) => { if (req.mobileActor?.id !== ASSOCIATE_ID) { res.status(403).json({ error: 'Réservé à l\'associé' }); return; } next(); });
const go = (f: (req: import('express').Request) => Promise<unknown>) => async (req: import('express').Request, res: import('express').Response) => {
  try { res.json(await f(req)); } catch (e) { console.error('[assoc-notifs]', e instanceof Error ? e.message : e); res.status(500).json({ error: 'Pas enregistré, réessaie.' }); }
};
router.get('/', go(() => notifView()));
router.post('/read', go(async req => { await markNotifsRead(req.body?.id ? String(req.body.id) : undefined); return { ok: true }; }));
router.post('/prefs', go(async req => ({ prefs: await setNotifPrefs((req.body ?? {}) as Record<string, unknown>) })));
router.post('/test', go(async () => ({ ok: await notifyAssociate({ kind: 'equipe', title: 'Tes notifications marchent', body: 'Tu seras prévenu ici pour tout ce qui concerne FIK.', page: 'notifs' }) })));
export default router;
