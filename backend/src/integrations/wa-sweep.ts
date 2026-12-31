// 31/12 : « plein de demandes arrivées, il ne me l'a jamais dit, j'ai perdu des clients » → filet complet.
// Avant : seules les 15 premières lignes AFFICHÉES du jour étaient revérifiées. Jamais les discussions archivées, ni celles de la
// veille, ni un message arrivé pendant une mise à jour ou une panne. Maintenant : toute la mémoire de WhatsApp, archives comprises, sur 21 jours.
import { cloudEmit, isCloudPcOnline } from '../actions/handlers/cloudpc-relay.js';
import { kvGet, kvSet } from './app-store.js';
import { listWaDemandes, recordDemande, markDemande, sameClient, isIgnoredChat, looksLikeDemande, type WaDemande } from './wa-demandes.js';
import { minAgeAny } from './rental-rules.js';

export interface SweepRow { name: string; number?: string | null; t: number; arch: boolean; me: boolean | null; type?: string; body: string; unread: number }
const TYPES = new Set(['chat', 'image', 'ptt', 'audio', 'video', 'document', 'call_log', 'order', 'location', 'vcard']);
const OFFICIAL = /^(?:whatsapp|meta|facebook|instagram)\b/i;
export const SWEEP_AT = 'wa:sweep:at';
const DAYS = 21, CALM = 20 * 60_000;   // moins de 20 min = le chemin normal s'en occupe

const same = (r: SweepRow, chat: string): boolean => sameClient(r.name, chat) || (!!r.number && sameClient(r.number, chat));

/** Discussions à relire : le client (ou l'accueil automatique, donc personne) a parlé en dernier et DEMANDES ne le sait pas. */
export function toCatch(rows: SweepRow[], known: Pick<WaDemande, 'chat' | 'updated_at' | 'replied_at'>[], auto: (t: string) => boolean, now = Date.now()): SweepRow[] {
  return rows.filter(r => {
    const at = r.t * 1000;
    if (!r.name || OFFICIAL.test(r.name.trim()) || !TYPES.has(r.type ?? 'chat') || now - at > DAYS * 86_400_000 || now - at < CALM) return false;
    if (r.me !== false && !(r.me && auto(r.body))) return false;
    return !known.some(d => same(r, d.chat) && Math.max(Date.parse(d.updated_at) || 0, Date.parse(d.replied_at ?? '') || 0) >= at - 120_000);
  }).sort((a, b) => b.t - a.t);
}
/** Il a répondu depuis son téléphone : la demande n'est plus « à traiter ». */
export function answeredByPhone(rows: SweepRow[], known: WaDemande[], auto: (t: string) => boolean): Array<{ row: SweepRow; d: WaDemande }> {
  const out: Array<{ row: SweepRow; d: WaDemande }> = [];
  for (const d of known) {
    if (d.status !== 'nouveau' && d.status !== 'contacté') continue;
    const row = rows.find(r => same(r, d.chat));
    if (row?.me && row.body && !auto(row.body) && row.t * 1000 > Math.max(Date.parse(d.updated_at) || 0, Date.parse(d.replied_at ?? '') || 0) + 60_000) out.push({ row, d });
  }
  return out;
}

export async function jobWaSweep(): Promise<string> {
  if (!isCloudPcOnline()) return 'PC cloud hors ligne';
  const r = await cloudEmit<{ ok: boolean; rows?: SweepRow[]; error?: string }>('cloud:wa', { action: 'sweep', days: DAYS }, 60_000).catch(() => null);
  if (!r?.ok || !r.rows) return `lecture impossible${r?.error ? ` : ${r.error}` : ''}`;
  await kvSet(SWEEP_AT, new Date().toISOString()).catch(() => {});
  const W = await import('./whatsapp-web.js'), { isMyTestChat } = await import('./client-test.js'), F = await import('./foresight.js');
  const auto = (t: string) => W.isAutoText(t), known = await listWaDemandes();
  for (const { row, d } of answeredByPhone(r.rows, known, auto)) {
    await F.logWa(d.chat, 'out', row.body).catch(() => {});
    await markDemande(d.chat, 'contacté', ['nouveau']).catch(() => {});
  }
  const told: string[] = []; let read = 0;
  for (const row of toCatch(r.rows, known, auto)) {
    if (read >= 5) break;   // le reste au passage suivant (15 min)
    const k = `wa:swept:${row.name.toLowerCase()}`;
    if (await kvGet(k).catch(() => null) === String(row.t)) continue;
    if (await isMyTestChat(row.name) || await isIgnoredChat('whatsapp', row.name)) continue;
    read++;
    const got = await cloudEmit<{ ok: boolean; messages?: Array<{ me: boolean; text: string }> }>('cloud:wa', { action: 'read', chat: row.name, n: 15 }, 70_000).catch(() => null);
    if (!got?.ok) continue;   // illisible maintenant : réessayé au passage suivant
    await kvSet(k, String(row.t), DAYS * 86_400).catch(() => {});
    const msgs = got.messages ?? [], from = msgs.slice(msgs.map(m => m.me && !auto(m.text)).lastIndexOf(true) + 1).filter(m => !m.me).map(m => m.text);
    const call = row.type === 'call_log', said = from.join('\n').trim(), all = msgs.filter(m => !m.me).map(m => m.text).join('\n');
    if (!said && !call) continue;
    const age = W.clientAge(all) ?? W.birthDateAge(all);
    if (W.onlyGoodbye(said) || (!call && !looksLikeDemande(all) && age === null)) continue;   // merci, publicité, fournisseur
    const young = age !== null && age < minAgeAny();
    const added = await recordDemande('whatsapp', row.name, said || '📞 Appel WhatsApp manqué', young ? 'refusé' : 'nouveau', { at: new Date(row.t * 1000).toISOString() });
    if (added && !young) told.push(`• ${row.name}${row.arch ? ' (archivée)' : ''}, ${new Date(row.t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Brussels' })} : « ${(said || 'appel manqué').replace(/\s+/g, ' ').slice(0, 140)} »`);
  }
  if (told.length) {
    const { queueTelegramMessage } = await import('../notifications/tg-outbox.js');
    await queueTelegramMessage(`📲 ${told.length === 1 ? 'Un client WhatsApp attend' : `${told.length} clients WhatsApp attendent`} encore une réponse :\n${told.join('\n')}\nC'est dans DEMANDES, en haut. Ouvre et touche « Répondre ».`, undefined, 'kouider', undefined, true).catch(() => {});
  }
  return told.length ? `${told.length} demande(s) rattrapée(s)` : `rien de raté (${r.rows.length} discussions)`;
}
