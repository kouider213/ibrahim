/**
 * 02/01/2027 — LE STYLE « FILM » (Kouider : « il doit savoir créer les mêmes style de pub que toi tu me crées, et les remplacer »).
 * 1. La façon d'écrire des pubs du 20 au 31 janvier : une petite histoire vécue, une image par phrase (rendu : pubmg/film/auto.py).
 * 2. Une pub du calendrier qui n'est plus vraie est refaite sur le même sujet et garde SA date (bouton « Refais-les »).
 */
import { kvGet, kvGetStrict, kvSet } from '../integrations/app-store.js';

/** Trois vrais textes validés par Kouider : le modèle à suivre, jamais à recopier. */
const MODELES = [
  ['Ferme les yeux une seconde. Tu es déjà à Oran.', 'Derrière le hublot, la mer apparaît.', 'La fenêtre ouverte, et cette route que tu connais par cœur.', 'Ceux que tu aimes marchent à côté de toi.', 'Ta voiture t\'attend, dès l\'aéroport.', 'Prépare ton retour sur Fik Conciergerie point com.'],
  ['La dernière fois que tu as surpris ta mère, c\'était quand ?', 'Cette fois, tu ne préviens personne.', 'Ta voiture t\'attend à l\'aéroport d\'Oran.', 'Tu sonnes à la porte.', 'Et là, plus rien d\'autre ne compte.', 'Choisis tes dates sur Fik Conciergerie point com.'],
  ['Trois heures du matin. Tu dors. Ton appartement à Oran, lui, travaille.', 'Les voyageurs, les clés, le ménage : on s\'occupe de tout.', 'Chaque mois, tu reçois ton relevé.', 'Pas loué ? Rien à payer.', 'Alors dors tranquille.', 'Confie-nous ton bien sur Fik Conciergerie point com.'],
];
const SUJETS = ['le retour au pays et la famille qui attend', 'les vacances au bord de la mer à Oran', 'la gestion d\'un appartement quand on vit loin', 'faire venir sa voiture d\'Europe', 'le mariage à Oran', 'la liberté de rouler où on veut', 'l\'arrivée tard le soir à l\'aéroport', 'chercher une voiture d\'occasion à Oran', 'un logement pour les vacances en famille'];
/** Un sujet pas vu récemment (les derniers titres et thèmes servent de mémoire). */
export const filmSubject = (used: string[], rnd: () => number = Math.random): string => { const l = SUJETS.filter(s => !used.includes(s)); const a = l.length ? l : SUJETS; return a[Math.floor(rnd() * a.length)]!; };

