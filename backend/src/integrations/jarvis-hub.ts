/**
 * JARVIS HUB (27/10/2026) — ce que l'app et l'iPhone demandent au cerveau :
 *  - santé : un Raccourci iPhone envoie chaque matin les données de Santé / Apple Watch (sommeil, pas, cœur au repos,
 *    VFC) → app_kv `health:daily` (privé) ; sommeil court ou cœur anormal → message + journée allégée proposée.
 *  - siri : « Dis Siri, Dzaryx » → le Raccourci dicte la phrase → Dzaryx complet répond (phrase à dire) + une action
 *    iPhone à ouvrir (appel, SMS, WhatsApp, Waze, musique, app) en lien tel:/sms:/wa.me/waze:/music:.
 *  - salle de commande : tout le business sur un écran (TV / PC) : argent, flotte, retours, WhatsApp, alertes, fortune.
 *  - futur : les chiffres de base de la machine à voir le futur (flotte, prix moyen, occupation réelle, coûts).
 *  - briefing 3D : les phrases du briefing que la Carte live dit en survolant chaque endroit.
 */
import { kvJson, kvPut, tg } from './ai-util.js';
import { supabase } from './supabase.js';
import { localNow } from './morning-routine.js';

// ── Santé ────────────────────────────────────────────────────────────────────
export interface HealthDay { date: string; sleep_h?: number; steps?: number; rhr?: number; hrv?: number; active_kcal?: number; active_at?: string; weight?: number; sleep_src?: 'montre' | 'telephone' | 'estime' | 'manuel' }
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : undefined; };

