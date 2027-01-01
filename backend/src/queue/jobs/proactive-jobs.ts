import type { Job } from 'bullmq';
import { durableKv as kv } from '../../integrations/app-store.js';
import { insertReminder } from '../../db/reminders.js';
import { buildYesterdayRecap } from '../../integrations/prospect-autopilot.js';
import { weatherAlerts } from '../../integrations/jarvis-tools.js';
import { emitProactive } from '../../notifications/mobile-push.js';
import { autoCall } from '../../notifications/auto-call.js';

// Strip Telegram markdown for chat display (*bold*, _italic_)
function stripTgMd(s: string): string {
  return s.replace(/\*/g, '').replace(/_/g, '').trim();
}
import { getDailyCostReport } from '../../monitoring/cost-tracker.js';
import { supabase } from '../../integrations/supabase.js';

import { getFinancialReport } from '../../integrations/finance.js';
import { listUpcomingEvents } from '../../integrations/google-calendar.js';
import { carPlace, isOran, money } from '../../integrations/agencies-core.js';
import { getOranWeather } from '../../integrations/web-search.js';
import { chat } from '../../integrations/claude-api.js';
import axios from 'axios';
import { runTikTokMarketResearch } from '../../marketing/market-research.js';
import { generateOpportunities } from '../../integrations/opportunities.js';
import type { Car } from '../../integrations/supabase.js';
import { rentalDays, paidOf, dueOf } from '../../integrations/finance.js';

