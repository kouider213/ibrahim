// MON CAPITAL (20/12/2026, Kouider : « le but c'est de faire de l'achat-revente pour construire un capital et ensuite construire FIK Conciergerie »).
// Kouider seul : absent de tout ce que reçoit un associé (route, page, outil). Montants uniquement en base, jamais dans le dépôt.
// Jamais l'épargne : seulement l'argent qu'il dit lui-même avoir mis de côté pour les voitures. Rien d'inventé : sans vente, les calculs partent de ses réglages, et c'est dit.
import { inAssociateContext } from '../auth/associate.js';
import { kvGetStrict } from './app-store.js';
import { kvPut } from './ai-util.js';
import { costLines, sumCosts, tvaMarge } from './flip-cost.js';
import { FlipError, eur, flipCfg, flipDeals, type View } from './flip.js';
import type { FlipCfg } from './flip-core.js';

const KEY = 'flip:capital';
export interface Mv { id: string; d: string; eur: number; k: 'mis' | 'repris' | 'fik' }   // eur toujours positif ; fik = sorti pour construire FIK Conciergerie
/** base = ce qu'il avait déjà payé pour chaque voiture le jour du départ ; ignore = voitures déjà vendues ce jour-là (leur argent est dans la somme de départ). */
export interface Cap { le: string; base: Record<string, number>; ignore: string[]; mv: Mv[]; but: number | null }
type D = Pick<View, 'id' | 'title' | 'etat' | 'achat' | 'vendu' | 'venduLe' | 'achatLe' | 'math'>;
type C = Pick<FlipCfg, 'budget' | 'frais' | 'garde' | 'assurance' | 'minProfit' | 'impot' | 'inscrit'>;
const r2 = (n: number) => Math.round(n * 100) / 100, r50 = (n: number) => Math.max(0, Math.floor(n / 50) * 50);

/** Ce qui lui revient sur une vente, et ce qu'il doit garder pour les impôts (selon ses réglages). Perte : au prorata de ce qu'il avait payé. */
function part(d: D, cfg: C): { gain: number; garder: number } {
  const g = d.math.gain ?? 0, k = g > 0 ? d.math.parts?.kouider ?? g : d.math.cout > 0 ? g * d.math.paye.kouider / d.math.cout : 0;
  if (k <= 0) return { gain: r2(k), garder: 0 };
  const tva = cfg.inscrit && d.vendu != null && d.achat != null ? Math.min(k, tvaMarge(d.vendu, d.achat) * (k / g)) : 0;
  return { gain: r2(k), garder: r2(tva + (k - tva) * cfg.impot / 100) };
}

