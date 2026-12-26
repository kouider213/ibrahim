// ── Language detection ────────────────────────────────────────

export type Lang = 'ar' | 'fr' | 'en';

export function detectLanguage(text: string): Lang {
  // Arabic Unicode block
  if (/[؀-ۿ]/.test(text)) return 'ar';
  // English keywords / pattern
  if (/\b(hi|hello|hey|i |my |please|book|want|need|the |is |are |have)\b/i.test(text)) return 'en';
  return 'fr';
}

// ── Intent detection helpers ──────────────────────────────────

export { isBookingRequest, isComplaint } from './client-signals.js';

// ── WhatsApp géré manuellement — envoi désactivé ─────────────

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function sendWhatsApp(_to: string, _body: string): Promise<boolean> {
  console.log('[whatsapp] Disabled — WhatsApp managed manually by Kouider');
  return false;
}
