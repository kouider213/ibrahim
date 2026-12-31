/**
 * MENUS DE LA SEMAINE + LISTE DE COURSES (remis le 31/12 à sa demande, retirés le 31/10).
 * Zéro IA : une base de plats simples, tous halal, avec leurs quantités → calories et protéines CALCULÉES, liste de courses exacte.
 * Ce qui décide : son objectif du jour (compteur calories), ce qu'il mange déjà et aime, ce qu'il a refusé (retenu pour toujours),
 * les jours où l'appétit est plus faible, le ramadan. Le soir = plat pour toute la maison ; le reste = pour lui seul.
 * Kouider seulement : jamais servi aux profils invités (le menu laisserait deviner des informations de santé).
 */
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

export type Slot = 'matin' | 'midi' | 'collation' | 'soir';
type Rayon = 'Boucherie halal' | 'Poisson' | 'Fruits et légumes' | 'Frais et œufs' | 'Épicerie' | 'Pain' | 'Surgelés';
interface Ing { n: string; r: Rayon; k: number; p: number; c: number; f: number; piece?: number; unit?: string; stock?: boolean }
const I = (n: string, r: Rayon, k: number, p: number, c: number, f: number, o: Partial<Ing> = {}): Ing => ({ n, r, k, p, c, f, ...o });
// Valeurs moyennes pour 100 g (cru, sauf mention) ; piece = poids moyen d'une pièce ; stock = se garde longtemps (« vérifie si tu en as »)
export const ING: Record<string, Ing> = {
  poulet: I('Blanc de poulet halal', 'Boucherie halal', 110, 23, 0, 1.5), cuisse: I('Cuisses de poulet halal', 'Boucherie halal', 180, 18, 0, 12),
  dinde: I('Escalope de dinde halal', 'Boucherie halal', 107, 24, 0, 1), kefta: I('Viande hachée de bœuf halal maigre', 'Boucherie halal', 155, 21, 0, 8),
  agneau: I('Viande de tajine halal (agneau ou veau, maigre)', 'Boucherie halal', 160, 20, 0, 9), foie: I('Foie halal (kebda)', 'Boucherie halal', 135, 20, 4, 4),
  steak: I('Steak de bœuf halal maigre', 'Boucherie halal', 135, 22, 0, 5), merguez: I('Merguez halal', 'Boucherie halal', 270, 16, 1, 22),
  sardine: I('Sardines fraîches ou surgelées', 'Poisson', 160, 20, 0, 9), cabillaud: I('Cabillaud', 'Poisson', 80, 18, 0, 0.7), saumon: I('Pavé de saumon', 'Poisson', 205, 20, 0, 14),
  fume: I('Saumon fumé', 'Poisson', 180, 22, 0.5, 10), crevette: I('Crevettes décortiquées', 'Surgelés', 85, 19, 0, 0.8), thon: I('Thon au naturel (boîte)', 'Épicerie', 110, 25, 0, 1, { piece: 110, unit: 'boîte', stock: true }),
  oeuf: I('Œufs', 'Frais et œufs', 143, 12.6, 0.7, 9.7, { piece: 55, unit: 'œuf' }), skyr: I('Skyr nature', 'Frais et œufs', 62, 11, 4, 0.2), blanc: I('Fromage blanc maigre', 'Frais et œufs', 50, 8, 4, 0.2),
  feta: I('Fromage frais ou feta allégée', 'Frais et œufs', 180, 15, 2, 13), rape: I('Fromage râpé allégé', 'Frais et œufs', 290, 30, 2, 18), lait: I('Lait demi-écrémé', 'Frais et œufs', 46, 3.4, 4.8, 1.6),
  paingris: I('Pain gris ou complet', 'Pain', 245, 9, 45, 2.5), kesra: I('Galette ou wrap complet', 'Pain', 290, 9, 48, 6, { piece: 60, unit: 'galette' }),
  pdt: I('Pommes de terre', 'Fruits et légumes', 80, 2, 17, 0.1), patate: I('Patates douces', 'Fruits et légumes', 86, 1.6, 20, 0.1), carotte: I('Carottes', 'Fruits et légumes', 38, 0.8, 8, 0.2),
  courgette: I('Courgettes', 'Fruits et légumes', 18, 1.2, 3, 0.3), brocoli: I('Brocoli', 'Fruits et légumes', 34, 2.8, 4, 0.4), haricot: I('Haricots verts', 'Surgelés', 32, 2, 5, 0.2),
  tomate: I('Tomates', 'Fruits et légumes', 18, 0.9, 3, 0.2), concombre: I('Concombre', 'Fruits et légumes', 14, 0.7, 2.5, 0.1), salade: I('Salade verte', 'Fruits et légumes', 15, 1.3, 2, 0.2), oignon: I('Oignons', 'Fruits et légumes', 40, 1.1, 8, 0.1),
  poivron: I('Poivrons', 'Fruits et légumes', 28, 1, 5, 0.3), epinard: I('Épinards', 'Surgelés', 25, 2.9, 1.5, 0.4), aubergine: I('Aubergines', 'Fruits et légumes', 25, 1, 5, 0.2), citron: I('Citrons', 'Fruits et légumes', 30, 1, 5, 0.3, { piece: 80, unit: 'citron' }),
  banane: I('Bananes', 'Fruits et légumes', 90, 1.1, 20, 0.3, { piece: 120, unit: 'banane' }), fruits: I('Fruits rouges surgelés', 'Surgelés', 45, 1, 8, 0.4), pomme: I('Pommes', 'Fruits et légumes', 53, 0.3, 12, 0.2, { piece: 150, unit: 'pomme' }),
  riz: I('Riz basmati', 'Épicerie', 350, 8, 77, 0.9, { stock: true }), boulgour: I('Boulgour', 'Épicerie', 345, 12, 69, 1.5, { stock: true }), semoule: I('Semoule de couscous complète', 'Épicerie', 350, 13, 68, 2, { stock: true }), pates: I('Pâtes complètes', 'Épicerie', 345, 13, 64, 2.5, { stock: true }),
  avoine: I('Flocons d\'avoine', 'Épicerie', 370, 13, 60, 7, { stock: true }), lentille: I('Lentilles sèches', 'Épicerie', 340, 25, 50, 1.5, { stock: true }), feve: I('Fèves ou pois cassés secs', 'Épicerie', 335, 24, 48, 1.5, { stock: true }), pois: I('Pois chiches (bocal)', 'Épicerie', 120, 7, 16, 2.5, { stock: true }),
  huile: I('Huile d\'olive', 'Épicerie', 890, 0, 0, 100, { stock: true }), noix: I('Amandes ou noix non salées', 'Épicerie', 620, 20, 9, 54, { stock: true }), datte: I('Dattes', 'Épicerie', 280, 2, 65, 0.3, { stock: true }), tomatoes: I('Tomates concassées (boîte)', 'Épicerie', 22, 1.2, 4, 0.2, { stock: true }),
};
export interface Dish { id: string; t: string; s: Slot[]; min: number; i: Record<string, number>; how: string[]; doux?: boolean; fish?: boolean; key?: string }
// i = grammes pour UNE personne. doux = facile à digérer, petit volume.
export const DISHES: Dish[] = [
  { id: 'oeufs-pain', t: 'Œufs brouillés, pain gris et tomate', s: ['matin'], min: 8, i: { oeuf: 165, paingris: 60, tomate: 100, huile: 4 }, how: ['Coupe la tomate et fais-la revenir 2 min.', 'Ajoute les œufs battus, remue à feu doux 3 min.', 'Sers avec le pain grillé.'], key: 'oeuf' },
  { id: 'skyr-avoine', t: 'Skyr, avoine et fruits rouges', s: ['matin'], min: 3, i: { skyr: 250, avoine: 40, fruits: 100, noix: 10 }, how: ['Mets le skyr dans un bol.', 'Ajoute l\'avoine, les fruits et les amandes.'], doux: true, key: 'skyr' },
  { id: 'saumon-tartine', t: 'Tartines saumon fumé et fromage frais', s: ['matin', 'midi'], min: 5, i: { fume: 90, paingris: 80, feta: 40, concombre: 100 }, how: ['Grille le pain.', 'Étale le fromage, pose le saumon et le concombre.', 'Un peu de citron et de poivre.'], fish: true, key: 'saumon' },
  { id: 'omelette-feta', t: 'Omelette épinards et feta', s: ['matin', 'midi'], min: 10, i: { oeuf: 165, epinard: 120, feta: 40, paingris: 40, huile: 4 }, how: ['Fais fondre les épinards 4 min.', 'Verse les œufs battus, ajoute la feta.', 'Plie quand le dessous est doré.'], key: 'oeuf' },
  { id: 'porridge', t: 'Porridge banane et fromage blanc', s: ['matin'], min: 6, i: { avoine: 45, lait: 200, blanc: 200, banane: 90 }, how: ['Chauffe l\'avoine dans le lait 4 min en remuant.', 'Ajoute le fromage blanc et la banane.'], doux: true, key: 'cereale' },
  { id: 'dinde-galette', t: 'Galette dinde, œuf et crudités', s: ['matin', 'midi'], min: 12, i: { dinde: 110, kesra: 60, oeuf: 55, salade: 50, tomate: 80, huile: 4 }, how: ['Cuis la dinde en lamelles 6 min avec du paprika.', 'Ajoute l\'œuf au plat.', 'Roule le tout avec les crudités.'], key: 'dinde' },
  { id: 'poulet-riz', t: 'Bol poulet, riz et brocoli', s: ['midi', 'soir'], min: 25, i: { poulet: 170, riz: 65, brocoli: 180, huile: 6, citron: 20 }, how: ['Lance le riz.', 'Cuis le poulet en dés 8 min avec curcuma, ail et citron.', 'Brocoli 6 min à la vapeur.'], key: 'poulet' },
  { id: 'poulet-pdt', t: 'Poulet rôti, pommes de terre et carottes', s: ['soir'], min: 50, i: { cuisse: 200, pdt: 220, carotte: 130, oignon: 50, huile: 5 }, how: ['Four à 200 °C.', 'Mets tout dans un plat avec ail, paprika, un peu d\'huile.', '45 min, retourne à mi-cuisson. Enlève la peau du poulet dans ton assiette.'], key: 'poulet' },
  { id: 'sardines', t: 'Sardines au four, pommes de terre et salade', s: ['soir'], min: 30, i: { sardine: 200, pdt: 200, salade: 80, tomate: 100, huile: 5, citron: 20 }, how: ['Four à 210 °C, pommes de terre en fines tranches 25 min.', 'Sardines avec ail, cumin, citron : 10 min.', 'Sers avec la salade.'], fish: true, key: 'sardine' },
  { id: 'cabillaud', t: 'Cabillaud, purée de carottes et œuf dur', s: ['soir', 'midi'], min: 30, i: { cabillaud: 200, carotte: 200, pdt: 130, oeuf: 55, huile: 7 }, how: ['Cuis carottes et pommes de terre 20 min, écrase.', 'Cabillaud 8 min à la poêle, citron et persil.', 'Ajoute l\'œuf dur.'], doux: true, fish: true, key: 'cabillaud' },
  { id: 'kefta-legumes', t: 'Kefta aux œufs, sauce tomate et courgettes', s: ['soir'], min: 30, i: { kefta: 160, tomatoes: 150, courgette: 150, oeuf: 55, oignon: 40, paingris: 50, huile: 3 }, how: ['Forme des petites boulettes avec cumin et persil.', 'Sauce tomate et oignon 10 min, ajoute kefta et courgettes 12 min.', 'Casse les œufs dessus, couvre 4 min.'], key: 'kefta' },
  { id: 'kebda', t: 'Kebda, légumes vapeur et boulgour', s: ['soir', 'midi'], min: 25, i: { foie: 160, boulgour: 55, haricot: 150, oignon: 50, huile: 7, citron: 15 }, how: ['Lance le boulgour 12 min.', 'Foie en dés 5 min à feu vif, ail, cumin, citron.', 'Haricots verts à la vapeur.'], key: 'kebda' },
  { id: 'tajine-poulet', t: 'Tajine de poulet aux légumes', s: ['soir'], min: 55, i: { cuisse: 190, carotte: 120, courgette: 120, pdt: 120, oignon: 60, paingris: 40, huile: 5 }, how: ['Fais dorer le poulet avec l\'oignon, gingembre et curcuma.', 'Ajoute les légumes et un verre d\'eau.', '40 min à couvert, feu doux.'], doux: true, key: 'tajine' },
  { id: 'couscous', t: 'Couscous léger aux sept légumes', s: ['soir'], min: 70, i: { agneau: 150, semoule: 65, carotte: 100, courgette: 100, pois: 60, tomate: 60, oignon: 40, huile: 4 }, how: ['Fais revenir la viande, oignon et épices.', 'Ajoute légumes et eau, 50 min.', 'Semoule à la vapeur. Beaucoup de légumes, peu de semoule dans ton assiette.'], key: 'couscous' },
  { id: 'bissara', t: 'Bissara, œufs durs et pain gris', s: ['soir', 'midi'], min: 45, i: { feve: 65, oeuf: 110, paingris: 50, huile: 7, citron: 15 }, how: ['Cuis les fèves 40 min avec ail et cumin.', 'Mixe, ajoute le citron et un filet d\'huile.', 'Sers avec les œufs durs.'], doux: true, key: 'bissara' },
  { id: 'chorba', t: 'Chorba frik au poulet', s: ['soir'], min: 45, i: { poulet: 150, boulgour: 45, tomatoes: 120, pois: 60, carotte: 60, oignon: 50, huile: 5 }, how: ['Fais revenir poulet, oignon et épices.', 'Ajoute tomates, pois chiches et 1 litre d\'eau.', '20 min, puis le blé concassé 15 min. Coriandre à la fin.'], doux: true, key: 'soupe' },
  { id: 'pates-thon', t: 'Salade de pâtes au thon et œuf', s: ['midi'], min: 15, i: { pates: 60, thon: 110, oeuf: 55, tomate: 100, concombre: 80, huile: 7 }, how: ['Cuis les pâtes, rince à l\'eau froide.', 'Ajoute thon, œuf dur, légumes, citron et huile.'], fish: true, key: 'thon' },
  { id: 'steak-patate', t: 'Steak, patate douce et haricots verts', s: ['soir', 'midi'], min: 30, i: { steak: 160, patate: 200, haricot: 150, huile: 6 }, how: ['Patate douce en dés au four 25 min à 200 °C.', 'Steak 3 min de chaque côté, bien cuit au centre si tu préfères.', 'Haricots à la vapeur.'], key: 'boeuf' },
  { id: 'crevettes-riz', t: 'Riz aux crevettes et poivrons', s: ['soir'], min: 25, i: { crevette: 190, riz: 65, poivron: 120, oignon: 40, tomate: 60, huile: 7 }, how: ['Lance le riz.', 'Poivrons et oignon 8 min, tomate et paprika.', 'Crevettes 4 min, mélange avec le riz.'], fish: true, key: 'paella' },
  { id: 'saumon-boulgour', t: 'Saumon au four, boulgour et courgettes', s: ['soir'], min: 25, i: { saumon: 160, boulgour: 50, courgette: 180, citron: 20, huile: 2 }, how: ['Four à 190 °C, saumon et courgettes 15 min.', 'Boulgour 12 min.', 'Citron et aneth.'], fish: true, key: 'saumon' },
  { id: 'dinde-lentilles', t: 'Lentilles à la dinde', s: ['midi', 'soir'], min: 35, i: { dinde: 140, lentille: 60, carotte: 80, oignon: 40, tomatoes: 60, huile: 6 }, how: ['Fais revenir oignon, carotte et dinde.', 'Ajoute lentilles, tomate et eau.', '25 min à feu doux.'], key: 'dinde' },
  { id: 'burger-maison', t: 'Smash burger maison, salade et frites au four', s: ['soir'], min: 35, i: { kefta: 150, paingris: 70, rape: 15, pdt: 160, salade: 60, tomate: 60, huile: 4 }, how: ['Pommes de terre au four 25 min.', 'Écrase la viande sur la poêle très chaude, 2 min de chaque côté.', 'Monte avec fromage, salade et tomate.'], key: 'burger' },
  { id: 'aubergine-kefta', t: 'Aubergines gratinées à la viande', s: ['soir'], min: 45, i: { kefta: 150, aubergine: 220, tomatoes: 120, rape: 20, riz: 40, huile: 4 }, how: ['Aubergines en tranches au four 20 min.', 'Alterne avec la viande et la tomate.', 'Un peu de fromage, 20 min à 190 °C.'], key: 'aubergine' },
  { id: 'soupe-poulet', t: 'Soupe de légumes, poulet et pain gris', s: ['soir', 'midi'], min: 35, i: { poulet: 150, carotte: 120, courgette: 120, pdt: 100, oignon: 40, paingris: 40, huile: 5 }, how: ['Cuis les légumes 20 min, mixe.', 'Poulet en dés à la poêle 8 min, ajoute-le dans la soupe.'], doux: true, key: 'soupe' },
  { id: 'skyr-fruit', t: 'Skyr et banane', s: ['collation'], min: 1, i: { skyr: 200, banane: 80 }, how: ['Mélange.'], doux: true },
  { id: 'oeufs-durs', t: '2 œufs durs et une pomme', s: ['collation'], min: 10, i: { oeuf: 110, pomme: 120 }, how: ['Œufs 9 min dans l\'eau bouillante.'] },
  { id: 'blanc-noix', t: 'Fromage blanc, amandes et une datte', s: ['collation'], min: 1, i: { blanc: 250, noix: 15, datte: 10 }, how: ['Mélange.'], doux: true },
];
const D = new Map(DISHES.map(d => [d.id, d]));
export const dish = (id: string): Dish | undefined => D.get(id);
const r5 = (n: number) => Math.round(n / 5) * 5;
export function macros(d: Dish, x = 1): { kcal: number; p: number; c: number; f: number } {
  const t = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const [k, g] of Object.entries(d.i)) { const i = ING[k]!; t.kcal += i.k * g / 100; t.p += i.p * g / 100; t.c += i.c * g / 100; t.f += i.f * g / 100; }
  return { kcal: Math.round(t.kcal * x), p: Math.round(t.p * x), c: Math.round(t.c * x), f: Math.round(t.f * x) };
}

