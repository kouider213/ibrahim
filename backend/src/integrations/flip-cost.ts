// ACHAT-REVENTE (18/12 soir, Kouider : « de vraies analyses : prix de vente conseillé, vrai bénéfice, temps, déplacement, assurance en
// attendant, papiers, défauts et combien ça va me coûter »). Calculs purs, sans réseau (testés par flip.test.ts).
// Montants belges 2026 relevés le 18/12/2026 : contrôle occasion + Car-Pass ≈ 91 € (Touring), plaque 30 € (DIV), taxe de mise en circulation
// Bruxelles : vrai barème par puissance et par âge (20/12/2026, avant : 80 € pour toutes), RC 300-550 €/an, plateau ≈ 100 € pour 10 km et 300 € pour 50 km.
// Réparations = fourchettes INDICATIVES d'un garage indépendant, toujours montrées comme telles : un devis décide.
import type { Ad, FlipCfg } from './flip-core.js';
import { foreign, hiddenFees } from './flip-signals.js';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ');

/** Ce que la page de l'annonce dit, sans nom ni numéro du vendeur. */
export interface Fiche {
  text: string; photos: string[]; lat?: number; lon?: number; city?: string; kw?: number; hp?: number; boite?: string; euro?: string; owners?: number;
  carnet?: boolean; entretien?: string; carpass?: string; median?: number; since?: string; views?: number; saves?: number; accident?: 'non' | 'repare' | 'oui';
  roule?: boolean; garantie?: string; equip?: string[]; firstReg?: string; couleur?: string; portes?: number; reserve?: boolean;
  v?: 2; pays?: string; pro?: boolean; offre?: number; nOffres?: number; lez?: boolean; courroie?: string; cc?: string; garn?: string; caisse?: string; places?: number; inter?: string;   // 19/12 : v2 = texte entier ; offre = meilleure offre publique (jamais le nom)
}
export interface Repair { id: string; label: string; min: number; max: number; quote: string; src: 'texte' | 'photo'; grave: boolean }
export interface Report { repairs: Repair[]; plus: string[]; done: string[]; questions: string[]; ct?: string; resume?: string; by: 'ia' | 'simple'; photos: number; at: string }

