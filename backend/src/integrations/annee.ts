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
  return b.length ? `🎆 Ton année ${f.an}\n\n${b.join('\n\n')}\n\nQuelle est LA chose que tu veux réussir en ${f.an + 1} ? Réponds-moi, je la garde.` : `Je n'ai pas encore assez de données pour ${f.an}.`;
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
    .filter((x): x is NonNullable<typeof x> => !!x && x.a > x.de).sort((x, y) => y.a / y.de - x.a / x.de).slice(0, 3);
  const nuits = h.map(x => x.sleep_h ?? 0).filter(x => x > 2), best = e.filter(x => x.top).sort((x, y) => y.score - x.score)[0], first = (x: string[]) => [...x].sort()[0] ?? null;
  const loc = fin2?.bookings.filter(b => b.start_date >= from && b.start_date <= to) ?? [];
  return { an, seances: att?.done.length ?? 0, tonnes: l.flatMap(x => x.sets).reduce((a, x) => a + (x.kg ?? 0) * (x.reps ?? 0), 0) / 1000, sportDepuis: first(att?.done ?? []), progres,
    sommeil: moy(nuits), nuits: nuits.length, pas: moy(h.map(x => x.steps ?? 0).filter(x => x > 300)), poids: w.length > 1 && w[0]![0] !== w[w.length - 1]![0] ? { de: w[0]![1].weight!, a: w[w.length - 1]![1].weight!, d1: w[0]![0], d2: w[w.length - 1]![0] } : null,
    famille: e.filter(x => x.famille?.length).length, meilleur: best ? { d: best.date, top: best.top!.replace(/\b(S|s)(on|a|es)\b/g, (_, s: string, x: string) => (s === 'S' ? 'T' : 't') + x).slice(0, 140) } : null, journalDepuis: first(e.map(x => x.date)),
    fik: loc.length ? { locations: loc.length, profit: loc.reduce((a, b) => a + (b.kouider_profit ?? 0), 0), sansPrix: loc.filter(b => b.kouider_profit == null).length } : null,
    gagne: argent?.ventes || null, argentDepuis: first(journal.map(x => x.d).filter(dans)) };
}
export async function monAnnee(an?: number): Promise<string> { const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' }); return anneeText(await anneeFaits(an && an >= 2020 && an <= Number(t.slice(0, 4)) ? an : Number(t.slice(0, 4)), t)); }
/** Appelé tous les quarts d'heure : ne fait rien hors du 31 décembre entre 18 h et 21 h, et une seule fois. */
export async function jobAnnee(now = new Date()): Promise<boolean> {
  const t = now.toLocaleString('sv-SE', { timeZone: 'Europe/Brussels' }); if (!/-12-31 (?:18|19|20):/.test(t)) return false;
  const k = `annee:dit:${t.slice(0, 4)}`; if (await kvJson<string | null>(k, null)) return false;
  const text = await monAnnee(Number(t.slice(0, 4))); await (await import('../notifications/tg-outbox.js')).queueTelegramMessage(text, undefined, 'kouider', undefined, true); await kvPut(k, '1', 40 * 86_400); return true;
}
