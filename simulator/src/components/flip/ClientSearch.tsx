import { useState, type ReactNode } from 'react';
import { T, money, Btn } from '../ui/Kit.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { Panel, List, Pill } from '../ui/Pro.tsx';
import { Small, Warn, ago, cap, type Client, type Offer } from './shared.tsx';

// SES CLIENTS QUI CHERCHENT UNE VOITURE (19/12 ; 20/12 : options, presque ça, ce qui bloque, budget conseillé).
const Chip = ({ children, strong }: { children: ReactNode; strong?: boolean }) => <span style={{ padding: '4px 9px', borderRadius: 8, fontSize: 12, fontWeight: 600, color: strong ? T.text : T.muted, background: 'rgba(var(--dz-ink-rgb),0.07)' }}>{children}</span>;
export function ClientPanel({ l, row, label, onNew, onEdit, onDelete }: { l: Client[]; row: (o: Offer) => ReactNode; label: (id: string) => string; onNew: () => void; onEdit: (c: Client) => void; onDelete: (c: Client) => void }) {
  const [open, setOpen] = useState<string | null>(null), [all, setAll] = useState(false), cur = l.find(c => c.id === open) ?? l[0];
  const ok = cur?.offers.filter(o => !o.presque && o.verdict.k !== 'non') ?? [], presque = cur?.offers.filter(o => o.presque && o.verdict.k !== 'non') ?? [], rest = cur?.offers.filter(o => o.verdict.k === 'non') ?? [];
  const max = (cur?.offers ?? []).filter(o => o.est?.client && o.verdict.k !== 'non').map(o => o.est!.max), lo = Math.min(...max), hi = Math.max(...max), b = cur?.bilan, k = cur?.crit;
  const chips = k ? [...k.couleurs.map(cap), ...k.inter.map(x => `intérieur ${x}`), k.hp ? `${k.hp} ch minimum` : '', k.places ? `${k.places} places` : '', k.euro ? `Euro ${k.euro}` : '', k.owners ? `${k.owners} propriétaire${k.owners > 1 ? 's' : ''} max` : '', k.vendeur === 'P' ? 'particulier' : k.vendeur === 'D' ? 'garage' : '', k.dist ? `${k.dist} km max` : '', ...k.aussi.map(x => `ou ${x}`), k.sans ? `sans ${k.sans}` : ''].filter(Boolean) : [];
  return <>
    <Btn variant="primary" onClick={onNew} style={{ width: '100%', marginBottom: 14 }}>Chercher pour un client</Btn>
    {!l.length && <Panel><div style={{ fontSize: 16, fontWeight: 650 }}>Un client veut une voiture précise ?</div><div style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.5, marginTop: 6 }}>Choisis le modèle, la boîte, le toit ouvrant, le cuir, la couleur… et le prix qu'il paie. Je cherche sur les deux sites et je te dis ce que tu peux payer.</div></Panel>}
    {l.length > 1 && <div className="dz-scroll" style={{ display: 'flex', gap: 8, margin: '0 -20px 12px', padding: '0 20px', overflowX: 'auto' }}>{l.map(c => <Pill key={c.id} on={c.id === cur?.id} onClick={() => { setOpen(c.id); setAll(false); }}>{c.nom ? `${c.nom}, ` : ''}{c.model} {c.year ?? ''}</Pill>)}</div>}
    {cur && k && <>
      <Panel>
        <div style={{ fontSize: 19, fontWeight: 680, letterSpacing: '-0.025em', lineHeight: 1.25 }}>{cur.nom ? `${cur.nom} : ` : ''}{cur.titre}</div>
        {(k.must.length > 0 || k.plus.length > 0 || chips.length > 0) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>{k.must.map(x => <Chip key={x} strong>{label(x)}</Chip>)}{k.plus.map(x => <Chip key={x}>{label(x)}, en plus</Chip>)}{chips.map(x => <Chip key={x}>{x}</Chip>)}</div>}
        {k.note && <Small>{k.note}</Small>}
        <div className="dz-num" style={{ display: 'grid', gridTemplateColumns: max.length ? '1fr 1fr' : '1fr', gap: 8, margin: '14px 0 2px' }}>{([['Il paie au plus', cur.client ? money(cur.client) : 'À demander', T.text], ...(max.length ? [['Toi, paie au plus', money(hi), T.ok] as const] : [])] as ReadonlyArray<readonly [string, string, string]>).map(([t, v, col]) => <div key={t} style={{ padding: '11px 13px', borderRadius: 14, background: 'rgba(var(--dz-ink-rgb),0.05)' }}><div style={{ fontSize: 12.5, color: T.muted }}>{t}</div><div style={{ fontSize: 22, fontWeight: 660, letterSpacing: '-0.035em', color: col, whiteSpace: 'nowrap', marginTop: 2 }}>{v}</div></div>)}</div>
        {b && !cur.scanning && <div style={{ fontSize: 14.5, lineHeight: 1.45, marginTop: 10 }}>{b.total.toLocaleString('fr-FR')} annonces vues, <b>{ok.length} à regarder</b>.{max.length > 0 && lo !== hi ? ` Ton maximum va de ${money(lo)} à ${money(hi)} selon la voiture.` : ''}</div>}
        <Small>{cur.scanning ? 'Je cherche sur les deux sites, 1 à 3 minutes.' : cur.doneAt ? `Dernière recherche ${ago(cur.doneAt)}.${cur.relance ? ' Je recommence toutes les 30 minutes en journée et je t\'écris dès qu\'une colle.' : ''}` : 'Recherche interrompue : relance-la.'}</Small>
        {cur.notes.length > 0 && <div style={{ marginTop: 8 }}><Warn l={cur.notes} /></div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><Btn disabled={cur.scanning} onClick={() => onEdit(cur)} style={{ flex: 1.6 }}>{cur.client ? 'Modifier ou relancer' : 'Donner son prix'}</Btn><Btn variant="ghost" disabled={cur.scanning} onClick={() => void askOk(`Effacer la recherche ${cur.titre} ?`).then(y => { if (y) onDelete(cur); })} style={{ flex: 1 }}>Effacer</Btn></div>
      </Panel>
      {!cur.scanning && b && (b.conseil || (ok.length < 4 && b.seul.length > 0)) && <Panel title="Pour avoir plus de choix">
        {b.conseil && cur.client && <div style={{ fontSize: 14.5, lineHeight: 1.5 }}>Son prix est serré. À <b>{money(b.conseil)}</b>, tu aurais plusieurs voitures et ton bénéfice.</div>}
        {ok.length < 4 && b.seul.map(x => <div key={x.k} className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5, padding: '7px 0' }}><span>{x.k}</span><span style={{ color: T.muted, whiteSpace: 'nowrap' }}>{x.n} voiture{x.n > 1 ? 's' : ''} en plus</span></div>)}
        {ok.length < 4 && b.seul.length > 0 && <><Small>Si tu enlèves ce critère.</Small><Btn onClick={() => onEdit(cur)} style={{ width: '100%', marginTop: 10 }}>Changer ses critères</Btn></>}</Panel>}
      {ok.length > 0 && <List title={`Pour ce client (${ok.length})`}>{(all ? ok : ok.slice(0, 8)).map(row)}</List>}
      {ok.length > 8 && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : `Voir les ${ok.length}`}</Btn>}
      {presque.length > 0 && <List title={`Presque ça, une seule différence (${presque.length})`}>{(all ? presque : presque.slice(0, 4)).map(row)}</List>}
      {!ok.length && !presque.length && rest.length > 0 && <List title="Les plus proches, mais pas assez de bénéfice">{rest.slice(0, 3).map(row)}</List>}
      {!cur.offers.length && cur.doneAt && !cur.scanning && <Panel><div style={{ fontSize: 14.5, lineHeight: 1.45 }}>Aucune annonce avec tous ces critères en ce moment.</div></Panel>}
      {cur.refus.length > 0 && <Small>Ton client a refusé : {cur.refus.map(x => `${x.why.toLowerCase()} (${x.n})`).join(', ')}.</Small>}
    </>}
  </>;
}
