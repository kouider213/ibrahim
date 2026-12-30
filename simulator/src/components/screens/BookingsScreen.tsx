import { AssocBtn } from '../AssocShare.tsx';
import { askOk, tell } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useState, useEffect, useCallback, useRef } from 'react';
import { openClient, ClientName } from '../ClientSheet.tsx';
import { ReadyMessages } from '../ClientCards.tsx';
import { readyMessages } from '../../services/clientMessages.ts';
import { business, apiFetch, type Booking, type Car, type ClientOperation, type ClientDetail } from '../../services/api.ts';
import { SkeletonCards, SearchPill } from '../ui/Premium.tsx';
import PageInsights from '../PageInsights.tsx';
import { LoadError, T, tone, Screen, PageHeader, HeadBtn, Segmented, Kpi, KpiGrid, Card, Row, Avatar, Badge, Btn, btnStyle, ActionBtn, Empty, Sheet, Field, inputStyle as inputStyleKit, waLink, money } from '../ui/Kit.tsx';
import { Ico, Icon } from '../ui/Icon.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

type ResaMode = 'resa' | 'ops';

// Jours de location = tranches de 24 h (Kouider 18/10/2026) : 03/11 → 07/11 = 4 jours, comme le serveur (rentalDays).
// Retour plus tard que l'heure de départ = 1 jour de plus : se règle en éditant nb_days.
/** Message prêt : l'espace du client sur le site (agenda iPhone / Google, bon PDF, itinéraire). Ouvre WhatsApp, rien ne part seul. */
function spaceText(b: { id: string; client_name?: string | null; client_lang?: string | null; car_name?: string | null }): string {
  const l = b.client_lang === 'ar' || b.client_lang === 'en' ? b.client_lang : 'fr', n = (b.client_name ?? '').trim().split(/\s+/)[0] ?? '', car = b.car_name ? ` (${b.car_name})` : '';
  const url = `https://fikconciergerie.com/suivi/${b.id}${l === 'fr' ? '' : `?lang=${l}`}`;
  return l === 'ar' ? `السلام عليكم ${n}، حجزك${car} مؤكد ✅\nهذه صفحة حجزك: أضف التواريخ إلى تقويمك، حمّل الوصل وتابع كل شيء هنا:\n${url}\nFIK Conciergerie`
    : l === 'en' ? `Hello ${n}, your booking${car} is confirmed ✅\nHere is your booking space: add the dates to your calendar, download your voucher and follow everything here:\n${url}\nFIK Conciergerie`
    : `Bonjour ${n}, votre réservation${car} est confirmée ✅\nVoici votre espace : ajoutez les dates à votre agenda, téléchargez votre bon et suivez tout ici :\n${url}\nFIK Conciergerie`;
}

function daysInclusive(start: string, end: string): number {
  return Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000));
}

/** 20/12 : corriger un nom ou un numéro ne touche plus au prix. Un total négocié (ou un jour ajouté à la main) était recalculé
 *  en prix/jour × jours. L'argent ne bouge que si les dates ou le prix/jour changent. */
function editMoney(b: Booking, s: { start_date: string; end_date: string; client_ppd: string }): { changed: boolean; nb: number; cpp: number; total: number } {
  const dates = s.start_date.slice(0, 10) !== b.start_date.slice(0, 10) || s.end_date.slice(0, 10) !== b.end_date.slice(0, 10);
  const typed = parseFloat(s.client_ppd.replace(',', '.')), old = b.client_price_per_day ?? 0, price = typed > 0 && typed !== old;
  const cpp = price ? typed : old, ok = new Date(s.end_date) > new Date(s.start_date);
  const nb = ok && (dates || !b.nb_days) ? daysInclusive(s.start_date, s.end_date) : b.nb_days ?? 0;
  if (!dates && !price) return { changed: false, nb, cpp, total: b.final_price ?? cpp * nb };
  return { changed: true, nb, cpp, total: Math.round(cpp * nb * 100) / 100 };
}

const OP_META: Record<string, { label: string; icon: string; col: string }> = {
  location_voiture:   { label: 'LOCATION VOITURE', icon: '🚗', col: '#2f5bff' },
  commande_vehicule:  { label: 'COMMANDE VÉHICULE', icon: '📦', col: '#b86e00' },
  location_immo:      { label: 'LOCATION IMMO',  icon: '🏠', col: '#2f5bff' },
  vente_immo:         { label: 'ACHAT IMMO',     icon: '🏠', col: '#0a9a5e' },
  vente_voiture:      { label: 'ACHAT VOITURE',  icon: '🚗', col: '#b86e00' },
  demande_specifique: { label: 'DEMANDE SPÉCIALE', icon: '✨', col: '#d6338a' },
  demande:            { label: 'DEMANDE SPÉCIALE', icon: '✨', col: '#d6338a' },
};


interface Props { onNavigateVoice?: () => void; actor?: string; }

interface EditState {
  booking: Booking;
  start_date: string;
  end_date: string;
  client_ppd: string;
  client_name: string;
  client_phone: string;
}

