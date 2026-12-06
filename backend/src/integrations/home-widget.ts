// 🏠 06/12 Kouider : « un widget comme Claude pour Dzaryx », avec ce qui nous sert vraiment (vente snus, résa…).
// Widget Scriptable GRAND sur l'écran d'accueil : 4 infos (argent du jour, stock snus, prochain client, demandes)
// + 5 boutons (Vente snus, Réservation, Cash, Tâche, Parler). Le bouton ouvre Scriptable → petites fenêtres → POST /act.
// Tout passe par les MÊMES fonctions que l'app / Telegram (mon-argent, planning.quickBooking, taches) : rien de neuf à tenir à jour.
// Aucun montant, nom de client ni prix dans ce fichier (repo public) : tout vient de app_kv / Supabase.
import { kvJson } from './ai-util.js';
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
  if (!m) return { client: 'Aucun prévu', sub: 'pas de résa à venir' };
  return { client: `${m.who}${m.car ? ` · ${m.car}` : ''}`, sub: `${m.kind === 'arrive' ? 'arrive' : 'rend la voiture'} ${dayWord(m.d, today)}` };
}

async function demandes(): Promise<{ n: number; text: string }> {
  const wd = await import('./wa-demandes.js');
  const open = (l: Awaited<ReturnType<typeof wd.listWaDemandes>>) => l.filter(d => !wd.WA_CLOSED.has(d.status) && (!d.replied_at || d.updated_at > d.replied_at)).length;
  const [wa, tt, drafts] = await Promise.all([
    safe(wd.listWaDemandes('whatsapp'), []), safe(wd.listWaDemandes('tiktok'), []),
    safe(import('./whatsapp-web.js').then(m => m.waPendingDrafts()), [] as unknown[]),
  ]);
  const n = open(wa) + open(tt);
  const parts = [`${n} à répondre`];
  if (drafts.length) parts.push(`${drafts.length} brouillon${drafts.length > 1 ? 's' : ''}`);
  return { n, text: parts.join(' · ') };
}

export async function homeWidgetData(): Promise<Record<string, unknown>> {
  const { date: today, hhmm } = localNow();
  const ma = await import('./mon-argent.js');
  const sp = await import('./stock-produits.js');
  const [day, fin, stock, so, cl, dem, taches, rtl] = await Promise.all([
    safe(ma.dayMoney(today), null),
    safe(kvJson<{ sideCash?: number }>('perso:finances', {}), {} as { sideCash?: number }),
    safe(ma.snusStock(), null),
    safe(sp.stockOverview(), null),
    safe(nextClient(today), { client: '—', sub: '' }),
    safe(demandes(), { n: 0, text: '—' }),
    safe(import('./taches.js').then(m => m.tachesToday()), [] as string[]),
    safe(kvJson<boolean>('car:widget:rtl', true), true),   // Scriptable en arabe chez lui → lignes miroir (comme le widget CarPlay)
  ]);
  type Row = { id: string; label: string; stock: number | null; active: boolean; rupture?: boolean; daysLeft: number | null };
  const rows = ((so as { products?: Row[] } | null)?.products ?? []).filter(r => r.active && !r.rupture);
  const low = rows.filter(r => r.stock !== null && (r.stock <= 5 || (r.daysLeft !== null && r.daysLeft <= 5))).sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
  const cash = fin.sideCash ?? null;
  const net = day?.net ?? 0;
  // 06/12 v3 : courbe 7 jours (ventes nettes hors FIK, comme « Aujourd'hui ») + écart avec hier + jours de stock snus
  const days7 = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${today}T12:00:00Z`) - (6 - i) * 86_400_000).toISOString().slice(0, 10));
  const spark = await Promise.all(days7.map(d => d === today ? Promise.resolve(net) : safe(ma.dayMoney(d).then(x => x.net), 0)));
  const vsHier = Math.round(net - (spark[5] ?? 0));
  const perDay = rows.reduce((s2, r) => s2 + ((r as Row & { perDay?: number }).perDay ?? 0), 0);
  const snusDays = stock && perDay > 0 ? Math.floor(stock.pieces / perDay) : null;
  return {
    v: 3, at: hhmm, rtl, voice: 'Jarvis', spark, vsHier, snusDays,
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

export async function homeWidgetAct(b: Record<string, unknown>): Promise<{ ok: boolean; message: string }> {
  const a = String(b['a'] ?? '');
  const ma = await import('./mon-argent.js');
  if (a === 'snus') {
    const qty = Math.round(num(b['qty']));
    const total = b['total'] != null && b['total'] !== '' ? num(b['total']) : null;
    const msg = await ma.monArgentAdd({ cat: 'snus', qty, tarif: 'lot', ...(total ? { total } : {}), ...(b['pid'] ? { pid: String(b['pid']) } : {}) });
    const [st, day] = await Promise.all([safe(ma.snusStock(), null), safe(ma.dayMoney(), null)]);
    return { ok: true, message: `${msg[0]!.toUpperCase()}${msg.slice(1)}.${day ? `\nAujourd'hui : ${eur(day.net)}` : ''}${st ? `\nStock : ≈ ${st.pieces} pièces` : ''}` };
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
    await (await import('./argent-direct.js')).logCash({ d: localNow().date, delta: amount, cash: f.sideCash ?? 0, why: why || 'ajout (widget)', kind: 'ajout' });
    return { ok: true, message: `+${eur(amount)} dans le cash${why ? ` (${why})` : ''}.\nCash : ${eur(f.sideCash ?? 0)}` };
  }
  if (a === 'depense') {
    const msg = await ma.monArgentExpense(String(b['cat'] ?? ''), num(b['amount']), true, String(b['label'] ?? '').trim() || undefined);
    const f = await kvJson<{ sideCash?: number }>('perso:finances', {});
    return { ok: true, message: `${msg}.\nCash : ${eur(f.sideCash ?? 0)}` };
  }
  if (a === 'tache') {
    const m = await import('./taches.js');
    const due = String(b['due'] ?? '').trim();
    const r = await m.tacheAdd({ text: String(b['text'] ?? ''), due: due || undefined, time: b['time'], source: 'app' });
    if ('dup' in r) return { ok: true, message: `Déjà notée : ${r.dup.text}` };
    const when = r.due ? (r.due === localNow().date ? "aujourd'hui" : dayWord(r.due, localNow().date)) : 'sans date';
    return { ok: true, message: `${r.text} — ${when}${r.time ? ` à ${r.time.replace(/:00$/, 'h').replace(':', 'h')}` : ''}.\nRappel le jour même ; visible sur Aujourd'hui.` };
  }
  throw new Error('Action inconnue');
}
