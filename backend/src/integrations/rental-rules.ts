/**
 * CONDITIONS DE LOCATION, UN SEUL RÉGLAGE (18/12/2026, Kouider : « si un jour on change nos conditions, ça doit changer partout, même sur le site »).
 * Source unique : site_settings(id=1).content.rules = { min_age, passport, cars: { <id>: { name, min_age?, passport? } } } — le site lit la même.
 * Les textes restent écrits avec la règle d'origine (35 ans, passeport conservé) : ruleText() les adapte au moment de l'affichage.
 */
import { supabase } from './supabase.js';
import { kvGet, kvSet } from './app-store.js';
import { effectiveCond, type OfferCond, type TypeConds } from './partner-cond.js';
import { ORIGIN, daysTxt, agenciesPrompt, agencyOf, carPlace, cleanCond, condDiff, condIsOrigin, condLines, condText, deCity, openAgencies, phoneShow, setAgencyState, withPay, type Agency, type Cond, type CondPatch } from './agencies-core.js';

export interface CarRule { name: string; min_age?: number; passport?: boolean; cond?: CondPatch }   // 27/12 : cond = caution, acompte, kilomètres… pour CETTE voiture
export interface RentalRules { min_age: number; passport: boolean; cars: Record<string, CarRule>; cond?: CondPatch }
export const DEFAULT_RULES: RentalRules = { min_age: 35, passport: true, cars: {} };
type Lang = 'fr' | 'en' | 'ar';

// 20/12 : conditions des partenaires pour LEURS voitures (offre > partenaire « véhicules ») — entre l'exception PARC et la ville
let pcars = new Map<string, OfferCond & { name: string }>();
let names = new Map<string, string>();   // nom des voitures, seulement quand plusieurs villes sont ouvertes
/** Numéro WhatsApp de FIK écrit dans les textes ; changé dans les réglages du site → il suit partout. */
const FIK_WA = '32466311469';
let mainWa = FIK_WA, mainAddr = '', mainEmail = '', oldWa: string[] = [];
const FIK_EMAIL = 'contact@fikconciergerie.com';
export const OLD_WA_KEY = 'wa:own:old';
let cur: RentalRules = DEFAULT_RULES, at = 0, busy: Promise<RentalRules> | null = null;
const ageOk = (v: unknown): number | undefined => { const n = Math.round(Number(v)); return v != null && v !== '' && n >= 18 && n <= 80 ? n : undefined; };

export function cleanRules(raw: unknown): RentalRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RentalRules>;
  const cars: Record<string, CarRule> = {};
  for (const [id, c] of Object.entries(r.cars ?? {})) {
    const min_age = ageOk(c?.min_age), passport = typeof c?.passport === 'boolean' ? c.passport : undefined, cc = cleanCond(c?.cond), has = Object.keys(cc).length > 0;
    if (min_age !== undefined || passport !== undefined || has) cars[id] = { name: String(c.name ?? ''), ...(min_age !== undefined ? { min_age } : {}), ...(passport !== undefined ? { passport } : {}), ...(has ? { cond: cc } : {}) };
  }
  const cond = cleanCond(r.cond);
  return { min_age: ageOk(r.min_age) ?? 35, passport: r.passport !== false, cars, ...(Object.keys(cond).length ? { cond } : {}) };
}

