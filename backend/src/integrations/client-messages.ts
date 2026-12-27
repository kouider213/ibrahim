// COPIE EXACTE de l'autre côté (simulator/src/services/clientMessages.ts = backend/src/integrations/client-messages.ts) : changer les deux, un test compare.
// Messages prêts pour un client (27/12) : le bon message au bon moment de SA location. Rien ne part seul : WhatsApp s'ouvre, Kouider envoie.
// Règles : jamais « disponible », jamais de relance plus de 7 jours après le retour, un seul conducteur, vouvoiement, court.
export type MsgLang = 'fr' | 'en' | 'es' | 'ar';
export interface MsgBooking { car?: string | null; start?: string | null; end?: string | null; days?: number | null; total?: number | null; rest?: number; currency?: string | null; status?: string | null; passExp?: string | null }
export interface ReadyMsg { id: string; icon: string; title: string; why: string; text: Record<MsgLang, string> }
export const REVIEW = 'https://g.page/r/CSluTI58e1CwEBM/review';

const LOC: Record<MsgLang, string> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', ar: 'ar-DZ-u-nu-latn' };
const L4 = (f: (l: MsgLang) => string): Record<MsgLang, string> => ({ fr: f('fr'), en: f('en'), es: f('es'), ar: f('ar') });
const day = (d: string, l: MsgLang) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString(LOC[l], { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/ 1 (?=\p{L})/u, l === 'fr' ? ' 1er ' : ' 1 ');
const gap = (d: string, today: string) => Math.round((Date.parse(d.slice(0, 10)) - Date.parse(today)) / 86_400_000);
export const msgLang = (x?: string | null): MsgLang => x === 'en' || x === 'es' ? x : x === 'ar' || x === 'dz' ? 'ar' : 'fr';
export const firstName = (n: string) => { const w = n.trim().split(/\s+/)[0] ?? ''; return /^[\p{L}'-]{2,}$/u.test(w) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''; };

/** La location dont on parle maintenant : en cours, sinon la prochaine, sinon la dernière finie. */
export function focusBooking<B extends MsgBooking>(list: B[], today: string): { b: B; phase: 'now' | 'next' | 'past' } | null {
  const ok = list.filter(b => b.start && b.end && /^(confirmed|accepted|active|completed)$/i.test(b.status ?? ''));
  const d = (x?: string | null) => String(x).slice(0, 10);
  const now = ok.find(b => d(b.start) <= today && d(b.end) >= today && !/completed/i.test(b.status ?? '')); if (now) return { b: now, phase: 'now' };
  const next = ok.filter(b => d(b.start) > today).sort((a, b) => d(a.start).localeCompare(d(b.start)))[0]; if (next) return { b: next, phase: 'next' };
  const past = ok.filter(b => d(b.end) <= today).sort((a, b) => d(b.end).localeCompare(d(a.end)))[0]; return past ? { b: past, phase: 'past' } : null;
}

export function readyMessages(name: string, list: MsgBooking[], today: string, docs: { passport: boolean; license: boolean }): ReadyMsg[] {
  const f = focusBooking(list, today); if (!f) return [];
  const { b, phase } = f, n = firstName(name), s = b.start!, e = b.end!, out: ReadyMsg[] = [];
  const hi: Record<MsgLang, string> = { fr: `Bonjour${n ? ` ${n}` : ''},`, en: `Hello${n ? ` ${n}` : ''},`, es: `Hola${n ? ` ${n}` : ''},`, ar: `السلام عليكم${n ? ` ${n}` : ''}،` };
  const car = b.car ?? '', cur = b.currency === 'DZD' ? 'DA' : '€', m = (x: number) => `${Math.round(x).toLocaleString('fr-FR')} ${cur}`;
  const add = (id: string, icon: string, title: string, why: string, t: Record<MsgLang, string>) => out.push({ id, icon, title, why, text: L4(l => `${hi[l]} ${t[l]}`) });
  if (phase === 'next') {
    const j = gap(s, today);
    add('vol', 'plane', 'Préparer son arrivée', j === 1 ? 'Il arrive demain' : `Il arrive dans ${j} jours`, {
      fr: `votre voiture (${car}) est prévue pour ${day(s, 'fr')}. Vous pouvez m'envoyer votre numéro de vol et l'heure d'arrivée ? On suit le vol, et on vous attend même s'il a du retard.`,
      en: `your ${car} is booked for ${day(s, 'en')}. Could you send me your flight number and arrival time? We follow the flight and wait for you even if it is late.`,
      es: `su coche (${car}) está previsto para el ${day(s, 'es')}. ¿Me envía su número de vuelo y la hora de llegada? Seguimos el vuelo y le esperamos aunque se retrase.`,
      ar: `سيارتك ${car} محجوزة ليوم ${day(s, 'ar')}. ممكن ترسل لي رقم الرحلة وساعة الوصول؟ نتابعو الرحلة ونستناوك حتى لو تأخرت.` });
    if (!docs.passport || !docs.license) {
      const both = !docs.passport && !docs.license, fr = both ? 'de votre passeport et de votre permis' : docs.passport ? 'de votre permis' : 'de votre passeport';
      add('papiers', 'file', 'Demander ses papiers', both ? 'Passeport et permis manquants' : docs.passport ? 'Permis manquant' : 'Passeport manquant', {
        fr: `pour préparer le contrat, il me faut une photo bien nette ${fr}. Comme ça tout est prêt à votre arrivée.`,
        en: `to prepare the contract I need a clear photo of your ${both ? 'passport and driving licence' : docs.passport ? 'driving licence' : 'passport'}. That way everything is ready when you arrive.`,
        es: `para preparar el contrato necesito una foto clara de su ${both ? 'pasaporte y su carné de conducir' : docs.passport ? 'carné de conducir' : 'pasaporte'}. Así todo estará listo a su llegada.`,
        ar: `باش نحضرو العقد نحتاج صورة واضحة ${both ? 'للباسبور ورخصة السياقة' : docs.passport ? 'لرخصة السياقة' : 'للباسبور'}. هكذا كلش يكون واجد كي توصل.` });
    }
    if (b.passExp && b.passExp.slice(0, 10) < e.slice(0, 10)) add('perime', 'bell', 'Passeport bientôt périmé', 'Il expire avant la fin de la location', {
      fr: `je vois que votre passeport expire avant la fin de la location. Vous en avez un nouveau ? Si oui, envoyez-moi une photo.`, en: `I see your passport expires before the end of the rental. Do you have a new one? If so, please send me a photo.`,
      es: `veo que su pasaporte caduca antes del final del alquiler. ¿Tiene uno nuevo? Si es así, envíeme una foto.`, ar: `الباسبور تاعك يخلص قبل نهاية الكراء. عندك واحد جديد؟ إذا كاين، ابعثلي صورة.` });
  }
  if (phase === 'now') {
    const j = gap(e, today);
    if (j <= 2) add('retour', 'key', 'Organiser le retour', j <= 0 ? 'Retour aujourd\'hui' : j === 1 ? 'Retour demain' : 'Retour dans 2 jours', {
      fr: `le retour de la voiture (${car}) est prévu ${day(e, 'fr')} à l'aéroport d'Oran. À quelle heure vous y serez ?`, en: `the ${car} is due back on ${day(e, 'en')} at Oran airport. What time will you be there?`,
      es: `la devolución del coche (${car}) está prevista el ${day(e, 'es')} en el aeropuerto de Orán. ¿A qué hora estará allí?`, ar: `إرجاع السيارة ${car} يوم ${day(e, 'ar')} في مطار وهران. وقتاش تكون تما؟` });
    add('va', 'chat', 'Prendre des nouvelles', `En location, retour ${j <= 0 ? 'aujourd\'hui' : `dans ${j} jour${j > 1 ? 's' : ''}`}`, {
      fr: `tout se passe bien avec la voiture ? S'il y a quoi que ce soit, écrivez-moi directement ici.`, en: `is everything going well with the ${car}? If anything comes up, just write to me here.`,
      es: `¿todo va bien con el coche? Si pasa cualquier cosa, escríbame aquí directamente.`, ar: `كلش مليح مع السيارة ${car}؟ إذا كاين أي حاجة، اكتبلي هنا مباشرة.` });
  }
  if (phase === 'past') {
    const j = -gap(e, today);
    if (j <= 7) add('avis', 'star', 'Merci + demander un avis', j === 0 ? 'Rentré aujourd\'hui' : `Rentré il y a ${j} jour${j > 1 ? 's' : ''}`, {
      fr: `merci pour votre confiance. Si vous avez une minute, votre avis nous aide beaucoup : ${REVIEW}`, en: `thank you for your trust. If you have a minute, your review helps us a lot: ${REVIEW}`,
      es: `gracias por su confianza. Si tiene un minuto, su opinión nos ayuda mucho: ${REVIEW}`, ar: `شكرا على الثقة. إذا عندك دقيقة، رأيك يعاوننا بزاف: ${REVIEW}` });
  }
  if (phase !== 'past' && b.total) add('recap', 'list', 'Récapitulatif de sa location', 'Voiture, dates et montant', {
    fr: `voici le récapitulatif de votre location :\n${car}\nDu ${day(s, 'fr')} au ${day(e, 'fr')}${b.days ? ` (${b.days} jour${b.days > 1 ? 's' : ''})` : ''}\nTotal : ${m(b.total)}${b.rest ? `\nReste à régler à la remise des clés : ${m(b.rest)}` : ''}`,
    en: `here is a summary of your rental:\n${car}\nFrom ${day(s, 'en')} to ${day(e, 'en')}${b.days ? ` (${b.days} day${b.days > 1 ? 's' : ''})` : ''}\nTotal: ${m(b.total)}${b.rest ? `\nLeft to pay when you get the keys: ${m(b.rest)}` : ''}`,
    es: `este es el resumen de su alquiler:\n${car}\nDel ${day(s, 'es')} al ${day(e, 'es')}${b.days ? ` (${b.days} día${b.days > 1 ? 's' : ''})` : ''}\nTotal: ${m(b.total)}${b.rest ? `\nPendiente al recoger las llaves: ${m(b.rest)}` : ''}`,
    ar: `هذا ملخص الكراء تاعك:\n${car}\nمن ${day(s, 'ar')} إلى ${day(e, 'ar')}${b.days ? ` (${b.days} أيام)` : ''}\nالمجموع: ${m(b.total)}${b.rest ? `\nالباقي عند تسليم المفاتيح: ${m(b.rest)}` : ''}` });
  return out;
}
/** Un contrôle simple sur la location : dates et jours facturés qui ne collent pas. */
export function daysCheck(start?: string | null, end?: string | null, nb?: number | null): string {
  if (!start || !end || !nb) return '';
  const d = gap(end, start.slice(0, 10));
  return d > 0 && d !== nb ? `Les dates font ${d} jour${d > 1 ? 's' : ''}, ${nb} ${nb > 1 ? 'sont facturés' : 'est facturé'}.` : '';
}