export interface Ecran { lab: string; haut: string; bas: string; sub: string }
export interface FilmText { title: string; says: string[]; ecrans?: Array<Ecran | null>; caption: string; hashtags: string[] }
export const filmPrompt = (o: { facts: string; vrais: string[]; sujet: string; deja: string[]; fix?: string }): string => `${o.facts}
AVANTAGES À DIRE (les seuls vrais aujourd'hui) : ${o.vrais.join(', ')}. Une ancienne pub ou un ancien chiffre qui dit autre chose n'est plus valable.${o.fix ?? ''}

Écris un FILM publicitaire de 18 secondes. ${o.sujet}
Le style, validé par Kouider, sur trois vraies pubs (suis la manière, ne recopie aucune phrase) :
${MODELES.map((m, i) => `${i + 1}. ${m.map(x => `« ${x} »`).join(' ')}`).join('\n')}
LES RÈGLES :
- 5 phrases puis l'appel. La 1re arrête le pouce : une vraie question ou un moment précis qu'il reconnaît.
- Une petite HISTOIRE qui avance, à une seule personne (« tu »). Chaque phrase se voit en image : un geste, un lieu, quelqu'un. 3 à 11 mots, et au moins une phrase très courte (2 à 5 mots).
- On doit l'entendre dit par un ami, pas lu dans une brochure. Aucun mot de publicité : vaste, idéal, confort, complice, évasion, sérénité, courbes, rêve, « débarque ».
- Titre et légende aussi en « tu », jamais « vous » ni « tout inclus ».
- UN seul sujet, UN seul avantage concret au milieu. Aucune liste de services, aucun slogan vide, rien d'inventé.
- Jamais de prix, jamais « disponible », « gratuit », « promo », « garanti » ni « meilleur ». Ne dis pas « Fik Conciergerie » avant l'appel : la signature est ajoutée toute seule.
- Le titre affiché (haut + bas) se comprend SEUL, sans le son : 2 à 5 mots en tout, il dit la même chose que la phrase sans la couper. Vrais exemples : « Ta voiture t'attend, dès l'aéroport. » → haut « Ta voiture », bas « t'attend », sub « Dès l'aéroport » ; « Chaque mois, tu reçois ton relevé. » → lab « Chaque mois », haut « Ton », bas « relevé » ; « Tu n'as pas encore sorti ta valise » → haut « Valise », bas « pas encore faite ». sub vide le plus souvent, jamais une répétition.
- L'appel : un verbe lié au sujet, puis « sur Fik Conciergerie point com. »
${o.deja.length ? `- Déjà fait, n'y reviens pas : ${o.deja.map(d => `« ${d} »`).join(', ')}.\n` : ''}
JSON : {"title":"3 à 7 mots, la promesse ou la question","phrases":[{"dit":"ce que dit la voix","lab":"repère de 1 à 2 mots ou vide","haut":"début du titre affiché, 1 à 3 mots","bas":"fin du titre, 1 à 3 mots","sub":"précision de 2 à 5 mots ou vide"}, … 5 en tout],"appel":"…sur Fik Conciergerie point com.","caption":"1 ligne avec les mots que les gens cherchent sur TikTok + 1 émoji, ligne vide, 1 ou 2 phrases, puis une question au public","hashtags":["5 hashtags sans #"]}`;

const mots = (s: string) => s.split(/\s+/).filter(Boolean).length;
/** Ce qui ne va pas dans un texte de film ([] = bon). */
export function filmIssues(says: string[]): string[] {
  const out: string[] = [], corps = says.slice(0, -1), n = says.reduce((a, s) => a + mots(s), 0);
  if (corps.length < 4 || corps.length > 6) out.push('il faut 5 phrases puis l\'appel');
  if (n > 62 || n < 26) out.push(`${n} mots au lieu de 35 à 55`);
  if (corps.some(s => mots(s) > 16)) out.push('une phrase dépasse 13 mots');
  if (corps.some(s => /fik ?conciergerie/i.test(s))) out.push('« Fik Conciergerie » dit avant l\'appel');
  if (/\b(vous|votre|vos)\b/i.test(corps.join(' '))) out.push('« vous » au lieu de « tu »');
  if (/garanti|meilleur|moins cher|disponib|\bpromo|gratuit|\d\s?€|\beuros?\b/i.test(corps.join(' '))) out.push('prix ou promesse interdite');
  return out;
}
/** Le titre et la légende suivent les mêmes règles que la voix. */
export function filmLabelIssues(t: FilmText): string[] {
  const e = (t.ecrans ?? []).filter(Boolean) as Ecran[], s = `${t.title} ${t.caption} ${t.hashtags.join(' ')} ${e.map(x => `${x.lab} ${x.haut} ${x.bas} ${x.sub}`).join(' ')}`, out: string[] = [];
  if (/\b(vous|votre|vos|retrouvez|découvrez|réservez)\b/i.test(s)) out.push('« vous » dans le titre ou la légende');
  if (/tout[- ]?(?:est )?inclus|tout[- ]?compris|garanti|meilleur|moins cher|disponib|\bpromo|gratuit|\d\s?€/i.test(s)) out.push('promesse interdite dans le titre ou la légende (« tout inclus », gratuit, disponible, prix)');
  if (/\b(vaste|idéale?|complice|évasion|sérénité|courbes|débarque)\b/i.test(`${s} ${t.says.join(' ')}`)) out.push('mot de brochure');
  if (t.ecrans && e.length < t.ecrans.length) out.push('un titre affiché manque ou dépasse 25 caractères');
  if (!t.title || !t.caption) out.push('titre ou légende vide');
  return out;
}
export function filmText(raw: Record<string, unknown>): FilmText {
  const t = (x: unknown) => String(x ?? '').replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim();
  const l = (Array.isArray(raw['phrases']) ? raw['phrases'] : Array.isArray(raw['says']) ? raw['says'] : []).map(x => (x && typeof x === 'object' ? x : { dit: x }) as Record<string, unknown>).filter(x => t(x['dit']));
  const says = l.map(x => t(x['dit'])), a = t(raw['appel']);
  const ecrans = l.map(x => t(x['haut']) && t(x['bas']) && t(x['haut']).length < 26 && t(x['bas']).length < 26 ? { lab: t(x['lab']).slice(0, 22), haut: t(x['haut']), bas: t(x['bas']), sub: t(x['sub']).length < 38 ? t(x['sub']) : '' } : null);
  return { title: t(raw['title']).slice(0, 70), ecrans, says: [...says, /fik ?conciergerie/i.test(a) && a.length < 90 ? a : 'Prépare ta venue sur Fik Conciergerie point com.'],
    caption: String(raw['caption'] ?? '').trim(), hashtags: (Array.isArray(raw['hashtags']) ? raw['hashtags'] : []).map(t).filter(Boolean) };
}
/** Les scènes attendues par le moteur : une image par phrase. */
export const filmScenes = (says: string[], foot: string, ecrans: Array<Ecran | null> = []) => says.map((say, i) => i === says.length - 1 ? { k: 'cta', type: 'cta', say, l1: 'RÉSERVE', foot } : { k: `f${i}`, type: i ? 'photo' : 'hook', say, ...(ecrans[i] ? { ecran: ecrans[i] } : {}) });
/** Légende comme celles du calendrier : lien, conditions du moment (location seulement), images créées avec l'IA signalées. */
export function filmCaption(caption: string, o: { age: number; days: number; rental: boolean }): string {
  const c = caption.replace(/👉?\s*(?:https?:\/\/)?(?:www\.)?fik ?conciergerie\.com\S*/gi, '').replace(/\n{3,}/g, '\n\n').trim();
  return [c, '👉 fikconciergerie.com', o.rental ? `Location dès ${o.age} ans, ${o.days} jour${o.days > 1 ? 's' : ''} minimum.` : '', 'Images d\'illustration. 🤖 Certaines images créées avec l\'IA.'].filter(Boolean).join('\n\n');
}

// ── Remplacer une pub du calendrier ──
const QUEUE = 'pub:refaire', REP = (id: string) => `pub:remplace:${id}`;
export interface Remplace { id: string; title: string; at: string }
const parse = <T>(s: string | null, d: T): T => { try { return s ? JSON.parse(s) as T : d; } catch { return d; } };
/** La pub que celle-ci doit remplacer, si elle est encore au calendrier. */
export async function replaceOf(jobId: string): Promise<Remplace | null> {
  const r = parse<Remplace | null>(await kvGet(REP(jobId)).catch(() => null), null); if (!r) return null;
  const s = (await (await import('./tiktok-pub.js')).pubSlots()).find(x => x.jobId === r.id && x.mode === 'publish' && !x.tries);
  return s && Date.parse(s.at) > Date.now() ? { ...r, at: s.at } : null;   // il l'a peut-être déplacée entre-temps
}
export const setReplace = (jobId: string, r: Remplace): Promise<unknown> => kvSet(REP(jobId), JSON.stringify(r), 200 * 86_400);
/** Consigne pour refaire : même sujet, même ton, ce qui est faux en moins. */
export function remakeIdea(title: string, voice: string, why: string[]): string {
  return `REFAIS la pub « ${title} » : même sujet, même émotion, nouvelles phrases.${voice ? ` Ce qu'elle disait : « ${voice.slice(0, 900)} ».` : ''}${why.length ? ` Ce qui n'est plus vrai et ne doit plus être dit : ${why.join(', ')}.` : ''}`;
}
/** La voix seule d'une ancienne pub (le reste de la fiche n'aide pas à écrire). */
export function voiceOf(text: string): string {
  const s = [...text.matchAll(/"say":"((?:[^"\\]|\\.)*)"/g)].map(m => m[1]!.replace(/\\(.)/g, '$1'));
  return (s.length ? s.join(' ') : text).replace(/\s+/g, ' ').trim();
}
/** Bouton « Refais-les » : toutes les pubs fausses en file, une à la fois sur le serveur. */
export async function remakeBad(only = ''): Promise<string> {
  const { reviewCalendar } = await import('./nouveautes.js'), gone = parse<string[]>(await kvGet('pub:offre:parties').catch(() => null), []);
  const bad = (await reviewCalendar(gone)).bad.filter(b => !only || b.id === only);
  if (!bad.length) return '✅ Toutes les pubs du calendrier sont vraies aujourd\'hui : rien à refaire.';
  await kvSet(QUEUE, JSON.stringify(bad.map(b => ({ id: b.id, title: b.title, at: b.at, why: b.why }))), 14 * 86_400);
  const first = await nextRemake(), l = bad.length;
  return `🎬 Je refais ${l > 1 ? `ces ${l} pubs, l'une après l'autre` : 'cette pub'} avec les conditions d'aujourd'hui :\n${bad.map(b => `• « ${b.title} »`).join('\n')}\nJe t'envoie chaque nouvelle vidéo. Si elle te plaît, elle prend la date de l'ancienne.${/^❌|^⏳/.test(first) ? '\n⏳ Le serveur est occupé, je commence dès qu\'il est libre.' : ''}`;
}
/** Lance la prochaine pub de la file. Serveur occupé ou raté = elle reste en file (rappelé toutes les 15 min, 4 essais). */
export async function nextRemake(): Promise<string> {
  const q = parse<Array<Remplace & { why: string[]; tries?: number }>>(await kvGetStrict(QUEUE), []), x = q[0]; if (!x) return '';
  const { pubSlots } = await import('./tiktok-pub.js'), { adText } = await import('./nouveautes.js');
  const drop = () => kvSet(QUEUE, JSON.stringify(q.slice(1)), 14 * 86_400);
  if (!(await pubSlots()).some(s => s.jobId === x.id && Date.parse(s.at) > Date.now())) { await drop(); return 'plus au calendrier'; }
  const r = await (await import('./pub-mg.js')).createMgPub({ pub_format: 'film', idea: remakeIdea(x.title, voiceOf(await adText(x.id)), x.why), remplace: { id: x.id, title: x.title, at: x.at } }).catch(e => `❌ ${e instanceof Error ? e.message : e}`);
  if (r.startsWith('⏳')) return r;
  if (r.startsWith('❌') && (x.tries ?? 0) < 3) { q[0] = { ...x, tries: (x.tries ?? 0) + 1 }; await kvSet(QUEUE, JSON.stringify(q), 14 * 86_400); return r; }
  await drop();
  if (r.startsWith('❌')) await (await import('../notifications/tg-outbox.js')).queueTelegramMessage(`❌ Je n'arrive pas à refaire « ${x.title} ». Elle reste bloquée à sa date, rien de faux ne sera publié.`).catch(() => {});
  return r;
}
