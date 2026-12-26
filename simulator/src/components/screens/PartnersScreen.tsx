import { errMsg } from '../../services/errors.ts';
import { askOk, askChoice } from '../ui/Dialog.tsx';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiFetch, getAssoc } from '../../services/api.ts';
import { SkeletonCards, SearchPill } from '../ui/Premium.tsx';
import { T, tone, PageHeader, Screen, Segmented, Sheet, Btn, Badge, Empty, HeadBtn, Avatar, waLink } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Pill, LinkBtn, QuickActions, More, IconTile } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { firstLoad, useLive } from '../ui/live.ts';
import { PartnerSheet, OfferSheet, SellSheet, TYPES, STATUS_COL, tInfo, cash, townOf, offerMode, condOf, type Partner, type Offer, type OfferType } from './PartnerForms.tsx';

// PARTENAIRES : ceux avec qui Kouider travaille et tout ce qu'ils proposent (véhicules, immobilier, services, activités).
// 26/12 : page refaite (fiche à onglets, offres en lignes, une action principale). Les prix viennent toujours du PARC / d'IMMOBILIER.

type Debt = { partner: string; id: string; EUR: number; DZD: number; sales: number };
type Tab = 'offres' | 'ventes' | 'infos';
const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const gainOf = (o: Offer) => (o.client_price != null && o.owner_price != null ? o.client_price - o.owner_price : null);
const Face = ({ p, size = 48 }: { p: Partner; size?: number }) => p.photo ? <img src={p.photo} alt="" loading="lazy" style={{ width: size, height: size, borderRadius: size * 0.34, objectFit: 'cover', flexShrink: 0 }} /> : <Avatar name={p.name} size={size} />;

