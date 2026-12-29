/**
 * OPTIONS DES VOITURES ET DES LOGEMENTS (29/12, Kouider : « quand je rajoute une voiture, un bien, il doit les connaître par cœur… rajoute 100 options »).
 * Cochées dans l'app ou dites à Dzaryx → connues tout de suite des réponses clients et affichées sur la fiche du site.
 * Rangées dans site_settings.content.equip = { id: [clés] } : le site les lit déjà, rien à créer dans la base.
 */
import { supabase } from './supabase.js';
import { CAR_OPTS, HOME_OPTS, type Opt } from './equip-list.js';

export type EquipKind = 'car' | 'sale' | 'property';
export const optsFor = (k: EquipKind): Opt[] => k === 'property' ? HOME_OPTS : CAR_OPTS;
const LABEL = new Map([...CAR_OPTS, ...HOME_OPTS].map(o => [o[0], o[1]]));
const flat = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[-’'_]/g, ' ').replace(/\s+/g, ' ').trim();
const RE = new Map([...CAR_OPTS, ...HOME_OPTS].map(o => [o[0], new RegExp(`(?<![a-z0-9])(?:${flat(o[1]).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}|${o[5].split(';').join('|')})(?![a-z0-9])`)]));
/** « CarPlay, caméra de recul et ISOFIX » → les clés. Le morceau le plus précis gagne (« caméra 360 » n'ajoute pas « caméra de recul »). `unknown` = pas dans la liste. */
export function parseOptions(kind: EquipKind, text: string): { keys: string[]; unknown: string[] } {
  const keys = new Set<string>(), unknown: string[] = [];
  for (const raw of text.split(/[,;\n+]|(?<!machine|fer)\s+et\s+/i)) {
    const part = flat(raw).replace(/^(?:elle |il |l )?(?:a |ont |avec |y a |aussi |le |la |les |un |une |des |du |de la |de l )+/, ''); if (!part) continue;
    if (/(?:^|\s)(?:sans|pas d[e ]?|aucune?)\s/.test(` ${part}`) && !/sans (?:fil|cle)/.test(part)) { unknown.push(raw.trim()); continue; }
    const hits = optsFor(kind).map(o => ({ k: o[0], m: RE.get(o[0])!.exec(part) })).filter(x => x.m).map(x => ({ k: x.k, a: x.m!.index, z: x.m!.index + x.m![0].length }));
    const keep = hits.filter(h => !hits.some(o => o !== h && o.a <= h.a && o.z >= h.z && o.z - o.a > h.z - h.a));
    if (keep.length) keep.forEach(h => keys.add(h.k)); else unknown.push(raw.trim());
  }
  return { keys: [...keys], unknown };
}

type Store = Record<string, string[]>;
let cur: Store = {}, at = 0, fleet: Array<{ id: string; name: string; seats?: number | null }> = [];
const clean = (x: unknown): Store => Object.fromEntries(Object.entries((x && typeof x === 'object' ? x : {}) as Record<string, unknown>).map(([id, v]) => [id, Array.isArray(v) ? [...new Set(v.map(String))].filter(k => LABEL.has(k)) : []] as const).filter(([, v]) => v.length));
export async function loadEquip(force = false): Promise<Store> {
  if (!force && Date.now() - at < 60_000) return cur;
  const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (error) { if (force) throw new Error(error.message); return cur; }
  cur = clean((data?.content as { equip?: unknown } | null)?.equip); at = Date.now();
  { const [r, A] = await Promise.all([supabase.from('cars').select('id, name, seats'), import('./agencies-core.js')]); if (!r.error) fleet = ((r.data ?? []) as typeof fleet).filter(c => !A.isHidden(c.id)); }
  return cur;
}
/** Écrit la liste complète d'un bien, relit la base, et dit ce qui y est vraiment. */
export async function setEquip(id: string, keys: string[]): Promise<string[]> {
  const { data, error } = await supabase.from('site_settings').select('content').eq('id', 1).single();
  if (error || !data) throw new Error(error?.message ?? 'réglages du site illisibles');   // lecture ratée = on n'écrit rien (les autres réglages du site seraient effacés)
  const content = ((data?.content as Record<string, unknown> | null) ?? {}), next = clean(content['equip']), list = [...new Set(keys)].filter(k => LABEL.has(k));
  if (list.length) next[id] = list; else delete next[id];
  const { error: e2 } = await supabase.from('site_settings').update({ content: { ...content, equip: next } }).eq('id', 1);
  if (e2) throw new Error(e2.message);
  return (await loadEquip(true))[id] ?? [];
}
export const labels = (keys: string[] | undefined): string => (keys ?? []).map(k => LABEL.get(k)).filter(Boolean).join(', ');
/** Bien supprimé : ses options partent avec lui. */
export async function forgetEquip(id: string): Promise<void> { if ((await loadEquip(true))[id]) await setEquip(id, []); }
/** « , options : CarPlay, ISOFIX » pour les fiches lues par les réponses clients. '' si rien n'est coché. */
export const optLine = (s: Store, id: unknown): string => { const l = labels(s[String(id)]); return l ? `, options : ${l}` : ''; };

// ── Ce que le client demande ────────────────────────────────────────────────
/** Mots trop vagues dans la bouche d'un client (« une voiture économique », « votre magasin ») : ils ne désignent pas une option. */
const VAGUE = new Set(['eco', 'recente', 'compteur', 'ecran', 'pression', 'commerces', 'securite', 'cafe', 'premiere_main', 'carnet', 'four', 'freinage', 'menage', 'volant_cuir', 'cuisine', 'son']);
/** Un besoin dit autrement → l'option qui y répond. */
const NEED: Array<[RegExp, EquipKind[], string[]]> = [
  [/\b(bebe|nourrisson|siege auto|siege enfant|baby|child seat|bebek)\b/, ['car', 'sale'], ['isofix']],
  [/\b(famille nombreuse|(on est|nous sommes|somme|pour) (6|7|six|sept)\b|7 (personnes|places|seats|plazas)|sept places)/, ['car', 'sale'], ['7places']],
  [/\b(beaucoup de (bagages|valises)|gros bagages|[4-9] valises)\b/, ['car', 'sale'], ['grand_coffre', 'barres_toit']],
  [/\b(bebe|nourrisson|baby)\b/, ['property'], ['lit_bebe']],
  [/\b(fauteuil roulant|handicap\w*|personne agee|mes parents ages)\b/, ['property'], ['ascenseur', 'plain_pied', 'pmr']],
];
const FOREIGN = new Map([...CAR_OPTS, ...HOME_OPTS].map(o => [o[0], [o[2], o[3], o[4]].map(flat).filter(x => x.length > 3)]));
/** Les options dont parle un client, dans sa langue. */
export function askedOptions(kind: EquipKind, text: string, needs = true): string[] {
  const t = flat(text), out = new Set<string>();
  for (const o of optsFor(kind)) if (!VAGUE.has(o[0]) && (RE.get(o[0])!.test(t) || FOREIGN.get(o[0])!.some(x => (` ${t.replace(/[^\p{L}\p{N}°.-]+/gu, ' ')} `).includes(` ${x} `)))) out.add(o[0]);
  if (needs) for (const [re, kinds, keys] of NEED) if (kinds.includes(kind) && re.test(t)) keys.forEach(k => out.add(k));
  return [...out];
}
/** Pour les réponses clients : qui a l'option demandée. Rien n'est noté → on ne dit ni oui ni non. */
export function askedFacts(kind: EquipKind, text: string, rows: Array<{ id: string; name: string }>, s: Store): string {
  const lines = askedOptions(kind, text).map(k => {
    const have = rows.filter(r => s[r.id]?.includes(k)).map(r => r.name);
    return have.length ? `- ${LABEL.get(k)} : OUI sur ${have.slice(0, 8).join(', ')}.` : `- ${LABEL.get(k)} : noté sur aucun${kind === 'property' ? ' logement' : 'e voiture'}, donc ni oui ni non : « on vérifie et on vous confirme ».`;
  });
  return lines.length ? `\n\nOPTIONS DONT IL A BESOIN (${kind === 'property' ? 'logements' : kind === 'sale' ? 'voitures à vendre' : 'voitures à louer'}) — propose ce qui correspond, sans dire que c'est libre :\n${lines.join('\n')}` : '';
}
/** Réponse toute prête à « elle a CarPlay ? » (premier message envoyé seul, brouillon qui l'a oubliée). '' = pas une question d'option. Lit la dernière copie : appeler loadEquip() avant. */
export function optionAnswer(text: string, k: 'fr' | 'en' | 'es' | 'ar' | 'dz', s: Store = cur, rows = fleet): string {
  const keys = askedOptions('car', text, false).slice(0, 3); if (!keys.length) return '';
  const all = new Map(CAR_OPTS.map(o => [o[0], o])), name = (x: string) => all.get(x)![({ fr: 1, dz: 1, en: 2, es: 3, ar: 4 } as const)[k]];
  const yes = keys.map(x => ({ x, cars: rows.filter(r => s[r.id]?.includes(x)).map(r => r.name).slice(0, 3) })), no = yes.filter(y => !y.cars.length).map(y => name(y.x)).join(', ');
  const SAY = { fr: ['oui, par exemple sur', 'on vérifie et on vous confirme'], en: ['yes, for example on', 'we will check and confirm'], es: ['sí, por ejemplo en', 'lo comprobamos y se lo confirmamos'], ar: ['إيه، مثلا في', 'نتأكدو ونأكدولك'], dz: ['oui, par exemple f', 'nvérifiw w nconfirmiwlek'] }[k];
  return [...yes.filter(y => y.cars.length).map(y => `${name(y.x)} : ${SAY[0]} ${y.cars.join(', ')}.`), ...(no ? [`${no} : ${SAY[1]}.`] : [])].join(' ');
}
/** 29/12 : « il y a combien de places ? » → les places écrites sur nos fiches. '' = fiches pas lues. Ne dit jamais qu'une voiture est libre. */
export function seatsAnswer(text: string, k: 'fr' | 'en' | 'es' | 'ar' | 'dz', rows = fleet): string {
  const cars = rows.filter(r => Number(r.seats) > 0); if (!cars.length) return '';
  const t = new Set(flat(text).split(/[^a-z0-9]+/)), own = (n: string) => flat(n).split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !/^(?:\d+|dacia|renault|mercedes|fiat|diesel|essence|places|mariage)$/.test(w));
  const named = [...new Set(cars.filter(c => own(c.name).some(w => t.has(w))).map(c => Number(c.seats)))];
  if (named.length === 1) { const n = named[0]!; return { fr: `Cette voiture a ${n} places.`, en: `That car has ${n} seats.`, es: `Ese coche tiene ${n} plazas.`, ar: `هاد السيارة فيها ${n} بلايص.`, dz: `Had la voiture fiha ${n} places.` }[k]; }
  const big = [...new Set(cars.map(c => Number(c.seats)).filter(n => n > 5))].sort((a, b) => a - b).map(n => ({ n, name: cars.find(c => Number(c.seats) === n)!.name.replace(/\s*\d+\s*places?/i, '') }));
  const list = (w: string, and: string) => big.map(b => `${b.n} ${w} (${b.name})`).join(and);
  return { fr: `La plupart de nos voitures ont 5 places${big.length ? `, et pour les groupes on propose aussi ${list('places', ' et ')}` : ''}.`, en: `Most of our cars have 5 seats${big.length ? `, and for groups we also offer ${list('seats', ' and ')}` : ''}.`,
    es: `La mayoría de nuestros coches tienen 5 plazas${big.length ? `, y para grupos también ofrecemos ${list('plazas', ' y ')}` : ''}.`, ar: `أغلب السيارات تاعنا فيها 5 بلايص${big.length ? `، وللعائلات الكبيرة نقترحو ثاني ${list('بلايص', ' و ')}` : ''}.`, dz: `La plupart ta3 les voitures fihom 5 places${big.length ? `, w lel les groupes nproposiw tani ${list('places', ' w ')}` : ''}.` }[k];
}
/** La même chose, avec nos vraies voitures à louer. '' = il ne parle d'aucune option. Jamais bloquant. */
export async function rentalOptionFacts(text: string): Promise<string> {
  if (!askedOptions('car', text).length) return '';
  try {
    const { isHidden } = await import('./agencies-core.js');
    const [{ data, error }, s] = await Promise.all([supabase.from('cars').select('id, name'), loadEquip()]);
    return error ? '' : askedFacts('car', text, ((data ?? []) as Array<{ id: string; name: string }>).filter(c => !isHidden(c.id)), s);
  } catch { return ''; }
}

