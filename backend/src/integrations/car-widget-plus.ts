/**
 * 🚗 WIDGET CARPLAY + JARVIS (04/11/2026, Kouider : « rajoute-les tous ») — toujours SANS AUCUN CHIFFRE à l'écran :
 *  1. QUAND PARTIR  : prochain RDV de l'agenda avec adresse (≤ 3 h) → « Partez maintenant », « Départ dans la demi-heure »…
 *  2. TRAFIC        : vers ce RDV (ou vers la maison au retour) → « Route fluide », « Trafic chargé, partez plus tôt ».
 *  3. CLIENT ATTEND : dernier message WhatsApp d'un client sans réponse (15 min → 24 h) → « Un client attend votre réponse ».
 *     Jamais de nom ni de texte (passagers).
 *  4. RETARD PRÉDIT : d'où il est, il arrivera en retard → « Retard probable, je vous propose de prévenir ».
 *  6. ARRIVÉE       : CarPlay coupé → « Bienvenue à la maison, Monsieur » + demain + phrase de fin (voix Jarvis).
 * Trajets Google Maps gardés 10 min en cache (le widget se rafraîchit ~toutes les 15 min).
 */
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';
import { MEDICAL, eventLabel } from './home-day.js';   // 18/12 : « Médecin » s'affichait devant les passagers

type LatLng = { lat: number; lng: number };
const ROUTINE = /^(🟢|🏠|🚿|⏰|🍽️|😴|🕌|🧘|📚)/u;
// 27/11 : séance de sport dans l'agenda (« 🏋️ HAUT C · PECS… ») — CarPlay disait « Route fluide vers le travail » à 5h52 en partant à la salle
const SPORT = /^🏋|\bs[ée]ance\b|\bsalle\b|\bhaut [a-c]\b|\bbas [a-c]\b|\bpecs\b|\bjambes\b|\babdos\b|\bcardio\b|\bleg day\b|basic.?fit/iu;
const PRIVATE = /libert[ée]|m[ée]dic|pharma|traitement|dose|sant[ée]|vitalit|🕊️|objectif perso|appel perso|rdv perso/i;

async function homePos(): Promise<LatLng | null> {
  const { getRoutineConfig } = await import('./morning-routine.js');
  const { geocode } = await import('./departures.js');
  const cfg = await getRoutineConfig().catch(() => null);
  return cfg?.addresses?.home ? geocode(cfg.addresses.home).catch(() => null) : null;
}
async function cachedDrive(o: LatLng, d: LatLng): Promise<{ min: number; normal: number } | null> {
  const k = `car:drive:${o.lat.toFixed(2)},${o.lng.toFixed(2)}>${d.lat.toFixed(3)},${d.lng.toFixed(3)}`;
  const c = await kvJson<{ min: number; normal: number; at: number } | null>(k, null);
  if (c && Date.now() - c.at < 10 * 60_000) return c;
  const t = await import('./departures.js').then(m => m.drive(o, d)).catch(() => null);
  if (t) await kvPut(k, { ...t, at: Date.now() }, 3600).catch(() => {});
  return t;
}
const trafficWords = (t: { min: number; normal: number }, to: string) =>
  t.min - t.normal >= 5 ? `Trafic chargé ${to} · partez plus tôt` : t.min - t.normal >= 2 ? `Un peu de trafic ${to}` : `Route fluide ${to}`;

