// STOCK PAR PRODUIT (27/11/2026, Kouider : « le stock par modèle, noté par nombre de points, les factures du fournisseur,
// préviens-moi quand je dois recommander, lequel je vends le plus, combien je gagne, mes best-sellers, les ruptures chez le
// fournisseur et les remplacements en attendant »).
// PRIVÉ : catalogue, factures, comptages et ventes vivent dans app_kv (perso:stock:*, perso:journal). Ce dépôt est public :
// aucun nom de marque, de modèle ni de prix ici, seulement la mécanique.
import { loadPrix, prixAt, piecesFrom } from './snus-prix.js';
import { kvJson, kvPut } from './ai-util.js';
import { localNow } from './morning-routine.js';

export interface Produit { id: string; brand: string; name: string; points?: number; color?: string; cost: number; active: boolean; rupture?: boolean; remplace?: string; aliases?: string[] }
// 09/12 : route = colis payé mais pas encore arrivé (DHL) → pas dans le stock en main tant qu'il n'est pas reçu ; recu = horodatage de réception.
// Anciennes commandes (sans route) = reçues le jour de la facture.
export interface Commande { id: string; d: string; lines: Array<{ pid: string; qty: number; unit: number }>; shipping?: number; taxes?: number; total?: number; route?: boolean; recu?: number; asked?: boolean }
/** Moment où la commande est entrée dans le stock en main (null = encore en route). */
export const arrivedAt = (o: Commande): number | null => o.route ? null : (o.recu ?? Date.parse(`${o.d}T23:00:00Z`));
type CountSnap = { at: number; counts: Record<string, number>; expected?: Record<string, number> };
type Entry = { d: string; t: 'vente' | 'achat' | 'depense'; cat: string; amount: number; qty?: number; pid?: string; at?: number; note?: string; mode?: string; pre?: string };
// 09/12 PRÉCOMMANDE CLIENT (« un client m'a commandé des Fox, il me paie aujourd'hui en avance ») : pièces RÉSERVÉES (même en route),
// argent encaissé quand il paie (vente au journal marquée pre → compte dans l'argent du jour, PAS dans la sortie de stock),
// le stock baisse à la LIVRAISON. Nom du client = donnée privée (app_kv seulement).
export interface Preco { id: string; d: string; client: string; pid: string; qty: number; amount: number; paid: number; livre?: number; at: number }
const PRE = 'perso:stock:precos', CAT = 'perso:stock:catalog', ORD = 'perso:stock:orders', CNT = 'perso:stock:count', HIST = 'perso:stock:counts', J = 'perso:journal';
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const piecesOf = (e: Entry) => Math.round(piecesFrom(e));

export const catalog = () => kvJson<Produit[]>(CAT, []);
export const orders = () => kvJson<Commande[]>(ORD, []);
export async function saveCatalog(l: Produit[]): Promise<void> { await kvPut(CAT, l); }
export const label = (p: Produit) => `${p.brand} ${p.points ? `${p.points} points` : p.name}`;

/** Coût réel d'une pièce dans une commande : prix unitaire × (total payé / total des articles) → livraison + taxes répartis. */
export function realUnit(o: Commande, unit: number): number {
  const items = o.lines.reduce((s, l) => s + l.qty * l.unit, 0);
  return o.total && items ? r2(unit * o.total / items) : unit;
}

export async function addCommande(o: Omit<Commande, 'id'>): Promise<Commande> {
  const l = await orders();
  const c: Commande = { ...o, id: Math.random().toString(36).slice(2, 9), lines: o.lines.filter(x => x.qty > 0) };
  l.push(c); l.sort((a, b) => a.d.localeCompare(b.d));
  await kvPut(ORD, l);
  // dernier prix d'achat par produit
  const cat = await catalog();
  for (const x of c.lines) { const p = cat.find(p => p.id === x.pid); if (p && x.unit > 0) p.cost = x.unit; }
  await saveCatalog(cat);
  return c;
}
export async function deleteCommande(id: string): Promise<void> { await kvPut(ORD, (await orders()).filter(o => o.id !== id)); }

/** Comptage de l'après-midi : ce qu'il a vraiment en main, modèle par modèle. */
// 09/12 : on garde ce que le stock AURAIT dû être juste avant le comptage → écart d'inventaire (pièces offertes, fumées, ventes oubliées).
export async function setCount(counts: Record<string, number>): Promise<void> {
  const clean = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))]));
  const before = await stockOverview().catch(() => null);
  const expected = before?.counted ? Object.fromEntries(before.products.filter(p => p.stock !== null).map(p => [p.id, p.stock!])) : undefined;
  const snap: CountSnap = { at: Date.now(), counts: clean, ...(expected ? { expected } : {}) };
  await kvPut(CNT, snap);
  const h = await kvJson<CountSnap[]>(HIST, []); h.push(snap); await kvPut(HIST, h.slice(-30));
  await import('./assidu.js').then(m => m.afterCount(expected, clean)).catch(e => console.warn('[stock] après comptage', e instanceof Error ? e.message : e));
}

/** Colis arrivé : la commande en route (la plus ancienne, ou id) entre dans le stock maintenant. lignes = quantités vraiment reçues (si différent). */
export async function receiveCommande(id?: string, recues?: Record<string, number>): Promise<Commande | null> {
  const l = await orders();
  const o = id ? l.find(x => x.id === id) : l.find(x => x.route);
  if (!o || !o.route) return null;
  if (recues) o.lines = o.lines.map(x => recues[x.pid] !== undefined ? { ...x, qty: Math.max(0, Math.round(recues[x.pid]!)) } : x).filter(x => x.qty > 0);
  delete o.route; o.recu = Date.now();
  await kvPut(ORD, l);
  return o;
}

/** 12/12 : bénéfice RÉEL du mois d'après ses ventes notées (30 derniers jours au plus, prix − coût réel du modèle).
 *  null tant qu'il n'y a pas 14 jours de ventes comptées en pièces. Utilisé par la projection au lieu du chiffre annoncé. */
