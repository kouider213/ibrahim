import { AssocBtn } from '../AssocShare.tsx';
import { errMsg } from '../../services/errors.ts';
import { useState, useEffect, useCallback } from 'react';
import { apiFetch, getSimActor } from '../../services/api.ts';
import { SearchPill, SkeletonCards } from '../ui/Premium.tsx';
import { T, Screen, PageHeader, HeadBtn, Chips, Segmented, Card, Badge, Avatar, Btn, btnStyle, Empty, Sheet, Field, inputStyle } from '../ui/Kit.tsx';
import { Ico, Icon } from '../ui/Icon.tsx';
import { More, StatStrip } from '../ui/Pro.tsx';
import { askOk } from '../ui/Dialog.tsx';
import PageInsights, { DemandeSheet } from '../PageInsights.tsx';
import { GainSheet, type GainCat, type GainRef } from './GainSheet.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

interface Demande {
  id: string;
  source: 'lead' | 'dossier' | 'import' | 'booking' | 'whatsapp' | 'tiktok';
  ref?: string;
  title: string;
  client_name?: string;
  client_phone?: string;
  client_email?: string;
  status?: string;
  lang?: string;
  created_at?: string;
  meta?: string;
  admin_path: string;
  kind?: string;
  wait?: 'nouveau' | 'reecrit' | 'promis' | null;   // 31/12 : qui attend vraiment (calculé par le serveur)
  facts?: { dates?: string; age?: number; never?: boolean };
  fields?: { text?: string; chat?: string; first_at?: string; video?: string };
}
interface Counts { total: number; lead: number; dossier: number; import: number; booking: number; whatsapp?: number; }

// Parcours d'étapes — codes identiques au site (lib/importStatus.js + lib/dossierStatus.js)
type Stage = { key: string; fr: string };
const IMPORT_FLOW: Stage[] = [
  { key: 'REQUESTED', fr: 'Demande reçue' }, { key: 'SEARCHING', fr: 'Recherche en cours' },
  { key: 'FOUND', fr: 'Véhicule trouvé' }, { key: 'PURCHASED', fr: 'Acheté' },
  { key: 'SHIPPING', fr: 'En transport' }, { key: 'CUSTOMS', fr: 'Dédouanement' },
  { key: 'READY', fr: 'Prêt à récupérer' }, { key: 'DELIVERED', fr: 'Livré' },
];
const DOSSIER_FLOWS: Record<string, Stage[]> = {
  voiture: [
    { key: 'REQUESTED', fr: 'Demande reçue' }, { key: 'RESERVED', fr: 'Véhicule réservé' },
    { key: 'DOCUMENTS', fr: 'Dossier & documents' }, { key: 'PAYMENT', fr: 'Paiement' },
    { key: 'READY', fr: 'Prêt à récupérer' }, { key: 'DELIVERED', fr: 'Livré' },
  ],
  immo: [
    { key: 'REQUESTED', fr: 'Demande reçue' }, { key: 'VISIT', fr: 'Visite programmée' },
    { key: 'REVIEW', fr: 'Dossier en cours' }, { key: 'CONTRACT', fr: 'Contrat' },
    { key: 'FINALIZED', fr: 'Finalisé' },
  ],
  pack: [
    { key: 'REQUESTED', fr: 'Demande reçue' }, { key: 'CONFIRMED', fr: 'Pack confirmé' },
    { key: 'DEPOSIT', fr: 'Acompte versé' }, { key: 'PREPARED', fr: 'Séjour préparé' },
    { key: 'ONGOING', fr: 'Séjour en cours' }, { key: 'COMPLETED', fr: 'Terminé' },
  ],
};
// 16/11 : les leads « perdu »/« conclu » et dossiers terminés étaient comptés « en cours » → rangés à part.
const CLOSED = new Set(['perdu', 'conclu', 'sans suite', 'lost', 'won', 'refuse', 'refusé', 'CANCELLED', 'DELIVERED', 'FINALIZED', 'COMPLETED', 'REJECTED', 'DECLINED']);
const isClosed = (d: Demande) => !!d.status && CLOSED.has(d.status);
const ageDays = (d: Demande) => d.created_at ? Math.floor((Date.now() - Date.parse(d.created_at)) / 86_400_000) : 0;
// 30/12 : « rends la page plus pro » → ce qui attend une réponse d'abord, le plus vieux en tête ; le reste est du suivi.
const isTodo = (d: Demande) => !isClosed(d) && (!!d.wait || !d.status || /^(new|nouveau|pending|requested)$/i.test(d.status));
const flat = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const isStale = (d: Demande) => !isClosed(d) && ageDays(d) >= 2;
/** Numéro international pour wa.me (même règle que le serveur) : 00… → …, 04… belge, 05/06/07 Oran. */
function intlPhone(raw?: string): string | null {
  let p = String(raw ?? '').replace(/\D/g, '');
  if (!p) return null;
  if (p.startsWith('00')) p = p.slice(2);
  else if (/^04\d{8}$/.test(p)) p = '32' + p.slice(1);
  else if (/^0[567]\d{8}$/.test(p)) p = '213' + p.slice(1);
  else if (p.startsWith('0')) return null;
  return p.length >= 9 ? p : null;
}
const flowFor = (d: Demande): Stage[] =>
  d.source === 'import' ? IMPORT_FLOW : DOSSIER_FLOWS[d.kind || 'voiture'] || DOSSIER_FLOWS.voiture;
