// CE QUE J'AI APPRIS TOUT SEUL (30/12/2026) : ses habitudes MESURÉES, sans qu'il les dise. Le code compte (aucun modèle), donne la preuve, et se tait
// sous le seuil. Jamais de jugement ni d'humeur (une humeur est une supposition). « C'est faux » → le fait disparaît et ne revient pas. Privé : app_kv.
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

export interface Fait { id: string; text: string; proof: string; use: string }
export interface Jour { date: string; sport?: boolean; famille: number; pas?: number; sommeil?: number; off?: boolean }
export interface Traces { sport: Record<string, string>; jours: Jour[]; heures: number[]; ventes: Array<{ d: string; amount: number }>; raisons: string[] }
const J = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const avg = (l: number[]) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), nf = (n: number) => Math.round(n).toLocaleString('fr-FR');
export function learnFrom(t: Traces): Fait[] {
  const out: Fait[] = [];
  const by = new Map<number, { ok: number; n: number }>(); for (const [d, s] of Object.entries(t.sport)) if (/^(done|missed)$/.test(s)) { const x = by.get(wd(d)) ?? { ok: 0, n: 0 }; x.n++; if (s === 'done') x.ok++; by.set(wd(d), x); }
  const days = [...by].filter(([, x]) => x.n >= 4).map(([d, x]) => ({ d, ...x, r: x.ok / x.n })).sort((a, b) => b.r - a.r || b.n - a.n), top = days[0], low = days.at(-1);
  if (top && top.r >= 0.75) out.push({ id: 'sport-fort', text: `Le ${J[top.d]}, tu tiens presque toujours ta séance.`, proof: `${top.ok} faites sur ${top.n}`, use: `placer le plus important le ${J[top.d]}` });
  if (top && low && low.d !== top.d && top.r - low.r >= 0.25) out.push({ id: 'sport-faible', text: `Le ${J[low.d]}, ta séance saute plus souvent.`, proof: `${low.ok} faites sur ${low.n}`, use: `séance courte ou autre jour que le ${J[low.d]}` });
  const pas = (o: boolean) => t.jours.filter(j => j.off === o && (j.pas ?? 0) > 500).map(j => j.pas!), a = pas(true), b = pas(false);
  if (a.length >= 5 && b.length >= 5 && Math.abs(avg(a) - avg(b)) / Math.max(avg(a), avg(b)) >= 0.2) { const w = avg(b) > avg(a); out.push({ id: 'pas', text: w ? 'Tu marches surtout les jours de travail.' : 'Tu marches surtout tes jours libres.', proof: `${nf(avg(b))} pas au travail, ${nf(avg(a))} en repos`, use: w ? 'proposer une marche les jours libres' : 'ne pas demander plus de pas en semaine' }); }
  const so = (o: boolean) => t.jours.filter(j => j.off === o && (j.sommeil ?? 0) > 2).map(j => j.sommeil!), c = so(true), d = so(false), h = (n: number) => `${Math.floor(n)} h ${String(Math.round(n % 1 * 60) % 60).padStart(2, '0')}`;
  if (c.length >= 5 && d.length >= 5 && avg(c) - avg(d) >= 0.6) out.push({ id: 'sommeil', text: 'Tu récupères ton sommeil les jours libres.', proof: `${h(avg(c))} contre ${h(avg(d))}`, use: 'protéger la nuit avant un jour libre' });
  const fa = (o: boolean) => t.jours.filter(j => j.off === o), e = fa(true), g = fa(false), share = (l: Jour[]) => l.filter(j => j.famille > 0).length / Math.max(1, l.length);
  if (e.length >= 6 && g.length >= 6 && share(e) - share(g) >= 0.2) out.push({ id: 'famille', text: 'Tes moments en famille tombent surtout tes jours libres.', proof: `${Math.round(share(e) * 100)} % des jours libres, ${Math.round(share(g) * 100)} % des jours de travail`, use: 'garder ses jours libres sans rappel de travail' });
  if (t.heures.length >= 80) { const w = Array.from({ length: 23 }, (_, i) => ({ i, n: t.heures.filter(x => x === i || x === i + 1).length })).sort((x, y) => y.n - x.n)[0]!; if (w.n / t.heures.length >= 0.18) out.push({ id: 'heures', text: `Tu me parles surtout entre ${w.i} h et ${w.i + 2} h.`, proof: `${Math.round(w.n / t.heures.length * 100)} % de tes messages`, use: `poser les questions importantes entre ${w.i} h et ${w.i + 2} h` }); }
  const v = new Map<string, number>(); for (const x of t.ventes) v.set(x.d, (v.get(x.d) ?? 0) + x.amount);
  const vd = J.map((_, i) => [...v].filter(([k]) => wd(k) === i).map(([, n]) => n)).map((l, i) => ({ i, n: l.length, m: avg(l) })).filter(x => x.n >= 3).sort((x, y) => y.m - x.m);
  if (vd.length >= 3 && vd[0]!.m >= 1.3 * avg(vd.slice(1).map(x => x.m))) out.push({ id: 'ventes', text: `Ton meilleur jour de vente est le ${J[vd[0]!.i]}.`, proof: `sur ${vd[0]!.n} jours notés`, use: `avoir du stock avant le ${J[vd[0]!.i]}` });
  if (t.raisons.filter(r => r === 'temps').length >= 3) out.push({ id: 'temps', text: 'Quand une tâche traîne, c’est presque toujours le temps qui manque.', proof: `${t.raisons.filter(r => r === 'temps').length} fois`, use: 'découper ses tâches en morceaux de 5 minutes' });
  return out;
}
interface Store { at: number; faits: Fait[] }
export async function learned(force = false): Promise<Fait[]> {
  const no = await kvJson<string[]>('perso:appris:faux', []), c = await kvJson<Store | null>('perso:appris', null);
  if (!force && c && Date.now() - c.at < 20 * 3600_000) return c.faits.filter(f => !no.includes(f.id));
  const { supabase } = await import('./supabase.js'), from = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const [E, st, jr, as, msg] = await Promise.all([import('./mon-esprit.js').then(m => m.readDays()), kvJson<{ history?: Record<string, string> }>('kouider:sport:state', {}), kvJson<Array<{ d: string; t: string; cat: string; amount: number; note?: string }>>('perso:journal', []), kvJson<{ why?: Array<{ why: string }> }>('perso:assidu', {}),
    supabase.from('conversations').select('created_at').eq('session_id', 'voice_kouider').eq('role', 'user').gte('created_at', from).order('created_at', { ascending: false }).limit(1000)]);
  const faits = learnFrom({ sport: st.history ?? {}, jours: E.map(d => ({ date: d.date, famille: d.famille?.length ?? 0, ...(d.pas ? { pas: d.pas } : {}), ...(d.sommeil ? { sommeil: d.sommeil } : {}), ...(d.off !== undefined ? { off: d.off } : {}) })), raisons: (as.why ?? []).map(w => w.why),
    heures: ((msg.data ?? []) as Array<{ created_at: string }>).map(m => Number(localNow(Date.parse(m.created_at)).hhmm.slice(0, 2))), ventes: jr.filter(x => x.t === 'vente' && x.cat === 'snus' && x.amount > 0 && !['correction', 'rattrapage'].includes(x.note ?? '')) });
  await kvPut('perso:appris', { at: Date.now(), faits }); return faits.filter(f => !no.includes(f.id));
}
/** « c'est faux » : on ne le redit plus. */
export async function wrongFact(id: string): Promise<Fait[]> { const no = await kvJson<string[]>('perso:appris:faux', []); if (/^[a-z-]{2,20}$/.test(id) && !no.includes(id)) await kvPut('perso:appris:faux', [...no, id]); return learned(); }
export async function learnedLine(): Promise<string> { const l = await learned(); return l.length ? `HABITUDES MESURÉES (sers-t'en pour choisir le moment et le conseil, sans les réciter) : ${l.map(f => `${f.text} → ${f.use}`).join(' ; ')}` : ''; }
export async function learnedText(): Promise<string> { const l = await learned(true); return l.length ? `🧠 Ce que j'ai appris sur toi, sans que tu me le dises :\n${l.map((f, i) => `${i + 1}. ${f.text} (${f.proof})`).join('\n')}\n\nSi l'un est faux, touche « C'est faux » dans COACH › 2027.` : 'Pas encore assez de jours mesurés pour affirmer quelque chose. Je préfère ne rien inventer.'; }
