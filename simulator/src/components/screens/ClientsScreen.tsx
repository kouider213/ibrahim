import { askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useState, useEffect } from 'react';
import { openClient, ClientName } from '../ClientSheet.tsx';
import { business, type ClientSummary, type ClientIntelligence, type ClientOperation, type ClientType, type ClientDetail, type ClientBookingHistory, type Car } from '../../services/api.ts';
import { SkeletonCards, SearchPill } from '../ui/Premium.tsx';
import PageInsights from '../PageInsights.tsx';
import { T, PageHeader, btnStyle, glass, tone, Avatar, Chips, waLink, CountUp } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { DocsGrid, ReadyMessages, RentalCard } from '../ClientCards.tsx';
import { readyMessages } from '../../services/clientMessages.ts';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

// Libellés français des statuts (les valeurs envoyées au serveur restent en anglais)
const FR: Record<string, string> = { CONFIRMED: 'Confirmée', PENDING: 'En attente', ACTIVE: 'En cours', COMPLETED: 'Terminée', REJECTED: 'Refusée', CANCELLED: 'Annulée', UNPAID: 'À payer', PARTIAL: 'Acompte', PAID: 'Payé',
  // Profil client (valeurs stockées en anglais par le backend)
  '': '—',
  normal: 'Normal', never_negotiates: 'Ne négocie jamais', light_negotiation: 'Négocie un peu', heavy_negotiation: 'Négocie beaucoup',
  always_on_time: 'Paie à l\'heure', sometimes_late: 'Parfois en retard', often_late: 'Souvent en retard', unknown: 'Pas encore connu' };