const stageLabel = (d: Demande, key?: string): string =>
  flowFor(d).find(s => s.key === key)?.fr || key || '—';
const nextStage = (d: Demande): Stage | null => {
  const flow = flowFor(d);
  const i = flow.findIndex(s => s.key === d.status);
  if (i < 0) return flow[0];                    // statut inconnu → 1ère étape
  return i < flow.length - 1 ? flow[i + 1] : null; // déjà à la dernière → rien
};

const SRC: Record<Demande['source'], { label: string; color: string; icon: string }> = {
  lead:    { label: 'Site',        color: '#b86e00', icon: '🔔' },
  dossier: { label: 'Dossier',     color: '#2f5bff', icon: '📁' },
  import:  { label: 'Importation', color: '#2f5bff', icon: '🛳️' },
  booking: { label: 'Réservation', color: '#0a9a5e', icon: '🚗' },
  whatsapp: { label: 'WhatsApp', color: '#1fa855', icon: '💬' },
  tiktok:   { label: 'TikTok',   color: '#e8265e', icon: '🎵' },
};
const LANG_FLAG: Record<string, string> = { fr: '🇫🇷', ar: '🇩🇿', en: '🇬🇧' };
const SITE = 'https://fikconciergerie.com';

const postJson = <T,>(path: string, body: unknown): Promise<T> => apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) });
const rawId = (id: string) => id.replace(/^(booking|dossier|import|lead|whatsapp|tiktok)-/, '');

