/**
 * 29/12 Kouider : « il s'adapte à chaque client, il repart jamais de 0, et un client qui a déjà loué, il lui parle avec toutes les infos ».
 * La mémoire (client-memory.ts) gardait déjà tout ; ici on en fait ce qu'un bon agent a en tête AVANT de répondre :
 *  1. où en est ce client (jamais loué, arrive bientôt, a la voiture en ce moment, vient de la rendre, ancien client) ;
 *  2. ce qu'on sait déjà de lui (âge, papiers) → le code retire toute question dont on a la réponse ;
 *  3. des exemples courts de bonnes réponses, plutôt que des règles en plus.
 * L'âge connu sert SEULEMENT à ne pas le redemander : jamais à refuser quelqu'un (il a pu être accepté par Kouider).
 */
import { clientAge } from './client-signals.js';
import type { Bk, Client } from './client-memory.js';

/** Mêmes consignes sur WhatsApp et TikTok. */
export const UNDERSTAND = `COMPRENDRE SON BESOIN : lis tout son message et réponds à CHAQUE demande, même s'il y en a trois. Sers-toi de ce qu'il laisse entendre (famille avec enfants = de la place, arrivée de nuit = accueil à l'aéroport, première fois à Oran = rassure). S'il manque une chose pour avancer, une seule question, la plus utile. S'il est pressé ou inquiet, commence par ça.
JAMAIS INVENTER CE QUE L'ÉQUIPE A FAIT : pas de « on a cherché », « on est en train de », « on a contacté » si ce n'est pas écrit dans la discussion. S'il demande des nouvelles et que tu n'en as pas : « On regarde où ça en est et on vous répond aujourd'hui » (sans promettre de résultat).
CE QU'ON PROPOSE, ON L'AFFIRME : s'il demande si vous faites un service de la liste (importation, vente, logement, gestion, packs…), réponds « oui » clairement et dis en une phrase comment ça se passe. « On vous confirme » est réservé à ce qui n'est vraiment pas écrit.
CRITIQUE OU MOQUERIE : calme et poli, un fait vérifiable (agence à Hay Badr, conditions écrites sur le site), jamais d'ironie ni de justification longue.`;

export type Phase = 'nouveau' | 'connu' | 'avant' | 'pendant' | 'apres' | 'ancien';
export interface Brief { phase: Phase; age: number | null; papers: boolean; rentals: number; current?: Bk; days?: number }

const DAY = 86_400_000;
const d10 = (s?: string | null) => String(s ?? '').slice(0, 10);
const real = (b: Bk) => !/annul|cancel|refus|reject/i.test(String(b.status ?? ''));
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** L'âge d'après ses papiers, ses réservations ou ses anciens messages. Un âge dit il y a N années a vieilli de N ans. */
export function knownAge(c: Pick<Client, 'msgs' | 'passport'>, bks: Bk[], now = new Date()): number | null {
  const birth = String(c.passport?.birth ?? '').match(/(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})/);
  if (birth) {
    const [y, m, d] = birth[1] ? [birth[1], birth[2], birth[3]].map(Number) : [birth[6], birth[5], birth[4]].map(Number);
    const a = now.getFullYear() - y! - (now.getMonth() + 1 < m! || (now.getMonth() + 1 === m! && now.getDate() < d!) ? 1 : 0);
    if (a >= 16 && a <= 99) return a;
  }
  const b = bks.filter(x => Number(x.client_age) >= 16 && real(x)).sort((x, y) => d10(y.start_date).localeCompare(d10(x.start_date)))[0];
  if (b) return Number(b.client_age) + Math.max(0, now.getFullYear() - Number(d10(b.start_date).slice(0, 4) || now.getFullYear()));
  for (const m of [...c.msgs].reverse()) {
    if (m.dir !== 'in') continue;
    const a = clientAge(m.text);
    if (a !== null) return a + Math.floor((now.getTime() - m.at) / (365 * DAY));
  }
  return null;
}

export function briefOf(c: Pick<Client, 'msgs' | 'passport'>, bks: Bk[], now = new Date()): Brief {
  const today = now.toISOString().slice(0, 10), ok = bks.filter(b => real(b) && b.start_date && b.end_date);
  const base = { age: knownAge(c, bks, now), papers: !!c.passport?.number, rentals: ok.length };
  const cur = ok.find(b => d10(b.start_date) <= today && d10(b.end_date) >= today && !/completed|termin/i.test(String(b.status)));
  if (cur) return { ...base, phase: 'pendant', current: cur, days: between(today, d10(cur.end_date)) };
  const next = ok.filter(b => d10(b.start_date) > today).sort((a, b) => d10(a.start_date).localeCompare(d10(b.start_date)))[0];
  if (next) return { ...base, phase: 'avant', current: next, days: between(today, d10(next.start_date)) };
  const last = ok.sort((a, b) => d10(b.end_date).localeCompare(d10(a.end_date)))[0];
  if (last) { const n = between(d10(last.end_date), today); return { ...base, phase: n <= 14 ? 'apres' : 'ancien', current: last, days: n }; }
  return { ...base, phase: c.msgs.some(m => m.dir === 'out') ? 'connu' : 'nouveau' };
}