// ── 0. Réveil matinal 7h30 — app only (Socket.IO + Expo Push), no Telegram ────
export async function jobMorningBriefing(_job: Job): Promise<void> {
  const today    = new Date().toISOString().slice(0, 10);

  // Idempotency: only one send per day regardless of Railway restarts / dual instances
  const dayLock = `job:morning-briefing:sent:${today}`;
  const acquired = await kv.set(dayLock, '1', 'EX', 86400, 'NX');
  if (!acquired) {
    console.log('[job:morning-briefing] SKIP — already sent today');
    return;
  }
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().slice(0, 10);

  const in7Str = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

  const [
    activeBookings,
    returningToday,
    returningTomorrow,
    upcomingBookings,
    weather,
    calendarEvents,
    financeThisMonth,
    unpaidSoldes,
    expiringDocs,
  ] = await Promise.all([
    supabase.from('bookings').select('*, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .lte('start_date', today).gte('end_date', today),
    supabase.from('bookings').select('*, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .eq('end_date', today),
    supabase.from('bookings').select('*, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .eq('end_date', tomorrowStr),
    supabase.from('bookings').select('client_name, start_date, end_date, client_price_per_day, final_price, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .gt('start_date', today)
      .lte('start_date', new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)),
    getOranWeather().catch(() => null),
    import('../../integrations/agenda-horizon.js').then(m => m.realEvents(7, 3) as unknown as ReturnType<typeof listUpcomingEvents>).catch(() => []),   // ses rendez-vous de la semaine, pas « Douche » et « Trajet »
    getFinancialReport(new Date().getFullYear(), new Date().getMonth() + 1).catch(() => null),
    // Soldes à encaisser : voiture déjà remise (start passé), encore dû. Même règle que jobUnpaidReminder.
    supabase.from('bookings').select('client_name, final_price, paid_amount, currency, cars(name)')
      .in('payment_status', ['UNPAID', 'PENDING', 'PARTIAL'])
      .in('status', ['ACTIVE', 'COMPLETED'])
      .lte('start_date', today),
    // Docs clients qui expirent ≤7j (passeport / permis)
    supabase.from('bookings').select('client_name, passport_expiry, license_expiry')
      .or(`passport_expiry.lte.${in7Str},license_expiry.lte.${in7Str}`)
      .gte('end_date', today),
  ]);

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Sbahhek' : hour < 18 ? 'Msakhir' : 'Tesba7 3la khir';
  const dayName = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  const lines: string[] = [
    `☀️ *${greeting} Kouider !* — ${dayName}`,
    ``,
  ];

  // Météo — 01/12 : il vit à Bruxelles, le matin il veut SA météo (la veste, la route), Oran reste pour les voitures
  const home = await homeWeather().catch(() => null);
  if (home) lines.push(`🧥 *Chez toi :* ${home}`);
  if (weather) {
    lines.push(`🌡 *Météo Oran:* ${weather.temperature}°C — ${weather.condition}`);
    lines.push(``);
  }

  // Locations en cours
  const actives = (activeBookings.data ?? []) as Array<{ client_name: string; end_date: string; cars?: { name: string } }>;
  if (actives.length > 0) {
    lines.push(`🚗 *${actives.length} voiture(s) en location aujourd'hui:*`);
    for (const b of actives) {
      const car = b.cars?.name ?? '?';
      lines.push(`  • ${b.client_name} — ${car} → retour le ${b.end_date}`);
    }
    lines.push(``);
  } else {
    lines.push(`🚗 *Aucune location FIK enregistrée aujourd'hui*`);
    lines.push(``);
  }

  // Retours aujourd'hui
  const retToday = (returningToday.data ?? []) as Array<{ client_name: string; cars?: { name: string } }>;
  if (retToday.length > 0) {
    lines.push(`🔑 *Retours AUJOURD'HUI:*`);
    for (const b of retToday) lines.push(`  • ${b.client_name} — ${b.cars?.name ?? '?'}`);
    lines.push(``);
  }

  // Retours demain
  const retTomorrow = (returningTomorrow.data ?? []) as Array<{ client_name: string; cars?: { name: string } }>;
  if (retTomorrow.length > 0) {
    lines.push(`📅 *Retours DEMAIN:*`);
    for (const b of retTomorrow) lines.push(`  • ${b.client_name} — ${b.cars?.name ?? '?'}`);
    lines.push(``);
  }

  // À venir cette semaine + prévisionnel revenus
  const upcoming = (upcomingBookings.data ?? []) as unknown as Array<{
    client_name: string; start_date: string; end_date: string;
    client_price_per_day?: number; final_price?: number;
    cars?: { name: string };
  }>;
  if (upcoming.length > 0) {
    let forecastCA = 0;
    lines.push(`📋 *À venir (7 jours):*`);
    for (const b of upcoming) {
      const car     = b.cars?.name ?? '?';
      const nbDays  = rentalDays(b.start_date, b.end_date, (b as { nb_days?: number | null }).nb_days);
      const ppd     = b.client_price_per_day ?? (b.final_price ? b.final_price / nbDays : 0);
      const total   = ppd * nbDays;
      forecastCA   += total;
      lines.push(`  • ${b.client_name} — ${car} le ${b.start_date} (${nbDays}j — ${Math.round(total)}€)`);
    }
    if (forecastCA > 0) {
      lines.push(`  💵 *Prévisionnel 7j:* ${Math.round(forecastCA)}€`);
    }
    lines.push(``);
  }

  // Agenda Google
  if (calendarEvents.length > 0) {
    lines.push(`📆 *Agenda:*`);
    for (const e of calendarEvents.slice(0, 3)) {
      // 01/12 : « étape 6/9 — 2026-11-28 » (date brute) et heures en UTC (serveur Railway) → date parlée, heure de Bruxelles
      const allDay = (e.start as unknown as { date?: string }).date ?? '';
      const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
      const start = e.start.dateTime
        ? new Date(e.start.dateTime).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
        : !allDay ? '' : allDay < todayIso ? 'en cours' : allDay === todayIso ? "aujourd'hui"
        : new Date(`${allDay}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
      lines.push(`  • ${e.summary} — ${start}`);
    }
    lines.push(``);
  }

  // 💵 À encaisser (soldes dus — voiture déjà remise)
  const soldes = (unpaidSoldes.data ?? []) as unknown as Array<{
    client_name: string; final_price?: number; paid_amount?: number; currency?: string; cars?: { name: string };
  }>;
  const dus = soldes
    .map(b => ({ ...b, remaining: dueOf(b as { final_price?: number; paid_amount?: number; payment_status?: string }) }))
    .filter(b => b.remaining > 0);
  if (dus.length > 0) {
    lines.push(`💵 *À encaisser (${dus.length}):*`);
    for (const b of dus.slice(0, 6)) {
      const cur = b.currency === 'DZD' ? 'DA' : '€';
      lines.push(`  • ${b.client_name} — ${b.cars?.name ?? '?'} : ${Math.round(b.remaining)} ${cur}`);
    }
    lines.push(`  ➜ dis *"relance les impayés"* pour les messages prêts.`);
    lines.push(``);
  }

  // 📋 Docs clients qui expirent (≤7j)
  const docs = (expiringDocs.data ?? []) as Array<{ client_name: string; passport_expiry?: string; license_expiry?: string }>;
  const docAlerts: string[] = [];
  const todayMs = Date.now();
  for (const d of docs) {
    const chk = (label: string, exp?: string) => {
      if (!exp) return;
      const diff = Math.ceil((new Date(exp).getTime() - todayMs) / 86_400_000);
      if (diff <= 7) docAlerts.push(`  • ${d.client_name} — ${label} ${diff < 0 ? `EXPIRÉ` : `expire dans ${diff}j`}`);
    };
    chk('passeport', d.passport_expiry);
    chk('permis', d.license_expiry);
  }
  if (docAlerts.length > 0) {
    lines.push(`📋 *Documents à vérifier:*`);
    lines.push(...docAlerts.slice(0, 6));
    lines.push(``);
  }

  // Finance du mois
  if (financeThisMonth) {
    lines.push(`💰 *Bénéfice ${financeThisMonth.period}:* ${financeThisMonth.kouiderProfit}€`);
    lines.push(``);
  }

  // Alertes météo Oran 3 jours (livraisons de voitures, arrivées clients)
  const wxAlerts = await weatherAlerts({}).catch(() => '');
  if (wxAlerts.startsWith('⚠️')) { lines.push(wxAlerts); lines.push(``); }

  // Ce que Dzaryx a fait hier (démarchage, réponses, notifications)
  const recap = await buildYesterdayRecap().catch(err => { console.error('[job:morning-briefing] récap:', err); return null; });
  if (recap) { lines.push(...recap.lines); lines.push(``); }

  // 10/11 — vitesse de mes réponses hier : Kouider voit lui-même chaque matin si ça se dégrade
  const delay = await import('../../integrations/self-test.js').then(m => m.replyDelayYesterday().then(d => (d ? m.replyDelayText(d) : null))).catch(() => null);
  if (delay) { lines.push(`⚡ *Mes réponses hier:* ${delay}`); lines.push(``); }

  // Conseil du jour
  const conseil = getDailyTip(now.getDay(), actives.length, upcoming.length);
  if (conseil) {
    lines.push(`💡 *Conseil:* ${conseil}`);
  }

  const fullMsg = lines.join('\n');

  // Proactive push — short text for push notif, full message for chat
  const ttsLines: string[] = [`${greeting} Kouider !`];
  if (actives.length > 0) ttsLines.push(`${actives.length} voiture${actives.length > 1 ? 's' : ''} en location aujourd'hui.`);
  if (retToday.length > 0) ttsLines.push(`${retToday.length} retour${retToday.length > 1 ? 's' : ''} prévu${retToday.length > 1 ? 's' : ''} aujourd'hui.`);
  if (home) ttsLines.push(`Chez toi : ${home}.`);
  else if (weather) ttsLines.push(`Météo Oran : ${weather.temperature} degrés, ${weather.condition}.`);
  if (recap?.short) ttsLines.push(recap.short);
  emitProactive(ttsLines.join(' '), 'morning', stripTgMd(fullMsg), 'kouider', 'bookings');

  console.log('[job:morning-briefing] Sent');
}

/** 01/12 : météo du jour à SON adresse (routine) — min/max + pluie, en mots simples. */
async function homeWeather(): Promise<string | null> {
  const { getRoutineConfig } = await import('../../integrations/morning-routine.js');
  const { geocode } = await import('../../integrations/departures.js');
  const cfg = await getRoutineConfig(); const h = cfg.addresses?.home ? await geocode(cfg.addresses.home) : null;
  if (!h) return null;
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${h.lat}&longitude=${h.lng}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`, { signal: AbortSignal.timeout(6000) });
  const d = ((await r.json()) as { daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: number[] } }).daily;
  const mx = d?.temperature_2m_max?.[0], mn = d?.temperature_2m_min?.[0], rain = d?.precipitation_probability_max?.[0] ?? 0;
  if (mx == null || mn == null) return null;
  return `${Math.round(mn)} à ${Math.round(mx)} degrés${rain >= 50 ? `, pluie probable (${rain} %) : prends un parapluie` : rain >= 25 ? ', un peu de pluie possible' : ''}${mx <= 5 ? ', couvre-toi bien' : ''}`;
}

function getDailyTip(dayOfWeek: number, activeCount: number, upcomingCount: number): string {
  if (activeCount === 0 && upcomingCount === 0) {
    return 'Aucune réservation — bonne journée pour publier un TikTok ou contacter d\'anciens clients.';
  }
  if (dayOfWeek === 1) return 'Début de semaine — vérifie les docs de tous les clients en cours.';
  if (dayOfWeek === 5) return 'Vendredi — vérifie les retours prévus ce week-end.';
  if (dayOfWeek === 0) return 'Dimanche — bon moment pour planifier la semaine avec Dzaryx.';
  return '';
}

// ── 1. Rappel fin réservation ─────────────────────────────────
export async function jobEndRentalReminder(_job: Job): Promise<void> {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  const { data: bookings } = await supabase
    .from('bookings').select('id, client_name, client_phone, end_date, cars(name)')
    .eq('end_date', tomorrowStr).in('status', ['CONFIRMED', 'ACTIVE']);

  if (!bookings?.length) return;

  let sent = 0;
  for (const b of bookings as unknown as Array<{ id: string; client_name: string; client_phone?: string; end_date: string; cars?: { name: string } }>) {
    // Idempotency: one reminder per booking per day
    const bookingLock = `job:end-rental:sent:${b.id}:${tomorrowStr}`;
    const acquired = await kv.set(bookingLock, '1', 'EX', 86400, 'NX');
    if (!acquired) {
      console.log(`[job:end-rental] SKIP — already sent for booking ${b.id}`);
      continue;
    }
    const carName = b.cars?.name ?? 'Véhicule';
    const msg = `🚗 *Fin de location demain*\n${b.client_name} — ${carName}\nRetour le ${b.end_date}${b.client_phone ? `\n📞 ${b.client_phone}` : ''}`;
    emitProactive(`Fin de location demain — ${b.client_name} (${carName})`, 'reminder', stripTgMd(msg), 'kouider', 'fleet');
    sent++;
  }

  if (sent > 0) {
    const retList = (bookings as any[])
      .map((b: any) => `  • ${b.client_name} — ${b.cars?.name ?? 'Véhicule'} (retour le ${b.end_date})`)
      .join('\n');
    const chatMsg = `🚗 Retours prévus demain (${sent})\n\n${retList}\n\nVérifie que tout est prêt pour la récupération.`;
    emitProactive(
      `Rappel : ${sent} voiture${sent > 1 ? 's' : ''} à récupérer demain. Vérifie tes retours.`,
      'reminder',
      chatMsg,
    );
  }
  console.log(`[job:end-rental] ${sent} reminder(s) sent (skipped duplicates)`);
}

// ── 2. Véhicule sans réservation 7j ──────────────────────────
export async function jobIdleVehicleAlert(_job: Job): Promise<void> {
  // rentals-quiet.ts : aucune location notée → pas d'alerte
  if (await import('../../integrations/rentals-quiet.js').then(m => m.rentalsQuiet()).catch(() => false)) { console.log('[job:idle-vehicle] silence (rentals-quiet)'); return; }
  const today = new Date().toISOString().slice(0, 10);
  const dayLock = `job:idle-vehicle:sent:${today}`;
  const acquired = await kv.set(dayLock, '1', 'EX', 86400, 'NX');
  if (!acquired) {
    console.log('[job:idle-vehicle] SKIP — already sent today');
    return;
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 7);
  const cutoffStr = cutoff.toISOString().split('T')[0];

  const { data: cars } = await supabase.from('cars').select('id, name, base_price').eq('available', true);
  if (!cars?.length) return;

  const idleCars: Array<{ name: string; base_price: number }> = [];

  // 01/12 : une voiture louée par Houari hors FIK (cette semaine) n'est pas « inactive »
  const horsDispo = await (await import('../../integrations/owner-rentals.js')).blockedCarIds(cutoffStr, today).catch(() => new Set<string>());
  for (const car of cars as Array<{ id: string; name: string; base_price: number }>) {
    if (horsDispo.has(car.id)) continue;
    const { count } = await supabase
      .from('bookings').select('id', { count: 'exact', head: true })
      .eq('car_id', car.id).in('status', ['CONFIRMED', 'ACTIVE', 'PENDING'])
      .gte('start_date', cutoffStr);
    if ((count ?? 0) === 0) idleCars.push(car);
  }

  if (!idleCars.length) {
    console.log('[job:idle-vehicle] ✅ Aucun véhicule inactif');
    return;
  }

  // 01/12 : la même alerte « 16 véhicules » tombait CHAQUE matin → une fois par semaine, sauf si la liste change
  const sig = idleCars.map(c => c.name).sort().join('|');
  const prev = await kv.get('job:idle-vehicle:last').catch(() => null);
  try { const p = prev ? JSON.parse(prev) as { sig: string; d: string } : null;
    if (p && p.sig === sig && (Date.parse(today) - Date.parse(p.d)) < 7 * 86400_000) { console.log('[job:idle-vehicle] même liste, déjà dit cette semaine'); return; } } catch { /* ancien format */ }
  await kv.set('job:idle-vehicle:last', JSON.stringify({ sig, d: today }), 'EX', 86400 * 30);
  const list = idleCars.map(c => `  • ${c.name}`).join('\n');
  emitProactive(
    `${idleCars.length} véhicule(s) sans location FIK depuis 7 jours.`,
    'info',
    // 04/12 Kouider : le propriétaire loue aussi de son côté → « sans location FIK » ≠ inactive
    `🚗 ${idleCars.length} véhicule(s) sans location FIK depuis 7 j :\n\n${list}\n\nLe propriétaire les a peut-être louées de son côté. Si tu veux en pousser une : TikTok ou statut WhatsApp.`,
  );
  console.log(`[job:idle-vehicle] ${idleCars.length} idle`);
}

// ── 3. Marketing TikTok hebdomadaire (IA complète) ────────────
export async function jobTikTokSuggestion(_job: Job): Promise<void> {
  // 21/12 : la réunion TikTok du dimanche donne déjà ses chiffres et 3 idées → pas un 2e rapport le lendemain (il reste en secours si elle n'est pas partie)
  if (await import('../../marketing/tiktok-growth.js').then(m => m.meetingRecent()).catch(() => false)) { console.log('[job:tiktok] réunion du dimanche déjà envoyée → pas de doublon'); return; }
  console.log('[job:tiktok] Démarrage recherche marketing IA...');

  // 1. Load available cars
  const { data: carsRaw } = await supabase.from('cars').select('*').eq('available', true);
  const cars = (carsRaw ?? []) as Car[];

  if (cars.length === 0) {
    emitProactive('Aucune voiture disponible pour TikTok cette semaine.', 'info', '📱 Marketing TikTok : aucune voiture disponible cette semaine.', 'kouider');
    return;
  }

  // 2. Run market research with Claude
  const report = await runTikTokMarketResearch(cars).catch(err => {
    console.error('[job:tiktok] research failed:', err);
    return null;
  });

  if (!report || report.top_ideas.length === 0) {
    // 21/12 : « réessaie plus tard » n'aidait pas Kouider (rien à faire de son côté) → journal seulement ; la pub du jour et la réunion TikTok du dimanche continuent
    console.warn('[job:tiktok] pas d\'idées exploitables cette semaine');
    return;
  }

  // 3. Send research report to Telegram
  const qualityBadge = report.data_quality === 'real'    ? '✅ DONNÉES RÉELLES'
                     : report.data_quality === 'partial'  ? '⚠️ DONNÉES PARTIELLES'
                     : '❌ PAS DE DONNÉES RÉELLES';

  const researchMsg = [
    `📊 *RAPPORT MARKETING SEMAINE DU ${report.week}*`,
    ``,
    `🔍 *Source:* ${qualityBadge}`,
    `_${report.data_source}_`,
    report.real_metrics ? [
      ``,
      `📈 *Métriques réelles:*`,
      `• Vidéos analysées: ${report.real_metrics.videos_analyzed}`,
      `• Engagement moyen: ${report.real_metrics.avg_engagement_pct !== null ? `${report.real_metrics.avg_engagement_pct}%` : 'N/A'}`,
      `• Top hashtag: #${report.real_metrics.top_hashtags[0]?.tag ?? '?'} (~${report.real_metrics.top_hashtags[0]?.avgViews.toLocaleString('fr-FR') ?? '?'} vues)`,
    ].join('\n') : '',
    ``,
    report.trends.length
      ? `📈 *Tendances (données réelles):*\n${report.trends.map(t => `• ${t}`).join('\n')}`
      : `📈 *Tendances:* aucune donnée réelle disponible`,
    ``,
    `🎯 *${report.top_ideas.length} idées vidéos${report.data_quality === 'no_data' ? ' (sans données réelles)' : ''}*`,
    ``,
    report.top_ideas.map((idea, i) => [
      `*[${i + 1}] ${idea.title}*`,
      `🎬 ${idea.concept}`,
      `⏰ Publier: ${idea.best_time}`,
      `🚗 Voiture: ${idea.car_suggestion ?? 'au choix'}`,
    ].join('\n')).join('\n\n'),
    ``,
    `💡 *Stratégie:* ${report.summary}`,
  ].filter(Boolean).join('\n');

  emitProactive('Rapport marketing TikTok prêt — idée générée.', 'info', stripTgMd(researchMsg), 'kouider');

  // 4. Pick best idea and find matching car
  const bestIdea = report.top_ideas[0];
  const targetCar = cars.find(c =>
    bestIdea.car_suggestion &&
    c.name.toLowerCase().includes(bestIdea.car_suggestion.toLowerCase()),
  ) ?? cars[0];

  if (!targetCar.image_url) {
    emitProactive(`Idée TikTok — ${bestIdea.title} — ${targetCar.name}. Pas d'image disponible.`, 'info',
      `🎬 Idée TikTok — ${bestIdea.title}\n🚗 ${targetCar.name}\n📝 ${bestIdea.voiceover_script ?? ''}`, 'kouider');
    return;
  }

  // 5. Vidéo via le moteur MONTAGE gratuit (images IA + vraie photo, voix, sous-titres, signature FIK) — arrive sur Telegram, « Oke » pour publier
  try {
    const { autoStudioVideo } = await import('../../marketing/video-studio.js');
    await autoStudioVideo({ idea: `${bestIdea.title} — ${bestIdea.concept}${bestIdea.voiceover_script ? `\nIdée de texte : ${bestIdea.voiceover_script}` : ''}`,
      template: 'voiture', car: targetCar, label: `🎬 Vidéo TikTok — ${bestIdea.title}` });
  } catch (err) {
    console.error('[job:tiktok] montage failed:', err);
    emitProactive(`Vidéo TikTok « ${bestIdea.title} » : création échouée.`, 'alert', undefined, 'kouider');
  }
  console.log('[job:tiktok] Weekly marketing job complete');
}

// ── Phase 5: Mercredi lifestyle + Vendredi prix choc ─────────

async function createWeeklyVideo(style: 'lifestyle' | 'prix' | 'temoignage', label: string): Promise<void> {
  const { data: carsRaw } = await supabase.from('cars').select('*').eq('available', true);
  const cars = ((carsRaw ?? []) as Car[]).filter(c => c.image_url);

  if (cars.length === 0) {
    emitProactive(`${label} : aucune voiture avec photo disponible.`, 'info', `📱 ${label} : aucune voiture avec photo disponible.`, 'kouider');
    return;
  }

  const car = cars[Math.floor(Math.random() * cars.length)];

  const ideas: Record<typeof style, string> = {
    lifestyle: `Vidéo lifestyle : une journée de liberté à Oran au volant de la ${car.name} (corniche, plage, terrasse, coucher de soleil). Donne envie de louer.`,
    prix: `Vidéo prix choc : la ${car.name} à louer à Oran à un prix imbattable, réservation en 2 minutes sur WhatsApp. Urgence, places limitées.`,
    temoignage: `Témoignage : un client de la diaspora raconte sa location de la ${car.name} à Oran, simple et sans surprise.`,
  };
  try {
    const { autoStudioVideo } = await import('../../marketing/video-studio.js');
    await autoStudioVideo({ idea: ideas[style], template: style === 'temoignage' ? 'temoignage' : 'voiture', car, label });
  } catch (err) {
    console.error(`[job:${style}] video failed:`, err);
    emitProactive(`${label} : création vidéo échouée pour ${car.name}.`, 'alert', `⚠️ ${label} : création vidéo échouée pour ${car.name}. Réessaie manuellement.`, 'kouider');
  }
}

export async function jobWednesdayContent(_job: Job): Promise<void> {
  console.log('[job:wednesday] Vidéo lifestyle mercredi...');
  await createWeeklyVideo('lifestyle', '🌅 Contenu Mercredi — Lifestyle');
}

export async function jobFridayContent(_job: Job): Promise<void> {
  console.log('[job:friday] Vidéo prix vendredi...');
  await createWeeklyVideo('prix', '🔥 Contenu Vendredi — Prix Choc');
}

// ════════════════════════════════════════════════════════════════
// ── 4. RELANCE CLIENTS IMPAYÉS — PHASE 5 ÉTAPE 3 ─────────────
// Logique:
//   - attempt 1 → toutes les réservations CONFIRMED/ACTIVE avec
//     payment_status PENDING ou PARTIAL, créées il y a ≥ 48h
//     et pas encore relancées (pas de log attempt=1)
//   - attempt 2 → celles qui ont déjà eu une relance 1 il y a ≥ 24h
//     et sont toujours impayées
//   - Si toujours impayé après relance 2 → alerte urgente Kouider
// ════════════════════════════════════════════════════════════════

export async function jobUnpaidReminder(_job: Job): Promise<void> {
  console.log('[job:unpaid-reminder] Démarrage vérification soldes...');

  const today = new Date().toISOString().slice(0, 10);

  // ── RÈGLE ABSOLUE Fik Conciergerie (clients MRE) ──────────────
  // 1. Client réserve → paie ACOMPTE → booking créé (PARTIAL ou PENDING)
  // 2. Client arrive à Oran → reçoit les clés → paie le SOLDE
  // 3. JAMAIS relancer un client pour le solde avant start_date
  //    (il n'a pas encore les clés = il ne doit rien de plus)
  // 4. Relancer le solde UNIQUEMENT si start_date passé ET voiture remise (ACTIVE/COMPLETED)
  // ──────────────────────────────────────────────────────────────

  // Cas 1 — Solde dû: client a la voiture (start_date passé, ACTIVE/COMPLETED, encore dû)
  const { data: activeUnpaid } = await supabase
    .from('bookings')
    .select('id, client_name, client_phone, final_price, paid_amount, payment_status, created_at, start_date, end_date, car_id, currency, cars(name)')
    .in('payment_status', ['UNPAID', 'PENDING', 'PARTIAL'])
    .in('status', ['ACTIVE', 'COMPLETED'])
    .lte('start_date', today)
    .order('start_date', { ascending: true });

  // Cas 2 — Acompte manquant: client CONFIRMED, start_date dans 3 jours ou moins, aucun paiement
  const threeDaysFromNow = new Date();
  threeDaysFromNow.setDate(threeDaysFromNow.getDate() + 3);
  const threeDaysStr = threeDaysFromNow.toISOString().slice(0, 10);

  const { data: pendingNoDeposit } = await supabase
    .from('bookings')
    .select('id, client_name, client_phone, final_price, paid_amount, payment_status, created_at, start_date, end_date, cars(name)')
    .eq('payment_status', 'PENDING')
    .eq('paid_amount', 0)
    .eq('status', 'CONFIRMED')
    .gt('start_date', today)
    .lte('start_date', threeDaysStr)
    .order('start_date', { ascending: true });

  const now = new Date();
  let soldeCount = 0;
  let acompteCount = 0;
  let urgentCount = 0;

  // ── Traitement des SOLDES DÛS (voiture déjà remise) ──────────
  for (const booking of (activeUnpaid ?? []) as any[]) {
    const bookingId   = booking.id as string;
    const clientName  = booking.client_name as string;
    const clientPhone = booking.client_phone as string | null;
    const carName     = (booking.cars as any)?.name ?? 'Véhicule';
    const total       = Number(booking.final_price ?? 0);
    const paid        = paidOf(booking);
    const remaining   = total - paid;
    const startDate   = booking.start_date as string;
    const daysWithCar = Math.floor((now.getTime() - new Date(startDate).getTime()) / 86_400_000);

    if (remaining <= 0) continue;

    const { data: logs } = await supabase
      .from('relance_logs')
      .select('attempt, sent_at')
      .eq('booking_id', bookingId)
      .order('attempt', { ascending: true });

    const existingAttempts = (logs ?? []) as Array<{ attempt: number; sent_at: string }>;
    const attempt1Log = existingAttempts.find(l => l.attempt === 1);
    const attempt2Log = existingAttempts.find(l => l.attempt === 2);

    if (!attempt1Log) {
      // Première alerte solde (J+0 à J+1 après remise clés)
      const waMsg = generateSoldeMessage(clientName, remaining, carName, 1, daysWithCar, booking.car_id, booking.currency);
      const tgMsg = buildTelegramSolde(clientName, clientPhone, carName, remaining, total, paid, 1, daysWithCar, startDate, waMsg);
      emitProactive(`💰 Solde impayé — ${clientName} — ${remaining}€ (${carName})`, 'alert', stripTgMd(tgMsg), 'kouider', 'bookings');
      await supabase.from('relance_logs').insert({
        booking_id: bookingId, client_name: clientName, client_phone: clientPhone,
        car_name: carName, amount_due: remaining, attempt: 1,
        sent_at: now.toISOString(), whatsapp_msg: waMsg, status: 'sent',
      });
      soldeCount++;
      console.log(`[job:unpaid-reminder] Solde J+${daysWithCar} → ${clientName} (${remaining}€)`);

    } else if (attempt1Log && !attempt2Log) {
      const hoursSince1 = (now.getTime() - new Date(attempt1Log.sent_at).getTime()) / 3_600_000;
      if (hoursSince1 >= 24) {
        const waMsg = generateSoldeMessage(clientName, remaining, carName, 2, daysWithCar, booking.car_id, booking.currency);
        const tgMsg = buildTelegramSolde(clientName, clientPhone, carName, remaining, total, paid, 2, daysWithCar, startDate, waMsg);
        emitProactive(`🔔 Relance 2 — ${clientName} — ${remaining}€ toujours dû (${carName})`, 'alert', stripTgMd(tgMsg));
        emitProactive(
          `⚠️ Solde impayé — ${clientName} — ${carName} — ${remaining}€ (2ème rappel)`,
          'alert',
          `⚠️ Solde toujours impayé après 2 rappels\n${clientName} — ${carName}\nMontant dû : ${remaining}€\nKouider gère la relance.`,
          'houari',
        );
        await supabase.from('relance_logs').insert({
          booking_id: bookingId, client_name: clientName, client_phone: clientPhone,
          car_name: carName, amount_due: remaining, attempt: 2,
          sent_at: now.toISOString(), whatsapp_msg: waMsg, status: 'sent',
        });
        soldeCount++;
        console.log(`[job:unpaid-reminder] Solde relance 2 → ${clientName}`);
      }

    } else if (attempt1Log && attempt2Log) {
      const hoursSince2 = (now.getTime() - new Date(attempt2Log.sent_at).getTime()) / 3_600_000;
      if (hoursSince2 >= 24) {
        const urgentMsg = [
          `🔴 SOLDE NON ENCAISSÉ — ${daysWithCar}j après remise clés`,
          `${clientName} — ${carName} — ${remaining}€ restant`,
          `2 rappels envoyés — aucun règlement. Contacte ce client directement.`,
        ].join('\n');
        emitProactive(`🔴 URGENT — ${clientName} — ${remaining}€ non encaissé après ${daysWithCar}j`, 'alert', urgentMsg, 'kouider', 'bookings');
        await autoCall(`unpaid-urgent:${clientName}:${carName}`, `${clientName} n'a toujours pas payé le solde de ${remaining} euros pour la ${carName}, après deux rappels. Il faut le contacter directement.`);
        emitProactive(
          `🔴 URGENT — ${clientName} — ${remaining}€ non encaissé (${daysWithCar}j) — ${carName}`,
          'alert',
          `🔴 IMPAYÉ URGENT\n${clientName} — ${carName}\nMontant : ${remaining}€ depuis ${daysWithCar} jours\nKouider va le contacter directement.`,
          'houari',
        );
        await supabase.from('relance_logs').update({ sent_at: now.toISOString(), status: 'urgent' })
          .eq('booking_id', bookingId).eq('attempt', 2);
        urgentCount++;
      }
    }
  }

  // ── Traitement des ACOMPTES MANQUANTS (arrive dans ≤ 3 jours, 0€ payé) ─
  for (const booking of (pendingNoDeposit ?? []) as any[]) {
    const clientName  = booking.client_name as string;
    const clientPhone = booking.client_phone as string | null;
    const carName     = (booking.cars as any)?.name ?? 'Véhicule';
    const total       = Number(booking.final_price ?? 0);
    const startDate   = booking.start_date as string;
    const daysLeft    = Math.ceil((new Date(startDate).getTime() - now.getTime()) / 86_400_000);

    const { data: logs } = await supabase
      .from('relance_logs').select('attempt').eq('booking_id', booking.id as string);

    if ((logs ?? []).length > 0) continue; // déjà alerté

    const acompteMsg = [
      `⚠️ ACOMPTE MANQUANT — ${clientName} arrive dans ${daysLeft}j`,
      `${carName} — ${total}€ total — 0€ reçu`,
      `Confirme la réservation avec ce client.`,
    ].join('\n');
    emitProactive(`⚠️ Acompte manquant — ${clientName} (${carName}) — arrive dans ${daysLeft}j`, 'alert', acompteMsg);

    await supabase.from('relance_logs').insert({
      booking_id: booking.id as string, client_name: clientName, client_phone: clientPhone,
      car_name: carName, amount_due: total, attempt: 0,
      sent_at: now.toISOString(), whatsapp_msg: '', status: 'acompte_alert',
    });
    acompteCount++;
    console.log(`[job:unpaid-reminder] Acompte manquant → ${clientName} (arrive le ${startDate})`);
  }

  const total_actions = soldeCount + acompteCount + urgentCount;
  console.log(`[job:unpaid-reminder] ✅ Terminé: ${soldeCount} solde(s) | ${acompteCount} acompte(s) manquant(s) | ${urgentCount} urgent(s)`);
  if (total_actions > 0) {
    emitProactive(
      `${total_actions} rappel(s) paiement envoyé(s).`,
      'reminder',
      `🔔 Rappels paiement:\n  • ${soldeCount} solde(s) à encaisser\n  • ${acompteCount} acompte(s) manquant(s)\n  • ${urgentCount} urgent(s)`,
    );
  } else {
    console.log('[job:unpaid-reminder] ℹ️ Aucune action nécessaire.');
  }
}

export function generateSoldeMessage(
  clientName: string,
  remaining: number,
  carName: string,
  attempt: 1 | 2,
  daysWithCar: number,
  carId?: string | null,
  currency?: string | null,
): string {
  const due = money(remaining, currency === 'DZD' ? 'DZD' : 'EUR'), sign = carPlace('Fik Conciergerie Oran', carId);
  if (attempt === 1) {
    return `Bonjour ${clientName} 👋\n\nNous espérons que vous profitez bien du *${carName}*.\n\nLe solde restant de *${due}* est à régler dès que possible.\n\nMerci de votre confiance 🙏\n\n📞 ${sign}`;
  } else {
    return `Bonjour ${clientName},\n\nNous vous rappelons que le solde de *${due}* pour le *${carName}* (${daysWithCar}j de location) n'a pas encore été réglé.\n\nMerci de régulariser rapidement.\n\n📞 ${sign}`;
  }
}

function buildTelegramSolde(
  clientName: string,
  clientPhone: string | null,
  carName: string,
  remaining: number,
  total: number,
  paid: number,
  attempt: 1 | 2,
  daysWithCar: number,
  startDate: string,
  waMsg: string,
): string {
  const emoji   = attempt === 1 ? '🟡' : '🔴';
  const label   = attempt === 1 ? 'Solde à encaisser' : '⚠️ Rappel solde — 2ème';

  return [
    `${emoji} *${label}*`,
    ``,
    `👤 *${clientName}*`,
    `🚗 ${carName} (remis le ${startDate})`,
    `💰 Total: ${total}€ | Payé: ${paid}€ | *Solde: ${remaining}€*`,
    `📅 Voiture en sa possession depuis ${daysWithCar}j`,
    `📱 ${clientPhone ?? 'Pas de téléphone'}`,
    ``,
    `📋 *Message WhatsApp à copier:*`,
    `\`\`\``,
    waMsg,
    `\`\`\``,
  ].join('\n');
}

// ── 4a. Alerte retards de retour ─────────────────────────────
export async function jobLateReturnAlert(_job: Job): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);

  const { data: overdue } = await supabase
    .from('bookings')
    .select('id, client_name, client_phone, end_date, final_price, cars(name)')
    .in('status', ['CONFIRMED', 'ACTIVE'])
    .lt('end_date', today)
    .order('end_date', { ascending: true });

  if (!overdue?.length) {
    console.log('[job:late-return] ✅ Aucun retard');
    return;
  }

  for (const b of overdue as any[]) {
    const bookingLock = `job:late-return:sent:${b.id as string}:${today}`;
    const acquired = await kv.set(bookingLock, '1', 'EX', 86400, 'NX');
    if (!acquired) { console.log(`[job:late-return] SKIP dup: ${b.id as string}`); continue; }

    const daysLate = Math.floor(
      (new Date(today).getTime() - new Date(b.end_date as string).getTime()) / 86_400_000
    );
    const carName = (b.cars as any)?.name ?? 'Véhicule';

    const lateMsg = [
      `🚨 RETARD DE RETOUR — ${daysLate} jour(s)`,
      `${b.client_name} — ${carName}`,
      `Devait rendre le ${b.end_date} — Contacte ce client immédiatement.`,
    ].join('\n');
    emitProactive(`🚨 Retard ${daysLate}j — ${b.client_name} (${carName}) — Contact urgent !`, 'alert', lateMsg, 'kouider', 'fleet');
    await autoCall(`late-return:${b.id as string}`, `${b.client_name} n'a pas rendu la ${carName}. Il devait la rendre le ${b.end_date}, ça fait ${daysLate} jour${daysLate > 1 ? 's' : ''} de retard. Il faut l'appeler.`);
  }

  const overdueList = (overdue as any[]).map((b: any) => {
    const daysLate = Math.floor((new Date().getTime() - new Date(b.end_date as string).getTime()) / 86_400_000);
    return `  • ${b.client_name} — ${(b.cars as any)?.name ?? '?'} (+${daysLate}j de retard, devait rendre le ${b.end_date})`;
  }).join('\n');
  emitProactive(
    `Alerte retard ! ${overdue.length} véhicule${overdue.length > 1 ? 's' : ''} pas encore rendu${overdue.length > 1 ? 's' : ''}. Contacte tes clients.`,
    'alert',
    `🚨 RETARD DE RETOUR — ${overdue.length} véhicule(s)\n\n${overdueList}\n\nContacte ces clients immédiatement.`,
  );
  // Houari : ses véhicules sont retenus — il doit savoir
  emitProactive(
    `🚨 ${overdue.length} véhicule(s) pas encore rendu(s) — retard signalé à Kouider`,
    'alert',
    `🚨 RETARD DE RETOUR — ${overdue.length} véhicule(s)\n\n${overdueList}\n\nKouider a été alerté pour récupérer les véhicules.`,
    'houari',
  );
  console.log(`[job:late-return] ${overdue.length} véhicule(s) en retard détecté(s)`);
}

// ── 4b. Détection anomalies financières ──────────────────────
export async function jobCheckAnomalies(_job: Job): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const dayLock = `job:check-anomalies:sent:${today}`;
  const acq = await kv.set(dayLock, '1', 'EX', 86400, 'NX');
  if (!acq) {
    console.log('[job:anomalies] SKIP — already ran today');
    emitProactive('Vérification anomalies déjà effectuée aujourd\'hui.', 'info', '✅ Vérification anomalies financières déjà effectuée aujourd\'hui.');
    return;
  }
  try {
    const { checkAnomalies } = await import('../../integrations/phase5-finance.js');
    const result = await checkAnomalies();
    if (result && !result.includes('Aucune anomalie')) {
      emitProactive(
        `Anomalies financières détectées.`,
        'alert',
        `⚠️ Anomalies financières:\n\n${stripTgMd(result)}`,
      );
    } else {
      console.log('[job:anomalies] ✅ Aucune anomalie financière');
    }
    console.log('[job:anomalies] check done');
  } catch (err) {
    console.error('[job:anomalies] error:', err instanceof Error ? err.message : String(err));
  }
}

// ── 5. Rapport hebdo lundi 8h ─────────────────────────────────
export async function jobWeeklyReport(_job: Job): Promise<void> {
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);

  const { data: bookings } = await supabase
    .from('bookings').select('id, client_name, final_price, status, cars(name)')
    .gte('created_at', weekAgo.toISOString());

  const all       = (bookings ?? []) as unknown as Array<{ final_price: number; status: string; cars?: { name: string } }>;
  const confirmed = all.filter(b => ['CONFIRMED', 'ACTIVE', 'COMPLETED'].includes(b.status));
  const revenue   = confirmed.reduce((s, b) => s + (b.final_price ?? 0), 0);

  const carCount: Record<string, number> = {};
  for (const b of confirmed) {
    const n = b.cars?.name ?? '?';
    carCount[n] = (carCount[n] ?? 0) + 1;
  }
  const topCars = Object.entries(carCount)
    .sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([n, c]) => `  • ${n}: ${c} rés.`).join('\n');

  // Finance du mois
  const finance = await getFinancialReport(new Date().getFullYear(), new Date().getMonth() + 1).catch(() => null);

  // Site : les vraies personnes seulement (28/12 : « 1000 pages vues, 506 visiteurs » = surtout des robots, et l'ancienne adresse du site)
  let siteSection = '';
  try {
    const { periodTraffic } = await import('../../integrations/site-traffic.js');
    const [t, vues, cars] = await Promise.all([
      periodTraffic(7),
      supabase.from('page_views').select('page, session_id').eq('visitor', 'visiteur').like('page', '/cars/%').gte('created_at', weekAgo.toISOString()),
      supabase.from('cars').select('id, name'),
    ]);
    const names = new Map(((cars.data ?? []) as Array<{ id: string; name: string }>).map(c => [c.id, c.name]));
    const seen: Record<string, Set<string>> = {};
    for (const v of (vues.data ?? []) as Array<{ page: string; session_id: string | null }>) {
      const n = names.get(v.page.split('?')[0]!.split('/')[2] ?? '');
      if (n) (seen[n] ??= new Set()).add(v.session_id ?? v.page);
    }
    const topViews = Object.entries(seen).sort((a, b) => b[1].size - a[1].size).slice(0, 3).map(([n, x]) => `  • ${n} : ${x.size}`).join('\n');
    siteSection = [
      `\n🌐 fikconciergerie.com, sans les robots ni nous :`,
      `  👁️ Visiteurs : ${t.visitors}${t.google ? `, dont ${t.google} venus de Google` : ''}`,
      `  💬 Ils ont écrit ou appelé : ${t.contact + t.sent}`,
      topViews ? `  🔥 Voitures les plus regardées :\n${topViews}` : '',
    ].filter(Boolean).join('\n');
  } catch { siteSection = ''; }

  // Aucune location notée = voulu (20/12) : ce rapport n'en parle pas non plus
  const { rentalsQuiet } = await import('../../integrations/rentals-quiet.js');
  const quiet = !all.length && await rentalsQuiet().catch(() => false);
  if (quiet && !siteSection) { console.log('[job:weekly-report] rien à dire'); return; }
  const report = [
    `📊 *Ta semaine FIK, ${new Date().toLocaleDateString('fr-FR')}*`,
    ...(quiet ? [] : [
      `📅 Réservations : ${all.length} (${confirmed.length} confirmées)`,
      `💰 Revenus : ${revenue} €`,
      finance ? `💼 Ton bénéfice ce mois : ${finance.kouiderProfit} €` : '',
      topCars ? `🚗 Les plus louées :\n${topCars}` : '',
    ]),
    siteSection,
  ].filter(Boolean).join('\n');

  emitProactive(quiet ? 'Ta semaine sur le site FIK' : `Rapport hebdo — ${confirmed.length} rés. / ${revenue}€`, 'info', stripTgMd(report));
  console.log('[job:weekly-report] sent');
}

