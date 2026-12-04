/**
 * ESCOUADE D'AGENTS (27/10/2026) — « Dzaryx, lance l'escouade : prépare-moi l'été 2027 ». Le chef découpe l'objectif en
 * 2 à 4 missions (chercheur, analyste, rédacteur…), chaque agent travaille EN MÊME TEMPS avec les outils de lecture
 * (réservations, finances, web, mails…), et la page JARVIS › ESCOUADE montre chaque fenêtre avancer en direct.
 * À la fin, le chef assemble un plan unique (Telegram + app). Lecture seule : rien n'est envoyé ni modifié, les actions
 * sont proposées à Kouider. Séance : app_kv `squad:<id>` + `squad:last`.
 */
import { randomUUID } from 'crypto';
import { kvGet, kvSet } from './app-store.js';
import { createAnthropic, CLAUDE_MAIN, QUALITY } from './anthropic-compat.js';
import { runReadOnlyAgent } from './readonly-agent.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { jsonOf } from './media-util.js';
import { inSandbox } from './crash-test-sandbox.js';

interface Agent { name: string; icon: string; task: string; status: 'waiting' | 'working' | 'done' | 'error'; steps: Array<{ at: string; text: string }>; result?: string }
export interface Squad { id: string; goal: string; started: string; status: 'planning' | 'working' | 'merging' | 'done' | 'error'; agents: Agent[]; final?: string }

const TOOL_WORDS: Record<string, string> = {
  web_search: '🔎 cherche sur le web', list_bookings: '📅 lit les réservations', get_financial_report: '💶 lit les finances', get_revenue_report: '💶 lit le chiffre d\'affaires',
  get_fleet_status: '🚗 regarde la flotte', list_emails: '📧 lit les mails', read_email: '📧 lit un mail', get_upcoming_seasons: '🗓️ regarde les saisons',
  list_prospects: '🎯 lit les prospects', get_site_analytics: '📈 lit les visites du site', recall_memory: '🧠 fouille la mémoire', suggest_smart_pricing: '💡 calcule les prix',
  get_client_history: '👤 lit l\'historique client', check_car_availability: '🚗 vérifie les dispos', get_finance_dashboard: '💶 lit le tableau financier', list_leads: '🎯 lit les demandes', get_client_brain: '👤 lit une fiche client', prospect_replies: '📬 lit les réponses prospects', list_reviews: '⭐ lit les avis', get_expenses: '🧾 lit les dépenses', get_news: '📰 lit l\'actu', fetch_url: '🌐 ouvre une page',
};
const stepText = (tool: string, input: Record<string, unknown>) => {
  const q = String(input['query'] ?? input['q'] ?? input['search'] ?? '').slice(0, 60);
  return `${TOOL_WORDS[tool] ?? `⚙️ ${tool.replace(/_/g, ' ')}`}${q ? ` : « ${q} »` : ''}`;
};

const key = (id: string) => `squad:${id}`;
async function save(s: Squad): Promise<void> {
  await kvSet(key(s.id), JSON.stringify(s), 3 * 86_400);
  await kvSet('squad:last', s.id, 3 * 86_400);
}
export async function getSquad(id?: string): Promise<Squad | null> {
  const sid = id || (await kvGet('squad:last').catch(() => null));
  if (!sid) return null;
  try { return JSON.parse((await kvGet(key(sid))) ?? 'null') as Squad | null; } catch { return null; }
}

// 04/12 Kouider : l'Escouade doit chercher et proposer avec SA vraie situation (agenda, argent, position à l'étranger,
// parc des partenaires qui louent aussi de leur côté) — sinon « parc à l'arrêt, remplissez 16 voitures ».
let sitCache: { at: number; text: string } = { at: 0, text: '' };
async function situation(): Promise<string> {
  if (Date.now() - sitCache.at > 10 * 60_000) sitCache = { at: Date.now(), text: await (await import('./mes-biens.js')).kouiderSituation().catch(() => '') };
  return sitCache.text ? `\nSA SITUATION RÉELLE (à respecter dans toute proposition) :\n${sitCache.text}\n` : '';
}

async function plan(goal: string): Promise<Array<{ name: string; icon: string; task: string }>> {
  const sit = await situation();
  const r = await createAnthropic().messages.create({ model: CLAUDE_MAIN, max_tokens: 1500, messages: [{ role: 'user', content:
`Tu es le chef d'une escouade d'agents IA qui travaillent pour Kouider (FIK Conciergerie : location de voitures à Oran gérée à distance, sites web FIK Sites).
Objectif de Kouider : « ${goal} »${sit}
Découpe en 2 à 4 missions qui peuvent avancer EN MÊME TEMPS, sans se marcher dessus (ex. Chercheur marché, Analyste chiffres FIK, Stratège, Rédacteur).
Les agents ont seulement des outils de LECTURE : réservations, finances, flotte, mails, prospects, avis, saisons, recherche web, pages web.
Réponds UNIQUEMENT : {"agents":[{"name":"nom court","icon":"un emoji","task":"mission précise en 30 mots maximum"}]}` }] }, QUALITY);
  const j = jsonOf<{ agents?: Array<{ name: string; icon: string; task: string }> }>(r.content.map(b => (b.type === 'text' ? b.text : '')).join(''));
  return (j?.agents ?? []).slice(0, 4).filter(a => a.task);
}

