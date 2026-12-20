import { ymdBxl } from '../../services/today.ts';
import { errMsg as errText } from '../../services/errors.ts';
import { askOk } from '../ui/Dialog.tsx';
import { askChoice } from '../ui/Dialog.tsx';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiFetch, getAssoc } from '../../services/api.ts';
import { Hero, StatCard, SkeletonCards, SearchPill } from '../ui/Premium.tsx';
import { btnStyle } from '../ui/Kit.tsx';
import { Ico, Label } from '../ui/Icon.tsx';
import { Pill } from '../ui/Pro.tsx';
import { CityPicks } from '../ui/CityPicks.tsx';
import { CondEditor, TypeCondEditor, condForm, typeForms, fromF, ageBad, condShort, type OfferCond, type TypeConds, type Kind } from './PartnerCond.tsx';

// « PARTENAIRES » : Houari, Karim… et tout ce qu'ils proposent (véhicules, immobilier, services, activités),
// avec photos, prix payé au partenaire, prix client et marge. Un véhicule « dans le PARC » se met à jour partout.

type OfferType = 'vehicle' | 'property' | 'service' | 'activity' | 'other';
interface Offer {
  id: string; type: OfferType; title: string; description?: string; photos: string[];
  owner_price: number | null; client_price: number | null; unit: string; currency: 'EUR' | 'DZD';
  capacity?: number | null; location?: string; conditions?: string; available: boolean;
  car_id?: string | null; property_id?: string | null; cond?: OfferCond | null;
  commission_pct?: number | null; pct_from_partner?: boolean;
  sales?: Array<{ id: string; d: string; qty: number; client: number; owner: number; kouider: number; currency: 'EUR' | 'DZD'; eur: number; paid?: boolean }>;
}
type Bilan = { sales: number; byCur: Record<string, { client: number; owner: number; kouider: number; owed: number }>; eur: number };
type Debt = { partner: string; id: string; EUR: number; DZD: number; sales: number };
interface Partner {
  id: string; name: string; role?: string; status: string; phone?: string; whatsapp?: string; email?: string; city?: string; address?: string;
  payment_terms?: string; commission_pct?: number | null; deposit?: string; contract?: string; since?: string; rating?: number | null; notes?: string;
  photo?: string; nickname?: string; share_karim?: boolean; show_karim?: boolean; cond?: TypeConds;
  offers: Offer[]; stats: { offers: number; byType: Partial<Record<OfferType, number>>; avgMarginPct: number | null; bilan?: Bilan };
}

