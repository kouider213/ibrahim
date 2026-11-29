/**
 * Partage du bénéfice FIK entre Kouider et Karim (associés, 29/11/2026).
 *
 * Kouider : « tout ce que Karim va faire, son bénéfice va être 50/50 avec moi : prix payé par le client − prix proprio
 * = bénéfice, et le bénéfice est partagé en 2. Pour les reventes de voitures et autre aussi. » Réponses du 29/11 :
 *   - TOUT FIK (locations, reventes, appart / maison, autres affaires), peu importe qui s'en occupe ;
 *   - seulement ce qui est CRÉÉ à partir du 29/11 (les réservations d'avant restent à Kouider à 100 %) ;
 *   - pas de dépenses FIK à retirer : la marge entière est partagée ;
 *   - SAUF les affaires avec Houari bof (le beau-frère) : pas de 50/50 avec Karim (mot « houari bof » dans les notes,
 *     ou case cochée).
 * Le propriétaire des voitures (Houari) touche toujours son prix proprio : seule la marge est partagée.
 */
import { kvGet, kvSet } from './app-store.js';
import { inAssociateContext } from '../auth/associate.js';

export const SPLIT_SINCE = process.env['FIK_SPLIT_SINCE'] || '2026-11-29';
export const KARIM_PCT = 0.5;

const HOUARI_BOF_RE = /houari\s*bof/i;
const algDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
const r2 = (x: number) => Math.round(x * 100) / 100;

/** La marge de cette affaire est-elle partagée avec Karim ? */
export function splitApplies(b: { created_at?: string | null; notes?: string | null; rented_by?: string | null; houari_bof?: boolean | null }): boolean {
  if (!b.created_at) return false;                       // date inconnue → règle d'avant (100 % Kouider)
  if (b.rented_by === 'Houari') return false;            // location directe du propriétaire : pas de marge FIK
  if (b.houari_bof || HOUARI_BOF_RE.test(String(b.notes ?? ''))) return false;
  return algDate(b.created_at) >= SPLIT_SINCE;
}

/** Parts de la marge : { kouider, karim }. */
export function splitMargin(margin: number | null, applies: boolean): { kouider: number | null; karim: number | null } {
  if (margin == null) return { kouider: null, karim: null };
  if (!applies) return { kouider: margin, karim: 0 };
  const karim = r2(margin * KARIM_PCT);
  return { kouider: r2(margin - karim), karim };
}

/** Part de celui qui regarde : Karim (contexte associé) ou Kouider. */
export function viewerShare(margin: number | null, applies: boolean): number | null {
  const s = splitMargin(margin, applies);
  return inAssociateContext() ? s.karim : s.kouider;
}

// ── Autres affaires FIK (reventes de voitures, appart / maison, autres) ─────────────────────────────────────
export interface SplitDeal { id: string; d: string; at: string; who: 'kouider' | 'karim'; cat: string; label: string; margin: number; kouider: number; karim: number; houari_bof?: boolean }
const DEALS_KEY = 'fik:split_deals';

export async function listSplitDeals(): Promise<SplitDeal[]> {
  try { return JSON.parse((await kvGet(DEALS_KEY)) ?? '[]') as SplitDeal[]; } catch { return []; }
}

export async function addSplitDeal(p: { who: 'kouider' | 'karim'; cat: string; label: string; margin: number; d?: string; houari_bof?: boolean }): Promise<SplitDeal> {
  const at = new Date().toISOString();
  const applies = splitApplies({ created_at: at, houari_bof: p.houari_bof, notes: p.label });
  const s = splitMargin(r2(p.margin), applies);
  const deal: SplitDeal = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, d: p.d ?? algDate(at), at, who: p.who, cat: p.cat, label: p.label.slice(0, 80), margin: r2(p.margin), kouider: s.kouider ?? 0, karim: s.karim ?? 0, ...(applies ? {} : { houari_bof: true }) };
  const l = await listSplitDeals();
  l.push(deal);
  await kvSet(DEALS_KEY, JSON.stringify(l.slice(-500)));
  return deal;
}

const CAT_LABEL: Record<string, string> = { 'vente-voiture': 'Vente voiture', appartement: 'Appart / maison', autre: 'Autre' };
const eur = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;

