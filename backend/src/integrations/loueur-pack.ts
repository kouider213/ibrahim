import { addProspect, updateProspect } from './prospects.js';
import { sendDemo, loueurPage } from './site-prospecting.js';
import { queueTelegramMessage } from '../notifications/tg-outbox.js';
import { emitProactive } from '../notifications/mobile-push.js';
import { kvGet, kvSet } from './app-store.js';
import { getTarifs, packPrice } from './site-tarifs.js';

// PACK LOUEUR (08/12) — Kouider envoie UN lien (la page Pack Loueur : vidéo, guide, installation sur téléphone).
// Le loueur intéressé remplit « nom de l'agence + ville + e-mail » : Dzaryx retrouve l'agence sur Google Maps,
// fabrique la démo de SON site (ses voitures, réservation en ligne), la lui envoie par mail et prévient Kouider.
// Kouider n'intervient qu'au moment de vendre (rendez-vous, prix) — jamais de date proposée sans lui.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const ipRate = new Map<string, number[]>();
const DAY_KEY = () => `loueur:demandes:${new Date().toISOString().slice(0, 10)}`;
const DAILY_MAX = 15;   // plus que ça en un jour = abus (chaque démo coûte des appels Google + Claude)

function tell(short: string, chat: string): void {
  emitProactive(short, 'info', chat, 'kouider', 'demarchage');
  void queueTelegramMessage(chat).catch(() => {});
}

/** Formulaire public de la page Pack Loueur. Renvoie un message à afficher au visiteur. */
export async function requestLoueurDemo(raw: Record<string, unknown>, ip: string): Promise<{ ok: boolean; msg: string }> {
  if (str(raw['website'])) return { ok: true, msg: 'Merci !' };                         // champ piège → robot
  if (Number(raw['elapsed']) < 3000) return { ok: true, msg: 'Merci !' };
  const agence = str(raw['agence'], 80), ville = str(raw['ville'], 60), email = str(raw['email'], 120).toLowerCase();
  const phone = str(raw['phone'], 30), country = str(raw['pays'], 2).toUpperCase() === 'FR' ? 'France' : 'Algérie';
  if (agence.length < 2 || ville.length < 2) return { ok: false, msg: 'Indiquez le nom de votre agence et votre ville.' };
  if (!EMAIL.test(email)) return { ok: false, msg: 'Indiquez une adresse e-mail valide : la démo arrive par e-mail.' };
  const now = Date.now();
  const recent = (ipRate.get(ip) ?? []).filter(t => now - t < 86_400_000);
  if (recent.length >= 3) return { ok: false, msg: 'Vous avez déjà fait plusieurs demandes aujourd\'hui : votre démo arrive par e-mail.' };
  ipRate.set(ip, [...recent, now]);
  const today = Number(await kvGet(DAY_KEY()).catch(() => '0')) || 0;
  if (today >= DAILY_MAX) {
    tell('Pack Loueur : trop de demandes aujourd\'hui.', `🚗 Pack Loueur : demande de « ${agence} » (${ville}, ${email}) NON traitée — déjà ${DAILY_MAX} démos aujourd'hui. Dis « fais la démo de ${agence} » si c'est un vrai loueur.`);
    return { ok: true, msg: 'Merci ! Nous préparons votre démo et vous l\'envoyons par e-mail très vite.' };
  }
  await kvSet(DAY_KEY(), String(today + 1), 2 * 86_400);

  const { prospect, duplicate } = await addProspect({
    company: agence, segment: 'site_web', email, ...(phone ? { phone } : {}), city: ville, source: 'page Pack Loueur',
    notes: `location de voiture sans site — demande de démo faite par l'agence elle-même sur la page Pack Loueur (${country}).`,
  });
  if (duplicate && prospect.notes?.includes('Démo envoyée')) {
    return { ok: true, msg: 'Votre démo vous a déjà été envoyée par e-mail (regardez aussi dans les spams). Nous revenons vers vous très vite.' };
  }
  // Elle a demandé elle-même : jamais de premier mail de démarchage derrière
  await updateProspect(prospect.id, { status: 'interesse', replied_at: new Date().toISOString(),
    last_reply_text: `Demande de démo via la page Pack Loueur : ${agence}, ${ville}${phone ? `, tél. ${phone}` : ''}.` }).catch(() => {});
  tell(`Pack Loueur : ${agence} veut une démo.`, `🚗 Nouveau loueur intéressé (page Pack Loueur) :\n${agence} — ${ville} (${country})\n✉️ ${email}${phone ? `\n📞 ${phone}` : ''}\n\nJe fabrique sa démo et je la lui envoie par e-mail tout seul. Tu reçois la fiche vente juste après.`);
  void sendDemo({ ...prospect, status: 'interesse', last_reply_text: `Bonjour, je voudrais voir la démo du site de mon agence ${agence} (${ville}).` }, { gmail_thread_id: '', reply_message_id: null, last_subject: `Votre démo — ${agence}` })
    .catch(err => tell(`Démo ${agence} : échec.`,
      `⚠️ Démo Pack Loueur pour « ${agence} » (${ville}) pas envoyée : ${err instanceof Error ? err.message : err}\n` +
      `Je ne l'ai peut-être pas trouvée sur Google Maps. Envoie-moi le lien Google Maps de l'agence et dis « fais la démo ».`));
  return { ok: true, msg: 'C\'est parti ! Nous préparons la démo de votre site avec vos infos Google : vous la recevez par e-mail d\'ici quelques minutes.' };
}

/** Pour Dzaryx (« donne-moi le lien pack loueur ») : le lien à envoyer + ce que ça contient + les prix. */
export async function loueurPackText(): Promise<string> {
  const t = await getTarifs();
  const dz = t.packs.find(p => p.id === 'loueur-dz'), fr = t.packs.find(p => p.id === 'loueur-fr');
  return `🚗 PACK LOUEUR — le lien à envoyer (WhatsApp, mail, TikTok) :\n${await loueurPage()}\n\n` +
    `Sur cette page : vidéo démo, ce que l'agence peut faire, ce qu'elle doit fournir, installation sur Android et iPhone, prix, ` +
    `et un formulaire « je veux ma démo » : je fabrique sa démo et je l'envoie TOUT SEUL, puis je te préviens avec la fiche vente.\n` +
    `Version France : ${await loueurPage()}/?pays=fr\n\n` +
    `Prix : 🇩🇿 ${dz ? packPrice(dz) : '—'} · 🇫🇷 ${fr ? packPrice(fr) : '—'}\n` +
    `(change par message : « passe le Pack Loueur France à 49 € »)`;
}
