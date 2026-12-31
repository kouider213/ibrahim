// TikTok de FIK (fik_conciergerie) lu dans le Chrome du PC cloud (cloudpc/tiktok_web.py) — 24/11, demande de Kouider :
// « je voudrais ceux de TikTok aussi » (messages privés + commentaires). Chaque demande → fiche 🎵 TikTok dans DEMANDES + Telegram.
// 29/12 : « il doit être comme WhatsApp » → un NOUVEAU client en message privé reçoit tout de suite la même réponse que sur WhatsApp
// (firstAuto / nextAuto) ; client connu, plainte, dispo… = réponse proposée, envoyée après son « oui ».
// Commentaires publics : réponse à copier (pas d'envoi).
import { minAgeAny, minAgeFor, ruleText, waShow } from './rental-rules.js';
import * as CL from './client-lang.js';
import * as HS from './human-style.js';
import * as ND from './no-dispo.js';
import { priceLine, loadRates, daysIn } from './rent-prices.js';
import * as SIG from './client-signals.js';
import { kvGet, kvSet } from './app-store.js';
import { recordDemande, looksLikeDemande, listWaDemandes, markDemande, WA_CLOSED, isIgnoredChat } from './wa-demandes.js';
import { cloudEmit, isCloudPcOnline } from '../actions/handlers/cloudpc-relay.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { ttKey } from './night-guard.js';

export interface TtItem { kind: 'dm' | 'comment'; name: string; text: string; time?: string; unread?: number; video?: string; backfill?: boolean; at?: string; quiet?: boolean }

const GREETING_RE = /^(slm|salam|salem|salut|bonjour|bonsoir|hello|hi|cc|coucou|السلام|سلام|bjr|bsr)\b/i;

/** Un message privé à un compte de location = presque toujours un client ; un commentaire seulement s'il demande quelque chose. */
export function ttIsDemande(it: TtItem): boolean {
  const t = it.text.trim();
  if (!t) return false;
  if (it.kind === 'dm') return true;
  return looksLikeDemande(t) || /\?|wach|wesh|prix|combien|dispo|tarif|كم|واش/i.test(t) || (GREETING_RE.test(t) && t.length < 25);
}