export async function receiveHealth(body: Record<string, unknown>): Promise<{ ok: true; note: string }> {
  // Raccourci fait par « Décrire un raccourci » (Apple) : les valeurs arrivent souvent en texte libre (champ data, résumé…)
  // → Haiku en tire les chiffres. Les champs déjà numériques restent prioritaires.
  // Format réel du Raccourci (27/10) : {"data":{"steps":"131\n64\n…","heart_rate_variability":"20.1\n27.0…","resting_heart_rate":"71","sleep":"…"}}
  // → calcul exact : pas = somme, VFC = moyenne, cœur au repos = dernière valeur, sommeil = somme (heures, ou minutes/secondes converties)
  const d0 = (typeof body['data'] === 'object' && body['data']) ? body['data'] as Record<string, unknown> : body;
  await kvPut('health:lastraw:any', JSON.stringify(body).slice(0, 60_000), 7 * 86_400).catch(() => {});
  await kvPut('health:lastsync', String(Date.now()), 7 * 86_400).catch(() => {});   // 02/11 : FORME relance le Raccourci si > 20 min   // dernier envoi brut (vérifier le format du sommeil)
  const nums = (v: unknown) => String(v ?? '').split(/[\n,;]+/).map(x => Number(x.trim().replace(',', '.'))).filter(x => Number.isFinite(x) && x > 0);
  const pick = (re: RegExp) => Object.entries(d0).find(([k]) => re.test(k))?.[1];
  // Sommeil (31/10) : chaque ligne peut être « 25200 » (s), « 420 » (min), « 7,2 » (h), « 7 h 12 min », « 1:35:00 » ou « 2 hr 5 min »
  // → tout est converti en HEURES ligne par ligne (les lignes « Au lit » / « Éveillé » sont ignorées si le Raccourci les envoie en texte).
  const durH = (line: string): number => {
    const t = line.trim().toLowerCase().replace(',', '.');
    if (!t || /au lit|in ?bed|éveill|eveill|awake/.test(t)) return 0;
    const hms = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t);
    if (hms) return Number(hms[1]) + Number(hms[2]) / 60 + Number(hms[3] ?? 0) / 3600;
    const h = /([\d.]+)\s*(h|hr|hrs|heure|heures|hour|hours)\b/.exec(t), m = /([\d.]+)\s*(min|mn|minute|minutes|m)\b/.exec(t), sec = /([\d.]+)\s*(s|sec|seconde|secondes|second|seconds)\b/.exec(t);
    if (h || m || sec) return Number(h?.[1] ?? 0) + Number(m?.[1] ?? 0) / 60 + Number(sec?.[1] ?? 0) / 3600;
    const n = Number(t.replace(/[^\d.]/g, ''));
    return Number.isFinite(n) && n > 0 ? (n > 24 * 60 ? n / 3600 : n > 24 ? n / 60 : n) : 0;   // nombre seul : secondes / minutes / heures
  };
  const sleepRaw = pick(/sleep|sommeil/i);
  // 01/11 : la « Durée » du Raccourci arrive en nombres seuls → l'unité se décide sur TOUTE la liste (une phase de 15 min = 900 s ne doit pas être lue « 900 min »)
  const sleepLines = String(sleepRaw ?? '').split(/[\n;]+/).map(x => x.trim()).filter(Boolean);
  const bare = sleepLines.filter(x => /^[\d.,]+$/.test(x)).map(x => Number(x.replace(',', '.')));
  const unit = bare.length ? (Math.max(...bare) > 24 * 60 ? 3600 : Math.max(...bare) > 24 ? 60 : 1) : 1;
  // Format réel 01/11 (« Durée » des phases) : « 5:28 » = 5 min 28 s, « 1:06:39 » = h:min:s, « 59 » = 59 s → en liste, « a:b » = min:s
  const clock = (x: string): number | null => {
    const m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(x);
    if (!m) return null;
    return m[3] != null ? Number(m[1]) + Number(m[2]) / 60 + Number(m[3]) / 3600 : sleepLines.length > 1 ? (Number(m[1]) * 60 + Number(m[2])) / 3600 : Number(m[1]) + Number(m[2]) / 60;
  };
  const listSec = sleepLines.length > 1 && sleepLines.some(x => /^\d+:\d{1,2}(:\d{1,2})?$/.test(x));   // phases du Raccourci : nombres seuls = secondes
  const sleepHL = sleepLines.map(x => clock(x) ?? (/^[\d.,]+$/.test(x) ? Number(x.replace(',', '.')) / (listSec ? 3600 : unit) : durH(x))).filter(x => x > 0 && x < 24);
  const stepsL = nums(pick(/step|^pas/i)), hrvL = nums(pick(/variab|hrv|vfc/i)), rhrL = nums(pick(/rest\w*_?(heart|hr|card)|repos|rhr/i)), sleepL = sleepHL;
  // 28/10 : montre = calories actives, poids (balance), entraînements (noms + durées) — Kouider ne dort pas avec sa montre
  const kcalL = nums(pick(/active|actif|calor|kcal/i)), weightL = nums(pick(/weight|poids|body_?mass|masse/i));
  const woRaw = pick(/^(?!.*(dur|time|temps)).*(workout|entra[iî]n|s[ée]ance)/i), woDurL = nums(pick(/dur[ée]e|duration/i));
  if (kcalL.length && body['active_kcal'] == null) body['active_kcal'] = Math.round(kcalL.reduce((a, b) => a + b, 0));
  if (weightL.length && body['weight'] == null) body['weight'] = weightL[weightL.length - 1];
  const workouts = String(woRaw ?? '').split(/\n+/).map(x => x.trim()).filter(x => x && !/^[\d.,\s]+$/.test(x));
  let woMin = woDurL.reduce((a, b) => a + b, 0);
  if (woMin > 600) woMin /= 60;                          // secondes → minutes
  if (stepsL.length || hrvL.length || rhrL.length || sleepL.length) {
    const sl = Math.min(16, sleepL.reduce((a, b) => a + b, 0));   // déjà en heures (durH) ; plafond anti-doublons
    Object.assign(body, {
      ...(stepsL.length ? { steps: Math.round(stepsL.reduce((a, b) => a + b, 0)) } : {}),
      ...(hrvL.length ? { hrv: Math.round(hrvL.reduce((a, b) => a + b, 0) / hrvL.length) } : {}),
      ...(rhrL.length ? { rhr: Math.round(rhrL[rhrL.length - 1]!) } : {}),
      ...(sl > 0 ? { sleep_h: Math.round(sl * 10) / 10 } : {}),
    });
  }
  if (!['sleep_h', 'steps', 'rhr', 'hrv'].some(k => num(body[k]) !== undefined)) {
    const full = JSON.stringify(body);
    await kvPut('health:lastraw', full.slice(0, 60_000), 3 * 86_400).catch(() => {});   // pour comprendre le format du Raccourci (privé)
    // Beaucoup de petits échantillons (pas, phases de sommeil) : on additionne les nombres nous-mêmes quand c'est une liste
    const raw = full.slice(0, 40_000);
    const { ai, jsonOf } = await import('./ai-util.js');
    const o = jsonOf<Record<string, number>>(await ai(`Données de santé d'un iPhone (format libre, français ou anglais) :\n${raw}\n\nExtrais : heures de sommeil de la dernière nuit (total, en heures), nombre de pas d'hier ou du jour, fréquence cardiaque au repos (bpm), variabilité de la fréquence cardiaque (ms). Pour les pas : ADDITIONNE tous les échantillons de pas. Pour le sommeil : additionne les durées « endormi / core / deep / REM » (pas « au lit » ni « éveillé »). Réponds UNIQUEMENT : {"sleep_h":0,"steps":0,"rhr":0,"hrv":0} (0 si absent).`, { max: 200, quality: true }).catch(() => '')) ?? {};
    Object.assign(body, o);
  }
  const date = String(body['date'] ?? localNow().date).slice(0, 10);
  // Le Raccourci peut envoyer le sommeil en heures ou en minutes
  let sleep = num(body['sleep_h'] ?? body['sleep'] ?? body['sommeil']);
  if (sleep && sleep > 24) sleep = Math.round((sleep / 60) * 10) / 10;
  const d: HealthDay = { date, sleep_h: sleep, steps: num(body['steps'] ?? body['pas']), rhr: num(body['rhr'] ?? body['resting_hr'] ?? body['coeur_repos']), hrv: num(body['hrv'] ?? body['vfc']), active_kcal: num(body['active_kcal'] ?? body['calories']), weight: num(body['weight'] ?? body['poids']) };
  // 04/11 : nuit estimée par le téléphone (sleep-phone.ts) ou vraie nuit de la montre — la montre remplace l'estimation
  if (d.sleep_h) d.sleep_src = body['sleep_src'] === 'telephone' || body['sleep_src'] === 'estime' ? body['sleep_src'] : 'montre';
  const stored = await kvJson<HealthDay[]>('health:daily', []);
  const same = stored.find(x => x.date === date);
  // Plusieurs envois le même jour : on complète, on n'efface pas une valeur déjà reçue
  if (same) for (const k of Object.keys(same) as Array<keyof HealthDay>) if ((d as unknown as Record<string, unknown>)[k] === undefined) (d as unknown as Record<string, unknown>)[k] = same[k];
  if (same?.sleep_src === 'manuel' && same.sleep_h) { d.sleep_h = same.sleep_h; d.sleep_src = 'manuel'; }   // 07/11 : sa correction à la main l'emporte
  // 08/11 : heure de l'envoi de la montre → FORME part de sa vraie valeur au lieu d'une estimation plus haute
  if (num(body['active_kcal'] ?? body['calories']) !== undefined && date === localNow().date) d.active_at = localNow().hhmm;
  const all = stored.filter(x => x.date !== date);
  all.push(d);
  all.sort((a, b) => a.date.localeCompare(b.date));
  await kvPut('health:daily', all.slice(-120));
  await import('./forme.js').then(m => m.freshHealth()).catch(() => {});   // 16/12 : Dzaryx et l'onglet Santé voient la montre tout de suite
  // 16/11 : envoi du matin SANS nuit (montre pas portée) → compte comme « levé », la nuit est estimée (coucher noté ou 23:00)
  if (!d.sleep_h && body['sleep_src'] === undefined && date === localNow().date) await import('./sleep-phone.js').then(m => m.wakeFromHealthSend()).catch(() => {});
  // 02/11 : 1er sommeil reçu ce matin = heure de réveil (le Raccourci part à l'arrêt de l'alarme) → « énergie en direct » de FORME
  if (d.sleep_h && !same?.sleep_h && date === localNow().date && localNow().hhmm < '12:00') await kvPut('kouider:woke', { date, hhmm: localNow().hhmm }, 2 * 86_400).catch(() => {});
  const prev = all.slice(-15, -1);
  const avg = (k: keyof HealthDay) => { const v = prev.map(x => Number(x[k] ?? 0)).filter(x => x > 0); return v.length >= 5 ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const notes: string[] = [];
  if (d.sleep_h && d.sleep_h < 5.5) notes.push(`😴 Nuit courte : ${d.sleep_h} h de sommeil. Je te garde une journée légère (rien de non urgent avant 10h) — dis « journée normale » si tu te sens bien.`);
  const rhr = avg('rhr');
  if (d.rhr && rhr && d.rhr >= rhr + 8) notes.push(`❤️ Cœur au repos à ${d.rhr} (d'habitude ${Math.round(rhr)}) : fatigue, stress ou début de maladie possible. Bois, lève le pied, et consulte si ça dure.`);
  const hrv = avg('hrv');
  if (d.hrv && hrv && d.hrv < hrv * 0.75) notes.push(`📉 VFC basse (${d.hrv} contre ${Math.round(hrv)} d'habitude) : ton corps récupère mal${localNow().hhmm >= '18:00' ? ' → au lit dès 23 h ce soir, séance de demain plus légère' : ', séance de sport légère aujourd\'hui'}.`);
  // Cœur fatigué → la séance du jour passe en version légère toute seule (s'il n'a pas déjà donné sa forme)
  // 16/12 : une VFC basse isolée (mesure très variable) allégeait la séance à tort → il faut aussi un score de récupération bas.
  const rec = await import('./workout-live.js').then(m => m.scoreDay(all as never, all.length - 1)).catch(() => null);
  if (notes.some(n => n.startsWith('❤️') || n.startsWith('📉')) && (!rec || rec.score < 45)) {
    // Envoi du soir (21h30, sans montre la nuit) → c'est la séance de DEMAIN qui s'allège
    const evening = localNow().hhmm >= '18:00';
    const target = evening ? new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : date;
    const r = await import('./sport-coach.js').then(m => m.setFormFromWatch(target, 2)).catch(() => null);
    if (r && !/pas de séance/i.test(r)) notes.push(`🪶 Ta séance ${evening ? 'de demain' : 'du jour'} passe en version courte et légère (−10 % sur les charges). Dis « forme 4 » si tu te sens bien.`);
  }
  // Séance vue par la montre → cochée dans le coach + FORME
  if (workouts.length) {
    const r = await import('./sport-coach.js').then(m => m.markWatchWorkout(date, woMin, workouts.slice(0, 2).join(' + '))).catch(() => null);
    if (r) notes.push(r);
    // Séance dictée (tapis / muscu / elliptique…) : bloc par bloc, avec la durée de chaque entraînement si le Raccourci la donne
    const per = woDurL.length === workouts.length ? woDurL.map(x => woDurL.reduce((a, b) => a + b, 0) > 600 ? x / 60 : x) : [];
    const cmp = await import('./sport-coach.js').then(m => m.compareWithWatch(date, workouts.map((n, i) => ({ name: n, min: per[i] ?? 0 })))).catch(() => null);
    if (cmp) notes.push(cmp);
    // 07/11 Kouider : « il dit pas les exercices qu'il voit sur la montre (tapis, marche, renforcement traditionnel…) » → tout est gardé pour les bilans
    await import('./forme.js').then(f => f.updateDay('kouider', date, x => {
      x.watch = workouts.slice(0, 12).map((n, i) => ({ name: n.slice(0, 60), ...(per[i] ? { min: Math.round(per[i]!) } : {}) }));
    })).catch(() => {});
  }
  // FORME : pas, poids, calories actives du jour
  let morningKept = false;
  await import('./forme.js').then(async f => {
    await f.updateDay('kouider', date, x => {
      if (d.steps) x.steps = Math.min(80000, d.steps);
      // 21/11 : la santé synchronisée le soir n'écrase plus la pesée du matin (1-2 kg d'écart = normal)
      if (d.weight && d.weight > 30 && !(x.weight && (!x.weightAt || x.weightAt < '12:00') && localNow().hhmm >= '12:00' && date === localNow().date)) { x.weight = Math.round(d.weight * 10) / 10; x.weightAt = date === localNow().date ? localNow().hhmm : undefined; }
      else if (d.weight && d.weight > 30) { x.weightPm = Math.round(d.weight * 10) / 10; morningKept = true; }
      if (d.active_kcal) x.activeKcal = Math.round(d.active_kcal);
    });
    if (d.weight && d.weight > 30 && !morningKept) await f.setFormeProfile({ weightKg: Math.round(d.weight * 10) / 10 }, 'kouider');
  }).catch(() => {});
  // 27/11 : envoyé à chaque synchro (6× dans la journée, 592 deux fois) → une seule fois par jour, le soir (le total est alors juste)
  if (d.active_kcal && d.active_kcal > 500 && localNow().hhmm >= '19:00') {
    const { kvGet: g, kvSet: st } = await import('./app-store.js');
    if (!(await g(`jh:kcal:${date}`).catch(() => null))) { await st(`jh:kcal:${date}`, '1', 2 * 86_400).catch(() => {}); notes.push(`🔥 ${Math.round(d.active_kcal)} kcal brûlées aujourd'hui : ton budget calories dans FORME en tient compte.`); }
  }
  if (notes.length) await tg(`🩺 Jarvis santé — ${date}\n${notes.join('\n')}`);
  // Envoi du matin avec la nuit (automatisation « réveil arrêté ») → message du réveil tout de suite (sommeil → journée + calories)
  if (d.sleep_h && localNow().hhmm >= '04:00' && localNow().hhmm < '11:00') {
    await import('./forme-food.js').then(async f => { const m = await f.morningSleepMessage(); if (m) await tg(m); }).catch(() => {});
  }
  return { ok: true, note: notes.join(' ') || 'Données reçues, tout va bien.' };
}

