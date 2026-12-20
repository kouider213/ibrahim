import { ymdBxl } from '../../services/today.ts';
import { askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Badge, Empty, money, HeadBtn } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Choice, Pill, LinkBtn } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// MES BIENS (04/12, Kouider) : à qui est chaque voiture / bien (partenaire qui loue aussi de son côté, à moi, en association),
// dépenses, documents, infos et ce que je garde vraiment. PRIVÉ : /api/biens (compte Kouider). Aucun montant dans ce code.

type OwnerKind = 'partenaire' | 'moi' | 'associe';
interface Owner { kind: OwnerKind; partner?: string; associe?: string; part?: number }
interface Cost { id: string; date: string; eur: number; label: string; cat: string; source: 'bien' | 'caisse' }
interface Doc { id: string; name: string; expiry?: string; note?: string; daysLeft: number | null }
interface Bilan { rentals: number; days: number; revenue: number; margin: number; costs: number; net: number; mine: number; partnerShare: number }
interface Asset { key: string; name: string; type: 'voiture' | 'immo' | 'autre'; owner: Owner; ownerText: string; bilan: Bilan; costs: Cost[]; docs: Doc[]; info: string }
interface Ov { year: number; assets: Asset[]; alerts: Array<{ asset: string; name: string; expiry: string; daysLeft: number }>; totals: { mine: number; costs: number; partnerMargin: number; own: number; partners: number }; text?: string }

const OWN_COL: Record<OwnerKind, string> = { partenaire: T.muted, moi: T.ok, associe: T.violet };
const OWN_LABEL: Record<OwnerKind, string> = { partenaire: 'Partenaire', moi: 'À moi', associe: 'Associé' };
const TYPE_ICON = { voiture: 'car', immo: 'home', autre: 'key' } as const;
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const left = (n: number | null) => n == null ? '' : n < 0 ? `expiré depuis ${-n} j` : n === 0 ? "expire aujourd'hui" : `dans ${n} j`;
const today = () => ymdBxl();
const COST_CATS = ['assurance', 'entretien', 'reparation', 'papiers', 'impots', 'charges', 'achat', 'autre'];
const DOC_SUGG = ['Carte grise', 'Assurance', 'Contrôle technique', 'Vignette', 'Acte de propriété', 'Contrat', 'Facture d\'achat'];

