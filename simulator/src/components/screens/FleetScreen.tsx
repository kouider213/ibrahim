import { photoDataUrls } from '../../services/photoFile.ts';
import { BothPrices, useBoth } from '../BothPrices.tsx';
import { EquipField, useEquip } from '../EquipField.tsx';
import { ymdBxl } from '../../services/today.ts';
import { AssocBtn } from '../AssocShare.tsx';
import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { agencies, apiFetch, business, getOrCreateSessionId, type Car, type RentalRules, type FleetIntel, type SiteProperty, type SaleVehicle, type InspectionResult, type DamageBox } from '../../services/api.ts';
import { SkeletonCards } from '../ui/Premium.tsx';
import PageInsights from '../PageInsights.tsx';
import { KpiGrid, T, tone, PageHeader, Segmented, Chips, Kpi, Badge, Btn, ActionBtn, Toggle, Sheet, Field, inputStyle, Empty, Toast, SectionTitle, HeadBtn } from '../ui/Kit.tsx';
import { CarCond, CarCondList } from './CarCond.tsx';
import PhotoGallery, { type GalleryKind } from '../ui/PhotoGallery.tsx';
import { Ico, Icon } from '../ui/Icon.tsx';
import { VideoInspection } from './JarvisScreen.tsx';   // 29/11 : sorti de JARVIS
import { useTowns } from '../ui/CityPicks.tsx';
import { errMsg, errStatus } from '../../services/errors.ts';
import { askOk } from '../ui/Dialog.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

type ParcTab = 'cars' | 'immo' | 'vente';
type CarFilter = 'all' | 'on' | 'off';

// Les prix viennent UNIQUEMENT de la table cars (base_price = Houari, resale_price = client) :
// plus de grille en dur ici, sinon un prix changé par Dzaryx ne suivrait pas.

type InspectKind = 'vehicle' | 'property';
interface InspectOpen { kind: InspectKind; name: string }

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('fr-FR');