type Cat = [label: string, min: number, max: number, pattern: RegExp, grave?: boolean];
export const REPAIRS: Record<string, Cat> = {
  moteur: ['Moteur à réparer ou à remplacer', 1200, 3000, /moteur|motor(?!kap)|motorschade|degats? (?:au )?moteur/, true], joint_culasse: ['Joint de culasse', 800, 1800, /joint de culasse|koppakking/, true],
  boite: ['Boîte de vitesses', 900, 2200, /boite(?: de vitesses?)?|versnellingsbak/, true], turbo: ['Turbo', 700, 1500, /turbo/, true],
  embrayage: ['Embrayage', 500, 1100, /embrayage|koppeling/], distribution: ['Courroie ou chaîne de distribution', 450, 850, /distribution|distributie/],
  injecteurs: ['Injecteurs', 300, 1000, /injecteurs?|injectoren/], catalyseur: ['Catalyseur ou filtre à particules', 350, 1000, /catalyseur|katalysator|fap\b|filtre a particules|roetfilter/],
  echappement: ['Échappement', 150, 450, /echappement|uitlaat|pot d echappement/], freins: ['Freins', 150, 400, /freins?|plaquettes|disques|remmen|remblokken/],
  pneus: ['Pneus', 180, 360, /pneus?|banden/], amortisseurs: ['Amortisseurs', 300, 650, /amortisseurs?|schokdempers/], triangles: ['Train avant (triangles, rotules)', 180, 450, /triangles?|rotules?|silent ?blocs?|draagarm/],
  roulement: ['Roulement de roue', 130, 300, /roulements?|wiellager/], direction: ['Direction assistée', 300, 900, /direction assistee|cremaillere|stuurbekrachtiging/],
  allumage: ['Bougies ou bobine d\'allumage', 80, 300, /bougies?|bobines? d ?allumage|bobine\b|bougie/], accessoires: ['Courroie d\'accessoires ou galet', 80, 250, /courroie d ?accessoires?|courroie d ?alternateur|galet|multiriem/],
  batterie: ['Batterie', 80, 160, /batterie|accu\b|batterij/], demarreur: ['Démarreur', 180, 420, /demarreur|startmotor/], alternateur: ['Alternateur', 220, 500, /alternateur|dynamo/],
  clim: ['Climatisation', 90, 600, /clim(?:atisation)?\b|airco/], pare_brise: ['Pare-brise', 100, 450, /pare.?brise|voorruit/], phare: ['Phare ou rétroviseur', 70, 280, /phares?|retroviseurs?|koplamp|spiegel/],
  carrosserie: ['Carrosserie (bosse, griffes, peinture)', 150, 600, /carrosserie|griffes?|rayures?|bosses?|pare.?chocs?|portiere|krassen|deuk(?:en|je)?|bumper|lakschade/],
  accident: ['Suite d\'accident', 600, 2500, /accidentee?|schade|choc (?:avant|arriere)/, true], rouille: ['Rouille', 200, 900, /rouille|corrosion|roest/],
  fuite_huile: ['Fuite d\'huile', 150, 600, /fuite d? ?huile|perd de l huile|olielek|lekt olie/], refroidissement: ['Radiateur ou fuite d\'eau', 150, 500, /radiateur|liquide de refroidissement|surchauffe|waterpomp|pompe a eau/],
  voyant_moteur: ['Voyant moteur allumé', 100, 600, /(?:voyant|temoin)(?: \w+)? moteur|motorlampje|check engine/],
  symptome: ['Moteur qui vibre, fume ou fait du bruit', 200, 1500, /vibrations?|vibre\b|moteur tremble|motor trilt|claquements?|fumee|\bfume\b|moteur (?:broute|cale|claque)|bruit (?:de |du )?moteur|rates? moteur/], demarrage: ['Problème de démarrage', 150, 700, /(?:probleme|souci|probleem)(?: \S+){0,5} (?:demarr\w*|start\w*)|startproble\w*|demarre (?:mal|difficilement)/], airbag: ['Voyant airbag', 100, 400, /voyant airbag|airbaglampje/], abs: ['Capteur ABS / ESP', 100, 350, /\babs\b|\besp\b/],
  vitre: ['Vitre électrique ou serrure', 100, 300, /vitre electrique|leve.?vitre|raam ?mechanisme|serrure|slot\b/], cle: ['Deuxième clé', 100, 280, /cle\b|sleutel/],
  interieur: ['Intérieur (siège, ciel de toit, odeur)', 50, 300, /siege|ciel de toit|interieur|zetel/], entretien: ['Entretien en retard', 120, 260, /entretien|vidange|onderhoud/], autre: ['Autre réparation', 100, 400, /$^/],
};
const BAD = '(?:hs|h\\.s|a (?:refaire|changer|remplacer|prevoir|reparer|revoir|faire)|en panne|casse\\w*|fissure\\w*|abime\\w*|use[es]*|usage?s? |defectueu\\w*|defect|kapot|stuk|versleten|te (?:vervangen|herstellen|doen)|moet\\w* (?:vervangen|hersteld)|ne (?:marche|fonctionne) (?:pas|plus)|allume\\w*|brandt)';