// ── 6. Détection patterns (lundi avec rapport hebdo) ─────────
export async function jobPatternDetection(_job: Job): Promise<void> {
  const threeMonthsAgo = new Date();
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);

  const { data: bookings } = await supabase
    .from('bookings')
    .select('client_name, client_phone, car_id, start_date, status, cars(name)')
    .in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED'])
    .gte('start_date', threeMonthsAgo.toISOString().slice(0, 10));

  if (!bookings?.length) return;

  const all = bookings as unknown as Array<{
    client_name: string; client_phone?: string; car_id: string;
    start_date: string; cars?: { name: string };
  }>;

  // Pattern 1: clients qui louent en juillet
  const julyBookers: Record<string, number> = {};
  for (const b of all) {
    if (new Date(b.start_date).getMonth() === 6) {
      julyBookers[b.client_name] = (julyBookers[b.client_name] ?? 0) + 1;
    }
  }

  // Pattern 2: véhicules demandés le week-end
  const weekendCars: Record<string, number> = {};
  for (const b of all) {
    const day = new Date(b.start_date).getDay();
    if (day === 5 || day === 6 || day === 0) {
      const car = b.cars?.name ?? b.car_id;
      weekendCars[car] = (weekendCars[car] ?? 0) + 1;
    }
  }

  // Pattern 3: jours les plus actifs
  const dayCount: Record<number, number> = {};
  for (const b of all) {
    const day = new Date(b.start_date).getDay();
    dayCount[day] = (dayCount[day] ?? 0) + 1;
  }
  const dayNames = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const topDay = Object.entries(dayCount).sort((a, b) => b[1] - a[1])[0];

  const lines: string[] = ['📈 *Patterns détectés (3 derniers mois):*', ''];

  const topJuly = Object.entries(julyBookers).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (topJuly.length) {
    lines.push('🏖 *Clients récurrents juillet:*');
    topJuly.forEach(([name, count]) => lines.push(`  • ${name}: ${count} location(s)`));
    lines.push('');
  }

  const topWeekend = Object.entries(weekendCars).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (topWeekend.length) {
    lines.push('🗓 *Véhicules les plus demandés le week-end:*');
    topWeekend.forEach(([car, count]) => lines.push(`  • ${car}: ${count}x`));
    lines.push('');
  }

  if (topDay) {
    lines.push(`📅 *Jour le plus actif:* ${dayNames[Number(topDay[0])]} (${topDay[1]} réservations)`);
  }

  emitProactive('Patterns détectés sur les 3 derniers mois.', 'info', stripTgMd(lines.join('\n')), 'kouider');
  console.log('[job:pattern-detection] sent');
}

