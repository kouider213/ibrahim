// ACHAT-REVENTE (19/12/2026, Kouider : « boost l'achat-revente au maximum, le plus pro possible »).
// Ce qu'une annonce dit entre les lignes : frais cachés, symptômes, contradictions, arguments pour négocier, points faibles connus,
// Car-Pass collé, note sur 100, offres par paliers, baisses de prix. Calculs purs, sans réseau (testés par flip-pro.test.ts).
// Les paliers et la note sont des RÈGLES à nous, pas des mesures : toujours présentés comme tels.
import type { Fiche, Report } from './flip-cost.js';
import type { Ad, Est } from './flip-core.js';

export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/[ \t\u00a0\u202f]+/g, ' ');
const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
export const r50 = (n: number) => Math.floor(n / 50) * 50;
const clip = (s: string, n = 110) => s.replace(/\s+/g, ' ').trim().slice(0, n);
/** Phrases du texte d'origine, pour citer sans déformer. */
const phrases = (t: string) => t.split(/[!?\n;•✅✔]+|\.(?=\s|$)/).map(x => x.trim()).filter(x => x.length > 3);

export interface Extra { label: string; eur: number; quote: string }
/** « + 200 euros », « supplément obligatoire de 199 € » : à ajouter au prix affiché. Les options (garantie, extension) ne comptent pas. */
export function hiddenFees(text: string): Extra[] {
  const out: Extra[] = [];
  for (const s of phrases(text)) {
    const t = norm(s), m = t.match(/(?:\+|supplement(?: obligatoire)?(?: de)?|toeslag(?: van)?|frais (?:de dossier|administratifs?|de mise en route|obligatoires?)(?: de| :)?|pack livraison(?: de| :)?)\s*(\d{2,3}|1[ .]?\d{3})\s*(?:€|eur)/);
    if (!m || /garantie \+|extension|en option|facultati|optionnel|\bpar mois\b|reprise|moins de/.test(t)) continue;
    const n = Number(m[1]!.replace(/[ .]/g, '')); if (n < 30 || n > 1500 || out.some(x => x.eur === n)) continue;
    out.push({ label: /control|keuring|\bct\b|carpass|car-pass|formulaire rose/.test(t) ? 'Contrôle et papiers facturés par le vendeur' : 'Supplément demandé par le vendeur', eur: n, quote: clip(s) });
  }
  return out.slice(0, 3);
}

const NOT = /\b(?:aucune?s?|sans|jamais|pas (?:de|d)|rien|zero|0|geen|zonder|nooit|niets?)\b/;
/** Une phrase qui parle d'un souci, même flou. Sert de filet : elle empêche un « va la voir » trop rapide. */
export function troubles(text: string): string[] {
  return phrases(text).filter(s => { const t = norm(s).replace(/\bsouci (?:\w+ )?(?:du|de la|de) (?:detail|qualite|transparence|satisfaction|perfection)\b/g, ' ');   // « un souci constant du détail » = une phrase de pub
    return /\b(?:problemes?|soucis?|pannes?|defauts?|defectueu\w*|a revoir|a reparer|a controler|il faut (?:controler|verifier|changer|remplacer)|vibrations?|tremble\w*|claquements?|fumee|cale\b|a-coups?|bricoleu\w*|mecanicien|probleem|problemen|gebrek\w*|mankement\w*|kapot|stuk\b|defect|trilt|trilling\w*|nakijken|te herstellen|knutselaar\w*|(?:temoin|voyant)(?: \w+)? moteur|motorlampje|ne (?:fonctionne|marche|demarre|ferme|s ouvre) (?:pas|plus)|werkt niet)\b/.test(t) && !NOT.test(t) && !/mecanicien (?:a|depuis|agree)|controle[e]? (?:par|chez)|verifiee? par/.test(t); }).map(s => clip(s)).slice(0, 3);
}