/** Conditions des partenaires pour leurs voitures : offre > partenaire « véhicules ». */
async function partnerCars(): Promise<Map<string, OfferCond & { name: string }>> {
  const ps = JSON.parse((await kvGet('partners:v1')) ?? '[]') as Array<{ cond?: TypeConds; offers?: Array<{ type: 'vehicle'; title: string; car_id?: string | null; cond?: OfferCond | null }> }>;
  const m = new Map<string, OfferCond & { name: string }>();
  for (const p of ps) for (const o of p.offers ?? []) if (o.car_id && o.type === 'vehicle') { const c = effectiveCond(p, o); if (Object.keys(c).length) m.set(o.car_id, { ...c, name: o.title }); }
  return m;
}
/** 20/12 : après un changement chez un partenaire → Dzaryx ET le site (site_settings.content.partner_rules, à côté de « rules » qu'on ne touche pas). */
export async function syncPartnerRules(): Promise<void> {
  const m = await partnerCars();
  const { data, error: e1 } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (e1) throw new Error(e1.message);   // lecture ratée = on n'écrit rien
  const out = Object.fromEntries([...m].map(([id, { name, min_age, passport, ...cond }]) => [id, { name, ...(min_age != null ? { min_age } : {}), ...(passport != null ? { passport } : {}), ...(Object.keys(cond).length ? { cond } : {}) }]));
  pcars = m;
  if (JSON.stringify((data?.content as { partner_rules?: unknown } | null)?.partner_rules ?? {}) === JSON.stringify(out)) return;   // rien n'a changé : pas d'écriture
  const { error } = await supabase.from('site_settings').update({ content: { ...((data?.content as object) ?? {}), partner_rules: out } }).eq('id', 1);
  if (error) throw new Error(error.message);
  pcars = m; await kvSet('nightguard:site', '', 60).catch(() => {});
}
/** Relit la base (au plus 1×/min). Base injoignable → on garde les dernières règles connues. */
export async function loadRules(force = false): Promise<RentalRules> {
  if (!force && Date.now() - at < 60_000) return cur;
  return busy ??= (async () => {
    try {
      const { data, error } = await supabase.from('site_settings').select('content, whatsapp, address, email').eq('id', 1).single();
      if (!error) {
        mainWa = String((data as { whatsapp?: string } | null)?.whatsapp ?? '').replace(/\D/g, '') || FIK_WA;
        const d = data as { address?: string; email?: string } | null, ad = String(d?.address ?? '').trim(), em = String(d?.email ?? '').trim();
        mainAddr = ad && !/Derbouz Draoua/i.test(ad) ? ad : ''; mainEmail = em && em !== FIK_EMAIL ? em : '';
        try { oldWa = JSON.parse((await kvGet(OLD_WA_KEY)) ?? '[]') as string[]; } catch { /* on garde la liste connue */ }
        const ph = (data?.content as { phones?: Array<{ number?: string }> } | null)?.phones; morePhones = Array.isArray(ph) ? ph.map(p => String(p?.number ?? '')) : [];
        cur = cleanRules((data?.content as { rules?: unknown } | null)?.rules);
        setAgencyState((data?.content as { agencies?: unknown } | null)?.agencies);   // 19/12 : villes ouvertes
        try { pcars = await partnerCars(); } catch { /* partenaires illisibles : on garde les dernières conditions connues */ }
        if (openAgencies().length || pcars.size) { const { data: l } = await supabase.from('cars').select('id, name'); if (l) names = new Map((l as Array<{ id: string; name: string }>).map(c => [c.id, c.name])); }
      }
      at = Date.now();
    } catch { at = Date.now(); } finally { busy = null; }
    return cur;
  })();
}
/** Règles en mémoire (les textes sont faits sans attendre) ; relues en arrière-plan. */
export function rules(): RentalRules { if (Date.now() - at >= 60_000) void loadRules(); return cur; }
/** Tests seulement. */
export function useRulesForTest(r: RentalRules, wa = FIK_WA, home: { address?: string; email?: string; old?: string[] } = {}): void { cur = r; mainWa = wa; mainAddr = home.address ?? ''; mainEmail = home.email ?? ''; oldWa = home.old ?? []; at = Date.now() + 3600_000; }

export const minAgeFor = (carId?: string | null, r = rules()): number => (carId ? r.cars[carId]?.min_age ?? pcars.get(carId)?.min_age ?? agencyOf(carId)?.min_age : undefined) ?? r.min_age;
export const passportFor = (carId?: string | null, r = rules()): boolean => (carId ? r.cars[carId]?.passport ?? pcars.get(carId)?.passport ?? agencyOf(carId)?.passport : undefined) ?? r.passport;
/** Tests seulement. */
export function usePartnerCarsForTest(m: Record<string, OfferCond & { name: string }>): void { pcars = new Map(Object.entries(m)); }
/** Voiture connue seulement par son nom (bon écrit à la main). */
export const carRuleId = (name?: string | null, r = rules()): string | undefined => Object.entries(r.cars).find(([, c]) => c.name && c.name.trim().toLowerCase() === String(name ?? '').trim().toLowerCase())?.[0]
  ?? [...names].find(([, n]) => n.trim().toLowerCase() === String(name ?? '').trim().toLowerCase())?.[0];
