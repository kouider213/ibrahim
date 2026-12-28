import { randomUUID } from 'crypto';
import { kvGet, kvSet } from './app-store.js';
import { runReadOnlyAgent } from './readonly-agent.js';
import { kouiderDossierText, hasDayOff } from './kouider-dossier.js';
import { getAutoOpportunities } from './opportunities.js';
import { startDossierJob, writeDossier } from './pro-doc.js';
import { createMissionTool } from './missions.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';

// LE CONSEILLER BUSINESS (demande de Kouider 2026-10-15) : Dzaryx agit comme un homme d'affaires qui a réussi
// (société à plusieurs millions d'euros de CA) et qui s'occupe du business de Kouider. Chaque jour travaillé
// (pas lundi ni jeudi, ses jours en famille) il fait sa propre analyse — données FIK + recherche web + actualité —
// et APPELLE Kouider avec UNE vraie proposition : idée, nouveau projet, plan, « contacte X pour ça », risque ou
// opportunité. Le détail complet part par écrit sur Telegram et dans l'app. Kouider peut ensuite dire
// « mets-le sur papier » (dossier Google Docs) ou « exécute » (mission suivie par Dzaryx).
// Veille d'actualité en plus (2×/jour) : un risque ou une opportunité URGENTE → appel tout de suite.
// Historique : app_kv `mentor:history` (pour ne jamais répéter la même idée).

const HISTORY_KEY = 'mentor:history';
const ALERTS_KEY  = 'mentor:alerts:seen';
const TZ = 'Europe/Brussels';

export type MentorKind = 'idee' | 'projet' | 'plan' | 'contact' | 'risque' | 'opportunite' | 'conseil';

export interface MentorIdea {
  id: string;
  at: string;
  kind: MentorKind;
  title: string;
  spoken: string;        // ce qui est dit au téléphone
  detail: string;        // l'analyse complète écrite
  steps: string[];       // plan d'action concret
  contacts: string[];    // qui contacter et pourquoi
  numbers: string;       // chiffres : investissement, gain espéré, délai
  sources: string[];
  urgency: 'normal' | 'urgent';
  status?: 'proposee' | 'sur_papier' | 'en_cours' | 'refusee';
}

async function history(): Promise<MentorIdea[]> {
  try { return JSON.parse((await kvGet(HISTORY_KEY)) ?? '[]') as MentorIdea[]; } catch { return []; }
}
async function saveHistory(list: MentorIdea[]): Promise<void> {
  await kvSet(HISTORY_KEY, JSON.stringify(list.slice(-40)));
}

// Un jour sur deux, le conseiller cherche hors de FIK : nouveau business, revenu en plus (Kouider 22/10)
const outsideFik = () => Math.floor(Date.now() / 86_400_000) % 2 === 0;

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

