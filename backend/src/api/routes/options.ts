import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { visibleCats, OptionError, publicList, optionChoices, getPrefs, setPref, runOption, type Who } from '../../integrations/options-fik.js';

// Page OPTIONS (18/12) : Kouider + son associé (filtré par le contexte associé). Lecture seule, sauf favoris / envoi automatique.
const router = Router();
router.use(requireMobileAuth, (req, res, next) => {
  if (!['kouider', 'karim'].includes(req.mobileActor?.id ?? '')) { res.status(403).json({ error: 'Réservé à Kouider et son associé' }); return; }
  next();
});
const who = (req: import('express').Request) => req.mobileActor!.id as Who;
const fail = (res: import('express').Response, e: unknown) => {
  if (e instanceof OptionError) { res.status(400).json({ error: e.message }); return; }
  console.error('[options]', e instanceof Error ? e.message : e);
  res.status(500).json({ error: 'Cette option n\'a pas pu se terminer. Réessaie dans un instant.' });
};
router.get('/', async (req, res) => { try { const [prefs, choices] = await Promise.all([getPrefs(who(req)), optionChoices()]); res.json({ cats: visibleCats(), options: publicList(), prefs, choices, canAuto: who(req) === 'kouider' }); } catch (e) { fail(res, e); } });
router.post('/run', async (req, res) => { try { const b = (req.body ?? {}) as { id?: unknown; args?: unknown }; res.json(await runOption(String(b.id ?? ''), b.args && typeof b.args === 'object' ? b.args as Record<string, unknown> : {})); } catch (e) { fail(res, e); } });
router.post('/prefs', async (req, res) => {
  try {
    const b = (req.body ?? {}) as { id?: unknown; fav?: unknown; auto?: unknown };
    res.json({ prefs: await setPref(who(req), String(b.id ?? ''), { ...(typeof b.fav === 'boolean' ? { fav: b.fav } : {}), ...(b.auto === null || b.auto === 'jour' || b.auto === 'lundi' ? { auto: b.auto } : {}) }) });
  } catch (e) { fail(res, e); }
});
export default router;
