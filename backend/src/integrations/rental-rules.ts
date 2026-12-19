/**
 * CONDITIONS DE LOCATION, UN SEUL RÉGLAGE (18/12/2026, Kouider : « si un jour on change nos conditions, ça doit changer partout, même sur le site »).
 * Source unique : site_settings(id=1).content.rules = { min_age, passport, cars: { <id>: { name, min_age?, passport? } } } — le site lit la même.
 * Les textes restent écrits avec la règle d'origine (35 ans, passeport conservé) : ruleText() les adapte au moment de l'affichage.
 */
import { supabase } from './supabase.js';
import { kvSet } from './app-store.js';
import { agenciesPrompt, agencyOf, carPlace, deCity, openAgencies, setAgencyState } from './agencies-core.js';

export interface CarRule { name: string; min_age?: number; passport?: boolean }
export interface RentalRules { min_age: number; passport: boolean; cars: Record<string, CarRule> }
export const DEFAULT_RULES: RentalRules = { min_age: 35, passport: true, cars: {} };
type Lang = 'fr' | 'en' | 'ar';

let names = new Map<string, string>();   // nom des voitures, seulement quand plusieurs villes sont ouvertes
let cur: RentalRules = DEFAULT_RULES, at = 0, busy: Promise<RentalRules> | null = null;
const ageOk = (v: unknown): number | undefined => { const n = Math.round(Number(v)); return v != null && v !== '' && n >= 18 && n <= 80 ? n : undefined; };

export function cleanRules(raw: unknown): RentalRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RentalRules>;
  const cars: Record<string, CarRule> = {};
  for (const [id, c] of Object.entries(r.cars ?? {})) {
    const min_age = ageOk(c?.min_age), passport = typeof c?.passport === 'boolean' ? c.passport : undefined;
    if (min_age !== undefined || passport !== undefined) cars[id] = { name: String(c.name ?? ''), ...(min_age !== undefined ? { min_age } : {}), ...(passport !== undefined ? { passport } : {}) };
  }
  return { min_age: ageOk(r.min_age) ?? 35, passport: r.passport !== false, cars };
}

/** Relit la base (au plus 1×/min). Base injoignable → on garde les dernières règles connues. */
export async function loadRules(force = false): Promise<RentalRules> {
  if (!force && Date.now() - at < 60_000) return cur;
  return busy ??= (async () => {
    try {
      const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single();
      if (!error) {
        cur = cleanRules((data?.content as { rules?: unknown } | null)?.rules);
        setAgencyState((data?.content as { agencies?: unknown } | null)?.agencies);   // 19/12 : villes ouvertes
        if (openAgencies().length) { const { data: l } = await supabase.from('cars').select('id, name'); if (l) names = new Map((l as Array<{ id: string; name: string }>).map(c => [c.id, c.name])); }
      }
      at = Date.now();
    } catch { at = Date.now(); } finally { busy = null; }
    return cur;
  })();
}
/** Règles en mémoire (les textes sont faits sans attendre) ; relues en arrière-plan. */
export function rules(): RentalRules { if (Date.now() - at >= 60_000) void loadRules(); return cur; }
/** Tests seulement. */
export function useRulesForTest(r: RentalRules): void { cur = r; at = Date.now() + 3600_000; }

export const minAgeFor = (carId?: string | null, r = rules()): number => (carId ? r.cars[carId]?.min_age ?? agencyOf(carId)?.min_age : undefined) ?? r.min_age;
export const passportFor = (carId?: string | null, r = rules()): boolean => (carId ? r.cars[carId]?.passport ?? agencyOf(carId)?.passport : undefined) ?? r.passport;
/** Voiture connue seulement par son nom (bon écrit à la main). */
export const carRuleId = (name?: string | null, r = rules()): string | undefined => Object.entries(r.cars).find(([, c]) => c.name && c.name.trim().toLowerCase() === String(name ?? '').trim().toLowerCase())?.[0]
  ?? [...names].find(([, n]) => n.trim().toLowerCase() === String(name ?? '').trim().toLowerCase())?.[0];
/** L'âge le plus bas accepté, toutes voitures confondues : en dessous, c'est non pour tout. */
export const minAgeAny = (r = rules()): number => Math.min(r.min_age, ...Object.values(r.cars).map(c => c.min_age ?? r.min_age), ...openAgencies().map(a => a.min_age ?? r.min_age));
/** Trop jeune pour la règle générale, mais pas pour ces voitures-là. */
export const carsForAge = (age: number, r = rules()): CarRule[] => [...Object.values(r.cars), ...openAgencies().filter(a => a.min_age != null).map(a => ({ name: `les voitures ${deCity(a.city)}`, min_age: a.min_age!, ...(a.passport != null ? { passport: a.passport } : {}) }))].filter(c => (c.min_age ?? r.min_age) <= age);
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
export const ruleText = (s: string, carId?: string | null): string => carPlace(applyRules(s, minAgeFor(carId), passportFor(carId)), carId);

