import { ymdBxl } from '../../services/today.ts';
import { askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Segmented, Btn, Sheet, Field, inputStyle, Badge, Empty, money, HeadBtn } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Choice, Pill, LinkBtn, More, IconTile } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// MES BIENS (04/12, Kouider) : à moi ou en association, avec dépenses, recettes, documents et ce que je garde vraiment.
// 26/12 : tout se modifie et s'efface ; changer de propriétaire met d'accord PARC, IMMOBILIER et PARTENAIRES. PRIVÉ : /api/biens. Aucun montant ici.

type OwnerKind = 'partenaire' | 'moi' | 'associe';
interface Owner { kind: OwnerKind; partner?: string; associe?: string; part?: number }
interface Cost { id: string; date: string; eur: number; label: string; cat: string; source: 'bien' | 'caisse' }
interface Doc { id: string; name: string; expiry?: string; note?: string; daysLeft: number | null }
interface Income { id: number; d: string; client: number; mine: number; label: string }
interface Bilan { rentals: number; days: number; revenue: number; margin: number; costs: number; net: number; mine: number; partnerShare: number }
interface Asset { key: string; name: string; type: 'voiture' | 'immo' | 'autre'; owner: Owner; ownerText: string; bilan: Bilan; costs: Cost[]; docs: Doc[]; info: string; photo?: string; place?: string; custom?: boolean; fin?: { achat?: number; valeur?: number; date?: string }; incomes?: Income[] }
interface Ov { year: number; assets: Asset[]; alerts: Array<{ key?: string; asset: string; name: string; expiry: string; daysLeft: number }>; partners?: Array<{ id: string; name: string; pct: number | null }>;
  totals: { mine: number; costs: number; partnerMargin: number; own: number; partners: number; revenue?: number; value?: number; paid?: number }; text?: string }

const TYPE_ICON = { voiture: 'car', immo: 'home', autre: 'key' } as const;
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const left = (n: number | null) => n == null ? '' : n < 0 ? `expiré depuis ${-n} j` : n === 0 ? "expire aujourd'hui" : `dans ${n} j`;
const COST_CATS: Array<[string, string]> = [['assurance', 'Assurance'], ['entretien', 'Entretien'], ['reparation', 'Réparation'], ['papiers', 'Papiers'], ['impots', 'Impôts'], ['charges', 'Charges'], ['achat', 'Achat'], ['autre', 'Autre']];
const catLabel = (c: string) => COST_CATS.find(x => x[0] === c)?.[1] ?? (c ? c[0]!.toUpperCase() + c.slice(1).replace(/_/g, ' ') : 'Autre');
const DOC_SUGG = ['Carte grise', 'Assurance', 'Contrôle technique', 'Vignette', 'Acte de propriété', 'Contrat', 'Facture d\'achat'];
const num = (s?: string) => Number((s ?? '').replace(',', '.').replace(/\s/g, ''));
const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));
type SheetKind = '' | 'owner' | 'cost' | 'income' | 'doc' | 'info' | 'add' | 'edit';
type Tab = 'resume' | 'argent' | 'papiers';

