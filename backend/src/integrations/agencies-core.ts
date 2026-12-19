/**
 * AGENCES FIK, LE SOCLE (19/12/2026, Kouider : « on va se développer de partout, chaque ville d'Algérie et l'Espagne »).
 * Oran est l'agence d'origine : tous les textes restent écrits pour Oran, et placeText() les adapte à la ville de la voiture.
 * Sans autre agence ouverte, aucun texte ne bouge. Partie publique : site_settings.content.agencies (agences OUVERTES seulement) ;
 * le reste (responsable, liste d'ouverture, agences en préparation) est privé (app_kv, voir agencies.ts).
 * Le site a la même fonction : lib/agencies.js (à garder pareilles).
 */
export interface Agency {
  id: string; country: string; city: string; city_ar: string; city_en: string; city_es: string;
  airport: string; airport_ar: string; airport_en: string; airport_es: string; iata: string;
  address: string; maps_url: string; whatsapp: string; court: string; min_age: number | null; passport: boolean | null;
}
interface Names { fr: string; ar: string; en: string; es: string }
export interface Country { name: Names; en: string; de: string; the: string; tz: string; prefix: string; reg: string }
// en = « en Espagne », de = « d'Espagne », the = « l'Espagne » ; reg = numéro d'entreprise du pays
export const COUNTRIES: Record<string, Country> = {
  DZ: { name: { fr: 'Algérie', ar: 'الجزائر', en: 'Algeria', es: 'Argelia' }, en: 'en Algérie', de: 'd\'Algérie', the: 'l\'Algérie', tz: 'Africa/Algiers', prefix: '213', reg: 'RC / NIF' },
  ES: { name: { fr: 'Espagne', ar: 'إسبانيا', en: 'Spain', es: 'España' }, en: 'en Espagne', de: 'd\'Espagne', the: 'l\'Espagne', tz: 'Europe/Madrid', prefix: '34', reg: 'NIF (CIF)' },
  FR: { name: { fr: 'France', ar: 'فرنسا', en: 'France', es: 'Francia' }, en: 'en France', de: 'de France', the: 'la France', tz: 'Europe/Paris', prefix: '33', reg: 'SIREN' },
  PT: { name: { fr: 'Portugal', ar: 'البرتغال', en: 'Portugal', es: 'Portugal' }, en: 'au Portugal', de: 'du Portugal', the: 'le Portugal', tz: 'Europe/Lisbon', prefix: '351', reg: 'NIPC' },
  IT: { name: { fr: 'Italie', ar: 'إيطاليا', en: 'Italy', es: 'Italia' }, en: 'en Italie', de: 'd\'Italie', the: 'l\'Italie', tz: 'Europe/Rome', prefix: '39', reg: 'P. IVA' },
  TN: { name: { fr: 'Tunisie', ar: 'تونس', en: 'Tunisia', es: 'Túnez' }, en: 'en Tunisie', de: 'de Tunisie', the: 'la Tunisie', tz: 'Africa/Tunis', prefix: '216', reg: 'Matricule fiscal' },
  MA: { name: { fr: 'Maroc', ar: 'المغرب', en: 'Morocco', es: 'Marruecos' }, en: 'au Maroc', de: 'du Maroc', the: 'le Maroc', tz: 'Africa/Casablanca', prefix: '212', reg: 'ICE' },
  TR: { name: { fr: 'Turquie', ar: 'تركيا', en: 'Turkey', es: 'Turquía' }, en: 'en Turquie', de: 'de Turquie', the: 'la Turquie', tz: 'Europe/Istanbul', prefix: '90', reg: 'VKN' },
};
export const ORAN = 'oran';