export default function PartnersScreen({ actor = 'kouider' }: { actor?: string }) {
  const isKarim = actor === 'karim';
  const hideShare = isKarim || !getAssoc().active;   // associé inactif → rien sur le partage
  const [list, setList] = useState<Partner[] | null>(null);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  // 19/12 : ouvert depuis une ville (page AGENCES) → directement sur la fiche du partenaire
  const [openId, setOpenId] = useState<string | null>(() => { const id = sessionStorage.getItem('dz:partner'); sessionStorage.removeItem('dz:partner'); return id; });
  const [town, setTown] = useState('');
  const [tab, setTab] = useState<Tab>('offres');
  const [filter, setFilter] = useState<OfferType | 'all'>('all');
  const [oq, setOq] = useState('');
  const [toast, setToast] = useState('');
  const [offerId, setOfferId] = useState<string | null>(null);
  const [form, setForm] = useState<'' | 'partner' | 'new' | 'offer' | 'newOffer' | 'sell'>('');
  const [zoom, setZoom] = useState<string | null>(null);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const load = useCallback(async () => {
    try { setList((await apiFetch<{ partners: Partner[] }>('/api/partners')).partners); setErr(''); } catch (e) { setErr(errMsg(e)); }
    if (!isKarim) apiFetch<{ debts: Debt[] }>('/api/partners/debts').then(r => setDebts(r.debts)).catch(() => {});
  }, [isKarim]);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const p = list?.find(x => x.id === openId) ?? null, offer = p?.offers.find(o => o.id === offerId) ?? null;
  const towns = useMemo(() => [...new Set((list ?? []).map(townOf))].sort(), [list]);
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return (list ?? []).filter(x => (!town || townOf(x) === town) && (!n || [x.name, x.nickname, x.role, x.city, ...x.offers.map(o => o.title)].some(v => v?.toLowerCase().includes(n)))); }, [list, q, town]);
  const openPartner = (id: string, t: Tab = 'offres') => { setTab(t); setFilter('all'); setOq(''); setOpenId(id); };
  const act = async (f: () => Promise<unknown>, done: string) => { try { const r = await f() as { note?: string } | undefined; say(r?.note ?? done); await load(); return true; } catch (e) { say(errMsg(e)); return false; } };

  const removePartner = async (x: Partner) => {
    if (!(await askOk(`Retirer ${x.name} de tes partenaires ?\n\nSes voitures et ses biens restent sur le site, sans partenaire.${x.stats.bilan?.sales ? ` Ses ${x.stats.bilan.sales} ventes notées et ce que tu lui dois disparaissent de cette page.` : ''}`, { danger: true, ok: 'Retirer' }))) return;
    if (await act(() => apiFetch(`/api/partners/${x.id}`, { method: 'DELETE' }), `${x.name} retiré`)) setOpenId(null);
  };
  const removeOffer = async (o: Offer) => {
    const linked = o.car_id || o.property_id;
    const all = linked ? await askChoice(`Retirer « ${o.title} » de chez ${p!.name} : la supprimer aussi du ${o.car_id ? 'PARC' : 'catalogue IMMOBILIER'} et du site ?`, { ok: 'Supprimer partout', no: 'Seulement d\'ici' }) : false;
    if (all === null || (!linked && !(await askOk(`Retirer « ${o.title} » ?`, { danger: true, ok: 'Retirer' })))) return;
    if (await act(() => apiFetch(`/api/partners/${p!.id}/offers/${o.id}${all ? '?remove_linked=1' : ''}`, { method: 'DELETE' }), 'Offre retirée')) setOfferId(null);
  };
  const paid = async (sale?: string) => { if (await askOk(sale ? 'Cette vente est payée au partenaire ?' : `Tu as tout payé à ${p!.name} ?`, { ok: 'Oui, payé' })) await act(() => apiFetch(`/api/partners/${p!.id}/paid`, { method: 'POST', body: JSON.stringify(sale ? { sale } : {}) }), 'Noté comme payé'); };

  const sheets = <>
    {form === 'new' && <PartnerSheet city={town} actor={actor} onClose={() => setForm('')} onSaved={id => { setForm(''); say('Partenaire ajouté'); void load().then(() => openPartner(id)); }} />}
    {p && form === 'partner' && <PartnerSheet partner={p} actor={actor} onClose={() => setForm('')} onSaved={() => { setForm(''); say('Enregistré partout'); void load(); }} />}
    {p && form === 'newOffer' && <OfferSheet p={p} onClose={() => setForm('')} onSaved={() => { setForm(''); say('Offre ajoutée'); void load(); }} />}
    {p && offer && form === 'offer' && <OfferSheet p={p} offer={offer} onClose={() => setForm('')} onSaved={() => { setForm(''); say('Enregistré partout'); void load(); }} />}
    {p && offer && form === 'sell' && <SellSheet p={p} o={offer} onClose={() => setForm('')} onSaved={t => { setForm(''); setOfferId(null); setTab('ventes'); say(t); void load(); }} />}
    {zoom && <div onClick={() => setZoom(null)} role="dialog" aria-label="Photo" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><img src={zoom} alt="" style={{ maxWidth: '100%', maxHeight: '100%' }} /></div>}
  </>;

  // ── Fiche d'un partenaire ──
  if (p) {
    const phone = p.whatsapp || p.phone, sales = p.offers.flatMap(o => (o.sales ?? []).map(s => ({ ...s, o }))).sort((a, b) => b.d.localeCompare(a.d));
    const b = p.stats.bilan, owed = Object.entries(b?.byCur ?? {}).filter(([, v]) => v.owed > 0);
    const n = oq.trim().toLowerCase(), offers = p.offers.filter(o => (filter === 'all' || o.type === filter) && (!n || o.title.toLowerCase().includes(n)));
    const types = TYPES.filter(t => p.stats.byType[t.id]);
    const infos: Array<[string, string, string | undefined]> = [
      ['phone', 'Téléphone', p.phone], ['whatsapp', 'WhatsApp', p.whatsapp], ['mail', 'Email', p.email], ['pin', 'Adresse', [p.address, p.city].filter(Boolean).join(', ')], ['calendar', 'Partenaire depuis', p.since],
      ['tag', 'Ma part', p.commission_pct != null ? `${p.commission_pct} % du prix client` : undefined], ['wallet', 'Comment il est payé', p.payment_terms], ['lock', 'Caution', p.deposit], ['file', 'Contrat', p.contract],
    ];
    return (
      <Screen toast={toast} header={<div style={{ padding: '0 20px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <LinkBtn color={T.muted} onClick={() => setOpenId(null)}><Icon name="chevronLeft" size={16} /> Partenaires</LinkBtn>
          {!isKarim && <More title={p.name} items={[{ icon: 'edit', label: 'Modifier la fiche', onClick: () => setForm('partner') }, { icon: 'trash', label: 'Retirer ce partenaire', danger: true, onClick: () => void removePartner(p) }]} />}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span onClick={() => p.photo && setZoom(p.photo)}><Face p={p} size={64} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: T.display, fontSize: 25, fontWeight: 660, letterSpacing: '-0.035em', lineHeight: 1.1 }}>{p.name}</div>
            <div style={{ fontSize: 13.5, color: T.muted, marginTop: 5 }}>{[p.role, townOf(p)].filter(Boolean).join(' · ')}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}><Badge color={STATUS_COL[p.status] ?? T.muted}>{p.status[0]!.toUpperCase() + p.status.slice(1)}</Badge>{p.rating ? <Badge color={T.warn}>{p.rating}/5</Badge> : null}{!hideShare && (p.share_karim || p.show_karim) && <Badge color={T.violet}>{p.share_karim ? `50/50 avec ${getAssoc().name}` : `Visible par ${getAssoc().name}`}</Badge>}</div>
          </div>
        </div>
      </div>}>
        <QuickActions items={[
          ...(p.phone || p.whatsapp ? [{ icon: 'phone', label: 'Appeler', onClick: () => { window.location.href = `tel:${p.phone || p.whatsapp}`; } }, { icon: 'whatsapp', label: 'WhatsApp', onClick: () => { window.open(waLink(phone)!, '_blank'); } }] : []),
          { icon: 'edit', label: 'Modifier', onClick: () => setForm('partner') }, { icon: 'plus', label: 'Offre', primary: true, onClick: () => setForm('newOffer') },
        ]} />
        {!isKarim && owed.length > 0 && <Panel style={{ borderColor: tone(T.bad, 0.35) }}><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><div style={{ flex: 1 }}><div style={{ fontSize: 13, color: T.muted }}>À lui donner</div><div className="dz-num" style={{ fontSize: 21, fontWeight: 650, color: T.bad, marginTop: 2 }}>{owed.map(([c, v]) => cash(v.owed, c)).join(' + ')}</div></div><Btn variant="primary" onClick={() => void paid()}>J'ai payé</Btn></div></Panel>}
        <Segmented<Tab> gap={14} value={tab} onChange={setTab} items={[{ id: 'offres', label: 'Offres', count: p.offers.length || undefined }, ...(isKarim ? [] : [{ id: 'ventes' as const, label: 'Ventes', count: sales.length || undefined }]), { id: 'infos', label: 'Infos' }]} />

        {tab === 'offres' && <>
          {p.offers.length > 0 && <StatStrip items={[{ label: 'Marge moyenne', value: p.stats.avgMarginPct != null ? `${p.stats.avgMarginPct} %` : '—', color: T.ok }, { label: 'Dans le PARC', value: p.offers.filter(o => o.car_id).length }, { label: 'Disponibles', value: p.offers.filter(o => o.available).length, sub: `sur ${p.offers.length}` }]} />}
          {p.offers.length > 8 && <div style={{ marginBottom: 12 }}><SearchPill value={oq} onChange={setOq} placeholder="Chercher une offre" /></div>}
          {types.length > 1 && <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', marginBottom: 12 }}><Pill on={filter === 'all'} onClick={() => setFilter('all')}>Tout</Pill>{types.map(t => <Pill key={t.id} on={filter === t.id} onClick={() => setFilter(t.id)}>{t.label} {p.stats.byType[t.id]}</Pill>)}</div>}
          {offers.length ? <List>{offers.map(o => { const g = gainOf(o); return <Item key={o.id} chevron onClick={() => setOfferId(o.id)}
            lead={o.photos[0] ? <img src={o.photos[0]} alt="" loading="lazy" style={{ width: 60, height: 46, borderRadius: 12, objectFit: 'cover', flexShrink: 0, opacity: o.available ? 1 : 0.5 }} /> : <IconTile i={tInfo(o.type).icon} color={T.muted} size={46} />}
            title={o.title} sub={o.available ? `${cash(o.client_price, o.currency)} par ${o.unit}` : <span style={{ color: T.warn }}>Indisponible</span>}
            value={g != null ? cash(g, o.currency) : '—'} valueSub="pour toi" valueColor={g == null ? T.muted : g > 0 ? T.ok : T.bad} />; })}</List>
            : <Empty icon="📦" title={p.offers.length ? 'Aucun résultat' : 'Aucune offre'} text={p.offers.length ? undefined : `Ajoute une voiture, un logement ou une activité de ${p.name}.`} action={p.offers.length ? undefined : <Btn variant="primary" onClick={() => setForm('newOffer')}>Ajouter une offre</Btn>} />}
        </>}

        {tab === 'ventes' && (sales.length ? <>
          <StatStrip items={[{ label: 'Ton bénéfice', value: cash(b?.eur, 'EUR'), color: T.ok }, ...Object.entries(b?.byCur ?? {}).map(([c, v]) => ({ label: `Pour lui (${c === 'DZD' ? 'DA' : '€'})`, value: cash(v.owner, c) }))]} />
          <List title="Ventes notées">{sales.map(s => <Item key={s.id} icon={tInfo(s.o.type).icon} color={s.paid ? T.ok : T.warn} title={s.o.title} sub={`${day(s.d)} · ${s.qty} ${s.o.unit}${s.owner > 0 ? s.paid ? ' · payé' : ' · à payer' : ''}`} value={cash(s.kouider, s.currency)} valueSub={`sur ${cash(s.client, s.currency)}`} valueColor={T.ok} onClick={!s.paid && s.owner > 0 ? () => void paid(s.id) : undefined} />)}</List>
        </> : <Empty icon="🧾" title="Aucune vente notée" text="Ouvre une offre puis « Noter une vente ». Les locations de voitures, elles, viennent de Réservations." />)}

        {tab === 'infos' && <>
          <List right={<LinkBtn color={T.accent} onClick={() => setForm('partner')}>Modifier</LinkBtn>} title="Fiche">{infos.map(([i, l, v]) => <Item key={l} icon={i} color={v ? T.accent : T.muted} title={l} sub={<span style={{ color: v ? T.text : T.faint, overflowWrap: 'anywhere' }}>{v || 'À ajouter'}</span>} onClick={() => setForm('partner')} />)}</List>
          {p.notes && <Panel title="Notes"><div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5 }}>{p.notes}</div></Panel>}
        </>}

        {offer && !form && <Sheet title={offer.title} subtitle={[tInfo(offer.type).label.replace(/s$/, ''), offer.location, offer.capacity && `${offer.capacity} ${offer.type === 'vehicle' ? 'places' : 'personnes'}`].filter(Boolean).join(' · ')} onClose={() => setOfferId(null)}
          footer={<><Btn variant="primary" style={{ flex: 1 }} onClick={() => setForm('offer')}>Modifier</Btn>{!isKarim && <Btn style={{ flex: 1 }} onClick={() => setForm('sell')}>Noter une vente</Btn>}
            <More title={offer.title} items={[
              { icon: offer.available ? 'ban' : 'checkCircle', label: offer.available ? 'Mettre indisponible' : 'Remettre disponible', sub: offer.car_id || offer.property_id ? 'Change aussi le site' : undefined, onClick: () => void act(() => apiFetch(`/api/partners/${p.id}/offers/${offer.id}`, { method: 'PATCH', body: JSON.stringify({ available: !offer.available }) }), offer.available ? 'Indisponible partout' : 'Disponible partout') },
              !!offer.car_id && { icon: 'car', label: 'Ouvrir dans le PARC', onClick: () => go('fleet') }, !!offer.property_id && { icon: 'home', label: 'Ouvrir dans IMMOBILIER', onClick: () => go('immo') },
              { icon: 'trash', label: 'Retirer cette offre', danger: true, onClick: () => void removeOffer(offer) },
            ]} /></>}>
          {offer.photos.length > 0 && <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', marginBottom: 14, borderRadius: 18 }}>{offer.photos.map(u => <img key={u} src={u} alt="" onClick={() => setZoom(u)} style={{ height: 180, width: offer.photos.length > 1 ? '82%' : '100%', flexShrink: 0, objectFit: 'cover', borderRadius: 18, cursor: 'zoom-in' }} />)}</div>}
          {!offer.available && <div style={{ marginBottom: 12 }}><Badge color={T.warn}>Indisponible</Badge></div>}
          <StatStrip items={[{ label: 'Client', value: cash(offer.client_price, offer.currency), sub: `par ${offer.unit}` }, { label: 'Lui', value: cash(offer.owner_price, offer.currency) }, { label: 'Toi', value: cash(gainOf(offer), offer.currency), color: (gainOf(offer) ?? 0) > 0 ? T.ok : T.bad, sub: (() => { const m = offerMode(offer, p); return m.mode === 'pct' ? `${m.pct} %` : m.mode === 'moi' ? 'tout' : 'prix fixe'; })() }]} />
          {(offer.description || offer.conditions || condOf(offer, p)) && <Panel>
            {offer.description && <div style={{ fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{offer.description}</div>}
            {(offer.conditions || condOf(offer, p)) && <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5, marginTop: offer.description ? 10 : 0 }}>{[condOf(offer, p), offer.conditions].filter(Boolean).join(' · ')}</div>}
          </Panel>}
        </Sheet>}
        {sheets}
      </Screen>
    );
  }

  // ── Liste ──
  const all = (list ?? []).flatMap(x => x.offers), profit = (list ?? []).reduce((a, x) => a + (x.stats.bilan?.eur ?? 0), 0);
  return (
    <Screen toast={toast} header={<PageHeader title="Partenaires" compact subtitle="Leurs offres et ta part" right={<HeadBtn icon="＋" label="Ajouter" onClick={() => setForm('new')} />} />}>
      {err && !list ? <Empty icon="⚠️" title="Chargement impossible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !list ? <SkeletonCards count={3} height={86} /> : !list.length ? <Empty icon="🤝" title="Aucun partenaire" text="Un loueur, un agent immobilier, un guide… avec ses voitures, ses logements ou ses activités, et ta part sur chacun." action={<Btn variant="primary" onClick={() => setForm('new')}>Ajouter mon premier partenaire</Btn>} /> : <>
        <StatStrip items={[{ label: 'Partenaires', value: list.length, sub: `${list.filter(x => x.status === 'actif').length} actif${list.filter(x => x.status === 'actif').length > 1 ? 's' : ''}` }, { label: 'Offres', value: all.length, sub: `${all.filter(o => o.available).length} disponibles` }, ...(isKarim ? [] : [{ label: 'Ventes notées', value: cash(profit, 'EUR'), sub: 'ton bénéfice', color: profit ? T.ok : undefined }])]} />
        {debts.length > 0 && <List title="À leur donner">{debts.map(d => <Item key={d.id} icon="coins" color={T.bad} title={d.partner} sub={`${d.sales} vente${d.sales > 1 ? 's' : ''} à régler`} value={[d.EUR ? cash(d.EUR, 'EUR') : '', d.DZD ? cash(d.DZD, 'DZD') : ''].filter(Boolean).join(' + ')} valueColor={T.bad} chevron onClick={() => openPartner(d.id, 'ventes')} />)}</List>}
        {(list.length > 4 || all.length > 8) && <div style={{ marginBottom: 12 }}><SearchPill value={q} onChange={setQ} placeholder="Un partenaire ou une offre" /></div>}
        {towns.length > 1 && <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', marginBottom: 12 }}><Pill on={!town} onClick={() => setTown('')}>Toutes les villes</Pill>{towns.map(t => <Pill key={t} on={town === t} onClick={() => setTown(t)}>{t}</Pill>)}</div>}
        {shown.length ? <List>{shown.map(x => <Item key={x.id} lead={<Face p={x} />} chevron onClick={() => openPartner(x.id)} title={x.name}
          sub={<>{x.status !== 'actif' && <span style={{ color: STATUS_COL[x.status] ?? T.muted }}>{x.status[0]!.toUpperCase() + x.status.slice(1)} · </span>}{[x.role, townOf(x)].filter(Boolean).join(' · ')}<br />{TYPES.filter(t => x.stats.byType[t.id]).map(t => `${x.stats.byType[t.id]} ${t.label.toLowerCase()}`).join(', ') || 'Aucune offre'}</>}
          value={x.stats.avgMarginPct != null ? `${x.stats.avgMarginPct} %` : undefined} valueSub={x.stats.avgMarginPct != null ? 'marge' : undefined} />)}</List> : <Empty icon="🔍" title="Aucun résultat" />}
      </>}
      {sheets}
    </Screen>
  );
}