const NEGO_OPTS = ['', 'never_negotiates', 'light_negotiation', 'heavy_negotiation', 'normal'];
const PAY_OPTS  = ['', 'unknown', 'always_on_time', 'sometimes_late', 'often_late'];
const dfr = (x?: string | null) => x ? new Date(String(x).slice(0, 10)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

// ── Palette premium (cartes sur obsidian + accent émeraude) ─────
const C = {
  bg: 'var(--dz-bg)', surface: 'var(--dz-surface)', surface2: 'var(--dz-surface2)', border: 'rgba(var(--dz-ink-rgb),0.15)',
  accent: '#2f5bff', accentSoft: '#0a9a5e', text: 'var(--dz-text)', muted: 'var(--dz-muted)',
  gold: '#b86e00', blue: '#2f5bff', violet: '#2f5bff',
  font: '-apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
};

const TYPE_META: Record<ClientType, { label: string; col: string }> = {
  loc_auto:   { label: 'Loc auto',   col: C.accent },
  loc_immo:   { label: 'Loc immo',   col: C.violet },
  achat_auto: { label: 'Achat auto', col: '#c2570c' },
  achat_immo: { label: 'Achat immo', col: C.accentSoft },
  demande:    { label: 'Demande',    col: '#d6338a' },
};

const OP_META: Record<string, { label: string; icon: string; col: string }> = {
  location_immo:      { label: 'Location immo',  icon: '🏠', col: C.violet },
  vente_immo:         { label: 'Achat immo',     icon: '🏠', col: C.accentSoft },
  vente_voiture:      { label: 'Achat voiture',  icon: '🚗', col: '#c2570c' },
  demande_specifique: { label: 'Demande spéciale', icon: '✨', col: '#d6338a' },
  demande:            { label: 'Demande spéciale', icon: '✨', col: '#d6338a' },
};

const SCORE_COL: Record<string, string> = {
  VIP: C.gold, FREQUENT: C.accent, FRÉQUENT: C.accent,
  REGULAR: C.accentSoft, RÉGULIER: C.accentSoft, NEW: C.muted, NOUVEAU: C.muted,
};

const SCORE_FR: Record<string, string> = { VIP: 'VIP', FREQUENT: 'Fidèle', 'FRÉQUENT': 'Fidèle', REGULAR: 'Régulier', 'RÉGULIER': 'Régulier', NEW: 'Nouveau', NOUVEAU: 'Nouveau' };
type Seg = 'all' | 'vip' | 'fidele' | 'new' | 'dormant';
type Sort = 'recent' | 'ca' | 'az';
const ago = (x?: string | null) => {
  if (!x) return '';
  const d = Math.round((Date.now() - new Date(String(x).slice(0, 10)).getTime()) / 86400000);
  if (d < 0) return `dans ${-d} j`;
  if (d === 0) return "aujourd'hui";
  if (d < 31) return `il y a ${d} j`;
  if (d < 365) return `il y a ${Math.round(d / 30)} mois`;
  const y = Math.round(d / 365); return `il y a ${y} an${y > 1 ? 's' : ''}`;
};
const daysSince = (x?: string | null) => x ? (Date.now() - new Date(String(x).slice(0, 10)).getTime()) / 86400000 : 9999;

export default function ClientsScreen() {
  const [seg, setSeg]   = useState<Seg>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [clients, setClients]   = useState<ClientSummary[]>([]);
  const [intel, setIntel]       = useState<Map<string, ClientIntelligence>>(new Map());
  const [ops, setOps]           = useState<Map<string, ClientOperation[]>>(new Map());
  const [loading, setLoad]      = useState(true);
  const [search, setSearch]     = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [details, setDetails]   = useState<Map<string, ClientDetail | 'loading'>>(new Map());

  const toggle = (c: ClientSummary) => {
    setExpanded(prev => prev === c.name ? null : c.name);
    if (expanded !== c.name && c.phone && !details.has(c.phone)) {
      setDetails(m => new Map(m).set(c.phone!, 'loading'));
      business.fetchClientDetail(c.phone)
        .then(d => setDetails(m => new Map(m).set(c.phone!, d)))
        .catch(() => setDetails(m => { const n = new Map(m); n.delete(c.phone!); return n; }));
    }
  };

  const load = async () => {
    if (!isQuiet()) setLoad(true);
    try {
      const [clientRes, intelRes, opsRes, carsRes] = await Promise.all([
        business.fetchClients().catch(() => ({ clients: [] as ClientSummary[] })),
        business.fetchClientIntel().catch(() => ({ clients: [] as ClientIntelligence[] })),
        business.fetchOperations().catch(() => ({ operations: [] as ClientOperation[] })),
        business.fetchCars().catch(() => ({ cars: [] as Car[] })),
      ]);
      setClients(clientRes.clients ?? []);
      setCars(carsRes.cars ?? []);
      const map = new Map<string, ClientIntelligence>();
      (intelRes.clients ?? []).forEach(c => map.set(c.client_name, c));
      setIntel(map);
      const opMap = new Map<string, ClientOperation[]>();
      (opsRes.operations ?? []).forEach(o => {
        const arr = opMap.get(o.client_name) ?? [];
        arr.push(o); opMap.set(o.client_name, arr);
      });
      setOps(opMap);
    } finally { setLoad(false); }
  };
  useEffect(() => { firstLoad(load); }, []);
  useLive(load);

  const [scanning, setScanning] = useState<string | null>(null);
  const [toast, setToast]       = useState<string | null>(null);

  // Scan d'une pièce depuis la fiche client (sans passer par le chat).
  const handleScan = async (c: ClientSummary, file: File, isPermis = false) => {
    setScanning(c.name);
    try {
      const dataUrl: string = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result)); r.onerror = rej;
        r.readAsDataURL(file);
      });
      const b64 = dataUrl.split('base64,')[1] ?? '';
      const r = await business.scanClientDocument(b64, {
        mime: file.type || 'image/jpeg', isPermis,
        clientName: c.name, clientPhone: c.phone ?? undefined,
      });
      setToast(r.text.split('\n').slice(0, 2).join(' · ') || 'Document enregistré');
      if (c.phone) {
        const d = await business.fetchClientDetail(c.phone);
        setDetails(m => new Map(m).set(c.phone!, d));
      }
    } catch {
      setToast('❌ Erreur lors du scan');
    } finally {
      setScanning(null);
      setTimeout(() => setToast(null), 5000);
    }
  };

  // Supprimer une pièce (passeport/permis ajouté par erreur) du dossier client.
  const handleDeleteDoc = async (c: ClientSummary, docId: string) => {
    if (!(await askOk('Supprimer cette pièce du dossier ?'))) return;
    try {
      await business.deleteClientDocument(docId);
      setToast('🗑️ Pièce supprimée');
      if (c.phone) { const d = await business.fetchClientDetail(c.phone); setDetails(m => new Map(m).set(c.phone!, d)); }
    } catch { setToast('❌ Suppression échouée'); }
    finally { setTimeout(() => setToast(null), 4000); }
  };

  // ── Édition profil intelligence (négociation, fiabilité, durée) ──
  const [intelEdit, setIntelEdit] = useState<string | null>(null);
  const [intelForm, setIntelForm] = useState<{ negotiation_style: string; payment_reliability: string; typical_duration_days: string; notes: string }>({ negotiation_style: '', payment_reliability: '', typical_duration_days: '', notes: '' });
  const [saving, setSaving]       = useState(false);

  const startIntelEdit = (name: string, ci: ClientIntelligence | undefined) => {
    setIntelForm({
      negotiation_style:     ci?.negotiation_style ?? '',
      payment_reliability:   ci?.payment_reliability ?? '',
      typical_duration_days: ci?.typical_duration_days != null ? String(ci.typical_duration_days) : '',
      notes:                 ci?.notes ?? '',
    });
    setIntelEdit(name);
  };
  const saveIntel = async (name: string) => {
    setSaving(true);
    try {
      const fields: Record<string, unknown> = {
        negotiation_style:   intelForm.negotiation_style.trim() || null,
        payment_reliability: intelForm.payment_reliability.trim() || null,
        notes:               intelForm.notes.trim() || null,
      };
      const dur = parseInt(intelForm.typical_duration_days, 10);
      if (!isNaN(dur)) fields.typical_duration_days = dur;
      const r = await business.updateClientIntel(name, fields);
      setIntel(m => new Map(m).set(name, r.client));
      setToast('✅ Profil mis à jour'); setIntelEdit(null);
    } catch { setToast('❌ Erreur mise à jour profil'); }
    finally { setSaving(false); setTimeout(() => setToast(null), 4000); }
  };

  // ── Édition d'une réservation depuis la fiche client ──
  const [bkEdit, setBkEdit] = useState<string | null>(null);
  const [bkForm, setBkForm] = useState<Record<string, string>>({});
  const daysIncl = (s: string, e: string) => Math.max(1, Math.round((new Date(e).getTime() - new Date(s).getTime()) / 86400000)); // tranches de 24 h (03/11→07/11 = 4 j)

  const startBkEdit = (bk: ClientBookingHistory) => {
    setBkForm({
      start_date: (bk.start_date ?? '').slice(0, 10), end_date: (bk.end_date ?? '').slice(0, 10),
      client_price_per_day: bk.client_price_per_day != null ? String(bk.client_price_per_day) : '',
      total:                bk.final_price          != null ? String(bk.final_price)          : '',
      owner_price_per_day:  bk.owner_price_per_day  != null ? String(bk.owner_price_per_day)  : '',
      paid_amount:          bk.paid_amount          != null ? String(bk.paid_amount)          : '',
      status: bk.status ?? 'CONFIRMED', payment_status: bk.payment_status ?? 'UNPAID',
      client_passport: bk.client_passport ?? '', passport_expiry: (bk.passport_expiry ?? '').slice(0, 10),
    });
    setBkEdit(bk.id);
  };
  // Prix/jour ↔ Prix TOTAL liés (jours = tranches de 24 h) dans le form édition. Total = ce que le client paie.
  const bkSetPerDay = (x: string) => {
    const n = parseFloat(x);
    setBkForm(f => { const d = f.start_date && f.end_date ? daysIncl(f.start_date, f.end_date) : 1;
      return { ...f, client_price_per_day: x, total: !isNaN(n) ? String(Math.round(n * d)) : f.total }; });
  };
  const bkSetTotal = (x: string) => {
    const n = parseFloat(x);
    setBkForm(f => { const d = f.start_date && f.end_date ? daysIncl(f.start_date, f.end_date) : 1;
      return { ...f, total: x, client_price_per_day: !isNaN(n) && d > 0 ? String(Math.round((n / d) * 100) / 100) : f.client_price_per_day }; });
  };
  const bkSetDate = (which: 'start_date' | 'end_date', x: string) => {
    setBkForm(f => {
      const sd = which === 'start_date' ? x : f.start_date; const ed = which === 'end_date' ? x : f.end_date;
      const d = sd && ed ? daysIncl(sd, ed) : 1; const cppd = parseFloat(f.client_price_per_day);
      return { ...f, start_date: sd, end_date: ed, total: !isNaN(cppd) ? String(Math.round(cppd * d)) : f.total };
    });
  };
  const saveBk = async (c: ClientSummary, bkId: string) => {
    setSaving(true);
    try {
      const oppd = parseFloat(bkForm.owner_price_per_day) || null;
      const nb   = bkForm.start_date && bkForm.end_date ? daysIncl(bkForm.start_date, bkForm.end_date) : null;
      const cppdInput = parseFloat(bkForm.client_price_per_day) || null;
      // Prix TOTAL = vérité. À défaut, total = prix/jour × jours.
      const total = parseFloat(bkForm.total) || (cppdInput != null && nb != null ? Math.round(cppdInput * nb) : null);
      const cppd  = cppdInput ?? (total != null && nb ? Math.round((total / nb) * 100) / 100 : null);
      const payload: Record<string, unknown> = {
        start_date: bkForm.start_date, end_date: bkForm.end_date,
        status: bkForm.status, payment_status: bkForm.payment_status,
        client_passport: bkForm.client_passport.trim() || null,
        passport_expiry: bkForm.passport_expiry || null,
      };
      if (cppd != null) payload.client_price_per_day = cppd;
      if (oppd != null) payload.owner_price_per_day = oppd;
      if (bkForm.paid_amount !== '') payload.paid_amount = parseFloat(bkForm.paid_amount) || 0;
      if (nb != null) { payload.nb_days = nb; if (total != null) payload.final_price = total; if (cppd != null && oppd != null) payload.profit_kouider = Math.round((cppd - oppd) * nb); }
      await business.updateBooking(bkId, payload);
      setToast('✅ Réservation mise à jour'); setBkEdit(null);
      if (c.phone) { const d = await business.fetchClientDetail(c.phone); setDetails(m => new Map(m).set(c.phone!, d)); }
    } catch (e) { setToast(`❌ ${errMsg(e, 'Réservation pas modifiée. Réessaie.')}`); }
    finally { setSaving(false); setTimeout(() => setToast(null), 4000); }
  };

  // ── Créer une NOUVELLE réservation (fiche client OU sélecteur global) ──
  const [cars, setCars]           = useState<Car[]>([]);
  const [newBk, setNewBk]         = useState<string | null>(null); // clé client → form dans la fiche
  const [newGlobal, setNewGlobal] = useState(false);               // form global → on choisit le client

  // Logique partagée : crée la résa pour le client donné depuis les valeurs du form.
  const createBookingFor = async (
    client: { name: string; phone: string | null },
    v: NewBkValues,
  ) => {
    const nb        = daysIncl(v.start_date, v.end_date);
    const cppdInput = parseFloat(v.client_price_per_day) || 0;
    // Prix TOTAL = vérité (ce que le client paie). À défaut, total = prix/jour × jours.
    const total     = parseFloat(v.total) || (cppdInput ? Math.round(cppdInput * nb) : 0);
    const cppd      = cppdInput || (total ? Math.round((total / nb) * 100) / 100 : 0);
    if (!v.car_id || !v.start_date || !v.end_date || !total) {
      setToast('❌ Voiture, dates et prix requis'); setTimeout(() => setToast(null), 4000); return;
    }
    setSaving(true);
    try {
      const oppd = parseFloat(v.owner_price_per_day) || null;
      const payload: Record<string, unknown> = {
        car_id:               v.car_id,
        client_name:          client.name,
        client_phone:         client.phone || null,
        start_date:           v.start_date,
        end_date:             v.end_date,
        final_price:          total,
        client_price_per_day: cppd,
        initial_status:       v.status === 'PENDING' ? 'PENDING' : 'CONFIRMED',
        payment_status:       v.payment_status,
        currency:             v.currency === 'DZD' ? 'DZD' : 'EUR',
      };
      if (oppd != null) payload.owner_price_per_day = oppd;
      if (v.paid_amount !== '') payload.paid_amount = parseFloat(v.paid_amount) || 0;
      await business.createBooking(payload);
      setToast('✅ Réservation créée'); setNewBk(null); setNewGlobal(false);
      if (client.phone) { const d = await business.fetchClientDetail(client.phone); setDetails(m => new Map(m).set(client.phone!, d)); }
      void load(); // rafraîchit liste + intel (nouveau client/CA reflétés)
    } catch (e) { setToast(`❌ ${errMsg(e, 'Erreur création résa')}`); }
    finally { setSaving(false); setTimeout(() => setToast(null), 5000); }
  };

  const getScore = (name: string) => intel.get(name)?.score?.toUpperCase() ?? 'NOUVEAU';
  const fmt = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`;
  const lastOf = (c: ClientSummary) => c.lastBookingDate || c.lastBooking || '';
  const inSeg = (c: ClientSummary, k: Seg) => {
    const sc = SCORE_FR[getScore(c.name)] ?? 'Nouveau';
    if (k === 'vip') return sc === 'VIP';
    if (k === 'fidele') return sc === 'Fidèle' || sc === 'Régulier' || c.bookingCount >= 2;
    if (k === 'new') return sc === 'Nouveau' && c.bookingCount <= 1;
    if (k === 'dormant') return c.bookingCount > 0 && daysSince(lastOf(c)) > 120;
    return true;
  };
  const q = search.trim().toLowerCase();
  const filtered = clients
    .filter(c => !q || c.name.toLowerCase().includes(q) || (c.phone?.replace(/\s/g, '').includes(q.replace(/\s/g, '')) ?? false))
    .filter(c => inSeg(c, seg))
    .sort((a, b) => sort === 'ca' ? b.totalSpent - a.totalSpent
      : sort === 'az' ? a.name.localeCompare(b.name, 'fr')
      : String(lastOf(b)).localeCompare(String(lastOf(a))));
  const vipCount = clients.filter(c => getScore(c.name) === 'VIP').length;
  const totalSpent = clients.reduce((s, c) => s + (c.totalSpent || 0), 0);
  const totalBk = clients.reduce((s, c) => s + (c.bookingCount || 0), 0);
  const fideles = clients.filter(c => inSeg(c, 'fidele')).length;
  const top = [...clients].sort((a, b) => b.totalSpent - a.totalSpent).filter(c => c.totalSpent > 0).slice(0, 5);
  const topMax = top[0]?.totalSpent || 1;
  const segItems: { id: Seg; label: string; count: number }[] = [
    { id: 'all', label: 'Tous', count: clients.length },
    { id: 'vip', label: 'VIP', count: clients.filter(c => inSeg(c, 'vip')).length },
    { id: 'fidele', label: 'Fidèles', count: clients.filter(c => inSeg(c, 'fidele')).length },
    { id: 'new', label: 'Nouveaux', count: clients.filter(c => inSeg(c, 'new')).length },
    { id: 'dormant', label: 'À relancer', count: clients.filter(c => inSeg(c, 'dormant')).length },
  ];

  return (
    <div className="dz-scroll" style={{ height: '100%', overflowY: 'auto', background: C.bg, color: C.text, fontFamily: T.font, position: 'relative' }}>
      {toast && (
        <div style={{ position: 'fixed', left: '50%', top: 80, transform: 'translateX(-50%)', zIndex: 200, width: 'calc(100% - 32px)', maxWidth: 520, boxSizing: 'border-box', background: C.surface2, border: `1px solid color-mix(in srgb, ${C.accent} 33%, transparent)`, color: C.text, fontSize: 14, fontWeight: 600, padding: '12px 14px', borderRadius: 12, boxShadow: '0 8px 30px rgba(15,17,30,0.11)' }}>{toast}</div>
      )}
      <PageHeader eyebrow="Fichier clients" title="Clients" subtitle={`${clients.length} profil${clients.length !== 1 ? 's' : ''} · historique, pièces, préférences`} />

      <div style={{ padding: '0 16px' }}><PageInsights page="clients" /></div>
      {/* Héros : CA cumulé + 3 chiffres + top 5 en barres */}
      <div style={{ padding: '0 16px 14px' }}>
        <div style={{ ...glass(), borderRadius: 24, padding: 18, position: 'relative', overflow: 'hidden' }}>
          <div style={{ fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: T.muted }}>CA cumulé clients</div>
          <div className="dz-num" style={{ fontFamily: T.display, fontSize: 40, fontWeight: 620, letterSpacing: '-0.045em', lineHeight: 1.05, marginTop: 6 }}><CountUp value={fmt(totalSpent)} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 14 }}>
            {[
              { v: String(clients.length), l: 'Profils', c: T.accent },
              { v: String(fideles), l: 'Reviennent', c: T.ok },
              { v: totalBk ? fmt(totalSpent / totalBk) : '—', l: 'Panier moyen', c: T.warn },
            ].map(k => (
              <div key={k.l} style={{ background: 'rgba(var(--dz-ink-rgb),0.04)', border: '1px solid var(--dz-card-line)', borderRadius: 14, padding: '9px 10px' }}>
                <div className="dz-num" style={{ fontSize: 18, fontWeight: 620, letterSpacing: '-0.03em' }}>{k.v}</div>
                <div style={{ fontSize: 11.5, color: T.muted, marginTop: 1 }}>{k.l}</div>
              </div>
            ))}
          </div>
          {top.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}><Icon name="trophy" size={14} color={T.warn} />Meilleurs clients{vipCount ? ` · ${vipCount} VIP` : ''}</div>
              {top.map((c, i) => (
                <button key={c.name} onClick={() => { setSearch(c.name); setSeg('all'); }} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', background: 'none', border: 'none', minHeight: 34, padding: '5px 0', cursor: 'pointer', color: T.text, fontFamily: T.font, textAlign: 'left' }}>
                  <span style={{ width: 92, fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 0 }}>{c.name}</span>
                  <span style={{ flex: 1, height: 10, borderRadius: 6, background: 'var(--dz-line)', overflow: 'hidden' }}>
                    <span style={{ display: 'block', height: '100%', width: `${Math.max(6, (c.totalSpent / topMax) * 100)}%`, borderRadius: 6, background: i === 0 ? T.accent : tone(T.accent, 0.55 - i * 0.07), transition: 'width .8s cubic-bezier(.16,.84,.3,1)' }} />
                  </span>
                  <span className="dz-num" style={{ width: 62, textAlign: 'right', fontSize: 12.5, fontWeight: 620, flexShrink: 0 }}>{fmt(c.totalSpent)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recherche + filtres + tri */}
      <div style={{ padding: '0 16px 10px' }}>
        <SearchPill value={search} onChange={setSearch} placeholder="Rechercher un nom ou un téléphone…" />
      </div>
      <div style={{ padding: '0 16px 10px' }}>
        <Chips items={segItems} value={seg} onChange={setSeg} />
      </div>
      <div style={{ padding: '0 16px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 12.5, color: T.muted, flex: 1 }}>{filtered.length} client{filtered.length > 1 ? 's' : ''}</span>
        {([['recent', 'Récents'], ['ca', 'CA'], ['az', 'A à Z']] as [Sort, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setSort(k)} style={{ fontFamily: T.font, fontSize: 12.5, fontWeight: 600, padding: '6px 11px', borderRadius: 10, cursor: 'pointer',
            minHeight: 40, background: 'transparent', color: sort === k ? T.text : T.muted, border: 'none' }}>{l}</button>
        ))}
      </div>

      {/* Nouvelle réservation GLOBALE (choisir le client dans la liste) */}
      <div style={{ padding: '0 16px 14px' }}>
        {newGlobal ? (
          <NewBookingForm cars={cars} clients={clients} saving={saving}
            onCancel={() => setNewGlobal(false)} onCreate={createBookingFor} />
        ) : (
          <button onClick={() => setNewGlobal(true)}
            style={{ ...btnStyle('primary'), width: '100%', fontSize: 15, minHeight: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Icon name="plus" size={18} stroke={2.2} />Nouvelle réservation
          </button>
        )}
      </div>

      {/* Liste */}
      <div className="dz-in" style={{ padding: '0 16px 170px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {loading ? (
          <SkeletonCards count={5} height={78} />
        ) : filtered.length === 0 ? (
          <Empty t={seg === 'all' ? 'Aucun client' : 'Aucun client dans ce filtre'} />
        ) : filtered.map(c => {
          const score = getScore(c.name);
          const scCol = SCORE_COL[score] ?? C.muted;
          const avCol = score === 'VIP' ? T.warn : score.startsWith('FR') ? T.accent : c.bookingCount >= 2 ? T.ok : T.accent2;
          const ci    = intel.get(c.name);
          const isExp = expanded === c.name;
          const cOps = ops.get(c.name) ?? [];
          const wa = waLink(c.phone);
          const last = lastOf(c);

          return (
            <div key={c.name} style={{ ...glass(isExp ? avCol : undefined), borderRadius: 20, overflow: 'hidden', transition: 'all .2s' }}>
              <div onClick={() => toggle(c)} className="dz-press" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 14px', cursor: 'pointer' }}>
                <Avatar name={c.name} color={avCol} size={46} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 650, letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><ClientName name={c.name} phone={c.phone} /></div>
                    {score === 'VIP' && <Icon name="star" size={14} color={T.warn} fill={T.warn} />}
                  </div>
                  <div className="dz-num" style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
                    <span style={{ color: C.text, fontWeight: 650 }}>{fmt(c.totalSpent)}</span> · {c.bookingCount} résa{c.bookingCount > 1 ? 's' : ''} · <span style={{ color: scCol, fontWeight: 600 }}>{SCORE_FR[score] ?? score}</span>
                  </div>
                  {c.lastCarName && (
                    <div style={{ fontSize: 12, color: C.muted, marginTop: 4, display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      <Icon name="car" size={13} color="var(--dz-faint)" />
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.lastCarName}{last ? ` · ${ago(last)}` : ''}</span>
                    </div>
                  )}
                  {c.types && c.types.filter(t => t !== 'loc_auto').length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                      {c.types.filter(t => t !== 'loc_auto').map(t => { const m = TYPE_META[t]; if (!m) return null; return (
                        <span key={t} style={{ fontSize: 11.5, fontWeight: 600, color: m.col, background: `color-mix(in srgb, ${m.col} 10%, transparent)`, borderRadius: 20, padding: '2px 8px' }}>{m.label}</span>
                      ); })}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  {wa && <a href={wa} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} aria-label="WhatsApp" style={circ('#25d366')}><Icon name="whatsapp" size={17} /></a>}
                  {c.phone && <a href={`tel:${c.phone}`} onClick={e => e.stopPropagation()} aria-label="Appeler" style={circ(T.text)}><Icon name="phone" size={17} /></a>}
                </div>
              </div>

              {isExp && (ci || cOps.length > 0) && (
                <div style={{ padding: '2px 14px 4px', borderTop: `1px solid ${C.border}` }}>
                  {ci && <>
                    {intelEdit === c.name ? (
                      <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <EditField label="Durée typique (jours)" value={intelForm.typical_duration_days} onChange={v => setIntelForm(f => ({ ...f, typical_duration_days: v }))} type="number" />
                        <EditSelect label="Négociation" value={intelForm.negotiation_style} onChange={v => setIntelForm(f => ({ ...f, negotiation_style: v }))} options={NEGO_OPTS.includes(intelForm.negotiation_style) ? NEGO_OPTS : [...NEGO_OPTS, intelForm.negotiation_style]} />
                        <EditSelect label="Fiabilité paiement" value={intelForm.payment_reliability} onChange={v => setIntelForm(f => ({ ...f, payment_reliability: v }))} options={PAY_OPTS.includes(intelForm.payment_reliability) ? PAY_OPTS : [...PAY_OPTS, intelForm.payment_reliability]} />
                        <EditField label="Notes" value={intelForm.notes} onChange={v => setIntelForm(f => ({ ...f, notes: v }))} placeholder="Notes libres" />
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button disabled={saving} onClick={() => void saveIntel(c.name)} style={miniBtn(C.accent)}>{saving ? '…' : '✓ Enregistrer'}</button>
                          <button onClick={() => setIntelEdit(null)} style={miniBtn(C.muted)}>Annuler</button>
                        </div>
                      </div>
                    ) : (<>
                      {(() => {
                        const bks = (typeof details.get(c.phone ?? '') === 'object' ? (details.get(c.phone ?? '') as ClientDetail).bookings : []).filter(b => b.nb_days && !/rejected|cancelled/i.test(b.status ?? ''));
                        const avg = bks.length ? Math.round(bks.reduce((n, b) => n + (b.nb_days ?? 0), 0) / bks.length) : ci.typical_duration_days;   // jours vraiment facturés, comme dans les locations
                        const habits: Array<[string, string]> = [];
                        if (ci.preferred_cars?.length) habits.push(['car', ci.preferred_cars.join(', ')]);
                        if (avg) habits.push(['calendar', bks.length > 1 ? `${avg} jours en moyenne` : `${avg} jour${avg > 1 ? 's' : ''}`]);
                        if (ci.negotiation_style) habits.push(['handshake', FR[ci.negotiation_style] ?? ci.negotiation_style]);
                        if (ci.payment_reliability && ci.payment_reliability !== 'unknown') habits.push(['wallet', FR[ci.payment_reliability] ?? ci.payment_reliability]);
                        return (
                          <Block title="Ses habitudes" right={<button aria-label="Modifier ses habitudes" onClick={() => startIntelEdit(c.name, ci)} style={iconBtn}><Icon name="edit" size={17} /></button>}>
                            {habits.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>{habits.map(([ic, t]) => <span key={ic} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 34, padding: '0 12px', borderRadius: 11, background: 'rgba(var(--dz-ink-rgb),0.06)', fontSize: 13.5, fontWeight: 560 }}><Icon name={ic} size={15} color={T.muted} />{t}</span>)}</div>
                              : <div style={{ fontSize: 14, color: T.muted }}>Rien de noté pour l'instant.</div>}
                            {ci.notes && <div style={{ marginTop: 10, fontSize: 14, color: T.text, lineHeight: 1.5 }}>{ci.notes}</div>}
                          </Block>);
                      })()}
                    </>)}
                  </>}
                  {cOps.length > 0 && (
                    <div style={{ marginTop: ci ? 14 : 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 560, color: C.muted, marginBottom: 8 }}>Immo · Vente · Demandes</div>
                      {cOps.map(op => {
                        const m = OP_META[op.deal_type] ?? { label: op.deal_type, icon: '•', col: C.muted };
                        const cur = op.currency === 'DZD' ? 'DA' : (op.currency || '€');
                        return (
                          <div key={op.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: `1px solid ${C.border}` }}>
                            <span style={{ fontSize: 16 }}>{m.icon}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 13, color: m.col, fontWeight: 600 }}>{m.label}</div>
                              {op.item_label && <div style={{ fontSize: 12, color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{op.item_label}</div>}
                            </div>
                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: 13, color: C.text, fontWeight: 600 }}>{op.amount != null ? `${Number(op.amount).toLocaleString('fr-FR')} ${cur}` : '—'}</div>
                              <div style={{ fontSize: 12, color: C.muted }}>{dfr(op.created_at)}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {isExp && c.phone && (() => {
                const det = details.get(c.phone);
                if (det === 'loading' || det === undefined) return (
                  <div style={{ padding: '16px', borderTop: `1px solid ${C.border}`, fontSize: 14, color: C.muted }}>Chargement de la fiche…</div>
                );
                const has = (t: string) => det.documents.some(d => d.type === t);
                const msgs = readyMessages(c.name, det.bookings.map(b => ({ car: b.car_name, start: b.start_date, end: b.end_date, days: b.nb_days, total: b.final_price, rest: restOf(b), status: b.status, passExp: b.passport_expiry, currency: b.currency })), todayOran(), { passport: has('passport'), license: has('license') });
                const passExp = det.bookings.find(b => b.passport_expiry)?.passport_expiry;
                return (
                  <div style={{ padding: '2px 14px 16px', borderTop: ci || cOps.length ? 'none' : `1px solid ${C.border}` }}>
                    {msgs.length > 0 && <Block title="Messages prêts"><ReadyMessages list={msgs} phone={c.phone} lang={det.bookings.find(b => b.client_lang)?.client_lang} /></Block>}
                    {/* Historique des réservations */}
                    <Block title={det.bookings.length > 1 ? `Ses ${det.bookings.length} locations` : 'Sa location'}><div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {det.bookings.length === 0 ? (
                      <div style={{ fontSize: 14, color: C.muted }}>Aucune réservation enregistrée.</div>
                    ) : det.bookings.map(bk => {
                      const marge = bk.client_price_per_day != null && bk.owner_price_per_day != null && bk.nb_days
                        ? Math.round((bk.client_price_per_day - bk.owner_price_per_day) * bk.nb_days) : null;
                      return (
                        <RentalCard key={bk.id} r={{ id: bk.id, car: bk.car_name || 'Véhicule', start: bk.start_date, end: bk.end_date, days: bk.nb_days, total: bk.final_price, rest: restOf(bk), perDay: bk.client_price_per_day, margin: marge, currency: bk.currency, status: bk.status }}>
                          {bkEdit === bk.id ? (
                            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8, padding: '10px', background: C.bg, borderRadius: 12, border: `1px solid ${C.border}` }}>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <EditField label="Début" value={bkForm.start_date} onChange={v => bkSetDate('start_date', v)} type="date" />
                                <EditField label="Fin" value={bkForm.end_date} onChange={v => bkSetDate('end_date', v)} type="date" />
                              </div>
                              <div style={{ fontSize: 12.5, color: C.muted }}>{bkForm.start_date && bkForm.end_date ? `${daysIncl(bkForm.start_date, bkForm.end_date)} jours` : ''}</div>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <EditField label="Prix client/j" value={bkForm.client_price_per_day} onChange={bkSetPerDay} type="number" />
                                <EditField label="Prix TOTAL" value={bkForm.total ?? ''} onChange={bkSetTotal} type="number" />
                              </div>
                              <div style={{ fontSize: 12, color: C.muted }}>↳ Le TOTAL = ce que le client paie réellement.</div>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <EditField label="Prix proprio/j" value={bkForm.owner_price_per_day} onChange={v => setBkForm(f => ({ ...f, owner_price_per_day: v }))} type="number" />
                                <EditField label="Payé (€)" value={bkForm.paid_amount} onChange={v => setBkForm(f => ({ ...f, paid_amount: v }))} type="number" />
                              </div>
                              <EditSelect label="Statut" value={bkForm.status} onChange={v => setBkForm(f => ({ ...f, status: v }))} options={['CONFIRMED', 'PENDING', 'ACTIVE', 'COMPLETED', 'REJECTED']} />
                              <EditSelect label="Paiement" value={bkForm.payment_status} onChange={v => setBkForm(f => ({ ...f, payment_status: v }))} options={['UNPAID', 'PARTIAL', 'PAID']} />
                              <EditField label="N° passeport" value={bkForm.client_passport} onChange={v => setBkForm(f => ({ ...f, client_passport: v }))} placeholder="N° pièce" />
                              <EditField label="Expiration passeport" value={bkForm.passport_expiry} onChange={v => setBkForm(f => ({ ...f, passport_expiry: v }))} type="date" />
                              <div style={{ display: 'flex', gap: 8 }}>
                                <button disabled={saving} onClick={() => void saveBk(c, bk.id)} style={miniBtn(C.accent)}>{saving ? '…' : '✓ Enregistrer'}</button>
                                <button onClick={() => setBkEdit(null)} style={miniBtn(C.muted)}>Annuler</button>
                              </div>
                            </div>
                          ) : (
                            <button onClick={() => startBkEdit(bk)} style={{ ...btnStyle('ghost'), width: '100%', minHeight: 44, marginTop: 12, fontSize: 14 }}><Icon name="edit" size={16} />Modifier</button>
                          )}
                        </RentalCard>
                      );
                    })}
                    </div>

                    {/* ➕ Nouvelle réservation pour CE client (pré-rempli nom + téléphone) */}
                    {newBk === (c.phone ?? c.name) ? (
                      <NewBookingForm cars={cars} fixedClient={{ name: c.name, phone: c.phone ?? null }} saving={saving}
                        onCancel={() => setNewBk(null)} onCreate={createBookingFor} />
                    ) : (
                      <button onClick={() => setNewBk(c.phone ?? c.name)} style={{ ...btnStyle('primary'), width: '100%', marginTop: 10 }}><Icon name="plus" size={17} stroke={2.2} />Nouvelle réservation</button>
                    )}

                    </Block>
                    <Block title="Ses papiers">
                      <DocsGrid docs={det.documents} passExp={passExp} onDelete={id => void handleDeleteDoc(c, id)} add={(t, label) => (
                        <label style={{ display: 'block', cursor: scanning === c.name ? 'wait' : 'pointer', opacity: scanning === c.name ? 0.6 : 1 }}>
                          {scanning === c.name ? <span style={{ height: 108, display: 'grid', placeItems: 'center', fontSize: 13.5, color: T.muted }}>Lecture…</span> : label}
                          <input type="file" accept="image/*" aria-label={t === 'passport' ? 'Ajouter le passeport' : 'Ajouter le permis'} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} disabled={scanning === c.name}
                            onChange={e => { const f = e.target.files?.[0]; if (f) void handleScan(c, f, t === 'license'); e.currentTarget.value = ''; }} />
                        </label>)} />
                      {det.documents.length > 0 && (['passport', 'license'] as const).some(has) && (
                        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>{(['passport', 'license'] as const).filter(has).map(t => (
                          <label key={t} style={{ ...btnStyle('ghost'), flex: 1, minHeight: 44, padding: '0 8px', fontSize: 13.5, cursor: 'pointer' }}><Icon name="camera" size={16} />{scanning === c.name ? 'Lecture…' : t === 'passport' ? 'Nouveau passeport' : 'Nouveau permis'}
                            <input type="file" accept="image/*" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} disabled={scanning === c.name} onChange={e => { const f = e.target.files?.[0]; if (f) void handleScan(c, f, t === 'license'); e.currentTarget.value = ''; }} />
                          </label>))}</div>)}
                    </Block>
                    <button onClick={() => openClient({ name: c.name, phone: c.phone })} style={{ ...btnStyle('ghost'), width: '100%', marginTop: 16 }}><Icon name="brain" size={17} />Fiche complète et mémoire de Dzaryx</button>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const iconBtn: React.CSSProperties = { width: 44, height: 44, margin: '-12px -10px -12px 0', background: 'none', border: 'none', cursor: 'pointer', color: T.muted, display: 'grid', placeItems: 'center' };
const todayOran = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
/** Règle de Kouider : voiture récupérée = tout payé ; « Payé » = payé en entier. */
const restOf = (b: ClientBookingHistory) => (b.payment_status ?? '').toUpperCase() === 'PAID' || /rejected|cancelled/i.test(b.status ?? '') || (/^(confirmed|accepted|active|completed)$/i.test(b.status ?? '') && String(b.start_date ?? '').slice(0, 10) <= todayOran()) ? 0 : Math.max(0, (b.final_price ?? 0) - (b.paid_amount ?? 0));
function Block({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return <section style={{ paddingTop: 18 }}><div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}><h3 style={{ flex: 1, margin: 0, fontSize: 15.5, fontWeight: 660, letterSpacing: '-0.015em', color: T.text }}>{title}</h3>{right}</div>{children}</section>;
}
function circ(col: string): React.CSSProperties {
  return { width: 42, height: 42, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', color: col, background: 'rgba(var(--dz-ink-rgb),0.06)', textDecoration: 'none' };
}
function miniBtn(col: string): React.CSSProperties {
  return { fontSize: 12.5, fontWeight: 620, color: col, background: `color-mix(in srgb, ${col} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${col} 25%, transparent)`, borderRadius: 10, padding: '7px 12px', cursor: 'pointer' };
}

// ── Formulaire "Nouvelle réservation" — réutilisé fiche client (fixedClient) + global (clients picker) ──
export interface NewBkValues {
  car_id: string; start_date: string; end_date: string;
  client_price_per_day: string; total: string; owner_price_per_day: string;
  paid_amount: string; status: string; payment_status: string; currency: string;
}
function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function NewBookingForm({ cars, clients, fixedClient, saving, onCancel, onCreate }: {
  cars: Car[];
  clients?: ClientSummary[];
  fixedClient?: { name: string; phone: string | null };
  saving: boolean;
  onCancel: () => void;
  onCreate: (client: { name: string; phone: string | null }, v: NewBkValues) => void;
}) {
  // Dates par défaut : aujourd'hui → demain (1 jour).
  const [v, setV] = useState<NewBkValues>({
    car_id: '', start_date: isoDay(new Date()), end_date: isoDay(new Date(Date.now() + 86_400_000)),
    client_price_per_day: '', total: '', owner_price_per_day: '', paid_amount: '', status: 'CONFIRMED', payment_status: 'UNPAID', currency: 'EUR',
  });
  const [clientKey, setClientKey] = useState(''); // "name|phone" quand on choisit dans la liste
  const nbDays = (s: string, e: string) => Math.max(1, Math.round((new Date(e).getTime() - new Date(s).getTime()) / 86_400_000)); // tranches de 24 h
  const days = nbDays(v.start_date, v.end_date);
  const cur  = v.currency === 'DZD' ? 'DA' : '€';

  // Prix/jour ↔ Prix TOTAL liés (jours = tranches de 24 h). Le TOTAL est la vérité (= ce que le client paie).
  const setPerDay = (x: string) => {
    const n = parseFloat(x);
    setV(f => ({ ...f, client_price_per_day: x, total: !isNaN(n) ? String(Math.round(n * days)) : f.total }));
  };
  const setTotal = (x: string) => {
    const n = parseFloat(x);
    setV(f => ({ ...f, total: x, client_price_per_day: !isNaN(n) && days > 0 ? String(Math.round((n / days) * 100) / 100) : f.client_price_per_day }));
  };
  const setDate = (which: 'start_date' | 'end_date', x: string) => {
    setV(f => {
      const sd = which === 'start_date' ? x : f.start_date;
      const ed = which === 'end_date'   ? x : f.end_date;
      const d  = nbDays(sd, ed); const cppd = parseFloat(f.client_price_per_day);
      // garde le prix/jour stable → recalcule le total selon les nouveaux jours
      return { ...f, start_date: sd, end_date: ed, total: !isNaN(cppd) ? String(Math.round(cppd * d)) : f.total };
    });
  };
  const setPayment = (x: string) => {
    setV(f => ({ ...f, payment_status: x, paid_amount: x === 'PAID' ? (f.total || f.paid_amount) : f.paid_amount }));
  };
  // Choix voiture → remplit prix client/jour + total + proprio + devise depuis le catalogue (modifiables).
  // Prix proprio = owner_price_per_day si défini, sinon houari_base_price (prix catalogue Houari).
  const pickCar = (carId: string) => {
    const car = cars.find(x => x.id === carId);
    const ownerCat = car?.owner_price_per_day ?? car?.houari_base_price ?? null;
    const base = car?.base_price ?? null;
    setV(f => ({
      ...f, car_id: carId,
      client_price_per_day: base != null ? String(base) : f.client_price_per_day,
      total:                base != null ? String(Math.round(base * days)) : f.total,
      owner_price_per_day:  ownerCat != null ? String(ownerCat) : f.owner_price_per_day,
      currency: car?.currency === 'DZD' ? 'DZD' : f.currency,
    }));
  };
  const submit = () => {
    let client = fixedClient;
    if (!client) {
      const c = clients?.find(x => `${x.name}|${x.phone ?? ''}` === clientKey);
      if (!c) return;
      client = { name: c.name, phone: c.phone ?? null };
    }
    onCreate(client, v);
  };

  return (
    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8, padding: '10px', background: C.bg, borderRadius: 12, border: `1px solid color-mix(in srgb, ${C.accent} 33%, transparent)` }}>
      <div style={{ fontSize: 12.5, fontWeight: 620, color: C.accent }}>Nouvelle réservation{fixedClient ? ` — ${fixedClient.name}` : ''}</div>
      {!fixedClient && (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 12, color: C.muted }}>Client</span>
          <select value={clientKey} onChange={e => setClientKey(e.target.value)}
            style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 10px', color: C.text, fontSize: 16, fontFamily: C.font, outline: 'none', width: '100%', minHeight: 44 }}>
            <option value="">— choisir un client —</option>
            {(clients ?? []).map(cl => <option key={`${cl.name}|${cl.phone ?? ''}`} value={`${cl.name}|${cl.phone ?? ''}`}>{cl.name}{cl.phone ? ` · ${cl.phone}` : ''}</option>)}
          </select>
        </label>
      )}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontSize: 12, color: C.muted }}>Voiture</span>
        <select value={v.car_id} onChange={e => pickCar(e.target.value)}
          style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 10px', color: C.text, fontSize: 16, fontFamily: C.font, outline: 'none', width: '100%', minHeight: 44 }}>
          <option value="">— choisir une voiture —</option>
          {cars.map(car => <option key={car.id} value={car.id}>{car.name}{car.available ? '' : ' (occupée)'}</option>)}
        </select>
      </label>
      <div style={{ display: 'flex', gap: 8 }}>
        <EditField label="Début" value={v.start_date} onChange={x => setDate('start_date', x)} type="date" />
        <EditField label="Fin" value={v.end_date} onChange={x => setDate('end_date', x)} type="date" />
      </div>
      <div style={{ fontSize: 12.5, color: C.muted }}>{days} jours (inclus)</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <EditField label={`Prix client/j (${cur})`} value={v.client_price_per_day} onChange={setPerDay} type="number" />
        <EditField label={`Prix TOTAL (${cur})`} value={v.total} onChange={setTotal} type="number" />
      </div>
      <div style={{ fontSize: 12, color: C.muted }}>↳ Modifie l'un ou l'autre — le total = ce que le client paie réellement.</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <EditField label={`Prix proprio/j (${cur})`} value={v.owner_price_per_day} onChange={x => setV(f => ({ ...f, owner_price_per_day: x }))} type="number" />
        <EditField label={`Payé (${cur})`} value={v.paid_amount} onChange={x => setV(f => ({ ...f, paid_amount: x }))} type="number" />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <EditSelect label="Devise" value={v.currency} onChange={x => setV(f => ({ ...f, currency: x }))} options={['EUR', 'DZD']} />
        <EditSelect label="Statut" value={v.status} onChange={x => setV(f => ({ ...f, status: x }))} options={['CONFIRMED', 'PENDING']} />
      </div>
      <EditSelect label="Paiement" value={v.payment_status} onChange={setPayment} options={['UNPAID', 'PARTIAL', 'PAID']} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button disabled={saving} onClick={submit} style={miniBtn(C.accent)}>{saving ? '…' : '✓ Créer la réservation'}</button>
        <button onClick={onCancel} style={miniBtn(C.muted)}>Annuler</button>
      </div>
    </div>
  );
}

function EditField({ label, value, onChange, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
      <span style={{ fontSize: 12, color: C.muted }}>{label}</span>
      <input aria-label={placeholder} type={type} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}
        style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 10px', color: C.text, fontSize: 16, fontFamily: C.font, outline: 'none', width: '100%', minWidth: 0, boxSizing: 'border-box', minHeight: 44 }} />
    </label>
  );
}

function EditSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
      <span style={{ fontSize: 12, color: C.muted }}>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)}
        style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 10px', color: C.text, fontSize: 16, fontFamily: C.font, outline: 'none', width: '100%', minHeight: 44 }}>
        {options.map(o => <option key={o} value={o}>{FR[o] ?? o}</option>)}
      </select>
    </label>
  );
}

function Row({ label, val, col }: { label: string; val: string; col?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 7 }}>
      <span style={{ fontSize: 12.5, color: C.muted, flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 12.5, color: col ?? C.text, fontWeight: 600, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{val}</span>
    </div>
  );
}
function Empty({ t }: { t: string }) {
  return <div style={{ textAlign: 'center', padding: 36, color: C.muted, fontSize: 13 }}>{t}</div>;
}