/** Sans IA : pièce nommée + mot de défaut tout près. Moins fin qu'une vraie lecture, mais jamais inventé : la phrase est gardée. */
export function simpleRepairs(text: string): Repair[] {
  const out: Repair[] = [];
  for (const s of text.split(/[.!?\n;•]+|<br/).map(x => x.trim()).filter(Boolean)) {
    const t = norm(s);
    for (const [id, [label, min, max, re, grave]] of Object.entries(REPAIRS)) {
      if (id === 'autre' || out.some(x => x.id === id)) continue;
      const r = new RegExp(`(?:${re.source})(?:\\s+\\S+){0,4}?\\s+${BAD}|\\b${BAD}\\s+(?:\\S+\\s+){0,3}(?:${re.source})`);
      const always = (['accident', 'fuite_huile', 'joint_culasse', 'rouille', 'voyant_moteur', 'symptome', 'demarrage'].includes(id) ? re.test(id === 'accident' ? t.replace(/motorschade/g, ' ') : t) : id === 'moteur' && /motorschade|motor schade|degats? (?:au )?moteur/.test(t)) && !/\b(?:jamais|non|pas|aucune?|sans|geen|zonder|nooit|niet|neuf|neuve|nieuwe?|remplace\w*|refait\w*|vervangen)\b/.test(t);
      if (always || (r.test(t) && !/\b(?:pas|rien|aucune?|geen|niets) (?:a |de |d )?(?:\w+ )?(?:prevoir|refaire|faire|reparer|defaut|te doen)\b/.test(t))) out.push({ id, label, min, max, quote: s.slice(0, 140), src: 'texte', grave: !!grave });
    }
  }
  return out;
}

/** Réponse de l'IA contrôlée par le code : pièce connue, phrase VRAIMENT présente dans l'annonce, prix du tableau. */
export function checkRepairs(raw: unknown, text: string, src: 'texte' | 'photo'): Repair[] {
  const t = norm(text).replace(/[^a-z0-9]+/g, ' '), out: Repair[] = [];
  for (const r of Array.isArray(raw) ? raw as Array<Record<string, unknown>> : []) {
    const id = String(r['id'] ?? ''), c = REPAIRS[id], quote = String(r['phrase'] ?? r['vu'] ?? '').trim().slice(0, 160), q = norm(quote).replace(/[^a-z0-9]+/g, ' ').trim();
    if (!c || quote.length < 4 || out.some(x => x.id === id && id !== 'autre') || (src === 'texte' && (q.length < 5 || !t.includes(q)))) continue;
    out.push({ id, label: id === 'autre' ? String(r['nom'] ?? c[0]).slice(0, 50) : c[0], min: c[1], max: c[2], quote, src, grave: !!c[4] && src === 'texte' });
  }
  return out.slice(0, 10);
}
export const sumRepairs = (l: Repair[]) => ({ min: l.reduce((s, r) => s + r.min, 0), max: l.reduce((s, r) => s + r.max, 0), mid: Math.round(l.reduce((s, r) => s + (r.min + r.max) / 2, 0) / 10) * 10 });

/** Zone de basses émissions de Bruxelles : depuis le 01/01/2026, diesel Euro 5 et moins et essence Euro 2 et moins n'y roulent plus. */
export function lezBanned(a: Pick<Ad, 'fuel' | 'year'>, euro?: string, sure?: boolean): boolean | null {
  const f = norm(a.fuel), n = Number(euro?.match(/[1-6]/)?.[0]) || null, diesel = /dies/.test(f);
  if (!diesel && !/ess|benz|petrol/.test(f)) return false;
  if (sure) return false;   // le site affiche « accès à toutes les zones »
  if (n) return diesel ? n <= 5 : n <= 2;
  if (!a.year) return null;
  return diesel ? (a.year < 2014 ? true : a.year <= 2015 ? null : false) : (a.year < 2000 ? true : a.year <= 2001 ? null : false);
}

