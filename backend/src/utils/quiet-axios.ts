/** 19/12/2026 : une erreur réseau affichée telle quelle écrivait toute la demande dans les journaux, clé ou jeton d'accès compris. On ne garde que l'essentiel. */
import axios from 'axios';
import { inspect } from 'node:util';

export function axiosLine(e: unknown): string {
  const x = e as { message?: string; code?: string; config?: { method?: string; url?: string; baseURL?: string }; response?: { status?: number } };
  let host = ''; try { host = new URL(x.config?.url ?? '', x.config?.baseURL).host; } catch { /* adresse absente */ }   // jamais le chemin ni les paramètres : une clé s'y trouve parfois
  return `AxiosError ${[x.response?.status, x.code, x.config?.method?.toUpperCase(), host].filter(Boolean).join(' ')}${x.message ? ` : ${x.message.replace(/https?:\/\/\S+/g, '…').slice(0, 160)}` : ''}`;
}
Object.defineProperty(axios.AxiosError.prototype, inspect.custom, { value(this: unknown) { return axiosLine(this); }, configurable: true });