// ── Veille concurrents — lundi + jeudi 11h ───────────────────
export async function jobCompetitorWatch(_job: Job): Promise<void> {
  console.log('[job:competitor-watch] Démarrage veille concurrence...');
  try {
    const { multiProviderWebSearch } = await import('../../integrations/web-search-provider.js');

    // 10 recherches parallèles — sources diversifiées (DDG + Bing + Google API)
    const SEARCH_QUERIES = [
      // Concurrents — découverte via recherche réelle
      'meilleures agences location voiture oran algerie avis 2025',
      'agence location voiture oran algerie avis google maps tarifs',
      // TikTok — pages indexées par moteurs de recherche
      'tiktok #locationoran #locationvoitureoran location voiture algerie',
      'tiktok location voiture oran hashtag viral 2025',
      // Facebook/Instagram — plus accessibles que TikTok
      'location voiture oran facebook promo tarifs 2025',
      'location voiture oran instagram pas cher mre été 2025',
      // YouTube — bien indexé
      'youtube location voiture oran algerie 2025',
      // Aéroport + MRE — segment fort Fik Conciergerie
      'location voiture aeroport ahmed ben bella oran algerie prix',
      'location voiture oran mre été 2025 tarifs pas cher',
      // Prix marché
      'location auto oran algerie tarif comparaison prix journalier',
    ];

    const searchResults = await Promise.allSettled(
      SEARCH_QUERIES.map(q => multiProviderWebSearch(q).then(r => ({ q, text: r.text, source: r.source, chars: r.results_count }))),
    );

    const results = searchResults
      .map((r, i) => {
        if (r.status === 'rejected') return `[${SEARCH_QUERIES[i]}]\n❌ Erreur recherche`;
        const { q, text, source, chars } = r.value;
        const preview = text.slice(0, 1000);
        return `[${q}] (source:${source} results:${chars})\n${preview}`;
      });

    // Filtrer les résultats vides
    const validResults = results.filter(r => !r.includes('NO_DATA') && r.length > 80);
    console.log(`[job:competitor-watch] ${validResults.length}/${SEARCH_QUERIES.length} recherches avec données`);

    const { formatPricingTable } = await import('../../config/pricing.js');
    const pricing = formatPricingTable();

    const { data: carsRaw } = await supabase.from('cars').select('name, resale_price').eq('available', true);
    const availableNames = (carsRaw ?? []).map((c: any) => `${(c as { name: string; resale_price: number }).name} (${(c as { name: string; resale_price: number }).resale_price}€/j)`).join(', ');

    const hasRealData = validResults.length >= 2;
    const dataLabel = `${validResults.length}/${SEARCH_QUERIES.length} sources avec données réelles`;

    const analysis = await chat([{
      role: 'user',
      content: `Tu es Dzaryx, assistant IA de Fik Conciergerie Oran.
Analyse la concurrence location voiture Oran pour cette semaine.
RÈGLE ABSOLUE: cite uniquement des faits extraits des données ci-dessous. N'invente AUCUN chiffre, concurrent, hashtag ou prix.
Si une section manque de données, écris "données non disponibles cette semaine" pour cette section.

DONNÉES COLLECTÉES (${dataLabel}):
${validResults.length > 0 ? validResults.join('\n\n---\n\n') : '⚠️ Aucune donnée concrète récupérée cette semaine.'}

NOS PRIX (prix Kouider — source interne):
${pricing}

NOS VOITURES DISPONIBLES: ${availableNames || 'Toute la flotte'}

Rapport pour Telegram (markdown, 12 lignes max):

🕵️ **CONCURRENTS DÉTECTÉS**
(noms réels trouvés dans les données — sinon "aucun concurrent identifié cette semaine")

💰 **PRIX CONCURRENTS TROUVÉS**
(chiffres exacts des données — sinon "prix non disponibles")

📱 **HASHTAGS & TENDANCES RÉELS**
(hashtags ou tendances trouvés dans les données — ex: #locationoran, #mre2025 — sinon "non disponible")

⚡ **ACTION IMMÉDIATE**
(une action basée sur les données — si pas de données, basée sur notre positionnement prix)`,
    }], undefined);

    const msg = [
      `🕵️ *VEILLE CONCURRENCE — ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}*`,
      hasRealData ? `📊 _${dataLabel}_` : `⚠️ _Données limitées cette semaine (${dataLabel})_`,
      ``,
      analysis.text,
      ``,
      `💡 _Dis "analyse la concurrence" ou "vidéo concurrence" pour aller plus loin._`,
    ].join('\n');

    emitProactive(`Veille concurrence — ${new Date().toLocaleDateString('fr-FR')}.`, 'info', stripTgMd(msg), 'kouider');
    console.log('[job:competitor-watch] ✅ Rapport envoyé');
  } catch (err) {
    console.error('[job:competitor-watch] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── P13 — Business Intelligence jobs ─────────────────────────

export async function jobBIDaily(_job: Job): Promise<void> {
  console.log('[job:bi-daily] Démarrage rapport BI quotidien...');

  const today   = new Date().toISOString().slice(0, 10);
  const dayLock = `job:bi-daily:sent:${today}`;
  const acquired = await kv.set(dayLock, '1', 'EX', 86400, 'NX');
  if (!acquired) {
    console.log('[job:bi-daily] SKIP — already sent today');
    emitProactive('Rapport BI quotidien déjà envoyé aujourd\'hui.', 'info', '✅ Rapport BI quotidien déjà envoyé aujourd\'hui.', 'kouider');
    return;
  }

  try {
    const { runBIEngine } = await import('../../bi/bi-engine.js');
    await runBIEngine(true);
    console.log('[job:bi-daily] ✅ Rapport BI envoyé');
  } catch (err) {
    console.error('[job:bi-daily] ❌', err instanceof Error ? err.message : String(err));
  }
}

export async function jobBIReminders(_job: Job): Promise<void> {
  try {
    const { getSmartReminders } = await import('../../bi/smart-reminders.js');
    const reminders = await getSmartReminders();
    // Chaque rappel ne part QU'UNE FOIS (avant : la même alerte toutes les 30 min, même après « tout est prêt »)
    const { redis } = await import('../queue.js');
    const shown = new Set([
      ...await redis.smembers('reminders:pushed:kouider').catch(() => [] as string[]),
      ...await redis.smembers('reminders:dismissed:kouider').catch(() => [] as string[]),
    ]);
    const highPri   = reminders.filter(r => r.priority === 'HIGH' && !shown.has(r.id));
    if (highPri.length) {
      for (const r of highPri) await redis.sadd('reminders:pushed:kouider', r.id).catch(() => {});
      await redis.expire('reminders:pushed:kouider', 4 * 86_400).catch(() => {});
    }
    if (!highPri.length) {
      console.log('[job:bi-reminders] ℹ️ Aucune alerte haute priorité');
      return;
    }

    // Push to mobile app — full list for chat, short summary for push notif
    const mostUrgent = highPri[0];
    if (mostUrgent) {
      const allAlerts = highPri.map(r => `  • ${r.message} — ${r.action}`).join('\n');
      emitProactive(
        `${mostUrgent.message} — ${mostUrgent.action}`,
        'alert',
        `⚡ ${highPri.length} alerte(s) haute priorité\n\n${allAlerts}`,
        'kouider',
      );
    }

    console.log(`[job:bi-reminders] ✅ ${highPri.length} alerte(s) HIGH envoyées + push mobile`);
  } catch (err) {
    console.error('[job:bi-reminders] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Veille Anthropic — chaque dimanche 10h ────────────────────
export async function jobAnthropicWatch(_job: Job): Promise<void> {
  try {
    // Fetch release notes + SDK changelog via Jina.ai
    const [releaseNotes, sdkChangelog] = await Promise.all([
      axios.get('https://r.jina.ai/https://docs.anthropic.com/en/release-notes/overview', {
        headers: { 'Accept': 'text/plain', 'X-Retain-Images': 'none' },
        timeout: 20_000,
      }).then((r: { data: unknown }) => (typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 3000)),
      axios.get('https://r.jina.ai/https://github.com/anthropics/anthropic-sdk-node/blob/main/CHANGELOG.md', {
        headers: { 'Accept': 'text/plain', 'X-Retain-Images': 'none' },
        timeout: 20_000,
      }).then((r: { data: unknown }) => (typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 2000)),
    ]);

    const analysis = await chat([{
      role: 'user',
      content: `Tu es Dzaryx, assistant IA de Fik Conciergerie Oran.
Analyse ces nouveautés Anthropic/Claude et identifie ce qui peut CONCRÈTEMENT améliorer tes capacités.

RELEASE NOTES ANTHROPIC:
${releaseNotes}

SDK CHANGELOG:
${sdkChangelog}

Réponds en français, format court:
1. Liste les 2-3 nouveautés les plus utiles pour toi (nouveau modèle, nouvelle fonctionnalité API, amélioration)
2. Pour chacune: ce que ça changerait concrètement pour Kouider
3. Effort estimé: Facile/Moyen/Complexe

Si rien de nouveau ou utile: dis-le clairement en une phrase.`,
    }], undefined);

    const msg = `🤖 *Veille Anthropic hebdomadaire*\n\n${analysis.text}\n\n_Réponds "go" + numéro pour que j'implémente._`;
    emitProactive('Veille Anthropic hebdo — nouvelles fonctionnalités Claude.', 'info', stripTgMd(msg), 'kouider');
    console.log('[job:anthropic-watch] ✅ Rapport envoyé');
  } catch (err) {
    console.error('[job:anthropic-watch] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Claude API Cost Monitor (daily check at 20h) ──────────────────────────────
export async function jobClaudeCostMonitor(_job: Job): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const lockKey = `job:claude-cost:sent:${today}`;
  const lock = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
  if (!lock) {
    emitProactive('Rapport coûts Claude API déjà envoyé aujourd\'hui.', 'info', '✅ Rapport coûts Claude API déjà envoyé aujourd\'hui.', 'kouider');
    return;
  }

  try {
    const report = await getDailyCostReport();
    if (report.totalUSD < 0.10) {
      emitProactive(`Coûts Claude API faibles aujourd'hui — $${report.totalUSD.toFixed(3)}.`, 'info', `✅ Coûts Claude API aujourd'hui : $${report.totalUSD.toFixed(3)} (en dessous du seuil de $0.10).`, 'kouider');
      return;
    }

    const lines: string[] = [`💰 *Coûts Claude API — ${today}*`, `Total: *$${report.totalUSD.toFixed(3)}*`];
    for (const [model, data] of Object.entries(report.breakdown)) {
      const short = model.replace('claude-', '').replace(/-4-\d$/, '');
      const inK  = Math.round(data.inputTokens  / 1000);
      const outK = Math.round(data.outputTokens / 1000);
      const crK  = Math.round(data.cacheReadTokens / 1000);
      lines.push(`• ${short}: ${inK}k in / ${outK}k out / ${crK}k cached = $${data.costUSD.toFixed(3)}`);
    }

    if (report.alertTriggered) {
      lines.push(`\n⚠️ *Alerte seuil $5 dépassé* — vérifier l'usage`);
      emitProactive(`Alerte coût Claude API: $${report.totalUSD.toFixed(2)} aujourd'hui. Seuil $5 dépassé.`, 'alert', stripTgMd(lines.join('\n')), 'kouider');
    }

    console.log(`[job:claude-cost] ✅ Rapport envoyé — $${report.totalUSD.toFixed(3)}`);
  } catch (err) {
    console.error('[job:claude-cost] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Client relance — clients n'ayant pas loué depuis 30+ jours ─────────────────
export async function jobClientRelance(_job: Job): Promise<void> {
  // 22/12 : « 2 client(s) n'ont pas loué depuis 30+ jours » est parti alors qu'aucune location n'est notée exprès (rentals-quiet.ts)
  if (await import('../../integrations/rentals-quiet.js').then(m => m.rentalsQuiet()).catch(() => false)) { console.log('[job:client-relance] silence (rentals-quiet)'); return; }
  const today = new Date().toISOString().slice(0, 10);
  const lockKey = `job:client-relance:sent:${today}`;
  const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
  if (!acquired) {
    return;   // déjà fait aujourd'hui : rien à lui dire
  }

  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const sixtyDaysAgo  = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);

    // Clients avec dernière location entre 30 et 60 jours (actifs mais inactifs récemment)
    const { data: bookings, error } = await supabase
      .from('bookings')
      .select('client_name, client_phone, end_date, cars(name)')
      .in('status', ['CONFIRMED', 'COMPLETED', 'ACTIVE'])
      .gte('end_date', sixtyDaysAgo)
      .lte('end_date', thirtyDaysAgo)
      .order('end_date', { ascending: false });

    if (error || !bookings?.length) {
      console.log('[job:client-relance] Aucun client à relancer');
      return;
    }

    // Dédupliquer par client_phone — garder la dernière location seulement
    const seen = new Set<string>();
    const toRelance: Array<{ name: string; phone: string; carName: string; endDate: string }> = [];

    for (const b of bookings) {
      const phone = (b as any).client_phone ?? 'inconnu';
      if (seen.has(phone)) continue;
      seen.add(phone);
      toRelance.push({
        name:    (b as any).client_name,
        phone,
        carName: (b as any).cars?.name ?? 'un véhicule',
        endDate: (b as any).end_date,
      });
      if (toRelance.length >= 5) break; // max 5 alertes par jour
    }

    if (toRelance.length === 0) return;

    const lines = [
      `🔔 *Relance clients — ${toRelance.length} client(s) à recontacter*\n`,
      ...toRelance.map(c => {
        const days = Math.floor((Date.now() - new Date(c.endDate).getTime()) / 86400000);
        return `• *${c.name}* (${c.phone}) — dernière location: ${c.carName}, il y a ${days} jours`;
      }),
      `\n💡 _Pense à les contacter pour les fidéliser ou proposer une promo._`,
    ];

    emitProactive(`${toRelance.length} client(s) n'ont pas loué depuis 30+ jours. Pense à les relancer !`, 'alert', stripTgMd(lines.join('\n')), 'kouider');
    console.log(`[job:client-relance] ✅ ${toRelance.length} client(s) signalés`);
  } catch (err) {
    console.error('[job:client-relance] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 21. Taux d'utilisation véhicules — rapport hebdo samedi 9h ────────────────
export async function jobVehicleUtilization(_job: Job): Promise<void> {
  try {
    const today   = new Date().toISOString().slice(0, 10);
    const lockKey = `job:vehicle-utilization:sent:${today}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
    if (!acquired) {
      emitProactive('Rapport utilisation parc déjà envoyé aujourd\'hui.', 'info', '✅ Rapport utilisation parc déjà envoyé aujourd\'hui.', 'kouider');
      return;
    }

    const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

    // Fetch all bookings from last 30 days
    const { data: bookings } = await supabase
      .from('bookings')
      .select('car_id, start_date, end_date, cars(name)')
      .gte('end_date', since30)
      .neq('status', 'cancelled');

    // Fetch all active cars
    const { data: cars } = await supabase
      .from('cars')
      .select('id, name, status')
      .eq('available', true);

    if (!cars || cars.length === 0) return;

    // Count booked days per car
    const bookedDays: Record<string, number> = {};
    const carNames: Record<string, string>   = {};

    for (const car of cars as Array<{ id: string; name: string }>) {
      bookedDays[car.id] = 0;
      carNames[car.id]   = car.name;
    }

    for (const b of (bookings ?? []) as Array<{ car_id: string; start_date: string; end_date: string }>) {
      if (!(b.car_id in bookedDays)) continue;
      const days  = rentalDays(b.start_date, b.end_date);
      bookedDays[b.car_id] = (bookedDays[b.car_id] ?? 0) + days;
    }

    // Sort by utilization rate descending
    const sorted = Object.entries(bookedDays).sort((a, b) => b[1] - a[1]);
    const total  = 30;

    const lines: string[] = [
      `🚗 *Taux d'utilisation du parc — 30 derniers jours*\n`,
      ...sorted.map(([id, days]) => {
        const rate = Math.round((days / total) * 100);
        const bar  = '█'.repeat(Math.floor(rate / 10)) + '░'.repeat(10 - Math.floor(rate / 10));
        const hint = rate < 30 ? ' ⚠️ sous-utilisé' : rate >= 80 ? ' ✅ excellent' : '';
        return `• *${carNames[id] ?? id}* — ${bar} ${rate}%${hint}`;
      }),
    ];

    // Identify idle cars (< 20% utilization)
    const idle = sorted.filter(([, d]) => d < 6);
    if (idle.length > 0) {
      lines.push(`\n💡 *Suggestions* :`);
      for (const [id, days] of idle) {
        const rate = Math.round((days / total) * 100);
        lines.push(`  — ${carNames[id] ?? id} (${rate}%) : envisage de baisser le tarif ou une promo flash.`);
      }
    }

    emitProactive(`Rapport utilisation parc : ${sorted.length} véhicules analysés sur 30 jours.`, 'info', stripTgMd(lines.join('\n')), 'kouider');
    console.log('[job:vehicle-utilization] ✅ rapport envoyé');
  } catch (err) {
    console.error('[job:vehicle-utilization] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 22. Vérification habitudes Kouider — quotidien 8h15 ───────────────────────
export async function jobHabitCheck(_job: Job): Promise<void> {
  try {
    const now   = new Date();
    const today = now.toISOString().slice(0, 10);
    const lockKey = `job:habit-check:sent:${today}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
    if (!acquired) {
      emitProactive('Rappel habitudes déjà envoyé aujourd\'hui.', 'info', '✅ Rappel habitudes déjà envoyé aujourd\'hui.', 'kouider');
      return;
    }

    const { data: habits } = await supabase
      .from('memory_habits')
      .select('*')
      .eq('active', true)
      .eq('user_id', 'kouider');

    if (!habits || habits.length === 0) return;

    const due: Array<{ name: string; description: string }> = [];
    const hourNow = now.getHours();

    for (const h of habits as Array<{
      habit_name: string;
      description: string;
      schedule_type: string;
      interval_hours?: number;
      last_done_at?: string;
    }>) {
      if (h.schedule_type === 'daily') {
        // Morning check (7h-10h) — always remind
        if (hourNow >= 7 && hourNow <= 10) {
          due.push({ name: h.habit_name, description: h.description });
        }
      } else if (h.schedule_type === 'interval' && h.interval_hours) {
        const lastDone = h.last_done_at ? new Date(h.last_done_at).getTime() : 0;
        const hoursSince = (Date.now() - lastDone) / 3_600_000;
        if (hoursSince >= h.interval_hours) {
          due.push({ name: h.habit_name, description: h.description });
        }
      }
    }

    if (due.length === 0) return;

    const lines = [
      `⭐ *Tes habitudes du jour, Kouider :*\n`,
      ...due.map(h => `• ${h.name} — ${h.description}`),
      `\nBonne journée ! 💪`,
    ];

    emitProactive(`${due.length} habitude(s) à faire aujourd'hui : ${due.map(h => h.name).join(', ')}`, 'reminder', stripTgMd(lines.join('\n')), 'kouider');
    console.log(`[job:habit-check] ✅ ${due.length} habitude(s) rappelées`);
  } catch (err) {
    console.error('[job:habit-check] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 23. Bilan mensuel automatique — 1er du mois 9h ───────────────────────────
export async function jobMonthlyReport(_job: Job): Promise<void> {
  try {
    const now   = new Date();
    const month = now.getMonth() + 1;       // 1–12
    const year  = now.getFullYear();
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear  = month === 1 ? year - 1 : year;

    const lockKey = `job:monthly-report:sent:${prevYear}-${prevMonth}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400 * 32, 'NX');
    if (!acquired) {
      emitProactive('Bilan mensuel déjà envoyé pour ce mois.', 'info', '✅ Bilan mensuel déjà envoyé pour ce mois.');
      return;
    }

    const [finance, { data: bookings }] = await Promise.all([
      getFinancialReport(prevYear, prevMonth).catch(() => null),
      supabase
        .from('bookings')
        .select('id, client_name, payment_status, final_price')
        .gte('start_date', `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`)
        .lt('start_date',  `${year}-${String(month).padStart(2, '0')}-01`),
    ]);

    const allBookings = (bookings ?? []) as Array<{ payment_status: string; final_price: number }>;
    const paid    = allBookings.filter(b => b.payment_status === 'PAID').length;
    const unpaid  = allBookings.filter(b => b.payment_status === 'UNPAID').length;
    const monthName = new Date(prevYear, prevMonth - 1).toLocaleDateString('fr-FR', { month: 'long' });

    const lines = [
      `📊 *Bilan ${monthName} ${prevYear}*\n`,
      `📦 Réservations: ${allBookings.length} (${paid} payées / ${unpaid} impayées)`,
    ];

    if (finance) {
      lines.push(`💵 CA Brut: *${finance.grossCA}€*`);
      lines.push(`💰 Bénéfice Kouider: *${finance.kouiderProfit}€*`);
      // 29/11 : part de CHAQUE propriétaire (Houari Douba aujourd'hui, d'autres partenaires demain)
      lines.push(`📤 Part des propriétaires: ${finance.ownerTotal}€${finance.ownersBreakdown.length > 1 ? ` (${finance.ownersBreakdown.map(o => `${o.name} ${o.total}€`).join(', ')})` : finance.ownersBreakdown[0] ? ` (${finance.ownersBreakdown[0].name})` : ''}`);
      if (finance.missingOwnerPrice > 0) {
        lines.push(`⚠️ ${finance.missingOwnerPrice} résa sans prix proprio — bénéfice partiel`);
      }
    }

    lines.push(`\n💡 _Dzaryx génère automatiquement ce bilan chaque 1er du mois._`);

    emitProactive(`Bilan ${monthName} : ${finance?.kouiderProfit ?? '?'}€ de bénéfice, ${allBookings.length} réservations.`, 'info', stripTgMd(lines.join('\n')));

    // Houari — son bilan propriétaire : SEULEMENT ses voitures (29/11 : plus le total de tous les propriétaires)
    if (finance) {
      const { IS_HOUARI_OWNER } = await import('../../integrations/fik-split.js');
      const hb = finance.ownersBreakdown.filter(o => IS_HOUARI_OWNER(o.name) || o.name === 'Propriétaire');
      const houariOwner = finance.ownersBreakdown.length ? Math.round(hb.reduce((s, o) => s + o.total, 0) * 100) / 100 : finance.ownerTotal;
      const houariLines = [
        `📊 Bilan ${monthName} ${prevYear} — Tes revenus`,
        ``,
        `💰 Revenus propriétaire : ${houariOwner}€`,
        finance.missingOwnerPrice > 0
          ? `⚠️ ${finance.missingOwnerPrice} résa sans ton tarif renseigné — dis à Kouider de compléter.`
          : `✅ Tous les tarifs propriétaire sont renseignés.`,
      ].join('\n');
      emitProactive(
        `Bilan ${monthName} — tes revenus propriétaire : ${houariOwner}€`,
        'info',
        houariLines,
        'houari',
      );
    }
    console.log('[job:monthly-report] ✅ envoyé');
  } catch (err) {
    console.error('[job:monthly-report] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 25. Brain Update — mise à jour hebdomadaire cerveau clients ───────────────
export async function jobClientBrainUpdate(_job: Job): Promise<void> {
  try {
    const today   = new Date().toISOString().slice(0, 10);
    const lockKey = `job:client-brain-update:sent:${today}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
    if (!acquired) {
      console.log('[job:client-brain-update] SKIP — already ran today');
      return;
    }

    const { analyzeAllClients } = await import('../../integrations/client-brain.js');

    console.log('[job:client-brain-update] Démarrage analyse patterns clients...');
    const kouiderCount = await analyzeAllClients('kouider');
    const houariCount  = await analyzeAllClients('houari');
    // 20/12 : message technique reçu à 3 h du matin → journal seulement
    console.log(`[job:client-brain-update] ✅ ${kouiderCount + houariCount} profils mis à jour`);
  } catch (err) {
    console.error('[job:client-brain-update] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 24. Alerte véhicule immobilisé 14+ jours ─────────────────────────────────
export async function jobLongIdleAlert(_job: Job): Promise<void> {
  try {
    const today  = new Date().toISOString().slice(0, 10);
    const lockKey = `job:long-idle:sent:${today}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
    if (!acquired) {
      console.log('[job:long-idle] SKIP — already sent today');
      return;
    }

    const ago14 = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);

    // Cars available now — find last booking end_date
    const { data: cars } = await supabase
      .from('cars')
      .select('id, name')
      .eq('available', true);

    if (!cars || cars.length === 0) return;

    const idle: Array<{ name: string; daysSince: number }> = [];

    for (const car of cars as Array<{ id: string; name: string }>) {
      const { data: lastBooking } = await supabase
        .from('bookings')
        .select('end_date')
        .eq('car_id', car.id)
        .order('end_date', { ascending: false })
        .limit(1)
        .maybeSingle();

      const lastDate = (lastBooking as { end_date?: string } | null)?.end_date;
      if (!lastDate || lastDate < ago14) {
        const days = lastDate
          ? Math.round((Date.now() - new Date(lastDate).getTime()) / 86_400_000)
          : 30;
        idle.push({ name: car.name, daysSince: days });
      }
    }

    if (idle.length === 0) {
      console.log('[job:long-idle] ✅ Aucun véhicule immobilisé');
      return;
    }

    const lines = [
      `🔧 *Véhicules immobilisés ${idle.length > 1 ? `(${idle.length})` : ''} — plus de 14 jours sans location:*\n`,
      ...idle.map(c => `• *${c.name}* — immobilisé depuis ${c.daysSince} jours`),
      `\n💡 _Vérifie l'état mécanique et envisage une promo ou une révision._`,
    ];

    // 16/12 : presque toute la flotte « immobilisée » = locations pas saisies dans FIK (le propriétaire loue aussi de son côté), pas 16 pannes
    if (idle.length >= cars.length * 0.7) { console.log(`[job:long-idle] ${idle.length}/${cars.length} sans location FIK → pas d'alerte`); return; }
    const idleMsg = stripTgMd(lines.join('\n'));
    emitProactive(`${idle.length} véhicule(s) immobilisé(s) 14+ jours : ${idle.map(c => c.name).join(', ')}`, 'alert', idleMsg);
    emitProactive(
      `${idle.length} véhicule(s) sans location depuis 14+ jours : ${idle.map(c => c.name).join(', ')}`,
      'alert',
      idleMsg,
      'houari',
    );
    console.log(`[job:long-idle] ✅ ${idle.length} véhicule(s) signalé(s)`);
  } catch (err) {
    console.error('[job:long-idle] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 26. Alerte départ livraison — rappel depuis position GPS Kouider ──────────
export async function jobDeliveryDepartureAlert(_job: Job): Promise<void> {
  try {
    const now   = new Date();
    const today = now.toISOString().slice(0, 10);
    const hour  = now.getHours();
    // Only run during working hours (7h-21h Algeria time)
    if (hour < 7 || hour > 21) return;

    const { data: bookings } = await supabase
      .from('bookings')
      .select('id, client_name, start_date, car_id')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .gte('start_date', today)
      .lte('start_date', `${today}T23:59:59.999Z`);

    if (!bookings?.length) return;

    // 19/11 : la livraison se fait à Oran (Houari). Kouider en Belgique recevait « X min depuis Bruxelles → aéroport »
    // (l'aéroport de Bruxelles). Seulement quand il est lui-même en Algérie (mode Oran).
    if (!(await import('../../integrations/gps-life.js').then(m => m.oranActive()).catch(() => null))) return;
    const { getLocation } = await import('../../integrations/location.js');
    const kouiderLoc = await getLocation('kouider');
    if (!kouiderLoc) return;

    const { getTravelTime } = await import('../../integrations/maps.js');

    for (const booking of bookings as Array<{ id: string; client_name: string; start_date: string; car_id: string | null }>) {
      if (!isOran(booking.car_id)) continue;   // 20/12 : cette alerte ne sert que s'il est à Oran ; ailleurs, c'est la personne sur place
      const alertKey = `delivery-depart-alert:${booking.id}:${today}`;
      const alreadySent = await kv.get(alertKey);
      if (alreadySent) continue;

      try {
        const travel = await getTravelTime(kouiderLoc.lat, kouiderLoc.lng, 'Aéroport Ahmed Ben Bella, Oran, Algérie');
        const trafficEmoji = travel.traffic === 'heavy' ? '🔴' : travel.traffic === 'light' ? '🟢' : '🟡';
        const cityLabel = kouiderLoc.city ?? kouiderLoc.country;

        const msg = [
          `🚗 Livraison aujourd'hui — ${booking.client_name}`,
          `📍 Depuis ${cityLabel} → ${travel.destination_label}`,
          `⏱ ${travel.travel_time_minutes}min de trajet ${trafficEmoji}`,
          ``,
          `📲 Navigation:`,
          `• Waze: ${travel.waze_link}`,
        ].join('\n');

        const pushTitle = `🚗 Livraison — ${booking.client_name}`;
        const pushBody  = `${travel.travel_time_minutes}min depuis ${cityLabel} → Aéroport`;

        emitProactive(pushBody, 'alert', `${pushTitle}\n\n${msg}`, 'kouider');
        await kv.set(alertKey, '1', 'EX', 86400);
        console.log(`[job:delivery-alert] ✅ alerte envoyée — ${booking.client_name}`);
      } catch (innerErr) {
        console.error('[job:delivery-alert] inner error:', innerErr instanceof Error ? innerErr.message : String(innerErr));
      }
    }
  } catch (err) {
    console.error('[job:delivery-alert] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// ── HOUARI — Notifications propriétaire véhicules ────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

// ── H1. Arrivée client demain — "vérifie que le véhicule est prêt" ────────────
export async function jobHouariArrivalAlert(_job: Job): Promise<void> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const lockKey = `job:houari-arrival:sent:${today}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
    if (!acquired) { console.log('[job:houari-arrival] SKIP — already sent today'); return; }

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);

    const { data: bookings } = await supabase
      .from('bookings')
      .select('id, client_name, start_date, end_date, notes, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .eq('start_date', tomorrowStr)
      .order('start_date', { ascending: true });

    // Kouider 28/10 : « je l'ai déjà préparé, ça sert à rien de me le rappeler » → voiture marquée prête = pas de rappel
    const toCheck = (bookings ?? []).filter(b => !/v[ée]hicule pr[êe]t|voiture pr[êe]te/i.test(String((b as { notes?: string | null }).notes ?? '')));
    if (!toCheck.length) {
      console.log('[job:houari-arrival] Aucune arrivée demain');
      return;
    }

    const lines: string[] = [
      `🚗 Arrivées demain (${tomorrowStr}) — ${toCheck.length} client(s):\n`,
    ];

    for (const b of toCheck as unknown as Array<{ client_name: string; start_date: string; end_date: string; cars?: { name: string } }>) {
      const carName = b.cars?.name ?? 'Véhicule';
      lines.push(`• ${b.client_name} — ${carName} (jusqu'au ${b.end_date})`);
      lines.push(`  ✅ Vérifie que le véhicule est propre et prêt`);
    }

    const msg = lines.join('\n');
    emitProactive(
      `${toCheck.length} arrivée(s) demain — vérifie les véhicules`,
      'reminder',
      msg,
      'houari',
    );
    console.log(`[job:houari-arrival] ✅ ${toCheck.length} arrivée(s) notifiées à Houari`);
  } catch (err) {
    console.error('[job:houari-arrival] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── H2. Retour client demain — "n'oublie pas de récupérer la voiture" ─────────
export async function jobHouariReturnAlert(_job: Job): Promise<void> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const lockKey = `job:houari-return:sent:${today}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
    if (!acquired) { console.log('[job:houari-return] SKIP — already sent today'); return; }

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);

    const { data: bookings } = await supabase
      .from('bookings')
      .select('id, client_name, start_date, end_date, client_phone, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE'])
      .eq('end_date', tomorrowStr)
      .order('end_date', { ascending: true });

    if (!bookings?.length) {
      console.log('[job:houari-return] Aucun retour demain');
      return;
    }

    const lines: string[] = [
      `🔑 Retours demain (${tomorrowStr}) — ${bookings.length} voiture(s):\n`,
    ];

    for (const b of bookings as unknown as Array<{ client_name: string; start_date: string; end_date: string; client_phone?: string; cars?: { name: string } }>) {
      const carName = b.cars?.name ?? 'Véhicule';
      lines.push(`• ${b.client_name} — ${carName}${b.client_phone ? ` (${b.client_phone})` : ''}`);
      lines.push(`  📋 N'oublie pas : récupération + vérification état + carburant + km`);
    }

    const msg = lines.join('\n');
    emitProactive(
      `${bookings.length} retour(s) demain — prépare la récupération`,
      'reminder',
      msg,
      'houari',
    );
    console.log(`[job:houari-return] ✅ ${bookings.length} retour(s) notifiés à Houari`);
  } catch (err) {
    console.error('[job:houari-return] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── H3. Rapport hebdo Houari — ses revenus propriétaire ───────────────────────
export async function jobHouariWeeklyReport(_job: Job): Promise<void> {
  try {
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);

    const { data: bookings } = await supabase
      .from('bookings')
      .select('client_name, start_date, end_date, owner_price_per_day, final_price, status, car_id, cars(name)')
      .in('status', ['CONFIRMED', 'ACTIVE', 'COMPLETED'])
      .gte('created_at', weekAgo.toISOString());
    // 29/11 : seulement les voitures de Houari Douba (un autre partenaire n'apparaît pas dans son rapport)
    const hCars = await (await import('../../integrations/fik-split.js')).houariCarIds();

    const all = (bookings ?? []) as unknown as Array<{
      client_name: string;
      start_date: string;
      end_date: string;
      owner_price_per_day?: number;
      final_price?: number;
      status: string;
      cars?: { name: string };
    }>;

    let houariTotal = 0;
    const details: string[] = [];

    for (const b of all) {
      if (!b.owner_price_per_day) continue;
      if (hCars && !hCars.has(String((b as { car_id?: string }).car_id ?? ''))) continue;
      const nbDays = rentalDays(b.start_date, b.end_date, (b as { nb_days?: number | null }).nb_days);
      const houariCut = b.owner_price_per_day * nbDays;
      houariTotal += houariCut;
      details.push(`  • ${b.client_name} — ${b.cars?.name ?? '?'} (${nbDays}j × ${b.owner_price_per_day}€ = ${houariCut}€)`);
    }

    const dateStr = new Date().toLocaleDateString('fr-FR');
    const lines = [
      `📊 Rapport hebdo — ${dateStr}`,
      ``,
      `💰 Tes revenus cette semaine : ${houariTotal}€`,
      `📦 Locations de tes voitures : ${details.length}`,
      ``,
      details.length > 0 ? `Détail :\n${details.slice(0, 5).join('\n')}` : `Aucune réservation avec tarif propriétaire cette semaine.`,
    ].filter(Boolean).join('\n');

    emitProactive(
      `Rapport hebdo — tes revenus : ${houariTotal}€`,
      'info',
      lines,
      'houari',
    );
    console.log(`[job:houari-weekly] ✅ Rapport envoyé à Houari (${houariTotal}€)`);
  } catch (err) {
    console.error('[job:houari-weekly] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Document Expiry Alert — lundi 9h — passeport/permis expirant dans 30j ─────
export async function jobDocumentExpiryAlert(_job: Job): Promise<void> {
  const week = new Date().toISOString().slice(0, 7) + '-W' + Math.ceil(new Date().getDate() / 7);
  const lockKey = `job:doc-expiry:sent:${week}`;
  const acquired = await kv.set(lockKey, '1', 'EX', 86400 * 7, 'NX');
  if (!acquired) { console.log('[job:doc-expiry] SKIP — already sent this week'); return; }

  try {
    const today = new Date();
    const in30  = new Date(today.getTime() + 30 * 86400000);
    const in7   = new Date(today.getTime() + 7  * 86400000);
    const todayStr = today.toISOString().slice(0, 10);
    const in30Str  = in30.toISOString().slice(0, 10);

    // Fetch bookings with client documents expiring soon
    const { data: bookings } = await supabase
      .from('bookings')
      .select('client_name, client_phone, passport_expiry, license_expiry, start_date, end_date, rented_by')
      .or(`passport_expiry.gte.${todayStr},license_expiry.gte.${todayStr}`)
      .or(`passport_expiry.lte.${in30Str},license_expiry.lte.${in30Str}`)
      .neq('status', 'cancelled')
      .order('start_date', { ascending: true });

    if (!bookings?.length) { console.log('[job:doc-expiry] No expiring documents found'); return; }

    const critical: string[] = [];
    const warning:  string[] = [];

    for (const b of bookings as Array<{
      client_name: string;
      client_phone?: string;
      passport_expiry?: string;
      license_expiry?: string;
      start_date: string;
      end_date: string;
      rented_by?: string;
    }>) {
      const checkDoc = (label: string, expiry?: string) => {
        if (!expiry) return;
        const exp  = new Date(expiry);
        const diff = Math.ceil((exp.getTime() - today.getTime()) / 86400000);
        if (diff < 0) {
          critical.push(`❌ ${b.client_name} — ${label} EXPIRÉ il y a ${Math.abs(diff)}j (${expiry})`);
        } else if (exp <= in7) {
          critical.push(`🚨 ${b.client_name} — ${label} expire dans ${diff}j (${expiry})`);
        } else if (exp <= in30) {
          warning.push(`⚠️ ${b.client_name} — ${label} expire dans ${diff}j (${expiry})`);
        }
      };
      checkDoc('Passeport', b.passport_expiry);
      checkDoc('Permis', b.license_expiry);
    }

    if (critical.length === 0 && warning.length === 0) {
      console.log('[job:doc-expiry] All documents valid (>30 days)');
      return;
    }

    const lines: string[] = ['📋 ALERTE DOCUMENTS CLIENTS'];
    if (critical.length > 0) { lines.push('', '🚨 URGENT:', ...critical); }
    if (warning.length > 0)  { lines.push('', '⚠️ À surveiller:', ...warning); }
    lines.push('', 'Demande les copies mises à jour dès que possible.');

    const msg = lines.join('\n');
    emitProactive('Documents clients expirant bientôt', 'alert', msg, 'kouider');
    if (critical.length > 0) emitProactive('Documents urgents — Houari', 'alert', msg, 'houari');
    console.log(`[job:doc-expiry] ✅ ${critical.length} urgent(s), ${warning.length} avertissement(s)`);
  } catch (err) {
    console.error('[job:doc-expiry] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Maintenance Alert — lundi 8h — véhicules en retard d'entretien ────────────
export async function jobMaintenanceAlert(_job: Job): Promise<void> {
  const week = new Date().toISOString().slice(0, 7) + '-W' + Math.ceil(new Date().getDate() / 7);
  const lockKey = `job:maintenance:sent:${week}`;
  const acquired = await kv.set(lockKey, '1', 'EX', 86400 * 7, 'NX');
  if (!acquired) { console.log('[job:maintenance] SKIP — already sent this week'); return; }

  try {
    const in30  = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

    const { data: cars } = await supabase
      .from('cars')
      .select('id, name, category, available, last_service_date, next_service_date, current_km, service_interval_km, service_notes')
      .or(`next_service_date.lte.${in30},next_service_date.is.null`);

    if (!cars?.length) { console.log('[job:maintenance] No maintenance data found'); return; }

    const overdue:  string[] = [];
    const upcoming: string[] = [];
    const unknown:  string[] = [];

    for (const car of cars as Array<{
      name: string;
      next_service_date?: string;
      last_service_date?: string;
      current_km?: number;
      service_interval_km?: number;
      service_notes?: string;
    }>) {
      if (!car.next_service_date && !car.last_service_date) {
        unknown.push(`❓ ${car.name} — aucune donnée entretien`);
        continue;
      }
      if (!car.next_service_date) continue;
      const diff = Math.ceil((new Date(car.next_service_date).getTime() - Date.now()) / 86400000);
      const kmInfo = car.current_km ? ` | ${car.current_km.toLocaleString()} km` : '';
      if (diff < 0) {
        overdue.push(`🔴 ${car.name} — entretien EN RETARD de ${Math.abs(diff)}j${kmInfo}`);
      } else if (diff <= 30) {
        upcoming.push(`🟡 ${car.name} — entretien dans ${diff}j (${car.next_service_date})${kmInfo}`);
      }
    }

    if (overdue.length === 0 && upcoming.length === 0) {   // 16/12 : « 16 voitures : aucune donnée » chaque lundi n'apprend rien (voitures des propriétaires)
      console.log('[job:maintenance] All vehicles up to date');
      return;
    }

    const lines: string[] = ['🔧 RAPPORT ENTRETIEN PARC AUTO'];
    if (overdue.length > 0)  { lines.push('', '🔴 EN RETARD:', ...overdue); }
    if (upcoming.length > 0) { lines.push('', '🟡 À PLANIFIER:', ...upcoming); }
    if (unknown.length > 0)  { lines.push('', '❓ SANS DONNÉES:', ...unknown); }
    lines.push('', 'Planifie les entretiens pour éviter immobilisation de flotte.');

    const msg = lines.join('\n');
    emitProactive('Entretien véhicules — action requise', 'alert', msg, 'kouider');
    emitProactive('Entretien véhicules', 'alert', msg, 'houari');
    console.log(`[job:maintenance] ✅ ${overdue.length} en retard, ${upcoming.length} à venir, ${unknown.length} sans données`);
  } catch (err) {
    console.error('[job:maintenance] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Smart Alarm — calcul réveil optimal selon agenda (22h30 chaque soir) ────────
// RÈGLE : zéro valeur inventée. Si lieu manquant ou GPS indisponible → dit-le explicitement.
export async function jobSmartAlarm(_job: Job): Promise<void> {
  // COUPÉ (Kouider 20/10) : doublon de la routine du matin (morning-routine.ts, Bruxelles, adresse réelle, sport annulé et
  // « ne pas déranger » respectés). Ce vieux job calculait en heure d'Algérie depuis Haï Badr et a envoyé « demain sport »
  // + programmé un « Réveil Kouider ! » alors que la séance était annulée.
  if (_job) return;
  const ALGIERS_OFFSET_MIN = 60; // UTC+1, pas de DST en Algérie

  const nowAlg    = Date.now() + ALGIERS_OFFSET_MIN * 60_000;
  const tomorrow  = new Date(nowAlg);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowStr = tomorrow.toISOString().slice(0, 10);

  const lockKey  = `job:smart-alarm:sent:${tomorrowStr}`;
  const acquired = await kv.set(lockKey, '1', 'EX', 86400, 'NX');
  if (!acquired) { console.log('[job:smart-alarm] SKIP — already sent'); return; }

  try {
    const events = await listUpcomingEvents(20).catch(() => []);

    // Filter: starts tomorrow (Algiers), between 5h and 15h
    const morningEvents = events.filter(e => {
      if (!e.start.dateTime) return false;
      const startAlg = new Date(new Date(e.start.dateTime).getTime() + ALGIERS_OFFSET_MIN * 60_000);
      const hour     = startAlg.getUTCHours();
      return startAlg.toISOString().slice(0, 10) === tomorrowStr && hour >= 5 && hour <= 15;
    });

    if (morningEvents.length === 0) {
      console.log('[job:smart-alarm] No morning events tomorrow — skip');
      return;
    }

    // Earliest first
    const earliest = [...morningEvents].sort(
      (a, b) => new Date(a.start.dateTime).getTime() - new Date(b.start.dateTime).getTime(),
    )[0];

    const eventStartUtc = new Date(earliest.start.dateTime).getTime();
    const eventAlg      = new Date(eventStartUtc + ALGIERS_OFFSET_MIN * 60_000);
    const eH = String(eventAlg.getUTCHours()).padStart(2, '0');
    const eM = String(eventAlg.getUTCMinutes()).padStart(2, '0');
    const eventTimeStr = `${eH}h${eM}`;

    // ── Trajet : Maps API avec vraie position GPS ────────────────────────────
    const { getTravelTime } = await import('../../integrations/maps.js');
    const { getLocation }   = await import('../../integrations/location.js');

    const eventLocation = earliest.location?.trim();
    const kouiderLoc    = await getLocation('kouider');

    // Default origin: Haï Badr (domicile Kouider) — remplacé par GPS réel si disponible
    const HAY_BADR = { lat: 35.6769, lng: -0.6654 };
    const originLat = kouiderLoc?.lat ?? HAY_BADR.lat;
    const originLng = kouiderLoc?.lng ?? HAY_BADR.lng;
    const originLabel = kouiderLoc?.city ?? 'Haï Badr (domicile par défaut)';
    const usingRealGps = Boolean(kouiderLoc);

    let travelMin: number | null = null;
    let travelInfo = '';
    let departStr  = '';

    if (eventLocation) {
      const travel = await getTravelTime(originLat, originLng, eventLocation).catch(() => null);
      if (travel && !travel.error && travel.travel_time_minutes > 0) {
        travelMin  = travel.travel_time_minutes;
        const trafficEmoji = travel.traffic === 'heavy' ? '🔴' : travel.traffic === 'light' ? '🟢' : '🟡';
        travelInfo = `🚗 ${travel.travel_time_minutes}min depuis ${originLabel} ${trafficEmoji}${!usingRealGps ? ' ⚠️ GPS non disponible — domicile utilisé' : ''}\n📍 ${travel.destination_label}\n🔵 Waze: ${travel.waze_link}`;

        const deptUtcMs = eventStartUtc - travelMin * 60_000;
        const dA = new Date(deptUtcMs + ALGIERS_OFFSET_MIN * 60_000);
        departStr = `${String(dA.getUTCHours()).padStart(2, '0')}h${String(dA.getUTCMinutes()).padStart(2, '0')}`;
      } else {
        travelInfo = `📍 Lieu : ${eventLocation}\n⚠️ Calcul trajet impossible — vérifie l'adresse dans l'agenda`;
      }
    } else {
      travelInfo = `📍 Lieu non précisé dans l'agenda — ajoute l'adresse du RDV pour le temps de trajet`;
    }

    // ── Réveil : event_start - trajet_réel - 45min routine ─────────────────
    const routineMin  = 45;
    const totalBuffer = (travelMin ?? 0) + routineMin;
    const wakeUtcMs   = eventStartUtc - totalBuffer * 60_000;
    const wakeAlg     = new Date(wakeUtcMs + ALGIERS_OFFSET_MIN * 60_000);
    const wH = String(wakeAlg.getUTCHours()).padStart(2, '0');
    const wM = String(wakeAlg.getUTCMinutes()).padStart(2, '0');
    const wakeTimeStr = `${wH}h${wM}`;

    // ── Push 22h30 : résumé soirée ───────────────────────────────────────────
    const eveningLines = [
      `📅 ${earliest.summary} à ${eventTimeStr}`,
      `⏰ Réveil recommandé : ${wakeTimeStr} (${routineMin}min routine${travelMin ? ` + ${travelMin}min trajet` : ''})`,
      travelInfo,
      departStr ? `✈️ Départ : ${departStr}` : '',
      `☕ Dzaryx te réveille automatiquement demain matin.`,
    ].filter(Boolean).join('\n');

    emitProactive(
      `Demain ${earliest.summary} à ${eventTimeStr} — réveil ${wakeTimeStr}`,
      'info',
      eveningLines,
      'kouider',
    );

    // ── Push réveil différé ──────────────────────────────────────────────────
    const delayMs = wakeUtcMs - Date.now();
    if (delayMs > 60_000) {
      const wakeLines = [
        `🌅 Réveil Kouider !`,
        `📅 ${earliest.summary} à ${eventTimeStr}`,
        travelMin ? `🚗 ${travelMin}min de trajet${departStr ? ` — départ à ${departStr}` : ''}` : `📍 ${eventLocation ?? 'Lieu non précisé dans l\'agenda'}`,
        `🚿 C'est l'heure de la douche (${routineMin}min de routine).`,
      ].filter(Boolean).join('\n');

      // Livré par le reminder-worker (sondage DB), plus par BullMQ
      await insertReminder({
        message:    wakeLines,
        remind_at:  new Date(wakeUtcMs),
        timezone:   'Africa/Algiers',
        created_by: 'smart-alarm',
        dedup_key:  `smart-alarm:wake:${tomorrowStr}`,
      });

      console.log(`[job:smart-alarm] ✅ Wake scheduled ${wakeTimeStr} for "${earliest.summary}" @${eventTimeStr} (delay ${Math.round(delayMs / 60_000)}min)`);
    } else {
      console.log('[job:smart-alarm] Wake time already passed — no delayed job');
    }
  } catch (err) {
    console.error('[job:smart-alarm] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── 26. Export Excel mensuel automatique — 1er du mois 9h30 ──────────────────
export async function jobMonthlyExcel(_job: Job): Promise<void> {
  try {
    const now       = new Date();
    const prevMonth = now.getMonth() === 0 ? 12 : now.getMonth();
    const prevYear  = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();

    const lockKey  = `job:monthly-excel:sent:${prevYear}-${prevMonth}`;
    const acquired = await kv.set(lockKey, '1', 'EX', 86400 * 32, 'NX');
    if (!acquired) {
      console.log('[job:monthly-excel] SKIP — already sent this month');
      return;
    }

    // 01/12 : le vrai fichier mis en forme sur Telegram (avant : un lien ou « généré (19 KB) »)
    const { sendExcelToTelegram } = await import('../../integrations/excel-export.js');
    // 01/01/2027 : un mois sans location = un fichier vide et « 0 location », à lui envoyé pour rien (pas de location = voulu, ne plus en parler)
    if (!(await getFinancialReport(prevYear, prevMonth)).totalBookings) { console.log('[job:monthly-excel] SKIP — aucune location ce mois-là'); return; }
    const { caption, filename, size } = await sendExcelToTelegram(prevYear, prevMonth);
    emitProactive(caption.split('\n')[0]!, 'info', caption, 'kouider');
    const buffer = { length: size };
    console.log(`[job:monthly-excel] ✅ ${filename} (${Math.round(buffer.length / 1024)} KB)`);
  } catch (err) {
    console.error('[job:monthly-excel] ❌', err instanceof Error ? err.message : String(err));
    // 01/12 : le verrou restait posé après un échec → plus aucun essai du mois. On le libère pour le prochain passage.
    try { const n = new Date(); const pm = n.getMonth() === 0 ? 12 : n.getMonth(); const py = n.getMonth() === 0 ? n.getFullYear() - 1 : n.getFullYear(); await kv.del(`job:monthly-excel:sent:${py}-${pm}`); } catch { /* ignore */ }
  }
}

// ── Refresh quotidien du cache (7h/jour) ──────────────────────────────────────
// Garde l'onglet Opportunités frais chaque jour. Ne notifie QUE pour les NOUVELLES
// opportunités urgentes (jamais vues) → pas de spam, mais Kouider ne rate rien d'important.
const OPP_SEEN_KEY = 'deals:opp:notified:v1';
export async function jobOpportunitiesRefresh(_job: Job): Promise<void> {
  try {
    const report = await generateOpportunities(); // bloquant → remplit le cache
    const urgent = report.items.filter(i => i.urgency === 'urgent');

    // Quelles urgentes ont déjà été notifiées ?
    let seen: string[] = [];
    try { const raw = await kv.get(OPP_SEEN_KEY); if (raw) seen = JSON.parse(raw) as string[]; } catch { /* ignore */ }
    const fresh = urgent.filter(u => !seen.includes(u.title));

    // 01/12 (« je dois avoir un vrai assistant ») : « 🚨 opportunités urgentes » chaque matin pour un taux de change ou une
    // tendance générale = du bruit. On écarte les infos générales, ton calme, et au plus 1 message tous les 3 jours.
    const real = fresh.filter(o => !/taux|change|square|dinar|tendance|march[ée] (parall|global)|inflation/i.test(o.title));
    const quiet = await kv.get('deals:opp:lastnotif').catch(() => null);
    if (real.length && !quiet) {
      await kv.set('deals:opp:lastnotif', '1', 'EX', 3 * 86_400).catch(() => {});
      const fresh = real;
      const lines = fresh.slice(0, 4).map(o => `• ${o.title}${o.action ? ` — ${o.action}` : ''}`);
      const full = `💡 *${fresh.length > 1 ? `${fresh.length} pistes à regarder` : 'Une piste à regarder'}*\n\n${lines.join('\n')}\n\n_Détail dans l'onglet Opportunités._`;
      const tts = `Kouider, j'ai repéré ${fresh.length > 1 ? `${fresh.length} pistes` : 'une piste'} pour toi. ${fresh[0].title}.`;
      emitProactive(tts, 'reminder', stripTgMd(full), 'kouider', 'opportunities');
    }

    // Mémorise les urgentes du jour (garde 60 derniers titres pour borner)
    try {
      const merged = Array.from(new Set([...urgent.map(u => u.title), ...seen])).slice(0, 60);
      await kv.set(OPP_SEEN_KEY, JSON.stringify(merged), 'EX', 60 * 60 * 24 * 30);
    } catch { /* ignore */ }

    console.log(`[job:opportunities-refresh] ✅ cache prêt (${report.items.length} items, ${urgent.length} urgents, ${fresh.length} notifiés)`);
  } catch (err) {
    console.error('[job:opportunities-refresh] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Digest hebdo dans le chat — 1×/semaine (samedi) ───────────────────────────
// Envoie sur le chat l'important de la semaine (urgents en priorité, sinon top items).
export async function jobOpportunitiesWatch(_job: Job): Promise<void> {
  try {
    const report = await generateOpportunities(); // bloquant → digest
    if (!report.items.length) {
      console.log('[job:opportunities-watch] aucun item');
      return;
    }
    const urgent = report.items.filter(i => i.urgency === 'urgent');
    const top = (urgent.length ? urgent : report.items).slice(0, 5);
    const lines = top.map(o => `• ${o.title}${o.action ? ` — ${o.action}` : (o.detail ? ` — ${o.detail}` : '')}`);
    const full = `🔎 *Opportunités business — l'important de la semaine*\n\n${report.summary}\n\n${lines.join('\n')}\n\n_Détail complet dans l'onglet Opportunités._`;
    const tts = urgent.length
      ? `Kouider, ${urgent.length} opportunité${urgent.length > 1 ? 's' : ''} importante${urgent.length > 1 ? 's' : ''} cette semaine. ${urgent[0].title}.`
      : `Veille business de la semaine prête : ${report.items.length} opportunités.`;
    emitProactive(tts, urgent.length ? 'alert' : 'info', stripTgMd(full), 'kouider', 'opportunities');
    console.log(`[job:opportunities-watch] ✅ digest hebdo envoyé (${report.items.length} items, ${urgent.length} urgents)`);
  } catch (err) {
    console.error('[job:opportunities-watch] ❌', err instanceof Error ? err.message : String(err));
  }
}

// ── Fallback watch — chaque matin, teste VRAIMENT Claude + les secours (Groq, Gemini, OpenAI) ──
// Alerte seulement si un provider est « down » (modèle retiré, clé invalide, crédit épuisé).
// « busy » (saturé / quota du jour) = temporaire → pas d'alerte.
export async function jobFallbackWatch(_job: Job): Promise<void> {
  const { probeProviders } = await import('../../integrations/fallback-probe.js');
  const probes = await probeProviders(true);
  const NAMES: Record<string, string> = { claude: 'Claude', groq: 'Groq (gratuit)', gemini: 'Gemini (gratuit)', openai: 'OpenAI (payant)' };
  const down = Object.entries(probes).filter(([, p]) => p.state === 'down');
  console.log(`[job:fallback-watch] ${Object.entries(probes).map(([k, p]) => `${k}=${p.state}`).join(' ')}`);
  if (down.length === 0) return;

  // 20/12 : il recevait le nom du modèle et l'erreur brute alors qu'un secours gratuit marchait → une phrase simple, seulement si c'est utile
  const freeOk = probes['groq']?.state === 'ok' || probes['gemini']?.state === 'ok';
  const credit = down.filter(([, p]) => /credit|balance|billing/i.test(p.error ?? '')).map(([k]) => NAMES[k] ?? k);
  console.warn(`[job:fallback-watch] en panne : ${down.map(([k, p]) => `${k} (${p.model}) ${(p.error ?? '').slice(0, 120)}`).join(' | ')}`);
  if (freeOk && !credit.length) return;
  const msg = credit.length && freeOk
    ? `⚠️ Plus de crédit chez ${credit.join(' et ')}. Je continue avec mes cerveaux gratuits.`
    : '⚠️ Mes cerveaux gratuits ne répondent plus pour l\'instant. Mes réponses peuvent être plus lentes ou manquer. Je revérifie demain matin.';
  emitProactive(msg, 'alert', msg, 'kouider');
}