const KM = (la: number, lo: number): number => { const R = 6371, r = Math.PI / 180, a = Math.sin((la - 50.8503) * r / 2) ** 2 + Math.cos(50.8503 * r) * Math.cos(la * r) * Math.sin((lo - 4.3517) * r / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 1.3); };
/** Km de route approximatifs depuis le centre de Bruxelles (jamais depuis son adresse). */
// Plus d'une annonce sur deux n'a pas de position : on la retrouve par le nom de la ville (19/12). La plus longue correspondance gagne (« louvain la neuve » avant « louvain »)
const TOWNS: Array<[string, number, number]> = `bruxelles/brussel/brussels 50.85 4.35|anderlecht 50.836 4.31|auderghem/oudergem 50.815 4.427|schaerbeek/schaarbeek 50.867 4.378|jette 50.878 4.326|uccle/ukkel 50.80 4.337|forest/vorst 50.81 4.318|ixelles/elsene 50.833 4.367|etterbeek 50.836 4.389|evere 50.87 4.403|molenbeek 50.855 4.328|laeken/laken 50.878 4.355|woluwe 50.84 4.43|ganshoren 50.871 4.31|berchem sainte agathe 50.864 4.292|koekelberg 50.863 4.331|saint gilles/sint gillis 50.828 4.345|dilbeek 50.848 4.26|asse 50.91 4.198|halle/hal 50.734 4.234|vilvoorde/vilvorde 50.928 4.429|zaventem 50.883 4.473|grimbergen 50.934 4.372|liedekerke 50.869 4.087|ninove 50.835 4.02|alost/aalst 50.938 4.04|termonde/dendermonde 51.028 4.101|lebbeke 51.005 4.134|malines/mechelen 51.026 4.478|louvain la neuve 50.668 4.612|louvain/leuven 50.88 4.70|tirlemont/tienen 50.807 4.938|aarschot 50.984 4.837|diest 50.989 5.05|anvers/antwerpen 51.219 4.402|borgerhout 51.212 4.437|hoboken 51.174 4.349|deurne 51.221 4.465|merksem 51.247 4.449|berchem 51.19 4.43|wilrijk 51.168 4.394|brasschaat 51.291 4.493|brecht 51.35 4.638|lier/lierre 51.131 4.57|boom 51.087 4.366|herentals 51.177 4.836|geel 51.162 4.991|mol 51.191 5.116|balen 51.168 5.17|turnhout 51.323 4.945|saint nicolas/sint niklaas 51.165 4.143|temse/tamise 51.128 4.213|beveren 51.212 4.256|lokeren 51.104 3.994|gand/gent 51.054 3.725|lievegem/waarschoot 51.15 3.60|eeklo 51.186 3.565|deinze 50.987 3.529|aalter 51.09 3.447|wetteren 51.005 3.883|audenarde/oudenaarde 50.845 3.604|renaix/ronse 50.747 3.60|zottegem 50.869 3.81|grammont/geraardsbergen 50.771 3.878|bruges/brugge 51.209 3.224|ostende/oostende 51.225 2.919|courtrai/kortrijk 50.828 3.265|roulers/roeselare 50.946 3.123|ingelmunster 50.92 3.255|hooglede 50.978 3.083|staden 50.975 3.015|tielt 51.0 3.327|waregem 50.889 3.427|ypres/ieper 50.851 2.886|menin/menen 50.797 3.121|izegem 50.914 3.213|torhout 51.065 3.10|mouscron/moeskroen 50.743 3.214|tournai/doornik 50.606 3.388|ath 50.63 3.777|enghien/edingen 50.694 4.04|soignies 50.579 4.071|mons/bergen 50.454 3.952|quaregnon 50.443 3.863|jemappes 50.448 3.889|la louviere 50.478 4.187|binche 50.411 4.165|charleroi 50.411 4.444|montignies sur sambre 50.407 4.474|gilly 50.424 4.479|jumet 50.443 4.426|souvret 50.447 4.35|courcelles 50.461 4.375|chatelet 50.404 4.525|gosselies 50.468 4.43|fleurus 50.483 4.55|nivelles/nijvel 50.598 4.328|braine l alleud 50.684 4.368|braine le comte 50.61 4.137|waterloo 50.717 4.398|wavre/waver 50.717 4.607|bousval 50.616 4.51|genappe 50.612 4.45|tubize 50.691 4.205|ottignies 50.665 4.567|jodoigne 50.723 4.868|gembloux 50.561 4.699|namur/namen 50.467 4.868|jambes 50.456 4.871|andenne 50.49 5.095|dinant 50.26 4.912|ciney 50.295 5.10|marche en famenne 50.227 5.344|nassogne 50.128 5.342|bastogne 50.0 5.715|arlon 49.684 5.816|libramont 49.92 5.38|tintigny 49.684 5.515|virton 49.568 5.533|huy/hoei 50.519 5.239|hannut 50.672 5.078|waremme 50.698 5.255|liege/luik 50.633 5.567|grace hollogne 50.64 5.50|seraing 50.60 5.51|herstal 50.664 5.63|ans 50.662 5.52|herve 50.64 5.794|verviers 50.589 5.863|dison 50.61 5.853|spa 50.492 5.864|eupen 50.63 6.031|vise 50.736 5.696|hasselt 50.93 5.338|genk 50.965 5.501|zonhoven 50.99 5.368|beringen 51.05 5.225|lommel 51.23 5.313|pelt/neerpelt/overpelt 51.22 5.42|bree 51.141 5.597|maaseik 51.096 5.784|maasmechelen 50.967 5.694|bilzen 50.873 5.518|tongres/tongeren 50.78 5.465|saint trond/sint truiden 50.817 5.186|schijndel 51.62 5.43`
  .split('|').flatMap(x => { const m = x.match(/^(.+) ([\d.]+) ([\d.]+)$/)!; return m[1]!.split('/').map((n): [string, number, number] => [n, Number(m[2]), Number(m[3])]); }).sort((a, b) => b[0].length - a[0].length);
