// TABLEAU DE BORD (30/12/2026) : quatre lignes, corps, argent, FIK, famille, sur un jour, une semaine ou un mois. Mêmes sources que les autres pages.
// Rien n'est inventé : donnée absente = « rien noté ». Comparé à la période d'avant de même longueur, et une seule action par ligne.
import { kvJson } from './ai-util.js';
import { localNow } from './morning-routine.js';

export type Periode = 'jour' | 'semaine' | 'mois';
export interface Brut { sleep: number | null; steps: number | null; seances: number; ventes: number; depenses: number; demandes: number; louees: number; famille: number; jours: number }
export interface Ligne { id: 'corps' | 'argent' | 'fik' | 'famille'; title: string; main: string; sub: string; sens: 'mieux' | 'moins' | 'pareil' | null; act: string; page: string }
export const LEN: Record<Periode, number> = { jour: 1, semaine: 7, mois: 30 };
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`, s = (n: number) => (n > 1 ? 's' : ''), nb = (n: number) => (Math.round(n * 10) / 10).toLocaleString('fr-FR');
const sens = (a: number | null, b: number | null, near = 0.05): Ligne['sens'] => (a === null || b === null || (!a && !b) ? null : Math.abs(a - b) <= Math.max(Math.abs(b) * near, 0.01) ? 'pareil' : a > b ? 'mieux' : 'moins');
export function lignes(p: Periode, a: Brut, b: Brut, x: { sick: boolean; poids: string | null; attente: number }): Ligne[] {
  const h = a.sleep === null ? null : `${Math.floor(a.sleep)} h ${String(Math.round((a.sleep % 1) * 60) % 60).padStart(2, '0')}`;
  return [
    { id: 'corps', title: 'Corps', main: h ? `${h} de sommeil` : 'Sommeil pas noté', sub: [p !== 'jour' || a.seances ? `${a.seances} séance${s(a.seances)}` : '', a.steps !== null ? `${Math.round(a.steps).toLocaleString('fr-FR')} pas${p === 'jour' ? '' : ' par jour'}` : '', x.poids ?? ''].filter(Boolean).join(' · '), sens: sens(a.sleep, b.sleep, 0.03),
      act: x.sick ? 'Guéris d’abord : dors, bois, mange à ta faim.' : a.sleep !== null && a.sleep < 6.5 ? 'Couche-toi à 23 h ce soir.' : a.seances < b.seances ? 'Pose ta prochaine séance.' : 'Continue comme ça.', page: 'sport' },
    { id: 'argent', title: 'Argent', main: a.ventes ? `${eur(a.ventes)} de ventes` : 'Aucune vente notée', sub: a.depenses ? `${eur(a.depenses)} dépensés` : 'Aucune dépense notée', sens: sens(a.ventes, b.ventes),
      act: !a.ventes && p !== 'jour' ? 'Note tes ventes : sans elles, tes chiffres sont faux.' : a.depenses > b.depenses * 1.3 && a.depenses - b.depenses > 50 ? `Tu dépenses ${eur(a.depenses - b.depenses)} de plus qu’avant : regarde où.` : 'Mets ta petite part de côté.', page: 'argent' },
    { id: 'fik', title: 'FIK', main: `${a.demandes} demande${s(a.demandes)}`, sub: a.louees ? `${a.louees} location${s(a.louees)} conclue${s(a.louees)}` : a.demandes ? 'Réponds à chacune le jour même' : '', sens: sens(a.demandes, b.demandes),
      act: x.attente ? `${x.attente} demande${s(x.attente)} à ouvrir aujourd’hui.` : 'Une pub courte ou un ancien client à recontacter.', page: 'leads' },
    { id: 'famille', title: 'Famille', main: p === 'jour' ? (a.famille ? 'Un vrai moment noté' : 'Rien noté') : `${a.famille} moment${s(a.famille)} noté${s(a.famille)}`, sub: p === 'jour' ? '' : `sur ${nb(LEN[p])} jours`, sens: sens(a.famille, b.famille),
      act: a.famille ? 'Garde ce rythme.' : 'Trente minutes sans téléphone avec ta femme et ton fils.', page: 'coach' },
  ];
}
async function brut(from: string, to: string, demandes: Array<{ d: string; ok: boolean }>): Promise<Brut> {
  const [health, sport, money, days] = await Promise.all([
    kvJson<Array<{ date: string; sleep_h?: number; steps?: number }>>('health:daily', []), import('./sport-coach.js').then(m => m.weekAttendance(from, to)).catch(() => ({ done: [] as string[] })),
    import('./mon-argent.js').then(m => m.periodMoney(add(from, -1), to)).catch(() => ({ ventes: 0, depenses: 0 })), import('./mon-esprit.js').then(m => m.readDays()).catch(() => []),
  ]);
  const inn = <T extends { date: string }>(l: T[]) => l.filter(x => x.date >= from && x.date <= to), avg = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null), h = inn(health), q = demandes.filter(x => x.d >= from && x.d <= to);
  return { sleep: avg(h.map(x => x.sleep_h ?? 0).filter(v => v > 0)), steps: avg(h.map(x => x.steps ?? 0).filter(v => v > 0)), seances: sport.done.length, ventes: money.ventes, depenses: money.depenses, demandes: q.length, louees: q.filter(x => x.ok).length, famille: inn(days).filter(x => !!x.famille?.length).length, jours: h.length };
}
export async function bord(p: Periode): Promise<{ periode: Periode; lignes: Ligne[] }> {
  const { withKvSnapshot } = await import('./app-store.js');
  return withKvSnapshot(async () => {
    const to = localNow().date, n = LEN[p], from = add(to, 1 - n);
    const D = await import('../api/routes/demandes.js'), all = (await D.collectDemandes().catch(() => [])) as Array<{ status?: string; created_at?: string; fields?: Record<string, unknown> }>;
    const l = all.map(d => ({ d: String(d.fields?.['first_at'] ?? d.created_at ?? '').slice(0, 10), ok: /conclu|confirm|active|complet/i.test(d.status ?? ''), wait: /nouveau|new|pending/i.test(d.status ?? '') }));
    const [a, b, sick, v] = await Promise.all([brut(from, to, l), brut(add(from, -n), add(from, -1), l), import('./sport-coach.js').then(m => m.sickOn()).catch(() => false), import('./prime.js').then(m => m.primeView()).catch(() => null)]);
    return { periode: p, lignes: lignes(p, a, b, { sick, poids: v?.body.find(x => x.id === 'poids')?.now ?? null, attente: l.filter(x => x.wait && x.d >= add(to, -30)).length }) };
  }, 'bord');
}
export async function bordText(p: Periode = 'semaine'): Promise<string> {
  const v = await bord(p), M = { mieux: '↗︎', moins: '↘︎', pareil: '→' };
  return `📊 Où tu en es, ${p === 'jour' ? 'aujourd’hui' : p === 'semaine' ? 'sur 7 jours' : 'sur 30 jours'}\n\n${v.lignes.map(l => `${l.title} ${l.sens ? M[l.sens] : ''}\n${l.main}${l.sub ? ` · ${l.sub}` : ''}\n👉 ${l.act}`).join('\n\n')}`;
}
export const parseBord = (raw: string): Periode | null => { const t = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").trim(); if (t.length > 70 || !/^(dzaryx,? )?(ou j'?en suis|ou en suis[- ]je|(montre |donne |envoie )?(moi )?(mon |le )?tableau de bord)\b(?!.*\b(objectifs?|liberte|seche|livre|lecture)\b)/.test(t)) return null; return /mois/.test(t) ? 'mois' : /aujourd|jour\b/.test(t) ? 'jour' : 'semaine'; };
