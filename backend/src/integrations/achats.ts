// 20/12/2026 — MES ACHATS : photo du ticket ou de la facture → jours pour renvoyer, garantie, prix surveillé (idées de ChatGPT et Gemini, sans payer à sa place).
// Privé, Kouider seul. Dates calculées par le code. Loi belge / UE : 14 jours pour un achat EN LIGNE, 2 ans de garantie sur du neuf. Magasin ou Algérie : rien d'inventé.
import { kvJson, kvPut } from './ai-util.js';
import { norm } from './flip-signals.js';
const KEY = 'perso:achats', today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
export interface Achat { id: string; what: string; shop: string; prix: number | null; dev: string; d: string; online: boolean; pays: string; retour: string | null; garantie: string | null; url?: string; ref?: string; dit?: string }
const iso = (v: unknown) => { const x = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(x) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x ? x : null; };
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const plusMonths = (d: string, m: number) => { const [y, mo, j] = d.split('-').map(Number) as [number, number, number], end = new Date(Date.UTC(y, mo - 1 + m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, mo - 1 + m, Math.min(j, end), 12)).toISOString().slice(0, 10); };
const fr = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const left = (d: string, t = today()) => Math.round((Date.parse(d) - Date.parse(t)) / 86_400_000);
export function makeAchat(i: Record<string, unknown>, now = today()): Achat {
  const what = String(i['quoi'] ?? '').trim().slice(0, 80); if (!what) throw new Error('Tu as acheté quoi ?');
  const d0 = iso(i['date']), d = d0 && d0 <= now ? d0 : now, pays = String(i['pays'] ?? 'BE').toUpperCase().slice(0, 2), ue = ['BE', 'FR', 'NL', 'DE', 'ES', 'IT', 'LU', 'PT'].includes(pays), online = i['en_ligne'] === true, occ = i['occasion'] === true;
  const recu = iso(i['recu_le']) ?? d, j = Number(i['jours_retour']), g = Number(i['mois_garantie']), p = Number(String(i['prix'] ?? '').replace(/\s/g, '').replace(',', '.'));
  return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, what: what[0]!.toUpperCase() + what.slice(1), shop: String(i['magasin'] ?? '').trim().slice(0, 50), prix: p > 0 ? p : null, dev: pays === 'DZ' ? 'DA' : '€', d, online, pays,
    retour: j > 0 && j <= 400 ? plus(recu, Math.round(j)) : online && ue ? plus(recu, 14) : null, garantie: g > 0 && g <= 240 ? plusMonths(recu, Math.round(g)) : ue && !occ && i['consommable'] !== true ? plusMonths(recu, 24) : null,
    ...(/^https:\/\/\S+$/.test(String(i['url'] ?? '')) ? { url: String(i['url']).slice(0, 400) } : {}), ...(i['numero'] ? { ref: String(i['numero']).slice(0, 60) } : {}) };
}
const line = (a: Achat) => `• ${a.what}${a.shop ? `, ${a.shop}` : ''}${a.prix != null ? `, ${a.prix.toLocaleString('fr-FR')} ${a.dev}` : ''} (${fr(a.d)})\n   ${[a.retour && a.retour >= today() ? `Retour possible jusqu'au ${fr(a.retour)}` : '', a.garantie ? (a.garantie >= today() ? `Garantie jusqu'au ${fr(a.garantie)}` : 'Garantie finie') : 'Garantie pas connue'].filter(Boolean).join('. ')}`;
/** Le matin, une seule fois par échéance : 2 derniers jours pour renvoyer, garantie qui finit dans le mois. */
export async function achatsMorning(): Promise<string | null> {
  const l = await kvJson<Achat[]>(KEY, []), out: string[] = []; let ch = false;
  for (const a of l) {
    if (a.retour && left(a.retour) >= 0 && left(a.retour) <= 2 && !a.dit?.includes('r')) { out.push(`📦 ${a.what} : ${left(a.retour) === 0 ? 'dernier jour' : `encore ${left(a.retour)} jour${left(a.retour) > 1 ? 's' : ''}`} pour le renvoyer si tu ne le gardes pas.`); a.dit = `${a.dit ?? ''}r`; ch = true; }
    if (a.garantie && left(a.garantie) >= 0 && left(a.garantie) <= 30 && !a.dit?.includes('g')) { out.push(`🛡️ ${a.what} : la garantie finit le ${fr(a.garantie)}. Un défaut ? C'est maintenant.`); a.dit = `${a.dit ?? ''}g`; ch = true; }
  }
  if (ch) await kvPut(KEY, l); return out.join('\n') || null;
}
export async function achatsTool(i: Record<string, unknown>): Promise<string> {
  const l = await kvJson<Achat[]>(KEY, []), q = norm(String(i['quoi'] ?? '')), hit = () => l.filter(a => a.id === i['id'] || (q && q.split(' ').filter(w => w.length > 2).some(w => norm(`${a.what} ${a.shop}`).includes(w)))).sort((a, b) => b.d.localeCompare(a.d));
  switch (String(i['action'] ?? 'liste')) {
    case 'ajouter': {
      const a = makeAchat(i), dup = l.find(x => norm(x.what) === norm(a.what) && x.d === a.d && x.prix === a.prix); if (dup) return `Déjà noté.\n${line(dup)}`;
      l.push(a); await kvPut(KEY, l.slice(-300)); let w = '';
      if (a.url && i['surveiller_prix'] === true) w = `\n${await (await import('./cloud-watch.js')).watchPageTool({ action: 'add', url: a.url, what: `le prix de ${a.what}. Préviens seulement s'il passe sous ${a.prix ?? 'le prix actuel'} ${a.dev}`, every_minutes: 1440 }).catch(() => 'Le prix n\'est pas surveillé : la page n\'a pas pu être ouverte.')}`;
      return `🧾 Noté.\n${line(a)}${a.retour ? '\nJe te préviens avant la fin du délai de retour.' : a.online ? '' : '\nPas de délai de retour écrit : en magasin, c\'est le magasin qui décide.'}${w}`;
    }
    case 'garantie': { const h = hit(); if (!h.length) return 'Je ne trouve pas cet achat. Envoie la photo du ticket et je le note.';
      const a = h[0]!; if (!a.garantie) return `${line(a)}\nJe ne connais pas sa garantie. Regarde sur la facture, ou dis-moi combien de mois.`;
      return a.garantie < today() ? `${line(a)}\nDemande quand même un geste au magasin si c'est un défaut et pas de l'usure.` : `${line(a)}\n\n✉️ Message à envoyer au vendeur :\n« Bonjour, j'ai acheté ${a.what} le ${fr(a.d)}${a.ref ? ` (référence ${a.ref})` : ''}. L'appareil a un défaut. Je demande la réparation ou le remplacement gratuit avec la garantie légale. Pouvez-vous me dire comment faire ? Merci. »`; }
    case 'supprimer': { const h = hit(); if (h.length !== 1) return h.length ? `Lequel ?\n${h.slice(0, 5).map(line).join('\n')}` : 'Je ne trouve pas cet achat.'; await kvPut(KEY, l.filter(a => a !== h[0])); return `${h[0]!.what} retiré de tes achats.`; }
    default: return l.length ? `🧾 Tes achats\n${[...l].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 15).map(line).join('\n')}` : 'Aucun achat noté. Envoie la photo d\'un ticket ou d\'une facture avec « garde ce ticket ».';
  }
}
/** « ma machine est en panne, elle est encore sous garantie ? » : le code met le vrai achat à côté de la question (au banc, le cerveau avait inventé la date et la facture). */
export async function garantieHint(raw: string): Promise<string> {
  const t = norm((await import('./strip-ctx.js')).stripCtx(raw)); if (t.length > 300 || !/garanti/.test(t) || /client|location|caution|voiture|yaris|clio|garage/.test(t) || /\b(?:garde|note|ajoute|enregistre)\b/.test(t)) return '';
  const vide = /^(?:est|elle|sont|encore|sous|garanti\w*|panne|marche|plus|toujours|quand|finit|fini|mon|mes|dans|avec|pour|que|les|des|une|jusqu\w*|combien|temps|reste|acheter?|achete|casse|cassee?)$/, q = t.replace(/[^\w ]/g, ' ').split(' ').filter(w => w.length > 2 && !vide.test(w)).join(' ');
  const l = await kvJson<Achat[]>(KEY, []), hit = q ? l.filter(a => q.split(' ').some(w => norm(a.what).split(/[^\w]+/).includes(w))) : [];
  return hit.length ? `GARANTIE, lu par le code dans SES achats :\n${hit.slice(0, 3).map(line).join('\n')}\nRéponds avec ces dates exactes.` : `GARANTIE : rien de tel dans ses achats notés${l.length ? ` (${l.slice(-12).map(a => a.what).join(', ')})` : ''}. INTERDIT de donner une date d'achat, une durée restante ou « encore sous garantie » sauf si un outil te montre la facture de CET objet maintenant ; dans ce cas, cite-la. Sinon dis que tu n'as pas l'achat, rappelle qu'en Belgique un appareil neuf a 2 ans de garantie légale, et demande la photo de la facture. Ne dis pas qu'un rappel est mis sans l'avoir créé.`;
}