const MAKES = ['toyota', 'volkswagen', 'renault', 'dacia', 'peugeot', 'hyundai', 'kia', 'ford', 'opel', 'citroen', 'suzuki', 'nissan', 'fiat', 'seat', 'skoda', 'honda', 'mazda', 'daihatsu', 'chevrolet', 'mitsubishi', 'volvo', 'bmw', 'audi', 'mercedes', 'smart', 'mini', 'lancia', 'subaru'];
const numOf = (s: string) => Number(s.replace(/[^\d]/g, ''));
/** Le texte et la fiche ne disent pas la même chose : année, prix, kilomètres, modèle. */
export function contradictions(a: Pick<Ad, 'model' | 'title' | 'price' | 'year' | 'km'>, text: string): string[] {
  const t = norm(`${a.title} \n ${text}`), out: string[] = [];
  const years = [...t.matchAll(/(?:annee|bouwjaar|mise en circulation|immatriculee? (?:en|le))\D{0,14}(?:\d{1,2}[/-])?(?:\d{1,2}[/-])?((?:19|20)\d{2})\b/g)].map(m => Number(m[1])), head = norm(`${a.title} ${text.slice(0, 60)}`).match(/\b(?:19[89]|20[0-3])\d\b/g)?.map(Number) ?? [];
  const bad = a.year ? [...years, ...head].find(y => Math.abs(y - a.year!) >= 2 && y <= new Date().getFullYear()) : undefined;
  if (bad) out.push(`Le texte parle de ${bad}, la fiche de ${a.year} : demande la date sur le certificat`);
  const p = [...t.matchAll(/(?:prix(?: de vente)?|prijs|vraagprijs)\s*[:=]?\s*(\d{1,2}[ .]?\d{3}|\d{3})\s*(?:€|eur)/g)].map(m => numOf(m[1]!)).find(n => n > a.price * 1.05);
  if (p && a.price) out.push(`Le texte demande ${eur(p)}, la fiche ${eur(a.price)} : fais confirmer le prix`);
  const k = t.match(/(?:kilometrage|totalisant|affichant|compteur|km-?stand|kilometerstand)\D{0,22}(\d{2,3}[ .]?\d{3})\b/); const kk = k ? numOf(k[1]!) : null;
  if (kk && a.km && Math.abs(kk - a.km) > Math.max(5000, a.km * 0.08)) out.push(`Le texte dit ${kk.toLocaleString('fr-FR').replace(/\s/g, ' ')} km, la fiche ${a.km.toLocaleString('fr-FR').replace(/\s/g, ' ')} km : vérifie le Car-Pass`);
  const own = norm(a.model).split(' ')[0]!, other = /daih\w{3,}|charade/.test(norm(`${a.title} ${text.slice(0, 80)}`)) && own !== 'daihatsu' ? 'daihatsu' : MAKES.find(m => m !== own && !(own === 'volkswagen' && ['seat', 'skoda', 'audi'].includes(m)) && new RegExp(`\\b${m}\\b`).test(norm(a.title)));
  if (other) out.push(`L'annonce cite aussi une ${other[0]!.toUpperCase()}${other.slice(1)} : vérifie que c'est la bonne voiture`);
  if (/lichte? ?vracht|utilitaire leger|2 places assises|\bmarchandises\b/.test(t)) out.push('Version utilitaire : elle intéresse moins d\'acheteurs et se compare à d\'autres utilitaires');
  return out;
}

/** Voiture à l'étranger ou immatriculée ailleurs : papiers et frais en plus. null = belge. */
export function foreign(f?: Pick<Fiche, 'pays' | 'text'>): string | null {
  const t = norm(f?.text ?? ''), n: Record<string, string> = { NL: 'aux Pays-Bas', FR: 'en France', DE: 'en Allemagne', LU: 'au Luxembourg', IT: 'en Italie', ES: 'en Espagne' };
  if (f?.pays && f.pays !== 'BE') return n[f.pays] ?? 'à l\'étranger';
  const m = t.match(/(?:immatriculee?|plaques?|papiers|carte grise|kenteken)\s+(?:est |etait )?(?:encore )?(?:en |aux |au )?(france|francaises?|allemagne|allemandes?|pays-bas|neerlandais\w*|luxembourg\w*|italie|italiens?)/);
  return m ? (/franc/.test(m[1]!) ? n['FR']! : /allem/.test(m[1]!) ? n['DE']! : /pays|neer/.test(m[1]!) ? n['NL']! : /lux/.test(m[1]!) ? n['LU']! : n['IT']!) : /nederlands kenteken/.test(t) ? n['NL']! : null;
}

