import { hijriDays } from '../integrations/seasons.js';
import { waShow } from '../integrations/rental-rules.js';
import { isCar } from '../integrations/vehicle-kinds.js';   // les scènes montrent des voitures qui roulent : pas un jet-ski
import { isOran } from '../integrations/agencies-core.js';
import { stripCtx } from '../integrations/strip-ctx.js';
/**
 * tiktok-pub.ts — PUB TIKTOK COMPLÈTE, prête à poster (06/11, demande de Kouider)
 * ─────────────────────────────────────────────────────────────────────────────
 * « Je veux qu'il me crée une vidéo complète : le début en motion design, ensuite nos véhicules,
 *   pour que je la partage directement sur TikTok. Il doit choisir le meilleur hook, la meilleure
 *   heure… le meilleur community manager, monteur et réalisateur. »
 *
 * Réalisateur (IA)  : hook + 2 hooks de secours, texte motion design tiré de SON message, voitures, CTA.
 * Monteur (ffmpeg)  : 0-1,6 s HOOK = le moment le plus fort des plans voitures (mesuré, pas deviné)
 *                     → intro motion design fond noir (typo animée, mots-clés dorés) synchronisée sur la voix
 *                     → les voitures (vraie photo → Kling, nom + atout) → CTA → signature FIK.
 *                     Textes dans la zone sûre TikTok (pas sous la légende ni sous les boutons à droite).
 *                     Musique IA baissée automatiquement quand la voix parle.
 * Community manager : légende, hashtags, commentaire à épingler, réponses types, miniature,
 *                     meilleur créneau (+ rappel Telegram à l'heure), conseils pour la 1re heure.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import axios from 'axios';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { randomUUID } from 'crypto';

import { supabase } from '../integrations/supabase.js';
import { askJson } from '../integrations/pro-doc.js';
import { synthesizeVoice, synthesizeVoiceGemini, synthesizeVoiceFree } from '../notifications/dispatcher.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { rushClip, photoClip, rushesSummary, SHOT_LIST, FILM_TIPS } from './car-rushes.js';
import {
  STUDIO_MODELS, STUDIO_CAMERAS, bestModel, falRun, shotInput, describeSubject, markFalEmpty,
  run, probe, ensureFonts, FONT_DIR, assTime, assText, appendOutro, saveJob, launchJob, addSpent,
  type ModelId, type StudioJob, type StudioShot,
} from './video-studio.js';

const W = 1080, H = 1920, FPS = 30;
const GOLD = '&H37AFD4&';                       // #D4AF37 (ASS = BGR)
const HOOK_S = 1.6, CAR_S = 3.2, CTA_S = 2.4;
const MUSIC_MODEL = 'CassetteAI/music-generator';
const DEFAULT_CARS = ['Clio 5 Alpine', 'Mercedes CLS', 'Jumpy 9 Places'];

interface Car { name: string; url: string; category: string; seats?: number | null; transmission?: string | null }
interface PubPlan {
  title: string; hook: string; alt_hooks: string[]; lines: Array<{ text: string; gold: string[] }>;
  voice_intro: string; voice_cars: string; cta: string; cta_sub: string;
  /** Scènes IA : 1 à 3 voitures de la flotte placées dans un VRAI décor, puis animées (elles roulent). */
  scenes: Array<{ cars: string[]; label: string; scene: string; action: string; camera: string }>;
  music_prompt: string; caption: string; hashtags: string[]; pinned_comment: string; replies: string[];
  cover_text: string; tips: string[];
  /** Angle créatif choisi par l'équipe (id de ANGLES) + décisions expliquées à Kouider. */
  angle: string; team_notes: string[];
}

// ─── Meilleur créneau (public : Oran / Algérie + diaspora en France) ─────────

/** Habitudes TikTok en Algérie : soirée 20h-22h, week-end jeudi soir → samedi, vendredi après la prière.
 *  Heures en heure d'Algérie (UTC+1 toute l'année). Ajuster avec ses vraies stats après quelques posts. */
const SLOTS: Record<number, Array<{ h: number; m: number; prime: boolean; why: string }>> = {
  0: [{ h: 12, m: 30, prime: false, why: 'pause de midi' }, { h: 20, m: 30, prime: true, why: 'soirée, tout le monde scrolle' }],
  1: [{ h: 12, m: 30, prime: false, why: 'pause de midi' }, { h: 20, m: 30, prime: true, why: 'soirée, tout le monde scrolle' }],
  2: [{ h: 12, m: 30, prime: false, why: 'pause de midi' }, { h: 20, m: 30, prime: true, why: 'soirée, tout le monde scrolle' }],
  3: [{ h: 12, m: 30, prime: false, why: 'pause de midi' }, { h: 20, m: 30, prime: true, why: 'soirée, tout le monde scrolle' }],
  4: [{ h: 13, m: 0, prime: false, why: 'fin de semaine' }, { h: 21, m: 0, prime: true, why: 'jeudi soir = début du week-end en Algérie, le meilleur moment de la semaine' }],
  5: [{ h: 15, m: 0, prime: false, why: 'après la prière du vendredi' }, { h: 21, m: 0, prime: true, why: 'vendredi soir, week-end' }],
  6: [{ h: 11, m: 0, prime: false, why: 'samedi matin, week-end' }, { h: 20, m: 30, prime: true, why: 'samedi soir, dernier soir du week-end' }],
};
// 24/11 : créneaux appris des heures d'activité RÉELLES des followers (tiktok-growth.ts), sinon les habitudes générales ci-dessus
let LEARNED: Record<number, Array<{ h: number; m: number; prime: boolean; why: string }>> | null = null;
export async function loadLearnedSlots(): Promise<void> {
  LEARNED = await import('./tiktok-growth.js').then(m => m.learnedSlots()).catch(() => null);
}
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** 06/11 job 775e4b18 : « #noel2024 » en novembre 2026 → toute année passée devient l'année en cours. */
const fixYear = (t: string) => { const y = new Date().getFullYear(); return t.replace(/(?<!\d)20[12]\d(?!\d)/g, m => (Number(m) < y ? String(y) : m)); };

export function bestPostSlots(now = new Date(), minLeadMin = 40, days = 4, max = 4): Array<{ at: Date; label: string; prime: boolean; why: string }> {
  const out: Array<{ at: Date; label: string; prime: boolean; why: string }> = [];
  const alg = new Date(now.getTime() + 3600_000);           // « horloge » d'Alger lue en UTC
  for (let d = 0; d < days && out.length < max; d++) {
    const day = new Date(Date.UTC(alg.getUTCFullYear(), alg.getUTCMonth(), alg.getUTCDate() + d));
    for (const s of (LEARNED ?? SLOTS)[day.getUTCDay()] ?? SLOTS[day.getUTCDay()]!) {
      const at = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), s.h, s.m) - 3600_000);
      if (at.getTime() < now.getTime() + minLeadMin * 60_000) continue;
      const be = at.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
      const dz = `${String(s.h).padStart(2, '0')}:${String(s.m).padStart(2, '0')}`;
      const dayLbl = d === 0 ? "aujourd'hui" : d === 1 ? 'demain' : d < 7 ? DAYS[day.getUTCDay()]! : `${DAYS[day.getUTCDay()]!} ${day.getUTCDate()}/${String(day.getUTCMonth() + 1).padStart(2, '0')}`;
      out.push({ at, prime: s.prime, why: s.why, label: `${dayLbl} à ${dz.replace(':', 'h')} (heure d'Oran${be !== dz ? `, ${be.replace(':', 'h')} chez toi` : ', même heure chez toi'})` });
    }
  }
  return out;
}

// ─── Réalisateur ──────────────────────────────────────────────

export async function fleet(): Promise<Car[]> {
  const { data } = await supabase.from('cars').select('id, name, image_url, category, seats, transmission, available').eq('available', true);
  return ((data ?? []) as Array<{ id: string; name: string; image_url: string | null; category: string | null; seats: number | null; transmission: string | null }>)
    .filter(c => c.image_url && isOran(c.id) && isCar(c.category)).map(c => ({ name: c.name, url: c.image_url!, category: c.category ?? '', seats: c.seats, transmission: c.transmission }));
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function findCar(all: Car[], name: string): Car | undefined {
  const n = norm(name.replace(/\s*\[[^\]]*\]\s*$/, ''));   // le réalisateur recopie « [premium] » de la liste
  if (!n) return undefined;
  return all.find(c => norm(c.name) === n) ?? all.find(c => norm(c.name).includes(n) || n.includes(norm(c.name)));
}

export async function direct(message: string, cars: Car[], wanted: string[], seconds: number, brief?: TeamBrief, filmed: string[] = []): Promise<PubPlan> {
  const system = `Tu es à la fois le meilleur réalisateur de pubs TikTok, le meilleur monteur motion design et le meilleur community manager du marché algérien (location de voitures, Oran).
Tu réponds UNIQUEMENT avec un JSON valide, sans texte autour.`;
  const user = `Entreprise : FIK Conciergerie — location de voitures à Oran (Algérie), clients locaux et diaspora (France).
${message ? `Message de Kouider (le patron), à transformer en pub — corrige l'orthographe, garde SON sens et ses mots forts :
« ${message} »` : 'Kouider n\'a pas donné de texte : PUB LIBRE, c\'est l\'équipe qui décide du message (donner envie de louer chez FIK, en suivant l\'angle et le moment ci-dessous).'}
${brief ? `\n${brief.text}\n` : ''}
Voitures disponibles (avec vraie photo) : ${cars.map(c => `${c.name} [${c.category}]`).join(' · ')}
${filmed.length ? `VOITURES FILMÉES EN VRAI (leurs plans sont de VRAIES vidéos, zéro défaut IA) : ${filmed.join(', ')}. Construis la pub autour d'elles en priorité ; les autres voitures n'auront qu'un plan photo.\n` : ''}${wanted.length ? `Voitures imposées par Kouider : ${wanted.join(', ')}.` : 'Choisis 3 voitures qui se complètent (une sportive/premium, une prestige, une familiale ou SUV).'}
Durée totale visée : ${seconds} s (hook 1,6 s + intro motion design + scènes vidéo IA ${CAR_S} s chacune + CTA ${CTA_S} s).

Rends ce JSON :
{
 "title": "titre court",
 "hook": "texte écran des 1,6 premières secondes : 2 à 5 mots, MAJUSCULES, choc ou curiosité (c'est lui qui empêche le swipe)",
 "alt_hooks": ["2 autres hooks à tester sur un 2e post"],
 "lines": [ { "text": "ligne du motion design, 2 à 6 mots", "gold": ["1 ou 2 mots-clés de la ligne à mettre en doré"] } ],
 "voice_intro": "voix off pendant le motion design : dit les lignes ci-dessus, naturel, fluide",
 "voice_cars": "une phrase courte dite pendant les voitures, qui donne envie (≤ 14 mots)",
 "cta": "appel à l'action, 2 à 4 mots, MAJUSCULES",
 "cta_sub": "sous-ligne du CTA, ex. « Oran · WhatsApp · 7j/7 »",
 "scenes": [ { "cars": ["nom(s) EXACT(s) de la liste : 1 voiture, ou 2-3 voitures ensemble"], "label": "texte écran 2 à 4 mots MAJUSCULES (atout / nom de la gamme)", "scene": "décor en ANGLAIS où on PLACE la/les voiture(s) : lieu précis, heure, lumière, météo, ambiance (ex. Oran seafront corniche at golden hour, Mediterranean sea, palm trees, wet asphalt reflections)", "action": "ce qui se passe en ANGLAIS, la voiture BOUGE vraiment : roule vers la caméra, convoi, virage, phares qui s'allument, freinage… + mouvement caméra (tracking, low angle…), réaliste", "camera": "une valeur parmi : travelling, low_angle, dolly_in, slowmo, handheld, drone" } ],
 "music_prompt": "musique en anglais : ambiance comeback, cinématique puis rythmée, sans voix, tempo",
 "caption": "légende TikTok (sans hashtags) : 1 phrase qui donne envie + question qui fait commenter",
 "hashtags": ["8 hashtags : 3 gros (#fyp…), 3 locaux (#oran #algerie…), 2 de niche (#locationvoiture…)"],
 "pinned_comment": "commentaire à épingler sous la vidéo (relance, question ou info réservation)",
 "replies": ["3 réponses types aux commentaires probables (prix ? dispo ? où ?) — sans jamais donner de prix ni de date"],
 "cover_text": "texte de la miniature, 2 à 4 mots",
 "tips": ["5 conseils concrets pour CE post (1re heure, son tendance, répondre aux commentaires…), adaptés à TikTok Algérie"]
}
Règles :
- 3 à 5 lignes de motion design qui suivent SON message dans son ordre (ou l'angle si pub libre). Phrases très courtes, une idée par ligne.
- Ton pro et chaleureux, vouvoiement, AUCUN argot (jamais « frérot », « wesh », « la famille »…). « Inshallah » autorisé UNE fois si Kouider l'a écrit.
- Jamais de prix, jamais de date, jamais de ville belge.
- 4 scènes (3 à 5) qui ont le potentiel de devenir VIRALES : décors spectaculaires et réels d'Oran/Algérie (corniche au coucher du soleil, front de mer de nuit avec les lumières de la ville, route de Santa Cruz en lacets au-dessus de la mer, port, route du désert…), variés d'une scène à l'autre.
- AU MOINS une scène avec 2 ou 3 voitures ensemble (convoi, alignées, qui arrivent l'une après l'autre) : c'est la flotte FIK.
- La scène la plus spectaculaire en PREMIER (elle sert au hook). Chaque voiture apparaît au moins une fois. Noms EXACTS de la liste.
- Réalisme : pas de cascade impossible, pas de vol, pas de personnes en gros plan ; la voiture garde exactement sa forme et sa couleur.
- La voiture est GRANDE dans l'image (au moins la moitié de l'écran, proche de la caméra) : jamais un petit point perdu dans un paysage.
- Une voiture qui roule a TOUJOURS un conducteur au volant (visible à travers le pare-brise, pas en gros plan).
- Comme dans la vraie vie : chaque voiture roule en MARCHE AVANT (l'avant devant), toutes dans le MÊME sens, sur la même voie, l'une derrière l'autre pour un convoi. Jamais de marche arrière, jamais deux voitures face à face, jamais de dérapage ni de demi-tour. L'« action » le dit explicitement en anglais (« all cars drive forward in the same direction »).
- La voiture reste GRANDE jusqu'à la dernière image : elle roule vers la caméra ou la caméra la suit ; elle ne s'éloigne jamais jusqu'à devenir minuscule.
- Le motion design doit rester NERVEUX : lignes très courtes, la vidéo ne reste jamais plus de 2 s sur un écran noir.`;
  const raw = await askJson<Partial<PubPlan>>(system, user, 2500);
  return shapePlan(raw);
}

/** Nettoie / borne un plan rendu par une IA (réalisateur ou comité). */
export function shapePlan(raw: Partial<PubPlan>): PubPlan {
  const lines = (raw.lines ?? []).map(l => ({ text: String(l?.text ?? '').trim().slice(0, 60), gold: (l?.gold ?? []).map(String).slice(0, 2) })).filter(l => l.text).slice(0, 5);
  if (!lines.length) throw new Error('le réalisateur IA n\'a pas rendu de texte — réessaie dans une minute');
  return {
    title: String(raw.title ?? 'Pub TikTok FIK').slice(0, 80), hook: String(raw.hook ?? 'FIK EST DE RETOUR').slice(0, 50),
    alt_hooks: (raw.alt_hooks ?? []).map(String).slice(0, 2), lines,
    voice_intro: String(raw.voice_intro ?? lines.map(l => l.text).join('. ')).slice(0, 600), voice_cars: String(raw.voice_cars ?? '').slice(0, 160),
    cta: String(raw.cta ?? 'RÉSERVEZ SUR WHATSAPP').slice(0, 40), cta_sub: String(raw.cta_sub ?? 'FIK Conciergerie · Oran').slice(0, 60),
    scenes: (raw.scenes ?? []).map(c => ({ cars: (Array.isArray(c?.cars) ? c.cars : [c?.cars]).map(String).filter(Boolean).slice(0, 3), label: String(c?.label ?? '').slice(0, 40),
      scene: String(c?.scene ?? '').slice(0, 500), action: String(c?.action ?? '').slice(0, 500), camera: STUDIO_CAMERAS[String(c?.camera)] ? String(c?.camera) : 'travelling' })).filter(c => c.cars.length).slice(0, 5),
    music_prompt: String(raw.music_prompt ?? 'dark cinematic intro building into energetic modern trap beat, 100 bpm, no vocals').slice(0, 300),
    caption: fixYear(String(raw.caption ?? '')).slice(0, 300), hashtags: (raw.hashtags ?? []).map(h => `#${fixYear(String(h)).replace(/^#/, '').replace(/\s+/g, '')}`).slice(0, 10),
    pinned_comment: String(raw.pinned_comment ?? '').slice(0, 300), replies: (raw.replies ?? []).map(String).slice(0, 3),
    cover_text: String(raw.cover_text ?? raw.hook ?? '').slice(0, 40), tips: (raw.tips ?? []).map(String).slice(0, 6),
    angle: String(raw.angle ?? '').slice(0, 40), team_notes: (Array.isArray(raw.team_notes) ? raw.team_notes : []).map(String).map(x => x.slice(0, 220)).slice(0, 6),
  };
}