export interface MenuMeal { slot: Slot; id: string; x: number; eaten?: boolean }
export interface MenuDay { date: string; light?: boolean; ramadan?: boolean; meals: MenuMeal[] }
export interface Menu { start: string; at: number; days: MenuDay[]; checks: Record<string, number>; kcal: number; protein: number; fit?: string }
export interface MenuPrefs { people: number; no: string[]; love: string[] }
export interface BuildCtx { start: string; kcal: number; protein: number; prefs: MenuPrefs; habits?: Record<string, number>; light?: string[]; ramadan?: string[]; recent?: string[]; salt?: number }
const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 1000) / 1000; };

function choose(slot: Slot, date: string, c: BuildCtx, used: Map<string, number>, day: string[], n: number, light: boolean, fish: number): Dish {
  const pool = DISHES.filter(d => d.s.includes(slot) && !c.prefs.no.includes(d.id) && !day.includes(d.id));
  const list = pool.length ? pool : DISHES.filter(d => d.s.includes(slot));
  const keysToday = day.map(id => D.get(id)?.key);
  const score = (d: Dish) => {
    const last = used.get(d.id), since = last == null ? 9 : n - last;
    return (since < 3 && slot !== 'collation' ? -8 : Math.min(since, 7) * 0.45)
      + (c.prefs.love.includes(d.id) ? 1.6 : 0) + Math.min(1.5, (c.habits?.[d.key ?? ''] ?? 0) * 0.25)
      + (light ? d.doux ? 3 : -2 : 0) + (d.key && keysToday.includes(d.key) ? -2.5 : 0)
      + (d.fish ? fish < 3 ? 1 : -2 : 0) + (c.recent?.includes(d.id) ? -1 : 0) + hash(`${d.id}${date}${c.salt ?? 0}`) * 1.8;
  };
  return [...list].sort((a, b) => score(b) - score(a))[0]!;
}
/** Portions de SON assiette : proches de son objectif, jamais énormes ni minuscules ; les jours légers, jamais au-dessus de la part normale. */
function portions(meals: MenuMeal[], kcal: number, light: boolean): void {
  const total = meals.reduce((a, m) => a + macros(D.get(m.id)!, 1).kcal, 0);
  const x = Math.max(0.75, Math.min(light ? 1 : 1.35, kcal / Math.max(1, total)));
  for (const m of meals) m.x = m.slot === 'collation' ? 1 : Math.round(x * 20) / 20;
}
export function buildMenu(c: BuildCtx, days = 7): Menu {
  const used = new Map<string, number>(), out: MenuDay[] = []; let fish = 0;
  for (let n = 0; n < days; n++) {
    const date = add(c.start, n), light = !!c.light?.includes(date), ram = !!c.ramadan?.includes(date), ids: string[] = [], meals: MenuMeal[] = [];
    for (const slot of (ram ? ['soir', 'collation', 'matin'] : ['matin', 'midi', 'collation', 'soir']) as Slot[]) {
      const d = choose(slot, date, c, used, ids, n, light, fish);
      ids.push(d.id); used.set(d.id, n); if (d.fish) fish++;
      meals.push({ slot, id: d.id, x: 1 });
    }
    portions(meals, c.kcal, light);
    out.push({ date, ...(light ? { light } : {}), ...(ram ? { ramadan: true } : {}), meals });
  }
  return { start: c.start, at: Date.now(), days: out, checks: {}, kcal: c.kcal, protein: c.protein };
}

