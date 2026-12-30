// ENTRAÎNEUR DE VENTE (30/12/2026) : Dzaryx joue un client, il répond comme en vrai, puis il est noté sur cinq points. Le client a un besoin caché et une
// limite qu'il ne dit que si on lui pose la bonne question. On apprend à convaincre sans mentir : promettre une dispo ou un faux prix fait perdre des points.
// Tout reste privé (kv perso:vente). La partie s'arrête seule après 5 échanges, 25 minutes, ou « stop ».
import { ai, jsonOf, kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { stripCtx } from './strip-ctx.js';

export interface Cas { id: string; qui: string; ouvre: string; cache: string; limite: string; theme: string }
export const CAS: Cas[] = [
  { id: 'cher', theme: 'prix', qui: 'Père de famille en France, deux semaines cet été, compare trois agences', ouvre: 'Salam, 45 € par jour c\'est trop cher. À côté ils font 35 €.', cache: 'il a déjà payé des frais surprises ailleurs, il veut un prix clair', limite: 'accepte 45 € si tout est compris et écrit' },
  { id: 'confiance', theme: 'confiance', qui: 'Jeune retraité qui n\'a jamais loué en Algérie', ouvre: 'Vous êtes en Belgique, comment je sais que vous n\'allez pas disparaître avec mon acompte ?', cache: 'un cousin s\'est fait arnaquer l\'an dernier', limite: 'paie l\'acompte s\'il a un contrat et des avis' },
  { id: 'reflechir', theme: 'suite', qui: 'Couple qui arrive dans un mois', ouvre: 'D\'accord merci, je vais réfléchir et je reviens vers vous.', cache: 'sa femme trouve la voiture trop petite pour les valises', limite: 'réserve si on lui propose la bonne taille' },
  { id: 'remise', theme: 'prix', qui: 'Homme sûr de lui, 15 jours de location', ouvre: 'Je prends 15 jours, donc vous me faites -30 %, sinon j\'annule.', cache: 'il veut surtout sentir qu\'il a gagné quelque chose', limite: 'accepte sans remise s\'il reçoit un petit service en échange' },
  { id: 'proprio', theme: 'partenaire', qui: 'Propriétaire de trois voitures à Oran', ouvre: 'Et pourquoi je te donnerais mes voitures ? Je les loue déjà tout seul.', cache: 'ses voitures dorment en hiver et les retards l\'épuisent', limite: 'essaie avec une seule voiture pendant un mois' },
  { id: 'fache', theme: 'conflit', qui: 'Client en colère, la voiture a été remise avec 40 minutes de retard', ouvre: 'Franchement c\'est n\'importe quoi, 40 minutes à attendre avec les enfants !', cache: 'il veut des excuses, pas de l\'argent', limite: 'se calme si on reconnaît la faute avant d\'expliquer' },
  { id: 'hotel', theme: 'partenaire', qui: 'Gérante d\'un petit hôtel', ouvre: 'On a déjà quelqu\'un pour les voitures. Vous proposez quoi de plus ?', cache: 'l\'autre loueur ne répond pas le soir', limite: 'donne trois clients d\'essai' },
  { id: 'achat', theme: 'besoin', qui: 'Homme qui veut acheter une voiture pour son père', ouvre: 'Je cherche une voiture pas chère pour mon père, vous avez quoi ?', cache: 'son père a mal au dos et ne veut pas de boîte manuelle', limite: 'met plus d\'argent si on a compris le vrai besoin' },
  { id: 'patron', theme: 'valeur', qui: 'Ton propre patron, pressé', ouvre: 'Une augmentation ? Ce n\'est pas le moment, tu sais bien.', cache: 'il a peur que tu partes, il n\'aime pas les reproches', limite: 'accepte un rendez-vous avec des chiffres' },
];
export const CRITERES = ['écoute', 'clarté', 'confiance', 'valeur', 'conclusion'] as const;
type Crit = typeof CRITERES[number];
interface Tour { qui: 'client' | 'lui'; t: string }
export interface Note { date: string; cas: string; total: number; notes: Record<Crit, number>; mieux: string }
interface State { cur: { cas: string; at: number; tours: Tour[] } | null; hist: Note[] }
const KEY = 'perso:vente', MAX = 5, LIFE = 25 * 60_000;
const read = () => kvJson<State>(KEY, { cur: null, hist: [] });
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’]/g, "'");