// ─── L'ÉQUIPE (producteur + stratège + comité de relecture) ───────────────────
// « À chaque fois une NOUVELLE pub, avec une vraie équipe derrière » (Kouider 06/11) :
//  • le producteur lit les DONNÉES (voitures qui dorment, pubs déjà faites, moment de l'année)
//  • le stratège choisit un ANGLE jamais utilisé récemment
//  • le réalisateur écrit, puis le COMITÉ (stratège viral, monteur, CM, directeur artistique, voix off) note et corrige.

const HISTORY_KEY = 'pub:history';
export interface PubMemo { at: string; title: string; angle: string; hook: string; cars: string[]; decors: string[]; brief: string }

export async function pubHistory(): Promise<PubMemo[]> {
  const { kvGet } = await import('../integrations/app-store.js');
  try { return JSON.parse((await kvGet(HISTORY_KEY)) ?? '[]') as PubMemo[]; } catch { return []; }
}
async function remember(m: PubMemo): Promise<void> {
  const { kvGet, kvSet } = await import('../integrations/app-store.js');
  let h: PubMemo[] = [];
  try { h = JSON.parse((await kvGet(HISTORY_KEY)) ?? '[]') as PubMemo[]; } catch { /* vide */ }
  await kvSet(HISTORY_KEY, JSON.stringify([m, ...h].slice(0, 20))).catch(() => {});
}

/** Angles qui marchent sur TikTok, réalisables avec nos scènes IA (voitures dans un décor, qui roulent). */
export const ANGLES: Array<{ id: string; name: string; how: string }> = [
  { id: 'histoire', name: 'Storytelling de marque', how: 'message du patron en motion design (retour, merci, promesse), puis la flotte en action' },
  { id: 'pov_diaspora', name: 'POV diaspora', how: '« POV : tu atterris à Oran et ta voiture t\'attend » — aéroport Es Sénia, route vers la corniche, arrivée famille' },
  { id: 'convoi', name: 'Le convoi FIK', how: 'toute la flotte qui roule ensemble (convoi de mariage, sortie de nuit), plans larges puis détails' },
  { id: '3_moments', name: '3 voitures pour 3 moments', how: 'une voiture = une occasion : mariage (prestige), famille (grand volume), affaires/sortie (sportive)' },
  { id: 'oran_nuit', name: 'Oran by night', how: 'ambiance nocturne : front de mer illuminé, Santa Cruz éclairée, reflets sur bitume mouillé, phares' },
  { id: 'devine', name: 'Devine la voiture', how: 'hook « Devine laquelle tu prends ce week-end » : silhouettes / détails (phares, jantes) puis révélation' },
  { id: 'roadtrip', name: 'Road trip Algérie', how: 'Oran → Santa Cruz → Les Andalouses → route du désert : liberté, grands espaces' },
  { id: 'luxe', name: 'Le luxe accessible', how: 'plans lents très premium sur la voiture de prestige, lumière dorée, détails chromés, calme' },
];

/** Moment de l'année vu d'Oran (dates islamiques ≈, à ±1 jour). */
export function momentOfYear(now = new Date()): { label: string; hints: string[] } {
  const md = (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  const y = now.getUTCFullYear();
  const dow = new Date(now.getTime() + 3600_000).getUTCDay();
  const hints: string[] = [];
  const ev: Array<[number, number, string, string]> = [   // [début MMJJ, fin MMJJ, nom, conseil]
    [1025, 1105, 'Fête de la Révolution (1er novembre)', 'fierté algérienne, drapeau discret possible'],
    [1106, 1218, 'Avant les vacances de Noël en France', 'la diaspora réserve MAINTENANT pour fin décembre : « réservez avant d\'atterrir »'],
    [1219, 1231, 'Vacances de Noël — la diaspora arrive', 'arrivées aéroport, retrouvailles famille, fêtes de fin d\'année'],
    [101, 108, 'Nouvel an / fin des vacances', 'nouvelle année, nouveaux départs'],
    [109, 114, 'Yennayer (12 janvier)', 'fête berbère, tradition'],
  ];
  // 01/01/2027 : calculé chaque année (avant : seulement 2027 écrit à la main)
  const mmdd = (d: string, n: number) => { const x = new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000); return (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); };
  const dit = (d: string, n = 0) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  for (const r of hijriDays(`${y}-01-01`, `${y}-12-31`, 9, 1)) ev.push([mmdd(r, -14), mmdd(r, -1), `Avant le Ramadan (≈ ${dit(r)} ${y})`, 'préparer le mois : voitures familiales pour les courses et les visites'],
    [mmdd(r, 0), mmdd(r, 29), `Ramadan (≈ ${dit(r)} → ${dit(r, 29)} ${y})`, 'poster APRÈS le ftour (21h-23h), ton doux, famille, soirées'],
    [mmdd(r, 30), mmdd(r, 36), `Aïd el-Fitr (≈ ${dit(r, 30)} ${y})`, 'visites familiales, grande voiture, élégance']);
  for (const a of hijriDays(`${y}-01-01`, `${y}-12-31`, 12, 10)) ev.push([mmdd(a, -11), mmdd(a, 4), `Aïd el-Adha (≈ ${dit(a)} ${y})`, 'retour au bled, famille, grands volumes']);
  ev.push([601, 630, 'Début de la saison des mariages', 'voiture de mariage, convoi, prestige'],
    [701, 831, 'Été — diaspora + mariages + plages', 'Les Andalouses, corniche, convois de mariage, aéroport'], [702, 706, 'Fête de l\'Indépendance (5 juillet)', 'fierté, Algérie'],
    [901, 920, 'Rentrée', 'dernier mariages, retour des vacances']);
  let label = 'Période normale';
  for (const [a, b, n, h] of ev) if (md >= a && md <= b) { label = n; hints.push(h); }
  hints.push(dow >= 4 && dow <= 6 ? 'on est dans le week-end algérien (jeudi soir → samedi) : sorties, mariages' : 'semaine : déplacements pro, aéroport, préparer le week-end qui arrive');
  return { label, hints };
}

export interface TeamBrief { angle: (typeof ANGLES)[number]; push: Array<{ name: string; why: string }>; moment: ReturnType<typeof momentOfYear>; history: PubMemo[]; text: string }

/** Le producteur : données réelles → voitures à pousser, angle neuf, moment, pubs déjà faites. */
export async function teamBrief(all: Car[], message: string): Promise<TeamBrief> {
  const history = await pubHistory();
  const moment = momentOfYear();
  // voitures qui dorment le plus (dernière location terminée) et les moins vues dans nos pubs
  const push: Array<{ name: string; why: string; score: number }> = [];
  try {
    const { data: cars } = await supabase.from('cars').select('id, name').eq('available', true);
    const { data: bk } = await supabase.from('bookings').select('car_id, start_date, end_date, status').in('status', ['CONFIRMED', 'COMPLETED', 'ACTIVE']);
    const today = new Date().toISOString().slice(0, 10);
    const in21 = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
    for (const c of (cars ?? []) as Array<{ id: string; name: string }>) {
      if (!all.some(x => x.name === c.name)) continue;
      const mine = ((bk ?? []) as Array<{ car_id: string; start_date: string; end_date: string }>).filter(b => b.car_id === c.id);
      const booked = mine.filter(b => b.end_date >= today && b.start_date <= in21).length;
      const lastEnd = mine.map(b => b.end_date).filter(d => d <= today).sort().pop();
      const idle = lastEnd ? Math.round((Date.parse(today) - Date.parse(lastEnd)) / 86_400_000) : 99;
      const seen = history.slice(0, 6).filter(h => h.cars.some(n => norm(n) === norm(c.name))).length;
      push.push({ name: c.name, score: (booked ? -40 : 20) + Math.min(idle, 60) - seen * 15,
        why: `${booked ? 'déjà réservée dans les 3 semaines' : 'aucune réservation dans les 3 prochaines semaines'}, ${idle >= 99 ? 'aucune location enregistrée' : `dernière location il y a ${idle} j`}${seen ? `, vue dans ${seen} pub(s) récente(s)` : ', pas encore mise en avant en pub'}` });
    }
  } catch (e) { console.warn('[pub] producteur :', e instanceof Error ? e.message : e); }
  push.sort((a, b) => b.score - a.score);
  const used = history.slice(0, 3).map(h => h.angle);
  const t = norm(message);
  const asked = ANGLES.find(a => (a.id === 'pov_diaspora' && /\b(pov|diaspora|aeroport|atterri)/.test(t)) || (a.id === 'convoi' && /\b(convoi|flotte|mariage)/.test(t))
    || (a.id === 'oran_nuit' && /\b(nuit|soir)\b/.test(t)) || (a.id === 'devine' && /\bdevine/.test(t)) || (a.id === 'roadtrip' && /\b(road ?trip|desert|voyage)/.test(t))
    || (a.id === 'histoire' && /\b(retour|excuse|desole|merci|absence|annonce)/.test(t)));
  const fresh = ANGLES.filter(a => !used.includes(a.id));
  const angle = asked ?? fresh[Math.floor(Math.random() * fresh.length)] ?? ANGLES[0]!;
  const top = push.slice(0, 3);
  const text = [
    `ANGLE CRÉATIF imposé par le stratège : « ${angle.name} » — ${angle.how}.`,
    `MOMENT : ${moment.label} — ${moment.hints.join(' ; ')}.`,
    top.length ? `VOITURES À POUSSER (données réelles des réservations) : ${top.map(p => `${p.name} (${p.why})`).join(' · ')}. Mets-les en avant, au moins la 1re.` : '',
    history.length ? `PUBS DÉJÀ FAITES (NE RÉPÈTE NI le hook, NI les décors, NI la structure) :
${history.slice(0, 6).map(h => `- ${h.at.slice(0, 10)} « ${h.title} » angle ${h.angle} · hook « ${h.hook} » · décors : ${h.decors.join(' / ').slice(0, 160)}`).join('\n')}` : 'Première pub de la série.',
  ].filter(Boolean).join('\n');
  // 24/11 : l'équipe travaille sur les VRAIES stats TikTok de FIK + les tendances (tiktok-growth.ts)
  const data = await import('./tiktok-growth.js').then(m => m.growthContext()).catch(() => '');
  const news = await import('./nouveautes.js').then(async m => m.newsText(await m.recentNews())).catch(() => '');
  return { angle, push: top, moment, history, text: [text, news, data].filter(Boolean).join('\n\n') };
}

/** Le comité de relecture : note la pub comme une équipe d'agence et rend la version corrigée. */
export async function review(plan: PubPlan, brief: TeamBrief, message: string): Promise<{ plan: PubPlan; scores: Record<string, number>; verdict: string }> {
  const { TEAM } = await import('./tiktok-growth.js');
  const system = `Tu es le COMITÉ de relecture de la meilleure équipe TikTok du marché (public : diaspora algérienne en France + Algérie) : ${TEAM.join(' ; ')}, plus un comédien voix off. Chacun juge avec son œil d'expert ; vous visez le maximum de vues, d'abonnés et de messages WhatsApp. Si des DONNÉES TIKTOK RÉELLES sont dans le brief, elles priment sur vos intuitions. Tu réponds UNIQUEMENT avec un JSON valide.`;
  const user = `Brief de l'équipe :
${brief.text}

Message du patron : « ${message || '(aucun — pub libre, l\'équipe décide)'} »

Projet du réalisateur :
${JSON.stringify(plan)}

Note chaque point sur 10 puis CORRIGE tout ce qui est sous 8 :
- hook : arrête-t-il le scroll en moins d'1 seconde (curiosité, choc, POV, question) ? 2 à 5 mots.
- retention : enchaînement sans temps mort (scène la plus forte en 1er, phrases courtes, chaque plan apporte du neuf, payoff à la fin) ?
- originalite : différent des pubs déjà faites (hook, décors, structure) ?
- visuel : décors réels d'Oran spectaculaires et variés, actions réalistes où les voitures BOUGENT, au moins une scène multi-voitures ?
- voix : texte de voix off écrit pour être DIT (rythme, respiration, ≤ 2,5 mots/s, chaleureux, vouvoiement, zéro argot) ?
- cta : clair, une seule action (WhatsApp) ?
- cm : légende qui fait commenter, hashtags pertinents, commentaire épinglé utile ?
- seo : les mots que les gens TAPENT pour nous trouver (voir données réelles) sont dans la légende ET dans le texte à l'écran ?
Règles inchangées : jamais de prix, jamais de date, jamais de Belgique, noms de voitures EXACTS.
Rends : { "scores": {"hook":0,"retention":0,"originalite":0,"visuel":0,"voix":0,"cta":0,"cm":0,"seo":0}, "verdict": "1 phrase", "plan": { …le projet COMPLET corrigé, MÊMES clés, + "angle": "${brief.angle.id}", + "team_notes": ["3 à 5 décisions expliquées simplement au patron : pourquoi ce hook, pourquoi cette voiture, pourquoi cet ordre, ce qui a été coupé"] } }`;
  try {
    const r = await askJson<{ scores?: Record<string, number>; verdict?: string; plan?: Partial<PubPlan> }>(system, user, 3500);
    const fixed = r.plan ? shapePlan({ ...plan, ...r.plan }) : plan;
    if (!fixed.scenes.length) fixed.scenes = plan.scenes;
    return { plan: fixed, scores: r.scores ?? {}, verdict: String(r.verdict ?? '').slice(0, 240) };
  } catch (e) {
    console.warn('[pub] comité :', e instanceof Error ? e.message : e);
    return { plan, scores: {}, verdict: '' };
  }
}

// ─── Monteur ──────────────────────────────────────────────────

function assHeader(): string[] {
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // Zone sûre TikTok : marge droite 170 (boutons), bas 520 (légende), haut 300 (onglets)
    'Style: Kin,Montserrat Black,104,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,0,0,5,90,170,0,1',
    'Style: Hook,Montserrat Black,118,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,8,6,5,90,170,0,1',
    'Style: CarName,Montserrat Black,58,&H0037AFD4,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,6,0,1,4,3,1,90,170,640,1',
    'Style: CarLbl,Montserrat Black,86,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,6,4,1,90,170,540,1',
    'Style: Cta,Montserrat Black,96,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,90,170,0,1',
    'Style: Small,Montserrat Black,40,&H30FFFFFF,&H30FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,10,0,1,0,0,5,90,170,0,1',
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}
const ev = (l: string[], s: number, e: number, style: string, text: string, layer = 0) =>
  l.push(`Dialogue: ${layer},${assTime(Math.max(0, s))},${assTime(Math.max(s + 0.05, e))},${style},,0,0,0,,${text}`);