const C = {
  bg: 'var(--dz-bg)', surface: 'var(--dz-surface)', surface2: 'var(--dz-surface2)', border: 'rgba(var(--dz-ink-rgb),0.16)',
  accent: '#2f5bff', gold: '#b86e00', green: '#0a9a5e', red: '#e0304f', text: 'var(--dz-text)', muted: 'var(--dz-muted)',
  font: '"Geist", Inter, -apple-system, sans-serif',
};
const TYPES: Array<{ id: OfferType; icon: string; label: string; unit: string }> = [
  { id: 'vehicle', icon: '🚗', label: 'Véhicule', unit: 'jour' },
  { id: 'property', icon: '🏠', label: 'Immobilier', unit: 'nuit' },
  { id: 'service', icon: '🛎️', label: 'Service', unit: 'prestation' },
  { id: 'activity', icon: '🌊', label: 'Activité', unit: 'personne' },
  { id: 'other', icon: '📦', label: 'Autre', unit: 'prestation' },
];
const UNITS = ['jour', 'nuit', 'semaine', 'mois', 'personne', 'heure', 'prestation', 'trajet'];
const STATUSES = ['actif', 'en discussion', 'en pause', 'terminé'];
const STATUS_COL: Record<string, string> = { actif: C.green, 'en discussion': C.gold, 'en pause': C.muted, terminé: C.red };
const tInfo = (t: OfferType) => TYPES.find(x => x.id === t) ?? TYPES[4]!;
const money = (n: number | null | undefined, cur: string) => (n == null || !Number.isFinite(n) ? '—' : `${(cur === 'DZD' ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('fr-FR')} ${cur === 'DZD' ? 'DA' : '€'}`);
const btn = (bg: string, color: string) => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '9px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: C.font } as const);
const input = { width: '100%', boxSizing: 'border-box' as const, background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 12px', color: C.text, fontSize: 16, fontFamily: C.font, outline: 'none' };
const label = { fontSize: 16, color: C.muted, fontWeight: 600, margin: '10px 0 4px', display: 'block' } as const;
const waLink = (n: string) => `https://wa.me/${n.replace(/\D/g, '')}`;

/** Photo du téléphone → JPEG ≤ 1600 px (évite d'envoyer 5 Mo par photo). */
async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(1, 1600 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

type PartnerForm = Partial<Record<'name' | 'role' | 'status' | 'phone' | 'whatsapp' | 'email' | 'city' | 'address' | 'payment_terms' | 'commission_pct' | 'deposit' | 'contract' | 'since' | 'rating' | 'notes' | 'nickname' | 'photo' | 'share_karim' | 'show_karim', string>>;
type OfferForm = { type: OfferType; title: string; description: string; owner_price: string; client_price: string; unit: string; currency: 'EUR' | 'DZD';
  capacity: string; location: string; conditions: string; available: boolean; add_to_fleet: boolean; publish_site: boolean; category: string; fuel: string; transmission: string;
  // 04/12 : « mon % sur le prix client » (prix partenaire calculé seul), prix fixe partenaire, ou « c'est à moi » (100 %)
  mode: 'pct' | 'marge' | 'moi'; pct: string };
const EMPTY_OFFER: OfferForm = { type: 'vehicle', title: '', description: '', owner_price: '', client_price: '', unit: 'jour', currency: 'EUR', capacity: '', location: '', conditions: '', available: true, add_to_fleet: true, publish_site: false, category: 'citadine', fuel: '', transmission: '', mode: 'pct', pct: '' };
const nz = (v: string) => Number(v.replace(',', '.').replace(/\s/g, ''));
const townOf = (p: Partner) => { const c = p.city?.trim() || 'Oran'; return c[0]!.toUpperCase() + c.slice(1); };
const offerMode = (o: Offer, p: Partner): Pick<OfferForm, 'mode' | 'pct'> => {
  const pct = o.commission_pct ?? (o.pct_from_partner ? p.commission_pct ?? null : null);
  return pct === 100 ? { mode: 'moi', pct: '100' } : pct != null ? { mode: 'pct', pct: String(pct) } : { mode: 'marge', pct: '' };
};
const newOffer = (p: Partner): OfferForm => ({ ...EMPTY_OFFER, mode: 'pct', pct: p.commission_pct != null ? String(p.commission_pct) : '20' });

export default function PartnersScreen({ actor = 'kouider' }: { actor?: string }) {
  const isKarim = actor === 'karim';
  const hideShare = isKarim || !getAssoc().active;   // 30/11 : associé inactif → aucun choix de partage 50/50 // 29/11 : Karim ajoute des partenaires (toujours partagés) mais ne voit pas le réglage de partage
  const [list, setList] = useState<Partner[] | null>(null);
  const [q, setQ] = useState('');
  // 19/12 : ouvert depuis une ville (page AGENCES) → directement sur la fiche du partenaire
  const [openId, setOpenId] = useState<string | null>(() => { const id = sessionStorage.getItem('dz:partner'); sessionStorage.removeItem('dz:partner'); return id; });
  const [town, setTown] = useState('');
  const [filter, setFilter] = useState<OfferType | 'all'>('all');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [pForm, setPForm] = useState<{ id?: string; f: PartnerForm; cond?: Record<Kind, Record<string, string>> } | null>(null);
  const [oForm, setOForm] = useState<{ id?: string; f: OfferForm; photos: string[]; cond?: Record<string, string> } | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [sell, setSell] = useState<{ o: Offer; qty: string; total: string; date: string } | null>(null);
  const [debts, setDebts] = useState<Debt[]>([]);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const load = useCallback(async () => {
    try { setList((await apiFetch<{ partners: Partner[] }>('/api/partners')).partners); } catch (e) { say(`❌ ${errText(e)}`); setList(l => l ?? []); }
    if (!isKarim) apiFetch<{ debts: Debt[] }>('/api/partners/debts').then(r => setDebts(r.debts)).catch(() => {});
  }, []);
  useEffect(() => { void load(); }, [load]);

  const p = list?.find(x => x.id === openId) ?? null;
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (list ?? []).filter(x => (!town || townOf(x) === town) && (!n || [x.name, x.role, x.city, ...x.offers.map(o => o.title)].some(v => v?.toLowerCase().includes(n))));
  }, [list, q, town]);
  const towns = useMemo(() => [...new Set((list ?? []).map(townOf))].sort(), [list]);
  const totals = useMemo(() => {
    const offers = (list ?? []).flatMap(x => x.offers);
    const m = offers.filter(o => o.client_price && o.owner_price != null).map(o => (o.client_price! - o.owner_price!) / o.client_price! * 100);
    return { partners: list?.length ?? 0, offers: offers.length, margin: m.length ? Math.round(m.reduce((a, b) => a + b, 0) / m.length) : null };
  }, [list]);

  const savePartner = async () => {
    if (!pForm) return;
    if (!pForm.f.name?.trim()) { say('❌ Le nom est obligatoire'); return; }
    const pc = pForm.cond ?? typeForms(); if (Object.values(pc).some(ageBad)) { say('❌ L\'âge doit être entre 18 et 80 ans'); return; }
    setBusy(true);
    try {
      const body = { ...pForm.f, share_karim: pForm.f.share_karim === 'true', show_karim: pForm.f.show_karim === 'true', commission_pct: pForm.f.commission_pct ? Number(pForm.f.commission_pct) : null, rating: pForm.f.rating ? Number(pForm.f.rating) : null, cond: Object.fromEntries(Object.entries(pc).map(([k, v]) => [k, fromF(v)])) };
      const r = await apiFetch<{ partner: Partner }>(pForm.id ? `/api/partners/${pForm.id}` : '/api/partners', { method: pForm.id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      say('✅ Partenaire enregistré'); setPForm(null); await load(); setOpenId(r.partner.id);
    } catch (e) { say(`❌ ${errText(e)}`); } finally { setBusy(false); }
  };
  const removePartner = async (x: Partner) => {
    if (!(await askOk(`Retirer ${x.name} de tes partenaires ? (ses voitures/biens restent sur le site)`))) return;
    try { await apiFetch(`/api/partners/${x.id}`, { method: 'DELETE' }); setOpenId(null); say('🗑️ Retiré'); await load(); } catch (e) { say(`❌ ${errText(e)}`); }
  };
  const saveOffer = async () => {
    if (!p || !oForm) return;
    const f = oForm.f;
    if (!f.title.trim()) { say('❌ Donne un nom à l\'offre'); return; }
    const oc = oForm.cond ?? condForm(); if (ageBad(oc)) { say('❌ L\'âge doit être entre 18 et 80 ans'); return; }
    setBusy(true);
    try {
      const body = {
        type: f.type, title: f.title, description: f.description, unit: f.unit, currency: f.currency, location: f.location, conditions: f.conditions, available: f.available, cond: Object.keys(fromF(oc)).length ? fromF(oc) : null,
        client_price: f.client_price === '' ? null : nz(f.client_price),
        // % : on n'envoie pas de prix partenaire, le serveur le calcule ; même % que la fiche partenaire (nouvelle offre) → elle le suit
        ...(f.mode === 'marge' ? { owner_price: f.owner_price === '' ? null : nz(f.owner_price), ...(oForm.id ? { commission_pct: null } : {}) }
          : f.mode === 'moi' ? { commission_pct: 100 }
          : !oForm.id && p.commission_pct != null && nz(f.pct) === p.commission_pct ? {}
          : { commission_pct: f.pct === '' ? null : nz(f.pct) }),
        capacity: f.capacity === '' ? null : Number(f.capacity), photos: oForm.photos,
        ...(!oForm.id && f.type === 'vehicle' ? { add_to_fleet: f.add_to_fleet, category: f.category, fuel: f.fuel, transmission: f.transmission, seats: f.capacity ? Number(f.capacity) : undefined } : {}),
        ...(!oForm.id && f.type === 'property' ? { publish_site: f.publish_site } : {}),
      };
      await apiFetch(oForm.id ? `/api/partners/${p.id}/offers/${oForm.id}` : `/api/partners/${p.id}/offers`, { method: oForm.id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      say('✅ Offre enregistrée'); setOForm(null); await load();
    } catch (e) { say(`❌ ${errText(e)}`); } finally { setBusy(false); }
  };
  const removeOffer = async (o: Offer) => {
    if (!p) return;
    const linked = o.car_id || o.property_id;
    const alsoSite = linked ? await askChoice(`Retirer aussi « ${o.title} » du ${o.car_id ? 'PARC et du site' : 'site'} ?`, { ok: 'Enlever partout', no: 'Garder sur le site' }) : false;
    if (alsoSite === null) return;
    if (!linked && !(await askOk(`Retirer « ${o.title} » ?`))) return;
    try { const r = await apiFetch<{ note?: string }>(`/api/partners/${p.id}/offers/${o.id}${alsoSite ? '?remove_linked=1' : ''}`, { method: 'DELETE' }); say(r.note ? `⚠️ ${r.note}` : '🗑️ Offre retirée'); await load(); } catch (e) { say(`❌ ${errText(e)}`); }
  };
  const addPhotos = async (o: Offer, files: FileList | null) => {
    if (!p || !files?.length) return;
    setBusy(true);
    try {
      const photos = await Promise.all(Array.from(files).slice(0, 10).map(compress));
      await apiFetch(`/api/partners/${p.id}/offers/${o.id}`, { method: 'PATCH', body: JSON.stringify({ photos }) });
      say(`✅ ${photos.length} photo(s) ajoutée(s)${o.car_id ? ' (aussi dans le PARC et sur le site)' : ''}`); await load();
    } catch (e) { say(`❌ ${errText(e)}`); } finally { setBusy(false); }
  };
  const pickFormPhotos = async (files: FileList | null) => {
    if (!files?.length || !oForm) return;
    const photos = await Promise.all(Array.from(files).slice(0, 10).map(compress));
    setOForm(s => s && { ...s, photos: [...s.photos, ...photos].slice(0, 15) });
  };

  const page = { height: '100%', overflowY: 'auto' as const, WebkitOverflowScrolling: 'touch' as const, background: C.bg, color: C.text, fontFamily: C.font, paddingBottom: 110 };

  // ── Formulaire partenaire ──
  if (pForm) {
    const f = pForm.f;
    const set = (k: keyof PartnerForm) => (e: { target: { value: string } }) => setPForm(s => s && { ...s, f: { ...s.f, [k]: e.target.value } });
    const field = (k: keyof PartnerForm, l: string, ph = '', type = 'text') => (
      <div><span style={label}>{l}</span><input value={f[k] ?? ''} onChange={set(k)} placeholder={ph} type={type} style={input} /></div>
    );
    return (
      <div style={page}>
        <div style={{ padding: '18px 16px' }}>
          <button onClick={() => setPForm(null)} style={btn('transparent', C.muted)}>← Annuler</button>
          <h2 style={{ margin: '10px 0 4px', fontSize: 20 }}>{pForm.id ? `Modifier ${f.name ?? ''}` : 'Nouveau partenaire'}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 10 }}>
            <label style={{ cursor: 'pointer', position: 'relative' }}>
              {f.photo
                ? <img src={f.photo} alt="" style={{ width: 84, height: 84, borderRadius: 42, objectFit: 'cover', display: 'block' }} />
                : <div style={{ width: 84, height: 84, borderRadius: 42, background: C.surface2, border: `1px dashed ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30 }}>📷</div>}
              <input type="file" accept="image/*" hidden onChange={async e => { const file = e.target.files?.[0]; if (file) { const ph = await compress(file); setPForm(x => x && { ...x, f: { ...x.f, photo: ph } }); } }} />
            </label>
            <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.4 }}>Touche pour mettre sa photo,<br />pour reconnaître qui est qui.</div>
          </div>
          {field('name', 'Nom *', 'Ex : Samir Auto')}
          {field('nickname', 'Surnom / comment tu l\'appelles', 'Ex : Samir le proprio')}
          {!hideShare && <Toggle on={f.share_karim === 'true'} onClick={() => setPForm(x => x && { ...x, f: { ...x.f, share_karim: x.f.share_karim === 'true' ? 'false' : 'true' } })}
            text={f.share_karim === 'true' ? `🤝 ${getAssoc().name} le voit, bénéfice partagé 50/50` : `👤 Bénéfice à moi seul (pas de partage avec ${getAssoc().name})`} />}
          {!hideShare && f.share_karim !== 'true' && <Toggle on={f.show_karim === 'true'} onClick={() => setPForm(x => x && { ...x, f: { ...x.f, show_karim: x.f.show_karim === 'true' ? 'false' : 'true' } })}
            text={f.show_karim === 'true' ? `👁️ ${getAssoc().name} voit et gère ses voitures (le bénéfice reste à moi)` : `🔒 ${getAssoc().name} ne voit pas ses voitures ni leurs locations`} />}
          {field('role', 'Ce qu\'il fait', 'Loueur de voitures, agent immobilier, excursions…')}
          <span style={label}>Statut</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {STATUSES.map(s => <button key={s} onClick={() => setPForm(x => x && { ...x, f: { ...x.f, status: s } })} style={{ ...btn((f.status ?? 'actif') === s ? `${STATUS_COL[s]}33` : C.surface2, (f.status ?? 'actif') === s ? STATUS_COL[s]! : C.muted), border: `1px solid ${(f.status ?? 'actif') === s ? STATUS_COL[s] : C.border}` }}>{s}</button>)}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {field('phone', 'Téléphone', '+213…', 'tel')}
            {field('whatsapp', 'WhatsApp', '+213…', 'tel')}
          </div>
          {field('email', 'Email', '', 'email')}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {field('city', 'Ville', 'Oran')}
            {field('since', 'Partenaire depuis', '2026')}
          </div>
          <CityPicks actor={actor} value={f.city ?? ''} onPick={c => setPForm(x => x && { ...x, f: { ...x.f, city: c } })} />
          {field('address', 'Adresse')}
          {field('payment_terms', 'Comment il est payé', 'Cash à la fin de chaque location, virement…')}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {field('commission_pct', 'Commission (%)', 'si à la commission', 'number')}
            {field('deposit', 'Caution / garantie', '')}
          </div>
          {field('contract', 'Contrat / accord', 'Écrit, oral, durée…')}
          <span style={label}>Note de confiance</span>
          <div style={{ display: 'flex', gap: 4 }}>
            {[1, 2, 3, 4, 5].map(n => <button key={n} onClick={() => setPForm(x => x && { ...x, f: { ...x.f, rating: String(n) } })} style={{ ...btn('transparent', Number(f.rating ?? 0) >= n ? C.gold : C.muted), fontSize: 22, padding: '2px 4px' }}>★</button>)}
          </div>
          <span style={label}>Conditions de ce partenaire</span>
          <TypeCondEditor value={pForm.cond ?? typeForms()} onChange={c => setPForm(x => x && { ...x, cond: c })} kinds={(pForm.id ? [...new Set(list?.find(x => x.id === pForm.id)?.offers.map(o => o.type) ?? [])] : []) as Kind[]} />
          <span style={label}>Notes (ce qu'il propose, ce qu'il faut savoir…)</span>
          <textarea value={f.notes ?? ''} onChange={set('notes')} rows={4} style={{ ...input, resize: 'vertical' }} />
          <button onClick={() => void savePartner()} disabled={busy} style={{ ...btn(C.accent, '#ffffff'), width: '100%', marginTop: 16, padding: 13, fontSize: 14 }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
        {toast && <Toast text={toast} />}
      </div>
    );
  }

  // ── Formulaire offre ──
  if (oForm && p) {
    const f = oForm.f;
    const set = <K extends keyof OfferForm>(k: K, v: OfferForm[K]) => setOForm(s => s && { ...s, f: { ...s.f, [k]: v } });
    const cli = nz(f.client_price), pctN = f.mode === 'moi' ? 100 : nz(f.pct);
    const own = f.mode === 'marge' ? nz(f.owner_price) : f.client_price !== '' && f.pct !== '' || f.mode === 'moi' ? Math.round(cli * (1 - pctN / 100) * 100) / 100 : NaN;
    const margin = f.client_price !== '' && cli > 0 && Number.isFinite(own) && (f.mode !== 'marge' || f.owner_price !== '') ? cli - own : null;
    return (
      <div style={page}>
        <div style={{ padding: '18px 16px' }}>
          <button onClick={() => setOForm(null)} style={btn('transparent', C.muted)}>← Annuler</button>
          <h2 style={{ margin: '10px 0 4px', fontSize: 20 }}>{oForm.id ? 'Modifier l\'offre' : `Nouvelle offre — ${p.name}`}</h2>
          {!oForm.id && <>
            <span style={label}>Type</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {TYPES.map(t => <button key={t.id} onClick={() => setOForm(s => s && { ...s, f: { ...s.f, type: t.id, unit: t.unit } })} style={{ ...btn(f.type === t.id ? `color-mix(in srgb, ${C.accent} 15%, transparent)` : C.surface2, f.type === t.id ? C.accent : C.muted), border: `1px solid ${f.type === t.id ? C.accent : C.border}` }}><Label size={15}>{`${t.icon} ${t.label}`}</Label></button>)}
            </div>
          </>}
          <span style={label}>Nom *</span>
          <input value={f.title} onChange={e => set('title', e.target.value)} placeholder={f.type === 'vehicle' ? 'Clio 5' : f.type === 'property' ? 'Villa Aïn Turck 4 chambres' : f.type === 'activity' ? 'Tournée sur la corniche' : 'Chauffeur aéroport'} style={input} />
          <span style={label}>Description</span>
          <textarea value={f.description} onChange={e => set('description', e.target.value)} rows={3} style={{ ...input, resize: 'vertical' }} />
          <span style={label}>Comment tu gagnes ?</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
            {([['pct', 'Mon %', 'sur le prix client'], ['marge', 'Prix fixe', 'je paie X au partenaire'], ['moi', 'À moi', '100 % pour moi']] as const).map(([m, t, sub]) => (
              <button key={m} onClick={() => set('mode', m)} style={{ ...btn(f.mode === m ? `color-mix(in srgb, ${C.accent} 15%, transparent)` : C.surface2, f.mode === m ? C.accent : C.muted), border: `1px solid ${f.mode === m ? C.accent : C.border}`, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 4px' }}>
                <span style={{ fontWeight: 800, fontSize: 14 }}>{t}</span><span style={{ fontSize: 11, fontWeight: 500 }}>{sub}</span>
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: f.mode === 'moi' ? '1fr' : '1fr 1fr', gap: 8 }}>
            <div><span style={label}>Le client paie</span><input value={f.client_price} onChange={e => set('client_price', e.target.value)} inputMode="decimal" placeholder={f.currency === 'DZD' ? '8000' : '42'} style={input} /></div>
            {f.mode === 'pct' && <div><span style={label}>Ma part (%)</span><input value={f.pct} onChange={e => set('pct', e.target.value)} inputMode="decimal" placeholder="20" style={input} /></div>}
            {f.mode === 'marge' && <div><span style={label}>Je paie au partenaire</span><input value={f.owner_price} onChange={e => set('owner_price', e.target.value)} inputMode="decimal" placeholder="30" style={input} /></div>}
          </div>
          {f.mode === 'pct' && p.commission_pct != null && <div style={{ fontSize: 11.5, color: C.muted, marginTop: 4 }}>Par défaut chez {p.name} : {p.commission_pct} % (si tu changes sa commission, cette offre suit).</div>}
          {margin != null && (
            <div style={{ marginTop: 8, padding: '10px 12px', borderRadius: 10, background: margin > 0 ? `color-mix(in srgb, ${C.green} 10%, transparent)` : `color-mix(in srgb, ${C.red} 10%, transparent)`, color: margin > 0 ? C.green : C.red, fontSize: 13, fontWeight: 700, lineHeight: 1.5 }}>
              Ton bénéfice : {money(margin, f.currency)} par {f.unit} ({Math.round(margin / cli * 100)} %){margin <= 0 ? ' — tu perds de l\'argent' : ''}
              {f.mode !== 'moi' && <div style={{ fontWeight: 600, color: C.muted }}>{p.name} reçoit {money(own, f.currency)} par {f.unit}{f.mode === 'pct' ? ' (calculé tout seul)' : ''}</div>}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 8 }}>
            <div><span style={label}>Par</span>
              <select value={UNITS.includes(f.unit) ? f.unit : 'autre'} onChange={e => set('unit', e.target.value === 'autre' ? '' : e.target.value)} style={input}>
                {UNITS.map(u => <option key={u} value={u}>{u}</option>)}<option value="autre">autre…</option>
              </select>
              {!UNITS.includes(f.unit) && <input value={f.unit} onChange={e => set('unit', e.target.value)} placeholder="ex. demi-journée" style={{ ...input, marginTop: 6 }} />}
            </div>
            <div><span style={label}>Devise</span>
              <select value={f.currency} onChange={e => set('currency', e.target.value as 'EUR' | 'DZD')} style={input}><option value="EUR">€ euros</option><option value="DZD">DA dinars</option></select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 8 }}>
            <div><span style={label}>{f.type === 'vehicle' ? 'Places' : 'Capacité (pers.)'}</span><input value={f.capacity} onChange={e => set('capacity', e.target.value)} inputMode="numeric" style={input} /></div>
            <div><span style={label}>Lieu</span><input value={f.location} onChange={e => set('location', e.target.value)} placeholder="Oran, Aïn Turck…" style={input} /></div>
          </div>
          <span style={label}>Conditions de cette offre</span>
          <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.45, margin: '2px 0 8px' }}>Vide = conditions de {p?.name ?? 'ce partenaire'} pour ce type{condShort(p?.cond?.[f.type as Kind], f.type as Kind) ? ` (${condShort(p?.cond?.[f.type as Kind], f.type as Kind)})` : ', sinon celles de la ville'}.</div>
          <CondEditor kind={f.type as Kind} value={oForm.cond ?? condForm()} onChange={c => setOForm(x => x && { ...x, cond: c })} inherit={p?.cond?.[f.type as Kind]} from="Partenaire" />
          <span style={label}>Précisions (horaires, ce qui est inclus…)</span>
          <input value={f.conditions} onChange={e => set('conditions', e.target.value)} style={input} />
          {!oForm.id && f.type === 'vehicle' && <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div><span style={label}>Catégorie</span><select value={f.category} onChange={e => set('category', e.target.value)} style={input}>{['citadine', 'berline', 'SUV', 'familiale', 'utilitaire', 'premium'].map(c => <option key={c}>{c}</option>)}</select></div>
              <div><span style={label}>Carburant</span><select value={f.fuel} onChange={e => set('fuel', e.target.value)} style={input}><option value="">—</option>{['essence', 'diesel', 'hybride', 'électrique'].map(c => <option key={c}>{c}</option>)}</select></div>
              <div><span style={label}>Boîte</span><select value={f.transmission} onChange={e => set('transmission', e.target.value)} style={input}><option value="">—</option><option>manuelle</option><option>automatique</option></select></div>
            </div>
            <Toggle on={f.add_to_fleet} onClick={() => set('add_to_fleet', !f.add_to_fleet)} text={townOf(p) === 'Oran' ? 'Ajouter au PARC et sur le site (louable tout de suite)' : `Ajouter au PARC, pour ${townOf(p)} (sur le site quand la ville est ouverte)`} />
          </>}
          {!oForm.id && f.type === 'property' && <Toggle on={f.publish_site} onClick={() => set('publish_site', !f.publish_site)} text="Publier sur le site (page Immobilier, au prix client)" />}
          <Toggle on={f.available} onClick={() => set('available', !f.available)} text="Disponible" />
          <span style={label}>Photos {oForm.id ? '(ajoutées à celles déjà enregistrées)' : ''}</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {oForm.photos.map((ph, i) => (
              <div key={i} style={{ position: 'relative' }}>
                <img src={ph} alt="" style={{ width: 70, height: 70, objectFit: 'cover', borderRadius: 10 }} />
                <button aria-label="Fermer" onClick={() => setOForm(s => s && { ...s, photos: s.photos.filter((_, j) => j !== i) })} style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, border: 'none', background: C.red, color: 'var(--dz-text)', fontSize: 12, cursor: 'pointer' }}>×</button>
              </div>
            ))}
            <label style={{ width: 70, height: 70, borderRadius: 10, border: `1px dashed ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 26, cursor: 'pointer' }}>
              +<input type="file" accept="image/*" multiple hidden onChange={e => void pickFormPhotos(e.target.files)} />
            </label>
          </div>
          <button onClick={() => void saveOffer()} disabled={busy} style={{ ...btn(C.accent, '#ffffff'), width: '100%', marginTop: 18, padding: 13, fontSize: 14 }}>{busy ? 'Envoi…' : 'Enregistrer l\'offre'}</button>
        </div>
        {toast && <Toast text={toast} />}
      </div>
    );
  }

  // ── Fiche d'un partenaire ──
  if (p) {
    const offers = p.offers.filter(o => filter === 'all' || o.type === filter);
    const infos: Array<[string, string | undefined]> = [
      ['📍', [p.address, p.city].filter(Boolean).join(', ')], ['💳', p.payment_terms && `Paiement : ${p.payment_terms}`],
      ['％', p.commission_pct != null ? `Commission : ${p.commission_pct} %` : undefined], ['🔒', p.deposit && `Caution : ${p.deposit}`],
      ['📝', p.contract && `Accord : ${p.contract}`], ['📅', p.since && `Partenaire depuis ${p.since}`], ['✉️', p.email],
    ];
    return (
      <div style={page}>
        <div style={{ padding: '16px 16px 4px' }}>
          <button onClick={() => { setOpenId(null); setFilter('all'); }} style={btn('transparent', C.muted)}>← Partenaires</button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
            <Avatar name={p.name} photo={p.photo} big onClick={p.photo ? () => setZoom(p.photo!) : undefined} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 21, fontWeight: 800 }}>{p.name} {p.rating ? <span style={{ color: C.gold, fontSize: 14 }}>{'★'.repeat(p.rating)}</span> : null}</div>
              {p.nickname && <div style={{ fontSize: 13.5, fontWeight: 600 }}>« {p.nickname} »</div>}
              <div style={{ color: C.muted, fontSize: 13 }}>{p.role || '—'} · <span style={{ color: STATUS_COL[p.status] ?? C.muted }}>{p.status}</span></div>
              {!hideShare && <div style={{ marginTop: 5 }}><Badge text={p.share_karim === true ? `🤝 50/50 avec ${getAssoc().name}` : p.show_karim ? `👁️ ${getAssoc().name} le voit, bénéfice à toi` : `🔒 À toi seul, ${getAssoc().name} ne le voit pas`} color={p.share_karim === true ? C.green : C.gold} /></div>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
            {p.phone && <a href={`tel:${p.phone}`} style={{ ...btn(C.surface2, C.text), textDecoration: 'none' }}><Ico e="📞" />Appeler</a>}
            {(p.whatsapp || p.phone) && <a href={waLink(p.whatsapp || p.phone!)} target="_blank" rel="noreferrer" style={{ ...btn('#0a9a5e22', '#25D366'), textDecoration: 'none' }}>WhatsApp</a>}
            <button onClick={() => setPForm({ id: p.id, f: Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean').map(([k, v]) => [k, String(v)])) as PartnerForm, cond: typeForms(p.cond) })} style={btn(C.surface2, C.accent)}><Ico e="✏️" />Modifier</button>
            {!isKarim && <button onClick={() => void removePartner(p)} style={btn(C.surface2, C.red)}>🗑️</button>}
          </div>
          {(infos.some(([, v]) => v) || p.notes) && (
            <div style={{ marginTop: 12, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, fontSize: 13, lineHeight: 1.55 }}>
              {infos.filter(([, v]) => v).map(([i, v]) => <div key={i}>{i} {v}</div>)}
              {p.notes && <div style={{ marginTop: 6, color: C.muted, whiteSpace: 'pre-wrap' }}>{p.notes}</div>}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 12 }}>
            <StatCard icon="📦" value={String(p.stats.offers)} label="offres" />
            <StatCard icon="💰" value={p.stats.avgMarginPct != null ? `${p.stats.avgMarginPct} %` : '—'} label="marge moy." color={C.green} />
            <StatCard icon="🚗" value={String(p.offers.filter(o => o.car_id).length)} label="dans le parc" color={C.gold} />
          </div>
          {!isKarim && p.stats.bilan && p.stats.bilan.sales > 0 && (() => {
            const b = p.stats.bilan!; const owed = Object.entries(b.byCur).filter(([, v]) => v.owed > 0);
            return (
              <div style={{ marginTop: 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, fontSize: 13, lineHeight: 1.6 }}>
                <div style={{ fontWeight: 800 }}>{b.sales} vente{b.sales > 1 ? 's' : ''} notée{b.sales > 1 ? 's' : ''} · ton bénéfice ≈ <span style={{ color: C.green }}>{money(b.eur, 'EUR')}</span></div>
                {Object.entries(b.byCur).map(([c, v]) => <div key={c} style={{ color: C.muted }}>Clients {money(v.client, c as 'EUR' | 'DZD')} · {p.name} {money(v.owner, c as 'EUR' | 'DZD')} · toi {money(v.kouider, c as 'EUR' | 'DZD')}</div>)}
                {owed.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: C.red, fontWeight: 700, flex: 1 }}>À lui donner : {owed.map(([c, v]) => money(v.owed, c as 'EUR' | 'DZD')).join(' + ')}</span>
                  <button onClick={async () => { try { await apiFetch(`/api/partners/${p.id}/paid`, { method: 'POST', body: '{}' }); say(`✅ ${p.name} payé`); await load(); } catch (e) { say(`❌ ${errText(e)}`); } }} style={btn(C.surface2, C.green)}>✓ J'ai payé</button>
                </div>}
              </div>
            );
          })()}
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '14px 0 4px', paddingBottom: 4 }}>
            {[{ id: 'all' as const, icon: '✨', label: 'Tout' }, ...TYPES].filter(t => t.id === 'all' || p.stats.byType[t.id as OfferType]).map(t => (
              <button key={t.id} onClick={() => setFilter(t.id)} style={{ ...btn(filter === t.id ? `${C.accent}26` : C.surface2, filter === t.id ? C.accent : C.muted), whiteSpace: 'nowrap', flexShrink: 0 }}>
                <Label size={15}>{`${t.icon} ${t.label}${t.id !== 'all' ? ` ${p.stats.byType[t.id as OfferType]}` : ''}`}</Label>
              </button>
            ))}
          </div>
        </div>
        <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button onClick={() => setOForm({ f: newOffer(p), photos: [] })} style={{ ...btn(C.accent, '#ffffff'), padding: 12 }}>＋ Ajouter une offre (véhicule, bien, service, activité…)</button>
          {offers.map(o => {
            const t = tInfo(o.type);
            const m = o.client_price != null && o.owner_price != null ? o.client_price - o.owner_price : null;
            return (
              <div key={o.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, overflow: 'hidden', opacity: o.available ? 1 : 0.6 }}>
                {o.photos.length > 0 && (
                  <div style={{ display: 'flex', gap: 4, overflowX: 'auto' }}>
                    {o.photos.map(ph => <img key={ph} src={ph} alt="" onClick={() => setZoom(ph)} style={{ height: 130, minWidth: o.photos.length > 1 ? '70%' : '100%', objectFit: 'cover', cursor: 'zoom-in' }} />)}
                  </div>
                )}
                <div style={{ padding: 12 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                    <Badge text={`${t.icon} ${t.label}`} color={C.accent} />
                    {(() => { const m = offerMode(o, p); return m.mode === 'moi' ? <Badge text="À toi 100 %" color={C.green} /> : m.mode === 'pct' ? <Badge text={`Ta part ${m.pct} %`} color={C.green} /> : null; })()}
                    {o.car_id && <Badge text="Dans le PARC" color={C.gold} />}
                    {o.property_id && <Badge text="Sur le site" color={C.gold} />}
                    {!o.available && <Badge text="Indisponible" color={C.red} />}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{o.title}</div>
                  {o.description && <div style={{ color: C.muted, fontSize: 12.5, marginTop: 2 }}>{o.description}</div>}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginTop: 10 }}>
                    <Price lab="Je paie" val={money(o.owner_price, o.currency)} />
                    <Price lab="Client paie" val={money(o.client_price, o.currency)} />
                    <Price lab="Ma marge" val={m != null ? `${money(m, o.currency)}${o.client_price ? ` · ${Math.round(m / o.client_price * 100)}%` : ''}` : '—'} color={m == null ? C.muted : m > 0 ? C.green : C.red} />
                  </div>
                  {(o.sales?.length ?? 0) > 0 && <div style={{ fontSize: 12, marginTop: 6, color: C.green, fontWeight: 700 }}>{o.sales!.length} vente{o.sales!.length > 1 ? 's' : ''} · ton bénéfice {money(o.sales!.reduce((a, x) => a + x.kouider, 0), o.currency)}</div>}
                  <div style={{ color: C.muted, fontSize: 11.5, marginTop: 6 }}>par {o.unit}{o.capacity ? ` · ${o.capacity} ${o.type === 'vehicle' ? 'places' : 'pers.'}` : ''}{o.location ? ` · ${o.location}` : ''}{o.conditions ? ` · ${o.conditions}` : ''}</div>
                  {condShort({ ...p.cond?.[o.type as Kind], ...(o.cond ?? {}) }, o.type as Kind) && <div style={{ color: C.gold, fontSize: 11.5, marginTop: 4 }}>📋 {condShort({ ...p.cond?.[o.type as Kind], ...(o.cond ?? {}) }, o.type as Kind)}</div>}
                  <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                    <button onClick={() => setOForm({ id: o.id, photos: [], f: { ...EMPTY_OFFER, type: o.type, title: o.title, description: o.description ?? '', owner_price: o.owner_price != null ? String(o.owner_price) : '', client_price: o.client_price != null ? String(o.client_price) : '', unit: o.unit, currency: o.currency, capacity: o.capacity != null ? String(o.capacity) : '', location: o.location ?? '', conditions: o.conditions ?? '', available: o.available, ...offerMode(o, p) }, cond: condForm(o.cond) })} style={btn(C.surface2, C.accent)}><Ico e="✏️" />Modifier</button>
                    {!isKarim && <button onClick={() => setSell({ o, qty: '1', total: '', date: ymdBxl() })} style={btn(`color-mix(in srgb, ${C.green} 14%, transparent)`, C.green)}>💰 Vendre</button>}
                    <label style={{ ...btn(C.surface2, C.text), display: 'inline-block' }}><Ico e="📷" />Photos<input type="file" accept="image/*" multiple hidden onChange={e => void addPhotos(o, e.target.files)} /></label>
                    <button onClick={() => void removeOffer(o)} style={btn(C.surface2, C.red)}>🗑️</button>
                  </div>
                </div>
              </div>
            );
          })}
          {!offers.length && <div style={{ color: C.muted, textAlign: 'center', padding: 24, fontSize: 13 }}>Aucune offre pour l'instant.</div>}
        </div>
        {sell && (() => {
          const o = sell.o, m = offerMode(o, p), q = nz(sell.qty) || 1;
          const client = sell.total !== '' ? nz(sell.total) : (o.client_price ?? 0) * q;
          const owner = m.mode !== 'marge' ? client * (1 - nz(m.pct) / 100) : o.owner_price != null ? o.owner_price * q : NaN;
          const gain = client - owner;
          return (
            <div onClick={() => setSell(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 55, display: 'flex', alignItems: 'flex-end' }}>
              <div onClick={e => e.stopPropagation()} style={{ background: C.bg, width: '100%', borderRadius: '18px 18px 0 0', padding: '18px 16px 28px', color: C.text, fontFamily: C.font }}>
                <div style={{ fontWeight: 800, fontSize: 18 }}>💰 Vendre — {o.title}</div>
                <div style={{ color: C.muted, fontSize: 12.5 }}>Le bénéfice est calculé et noté dans Mon argent{o.currency === 'DZD' ? ' (DA → € au square)' : ''}.</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 8 }}>
                  <div><span style={label}>Combien de {o.unit}{/[sx]$/.test(o.unit) ? '' : 's'}</span><input value={sell.qty} onChange={e => setSell({ ...sell, qty: e.target.value })} inputMode="decimal" style={input} /></div>
                  <div><span style={label}>Total payé (si différent)</span><input value={sell.total} onChange={e => setSell({ ...sell, total: e.target.value })} inputMode="decimal" placeholder={money(client, o.currency)} style={input} /></div>
                </div>
                <span style={label}>Date</span><input type="date" value={sell.date} onChange={e => setSell({ ...sell, date: e.target.value })} style={input} />
                {Number.isFinite(gain) && client > 0 && <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: `color-mix(in srgb, ${C.green} 10%, transparent)`, fontSize: 13.5, lineHeight: 1.6 }}>
                  Client : <b>{money(client, o.currency)}</b>{m.mode !== 'moi' && <> · {p.name} : <b>{money(owner, o.currency)}</b></>}<br /><span style={{ color: C.green, fontWeight: 800 }}>Ton bénéfice : {money(gain, o.currency)}</span>
                </div>}
                <button disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { const r = await apiFetch<{ text: string }>(`/api/partners/${p.id}/offers/${o.id}/sell`, { method: 'POST', body: JSON.stringify({ qty: q, ...(sell.total !== '' ? { total: nz(sell.total) } : {}), date: sell.date }) }); setSell(null); say(r.text.split('\n').slice(-2).join(' · ')); await load(); }
                  catch (e) { say(`❌ ${errText(e)}`); } finally { setBusy(false); }
                }} style={{ ...btn(C.green, '#ffffff'), width: '100%', marginTop: 12, padding: 13 }}>Noter la vente</button>
              </div>
            </div>
          );
        })()}
        {zoom && <div onClick={() => setZoom(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><img src={zoom} alt="" style={{ maxWidth: '100%', maxHeight: '100%' }} /></div>}
        {busy && !sell && <Toast text="⏳ Envoi des photos…" />}
        {toast && <Toast text={toast} />}
      </div>
    );
  }

  // ── Liste ──
  return (
    <div style={page}>
      <Hero eyebrow="Dzaryx · Réseau" title="Partenaires" subtitle="Ceux avec qui tu travailles et tout ce qu'ils te proposent" accent={C.gold} />
      <div style={{ padding: '0 16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <StatCard icon="🤝" value={String(totals.partners)} label="partenaires" color={C.gold} />
          <StatCard icon="📦" value={String(totals.offers)} label="offres" />
          <StatCard icon="💰" value={totals.margin != null ? `${totals.margin} %` : '—'} label="marge moy." color={C.green} />
        </div>
        {debts.length > 0 && <div style={{ marginTop: 10, background: `color-mix(in srgb, ${C.red} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${C.red} 25%, transparent)`, borderRadius: 14, padding: 12, fontSize: 13, lineHeight: 1.6 }}>
          <div style={{ fontWeight: 800 }}>💸 À donner à tes partenaires</div>
          {debts.map(d => <button key={d.id} onClick={() => setOpenId(d.id)} style={{ display: 'block', background: 'none', border: 'none', padding: 0, color: C.text, fontFamily: C.font, fontSize: 13, cursor: 'pointer', textAlign: 'left' }}>• {d.partner} : <b>{[d.EUR ? money(d.EUR, 'EUR') : '', d.DZD ? money(d.DZD, 'DZD') : ''].filter(Boolean).join(' + ')}</b> ({d.sales} vente{d.sales > 1 ? 's' : ''})</button>)}
        </div>}
        <div style={{ margin: '12px 0' }}><SearchPill value={q} onChange={setQ} placeholder="Chercher un partenaire ou une offre…" /></div>
        {towns.length > 1 && <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 12 }}><Pill on={!town} onClick={() => setTown('')}>Toutes les villes</Pill>{towns.map(t => <Pill key={t} on={town === t} onClick={() => setTown(t)}>{t}</Pill>)}</div>}
        <button onClick={() => setPForm({ f: { status: 'actif', city: town || 'Oran' } })} style={{ ...btnStyle('primary'), width: '100%', minHeight: 50, fontSize: 15, marginBottom: 12 }}>＋ Nouveau partenaire</button>
        {list === null ? <SkeletonCards count={3} height={86} /> : shown.map(x => (
          <button key={x.id} onClick={() => setOpenId(x.id)} style={{ display: 'flex', gap: 12, alignItems: 'center', width: '100%', textAlign: 'left', background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, marginBottom: 10, cursor: 'pointer', color: C.text, fontFamily: C.font }}>
            <Avatar name={x.name} photo={x.photo || x.offers.find(o => o.photos.length)?.photos[0]} round={!!x.photo} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 16 }}>{x.name} <span style={{ fontSize: 11, color: STATUS_COL[x.status] ?? C.muted, fontWeight: 600 }}>● {x.status}</span></div>
              <div style={{ color: C.muted, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[x.nickname && `« ${x.nickname} »`, x.role, x.city].filter(Boolean).join(' · ') || '—'}</div>
              <div style={{ fontSize: 12, marginTop: 4 }}>
                {Object.entries(x.stats.byType).map(([t, n]) => `${tInfo(t as OfferType).icon} ${n}`).join('   ') || 'Aucune offre'}
                {x.stats.avgMarginPct != null && <span style={{ color: C.green, marginLeft: 8 }}>marge {x.stats.avgMarginPct} %</span>}
              </div>
            </div>
            <span style={{ color: C.muted, fontSize: 18 }}>›</span>
          </button>
        ))}
        {list && !shown.length && <div style={{ color: C.muted, textAlign: 'center', padding: 24, fontSize: 13 }}>{q ? 'Aucun résultat.' : 'Aucun partenaire. Ajoute ton premier !'}</div>}
        <div style={{ color: C.muted, fontSize: 11, lineHeight: 1.5, marginTop: 8 }}><Ico e="💡" />Tu peux aussi le dire à Dzaryx : « ajoute Samir comme partenaire, il me propose une villa à 80 € la nuit que je loue 110 € » ou « si je travaille avec Samir, combien je gagne ? ».</div>
      </div>
      {toast && <Toast text={toast} />}
    </div>
  );
}

