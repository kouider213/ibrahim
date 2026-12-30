// PRIX À LA PIÈCE (30/12/2026) : un seul réglage lu partout (app, Telegram, stock, précommandes, bilans). Les prix étaient écrits en dur.
// L'historique garde l'ancien prix pour les anciennes ventes. Réglage privé : app_kv perso:snus:prix.
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

export interface Prix { from: string; normal: number; low: number; lotQty: number }
const KEY = 'perso:snus:prix';
export const BASE: Prix = { from: '2000-01-01', normal: 6, low: 5, lotQty: 10 };
let cache: Prix[] = [BASE];
export async function loadPrix(): Promise<Prix> {
  const l = await kvJson<Prix[]>(KEY, []);
  cache = [BASE, ...l.filter(p => p.normal > 0 && p.low > 0)].sort((a, b) => a.from.localeCompare(b.from));
  return prixAt();
}
export const prixAt = (day = localNow().date): Prix => [...cache].reverse().find(p => p.from <= day) ?? BASE;
export const piecesFrom = (e: { d: string; qty?: number; amount: number }): number => e.qty ?? e.amount / prixAt(e.d).normal;
/** Prix dit dans une phrase (« 3 pièces à 7 ») → tarif connu, sinon montant libre exact. */
export function tarifFor(qty: number, unit: number | undefined, lot = false): { tarif: string; total?: number } {
  if (unit === undefined) return { tarif: lot ? 'lot' : 'normal' };
  const p = prixAt(); return unit === p.low ? { tarif: 'cinq' } : unit === p.normal ? { tarif: 'six' } : { tarif: 'libre', total: qty * unit };
}
/** « je passe le snus à 8, 6 pour les fidèles », « prix du snus entre 6 et 8 » → {normal, low}. Une vente ou une question → null. */
export function parsePrix(msg: string): { normal: number; low: number; from?: string } | null {
  const t = msg.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").replace(/,(\d)/g, '.$1');
  if (!/\bsnus?\b/.test(t) || !/\b(prix|tarif|passe[rsz]?|augmente[rz]?|monte[rz]?|baisse[rz]?)\b/.test(t)) return null;
  if (/\?|\bcombien\b|\bvendu|\bpieces?\b.{0,12}\bvend|\bcommande|\bfournisseur|\bachat\b|\bj'achete/.test(t)) return null;
  const n = String.raw`(\d{1,2}(?:\.\d)?)\s*(?:€|e\b|euros?)?`, ok = (v: number) => v >= 3 && v <= 20;
  const r = new RegExp(String.raw`\bentre\s+${n}\s+(?:et|a)\s+${n}`).exec(t) ?? new RegExp(String.raw`\bde\s+${n}\s+a\s+${n}\s+selon`).exec(t);
  const day = /\bdemain\b/.test(t) ? new Date(Date.parse(`${localNow().date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : undefined;
  const res = (normal: number, low: number) => (ok(normal) && ok(low) && low <= normal ? { normal, low, ...(day ? { from: day } : {}) } : null);
  if (r) return res(Math.max(+r[1]!, +r[2]!), Math.min(+r[1]!, +r[2]!));
  const low = new RegExp(String.raw`${n}\s*(?:pour|aux?)\s+(?:les\s+)?(?:fideles?|habitues?|gros|lots?|bons clients)`).exec(t) ?? new RegExp(String.raw`(?:fideles?|habitues?|lots?)\s*(?:a|:)?\s*${n}`).exec(t);
  const rest = low ? t.replace(low[0], ' ') : t;
  const m = new RegExp(String.raw`(?:\ba|[:=])\s*${n}(?!\s*h|[\d.:%])`).exec(rest);
  if (!m) return null;
  const normal = +m[1]!; return res(normal, low ? +low[1]! : Math.min(normal, prixAt().low));
}
export async function setPrix(normal: number, low: number, from = localNow().date): Promise<string> {
  if (!(normal >= 3 && normal <= 20 && low >= 3 && low <= normal)) return '❌ Prix à vérifier : entre 3 et 20 €, et le prix fidèle ne dépasse pas le prix normal.';
  const before = await loadPrix(), l = (await kvJson<Prix[]>(KEY, [])).filter(p => p.from !== from);
  l.push({ from, normal, low, lotQty: before.lotQty }); await kvPut(KEY, l.slice(-40)); await loadPrix();
  const s = await (await import('./stock-produits.js')).stockOverview().catch(() => null);
  const cost = s?.perOrder.at(-1)?.costPiece, e = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
  return `✅ Prix changés ${from > localNow().date ? 'à partir de demain' : 'dès maintenant'} partout : ${e(normal)} la pièce, ${e(low)} pour les fidèles et les lots de ${before.lotQty} ou plus (avant : ${e(before.normal)} et ${e(before.low)}). Tes anciennes ventes gardent leur ancien prix.${cost ? ` Tu gagnes ${e(normal - cost)} par pièce, ${e(low - cost)} au prix fidèle.` : ''}`;
}