const gold = (text: string, words: string[]) => {
  let t = assText(text.toUpperCase());
  for (const w of words.filter(Boolean)) {
    const W2 = assText(w.toUpperCase()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(^|\\s)(${W2})(?=$|[\\s.,!?…])`), `$1{\\c${GOLD}}$2{\\c&HFFFFFF&}`);
  }
  return t;
};
const goldBar = (x: number, y: number, w: number, delayMs: number) =>
  `{\\an7\\pos(${x},${y})\\p1\\c${GOLD}\\bord0\\shad0\\fscx0\\t(${delayMs},${delayMs + 350},\\fscx100)}m 0 0 l ${w} 0 l ${w} 7 l 0 7{\\p0}`;
const esc = (p: string) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '9M', '-bufsize', '18M', '-pix_fmt', 'yuv420p', '-r', String(FPS)];
/** Limite Supabase + Telegram = 50 Mo : au-dessus de 45 Mo on ré-encode au débit qui tient dans ~38 Mo. */
export async function fitSize(dir: string, file: string, dur: number, maxMb = 45): Promise<string> {
  const size = (await fs.stat(file)).size;
  if (size <= maxMb * 1e6) return file;
  const kbps = Math.max(2500, Math.floor((38e6 * 8) / Math.max(dur, 1) / 1000) - 220);
  const out = path.join(dir, 'final-small.mp4');
  await run(['-i', file, '-c:v', 'libx264', '-preset', 'medium', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.3)}k`, '-bufsize', `${kbps * 2}k`,
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '160k', out]);
  console.log(`[pub] vidéo ${(size / 1e6).toFixed(1)} Mo → ${((await fs.stat(out)).size / 1e6).toFixed(1)} Mo`);
  return out;
}
const FIT = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},setsar=1`;
/** Étalonnage « pub premium » : plus de contraste, noirs profonds, vignette → raccord avec le motion design noir. */
// 06/11 : étalonnage plus doux + grain fin de vraie caméra (le rendu IA trop lisse fait « faux »)
const GRADE = 'eq=contrast=1.08:brightness=-0.02:saturation=1.04,vignette=angle=PI/4.6,noise=alls=3:allf=t';

/** Le moment le plus « fort » d'un plan (là où ça bouge le plus), pour les 1,6 premières secondes. */
export async function strongestWindow(file: string, win: number): Promise<{ start: number; score: number }> {
  const log = await run(['-i', file, '-vf', "scale=180:320,select='gte(scene,0)',metadata=print", '-an', '-f', 'null', '-']).catch(e => String(e));
  const pts: Array<[number, number]> = [];
  let t = -1;
  for (const line of log.split('\n')) {
    const m = /pts_time:([\d.]+)/.exec(line); if (m) t = Number(m[1]);
    const s = /lavfi\.scene_score=([\d.]+)/.exec(line); if (s && t >= 0) pts.push([t, Number(s[1])]);
  }
  const dur = (await probe(file)).duration || 5;
  let best = { start: Math.min(1, Math.max(0, dur - win)), score: 0 };
  for (let st = 0.5; st + win <= dur - 0.1; st += 0.1) {
    const sc = pts.filter(([x]) => x >= st && x < st + win).reduce((a, [, v]) => a + v, 0);
    if (sc > best.score) best = { start: st, score: sc };
  }
  return best;
}

/** 06/11 Kouider : la voix disait mal « Renault Duster » → noms de voitures écrits comme on les prononce (voix off seulement, jamais à l'écran). */
const SAY: Array<[RegExp, string]> = [
  [/\bdacia\b/gi, 'Datchia'], [/\brenault\b/gi, 'Reno'], [/\bduster\b/gi, 'Dusteur'], [/\bfiat\b/gi, 'Fiatte'], [/\bjogger\b/gi, 'Djogueur'],
  [/\bjumpy\b/gi, 'Djampi'], [/\bi10\b/gi, 'i dix'], [/\bcls\b/gi, 'C L S'], [/\b500 ?x\b/gi, 'cinq cents X'], [/\b500\b/g, 'cinq cents'],
  [/\bcreta\b/gi, 'Créta'], [/\bhyundai\b/gi, 'Hyundaï'], [/\bcitro[eë]n\b/gi, 'Citroène'], [/\bmercedes\b/gi, 'Mercédès'],
];
export const sayable = (t: string) => SAY.reduce((x, [re, to]) => x.replace(re, to), t);
/** Voix off un peu plus rapide = plus nerveuse (TikTok). */
const VOICE_TEMPO = 1.12;

async function tts(text: string, myVoice: boolean): Promise<Buffer | null> {
  if (!text.trim()) return null;
  text = sayable(text);
  if (myVoice) {
    try { const { speakAsKouider } = await import('../integrations/my-voice.js'); return await speakAsKouider(text, 'fr'); }
    catch (e) { console.warn('[pub] ma voix indisponible → voix studio :', e instanceof Error ? e.message : e); }
  }
  return (await synthesizeVoice(text).catch(() => null)) ?? (await synthesizeVoiceGemini(text).catch(() => null)) ?? (await synthesizeVoiceFree(text).catch(() => null));
}

/** null = plan réaliste du début à la fin ; sinon la dernière seconde encore OK.
 *  06/11 : couleur qui change (Duster gris → blanc) + voiture qui part en marche arrière / à contresens des autres. */
export async function colourStableUntil(dir: string, file: string, i: number): Promise<number | null> {
  try {
    const dur = (await probe(file)).duration || 5;
    const ts = [0.3, dur * 0.35, dur * 0.65, dur - 0.25];
    const shots = ts.map((_, k) => path.join(dir, `chk${i}_${k}.jpg`));
    for (const [k, t] of ts.entries()) await run(['-ss', t.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=-2:480', '-y', shots[k]!]);
    const grid = path.join(dir, `chk${i}.jpg`);
    await run([...shots.flatMap(x => ['-i', x]), '-filter_complex', 'hstack=inputs=4', '-y', grid]);
    const { readDocVision } = await import('../integrations/llm-router.js');
    const ans = await readDocVision(`4 frames of the same video, left to right in time order (1 to 4). Check 2 things and reply EXACTLY in the form "COLOUR=n MOTION=n".\n` +
      `COLOUR: the last frame (1-4) where the main car still has the SAME paint colour as in frame 1 (4 if it never changes; lighting changes do not count, only a real colour change such as dark grey becoming white).\n` +
      `MOTION: the last frame (1-4) where every car still drives like real traffic: moving forward front-first, all in the same direction, none reversing (rear first), none facing or driving opposite to the others, none turned sideways, the car not shrunk to a tiny dot far away. Reply 4 if it is realistic in all frames.`,
      (await fs.readFile(grid)).toString('base64'), 'image/jpeg', 16);
    const num = (k: string) => Number(new RegExp(`${k}\\s*=\\s*([1-4])`, 'i').exec(ans)?.[1] ?? 4);
    const n = Math.min(num('COLOUR'), num('MOTION'));
    if (num('MOTION') < 4) console.warn(`[pub] plan ${i} : mouvement pas réaliste (marche arrière / contresens) vers l'image ${num('MOTION')}`);
    return n >= 4 ? null : ts[n - 1]! + (n === 1 ? 1.2 : 0.4);
  } catch (e) { console.warn('[pub] contrôle réalisme :', e instanceof Error ? e.message : e); return null; }
}

async function trimClip(file: string, upTo: number): Promise<void> {
  const tmp = file.replace(/\.mp4$/, '_cut.mp4');
  await run(['-i', file, '-t', upTo.toFixed(2), '-an', ...ENC, '-y', tmp]);
  await fs.rename(tmp, file);
}

async function writeAudio(dir: string, name: string, buf: Buffer | null): Promise<{ file: string; dur: number } | null> {
  if (!buf) return null;
  const f = path.join(dir, `${name}.${buf.subarray(0, 4).toString() === 'RIFF' ? 'wav' : 'mp3'}`);
  await fs.writeFile(f, buf);
  const dur = (await probe(f)).duration / VOICE_TEMPO;
  return dur > 0 ? { file: f, dur } : null;
}

// Musiques douces libres de droits (Pixabay Content License : usage commercial, sans mention) — 60 s, volume égalisé (-20 LUFS)
const MUSIC_LIBRARY = ['acoustique-folk', 'acoustique-fond', 'guitare-douce', 'piano-inspirant', 'piano-doux', 'lofi-calme', 'lofi-chill'];
async function pickLibraryMusic(dir: string): Promise<string> {
  const { kvGet, kvSet } = await import('../integrations/app-store.js');
  let recent: string[] = [];
  try { recent = JSON.parse((await kvGet('pub:music:recent')) ?? '[]') as string[]; } catch { /* vide */ }
  const pool = MUSIC_LIBRARY.filter(n => !recent.includes(n));
  const name = (pool.length ? pool : MUSIC_LIBRARY)[Math.floor(Math.random() * (pool.length || MUSIC_LIBRARY.length))]!;
  const url = supabase.storage.from('videos').getPublicUrl(`studio-music/${name}.mp3`).data.publicUrl;
  const file = path.join(dir, 'music-lib.mp3');
  await fs.writeFile(file, Buffer.from((await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout: 60_000 })).data));
  await kvSet('pub:music:recent', JSON.stringify([name, ...recent].slice(0, 3)), 60 * 86_400).catch(() => {});
  console.log('[pub] musique bibliothèque :', name);
  return file;
}