/** L'âge le plus bas accepté, toutes voitures confondues : en dessous, c'est non pour tout. */
export const minAgeAny = (r = rules()): number => Math.min(r.min_age, ...Object.values(r.cars).map(c => c.min_age ?? r.min_age), ...openAgencies().map(a => a.min_age ?? r.min_age), ...[...pcars].filter(([id]) => r.cars[id]?.min_age == null && pcars.get(id)!.min_age != null).map(([, c]) => c.min_age!));
/** Trop jeune pour la règle générale, mais pas pour ces voitures-là. */
export const carsForAge = (age: number, r = rules()): CarRule[] => [...Object.values(r.cars), ...[...pcars].filter(([id, c]) => r.cars[id]?.min_age == null && c.min_age != null).map(([, c]) => ({ name: c.name, min_age: c.min_age!, ...(c.passport != null ? { passport: c.passport } : {}) })), ...openAgencies().filter(a => a.min_age != null).map(a => ({ name: `les voitures ${deCity(a.city)}`, min_age: a.min_age!, ...(a.passport != null ? { passport: a.passport } : {}) }))].filter(c => (c.min_age ?? r.min_age) <= age);
export const onlySomeCars = (age: number | null | undefined, r = rules()): boolean => age != null && age < r.min_age && age >= minAgeAny(r);

