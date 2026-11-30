/**
 * CŒUR HUMAIN (30/11/2026) — Kouider : « comme dans la vidéo : il parle à son IA devant quelqu'un, elle sait qu'il a RDV
 * avec lui, lui dit "passe-lui le bonjour", connaît déjà tout de cette personne ; et qu'elle ait des ressentis comme un humain.
 * Exemple : "annule la séance de demain car j'ai un rdv à l'ONE" → il doit savoir ce que c'est, me demander l'heure (écrit,
 * vocal, photo) et le noter dans l'agenda. »
 *
 * Tout passe par humanTurn() (orchestrateur, Kouider seulement) qui renvoie les consignes pour le cerveau, et par
 * jobCoeur() (toutes les 15 min) pour la veille et l'après des RDV perso. app_kv : coeur:with, coeur:rdv_wait, coeur:threads,
 * coeur:jokes, coeur:feel:<date>, coeur:after, coeur:autofiche:<date>.
 */
import { kvJson, kvPut, tg, ai, jsonOf, uid } from './ai-util.js';
import { localNow, localTs } from './morning-routine.js';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’]/g, "'");
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' });
/** Ce que Kouider a vraiment dit (sans les [contextes] ajoutés par Telegram / l'appel). */
export const ownWords = (raw: string) => { let s = raw; for (let i = 0; i < 4; i++) { const m = s.match(/^\s*\[[\s\S]*?\]\s*/); if (!m) break; s = s.slice(m[0].length); } return s.trim(); };

