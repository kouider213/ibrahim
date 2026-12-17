/**
 * Message Normalizer — Conversation Engine V2
 * Normalize + fuzzy-correct user messages before intent detection.
 * No external deps — pure string logic.
 */

import { stripCtx } from '../integrations/strip-ctx.js';

// ── Typo corrections (French / Darija / Business) ────────────────────────────

const TYPO_MAP: Record<string, string> = {
  // Documents
  'paseport':       'passeport',
  'pasport':        'passeport',
  'passaport':      'passeport',
  'passepoort':     'passeport',
  'passeprt':       'passeport',
  'permi':          'permis',
  'permiss':        'permis',
  'permist':        'permis',
  // Réservation
  'réseravtion':    'réservation',
  'reservation':    'réservation',
  'resrvation':     'réservation',
  'reservaton':     'réservation',
  'réservaton':     'réservation',
  'resarvation':    'réservation',
  'resa':           'réservation',
  'reza':           'réservation',
  // Disponibilité
  'dispo':          'disponible',
  'disponibl':      'disponible',
  'disponiblee':    'disponible',
  // Voitures
  'beringo':        'berlingo',
  'brlingo':        'berlingo',
  'jougger':        'jogger',
  'sandaro':        'sandero',
  'sanderos':       'sandero',
  'creeta':         'creta',
  'jumpee':         'jumpy',
  'jumpyy':         'jumpy',
  // Paiement
  'payement':       'paiement',
  'paiment':        'paiement',
  'peyement':       'paiement',
  // Client
  'cleint':         'client',
  'clinet':         'client',
  // WhatsApp
  'whatsap':        'whatsapp',
  'watsapp':        'whatsapp',
  'wattsapp':       'whatsapp',
  // SMS / chat algérien
  'stp':            's\'il te plaît',
  'svp':            's\'il vous plaît',
  'jsp':            'je sais pas',
  'bcp':            'beaucoup',
  'tt':             'tout',
  'mnt':            'maintenant',
  'dc':             'donc',
  'pk':             'pourquoi',
  'pcq':            'parce que',
  'tjrs':           'toujours',
  'qd':             'quand',
  'ke':             'que',
  'dac':            'd\'accord',
  'dak':            'd\'accord',
  'jpp':            'j\'en peux plus',
  'jvp':            'je veux pas',
  'cmt':            'comment',
  'koi':            'quoi',
  'ouai':           'oui',
  'wai':            'oui',
};

// ── Synonym expansion ─────────────────────────────────────────────────────────

// 17/12 : table vidée de tout ce qui changeait le SENS de ses phrases avant le cerveau : « ma montre » → « ma affiche »,
// « mon bilan » → « mon rapport financier », « la balance » → « la envoie », « 200 pièces » → « 200 documents »,
// « ma carte » → « mon document », « j'ai pris la prise » → « indisponible », « clients » → « client ». Le cerveau comprend ses mots tels quels.
const SYNONYM_MAP: Record<string, string> = {
  "ouvre-le":       "ouvre",
  "lance-le":       "lance",
};

// ── Short-message expansion ───────────────────────────────────────────────────
// Maps ultra-short messages to clearer intent when no pending action exists

// 17/12 : « oui » → « oui, confirme » et « non » → « non, annule » retirés (« tu as mal au dos ? — non » devenait une annulation)
const SHORT_EXPAND: Record<string, string> = {
  'le vrai':    'envoie l\'original',
  'l\'original':'envoie l\'original',
  'l\'original doc': 'envoie le document original',
};

// ── Normalizer pipeline ───────────────────────────────────────────────────────

export interface NormalizedMessage {
  original:  string;
  normalized: string;
  own:       string;   // ses mots seuls, sans les blocs de contexte
  corrections: string[];
  isShort:   boolean;
}

export function normalizeMessage(raw: string): NormalizedMessage {
  const original = raw;
  // 17/12 : seulement SES mots — les blocs [Notifications…], [Contexte…] ajoutés devant restent intacts
  // (« prise » y devenait « indisponible ») et ne font plus croire que le message est long.
  const own = stripCtx(raw), whole = raw.trimEnd();
  const prefix = own && whole.endsWith(own) ? whole.slice(0, whole.length - own.length) : '';
  let text = prefix || !whole.startsWith('[') ? own : whole;
  const corrections: string[] = [];

  // 1. Normalize whitespace
  text = text.replace(/[^\S\n]+/g, ' ');

  // 2. Detect short message
  const isShort = text.split(/\s+/).length <= 3;

  // 3. Typo correction (word by word)
  const words = text.split(/(\s+)/);   // séparateurs gardés : ses retours à la ligne restent
  const fixedWords = words.map(word => {
    const lower = word.toLowerCase().replace(/[.,!?;:]+$/, '');
    if (TYPO_MAP[lower]) {
      corrections.push(`${lower} → ${TYPO_MAP[lower]}`);
      return word.replace(lower, TYPO_MAP[lower]);
    }
    return word;
  });
  text = fixedWords.join('');

  // 4. Synonym expansion (phrase-level, longest match first)
  const synonymEntries = Object.entries(SYNONYM_MAP).sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of synonymEntries) {
    const re = new RegExp(`\\b${escapeRegex(from)}\\b`, 'gi');
    if (re.test(text)) {
      text = text.replace(re, to);
      corrections.push(`${from} → ${to}`);
    }
  }

  // 5. Short-message expansion (exact match)
  const lowerText = text.toLowerCase().trim();
  if (isShort && SHORT_EXPAND[lowerText]) {
    corrections.push(`[short] "${lowerText}" → "${SHORT_EXPAND[lowerText]}"`);
    text = SHORT_EXPAND[lowerText];
  }

  return { original, normalized: prefix + text, own: text, corrections, isShort };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