export default function FleetScreen({ actor = 'kouider' }: { actor?: string }) {
  const isHouari = actor === 'houari';
  // 29/11 : Immo et Vente ont chacune leur page (IMMOBILIER, VENTE AUTO) — le PARC = voitures en location seulement
  const tab = 'cars' as ParcTab;
  const [videoInsp, setVideoInsp] = useState(false);
  const [filter, setFilter] = useState<CarFilter>('all');
  const [intel, setIntel]  = useState<FleetIntel | null>(null);
  const [cars, setCars]    = useState<Car[]>([]);
  const [loading, setLoad] = useState(true);
  const [toggling, setTog] = useState<string | null>(null);
  const [msg, setMsgRaw]   = useState('');
  const [inspect, setInspect] = useState<InspectOpen | null>(null);
  const [editCar, setEditCar] = useState<Car | null>(null);
  const [formCar, setFormCar] = useState<Car | 'new' | null>(null);   // fiche complète (ajout / modification)
  const [bookCar, setBookCar] = useState<Car | null>(null);
  const [rules, setRules] = useState<RentalRules | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  // 19/12 : ville de chaque voiture, affichée seulement s'il y a une autre ville qu'Oran
  const [towns, setTowns] = useState<Record<string, string>>({});
  useEffect(() => { if (actor === 'kouider') agencies.view().then(v => setTowns(v.list.length ? Object.fromEntries(v.cars.map(c => { const a = v.list.find(x => x.id === c.agency); return [c.id, !a ? 'Oran' : a.open ? a.city : `${c.hidden ? 'cachée, ' : ''}prévue pour ${a.city}`]; })) : {})).catch(() => {}); }, [actor, cars.length]);
  useEffect(() => { if (actor === 'kouider') business.carRules().then(r => setRules(r.rules)).catch(() => {}); }, [actor]);
  const [detail, setDetail] = useState<Car | null>(null);
  const [gallery, setGallery] = useState<{ kind: GalleryKind; id: string; name: string } | null>(null);
  const [counts, setCounts] = useState<{ immo?: number; vente?: number }>({});
  // 09/11 : la Fiat 500 X était louée et la page disait « 15 / 15 disponibles — tout le parc roule ». Une voiture en location
  // aujourd'hui (réservation confirmée dont les dates couvrent ce jour) n'est PAS disponible, même si son interrupteur est allumé.
  const [rented, setRented] = useState<Record<string, { client: string; until: string }>>({});
  const sessionId = useRef(getOrCreateSessionId());
  const msgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setMsg = (m: string, ms = 2600) => {
    setMsgRaw(m);
    if (msgTimer.current) clearTimeout(msgTimer.current);
    if (m) msgTimer.current = setTimeout(() => setMsgRaw(''), ms);
  };

  const load = async () => {
    if (!isQuiet()) setLoad(true);
    try {
      const [fleetRes, carsRes] = await Promise.all([
        business.fetchFleet().catch(() => null),
        business.fetchCars().catch(() => ({ cars: [] as Car[] })),
      ]);
      setIntel(fleetRes);
      setCars(carsRes.cars ?? []);
    } finally { setLoad(false); }
  };

  useEffect(() => {
    firstLoad(load);
    // Compteurs des onglets Immo / Vente (sans bloquer l'affichage)
    business.fetchBookings().then(r => {
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
      const m: Record<string, { client: string; until: string }> = {};
      for (const b of r.bookings ?? []) {
        const cid = (b as unknown as { car_id?: string }).car_id;
        const st = (b.status ?? '').toLowerCase();
        if (!cid || !['confirmed', 'active', 'accepted'].includes(st)) continue;
        if ((b.start_date ?? '').slice(0, 10) <= today && (b.end_date ?? '').slice(0, 10) >= today) m[cid] = { client: b.client_name ?? '', until: (b.end_date ?? '').slice(0, 10) };
      }
      setRented(m);
    }).catch(() => {});
  }, []);
  useLive(load);

  const toggle = async (car: Car) => {
    setTog(car.id);
    const ok = await business.toggleCar(car.id, !car.available).catch(() => false);
    if (ok) {
      setCars(cs => cs.map(c => c.id === car.id ? { ...c, available: !c.available } : c));
      setMsg(`${!car.available ? '✅' : '⛔'} ${car.name} → ${!car.available ? 'disponible' : 'indisponible'}`);
    } else setMsg('❌ Changement impossible, réessaie');
    setTog(null);
  };

  const cur = isHouari ? 'DA' : '€';
  const priceOf = (c: Car) => ({
    h: isHouari ? (c.houari_base_price ?? null) : (c.base_price ?? null),
    k: isHouari ? (c.houari_resale_price ?? null) : (c.resale_price ?? null),
  });
  const rentedCount  = cars.filter(c => rented[c.id]).length;
  const availCount   = cars.filter(c => c.available && !rented[c.id]).length;
  const unavailCount = cars.length - availCount;
  const occPct       = intel ? Math.round(intel.occupancy_avg_pct) : null;
  const margins      = cars.map(priceOf).filter(p => p.h != null && p.k != null).map(p => (p.k as number) - (p.h as number));
  const avgMargin    = margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : null;
  const shown        = cars.filter(c => filter === 'all' || (filter === 'on' ? c.available && !rented[c.id] : !c.available || !!rented[c.id]));

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: T.bg, color: T.text, fontFamily: T.font, position: 'relative', overflow: 'hidden' }}>
      <Toast text={msg} />

      {/* En-tête : titre + actualiser + onglets */}
      <div style={{ flexShrink: 0 }}>
        <PageHeader
          eyebrow={tab === 'cars' ? 'Parc' : tab === 'immo' ? 'Immobilier' : 'Vente'}
          title={tab === 'cars' ? 'Véhicules' : tab === 'immo' ? 'Immobilier' : 'Vente auto'}
          subtitle={tab === 'cars' ? (isHouari ? 'Prix en dinars (DA)' : 'Prix et marge par jour') : tab === 'immo' ? 'Biens publiés sur le site' : 'Voitures à vendre sur le site'}
          right={tab === 'cars' ? (<div style={{ display: 'flex', gap: 8 }}>
            {!isHouari && <HeadBtn icon="➕" label="Ajouter" onClick={() => setFormCar('new')} />}
            <HeadBtn icon="🔄" label="Actualiser le parc" onClick={() => void load()} busy={loading} />
          </div>) : undefined}
        />
        <style>{'@keyframes dzSpin{to{transform:rotate(360deg)}}'}</style>
      </div>

      {/* Location */}
      {tab === 'cars' && (
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px 130px' }}>
        <PageInsights page="parc" />
        {actor === 'kouider' && (
          <button onClick={() => setVideoInsp(true)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '12px 14px', borderRadius: 16, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: T.text, fontFamily: T.font, fontSize: 14.5, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ width: 38, height: 38, borderRadius: 12, background: 'rgba(var(--dz-ink-rgb),0.06)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name="film" size={19} /></span><span>État des lieux en vidéo<br /><span style={{ fontSize: 12.5, color: T.muted, fontWeight: 500 }}>Filme le tour de la voiture au départ ou au retour : Dzaryx repère les dégâts</span></span>
          </button>
        )}
        {videoInsp && <Sheet title="État des lieux en vidéo" onClose={() => setVideoInsp(false)}><VideoInspection /></Sheet>}
        {actor === 'kouider' && rules && (
          <button onClick={() => setRulesOpen(true)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '12px 14px', borderRadius: 16, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card-bg)', color: T.text, fontFamily: T.font, fontSize: 14.5, fontWeight: 650, textAlign: 'left', cursor: 'pointer' }}>
            <span style={{ width: 38, height: 38, borderRadius: 12, background: 'rgba(var(--dz-ink-rgb),0.06)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name="shield" size={19} /></span>
            <span style={{ minWidth: 0 }}>Conditions de location<br /><span style={{ fontSize: 12.5, fontWeight: 500, color: T.muted }}>Dès {rules.min_age} ans · passeport {rules.passport ? 'gardé' : 'rendu'}{Object.keys(rules.cars).length ? ` · ${Object.keys(rules.cars).length} exception${Object.keys(rules.cars).length > 1 ? 's' : ''}` : ''}</span></span>
          </button>
        )}
        {rulesOpen && rules && <RulesSheet rules={rules} cars={cars} onCar={setRules} onClose={() => setRulesOpen(false)} onSaved={r => { setRules(r); setRulesOpen(false); setMsg('✅ Conditions changées partout'); }} />}
        {/* Chiffres clés */}
        <KpiGrid cols={2}>
          <Kpi value={<>{availCount}<span style={{ fontSize: 15, color: T.faint, fontWeight: 600 }}> / {cars.length}</span></>} label="Disponibles" color={T.ok} sub={rentedCount || unavailCount ? [rentedCount ? `${rentedCount} en location` : '', unavailCount - rentedCount > 0 ? `${unavailCount - rentedCount} à l'arrêt` : ''].filter(Boolean).join(' · ') : 'Tout le parc est libre'} />
          <Kpi value={occPct != null ? `${occPct} %` : '—'} label="Occupation (30 j)" color={T.warn}
            sub={occPct != null ? <span style={{ display: 'block', height: 4, borderRadius: 2, background: 'rgba(var(--dz-ink-rgb),0.053)', marginTop: 6 }}><span style={{ display: 'block', height: '100%', width: `${Math.min(100, occPct)}%`, borderRadius: 2, background: `linear-gradient(90deg, ${tone(T.warn, 0.5)}, ${T.warn})` }} /></span> : undefined} />
          {!isHouari && <Kpi value={avgMargin != null ? `${fmt(avgMargin)} ${cur}` : '—'} label="Marge moyenne / jour" color={T.accent} />}
          {!isHouari && <Kpi value={margins.length ? `${fmt(Math.max(...margins))} ${cur}` : '—'} label="Meilleure marge / jour" color={T.violet}
            sub={(() => { const best = cars.find(c => { const p = priceOf(c); return p.h != null && p.k != null && (p.k - p.h) === Math.max(...margins); }); return best?.name; })()} />}
        </KpiGrid>

        <div style={{ marginBottom: 14 }}>
          <Chips<CarFilter> value={filter} onChange={setFilter} items={[
            { id: 'all', label: 'Toutes', count: cars.length },
            { id: 'on', label: 'Disponibles', count: availCount },
            { id: 'off', label: 'Indisponibles', count: unavailCount },
          ]} />
        </div>

        {loading && !cars.length ? (
          <SkeletonCards count={3} height={250} />
        ) : shown.length === 0 ? (
          <Empty icon="🚗" title={cars.length ? 'Aucune voiture dans ce filtre' : 'Aucun véhicule'} text={cars.length ? 'Change de filtre pour voir le reste du parc.' : 'Appuie sur « ＋ Ajouter » en haut.'} />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: 14 }}>
            {shown.map(car => {
              const stat   = intel?.stats.find(s => s.car_name === car.name);
              const rev30d = stat ? Math.round(stat.revenue_30d) : 0;
              const occ30d = stat ? Math.round(stat.occupancy_pct) : 0;
              const { h, k } = priceOf(car);
              const margin = h != null && k != null ? k - h : null;
              const repair = !car.available && (car.maintenance_note ?? '').startsWith('🔧');
              const rent   = car.available ? rented[car.id] : undefined;
              const stCol  = rent ? T.accent : car.available ? T.ok : repair ? T.warn : T.bad;
              const stLbl  = rent ? `En location → ${rent.until.slice(8)}/${rent.until.slice(5, 7)}${rent.client ? ` · ${rent.client.split(' ')[0]}` : ''}` : car.available ? 'Disponible' : repair ? 'Au garage' : 'Indisponible';
              const note   = !car.available && car.maintenance_note ? car.maintenance_note.replace(/^🔧\s*/, '') : '';
              return (
                <div key={car.id} style={{ borderRadius: 22, overflow: 'hidden', background: `linear-gradient(180deg, ${T.surface2}, ${T.surface})`, border: `1px solid ${car.available ? T.line : tone(stCol, 0.35)}`, boxShadow: '0 18px 40px -24px rgba(15,17,30,0.198)' }}>
                  {/* Photo pleine largeur */}
                  <div onClick={() => setDetail(car)} role="button" aria-label={`Fiche ${car.name}`} style={{ position: 'relative', aspectRatio: '16 / 10', background: '#e9ebee', overflow: 'hidden', cursor: 'pointer' }}>
                    <CarPhoto url={car.image_url ?? null} name={car.name} col={stCol} />
                    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.30) 0%, transparent 22%, transparent 62%, rgba(0,0,0,0.78) 100%)', pointerEvents: 'none' }} />
                    {!car.available && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.25)', backdropFilter: 'grayscale(0.7)', pointerEvents: 'none' }} />}
                    <div style={{ position: 'absolute', top: 12, left: 12 }}><Badge color={stCol} solid>{stLbl}</Badge></div>
                    <div onClick={e => e.stopPropagation()} style={{ position: 'absolute', top: 10, right: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Toggle label={`${car.name} disponible`} on={car.available} busy={toggling === car.id} onChange={() => void toggle(car)} />
                    </div>
                    <div style={{ position: 'absolute', left: 14, right: 14, bottom: 10, textShadow: '0 1px 8px rgba(0,0,0,0.55)' }}>
                      <div style={{ fontSize: 21, fontWeight: 660, letterSpacing: '-0.02em', color: '#ffffff', fontFamily: T.display, lineHeight: 1.15 }}>{car.name}{towns[car.id] && <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0, marginLeft: 8, opacity: 0.85 }}>{towns[car.id]}</span>}</div>
                      <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.8)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ textTransform: 'capitalize' }}>{[car.category, car.fuel].filter(Boolean).join(' · ') || 'Standard'}</span><span style={{ marginLeft: 'auto', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 620, color: '#ffffff' }}>Voir la fiche ›</span></div>
                    </div>
                  </div>

                  {note && <div style={{ margin: '12px 14px 0', padding: '9px 12px', borderRadius: 12, background: tone(stCol, 0.1), border: `1px solid ${tone(stCol, 0.3)}`, color: stCol, fontSize: 13, fontWeight: 600 }}>{repair ? '🔧 ' : '⛔ '}{note}</div>}

                  {/* Prix : Houari / Client / Marge */}
                  <div style={{ display: 'grid', gridTemplateColumns: isHouari ? '1fr' : 'repeat(3, minmax(0,1fr))', margin: '12px 14px 0', borderRadius: 14, border: `1px solid ${T.line}`, background: 'rgba(var(--dz-ink-rgb),0.015)' }}>
                    {!isHouari && <PriceCell label="Proprio" value={h} cur={cur} color={T.muted} />}
                    <PriceCell label={isHouari ? 'Prix de location' : 'Client'} value={k} cur={cur} color={T.text} divider={!isHouari} />
                    {!isHouari && <PriceCell label="Marge" value={margin} cur={cur} color={margin != null && margin > 0 ? T.ok : T.bad} divider plus />}
                  </div>

                  {/* Activité 30 jours */}
                  {(rev30d > 0 || occ30d > 0) && (
                    <div style={{ margin: '12px 14px 0', display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ fontSize: 12.5, color: T.muted, whiteSpace: 'nowrap' }}>30 j · <b style={{ color: T.text }}>{rev30d >= 1000 ? `${(rev30d / 1000).toFixed(1)} k€` : `${rev30d} €`}</b></div>
                      <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.053)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${Math.min(100, occ30d)}%`, borderRadius: 3, background: `linear-gradient(90deg, ${tone(T.accent, 0.5)}, ${T.accent})` }} />
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 620, color: T.accent, minWidth: 38, textAlign: 'right' }}>{occ30d} %</div>
                    </div>
                  )}

                  {/* Actions */}
                  <div style={{ display: 'flex', gap: 8, padding: 14 }}>
                    <ActionBtn icon="📅" label="Réserver" color={T.accent} onClick={() => setBookCar(car)} />
                    <ActionBtn icon="✏️" label={isHouari ? 'Prix' : 'Modifier'} color={T.accent} onClick={() => isHouari ? setEditCar(car) : setFormCar(car)} />
                    <ActionBtn icon="🖼️" label="Photos" color={T.ok} onClick={() => setGallery({ kind: 'car', id: car.id, name: car.name })} />
                    <ActionBtn icon="📷" label="État" color={T.warn} onClick={() => setInspect({ kind: 'vehicle', name: car.name })} />
                    {!isHouari && <AssocBtn kind="voiture" id={car.id} />}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {detail && (
        <CarDetailSheet
          car={cars.find(c => c.id === detail.id) ?? detail}
          isHouari={isHouari}
          stat={intel?.stats.find(s => s.car_name === detail.name)}
          busy={toggling === detail.id}
          onClose={() => setDetail(null)}
          onToggle={(c) => void toggle(c)}
          onBook={(c) => setBookCar(c)}
          onPrice={(c) => isHouari ? setEditCar(c) : setFormCar(c)}
          onPhotos={(c) => setGallery({ kind: 'car', id: c.id, name: c.name })}
          onInspect={(c) => setInspect({ kind: 'vehicle', name: c.name })}
        />
      )}

      {gallery && (
        <PhotoGallery kind={gallery.kind} id={gallery.id} name={gallery.name} onClose={() => setGallery(null)} onChanged={() => void load()} />
      )}

      {inspect && (
        <InspectionModal kind={inspect.kind} subject={inspect.name} sessionId={sessionId.current} onClose={() => setInspect(null)} />
      )}

      {editCar && (
        <CarEditModal
          car={editCar}
          isHouari={isHouari}
          onClose={() => setEditCar(null)}
          onSaved={(updated) => { setCars(cs => cs.map(c => c.id === updated.id ? updated : c)); setEditCar(null); setMsg('✅ Prix mis à jour partout (site, admin, Dzaryx)'); }}
        />
      )}

      {formCar && (
        <CarFormModal
          actor={actor}
          car={formCar === 'new' ? null : (cars.find(c => c.id === formCar.id) ?? formCar)}
          onClose={() => setFormCar(null)}
          onDeleted={(id, m) => { setFormCar(null); setDetail(null); setCars(cs => cs.filter(c => c.id !== id)); setMsg(m, 6000); }}
          onSaved={(saved, isNew, note) => {
            if (actor === 'kouider') business.carRules().then(r => setRules(r.rules)).catch(() => {});
            setFormCar(null);
            setCars(cs => isNew ? [...cs, saved] : cs.map(c => c.id === saved.id ? saved : c));
            if (isNew) { setMsg(note ?? `✅ ${saved.name} ajoutée au site — ajoute les photos`, note ? 8000 : 3500); setGallery({ kind: 'car', id: saved.id, name: saved.name }); }
            else setMsg(note ?? '✅ Fiche mise à jour partout (site, Dzaryx)', note ? 6000 : 3500);
          }}
        />
      )}

      {bookCar && (
        <BookingCalendarModal
          car={bookCar}
          isHouari={isHouari}
          onClose={() => setBookCar(null)}
          onCreated={(n) => { setBookCar(null); setMsg(n ? `✅ ${n} réservation${n > 1 ? 's' : ''} créée${n > 1 ? 's' : ''}` : '❌ Aucune réservation créée'); void load(); }}
        />
      )}
    </div>
  );
}

// ── Fiche complète d'un véhicule ─────────────────────────────────────────────
const dayDiff = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso.slice(0, 10) + 'T00:00:00'); const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 86400000);
};
const frDate = (iso?: string | null) => iso ? new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

function InfoRow({ label, value, color, hint }: { label: string; value: React.ReactNode; color?: string; hint?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 0', borderBottom: `1px solid ${T.line}` }}>
      <div style={{ flex: 1, fontSize: 14, color: T.muted }}>{label}</div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 14.5, fontWeight: 620, color: color ?? T.text }}>{value}</div>
        {hint != null && <div style={{ fontSize: 12, color: color ?? T.faint, marginTop: 1 }}>{hint}</div>}
      </div>
    </div>
  );
}

function ExpiryRow({ label, iso }: { label: string; iso?: string | null }) {
  const d = dayDiff(iso);
  const col = d == null ? T.faint : d < 0 ? T.bad : d <= 30 ? T.warn : T.ok;
  const hint = d == null ? 'non renseigné' : d < 0 ? `expiré depuis ${-d} j` : d === 0 ? 'expire aujourd\'hui' : `dans ${d} j`;
  return d == null
    ? <InfoRow label={label} value="non renseigné" color={T.faint} />
    : <InfoRow label={label} value={frDate(iso)} color={col} hint={hint} />;
}

function CarDetailSheet({ car, isHouari, stat, busy, onClose, onToggle, onBook, onPrice, onPhotos, onInspect }: {
  car: Car; isHouari: boolean; stat?: { revenue_30d: number; occupancy_pct: number }; busy: boolean;
  onClose: () => void; onToggle: (c: Car) => void; onBook: (c: Car) => void; onPrice: (c: Car) => void; onPhotos: (c: Car) => void; onInspect: (c: Car) => void;
}) {
  const [photos, setPhotos] = useState<string[]>(car.image_url ? [car.image_url] : []);
  const [bookings, setBookings] = useState<Array<{ client_name: string; start_date: string; end_date: string; status: string }>>([]);
  useEffect(() => {
    business.carPhotos(car.id).then(r => { if (r.photos.length) setPhotos(r.photos.map(p => p.url)); }).catch(() => {});
    business.fetchBookings().then(r => {
      const today = ymdBxl();
      setBookings((r.bookings ?? []).filter(b => (b as unknown as { car_id?: string }).car_id === car.id
        && !['cancelled', 'rejected', 'CANCELLED', 'REJECTED'].includes(b.status) && (b.end_date ?? '').slice(0, 10) >= today)
        .sort((a, b) => a.start_date.localeCompare(b.start_date)).slice(0, 5)
        .map(b => ({ client_name: b.client_name, start_date: b.start_date, end_date: b.end_date, status: b.status })));
    }).catch(() => {});
  }, [car.id]);

  const cur = isHouari ? 'DA' : '€';
  const h = isHouari ? (car.houari_base_price ?? null) : (car.base_price ?? null);
  const k = isHouari ? (car.houari_resale_price ?? null) : (car.resale_price ?? null);
  const margin = h != null && k != null ? k - h : null;
  const repair = !car.available && (car.maintenance_note ?? '').startsWith('🔧');
  const stCol = car.available ? T.ok : repair ? T.warn : T.bad;
  const kmLeft = car.next_service_km != null && car.current_km != null ? car.next_service_km - car.current_km : null;
  const today = ymdBxl();

  return (
    <Sheet
      title={car.name}
      subtitle={<span style={{ textTransform: 'capitalize' }}>{[car.category, car.fuel, car.transmission, car.seats ? `${car.seats} places` : null].filter(Boolean).join(' · ') || 'Véhicule du parc'}</span>}
      onClose={onClose}
      footer={<div style={{ display: 'flex', gap: 8, width: '100%' }}>
        <ActionBtn icon="📅" label="Réserver" onClick={() => onBook(car)} />
        <ActionBtn icon="✏️" label="Prix" onClick={() => onPrice(car)} />
        <ActionBtn icon="🖼️" label="Photos" color={T.ok} onClick={() => onPhotos(car)} />
        <ActionBtn icon="📷" label="État" color={T.warn} onClick={() => onInspect(car)} />
      </div>}
    >
      {/* Photos (défilement) */}
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', scrollSnapType: 'x mandatory', margin: '0 -18px 14px', padding: '0 18px', scrollbarWidth: 'none' }}>
        {photos.length ? photos.map((u, i) => (
          <button key={u} onClick={() => onPhotos(car)} style={{ flex: '0 0 82%', height: 190, borderRadius: 16, border: `1px solid ${T.line}`, background: `${T.surface2} url(${u}) center/cover`, scrollSnapAlign: 'start', cursor: 'pointer', position: 'relative', padding: 0 }}>
            <span style={{ position: 'absolute', bottom: 8, right: 8, fontSize: 12, fontWeight: 620, padding: '3px 8px', borderRadius: 8, background: 'rgba(0,0,0,0.6)', color: '#fff' }}>{i + 1}/{photos.length}</span>
          </button>
        )) : (
          <button onClick={() => onPhotos(car)} style={{ flex: '1 0 100%', height: 150, borderRadius: 16, border: `1px dashed ${T.lineStrong}`, background: 'transparent', color: T.accent, fontSize: 15, fontWeight: 620, cursor: 'pointer', fontFamily: T.font }}><Ico e="📷" />Ajouter des photos</button>
        )}
      </div>

      {/* Statut */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 16, background: tone(stCol, 0.08), border: `1px solid ${tone(stCol, 0.3)}`, marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 660, color: stCol }}>{car.available ? 'Disponible' : repair ? 'Au garage' : 'Indisponible'}</div>
          {car.maintenance_note && !car.available && <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{car.maintenance_note.replace(/^🔧\s*/, '')}</div>}
        </div>
        <Toggle on={car.available} busy={busy} onChange={() => onToggle(car)} />
      </div>

      {/* Prix */}
      <div style={{ display: 'grid', gridTemplateColumns: isHouari ? '1fr' : 'repeat(3, minmax(0,1fr))', borderRadius: 14, border: `1px solid ${T.line}`, background: 'rgba(var(--dz-ink-rgb),0.015)', marginBottom: 14 }}>
        {!isHouari && <PriceCell label="Proprio" value={h} cur={cur} color={T.muted} />}
        <PriceCell label={isHouari ? 'Prix de location' : 'Client'} value={k} cur={cur} color={T.text} divider={!isHouari} />
        {!isHouari && <PriceCell label="Marge" value={margin} cur={cur} color={margin != null && margin > 0 ? T.ok : T.bad} divider plus />}
      </div>

      {/* Réservations */}
      <SectionTitle>Réservations à venir</SectionTitle>
      {bookings.length === 0 ? (
        <div style={{ fontSize: 14, color: T.muted, marginBottom: 14 }}>Aucune réservation en cours ou à venir.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
          {bookings.map((b, i) => {
            const now = b.start_date.slice(0, 10) <= today;
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 13, background: 'rgba(var(--dz-ink-rgb),0.022)', border: `1px solid ${now ? tone(T.accent, 0.4) : T.line}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 620, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.client_name}</div>
                  <div style={{ fontSize: 12.5, color: T.muted }}>{frDate(b.start_date)} → {frDate(b.end_date)}</div>
                </div>
                {now && <Badge color={T.accent}>En cours</Badge>}
              </div>
            );
          })}
        </div>
      )}

      {/* Activité */}
      {stat && (stat.revenue_30d > 0 || stat.occupancy_pct > 0) && (
        <>
          <SectionTitle>Activité 30 jours</SectionTitle>
          <KpiGrid>
            <Kpi value={`${Math.round(stat.revenue_30d).toLocaleString('fr-FR')} €`} label="Chiffre d'affaires" color={T.accent} />
            <Kpi value={`${Math.round(stat.occupancy_pct)} %`} label="Occupation" color={T.warn} />
          </KpiGrid>
        </>
      )}

      {/* Entretien & papiers */}
      <SectionTitle>Entretien & papiers</SectionTitle>
      <div style={{ marginBottom: 14 }}>
        <InfoRow label="Kilométrage" value={car.current_km != null ? `${car.current_km.toLocaleString('fr-FR')} km` : '—'} color={car.current_km == null ? T.faint : undefined} />
        <InfoRow label="Prochaine vidange" value={car.next_service_km != null ? `${car.next_service_km.toLocaleString('fr-FR')} km` : car.next_service_date ? frDate(car.next_service_date) : '—'}
          color={kmLeft != null ? (kmLeft <= 0 ? T.bad : kmLeft <= 1000 ? T.warn : T.ok) : (car.next_service_km == null && !car.next_service_date ? T.faint : undefined)}
          hint={kmLeft != null ? (kmLeft <= 0 ? `dépassée de ${(-kmLeft).toLocaleString('fr-FR')} km` : `dans ${kmLeft.toLocaleString('fr-FR')} km`) : undefined} />
        <InfoRow label="Dernier entretien" value={car.last_service_date ? frDate(car.last_service_date) : '—'} color={car.last_service_date ? undefined : T.faint} hint={car.last_service_km != null ? `${car.last_service_km.toLocaleString('fr-FR')} km` : undefined} />
        <ExpiryRow label="Assurance" iso={car.insurance_expiry} />
        <ExpiryRow label="Contrôle technique" iso={car.technical_expiry} />
        <ExpiryRow label="Vignette" iso={car.vignette_expiry} />
      </div>
      {(car.description || car.service_notes) && (
        <>
          <SectionTitle>Notes</SectionTitle>
          {car.description && <div style={{ fontSize: 14, color: T.text, lineHeight: 1.5, marginBottom: 8 }}>{car.description}</div>}
          {car.service_notes && <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>🔧 {car.service_notes}</div>}
        </>
      )}
      <div style={{ fontSize: 12.5, color: T.faint, textAlign: 'center', marginTop: 14 }}>Pour remplir le kilométrage ou les dates de papiers, dis-le à Dzaryx (ex. « la Clio Diesel est à 84 000 km »).</div>
    </Sheet>
  );
}

