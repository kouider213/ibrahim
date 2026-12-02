// 02/12 Kouider (capture Telegram) : « Regarde en vendant 240 snus par semaine avec le prix que je paye c'est quoi mon bénéfice »
// → le raccourci argent a répondu « TES GAINS NOTÉS » (texte figé). « On est trop bloqué, il n'est pas assez open, pas que pour
// l'argent mais pour tout : il doit pouvoir répondre à tout avec toutes les infos qu'il a sur moi, comme ChatGPT / Gemini. »
// Règle : une question qui demande de RÉFLÉCHIR (hypothèse, calcul, projection, conseil, explication, comparaison) ne passe
// jamais par un raccourci à réponse figée → le cerveau répond librement, avec ses vrais chiffres posés à côté de la question.

/** Ses mots à lui (sans les consignes [entre crochets] ajoutées par Siri / l'appel / le code). */
const own = (raw: string) => raw.replace(/\[[^\]]*\]/g, ' ').replace(/^\s*CONFIRM[ÉE] AU T[ÉE]L[ÉE]PHONE\s*:\s*/i, '').replace(/[’‘`´]/g, "'").trim();

const HYPO = /\bsi\s+(?:je|j'|on|tu|il|elle|j)\b|\ben\s+(?:vendant|faisant|gardant|mettant|achetant|louant|travaillant|prenant|passant|augmentant|baissant)\b|\bimagine|\bsuppos|\badmettons|\bsimul|\bprojection|\bpr[ée]vision|\bsc[ée]nario|\bavec le prix que\b|\bau prix (?:que|de)\b|\bà ce rythme\b|\bça ferait\b|\bça donnerait\b|\bje gagnerais\b|\bj'aurais\b|\bje ferais\b|\bon gagnerait\b|\best-ce que (?:ça|c'est) (?:vaut|rentable)|\brentab|\bvaut le coup\b|\bcalcul|\bc'est quoi mon (?:b[ée]n[ée]fice|marge|gain)/i;
const THINK = /\bpourquoi\b|\bexplique|\bconseil|\bcompare|\banalys|\bstrat[ée]gie|\bcomment (?:je |on |faire |augmenter|gagner|am[ée]liorer|r[ée]duire)|\bqu'est-ce que tu (?:penses|en penses|conseilles|ferais)|\btu en penses quoi\b|\bton avis\b|\bmeilleure? (?:fa[çc]on|option|id[ée]e)\b|\bque (?:dois|devrais)-je\b|\bje devrais\b|\bregarde (?:en|si|combien|ce que|comment)\b/i;
const RATE = /\d[\d\s.,]*\s*(?:pi[eè]ces?|snus|€|euros?|clients?|locations?|jours?)?\s*(?:par|\/)\s*(?:semaine|sem|mois|jour|an|année)\b/i;

/** Vrai si la phrase demande une réflexion libre (pas un simple « note ça » ni « combien j'ai gagné hier »). */
export function isOpenQuestion(raw: string): boolean {
  const m = own(raw);
  if (m.length < 12) return false;
  return HYPO.test(m) || THINK.test(m) || (RATE.test(m) && /\?|combien|quoi|quel|regarde|calcul|b[ée]n[ée]f|marge|gagn/i.test(m));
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
    lines.push(`Soldes : compte ${Math.round(o.balances.compte)} €, cash ${Math.round(o.balances.cash)} €${o.balances.aRecuperer ? `, à récupérer chez Houari ${Math.round(o.balances.aRecuperer)} €` : ''} → total ${Math.round(o.balances.total)} €.`);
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
    const r = await (await import('../bi/revenue-intelligence.js')).getRevenueSummary();
    return `FIK (réservations réelles) : CA ce mois ${Math.round(r.month_revenue)} € sur ${r.total_bookings_month} location(s), bénéfice de Kouider ce mois ${Math.round(r.kouider_profit_month)} €, mois dernier CA ${Math.round(r.last_month_revenue)} € / bénéfice ${Math.round(r.last_month_profit)} €, panier moyen ${Math.round(r.avg_booking_value)} €. Les voitures appartiennent à Houari ; la marge FIK = prix client − prix propriétaire par jour.`;
  } catch { return ''; }
}

/** Consigne posée À CÔTÉ de sa question quand elle est ouverte. '' sinon. */
export async function openQuestionHint(raw: string): Promise<string> {
  if (!isOpenQuestion(raw)) return '';
  const m = own(raw);
  const facts = [MONEYISH.test(m) ? await moneyFacts() : '', FIKISH.test(m) ? await fikFacts() : ''].filter(Boolean).join('\n');
  return [
    'QUESTION OUVERTE de Kouider (sur n\'importe quel sujet : argent, FIK, santé, sport, famille, projets, culture…) : réponds comme ChatGPT / Gemini, librement et complètement, avec TOUT ce que tu sais de lui (dossier, mémoire, outils, recherche internet si besoin).',
    "- Fais le calcul ou le raisonnement demandé, étape par étape en 2-4 lignes, avec ses VRAIS chiffres ci-dessous ou tes outils ; pose clairement les hypothèses (ex. « 240 pièces/semaine × marge 3,10 € = … »).",
    '- Donne le résultat net (par semaine, par mois, par an si utile), puis une phrase d\'avis concret. Pas de texte tout fait, pas de « je n\'ai pas accès », pas de liste de ses gains notés s\'il ne la demande pas.',
    '- Si un chiffre manque vraiment, fais l\'hypothèse la plus probable, dis-la, et calcule quand même.',
    facts ? `SES CHIFFRES RÉELS (serveur) :\n${facts}` : '',
  ].filter(Boolean).join('\n');
}