export default function BookingsScreen({ onNavigateVoice: _, actor = 'kouider' }: Props) {
  const isHouari = actor === 'houari';
  const [mode, setMode]         = useState<ResaMode>('resa');
  const [operations, setOps]    = useState<ClientOperation[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading]   = useState(true);
  const [search, setSearch]     = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showCreate, setCreate] = useState(false);
  const [msg, setMsg]           = useState('');
  const [cars, setCars]         = useState<Car[]>([]);
  const [ownerPpd, setOwnerPpd] = useState<number | null>(null);
  const [dispo, setDispo]       = useState<'ok' | 'taken' | null>(null);
  const [editState, setEditState] = useState<EditState | null>(null);
  const [editMsg, setEditMsg]     = useState('');
  const [saving, setSaving]       = useState(false);

  const [form, setForm] = useState({
    client_name: '', client_phone: '',
    car_id: '', start_date: '', end_date: '', client_ppd: '',
    currency: isHouari ? 'DZD' : 'EUR' as 'EUR' | 'DZD',
  });

  const [loadErr, setLoadErr] = useState('');
  const load = useCallback(async (q?: string) => {
    const quiet = isQuiet(); if (!quiet) setLoadErr('');
    if (!isQuiet()) setLoading(true);
    try {
      const [r, ops] = await Promise.all([
        business.fetchBookings(q),
        business.fetchOperations().catch(() => ({ operations: [] as ClientOperation[] })),
      ]);
      setBookings(r.bookings ?? []);
      setOps(ops.operations ?? []);
    } catch (e) { if (!quiet) { setBookings([]); setLoadErr(errMsg(e)); } }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { firstLoad(load); }, [load]);
  useLive(() => load(search || undefined));

  // Load cars when create form opens
  useEffect(() => {
    if (showCreate && cars.length === 0) {
      business.fetchCars().then(r => setCars(r.cars ?? [])).catch(() => {});
    }
  }, [showCreate, cars.length]);

  // Check availability when car + dates selected
  useEffect(() => {
    if (!form.car_id || !form.start_date || !form.end_date) { setDispo(null); return; }
    const s = new Date(form.start_date).getTime();
    const e = new Date(form.end_date).getTime();
    const conflict = bookings.some(b =>
      b.cars && (b as unknown as { car_id?: string }).car_id === form.car_id &&
      !/^(cancelled|rejected)$/i.test(b.status ?? '') &&
      new Date(b.start_date).getTime() <= e && new Date(b.end_date).getTime() >= s
    );
    setDispo(conflict ? 'taken' : 'ok');
  }, [form.car_id, form.start_date, form.end_date, bookings]);

  const openEdit = (b: Booking) => {
    setEditState({
      booking: b,
      start_date:   b.start_date,
      end_date:     b.end_date,
      client_ppd:   String(b.client_price_per_day ?? ''),
      client_name:  b.client_name,
      client_phone: b.client_phone ?? '',
    });
    setEditMsg('');
  };

  const handleEdit = async () => {
    if (!editState) return;
    const { booking, start_date, end_date, client_name, client_phone } = editState;
    if (!client_name.trim()) { setEditMsg('❌ Il manque le nom du client'); return; }
    if (!start_date || !end_date || new Date(end_date) <= new Date(start_date)) {
      setEditMsg('❌ Dates invalides'); return;
    }
    setSaving(true);
    const { changed, nb: newNb, cpp, total: newTotal } = editMoney(booking, editState);
    const opp    = booking.owner_price_per_day ?? 0;
    const paid     = booking.paid_amount ?? 0;
    const delta    = newTotal - paid;
    try {
      await business.updateBooking(booking.id, {
        client_name: client_name.trim(),
        client_phone: client_phone.trim() || null,
        ...(changed ? {
          start_date, end_date,
          nb_days: newNb,
          client_price_per_day: cpp,
          final_price: newTotal,
          profit_kouider: opp ? Math.round((cpp - opp) * newNb * 100) / 100 : null,
        } : {}),
      });
      const deltaMsg = !changed ? '✅ Modifié — prix et dates inchangés' : delta > 0
        ? `✅ Modifié — Client doit encore ${delta.toFixed(0).replace('.', ',')}€`
        : delta < 0
        ? `✅ Modifié — Rembourser ${Math.abs(delta).toFixed(0).replace('.', ',')}€ au client`
        : '✅ Modifié — Aucun changement de montant';
      setEditMsg(deltaMsg);
      setTimeout(() => { setEditState(null); void load(); }, 2000);
    } catch (e) { setEditMsg(`❌ ${errMsg(e)}`); }
    finally { setSaving(false); }
  };

  const handleSearch = (v: string) => {
    setSearch(v);
    clearTimeout((handleSearch as { t?: ReturnType<typeof setTimeout> }).t);
    (handleSearch as { t?: ReturnType<typeof setTimeout> }).t = setTimeout(() => void load(v || undefined), 400);
  };

  const handleDelete = async (id: string) => {
    if (!(await askOk('Supprimer cette réservation ?'))) return;
    try { await business.deleteBooking(id); } catch (e) { void tell(`Pas supprimée.\n${errMsg(e)}`); return; }
    void load(search || undefined);
  };

  const handleCreate = async () => {
    if (!form.client_name.trim() || !form.car_id || !form.start_date || !form.end_date) {
      setMsg('❌ Nom client, voiture et dates requis'); setTimeout(() => setMsg(''), 3000); return;
    }
    if (new Date(form.end_date) <= new Date(form.start_date)) {
      setMsg('❌ Date de fin doit être après la date de début'); setTimeout(() => setMsg(''), 3000); return;
    }
    const nb = daysInclusive(form.start_date, form.end_date);
    const cpp = parseFloat(form.client_ppd) || 0;
    const opp = ownerPpd ?? 0;
    // Plancher : Kouider ne peut pas louer en dessous du prix proprio (ce qu'il paye à Houari).
    // Ex DZD : Houari 7000 → Kouider min 7000. Houari (proprio) n'est pas concerné.
    if (!isHouari && opp > 0 && cpp > 0 && cpp < opp) {
      setMsg(`❌ Prix client ${cpp} ${form.currency} < prix proprio ${opp} ${form.currency}. Tu ne peux pas louer sous le prix du propriétaire.`);
      setTimeout(() => setMsg(''), 4000); return;
    }
    if (saving) return;
    setSaving(true);
    try {
      await business.createBooking({
        client_name: form.client_name.trim(),
        client_phone: form.client_phone.trim() || null,
        car_id: form.car_id,
        start_date: form.start_date, end_date: form.end_date,
        client_price_per_day: cpp || null,
        owner_price_per_day: opp || null,
        final_price: Math.round(cpp * nb * 100) / 100,
        payment_status: 'UNPAID', initial_status: 'CONFIRMED',   // avant : « status » ignoré par le serveur → créée « En attente »
        rented_by: isHouari ? 'Houari' : 'Kouider',
        currency: form.currency,
      });
      setMsg('✅ Réservation créée');
      setCreate(false);
      setForm({ client_name: '', client_phone: '', car_id: '', start_date: '', end_date: '', client_ppd: '', currency: isHouari ? 'DZD' : 'EUR' });
      setOwnerPpd(null); setDispo(null);
      void load();
    } catch (e) { setMsg(`❌ ${errMsg(e)}`); }
    finally { setSaving(false); }
    setTimeout(() => setMsg(''), 5000);
  };

  const bkgCcy   = (b: Booking) => (b as unknown as { currency?: string }).currency ?? 'EUR';
  const fmtPrice = (n: number | null | undefined, ccy: string) => {
    if (n == null) return '—';
    return ccy === 'DZD' ? `${Math.round(n).toLocaleString('fr-FR')} DZD` : `${n}€`;
  };

  // 09/11 : les statuts arrivent en MAJUSCULES (CONFIRMED) → ce compteur valait toujours 0, même avec une voiture en location.
  const todayDz = new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
  const live = (b: Booking) => ['active', 'confirmed', 'accepted'].includes((b.status ?? '').toLowerCase());
  const activeCount = bookings.filter(b => live(b) && (b.end_date ?? '').slice(0, 10) >= todayDz).length;
  const nowCount = bookings.filter(b => live(b) && (b.start_date ?? '').slice(0, 10) <= todayDz && (b.end_date ?? '').slice(0, 10) >= todayDz).length;
  // CA/marge = résas RÉELLES : on exclut les REJETÉES (comme l'écran Finances) pour
  // que le CA soit identique partout. Sinon une résa refusée gonfle le total.
  const counted     = bookings.filter(b => (b.status ?? '').toUpperCase() !== 'REJECTED');
  const totalRevEur = counted.filter(b => bkgCcy(b) === 'EUR').reduce((s, b) => s + (b.final_price ?? 0), 0);
  const totalRevDzd = counted.filter(b => bkgCcy(b) === 'DZD').reduce((s, b) => s + (b.final_price ?? 0), 0);
  // RÈGLE MARGE : seul KOUIDER déduit le prix proprio (il loue le véhicule d'un proprio).
  // Quand HOUARI loue, c'est lui le propriétaire → son CA est sa marge complète, rien à déduire.
  // Donc la couverture "prix proprio renseigné" ne concerne QUE les résas de Kouider.
  const isHouariBkg = (b: typeof bookings[number]) => (b.rented_by ?? '').toLowerCase().startsWith('houari');
  const kouiderBkgs = counted.filter(b => !isHouariBkg(b));
  // Marge de Kouider séparée par devise : il peut louer en € OU en DZD → un bénéfice par devise.
  const kEur = kouiderBkgs.filter(b => bkgCcy(b) === 'EUR');
  const kDzd = kouiderBkgs.filter(b => bkgCcy(b) === 'DZD');
  // Marge calculée À LA VOLÉE = (prix client − prix proprio) × jours. On ne dépend PAS
  // du champ stocké profit_kouider (souvent vide sur les anciennes résas) → chiffre juste.
  const bkgMargin = (b: typeof bookings[number]): number | null => {
    const cpp = (b as { client_price_per_day?: number | null }).client_price_per_day;
    const opp = (b as { owner_price_per_day?: number | null }).owner_price_per_day;
    let nb = (b as { nb_days?: number | null }).nb_days ?? null;
    const sd = (b as { start_date?: string }).start_date, ed = (b as { end_date?: string }).end_date;
    if (!nb && sd && ed) nb = daysInclusive(sd, ed);
    if (cpp == null || opp == null || !nb) return null;
    return Math.round((cpp - opp) * nb * 100) / 100;
  };
  const sumMargin = (arr: typeof bookings) => arr.reduce((s, b) => s + (bkgMargin(b) ?? 0), 0);
  const marginEur = sumMargin(kEur);
  const marginDzd = sumMargin(kDzd);
  const covEur = kEur.filter(b => bkgMargin(b) != null).length;
  const covDzd = kDzd.filter(b => bkgMargin(b) != null).length;

  const ST_FR: Record<string, string> = { active: 'En cours', confirmed: 'Confirmée', completed: 'Terminée', cancelled: 'Annulée', pending: 'En attente', rejected: 'Refusée' };
  const ST_COL: Record<string, string> = { active: T.ok, confirmed: T.accent, completed: T.faint, cancelled: T.bad, pending: T.warn, rejected: T.bad };
  const PAY: Record<string, [string, string]> = { PAID: ['Payé', T.ok], PARTIAL: ['Acompte', T.warn], UNPAID: ['À payer', T.bad], PENDING: ['À payer', T.bad] };
  const longD = (d: string) => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '?';
  const ownerOf = (b: Booking) => ((b.rented_by ?? 'Kouider').toLowerCase().startsWith('h') ? 'H' : 'K');
  const closeCreate = () => { setCreate(false); setDispo(null); setOwnerPpd(null); };
  const pickCcy = (ccy: 'EUR' | 'DZD') => {
    setForm(f => ({ ...f, currency: ccy }));
    const car = cars.find(c => c.id === form.car_id);
    setOwnerPpd((ccy === 'DZD' ? car?.houari_resale_price : car?.base_price) ?? null);
  };
  const createNb = form.start_date && form.end_date && new Date(form.end_date) > new Date(form.start_date) ? daysInclusive(form.start_date, form.end_date) : 0;
  const createCpp = parseFloat(form.client_ppd) || 0;
  const unit = form.currency === 'DZD' ? 'DA' : '€';

  return (
    <Screen toast={msg && !showCreate ? msg : ''} header={<>
      <PageHeader eyebrow="Locations" title="Réservations"
        subtitle={loading ? 'Chargement…' : mode === 'resa' ? `${bookings.length} réservation${bookings.length > 1 ? 's' : ''} · ${activeCount} en cours ou à venir` : `${operations.length} opération${operations.length > 1 ? 's' : ''} immo / vente`}
        right={mode === 'resa' ? <HeadBtn icon="＋" label="Créer" onClick={() => setCreate(true)} /> : undefined} />
      <div style={{ padding: '0 16px 10px' }}>
        <Segmented<ResaMode> value={mode} onChange={setMode} items={[
          { id: 'resa', label: '🚗 Voitures', count: bookings.length || undefined },
          { id: 'ops', label: '🏠 Opérations', count: operations.length || undefined },
        ]} />
      </div>
    </>}>
      {mode === 'resa' && (
        <>
          <KpiGrid cols={3}>
            <Kpi value={nowCount} label="En cours" color={T.ok} sub={activeCount > nowCount ? `+ ${activeCount - nowCount} à venir` : undefined} />
            {totalRevEur > 0 || !totalRevDzd ? <Kpi value={money(totalRevEur)} label="CA total" color={T.accent} /> : null}
            {totalRevDzd > 0 && <Kpi value={money(totalRevDzd, 'DZD')} label="CA (DA)" color={T.violet} />}
            {!isHouari && (totalRevEur > 0 || !kDzd.length) && <Kpi value={money(marginEur)} label="Ma marge" color={T.warn} sub={covEur < kEur.length ? `${covEur}/${kEur.length} résas` : undefined} />}
            {!isHouari && kDzd.length > 0 && <Kpi value={money(marginDzd, 'DZD')} label="Ma marge (DA)" color={T.warn} sub={`${covDzd}/${kDzd.length} résas`} />}
          </KpiGrid>
          <PageInsights page="reservations" style={{ marginTop: 12 }} />
          <div style={{ marginBottom: 12 }}><SearchPill value={search} onChange={handleSearch} placeholder="Chercher un client ou une voiture…" /></div>
          <GpsCalculator />
        </>
      )}

      {/* OPÉRATIONS immo / vente / demandes */}
      {mode === 'ops' && (
        loading ? <SkeletonCards count={4} /> : operations.length === 0
          ? <Empty icon="🏠" title="Aucune opération" text="Dzaryx les enregistre quand tu marques un bien loué ou vendu, ou une voiture vendue." />
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{operations.map(op => {
              const m = OP_META[op.deal_type] ?? { label: op.deal_type, icon: '•', col: T.muted };
              return (
                <Row key={op.id} accent={m.col} left={<Avatar icon={m.icon} color={m.col} />}
                  title={op.client_name}
                  sub={<><span style={{ color: m.col, fontWeight: 620 }}>{m.label.charAt(0) + m.label.slice(1).toLowerCase()}</span>{op.item_label ? ` · ${op.item_label}` : ''}<br />{new Date(op.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</>}
                  right={<div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 15, fontWeight: 660 }}>{op.amount != null ? money(Number(op.amount), op.currency || 'EUR') : '—'}</div>
                    {op.client_phone && <a href={`tel:${op.client_phone}`} style={{ fontSize: 13, color: T.accent, textDecoration: 'none', fontWeight: 600 }}><Ico e="📞" />Appeler</a>}
                    <button onClick={() => void (async () => { if (!(await askOk(`Supprimer l'opération « ${op.client_name} » ?`))) return; try { await business.deleteOperation(op.id); } catch (e) { void tell(`Pas supprimée.\n${errMsg(e)}`); return; } void load(search || undefined); })()}
                      style={{ display: 'block', marginLeft: 'auto', marginTop: 4, background: 'none', border: 'none', color: T.bad, fontSize: 12.5, fontWeight: 620, cursor: 'pointer', padding: 0, fontFamily: T.font }}><Ico e="🗑️" />Supprimer</button>
                  </div>} />
              );
            })}</div>
      )}

      {mode === 'resa' && (loading && !bookings.length ? <SkeletonCards count={5} height={80} /> : loadErr ? <LoadError text={loadErr} onRetry={() => void load(search || undefined)} /> : bookings.length === 0 ? <Empty icon="📋" title={search ? 'Aucun résultat' : 'Aucune réservation'} text={search ? 'Essaie un autre nom.' : 'Crée la première avec le bouton ＋ ou demande à Dzaryx.'} /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {bookings.map(b => {
            const st = (b.status ?? '').toLowerCase();
            const stCol = ST_COL[st] ?? T.faint;
            // une demande refusée ou annulée n'est pas « à payer » : on affiche son vrai statut
            const dead = st === 'rejected' || st === 'cancelled';
            const [payLbl, payCol] = dead ? [ST_FR[st]!, T.faint] : PAY[(b.payment_status ?? '').toUpperCase()] ?? [b.payment_status ?? '—', T.faint];
            const isExp = expanded === b.id;
            const own = ownerOf(b);
            const ccy = bkgCcy(b);
            const mg = bkgMargin(b);
            const nb = b.nb_days ?? daysInclusive(b.start_date, b.end_date);
            return (
              <Card key={b.id} pad={0}>
                <div role="button" tabIndex={0} onClick={() => setExpanded(e => e === b.id ? null : b.id)} style={{ padding: '13px 14px 13px 16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Avatar name={b.client_name} color={own === 'H' ? T.violet : T.accent} size={42} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 620, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><ClientName name={b.client_name} phone={b.client_phone} /></div>
                    <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{b.cars?.name ?? '?'}</div>
                    <div style={{ fontSize: 13, color: T.text, marginTop: 2 }}>{longD(b.start_date)} → {longD(b.end_date)} <span style={{ color: T.faint }}>· {nb} j</span></div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                    <div style={{ fontSize: 17, fontWeight: 660, color: ccy === 'DZD' ? T.violet : T.text }}>{money(b.final_price, ccy)}</div>
                    <Badge color={payCol}>{payLbl}</Badge>
                  </div>
                </div>
                {isExp && <BookingFiche b={b} ccy={ccy} nb={nb} margin={mg} stLabel={ST_FR[st] ?? b.status} stCol={stCol} payLbl={payLbl} payCol={payCol} own={own} docs={!isHouari}
                  onEdit={() => openEdit(b)} onDelete={() => void handleDelete(b.id)} />}
              </Card>
            );
          })}
        </div>
      ))}

      {/* Nouvelle réservation */}
      {showCreate && (
        <Sheet title="Nouvelle réservation" subtitle={isHouari ? 'Tu es le propriétaire : le CA est ta marge.' : 'Prix proprio = ce que tu paies au propriétaire'} onClose={closeCreate}
          footer={<>
            <Btn variant="ghost" onClick={closeCreate} style={{ flex: 1 }}>Annuler</Btn>
            <Btn variant="primary" onClick={() => void handleCreate()} disabled={saving} style={{ flex: 2 }}>{saving ? 'Enregistrement…' : 'Enregistrer'}{createNb && createCpp ? ` · ${money(createCpp * createNb, form.currency)}` : ''}</Btn>
          </>}>
          {msg && <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 12, fontSize: 14, fontWeight: 600, background: tone(msg.startsWith('✅') ? T.ok : T.bad, 0.12), color: msg.startsWith('✅') ? T.ok : T.bad }}>{msg}</div>}
          <div style={{ marginBottom: 14 }}>
            <Segmented<'EUR' | 'DZD'> value={form.currency} onChange={pickCcy} items={[{ id: 'EUR', label: '€ Euros' }, { id: 'DZD', label: 'DA Dinars' }]} />
          </div>
          <Field label="Client *"><input value={form.client_name} onChange={e => setForm(f => ({ ...f, client_name: e.target.value }))} placeholder="Prénom Nom" style={inputStyleKit} /></Field>
          <Field label="Téléphone (optionnel)"><input value={form.client_phone} onChange={e => setForm(f => ({ ...f, client_phone: e.target.value }))} placeholder="+213…" type="tel" style={inputStyleKit} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
            <Field label="Début *"><input type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} style={inputStyleKit} /></Field>
            <Field label="Fin *"><input type="date" value={form.end_date} min={form.start_date || undefined} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} style={inputStyleKit} /></Field>
          </div>
          <Field label="Voiture *" hint={dispo ? <span style={{ color: dispo === 'ok' ? T.ok : T.bad, fontWeight: 620 }}>{dispo === 'ok' ? '✅ Libre sur ces dates' : '❌ Déjà réservée sur ces dates'}</span> : createNb ? `${createNb} jour${createNb > 1 ? 's' : ''} de location` : undefined}>
            <select value={form.car_id} onChange={e => {
              const car = cars.find(c => c.id === e.target.value);
              setForm(f => ({ ...f, car_id: e.target.value }));
              // Prix proprio selon la devise : € = base_price, DZD = houari_resale_price (prix Houari en dinars)
              setOwnerPpd((form.currency === 'DZD' ? car?.houari_resale_price : car?.base_price) ?? null);
            }} style={inputStyleKit}>
              <option value="">— Choisir —</option>
              {cars.map(c => <option key={c.id} value={c.id}>{c.name}{c.base_price ? ` (proprio ${c.base_price} €/j)` : ''}</option>)}
            </select>
          </Field>
          {/* Houari = propriétaire → CA complet, aucun prix proprio. Kouider → prix proprio pour la marge. */}
          <div style={{ display: 'grid', gridTemplateColumns: isHouari ? '1fr' : 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
            <Field label={`Prix client (${unit}/jour)`}><input type="number" inputMode="decimal" value={form.client_ppd} onChange={e => setForm(f => ({ ...f, client_ppd: e.target.value }))} placeholder={form.currency === 'DZD' ? '8000' : '30'} style={inputStyleKit} /></Field>
            {!isHouari && <Field label={`Prix proprio (${unit}/jour) *`}><input type="number" inputMode="decimal" value={ownerPpd ?? ''} onChange={e => { const v = parseFloat(e.target.value); setOwnerPpd(Number.isFinite(v) ? v : null); }} placeholder={form.currency === 'DZD' ? '5000' : '16'} style={{ ...inputStyleKit, borderColor: ownerPpd ? undefined : tone(T.bad, 0.5) }} /></Field>}
          </div>
          {!isHouari && !ownerPpd && <div style={{ fontSize: 13, color: T.bad, marginTop: -4 }}><Ico e="⚠️" />Sans prix proprio, la marge ne sera pas calculée.</div>}
          {!isHouari && ownerPpd != null && createCpp > 0 && createNb > 0 && (
            <div style={{ marginTop: 4, padding: '12px 14px', borderRadius: 14, background: tone(T.ok, 0.08), border: `1px solid ${tone(T.ok, 0.3)}`, fontSize: 14 }}>
              Ta marge : <b style={{ color: T.ok }}>{money((createCpp - ownerPpd) * createNb, form.currency)}</b> <span style={{ color: T.muted }}>({createCpp - ownerPpd} {unit} × {createNb} j)</span>
            </div>
          )}
        </Sheet>
      )}

      {editState && <EditModal editState={editState} setEditState={setEditState} editMsg={editMsg} saving={saving} handleEdit={handleEdit} />}
    </Screen>
  );
}