export function capital(cap: Cap, deals: D[], cfg: C) {
  const l = deals.filter(d => d.achat != null && !cap.ignore.includes(d.id)), sold = l.filter(d => d.etat === 'vendue'), open = l.filter(d => d.etat !== 'vendue');
  const mv = (k: Mv['k']) => cap.mv.filter(m => m.k === k).reduce((s, m) => s + m.eur, 0), b = (d: D) => cap.base[d.id] ?? 0, parts = new Map(sold.map(d => [d.id, part(d, cfg)]));
  const gain = r2(sold.reduce((s, d) => s + parts.get(d.id)!.gain, 0)), garder = r2(sold.reduce((s, d) => s + parts.get(d.id)!.garder, 0)), bloque = r2(open.reduce((s, d) => s + d.math.paye.kouider, 0));
  const mis = r2(mv('mis') - mv('repris')), fik = r2(mv('fik'));
  const dispo = r2(mis - fik - garder + sold.reduce((s, d) => s + b(d) + parts.get(d.id)!.gain, 0) - open.reduce((s, d) => s + d.math.paye.kouider - b(d), 0)), total = r2(dispo + bloque);
  // Une voiture : ses vrais achats dès le premier, sinon son prix maximum et les frais habituels d'un mois
  const frais = sumCosts(costLines(cfg, 30)), achats = deals.filter(d => d.achat != null), besoin = achats.length ? Math.round(achats.reduce((s, d) => s + d.math.cout, 0) / achats.length) : cfg.budget + frais;
  const v = deals.filter(d => d.etat === 'vendue' && d.math.gain != null), vrai = v.length >= 3, moyenBrut = v.length ? Math.round(v.reduce((s, d) => s + d.math.gain!, 0) / v.length) : null;
  const net = vrai ? v.reduce((s, d) => { const p = part(d, cfg); return s + p.gain - p.garder; }, 0) / v.length : cfg.minProfit * (1 - cfg.impot / 100), jv = v.filter(d => d.math.jours != null), jours = vrai && jv.length ? Math.round(jv.reduce((s, d) => s + d.math.jours!, 0) / jv.length) : null;
  const avance = r2(total + fik), reste = cap.but != null ? Math.max(0, r2(cap.but - avance)) : null, ventes = reste && net > 0 ? Math.ceil(reste / net) : reste === 0 ? 0 : null;
  const pct = (a: number, z: number) => Math.round(Math.max(0, Math.min(1, z > 0 ? a / z : 1)) * 100);
  const etapes = [
    { id: 'regle', titre: 'Être en règle', fait: cfg.inscrit, pct: cfg.inscrit ? 100 : 0, sub: cfg.inscrit ? 'Inscrit comme vendeur' : 'Voir un guichet d\'entreprises avant d\'acheter pour revendre' },
    { id: 'premiere', titre: 'Première voiture', fait: achats.length > 0, pct: achats.length ? 100 : pct(total, besoin), sub: achats.length ? 'Achetée' : total >= besoin ? 'Tu as de quoi l\'acheter, frais compris' : `Il faut environ ${eur(besoin)}, frais compris` },
    { id: 'trois', titre: '3 voitures vendues', fait: vrai && moyenBrut! >= cfg.minProfit, pct: vrai && moyenBrut! < cfg.minProfit ? 90 : pct(v.length, 3), sub: v.length ? `${Math.min(v.length, 99)} vendue${v.length > 1 ? 's' : ''}, ${moyenBrut! >= 0 ? `${eur(moyenBrut!)} gagnés` : `${eur(-moyenBrut!)} perdus`} par voiture (vise ${eur(cfg.minProfit)})` : `Au moins ${eur(cfg.minProfit)} gagnés par voiture en moyenne` },
    { id: 'deux', titre: 'Deux voitures en même temps', fait: total >= 2 * besoin, pct: pct(total, 2 * besoin), sub: `Il faut environ ${eur(2 * besoin)}` },
    { id: 'fik', titre: 'Construire FIK Conciergerie', fait: cap.but != null && avance >= cap.but, pct: cap.but != null ? pct(avance, cap.but) : 0, sub: cap.but != null ? `${eur(Math.max(0, avance))} sur ${eur(cap.but)}` : 'Choisis le montant qu\'il te faut' },
  ];
  // Courbe : argent mis, gains, reprises, dans l'ordre (l'argent parti dans FIK reste compté)
  const ev = [...cap.mv.filter(m => m.k !== 'fik').map(m => ({ d: m.d, e: m.k === 'mis' ? m.eur : -m.eur })), ...sold.map(d => ({ d: d.venduLe ?? cap.le, e: parts.get(d.id)!.gain - parts.get(d.id)!.garder }))].sort((a, z) => a.d.localeCompare(z.d));
  let s = Object.values(cap.base).reduce((x, y) => x + y, 0); const courbe = ev.map(x => (s = r2(s + x.e)));
  return { on: true as const, le: cap.le, total, dispo, bloque, gain, garder, mis, fik, but: cap.but, pct: cap.but != null ? pct(avance, cap.but) : null, reste, ventes, parVente: Math.round(net), vrai, jours, mois: ventes && jours ? Math.max(1, Math.ceil(ventes * Math.max(1, jours) / 30)) : null, acheter: r50(dispo - frais), frais, besoin, etapes, courbe, mv: [...cap.mv].reverse().slice(0, 30) };
}
export type CapView = ReturnType<typeof capital>;

const read = async (): Promise<Cap | null> => { const v = await kvGetStrict(KEY); return v ? JSON.parse(v) as Cap : null; };   // panne = erreur, jamais « 0 € »
const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
const owner = () => { if (inAssociateContext()) throw new FlipError('Action inconnue.'); };
export async function capitalView(deals?: View[]): Promise<CapView | { on: false }> { owner(); const c = await read(); return c ? capital(c, deals ?? await flipDeals(), await flipCfg()) : { on: false }; }