function PriceCell({ label, value, cur, color, divider, plus }: { label: string; value: number | null; cur: string; color: string; divider?: boolean; plus?: boolean }) {
  return (
    <div style={{ padding: '10px 8px', textAlign: 'center', borderLeft: divider ? `1px solid ${T.line}` : 'none', minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: T.faint, fontWeight: 600, marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 660, color, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
        {value == null ? '—' : <>{plus && value > 0 ? '+' : ''}{fmt(value)}<span style={{ fontSize: 12, fontWeight: 600, color: T.faint }}> {cur}/j</span></>}
      </div>
    </div>
  );
}

// ── Création de réservation(s) via calendrier (1 ou plusieurs clients) ─────────
interface BkEntry { client: string; phone: string; start: string; end: string }
function BookingCalendarModal({ car, isHouari, onClose, onCreated }: {
  car: Car; isHouari: boolean; onClose: () => void; onCreated: (n: number) => void;
}) {
  const cur = isHouari ? 'DA' : '€';
  const defPrice = isHouari ? (car.houari_resale_price ?? null) : (car.resale_price ?? null);
  const ownerPrice = isHouari ? null : (car.base_price ?? null);
  const [month, setMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [booked, setBooked] = useState<Set<string>>(new Set());
  const [entries, setEntries] = useState<BkEntry[]>([]);
  const [client, setClient] = useState(''); const [phone, setPhone] = useState('');
  const [price, setPrice] = useState(defPrice != null ? String(defPrice) : '');
  const [selStart, setSelStart] = useState<string | null>(null);
  const [selEnd, setSelEnd] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  // Charger les dates déjà réservées de cette voiture
  useEffect(() => {
    business.fetchBookings().then(r => {
      const s = new Set<string>();
      (r.bookings ?? []).forEach(b => {
        const cid = (b as unknown as { car_id?: string }).car_id;
        if (cid !== car.id) return;
        if (['cancelled', 'rejected', 'REJECTED', 'CANCELLED'].includes(b.status)) return;
        eachDay(b.start_date, b.end_date).forEach(d => s.add(d));
      });
      setBooked(s);
    }).catch(() => {});
  }, [car.id]);

  const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const reservedSet = new Set<string>([...booked, ...entries.flatMap(e => eachDay(e.start, e.end))]);

  const onDay = (d: string) => {
    if (reservedSet.has(d)) return;
    if (!selStart || (selStart && selEnd)) { setSelStart(d); setSelEnd(null); return; }
    if (d < selStart) { setSelStart(d); return; }
    // vérifie qu'aucune date réservée dans l'intervalle
    const range = eachDay(selStart, d);
    if (range.some(x => reservedSet.has(x))) { setErr('Intervalle chevauche une date déjà prise'); setTimeout(() => setErr(''), 2500); return; }
    setSelEnd(d);
  };

  const addEntry = () => {
    if (!client.trim() || !selStart || !selEnd) { setErr('Nom + dates requis'); setTimeout(() => setErr(''), 2000); return; }
    setEntries(e => [...e, { client: client.trim(), phone: phone.trim(), start: selStart, end: selEnd }]);
    setClient(''); setPhone(''); setSelStart(null); setSelEnd(null);
  };

  const createAll = async () => {
    const list = [...entries];
    if (client.trim() && selStart && selEnd) list.push({ client: client.trim(), phone: phone.trim(), start: selStart, end: selEnd });
    if (!list.length) { setErr('Ajoute au moins un client + dates'); setTimeout(() => setErr(''), 2000); return; }
    const ppd = price ? Number(price) : (defPrice ?? 0);
    setSaving(true);
    let ok = 0; const left: BkEntry[] = [], why: string[] = [];
    for (const e of list) {
      const nb = nights(e.start, e.end);
      try {
        await business.createBooking({
          client_name: e.client, client_phone: e.phone || null,
          car_id: car.id, start_date: e.start, end_date: e.end, nb_days: nb,
          client_price_per_day: ppd || null,
          owner_price_per_day: ownerPrice,
          final_price: Math.round(ppd * nb * 100) / 100,
          currency: isHouari ? 'DZD' : 'EUR',
          rented_by: isHouari ? 'Houari' : 'Kouider',
          initial_status: 'CONFIRMED',
        });
        ok++;
      } catch (x) { left.push(e); why.push(`${e.client} : ${errMsg(x)}`); }
    }
    setSaving(false);
    if (!left.length) { onCreated(ok); return; }
    // 20/12 : un client refusé par le serveur disparaissait sans un mot → il reste dans la liste, avec la raison
    setEntries(left); setClient(''); setPhone(''); setSelStart(null); setSelEnd(null);
    setBooked(b => new Set([...b, ...list.filter(e => !left.includes(e)).flatMap(e => eachDay(e.start, e.end))]));
    setErr(`${ok ? `✅ ${ok} créée${ok > 1 ? 's' : ''}. ` : ''}❌ Pas créée : ${why.join(' · ')}`);
  };

  const totalClients = entries.length + (client.trim() && selStart && selEnd ? 1 : 0);
  const first = new Date(month.y, month.m, 1);
  const startWeekday = (first.getDay() + 6) % 7; // lundi=0
  const daysInMonth = new Date(month.y, month.m + 1, 0).getDate();
  const _t = new Date();
  const todayIso = `${_t.getFullYear()}-${String(_t.getMonth() + 1).padStart(2, '0')}-${String(_t.getDate()).padStart(2, '0')}`;
  const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

  const nbSel = selStart && selEnd ? nights(selStart, selEnd) : 0;
  const ppdNum = price ? Number(price) : (defPrice ?? 0);
  return (
    <Sheet
      title={`Réserver · ${car.name}`}
      subtitle="Un ou plusieurs clients — les jours déjà pris sont en rouge"
      onClose={onClose}
      footer={<>
        <Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn>
        <Btn variant="primary" onClick={() => void createAll()} disabled={saving || totalClients === 0} style={{ flex: 2 }}>
          {saving ? 'Création…' : totalClients ? `Créer ${totalClients} réservation${totalClients > 1 ? 's' : ''}` : 'Choisis des dates'}
        </Btn>
      </>}
    >
      {/* Calendrier */}
      <div style={{ background: 'rgba(var(--dz-ink-rgb),0.015)', border: `1px solid ${T.line}`, borderRadius: 18, padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <button onClick={() => setMonth(s => s.m === 0 ? { y: s.y - 1, m: 11 } : { y: s.y, m: s.m - 1 })} style={calNav} aria-label="Mois précédent">‹</button>
          <span style={{ fontSize: 16, fontWeight: 620, color: T.text }}>{MONTHS[month.m]} {month.y}</span>
          <button onClick={() => setMonth(s => s.m === 11 ? { y: s.y + 1, m: 0 } : { y: s.y, m: s.m + 1 })} style={calNav} aria-label="Mois suivant">›</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 4, marginBottom: 6 }}>
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <div key={i} style={{ textAlign: 'center', fontSize: 11.5, fontWeight: 600, color: T.faint }}>{d}</div>)}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 4 }}>
          {Array.from({ length: startWeekday }).map((_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1; const d = iso(month.y, month.m, day);
            const past = d < todayIso;
            const isBooked = reservedSet.has(d);
            const isEdge = d === selStart || d === selEnd;
            const inSel = selStart && (isEdge || (selEnd && d >= selStart && d <= selEnd));
            const disabled = past || isBooked;
            const bg = isBooked ? tone(T.bad, 0.18) : isEdge ? T.accent : inSel ? tone(T.accent, 0.25) : past ? 'transparent' : 'rgba(var(--dz-ink-rgb),0.03)';
            const fg = isBooked ? T.bad : isEdge ? '#0b0a12' : inSel ? T.text : past ? '#34405c' : T.text;
            return (
              <button key={day} onClick={() => !disabled && onDay(d)} disabled={disabled}
                style={{ aspectRatio: '1', minHeight: 38, borderRadius: 10, border: d === todayIso ? `1px solid ${tone(T.accent, 0.6)}` : 'none', background: bg, color: fg, fontSize: 14, fontWeight: inSel ? 640 : 500, cursor: disabled ? 'default' : 'pointer', fontFamily: T.font, textDecoration: isBooked ? 'line-through' : 'none' }}>
                {day}
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: 13, color: selStart ? T.accent : T.muted, marginTop: 12, textAlign: 'center', fontWeight: 600 }}>
          {selStart && !selEnd ? `Début le ${selStart.slice(8)}/${selStart.slice(5, 7)} — touche la date de fin` : selStart && selEnd ? `${selStart.slice(8)}/${selStart.slice(5, 7)} → ${selEnd.slice(8)}/${selEnd.slice(5, 7)} · ${nbSel} jour${nbSel > 1 ? 's' : ''}${ppdNum ? ` · ${fmt(ppdNum * nbSel)} ${cur}` : ''}` : 'Touche la date de début'}
        </div>
      </div>

      <Field label="Client">
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={client} onChange={e => setClient(e.target.value)} placeholder="Nom du client" style={{ ...inputStyle, flex: 1 }} />
          <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Téléphone" inputMode="tel" style={{ ...inputStyle, flex: 1 }} />
        </div>
      </Field>
      <Field label={`Prix par jour (${cur})`} hint={ownerPrice != null ? `Prix proprio : ${fmt(ownerPrice)} ${cur}/j` : undefined}>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={price} onChange={e => setPrice(e.target.value)} type="number" inputMode="decimal" placeholder={`ex. ${defPrice ?? 30}`} style={{ ...inputStyle, flex: 1 }} />
          <Btn onClick={addEntry} style={{ flexShrink: 0 }}>+ Autre client</Btn>
        </div>
      </Field>

      {entries.length > 0 && (
        <>
          <SectionTitle>Déjà ajoutés</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8 }}>
            {entries.map((e, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(var(--dz-ink-rgb),0.022)', border: `1px solid ${T.line}`, borderRadius: 13, padding: '10px 12px' }}>
                <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: T.text }}>{e.client}</span>
                <span style={{ fontSize: 12.5, color: T.muted }}>{e.start.slice(8)}/{e.start.slice(5, 7)} → {e.end.slice(8)}/{e.end.slice(5, 7)}</span>
                <button onClick={() => setEntries(x => x.filter((_, j) => j !== i))} aria-label="Retirer" style={{ width: 30, height: 30, borderRadius: 9, border: 'none', background: tone(T.bad, 0.12), color: T.bad, fontSize: 13, cursor: 'pointer' }}>✕</button>
              </div>
            ))}
          </div>
        </>
      )}

      {err && <div style={{ fontSize: 13.5, fontWeight: 600, color: T.bad, textAlign: 'center', marginTop: 4 }}>{err}</div>}
    </Sheet>
  );
}