async function run(s: Squad, onDone?: (final: string, s: Squad) => Promise<void>): Promise<void> {
  try {
    const p = await plan(s.goal);
    if (!p.length) throw new Error('découpage impossible');
    s.agents = p.map(a => ({ ...a, status: 'waiting', steps: [] }));
    s.status = 'working';
    await save(s);
    let pending = Promise.resolve();
    const persist = () => { pending = pending.then(() => save(s)).catch(() => {}); };   // écritures dans l'ordre
    await Promise.all(s.agents.map(async (a, i) => {
      await new Promise(r => setTimeout(r, i * 1500));   // départs décalés (limites de débit)
      a.status = 'working'; a.steps.push({ at: new Date().toISOString(), text: '🚀 au travail' }); persist();
      try {
        const out = await runReadOnlyAgent(
          `Aujourd'hui : ${new Date().toISOString().slice(0, 10)} (pense à cette année dans tes recherches web). Tu es l'agent « ${a.name} » d'une escouade. Objectif global de Kouider : « ${s.goal} ».${await situation()}\nTA mission : ${a.task}\n`
          + 'Travaille avec tes outils (vraies données), puis rends un résultat concret et court (8 à 15 lignes) : faits trouvés avec leur source, chiffres, recommandations.\n'
          + 'VÉRITÉ (04/12) : chaque chiffre venu du web = sa source entre parenthèses (site + date), sinon ne le donne pas. Une prévision n\'est pas un fait (« selon X, prévision »). '
          + 'Chiffres FIK = seulement ce que tes outils renvoient. Pour chaque prospect / lieu cité, écris sa VILLE telle que l\'outil la donne. Jamais de « taux d\'occupation » ni de « parc à l\'arrêt » : les propriétaires louent aussi de leur côté.',
          { sessionId: `squad_${s.id}_${i}`, maxRounds: 7, maxTokens: 1500, quality: true,
            onStep: st => { a.steps.push({ at: new Date().toISOString(), text: stepText(st.tool, st.input) }); a.steps = a.steps.slice(-12); persist(); } });
        a.result = out.text; a.status = 'done'; a.steps.push({ at: new Date().toISOString(), text: '✅ terminé' });
      } catch (err) {
        a.status = 'error'; a.result = `❌ ${err instanceof Error ? err.message : String(err)}`;
      }
      persist();
    }));
    await pending;
    s.status = 'merging'; await save(s);
    const r = await createAnthropic().messages.create({ model: CLAUDE_MAIN, max_tokens: 1600, messages: [{ role: 'user', content:
`Objectif de Kouider : « ${s.goal} ».${await situation()}\nVoici le travail de ton escouade :\n\n${s.agents.map(a => `## ${a.icon} ${a.name}\n${a.result ?? '(rien)'}`).join('\n\n')}\n\n`
+ 'Assemble UN plan final pour Kouider : 3 lignes de synthèse, puis les actions numérotées (qui, quoi, quand, combien), puis les risques. Chaque action doit être faisable avec SON agenda, SON argent et depuis là où il est (à distance si à l\'étranger). Retire tout ce qui contredit sa situation (ex. « parc à l\'arrêt / 0 % d\'occupation » : faux, les propriétaires louent aussi). Tutoie-le, français simple, pas de tableau, pas d\'invention.' }] }, QUALITY);
    s.final = r.content.map(b => (b.type === 'text' ? b.text : '')).join('').trim();
    // 04/12 Kouider : « vérifie que ce qu'il dit est vrai » → relecture : chaque affirmation doit être appuyée par le travail
    // des agents (avec source) ET compatible avec sa situation ; sinon retirée ou marquée « à vérifier ».
    s.status = 'merging'; await save(s);
    try {
      const v = await createAnthropic().messages.create({ model: CLAUDE_MAIN, max_tokens: 1800, messages: [{ role: 'user', content:
`Tu es le VÉRIFICATEUR. Voici la situation réelle de Kouider :${await situation()}\nVoici les résultats bruts des agents (avec leurs sources) :\n\n${s.agents.map(a => `## ${a.name}\n${a.result ?? '(rien)'}`).join('\n\n')}\n\nVoici le plan proposé :\n${s.final}\n\n`
+ 'Réécris le plan en gardant sa forme, mais : 1) retire tout chiffre ou fait qui n\'apparaît pas dans les résultats bruts ; 2) un chiffre du web sans source → retire-le ; une prévision → écris « prévision (source) » ; '
+ '3) retire ce qui contredit sa situation (parc à l\'arrêt / taux d\'occupation, démarchage en Belgique, actions sur place alors qu\'il est à l\'étranger, dépenses au-delà de ce qu\'il peut payer, recruter quelqu\'un pour gérer ses clients) ; '
+ '4) termine par une ligne « Vérifié : X affirmations gardées, Y retirées » puis la liste courte des points « à vérifier » avant d\'agir. Ne rajoute aucun fait. Tutoie-le, français simple.' }] }, QUALITY);
      const checked = v.content.map(b => (b.type === 'text' ? b.text : '')).join('').trim();
      if (checked.length > 200) s.final = checked;
    } catch (err) { console.warn('[squad] vérification:', err instanceof Error ? err.message : err); }
    s.status = 'done';
    await save(s);
    if (inSandbox()) return;   // crash-test : rien chez Kouider
    await queueTelegramMessage(`🛰️ Escouade terminée — « ${s.goal} »\n\n${s.final.replace(/\*\*/g, '')}`).catch(() => {});
    emitProactive(`🛰️ Escouade terminée : ${s.goal.slice(0, 60)}`, 'info', s.final.slice(0, 1500));
    if (onDone) await onDone(s.final, s).catch(err => console.warn('[squad] onDone:', err instanceof Error ? err.message : err));
  } catch (err) {
    s.status = 'error'; s.final = `❌ ${err instanceof Error ? err.message : String(err)}`;
    await save(s);
  }
}

