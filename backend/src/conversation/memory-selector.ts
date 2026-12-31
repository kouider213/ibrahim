import { supabase, getMemoryFacts } from '../integrations/supabase.js';
import { rankFacts } from '../integrations/semantic-memory.js';

// 4 chars ≈ 1 token (mixed French/English/Arabic estimate)
const CHARS_PER_TOKEN = 4;

const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const EMPTY = new Set(['avec', 'pour', 'dans', 'quoi', 'quel', 'quelle', 'comment', 'cest', 'est', 'que', 'qui', 'les', 'des', 'une', 'mon', 'mes', 'ton', 'tes', 'sur', 'pas', 'plus', 'tout', 'fait', 'faire', 'dire', 'veux', 'dois', 'kouider', 'dzaryx', 'aussi', 'moi', 'toi', 'nous', 'vous', 'elle', 'son', 'ses', 'cette', 'plan', 'jai', 'suis', 'etre', 'avoir', 'peux', 'donne', 'envoie', 'voila', 'demain', 'hier', 'appel']);
export const wordsOf = (t: string): string[] => [...new Set(flat(t).replace(/'/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length > 2 && !EMPTY.has(w)))];
/** Un mot rare compte plus qu'un mot courant ; un mot commun aux souvenirs ne prouve rien. 30/12 : les anciens points fixes (identité, fraîcheur)
 *  passaient devant le bon souvenir, qui était pourtant 1er par le sens. */
export function rankMemory<T extends { id: string; key: string; value: string; updated_at: string; confidence: number }>(facts: T[], query: string, sim: Map<string, number>): Array<{ fact: T; score: number }> {
  const text = new Map(facts.map(f => [f.id, ` ${flat(`${clean(f.key)} ${f.value}`).replace(/[^a-z0-9]+/g, ' ')} `]));
  const w = wordsOf(query).map(x => { const stem = x.length > 5 ? x.slice(0, -1) : x, n = facts.filter(f => text.get(f.id)!.includes(` ${stem}`)).length; return { stem, idf: n ? Math.log(1 + facts.length / n) : 0 }; });
  const sims = [...sim.values()].sort((a, b) => a - b), mid = sims[sims.length >> 1] ?? 0;
  if (!w.length) return [];
  return facts.map(f => {
    const word = w.reduce((a, x) => a + (text.get(f.id)!.includes(` ${x.stem}`) ? x.idf : 0), 0), s = sim.get(f.id), close = s !== undefined && s - mid > 0.07 ? (s - mid) * 45 : 0;   // écart réel avec un souvenir quelconque : « merci » ne ressemble à rien
    const age = (Date.now() - Date.parse(f.updated_at)) / 86_400_000;
    return { fact: f, score: word + close + (word || close ? Math.max(0, 1 - age / 180) : 0) };
  }).filter(x => x.score >= 2.5).sort((a, b) => b.score - a.score);
}
/** Les codes internes (empreinte, « migrated:… ») ne servent à rien au cerveau : ils mangeaient la moitié de la place. */
export const clean = (key: string): string => /^[0-9a-f]{40,}$|^(migrated|vif|appel_)/.test(key) ? '' : key.replace(/_/g, ' ');

/** 31/12 : « va commencer le sport lundi », dit en octobre, ressortait encore. Un souvenir lié à un moment précis ne vaut que 10 jours après avoir été dit. */
export function expired(f: { value: string; updated_at: string }, now = Date.now()): boolean {
  if (!/\b(avant|pour|d[eè]s|jusqu.?[àa]|va \S+( \S+){0,3}|commence\w*( \S+){0,2}) (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain)\b|\b(demain|ce soir|ce matin|cet apr[eè]s-midi|aujourd.hui|cette semaine|ce week-?end|la semaine prochaine|en ce moment)\b/i.test(f.value)) return false;
  const m = /\(dit le (\d{2})\/(\d{2})\/(\d{4})\)/.exec(f.value), at = m ? Date.parse(`${m[3]}-${m[2]}-${m[1]}T12:00:00Z`) : Date.parse(f.updated_at);
  return now - at > 10 * 86_400_000;
}

export interface MemoryContextResult {
  entries:       Array<{ content: string; category: string }>;
  source:        'memory_facts' | 'ibrahim_memory' | 'empty';
  totalFacts:    number;
  selectedFacts: number;
  tokenEstimate: number;
}

export async function buildMemoryContext(
  userMessage: string,
  maxTokens = 300,
  userId    = 'kouider',
): Promise<MemoryContextResult> {
  const maxChars = maxTokens * CHARS_PER_TOKEN;

  // ── Primary: memory_facts (L2 Semantic, scored) ───────────────
  try {
    const facts = (await getMemoryFacts({ is_current: true, limit: 200, user_id: userId })).filter(f => !expired(f));

    if (facts.length > 0) {
      // Proximité de sens (embeddings) en plus des mots-clés — abandonnée après 1,2 s pour ne pas ralentir la réponse
      const semantic = await rankFacts(userMessage, facts, 1200);
      const sim = new Map(semantic?.map(r => [r.item.id, r.score]) ?? []);
      const scored = rankMemory(facts, userMessage, sim), best = scored[0]?.score ?? 0;
      const entries: Array<{ content: string; category: string }> = [], seen: string[] = [];
      let usedChars = 0;
      for (const { fact, score } of scored) {
        if (entries.length >= 10 || score < best * 0.35) break;
        const k = clean(fact.key), line = `${k ? `${k} : ` : ''}${fact.value}`.slice(0, 420), sig = flat(fact.value).slice(0, 60);
        if (seen.includes(sig) || usedChars + line.length > maxChars) continue;
        seen.push(sig); entries.push({ content: line, category: fact.domain }); usedChars += line.length + 1;
      }

      const tokenEstimate = Math.round(usedChars / CHARS_PER_TOKEN);
      console.log(
        `[memory-engine] source=memory_facts total=${facts.length} selected=${entries.length} ~${tokenEstimate}tok budget=${maxTokens}tok`,
      );

      return {
        entries,
        source:        'memory_facts',
        totalFacts:    facts.length,
        selectedFacts: entries.length,
        tokenEstimate,
      };
    }
  } catch (err) {
    console.error('[memory-engine] memory_facts fetch failed, falling back:', (err as Error).message);
  }

  // ── Fallback: ibrahim_memory (legacy FIFO, budget-capped) ─────
  try {
    const { data } = await supabase
      .from('ibrahim_memory')
      .select('content, category')
      .order('created_at', { ascending: false })
      .limit(20);

    const raw = (data ?? []) as Array<{ content: string; category: string }>;
    const entries: Array<{ content: string; category: string }> = [];
    let usedChars = 0;

    for (const entry of raw) {
      const line = `[${entry.category}] ${entry.content}`;
      if (usedChars + line.length + 1 > maxChars) break;
      entries.push(entry);
      usedChars += line.length + 1;
    }

    const tokenEstimate = Math.round(usedChars / CHARS_PER_TOKEN);
    console.log(
      `[memory-engine] source=ibrahim_memory(fallback) total=${raw.length} selected=${entries.length} ~${tokenEstimate}tok budget=${maxTokens}tok`,
    );

    return {
      entries,
      source:        'ibrahim_memory',
      totalFacts:    raw.length,
      selectedFacts: entries.length,
      tokenEstimate,
    };
  } catch (err) {
    console.error('[memory-engine] fallback ibrahim_memory also failed:', (err as Error).message);
    return { entries: [], source: 'empty', totalFacts: 0, selectedFacts: 0, tokenEstimate: 0 };
  }
}
