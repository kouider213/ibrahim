/**
 * 30/11 : réglage de l'associé FIK (Réglages › Associé, Kouider seulement).
 *
 * Un seul bouton : ACTIF → l'associé se connecte, voit FIK depuis le jour d'activation, et le bénéfice des affaires
 * créées pendant qu'il est actif est partagé 50/50. INACTIF → bloqué, déconnecté, aucun partage : Kouider seul.
 * Le nom (et donc l'identifiant de connexion) se change : « Karim », « Houari bof » ou un autre.
 * Changer de PERSONNE : ses appareils sont déconnectés, son mot de passe effacé, ses conversations et les
 * messages d'équipe de l'ancien sont mis de côté (le nouveau ne les voit jamais).
 */
import { kvGetStrict, kvSet } from '../integrations/app-store.js';
import { assocCfg, _setAssocCfg, DEFAULT_ASSOC, algToday, type AssocConfig } from './associate.js';
import { setBlocked, revokeAllDevices, isBlocked } from './device-auth.js';

const KEY = 'assoc:config';
let loaded = false;

/** Identifiant de connexion tiré du nom : « Houari bof » → « houaribof ». Jamais kouider / houari. */
export function loginFromName(name: string): string {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  if (!base) return 'associe';
  return base === 'kouider' || base === 'houari' ? `${base}fik` : base;
}

function clean(raw: Partial<AssocConfig>): AssocConfig {
  const name = String(raw.name ?? DEFAULT_ASSOC.name).trim().slice(0, 40) || DEFAULT_ASSOC.name;
  return {
    active: raw.active === true,
    name,
    login: loginFromName(String(raw.login ?? '') || name),
    lien: String(raw.lien ?? '').trim().slice(0, 40),
    since: typeof raw.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.since) ? raw.since : null,
    periods: Array.isArray(raw.periods) ? raw.periods.filter(p => p && /^\d{4}-\d{2}-\d{2}$/.test(String(p.from))) : [],
    ...(raw.fik_off === true ? { fik_off: true } : {}),
  };
}

export async function loadAssocConfig(): Promise<AssocConfig> {
  try {
    const raw = await kvGetStrict(KEY);
    if (raw) { _setAssocCfg(clean(JSON.parse(raw) as Partial<AssocConfig>)); loaded = true; return assocCfg(); }
    // 1re fois (30/11) : Kouider hésite → associé INACTIF par défaut (Karim n'avait encore rien fait ni aucun appareil)
    const first = clean({ ...DEFAULT_ASSOC, active: false });
    await kvSet(KEY, JSON.stringify(first));
    _setAssocCfg(first);
    if (!isBlocked('karim')) await setBlocked('karim', true).catch(() => 0);
    loaded = true;
    console.log('[associate] config créée : associé inactif');
  } catch (err) {
    // Base illisible : on garde la dernière config connue (au démarrage = inactif, donc fermé)
    console.warn('[associate] lecture config:', err instanceof Error ? err.message : err);
  }
  return assocCfg();
}
export const assocConfigReady = loadAssocConfig();
setInterval(() => { void loadAssocConfig(); }, 30_000).unref();
export const assocLoaded = () => loaded;

async function archivePerson(): Promise<void> {
  const stamp = algToday();
  const { supabase } = await import('../integrations/supabase.js');
  for (const pre of ['voice_karim', 'mobile_karim']) {
    const { data } = await supabase.from('conversations').select('session_id').like('session_id', `${pre}%`).limit(1000);
    const ids = [...new Set(((data ?? []) as Array<{ session_id: string }>).map(r => r.session_id))];
    for (const id of ids) await supabase.from('conversations').update({ session_id: `ancien_${stamp}_${id}` }).eq('session_id', id);
  }
  await kvSet('fik:team_msgs', '[]');
  await kvSet('fik:team_log', '[]');
  await kvSet('auth:pw:karim', '');
}

export interface AssocUpdate { active?: boolean; name?: string; lien?: string; since?: string; newPerson?: boolean; fik_off?: boolean }

/** Applique un changement et renvoie la nouvelle config + ce qui a été fait. */
export async function updateAssocConfig(u: AssocUpdate): Promise<{ cfg: AssocConfig; loggedOut: number; notes: string[] }> {
  await assocConfigReady;
  const cur = assocCfg();
  const next: AssocConfig = { ...cur, periods: cur.periods.map(p => ({ ...p })) };
  const today = algToday();
  const notes: string[] = [];
  let loggedOut = 0;
  const closeOpen = () => { for (const p of next.periods) if (p.to == null) p.to = today; };

  const newName = typeof u.name === 'string' ? u.name.trim().slice(0, 40) : '';
  if (newName && newName !== cur.name) {
    if (u.newPerson) {
      closeOpen();
      await archivePerson();
      loggedOut += await revokeAllDevices('karim');
      notes.push(`${cur.name} remplacé par ${newName} : ses appareils sont déconnectés, ses échanges mis de côté. Crée un mot de passe pour ${newName}.`);
      next.lien = '';
      if (next.active) next.periods.push({ name: newName, from: today, to: null });
      if (next.active) next.since = today;
    } else {
      for (const p of next.periods) if (p.to == null) p.name = newName;   // simple correction d'orthographe
      notes.push(`Nom corrigé : ${newName}.`);
    }
    next.name = newName;
    next.login = loginFromName(newName);
  }
  if (typeof u.lien === 'string') next.lien = u.lien.trim().slice(0, 40);

  if (u.active === true && (await import('./associate.js')).SOLO) throw new Error('Mode solo : plus d\'associé (03/12).');
  if (u.active === true && !cur.active) {
    const since = u.since && /^\d{4}-\d{2}-\d{2}$/.test(u.since) ? u.since : today;
    next.active = true;
    next.since = since;
    next.periods.push({ name: next.name, from: since, to: null });
    await setBlocked('karim', false);
    notes.push(`${next.name} est associé à partir du ${since.split('-').reverse().join('/')} : accès, 50/50 et messages d'équipe activés.`);
  } else if (u.active === false && cur.active) {
    next.active = false;
    closeOpen();
    loggedOut += await setBlocked('karim', true);
    notes.push(`${next.name} n'est plus associé : accès coupé, plus de 50/50 sur les nouvelles affaires.`);
  } else if (u.since && next.active && /^\d{4}-\d{2}-\d{2}$/.test(u.since)) {
    next.since = u.since;
    const open = next.periods.find(p => p.to == null);
    if (open) open.from = u.since;
  }

  if (typeof u.fik_off === 'boolean' && u.fik_off !== (cur.fik_off === true)) {
    if (u.fik_off) next.fik_off = true; else delete next.fik_off;
    notes.push(u.fik_off ? `FIK fermé pour ${next.name} : il ne voit et ne fait plus rien sur FIK, aucun 50/50. Son compte reste ouvert.` : `FIK rouvert pour ${next.name} : il voit de nouveau ce que tu lui partages.`);
  }
  const saved = clean(next);
  await kvSet(KEY, JSON.stringify(saved));
  _setAssocCfg(saved);
  return { cfg: saved, loggedOut, notes };
}
