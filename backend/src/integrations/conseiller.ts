// LE CONSEILLER (30/12/2026) : il croise ce que FIK voit (visites, demandes, âges, villes, services, pubs) et ne parle que si un CHIFFRE COMPTÉ
// le justifie. Aucun modèle pour trouver l'idée : le code compte, dit sur quoi il s'appuie, puis propose UNE action. Un conseil par semaine au plus,
// jamais le même avant 6 semaines. Aucun nom, numéro ni message de client n'entre ici : seulement des comptes.
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

export interface Seen { week: number | null; usual: number | null; sent: number | null; asks: number; young: number; ages: number[]; cities: Array<{ city: string; n: number }>; services: Array<{ label: string; n: number }>; silent: number; noPubDays: number | null; minAge: number }
export interface Conseil { id: string; title: string; proof: string; advice: string; go: string }
const KEY = 'fik:conseils';
/** Règles dans l'ordre d'importance. Seuils : jamais une conclusion sur 1 ou 2 cas. */
export function conseils(s: Seen): Conseil[] {
  const out: Conseil[] = [];
  if (s.young >= 4 && s.young / Math.max(1, s.asks) >= 0.08) {
    const y = s.ages.filter(a => a < s.minAge).sort((a, b) => a - b), mid = y[y.length >> 1];
    out.push({ id: 'jeunes', title: 'Des clients trop jeunes te demandent une voiture', proof: `${s.young} demandes refusées pour l'âge en 90 jours, sur ${s.asks}.${y.length >= 3 ? ` Âges écrits : de ${y[0]} à ${y.at(-1)} ans, ${mid} ans au milieu.` : ''}`,
      advice: 'Deux pistes : un partenaire qui accepte les jeunes conducteurs et te laisse ta marge, ou une petite voiture à toi avec sa propre règle d\'âge. L\'assurance décide de tout : je vérifie ça en premier.', go: '📄 Fais-moi l\'étude voiture pour jeunes conducteurs' });
  }
  const c = s.cities[0];
  if (c && c.n >= 3) out.push({ id: `ville-${c.city.toLowerCase()}`, title: `On te demande ${c.city}`, proof: `${c.n} personnes ont cité ${c.city} en 90 jours${s.cities[1] && s.cities[1].n >= 2 ? `, et ${s.cities[1].n} ${s.cities[1].city}` : ''}.`,
    advice: 'Pas besoin d\'ouvrir une agence : un loueur partenaire sur place suffit pour tester. C\'est toi qui décides d\'ouvrir la ville.', go: `🤝 Cherche 5 loueurs partenaires à ${c.city}` });
  if (s.week != null && s.usual != null && s.usual >= 15 && s.week < s.usual * 0.65) out.push({ id: 'visites', title: 'Moins de monde sur le site cette semaine', proof: `${s.week} visiteurs en 7 jours, contre ${s.usual} d'habitude.${s.noPubDays != null && s.noPubDays >= 3 ? ` Dernière pub il y a ${s.noPubDays} jours.` : ''}`,
    advice: 'Une pub courte aujourd\'hui, avec le lien du site dans la légende, est ce qui remonte le plus vite les visites.', go: '🎬 Prépare-moi une pub maintenant' });
  const v = s.services[0];
  if (v && v.n >= 4) out.push({ id: `service-${v.label.toLowerCase()}`, title: `Un service revient souvent : ${v.label}`, proof: `${v.n} demandes en parlent en 90 jours.`, advice: 'Mets-le en avant : une pub dédiée et une réponse prête dès le premier message.', go: `🎬 Prépare une pub sur : ${v.label}` });
  if (s.asks >= 15 && s.silent / s.asks >= 0.5) out.push({ id: 'silence', title: 'La moitié des clients écrivent puis disparaissent', proof: `${s.silent} personnes sur ${s.asks} n'ont plus répondu, en 90 jours.`,
    advice: 'La première réponse doit poser une seule question, les dates, et donner un prix de départ. Moins ils ont à lire, plus ils répondent.', go: '✍️ Montre-moi une première réponse plus courte' });
  return out;
}
/** Villes citées hors Oran, une fois par conversation. Texte lu sur place, seul le compte sort. */
export function countCities(texts: string[], cities: string[]): Seen['cities'] {
  const f = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), m = new Map<string, number>();
  const res = cities.filter(c => f(c) !== 'oran').map(c => [c, new RegExp(`(^|[^a-z])${f(c).replace(/[^a-z' -]/g, '')}(?![a-z])`)] as const);
  for (const t of texts.map(f)) for (const [c, r] of res) if (r.test(t)) m.set(c, (m.get(c) ?? 0) + 1);
  return [...m].map(([city, n]) => ({ city, n })).sort((a, b) => b.n - a.n);
}
export async function look(): Promise<Seen> {
  const [T, D, S, P, C, R] = await Promise.all([import('./site-traffic.js'), import('../api/routes/demandes.js'), import('./client-signals.js'), import('./page-insights.js'), import('./agencies-core.js'), import('./rental-rules.js')]);
  const [w, m, all, pubs] = await Promise.all([T.periodTraffic(7).catch(() => null), T.periodTraffic(30).catch(() => null), D.collectDemandes() as Promise<Array<{ status?: string; created_at?: string; title: string; client_phone?: string; fields?: Record<string, unknown> }>>, import('../marketing/tiktok-growth.js').then(g => g.pubResults()).catch(() => [])]);
  const l = all.filter(d => Date.now() - Date.parse(String(d.fields?.['first_at'] ?? d.created_at ?? '')) < 90 * 86_400_000), txt = l.map(d => `${d.title} ${String(d.fields?.['text'] ?? '')}`);
  const lastPub = Math.max(0, ...pubs.map(p => Date.parse(String((p as { at?: string }).at ?? '')) || 0));
  const services = P.tally(txt.flatMap(t => P.topicsOf(t)).filter(t => /chauffeur|logement|import|7 à 9/i.test(t)), 3);
  return { week: w?.visitors ?? null, usual: w && m && m.visitors > w.visitors ? Math.round((m.visitors - w.visitors) / 23 * 7) : null, sent: m?.sent ?? null, asks: l.length, young: l.filter(d => /^refus[ée]e?$/i.test(d.status ?? '')).length,
    ages: txt.map(t => S.clientAge(t)).filter((a): a is number => a !== null), cities: countCities(txt, C.PRESETS.map(a => (a as { city?: string }).city ?? '').filter(Boolean)), services, silent: l.filter(d => d.status === 'sans suite').length,
    noPubDays: lastPub ? Math.floor((Date.now() - lastPub) / 86_400_000) : null, minAge: await R.loadRules().then(r => Number(r.min_age) || 35).catch(() => 35) };
}
/** LE CHEMIN DES CLIENTS : où partent les demandes. Chaque demande est comptée une fois, selon son dernier état. */
export interface Etape { id: 'loue' | 'cours' | 'age' | 'silence' | 'non'; label: string; n: number }
export function parcours(status: string[]): Etape[] {
  const of = (s: string): Etape['id'] => /conclu|confirm|active|complet/i.test(s) ? 'loue' : /refus/i.test(s) ? 'age' : /sans suite/i.test(s) ? 'silence' : /perdu|cancel|reject|annul/i.test(s) ? 'non' : 'cours';
  const L: Array<[Etape['id'], string]> = [['loue', 'ont dit oui'], ['cours', 'sont encore en discussion'], ['silence', 'n\'ont plus répondu'], ['age', 'étaient trop jeunes'], ['non', 'ont dit non ou annulé']];
  return L.map(([id, label]) => ({ id, label, n: status.filter(s => of(s) === id).length }));
}
const LEVER: Record<string, string> = { silence: 'Écris-leur une phrase aujourd\'hui, avec une seule question : leurs dates. Dis « relance les clients sans réponse » et je te prépare chaque message.', age: 'Un partenaire qui accepte les jeunes conducteurs récupère ces demandes. Dis « fais-moi l\'étude voiture pour les jeunes ».', non: 'Entraîne-toi sur le prix et la confiance : dis « entraîne-moi à vendre ».', cours: 'Fais avancer chacun d\'un pas aujourd\'hui : les dates, puis le prix, puis l\'acompte. Une demande refroidit en quelques heures.' };
export async function parcoursText(): Promise<string> {
  const D = await import('../api/routes/demandes.js'), all = await D.collectDemandes() as Array<{ status?: string; created_at?: string; fields?: Record<string, unknown> }>;
  const l = all.filter(d => Date.now() - Date.parse(String(d.fields?.['first_at'] ?? d.created_at ?? '')) < 90 * 86_400_000), e = parcours(l.map(d => d.status ?? '')); if (l.length < 5) return `Seulement ${l.length} demande${l.length > 1 ? 's' : ''} en 90 jours : trop peu pour dire où tu perds des clients.`;
  const worst = e.filter(x => x.id !== 'loue').sort((a, b) => b.n - a.n)[0]!;
  return `🛣️ Tes ${l.length} demandes des 90 derniers jours\n\n${e.filter(x => x.n).map(x => `• ${x.n} ${x.label}`).join('\n')}\n\nLe plus gros morceau : ${worst.n} ${worst.label}.\n👉 ${LEVER[worst.id]}`;
}
export const parseParcours = (raw: string): boolean => { const t = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return t.length < 120 && /\b(ou|pourquoi|comment)\b.{0,25}\bperd\w*\b.{0,20}\bclients?\b|\bchemin (des|de mes) clients?\b|\btaux de conversion\b|\bcombien de (demandes|clients) (perdu|disent oui|ont dit)/.test(t); };
const text = (c: Conseil) => `🧭 ${c.title}\n${c.proof}\n\n${c.advice}`;
export async function conseilsText(): Promise<string> {
  const s = await look(), l = conseils(s), v = s.week != null ? `Site : ${s.week} visiteurs en 7 jours${s.usual != null ? ` (d'habitude ${s.usual})` : ''}.` : '';
  return l.length ? `${l.map(text).join('\n\n')}\n\n${v}`.trim() : `Rien d'assez solide pour te conseiller un changement cette semaine. ${v}`;
}
/** Mercredi matin, avant son travail : le premier conseil pas encore donné. Rien de solide = silence. */
export async function jobConseil(force = false): Promise<string> {
  const now = localNow(); if (!force && (now.weekday !== 3 || now.hhmm < '10:00' || now.hhmm >= '11:30')) return '';
  const done = await kvJson<Record<string, string>>(KEY, {}), last = Object.values(done).sort().pop(), days = (d: string) => (Date.parse(`${now.date}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86_400_000;
  if (!force && last && days(last) < 6) return '';
  const c = conseils(await look()).find(x => !done[x.id] || days(done[x.id]!) >= 42); if (!c) return '';
  done[c.id] = now.date; await kvPut(KEY, done);
  await (await import('./conscience.js')).createDecision(text(c), [{ label: c.go }, { label: '⏳ Plus tard', say: 'je te le redirai dans quelques semaines si les chiffres le confirment.' }]);
  return c.id;
}
/** LES FAITS PARTAGÉS : ce que FIK a compté, en une ligne, pour les pubs, le blog et les conseils. Que des comptes : aucun client reconnaissable, rien de personnel. */
export async function fikFacts(): Promise<string> {
  const c = await kvJson<{ at: number; t: string } | null>('fik:faits', null); if (c && Date.now() - c.at < 6 * 3600_000) return c.t;
  try {
    const [s, P, D] = await Promise.all([look(), import('./page-insights.js'), import('../api/routes/demandes.js')]);
    const l = (await D.collectDemandes() as Array<{ title: string; fields?: Record<string, unknown> }>).flatMap(d => P.topicsOf(`${d.title} ${String(d.fields?.['text'] ?? '')}`));
    const t = [`FAITS FIK COMPTÉS (90 jours, à utiliser, ne rien ajouter) : ${s.asks} demandes, ${s.young} refusées pour l'âge (minimum ${s.minAge} ans)`, `questions les plus fréquentes : ${P.tally(l, 4).map(r => `${r.label.toLowerCase()} (${r.n})`).join(', ') || 'pas assez de messages'}`,
      ...(s.cities.length ? [`villes citées hors Oran : ${s.cities.slice(0, 3).map(x => `${x.city} (${x.n})`).join(', ')}`] : []), ...(s.week != null ? [`site : ${s.week} visiteurs en 7 jours${s.usual != null ? `, ${s.usual} d'habitude` : ''}`] : [])].join(' ; ') + '.';
    await kvPut('fik:faits', { at: Date.now(), t }); return t;
  } catch { return c?.t ?? ''; }
}
