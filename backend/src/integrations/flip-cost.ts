// ACHAT-REVENTE (18/12 soir, Kouider : « de vraies analyses : prix de vente conseillé, vrai bénéfice, temps, déplacement, assurance en
// attendant, papiers, défauts et combien ça va me coûter »). Calculs purs, sans réseau (testés par flip.test.ts).
// Montants belges 2026 relevés le 18/12/2026 : contrôle occasion + Car-Pass ≈ 91 € (Touring), plaque 30 € (DIV), taxe de mise en circulation
// Bruxelles ≈ 80 € minimum (voiture de plus de 9 ans), RC 300-550 €/an, plateau ≈ 100 € pour 10 km et 300 € pour 50 km.
// Réparations = fourchettes INDICATIVES d'un garage indépendant, toujours montrées comme telles : un devis décide.
import type { Ad, FlipCfg } from './flip-core.js';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ');

/** Ce que la page de l'annonce dit, sans nom ni numéro du vendeur. */
export interface Fiche {
  text: string; photos: string[]; lat?: number; lon?: number; city?: string; kw?: number; hp?: number; boite?: string; euro?: string; owners?: number;
  carnet?: boolean; entretien?: string; carpass?: string; median?: number; since?: string; views?: number; saves?: number; accident?: 'non' | 'repare' | 'oui';
  roule?: boolean; garantie?: string; equip?: string[]; firstReg?: string; couleur?: string; portes?: number; reserve?: boolean;
}
export interface Repair { id: string; label: string; min: number; max: number; quote: string; src: 'texte' | 'photo'; grave: boolean }
export interface Report { repairs: Repair[]; plus: string[]; done: string[]; questions: string[]; ct?: string; resume?: string; by: 'ia' | 'simple'; photos: number; at: string }

