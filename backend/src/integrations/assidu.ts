// IL SUIT VRAIMENT (30/12/2026) : une question sans réponse ne se répète pas mot pour mot. Il compte les jours, dit ce qu'il a vu,
// propose le moyen le plus court de rattraper, et demande une seule fois pourquoi une tâche traîne. Un sujet par jour, jamais deux.
import { ai, jsonOf, kvJson, kvPut, today as utcToday } from './ai-util.js';
import { localNow } from './morning-routine.js';
import type { Tache } from './taches.js';

const KEY = 'perso:assidu';
interface State { snus?: string; repas?: string; aide?: Record<string, { budget?: number; gouts?: string; at: string }>; why?: Array<{ id: string; d: string; why: string }>; day?: string }
const state = () => kvJson<State>(KEY, {});
export const gapDays = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const eur = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;

/** Quand reparler d'un silence : au 3e jour, puis tous les 4 jours, puis une fois par semaine après deux semaines. */
export function dueSilence(silent: number, lastAsk: string | undefined, today: string): boolean {
  if (silent < 3) return false;
  const since = lastAsk ? gapDays(lastAsk, today) : 99;
  return since >= (silent >= 14 ? 7 : 4);
}

type Sale = { d: string; t: string; cat: string; qty?: number; amount: number; note?: string; at?: number; pid?: string };
export async function snusSilence(): Promise<{ days: number; last: string | null }> {
  const t = localNow().date, l = (await kvJson<Sale[]>('perso:journal', [])).filter(e => e.t === 'vente' && e.cat === 'snus' && e.amount > 0 && e.note !== 'correction' && e.d <= t);
  const last = l.map(e => e.d).sort().pop() ?? null;
  return { days: last ? gapDays(last, t) : 0, last };
}
export const COUNT_TASK = 'Recompter mon stock de snus';
/** Le soir : à la place de « combien aujourd'hui ? » quand rien n'est noté depuis 3 jours. true = le silence est géré ici (même s'il n'y a rien à dire ce soir). */
export async function askSnus(): Promise<boolean> {
  const { days, last } = await snusSilence(); if (!last || days < 3) return false;
  const s = await state(), t = localNow().date;
  const off = await kvJson<string | null>('perso:snus:pause', null); if (off && off >= t) return true;
  if (!dueSilence(days, s.snus, t)) return true;
  const { tacheAdd } = await import('./taches.js'), so = await (await import('./stock-produits.js')).stockOverview().catch(() => null);
  await tacheAdd({ text: COUNT_TASK, due: 'demain', cat: 'perso', source: 'auto' }).catch(() => null);
  s.snus = t; await kvPut(KEY, s);
  const d = `${last.slice(8)}/${last.slice(5, 7)}`;
  await (await import('./conscience.js')).createDecision(
    `💵 Rien de noté pour le snus depuis ${days} jours (dernière vente : le ${d}). Tu n'as pas vendu, ou tu as oublié de noter ?\n\nPas besoin de te souvenir de chaque jour : recompte ton stock${so?.totalStock != null ? ` (d'après moi il t'en reste ${so.totalStock})` : ''}, je calcule moi-même ce qui est parti. C'est dans l'app : MON ARGENT › Stock › Compter.`, [
      { label: '🧮 Je compte demain', tool: 'mes_taches', input: { action: 'snus_compter' } },
      { label: '🙅 Rien vendu', tool: 'mes_taches', input: { action: 'snus_rien', n: 7 } },
      { label: '🛑 Je fais une pause', tool: 'mes_taches', input: { action: 'snus_rien', n: 30 } },
    ]);
  return true;
}
/** Après un comptage : la tâche se coche seule ; il manque des pièces → vendues à quel prix ? (jamais ajouté sans son choix) */
export async function afterCount(expected: Record<string, number> | undefined, counts: Record<string, number>): Promise<void> {
  const T = await import('./taches.js'), open = await T.tachesList();
  const task = [...open.late, ...open.today, ...open.upcoming, ...open.nodate].find(x => /\b(re)?compter\b.*\bsnus\b/i.test(x.text)); if (task) await T.tacheAct(task.id, 'done');
  if (!expected) return;
  const lines = Object.entries(expected).map(([pid, n]) => ({ pid, n: n - (counts[pid] ?? 0) })).filter(x => x.n > 0), n = lines.reduce((a, x) => a + x.n, 0);
  if (!n) return;
  await kvPut('perso:snus:manque', { d: localNow().date, at: Date.now(), lines }, 5 * 86_400);
  const { loadPrix } = await import('./snus-prix.js'), p = await loadPrix(), last = (await snusSilence()).last;
  await (await import('./conscience.js')).createDecision(
    `🧮 Stock recompté. Il manque ${n} pièce${n > 1 ? 's' : ''} par rapport à ce que tu avais noté${last ? ` (dernière vente notée le ${last.slice(8)}/${last.slice(5, 7)})` : ''}. Tu les as vendues ?`, [
      { label: `Oui, à ${eur(p.normal)}`, tool: 'mes_taches', input: { action: 'snus_rattrape', n: p.normal } },
      { label: `Oui, à ${eur(p.low)}`, tool: 'mes_taches', input: { action: 'snus_rattrape', n: p.low } },
      { label: 'Non, pas vendues', tool: 'mes_taches', input: { action: 'snus_rattrape', n: 0 } },
    ]);
}
async function rattrape(unit: number): Promise<string> {
  const m = await kvJson<{ d: string; at: number; lines: Array<{ pid: string; n: number }> } | null>('perso:snus:manque', null);
  if (!m) return 'C\'est déjà réglé.';
  await kvPut('perso:snus:manque', null);
  if (!(unit > 0)) return 'D\'accord, je ne note aucune vente. Le stock reste celui que tu as compté.';
  const { label, catalog } = await import('./stock-produits.js'), cat = await catalog(), l = await kvJson<Record<string, unknown>[]>('perso:journal', []);
  // at = juste avant le comptage : ces pièces ne sont pas retirées une 2e fois du stock
  for (const x of m.lines) { const p = cat.find(c => c.id === x.pid); l.push({ d: m.d, t: 'vente', cat: 'snus', amount: Math.round(x.n * unit * 100) / 100, mode: 'cash', note: 'rattrapage', at: m.at - 60_000, qty: x.n, unit, tarif: 'libre', pid: x.pid, ...(p ? { label: label(p) } : {}) }); }
  await kvPut('perso:journal', l);
  const n = m.lines.reduce((a, x) => a + x.n, 0);
  return `✅ ${n} pièces notées, ${eur(n * unit)}. Je n'ai pas touché à ton cash : dis-moi « j'ai … en cash » si le total a changé.`;
}