export default function BiensScreen() {
  const [o, setO] = useState<Ov | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'tous' | 'moi' | 'associe'>('tous');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('resume');
  const [sheet, setSheet] = useState<SheetKind>('');
  const [f, setF] = useState<Record<string, string>>({});
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3600); };
  const set = (k: string, v: string) => setF(x => ({ ...x, [k]: v }));

  const load = useCallback(async () => { try { setO(await apiFetch<Ov>('/api/biens')); setErr(''); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  const open = o?.assets.find(a => a.key === openKey) ?? null;

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const r = await apiFetch<Ov>('/api/biens/action', { method: 'POST', body: JSON.stringify(body) });
      setO(r); const t = (r.text ?? '✅ Fait').split('\n')[0]!;
      if (/^(❌|⚠️)/.test(t)) { flash(t); return false; }
      setSheet(''); flash(t.replace(/\s*\[id [^\]]+\]/, '')); return true;
    } catch (e) { flash(errMsg(e)); return false; } finally { setBusy(false); }
  };
  const openSheet = (k: SheetKind, init: Record<string, string> = {}) => { setF(init); setSheet(k); };
  const openAsset = (k: string, t: Tab = 'resume') => { setTab(t); setOpenKey(k); };
  const ask = async (q: string, body: Record<string, unknown>) => { if (await askOk(q, { danger: true, ok: 'Effacer' })) await act(body); };

  // 06/12 : les biens des PARTENAIRES ne sont pas « mes biens » → ici seulement ce qui est à lui ou en association
  const own = (o?.assets ?? []).filter(a => a.owner.kind !== 'partenaire');
  const shown = own.filter(a => filter === 'tous' || a.owner.kind === filter);
  const count = (k: OwnerKind) => own.filter(a => a.owner.kind === k).length;
  const partners = o?.partners ?? [];
  const wide = { width: '100%' } as const;
  const saveBtn = (label: string, ok: boolean, body: () => Record<string, unknown>) => <Btn variant="primary" disabled={busy || !ok} style={wide} onClick={() => void act(body())}>{busy ? 'Enregistrement…' : label}</Btn>;
  const cur = <div style={{ display: 'flex', gap: 6 }}>{(['EUR', 'DZD'] as const).map(c => <Pill key={c} on={(f.currency || 'EUR') === c} onClick={() => set('currency', c)}>{c === 'EUR' ? '€' : 'DA'}</Pill>)}</div>;
  const amount = <Field label="Montant"><div style={{ display: 'flex', gap: 8 }}><input style={{ ...inputStyle, flex: 1 }} inputMode="decimal" autoFocus={!f.id} value={f.eur ?? ''} onChange={e => set('eur', e.target.value)} placeholder="0" />{cur}</div></Field>;
  const ownerFields = <>
    <Choice on={f.owner === 'moi'} onClick={() => set('owner', 'moi')} icon="key" title="À moi" sub="Tout le bénéfice pour toi, moins les dépenses" />
    <Choice on={f.owner === 'associe'} onClick={() => set('owner', 'associe')} icon="users" title="En association" sub="Bénéfice et dépenses partagés selon les parts" />
  </>;
  const assocFields = f.owner === 'associe' && <>
    <Field label="Nom de l'associé"><input style={inputStyle} value={f.associe ?? ''} onChange={e => set('associe', e.target.value)} /></Field>
    <Field label="Ta part (%)" hint={num(f.part) > 0 ? `Lui : ${100 - num(f.part)} %` : undefined}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>{['50', '60', '70', '40'].map(p => <Pill key={p} on={f.part === p} onClick={() => set('part', p)}>{p} %</Pill>)}</div>
      <input style={inputStyle} inputMode="numeric" value={f.part ?? ''} onChange={e => set('part', e.target.value.replace(/\D/g, '').slice(0, 2))} />
    </Field>
  </>;

  return (
    <Screen toast={toast} header={<PageHeader title="Mes biens" compact subtitle="Ce qui est à toi ou en association" right={<HeadBtn icon="＋" label="Ajouter" onClick={() => openSheet('add', { type: 'immo', owner: 'moi', part: '50' })} />} />}>
      {err && !o ? <Empty icon="🔒" title="Indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !o ? <SkeletonCards count={4} height={90} /> : !own.length ? <>
        <Empty icon="🔑" title="Aucun bien à toi pour l'instant" text="Une voiture, un appartement ou un terrain, seul ou en association : je suis ses recettes, ses dépenses, ses papiers et ce qu'il te rapporte vraiment."
          action={<Btn variant="primary" onClick={() => openSheet('add', { type: 'immo', owner: 'moi', part: '50' })}>Ajouter mon premier bien</Btn>} />
        <PartnersLink o={o} />
      </> : <>
        <StatStrip items={[
          { label: `Pour toi en ${o.year}`, value: money(o.totals.mine), sub: 'dépenses retirées', color: o.totals.mine < 0 ? T.bad : T.ok },
          { label: 'Dépenses', value: money(o.totals.costs), sub: `sur ${money(o.totals.revenue ?? 0)} encaissés` },
          ...(o.totals.value ? [{ label: 'Valeur', value: money(o.totals.value), sub: o.totals.paid ? `payé ${money(o.totals.paid)}` : 'ta part' }] : []),
        ]} />

        {o.alerts.length > 0 && <List title="Documents à renouveler">
          {o.alerts.map((a, i) => <Item key={i} icon="file" color={a.daysLeft <= 7 ? T.bad : T.warn} title={a.name} sub={a.asset} right={<Badge color={a.daysLeft <= 7 ? T.bad : T.warn}>{left(a.daysLeft)}</Badge>} onClick={a.key ? () => openAsset(a.key!, 'papiers') : undefined} />)}
        </List>}

        {count('moi') > 0 && count('associe') > 0 && <Segmented gap={14} value={filter} onChange={setFilter} items={[{ id: 'tous', label: 'Tous', count: own.length }, { id: 'moi', label: 'À moi', count: count('moi') }, { id: 'associe', label: 'Associés', count: count('associe') }]} />}

        <List title={`${shown.length} bien${shown.length > 1 ? 's' : ''}`}>
          {shown.map(a => <Item key={a.key} lead={<Thumb a={a} />} chevron onClick={() => openAsset(a.key)} title={a.name}
            sub={<>{a.owner.kind === 'moi' ? 'À toi, 100 %' : `${a.owner.part ?? 50} % avec ${a.owner.associe || 'un associé'}`}{a.docs.some(d => d.daysLeft != null && d.daysLeft <= 30) && <span style={{ color: T.bad }}> · papier à renouveler</span>}</>}
            value={a.bilan.rentals || a.bilan.costs ? money(a.bilan.mine) : '—'} valueSub={a.bilan.rentals ? `${a.bilan.rentals} ${a.type === 'voiture' && !a.custom ? 'loc.' : 'recette' + (a.bilan.rentals > 1 ? 's' : '')}` : undefined} valueColor={a.bilan.mine < 0 ? T.bad : undefined} />)}
        </List>
        <PartnersLink o={o} />
      </>}

      {open && !sheet && (
        <Sheet title={open.name} subtitle={open.owner.kind === 'moi' ? 'À toi, 100 %' : open.owner.kind === 'associe' ? `Ta part ${open.owner.part ?? 50} %, avec ${open.owner.associe || 'un associé'}` : open.ownerText} onClose={() => setOpenKey(null)}
          footer={<>
            <Btn variant="primary" style={{ flex: 1 }} onClick={() => openSheet('cost', { date: ymdBxl(), cat: 'entretien' })}>Dépense</Btn>
            {(open.type !== 'voiture' || open.custom) && <Btn style={{ flex: 1 }} onClick={() => openSheet('income', { date: ymdBxl(), label: open.type === 'immo' ? 'Loyer' : '' })}>Recette</Btn>}
            <More title={open.name} items={[
              { icon: 'edit', label: 'Modifier', sub: 'Nom, prix d\'achat, valeur', onClick: () => openSheet('edit', { new_name: open.name, type: open.type, achat: String(open.fin?.achat ?? ''), valeur: String(open.fin?.valeur ?? ''), achat_date: open.fin?.date ?? '' }) },
              { icon: 'key', label: 'Changer le propriétaire', sub: 'À moi, associé ou partenaire', onClick: () => openSheet('owner', { owner: open.owner.kind, partner: '', associe: open.owner.associe ?? '', part: String(open.owner.part ?? 50), pct: '', owner_price: '' }) },
              { icon: 'file', label: 'Ajouter un document', onClick: () => openSheet('doc', {}) },
              !open.custom && { icon: open.type === 'voiture' ? 'car' : 'home', label: open.type === 'voiture' ? 'Ouvrir dans le PARC' : 'Ouvrir dans IMMOBILIER', sub: 'Prix client, photos, annonce', onClick: () => go(open.type === 'voiture' ? 'fleet' : 'immo') },
              open.custom && { icon: 'trash', label: 'Supprimer ce bien', danger: true, onClick: () => { void (async () => { if (await askOk(`Supprimer « ${open.name} » avec ses documents et ses dépenses ? L'argent noté dans Mon argent ne bouge pas.`, { danger: true, ok: 'Supprimer' }) && await act({ action: 'supprimer', asset: open.key, confirm: true })) setOpenKey(null); })(); } },
            ]} />
          </>}>
          <Segmented<Tab> gap={14} value={tab} onChange={setTab} items={[{ id: 'resume', label: 'Résumé' }, { id: 'argent', label: 'Argent', count: open.costs.length + (open.incomes?.length ?? 0) || undefined }, { id: 'papiers', label: 'Papiers', count: open.docs.length || undefined }]} />

          {tab === 'resume' && <>
            {open.photo && <img src={open.photo} alt="" loading="lazy" style={{ width: '100%', height: 170, objectFit: 'cover', borderRadius: 18, marginBottom: 12, display: 'block' }} />}
            <StatStrip items={[
              { label: `Pour toi en ${o?.year ?? ''}`, value: money(open.bilan.mine), color: open.bilan.mine < 0 ? T.bad : T.ok, sub: open.owner.kind === 'associe' ? `associé : ${money(open.bilan.partnerShare)}` : 'dépenses retirées' },
              { label: 'Encaissé', value: money(open.bilan.revenue), sub: open.bilan.days ? `${open.bilan.days} jour${open.bilan.days > 1 ? 's loués' : ' loué'}` : undefined },
              { label: 'Dépenses', value: money(open.bilan.costs) },
            ]} />
            <Panel title="Valeur" right={<LinkBtn color={T.accent} onClick={() => openSheet('edit', { new_name: open.name, type: open.type, achat: String(open.fin?.achat ?? ''), valeur: String(open.fin?.valeur ?? ''), achat_date: open.fin?.date ?? '' })}>{open.fin?.achat || open.fin?.valeur ? 'Modifier' : 'Ajouter'}</LinkBtn>}>
              {open.fin?.achat || open.fin?.valeur ? <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 9 }}>
                {open.fin.achat != null && <Line k={open.fin.date ? `Acheté le ${dm(open.fin.date)}` : 'Prix d\'achat'} v={money(open.fin.achat)} />}
                {open.fin.valeur != null && <Line k="Valeur aujourd'hui" v={money(open.fin.valeur)} />}
                {open.fin.achat != null && open.fin.valeur != null && <Line k="Différence" v={`${open.fin.valeur >= open.fin.achat ? '+' : ''}${money(open.fin.valeur - open.fin.achat)}`} c={open.fin.valeur >= open.fin.achat ? T.ok : T.bad} />}
                {!!open.fin.achat && open.bilan.net > 0 && <Line k={`Rapporte en ${o?.year}`} v={`${(open.bilan.net / open.fin.achat * 100).toFixed(1).replace('.', ',')} % du prix d'achat`} />}
              </div> : <Muted>Prix d'achat et valeur du jour : je calcule ce que le bien te rapporte vraiment.</Muted>}
            </Panel>
            <Panel title="Notes" right={<LinkBtn color={T.accent} onClick={() => openSheet('info', { text: open.info })}>{open.info ? 'Modifier' : 'Ajouter'}</LinkBtn>}>
              {open.place && <div style={{ fontSize: 14, marginBottom: open.info ? 8 : 0 }}>{open.place}</div>}
              {open.info ? <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5 }}>{open.info}</div> : <Muted>Kilométrage, adresse, garage, où sont les clés…</Muted>}
            </Panel>
          </>}

          {tab === 'argent' && <>
            {(open.incomes?.length ?? 0) > 0 && <List title="Recettes">{open.incomes!.map(e => <Item key={e.id} icon="trend" color={T.ok} title={e.label.replace(`${open.name} · `, '')} sub={dm(e.d)} value={money(e.client)} valueSub={e.mine !== e.client ? `toi ${money(e.mine)}` : undefined} valueColor={T.ok}
              right={<IconBtn i="trash" l="Effacer" onClick={() => { void (async () => { if (!(await askOk('Effacer cette recette ? Elle sort aussi de Mon argent.', { danger: true, ok: 'Effacer' }))) return; try { await apiFetch('/api/mon-argent/undo', { method: 'POST', body: JSON.stringify({ at: e.id, key: `a${e.id}` }) }); flash('Recette effacée'); await load(); } catch (x) { flash(errMsg(x)); } })(); }} />} />)}</List>}
            <List title="Dépenses" right={<LinkBtn color={T.accent} onClick={() => openSheet('cost', { date: ymdBxl(), cat: 'entretien' })}>Ajouter</LinkBtn>}>
              {open.costs.length ? open.costs.map(c => <Item key={c.id} icon="receipt" color={T.warn} title={c.label} sub={`${dm(c.date)} · ${catLabel(c.cat)}`} value={money(c.eur)} chevron
                onClick={() => openSheet('cost', { id: c.id, eur: String(c.eur), currency: 'EUR', label: c.label, cat: c.cat, date: c.date, src: c.source })} />)
                : <div style={{ padding: 16 }}><Muted>Aucune dépense. Assurance, entretien, réparations : elles sont retirées de ton bénéfice.</Muted></div>}
            </List>
            {open.type === 'voiture' && !open.custom && <Muted>Les locations viennent des réservations, et les dépenses sont les mêmes que dans la Caisse.</Muted>}
          </>}

          {tab === 'papiers' && <List title="Documents" right={<LinkBtn color={T.accent} onClick={() => openSheet('doc', {})}>Ajouter</LinkBtn>}>
            {open.docs.length ? open.docs.map(d => <Item key={d.id} icon="file" color={d.daysLeft != null && d.daysLeft <= 30 ? T.bad : T.accent} title={d.name} chevron
              sub={[d.expiry ? `Expire le ${dm(d.expiry)}, ${left(d.daysLeft)}` : 'Sans date', d.note].filter(Boolean).join(' · ')} onClick={() => openSheet('doc', { id: d.id, name: d.name, expiry: d.expiry ?? '', note: d.note ?? '' })} />)
              : <div style={{ padding: 16 }}><Muted>Carte grise, assurance, acte, contrat… Avec la date de fin, je te préviens 30, 7 et 1 jour avant.</Muted></div>}
          </List>}
        </Sheet>
      )}

      {sheet === 'owner' && open && (
        <Sheet title="À qui est ce bien ?" subtitle={open.name} onClose={() => setSheet('')}
          footer={saveBtn('Enregistrer partout', f.owner !== 'partenaire' || !!f.partner || open.custom === true, () => ({ action: 'proprio', asset: open.key, owner: f.owner, partner: f.partner || undefined, associe: f.associe || undefined, part: num(f.part) || 50, ...(f.pct ? { pct: num(f.pct) } : f.owner_price ? { owner_price: num(f.owner_price) } : {}) }))}>
          {ownerFields}
          <Choice on={f.owner === 'partenaire'} onClick={() => set('owner', 'partenaire')} icon="handshake" title="À un partenaire" sub="Il sort de Mes biens et va dans sa fiche partenaire" />
          <div style={{ height: 6 }} />
          {assocFields}
          {f.owner === 'partenaire' && <>
            <Field label="Quel partenaire ?" hint={partners.length ? undefined : 'Aucun partenaire enregistré : ajoute-le d\'abord dans la page Partenaires.'}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{partners.map(p => <Pill key={p.id} on={f.partner === p.id} onClick={() => setF(x => ({ ...x, partner: p.id, pct: p.pct != null ? String(p.pct) : x.pct ?? '' }))}>{p.name}</Pill>)}</div>
            </Field>
            {!open.custom && f.partner && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Ta part (%)"><input style={inputStyle} inputMode="decimal" value={f.pct ?? ''} onChange={e => setF(x => ({ ...x, pct: e.target.value, owner_price: '' }))} placeholder="25" /></Field>
              <Field label="ou il touche"><input style={inputStyle} inputMode="decimal" value={f.owner_price ?? ''} onChange={e => setF(x => ({ ...x, owner_price: e.target.value, pct: '' }))} placeholder="prix fixe" /></Field>
            </div>}
            {!open.custom && f.partner && !f.pct && !f.owner_price && <Muted>Vide : je remets son ancien prix s'il en avait un.</Muted>}
          </>}
        </Sheet>
      )}

      {sheet === 'cost' && open && (
        <Sheet title={f.id ? 'Modifier la dépense' : 'Nouvelle dépense'} subtitle={open.name} onClose={() => setSheet('')}
          footer={<>{f.id && <Btn variant="danger" disabled={busy} onClick={() => void ask(`Effacer « ${f.label} » ?${f.src === 'caisse' ? ' Elle sort aussi de la Caisse.' : ''}`, { action: 'depense_effacer', id: f.id })}>Effacer</Btn>}
            {saveBtn('Enregistrer', num(f.eur) > 0, () => ({ action: f.id ? 'depense_modifier' : 'depense', id: f.id, asset: open.key, eur: num(f.eur), currency: f.currency || 'EUR', label: f.label, cat: f.cat, date: f.date }))}</>}>
          {amount}
          {f.src !== 'caisse' && <Field label="Catégorie"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{COST_CATS.map(([c, l]) => <Pill key={c} on={f.cat === c} onClick={() => set('cat', c)}>{l}</Pill>)}</div></Field>}
          <Field label="Pour quoi ?"><input style={inputStyle} value={f.label ?? ''} onChange={e => set('label', e.target.value)} placeholder="Vidange et filtres" /></Field>
          <Field label="Date"><input style={inputStyle} type="date" value={f.date ?? ''} onChange={e => set('date', e.target.value)} /></Field>
        </Sheet>
      )}

      {sheet === 'income' && open && (
        <Sheet title="Nouvelle recette" subtitle={open.name} onClose={() => setSheet('')} footer={saveBtn('Enregistrer', num(f.eur) > 0, () => ({ action: 'recette', asset: open.key, eur: num(f.eur), currency: f.currency || 'EUR', label: f.label, date: f.date }))}>
          {amount}
          <Field label="Pour quoi ?"><input style={inputStyle} value={f.label ?? ''} onChange={e => set('label', e.target.value)} placeholder="Loyer de janvier" /></Field>
          <Field label="Date"><input style={inputStyle} type="date" value={f.date ?? ''} onChange={e => set('date', e.target.value)} /></Field>
          <Muted>{open.owner.kind === 'associe' ? `Mets le total reçu : je compte seulement tes ${open.owner.part ?? 50} % dans Mon argent.` : 'Ajoutée aussi dans Mon argent, une seule fois.'}</Muted>
        </Sheet>
      )}

      {sheet === 'doc' && open && (() => { const paper = f.id?.startsWith('papier:'); return (
        <Sheet title={f.id ? 'Modifier le document' : 'Nouveau document'} subtitle={open.name} onClose={() => setSheet('')}
          footer={<>{f.id && <Btn variant="danger" disabled={busy} onClick={() => void ask(`Effacer « ${f.name} » ?`, { action: 'document_effacer', id: f.id, asset: open.key })}>Effacer</Btn>}
            {saveBtn('Enregistrer', !!f.name && (!paper || !!f.expiry), () => ({ action: f.id ? 'document_modifier' : 'document', id: f.id, asset: open.key, name: f.name, expiry: f.expiry ?? '', note: f.note ?? '' }))}</>}>
          {!paper && <Field label="Document">
            {!f.id && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>{DOC_SUGG.filter(d => open.type === 'voiture' ? !/acte/i.test(d) : !/grise|technique|vignette/i.test(d)).map(d => <Pill key={d} on={f.name === d} onClick={() => set('name', d)}>{d}</Pill>)}</div>}
            <input aria-label="Autre nom" style={inputStyle} value={f.name ?? ''} onChange={e => set('name', e.target.value)} placeholder="Autre nom" />
          </Field>}
          <Field label={paper ? `${f.name} : valable jusqu'au` : 'Expire le'} hint="Je te préviens 30, 7 et 1 jour avant."><input style={inputStyle} type="date" value={f.expiry ?? ''} onChange={e => set('expiry', e.target.value)} /></Field>
          {!paper && <Field label="Note"><input style={inputStyle} value={f.note ?? ''} onChange={e => set('note', e.target.value)} placeholder="Numéro de contrat, où il est rangé…" /></Field>}
        </Sheet>); })()}

      {sheet === 'info' && open && (
        <Sheet title="Notes" subtitle={open.name} onClose={() => setSheet('')} footer={saveBtn('Enregistrer', true, () => ({ action: 'info', asset: open.key, text: f.text ?? '', replace: true }))}>
          <textarea aria-label="Notes" autoFocus style={{ ...inputStyle, minHeight: 170, lineHeight: 1.5 }} value={f.text ?? ''} onChange={e => set('text', e.target.value)} placeholder="Kilométrage, adresse, garage, où sont les clés…" />
        </Sheet>
      )}

      {sheet === 'edit' && open && (
        <Sheet title="Modifier le bien" subtitle={open.custom ? undefined : `Le nom change aussi dans ${open.type === 'voiture' ? 'le PARC' : 'IMMOBILIER'} et sur le site`} onClose={() => setSheet('')}
          footer={saveBtn('Enregistrer partout', !!f.new_name?.trim(), () => ({ action: 'modifier', asset: open.key, new_name: f.new_name, type: f.type, achat: f.achat ? num(f.achat) : '', valeur: f.valeur ? num(f.valeur) : '', achat_date: f.achat_date ?? '' }))}>
          <Field label="Nom"><input style={inputStyle} value={f.new_name ?? ''} onChange={e => set('new_name', e.target.value)} /></Field>
          {open.custom && <TypePick f={f} set={set} />}
          <FinFields f={f} set={set} />
        </Sheet>
      )}

      {sheet === 'add' && (
        <Sheet title="Nouveau bien" subtitle="Pas encore dans le PARC ni dans IMMOBILIER" onClose={() => setSheet('')}
          footer={saveBtn('Ajouter', !!f.name?.trim(), () => ({ action: 'ajouter', name: f.name, type: f.type, owner: f.owner, associe: f.associe || undefined, part: num(f.part) || 50, info: f.info || undefined, ...(f.achat ? { achat: num(f.achat) } : {}), ...(f.valeur ? { valeur: num(f.valeur) } : {}), ...(f.achat_date ? { achat_date: f.achat_date } : {}) }))}>
          <Field label="Nom"><input style={inputStyle} autoFocus value={f.name ?? ''} onChange={e => set('name', e.target.value)} placeholder="F3 Oran, terrain, Golf 8…" /></Field>
          <TypePick f={f} set={set} />
          {ownerFields}<div style={{ height: 6 }} />{assocFields}
          <FinFields f={f} set={set} />
          <Field label="Notes"><input style={inputStyle} value={f.info ?? ''} onChange={e => set('info', e.target.value)} placeholder="Adresse, année…" /></Field>
          <Muted>Une voiture déjà au PARC est à toi ? Ouvre sa fiche dans PARC et choisis « À moi » : elle arrive ici toute seule.</Muted>
        </Sheet>
      )}
    </Screen>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5 }}>{children}</div>;