/** Montage complet (hook → motion design → voitures → CTA → signature) + mixage + miniature. Exporté pour le banc de test. */
export async function buildPubVideo(o: {
  dir: string; plan: PubPlan; ok: Array<{ car: Car; file: string; label: string }>; wins: Array<{ start: number; score: number }>; hi: number;
  vIntro: { file: string; dur: number } | null; vCars: { file: string; dur: number } | null; musicFile: string | null; musicVol?: number;
}): Promise<{ final: string; finalDur: number; cover: string }> {
  const { dir, plan, ok, wins, hi, vIntro, vCars, musicFile } = o;
  const musicVol = o.musicVol ?? 0.55;
  await ensureFonts();
    const segs: string[] = [];
    const seg = async (name: string, args: string[]) => { const f = path.join(dir, `${name}.mp4`); await run([...args, '-an', ...ENC, f]); segs.push(f); };

    // 3a. HOOK : plan le plus fort + punch-in + flash + texte qui claque
    {
      const a = assHeader();
      ev(a, 0, HOOK_S, 'Hook', `{\\an5\\pos(500,860)\\fscx165\\fscy165\\t(0,160,\\fscx100\\fscy100)}${assText(plan.hook.toUpperCase())}`);
      const f = path.join(dir, 'hook.ass'); await fs.writeFile(f, a.join('\n') + '\n');
      await seg('s0', ['-ss', wins[hi]!.start.toFixed(2), '-t', String(HOOK_S), '-i', ok[hi]!.file, '-vf',
        `${FIT},${GRADE},zoompan=z='1.12-0.08*on/${HOOK_S * FPS}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS},` +
        `eq=brightness='if(lt(t,0.12),0.35*(1-t/0.12),0)':eval=frame,ass='${esc(f)}':fontsdir='${esc(FONT_DIR)}'`]);
    }

    // 3b. MOTION DESIGN fond noir, calé sur la voix — 06/11 « pas accrocheuse » : entre deux lignes, un flash voiture de 0,7 s
    //     (on ne reste jamais > ~2 s sur du noir), la voix continue par-dessus.
    const lineW = plan.lines.map(l => l.text.split(/\s+/).length + 1.5);
    const FLASH = 0.7;
    const nFlash = Math.max(0, plan.lines.length - 1);
    const textDur = Math.max(plan.lines.length * 0.9, Math.max(plan.lines.length * 1.3, (vIntro?.dur ?? 0) + 0.4) - nFlash * FLASH);
    const introDur = textDur + nFlash * FLASH;
    {
      const sum = lineW.reduce((x, y) => x + y, 0);
      // fond noir vivant : léger halo doré qui respire + grain fin (calculé en 270×480 puis agrandi)
      const G = `exp(-((X-135)*(X-135)+(Y-225)*(Y-225))/(2*(75+15*sin(T*2))*(75+15*sin(T*2))))`;
      const others = ok.map((_, j) => j).filter(j => j !== hi);
      const pool = others.length ? others : [hi];
      for (const [i, l] of plan.lines.entries()) {
        const d = (lineW[i]! / sum) * textDur;
        const a = assHeader();
        ev(a, 0, d, 'Small', `{\\an5\\pos(500,420)}FIK CONCIERGERIE`);
        ev(a, 0, d, 'Kin', `{\\an5\\pos(500,900)\\fad(70,90)\\blur10\\fscx140\\fscy140\\t(0,200,\\blur0\\fscx100\\fscy100)}${gold(l.text, l.gold)}`);
        ev(a, 0, d, 'Kin', goldBar(320, 1040, 360, 120), 1);
        const f = path.join(dir, `intro${i}.ass`); await fs.writeFile(f, a.join('\n') + '\n');
        await seg(`s1_${i}`, ['-f', 'lavfi', '-i', `color=c=0x050505:s=270x480:r=${FPS}:d=${d.toFixed(2)}`, '-vf',
          `format=rgb24,geq=r='5+22*${G}':g='5+17*${G}':b='5+5*${G}',scale=${W}:${H}:flags=bicubic,` +
          `noise=alls=6:allf=t,format=yuv420p,ass='${esc(f)}':fontsdir='${esc(FONT_DIR)}'`]);
        if (i < nFlash) {
          const j = pool[i % pool.length]!;
          const len = (await probe(ok[j]!.file)).duration || 5;   // fin des plans : pas les mêmes images que dans la partie voitures
          const st = Math.max(0, len - FLASH - 0.2 - (i % 3) * 1.1);
          await seg(`s1f_${i}`, ['-ss', st.toFixed(2), '-i', ok[j]!.file, '-vf',
            `${FIT},${GRADE},tpad=stop_mode=clone:stop_duration=${FLASH},trim=duration=${FLASH},` +
            `zoompan=z='1.18-0.12*on/${Math.round(FLASH * FPS)}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS},` +
            `eq=brightness='if(lt(t,0.08),0.3*(1-t/0.08),0)':eval=frame`]);
        }
      }
    }

    // 3c. VOITURES : nom doré + atout, entrée glissée, punch-in lent
    const carsDur = Math.max(ok.length * CAR_S, (vCars?.dur ?? 0) + 0.4);
    const perCar = carsDur / ok.length;
    for (const [i, x] of ok.entries()) {
      const a = assHeader();
      ev(a, 0.05, perCar, 'CarName', `{\\move(-400,1280,90,1280,0,220)}${assText(x.car.name.replace(/\s+—.*$/, '').toUpperCase())}`);
      ev(a, 0.15, perCar, 'CarLbl', `{\\move(-600,1380,90,1380,0,260)}${assText(x.label.toUpperCase())}`);
      const f = path.join(dir, `car${i}.ass`); await fs.writeFile(f, a.join('\n') + '\n');
      // le monteur coupe chaque scène sur SON passage le plus fort (mesuré) ; pour la scène du hook, la suite du hook (pas deux fois la même image)
      const st = i === hi ? Math.max(0, Math.min(wins[hi]!.start + HOOK_S, 5 - perCar))
        : (await strongestWindow(x.file, perCar).catch(() => ({ start: 0.4, score: 0 }))).start;
      await seg(`s2_${i}`, ['-ss', st.toFixed(2), '-i', x.file, '-vf',
        `${FIT},${GRADE},tpad=stop_mode=clone:stop_duration=${perCar.toFixed(2)},trim=duration=${perCar.toFixed(2)},` +
        `zoompan=z='1.0+0.06*on/${Math.round(perCar * FPS)}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS},` +
        `ass='${esc(f)}':fontsdir='${esc(FONT_DIR)}'`]);
    }

    // 3d. CTA
    {
      const a = assHeader();
      ev(a, 0, CTA_S, 'Cta', `{\\an5\\pos(500,880)\\fad(120,0)\\fscx120\\fscy120\\t(0,200,\\fscx100\\fscy100)}${gold(plan.cta, [plan.cta.split(/\s+/).pop() ?? ''])}`);
      ev(a, 0.25, CTA_S, 'Kin', goldBar(300, 990, 400, 250), 1);
      ev(a, 0.35, CTA_S, 'Small', `{\\an5\\pos(500,1080)\\fad(200,0)}${assText(plan.cta_sub.toUpperCase())}`);
      const f = path.join(dir, 'cta.ass'); await fs.writeFile(f, a.join('\n') + '\n');
      await seg('s3', ['-f', 'lavfi', '-i', `color=c=0x050505:s=${W}x${H}:r=${FPS}:d=${CTA_S}`, '-vf', `noise=alls=6:allf=t,format=yuv420p,ass='${esc(f)}':fontsdir='${esc(FONT_DIR)}'`]);
    }

    const vid = path.join(dir, 'video.mp4');
    await run([...segs.flatMap(s => ['-i', s]), '-filter_complex', `${segs.map((_, i) => `[${i}:v]`).join('')}concat=n=${segs.length}:v=1:a=0[v]`, '-map', '[v]', ...ENC, vid]);
    const total = HOOK_S + introDur + carsDur + CTA_S;

    // ── 4. Son : voix (intro + voitures) + musique baissée sous la voix ──
    const ins = ['-i', vid, '-f', 'lavfi', '-t', total.toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo'];
    const parts: string[] = [], vo: string[] = ['[1:a]'];
    let k = 2;
    for (const [v, at] of [[vIntro, HOOK_S + 0.2], [vCars, HOOK_S + introDur + 0.15]] as const) {
      if (!v) continue;
      ins.push('-i', v.file); const ms = Math.round(at * 1000);
      parts.push(`[${k}:a]aresample=44100,aformat=channel_layouts=stereo,atempo=${VOICE_TEMPO},adelay=${ms}|${ms},volume=1.5[v${k}]`); vo.push(`[v${k}]`); k++;
    }
    parts.push(`${vo.join('')}amix=inputs=${vo.length}:normalize=0:duration=first[voice]`);
    if (musicFile) {
      ins.push('-stream_loop', '-1', '-i', musicFile);
      parts.push(`[${k}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${total.toFixed(2)},volume=${musicVol},afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[mu]`,
        '[voice]asplit=2[vk][vm]', '[mu][vk]sidechaincompress=threshold=0.03:ratio=9:attack=15:release=350[duck]',
        '[vm][duck]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11[a]');
    } else parts.push('[voice]loudnorm=I=-14:TP=-1.5:LRA=11[a]');
    const mixed = path.join(dir, 'mixed.mp4');
    await run([...ins, '-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[a]', '-t', total.toFixed(2), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', mixed]);
    let final = mixed, finalDur = total;
    try { ({ final, total: finalDur } = await appendOutro(dir, mixed, total)); } catch (e) { console.warn('[pub] signature FIK :', e instanceof Error ? e.message : e); }

    // ── 5. Miniature (moment fort + texte) ──
    const cover = path.join(dir, 'cover.jpg');
    {
      const a = assHeader();
      ev(a, 0, 5, 'Hook', `{\\an5\\pos(500,900)}${gold(plan.cover_text, [plan.cover_text.split(/\s+/).pop() ?? ''])}`);
      const f = path.join(dir, 'cover.ass'); await fs.writeFile(f, a.join('\n') + '\n');
      await run(['-ss', (wins[hi]!.start + HOOK_S / 2).toFixed(2), '-i', ok[hi]!.file, '-frames:v', '1', '-vf', `${FIT},ass='${esc(f)}':fontsdir='${esc(FONT_DIR)}'`, '-q:v', '3', cover]).catch(() => {});
    }

    return { final, finalDur, cover };
}

type Scene = { cars: Car[]; label: string; scene: string; action: string; camera: string };

/** Image de départ de la scène : les VRAIES voitures (leurs photos) placées dans le décor (Nano Banana, plusieurs photos à la fois),
 *  sinon FLUX Kontext gratuit (1 voiture), sinon la photo d'origine. */
export async function keyframe(sc: Scene, allowPaid: boolean): Promise<{ url: string; cost: number }> {
  const names = sc.cars.map(c => c.name.replace(/\s+—.*$/, '')).join(', ');
  const prompt = `${sc.cars.length > 1 ? `Place these ${sc.cars.length} exact cars (one from each reference photo: ${names}) together` : `Place this exact car (${names})`} in a new scene: ${sc.scene}. ` +
    `Each car must stay IDENTICAL to its reference photo: same make and model, same body colour and finish, same wheels, same headlights and grille, correct proportions. ` +
    `Keep the exact paint colour of the reference photo (a dark car stays dark, a white car stays white), even if the photo is dusty. ` +
    `A driver sits behind the wheel of each car, visible through the windshield (natural, not a close-up). ` +
    `The car(s) are LARGE in the frame, close to the camera, filling at least half of the image. ` +
    `Like real traffic: every car is on the road, pointing in the SAME direction of travel along the lane (all fronts facing the same way, one behind the other for a convoy), never a car facing the others or parked across the road. ` +
    `Remove the original parking/garage background completely. Number plates plain without readable text. Must look like a REAL photograph, not CGI: shot on a full-frame camera with a 35mm lens, natural light matching the time of day, real contact shadows under the tyres, true reflections of the surroundings in the paint and windows, realistic dust and asphalt texture, real Oran architecture and vegetation, slight natural imperfections, no over-smoothing, no HDR glow, no plastic look. Vertical 9:16 framing with the car(s) fully visible, no text, no logos, no people close-up.`;
  if (allowPaid) {
    try {
      // 06/11 : Nano Banana PRO (2K, recherche web = vrais lieux d'Oran) = bien plus photoréaliste ; l'ancien reste en secours
      const r = await falRun('fal-ai/nano-banana-pro/edit', { prompt, image_urls: sc.cars.map(c => c.url), num_images: 1, output_format: 'jpeg', aspect_ratio: '9:16', resolution: '2K', enable_web_search: true }, 300_000);
      const u = (r['images'] as Array<{ url: string }> | undefined)?.[0]?.url;
      if (u) return { url: u, cost: 0.15 };
    } catch (e) { console.warn('[pub] décor Nano Banana Pro :', e instanceof Error ? e.message : e); }
    try {
      const r = await falRun('fal-ai/nano-banana/edit', { prompt, image_urls: sc.cars.map(c => c.url), num_images: 1, output_format: 'jpeg', aspect_ratio: '9:16' }, 300_000);
      const u = (r['images'] as Array<{ url: string }> | undefined)?.[0]?.url;
      if (u) return { url: u, cost: 0.04 };
    } catch (e) { console.warn('[pub] décor Nano Banana :', e instanceof Error ? e.message : e); }
  }
  try {
    const { editImageUrl } = await import('./ai-edit.js');
    return { url: (await editImageUrl(sc.cars[0]!.url, prompt, 'gratuit')).url, cost: 0 };
  } catch (e) { console.warn('[pub] décor gratuit :', e instanceof Error ? e.message : e); }
  return { url: sc.cars[0]!.url, cost: 0 };
}

async function renderPub(job: StudioJob, plan: PubPlan, scenes: Scene[], model: ModelId, myVoice: boolean, slots: ReturnType<typeof bestPostSlots>, team = '', rushFilmed: string[] = []): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `pub-${job.id}-`));
  const free = model === 'gratuit';
  const rate = STUDIO_MODELS[model].perSec;
  try {
    await ensureFonts();
    // ── 1. Plans voitures (vraie photo → vidéo IA), voix et musique en parallèle ──
    job.status = 'shots'; job.step = `Plans des voitures (${STUDIO_MODELS[model].label})…`; job.progress = 5; await saveJob(job);
    const voiceP = Promise.all([tts(plan.voice_intro, myVoice), tts(plan.voice_cars, myVoice)]);
    const musicP = free ? Promise.resolve(null) : falRun(MUSIC_MODEL, { prompt: plan.music_prompt, duration: 40 }, 240_000)
      .then(r => (r['audio_file'] as { url?: string } | undefined)?.url ?? null).catch(e => { console.warn('[pub] musique:', e.message); return null; });
    const clips: Array<string | null> = new Array(scenes.length).fill(null);
    let falEmpty = false, cursor = 0, realScenes = 0;
    const worker = async () => {
      while (cursor < scenes.length) {
        const i = cursor++;
        const sc = scenes[i]!;
        const car = { name: sc.cars.map(c => c.name).join(' + ') };
        // 25/11 « qualité nulle, ça doit être ultra réaliste » : 0) VRAIE vidéo de la voiture si elle a été filmée (zéro défaut IA)
        const real = await rushClip(sc.cars, dir, i, 5).catch(e => { console.warn(`[pub] vraie vidéo ${car.name} :`, e instanceof Error ? e.message : e); return null; });
        if (real) {
          clips[i] = real; realScenes++;
          job.shotsDone++; job.progress = 5 + Math.round((job.shotsDone / job.shotsTotal) * 55);
          job.step = `Scènes : ${job.shotsDone}/${job.shotsTotal}`; await saveJob(job);
          continue;
        }
        // pas de crédit IA : plus de vidéo IA gratuite (voitures qui se déforment) → plan showroom sur la VRAIE photo
        if (free || falEmpty) {
          clips[i] = await photoClip(sc.cars, dir, i, 5).catch(e => { console.warn(`[pub] plan photo ${car.name} :`, e instanceof Error ? e.message : e); return null; });
          job.shotsDone++; job.progress = 5 + Math.round((job.shotsDone / job.shotsTotal) * 55);
          job.step = `Scènes : ${job.shotsDone}/${job.shotsTotal}`; await saveJob(job);
          continue;
        }
        // 1) les vraies voitures dans le décor  2) elles roulent (Kling)
        const kf = await keyframe(sc, !free && !falEmpty);
        job.costUsd += kf.cost;
        const subject = await describeSubject(kf.url);
        const shot: StudioShot = { prompt: `${sc.action || 'the car drives slowly toward the camera, headlights on'}. Setting: ${sc.scene}. A driver is at the wheel, visible through the windshield. Real-life driving: every car moves FORWARD, front first, all in the same direction and the same lane like real traffic, smooth constant speed; no car ever reverses, stops and backs up, turns around or slides sideways; the car stays large in frame until the last frame (it comes toward the camera or the camera follows it). The car keeps the SAME paint colour from the first to the last frame. Looks like real footage filmed with a cinema camera, not CGI: wheels turning at the right speed, tyres touching the road, true reflections sliding over the paint, natural motion blur, slight real camera shake, real physics, vertical 9:16`, camera: sc.camera, duration: 5, use_image: true };
        if (!free && !falEmpty) {
          try {
            const { endpoint, input } = shotInput(model, shot, kf.url, false, subject, sc.cars.map(c => c.url).filter(Boolean));
            const f = path.join(dir, `car${i}.mp4`);
            // 06/11 : le Duster passait du gris foncé au blanc en plein plan → on vérifie la couleur, 1 nouvel essai, sinon on garde le début
            for (let attempt = 0; attempt < 2; attempt++) {
              const res = await falRun(endpoint, input);
              const url = (res['video'] as { url?: string } | undefined)?.url;
              if (!url) throw new Error('pas de vidéo');
              await fs.writeFile(f, Buffer.from((await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout: 120_000 })).data));
              job.costUsd += 5 * rate;
              const okAt = await colourStableUntil(dir, f, i);
              if (okAt === null) break;
              console.warn(`[pub] ${car.name} : couleur ou sens qui déraille vers ${okAt.toFixed(1)} s (essai ${attempt + 1})`);
              if (attempt === 1) { await trimClip(f, Math.max(1.8, okAt)); break; }
            }
            clips[i] = f;
          } catch (e) {
            const m = e instanceof Error ? e.message : String(e);
            console.error(`[pub] voiture ${car.name}:`, m);
            if (/crédit|refusé|balance|exhausted|locked|402|403/i.test(m)) { falEmpty = true; await markFalEmpty(); }
          }
        }
        if (!clips[i]) clips[i] = await photoClip(sc.cars, dir, i, 5).catch(() => null);
        job.shotsDone++; job.progress = 5 + Math.round((job.shotsDone / job.shotsTotal) * 55);
        job.step = `Scènes vidéo IA : ${job.shotsDone}/${job.shotsTotal}`; await saveJob(job);
      }
    };
    await Promise.all(free ? [worker()] : [worker(), worker()]);
    const ok = scenes.map((sc, i) => ({ car: { name: sc.cars.length > 1 ? 'LA FLOTTE FIK' : sc.cars[0]!.name, url: '', category: '' }, file: clips[i], label: sc.label }))
      .filter((x): x is { car: Car; file: string; label: string } => !!x.file);
    if (!ok.length) throw new Error('aucun plan voiture n\'a pu être généré');

    // ── 2. Le moment fort pour le hook ──
    job.status = 'montage'; job.step = 'Je choisis le moment le plus fort pour le hook…'; job.progress = 62; await saveJob(job);
    const wins = await Promise.all(ok.map(x => strongestWindow(x.file, HOOK_S)));
    const hi = wins.reduce((b, w, i) => (w.score > wins[b]!.score ? i : b), 0);

    const [vIntroBuf, vCarsBuf] = await voiceP;
    const vIntro = await writeAudio(dir, 'v_intro', vIntroBuf);
    const vCars = await writeAudio(dir, 'v_cars', vCarsBuf);
    job.step = 'Montage : hook, motion design, voitures, CTA, mixage…'; job.progress = 70; await saveJob(job);
    const musicUrl = await musicP;
    let musicFile: string | null = null;
    if (musicUrl) {
      musicFile = path.join(dir, 'music.wav');
      await fs.writeFile(musicFile, Buffer.from((await axios.get<ArrayBuffer>(musicUrl, { responseType: 'arraybuffer', timeout: 60_000 })).data));
      job.costUsd += 0.02;
    }
    // 26/11 (Kouider : « beaucoup de temps sans son ») : pub gratuite / fal en panne = AUCUNE musique (9f7a0969 : 8,9 s de silence).
    // Repli : musique douce libre de droits (Pixabay, usage commercial sans mention) stockée dans videos/studio-music/, plus basse.
    let musicVol = 0.55;
    if (!musicFile) {
      const lib = await pickLibraryMusic(dir).catch(e => { console.warn('[pub] musique bibliothèque :', e instanceof Error ? e.message : e); return null; });
      if (lib) { musicFile = lib; musicVol = 0.4; }
    }
    const { final, finalDur, cover } = await buildPubVideo({ dir, plan, ok, wins, hi, vIntro, vCars, musicFile, musicVol });
    // ── 6. Livraison : vidéo + pack community manager sur Telegram, rappel à la bonne heure ──
    job.step = 'Envoi…'; job.progress = 95; await saveJob(job);
    const name = `studio/pub-${job.id}.mp4`;
    const sendable = await fitSize(dir, final, finalDur);
    const { error } = await supabase.storage.from('videos').upload(name, await fs.readFile(sendable), { contentType: 'video/mp4', upsert: true, cacheControl: '3600' });
    if (error) throw new Error(`upload Supabase : ${error.message}`);
    const url = supabase.storage.from('videos').getPublicUrl(name).data.publicUrl;
    const caption = `${plan.caption}\n\n${plan.hashtags.join(' ')}`.trim();
    job.costUsd = Math.round(job.costUsd * 100) / 100;
    await addSpent(job.costUsd);
    Object.assign(job, { status: 'done', step: 'Terminé ✅', progress: 100, url, caption });
    await saveJob(job);

    const prime = slots.find(s => s.prime) ?? slots[0];
    const missed = scenes.length - ok.length;
    const usedCars = [...new Set(scenes.flatMap(s => s.cars.map(c => c.name)))];
    const notFilmed = usedCars.filter(n => !(rushFilmed ?? []).includes(n));
    await queueTelegramMessage(`🎬 Ta pub TikTok « ${plan.title} » est prête — ${Math.round(finalDur)} s, ${free ? '0 €' : `≈ ${job.costUsd.toFixed(2)} $`}${missed ? ` (⚠️ ${missed} scène(s) ratée(s), montage fait sans)` : ''}`,
      undefined, 'kouider', { url, name: 'pub-tiktok-fik.mp4' });
    if (notFilmed.length) {
      const sum = await rushesSummary(await fleet()).catch(() => null);
      await queueTelegramMessage(`🎥 ${realScenes}/${scenes.length} scènes viennent de VRAIES vidéos. Pas encore filmée(s) : ${notFilmed.join(', ')} → plan photo${free ? '' : ' ou IA'} à la place.\n` +
        `Pour une pub 100 % réelle, filme-les une fois et envoie chaque vidéo ici avec « pub » + le nom (ex. « pub ${notFilmed[0]} »).${sum ? `\n\n📋 Les plans à filmer :\n${SHOT_LIST.map((x, k) => `${k + 1}. ${x}`).join('\n')}\n💡 ${FILM_TIPS}` : ''}`).catch(() => {});
    }
    let cov: string | undefined;
    try { cov = (await fs.readFile(cover)).toString('base64'); } catch { /* pas de miniature */ }
    if (cov) await queueTelegramMessage(`🖼️ Miniature à choisir comme couverture sur TikTok : « ${plan.cover_text} »`, cov);
    await queueTelegramMessage([
      '📲 PACK TIKTOK — copie-colle',
      '',
      '✍️ Légende :', caption,
      '',
      plan.pinned_comment ? `📌 Commentaire à épingler juste après la publication :\n${plan.pinned_comment}\n` : '',
      prime ? `⏰ Meilleur moment pour poster : ${prime.label} — ${prime.why}.${slots.filter(s => s !== prime).slice(0, 2).map(s => `\n   Autre créneau : ${s.label}`).join('')}\n   👉 Tu la valides ? Réponds ici « je valide » : je la publie moi-même sur ton TikTok à ce moment-là (ou « publie-la maintenant »).\n` : '',
      `🎣 Hook utilisé : « ${plan.hook} » (pris sur le moment le plus fort des vidéos de voitures).${plan.alt_hooks.length ? `\n   Hooks de secours pour un 2e post : ${plan.alt_hooks.map(h => `« ${h} »`).join(' · ')}` : ''}`,
      '',
      team ? team : '',
      plan.replies.length ? `💬 Réponses toutes prêtes aux commentaires :\n${plan.replies.map(r => `• ${r}`).join('\n')}\n` : '',
      plan.tips.length ? `🧠 Conseils pour ce post :\n${plan.tips.map(t => `• ${t}`).join('\n')}` : '',
      '',
      'ℹ️ Les heures viennent des heures d\'activité réelles de tes followers sur TikTok (mises à jour chaque nuit).',
    ].filter(x => x !== '').join('\n').replace(/\n{3,}/g, '\n\n'));
    emitProactive(`🎬 Pub TikTok « ${plan.title} » prête (page MONTAGE)`, 'info', `🎬 Pub TikTok prête : ${url}\n\n${caption}`);

    // 24/11 : choix [publier maintenant] [publier au meilleur moment] [ne pas publier] (+ rappel au créneau s'il ne choisit rien)
    await offerPubChoice(job, prime).catch(e => console.warn('[pub] choix :', e instanceof Error ? e.message : e));
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    console.error(`[pub] job ${job.id}:`, m);
    job.costUsd = Math.round(job.costUsd * 100) / 100;
    if (job.costUsd) await addSpent(job.costUsd);
    Object.assign(job, { status: 'error', step: 'Échec', error: m.slice(0, 400) });
    await saveJob(job);
    await queueTelegramMessage(`❌ La pub TikTok « ${plan.title} » a échoué : ${m.slice(0, 200)}`).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ─── Outil ────────────────────────────────────────────────────

