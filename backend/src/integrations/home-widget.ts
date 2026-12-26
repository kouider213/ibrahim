// 🏠 06/12 Kouider : « un widget comme Claude pour Dzaryx », avec ce qui nous sert vraiment (vente snus, résa…).
// Widget Scriptable GRAND sur l'écran d'accueil : 4 infos (argent du jour, stock snus, prochain client, demandes)
// + 5 boutons (Vente snus, Réservation, Cash, Tâche, Parler). Le bouton ouvre Scriptable → petites fenêtres → POST /act.
// Tout passe par les MÊMES fonctions que l'app / Telegram (mon-argent, planning.quickBooking, taches) : rien de neuf à tenir à jour.
// Aucun montant, nom de client ni prix dans ce fichier (repo public) : tout vient de app_kv / Supabase.
import { kvJson, kvPut } from './ai-util.js';
import { kvGetStrict, withKvSnapshot } from './app-store.js';
import { localNow } from './morning-routine.js';
import { supabase } from './supabase.js';

const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const dayWord = (iso: string, today: string): string => {
  const diff = Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (diff === 0) return "aujourd'hui";
  if (diff === 1) return 'demain';
  return `${JOURS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${iso.slice(8)}/${iso.slice(5, 7)}`;
};
const safe = async <T>(p: Promise<T>, fb: T): Promise<T> => { try { return await p; } catch (e) { console.warn('[home-widget]', (e as Error).message); return fb; } };

async function nextClient(today: string): Promise<{ client: string; sub: string }> {
  const [{ data: books }, { data: cars }] = await Promise.all([
    supabase.from('bookings').select('client_name, car_id, start_date, end_date, status').or(`start_date.gte.${today},end_date.gte.${today}`).limit(200),
    supabase.from('cars').select('id, name'),
  ]);
  const carName = new Map(((cars ?? []) as Array<{ id: string; name: string }>).map(c => [c.id, c.name]));
  const moves: Array<{ d: string; kind: 'arrive' | 'rend'; who: string; car: string }> = [];
  for (const b of (books ?? []) as Array<{ client_name?: string; car_id?: string; start_date?: string; end_date?: string; status?: string }>) {
    if (/^(REJECTED|CANCELLED|CANCELED)$/i.test(b.status ?? '')) continue;
    const who = (b.client_name ?? 'Client').split(/\s+/)[0]!, car = carName.get(b.car_id ?? '') ?? '';
    if (b.start_date && b.start_date.slice(0, 10) >= today) moves.push({ d: b.start_date.slice(0, 10), kind: 'arrive', who, car });
    if (b.end_date && b.end_date.slice(0, 10) >= today) moves.push({ d: b.end_date.slice(0, 10), kind: 'rend', who, car });
  }
  moves.sort((a, b) => a.d.localeCompare(b.d) || (a.kind === 'rend' ? -1 : 1));
  const m = moves[0];
  if (!m) return { client: 'Aucun prévu', sub: 'rien à préparer' };
  return { client: `${m.who}${m.car ? ` · ${m.car}` : ''}`, sub: `${m.kind === 'arrive' ? 'arrive' : 'rend la voiture'} ${dayWord(m.d, today)}` };
}

/** 25/12 : même liste que la page Aujourd'hui (avant : « 1 à répondre » ici et rien là-bas, une vieille demande déjà rangée était comptée). */
async function demandes(): Promise<{ n: number; text: string }> {
  const items = (await (await import('./inbox.js')).inboxList()).items.filter(x => ['wa', 'tt', 'ttc', 'lead'].includes(x.kind));
  const ready = items.filter(x => x.draft).length;
  return { n: items.length, text: [`${items.length} à répondre`, ...(ready ? [`${ready} réponse${ready > 1 ? 's' : ''} prête${ready > 1 ? 's' : ''}`] : [])].join(' · ') };
}

/** Étape Oran : % du total déjà là (même calcul que « Mon argent »). Jamais bloquant pour le widget. */
async function oranPct(): Promise<number | null> {
  const d = await Promise.race([import('./mon-argent.js').then(m => m.departDetail()), new Promise<null>(r => setTimeout(() => r(null), 6000))]);
  return d ? d.pct : null;
}

