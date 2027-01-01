// 01/01/2027 — 31/12 : Dzaryx avait réécrit la réponse dans le chat, Kouider a dit « Oui », et l'envoi a été refusé (« ce texte n'est pas celui
// qu'il a relu ») : le texte montré à l'écran n'était enregistré que s'il passait par l'outil. Ici, on regarde ce qu'il a VRAIMENT eu sous les yeux.
import { supabase } from './supabase.js';
import { stripCtx } from './strip-ctx.js';

export interface Turn { role: string; content: string; created_at: string }
/** Même texte, à la mise en forme près (gras, citations, guillemets, apostrophes, espaces). Un mot changé = un autre texte. */
export const sameKey = (t: string): string => t.normalize('NFC').replace(/[’`´]/g, "'").replace(/[«»"“”*_>]/g, '').replace(/^\s*-{3,}\s*$/gm, ' ').replace(/\s+/g, ' ').trim();
const OUI = /^(oui|ouais|ok(?:ay)?|d'accord|vas[- ]?y|envoie(?:[- ]?(?:le|la|lui))?|c'est bon|parfait|nickel|go|yes|wah|ih|1)\b/i, NON = /\b(non|pas|attends?|change[rz]?|modifie[rz]?|enl[èe]ve|rajoute|ajoute|plut[oô]t|mais|annule)\b/i;
/** Le dernier message de Dzaryx (20 min max) contenait ce texte exact pour CE client, et Kouider vient de répondre oui. */
export function reluDansLeChat(turns: Turn[], chat: string, text: string, now = Date.now()): boolean {
  const l = [...turns].sort((a, b) => a.created_at.localeCompare(b.created_at)), i = l.map(t => t.role).lastIndexOf('assistant'), shown = l[i], yes = l.slice(i + 1).filter(t => t.role === 'user');
  if (!shown || yes.length !== 1 || now - Date.parse(shown.created_at) > 20 * 60_000) return false;
  const said = stripCtx(yes[0]!.content).trim(); if (said.length > 60 || !OUI.test(said) || NON.test(said)) return false;
  const key = sameKey(text); if (key.length < 8 || !sameKey(shown.content).includes(key)) return false;
  const d = chat.replace(/\D/g, '');
  return d.length >= 9 ? shown.content.replace(/\D/g, '').includes(d.slice(-9)) : chat.trim().length > 2 && shown.content.toLowerCase().includes(chat.trim().toLowerCase());
}
export async function vientDeRelire(chat: string, text: string): Promise<boolean> {
  const { data, error } = await supabase.from('conversations').select('role, content, created_at').eq('session_id', 'voice_kouider').gte('created_at', new Date(Date.now() - 30 * 60_000).toISOString()).order('created_at', { ascending: false }).limit(6);
  return !error && reluDansLeChat((data ?? []) as Turn[], chat, text);
}
