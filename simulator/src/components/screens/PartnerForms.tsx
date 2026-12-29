import { useState, type ReactNode } from 'react';
import { errMsg } from '../../services/errors.ts';
import { apiFetch, getAssoc } from '../../services/api.ts';
import { ymdBxl } from '../../services/today.ts';
import { T, tone, Sheet, Field, Btn, Toggle, inputStyle } from '../ui/Kit.tsx';
import { Choice, Pill } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { CityPicks } from '../ui/CityPicks.tsx';
import { CondEditor, TypeCondEditor, condForm, typeForms, fromF, ageBad, condShort, type OfferCond, type TypeConds, type Kind } from './PartnerCond.tsx';

// Feuilles de la page PARTENAIRES (26/12) : fiche du partenaire, offre, vente.

export type OfferType = 'vehicle' | 'property' | 'service' | 'activity' | 'other';
export interface Sale { id: string; d: string; qty: number; client: number; owner: number; kouider: number; currency: 'EUR' | 'DZD'; eur: number; paid?: boolean }
export interface Offer {
  id: string; type: OfferType; title: string; description?: string; photos: string[];
  owner_price: number | null; client_price: number | null; unit: string; currency: 'EUR' | 'DZD';
  capacity?: number | null; location?: string; conditions?: string; available: boolean;
  car_id?: string | null; property_id?: string | null; cond?: OfferCond | null; commission_pct?: number | null; pct_from_partner?: boolean; sales?: Sale[];
}
export type Bilan = { sales: number; byCur: Record<string, { client: number; owner: number; kouider: number; owed: number }>; eur: number };
export interface Partner {
  id: string; name: string; role?: string; status: string; phone?: string; whatsapp?: string; email?: string; city?: string; address?: string;
  payment_terms?: string; commission_pct?: number | null; deposit?: string; contract?: string; since?: string; rating?: number | null; notes?: string;
  photo?: string; nickname?: string; share_karim?: boolean; show_karim?: boolean; cond?: TypeConds;
  offers: Offer[]; stats: { offers: number; byType: Partial<Record<OfferType, number>>; avgMarginPct: number | null; bilan?: Bilan };
}
export const TYPES: Array<{ id: OfferType; icon: string; label: string; unit: string }> = [
  { id: 'vehicle', icon: 'car', label: 'Véhicules', unit: 'jour' }, { id: 'property', icon: 'home', label: 'Immobilier', unit: 'nuit' },
  { id: 'service', icon: 'handshake', label: 'Services', unit: 'prestation' }, { id: 'activity', icon: 'ship', label: 'Activités', unit: 'personne' }, { id: 'other', icon: 'grid', label: 'Autre', unit: 'prestation' },
];
const UNITS = ['jour', 'nuit', 'semaine', 'mois', 'personne', 'heure', 'prestation', 'trajet', 'vente'];
export const STATUS_COL: Record<string, string> = { actif: T.ok, 'en discussion': T.warn, 'en pause': T.muted, terminé: T.bad };
export const tInfo = (t: OfferType) => TYPES.find(x => x.id === t) ?? TYPES[4]!;
export const cash = (n: number | null | undefined, cur: string) => (n == null || !Number.isFinite(n) ? '—' : `${(cur === 'DZD' ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('fr-FR')} ${cur === 'DZD' ? 'DA' : '€'}`);
export const nz = (v: string) => Number(v.replace(',', '.').replace(/\s/g, ''));
export const townOf = (p: Partner) => { const c = p.city?.trim() || 'Oran'; return c[0]!.toUpperCase() + c.slice(1); };
type Mode = 'pct' | 'marge' | 'moi';
export const offerMode = (o: Offer, p: Partner): { mode: Mode; pct: string } => {
  const pct = o.commission_pct ?? (o.pct_from_partner ? p.commission_pct ?? null : null);
  return pct === 100 ? { mode: 'moi', pct: '100' } : pct != null ? { mode: 'pct', pct: String(pct) } : { mode: 'marge', pct: '' };
};
export const condOf = (o: Offer, p: Partner) => condShort({ ...p.cond?.[o.type as Kind], ...(o.cond ?? {}) }, o.type as Kind);

/** Photo du téléphone → JPEG ≤ 1600 px (évite d'envoyer 5 Mo par photo). */
export async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Photo illisible')); i.src = url; });
    const s = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
    cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