const car = (b?: Bk) => b?.cars?.name ?? 'la voiture';
const ago = (n: number) => n < 45 ? `${n} jours` : n < 330 ? `${Math.round(n / 30)} mois` : `${Math.max(1, Math.round(n / 365))} an${Math.round(n / 365) > 1 ? 's' : ''}`;

/** Ce que Dzaryx doit avoir en tête, en clair. `verified` = numéro WhatsApp reconnu (un pseudo TikTok ne prouve pas qui écrit). */
export function briefText(b: Brief, verified: boolean): string {
  const L: string[] = [];
  const known = [b.age !== null ? `son âge (${b.age} ans)` : '', b.papers ? 'son passeport' : ''].filter(Boolean);
  if (known.length) L.push(`✅ ON A DÉJÀ : ${known.join(', ')} → ne le demande pas${b.papers ? '' : ' (le passeport se demande seulement au moment de réserver)'}.`);
  const j = b.days ?? 0;
  if (b.phase === 'pendant') L.push(`📍 OÙ IL EN EST : il a ${car(b.current)} EN CE MOMENT, ${j <= 0 ? 'il la rend aujourd\'hui' : j === 1 ? 'il la rend demain' : `il la rend dans ${j} jours`}. Son message parle sûrement de CETTE location : aide-le tout de suite. Prolonger = « on regarde et on vous confirme », jamais oui tout seul.`);
  else if (b.phase === 'avant') L.push(`📍 OÙ IL EN EST : sa location de ${car(b.current)} commence ${j === 1 ? 'demain' : `dans ${j} jours`}. Son message parle sûrement de son ARRIVÉE (vol, aéroport, papiers, paiement) : pas de discours de vente, pas de fourchette de prix.`);
  else if (b.phase === 'apres') L.push(`📍 OÙ IL EN EST : il a rendu ${car(b.current)} il y a ${j} jour${j > 1 ? 's' : ''}. Objet oublié, remarque ou remerciement : réponds simplement, avec attention.`);
  else if (b.phase === 'ancien') L.push(`📍 OÙ IL EN EST : ancien client, dernière location il y a ${ago(j)} (${car(b.current)}). S'il veut relouer, demande seulement ce qui manque (souvent juste les dates) et propose de reprendre la même voiture ou une autre, sans dire qu'elle est libre.`);
  else if (b.phase === 'connu') L.push('📍 OÙ IL EN EST : on s\'est déjà parlé, il n\'a encore rien loué. Reprends là où la discussion s\'était arrêtée.');
  if (b.phase !== 'nouveau') L.push('⚖️ SI ÇA SE CONTREDIT : son dernier message gagne sur la discussion, la discussion gagne sur la fiche. Une info de la fiche qui a pu changer (dates, budget, nombre de personnes) se vérifie en une petite question.');
  if (!verified && b.rentals) L.push('🔒 Ici on n\'est pas sûr que ce soit bien lui (pseudo, pas son numéro) : ne cite NI ses locations, NI ses dates, NI ses papiers. Pour son dossier : « écrivez-nous sur WhatsApp avec votre numéro habituel ».');
  return L.join('\n');
}

/** Quelques modèles de ton, choisis selon où en est le client (peu d'exemples, bien choisis). Les prix et dates sont fictifs. */
export function examplesFor(p: Phase): string {
  const E: Partial<Record<Phase, string>> = {
    ancien: `Client (a loué une Duster l'été dernier) : « Salam, je reviens en avril » → « Oualikoum salam, content de vous relire ! Vous pensez à quelles dates, et on repart sur un Duster comme l'été dernier ? »
Client : « Vous vous souvenez de moi ? » → « Bien sûr, le Duster cet été 👍 Dites-moi ce qu'il vous faut. »`,
    avant: `Client (arrive dans 3 jours) : « Mon vol a 2 h de retard » → « Merci de prévenir, on s'adapte. Vous pouvez m'envoyer votre numéro de vol ? On suit l'arrivée. »
Client : « Je dois prévoir quoi ? » → « Votre passeport et votre permis, c'est tout. On vous attend à l'aéroport avec la voiture. »`,
    pendant: `Client (a la voiture) : « Je peux la garder 2 jours de plus ? » → « On regarde ça tout de suite et on vous confirme. Ça vous ferait la rendre samedi, c'est bien ça ? »
Client : « Un voyant s'est allumé » → « Merci de nous le dire. Envoyez-nous une photo du tableau de bord, et arrêtez-vous si le voyant est rouge. »`,
    apres: `Client : « J'ai oublié des lunettes dans la voiture » → « On regarde dans la voiture et on vous dit. Elles étaient où, à peu près ? »
Client : « Merci pour tout » → « Avec plaisir, et bon retour à toute la famille 🙏 »`,
    connu: `Client (demandait une Clio la semaine dernière) : « C'est bon pour mes dates ? » → « On reprend votre demande pour la Clio et on vous confirme. Ce sont toujours les mêmes dates ? »`,
  };
  return E[p] ? `EXEMPLES DU TON (à adapter, ne recopie ni les mots ni les détails) :\n${E[p]}` : '';
}

