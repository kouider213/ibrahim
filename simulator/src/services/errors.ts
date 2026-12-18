/** 18/12 : un message d'erreur que Kouider peut comprendre. Jamais « API 500: {"error":…} », « Failed to fetch » ni de l'anglais. */
const NET = 'Pas de réseau ou serveur injoignable. Réessaie dans un instant.';
const TECH = /\b(undefined|null|is not|cannot|unexpected|token|failed|invalid|error|exception|timeout|timed out|required|not found|unauthorized|forbidden|econn\w*|enotfound|duplicate|violates|column|relation|schema|syntax|request|bad gateway)\b|<[a-z!]|[{}]/i;
export function errStatus(e: unknown): number { return Number(String((e as Error)?.message ?? e).match(/^API (\d{3})/)?.[1] ?? 0); }
export function errMsg(e: unknown, fallback = 'Ça n\'a pas marché. Réessaie.'): string {
  const raw = String((e as Error)?.message ?? e ?? '').trim(), status = errStatus(e);
  if (!navigator.onLine || /failed to fetch|load failed|networkerror|network request|aborted|the operation was/i.test(raw)) return NET;
  let m = raw.replace(/^(Error: )?API \d{3}(: ?|$)/, '');
  const i = m.indexOf('{');
  if (i >= 0) try { const j = JSON.parse(m.slice(i)) as { error?: unknown; message?: unknown }; m = String(typeof j.error === 'string' ? j.error : typeof j.message === 'string' ? j.message : ''); } catch { m = ''; }
  m = m.trim().replace(/^❌\s*/, '');
  if (status === 429) return 'Trop de demandes d\'un coup. Attends une minute puis réessaie.';
  if (status === 401) return 'Ta connexion a expiré. Reconnecte-toi.';
  if (m && m.length < 400 && !TECH.test(m) && m !== 'Erreur') return m;   // phrase écrite pour lui par le serveur
  if (status === 403) return 'Cette page n\'est pas disponible ici.';
  if (status === 404) return 'Introuvable : c\'est peut-être déjà supprimé.';
  if (status === 413) return 'Fichier trop lourd. Envoie-en un plus petit.';
  if (status >= 500) return 'Le serveur a eu un souci. Réessaie dans un instant.';
  return fallback;
}
