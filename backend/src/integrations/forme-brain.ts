// 03/12 (Kouider : « rends FORME beaucoup plus pro — design, cerveaux… ») : UN cerveau pour tout FORME.
// Avant : chaque message (repas, soir, bilan, avis de séance) avait son propre prompt, sans savoir ce qui se passait
// dans la journée → conseils à côté (2e dîner alors qu'il avait mangé, séance alors que c'est jour maison…).
// Maintenant : même style « coach pro » partout + le contexte RÉEL du jour, calculé par le code (jamais inventé).
import { kvGet } from './app-store.js';
import { localNow } from './morning-routine.js';

/** Style commun à tous les messages du coach FORME (Telegram texte brut). */
export const FORME_STYLE = `STYLE COACH PRO (obligatoire) :
- Tu parles comme un vrai préparateur physique + nutritionniste du sport : précis, calme, sûr, jamais bavard.
- Commence par l'essentiel (le chiffre ou la décision), puis le pourquoi en une phrase. 2 à 5 lignes maximum.
- Des quantités exactes (grammes, doses, minutes, kg × reps), jamais « un peu de », « une portion ».
- Ne répète pas des chiffres qu'il a déjà sous les yeux dans le même message.
- Au plus UN emoji, en début de message. Pas de markdown, pas de titres, pas de listes à puces sauf pour 2-3 options chiffrées.
- Tu n'inventes AUCUN chiffre : seulement ceux donnés. Si une donnée manque, tu le dis en une phrase.
- Jamais de conseil de dose de médicament ou de traitement (→ son médecin). Jamais de régime extrême.`;

let cache: { at: number; text: string } | null = null;

/** Ce que le coach doit savoir de SA journée (Kouider), en 4-8 lignes. Caché 10 min. */
export async function formeLiveContext(): Promise<string> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.text;
  const { date, hhmm } = localNow();
  const bits: string[] = [`Maintenant : ${date} ${hhmm}.`];
  const sp = await import('./sport-coach.js').then(m => m.sportToday(date)).catch(() => null);
  const home = await import('./forme-home.js').then(m => m.homeDayPlan(date)).catch(() => null);
  if (sp?.label && !sp.skipped) bits.push(`Sport aujourd'hui : ${sp.label}${sp.arrived ? ' (il est passé à la salle)' : ''}.`);
  else if (home) bits.push(`Jour MAISON (pas de salle) : séance à la maison « ${home.label} » avec ses haltères.`);
  else bits.push(`Pas de séance aujourd'hui${sp?.skipped ? ' (annulée par lui)' : ''}.`);
  const up = await import('./sport-coach.js').then(m => m.upcomingSlots()).catch(() => []);
  const sw = up.filter(x => x.swapped);
  if (sw.length) bits.push(`Séances qu'il a choisies lui-même à la place du programme (jamais une séance ratée, ne le lui reproche pas) : ${sw.map(x => `${x.date} « ${x.label} » à la place de ${x.swapped!.label}`).join(' ; ')}.`);
  const ready = await import('./forme-zones.js').then(m => m.zoneStatusText('kouider')).catch(() => '');
  if (ready) bits.push(`État de ses muscles : ${ready.replace(/\n/g, ' ; ')}.`);
  const rules = await import('./sport-coach.js').then(m => m.readSportRules()).catch(() => []);
  if (rules.length) bits.push(`Ses règles sport (à respecter sans exception) : ${rules.map(r => r.text).join(' ; ')}.`);
  try {
    const h = JSON.parse((await kvGet('health:daily')) ?? '[]') as Array<{ date: string; sleep_h?: number; steps?: number }>;
    const t = h.find(x => x.date === date);
    if (t?.sleep_h) bits.push(`Nuit dernière : ${t.sleep_h} h de sommeil${t.sleep_h < 6.5 ? ' (court : récupération et faim plus difficiles)' : ''}.`);
    if (t?.steps) bits.push(`Pas aujourd'hui : ${t.steps}.`);
  } catch { /* */ }
  const prof = await import('./forme.js').then(m => m.getFormeProfile('kouider')).catch(() => null);
  if (prof?.weightKg) bits.push(`Poids : ${prof.weightKg} kg${prof.targetKg ? `, objectif ${prof.targetKg} kg` : ''}.`);
  const prods = await import('./forme-food.js').then(m => m.myProducts('kouider')).catch(() => []);
  if (prods.length) bits.push(`Ses produits à la maison : ${prods.map(p => `${p.brand} (${p.slot}${p.p ? `, ${p.p} g de protéines / dose` : ''})`).join(' ; ')}. Pour compléter des protéines, propose D'ABORD ça.`);
  bits.push('Vie : il travaille sans aucune pause (rien à manger au travail), mange chez lui avant le travail ; famille de 5 à la maison (sa femme, son fils, ses parents) → repas du foyer, halal.');
  const text = `CONTEXTE RÉEL DU JOUR (calculé, fiable) :\n${bits.join('\n')}`;
  cache = { at: Date.now(), text };
  return text;
}