const MENTOR_SYSTEM = `Tu es le CONSEILLER BUSINESS personnel de Kouider : un entrepreneur qui a réussi, qui dirige une société à plusieurs millions d'euros de chiffre d'affaires, et qui met toute son expérience au service du business de Kouider comme si c'était le sien.
Tu penses en patron : chiffre d'affaires, marge, cash, risque, effet de levier, réseau, timing. Tu ne fais pas de généralités : tu proposes UNE chose précise que Kouider peut décider aujourd'hui.

Ta méthode :
1. Regarde l'état réel de FIK (réservations, finances, flotte, prospects, saisons, avis) avec tes outils de lecture.
2. Cherche sur le web ce qui bouge maintenant (Oran, Algérie, diaspora, Belgique/Europe, auto, tourisme, immobilier, devises, lois, concurrents, nouvelles tendances).
3. Choisis LA meilleure proposition du jour parmi : une idée pour gagner plus, un nouveau projet ou un NOUVEAU BUSINESS à lancer (même hors de FIK : petit capital, en Algérie, en France ou en ligne), un plan pour un objectif, une personne ou entreprise précise à contacter (nom réel, pourquoi, quoi lui dire), un risque à parer, une opportunité à saisir, un conseil de patron.
4. Chiffre-la (investissement, gain espéré, délai) — en indiquant clairement ce qui est estimé.

Règles : les voitures de FIK appartiennent à des PROPRIÉTAIRES partenaires, pas à Kouider : jamais « tes véhicules », ni leur location longue durée, ni un gain par voiture sans l'accord du propriétaire ; sa marge n'est que de quelques euros par jour. N'invente aucun fait ni contact (un contact = une entreprise/organisme réel trouvé dans tes recherches ou dans les données). Ne répète pas une idée déjà proposée (historique fourni). Varie les sujets d'un jour à l'autre. CE QU'IL FAIT DÉJÀ (ne le propose JAMAIS comme une idée nouvelle, 11/12 « conciergerie pour la diaspora » re-proposée) : location de voitures FIK à Oran, gestion d'appartements / conciergerie de biens pour propriétaires (page GESTION DE BIENS), revente de voitures, vente de snus en Belgique. FIK Sites / vendre des sites ou Dzaryx = ARRÊTÉ (09/12), ne le propose pas. Son épargne et son cash = la maison en Algérie : jamais d'idée qui le pousse à les dépenser. Toujours tutoiement, jamais « vous ». Tu tutoies Kouider, tu parles comme un mentor direct et bienveillant.

Réponds UNIQUEMENT avec ce JSON (aucun texte autour) :
{"kind":"idee|projet|plan|contact|risque|opportunite|conseil","title":"titre court","spoken":"ce que tu lui dis au téléphone : 4 à 7 phrases orales, naturelles, sans chiffre illisible ni liste, qui finissent par une question (« tu veux que je te le mette sur papier ou que je m'en occupe ? »)","detail":"l'analyse complète écrite (8 à 15 phrases : contexte, pourquoi maintenant, comment, risques)","steps":["étape concrète 1","..."],"contacts":["Nom réel — pourquoi — quoi lui dire"],"numbers":"investissement / gain espéré / délai (estimations signalées)","sources":["url ou source"],"urgency":"normal|urgent"}
urgency = urgent UNIQUEMENT si attendre quelques jours coûte de l'argent ou fait rater l'occasion.`;

function parseIdea(text: string): MentorIdea | null {
  const a = text.indexOf('{'), z = text.lastIndexOf('}');
  if (a < 0 || z <= a) return null;
  try {
    const o = JSON.parse(text.slice(a, z + 1)) as Record<string, unknown>;
    const arr = (v: unknown) => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).slice(0, 10) : []);
    const kinds: MentorKind[] = ['idee', 'projet', 'plan', 'contact', 'risque', 'opportunite', 'conseil'];
    const idea: MentorIdea = {
      id: randomUUID().slice(0, 8),
      at: new Date().toISOString(),
      kind: kinds.includes(o['kind'] as MentorKind) ? o['kind'] as MentorKind : 'idee',
      title: String(o['title'] ?? '').trim(),
      spoken: String(o['spoken'] ?? '').trim(),
      detail: String(o['detail'] ?? '').trim(),
      steps: arr(o['steps']), contacts: arr(o['contacts']), sources: arr(o['sources']),
      numbers: String(o['numbers'] ?? '').trim(),
      urgency: o['urgency'] === 'urgent' ? 'urgent' : 'normal',
      status: 'proposee',
    };
    return idea.title && idea.spoken.length > 40 ? idea : null;
  } catch { return null; }
}

/** Garde une proposition dans l'historique (« mets-le sur papier », « exécute » la retrouvent ensuite). */
export async function keepMentorIdea(idea: MentorIdea): Promise<void> {
  const list = await history(); list.push(idea); await saveHistory(list);
}

export function ideaText(i: MentorIdea): string {
  const label: Record<MentorKind, string> = { idee: '💡 Idée', projet: '🚀 Nouveau projet', plan: '🗺️ Plan', contact: '🤝 À contacter',
    risque: '⚠️ Risque', opportunite: '📈 Opportunité', conseil: '🎯 Conseil' };
  return [
    `${label[i.kind]} — ${i.title}`,
    '',
    i.detail,
    i.steps.length ? `\nPlan d'action :\n${i.steps.map((s, n) => `${n + 1}. ${s}`).join('\n')}` : '',
    i.contacts.length ? `\nÀ contacter :\n${i.contacts.map(c => `• ${c}`).join('\n')}` : '',
    i.numbers ? `\nChiffres : ${i.numbers}` : '',
    i.sources.length ? `\nSources : ${i.sources.slice(0, 5).join(' · ')}` : '',
    '\nRéponds « mets-le sur papier » pour un dossier complet, ou « exécute » et je m\'en occupe.',
  ].filter(Boolean).join('\n');
}