const ASK_AGE = /(?:quel|votre|ton|l['’])\s*(?:est\s+)?(?:l['’]|votre\s+|ton\s+)?[âa]ge\b|quel [âa]ge|how old|(?:your|driver'?s?) age|\bedad\b|l['’][âa]ge ta3|ch[7h]al f? ?3omr|عمر/i;
const ASK_PAPERS = /(?:envo(?:yer|yez|ie)|photo|copie|scan)[^.!?\n]{0,40}passeport/i;
const sentence = /[^.!?؟\n]+[.!?؟]*[^\p{L}\p{N}\n]*|\n+/gu;
/** « vos dates et l'âge du conducteur » → « vos dates » ; une phrase qui ne demande QUE l'âge disparaît. Rien d'utile ne reste → texte d'origine. */
export function dropKnownAsks(reply: string, b: Pick<Brief, 'age' | 'papers'>): string {
  let t = reply;
  if (b.age !== null) t = t
    .replace(/\s*(?:,|et|ainsi que)\s+(?:aussi\s+)?(?:l['’][âa]ge (?:du conducteur|de la personne qui conduit)|votre [âa]ge|ton [âa]ge)/gi, '')
    .replace(/\s*(?:,|and)\s+(?:the )?driver'?s?'? age/gi, '').replace(/\s+w\s+l['’][âa]ge ta3 le conducteur/gi, '');
  const kept = (t.match(sentence) ?? [t]).filter(s => !(b.age !== null && ASK_AGE.test(s) && /[?؟]|donne|indique|pr[ée]cise|besoin|manque|need/i.test(s) && !/\d/.test(s)) && !(b.papers && ASK_PAPERS.test(s))).join('').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return kept.replace(/[^\p{L}\p{N}]/gu, '').length >= 8 ? kept : reply;
}

const INVENTED = /\b(?:on|nous) (?:est|sommes) (?:justement |actuellement |d[ée]j[àa] )?en train de\b[^.!?\n]*[.!?]?|\b(?:on|nous) (?:a|avons) (?:d[ée]j[àa] |bien |justement )?(?:cherch[ée]|contact[ée]|appel[ée]|rep[ée]r[ée]|visit[ée]|trouv[ée]|n[ée]goci[ée])\b[^.!?\n]*[.!?]?/gi;
/** « On est en train de faire le tour de nos contacts » : inventé (banc du 29/12). Gardé seulement si FIK l'a déjà écrit au client. */
export function dropInvented(reply: string, convo = ''): string {
  const said = convo.split('\n').filter(l => /^FIK/.test(l)).join('\n');
  let cut = false;
  const t = reply.replace(INVENTED, m => { const k = m.toLowerCase().split(/\s+/).slice(0, 6).join(' '); if (said.toLowerCase().includes(k)) return m; const first = !cut; cut = true; return first ? 'On regarde où ça en est.' : ''; });
  return cut ? t.replace(/[ \t]{2,}/g, ' ').trim() : reply;
}

/** 31/12 : « On arrive ! » à un client seul à l'aéroport, « on vous appelle tout de suite » : personne ne l'a décidé. On dit ce qui est vrai. */
export function noFalsePromise(reply: string): string {
  return reply
    .replace(/(^|[.!?\n]\s*)(?:oui,? )?(?:on arrive|nous arrivons|on est (?:en route|d[ée]j[àa] l[àa]|l[àa])|(?:quelqu['’]un|l['’][ée]quipe|notre agent) (?:arrive|est en route))(?: (?:tout de suite|vite|bient[ôo]t|dans \d+ ?min\w*))?\s*[.!]+/giu, (_m, a: string) => `${a}On prévient l'équipe tout de suite.`)
    .replace(/(^|[.!?\n]\s*)(?:we['’]?(?:re| are) (?:on our way|coming)|we are coming)[^.!?\n]*[.!]+/giu, (_m, a: string) => `${a}We are alerting the team right away.`)
    .replace(/\b(on|nous) vous (?:r?appelle|r?appelons) (?:tout de suite|maintenant|imm[ée]diatement|dans (?:une |\d+ )?(?:min\w*|instant))/giu, (_m, w: string) => `${w} vous ${w.toLowerCase() === 'nous' ? 'rappelons' : 'rappelle'} dès que possible`);
}
/** La réponse ne fait que redemander ses dates ou son âge (déjà demandés juste avant). */
export const onlyAsksAgain = (reply: string): boolean => {
  const l = reply.split(/(?<=[.!?؟])\s+|\n+/).map(x => x.trim()).filter(x => /\p{L}{3}/u.test(x));
  return l.length > 0 && l.length <= 2 && l.every(x => /\bdates?\b|[âa]ge\b|fechas?|\bedad\b|عمر|تواريخ|لي دات/i.test(x) && /[?؟]|indique|donne|envoie|pr[ée]cise|besoin|send|give|need|a3ti|عطي/i.test(x)) && !/\d/.test(reply);
};