export async function snusRealMonthly(): Promise<{ net: number; days: number; pieces: number; perDay: number } | null> {
  const today = localNow().date, d30 = addDays(today, -29);
  const [cat, ords, journal] = await Promise.all([catalog(), orders(), kvJson<Entry[]>(J, [])]);
  const l = journal.filter(e => e.t === 'vente' && e.cat === 'snus' && (e.qty ?? 0) > 0 && e.d >= d30).sort((a, b) => a.d.localeCompare(b.d));
  if (!l.length) return null;
  // Fenêtre = depuis la 1re vente comptée en pièces (avant, tout n'était pas noté)
  const days = Math.round((Date.parse(today) - Date.parse(l[0]!.d)) / 86_400_000) + 1;
  const lastOrd = [...ords].reverse().find(o => o.total && o.lines.length);
  const avg = lastOrd ? lastOrd.total! / lastOrd.lines.reduce((s, x) => s + x.qty, 0) : null;
  const cost = (pid?: string): number | null => {
    const o = pid ? [...ords].reverse().find(x => x.total && x.lines.some(y => y.pid === pid)) : undefined, y = o?.lines.find(z => z.pid === pid);
    return o && y ? realUnit(o, y.unit) : (pid ? cat.find(p => p.id === pid)?.cost : undefined) ?? avg;
  };
  const inWin = journal.filter(e => e.t === 'vente' && e.cat === 'snus' && e.d >= l[0]!.d);
  let net = 0, pieces = 0;
  for (const e of inWin) { const q = piecesFrom(e), c = cost(e.pid); if (c === null) return null; pieces += q; net += e.amount - q * c; }
  if (days < 14 || pieces < 30) return null;
  return { net: r2(net / days * 365 / 12), days, pieces: Math.round(pieces), perDay: r2(pieces / days) };
}

