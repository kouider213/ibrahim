import { useState, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import PhotoGallery, { type GalleryKind } from '../ui/PhotoGallery.tsx';
import { business, type SaleVehicle, type SiteProperty, type OpportunitiesReport, type Opportunity } from '../../services/api.ts';
import { Hero } from '../ui/Premium.tsx';
import { Segmented } from '../ui/Kit.tsx';
import { Ico, Label } from '../ui/Icon.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

const OPP_META: Record<string, { icon: string; label: string }> = {
  location: { icon: '🔑', label: 'Location' },
  vente:    { icon: '💰', label: 'Achat/Revente' },
  import:   { icon: '⛴️', label: 'Import' },
  immo:     { icon: '🏠', label: 'Immobilier' },
  change:   { icon: '💱', label: 'Devises' },
  invest:   { icon: '📈', label: 'Investissement' },
  aide:     { icon: '🏛️', label: 'Aides État' },
  business: { icon: '💡', label: 'Business' },
  loi:      { icon: '📜', label: 'Loi' },
  marche:   { icon: '📊', label: 'Marché' },
  modele:   { icon: '🆕', label: 'Nouveauté' },
};
const URG_COL: Record<string, string> = { urgent: '#e0304f', a_suivre: '#2f5bff', info: '#5b5f72' };
const URG_LABEL: Record<string, string> = { urgent: 'URGENT', a_suivre: 'À suivre', info: 'Info' };

const C = {
  bg: 'var(--dz-bg)', surface: 'var(--dz-surface)', surface2: 'var(--dz-surface2)', border: 'rgba(var(--dz-ink-rgb),0.15)',
  gold: '#2f5bff', goldSoft: '#0a9a5e', text: 'var(--dz-text)', muted: 'var(--dz-muted)',
  green: '#0a9a5e', blue: '#0a9a5e', red: '#e0304f', violet: '#2f5bff',
  font: '-apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
};

type Tab = 'voitures' | 'immo' | 'opportunites';

const VSTATUS: Record<string, { label: string; col: string }> = {
  disponible: { label: 'À vendre', col: C.green },
  reserve:    { label: 'Réservée', col: C.gold },
  'réservé':  { label: 'Réservée', col: C.gold },
  vendu:      { label: 'Vendue',   col: C.blue },
  'vendue':   { label: 'Vendue',   col: C.blue },
};

const HOWTO = [
  '➕ « Ajouter une voiture à vendre » publie l\'annonce sur le site avec toutes les infos.',
  '🖼️ Mets plusieurs photos — la 1ʳᵉ est la principale.',
  '🏷️ « Changer le statut » : à vendre → réservée → vendue (synchro site).',
  '🔎 Onglet Opportunités : la veille marché auto se met à jour chaque jour. Touche une carte pour la lire en entier, ou ↻ Actualiser pour relancer.',
];

interface VForm {
  brand: string; model: string; year: string; price: string; currency: string;
  mileage: string; fuel: string; transmission: string; city: string; condition: string; description: string;
}
const EMPTY_V: VForm = {
  brand: '', model: '', year: '', price: '', currency: 'DZD', mileage: '',
  fuel: 'essence', transmission: 'manuelle', city: 'Oran', condition: '', description: '',
};

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onloadend = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export default function DealsScreen() {
  const [tab, setTab] = useState<Tab>('voitures');
  const [vehicles, setVehicles] = useState<SaleVehicle[]>([]);
  const [props, setProps] = useState<SiteProperty[]>([]);
  const [loading, setLoad] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAdd, setShow] = useState(false);
  const [form, setForm] = useState<VForm>(EMPTY_V);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [opps, setOpps] = useState<OpportunitiesReport | null>(null);
  const [oppLoading, setOppLoading] = useState(false);
  const [oppErr, setOppErr] = useState(false);
  const [sel, setSel] = useState<Opportunity | null>(null);

  const loadOpps = async (force = false) => {
    setOppLoading(true); setOppErr(false);
    try { setOpps(await business.fetchOpportunities(force)); }
    catch { setOppErr(true); /* garde l'ancien */ } finally { setOppLoading(false); }
  };
  useEffect(() => { if (tab === 'opportunites' && !opps && !oppLoading) void loadOpps(false); }, [tab]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  const load = async () => {
    if (!isQuiet()) setLoad(true);
    try {
      const [v, p] = await Promise.all([
        business.fetchVehiclesForSale().catch(() => ({ vehicles: [] as SaleVehicle[] })),
        business.fetchProperties().catch(() => ({ properties: [] as SiteProperty[] })),
      ]);
      setVehicles(v.vehicles ?? []);
      setProps((p.properties ?? []).filter(x => x.transaction === 'vente'));
    } finally { setLoad(false); }
  };
  useEffect(() => { firstLoad(load); }, []);
  useLive(load);

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    try { const urls = await Promise.all(files.slice(0, 15).map(fileToDataUrl)); setPhotos(p => [...p, ...urls].slice(0, 15)); }
    catch { flash('❌ Lecture photo'); }
  };

  const addVehicle = async () => {
    if (!form.brand.trim() || !form.model.trim() || !form.price) { flash('❌ Marque + modèle + prix'); return; }
    setSaving(true);
    try {
      await business.addVehicleForSale({
        brand: form.brand.trim(), model: form.model.trim(),
        year: form.year ? Number(form.year) : null, price: Number(form.price),
        currency: form.currency, mileage: form.mileage ? Number(form.mileage) : null,
        fuel: form.fuel, transmission: form.transmission, city: form.city.trim() || null,
        condition: form.condition.trim() || null, description: form.description.trim() || null,
        status: 'disponible', photos,
      });
      flash('✅ Annonce publiée'); setShow(false); setForm(EMPTY_V); setPhotos([]); void load();
    } catch { flash('❌ Échec'); } finally { setSaving(false); }
  };

  // Photos d'une annonce : galerie commune (voir, ajouter, photo principale, enregistrer, Telegram)
  const [gallery, setGallery] = useState<{ kind: GalleryKind; id: string; name: string } | null>(null);

  const cycleVehicle = async (v: SaleVehicle) => {
    const order = ['disponible', 'reserve', 'vendu'];
    const next = order[(order.indexOf((v.status || 'disponible').toLowerCase()) + 1) % order.length];
    setBusy(v.id);
    try { await business.updateVehicleSale(v.id, { status: next }); setVehicles(xs => xs.map(x => x.id === v.id ? { ...x, status: next } : x)); }
    catch { flash('❌ Échec'); } finally { setBusy(null); }
  };

  const cycleProp = async (p: SiteProperty) => {
    const order = ['disponible', 'vendu', 'coming_soon'];
    const next = order[(order.indexOf((p.status || 'disponible').toLowerCase()) + 1) % order.length];
    setBusy(p.id);
    try { await business.updateProperty(p.id, { status: next }); setProps(xs => xs.map(x => x.id === p.id ? { ...x, status: next } : x)); }
    catch { flash('❌ Échec'); } finally { setBusy(null); }
  };

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: C.bg, color: C.text, fontFamily: C.font, position: 'relative' }}>
      {/* Hero */}
      <Hero eyebrow="Dzaryx · Trading" title="Achat & Revente" accent={C.gold} subtitle="Voitures et biens, sur le site aussi" />

      {/* Segments */}
      <div style={{ margin: '0 18px 14px' }}>
        <Segmented<'voitures' | 'immo' | 'opportunites'> value={tab} onChange={setTab} items={[{ id: 'voitures', label: '🚗 Voitures' }, { id: 'immo', label: '🏠 Immo' }, { id: 'opportunites', label: '💡 Opportunités' }]} />
      </div>

      {/* VOITURES */}
      {tab === 'voitures' && (
        <div style={{ padding: '0 18px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button onClick={() => setShow(true)} style={addBtn}>+ Ajouter une voiture à vendre</button>
          {loading ? <Empty t="Chargement…" /> : vehicles.length === 0 ? <Empty t="Aucune voiture à vendre" /> : vehicles.map(v => {
            const sm = VSTATUS[(v.status || 'disponible').toLowerCase()] ?? { label: v.status || '', col: C.muted };
            const cur = v.currency === 'DZD' ? 'DA' : (v.currency || '€');
            return (
              <div key={v.id} style={card}>
                <div style={{ display: 'flex', gap: 12, padding: 12 }}>
                  <div style={{ width: 66, height: 66, borderRadius: 13, flexShrink: 0, background: v.image_url ? `url(${v.image_url}) center/cover` : `linear-gradient(135deg, ${C.surface2}, #ffffff)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, border: `1px solid ${C.border}` }}>{!v.image_url && '🚗'}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 620 }}>{v.brand} {v.model}</div>
                    <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{[v.year, v.mileage ? `${Number(v.mileage).toLocaleString('fr-FR')} km` : null].filter(Boolean).join(' · ') || '—'}</div>
                    <div style={{ fontSize: 15, fontWeight: 660, color: C.goldSoft, marginTop: 7 }}>{v.price != null ? `${Number(v.price).toLocaleString('fr-FR')} ${cur}` : '—'}</div>
                  </div>
                  <span style={{ fontSize: 13.5, fontWeight: 620, color: sm.col, background: `color-mix(in srgb, ${sm.col} 12%, transparent)`, padding: '3px 9px', borderRadius: 20, height: 'fit-content' }}>{sm.label}</span>
                </div>
                <div style={{ borderTop: `1px solid ${C.border}`, display: 'flex' }}>
                  <button onClick={() => setGallery({ kind: 'sale', id: v.id, name: `${v.brand} ${v.model}` })} style={{ ...rowBtn, color: C.text }}><Ico e="📷" />Photos</button>
                  <button onClick={() => void cycleVehicle(v)} disabled={busy === v.id} style={rowBtn}>Changer le statut →</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* IMMO À VENDRE */}
      {tab === 'immo' && (
        <div style={{ padding: '0 18px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {loading ? <Empty t="Chargement…" /> : props.length === 0 ? <Empty t="Aucun bien à vendre (ajoute-le dans IMMO)" /> : props.map(p => {
            const sm = VSTATUS[(p.status || 'disponible').toLowerCase()] ?? { label: (p.status || 'disponible'), col: C.green };
            const cur = p.currency === 'DZD' ? 'DA' : (p.currency || '€');
            return (
              <div key={p.id} style={card}>
                <div style={{ display: 'flex', gap: 12, padding: 12 }}>
                  <div style={{ width: 66, height: 66, borderRadius: 13, flexShrink: 0, background: p.image_url ? `url(${p.image_url}) center/cover` : `linear-gradient(135deg, ${C.surface2}, #ffffff)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, border: `1px solid ${C.border}` }}>{!p.image_url && '🏠'}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 620, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.title || p.name}</div>
                    <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{[p.district, p.city].filter(Boolean).join(', ') || '—'}</div>
                    <div style={{ fontSize: 15, fontWeight: 660, color: C.goldSoft, marginTop: 7 }}>{p.price != null ? `${Number(p.price).toLocaleString('fr-FR')} ${cur}` : '—'}</div>
                  </div>
                  <span style={{ fontSize: 13.5, fontWeight: 620, color: sm.col, background: `color-mix(in srgb, ${sm.col} 12%, transparent)`, padding: '3px 9px', borderRadius: 20, height: 'fit-content' }}>{(p.status || 'disponible') === 'vendu' ? 'Vendu' : 'À vendre'}</span>
                </div>
                <div style={{ borderTop: `1px solid ${C.border}`, display: 'flex' }}>
                  <button onClick={() => setGallery({ kind: 'property', id: p.id, name: p.title || p.name || 'Bien' })} style={{ ...rowBtn, color: C.text }}><Ico e="📷" />Photos</button>
                  <button onClick={() => void cycleProp(p)} disabled={busy === p.id} style={rowBtn}>Changer le statut →</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* OPPORTUNITÉS — analyse marché auto Algérie (Dzaryx + web) */}
      {tab === 'opportunites' && (
        <div style={{ padding: '0 18px 20px' }}>
          <div style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${C.violet} 11%, transparent), ${C.surface})`, border: `1px solid ${C.border}`, borderRadius: 18, padding: 16, marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 15, fontWeight: 660 }}><Ico e="🔍" />Opportunités marché auto</div>
              <button onClick={() => void loadOpps(true)} disabled={oppLoading} style={{ border: `1px solid ${C.border}`, background: C.surface2, color: C.goldSoft, borderRadius: 10, padding: '6px 12px', fontFamily: C.font, fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}>{oppLoading ? '…' : '↻ Actualiser'}</button>
            </div>
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.45 }}>
              {opps?.summary || 'Dzaryx surveille le marché algérien chaque jour : ventes, location, nouveautés, lois & import. Touche une opportunité pour la lire en entier.'}
            </div>
            {opps?.updated_at && <div style={{ fontSize: 13.5, color: C.muted, marginTop: 6 }}><Ico e="🔄" />Auto chaque jour · mis à jour : {new Date(opps.updated_at).toLocaleString('fr-FR')}</div>}
          </div>

          {(oppLoading && !opps) || opps?.pending ? (
            <Empty t="Dzaryx analyse le marché… (~1 min la 1ʳᵉ fois, reviens via Actualiser)" />
          ) : oppErr && !opps ? (
            <div style={{ textAlign: 'center', padding: 24, color: C.muted, fontSize: 13 }}>
              <div style={{ marginBottom: 12 }}><Ico e="⚠️" />Analyse indisponible (réseau ou serveur lent).</div>
              <button onClick={() => void loadOpps(true)} disabled={oppLoading} style={{ border: `1px solid ${C.border}`, background: C.surface2, color: C.goldSoft, borderRadius: 10, padding: '9px 18px', fontFamily: C.font, fontSize: 12.5, fontWeight: 620, cursor: 'pointer' }}>↻ Réessayer</button>
            </div>
          ) : opps && opps.items.length === 0 ? (
            <Empty t="Aucune opportunité trouvée. Touche ↻ Actualiser." />
          ) : (opps?.items ?? []).map((o, i) => {
            const m = OPP_META[o.category] ?? OPP_META.marche;
            const uc = URG_COL[o.urgency] ?? C.muted;
            return (
              <div key={i} onClick={() => setSel(o)} role="button" style={{ ...card, padding: 14, marginBottom: 10, cursor: 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ fontSize: 17 }}>{m.icon}</span>
                  <span style={{ fontSize: 14.5, fontWeight: 620, flex: 1 }}>{o.title}</span>
                  <span style={{ fontSize: 13, fontWeight: 620, color: uc, background: `color-mix(in srgb, ${uc} 12%, transparent)`, padding: '3px 8px', borderRadius: 20 }}>{URG_LABEL[o.urgency]}</span>
                </div>
                <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{o.detail}</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                  <span style={{ fontSize: 13, color: C.muted }}>{m.label}</span>
                  <span style={{ fontSize: 11, color: C.goldSoft, fontWeight: 600 }}>Lire →</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal lecture complète opportunité */}
      {sel && (
        <div onClick={() => setSel(null)} style={{ position: 'absolute', inset: 0, zIndex: 35, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'flex-end' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', background: C.surface, borderRadius: '22px 22px 0 0', border: `1px solid ${C.border}`, padding: '20px 18px 28px', maxHeight: '88%', overflowY: 'auto' }}>
            <div style={{ width: 38, height: 4, borderRadius: 2, background: C.border, margin: '0 auto 16px' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span style={{ fontSize: 22 }}>{(OPP_META[sel.category] ?? OPP_META.marche).icon}</span>
              <span style={{ fontSize: 11, fontWeight: 620, color: URG_COL[sel.urgency] ?? C.muted, background: `${URG_COL[sel.urgency] ?? C.muted}1f`, padding: '3px 9px', borderRadius: 20 }}>{URG_LABEL[sel.urgency]}</span>
              <span style={{ fontSize: 11, color: C.muted, marginLeft: 'auto' }}>{(OPP_META[sel.category] ?? OPP_META.marche).label}</span>
            </div>
            <div style={{ fontSize: 19, fontWeight: 660, marginBottom: 14, lineHeight: 1.3 }}>{sel.title}</div>
            <div style={{ fontSize: 14, color: C.text, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{sel.detail}</div>
            {sel.action && (
              <div style={{ marginTop: 16, padding: 14, borderRadius: 14, background: `color-mix(in srgb, ${C.gold} 6%, transparent)`, border: `1px solid color-mix(in srgb, ${C.gold} 20%, transparent)` }}>
                <div style={{ fontSize: 11, fontWeight: 620, color: C.goldSoft, marginBottom: 5 }}><Ico e="👉" />À FAIRE</div>
                <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{sel.action}</div>
              </div>
            )}
            <button onClick={() => setSel(null)} style={{ width: '100%', marginTop: 20, padding: 13, borderRadius: 13, border: `1px solid ${C.border}`, background: 'transparent', color: C.muted, fontFamily: C.font, fontSize: 14, cursor: 'pointer' }}>Fermer</button>
          </div>
        </div>
      )}

      {/* Comment utiliser */}
      <div style={{ padding: '6px 18px 30px' }}>
        <div style={{ fontSize: 15, fontWeight: 660, marginBottom: 10 }}>Comment l'utiliser</div>
        <div style={{ ...card, padding: '6px 14px' }}>
          {HOWTO.map((s, i) => (
            <div key={i} style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5, padding: '8px 0', borderBottom: i < HOWTO.length - 1 ? `1px solid ${C.border}` : 'none' }}><Label size={15} gap={9}>{s}</Label></div>
          ))}
        </div>
      </div>

      {/* Modal ajouter voiture */}
      {showAdd && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 30, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'flex-end' }}>
          <div style={{ width: '100%', background: C.surface, borderRadius: '22px 22px 0 0', border: `1px solid ${C.border}`, padding: '20px 18px 26px', maxHeight: '90%', overflowY: 'auto' }}>
            <div style={{ width: 38, height: 4, borderRadius: 2, background: C.border, margin: '0 auto 16px' }} />
            <div style={{ fontSize: 18, fontWeight: 660, marginBottom: 16 }}>Voiture à vendre</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Marque" flex><input value={form.brand} onChange={e => setForm(s => ({ ...s, brand: e.target.value }))} placeholder="Renault" style={inp} /></Field>
              <Field label="Modèle" flex><input value={form.model} onChange={e => setForm(s => ({ ...s, model: e.target.value }))} placeholder="Clio 4" style={inp} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Année" flex><input inputMode="decimal" type="number" value={form.year} onChange={e => setForm(s => ({ ...s, year: e.target.value }))} style={inp} /></Field>
              <Field label="Km" flex><input inputMode="decimal" type="number" value={form.mileage} onChange={e => setForm(s => ({ ...s, mileage: e.target.value }))} style={inp} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Prix" flex><input inputMode="decimal" type="number" value={form.price} onChange={e => setForm(s => ({ ...s, price: e.target.value }))} style={inp} /></Field>
              <Field label="Devise"><select value={form.currency} onChange={e => setForm(s => ({ ...s, currency: e.target.value }))} style={{ ...inp, minWidth: 80 }}><option>DZD</option><option>EUR</option></select></Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Carburant" flex><select value={form.fuel} onChange={e => setForm(s => ({ ...s, fuel: e.target.value }))} style={inp}>{['essence', 'diesel', 'GPL', 'hybride', 'électrique'].map(o => <option key={o}>{o}</option>)}</select></Field>
              <Field label="Boîte" flex><select value={form.transmission} onChange={e => setForm(s => ({ ...s, transmission: e.target.value }))} style={inp}>{['manuelle', 'automatique'].map(o => <option key={o}>{o}</option>)}</select></Field>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Field label="Ville" flex><input value={form.city} onChange={e => setForm(s => ({ ...s, city: e.target.value }))} style={inp} /></Field>
              <Field label="État" flex><input value={form.condition} onChange={e => setForm(s => ({ ...s, condition: e.target.value }))} placeholder="Très bon, 1ère main…" style={inp} /></Field>
            </div>
            <Field label="Description"><textarea value={form.description} onChange={e => setForm(s => ({ ...s, description: e.target.value }))} rows={3} placeholder="Détails, options, historique…" style={{ ...inp, resize: 'vertical' }} /></Field>

            {/* Photos */}
            <Field label={`Photos (${photos.length})`}>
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
            </Field>

            <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
              <button onClick={() => { setShow(false); setForm(EMPTY_V); setPhotos([]); }} style={{ flex: 1, padding: 13, borderRadius: 13, border: `1px solid ${C.border}`, background: 'transparent', color: C.muted, fontFamily: C.font, fontSize: 14, cursor: 'pointer' }}>Annuler</button>
              <button onClick={() => void addVehicle()} disabled={saving} style={{ flex: 2, padding: 13, borderRadius: 13, border: 'none', background: `linear-gradient(135deg, ${C.gold}, ${C.goldSoft})`, color: 'var(--dz-text)', fontFamily: C.font, fontSize: 14, fontWeight: 620, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>{saving ? 'Publication…' : 'Publier sur le site'}</button>
            </div>
          </div>
        </div>
      )}

      {gallery && <PhotoGallery kind={gallery.kind} id={gallery.id} name={gallery.name} fixed onClose={() => setGallery(null)} onChanged={() => void load()} />}
      {toast && <div style={{ position: 'absolute', bottom: 18, left: '50%', transform: 'translateX(-50%)', background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 12, padding: '10px 20px', fontSize: 13, fontWeight: 600, zIndex: 40, whiteSpace: 'nowrap' }}>{toast}</div>}
    </div>
  );
}

function Empty({ t }: { t: string }) {
  return <div style={{ textAlign: 'center', padding: 30, color: C.muted, fontSize: 13 }}>{t}</div>;
}
function Field({ label, children, flex }: { label: string; children: ReactNode; flex?: boolean }) {
  return (
    <div style={{ marginBottom: 11, flex: flex ? 1 : undefined }}>
      <div style={{ fontSize: 11, color: C.muted, marginBottom: 5, fontWeight: 600 }}>{label}</div>
      {children}
    </div>
  );
}

const card: CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, overflow: 'hidden' };
const addBtn: CSSProperties = { width: '100%', padding: '13px 0', borderRadius: 14, border: `1px dashed color-mix(in srgb, ${C.gold} 40%, transparent)`, background: `color-mix(in srgb, ${C.gold} 6%, transparent)`, color: C.goldSoft, fontFamily: C.font, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' };
const rowBtn: CSSProperties = { flex: 1, minHeight: 46, padding: '0 4px', border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: C.font, fontSize: 14, fontWeight: 600, color: C.gold };
const inp: CSSProperties = { width: '100%', padding: '11px 12px', borderRadius: 11, border: `1px solid ${C.border}`, background: C.surface2, color: C.text, fontFamily: C.font, fontSize: 16, outline: 'none', boxSizing: 'border-box' };