/** 20/12 page « Aujourd'hui » de l'app : la même chose à faire et le même ruban que le widget, sans le reste. Base coupée → erreur, jamais « Tout est réglé ». */
export const homeNow = (): Promise<Record<string, unknown>> => withKvSnapshot(async () => {
  await kvGetStrict('perso:finances').catch(() => { throw new Error('Base Dzaryx injoignable'); });
  const [focus, day] = await Promise.all([import('./home-next.js').then(m => m.homeNext()), safe(import('./home-day.js').then(m => m.homeDay()), null)]);
  const algeria = !!(await safe(import('./algeria-mode.js').then(m => m.algState()), null));
  return { focus, day, algeria };
});

export const homeWidgetData = (): Promise<Record<string, unknown>> => withKvSnapshot(widgetData);
async function widgetData(): Promise<Record<string, unknown>> {
  const { date: today, hhmm } = localNow();
  // 17/12 : base coupée → le widget affichait « 0 € » et « 0 demande » comme si c'était vrai. Erreur → l'iPhone garde les dernières vraies infos (« hors ligne »).
  await kvGetStrict('perso:finances').catch(() => { throw new Error('Base Dzaryx injoignable'); });
  const ma = await import('./mon-argent.js');
  const sp = await import('./stock-produits.js');
  const [day, fin, stock, so, cl, dem, taches, rtl, focus, oran, plan] = await Promise.all([
    safe(ma.dayMoney(today), null),
    safe(kvJson<{ sideCash?: number }>('perso:finances', {}), {} as { sideCash?: number }),
    safe(ma.snusStock(), null),
    safe(sp.stockOverview(), null),
    safe(nextClient(today), { client: '—', sub: '' }),
    safe(demandes(), { n: 0, text: '—' }),
    safe(import('./taches.js').then(m => m.tachesToday()), [] as string[]),
    safe(kvJson<boolean>('car:widget:rtl', true), true),   // Scriptable en arabe chez lui → lignes miroir (comme le widget CarPlay)
    safe(import('./home-next.js').then(m => m.homeNext()), null),   // 17/12 v6 : LA chose à faire maintenant
    safe(oranPct(), null),
    safe(import('./home-day.js').then(m => m.homeDay()), null),   // 18/12 v9 : sa journée en ruban + ce qui vient
  ]);
  type Row = { id: string; label: string; stock: number | null; active: boolean; rupture?: boolean; daysLeft: number | null };
  const rows = ((so as { products?: Row[] } | null)?.products ?? []).filter(r => r.active && !r.rupture);
  const low = rows.filter(r => r.stock !== null && (r.stock <= 5 || (r.daysLeft !== null && r.daysLeft <= 5))).sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
  // 26/12 : l'écran d'accueil se voit de tous → une tâche privée ou médicale n'y est jamais écrite
  const { MEDICAL, PRIVATE } = await import('./home-day.js'), shown = taches.filter(t => !MEDICAL.test(t) && !PRIVATE.test(t));
  const cash = fin.sideCash ?? null;
  const net = day?.net ?? 0;
  // 06/12 v3 : courbe 7 jours (ventes nettes hors FIK, comme « Aujourd'hui ») + écart avec hier + jours de stock snus
  const days7 = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${today}T12:00:00Z`) - (6 - i) * 86_400_000).toISOString().slice(0, 10));
  const spark = await Promise.all(days7.map(d => d === today ? Promise.resolve(net) : safe(ma.dayMoney(d).then(x => x.net), 0)));
  const vsHier = Math.round(net - (spark[5] ?? 0));
  const perDay = rows.reduce((s2, r) => s2 + ((r as Row & { perDay?: number }).perDay ?? 0), 0);
  const snusDays = stock && perDay > 0 ? Math.floor(stock.pieces / perDay) : null;
  return {
    v: 9, focus, day: plan, oran, at: hhmm, rtl, voice: 'Jarvis', spark, vsHier, snusDays,
    tasks: shown.slice(0, 3).map(t => t.slice(0, 60)), tasksN: shown.length,   // 06/12 v5 : « À faire aujourd'hui » dans le grand widget
    money: eur(net), moneySub: cash !== null ? `cash ${eur(cash)}` : 'cash non noté',
    snus: stock ? `${stock.pieces} pièce${stock.pieces > 1 ? 's' : ''}` : 'à compter',
    snusSub: low.length ? `${low[0]!.label} ${low[0]!.stock ? 'bientôt vide' : 'vide'}` : 'stock OK',
    snusAlert: low.length > 0 || (stock?.pieces ?? 1) <= 10,
    client: cl.client, clientSub: cl.sub,
    demandes: dem.text.split(' · ')[0], demandesSub: [dem.text.split(' · ')[1], taches.length ? `${taches.length} tâche${taches.length > 1 ? 's' : ''} aujourd'hui` : ''].filter(Boolean).join(' · ') || 'rien en attente', demandesN: dem.n,
    cash: cash !== null ? Math.round(cash) : null,
    models: rows.map(r => ({ id: r.id, label: r.label, stock: r.stock })),
    depCats: ma.DEP_CATS.map(c => ({ id: c.id, label: c.label, icon: c.icon })),
  };
}

