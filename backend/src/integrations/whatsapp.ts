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

const BOOKING_PATTERNS = /louer|réserver|résa|location|disponible|dispo|prix|tarif|combien|book|reserve|rent|available|price|alquil|coche|precio|cu[aá]nto|حجز|أجرة|متاح|سعر|كراء/i;
const COMPLAINT_PATTERNS = /problème|plainte|réclamation|mauvais|déçu|remboursement|arnaque|escroquerie|problem|complaint|bad|disappointed|refund|مشكل|شكوى|راسلتكم|خذلتوني/i;

export function isBookingRequest(text: string): boolean {
  return BOOKING_PATTERNS.test(text);
}

export function isComplaint(text: string): boolean {
  return COMPLAINT_PATTERNS.test(text);
}

// ── WhatsApp géré manuellement — envoi désactivé ─────────────

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function sendWhatsApp(_to: string, _body: string): Promise<boolean> {
  console.log('[whatsapp] Disabled — WhatsApp managed manually by Kouider');
  return false;
}