interface EditModalProps {
  editState: { booking: Booking; start_date: string; end_date: string; client_ppd: string; client_name: string; client_phone: string };
  setEditState: React.Dispatch<React.SetStateAction<{ booking: Booking; start_date: string; end_date: string; client_ppd: string; client_name: string; client_phone: string } | null>>;
  editMsg: string;
  saving: boolean;
  handleEdit: () => void;
}

function EditModal({ editState, setEditState, editMsg, saving, handleEdit }: EditModalProps) {
  const b = editState.booking;
  const { changed, nb: newNb, total: newTotal } = editMoney(b, editState);
  const paid     = b.paid_amount ?? 0;
  const delta    = newTotal - paid;
  const origNb   = b.nb_days ?? 0;
  const daysDiff = newNb - origNb;
  const up = (patch: Partial<typeof editState>) => setEditState(s => s ? { ...s, ...patch } : s);
  const dCol = delta > 0 ? T.accent : delta < 0 ? T.bad : T.ok;

  return (
    <Sheet title="Modifier la réservation" subtitle={`${b.client_name} · ${b.cars?.name ?? ''}`} onClose={() => setEditState(null)}
      footer={<>
        <Btn variant="ghost" onClick={() => setEditState(null)} style={{ flex: 1 }}>Annuler</Btn>
        <Btn variant="primary" onClick={handleEdit} disabled={saving} style={{ flex: 2 }}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
      </>}>
      <Field label="Client"><input value={editState.client_name} onChange={e => up({ client_name: e.target.value })} style={inputStyleKit} /></Field>
      <Field label="Téléphone"><input value={editState.client_phone} onChange={e => up({ client_phone: e.target.value })} type="tel" style={inputStyleKit} /></Field>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
        <Field label="Début"><input type="date" value={editState.start_date} onChange={e => up({ start_date: e.target.value })} style={inputStyleKit} /></Field>
        <Field label="Fin"><input type="date" value={editState.end_date} min={editState.start_date || undefined} onChange={e => up({ end_date: e.target.value })} style={inputStyleKit} /></Field>
      </div>
      <Field label="Prix client (€/jour)"><input value={editState.client_ppd} onChange={e => up({ client_ppd: e.target.value })} type="number" inputMode="decimal" placeholder={String(b.client_price_per_day ?? '')} style={inputStyleKit} /></Field>
      {newNb > 0 && (
        <div style={{ marginBottom: 12, padding: '12px 14px', borderRadius: 14, background: tone(dCol, 0.08), border: `1px solid ${tone(dCol, 0.32)}` }}>
          <div style={{ fontSize: 13, color: T.muted, marginBottom: 4 }}>
            {daysDiff > 0 ? `+${daysDiff} j` : daysDiff < 0 ? `${daysDiff} j` : 'Même durée'} · {newNb} j au total · {changed ? 'nouveau total' : 'total inchangé'} {newTotal.toFixed(0).replace('.', ',')} € · déjà payé {paid} €
          </div>
          <div style={{ fontSize: 16, fontWeight: 660, color: dCol }}>
            {delta > 0 ? `💳 Le client doit encore ${delta.toFixed(0).replace('.', ',')} €` : delta < 0 ? `↩ Rembourser ${Math.abs(delta).toFixed(0).replace('.', ',')} € au client` : '✅ Aucun ajustement'}
          </div>
        </div>
      )}
      {editMsg && <div style={{ fontSize: 14, fontWeight: 600, color: editMsg.startsWith('✅') ? T.ok : T.bad }}>{editMsg}</div>}
    </Sheet>
  );
}

