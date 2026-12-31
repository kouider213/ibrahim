import { AssocBtn } from '../AssocShare.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { useState, useEffect, useMemo } from 'react';
import { business, type SaleVehicle, getAssoc } from '../../services/api.ts';
import { SearchPill, SkeletonCards } from '../ui/Premium.tsx';
import { T, tone, PageHeader, Chips, Kpi, KpiGrid, Badge, Btn, Sheet, Field, inputStyle, Empty, Screen, Card, HeadBtn, Segmented, money } from '../ui/Kit.tsx';
import { More } from '../ui/Pro.tsx';
import PhotoGallery from '../ui/PhotoGallery.tsx';
import { errMsg } from '../../services/errors.ts';
import { BothPrices, useBoth } from '../BothPrices.tsx';
import { EquipField, useEquip } from '../EquipField.tsx';
import { millions, photoDataUrls, readNum } from '../../services/photoFile.ts';
import { CityPicks } from '../ui/CityPicks.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

// 29/11 : VENTE AUTO = page à part (avant : onglet du PARC + doublon dans ACHAT). Voitures à vendre sur
// fikconciergerie.com/vente-voitures. « Vendue » note le bénéfice (Mon argent + partage Karim, sauf affaire avec Houari).

const SITE = 'https://fikconciergerie.com/vente-voitures';
const ST: Record<string, { label: string; col: string }> = {
  disponible: { label: 'À vendre', col: T.ok }, reserve: { label: 'Réservée', col: T.warn }, vendu: { label: 'Vendue', col: T.violet },
};
const stKey = (v: SaleVehicle) => { const s = (v.status || 'disponible').toLowerCase(); return s === 'réservé' || s === 'reservee' ? 'reserve' : s === 'vendue' ? 'vendu' : s; };
const cur = (v: { currency?: string | null }) => (v.currency === 'EUR' ? '€' : 'DA');
const vName = (v: SaleVehicle) => `${v.brand} ${v.model}`.trim();
const num = readNum;
const daysSince = (iso?: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : null);

type Form = { brand: string; model: string; year: string; mileage: string; price: string; currency: 'DZD' | 'EUR'; fuel: string; transmission: string; city: string; condition: string; description: string; cost: string; solo: boolean; featured: boolean };
const EMPTY: Form = { brand: '', model: '', year: '', mileage: '', price: '', currency: 'DZD', fuel: '', transmission: '', city: 'Oran', condition: '', description: '', cost: '', solo: true, featured: false };
const toForm = (v: SaleVehicle): Form => ({
  brand: v.brand ?? '', model: v.model ?? '', year: v.year ? String(v.year) : '', mileage: v.mileage ? String(v.mileage) : '', price: v.price != null ? String(v.price) : '',
  currency: v.currency === 'EUR' ? 'EUR' : 'DZD', fuel: v.fuel ?? '', transmission: v.transmission ?? '', city: v.city ?? 'Oran', condition: v.condition ?? '',
  description: v.description ?? '', cost: v.cost != null ? String(v.cost) : '', solo: v.solo !== false, featured: !!v.featured,
});

