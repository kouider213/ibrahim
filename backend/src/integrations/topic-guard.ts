// 12/12/2026 — « Il parle trop » : 25 messages entre 5h30 et 11h, dont 3 fois le même sujet sous 3 noms (promesse, famille, décision).
// La règle « type ignoré 2 fois = silence » regardait le NOM du type, jamais le sujet. Ici on compare les MOTS du sujet.
import { kvJson, kvPut } from './ai-util.js';
import { kvGet } from './app-store.js';

const KEY = 'topics:said';
const DAY = 86_400_000;
const STOP = new Set(('les des une un le la de du et est en au aux pour par sur avec dans que qui quoi ton ta tes mon ma mes son sa ses ce cet cette ces il elle on tu je nous vous '
  + 'pas plus sans sous chez vers puis mais donc car comme encore deja toujours jamais bien tres trop fait faire fais faut peux veux vais dois avoir etre sont ete suis '
  + 'aujourd hui hier demain matin soir midi jour jours heure heures min minutes semaine avant apres maintenant tout tous toute toutes '
  + 'cherche chercher trouve trouver regarde regarder verifie verifier acheter achete prendre appeler appelle envoyer envoie tache taches retard rappel promesse kouider dzaryx').split(' '));

export function topicWords(t: string): string[] {
  return [...new Set(t.toLowerCase().replace(/https?:\S+/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)).map(w => w.length > 4 ? w.replace(/[sx]$/, '') : w))];
}

/** Une tâche (« Cherche un lit pour Ibrahim ») est le sujet du message si tous ses mots forts y sont (80 % pour une longue). */
export function mentionsTask(task: string, text: string): boolean {
  const T = topicWords(task), X = new Set(topicWords(text));
  if (!T.length || (T.length === 1 && T[0]!.length < 5)) return false;
  return T.filter(w => X.has(w)).length / T.length >= (T.length <= 3 ? 1 : 0.8);
}

/** Même sujet : au moins 3 mots forts en commun ET la moitié du plus court des deux textes. */
export function sameTopic(a: string, b: string, min = 3): boolean {
  const A = topicWords(a), B = new Set(topicWords(b));
  const common = A.filter(w => B.has(w)).length;
  return common >= min && common / Math.min(A.length, B.size) >= 0.5;
}

// Jamais gardés en journal : son programme privé et sa santé
const PRIVATE = /^(🔘 )?(🕊️|💉|🩺|🛡️|🔎)|comprim|demis?\b.*autoris|wegovy/iu;

export async function noteSaid(text: string): Promise<void> {
  const t = text.trim();
  if (t.length < 12 || PRIVATE.test(t)) return;
  const l = await kvJson<Array<{ at: number; text: string }>>(KEY, []);
  l.push({ at: Date.now(), text: t.slice(0, 400) });
  await kvPut(KEY, l.filter(x => Date.now() - x.at < DAY).slice(-80), 2 * 86_400);
}

/** Raison de se taire, ou null. Sert aux messages que Dzaryx envoie de LUI-MÊME (jamais aux réponses, rappels à l'heure, clients, vols). */
export async function alreadyCovered(text: string): Promise<string | null> {
  const taches = JSON.parse((await kvGet('perso:taches').catch(() => null)) ?? '[]') as Array<{ text: string; done?: unknown }>;
  // Une tâche a déjà sa liste (matin + 20h30) et ses boutons : personne d'autre n'en reparle
  const t = taches.find(x => !x.done && mentionsTask(x.text, text));
  if (t) return `déjà dans ses tâches : ${t.text.slice(0, 40)}`;
  const s = (await kvJson<Array<{ at: number; text: string }>>(KEY, [])).find(x => Date.now() - x.at < DAY && sameTopic(text, x.text));
  return s ? `sujet déjà dit aujourd'hui : ${s.text.slice(0, 40)}` : null;
}
