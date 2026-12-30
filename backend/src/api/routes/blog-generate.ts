import { ruleText } from '../../integrations/rental-rules.js';
// Génération d'articles de blog SEO pour le site Fik Conciergerie.
// Réutilise les providers LLM (Groq gratuit → OpenAI) déjà configurés.
// POST /api/blog-generate { topic: string, lang?: 'fr' }
import { Router } from 'express';
import { extractBearerToken, identifyMobileActor } from '../../auth/tokens.js';

const router = Router();
const GROQ_KEY   = process.env['GROQ_API_KEY'];
const OPENAI_KEY = process.env['OPENAI_API_KEY'];

interface Article { title: string; excerpt: string; body: string; }

const words = (a: Article): number => a.body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;

function parseObj(out: string): Article | null {
  let s = out.replace(/^```json\s*/i, '').replace(/```$/g, '').trim();
  const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  try {
    const o = JSON.parse(s) as Partial<Article>;
    if (o.title && o.body) return { title: String(o.title), excerpt: String(o.excerpt ?? ''), body: String(o.body) };
  } catch { /* ignore */ }
  return null;
}

async function generate(topic: string, rework?: { article: Article; ask: string }): Promise<{ ok: boolean; article?: Article; error?: string }> {
  const sys =
    `Tu es rédacteur SEO pour "Fik Conciergerie", une agence à Oran (Algérie) : location de voitures ${ruleText('sans caution').replace(/^caution/, 'avec caution')}, ` +
    `vente de véhicules, immobilier et packs séjour, au service de la diaspora algérienne. ` +
    `Rédige un article de blog en FRANÇAIS, ton professionnel et chaleureux, utile et concret (pas de blabla). ` +
    `Structure le corps en HTML simple : <h2>, <p>, <ul><li>. 500-700 mots. ` +
    `Termine par un appel à l'action vers la réservation WhatsApp. ` +
    `Réponds UNIQUEMENT en JSON : {"title": "...", "excerpt": "phrase d'accroche ~140 caractères", "body": "<h2>...</h2><p>...</p>"}`;

  const providers: Array<{ name: string; url: string; model: string; k?: string }> = [
    { name: 'groq',   url: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-120b', k: GROQ_KEY },
    { name: 'openai', url: 'https://api.openai.com/v1/chat/completions',      model: 'gpt-4o-mini',            k: OPENAI_KEY },
  ];

  let lastErr = '';
  const { default: axios } = await import('axios');
  for (const p of providers) {
    if (!p.k) continue;
    try {
      const messages: Array<{ role: string; content: string }> = [{ role: 'system', content: sys }, { role: 'user', content: rework ? `Voici un article existant :\n${JSON.stringify(rework.article)}\n\nRéécris-le en suivant cette demande : ${rework.ask}\nGarde tous les faits, prix et conditions tels quels, n'en invente aucun. Rends l'article complet.` : `Sujet de l'article : ${topic}\nTitre de 30 à 70 lettres avec « Oran » ou « Algérie ». Accroche de 90 à 165 lettres. Au moins 3 <h2> et une liste. N'invente ni prix, ni loi, ni chiffre : si tu n'es pas sûr, dis de vérifier ou de nous demander.` }];
      let best: Article | null = null;
      for (let turn = 0; turn < 3; turn++) {   // 30/12 : 297 mots rendus pour 450 demandés → on lui redemande une fois de développer
      const r = await axios.post(p.url, {
        model: p.model,
        messages,
        temperature: 0.7,
        response_format: { type: 'json_object' },
      }, { headers: { Authorization: `Bearer ${p.k}` }, timeout: 45_000 }).catch((e: Error) => { if (turn === 2 && !best) throw e; return null; });   // Groq rend parfois un JSON cassé (400) : on refait
      if (!r) continue;
      const data = r.data;
      const out = (data.choices?.[0]?.message?.content as string | undefined) ?? '';
      const article = parseObj(out);
      if (article && (!best || words(article) > words(best))) best = article;
      if (!article || words(article) >= 450) break;
      messages.push({ role: 'assistant', content: out }, { role: 'user', content: `Il n'y a que ${words(article)} mots. Renvoie l'article COMPLET, même format JSON, entre 500 et 700 mots : développe chaque partie avec des conseils pratiques et des réponses aux questions que se pose un voyageur. N'invente aucun prix, délai, service ni condition.` });
      }
      if (best) return { ok: true, article: best };
      lastErr += ` || ${p.name}: format inattendu`;
    } catch (err) {
      lastErr += ` || ${p.name}: ` + (err instanceof Error ? err.message : String(err));
    }
  }
  // 30/12 : Groq à court (429) → les autres cerveaux gratuits prennent le relais, il ne voit jamais la limite
  try {
    const { ai } = await import('../../integrations/ai-util.js');
    const ask = rework ? `Voici un article existant :\n${JSON.stringify(rework.article)}\n\nRéécris-le en suivant cette demande : ${rework.ask}\nGarde tous les faits, prix et conditions tels quels, n'en invente aucun. Rends l'article complet.` : `Sujet de l'article : ${topic}. N'invente ni prix, ni loi, ni chiffre.`;
    const article = parseObj(await ai(ask, { system: sys, max: 4000 }));
    if (article) return { ok: true, article };
  } catch (err) { lastErr += ` || relais: ${err instanceof Error ? err.message : String(err)}`; }
  console.warn('[blog]', lastErr);
  return { ok: false, error: 'Les rédacteurs gratuits sont occupés. Réessaie dans une minute.' };
}

router.post('/', async (req, res) => {
  // 29/12 : réservé au site connecté en admin (jeton interne) ou à l'app. Avant, un inconnu pouvait faire écrire l'IA sur nos quotas.
  const tok = process.env['INTERNAL_API_TOKEN'], bearer = extractBearerToken(req);
  if (!(tok && req.headers['x-internal-token'] === tok) && !(bearer && identifyMobileActor(bearer))) { res.status(401).json({ error: 'non autorisé' }); return; }
  const { topic, article, ask } = req.body as { topic?: string; article?: Partial<Article>; ask?: string };
  if (article?.title && article.body && typeof ask === 'string' && ask.trim()) {   // « plus court », « ajoute les papiers à préparer »…
    const w = await generate('', { article: { title: String(article.title).slice(0, 200), excerpt: String(article.excerpt ?? '').slice(0, 400), body: String(article.body).slice(0, 16_000) }, ask: ask.trim().slice(0, 400) });
    if (!w.ok) { res.status(502).json({ error: w.error ?? 'réécriture échouée' }); return; }
    res.json({ article: w.article }); return;
  }
  if (!topic || typeof topic !== 'string' || topic.trim().length < 3) {
    res.status(400).json({ error: 'topic requis' }); return;
  }
  const r = await generate(topic.trim().slice(0, 200));
  if (!r.ok) { res.status(502).json({ error: r.error ?? 'génération échouée' }); return; }
  res.json({ article: r.article });
});

export default router;