/** Début du travail aujourd'hui d'après la routine (« 10:00 Agence FIK, 13:00 travail » → 13:00), dans les 3 h à venir. */
export async function routineWork(now: number): Promise<{ start: number; pos: LatLng } | null> {
  const { getRoutineConfig } = await import('./morning-routine.js');
  const cfg = await getRoutineConfig();
  if (!cfg.enabled || (cfg.pausedUntil && Date.parse(String(cfg.pausedUntil)) > now) || !cfg.addresses?.work) return null;
  const ln = localNow(now);
  let hhmm: string | null = null;
  for (const part of (cfg.days[ln.weekday]?.next ?? '').split(',')) {
    const m = part.match(/(\d{2}):(\d{2})\s*(.*)/);
    if (m && /travail|magasin|ouverture|bureau/i.test(m[3]!) && !/agence|cong[ée]/i.test(part)) { hhmm = `${m[1]}:${m[2]}`; break; }
  }
  if (!hhmm) return null;
  const [h, mi] = hhmm.split(':').map(Number);
  const [nh, nm] = ln.hhmm.split(':').map(Number);
  const start = now + ((h! * 60 + mi!) - (nh! * 60 + nm!)) * 60_000;
  if (start <= now || start - now > 3 * 3600_000) return null;
  const pos = await import('./departures.js').then(m => m.geocode(cfg.addresses!.work!)).catch(() => null);
  return pos ? { start, pos } : null;
}

export interface CarRoad { go: string; road: string; late: string; leaveAt?: number; to?: string }   // leaveAt / to : widget d'accueil seulement (CarPlay = sans chiffre)
/** 1 + 2 + 4 : quand partir, trafic, retard prédit — tout en mots. */
export async function carRoad(here: LatLng, fresh: boolean, homeward: boolean): Promise<CarRoad> {
  const out: CarRoad = { go: '', road: '', late: '' };
  const now = Date.now();
  const { listAgendaRange } = await import('./google-calendar.js');
  const evs = await listAgendaRange(new Date(now).toISOString(), new Date(now + 3 * 3600_000).toISOString(), 20).catch(() => null);
  const isSport = (e: { summary?: string | null }) => SPORT.test(e.summary ?? '');
  const ev = (evs ?? []).find(e => e.start.dateTime && (e.location?.trim() || isSport(e)) && e.transparency !== 'transparent' && !ROUTINE.test(e.summary ?? '') && Date.parse(e.start.dateTime) > now);
  const home = await homePos();
  const { geocode, km } = await import('./departures.js');
  const gymAddr = await import('./morning-routine.js').then(m => m.getRoutineConfig()).then(c => c.addresses?.gym ?? '').catch(() => '');
  if (ev) {
    const origin0 = fresh ? here : home ?? here;
    let dest = ev.location?.trim() ? await geocode(ev.location).catch(() => null) : null;
    // Séance : adresse floue (« Chaussée de Bruxelles… » existe partout) → l'adresse de SA salle (routine)
    if (isSport(ev) && gymAddr && (!dest || km(origin0, dest) >= 150)) dest = await geocode(gymAddr).catch(() => null);
    const origin = fresh ? here : home ?? here;
    if (dest && km(origin, dest) > 0.4 && km(origin, dest) < 150) {
      const t = await cachedDrive(origin, dest);
      if (t) {
        const raw = (ev.summary ?? 'RDV').replace(/^[^\p{L}\d]+/u, '').split(' — ')[0]!.trim();
        const name = PRIVATE.test(raw) || MEDICAL.test(raw) ? 'votre rendez-vous' : isSport(ev) ? 'la salle' : /^belgique$/i.test(raw) || /wemmel/i.test(ev.location ?? '') ? 'le travail' : raw.slice(0, 28);
        const start = Date.parse(ev.start.dateTime!);
        const leaveIn = (start - (t.min + 5) * 60_000 - now) / 60_000;
        const lateBy = (now + (t.min + 3) * 60_000 - start) / 60_000;
        out.leaveAt = start - (t.min + 5) * 60_000; out.to = name;
        if (lateBy >= 5 && fresh) out.late = `Retard probable · ${name} · je vous propose de prévenir`;
        out.go = leaveIn <= 3 ? `Partez maintenant · ${name}` : leaveIn <= 20 ? `Départ dans un quart d'heure · ${name}` : leaveIn <= 45 ? `Départ dans la demi-heure · ${name}` : leaveIn <= 90 ? `Départ dans l'heure · ${name}` : '';
        out.road = trafficWords(t, `vers ${name}`);
        return out;
      }
    }
  }
  // Une séance arrive (même sans trajet calculable) : on ne parle JAMAIS du travail avant elle
  if (ev && isSport(ev)) {
    const mins = Math.round((Date.parse(ev.start.dateTime!) - now) / 60_000);
    out.go = mins <= 15 ? 'Cap sur la salle' : `Séance dans ${mins >= 60 ? `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')}` : `${mins} min`}`;
    return out;
  }
  // Pas de RDV dans l'agenda : l'heure de travail de la routine (Kouider 04/11 : « je dois être au travail à 13h, 3 h avant minimum »)
  const work = await routineWork(now).catch(() => null);
  if (work && !homeward) {
    const origin = fresh ? here : home ?? here;
    if (km(origin, work.pos) > 0.4 && km(origin, work.pos) < 150) {
      const t = await cachedDrive(origin, work.pos);
      if (t) {
        const leaveIn = (work.start - (t.min + 5) * 60_000 - now) / 60_000;
        const lateBy = (now + (t.min + 3) * 60_000 - work.start) / 60_000;
        out.leaveAt = work.start - (t.min + 5) * 60_000; out.to = 'le travail';
        if (lateBy >= 5 && fresh) out.late = 'Retard probable · le travail · je vous propose de prévenir';
        out.go = leaveIn <= 3 ? 'Partez maintenant · le travail' : leaveIn <= 20 ? "Départ dans un quart d'heure · le travail" : leaveIn <= 45 ? 'Départ dans la demi-heure · le travail' : leaveIn <= 90 ? "Départ dans l'heure · le travail" : 'Travail plus tard · vous avez le temps';
        out.road = trafficWords(t, 'vers le travail');
        return out;
      }
    }
  }
  // Pas de RDV proche : au retour, le trafic vers la maison
  if (homeward && home && fresh && km(here, home) > 0.6) {
    const t = await cachedDrive(here, home);
    if (t) out.road = trafficWords(t, 'vers la maison');
  }
  return out;
}