/** Adapte un texte écrit avec la règle d'origine (35 ans, passeport conservé). Règle d'origine = texte inchangé. */
export function applyRules(s: string, age: number, passport: boolean): string {
  let t = s;
  if (age !== 35) t = t
    .replace(/(^|[^\d.,])35(?=\s*(?:ans|سنة|years|-year|or over|minimum|min\b))/gi, `$1${age}`)
    .replace(/((?:\bage|aged|at least|under|âge|السن|عمر|[<≥>]=?)[^\d\n]{0,30}?)35(?!\d)/gi, `$1${age}`);
  if (!passport) t = t
    .replace(/((?:le|votre)\s+)?(passeport)(?:\s+physique|\s+ou\s[^.;:]{0,40}?)?(?:\s+du\s+locataire)?\s+(?:est\s+|sera\s+)?conserv[ée]{1,2}(?![a-zà-ÿ])[^.;)\n•`]*/gi,
      (_m, art: string | undefined, p: string) => `${art ?? ''}${p} ${art ? 'est ' : ''}vérifié puis rendu tout de suite`)
    .replace(/((?:your|the)\s+)?(passport)\s+(?:is\s+)?kept[^.\n]*/gi, (_m, art: string | undefined, p: string) => `${art ?? ''}${p} ${art ? 'is ' : ''}checked and returned right away`)
    .replace(/يُ?حفظ (?:ال)?جواز[^.؛\n]*/g, 'يُرجع الجواز مباشرة بعد التحقق منه');
  return t;
}
/** Conditions en vigueur (caution, acompte, durée…) d'une voiture : celles de sa ville, sinon les conditions générales. L'Algérie suit les conditions générales. */
export const condOf = (a?: Agency | null, r = rules()): Cond => withPay({ ...ORIGIN, ...(!a || a.country === 'DZ' ? r.cond : {}), ...a?.cond });
export const condFor = (carId?: string | null, r = rules()): Cond => { const { min_age: _a, passport: _p, name: _n, ...c } = (carId && pcars.get(carId)) || { name: '' }; return withPay({ ...condOf(agencyOf(carId), r), ...c, ...(carId ? r.cars[carId]?.cond : {}) }); };
const carIds = (r: RentalRules): string[] => [...new Set([...Object.keys(r.cars), ...pcars.keys()])];
/** 27/12 : une voiture au moins demande une caution → on ne dit plus « aucune caution » sans savoir laquelle. */
export const anyDeposit = (r = rules()): boolean => [null, ...carIds(r)].some(id => condFor(id, r).deposit > 0) || openAgencies().some(a => condOf(a, r).deposit > 0);
/** Voitures qui ont leurs propres conditions (pubs : une vidéo sur elle ne doit pas promettre la règle générale). */
export const ownCondCars = (r = rules()): Array<{ id: string; name: string; cond: Cond; min_age: number }> => carIds(r).map(id => ({ id, name: r.cars[id]?.name || pcars.get(id)?.name || '', cond: condFor(id, r), min_age: minAgeFor(id, r) })).filter(c => c.name);
/** Ce qu'une voiture suivrait sans son propre réglage (partenaire, ville, général) + ce qui est réglé pour elle. */
export async function carConditions(id: string): Promise<{ own: { min_age: number | null; passport: boolean | null; cond: CondPatch }; base: { min_age: number; passport: boolean; cond: Cond }; from: string }> {
  const r = await loadRules(true), x = r.cars[id], cars = { ...r.cars }; delete cars[id]; const b = { ...r, cars };
  return { own: { min_age: x?.min_age ?? null, passport: x?.passport ?? null, cond: x?.cond ?? {} }, base: { min_age: minAgeFor(id, b), passport: passportFor(id, b), cond: condFor(id, b) }, from: pcars.has(id) ? 'Comme son partenaire' : agencyOf(id) ? 'Comme sa ville' : 'Comme les autres' };
}
/** Numéro WhatsApp à donner au client : celui de la ville, sinon celui de FIK. */
export const waFor = (carId?: string | null): string => { rules(); return agencyOf(carId)?.whatsapp || mainWa; };
let morePhones: string[] = [];   // 26/12 : les autres numéros affichés sur le site
/** 26/12 : numéro à FIK (l'actuel, l'ancien, celui d'une agence), jamais un client. */
export const isOwnWa = (phone: string): boolean => { const n = String(phone ?? '').replace(/\D/g, '').slice(-9); rules(); return n.length === 9 && [FIK_WA, mainWa, ...oldWa, ...morePhones, ...openAgencies().map(a => a.whatsapp ?? '')].some(x => x.slice(-9) === n); };
/** 26/12 : adresse et email changés dans MA SOCIÉTÉ → les textes écrits avec ceux d'origine suivent. */
export function homeText(s: string): string {
  let t = s;
  if (mainAddr) t = t
    .replace(/(?:rue|Rue) Derbouz Draoua,? Houari(?:,\s*Hay Badr)?(?:\s*\(Oran\)|,\s*Oran(?: 31300)?)?(?:,\s*(?:Alg[ée]rie|Algeria|Argelia))?/g, '\u0001')
    .replace(/(ADRESSE EXACTE ?: ?)Hay Badr, Oran, Algérie/g, '$1\u0001').replace(/(R[ée]cup[ée]ration agence ?: ?)Hay Badr, Oran/g, '$1\u0001')
    .replace(/(Agence Fik Conciergerie — )Hay Badr, Oran/g, '$1\u0001')
    .replace(/https:\/\/maps\.google\.com\/maps\?q=M8GM%2BQMV\+Oran\+Algeria/g, `https://maps.google.com/maps?q=${encodeURIComponent(mainAddr)}`)
    .replace(/(agence)(?: Fik Conciergerie)?(?: —| de| à)? \(?Hay Badr\)?(?:,? \(?Oran\)?)?/gi, "$1 d'Oran").replace(/(agence|retrait) \(Hay Badr\)/gi, "$1 d'Oran").replace(/Hay Badr agency/g, 'Oran agency')
    .replace(/(وكال(?:ة|ت\S*)) (?:في |ب)?حي بدر(?:\s*\(وهران\)|، وهران)?/g, '$1 في وهران').replace(/^Hay Badr, Oran, Algérie$/, '\u0001')
    .split('\u0001').join(mainAddr);
  return mainEmail ? t.split(FIK_EMAIL).join(mainEmail) : t;
}
export const waShow = (carId?: string | null): string => phoneShow(waFor(carId));
const waText = (s: string, carId?: string | null): string => { const w = waFor(carId); return w === FIK_WA ? s : s.replace(/(wa\.me\/)32466311469/g, `$1${w}`).replace(/\+?32 ?466 ?31 ?14 ?69/g, phoneShow(w)); };
const home = (s: string, carId?: string | null): string => agencyOf(carId) ? s : homeText(s);
export const ruleText = (s: string, carId?: string | null): string => home(waText(carPlace(condText(applyRules(s, minAgeFor(carId), passportFor(carId)), condFor(carId)), carId), carId), carId);


/** « Clio 4 dès 25 ans (passeport conservé) » — vide s'il n'y a pas d'exception. */
export function exceptionsText(lang: Lang = 'fr', r = rules()): string {
  // 20/12 : les conditions des partenaires pour leurs voitures comptent aussi (l'exception PARC passe avant)
  const all: Array<CarRule & { diff: string }> = carIds(r).map(id => { const c = r.cars[id], pc = pcars.get(id); return { diff: condDiff(condFor(id, r), condOf(agencyOf(id), r), lang).map(l => l.replace(/\.$/, '')).join(', '), name: c?.name || pc?.name || '', ...((c?.min_age ?? pc?.min_age) != null ? { min_age: c?.min_age ?? pc?.min_age } : {}), ...((c?.passport ?? pc?.passport) != null ? { passport: c?.passport ?? pc?.passport } : {}) }; });
  const l = all.filter(c => c.name && ((c.min_age ?? r.min_age) !== r.min_age || (c.passport ?? r.passport) !== r.passport || c.diff)).map(c => {
    const a = c.min_age ?? r.min_age, p = c.passport ?? r.passport;
    if (a === r.min_age && p === r.passport) return `${c.name}${lang === 'fr' ? ' :' : ':'} ${c.diff}`;
    const more = c.diff ? `, ${c.diff}` : '';
    return lang === 'ar' ? `${c.name}: ابتداءً من ${a} سنة (${p ? 'يُحفظ الجواز خلال الكراء' : 'يُرجع الجواز بعد التحقق'})${more}`
      : lang === 'en' ? `${c.name}: from age ${a} (passport ${p ? 'kept during the rental' : 'checked and returned'})${more}`
        : `${c.name} : dès ${a} ans (passeport ${p ? 'conservé pendant la location' : 'vérifié puis rendu'})${more}`;
  });
  return l.join(lang === 'ar' ? '، ' : ' ; ');
}
/** Bloc ajouté aux cerveaux qui répondent aux clients. */
export function rulesPrompt(): string {
  const r = rules(), x = exceptionsText('fr', r);
  return `RÈGLE EN VIGUEUR (elle passe avant tout autre texte) : âge minimum ${r.min_age} ans ; passeport ${r.passport ? 'conservé pendant la location' : 'vérifié puis rendu tout de suite'}. UN SEUL conducteur par location, celui du contrat : jamais de deuxième conducteur, même la famille (Kouider 27/12). EN CAS DE PANNE : on dépanne le client et on remplace la voiture (Kouider 31/12) ; ne dis rien sur le délai ni sur qui paie. Voiture rendue PLUS TÔT : les jours non utilisés sont remboursés. Voiture qui ne plaît pas à l'arrivée : on trouve une solution et on la change SEULEMENT si une autre est libre à ce moment-là, sans jamais promettre qu'il y en aura une (Kouider 29/12). ${condFor(null, r).advance ? 'ANNULATION par le client : acompte rendu s\'il annule au moins 3 jours avant le départ, plus rendu ensuite (Kouider 29/12). ' : ''}PERMIS ALGÉRIEN : accepté, en cours de validité. VENTE de la voiture d'un client : la commission dépend de la voiture, c'est Kouider qui la fixe → jamais un chiffre ni un pourcentage, « on vous donne le montant exact avant de commencer ». PAIEMENT : ${r.cond?.pay === 'free' ? 'le client paie comme il veut, en espèces à l\'arrivée (euros ou dinars), par virement bancaire instantané, ou un peu des deux ; AUCUN acompte obligatoire. Taux de change euros/dinars, carte, chèque, PayPal' : 'l\'acompte par virement bancaire instantané, le reste en espèces à l\'arrivée à Oran, en euros OU en dinars, au choix du client (Kouider 29/12). Taux de change euros/dinars, carte, chèque, PayPal, tout en virement'} : jamais dire oui ni non, on lui confirme ce point. Annulation avant le départ : aucune règle écrite → on lui confirme ce point.`
    + (x ? `\nEXCEPTIONS PAR VOITURE : ${x}. Le client parle d'une de ces voitures → donne SES conditions à elle, pas les générales.${minAgeAny(r) < r.min_age ? ` Un conducteur de ${minAgeAny(r)} à ${r.min_age - 1} ans n'est PAS refusé : il peut louer seulement les voitures qui acceptent son âge (sans jamais promettre qu'elles sont libres). En dessous de ${minAgeAny(r)} ans : refus poli.` : ''}` : '')
    + (condIsOrigin(condFor(null, r)) ? '' : `\nCONDITIONS GÉNÉRALES EN VIGUEUR (elles passent avant tout autre texte) : ${condLines(condFor(null, r)).join(' ')}`)
    + agenciesPrompt(r, id => names.get(id) ?? '', a => condOf(a, r));
}
/** Pour Kouider : ce que cet âge permet. Vide si la règle générale suffit. */
export const ageNote = (age: number | null | undefined): string => onlySomeCars(age)
  ? `⚠️ ${age} ans : trop jeune pour la plupart des voitures (${rules().min_age} ans), mais 👉 à lui proposer : ${carsForAge(age!).map(c => `${c.name}${(c.passport ?? rules().passport) ? ' (passeport gardé)' : ''}`).join(', ')}. Vérifie d'abord qu'elle est libre à ses dates.` : '';

