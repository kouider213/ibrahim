// LANGUES (25/12/2026) : espagnol à partir de zéro + anglais à perfectionner. Leçon du jour, prononciation, conversation corrigée.
// Tout est gratuit : voix Microsoft, transcription Gemini / Groq, cerveau gratuit. Les vocaux ne sont pas gardés. État : app_kv langues:<lang>.
import { ai, jsonOf, kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { speak } from './seller-talk.js';
import { COURSE, SCENES, type Lang, type Unit } from './langues-cours.js';
import { audioCards, cleanUnit, compareSpeech, emptyState, fixUnit, graded, keyOf, KNOWN_BOX, session, streak, type Grade, type LangState } from './langues-core.js';

export class LangError extends Error {}
const NAME: Record<Lang, string> = { es: 'espagnol d\'Espagne', en: 'anglais' };
const VOICE: Record<Lang, string> = { es: 'es-ES-AlvaroNeural', en: 'en-GB-RyanNeural' };
const KEY = (l: Lang) => `langues:${l}`;
export const asLang = (v: unknown): Lang => (v === 'en' ? 'en' : 'es');
const read = async (l: Lang): Promise<LangState> => ({ ...emptyState(), ...await kvJson<Partial<LangState>>(KEY(l), {}) });
let chain: Promise<unknown> = Promise.resolve();
function edit(l: Lang, fn: (s: LangState) => void): Promise<LangState> {   // une écriture à la fois : deux touches rapides ne s'effacent pas
  const p = chain.then(async () => {
    const s = await read(l); fn(s);
    for (const d of Object.keys(s.days).sort().slice(0, -400)) delete s.days[d];
    await kvPut(KEY(l), s); return s;
  });
  chain = p.catch(() => {}); return p;
}
const today = () => localNow().date;
const dayOf = (s: LangState) => (s.days[today()] ??= { n: 0, fresh: 0, talk: 0 });
const withFixes = (l: Lang, s: LangState): Unit[] => [fixUnit(l, s.mistakes), ...unitsOf(l, s)];
const unitsOf = (l: Lang, s: LangState): Unit[] => [...COURSE[l], ...s.extra];

export async function overview(l: Lang) {
  const s = await read(l), units = unitsOf(l, s), t = today(), mine = session(withFixes(l, s), s, t);
  const known = (u: Unit) => u.cards.filter(c => (s.cards[c.id]?.b ?? -1) >= KNOWN_BOX).length, seen = (u: Unit) => u.cards.filter(c => s.cards[c.id]).length;
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.parse(`${t}T12:00:00Z`) - (6 - i) * 86_400_000).toISOString().slice(0, 10); return { d, n: (s.days[d]?.n ?? 0) + (s.days[d]?.talk ?? 0) }; });
  return { lang: l, streak: streak(s.days, t), today: s.days[t] ?? { n: 0, fresh: 0, talk: 0 }, week, session: mine,
    units: units.map(u => ({ id: u.id, title: u.title, total: u.cards.length, seen: seen(u), known: known(u), cards: u.cards })),
    seen: Object.keys(s.cards).length, known: units.reduce((a, u) => a + known(u), 0), total: units.reduce((a, u) => a + u.cards.length, 0),
    canMore: units.every(u => u.cards.every(c => s.cards[c.id])), mistakes: s.mistakes.slice(0, 20), scenes: SCENES.map(({ id, title, hint }) => ({ id, title, hint })) };
}

export async function grade(l: Lang, id: string, g: Grade): Promise<{ ok: true }> {
  if (!['again', 'ok', 'easy'].includes(g)) throw new LangError('Note inconnue');
  await edit(l, s => {
    if (!withFixes(l, s).some(u => u.cards.some(c => c.id === id))) throw new LangError('Phrase introuvable');
    const d = dayOf(s); d.n++; if (!s.cards[id]) d.fresh++;
    s.cards[id] = graded(s.cards[id], g, today());
  });
  return { ok: true };
}

const audioMemo = new Map<string, string>();
export async function voice(l: Lang, text: string): Promise<{ audio: string | null }> {
  const t = text.trim().slice(0, 400), k = `${l}:${t}`;
  if (!t) throw new LangError('Rien à lire');
  const hit = audioMemo.get(k); if (hit) return { audio: hit };
  const audio = await speak(t, VOICE[l]);
  if (audio) { audioMemo.set(k, audio); if (audioMemo.size > 300) audioMemo.delete(audioMemo.keys().next().value!); }
  return { audio };
}

