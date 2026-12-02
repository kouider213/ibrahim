import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Badge, Empty, money, HeadBtn, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item, IconTile, Bars, Meter, StatStrip, LinkBtn } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// STOCK & COMMANDES (27/11) : stock par modèle (noté en points), comptage, factures du fournisseur, ruptures et
// remplacements, commande conseillée, best-sellers, marge réelle (DHL + taxes compris). PRIVÉ : tout vient de
// /api/mon-argent/stock (compte Kouider seulement) — aucun nom de produit ni prix dans ce code (dépôt public).

export interface Prod { id: string; brand: string; name: string; points?: number; color?: string; cost: number; active: boolean; rupture?: boolean; remplace?: string; label: string;
  stock: number | null; sold30: number; eur30: number; perDay: number; daysLeft: number | null; realCost: number; marginPiece: number; profit30: number; lastBought: string | null }
interface Order { id: string; d: string; lines: Array<{ pid: string; qty: number; unit: number }>; shipping?: number; taxes?: number; total?: number; pieces: number }
export interface StockOv {
  products: Prod[]; unassigned: number; counted: string | null; totalStock: number | null; orders: Order[];
  rhythm: { every: number; last: string | null; nextOrder: string | null; lead: number };
  reorder: { urgent: boolean; minDays: number | null; cart: Array<{ pid: string; label: string; qty: number; note?: string }>; cartCost: number };
  perOrder: Array<{ d: string; pieces: number; total: number; fees: number; feePiece: number; costPiece: number }>;
  weekdays: Array<{ name: string; pieces: number }>; tips: Array<{ icon: string; title: string; text: string }>;
}
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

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
      <span style={{ fontFamily: T.mono, fontSize: small ? 10 : 10.5, fontWeight: 700, letterSpacing: '0.06em', color: dark ? '#ffffff' : '#0b0b0c', background: c, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.28)', padding: small ? '3px 6px' : '3px 7px', borderRadius: 6 }}>{p.brand}</span>
      {p.points ? <><span className="dz-num" style={{ fontSize: small ? 13.5 : 15, fontWeight: 600, letterSpacing: '-0.02em', color: T.text }}>{p.points}</span><Points n={p.points} color={c} /></> : <span style={{ fontSize: small ? 13 : 15, fontWeight: 600, letterSpacing: '-0.015em', color: T.text, whiteSpace: 'nowrap' }}>{p.name}</span>}
    </span>
  );
}