/** 3 : un client attend une réponse WhatsApp (sans nom, sans texte). */
/** 18/12 : « Ensuite · ce midi : Belgique » à 15h27 = son travail, déjà commencé. Seulement ce qui COMMENCE après maintenant ; le travail est dans le ruban. */
export function pickAgenda<T extends { summary?: string | null; transparency?: string | null; start?: { dateTime?: string | null } | null }>(evs: T[], now: number): { title: string; e: T } | null {
  for (const e of [...evs].sort((a, b) => Date.parse(a.start?.dateTime ?? '') - Date.parse(b.start?.dateTime ?? ''))) {
    if (e.transparency === 'transparent' || !e.start?.dateTime || Date.parse(e.start.dateTime) <= now) continue;
    const s = e.summary ?? '';
    const title = SPORT.test(s) && !PRIVATE.test(s) && !ROUTINE.test(s) ? 'Séance' : eventLabel(s);
    if (title) return { title, e };
  }
  return null;
}
/** 03/12 : prochain VRAI rendez-vous de l'agenda (reste d'aujourd'hui + demain), sans routines ni privé — pour « Prochain » du widget. */
export async function nextAgenda(): Promise<{ title: string; at: string } | null> {
  const { date } = localNow();
  const tomorrow = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const { listAgendaRange } = await import('./google-calendar.js');
  const evs = await listAgendaRange(new Date().toISOString(), `${tomorrow}T23:00:00+01:00`, 40).catch(() => null);
  const p = pickAgenda(evs ?? [], Date.now());
  return p && { title: p.title, at: new Date(p.e.start!.dateTime!).toLocaleString('sv-SE', { timeZone: 'Europe/Brussels' }).replace(' ', 'T').slice(0, 16) };
}