/** Bilan du dimanche : la semaine santé (moyennes + évolution vs semaine d'avant). '' si pas de données. */
export async function healthWeekLine(): Promise<string> {
  const all = await kvJson<HealthDay[]>('health:daily', []);
  const today = localNow().date;
  const back = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const w = all.filter(x => x.date > back(7)), p = all.filter(x => x.date > back(14) && x.date <= back(7));
  if (!w.length) return '';
  const avg = (l: HealthDay[], k: keyof HealthDay) => { const v = l.map(x => Number(x[k] ?? 0)).filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const cmp = (k: keyof HealthDay, unit: string, round = 0, higherBetter = true) => {
    const a = avg(w, k), b = avg(p, k);
    if (!a) return '';
    const diff = b ? a - b : 0, good = higherBetter ? diff >= 0 : diff <= 0;
    return `${a.toFixed(round).replace('.', ',')}${unit}${b && Math.abs(diff) >= (round ? 0.1 : 1) ? ` (${diff > 0 ? '+' : ''}${diff.toFixed(round).replace('.', ',')} ${good ? '✅' : '⚠️'})` : ''}`;
  };
  const parts = [cmp('steps', ' pas/j'), cmp('rhr', ' bpm au repos', 0, false), cmp('hrv', ' ms de VFC'), cmp('active_kcal', ' kcal actives/j')].filter(Boolean);
  const ws = w.filter(x => x.weight).map(x => x.weight!);
  if (ws.length >= 2) parts.push(`poids ${ws[0]} → ${ws[ws.length - 1]} kg`);
  return parts.length ? `🩺 Santé (montre) : ${parts.join(' · ')}` : '';
}

export async function healthText(days = 7): Promise<string> {
  const all = (await kvJson<HealthDay[]>('health:daily', [])).slice(-days);
  if (!all.length) return 'Pas encore de données santé : installe le Raccourci « Dzaryx Santé » (page JARVIS › Santé de l\'app).';
  return `🩺 Santé (${all.length} jours) :\n${all.map(d => `• ${d.date.slice(5)} : ${d.sleep_h ?? '?'} h de sommeil · ${d.steps?.toLocaleString('fr-FR') ?? '?'} pas · cœur ${d.rhr ?? '?'}${d.hrv ? ` · VFC ${d.hrv}` : ''}`).join('\n')}`;
}

// ── Siri ─────────────────────────────────────────────────────────────────────
const SIRI = `[SIRI — Kouider te parle via Siri sur son iPhone (mains libres). Réponds en 1 à 2 phrases courtes, à l'oral.
RÉPONDS À SA QUESTION DANS CE TOUR : cherche d'abord avec tes outils (réservations avec heures et notes, dossier client, WhatsApp du client, mails, agenda, vols), PUIS donne la réponse.
INTERDIT de répondre « je regarde », « je vais vérifier », « je cherche… ? » : il n'y a pas de deuxième tour pour toi, fais-le maintenant. Si l'info n'existe nulle part, dis-le clairement et où tu as cherché, puis propose de la demander (ex. « je demande son heure d'arrivée au client sur WhatsApp ? »).
TU REMPLACES SIRI : alarme, minuteur, Ne pas déranger, silence, lampe, Wi-Fi, Bluetooth, données, mode avion, économie d'énergie, mode sombre, volume, luminosité, rappel, note, pause/suivant musique, Shazam, appeler, SMS, Waze, ouvrir une appli → outil iphone (l'iPhone le fait juste après ta réponse ; dis « c'est fait, alarme à 5h »).
Si sa demande est une ACTION DE SON IPHONE (appeler quelqu'un, envoyer un SMS, ouvrir WhatsApp avec quelqu'un, itinéraire, musique, ouvrir une app),
ajoute à la toute fin une ligne seule : PHONE_URL: <lien> — tel:+33…, sms:+33…&body=…, https://waze.com/ul?q=…&navigate=yes, music://music.apple.com/search?term=…, ou le lien de l'app.
WHATSAPP = TOUJOURS son WhatsApp BUSINESS via l'outil whatsapp_web (PC cloud), JAMAIS de PHONE_URL wa.me (ça ouvre le WhatsApp perso) :
lire / dernier message / non lus → whatsapp_web (unread ou read) et dis-lui à l'oral qui a écrit et ce qu'il dit ; écrire à quelqu'un → prépare le message avec whatsapp_web et demande son oui avant d'envoyer.
Numéro d'un contact : cherche-le avec tes outils (clients, partenaires, mémoire des gens). Si tu ne le trouves pas, demande-le.
TU AS TOUS TES OUTILS, comme sur Telegram : n'abandonne jamais une demande. La dictée Siri déforme les NOMS (un nom entendu « Radar » peut être « Raddar », « Benda » « Bendaya »…) et coupe parfois la phrase :
cherche le nom approchant (réservations, dossier client, discussions WhatsApp), et si un seul colle, fais-le en disant lequel.
« REGARDE », « VÉRIFIE », « C'EST QUAND », « À QUELLE HEURE » = LECTURE SEULE : list_bookings, dossier, whatsapp_web 'read' (texte) — n'utilise JAMAIS whatsapp_web 'photos' / 'documents' ni get_client_document pour ça (ils ENVOIENT des fichiers sur Telegram), ni air_algerie_* (c'est pour les vols de Kouider, pas des clients).
HEURE D'ARRIVÉE / DE DÉPART / VOL d'un client : regarde la note de sa réservation (list_bookings), puis whatsapp_web 'read' ; si ce n'est pas écrit en texte → whatsapp_web 'look' (lit ses photos — billet, capture d'horaires — sans rien envoyer). Ne dis JAMAIS « il n'a rien envoyé » sans avoir fait 'look'.
PHOTO / PAPIERS d'un client SEULEMENT s'il dit « envoie-moi », « montre-moi », « la photo de » (passeport, permis, carte d'identité, contrat) → get_client_document, puis si rien : whatsapp_web 'photos' ou 'documents' sur sa discussion → ils partent sur son TELEGRAM ; dis « je te l'ai envoyé sur Telegram ».
RÉPONDRE à un client (« réponds-lui que… », « dis-lui… ») → whatsapp_web 'send' sur la discussion dont vous parliez juste avant (sans confirmed), lis-lui le message et demande « je l'envoie ? » ; à son « oui » → confirmed:true. Ne redemande pas de quelle discussion il s'agit si c'est clair d'après le tour précédent.
Le micro se rouvre après ta réponse : c'est une conversation suivie, reprends le fil du tour précédent (« et lui ? », « envoie-le », « non l'autre » se rapportent à ce dont vous parliez).
MAINS PRISES : sous Siri il ne peut PAS lire, tout se DIT. Mails, WhatsApp, documents → lis-lui l'essentiel à l'oral (qui, quoi, ce qu'il faut faire), un mail important presque en entier. N'envoie RIEN sur Telegram (send_telegram_message, send_doc_pdf, PDF, résumé écrit) sauf s'il dit « envoie-moi », « sur Telegram », « par écrit ».
S'il veut discuter longuement ou en continu → rappelle-lui qu'il peut dire « appelle-moi » : Dzaryx l'appelle sur Telegram (conversation libre, il peut te couper la parole).]`;

// « Dis Siri, Dzaryx » + « appelle-moi / on parle » : une VRAIE conversation = appel Telegram (écoute en continu, il peut
// couper la parole, reprendre, tous les outils) — le Raccourci Siri, lui, ne fait qu'un aller-retour à la fois (28/10)
const CALL_ME_RE = /\b(appelle[- ]?moi|rappelle[- ]?moi maintenant|on (se )?parle|parle[- ]?moi|discut(e|er|ons)|conversation|mode (appel|conversation)|en vocal)\b/i;
// Fin de conversation : le micro ne se rouvre plus
const BYE_RE = /^(merci|c'?est (bon|tout|parfait|ok)|ok merci|stop|arr[eê]te|à plus|a plus|bye|ciao|bonne (nuit|journée|soirée)|rien|non merci|ça ira|ca ira|laisse tomber)\b/i;

const STALL_RE = /^(je (regarde|vais (regarder|vérifier|chercher)|cherche|vérifie|check)|laisse-moi (regarder|vérifier)|un instant)/i;
const SIRI_BUDGET_MS = 8_000;   // Siri affiche « Une erreur s'est produite » même à 13 s (log Railway 28/10 : 499 à 17 s, erreur à 13 s) → « Une erreur s'est produite »

// Kouider 28/10 : « Siri c'est quand j'ai les mains prises → il doit me le DIRE, pas l'envoyer sur Telegram sauf si je le demande ».
// Réponse trop lente (> budget) ou trop longue : gardée ici et DITE au tour suivant (« alors ? », « la suite »), jamais écrite.
let siriPending: { question: string; job?: Promise<string>; text?: string; at: number } | null = null;
const FOLLOW_RE = /^\W*(alors|et alors|vas[- ]?y|oui|ouais|ok|la suite|suite|continue|et donc|tu as trouv[ée]|c'?est bon \?|j'?écoute|dis[- ]moi)\b/i;
const WRITTEN_RE = /\b(sur |par |en )?(telegram|par (é|e)crit|envoie[- ]?(le|la|les|moi)|écris[- ]?(le|moi))\b/i;

/** Texte prêt à être dit par Siri : sans lien ni markdown, coupé en fin de phrase ; le reste est gardé pour « la suite ». */
function speakable(raw: string, _question: string, max = 600): { say: string; url?: string; rest?: string } {
  let say = raw || 'Pardon, je n\'ai pas compris.';
  const m = /PHONE_URL:\s*(\S+)/i.exec(say);
  say = say.replace(/PHONE_URL:\s*\S+/i, '').replace(/\bKouider\b/gi, 'Kwider').replace(/https?:\/\/\S+/g, '').replace(/[*_#`>|]/g, '').trim();
  if (say.length <= max) return { say, ...(m ? { url: m[1] } : {}) };
  const cut = say.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  const at = end > 200 ? end + 1 : cut.lastIndexOf(' ');
  return { say: say.slice(0, at).trim(), rest: say.slice(at).trim(), ...(m ? { url: m[1] } : {}) };
}

const WATCH = `[SUR SA MONTRE (Apple Watch) : il lève le poignet, écran minuscule. UNE phrase, 25 mots maximum, la réponse d'abord, chiffres simples. Pas de lien, pas de liste. Les actions de l'iPhone (alarme, appel, SMS, itinéraire, ouvrir une app) ne marchent PAS depuis la montre : dis-lui de le demander à Siri de la montre ou à son iPhone.]`;

export async function siriTurn(text: string, opts: { watch?: boolean } = {}): Promise<{ say: string; url?: string; listen?: boolean }> {
  // 29/11 montre / salle : phrase de séance pendant une séance en direct → coach de salle direct, sans IA (< 1 s)
  const gym = await import('./watch-fast.js').then(m => m.gymFast(text, !!opts.watch)).catch(() => null);
  if (gym) return gym;
  if (CALL_ME_RE.test(text) && text.length < 120) {
    const { callOwner } = await import('../notifications/voice-call.js');
    await callOwner('Tu m\'as demandé de parler depuis Siri. Je t\'écoute, on reprend où on en était.', 'kouider', { force: true });
    return { say: 'Je t\'appelle sur Telegram, décroche et on parle.' };
  }
  // Une réponse l'attend (recherche longue ou « la suite ») : il la reçoit À L'ORAL d'abord
  const pend = siriPending && Date.now() - siriPending.at < 10 * 60_000 ? siriPending : null;
  if (!pend) siriPending = null;
  const followUp = !!pend && FOLLOW_RE.test(text.trim()) && text.trim().length < 40;
  if (pend && (followUp || !BYE_RE.test(text.trim()))) {
    const ready = pend.text ?? (pend.job ? await Promise.race([pend.job, new Promise<null>(r => setTimeout(() => r(null), SIRI_BUDGET_MS))]) : null);
    if (ready === null) return { say: 'Je cherche encore, redis-moi « alors » dans quelques secondes.', listen: true };
    siriPending = null;
    const out = speakable(ready, pend.question, opts.watch ? 240 : 600);
    if (out.rest) siriPending = { question: pend.question, text: out.rest, at: Date.now() };
    const tail = out.rest ? ' Tu veux la suite ?' : '';
    if (followUp) return { say: `${out.say}${tail}`, ...(out.url ? { url: out.url } : { listen: true }) };
    // Nouvelle question alors que l'ancienne réponse attendait : il dit l'ancienne, puis enchaîne
    const next = await siriTurn(text, opts);
    return { ...next, say: `D'abord, pour ta question d'avant : ${out.say} Maintenant : ${next.say}` };
  }
  if (BYE_RE.test(text.trim()) && text.trim().length < 40) return { say: 'Avec plaisir, je reste là si tu as besoin.' };
  const { processMessage } = await import('../conversation/orchestrator.js');
  const { stripToolTrace } = await import('./supabase.js');
  const run = async (): Promise<string> => {
    const pre = opts.watch ? `${SIRI}\n${WATCH}` : SIRI;
    let t = stripToolTrace((await processMessage(`${pre}\n${text.slice(0, 1500)}`, 'voice_kouider', true)).text ?? '');
    // « Je regarde… ? » = promesse sans réponse (28/10 11h52) : il n'y a pas de 2e tour sous Siri → on relance une fois
    if (STALL_RE.test(t) && t.length < 220)
      t = stripToolTrace((await processMessage(`${pre}\nFais-le MAINTENANT avec tes outils et donne-moi directement la réponse : ${text.slice(0, 1500)}`, 'voice_kouider', true)).text ?? '') || t;
    return t;
  };
  const job = run();
  const raw = await Promise.race([job, new Promise<null>(r => setTimeout(() => r(null), SIRI_BUDGET_MS))]);
  if (raw === null) {
    // Le Raccourci abandonne vers 13 s : on garde la réponse pour le tour suivant (à l'oral) ; Telegram seulement s'il l'a demandé
    if (WRITTEN_RE.test(text)) {
      void job.then(t => tg(`🎙️ Réponse à ta question Siri « ${text.slice(0, 80)} » :\n\n${t.replace(/PHONE_URL:\s*\S+/i, '').trim()}`)).catch(() => {});
      return { say: 'Ça me prend un peu plus de temps, je t\'envoie la réponse sur Telegram.' };
    }
    siriPending = { question: text, job: job.catch(() => 'Pardon, je n\'ai pas réussi à trouver.'), at: Date.now() };
    void siriPending.job!.then(t => { if (siriPending && siriPending.question === text) siriPending.text = t; });
    return { say: 'Je regarde, ça me prend quelques secondes. Dis-moi « alors » et je te réponds.', listen: true };
  }
  const out = speakable(raw, text, opts.watch ? 240 : 600);
  if (out.rest) {
    if (WRITTEN_RE.test(text)) { void tg(`🎙️ Réponse complète (Siri) :\n\n${raw.replace(/PHONE_URL:\s*\S+/i, '').trim()}`); return { say: `${out.say} La suite est sur ton Telegram.`, listen: true }; }
    siriPending = { question: text, text: out.rest, at: Date.now() };
    return { say: `${out.say} Tu veux la suite ?`, listen: true };
  }
  // Conversation suivie : le micro se rouvre après CHAQUE réponse (pas seulement après une question) tant qu'il ne dit pas
  // « merci / c'est bon / stop » ou qu'il se tait — Kouider 28/10 : « il doit pouvoir écouter, répondre, reprendre »
  return { say: out.say, ...(out.url ? { url: out.url } : { listen: true }) };
}

// ── Salle de commande ────────────────────────────────────────────────────────
export async function commandCenter(): Promise<Record<string, unknown>> {
  const today = localNow().date;
  const monthStart = `${today.slice(0, 7)}-01`;
  const [{ data: cars }, { data: books }] = await Promise.all([
    supabase.from('cars').select('id, name, available'),
    supabase.from('bookings').select('car_id, client_name, start_date, end_date, status, final_price, total_price, amount_remaining, payment_status, profit, created_at').gte('end_date', `${today.slice(0, 7)}-01`).order('start_date'),
  ]);
  const B = ((books ?? []) as Array<Record<string, unknown>>).filter(b => !/REJECT|CANCEL/i.test(String(b['status'])));
  const C = (cars ?? []) as Array<{ id: string; name: string; available?: boolean }>;
  const fleet = C.map(c => {
    const now = B.find(b => b['car_id'] === c.id && String(b['start_date']).slice(0, 10) <= today && String(b['end_date']).slice(0, 10) >= today);
    const next = B.find(b => b['car_id'] === c.id && String(b['start_date']).slice(0, 10) > today);
    return { name: c.name, status: c.available === false ? 'atelier' : now ? (String(now['end_date']).slice(0, 10) === today ? 'retour' : 'louée') : 'libre', client: now ? String(now['client_name']) : '', until: now ? String(now['end_date']).slice(0, 16) : '', next: next ? String(next['start_date']).slice(0, 10) : '' };
  });
  // 09/11 : le « mois » ne comptait que les locations COMMENCÉES ce mois → 0 € en novembre avec une voiture louée depuis le 29/10
  // (widget et centre de commande à 0). Même calcul que l'écran CA et que l'outil de Dzaryx : au prorata des jours du mois.
  const fin = await import('./finance.js').then(m => m.getFinancialReport(Number(today.slice(0, 4)), Number(today.slice(5, 7)))).catch(() => null);
  const month = B.filter(b => String(b['start_date']).slice(0, 10) >= monthStart);
  const revenue = fin ? Math.round(fin.grossCA) : month.reduce((s, b) => s + Number(b['final_price'] ?? b['total_price'] ?? 0), 0);
  const profit = fin ? Math.round(fin.kouiderProfit) : month.reduce((s, b) => s + Number(b['profit'] ?? 0), 0);
  const due = B.filter(b => b['payment_status'] !== 'PAID').reduce((s, b) => s + Number(b['amount_remaining'] ?? 0), 0);
  const [drafts, conn, square, fortune, projects, squad] = await Promise.all([
    import('./whatsapp-web.js').then(m => m.waPendingDrafts()).catch(() => []),
    import('./connections-watch.js').then(m => m.connectionsText()).catch(() => ''),
    import('./gold.js').then(m => m.goldMarket()).then(g => g?.eurDzd ?? null).catch(() => null),
    import('./brain-plus.js').then(m => m.fortune()).then(f => f.total).catch(() => null),
    kvJson<Array<{ goal: string; done?: boolean; steps: Array<{ text: string; date: string; done?: boolean }> }>>('projects', []),
    import('./squad.js').then(m => m.getSquad()).catch(() => null),
  ]);
  return {
    at: new Date().toISOString(), fleet, revenue: Math.round(revenue), profit: Math.round(profit), due: Math.round(due),
    occupancy: C.length ? Math.round((fleet.filter(f => f.status === 'louée' || f.status === 'retour').length / C.length) * 100) : 0,
    returnsToday: fleet.filter(f => f.status === 'retour').map(f => `${f.name} — ${f.client}`),
    departuresToday: B.filter(b => String(b['start_date']).slice(0, 10) === today).map(b => `${C.find(c => c.id === b['car_id'])?.name ?? '?'} — ${b['client_name']}`),
    whatsapp: (drafts as Array<{ chat: string; preview: string }>).slice(0, 6),
    alerts: conn ? [conn.replace(/^CONNEXIONS COUPÉES EN CE MOMENT[^:]*:\s*/, '')] : [],
    square, fortune,
    projects: projects.filter(p => !p.done).map(p => ({ goal: p.goal, done: p.steps.filter(s => s.done).length, total: p.steps.length, today: p.steps.find(s => !s.done)?.text ?? '' })),
    squad: squad ? { goal: squad.goal, status: squad.status } : null,
  };
}

// ── Machine à voir le futur : chiffres de base ───────────────────────────────
export async function futureBase(): Promise<Record<string, number>> {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const [{ data: cars }, { data: books }, { data: exp }] = await Promise.all([
    supabase.from('cars').select('resale_price, base_price'),
    supabase.from('bookings').select('start_date, end_date, status, final_price, profit').gte('end_date', since),
    supabase.from('cash_entries').select('amount, kind, entry_date').gte('entry_date', since),
  ]);
  const C = (cars ?? []) as Array<{ resale_price: number; base_price: number }>;
  const B = ((books ?? []) as Array<{ start_date: string; end_date: string; status: string; final_price?: number; profit?: number }>).filter(b => !/REJECT|CANCEL/i.test(b.status));
  const days = B.reduce((s, b) => s + Math.max(1, Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 86_400_000)), 0);
  const price = C.length ? C.reduce((s, c) => s + Number(c.resale_price || 0), 0) / C.length : 35;
  const margin = C.length ? C.reduce((s, c) => s + (Number(c.resale_price || 0) - Number(c.base_price || 0)), 0) / C.length : price * 0.3;
  const costs = ((exp ?? []) as Array<{ amount: number; kind: string }>).filter(e => e.kind === 'expense').reduce((s, e) => s + Math.abs(Number(e.amount || 0)), 0) / 3;
  return { cars: C.length, price: Math.round(price), marginPerDay: Math.round(margin), occupancy: C.length ? Math.min(95, Math.round((days / (C.length * 90)) * 100)) : 0, monthlyCosts: Math.round(costs) };
}

// ── Briefing 3D (Carte live) ─────────────────────────────────────────────────
export async function briefing3d(): Promise<Record<string, string>> {
  const { listAgendaRange } = await import('./google-calendar.js');
  const now = new Date();
  const end = new Date(now); end.setHours(23, 59, 0, 0);
  const evs = ((await listAgendaRange(now.toISOString(), end.toISOString()).catch(() => null)) ?? []) as Array<{ summary?: string; start?: { dateTime?: string } }>;
  const agenda = evs.length ? `Aujourd'hui : ${evs.slice(0, 4).map(e => `${e.start?.dateTime ? `${e.start.dateTime.slice(11, 16).replace(':', 'h')} ` : ''}${e.summary ?? ''}`).join(', ')}.` : 'Ton agenda est libre aujourd\'hui.';
  const trips = await kvJson<Array<{ who: string; kind: string; title: string; from?: string; to?: string; departAt: number }>>('trips:v1', []);
  const nextTrip = trips.filter(t => t.who === 'kouider' && t.kind === 'flight' && t.departAt > Date.now()).sort((a, b) => a.departAt - b.departAt)[0];
  const g = await import('./gold.js').then(m => m.goldMarket()).catch(() => null);
  const pred = await kvJson<{ text?: string } | null>('predictions:last', null);
  const proj = (await kvJson<Array<{ goal: string; done?: boolean; steps: Array<{ text: string; date: string; done?: boolean }> }>>('projects', [])).filter(p => !p.done);
  return {
    me: agenda,
    aeroport: nextTrip ? `Prochain vol : ${nextTrip.title || `${nextTrip.from ?? ''} vers ${nextTrip.to ?? ''}`}, le ${new Date(nextTrip.departAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.` : '',
    agence: [g?.eurDzd ? `L'euro est à ${Math.round(g.eurDzd)} dinars au square.` : '', proj.length ? `Projet ${proj[0]!.goal} : ${proj[0]!.steps.find(s => !s.done)?.text ?? 'presque fini'}.` : ''].filter(Boolean).join(' '),
    futur: pred?.text ? `Ma prédiction : ${pred.text.replace(/\*\*/g, '').split('\n').find(l => l.includes('🔮'))?.replace(/🔮/g, '').slice(0, 220) ?? ''}` : '',
  };
}