// 29/12 : une discussion à la fois (deux messages du même client = jamais deux réponses), et l'onglet TikTok ne sert qu'à un message à la fois
let ttQueue: Promise<void> = Promise.resolve();
export function onTtNew(it: TtItem): Promise<void> {
  const run = ttQueue.catch(() => {}).then(() => handleTtNew(it));
  ttQueue = run.catch(() => {});
  return run;
}
/** Client TikTok déjà connu = jamais de réponse seule (même règle que WhatsApp, 07/12). '' = nouveau. */
export async function ttKnown(name: string, msgs: Array<{ me: boolean; text: string }>): Promise<string> {
  const isBot = await (await import('./whatsapp-web.js')).botTextTester(ttKey(name));
  if (msgs.some(m => m.me && m.text && !isBot(m.text))) return 'tu lui as déjà répondu';
  const why = await import('./client-memory.js').then(m => m.priorHumanContact('tt', name, isBot)).catch(() => 'mémoire indisponible');
  return why || ((await import('./db-breaker.js')).dbReachable() ? '' : 'mémoire indisponible');
}
const OLD_MSG = 30 * 86_400_000;
/** Nouveau client en message privé → la même réponse que sur WhatsApp, envoyée seul. `done` = répondu (ou rien à répondre), sinon on propose. */
async function ttAuto(it: TtItem): Promise<{ done: boolean; convo: string; last: string; warn: string; draft?: string } | null> {
  const { name } = it, all = await readTtChat(name);
  if (!all?.length) return null;   // discussion illisible : on ne devine pas, on propose
  const W = await import('./whatsapp-web.js'), NG = await import('./night-guard.js'), id = ttKey(name);
  if (all.at(-1)!.me && all.some(m => !m.me)) { await markDemande(name, 'contacté', ['nouveau'], 'tiktok').catch(() => {}); return { done: true, convo: '', last: '', warn: '' }; }   // déjà répondu entre-temps
  if (W.previewMissing(it.text, all)) all.push({ me: false, text: it.text });
  void import('./client-memory.js').then(m => m.rememberThread('tt', name, all)).catch(() => {});
  // ses dates et son âge d'il y a des mois ne comptent plus
  const today = new Date().toISOString().slice(0, 10), msgs = all.filter(m => { const d = ttMsgDate(m.when, today); return !d || Date.now() - Date.parse(d) < OLD_MSG; });
  const from = msgs.slice(msgs.map(m => m.me).lastIndexOf(true) + 1).filter(m => !m.me);
  const last = from.map(m => m.text).join('\n').slice(0, 1200) || it.text, text = msgs.filter(m => !m.me).map(m => m.text).join('\n') || it.text;
  await import('./decide.js').then(d => d.warmHot(last)).catch(() => {});   // 30/12 : panne, colère… reconnus en darija aussi
  const convo = msgs.map(m => `${m.me ? 'FIK' : 'Client'} : ${m.text.replace(/\s+/g, ' ').slice(0, 400)}`).join('\n').slice(-2500);
  const age = W.clientAge(text) ?? W.birthDateAge(text), service = SIG.talkTopic(text.split('\n')) === 'service';
  const refused = await W.ageRefusal(id), known = await ttKnown(name, all);
  const flags = W.redFlags(text), warn = flags.length ? `🚩 Attention : ${flags.join(' · ')}.` : '';
  const back = (d: { done?: boolean; warn?: string; draft?: string } = {}) => ({ done: false, convo, last, warn, ...d });
  // refusé pour son âge et il revient avec un autre âge : refus maintenu, proposé
  if (refused && !service && !SIG.isDelicate(last) && ((W.birthDateAge(last) ?? W.clientAge(last) ?? 0) >= minAgeAny() || SIG.isBookingRequest(last)))
    return back({ warn: `⚠️ Le ${new Date(refused.at).toLocaleDateString('fr-FR')}, il a dit avoir ${refused.age} ans → refusé. Celui qui signe doit être celui qui conduit.`, draft: W.holdRefusalText(/[\u0600-\u06FF]/.test(last), refused.age) });
  if (refused && !service && !SIG.isDelicate(last) && !SIG.isComplaint(last)) { const why = W.refusedProtest(last); if (why) return back({ draft: why }); await queueTelegramMessage(`🎵 TikTok — ${name} : « ${last.slice(0, 300)} »\n(Déjà refusé : ${refused.age} ans. Je ne lui réponds pas.)`).catch(() => {}); return back({ done: true }); }
  if (W.dispoAgain({ last, text, age, msgs, reply: '' }) && last.length <= 70 && !(await ND.hasConfirmation(name).catch(() => false))) return back({ draft: W.stillCheckingText(last, CL.detectClientLang(CL.langBasis(last, text.split('\n')) || text)) });
  if (known) { console.log(`[tt] ${name} : client connu (${known}) → proposition seulement`); return back(); }
  if (await kvGet('tt:auto').catch(() => null) === 'off') return back();
  await import('./equip.js').then(m => m.loadEquip()).catch(() => {});
  await loadRates().catch(() => {});
  const full = !(age !== null && age < minAgeAny()) && !msgs.some(m => m.me && ND.FULL_RE.test(m.text)) && await ND.fullFor(name, text).catch(() => false);
  const auto = { text, last, age, msgs, hasMsg: true, full, refused: !!refused }, never = !all.some(m => m.me);
  const send = async (out: string, key: string): Promise<{ ok: boolean; error?: string }> => {
    await W.noteBotSent(id, out);   // noté AVANT : la discussion relue juste après ne doit pas le prendre pour Kouider
    const r = await sendTtReply(name, out);
    if (r.ok || /pas confirm/i.test(r.error ?? '')) await kvSet(key, '1', 60 * 86_400).catch(() => {});   // envoi incertain : jamais deux fois
    return r;
  };
  const say = async (t: string, hot = false) => { await queueTelegramMessage(t, undefined, 'kouider', undefined, true).catch(() => {}); emitProactive(`TikTok — ${name} : répondu`, hot ? 'alert' : 'info', t); };
  const unsure = (r: { error?: string }, out: string) => back({ warn: `⚠️ J'ai essayé de répondre seul mais TikTok a bloqué : ${r.error ?? 'erreur'}.${/pas confirm/i.test(r.error ?? '') ? ' Regarde la discussion avant de dire « oui », c\'est peut-être parti.' : ''}`, draft: out });
  const head = `🎵 TikTok — ${name} (nouveau client)\n« ${last.slice(0, 400)} »\n\n`, check = '👉 À toi : vérifie la dispo pour ses dates, puis dis-moi quoi lui répondre (« montre les messages TikTok »).';
  let more = convo;
  const fa = never && !await kvGet(`tt:first:${id}`).catch(() => null) ? W.firstAuto(auto) : null;
  if (fa) {
    const out = await fa.make(), r = await send(out, `tt:first:${id}`);
    if (!r.ok) return unsure(r, out);
    if (fa.declined) { await W.markAgeRefused(id, age!); await kvSet(`tt:auto:refus:${id}`, '1', 60 * 86_400); void recordDemande('tiktok', name, last, 'refusé', { via: 'dm' }).catch(() => {}); }
    if (fa.complete) await kvSet(`tt:auto:verif:${id}`, '1', 60 * 86_400);
    await say(head + (fa.declined ? `🚫 ${age} ans < ${minAgeAny()} : j'ai refusé gentiment, tout seul :\n${out}` : fa.complete ? `✅ Dates + âge (${age} ans) dès le 1er message. J'ai répondu seul qu'on vérifie :\n${out}\n\n${check}` : `✅ 1er message envoyé seul :\n${out}`) + (fa.declined ? '' : W.todoNote(text)), fa.complete);
    if (!fa.open.length) return back({ done: true });
    more += `\nFIK : ${out}`;   // une question reste : le cerveau propose la suite
    return { done: false, convo: more, last: fa.open.join(' '), warn };
  }
  const na = !service && !never ? W.nextAuto(auto) : null;
  if (na && (na.step.startsWith('info_') || !await kvGet(`tt:auto:${na.step}:${id}`).catch(() => null))) {
    const out = await na.make(), r = await send(out, `tt:auto:${na.step}:${id}`);
    if (!r.ok) return unsure(r, out);
    if (na.tooYoung) { await W.markAgeRefused(id, age!); void recordDemande('tiktok', name, last, 'refusé', { via: 'dm' }).catch(() => {}); }
    await say(head + (na.tooYoung ? `🚫 Il a ${age} ans (< ${minAgeAny()}) : j'ai refusé poliment, tout seul :\n${out}` : na.step === 'verif' ? `✅ Dates + âge (${age} ans) reçus. J'ai répondu seul qu'on vérifie :\n${out}\n\n${check}` : `✅ Répondu seul :\n${out}`)
      + (na.open.length && !na.tooYoung ? `\n❓ Il demande aussi : ${na.open.join(' ')}` : '') + (na.step === 'appel' ? W.todoNote(last) : na.step.startsWith('dossier') ? W.todoNote(text) : ''), na.step === 'verif');
    return back({ done: true });
  }
  if (never === false && (NG.JUST_THANKS.test(last.trim()) || NG.isGoodbye(last))) { await markDemande(name, 'contacté', ['nouveau'], 'tiktok').catch(() => {}); return back({ done: true }); }   // « ok merci » : rien à redire
  const calm = !SIG.isDelicate(last) && !SIG.isComplaint(last) && !HS.asksIfBot(last) && !full && !flags.length;
  if (calm && await NG.nightGuardActive().catch(() => false)) {
    const t = await NG.nightReply(name, last, convo, 'tt').catch(() => null);
    if (t) { await queueTelegramMessage(t).catch(() => {}); emitProactive(`🌙 TikTok — ${name} : répondu seul`, 'info', t); return back({ done: true }); }
    await NG.noteClientWaiting(name, last, 'tt').catch(() => {});
  }
  return back();
}
async function handleTtNew(it: TtItem): Promise<void> {
  if (!it?.name || /^fik[_ ]?conciergerie$/i.test(it.name.trim())) return;
  if (await isIgnoredChat('tiktok', it.name).catch(() => false)) return;   // 08/12 « Sirine » supprimée par Kouider
  // 31/12 : message sans pastille (ouvert sur le téléphone, puis oublié) → on regarde qui a parlé en dernier ; nous = rien à faire
  if (it.quiet) {
    const all = await readTtChat(it.name);
    if (!all?.length || all.at(-1)!.me) return;
    const said = all.slice(all.map(m => m.me).lastIndexOf(true) + 1).map(m => m.text).filter(Boolean).join('\n');
    if (!said || SIG.isGoodbye(said)) return;
    it = { ...it, text: said.slice(0, 1200), quiet: undefined };
  }
  // 27/12 : « 2 » sous une pub duel = un vote, compté en silence (avant : un message Telegram à valider pour chaque chiffre)
  if (it.kind === 'comment' && await import('../marketing/duel-votes.js').then(m => m.takeVote(it.name, it.text)).catch(() => false)) return;
  // 06/12 Kouider : un commentaire qui n'est pas une demande (« Les meilleures ! très sérieux », 👍) → on le remercie quand même, comme sur l'app
  if (it.kind === 'comment' && !ttIsDemande(it)) {
    if (it.backfill || !it.text.trim() || !it.video) return;
    const draft = await ttDraft(it, '', 'Ce commentaire n\'est PAS une demande : c\'est un avis, un compliment ou une réaction. Réponds en 1 phrase courte : compliment → remerciement chaleureux et sincère (emoji possible) ; critique ou moquerie → calme et poli, sans remercier ni te justifier longuement ; sans demander de dates ni donner de prix ni de numéro.').catch(() => '');
    if (!draft) return;
    await setTtPending(it.name, draft, [], false, { video: it.video, text: it.text });
    const fr = await CL.frLines(it.text, draft);
    const t = `🎵 TikTok — ${it.name} a commenté ta vidéo\n« ${it.text.slice(0, 400)} »\n${fr.client}\n✍️ Réponse prête :\n« ${draft} »\n${fr.reply}\nRéponds « oui » pour la publier sous son commentaire, « non » pour laisser, ou dis-moi quoi changer.`;
    await queueTelegramMessage(t).catch(() => {});
    return;
  }
  if (!ttIsDemande(it)) return;
  // 01/12 : « منتوجات رينا » (01/09) a changé de nom en « Sherine💍 » → TikTok remonte son VIEUX message sous le nouveau nom
  // et on l'a pris pour une nouvelle demande (relancée, citée dans le vocal du matin). Même texte déjà vu sous un autre nom = ancien.
  if (it.kind === 'dm' && !it.backfill) {
    const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
    const t = norm(it.text);
    const old = t.length >= 12 ? (await listWaDemandes('tiktok').catch(() => [])).find(d => d.chat.toLowerCase() !== it.name.toLowerCase()
      && norm(d.text.split('\n').at(-1) ?? '') === t && Date.now() - Date.parse(d.updated_at) > 3 * 86_400_000) : undefined;
    if (old) { console.log(`[tt] « ${it.name} » = ancien message de « ${old.chat} » (renommé), ignoré`); return; }
  }
  if (it.kind === 'dm') void import('./client-memory.js').then(m => m.remember('tt', it.name, 'in', it.text, it.at ? Date.parse(it.at) || Date.now() : Date.now())).catch(() => {});
  const added = await recordDemande('tiktok', it.name, it.text, 'nouveau', { via: it.kind, video: it.video, at: it.at });
  if (it.backfill) return;
  // même texte que la dernière fois (« Salam » réécrit 3 semaines après) = un vrai message, sauf signalé deux fois de suite
  if (!added && (it.kind !== 'dm' || await kvGet(`tt:same:${ttKey(it.name)}`).catch(() => null))) return;
  if (it.kind === 'dm') await kvSet(`tt:same:${ttKey(it.name)}`, '1', 6 * 3600).catch(() => {});
  let draft = '', warn = '';
  const where = it.kind === 'dm' ? 'message privé' : `commentaire${it.video ? ` (${it.video})` : ''}`;
  let convo = '';
  if (it.kind === 'dm') { const a = await ttAuto(it).catch(e => { console.warn('[tt] réponse seule :', e instanceof Error ? e.message : e); return null; }); if (a?.done) return; if (a) { convo = a.convo; it = { ...it, text: a.last }; warn = a.warn; draft = a.draft ?? ''; } }
  draft ||= await ttDraft(it, convo).catch(() => '');
  const dm = !!draft && (it.kind === 'dm' || !!it.video);   // 06/12 : commentaire aussi → « oui » = publié sous le commentaire
  if (dm) await setTtPending(it.name, draft, [], false, it.kind === 'comment' ? { video: it.video!, text: it.text } : undefined);
  const fr = await CL.frLines(it.text, draft);   // 26/11 traduction comme WhatsApp
  const ban = it.kind === 'dm' ? await import('./client-memory.js').then(async m => [await m.clientBanner('tt', it.name), await m.refusalWarning('tt', it.name, draft)].filter(Boolean).join('\n')).catch(() => '') : '';
  const t = `🎵 TikTok — ${it.name} (${where})${ban ? `\n${ban}` : ''}${warn ? `\n${warn}` : ''}\n« ${it.text.slice(0, 500)} »\n${fr.client}\n`
    + (dm ? `✍️ Réponse prête :\n« ${draft} »\n${fr.reply}\nRéponds « oui » pour ${it.kind === 'comment' ? 'la publier sous son commentaire' : 'l\'envoyer sur TikTok'}, « non » pour laisser, ou dis-moi quoi changer.`
      : (draft ? `✍️ Réponse à copier-coller sous le commentaire :\n${draft}\n\n` : '') + `Ajouté dans DEMANDES.`);
  await queueTelegramMessage(t).catch(() => {});
  if (it.kind === 'dm') await import('./decide.js').then(d => d.warmHot(it.text)).catch(() => {});
  const hot = it.kind === 'dm' && (SIG.isDelicate(it.text) || SIG.isComplaint(it.text));
  emitProactive(`TikTok — ${it.name} : ${it.text.slice(0, 70)}`, hot ? 'alert' : 'info', t);
  // panne, accident, police… : appel, comme sur WhatsApp
  if (hot) await import('../notifications/auto-call.js').then(m => m.autoCall(`ttweb-delicate:${it.name}:${new Date().toISOString().slice(0, 13)}`, `Situation délicate sur TikTok. ${it.name} écrit : ${it.text.slice(0, 200)}. Je t'ai préparé une réponse, tu veux que je te la lise ?`, { level: 'urgent', vital: SIG.isDelicate(it.text) })).catch(() => {});
}