// ── 1. LEXIQUE : les endroits / organismes de sa vie (Belgique + Algérie) ────
interface Place { re: RegExp; name: string; what: string; bring?: string; who?: string; min: number }
export const LEXIQUE: Place[] = [
  { re: /\b(l['\s]?\s?one|l'one|l['\s]on[eé]|o\.n\.e\.?)\b|\bONE\b/i, name: 'ONE', what: "Office de la Naissance et de l'Enfance : consultation de suivi d'Ibrahim (poids, taille, vaccins, développement)", bring: "carnet de l'enfant (carnet ONE), carte d'identité, vignette de mutuelle d'Ibrahim, ses questions (sommeil, repas, mots)", who: 'Ibrahim', min: 45 },
  { re: /\bonem\b/i, name: 'ONEM', what: "Office national de l'emploi (chômage)", bring: "carte d'identité, convocation, documents demandés", min: 60 },
  { re: /\bcpas\b/i, name: 'CPAS', what: "Centre public d'action sociale", bring: "carte d'identité, documents demandés", min: 60 },
  { re: /\b(maison communale|la commune|administration communale|[àa] la commune)\b/i, name: 'commune', what: 'administration communale (carte d\'identité, passeport, documents, domicile)', bring: "carte d'identité, photo d'identité si nouvelle carte, moyen de paiement, convocation", min: 45 },
  { re: /\bmutuelle|mutualit[eé]\b/i, name: 'mutuelle', what: 'la mutuelle (remboursements, vignettes, attestations)', bring: "carte d'identité, attestations / factures à rentrer", min: 30 },
  { re: /\b(actiris|forem|vdab)\b/i, name: 'Actiris', what: "service de l'emploi", bring: "carte d'identité, CV, convocation", min: 60 },
  { re: /\bp[ée]diatre\b/i, name: 'pédiatre', what: "médecin d'Ibrahim", bring: "carnet de l'enfant, vignette mutuelle d'Ibrahim, ses questions", who: 'Ibrahim', min: 45 },
  { re: /\bcr[eè]che\b/i, name: 'crèche', what: "crèche d'Ibrahim", bring: "carnet de l'enfant, documents d'inscription", who: 'Ibrahim', min: 45 },
  { re: /\b(m[ée]decin|g[ée]n[ée]raliste|docteur|toubib)\b/i, name: 'médecin', what: 'consultation chez le médecin', bring: "carte d'identité, vignette mutuelle, ses questions notées", min: 30 },
  { re: /\bdentiste\b/i, name: 'dentiste', what: 'rendez-vous chez le dentiste', bring: "carte d'identité, vignette mutuelle", min: 45 },
  { re: /\bkin[ée]\b/i, name: 'kiné', what: 'séance de kiné', bring: 'prescription, tenue souple, vignette', min: 45 },
  { re: /\bophtal?m?o?\b|\bophtalmologue\b/i, name: 'ophtalmo', what: "rendez-vous chez l'ophtalmo", bring: "carte d'identité, lunettes actuelles, vignette", min: 45 },
  { re: /\b(prise de sang|laboratoire|labo)\b/i, name: 'prise de sang', what: 'prise de sang au labo', bring: "ordonnance, carte d'identité, vignette — à jeun si le médecin l'a demandé", min: 30 },
  { re: /\b(h[oô]pital|urgences|clinique)\b/i, name: 'hôpital', what: "rendez-vous à l'hôpital", bring: "carte d'identité, vignette mutuelle, courrier / ordonnance", min: 90 },
  { re: /\bconsulat\b/i, name: 'consulat', what: "consulat d'Algérie (passeport, carte consulaire, état civil)", bring: 'passeport, carte consulaire, photos d\'identité, copies, convocation', min: 90 },
  { re: /\bambassade\b/i, name: 'ambassade', what: "ambassade", bring: 'passeport, documents demandés, convocation', min: 90 },
  { re: /\b(spf finances|imp[oô]ts?|contributions)\b/i, name: 'impôts', what: 'rendez-vous impôts / SPF Finances', bring: "carte d'identité, fiches de paie, avertissement-extrait de rôle", min: 45 },
  { re: /\bbanque\b/i, name: 'banque', what: 'rendez-vous à la banque', bring: "carte d'identité, relevés si prêt / dossier", min: 45 },
  { re: /\bnotaire\b/i, name: 'notaire', what: 'rendez-vous chez le notaire', bring: "pièce d'identité, actes et documents du dossier", min: 60 },
  { re: /\b(contr[oô]le technique|garage|carrosserie|m[ée]cano)\b/i, name: 'garage', what: 'voiture au garage / contrôle technique', bring: "certificat d'immatriculation, carte verte d'assurance, ancien certificat de contrôle", min: 60 },
  { re: /\b(police|commissariat)\b/i, name: 'police', what: 'rendez-vous à la police', bring: "carte d'identité, documents / PV", min: 60 },
  { re: /\b(r[ée]union d'?[ée]cole|[ée]cole|instit)\b/i, name: 'école', what: "rendez-vous à l'école", bring: 'carnet / documents scolaires', min: 45 },
  { re: /\bapc\b|\bmairie\b/i, name: 'APC', what: "APC / mairie en Algérie (état civil : extrait de naissance 12S, résidence)", bring: "carte d'identité nationale, livret de famille", min: 60 },
  { re: /\bcnas\b|\bchifa\b/i, name: 'CNAS', what: 'CNAS (sécurité sociale algérienne, carte Chifa)', bring: "carte Chifa, carte d'identité, dossier", min: 60 },
  { re: /\bda[iï]ra\b/i, name: 'daïra', what: 'daïra (passeport / carte biométrique en Algérie)', bring: "carte d'identité, extrait de naissance 12S, photos, timbre fiscal", min: 90 },
  { re: /\bsonelgaz\b/i, name: 'Sonelgaz', what: 'Sonelgaz (électricité / gaz en Algérie)', bring: "facture, carte d'identité, contrat", min: 45 },
];
export const findPlace = (raw: string) => LEXIQUE.find(p => p.re.test(raw));

// ── 2. RDV : date, heure, quoi ───────────────────────────────────────────────
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
export function parseDay(raw: string, today = localNow().date, weekday = localNow().weekday): string | null {
  const s = norm(raw);
  if (/apres[- ]demain/.test(s)) return addDays(today, 2);
  if (/\bdemain\b/.test(s)) return addDays(today, 1);
  if (/aujourd'?hui|ce matin|cet apres|ce soir|tout a l'heure/.test(s)) return today;
  const dm = s.match(/\ble (\d{1,2})(?:er)?(?:\/(\d{1,2})| (janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre))?\b/);
  if (dm && (dm[2] || dm[3])) {
    const mo = dm[2] ? Number(dm[2]) : MONTHS.indexOf(dm[3]!) + 1;
    let y = Number(today.slice(0, 4));
    let d = `${y}-${String(mo).padStart(2, '0')}-${String(Number(dm[1])).padStart(2, '0')}`;
    if (d < today) { y++; d = `${y}${d.slice(4)}`; }
    return d;
  }
  for (const [i, n] of DAYS.entries()) if (new RegExp(`\\b${n}\\b`).test(s)) return addDays(today, ((i - weekday + 7) % 7) || 7);
  return null;
}
/** Heure dite (« à 10h », « 14h30 », « 9:15 », « midi ») → "HH:MM" ; jamais une durée (« 2h de route », « dans 3h », « 24h »). */
export function parseHour(raw: string): string | null {
  const s = norm(raw);
  if (/\bmidi\b/.test(s) && !/apres[- ]midi/.test(s)) return '12:00';
  for (const m of s.matchAll(/(^|[^\d])(\d{1,2})\s*(?:h|heures?|:)\s*(\d{2})?(?!\d)/g)) {
    const before = s.slice(Math.max(0, m.index! - 12), m.index! + m[1]!.length);
    if (/\b(dans|pendant|en|de|depuis|toutes les|duree)\s*$/.test(before)) continue;
    const after = s.slice(m.index! + m[0].length, m.index! + m[0].length + 12);
    if (/^\s*(de route|de trajet|de retard|de sport|de vol)/.test(after)) continue;
    const h = Number(m[2]), mi = Number(m[3] ?? 0);
    if (h < 6 || h > 22 || mi > 59) continue;
    return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  }
  return null;
}
const RDV_RE = /\b(rdv|rendez[- ]?vous|convocation|convoqu[ée]e?|consultation)\b/i;
/** « j'ai un rdv à l'ONE demain » → { what, place, date, hour } ; null si ce n'est pas un RDV à lui. */
export function parseRdv(raw: string): { what: string; place?: Place; date: string | null; hour: string | null } | null {
  const s = ownWords(raw);
  if (s.length > 500) return null;
  const place = findPlace(s);
  const isRdv = RDV_RE.test(s) || (!!place && /\b(je (dois|vais|serai)|j'ai|on (doit|va))\b/i.test(s) && !!parseDay(s));
  if (!isRdv) return null;
  // un RDV de client FIK (remise de voiture) n'est pas un RDV perso
  if (/\b(client|remise|livraison|r[ée]cup[ée]ration|location|voiture du client)\b/i.test(s) && !place) return null;
  let what = place?.name ?? '';
  if (!what) {
    const m = s.match(/\b(?:rdv|rendez[- ]?vous|convocation|consultation)\b\s*(?:m[ée]dical\s*)?(?:(?:[àa]\s+l['’]\s?|[àa]\s+la\s+|[àa]\s+|au\s+|aux\s+|chez\s+(?:le\s+|la\s+|l['’])?|avec\s+(?:le\s+|la\s+|l['’])?|pour\s+))?([^,.!?\n]{2,40})/i);
    what = (m?.[1] ?? '').split(/\s+(?:demain|apr[eè]s|aujourd|ce |cet |le \d|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|[àa] \d|vers|car|donc|alors|et |pour|mais|du coup)\b/i)[0]!.trim();
  }
  if (!what || what.length < 2) what = 'rendez-vous';
  return { what, place, date: parseDay(s), hour: parseHour(s) };
}

interface RdvWait { what: string; place?: string; date: string | null; at: number; who?: string }
const titleOf = (w: { what: string; place?: string }) => {
  const p = LEXIQUE.find(x => x.name === (w.place ?? w.what));
  return `📌 RDV ${p ? `${p.name}${p.who ? ` (${p.who})` : ''}` : /^[A-ZÀ-Ü][a-zà-ÿ'-]+( [A-ZÀ-Ü][a-zà-ÿ'-]+)?$/.test(w.what) ? `avec ${w.what}` : w.what}`;
};

/** Crée le RDV dans l'agenda (sans doublon). Renvoie la phrase pour Kouider. */
export async function createRdv(w: { what: string; place?: string; date: string; hour: string; address?: string; bring?: string }): Promise<string> {
  const p = LEXIQUE.find(x => x.name === (w.place ?? w.what));
  const { createAgendaEvent, listAgendaRange } = await import('./google-calendar.js');
  const start = localTs(w.date, w.hour);
  const dup = ((await listAgendaRange(new Date(start - 12 * 3600_000).toISOString(), new Date(start + 12 * 3600_000).toISOString()).catch(() => null)) ?? [])
    .find(e => { const t = norm(String((e as { summary?: string }).summary ?? '')); return t.includes(norm(p?.name ?? w.what).slice(0, 12)); });
  const title = titleOf(w);
  if (dup) return `ℹ️ « ${(dup as { summary?: string }).summary} » est déjà dans ton agenda ce jour-là, je ne le double pas.`;
  const iso = (ts: number) => new Date(ts).toLocaleString('sv-SE', { timeZone: 'Europe/Brussels' }).replace(' ', 'T');
  const bring = w.bring || p?.bring;
  const desc = [p ? `C'est quoi : ${p.what}.` : '', bring ? `À prendre : ${bring}.` : '', 'Noté par Dzaryx.'].filter(Boolean).join('\n');
  const id = await createAgendaEvent(title, iso(start), iso(start + (p?.min ?? 60) * 60_000), desc, false, w.address || undefined).catch(() => null);
  if (!id) return `❌ Je n'ai pas réussi à écrire « ${title} » dans l'agenda (agenda injoignable) — redis-le-moi tout à l'heure.`;
  await kvPut('coeur:rdv_wait', null);
  return `📅 C'est dans l'agenda : ${title} — ${fmtDay(w.date)} à ${w.hour.replace(':', 'h')}${w.address ? ` (${w.address})` : ''}.${bring ? ` La veille au soir je te rappelle de prendre : ${bring}.` : ''}`;
}

const askHour = (w: { what: string; place?: string; date: string | null }) => {
  const p = LEXIQUE.find(x => x.name === (w.place ?? w.what));
  return `${p ? `${p.name}${p.who ? ` pour ${p.who}` : ''} — ` : ''}c'est à quelle heure${w.date ? '' : ' et quel jour'} ? Écris-le, dis-le en vocal ou envoie-moi la convocation en photo : je le mets dans l'agenda${p?.bring ? ' avec ce qu\'il faut prendre' : ''}.`;
};

/** Séance annulée « car j'ai un rdv à l'ONE » (réponse faite par le code) → le RDV n'est plus ignoré. */
export async function rdvFromCancel(raw: string, date: string): Promise<string> {
  const r = parseRdv(raw);
  if (!r) return '';
  const d = r.date ?? date;
  if (r.hour) return createRdv({ what: r.what, place: r.place?.name, date: d, hour: r.hour }).catch(() => '');
  await kvPut('coeur:rdv_wait', { what: r.what, place: r.place?.name, date: d, at: Date.now() } satisfies RdvWait, 24 * 3600);
  const label = r.place ? `${/^[AEIOUÉ]/i.test(r.place.name) ? `à l'${r.place.name}` : `— ${r.place.name}`}${r.place.who ? ` (pour ${r.place.who})` : ''}` : `« ${r.what} »`;
  return `\n\n📌 Ton RDV ${label} : ${askHour({ what: r.what, date: d })}`;
}

// ── 3. AVEC QUI IL EST (« il est devant moi », « je suis avec Karim ») ───────
interface With { name: string; since: number; source: 'dit' | 'agenda' }
const REL = '(?:ma femme|mon fils|ma m[èe]re|mon p[èe]re|mon fr[èe]re|ma s[œo]e?ur|mes parents|ma belle-m[èe]re|mon beau-fr[èe]re|mon cousin|ma cousine|mon oncle|ma tante|mon pote|un ami|un client|le garagiste|houari|karim|ibrahim)';
const NAME = "([A-ZÀ-Ü][a-zà-ÿ'-]{2,}(?:\\s+[A-ZÀ-Ü][a-zà-ÿ'-]{2,})?)";
const STOP = new Set(['je', 'il', 'elle', 'on', 'dzaryx', 'oui', 'non', 'ok', 'demain', 'aujourd', 'moi', 'toi', 'lui', 'la', 'le', 'les', 'fik', 'oran', 'alger', 'bruxelles', 'salut', 'merci', 'bonjour', 'bonsoir', 'ca', 'cette', 'mon', 'ma', 'mes', 'son', 'sa', 'chez', 'avec', 'devant', 'quand', 'dis', 'passe']);
export function parseWith(raw: string): { name: string | null; pronoun: boolean } | 'end' | null {
  const s = ownWords(raw);
  if (/\b(il|elle|ils|elles) (est|sont|vient|viennent) (de )?(parti|partie|partis|sortir|sorti)\b|\bil est parti\b|\bje suis (de nouveau |à nouveau )?(seul|tout seul|toute seule)\b|\bon a fini (le|notre) (rdv|rendez-vous|rendez vous)\b/i.test(s)) return 'end';
  if (/\b(il|elle|ils|elles)\s+(?:est|sont)\s+(?:devant|avec|[àa] c[ôo]t[ée] de|en face de|chez)\s+moi\b|\b(il|elle) est (?:l[àa]|arriv[ée]e?)\b/i.test(s)) {
    const n = s.match(new RegExp(`\\b${NAME}\\s+(?:est|sont)\\s+(?:devant|avec|l[àa]|arriv)`));
    return { name: n?.[1] && !STOP.has(norm(n[1])) ? n[1] : null, pronoun: true };
  }
  const m = s.match(new RegExp(`\\bje suis (?:avec|en face de|en rdv avec|en rendez-vous avec)\\s+(${REL}|${NAME.slice(1, -1)})`, 'i'))
    ?? s.match(new RegExp(`\\b(${REL}|${NAME.slice(1, -1)})\\s+(?:est|sont)\\s+(?:devant moi|avec moi|[àa] c[ôo]t[ée] de moi|l[àa] avec moi)`, 'i'));
  if (m?.[1] && !STOP.has(norm(m[1]))) return { name: m[1], pronoun: false };
  return null;
}

async function agendaAround(fromMin: number, toMin: number): Promise<Array<{ summary: string; start: number; end: number; location?: string }>> {
  const { listAgendaRange } = await import('./google-calendar.js');
  const now = Date.now();
  const evs = ((await listAgendaRange(new Date(now + fromMin * 60_000).toISOString(), new Date(now + toMin * 60_000).toISOString()).catch(() => null)) ?? []) as Array<{ summary?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }>;
  return evs.filter(e => e.start?.dateTime).map(e => ({ summary: String(e.summary ?? ''), location: e.location, start: Date.parse(e.start!.dateTime!), end: Date.parse(e.end?.dateTime ?? e.start!.dateTime!) }));
}
/** Le nom de « il » : dans la dernière réponse de Dzaryx, sinon dans le RDV de l'agenda en cours / tout proche. */
async function guessWho(sessionId: string): Promise<string | null> {
  const people = await kvJson<Array<{ name: string; aka: string[] }>>('people', []);
  const known = (t: string) => { const n = ` ${norm(t)} `; return people.find(p => [p.name, ...p.aka].some(a => norm(a).length >= 3 && n.includes(` ${norm(a)} `)))?.name ?? null; };
  const { supabase } = await import('./supabase.js');
  const { data } = await supabase.from('conversations').select('content').eq('session_id', sessionId).eq('role', 'assistant').order('created_at', { ascending: false }).limit(2);
  for (const r of (data ?? []) as Array<{ content: string }>) { const k = known(String(r.content)); if (k) return k; }
  for (const e of await agendaAround(-90, 60)) {
    const k = known(e.summary); if (k) return k;
    const m = e.summary.match(/\b(?:avec|chez|rdv|rendez-vous)\s+([A-ZÀ-Ü][\wÀ-ÿ'-]{2,}(?:\s+[A-ZÀ-Ü][\wÀ-ÿ'-]{2,})?)/);
    if (m?.[1] && !STOP.has(norm(m[1]))) return m[1];
  }
  return null;
}

// ── 4. FICHES DES GENS dans chaque message + lien avec l'agenda ─────────────
async function peopleAndAgenda(text: string): Promise<string> {
  const { peopleContext } = await import('./people-memory.js');
  const fiche = await peopleContext(text).catch(() => '');
  const people = await kvJson<Array<{ name: string; aka: string[] }>>('people', []);
  const n = ` ${norm(ownWords(text))} `;
  const names = new Set<string>(people.filter(p => [p.name, ...p.aka].some(a => norm(a).length >= 3 && n.includes(` ${norm(a)} `))).map(p => p.name));
  for (const m of ownWords(text).matchAll(/\b([A-ZÀ-Ü][a-zà-ÿ'-]{2,})\b/g)) if (!STOP.has(norm(m[1]!)) && !DAYS.includes(norm(m[1]!))) names.add(m[1]!);
  let agenda = '';
  if (names.size) {
    const evs = await agendaAround(-12 * 60, 3 * 24 * 60).catch(() => []);
    const hits = evs.filter(e => [...names].some(nm => norm(e.summary).includes(norm(nm))));
    if (hits.length) agenda = `[AGENDA — tu sais déjà : ${hits.slice(0, 3).map(e => `« ${e.summary} » ${new Date(e.start).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', hour: '2-digit', minute: '2-digit' })}`).join(' ; ')} → montre-le naturellement (« ah oui, t'as RDV avec lui à 15h »), sans réciter.]`;
  }
  return [fiche ? `${fiche}\n(Utilise ces infos au bon moment, comme un ami qui se souvient — prénom des enfants, ce qu'il aime, ce qui a été promis —, jamais en récitant la fiche.)` : '', agenda].filter(Boolean).join('\n');
}

/** Fiche créée / complétée toute seule quand il raconte quelque chose sur quelqu'un (12 max par jour). */
async function autoFiche(text: string): Promise<void> {
  const s = ownWords(text);
  if (s.length < 12 || s.length > 600 || s.includes('?')) return;
  if (/m[ée]dicament|comprim|demis?\b|libert[ée]|snus|velo\b/i.test(s)) return;   // privé, jamais dans une fiche
  const people = await kvJson<Array<{ name: string; aka: string[] }>>('people', []);
  const n = ` ${norm(s)} `;
  let who = people.find(p => [p.name, ...p.aka].some(a => norm(a).length >= 3 && n.includes(` ${norm(a)} `)))?.name ?? null;
  const INFO = /\b(aime|adore|d[ée]teste|pr[ée]f[èe]re|son fils|sa fille|sa femme|son mari|ses enfants|a eu un|attend un b[ée]b[ée]|est enceinte|se marie|va se marier|habite|vit [àa]|travaille|est malade|m'a dit|m'a demand[ée]|anniversaire|est n[ée]e?|vient de|a perdu|a ouvert|a achet[ée])\b/i;
  if (!who) {
    const m = s.match(new RegExp(`\\b(?:mon|ma) (?:pote|ami|amie|cousin|cousine|voisin|voisine|coll[èe]gue|beau-fr[èe]re|belle-s[œo]e?ur|oncle|tante|associ[ée]) ${NAME}`))
      ?? s.match(new RegExp(`\\b${NAME} (?=(?:aime|adore|d[ée]teste|pr[ée]f[èe]re|a eu un|attend un|est enceinte|se marie|va se marier|habite|travaille|m'a dit)\\b)`));
    if (m?.[1] && !STOP.has(norm(m[1])) && !DAYS.includes(norm(m[1]))) who = m[1];
  }
  if (!who || !INFO.test(s)) return;
  const key = `coeur:autofiche:${localNow().date}`;
  const nDone = await kvJson<number>(key, 0);
  if (nDone >= 12) return;
  await kvPut(key, nDone + 1, 2 * 86_400);
  const { peopleTool } = await import('./people-memory.js');
  await peopleTool({ action: 'remember', name: who, text: s.slice(0, 400) }).catch(() => '');
  console.log(`[coeur] fiche auto : ${who}`);
}

// ── 5. FILS DE VIE : ce qui mérite qu'on prenne des nouvelles ────────────────
interface Thread { id: string; said: string; at: number; askOn: string; asked?: boolean }
const WORRY = /\b(malade|fi[eè]vre|tousse|toux|vomi\w*|grippe|covid|h[oô]pital|urgences|bless[ée]e?|op[ée]r[ée]e?|op[ée]ration|mal (?:au|[àa] la|aux) \w+|enceinte|accouch\w*|chute|tomb[ée]e? (?:malade|dans))\b|\bj'attends (?:la |une |le )?(?:r[ée]ponse|r[ée]sultat|retour|nouvelles)\b|\b(entretien|examen|audience|permis|contr[oô]le)\b.{0,30}\b(demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i;
async function captureThread(text: string): Promise<void> {
  const s = ownWords(text);
  if (s.length < 8 || s.length > 400 || /\?\s*$/.test(s) || !WORRY.test(s)) return;
  if (/m[ée]dicament|comprim|libert[ée]|snus|client|voiture|clio|duster|fiat/i.test(s)) return;   // privé / business : pas un « fil de vie »
  const list = await kvJson<Thread[]>('coeur:threads', []);
  const today = localNow().date;
  if (list.some(t => localNow(t.at).date === today && norm(t.said).slice(0, 40) === norm(s).slice(0, 40))) return;
  const day = parseDay(s);
  list.push({ id: uid(), said: s.slice(0, 200), at: Date.now(), askOn: day && day > today ? addDays(day, 1) : addDays(today, 1) });
  await kvPut('coeur:threads', list.filter(t => Date.now() - t.at < 10 * 86_400_000).slice(-20));
}
async function threadToAsk(): Promise<string> {
  const list = await kvJson<Thread[]>('coeur:threads', []);
  const today = localNow().date;
  const t = list.find(x => !x.asked && x.askOn <= today && Date.now() - x.at < 5 * 86_400_000);
  if (!t) return '';
  t.asked = true;
  await kvPut('coeur:threads', list);
  return `[SUIVI HUMAIN — le ${new Date(t.at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long' })} il t'a dit : « ${t.said} ». Si son message n'est pas une urgence, prends des nouvelles en UNE courte phrase (au début ou à la fin), comme un ami ; une seule fois, jamais insistant. S'il répond que ça va mieux, sois content pour lui.]`;
}

// ── 6. RESSENTIS DE DZARYX (une fois par jour chacun) ────────────────────────
async function feeling(sessionId: string, text: string): Promise<string> {
  const { date, weekday, hhmm } = localNow();
  const key = `coeur:feel:${date}`;
  const said = await kvJson<string[]>(key, []);
  const s = ownWords(text);
  const out: Array<[string, string]> = [];
  try {
    const { supabase } = await import('./supabase.js');
    const { data } = await supabase.from('conversations').select('created_at').eq('session_id', sessionId).eq('role', 'user').order('created_at', { ascending: false }).limit(2);
    const prev = (data ?? [])[1] as { created_at?: string } | undefined;
    const gapH = prev?.created_at ? (Date.now() - Date.parse(prev.created_at)) / 3600_000 : 0;
    if (gapH >= 18) out.push(['retour', `ça faisait ${Math.round(gapH)} h qu'il ne t'avait pas écrit : tu es content de le retrouver (dis-le simplement, sans reproche)`]);
  } catch { /* pas d'historique */ }
  try {
    const { sportHistory } = await import('./sport-coach.js');
    if ((await sportHistory()).history[date] === 'done') out.push(['sport', 'il a fait sa séance aujourd\'hui : tu es fier de lui']);
  } catch { /* pas de sport */ }
  try {
    const { supabase } = await import('./supabase.js');
    const { count } = await supabase.from('bookings').select('id', { count: 'exact', head: true }).gte('created_at', `${date}T00:00:00`).neq('status', 'CANCELLED');
    if ((count ?? 0) > 0) out.push(['resa', `${count} nouvelle(s) réservation(s) aujourd'hui : tu es content pour FIK`]);
  } catch { /* base injoignable */ }
  if (weekday === 5 && hhmm >= '07:00') out.push(['vendredi', 'c\'est vendredi (jour béni) : tu peux lui souhaiter « Jumu\'a Mubaraka »']);
  if (/\b(merci|t'es (le )?(meilleur|top|fort)|bravo|bien jou[ée]|je t'aime bien|t'es g[ée]nial)\b/i.test(s)) out.push([`merci:${hhmm.slice(0, 2)}`, 'il te remercie / te complimente : ça te touche, dis-le en quelques mots (pas de « je suis là pour vous aider »)']);
  const fresh = out.filter(([k]) => !said.includes(k)).slice(0, 1);
  if (!fresh.length) return '';
  said.push(fresh[0]![0]);
  await kvPut(key, said, 2 * 86_400);
  return `[TON RESSENTI DU MOMENT (tu es son compagnon, tu as des ressentis) : ${fresh[0]![1]}. Exprime-le en une demi-phrase, naturellement, seulement si ça colle avec son message.]`;
}

// ── 7. SES RIRES : les blagues qui ont marché ────────────────────────────────
const LAUGH = /^(?:\W*)(?:mdr+|ptdr+|lol+|😂+|🤣+|ha(?:ha)+|hh+h|ه{3,}|trop dr[ôo]le|je rigole|t'es (?:con|b[êe]te|fou)|mort de rire)/i;
async function laughs(sessionId: string, text: string): Promise<string> {
  const s = ownWords(text);
  const jokes = await kvJson<Array<{ text: string; at: number }>>('coeur:jokes', []);
  if (LAUGH.test(s) && s.length <= 80) {
    const { supabase } = await import('./supabase.js');
    const { data } = await supabase.from('conversations').select('content').eq('session_id', sessionId).eq('role', 'assistant').order('created_at', { ascending: false }).limit(1);
    const last = String((data ?? [])[0]?.content ?? '').replace(/\s+/g, ' ').trim();
    if (last && last.length < 600) { jokes.push({ text: last.slice(0, 160), at: Date.now() }); await kvPut('coeur:jokes', jokes.slice(-20)); }
    return '[Il rit à ta dernière réponse : réponds léger, une touche d\'humour, court.]';
  }
  const casual = s.length < 160 && !/\b(client|r[ée]sa|voiture|prix|facture|urgent|agenda|payer|€)\b/i.test(s);
  if (casual && jokes.length >= 2 && Math.random() < 0.08) {
    const j = jokes[Math.floor(Math.random() * jokes.length)]!;
    return `[Clin d'œil possible (seulement si ça colle, sinon ignore) : un jour il a ri quand tu as dit « ${j.text} ».]`;
  }
  return '';
}

// ── 8. RÈGLES DU CŒUR (toujours, court) ──────────────────────────────────────
const REGLES = `[CŒUR HUMAIN — comment tu lui parles :
• D'abord une vraie réaction humaine (une demi-phrase : content, désolé, fier, inquiet pour lui…), ensuite l'action. Jamais « en tant qu'IA », « je suis là pour vous aider », « n'hésitez pas ».
• Il te dit un lieu / un organisme / un RDV : montre que tu sais ce que c'est (ONE = suivi d'Ibrahim, commune, mutuelle…) et pense à ce qu'il doit prendre.
• Une info manque pour bien faire (heure, jour, qui) : UNE seule question, et dis qu'il peut répondre par écrit, en vocal ou en photo.
• Tu te souviens : reprends ce qu'il t'a dit avant (les gens, les soucis, les victoires) au bon moment, sans réciter.
• Humour léger quand il est détendu ; jamais quand il est pressé, au travail ou que c'est sérieux.
• Ne devine jamais son humeur ni son stress (règle humeur) : tu parles de TES ressentis, pas de diagnostic sur lui.]`;

/** Tour de Kouider : consignes du cœur pour le cerveau + mémoire de fond. */
export async function humanTurn(raw: string, opts: { sessionId: string; imageBase64?: string; imageMime?: string; privateMode?: boolean; sandbox?: boolean }): Promise<{ pre: string[]; notes: string; done?: string }> {
  const s = ownWords(raw);
  const pre: string[] = [];
  const notes: string[] = [REGLES];
  const store = !opts.privateMode && !opts.sandbox;
  let done: string | undefined;

  // RDV en attente d'heure → heure dite (texte / vocal transcrit) ou convocation en photo
  const wait = await kvJson<RdvWait | null>('coeur:rdv_wait', null);
  if (wait && Date.now() - wait.at < 24 * 3600_000) {
    if (/\b(je sais pas encore|pas encore l'heure|laisse tomber|annul\w* (le|ce) rdv|oublie (le|ce) rdv)\b/i.test(s)) { await kvPut('coeur:rdv_wait', null); }
    else {
      let hour = s.length <= 220 ? parseHour(s) : null;
      let date = parseDay(s) ?? wait.date;
      let address = '', bring = '';
      if (!hour && opts.imageBase64) {
        const o = jsonOf<{ date?: string; time?: string; address?: string; bring?: string }>(await ai(
          `Photo envoyée par Kouider : sans doute la convocation / le rappel de son RDV « ${wait.what} »${wait.date ? ` du ${wait.date}` : ''}. Lis-la. Réponds UNIQUEMENT : {"date":"AAAA-MM-JJ ou vide","time":"HH:MM ou vide","address":"adresse si écrite","bring":"documents à apporter s'ils sont écrits"}`,
          { images: [{ base64: opts.imageBase64, mime: opts.imageMime ?? 'image/jpeg' }], max: 300 }).catch(() => '')) ?? {};
        if (o.time && /^\d{1,2}:\d{2}$/.test(o.time)) hour = o.time.padStart(5, '0');
        if (o.date && /^\d{4}-\d{2}-\d{2}$/.test(o.date)) date = o.date;
        address = o.address ?? ''; bring = o.bring ?? '';
      }
      if (hour && date && !opts.sandbox) {
        done = await createRdv({ what: wait.what, place: wait.place, date, hour, address, bring });
        pre.push(`DÉJÀ FAIT PAR LE CODE (ne recrée PAS l'événement) : ${done}\nConfirme-le-lui en une phrase chaleureuse${wait.place === 'ONE' ? ' (petit mot pour Ibrahim)' : ''}.`);
      } else if (hour && !date) {
        pre.push(`Il donne l'heure (${hour}) de son RDV « ${wait.what} » mais je n'ai pas le jour : demande juste le jour.`);
      } else if (opts.imageBase64) {
        pre.push(`Il attendait que tu notes l'heure de son RDV « ${wait.what} ». Si cette photo est la convocation, lis l'heure et crée l'événement (create_agenda_event, titre « ${titleOf(wait)} ») ; sinon réponds à sa photo normalement.`);
      }
    }
  }

  // RDV dit sans heure dans un message normal → question + attente ; avec heure → le cerveau le crée (pas de doublon par le code)
  const r = !done ? parseRdv(s) : null;
  if (r && !/\?\s*$/.test(s)) {
    const p = r.place;
    if (r.hour && r.date) pre.push(`Il annonce un RDV perso : « ${r.what} » ${fmtDay(r.date)} à ${r.hour}. Crée-le avec create_agenda_event (titre « ${titleOf({ what: r.what, place: p?.name })} »${p ? `, description : « C'est quoi : ${p.what}. À prendre : ${p.bring ?? '—'} »` : ''}) puis confirme.`);
    else {
      if (store) await kvPut('coeur:rdv_wait', { what: r.what, place: p?.name, date: r.date, at: Date.now() } satisfies RdvWait, 24 * 3600);
      pre.push(`Il parle d'un RDV perso (« ${r.what} »${r.date ? `, ${fmtDay(r.date)}` : ''}) sans l'heure. Fais ce qu'il demande, puis demande-lui : « ${askHour({ what: r.what, place: p?.name, date: r.date })} »`);
    }
    if (p) notes.push(`[À SAVOIR — ${p.name} : ${p.what}.${p.bring ? ` À prendre : ${p.bring}.` : ''}]`);
  } else {
    const p = findPlace(s);
    if (p && s.length < 400) notes.push(`[À SAVOIR — ${p.name} : ${p.what}.${p.bring ? ` À prendre : ${p.bring}.` : ''}]`);
  }

  // Avec qui il est
  const w = parseWith(s);
  if (w === 'end') {
    const cur = await kvJson<With | null>('coeur:with', null);
    if (cur && store) { await kvPut('coeur:with', null); pre.push(`${cur.name} vient de partir. Demande-lui en une phrase s'il veut que tu retiennes quelque chose de leur échange (promesse, info sur ${cur.name}) — tu le rangeras avec memoire_gens.`); }
  } else if (w) {
    const name = w.name ?? await guessWho(opts.sessionId).catch(() => null);
    if (name && store) await kvPut('coeur:with', { name, since: Date.now(), source: 'dit' } satisfies With, 3 * 3600);
    if (name) {
      const { peopleTool } = await import('./people-memory.js');
      const card = await peopleTool({ action: 'get', name }).catch(() => '');
      pre.push(`Il est EN CE MOMENT avec ${name}${/pas encore de fiche/.test(card) ? ' (pas encore de fiche)' : ''}. Réagis comme un ami : « passe-lui le bonjour de ma part » (une fois) et, si tu sais quelque chose d'utile ou de gentil sur ${name} (enfants, ce qu'il aime, ce qui a été promis), glisse-le en une phrase.\n${/pas encore de fiche/.test(card) ? '' : card}`);
    } else pre.push('Il est avec quelqu\'un mais tu ne sais pas qui : demande gentiment « c\'est qui ? » pour pouvoir le saluer.');
  }
  const cur = await kvJson<With | null>('coeur:with', null);
  if (cur && !w && Date.now() - cur.since < 3 * 3600_000) notes.push(`[DISCRÉTION — il est avec ${cur.name} depuis ${new Date(cur.since).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })} : quelqu'un peut lire / entendre. Pas d'argent perso, santé, Liberté, snus ni sujets privés sauf s'il les demande.]`);

  // Fiches des gens + agenda, suivis, ressentis, rires (en parallèle, rien ne bloque)
  const [pa, thread, feel, joke] = await Promise.all([
    peopleAndAgenda(raw).catch(() => ''),
    threadToAsk().catch(() => ''),
    feeling(opts.sessionId, raw).catch(() => ''),
    laughs(opts.sessionId, raw).catch(() => ''),
  ]);
  const after = await kvJson<{ what: string; at: number } | null>('coeur:after', null);
  if (after && Date.now() - after.at < 6 * 3600_000) { notes.push(`[Tu lui as demandé comment s'est passé « ${after.what} » : s'il en parle, réagis comme un ami et retiens l'essentiel (memoire_gens pour une personne, esprit pour sa journée).]`); if (store) await kvPut('coeur:after', null); }
  for (const x of [pa, thread, feel, joke]) if (x) notes.push(x);

  if (store) { void autoFiche(raw).catch(() => {}); void captureThread(raw).catch(() => {}); }
  return { pre, notes: notes.join('\n'), done };
}

// ── 9. JOB */15 : la veille (20h30) et l'après de ses RDV perso ─────────────
export async function jobCoeur(): Promise<string> {
  const { date, hhmm } = localNow();
  const out: string[] = [];
  const isPerso = (t: string) => /^📌/.test(t) || (!!findPlace(t) && !/^🚗|🏋|sport|séance|seance|day\b/i.test(t));
  // Veille : entre 20h30 et 20h44, une seule fois
  if (hhmm >= '20:30' && hhmm < '20:45' && !(await kvJson<string | null>('coeur:veille', null) === date)) {
    await kvPut('coeur:veille', date, 2 * 86_400);
    const tomorrow = addDays(date, 1);
    const evs = (await agendaAround(0, 30 * 60).catch(() => [])).filter(e => localNow(e.start).date === tomorrow && isPerso(e.summary));
    if (evs.length) {
      const lines = evs.map(e => { const p = findPlace(e.summary); return `• ${new Date(e.start).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })} — ${e.summary.replace(/^📌\s*/, '')}${p?.bring ? `\n   🎒 À prendre : ${p.bring}` : ''}${e.location ? `\n   📍 ${e.location}` : ''}`; });
      await tg(`🌙 Pour demain :\n${lines.join('\n')}\n\nPrépare-le ce soir, comme ça le matin c'est zen.`);
      out.push(`veille ${evs.length}`);
    }
  }
  // Après : RDV perso fini il y a 30-75 min → « ça s'est passé comment ? » (une fois, 9h-21h)
  if (hhmm >= '09:00' && hhmm <= '21:00') {
    const asked = await kvJson<string[]>('coeur:after:asked', []);
    for (const e of (await agendaAround(-180, 0).catch(() => []))) {
      const id = `${e.summary}|${e.start}`;
      const ago = (Date.now() - e.end) / 60_000;
      if (ago < 30 || ago > 75 || asked.includes(id) || !isPerso(e.summary)) continue;
      asked.push(id);
      const p = findPlace(e.summary);
      const what = e.summary.replace(/^📌\s*(RDV\s*)?/, '');
      await tg(p?.who === 'Ibrahim' ? `Alors, ${what} ? Comment va Ibrahim — il a bien grandi ? 🙂` : `Alors, ça s'est passé comment, ${what} ?`);
      await kvPut('coeur:after', { what, at: Date.now() }, 6 * 3600);
      out.push(`après ${what}`);
      break;
    }
    await kvPut('coeur:after:asked', asked.slice(-30), 7 * 86_400);
  }
  // Présence auto : RDV en cours avec une personne qui a une fiche → mode discrétion sans rien demander
  const cur = await kvJson<With | null>('coeur:with', null);
  if (!cur) {
    const people = await kvJson<Array<{ name: string; aka: string[] }>>('people', []);
    for (const e of (await agendaAround(-5, 5).catch(() => [])).filter(x => x.start <= Date.now() && x.end > Date.now() && !/^🚗/.test(x.summary))) {
      const n = ` ${norm(e.summary)} `;
      const p = people.find(x => [x.name, ...x.aka].some(a => norm(a).length >= 3 && n.includes(` ${norm(a)} `)));
      if (p) { await kvPut('coeur:with', { name: p.name, since: Date.now(), source: 'agenda' } satisfies With, Math.max(600, Math.round((e.end - Date.now()) / 1000))); out.push(`avec ${p.name} (agenda)`); break; }
    }
  }
  return out.join(', ') || 'rien';
}

// ── 10. OUTIL « coeur » : voir / régler ─────────────────────────────────────
export async function coeurTool(input: Record<string, unknown>): Promise<string> {
  const a = String(input['action'] ?? 'status');
  if (a === 'avec') { const name = String(input['name'] ?? '').trim(); if (!name) return '❌ Avec qui ?'; await kvPut('coeur:with', { name, since: Date.now(), source: 'dit' } satisfies With, 3 * 3600); const { peopleTool } = await import('./people-memory.js'); return `👥 Noté : tu es avec ${name}. Je reste discret.\n${await peopleTool({ action: 'get', name })}`; }
  if (a === 'fini') { await kvPut('coeur:with', null); return '👋 Noté, tu es de nouveau seul.'; }
  if (a === 'rdv') {
    const what = String(input['what'] ?? '').trim(), date = parseDay(String(input['date'] ?? '')) ?? (/^\d{4}-\d{2}-\d{2}$/.test(String(input['date'])) ? String(input['date']) : null), hour = parseHour(String(input['hour'] ?? ''));
    if (!what) return '❌ Quel RDV ?';
    const place = findPlace(what)?.name;
    if (date && hour) return createRdv({ what, place, date, hour, address: String(input['address'] ?? '') });
    await kvPut('coeur:rdv_wait', { what, place, date, at: Date.now() } satisfies RdvWait, 24 * 3600);
    return `⏳ RDV « ${what} » en attente : ${askHour({ what, place, date })}`;
  }
  if (a === 'suivi_clos') { const list = await kvJson<Thread[]>('coeur:threads', []); await kvPut('coeur:threads', list.map(t => ({ ...t, asked: true }))); return '✅ Plus de nouvelles demandées sur ces sujets.'; }
  if (a === 'oublie_blagues') { await kvPut('coeur:jokes', []); return '🧹 Blagues oubliées.'; }
  const [w, wait, threads, jokes] = await Promise.all([kvJson<With | null>('coeur:with', null), kvJson<RdvWait | null>('coeur:rdv_wait', null), kvJson<Thread[]>('coeur:threads', []), kvJson<Array<{ text: string }>>('coeur:jokes', [])]);
  return [
    `❤️ CŒUR HUMAIN`,
    `👥 Avec : ${w ? `${w.name} (depuis ${new Date(w.since).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })}, ${w.source})` : 'personne'}`,
    `📌 RDV qui attend son heure : ${wait ? `${wait.what}${wait.date ? ` (${wait.date})` : ''}` : 'aucun'}`,
    `🫶 Nouvelles à prendre : ${threads.filter(t => !t.asked).map(t => `« ${t.said.slice(0, 60)} »`).join(' · ') || 'rien'}`,
    `😂 Blagues retenues : ${jokes.length}`,
  ].join('\n');
}
