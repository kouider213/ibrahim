import type { ReactNode } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, money } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { IconTile } from '../ui/Pro.tsx';

// ACHAT-REVENTE : types et petites pièces communes. Tous les chiffres viennent du serveur (/api/flip).
export type Who = 'kouider' | 'karim';
export type Etat = 'a_voir' | 'achetee' | 'en_vente' | 'vendue' | 'laissee';
export type VK = 'oui' | 'negocier' | 'verifier' | 'non';
export interface Est { resale: number; n: number; sure: boolean; frais: number; profit: number; max: number; affiche: number; rapide: number; bas: number; haut: number; couts: Array<{ k: string; label: string; eur: number; why?: string }>; rep: { min: number; max: number; mid: number }; delai: { jours: number; why: string[] }; pire: number; median?: number; client?: number; marche?: number | null; marge?: { lo: number; hi: number }; err?: number; garage?: number; moins?: number; tva?: number; net?: number; ref?: Array<{ p: number; y: number; km: number | null; priv: boolean; u?: string }> }
export interface Ana { score: number; confiance: string; pourquoi: string[]; cash: number; zero: number; rendement: number; parJour: number; scen: Array<{ jours: number; prix: number; gain: number }>; offres: Array<{ label: string; eur: number; dire: string }>; args: string[]; faibles: string[]; net: number | null; maps?: string }
export type Has = 'oui' | 'non' | '?';
export type Statut = 'envoyee' | 'plait' | 'visite' | 'refusee';
/** Tous les critères d'un client : les mêmes filtres que le site AutoScout24. must = obligatoire, plus = apprécié. */
export interface Crit { yearMax: number | null; boite: '' | 'a' | 'm'; must: string[]; plus: string[]; couleurs: string[]; carros: string[]; hp: number | null; portes: number | null; vendeur: '' | 'P' | 'D'; dist: number | null; lez: boolean; finition: string; sans: string; aussi: string[]; avant: string | null; note: string; places: number | null; owners: number | null; euro: number | null; inter: string[]; since: number | null }
export interface Catalogue { options: Array<{ id: string; g: string; label: string }>; packs: Array<{ id: string; label: string; opts: string[] }>; couleurs: string[]; inter: string[]; carros: Array<{ id: string; label: string }> }
export interface Passage { at: string; quoi: 'complet' | 'nouveautés'; vues: number; neuves: number; bonnes: number; s: number }
export interface Client { id: string; at: string; doneAt?: string; model: string; year: number | null; yearMin: number | null; kmMax: number | null; fuel: string; auto: boolean; client: number | null; gain: number | null; looked: number; notes: string[]; offers: Offer[]; scanning: boolean; nom?: string; suivi?: boolean; relance?: boolean; titre: string; crit: Crit; neuves?: number; refus: Array<{ why: string; n: number }>; bilan?: { total: number; ok: number; seul: Array<{ k: string; n: number }>; marche: number | null; conseil: number | null } }
export interface Offer { order?: string; kit?: { acompte: number; perte: number | null; msg: string; commission: number } | null; has?: Record<string, Has>; match?: number; presque?: string; demander?: string[]; statut?: Statut | null; boite?: string; publiee?: string | null; id: string; site: string; url: string; model: string; title: string; price: number; year: number | null; km: number | null; fuel: string; city: string; priv: boolean; pro?: boolean; img?: string; start?: boolean; carpass?: string; est: Est | null; ana: Ana | null;
  verdict: { k: VK; titre: string; why: string }; was?: number; link?: boolean; aussi?: string; hist?: Array<{ d: string; p: number }>; dist: number | null; neuf: boolean; atouts: string[];
  fiche?: { photos: string[]; hp?: number; boite?: string; euro?: string; owners?: number; carnet?: boolean; entretien?: string; since?: string; views?: number; saves?: number; accident?: string; firstReg?: string; couleur?: string; equip?: string[]; garantie?: string; cc?: string; courroie?: string; offre?: number; nOffres?: number; portes?: number; places?: number; inter?: string; garn?: string; caisse?: string };
  rep?: { repairs: Array<{ id: string; label: string; min: number; max: number; quote: string; src: 'texte' | 'photo'; grave: boolean }>; plus: string[]; done: string[]; questions: string[]; ct?: string; resume?: string; by: 'ia' | 'simple'; photos: number };
  flags: string[]; care: string[]; seenAt: string; checked: boolean; good: boolean; offer: number; messages: Array<{ k: string; label: string; text: string }> }