/** Objectif changé de plus de 8 % : nouvelles portions pour les jours à venir. */
export function refit(m: Menu, kcal: number, protein: number, from: string): boolean {
  m.protein = protein;
  if (Math.abs(kcal - m.kcal) / m.kcal < 0.08) return false;
  m.kcal = kcal; for (const d of m.days) if (d.date >= from) portions(d.meals, kcal, !!d.light);
  return true;
}

export interface ShopLine { key: string; name: string; qty: string; rayon: string; stock?: boolean; done: boolean; hand?: boolean }
/** Liste exacte : le plat du soir × les personnes de la maison, le reste pour lui seul. Seulement les jours pas encore passés. */
export function shopping(m: Menu, people: number, from = m.start): ShopLine[] {
  const g = new Map<string, number>();
  for (const d of m.days) if (d.date >= from) for (const x of d.meals) {
    const mult = x.slot === 'soir' ? x.x + Math.max(0, people - 1) : x.x;
    for (const [k, q] of Object.entries(D.get(x.id)?.i ?? {})) g.set(k, (g.get(k) ?? 0) + q * mult);
  }
  const ORDER = ['Boucherie halal', 'Poisson', 'Fruits et légumes', 'Frais et œufs', 'Pain', 'Surgelés', 'Épicerie'];
  const qty = (i: Ing, q: number) => {
    if (i.piece) { const n = Math.ceil(q / i.piece - 0.1); return i.unit === 'œuf' ? `${Math.max(6, Math.ceil(n / 6) * 6)} œufs` : `${Math.max(1, n)} ${i.unit}${n > 1 ? 's' : ''}`; }
    const w = Math.max(50, Math.ceil(q / 50) * 50); return i.n.startsWith('Lait') || i.n.startsWith('Huile') ? w >= 1000 ? `${(w / 1000).toFixed(1).replace('.', ',')} L` : `${w} ml` : w >= 1000 ? `${(Math.ceil(w / 100) / 10).toString().replace('.', ',')} kg` : `${w} g`;
  };
  return [...g].map(([k, q]) => ({ key: k, name: ING[k]!.n, qty: qty(ING[k]!, q), rayon: ING[k]!.r as string, ...(ING[k]!.stock ? { stock: true } : {}), done: !!m.checks[k] }))
    .sort((a, b) => ORDER.indexOf(a.rayon) - ORDER.indexOf(b.rayon) || a.name.localeCompare(b.name));
}

