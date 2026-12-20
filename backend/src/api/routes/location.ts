import { Router } from 'express';
import { requireMobileAuth } from '../middleware/auth.js';
import { storeLocation, getLocation } from '../../integrations/location.js';

const router = Router();

// POST /api/location — store actor's GPS position
router.post('/', requireMobileAuth, async (req, res) => {
  const { lat, lng } = req.body as { lat?: number; lng?: number };
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    res.status(400).json({ ok: false, error: 'lat and lng required as numbers' });
    return;
  }
  const actorId = req.mobileActor!.id;
  try {
    const loc = await storeLocation(actorId, lat, lng);
    // 20/12 : ouvrir l'app en Algérie suffit à allumer le mode (avant : seulement la position en direct de Telegram)
    if (actorId === 'kouider') void import('../../integrations/gps-life.js').then(m => m.oranSwitch({ lat, lng, t: Date.now() })).catch(e => console.warn('[algerie] position app', (e as Error).message));
    res.json({ ok: true, location: loc });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/location — get actor's last known position
router.get('/', requireMobileAuth, async (req, res) => {
  const actorId = req.mobileActor!.id;
  try {
    const loc = await getLocation(actorId);
    res.json({ ok: true, location: loc });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