export async function stockOverview() {
  await loadPrix();
  const today = localNow().date, d30 = addDays(today, -30), d14 = addDays(today, -14);
  const [cat, ords, cnt, journal, pre] = await Promise.all([catalog(), orders(), kvJson<CountSnap | null>(CNT, null), kvJson<Entry[]>(J, []), precos()]);
  const sales = journal.filter(e => e.t === 'vente' && e.cat === 'snus');
  const countDay = cnt ? new Date(cnt.at).toISOString().slice(0, 10) : null;
  const lastOrder = (pid: string) => [...ords].reverse().find(o => o.lines.some(l => l.pid === pid));
  const rows = cat.map(p => {
    const s30 = sales.filter(e => e.pid === p.id && e.d >= d30);
    const sold30 = s30.reduce((s, e) => s + piecesOf(e), 0), eur30 = s30.reduce((s, e) => s + e.amount, 0);
    const lo = lastOrder(p.id); const lu = lo?.lines.find(l => l.pid === p.id);
    const realCost = lo && lu ? realUnit(lo, lu.unit) : p.cost;
    // Stock : comptage + arrivages après le comptage − ventes après le comptage
    let stock: number | null = null;
    if (cnt) {
      const inn = ords.filter(o => (arrivedAt(o) ?? 0) > cnt.at).flatMap(o => o.lines).filter(l => l.pid === p.id).reduce((s, l) => s + l.qty, 0);
      // Paiements de précommandes exclus : leurs pièces sortent à la livraison
      const out = sales.filter(e => e.pid === p.id && !e.pre && (e.at ?? 0) > cnt.at).reduce((s, e) => s + piecesOf(e), 0)
        + pre.filter(x => x.pid === p.id && x.livre && x.livre > cnt.at).reduce((s, x) => s + x.qty, 0);
      stock = Math.max(0, (cnt.counts[p.id] ?? 0) + inn - out);
    }
    const reserved = pre.filter(x => x.pid === p.id && !x.livre).reduce((s, x) => s + x.qty, 0);
    const route = ords.filter(o => o.route).flatMap(o => o.lines).filter(l => l.pid === p.id).reduce((s, l) => s + l.qty, 0);
    const perDay = sales.filter(e => e.pid === p.id && e.d >= d14).reduce((s, e) => s + piecesOf(e), 0) / 14 || sold30 / 30;
    const avgPrice = sold30 ? eur30 / sold30 : prixAt().normal;
    return { ...p, label: label(p), stock, route, reserved, sold30, avgPrice: r2(avgPrice), eur30: r2(eur30), perDay: r2(perDay), daysLeft: stock !== null && perDay > 0 ? Math.floor(stock / perDay) : null,
      realCost, marginPiece: r2(avgPrice - realCost), profit30: r2(eur30 - sold30 * realCost), lastBought: lo?.d ?? null,
      daysWithRoute: stock !== null && perDay > 0 ? Math.floor(Math.max(0, stock + route - reserved) / perDay) : null };
  });
  const unassigned = sales.filter(e => !e.pid && e.d >= d30).reduce((s, e) => s + piecesOf(e), 0);
  // Rythme des commandes (dates des factures)
  const dates = ords.map(o => o.d).sort();
  const gaps = dates.slice(1).map((d, i) => (Date.parse(d) - Date.parse(dates[i]!)) / 86_400_000).filter(g => g >= 1).slice(-6);
  const every = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 14;
  const last = dates.at(-1) ?? null;
  const nextOrder = last ? addDays(last, every) : null;
  const lead = 4;   // délai DHL Express + marge
  // Commande conseillée : couvrir (rythme + délai) jours au rythme de vente, ruptures remplacées
  const cover = every + lead;
  const advice0 = rows.filter(r => r.active).map(r => ({ r, need: Math.max(0, Math.ceil((r.perDay * cover - (r.stock ?? 0) - r.route + r.reserved) / 10) * 10) })).filter(x => x.need > 0);
  // 09/12 : modèle bientôt fini mais la MÊME marque a du surplus (ex. VELO 4/6 en route pour un VELO 5) → on propose le remplacement
  // au client au lieu d'une commande urgente ; seul ce qui n'est pas couvert reste à commander.
  const spare = new Map<string, number>();
  for (const r of rows) if (r.active && !r.rupture) spare.set(r.id, Math.max(0, Math.floor((r.stock ?? 0) + r.route - r.reserved - r.perDay * cover)));
  const swaps: Array<{ pid: string; label: string; with: string[]; pieces: number }> = [];
  const advice = advice0.map(({ r, need }) => {
    if (r.rupture && r.remplace) return { r, need };
    const mates = rows.filter(x => x.id !== r.id && x.brand === r.brand && (spare.get(x.id) ?? 0) > 0);
    let left = need; const used: string[] = []; let got = 0;
    for (const m of mates) { if (left <= 0) break; const take = Math.min(left, spare.get(m.id)!); spare.set(m.id, spare.get(m.id)! - take); left -= take; got += take; used.push(m.label); }
    if (got > 0) swaps.push({ pid: r.id, label: r.label, with: used, pieces: got });
    return { r, need: Math.max(0, Math.ceil(left / 10) * 10) };
  }).filter(x => x.need > 0);
  const cart = new Map<string, { pid: string; label: string; qty: number; note?: string }>();
  for (const { r, need } of advice) {
    const target = r.rupture && r.remplace ? rows.find(x => x.id === r.remplace) : r.rupture ? null : r;
    if (!target) continue;
    const prev = cart.get(target.id);
    cart.set(target.id, { pid: target.id, label: target.label, qty: (prev?.qty ?? 0) + need, note: r.rupture ? `${prev?.note ? `${prev.note}, ` : ''}remplace ${r.label} (rupture)` : prev?.note });
  }
  const cartList = [...cart.values()].sort((a, b) => b.qty - a.qty);
  const cartCost = cartList.reduce((s, c) => s + c.qty * (cat.find(p => p.id === c.pid)?.cost ?? 0), 0);
  // Livraison + taxes par pièce, commande par commande
  const avgSale = (() => { const q = sales.filter(e => e.d >= d30 && e.qty); const n = q.reduce((s, e) => s + e.qty!, 0); return n ? q.reduce((s, e) => s + e.amount, 0) / n : prixAt().normal; })();
  const perOrder = ords.filter(o => o.total && o.lines.length).map(o => { const n = o.lines.reduce((s, l) => s + l.qty, 0); return { id: o.id, d: o.d, pieces: n, total: o.total!, fees: r2((o.shipping ?? 0) + (o.taxes ?? 0)), feePiece: r2(((o.shipping ?? 0) + (o.taxes ?? 0)) / n), costPiece: r2(o.total! / n),
    // Rentabilité attendue : toutes les pièces vendues au prix moyen des 30 derniers jours
    revenue: r2(n * avgSale), profit: r2(n * avgSale - o.total!) }; });
  // Meilleurs jours (pièces) sur 60 jours
  const wd = DAYS.map((name, i) => ({ name, pieces: sales.filter(e => e.d >= addDays(today, -60) && new Date(`${e.d}T12:00:00Z`).getUTCDay() === i).reduce((s, e) => s + piecesOf(e), 0) }));
  // Autonomie : un colis en route compte (il arrive avant la rupture) ; la plus basse des modèles qui se vendent
  const minDays = Math.min(...rows.filter(r => r.active && !r.rupture && r.daysWithRoute !== null && cart.has(r.id)).map(r => r.daysWithRoute!), 999);
  const routeOrders = ords.filter(o => o.route).map(o => ({ id: o.id, d: o.d, pieces: o.lines.reduce((s, l) => s + l.qty, 0), days: Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${o.d}T12:00:00Z`)) / 86_400_000) }));
  // Valeur du stock en main : ce qu'il a coûté (tout compris) et ce qu'il rapportera vendu au prix moyen
  const value = { cost: r2(rows.reduce((s, r) => s + (r.stock ?? 0) * r.realCost, 0)), sale: r2(rows.reduce((s, r) => s + (r.stock ?? 0) * r.avgPrice, 0)), route: rows.reduce((s, r) => s + r.route, 0) };
  // Écart du dernier comptage : attendu − compté
  const ecart = cnt?.expected ? (() => {
    const lines = Object.keys({ ...cnt.expected, ...cnt.counts }).map(id => { const p = rows.find(r => r.id === id); const diff = (cnt.counts[id] ?? 0) - (cnt.expected![id] ?? 0); return { pid: id, label: p?.label ?? id, diff, eur: r2(diff * (p?.avgPrice ?? prixAt().normal)) }; }).filter(x => x.diff !== 0);
    return { d: countDay!, pieces: lines.reduce((s, x) => s + x.diff, 0), eur: r2(lines.reduce((s, x) => s + x.eur, 0)), lines };
  })() : null;
  const totalStock = cnt ? rows.reduce((s, r) => s + (r.stock ?? 0), 0) : null;
  return {
    clients: await clientsOverview().catch(() => ({ clients: [] as ClientRow[], ardoise: 0, late: [] as ClientRow[] })),
    precos: pre.filter(x => !x.livre || x.livre > Date.now() - 7 * 86_400_000).map(x => ({ ...x, label: (() => { const p = cat.find(c => c.id === x.pid); return p ? label(p) : x.pid; })(), inHand: (rows.find(r => r.id === x.pid)?.stock ?? 0) >= x.qty })),
    prix: prixAt(),
    products: rows.sort((a, b) => b.sold30 - a.sold30), unassigned, counted: countDay, totalStock, value, ecart, routeOrders, avgSale: r2(avgSale),
    orders: [...ords].reverse().map(o => ({ ...o, pieces: o.lines.reduce((s, l) => s + l.qty, 0) })),
    rhythm: { every, last, nextOrder, lead }, reorder: { swaps, urgent: cartList.length > 0 && (minDays <= lead + 2 || (nextOrder !== null && nextOrder <= addDays(today, 2))), minDays: minDays === 999 ? null : minDays, cart: cartList, cartCost: r2(cartCost) },
    perOrder, weekdays: wd,
    tips: tips(rows, perOrder, unassigned, cnt !== null, every, today, ecart),
  };
}

function tips(rows: Array<{ label: string; sold30: number; profit30: number; marginPiece: number; daysLeft: number | null; rupture?: boolean; active: boolean; stock: number | null; perDay: number; lastBought: string | null; route: number }>, per: Array<{ pieces: number; feePiece: number; costPiece: number; d: string }>, unassigned: number, counted: boolean, every: number, today: string, ecart: { pieces: number; eur: number; d: string } | null): Array<{ icon: string; title: string; text: string }> {
  const out: Array<{ icon: string; title: string; text: string }> = [];
  const add = (icon: string, title: string, text: string) => out.push({ icon, title, text });
  const sold = rows.filter(r => r.sold30 > 0).sort((a, b) => b.sold30 - a.sold30);
  if (!counted) add('🧮', 'Compte ton stock', 'Fais le comptage modèle par modèle (bouton « Compter mon stock ») : ensuite chaque vente le fait baisser tout seul.');
  if (unassigned > 0) add('🏷️', 'Ventes sans modèle', `${unassigned} pièces vendues ces 30 jours sans modèle. Choisis le modèle avant +1 (ou écris « 3 » + le nom du modèle sur Telegram) pour savoir ce qui part vraiment.`);
  if (sold[0]) add('🏆', 'Ton best-seller', `${sold[0].label} : ${sold[0].sold30} pièces en 30 jours. Ne sois jamais à court de celui-là.`);
  const best = [...rows].filter(r => r.sold30 > 0).sort((a, b) => b.profit30 - a.profit30)[0];
  if (best) add('💶', 'Celui qui rapporte le plus', `${best.label} : ${best.profit30.toFixed(0)} € de bénéfice en 30 jours (${best.marginPiece.toFixed(2)} € par pièce).`);
  const thin = [...rows].filter(r => r.sold30 > 0).sort((a, b) => a.marginPiece - b.marginPiece)[0];
  if (thin && thin.marginPiece < 2.5) add('📉', 'Marge la plus faible', `${thin.label} : ${thin.marginPiece.toFixed(2)} € par pièce. Évite la ristourne sur ce modèle.`);
  // 09/12 : un modèle qui vient d'arriver n'est pas « qui dort » (rien vendu parce qu'il n'était pas là)
  const sleeping = rows.filter(r => r.active && !r.rupture && (r.stock ?? 0) > 20 && r.sold30 === 0 && (!r.lastBought || r.lastBought <= addDays(today, -14)));
  if (sleeping.length) add('😴', 'Stock qui dort', `${sleeping.map(r => r.label).join(', ')} : en stock mais rien vendu en 30 jours. Commande-en moins la prochaine fois.`);
  const soon = rows.filter(r => r.active && !r.rupture && r.daysLeft !== null && r.daysLeft <= 5);
  if (soon.length) add('⏳', 'Bientôt à court', soon.map(r => `${r.label} (${r.daysLeft} j${r.route ? `, ${r.route} en route` : ''})`).join(', '));
  if (ecart && ecart.pieces < 0) add('🔎', 'Écart au dernier comptage', `Le ${ecart.d.slice(8)}/${ecart.d.slice(5, 7)} il manquait ${-ecart.pieces} pièce(s) par rapport aux ventes notées (≈ ${Math.round(-ecart.eur)} € de ventes). Pièces offertes, prises pour toi ou ventes oubliées : note-les avec +1 pour que la marge soit juste.`);
  const fresh = rows.filter(r => r.lastBought && r.lastBought > addDays(today, -14) && r.sold30 === 0 && (r.stock ?? 0) + r.route > 0);
  if (fresh.length) add('🆕', 'Nouveaux modèles à tester', `${fresh.map(r => r.label).join(', ')} : propose-les à tes habitués cette semaine. Dans 2 semaines je te dis s'ils valent la peine d'être recommandés.`);
  if (per.length >= 2) { const a = per.reduce((s, p) => s + p.feePiece, 0) / per.length; add('🚚', 'Livraison + taxes par pièce', `En moyenne ${a.toFixed(2)} € par pièce partent en DHL + taxes. Une commande de 360 pièces au lieu de 240 fait baisser ce coût par pièce (la livraison est presque fixe).`); }
  if (per.length) { const c = per[per.length - 1]!; add('🧾', 'Vrai prix d\'une pièce', `Dernière commande : ${c.costPiece.toFixed(2)} € la pièce tout compris (articles + DHL + taxes).`); }
  add('📅', 'Ton rythme de commande', `Tu commandes environ tous les ${every} jours. Commande 4 jours avant d'être à court (délai DHL).`);
  return out;
}

/** Alerte (job « argent ») : un modèle courant à moins de délai+2 jours, ou date de recommande atteinte. */
export async function jobStock(): Promise<string | null> {
  const s = await stockOverview().catch(() => null);
  if (!s) return null;
  // 09/12 : colis en route depuis plus que le délai DHL + 2 j → on demande UNE fois s'il est arrivé (sinon le stock en main reste faux)
  const l0 = await orders();   // 10/12 : le 1er colis en retard PAS encore demandé (avant : bloqué sur le 1er déjà demandé)
  const late = s.routeOrders.find(o => o.days >= s.rhythm.lead + 2 && !l0.find(x => x.id === o.id)?.asked);
  if (late) {
    const l = l0; const o = l.find(x => x.id === late.id);
    if (o && !o.asked) { o.asked = true; await kvPut(ORD, l);
      return `📦 Ta commande snus du ${late.d.slice(8)}/${late.d.slice(5, 7)} (${late.pieces} pièces) est arrivée ? Réponds « colis snus reçu » (ou « reçu sauf 10 VELO 4 » s'il manque quelque chose) : elle entre dans ton stock.`; }
  }
  if (!s.counted || !s.reorder.urgent || !s.reorder.cart.length) return null;
  return `📦 C'est le moment de recommander${s.reorder.minDays !== null ? ` (un modèle tient encore ≈ ${s.reorder.minDays} j${s.value.route ? ', colis en route compris' : ''})` : ''}.\nCommande conseillée :\n${s.reorder.cart.map(c => `• ${c.label} × ${c.qty}${c.note ? ` — ${c.note}` : ''}`).join('\n')}\n≈ ${Math.round(s.reorder.cartCost)} € d'articles (+ DHL et taxes). Détails : MON ARGENT › Stock.`;
}

/** Résumé Telegram « mon stock snus » : modèle par modèle, en route, valeur, quoi recommander. */
export async function stockText(): Promise<string> {
  const s = await stockOverview();
  if (!s.counted) return '📦 Ton stock n\'est pas encore compté : MON ARGENT › Stock › Compter (une fois), ensuite chaque vente et chaque colis le tiennent à jour.';
  const act = s.products.filter(p => p.active && ((p.stock ?? 0) > 0 || p.route > 0 || p.sold30 > 0));
  return [`📦 STOCK SNUS — ${s.totalStock} pièces en main${s.value.route ? ` + ${s.value.route} en route` : ''}`,
    ...act.map(p => `• ${p.label} : ${p.stock ?? 0}${p.route ? ` (+${p.route} en route)` : ''}${p.reserved ? ` — ${p.reserved} réservées` : ''}${p.daysLeft !== null ? ` — ≈ ${p.daysLeft} j` : ''}${p.rupture ? ' — rupture fournisseur' : ''}`),
    `Valeur : ${Math.round(s.value.cost)} € payés → ≈ ${Math.round(s.value.sale)} € une fois vendu (≈ ${Math.round(s.value.sale - s.value.cost)} € de bénéfice).`,
    ...(s.routeOrders.length ? [`🚚 En route : ${s.routeOrders.map(o => `commande du ${o.d.slice(8)}/${o.d.slice(5, 7)} (${o.pieces} pièces)`).join(', ')} — dis « colis snus reçu » à l'arrivée.`] : []),
    ...(s.precos.some(x => !x.livre) ? [`📝 Précommandes : ${s.precos.filter(x => !x.livre).map(x => `${x.client} ${x.label} × ${x.qty}${x.paid >= x.amount ? ' (payé)' : ''}`).join(', ')}.`] : []),
    ...s.reorder.swaps.map(w => `🔁 ${w.label} bientôt fini : propose ${w.with.join(' / ')} à la place (≈ ${w.pieces} pièces de surplus).`),
    ...(s.reorder.cart.length ? [`${s.reorder.urgent ? '⚠️ À recommander' : 'Prochaine commande conseillée'} : ${s.reorder.cart.map(c => `${c.label} × ${c.qty}`).join(', ')}.`] : ['✅ Rien à recommander pour l\'instant.']),
    ...(s.ecart && s.ecart.pieces < 0 ? [`🔎 Dernier comptage : ${-s.ecart.pieces} pièce(s) manquaient par rapport aux ventes notées.`] : [])].join('\n');
}

/** « 3 <modèle> », « 2 <modèle> » → produit (alias du catalogue privé). */
export async function findProduit(text: string): Promise<Produit | null> {
  const t = ` ${text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')} `;
  const cat = await catalog();
  let best: { p: Produit; n: number } | null = null;
  for (const p of cat) for (const a of p.aliases ?? []) { const al = a.toLowerCase(); if (t.includes(` ${al} `) || t.includes(` ${al}`) && al.length > 4) if (!best || al.length > best.n) best = { p, n: al.length }; }
  return best?.p ?? null;
}

// Alias en mémoire (pour l'analyse rapide d'un message Telegram, sans attendre la base) — rafraîchis toutes les 10 min
let aliasCache: Array<{ pid: string; a: string }> = []; let aliasAt = 0;
export function refreshAliases(): void {
  if (Date.now() - aliasAt < 10 * 60_000) return;
  aliasAt = Date.now();
  void catalog().then(c => { aliasCache = c.flatMap(p => (p.aliases ?? []).map(a => ({ pid: p.id, a: a.toLowerCase() }))).sort((x, y) => y.a.length - x.a.length); }).catch(() => {});
}
/** Produit nommé dans le texte (alias le plus long), null sinon. */
export function aliasHit(text: string): string | null {
  refreshAliases();
  const t = ` ${text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')} `;
  return aliasCache.find(x => t.includes(` ${x.a} `) || t.includes(` ${x.a}.`) || t.includes(` ${x.a},`))?.pid ?? null;
}

/** Produit de facture → produit du catalogue : alias, puis nom complet, puis mots du nom ; inconnu → créé (marque = 1er mot). */
async function matchOrCreate(raw: string, unit: number): Promise<Produit> {
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const t = norm(raw);
  const cat = await catalog();
  // Nom le plus long contenu dans la ligne (« Freezing Peppermint Max » gagne sur « Freezing Peppermint »)
  const byName = cat.map(p => ({ p, n: norm(`${p.brand} ${p.name}`), m: norm(p.name) }))
    .filter(x => t.includes(x.m) && t.includes(norm(x.p.brand))).sort((a, b) => b.m.length - a.m.length)[0]?.p;
  const hit = byName ?? await findProduit(raw);
  if (hit) return hit;
  const words = raw.trim().split(/\s+/);
  const brand = (words[0] ?? 'AUTRE').toUpperCase();
  let rest = words.slice(1).join(' ').replace(/\(.*?\)|\d+([.,]\d+)?\s*mg(\/\w+)?/gi, '').replace(new RegExp(`^${brand}\\s+`, 'i'), '').trim() || raw.trim();
  rest = rest.replace(/\s+/g, ' ');
  const p: Produit = { id: norm(`${brand} ${rest}`).replace(/ /g, '-').slice(0, 40), brand, name: rest, cost: unit, active: true, aliases: [norm(rest), norm(`${brand} ${rest}`)] };
  cat.push(p); await saveCatalog(cat); aliasAt = 0;
  return p;
}

/** Facture fournisseur (photo ou texte) → commande au stock : lignes reconnues ou créées, ruptures levées pour ce qui arrive. */
export async function commandeFromFacture(input: { d: string; lignes: Array<{ produit: string; qty: number; unit?: number; total?: number }>; shipping?: number; taxes?: number; total?: number; recu?: boolean }): Promise<string> {
  const lines: Commande['lines'] = []; const seen: string[] = [];
  for (const l of input.lignes) {
    const qty = Math.round(Number(l.qty) || 0); if (qty <= 0 || !l.produit) continue;
    const unit = r2(Number(l.unit) || (Number(l.total) ? Number(l.total) / qty : 0));
    const p = await matchOrCreate(String(l.produit), unit);
    lines.push({ pid: p.id, qty, unit }); seen.push(`• ${label(p)} × ${qty}${unit ? ` (${unit.toFixed(2).replace('.', ',')} €)` : ''}`);
  }
  if (!lines.length) return '❌ Aucune ligne lisible sur la facture (produit + quantité).';
  const ords = await orders();
  const pieces = lines.reduce((s, l) => s + l.qty, 0);
  if (ords.some(o => o.d === input.d && o.lines.reduce((s, l) => s + l.qty, 0) === pieces && (!input.total || o.total === input.total))) return `ℹ️ Cette facture du ${input.d} est déjà au stock (${pieces} pièces).`;
  await addCommande({ d: input.d, lines, shipping: input.shipping, taxes: input.taxes, total: input.total, ...(input.recu ? { recu: Date.now() } : { route: true }) });   // 10/12 : reçu = maintenant (pas la date de facture 23h)
  const cat = await catalog(); let back = 0;
  for (const p of cat) if (p.rupture && lines.some(l => l.pid === p.id)) { delete p.rupture; delete p.remplace; back++; }
  if (back) await saveCatalog(cat);
  const s = await stockOverview().catch(() => null);
  return [input.recu ? `📦 Facture ajoutée au STOCK : +${pieces} pièces.` : `📦 Facture enregistrée : ${pieces} pièces EN ROUTE (elles entrent dans le stock quand tu dis « colis snus reçu »).`, ...seen,
    ...(input.total ? [`Total payé ${input.total.toFixed(2).replace('.', ',')} € (livraison + taxes réparties sur chaque pièce).`] : []),
    ...(back ? [`✅ ${back} modèle(s) n'est/ne sont plus en rupture.`] : []),
    ...(s?.totalStock != null ? [`Stock en main ≈ ${s.totalStock} pièces${s.value.route ? ` + ${s.value.route} en route` : ''} (MON ARGENT › Stock).`] : [])].join('\n');
}

/** 09/12 : photo de facture fournisseur (app) → lignes lues par la vision. Rien n'est enregistré ici : l'app montre d'abord. */
export async function scanFacture(base64: string, mime: string): Promise<{ d: string; lignes: Array<{ produit: string; qty: number; total: number }>; shipping: number; taxes: number; total: number }> {
  const { vision, jsonOf } = await import('./media-util.js');
  const txt = await vision([{ base64: base64.replace(/^data:[^,]+,/, ''), mime }], `Facture d'un fournisseur de sachets de nicotine. Réponds UNIQUEMENT en JSON :
{"date":"AAAA-MM-JJ ou vide","lignes":[{"produit":"MARQUE + nom du modèle tel qu'écrit (sans le code entre parenthèses, garde le dosage)","qty":nombre,"total":montant de la ligne en €}],"shipping":frais de livraison €,"taxes":taxes €,"total":total payé TTC €}
Lis chaque ligne d'article. Nombres avec un point décimal. N'invente rien : 0 si absent.`, { quality: true, maxTokens: 1200 });
  const j = jsonOf<{ date?: string; lignes?: Array<{ produit?: string; qty?: number; total?: number }>; shipping?: number; taxes?: number; total?: number }>(txt);
  const lignes = (j?.lignes ?? []).map(l => ({ produit: String(l.produit ?? '').trim(), qty: Math.round(Number(l.qty) || 0), total: r2(Number(l.total) || 0) })).filter(l => l.produit && l.qty > 0);
  if (!lignes.length) throw new Error('Facture illisible : reprends la photo bien à plat, ou saisis-la à la main.');
  return { d: /^\d{4}-\d{2}-\d{2}$/.test(j?.date ?? '') ? j!.date! : localNow().date, lignes, shipping: r2(Number(j?.shipping) || 0), taxes: r2(Number(j?.taxes) || 0), total: r2(Number(j?.total) || 0) };
}

/** Facture validée dans l'app : stock (en route ou reçu) + l'argent (cash / compte / déjà noté). */
export async function factureApp(b: { d: string; lignes: Array<{ produit: string; qty: number; total?: number; unit?: number }>; shipping?: number; taxes?: number; total?: number; recu?: boolean; pay?: string }): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.d)) b.d = localNow().date;
  const msg = await commandeFromFacture({ d: b.d, lignes: b.lignes, shipping: b.shipping, taxes: b.taxes, total: b.total, recu: b.recu });
  if (msg.startsWith('ℹ️') || msg.startsWith('❌') || !b.total || !(b.pay === 'cash' || b.pay === 'compte')) return msg;
  const j = await kvJson<Entry[]>(J, []);
  j.push({ d: b.d, t: 'achat', cat: 'snus', amount: b.total, mode: b.pay === 'cash' ? 'cash' : 'carte', note: 'facture', at: Date.now() });
  await kvPut(J, j);
  const ma = await import('./mon-argent.js');
  await ma.moveCash(b.pay === 'cash' ? -b.total : 0, b.pay === 'compte' ? -b.total : 0, 'commande snus (facture)', 'commande');
  return `${msg}\n💶 ${b.total.toFixed(2).replace('.', ',')} € retirés ${b.pay === 'cash' ? 'du cash' : 'du compte'}.`;
}