interface Target { kind: EquipKind; id: string; name: string }
const words = (s: string) => flat(s).split(/[^a-z0-9\u0600-\u06ff]+/).filter(w => w && !/^(?:ma|mon|mes|la|le|les|l|une?|de|du|voiture|vehicule|bien)$/.test(w));
async function targets(name: string, kind?: EquipKind): Promise<Target[]> {
  const L = await import('./listings.js'), out: Target[] = [];
  if (!kind || kind === 'car') { const { data } = await supabase.from('cars').select('id, name'), q = words(name); out.push(...((data ?? []) as Array<{ id: string; name: string }>).filter(c => q.length && q.every(w => words(c.name).includes(w))).map(c => ({ kind: 'car' as const, id: c.id, name: c.name }))); }
  for (const k of ['sale', 'property'] as const) if (!kind || kind === k) { const { data } = await supabase.from(L.TABLE[k]).select('*').limit(300); out.push(...L.matchListing(k, data ?? [], name).hits.map(r => ({ kind: k, id: String(r['id']), name: L.nameOf(k, r) }))); }
  return out;
}
const KIND_FR: Record<EquipKind, string> = { car: 'à louer', sale: 'à vendre', property: 'logement' };
export async function equipTool(i: Record<string, unknown>): Promise<string> {
  const action = String(i['action'] ?? 'voir'), name = String(i['bien'] ?? '').trim(), kind = (['car', 'sale', 'property'] as const).find(k => k === ({ voiture: 'car', vente: 'sale', logement: 'property' } as Record<string, string>)[String(i['type'] ?? '')]);
  if (action === 'liste' || !name) return `✅ Options possibles\n\n🚗 Voitures : ${CAR_OPTS.map(o => o[1]).join(', ')}.\n\n🏠 Logements : ${HOME_OPTS.map(o => o[1]).join(', ')}.\n\nExemple : « ma Clio 5 a CarPlay, caméra de recul et ISOFIX ».`;
  const t = await targets(name, kind);
  if (!t.length) return `❌ Je ne trouve pas « ${name} » dans tes voitures, tes ventes ou tes logements. Rien n'a changé.`;
  if (t.length > 1) return `Il y en a plusieurs :\n${t.slice(0, 8).map(x => `• ${x.name} (${KIND_FR[x.kind]})`).join('\n')}\nLequel ? Rien n'a changé.`;
  const x = t[0]!, before = (await loadEquip(true))[x.id] ?? [];
  if (action === 'voir') return before.length ? `${x.name} (${KIND_FR[x.kind]}) : ${labels(before)}.` : `${x.name} (${KIND_FR[x.kind]}) n'a encore aucune option cochée.`;
  const p = parseOptions(x.kind, String(i['options'] ?? ''));
  if (!p.keys.length) return `❌ Je n'ai reconnu aucune option${p.unknown.length ? ` dans « ${p.unknown.join(', ').slice(0, 150)} »` : ''}. Rien n'a changé. « Liste des options » les montre toutes.`;
  const after = await setEquip(x.id, action === 'retirer' ? before.filter(k => !p.keys.includes(k)) : [...before, ...p.keys]);
  void import('./listings.js').then(l => l.refreshSite(x.kind)).catch(() => {});
  return `✅ ${x.name} : ${after.length ? labels(after) : 'plus aucune option'}.${p.unknown.length ? `\n⚠️ Pas dans ma liste, à mettre dans la description : ${p.unknown.join(', ').slice(0, 200)}.` : ''}\nVisible sur sa fiche du site, et je le dis aux clients que ça intéresse.`;
}