export async function clientWaiting(): Promise<string> {
  const h = localNow().hhmm;
  if (h < '07:00' || h >= '22:00') return '';
  const log = await kvJson<Array<{ chat: string; at: number; dir: 'in' | 'out' }>>('wa:convlog', []);
  const last = new Map<string, { at: number; dir: 'in' | 'out' }>();
  for (const m of log) last.set(m.chat, m);
  const now = Date.now();
  const n = [...last.values()].filter(m => m.dir === 'in' && now - m.at > 15 * 60_000 && now - m.at < 24 * 3600_000).length;
  if (n === 0) return '';
  // 03/12 : le nom quand on l'a (« Yacine attend votre réponse »), jamais de numéro (widget sans chiffres)
  const waiting = [...last.entries()].filter(([, m]) => m.dir === 'in' && now - m.at > 15 * 60_000 && now - m.at < 24 * 3600_000);
  const named = waiting.map(([chat]) => chat.replace(/[+\d\s()-]{6,}/g, '').replace(/[^\p{L}' -]/gu, '').trim().split(/\s+/)[0] ?? '').filter(x => x.length >= 2);
  if (n === 1) return named[0] ? `${named[0]} attend votre réponse` : 'Un client attend votre réponse';
  return named.length ? `${named.slice(0, 2).join(' et ')}${n > 2 ? ' et d\'autres' : ''} attendent votre réponse` : 'Des clients attendent votre réponse';
}

/** 6 : CarPlay coupé — discours d'arrivée (à la maison) ou phrase courte (ailleurs). */
export async function arrivalSpeech(pos: LatLng | null): Promise<string> {
  const home = await homePos();
  const { km } = await import('./departures.js');
  const atHome = !!(pos && home && km(pos, home) < 0.6);
  const { date, hhmm } = localNow();
  if (!atHome) return pos ? 'Vous êtes arrivé, Monsieur. Je retiens où la voiture est garée.' : 'Vous êtes arrivé, Monsieur.';
  const last = await kvJson<{ at: number } | null>('car:arrive:last', null);
  await kvPut('car:arrive:last', { at: Date.now() }, 86_400).catch(() => {});
  if (last && Date.now() - last.at < 30 * 60_000) return 'Re-bienvenue, Monsieur.';
  const tomorrow = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const { listAgendaRange } = await import('./google-calendar.js');
  const evs = await listAgendaRange(`${tomorrow}T04:00:00+01:00`, `${tomorrow}T23:00:00+01:00`, 20).catch(() => null);
  const items = (evs ?? []).filter(e => e.transparency !== 'transparent' && !ROUTINE.test(e.summary ?? '') && !PRIVATE.test(e.summary ?? '') && !MEDICAL.test(e.summary ?? ''))
    .slice(0, 2).map(e => (e.summary ?? '').replace(/^[^\p{L}\d]+/u, '').split(' — ')[0]!.trim()).map(x => (/^belgique$/i.test(x) ? 'le travail' : x)).filter(Boolean);
  const fik = await import('./jarvis4.js').then(m => m.carWidgetData()).catch(() => null) as { nextLabel?: string; nextTitle?: string; nextWhen?: string } | null;
  const evening = hhmm >= '17:00';
  const parts = [
    evening ? 'Bienvenue à la maison, Monsieur.' : 'Bienvenue à la maison, Monsieur. Petite pause méritée.',
    evening ? 'La journée est terminée. Vous avez tenu, et chaque jour comme celui-ci vous rapproche d\'Oran.' : '',
    items.length ? `Demain, il vous attend : ${items.join(', puis ')}.` : evening ? 'Demain, rien de lourd à l\'agenda.' : '',
    fik?.nextTitle && fik.nextLabel === 'PROCHAIN · FIK' ? `Côté FIK, prochain mouvement : ${fik.nextTitle}, ${fik.nextWhen}.` : '',
    evening ? 'Maintenant, la mission, c\'est votre famille. Je garde la boutique.' : 'Je garde la boutique.',
  ];
  return parts.filter(Boolean).join(' ');
}