async function save(next: RentalRules): Promise<RentalRules> {
  const { data, error: e1 } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (e1) throw new Error(e1.message);   // lecture ratée = on n'écrit rien (sinon les autres réglages du site seraient effacés)
  const { error } = await supabase.from('site_settings').update({ content: { ...((data?.content as object) ?? {}), rules: next } }).eq('id', 1);
  if (error) throw new Error(error.message);
  cur = next; at = Date.now();
  await kvSet('nightguard:site', '', 60).catch(() => {});   // l'assistant relit les conditions du site
  return next;
}
export interface RulesPatch { min_age?: number | null; passport?: boolean | null; cond?: Record<string, unknown> }
/** carId absent = règle générale ; valeur null = revenir à la règle générale (ou à 35 ans / passeport conservé). */
export async function setRules(patch: RulesPatch, car?: { id: string; name: string }): Promise<RentalRules> {
  if (patch.min_age != null && ageOk(patch.min_age) === undefined) throw new Error('L\'âge doit être entre 18 et 80 ans.');
  const r = structuredClone(await loadRules(true));
  if (car) {
    const c: CarRule = { ...(r.cars[car.id] ?? {}), name: car.name };
    if (patch.min_age !== undefined) { if (patch.min_age === null) delete c.min_age; else c.min_age = patch.min_age; }
    if (patch.passport !== undefined) { if (patch.passport === null) delete c.passport; else c.passport = patch.passport; }
    if (patch.cond) c.cond = mergeCond(c.cond ?? {}, patch.cond);
    r.cars[car.id] = c;
  } else {
    if (patch.min_age !== undefined) r.min_age = patch.min_age ?? 35;
    if (patch.passport !== undefined) r.passport = patch.passport ?? true;
    if (patch.cond) r.cond = mergeCond(r.cond ?? {}, patch.cond);
  }
  return save(cleanRules(r));
}
/** Voiture renommée → le nom suit dans les conditions. */
/** 20/12 : voiture supprimée → son exception d'âge / passeport disparaît du site et des réponses. */
export async function forgetCarRule(id: string): Promise<void> {
  const r = await loadRules(true);
  if (r.cars[id]) { const cars = { ...r.cars }; delete cars[id]; await save({ ...r, cars }); }
}
export async function renameCarRule(id: string, name: string): Promise<void> {
  const r = await loadRules(true);
  if (r.cars[id] && r.cars[id]!.name !== name) await save({ ...r, cars: { ...r.cars, [id]: { ...r.cars[id]!, name } } });
}