export async function tiktokPubTool(input: Record<string, unknown>, actor = 'kouider'): Promise<string> {
  // message vide = PUB LIBRE : l'équipe choisit tout (angle, voiture à pousser, texte)
  const message = String(input['idea'] ?? input['message'] ?? '').trim();
  // 06/11 : « Crée moi la pub TikTok » redit 5 fois (10h17 → 12h44) = 5 rendus Kling payés (≈ 13 $). Une pub encore en fabrication
  // (< 40 min) n'est pas relancée : on dit où elle en est. « une autre / nouvelle / 2e pub » ou force:true = vraie nouvelle pub.
  if (input['force'] !== true && !/\b(autre|nouvelle|deuxi[èe]me|2e|2ème|encore une|refai[st]|relance)\b/i.test(message)) {
    const { listStudioJobs } = await import('./video-studio.js');
    const busy = (await listStudioJobs().catch(() => ({ jobs: [] as StudioJob[] }))).jobs
      .filter(j => j.planId === 'pub' && !['done', 'error'].includes(j.status) && Date.now() - Date.parse(j.createdAt) < 40 * 60_000)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (busy) return `⏳ Ta pub « ${busy.title} » est déjà en fabrication (${busy.step}, ${busy.progress} %) : je te l'envoie sur Telegram dès qu'elle est prête, rien de plus à payer. Si tu veux vraiment une 2e pub en plus, dis « fais une autre pub ».`;
  }
  const all = await fleet();
  if (!all.length) return '❌ Aucune voiture disponible avec photo dans la flotte.';
  const wantedRaw = (Array.isArray(input['car_names']) ? input['car_names'] : String(input['car_names'] ?? input['car_name'] ?? '').split(/[,;]+/)).map(String).map(s => s.trim()).filter(Boolean);
  const wanted = wantedRaw.map(n => findCar(all, n)?.name).filter((x): x is string => !!x);
  const seconds = Math.min(40, Math.max(18, Number(input['seconds']) || 26));
  const brief = await teamBrief(all, message);
  const { filmed } = await rushesSummary(all).catch(() => ({ filmed: [] as string[] }));
  const draft = await direct(message, all, wanted, seconds, brief, filmed);
  const rv = await review(draft, brief, message);
  const plan = rv.plan;
  plan.angle = brief.angle.id;
  let scenes: Scene[] = plan.scenes.map(sc => ({ ...sc, cars: sc.cars.map(n => findCar(all, n)).filter((c): c is Car => !!c)
    .filter((c, i, a) => a.findIndex(x => x.name === c.name) === i) })).filter(sc => sc.cars.length);
  if (!scenes.length) {
    const cars = (wanted.length ? wanted : DEFAULT_CARS).map(n => findCar(all, n)).filter((c): c is Car => !!c);
    scenes = cars.map(c => ({ cars: [c], label: c.category.toUpperCase(), scene: 'Oran seafront corniche at golden hour, Mediterranean sea, palm trees', action: 'the car drives slowly toward the camera, headlights on', camera: 'travelling' }));
  }
  // 26/11 : pub automatique du jour = free_only → vraies vidéos / vraies photos seulement (0 €, aucune déformation IA)
  const model = input['free_only'] === true ? 'gratuit' as const : await bestModel();
  // 26/11 Kouider (corrige le malentendu du matin) : « pas pro » = la vidéo IA où les voitures se déformaient et les plaques
  // changeaient — PAS les plans photo. Sans crédit IA, les scènes non filmées restent sur la VRAIE photo (photoClip).
  await loadLearnedSlots();
  const slots = bestPostSlots();
  const now = new Date().toISOString();
  const aiScenes = scenes.filter(x => !x.cars.every(c => filmed.includes(c.name))).length;
  const est = Math.round((aiScenes * (5 * STUDIO_MODELS[model].perSec + (model === 'gratuit' ? 0 : 0.15)) + (model === 'gratuit' ? 0 : 0.02)) * 100) / 100;
  const job: StudioJob = {
    id: randomUUID().slice(0, 8), planId: 'pub', title: plan.title, model, status: 'queued', step: 'En file…', progress: 2,
    estimateUsd: est, costUsd: 0, shotsDone: 0, shotsTotal: scenes.length, createdAt: now, updatedAt: now, actor,
  };
  const sc = Object.entries(rv.scores).filter(([, v]) => typeof v === 'number');
  const team = [
    `🎬 Les choix de l'équipe :`,
    `• Angle : ${brief.angle.name} — ${brief.angle.how}.`,
    `• Moment : ${brief.moment.label} (${brief.moment.hints[0]}).`,
    brief.push[0] ? `• Voiture à pousser : ${brief.push[0].name} — ${brief.push[0].why}.` : '',
    ...plan.team_notes.map(n => `• ${n}`),
    sc.length ? `• Note du comité : ${sc.map(([k, v]) => `${k} ${v}/10`).join(' · ')}${rv.verdict ? ` — ${rv.verdict}` : ''}` : '',
  ].filter(Boolean).join('\n') + '\n';
  await launchJob(job, () => renderPub(job, plan, scenes, model, input['my_voice'] === true, slots, team, filmed));
  await remember({ at: now, title: plan.title, angle: brief.angle.id, hook: plan.hook, cars: [...new Set(scenes.flatMap(x => x.cars.map(c => c.name)))],
    decors: scenes.map(x => x.scene.slice(0, 80)), brief: message.slice(0, 300) });
  const prime = slots.find(s => s.prime);
  return `🎬 Pub TikTok lancée (job ${job.id}, ${STUDIO_MODELS[model].label}, ${model === 'gratuit' ? '0 €' : `≈ ${est.toFixed(2)} $`}, prête dans 5 à 12 min sur Telegram + page MONTAGE).
Hook (1,6 s, sur le moment le plus fort) : « ${plan.hook} »
Motion design fond noir : ${plan.lines.map(l => `« ${l.text} »`).join(' → ')}
Angle : ${brief.angle.name} · moment : ${brief.moment.label}${brief.push[0] ? ` · voiture poussée : ${brief.push[0].name} (${brief.push[0].why})` : ''}.
Scènes : ${scenes.map(sc => `${sc.cars.map(c => c.name).join(' + ')} — ${sc.cars.every(c => filmed.includes(c.name)) ? 'VRAIE vidéo filmée' : model === 'gratuit' ? 'vraie photo (pas encore filmée)' : `IA : ${sc.scene.slice(0, 50)}`}`).join(' | ')} → CTA « ${plan.cta} » → signature FIK.
Il recevra : la vidéo, la miniature, la légende + hashtags, le commentaire à épingler, les réponses types et un rappel au meilleur moment${prime ? ` (${prime.label})` : ''}.
Dis-lui tout ça simplement, sans détails techniques.`;
}

/** 📲 06/11 « Je partager la pub TikTok » : le cerveau a refait un clip Runway de la CLS et donné un lien .jpeg comme « vidéo »,
 *  alors que la pub « Le Grand Retour FIK » était prête depuis 13h45. → On renvoie la DERNIÈRE pub terminée, telle quelle :
 *  vidéo + légende prête à coller (avec « numéro en bio » et le numéro FIK). Rien n'est régénéré, rien n'est payé. */
export async function resendLatestPub(maxAgeH = 72): Promise<string | null> {
  const { listStudioJobs } = await import('./video-studio.js');
  const { jobs } = await listStudioJobs();
  const since = Date.now() - maxAgeH * 3600_000;
  const job = jobs.filter(j => j.status === 'done' && j.url && (j.planId === 'pub' || /\/studio\/pub-/.test(j.url)) && Date.parse(j.createdAt) >= since)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  if (!job) return null;
  const base = (job.caption ?? '').trim();
  const bio = /\bbio\b/i.test(base) ? '' : '\n\n📲 Notre numéro est en bio.';
  const caption = `${base}${bio}`.trim();
  const at = new Date(job.updatedAt).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
  await queueTelegramMessage(`🎬 Ta pub TikTok « ${job.title} » (prête à ${at}) — à partager telle quelle`, undefined, 'kouider', { url: job.url!, name: 'pub-tiktok-fik.mp4' });
  await queueTelegramMessage(['✍️ Légende à copier-coller :', '', caption, '', `📞 Numéro FIK à mettre en bio : ${waShow()} (WhatsApp)`].join('\n'));
  return `📲 Je te renvoie ta dernière pub TikTok « ${job.title} » (prête à ${at}) + la légende à coller, juste ici sur Telegram.\n` +
    `TikTok → + → Importer → choisis la vidéo → colle la légende → Publier. Numéro en bio : ${waShow()}.`;
}

/** 📲 06/11 « Je partager la pub TikTok » voulait dire « J'AI partagé la pub » (info, pas une demande) → on note la pub comme
 *  publiée (kv pub:posted, 30 j) et on le félicite ; rien n'est renvoyé ni recréé. */
export async function markPubPosted(): Promise<string> {
  const { listStudioJobs } = await import('./video-studio.js');
  const { kvGet, kvSet } = await import('../integrations/app-store.js');
  const { jobs } = await listStudioJobs().catch(() => ({ jobs: [] as Awaited<ReturnType<typeof listStudioJobs>>['jobs'] }));
  const since = Date.now() - 72 * 3600_000;
  const job = jobs.filter(j => j.status === 'done' && j.url && (j.planId === 'pub' || /\/studio\/pub-/.test(j.url)) && Date.parse(j.createdAt) >= since)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  const list = JSON.parse((await kvGet('pub:posted').catch(() => null)) ?? '[]') as Array<{ id?: string; title?: string; at: string }>;
  // 06/11 : chaque « j'ai partagé une pub » = une NOUVELLE pub publiée. Si la dernière pub du studio est déjà notée,
  // c'est une autre pub (son propre montage) → nouvelle entrée sans titre ; seul un doublon de moins de 10 min est ignoré.
  const already = !!job && list.some(x => x.id === job.id);
  const dup = list[0] && Date.now() - Date.parse(list[0].at) < 10 * 60_000;
  const entry = already ? { at: new Date().toISOString() } : { id: job?.id, title: job?.title, at: new Date().toISOString() };
  if (!dup) list.unshift(entry);
  await kvSet('pub:posted', JSON.stringify(list.slice(0, 100)), 365 * 86_400).catch(() => {});   // 01/12 : gardé 1 an (anti-doublon)
  const name = job && !already ? ` « ${job.title} »` : '';
  return `🔥 Bien joué ! C'est noté : ta pub${name} est en ligne sur TikTok.\n` +
    `👉 La 1re heure compte le plus : réponds vite aux commentaires et épingle celui avec le numéro (${waShow()}).\n` +
    `Demain envoie-moi une capture des vues, je te dirai ce qui marche.`;
}

/** Pubs déjà publiées par Kouider (ses « j'ai partagé la pub ») — pour le contexte du cerveau. */
export async function postedPubIds(): Promise<Array<{ id?: string; title?: string; at: string }>> {
  const { kvGet } = await import('../integrations/app-store.js');
  return JSON.parse((await kvGet('pub:posted').catch(() => null)) ?? '[]');
}

/** 06/11 : 12h12 « tu veux que je lance la pub ? » alors que 2 tournaient déjà, 14h25 « je t'envoie dès qu'elle est prête »
 *  alors qu'elle était arrivée à 13h55 → le cerveau voit l'état réel des pubs des 12 dernières heures (1 lecture si aucune). */