/** Signes classiques d'arnaque, écrits dans l'annonce. */
export function scamSigns(text: string): string[] {
  const t = norm(text), out: string[] = [], add = (r: RegExp, l: string) => { if (r.test(t)) out.push(l); };
  add(/western union|moneygram|mandat cash|paysafe|transcash/, 'Paiement par mandat ou carte prépayée : arnaque classique, n\'y va pas');
  add(/(?:je suis|actuellement|we zijn|ik ben) (?:a l etranger|en mission|in het buitenland)/, 'Vendeur « à l\'étranger » : ne paie rien sans avoir vu la voiture');
  add(/(?:acompte|voorschot)[^.]{0,30}(?:avant|reserver|reservation|obligatoire|vooraf)/, 'Demande un acompte : jamais avant d\'avoir vu la voiture et les papiers');
  add(/(?:livraison|envoi|transporteur)[^.]{0,25}(?:apres|des) (?:paiement|virement)/, 'Livraison après paiement : arnaque classique');
  return out;
}

export interface Plus { pour: string[]; arg: string[] }
/** Arguments pour la revendre, écrits dans l'annonce ou la fiche, sans IA. */
export function strengths(a: Pick<Ad, 'km' | 'year' | 'fuel'>, f?: Fiche): string[] {
  const t = norm(f?.text ?? ''), out: string[] = [], add = (ok: unknown, l: string) => { if (ok) out.push(l); };
  add(f?.owners === 1 || /(?:1er|premier|1ere|premiere|eerste|1ste) (?:proprietaire|main|eigenaar)/.test(t), 'Premier propriétaire');
  add(f?.carnet || /carnet (?:d )?entretien|onderhoudsboek/.test(t), 'Carnet d\'entretien');
  add(f?.courroie || /(?:distribution|distributie)[^.\n]{0,30}(?:fait|faite|neuve|remplace\w*|change\w*|vervangen|nieuw)/.test(t), 'Distribution déjà faite');
  add(/(?:controle technique|\bct\b|keuring)[^.\n]{0,20}(?:ok|vierge|effectue|valide|en ordre|in orde)|gekeurd voor verkoop/.test(t), 'Contrôle technique annoncé en ordre');
  add(/(?:2|deux|twee|double)\s*(?:x )?(?:cles?|sleutels)/.test(t), '2 clés');
  add(/pneus? (?:neufs?|recents?)|nieuwe banden/.test(t), 'Pneus neufs');
  add(/clim(?:atisation)?\b|airco/.test(t) || f?.equip?.some(x => /clim|airco|air condition/i.test(x)), 'Climatisation');
  add(a.km && a.km < 100_000, 'Moins de 100 000 km'); add(/auto/i.test(f?.boite ?? ''), 'Boîte automatique'); add(/hybr/i.test(a.fuel), 'Hybride');
  return [...new Set(out)].slice(0, 7);
}