type Cat = [label: string, min: number, max: number, pattern: RegExp, grave?: boolean];
export const REPAIRS: Record<string, Cat> = {
  moteur: ['Moteur à réparer ou à remplacer', 1200, 3000, /moteur|motor(?!kap)/, true], joint_culasse: ['Joint de culasse', 800, 1800, /joint de culasse|koppakking/, true],
  boite: ['Boîte de vitesses', 900, 2200, /boite(?: de vitesses?)?|versnellingsbak/, true], turbo: ['Turbo', 700, 1500, /turbo/, true],
  embrayage: ['Embrayage', 500, 1100, /embrayage|koppeling/], distribution: ['Courroie ou chaîne de distribution', 450, 850, /distribution|distributie/],
  injecteurs: ['Injecteurs', 300, 1000, /injecteurs?|injectoren/], catalyseur: ['Catalyseur ou filtre à particules', 350, 1000, /catalyseur|katalysator|fap\b|filtre a particules|roetfilter/],
  echappement: ['Échappement', 150, 450, /echappement|uitlaat|pot d echappement/], freins: ['Freins', 150, 400, /freins?|plaquettes|disques|remmen|remblokken/],
  pneus: ['Pneus', 180, 360, /pneus?|banden/], amortisseurs: ['Amortisseurs', 300, 650, /amortisseurs?|schokdempers/], triangles: ['Train avant (triangles, rotules)', 180, 450, /triangles?|rotules?|silent ?blocs?|draagarm/],
  roulement: ['Roulement de roue', 130, 300, /roulements?|wiellager/], direction: ['Direction assistée', 300, 900, /direction assistee|cremaillere|stuurbekrachtiging/],
  batterie: ['Batterie', 80, 160, /batterie|accu\b|batterij/], demarreur: ['Démarreur', 180, 420, /demarreur|startmotor/], alternateur: ['Alternateur', 220, 500, /alternateur|dynamo/],
  clim: ['Climatisation', 90, 600, /clim(?:atisation)?\b|airco/], pare_brise: ['Pare-brise', 100, 450, /pare.?brise|voorruit/], phare: ['Phare ou rétroviseur', 70, 280, /phares?|retroviseurs?|koplamp|spiegel/],
  carrosserie: ['Carrosserie (bosse, griffes, peinture)', 150, 600, /carrosserie|griffes?|rayures?|bosses?|pare.?chocs?|portiere|krassen|deuk(?:en|je)?|bumper|lakschade/],
  accident: ['Suite d\'accident', 600, 2500, /accidentee?|schade|choc (?:avant|arriere)/, true], rouille: ['Rouille', 200, 900, /rouille|corrosion|roest/],
  fuite_huile: ['Fuite d\'huile', 150, 600, /fuite d? ?huile|perd de l huile|olielek|lekt olie/], refroidissement: ['Radiateur ou fuite d\'eau', 150, 500, /radiateur|liquide de refroidissement|surchauffe|waterpomp|pompe a eau/],
  voyant_moteur: ['Voyant moteur allumé', 100, 600, /voyant moteur|motorlampje|check engine/], airbag: ['Voyant airbag', 100, 400, /voyant airbag|airbaglampje/], abs: ['Capteur ABS / ESP', 100, 350, /\babs\b|\besp\b/],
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
      const always = ['accident', 'fuite_huile', 'joint_culasse', 'rouille'].includes(id) && re.test(t) && !/\b(?:jamais|non|pas|aucune?|sans|geen|zonder|nooit|niet|neuf|neuve|nieuwe?|remplace\w*|refait\w*|vervangen)\b/.test(t);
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
export function lezBanned(a: Pick<Ad, 'fuel' | 'year'>, euro?: string): boolean | null {
  const f = norm(a.fuel), n = Number(euro?.match(/[1-6]/)?.[0]) || null, diesel = /dies/.test(f);
  if (!diesel && !/ess|benz|petrol/.test(f)) return false;
  if (n) return diesel ? n <= 5 : n <= 2;
  if (!a.year) return null;
  return diesel ? (a.year < 2014 ? true : a.year <= 2015 ? null : false) : (a.year < 2000 ? true : a.year <= 2001 ? null : false);
}

const KM = (la: number, lo: number): number => { const R = 6371, r = Math.PI / 180, a = Math.sin((la - 50.8503) * r / 2) ** 2 + Math.cos(50.8503 * r) * Math.cos(la * r) * Math.sin((lo - 4.3517) * r / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 1.3); };
/** Km de route approximatifs depuis le centre de Bruxelles (jamais depuis son adresse). */
export const roadKm = (f?: Pick<Fiche, 'lat' | 'lon'>): number | null => (f?.lat != null && f.lon != null && f.lat > 40 ? KM(f.lat, f.lon) : null);

export interface Delay { jours: number; why: string[] }
/** Temps pour la revendre : règle de calcul (pas une mesure), corrigée par ses vraies ventes dès qu'il en a 3. */
export function saleDelay(a: Pick<Ad, 'fuel' | 'year' | 'km'>, n: number, f: Fiche | undefined, repairs: Repair[], own?: number | null): Delay {
  let j = 24; const why: string[] = [], age = a.year ? new Date().getFullYear() - a.year : 10;
  const add = (d: number, w: string) => { j += d; why.push(w); };
  if (n >= 25) add(-4, 'modèle très demandé'); else if (n < 10) add(7, 'peu d\'annonces semblables');
  if (lezBanned(a, f?.euro)) add(21, 'interdite à Bruxelles (basses émissions)'); else if (/dies/i.test(a.fuel)) add(8, 'diesel, moins demandé en ville');
  if ((a.km ?? 0) > 180_000) add(8, 'beaucoup de kilomètres');
  if (age > 15) add(6, 'plus de 15 ans');
  if (/auto/i.test(f?.boite ?? '')) add(-3, 'boîte automatique recherchée');
  if (repairs.length) add(repairs.some(r => r.grave) ? 14 : 6, 'temps des réparations');
  const on = f?.since ? Math.floor((Date.now() - Date.parse(f.since)) / 86_400_000) : 0;
  if (on > 45) add(7, `en ligne depuis ${on} jours sans trouver preneur`);
  if (own) { j = (j + own) / 2; why.push(`tes ventes : ${own} jours en moyenne`); }
  return { jours: Math.round(Math.min(90, Math.max(10, j))), why };
}

export interface Cost { k: string; label: string; eur: number; why?: string }
/** Tous les frais entre l'achat et la vente, hors réparations. */
export function costLines(cfg: Pick<FlipCfg, 'frais' | 'garde' | 'assurance'>, jours: number, f?: Fiche, repairs: Repair[] = []): Cost[] {
  const km = roadKm(f), d = km ?? 40, tow = cfg.garde === 'prive' || f?.roule === false || repairs.some(r => r.grave), l: Cost[] = [];
  l.push(tow ? { k: 'trajet', label: 'Transport sur plateau', eur: Math.round((100 + Math.max(0, d - 10) * 5) / 10) * 10, why: `${km == null ? 'distance inconnue, compté' : 'environ'} ${d} km` }
    : { k: 'trajet', label: 'Aller la chercher', eur: Math.round((15 + d * 0.15) / 5) * 5, why: `train + essence, ${km == null ? 'distance inconnue, compté' : 'environ'} ${d} km` });
  if (cfg.garde === 'rue') {
    l.push({ k: 'plaque', label: 'Plaque et taxe de mise en circulation', eur: 110, why: '30 € + environ 80 € à Bruxelles' });
    l.push({ k: 'assurance', label: 'Assurance et taxe de roulage', eur: Math.round((cfg.assurance + 10) * Math.max(1, jours / 30)), why: `environ ${jours} jours` });
  }
  l.push({ k: 'papiers', label: 'Contrôle technique et Car-Pass pour la vente', eur: 91 });
  l.push({ k: 'prepa', label: 'Nettoyage, photos et annonce', eur: 60 });
  if (cfg.frais) l.push({ k: 'imprevus', label: 'Réserve pour imprévus', eur: cfg.frais });
  return l;
}
export const sumCosts = (l: Cost[]) => l.reduce((s, x) => s + x.eur, 0);

export interface Verdict { k: 'oui' | 'negocier' | 'verifier' | 'non'; titre: string; why: string }