// ─── PRÉCOMMANDES CLIENTS (09/12) ───────────────────────────────────────────
export const precos = () => kvJson<Preco[]>(PRE, []);
const eurs = (n: number) => `${n.toFixed(2).replace('.', ',').replace(',00', '')} €`;
async function encaisser(p: Preco, amount: number): Promise<void> {
  if (!(amount > 0)) return;
  const j = await kvJson<Entry[]>(J, []);
  const first = !j.some(e => e.pre === p.id);
  // 1er paiement porte les pièces (stats de vente du modèle), un complément = argent seul (qty 0)
  j.push({ d: localNow().date, t: 'vente', cat: 'snus', amount: r2(amount), mode: 'cash', note: 'precommande', at: Date.now(), pid: p.pid, qty: first ? p.qty : 0, pre: p.id });
  await kvPut(J, j);
  await (await import('./mon-argent.js')).moveCash(r2(amount), 0, `précommande ${p.client}`, 'vente');
}
/** Trouve la précommande ouverte d'un client (nom partiel, sans accents). */
async function findPreco(client: string, open = true): Promise<{ list: Preco[]; p: Preco | undefined }> {
  const n = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const list = await precos();
  const byId = list.find(x => x.id === client); if (byId) return { list, p: !open || !byId.livre ? byId : undefined };
  const c = n(client);
  const cands = list.filter(x => (!open || !x.livre) && (!c || n(x.client).includes(c) || c.includes(n(x.client))));
  return { list, p: cands.at(-1) };
}
export async function precoAdd(i: { client: string; produit?: string; pid?: string; qty: number; amount?: number; paye?: number | boolean }): Promise<string> {
  const qty = Math.round(Number(i.qty) || 0);
  if (!i.client?.trim() || qty <= 0) return '❌ Il me faut le client et le nombre de pièces.';
  const cat = await catalog();
  const prod = i.pid ? cat.find(c => c.id === i.pid) : i.produit ? (await findProduit(i.produit)) ?? cat.find(c => (`${c.brand} ${c.name}`).toLowerCase().includes(String(i.produit).toLowerCase())) : null;
  if (!prod) return `❌ Modèle « ${i.produit ?? '?'} » inconnu. Modèles : ${cat.filter(c => c.active).map(label).join(', ')}.`;
  const { snusPrice } = await import('./mon-argent.js');
  await loadPrix();
  const amount = Number(i.amount) > 0 ? r2(Number(i.amount)) : snusPrice(qty, 'normal').amount;
  const p: Preco = { id: Math.random().toString(36).slice(2, 9), d: localNow().date, client: i.client.trim().slice(0, 40), pid: prod.id, qty, amount, paid: 0, at: Date.now() };
  const l = await precos(); l.push(p); await kvPut(PRE, l);
  const pay = i.paye === true ? amount : Number(i.paye) > 0 ? Math.min(amount, Number(i.paye)) : 0;
  if (pay) { await encaisser(p, pay); p.paid = pay; await kvPut(PRE, l); }
  const s = await stockOverview(); const r = s.products.find(x => x.id === prod.id);
  const dispo = r ? (r.stock ?? 0) + r.route - r.reserved : 0;
  return [`📝 Précommande : ${p.client} — ${label(prod)} × ${qty} pour ${eurs(amount)}.`,
    pay ? `💵 ${eurs(pay)} encaissé${pay < amount ? ` (reste ${eurs(amount - pay)})` : ' (payé en entier)'} → dans ton cash et l'argent du jour.` : `💵 Pas encore payé : dis « ${p.client} a payé » quand il te donne l'argent.`,
    r && (r.stock ?? 0) >= qty ? `📦 Tu les as en main : réservées pour lui.` : r && r.route > 0 ? `🚚 Réservées sur ton colis en route : je te le rappelle à l'arrivée.` : `⚠️ Pas en stock ni en route : pense à les commander.`,
    ...(r && dispo < 0 ? [`⚠️ Tu as réservé plus de ${label(prod)} que tu n'en auras (${dispo}).`] : [])].join('\n');
}
export async function precoPay(client: string, amount?: number): Promise<string> {
  // Sans montant : tout ce que ce client doit (plusieurs ardoises comprises)
  if (!(Number(amount) > 0) && client) {
    const l = await precos(); const n = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const due = l.filter(x => x.paid < x.amount && (x.id === client || n(x.client) === n(client)));
    if (due.length > 1) { let tot = 0; for (const x of due) { const d = r2(x.amount - x.paid); await encaisser(x, d); x.paid = x.amount; tot += d; } await kvPut(PRE, l);
      return `💵 ${due[0]!.client} : ${eurs(r2(tot))} encaissés (${due.length} dettes soldées). Dans ton cash et l'argent du jour.`; }
  }
  const { list, p } = await findPreco(client, false);
  const cand = p && p.paid < p.amount ? p : list.filter(x => x.paid < x.amount && (!client || x.id === client || x.client.toLowerCase().includes(client.toLowerCase()))).at(-1);
  if (!cand) return `❌ Aucune précommande à payer${client ? ` pour « ${client} »` : ''}.`;
  const pay = Number(amount) > 0 ? Math.min(Number(amount), cand.amount - cand.paid) : cand.amount - cand.paid;
  await encaisser(cand, pay); cand.paid = r2(cand.paid + pay); await kvPut(PRE, list);
  return `💵 ${cand.client} : ${eurs(pay)} encaissé${cand.paid < cand.amount ? `, reste ${eurs(cand.amount - cand.paid)}` : ' — payé en entier'}. Dans ton cash et l'argent du jour.${cand.livre ? '' : ' Les pièces restent réservées jusqu\'à la livraison.'}`;
}
export async function precoDeliver(client: string): Promise<string> {
  const { list, p } = await findPreco(client);
  if (!p) return `❌ Aucune précommande à livrer${client ? ` pour « ${client} »` : ''}.`;
  p.livre = Date.now(); await kvPut(PRE, list);
  const prod = (await catalog()).find(c => c.id === p.pid);
  return `✅ Livré à ${p.client} : ${prod ? label(prod) : p.pid} × ${p.qty} (sorties du stock).${p.paid < p.amount ? `\n⚠️ Il te doit encore ${eurs(p.amount - p.paid)} — dis « ${p.client} a payé » quand c'est fait.` : ''}`;
}
export async function precoCancel(client: string, rembourse = false): Promise<string> {
  const { list, p } = await findPreco(client);
  if (!p) return `❌ Aucune précommande ouverte${client ? ` pour « ${client} »` : ''}.`;
  await kvPut(PRE, list.filter(x => x.id !== p.id));
  if (p.paid && rembourse) {
    await kvPut(J, (await kvJson<Entry[]>(J, [])).filter(e => e.pre !== p.id));
    await (await import('./mon-argent.js')).moveCash(-p.paid, 0, `remboursement précommande ${p.client}`, 'correction');
    return `🗑️ Précommande de ${p.client} annulée, ${eurs(p.paid)} remboursés (retirés du cash).`;
  }
  if (p.paid) { const j = await kvJson<Entry[]>(J, []); for (const e of j) if (e.pre === p.id) { delete e.pre; e.qty = 0; } await kvPut(J, j); }
  return `🗑️ Précommande de ${p.client} annulée, pièces libérées.${p.paid ? ` Les ${eurs(p.paid)} déjà payés restent dans ton argent (dis « annule et rembourse » s'il faut les rendre).` : ''}`;
}
export async function precoList(): Promise<string> {
  const s = await stockOverview();
  const open = s.precos.filter(x => !x.livre);
  if (!open.length) return '📝 Aucune précommande client en cours.';
  return ['📝 PRÉCOMMANDES', ...open.map(x => `• ${x.client} — ${x.label} × ${x.qty} — ${x.paid >= x.amount ? 'payé ✅' : x.paid ? `payé ${eurs(x.paid)} / ${eurs(x.amount)}` : `à payer ${eurs(x.amount)}`} — ${x.inHand ? 'prêt à livrer 📦' : 'en attente du colis 🚚'}`)].join('\n');
}
/** Après réception d'un colis : qui livrer maintenant. */
export async function precosReady(): Promise<string> {
  const s = await stockOverview();
  const ready = s.precos.filter(x => !x.livre && x.inHand);
  return ready.length ? `\n📝 À livrer maintenant : ${ready.map(x => `${x.client} (${x.label} × ${x.qty}${x.paid < x.amount ? `, encaisser ${eurs(x.amount - x.paid)}` : ', déjà payé'})`).join(' ; ')}.` : '';
}

// ─── CLIENTS & ARDOISE (09/12) ──────────────────────────────────────────────
// Fichier clients construit sur les ventes nommées (« 3 <modèle> à Karim », app « pour qui ? ») + précommandes.
// Ardoise = précommande LIVRÉE pas (entièrement) payée : « je lui ai donné 2 à crédit ».
export interface ClientRow { name: string; pieces: number; eur: number; visits: number; last: string; every: number | null; late: boolean; fav: string | null; owes: number; reserved: number }
export async function clientsOverview(): Promise<{ clients: ClientRow[]; ardoise: number; late: ClientRow[] }> {
  const today = localNow().date;
  const [j, pre, cat] = await Promise.all([kvJson<Array<Entry & { who?: string }>>(J, []), precos(), catalog()]);
  const key = (n: string) => n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const by = new Map<string, { name: string; days: Set<string>; pieces: number; eur: number; models: Map<string, number>; owes: number; reserved: number }>();
  const get = (name: string) => { const k = key(name); let c = by.get(k); if (!c) { c = { name, days: new Set(), pieces: 0, eur: 0, models: new Map(), owes: 0, reserved: 0 }; by.set(k, c); } return c; };
  for (const e of j) if (e.t === 'vente' && e.cat === 'snus' && e.who) { const c = get(e.who); c.days.add(e.d); c.pieces += e.qty ?? 0; c.eur += e.amount; if (e.pid) c.models.set(e.pid, (c.models.get(e.pid) ?? 0) + (e.qty ?? 0)); }
  for (const p of pre) {
    const c = get(p.client);
    if (p.livre) { c.owes += Math.max(0, p.amount - p.paid); const d = new Date(p.livre).toISOString().slice(0, 10); c.days.add(d); } else c.reserved += p.qty;
    // pièces/argent des précommandes (paiements au journal sans nom → comptés ici)
    c.pieces += p.livre ? p.qty : 0; c.eur += p.paid; c.models.set(p.pid, (c.models.get(p.pid) ?? 0) + p.qty);
  }
  const clients = [...by.values()].map(c => {
    const days = [...c.days].sort(); const last = days.at(-1) ?? today;
    const gaps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i]!)) / 86_400_000);
    const every = gaps.length >= 2 ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
    const since = (Date.parse(today) - Date.parse(last)) / 86_400_000;
    const favId = [...c.models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const fav = favId ? (() => { const p = cat.find(x => x.id === favId); return p ? label(p) : null; })() : null;
    return { name: c.name, pieces: c.pieces, eur: r2(c.eur), visits: days.length, last, every, late: every !== null && since > Math.max(5, every * 1.5) && !c.reserved, fav, owes: r2(c.owes), reserved: c.reserved };
  }).sort((a, b) => b.eur - a.eur);
  return { clients, ardoise: r2(clients.reduce((s, c) => s + c.owes, 0)), late: clients.filter(c => c.late) };
}
/** « je lui ai donné 2 velo 5 à crédit » : sortie de stock maintenant, argent quand il paie. */
export async function venteCredit(i: { client: string; produit?: string; pid?: string; qty: number; amount?: number; acompte?: number }): Promise<string> {
  const r = await precoAdd({ client: i.client, produit: i.produit, pid: i.pid, qty: i.qty, amount: i.amount, paye: i.acompte });
  if (r.startsWith('❌')) return r;
  const l = await precos(); const p = l.at(-1)!; p.livre = Date.now(); await kvPut(PRE, l);
  const owes = r2(p.amount - p.paid);
  const c = (await clientsOverview()).clients.find(x => x.name.toLowerCase() === p.client.toLowerCase());
  return `📒 À crédit : ${p.client} — ${p.qty} pièce(s) pour ${eurs(p.amount)}${p.paid ? `, ${eurs(p.paid)} payés` : ''}. Il te doit ${eurs(owes)}${c && c.owes > owes ? ` (${eurs(c.owes)} au total sur son ardoise)` : ''}.\nDis « ${p.client} a payé » quand il te rembourse.`;
}
export async function clientsText(): Promise<string> {
  const o = await clientsOverview();
  if (!o.clients.length) return '👥 Pas encore de clients nommés. Ajoute le prénom à tes ventes : « 3 <modèle> à Karim » (ou « pour qui ? » dans l\'app).';
  return ['👥 TES CLIENTS SNUS', ...o.clients.slice(0, 12).map(c => `• ${c.name} : ${c.pieces} pcs · ${eurs(c.eur)}${c.every ? ` · tous les ~${c.every} j` : ''} · dernier achat ${c.last.slice(8)}/${c.last.slice(5, 7)}${c.fav ? ` · ${c.fav}` : ''}${c.owes ? ` · ⚠️ doit ${eurs(c.owes)}` : ''}`),
    ...(o.ardoise ? [`📒 Ardoise : ${eurs(o.ardoise)} à récupérer.`] : []),
    ...(o.late.length ? [`⏰ Habitués qui ne sont pas revenus : ${o.late.map(c => `${c.name} (tous les ~${c.every} j, dernier ${c.last.slice(8)}/${c.last.slice(5, 7)})`).join(', ')}.`] : [])].join('\n');
}