const num = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

type ActRes = { ok: boolean; message: string; [x: string]: unknown };
/** Quand il a touché le bouton (une action gardée hors ligne arrive plus tard, parfois le lendemain). */
const opDay = (b: Record<string, unknown>): string => {
  const at = Number(b['at']);
  return localNow(at > Date.now() - 7 * 86_400_000 && at <= Date.now() ? at : Date.now()).date;
};
const running = new Map<string, Promise<ActRes>>();

/** 18/12 : base coupée → RIEN n'est fait et l'iPhone garde l'action (`retry`) ; il la renvoie au retour (`late`). `op` = un numéro par
 *  geste : renvoyé 2 fois (réponse perdue en route), il n'est compté qu'une fois. */
export async function homeWidgetAct(b: Record<string, unknown>): Promise<ActRes> {
  const op = /^[\w-]{8,64}$/.test(String(b['op'] ?? '')) ? String(b['op']) : '';
  const K = `widget:op:${op}`;
  let prev: string | null;
  try { prev = await kvGetStrict(op ? K : 'perso:finances'); } catch { return { ok: false, retry: true, message: 'Base Dzaryx injoignable' }; }
  if (!op) return runAct(b);
  if (prev) return JSON.parse(prev) as ActRes;
  const cur = running.get(op);
  if (cur) return cur;
  const job = (async () => {
    let r: ActRes;
    try { r = await runAct(b); }
    catch (e) {
      if (/^app_kv /.test((e as Error).message)) { console.warn('[home-widget]', (e as Error).message); e = new Error("La base a coupé pendant l'action. Regarde « Aujourd'hui » avant de la refaire."); }
      if (!b['late']) throw e;
      r = { ok: false, message: (e as Error).message || 'Erreur' };
    }
    await kvPut(K, r, 8 * 86_400).catch(e => console.warn('[home-widget] op', (e as Error).message));
    if (b['late'] && !r.ok) {
      const what = [b['text'], b['qty'] && `${String(b['qty'])} pièce(s)`, b['amount'] && `${String(b['amount'])} €`, b['label'], b['why']].filter(Boolean).join(' · ');
      await (await import('./ai-util.js')).tg(`📱 Gardé hors ligne sur ton widget, mais PAS enregistré : ${what || String(b['a'])}\n${r.message}`).catch(() => {});
    }
    return r;
  })();
  running.set(op, job);
  try { return await job; } finally { running.delete(op); }
}