const cityKm = (city?: string): number | null => { if (!city) return null; const c = ` ${city.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()} `, t = TOWNS.find(x => c.includes(` ${x[0]} `)); return t ? KM(t[1], t[2]) : null; };
export const roadKm = (f?: Pick<Fiche, 'lat' | 'lon' | 'city'>, city?: string): number | null => (f?.lat != null && f.lon != null && f.lat > 40 ? KM(f.lat, f.lon) : cityKm(f?.city) ?? cityKm(city));

export interface Delay { jours: number; why: string[] }
/** Temps pour la revendre : règle de calcul (pas une mesure), corrigée par ses vraies ventes dès qu'il en a 3. */
export function saleDelay(a: Pick<Ad, 'fuel' | 'year' | 'km'>, n: number, f: Fiche | undefined, repairs: Repair[], own?: number | null, parti?: number | null): Delay {
  let j = 24; const why: string[] = [], age = a.year ? new Date().getFullYear() - a.year : 10;
  const add = (d: number, w: string) => { j += d; why.push(w); };
  if (n >= 25) add(-4, 'modèle très demandé'); else if (n < 10) add(7, 'peu d\'annonces semblables');
  if (lezBanned(a, f?.euro, f?.lez)) add(21, 'interdite à Bruxelles (basses émissions)'); else if (/dies/i.test(a.fuel)) add(8, 'diesel, moins demandé en ville');
  if ((a.km ?? 0) > 180_000) add(8, 'beaucoup de kilomètres');
  if (age > 15) add(6, 'plus de 15 ans');
  if (/auto/i.test(f?.boite ?? '')) add(-3, 'boîte automatique recherchée');
  if (repairs.length) add(repairs.some(r => r.grave) ? 14 : 6, 'temps des réparations');
  const on = f?.since ? Math.floor((Date.now() - Date.parse(f.since)) / 86_400_000) : 0;
  if (on > 45) add(7, `en ligne depuis ${on} jours sans trouver preneur`);
  if (parti) { j = (j + parti) / 2; why.push(`annonces du même modèle parties en ${parti} jours environ`); }
  if (own) { j = (j + own) / 2; why.push(`tes ventes : ${own} jours en moyenne`); }
  return { jours: Math.round(Math.min(90, Math.max(10, j))), why };
}

/** Taxe de mise en circulation à Bruxelles, particuliers, 01/07/2026 → 30/06/2027 (Moniteur Automobile, tarifs officiels). Minimum 78,88 €.
 *  Avant le 20/12 : 80 € pour toutes les voitures ; une 100 kW de 5 ans coûte en réalité 317 €. */