/** « Clio 4 dès 25 ans (passeport conservé) » — vide s'il n'y a pas d'exception. */
export function exceptionsText(lang: Lang = 'fr', r = rules()): string {
  const l = Object.values(r.cars).filter(c => c.name && ((c.min_age ?? r.min_age) !== r.min_age || (c.passport ?? r.passport) !== r.passport)).map(c => {
    const a = c.min_age ?? r.min_age, p = c.passport ?? r.passport;
    return lang === 'ar' ? `${c.name}: ابتداءً من ${a} سنة (${p ? 'يُحفظ الجواز خلال الكراء' : 'يُرجع الجواز بعد التحقق'})`
      : lang === 'en' ? `${c.name}: from age ${a} (passport ${p ? 'kept during the rental' : 'checked and returned'})`
        : `${c.name} : dès ${a} ans (passeport ${p ? 'conservé pendant la location' : 'vérifié puis rendu'})`;
  });
  return l.join(lang === 'ar' ? '، ' : ' ; ');
}
/** Bloc ajouté aux cerveaux qui répondent aux clients. */
export function rulesPrompt(): string {
  const r = rules(), x = exceptionsText('fr', r);
  return `RÈGLE EN VIGUEUR (elle passe avant tout autre texte) : âge minimum ${r.min_age} ans ; passeport ${r.passport ? 'conservé pendant la location' : 'vérifié puis rendu tout de suite'}.`
    + (x ? `\nEXCEPTIONS PAR VOITURE : ${x}. Un conducteur de ${minAgeAny(r)} à ${r.min_age - 1} ans n'est PAS refusé : il peut louer seulement ces voitures-là (sans jamais promettre qu'elles sont libres). En dessous de ${minAgeAny(r)} ans : refus poli.` : '')
    + agenciesPrompt(r, id => names.get(id) ?? '');
}
/** Pour Kouider : ce que cet âge permet. Vide si la règle générale suffit. */
export const ageNote = (age: number | null | undefined): string => onlySomeCars(age)
  ? `⚠️ ${age} ans : seulement ${carsForAge(age!).map(c => `${c.name}${(c.passport ?? rules().passport) ? ' (passeport gardé)' : ''}`).join(', ')}. Pour les autres voitures, c'est ${rules().min_age} ans.` : '';

async function save(next: RentalRules): Promise<RentalRules> {
  const { data, error: e1 } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (e1) throw new Error(e1.message);   // lecture ratée = on n'écrit rien (sinon les autres réglages du site seraient effacés)
  const { error } = await supabase.from('site_settings').update({ content: { ...((data?.content as object) ?? {}), rules: next } }).eq('id', 1);
  if (error) throw new Error(error.message);
  cur = next; at = Date.now();
  await kvSet('nightguard:site', '', 60).catch(() => {});   // l'assistant relit les conditions du site
  return next;
}
export interface RulesPatch { min_age?: number | null; passport?: boolean | null }
/** carId absent = règle générale ; valeur null = revenir à la règle générale (ou à 35 ans / passeport conservé). */
export async function setRules(patch: RulesPatch, car?: { id: string; name: string }): Promise<RentalRules> {
  if (patch.min_age != null && ageOk(patch.min_age) === undefined) throw new Error('L\'âge doit être entre 18 et 80 ans.');
  const r = structuredClone(await loadRules(true));
  if (car) {
    const c: CarRule = { ...(r.cars[car.id] ?? {}), name: car.name };
    if (patch.min_age !== undefined) { if (patch.min_age === null) delete c.min_age; else c.min_age = patch.min_age; }
    if (patch.passport !== undefined) { if (patch.passport === null) delete c.passport; else c.passport = patch.passport; }
    r.cars[car.id] = c;
  } else {
    if (patch.min_age !== undefined) r.min_age = patch.min_age ?? 35;
    if (patch.passport !== undefined) r.passport = patch.passport ?? true;
  }
  return save(cleanRules(r));
}
/** Voiture renommée → le nom suit dans les conditions. */
export async function renameCarRule(id: string, name: string): Promise<void> {
  const r = await loadRules(true);
  if (r.cars[id] && r.cars[id]!.name !== name) await save({ ...r, cars: { ...r.cars, [id]: { ...r.cars[id]!, name } } });
}

export function describeRules(r = rules()): string {
  const x = exceptionsText('fr', r);
  return `Conditions de location en vigueur :\n• Âge minimum : ${r.min_age} ans\n• Passeport : ${r.passport ? 'gardé pendant la location' : 'vérifié puis rendu tout de suite'}`
    + (x ? `\n• Exceptions :\n${x.split(' ; ').map(l => `  – ${l}`).join('\n')}` : '\n• Aucune exception : toutes les voitures ont la même règle');
}
/** Outil conditions_location (Kouider seulement). */
export async function conditionsTool(input: Record<string, unknown>): Promise<string> {
  const action = String(input['action'] ?? 'voir');
  if (action === 'voir') return describeRules(await loadRules(true));
  const patch: RulesPatch = {};
  if (action === 'remettre') { patch.min_age = null; patch.passport = null; } else {
    if (input['min_age'] != null && input['min_age'] !== '') patch.min_age = Number(input['min_age']);
    if (typeof input['passeport_garde'] === 'boolean') patch.passport = input['passeport_garde'];
  }
  if (patch.min_age === undefined && patch.passport === undefined) return '❌ Rien à changer : donne l\'âge minimum et/ou si on garde le passeport.';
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
  try { if (targets.length) for (const c of targets) await setRules(patch, c); else await setRules(patch); }
  catch (e) { return `❌ Pas enregistré : ${e instanceof Error ? e.message : String(e)}`; }
  const young = patch.min_age != null && patch.min_age < 35;
  return `✅ Changé partout (site, réponses aux clients, contrats, bons, messages).\n\n${describeRules()}${young ? `\n\n⚠️ À vérifier avant de louer : l'assurance de ${targets.length ? targets.map(t => t.name).join(', ') : 'tes voitures'} doit accepter un conducteur de ${patch.min_age} ans.` : ''}`;
}