async function hear(l: Lang, audio: string, mime: string): Promise<string> {
  if (audio.length > 6_000_000) throw new LangError('Enregistrement trop long : 45 secondes maximum.');
  const { transcribeAudio } = await import('../api/routes/transcribe.js');
  return (await transcribeAudio(audio, mime, l, true)).text.trim();
}
export async function say(l: Lang, target: string, audio: string, mime: string) {
  if (!target.trim() || !audio) throw new LangError('Enregistrement vide');
  const heard = await hear(l, audio, mime);
  return heard ? { heard, ...compareSpeech(target.slice(0, 300), heard) } : { heard: '', score: 0, words: [] };
}

/** Conversation = il attend la réponse à voix haute : Groq d'abord (gratuit, 1-2 s), la chaîne habituelle (20-40 s) seulement en secours. */
async function quick<R>(prompt: string, system: string, good: (o: R) => boolean, effort = 'low'): Promise<R | null> {
  const key = process.env['GROQ_API_KEY'];
  if (key) for (const model of ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b']) try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(9000),
      body: JSON.stringify({ model, temperature: 0.5, max_tokens: effort === 'low' ? 1500 : 3000, response_format: { type: 'json_object' }, reasoning_effort: model.startsWith('openai') ? effort : 'none', messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
    const o = jsonOf<R>(((await r.json()) as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content ?? '');
    if (o && good(o)) return o;
  } catch (e) { console.warn(`[langues] ${model} :`, e instanceof Error ? e.message : e); }
  return jsonOf<R>(await ai(prompt, { system, fast: true, max: 500 }).catch(() => ''));
}

export interface Turn { me: boolean; text: string; fix?: { text?: string; why?: string } | null }
interface TalkOut { reply?: string; reply_fr?: string; ok?: boolean; fix?: string; fix_fr?: string; why?: string }
export async function talk(l: Lang, b: { scene?: string; history?: Turn[]; audio?: string; mime?: string; text?: string }) {
  const scene = SCENES.find(x => x.id === b.scene) ?? SCENES[0]!;
  const history = (Array.isArray(b.history) ? b.history : []).slice(-12).map(h => ({ me: !!h?.me, text: String(h?.text ?? '').slice(0, 500) }));
  const said = b.audio ? await hear(l, b.audio, String(b.mime ?? 'audio/mp4')) : String(b.text ?? '').trim().slice(0, 500);
  if (!said && history.length) return { said: '', reply: '', replyFr: '', audio: null, fix: null };
  const s = await read(l), n = Object.keys(s.cards).length;
  const level = l === 'en' ? 'niveau avancé : parle normalement, exige des tournures naturelles et corrige les détails'
    : n < 30 ? 'GRAND DÉBUTANT : phrases de 4 à 8 mots, mots très courants, présent' : n < 80 ? 'débutant : phrases courtes, présent et passé simples' : 'intermédiaire : langue naturelle, tous les temps';
  const out = await quick<TalkOut>(
    `Conversation orale d'entraînement en ${NAME[l]}. Tu joues ${scene.role}. En face : un francophone qui apprend (${level}).\n`
    + (history.length ? `Échange jusqu'ici :\n${history.map(h => `${h.me ? 'LUI' : 'TOI'} : ${h.text}`).join('\n')}\n` : '')
    + (said ? `Il vient de dire (transcription de sa voix) : ${JSON.stringify(said)}\n` : 'La conversation commence : dis la première phrase.\n')
    + `Réponds UNIQUEMENT en JSON : {"reply":"…","reply_fr":"…","ok":true,"fix":"","fix_fr":"","why":""}\n`
    + `- reply : ta réplique en ${NAME[l]}, 1 ou 2 phrases, et une question pour le faire parler. Reste dans ton rôle.\n- reply_fr : sa traduction française.\n`
    + `- ok : true si ce qu'il a dit est correct et naturel à l'oral. N'invente JAMAIS une faute ; ignore ponctuation, majuscules et accents.\n`
    + `- si ok est false : fix = SA phrase corrigée en ${NAME[l]} (même idée), fix_fr = sa traduction, en changeant le MOINS de mots possible, why = l'explication écrite en FRANÇAIS, 15 mots maximum.\n`
    + `- s'il parle français ou demande un mot : ok false, fix = comment le dire en ${NAME[l]}, why = « Voilà comment le dire », et reply continue la conversation.`,
    `Tu es professeur d'${l === 'es' ? 'espagnol' : 'anglais'} : patient, précis, encourageant. Tu ne donnes aucune information réelle, c'est un jeu de rôle. Tu ne corriges que de vraies fautes de langue, jamais le choix de la salutation ni l'idée.`, o => !!o.reply);
  const reply = String(out?.reply ?? '').trim();
  if (!reply) throw new LangError('Le professeur n\'a pas répondu. Réessaie dans un instant.');
  const fixText = String(out?.fix ?? '').trim();
  const fix = said && out?.ok === false && fixText && keyOf(fixText) !== keyOf(said) ? { text: fixText.slice(0, 300), fr: String(out.fix_fr ?? '').trim().slice(0, 300), why: String(out.why ?? '').trim().slice(0, 200) } : null;
  if (said) await edit(l, x => { dayOf(x).talk++; if (fix) x.mistakes = [{ at: Date.now(), said, fix: fix.text, fr: fix.fr, why: fix.why }, ...x.mistakes.filter(m => keyOf(m.fix) !== keyOf(fix.text))].slice(0, 40); });
  return { said, reply, replyFr: String(out?.reply_fr ?? '').trim(), audio: (await voice(l, reply)).audio, fix };
}

/** Fin de conversation : ce qui va, UNE chose à travailler, trois tournures à réutiliser. */
export async function debrief(l: Lang, history: Turn[]): Promise<{ bien: string; travail: string; phrases: Array<{ t: string; fr: string }> }> {
  // Les corrections viennent de la conversation elle-même : le bilan ne rejuge rien, sinon il invente ou oublie des fautes
  const h = (Array.isArray(history) ? history : []).slice(-30).map(x => ({ me: !!x?.me, text: String(x?.text ?? '').slice(0, 400), fix: String(x?.fix?.text ?? '').slice(0, 400), why: String(x?.fix?.why ?? '').slice(0, 200) }));
  const mine = h.filter(x => x.me), bad = mine.filter(x => x.fix), good = mine.filter(x => !x.fix);
  if (mine.length < 2) throw new LangError('Dis au moins deux phrases pour avoir un bilan.');
  const o = await quick<{ bien?: string; travail?: string; phrases?: Array<{ t?: string; fr?: string }> }>(
    `Fin d'une conversation d'entraînement en ${NAME[l]}. L'échange :\n${h.map(x => `${x.me ? 'ÉLÈVE' : 'PROF'} : ${x.text}`).join('\n')}\n\n`
    + `PHRASES JUSTES de l'élève :\n${good.map(x => `- ${x.text}`).join('\n') || '(aucune)'}\nPHRASES CORRIGÉES :\n${bad.map(x => `- « ${x.text} » → « ${x.fix} » ${x.why}`).join('\n') || '(aucune)'}\n\n`
    + `JSON seulement : {"bien":"…","travail":"…","phrases":[{"t":"…","fr":"…"}]}\n`
    + `- bien : en français, 1 phrase. ${good.length ? 'Cite une des PHRASES JUSTES et dis ce qu\'elle a de bon.' : 'Félicite l\'idée qu\'il a su faire passer, sans citer ses phrases ni dire qu\'elles sont correctes.'}\n`
    + `- travail : en français, 1 phrase. ${bad.length ? 'La correction la plus utile parmi les PHRASES CORRIGÉES, avec la règle simple.' : 'Il n\'a fait AUCUNE faute : ne critique rien, propose une tournure pour enrichir ce qu\'il a dit.'}\n`
    + `- phrases : 3 phrases courtes en ${NAME[l]} que l'ÉLÈVE pourra dire dans la même situation (son rôle à lui, jamais celui du PROF), nouvelles, avec leur traduction française.\nTutoie-le.`,
    'Tu es un professeur de langues honnête et encourageant.', x => !!x.bien && !!x.travail, 'medium');
  if (!o?.bien || !o.travail) throw new LangError('Le bilan n\'est pas arrivé. Réessaie dans un instant.');
  return { bien: o.bien.slice(0, 300), travail: o.travail.slice(0, 300), phrases: (Array.isArray(o.phrases) ? o.phrases : []).filter(p => p?.t && p.fr).slice(0, 3).map(p => ({ t: String(p.t).slice(0, 160), fr: String(p.fr).slice(0, 160) })) };
}

/** Audio mains libres : français → un silence pour répondre → la phrase lentement → la phrase normale. Un vrai fichier, il continue écran éteint. */
const PAUSE = { think: 3.6, echo: 2.4, next: 1.2 };
let pauses: Promise<Record<keyof typeof PAUSE, Buffer>> | null = null;
const tracks = new Map<string, Promise<{ audio: string; seconds: number; count: number }>>();
export async function carAudio(l: Lang) {
  const cards = audioCards(withFixes(l, await read(l)), await read(l)), k = `${l}:${cards.map(c => c.id).join()}`;
  if (!tracks.has(k)) {
    if (tracks.size >= 4) tracks.delete(tracks.keys().next().value!);
    const p = buildTrack(l, cards); tracks.set(k, p); p.catch(() => tracks.delete(k));
  }
  return tracks.get(k)!;
}
async function buildTrack(l: Lang, cards: Array<{ t: string; fr: string }>) {
  const { ffmpeg } = await import('./media-util.js');
  pauses ??= Promise.all(Object.entries(PAUSE).map(async ([k, s]) => [k, await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(s), '-c:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', 'pipe:1'], Buffer.alloc(0))] as const)).then(e => Object.fromEntries(e) as Record<keyof typeof PAUSE, Buffer>);
  const gap = await pauses.catch(e => { pauses = null; throw e; });
  const jobs = cards.flatMap(c => [[c.fr, 'fr-FR-RemyMultilingualNeural', undefined], [c.t, VOICE[l], '-25%'], [c.t, VOICE[l], undefined]] as Array<[string, string, string | undefined]>), out: string[] = []; let i = 0;
  const one = async () => { while (i < jobs.length) { const k = i++, [t, v, r] = jobs[k]!; const a = (await speak(t, v, r)) ?? (await speak(t, v, r)); if (!a) throw new LangError('La voix ne répond pas. Réessaie dans un instant.'); out[k] = a; } };
  await Promise.all([one(), one(), one(), one(), one(), one()]);
  const B = (k: number) => Buffer.from(out[k]!, 'base64');
  const mp3 = await ffmpeg(['-f', 'mp3', '-i', 'pipe:0', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', 'pipe:1'], Buffer.concat(cards.flatMap((_, n) => [B(n * 3), gap.think, B(n * 3 + 1), gap.echo, B(n * 3 + 2), gap.echo, gap.next])));
  return { audio: mp3.toString('base64'), seconds: Math.round(mp3.length * 8 / 48_000), count: cards.length };
}

/** Cours fini → une nouvelle unité écrite par l'IA, qui reprend aussi ses vraies fautes de conversation. */
export async function moreUnit(l: Lang, topic: string): Promise<{ title: string }> {
  const s = await read(l), units = unitsOf(l, s);
  if (s.extra.length >= 60) throw new LangError('Tu as déjà 60 unités en plus : révise-les d\'abord.');
  const known = new Set(units.flatMap(u => u.cards.map(c => keyOf(c.t))));
  const raw = jsonOf<unknown>(await ai(
    `Écris une unité de 10 phrases en ${NAME[l]} pour un francophone, à dire à l'oral dans la vraie vie. Thème : ${JSON.stringify(topic.slice(0, 80) || 'la vie de tous les jours')}. Un peu plus difficile que : ${units.slice(-2).flatMap(u => u.cards.slice(0, 4).map(c => c.t)).join(' / ')}.\n`
    + (s.mistakes.length ? `Fais travailler ces points où il se trompe : ${s.mistakes.slice(0, 6).map(m => m.fix).join(' / ')}.\n` : '')
    + `Phrases naturelles, 4 à 12 mots, sans faute. JSON seulement : {"title":"titre court en français","cards":[{"t":"phrase","fr":"traduction","tip":"astuce utile en français ou vide"}]}`, { quality: true, max: 1400 }).catch(() => ''));
  const unit = cleanUnit(raw, l, s.extra.length + 1, known);
  if (!unit) throw new LangError('L\'unité n\'était pas assez bonne, je ne l\'ai pas gardée. Réessaie.');
  await edit(l, x => { if (!x.extra.some(u => u.id === unit.id)) x.extra.push(unit); });
  return { title: unit.title };
}
