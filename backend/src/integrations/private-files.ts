/**
 * Documents privés (18/12/2026). Kouider : « les photos de passeport, que ce soit pas public ».
 * Les dossiers client-documents et media sont PRIVÉS : un lien nu ne s'ouvre plus. Ce module change chaque lien
 * enregistré en lien signé, au moment où il sort vers l'app ou vers Dzaryx :
 *   passeports, permis, photos → 1 h ; devis, bons, factures, contrats envoyés aux clients → 60 jours.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { supabase } from './supabase.js';
import { env } from '../config/env.js';

const LINK = /https?:\/\/[^\s"'<>()\\]+\/storage\/v1\/object\/(?:public|sign)\/(client-documents|media)\/([^\s"'<>()?\\*]*[^\s"'<>()?\\*,.;:!])(?:\?token=[\w.-]+)?/g;
const FOR_CLIENT = /^(quotes|vouchers|invoices|receipts)\/|^contracts\/CTR_[^/]*\.pdf$/;
export const linkDays = (path: string): number => (FOR_CLIENT.test(path) ? 60 * 86_400 : 3600);
export const hasPrivateLink = (t: string): boolean => /\/storage\/v1\/object\/(public|sign)\/(client-documents|media)\//.test(t);

/** Remplace chaque lien privé du texte par un lien signé frais. Un fichier disparu garde son lien (il ne s'ouvre pas). */
export async function relinkText(t: string): Promise<string> {
  if (!t || !hasPrivateLink(t)) return t;
  const found = new Map<string, string>();
  for (const m of t.matchAll(LINK)) found.set(m[0], '');
  await Promise.all([...found.keys()].map(async link => {
    const m = [...link.matchAll(LINK)][0]!; let path = m[2]!; try { path = decodeURIComponent(path); } catch { /* déjà lisible */ }
    const { data } = await supabase.storage.from(m[1]!).createSignedUrl(path, linkDays(path)).catch(() => ({ data: null }));
    if (data?.signedUrl) found.set(link, data.signedUrl);
  }));
  return t.replace(LINK, l => found.get(l) || l);
}
export async function relink<T>(v: T): Promise<T> {
  const s = JSON.stringify(v);
  return s && hasPrivateLink(s) ? JSON.parse(await relinkText(s)) as T : v;
}

// ── Clés Google : chiffrées dans la base (illisibles sans le secret du serveur) ──
const key = () => createHash('sha256').update(`dzaryx:${env.GOOGLE_CLIENT_SECRET ?? ''}`).digest();
export function seal(v: string | null | undefined): string {
  if (!v || v.startsWith('enc1:')) return v ?? '';
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv), ct = Buffer.concat([c.update(v, 'utf8'), c.final()]);
  return `enc1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')}`;
}
export function unseal(v: string | null | undefined): string {
  if (!v?.startsWith('enc1:')) return v ?? '';
  const b = Buffer.from(v.slice(5), 'base64'), d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
/** Même entrée lue dans la base, clés déchiffrées. */
export const openToken = <T extends { access_token: string; refresh_token: string }>(t: T): T => ({ ...t, access_token: unseal(t.access_token), refresh_token: unseal(t.refresh_token) });
