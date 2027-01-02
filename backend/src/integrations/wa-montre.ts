// 01/01/2027 — « montre-moi les messages WhatsApp » : 42 à 81 s par un cerveau (30 et 31/12), alors que tout est déjà lu par le code.
// Et avec une réponse en attente, « montre-moi le dernier message WhatsApp » montrait NOTRE brouillon au lieu du message du client.
import type { WaChat } from './whatsapp-web.js';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/[ ?!.…]+$/, '').replace(/\s+/g, ' ').trim();
/** 'un' = le dernier message d'un client, 'liste' = ce qui est arrivé. Un nom, un numéro ou une autre demande → null (le cerveau). */
export function waShowAsk(raw: string): 'un' | 'liste' | null {
  const t = norm(raw).replace(/^(?:(?:dis|hey|salut|salam|dzaryx|stp|bon|et|oui)[ ,]+)+/, '').replace(/[ ,]*(?:stp|s'il te plait|dzaryx|khouya)$/, '');
  const m = /^(?:(?:tu )?peux(?:[- ]tu)? )?(?:me )?(?:(?:re)?montre[rsz]?|monte|motre|lis|lit|lire|affiche|donne|fais voir|c'est quoi|il y a|y a|j'ai)(?:[- ]moi)? (?:(le|un|les|des|mes|quoi comme) )?(?:(dernier|derniers|nouveau|nouveaux) )?(messages?)(?: non lus?)?(?: (?:recus?|arrives?))?(?: (?:de|du|sur|dans|en))?(?: (?:mon|le))? what?s? ?app?$/.exec(t);
  // 02/01/2027 : « Dernier message whatsapp » tout court → parti au cerveau, qui a répondu à côté. Sans verbe, il faut « dernier / nouveau » ou un pluriel.
  if (!m) { const b = /^(?:(?:le|les|des|mes) )?(?:(derniers?|nouveaux?) )?(messages?)(?: non lus?)?(?: (?:recus?|arrives?))?(?: (?:de|du|sur|dans|en))?(?: (?:mon|le))? what?s? ?app?$/.exec(t); return !b || (!b[1] && b[2] === 'message') ? null : b[2] === 'message' ? 'un' : 'liste'; }
  return m[3] === 'message' && !/^(les|des|mes)$/.test(m[1] ?? '') ? 'un' : 'liste';
}

type Api = Pick<typeof import('./whatsapp-web.js'), 'waInbox' | 'readWaChat' | 'noteWaSeen' | 'waDraftOf' | 'setWaPending'>;
type Msg = { me: boolean; text: string };
/** Les derniers messages du client restés sans réponse, ou (s'il n'y en a pas) son dernier message et notre réponse. */
export function lastOf(msgs: Msg[]): { client: string[]; ours: string | null } {
  let i = msgs.length - 1; while (i >= 0 && msgs[i]!.me) i--;
  const end = i; while (i >= 0 && !msgs[i]!.me) i--;
  return { client: msgs.slice(i + 1, end + 1).map(m => m.text).slice(-5), ours: end < msgs.length - 1 ? msgs.at(-1)!.text : null };
}
const flat = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const same = (a: string, b: string) => { const x = norm(a), y = norm(b); return !!x && !!y && (x.endsWith(y.slice(-60)) || y.endsWith(x.slice(-60))); };

async function one(W: Api, chats: WaChat[]): Promise<string | null> {
  const c = chats.find(x => !x.out) ?? chats[0]; if (!c) return null;
  const msgs = await W.readWaChat(c.name, 12); if (!msgs?.length) return null;
  const { client, ours } = lastOf(msgs); if (!client.length) return null;
  await W.noteWaSeen(c.name);
  const CL = await import('./client-lang.js'), tr = (await CL.frLines(client.join('\n'))).client.trim();
  const head = `📲 Dernier message WhatsApp : ${c.name}${c.time ? ` (${c.time})` : ''}\n${client.map(x => `« ${flat(x, 500)} »`).join('\n')}${tr ? `\n${tr}` : ''}`;
  if (ours) return `${head}\n\n✅ Déjà répondu : « ${flat(ours, 300)} »`;
  if ((await import('./client-signals.js')).isGoodbye(client.at(-1)!)) return `${head}\n\nIl te remercie, il n'attend pas de réponse.`;
  const d = await W.waDraftOf(c.name);
  if (!d?.draft || !same(d.preview, client.at(-1)!)) return `${head}\n\n⏳ Pas encore répondu. Dis-moi quoi lui répondre, ou « prépare une réponse ».`;
  await W.setWaPending(c.name, d.draft);
  return `${head}\n\n✍️ Réponse prête :\n« ${d.draft} »\n${(await CL.frLines('', d.draft)).reply}Réponds « oui » pour l'envoyer, « non » pour laisser, ou dis-moi quoi changer.`;
}

/** null = WhatsApp injoignable : le cerveau prend la suite et l'explique. */
export async function waShow(kind: 'un' | 'liste', api?: Api): Promise<string | null> {
  const W: Api = api ?? await import('./whatsapp-web.js'), box = await W.waInbox(); if (!box) return null;
  if (kind === 'un') return one(W, box.recent.length ? box.recent : box.chats);
  const CL = await import('./client-lang.js');
  const line = async (c: WaChat) => { const tr = (await CL.frLines(c.preview)).client.trim(); return `• ${c.name}${c.time ? ` (${c.time})` : ''} : « ${flat(c.preview, 200)} »${tr ? `\n   ${tr}` : ''}`; };
  const fresh = await Promise.all(box.chats.slice(0, 8).map(line)), seen = new Set(box.chats.map(c => c.name));
  const rest = box.recent.filter(c => !seen.has(c.name)).slice(0, 5).map(c => `• ${c.name}${c.time ? ` (${c.time})` : ''} ${c.out ? '— tu as répondu en dernier' : `: « ${flat(c.preview, 90)} »`}`);
  return [fresh.length ? `📲 ${fresh.length} discussion${fresh.length > 1 ? 's' : ''} non lue${fresh.length > 1 ? 's' : ''} sur WhatsApp\n${fresh.join('\n')}` : '📲 Aucun message non lu sur WhatsApp.',
    rest.length ? `Les dernières discussions\n${rest.join('\n')}` : '', fresh.length ? 'Dis « montre-moi le dernier message WhatsApp » pour le lire en entier avec la réponse prête.' : ''].filter(Boolean).join('\n\n');
}
