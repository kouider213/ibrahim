// 03/12 : par quel canal Kouider parle en ce moment (Telegram écrit, appel, Siri, app) — suit tous les await du tour.
// Sert aux outils qui ENVOIENT quelque chose (envoie_moi) : sur Telegram → album dans Telegram ; dans l'app → images
// dans la réponse du chat ; en appel / Siri / bouton Action → envoyé par écrit sur Telegram (il ne peut pas voir une voix).
import { AsyncLocalStorage } from 'async_hooks';

export type TurnChannel = 'telegram' | 'call' | 'siri' | 'app';
interface TurnStore { ch: TurnChannel; media: string[]; said?: string }
const als = new AsyncLocalStorage<TurnStore>();

export function runInChannel<T>(ch: TurnChannel, fn: () => T): T { return als.run({ ch, media: [] }, fn); }
export const turnChannel = (): TurnChannel | undefined => als.getStore()?.ch;

/** 19/12 : SES mots de ce tour (sans les blocs de contexte) — un outil santé vérifie que ce qu'il note vient vraiment de lui. */
export function setTurnSaid(text: string): void { const st = als.getStore(); if (st) st.said = text; }
export const turnSaid = (): string | undefined => als.getStore()?.said;

/** Lignes média (« 📹 url ») à garantir dans la réponse du chat de l'app. */
export function addTurnMedia(lines: string[]): void { als.getStore()?.media.push(...lines); }

/** Ajoute à la réponse les lignes média que le cerveau aurait oublié de recopier. */
export function withTurnMedia(text: string): string {
  const st = als.getStore();
  if (!st || !st.media.length || typeof text !== 'string') return text;
  const missing = st.media.filter(l => { const u = /(https?:\/\/\S+)/.exec(l)?.[1]; return u ? !text.includes(u) : false; });
  return missing.length ? `${text.trim()}\n\n${missing.join('\n')}` : text;
}
