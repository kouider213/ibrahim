// ACHAT-REVENTE AUTO (18/12/2026) — calculs purs, sans réseau ni base (testés par src/tests/flip.test.ts).
// Règle : un bénéfice affiché = prix de revente PRUDENT (annonces comparables réelles, moins la négociation) − prix demandé − frais.
// Moins de 5 annonces comparables = pas d'estimation, jamais un chiffre inventé.

export type Site = 'autoscout24' | '2ememain';
export interface Ad {
  id: string; site: Site; url: string; model: string; title: string; price: number; year: number | null; km: number | null;
  fuel: string; city: string; priv: boolean; img?: string; start?: boolean;   // start = « offre à partir de » : prix de départ, pas le vrai prix
  text?: string; carpass?: string;
}
export interface Comp { p: number; y: number; km: number | null; f: string; priv: boolean; id: string }
export interface Est { resale: number; n: number; sure: boolean; frais: number; profit: number; max: number }
export interface FlipCfg { budget: number; kmMax: number; yearMin: number; frais: number; minProfit: number; alerts: boolean; models: string[] }
export const DEFAULT_CFG: FlipCfg = {
  budget: 4000, kmMax: 180_000, yearMin: 2008, frais: 400, minProfit: 450, alerts: true,
  models: ['Toyota Yaris', 'Toyota Aygo', 'Volkswagen Polo', 'Renault Clio', 'Dacia Sandero', 'Peugeot 207', 'Peugeot 208', 'Hyundai i10', 'Kia Picanto', 'Ford Fiesta', 'Opel Corsa', 'Citroen C3'],
};

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const median = (l: number[]): number => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : 0; };
const r50 = (n: number) => Math.floor(n / 50) * 50;