// liste des jours (ISO local) entre start et end inclus.
// Format LOCAL (pas toISOString = UTC, qui décale d'un jour en UTC+1).
/** Jours FACTURÉS = tranches de 24 h (03/11 → 07/11 = 4), comme le serveur. `eachDay` compte aussi le jour du retour (calendrier). */
const nights = (start: string, end: string) => Math.max(1, eachDay(start, end).length - 1);
function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  const s = new Date(start.slice(0, 10) + 'T00:00:00'); const e = new Date(end.slice(0, 10) + 'T00:00:00');
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return out;
}
const calNav: CSSProperties = { width: 40, height: 40, borderRadius: 12, border: `1px solid ${T.line}`, background: 'rgba(var(--dz-ink-rgb),0.022)', color: T.accent, fontSize: 20, cursor: 'pointer' };

// ── Édition prix voiture (Kouider €, Houari DZD) ──────────────────────────────
function CarEditModal({ car, isHouari, onClose, onSaved }: {
  car: Car; isHouari: boolean; onClose: () => void; onSaved: (c: Car) => void;
}) {
  const cur = isHouari ? 'DA' : '€';
  const initOwner  = isHouari ? car.houari_base_price   : car.base_price;
  const initClient = isHouari ? car.houari_resale_price : car.resale_price;
  const [owner, setOwner]   = useState(initOwner  != null ? String(initOwner)  : '');
  const [client, setClient] = useState(initClient != null ? String(initClient) : '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const save = async () => {
    setSaving(true); setErr('');
    const o = owner  ? Number(owner)  : null;
    const c = client ? Number(client) : null;
    // Houari = propriétaire → pas de prix proprio, juste le prix client (DZD).
    const payload: Record<string, unknown> = isHouari
      ? { houari_resale_price: c }
      : { base_price: o, resale_price: c };
    try {
      const r = await business.updateCar(car.id, payload);
      onSaved(r.car ?? { ...car, ...payload });
    } catch { setErr('Échec. Réessaie.'); setSaving(false); }
  };

  const o = owner ? Number(owner) : null;
  const c = client ? Number(client) : null;
  const marge = o != null && c != null ? c - o : null;
  return (
    <Sheet
      title={`Prix · ${car.name}`}
      subtitle={isHouari ? 'Tarifs Houari — en dinars (DA)' : 'Changé ici = changé partout : site, admin, Dzaryx, simulateur'}
      onClose={onClose}
      footer={<>
        <Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn>
        <Btn variant="primary" onClick={() => void save()} disabled={saving} style={{ flex: 2 }}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
      </>}
    >
      {!isHouari && (
        <Field label={`Prix payé au propriétaire / jour (${cur})`}>
          <input value={owner} onChange={e => setOwner(e.target.value)} type="number" inputMode="decimal" placeholder="ex. 16" style={inputStyle} />
        </Field>
      )}
      <Field label={`Prix ${isHouari ? 'de location' : 'client'} / jour (${cur})`} hint={isHouari ? undefined : 'C\'est le prix affiché sur le site.'}>
        <input value={client} onChange={e => setClient(e.target.value)} type="number" inputMode="decimal" placeholder={isHouari ? 'ex. 7000' : 'ex. 30'} style={inputStyle} />
      </Field>
      {!isHouari && marge != null && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderRadius: 14, background: tone(marge > 0 ? T.ok : T.bad, 0.1), border: `1px solid ${tone(marge > 0 ? T.ok : T.bad, 0.3)}` }}>
          <span style={{ fontSize: 14, color: T.muted, fontWeight: 600 }}>Ta marge</span>
          <span style={{ fontSize: 22, fontWeight: 660, color: marge > 0 ? T.ok : T.bad }}>{marge > 0 ? '+' : ''}{fmt(marge)} {cur}/j</span>
        </div>
      )}
      {err && <div style={{ fontSize: 13.5, fontWeight: 600, color: T.bad, textAlign: 'center', marginTop: 10 }}>{err}</div>}
    </Sheet>
  );
}


