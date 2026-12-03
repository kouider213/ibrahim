// 03/12 Kouider : « le but c'est qu'il soit plus performant que ChatGPT, Gemini… je dois arrêter de les utiliser ».
// BOÎTE À OUTILS : tout ce que les IA de chat font de travers (calculs, dates, conversions) est calculé ici PAR LE CODE,
// exact, gratuit, sans clé : calcul, pourcentages, crédit, TVA, unités, dates, compte à rebours, heure dans le monde,
// heures de prière de n'importe quelle ville, date hégirienne, QR code, mot de passe, hasard, fiche Wikipédia,
// jours fériés, zakat, listes perso (courses, films, idées…).
import axios from 'axios';
import crypto from 'crypto';
import { kvGet, kvSet } from './app-store.js';

const fmt = (n: number, d = 2) => Number.isFinite(n) ? n.toLocaleString('fr-FR', { maximumFractionDigits: d }) : String(n);
const num = (v: unknown): number => { const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

// ── Calcul exact (analyseur maison, jamais eval) ─────────────────────────────────────────────────────────────
export function calc(expr: string): number {
  const s = expr.toLowerCase().replace(/×|x(?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/,/g, '.').replace(/\s+/g, '')
    .replace(/racine|sqrt|√/g, 'r').replace(/\bpi\b|π/g, String(Math.PI));
  let i = 0;
  const peek = () => s[i];
  const expect = (c: string) => { if (s[i] !== c) throw new Error(`« ${c} » attendu`); i++; };
  function primary(): number {
    if (peek() === '(') { i++; const v = add(); expect(')'); return v; }
    if (peek() === 'r') { i++; return Math.sqrt(primary()); }
    if (peek() === '-') { i++; return -primary(); }
    if (peek() === '+') { i++; return primary(); }
    const m = /^\d+(\.\d+)?(e[+-]?\d+)?/.exec(s.slice(i));
    if (!m) throw new Error(`calcul illisible près de « ${s.slice(i, i + 8) || 'la fin'} »`);
    i += m[0].length;
    let v = Number(m[0]);
    if (peek() === '%') { i++; v /= 100; }
    return v;
  }
  function pow(): number { const b = primary(); if (peek() === '^') { i++; return b ** pow(); } return b; }
  function mul(): number { let v = pow(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = pow(); v = o === '*' ? v * r : v / r; } return v; }
  function add(): number { let v = mul(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = mul(); v = o === '+' ? v + r : v - r; } return v; }
  const v = add();
  if (i < s.length) throw new Error(`calcul illisible près de « ${s.slice(i, i + 8)} »`);
  return v;
}

// ── Unités ─────────────────────────────────────────────────────────────────────────────────────────────────
const UNITS: Record<string, [string, number]> = {
  mm: ['l', 0.001], cm: ['l', 0.01], m: ['l', 1], km: ['l', 1000], in: ['l', 0.0254], pouce: ['l', 0.0254], ft: ['l', 0.3048], pied: ['l', 0.3048], yd: ['l', 0.9144], mi: ['l', 1609.344], mile: ['l', 1609.344], miles: ['l', 1609.344], nm: ['l', 1852],
  mg: ['m', 1e-6], g: ['m', 0.001], kg: ['m', 1], t: ['m', 1000], tonne: ['m', 1000], lb: ['m', 0.45359237], livre: ['m', 0.45359237], oz: ['m', 0.028349523], once: ['m', 0.028349523],
  ml: ['v', 0.001], cl: ['v', 0.01], dl: ['v', 0.1], l: ['v', 1], litre: ['v', 1], m3: ['v', 1000], gal: ['v', 3.785411784], gallon: ['v', 3.785411784], cup: ['v', 0.2365882], tasse: ['v', 0.25], cas: ['v', 0.015], cac: ['v', 0.005],
  m2: ['a', 1], km2: ['a', 1e6], ha: ['a', 1e4], hectare: ['a', 1e4], are: ['a', 100], ft2: ['a', 0.09290304], acre: ['a', 4046.8564224],
  'km/h': ['s', 1 / 3.6], 'm/s': ['s', 1], mph: ['s', 0.44704], noeud: ['s', 0.514444], kn: ['s', 0.514444],
  s: ['t', 1], min: ['t', 60], h: ['t', 3600], j: ['t', 86400], jour: ['t', 86400], semaine: ['t', 604800], mois: ['t', 2629746], an: ['t', 31556952],
  o: ['d', 1], ko: ['d', 1e3], mo: ['d', 1e6], go: ['d', 1e9], to: ['d', 1e12],
  kcal: ['e', 4184], kj: ['e', 1000], kwh: ['e', 3.6e6], cv: ['p', 735.49875], kw: ['p', 1000], ch: ['p', 735.49875], hp: ['p', 745.7],
};
function convertUnit(v: number, from: string, to: string): number {
  const f = from.toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/s$/, (m) => (UNITS[from.toLowerCase()] ? m : ''));
  const t = to.toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/s$/, (m) => (UNITS[to.toLowerCase()] ? m : ''));
  const temp = (u: string) => /^(°?c|celsius)$/.test(u) ? 'c' : /^(°?f|fahrenheit)$/.test(u) ? 'f' : /^(k|kelvin)$/.test(u) ? 'k' : null;
  const tf = temp(f), tt = temp(t);
  if (tf && tt) { const c = tf === 'c' ? v : tf === 'f' ? (v - 32) * 5 / 9 : v - 273.15; return tt === 'c' ? c : tt === 'f' ? c * 9 / 5 + 32 : c + 273.15; }
  if (/l\/100/.test(f) && /mpg/.test(t)) return 235.214583 / v;
  if (/mpg/.test(f) && /l\/100/.test(t)) return 235.214583 / v;
  const a = UNITS[f], b = UNITS[t];
  if (!a || !b) throw new Error(`unité inconnue : ${!a ? from : to}`);
  if (a[0] !== b[0]) throw new Error(`${from} et ${to} ne se convertissent pas (pas la même grandeur)`);
  return v * a[1] / b[1];
}