async function runAct(b: Record<string, unknown>): Promise<ActRes> {
  const a = String(b['a'] ?? ''), day = opDay(b);
  if (a === 'next') return (await import('./home-next.js')).homeNextAct(b);
  const ma = await import('./mon-argent.js');
  if (a === 'snus') {
    const qty = Math.round(num(b['qty']));
    const total = b['total'] != null && b['total'] !== '' ? num(b['total']) : null;
    const msg = await ma.monArgentAdd({ cat: 'snus', qty, tarif: 'lot', date: day, ...(total ? { total } : {}), ...(b['pid'] ? { pid: String(b['pid']) } : {}) });
    const [st, dm] = await Promise.all([safe(ma.snusStock(), null), safe(ma.dayMoney(), null)]);
    return { ok: true, message: `${msg[0]!.toUpperCase()}${msg.slice(1)}.${dm ? `\nAujourd'hui : ${eur(dm.net)}` : ''}${st ? `\nStock : ≈ ${st.pieces} pièces` : ''}` };
  }
  if (a === 'resa') {
    const text = String(b['text'] ?? '').trim().slice(0, 300);
    const out = text ? await (await import('./planning.js')).quickBooking(text, 'voice_kouider') : null;
    if (!out) return { ok: false, message: 'Écris la voiture en premier, puis les dates, le nom et le prix.\nex. Duster 18-25/12 Samir 0661… 35 €\nRien n\'a été créé.' };
    return { ok: !/^❌|^❓/.test(out.trim()), message: out.replace(/\*\*/g, '').replace(/\(Confirme-lui[^)]*\)/g, '').trim() };
  }
  if (a === 'cash_add') {
    const amount = num(b['amount']);
    if (!(amount > 0 && amount <= 100_000)) throw new Error('Montant invalide');
    const why = String(b['why'] ?? '').trim().slice(0, 60);
    await ma.moveCash(amount, 0, undefined, 'none');
    const f = await kvJson<{ sideCash?: number }>('perso:finances', {});
    await (await import('./argent-direct.js')).logCash({ d: day, delta: amount, cash: f.sideCash ?? 0, why: why || 'ajout (widget)', kind: 'ajout' });
    return { ok: true, message: `+${eur(amount)} dans le cash${why ? ` (${why})` : ''}.\nCash : ${eur(f.sideCash ?? 0)}` };
  }
  if (a === 'depense') {
    const msg = await ma.monArgentExpense(String(b['cat'] ?? ''), num(b['amount']), true, String(b['label'] ?? '').trim() || undefined, day);
    const f = await kvJson<{ sideCash?: number }>('perso:finances', {});
    return { ok: true, message: `${msg}.\nCash : ${eur(f.sideCash ?? 0)}` };
  }
  if (a === 'tache') {
    const m = await import('./taches.js');
    // « demain » tapé hier et envoyé aujourd'hui = aujourd'hui
    const raw = String(b['due'] ?? '').trim(), nextDay = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const due = day !== localNow().date && (!raw || /^demain$/i.test(raw)) ? (/demain/i.test(raw || String(b['text'] ?? '')) ? nextDay : raw) : raw;
    const r = await m.tacheAdd({ text: String(b['text'] ?? ''), due: due || undefined, time: b['time'], source: 'app' });
    if ('dup' in r) return { ok: true, message: `Déjà notée : ${r.dup.text}` };
    const when = r.due ? (r.due === localNow().date ? "aujourd'hui" : dayWord(r.due, localNow().date)) : 'sans date';
    return { ok: true, message: `${r.text} — ${when}${r.time ? ` à ${r.time.replace(/:00$/, 'h').replace(':', 'h')}` : ''}.\nRappel le jour même ; visible sur Aujourd'hui.` };
  }
  // 06/12 v4 : détails au toucher d'une case + annuler une ligne du jour (vente, prise ou dépense)
  if (a === 'jour') {
    const today = localNow().date;
    const day = await ma.dayMoney(today);
    const l = await kvJson<Array<{ d: string; t: string; cat: string; amount: number; at?: number; label?: string; mode?: string }>>('perso:journal', []);
    const deps = l.filter(e => e.d === today && e.t === 'depense' && e.at).map(e => ({ key: `a${e.at}`, at: e.at!, time: ma.hhmm(e.at), label: `${ma.DEP_CATS.find(c => c.id === e.cat)?.label ?? e.cat}${e.label ? ` · ${e.label}` : ''}`, amount: -e.amount, kind: 'depense' }));
    const lines = [...day.lines.map(x => ({ ...x, kind: x.kind })), ...deps].sort((x, y) => (y.at ?? 0) - (x.at ?? 0)).slice(0, 25);
    return { ok: true, message: `Ventes ${eur(day.ventes)}${day.pris ? ` − pris ${eur(day.pris)}` : ''} = ${eur(day.net)}`, ...{ lines: lines.map(x => ({ key: x.key, text: `${x.time ?? '--:--'} · ${x.label} · ${x.amount >= 0 ? '+' : '−'}${eur(Math.abs(x.amount))}` })) } } as { ok: boolean; message: string };
  }
  if (a === 'undo') {
    const key = String(b['key'] ?? '');
    if (await ma.monArgentUndo(key)) return { ok: true, message: 'Ligne annulée, le cash est corrigé.' };
    const l = await kvJson<Array<{ t: string; amount: number; at?: number; mode?: string }>>('perso:journal', []);
    const i = l.findIndex(e => e.t === 'depense' && e.at && `a${e.at}` === key);
    if (i < 0) return { ok: false, message: 'Ligne introuvable (déjà annulée ?).' };
    const [e] = l.splice(i, 1); await kvPut('perso:journal', l);
    if (e!.mode === 'cash') await ma.moveCash(e!.amount, 0, 'dépense annulée', 'correction');
    return { ok: true, message: `Dépense annulée${e!.mode === 'cash' ? ', le cash est corrigé' : ''}.` };
  }
  if (a === 'stock') {
    const so = await (await import('./stock-produits.js')).stockOverview();
    const rows = (so.products as Array<{ label: string; stock: number | null; daysLeft: number | null; active: boolean; rupture?: boolean }>).filter(r => r.active);
    const txt = rows.sort((x, y) => (y.stock ?? -1) - (x.stock ?? -1)).map(r => `${r.label} : ${r.stock ?? '?'}${r.rupture ? ' · rupture fournisseur' : r.daysLeft !== null ? ` · ≈ ${r.daysLeft} j` : ''}`).join('\n');
    return { ok: true, message: txt || 'Aucun modèle. Fais un comptage dans l\'app (Stock).' };
  }
  if (a === 'clients') {
    const today = localNow().date;
    const { data: books } = await supabase.from('bookings').select('client_name, car_id, start_date, end_date, status').or(`start_date.gte.${today},end_date.gte.${today}`).limit(200);
    const { data: cars } = await supabase.from('cars').select('id, name');
    const cn = new Map(((cars ?? []) as Array<{ id: string; name: string }>).map(c => [c.id, c.name]));
    const mv: Array<{ d: string; t: string }> = [];
    for (const x of (books ?? []) as Array<{ client_name?: string; car_id?: string; start_date?: string; end_date?: string; status?: string }>) {
      if (/^(REJECTED|CANCELLED|CANCELED)$/i.test(x.status ?? '')) continue;
      const who = `${x.client_name ?? 'Client'}${cn.get(x.car_id ?? '') ? ` · ${cn.get(x.car_id ?? '')}` : ''}`;
      if (x.start_date && x.start_date.slice(0, 10) >= today) mv.push({ d: x.start_date.slice(0, 10), t: `${dayWord(x.start_date.slice(0, 10), today)} · arrive · ${who}` });
      if (x.end_date && x.end_date.slice(0, 10) >= today) mv.push({ d: x.end_date.slice(0, 10), t: `${dayWord(x.end_date.slice(0, 10), today)} · rend · ${who}` });
    }
    mv.sort((x, y) => x.d.localeCompare(y.d));
    return { ok: true, message: mv.slice(0, 8).map(x => x.t).join('\n') || 'Aucune arrivée ni retour prévu.' };
  }
  if (a === 'demandes') {
    const wd = await import('./wa-demandes.js');
    const all = [...(await wd.listWaDemandes('whatsapp')).map(d => ({ ...d, ch: 'WhatsApp' })), ...(await wd.listWaDemandes('tiktok')).map(d => ({ ...d, ch: 'TikTok' }))]
      .filter(d => !wd.WA_CLOSED.has(d.status) && (!d.replied_at || d.updated_at > d.replied_at)).sort((x, y) => y.updated_at.localeCompare(x.updated_at));
    return { ok: true, message: all.slice(0, 8).map(d => `${d.ch} · ${d.chat} : ${d.text.replace(/\s+/g, ' ').slice(0, 60)}`).join('\n\n') || 'Personne n\'attend de réponse. 👌' };
  }
  throw new Error('Action inconnue');
}