const two = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 } as const;
const H = ({ children }: { children: ReactNode }) => <div style={{ fontFamily: T.display, fontSize: 16, fontWeight: 640, letterSpacing: '-0.02em', margin: '22px 0 12px', paddingTop: 18, borderTop: '1px solid var(--dz-line)' }}>{children}</div>;
export const Switch = ({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub?: string }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0' }}>
    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14.5, fontWeight: 560 }}>{title}</div>{sub && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.4 }}>{sub}</div>}</div>
    <Toggle on={on} onChange={onClick} label={title} />
  </div>
);
const Err = ({ t }: { t: string }) => t ? <div role="alert" style={{ fontSize: 13.5, color: T.bad, lineHeight: 1.45, marginTop: 12 }}>{t}</div> : null;

type PF = Record<string, string>;
export function PartnerSheet({ partner, city, actor, onClose, onSaved }: { partner?: Partner; city?: string; actor: string; onClose: () => void; onSaved: (id: string) => void }) {
  const hideShare = actor === 'karim' || !getAssoc().active;   // associé inactif → aucun choix de partage
  const [f, setF] = useState<PF>(() => partner ? Object.fromEntries(Object.entries(partner).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, String(v)])) : { status: 'actif', city: city || 'Oran' });
  const [cond, setCond] = useState(() => typeForms(partner?.cond));
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const set = (k: string, v: string) => setF(s => ({ ...s, [k]: v }));
  const inp = (k: string, label: string, ph = '', p: { type?: string; mode?: 'decimal' | 'tel' | 'email'; hint?: string } = {}) => <Field label={label} hint={p.hint}><input style={inputStyle} type={p.type} inputMode={p.mode} value={f[k] ?? ''} placeholder={ph} onChange={e => set(k, e.target.value)} /></Field>;
  const save = async () => {
    if (!f.name?.trim()) { setErr('Le nom est obligatoire.'); return; }
    if (Object.values(cond).some(ageBad)) { setErr('L\'âge doit être entre 18 et 80 ans.'); return; }
    const pct = f.commission_pct?.trim() ? nz(f.commission_pct) : null;
    if (pct != null && !(pct >= 0 && pct <= 100)) { setErr('Ta part doit être entre 0 et 100 %.'); return; }
    setBusy(true); setErr('');
    try {
      const TXT = ['name', 'nickname', 'role', 'status', 'phone', 'whatsapp', 'email', 'city', 'address', 'payment_terms', 'deposit', 'contract', 'since', 'notes'];
      const body = { ...Object.fromEntries(TXT.filter(k => k in f).map(k => [k, f[k]])), ...(f.photo && f.photo !== partner?.photo ? { photo: f.photo } : {}), commission_pct: pct, rating: f.rating ? Number(f.rating) : null,
        ...(hideShare ? {} : { share_karim: f.share_karim === 'true', show_karim: f.show_karim === 'true' }), cond: Object.fromEntries(Object.entries(cond).map(([k, v]) => [k, fromF(v)])) };
      const r = await apiFetch<{ partner: Partner }>(partner ? `/api/partners/${partner.id}` : '/api/partners', { method: partner ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      onSaved(r.partner.id);
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Sheet title={partner ? 'Modifier le partenaire' : 'Nouveau partenaire'} subtitle={partner ? 'Changé ici = changé partout' : undefined} onClose={onClose}
      footer={<><Btn onClick={onClose} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 2 }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn></>}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
        <label style={{ cursor: 'pointer', flexShrink: 0 }} aria-label="Changer la photo">
          {f.photo ? <img src={f.photo} alt="" style={{ width: 72, height: 72, borderRadius: 24, objectFit: 'cover', display: 'block' }} />
            : <span style={{ width: 72, height: 72, borderRadius: 24, border: '1px dashed var(--dz-line-strong)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.muted }}><Icon name="camera" size={24} /></span>}
          <input type="file" accept="image/*" hidden onChange={async e => { const x = e.target.files?.[0]; if (x) try { set('photo', await compress(x)); } catch (er) { setErr(errMsg(er)); } }} />
        </label>
        <div style={{ flex: 1, minWidth: 0 }}>{inp('name', 'Nom', 'Samir Auto')}</div>
      </div>
      <div style={two}>{inp('nickname', 'Surnom', 'Samir')}{inp('role', 'Ce qu\'il fait', 'Loueur, agent…')}</div>
      <Field label="Statut"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{Object.keys(STATUS_COL).map(s => <Pill key={s} on={(f.status ?? 'actif') === s} onClick={() => set('status', s)}>{s[0]!.toUpperCase() + s.slice(1)}</Pill>)}</div></Field>
      <H>Contact</H>
      <div style={two}>{inp('phone', 'Téléphone', '+213…', { mode: 'tel' })}{inp('whatsapp', 'WhatsApp', 'si différent', { mode: 'tel' })}</div>
      {inp('email', 'Email', '', { mode: 'email' })}
      <div style={two}>{inp('city', 'Ville', 'Oran')}{inp('since', 'Partenaire depuis', '2026')}</div>
      <CityPicks actor={actor} value={f.city ?? ''} onPick={c => set('city', c)} />
      {inp('address', 'Adresse')}
      <H>Argent</H>
      <div style={two}>{inp('commission_pct', 'Ma part (%)', '20', { mode: 'decimal' })}{inp('deposit', 'Caution')}</div>
      {partner?.offers.some(o => o.pct_from_partner) && <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, margin: '-4px 0 14px' }}>Les offres qui suivent cette part sont recalculées tout de suite, dans le PARC aussi.</div>}
      {inp('payment_terms', 'Comment il est payé', 'Cash à la fin de chaque location')}
      {inp('contract', 'Contrat ou accord', 'Écrit, oral, durée…')}
      <Field label="Confiance"><div style={{ display: 'flex', gap: 2 }}>{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-label={`${n} sur 5`} onClick={() => set('rating', String(n) === f.rating ? '' : String(n))} style={{ width: 42, height: 42, border: 'none', background: 'none', cursor: 'pointer', color: Number(f.rating || 0) >= n ? T.warn : 'var(--dz-line-strong)' }}><Icon name="star" size={24} fill={Number(f.rating || 0) >= n ? T.warn : 'none'} /></button>)}</div></Field>
      {!hideShare && <><H>Partage avec {getAssoc().name}</H>
        <Switch on={f.share_karim === 'true'} onClick={() => set('share_karim', f.share_karim === 'true' ? 'false' : 'true')} title="Bénéfice partagé 50/50" sub={f.share_karim === 'true' ? undefined : 'Désactivé : tout le bénéfice est pour toi'} />
        {f.share_karim !== 'true' && <Switch on={f.show_karim === 'true'} onClick={() => set('show_karim', f.show_karim === 'true' ? 'false' : 'true')} title="Il voit et gère ses voitures" sub="Le bénéfice reste à toi" />}</>}
      <H>Ses conditions</H>
      <TypeCondEditor value={cond} onChange={setCond} kinds={[...new Set(partner?.offers.map(o => o.type) ?? [])] as Kind[]} />
      <H>Notes</H>
      <textarea aria-label="Notes" rows={4} style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }} value={f.notes ?? ''} onChange={e => set('notes', e.target.value)} placeholder="Ce qu'il faut savoir sur lui" />
      <Err t={err} />
    </Sheet>
  );
}