export default function VenteAutoScreen({ actor = 'kouider' }: { actor?: string }) {
  const [items, setItems] = useState<SaleVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'disponible' | 'reserve' | 'vendu'>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ id?: string; f: Form; photos: string[] } | null>(null);
  const [sold, setSold] = useState<{ v: SaleVehicle; price: string; cost: string; profit: string; solo: boolean } | null>(null);
  const [gallery, setGallery] = useState<{ id: string; name: string } | null>(null);
  const [direct, setDirect] = useState<{ label: string; client: string; cost: string; solo: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };
  const isKarim = actor === 'karim';
  const both = useBoth(!!edit, edit?.id, actor === 'kouider');
  const equip = useEquip(!!edit, 'sale', edit?.id, actor === 'kouider');
  const hideShare = isKarim || !getAssoc().active;   // 30/11 : associé inactif → aucun choix de partage 50/50 

  const load = async () => {
    if (!isQuiet()) setLoading(true);
    try { setItems((await business.fetchVehiclesForSale()).vehicles ?? []); } catch { say('❌ Chargement impossible'); } finally { setLoading(false); }
  };
  useEffect(() => { firstLoad(load); }, []);
  useLive(load);

  const counts = useMemo(() => ({
    all: items.length,
    disponible: items.filter(v => stKey(v) === 'disponible').length,
    reserve: items.filter(v => stKey(v) === 'reserve').length,
    vendu: items.filter(v => stKey(v) === 'vendu').length,
  }), [items]);
  const stock = useMemo(() => {
    const open = items.filter(v => stKey(v) !== 'vendu');
    const sum = (c: string) => open.filter(v => (v.currency === 'EUR' ? 'EUR' : 'DZD') === c).reduce((s, v) => s + (v.price ?? 0), 0);
    const marg = open.filter(v => v.cost != null && v.price != null && (v.currency === 'EUR')).reduce((s, v) => s + (v.price! - v.cost!), 0);
    const profit = items.filter(v => stKey(v) === 'vendu').reduce((s, v) => s + (v.profit ?? 0), 0);
    return { da: sum('DZD'), eur: sum('EUR'), marg, profit };
  }, [items]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return items.filter(v => (filter === 'all' || stKey(v) === filter) && (!n || [v.brand, v.model, v.year, v.fuel, v.city].some(x => String(x ?? '').toLowerCase().includes(n))))
      .sort((a, b) => Number(stKey(a) === 'vendu') - Number(stKey(b) === 'vendu'));
  }, [items, filter, q]);

  const save = async () => {
    if (!edit) return;
    const f = edit.f;
    if (!f.brand.trim() || !f.model.trim()) { say('❌ Marque et modèle obligatoires'); return; }
    for (const [k, l] of [['price', 'Prix'], ['year', 'Année'], ['mileage', 'Kilométrage'], ['cost', 'Prix d\'achat']] as const) if (Number.isNaN(num(f[k]))) { say(`❌ ${l} : seulement des chiffres`); return; }
    setBusy('save');
    const data = {
      brand: f.brand.trim(), model: f.model.trim(), year: num(f.year), mileage: num(f.mileage), price: num(f.price), currency: f.currency,
      fuel: f.fuel || null, transmission: f.transmission || null, city: f.city.trim() || null, condition: f.condition.trim() || null,
      description: f.description.trim() || null, featured: f.featured,
    };
    try {
      let id = edit.id, lost = 0;
      if (id) await business.updateVehicleSale(id, data);
      else { const r = await business.addVehicleForSale({ ...data, status: 'disponible', photos: edit.photos }); id = r.vehicle.id; lost = r.photos_failed ?? 0; }
      await business.setImmoCost('v', id, { cost: num(f.cost), solo: f.solo });
      const no2 = [await both.save(id), await equip.save(id)].filter(Boolean).join(' et ');
      say(no2 ? `⚠️ Enregistrée, ${no2}` : lost ? `⚠️ Publiée, mais ${lost} photo${lost > 1 ? 's' : ''} pas passée${lost > 1 ? 's' : ''} : ajoute-${lost > 1 ? 'les' : 'la'} dans Photos` : edit.id ? '✅ Modifiée (site à jour)' : '✅ Publiée sur le site'); setEdit(null); void load();
    } catch (e) { say(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };

  const setStatus = async (v: SaleVehicle, s: 'disponible' | 'reserve' | 'coming_soon') => {
    setBusy(v.id);
    try { await business.updateVehicleSale(v.id, { status: s }); setItems(xs => xs.map(x => x.id === v.id ? { ...x, status: s } : x)); }
    catch (e) { say(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };

  const confirmSold = async () => {
    if (!sold) return;
    setBusy('sold');
    try {
      const r = await business.markVehicleSold(sold.v.id, { sold_price: num(sold.price), cost: num(sold.cost), profit_eur: num(sold.profit), solo: sold.solo });
      say(`✅ ${r.message}`); setSold(null); void load();
    } catch (e) { say(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };

  const saveDirect = async () => {
    if (!direct) return;
    const client = num(direct.client), cost = num(direct.cost) ?? 0;
    if (!direct.label.trim() || client == null || client <= 0 || cost > client) { say('❌ Ce que c\'est, prix client (≥ prix d\'achat) en €'); return; }
    setBusy('direct');
    try { const r = await business.directDeal({ cat: 'vente-voiture', label: direct.label.trim(), client_price: client, cost, solo: direct.solo }); say(`✅ ${r.message}`); setDirect(null); }
    catch (e) { say(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };

  const del = async (v: SaleVehicle) => {
    if (!(await askOk(`Retirer « ${vName(v)} » du site et de la liste ?`))) return;
    setBusy(v.id);
    try { await business.deleteVehicleSale(v.id); setItems(xs => xs.filter(x => x.id !== v.id)); say('🗑️ Retirée'); }
    catch (e) { say(`❌ ${errMsg(e)}`); } finally { setBusy(null); }
  };

  const share = (v: SaleVehicle) => {
    const txt = `🚗 ${vName(v)}${v.year ? ` ${v.year}` : ''}${v.mileage ? ` · ${Number(v.mileage).toLocaleString('fr-FR')} km` : ''}${v.fuel ? ` · ${v.fuel}` : ''}\n💰 ${money(v.price, cur(v))}\n📍 ${v.city || 'Oran'}\nPhotos et détails : ${SITE}/${v.id}\nFIK Conciergerie`;
    window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank');
  };

  // ── Fiche (ajout / modification) ──
  const sheet = edit && (() => {
    const f = edit.f;
    const set = <K extends keyof Form>(k: K, val: Form[K]) => setEdit(s => s && { ...s, f: { ...s.f, [k]: val } });
    const p = num(f.price), c = num(f.cost);
    return (
      <Sheet title={edit.id ? `Modifier ${f.brand} ${f.model}` : 'Nouvelle voiture à vendre'} subtitle="Publiée tout de suite sur fikconciergerie.com" onClose={() => setEdit(null)}
        footer={<Btn variant="primary" onClick={() => void save()} disabled={busy === 'save'} style={{ width: '100%' }}>{busy === 'save' ? 'Enregistrement…' : edit.id ? 'Enregistrer' : 'Publier sur le site'}</Btn>}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field label="Marque"><input value={f.brand} onChange={e => set('brand', e.target.value)} placeholder="Renault" style={inputStyle} /></Field>
          <Field label="Modèle"><input value={f.model} onChange={e => set('model', e.target.value)} placeholder="Clio 5" style={inputStyle} /></Field>
          <Field label="Année"><input value={f.year} onChange={e => set('year', e.target.value)} inputMode="numeric" style={inputStyle} /></Field>
          <Field label="Kilométrage"><input value={f.mileage} onChange={e => set('mileage', e.target.value)} inputMode="numeric" style={inputStyle} /></Field>
        </div>
        <Field label="Carburant"><select value={f.fuel} onChange={e => set('fuel', e.target.value)} style={inputStyle}><option value="">Je ne sais pas</option>{[...new Set(['Essence', 'Diesel', 'Hybride', 'Hybride rechargeable', 'Électrique', 'GPL', ...(f.fuel ? [f.fuel] : [])])].map(x => <option key={x}>{x}</option>)}</select></Field>
        <div style={{ marginBottom: 12 }}><Segmented<string> value={f.transmission || 'x'} onChange={x => set('transmission', x === 'x' ? '' : x)} items={[{ id: 'Manuelle', label: 'Manuelle' }, { id: 'Automatique', label: 'Automatique' }, { id: 'x', label: '?' }]} /></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', gap: 8 }}>
          <Field label="Prix de vente" hint={millions(f.price, f.currency) || 'Vide = « prix sur demande »'}><input value={f.price} onChange={e => set('price', e.target.value)} inputMode="decimal" style={inputStyle} /></Field>
          <Field label="Devise"><select value={f.currency} onChange={e => set('currency', e.target.value as 'DZD' | 'EUR')} style={inputStyle}><option value="DZD">DA</option><option value="EUR">€</option></select></Field>
        </div>
        <BothPrices both={both} price={f.price} currency={f.currency} />
        <EquipField eq={equip} />
        <Field label={`Prix d'achat / prix du propriétaire (${f.currency === 'EUR' ? '€' : 'DA'})`} hint={p != null && c != null ? `Bénéfice prévu : ${money(p - c, f.currency)}` : 'Privé : jamais affiché sur le site.'}>
          <input value={f.cost} onChange={e => set('cost', e.target.value)} inputMode="decimal" style={inputStyle} />
        </Field>
        {!hideShare && (
          <button onClick={() => set('solo', !f.solo)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', marginBottom: 14, background: tone(f.solo ? T.warn : T.ok, 0.1), border: `1px solid ${tone(f.solo ? T.warn : T.ok, 0.35)}`, borderRadius: 14, padding: '11px 12px', color: T.text, fontFamily: T.font, fontSize: 14, textAlign: 'left', cursor: 'pointer' }}>
            <span style={{ fontSize: 20 }}>{f.solo ? '👤' : '🤝'}</span>
            <span>{f.solo ? <><b>Rien que pour moi</b> : {getAssoc().name} ne la voit pas</> : <><b>Partagé</b> : {getAssoc().name} la voit, bénéfice 50/50</>}<br /><span style={{ fontSize: 12, color: T.muted }}>Touche pour changer</span></span>
          </button>
        )}
        <Field label="Ville"><input value={f.city} onChange={e => set('city', e.target.value)} style={inputStyle} /><CityPicks actor={actor} value={f.city} onPick={c => set('city', c)} /></Field>
        <Field label="État" hint="ex. très bon état, carnet d'entretien, 1re main"><input value={f.condition} onChange={e => set('condition', e.target.value)} style={inputStyle} /></Field>
        <Field label="Description pour le site"><textarea value={f.description} onChange={e => set('description', e.target.value)} rows={4} style={{ ...inputStyle, resize: 'vertical' }} /></Field>
        <button onClick={() => set('featured', !f.featured)} style={{ ...inputStyle, display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer', marginBottom: 12 }}>{f.featured ? '⭐' : '☆'} Mettre en avant sur le site</button>
        {!edit.id && (
          <label style={{ display: 'block', textAlign: 'center', padding: 14, border: `1px dashed ${tone(T.accent, 0.5)}`, borderRadius: 14, color: T.accent, fontWeight: 620, cursor: 'pointer' }}>
            📷 {edit.photos.length ? `${edit.photos.length} photo${edit.photos.length > 1 ? 's' : ''} — en ajouter` : 'Ajouter des photos (la 1re = principale)'}
            <input type="file" accept="image/*" multiple hidden onChange={async e => {
              const files = Array.from(e.target.files ?? []).slice(0, 15);
              const urls = await photoDataUrls(files);
              setEdit(s => s && { ...s, photos: [...s.photos, ...urls].slice(0, 15) });
            }} />
          </label>
        )}
      </Sheet>
    );
  })();

  return (
    <Screen toast={toast} header={
      <PageHeader eyebrow="FIK · Vente" title="Vente auto" subtitle="Voitures à vendre sur le site"
        right={<div style={{ display: 'flex', gap: 8 }}><HeadBtn icon="🔄" label="Rafraîchir" onClick={() => void load()} busy={loading} /><Btn variant="primary" onClick={() => setEdit({ f: EMPTY, photos: [] })}>＋ Ajouter</Btn></div>} />
    }>
      <KpiGrid>
        <Kpi value={counts.disponible} label="À vendre" color={T.ok} sub={counts.reserve ? `${counts.reserve} réservée${counts.reserve > 1 ? 's' : ''}` : undefined} />
        <Kpi value={counts.vendu} label="Vendues" color={T.violet} sub={stock.profit > 0 ? `${money(stock.profit)} de bénéfice` : undefined} />
        <Kpi value={stock.da ? money(stock.da, 'DA') : money(stock.eur)} label="Valeur du stock" color={T.accent} sub={stock.da && stock.eur ? `+ ${money(stock.eur)}` : undefined} />
        <Kpi value={stock.marg ? money(stock.marg) : '—'} label="Bénéfice prévu" color={T.warn} sub="sur les voitures en €" />
      </KpiGrid>

      <button onClick={() => setDirect({ label: '', client: '', cost: '', solo: true })} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '12px 14px', borderRadius: 16, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: T.text, fontFamily: T.font, fontSize: 14.5, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
        <span style={{ fontSize: 22 }}>🤝</span><span>Noter une affaire d'achat-revente<br /><span style={{ fontSize: 12.5, color: T.muted, fontWeight: 500 }}>Un client cherche une voiture à 10 000 €, tu la trouves à 8 000 € : 2 000 € de bénéfice</span></span>
      </button>
      <div style={{ marginBottom: 12 }}><SearchPill value={q} onChange={setQ} placeholder="Marque, modèle, année" /></div>
      <div style={{ marginBottom: 14 }}>
        <Chips value={filter} onChange={setFilter} items={[{ id: 'all', label: 'Toutes', count: counts.all }, { id: 'disponible', label: 'À vendre', count: counts.disponible }, { id: 'reserve', label: 'Réservées', count: counts.reserve }, { id: 'vendu', label: 'Vendues', count: counts.vendu }]} />
      </div>

      {loading ? <SkeletonCards count={3} height={150} /> : shown.length === 0 ? (
        <Empty icon="🏷️" title={items.length ? 'Rien dans ce filtre' : 'Aucune voiture à vendre'} text="Ajoute une voiture : elle apparaît tout de suite dans « Vente voitures » sur le site." action={<Btn variant="primary" onClick={() => setEdit({ f: EMPTY, photos: [] })}>＋ Ajouter une voiture</Btn>} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {shown.map(v => {
            const k = stKey(v), st = ST[k] ?? { label: v.status || '—', col: T.muted };
            const d = daysSince(v.created_at);
            const marg = v.cost != null && v.price != null ? v.price - v.cost : null;
            return (
              <Card key={v.id} pad={0} accent={st.col} style={{ opacity: k === 'vendu' ? 0.75 : 1 }}>
                <div role="button" tabIndex={0} onClick={() => setGallery({ id: v.id, name: vName(v) })} style={{ height: 150, position: 'relative', cursor: 'pointer', background: v.image_url ? `url(${v.image_url}) center 55%/cover` : `linear-gradient(135deg, ${tone(st.col, 0.18)}, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 44 }}>
                  {!v.image_url && '🚗'}
                  <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', gap: 6 }}><Badge color={st.col} solid>{st.label}</Badge>{v.featured && <Badge color={T.warn} solid>⭐ En avant</Badge>}</div>
                  {!hideShare && v.solo && <div style={{ position: 'absolute', top: 10, right: 10 }}><Badge color={T.warn} solid>👤 À toi seul</Badge></div>}
                </div>
                <div style={{ padding: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ fontSize: 18, fontWeight: 620, letterSpacing: '-0.02em' }}>{vName(v)} {v.year && <span style={{ color: T.muted, fontWeight: 500 }}>{v.year}</span>}</div>
                    <div style={{ fontSize: 19, fontWeight: 660, whiteSpace: 'nowrap' }}>{money(v.price, cur(v))}</div>
                  </div>
                  <div style={{ fontSize: 13, color: T.muted, marginTop: 4 }}>
                    {[v.mileage ? `${Number(v.mileage).toLocaleString('fr-FR')} km` : null, v.fuel, v.transmission, v.city].filter(Boolean).join(' · ') || '—'}
                    {d != null && k !== 'vendu' && <span style={{ color: d > 45 ? T.bad : T.faint }}> · en vente depuis {d} j</span>}
                  </div>
                  {k === 'vendu' && v.profit != null ? <div style={{ fontSize: 13.5, marginTop: 6, color: T.ok, fontWeight: 600 }}>Vendue{v.sold_price ? ` ${money(v.sold_price, cur(v))}` : ''} · bénéfice {money(v.profit)}</div>
                    : marg != null && <div style={{ fontSize: 13.5, marginTop: 6, color: marg > 0 ? T.ok : T.bad, fontWeight: 600 }}>Bénéfice prévu : {money(marg, cur(v))}</div>}
                  {d != null && d > 45 && k === 'disponible' && <div style={{ fontSize: 12.5, marginTop: 6, color: T.warn }}>💡 En vente depuis plus de 45 jours : baisse le prix ou refais les photos.</div>}
                  <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                    {k !== 'vendu' ? <Btn variant="ghost" onClick={() => setSold({ v, price: v.price != null ? String(v.price) : '', cost: v.cost != null ? String(v.cost) : '', profit: v.currency === 'EUR' && marg != null ? String(marg) : '', solo: v.solo !== false })} style={{ flex: 1 }}>Vendue</Btn>
                      : <Btn variant="ghost" disabled={busy === v.id} onClick={() => void setStatus(v, 'disponible')} style={{ flex: 1 }}>Remettre en vente</Btn>}
                    <Btn variant="ghost" onClick={() => share(v)} style={{ flex: 1 }}>Partager</Btn>
                    <More title={vName(v)} disabled={busy === v.id} items={[
                      { icon: 'edit', label: 'Modifier', onClick: () => setEdit({ id: v.id, f: toForm(v), photos: [] }) },
                      { icon: 'image', label: 'Photos', onClick: () => setGallery({ id: v.id, name: vName(v) }) },
                      k === 'disponible' && { icon: 'hourglass', label: 'Marquer réservée', onClick: () => void setStatus(v, 'reserve') },
                      k !== 'disponible' && k !== 'vendu' && { icon: 'undo', label: 'Remettre en vente', onClick: () => void setStatus(v, 'disponible') },
                      { icon: 'trash', label: 'Retirer du site', danger: true, onClick: () => void del(v) }]}>
                      <AssocBtn kind="voiture_a_vendre" id={v.id} onDone={load} wide /></More>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <div style={{ textAlign: 'center', marginTop: 16 }}><a href={`${SITE}?moi=1`} target="_blank" rel="noreferrer" style={{ color: T.accent, fontSize: 14, fontWeight: 600, textDecoration: 'none', display: 'inline-block', padding: '10px 14px' }}>Voir la page du site ↗</a></div>

      {sheet}
      {sold && (
        <Sheet title={`${vName(sold.v)} vendue`} subtitle="Le bénéfice est noté tout seul" onClose={() => setSold(null)}
          footer={<Btn variant="primary" onClick={() => void confirmSold()} disabled={busy === 'sold'} style={{ width: '100%' }}>{busy === 'sold' ? '…' : 'Confirmer la vente'}</Btn>}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Field label={`Vendue à (${cur(sold.v)})`}><input value={sold.price} onChange={e => setSold(s => s && { ...s, price: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
            <Field label={`Achetée / proprio (${cur(sold.v)})`}><input value={sold.cost} onChange={e => setSold(s => s && { ...s, cost: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
          </div>
          <Field label="Bénéfice en €" hint={sold.v.currency !== 'EUR' ? 'Prix en dinars : écris le bénéfice converti en euros (taux du square).' : 'Vide = rien n\'est noté dans l\'argent.'}>
            <input value={sold.profit} onChange={e => setSold(s => s && { ...s, profit: e.target.value })} inputMode="decimal" style={inputStyle} />
          </Field>
          {!hideShare && (
            <div style={{ marginBottom: 8 }}><Segmented<'fik' | 'solo'> value={sold.solo ? 'solo' : 'fik'} onChange={x => setSold(s => s && { ...s, solo: x === 'solo' })} items={[{ id: 'fik', label: `🤝 50/50 ${getAssoc().name}` }, { id: 'solo', label: '👤 Rien que pour moi' }]} /></div>
          )}
        </Sheet>
      )}
      {direct && (() => {
        const c = num(direct.client), a = num(direct.cost);
        const profit = c != null ? c - (a ?? 0) : null;
        return (
          <Sheet title="Affaire d'achat-revente" subtitle="Voiture trouvée pour un client, sans annonce sur le site" onClose={() => setDirect(null)}
            footer={<Btn variant="primary" onClick={() => void saveDirect()} disabled={busy === 'direct'} style={{ width: '100%' }}>{busy === 'direct' ? '…' : 'Noter le bénéfice'}</Btn>}>
            <Field label="Ce que c'est"><input value={direct.label} onChange={e => setDirect(d => d && { ...d, label: e.target.value })} placeholder="Golf 8 pour Ahmed" style={inputStyle} /></Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Field label="Payé par le client (€)"><input value={direct.client} onChange={e => setDirect(d => d && { ...d, client: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
              <Field label="Prix d'achat (€)"><input value={direct.cost} onChange={e => setDirect(d => d && { ...d, cost: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
            </div>
            {profit != null && <div style={{ fontSize: 15, fontWeight: 620, color: profit > 0 ? T.ok : T.bad, marginBottom: 12 }}>Bénéfice : {money(profit)}{!hideShare && !direct.solo && profit > 0 ? ` → ${money(profit / 2)} chacun avec ${getAssoc().name}` : ''}{isKarim && profit > 0 ? ` → ${money(profit / 2)} pour toi, ${money(profit / 2)} pour Kouider` : ''}</div>}
            {!hideShare && <Segmented<'fik' | 'solo'> value={direct.solo ? 'solo' : 'fik'} onChange={x => setDirect(d => d && { ...d, solo: x === 'solo' })} items={[{ id: 'fik', label: `🤝 50/50 avec ${getAssoc().name}` }, { id: 'solo', label: '👤 Rien que pour moi' }]} />}
          </Sheet>
        );
      })()}
      {gallery && <PhotoGallery kind="sale" id={gallery.id} name={gallery.name} onClose={() => setGallery(null)} onChanged={() => void load()} />}
    </Screen>
  );
}
