// 02/12 Kouider (capture Telegram) : « Regarde en vendant 240 snus par semaine avec le prix que je paye c'est quoi mon bénéfice »
// → le raccourci argent a répondu « TES GAINS NOTÉS » (texte figé). « On est trop bloqué, il n'est pas assez open, pas que pour
// l'argent mais pour tout : il doit pouvoir répondre à tout avec toutes les infos qu'il a sur moi, comme ChatGPT / Gemini. »
// Règle : une question qui demande de RÉFLÉCHIR (hypothèse, calcul, projection, conseil, explication, comparaison) ne passe
// jamais par un raccourci à réponse figée → le cerveau répond librement, avec ses vrais chiffres posés à côté de la question.

import { stripCtx } from './strip-ctx.js';

/** Ses mots à lui (sans les consignes [entre crochets] ajoutées par Siri / l'appel / le code). */
const own = (raw: string) => stripCtx(raw).replace(/\[[^\]]*\]/g, ' ').replace(/^\s*CONFIRM[ÉE] AU T[ÉE]L[ÉE]PHONE\s*:\s*/i, '').replace(/[’‘`´]/g, "'").trim();

const HYPO = /\bsi\s+(?:je|j'|on|tu|il|elle|j)\b|\ben\s+(?:vendant|faisant|gardant|mettant|achetant|louant|travaillant|prenant|passant|augmentant|baissant)\b|\bimagine|\bsuppos|\badmettons|\bsimul|\bprojection|\bpr[ée]vision|\bsc[ée]nario|\bavec le prix que\b|\bau prix (?:que|de)\b|\bà ce rythme\b|\bça ferait\b|\bça donnerait\b|\bje gagnerais\b|\bj'aurais\b|\bje ferais\b|\bon gagnerait\b|\best-ce que (?:ça|c'est) (?:vaut|rentable)|\brentab|\bvaut le coup\b|\bcalcul|\bc'est quoi mon (?:b[ée]n[ée]fice|marge|gain)/i;
const THINK = /\bpourquoi\b|\bexplique|\bconseil|\bcompare|\banalys|\bstrat[ée]gie|\bcomment (?:je |on |faire |augmenter|gagner|am[ée]liorer|r[ée]duire)|\bqu'est-ce que tu (?:penses|en penses|conseilles|ferais)|\btu en penses quoi\b|\bton avis\b|\bmeilleure? (?:fa[çc]on|option|id[ée]e)\b|\bque (?:dois|devrais)-je\b|\bje devrais\b|\bregarde (?:en|si|combien|ce que|comment)\b/i;
const RATE = /\d[\d\s.,]*\s*(?:pi[eè]ces?|snus|€|euros?|clients?|locations?|jours?)?\s*(?:par|\/)\s*(?:semaine|sem|mois|jour|an|année)\b/i;

/** 04/12 + 13/12 : « je veux devenir riche / avoir plusieurs millions » → réponse santé ou inventée. */
const RICH = /\b(?:devenir|[êe]tre|finir) (?:tr[èe]s )?(?:riche|millionnaire|milliardaire)|\b(?:plusieurs|des|un|\d+) millions?\b.{0,30}(?:€|euros?|avoir|gagner)?|\bgagner (?:plus|beaucoup|vite)\b/i;
export const isRichQuestion = (raw: string): boolean => { const m = own(raw); return m.length < 200 && RICH.test(m) && !/client|r[ée]serv|prix d|co[ûu]te|\bda\b|dinars?|maison|terrain|appart/i.test(m); };

/** Vrai si la phrase demande une réflexion libre (pas un simple « note ça » ni « combien j'ai gagné hier »). */
export function isOpenQuestion(raw: string): boolean {
  const m = own(raw);
  if (m.length < 12) return false;
  return isRichQuestion(raw) || HYPO.test(m) || THINK.test(m) || (RATE.test(m) && /\?|combien|quoi|quel|regarde|calcul|b[ée]n[ée]f|marge|gagn/i.test(m));
}

const MONEYISH = /snus|pi[eè]ces?|argent|cash|b[ée]n[ée]f|marge|gagn|vend|prix|co[ûu]t|€|euros?|rentab|[ée]pargn|d[ée]part|maison|voiture|stock|commande|fournisseur/i;

/** Ses vrais chiffres d'argent (sans rien écrire dans le code : tout vient du serveur) pour que le cerveau calcule juste. */
async function moneyFacts(): Promise<string> {
  const lines: string[] = [];
  try {
    const o = await (await import('./mon-argent.js')).monArgentOverview();
    const s = o.snus;
    lines.push(`Snus (à la pièce) : prix de vente moyen ${s.avgUnit != null ? `${s.avgUnit.toFixed(2)} €` : 'inconnu'} (tarifs : 6 € la pièce, lot dès 10 à 5 €), coût réel ${s.costPiece != null ? `${s.costPiece.toFixed(2)} €` : 'inconnu'} la pièce (factures fournisseur, livraison + taxes compris), marge ${s.marginPiece != null ? `${s.marginPiece.toFixed(2)} €` : 'inconnue'} par pièce ; rythme actuel ≈ ${Math.round(s.perDay)} pièces/jour ; ce mois ${s.month} pièces = ${Math.round(s.monthEur)} €.`);
    lines.push(`Gains notés (hors salaire) : aujourd'hui ${Math.round(o.today.total)} €, cette semaine ${Math.round(o.week.total)} €, ce mois ${Math.round(o.month.total)} € (rythme fin de mois ≈ ${Math.round(o.month.pace)} €, mois dernier ${Math.round(o.month.prev)} €).`);
    lines.push(`Soldes : compte ${Math.round(o.balances.compte)} €, cash ${Math.round(o.balances.cash)} €${o.balances.aRecuperer ? `, à récupérer chez Houari ${Math.round(o.balances.aRecuperer)} €` : ''} → total ${Math.round(o.balances.total)} €. Cet argent est son épargne : ne propose jamais de la dépenser ni de la réinvestir.`);
    if (o.extras?.expenses?.total) lines.push(`Dépenses notées ce mois : ${Math.round(o.extras.expenses.total)} €.`);
  } catch { /* pas de données : le cerveau utilise ses outils */ }
  try {
    const st = await (await import('./stock-produits.js')).stockOverview();
    const act = st.products.filter(p => p.active);
    if (act.length) lines.push(`Stock par modèle : ${act.map(p => `${p.label} ${p.stock ?? '?'} pcs (coût réel ${p.realCost.toFixed(2)} €, marge ${p.marginPiece.toFixed(2)} €/pc)`).join(' ; ')}.`);
  } catch { /* ignore */ }
  return lines.join('\n');
}