/** « d'Alger », « de Barcelone », « du Mans » */
export const deCity = (c: string): string => /^le\s/i.test(c) ? `du ${c.slice(3)}` : /^les\s/i.test(c) ? `des ${c.slice(4)}` : /^[aeiouyhàâéèêëîïôùûœ]/i.test(c) ? `d'${c}` : `de ${c}`;
export const aCity = (c: string): string => /^le\s/i.test(c) ? `au ${c.slice(3)}` : /^les\s/i.test(c) ? `aux ${c.slice(4)}` : `à ${c}`;
const deEs = (c: string) => `de ${c}`;

/**
 * Adapte un texte écrit pour Oran à une autre agence. Pas d'agence (ou Oran) = texte inchangé, au caractère près.
 * On pose d'abord des marques, remplacées à la fin : une adresse qui contiendrait « Oran » n'est jamais retouchée.
 */
export function placeText(s: string, a?: Agency | null): string {
  if (!a || a.id === ORAN || !s) return s;
  const keep: string[] = [], k = (v: string) => { keep.push(v); return `\u0001${keep.length - 1}\u0002`; };
  const c = COUNTRIES[a.country] ?? COUNTRIES['DZ']!, AIR = '(?:(?:\\s+(?:international\\s+)?(?:d[\'’]Oran|Ahmed Ben Bella|d[\'’]Es-?\\s?S[ée]nia|Es-?\\s?S[ée]nia))|\\s*\\((?:Ahmed Ben Bella|Es-?\\s?S[ée]nia)[^)\\n]*\\))+';
  const addr = a.address || a.city;
  let t = s
    .replace(/https?:\/\/(?:maps\.google\.com|(?:www\.)?google\.[a-z.]+\/maps|maps\.app\.goo\.gl)[^\s"'<>)]*/g, () => k(a.maps_url || `https://maps.google.com/maps?q=${encodeURIComponent(`${addr}, ${c.name.fr}`)}`))
    // adresse de l'agence d'Oran
    .replace(/(?:,?\s*(?:rue|Rue) Derbouz Draoua,? Houari)?,?\s*\(?Hay Badr, Oran(?: 31300)?\)?(?:,\s*(?:Alg[ée]rie|Algeria|Argelia))?/g, m => `${/^,/.test(m) ? ', ' : /^\s/.test(m) ? ' ' : ''}${k(addr)}`)
    .replace(/(?:rue|Rue) Derbouz Draoua,? Houari(?:,\s*Hay Badr)?(?:\s*\(Oran\)|,\s*Oran(?: 31300)?)?(?:,\s*(?:Alg[ée]rie|Algeria|Argelia))?/g, () => k(addr))
    .replace(/Hay Badr agency/g, () => `${k(a.city_en)} agency`).replace(/\bde Hay Badr(?:\s*\(Oran\))?/g, () => k(deCity(a.city))).replace(/[àa] Hay Badr/g, () => k(aCity(a.city))).replace(/Hay Badr/g, () => k(a.city))
    .replace(/شارع دربوز دراوة،? ?ح?وّ?اري،(?: حي بدر،)? وهران(?: 31300)?،? ?(?:الجزائر)?/g, () => k(addr)).replace(/حي بدر/g, () => k(a.city_ar))
    // aéroport
    .replace(new RegExp(`(a[ée]roport)${AIR}`, 'gi'), (_m, w: string) => `${w} ${k(deCity(a.airport || a.city))}`)
    .replace(/Oran (airport)/gi, (_m, w: string) => `${k(a.airport_en || a.city_en)} ${w}`).replace(/(aeropuerto) de Or[áa]n/gi, (_m, w) => `${w} ${k(deEs(a.airport_es || a.city_es))}`)
    .replace(/مطار وهران/g, () => `مطار ${k(a.airport_ar || a.city_ar)}`).replace(/\s*\(?Ahmed Ben Bella(?:[,\s]+Es-?\s?S[ée]nia)?\)?/g, '')
    // tribunaux, gentilé
    .replace(/(?:les )?tribunaux d['’]Oran/g, () => k(a.court || `les tribunaux ${deCity(a.city)}`)).replace(/(juridictions comp[ée]tentes) d['’]Oran, Alg[ée]rie/g, (_m, w: string) => `${w} ${k(`${deCity(a.city)}, ${c.name.fr}`)}`)
    .replace(/\s+oranaise?s?\b/g, '').replace(/كونسيرجري وهرانية محلّية/g, 'كونسيرجري محلّية');
  if (a.country !== 'DZ') t = t
    .replace(/\b(?:en|En) Alg[ée]rie/g, m => k(m[0] === 'E' ? c.en[0]!.toUpperCase() + c.en.slice(1) : c.en)).replace(/d['’]Alg[ée]rie/g, () => k(c.de)).replace(/l['’]Alg[ée]rie/g, () => k(c.the)).replace(/\bAlg[ée]rie\b/g, () => k(c.name.fr))
    .replace(/\bAlgeria\b/g, () => k(c.name.en)).replace(/\bArgelia\b/g, () => k(c.name.es)).replace(/الجزائر/g, () => k(c.name.ar));
  t = t.replace(/\bà Oran\b/g, () => k(aCity(a.city))).replace(/\bÀ Oran\b/g, () => k(aCity(a.city).replace(/^./, x => x.toUpperCase()))).replace(/\bd['’]Oran\b/g, () => k(deCity(a.city)))
    .replace(/\b(in|from|of) Oran\b/g, (_m, w: string) => `${w} ${k(a.city_en)}`).replace(/\b(de|en|desde) Or[áa]n\b/g, (_m, w: string) => `${w} ${k(a.city_es)}`)
    .replace(/\bOrán\b/g, () => k(a.city_es)).replace(/\bOran\b/g, () => k(a.city)).replace(/\bORAN\b/g, () => k(a.city.toUpperCase())).replace(/وهران/g, () => k(a.city_ar));
  while (/\u0001\d+\u0002/.test(t)) t = t.replace(/\u0001(\d+)\u0002/g, (_m, i: string) => keep[Number(i)] ?? '');
  return t;
}

// ── Agences ouvertes, en mémoire (relues avec les conditions de location, rental-rules.ts) ──
export interface AgencyState { list: Agency[]; cars: Record<string, string>; hidden: string[] }
export const EMPTY: AgencyState = { list: [], cars: {}, hidden: [] };
let cur: AgencyState = EMPTY;
const str = (v: unknown, n = 160): string => String(v ?? '').replace(/[\u0000-\u0008]/g, '').trim().slice(0, n);
export const ageOk = (v: unknown): number | null => { const n = Math.round(Number(v)); return v != null && v !== '' && n >= 18 && n <= 80 ? n : null; };
export function cleanAgency(x: unknown): Agency | null {
  const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, id = str(r['id'], 60), city = str(r['city'], 60);
  if (!/^[a-z0-9-]+$/.test(id) || id === ORAN || !city) return null;
  const country = COUNTRIES[str(r['country'])] ? str(r['country']) : 'DZ';
  const url = str(r['maps_url'], 400);
  return { id, country, city, city_ar: str(r['city_ar'], 60) || city, city_en: str(r['city_en'], 60) || city, city_es: str(r['city_es'], 60) || city,
    airport: str(r['airport'], 60), airport_ar: str(r['airport_ar'], 60), airport_en: str(r['airport_en'], 60), airport_es: str(r['airport_es'], 60), iata: /^[A-Z]{3}$/.test(str(r['iata'])) ? str(r['iata']) : '',
    address: str(r['address'], 200), maps_url: /^https:\/\//.test(url) ? url : '', whatsapp: str(r['whatsapp'], 24).replace(/\D/g, ''), court: str(r['court'], 160),
    min_age: ageOk(r['min_age']), passport: typeof r['passport'] === 'boolean' ? r['passport'] : null };
}
export function cleanState(raw: unknown): AgencyState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { list?: unknown; cars?: unknown; hidden?: unknown };
  const list = (Array.isArray(r.list) ? r.list : []).map(cleanAgency).filter((a): a is Agency => !!a), ids = new Set(list.map(a => a.id));
  const cars = Object.fromEntries(Object.entries((r.cars && typeof r.cars === 'object' ? r.cars : {}) as Record<string, unknown>).filter(([, v]) => ids.has(String(v))).map(([c, v]) => [c, String(v)]));
  return { list, cars, hidden: (Array.isArray(r.hidden) ? r.hidden : []).map(String) };
}
export const setAgencyState = (raw: unknown): void => { cur = cleanState(raw); };
export const agencyState = (): AgencyState => cur;
export const openAgencies = (): Agency[] => cur.list;
/** Agence d'une voiture ; null = Oran. */
export const agencyOf = (carId?: string | null): Agency | null => (carId && cur.cars[carId] ? cur.list.find(a => a.id === cur.cars[carId]) : null) ?? null;
export const tzOfCar = (carId?: string | null): string => COUNTRIES[agencyOf(carId)?.country ?? 'DZ']!.tz;
/** Voiture d'une ville en préparation : jamais montrée aux clients. */
export const isHidden = (carId?: string | null): boolean => !!carId && cur.hidden.includes(carId);
/** Voiture louée à Oran (les pubs parlent d'Oran : elles ne montrent que celles-là). */
export const isOran = (carId?: string | null): boolean => !carId || (!cur.cars[carId] && !isHidden(carId));
/** Texte écrit pour Oran → ville de la voiture. */
export const carPlace = (s: string, carId?: string | null): string => placeText(s, agencyOf(carId));
/** Agence dont parle un client (« une voiture à Alger »), parmi les villes ouvertes. */
export const agencyIn = (text: string): Agency | null => {
  const n = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), t = ` ${n(text).replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')} `;
  return cur.list.find(a => [a.city, a.city_en, a.city_es].some(c => t.includes(` ${n(c).replace(/[^a-z0-9]+/g, ' ')} `)) || text.includes(a.city_ar)) ?? null;
};
/** Bloc pour les cerveaux qui répondent aux clients. '' tant qu'il n'y a qu'Oran. */
export function agenciesPrompt(base: { min_age: number; passport: boolean }, nameOf: (id: string) => string = () => ''): string {
  if (!cur.list.length) return '';
  return `\nNOS AGENCES (les textes ci-dessus décrivent ORAN ; pour un client qui parle d'une autre ville, remplace par CES infos) :\n${cur.list.map(a => {
    const cars = Object.entries(cur.cars).filter(([, v]) => v === a.id).map(([c]) => nameOf(c)).filter(Boolean), c = COUNTRIES[a.country]!;
    return `• ${a.city} (${c.name.fr}) : agence ${a.address}${a.maps_url ? ` (${a.maps_url})` : ''} ; livraison gratuite à l'aéroport ${deCity(a.airport || a.city)}${a.whatsapp ? ` ; WhatsApp +${a.whatsapp}` : ''} ; âge minimum ${a.min_age ?? base.min_age} ans ; passeport ${a.passport ?? base.passport ? 'conservé pendant la location' : 'vérifié puis rendu tout de suite'}${cars.length ? ` ; voitures de cette agence : ${cars.join(', ')}` : ''}.`;
  }).join('\n')}\nUne voiture se prend et se rend dans SA ville. Ville du client pas claire → demande-lui quelle ville. Ville sans agence → dis gentiment qu'on n'y loue pas encore, n'en promets pas l'ouverture.`;
}

// ── Villes prêtes à ajouter : noms et aéroport le plus proche (à vérifier avant d'ouvrir) ──
// [ville, arabe, anglais, espagnol, code aéroport, aéroport d'une autre ville]
type P = [string, string, string, string, string, string?];
const DZ: P[] = [
  ['Alger', 'الجزائر العاصمة', 'Algiers', 'Argel', 'ALG'], ['Constantine', 'قسنطينة', 'Constantine', 'Constantina', 'CZL'], ['Annaba', 'عنابة', 'Annaba', 'Annaba', 'AAE'], ['Tlemcen', 'تلمسان', 'Tlemcen', 'Tremecén', 'TLM'],
  ['Béjaïa', 'بجاية', 'Bejaia', 'Bugía', 'BJA'], ['Sétif', 'سطيف', 'Setif', 'Sétif', 'QSF'], ['Batna', 'باتنة', 'Batna', 'Batna', 'BLJ'], ['Biskra', 'بسكرة', 'Biskra', 'Biskra', 'BSK'], ['Jijel', 'جيجل', 'Jijel', 'Jijel', 'GJL'],
  ['Chlef', 'الشلف', 'Chlef', 'Chlef', 'CFK'], ['Mostaganem', 'مستغانم', 'Mostaganem', 'Mostaganem', 'ORN', 'Oran'], ['Sidi Bel Abbès', 'سيدي بلعباس', 'Sidi Bel Abbes', 'Sidi Bel Abbés', 'ORN', 'Oran'], ['Aïn Témouchent', 'عين تموشنت', 'Ain Temouchent', 'Ain Temouchent', 'ORN', 'Oran'],
  ['Mascara', 'معسكر', 'Mascara', 'Mascara', 'ORN', 'Oran'], ['Relizane', 'غليزان', 'Relizane', 'Relizane', 'ORN', 'Oran'], ['Tiaret', 'تيارت', 'Tiaret', 'Tiaret', 'TID'], ['Saïda', 'سعيدة', 'Saida', 'Saida', 'ORN', 'Oran'], ['Tissemsilt', 'تيسمسيلت', 'Tissemsilt', 'Tissemsilt', 'TID', 'Tiaret'],
  ['Blida', 'البليدة', 'Blida', 'Blida', 'ALG', 'Alger'], ['Boumerdès', 'بومرداس', 'Boumerdes', 'Boumerdés', 'ALG', 'Alger'], ['Tipaza', 'تيبازة', 'Tipaza', 'Tipasa', 'ALG', 'Alger'], ['Tizi Ouzou', 'تيزي وزو', 'Tizi Ouzou', 'Tizi Uzu', 'ALG', 'Alger'], ['Bouira', 'البويرة', 'Bouira', 'Bouira', 'ALG', 'Alger'], ['Médéa', 'المدية', 'Medea', 'Medea', 'ALG', 'Alger'], ['Aïn Defla', 'عين الدفلى', 'Ain Defla', 'Ain Defla', 'ALG', 'Alger'],
  ['Skikda', 'سكيكدة', 'Skikda', 'Skikda', 'CZL', 'Constantine'], ['Mila', 'ميلة', 'Mila', 'Mila', 'CZL', 'Constantine'], ['Oum El Bouaghi', 'أم البواقي', 'Oum El Bouaghi', 'Um el Buaghi', 'CZL', 'Constantine'], ['Guelma', 'قالمة', 'Guelma', 'Guelma', 'AAE', 'Annaba'], ['El Tarf', 'الطارف', 'El Tarf', 'El Tarf', 'AAE', 'Annaba'], ['Souk Ahras', 'سوق أهراس', 'Souk Ahras', 'Souk Ahras', 'AAE', 'Annaba'],
  ['Bordj Bou Arréridj', 'برج بوعريريج', 'Bordj Bou Arreridj', 'Bordj Bou Arreridj', 'QSF', 'Sétif'], ['M\'Sila', 'المسيلة', 'M\'Sila', 'M\'Sila', 'QSF', 'Sétif'], ['Khenchela', 'خنشلة', 'Khenchela', 'Jenchela', 'BLJ', 'Batna'], ['Tébessa', 'تبسة', 'Tebessa', 'Tébessa', 'TEE'], ['El Oued', 'الوادي', 'El Oued', 'El Oued', 'ELU'],
  ['Ghardaïa', 'غرداية', 'Ghardaia', 'Gardaya', 'GHA'], ['Ouargla', 'ورقلة', 'Ouargla', 'Uargla', 'OGX'], ['Hassi Messaoud', 'حاسي مسعود', 'Hassi Messaoud', 'Hassi Messaoud', 'HME'], ['Laghouat', 'الأغواط', 'Laghouat', 'Laghouat', 'LOO'], ['Djelfa', 'الجلفة', 'Djelfa', 'Djelfa', 'LOO', 'Laghouat'],
  ['El Bayadh', 'البيض', 'El Bayadh', 'El Bayadh', 'EBH'], ['Naâma', 'النعامة', 'Naama', 'Naama', 'MZW', 'Mécheria'], ['Béchar', 'بشار', 'Bechar', 'Bechar', 'CBH'], ['Adrar', 'أدرار', 'Adrar', 'Adrar', 'AZR'], ['Timimoun', 'تيميمون', 'Timimoun', 'Timimoun', 'TMX'], ['Tamanrasset', 'تمنراست', 'Tamanrasset', 'Tamanrasset', 'TMR'], ['Djanet', 'جانت', 'Djanet', 'Djanet', 'DJG'], ['Illizi', 'إليزي', 'Illizi', 'Illizi', 'VVZ'], ['Tindouf', 'تندوف', 'Tindouf', 'Tinduf', 'TIN'],
];
const ES: P[] = [
  ['Alicante', 'أليكانتي', 'Alicante', 'Alicante', 'ALC'], ['Barcelone', 'برشلونة', 'Barcelona', 'Barcelona', 'BCN'], ['Madrid', 'مدريد', 'Madrid', 'Madrid', 'MAD'], ['Valence', 'فالنسيا', 'Valencia', 'Valencia', 'VLC'], ['Malaga', 'مالقة', 'Malaga', 'Málaga', 'AGP'], ['Séville', 'إشبيلية', 'Seville', 'Sevilla', 'SVQ'],
  ['Almería', 'ألميريا', 'Almeria', 'Almería', 'LEI'], ['Murcie', 'مرسية', 'Murcia', 'Murcia', 'RMU'], ['Grenade', 'غرناطة', 'Granada', 'Granada', 'GRX'], ['Palma de Majorque', 'بالما دي مايوركا', 'Palma de Mallorca', 'Palma de Mallorca', 'PMI'], ['Bilbao', 'بلباو', 'Bilbao', 'Bilbao', 'BIO'], ['Ibiza', 'إيبيزا', 'Ibiza', 'Ibiza', 'IBZ'], ['Saragosse', 'سرقسطة', 'Zaragoza', 'Zaragoza', 'ZAZ'],
  ['Benidorm', 'بنيدورم', 'Benidorm', 'Benidorm', 'ALC', 'Alicante'], ['Marbella', 'ماربيا', 'Marbella', 'Marbella', 'AGP', 'Malaga'], ['Torrevieja', 'توريفييخا', 'Torrevieja', 'Torrevieja', 'ALC', 'Alicante'],
];
export const slug = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
const OTHER_AIR: Record<string, P> = { Oran: ['Oran', 'وهران', 'Oran', 'Orán', 'ORN'], 'Mécheria': ['Mécheria', 'المشرية', 'Mecheria', 'Mecheria', 'MZW'] };
const preset = (country: string, l: P[]) => l.map((p): Agency => {
  const air = p[5] ? (l.find(x => x[0] === p[5]) ?? OTHER_AIR[p[5]]!) : p;
  return { id: slug(p[0]), country, city: p[0], city_ar: p[1], city_en: p[2], city_es: p[3], airport: air[0], airport_ar: air[1], airport_en: air[2], airport_es: air[3], iata: p[4], address: '', maps_url: '', whatsapp: '', court: '', min_age: null, passport: country === 'DZ' ? null : false };
});
export const PRESETS: Agency[] = [...preset('DZ', DZ), ...preset('ES', ES)];
