// ACHAT-REVENTE AUTO (18/12/2026) — calculs purs, sans réseau ni base (testés par src/tests/flip.test.ts).
// Règle : un bénéfice affiché = prix de revente PRUDENT (annonces comparables réelles, moins la négociation) − prix demandé − frais.
// Moins de 8 annonces du modèle, ou moins de 4 semblables = pas d'estimation, jamais un chiffre inventé.

import { contradictions, foreign, scamSigns, troubles, type CarPass } from './flip-signals.js';
import { marketPrice } from './flip-market.js';
import { costLines, lezBanned, tvaMarge, saleDelay, sumCosts, sumRepairs, type Cost, type Delay, type Fiche, type Repair, type Verdict } from './flip-cost.js';

export type Site = 'autoscout24' | '2ememain';
export interface Ad {
  id: string; site: Site; url: string; model: string; title: string; price: number; year: number | null; km: number | null;
  fuel: string; city: string; priv: boolean; img?: string; start?: boolean;   // start = « offre à partir de » : prix de départ, pas le vrai prix
  text?: string; carpass?: string; boite?: string; opts?: string[]; caisse?: string; jour?: string; avis?: number; pro?: boolean;   // pro = garage (absent : pas dit)
}
export interface Comp { p: number; y: number; km: number | null; f: string; priv: boolean; id: string; b?: 'a' | 'm'; u?: string }   // b = boîte automatique ou manuelle
/** resale = prix de vente prudent (ce qu'il peut vraiment toucher). profit = bénéfice FINAL : tous les frais et les réparations enlevés, avant impôts. */
export interface Est { resale: number; n: number; sure: boolean; frais: number; profit: number; max: number; affiche: number; rapide: number; bas: number; haut: number; couts: Cost[]; rep: { min: number; max: number; mid: number }; delai: Delay; pire: number; median?: number; client?: number; marche?: number | null;
  marge?: { lo: number; hi: number }; err?: number; garage?: number; moins?: number; tva?: number; net?: number; ref?: Array<{ p: number; y: number; km: number | null; priv: boolean; u?: string }> }   // marge = bénéfice si le prix du marché est plus bas / plus haut de err % ; moins = % des semblables plus chères ; tva, net = s'il est inscrit comme vendeur ; ref = les voitures comparées ; client = prix que SON client paie (alors resale = ce prix) ; marche = ce qu'elle vaudrait sans lui
export interface FlipCfg { budget: number; kmMax: number; yearMin: number; frais: number; minProfit: number; alerts: boolean; models: string[]; garde: 'rue' | 'prive'; assurance: number;
  essence: boolean; particulier: boolean; auto: boolean; lez: boolean; distMax: number; impot: number; vite: boolean; notif: 'belles' | 'tout' | 'groupe'; inscrit: boolean }   // 19/12 : filtres (distMax 0 = partout), impôt en % (0 = pas compté), vite = alerte immédiate pour une affaire rare
export const DEFAULT_CFG: FlipCfg = {
  budget: 4000, kmMax: 180_000, yearMin: 2008, frais: 150, minProfit: 450, alerts: true, garde: 'rue', assurance: 45, essence: false, particulier: false, auto: false, lez: false, distMax: 0, impot: 0, vite: false, notif: 'belles', inscrit: false,   // frais = réserve pour imprévus ; assurance = € par mois
  models: ['Toyota Yaris', 'Toyota Aygo', 'Volkswagen Polo', 'Renault Clio', 'Dacia Sandero', 'Peugeot 207', 'Peugeot 208', 'Hyundai i10', 'Kia Picanto', 'Ford Fiesta', 'Opel Corsa', 'Citroen C3', 'Suzuki Swift', 'Nissan Micra', 'Fiat Panda', 'Seat Ibiza', 'Skoda Fabia', 'Honda Jazz'],
};

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const median = (l: number[]): number => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : 0; };
const r50 = (n: number) => Math.floor(n / 50) * 50;