/** Bilan du partage pour un mois (YYYY-MM) : locations + autres affaires. */
export async function splitBilan(month?: string): Promise<string> {
  const ym = /^\d{4}-\d{2}$/.test(String(month ?? '')) ? month! : algDate(new Date().toISOString()).slice(0, 7);
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const { getFinancialReport } = await import('./finance.js');
  const rep = await getFinancialReport(y, m);
  const shared = rep.bookings.filter(b => b.split);
  const w = (b: { share?: number }) => b.share ?? 1;
  const locMargin = r2(shared.reduce((s, b) => s + (b.fik_margin ?? 0) * w(b), 0));
  const locKarim = r2(shared.reduce((s, b) => s + (b.karim_share ?? 0) * w(b), 0));
  const deals = (await listSplitDeals()).filter(d => d.d.startsWith(ym));
  const sharedDeals = deals.filter(d => !d.houari_bof);
  const dealsMargin = r2(sharedDeals.reduce((s, d) => s + d.margin, 0));
  const dealsKarim = r2(sharedDeals.reduce((s, d) => s + d.karim, 0));
  const missing = shared.filter(b => b.fik_margin == null).length;
  const lines = [
    `🤝 PARTAGE KOUIDER / KARIM (50/50) — ${ym.slice(5)}/${ym.slice(0, 4)} (affaires créées depuis le ${SPLIT_SINCE.split('-').reverse().join('/')})`,
    `🚗 Locations : ${shared.length} résa · marge ${eur(locMargin)} (prix client − prix proprio, part du mois) → ${eur(locKarim)} chacun`,
    ...shared.map(b => `  • ${b.client_name} — ${b.car_name} : marge ${b.fik_margin != null ? eur(b.fik_margin) : '❓ prix proprio manquant'}`),
    `🏷️ Autres affaires : ${sharedDeals.length} · marge ${eur(dealsMargin)} → ${eur(dealsKarim)} chacun`,
    ...sharedDeals.map(d => `  • ${d.d.slice(8)}/${d.d.slice(5, 7)} ${CAT_LABEL[d.cat] ?? d.cat} « ${d.label} » (noté par ${d.who === 'karim' ? 'Karim' : 'Kouider'}) : ${eur(d.margin)}`),
    `💰 TOTAL : marge ${eur(r2(locMargin + dealsMargin))} → Kouider ${eur(r2(locMargin + dealsMargin - locKarim - dealsKarim))} · Karim ${eur(r2(locKarim + dealsKarim))}`,
  ];
  if (missing) lines.push(`⚠️ ${missing} location(s) sans prix proprio : leur marge n'est pas comptée.`);
  const excluded = deals.length - sharedDeals.length;
  if (excluded && !inAssociateContext()) lines.push(`(${excluded} affaire(s) avec Houari bof, hors partage)`);
  return lines.join('\n');
}

export const partageFikTool = {
  name: 'partage_fik',
  description: "Partage 50/50 du bénéfice FIK entre Kouider et Karim (associés) : bénéfice = prix client − prix proprio, partagé en 2, pour tout ce qui est créé depuis le 29/11 (locations, reventes de voitures, appart / maison, autres) — SAUF les affaires avec Houari bof. action='bilan' (« combien on a fait ce mois », « c'est quoi ma part ») ; action='ajouter' pour noter une affaire qui n'est pas une location (revente de voiture, appart / maison…) : margin = bénéfice (prix client − prix proprio / prix d'achat), label, cat, houari_bof=true si c'est avec Houari bof.",
  input_schema: {
    type: 'object' as const,
    properties: {
      action:     { type: 'string', enum: ['bilan', 'ajouter'] },
      month:      { type: 'string', description: 'bilan : mois YYYY-MM (défaut : mois en cours)' },
      cat:        { type: 'string', enum: ['vente-voiture', 'appartement', 'autre'] },
      label:      { type: 'string', description: 'ajouter : ce que c\'est (« Clio vendue à Ahmed »)' },
      margin:     { type: 'number', description: 'ajouter : bénéfice en € (prix client − prix proprio)' },
      houari_bof: { type: 'boolean', description: 'ajouter : true = affaire avec Houari bof → pas de partage' },
    },
    required: ['action'],
  },
};

export async function partageFik(input: Record<string, unknown>): Promise<string> {
  const who = inAssociateContext() ? 'karim' : 'kouider';
  if (input['action'] === 'ajouter') {
    const margin = Number(input['margin']);
    const label = String(input['label'] ?? '').trim();
    if (!(margin > 0) || !label) return 'Il me faut le bénéfice (prix client − prix proprio) et ce que c\'est.';
    if (who === 'karim' && input['houari_bof']) return 'Les affaires avec Houari bof, c\'est Kouider qui les note.';
    const cat = ['vente-voiture', 'appartement', 'autre'].includes(String(input['cat'])) ? String(input['cat']) : 'autre';
    const d = await addSplitDeal({ who, cat, label, margin, houari_bof: input['houari_bof'] === true });
    return d.houari_bof
      ? `✅ Noté : ${label} — ${eur(d.margin)} (avec Houari bof, pas de partage avec Karim).`
      : `✅ Noté : ${label} — bénéfice ${eur(d.margin)} → ${eur(d.kouider)} pour Kouider, ${eur(d.karim)} pour Karim.`;
  }
  return splitBilan(String(input['month'] ?? ''));
}
