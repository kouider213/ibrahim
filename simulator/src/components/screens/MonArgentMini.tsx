import { askText, askOk } from '../ui/Dialog.tsx';
import { useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, money, inputStyle } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Ic } from '../ui/Pro.tsx';
import { addSnus, snusPrice, PRIX0, CASH_SHORTCUTS, DEP_ICON, type MonArgent } from './MonArgentScreen.tsx';

// Carte « Mon argent » de la page Aujourd'hui (27/11) : total du jour, snus du jour, +1 / +5 / +10 pièces au prix normal, 1 au prix normal ou fidèle en un appui.
// Privée : si le serveur refuse (autre compte que Kouider), la carte ne s'affiche pas.
const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));

/** 20/12 : mêmes chiffres que la carte du haut (un seul appel) ; une vente notée ici met le total à jour tout de suite. */
export function MonArgentMini({ o, setO }: { o: MonArgent | null; setO: (v: MonArgent) => void }) {
  const [qty, setQty] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [out, setOut] = useState<{ cat: string; amount: string } | null>(null);   // 30/11 « j'ai pris du cash »
  const [free, setFree] = useState<{ qty: string; total: string } | null>(null);   // 02/12 prix libre (ce que le client paie vraiment)
  if (!o) return null;
  const hide = localStorage.getItem('dz:argent:hide') === '1';
  const fm = (n: number) => (hide ? '•••• €' : money(n));
  const save = async () => {
    setBusy(true);
    try { const r = await addSnus(qty, 'normal', localStorage.getItem('dz:argent:pid') || undefined); setO(r.overview); setQty(0); setMsg(`✅ ${r.message}`); setTimeout(() => setMsg(''), 2200); }
    catch { setMsg('Erreur, réessaie'); }
    finally { setBusy(false); }
  };
  const one = async (u: 'cinq' | 'six') => {
    setBusy(true);
    try { const r = await addSnus(1, u, localStorage.getItem('dz:argent:pid') || undefined); setO(r.overview); setMsg(`✅ ${r.message}`); setTimeout(() => setMsg(''), 2200); }
    catch { setMsg('Erreur, réessaie'); }
    finally { setBusy(false); }
  };
  const p = qty ? snusPrice(qty, 'normal', o.prix) : null;
  // 27/11 soir (Kouider : « pourquoi ici 99 € au lieu de 79 € ») : l'argent du jour = ventes − ce qu'il a pris dessus, comme MON ARGENT
  const day = o.today.day;
  const net = o.today.total - (day?.pris ?? 0);
  const last = day?.lines.length ? day.lines[day.lines.length - 1] : null;
  const post = async (path: string, body: unknown, ok: string) => {
    setBusy(true);
    try { const r = await apiFetch<{ message?: string; overview?: MonArgent }>(path, { method: 'POST', body: JSON.stringify(body) }); if (r.overview) setO(r.overview); setMsg(`✅ ${r.message && r.message !== 'OK' ? r.message : ok}`); setTimeout(() => setMsg(''), 2600); }
    catch { setMsg('Erreur, réessaie'); }
    finally { setBusy(false); }
  };
  const take = async () => { const v = (await askText('Combien tu as pris sur l\'argent d\'aujourd\'hui (€) ?', '', { kind: 'amount', ok: 'Noter' })); const n = Number(String(v ?? '').replace(',', '.')); if (n > 0) void post('/api/mon-argent/prise', { amount: n }, 'Noté'); };
  const undoLast = async () => { if (last && (await askOk(`Annuler « ${last.label} » (${last.time ?? ''}, ${money(Math.abs(last.amount))}) ?`))) void post('/api/mon-argent/undo', { key: last.key }, 'Annulé'); };
  // 12/12 : la dernière vente était d'hier (oubliée, notée ce matin) → 1 tap pour la mettre sur hier, cash inchangé
  const toYesterday = async () => {
    if (!last || last.kind !== 'vente') return;
    const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date()); const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
    if ((await askOk(`Mettre « ${last.label} » (${money(Math.abs(last.amount))}) sur HIER ?`))) void post('/api/mon-argent/move-day', { key: last.key, date: d.toISOString().slice(0, 10) }, 'Mis sur hier');
  };
  const stockLow = (o.extras?.stock?.pieces ?? 99) <= 30;
  const tileBtn = (on?: boolean) => ({ flex: 1, minWidth: 0, minHeight: 48, borderRadius: 14, border: `1px solid ${on ? 'transparent' : 'var(--dz-card-line)'}`, background: on ? T.ok : 'var(--dz-track)', color: on ? '#fff' : T.text, fontSize: 15, fontWeight: 600, fontFamily: T.font, cursor: 'pointer', letterSpacing: '-0.02em' } as const);
  const linkS = { background: 'none', border: 'none', padding: '0 2px', minHeight: 40, fontFamily: T.font, fontSize: 12.5, whiteSpace: 'nowrap', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 } as const;
  const freeN = Number(free?.qty), freeT = Number(free?.total), freeOk = freeN >= 1 && freeT > 0;
  return (
    <div style={{ background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', borderRadius: 22, padding: 16, marginBottom: 18, position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: -60, right: -40, width: 160, height: 160, borderRadius: '50%', background: tone(T.ok, 0.14), filter: 'blur(40px)', pointerEvents: 'none' }} />
      <div className="dz-press" role="button" onClick={() => go('argent')} style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', cursor: 'pointer' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: T.muted }}>Ventes d'aujourd'hui</div>
          <div className="dz-num" style={{ fontFamily: T.display, fontSize: 32, fontWeight: 600, letterSpacing: '-0.05em', marginTop: 8, lineHeight: 1 }}>{fm(net)}</div>
          <div style={{ fontSize: 12.5, color: T.muted, marginTop: 7 }}>{day?.pris ? <>ventes {fm(day.ventes)} · pris <span style={{ color: T.bad }}>{fm(day.pris)}</span></> : last?.time ? `dernière ligne à ${last.time.replace(':', 'h')}` : 'rien noté pour le moment'}{day?.pris && last?.time ? ` · ${last.time.replace(':', 'h')}` : ''}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 10 }}>
          <div className="dz-num" style={{ fontSize: 13, color: T.muted }}><b style={{ color: T.text, fontWeight: 600 }}>{o.snus.today}</b> pièces</div>
          <div className="dz-num" style={{ fontSize: 13, color: T.muted, marginTop: 3 }}>mois <b style={{ color: T.text, fontWeight: 600 }}>{fm(o.month.total)}</b></div>
          {o.extras?.stock && <button onClick={e => { e.stopPropagation(); go('stocksnus'); }} style={{ ...linkS, fontSize: 12, marginTop: 6, color: stockLow ? T.bad : T.muted }}><Icon name={stockLow ? 'alert' : 'layers'} size={13} />stock {o.extras.stock.pieces}</button>}
        </div>
      </div>

      {!free && <>
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          {[1, 5, 10].map(n => <button key={n} disabled={busy} onClick={() => setQty(q => q + n)} className="dz-num" style={tileBtn()}>+{n}</button>)}
          {qty === 0 && ([['six', (o.prix ?? PRIX0).normal], ['cinq', (o.prix ?? PRIX0).low]] as const).map(([u, eur]) => <button key={u} disabled={busy} onClick={() => void one(u)} style={{ ...tileBtn(), fontSize: 13.5 }}>1 à {eur} €</button>)}
        </div>
        {qty > 0 && <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button onClick={() => setQty(0)} style={{ ...tileBtn(), flex: '0 0 auto', padding: '0 16px', fontSize: 13.5, color: T.muted }}>Effacer</button>
          <button disabled={busy} onClick={() => void save()} style={{ ...tileBtn(true), fontSize: 14.5, boxShadow: `0 12px 26px -14px ${T.ok}` }}>{busy ? '…' : `Noter ${qty} pièce${qty > 1 ? 's' : ''} · ${money(p!.amount)}`}</button>
        </div>}
      </>}

      {free && <div style={{ marginTop: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 8 }}>Prix libre : ce que le client paie vraiment</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input aria-label="pièces" inputMode="numeric" value={free.qty} onChange={e => setFree(v => v && { ...v, qty: e.target.value.replace(/\D/g, '') })} placeholder="pièces" style={{ ...inputStyle, width: 90, flex: '0 0 auto', textAlign: 'center' }} />
          <input aria-label="total €" autoFocus inputMode="decimal" value={free.total} onChange={e => setFree(v => v && { ...v, total: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} placeholder="total €" style={{ ...inputStyle, flex: 1 }} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button onClick={() => setFree(null)} style={{ ...tileBtn(), flex: '0 0 auto', padding: '0 16px', fontSize: 13.5, color: T.muted }}>Annuler</button>
          <button disabled={busy || !freeOk} onClick={() => void post('/api/mon-argent/add', { cat: 'snus', qty: freeN, total: freeT, ...(localStorage.getItem('dz:argent:pid') ? { pid: localStorage.getItem('dz:argent:pid') } : {}) }, 'Noté').then(() => setFree(null))}
            style={{ ...tileBtn(freeOk), fontSize: 14.5, opacity: freeOk ? 1 : 0.6 }}>{freeOk ? `Noter ${freeN} pièce${freeN > 1 ? 's' : ''} · ${money(freeT)}` : 'Noter'}</button>
        </div>
      </div>}

      {qty === 0 && !free && <div style={{ display: 'flex', gap: 16, marginTop: 12, flexWrap: 'wrap' }}>
        <button onClick={() => setFree({ qty: '1', total: '' })} style={{ ...linkS, color: T.text }}><Icon name="edit" size={14} />Autre prix</button>
        <button onClick={() => setOut(v => v ? null : { cat: '', amount: '' })} style={{ ...linkS, color: T.bad }}><Icon name="minus" size={14} />Pris du cash</button>
        <button onClick={take} style={{ ...linkS, color: T.muted }}>Pris sur les ventes</button>
        {last && <button onClick={undoLast} style={{ ...linkS, color: T.muted }}><Icon name="undo" size={14} />Annuler</button>}
        {last?.kind === 'vente' && <button onClick={toYesterday} style={{ ...linkS, color: T.muted }}>📅 C'était hier</button>}
      </div>}
      {out && qty === 0 && !free && <div style={{ marginTop: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: 6 }}>
          {CASH_SHORTCUTS.map(c => { const on = out.cat === c.id; return <button key={c.id} onClick={() => setOut(v => ({ amount: v?.amount ?? '', cat: c.id }))} style={{ padding: '10px 2px 8px', borderRadius: 14, border: `1px solid ${on ? tone(T.bad, 0.6) : 'var(--dz-card-line)'}`, background: on ? tone(T.bad, 0.12) : 'var(--dz-track)', color: on ? T.text : T.muted, fontSize: 11, fontWeight: 600, fontFamily: T.font, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}><Ic i={DEP_ICON[c.id] ?? c.icon} size={18} color={on ? T.bad : undefined} />{c.label}</button>; })}
        </div>
        {out.cat && <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input aria-label="Montant €" autoFocus inputMode="decimal" placeholder="Montant €" value={out.amount} onChange={e => setOut(v => v && { ...v, amount: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} style={{ ...inputStyle, flex: 1 }} />
          <button disabled={busy || !(Number(out.amount) > 0)} onClick={() => void post('/api/mon-argent/depense', { cat: out.cat, amount: Number(out.amount), cash: true }, 'Noté').then(() => setOut(null))} style={{ padding: '0 18px', borderRadius: 14, border: 'none', background: T.bad, color: '#fff', fontSize: 14, fontWeight: 600, fontFamily: T.font, cursor: 'pointer', opacity: Number(out.amount) > 0 ? 1 : 0.5 }}>{busy ? '…' : 'Noter'}</button>
        </div>}
      </div>}
      {msg && <div style={{ fontSize: 12.5, color: msg.startsWith('✅') ? T.ok : T.bad, marginTop: 10 }}>{msg}</div>}
    </div>
  );
}