export default function BiensScreen() {
  const [o, setO] = useState<Ov | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'tous' | OwnerKind>('tous');
  const [open, setOpen] = useState<Asset | null>(null);
  const [sheet, setSheet] = useState<'' | 'owner' | 'cost' | 'doc' | 'info' | 'add'>('');
  const [f, setF] = useState<Record<string, string>>({});
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2600); };
  const set = (k: string, v: string) => setF(x => ({ ...x, [k]: v }));

  const load = useCallback(async () => { try { setO(await apiFetch<Ov>('/api/biens')); setErr(''); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { void load(); }, [load]);
  // garde la fiche ouverte à jour après une action
  useEffect(() => { if (open && o) setOpen(o.assets.find(a => a.key === open.key) ?? null); }, [o]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try { const r = await apiFetch<Ov>('/api/biens/action', { method: 'POST', body: JSON.stringify(body) }); setO(r); setSheet(''); flash((r.text ?? '✅ Fait').split('\n')[0]!.slice(0, 120)); }
    catch (e) { flash(errMsg(e)); }
    finally { setBusy(false); }
  };
  const openSheet = (k: typeof sheet, init: Record<string, string> = {}) => { setF(init); setSheet(k); };

  // 06/12 : les biens des PARTENAIRES ne sont pas « mes biens » → ici seulement ce qui est à lui ou en association
  const ownAssets = (o?.assets ?? []).filter(a => a.owner.kind !== 'partenaire');
  const assets = ownAssets.filter(a => filter === 'tous' || a.owner.kind === filter);
  const count = (k: OwnerKind) => (o?.assets ?? []).filter(a => a.owner.kind === k).length;

  return (
    <Screen toast={toast} header={<PageHeader eyebrow="Privé · toi seul" title="Mes biens" compact
      subtitle={o ? (o.totals.own ? `${o.totals.own} bien${o.totals.own > 1 ? 's' : ''} à toi ou en association` : 'Ce qui est vraiment à toi') : 'Voitures, immobilier, associés'}
      right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />} />}>
      {err ? <Empty icon="🔒" title="Indisponible" text={err} /> : !o ? <SkeletonCards count={4} height={90} /> : <>

        <StatStrip items={[
          { label: `Pour toi ${o.year}`, value: money(o.totals.mine), sub: 'net de tout', color: T.ok },
          { label: 'Dépenses', value: money(o.totals.costs), sub: 'tes biens', color: o.totals.costs ? T.warn : undefined },
        ]} />

        {o.alerts.length > 0 && <Panel title="Documents à renouveler" style={{ borderColor: tone(T.bad, 0.35) }}>
          {o.alerts.map((a, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>
              <Icon name="file" size={16} color={a.daysLeft <= 7 ? T.bad : T.warn} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 14 }}><b style={{ fontWeight: 600 }}>{a.asset}</b> · {a.name}</span>
              <Badge color={a.daysLeft <= 7 ? T.bad : T.warn}>{left(a.daysLeft)}</Badge>
            </div>))}
        </Panel>}

        <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, margin: '0 2px 12px' }}>
          Ici : seulement ce qui est à toi (100 %) ou en association. Les {o.totals.partners} voitures/biens de tes partenaires sont dans la page Partenaires (ta marge {money(o.totals.partnerMargin)} en {o.year}).
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          <Pill on={filter === 'tous'} onClick={() => setFilter('tous')}>Tous · {ownAssets.length}</Pill>
          {(['moi', 'associe'] as OwnerKind[]).map(k => <Pill key={k} on={filter === k} onClick={() => setFilter(k)}>{OWN_LABEL[k]} · {count(k)}</Pill>)}
        </div>

        <List title="Biens" right={<LinkBtn color={T.accent} onClick={() => openSheet('add', { type: 'immo', owner: 'moi', part: '50' })}><Icon name="plus" size={13} stroke={2.4} /> Ajouter</LinkBtn>}>
          {assets.length ? assets.map(a => {
            const warn = a.docs.some(d => d.daysLeft != null && d.daysLeft <= 30);
            return <Item key={a.key} icon={TYPE_ICON[a.type]} color={OWN_COL[a.owner.kind] === T.muted ? T.accent : OWN_COL[a.owner.kind]} chevron onClick={() => setOpen(a)}
              title={<>{a.name}{warn ? <span style={{ color: T.bad }}> •</span> : null}</>}
              sub={a.owner.kind === 'partenaire' ? `Partenaire${a.owner.partner ? ` · ${a.owner.partner}` : ''}` : a.owner.kind === 'moi' ? 'À toi · 100 %' : `Associé ${a.owner.associe ?? ''} · ta part ${a.owner.part ?? 50} %`}
              value={a.bilan.rentals || a.bilan.costs ? money(a.bilan.mine) : '—'} valueSub={a.bilan.rentals ? `${a.bilan.rentals} loc. · ${a.bilan.days} j` : undefined}
              valueColor={a.bilan.mine < 0 ? T.bad : undefined} />;
          }) : <div style={{ padding: 14, fontSize: 13.5, color: T.muted, lineHeight: 1.5 }}>{ownAssets.length ? 'Aucun bien dans ce filtre.' : "Aucun bien à toi pour l'instant. Le jour où tu achètes une voiture, un appartement ou un terrain (seul ou en association), ajoute-le ici : je suivrai ton bénéfice, tes dépenses et tes papiers."}</div>}
        </List>
      </>}

      {/* Fiche d'un bien */}
      {open && !sheet && (
        <Sheet title={open.name} subtitle={open.ownerText} onClose={() => setOpen(null)}>
          <StatStrip items={[
            { label: `Encaissé ${o?.year ?? ''}`, value: money(open.bilan.revenue), sub: `${open.bilan.rentals} loc. · ${open.bilan.days} j` },
            { label: open.owner.kind === 'partenaire' ? 'Ta marge' : 'Dépenses', value: money(open.owner.kind === 'partenaire' ? open.bilan.margin : open.bilan.costs) },
            { label: 'Pour toi', value: money(open.bilan.mine), color: open.bilan.mine < 0 ? T.bad : T.ok, sub: open.owner.kind === 'associe' ? `${open.owner.associe ?? 'associé'} : ${money(open.bilan.partnerShare)}` : undefined },
          ]} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8, margin: '4px 0 16px' }}>
            <Btn variant="primary" onClick={() => openSheet('cost', { date: today(), cat: 'entretien' })}>💸 Dépense</Btn>
            <Btn variant="ghost" onClick={() => openSheet('doc', {})}>📄 Document</Btn>
            <Btn variant="ghost" onClick={() => openSheet('owner', { owner: open.owner.kind, partner: open.owner.partner ?? '', associe: open.owner.associe ?? '', part: String(open.owner.part ?? 50) })}>🔑 Propriétaire</Btn>
            <Btn variant="ghost" onClick={() => openSheet('info', {})}>📝 Info</Btn>
          </div>

          <List title="Documents">
            {open.docs.length ? open.docs.map(d => <Item key={d.id} icon="file" color={d.daysLeft != null && d.daysLeft <= 30 ? T.bad : T.accent} title={d.name}
              sub={d.expiry ? `Expire le ${dm(d.expiry)} · ${left(d.daysLeft)}` : d.note || 'sans date'}
              right={d.id.startsWith('papier:') ? undefined : <DelBtn onClick={async () => { if ((await askOk(`Effacer « ${d.name} » ?`))) void act({ action: 'document_effacer', id: d.id }); }} />} />)
              : <div style={{ padding: 14, fontSize: 13, color: T.muted }}>Carte grise, assurance, contrat… avec la date d'expiration : je te préviens avant.</div>}
          </List>

          <List title="Dépenses">
            {open.costs.length ? open.costs.map(c => <Item key={c.id} icon="receipt" color={T.warn} title={c.label} sub={`${dm(c.date)} · ${c.cat}${c.source === 'caisse' ? ' · caisse' : ''}`} value={money(c.eur)}
              right={c.source === 'bien' ? <DelBtn onClick={async () => { if ((await askOk(`Effacer « ${c.label} » ?`))) void act({ action: 'depense_effacer', id: c.id }); }} /> : undefined} />)
              : <div style={{ padding: 14, fontSize: 13, color: T.muted }}>{open.owner.kind === 'partenaire' ? 'Voiture d\'un partenaire : ses frais sont pour lui. Note une dépense seulement si c\'est toi qui l\'as payée.' : 'Assurance, entretien, réparations… elles sont retirées de ton bénéfice.'}</div>}
          </List>

          {open.info && <Panel title="Infos"><div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5 }}>{open.info}</div></Panel>}
        </Sheet>
      )}

      {sheet === 'owner' && open && (
        <Sheet title="🔑 À qui est ce bien ?" subtitle={open.name} onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} style={{ width: '100%' }} onClick={() => void act({ action: 'proprio', asset: open.key, owner: f.owner, partner: f.partner || undefined, associe: f.associe || undefined, part: Number(f.part) || 50 })}>Enregistrer</Btn>}>
          <Choice on={f.owner === 'partenaire'} onClick={() => set('owner', 'partenaire')} icon="handshake" title="Un partenaire" sub="Il loue aussi de son côté · tu gardes la marge" />
          <Choice on={f.owner === 'moi'} onClick={() => set('owner', 'moi')} icon="key" title="À moi" sub="Tout le bénéfice pour toi, moins les dépenses" />
          <Choice on={f.owner === 'associe'} onClick={() => set('owner', 'associe')} icon="users" title="En association" sub="Bénéfice − dépenses, partagé" />
          {f.owner === 'partenaire' && <Field label="Nom du partenaire"><input style={inputStyle} value={f.partner ?? ''} onChange={e => set('partner', e.target.value)} placeholder="ex. Houari Douba" /></Field>}
          {f.owner === 'associe' && <>
            <Field label="Nom de l'associé"><input style={inputStyle} value={f.associe ?? ''} onChange={e => set('associe', e.target.value)} /></Field>
            <Field label="Ta part (%)" hint={`Lui : ${100 - (Number(f.part) || 50)} %`}>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>{['50', '60', '70', '40'].map(p => <Pill key={p} on={f.part === p} onClick={() => set('part', p)}>{p} %</Pill>)}</div>
              <input style={inputStyle} inputMode="numeric" value={f.part ?? ''} onChange={e => set('part', e.target.value.replace(/\D/g, ''))} />
            </Field>
          </>}
          {open.type === 'voiture' && f.owner !== 'partenaire' && open.owner.kind === 'partenaire' && <div style={{ fontSize: 12.5, color: T.warn, lineHeight: 1.45 }}>Le prix propriétaire de cette voiture passera à 0 : tes prochaines locations compteront tout le prix client.</div>}
        </Sheet>
      )}

      {sheet === 'cost' && open && (
        <Sheet title="💸 Nouvelle dépense" subtitle={open.name} onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !(Number(f.eur) > 0)} style={{ width: '100%' }} onClick={() => void act({ action: 'depense', asset: open.key, eur: Number(f.eur), currency: f.currency || 'EUR', label: f.label, cat: f.cat, date: f.date })}>Enregistrer</Btn>}>
          <Field label="Montant">
            <div style={{ display: 'flex', gap: 8 }}>
              <input style={{ ...inputStyle, flex: 1 }} inputMode="decimal" autoFocus value={f.eur ?? ''} onChange={e => set('eur', e.target.value.replace(',', '.'))} placeholder="0" />
              {open.type === 'voiture' && <div style={{ display: 'flex', gap: 6 }}>{['EUR', 'DZD'].map(c => <Pill key={c} on={(f.currency || 'EUR') === c} onClick={() => set('currency', c)}>{c === 'EUR' ? '€' : 'DA'}</Pill>)}</div>}
            </div>
          </Field>
          <Field label="Catégorie"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{COST_CATS.map(c => <Pill key={c} on={f.cat === c} onClick={() => set('cat', c)}>{c}</Pill>)}</div></Field>
          <Field label="Libellé"><input style={inputStyle} value={f.label ?? ''} onChange={e => set('label', e.target.value)} placeholder="ex. vidange + filtres" /></Field>
          <Field label="Date"><input style={inputStyle} type="date" value={f.date ?? ''} onChange={e => set('date', e.target.value)} /></Field>
          <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>Astuce : envoie la photo du ticket à Dzaryx sur Telegram, il note la dépense tout seul.</div>
        </Sheet>
      )}

      {sheet === 'doc' && open && (
        <Sheet title="📄 Nouveau document" subtitle={open.name} onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !f.name} style={{ width: '100%' }} onClick={() => void act({ action: 'document', asset: open.key, name: f.name, expiry: f.expiry || undefined, note: f.note || undefined })}>Enregistrer</Btn>}>
          <Field label="Document">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>{DOC_SUGG.filter(d => open.type === 'voiture' ? !/acte/i.test(d) : !/grise|technique|vignette/i.test(d)).map(d => <Pill key={d} on={f.name === d} onClick={() => set('name', d)}>{d}</Pill>)}</div>
            <input style={inputStyle} value={f.name ?? ''} onChange={e => set('name', e.target.value)} placeholder="ou écris le nom" />
          </Field>
          <Field label="Expire le" hint="Je te préviens 30 j, 7 j et 1 j avant"><input style={inputStyle} type="date" value={f.expiry ?? ''} onChange={e => set('expiry', e.target.value)} /></Field>
          <Field label="Note"><input style={inputStyle} value={f.note ?? ''} onChange={e => set('note', e.target.value)} placeholder="n° de contrat, où il est rangé…" /></Field>
        </Sheet>
      )}

      {sheet === 'info' && open && (
        <Sheet title="📝 Ajouter une info" subtitle={open.name} onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !f.text} style={{ width: '100%' }} onClick={() => void act({ action: 'info', asset: open.key, text: f.text })}>Enregistrer</Btn>}>
          <Field label="Info"><textarea style={{ ...inputStyle, minHeight: 110 }} value={f.text ?? ''} onChange={e => set('text', e.target.value)} placeholder="kilométrage, adresse, code alarme, garage…" /></Field>
        </Sheet>
      )}

      {sheet === 'add' && (
        <Sheet title="Nouveau bien" subtitle="Une voiture ou un bien qui n'est pas encore dans le parc ou l'immobilier" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !f.name} style={{ width: '100%' }} onClick={() => void act({ action: 'ajouter', name: f.name, type: f.type, owner: f.owner, associe: f.associe || undefined, part: Number(f.part) || 50, info: f.info || undefined })}>Ajouter</Btn>}>
          <Field label="Nom"><input style={inputStyle} autoFocus value={f.name ?? ''} onChange={e => set('name', e.target.value)} placeholder="ex. F3 Oran, Golf 8…" /></Field>
          <Field label="Type"><div style={{ display: 'flex', gap: 6 }}>{(['immo', 'voiture', 'autre'] as const).map(t => <Pill key={t} on={f.type === t} onClick={() => set('type', t)}>{t === 'immo' ? 'Immobilier' : t === 'voiture' ? 'Voiture' : 'Autre'}</Pill>)}</div></Field>
          <Field label="Propriétaire"><div style={{ display: 'flex', gap: 6 }}>{(['moi', 'associe', 'partenaire'] as OwnerKind[]).map(k => <Pill key={k} on={f.owner === k} onClick={() => set('owner', k)}>{OWN_LABEL[k]}</Pill>)}</div></Field>
          {f.owner === 'associe' && <>
            <Field label="Associé"><input style={inputStyle} value={f.associe ?? ''} onChange={e => set('associe', e.target.value)} /></Field>
            <Field label="Ta part (%)"><input style={inputStyle} inputMode="numeric" value={f.part ?? ''} onChange={e => set('part', e.target.value.replace(/\D/g, ''))} /></Field>
          </>}
          <Field label="Infos (facultatif)"><input style={inputStyle} value={f.info ?? ''} onChange={e => set('info', e.target.value)} placeholder="adresse, année, prix d'achat…" /></Field>
        </Sheet>
      )}
    </Screen>
  );
}

function DelBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={e => { e.stopPropagation(); onClick(); }} aria-label="Effacer"
    style={{ width: 30, height: 30, borderRadius: 9, border: 'none', background: 'rgba(var(--dz-ink-rgb),0.06)', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="trash" size={14} /></button>;
}
