/**
 * WhatsApp Language Detector
 * Détecte: français, arabe (MSA + darija), anglais
 */

export type ClientLanguage = 'fr' | 'ar' | 'en';

const ARABIC_PATTERN  = /[\u0600-\u06FF\u0750-\u077F]/;
const FRENCH_WORDS    = /\b(bonjour|bonsoir|salut|merci|voiture|louer|location|prix|disponible|réserver|réservation|combien|quand|comment|quel|madame|monsieur|svp|stp|besoin|voudrais|souhaite)\b/i;
const ENGLISH_WORDS   = /\b(hello|hi|good|morning|evening|car|rent|rental|price|available|booking|reserve|how|what|when|please|thanks|thank you|want|need|would like)\b/i;
const DARIJA_WORDS    = /\b(salam|wach|bghit|tswir|krahti|dyal|hna|labas|wakha|mzyan|chhal|kifach|wayn|ana|nta|nti|radi|kayn|baghit|hadi|hadak|chno|3ndek|3ndi|rani|bghit)\b/i;

export function detectLanguage(text: string): ClientLanguage {
  // Arabe (MSA ou darija script arabe)
  if (ARABIC_PATTERN.test(text)) return 'ar';

  // Darija en caractères latins
  if (DARIJA_WORDS.test(text)) return 'ar';

  // Français
  if (FRENCH_WORDS.test(text)) return 'fr';

  // Anglais
  if (ENGLISH_WORDS.test(text)) return 'en';

  // Défaut: français (clientèle algérienne)
  return 'fr';
}