/** Bilan snus de la semaine (dimanche) : ventes, bénéfice réel, vs semaine d'avant, modèle et client du moment, ardoise, stock, comptage. */
export async function weeklySnus(): Promise<string | null> {
  const today = localNow().date;
  const j = await kvJson<Array<Entry & { who?: string }>>(J, []);
  const s = await stockOverview(); const cl = await clientsOverview();
  const w = (from: string, to: string) => j.filter(e => e.t === 'vente' && e.cat === 'snus' && e.d > from && e.d <= to);
  const cur = w(addDays(today, -7), today), prev = w(addDays(today, -14), addDays(today, -7));
  const pcs = (l: Entry[]) => l.reduce((a, e) => a + piecesOf(e), 0), eurOf = (l: Entry[]) => l.reduce((a, e) => a + e.amount, 0);
  if (!cur.length && !prev.length) return null;
  const cost = cur.reduce((a, e) => a + piecesOf(e) * (s.products.find(p => p.id === e.pid)?.realCost ?? (s.perOrder.at(-1)?.costPiece ?? 3.5)), 0);
  const diff = eurOf(prev) ? Math.round((eurOf(cur) - eurOf(prev)) / eurOf(prev) * 100) : null;
  const byModel = new Map<string, number>(); for (const e of cur) if (e.pid) byModel.set(e.pid, (byModel.get(e.pid) ?? 0) + piecesOf(e));
  const topM = [...byModel.entries()].sort((a, b) => b[1] - a[1])[0];
  const byDay = new Map<string, number>(); for (const e of cur) byDay.set(e.d, (byDay.get(e.d) ?? 0) + e.amount);
  const topD = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const DAYN = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const countAge = s.counted ? Math.round((Date.parse(today) - Date.parse(s.counted)) / 86_400_000) : null;
  const weekClients = cl.clients.filter(c => c.last > addDays(today, -7)).slice(0, 3);
  return [`📊 TA SEMAINE SNUS`,
    !cur.length ? 'Rien de noté cette semaine.' : `${pcs(cur)} pièces · ${eurs(r2(eurOf(cur)))} encaissés · ≈ ${eurs(r2(eurOf(cur) - cost))} de bénéfice réel${diff !== null ? ` (${diff >= 0 ? '+' : ''}${diff} % vs semaine d'avant)` : ''}.`,
    ...(topM ? [`🏆 Modèle de la semaine : ${s.products.find(p => p.id === topM[0])?.label ?? topM[0]} (${topM[1]} pcs).`] : []),
    ...(topD ? [`📅 Meilleur jour : ${DAYN[new Date(`${topD[0]}T12:00:00Z`).getUTCDay()]} (${eurs(r2(topD[1]))}).`] : []),
    ...(weekClients.length ? [`👥 Clients de la semaine : ${weekClients.map(c => c.name).join(', ')}.`] : []),
    ...(cl.ardoise ? [`📒 Ardoise : ${eurs(cl.ardoise)} à récupérer (${cl.clients.filter(c => c.owes).map(c => `${c.name} ${eurs(c.owes)}`).join(', ')}).`] : []),
    ...(cl.late.length ? [`⏰ Pas revenus : ${cl.late.map(c => c.name).join(', ')}.`] : []),
    `📦 Stock : ${s.totalStock ?? '—'} en main${s.value.route ? ` + ${s.value.route} en route` : ''}${s.reorder.cart.length ? ` · à commander : ${s.reorder.cart.map(c => `${c.label} × ${c.qty}`).join(', ')}` : ' · rien à commander'}.`,
    ...(countAge !== null && countAge >= 7 ? [`🧮 Dernier comptage il y a ${countAge} j : recompte (2 min, MON ARGENT › Stock) pour garder un stock juste.`] : [])].join('\n');
}