/** onDone : appelé avec le plan final (pas en crash-test), ex. l'usine à business rappelle Kouider avec le résumé. */
export async function startSquad(goal: string, onDone?: (final: string, s: Squad) => Promise<void>): Promise<Squad> {
  const s: Squad = { id: randomUUID().slice(0, 8), goal: goal.slice(0, 400), started: new Date().toISOString(), status: 'planning', agents: [] };
  await save(s);
  void run(s, onDone);
  return s;
}

export async function squadTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'start');
  if (action === 'status') {
    const s = await getSquad();
    if (!s) return 'Aucune escouade lancée.';
    return `🛰️ « ${s.goal} » — ${s.status}\n${s.agents.map(a => `${a.icon} ${a.name} : ${a.status}${a.steps.length ? ` — ${a.steps[a.steps.length - 1]!.text}` : ''}`).join('\n')}${s.final ? `\n\n${s.final}` : ''}`;
  }
  const goal = String(input['goal'] ?? '').trim();
  if (!goal) return '❌ Quel objectif pour l\'escouade ?';
  // 17/11 Kouider : « fais une recherche … et crée un document, envoie-le-moi » → l'escouade promettait un Google Doc + PDF
  // qu'elle ne savait pas faire. document=true : à la fin, dossier soigné (create_presentation_doc) + PDF sur Telegram, tout seuls.
  const wantDoc = input['document'] === true;
  const docTitle = String(input['doc_title'] ?? '').trim() || goal.replace(/^(étude|recherche)\s*(de marché)?\s*(approfondie)?\s*(pour|sur)?\s*(le business de)?\s*/i, '').slice(0, 70);
  const s = await startSquad(goal, wantDoc ? async (final, sq) => {
    const material = `Objectif de l'étude : ${sq.goal}\n\n${sq.agents.map(a => `=== ${a.icon} ${a.name} — mission : ${a.task}\n${a.result ?? ''}`).join('\n\n')}\n\n=== PLAN FINAL ASSEMBLÉ\n${final}`;
    const { createPresentationDoc } = await import('./pro-doc.js');
    console.log('[squad] document :', (await createPresentationDoc({ title: docTitle, brief: `Étude pour Kouider : ${sq.goal}. Marché, chiffres, plan d'action, risques — uniquement ce que l'escouade a trouvé.`, material })).slice(0, 160));
  } : undefined);
  return `🛰️ Escouade lancée (« ${s.goal} ») : je découpe en 2 à 4 agents qui travaillent en même temps. Tu peux les regarder en direct dans l'app : JARVIS › 🛰️ Escouade. Le plan final arrive sur Telegram dans quelques minutes.${wantDoc ? ` Ensuite le dossier « ${docTitle} » se crée TOUT SEUL (Google Doc + PDF sur Telegram, 1-2 min de plus) : n'appelle PAS create_presentation_doc toi-même.` : ' ⚠️ AUCUN document ne sera créé (document=false) : ne promets ni Google Doc ni PDF ; s\'il en veut un, relance avec document=true.'}`;
}
