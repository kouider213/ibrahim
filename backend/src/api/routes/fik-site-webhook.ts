import { Router } from 'express';
import { env } from '../../config/env.js';
import { emitProactive } from '../../notifications/mobile-push.js';
import { autoCall } from '../../notifications/auto-call.js';
import { longDay } from '../../integrations/resa-suivi.js';
import { clientRisk } from '../../notifications/client-care.js';

const router = Router();

// POST /api/fik-site/notify
// Called by autolux-location site on new booking, review, etc.
// Auth: x-webhook-secret header
router.post('/notify', async (req, res) => {
  const secret = req.headers['x-webhook-secret'] as string | undefined;
  if (!secret || secret !== env.WEBHOOK_SECRET) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const { type, data } = req.body as {
    type: 'new_booking' | 'new_review' | 'booking_status' | string;
    data: Record<string, unknown>;
  };

  try {
    if (type === 'new_booking') {
      const msg = [
        `🚗 *Nouvelle réservation site Fik !*`,
        ``,
        `👤 ${data['client_name']} | 📞 ${data['client_phone']} | 🎂 ${data['client_age']} ans`,
        `🚙 ${data['car_name']}`,
        `📅 du ${longDay(String(data['start_date']))} au ${longDay(String(data['end_date']))}`,
        `💶 Total: ${data['total']}€`,
        data['notes'] ? `📝 ${data['notes']}` : null,
        ``,
        `⏳ En attente de confirmation — réponds OUI/NON à Dzaryx pour accepter`,
      ].filter(Boolean).join('\n');

      const risk = await clientRisk(String(data['client_name'] ?? ''), data['client_phone'] as string | undefined).catch(() => null);
      // 13/11 : le site envoie déjà la notif Telegram (boutons Accepter/Refuser) → ici seulement ce que Dzaryx ajoute
      if (risk?.text) emitProactive(`${msg}\n\n${risk.text}`, 'alert', risk.text, 'kouider');
      void autoCall(`site-booking:${data['client_name']}:${data['start_date']}:${data['car_name']}`,
        `Nouvelle réservation sur le site : ${data['client_name']}, ${data['car_name']}, du ${longDay(String(data['start_date']))} au ${longDay(String(data['end_date']))}, ${data['total']} euros.${risk?.spoken ? ` ${risk.spoken}` : ''} Tu l'acceptes ?`);
    } else if (type === 'immo_booking') {
      // 27/12 : demande de logement. Le site a déjà envoyé le Telegram à boutons ; s'il n'a pas pu, Dzaryx prévient lui-même.
      const msg = `🏠 Demande de logement : ${data['title']}\n👤 ${data['client_name']}\n📅 du ${longDay(String(data['start_date']))} au ${longDay(String(data['end_date']))}`;
      if (data['notified']) emitProactive(msg, 'info', msg, 'kouider');
      else await (await import('../../notifications/tg-outbox.js')).queueTelegramMessage(`${msg}\n\nDis « accepte la demande de ${data['client_name']} pour ce logement » ou « refuse ».`, undefined, 'kouider', undefined, true);
    } else if (type === 'new_review') {
      const msg = [
        `⭐ Nouvel avis (${data['rating']}/5) — *${data['client_name']}*`,
        `"${data['comment']}"`,
        `→ Dzaryx: "approuve l'avis de ${data['client_name']}" pour le publier`,
      ].filter(Boolean).join('\n');

      void msg;   // 13/11 : notif Telegram déjà envoyée par le site (submit-review) → pas de doublon
    } else if (type === 'booking_status') {
      // 02/01/2027 : « 💶 Acompte reçu » appuyé sur Telegram (sa confirmation WhatsApp est déjà sous le bouton) → ceux qui attendaient la même voiture
      if (data['status'] === 'DEPOSIT_PAID' && data['id']) void import('../../integrations/resa-suivi.js').then(m => m.depositReceived(String(data['id']), true)).catch(e => console.warn('[acompte]', e instanceof Error ? e.message : e));
      // Accepté par le bouton Telegram : le message porte déjà « 💶 Acompte reçu », Dzaryx ne le renvoie pas
      if (data['status'] === 'CONFIRMED' && data['id']) void import('../../integrations/resa-suivi.js').then(async m => { await m.markStep(String(data['id']), 'conf'); if (/bouton/.test(String(data['via'] ?? ''))) await m.markStep(String(data['id']), 'btn'); }).catch(() => {});
      // 13/11 : changé par Kouider lui-même (bouton Telegram / admin) → pas besoin de le lui redire
      if (!data['via']) { const msg = `📋 Réservation ${data['car_name']} / ${data['client_name']} → ${data['status']}`; emitProactive(msg, 'info', msg, 'kouider'); }
    } else {
      const msg = String(data['message'] ?? JSON.stringify(data));
      emitProactive(msg, 'info', msg, 'kouider');
    }

    void import('../../integrations/assoc-notifs.js').then(m => m.assocSoon()).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    console.error('[fik-site-webhook] Error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