export interface CarPass { ok: boolean; titre: string; lignes: string[]; alertes: string[] }
export interface Deal { id: string; title: string; url?: string; year?: number | null; km?: number | null; etat: Etat; solo: boolean; shared: boolean; demande?: number; achat?: number; achatLe?: string; frais: Array<{ id: string; label: string; eur: number; par: Who; d: string }>; prix?: number; venteLe?: string; vendu?: number; checks?: string[]; note?: string; avant?: number; partie?: string;
  plan?: { affiche: number; resale: number; rapide: number; frais: number; rep: number; profit: number; jours: number; max: number };
  visite?: { d: string; h: string; ev?: string }; trouve?: string[]; etapes?: string[]; offres?: Array<{ id: string; eur: number; d: string }>; baisses?: Array<{ d: string; p: number }>; sons?: Array<{ at: string; quand: 'ralenti' | 'demarrage'; niveau: 'probable' | 'possible' | 'rien' | 'doute'; pieces: string[] }>; carpass?: CarPass; infos?: { faibles?: string[]; img?: string; maps?: string };
  max: number | null; trouveEur: number; paliers: Array<{ jour: number; prix: number; perte: boolean }>; conseil: { prix: number; jours: number } | null;
  math: { cout: number; gain: number | null; prevu: number | null; paye: Record<Who, number>; parts: Record<Who, number> | null; rendre: Record<Who, number> | null; jours: number | null } }
export interface Cfg { budget: number; kmMax: number; yearMin: number; frais: number; minProfit: number; alerts: boolean; models: string[]; garde: 'rue' | 'prive'; assurance: number; essence: boolean; particulier: boolean; auto: boolean; lez: boolean; distMax: number; impot: number; vite: boolean; notif: 'belles' | 'tout' | 'groupe'; inscrit: boolean }
export interface Marche { model: string; annonces: number; prix: number | null; offres: number; bonnes: number; gain: number | null; parties: number; jours: number | null; garage?: number | null }
export interface Mv { id: string; d: string; eur: number; k: 'mis' | 'repris' | 'fik' }
/** Son capital (Kouider seul). Absent = pas lu ; on: false = pas encore commencé. */
export type Capital = { on: false } | { on: true; le: string; total: number; dispo: number; bloque: number; gain: number; garder: number; mis: number; fik: number; but: number | null; pct: number | null; reste: number | null; ventes: number | null; parVente: number; vrai: boolean; jours: number | null; mois: number | null; acheter: number; frais: number; besoin: number; etapes: Array<{ id: string; titre: string; fait: boolean; pct: number; sub: string }>; courbe: number[]; mv: Mv[]; suivant?: string };
export interface Data { capital?: Capital; cfg: Cfg; at: string | null; looked: number; notes: string[]; scanning: boolean; plein?: string | null; journal?: Passage[]; catalogue: Catalogue; offers: Offer[]; links: Offer[]; clients?: Client[]; deals: Deal[]; checks: Array<{ id: string; label: string; g: string }>; etapes: Array<{ id: string; label: string; q: 'achat' | 'vente' | 'apres'; rue?: boolean }>; pieces: Array<{ id: string; label: string; min: number; max: number }>; marche: Marche[]; caches: number; me: Who; associe: string | null;
  bilan: { rendement: number | null; pertes: number; ecart: number | null; mieux: { title: string; gain: number } | null; mois: Array<{ m: string; gain: number }> }; total: { vendues: number; gain: number; moyen: number | null; jours: number | null; bloque: number } }