/** Ce qui aide à faire baisser le prix, avec la raison. */
export function leverage(a: Pick<Ad, 'price'> & { was?: number }, f?: Fiche, r?: Report): string[] {
  const t = norm(f?.text ?? ''), out: string[] = [], on = f?.since ? Math.floor((Date.now() - Date.parse(f.since)) / 86_400_000) : 0;
  if (r?.repairs.length) out.push(`à réparer : ${r.repairs.slice(0, 3).map(x => x.label.toLowerCase()).join(', ')}`);
  if (on >= 21) out.push(`en vente depuis ${on} jours`);
  if (a.was && a.was > a.price) out.push(`prix déjà baissé de ${eur(a.was - a.price)}`);
  if (f?.offre && f.offre < a.price) out.push(`meilleure offre reçue sur le site : ${eur(f.offre)}`);
  if (/urgent|rapidement|snel weg|dringend|demenage|verhui|double emploi|cause (?:achat|depart)|plus utilisee/.test(t)) out.push('le vendeur est pressé');
  if (/a debattre|a discuter|negociable|bespreekbaar|faire offre|bieden|offre serieuse/.test(t)) out.push('le vendeur accepte de discuter');
  const fees = hiddenFees(f?.text ?? ''); if (fees.length) out.push(`${eur(fees.reduce((s, x) => s + x.eur, 0))} de frais ajoutés au prix affiché`);
  return out.slice(0, 5);
}
export interface Palier { label: string; eur: number; dire: string }
/** Trois offres qui montent, jamais au-dessus du maximum. Vide si le prix demandé est déjà sous la première offre. */
export function offers(price: number, max: number, args: string[]): Palier[] {
  if (!(price > 0) || max <= 0) return [];
  const top = Math.min(r50(max), price), soft = args.length >= 3 ? 0.85 : args.length ? 0.89 : 0.92, first = Math.min(r50(price * soft), r50(top * 0.93)), mid = r50((first + top) / 2);
  const why = args.length ? `${args[0]![0]!.toUpperCase()}${args[0]!.slice(1)}${args[1] ? `, et ${args[1]}` : ''}.` : 'Paiement tout de suite, et tu viens la chercher.';
  return [{ label: 'Première offre', eur: first, dire: why }, ...(mid > first && mid < top ? [{ label: 'Deuxième offre', eur: mid, dire: 'Seulement s\'il refuse et après l\'essai.' }] : []), { label: 'Dernière offre', eur: top, dire: top < price ? 'Au-dessus, tu pars.' : 'Le prix demandé reste bon pour toi.' }];
}

type Weak = [model: RegExp, from: number, to: number, fuel: 'b' | 'd' | '', say: string];
/** Points faibles connus de ces moteurs. Il faut vérifier le moteur exact : toujours écrit « si ». */
const WEAK: Weak[] = [
  [/^(?:volkswagen|seat|skoda)/, 2007, 2014, 'b', 'Si c\'est un 1.2 ou 1.4 TSI : écoute la chaîne au démarrage à froid (bruit de ferraille = chaîne à changer)'],
  [/^ford fiesta/, 2012, 2019, 'b', 'Si c\'est le 1.0 EcoBoost : courroie dans l\'huile, demande la preuve du remplacement et des vidanges'],
  [/^(?:renault|dacia|nissan)/, 2012, 2017, 'b', 'Si c\'est le 1.2 TCe ou DIG-T : moteur connu pour consommer de l\'huile, regarde le niveau'],
  [/^(?:peugeot|citroen)/, 2006, 2013, 'b', 'Si c\'est un 1.4 ou 1.6 VTi / THP : chaîne de distribution et consommation d\'huile à vérifier'],
  [/^opel corsa/, 2006, 2014, 'b', 'Écoute la chaîne de distribution au démarrage à froid (1.2 et 1.4)'],
  [/^(?:toyota aygo|citroen c1|peugeot 107)/, 2005, 2014, 'b', 'Embrayage et pompe à eau à vérifier, et humidité sous le tapis du coffre'],
  [/^toyota yaris/, 2005, 2014, '', 'Si la boîte est robotisée (MMT) : essaie-la longtemps, à froid et en côte'],
  [/^fiat panda/, 2011, 2020, 'b', 'Si c\'est le 0.9 TwinAir : niveau d\'huile et historique des vidanges'],
  [/^honda jazz/, 2002, 2020, '', 'Si la boîte est automatique CVT : demande la preuve du changement d\'huile de boîte'],
  [/^renault clio/, 2005, 2012, 'd', 'Si c\'est un 1.5 dCi : demande les vidanges, les coussinets s\'usent sans entretien'],
  [/^nissan micra/, 2003, 2010, 'b', 'Écoute la chaîne de distribution au démarrage à froid'],
];
export function weakPoints(a: Pick<Ad, 'model' | 'year' | 'km' | 'fuel' | 'title'>, f?: Fiche): string[] {
  const m = norm(a.model), y = a.year ?? 0, fu = /dies/i.test(a.fuel) ? 'd' : /ess|benz|petrol/i.test(a.fuel) ? 'b' : '', out = WEAK.filter(w => w[0].test(m) && y >= w[1] && y <= w[2] && (!w[3] || w[3] === fu)).map(w => w[4]);
  if (/auto/i.test(f?.boite ?? '') && /^(?:volkswagen|seat|skoda)/.test(m)) out.push('Boîte automatique DSG : à-coups en manœuvre = grosse réparation');
  if (fu === 'd' && (a.km ?? 0) > 120_000) out.push('Diesel : filtre à particules et injecteurs, surtout si elle n\'a roulé qu\'en ville');
  if ((a.km ?? 0) > 110_000 && !f?.courroie) out.push('Courroie de distribution : demande la date et la facture (ou « moteur à chaîne »)');
  if (y && new Date().getFullYear() - y >= 8) out.push('Pneus : regarde la date sur le flanc, plus de 6 ans = à changer');
  return out.slice(0, 4);
}