const NAMES: Record<string, string> = { deposit: 'La caution', advance: 'L\'acompte (0 à 30 jours)', min_days: 'La durée minimum (1 à 60 jours)', km_day: 'Le nombre de kilomètres par jour (0 à 2000)', km_extra: 'Le prix du kilomètre en plus', airport_fee: 'Le prix de l\'aéroport', licence_years: 'L\'ancienneté du permis (0 à 20 ans)', insurance: 'L\'assurance', cur: 'La monnaie', pay: 'Le paiement libre' };
/** Change des conditions ; null ou '' = revenir à la règle du dessus. Valeur impossible → refusée avec son nom, jamais ignorée en silence. */
export function mergeCond(old: CondPatch, p: Record<string, unknown>): CondPatch {
  const o: Record<string, unknown> = { ...old };
  for (const [k, v] of Object.entries(p)) { if (!(k in ORIGIN)) continue; if (v == null || v === '') delete o[k]; else { const c = cleanCond({ [k]: typeof v === 'string' ? (k.startsWith('note') ? v : v.trim().replace(',', '.')) : v }); if (!(k in c)) throw new Error(`${NAMES[k] ?? k} : valeur impossible.`); Object.assign(o, c); } }
  return cleanCond(o);
}
export function describeRules(r = rules()): string {
  const x = exceptionsText('fr', r);
  return `Conditions de location en vigueur :\n• Âge minimum : ${r.min_age} ans\n• Passeport : ${r.passport ? 'gardé pendant la location' : 'vérifié puis rendu tout de suite'}`
    + condLines(condFor(null, r)).map(l => `\n• ${l}`).join('')
    + (x ? `\n• Exceptions :\n${x.split(' ; ').map(l => `  – ${l}`).join('\n')}` : '\n• Aucune exception : toutes les voitures ont la même règle');
}
/** Champs en français des outils → conditions. */
export function condInput(i: Record<string, unknown>): Record<string, unknown> {
  const M: Record<string, string> = { caution: 'deposit', acompte_jours: 'advance', jours_minimum: 'min_days', km_par_jour: 'km_day', prix_km_sup: 'km_extra', prix_aeroport: 'airport_fee', permis_annees: 'licence_years', monnaie: 'cur', condition_en_plus: 'note' }, o: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(M)) if (i[k] != null && i[k] !== '') o[f] = i[k];
  if (i['paiement'] === 'libre') o['pay'] = 'free'; else if (i['paiement'] === 'acompte') o['pay'] = null;
  const a = { tous_risques: 'full', tiers: 'basic', en_supplement: 'none' }[String(i['assurance'] ?? '')]; if (a) o['insurance'] = a;
  return o;
}
/** 27/12 : toutes les conditions d'UNE voiture, telles que le client les aura. */
function describeCar(c: { id: string; name: string }): string {
  const r = rules(), own = r.cars[c.id];
  return `Conditions de ${c.name}${own ? ' (réglées pour elle)' : pcars.has(c.id) ? ' (celles de son partenaire)' : ' (comme les autres)'} :\n• Âge minimum : ${minAgeFor(c.id)} ans\n• Passeport : ${passportFor(c.id) ? 'gardé pendant la location' : 'vérifié puis rendu tout de suite'}` + condLines(condFor(c.id)).map(l => `\n• ${l}`).join('');
}
// ── 29/12 Kouider : « un truc que je peux activer directement via Dzaryx et qui va le changer partout » ──
/** « active le paiement libre » / « remets l'acompte » / « le paiement libre est activé ? ». Une phrase claire seulement, sinon null (le cerveau a l'outil). */
export function payOrder(message: string): 'free' | 'normal' | 'see' | null {
  const m = message.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").replace(/^(?:ok|oui|dzaryx|allez|bon|vas[- ]y|stp|svp)[\s,:]+/g, '');
  if (m.length > 110) return null;
  const libre = /paiements? libres?|(?:payer?|paye(?:nt)?|paient|regler) (?:tout )?comme ils? (?:veu|le veu)|(?:tous|toutes) les (?:moyens de )?(?:paiements?|manieres de payer)/.test(m);
  if (libre && (/\?\s*$/.test(m) || /^(?:est[- ]ce|c'est quoi|comment|ou en est)/.test(m))) return 'see';
  if (/\b(?:desactive|coupe|arrete|enleve|annule|stop|plus de)\b.{0,25}paiements? libres?|\b(?:remets?|reactive|active)\b.{0,12}(?:l'acompte|paiement (?:normal|d'avant|avec acompte))/.test(m)) return 'normal';
  if (libre && /\b(?:pas|jamais|plus tard|bientot|quand)\b/.test(m)) return null;
  return libre && /\b(?:active|mets?|passe|lance|allume|on accepte|accepte|autorise|peuvent|laisse)\b/.test(m) ? 'free' : null;
}
export async function payTurn(message: string): Promise<string | null> {
  const o = payOrder(message); if (!o) return null;
  try {
    if (o !== 'see') await setRules({ cond: { pay: o === 'free' ? 'free' : null } });
    const on = (await loadRules(true)).cond?.pay === 'free';   // relu dans la base : on ne dit « fait » que si c'est vraiment écrit
    if (o !== 'see' && on !== (o === 'free')) return '❌ Le changement ne s\'est pas enregistré. Rien n\'a changé, redis-le-moi dans une minute.';
    const adv = condFor(null).advance;
    return (o === 'see' ? (on ? '💶 Le paiement libre est ACTIVÉ.' : '💶 Le paiement libre n\'est pas activé.') : on ? '✅ Paiement libre activé partout.' : '✅ Paiement avec acompte remis partout.')
      + (on ? '\n\nLes clients paient comme ils veulent : en espèces à l\'arrivée (euros ou dinars), par virement instantané, ou un peu des deux. Plus aucun acompte obligatoire.'
        : `\n\nLes clients paient ${adv ? `un acompte de ${daysTxt(adv)} de location par virement instantané, et le reste en espèces à l'arrivée à Oran, en euros ou en dinars` : 'à l\'arrivée, sans acompte'}.`)
      + (o === 'see' ? '' : '\n\nÇa change dans : les réponses WhatsApp et TikTok, l\'assistant du site, les textes du site, les nouveaux contrats et bons. Les contrats déjà signés ne bougent pas.')
      + `\n\nPour ${on ? 'revenir : « remets l\'acompte »' : 'l\'activer : « active le paiement libre »'}.`;
  } catch (e) { return `❌ Rien n'a changé : ${e instanceof Error ? e.message : String(e)}`; }
}
/** Outil conditions_location (Kouider seulement). */
export async function conditionsTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'voir');
  if (action === 'voir' && !String(input['car'] ?? '').trim()) return describeRules(await loadRules(true));
  const patch: RulesPatch = {};
  const cond: Record<string, unknown> = {};
  if (action === 'remettre') { patch.min_age = null; patch.passport = null; patch.cond = Object.fromEntries(Object.keys(ORIGIN).map(k => [k, null])); } else {
    Object.assign(cond, condInput(input)); if (Object.keys(cond).length) patch.cond = cond;
    if (input['min_age'] != null && input['min_age'] !== '') patch.min_age = Number(input['min_age']);
    if (typeof input['passeport_garde'] === 'boolean') patch.passport = input['passeport_garde'];
  }
  if (action !== 'voir' && patch.min_age === undefined && patch.passport === undefined && !patch.cond) return '❌ Rien à changer : donne la condition à changer (âge, passeport, caution, acompte, durée minimum, kilomètres, aéroport, assurance, permis).';
  const names = String(input['car'] ?? '').split(/,| et /).map(s => s.trim()).filter(Boolean);
  const targets: Array<{ id: string; name: string }> = [];
  if (names.length) {
    const { data, error } = await supabase.from('cars').select('id, name');
    if (error) return `❌ Je ne peux pas lire les voitures : ${error.message}`;
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    for (const n of names) {
      const all = (data ?? []) as Array<{ id: string; name: string }>, q = norm(n).split(' ');
      const exact = all.filter(c => norm(c.name) === norm(n)), hits = exact.length ? exact : all.filter(c => q.every(w => norm(c.name).split(' ').includes(w)));
      if (!hits.length) return `❌ Voiture « ${n} » pas trouvée dans le PARC. Rien n'a été changé. Si c'est une nouvelle voiture à lui, il faut d'abord l'ajouter.`;
      if (hits.length > 1) return `❓ Plusieurs voitures pour « ${n} » : ${hits.map(h => h.name).join(', ')}. Laquelle ? Rien n'a été changé.`;
      targets.push(hits[0]!);
    }
  }
  if (action === 'voir') return targets.map(t => describeCar(t)).join('\n\n');
  try { if (targets.length) for (const c of targets) await setRules(patch, c); else await setRules(patch); }
  catch (e) { return `❌ Pas enregistré : ${e instanceof Error ? e.message : String(e)}`; }
  const young = patch.min_age != null && patch.min_age < 35;
  return `✅ Changé partout (site, réponses aux clients, contrats, bons, messages).\n\n${targets.length ? targets.map(t => describeCar(t)).join('\n\n') : describeRules()}${young ? `\n\n⚠️ À vérifier avant de louer : l'assurance de ${targets.length ? targets.map(t => t.name).join(', ') : 'tes voitures'} doit accepter un conducteur de ${patch.min_age} ans.` : ''}`;
}