const FIKISH = /\bfik\b|locations?|lou(?:er|e|é)|voitures?|clients?|r[ée]serv|chiffre d.affaires|\bca\b|houari|flotte|saison|tarif/i;
/** Chiffres FIK réels (réservations du serveur) pour une hypothèse sur l'agence. */
async function fikFacts(): Promise<string> {
  try {
    // 27/12 : « relance FIK, il est à l'arrêt » alors que c'est voulu
    if (await (await import('./rentals-quiet.js')).rentalsQuiet()) return 'FIK : aucune location en ce moment et C\'EST SON CHOIX. Interdit de proposer de relancer FIK, les locations ou les réservations maintenant, et de dire que FIK est « à l\'arrêt » : ne cite pas FIK dans les étapes ni les calculs.';
    return await fikNumbers();
  } catch { return ''; }
}
async function fikNumbers(): Promise<string> {
  try {
    const r = await (await import('../bi/revenue-intelligence.js')).getRevenueSummary();
    return `FIK (réservations réelles) : CA ce mois ${Math.round(r.month_revenue)} € sur ${r.total_bookings_month} location(s), bénéfice de Kouider ce mois ${Math.round(r.kouider_profit_month)} €, mois dernier CA ${Math.round(r.last_month_revenue)} € / bénéfice ${Math.round(r.last_month_profit)} €, panier moyen ${Math.round(r.avg_booking_value)} €. Les voitures appartiennent à Houari ; la marge FIK = prix client − prix propriétaire par jour.`;
  } catch { return ''; }
}