// ── Données ────────────────────────────────────────────────────────────────
const K = 'kouider:forme:menu', PK = 'kouider:forme:menu:prefs', LIST = 'perso:liste:courses';
export const menuPrefs = async (): Promise<MenuPrefs> => ({ people: 5, no: [], love: [], ...await kvJson<Partial<MenuPrefs>>(PK, {}) });
const HABIT: Array<[RegExp, string]> = [[/œuf|oeuf|omelette/, 'oeuf'], [/skyr/, 'skyr'], [/saumon/, 'saumon'], [/c[ée]r[ée]ales|avoine|porridge/, 'cereale'], [/dinde/, 'dinde'], [/poulet/, 'poulet'], [/sardine/, 'sardine'], [/cabillaud|poisson/, 'cabillaud'], [/kefta/, 'kefta'], [/kebda|foie/, 'kebda'], [/tajine/, 'tajine'], [/couscous|berkoukes/, 'couscous'], [/bissara/, 'bissara'], [/soupe|chorba|harira/, 'soupe'], [/thon/, 'thon'], [/b[oœ]e?uf|steak/, 'boeuf'], [/paella|crevette/, 'paella'], [/burger/, 'burger'], [/aubergine/, 'aubergine']];
/** Ce qu'il mange vraiment depuis 45 jours (compteur calories) → le menu lui ressemble. */
export async function habits(): Promise<Record<string, number>> {
  const { recentMeals } = await import('./forme-food.js'), out: Record<string, number> = {};
  for (const m of await recentMeals('kouider', 60).catch(() => [])) for (const [re, k] of HABIT) if (re.test(m.title.toLowerCase())) out[k] = (out[k] ?? 0) + 1;
  return out;
}
async function context(start: string, salt: number, old: Menu | null): Promise<BuildCtx> {
  const F = await import('./forme.js'), food = await import('./forme-food.js'), R = await import('./ramadan.js');
  const [p, b, prefs, h, r] = await Promise.all([F.getFormeProfile('kouider'), food.foodBudget('kouider'), menuPrefs(), habits(), R.ramadanView().catch(() => null)]);
  const dates = Array.from({ length: 7 }, (_, i) => add(start, i));
  // Jours d'appétit plus faible : plats doux et petites parts
  const light = p.wegovy.on ? dates.filter(d => [1, 2].includes((new Date(`${d}T12:00:00Z`).getUTCDay() - p.wegovy.day + 7) % 7)) : [];
  return { start, kcal: b.target, protein: b.proteinGoal, prefs, habits: h, light, ramadan: r ? dates.filter(d => d >= r.start && d <= r.end) : [], recent: old?.days.flatMap(d => d.meals.map(m => m.id)) ?? [], salt };
}
let making: Promise<Menu> | null = null;
/** Le menu en cours ; refait tout seul quand il est fini. */
export async function currentMenu(force = false): Promise<Menu> {
  const today = localNow().date, old = await kvJson<Menu | null>(K, null);
  if (!force && old?.days?.some(d => d.date === today)) {
    if (old.fit === today) return old;
    // Une fois par jour : son objectif a bougé (guéri, plus actif…) → les portions suivent, les plats ne changent pas
    const b = await import('./forme-food.js').then(f => f.foodBudget('kouider')).catch(() => null);
    if (!b) return old;
    old.fit = today; refit(old, b.target, b.proteinGoal, today); await kvPut(K, old); return old;
  }
  return making ??= (async () => {
    const m = { ...buildMenu(await context(today, force ? Date.now() % 997 : 0, old)), fit: today };
    await kvPut(K, m); return m;
  })().finally(() => { making = null; });
}
export const SLOT_FR = (s: Slot, ram?: boolean) => ram ? ({ soir: 'Ftour', collation: 'Après le ftour', matin: 'Souhour', midi: 'Midi' } as const)[s] : ({ matin: 'Matin', midi: 'Midi', collation: 'Collation', soir: 'Soir' } as const)[s];
const handList = async (): Promise<Array<{ t: string; done?: boolean }>> => {
  const l = await kvJson<unknown>(LIST, []); return Array.isArray(l) ? l.map(x => typeof x === 'string' ? { t: x } : { t: String((x as { t?: string; text?: string }).t ?? (x as { text?: string }).text ?? ''), done: !!(x as { done?: boolean }).done }).filter(x => x.t) : [];
};
export async function menuView() {
  const [m, prefs, hand] = await Promise.all([currentMenu(), menuPrefs(), handList()]), today = localNow().date;
  const days = m.days.filter(d => d.date >= today).map(d => {
    const meals = d.meals.map(x => { const q = D.get(x.id)!; return { slot: x.slot, label: SLOT_FR(x.slot, d.ramadan), id: x.id, title: q.t, min: q.min, x: x.x, eaten: !!x.eaten, love: prefs.love.includes(x.id), ...macros(q, x.x), how: q.how,
      people: x.slot === 'soir' ? prefs.people : 1, ingredients: Object.entries(q.i).map(([k, g]) => ({ name: ING[k]!.n, g: r5(g * x.x) || Math.round(g * x.x) })) }; });
    return { date: d.date, light: !!d.light, ramadan: !!d.ramadan, meals, kcal: meals.reduce((a, y) => a + y.kcal, 0), p: meals.reduce((a, y) => a + y.p, 0) };
  });
  const list: ShopLine[] = [...shopping(m, prefs.people, today), ...hand.map(h => ({ key: `main:${h.t}`, name: h.t, qty: '', rayon: 'Ajouté par toi', done: !!m.checks[`main:${h.t}`] || !!h.done, hand: true }))];
  return { start: m.start, target: { kcal: m.kcal, p: m.protein }, people: prefs.people, refused: prefs.no.map(id => ({ id, title: D.get(id)?.t ?? id })), days, list };
}
export type MenuView = Awaited<ReturnType<typeof menuView>>;