/** Génère UNE proposition (recherche web + données FIK). focus = sujet imposé par Kouider (facultatif). */
export async function generateMentorIdea(focus = ''): Promise<MentorIdea | null> {
  const [dossier, past, opps] = await Promise.all([
    kouiderDossierText().catch(() => ''),
    history(),
    getAutoOpportunities(false).catch(() => null),
  ]);
  const pastText = past.slice(-20).map(p => `- ${p.at.slice(0, 10)} [${p.kind}] ${p.title}${p.status && p.status !== 'proposee' ? ` (${p.status})` : ''}`).join('\n');
  const oppText = (opps?.items ?? []).slice(0, 8).map(o => `- [${o.category}/${o.urgency}] ${o.title} : ${o.detail.slice(0, 200)}`).join('\n');
  const sleep = await import('./sleep-coach.js').then(m => m.sleepContextLine()).catch(() => '');
  const instruction = [
    dossier,
    // 22/12 : « Partenariat de sous-location pour saturer le parc » proposé alors qu'il ne cherche pas de locations en ce moment (rentals-quiet.ts)
    (await import('./rentals-quiet.js').then(m => m.rentalsQuiet()).catch(() => false)) && !focus
      ? 'EN CE MOMENT (son choix, 20/12) : il ne prend pas de locations FIK, il se concentre sur Dzaryx. AUCUNE idée pour remplir, saturer ou relancer la location de voitures FIK, ni sur l\'absence de réservations.' : '',
    sleep ? `SON ÉTAT (montre) : ${sleep}\nAdapte l'action proposée : s'il est fatigué, une action courte à faire le matin, pas un gros chantier.` : '',
    `Aujourd'hui : ${new Date().toLocaleDateString('fr-BE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`,
    focus ? `SUJET DEMANDÉ PAR KOUIDER : ${focus}`
      : outsideFik() ? 'AUJOURD\'HUI : une opportunité HORS de FIK — un business à lancer ou une façon de gagner de l\'argent en plus, adaptée à son temps (il travaille la semaine) et à un petit capital, avec un vrai marché trouvé dans tes recherches.'
      : 'Choisis toi-même le sujet le plus rentable pour lui aujourd\'hui.',
    'Fais l\'analyse COMPLÈTE (données FIK + web), même si c\'est un jour de congé : soit Kouider la demande lui-même, soit elle lui est dite un jour travaillé.',
    pastText ? `DÉJÀ PROPOSÉ (ne pas répéter) :\n${pastText}` : '',
    oppText ? `VEILLE DU JOUR (piste, à vérifier/approfondir) :\n${oppText}` : '',
    'Fais tes recherches (données FIK + web), puis réponds avec le JSON.',
  ].filter(Boolean).join('\n\n');

  const run = await runReadOnlyAgent(instruction, { system: MENTOR_SYSTEM, sessionId: 'business_mentor', maxRounds: 12, maxTokens: 4000, quality: true });
  return verifyContacts(parseIdea(run.text));
}