// ── Une tâche qui traîne : pourquoi, et il aide pour de vrai ──
/** Boutons d'une tâche en retard. Un achat ou une recherche → « aide-moi » cherche de vraies pages. */
export const isSearch = (text: string): boolean => /\b(cadeau|achete?r?|achter|achète|cherche|trouve|commander?)\b/i.test(text);
export function lateOptions(t: Pick<Tache, 'id' | 'text'>): Array<{ label: string; tool: string; input: Record<string, unknown> }> {
  const T = (label: string, input: Record<string, unknown>) => ({ label, tool: 'mes_taches', input: { id: t.id, ...input } });
  return [T('✅ C\'est fait', { action: 'done' }), isSearch(t.text) ? T('🔎 Aide-moi à trouver', { action: 'aide' }) : T('🤷 Je bloque', { action: 'pourquoi', text: 'bloque' }),
    T('⏳ Pas eu le temps', { action: 'pourquoi', text: 'temps' }), T('🗑 Plus besoin', { action: 'remove' })];
}
async function why(t: Tache, reason: string): Promise<string> {
  const s = await state(); s.why = [...(s.why ?? []), { id: t.id, d: localNow().date, why: reason }].slice(-60); await kvPut(KEY, s);
  const T = await import('./taches.js');
  if (reason === 'temps') { const n = s.why.filter(w => w.id === t.id && w.why === 'temps').length; await T.tacheAct(t.id, 'move', { due: 'samedi' }); return n >= 2 ? `Je la remets à samedi. C'est la ${n}e fois que le temps manque pour « ${t.text} » : dis-moi le plus petit morceau que tu peux faire en 5 minutes, je note seulement ça.` : 'Pas de souci, je la remets à samedi.'; }
  return `Dis-moi ce qui coince pour « ${t.text} », en une phrase. Je cherche la solution ou je prépare le message, l'appel ou le papier à ta place.`;
}
const BUDGETS = [50, 100, 200];
/** Un prénom ou un surnom de la famille ne part jamais dans une recherche internet. */
export const cleanQuery = (q: string, names: string[]): string => names.reduce((a, n) => a.replace(new RegExp(`(^|[^\\p{L}])(${n.replace(/[.*+?^${}()|[\]\\]/g, '')})(?=$|[^\\p{L}])`, 'giu'), '$1'), q).replace(/\s{2,}/g, ' ').trim();
/** Page de recherche d'un vrai magasin belge, quand le moteur ne trouve rien (jamais une adresse de produit devinée). */
export const shopSearch = (q: string): string => `https://www.amazon.com.be/s?language=fr_BE&k=${encodeURIComponent(q.trim()).replace(/%20/g, "+")}`;
export async function helpTask(t: Tache, o: { budget?: number; gouts?: string } = {}): Promise<string> {
  const s = await state(), k = s.aide?.[t.id], budget = o.budget ?? k?.budget, gouts = o.gouts ?? k?.gouts;
  s.aide = { ...(s.aide ?? {}), [t.id]: { ...(budget ? { budget } : {}), ...(gouts ? { gouts } : {}), at: utcToday() } }; await kvPut(KEY, s);
  if (!budget) {
    await (await import('./conscience.js')).createDecision(`🔎 « ${t.text} » : je cherche pour toi. Quel budget ?`, BUDGETS.map(b => ({ label: `Environ ${b} €`, tool: 'mes_taches', input: { action: 'aide', id: t.id, budget: b } })));
    return 'Choisis un budget, ou écris-moi ton montant et ce que tu veux (couleur, taille, goûts) : je cherche tout de suite.';
  }
  const people = await kvJson<Array<{ name: string; aka?: string[] }>>('people', []), who = await import('./people-memory.js').then(m => m.peopleContext(`${t.text} ${t.who ?? ''}`)).catch(() => '');
  const names = [...people.flatMap(p => [p.name, ...(p.aka ?? [])]), ...(await kvJson<string[]>('perso:noms', [])), t.who ?? ''].filter(n => n.length >= 3);
  const raw = await ai(`Tâche : « ${t.text} ». Budget : ${budget} €. ${gouts ? `Ses précisions : « ${gouts} ». ` : ''}${who ? `Ce que tu sais de la personne :\n${who.slice(0, 900)}\n` : ''}Donne 3 idées d'achat DIFFÉRENTES, concrètes, dans ce budget, livrables en Belgique. N'invente aucun goût : si tu ne sais rien, choisis des idées sûres. Réponds seulement en JSON : {"idees":[{"idee":"4 à 8 mots","pourquoi":"une phrase simple, sans prix","recherche":"2 à 4 mots simples pour chercher ce produit, sans prénom ni prix"}]}`, { quality: true, max: 700 });
  const ideas = (jsonOf<{ idees?: Array<{ idee: string; pourquoi: string; recherche: string }> }>(raw)?.idees ?? []).filter(x => x?.idee && x.recherche).slice(0, 3);
  if (!ideas.length) return 'Je n\'ai pas réussi à chercher à l\'instant. Redemande-moi « aide-moi » dans un moment.';
  const { webLinks } = await import('./envoie-moi.js');
  const one = async (q: string) => Promise.race([webLinks(q, 5), new Promise<never[]>(r => { setTimeout(() => r([]), 15_000).unref?.(); })]).catch(() => []);
  const found: Array<Awaited<ReturnType<typeof one>>> = [];   // l'une après l'autre : lancées ensemble, le moteur gratuit n'en servait qu'une sur trois
  for (const i of ideas) { let l = await one(cleanQuery(i.recherche, names)); if (!l.length) l = await one(`${cleanQuery(i.recherche, names)} Belgique`); found.push(l); }
  return [`🔎 ${t.text}, budget ${budget} €`, ...ideas.map((i, n) => { const l = found[n]?.[0]; return `${n + 1}. ${i.idee}\n${i.pourquoi}\n${l ? l.url : `Les modèles en magasin : ${shopSearch(cleanQuery(i.recherche, names))}`}`; }),
    `${gouts || who ? '' : 'Dis-moi ses goûts (couleurs, taille, ce que la personne aime) et j\'affine. '}Vérifie le prix sur la page avant d'acheter.`].join('\n\n');
}
/** Un achat pour quelqu'un arrive dans moins de 3 semaines → il propose de chercher, une fois. */
export async function aheadHelp(open: Tache[]): Promise<string | null> {
  const now = localNow(), s = await state(); if (now.hhmm < '12:00' || now.hhmm >= '20:00' || s.day === now.date) return null;
  const t = open.find(x => x.due && x.due > now.date && gapDays(now.date, x.due) <= 21 && isSearch(x.text) && !s.aide?.[x.id]); if (!t) return null;
  s.day = now.date; s.aide = { ...(s.aide ?? {}), [t.id]: { at: now.date } }; await kvPut(KEY, s);
  await (await import('./conscience.js')).createDecision(`🎁 « ${t.text} » : c'est dans ${gapDays(now.date, t.due!)} jours. Tu as déjà une idée ?`, [
    { label: '🔎 Non, cherche pour moi', tool: 'mes_taches', input: { action: 'aide', id: t.id } }, { label: '💡 Oui, j\'ai mon idée', tool: 'mes_taches', input: { action: 'pourquoi', id: t.id, text: 'idee' } }, { label: '✅ C\'est déjà acheté', tool: 'mes_taches', input: { action: 'done', id: t.id } }]);
  return t.id;
}
/** Repas : 3 jours sans rien noter → la façon la plus courte, dans le même rythme. null = rien à dire. */
export async function askMeals(): Promise<boolean> {
  const { mealsOf } = await import('./forme-food.js'), t = localNow().date, day = (n: number) => new Date(Date.parse(`${t}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const l = await Promise.all(Array.from({ length: 15 }, (_, n) => mealsOf('kouider', day(n)).catch(() => null)));
  if (l.some(x => x === null)) return false;
  const i = l.findIndex(x => x!.length > 0), s = await state(); if (i === -1 || !dueSilence(i, s.repas, t)) return false;
  s.repas = t; await kvPut(KEY, s);
  await (await import('./ai-util.js')).tg(`🍽 Aucun repas noté depuis ${i} jours. On ne rattrape pas le passé. Pour aujourd'hui, une photo de ton assiette ou une phrase suffit (« poulet riz et un shaker ») et je compte tout.`);
  return true;
}
export async function assiduTool(a: string, input: Record<string, unknown>, find: (q: string) => Promise<Tache | undefined>): Promise<string> {
  const n = Number(input['n']);
  if (a === 'snus_compter') { const T = await import('./taches.js'); await T.tacheAdd({ text: COUNT_TASK, due: 'demain', cat: 'perso', source: 'auto' }); return '📝 C\'est dans tes tâches de demain. Dès que tu as compté, je la coche et je calcule ce qui est parti.'; }
  if (a === 'snus_rien') { const d = new Date(Date.now() + Math.min(90, Math.max(1, n || 7)) * 86_400_000).toISOString().slice(0, 10); await kvPut('perso:snus:pause', d, 100 * 86_400); return `D'accord. Je ne te demande plus rien pour le snus jusqu'au ${d.slice(8)}/${d.slice(5, 7)}, sauf si tu notes une vente.`; }
  if (a === 'snus_rattrape') return rattrape(n);
  if (a === 'snus_prix') { const p = await import('./snus-prix.js'); const b = await p.loadPrix(); return p.setPrix(Number(input['normal'] ?? b.normal), Number(input['fidele'] ?? Math.min(b.low, Number(input['normal'] ?? b.normal)))); }
  const t = await find(String(input['id'] ?? input['text'] ?? '')); if (!t) return '❌ Tâche introuvable.';
  if (a === 'aide') return helpTask(t, { ...(Number(input['budget']) > 0 ? { budget: Number(input['budget']) } : {}), ...(input['gouts'] ? { gouts: String(input['gouts']).slice(0, 300) } : {}) });
  if (input['text'] === 'idee') return 'Parfait. Dis-moi laquelle si tu veux que je trouve où l\'acheter au meilleur prix.';
  return why(t, String(input['text'] ?? 'bloque'));
}
