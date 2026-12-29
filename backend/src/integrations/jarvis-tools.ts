import axios from 'axios';
import { getRates } from './exchange-rates.js';

// Outils repris de J.A.R.V.I.S (techenclair.fr) et adaptés à Dzaryx : ils tournent sur le serveur,
// donc marchent depuis le téléphone, PC éteint (Jarvis, lui, ne tourne que sur le PC).

// ── Conversion de devises (EUR/USD ↔ DZD, officiel + marché parallèle) ──
export async function convertCurrency(input: Record<string, unknown>): Promise<string> {
  const amount = Number(input['amount']);
  const from = String(input['from'] ?? 'EUR').toUpperCase();
  const to   = String(input['to'] ?? 'DZD').toUpperCase();
  if (!(amount > 0)) return '❌ Montant invalide.';
  if (![from, to].every(c => ['EUR', 'USD', 'DZD'].includes(c)) || from === to) return '❌ Devises gérées : EUR, USD, DZD (deux devises différentes).';
  const r = await getRates();
  if (!r) return '❌ Taux de change indisponibles pour le moment.';

  // Valeur de 1 unité en DZD selon le marché
  const toDzd = (cur: string, market: 'official' | 'parallel'): number | null => {
    if (cur === 'DZD') return 1;
    const m = market === 'official' ? r.official : r.parallel;
    if (!m) return null;
    return cur === 'EUR' ? m.eur_to_dzd : m.usd_to_dzd;
  };
  const conv = (market: 'official' | 'parallel') => {
    const a = toDzd(from, market); const b = toDzd(to, market);
    return a && b ? amount * a / b : null;
  };
  const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: to === 'DZD' ? 0 : 2 });
  const off = conv('official'); const par = conv('parallel');
  return [
    `💱 ${amount.toLocaleString('fr-FR')} ${from} =`,
    off != null ? `• Taux officiel (banque) : ${fmt(off)} ${to}` : '',
    par != null ? `• Marché parallèle (${r.parallel?.source}, relevé du ${new Date(r.parallel!.updated_at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit' })}) : ${fmt(par)} ${to}` : '• Marché parallèle : pas de taux disponible (Kouider peut le saisir dans la page Devises)',
    `Taux : 1 EUR = ${r.official.eur_to_dzd} DZD officiel${r.parallel?.eur_to_dzd ? ` · ${r.parallel.eur_to_dzd} DZD parallèle` : ''}`,
  ].filter(Boolean).join('\n');
}

// ── Alertes météo 3 jours (orage, neige, fortes pluies, vent, canicule) ──
async function geocode(city: string): Promise<{ lat: number; lon: number; name: string } | null> {
  const { data } = await axios.get('https://geocoding-api.open-meteo.com/v1/search',
    { params: { name: city, count: 1, language: 'fr', format: 'json' }, timeout: 8_000 });
  const g = (data as { results?: Array<{ latitude: number; longitude: number; name: string; country?: string }> }).results?.[0];
  return g ? { lat: g.latitude, lon: g.longitude, name: `${g.name}${g.country ? `, ${g.country}` : ''}` } : null;
}

export async function weatherAlerts(input: Record<string, unknown>): Promise<string> {
  const city = String(input['city'] ?? '').trim() || 'Oran';
  const loc = city.toLowerCase() === 'oran' ? { lat: 35.6971, lon: -0.6308, name: 'Oran' } : await geocode(city);
  if (!loc) return `❌ Ville introuvable : ${city}`;
  const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', {
    params: { latitude: loc.lat, longitude: loc.lon, daily: 'weathercode,precipitation_sum,wind_speed_10m_max,temperature_2m_max', timezone: 'auto', forecast_days: 3 },
    timeout: 8_000,
  });
  const d = (data as { daily: { weathercode: number[]; precipitation_sum: number[]; wind_speed_10m_max: number[]; temperature_2m_max: number[] } }).daily;
  const days = ['aujourd\'hui', 'demain', 'après-demain'];
  const alerts: string[] = [];
  d.weathercode.forEach((code, i) => {
    const day = days[i] ?? `J+${i}`;
    if ([95, 96, 99].includes(code)) alerts.push(`⛈️ Orage ${day}`);
    if ([71, 73, 75, 77, 85, 86].includes(code)) alerts.push(`❄️ Neige ${day}`);
    if ((d.precipitation_sum[i] ?? 0) > 20) alerts.push(`🌧️ Fortes pluies ${day} (${Math.round(d.precipitation_sum[i]!)} mm)`);
    if ((d.wind_speed_10m_max[i] ?? 0) > 60) alerts.push(`💨 Vent fort ${day} (${Math.round(d.wind_speed_10m_max[i]!)} km/h)`);
    if ((d.temperature_2m_max[i] ?? 0) >= 40) alerts.push(`🔥 Canicule ${day} (${Math.round(d.temperature_2m_max[i]!)}°C)`);
  });
  return alerts.length
    ? `⚠️ Alertes météo ${loc.name} (3 jours) :\n${alerts.map(a => `• ${a}`).join('\n')}`
    : `✅ Aucune alerte météo à ${loc.name} sur les 3 prochains jours.`;
}

// ── Football : voir football.ts ──
export { footballScores } from './football.js';