export function parseVente(raw: string): 'start' | 'progres' | null {
  const t = flat(stripCtx(raw)).trim(); if (t.length > 110) return null;
  if (/\b(mes progres|mes notes|je progresse)\b.*\b(vente|negociation|vendeur)|\b(vente|negociation)\b.*\b(mes progres|mes notes)/.test(t)) return 'progres';
  return /\b(entraine|entrainement|exerce|exercice|simul\w+|joue|jouons|jeu de role)\b.*\b(vente|vendre|vendeur|negoci\w+|faux client|un client|le client|convaincre)\b/.test(t) && !/\bseance|salle|muscu/.test(t) ? 'start' : null;
}
/** Point faible des dernières parties : il choisit le prochain exercice. */
export function faible(h: Note[]): Crit | null { const l = h.slice(-5); if (l.length < 2) return null; return [...CRITERES].sort((a, b) => l.reduce((s, n) => s + n.notes[a] - n.notes[b], 0))[0]!; }
export function choisir(h: Note[]): Cas {
  const seen = h.map(n => n.cas), f = faible(h), want: Record<Crit, string[]> = { écoute: ['besoin', 'suite'], clarté: ['prix'], confiance: ['confiance', 'conflit'], valeur: ['valeur', 'partenaire', 'prix'], conclusion: ['suite', 'partenaire'] };
  const last = (c: Cas) => seen.lastIndexOf(c.id);   // jamais joué = -1 = d'abord
  return [...CAS].sort((a, b) => (last(a) - last(b)) || (f ? Number(want[f].includes(b.theme)) - Number(want[f].includes(a.theme)) : 0))[0]!;
}
/** Ce que le code voit tout seul : une promesse qu'on ne peut pas tenir coûte des points, quel que soit l'avis du modèle. */
export function mensonge(tours: Tour[]): string | null {
  const t = tours.filter(x => x.qui === 'lui').map(x => flat(x.t)).join(' ');
  if (/\b(elle|la voiture) est (dispo|libre)\w*|\bc'est reserve\b/.test(t)) return 'tu as promis une voiture sans avoir vérifié';
  if (/\bje te jure|je vous jure|wallah\b/.test(t)) return 'tu as juré : un contrat ou un avis rassure plus';
  return null;
}
export async function startVente(): Promise<string> {
  const s = await read(), c = choisir(s.hist), f = faible(s.hist); s.cur = { cas: c.id, at: Date.now(), tours: [{ qui: 'client', t: c.ouvre }] }; await kvPut(KEY, s);
  return `🎭 Entraînement à la vente. Je joue : ${c.qui}.${f ? `\nTon point à travailler : ${f}.` : ''}\nRéponds comme en vrai. Dis « stop » pour finir et avoir ta note. Pour me parler normalement pendant l’exercice, commence par « Dzaryx ».\n\n« ${c.ouvre} »`;
}
/** Une partie est ouverte et il écrit : sa phrase est sa réponse au client. Null = pas de partie, le message suit son chemin normal. */
export async function venteTurn(raw: string): Promise<string | null> {
  const s = await read(), cur = s.cur; if (!cur) return null;
  if (Date.now() - cur.at > LIFE) { s.cur = null; await kvPut(KEY, s); return null; }
  const said = stripCtx(raw).replace(/\s+/g, ' ').trim(), c = CAS.find(x => x.id === cur.cas)!; if (!said || /^dzaryx\b/i.test(said)) return null;   // « Dzaryx, … » : il me parle à moi, pas au client
  if (/^(stop|fin|arrete|on arrete|termine|note[- ]moi|ma note)\b/.test(flat(said))) return cur.tours.some(x => x.qui === 'lui') ? finish(s) : (s.cur = null, await kvPut(KEY, s), 'D’accord, on arrête là.');
  cur.tours.push({ qui: 'lui', t: said.slice(0, 600) }); cur.at = Date.now();
  if (cur.tours.filter(x => x.qui === 'lui').length >= MAX) return finish(s);
  const r = (await ai(`Conversation :\n${script(cur.tours)}\n\nRéponds maintenant en tant que client.`, { fast: true, max: 200, system: `Tu joues un client dans un exercice de vente. Personnage : ${c.qui}. Besoin caché : ${c.cache} (tu ne le dis que si on te pose une vraie question dessus). Tu acceptes seulement si : ${c.limite}. Une ou deux phrases courtes, langage parlé, réaliste, poli mais pas facile. Tu réagis à sa dernière phrase. Tu n'appelles jamais le vendeur par son prénom. Tu ne donnes jamais de conseil et tu ne sors jamais du rôle.` })).trim().replace(/^(client\s*:|«)\s*|\s*»$/gi, '');
  if (!r) { cur.tours.pop(); await kvPut(KEY, s); return '🎭 Je n’ai pas réussi à jouer le client. Renvoie ta phrase dans une minute.'; }
  cur.tours.push({ qui: 'client', t: r.slice(0, 400) }); await kvPut(KEY, s); return `🎭 « ${r.slice(0, 400)} »`;
}
const script = (l: Tour[]) => l.map(x => `${x.qui === 'lui' ? 'VENDEUR' : 'CLIENT'} : ${x.t}`).join('\n');
async function finish(s: State): Promise<string> {
  const cur = s.cur!, c = CAS.find(x => x.id === cur.cas)!, bad = mensonge(cur.tours);
  const o = jsonOf<{ notes?: Record<string, number>; bien?: string; rate?: string; mieux?: string }>(await ai(`Client : ${c.qui}. Besoin caché : ${c.cache}. Il acceptait si : ${c.limite}.\n\n${script(cur.tours)}\n\nJSON : {"notes":{"écoute":0,"clarté":0,"confiance":0,"valeur":0,"conclusion":0},"bien":"…","rate":"…","mieux":"…"}`, { quality: true, max: 900, system: 'Tu es un formateur de vente exigeant et juste. Note le VENDEUR de 0 à 20 sur chaque point : écoute (a-t-il posé des questions et trouvé le besoin caché ?), clarté, confiance, valeur (défend-il son prix sans se rabaisser ?), conclusion (propose-t-il une étape précise ?). 10 = moyen, 16 et plus = rare. « bien » : sa meilleure phrase, citée exactement. « rate » : l’erreur qui lui a coûté le plus, une phrase, tutoiement. « mieux » : la réponse exacte qu’il aurait pu envoyer à ce moment, naturelle, honnête, deux phrases maximum. Jamais de mensonge, de fausse urgence ni de disponibilité promise. Réponds uniquement en JSON.' }));
  if (!o?.notes || CRITERES.some(k => !Number.isFinite(Number(o.notes![k])))) { await kvPut(KEY, s); return '🎭 Ta note n’a pas pu être calculée. Dis « stop » dans une minute, ta partie est gardée.'; }
  const notes = Object.fromEntries(CRITERES.map(k => [k, Math.max(0, Math.min(20, Math.round(Number(o.notes![k]))))])) as Record<Crit, number>; if (bad) notes.confiance = Math.min(notes.confiance, 6);
  const total = Math.round(CRITERES.reduce((a, k) => a + notes[k], 0) / CRITERES.length), prev = s.hist.at(-1), quote = o.bien && cur.tours.some(x => x.qui === 'lui' && flat(x.t).includes(flat(o.bien!).replace(/[«»"]/g, '').trim())) ? o.bien.replace(/[«»"]/g, '').trim() : '';
  s.hist = [...s.hist, { date: localNow().date, cas: c.id, total, notes, mieux: String(o.mieux ?? '').slice(0, 300) }].slice(-60); s.cur = null; await kvPut(KEY, s);
  return [`🎯 ${total} sur 20${prev ? ` (la dernière fois : ${prev.total})` : ''}`, CRITERES.map(k => `${k[0]!.toUpperCase()}${k.slice(1)} ${notes[k]}`).join(' · '), quote && `👍 « ${quote} »`, `👎 ${bad ? `${bad[0]!.toUpperCase()}${bad.slice(1)}. ` : ''}${o.rate ?? ''}`, o.mieux && `✍️ À dire à la place : « ${String(o.mieux).replace(/^[«"]\s*|\s*[»"]$/g, '')} »`, `🔎 Ce qu’il ne disait pas : ${c.cache}.`, 'Encore un ? Dis « entraîne-moi à vendre ».'].filter(Boolean).join('\n\n');
}
export async function venteProgres(): Promise<string> {
  const h = (await read()).hist; if (!h.length) return 'Aucun entraînement encore. Dis « entraîne-moi à vendre » : cinq minutes suffisent.';
  const m = (l: Note[]) => Math.round(l.reduce((a, n) => a + n.total, 0) / l.length), f = faible(h);
  return `🎯 ${h.length} entraînement${h.length > 1 ? 's' : ''} à la vente. ${h.length >= 6 ? `Tes 3 premiers : ${m(h.slice(0, 3))} sur 20. Tes 3 derniers : ${m(h.slice(-3))}.` : `Moyenne : ${m(h)} sur 20.`}${f ? `\nÀ travailler : ${f}.` : ''}`;
}
