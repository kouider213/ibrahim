/**
 * 28/11 (veille hebdo, idée Hermes Agent « /rewind » : corriger un message et le renvoyer) :
 * Kouider modifie un message dans Telegram → tgcall renvoie la version corrigée avec la note
 * « [Message CORRIGÉ : … Avant : « … ». …] » (edit_body dans tgcall/dzaryx_tg.py).
 * Crash-test du 28/11 : le cerveau gratuit créait un 2e rappel (21h) à côté de celui de 20h — et aucun outil
 * ne permet d'annuler un rappel. Le CODE s'en charge : pendant un tour de correction, un nouveau rappel
 * remplace ceux créés dans la même conversation juste avant (sur l'ancienne version).
 */
export const CORRECTION_MARK = /\[Message CORRIG[ÉE]\s*:/i;   // pas d’ancre : call.ts peut mettre d’autres notes devant
const WINDOW_MS = 5 * 60_000;          // durée max d'un tour de correction
export const REPLACE_LOOKBACK_MS = 20 * 60_000;   // rappels créés ≤ 20 min avant la correction (le message est modifiable ≤ 15 min)

const marks = new Map<string, number>();

export function markCorrectionTurn(sessionId: string | undefined, userMessage: string): void {
  if (!sessionId) return;
  if (CORRECTION_MARK.test(userMessage)) marks.set(sessionId, Date.now());
  else marks.delete(sessionId);   // message normal suivant : plus une correction
}

/** Heure de début du tour de correction en cours pour cette conversation, sinon null. */
export function correctionStartedAt(sessionId: string | undefined): number | null {
  if (!sessionId) return null;
  const t = marks.get(sessionId);
  if (!t) return null;
  if (Date.now() - t > WINDOW_MS) { marks.delete(sessionId); return null; }
  return t;
}