function Avatar({ name, photo, big, round, onClick }: { name: string; photo?: string; big?: boolean; round?: boolean; onClick?: () => void }) {
  const sz = big ? 72 : 52, r = big || round ? sz / 2 : 14;
  return photo
    ? <img src={photo} alt="" onClick={onClick} style={{ width: sz, height: sz, borderRadius: r, objectFit: 'cover', flexShrink: 0, cursor: onClick ? 'zoom-in' : undefined }} />
    : <div style={{ width: sz, height: sz, borderRadius: r, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #b86e0033, #2f5bff22)', color: '#b86e00', fontWeight: 800, fontSize: 22 }}>{name.slice(0, 1).toUpperCase()}</div>;
}
function Badge({ text, color }: { text: string; color: string }) {
  return <span style={{ fontSize: 13.5, fontWeight: 700, color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 27%, transparent)`, borderRadius: 7, padding: '2px 7px' }}>{text}</span>;
}
function Price({ lab, val, color = 'var(--dz-text)' }: { lab: string; val: string; color?: string }) {
  return <div style={{ background: 'var(--dz-surface)', borderRadius: 10, padding: '7px 8px' }}><div style={{ fontSize: 13.5, color: 'var(--dz-muted)' }}>{lab}</div><div style={{ fontWeight: 800, fontSize: 13.5, color }}>{val}</div></div>;
}
function Toggle({ on, onClick, text }: { on: boolean; onClick: () => void; text: string }) {
  return (
    <button onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', marginTop: 12, background: 'transparent', border: 'none', color: 'var(--dz-text)', fontSize: 13.5, cursor: 'pointer', padding: 0, textAlign: 'left', fontFamily: 'inherit' }}>
      <span style={{ width: 42, height: 24, borderRadius: 12, background: on ? '#2f5bff' : 'rgba(var(--dz-ink-rgb),0.25)', position: 'relative', flexShrink: 0, transition: 'background .2s' }}>
        <span style={{ position: 'absolute', top: 3, left: on ? 21 : 3, width: 18, height: 18, borderRadius: 9, background: 'var(--dz-surface)', transition: 'left .2s' }} />
      </span>{text}
    </button>
  );
}
function Toast({ text }: { text: string }) {
  return <div style={{ position: 'fixed', left: 16, right: 16, bottom: 96, background: 'var(--dz-surface)', border: '1px solid rgba(var(--dz-ink-rgb),0.16)', borderRadius: 12, padding: '11px 14px', fontSize: 13.5, color: 'var(--dz-text)', zIndex: 60, boxShadow: '0 8px 30px rgba(15,17,30,0.11)' }}>{text}</div>;
}