// ── Fiche complète : ajouter / modifier une voiture (24/11 « ça doit être plus simple à partir de PARC ») ──
// Tout en un seul écran, en euros (le site affichait « 25 DA » quand l'admin du site laissait la devise sur Dinar).
const CATS: [string, string][] = [['citadine', 'Citadine'], ['berline', 'Berline'], ['SUV', 'SUV'], ['familiale', 'Familiale'], ['premium', 'Premium'], ['utilitaire', 'Utilitaire'], ['buggy', 'Buggy'], ['quad', 'Quad'], ['moto', 'Moto'], ['jet-ski', 'Jet-ski'], ['bateau', 'Bateau'], ['autre', 'Autre']];
// 29/12 : buggy, jet-ski, bateau… : pas de boîte sur l'eau, d'autres nombres de places, 1 jour minimum
const isFun = (c: string) => ['buggy', 'quad', 'moto', 'jet-ski', 'bateau', 'autre'].includes(c.toLowerCase());
const onWater = (c: string) => ['jet-ski', 'bateau'].includes(c.toLowerCase());
function Pills({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {items.map(([v, l]) => {
        const on = value.toLowerCase() === v.toLowerCase();
        return <button key={v} type="button" onClick={() => onChange(v)} style={{ padding: '9px 14px', borderRadius: 12, border: `1px solid ${on ? T.accent : T.line}`, background: on ? tone(T.accent, 0.14) : T.surface2, color: on ? T.accent : T.text, fontSize: 14, fontWeight: 620, cursor: 'pointer' }}>{l}</button>;
      })}
    </div>
  );
}
// 20/12 (Kouider : « je dois pouvoir noter moi l'âge, pas seulement ce qu'il me propose, si je peux 18 je le ferai ») : de 18 ans, + case libre partout
const AGES: [string, string][] = [['18', '18 ans'], ['19', '19 ans'], ['20', '20 ans'], ['21', '21 ans'], ['23', '23 ans'], ['25', '25 ans'], ['28', '28 ans'], ['30', '30 ans'], ['35', '35 ans']];
const ageBad = (v: string) => v !== '' && !(Number(v) >= 18 && Number(v) <= 80);
/** Âge : boutons rapides + n'importe quel âge de 18 à 80 écrit à la main. */
function AgeField({ value, onChange, inherit }: { value: string; onChange: (v: string) => void; inherit?: string }) {
  const items: [string, string][] = [...(inherit ? [['', inherit] as [string, string]] : []), ...AGES, ...(value && !AGES.some(a => a[0] === value) ? [[value, `${value} ans`] as [string, string]] : [])];
  return <>
    <Pills items={items} value={value} onChange={onChange} />
    <input value={value} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" placeholder="Ou écris l'âge : 18 à 80" aria-label="Autre âge" style={{ ...inputStyle, marginTop: 8, ...(ageBad(value) ? { borderColor: T.bad } : {}) }} />
    {ageBad(value) && <div style={{ fontSize: 12.5, color: T.bad, marginTop: 6 }}>L'âge doit être entre 18 et 80 ans.</div>}
  </>;
}
function RulesSheet({ rules, cars, onClose, onSaved, onCar }: { rules: RentalRules; cars: Car[]; onClose: () => void; onSaved: (r: RentalRules) => void; onCar: (r: RentalRules) => void }) {
  const [cur, setCur] = useState(rules), [pick, setPick] = useState<{ id: string; name: string } | null>(null);
  const [age, setAge] = useState(String(rules.min_age));
  const [pass, setPass] = useState(rules.passport ? 'oui' : 'non');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const n = Number(age), ok = n >= 18 && n <= 80;
  const save = async () => {
    if (!ok) { setErr('L\'âge doit être entre 18 et 80 ans.'); return; }
    setSaving(true); setErr('');
    try { onSaved((await business.setCarRules({ min_age: n, passport: pass === 'oui' })).rules); } catch { setErr('Échec de l\'enregistrement. Réessaie.'); setSaving(false); }
  };
  if (pick) return <CarCond id={pick.id} name={pick.name} onClose={() => setPick(null)} onSaved={r => { setCur(r); onCar(r); }} />;
  return (
    <Sheet title="Conditions de location" subtitle="Changé ici = changé partout : site, réponses aux clients, contrats" onClose={onClose}
      footer={<><Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" onClick={() => void save()} disabled={saving} style={{ flex: 2 }}>{saving ? 'Enregistrement…' : 'Changer partout'}</Btn></>}>
      <Field label="Âge minimum, toutes les voitures"><AgeField value={age} onChange={setAge} /></Field>
      <Field label="Passeport du client"><Pills items={[['oui', 'On le garde'], ['non', 'On le rend']]} value={pass} onChange={setPass} /></Field>
      <div style={{ fontSize: 13, lineHeight: 1.45, color: T.muted, marginBottom: 12 }}>Caution, acompte, durée, kilomètres et assurance : par ville dans AGENCES, par partenaire dans PARTENAIRES, par voiture ici.</div>
      {ok && n < 35 && <div style={{ fontSize: 13, lineHeight: 1.45, color: T.warn, marginBottom: 12 }}>Vérifie que l'assurance de chaque voiture accepte un conducteur de {n} ans.</div>}
      <Field label="Conditions voiture par voiture" hint="Touche une voiture : caution, acompte, kilomètres, âge… pour elle seule.">
        <CarCondList cars={cars} rules={cur} onPick={setPick} />
      </Field>
      {err && <div style={{ fontSize: 13.5, fontWeight: 600, color: T.bad, textAlign: 'center' }}>{err}</div>}
    </Sheet>
  );
}
function CarFormModal({ car, actor, onClose, onSaved, onDeleted }: { car: Car | null; actor: string; onClose: () => void; onSaved: (c: Car, isNew: boolean, note?: string) => void; onDeleted?: (id: string, msg: string) => void }) {
  const isNew = !car;
  const [name, setName] = useState(car?.name ?? '');
  const [category, setCategory] = useState(car?.category ?? 'citadine');
  const [fuel, setFuel] = useState(car?.fuel ?? 'essence');
  const [box, setBox] = useState(car?.transmission ?? 'manuelle');
  const [seats, setSeats] = useState(String(car?.seats ?? 5));
  const [owner, setOwner] = useState(car?.base_price != null ? String(car.base_price) : '');
  const both = useBoth(true, car?.id, actor === 'kouider');
  const equip = useEquip(true, 'car', car?.id, actor === 'kouider');
  const [client, setClient] = useState(car?.resale_price != null ? String(car.resale_price) : '');
  const [desc, setDesc] = useState(car?.description ?? '');
  const [star, setStar] = useState(!!car?.featured);   // 28/12 : en avant sur l'accueil du site
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState(false);
  const [err, setErr] = useState('');
  // 04/12 : à qui est la voiture (partenaire / à moi) et comment je gagne : prix fixe du proprio ou MON % du prix client
  type PL = { id: string; name: string; commission_pct?: number | null; offers: Array<{ id: string; car_id?: string | null; commission_pct?: number | null; pct_from_partner?: boolean }> };
  const [partners, setPartners] = useState<PL[]>([]);
  const [who, setWho] = useState<string>('');            // '' = pas précisé, 'moi', ou id partenaire
  const [mode, setMode] = useState<'fixe' | 'pct'>('fixe');
  const [pct, setPct] = useState('');
  type Own = { kind: string; associe?: string; part?: number };
  const [who0, setWho0] = useState(''), [noted, setNoted] = useState<Own | null>(null), [assoc, setAssoc] = useState(''), [share, setShare] = useState('50');   // 26/12 : « en association »
  const cities = useTowns(actor), [town, setTown] = useState('oran'), away = cities.find(x => x.id === town && x.id !== 'oran');   // 19/12 : ville de la nouvelle voiture
  // 20/12 : une voiture déjà au parc peut aussi changer de ville ici
  const [town0, setTown0] = useState('oran');
  // 20/12 : partenaires proposés = ceux de la ville choisie (et ceux dont la ville n'est pas encore dans AGENCES)
  const [byTown, setByTown] = useState<{ m: Record<string, string[]>; loose: string[] } | null>(null);
  useEffect(() => { if (cities.length) agencies.view().then(v => {
    if (car) { const t = v.cars.find(x => x.id === car.id)?.agency ?? 'oran'; setTown(t); setTown0(t); }
    if (v.content) setByTown({ m: Object.fromEntries(Object.entries(v.content.cities).map(([id, c]) => [id, c.partners.map(x => x.id)])), loose: v.content.loose.partners.map(x => x.id) });
  }).catch(() => {}); }, [car, cities.length]);
  const link = car ? partners.flatMap(x => x.offers.filter(of => of.car_id === car.id).map(of => ({ p: x, of })))[0] : undefined;
  useEffect(() => {
    const own = car && actor === 'kouider' ? apiFetch<{ owners: Record<string, Own> }>('/api/biens/owners').then(r => r.owners[`car:${car.id}`]).catch(() => undefined) : Promise.resolve(undefined);
    Promise.all([apiFetch<{ partners: PL[] }>('/api/partners'), own]).then(([r, me]) => {
      const ps = r.partners ?? []; setPartners(ps);
      if (me && me.kind !== 'partenaire') { setNoted(me); setWho(me.kind); setWho0(me.kind); setAssoc(me.associe ?? ''); setShare(String(me.part ?? 50)); return; }
      const lk = car ? ps.flatMap(x => x.offers.filter(of => of.car_id === car.id).map(of => ({ p: x, of })))[0] : undefined;
      if (lk) { setWho(lk.p.id); setWho0(lk.p.id); const pc = lk.of.commission_pct ?? (lk.of.pct_from_partner ? lk.p.commission_pct ?? null : null); if (pc != null) { setMode('pct'); setPct(String(pc)); } }
      else if (car && car.base_price === 0) setWho('moi');
    }).catch(() => {});
  }, [car]);
  // 18/12 : exception aux conditions pour cette voiture (âge, passeport)
  const [gen, setGen] = useState<RentalRules | null>(null);
  const [ageR, setAgeR] = useState('');   // '' = comme les autres
  const [passR, setPassR] = useState('');
  const [condOpen, setCondOpen] = useState(false);
  useEffect(() => { business.carRules().then(r => { setGen(r.rules); const x = car ? r.rules.cars[car.id] : undefined; setAgeR(x?.min_age != null ? String(x.min_age) : ''); setPassR(x?.passport == null ? '' : x.passport ? 'oui' : 'non'); }).catch(() => {}); }, [car]);
  const syncRules = async (id: string) => {
    const x = gen?.cars[id]; if (!gen || (car && actor === 'kouider')) return;   // voiture existante : réglé dans sa fiche conditions
    if (ageR === (x?.min_age != null ? String(x.min_age) : '') && passR === (x?.passport == null ? '' : x.passport ? 'oui' : 'non')) return;
    await business.setCarRules({ car_id: id, min_age: ageR ? Number(ageR) : null, passport: passR ? passR === 'oui' : null });
  };
  const inTown = (id: string) => !byTown || id === link?.p.id || byTown.loose.includes(id) || (byTown.m[town] ?? []).includes(id);
  const shownPartners = partners.filter(x => inTown(x.id));
  const mineCar = who === 'moi' || who === 'associe';
  useEffect(() => { if (who && !mineCar && !inTown(who)) setWho(''); }, [town, byTown]);   // ville changée : le partenaire d'une autre ville n'est plus choisi
  const c = client ? Number(client) : null;
  const o = mineCar ? 0 : mode === 'pct' && c != null && pct !== '' ? Math.round(c * (1 - Number(pct) / 100) * 100) / 100 : owner ? Number(owner) : null;
  const marge = o != null && c != null ? c - o : null;
  /** Après l'enregistrement : une seule action met d'accord PARC, PARTENAIRES, MES BIENS et les prix (26/12 ; avant, « À moi » ne faisait rien). */
  const syncWho = async (carId: string) => {
    if (!who) return;
    const mine = who === 'moi' || who === 'associe';
    if (actor === 'kouider') {
      const part = Number(share) || 50;
      if (car && who === who0 && mine && (who === 'moi' || (part === (noted?.part ?? 50) && assoc.trim() === (noted?.associe ?? '')))) return;
      const r = await apiFetch<{ text?: string }>('/api/biens/action', { method: 'POST', body: JSON.stringify({ action: 'proprio', asset: `car:${carId}`, ...(mine ? { owner: who, ...(who === 'associe' ? { associe: assoc.trim(), part } : {}) } : { owner: 'partenaire', partner: who, ...(mode === 'pct' && pct !== '' ? { pct: Number(pct) } : o != null ? { owner_price: o } : {}) }) }) });
      if (/^(❌|⚠️)/.test(r.text ?? '')) throw new Error(r.text!.slice(1).trim());
      return;
    }
    if (mine) return;
    const linked = partners.find(x => x.id === who)?.offers.find(of => of.car_id === carId);
    if (!linked) await apiFetch(`/api/partners/${who}/link-cars`, { method: 'POST', body: JSON.stringify({ car_ids: [carId] }) });
    const of = linked ?? (await apiFetch<{ partners: PL[] }>('/api/partners')).partners.find(x => x.id === who)?.offers.find(y => y.car_id === carId);
    if (of) await apiFetch(`/api/partners/${who}/offers/${of.id}`, { method: 'PATCH', body: JSON.stringify(mode === 'pct' && pct !== '' ? { commission_pct: Number(pct) } : { owner_price: o ?? 0 }) });
  };

  const write = async () => {
    if (!name.trim()) { setErr('Mets d\'abord le nom de la voiture.'); return; }
    setWriting(true); setErr('');
    try { const r = await business.describeCar({ name: name.trim(), category, fuel, transmission: box, seats: Number(seats) || 5 }); setDesc(r.description); }
    catch { setErr('Description impossible, réessaie.'); }
    setWriting(false);
  };

  const save = async () => {
    if (!name.trim()) { setErr('Le nom est obligatoire.'); return; }
    if (c == null || c <= 0) { setErr('Mets le prix client par jour (en €).'); return; }
    if (ageBad(ageR)) { setErr('L\'âge doit être entre 18 et 80 ans.'); return; }
    setSaving(true); setErr('');
    const payload: Record<string, unknown> = {
      name: name.trim(), category, fuel, ...(onWater(category) ? {} : { transmission: box }), seats: Number(seats) || 5,
      ...(mineCar && !isNew ? {} : o != null || isNew ? { base_price: o ?? 0 } : {}), resale_price: c,   // « à moi » : le prix est remis à 0 par la même action qui change le propriétaire
      currency: 'EUR', description: desc.trim() || undefined, featured: star,
    };
    try {
      if (isNew) {
        delete payload.currency;   // le serveur force EUR à la création
        if (away) payload.agency = away.id;
        const r = await business.createCar(payload);
        const ownErr = await syncWho(r.car.id).then(() => '').catch(e => errMsg(e));
        // La voiture est déjà créée : un échec ici ne doit pas la faire créer deux fois
        const rulesOk = await syncRules(r.car.id).then(() => true).catch(() => false);
        const no2 = [await both.save(r.car.id), await equip.save(r.car.id)].filter(Boolean).join(' et ');
        onSaved(r.car, true, no2 ? `⚠️ Voiture ajoutée, ${no2}` : ownErr ? `⚠️ Voiture ajoutée, mais pas son propriétaire : ${ownErr}` : rulesOk ? undefined : '⚠️ Voiture ajoutée, mais ses conditions (âge, passeport) ne sont pas enregistrées : rouvre sa fiche.');
      } else {
        if (!desc.trim()) delete payload.description;
        const r = await business.updateCar(car.id, payload);
        const ownErr = await syncWho(car.id).then(() => '').catch(e => errMsg(e));
        await syncRules(car.id);
        let note: string | undefined = ownErr ? `⚠️ Voiture enregistrée, mais pas son propriétaire : ${ownErr}` : undefined;
        if (town !== town0) await agencies.car(car.id, town).then(() => { note = away && !away.open ? `${car.name} : prévue pour ${away.city}, toujours louée à Oran jusqu'à l'ouverture` : `${car.name} : ${cities.find(x => x.id === town)?.city ?? 'Oran'}`; }).catch(() => { note = '⚠️ Voiture enregistrée, mais la ville n\'a pas changé : réessaie depuis AGENCES.'; });
        const no2 = [await both.save(car.id), await equip.save(car.id)].filter(Boolean).join(' et ');
        if (no2) note = `⚠️ ${note ? `${note} · ` : ''}Voiture enregistrée, ${no2}`;
        onSaved(r.car ?? { ...car, ...payload } as Car, false, note);
      }
    } catch { setErr('Échec de l\'enregistrement. Réessaie.'); setSaving(false); }
  };

  // 20/12 : suppression = partout (site, PARC, Dzaryx, ville, partenaire, photos, rappels). Voiture avec un historique : le serveur refuse → on propose de la retirer du site.
  const remove = async () => {
    if (!car || !onDeleted) return;
    if (!(await askOk(`Supprimer ${car.name} partout ? Elle disparaît du site, du PARC, de Dzaryx, de sa ville, de chez son partenaire, avec ses photos. Ça ne se défait pas.`, { danger: true, ok: 'Supprimer partout' }))) return;
    setSaving(true); setErr('');
    try {
      const r = await apiFetch<{ message: string }>(`/api/cars/${encodeURIComponent(car.id)}`, { method: 'DELETE' });
      onDeleted(car.id, `✅ ${r.message}`);
    } catch (e) {
      setSaving(false);
      if (errStatus(e) === 409 && car.available && await askOk(`${errMsg(e)}\n\nLa retirer du site maintenant ? Ses locations et ses comptes restent.`, { ok: 'Retirer du site' })) {
        try { const u = await business.updateCar(car.id, { available: false }); onSaved(u.car ?? { ...car, available: false }, false, `✅ ${car.name} retirée du site (son historique reste)`); } catch (e2) { setErr(errMsg(e2)); }
      } else setErr(errMsg(e));
    }
  };

  return (<>
    {condOpen && car && <CarCond id={car.id} name={car.name} onClose={() => setCondOpen(false)} onSaved={setGen} />}
    <Sheet
      title={isNew ? 'Ajouter un véhicule' : `Modifier · ${car.name}`}
      subtitle={isNew ? (away && !away.open ? `Cachée du site jusqu'à l'ouverture de ${away.city}. Les photos juste après.` : 'Elle apparaît tout de suite sur le site. Les photos juste après.') : 'Changé ici = changé partout : site, Partenaires, Mes biens, Dzaryx'}
      onClose={onClose}
      footer={<>
        <Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn>
        <Btn variant="primary" onClick={() => void save()} disabled={saving} style={{ flex: 2 }}>{saving ? 'Enregistrement…' : isNew ? (away && !away.open ? 'Ajouter au parc' : 'Ajouter au site') : 'Enregistrer'}</Btn>
      </>}
    >
      <Field label="Nom du véhicule">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="ex. Clio 5 essence" style={inputStyle} />
      </Field>
      {cities.length === 0 && actor === 'kouider' && <Field label="Ville" hint="Une seule ville pour l’instant. Ajoute une ville dans AGENCES pour pouvoir choisir ici."><Pills items={[['oran', 'Oran']]} value="oran" onChange={() => {}} /></Field>}
      {cities.length > 0 && <Field label="Ville" hint={away && !away.open ? `${away.city} n'est pas encore ouverte : la voiture reste louée à Oran jusqu'à l'ouverture.` : undefined}><Pills items={cities.map(x => [x.id, `${x.city}${x.open ? '' : ' · en préparation'}`] as [string, string])} value={town} onChange={setTown} /></Field>}
      <Field label="Catégorie"><Pills items={CATS} value={category} onChange={v => { if (isNew && isFun(v) !== isFun(category)) setSeats(isFun(v) ? '2' : '5'); setCategory(v); }} /></Field>
      <Field label="Carburant"><Pills items={[['essence', 'Essence'], ['diesel', 'Diesel'], ['hybride', 'Hybride'], ['électrique', 'Électrique']]} value={fuel} onChange={setFuel} /></Field>
      {!onWater(category) && <Field label="Boîte"><Pills items={[['manuelle', 'Manuelle'], ['automatique', 'Automatique']]} value={box} onChange={setBox} /></Field>}
      <Field label="Places"><Pills items={(isFun(category) ? ['1', '2', '3', '4', '6', '8', '10', '12'] : ['4', '5', '7', '9']).concat(seats && !(isFun(category) ? ['1', '2', '3', '4', '6', '8', '10', '12'] : ['4', '5', '7', '9']).includes(seats) ? [seats] : []).map(n => [n, n] as [string, string])} value={seats} onChange={setSeats} /></Field>
      {isNew && isFun(category) && <div style={{ fontSize: 13, lineHeight: 1.45, color: T.muted, marginBottom: 12 }}>Location dès 1 jour. Caution, durée et papiers : dans ses conditions, juste après l'ajout.</div>}
      <Field label="À qui est la voiture ?" hint={cities.length && byTown && shownPartners.length < partners.length ? `Partenaires de ${cities.find(x => x.id === town)?.city ?? 'cette ville'} seulement.${shownPartners.length ? '' : ' Aucun pour l’instant : ajoute-le dans PARTENAIRES avec cette ville.'}` : undefined}>
        <Pills items={[...shownPartners.map(x => [x.id, x.name] as [string, string]), ['moi', 'À moi'], ...(actor === 'kouider' ? [['associe', 'En association'] as [string, string]] : [])]} value={who} onChange={v => { setWho(v); const pp = partners.find(x => x.id === v); if (pp?.commission_pct != null && !link) { setMode('pct'); setPct(String(pp.commission_pct)); } }} />
      </Field>
      {who === 'associe' && <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: 10 }}><Field label="Associé"><input value={assoc} onChange={e => setAssoc(e.target.value)} style={inputStyle} /></Field><Field label="Ma part (%)"><input value={share} onChange={e => setShare(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" style={inputStyle} /></Field></div>}
      {!mineCar && <Field label="Comment tu gagnes ?"><Pills items={[['fixe', 'Prix fixe au proprio'], ['pct', 'Mon % du prix client']]} value={mode} onChange={v => setMode(v as 'fixe' | 'pct')} /></Field>}
      <div style={{ display: 'grid', gridTemplateColumns: mineCar ? '1fr' : '1fr 1fr', gap: 10 }}>
        {!mineCar && (mode === 'pct'
          ? <Field label="Ma part (%)" hint={o != null ? `Proprio : ${fmt(o)} €/j (calculé seul)` : undefined}><input value={pct} onChange={e => setPct(e.target.value)} type="number" inputMode="decimal" placeholder="ex. 25" style={inputStyle} /></Field>
          : <Field label={`Prix ${partners.find(x => x.id === who)?.name ?? 'proprio'} / jour (€)`}>
          <input value={owner} onChange={e => setOwner(e.target.value)} type="number" inputMode="decimal" placeholder="ex. 16" style={inputStyle} />
        </Field>)}
        <Field label="Prix client / jour (€)">
          <input value={client} onChange={e => setClient(e.target.value)} type="number" inputMode="decimal" placeholder="ex. 25" style={inputStyle} />
        </Field>
      </div>
      <BothPrices both={both} price={client} currency="EUR" per="/jour" />
      <EquipField eq={equip} />
      {marge != null && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: 14, marginBottom: 12, background: tone(marge > 0 ? T.ok : T.bad, 0.1), border: `1px solid ${tone(marge > 0 ? T.ok : T.bad, 0.3)}` }}>
          <span style={{ fontSize: 14, color: T.muted, fontWeight: 600 }}>Ta marge</span>
          <span style={{ fontSize: 20, fontWeight: 660, color: marge > 0 ? T.ok : T.bad }}>{marge > 0 ? '+' : ''}{fmt(marge)} €/j</span>
        </div>
      )}
      {gen && car && actor === 'kouider' && <Field label="Conditions de cette voiture" hint="Âge, passeport, caution, acompte, kilomètres, assurance… pour elle seule."><Btn variant="soft" onClick={() => setCondOpen(true)} style={{ width: '100%' }}>{gen.cars[car.id] ? 'Voir et changer ses conditions' : 'Comme les autres · changer'}</Btn></Field>}
      {gen && !(car && actor === 'kouider') && <Field label="Âge minimum pour cette voiture" hint={ageR && Number(ageR) < 35 ? 'Vérifie que son assurance accepte cet âge.' : undefined}><AgeField value={ageR} onChange={setAgeR} inherit={`Comme les autres (${gen.min_age} ans)`} /></Field>}
      {gen && !(car && actor === 'kouider') && <Field label="Passeport du client"><Pills items={[['', `Comme les autres (${gen.passport ? 'gardé' : 'rendu'})`], ['oui', 'On le garde'], ['non', 'On le rend']]} value={passR} onChange={setPassR} /></Field>}
      <Field label="Description (affichée sur le site, traduite en anglais/arabe)" hint={isNew && !desc ? 'Laisse vide : Dzaryx en écrit une automatiquement.' : undefined}>
        <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={6} placeholder="Quelques lignes sur la voiture…" style={{ ...inputStyle, height: 'auto', minHeight: 130, resize: 'vertical', lineHeight: 1.45, paddingTop: 10 }} />
      </Field>
      <Field label="Mise en avant sur l’accueil du site" hint="Les voitures en avant passent en premier."><Pills items={[['non', 'Non'], ['oui', 'En avant']]} value={star ? 'oui' : 'non'} onChange={v => setStar(v === 'oui')} /></Field>
      <Btn variant="soft" onClick={() => void write()} disabled={writing} style={{ width: '100%' }}>{writing ? 'J\'écris…' : '✨ Écrire la description pour moi'}</Btn>
      {err && <div style={{ fontSize: 13.5, fontWeight: 600, color: T.bad, textAlign: 'center', marginTop: 10 }}>{err}</div>}
      {!isNew && actor === 'kouider' && onDeleted && <Btn variant="ghost" onClick={() => void remove()} disabled={saving} style={{ width: '100%', marginTop: 18, color: T.bad }}>🗑 Supprimer cette voiture</Btn>}
    </Sheet>
  </>);
}

// ── IMMO PANE ────────────────────────────────────────────────────────────────
const IMMO_ST: Record<string, { label: string; col: string }> = {
  disponible: { label: 'Disponible', col: T.ok }, libre: { label: 'Disponible', col: T.ok },
  loue: { label: 'Loué', col: T.warn }, vendu: { label: 'Vendu', col: T.violet },
  coming_soon: { label: 'Bientôt', col: T.accent },
};
const IMMO_ICON: Record<string, string> = { appartement: '🏢', villa: '🏡', maison: '🏠', studio: '🛏️', local: '🏪', terrain: '🌳' };

function PaneShell({ children }: { children: React.ReactNode }) {
  return <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px 130px', display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>;
}

function TwoChoice<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: [K, string][] }) {
  return <Segmented<K> value={value} onChange={onChange} items={items.map(([id, label]) => ({ id, label }))} />;
}

