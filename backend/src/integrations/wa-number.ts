import { kvGet, kvSet } from './app-store.js';
import { isCloudPcOnline, cloudEmit } from '../actions/handlers/cloudpc-relay.js';
import { OLD_WA_KEY, loadRules } from './rental-rules.js';
import { phoneShow } from './agencies-core.js';
import { getContact } from './company.js';

// CHANGER DE NUMÉRO WHATSAPP (Kouider 26/12). Deux choses différentes : le numéro AFFICHÉ (MA SOCIÉTÉ → site, documents, réponses)
// et le compte RELIÉ au PC cloud (celui que Dzaryx lit et d'où il répond). Ici on compare les deux et on relie le nouveau.
export const NUMBER_KEY = 'wa:web:number', SWITCH_KEY = 'wa:switched', CODE_KEY = 'wa:link:code';
export const digits = (s: unknown): string => String(s ?? '').replace(/\D/g, '');
const WEEK = 7 * 86_400;

export interface WaLink { online: boolean; connected: boolean; number: string; shown: string; public: string; publicShown: string; same: boolean | null; code: string }
/** Compte relié ↔ numéro affiché. same = null quand on ne sait pas (jamais une fausse alerte). */
export function compareWa(online: boolean, connected: boolean, number: string, pub: string, code = ''): WaLink {
  const n = connected ? digits(number) : '', p = digits(pub);
  return { online, connected, number: n, shown: phoneShow(n), public: p, publicShown: phoneShow(p), same: n && p ? n === p : null, code: connected && n === p ? '' : code };
}
export async function waLink(live = false): Promise<WaLink> {
  const online = isCloudPcOnline(), pub = (await getContact()).whatsapp;
  if (live && online) {
    const s = await cloudEmit<{ ok: boolean; logged_in?: boolean; number?: string | null }>('cloud:wa', { action: 'status' }, 45_000).catch(() => null);
    if (s?.ok) await noteWaState(!!s.logged_in, s.number);
  }
  const [on, num, code] = await Promise.all([kvGet('wa:web:logged_in'), kvGet(NUMBER_KEY), kvGet(CODE_KEY)]);
  return compareWa(online, on !== '0', num ?? '', pub, code ?? '');
}

/** Compte relié vu par le PC cloud. Autre numéro qu'avant → pendant 7 jours, aucune réponse envoyée seule (tout le monde semblerait « nouveau »). */
export async function noteWaState(loggedIn: boolean, number?: string | null): Promise<boolean> {
  await kvSet('wa:web:logged_in', loggedIn ? '1' : '0');
  const n = digits(number); if (!loggedIn || !n) return false;
  const was = digits(await kvGet(NUMBER_KEY).catch(() => ''));
  if (was === n) return false;
  if (was) { await kvSet(SWITCH_KEY, new Date().toISOString(), WEEK); await rememberOldWa(was); }
  await kvSet(NUMBER_KEY, n); await kvSet(CODE_KEY, '', 60);
  return !!was;
}
/** L'ancien numéro reste « à nous » : jamais pris pour un client. */
export async function rememberOldWa(n: string): Promise<void> {
  const d = digits(n); if (d.length < 9) return;
  const l = JSON.parse((await kvGet(OLD_WA_KEY).catch(() => null)) ?? '[]') as string[];
  if (!l.includes(d)) { await kvSet(OLD_WA_KEY, JSON.stringify([...l, d].slice(-10))); await loadRules(true).catch(() => {}); }
}

export const LINK_HOW = 'WhatsApp Business → Paramètres → Appareils connectés → Connecter un appareil → « Connecter plutôt avec un numéro de téléphone »';
/** Demande le code pour le numéro affiché dans MA SOCIÉTÉ. Un AUTRE compte relié n'est débranché que si change = true. */
export async function linkWa(change: boolean, phone?: string): Promise<{ code?: string; already?: boolean; needChange?: string; error?: string; phone: string }> {
  const target = digits(phone) || digits((await getContact()).whatsapp);
  if (!isCloudPcOnline()) return { phone: target, error: 'Le PC cloud ne répond pas : réessaie dans quelques minutes.' };
  const r = await cloudEmit<{ ok: boolean; error?: string; code?: string; logged_in?: boolean; number?: string | null }>('cloud:wa', { action: 'link_code', phone: `+${target}`, switch: change }, 280_000)
    .catch(e => ({ ok: false, error: e instanceof Error ? e.message : String(e) }) as { ok: boolean; error?: string; code?: string; logged_in?: boolean; number?: string | null });
  if (!r.ok) return { phone: target, error: r.error ?? 'pas de code' };
  if (r.logged_in) {
    await noteWaState(true, r.number);
    return !r.number || digits(r.number) === target ? { phone: target, already: true } : { phone: target, needChange: digits(r.number) };
  }
  if (!r.code) return { phone: target, error: 'pas de code' };
  await kvSet('wa:web:logged_in', '0'); await kvSet(CODE_KEY, r.code, 30 * 60);
  return { phone: target, code: r.code };
}
