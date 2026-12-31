import { ymdBxl } from '../../services/today.ts';
import { askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Badge, Empty, money, HeadBtn, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item, IconTile, Bars, Meter, StatStrip, LinkBtn } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { compressImage } from '../../forme/api.ts';
import { firstLoad, useLive } from '../ui/live.ts';

// STOCK & COMMANDES (27/11) : stock par modèle (noté en points), comptage, factures du fournisseur, ruptures et
// remplacements, commande conseillée, best-sellers, marge réelle (DHL + taxes compris). PRIVÉ : tout vient de
// /api/mon-argent/stock (compte Kouider seulement) — aucun nom de produit ni prix dans ce code (dépôt public).

export interface Prod { id: string; brand: string; name: string; points?: number; color?: string; cost: number; active: boolean; rupture?: boolean; remplace?: string; label: string;
  stock: number | null; route: number; reserved: number; avgPrice: number; sold30: number; eur30: number; perDay: number; daysLeft: number | null; realCost: number; marginPiece: number; profit30: number; lastBought: string | null }
interface Order { id: string; d: string; lines: Array<{ pid: string; qty: number; unit: number }>; shipping?: number; taxes?: number; total?: number; pieces: number; route?: boolean }
interface ScanLine { produit: string; qty: string; total: string }
export interface StockOv {
  prix?: { normal: number; low: number };
  products: Prod[]; unassigned: number; counted: string | null; totalStock: number | null; orders: Order[];
  value: { cost: number; sale: number; route: number }; avgSale: number;
  ecart: { d: string; pieces: number; eur: number; lines: Array<{ pid: string; label: string; diff: number; eur: number }> } | null;
  routeOrders: Array<{ id: string; d: string; pieces: number; days: number }>;
  clients?: { ardoise: number; clients: Array<{ name: string; pieces: number; eur: number; visits: number; last: string; every: number | null; late: boolean; fav: string | null; owes: number; reserved: number }>; late: Array<{ name: string }> };
  precos: Array<{ id: string; d: string; client: string; pid: string; qty: number; amount: number; paid: number; livre?: number; label: string; inHand: boolean }>;
  rhythm: { every: number; last: string | null; nextOrder: string | null; lead: number };
  reorder: { urgent: boolean; minDays: number | null; cart: Array<{ pid: string; label: string; qty: number; note?: string }>; cartCost: number; swaps: Array<{ pid: string; label: string; with: string[]; pieces: number }> };
  perOrder: Array<{ id: string; d: string; pieces: number; total: number; fees: number; feePiece: number; costPiece: number; revenue: number; profit: number }>;
  weekdays: Array<{ name: string; pieces: number }>; tips: Array<{ icon: string; title: string; text: string }>;
}
const dm = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Luminance 0..1 d'une couleur #rrggbb (repli : moyenne). */
const lum = (c: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()); if (!m) return 0.5; const n = parseInt(m[1]!, 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
/** Couleur de marque lisible sur fond sombre : une marque foncée (ex. noir / marine) est éclaircie. */
const readable = (c: string) => lum(c) < 0.42 ? `color-mix(in srgb, ${c} 45%, #ffffff)` : c;

/** Pastilles de « points » (force) : pleines / vides sur 6. */
export function Points({ n, color = T.accent }: { n: number; color?: string }) {
  const c = readable(color);
  return <span style={{ display: 'inline-flex', gap: 2.5, verticalAlign: 'middle' }}>{Array.from({ length: 6 }, (_, i) => <span key={i} style={{ width: 5, height: 5, borderRadius: 3, background: i < n ? c : 'rgba(var(--dz-ink-rgb),0.14)' }} />)}</span>;
}
/** Pastille produit : marque en pastille pleine (texte blanc ou noir selon la couleur) + points ou nom en clair.
 *  02/12 Kouider : « le Pablo Frosted Ice je le vois pas bien » → plus de marque teintée transparente. */
export function ProdTag({ p, small }: { p: Pick<Prod, 'brand' | 'name' | 'points' | 'color'>; small?: boolean }) {
  const c = p.color ?? T.accent, dark = lum(c) < 0.6;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
      <span style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 620, letterSpacing: '0.06em', color: dark ? '#ffffff' : '#0b0b0c', background: c, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.28)', padding: small ? '3px 6px' : '3px 7px', borderRadius: 6 }}>{p.brand}</span>
      {p.points ? <><span className="dz-num" style={{ fontSize: small ? 13.5 : 15, fontWeight: 600, letterSpacing: '-0.02em', color: T.text }}>{p.points}</span><Points n={p.points} color={c} /></> : <span style={{ fontSize: small ? 13 : 15, fontWeight: 600, letterSpacing: '-0.015em', color: T.text, whiteSpace: 'nowrap' }}>{p.name}</span>}
    </span>
  );
}