// ── Dates ──────────────────────────────────────────────────────────────────────────────────────────────────
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function parseDate(s: string): Date {
  const t = s.trim().toLowerCase();
  if (!t || t === "aujourd'hui" || t === 'auj' || t === 'today') return new Date(new Date().toISOString().slice(0, 10));
  const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t);
  if (fr) return new Date(Date.UTC(Number(fr[3]!.length === 2 ? `20${fr[3]}` : fr[3]), Number(fr[2]) - 1, Number(fr[1])));
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`date illisible : « ${s} » (format JJ/MM/AAAA)`);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}
const frDate = (d: Date) => `${JOURS[d.getUTCDay()]} ${d.getUTCDate()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
const dayDiff = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

// ── Villes → fuseau (heure dans le monde) ───────────────────────────────────────────────────────────────────
const TZ: Record<string, string> = {
  bruxelles: 'Europe/Brussels', brussels: 'Europe/Brussels', paris: 'Europe/Paris', lille: 'Europe/Paris', marseille: 'Europe/Paris', lyon: 'Europe/Paris', londres: 'Europe/London', london: 'Europe/London',
  oran: 'Africa/Algiers', alger: 'Africa/Algiers', algerie: 'Africa/Algiers', tlemcen: 'Africa/Algiers', constantine: 'Africa/Algiers', tunis: 'Africa/Tunis', casablanca: 'Africa/Casablanca', rabat: 'Africa/Casablanca', marrakech: 'Africa/Casablanca',
  'le caire': 'Africa/Cairo', caire: 'Africa/Cairo', istanbul: 'Europe/Istanbul', dubai: 'Asia/Dubai', dubaï: 'Asia/Dubai', doha: 'Asia/Qatar', riyad: 'Asia/Riyadh', 'la mecque': 'Asia/Riyadh', mecque: 'Asia/Riyadh', medine: 'Asia/Riyadh', djeddah: 'Asia/Riyadh',
  madrid: 'Europe/Madrid', barcelone: 'Europe/Madrid', rome: 'Europe/Rome', berlin: 'Europe/Berlin', amsterdam: 'Europe/Amsterdam', moscou: 'Europe/Moscow', montreal: 'America/Toronto', montréal: 'America/Toronto', toronto: 'America/Toronto',
  'new york': 'America/New_York', miami: 'America/New_York', 'los angeles': 'America/Los_Angeles', chicago: 'America/Chicago', 'sao paulo': 'America/Sao_Paulo', tokyo: 'Asia/Tokyo', pekin: 'Asia/Shanghai', shanghai: 'Asia/Shanghai',
  'hong kong': 'Asia/Hong_Kong', singapour: 'Asia/Singapore', bangkok: 'Asia/Bangkok', bali: 'Asia/Makassar', delhi: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', sydney: 'Australia/Sydney', dakar: 'Africa/Dakar', abidjan: 'Africa/Abidjan',
};
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
function tzOf(city: string): string | null {
  const c = norm(city);
  if (TZ[c]) return TZ[c]!;
  if (/^[A-Za-z]+\/[A-Za-z_]+$/.test(city.trim())) return city.trim();
  const k = Object.keys(TZ).find(x => c.includes(norm(x)));
  return k ? TZ[k]! : null;
}
const hourIn = (tz: string, d = new Date()) => d.toLocaleString('fr-FR', { timeZone: tz, weekday: 'long', hour: '2-digit', minute: '2-digit' });
const offsetMin = (tz: string, d = new Date()) => { const p = new Date(d.toLocaleString('en-US', { timeZone: tz })); const u = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' })); return Math.round((p.getTime() - u.getTime()) / 60000); };

// ── Listes perso ───────────────────────────────────────────────────────────────────────────────────────────
const LIST_K = (n: string) => `perso:liste:${norm(n).replace(/[^a-z0-9]+/g, '_').slice(0, 30) || 'courses'}`;
async function readList(n: string): Promise<string[]> { try { return JSON.parse((await kvGet(LIST_K(n))) ?? '[]') as string[]; } catch { return []; } }

// ── Outil ──────────────────────────────────────────────────────────────────────────────────────────────────
export async function boiteOutilsTool(input: Record<string, unknown>, sessionId?: string): Promise<string> {
  const a = String(input['action'] ?? '').toLowerCase();
  const q = String(input['texte'] ?? input['query'] ?? '').trim();
  try {
    switch (a) {
      case 'calcul': {
        if (!q) return '❌ Donne le calcul (texte), ex. « (1250 - 180) * 1,2 ».';
        const v = calc(q);
        return `🧮 ${q} = **${fmt(v, 6)}**`;
      }
      case 'pourcentage': {
        const x = num(input['a']), y = num(input['b']);
        if (Number.isNaN(x) || Number.isNaN(y)) return '❌ a et b requis (ex. a=15 % de b=240, ou variation de a=200 à b=260).';
        const mode = String(input['mode'] ?? 'de');
        if (mode === 'variation') return `📈 De ${fmt(x)} à ${fmt(y)} : ${y >= x ? '+' : ''}${fmt((y - x) / x * 100)} % (${y >= x ? '+' : ''}${fmt(y - x)})`;
        if (mode === 'remise') return `🏷️ ${fmt(y)} − ${fmt(x)} % = **${fmt(y * (1 - x / 100))}** (tu économises ${fmt(y * x / 100)})`;
        if (mode === 'part') return `📊 ${fmt(x)} sur ${fmt(y)} = **${fmt(x / y * 100)} %**`;
        return `📊 ${fmt(x)} % de ${fmt(y)} = **${fmt(x * y / 100)}**`;
      }
      case 'credit': {
        const P = num(input['montant']), r = num(input['taux']) / 100 / 12, n = Math.round(num(input['mois']));
        if (!(P > 0) || !(n > 0) || Number.isNaN(r)) return '❌ montant, taux (annuel %, 0 si sans intérêt) et mois requis.';
        const m = r === 0 ? P / n : P * r / (1 - (1 + r) ** -n);
        const apport = num(input['apport']);
        return `🏦 Crédit de ${fmt(P)}${apport > 0 ? ` (apport ${fmt(apport)} déjà déduit ? sinon retire-le du montant)` : ''} sur ${n} mois à ${fmt(r * 1200)} %/an :\n• Mensualité : **${fmt(m)}**\n• Total remboursé : ${fmt(m * n)}\n• Coût des intérêts : ${fmt(m * n - P)}`;
      }
      case 'tva': {
        const v = num(input['montant']); const taux = Number.isNaN(num(input['taux'])) ? 21 : num(input['taux']);
        if (!(v > 0)) return '❌ montant requis (+ taux : 21 Belgique, 20 France, 19 Algérie).';
        const ttc = String(input['mode'] ?? 'ht') === 'ttc';
        return ttc ? `🧾 ${fmt(v)} TTC à ${taux} % → HT **${fmt(v / (1 + taux / 100))}**, TVA ${fmt(v - v / (1 + taux / 100))}`
          : `🧾 ${fmt(v)} HT à ${taux} % → TTC **${fmt(v * (1 + taux / 100))}**, TVA ${fmt(v * taux / 100)}`;
      }
      case 'unites': {
        const v = num(input['valeur']); const de = String(input['de'] ?? ''), vers = String(input['vers'] ?? '');
        if (Number.isNaN(v) || !de || !vers) return '❌ valeur, de, vers requis (ex. 60 mph → km/h).';
        return `📏 ${fmt(v, 4)} ${de} = **${fmt(convertUnit(v, de, vers), 4)} ${vers}**`;
      }
      case 'dates': {
        const d1 = parseDate(String(input['date'] ?? '')); const d2s = String(input['date2'] ?? '');
        const add = num(input['jours']);
        if (!Number.isNaN(add) && !d2s) { const r = new Date(d1.getTime() + add * 86_400_000); return `📅 ${frDate(d1)} ${add >= 0 ? '+' : '−'} ${Math.abs(add)} jours = **${frDate(r)}**`; }
        if (String(input['mode'] ?? '') === 'age') {
          const now = parseDate(''); let y = now.getUTCFullYear() - d1.getUTCFullYear();
          if (now.getUTCMonth() < d1.getUTCMonth() || (now.getUTCMonth() === d1.getUTCMonth() && now.getUTCDate() < d1.getUTCDate())) y--;
          return `🎂 Né(e) le ${frDate(d1)} → **${y} ans** (${fmt(dayDiff(d1, now), 0)} jours de vie)`;
        }
        const d2 = parseDate(d2s);
        const n = dayDiff(d1, d2);
        return `📅 Du ${frDate(d1)} au ${frDate(d2)} : **${Math.abs(n)} jours** (${fmt(Math.abs(n) / 7, 1)} semaines). ${frDate(d2).split(' ')[0]} pour la 2e date.`;
      }
      case 'compte_a_rebours': {
        const ev = q.toLowerCase();
        if (/ramadan|a[iï]d|hijri|achoura|mawlid/.test(ev)) {
          const y = new Date().getFullYear();
          const targets: Record<string, [number, number]> = { ramadan: [1, 9], 'aid el fitr': [1, 10], 'aid el adha': [10, 12], achoura: [10, 1], mawlid: [12, 3] };
          const key = /adha|kebir|kbir|mouton/.test(ev) ? 'aid el adha' : /fitr|seghir|sghir|a[iï]d$/.test(ev) ? 'aid el fitr' : /achoura/.test(ev) ? 'achoura' : /mawlid/.test(ev) ? 'mawlid' : 'ramadan';
          const [day, month] = targets[key]!;
          const today = new Date();
          const { data: h } = await axios.get(`https://api.aladhan.com/v1/gToH/${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`, { timeout: 8000 });
          let hy = Number(h?.data?.hijri?.year);
          const hm = Number(h?.data?.hijri?.month?.number), hd = Number(h?.data?.hijri?.day);
          if (hm > month || (hm === month && hd > day)) hy++;
          const { data: g } = await axios.get(`https://api.aladhan.com/v1/hToG/${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${hy}`, { timeout: 8000 });
          const gd = String(g?.data?.gregorian?.date ?? '');
          const d = parseDate(gd.replace(/-/g, '/'));
          return `🌙 ${key[0]!.toUpperCase() + key.slice(1)} ${hy} : vers le **${frDate(d)}** → J-${dayDiff(parseDate(''), d)} (calcul astronomique ; la date exacte dépend de l'observation de la lune, ±1 jour). Année ${y}.`;
        }
        const d = parseDate(String(input['date'] ?? q));
        const n = dayDiff(parseDate(''), d);
        return `⏳ ${q && !/^\d/.test(q) ? q + ' : ' : ''}${frDate(d)} → ${n >= 0 ? `**J-${n}**` : `c'était il y a ${-n} jours`}`;
      }
      case 'heure_monde': {
        const villes = (q || String(input['ville'] ?? '')).split(/[,;]| et /).map(s => s.trim()).filter(Boolean);
        if (!villes.length) return '❌ ville requise (ex. « Dubaï, New York »).';
        const base = offsetMin('Europe/Brussels');
        return villes.map(v => { const tz = tzOf(v); if (!tz) return `❓ ${v} : ville inconnue, donne le pays ou une grande ville proche`;
          const diff = (offsetMin(tz) - base) / 60; return `🕐 ${v} : **${hourIn(tz)}** (${diff === 0 ? 'même heure que Bruxelles' : `${diff > 0 ? '+' : ''}${diff} h par rapport à Bruxelles`})`; }).join('\n');
      }
      case 'priere': {
        const ville = q || String(input['ville'] ?? 'Bruxelles'); const pays = String(input['pays'] ?? '');
        const { data } = await axios.get('https://api.aladhan.com/v1/timingsByAddress', { params: { address: `${ville}${pays ? ', ' + pays : ''}`, method: 3 }, timeout: 9000 });
        const t = data?.data?.timings as Record<string, string> | undefined; const hij = data?.data?.date?.hijri;
        if (!t) return `❌ Horaires introuvables pour ${ville}.`;
        return `🕌 Prières à ${ville} aujourd'hui${hij ? ` (${hij.day} ${hij.month?.fr ?? hij.month?.en} ${hij.year})` : ''} :\nFajr ${t['Fajr']} · Lever ${t['Sunrise']} · Dhuhr ${t['Dhuhr']} · Asr ${t['Asr']} · Maghrib ${t['Maghrib']} · Isha ${t['Isha']}\n(méthode Ligue islamique mondiale)`;
      }
      case 'hijri': {
        const d = parseDate(String(input['date'] ?? ''));
        const { data } = await axios.get(`https://api.aladhan.com/v1/gToH/${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`, { timeout: 8000 });
        const h = data?.data?.hijri;
        return h ? `🌙 ${frDate(d)} = **${h.day} ${h.month?.en} ${h.year} H** (${h.month?.ar ?? ''})${h.holidays?.length ? ` — ${h.holidays.join(', ')}` : ''}` : '❌ Conversion impossible.';
      }
      case 'qr': {
        if (!q) return '❌ texte ou lien à mettre dans le QR code requis.';
        const { data } = await axios.get<ArrayBuffer>('https://api.qrserver.com/v1/create-qr-code/', { params: { data: q, size: '600x600', margin: 12 }, responseType: 'arraybuffer', timeout: 10000 });
        const buf = Buffer.from(data);
        const { supabase } = await import('./supabase.js');
        const name = `envoie/qr/${crypto.createHash('sha1').update(q).digest('hex').slice(0, 16)}.png`;
        const up = await supabase.storage.from('videos').upload(name, buf, { contentType: 'image/png', upsert: true });
        if (up.error) throw new Error(up.error.message);
        const url = supabase.storage.from('videos').getPublicUrl(name).data.publicUrl;
        const { turnChannel, addTurnMedia } = await import('./turn-channel.js');
        const ch = turnChannel();
        const toApp = ch === 'app' || (!ch && !!sessionId && /^(mobile|voice)_/.test(sessionId));
        if (!toApp) await import('../notifications/tg-outbox.js').then(m => m.queueTelegramAlbum(`🔳 QR code : ${q.slice(0, 200)}`, [url]));
        else addTurnMedia([`📹 ${url}`]);
        return `✅ QR code créé (${q.slice(0, 80)}) et envoyé ${toApp ? 'dans l\'app' : 'sur Telegram'}.${toApp ? `\n📹 ${url}` : ''}`;
      }
      case 'mot_de_passe': {
        const len = Math.max(8, Math.min(64, Math.round(num(input['longueur'])) || 16));
        const sets = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?-_';
        const pw = Array.from(crypto.randomBytes(len), b => sets[b % sets.length]).join('');
        return `🔐 Mot de passe (${len} caractères, généré au hasard, gardé nulle part) : \`${pw}\``;
      }
      case 'hasard': {
        const items = q.split(/[,;\n]| ou /).map(s => s.trim()).filter(Boolean);
        if (items.length >= 2) return `🎲 Choisi au hasard : **${items[crypto.randomInt(items.length)]}**`;
        if (/d[ée]|des\b/.test(q)) return `🎲 Dé : **${crypto.randomInt(1, 7)}**`;
        const max = Math.round(num(input['b'])); const min = Math.round(num(input['a']));
        if (max > 0) return `🎲 Nombre entre ${Number.isNaN(min) ? 1 : min} et ${max} : **${crypto.randomInt(Number.isNaN(min) ? 1 : min, max + 1)}**`;
        return `🪙 Pile ou face : **${crypto.randomInt(2) ? 'Pile' : 'Face'}**`;
      }
      case 'wiki': {
        if (!q) return '❌ sujet requis.';
        const s = await axios.get('https://fr.wikipedia.org/w/api.php', { params: { action: 'opensearch', search: q, limit: 1, format: 'json' }, timeout: 8000, headers: { 'User-Agent': 'DzaryxBot/1.0' } });
        const title = (s.data?.[1]?.[0] as string | undefined) ?? q;
        const { data } = await axios.get(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, { timeout: 8000, headers: { 'User-Agent': 'DzaryxBot/1.0' } });
        if (!data?.extract) return `❌ Pas de fiche Wikipédia pour « ${q} ».`;
        return `📖 **${data.title}**${data.description ? ` — ${data.description}` : ''}\n${data.extract}\n🔗 ${data.content_urls?.desktop?.page ?? ''}\n[Source Wikipédia. Pour une PHOTO de ce sujet, utilise envoie_moi.]`;
      }
      case 'pays': return boiteOutilsTool({ ...input, action: 'wiki' }, sessionId);   // restcountries v3.1 fermé (03/12) → fiche Wikipédia
      case 'jours_feries': {
        const pays = String(input['pays'] ?? (q || 'BE')).toUpperCase().replace(/BELGIQUE|BELGIUM/, 'BE').replace(/FRANCE/, 'FR').replace(/ALG[EÉ]RIE|ALGERIA/, 'DZ').replace(/MAROC/, 'MA').replace(/TUNISIE/, 'TN').slice(0, 2);
        const an = Math.round(num(input['annee'])) || new Date().getFullYear();
        const { data } = await axios.get(`https://date.nager.at/api/v3/PublicHolidays/${an}/${pays}`, { timeout: 9000 });
        const today = new Date().toISOString().slice(0, 10);
        const list = (data as Array<{ date: string; localName: string; name: string; global?: boolean; types?: string[] }>)
          .filter(h => h.global !== false && (h.types ?? ['Public']).includes('Public') && (an !== new Date().getFullYear() || h.date >= today));
        return list.length ? `🎉 Jours fériés ${pays} ${an}${an === new Date().getFullYear() ? ' (à venir)' : ''} :\n${list.map(h => `• ${frDate(parseDate(h.date))} — ${h.localName}${h.localName !== h.name ? ` (${h.name})` : ''}`).join('\n')}${pays === 'DZ' ? '\n(Fêtes religieuses : dates selon la lune, ±1 jour.)' : ''}` : `Aucun jour férié trouvé (${pays} ${an}).`;
      }
      case 'zakat': {
        const total = num(input['montant']);
        if (!(total >= 0)) return '❌ montant (épargne détenue depuis un an lunaire, en €) requis.';
        const [{ data: g }, { data: fx }] = await Promise.all([
          axios.get('https://api.gold-api.com/price/XAU', { timeout: 8000 }),
          axios.get('https://api.frankfurter.app/latest', { params: { from: 'USD', to: 'EUR' }, timeout: 8000 }),
        ]);
        const gEur = Number(g?.price) / 31.1034768 * Number(fx?.rates?.EUR);
        if (!(gEur > 0)) return '❌ Cours de l\'or indisponible, réessaie plus tard.';
        const nisab = 85 * gEur;
        return `🤲 Zakat — or 24 carats : ${fmt(gEur)} €/g → nisab (85 g) = **${fmt(nisab, 0)} €**\n${total >= nisab ? `Ton épargne ${fmt(total, 0)} € dépasse le nisab → zakat 2,5 % = **${fmt(total * 0.025)} €**` : `Ton épargne ${fmt(total, 0)} € est sous le nisab → pas de zakat obligatoire.`}\n(Calcul standard ; pour un cas particulier — dettes, biens commerciaux — demande à un imam.)`;
      }
      case 'liste': {
        const nom = String(input['nom'] ?? 'courses');
        const op = String(input['op'] ?? 'voir');
        let list = await readList(nom);
        const items = q.split(/[,;\n]| et /).map(s => s.trim()).filter(Boolean);
        if (op === 'ajouter') { for (const it of items) if (!list.some(x => norm(x) === norm(it))) list.push(it); }
        else if (op === 'retirer') list = list.filter(x => !items.some(it => norm(x).includes(norm(it))));
        else if (op === 'vider') list = [];
        if (op !== 'voir') await kvSet(LIST_K(nom), JSON.stringify(list.slice(0, 200)));
        if (op === 'envoyer' && list.length) await import('../notifications/tg-outbox.js').then(m => m.queueTelegramMessage(`📝 Liste « ${nom} »\n${list.map(x => `☐ ${x}`).join('\n')}`, undefined, 'kouider', undefined, true));
        return `📝 Liste « ${nom} » (${list.length})${op === 'envoyer' ? ' — envoyée sur Telegram' : ''} :\n${list.length ? list.map(x => `• ${x}`).join('\n') : '(vide)'}`;
      }
      default:
        return `❌ action inconnue « ${a} ». Actions : calcul, pourcentage, credit, tva, unites, dates, compte_a_rebours, heure_monde, priere, hijri, qr, mot_de_passe, hasard, wiki, pays, jours_feries, zakat, liste.`;
    }
  } catch (e) {
    return `❌ ${a} : ${e instanceof Error ? e.message : String(e)}`;
  }
}
