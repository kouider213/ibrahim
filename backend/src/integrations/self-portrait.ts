/**
 * MON PORTRAIT (06/12/2026) — Kouider : « il a assez de photos de moi via FORME, il doit me connaître par cœur :
 * me reconnaître visuellement ET me décrire ». Le visage est reconnu par tgcall/face.py ; ici, le portrait EN MOTS :
 * visage, cheveux, barbe, carrure, style, et comment son physique a changé depuis la 1re photo FORME.
 * Construit depuis ses photos FORME (bucket privé), gardé dans app_kv `kouider:portrait` (jamais dans le repo public).
 */
import { ai, kvJson, kvPut } from './ai-util.js';
import { supabase } from './supabase.js';

interface Portrait { text: string; at: string; photos: number }
const KEY = 'kouider:portrait';

export const ASK_PORTRAIT_RE = /tu me reconna[iî]s|d[ée]cri[st]?[- ]moi|me d[ée]crire|[àa] quoi je ressembl|comment je suis (physiquement|de visage)|tu sais (à quoi|comment) je (ressemble|suis)|mon (physique|visage|look|apparence)|c'?est qui (sur|la) (la )?photo|tu me vois/i;

async function photoB64(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('forme-private').download(path);
  return data ? Buffer.from(await data.arrayBuffer()).toString('base64') : null;
}

/** (Re)fait le portrait : 1re photo de face + les 3 plus récentes (face/profil). */
export async function buildPortrait(): Promise<string> {
  const { readPhotos } = await import('./forme.js');
  const all = (await readPhotos('kouider')).filter(p => /face|profil|trois_quarts|biceps_face/.test(String(p.pose)) && p.path).sort((a, b) => a.date.localeCompare(b.date));
  if (all.length < 2) return '❌ Pas assez de photos de toi dans FORME (il en faut au moins 2 de face ou de profil).';
  const pick = [all[0]!, ...all.slice(-3)].filter((p, i, a) => a.findIndex(x => x.path === p.path) === i);
  const images: Array<{ base64: string; mime: string }> = [];
  for (const p of pick) { const b = await photoB64(p.path).catch(() => null); if (b) images.push({ base64: b, mime: 'image/jpeg' }); }
  if (images.length < 2) return '❌ Photos FORME illisibles pour le moment.';
  const text = await ai(`Ces ${images.length} photos sont TOUTES de la même personne : Kouider, le patron (c'est lui qui te les a envoyées pour son suivi sport). La 1re date du ${pick[0]!.date.slice(0, 10)}, la dernière du ${pick.at(-1)!.date.slice(0, 10)}.
Écris son PORTRAIT pour que son assistant le connaisse par cœur et puisse le décrire et le reconnaître :
1) Visage : forme, teint, yeux, sourcils, nez, barbe/moustache (style, longueur), cheveux (couleur, coupe), signes distinctifs visibles.
2) Corps : taille apparente, carrure, épaules, bras, ventre — avec des mots simples et respectueux.
3) Style : habits, accessoires, l'endroit où il prend ses photos (salle, maison).
4) Évolution entre la 1re et la dernière photo (ce qui a visiblement changé : plus sec, plus musclé, barbe…). Seulement ce qui se VOIT.
En français, phrases courtes, 10 à 14 lignes, chaleureux mais factuel. N'invente rien de ce qui n'est pas visible (pas d'âge précis, pas de poids en kg).`, { images, max: 900 }).catch(() => '');
  if (!text || text.length < 80) return '❌ Je n\'ai pas réussi à faire ton portrait (cerveau qui voit les photos indisponible), je réessaierai.';
  await kvPut(KEY, { text: text.trim(), at: new Date().toISOString(), photos: images.length } satisfies Portrait);
  return text.trim();
}

export async function getPortrait(): Promise<Portrait | null> { return kvJson<Portrait | null>(KEY, null); }

/** Contexte pour le cerveau quand Kouider demande « décris-moi / tu me reconnais ? » (ou photo de lui + question). */
export async function portraitHint(message: string): Promise<string> {
  if (!ASK_PORTRAIT_RE.test(message)) return '';
  const p = await getPortrait();
  if (!p) return '';
  return `[TON PORTRAIT DE KOUIDER (appris de ses ${p.photos} photos FORME, mis à jour le ${p.at.slice(0, 10).split('-').reverse().join('/')}) — tu le CONNAIS : si une photo est jointe et que [VISAGE] dit que c'est lui, confirme-le et décris ce que tu vois en t'appuyant sur ce portrait ; sinon décris-le de mémoire. Ne dis jamais « je ne peux pas voir / je ne connais pas ton visage » :\n${p.text}]`;
}

/** Job du dimanche : portrait rafraîchi (son physique change avec FORME). */
export async function jobPortrait(): Promise<string> {
  const r = await buildPortrait();
  return r.startsWith('❌') ? r : `portrait mis à jour (${r.length} caractères)`;
}