// ── GPS Livraison Calculator ──────────────────────────────────────────────────

interface TravelResult {
  distance_km?:         number;
  travel_time_minutes?: number;
  traffic?:             string;
  waze_link?:           string;
  maps_link?:           string;
  destination_label?:   string;
  warning?:             string;
  error?:               string;
}

interface Prediction { label: string; place_id: string; }

function GpsCalculator() {
  const [address,      setAddress]      = useState('');
  const [result,       setResult]       = useState<TravelResult | null>(null);
  const [loading,      setLoading]      = useState(false);
  const [apiError,     setApiError]     = useState<string | null>(null);
  const [predictions,  setPredictions]  = useState<Prediction[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [acLoading,    setAcLoading]    = useState(false);
  const [fromDepot,    setFromDepot]    = useState(true);
  const [open,         setOpen]         = useState(false);
  const acTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapRef  = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleAddressChange = (val: string) => {
    setAddress(val);
    setResult(null);
    setApiError(null);

    if (acTimer.current) clearTimeout(acTimer.current);
    if (val.trim().length < 2) { setPredictions([]); setShowDropdown(false); return; }

    acTimer.current = setTimeout(async () => {
      setAcLoading(true);
      try {
        const data = await business.getAutocomplete(val.trim());
        if (data.ok && data.predictions.length > 0) {
          setPredictions(data.predictions);
          setShowDropdown(true);
        } else {
          setPredictions([]);
          setShowDropdown(false);
        }
      } catch { /* silent */ } finally { setAcLoading(false); }
    }, 350);
  };

  const selectPrediction = (p: Prediction) => {
    setAddress(p.label);
    setPredictions([]);
    setShowDropdown(false);
    void calculate(p.label);
  };

  const calculate = async (dest?: string) => {
    const target = (dest ?? address).trim();
    if (!target) return;
    setLoading(true); setResult(null); setApiError(null);
    try {
      const data = await business.getTravelTime(target, undefined, undefined, fromDepot);
      if (data.error && !data.distance_km) {
        setApiError(data.error);
      } else {
        setResult(data);
      }
    } catch (err) {
      const msg = errMsg(err);
      if (msg.includes('401') || msg.includes('403')) setApiError('Non autorisé — token invalide');
      else if (msg.includes('404')) setApiError('Endpoint introuvable — mets à jour le backend');
      else if (msg.includes('500')) setApiError('Erreur serveur — vérifie Railway logs');
      else setApiError('Connexion backend impossible — Railway hors ligne ?');
    } finally { setLoading(false); }
  };

  const trafficColor = result?.traffic === 'heavy' ? T.bad : result?.traffic === 'light' ? T.ok : T.warn;

  if (!open) return (
    <button onClick={() => setOpen(true)} style={{ width: '100%', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 16, cursor: 'pointer', fontFamily: T.font, textAlign: 'left',
      background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', color: T.text }}>
      <span style={{ fontSize: 22 }}>🗺️</span>
      <span style={{ flex: 1 }}><span style={{ display: 'block', fontSize: 14.5, fontWeight: 620 }}>Trajet de livraison</span><span style={{ fontSize: 12.5, color: T.muted }}>Distance et temps réels depuis le dépôt ou ta position</span></span>
      <span style={{ color: T.muted, display: 'flex' }}><Icon name="chevronRight" size={16} /></span>
    </button>
  );

  return (
    <Card style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ flex: 1, fontSize: 15, fontWeight: 660 }}><Ico e="🗺️" />Trajet de livraison</div>
        <button onClick={() => setOpen(false)} aria-label="Fermer" style={{ width: 36, height: 36, borderRadius: 11, border: `1px solid ${T.line}`, background: 'transparent', color: T.muted, cursor: 'pointer', fontSize: 15 }}>✕</button>
      </div>
      <div style={{ marginBottom: 10 }}>
        <Segmented<'depot' | 'me'> value={fromDepot ? 'depot' : 'me'} onChange={v => setFromDepot(v === 'depot')} items={[{ id: 'depot', label: '🏢 Depuis le dépôt' }, { id: 'me', label: '📍 Ma position' }]} />
      </div>
      <div ref={wrapRef} style={{ position: 'relative' }}>
        <input aria-label="Destination : aéroport, Bir El Djir…"
          value={address}
          onChange={e => handleAddressChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { setShowDropdown(false); void calculate(); } if (e.key === 'Escape') setShowDropdown(false); }}
          onFocus={() => predictions.length > 0 && setShowDropdown(true)}
          placeholder="Destination : aéroport, Bir El Djir…"
          style={{ ...inputStyleKit, paddingRight: 36 }}
        />
        {acLoading && <div style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 14 }}>⏳</div>}
        {showDropdown && predictions.length > 0 && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 999, background: T.surface2, border: `1px solid ${T.lineStrong}`, borderRadius: 13, boxShadow: '0 12px 30px rgba(15,17,30,0.132)', overflow: 'hidden', marginTop: 4 }}>
            {predictions.map((p, i) => (
              <div key={p.place_id} onMouseDown={() => selectPrediction(p)} style={{ padding: '12px 14px', fontSize: 14, color: T.text, cursor: 'pointer', borderBottom: i < predictions.length - 1 ? `1px solid ${T.line}` : 'none' }}>
                <span style={{ marginRight: 8 }}>📍</span>{p.label}
              </div>
            ))}
          </div>
        )}
      </div>
      <Btn variant="primary" onClick={() => { setShowDropdown(false); void calculate(); }} disabled={loading} style={{ width: '100%', marginTop: 10 }}>{loading ? '⏳ Calcul…' : 'Calculer le trajet'}</Btn>
      {apiError && <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: tone(T.bad, 0.1), fontSize: 13.5, color: T.bad }}>⚠️ {apiError}</div>}
      {result && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>📍 {result.destination_label ?? address}</div>
          {result.warning && <div style={{ marginBottom: 10, fontSize: 13, color: T.warn }}>⚠️ {result.warning}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10, marginBottom: 10 }}>
            {result.distance_km !== undefined && <Kpi value={`${result.distance_km} km`} label="Distance" />}
            {result.travel_time_minutes !== undefined && <Kpi value={`${result.travel_time_minutes} min`} label="Trajet" color={trafficColor} />}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {result.waze_link && <a href={result.waze_link} target="_blank" rel="noreferrer" style={{ ...btnStyle('soft', '#2f5bff'), flex: 1, textDecoration: 'none' }}>Waze</a>}
            {result.maps_link && <a href={result.maps_link} target="_blank" rel="noreferrer" style={{ ...btnStyle('soft', T.ok), flex: 1, textDecoration: 'none' }}>Google Maps</a>}
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── Fiche complète d'une réservation (15/11 : « quand je clique sur un client il devrait me donner toute sa fiche ») ───
function BookingFiche({ b, ccy, nb, margin, stLabel, stCol, payLbl, payCol, own, onEdit, onDelete, docs: canDoc }: {
  b: Booking; ccy: string; nb: number; margin: number | null; stLabel: string; stCol: string; payLbl: string; payCol: string; own: 'H' | 'K';
  onEdit: () => void; onDelete: () => void; docs?: boolean;
}) {
  // 06/12 : reçu (ou facture dès qu'il y a un NIF dans MA SOCIÉTÉ) en un toucher — une seule pièce par réservation
  const [inv, setInv] = useState<{ busy?: boolean; msg?: string }>({});
  const makeDoc = async () => {
    setInv({ busy: true });
    try {
      const r = await apiFetch<{ invoice: { no: string; url?: string; kind: string }; existing: boolean }>('/api/company/invoice', { method: 'POST', body: JSON.stringify({ bookingId: b.id }) });
      setInv({ msg: `${r.invoice.kind === 'facture' ? 'Facture' : 'Reçu'} ${r.invoice.no}${r.existing ? ' (déjà fait)' : ''}` });
      if (r.invoice.url) window.open(r.invoice.url, '_blank');
    } catch (e) { setInv({ msg: errMsg(e) }); }
  };
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  useEffect(() => { if (b.client_phone) business.fetchClientDetail(b.client_phone).then(setDetail).catch(() => setDetail(null)); }, [b.client_phone]);
  const m = (n: number | null | undefined) => n == null ? '—' : money(n, ccy);
  const total = b.final_price ?? 0;
  // une résa « Payé » est payée en entier (paid_amount reste parfois figé sur l'acompte)
  // Règles Kouider 15/11 : client qui a récupéré la voiture = tout payé ; acompte = 3 jours, déduit du total
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
  const pickedUp = (b.start_date ?? '').slice(0, 10) <= today && /^(confirmed|accepted|active|completed)$/i.test(b.status ?? '');
  const paid = (b.payment_status ?? '').toUpperCase() === 'PAID' || pickedUp ? Math.max(total, b.paid_amount ?? 0) : (b.paid_amount ?? 0);
  const reste = Math.max(0, total - paid);
  const ppd = b.client_price_per_day ?? (nb > 0 ? total / nb : 0);
  const acompte = Math.round(Math.min(total, ppd * 3));
  const fullD = (d?: string | null) => d ? new Date(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '—';
  const notes = (b.notes ?? '').trim();
  const others = (detail?.bookings ?? []).filter(x => x.id !== b.id);
  const docs = detail?.documents ?? [];
  const DOC: Record<string, string> = { passport: '🛂 Passeport', license: '🪪 Permis', contract: '📄 Contrat', other: '📎 Document' };
  const box: React.CSSProperties = { background: 'rgba(var(--dz-ink-rgb),0.022)', border: `1px solid ${T.line}`, borderRadius: 14, padding: '12px 13px', marginBottom: 10 };
  const h = (t: string) => <div style={{ fontSize: 11.5, color: T.faint, fontWeight: 660, letterSpacing: '0.08em', marginBottom: 8 }}>{t}</div>;
  const kv = (k: string, v: React.ReactNode, c?: string) => v == null || v === '' || v === '—' ? null : (
    <div style={{ display: 'flex', gap: 10, padding: '4px 0', fontSize: 14 }}>
      <span style={{ color: T.muted, flexShrink: 0, minWidth: 108 }}>{k}</span>
      <span style={{ flex: 1, textAlign: 'right', fontWeight: 620, color: c ?? T.text, wordBreak: 'break-word' }}>{v}</span>
    </div>
  );
  return (
    <div style={{ padding: '0 14px 14px 16px' }}>
      <div style={box}>
        {h('CLIENT')}
        {kv('Nom', <ClientName name={b.client_name} phone={b.client_phone} style={{ color: T.accent }} />)}
        {kv('Téléphone', b.client_phone ? <a href={`tel:${b.client_phone}`} style={{ color: T.accent, textDecoration: 'none' }}>{b.client_phone}</a> : null)}
        {kv('E-mail', b.client_email ? <a href={`mailto:${b.client_email}`} style={{ color: T.accent, textDecoration: 'none' }}>{b.client_email}</a> : null)}
        {kv('Âge', b.client_age ? `${b.client_age} ans` : null)}
        {kv('Passeport', b.client_passport)}
        {kv('Expire le', b.passport_expiry ? fullD(b.passport_expiry) : null)}
        {kv('Langue', b.client_lang ? b.client_lang.toUpperCase() : null)}
        {detail && detail.bookingCount > 1 && kv('Client fidèle', `${detail.bookingCount} locations · ${money(detail.totalSpent)}${detail.isVip ? ' · VIP' : ''}`, T.warn)}
      </div>
      <div style={box}>
        {h('LOCATION')}
        {kv('Voiture', b.cars?.name ?? '?')}
        {kv('Départ', fullD(b.start_date))}
        {kv('Retour', fullD(b.end_date))}
        {kv('Durée', `${nb} jour${nb > 1 ? 's' : ''}`)}
        {kv('Statut', <Badge color={stCol}>{stLabel}</Badge>)}
        {kv('Loué par', own === 'H' ? 'Houari' : 'Kouider')}
        {kv('Réservé le', b.created_at ? fullD(b.created_at) : null)}
      </div>
      <div style={box}>
        {h('ARGENT')}
        {kv('Prix client / jour', m(b.client_price_per_day))}
        {kv('Total', m(total))}
        {kv('Paiement', <Badge color={payCol}>{payLbl}</Badge>)}
        {!pickedUp && kv('Acompte (3 jours)', `${m(acompte)}${paid >= acompte ? ' ✓ reçu' : ' à demander'}`, paid >= acompte ? T.ok : T.warn)}
        {kv('Déjà payé', m(paid), T.ok)}
        {kv(pickedUp ? 'Reste à payer' : 'Reste à la remise des clés', reste > 0 ? m(reste) : 'Rien, tout est payé', reste > 0 ? (pickedUp ? T.bad : T.warn) : T.ok)}
        {kv('Prix proprio / jour', m(b.owner_price_per_day))}
        {kv('Ma marge', margin != null ? m(margin) : null, T.ok)}
      </div>
      {notes && <div style={box}>
        {h('INFOS / NOTES')}
        <div style={{ fontSize: 13.5, color: T.text, whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{notes}</div>
      </div>}
      {docs.length > 0 && <div style={box}>
        {h('DOCUMENTS')}
        {docs.map(d => <a key={d.id} href={d.file_url} target="_blank" rel="noreferrer" style={{ display: 'block', padding: '5px 0', color: T.accent, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>{DOC[d.type] ?? '📎 Document'}{d.notes ? ` · ${d.notes}` : ''}</a>)}
      </div>}
      {others.length > 0 && <div style={box}>
        {h('SES AUTRES LOCATIONS')}
        {others.slice(0, 6).map(x => <div key={x.id} style={{ display: 'flex', fontSize: 13.5, padding: '4px 0', gap: 8 }}>
          <span style={{ flex: 1, color: T.muted }}>{x.car_name ?? '?'} · {x.start_date ? new Date(x.start_date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' }) : ''}</span>
          <span style={{ fontWeight: 620 }}>{x.final_price != null ? money(x.final_price) : '—'}</span>
        </div>)}
      </div>}
      {(() => { const ms = readyMessages(b.client_name ?? '', [{ car: b.cars?.name, start: b.start_date, end: b.end_date, days: b.nb_days, total: b.final_price, rest: reste, status: b.status, passExp: b.passport_expiry, currency: b.currency }], today, { passport: docs.some(d => d.type === 'passport'), license: docs.some(d => d.type === 'license') });
        return ms.length ? <div style={box}><div style={{ fontSize: 15.5, fontWeight: 660, letterSpacing: '-0.015em', marginBottom: 4 }}>Messages prêts</div><ReadyMessages list={ms} phone={b.client_phone} lang={b.client_lang} /></div> : null; })()}
      <button onClick={() => openClient({ name: b.client_name, phone: b.client_phone })} style={{ width: '100%', marginBottom: 10, minHeight: 46, borderRadius: 14, border: `1px solid ${tone(T.accent, 0.4)}`, background: tone(T.accent, 0.1), color: T.accent, fontSize: 14.5, fontWeight: 620, cursor: 'pointer', fontFamily: T.font }}><Ico e="👤" />Voir la fiche client complète ›</button>
      {canDoc && <button onClick={() => void makeDoc()} disabled={inv.busy} style={{ width: '100%', marginBottom: 10, minHeight: 46, borderRadius: 14, border: `1px solid ${T.line}`, background: 'var(--dz-card)', color: T.text, fontSize: 14.5, fontWeight: 620, cursor: 'pointer', fontFamily: T.font }}>
        <Ico e="🧾" />{inv.busy ? 'Création du PDF…' : inv.msg ?? 'Reçu / facture PDF'}
      </button>}
      {waLink(b.client_phone) && /^(confirmed|accepted|active)$/i.test(b.status ?? '') && <button onClick={() => window.open(waLink(b.client_phone, spaceText(b))!, '_blank')} style={{ width: '100%', marginBottom: 10, minHeight: 46, borderRadius: 14, border: `1px solid ${tone('#25D366', 0.45)}`, background: tone('#25D366', 0.1), color: T.text, fontSize: 14.5, fontWeight: 620, cursor: 'pointer', fontFamily: T.font }}>
        <Ico e="📅" />Envoyer son lien agenda + bon PDF
      </button>}
      <div style={{ display: 'flex', gap: 8 }}>
        <ActionBtn icon="✏️" label="Modifier" color={T.warn} onClick={onEdit} />
        {b.client_phone && <ActionBtn icon="📞" label="Appeler" onClick={() => { window.location.href = `tel:${b.client_phone}`; }} />}
        {waLink(b.client_phone) && <ActionBtn icon="💬" label="WhatsApp" color="#25D366" onClick={() => window.open(waLink(b.client_phone)!, '_blank')} />}
        <AssocBtn kind="location" id={b.id} />
        <ActionBtn icon="🗑️" label="Supprimer" color={T.bad} onClick={onDelete} />
      </div>
    </div>
  );
}
