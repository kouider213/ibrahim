// 20/12/2026 — Négocier devant le vendeur (« il descend à 2300 ») et comparer les voitures à voir. Calculs du code, aucune IA, jamais au-dessus du maximum.
import { eur } from './car-sound.js';
import { r50, type CarPass } from './flip-signals.js';
export interface TalkCar { title: string; demande?: number | null; max: number | null }
/** Son dernier prix à lui (dit) + notre dernière offre → quoi répondre, en français et en néerlandais. */
export function answer(c: TalkCar, il: number, moi?: number | null): string {
  if (!(il > 0)) return 'Il demande combien ?'; if (c.max == null) return `Je n'ai pas de prix maximum pour ${c.title}. Envoie le lien de l'annonce et je le calcule.`;
  const say = (n: number, fr: string, nl: string) => `👉 Propose ${eur(n)}.\n« ${fr} »\nEn néerlandais : « ${nl} »`, p = (n: number) => eur(n);
  if (il <= c.max) {
    const gain = c.max - il, next = moi && moi < il ? r50((moi + il) / 2) : r50(il * 0.95);
    if (next >= il || il - next < 50 || (moi != null && next <= moi)) return `✅ ${eur(il)}, c'est bon pour toi : ${eur(gain)} sous ton maximum. Accepte, après l'essai et le Car-Pass.`;
    return `✅ ${eur(il)}, c'est déjà bon pour toi : ${eur(gain)} sous ton maximum. Essaie une fois de plus, puis accepte.\n\n${say(next, `À ${p(next)}, je paie tout de suite et on fait les papiers maintenant.`, `Voor ${p(next)} betaal ik meteen en regelen we nu de papieren.`)}`;
  }
  const last = r50(c.max), from = moi ?? r50(last * 0.92), next = Math.min(last, r50((from + last) / 2)), fin = moi != null && (moi >= last || last - moi <= 50);
  if (c.max < 200) return '⛔ À ce prix et avec les réparations, n\'achète pas.';
  if (fin) return `⛔ Il reste à ${eur(il)}, ton maximum est ${eur(c.max)}. Ne monte plus.\n« ${p(last)}, c'est mon dernier prix. Je vous laisse mon numéro. »\nEn néerlandais : « ${p(last)} is mijn laatste bod. Ik laat u mijn nummer. »\nPuis pars. Beaucoup rappellent.`;
  return `Il est ${eur(il - c.max)} au-dessus de ton maximum (${eur(c.max)}).\n\n${say(next, `Avec les frais à faire, je peux aller à ${p(next)}, payé tout de suite.`, `Met de kosten die er nog aan zijn, kan ik tot ${p(next)} gaan, meteen betaald.`)}\n\nEnsuite, ton dernier prix est ${eur(last)}.`;
}
export interface CmpCar { title: string; demande?: number | null; max: number | null; km?: number | null; year?: number | null; trouve?: string[]; sons?: Array<{ niveau: string }>; carpass?: CarPass; checks?: string[]; plan?: { resale: number; frais: number; rep: number; profit: number; jours: number }; trouveEur?: number }
/** Classement par marge réelle : ce qu'il reste sous le prix maximum, moins les doutes. Sans prix maximum : en bas, jamais inventé. */
export function compareCars(l: CmpCar[]): string {
  if (l.length < 2) return 'Il faut au moins deux voitures à voir pour comparer.';
  const x = l.map(c => { const marge = c.max != null && c.demande != null ? c.max - c.demande : null, bruit = c.sons?.[c.sons.length - 1]?.niveau, gain = c.plan ? c.plan.profit - (c.trouveEur ?? 0) : null;
    const doutes = [c.sons?.length && (bruit === 'probable' || bruit === 'possible') ? 'bruit moteur' : '', c.carpass ? '' : 'Car-Pass pas vu', ...(c.trouve?.length ? [`${c.trouve.length} défaut${c.trouve.length > 1 ? 's' : ''} noté${c.trouve.length > 1 ? 's' : ''}`] : [])].filter(Boolean); return { c, marge, gain, doutes, note: gain == null ? -1e9 : gain + Math.min(0, marge ?? 0) * 0.5 - doutes.length * 60 - (c.plan!.jours ?? 0) * 3 }; }).sort((a, b) => b.note - a.note).slice(0, 6);
  const head = x[0]!.gain != null && x[0]!.gain > 0 ? `🏆 Je prendrais ${x[0]!.c.title}${x[1]!.gain != null ? `, environ ${eur(Math.max(0, x[0]!.gain - x[1]!.gain))} de mieux que la suivante` : ''}.` : 'Aucune ne laisse de bénéfice au prix demandé : négocie, ou laisse tomber.';
  return [head.replace('environ 0 €', 'à peu près au même bénéfice').replace(/à peu près au même bénéfice de mieux que la suivante/, 'presque à égalité avec la suivante'), ...x.map((y, i) => `${i + 1}. ${y.c.title}${y.c.km ? `, ${y.c.km.toLocaleString('fr-FR')} km` : ''}\n   ${y.c.demande != null ? `Il demande ${eur(y.c.demande)}` : 'Prix demandé pas noté'}${y.c.max != null ? `, ton maximum ${eur(y.c.max)}` : ', pas analysée'}\n   ${y.gain != null ? `Bénéfice prévu : ${eur(y.gain)}, vendue en ${y.c.plan!.jours} jours environ` : 'Envoie le lien de l\'annonce pour le bénéfice'}${y.doutes.length ? `\n   À régler : ${y.doutes.join(', ')}` : ''}`)].join('\n\n');
}