/** Défauts écrits dans l'annonce (français + néerlandais). Les phrases rassurantes (« jamais accidentée ») sont retirées avant. */
export function redFlags(raw: string): string[] {
  const t = norm(raw).replace(/[’']/g, ' ').replace(/\s+/g, ' ')
    .replace(/\b(?:ici|immatricul\w+|belgique|belgie|keuring|controle)\b[^.!]{0,25}\b(?:ou?|of|en|et)\b[^.!]{0,8}export\w*/g, ' ')   // « immatriculable ici ou pour export » = les deux sont possibles
    .replace(/\b(?:jamais|non|pas|aucun|sans|geen|zonder|nooit|niet)\s+(?:ete\s+|d\s*|eu\s+d\s*|de\s+)?(?:accident\w*|schade\w*|ongeval\w*|choc\w*|panne\w*|defaut\w*|defect\w*|probleme\w*)/g, ' ');
  const out: string[] = [];
  const add = (r: RegExp, l: string) => { if (r.test(t) && !out.includes(l)) out.push(l); };
  add(/(?:moteur|motor|boite|versnellingsbak|embrayage|koppeling|turbo|injecteur\w*)(?: de vitesses?)?(?: \w+){0,2} (?:hs|h\.s|endommag\w*|casse\w*|defect\w*|defaillant\w*|kapot|mort\w*|stuk|a (?:refaire|changer|remplacer|reparer))\b/, 'grosse panne annoncée');
  add(/motor ?schade|degats? (?:au )?moteur/, 'grosse panne annoncée');
  add(/joint de culasse|koppakking|bielle|consomme (?:de l )?huile|perte de puissance|motorprobleem|probleme moteur/, 'grosse panne annoncée');
  add(/non roulant|ne (?:roule|demarre) (?:pas|plus)|(?:start|rijdt) niet|en panne\b|depanneuse|takel/, 'ne roule pas');
  add(/accidente\w*|accidentee|\bschade|ongeval|choc (?:avant|arriere)/, 'accidentée');
  add(/pour (?:les )?pieces|onderdelen|epave|\bwrak/, 'vendue pour pièces');
  add(/\bexport(?:ation)?\b/, 'vendue pour l\'export');
  add(/(?:sans|pas de|zonder|geen) (?:ct\b|controle technique|keuring)|(?:niet|non|ongekeurd) ?gekeurd|feuille rouge|carte rouge|rode kaart|contre.?visite|(?:ct|controle technique|keuring)\b[^.]{0,25}refus|refuse[er]?s? (?:au|pour|a cause|cause|sur)|afgekeurd/, 'sans contrôle technique valable');
  add(/(?:uniquement|seulement|enkel|alleen)[^.]{0,14}(?:marchand|handelaar)|\bb2b\b|prix marchand|marchands? (?:uniquement|seulement)|handelaars?prijs|prijs handelaar/, 'réservée aux marchands');
  return out;
}

/** Même modèle ? Le site met aussi des annonces sponsorisées d'autres modèles. */
export function sameModel(model: string, title: string, attr?: string, allow = ''): boolean {
  const want = norm(model).split(' ').slice(1).join(' ');
  if (!want) return false;
  // Autre voiture malgré le même nom : C3 Picasso, C3 Pluriel, Polo Cross, Yaris Verso…
  const other = /\b(picasso|pluriel|aircross|cross|verso|break|sw|st|rs|gti|opc|cupra|vrs|cc|cabrio\w*|decapotable|grandtour|tourer|van|utilitaire|lichte ?vracht|societe)\b/; if (other.test(norm(title)) && !other.test(`${want} ${norm(allow)}`)) return false;
  if (attr) { const a = norm(attr); if (a === want) return true; if (a && a !== 'autre' && !a.startsWith(`${want} `)) return false; if (a) return true; }
  return new RegExp(`(^|[^a-z0-9])${want.replace(/[^a-z0-9]+/g, '[^a-z0-9]?')}([^a-z0-9]|$)`).test(norm(title));
}
/** « 1397 km » sur une voiture de 2007, « 145 » : faute de frappe → kilométrage inconnu. */
export const cleanKm = (km: unknown, year: number | null): number | null => { const n = Number(km); return Number.isFinite(n) && n > 0 && n < 900_000 && !(n < 3000 && (year ?? 0) < new Date().getFullYear() - 1) ? Math.round(n) : null; };

const fuelKey = (f: string) => { const x = norm(f); return /hybr/.test(x) ? 'h' : /dies/.test(x) ? 'd' : /ess|benz|petrol/.test(x) ? 'b' : /elec/.test(x) ? 'e' : ''; };
export const gear = (b?: string): 'a' | 'm' | undefined => (!b ? undefined : /auto/i.test(b) ? 'a' : /manu/i.test(b) ? 'm' : undefined);
const BOX_M = /(?:transmissie|versnellingsbak|versnelling|schakeling|transmission|boite(?: de vitesses?)?)\s*[:=-]\s*(?:manueel|manuele|manuelle?|handmatig|handgeschakeld)|manueel geschakeld|boite (?:de vitesses? )?(?:manuelle?|mecanique)|(?:vitesses?|transmission) manuelles?|handgeschakeld|manuele (?:versnellingsbak|transmissie|bak)|schaltgetriebe|manual gearbox/, BOX_A = /(?:transmissie|versnellingsbak|versnelling|schakeling|transmission|boite(?: de vitesses?)?)\s*[:=-]\s*(?:automa|semi)|boite (?:de vitesses? )?(?:semi.?)?auto|transmission auto|\bs.?tronic\b|\bdsg\b|tiptronic|steptronic|powershift|\bcvt\b|\bedc\b|\beat ?[68]\b|\bautomaat\b|automatische (?:versnellingsbak|transmissie)|automatikgetriebe/;
/** La boîte, sans deviner (20/12 : une manuelle proposée pour une automatique) : la case du vendeur et son texte doivent dire pareil, sinon « ? ». */
export function boxOf(a: { title: string; text?: string; boite?: string }, f?: { boite?: string; text?: string }): 'a' | 'm' | '?' {
  const b = gear(f?.boite ?? a.boite), t = norm(`${a.title} ${f?.text ?? a.text ?? ''}`), m = BOX_M.test(t), u = BOX_A.test(t), dit = m && !u ? 'm' : u && !m ? 'a' : undefined;
  return m && u ? '?' : b ? (dit && dit !== b ? '?' : b) : dit ?? '?';
}
/** « AUTOMAAT » dans le titre, « Transmissie: Manueel » dans le texte (Suzuki Swift du 20/12, notée 91) : la boîte change le prix, il faut demander. */
export function boxClash(a: { title: string; text?: string; boite?: string }, f?: { boite?: string; text?: string }): string | null {
  const t = norm(`${a.title} ${f?.text ?? a.text ?? ''}`); return boxOf(a, f) === '?' && (BOX_M.test(t) || BOX_A.test(t)) ? 'L\'annonce dit boîte automatique et boîte manuelle : demande laquelle avant d\'y aller' : null;
}
/** Annonces vraiment comparables : même année à 1 an près, même carburant, ± 60 000 km, sans défaut annoncé. */
export function comparables(ad: Pick<Ad, 'id' | 'year' | 'km' | 'fuel' | 'price' | 'boite'>, comps: Comp[]): Comp[] {
  if (!ad.year) return [];
  const f = fuelKey(ad.fuel), seen = new Set<string>();
  const box = gear(ad.boite), l = comps.filter(c => {
    const k = `${c.p}|${c.y}|${c.km}`;   // même voiture publiée sur les 2 sites
    if (c.id === ad.id || seen.has(k) || (c.p === ad.price && c.km === ad.km && c.y === ad.year)) return false;
    if (Math.abs(c.y - ad.year!) > 1 || c.p < 600 || (f && c.f && fuelKey(c.f) !== f)) return false;
    if (ad.km && c.km && Math.abs(c.km - ad.km) > 60_000) return false;
    seen.add(k); return true;
  });
  // Même boîte si on en a assez : une automatique se vend plus cher qu'une manuelle
  const same = box ? l.filter(c => !c.b || c.b === box) : l;
  return same.length >= 8 ? same : l;
}
/** Combien un kilomètre de plus fait baisser le prix, lu dans les annonces comparables (médiane des pentes), entre 0 et 4 centimes. */
export function kmSlope(c: Comp[]): number {
  const l = c.filter(x => x.km); if (l.length < 8) return 0;
  const s: number[] = [];
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const d = l[i]!.km! - l[j]!.km!; if (Math.abs(d) >= 8000) s.push((l[i]!.p - l[j]!.p) / d); }
  return s.length < 10 ? 0 : Math.max(-0.04, Math.min(0, median(s)));
}
type EstAd = Pick<Ad, 'id' | 'year' | 'km' | 'fuel' | 'price' | 'boite'> & { city?: string };
export function estimate(ad: EstAd, all: Comp[], cfg: Pick<FlipCfg, 'frais' | 'minProfit' | 'garde' | 'assurance'> & { inscrit?: boolean }, x: { fiche?: Fiche; repairs?: Repair[]; own?: number | null; parti?: number | null; ratio?: number | null; client?: number } = {}): Est | null {
  const found = comparables(ad, all), withTva = (l: Cost[], t: number): Cost[] => (cfg.inscrit && t ? [...l, { k: 'tva', label: 'TVA sur ta marge', eur: t, why: '21/121 de la vente moins l\'achat' }] : l);
  // Inscrit : chaque euro payé en moins à l'achat augmente aussi la TVA → le prix maximum se calcule sur la marge avec TVA
  const maxPrice = (vente: number, frais: number, rep: number): number => { const f = cfg.inscrit ? frais - tvaMarge(vente, ad.price) : frais, k = cfg.inscrit ? 100 / 121 : 1; return Math.max(0, r50(vente - (f + rep + cfg.minProfit) / k)); };
  // Un client a déjà donné son prix : la revente est connue, pas besoin d'annonces semblables pour la chiffrer
  if (x.client) {
    const { client, ...y } = x, m = estimate(ad, all, cfg, y), reps = x.repairs ?? [], rp = sumRepairs(reps), jours = 10 + (reps.length ? 6 : 0), tva = tvaMarge(client, ad.price), cl = withTva(costLines(cfg, jours, x.fiche, reps, ad.city, ad), tva), f = sumCosts(cl), gain = client - ad.price - f - rp.mid;
    return { resale: client, affiche: client, rapide: client, client, marche: m?.resale ?? null, n: found.length, sure: true, frais: f, couts: cl, rep: rp, delai: { jours, why: ['ton client attend déjà', ...(reps.length ? ['temps des réparations'] : [])] }, profit: gain, tva, net: cfg.inscrit ? gain : gain - tva, ...(m ? { err: m.err!, garage: m.garage!, moins: m.moins!, ref: m.ref! } : {}),
      max: maxPrice(client, f, rp.mid), bas: m?.bas ?? client, haut: m?.haut ?? client, // Le pire : il se désiste et il faut la revendre vite, au prix du marché
      pire: Math.min(client, m?.rapide ?? client) - ad.price - sumCosts(withTva(costLines(cfg, 40, x.fiche, reps, ad.city, ad), tva)) - rp.max, ...(m?.median ? { median: m.median } : {}) };
  }
  if (!ad.year) return null;
  const box = gear(ad.boite), m = marketPrice({ id: ad.id, year: ad.year, km: ad.km, fuel: ad.fuel, ...(box ? { b: box } : {}) }, all.filter(y => !(y.p === ad.price && y.km === ad.km && y.y === ad.year)));
  if (!m || found.length < 4) return null;   // trop peu de voitures semblables : jamais un chiffre inventé
  // Il revend en particulier : prix d'un particulier, jamais celui d'un garage (plus cher, avec garantie)
  let ask = m.prix; const med = x.fiche?.median; if (med && med > 300) ask = Math.min(ask, med);   // prix moyen affiché par AutoScout24 : jamais au-dessus
  const resale = r50(ask * 0.95 * (x.ratio ?? 1));   // l'acheteur négocie ; ratio = ce que ses vraies ventes ont donné par rapport aux prévisions (dès 3)
  const repairs = x.repairs ?? [], rep = sumRepairs(repairs), delai = saleDelay(ad, m.n, x.fiche, repairs, x.own, x.parti), tva = tvaMarge(resale, ad.price), couts = withTva(costLines(cfg, delai.jours, x.fiche, repairs, ad.city, ad), tva), frais = sumCosts(couts), rapide = r50(resale * 0.92);
  const slow = sumCosts(withTva(costLines(cfg, Math.round(delai.jours * 1.7), x.fiche, repairs, ad.city, ad), tva)), profit = resale - ad.price - frais - rep.mid, err = Math.min(0.35, Math.max(0.06, m.err * 1.15)), lo = Math.round(profit - resale * err), hi = Math.round(profit + resale * err);
  return { resale, n: found.length, sure: found.length >= 8 && m.n >= 15 && m.priv >= 4, frais, couts, rep, delai, profit, max: maxPrice(resale, frais, rep.mid),
    affiche: Math.max(resale, r50(ask * 1.03)), rapide, bas: r50(m.bas), haut: r50(m.haut), pire: Math.min(lo, rapide - ad.price - slow - rep.max), ...(med ? { median: med } : {}),
    marge: { lo, hi }, err, garage: r50(m.garage), moins: Math.round(found.filter(c => c.p > ad.price).length / found.length * 100), tva, net: cfg.inscrit ? profit : profit - tva, ref: m.ref.slice(0, 6).map(({ p, y, km, priv, u }) => ({ p, y, km, priv, ...(u ? { u } : {}) })) };
}

/** Prix du marché, pour repérer une annonce trop belle : le prix du client ne dit rien de la valeur de la voiture. */
const refOf = (e: Est) => (e.client ? e.marche ?? 0 : e.resale);
/** Le client paie « jusqu'à » son prix : pas pour n'importe quelle voiture. */
export function clientDoubt(e: Est, km: number | null): string | null {
  if (!e.client) return null;
  if (e.marche && e.marche < e.client * 0.8) return `Elle vaut plutôt ${e.marche.toLocaleString('fr-FR').replace(/\s/g, ' ')} € sur le marché, loin du prix de ton client`;
  return (km ?? 0) > 200_000 ? 'Plus de 200 000 km' : null;
}
/** L'avis en une phrase. Jamais « oui » si l'annonce n'a pas été lue, si un gros défaut est écrit ou si les chiffres sont fragiles. */
export function verdict(a: Ad, e: Est | null, flags: string[], checked: boolean, minProfit: number, fiche?: Fiche, repairs: Repair[] = []): Verdict {
  const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
  if (fiche?.reserve) return { k: 'non', titre: 'Déjà réservée', why: 'L\'annonce dit qu\'elle est réservée.' };
  if (flags.length) return { k: 'non', titre: 'Laisse tomber', why: `${flags[0]![0]!.toUpperCase()}${flags[0]!.slice(1)}.` };
  if (repairs.some(r => r.grave)) return { k: 'non', titre: 'Trop risqué', why: `${repairs.find(r => r.grave)!.label} : la facture peut manger tout le bénéfice.` };
  const scam = scamSigns(`${a.title}\n${fiche?.text ?? ''}`); if (scam.length) return { k: 'non', titre: 'Signe d\'arnaque', why: `${scam[0]}.` };
  if (!e) return { k: 'verifier', titre: 'Pas assez d\'annonces pour la chiffrer', why: 'Trop peu de voitures semblables en vente : je préfère ne pas inventer un prix.' };
  if (lezBanned(a, fiche?.euro, fiche?.lez)) return { k: e.profit >= minProfit * 1.5 ? 'verifier' : 'non', titre: 'Interdite à Bruxelles', why: 'Elle ne peut plus rouler dans la zone de basses émissions : à revendre ailleurs, et plus lentement.' };
  if (e.profit >= minProfit && a.price < refOf(e) * 0.5) return { k: 'verifier', titre: 'Trop belle pour être vraie', why: 'Moins de la moitié de son prix : gros défaut ou arnaque possible.' };
  if (e.profit >= minProfit && (!checked || !e.sure || !a.km || a.start)) return { k: 'verifier', titre: 'Intéressante, à vérifier', why: a.start ? 'Le prix affiché est un prix de départ.' : !a.km ? 'Le kilométrage manque.' : !checked ? 'L\'annonce n\'a pas encore été lue en entier.' : `Seulement ${e.n} voitures semblables pour comparer.` };
  if (e.client && e.profit >= minProfit && clientDoubt(e, a.km)) return { k: 'verifier', titre: 'Ton client peut refuser', why: `${clientDoubt(e, a.km)}. Montre-lui l'annonce avant d'acheter.` };
  if (!e.client && e.marge && e.profit >= minProfit && e.marge.lo < 0) return { k: 'verifier', titre: 'Bénéfice fragile', why: `Le prix du marché se devine à ${Math.round(e.err! * 100)} % près : tu peux gagner ${eur(e.marge.hi)} comme perdre ${eur(-e.marge.lo)}. Négocie d'abord.` };
  const souci = troubles(fiche?.text ?? '')[0] ?? repairs.find(r => ['symptome', 'voyant_moteur', 'demarrage'].includes(r.id))?.quote, loin = foreign(fiche), doute = boxClash(a, fiche) ?? contradictions(a, fiche?.text ?? '')[0];
  if (e.profit >= minProfit && doute) return { k: 'verifier', titre: 'Annonce pas claire', why: `${doute}.` };
  if (e.profit >= minProfit && souci) return { k: 'verifier', titre: 'Un souci est annoncé', why: `« ${souci} » : fais-le chiffrer par un garage avant d'acheter.` };
  if (e.profit >= minProfit && loin) return { k: 'verifier', titre: `Voiture ${loin}`, why: 'Papiers belges à refaire avant de la vendre : compte plus de temps.' };
  if (e.profit >= minProfit) return { k: 'oui', titre: 'Va la voir', why: `Environ ${eur(e.profit)} pour toi, tous les frais enlevés.` };
  if (e.max >= a.price * 0.85 && e.max > 0) return { k: 'negocier', titre: `Seulement à ${eur(e.max)}`, why: `Au prix demandé il te reste ${eur(Math.max(0, e.profit))}. Négocie au moins ${eur(a.price - e.max)}.` };
  return { k: 'non', titre: e.profit > 0 ? 'Pas assez de bénéfice' : 'Tu perdrais de l\'argent', why: `Tous les frais enlevés : ${eur(e.profit)}.` };
}

/** Ce qu'il faut regarder sur cette annonce-là, en mots simples. */
export function cautions(ad: Ad, e: Est | null, read?: string, fiche?: Fiche): string[] {
  const out: string[] = [], y = new Date().getFullYear();
  if (e && ad.price < refOf(e) * 0.5) out.push('Prix trop bas : gros défaut ou arnaque possible. Ne paie rien avant de l\'avoir vue');
  else if (e && ad.price < refOf(e) * 0.65) out.push('Prix nettement sous le marché : demande pourquoi, et vérifie tout avant de payer');
  const clash = read != null ? boxClash(ad, { ...(fiche?.boite ? { boite: fiche.boite } : {}), text: read }) : null;
  out.push(...scamSigns(read ?? ''), ...(clash ? [clash] : []), ...contradictions(ad, read ?? ''));
  const loin = foreign(fiche); if (loin) out.push(`Voiture ${loin} : certificat de conformité et contrôle complet à prévoir, et pas toujours de Car-Pass`);
  for (const x of troubles(read ?? '')) out.push(`Le vendeur écrit : « ${x} »`);
  if (ad.start) out.push('Prix de départ : demande le vrai prix');
  if (!ad.km) out.push('Kilométrage absent ou bizarre : demande le Car-Pass');
  else if (ad.year && y - ad.year > 3 && ad.km / (y - ad.year) < 4000) out.push('Kilométrage très bas pour son âge : vérifie le Car-Pass');
  if (read != null && read.replace(/https?:\S+/g, '').trim().length < 60) out.push('L\'annonce ne dit rien sur son état : pose toutes les questions');
  // Moteur 1.2 PureTech (Peugeot / Citroën / Opel récents) : courroie dans l'huile, panne connue et chère
  if (/^(peugeot|citroen|opel)/i.test(ad.model) && (ad.year ?? 0) >= 2012 && fuelKey(ad.fuel) === 'b' && !/\b1[.,]([03456])\b/.test(ad.title)) out.push('Si c\'est le moteur 1.2 PureTech : demande la preuve que la courroie a été changée');
  const lez = lezBanned(ad, fiche?.euro, fiche?.lez);
  if (lez) out.push('Interdite dans Bruxelles depuis 2026 (basses émissions), amende 350 €'); else if (lez === null) out.push('Demande la norme Euro : elle est peut-être interdite à Bruxelles');
  if (fiche?.accident === 'repare') out.push('Accident déjà réparé : demande les photos et la facture');
  if ((fiche?.owners ?? 0) >= 4) out.push(`${fiche!.owners} propriétaires avant : demande pourquoi elle change si souvent de mains`);
  const on = fiche?.since ? Math.floor((Date.now() - Date.parse(fiche.since)) / 86_400_000) : 0;
  if (on > 45) out.push(`En ligne depuis ${on} jours : demande pourquoi elle ne part pas, et négocie plus fort`);
  return out;
}

// ── Ses voitures (suivi d'un achat) ──────────────────────────────────────────
export type Who = 'kouider' | 'karim';
export type Etat = 'a_voir' | 'achetee' | 'en_vente' | 'vendue' | 'laissee';
export interface Frais { id: string; label: string; eur: number; par: Who; d: string }
export interface FlipDeal {
  id: string; at: string; by: Who; title: string; url?: string; year?: number | null; km?: number | null; etat: Etat; solo: boolean;
  demande?: number; achat?: number; achatPar?: Partial<Record<Who, number>>; achatLe?: string; frais: Frais[]; prix?: number; venteLe?: string;
  vendu?: number; venduLe?: string; checks?: string[]; note?: string;
  avant?: number; changeLe?: string; partie?: string;   // annonce suivie : ancien prix, jour du changement, jour où elle a disparu
  plan?: { affiche: number; resale: number; rapide: number; frais: number; rep: number; profit: number; jours: number; max: number };   // ce que l'analyse prévoyait
  visite?: { d: string; h: string; ev?: string; ville?: string }; trouve?: string[]; etapes?: string[]; offres?: Array<{ id: string; eur: number; d: string }>; baisses?: Array<{ d: string; p: number }>;
  sons?: import('./car-sound.js').Son[];   // bruits écoutés sur place
  carpass?: CarPass; infos?: { carburant?: string; boite?: string; ch?: number; euro?: string; couleur?: string; portes?: number; plus?: string[]; fait?: string[]; equip?: string[]; faibles?: string[]; img?: string; maps?: string; ct?: string };
}
export interface Check { id: string; label: string; g: string }
export const CHECKS: Check[] = [
  { g: 'Papiers', id: 'nom', label: 'Le nom sur la carte d\'identité du vendeur est celui des papiers' }, { g: 'Papiers', id: 'carpass', label: 'Car-Pass : les kilomètres montent sans jamais baisser' },
  { g: 'Papiers', id: 'ct', label: 'Contrôle technique pour la vente, sans gros défaut' }, { g: 'Papiers', id: 'papiers', label: 'Certificat d\'immatriculation complet et certificat de conformité' },
  { g: 'Papiers', id: 'vin', label: 'Numéro de châssis : le même sur la voiture et sur les papiers' }, { g: 'Papiers', id: 'cles', label: '2 clés et carnet d\'entretien' },
  { g: 'Moteur froid', id: 'froid', label: 'Moteur démarré à froid : pas de fumée, pas de voyant' }, { g: 'Moteur froid', id: 'huile', label: 'Bouchon d\'huile sans mousse blanche, niveau correct' }, { g: 'Moteur froid', id: 'fuites', label: 'Pas de fuite dessous, niveau d\'eau normal' },
  { g: 'Carrosserie', id: 'corps', label: 'Pas de rouille ni de différence de peinture' }, { g: 'Carrosserie', id: 'pneus', label: 'Pneus usés régulièrement, moins de 6 ans' }, { g: 'Carrosserie', id: 'humide', label: 'Pas d\'humidité sous les tapis et dans le coffre' },
  { g: 'Sur la route', id: 'essai', label: 'Essai de 15 minutes : boîte, direction, bruits' }, { g: 'Sur la route', id: 'freins', label: 'Freinage droit, sans vibration' }, { g: 'Sur la route', id: 'embrayage', label: 'Embrayage : 3e vitesse à bas régime, il ne patine pas' }, { g: 'Sur la route', id: 'elec', label: 'Vitres, clim, chauffage, phares et essuie-glaces marchent' },
  { g: 'Payer', id: 'recu', label: 'Contrat signé par les deux, et paiement seulement à ce moment' },
];
/** Ce qu'il reste à faire une fois achetée, puis une fois vendue. garde « prive » : pas de plaque. */
export const ETAPES: Array<{ id: string; label: string; q: 'achat' | 'vente' | 'apres'; rue?: boolean }> = [
  { q: 'achat', id: 'contrat_achat', label: 'Contrat d\'achat signé et gardé en photo' }, { q: 'achat', id: 'assur', label: 'Assurance prise avant de rouler', rue: true }, { q: 'achat', id: 'plaque', label: 'Immatriculation demandée (ton assureur peut le faire)', rue: true },
  { q: 'achat', id: 'repare', label: 'Réparations faites, factures gardées' }, { q: 'achat', id: 'ct_vente', label: 'Contrôle technique pour la vente passé' }, { q: 'achat', id: 'cp_vente', label: 'Car-Pass de moins de 2 mois' },
  { q: 'vente', id: 'propre', label: 'Lavage complet, intérieur aspiré, odeurs parties' }, { q: 'vente', id: 'photos', label: '12 photos de jour : 4 angles, intérieur, compteur, coffre, moteur, pneus, défauts' }, { q: 'vente', id: 'annonces', label: 'Annonce sur les deux sites' },
  { q: 'apres', id: 'contrat_vente', label: 'Contrat de vente signé, paiement reçu sur le compte avant de donner les clés' }, { q: 'apres', id: 'rendre_plaque', label: 'Plaque retirée et renvoyée à la DIV', rue: true }, { q: 'apres', id: 'stop_assur', label: 'Assurance arrêtée', rue: true }, { q: 'apres', id: 'annonces_off', label: 'Annonces retirées' },
];
const r2 = (n: number) => Math.round(n * 100) / 100;
export interface DealMath { cout: number; gain: number | null; prevu: number | null; paye: Record<Who, number>; parts: { kouider: number; karim: number } | null; rendre: { kouider: number; karim: number } | null; jours: number | null }
/** shared = le bénéfice de cette voiture se partage vraiment (associé actif + voiture pas « à moi seul »). Une perte n'est jamais partagée d'office : ils décident. */
export function dealMath(d: FlipDeal, shared: boolean, now = Date.now()): DealMath {
  const f = (w: Who) => d.frais.filter(x => x.par === w).reduce((s, x) => s + x.eur, 0);
  const paye = { kouider: r2((d.achatPar?.kouider ?? 0) + f('kouider')), karim: r2((d.achatPar?.karim ?? 0) + f('karim')) };
  const cout = r2((d.achat ?? 0) + d.frais.reduce((s, x) => s + x.eur, 0)), bought = d.achat != null;
  const gain = d.etat === 'vendue' && d.vendu != null ? r2(d.vendu - cout) : null;
  const prevu = gain == null && bought && d.prix != null ? r2(d.prix - cout) : null, g = gain ?? prevu;
  const k = g != null && g > 0 && shared ? r2(g / 2) : 0;
  const parts = g != null && g > 0 ? { kouider: r2(g - k), karim: k } : null;
  return { cout, gain, prevu, paye, parts, rendre: parts ? { kouider: r2(paye.kouider + parts.kouider), karim: r2(paye.karim + parts.karim) } : null,
    jours: d.achatLe ? Math.max(0, Math.floor(((d.venduLe ? Date.parse(d.venduLe) : now) - Date.parse(d.achatLe)) / 86_400_000)) : null };
}

/** Messages prêts pour le vendeur. Il les copie lui-même : Dzaryx n'écrit jamais au vendeur. */
export function sellerMessages(title: string, price: number, offer: number, questions: string[] = [], repairs: string[] = []): Array<{ k: string; label: string; text: string }> {
  const p = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
  const l = [
    { k: 'fr', label: 'Premier message', text: `Bonjour, votre ${title} m'intéresse. Est-elle toujours à vendre ? Avez-vous le Car-Pass et le contrôle technique pour la vente ? Y a-t-il des réparations à prévoir ? Je peux venir la voir rapidement. Merci.` },
    { k: 'nl', label: 'Premier message en néerlandais', text: `Goedendag, ik heb interesse in uw ${title}. Is de wagen nog te koop? Heeft u de Car-Pass en de keuring voor verkoop? Zijn er herstellingen nodig? Ik kan snel komen kijken. Alvast bedankt.` },
  ];
  if (questions.length) l.splice(1, 0, { k: 'questions', label: 'Mes questions', text: `Bonjour, votre ${title} m'intéresse. Avant de venir la voir :\n${questions.map(q => `- ${q}`).join('\n')}\nMerci d'avance.` });
  if (offer > 0 && offer < price) l.push({ k: 'offre', label: `Proposer ${p(offer)}`, text: `Merci pour la visite. ${repairs.length ? `Il y a ${repairs.slice(0, 3).map(r => r.toLowerCase()).join(', ')} à prévoir, donc je` : 'Avec les frais à prévoir, je'} peux vous proposer ${p(offer)}, payés tout de suite par virement instantané, et je viens la chercher quand ça vous arrange. Qu'en pensez-vous ?` });
  if (offer > 0 && offer < price) l.push({ k: 'offre_nl', label: 'Proposer en néerlandais', text: `Bedankt voor het bezoek. Rekening houdend met de kosten kan ik ${p(offer)} voorstellen, meteen betaald via instantoverschrijving. Wat denkt u?` });
  l.push({ k: 'relance', label: 'Relancer', text: `Bonjour, je reviens vers vous pour votre ${title}. Est-elle encore disponible ? Je suis toujours intéressé et je peux passer cette semaine. Bonne journée.` });
  return l;
}
/** Première offre : 7 % sous le prix demandé, jamais au-dessus du prix maximum. */
export const firstOffer = (price: number, max: number) => r50(Math.min(price * 0.93, max));