export default function StockScreen() {
  const [o, setO] = useState<StockOv | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'' | 'count' | 'order' | 'prod' | 'scan' | 'recv' | 'preco'>('');
  const [pre, setPre] = useState<{ client: string; pid: string; qty: string; amount: string; paye: boolean }>({ client: '', pid: '', qty: '', amount: '', paye: false });
  // 09/12 : facture scannée (photo → lignes) à vérifier avant d'enregistrer ; colis reçu (quantités vraiment reçues)
  const [scan, setScan] = useState<{ d: string; lignes: ScanLine[]; shipping: string; taxes: string; total: string; recu: boolean; pay: 'cash' | 'compte' | 'non' } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [recv, setRecv] = useState<{ id: string; qty: Record<string, string> } | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [ord, setOrd] = useState<{ d: string; lines: Record<string, { qty: string; unit: string }>; shipping: string; taxes: string; total: string }>({ d: '', lines: {}, shipping: '', taxes: '', total: '' });
  const [prod, setProd] = useState<Prod | null>(null);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400); };

  const load = useCallback(async () => { try { setO(await apiFetch<StockOv>('/api/mon-argent/stock')); setErr(''); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  const post = async (path: string, body: unknown, ok: string) => {
    setBusy(true);
    try { setO(await apiFetch<StockOv>(path, { method: 'POST', body: JSON.stringify(body) })); setSheet(''); flash(ok); }
    catch (e) { flash(errMsg(e)); }
    finally { setBusy(false); }
  };
  const onPhoto = async (f?: File | null) => {
    if (!f) return; setScanning(true);
    try {
      const image = await compressImage(f, 1800, 0.85);
      const r = await apiFetch<{ d: string; lignes: Array<{ produit: string; qty: number; total: number }>; shipping: number; taxes: number; total: number }>('/api/mon-argent/stock/scan', { method: 'POST', body: JSON.stringify({ image, mime: 'image/jpeg' }) });
      setScan({ d: r.d, lignes: r.lignes.map(l => ({ produit: l.produit, qty: String(l.qty), total: String(l.total) })), shipping: String(r.shipping || ''), taxes: String(r.taxes || ''), total: String(r.total || ''), recu: false, pay: 'non' });
      setSheet('scan');
    } catch (e) { flash(errMsg(e, 'Lecture impossible')); }
    finally { setScanning(false); }
  };
  const saveScan = async () => {
    if (!scan) return; setBusy(true);
    try {
      const r = await apiFetch<{ message: string; overview: StockOv }>('/api/mon-argent/stock/facture', { method: 'POST', body: JSON.stringify({ d: scan.d, recu: scan.recu, pay: scan.pay, shipping: Number(scan.shipping || 0), taxes: Number(scan.taxes || 0), total: Number(scan.total || 0),
        lignes: scan.lignes.filter(l => l.produit.trim() && Number(l.qty) > 0).map(l => ({ produit: l.produit, qty: Number(l.qty), total: Number(l.total || 0) })) }) });
      setO(r.overview); setSheet(''); setScan(null); flash(r.message.split('\n')[0]!.slice(0, 90));
    } catch (e) { flash(errMsg(e)); }
    finally { setBusy(false); }
  };
  const openRecv = (id: string) => { const x = o?.orders.find(y => y.id === id); if (!x) return; setRecv({ id, qty: Object.fromEntries(x.lines.map(l => [l.pid, String(l.qty)])) }); setSheet('recv'); };
  const preAct = async (path: string, body: unknown) => {
    setBusy(true);
    try { const r = await apiFetch<{ message: string; overview: StockOv }>(path, { method: 'POST', body: JSON.stringify(body) }); setO(r.overview); setSheet(''); flash(r.message.split('\n')[0]!.slice(0, 90)); }
    catch (e) { flash(errMsg(e)); }
    finally { setBusy(false); }
  };
  const openPre = () => { setPre({ client: '', pid: (o?.products.find(p => p.active && ((p.stock ?? 0) > 0 || p.route > 0)) ?? o?.products[0])?.id ?? '', qty: '', amount: '', paye: false }); setSheet('preco'); };
  const copyCart = () => { if (!o) return; const t = o.reorder.cart.map(c => `${c.label} × ${c.qty}`).join('\n'); void navigator.clipboard?.writeText(t).then(() => flash('📋 Liste copiée — colle-la chez le fournisseur'), () => flash('Copie impossible')); };
  const openCount = () => { setCounts(Object.fromEntries((o?.products ?? []).map(p => [p.id, p.stock != null ? String(p.stock) : '']))); setSheet('count'); };
  const openOrder = () => { setOrd({ d: ymdBxl(), lines: Object.fromEntries((o?.products ?? []).map(p => [p.id, { qty: '', unit: String(p.cost) }])), shipping: '', taxes: '', total: '' }); setSheet('order'); };
  const prods = o?.products ?? [];
  const byId = (id?: string) => prods.find(p => p.id === id);
  const maxWd = Math.max(1, ...(o?.weekdays.map(w => w.pieces) ?? [1]));

  const days = (d: string | null) => d ? Math.round((new Date(`${d}T12:00:00Z`).getTime() - Date.now()) / 86400000) : null;
  const nextIn = o ? days(o.rhythm.nextOrder) : null;
  const active = prods.filter(p => p.active);
  const best = [...prods].filter(p => p.sold30 > 0).sort((a, b) => b.sold30 - a.sold30);

  return (
    <Screen toast={toast} header={<PageHeader eyebrow="Privé · toi seul" title="Stock & commandes" compact subtitle={o ? (o.counted ? `Compté le ${dm(o.counted)} · commande tous les ${o.rhythm.every} j` : 'Stock pas encore compté') : 'Ton stock modèle par modèle'}
      right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />} />}>
      {err ? <Empty icon="🔒" title="Indisponible" text={err} /> : !o ? <SkeletonCards count={4} height={110} /> : <>

        <StatStrip items={[
          { label: 'En main', value: o.totalStock != null ? `${o.totalStock}` : '—', sub: o.value.route ? `+${o.value.route} en route` : 'pièces' },
          { label: 'Autonomie', value: o.reorder.minDays != null ? `${o.reorder.minDays} j` : o.counted ? 'OK' : '—', sub: o.reorder.minDays != null ? 'au plus bas' : 'colis compris', color: o.reorder.minDays != null && o.reorder.minDays <= 5 ? T.bad : undefined },
          { label: 'Commande', value: nextIn == null ? '—' : nextIn <= 0 ? 'Urgent' : `J−${nextIn}`, sub: o.rhythm.nextOrder ? dm(o.rhythm.nextOrder) : 'ajoute tes factures', color: o.reorder.urgent ? T.bad : undefined },
        ]} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8, marginBottom: 16 }}>
          <Btn variant="primary" onClick={openCount}>🧮 Compter</Btn>
          <label style={{ position: 'relative' }}>
            <Btn variant="ghost" disabled={scanning} style={{ width: '100%', pointerEvents: 'none' }}>{scanning ? 'Lecture…' : '📷 Scanner'}</Btn>
            <input type="file" accept="image/*" disabled={scanning} onChange={e => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
          </label>
        </div>

        {/* Colis en route : pas encore dans le stock en main */}
        {o.routeOrders.length > 0 && <Panel title="Colis en route" right={<Badge color={T.accent}>{o.value.route} pièces</Badge>}>
          {o.routeOrders.map((r, i) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>
              <IconTile i="ship" color={T.accent} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 560 }}>Commande du {dm(r.d)}</div>
                <div className="dz-num" style={{ fontSize: 12.5, color: r.days > o.rhythm.lead + 1 ? T.warn : T.muted }}>{r.pieces} pièces · {r.days === 0 ? 'commandée aujourd\'hui' : `en route depuis ${r.days} j`}</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                <Btn variant="primary" onClick={() => void post('/api/mon-argent/stock/receive', { id: r.id }, '✅ Colis reçu : stock mis à jour')} style={{ padding: '7px 14px' }}>Reçu</Btn>
                <LinkBtn color={T.muted} onClick={() => openRecv(r.id)}>Il manque…</LinkBtn>
              </div>
            </div>))}
        </Panel>}

        {/* Commande conseillée */}
        <Panel title={o.reorder.urgent ? 'À recommander maintenant' : 'Commande conseillée'} right={o.reorder.urgent ? <Badge color={T.bad}>urgent</Badge> : o.reorder.cart.length ? <span style={{ fontSize: 12, color: T.muted }}>couvre {o.rhythm.every + o.rhythm.lead} j</span> : undefined}
          style={o.reorder.urgent ? { borderColor: tone(T.bad, 0.4) } : undefined}>
          {o.reorder.cart.length ? <>
            {o.reorder.cart.map((c, i) => { const p = byId(c.pid); return (
              <div key={c.pid} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>
                {p ? <ProdTag p={p} small /> : <span>{c.label}</span>}
                <span style={{ flex: 1, fontSize: 12, color: T.muted, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.note ?? ''}</span>
                <span className="dz-num" style={{ fontSize: 15, fontWeight: 600 }}>× {c.qty}</span>
              </div>); })}
            <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 10, paddingTop: 12, borderTop: '1px solid var(--dz-line)' }}>
              <span style={{ flex: 1, fontSize: 13, color: T.muted }}>Articles (hors DHL et taxes)</span>
              <span className="dz-num" style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-0.03em' }}>≈ {money(o.reorder.cartCost)}</span>
            </div>
            <div style={{ marginTop: 10 }}><LinkBtn color={T.accent} onClick={copyCart}>📋 Copier la liste pour le fournisseur</LinkBtn></div>
          </> : <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5 }}>{o.counted ? 'Rien d\'urgent : ton stock couvre le prochain cycle.' : 'Compte ton stock pour avoir une commande conseillée modèle par modèle.'}</div>}
          {o.reorder.swaps.length > 0 && <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--dz-line)' }}>
            <div style={{ fontSize: 12, fontWeight: 620, color: T.muted, marginBottom: 6, letterSpacing: '0.04em' }}>EN ATTENDANT, PROPOSE PLUTÔT</div>
            {o.reorder.swaps.map(w => <div key={w.pid} style={{ fontSize: 13, color: T.text, lineHeight: 1.6 }}>🔁 {w.label} → {w.with.join(' / ')}</div>)}
          </div>}
          {o.rhythm.last && <div style={{ fontSize: 12, color: T.faint, marginTop: 10 }}>Dernière commande le {dm(o.rhythm.last)} · tous les {o.rhythm.every} j</div>}
        </Panel>

        {/* Précommandes clients : réservées, payées ou non, livrées */}
        <Panel title="Précommandes clients" right={<LinkBtn color={T.accent} onClick={openPre}><Icon name="plus" size={13} stroke={2.4} /> Précommande</LinkBtn>}>
          {o.precos.filter(x => !x.livre).length === 0 ? <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5 }}>Un client te commande des pièces (même encore en route) ? Note-le ici : elles sont réservées pour lui, l'argent compte quand il paie, le stock baisse à la livraison.</div>
            : o.precos.filter(x => !x.livre).map((x, i) => { const p = byId(x.pid); const due = Math.round((x.amount - x.paid) * 100) / 100; return (
              <div key={x.id} style={{ padding: '10px 0', borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.client}</span>
                  {due <= 0 ? <Badge color={T.ok}>payé</Badge> : <Badge color={T.warn}>{x.paid ? `reste ${money(due)}` : `à payer ${money(due)}`}</Badge>}
                </div>
                <div className="dz-num" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 12.5, color: T.muted }}>
                  {p ? <ProdTag p={p} small /> : x.label}<span>× {x.qty}</span><span>· {money(x.amount)}</span>
                  <span style={{ marginLeft: 'auto', color: x.inHand ? T.ok : T.accent }}>{x.inHand ? 'prêt à livrer' : 'attend le colis'}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  {due > 0 && <Btn variant="ghost" disabled={busy} onClick={() => void preAct('/api/mon-argent/stock/preco/pay', { client: x.id })} style={{ flex: 1, padding: '7px 8px' }}>Payé {money(due)}</Btn>}
                  <Btn variant={x.inHand ? 'primary' : 'ghost'} disabled={busy} onClick={() => void preAct('/api/mon-argent/stock/preco/deliver', { client: x.id })} style={{ flex: 1, padding: '7px 8px' }}>Livré</Btn>
                  <button aria-label="Annuler" onClick={async () => { if ((await askOk(`Annuler la précommande de ${x.client} ?${x.paid ? `\nLes ${money(x.paid)} payés sont rendus et retirés du cash.` : ''}`))) void preAct('/api/mon-argent/stock/preco/cancel', { client: x.id, rembourse: x.paid > 0 }); }}
                    style={{ width: 34, borderRadius: 9, border: 'none', background: 'rgba(var(--dz-ink-rgb),0.06)', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="trash" size={15} /></button>
                </div>
              </div>); })}
        </Panel>

        {/* Clients : meilleurs clients, ardoise (crédit), habitués pas revenus */}
        {o.clients && o.clients.clients.length > 0 && <List title="Tes clients" right={o.clients.ardoise > 0 ? <Badge color={T.warn}>ardoise {money(o.clients.ardoise)}</Badge> : <span style={{ fontSize: 12, color: T.muted }}>{o.clients.clients.length}</span>}>
          {o.clients.clients.slice(0, 10).map(c => (
            <div key={c.name} style={{ padding: '12px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 15, fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                {c.owes > 0 && <Badge color={T.warn}>doit {money(c.owes)}</Badge>}
                {c.late && <Badge color={T.muted}>pas revenu</Badge>}
                <span className="dz-num" style={{ fontSize: 14, fontWeight: 600 }}>{money(c.eur)}</span>
              </div>
              <div className="dz-num" style={{ fontSize: 12, color: T.muted, marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <span>{c.pieces} pcs</span>{c.every ? <span>tous les ~{c.every} j</span> : null}<span>dernier {dm(c.last)}</span>{c.fav ? <span>{c.fav}</span> : null}
              </div>
              {c.owes > 0 && <div style={{ marginTop: 8 }}><Btn variant="ghost" disabled={busy} onClick={() => void preAct('/api/mon-argent/stock/preco/pay', { client: c.name })} style={{ padding: '7px 12px' }}>Il m'a payé</Btn></div>}
            </div>))}
        </List>}

        {/* Valeur du stock en main */}
        {o.counted && <Panel title="Valeur de ton stock">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
            {[{ l: 'Payé', v: o.value.cost, c: T.text }, { l: 'Une fois vendu', v: o.value.sale, c: T.text }, { l: 'Bénéfice', v: o.value.sale - o.value.cost, c: T.ok }].map(x => (
              <div key={x.l}><div style={{ fontSize: 11.5, color: T.muted }}>{x.l}</div><div className="dz-num" style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-0.03em', color: x.c }}>{money(x.v)}</div></div>))}
          </div>
          <div style={{ fontSize: 12, color: T.faint, marginTop: 8 }}>Stock en main au prix moyen de vente des 30 derniers jours ({o.avgSale.toFixed(2).replace('.', ',')} €/pc){o.value.route ? ` · hors ${o.value.route} pièces en route` : ''}.</div>
        </Panel>}

        {/* Écart du dernier comptage */}
        {o.ecart && o.ecart.lines.length > 0 && <Panel title="Écart au dernier comptage" right={<span style={{ fontSize: 12, color: T.muted }}>{dm(o.ecart.d)}</span>}>
          {o.ecart.lines.map(l => <div key={l.pid} className="dz-num" style={{ display: 'flex', fontSize: 13.5, padding: '3px 0' }}><span style={{ flex: 1 }}>{l.label}</span><span style={{ color: l.diff < 0 ? T.bad : T.ok, fontWeight: 600 }}>{l.diff > 0 ? '+' : ''}{l.diff}</span></div>)}
          <div style={{ fontSize: 12, color: T.faint, marginTop: 8, lineHeight: 1.5 }}>{o.ecart.pieces < 0 ? `Il manquait ${-o.ecart.pieces} pièce${o.ecart.pieces < -1 ? 's' : ''} par rapport aux ventes notées (≈ ${money(-o.ecart.eur)}). Offertes, prises pour toi ou ventes oubliées : note-les avec +1.` : 'Plus de pièces que prévu : une arrivée ou un comptage précédent à revoir.'}</div>
        </Panel>}

        {/* Modèles */}
        <List title="Tes modèles" right={<span style={{ fontSize: 12, color: T.muted }}>{active.length} actifs</span>}>
          {[...active.map(p => {
            const low = p.stock != null && p.daysLeft != null && p.daysLeft <= 5 && !p.rupture;
            const cover = p.daysLeft != null ? Math.min(100, p.daysLeft / Math.max(1, o.rhythm.every + o.rhythm.lead) * 100) : 0;
            return (
              <div key={p.id} onClick={() => { setProd(p); setSheet('prod'); }} className="dz-press" role="button" style={{ padding: '14px 14px 13px', cursor: 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ProdTag p={p} />
                  <span style={{ fontSize: 13, color: T.muted, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.points ? p.name : ''}</span>
                  <span style={{ flex: 1 }} />
                  {p.rupture && <Badge color={T.bad}>rupture{p.remplace ? ` → ${byId(p.remplace)?.label ?? ''}` : ''}</Badge>}
                  <span className="dz-num" style={{ fontFamily: T.display, fontSize: 22, fontWeight: 600, letterSpacing: '-0.04em', color: low ? T.bad : T.text }}>{p.stock ?? '—'}</span>
                </div>
                <div style={{ margin: '10px 0 8px' }}><Meter pct={cover} color={low || p.rupture ? T.bad : cover < 50 ? T.warn : T.ok} height={4} /></div>
                <div className="dz-num" style={{ display: 'flex', gap: 14, fontSize: 12, color: T.muted, flexWrap: 'wrap' }}>
                  <span>{p.sold30} vendues / 30 j</span>
                  {p.route > 0 && <span style={{ color: T.accent }}>+{p.route} en route</span>}
                  {p.reserved > 0 && <span style={{ color: T.warn }}>{p.reserved} réservées</span>}
                  {p.daysLeft != null && <span>≈ {p.daysLeft} j restants</span>}
                  <span style={{ marginLeft: 'auto', color: T.ok }}>+{p.marginPiece.toFixed(2).replace('.', ',')} €/pc</span>
                </div>
              </div>
            );
          }), ...(o.unassigned > 0 ? [<div key="un" style={{ padding: '12px 14px', fontSize: 12.5, color: T.faint }}>+ {o.unassigned} pièces vendues ces 30 jours sans modèle (anciennes ventes)</div>] : [])]}
        </List>

        {best.length > 0 && <Panel title="Best-sellers · 30 jours">
          {best.map((p, i) => (
            <div key={p.id} style={{ marginBottom: i === best.length - 1 ? 0 : 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 7 }}>
                <span className="dz-num" style={{ width: 22, height: 22, borderRadius: 7, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 650, background: i === 0 ? tone(T.warn, 0.18) : 'rgba(var(--dz-ink-rgb),0.07)', color: i === 0 ? T.warn : T.muted }}>{i + 1}</span>
                <ProdTag p={p} small /><span style={{ flex: 1 }} />
                <span className="dz-num" style={{ fontSize: 13.5, fontWeight: 600 }}>{p.sold30} pcs</span>
                <span className="dz-num" style={{ fontSize: 13, color: T.ok, width: 62, textAlign: 'right' }}>+{money(p.profit30)}</span>
              </div>
              <Meter pct={p.sold30 / best[0]!.sold30 * 100} color={readable(p.color ?? T.accent)} height={5} />
            </div>
          ))}
        </Panel>}

        <Panel title="Jours de vente · 60 j">
          <Bars height={110} showValues color={T.accent} cols={[1, 2, 3, 4, 5, 6, 0].map(i => o.weekdays[i]!).map(w => ({ key: w.name, label: w.name.slice(0, 3), value: w.pieces, hi: w.pieces === maxWd }))} />
        </Panel>

        {o.tips.length > 0 && <List title="Conseils">
          {o.tips.map((t, i) => <Item key={i} icon={t.icon} color={T.violet} title={t.title} sub={t.text} />)}
        </List>}

        <List title="Tes commandes" right={<LinkBtn color={T.accent} onClick={openOrder}><Icon name="plus" size={13} stroke={2.4} /> Facture</LinkBtn>}>
          {o.orders.map(x => { const po = o.perOrder.find(p => p.d === x.d); return (
            <div key={x.id} style={{ padding: '13px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <IconTile i="receipt" color={T.muted} size={34} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 560, letterSpacing: '-0.015em' }}>{dm(x.d)}</div>
                  <div className="dz-num" style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{x.route ? <span style={{ color: T.accent }}>en route · </span> : null}{x.pieces ? `${x.pieces} pièces` : 'date seulement'}{po ? ` · ${po.costPiece.toFixed(2).replace('.', ',')} €/pc tout compris` : ''}</div>
                  {po && <div className="dz-num" style={{ fontSize: 12, color: T.ok, marginTop: 2 }}>≈ {money(po.revenue)} de ventes → +{money(po.profit)} de bénéfice</div>}
                </div>
                {x.total ? <span className="dz-num" style={{ fontSize: 15, fontWeight: 600 }}>{money(x.total)}</span> : null}
                <button onClick={async () => { if ((await askOk(`Supprimer la commande du ${dm(x.d)} ?`))) void post('/api/mon-argent/stock/order/delete', { id: x.id }, '🗑️ Commande supprimée'); }} aria-label="Supprimer"
                  style={{ width: 30, height: 30, borderRadius: 9, border: 'none', background: 'rgba(var(--dz-ink-rgb),0.06)', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="trash" size={15} /></button>
              </div>
              {x.lines.length > 0 && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10, paddingLeft: 44 }}>{x.lines.map(l => { const p = byId(l.pid); return <span key={l.pid} className="dz-num" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: T.muted }}>{p ? <ProdTag p={p} small /> : l.pid} ×{l.qty}</span>; })}</div>}
              {po && po.fees > 0 && <div className="dz-num" style={{ fontSize: 11.5, color: T.faint, marginTop: 6, paddingLeft: 44 }}>DHL + taxes {money(po.fees)} ({po.feePiece.toFixed(2).replace('.', ',')} €/pièce)</div>}
            </div>); })}
        </List>
      </>}

      {sheet === 'count' && o && (
        <Sheet title="🧮 Compter mon stock" subtitle="Ce que tu as en main maintenant, modèle par modèle. Ensuite chaque vente et chaque arrivage le mettent à jour." onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/stock/count', { counts: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v || 0)])) }, '✅ Stock enregistré')} style={{ width: '100%' }}>{busy ? '…' : 'Enregistrer'}</Btn>}>
          {prods.filter(p => p.active).map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <div style={{ flex: 1 }}><ProdTag p={p} small />{p.points ? <div style={{ fontSize: 11.5, color: T.muted }}>{p.name}</div> : null}</div>
              <input aria-label="0" inputMode="numeric" value={counts[p.id] ?? ''} onChange={e => setCounts(c => ({ ...c, [p.id]: e.target.value.replace(/\D/g, '') }))} placeholder="0" style={{ ...inputStyle, width: 90, textAlign: 'right' }} />
            </div>
          ))}
        </Sheet>
      )}
      {sheet === 'order' && o && (
        <Sheet title="🧾 Nouvelle facture" subtitle="Les quantités et prix de ta facture fournisseur" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/stock/order', { d: ord.d, lines: Object.entries(ord.lines).filter(([, l]) => Number(l.qty) > 0).map(([pid, l]) => ({ pid, qty: Number(l.qty), unit: Number(l.unit) })), shipping: Number(ord.shipping || 0), taxes: Number(ord.taxes || 0), total: Number(ord.total || 0) }, '✅ Facture ajoutée (stock + coût mis à jour)')} style={{ width: '100%' }}>{busy ? '…' : 'Enregistrer la facture'}</Btn>}>
          <Field label="Date de la facture"><input type="date" value={ord.d} onChange={e => setOrd(v => ({ ...v, d: e.target.value }))} style={inputStyle} /></Field>
          <div style={{ fontSize: 12, color: T.muted, fontWeight: 660, margin: '8px 0 6px' }}>QUANTITÉ · PRIX DE LA PIÈCE</div>
          {prods.map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <div style={{ flex: 1, minWidth: 0 }}><ProdTag p={p} small /></div>
              <input aria-label="qté" inputMode="numeric" placeholder="qté" value={ord.lines[p.id]?.qty ?? ''} onChange={e => setOrd(v => ({ ...v, lines: { ...v.lines, [p.id]: { ...v.lines[p.id]!, qty: e.target.value.replace(/\D/g, '') } } }))} style={{ ...inputStyle, width: 64, textAlign: 'right' }} />
              <input inputMode="decimal" value={ord.lines[p.id]?.unit ?? ''} onChange={e => setOrd(v => ({ ...v, lines: { ...v.lines, [p.id]: { ...v.lines[p.id]!, unit: e.target.value.replace(',', '.') } } }))} style={{ ...inputStyle, width: 70, textAlign: 'right' }} />
            </div>
          ))}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6, marginTop: 8 }}>
            <Field label="Livraison"><input inputMode="decimal" value={ord.shipping} onChange={e => setOrd(v => ({ ...v, shipping: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
            <Field label="Taxes"><input inputMode="decimal" value={ord.taxes} onChange={e => setOrd(v => ({ ...v, taxes: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
            <Field label="Total payé"><input inputMode="decimal" value={ord.total} onChange={e => setOrd(v => ({ ...v, total: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
          </div>
        </Sheet>
      )}
      {sheet === 'scan' && scan && (
        <Sheet title="📷 Facture lue" subtitle="Vérifie les lignes avant d'enregistrer. Un modèle inconnu est ajouté à ton catalogue." onClose={() => { setSheet(''); setScan(null); }}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void saveScan()} style={{ width: '100%' }}>{busy ? '…' : `Enregistrer ${scan.lignes.reduce((s, l) => s + (Number(l.qty) || 0), 0)} pièces`}</Btn>}>
          <Field label="Date de la facture"><input type="date" value={scan.d} onChange={e => setScan(v => v && { ...v, d: e.target.value })} style={inputStyle} /></Field>
          <div style={{ fontSize: 12, color: T.muted, fontWeight: 660, margin: '8px 0 6px' }}>PRODUIT · QTÉ · MONTANT</div>
          {scan.lignes.map((l, i) => {
            const set = (k: keyof ScanLine, v: string) => setScan(s => s && { ...s, lignes: s.lignes.map((x, j) => j === i ? { ...x, [k]: v } : x) });
            return (
              <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                <input value={l.produit} onChange={e => set('produit', e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
                <input inputMode="numeric" value={l.qty} onChange={e => set('qty', e.target.value.replace(/\D/g, ''))} style={{ ...inputStyle, width: 56, textAlign: 'right' }} />
                <input inputMode="decimal" value={l.total} onChange={e => set('total', e.target.value.replace(',', '.'))} style={{ ...inputStyle, width: 76, textAlign: 'right' }} />
              </div>);
          })}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6, marginTop: 8 }}>
            <Field label="Livraison"><input inputMode="decimal" value={scan.shipping} onChange={e => setScan(v => v && { ...v, shipping: e.target.value.replace(',', '.') })} style={inputStyle} /></Field>
            <Field label="Taxes"><input inputMode="decimal" value={scan.taxes} onChange={e => setScan(v => v && { ...v, taxes: e.target.value.replace(',', '.') })} style={inputStyle} /></Field>
            <Field label="Total payé"><input inputMode="decimal" value={scan.total} onChange={e => setScan(v => v && { ...v, total: e.target.value.replace(',', '.') })} style={inputStyle} /></Field>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '12px 0 8px', padding: '4px 2px' }}>
            <span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>Colis déjà reçu<div style={{ fontSize: 12, color: T.muted, fontWeight: 400 }}>Sinon les pièces restent « en route »</div></span>
            <Toggle on={scan.recu} colorOff={T.faint} onChange={() => setScan(v => v && { ...v, recu: !v.recu })} />
          </div>
          <Field label="Payé avec">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 }}>
              {([['cash', 'Cash'], ['compte', 'Compte'], ['non', 'Déjà noté']] as const).map(([k, l]) => <Btn key={k} variant={scan.pay === k ? 'primary' : 'ghost'} onClick={() => setScan(v => v && { ...v, pay: k })}>{l}</Btn>)}
            </div>
          </Field>
        </Sheet>
      )}
      {sheet === 'preco' && o && (
        <Sheet title="📝 Précommande client" subtitle="Les pièces sont réservées pour lui, même si elles sont encore dans le colis." onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !pre.client.trim() || !(Number(pre.qty) > 0)} onClick={() => void preAct('/api/mon-argent/stock/preco', { client: pre.client, pid: pre.pid, qty: Number(pre.qty), amount: Number(pre.amount || 0), paye: pre.paye })} style={{ width: '100%' }}>{busy ? '…' : 'Réserver'}</Btn>}>
          <Field label="Client"><input value={pre.client} onChange={e => setPre(v => ({ ...v, client: e.target.value }))} placeholder="Prénom" style={inputStyle} /></Field>
          <Field label="Modèle">
            <select value={pre.pid} onChange={e => setPre(v => ({ ...v, pid: e.target.value }))} style={inputStyle}>
              {prods.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.label} — {p.stock ?? 0} en main{p.route ? ` + ${p.route} en route` : ''}{p.reserved ? `, ${p.reserved} réservées` : ''}</option>)}
            </select>
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 6 }}>
            <Field label="Pièces"><input inputMode="numeric" value={pre.qty} onChange={e => setPre(v => ({ ...v, qty: e.target.value.replace(/\D/g, '') }))} style={inputStyle} /></Field>
            <Field label="Prix total"><input inputMode="decimal" value={pre.amount} placeholder={pre.qty ? `${Number(pre.qty) * (o?.prix?.normal ?? 6)} €` : `${o?.prix?.normal ?? 6} €/pièce`} onChange={e => setPre(v => ({ ...v, amount: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10, padding: '4px 2px' }}>
            <span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>Il a déjà payé<div style={{ fontSize: 12, color: T.muted, fontWeight: 400 }}>L'argent entre dans ton cash et l'argent du jour</div></span>
            <Toggle on={pre.paye} colorOff={T.faint} onChange={() => setPre(v => ({ ...v, paye: !v.paye }))} />
          </div>
        </Sheet>
      )}
      {sheet === 'recv' && recv && o && (
        <Sheet title="📦 Ce que tu as vraiment reçu" subtitle="Corrige les quantités s'il manque quelque chose dans le colis." onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/stock/receive', { id: recv.id, recues: Object.fromEntries(Object.entries(recv.qty).map(([k, v]) => [k, Number(v || 0)])) }, '✅ Colis reçu : stock mis à jour')} style={{ width: '100%' }}>{busy ? '…' : 'Valider la réception'}</Btn>}>
          {Object.keys(recv.qty).map(pid => { const p = byId(pid); return (
            <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>{p ? <ProdTag p={p} small /> : pid}</div>
              <input inputMode="numeric" value={recv.qty[pid]} onChange={e => setRecv(r => r && { ...r, qty: { ...r.qty, [pid]: e.target.value.replace(/\D/g, '') } })} style={{ ...inputStyle, width: 90, textAlign: 'right' }} />
            </div>); })}
          <div style={{ fontSize: 12, color: T.faint, lineHeight: 1.5 }}>Pense à réclamer les pièces manquantes au fournisseur.</div>
        </Sheet>
      )}
      {sheet === 'prod' && prod && (
        <Sheet title={prod.label} subtitle={prod.name} onClose={() => setSheet('')}>
          <List>
            <Item icon="layers" color={T.accent} title="En stock" value={prod.stock != null ? `${prod.stock} pcs` : 'pas compté'} valueSub={prod.daysLeft != null ? `≈ ${prod.daysLeft} jours` : undefined} />
            <Item icon="chart" color={T.ok} title="Vendu 30 jours" value={`${prod.sold30} pcs`} valueSub={money(prod.eur30)} />
            <Item icon="coins" color={T.ok} title="Bénéfice 30 jours" value={money(prod.profit30)} valueColor={T.ok} />
            <Item icon="receipt" color={T.muted} title="Coût réel" sub="DHL + taxes compris" value={`${prod.realCost.toFixed(2).replace('.', ',')} €`} valueSub={`marge ${prod.marginPiece.toFixed(2).replace('.', ',')} €`} />
            {prod.lastBought ? <Item icon="calendar" color={T.muted} title="Dernier achat" value={dm(prod.lastBought)} /> : null}
          </List>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16, padding: '4px 2px' }}>
            <span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>En rupture chez le fournisseur</span>
            <Toggle on={!!prod.rupture} colorOn={T.bad} colorOff={T.faint} onChange={() => { const v = !prod.rupture; setProd({ ...prod, rupture: v }); void post('/api/mon-argent/stock/product', { id: prod.id, rupture: v }, v ? 'Marqué en rupture' : 'Plus en rupture'); }} />
          </div>
          {prod.rupture && <Field label="En attendant, je le remplace par">
            <select value={prod.remplace ?? ''} onChange={e => void post('/api/mon-argent/stock/product', { id: prod.id, remplace: e.target.value }, '✅ Remplacement enregistré')} style={inputStyle}>
              <option value="">— aucun —</option>
              {prods.filter(x => x.id !== prod.id && !x.rupture).map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </Field>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, padding: '4px 2px' }}>
            <span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>Je vends ce modèle</span>
            <Toggle on={prod.active} colorOff={T.faint} onChange={() => { const v = !prod.active; setProd({ ...prod, active: v }); void post('/api/mon-argent/stock/product', { id: prod.id, active: v }, v ? 'Modèle affiché' : 'Modèle caché'); }} />
          </div>
        </Sheet>
      )}
    </Screen>
  );
}