export async function menuAction(a: { op: string; date?: string; slot?: string; key?: string; on?: boolean; id?: string; people?: number; name?: string }): Promise<string> {
  const m = await currentMenu(a.op === 'new'), prefs = await menuPrefs();
  const day = m.days.find(d => d.date === a.date), meal = day?.meals.find(x => x.slot === a.slot);
  if (a.op === 'new') return 'Nouveau menu prêt.';
  if (a.op === 'people') { prefs.people = Math.max(1, Math.min(12, Math.round(Number(a.people) || 5))); await kvPut(PK, prefs); return `Repas du soir pour ${prefs.people}.`; }
  if (a.op === 'check') { if (!a.key) throw new Error('produit manquant'); if (a.on === false) delete m.checks[a.key]; else m.checks[a.key] = Date.now(); await kvPut(K, m); return 'Noté.'; }
  if (a.op === 'unrefuse') { prefs.no = prefs.no.filter(x => x !== a.id); await kvPut(PK, prefs); return 'Ce plat peut revenir.'; }
  if (a.op === 'add' || a.op === 'del') {
    const t = String(a.name ?? '').trim().slice(0, 60); if (!t) throw new Error('produit manquant');
    const { boiteOutilsTool } = await import('./boite-outils.js'); const out = await boiteOutilsTool({ action: 'liste', nom: 'courses', op: a.op === 'add' ? 'ajouter' : 'retirer', texte: t }); if (out.startsWith('❌')) throw new Error(out); return a.op === 'add' ? `${t} ajouté à ta liste.` : `${t} retiré.`;
  }
  if (!day || !meal) throw new Error('Repas introuvable, recharge la page.');
  const d = D.get(meal.id)!;
  if (a.op === 'love') { prefs.love = prefs.love.includes(meal.id) ? prefs.love.filter(x => x !== meal.id) : [...prefs.love, meal.id].slice(-20); await kvPut(PK, prefs); return prefs.love.includes(meal.id) ? 'Retenu : ce plat reviendra plus souvent.' : 'D\'accord.'; }
  if (a.op === 'swap' || a.op === 'refuse') {
    if (a.op === 'refuse') { prefs.no = [...new Set([...prefs.no, meal.id])]; prefs.love = prefs.love.filter(x => x !== meal.id); await kvPut(PK, prefs); }
    const bad = prefs.no, others = new Set(m.days.flatMap(x => x.meals.map(y => y.id)));
    const c = await context(m.start, Date.now() % 997, null), n = m.days.indexOf(day);
    const used = new Map([...others].map(id => [id, n]));
    const fix = (dd: MenuDay, mm: MenuMeal) => { mm.id = choose(mm.slot, dd.date, { ...c, prefs: { ...prefs, no: [...bad, mm.id] } }, used, dd.meals.map(y => y.id), n, !!dd.light, 1).id; portions(dd.meals, m.kcal, !!dd.light); };
    const old = meal.id; fix(day, meal);
    if (a.op === 'refuse') for (const dd of m.days) for (const mm of dd.meals) if (mm.id === old && dd.date >= localNow().date) fix(dd, mm);
    await kvPut(K, m); return `${d.t} remplacé par : ${D.get(meal.id)!.t}.${a.op === 'refuse' ? ' Je ne te le proposerai plus.' : ''}`;
  }
  if (a.op === 'eaten') {
    if (meal.eaten) return 'Déjà compté.';
    meal.eaten = true; await kvPut(K, m);
    const { logMenuMeal } = await import('./forme-food.js');
    try { await logMenuMeal(d.t, Object.entries(d.i).map(([k, g]) => { const i = ING[k]!, q = g * meal.x; return { name: i.n, grams: Math.round(q), kcal: Math.round(i.k * q / 100), p: Math.round(i.p * q / 100), c: Math.round(i.c * q / 100), f: Math.round(i.f * q / 100) }; }), meal.slot, day.date); }
    catch (e) { meal.eaten = false; await kvPut(K, m); throw e; }
    return `${d.t} compté dans tes calories.`;
  }
  throw new Error('action inconnue');
}

