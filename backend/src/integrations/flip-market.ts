// PRIX DU MARCHÉ (20/12/2026, Kouider : « vérifie que les prix et les chiffres sont corrects, une vraie analyse du marché »).
// Avant : médiane de ~20 annonces mises en avant, garages et particuliers mélangés → Audi A3 sous-estimée de 19 %, Suzuki Swift surestimée de 24 %.
// Maintenant : toutes les annonces du modèle (années autour), et un calcul qui sépare l'année, les kilomètres, le vendeur (garage ou
// particulier), la boîte et le carburant. Contrôlé annonce par annonce : on cache chaque voiture, on devine son prix, on mesure l'erreur.
// Ce sont des prix DEMANDÉS : les prix de vente réels ne sont publics nulle part.
import type { Comp } from './flip-core.js';

const fk = (f: string) => { const x = f.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return /hybr|elec.*ess|ess.*elec/.test(x) ? 'h' : /dies/.test(x) ? 'd' : /elec/.test(x) ? 'e' : 'b'; };
const med = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : 0; };
export interface Target { id?: string; year: number; km: number | null; fuel: string; b?: 'a' | 'm' }
/** prix = ce qu'un PARTICULIER demande pour cette voiture ; bas / haut = 8 annonces sur 10 ; err = erreur moyenne constatée sur ce modèle ; ref = annonces les plus proches. */
export interface Market { prix: number; bas: number; haut: number; err: number; n: number; priv: number; ref: Comp[]; garage: number }

type Row = { x: number[]; y: number; w: number };
/** Moindres carrés pondérés, un peu freinés (peu d'annonces = effets prudents). */
function solve(rows: Row[], ridge: number[]): number[] {
  const k = ridge.length, A = Array.from({ length: k }, (_, i) => Array.from({ length: k + 1 }, (_, j) => (i === j ? ridge[i]! : 0)));
  for (const r of rows) for (let i = 0; i < k; i++) { for (let j = 0; j < k; j++) A[i]![j]! += r.w * r.x[i]! * r.x[j]!; A[i]![k]! += r.w * r.x[i]! * r.y; }
  for (let i = 0; i < k; i++) {
    let p = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[p]![i]!)) p = r;
    [A[i], A[p]] = [A[p]!, A[i]!]; const d = A[i]![i]! || 1e-9;
    for (let j = i; j <= k; j++) A[i]![j]! /= d;
    for (let r = 0; r < k; r++) if (r !== i) { const f = A[r]![i]!; if (f) for (let j = i; j <= k; j++) A[r]![j]! -= f * A[i]![j]!; }
  }
  return A.map(r => r[k]!);
}
const R = [1e-6, 1.5, 1.5, 1.5, 2, 2, 2];
/** Attentes de départ (par an, par 100 000 km, garage, automatique, diesel, hybride) : tenues quand les annonces manquent, corrigées quand il y en a. */
const P0 = [0, 0.09, -0.35, 0.15, 0.08, 0, 0.1];
const feat = (t: { y: number; km: number; priv: boolean; b?: 'a' | 'm'; f: string }, y0: number, k0: number) => { const f = fk(t.f); return [1, t.y - y0, (t.km - k0) / 100_000, t.priv ? 0 : 1, t.b === 'a' ? 1 : 0, f === 'd' ? 1 : 0, f === 'h' || f === 'e' ? 1 : 0]; };

export function clean(l: Comp[]): Comp[] {
  const seen = new Set<string>(), k = (c: Comp) => `${c.p}|${c.y}|${c.km}`, m = med(l.map(c => c.p));
  return l.filter(c => { if (seen.has(k(c)) || c.p < 600 || c.p < m * 0.2 || c.p > m * 4) return false; seen.add(k(c)); return true; });
}
function fit(l: Comp[], y0: number, k0: number): number[] {
  const rows: Row[] = l.map(c => { const x = feat({ y: c.y, km: c.km ?? k0, priv: c.priv, f: c.f, ...(c.b ? { b: c.b } : {}) }, y0, k0); return { x, y: Math.log(c.p) - x.reduce((s, v, i) => s + v * P0[i]!, 0), w: c.km ? 1 : 0.3 }; });
  rows.forEach(r => { r.w *= 1; }); const base = rows.map(r => r.w); let b = solve(rows, R);
  // Les annonces bizarres (épave, prix fantaisie) comptent de moins en moins
  for (let i = 0; i < 6; i++) { const e = rows.map(r => r.y - r.x.reduce((s, v, j) => s + v * b[j]!, 0)), s = Math.max(0.05, 1.4826 * med(e.map(Math.abs))); rows.forEach((r, j) => { r.w = base[j]! * Math.min(1, 1.3 * s / Math.max(1e-6, Math.abs(e[j]!))); }); b = solve(rows, R); }
  return b.map((v, i) => v + P0[i]!);
}
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0);
/** null = moins de 8 annonces : on ne chiffre pas. */
export function marketPrice(t: Target, all: Comp[]): Market | null {
  const l = clean(all.filter(c => c.id !== t.id && Math.abs(c.y - t.year) <= 2)), n = l.length; if (n < 8) return null;
  const same = l.filter(c => fk(c.f) === fk(t.fuel || 'essence')); if (t.fuel && same.length < 4) return null;
  const k0 = med(l.filter(c => c.km).map(c => c.km!)) || 120_000, km = t.km ?? k0, b = fit(l, t.year, k0), x = feat({ y: t.year, km, priv: true, f: t.fuel, ...(t.b ? { b: t.b } : {}) }, t.year, k0);
  // Près de cette voiture, les annonces disent-elles plus ou moins que le calcul ? On s'y rapproche à moitié.
  const d = (c: Comp) => Math.abs((c.km ?? k0) - km) / 40_000 + Math.abs(c.y - t.year) * 0.6 + (fk(c.f) === fk(t.fuel) ? 0 : 2) + (t.b && c.b && c.b !== t.b ? 0.8 : 0) + (c.km ? 0 : 1) + (c.priv ? 0 : 0.5);
  const res = (c: Comp) => Math.log(c.p) - dot(feat({ y: c.y, km: c.km ?? k0, priv: c.priv, f: c.f, ...(c.b ? { b: c.b } : {}) }, t.year, k0), b), ref = [...l].sort((p, q) => d(p) - d(q)), near = med(ref.slice(0, 9).map(res));
  const lp = dot(x, b) + near * 0.35, rs = l.filter(c => c.km).map(res).sort((p, q) => p - q), q = (z: number) => rs[Math.round((rs.length - 1) * z)] ?? 0, mid = med(rs);
  return { prix: Math.exp(lp), bas: Math.exp(lp + q(0.1) - mid), haut: Math.exp(lp + q(0.9) - mid), err: med(rs.map(r => Math.abs(Math.exp(r) - 1))), n, priv: l.filter(c => c.priv).length, garage: Math.exp(lp + b[3]!), ref: ref.slice(0, 8) };
}