export default function DemandesScreen() {
  const [demandes, setDemandes] = useState<Demande[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | Demande['source']>('all');
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  // 26/11 : réponse TikTok envoyée depuis l'app (comme WhatsApp)
  const [ttReply, setTtReply] = useState<{ d: Demande; draft: string; last: string; loading: boolean } | null>(null);
  const openTtReply = async (d: Demande) => {
    setTtReply({ d, draft: '', last: '', loading: true });
    if (d.source === 'whatsapp') {   // 18/12 : répondre avec le WhatsApp de FIK, sans quitter l'app
      try { const r = await postJson<{ draft: string; last: string }>('/api/demandes/wa-draft', { chat: d.client_name }); setTtReply({ d, draft: r.draft, last: (d.fields?.text || r.last).split('\n').pop() || '', loading: false }); }
      catch (e) { setTtReply(null); showToast(errMsg(e)); }
      return;
    }
    try {
      const r = await postJson<{ draft: string; last: string; missing?: boolean }>('/api/demandes/tt-draft', { chat: d.client_name, text: d.fields?.text || '' });
      setTtReply({ d, draft: r.draft, last: r.last, loading: false });
    } catch (e) { setTtReply(null); showToast(errMsg(e)); }
  };
  const sendTtReply = async () => {
    if (!ttReply?.draft.trim()) return;
    setBusy('tt');
    try {
      const wa = ttReply.d.source === 'whatsapp';
      await postJson(wa ? '/api/demandes/wa-reply' : '/api/demandes/tt-reply', { chat: ttReply.d.client_name, text: ttReply.draft });
      showToast(wa ? 'Envoyé sur WhatsApp ✅' : 'Envoyé sur TikTok ✅'); setTtReply(null); await load();
    } catch (e) { showToast(errMsg(e, 'Pas envoyé')); }
    finally { setBusy(''); }
  };
  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  // Formulaire de création (dossier / import)
  const [showNew, setShowNew] = useState(false);
  const [info, setInfo] = useState<Demande | null>(null), boss = getSimActor() === 'kouider';
  // 31/12 : trois rubriques claires au lieu d'un bouton caché ; « Jamais répondu » retrouve les clients oubliés dans les archives
  const [view, setView] = useState<'todo' | 'suivi' | 'closed'>('todo'), [never, setNever] = useState(false), [more, setMore] = useState(20);
  const showClosed = view === 'closed';
  const [seen, setSeen] = useState<{ wa?: string | null; tt?: string | null }>({});
  const emptyForm = { type: 'dossier', kind: 'voiture', client_name: '', client_phone: '', client_email: '', subject: '', vehicle: '', budget: '', currency: 'DZD', lang: 'fr' };
  const [form, setForm] = useState(emptyForm);
  const setF = (k: keyof typeof emptyForm, v: string) => setForm(f => ({ ...f, [k]: v }));

  const submitNew = async () => {
    if (!form.client_name && !form.client_phone) { showToast('Nom ou téléphone requis'); return; }
    setBusy('new');
    try {
      const payload: Record<string, unknown> = {
        type: form.type, client_name: form.client_name, client_phone: form.client_phone,
        client_email: form.client_email, budget: form.budget, currency: form.currency, lang: form.lang,
      };
      if (form.type === 'dossier') { payload.kind = form.kind; payload.subject = form.subject; }
      else { const [vb, ...vm] = form.vehicle.trim().split(' '); payload.vehicle_brand = vb || null; payload.vehicle_model = vm.join(' ') || null; payload.country_origin = form.subject || null; }
      const out = await postJson<{ ref?: string }>('/api/demandes/create', payload);
      showToast(`Créé ✅ ${out.ref || ''}`);
      setShowNew(false); setForm(emptyForm);
      await load();
    } catch (e) { showToast(errMsg(e, 'Erreur création')); }
    finally { setBusy(''); }
  };

  const load = useCallback(async () => {
    try {
      if (!isQuiet()) setLoading(true);
      const data = await apiFetch<{ demandes: Demande[]; counts: Counts; seen?: { wa?: string | null; tt?: string | null } }>('/api/demandes');
      setDemandes(data.demandes || []); setSeen(data.seen ?? {});
      setError('');
    } catch (e) {
      setError(errMsg(e));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const open = demandes.filter(d => !isClosed(d));
  const closedN = demandes.length - open.length;
  const nNever = demandes.filter(d => isClosed(d) && d.facts?.never).length;
  const pool = showClosed ? demandes.filter(d => isClosed(d) && (!never || d.facts?.never)) : open.filter(d => isTodo(d) === (view === 'todo'));
  const [find, setFind] = useState('');
  const q = flat(find.trim()), qn = find.replace(/\D/g, ''), when = (d: Demande) => Date.parse(d.created_at ?? '') || 0;
  const list = (filter === 'all' ? pool : pool.filter(d => d.source === filter)).filter(d => !q || flat(`${d.client_name ?? ''} ${d.title} ${d.ref ?? ''} ${d.meta ?? ''} ${d.fields?.text ?? ''}`).includes(q) || (qn.length >= 4 && (d.client_phone ?? '').replace(/\D/g, '').includes(qn)));
  // À traiter : celui qui attend depuis le plus longtemps d'abord ; ailleurs, le plus récent d'abord
  const shown = [...list].sort((a, b) => view === 'todo' ? when(a) - when(b) : when(b) - when(a));
  const nTodo = open.filter(isTodo).length, nStale = open.filter(d => isTodo(d) && isStale(d)).length, week = demandes.filter(d => Date.now() - when(d) < 7 * 86_400_000).length;
  const month = (d: Demande) => { const t = new Date(d.created_at ?? 0).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); return t[0]!.toUpperCase() + t.slice(1); };
  const cnt = (src?: Demande['source']) => pool.filter(d => !src || d.source === src).length;

  const waRelance = (d: Demande) => {
    const phone = intlPhone(d.client_phone);
    if (!phone) { showToast('Numéro sans indicatif pays : corrige-le sur le site'); return; }
    // Demande arrivée par WhatsApp : on ouvre simplement la discussion (le client a déjà écrit)
    if (d.source === 'whatsapp' && !isStale(d)) { window.open(`https://wa.me/${phone}`, '_blank'); return; }
    const lg = d.lang === 'ar' ? 'ar' : d.lang === 'en' ? 'en' : 'fr';
    const obj = d.source === 'whatsapp' ? (lg === 'ar' ? 'كراء السيارة' : lg === 'en' ? 'your car rental' : 'votre location de voiture') : d.title;
    const name = (d.client_name || '').trim().split(/\s+/)[0] ?? '';
    // 16/11 : demande ouverte depuis plus de 48 h → vraie relance (le client est en Europe, il prépare sa venue à Oran)
    const late = isStale(d);
    const msg = late
      ? (lg === 'ar'
        ? `السلام عليكم ${name}، معك قويدر من FIK Conciergerie 👋 رجعتلك على طلبك : ${obj}. مازال يهمك ؟ قولي وقتاش راك هابط لوهران ونحضرلك كلش.`
        : lg === 'en'
        ? `Hello ${name}, Kouider from FIK Conciergerie 👋 Following up on your request: ${obj}. Are you still interested? Tell me when you're coming to Oran and I'll get everything ready.`
        : `Bonjour ${name}, c'est Kouider de FIK Conciergerie 👋 Je reviens vers vous pour votre demande : ${obj}. Est-ce toujours d'actualité ? Dites-moi quand vous descendez à Oran et je vous prépare tout.`)
      : (lg === 'ar'
        ? `مرحباً ${d.client_name || ''}، معك Fik Conciergerie 👋 بخصوص: ${obj}. كيف يمكننا مساعدتك؟`
        : lg === 'en'
        ? `Hello ${d.client_name || ''}, this is Fik Conciergerie 👋 Regarding: ${obj}. How can we help?`
        : `Bonjour ${d.client_name || ''}, c'est Fik Conciergerie 👋 Concernant : ${obj}. Comment pouvons-nous vous aider ?`);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  // 29/11 (Kouider : « vente de voiture et appartement connectés avec les demandes, les leads ») : une demande gagnée
  // (conclue / livrée / finalisée) ouvre « Tu as gagné combien ? » → MON ARGENT, lié à la demande. Réservations = FIK (déjà compté).
  const [gain, setGain] = useState<{ cat: GainCat; ref: GainRef } | null>(null);
  const act = async (d: Demande, status: string, okMsg: string) => {
    setBusy(d.id);
    try {
      await postJson('/api/demandes/update', { source: d.source, id: rawId(d.id), status });
      showToast(okMsg);
      if (d.source !== 'booking' && ['conclu', 'DELIVERED', 'FINALIZED', 'COMPLETED'].includes(status)) {
        const t = `${d.title} ${d.kind ?? ''} ${d.meta ?? ''}`;
        const cat: GainCat = d.kind === 'immo' || /appart|maison|villa|studio|logement|immo|chambre|s[ée]jour/i.test(t) ? 'appartement' : d.kind === 'voiture' || d.source === 'import' || /voiture|v[ée]hicule|achat|vente/i.test(t) ? 'vente-voiture' : 'autre';
        setGain({ cat, ref: { src: d.source, id: rawId(d.id), title: [d.client_name, d.title].filter(Boolean).join(' · ').slice(0, 70), kind: d.kind, closed: true } });
      }
      await load();
    } catch (e) { showToast(errMsg(e)); }
    finally { setBusy(''); }
  };

  // Suppression depuis l'app (confirmée par askOk avant)
  const del = async (d: Demande) => {
    setBusy(d.id);
    try {
      await postJson('/api/demandes/delete', { source: d.source, id: rawId(d.id) });
      showToast('Supprimé 🗑️');
      await load();
    } catch (e) { showToast(errMsg(e, 'Erreur suppression')); }
    finally { setBusy(''); }
  };

  const addPhoto = async (d: Demande, file: File) => {
    setBusy(d.id);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(new Error('lecture fichier'));
        r.readAsDataURL(file);
      });
      const out = await postJson<{ count: number }>('/api/demandes/photos', {
        source: d.source, id: rawId(d.id), base64, fileName: file.name, mimeType: file.type,
      });
      showToast(`Photo ajoutée 📷 (${out.count})`);
    } catch (e) { showToast(errMsg(e, 'Erreur photo')); }
    finally { setBusy(''); }
  };

  const fmt = (d?: string) => d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  const ago = (iso?: string) => {
    if (!iso) return '';
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 60 ? `il y a ${Math.max(1, m)} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : m < 2880 ? 'hier' : fmt(iso);
  };

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="Site, WhatsApp, TikTok" title="Demandes"
        subtitle={loading && !demandes.length ? 'Chargement…' : nTodo ? `${nTodo} client${nTodo > 1 ? 's' : ''} attend${nTodo > 1 ? 'ent' : ''} ta réponse` : 'Personne n’attend de réponse'}
        right={<div style={{ display: 'flex', gap: 8 }}>
          <HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} busy={loading} />
          <HeadBtn icon="＋" label="Nouveau" onClick={() => setShowNew(true)} />
        </div>} />
      <div style={{ padding: '0 16px 10px', display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 10 }}>
        <Segmented<'todo' | 'suivi' | 'closed'> value={view} onChange={v => { setView(v); setMore(20); }} items={[
          { id: 'todo', label: 'À traiter', count: nTodo }, { id: 'suivi', label: 'En suivi', count: open.length - nTodo }, { id: 'closed', label: 'Archives', count: closedN },
        ]} />
        <Chips<'all' | Demande['source']> value={filter} onChange={setFilter} items={[
          { id: 'all', label: 'Tout', count: cnt() },
          ...(Object.keys(SRC) as Demande['source'][]).filter(k => k === filter || cnt(k) > 0).map(k => ({ id: k, label: `${SRC[k].icon} ${SRC[k].label}`, count: cnt(k) })),
        ]} />
      </div>
    </>}>
      {loading && !demandes.length && <SkeletonCards count={4} height={150} />}
      {error && !loading && <Empty icon="📡" title="Impossible de charger" text={error} action={<Btn onClick={() => void load()}>Réessayer</Btn>} />}
      {!loading && !error && shown.length === 0 && <Empty icon={view === 'todo' && !find ? '✅' : '📭'} title={find ? 'Aucun résultat' : view === 'todo' ? 'Tout est répondu' : view === 'suivi' ? 'Rien en suivi' : 'Archives vides'}
        text={find ? 'Essaie un autre nom ou les derniers chiffres du numéro.' : view === 'todo' ? 'Une nouvelle demande arrive ici toute seule, dès que le client écrit.' : view === 'suivi' ? 'Les clients à qui tu as répondu et qui réfléchissent sont ici.' : 'Les demandes conclues, perdues ou refusées sont ici.'} />}
      {!error && !loading && demandes.length > 0 && view === 'todo' && <StatStrip items={[{ label: 'À traiter', value: nTodo, color: nTodo ? T.warn : T.ok, sub: nTodo ? 'réponds d’abord' : 'tout est fait' }, { label: 'En retard', value: nStale, color: nStale ? T.bad : undefined, sub: nStale ? '2 jours et plus' : 'aucune' }, { label: 'Reçues', value: week, sub: 'en 7 jours' }]} />}
      {!error && view === 'todo' && <PageInsights page="demandes" />}
      {demandes.length > 5 && <div style={{ marginBottom: 12 }}><SearchPill value={find} onChange={setFind} placeholder="Nom, numéro, voiture…" /></div>}
      {showClosed && nNever > 0 && <div style={{ marginBottom: 12 }}><Chips<'all' | 'never'> value={never ? 'never' : 'all'} onChange={v => { setNever(v === 'never'); setMore(20); }} items={[{ id: 'all', label: 'Toutes' }, { id: 'never', label: 'Jamais répondu', count: nNever }]} /></div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {shown.slice(0, more).map((d, i) => {
          const group = showClosed && (i === 0 || month(shown[i - 1]!) !== month(d)) ? month(d) : '';
          const s = SRC[d.source] ?? SRC.lead;   // source inconnue (nouvelle) : la page ne tombe pas
          const flow = d.source === 'dossier' || d.source === 'import' ? flowFor(d) : null;
          const stepIdx = flow ? flow.findIndex(x => x.key === d.status) : -1;
          const next = flow && d.status !== 'CANCELLED' ? nextStage(d) : null;
          const isBusy = busy === d.id;
          return (
            <div key={d.id}>{group && <div style={{ fontSize: 16, fontWeight: 620, letterSpacing: '-0.02em', color: T.text, margin: i ? '14px 0 10px' : '4px 0 10px' }}>{group}</div>}
            <Card accent={s.color} pad={0}>
              <div style={{ padding: '14px 14px 12px 16px' }}>
                <div onClick={boss ? () => setInfo(d) : undefined} role={boss ? 'button' : undefined} tabIndex={boss ? 0 : undefined} aria-label={boss ? `Tout savoir sur ${d.client_name || 'ce client'}` : undefined} onKeyDown={boss ? e => { if (e.key === 'Enter') setInfo(d); } : undefined}
                  style={{ display: 'flex', alignItems: 'center', gap: 11, cursor: boss ? 'pointer' : undefined }}>
                  <Avatar {...(/^\+?[\d\s.()-]+$/.test(d.client_name || 'C') ? { icon: s.icon } : { name: d.client_name || 'Client' })} color={s.color} size={40} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <span style={{ fontSize: 15.5, fontWeight: 620, letterSpacing: '-0.015em', color: T.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.client_name || 'Client'}</span>
                      <span style={{ marginLeft: 'auto', flexShrink: 0, fontSize: 12.5, color: isTodo(d) && isStale(d) ? T.warn : T.muted, fontWeight: isTodo(d) && isStale(d) ? 600 : 400 }}>{isTodo(d) && isStale(d) ? `attend depuis ${ageDays(d)} j` : ago(d.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 13, color: T.muted, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[s.label, d.meta?.replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, '$3/$2/$1'), LANG_FLAG[d.lang ?? ''] ?? '', d.client_phone && d.client_phone.replace(/\D/g, '') !== (d.client_name ?? '').replace(/\D/g, '') ? d.client_phone : '', d.ref].filter(Boolean).join(' · ')}</div>
                  </div>
                  {boss && <span style={{ color: T.faint, display: 'flex' }}><Icon name="chevronRight" size={18} /></span>}
                </div>
                <div style={{ fontSize: 15, fontWeight: 500, color: T.text, lineHeight: 1.4, marginTop: 12, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>{d.title}</div>
                {(d.facts?.dates || d.facts?.age || d.facts?.never || (d.wait && d.wait !== 'nouveau')) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  {d.wait === 'reecrit' && <Badge color={T.warn}>Il t'a réécrit</Badge>}
                  {d.wait === 'promis' && <Badge color={T.warn}>Tu lui as promis une réponse</Badge>}
                  {d.facts?.dates && <Badge color={T.accent}>{`📅 ${d.facts.dates}`}</Badge>}
                  {!!d.facts?.age && <Badge color={T.muted}>{`${d.facts.age} ans`}</Badge>}
                  {d.facts?.never && isClosed(d) && <Badge color={T.bad}>Jamais répondu</Badge>}
                </div>}

                {(d.source === 'whatsapp' || d.source === 'tiktok') && d.fields?.text && d.fields.text.split('\n').some(l => l.trim() && l.trim() !== d.title.trim()) && (
                  <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: 'rgba(var(--dz-ink-rgb),0.04)', fontSize: 13.5, color: T.muted, lineHeight: 1.4, whiteSpace: 'pre-wrap', maxHeight: 140, overflow: 'auto' }}>{d.fields.text.split('\n').filter((l, i, a) => a.indexOf(l) === i).join('\n')}</div>
                )}

                {/* Parcours d'étapes (dossier / import) */}
                {flow && d.status !== 'CANCELLED' && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: 'flex', gap: 4, marginBottom: 7 }}>
                      {flow.map((st, i) => <div key={st.key} title={st.fr} style={{ flex: 1, height: 5, borderRadius: 3, background: i <= stepIdx ? s.color: 'rgba(var(--dz-ink-rgb),0.06)', boxShadow: i === stepIdx ? `0 0 8px ${s.color}` : 'none' }} />)}
                    </div>
                    <div style={{ fontSize: 13, color: T.muted }}>Étape {Math.max(1, stepIdx + 1)}/{flow.length} : <b style={{ color: s.color }}>{stageLabel(d, d.status)}</b></div>
                  </div>
                )}
                {d.status === 'CANCELLED' && <div style={{ marginTop: 10 }}><Badge color={T.bad}>Annulée</Badge></div>}
                {!flow && isClosed(d) && d.status !== 'CANCELLED' && !d.facts?.never && <div style={{ marginTop: 10 }}><Badge color={d.status === 'conclu' ? T.ok : d.status === 'perdu' ? T.bad : T.faint}>{({ new: 'Nouveau', nouveau: 'Nouveau', contacte: 'Contacté', contacté: 'Contacté', conclu: 'Conclu', perdu: 'Perdu', refusé: 'Refusé (âge)', 'sans suite': 'Sans suite', PENDING: 'En attente' } as Record<string, string>)[d.status ?? ''] ?? d.status}</Badge></div>}
              </div>

              {/* Actions */}
              <div style={{ padding: '0 14px 14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {d.source === 'booking' && d.status === 'PENDING' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Btn variant="primary" disabled={!!busy} onClick={() => void act(d, 'ACCEPTED', 'Réservation acceptée ✅')} style={{ flex: 1 }}><Ico e="✅" />Accepter</Btn>
                    <Btn variant="danger" disabled={!!busy} onClick={() => void act(d, 'REJECTED', 'Réservation refusée')} style={{ flex: 1 }}>Refuser</Btn>
                  </div>
                )}
                {flow && d.status !== 'CANCELLED' && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    {next
                      ? <Btn color={s.color} disabled={!!busy} onClick={() => void act(d, next.key, `Étape → ${next.fr} ✅`)} style={{ flex: 2 }}>{isBusy ? '⏳' : '→'} {next.fr}</Btn>
                      : <div style={{ flex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 620, color: T.ok }}>✓ Terminé</div>}
                    <label style={{ ...btnStyle('ghost'), flex: 1, cursor: busy ? 'wait' : 'pointer' }}>
                      <Ico e="📷" />Photo
                      <input type="file" accept="image/*" disabled={!!busy} style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) void addPhoto(d, f); e.currentTarget.value = ''; }} />
                    </label>
                  </div>
                )}
                {/* 26/12 : répondre d'abord ; tout le reste (conclure, perdu, montrer, supprimer) dans « … » */}
                <div style={{ display: 'flex', gap: 8 }}>
                  {(d.source === 'whatsapp' || (d.source === 'tiktok' && d.kind !== 'comment')) && !isClosed(d) && <Btn variant="primary" disabled={!!busy} onClick={() => void openTtReply(d)} style={{ flex: 1 }}>Répondre</Btn>}
                  {d.client_phone && !(d.source === 'whatsapp' && getSimActor() === 'karim') && <Btn variant="ghost" onClick={() => waRelance(d)} style={{ flex: 1 }}>{isStale(d) ? 'Relancer' : 'WhatsApp'}</Btn>}
                  {d.source === 'tiktok' && <a href={d.fields?.video ? `https://www.tiktok.com/@fik_conciergerie/video/${d.fields.video}` : 'https://www.tiktok.com/messages'} target="_blank" rel="noopener noreferrer" style={{ ...btnStyle('ghost'), flex: 1, textDecoration: 'none' }}>Ouvrir TikTok</a>}
                  <More title={d.client_name || d.title} disabled={!!busy} style={!d.client_phone && d.source !== 'whatsapp' && d.source !== 'tiktok' ? { marginLeft: 'auto' } : undefined} items={[
                    (d.source === 'lead' || d.source === 'whatsapp' || d.source === 'tiktok') && d.status !== 'conclu' && { icon: 'check', label: 'Conclu', sub: 'Le client a dit oui', onClick: () => void act(d, 'conclu', 'Demande marquée conclue ✅') },
                    (d.source === 'whatsapp' || d.source === 'tiktok') && !isClosed(d) && { icon: 'x', label: 'Perdu', sub: 'Il ne donne pas suite', onClick: () => void act(d, 'perdu', 'Demande marquée perdue') },
                    !!d.admin_path && { icon: 'globe', label: 'Ouvrir sur le site', onClick: () => window.open(`${SITE}${d.admin_path}`, '_blank', 'noopener') },
                    !!flow && d.status !== 'CANCELLED' && { icon: 'ban', label: 'Annuler la demande', danger: true, onClick: () => void act(d, 'CANCELLED', 'Demande annulée') },
                    { icon: 'trash', label: 'Supprimer', danger: true, onClick: () => void askOk(`Supprimer la demande de ${d.client_name || 'ce client'} ?`).then(ok => { if (ok) void del(d); }) },
                  ]}><AssocBtn kind="demande" id={d.id} wide /></More>
                </div>
              </div>
            </Card></div>
          );
        })}
      </div>
      {shown.length > more && <div style={{ marginTop: 12 }}><Btn variant="ghost" onClick={() => setMore(n => n + 30)} style={{ width: '100%' }}>{`Voir plus (${shown.length - more})`}</Btn></div>}
      {(seen.wa || seen.tt) && <div style={{ textAlign: 'center', fontSize: 12.5, color: T.muted, margin: '16px 0 4px', lineHeight: 1.5 }}>{[seen.wa && `WhatsApp vérifié ${ago(seen.wa)}, archives comprises`, seen.tt && `TikTok ${ago(seen.tt)}`].filter(Boolean).join(' · ')}</div>}

      {ttReply && (
        <Sheet title={`Répondre à ${ttReply.d.client_name || 'client'}`} subtitle={ttReply.d.source === 'whatsapp' ? 'Envoyé avec le WhatsApp de FIK' : 'Message privé TikTok — envoyé par le PC cloud'} onClose={() => setTtReply(null)}
          footer={<>
            <Btn variant="ghost" onClick={() => setTtReply(null)} style={{ flex: 1 }}>Annuler</Btn>
            <Btn color={ttReply.d.source === 'whatsapp' ? '#25D366' : '#e8265e'} disabled={ttReply.loading || !ttReply.draft.trim() || busy === 'tt'} onClick={() => void sendTtReply()} style={{ flex: 2 }}>{busy === 'tt' ? '⏳ Envoi…' : ttReply.d.source === 'whatsapp' ? 'Envoyer sur WhatsApp' : '🎵 Envoyer sur TikTok'}</Btn>
          </>}>
          {ttReply.loading ? <div style={{ padding: 16, color: T.muted }}>{ttReply.d.source === 'whatsapp' ? 'Je regarde la discussion…' : 'Je lis la discussion sur TikTok…'}</div> : <>
            {ttReply.last && <div style={{ fontSize: 13.5, color: T.muted, marginBottom: 10 }}>Dernier message : « {ttReply.last} »</div>}
            <textarea aria-label="Ta réponse…" value={ttReply.draft} onChange={e => setTtReply(r => r && { ...r, draft: e.target.value })} rows={6}
              placeholder="Ta réponse…" style={{ ...inputStyle, width: '100%', resize: 'vertical', fontSize: 15, lineHeight: 1.4 }} />
          </>}
        </Sheet>
      )}

      {info && <DemandeSheet id={info.id} name={info.client_name || ''} phone={info.client_phone} title={info.title} onClose={() => setInfo(null)} />}
      {gain && <GainSheet cat={gain.cat} ref0={gain.ref} onClose={() => setGain(null)} onSaved={m => { setGain(null); showToast(`💰 ${m}`); }} />}
      {showNew && (
        <Sheet title="Nouvelle demande" subtitle="Dossier d'achat, immo, pack ou importation" onClose={() => setShowNew(false)}
          footer={<>
            <Btn variant="ghost" onClick={() => setShowNew(false)} style={{ flex: 1 }}>Annuler</Btn>
            <Btn variant="primary" disabled={busy === 'new'} onClick={() => void submitNew()} style={{ flex: 2 }}>{busy === 'new' ? 'Création…' : 'Créer la demande'}</Btn>
          </>}>
          <div style={{ marginBottom: 12 }}>
            <Segmented<'dossier' | 'import'> value={form.type as 'dossier' | 'import'} onChange={v => setF('type', v)}
              items={[{ id: 'dossier', label: '📁 Dossier' }, { id: 'import', label: '🛳️ Import' }]} />
          </div>
          {form.type === 'dossier' && (
            <div style={{ marginBottom: 14 }}>
              <Chips<string> value={form.kind} onChange={v => setF('kind', v)}
                items={[{ id: 'voiture', label: '🚗 Achat voiture' }, { id: 'immo', label: '🏠 Immo' }, { id: 'pack', label: '🎫 Pack séjour' }]} />
            </div>
          )}
          <Field label="Nom du client"><input value={form.client_name} onChange={e => setF('client_name', e.target.value)} placeholder="Ex. Samir Benali" style={inputStyle} /></Field>
          <Field label="Téléphone (WhatsApp)"><input value={form.client_phone} onChange={e => setF('client_phone', e.target.value)} placeholder="+213 …" inputMode="tel" style={inputStyle} /></Field>
          <Field label="Email (optionnel)"><input value={form.client_email} onChange={e => setF('client_email', e.target.value)} placeholder="client@mail.com" inputMode="email" style={inputStyle} /></Field>
          {form.type === 'dossier'
            ? <Field label="Objet"><input value={form.subject} onChange={e => setF('subject', e.target.value)} placeholder="Ex. Clio 2020, appart 3 pièces…" style={inputStyle} /></Field>
            : <>
                <Field label="Véhicule"><input value={form.vehicle} onChange={e => setF('vehicle', e.target.value)} placeholder="Marque modèle année" style={inputStyle} /></Field>
                <Field label="Pays d'origine"><input value={form.subject} onChange={e => setF('subject', e.target.value)} placeholder="Ex. France" style={inputStyle} /></Field>
              </>}
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 2 }}><Field label="Budget"><input value={form.budget} onChange={e => setF('budget', e.target.value)} placeholder="0" inputMode="numeric" style={inputStyle} /></Field></div>
            <div style={{ flex: 1 }}><Field label="Devise">
              <select value={form.currency} onChange={e => setF('currency', e.target.value)} style={inputStyle}>
                <option value="DZD">DZD</option><option value="EUR">EUR</option><option value="USD">USD</option>
              </select>
            </Field></div>
          </div>
          <Field label="Langue du client">
            <Segmented<string> value={form.lang} onChange={v => setF('lang', v)}
              items={[{ id: 'fr', label: 'Français' }, { id: 'ar', label: 'Arabe' }, { id: 'en', label: 'Anglais' }]} />
          </Field>
        </Sheet>
      )}
    </Screen>
  );
}
