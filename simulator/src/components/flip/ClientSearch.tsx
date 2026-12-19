import { useState, type ReactNode } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, money, Btn, Sheet, Field, Toggle, inputStyle } from '../ui/Kit.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { Panel, List, Item, Pill } from '../ui/Pro.tsx';
import { ErrBox, Small, Warn, ago, km, num, post, type Cfg, type Client, type Offer } from './shared.tsx';

// UNE VOITURE POUR UN CLIENT (19/12, Kouider : « je dois pouvoir lui donner le prix que le client va me payer »).
const title = (c: Client) => [`${c.model}${c.year ? ` ${c.year}` : ''}`, c.fuel, c.auto ? 'automatique' : '', c.kmMax ? `${km(c.kmMax)} maximum` : ''].filter(Boolean).join(', ');

export function ClientPanel({ l, row, onNew, onEdit, onDelete }: { l: Client[]; row: (o: Offer) => ReactNode; onNew: () => void; onEdit: (c: Client) => void; onDelete: (c: Client) => void }) {
  const [open, setOpen] = useState<string | null>(null), [all, setAll] = useState(false), cur = l.find(c => c.id === open) ?? l[0];
  const shown = cur?.offers.filter(o => o.verdict.k !== 'non') ?? [], list = shown.length ? shown : cur?.offers.slice(0, 3) ?? [], max = (cur?.offers ?? []).filter(o => o.est?.client).map(o => o.est!.max), lo = Math.min(...max), hi = Math.max(...max);
  return <>
    <Btn onClick={onNew} style={{ width: '100%', marginBottom: 12 }}>Chercher pour un client</Btn>
    {l.length > 1 && <div className="dz-scroll" style={{ display: 'flex', gap: 8, margin: '0 -20px 12px', padding: '0 20px', overflowX: 'auto' }}>{l.map(c => <Pill key={c.id} on={c.id === cur?.id} onClick={() => { setOpen(c.id); setAll(false); }}>{c.nom ? `${c.nom}, ` : ''}{c.model} {c.year ?? ''}</Pill>)}</div>}
    {cur && <>
      <Panel title={cur.nom ? `${cur.nom} · ${title(cur)}` : title(cur)}>
        <div style={{ fontSize: 16, fontWeight: 650, lineHeight: 1.4 }}>{cur.client ? `${cur.nom || 'Ton client'} paie ${money(cur.client)} maximum` : 'Combien ton client te paie ?'}</div>
        {max.length > 0 && <div style={{ fontSize: 14.5, lineHeight: 1.45, marginTop: 4, color: T.ok }}>Ne paie pas plus de {lo === hi ? money(hi) : `${money(lo)} à ${money(hi)} selon la voiture`}</div>}
        <Small>{cur.scanning ? 'Je cherche sur les deux sites, environ 1 minute.' : cur.doneAt ? `${cur.looked} annonce${cur.looked > 1 ? 's' : ''} de ce modèle regardée${cur.looked > 1 ? 's' : ''} ${ago(cur.doneAt)}.${cur.relance ? ' Je recommence 4 fois par jour et je te dis les nouvelles.' : ''}${cur.client ? '' : ' En attendant son prix, je compte sur le prix du marché.'}` : 'Recherche interrompue : relance-la.'}</Small>
        {cur.notes.length > 0 && <div style={{ marginTop: 8 }}><Warn l={cur.notes} /></div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><Btn variant="primary" disabled={cur.scanning} onClick={() => onEdit(cur)} style={{ flex: 1.6 }}>{cur.client ? 'Modifier ou relancer' : 'Donner son prix'}</Btn><Btn disabled={cur.scanning} onClick={() => void askOk(`Effacer la recherche ${title(cur)} ?`).then(ok => { if (ok) onDelete(cur); })} style={{ flex: 1 }}>Effacer</Btn></div>
      </Panel>
      {list.length > 0 && <List title={shown.length ? `Pour ce client (${shown.length})` : 'Les plus proches, mais pas assez de bénéfice'}>{(all ? list : list.slice(0, 6)).map(row)}</List>}
      {list.length > 6 && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : `Voir les ${list.length}`}</Btn>}
      {!list.length && cur.doneAt && !cur.scanning && <Panel><div style={{ fontSize: 14.5, lineHeight: 1.45 }}>Aucune annonce {cur.client ? 'à ce prix' : 'trouvée'} en ce moment.</div></Panel>}
    </>}
  </>;
}

export function ClientSheet({ c, cfg, mine, onClose, onDone }: { c: Client | null; cfg: Cfg; mine: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [v, setV] = useState({ nom: c?.nom ?? '', model: c?.model ?? '', year: c?.year ? String(c.year) : '', km: c?.kmMax ? String(c.kmMax) : '', client: c?.client ? String(c.client) : '', gain: String(c?.gain ?? cfg.minProfit) }), [fuel, setFuel] = useState(c?.fuel ?? ''), [auto, setAuto] = useState(c?.auto ?? false), [suivi, setSuivi] = useState(c?.suivi !== false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  // Même lecture que Dzaryx : « 12k » = 12 000
  const price = (s: string) => { const k = s.replace(/\s/g, '').match(/^(\d+(?:[.,]\d+)?)k$/i); return k ? Math.round(Number(k[1]!.replace(',', '.')) * 1000) : num(s); };
  const run = async () => { if (busy) return; setBusy(true); setErr(''); try { await post('/client', { model: v.model, year: num(v.year) ?? undefined, km: num(v.km) ?? undefined, client: price(v.client) ?? undefined, gain: price(v.gain) ?? undefined, fuel, auto, nom: v.nom, suivi }); await onDone(); } catch (e) { setErr(errText(e)); setBusy(false); } };
  const f = (k: keyof typeof v, label: string, ph: string, hint?: string, text = false) => <Field label={label} hint={hint}><input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} placeholder={ph} inputMode={text ? undefined : 'numeric'} style={inputStyle} /></Field>;
  return <Sheet title="Chercher pour un client" subtitle="Une voiture précise, au prix qu'il paie" onClose={onClose} footer={<Btn variant="primary" disabled={busy || !v.model.trim()} onClick={() => void run()} style={{ flex: 1 }}>{busy ? 'Je lance…' : 'Chercher'}</Btn>}>
    <ErrBox t={err} />
    {f('model', 'Marque et modèle', 'Audi A3', undefined, true)}
    {f('client', 'Ton client paie au maximum (€)', '12 000', 'Je calcule ce que tu peux payer, frais et bénéfice enlevés.', true)}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('year', 'Année', '2017')}{f('km', 'Km maximum', 'facultatif')}</div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('gain', 'Ton bénéfice (€)', '450')}{f('nom', 'Nom du client', 'facultatif', undefined, true)}</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{['essence', 'diesel', 'hybride'].map(x => <Pill key={x} on={fuel === x} onClick={() => setFuel(fuel === x ? '' : x)}>{x[0]!.toUpperCase() + x.slice(1)}</Pill>)}<Pill on={auto} onClick={() => setAuto(x => !x)}>Automatique</Pill></div>
    {mine && <List style={{ marginTop: 14 }}><Item icon="bell" color="#f97316" title="Continuer à chercher" sub="4 fois par jour pendant 30 jours, nouvelles voitures dans le message groupé" right={<Toggle on={suivi} onChange={() => setSuivi(x => !x)} />} /></List>}
  </Sheet>;
}