const TMC: Array<[number, number]> = [[70, 78.88], [85, 157.76], [100, 634.89], [110, 1112.01], [120, 1589.14], [155, 3178.28], [Infinity, 6357.85]];
export function tmc(kw?: number, year?: number | null, fuel = '', firstReg?: string, now = new Date()): { eur: number; sure: boolean } {
  if (/^\s*(?:elec\w*|élec\w*)\s*$/i.test(fuel)) return { eur: 79, sure: true };
  const m = firstReg?.match(/(\d{1,2})[/-](\d{4})/), age = m ? now.getFullYear() - Number(m[2]) + (now.getMonth() + 1 - Number(m[1])) / 12 : year ? now.getFullYear() - year : 10;
  const pct = age < 1 ? 1 : age >= 9 ? 0.1 : 1 - Math.floor(age) / 10;
  return { eur: Math.round(Math.max(78.88, TMC.find(x => (kw ?? 0) <= x[0])![1] * pct)), sure: !!kw };
}
/** TVA sur la marge (21/121 de vente − achat) : due seulement par un vendeur inscrit. */
export const tvaMarge = (vente: number, achat: number): number => Math.max(0, Math.round((vente - achat) * 21 / 121));

export interface Cost { k: string; label: string; eur: number; why?: string }
/** Tous les frais entre l'achat et la vente, hors réparations. */
export function costLines(cfg: Pick<FlipCfg, 'frais' | 'garde' | 'assurance'>, jours: number, f?: Fiche, repairs: Repair[] = [], city?: string, a?: { year: number | null; fuel?: string }): Cost[] {
  const km = roadKm(f, city), d = km ?? 40, tow = cfg.garde === 'prive' || f?.roule === false || repairs.some(r => r.grave), l: Cost[] = [];
  l.push(tow ? { k: 'trajet', label: 'Transport sur plateau', eur: Math.round((100 + Math.max(0, d - 10) * 5) / 10) * 10, why: `${km == null ? 'distance inconnue, compté' : 'environ'} ${d} km` }
    : { k: 'trajet', label: 'Aller la chercher', eur: Math.round((15 + d * 0.15) / 5) * 5, why: `train + essence, ${km == null ? 'distance inconnue, compté' : 'environ'} ${d} km` });
  if (cfg.garde === 'rue') {
    const t = tmc(f?.kw, a?.year, a?.fuel, f?.firstReg), big = Number(f?.cc?.replace(/\s/g, '').replace(',', '.').match(/[\d.]+/)?.[0] ?? 0), L = big > 50 ? big / 1000 : big;
    l.push({ k: 'plaque', label: 'Plaque et taxe de mise en circulation', eur: 30 + t.eur, why: t.sure ? `30 € + ${t.eur} € à Bruxelles pour ${f!.kw} kW et son âge` : `30 € + ${t.eur} € à Bruxelles, puissance inconnue : minimum compté` });
    l.push({ k: 'assurance', label: 'Assurance et taxe de roulage', eur: Math.round((cfg.assurance + (L > 1.35 ? 25 : 15)) * Math.max(1, jours / 30)), why: `environ ${jours} jours, montant indicatif` });
  }
  l.push({ k: 'papiers', label: 'Contrôle technique et Car-Pass pour la vente', eur: 91 });
  l.push({ k: 'prepa', label: 'Nettoyage, photos et annonce', eur: 60 });
  const ext = f ? hiddenFees(f.text) : [], from = foreign(f);
  for (const x of ext) l.push({ k: `vendeur${x.eur}`, label: x.label, eur: x.eur, why: `« ${x.quote} »` });
  if (from) l.push({ k: 'import', label: `Papiers d'une voiture ${from}`, eur: 250, why: 'certificat de conformité et contrôle complet, montant indicatif' });
  if (cfg.frais) l.push({ k: 'imprevus', label: 'Réserve pour imprévus', eur: cfg.frais });
  return l;
}
export const sumCosts = (l: Cost[]) => l.reduce((s, x) => s + x.eur, 0);

export interface Verdict { k: 'oui' | 'negocier' | 'verifier' | 'non'; titre: string; why: string }