export default function StockScreen() {
  const [o, setO] = useState<StockOv | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'' | 'count' | 'order' | 'prod'>('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [ord, setOrd] = useState<{ d: string; lines: Record<string, { qty: string; unit: string }>; shipping: string; taxes: string; total: string }>({ d: '', lines: {}, shipping: '', taxes: '', total: '' });
  const [prod, setProd] = useState<Prod | null>(null);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400); };

  const load = useCallback(async () => { try { setO(await apiFetch<StockOv>('/api/mon-argent/stock')); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : 'Erreur'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const post = async (path: string, body: unknown, ok: string) => {
    setBusy(true);
    try { setO(await apiFetch<StockOv>(path, { method: 'POST', body: JSON.stringify(body) })); setSheet(''); flash(ok); }
    catch (e) { flash(e instanceof Error ? e.message : 'Erreur'); }
    finally { setBusy(false); }
  };
  const openCount = () => { setCounts(Object.fromEntries((o?.products ?? []).map(p => [p.id, p.stock != null ? String(p.stock) : '']))); setSheet('count'); };
  const openOrder = () => { setOrd({ d: new Date().toISOString().slice(0, 10), lines: Object.fromEntries((o?.products ?? []).map(p => [p.id, { qty: '', unit: String(p.cost) }])), shipping: '', taxes: '', total: '' }); setSheet('order'); };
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
          { label: 'En stock', value: o.totalStock != null ? `${o.totalStock}` : '—', sub: 'pièces' },
          { label: 'Autonomie', value: o.reorder.minDays != null ? `${o.reorder.minDays} j` : '—', sub: 'au plus bas', color: o.reorder.minDays != null && o.reorder.minDays <= 5 ? T.bad : undefined },
          { label: 'Commande', value: nextIn == null ? '—' : nextIn <= 0 ? 'Maintenant' : `J−${nextIn}`, sub: o.rhythm.nextOrder ? dm(o.rhythm.nextOrder) : 'ajoute tes factures', color: o.reorder.urgent ? T.bad : undefined },
        ]} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8, marginBottom: 16 }}>
          <Btn variant="primary" onClick={openCount}>🧮 Compter</Btn>
          <Btn variant="ghost" onClick={openOrder}>🧾 Nouvelle facture</Btn>
        </div>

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
          </> : <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5 }}>{o.counted ? 'Rien d\'urgent : ton stock couvre le prochain cycle.' : 'Compte ton stock pour avoir une commande conseillée modèle par modèle.'}</div>}
          {o.rhythm.last && <div style={{ fontSize: 12, color: T.faint, marginTop: 10 }}>Dernière commande le {dm(o.rhythm.last)} · tous les {o.rhythm.every} j</div>}
        </Panel>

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
                  {p.daysLeft != null && <span>≈ {p.daysLeft} j restants</span>}
                  <span style={{ marginLeft: 'auto', color: T.ok }}>+{p.marginPiece.toFixed(2)} €/pc</span>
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
                  <div className="dz-num" style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{x.pieces ? `${x.pieces} pièces` : 'date seulement'}{po ? ` · ${po.costPiece.toFixed(2)} €/pc tout compris` : ''}</div>
                </div>
                {x.total ? <span className="dz-num" style={{ fontSize: 15, fontWeight: 600 }}>{money(x.total)}</span> : null}
                <button onClick={() => { if (window.confirm(`Supprimer la commande du ${dm(x.d)} ?`)) void post('/api/mon-argent/stock/order/delete', { id: x.id }, '🗑️ Commande supprimée'); }} aria-label="Supprimer"
                  style={{ width: 30, height: 30, borderRadius: 9, border: 'none', background: 'rgba(var(--dz-ink-rgb),0.06)', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="trash" size={15} /></button>
              </div>
              {x.lines.length > 0 && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10, paddingLeft: 44 }}>{x.lines.map(l => { const p = byId(l.pid); return <span key={l.pid} className="dz-num" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: T.muted }}>{p ? <ProdTag p={p} small /> : l.pid} ×{l.qty}</span>; })}</div>}
              {po && po.fees > 0 && <div className="dz-num" style={{ fontSize: 11.5, color: T.faint, marginTop: 6, paddingLeft: 44 }}>DHL + taxes {money(po.fees)} ({po.feePiece.toFixed(2)} €/pièce)</div>}
            </div>); })}
        </List>
      </>}

      {sheet === 'count' && o && (
        <Sheet title="🧮 Compter mon stock" subtitle="Ce que tu as en main maintenant, modèle par modèle. Ensuite chaque vente et chaque arrivage le mettent à jour." onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/stock/count', { counts: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v || 0)])) }, '✅ Stock enregistré')} style={{ width: '100%' }}>{busy ? '…' : 'Enregistrer'}</Btn>}>
          {prods.filter(p => p.active).map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <div style={{ flex: 1 }}><ProdTag p={p} small />{p.points ? <div style={{ fontSize: 11.5, color: T.muted }}>{p.name}</div> : null}</div>
              <input inputMode="numeric" value={counts[p.id] ?? ''} onChange={e => setCounts(c => ({ ...c, [p.id]: e.target.value.replace(/\D/g, '') }))} placeholder="0" style={{ ...inputStyle, width: 90, textAlign: 'right' }} />
            </div>
          ))}
        </Sheet>
      )}
      {sheet === 'order' && o && (
        <Sheet title="🧾 Nouvelle facture" subtitle="Les quantités et prix de ta facture fournisseur" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/stock/order', { d: ord.d, lines: Object.entries(ord.lines).filter(([, l]) => Number(l.qty) > 0).map(([pid, l]) => ({ pid, qty: Number(l.qty), unit: Number(l.unit) })), shipping: Number(ord.shipping || 0), taxes: Number(ord.taxes || 0), total: Number(ord.total || 0) }, '✅ Facture ajoutée (stock + coût mis à jour)')} style={{ width: '100%' }}>{busy ? '…' : 'Enregistrer la facture'}</Btn>}>
          <Field label="Date de la facture"><input type="date" value={ord.d} onChange={e => setOrd(v => ({ ...v, d: e.target.value }))} style={inputStyle} /></Field>
          <div style={{ fontSize: 12, color: T.muted, fontWeight: 800, margin: '8px 0 6px' }}>QUANTITÉ · PRIX DE LA PIÈCE</div>
          {prods.map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <div style={{ flex: 1, minWidth: 0 }}><ProdTag p={p} small /></div>
              <input inputMode="numeric" placeholder="qté" value={ord.lines[p.id]?.qty ?? ''} onChange={e => setOrd(v => ({ ...v, lines: { ...v.lines, [p.id]: { ...v.lines[p.id]!, qty: e.target.value.replace(/\D/g, '') } } }))} style={{ ...inputStyle, width: 64, textAlign: 'right' }} />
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
      {sheet === 'prod' && prod && (
        <Sheet title={prod.label} subtitle={prod.name} onClose={() => setSheet('')}>
          <List>
            <Item icon="layers" color={T.accent} title="En stock" value={prod.stock != null ? `${prod.stock} pcs` : 'pas compté'} valueSub={prod.daysLeft != null ? `≈ ${prod.daysLeft} jours` : undefined} />
            <Item icon="chart" color={T.ok} title="Vendu 30 jours" value={`${prod.sold30} pcs`} valueSub={money(prod.eur30)} />
            <Item icon="coins" color={T.ok} title="Bénéfice 30 jours" value={money(prod.profit30)} valueColor={T.ok} />
            <Item icon="receipt" color={T.muted} title="Coût réel" sub="DHL + taxes compris" value={`${prod.realCost.toFixed(2)} €`} valueSub={`marge ${prod.marginPiece.toFixed(2)} €`} />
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