export function OfferSheet({ p, offer, onClose, onSaved }: { p: Partner; offer?: Offer; onClose: () => void; onSaved: () => void }) {
  const m0 = offer ? offerMode(offer, p) : { mode: 'pct' as Mode, pct: p.commission_pct != null ? String(p.commission_pct) : '20' };
  const [f, setF] = useState(() => ({ type: (offer?.type ?? p.offers[0]?.type ?? 'vehicle') as OfferType, title: offer?.title ?? '', description: offer?.description ?? '', owner_price: offer?.owner_price != null ? String(offer.owner_price) : '', client_price: offer?.client_price != null ? String(offer.client_price) : '',
    unit: offer?.unit ?? tInfo(p.offers[0]?.type ?? 'vehicle').unit, currency: (offer?.currency ?? 'EUR') as 'EUR' | 'DZD', capacity: offer?.capacity != null ? String(offer.capacity) : '', location: offer?.location ?? '', conditions: offer?.conditions ?? '', available: offer?.available ?? true,
    add_to_fleet: true, publish_site: false, category: 'citadine', fuel: '', transmission: '', mode: m0.mode, pct: m0.pct }));
  const [photos, setPhotos] = useState<string[]>([]), [removed, setRemoved] = useState<string[]>([]);
  const [cond, setCond] = useState(() => condForm(offer?.cond));
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [plus, setPlus] = useState(!!offer?.cond && Object.keys(offer.cond).length > 0);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }));
  const cli = nz(f.client_price), pctN = f.mode === 'moi' ? 100 : nz(f.pct);
  const own = f.mode === 'marge' ? (f.owner_price === '' ? NaN : nz(f.owner_price)) : f.mode === 'moi' || f.pct !== '' ? Math.round(cli * (1 - pctN / 100) * 100) / 100 : NaN;
  const margin = f.client_price !== '' && cli > 0 && Number.isFinite(own) ? cli - own : null;
  const inCar = !!offer?.car_id, inherit = condShort(p.cond?.[f.type as Kind], f.type as Kind);
  const save = async () => {
    if (!f.title.trim()) { setErr('Donne un nom à l\'offre.'); return; }
    if (ageBad(cond)) { setErr('L\'âge doit être entre 18 et 80 ans.'); return; }
    if (f.mode === 'pct' && f.pct !== '' && !(pctN >= 0 && pctN <= 100)) { setErr('Ta part doit être entre 0 et 100 %.'); return; }
    setBusy(true); setErr('');
    try {
      const c = fromF(cond), same = offer && f.mode === m0.mode && f.pct === m0.pct;
      const body = { type: f.type, title: f.title, description: f.description, unit: f.unit, currency: f.currency, location: f.location, conditions: f.conditions, available: f.available, cond: Object.keys(c).length ? c : null,
        client_price: f.client_price === '' ? null : nz(f.client_price),
        // % : le serveur calcule le prix du partenaire ; un % inchangé ne coupe pas le lien avec la part de la fiche partenaire
        ...(f.mode === 'marge' ? { owner_price: f.owner_price === '' ? null : nz(f.owner_price), ...(offer ? { commission_pct: null } : {}) } : same ? {} : f.mode === 'moi' ? { commission_pct: 100 }
          : !offer && p.commission_pct != null && pctN === p.commission_pct ? {} : { commission_pct: f.pct === '' ? null : pctN }),
        capacity: f.capacity === '' ? null : Number(f.capacity), photos, ...(removed.length ? { remove_photos: removed } : {}),
        ...(!offer && f.type === 'vehicle' ? { add_to_fleet: f.add_to_fleet, category: f.category, fuel: f.fuel, transmission: f.transmission, seats: f.capacity ? Number(f.capacity) : undefined } : {}),
        ...(!offer && f.type === 'property' ? { publish_site: f.publish_site } : {}) };
      await apiFetch(offer ? `/api/partners/${p.id}/offers/${offer.id}` : `/api/partners/${p.id}/offers`, { method: offer ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      onSaved();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  const pick = async (l: FileList | null) => { if (!l?.length) return; try { const n = await Promise.all(Array.from(l).slice(0, 10).map(compress)); setPhotos(s => [...s, ...n].slice(0, 15)); } catch (e) { setErr(errMsg(e)); } };
  const kept = inCar || offer?.property_id ? [] : (offer?.photos ?? []).filter(u => !removed.includes(u));
  const photo = (u: string, rm: () => void) => <div key={u} style={{ position: 'relative' }}><img src={u} alt="" style={{ width: 76, height: 76, objectFit: 'cover', borderRadius: 14, display: 'block' }} /><button aria-label="Enlever la photo" onClick={rm} style={{ position: 'absolute', top: -8, right: -8, width: 28, height: 28, borderRadius: 14, border: '2px solid var(--dz-sheet)', background: T.ink, color: T.onInk, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}><Icon name="x" size={13} stroke={2.6} /></button></div>;
  return (
    <Sheet title={offer ? 'Modifier l\'offre' : 'Nouvelle offre'} subtitle={offer?.car_id ? 'Change aussi le PARC et le site' : offer?.property_id ? 'Change aussi IMMOBILIER et le site' : p.name} onClose={onClose}
      footer={<><Btn onClick={onClose} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 2 }}>{busy ? 'Enregistrement…' : offer ? 'Enregistrer partout' : 'Ajouter'}</Btn></>}>
      {!offer && <Field label="Type"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{TYPES.map(t => <Pill key={t.id} on={f.type === t.id} onClick={() => setF(s => ({ ...s, type: t.id, unit: t.unit }))}>{t.label}</Pill>)}</div></Field>}
      <Field label="Nom"><input style={inputStyle} value={f.title} onChange={e => set('title', e.target.value)} placeholder={f.type === 'vehicle' ? 'Clio 5' : f.type === 'property' ? 'Villa Aïn Turck, 4 chambres' : 'Tournée en jet-ski'} /></Field>
      <Field label="Comment tu gagnes ?">
        <Choice on={f.mode === 'pct'} onClick={() => set('mode', 'pct')} title="Un pourcentage" sub="Ma part sur le prix client, le reste pour lui" />
        <Choice on={f.mode === 'marge'} onClick={() => set('mode', 'marge')} title="Un prix fixe" sub="Je lui paie toujours le même montant" />
        <Choice on={f.mode === 'moi'} onClick={() => set('mode', 'moi')} title="Tout pour moi" sub="100 % du prix client" />
      </Field>
      <div style={f.mode === 'moi' ? undefined : two}>
        <Field label={`Le client paie (${f.currency === 'DZD' ? 'DA' : '€'})`}><input style={inputStyle} inputMode="decimal" value={f.client_price} onChange={e => set('client_price', e.target.value)} /></Field>
        {f.mode === 'pct' && <Field label="Ma part (%)"><input style={inputStyle} inputMode="decimal" value={f.pct} onChange={e => set('pct', e.target.value)} /></Field>}
        {f.mode === 'marge' && <Field label="Je lui paie"><input style={inputStyle} inputMode="decimal" value={f.owner_price} onChange={e => set('owner_price', e.target.value)} /></Field>}
      </div>
      {margin != null && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderRadius: 16, marginBottom: 14, background: tone(margin > 0 ? T.ok : T.bad, 0.1) }}>
        <div><div style={{ fontSize: 14, fontWeight: 600 }}>{margin > 0 ? 'Ton bénéfice' : 'Tu perds de l\'argent'}</div>{f.mode !== 'moi' && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{p.name} reçoit {cash(own, f.currency)}</div>}</div>
        <div className="dz-num" style={{ fontSize: 19, fontWeight: 650, color: margin > 0 ? T.ok : T.bad, textAlign: 'right' }}>{cash(margin, f.currency)}<div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500 }}>par {f.unit || 'unité'}</div></div>
      </div>}
      <div style={two}>
        <Field label="Par"><select style={inputStyle} disabled={inCar} value={UNITS.includes(f.unit) ? f.unit : 'autre'} onChange={e => set('unit', e.target.value === 'autre' ? '' : e.target.value)}>{UNITS.map(u => <option key={u}>{u}</option>)}<option value="autre">autre…</option></select>{!UNITS.includes(f.unit) && <input aria-label="Autre unité" style={{ ...inputStyle, marginTop: 8 }} value={f.unit} onChange={e => set('unit', e.target.value)} placeholder="demi-journée" />}</Field>
        <Field label="Devise"><select style={inputStyle} disabled={inCar} value={f.currency} onChange={e => set('currency', e.target.value as 'EUR' | 'DZD')}><option value="EUR">Euros</option><option value="DZD">Dinars</option></select></Field>
      </div>
      <div style={two}>
        <Field label={f.type === 'vehicle' ? 'Places' : 'Personnes'}><input style={inputStyle} inputMode="numeric" value={f.capacity} onChange={e => set('capacity', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Lieu"><input style={inputStyle} value={f.location} onChange={e => set('location', e.target.value)} placeholder="Oran" /></Field>
      </div>
      {!offer && f.type === 'vehicle' && <>
        <Field label="Catégorie"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{['citadine', 'berline', 'SUV', 'familiale', 'utilitaire', 'premium', 'buggy', 'quad', 'moto', 'jet-ski', 'bateau', 'autre'].map(c => <Pill key={c} on={f.category === c} onClick={() => set('category', c)}>{c}</Pill>)}</div></Field>
        <div style={two}><Field label="Carburant"><select style={inputStyle} value={f.fuel} onChange={e => set('fuel', e.target.value)}><option value="">—</option>{['essence', 'diesel', 'hybride', 'électrique'].map(c => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Boîte"><select style={inputStyle} value={f.transmission} onChange={e => set('transmission', e.target.value)}><option value="">—</option><option>manuelle</option><option>automatique</option></select></Field></div>
        <Switch on={f.add_to_fleet} onClick={() => set('add_to_fleet', !f.add_to_fleet)} title="Ajouter au PARC" sub={townOf(p) === 'Oran' ? 'Visible sur le site tout de suite' : `Pour ${townOf(p)}, sur le site à l'ouverture de la ville`} />
      </>}
      {!offer && f.type === 'property' && <Switch on={f.publish_site} onClick={() => set('publish_site', !f.publish_site)} title="Publier sur le site" sub="Page Immobilier, au prix client" />}
      <Switch on={f.available} onClick={() => set('available', !f.available)} title="Disponible" sub={inCar ? 'Coupé : la voiture disparaît du site' : undefined} />
      <Field label="Description"><textarea rows={3} style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.45 }} value={f.description} onChange={e => set('description', e.target.value)} /></Field>
      <Field label="Photos" hint={inCar ? 'Pour en enlever, ouvre la voiture dans le PARC.' : undefined}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {kept.map(u => photo(u, () => setRemoved(s => [...s, u])))}{photos.map(u => photo(u, () => setPhotos(s => s.filter(x => x !== u))))}
          <span style={{ width: 76, height: 76, borderRadius: 14, border: '1px dashed var(--dz-line-strong)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.muted, position: 'relative', overflow: 'hidden' }}><Icon name="plus" size={22} /><input aria-label="Ajouter des photos" type="file" accept="image/*" multiple onChange={e => void pick(e.target.files)} style={{ position: 'absolute', inset: 0, opacity: 0, fontSize: 60, cursor: 'pointer' }} /></span>
        </div>
      </Field>
      {plus ? <><H>Conditions de cette offre</H><div style={{ fontSize: 13, color: T.muted, lineHeight: 1.45, marginBottom: 12 }}>Vide = {inherit ? `conditions de ${p.name} (${inherit})` : 'conditions générales'}.</div>
        <CondEditor kind={f.type as Kind} value={cond} onChange={setCond} inherit={p.cond?.[f.type as Kind]} from="Partenaire" />
        <Field label="Précisions"><input style={inputStyle} value={f.conditions} onChange={e => set('conditions', e.target.value)} placeholder="Horaires, ce qui est inclus…" /></Field></>
        : <Btn onClick={() => setPlus(true)} style={{ width: '100%' }}>Conditions spéciales pour cette offre</Btn>}
      <Err t={err} />
    </Sheet>
  );
}

export function SellSheet({ p, o, onClose, onSaved }: { p: Partner; o: Offer; onClose: () => void; onSaved: (text: string) => void }) {
  const [qty, setQty] = useState('1'), [total, setTotal] = useState(''), [date, setDate] = useState(ymdBxl()), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const m = offerMode(o, p), q = nz(qty) || 0, client = total !== '' ? nz(total) : (o.client_price ?? 0) * q;
  const owner = m.mode !== 'marge' ? client * (1 - nz(m.pct) / 100) : o.owner_price != null ? o.owner_price * q : NaN, gain = client - owner;
  const save = async () => {
    setBusy(true); setErr('');
    try { const r = await apiFetch<{ text: string }>(`/api/partners/${p.id}/offers/${o.id}/sell`, { method: 'POST', body: JSON.stringify({ qty: q, ...(total !== '' ? { total: nz(total) } : {}), date }) }); onSaved(r.text.split('\n').slice(-2).join(' · ')); }
    catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Sheet title="Noter une vente" subtitle={o.title} onClose={onClose} footer={<Btn variant="primary" disabled={busy || !(q > 0) || !(client > 0)} style={{ width: '100%' }} onClick={() => void save()}>{busy ? 'Enregistrement…' : 'Noter la vente'}</Btn>}>
      <div style={two}><Field label={`Combien (${o.unit})`}><input style={inputStyle} inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field><Field label="Total payé"><input style={inputStyle} inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} placeholder={cash(client, o.currency)} /></Field></div>
      <Field label="Date"><input style={inputStyle} type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
      {Number.isFinite(gain) && client > 0 && <div className="dz-num" style={{ borderRadius: 16, background: tone(T.ok, 0.1), padding: '6px 16px' }}>
        {[['Le client paie', client, undefined], ...(m.mode !== 'moi' ? [[`${p.name} reçoit`, owner, undefined] as const] : []), ['Ton bénéfice', gain, T.ok]].map(([k, v, c], i) => <div key={String(k)} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', fontSize: 14.5, borderTop: i ? '1px solid var(--dz-line)' : 'none' }}><span style={{ color: T.muted }}>{k}</span><span style={{ fontWeight: 620, color: c as string | undefined }}>{cash(v as number, o.currency)}</span></div>)}
      </div>}
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, marginTop: 12 }}>Ton bénéfice va dans Mon argent{o.currency === 'DZD' ? ', converti au taux du square' : ''}. {o.car_id ? 'Si la location est déjà dans Réservations, ne la note pas ici : elle compterait deux fois.' : ''}</div>
      <Err t={err} />
    </Sheet>
  );
}