/** 16/12 : « marge FIK moyenne ≈ 25 €/jour » inventée (vraie marge = prix client − prix propriétaire, quelques euros par jour). */
async function marginFact(): Promise<string> {
  try {
    const { supabase } = await import('./supabase.js');
    const { data } = await supabase.from('cars').select('name, base_price, resale_price').eq('available', true);
    const m = ((data ?? []) as Array<{ name: string; base_price: number | null; resale_price: number | null }>).filter(c => c.base_price && c.resale_price).map(c => c.resale_price! - c.base_price!).filter(x => x > 0).sort((a, b) => a - b);
    return m.length ? `VRAIE MARGE FIK PAR JOUR de location : de ${m[0]} à ${m[m.length - 1]} € selon la voiture (médiane ${m[Math.floor(m.length / 2)]} €). N'utilise JAMAIS une autre marge. Les voitures appartiennent à des propriétaires partenaires, pas à lui.` : '';
  } catch { return ''; }
}

/** 16/12 (bouton « point complet » de la fiche client) : « dis-lui qu'une voiture l'attend », « offre Liberté »… */
const CLIENT_POINT = /\b(?:point|bilan|r[ée]sum[ée]|fiche)\b.{0,20}\b(?:sur|de|du) (?:le |la |mon |ma )?client/i;
export const clientPointHint = (raw: string): string => CLIENT_POINT.test(own(raw))
  ? 'POINT CLIENT : seulement des faits trouvés par tes outils (locations, montants, dates, messages) ; ce qui n\'est pas trouvé = « pas noté ». Conseils : ne lui fais JAMAIS écrire au client qu\'une voiture est libre, « l\'attend » ou est réservée (Kouider doit vérifier à chaque fois : « donnez-moi vos dates, on vérifie et on revient vers vous ») ; aucune remise ni avantage qui n\'existe pas déjà ; n\'emploie pas le mot « Liberté » (nom d\'un programme privé).' : '';

/** Consigne posée À CÔTÉ de sa question quand elle est ouverte. '' sinon. */
export async function openQuestionHint(raw: string): Promise<string> {
  if (!isOpenQuestion(raw)) return '';
  const m = own(raw);
  const rich = isRichQuestion(raw);
  const facts = [rich || MONEYISH.test(m) ? await moneyFacts() : '', rich || FIKISH.test(m) ? await fikFacts() : '', rich || MONEYISH.test(m) || FIKISH.test(m) ? await marginFact() : ''].filter(Boolean).join('\n');
  return [
    'QUESTION OUVERTE de Kouider (sur n\'importe quel sujet : argent, FIK, santé, sport, famille, projets, culture…) : réponds comme ChatGPT / Gemini, librement et complètement, avec TOUT ce que tu sais de lui (dossier, mémoire, outils, recherche internet si besoin).',
    "- Fais le calcul ou le raisonnement demandé, étape par étape en 2-4 lignes, avec ses VRAIS chiffres ci-dessous ou tes outils ; pose clairement les hypothèses (ex. « 240 pièces/semaine × marge 3,10 € = … »).",
    '- Donne le résultat net (par semaine, par mois, par an si utile), puis une phrase d\'avis concret. Pas de texte tout fait, pas de « je n\'ai pas accès », pas de liste de ses gains notés s\'il ne la demande pas.',
    '- Si un chiffre manque vraiment, fais l\'hypothèse la plus probable, dis-la, et calcule quand même.',
    rich ? '- IL VEUT DEVENIR RICHE : parle UNIQUEMENT d\'argent (aucun complément, aucune prise de sang, aucun sommeil). 1) Vérité en une phrase : pas de raccourci magique. 2) Où il en est avec ses chiffres réels ci-dessous. 3) Le levier n°1 chez lui aujourd\'hui et ce qu\'il rapporterait par mois (calcul montré). 4) Les 3 prochaines étapes de SON plan déjà décidé (dossier). 5) UNE action à faire aujourd\'hui en 20 min. Son épargne ne se touche pas ; aucun crédit, pari, crypto ou trading conseillé.' : '',
    facts ? `SES CHIFFRES RÉELS (serveur) :\n${facts}` : '',
  ].filter(Boolean).join('\n');
}