const Line = ({ k, v, c }: { k: string; v: ReactNode; c?: string }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14 }}><span style={{ color: T.muted }}>{k}</span><span className="dz-num" style={{ fontWeight: 600, color: c }}>{v}</span></div>;
const IconBtn = ({ i, l, onClick }: { i: string; l: string; onClick: () => void }) => <button aria-label={l} onClick={e => { e.stopPropagation(); onClick(); }} style={{ width: 40, height: 40, marginRight: -8, border: 'none', background: 'none', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={i} size={16} /></button>;
const Thumb = ({ a }: { a: Asset }) => a.photo ? <img src={a.photo} alt="" loading="lazy" style={{ width: 52, height: 44, borderRadius: 12, objectFit: 'cover', flexShrink: 0, background: tone(T.text, 0.06) }} /> : <IconTile i={TYPE_ICON[a.type]} color={a.owner.kind === 'associe' ? T.violet : T.accent} size={44} />;
function TypePick({ f, set }: { f: Record<string, string>; set: (k: string, v: string) => void }) {
  return <Field label="Type"><div style={{ display: 'flex', gap: 6 }}>{([['immo', 'Immobilier'], ['voiture', 'Voiture'], ['autre', 'Autre']] as const).map(([t, l]) => <Pill key={t} on={f.type === t} onClick={() => set('type', t)}>{l}</Pill>)}</div></Field>;
}
function FinFields({ f, set }: { f: Record<string, string>; set: (k: string, v: string) => void }) {
  return <>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <Field label="Prix d'achat (€)"><input style={inputStyle} inputMode="decimal" value={f.achat ?? ''} onChange={e => set('achat', e.target.value)} /></Field>
      <Field label="Valeur aujourd'hui (€)"><input style={inputStyle} inputMode="decimal" value={f.valeur ?? ''} onChange={e => set('valeur', e.target.value)} /></Field>
    </div>
    <Field label="Acheté le"><input style={inputStyle} type="date" value={f.achat_date ?? ''} onChange={e => set('achat_date', e.target.value)} /></Field>
  </>;
}
function PartnersLink({ o }: { o: Ov }) {
  return o.totals.partners ? <List><Item icon="handshake" color={T.muted} title={`${o.totals.partners} chez tes partenaires`} sub={`Ta marge en ${o.year} : ${money(o.totals.partnerMargin)}`} chevron onClick={() => go('partners')} /></List> : null;
}