export const ETAT: Record<Etat, { label: string; col: string }> = { a_voir: { label: 'À voir', col: '#3d6bff' }, achetee: { label: 'Achetée', col: '#f59e0b' }, en_vente: { label: 'En vente', col: '#f97316' }, vendue: { label: 'Vendue', col: '#12b76a' }, laissee: { label: 'Laissée', col: '#94a3b8' } };
export const VC: Record<VK, string> = { oui: T.ok, negocier: T.warn, verifier: '#3d6bff', non: T.bad };
export const num = (s: string) => { const n = Number(s.replace(/[\s\u202f€]/g, '').replace(',', '.')); return s.trim() && Number.isFinite(n) ? n : null; };
export const km = (n?: number | null) => (n ? `${n.toLocaleString('fr-FR')} km` : 'km ?');
export const site = (s: string) => (s === 'autoscout24' ? 'AutoScout24' : '2ememain');
export const ago = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3600_000; return h < 0.04 ? 'à l\'instant' : h < 1 ? `il y a ${Math.max(1, Math.round(h * 60))} min` : h < 24 ? `il y a ${Math.floor(h)} h` : `il y a ${Math.floor(h / 24)} j`; };
export const days = (iso?: string) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)) : null);
export const dmy = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
export const post = <X,>(p: string, b: unknown = {}) => apiFetch<X>(`/api/flip${p}`, { method: 'POST', body: JSON.stringify(b) });
export const go = (u: string) => window.open(u, '_blank', 'noopener');
export const copyText = async (t: string, say: (m: string) => void, ok = 'Copié') => { try { await navigator.clipboard.writeText(t); say(ok); } catch { say('❌ Copie refusée : appuie longtemps sur le texte'); } };

/** Fichier prêt : feuille de partage de l'iPhone si possible, sinon téléchargement. */
export async function saveFile(name: string, base64: string, type: string): Promise<void> {
  const file = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name, { type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
  const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60_000);
}

export const Warn = ({ l, col = T.warn }: { l: string[]; col?: string }) => l.length ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{l.map(x => <div key={x} style={{ display: 'flex', gap: 8, fontSize: 14, lineHeight: 1.4, color: T.text }}><span style={{ color: col, flexShrink: 0, marginTop: 2 }}><Icon name="alert" size={15} /></span><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{x}</span></div>)}</div> : null;
export const Line = ({ l, v, strong, col, why }: { l: string; v: string; strong?: boolean; col?: string; why?: string }) => <div style={{ padding: '7px 0' }}><div className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: strong ? 16 : 14.5, fontWeight: strong ? 640 : 500, color: col ?? T.text }}><span style={{ color: strong ? T.text : T.muted, minWidth: 0 }}>{l}</span><span style={{ whiteSpace: 'nowrap' }}>{v}</span></div>{why && <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.4, marginTop: 1, overflowWrap: 'anywhere' }}>{why}</div>}</div>;
export const Small = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, marginTop: 6 }}>{children}</div>;
export const Bullets = ({ l, icon = 'check', col = T.ok }: { l: string[]; icon?: string; col?: string }) => <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{l.map(x => <div key={x} style={{ display: 'flex', gap: 8, fontSize: 14, lineHeight: 1.4 }}><span style={{ color: col, flexShrink: 0, marginTop: 2 }}><Icon name={icon} size={14} /></span><span style={{ minWidth: 0 }}>{x}</span></div>)}</div>;
export const Sep = ({ children }: { children: ReactNode }) => <div style={{ borderTop: '1px solid var(--dz-line)', marginTop: 4, paddingTop: 4 }}>{children}</div>;
export const ErrBox = ({ t }: { t: string }) => t ? <div role="alert" style={{ color: T.bad, fontSize: 14, lineHeight: 1.45, padding: '12px 14px', marginBottom: 12, borderRadius: 14, border: `1px solid ${T.bad}` }}>{t}</div> : null;
/** Onglets dans une fiche : on ne fait plus défiler toute l'analyse. */
export function Seg<K extends string>({ items, value, onChange }: { items: Array<[K, string]>; value: K; onChange: (k: K) => void }) {
  return <div role="tablist" style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))`, gap: 4, padding: 4, marginBottom: 12, borderRadius: 14, background: 'rgba(var(--dz-ink-rgb),0.06)' }}>{items.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} style={{ minHeight: 40, border: 'none', borderRadius: 11, cursor: 'pointer', fontFamily: T.font, fontSize: 13.5, fontWeight: value === k ? 650 : 500, color: value === k ? T.text : T.muted, background: value === k ? 'var(--dz-card)' : 'transparent', boxShadow: value === k ? '0 1px 4px rgba(0,0,0,.12)' : 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</button>)}</div>;
}
export const Tick = ({ on, label }: { on: boolean; label: string }) => <span aria-label={on ? label : `${label} : pas encore`} style={{ width: 24, height: 24, borderRadius: 12, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1.5px solid ${on ? T.ok : T.faint}`, background: on ? T.ok : 'transparent', color: '#fff' }}>{on && <Icon name="check" size={14} />}</span>;
export const scoreCol = (s: number) => (s >= 65 ? T.ok : s >= 40 ? T.warn : T.bad);
/** « Boîte manuelle », « manuelle », « Automatique » → un seul mot, écrit pareil partout. */
export const boite = (b?: string) => (!b ? '' : /auto/i.test(b) ? 'Automatique' : /manu/i.test(b) ? 'Manuelle' : b.replace(/^Boîte /i, ''));
/** Photo d'une voiture suivie, sinon une voiture dessinée. */
export const Thumb = ({ img, col, size = 52 }: { img?: string; col: string; size?: number }) => img ? <img src={img} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: size * 1.25, height: size, borderRadius: 12, objectFit: 'cover', flexShrink: 0, background: 'var(--dz-line)' }} /> : <IconTile i="car" color={col} size={36} />;
export const signed = (n: number) => `${n < 0 ? '− ' : ''}${money(Math.abs(n))}`;