/** Puzzle anti-robot / déconnexion signalés par le PC cloud : prévenir Kouider au plus une fois toutes les 6 h. */
export async function onTtState(st: { logged_in?: boolean; captcha?: boolean; why?: string }): Promise<void> {
  const key = st.logged_in === false ? 'tt:alert:logout' : st.captcha ? 'tt:alert:captcha' : '';
  await kvSet('tt:web:logged_in', st.logged_in === false ? '0' : '1').catch(() => {});
  if (!key || await kvGet(key).catch(() => null)) return;
  await kvSet(key, '1', 6 * 3600).catch(() => {});
  const msg = st.logged_in === false
    ? `⚠️ TikTok s'est déconnecté et je n'ai pas pu me reconnecter seul${st.why ? ` : ${st.why}` : ''}. Je ne vois plus tes messages TikTok. Écris « connecte TikTok » quand tu as ton téléphone.`
    : '🧩 TikTok affiche un puzzle anti-robot sur le PC cloud. Ouvre l\'app → MON PC → écran du PC cloud et fais glisser la pièce, sinon je ne vois plus les commentaires TikTok.';
  await queueTelegramMessage(msg, undefined, 'kouider', undefined, true).catch(() => {});
}

/** 24/11 : réponse proposée (Kouider la copie dans TikTok) — mêmes règles que WhatsApp, conditions exactes via l'outil. */
export async function ttDraft(it: TtItem, convo = '', extra = ''): Promise<string> {
  // 26/12 : âge déclaré sous le minimum en message privé → le même refus poli que sur WhatsApp, écrit par le code
  const W = await import('./whatsapp-web.js'), said = convo ? convo.split('\n').filter(l => !/^FIK\s*:/.test(l)).map(l => l.replace(/^[^:]{1,60}:\s*/, '')).join('\n') : it.text;
  const a = it.kind === 'dm' ? W.clientAge(said || it.text) ?? W.birthDateAge(said || it.text) : null, young = a !== null && a < minAgeAny() ? a : null;
  const lt = CL.langBasis(it.text || said, said.split('\n')) || said;   // 29/12 : message sans mot connu → la langue de ses messages d'avant
  const service = SIG.talkTopic((said || it.text).split('\n')) === 'service';   // 29/12 : les 35 ans ne valent que pour louer
  if (young !== null && !service && !extra && !/^FIK\s*:.*(35|âge minimum|assurance)/im.test(convo)) return W.declineText(W.readyLang(it.text || said));
  if (HS.asksIfBot(it.text)) return HS.botAnswer(CL.detectClientLang(it.text));   // 28/12 : comme WhatsApp, honnête, jamais envoyé sans son oui
  const { runReadOnlyAgent } = await import('./readonly-agent.js');
  // Les conditions EXACTES dans le prompt (24/11 : sans elles, il a écrit « la caution est obligatoire » — FIK n'en demande aucune)
  const cond = `${await import('./night-guard.js').then(m => m.exactConditions()).catch(() => '')}${service ? (await import('./fik-services.js')).SERVICE_ONLY : (await import('./client-answers.js')).factsFor(it.text)}`;
  await loadRates().catch(() => {});
  const B = await import('./client-brief.js'), priced = /^FIK\s*:.*\d\s*€/m.test(convo);
  // 28/12 : « vous faites l'importation de Golf ? » recevait « on vous confirme ce point » alors que c'est écrit sur le site
  const topic = extra ? undefined : (await import('./fik-services.js')).topicsOf(it.text).find(x => x !== 'location');
  const weDo = topic ? `CE CLIENT PARLE D'UN SERVICE QU'ON FAIT (${WE_DO[topic]}) : ta réponse le dit clairement, sans « on vous confirme ce point », et ne parle pas de location de voiture.\n` : '';
  const system = `Tu prépares la réponse de FIK Conciergerie (${ruleText('conciergerie à Oran : location, importation et vente de voitures, immobilier, gestion de biens, packs séjour ; livraison des voitures louées gratuite à l\'aéroport d\'Oran')}) à un ${it.kind === 'dm' ? 'MESSAGE PRIVÉ' : 'COMMENTAIRE PUBLIC'} TikTok. Kouider la relit avant l'envoi : écris comme une personne de l'équipe, jamais comme un message automatique.
${B.UNDERSTAND}
Règles : MÊME langue et même alphabet que le client (s'il écrit en français, même avec « salem », réponds en français ; darija en lettres latines → darija en lettres latines ; lettres arabes → lettres arabes), poli, chaleureux, court (1 à 3 phrases), pas de grossièreté.
${CL.langRule(lt)}${(await import('./safe-reply.js')).darijaModel(it.text)} Ne promets JAMAIS qu'une voiture est disponible (Kouider vérifie). Conditions EXACTES ci-dessous — n'en cite aucune autre, n'invente rien :
${cond}
${await import('./fik-services.js').then(m => (it.kind === 'dm' ? m.serviceInfo(`${it.text}\n${said.slice(-500)}`) : m.CATALOGUE)).catch(() => '')}
 Demande de location → demande les dates (début et fin) et l'âge du conducteur (${minAgeFor()} ans minimum). Jamais « je n'ai pas cette information » : question non couverte → donne les conditions qui s'y rapportent puis « on vous confirme le reste ». Deuxième conducteur → NON : un seul conducteur par location, celui du contrat.${it.kind === 'comment' ? ' Jamais de prix en public.' : ` PRIX (Kouider 29/12, comme sur WhatsApp) : ${priced ? 'un prix est déjà donné, ne le répète pas sauf s\'il demande une autre voiture.' : 'à une demande de LOCATION DE VOITURE, ajoute une courte phrase « ' + priceLine('fr', it.text, daysIn(it.text)).replace(/\.$/, '') + ' » (dans la langue du client).'} S'il demande le prix d'une voiture précise, donne SON prix écrit dans la liste, jamais un autre, jamais de remise.\nNOS VOITURES (ne les liste que s'il le demande) :\n${await import('./night-guard.js').then(m => m.fleetNoAvailability()).catch(() => '')}\n`} ${it.kind === 'comment' ? `Pour réserver : WhatsApp ${waShow().replace(/ /g, '')} (écris le numéro tel quel, en chiffres latins). Commentaire public : réponse très courte qui invite à écrire en privé ou sur WhatsApp.` : `On répond ICI, sur TikTok : ne le renvoie pas vers WhatsApp. Seulement s'il veut appeler ou envoyer ses papiers : ${waShow().replace(/ /g, '')} (tel quel, en chiffres latins).`}
${await ND.noDispoRule(it.name)}
${weDo}Réponds UNIQUEMENT avec le texte de la réponse, rien d'autre.${it.kind === 'dm' ? await HS.clientStyle(it.text ?? '') : ''}${extra ? `\n${extra}` : ''}${it.kind === 'dm' ? await import('./client-memory.js').then(async m => { const x = await m.clientMemoryContext('tt', it.name, 12, it.text); return x ? `\n\n${x}` : ''; }).catch(() => '') : ''}${await import('./draft-edits.js').then(m => m.draftStyleHint()).catch(() => '')}${await import('./client-test.js').then(m => m.correctionsHint()).catch(() => '')}`;
  const r = await runReadOnlyAgent(convo
    ? `Discussion privée TikTok avec « ${it.name} » (dans l'ordre ; « FIK » = nous). ${extra ? 'Écris le message de reprise décrit plus haut' : 'Réponds à son DERNIER message'}, sans redemander ce qu'il a déjà donné :\n${convo.slice(-2500)}`
    : `${it.kind === 'dm' ? 'Message privé' : 'Commentaire'} TikTok de « ${it.name} » :\n« ${it.text.slice(0, 800)} »`, { system, sessionId: 'tt_draft', maxRounds: 1, maxTokens: 900, client: true }).catch(() => ({ text: '' }));
  let out = r.text.trim().replace(/^["«]\s*|\s*["»]$/g, '').slice(0, 700);
  if (out && it.text && !CL.replyMatches(lt, out)) out = await CL.rewriteInLang(out, lt).catch(() => out);   // 26/11 langue du client
  if (out) out = HS.vouvoie(HS.humanize(out), `${said}\n${it.text}`);
  if (out && service) out = (await import('./fik-services.js')).importAgeSafe(out, `${said}\n${it.text}`);
  if (out && it.kind === 'dm') { const b = await import('./client-memory.js').then(m => m.clientBrief('tt', it.name)).catch(() => null); if (b) out = B.dropKnownAsks(out, { age: b.age, papers: false }); }   // 29/12
  if (out) {   // 29/12 : comme WhatsApp — rien d'inventé, jamais « assistant IA », jamais redire ce que FIK a déjà écrit ici
    out = HS.fixSalam(B.noFalsePromise(B.dropInvented(out, convo)), `${said}\n${it.text}`);
    const N = await import('./night-guard.js'); if (N.AI_WORDS.test(out)) out = (out.match(/[^.!?\n]+[.!?]*\s*|\n+/g) ?? [out]).filter(x => !N.AI_WORDS.test(x)).join('').trim();
    if (it.kind === 'dm' && !weDo) out = (await import('./client-answers.js')).addMissed(out, it.text, CL.detectClientLang(lt));
    const mine = convo.split('\n').filter(l => /^FIK\s*:/.test(l)).map(l => l.replace(/^FIK\s*:\s*/, ''));
    const cut = mine.length ? (await import('./fik-services.js')).dropRepeats(out, mine, it.text) : out; if (cut.length >= 12) out = cut;
  }
  if (!out && !extra) out = await ttSafe(it, { all: said, age: a, already: /^FIK\s*:/m.test(convo) });   // 28/12 : cerveaux gratuits à sec → le client a quand même une réponse prête
  if (out && ND.claimsAvailability(out) && !(await ND.hasConfirmation(it.name).catch(() => false))) out = ND.withoutDispo(out, lt, `${said}\n${it.text}`);   // 26/11 jamais de dispo promise
  // 17/12 : complet jusqu'à début janvier (dates du client dans la discussion privée, pas encore dit)
  if (it.kind === 'dm' && !extra && !ND.FULL_RE.test(convo) && young === null && await ND.fullFor(it.name, it.text)
    && !(await import('./client-memory.js').then(m => m.hasUpcomingBooking('tt', it.name)).catch(() => true))) return ND.fullText(CL.detectClientLang(lt));
  // 29/11 Kouider : la 1re réponse à une demande de location (dates + âge) donne la fourchette (vrais prix du parc)
  if (out && it.kind === 'dm' && !extra && !priced && /\b35\b/.test(out) && !/\d\s*€/.test(out)) out = withPriceRange(out, CL.detectClientLang(lt), it.text);
  return out;
}

const WE_DO: Record<string, string> = {
  import: 'on importe des voitures d\'Europe jusqu\'à Oran, papiers et douane accompagnés', ccr: 'on accompagne le retour définitif avec CCR', achat: 'on cherche des voitures d\'occasion pour les acheteurs',
  vendre: 'on vend la voiture du propriétaire', immo: 'on trouve des logements à louer ou à acheter à Oran', proprio: 'on gère les biens des propriétaires à Oran', pack: 'on fait des packs séjour voiture + logement, sur devis',
  entreprise: 'on travaille avec les entreprises, sur devis', mariage: 'on loue des voitures pour les mariages, sur devis',
};
/** Réponse écrite par le code quand aucun cerveau n'a répondu. */
export async function ttSafe(it: TtItem, k: { all?: string; age?: number | null; already?: boolean } = {}): Promise<string> {
  const l = CL.detectClientLang(it.text), wa = waShow().replace(/ /g, '');
  if (it.kind === 'comment') {
    if (/arnaque|voleur|escro|scam|mensonge|n[ae]ss?ab|نصاب|سراق/i.test(it.text)) return l === 'fr' ? 'Bonjour, on comprend la méfiance. Notre agence est à Hay Badr, à Oran, et toutes nos conditions sont écrites sur notre site. Vous êtes le bienvenu 👍' : '';
    return ({
      fr: `Bonjour ! Écrivez-nous en message privé ou sur WhatsApp au ${wa}, on vous répond avec plaisir 👍`,
      darija_latin: `Salam ! Ab3atelna f le privé wella f WhatsApp ${wa}, w nroddou 3lik nchallah 👍`,
      darija_ar: `السلام عليكم، ابعتلنا في البريفي ولا في الواتساب ${wa} ونردو عليك إن شاء الله 👍`,
      arabe: `السلام عليكم، راسلنا على الخاص أو على واتساب ${wa} وسنجيبك بكل سرور 👍`,
      es: `¡Hola! Escríbanos por mensaje privado o por WhatsApp al ${wa} y le respondemos con gusto 👍`,
    } as Record<string, string>)[l] ?? `Hello! Send us a private message or WhatsApp us at ${wa}, we'll be happy to help 👍`;
  }
  return (await import('./safe-reply.js')).safeReply({ price: true, message: it.text, all: k.all, age: k.age, already: k.already, brief: await import('./client-memory.js').then(m => m.clientBrief('tt', it.name)).catch(() => null) });
}

/** Ajoute le prix juste avant « Pour réserver … WhatsApp » (sinon à la fin). */
export function withPriceRange(draft: string, lang: string, said = ''): string {
  const line = priceLine(lang, said, daysIn(said));   // 29/12 Kouider : « comme WhatsApp » → le prix de la voiture nommée, sinon la fourchette
  const i = draft.search(/(pour réserver|to book|para reservar|للحجز|contacte|whatsapp)/i);
  return i > 0 ? `${draft.slice(0, i).trimEnd()} ${line} ${draft.slice(i)}` : `${draft.trimEnd()} ${line}`;
}


// ── 26/11 : répondre aux messages privés TikTok depuis Telegram, comme WhatsApp ─────────────────────────────
type R = { ok: boolean; error?: string; [k: string]: unknown };
const PENDING = 'tt:pending';   // { chat, draft, queue: [noms suivants] } — le prochain message de Kouider (oui / non) décide

export interface TtComment { video: string; text: string }
export async function setTtPending(chat: string, draft: string, queue: string[] = [], relance = false, comment?: TtComment): Promise<void> {
  await kvSet(PENDING, JSON.stringify({ chat, draft, queue, relance, comment }), 12 * 3600);
  await import('./whatsapp-web.js').then(m => m.clearWaPending()).catch(() => {});   // un seul « oui » en attente à la fois
}
export async function clearTtPending(): Promise<void> { await kvSet(PENDING, '', 60).catch(() => {}); }
/** 27/11 : client traité depuis l'app → son « oui » en attente sur Telegram ne doit plus partir. */
export async function clearTtPendingFor(chat: string): Promise<void> {
  try { const p = JSON.parse((await kvGet(PENDING)) ?? 'null') as { chat?: string } | null; if (p?.chat?.toLowerCase() === chat.toLowerCase()) await clearTtPending(); } catch { /* */ }
}

export interface TtMsg { me: boolean; text: string; when?: string }
/** Discussion privée lue sur le PC cloud (null = injoignable ; [] = introuvable). La lire la marque « lue » sur TikTok. */
export async function readTtChat(chat: string): Promise<TtMsg[] | null> {
  if (!isCloudPcOnline()) return null;
  const r = await cloudEmit<R & { messages?: TtMsg[] }>('cloud:tt', { action: 'read_chat', name: chat }, 120_000).catch(() => null);
  if (!r) return null;
  return r.ok ? r.messages ?? [] : /introuvable/.test(String(r.error)) ? [] : null;
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
/** Séparateur TikTok (« 24 novembre 2026 11:29 », « 24 novembre 11:29 », « Hier 14:02 », « lundi 14:02 », « 14:02 ») → AAAA-MM-JJ. */
export function ttMsgDate(when: string | undefined, today: string): string | null {
  const w = String(when ?? '').trim().toLowerCase();
  if (!w) return null;
  const add = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const m = /^(\d{1,2})\s+([a-zéû]+)\.?(?:\s+(\d{4}))?/.exec(w);
  if (m) {
    const mo = MONTHS.findIndex(x => x.startsWith(m[2]!.slice(0, 3)));
    if (mo >= 0) {
      let y = Number(m[3] ?? today.slice(0, 4));
      const iso = (yy: number) => `${yy}-${String(mo + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
      if (!m[3] && iso(y) > today) y -= 1;
      return iso(y);
    }
  }
  if (/^(hier|yesterday)/.test(w)) return add(-1);
  const wd = WDAYS.findIndex(x => w.startsWith(x));
  if (wd >= 0) { const tw = new Date(`${today}T12:00:00Z`).getUTCDay(); return add(-(((tw - wd) + 7) % 7 || 7)); }
  if (/^\d{1,2}:\d{2}$/.test(w) || /aujourd/.test(w)) return today;
  return null;
}

/** Lit la discussion sur le PC cloud et prépare la réponse (contexte complet, pas seulement l'aperçu de la liste). */
export async function draftFor(chat: string, preview: string): Promise<{ draft: string; last: string; missing?: boolean }> {
  let convo = '', last = preview;
  if (isCloudPcOnline()) {
    const r = await cloudEmit<R & { messages?: Array<{ me: boolean; text: string }> }>('cloud:tt', { action: 'read_chat', name: chat }, 120_000).catch(() => null);
    if (r && !r.ok && /introuvable/.test(String(r.error))) return { draft: '', last: 'discussion introuvable dans TikTok (pseudo changé ?)', missing: true };
    const msgs = r?.ok ? r.messages ?? [] : [];
    if (msgs.length) void import('./client-memory.js').then(m => m.rememberThread('tt', chat, msgs)).catch(() => {});   // 06/12 mémoire client
    if (msgs.length) {
      convo = msgs.map(m => `${m.me ? 'FIK' : chat} : ${m.text.replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
      const theirs = msgs.filter(m => !m.me);
      if (msgs[msgs.length - 1]!.me) return { draft: '', last: `déjà répondu (« ${msgs[msgs.length - 1]!.text.slice(0, 120)} »)` };
      last = theirs.slice(-3).map(m => m.text).join(' / ') || preview;
    }
  }
  const draft = await ttDraft({ kind: 'dm', name: chat, text: preview }, convo).catch(() => '');
  return { draft, last };
}

/** Messages privés TikTok encore sans réponse (fiches ouvertes « nouveau », 14 derniers jours). */
async function openDms(): Promise<Array<{ chat: string; text: string }>> {
  return (await listWaDemandes('tiktok'))
    .filter(d => (d.via ?? 'dm') === 'dm' && d.status === 'nouveau' && !WA_CLOSED.has(d.status) && Date.now() - Date.parse(d.updated_at) < 14 * 86_400_000)
    .map(d => ({ chat: d.chat, text: d.text }));
}

async function propose(list: Array<{ chat: string; text: string }>, header = ''): Promise<string> {
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    const { draft, last, missing } = await draftFor(c.chat, c.text.split('\n').pop() || c.text);
    if (missing) { header += `• ${c.chat} : ${last} → regarde-la sur ton téléphone.\n`; continue; }
    if (!draft) { await markDemande(c.chat, 'contacté', ['nouveau'], 'tiktok').catch(() => {}); header += `• ${c.chat} : ${last} → rangé.\n`; continue; }
    const rest = list.slice(i + 1).map(x => x.chat);
    await setTtPending(c.chat, draft, rest);
    const fr = await CL.frLines(last, draft);
    return `${header}🎵 ${c.chat} : « ${last.slice(0, 300)} »\n${fr.client}\n✍️ Réponse prête :\n« ${draft} »\n${fr.reply}\nRéponds « oui » pour l'envoyer sur TikTok, « non » pour passer, ou dis-moi quoi changer.`
      + (rest.length ? `\n(${rest.length} autre${rest.length > 1 ? 's' : ''} après : ${rest.join(', ')})` : '');
  }
  return header ? `${header}\nPlus aucun message TikTok en attente ✅` : '';
}

/** « montre les messages TikTok » : tous les messages privés en attente, réponse proposée un par un. */
export async function showTiktokMessages(): Promise<string> {
  const list = await openDms();
  if (!list.length) return '🎵 Aucun message privé TikTok en attente de réponse. (Les commentaires sont dans l\'app → DEMANDES → 🎵 TikTok.)';
  const head = `🎵 ${list.length} message${list.length > 1 ? 's' : ''} TikTok en attente : ${list.map(x => x.chat).join(', ')}\n\n`;
  return (await propose(list, head)) || head;
}

export async function sendTtReply(chat: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!isCloudPcOnline()) return { ok: false, error: 'le PC cloud ne répond pas' };
  const r = await cloudEmit<R>('cloud:tt', { action: 'reply', name: chat, text }, 180_000)
    .catch(err => ({ ok: false, error: err instanceof Error ? err.message : String(err) } as R));
  if (r.ok) await markDemande(chat, 'contacté', ['nouveau'], 'tiktok').catch(() => {});
  if (r.ok) void import('./client-memory.js').then(async m => { await m.remember('tt', chat, 'out', text); await m.closePromises('tt', chat); }).catch(() => {});
  if (r.ok) void import('./night-guard.js').then(m => m.clearClientWaiting(chat, 'tt')).catch(() => {});
  return { ok: r.ok, error: r.error };
}

/** 06/12 : répondre sous un commentaire (PC cloud : ouvre la vidéo, trouve le commentaire, « Répondre », publie). */
export async function sendTtCommentReply(name: string, c: TtComment, text: string, dry = false): Promise<{ ok: boolean; error?: string; shot?: string }> {
  if (!c.video) return { ok: false, error: 'vidéo du commentaire inconnue' };
  if (!isCloudPcOnline()) return { ok: false, error: 'le PC cloud ne répond pas' };
  const r = await cloudEmit<R>('cloud:tt', { action: 'comment_reply', video: c.video, name, comment: c.text, text, dry }, 180_000)
    .catch(err => ({ ok: false, error: err instanceof Error ? err.message : String(err) } as R));
  if (r.ok && !dry) await markDemande(name, 'contacté', ['nouveau'], 'tiktok').catch(() => {});
  return { ok: r.ok, error: r.error, shot: r['shot'] as string | undefined };
}

/** « arrête de répondre seul sur TikTok » / « réponds seul sur TikTok » (29/12). */
export const TT_AUTO_RE = /\b(?:arr[êe]te (?:de|d')\s*r[ée]pondre|ne r[ée]ponds plus|stop(?:pe)? (?:les )?r[ée]ponses?|(?:d[ée]s|r[ée])?active (?:les )?r[ée]ponses?|coupe (?:les )?r[ée]ponses?|r[ée]ponds)\s+(?:tout[e]?s?\s+)?(?:seule?s?|automatiques?|auto(?:matiquement)?)\b/i;
const TT_SHOW_RE = /\b(tik ?tok|tiktok)\b/i;
const SHOW_WORD_RE = /\b(montre|monte|motre|affiche|lis|voir|quels?|r[ée]pond|message|msg|dm)/i;
const YES_RE = /^\s*(oui|ouais|wi|yes|ok|okay|d'?accord|vas[- ]y|envoie(-la|-le)?|go|c'?est bon|parfait|nickel|wah|ih|نعم|واه)(?=$|[\s,.!👍])/i;
const NO_RE = /^\s*(non|no|nan|laisse|annule|passe|suivant|pas maintenant|لا)(?=$|[\s,.!])/i;
const CHANGE_RE = /mais|change|modifi|plut[oô]t|sauf|ajoute|enl[eè]ve|corrige|\bmets?\b|mettre|rajoute|retire|remplace|reformule|refais|pr[ée]cise|explique|condition|\bdis[- ]lui\b|r[ée]ponds?[- ]lui/i;
// oui/non « nu » : au plus 2 mots après (« non merci », « oui vas-y envoie ») — sinon c'est une consigne de réécriture
const SOFT = /^(merci|stp|svp|pas|maintenant|tomber|laisse|bon|c'?est|ça|va|envoie(-la|-le)?|vas[- ]y|go|parfait|top|frère|khoya|chef)$/i;
function bareAnswer(re: RegExp, msg: string): boolean {
  if (!re.test(msg)) return false;
  const rest = msg.replace(re, '').replace(/[\s,.!?👍]+/g, ' ').trim().split(' ').filter(Boolean);
  return rest.filter(w => !SOFT.test(w)).length <= 1 && rest.length <= 3;
}

/** Avant WhatsApp : « montre les messages TikTok » et le oui / non d'une réponse TikTok proposée. null = pas concerné. */
/** « connecte TikTok », « reconnecte mon compte tik tok », « renvoie le code TikTok »… (26/12) */
export const TT_CONNECT_RE = /^(?!.*\b(?:pas|plus|pourquoi|quand|d[ée]connect\w*)\b).*(?:\b(?:re)?-?\s?connect(?:e|er|es|ez|ion|é|ée)?(?![a-zà-ÿ])|\bconnexion\b|\b(?:code|qr)\b).{0,30}\btik\s?-?tok\b/i;

export async function connectTiktok(): Promise<string> {
  if (!isCloudPcOnline()) return '⚠️ Le PC cloud ne répond pas, donc je ne peux pas ouvrir TikTok. Réessaie dans 10 minutes : il se relance tout seul.';
  const r = await cloudEmit<{ ok: boolean; logged_in?: boolean; error?: string }>('cloud:tt', { action: 'connect' }, 120_000).catch(() => null);
  if (r?.logged_in) return '✅ TikTok est déjà connecté, rien à faire.';
  if (!r?.ok) return `⚠️ Je n'ai pas réussi à ouvrir la page de connexion TikTok${r?.error ? ` (${r.error})` : ''}. Redis « connecte TikTok » dans une minute.`;
  return '🎵 Je reconnecte TikTok tout seul (2 à 3 minutes). Je te préviens ici quand c\'est bon. Si TikTok refuse, je t\'envoie un code à scanner.';
}

export async function handleTtYesNo(message: string): Promise<{ reply?: string; note?: string } | null> {
  const m = message.trim();
  if (m.length <= 80 && TT_CONNECT_RE.test(m)) return { reply: await connectTiktok() };
  const sw = m.length <= 90 && TT_SHOW_RE.test(m) ? TT_AUTO_RE.exec(m) : null;
  if (sw) {
    const off = /^(?:arr[êe]te|ne |stop|coupe|d[ée]sactive)/i.test(sw[0].trim());
    await kvSet('tt:auto', off ? 'off' : '');
    return { reply: off ? '⏹ D\'accord, je ne réponds plus seul sur TikTok : je te propose chaque réponse. Dis « réponds seul sur TikTok » pour le remettre.' : '✅ Je réponds seul aux nouveaux clients TikTok, comme sur WhatsApp. Je te montre chaque message envoyé.' };
  }
  if (TT_SHOW_RE.test(m) && SHOW_WORD_RE.test(m) && m.length <= 80 && !/\b(pub|vid[ée]o|publi|stat|abonn|post)/i.test(m)) return { reply: await showTiktokMessages() };
  const raw = await kvGet(PENDING).catch(() => null);
  if (!raw) return null;
  let p: { chat: string; draft: string; queue?: string[]; relance?: boolean; comment?: TtComment };
  try { p = JSON.parse(raw); } catch { return null; }
  await clearTtPending();
  // 26/11 : « la Clio est dispo » / « c'est complet » → retenu + réponse réécrite avec ça (même précédé de « oui »)
  if (ND.dispoWords(m)) {
    const nd = await ND.draftFromConfirmation(p.chat, p.draft, `Réponse qu'on allait envoyer à « ${p.chat} » sur TikTok : ${p.draft}`, m).catch(() => '');
    if (nd) {
      await setTtPending(p.chat, nd, p.queue, p.relance, p.comment);
      return { reply: `📌 Retenu (72 h) : « ${m} »\n\n✍️ Nouvelle réponse pour ${p.chat} :\n« ${nd} »\n${(await CL.frLines('', nd)).reply}\nRéponds « oui » pour l'envoyer sur TikTok${p.comment ? ' (sous son commentaire)' : ''}, « non » pour passer, ou dis-moi quoi changer.` };
    }
  }
  const short = m.length <= 40 && !CHANGE_RE.test(m);
  // 06/12 « Non met nos conditions d'âge… » = une CORRECTION, pas un non : oui/non seulement si presque rien ne suit
  const yes = short && bareAnswer(YES_RE, m), no = short && bareAnswer(NO_RE, m);
  if (!yes && !no) {
    // « change … / ajoute … / plutôt … » (ou consigne courte) → réécrite ici, toujours en attente de son oui
    // 26/11 « écris-la en darija / en arabe » → réécriture guidée (darija d'Oran)
    const want = /darija|derja|arabe|fran[cç]ais|anglais|espagnol/i.test(m) ? CL.askedLang(m, '') : null;
    if (want) {
      const nd = await CL.rewriteInLang(p.draft, '', want).catch(() => p.draft);
      if (nd !== p.draft) {
        await setTtPending(p.chat, nd, p.queue, p.relance, p.comment);
        const fr = await CL.frLines('', nd);
        return { reply: `✍️ Nouvelle réponse pour ${p.chat} :\n« ${nd} »\n${fr.reply}\nRéponds « oui » pour l'envoyer sur TikTok${p.comment ? ' (sous son commentaire)' : ''}, « non » pour passer, ou dis-moi quoi changer.` };
      }
    }
    if (CHANGE_RE.test(m) || m.length <= 120) {
      const { runReadOnlyAgent } = await import('./readonly-agent.js');
      const r = await runReadOnlyAgent(`Réponse actuelle : « ${p.draft} »\nConsigne de Kouider : « ${m} »`, { sessionId: 'tt_draft', maxRounds: 1, client: true, maxTokens: 400,
        system: `Tu réécris la réponse de FIK Conciergerie à un message privé TikTok de « ${p.chat} » selon la consigne de Kouider. Garde la langue, le vouvoiement et ce qui n'est pas concerné. N'invente aucune condition ni prix : les conditions EXACTES de FIK sont ci-dessous (06/12 « mets nos conditions d'âge » → reprends-les telles quelles).\n${await import('./night-guard.js').then(m => m.exactConditions()).catch(() => '')}\n Si la consigne n'a rien à voir avec cette réponse, renvoie exactement : AUTRE. Sinon réponds UNIQUEMENT avec le nouveau texte.` }).catch(() => null);
      const t = (r?.text ?? '').trim().replace(/^["«]\s*|\s*["»]$/g, '').slice(0, 900);
      if (t && t !== 'AUTRE') {
        await setTtPending(p.chat, t, p.queue, p.relance, p.comment);
        return { reply: `✍️ Nouvelle réponse pour ${p.chat} :\n« ${t} »\n\nRéponds « oui » pour l'envoyer sur TikTok${p.comment ? ' (sous son commentaire)' : ''}, « non » pour passer, ou dis-moi quoi changer.` };
      }
    }
    return null;   // autre sujet : il passe à Dzaryx normalement (« montre les messages tiktok » la repropose)
  }
  const queue = (await openDms()).filter(x => (p.queue ?? []).includes(x.chat));
  // Relance du matin : la suite vient de la file des relances (WhatsApp, site, TikTok)
  const after = async () => p.relance ? await import('./relance-clients.js').then(m => m.nextRelance()).catch(() => '') : `\n\n${await propose(queue)}`;
  if (no) return { reply: `👍 Rien envoyé à ${p.chat}.${await after()}`.trim() };
  // 06/12 : réponse à un COMMENTAIRE → publiée sous son commentaire (sinon texte à copier)
  if (p.comment) {
    const rc = await sendTtCommentReply(p.chat, p.comment, p.draft);
    if (!rc.ok) {
      await setTtPending(p.chat, p.draft, p.queue, p.relance, p.comment);   // « oui » = on réessaie
      if (/puzzle/i.test(rc.error ?? '')) return { reply: `🧩 TikTok demande son puzzle anti-robot avant de publier. Ouvre l'app → MON PC → écran du PC cloud, fais glisser la pièce, puis redis « oui » : je publie la réponse sous le commentaire de ${p.chat}.\n\n(Ou copie-la toi-même : ${p.draft})` };
      return { reply: `❌ Pas publié sous le commentaire de ${p.chat} : ${rc.error ?? 'erreur'}. Redis « oui » pour réessayer.\nOu copie-colle sous son commentaire :\n${p.draft}` };
    }
    return { reply: `✅ Réponse publiée sous le commentaire de ${p.chat}.${await after()}`.trim() };
  }
  const r = await sendTtReply(p.chat, p.draft);
  if (!r.ok) { await setTtPending(p.chat, p.draft, p.queue, p.relance, p.comment); return { reply: `❌ Pas envoyé sur TikTok à ${p.chat} : ${r.error ?? 'erreur'}. Redis « oui » pour réessayer.` }; }
  return { reply: `✅ Envoyé sur TikTok à ${p.chat}.${await after()}`.trim() };
}