// 29/11 : ImmoPane / VentePane retirés — pages IMMOBILIER (ImmoProScreen) et VENTE AUTO (VenteAutoScreen)

const btnLabel: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 13, border: `1px dashed ${tone(T.accent, 0.5)}`, background: tone(T.accent, 0.08), color: T.accent, fontSize: 15, fontWeight: 620, fontFamily: T.font };

function CarPhoto({ url, name, col }: { url: string | null; name: string; col: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (!url || failed) {
    return <CarPlaceholder col={col} />;
  }
  return (
    <>
      {!loaded && <CarPlaceholder col={col} />}
      <img
        src={url} alt={name}
        style={{
          position: 'absolute', inset: 0, width: '100%', height: '100%',
          objectFit: 'cover', objectPosition: 'center 60%',
          display: loaded ? 'block' : 'none',
        }}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </>
  );
}

function CarPlaceholder({ col }: { col: string }) {
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: `radial-gradient(ellipse at 50% 60%, ${tone(col, 0.12)}, transparent 70%)` }}>
    <svg width="96" height="68" viewBox="0 0 40 28" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="2" y="12" width="36" height="10" rx="3" fill={col} fillOpacity="0.12" stroke={col} strokeWidth="0.8" strokeOpacity="0.5"/>
      <path d="M 10 12 L 14 5 L 26 5 L 30 12" fill={col} fillOpacity="0.1" stroke={col} strokeWidth="0.8" strokeOpacity="0.4"/>
      <rect x="14.5" y="6.5" width="4.5" height="5" rx="1" fill={col} fillOpacity="0.25"/>
      <rect x="21" y="6.5" width="4.5" height="5" rx="1" fill={col} fillOpacity="0.25"/>
      <circle cx="10" cy="22" r="3.5" fill="none" stroke={col} strokeWidth="1" strokeOpacity="0.6"/>
      <circle cx="10" cy="22" r="1.5" fill={col} fillOpacity="0.3"/>
      <circle cx="30" cy="22" r="3.5" fill="none" stroke={col} strokeWidth="1" strokeOpacity="0.6"/>
      <circle cx="30" cy="22" r="1.5" fill={col} fillOpacity="0.3"/>
      <rect x="36" y="14" width="2" height="3" rx="1" fill={col} fillOpacity="0.7"/>
    </svg>
    </div>
  );
}