export async function pubStatusContext(): Promise<string> {
  const h = await pubHistory().catch(() => []);
  const RULE = `📲 PUBS : Kouider publie ses pubs UNIQUEMENT sur TikTok. Ne lui propose JAMAIS de partager/republier une pub sur WhatsApp (statut, groupes, contacts), Instagram ou Facebook, ni de reposter une pub déjà publiée. (WhatsApp = seulement le contact clients pour réserver.)
🎬 30/11 : « crée/fais une pub » = video_studio pub_mg (pub animée style « Tout Oran », voix naturelle) ; « propose-moi des pubs / des idées » = pub_ideas ; « fais la 2 » après les idées = pub_mg concept 2 ; « je t'envoie ma pub » (sa vidéo, sa musique) = pub_mine_wait ; « pas de pub aujourd'hui » = pub_skip. L'ancienne pub vidéo de voitures (pub_tiktok) seulement s'il parle de ses vraies vidéos de voitures.${await import('../integrations/app-store.js').then(async m => (await m.kvGet('pub:await_mine').catch(() => null)) ? '\n⏳ Dzaryx ATTEND sa pub : la prochaine vidéo qu\'il envoie sera prise comme sa pub (rien à faire).' : '').catch(() => '')}`;
  const postedAll = await postedPubIds().catch(() => []);
  const recentPosted = postedAll.filter(x => Date.now() - Date.parse(x.at) < 72 * 3600_000);
  const postedLine = recentPosted.length ? `\n📢 Pubs publiées sur TikTok ces 3 derniers jours : ${recentPosted.map(x => `${x.title ? `« ${x.title} » ` : ''}le ${new Date(x.at).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`).join(' · ')} → ne lui pousse pas une autre pub à publier (sauf s'il la demande).` : '';
  // 01/12 : « combien de pubs, quand elles vont être partagées » → la vraie liste programmée, toujours dans le contexte
  const plannedTxt = await plannedPubsText().catch(() => '');
  const news = await import('./nouveautes.js').then(async m => m.newsText(await m.recentNews())).catch(() => '');
  const plannedLine = plannedTxt ? `\n${plannedTxt}\n(heure d'Oran ; Dzaryx les publie tout seul sur TikTok. Pour « combien / quand », recopie cette liste, rien d'autre.)` : '\n📅 Aucune pub programmée pour le moment.';
  if (!h[0] || Date.now() - Date.parse(h[0].at) > 12 * 3600_000) return RULE + (news ? `\n🆕 ${news}` : '') + postedLine + plannedLine;
  const { getStudioJob } = await import('./video-studio.js');
  const { kvGet } = await import('../integrations/app-store.js');
  const ids = (JSON.parse((await kvGet('studio:jobs').catch(() => null)) ?? '[]') as string[]).slice(0, 6);
  const since = Date.now() - 12 * 3600_000;
  const fmt = (d: string) => new Date(d).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
  const jobs = (await Promise.all(ids.map(id => getStudioJob(id).catch(() => null))))
    .filter((j): j is NonNullable<typeof j> => !!j && j.planId === 'pub' && Date.parse(j.createdAt) >= since);
  if (!jobs.length) return RULE + (news ? `\n🆕 ${news}` : '') + postedLine + plannedLine;
  const posted = postedAll;
  const lines = jobs.map(j => {
    const p = posted.find(x => x.id === j.id);
    if (p) return `• « ${j.title} » : PUBLIÉE sur TikTok par Kouider à ${fmt(p.at)} (ne la lui renvoie pas, ne propose pas de la poster)`;
    const stale = j.status !== 'done' && j.status !== 'error' && Date.now() - Date.parse(j.updatedAt) > 45 * 60_000;
    const st = j.status === 'done' ? `PRÊTE et DÉJÀ ENVOYÉE sur Telegram à ${fmt(j.updatedAt)}`
      : j.status === 'error' ? `échouée (${(j.error ?? '').slice(0, 60)})`
      : stale ? 'bloquée (rendu interrompu, ne compte pas dessus)' : `en cours (${j.step})`;
    return `• « ${j.title} » lancée à ${fmt(j.createdAt)} : ${st}`;
  });
  return `🎬 PUBS TIKTOK DES 12 DERNIÈRES HEURES (état réel) :\n${lines.join('\n')}\n→ Ne propose PAS d'en lancer une nouvelle si une est prête ou en cours (sauf s'il le demande). « J'ai partagé / je partager / j'ai posté la pub » = INFO (il l'a publiée) → félicite, ne renvoie rien. « Renvoie / envoie-moi / partage-moi la pub » = outil publish_to_socials (renvoie la dernière pub prête), JAMAIS create_marketing_video ni animate_car_photo. « Publie-la sur TikTok / mets-la en ligne / poste-la toi-même » = video_studio action publish_tiktok (Dzaryx la publie LUI-MÊME sur le TikTok FIK ; at = ISO pour plus tard ; jamais sans qu'il le demande).\n${RULE}${news ? `\n🆕 ${news}` : ''}${postedLine}`;
}

// ─── 24/11 : « quand il crée une vidéo pub, j'ai le choix entre valider et la partager sur TikTok, ou pas » ───
// À la livraison : boutons [Publier maintenant] [Publier à <meilleur créneau>] [Ne pas publier]. Rien ne part sans son choix.
// Publication = cloudpc/tiktok_web.py (compte fik_conciergerie connecté dans le Chrome du PC cloud) : import + légende + Publier.

// tries / since : publication en cours ou à retenter (27/12), since = 1er essai
export interface PubSlot { jobId: string; at: string; mode: 'remind' | 'publish'; title: string; tries?: number; since?: string; safe?: boolean }
const SLOTS_KEY = 'pub:tiktok:slots';

/** Lecture stricte : si la base ne répond pas → erreur, jamais « liste vide » (sinon l'écriture suivante effacerait tout le programme). */
async function readSlots(): Promise<PubSlot[]> {
  const { kvGetStrict } = await import('../integrations/app-store.js');
  return JSON.parse((await kvGetStrict(SLOTS_KEY)) || '[]') as PubSlot[];
}
export async function pubSlots(): Promise<PubSlot[]> { return readSlots().catch(() => []); }
let slotRun: Promise<unknown> = Promise.resolve();
/** Une modification du programme à la fois (app + Telegram + horloge en même temps = rien de perdu). */
export function editSlots(fn: (l: PubSlot[]) => PubSlot[] | Promise<PubSlot[]>): Promise<void> {
  const run = slotRun.then(async () => {
    const { kvSet } = await import('../integrations/app-store.js');
    await kvSet(SLOTS_KEY, JSON.stringify((await fn(await readSlots())).slice(-90)), 150 * 86_400);
  });
  slotRun = run.catch(() => {});
  return run.then(() => { void syncPubAgenda().catch(e => console.warn('[pub] agenda :', e instanceof Error ? e.message : e)); });
}

/**
 * 01/12 Kouider : « il doit les rajouter dans l'agenda aussi ». Chaque pub PROGRAMMÉE (mode publish, à venir) = un créneau
 * « 🎬 Pub TikTok — titre » de 15 min dans l'agenda FIK (libre : pas de trajet, ne bloque rien). Déplacée → créneau déplacé ;
 * annulée → retiré ; publiée → le créneau passé reste (historique).
 */
const AGENDA_PRE = '🎬 Pub TikTok — ';
let agendaRun: Promise<unknown> = Promise.resolve();
/** 27/12 : on compare avec le VRAI agenda (plus avec une liste gardée à côté) → un créneau déplacé ou en double finit toujours par partir. */
export function syncPubAgenda(): Promise<string> {
  const run = agendaRun.then(async () => {
    const { createAgendaEvent, deleteAgendaEvent, findAgendaEvents } = await import('../integrations/google-calendar.js');
    const now = Date.now();
    const evs = await findAgendaEvents('Pub TikTok', new Date(now).toISOString(), new Date(now + 120 * 86_400_000).toISOString());
    if (!evs) return 'agenda illisible, rien changé';
    const want = new Map((await readSlots()).filter(x => x.mode === 'publish' && !x.tries && Date.parse(x.at) > now).map(x => [`${Date.parse(x.at)}|${AGENDA_PRE}${x.title}`, x]));
    let added = 0, removed = 0;
    for (const e of evs) {
      if (!e.summary?.startsWith(AGENDA_PRE) || !e.start?.dateTime || !e.id || Date.parse(e.start.dateTime) <= now) continue;
      if (want.delete(`${Date.parse(e.start.dateTime)}|${e.summary}`)) continue;   // bien placé
      if (await deleteAgendaEvent(e.id).catch(() => false)) removed++;
    }
    const loc = (ms: number) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Brussels' }).replace(' ', 'T');
    for (const x of want.values()) {
      const t = Date.parse(x.at), hh = new Date(t).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
      if (await createAgendaEvent(`${AGENDA_PRE}${x.title}`, loc(t), loc(t + 15 * 60_000),
        `Dzaryx publie cette pub tout seul sur TikTok à ${hh}. Rien à faire.\nChanger la date : app › MONTAGE › Ma pub › Calendrier.`,
        false, undefined, { transparent: true, timeZone: 'Europe/Brussels' }).catch(() => null)) added++;
    }
    return `${added} ajoutée(s), ${removed} retirée(s)`;
  });
  agendaRun = run.catch(() => {});
  return run;
}

/** Pub prête → choix sur Telegram + rappel au meilleur créneau (remplacé par la publication s'il choisit « plus tard »). */
export async function offerPubChoice(job: StudioJob, prime?: { at: Date; label: string }, video?: string, rep?: { id: string; title: string; at: string }): Promise<void> {
  const { createDecision } = await import('../integrations/conscience.js');
  const opts: Array<{ label: string; tool: string; input: Record<string, unknown> }> = [
    { label: '✅ Valider et publier sur TikTok maintenant', tool: 'video_studio', input: { action: 'publish_tiktok', job_id: job.id } },
  ];
  if (rep) { opts.length = 0; opts.push({ label: '✅ Elle remplace l\'ancienne, même date', tool: 'video_studio', input: { action: 'publish_tiktok', job_id: job.id, at: rep.at } }); }   // 02/01
  else if (prime && prime.at.getTime() - Date.now() > 20 * 60_000)
    opts.push({ label: `⏰ Valider et publier ${prime.label.replace(/\s*\(.*\)\s*$/, '')} (heure d'Oran)`, tool: 'video_studio', input: { action: 'publish_tiktok', job_id: job.id, at: prime.at.toISOString() } });
  // 30/11 Kouider : « il me propose pas le truc quand je vais rajouter une musique et lui renvoyer pour qu'il la publie au bon moment »
  opts.push({ label: '🎵 J\'ajoute ma musique et je te la renvoie', tool: 'video_studio', input: { action: 'pub_mine_wait', job_id: job.id } });
  opts.push({ label: '🔄 Fais-en une autre, autre style', tool: 'video_studio', input: { action: 'pub_mg' } });   // 27/12 : jamais un des 4 derniers styles
  opts.push({ label: '❌ Ne pas la publier', tool: 'video_studio', input: { action: 'publish_tiktok', job_id: job.id, decline: true } });
  if (prime && !rep) await editSlots(l => [...l.filter(s => s.jobId !== job.id), { jobId: job.id, at: prime.at.toISOString(), mode: 'remind', title: job.title }]);
  // 01/12 : « il m'envoie ça sans que je voie la vidéo » → la vidéo part AVEC les boutons (bot des notifs)
  if (rep) { await createDecision(`🎬 « ${job.title} » est prête : je l'ai refaite pour remplacer « ${rep.title} », prévue ${whenFr(rep.at)}. Tu la gardes ?`, opts, true, video); return; }
  await createDecision(`🎬 Ta pub « ${job.title} » est prête${video ? '' : ' (vidéo juste au-dessus, dans Dzaryx)'}. Tu la valides et je la publie sur ton TikTok ?`, opts, true, video);
}

/** 30/11 Kouider : « prévoir des pubs avec mes vidéos pour demain, jeudi, mercredi ou sur toute la semaine, il règle au mieux ».
 *  Jour demandé (demain, jeudi…) → meilleur créneau de CE jour ; sinon le 1er jour LIBRE (1 pub par jour max) au meilleur créneau.
 *  Un jour déjà pris par une autre pub programmée/rappelée est sauté. */
export async function planSlot(note = '', skipJob = '', slots?: PubSlot[]): Promise<{ at: Date; label: string; why: string; asked: boolean; clash: boolean }> {
  await loadLearnedSlots().catch(() => {});
  const all = bestPostSlots(new Date(), 40, 45, 400);   // 27/12 : 9 jours ne suffisaient pas pour 15 pubs → les dernières tombaient toutes le même soir
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  const taken = new Set((slots ?? await pubSlots()).filter(x => x.jobId !== skipJob && Date.parse(x.at) > Date.now()).map(x => day(new Date(x.at))));
  const n = note.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let want = '';
  const now = new Date();
  if (/\b(ce soir|aujourd'?hui)\b/.test(n)) want = day(now);
  else if (/\bapres[- ]demain\b/.test(n)) want = day(new Date(now.getTime() + 2 * 86_400_000));
  else if (/\bdemain\b/.test(n)) want = day(new Date(now.getTime() + 86_400_000));
  else {
    const i = DAYS.findIndex(d => new RegExp(`\\b${d}\\b`).test(n));
    if (i >= 0) { for (let k = 0; k < 8; k++) { const d = new Date(now.getTime() + k * 86_400_000); if (new Date(day(d) + 'T12:00:00Z').getUTCDay() === i && all.some(x => day(x.at) === day(d))) { want = day(d); break; } } }
  }
  const pick = (l: typeof all) => l.find(x => x.prime) ?? l[0];
  if (want) {
    const same = all.filter(x => day(x.at) === want);
    if (same.length) {
      const clash = taken.has(want);
      const s0 = pick(same)!;
      return { ...s0, asked: true, clash };
    }
  }
  const byDay = [...new Set(all.map(x => day(x.at)))];
  // 01/12 : sa 2e pub tombait jeudi, jour « repos » de Ta semaine TikTok (abonnés les moins là) → on saute les 2 jours de repos
  const rest = new Set<number>();   // jour de la semaine
  try {
    const tg = await import('./tiktok-growth.js');
    const g = await tg.getGrowth();
    if (g) for (const r of tg.weekPlan(g)) if (r.rest) rest.add(new Date(r.date + 'T12:00:00Z').getUTCDay());
  } catch { /* sans stats : tous les jours */ }
  const free = firstFreeDay(byDay, taken, rest);
  const s0 = pick(all.filter(x => day(x.at) === free))!;
  return { ...s0, asked: false, clash: taken.has(free) };
}

/** 1er jour sans pub, hors jours de repos. Tout est pris → le dernier jour, jamais ce soir. */
export function firstFreeDay(days: string[], taken: Set<string>, rest: Set<number>): string {
  const wd = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay();
  return days.find(d => !taken.has(d) && !rest.has(wd(d))) ?? days.find(d => !taken.has(d)) ?? days[days.length - 1]!;
}

/** Pubs déjà programmées (pour lui montrer sa semaine). */
export async function plannedPubsText(): Promise<string> {
  const l = (await pubSlots()).filter(x => Date.parse(x.at) > Date.now()).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!l.length) return '';
  return '📅 Tes pubs prévues :\n' + l.map(x => `• ${new Date(x.at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })} — « ${x.title} »${x.mode === 'remind' ? ' (en attente de ton choix)' : ''}`).join('\n');
}

/** 01/12 : pour l'app (MONTAGE › Ma pub) : pubs programmées + publiées ces 7 jours, avec vidéo et légende. */
export interface PubCalendar { planned: Array<{ id: string; at: string; title: string; mode: string; url?: string; caption?: string }>; posted: Array<{ id?: string; title?: string; at: string }>; ready: Array<{ id: string; title: string; url?: string; caption?: string; createdAt: string }>; best: Record<string, string> }
/** Meilleure heure de chaque jour (45 jours), pour le calendrier. */
async function bestByDay(): Promise<Record<string, string>> {
  await loadLearnedSlots().catch(() => {});
  const out: Record<string, string> = {};
  for (const s of bestPostSlots(new Date(), 15, 121, 900)) { const d = algDay(s.at.getTime()); if (!out[d] || s.prime) out[d] = s.at.toISOString(); }
  return out;
}
/** Vidéos prêtes, jamais publiées, pas programmées, pas refusées. */
async function readyPubs(slots: PubSlot[], posted: Array<{ id?: string }>): Promise<PubCalendar['ready']> {
  const { listStudioJobs } = await import('./video-studio.js');
  const no = new Set([...posted.map(p => p.id), ...slots.filter(s => s.mode === 'publish').map(s => s.jobId), ...(await pubRefusals()).map(r => r.id)]);
  const jobs = (await listStudioJobs()).jobs.filter(j => j.status === 'done' && j.url && (j.planId === 'pub' || /\/studio\/pub-/.test(j.url)) && !no.has(j.id));
  // Copie d'une vidéo déjà publiée ou programmée (il l'a envoyée deux fois) → pas proposée
  const { storedPrints, printSimilarity, SAME_VIDEO } = await import('./pub-print.js'), pr = await storedPrints(), used = [...no].map(id => id && pr[id]).filter((x): x is NonNullable<typeof x> & object => !!x && typeof x === 'object');
  return jobs.filter(j => !pr[j.id] || !used.some(u => printSimilarity(pr[j.id]!, u) >= SAME_VIDEO)).map(j => ({ id: j.id, title: j.title, url: j.url, caption: j.caption, createdAt: j.createdAt }));
}
export async function plannedPubsList(): Promise<PubCalendar> {
  const { getStudioJob } = await import('./video-studio.js');
  if ((await import('../auth/associate.js')).inAssociateContext() && !(await import('../auth/assoc-scope.js')).sectionOpen('tiktok')) {   // l'associé : seulement ses pubs à lui
    const { listStudioJobs } = await import('./video-studio.js'), mine = new Map((await listStudioJobs()).jobs.map(j => [j.id, j]));
    return { planned: (await pubSlots()).filter(x => mine.has(x.jobId) && Date.parse(x.at) > Date.now()).map(x => ({ id: x.jobId, at: x.at, title: x.title, mode: x.mode, url: mine.get(x.jobId)?.url })), posted: (await postedPubIds()).filter(p => p.id && mine.has(p.id)), ready: await readyPubs(await pubSlots(), await postedPubIds()), best: await bestByDay() };
  }
  const l = (await pubSlots()).filter(x => Date.parse(x.at) > Date.now()).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const planned = await Promise.all(l.map(async x => { const j = await getStudioJob(x.jobId).catch(() => null); return { id: x.jobId, at: x.at, title: x.title, mode: x.mode, url: j?.url, caption: j?.caption }; }));
  const all = await postedPubIds();
  const posted = all.filter(p => Date.now() - Date.parse(p.at) < 62 * 86_400_000).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { planned, posted, ready: await readyPubs(l, all), best: await bestByDay() };
}

/** 30/11 : retire les créneaux (rappel / publication programmée) d'une pub. */
export async function dropPubSlots(jobId: string): Promise<void> {
  await editSlots(l => l.filter(s => s.jobId !== jobId));
}

/** 30/11 : sa pub à lui (sa musique) prend la place des pubs de Dzaryx pas encore publiées (48 h) → leurs créneaux sont retirés. */
export async function replacePendingPubs(keepId: string, mine: string[] = []): Promise<string[]> {
  const { listStudioJobs } = await import('./video-studio.js');
  const posted = await postedPubIds();
  const old = (await listStudioJobs()).jobs.filter(j => j.id !== keepId && !mine.includes(j.id) && j.planId === 'pub' && j.status === 'done' && Date.now() - Date.parse(j.updatedAt) < 48 * 3600_000 && !posted.some(p => p.id === j.id));
  const all = await pubSlots();
  // 01/12 : une pub déjà PROGRAMMÉE (mode publish, ex. 20h30 ce soir) n'est jamais retirée par ses nouvelles pubs
  const hit = old.filter(j => !all.some(s => s.jobId === j.id && s.mode === 'publish') && (all.some(s => s.jobId === j.id) || Date.now() - Date.parse(j.updatedAt) < 24 * 3600_000));
  if (hit.length) await editSlots(l => l.filter(s => !hit.some(j => j.id === s.jobId)));
  return hit.map(j => j.title);
}

async function findPub(jobId?: string): Promise<StudioJob | null> {
  // 27/12 : la liste de MONTAGE garde 30 vidéos → une pub programmée loin en sortait et devenait « introuvable »
  if (jobId && !(await import('../auth/associate.js')).inAssociateContext()) { const j = await (await import('./video-studio.js')).getStudioJob(jobId); if (j?.status === 'done' && j.url) return j; }
  const { listStudioJobs } = await import('./video-studio.js');
  const { jobs } = await listStudioJobs();
  const pubs = jobs.filter(j => j.status === 'done' && j.url && (j.planId === 'pub' || /\/studio\/pub-/.test(j.url)))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return (jobId ? pubs.find(j => j.id === jobId) : pubs.find(j => Date.now() - Date.parse(j.updatedAt) < 7 * 86_400_000)) ?? null;
}

export interface PubRefusal { id: string; title: string; reason: string; at: string }
const REFUS_KEY = 'pub:refus';
export async function pubRefusals(): Promise<PubRefusal[]> {
  const { kvGet } = await import('../integrations/app-store.js');
  try { return JSON.parse((await kvGet(REFUS_KEY)) ?? '[]') as PubRefusal[]; } catch { return []; }
}
async function rememberRefusal(id: string, title: string, reason: string): Promise<void> {
  const { kvSet } = await import('../integrations/app-store.js');
  await kvSet(REFUS_KEY, JSON.stringify([{ id, title, reason, at: new Date().toISOString() }, ...(await pubRefusals()).filter(r => r.id !== id)].slice(0, 20)));
}
/** Pour le rédacteur : ce que Kouider a refusé (90 jours). */
export const refusalFact = (l: PubRefusal[], now = Date.now()): string => {
  const r = l.filter(x => now - Date.parse(x.at) < 90 * 86_400_000).slice(0, 8);
  return r.length ? `\nPUBS REFUSÉES PAR KOUIDER (ne refais pas ces erreurs) : ${r.map(x => `« ${x.title} » → ${x.reason}`).join(' ; ')}` : '';
};

/** video_studio action=publish_tiktok : job_id (sinon la dernière pub), at (ISO = plus tard), decline (= ne pas publier). */
export async function publishPubTool(input: Record<string, unknown>): Promise<string> {
  const job = await findPub(input['job_id'] ? String(input['job_id']) : undefined);
  if (!job) return '❌ Aucune pub prête à publier (7 derniers jours).';
  const unplan = () => editSlots(l => l.filter(s => s.jobId !== job.id));
  if (input['decline'] === true) {
    await unplan();
    const reason = String(input['reason'] ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (reason) {
      if (/pas maintenant|plus tard/i.test(reason)) return `👍 Compris, elle est bien mais pas maintenant. « ${job.title} » reste dans la page MONTAGE : dis « publie la pub sur TikTok » quand tu veux.`;
      await rememberRefusal(job.id, job.title, reason);
      return `👍 Noté : « ${reason} ». J'en tiens compte pour les prochaines pubs.`;
    }
    // 21/12 : pub refusée sans raison = la suivante refaisait la même erreur → une question à boutons, une seule fois par pub
    if (!(await pubRefusals()).some(r => r.id === job.id)) {
      const { createDecision } = await import('../integrations/conscience.js');
      const why = (label: string, r: string) => ({ label, tool: 'video_studio', input: { action: 'publish_tiktok', job_id: job.id, decline: true, reason: r } });
      await createDecision(`👍 Je ne publie pas « ${job.title} ». Qu'est-ce qui n'allait pas ? Je m'en sers pour la prochaine.`, [
        why('⏱️ Trop longue', 'trop longue'), why('🖼️ Les images ou les voitures', 'les images ou les voitures'),
        why('✍️ Le texte ou l\'idée', 'le texte ou l\'idée'), why('🕒 Elle est bien, mais pas maintenant', 'pas maintenant')]).catch(e => console.warn('[pub] question refus', e));
    }
    return `👍 Je ne publie pas « ${job.title} ». Elle reste dans la page MONTAGE si tu changes d'avis (« publie la pub sur TikTok »).`;
  }
  if ((await postedPubIds()).some(p => p.id === job.id)) { await unplan(); return `ℹ️ « ${job.title} » est déjà publiée sur TikTok.`; }
  const at = input['at'] ? Date.parse(String(input['at'])) : NaN;
  if (at && at - Date.now() > 5 * 60_000) {
    const rep = await (await import('./pub-film.js')).replaceOf(job.id).catch(() => null);   // 02/01 : l'ancienne laisse sa place
    if (rep && Math.abs(Date.parse(rep.at) - at) < 12 * 3600_000) await editSlots(l => l.filter(s => s.jobId !== rep.id));
    const { shared, moved } = await placePub(job, new Date(at).toISOString());
    if (shared) return `⚠️ Une autre pub est déjà prévue ce jour-là, et c'est 1 pub par jour. Choisis un autre jour.`;
    return `⏰ C'est validé : je publie « ${job.title} » sur ton TikTok ${whenFr(new Date(at).toISOString())}, et je te préviens quand c'est en ligne.${moved ? `\n🔁 1 pub par jour : « ${moved.title} » passe au ${whenFr(moved.at)}.` : ''}`;
  }
  await unplan();
  const since = new Date().toISOString(), msg = await publishJob(job);
  // Pas de réponse claire : l'horloge regarde dans 20 min si elle est en ligne (et ne reposte que si c'est sûr qu'elle n'y est pas)
  if (msg.includes("n'a pas confirmé")) await editSlots(l => [...l.filter(s => s.jobId !== job.id), { jobId: job.id, at: new Date(Date.now() + 20 * 60_000).toISOString(), mode: 'publish', title: job.title, tries: 1, since, safe: false }]);
  return msg;
}

const algDay = (t: string | number) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
/** Qui occupe déjà ce jour ? (pubs programmées seulement) */
export const dayTaken = (l: PubSlot[], jobId: string, at: string): PubSlot | undefined => l.find(s => s.jobId !== jobId && s.mode === 'publish' && Date.parse(s.at) > Date.now() && algDay(s.at) === algDay(at));
/** 27/12 « c'est 1 vidéo par jour » : la pub va au jour choisi ; celle qui y était prend l'ancienne place de l'autre, sinon le 1er jour libre. */
export function swapSlots(l: PubSlot[], me: PubSlot, freeAt: string): { list: PubSlot[]; moved?: { title: string; at: string } } {
  const old = l.find(s => s.jobId === me.jobId && s.mode === 'publish' && !s.tries && Date.parse(s.at) > Date.now()), other = dayTaken(l, me.jobId, me.at);
  const rest = l.filter(s => s.jobId !== me.jobId);
  if (!other) return { list: [...rest, me] };
  const at = old && algDay(old.at) !== algDay(me.at) ? old.at : freeAt;
  return { list: [...rest.map(s => s === other ? { ...s, at } : s), me], moved: { title: other.title, at } };
}
async function placePub(job: StudioJob, at: string): Promise<{ shared: boolean; moved?: { title: string; at: string } }> {
  const assoc = (await import('../auth/associate.js')).inAssociateContext();
  let shared = false, moved: { title: string; at: string } | undefined;
  await editSlots(async l => {
    const me: PubSlot = { jobId: job.id, at, mode: 'publish', title: job.title }, other = dayTaken(l, job.id, at);
    if (other && (assoc || other.tries)) { shared = true; return l; }   // l'associé ne déplace pas ses pubs ; publication en cours = on n'y touche pas
    const free = other ? (await planSlot('', other.jobId, [...l.filter(s => s.jobId !== job.id && s !== other), me])).at.toISOString() : at;
    const r = swapSlots(l, me, free); moved = r.moved; return r.list;
  });
  return { shared, moved };
}

/** Calendrier de l'app : place une pub à une date, ou la retire du programme (elle reste dans MONTAGE). */
export async function calendarPub(jobId: string, at: string | null): Promise<string> {
  const job = jobId ? await findPub(jobId) : null;
  if (!job || job.id !== jobId) throw new Error('Vidéo introuvable.');
  if ((await postedPubIds()).some(p => p.id === job.id)) throw new Error(`« ${job.title} » est déjà publiée sur TikTok.`);
  const cur = (await readSlots()).find(s => s.jobId === job.id);
  if (cur?.tries) throw new Error(`« ${job.title} » est en train d'être publiée.`);
  if (at === null) { await editSlots(l => l.filter(s => s.jobId !== job.id)); return `« ${job.title} » n'est plus programmée.`; }
  const t = Date.parse(at);
  if (!t || t < Date.now() + 10 * 60_000) throw new Error('Cette heure est déjà passée ou trop proche (10 min minimum).');
  if (t > Date.now() + 120 * 86_400_000) throw new Error('Choisis une date dans les 4 prochains mois.');
  if (cur?.mode !== 'publish') { const dup = await sameVideoAs(job, 'both'); if (dup) throw new Error(dupText(job.title, dup)); }   // nouvelle au programme : jamais deux fois la même
  return publishPubTool({ job_id: job.id, at: new Date(t).toISOString() });
}

async function publishJob(job: StudioJob): Promise<string> {
  // Double clic / bouton + Telegram en même temps : une seule publication à la fois par pub
  const { kvGet, kvSet } = await import('../integrations/app-store.js');
  const lock = `pub:publishing:${job.id}`;
  if (await kvGet(lock).catch(() => null)) return `⏳ « ${job.title} » est déjà en train d'être publiée sur TikTok.`;
  await kvSet(lock, '1', 10 * 60).catch(() => {});
  try { return await publishNow(job); } finally { await kvSet(lock, '', 1).catch(() => {}); }
}

/**
 * 01/12 Kouider : « il doit voir quelles pubs ont été partagées pour pas repartager les mêmes vidéos ».
 * Même vidéo (empreinte visuelle, même recompressée / autre musique) qu'une pub déjà publiée, ou déjà programmée.
 */
export async function sameVideoAs(job: { id: string; url?: string }, scope: 'posted' | 'planned' | 'both' = 'both', exclude = ''): Promise<{ kind: 'posted' | 'planned'; id: string; title: string; at: string } | null> {
  if (!job.url) return null;
  const { printOfJob, printSimilarity, SAME_VIDEO } = await import('./pub-print.js');
  const { getStudioJob } = await import('./video-studio.js');
  const mine = await printOfJob(job.id, job.url);
  if (!mine) return null;
  const cands: Array<{ kind: 'posted' | 'planned'; id: string; title: string; at: string }> = [];
  if (scope !== 'planned') for (const p of await postedPubIds()) if (p.id && p.id !== job.id) cands.push({ kind: 'posted', id: p.id, title: p.title ?? '', at: p.at });
  if (scope !== 'posted') for (const x of await pubSlots()) if (x.jobId !== job.id && x.mode === 'publish' && Date.parse(x.at) > Date.now()) cands.push({ kind: 'planned', id: x.jobId, title: x.title, at: x.at });
  for (const c of cands) {
    if (c.id === exclude) continue;   // sa version avec musique d'une pub de Dzaryx : c'est voulu
    const j = await getStudioJob(c.id).catch(() => null);
    const other = await printOfJob(c.id, j?.url);
    if (other && printSimilarity(mine, other) >= SAME_VIDEO) return c;
  }
  return null;
}
const whenFr = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export function dupText(title: string, d: { kind: 'posted' | 'planned'; title: string; at: string }): string {
  return d.kind === 'posted'
    ? `⛔ « ${title} » est la MÊME vidéo que « ${d.title} », déjà publiée sur TikTok le ${whenFr(d.at)}. Je ne la reprogramme pas (pas de doublon sur ton compte).`
    : `⛔ « ${title} » est la MÊME vidéo que « ${d.title} », déjà programmée ${whenFr(d.at)}. Je ne la programme pas une 2e fois.`;
}

const capKey = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '').slice(0, 45);
/** La légende est-elle celle d'une vidéo mise en ligne depuis `since` ? */
export function findOnTiktok<T extends { desc?: string; create_time?: number | string }>(videos: T[], caption: string, since: number): T | null {
  const k = capKey(caption); if (k.length < 12) return null;
  return videos.find(v => Number(v.create_time) * 1000 >= since - 5 * 60_000 && capKey(v.desc ?? '').startsWith(k)) ?? null;
}
/** true = en ligne (lu dans TikTok Studio), false = pas dans la liste, null = liste illisible. */
async function isOnline(caption: string, since: number): Promise<boolean | null> {
  const { cloudEmit } = await import('../actions/handlers/cloudpc-relay.js');
  const r = await cloudEmit<{ ok: boolean; videos?: Array<{ desc?: string; create_time?: number }> }>('cloud:tt', { action: 'recent' }, 90_000).catch(() => null);
  return r?.ok && r.videos?.length ? !!findOnTiktok(r.videos, caption, since) : null;
}
async function notePosted(job: StudioJob): Promise<void> {
  const { kvGetStrict, kvSet } = await import('../integrations/app-store.js');
  const list = JSON.parse((await kvGetStrict('pub:posted')) ?? '[]') as Array<{ id?: string; title?: string; at: string }>;
  if (list.some(p => p.id === job.id)) return;
  list.unshift({ id: job.id, title: job.title, at: new Date().toISOString() });
  await kvSet('pub:posted', JSON.stringify(list.slice(0, 100)), 365 * 86_400);   // 1 an : sert aussi à ne jamais reposter la même vidéo
}
/** 28/12 : TikTok refuse le 6e hashtag → on garde les 5 premiers. */
export const fiveTags = (t: string): string => { let n = 0; return t.replace(/[ \t]*#[\p{L}\p{N}_]+/gu, m => (++n > 5 ? '' : m)).trim(); };
export const pubCaption = (job: Pick<StudioJob, 'caption'>): string => { const base = fiveTags(job.caption ?? ''); return `${base}${/\bbio\b/i.test(base) ? '' : '\n\n📲 Notre numéro est en bio.'}`.trim(); };
/** Échec passager = « ❌ » : on peut retenter. ⛔ (doublon) et ⚠️ (promesse fausse) sont définitifs. */
export const canRetry = (msg: string): boolean => /^(❌|⏳)/.test(msg) && !/^❌ Pub « .* » introuvable|vidéo introuvable \((404|400|410)\)/.test(msg);   // 28/12 : « page d'import introuvable » était prise pour une vidéo perdue → pub abandonnée
export const MAX_TRIES = 6;
const UNSURE = '⏳';
/** Pannes qui arrivent AVANT le clic sur « Publier » (cloudpc/tiktok_web.py) : la pub n'est sûrement pas partie. */
export const SURE_FAIL = /PC cloud non connecté|vidéo introuvable|TikTok déconnecté|page d'import|l'import de la vidéo|la légende ne s'est pas/;

async function publishNow(job: StudioJob): Promise<string> {
  // 01/12 : dernier contrôle avant de poster — jamais deux fois la même vidéo sur le compte
  const dup = await sameVideoAs(job, 'posted').catch(() => null);
  if (dup) { await dropPubSlots(job.id).catch(() => {}); return dupText(job.title, dup); }
  // 21/12 : conditions changées depuis la fabrication → une vidéo ne se corrige pas, on ne publie pas une promesse fausse
  //         02/01 : légende seule dépassée → corrigée ; le texte écrit DANS la vidéo est relu aussi
  const { currentCond } = await import('./pub-cond.js'), { adText, reviewAd } = await import('./nouveautes.js'), { ruleText } = await import('../integrations/rental-rules.js');
  const rev = reviewAd({ title: job.title, ...(job.caption ? { caption: job.caption } : {}), said: await adText(job.id) }, await currentCond(), ruleText);
  if (rev.state === 'false') return `⚠️ Je n'ai pas publié « ${job.title} » : elle dit ${rev.why.join(', ')}, et ce n'est plus vrai depuis que tu as changé tes conditions. Dis « crée une pub » et j'en fais une avec les nouvelles.`;
  if (rev.state === 'caption') { job = { ...job, caption: rev.caption }; await (await import('./video-studio.js')).saveCaption(job.id, rev.caption).catch(() => {}); }
  const { cloudEmit, isCloudPcOnline } = await import('../actions/handlers/cloudpc-relay.js');
  // Déjà sur le compte avec cette légende (postée à la main, réponse perdue…) ? Sauf si c'est une autre pub à nous qui a la même légende.
  const twin = async () => { const { getStudioJob } = await import('./video-studio.js'); for (const p of await postedPubIds()) if (p.id && p.id !== job.id && Date.parse(p.at) > Date.parse(job.createdAt)) { const j = await getStudioJob(p.id); if (j && capKey(pubCaption(j)) === capKey(pubCaption(job))) return true; } return false; };
  if (isCloudPcOnline() && !await twin() && await isOnline(pubCaption(job), Date.parse(job.createdAt))) { await notePosted(job); return `ℹ️ « ${job.title} » est déjà sur ton TikTok : je ne la publie pas une 2e fois.`; }
  if (!isCloudPcOnline()) return '❌ Le PC cloud ne répond pas : je n\'ai pas pu publier. Réessaie dans un moment (« publie la pub sur TikTok »).';
  const caption = pubCaption(job), started = Date.now();
  const r = await cloudEmit<{ ok: boolean; error?: string; shot?: string }>('cloud:tt', { action: 'publish', url: job.url, caption }, 480_000)
    .catch(e => ({ ok: false, error: e instanceof Error ? e.message : String(e) } as { ok: boolean; error?: string; shot?: string }));
  // 27/12 : TikTok répond parfois trop tard alors que la pub EST partie → on regarde la vraie liste avant de dire « pas publiée » (sinon doublon)
  const online = r.ok || !/PC cloud non connecté/.test(r.error ?? '') ? await isOnline(caption, started) : false;
  if (!r.ok && !online) {
    // Rien ne prouve qu'elle n'est PAS partie → on ne reposte jamais dans le doute
    if (online === null && !SURE_FAIL.test(r.error ?? '')) return `${UNSURE} TikTok n'a pas confirmé la publication de « ${job.title} ». Je vérifie avant de recommencer, pour ne jamais la mettre deux fois.`;
    if (r.shot) await queueTelegramMessage(`📸 Écran TikTok au moment du blocage (pub « ${job.title} »)`, r.shot).catch(() => {});
    return `❌ Pas publiée sur TikTok : ${r.error ?? 'erreur'}. La vidéo est toujours dans Telegram si tu veux la poster toi-même.`;
  }
  await notePosted(job).catch(e => console.error('[pub] publiée mais pas notée :', e));
  return `✅ « ${job.title} » est publiée sur ton TikTok, avec la légende.${online ? ' Vérifié : elle est bien dans tes publications.' : ' Je ne la vois pas encore dans tes publications : TikTok peut mettre quelques minutes à la traiter.'}\n👉 La 1re heure compte : réponds vite aux commentaires (ils arrivent aussi dans DEMANDES) et épingle le commentaire prévu dans le pack.`;
}

/** Job toutes les 10 min : publication programmée arrivée → publier ; simple rappel → le prévenir s'il n'a ni publié ni refusé. */
export async function jobPubSlots(): Promise<void> {
  // 01/12 : pubs déjà programmées avant l'ajout à l'agenda (ex. 20h30 ce soir) → mises dans l'agenda au 1er passage
  const { kvGet } = await import('../integrations/app-store.js');
  const today0 = algDay(Date.now());   // 27/12 : une fois par jour, l'agenda est remis d'accord avec le programme
  if ((await kvGet('pub:agenda:day').catch(() => today0)) !== today0) {
    await (await import('../integrations/app-store.js')).kvSet('pub:agenda:day', today0, 2 * 86_400);
    console.log(`[pub] agenda : ${await syncPubAgenda().catch(e => String(e))}`);
  }
  // 01/12 (une fois) : ses pubs programmées sur un jour « repos » (ex. jeudi 3) → replacées sur le prochain bon jour libre
  if (!(await kvGet('pub:replan:rest-2026-12-01').catch(() => '1'))) {
    const { kvSet } = await import('../integrations/app-store.js');
    await kvSet('pub:replan:rest-2026-12-01', '1', 30 * 86_400);
    try {
      const tg = await import('./tiktok-growth.js');
      const g = await tg.getGrowth();
      const rest = new Set(g ? tg.weekPlan(g).filter(r => r.rest).map(r => r.date) : []);
      const dayA = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
      const today = dayA(new Date().toISOString());
      for (const x of (await pubSlots()).filter(x => x.mode === 'publish' && Date.parse(x.at) > Date.now() && rest.has(dayA(x.at)) && dayA(x.at) !== today)) {
        const slot = await planSlot('', x.jobId);
        if (dayA(slot.at.toISOString()) !== dayA(x.at)) {
          await publishPubTool({ job_id: x.jobId, at: slot.at.toISOString() });
          console.log(`[pub] « ${x.title} » déplacée du jour repos ${dayA(x.at)} → ${slot.label}`);
          await queueTelegramMessage(`📅 J'ai déplacé ta pub « ${x.title} » : le ${new Date(x.at).toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long' })} est un jour calme pour tes abonnés. Elle part ${slot.label} (${slot.why}). L'agenda suit.`).catch(() => {});
        }
      }
    } catch (e) { console.warn('[pub] replan :', e instanceof Error ? e.message : e); }
  }
  // 01/12 : empreintes des pubs publiées / programmées calculées à l'avance (2 par passage), pour un contrôle de doublon instantané
  try {
    const { storedPrints, printOfJob } = await import('./pub-print.js');
    const { getStudioJob } = await import('./video-studio.js');
    const have = await storedPrints();
    const ids = [...(await postedPubIds()).map(p => p.id ?? ''), ...(await pubSlots()).map(x => x.jobId)].filter(id => id && !have[id]);
    for (const id of [...new Set(ids)].slice(0, 2)) await printOfJob(id, (await getStudioJob(id).catch(() => null))?.url);
  } catch { /* facultatif */ }
  const all = await pubSlots();
  const due = all.filter(s => Date.parse(s.at) <= Date.now()).sort((a, b) => a.at.localeCompare(b.at));
  if (!due.length) return;
  await editSlots(l => l.filter(s => s.mode === 'publish' || Date.parse(s.at) > Date.now()));
  const drop = (id: string) => editSlots(l => l.filter(x => x.jobId !== id));
  const say = (t: string) => queueTelegramMessage(t, undefined, 'kouider', undefined, true, true).catch(() => {});   // son choix → passe le bouclier famille
  const later = async (s: PubSlot): Promise<string> => {   // → 1er jour libre
    let label = '';
    await editSlots(async l => { const rest = l.filter(x => x.jobId !== s.jobId), p = await planSlot('', s.jobId, rest); label = p.label; return [...rest, { jobId: s.jobId, at: p.at.toISOString(), mode: 'publish', title: s.title }]; });
    return label;
  };
  for (const s of due) {
    if (s.mode === 'publish') {
      const first = s.since ?? s.at, tries = s.tries ?? 0, posted = await postedPubIds();
      if (posted.some(p => p.id === s.jobId)) { await drop(s.jobId); continue; }
      // 1 vidéo par jour, quoi qu'il arrive : il y en a déjà eu une aujourd'hui → celle-ci attend le prochain jour libre
      if (!tries && posted.some(p => algDay(p.at) === algDay(Date.now()))) { await say(`📅 Une vidéo est déjà partie aujourd'hui (1 par jour). « ${s.title} » passe à ${await later(s)}.`); continue; }
      const job = await findPub(s.jobId);
      if (Date.now() - Date.parse(first) > 6 * 3600_000 || tries >= MAX_TRIES) {
        const on = job && tries ? await isOnline(pubCaption(job), Date.parse(first)) : false;
        if (on) { await notePosted(job!); await drop(s.jobId); await say(`✅ « ${s.title} » est bien en ligne sur ton TikTok.`); continue; }
        if (on === null && !s.safe) { await drop(s.jobId); await say(`⚠️ Je n'arrive pas à vérifier si « ${s.title} » est en ligne sur TikTok. Regarde ton compte : si elle n'y est pas, remets-la dans le calendrier (MONTAGE › Ma pub).`); continue; }
        await say(`📅 Je n'ai pas pu publier « ${s.title} » à l'heure prévue. Je l'ai remise ${await later(s)}.`); continue;
      }
      // Le créneau reste réservé 20 min plus tard pendant l'essai : un redémarrage du serveur ne perd plus la pub
      const next = (safe: boolean) => editSlots(l => l.map(x => x.jobId === s.jobId ? { ...x, at: new Date(Date.now() + 20 * 60_000).toISOString(), tries: tries + 1, since: first, safe } : x));
      if (tries && !s.safe) {   // essai précédent sans réponse claire : on regarde d'abord la vraie liste TikTok
        const on = job ? await isOnline(pubCaption(job), Date.parse(first)) : false;
        if (on) { await notePosted(job!); await drop(s.jobId); await say(`✅ « ${s.title} » est bien en ligne sur ton TikTok.`); continue; }
        if (on === null) { await next(false); continue; }
      }
      await next(false);
      const msg = job ? await publishJob(job) : `❌ Pub « ${s.title} » introuvable, pas publiée.`;
      if (!canRetry(msg)) { await drop(s.jobId); await say(msg); continue; }
      if (msg.startsWith('❌')) await next(true);   // panne claire : on peut réessayer sans risque de doublon
      if (!tries) await say(`${msg}${msg.startsWith('❌') ? '\n\n🔁 Je réessaie tout seul dans 20 minutes.' : ''}`);
    } else {
      if (Date.now() - Date.parse(s.at) > 6 * 3600_000 || (await postedPubIds()).some(p => p.id === s.jobId)) continue;
      await queueTelegramMessage(`📲 C'est le meilleur moment pour ta pub TikTok « ${s.title} ». Réponds « publie la pub sur TikTok » et je la mets en ligne, ou poste-la toi-même (vidéo + légende dans Telegram).`, undefined, 'kouider', undefined, true, true).catch(() => {});
    }
  }
}

// 26/11 Kouider (Telegram, 5 min après la pub « L'Arrivée sans Stress ») : « Partage-la au meilleur moment » → le cerveau a pris
// « la » pour le dernier message de la conversation (bilan calories) : la pub arrive par le bot des notifs, il ne la voit pas.
// Ses mots « publie / partage / poste … » + une pub prête depuis < 24 h et pas encore publiée → décidé ici par le code.
const PUB_VERB = /\b(partag|publi|post|balanc|mets?[- ]la|lance[- ]la)/i;
const PUB_OBJ = /\b(pub|vid[ée]o|tiktok)\b|[- ]l[àa](?=$|[\s,.!?])/i;
const NOT_PUB = /photo|bilan|lien|position|localisation|num[ée]ro|contact|document|pdf|fichier|facture|devis|story|statut/i;
const PUB_BEST = /meilleur|bon (moment|cr[ée]neau|horaire)|bonne heure|au bon moment|plus tard|quand (c'est|il faut)|cr[ée]neau|programm/i;
const PUB_NOW = /maintenant|tout de suite|direct|de suite|now/i;

// 28/11 Kouider : « pour les pubs TikTok, il doit me proposer de la partager à la bonne heure si je valide la vidéo ».
// Les boutons partent par le bot des notifs (autre chat) → dans le chat Dzaryx il répond avec ses mots : « je valide », « elle est bien »,
// « partage-la » = publiée AU MEILLEUR CRÉNEAU (jamais tout de suite sauf « maintenant »). Créneau passé → le prochain bon créneau.
const PUB_OK = /^(je (la )?valide|valid[ée]e?|valide[- ]la|c'?est valid[ée]|elle est (bien|top|parfaite|bonne|nickel|valid[ée]e)|top|parfait|nickel|j'?aime bien|ok (pour )?(la )?(pub|vid[ée]o))(?![a-zà-ÿ])/i;
export async function nextSlot(job: StudioJob): Promise<{ at: string; label: string }> {
  const saved = (await pubSlots()).find(x => x.jobId === job.id && Date.parse(x.at) - Date.now() > 5 * 60_000);
  const at = saved ? new Date(saved.at) : (bestPostSlots().find(x => x.prime) ?? bestPostSlots()[0])?.at;
  const d = at ?? new Date(Date.now() + 3600_000);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' }) === d.toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  const h = d.toLocaleTimeString('fr-FR', { timeZone: 'Africa/Algiers', hour: '2-digit', minute: '2-digit' });
  return { at: d.toISOString(), label: `${today ? 'aujourd\'hui' : d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers', weekday: 'long' })} à ${h} (heure d'Oran)` };
}
export async function handlePubPublishReply(message: string): Promise<{ reply: string } | null> {
  let m = message.trim(); m = stripCtx(m);
  if (m.length > 120) return null;
  const ok = PUB_OK.test(m);
  if (!ok && (!PUB_VERB.test(m) || !PUB_OBJ.test(m))) return null;
  if (/whats ?app|\bwa\b|instagram|facebook|snap/i.test(m) || NOT_PUB.test(m)) return null;      // pubs = TikTok seulement : on laisse le cerveau répondre
  if (/\b(pas|ne|non)\b.*\b(publi|partag|post|valid)/i.test(m)) return null;
  const job = await findPub();
  if (!job || Date.now() - Date.parse(job.updatedAt) > 24 * 3600_000) return null;
  if (ok && !PUB_OBJ.test(m)) {
    // « je valide » tout seul : seulement si la pub est le dernier sujet (< 3 h) et qu'aucun brouillon WhatsApp/TikTok n'attend un oui
    if (Date.now() - Date.parse(job.updatedAt) > 3 * 3600_000) return null;
    const { kvGet } = await import('../integrations/app-store.js');
    if ((await kvGet('wa:pending').catch(() => null))?.trim()) return null;
  }
  if ((await postedPubIds()).some(p => p.id === job.id)) return { reply: `ℹ️ « ${job.title} » est déjà publiée sur TikTok.` };
  if (PUB_NOW.test(m) && !PUB_BEST.test(m)) return { reply: await publishPubTool({ job_id: job.id }) };
  // 30/11 : « mets-la vendredi », « publie-la demain » → meilleur créneau de CE jour
  if (/\b(demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|ce soir)\b/i.test(m)) {
    const ps = await planSlot(m, job.id);
    await publishPubTool({ job_id: job.id, at: ps.at.toISOString() });
    return { reply: `📅 C'est noté : je publie « ${job.title} » sur ton TikTok ${ps.label} — ${ps.why}.${ps.clash ? '\n🔁 1 pub par jour : celle qui était prévue ce jour-là a changé de date.' : ''}\n\n${await plannedPubsText()}` };
  }
  const slot = await nextSlot(job);
  await publishPubTool({ job_id: job.id, at: slot.at });
  return { reply: `✅ Pub « ${job.title} » validée.\n⏰ Le meilleur moment pour la partager : ${slot.label} (quand tes followers sont le plus actifs). Je la publie moi-même sur ton TikTok à cette heure-là et je te préviens quand elle est en ligne.\nTu préfères tout de suite ? Dis « publie-la maintenant ». Tu changes d'avis ? « ne publie pas la pub ».` };
}
