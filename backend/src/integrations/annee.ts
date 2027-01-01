// 20/12/2026 — MON ANNÉE : le 31 décembre à 18 h (ou « mon bilan de l'année »), ses vrais chiffres. Aucune IA, rien d'inventé :
// une ligne sans donnée n'existe pas, et la date du premier relevé est écrite quand Dzaryx n'a pas toute l'année.
import { kvJson, kvPut } from './ai-util.js';
const n = (x: number, d = 0) => x.toLocaleString('fr-FR', { maximumFractionDigits: d }), eur = (x: number) => `${n(Math.round(x))} €`;
const jour = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const moy = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
export interface AnneeFaits {
  an: number; seances: number; tonnes: number; sportDepuis: string | null; progres: Array<{ name: string; de: number; a: number; unit: string }>;
  sommeil: number | null; nuits: number; pas: number | null; poids: { de: number; a: number; d1: string; d2: string } | null;
  famille: number; meilleur: { d: string; top: string } | null; journalDepuis: string | null;
  fik: { locations: number; profit: number; sansPrix: number } | null; gagne: number | null; argentDepuis: string | null;
}
export function anneeText(f: AnneeFaits): string {
  const dep = (d: string | null) => (d && d > `${f.an}-01-10` ? ` (noté depuis le ${jour(d)})` : ''), b: string[] = [];
  const s = [f.seances ? `💪 ${f.seances} séances${f.tonnes >= 1 ? `, ${n(f.tonnes)} tonnes soulevées` : ''}${dep(f.sportDepuis)}` : '', ...f.progres.map(p => `   ${p.name} : ${n(p.de, 1)} → ${n(p.a, 1)} ${p.unit}`),
    f.poids ? `⚖️ Poids : ${n(f.poids.de, 1)} → ${n(f.poids.a, 1)} kg, du ${jour(f.poids.d1)} au ${jour(f.poids.d2)}` : '', f.sommeil ? `😴 ${n(f.sommeil, 1)} h de sommeil en moyenne, sur ${f.nuits} nuits mesurées` : '', f.pas ? `🚶 ${n(Math.round(f.pas / 100) * 100)} pas par jour` : ''].filter(Boolean);
  if (s.length) b.push(s.join('\n'));
  if (f.famille) b.push(`👨‍👩‍👦 ${f.famille} jours avec un vrai moment en famille${dep(f.journalDepuis)}`);
  if (f.meilleur) b.push(`⭐ Ton meilleur jour : le ${jour(f.meilleur.d)}\n   ${f.meilleur.top}`);
  const a = [f.fik?.locations ? `🚗 FIK : ${f.fik.locations} locations, ${eur(f.fik.profit)} pour toi${f.fik.sansPrix ? `, sans compter ${f.fik.sansPrix} où il manque le prix propriétaire` : ''}` : '', f.gagne ? `💶 Ventes hors FIK et hors salaire : ${eur(f.gagne)}${dep(f.argentDepuis)}` : ''].filter(Boolean);
  if (a.length) b.push(a.join('\n'));
  return b.length ? `🎆 Ton année ${f.an}\n\n${b.join('\n\n')}\n\nQuelle est LA chose que tu veux réussir en ${f.an + 1} ? Réponds-moi, je la garde.${s.length ? '\n\nEn version animée, avec une image à partager : FORME › Progrès › Mon année.' : ''}` : `Je n'ai pas encore assez de données pour ${f.an}.`;
}
export async function anneeFaits(an: number, fin: string): Promise<AnneeFaits> {
  const from = `${an}-01-01`, to = fin < `${an}-12-31` ? fin : `${an}-12-31`, dans = (d: string) => d >= from && d <= to;
  const S = await import('./sport-coach.js'), R = await import('./forme-records.js');
  const [att, log, rec, sante, jours, esprit, fin2, argent, journal] = await Promise.all([
    S.weekAttendance(from, to).catch(() => null), S.readSportLog().catch(() => []), R.allRecords().catch(() => []),
    kvJson<Array<{ date: string; sleep_h?: number; steps?: number }>>('health:daily', []), kvJson<Record<string, { weight?: number }>>('kouider:forme:days', {}),
    import('./mon-esprit.js').then(m => m.readDays()).catch(() => []), import('./finance.js').then(m => m.getFinancialReport(an)).catch(() => null),
    import('./mon-argent.js').then(m => m.periodMoney(`${an - 1}-12-31`, to)).catch(() => null), kvJson<Array<{ d: string }>>('perso:journal', [])]);
  const l = log.filter(x => dans(x.date)), h = sante.filter(x => dans(x.date)), e = esprit.filter(x => dans(x.date)), w = Object.entries(jours).filter(([d, x]) => dans(d) && (x.weight ?? 0) > 30).sort(([a], [b]) => a.localeCompare(b));
  const progres = rec.filter(r => r.kind === 'kg' && !R.isAssisted(r.name)).map(r => { const p = r.progression.filter(x => dans(x.date)); return p.length > 1 ? { name: r.name, de: p[0]!.value, a: p[p.length - 1]!.value, unit: 'kg' } : null; })
    .filter((x): x is NonNullable<typeof x> => !!x && x.a > x.de)
    .sort((x, y) => Number(y.a >= 10) - Number(x.a >= 10) || y.a / y.de - x.a / x.de).slice(0, 3);   // 27/12 : les vrais exercices avant les petites charges (« poignets 2 → 5 kg » passait en tête)
  const nuits = h.map(x => x.sleep_h ?? 0).filter(x => x > 2), best = e.filter(x => x.top).sort((x, y) => y.score - x.score)[0], first = (x: string[]) => [...x].sort()[0] ?? null;
  const loc = fin2?.bookings.filter(b => b.start_date >= from && b.start_date <= to) ?? [];
  return { an, seances: att?.done.length ?? 0, tonnes: l.flatMap(x => x.sets).reduce((a, x) => a + (x.kg ?? 0) * (x.reps ?? 0), 0) / 1000, sportDepuis: first(att?.done ?? []), progres,
    sommeil: moy(nuits), nuits: nuits.length, pas: moy(h.map(x => x.steps ?? 0).filter(x => x > 300)), poids: w.length > 1 && w[0]![0] !== w[w.length - 1]![0] ? { de: w[0]![1].weight!, a: w[w.length - 1]![1].weight!, d1: w[0]![0], d2: w[w.length - 1]![0] } : null,
    famille: e.filter(x => x.famille?.length).length, meilleur: best ? { d: best.date, top: best.top!.replace(/\b(S|s)(on|a|es)\b/g, (_, s: string, x: string) => (s === 'S' ? 'T' : 't') + x).slice(0, 140) } : null, journalDepuis: first(e.map(x => x.date)),
    fik: loc.length ? { locations: loc.length, profit: loc.reduce((a, b) => a + (b.kouider_profit ?? 0), 0), sansPrix: loc.filter(b => b.kouider_profit == null).length } : null,
    gagne: argent?.ventes || null, argentDepuis: first(journal.map(x => x.d).filter(dans)) };
}
// 27/12/2026 — la même année, version animée dans FORME (Progrès › Mon année). SPORT SEULEMENT : une image part de là vers ses proches,
// donc ni argent, ni famille, ni journal ne sortent de cette fonction.
export interface AnneeSport {
  an: number; depuis: string | null; seances: number; series: number; tonnes: number; mois: Array<{ m: string; seances: number; tonnes: number }>;
  progres: AnneeFaits['progres']; poids: AnneeFaits['poids']; pas: number | null; sommeil: number | null; nuits: number;
  topExo: { name: string; series: number } | null; topSeance: { date: string; label: string | null; tonnes: number } | null; jours: number;
}
export function anneeSportFrom(f: AnneeFaits, done: string[], log: Array<{ date: string; label?: string; sets: Array<{ ex: string; kg?: number; reps?: number }> }>, fin: string, nom: (id: string) => string = x => x): AnneeSport {
  const l = log.filter(x => x.date.startsWith(`${f.an}-`) && x.date <= fin), vol = (x: typeof l[number]) => x.sets.reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0) / 1000;
  const exo = new Map<string, number>(); for (const s of l.flatMap(x => x.sets)) { const n = nom(s.ex); exo.set(n, (exo.get(n) ?? 0) + 1); }
  const top = [...exo].sort((a, b) => b[1] - a[1])[0], big = [...l].sort((a, b) => vol(b) - vol(a))[0], from = f.sportDepuis ?? l[0]?.date ?? null, mois: AnneeSport['mois'] = [];
  if (from) for (let m = Number(from.slice(5, 7)); m <= Number(fin.slice(5, 7)); m++) {
    const k = `${f.an}-${String(m).padStart(2, '0')}`;
    mois.push({ m: k, seances: done.filter(d => d.startsWith(k)).length, tonnes: l.filter(x => x.date.startsWith(k)).reduce((a, x) => a + vol(x), 0) });
  }
  return { an: f.an, depuis: from, seances: f.seances, series: l.reduce((a, x) => a + x.sets.length, 0), tonnes: f.tonnes, mois, progres: f.progres, poids: f.poids, pas: f.pas, sommeil: f.sommeil, nuits: f.nuits,
    topExo: top ? { name: top[0], series: top[1] } : null, topSeance: big && vol(big) > 0 ? { date: big.date, label: big.label ?? null, tonnes: vol(big) } : null,
    jours: from ? Math.round((Date.parse(fin) - Date.parse(from)) / 86_400_000) + 1 : 0 };
}
export async function anneeSport(an?: number): Promise<AnneeSport> {
  const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' }), y = an && an >= 2020 && an <= Number(t.slice(0, 4)) ? an : anneeParDefaut(t), fin = t < `${y}-12-31` ? t : `${y}-12-31`;
  const S = await import('./sport-coach.js');
  const [f, att, log, nom] = await Promise.all([anneeFaits(y, fin), S.weekAttendance(`${y}-01-01`, fin), S.readSportLog(), import('./forme-records.js').then(m => m.exNames())]);
  return anneeSportFrom(f, att.done, log, fin, nom);
}
/** « Mon bilan de l'année » dit en janvier = l'année qui vient de finir (la nouvelle est encore vide). */
export const anneeParDefaut = (t: string): number => Number(t.slice(0, 4)) - (t.slice(5, 7) === '01' ? 1 : 0);
export async function monAnnee(an?: number): Promise<string> { const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' }), y = an && an >= 2020 && an <= Number(t.slice(0, 4)) ? an : anneeParDefaut(t); return anneeText(await anneeFaits(y, t)); }
/** Appelé tous les quarts d'heure : ne fait rien hors du 31 décembre entre 18 h et 21 h, et une seule fois. */
export async function jobAnnee(now = new Date()): Promise<boolean> {
  const t = now.toLocaleString('sv-SE', { timeZone: 'Europe/Brussels' }); if (!/-12-31 (?:18|19|20):/.test(t)) return false;
  const k = `annee:dit:${t.slice(0, 4)}`; if (await kvJson<string | null>(k, null)) return false;
  const text = await monAnnee(Number(t.slice(0, 4))); await (await import('../notifications/tg-outbox.js')).queueTelegramMessage(text, undefined, 'kouider', undefined, true); await kvPut(k, '1', 40 * 86_400); return true;
}