// ── Telegram / voix ────────────────────────────────────────────────────────
const JF = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const jour = (d: string) => { const t = localNow().date; return d === t ? 'Aujourd\'hui' : d === add(t, 1) ? 'Demain' : `${cap(JF[new Date(`${d}T12:00:00Z`).getUTCDay()]!)} ${Number(d.slice(8))}`; };
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, ' ');
export type MenuAsk = { k: 'semaine' } | { k: 'jour'; date: string; slot?: Slot } | { k: 'courses' } | { k: 'new' } | { k: 'swap' | 'refuse'; date: string; slot: Slot };
/** Ses mots seulement. Ne prend jamais un repas qu'il raconte ni un ajout à sa liste (l'outil liste s'en charge). */
export function parseMenu(raw: string, today = localNow().date): MenuAsk | null {
  const s = plain(raw).trim(); if (s.length > 140 || /restaurant|resto|client|site|telegram|snack|\bapp\b/.test(s)) return null;
  const wd = JF.findIndex(j => new RegExp(`\\b${j}\\b`).test(s)), now = new Date(`${today}T12:00:00Z`).getUTCDay();
  const date = /\bdemain\b/.test(s) ? add(today, 1) : wd >= 0 ? add(today, (wd - now + 7) % 7) : today;
  const slot: Slot | undefined = /\b(soir|diner|souper)\b/.test(s) ? 'soir' : /\b(midi|dejeuner)\b/.test(s) && !/petit/.test(s) ? 'midi' : /\b(matin|petit dej\w*)\b/.test(s) ? 'matin' : /collation|gouter/.test(s) ? 'collation' : undefined;
  if (/\b(ajoute|rajoute|mets|enleve|retire|note|barre)\b/.test(s) && /\b(liste|courses)\b/.test(s)) return null;
  if (/\b(liste de(s)? courses?|ma liste pour (le |les )?(magasin|courses)|qu est ce que je dois acheter (a manger|pour les repas))\b/.test(s)) return { k: 'courses' };
  if (/\b(change|remplace|autre chose|j aime pas|je n aime pas|j en veux pas)\b/.test(s) && /\b(menu|repas|plat|diner)\b/.test(s)) return /\b(menu|repas)s?\b.{0,12}\bsemaine\b/.test(s) || (!slot && /\bmenu/.test(s)) ? { k: 'new' } : slot ? { k: /aime pas/.test(s) ? 'refuse' : 'swap', date, slot } : null;
  if (/\b(refais|nouveau|nouveaux|prepare|fais|cree)\b.{0,18}\bmenus?\b/.test(s)) return { k: 'new' };
  if (/\bmenus?\b/.test(s) && /\b(semaine|mes|mon|le|les)\b/.test(s) && !/semaine/.test(s) && (slot || /demain|aujourd|ce soir/.test(s) || wd >= 0)) return { k: 'jour', date, slot };
  if (/\b(mes|mon|le|les)\s+menus?\b|\brepas de la semaine\b|\bmenus? de la semaine\b/.test(s)) return { k: 'semaine' };
  if (/\b(qu est ce qu|quoi|c est quoi|on mange|je mange)\b/.test(s) && /\b(je mange quoi|on mange quoi|qu est ce qu (on|e je) (mange|cuisine|prepare)|quoi (a manger|manger)|le repas)\b/.test(s) && (slot || /demain|aujourd/.test(s))) return { k: 'jour', date, slot };
  return null;
}
export async function menuText(a: MenuAsk): Promise<string> {
  if (a.k === 'swap' || a.k === 'refuse') return menuAction({ op: a.k, date: a.date, slot: a.slot });
  if (a.k === 'new') await currentMenu(true);
  const v = await menuView();
  if (a.k === 'courses') {
    const left = v.list.filter(x => !x.done), rays = [...new Set(left.map(x => x.rayon))];
    if (!left.length) return '🛒 Tout est coché, rien à acheter pour ce menu.';
    return [`🛒 Ta liste de courses (repas du soir pour ${v.people}, le reste pour toi)`, ...rays.map(r => `\n${r}\n${left.filter(x => x.rayon === r).map(x => `• ${x.name}${x.qty ? ` : ${x.qty}` : ''}${x.stock ? ' (si tu n\'en as plus)' : ''}`).join('\n')}`), '\nTu coches au magasin dans FORME, onglet Repas, Menus.'].join('\n');
  }
  if (a.k === 'jour') {
    const d = v.days.find(x => x.date === a.date); if (!d) return 'Ce jour n\'est pas encore dans le menu. Il va jusqu\'à ' + jour(v.days.at(-1)!.date).toLowerCase() + '.';
    const ms = a.slot ? d.meals.filter(x => x.slot === a.slot) : d.meals;
    return [`🍽️ ${jour(d.date)}`, ...ms.map(x => `• ${x.label} : ${x.title} (${x.kcal} kcal, ${x.p} g de protéines, ${x.min} min)`), a.slot && ms[0] ? `\n${ms[0].how.map((h, i) => `${i + 1}. ${h}`).join('\n')}` : `Total ${d.kcal} kcal, ${d.p} g de protéines.`].join('\n');
  }
  return [`🍽️ Ton menu`, ...v.days.map(d => `\n${jour(d.date)}${d.light ? ' (léger)' : ''}\n${d.meals.filter(x => x.slot !== 'collation').map(x => `• ${x.label} : ${x.title}`).join('\n')}`), `\nObjectif : ${v.target.kcal} kcal et ${v.target.p} g de protéines par jour. Dis « change le repas de demain soir » ou « ma liste de courses ».`].join('\n');
}
/** Arrivé dans un supermarché : sa liste part toute seule, une fois par semaine de menu (place-reminders). */
export async function shopTrip(): Promise<{ wanted: boolean; send: () => Promise<string | null> }> {
  const m = await kvJson<Menu | null>(K, null), last = await kvJson<number>('kouider:forme:menu:shop', 0);
  const left = m ? shopping(m, (await menuPrefs()).people, localNow().date).filter(x => !x.done) : [];
  return { wanted: !!m && left.length > 3 && Date.now() - last > 5 * 86_400_000,
    send: async () => { await kvPut('kouider:forme:menu:shop', Date.now()); return menuText({ k: 'courses' }); } };
}
/** Une ligne pour son cerveau : il sait toujours ce qui est prévu à manger. */
export async function menuLine(): Promise<string> {
  const m = await kvJson<Menu | null>(K, null), t = localNow().date; if (!m) return '';
  const one = (date: string) => m.days.find(d => d.date === date)?.meals.filter(x => x.slot !== 'collation').map(x => `${x.slot} ${D.get(x.id)?.t}`).join(', ');
  const a = one(t), b = one(add(t, 1)); return a ? `MENU PRÉVU (FORME, Repas, Menus ; outil forme action menu / courses) : aujourd'hui ${a}${b ? ` ; demain ${b}` : ''}. Tu peux lui en parler, jamais lui reprocher d'avoir mangé autre chose.` : '';
}