export interface Scen { jours: number; prix: number; gain: number }
export interface Pro { score: number; confiance: 'solide' | 'moyenne' | 'fragile'; pourquoi: string[]; cash: number; zero: number; rendement: number; parJour: number; scen: Scen[]; offres: Palier[]; args: string[]; faibles: string[]; net: number | null; maps?: string }
/** frais(jours) = les frais si elle met ce temps-là à se vendre. */
export function proView(a: Ad & { was?: number }, e: Est | null, o: { minProfit: number; impot: number; fiche?: Fiche; rep?: Report; flags: string[]; care: string[]; checked: boolean; frais: (j: number) => number }): Pro | null {
  if (!e) return null;
  const f = o.fiche, r = o.rep, cash = a.price + e.frais + e.rep.mid, why: string[] = [], spread = e.resale > 0 ? (e.haut - e.bas) / e.resale : 1;
  let c = 0; if (e.n >= 20) c += 2; else if (e.n >= 10) c += 1; else why.push(`seulement ${e.n} voitures semblables`);
  if (spread < 0.35) c += 1; else why.push('prix très différents d\'une annonce à l\'autre');
  if (a.km) c += 1; else why.push('kilométrage inconnu');
  if (o.checked) c += 1; else why.push('annonce pas encore lue');
  if ((f?.text ?? '').length > 120) c += 1; else if (o.checked) why.push('le vendeur en dit peu');
  const confiance = c >= 5 ? 'solide' : c >= 3 ? 'moyenne' : 'fragile', roi = cash > 0 ? e.profit / cash : 0;
  let s = 40 * Math.min(1, Math.max(0, e.profit / Math.max(1, o.minProfit * 2))) + 15 * Math.min(1, Math.max(0, roi / 0.4)) + c * 2.5 + 10 * Math.min(1, Math.max(0, (45 - e.delai.jours) / 25));
  s += (a.carpass ? 6 : 0) + (f?.carnet ? 4 : 0) + (r?.by === 'ia' ? 4 : 0) + (e.pire > 0 ? 6 : 0) - o.care.length * 4 - (r?.repairs.length ?? 0) * 5;
  if (o.flags.length || r?.repairs.some(x => x.grave) || f?.reserve) s = Math.min(s, 15);
  const args = leverage(a, f, r), P: Array<[number, number]> = [[15, e.rapide], [30, e.resale], [60, r50(e.resale * 0.95)], [90, r50(e.resale * 0.9)]], net = o.impot > 0 && e.profit > 0 ? Math.round(e.profit * (1 - o.impot / 100)) : null;
  return { score: Math.round(Math.min(100, Math.max(0, s))), confiance, pourquoi: why, cash, zero: Math.max(0, r50(e.resale - e.frais - e.rep.mid)), rendement: Math.round(roi * 100), parJour: Math.round(e.profit / Math.max(1, e.delai.jours)),
    scen: P.map(([jours, prix]) => ({ jours, prix, gain: Math.round(prix - a.price - o.frais(jours) - e.rep.mid) })), offres: offers(a.price, e.max, args), args, faibles: weakPoints(a, f), net,
    ...(f?.lat != null && f.lon != null ? { maps: `https://www.google.com/maps/dir/?api=1&destination=${f.lat.toFixed(3)},${f.lon.toFixed(3)}` } : {}) };
}