/** 15-16/12 : « Clinique El Yasmine », « SARL Trans-Logistique Oran » cités sans source. Un contact introuvable sur internet est retiré. */
async function verifyContacts(idea: MentorIdea | null): Promise<MentorIdea | null> {
  if (!idea) return null;
  idea.sources = idea.sources.filter(s => /https?:\/\/|\b[\w-]+\.(?:com|dz|fr|be|net|org)\b/i.test(s));
  if (!idea.contacts.length) return idea;
  const { multiProviderWebSearch } = await import('./web-search-provider.js');
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const keep: string[] = [];
  for (const c of idea.contacts.slice(0, 4)) {
    const name = (c.split(/\s[—–-]\s|\(/).map(x => x.trim()).find(x => x && !/^(direction|service|responsable|g[ée]rant|directeur)/i.test(x)) ?? '').slice(0, 80);
    if (norm(name).length < 4) continue;
    const r = await Promise.race([multiProviderWebSearch(`"${name}" Oran Algérie`, 'mentor-contact').catch(() => null), new Promise<null>(res => setTimeout(() => res(null), 9000))]);
    // le texte peut répéter la requête → on ne regarde que les lignes qui ne la citent pas
    const body = norm((r?.text ?? '').split('\n').filter(l => !l.includes(`"${name}"`)).join(' '));
    if (r && r.results_count > 0 && body.includes(norm(name).replace(/^(sarl|eurl|spa|sas) /, ''))) keep.push(c);
    else console.log(`[mentor] contact non vérifié, retiré : ${name}`);
  }
  idea.contacts = keep;
  return idea;
}

async function deliver(idea: MentorIdea, callKey: string): Promise<void> {
  const list = await history();
  list.push(idea);
  await saveHistory(list);
  const text = ideaText(idea);
  await queueTelegramMessage(text).catch(() => {});
  emitProactive(`${idea.title}`.slice(0, 100), idea.urgency === 'urgent' ? 'alert' : 'info', text);
  // 11/11 (Kouider « oui ») : l'idée du mentor arrive par MESSAGE seulement, même « urgente » (10/11 11h30 « Noël à 0 % » refusé)
  void callKey;
}

/** Tâche quotidienne (11h Bruxelles) : l'appel « conseiller » du jour. Pas les jours de congé. */
export async function jobBusinessMentor(attempt = 1): Promise<void> {
  if (await hasDayOff()) { console.log('[mentor] jour de congé — pas de conseil business aujourd\'hui'); return; }
  let idea: Awaited<ReturnType<typeof generateMentorIdea>>;
  try { idea = await generateMentorIdea(); }
  catch (e) {
    // 31/10 : tous les cerveaux gratuits saturés au moment d'écrire → on réessaie plus tard au lieu de planter (et d'alerter Kouider)
    const m = e instanceof Error ? e.message : String(e);
    if (attempt < 3 && /overloaded|gratuit|503|429|quota|timeout/i.test(m)) {
      console.warn(`[mentor] cerveaux saturés (essai ${attempt}/3) — nouvel essai dans 45 min : ${m.slice(0, 120)}`);
      setTimeout(() => { void jobBusinessMentor(attempt + 1).catch(err => console.error('[mentor] relance :', err instanceof Error ? err.message : err)); }, 45 * 60_000);
      return;
    }
    throw e;
  }
  if (!idea) { console.warn('[mentor] aucune proposition exploitable'); return; }
  await deliver(idea, `mentor:${today()}`);
  console.log(`[mentor] ${idea.kind} — ${idea.title}`);
}

const ALERT_SYSTEM = `Tu surveilles l'actualité pour Kouider (FIK Conciergerie : location de voitures et conciergerie à Oran, Algérie ; il vit à Bruxelles ; clients surtout diaspora).
Cherche sur le web les nouvelles des DERNIÈRES 24-48 HEURES qui changent quelque chose pour son business : lois/décrets (import, change, location, fiscalité), devises euro-dinar, vols/ports/visas/frontières, carburant, sécurité, grève, météo extrême à Oran, gros événement à Oran, concurrent, opportunité qui se ferme vite.
Cherche AUSSI les occasions de gagner de l'argent, même hors de FIK : un business à lancer, un marché qui s'ouvre, un appel d'offres, une aide ou subvention, une bonne affaire (voiture, local, stock) à saisir.
Ne remonte QUE ce qui est vraiment important et nouveau. Si rien de tel : {"items":[]}.
Réponds UNIQUEMENT avec ce JSON : {"items":[{"title":"...","country":"pays concerné (Algérie, Belgique, France, Europe, Monde…)","date":"date de l'annonce AAAA-MM-JJ","what":"ce qui se passe (2-3 phrases, avec la source)","impact":"risque|opportunite","why_for_kouider":"ce que ça change pour lui","action":"ce qu'il devrait faire","spoken":"3-4 phrases orales pour le lui dire au téléphone","urgent":true|false,"call":true|false}]}
VÉRIFIE LE PAYS : une grève/loi/hausse en Tunisie, au Maroc ou ailleurs ne concerne PAS l'Algérie (03/11 : grève carburant TUNISIENNE annoncée comme algérienne). Dis le pays dans "spoken".
NOUVEAU = annoncé dans les 3 derniers jours : une règle en vigueur depuis des mois (ex. seuil devises 1 000 € de la LF 2026) n'est PAS une actu. "date" est OBLIGATOIRE.
ÉVÉNEMENT DÉJÀ PASSÉ = INTERDIT : une perturbation, grève, météo, salon… dont les dates sont avant aujourd'hui n'est plus une actu (22/11 : brouillard « mercredi 18-19 nov » envoyé 3 jours après).
call = true pour une VRAIE occasion de gagner de l'argent, concrète et chiffrable, qui mérite un appel (pas une simple info).`;

const MONTHS: Record<string, number> = { janv: 0, jan: 0, fevr: 1, fev: 1, févr: 1, fév: 1, mars: 2, avr: 3, mai: 4, juin: 5,
  juil: 6, aout: 7, août: 7, sept: 8, sep: 8, oct: 9, nov: 10, dec: 11, déc: 11 };
/** Vrai si le texte cite des dates (« 18-19 nov », « 20 novembre ») et qu'elles sont TOUTES avant aujourd'hui. */
export function pastEvent(text: string, now = new Date()): boolean {
  const todayStr = now.toLocaleDateString('en-CA', { timeZone: TZ });
  const [y, m, dd] = todayStr.split('-').map(Number);
  const todayUtc = Date.UTC(y, m - 1, dd);
  const dates: number[] = [];
  const re = /\b(\d{1,2})(?:\s*(?:-|–|au|et)\s*(\d{1,2}))?(?:er)?\s+(janv|jan|févr|fevr|fév|fev|mars|avr|mai|juin|juil|août|aout|sept|sep|oct|nov|déc|dec)[a-zéû]*\.?/gi;
  for (const mt of text.matchAll(re)) {
    const mon = MONTHS[mt[3].toLowerCase()];
    if (mon === undefined) continue;
    for (const day of [mt[1], mt[2]].filter(Boolean).map(Number)) {
      if (day < 1 || day > 31) continue;
      let t = Date.UTC(y, mon, day);
      if (t - todayUtc > 200 * 86_400_000) t = Date.UTC(y - 1, mon, day);   // « 28 déc » lu en janvier
      dates.push(t);
    }
  }
  return dates.length > 0 && dates.every(t => t < todayUtc);
}

/** « La mesure s'arrête le 31 décembre » : une fin annoncée peut avoir été prolongée depuis. */
export function announcesEnd(i: { title: string; what: string }): boolean {
  return /\b(fin d|expir|s'arr[êe]te|prend(?:ra)? fin|se termine|dernier d[ée]lai|suppression|supprim|n'est plus|ne sera plus|jusqu'au)/i.test(`${i.title} ${i.what}`.replace(/’/g, "'"));
}
/** 28/12 : « fin de l'exemption de visa le 31/12 » envoyé alors qu'Alger l'avait prolongée jusqu'à fin 2027 une semaine avant.
 *  Toute fin de mesure est recherchée une 2e fois ; pas confirmée = pas envoyée. */
export async function stillTrue(i: { title: string; what: string; country?: string }, ask?: (q: string) => Promise<string>): Promise<boolean> {
  const q = `Aujourd'hui : ${new Date().toLocaleDateString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' })}. Info à contrôler : « ${i.title} » (${i.country ?? '?'}). ${i.what}\nCherche sur le web si cette mesure a été PROLONGÉE, reconduite, reportée ou annulée ces dernières semaines (cherche « prolongation », « reconduit », « ${new Date().getFullYear() + 1} »). Un article ancien qui donne l'ancienne date ne prouve rien : c'est le plus RÉCENT qui compte.\nRéponds UNIQUEMENT : {"verdict":"confirme|prolonge|inconnu","date_article":"AAAA-MM-JJ","source":"..."}`;
  const out = await (ask ?? (async t => (await import('./ai-util.js')).research(t, { rounds: 4, max: 500, sessionId: 'business_mentor' })))(q).catch(() => '');
  const ok = /"verdict"\s*:\s*"confirm/i.test(out);
  if (!ok) console.warn(`[mentor] veille : fin de mesure non confirmée, pas envoyée — ${i.title} — ${out.slice(0, 200)}`);
  return ok;
}

/** Veille actu (2×/jour) : un risque/une opportunité URGENTE → appel tout de suite ; le reste par message. */
export async function jobMentorNewsWatch(): Promise<void> {
  const day = new Date().toLocaleDateString('fr-BE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const run = await runReadOnlyAgent(`Nous sommes le ${day}. Fais la veille maintenant (recherche web sur ces derniers jours), puis réponds avec le JSON.`,
    { system: ALERT_SYSTEM, sessionId: 'business_mentor', maxRounds: 8, maxTokens: 2500 });
  const a = run.text.indexOf('{'), z = run.text.lastIndexOf('}');
  let items: Array<{ title: string; country?: string; date?: string; what: string; impact: string; why_for_kouider: string; action: string; spoken: string; urgent: boolean; call?: boolean }> = [];
  try { items = (JSON.parse(run.text.slice(a, z + 1)).items ?? []).filter((i: { title?: string }) => i?.title); } catch { return; }
  if (!items.length) return;

  let seen: string[] = [];
  try { seen = JSON.parse((await kvGet(ALERTS_KEY)) ?? '[]') as string[]; } catch { /* vide */ }
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim().slice(0, 60);
  // 06/11 : appel « l'euro a pété un record à 282 » alors que le square était à 274,5 → un chiffre euro/dinar
  // qui ne colle pas (± 2 %) au vrai taux du square = actu écartée (ni message ni appel)
  let square = 0;
  try { square = (await (await import('./gold.js')).goldMarket()).squareEurDzd; } catch { /* pas de contrôle */ }
  const fxWrong = (i: (typeof items)[number]): boolean => {
    const t = `${i.title} ${i.what} ${i.spoken}`;
    if (!square || !/taux|change|square|dinar|dzd|marché noir/i.test(t)) return false;
    const nums = [...t.matchAll(/\b(2[0-9]{2}|3[0-4][0-9])(?:[.,]\d+)?\b/g)].map(m => Number(m[1]));
    const bad = nums.length > 0 && nums.every(n => Math.abs(n - square) / square > 0.02);
    if (bad) console.warn(`[mentor] veille : actu change écartée (${nums.join('/')} ≠ square ${square}) — ${i.title}`);
    return bad;
  };
  // 06/11 : pays qui ne le concerne pas (grève tunisienne) ou « actu » vieille de plusieurs mois → écartée
  const offTopic = (i: (typeof items)[number]): boolean => {
    const c = `${i.country ?? ''}`.toLowerCase();
    const where = `${c} ${i.title} ${i.what}`.toLowerCase();
    const foreign = /tunisi|maroc|marocain|libye|egypte|mauritanie|senegal|sénégal/.test(where) && !/alg[ée]ri|oran|belgi|france|europ|monde/.test(c);
    // 22/11 : « brouillard 18-19 nov » envoyé le 22 → date obligatoire, ≤ 3 jours, et un événement dont
    // toutes les dates citées sont passées (veille comprise) = écarté
    const d = i.date ? Date.parse(i.date) : NaN;
    const old = !Number.isFinite(d) || Date.now() - d > 3 * 86_400_000 || pastEvent(`${i.title} ${i.what}`);
    if (foreign || old) console.warn(`[mentor] veille : actu écartée (${foreign ? `pays ${i.country ?? '?'}` : `ancienne/passée ${i.date ?? 'sans date'}`}) — ${i.title}`);
    return foreign || old;
  };
  const picked = items.filter(i => !seen.includes(norm(i.title)) && !fxWrong(i) && !offTopic(i)).slice(0, 3);
  const fresh: typeof picked = [];
  for (const i of picked) if (!announcesEnd(i) || await stillTrue(i)) fresh.push(i);
  if (!fresh.length) return;
  await kvSet(ALERTS_KEY, JSON.stringify([...seen, ...fresh.map(i => norm(i.title))].slice(-60)), 14 * 86_400);

  // 11/11 (Kouider « oui ») : les actus et opportunités arrivent PAR MESSAGE seulement, plus jamais en appel (refusés à chaque fois 08-10/11)
  for (const i of fresh) {
    const text = `${i.impact === 'risque' ? '⚠️ Risque' : '📈 Opportunité'} — ${i.title}${i.country ? ` (${i.country})` : ''}\n\n${i.what}\n\nPour toi : ${i.why_for_kouider}\nÀ faire : ${i.action}`;
    await queueTelegramMessage(text).catch(() => {});
    emitProactive(i.title.slice(0, 100), i.urgent ? 'alert' : 'info', text);
  }
  console.log(`[mentor] veille : ${fresh.length} nouvelle(s)`);
}

function findIdea(list: MentorIdea[], ref: string): MentorIdea | undefined {
  const r = ref.trim().toLowerCase();
  if (!r) return list[list.length - 1];
  return list.find(i => i.id === ref) ?? [...list].reverse().find(i => i.title.toLowerCase().includes(r));
}

/** Outil business_mentor (Kouider uniquement). */
export async function businessMentorTool(input: Record<string, unknown>, sessionId?: string): Promise<string> {
  if (/houari/i.test(sessionId ?? '')) return '❌ Réservé à Kouider.';
  const action = String(input['action'] ?? 'history');
  const ref = String(input['idea'] ?? '');

  if (action === 'new') {
    const focus = String(input['focus'] ?? '').trim();
    void (async () => {
      const idea = await generateMentorIdea(focus).catch(() => null);
      if (!idea) { await queueTelegramMessage('❌ Je n\'ai pas réussi à sortir une proposition solide, je réessaie plus tard.').catch(() => {}); return; }
      const list = await history(); list.push(idea); await saveHistory(list);
      const text = ideaText(idea);
      await queueTelegramMessage(text).catch(() => {});
      emitProactive(idea.title.slice(0, 100), 'info', text);
    })();
    return `⏳ Je fais l'analyse${focus ? ` sur « ${focus} »` : ''} (recherche web + tes chiffres, 1 à 3 minutes). Le détail arrive sur Telegram et dans l'app.`;
  }

  const list = await history();
  if (action === 'history') {
    if (!list.length) return 'Aucune proposition encore. Dis « donne-moi une idée business » et je fais l\'analyse.';
    return list.slice(-10).reverse().map(i => `• [${i.id}] ${i.at.slice(0, 10)} ${i.kind} — ${i.title} (${i.status ?? 'proposee'})`).join('\n');
  }

  const idea = findIdea(list, ref);
  if (!idea) return '❌ Je ne retrouve pas cette proposition. Utilise action=history pour la liste.';
  const setStatus = async (s: MentorIdea['status']) => { idea.status = s; await saveHistory(list); };

  if (action === 'show') return ideaText(idea);
  if (action === 'reject') { await setStatus('refusee'); return `👍 Je laisse tomber « ${idea.title} » et je n'y reviens pas.`; }
  if (action === 'paper') {
    await setStatus('sur_papier');
    const material = ideaText(idea) + `\n\nProposé le ${idea.at.slice(0, 10)} par Dzaryx, conseiller business de Kouider.`;
    return startDossierJob(`Plan — ${idea.title}`, () => writeDossier(`Plan — ${idea.title}`,
      'Business plan interne pour Kouider (décideur) : contexte, opportunité, plan d\'action détaillé, contacts, chiffres, risques, prochaines étapes.', material));
  }
  if (action === 'execute') {
    await setStatus('en_cours');
    const r = await createMissionTool({
      title: `Suivi — ${idea.title}`.slice(0, 60),
      instruction: `Kouider a validé ce plan, suis son avancement et dis-lui chaque semaine la prochaine étape concrète, ce qui bloque, et les infos nouvelles (web) utiles. Plan :\n${ideaText(idea).slice(0, 2500)}`,
      cron: '0 10 * * 3', when: 'chaque mercredi à 10h', delivery: 'call_if_important', always_report: true,
    }, sessionId);
    return `${r}\n\nPlan validé. Les étapes : ${idea.steps.slice(0, 5).join(' ; ') || 'voir le détail'}.`
      + ' Pour les actions qui demandent ton accord (envoyer un mail, appeler, ajouter dans ton agenda), fais-les maintenant avec moi étape par étape.';
  }
  return '❌ action inconnue (new, history, show, paper, execute, reject).';
}