// ── INSPECTION MODAL (véhicule + bien) ───────────────────────────────────────
const SEV_COL: Record<string, string> = { grave: '#e0304f', moyen: '#b86e00', leger: '#b86e00', aucun: '#9195a6' };

export function InspectionModal({ kind, subject, sessionId, onClose, initialMode = 'before', initialClient = '', onResult, fixed }: {
  kind: 'vehicle' | 'property'; subject: string; sessionId: string; onClose: () => void;
  initialMode?: 'before' | 'after'; initialClient?: string; onResult?: (r: InspectionResult, mode: 'before' | 'after') => void; fixed?: boolean;
}) {
  const [mode, setMode]     = useState<'before' | 'after'>(initialMode);
  const [client, setClient] = useState(initialClient);
  const [busy, setBusy]     = useState(false);
  const [result, setResult] = useState<InspectionResult | null>(null);
  const [err, setErr]       = useState('');
  const [shots, setShots]   = useState<string[]>([]);   // data URLs des photos choisies
  const fileRef = useRef<HTMLInputElement>(null);

  const title = kind === 'vehicle' ? 'INSPECTION VÉHICULE' : 'ÉTAT DES LIEUX';

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    try {
      const urls = await photoDataUrls(files, 8);
      setShots(s => [...s, ...urls].slice(0, 8));
    } catch {
      setErr('Lecture photo impossible. Réessaie.');
    }
  };

  const submit = async () => {
    if (!shots.length || !client.trim()) return;
    setBusy(true); setErr('');
    try {
      const images = shots.map(u => u.split(',')[1] ?? '');
      const r = await business.inspect(kind, {
        mode, client_name: client.trim(), subject,
        images, mime: 'image/jpeg', session_id: sessionId,
      });
      if (r.success) { setResult(r); onResult?.(r, mode); }
      else setErr(r.message || 'Échec de l\'analyse');
    } catch {
      setErr('Erreur réseau. Réessaie.');
    } finally { setBusy(false); }
  };

  const boxes: DamageBox[] = result?.analysis?.damageBoxes ?? [];
  const photos: string[]   = result?.photos ?? (result?.photoUrl ? [result.photoUrl] : []);

  const modeLbl = (m: 'before' | 'after') => m === 'before' ? (kind === 'vehicle' ? 'Avant (départ)' : 'Entrée') : (kind === 'vehicle' ? 'Après (retour)' : 'Sortie');
  const ready = !!client.trim() && shots.length > 0;
  return (
    <Sheet
      fixed={fixed} z={fixed ? 1200 : 60} accent={T.warn}
      title={kind === 'vehicle' ? 'Inspection du véhicule' : 'État des lieux'}
      subtitle={subject}
      onClose={onClose}
      footer={result ? <>
        <Btn onClick={() => { setResult(null); setShots([]); setMode(mode === 'before' ? 'after' : mode); }} style={{ flex: 1 }}>＋ Nouvelle</Btn>
        <Btn variant="primary" onClick={onClose} style={{ flex: 1 }}>Terminé</Btn>
      </> : busy ? undefined : <>
        <Btn variant="ghost" onClick={onClose} style={{ flex: 1 }}>Annuler</Btn>
        <Btn variant="primary" onClick={() => void submit()} disabled={!ready} style={{ flex: 2 }}><Ico e="🔍" />Analyser{shots.length ? ` (${shots.length})` : ''}</Btn>
      </>}
    >
      {result ? (
        <>
          {result.analysis?.accident && (
            <div style={{ background: tone(T.bad, 0.14), border: `1px solid ${tone(T.bad, 0.4)}`, borderRadius: 14, padding: '11px 14px', marginBottom: 12, color: T.bad, fontSize: 14, fontWeight: 620, textAlign: 'center' }}><Ico e="🚨" />Accident / choc détecté</div>
          )}
          {photos.map((url, pi) => (
            <div key={pi} style={{ position: 'relative', width: '100%', borderRadius: 14, overflow: 'hidden', marginBottom: 10, border: `1px solid ${T.line}` }}>
              <img src={url} alt={`inspection ${pi + 1}`} style={{ width: '100%', display: 'block' }} />
              {boxes.map((d, gi) => (d.photo_index ?? 0) !== pi ? null : (() => {
                const col = SEV_COL[d.severity] ?? '#b86e00';
                return (
                  <div key={gi}>
                    <div style={{ position: 'absolute', left: `${d.box.x * 100}%`, top: `${d.box.y * 100}%`, width: `${d.box.w * 100}%`, height: `${d.box.h * 100}%`, border: `2px solid ${col}`, borderRadius: 4, boxShadow: `0 0 8px color-mix(in srgb, ${col} 53%, transparent)`, boxSizing: 'border-box' }} />
                    <div style={{ position: 'absolute', left: `${d.box.x * 100}%`, top: `${d.box.y * 100}%`, transform: 'translate(-50%,-50%)', minWidth: 22, height: 22, padding: '0 4px', borderRadius: 11, background: col, color: '#ffffff', fontSize: 12, fontWeight: 660, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{gi + 1}</div>
                  </div>
                );
              })())}
              {photos.length > 1 && <div style={{ position: 'absolute', top: 8, left: 8, background: 'rgba(0,0,0,0.65)', color: '#fff', fontSize: 12, fontWeight: 600, padding: '3px 8px', borderRadius: 8 }}>Photo {pi + 1}/{photos.length}</div>}
            </div>
          ))}
          {boxes.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              {boxes.map((d, i) => {
                const col = SEV_COL[d.severity] ?? '#b86e00';
                return (
                  <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    <span style={{ flex: '0 0 24px', height: 24, borderRadius: 12, background: col, color: '#ffffff', fontSize: 12, fontWeight: 660, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</span>
                    <span style={{ fontSize: 14, color: T.text, lineHeight: 1.45 }}>{d.label}{d.is_new ? <b style={{ color: T.bad }}> · nouveau</b> : ''}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ color: T.ok, fontSize: 15, fontWeight: 620, textAlign: 'center', margin: '6px 0 12px' }}><Ico e="✅" />Aucun {kind === 'vehicle' ? 'dégât' : 'défaut'} détecté</div>
          )}
          {(result.analysis?.comparisonReport || result.analysis?.description) && (
            <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.55, whiteSpace: 'pre-wrap', borderTop: `1px solid ${T.line}`, paddingTop: 12 }}>
              {result.analysis?.comparisonReport || result.analysis?.description}
            </div>
          )}
        </>
      ) : busy ? (
        <div style={{ textAlign: 'center', padding: '36px 0' }}>
          <div style={{ width: 44, height: 44, margin: '0 auto 14px', borderRadius: '50%', border: `3px solid ${tone(T.warn, 0.25)}`, borderTopColor: T.warn, animation: 'dzSpin 0.9s linear infinite' }} />
          <style>{'@keyframes dzSpin{to{transform:rotate(360deg)}}'}</style>
          <div style={{ fontSize: 16, fontWeight: 620, color: T.text }}>Analyse en cours…</div>
          <div style={{ fontSize: 13, color: T.muted, marginTop: 4 }}>{shots.length} photo{shots.length > 1 ? 's' : ''} · environ 20 secondes</div>
        </div>
      ) : (
        <>
          <div style={{ marginBottom: 14 }}>
            <Segmented<'before' | 'after'> value={mode} onChange={setMode} items={[{ id: 'before', label: modeLbl('before') }, { id: 'after', label: modeLbl('after') }]} />
          </div>
          <Field label={kind === 'vehicle' ? 'Nom du client' : 'Nom du locataire'}>
            <input value={client} onChange={e => setClient(e.target.value)} placeholder="ex. Benali Mohamed" style={inputStyle} />
          </Field>
          {shots.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
              {shots.map((u, i) => (
                <div key={i} style={{ position: 'relative', paddingTop: '100%', borderRadius: 12, overflow: 'hidden', border: `1px solid ${T.line}` }}>
                  <img src={u} alt={`p${i}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                  <button onClick={() => setShots(s => s.filter((_, j) => j !== i))} aria-label="Retirer" style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: '50%', border: 'none', background: 'rgba(224,48,79,0.9)', color: '#fff', fontSize: 12, cursor: 'pointer', padding: 0 }}>✕</button>
                </div>
              ))}
            </div>
          )}
          {err && <div style={{ color: T.bad, fontSize: 13.5, fontWeight: 600, marginBottom: 10, lineHeight: 1.4 }}>{err}</div>}
          <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { const arr = Array.from(e.target.files ?? []); e.target.value = ''; void addFiles(arr); }} />
          <button onClick={() => fileRef.current?.click()} style={{ ...btnLabel, width: '100%', borderColor: tone(T.warn, 0.5), background: tone(T.warn, 0.08), color: T.warn, cursor: 'pointer', minHeight: 64 }}>
            📷 {shots.length ? 'Ajouter une photo' : 'Prendre ou choisir des photos'}
          </button>
          <div style={{ fontSize: 12.5, color: T.faint, textAlign: 'center', marginTop: 8 }}>Jusqu'à 8 photos · {kind === 'vehicle' ? 'fais le tour de la voiture' : 'une par pièce'}</div>
        </>
      )}
    </Sheet>
  );
}