/** Défauts écrits dans l'annonce (français + néerlandais). Les phrases rassurantes (« jamais accidentée ») sont retirées avant. */
export function redFlags(raw: string): string[] {
  const t = norm(raw).replace(/[’']/g, ' ').replace(/\s+/g, ' ')
    .replace(/\b(?:jamais|non|pas|aucun|sans|geen|zonder|nooit|niet)\s+(?:ete\s+|d\s*|eu\s+d\s*|de\s+)?(?:accident\w*|schade\w*|ongeval\w*|choc\w*|panne\w*|defaut\w*|defect\w*|probleme\w*)/g, ' ');
  const out: string[] = [];
  const add = (r: RegExp, l: string) => { if (r.test(t) && !out.includes(l)) out.push(l); };
  add(/(?:moteur|motor|boite|versnellingsbak|embrayage|koppeling|turbo|injecteur\w*)(?: de vitesses?)?(?: \w+){0,2} (?:hs|h\.s|endommag\w*|casse\w*|defect\w*|defaillant\w*|kapot|mort\w*|stuk|a (?:refaire|changer|remplacer|reparer))\b/, 'grosse panne annoncée');
  add(/joint de culasse|koppakking|bielle|consomme (?:de l )?huile|perte de puissance|motorprobleem|probleme moteur/, 'grosse panne annoncée');
  add(/non roulant|ne (?:roule|demarre) (?:pas|plus)|(?:start|rijdt) niet|en panne\b|depanneuse|takel/, 'ne roule pas');
  add(/accidente\w*|accidentee|\bschade|ongeval|choc (?:avant|arriere)/, 'accidentée');
  add(/pour (?:les )?pieces|onderdelen|epave|\bwrak/, 'vendue pour pièces');
  add(/\bexport\b/, 'vendue pour l\'export');
  add(/(?:sans|pas de|zonder|geen) (?:ct\b|controle technique|keuring)|(?:niet|non|ongekeurd) ?gekeurd|feuille rouge|carte rouge|rode kaart|contre.?visite|(?:ct|controle technique|keuring)\b[^.]{0,25}refus|refuse[er]?s? (?:au|pour|a cause|cause|sur)|afgekeurd/, 'sans contrôle technique valable');
  add(/\bb2b\b|prix marchand|marchands? (?:uniquement|seulement)|handelaars?prijs|prijs handelaar/, 'réservée aux marchands');
  return out;
}

/** Même modèle ? Le site met aussi des annonces sponsorisées d'autres modèles. */
export function sameModel(model: string, title: string, attr?: string): boolean {
  const want = norm(model).split(' ').slice(1).join(' ');
  if (!want) return false;
  // Autre voiture malgré le même nom : C3 Picasso, C3 Pluriel, Polo Cross, Yaris Verso…
  const other = /\b(picasso|pluriel|aircross|cross|verso|break|sw|grandtour|tourer|van|utilitaire)\b/; if (other.test(norm(title)) && !other.test(want)) return false;
  if (attr) { const a = norm(attr); if (a === want) return true; if (a && a !== 'autre' && !a.startsWith(`${want} `)) return false; if (a) return true; }
  return new RegExp(`(^|[^a-z0-9])${want.replace(/[^a-z0-9]+/g, '[^a-z0-9]?')}([^a-z0-9]|$)`).test(norm(title));
}
/** « 1397 km » sur une voiture de 2007, « 145 » : faute de frappe → kilométrage inconnu. */
export const cleanKm = (km: unknown, year: number | null): number | null => { const n = Number(km); return Number.isFinite(n) && n > 0 && n < 900_000 && !(n < 3000 && (year ?? 0) < new Date().getFullYear() - 1) ? Math.round(n) : null; };

const fuelKey = (f: string) => { const x = norm(f); return /hybr/.test(x) ? 'h' : /dies/.test(x) ? 'd' : /ess|benz|petrol/.test(x) ? 'b' : /elec/.test(x) ? 'e' : ''; };
/** Annonces vraiment comparables : même année à 1 an près, même carburant, ± 60 000 km, sans défaut annoncé. */
export function comparables(ad: Pick<Ad, 'id' | 'year' | 'km' | 'fuel' | 'price'>, comps: Comp[]): Comp[] {
  if (!ad.year) return [];
  const f = fuelKey(ad.fuel), seen = new Set<string>();
  return comps.filter(c => {
    const k = `${c.p}|${c.y}|${c.km}`;   // même voiture publiée sur les 2 sites
    if (c.id === ad.id || seen.has(k) || (c.p === ad.price && c.km === ad.km && c.y === ad.year)) return false;
    if (Math.abs(c.y - ad.year!) > 1 || c.p < 600 || (f && c.f && fuelKey(c.f) !== f)) return false;
    if (ad.km && c.km && Math.abs(c.km - ad.km) > 60_000) return false;
    seen.add(k); return true;
  });
}
export function estimate(ad: Pick<Ad, 'id' | 'year' | 'km' | 'fuel' | 'price'>, all: Comp[], cfg: Pick<FlipCfg, 'frais' | 'minProfit'>): Est | null {
  const c = comparables(ad, all);
  if (c.length < 5) return null;
  // Il revend en particulier : prix des particuliers si on en a assez, sinon prix de tous −10 % (un garage vend plus cher, avec garantie).
  const priv = c.filter(x => x.priv);
  const ask = priv.length >= 5 ? median(priv.map(x => x.p)) : Math.min(median(c.map(x => x.p)) * 0.9, priv.length >= 3 ? median(priv.map(x => x.p)) : Infinity);
  const resale = r50(ask * 0.95);   // l'acheteur négocie
  return { resale, n: c.length, sure: c.length >= 10, frais: cfg.frais, profit: resale - ad.price - cfg.frais, max: Math.max(0, r50(resale - cfg.frais - cfg.minProfit)) };
}

/** Ce qu'il faut regarder sur cette annonce-là, en mots simples. */
export function cautions(ad: Ad, e: Est | null, read?: string): string[] {
  const out: string[] = [], y = new Date().getFullYear();
  if (e && ad.price < e.resale * 0.5) out.push('Prix trop bas : gros défaut ou arnaque possible. Ne paie rien avant de l\'avoir vue');
  if (ad.start) out.push('Prix de départ : demande le vrai prix');
  if (!ad.km) out.push('Kilométrage absent ou bizarre : demande le Car-Pass');
  else if (ad.year && y - ad.year > 3 && ad.km / (y - ad.year) < 4000) out.push('Kilométrage très bas pour son âge : vérifie le Car-Pass');
  if (read != null && read.trim().length < 20) out.push('L\'annonce ne dit rien sur son état : pose toutes les questions');
  // Moteur 1.2 PureTech (Peugeot / Citroën / Opel récents) : courroie dans l'huile, panne connue et chère
  if (/^(peugeot|citroen|opel)/i.test(ad.model) && (ad.year ?? 0) >= 2012 && fuelKey(ad.fuel) === 'b' && !/\b1[.,]([03456])\b/.test(ad.title)) out.push('Si c\'est le moteur 1.2 PureTech : demande la preuve que la courroie a été changée');
  if (fuelKey(ad.fuel) === 'd') out.push('Diesel : vérifie si elle peut encore rouler à Bruxelles');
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
}
export const CHECKS: Array<{ id: string; label: string }> = [
  { id: 'nom', label: 'Le nom sur la carte d\'identité du vendeur est celui des papiers' }, { id: 'carpass', label: 'Car-Pass : les kilomètres montent sans jamais baisser' },
  { id: 'ct', label: 'Contrôle technique pour la vente, sans gros défaut' }, { id: 'papiers', label: 'Certificat d\'immatriculation complet et certificat de conformité' },
  { id: 'froid', label: 'Moteur démarré à froid : pas de fumée, pas de voyant' }, { id: 'fuites', label: 'Pas de fuite dessous, niveau d\'eau et d\'huile normaux' },
  { id: 'essai', label: 'Essai de 15 minutes : boîte, freins, direction, bruits' }, { id: 'corps', label: 'Carrosserie : pas de rouille ni de différence de peinture' },
  { id: 'cles', label: '2 clés et carnet d\'entretien' }, { id: 'recu', label: 'Contrat signé par les deux, et paiement seulement à ce moment' },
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
export function sellerMessages(title: string, price: number, offer: number): Array<{ k: string; label: string; text: string }> {
  const p = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
  const l = [
    { k: 'fr', label: 'Premier message', text: `Bonjour, votre ${title} m'intéresse. Est-elle toujours à vendre ? Avez-vous le Car-Pass et le contrôle technique pour la vente ? Y a-t-il des réparations à prévoir ? Je peux venir la voir rapidement. Merci.` },
    { k: 'nl', label: 'Premier message en néerlandais', text: `Goedendag, ik heb interesse in uw ${title}. Is de wagen nog te koop? Heeft u de Car-Pass en de keuring voor verkoop? Zijn er herstellingen nodig? Ik kan snel komen kijken. Alvast bedankt.` },
  ];
  if (offer > 0 && offer < price) l.push({ k: 'offre', label: `Proposer ${p(offer)}`, text: `Merci pour la visite. Avec les frais à prévoir, je peux vous proposer ${p(offer)}, payés tout de suite par virement instantané, et je viens la chercher quand ça vous arrange. Qu'en pensez-vous ?` });
  return l;
}
/** Première offre : 7 % sous le prix demandé, jamais au-dessus du prix maximum. */
export const firstOffer = (price: number, max: number) => r50(Math.min(price * 0.93, max));