/** Baisses de prix conseillées quand elle ne part pas. Plancher = coût réel : on ne descend pas dessous sans le dire. */
export function priceSteps(prix: number, rapide: number | undefined, cout: number): Array<{ jour: number; prix: number; perte: boolean }> {
  const low = Math.min(rapide ?? prix * 0.9, prix * 0.95), l: Array<[number, number]> = [[10, prix * 0.97], [20, prix * 0.94], [35, low]];
  return l.map(([jour, p]) => ({ jour, prix: r50(p), perte: r50(p) < cout }));
}

// ── Car-Pass collé par lui (le site du Car-Pass interdit la lecture automatique) ──
export interface CarPass { ok: boolean; titre: string; lignes: string[]; alertes: string[]; dernier: number; parAn: number | null; n: number; at: string }
export function readCarPass(raw: string, ad: { km?: number | null; year?: number | null } = {}, now = Date.now()): CarPass | null {
  const t = raw.replace(/[\u00a0\u202f]/g, ' '), l = new Map<string, { km: number; at: number }>();
  for (const m of t.matchAll(/(\d{1,3}(?:[ .]\d{3})+|\d{1,6})(?:\s*km)?\s*,?\s*(?:Dat(?:e|um)\s*:?\s*)?(\d{2})[/.-](\d{2})[/.-](\d{4})/gi)) { const km = numOf(m[1]!), at = Date.UTC(Number(m[4]), Number(m[3]) - 1, Number(m[2])); if (at <= now + 86_400_000 && km < 900_000) l.set(`${km}|${at}`, { km, at }); }
  const s = [...l.values()].sort((a, b) => a.at - b.at || a.km - b.km); if (s.length < 2) return null;
  const f = (n: number) => `${n.toLocaleString('fr-FR').replace(/\s/g, ' ')} km`, d = (x: number) => new Date(x).toLocaleDateString('fr-FR', { timeZone: 'UTC' }), al: string[] = [], li: string[] = [], last = s[s.length - 1]!, first = s[0]!;
  for (let i = 1; i < s.length; i++) { const a = s[i - 1]!, b = s[i]!;
    if (b.km < a.km - 500) al.push(`Compteur reculé : ${f(a.km)} le ${d(a.at)}, puis ${f(b.km)} le ${d(b.at)}`);
    else if (b.at - a.at > 730 * 86_400_000) al.push(`Aucun relevé entre le ${d(a.at)} et le ${d(b.at)} : demande pourquoi`); }
  if (ad.km && ad.km < last.km - 1500) al.push(`L'annonce dit ${f(ad.km)}, le Car-Pass ${f(last.km)} : l'annonce est fausse`);
  if (now - last.at > 400 * 86_400_000) al.push(`Dernier relevé le ${d(last.at)} : demande un Car-Pass récent`);
  const n = norm(t);
  if (/controle apres accident necessaire\s*:?\s*oui|keuring na ongeval[^\n]{0,20}\bja\b/.test(n)) al.push('Contrôle après accident demandé : grosse réparation passée');
  if (/rappels? a effectuer\s*:?\s*oui|terugroep\w*[^\n]{0,20}\bja\b/.test(n)) al.push('Rappel du constructeur à faire (gratuit en garage de la marque)');
  if (/importe d.?occasion|tweedehands (?:in|ge)\w*voerd/.test(n)) li.push('Importée d\'occasion : les kilomètres d\'avant l\'import ne sont pas garantis');
  const years = (last.at - first.at) / (365.25 * 86_400_000), per = years >= 0.5 ? Math.round((last.km - first.km) / years / 100) * 100 : null;
  li.unshift(`${s.length} relevés, de ${f(first.km)} (${d(first.at)}) à ${f(last.km)} (${d(last.at)})`); if (per != null && per > 0) li.push(`Environ ${f(per)} par an`);
  const bad = al.some(x => /recul|fausse|accident/.test(x)); return { ok: !al.length, titre: bad ? 'N\'achète pas sans explication' : al.length ? 'À éclaircir avec le vendeur' : 'Kilomètres cohérents', lignes: li, alertes: al.slice(0, 6), dernier: last.km, parAn: per, n: s.length, at: new Date(now).toISOString() };
}
