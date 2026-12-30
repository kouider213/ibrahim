import { AssocBtn } from '../AssocShare.tsx';
import { errMsg } from '../../services/errors.ts';
import { useState, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import PhotoGallery from '../ui/PhotoGallery.tsx';
import { millions, photoDataUrls, readNum } from '../../services/photoFile.ts';
import { SearchPill, Hero } from '../ui/Premium.tsx';
import { LoadError, T, Btn, Segmented, Sheet, btnStyle } from '../ui/Kit.tsx';
import { More, StatStrip } from '../ui/Pro.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { business, getOrCreateSessionId, type SiteProperty, getAssoc, apiFetch } from '../../services/api.ts';
import { InspectionModal } from './FleetScreen.tsx';
import { Ico, Label } from '../ui/Icon.tsx';
import { CityPicks } from '../ui/CityPicks.tsx';
import { BothPrices, useBoth } from '../BothPrices.tsx';
import { EquipField, useEquip } from '../EquipField.tsx';
import StaysSheet, { StayCard, fetchStays, todayOran, type Stay } from '../StaysSheet.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

// ── Palette sombre premium (cartes sur obsidian + accent bleu) ──
const C = {
  bg:      'var(--dz-bg)',
  surface: 'var(--dz-surface)',
  surface2:'var(--dz-surface2)',
  border: 'rgba(var(--dz-ink-rgb),0.07)',
  gold:    '#2f5bff',
  goldSoft:'#0a9a5e',
  text:    'var(--dz-text)',
  muted:   'var(--dz-muted)',
  green:   '#0a9a5e',
  blue:    '#0a9a5e',
  red:     '#e0304f',
  font:    '"Geist", Inter, -apple-system, sans-serif',
};

type Filter = 'tous' | 'location' | 'vente';

const STATUS_META: Record<string, { label: string; col: string }> = {
  disponible: { label: 'Disponible', col: C.green },
  loue:       { label: 'Loué',       col: C.gold },
  'loué':     { label: 'Loué',       col: C.gold },
  vendu:      { label: 'Vendu',      col: C.blue },
  reserve:    { label: 'Réservé',    col: '#b86e00' },
  coming_soon:{ label: 'Bientôt',    col: C.muted },
  en_travaux: { label: 'Travaux',    col: '#c2570c' },
};

const TYPE_ICON: Record<string, string> = {
  appartement: '🏢', villa: '🏡', maison: '🏠', studio: '🛏️',
  commercial: '🏪', local: '🏬', terrain: '🌿', bureau: '🏢',
};

const HOWTO = [
  '➕ Appuie sur + pour publier un bien (location ou vente) directement sur le site.',
  '🖼️ Ajoute plusieurs photos — la 1ʳᵉ est la photo principale.',
  '📍 Tape l\'adresse → choisis la suggestion exacte → une carte s\'affiche sur l\'annonce.',
  '📅 « Calendrier » : les dates prises, les demandes à accepter, et tu peux bloquer ou réserver toi-même. Une location courte se note là, pas avec « Loué ».',
  '✅ « Loué / Vendu » note le bénéfice (prix client − prix proprio) dans ton argent (100 % pour toi). ✏️ Modifier change tout, 💬 Partager l\'envoie sur WhatsApp.',
];

interface AddForm {
  title: string; transaction: 'location' | 'vente'; type: string;
  price: string; per: 'mois' | 'jour'; currency: string; city: string; district: string; address: string;
  surface: string; rooms: string; bedrooms: string; bathrooms: string; floor: string;
  description: string; cost: string; solo: boolean;
  conditions: string; deposit: string; duration: string; chargesIn: boolean; charges: string; featured: boolean; status: string;
  // 04/12 : à qui est le bien → '' = autre propriétaire (prix fixe), 'moi' = 100 % à moi, sinon id du PARTENAIRE + ma part en %
  owner: string; pct: string; assoc: string; part: string;   // 26/12 : 'associe' = en association (ma part en %)
}
// 04/12 : partenaires (pour « à qui est ce bien ») et l'offre qui relie un bien à son partenaire
interface PLite { id: string; name: string; commission_pct?: number | null; offers: Array<{ id: string; property_id?: string | null; commission_pct?: number | null; pct_from_partner?: boolean; client_price: number | null; owner_price: number | null; currency: 'EUR' | 'DZD'; unit: string }> }
type Link = { partner: PLite; offer: PLite['offers'][number]; pct: number | null };
const linkOf = (ps: PLite[], propId: string): Link | null => {
  for (const x of ps) for (const o of x.offers) if (o.property_id === propId) return { partner: x, offer: o, pct: o.commission_pct ?? (o.pct_from_partner ? x.commission_pct ?? null : null) };
  return null;
};
const EMPTY: AddForm = {
  title: '', transaction: 'location', type: 'appartement', price: '', per: 'mois', currency: 'DZD',
  city: 'Oran', district: '', address: '', surface: '', rooms: '', bedrooms: '', bathrooms: '', floor: '',
  description: '', cost: '', solo: true, owner: '', pct: '', assoc: '', part: '50',
  conditions: '', deposit: '', duration: '', chargesIn: false, charges: '', featured: false, status: 'disponible',
};
const SITE_IMMO = 'https://fikconciergerie.com/immo';
const toForm = (p: SiteProperty): AddForm => ({
  title: p.title || p.name || '', transaction: p.transaction === 'vente' ? 'vente' : 'location', type: (p.type || 'appartement').toLowerCase().replace('commercial', 'local'),
  price: p.price != null ? String(p.price) : '', per: p.price_type === 'jour' ? 'jour' : 'mois', currency: p.currency || 'DZD',
  city: p.city || 'Oran', district: p.district || '', address: p.address || '', surface: p.surface != null ? String(p.surface) : '',
  rooms: p.rooms != null ? String(p.rooms) : '', bedrooms: p.bedrooms != null ? String(p.bedrooms) : '', bathrooms: p.bathrooms != null ? String(p.bathrooms) : '',
  floor: p.floor != null ? String(p.floor) : '', description: p.description || '', cost: p.cost != null ? String(p.cost) : '', solo: !!p.solo,
  owner: '', pct: '', assoc: '', part: '50',
  conditions: p.conditions || '', deposit: p.deposit != null ? String(p.deposit) : '', duration: p.min_duration || '', chargesIn: !!p.charges_included, charges: p.charges_amount != null ? String(p.charges_amount) : '', featured: !!p.featured, status: statusKey(p) === 'en_travaux' ? 'coming_soon' : statusKey(p),
});
const fmtN = (n: number) => Math.round(n).toLocaleString('fr-FR');
const nOrNull = readNum;

const propTitle = (p: SiteProperty) => p.title || p.name || 'Sans titre';
const statusKey = (p: SiteProperty) => (p.status || 'disponible').toLowerCase();

export default function ImmoProScreen({ actor = 'kouider' }: { actor?: string }) {
  const isKarim = actor === 'karim';
  const hideShare = isKarim || !getAssoc().active;   // 30/11 : associé inactif → aucun choix de partage 50/50 
  const [editId, setEditId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [deal, setDeal] = useState<{ p: SiteProperty; client: string; owner: string; solo: boolean } | null>(null);
  const [items, setItems]   = useState<SiteProperty[]>([]);
  const [loading, setLoad]  = useState(true);
  const [filter, setFilter] = useState<Filter>('tous');
  const [showAdd, setShow]  = useState(false);
  const [form, setForm]     = useState<AddForm>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy]     = useState<string | null>(null);
  const [toast, setToast]   = useState('');
  const [inspect, setInspect] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [partners, setPartners] = useState<PLite[]>([]);
  const [stays, setStays] = useState<Stay[]>([]);
  const [cal, setCal] = useState<SiteProperty | null>(null);
  const loadStays = () => { if (!isKarim) fetchStays().then(l => setStays(l.filter(s => s.to > todayOran()))).catch(() => {}); };
  const [sellDeal, setSellDeal] = useState<{ p: SiteProperty; link: Link; qty: string; total: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sessionId = getOrCreateSessionId();

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  const [loadErr, setLoadErr] = useState('');
  const load = async () => {
    const quiet = isQuiet(); if (!quiet) setLoadErr('');
    if (!isQuiet()) setLoad(true);
    try { const r = await business.fetchProperties(); setItems(r.properties ?? []); }
    catch (e) { if (!quiet) { setItems([]); setLoadErr(errMsg(e)); } }
    finally { setLoad(false); }
    loadStays();
    apiFetch<{ partners: PLite[] }>('/api/partners').then(r => setPartners(r.partners ?? [])).catch(() => {});
  };
  /** 04/12 : relie le bien à son propriétaire. Partenaire → offre « immobilier » chez lui avec ma part en % (prix partenaire calculé
   *  par le serveur) ; « à moi » → tout le bénéfice ; autre → prix fixe du proprio (comme avant). */
  const syncOwner = async (propId: string) => {
    if (!isKarim) {   // 26/12 : la même action que PARC et MES BIENS, tout reste d'accord
      const pct = form.pct.trim() === '' ? undefined : Number(form.pct.replace(',', '.'));
      const r = await apiFetch<{ text?: string }>('/api/biens/action', { method: 'POST', body: JSON.stringify({ action: 'proprio', asset: `immo:${propId}`, ...(form.owner === 'moi' || form.owner === 'associe' ? { owner: form.owner, ...(form.owner === 'associe' ? { associe: form.assoc.trim(), part: Number(form.part) || 50 } : {}) } : { owner: 'partenaire', partner: form.owner || 'aucun', ...(form.owner ? { pct } : { owner_price: nOrNull(form.cost) }) }) }) });
      if (/^(❌|⚠️)/.test(r.text ?? '')) throw new Error(r.text!.slice(1).trim());
      if (!form.owner && !form.solo) await business.setImmoCost('p', propId, { cost: nOrNull(form.cost), solo: false });
      return;
    }
    const price = nOrNull(form.price);
    const lk = linkOf(partners, propId);
    const drop = async () => { if (lk) await apiFetch(`/api/partners/${lk.partner.id}/offers/${lk.offer.id}`, { method: 'DELETE' }).catch(() => {}); };
    if (form.owner && form.owner !== 'moi') {
      const pct = form.pct.trim() === '' ? null : Number(form.pct.replace(',', '.'));
      const body = { title: form.title.trim(), client_price: price, currency: form.currency, commission_pct: pct, unit: form.transaction === 'vente' ? 'vente' : form.per === 'jour' ? 'nuit' : 'mois' };
      if (lk && lk.partner.id === form.owner) await apiFetch(`/api/partners/${form.owner}/offers/${lk.offer.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else { await drop(); await apiFetch(`/api/partners/${form.owner}/offers`, { method: 'POST', body: JSON.stringify({ ...body, type: 'property', property_id: propId }) }); }
      await business.setImmoCost('p', propId, { cost: price != null && pct != null ? Math.round(price * (1 - pct / 100) * 100) / 100 : null, solo: true });
    } else if (form.owner === 'moi') { await drop(); await business.setImmoCost('p', propId, { cost: 0, solo: true }); }
    else { await drop(); await business.setImmoCost('p', propId, { cost: nOrNull(form.cost), solo: form.solo }); }
  };
  /** 26/12 : le propriétaire est relu juste avant d'ouvrir. Sans cette lecture, la fiche ne s'ouvre pas : enregistrer remplacerait le vrai propriétaire. */
  const openEdit = async (p: SiteProperty) => {
    setBusy(p.id);
    try {
      const [ps, own] = await Promise.all([apiFetch<{ partners: PLite[] }>('/api/partners').then(r => r.partners ?? []),
        isKarim ? undefined : apiFetch<{ owners: Record<string, { kind: string; associe?: string; part?: number }> }>('/api/biens/owners').then(r => r.owners?.[`immo:${p.id}`])]);
      const lk = linkOf(ps, p.id); setPartners(ps);
      setForm({ ...toForm(p), ...(own && own.kind !== 'partenaire' ? { owner: own.kind, assoc: own.associe ?? '', part: String(own.part ?? 50) } : lk ? { owner: lk.partner.id, pct: lk.pct != null ? String(lk.pct) : '' } : p.cost === 0 ? { owner: 'moi', pct: '' } : {}) });
      setEditId(p.id); setPhotos([]); setShow(true);
    } catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };
  useEffect(() => { firstLoad(load); }, []);
  useLive(load);

  const nq = q.trim().toLowerCase();
  const filtered = items.filter(p => (filter === 'tous' || (p.transaction || 'location') === filter)
    && (!nq || [p.title, p.name, p.city, p.district, p.type].some(x => String(x ?? '').toLowerCase().includes(nq))));
  const stats = {
    total: items.length,
    louer: items.filter(p => (p.transaction || 'location') === 'location').length,
    vendre: items.filter(p => p.transaction === 'vente').length,
    dispo: items.filter(p => statusKey(p) === 'disponible').length,
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    try { const urls = await photoDataUrls(files); setPhotos(p => [...p, ...urls].slice(0, 15)); }
    catch { flash('❌ Lecture photo'); }
  };

  const both = useBoth(showAdd, editId, actor === 'kouider');
  const equip = useEquip(showAdd, 'property', editId, actor === 'kouider');
  const add = async () => {
    if (!form.title.trim()) { flash('❌ Titre requis'); return; }
    for (const [k, l] of [['price', 'Prix'], ['surface', 'Surface'], ['rooms', 'Pièces'], ['bedrooms', 'Chambres'], ['bathrooms', 'Salles de bain'], ['floor', 'Étage'], ['deposit', 'Caution'], ['charges', 'Charges'], ['cost', 'Prix propriétaire']] as const) if (Number.isNaN(nOrNull(form[k]))) { flash(`❌ ${l} : seulement des chiffres`); return; }
    setSaving(true);
    try {
      const fields = {
        title: form.title.trim(), transaction: form.transaction, type: form.type,
        price: nOrNull(form.price), currency: form.currency,
        price_type: form.transaction === 'location' ? form.per : 'total',
        city: form.city.trim() || 'Oran', district: form.district.trim() || null, address: form.address.trim() || null,
        surface: nOrNull(form.surface), rooms: nOrNull(form.rooms), bedrooms: nOrNull(form.bedrooms), bathrooms: nOrNull(form.bathrooms), floor: nOrNull(form.floor),
        description: form.description.trim() || null, conditions: form.conditions.trim() || null, featured: form.featured,
        ...(form.transaction === 'location' ? { deposit: nOrNull(form.deposit), min_duration: form.duration.trim() || null, charges_included: form.chargesIn, charges_amount: form.chargesIn ? null : nOrNull(form.charges) } : { deposit: null, min_duration: null, charges_included: false, charges_amount: null }),
        ...(!['loue', 'loué', 'vendu'].includes(form.status) ? { status: form.status } : {}),
      };
      if (editId) {
        await business.updateProperty(editId, fields);
        await syncOwner(editId);
        const no2 = [await both.save(editId), await equip.save(editId)].filter(Boolean).join(' et ');
        flash(no2 ? `⚠️ Bien modifié, ${no2}` : '✅ Bien modifié (site à jour)'); setShow(false); setEditId(null); setForm(EMPTY); void load();
        return;
      }
      const created = await business.createProperty({ ...fields, photos }), lost = created.photos_failed ?? 0;
      if (created.property?.id && (form.cost || form.solo || form.owner)) await syncOwner(created.property.id);
      const no2 = created.property?.id ? [await both.save(created.property.id), await equip.save(created.property.id)].filter(Boolean).join(' et ') : '';
      flash(no2 ? `⚠️ Publié, ${no2}` : lost ? `⚠️ Publié, mais ${lost} photo${lost > 1 ? 's' : ''} pas passée${lost > 1 ? 's' : ''} : menu → Photos` : '✅ Bien ajouté au site'); setShow(false); setForm(EMPTY); setPhotos([]); void load();
    } catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setSaving(false); }
  };


  const setFree = async (p: SiteProperty) => {
    setBusy(p.id);
    try { await business.updateProperty(p.id, { status: 'disponible' }); setItems(xs => xs.map(x => x.id === p.id ? { ...x, status: 'disponible' } : x)); flash('✅ De nouveau disponible'); }
    catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };
  const confirmDeal = async () => {
    if (!deal) return;
    const client = nOrNull(deal.client), owner = nOrNull(deal.owner) ?? 0;
    if (client == null || client <= 0 || owner > client) { flash('❌ Prix client (≥ prix proprio) en €'); return; }
    setBusy('deal');
    try {
      const r = await business.propertyDeal(deal.p.id, { client, owner, solo: deal.solo, status: deal.p.transaction === 'vente' ? 'vendu' : 'loue' });
      flash(`✅ ${r.message}`); setDeal(null); void load();
    } catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };
  const share = (p: SiteProperty) => {
    const c = p.currency === 'DZD' ? 'DA' : (p.currency || '€');
    const txt = `🏠 ${propTitle(p)}\n📍 ${[p.district, p.city].filter(Boolean).join(', ') || 'Oran'}${p.rooms ? ` · ${p.rooms} pièces` : ''}${p.surface ? ` · ${p.surface} m²` : ''}\n💰 ${p.price != null ? `${Number(p.price).toLocaleString('fr-FR')} ${c}${p.transaction === 'vente' ? '' : p.price_type === 'jour' ? ' / jour' : ' / mois'}` : 'Prix sur demande'}\nPhotos : ${SITE_IMMO}/${p.id}\nFIK Conciergerie`;
    window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank');
  };

  const del = async (p: SiteProperty) => {
    setBusy(p.id);
    try { await business.deleteProperty(p.id); setItems(xs => xs.filter(x => x.id !== p.id)); flash('🗑 Supprimé'); }
    catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };

  // Photos d'un bien existant : galerie commune (voir, ajouter plusieurs, photo principale, enregistrer, Telegram)
  const [gallery, setGallery] = useState<{ id: string; name: string } | null>(null);
  const openManager = (p: SiteProperty) => setGallery({ id: p.id, name: propTitle(p) });

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: C.bg, color: C.text, fontFamily: C.font, position: 'relative' }}>
      {/* Hero */}
      <Hero eyebrow="Dzaryx · Immobilier" title="Immobilier" accent={C.gold} subtitle="Synchronisé avec fikconciergerie.com" />

      {/* Stats */}
      <div style={{ padding: '0 18px' }}><StatStrip items={[{ label: 'Biens', value: stats.total }, { label: 'Location', value: stats.louer }, { label: 'Vente', value: stats.vendre }, { label: 'Libres', value: stats.dispo, color: T.ok }]} /></div>

      {/* Demandes de logement à décider */}
      {stays.some(s => s.status === 'PENDING') && <div style={{ padding: '0 18px 6px' }}>
        <div style={{ fontSize: 15, fontWeight: 640, margin: '2px 0 10px' }}>Demandes à décider</div>
        {stays.filter(s => s.status === 'PENDING').map(s => <StayCard key={s.id} s={s} showTitle onDone={loadStays} flash={flash} />)}
      </div>}

      {/* Filtres + ajouter */}
      <div style={{ display: 'flex', gap: 8, padding: '0 18px 14px', alignItems: 'center' }}>
        <div style={{ flex: 1 }}>
          <Segmented<'tous' | 'location' | 'vente'> value={filter} onChange={setFilter} items={[{ id: 'tous', label: 'Tous' }, { id: 'location', label: 'À louer' }, { id: 'vente', label: 'À vendre' }]} />
        </div>
        <button onClick={() => { setEditId(null); setForm(EMPTY); setShow(true); }} aria-label="Ajouter un bien" style={{ ...btnStyle('primary'), width: 48, height: 48, padding: 0, fontSize: 24 }}>＋</button>
      </div>

      <div style={{ padding: '0 18px 12px' }}>
        <SearchPill value={q} onChange={setQ} placeholder="Titre, quartier, type" />
      </div>

      {/* Liste */}
      <div style={{ padding: '0 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 30, color: C.muted, fontSize: 13 }}>Chargement…</div>
        ) : loadErr ? <LoadError text={loadErr} onRetry={() => void load()} /> : filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 30, color: C.muted, fontSize: 13 }}>Aucun bien. Appuie sur +</div>
        ) : filtered.map(p => {
          const sm = STATUS_META[statusKey(p)] ?? { label: statusKey(p), col: C.muted };
          const isVente = p.transaction === 'vente';
          const cur = p.currency === 'DZD' ? 'DA' : (p.currency || '€');
          const loc = [p.district, p.city].filter(Boolean).join(', ');
          return (
            <div key={p.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, overflow: 'hidden' }}>
              <div style={{ display: 'flex', gap: 12, padding: 12 }}>
                <div style={{ width: 66, height: 66, borderRadius: 13, flexShrink: 0, background: p.image_url ? `url(${p.image_url}) center/cover` : 'rgba(var(--dz-ink-rgb),0.07)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, border: `1px solid ${C.border}` }}>
                  {!p.image_url && (TYPE_ICON[(p.type || '').toLowerCase()] ?? '🏠')}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 620, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{propTitle(p)}</div>
                  <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{loc || '—'}{p.rooms ? ` · ${p.rooms} pièce${p.rooms > 1 ? 's' : ''}` : ''}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7 }}>
                    {!hideShare && p.solo && <span style={{ fontSize: 12, color: '#b86e00', fontWeight: 620 }}>👤 À toi seul</span>}
                    <span style={{ fontSize: 15, fontWeight: 660, color: C.goldSoft }}>{p.price != null ? `${Number(p.price).toLocaleString('fr-FR')} ${cur}` : '—'}<span style={{ fontSize: 13.5, color: C.muted, fontWeight: 500 }}>{isVente ? '' : p.price_type === 'jour' ? '/jour' : '/mois'}</span></span>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 620, color: sm.col, background: `color-mix(in srgb, ${sm.col} 12%, transparent)`, padding: '3px 9px', borderRadius: 20 }}>{sm.label}</span>
                  <span style={{ fontSize: 13, color: isVente ? C.blue : C.gold }}>{isVente ? 'Vente' : 'Location'}</span>
                </div>
              </div>
              {(() => { const lk = linkOf(partners, p.id); if (!lk || statusKey(p) !== 'disponible') return null;
                const g = p.price != null && lk.pct != null ? p.price * lk.pct / 100 : lk.offer.client_price != null && lk.offer.owner_price != null ? lk.offer.client_price - lk.offer.owner_price : null;
                return <div style={{ padding: '0 12px 10px', fontSize: 12.5, color: C.green, fontWeight: 600 }}>🤝 {lk.partner.name}{lk.pct != null ? ` · ta part ${lk.pct} %` : ''}{g != null ? ` → ton bénéfice ${fmtN(g)} ${cur}${isVente ? '' : p.price_type === 'jour' ? '/jour' : '/mois'}` : ''}</div>; })()}
              {(() => { const n = stays.filter(s => s.property_id === p.id && s.status === 'CONFIRMED').sort((a, b) => a.from.localeCompare(b.from))[0]; if (!n) return null; const f = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
                return <div style={{ padding: '0 12px 10px', fontSize: 12.5, color: C.muted }}>{n.from <= todayOran() ? `Occupé par ${n.name} jusqu'au ${f(n.to)}` : `Prochain client : ${n.name}, du ${f(n.from)} au ${f(n.to)}`}</div>; })()}
              {!linkOf(partners, p.id) && (p.profit != null || p.cost != null) && (
                <div style={{ padding: '0 12px 10px', fontSize: 12.5, color: C.green, fontWeight: 600 }}>
                  {p.profit != null && statusKey(p) !== 'disponible' ? `Bénéfice noté : ${p.profit} €` : p.cost != null ? `Prix proprio : ${Number(p.cost).toLocaleString('fr-FR')} ${cur}${p.price != null ? ` · marge ${Number(p.price - p.cost).toLocaleString('fr-FR')} ${cur}` : ''}` : ''}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, padding: '0 12px 12px' }}>
                {statusKey(p) === 'disponible'
                  ? <Btn variant="ghost" onClick={() => { const lk = linkOf(partners, p.id); if (lk) setSellDeal({ p, link: lk, qty: '1', total: '' }); else setDeal({ p, client: p.price != null && p.currency === 'EUR' ? String(p.price) : '', owner: p.cost != null && p.currency === 'EUR' ? String(p.cost) : '', solo: p.solo !== false }); }} disabled={busy === p.id} style={{ flex: 1 }}>{isVente ? 'Vendu' : 'Loué'}</Btn>
                  : <Btn variant="ghost" onClick={() => void setFree(p)} disabled={busy === p.id} style={{ flex: 1 }}>Remettre libre</Btn>}
                {!isVente && !isKarim ? <Btn variant="ghost" onClick={() => setCal(p)} style={{ flex: 1 }}>Calendrier</Btn> : <Btn variant="ghost" onClick={() => share(p)} style={{ flex: 1 }}>Partager</Btn>}
                <More title={propTitle(p)} disabled={busy === p.id} items={[
                  { icon: 'edit', label: 'Modifier', onClick: () => void openEdit(p) },
                  !isVente && !isKarim && { icon: 'share', label: 'Partager', onClick: () => share(p) },
                  { icon: 'image', label: 'Photos', onClick: () => openManager(p) },
                  { icon: 'scan', label: 'État des lieux', onClick: () => setInspect(propTitle(p)) },
                  { icon: 'trash', label: 'Supprimer', danger: true, onClick: () => void askOk(`Supprimer « ${propTitle(p)} » du site ?`).then(ok => { if (ok) void del(p); }) }]}>
                  <AssocBtn kind="bien" id={p.id} onDone={load} wide /></More>
              </div>
            </div>
          );
        })}
      </div>

      {/* Comment utiliser */}
      <div style={{ padding: '20px 18px 30px' }}>
        <div style={{ fontSize: 15, fontWeight: 660, marginBottom: 10 }}>Comment l'utiliser</div>
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: '6px 14px' }}>
          {HOWTO.map((s, i) => (
            <div key={i} style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, padding: '9px 0', borderBottom: i < HOWTO.length - 1 ? `1px solid ${C.border}` : 'none' }}><Label size={15} gap={9}>{s}</Label></div>
          ))}
        </div>
      </div>

      {cal && <StaysSheet property={{ id: cal.id, title: propTitle(cal), currency: cal.currency }} onClose={() => setCal(null)} onChange={loadStays} flash={flash} />}

      {/* Modal ajouter */}
      {showAdd && (
        <Sheet title={editId ? 'Modifier le bien' : 'Nouveau bien'} subtitle={isKarim ? 'Changé aussi sur le site' : 'Changé ici = changé partout : site, Partenaires, Mes biens'} onClose={() => { setShow(false); setEditId(null); setForm(EMPTY); setPhotos([]); }}
          footer={<><Btn onClick={() => { setShow(false); setEditId(null); setForm(EMPTY); setPhotos([]); }} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" onClick={() => void add()} disabled={saving || !form.title.trim()} style={{ flex: 2 }}>{saving ? 'Enregistrement…' : editId ? 'Enregistrer' : 'Publier sur le site'}</Btn></>}>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              {(['location', 'vente'] as const).map(t => (
                <button key={t} onClick={() => setForm(s => ({ ...s, transaction: t }))} style={{ flex: 1, padding: '10px 0', borderRadius: 12, border: `1px solid ${form.transaction === t ? C.gold : C.border}`, background: form.transaction === t ? `color-mix(in srgb, ${C.gold} 11%, transparent)` : 'transparent', color: form.transaction === t ? C.goldSoft : C.muted, fontFamily: C.font, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{t === 'location' ? 'À louer' : 'À vendre'}</button>
              ))}
            </div>
            <Field label="Titre"><input value={form.title} onChange={e => setForm(s => ({ ...s, title: e.target.value }))} placeholder="Ex: F3 Hay Badr" style={inp} /></Field>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Ville" flex><input value={form.city} onChange={e => setForm(s => ({ ...s, city: e.target.value }))} style={inp} /></Field>
              <Field label="Quartier" flex><input value={form.district} onChange={e => setForm(s => ({ ...s, district: e.target.value }))} style={inp} /></Field>
            </div>
            <CityPicks actor={actor} value={form.city} onPick={city => setForm(s => ({ ...s, city }))} />
            {form.transaction === 'location' && <Segmented gap={12} items={[{ id: 'mois', label: 'Par mois' }, { id: 'jour', label: 'Par jour' }]} value={form.per} onChange={per => setForm(s => ({ ...s, per }))} />}
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label={form.transaction === 'location' ? (form.per === 'jour' ? 'Prix par jour' : 'Loyer par mois') : 'Prix'} flex><input inputMode="decimal" value={form.price} onChange={e => setForm(s => ({ ...s, price: e.target.value }))} style={inp} /></Field>
              <Field label="Devise"><select value={form.currency} onChange={e => setForm(s => ({ ...s, currency: e.target.value }))} style={{ ...inp, minWidth: 80 }}><option value="DZD">DA</option><option value="EUR">€</option></select></Field>
            </div>
            <div style={{ fontSize: 12, color: C.muted, margin: '-4px 0 10px' }}>{millions(form.price, form.currency) || 'Vide = « prix sur demande »'}</div>
            <BothPrices both={both} price={form.price} currency={form.currency} per={form.transaction === 'vente' ? '' : form.per === 'jour' ? '/jour' : '/mois'} />
            <EquipField eq={equip} />
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Type" flex><select value={form.type} onChange={e => setForm(s => ({ ...s, type: e.target.value }))} style={inp}>{['appartement', 'villa', 'maison', 'studio', 'local', 'terrain', 'bureau'].map(o => <option key={o} value={o}>{o[0]!.toUpperCase() + o.slice(1)}</option>)}</select></Field>
              <Field label="Surface (m²)" flex><input inputMode="decimal" value={form.surface} onChange={e => setForm(s => ({ ...s, surface: e.target.value }))} style={inp} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Pièces" flex><input inputMode="decimal" value={form.rooms} onChange={e => setForm(s => ({ ...s, rooms: e.target.value }))} style={inp} /></Field>
              <Field label="Chambres" flex><input inputMode="decimal" value={form.bedrooms} onChange={e => setForm(s => ({ ...s, bedrooms: e.target.value }))} style={inp} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Salles de bain" flex><input inputMode="decimal" value={form.bathrooms} onChange={e => setForm(s => ({ ...s, bathrooms: e.target.value }))} style={inp} /></Field>
              <Field label="Étage" flex><input inputMode="decimal" value={form.floor} onChange={e => setForm(s => ({ ...s, floor: e.target.value }))} style={inp} /></Field>
            </div>

            {form.transaction === 'location' && <>
              <div style={{ display: 'flex', gap: 8 }}>
                <Field label="Caution" flex><input inputMode="decimal" value={form.deposit} onChange={e => setForm(s => ({ ...s, deposit: e.target.value }))} style={inp} /></Field>
                <Field label="Durée minimum" flex><input value={form.duration} onChange={e => setForm(s => ({ ...s, duration: e.target.value }))} placeholder="Ex : 6 mois" style={inp} /></Field>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Field label="Charges" flex><select value={form.chargesIn ? 'oui' : 'non'} onChange={e => setForm(s => ({ ...s, chargesIn: e.target.value === 'oui' }))} style={inp}><option value="non">Non comprises</option><option value="oui">Comprises</option></select></Field>
                {!form.chargesIn && <Field label="Charges par mois" flex><input inputMode="decimal" value={form.charges} onChange={e => setForm(s => ({ ...s, charges: e.target.value }))} style={inp} /></Field>}
              </div>
            </>}
            <Field label="Conditions montrées au client"><textarea value={form.conditions} onChange={e => setForm(s => ({ ...s, conditions: e.target.value }))} rows={2} placeholder="Ex : pièce d'identité, garant…" style={{ ...inp, resize: 'vertical' }} /></Field>
            {!['loue', 'loué', 'vendu'].includes(form.status) && <Field label="Sur le site"><select value={form.status} onChange={e => setForm(s => ({ ...s, status: e.target.value }))} style={inp}><option value="disponible">Disponible</option><option value="reserve">Réservé</option><option value="coming_soon">Bientôt</option></select></Field>}
            <button type="button" onClick={() => setForm(s => ({ ...s, featured: !s.featured }))} style={{ ...inp, textAlign: 'left', cursor: 'pointer', marginBottom: 12 }}>{form.featured ? '⭐ En avant sur le site' : '☆ Mettre en avant sur le site'}</button>

            {/* Adresse exacte (autocomplétion Google) → carte sur l'annonce */}
            <Field label="Adresse exacte (pour la carte)">
              <AddressInput value={form.address} onChange={v => setForm(s => ({ ...s, address: v }))} />
            </Field>

            <Field label="À qui est ce bien ? (privé, jamais sur le site)">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[{ id: 'moi', name: '👤 À moi' }, ...(isKarim ? [] : [{ id: 'associe', name: 'En association' }]), ...partners.map(x => ({ id: x.id, name: `🤝 ${x.name}` })), { id: '', name: 'Autre proprio (prix fixe)' }].map(o => (
                  <button key={o.id || 'autre'} onClick={() => setForm(s => ({ ...s, owner: o.id, pct: o.id && o.id !== 'moi' && o.id !== 'associe' ? (s.owner === o.id ? s.pct : String(partners.find(x => x.id === o.id)?.commission_pct ?? 20)) : '' }))}
                    style={{ padding: '8px 11px', borderRadius: 20, border: `1px solid ${form.owner === o.id ? C.gold : C.border}`, background: form.owner === o.id ? `color-mix(in srgb, ${C.gold} 14%, transparent)` : C.surface2, color: form.owner === o.id ? C.gold : C.text, fontFamily: C.font, fontSize: 13, fontWeight: 620, cursor: 'pointer' }}>{o.name}</button>
                ))}
              </div>
            </Field>
            {form.owner === 'associe' && <div style={{ display: 'flex', gap: 8 }}><Field label="Associé" flex><input value={form.assoc} onChange={e => setForm(s => ({ ...s, assoc: e.target.value }))} style={inp} /></Field><Field label="Ma part (%)" flex><input inputMode="numeric" value={form.part} onChange={e => setForm(s => ({ ...s, part: e.target.value.replace(/\D/g, '').slice(0, 2) }))} style={inp} /></Field></div>}
            {form.owner && form.owner !== 'moi' && form.owner !== 'associe' && <Field label="Ma part (% du prix client)"><input inputMode="decimal" value={form.pct} onChange={e => setForm(s => ({ ...s, pct: e.target.value }))} placeholder="20" style={inp} /></Field>}
            {!form.owner && <Field label="Prix du propriétaire ou prix d'achat"><input inputMode="decimal" value={form.cost} onChange={e => setForm(s => ({ ...s, cost: e.target.value }))} placeholder="ce que tu paies au proprio" style={inp} /></Field>}
            {(() => { const pr = Number(form.price); if (!(pr > 0)) return null; const c = form.currency === 'DZD' ? 'DA' : '€', u = form.transaction === 'vente' ? '' : form.per === 'jour' ? ' / jour' : ' / mois';
              const pct = form.owner === 'moi' ? 100 : form.owner === 'associe' ? Number(form.part) || 50 : form.owner && form.pct.trim() ? Number(form.pct.replace(',', '.')) : null; const own = pct != null ? pr * (1 - pct / 100) : form.owner ? (editId ? linkOf(partners, editId)?.offer.owner_price ?? null : null) : form.cost ? Number(form.cost) : null;
              if (own == null || !Number.isFinite(own)) return null; const pn = partners.find(x => x.id === form.owner)?.name;
              return <div style={{ margin: '-2px 0 10px', padding: '9px 12px', borderRadius: 10, background: `color-mix(in srgb, ${C.green} 10%, transparent)`, color: C.green, fontSize: 13, fontWeight: 620, lineHeight: 1.5 }}>
                Ton bénéfice : {fmtN(pr - own)} {c}{u}{form.owner !== 'moi' && <span style={{ color: C.muted, fontWeight: 600 }}> · {pn ?? (form.owner === 'associe' ? form.assoc.trim() || 'ton associé' : 'le proprio')} reçoit {fmtN(own)} {c}{form.owner && form.owner !== 'moi' ? ' (calculé tout seul)' : ''}</span>}
              </div>; })()}
            {!hideShare && (
              <button onClick={() => setForm(s => ({ ...s, solo: !s.solo }))} style={{ width: '100%', marginBottom: 10, padding: '11px 12px', borderRadius: 12, border: `1px solid ${C.border}`, background: C.surface2, color: C.text, fontFamily: C.font, fontSize: 13.5, textAlign: 'left', cursor: 'pointer' }}>
                {form.solo ? `👤 Rien que pour moi : ${getAssoc().name} ne le voit pas` : `🤝 Partagé : ${getAssoc().name} le voit, bénéfice 50/50`} <span style={{ color: C.muted, fontSize: 12 }}>(toucher pour changer)</span>
              </button>
            )}
            <Field label="Description"><textarea value={form.description} onChange={e => setForm(s => ({ ...s, description: e.target.value }))} placeholder="Détails du bien…" rows={3} style={{ ...inp, resize: 'vertical' }} /></Field>

            {/* Photos (à l'ajout ; ensuite : bouton Photos de la carte) */}
            {!editId && <Field label={`Photos (${photos.length})`}>
              {photos.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {photos.map((u, i) => (
                    <div key={i} style={{ position: 'relative', width: 56, height: 56, borderRadius: 9, overflow: 'hidden', border: `1px solid ${C.border}` }}>
                      <img src={u} alt={`p${i}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      {i === 0 && <span style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(0,0,0,0.6)', color: C.goldSoft, fontSize: 12, textAlign: 'center' }}>Principale</span>}
                      <button aria-label="Fermer" onClick={() => setPhotos(p => p.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 2, right: 2, width: 16, height: 16, borderRadius: '50%', border: 'none', background: 'rgba(224,48,79,0.85)', color: '#fff', fontSize: 13.5, lineHeight: '14px', cursor: 'pointer', padding: 0 }}>✕</button>
                    </div>
                  ))}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { const arr = Array.from(e.target.files ?? []); e.target.value = ''; void addFiles(arr); }} />
              <button onClick={() => fileRef.current?.click()} style={{ width: '100%', padding: '10px 0', borderRadius: 11, border: `1px dashed color-mix(in srgb, ${C.gold} 33%, transparent)`, background: `color-mix(in srgb, ${C.gold} 6%, transparent)`, color: C.goldSoft, fontFamily: C.font, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}><Ico e="🖼️" />Ajouter des photos</button>
            </Field>}
        </Sheet>
      )}

      {deal && (
        <Sheet title={`${propTitle(deal.p)} ${deal.p.transaction === 'vente' ? 'vendu' : 'loué'}`} subtitle="Bénéfice = prix client − prix proprio. Il est noté tout seul dans l'argent." onClose={() => setDeal(null)} footer={<Btn variant="primary" onClick={() => void confirmDeal()} disabled={busy === 'deal'} style={{ width: '100%' }}>{busy === 'deal' ? '…' : 'Confirmer'}</Btn>}>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Prix payé par le client (€)" flex><input inputMode="decimal" value={deal.client} onChange={e => setDeal(d => d && { ...d, client: e.target.value })} style={inp} /></Field>
              <Field label="Prix proprio (€)" flex><input inputMode="decimal" value={deal.owner} onChange={e => setDeal(d => d && { ...d, owner: e.target.value })} style={inp} /></Field>
            </div>
            {nOrNull(deal.client) != null && <div style={{ fontSize: 14, fontWeight: 620, color: C.green, margin: '4px 0 10px' }}>Bénéfice : {Math.round(((nOrNull(deal.client) ?? 0) - (nOrNull(deal.owner) ?? 0)) * 100) / 100} €{!deal.solo && !hideShare ? ` (moitié pour ${getAssoc().name})` : ''}</div>}
            {!hideShare && <div style={{ marginBottom: 12 }}><Segmented<'fik' | 'solo'> value={deal.solo ? 'solo' : 'fik'} onChange={x => setDeal(d => d && { ...d, solo: x === 'solo' })} items={[{ id: 'fik', label: `🤝 50/50 ${getAssoc().name}` }, { id: 'solo', label: '👤 Rien que pour moi' }]} /></div>}
        </Sheet>
      )}

      {sellDeal && (() => {
        const { p, link } = sellDeal; const isV = p.transaction === 'vente'; const unit = isV ? 'vente' : link.offer.unit || 'mois';
        const cur = (link.offer.currency || p.currency) === 'DZD' ? 'DA' : '€'; const q = Number(sellDeal.qty.replace(',', '.')) || 1;
        const client = sellDeal.total.trim() ? Number(sellDeal.total.replace(',', '.')) : (p.price ?? link.offer.client_price ?? 0) * (isV ? 1 : q);
        const gain = link.pct != null ? client * link.pct / 100 : link.offer.owner_price != null ? client - link.offer.owner_price * q : NaN;
        return (
          <Sheet title={`${propTitle(p)} ${isV ? 'vendu' : 'loué'}`} subtitle={<>Bien de {link.partner.name}{link.pct != null ? ` · ta part ${link.pct} %` : ''}. Le bénéfice est calculé et noté dans Mon argent{cur === 'DA' ? ' (DA → € au square)' : ''} ; ce qui revient à {link.partner.name} va dans « à lui donner ».</>} onClose={() => setSellDeal(null)} footer={<Btn variant="primary" disabled={busy === 'deal'} onClick={async () => {
                setBusy('deal');
                try {
                  const r = await apiFetch<{ text: string }>(`/api/partners/${link.partner.id}/offers/${link.offer.id}/sell`, { method: 'POST', body: JSON.stringify({ qty: isV ? 1 : q, ...(sellDeal.total.trim() ? { total: Number(sellDeal.total.replace(',', '.')) } : { total: client }) }) });
                  await business.updateProperty(p.id, { status: isV ? 'vendu' : 'loue' }).catch(() => {});
                  flash(r.text.split('\n').slice(-2).join(' · ')); setSellDeal(null); void load();
                } catch (e) { flash(`❌ ${errMsg(e, 'Échec')}`); } finally { setBusy(null); }
              }} style={{ width: '100%' }}>{busy === 'deal' ? '…' : 'Confirmer'}</Btn>}>
              <div style={{ display: 'flex', gap: 8 }}>
                {!isV && <Field label={`Combien de ${unit}${/[sx]$/.test(unit) ? '' : 's'}`} flex><input inputMode="decimal" value={sellDeal.qty} onChange={e => setSellDeal(d => d && { ...d, qty: e.target.value })} style={inp} /></Field>}
                <Field label={`Total payé par le client (${cur})`} flex><input inputMode="decimal" value={sellDeal.total} onChange={e => setSellDeal(d => d && { ...d, total: e.target.value })} placeholder={fmtN(client)} style={inp} /></Field>
              </div>
              {Number.isFinite(gain) && client > 0 && <div style={{ fontSize: 14, fontWeight: 620, color: C.green, margin: '4px 0 12px' }}>Client {fmtN(client)} {cur} · {link.partner.name} {fmtN(client - gain)} {cur} · ton bénéfice {fmtN(gain)} {cur}</div>}
          </Sheet>
        );
      })()}

      {inspect && <InspectionModal kind="property" subject={inspect} sessionId={sessionId} onClose={() => setInspect(null)} />}

      {gallery && <PhotoGallery kind="property" id={gallery.id} name={gallery.name} fixed onClose={() => setGallery(null)} onChanged={() => void load()} />}

      {toast && <div style={{ position: 'absolute', bottom: 18, left: '50%', transform: 'translateX(-50%)', background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 12, padding: '10px 20px', fontSize: 13, fontWeight: 600, zIndex: 40, whiteSpace: 'nowrap' }}>{toast}</div>}
    </div>
  );
}


function Field({ label, children, flex }: { label: string; children: ReactNode; flex?: boolean }) {
  return (
    <div style={{ marginBottom: 11, flex: flex ? 1 : undefined }}>
      <div style={{ fontSize: 11, color: C.muted, marginBottom: 5, fontWeight: 600 }}>{label}</div>
      {children}
    </div>
  );
}

const inp: CSSProperties = { width: '100%', padding: '11px 12px', borderRadius: 11, border: `1px solid ${C.border}`, background: C.surface2, color: C.text, fontFamily: C.font, fontSize: 16, outline: 'none', boxSizing: 'border-box' };

function AddressInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [sugs, setSugs] = useState<Array<{ label: string; place_id: string }>>([]);
  const [open, setOpen] = useState(false);
  const tRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onType = (v: string) => {
    onChange(v);
    if (tRef.current) clearTimeout(tRef.current);
    if (v.trim().length < 3) { setSugs([]); setOpen(false); return; }
    tRef.current = setTimeout(async () => {
      try { const r = await business.addressAutocomplete(v); setSugs(r.predictions ?? []); setOpen(true); }
      catch { setSugs([]); }
    }, 350);
  };

  return (
    <div style={{ position: 'relative' }}>
      <input aria-label="Ex: Rue Larbi Ben M'hidi, Oran" value={value} onChange={e => onType(e.target.value)} placeholder="Ex: Rue Larbi Ben M'hidi, Oran" style={inp} />
      {open && sugs.length > 0 && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 5, marginTop: 4, background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 11, overflow: 'hidden', boxShadow: '0 10px 30px rgba(15,17,30,0.11)' }}>
          {sugs.map(s => (
            <button key={s.place_id} onClick={() => { onChange(s.label); setOpen(false); setSugs([]); }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', border: 'none', borderBottom: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontFamily: C.font, fontSize: 12.5, cursor: 'pointer' }}>📍 {s.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