let chain: Promise<unknown> = Promise.resolve();
const amount = (v: unknown, min: number, max: number): number => { const n = Number(String(v ?? '').replace(/[\s\u202f€]/g, '').replace(',', '.')); if (v == null || v === '' || !Number.isFinite(n) || n < min || n > max) throw new FlipError('Écris un montant en euros.'); return r2(n); };
/** depart (0 accepté), mis, repris, fik, but, retirer (une ligne notée par erreur). L'un après l'autre. */
export async function capitalAct(b: Record<string, unknown>): Promise<{ message: string; capital: CapView }> {
  owner();
  const run = async () => {
    const k = String(b['quoi'] ?? ''), deals = await flipDeals(), cfg = await flipCfg(); let c = await read(), message = '';
    const add = (kind: Mv['k'], e: number) => c!.mv.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, d: day(), eur: e, k: kind });
    if (!c && !['depart', 'mis'].includes(k)) throw new FlipError('Dis-moi d\'abord avec combien tu commences. 0 € marche aussi.');
    switch (k) {
      case 'depart': case 'mis': {
        const e = amount(b['eur'], c ? 0.01 : 0, 1_000_000);
        if (c && k === 'depart') throw new FlipError('Ton capital est déjà suivi. Ajoute ou reprends de l\'argent.');
        const first = !c; c ??= { le: day(), base: Object.fromEntries(deals.filter(d => d.achat != null && d.etat !== 'vendue').map(d => [d.id, d.math.paye.kouider])), ignore: deals.filter(d => d.etat === 'vendue').map(d => d.id), mv: [], but: null };
        if (e) add('mis', e); message = first ? `C'est parti avec ${eur(e)}.` : `${eur(e)} ajoutés.`; break;
      }
      case 'repris': case 'fik': { const e = amount(b['eur'], 0.01, 1_000_000), now = capital(c!, deals, cfg); if (e > now.dispo) throw new FlipError(now.dispo > 0 ? `Il te reste ${eur(now.dispo)} de disponible.` : 'Tu n\'as rien de disponible pour le moment.'); add(k, e); message = k === 'fik' ? `${eur(e)} mis dans FIK Conciergerie.` : `${eur(e)} repris.`; break; }
      case 'but': c!.but = amount(b['eur'], 100, 10_000_000); message = `Objectif : ${eur(c!.but)} pour FIK Conciergerie.`; break;
      case 'retirer': { const n = c!.mv.length; c!.mv = c!.mv.filter(m => m.id !== b['id']); if (c!.mv.length === n) throw new FlipError('Ligne introuvable.'); message = 'Ligne retirée.'; break; }
      default: throw new FlipError('Action inconnue.');
    }
    await kvPut(KEY, c); return { message, capital: capital(c!, deals, cfg) };
  };
  const p = chain.then(run, run); chain = p.catch(() => {}); return p;
}

/** Ce qu'il doit faire maintenant : une seule chose. */
export function suivant(c: CapView): string {
  if (c.dispo < 0) return `Tes achats dépassent ton argent noté de ${eur(-c.dispo)}. Note l'argent que tu as ajouté.`;
  const e = c.etapes.find(x => !x.fait && !(x.id === 'regle' && c.total < c.besoin * 0.5));   // l'inscription coûte : pas avant d'approcher de la première voiture
  return !e ? 'Ton objectif est atteint. Tu peux passer à FIK Conciergerie.' : e.id === 'regle' ? 'Demande à un guichet d\'entreprises ce qu\'il te faut pour revendre des voitures.'
    : e.id === 'premiere' ? (c.total >= c.besoin ? 'Va voir une voiture notée « À aller voir ».' : `Il te manque ${eur(c.besoin - c.total)} pour la première voiture, frais compris.`)
    : e.id === 'trois' ? (c.bloque > 0 ? 'Vends d\'abord ta voiture, puis remets l\'argent dans la suivante.' : 'Remets tout dans la prochaine voiture.')
    : e.id === 'deux' ? `Encore ${eur(Math.max(0, 2 * c.besoin - c.total))} pour avoir deux voitures en même temps.` : c.but == null ? 'Choisis le montant qu\'il te faut pour FIK Conciergerie.' : `Encore ${eur(c.reste ?? 0)} pour FIK Conciergerie.`;
}
export async function capitalTool(i: Record<string, unknown>): Promise<string> {
  if (inAssociateContext()) return 'Je ne peux pas faire ça ici.';
  try {
    const a = String(i['action'] ?? 'voir'), v = a === 'voir' ? await capitalView() : null, r = v ? null : await capitalAct({ quoi: a, eur: i['montant'] }), c = v ?? r!.capital;
    if (!c.on) return 'Le capital achat-revente n\'est pas encore commencé. Demande-lui avec combien il commence (argent mis de côté pour les voitures, pas son épargne ; 0 € marche aussi).';
    return [r?.message, `Capital voitures : ${eur(c.total)}, dont ${eur(c.dispo)} disponibles et ${eur(c.bloque)} dans des voitures. Gagné depuis le départ : ${eur(c.gain)}${c.garder ? ` (${eur(c.garder)} à garder pour les impôts, déjà enlevés)` : ''}.${c.fik ? ` Déjà mis dans FIK : ${eur(c.fik)}.` : ''}`,
      c.acheter > 0 ? `Il peut acheter une voiture jusqu'à ${eur(c.acheter)}, en gardant ${eur(c.frais)} pour les frais.` : '',
      c.but != null ? `Objectif FIK Conciergerie : ${eur(c.but)}, ${c.pct} % fait${c.reste && c.ventes ? `. Reste ${eur(c.reste)}, soit environ ${c.ventes} vente(s) à ${eur(c.parVente)} net (${c.vrai ? 'sa moyenne réelle' : 'le minimum de ses réglages, pas encore une moyenne réelle'})${c.mois ? `, à peu près ${c.mois} mois une voiture à la fois` : ''}` : ''}.` : 'Objectif FIK pas encore choisi.',
      `Maintenant : ${suivant(c)}`].filter(Boolean).join('\n');
  } catch (e) { if (e instanceof FlipError) return `❌ ${e.message}`; throw e; }
}