/** Nom d'une option ; « x: » = écrite par lui. */
export const optName = (c: Catalogue | undefined, id: string): string => c?.options.find(o => o.id === id)?.label ?? id.replace(/^x:/, '');
export const cap = (x: string) => x ? x[0]!.toUpperCase() + x.slice(1) : x;
/** « 12k » = 12 000, comme Dzaryx. */
export const price = (x: string) => { const k = x.replace(/\s/g, '').match(/^(\d+(?:[.,]\d+)?)k$/i); return k ? Math.round(Number(k[1]!.replace(',', '.')) * 1000) : num(x); };
/** Options demandées : verte = confirmée, grise = l'annonce n'en parle pas, rouge = absente. */
export function HasChips({ has, label, max = 99 }: { has?: Record<string, Has>; label: (id: string) => string; max?: number }) {
  const l = Object.entries(has ?? {}); if (!l.length) return null;
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>{l.slice(0, max).map(([k, v]) => { const c = v === 'oui' ? T.ok : v === 'non' ? T.bad : T.muted;
    return <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 8, fontSize: 11.5, fontWeight: 600, color: v === '?' ? T.muted : c, background: 'rgba(var(--dz-ink-rgb),0.06)' }}><Icon name={v === 'oui' ? 'check' : v === 'non' ? 'x' : 'info'} size={11} stroke={2.6} />{label(k)}{v === '?' ? ' : à demander' : ''}</span>; })}{l.length > max && <span style={{ fontSize: 11.5, color: T.muted, padding: '3px 2px' }}>+{l.length - max}</span>}</div>;
}

/** Où en est la voiture : à voir → achetée → en vente → vendue. */
export function Stages({ at, jours }: { at: Etat; jours: number | null }) {
  const l: Etat[] = ['a_voir', 'achetee', 'en_vente', 'vendue'], i = l.indexOf(at);
  return <div role="img" aria-label={`Étape : ${ETAT[at].label}`} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 14 }}>{l.map((e, n) => <div key={e} style={{ minWidth: 0 }}>
    <div style={{ height: 5, borderRadius: 5, background: n <= i ? ETAT[at].col : 'rgba(var(--dz-ink-rgb),0.09)' }} />
    <div className="dz-num" style={{ fontSize: 12, fontWeight: n === i ? 640 : 500, color: n === i ? T.text : T.muted, marginTop: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ETAT[e].label}{n === i && jours ? ` · ${jours} j` : ''}</div></div>)}</div>;
}
