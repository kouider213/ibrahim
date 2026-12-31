import { askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, money, CountUp, HeadBtn, Segmented, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item, IconTile, QuickActions, Sparkline, Bars, Meter, Ring, StatStrip, Delta, Tabs, Pill, LinkBtn } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { DepartCard } from './DepartPlan.tsx';
import { ProdTag, type StockOv } from './StockScreen.tsx';
import { GainSheet } from './GainSheet.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// MON ARGENT (27/11) : tout l'argent de Kouider hors salaire — snus (à la pièce), appartement (prix client − propriétaire),
// vente de voiture, autre / heures sup + bénéfice FIK automatique. Soldes, graphiques, départ pour Oran, 20 repères, conseiller.
// PRIVÉ : données sur le serveur (/api/mon-argent, compte Kouider seulement) — aucun chiffre dans ce code (dépôt public).
// Même journal que Telegram : « snus 150 » écrit à Dzaryx apparaît ici, et l'inverse.

interface Part { id: string; amount: number }
interface Src { id: string; label: string; amount: number }
export interface MonArgent {
  prix?: Prix;
  balances: { compte: number; cash: number; aRecuperer?: number; total: number; compteAt: string | null; cashAt: string | null };
  today: { total: number; bySource: Src[]; day?: DayMoney }; week: { total: number };
  month: { total: number; prev: number; pace: number; bySource: Src[]; depenses: number }; year: { total: number; bySource: Src[] };
  snus: { today: number; todayEur: number; week: number; month: number; monthEur: number; avgUnit: number | null; costPiece: number | null; marginPiece: number | null; discount: number; perDay: number; counted?: number };
  depart: { moveAt: string | null; label: string | null; upfront: number; pct: number | null } | null;
  insights: Array<{ icon: string; title: string; text: string; tone: 'ok' | 'warn' | 'info' }>;
  bestDays: Array<{ d: string; amount: number; day: string }>;
  weekdays: Array<{ name: string; avg: number; n: number }>;
  last30: Array<{ d: string; amount: number; parts: Part[] }>;
  months6: Array<{ ym: string; label: string; amount: number; parts: Part[] }>;
  recent: Array<{ key: string; at: number; time?: string | null; d: string; cat: string; label: string; amount: number; qty: number | null; unit: number | null; via: 'app' | 'telegram' }>;
  sources: Array<{ id: string; label: string; icon: string }>;
  tarifs: Array<{ id: string; label: string; hint: string }>;
  extras: null | {
    settings: { dayPieces?: number; monthEur?: number }; stock: { pieces: number; since: string } | null;
    yesterday: { total: number; pieces: number }; dayGoal: { target: number; done: number } | null;
    monthGoal: { target: number; done: number; perDayLeft: number } | null;
    expenses: { total: number; byCat: Array<{ id: string; label: string; icon: string; amount: number }>; saveRate: number | null };
    realCurve: Array<{ ym: string; v: number }>; balancesAge: number; rate: number | null; depCats: Array<{ id: string; label: string; icon: string }>;
  };
  // 06/12 : argent qui entre (salaire, heures sup, virement mensuel) + virements automatiques
  incomes?: { recurrents: Array<{ id: string; label: string; amount: number; to: 'compte' | 'cash'; day: number }>; entrees: Array<{ at: number; d: string; amount: number; label: string; to: 'compte' | 'cash'; auto: boolean }> };
}
// 06/12 Kouider : « je vois pas un truc pour ajouter de l'argent sur mon compte (heures sup, virement de chaque mois) »
const INCOME_TYPES = [
  { id: 'Salaire', icon: 'card' }, { id: 'Heures sup', icon: 'clock' }, { id: 'Virement mensuel', icon: 'repeat' }, { id: 'Remboursement', icon: 'undo' }, { id: 'Autre', icon: 'plus' },
] as const;
export const SRC_COL: Record<string, string> = { prise: '#ef4444', fik: '#3d6bff', snus: '#12b76a', appartement: '#f97316', 'vente-voiture': '#8b5cf6', service: '#0d9488', autre: '#f59e0b', cash: '#64748b' };
// 27/11 soir : l'argent DU JOUR = ventes − ce qu'il a pris dessus, chaque ligne avec son heure
type DayMoney = { date: string; ventes: number; pris: number; net: number; last: string | null; readAt: string | null;
  lines: Array<{ key: string; at: number; time: string | null; kind: 'vente' | 'prise' | 'correction'; label: string; amount: number }> };
const SRC_NAME: Record<string, string> = { fik: 'FIK', snus: 'Snus', appartement: 'Appart', 'vente-voiture': 'Voiture', service: 'Services', autre: 'Autre', cash: 'Cash' };
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
// 30/12 : les prix viennent du serveur (réglables), jamais écrits dans l'app
export type Prix = { normal: number; low: number; lotQty: number };
export const PRIX0: Prix = { normal: 6, low: 5, lotQty: 10 };
export const snusPrice = (qty: number, tarif: string, p: Prix = PRIX0) => { const unit = tarif === 'cinq' || (tarif === 'lot' && qty >= p.lotQty) ? p.low : p.normal; return { unit, amount: qty * unit }; };
export const addSnus = (qty: number, tarif: string, pid?: string) => apiFetch<{ message: string; overview: MonArgent }>('/api/mon-argent/add', { method: 'POST', body: JSON.stringify({ cat: 'snus', qty, tarif, ...(pid ? { pid } : {}) }) });

const heroChip = { fontSize: 12, fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.12)', padding: '6px 11px', borderRadius: 99, cursor: 'pointer', fontFamily: T.font } as const;
const iconBtn = { width: 30, height: 30, borderRadius: 9, border: 'none', background: 'rgba(var(--dz-ink-rgb),0.06)', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 } as const;
const stepBtn = { width: 50, height: 50, flexShrink: 0, borderRadius: 14, border: '1px solid var(--dz-line-strong)', background: 'var(--dz-card)', color: T.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } as const;
const subLabel = { fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 8 } as const;
const SRC_ICON: Record<string, string> = { snus: 'layers', fik: 'car', appartement: 'home', 'vente-voiture': 'car', autre: 'clock', prise: 'minus', cash: 'coins' };
/** Icônes au trait des catégories de dépenses (ids du serveur, DEP_CATS) — repli : l'emoji du serveur. */
export const DEP_ICON: Record<string, string> = { nourriture: 'utensils', courses: 'receipt', essence: 'car', ibrahim: 'smile', hayati: 'heart', maison: 'home', voiture: 'car', sante: 'stethoscope', sport: 'dumbbell', voyage: 'plane', cadeau: 'gift', factures: 'file', loisirs: 'sparkles', autre: 'tag' };

// 30/11 Kouider : « quand je prends du cash » → raccourcis (mêmes ids que DEP_CATS côté serveur)
export const CASH_SHORTCUTS = [
  { id: 'nourriture', label: 'Nourriture', icon: '🍔' }, { id: 'courses', label: 'Courses', icon: '🛒' }, { id: 'essence', label: 'Essence', icon: '⛽' },
  { id: 'ibrahim', label: 'Ibrahim', icon: '👦' }, { id: 'hayati', label: 'Hayati', icon: '❤️' },
] as const;

export default function MonArgentScreen() {
  const [o, setO] = useState<MonArgent | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [qty, setQty] = useState(0);
  const [tarif, setTarif] = useState('normal');
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'' | 'appartement' | 'vente-voiture' | 'autre' | 'soldes' | 'conseil' | 'objectifs' | 'arrivage' | 'stock' | 'depense' | 'depot' | 'retrait' | 'entree' | 'prise' | 'jour' | 'prix'>('');
  const [f, setF] = useState({ amount: '', client: '', owner: '', label: '', compte: '', cash: '', q: '' });
  const [answer, setAnswer] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [histN, setHistN] = useState(20);
  const [hide, setHide] = useState(() => localStorage.getItem('dz:argent:hide') === '1');   // mode discret (montants masqués)
  const [da, setDa] = useState(() => localStorage.getItem('dz:argent:da') === '1');         // montants en dinars (taux square)
  const [filter, setFilter] = useState('');
  const [dayN, setDayN] = useState(6);
  const [g, setG] = useState({ dayPieces: '', monthEur: '', pieces: '', cost: '', amount: '', cat: 'courses', cash: true, why: '' });
  const [inc, setInc] = useState({ to: 'compte' as 'compte' | 'cash', type: 'Salaire', note: '', monthly: false, day: '' });
  // 06/12 : modifier / supprimer un ajout (erreur compte ↔ cash, mauvais montant)
  const [ed, setEd] = useState<null | { at: number; amount: string; to: 'compte' | 'cash'; label: string }>(null);
  const openIncome = () => { setG(v => ({ ...v, amount: '' })); setInc({ to: 'compte', type: 'Salaire', note: '', monthly: false, day: String(new Date().getDate()) }); setSheet('entree'); };
  const setGG = (k: keyof typeof g, v: string | boolean) => setG(x => ({ ...x, [k]: v }));
  const rate = o?.extras?.rate ?? null;
  const fm = (n: number) => (hide ? '•••• €' : da && rate ? `${Math.round(n * rate).toLocaleString('fr-FR')} DA` : money(n));
  const toggle = (k: 'hide' | 'da') => { if (k === 'hide') { localStorage.setItem('dz:argent:hide', hide ? '0' : '1'); setHide(!hide); } else { localStorage.setItem('dz:argent:da', da ? '0' : '1'); setDa(!da); } };
  const x = o?.extras ?? null;
  // 27/11 : modèle vendu (catalogue privé) — gardé sur le téléphone
  const [stock, setStock] = useState<StockOv | null>(null);
  const [pid, setPid] = useState(() => localStorage.getItem('dz:argent:pid') ?? '');
  useEffect(() => { apiFetch<StockOv>('/api/mon-argent/stock').then(setStock).catch(() => setStock(null)); }, [o]);
  const pick = (id: string) => { setPid(id); localStorage.setItem('dz:argent:pid', id); };
  const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400); };
  const setFF = (k: keyof typeof f, v: string) => setF(s => ({ ...s, [k]: v }));

  const load = useCallback(async () => {
    try { setO(await apiFetch<MonArgent>('/api/mon-argent')); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const post = async (path: string, body: unknown, ok: (r: { message?: string; overview?: MonArgent; answer?: string }) => void) => {
    setBusy(true);
    // 29/11 « j'arrive pas à valider 10 pièces » : une requête bloquée laissait tous les boutons gelés (busy) → coupée à 25 s
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 25_000);
    try { const r = await apiFetch<{ message?: string; overview?: MonArgent; answer?: string }>(path, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal }); if (r.overview) setO(r.overview); ok(r); }
    catch (e) { flash(ctrl.signal.aborted ? '⚠️ Pas de réponse du serveur : vérifie l\'historique avant de réessayer' : errMsg(e)); }
    finally { clearTimeout(tm); setBusy(false); }
  };
  // 09/12 : « pour qui ? » (fichier clients) et vente À CRÉDIT (stock sorti, argent quand il paie → ardoise)
  const [who, setWho] = useState('');
  const [credit, setCredit] = useState(false);
  // 12/12 Kouider : « j'ai vendu 20 snus hier, je les ai notés ce matin et c'est compté pour aujourd'hui » → choisir le jour de la vente
  const [forDay, setForDay] = useState<'today' | 'hier'>('today');
  const yesterday = (() => { const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date()); const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
  const prix = o?.prix ?? PRIX0;
  const sell = (body: { qty: number; tarif?: string; total?: number }, done: () => void) => {
    const name = who.trim();
    if (credit && name) {
      const amount = body.total ?? snusPrice(body.qty, body.tarif ?? 'normal', prix).amount;
      setBusy(true);
      void apiFetch<{ message: string; overview: StockOv }>('/api/mon-argent/stock/credit', { method: 'POST', body: JSON.stringify({ client: name, pid, qty: body.qty, amount }) })
        .then(async r => { setStock(r.overview); await load(); done(); setWho(''); setCredit(false); flash(r.message.split('\n')[0]!.slice(0, 90)); })
        .catch(e => flash(errMsg(e))).finally(() => setBusy(false));
      return;
    }
    const hier = forDay === 'hier';
    void post('/api/mon-argent/add', { cat: 'snus', ...body, ...(pid ? { pid } : {}), ...(name ? { who: name } : {}), ...(hier ? { date: yesterday } : {}) }, r => { done(); setWho(''); setForDay('today'); flash(`✅ ${r.message}${hier ? ' — compté pour hier' : ''}`); });
  };
  const saveSnus = () => qty > 0 && sell({ qty, tarif }, () => setQty(0));
  const quickTen = (tarif: 'lot' | 'six') => sell({ qty: 10, tarif }, () => setQty(0));
  const quickOne = (tarif: 'cinq' | 'six') => sell({ qty: 1, tarif }, () => {});
  const preview = qty > 0 ? snusPrice(qty, tarif, prix) : null;
  // 29/11 : le bouton « Valider la vente » apparaît sous les +N — on le ramène au milieu de l'écran (sinon caché sous la barre du bas)
  const valRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (qty > 0) valRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [qty > 0]);   // eslint-disable-line react-hooks/exhaustive-deps
  const maxWd = Math.max(1, ...(o?.weekdays.map(w => w.avg) ?? [1]));
  const monthDiff = o && o.month.prev ? Math.round((o.month.pace - o.month.prev) / o.month.prev * 100) : null;

  const [tab, setTab] = useState<'apercu' | 'ventes' | 'analyse' | 'historique'>(() => (localStorage.getItem('dz:argent:tab') as 'apercu') || 'apercu');
  const goTab = (t: typeof tab) => { setTab(t); localStorage.setItem('dz:argent:tab', t); };
  const dd = o?.today.day;
  const histRows = o ? o.recent.filter(r => !filter || r.cat === filter).slice(0, histN) : [];
  const monthTot = o ? o.month.bySource.reduce((s, r) => s + r.amount, 0) : 0;
  const curModel = pid && stock ? stock.products.find(p => p.id === pid) : undefined;

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="Privé · toi seul" title="Mon argent" compact
        right={<div style={{ display: 'flex', gap: 8 }}>
          <HeadBtn icon={hide ? '👁' : '🔒'} label={hide ? 'Afficher les montants' : 'Mode discret'} onClick={() => toggle('hide')} />
          <HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />
        </div>} />
      <Tabs value={tab} onChange={goTab} items={[{ id: 'apercu', label: 'Aperçu' }, { id: 'ventes', label: 'Ventes' }, { id: 'analyse', label: 'Analyse' }, { id: 'historique', label: 'Historique', ...(o ? { count: o.recent.length } : {}) }]} />
    </>}>
      <div style={{ height: 14 }} />
      {err ? <Empty icon="🔒" title="Indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} />
        : !o ? <SkeletonCards count={4} height={120} /> : <>

        {tab === 'apercu' && <>
          {/* Carte patrimoine */}
          <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 26, padding: '20px 20px 16px', marginBottom: 18, border: '1px solid rgba(255,255,255,0.08)',
            background: 'radial-gradient(90% 70% at 100% 0%, rgba(18,183,106,0.28), transparent 60%), radial-gradient(80% 60% at 0% 100%, rgba(18,183,106,0.10), transparent 60%), linear-gradient(160deg, #13171a 0%, #0a0c0d 100%)',
            boxShadow: '0 30px 60px -30px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,255,255,0.06)', color: '#fff' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: 'rgba(255,255,255,0.6)' }}>Tout ton argent</span>
              <span style={{ flex: 1 }} />
              {rate && <button onClick={() => toggle('da')} style={heroChip}>{da ? 'EUR' : 'DA'}</button>}
              <button onClick={() => { setF(s => ({ ...s, compte: String(o.balances.compte || ''), cash: String(o.balances.cash || '') })); setSheet('soldes'); }} style={heroChip}>Modifier</button>
            </div>
            <div className="dz-num" style={{ fontFamily: T.display, fontSize: 46, fontWeight: 600, letterSpacing: '-0.055em', lineHeight: 1, marginTop: 14 }}><CountUp value={fm(o.balances.total)} /></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>
              <span style={{ color: '#5ee6a8', fontWeight: 600 }} className="dz-num">+{fm(dd?.net ?? o.today.total)}</span> aujourd'hui
              <span style={{ opacity: 0.4 }}>·</span>
              <span className="dz-num" style={{ color: '#fff', fontWeight: 600 }}>{fm(o.month.total)}</span> ce mois
            </div>
            <div style={{ margin: '14px -4px 0' }}><Sparkline id="hero" values={o.last30.map(d => d.amount)} color="#3ddc97" height={50} /></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', marginTop: 12, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,0.09)' }}>
              {[{ l: 'Compte', v: fm(o.balances.compte) }, { l: 'Cash', v: fm(o.balances.cash) }, ...(o.balances.aRecuperer ? [{ l: 'Chez Houari', v: fm(o.balances.aRecuperer) }] : [{ l: 'Gagné ce mois', v: fm(o.month.total) }])].map((b, i) => (
                <div key={b.l} style={{ paddingLeft: i ? 12 : 0, borderLeft: i ? '1px solid rgba(255,255,255,0.09)' : 'none', minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.5)' }}>{b.l}</div>
                  <div className="dz-num" style={{ fontSize: 16, fontWeight: 600, marginTop: 4, letterSpacing: '-0.03em', whiteSpace: 'nowrap' }}><CountUp value={b.v} /></div>
                </div>
              ))}
            </div>
          </div>

          <button onClick={openIncome} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', marginBottom: 12, borderRadius: 20, border: `1px solid ${tone(T.ok, 0.45)}`, background: tone(T.ok, 0.12), color: T.text, cursor: 'pointer', fontFamily: T.font, textAlign: 'left' }}>
            <IconTile i="plus" color={T.ok} size={38} />
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 650 }}>Ajouter de l'argent</span><span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 2 }}>Salaire, heures sup, virement de chaque mois… sur le compte ou en cash</span></span>
            <Icon name="chevronRight" size={18} />
          </button>

          <QuickActions items={[
            { icon: 'plus', label: 'Vente', primary: true, color: T.ok, onClick: () => goTab('ventes') },
            { icon: 'minus', label: 'Pris du cash', onClick: () => { setG(v => ({ ...v, cat: 'nourriture', cash: true, amount: '', why: '' })); setSheet('depense'); } },
            { icon: 'download', label: 'Dépôt', onClick: () => setSheet('depot') },
            { icon: 'upload', label: 'Retrait', onClick: () => setSheet('retrait') },
          ]} />

          {x && x.balancesAge > 7 && <List><Item icon="alert" color={T.warn} title="Soldes à mettre à jour" sub={`Notés il y a ${x.balancesAge} jours — ton plan de départ en dépend`} chevron onClick={() => setSheet('soldes')} /></List>}

          {/* Aujourd'hui */}
          {dd && <Panel title="Aujourd'hui" right={<span style={{ fontSize: 12, color: T.faint }}>{dd.readAt ? `lu à ${dd.readAt}` : ''}</span>}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="dz-num" style={{ fontFamily: T.display, fontSize: 36, fontWeight: 600, letterSpacing: '-0.05em', lineHeight: 1 }}><CountUp value={fm(dd.net)} /></div>
                <div style={{ fontSize: 13, color: T.muted, marginTop: 8 }}>
                  Ventes <span className="dz-num" style={{ color: T.text }}>{fm(dd.ventes)}</span>{dd.pris ? <> · pris <span className="dz-num" style={{ color: T.bad }}>{fm(dd.pris)}</span></> : null}
                </div>
              </div>
              {x?.dayGoal && <Ring pct={x.dayGoal.done / Math.max(1, x.dayGoal.target) * 100} size={70} color={T.ok}>
                <span className="dz-num" style={{ fontSize: 15, fontWeight: 650, letterSpacing: '-0.03em' }}>{x.dayGoal.done}</span>
                <span style={{ fontSize: 11, color: T.muted }}>/ {x.dayGoal.target} pcs</span>
              </Ring>}
            </div>
            {dd.lines.length > 0 ? <div style={{ marginTop: 14 }}>
              {[...dd.lines].reverse().slice(0, dayN).map(l => (
                <div key={l.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--dz-line)' }}>
                  <span className="dz-num" style={{ fontFamily: T.mono, fontSize: 12, color: T.faint, width: 40 }}>{l.time ?? '--:--'}</span>
                  <span style={{ width: 7, height: 7, borderRadius: 4, background: l.amount < 0 ? T.bad : T.ok, flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 14, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.label}</span>
                  <span className="dz-num" style={{ fontSize: 14, fontWeight: 600, color: l.amount < 0 ? T.bad : T.text }}>{l.amount < 0 ? '−' : '+'}{fm(Math.abs(l.amount))}</span>
                  {l.kind === 'vente' && <button onClick={async () => { if ((await askOk(`Mettre cette vente (${l.time ?? ''} ${fm(Math.abs(l.amount))}) sur HIER ? Le cash ne change pas.`))) void post('/api/mon-argent/move-day', { key: l.key, date: yesterday }, r => flash(`📅 ${r.message ?? 'Déplacée sur hier'}`)); }}
                    aria-label="Mettre sur hier" style={{ ...iconBtn, width: 'auto', padding: '0 8px', fontSize: 11.5, fontWeight: 600, fontFamily: T.font }}>→ hier</button>}
                  <button onClick={async () => { if ((await askOk(`Supprimer cette ligne (${l.time ?? ''} ${fm(Math.abs(l.amount))}) ?`))) void post('/api/mon-argent/undo', { key: l.key }, () => flash('🗑️ Ligne supprimée')); }}
                    aria-label="Supprimer" style={iconBtn}><Icon name="x" size={14} stroke={2.2} /></button>
                </div>
              ))}
              {dd.lines.length > dayN && <LinkBtn color={T.accent} onClick={() => setDayN(n => n + 20)}>Voir les {dd.lines.length - dayN} autres</LinkBtn>}
            </div> : <div style={{ fontSize: 13, color: T.faint, marginTop: 12 }}>Rien noté pour l'instant aujourd'hui.</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <Btn variant="ghost" onClick={() => { setG(v => ({ ...v, amount: '', why: '' })); setSheet('prise'); }} style={{ flex: '1 1 0', minWidth: 0, minHeight: 42, fontSize: 13, padding: '0 8px' }}>Pris sur les ventes</Btn>
              <Btn variant="ghost" onClick={() => { setG(v => ({ ...v, amount: String(dd.net) })); setSheet('jour'); }} style={{ flex: '1 1 0', minWidth: 0, minHeight: 42, fontSize: 13, padding: '0 8px' }}>Corriger le montant</Btn>
            </div>
          </Panel>}

          {x && <StatStrip items={[
            { label: 'Hier', value: fm(x.yesterday.total), sub: x.yesterday.pieces ? `${x.yesterday.pieces} pièce${x.yesterday.pieces > 1 ? 's' : ''}` : 'rien noté' },
            { label: 'Ce mois', value: fm(o.month.total), sub: <>fin ≈ {fm(o.month.pace)}</> },
            { label: 'Objectif mois', value: x.monthGoal ? `${Math.round(x.monthGoal.done / Math.max(1, x.monthGoal.target) * 100)} %` : '—', sub: x.monthGoal ? (x.monthGoal.perDayLeft ? `${fm(x.monthGoal.perDayLeft)}/jour` : 'atteint') : 'à fixer',
              onClick: () => { setG(v => ({ ...v, dayPieces: String(x.settings.dayPieces ?? ''), monthEur: String(x.settings.monthEur ?? '') })); setSheet('objectifs'); } },
          ]} />}

          <div style={{ padding: '10px 4px 8px', fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: T.muted }}>Ton départ pour Oran</div>
          <DepartCard real={x?.realCurve ?? []} fm={fm} />

          <List title="Outils" >
            <Item icon="bulb" color={T.violet} title="Ton conseiller" sub="Une idée, un achat, un business : il calcule l'effet sur ton départ" chevron onClick={() => setSheet('conseil')} />
            <Item icon="target" color={T.accent} title="Objectifs" sub={x?.dayGoal ? `${x.dayGoal.target} pièces / jour${x.monthGoal ? ` · ${fm(x.monthGoal.target)} / mois` : ''}` : 'Pièces par jour et gains du mois'} chevron
              onClick={() => { setG(v => ({ ...v, dayPieces: String(x?.settings.dayPieces ?? ''), monthEur: String(x?.settings.monthEur ?? '') })); setSheet('objectifs'); }} />
            <Item icon="file" color={T.muted} title="Récap PDF du mois" sub="Envoyé sur Telegram" chevron onClick={() => { if (!busy) void post('/api/mon-argent/recap', {}, r => flash(r.message ?? 'Envoyé')); }} />
          </List>
        </>}

        {tab === 'ventes' && <>
          <Panel title="Vente de snus" right={<span className="dz-num" style={{ fontSize: 12.5, color: T.muted }}>aujourd'hui <b style={{ color: T.text, fontWeight: 600 }}>{o.snus.today} pcs</b> · {fm(o.snus.todayEur)}</span>}>
            {stock && stock.products.some(p => p.active) && <>
              <div style={subLabel}>Modèle</div>
              <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -16px 14px', padding: '0 16px' }}>
                {stock.products.filter(p => p.active).sort((a, b) => b.sold30 - a.sold30 || (a.brand + (a.points ?? 0)).localeCompare(b.brand + (b.points ?? 0))).map(p => {
                  const on = pid === p.id;
                  return (
                    <button key={p.id} onClick={() => pick(on ? '' : p.id)} style={{ flexShrink: 0, padding: '10px 12px', borderRadius: 14, textAlign: 'left', border: `1px solid ${on ? tone(T.ok, 0.7) : 'var(--dz-card-line)'}`, background: on ? tone(T.ok, 0.1) : 'var(--dz-track)', color: T.text, cursor: 'pointer', fontFamily: T.font, opacity: p.rupture && !(p.stock ?? 0) ? 0.45 : 1 }}>
                      <ProdTag p={p} small />
                      {p.stock != null && <div className="dz-num" style={{ fontSize: 11.5, color: (p.stock ?? 0) <= 20 ? T.warn : T.muted, marginTop: 6 }}>{p.stock} en stock</div>}
                    </button>
                  );
                })}
              </div>
            </>}
            {o.tarifs.length > 0 && <div style={{ marginBottom: 14 }}><Segmented value={tarif} onChange={setTarif} items={o.tarifs.map(t => ({ id: t.id, label: `${t.label} · ${t.hint}` }))} /></div>}
            <div style={subLabel}>Vendu quand ?</div>
            <div style={{ marginBottom: 14 }}><Segmented value={forDay} onChange={v => setForDay(v as 'today' | 'hier')} items={[{ id: 'today', label: "Aujourd'hui" }, { id: 'hier', label: 'Hier (oublié)' }]} /></div>
            <div style={subLabel}>Pour qui ? <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(facultatif)</span></div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <input aria-label="Prénom du client" value={who} onChange={e => setWho(e.target.value)} placeholder="Prénom du client" style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
              {who.trim() && <button onClick={() => setCredit(c => !c)} style={{ flexShrink: 0, padding: '10px 12px', borderRadius: 12, border: `1px solid ${credit ? tone(T.warn, 0.7) : 'var(--dz-card-line)'}`, background: credit ? tone(T.warn, 0.12) : 'var(--dz-track)', color: credit ? T.warn : T.muted, fontFamily: T.font, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{credit ? '📒 À crédit' : 'Payé'}</button>}
            </div>
            {stock?.clients && stock.clients.clients.length > 0 && !who && <div className="dz-scroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', marginBottom: 14 }}>
              {stock.clients.clients.slice(0, 8).map(c => <button key={c.name} onClick={() => setWho(c.name)} style={{ flexShrink: 0, padding: '6px 10px', borderRadius: 999, border: '1px solid var(--dz-card-line)', background: 'var(--dz-track)', color: T.text, fontFamily: T.font, fontSize: 12.5, cursor: 'pointer' }}>{c.name}{c.owes ? ` · doit ${fm(c.owes)}` : ''}</button>)}
            </div>}
            {credit && who.trim() && <div style={{ fontSize: 12, color: T.warn, marginBottom: 12, lineHeight: 1.45 }}>À crédit : les pièces sortent du stock maintenant, l'argent compte quand {who.trim()} te paie (« {who.trim()} a payé »).</div>}

            <div style={{ textAlign: 'center', padding: '6px 0 14px' }}>
              <div className="dz-num" style={{ fontFamily: T.display, fontSize: 54, fontWeight: 600, letterSpacing: '-0.06em', lineHeight: 1, color: qty ? T.text : T.faint }}>{qty}</div>
              <div style={{ fontSize: 13, color: T.muted, marginTop: 6 }}>{preview ? <>pièce{qty > 1 ? 's' : ''} · {qty} × {preview.unit} € = <b className="dz-num" style={{ color: T.text, fontWeight: 600 }}>{fm(preview.amount)}</b>{tarif === 'lot' && qty < prix.lotQty ? ` (lot dès ${prix.lotQty})` : ''}</> : 'pièce à enregistrer'}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 8 }}>
              {[1, 2, 5, 10].map(n => (
                <button key={n} disabled={busy} onClick={() => setQty(q => q + n)} className="dz-num" style={{ minHeight: 56, borderRadius: 16, border: '1px solid var(--dz-card-line)', background: 'var(--dz-track)', color: T.text, fontSize: 19, fontWeight: 600, fontFamily: T.display, cursor: 'pointer', letterSpacing: '-0.03em' }}>+{n}</button>
              ))}
            </div>
            <button onClick={() => { setG(v => ({ ...v, pieces: String(qty || 1), amount: preview ? String(preview.amount) : '' })); setSheet('prix'); }}
              style={{ width: '100%', marginTop: 8, minHeight: 46, borderRadius: 14, border: '1px dashed var(--dz-line-strong)', background: 'transparent', color: T.text, fontFamily: T.font, fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Icon name="edit" size={16} />Modifier le prix (prix libre)
            </button>
            <div ref={valRef} style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              {qty > 0 && <Btn variant="ghost" onClick={() => setQty(0)} style={{ minHeight: 54 }}>Annuler</Btn>}
              <button disabled={busy || !qty} onClick={saveSnus} style={{ flex: 1, minHeight: 54, borderRadius: 16, border: 'none', background: qty ? T.ok : 'var(--dz-track)', color: qty ? '#fff' : T.faint, fontFamily: T.font, fontSize: 15.5, fontWeight: 600, cursor: qty ? 'pointer' : 'default', letterSpacing: '-0.015em', boxShadow: qty ? `0 14px 30px -14px ${T.ok}` : 'none' }}>
                {busy ? 'Enregistrement…' : qty ? `${credit && who.trim() ? `À crédit pour ${who.trim()} :` : 'Valider'} ${qty} pièce${qty > 1 ? 's' : ''}${curModel ? ` · ${curModel.label}` : ''}${forDay === 'hier' && !(credit && who.trim()) ? ' · hier' : ''}` : 'Valider la vente'}
              </button>
            </div>
          </Panel>

          <List title="Vente express · enregistrée tout de suite">
            {([['six', prix.normal], ['cinq', prix.low]] as const).map(([u, eur]) => <Item key={`1-${u}`} icon="plus" color={T.ok} title={`1 pièce à ${eur} €`} sub={u === 'six' ? 'Prix normal' : 'Prix fidèle'} value={fm(eur)} onClick={() => { if (!busy) quickOne(u); }} />)}
            {([['lot', 10 * prix.low], ['six', 10 * prix.normal]] as const).map(([t, eur]) => <Item key={t} icon="layers" color={T.ok} title={`10 pièces à ${eur} €`} sub={t === 'lot' ? 'Prix lot' : 'Prix normal'} value={fm(eur)} onClick={() => { if (!busy) quickTen(t); }} />)}
          </List>

          <List title="Stock" right={<LinkBtn color={T.accent} onClick={() => go('stocksnus')}>Stock & commandes <Icon name="chevronRight" size={13} stroke={2.4} /></LinkBtn>}>
            <Item icon="layers" color={x?.stock && x.stock.pieces <= 30 ? T.bad : T.accent} title="En stock" sub={x?.stock ? `depuis le comptage du ${dm(x.stock.since)}` : 'pas encore compté'} value={x?.stock ? `${x.stock.pieces} pcs` : '—'} valueColor={x?.stock && x.stock.pieces <= 30 ? T.bad : undefined} />
            {/* 09/12 : arrivage et comptage passent par Stock & commandes (stock PAR MODÈLE) — l'ancien arrivage global n'entrait pas dans le stock par modèle */}
            <Item icon="download" color={T.muted} title="Facture / arrivage" sub="Scanner la facture, colis en route" chevron onClick={() => go('stocksnus')} />
            <Item icon="calc" color={T.muted} title="Compter mon stock" sub="Modèle par modèle" chevron onClick={() => go('stocksnus')} />
          </List>

          {o.snus.marginPiece != null && <StatStrip items={[
            { label: 'Ce mois', value: `${o.snus.month} pcs`, sub: fm(o.snus.monthEur) },
            { label: 'Prix moyen', value: `${o.snus.avgUnit?.toFixed(2).replace('.', ',') ?? '—'} €`, sub: o.snus.costPiece != null ? `coût ${o.snus.costPiece.toFixed(2).replace('.', ',')} €` : undefined },
            { label: 'Marge', value: `${o.snus.marginPiece.toFixed(2).replace('.', ',')} €`, sub: 'par pièce', color: T.ok },
          ]} />}

          <List title="Autres revenus">
            <Item icon="home" color="#f97316" title="Appart / maison" sub="Prix client − prix propriétaire" chevron onClick={() => setSheet('appartement')} />
            <Item icon="car" color={T.violet} title="Vente de voiture" sub="Ce que tu as gagné" chevron onClick={() => setSheet('vente-voiture')} />
            <Item icon="clock" color={T.warn} title="Heures sup / autre" chevron onClick={() => setSheet('autre')} />
          </List>
        </>}

        {tab === 'analyse' && <>
          <Panel title="Ce mois" right={monthDiff != null ? <Delta pct={monthDiff} /> : undefined}>
            <div className="dz-num" style={{ fontFamily: T.display, fontSize: 34, fontWeight: 600, letterSpacing: '-0.05em', lineHeight: 1 }}><CountUp value={fm(o.month.total)} /></div>
            <div style={{ fontSize: 13, color: T.muted, marginTop: 6 }}>À ce rythme : <span className="dz-num" style={{ color: T.text, fontWeight: 600 }}>{fm(o.month.pace)}</span> en fin de mois</div>
            {monthTot > 0 && <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, margin: '16px 0 12px' }}>
              {o.month.bySource.map(s => <div key={s.id} style={{ flex: s.amount, background: SRC_COL[s.id] ?? T.accent }} />)}
            </div>}
            {o.month.bySource.length ? o.month.bySource.map(s => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', fontSize: 14 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: SRC_COL[s.id] ?? T.accent }} />
                <span style={{ flex: 1, color: T.muted }}>{s.label}</span>
                <span className="dz-num" style={{ color: T.faint, fontSize: 12.5 }}>{monthTot ? Math.round(s.amount / monthTot * 100) : 0} %</span>
                <span className="dz-num" style={{ fontWeight: 600, width: 80, textAlign: 'right' }}>{fm(s.amount)}</span>
              </div>)) : <div style={{ fontSize: 13, color: T.faint, marginTop: 12 }}>Rien de noté ce mois.</div>}
          </Panel>

          <Panel title="6 derniers mois">
            <Bars height={150} showValues colors={SRC_COL} fmt={n => hide ? '•' : String(Math.round(n))} cols={o.months6.map((m, i) => ({ key: m.ym, label: m.label, value: m.amount, parts: m.parts, hi: i === o.months6.length - 1 }))} />
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 14 }}>
              {Object.keys(SRC_NAME).filter(k => o.months6.some(m => m.parts.some(p => p.id === k))).map(k => <span key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.muted }}><span style={{ width: 8, height: 8, borderRadius: 2, background: SRC_COL[k] }} />{SRC_NAME[k]}</span>)}
            </div>
          </Panel>

          <Panel title="30 derniers jours" right={<span className="dz-num" style={{ fontSize: 12.5, color: T.muted }}>moy. {fm(o.last30.reduce((s, d) => s + d.amount, 0) / Math.max(1, o.last30.length))}/j</span>}>
            <Bars height={96} colors={SRC_COL} cols={o.last30.map((d, i) => ({ key: d.d, value: d.amount, parts: d.parts, hi: i === o.last30.length - 1 }))} />
            {o.last30[0] && <div style={{ display: 'flex', fontSize: 11.5, color: T.faint, marginTop: 8 }}><span style={{ flex: 1 }}>{dm(o.last30[0].d)}</span><span>aujourd'hui</span></div>}
          </Panel>

          <List title="Dépenses ce mois" right={<LinkBtn color={T.accent} onClick={() => { setG(v => ({ ...v, cash: false, amount: '', why: '' })); setSheet('depense'); }}><Icon name="plus" size={13} stroke={2.4} /> Dépense</LinkBtn>}>
            {x && x.expenses.byCat.length ? [
              ...x.expenses.byCat.map(c => <Item key={c.id} lead={<IconTile i={DEP_ICON[c.id] ?? c.icon} color={T.bad} size={34} />} title={c.label} value={`−${fm(c.amount)}`} />),
              <Item key="tot" title={<span style={{ color: T.muted }}>Total</span>} sub={x.expenses.saveRate != null ? <>Tu gardes <b style={{ color: x.expenses.saveRate >= 30 ? T.ok : T.warn }}>{x.expenses.saveRate} %</b> de ce que tu gagnes en plus</> : undefined} value={`−${fm(x.expenses.total)}`} />,
            ] : <Item icon="receipt" color={T.muted} title="Aucune dépense notée" sub="Note les grosses : ton plan de départ devient juste" />}
          </List>

          <Panel title="Tes meilleurs jours">
            {[1, 2, 3, 4, 5, 6, 0].map(i => o.weekdays[i]).filter((w): w is NonNullable<typeof w> => !!w).map(w => (
              <div key={w.name} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10, fontSize: 13 }}>
                <span style={{ width: 74, color: T.muted }}>{w.name}</span>
                <div style={{ flex: 1 }}><Meter pct={w.avg / maxWd * 100} color={w.avg === maxWd ? T.ok : tone(T.ok, 0.45)} /></div>
                <span className="dz-num" style={{ width: 56, textAlign: 'right', fontWeight: 600 }}>{w.n ? fm(w.avg) : '—'}</span>
              </div>
            ))}
            {o.bestDays.length > 0 && <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--dz-line)' }}>
              {o.bestDays.slice(0, 3).map((b, i) => <div key={b.d} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, padding: '8px 0' }}>
                <span className="dz-num" style={{ width: 22, height: 22, borderRadius: 7, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 650, background: i === 0 ? tone(T.warn, 0.18) : 'rgba(var(--dz-ink-rgb),0.07)', color: i === 0 ? T.warn : T.muted }}>{i + 1}</span>
                <span style={{ flex: 1 }}>{dm(b.d)}</span><span className="dz-num" style={{ fontWeight: 600 }}>{fm(b.amount)}</span></div>)}
            </div>}
          </Panel>

          {o.insights.length > 0 && <List title={`${o.insights.length} repères`}>
            {[...(showAll ? o.insights : o.insights.slice(0, 6)).map((r, i) => (
              <Item key={i} icon={r.tone === 'ok' ? 'trend' : r.tone === 'warn' ? 'alert' : 'bulb'} color={r.tone === 'ok' ? T.ok : r.tone === 'warn' ? T.warn : T.accent} title={r.title} sub={r.text} />
            )), ...(o.insights.length > 6 ? [<Item key="more" title={<span style={{ color: T.accent }}>{showAll ? 'Moins' : `Voir les ${o.insights.length - 6} autres`}</span>} onClick={() => setShowAll(v => !v)} />] : [])]}
          </List>}
        </>}

        {tab === 'historique' && <>
          <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -16px 14px', padding: '0 16px' }}>
            {[['', 'Tout'], ['snus', 'Snus'], ['prise', 'Pris'], ['appartement', 'Appart / maison'], ['vente-voiture', 'Voiture'], ['autre', 'Autre']].map(([id, l]) => <Pill key={id} on={filter === id} onClick={() => setFilter(id!)}>{l}</Pill>)}
          </div>
          {!histRows.length ? <Empty icon="🧾" title="Aucune vente" text="Les ventes notées ici ou sur Telegram apparaissent dans cette liste." /> :
            histRows.reduce<Array<{ d: string; rows: typeof histRows }>>((acc, r) => { const last = acc[acc.length - 1]; if (last && last.d === r.d) last.rows.push(r); else acc.push({ d: r.d, rows: [r] }); return acc; }, []).map(gp => (
              <List key={gp.d} title={dm(gp.d)} right={<span className="dz-num" style={{ fontSize: 12, color: T.muted }}>{fm(gp.rows.reduce((s, r) => s + r.amount, 0))}</span>}>
                {gp.rows.map(r => (
                  <Item key={r.key} lead={<IconTile i={SRC_ICON[r.cat] ?? 'coins'} color={SRC_COL[r.cat] ?? T.accent} size={36} />}
                    title={r.qty ? `${SRC_NAME[r.cat] ?? r.label} · ${r.qty} × ${r.unit} €` : r.label}
                    sub={`${r.time ?? ''}${r.via === 'telegram' ? `${r.time ? ' · ' : ''}via Telegram` : ''}`}
                    value={`${r.amount < 0 ? '−' : '+'}${fm(Math.abs(r.amount))}`} valueColor={r.amount < 0 ? T.bad : undefined}
                    right={<button onClick={async () => { if ((await askOk(`Supprimer cette vente (${fm(r.amount)}, ${dm(r.d)}) ?`))) void post('/api/mon-argent/undo', { key: r.key }, () => flash('🗑️ Vente supprimée')); }} aria-label="Supprimer" style={iconBtn}><Icon name="trash" size={15} /></button>} />
                ))}
              </List>
            ))}
          {o.recent.filter(r => !filter || r.cat === filter).length > histN && <Btn variant="ghost" onClick={() => setHistN(n => n + 30)} style={{ width: '100%' }}>Voir plus</Btn>}
        </>}
      </>}

      {sheet === 'prix' && (() => { const n = Number(g.pieces), t = Number(g.amount); const ok = n >= 1 && n <= 500 && t > 0; return (
        <Sheet title="✏️ Prix libre" subtitle="Le montant que tu fais vraiment payer au client pour cette vente" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !ok} onClick={() => sell({ qty: n, total: t }, () => { setSheet(''); setQty(0); })} style={{ width: '100%' }}>{ok ? `Valider ${n} pièce${n > 1 ? 's' : ''} · ${fm(t)}` : 'Valider'}</Btn>}>
          {curModel && <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, fontSize: 13, color: T.muted }}>Modèle : <ProdTag p={curModel} small /></div>}
          <Field label="Nombre de pièces">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button onClick={() => setGG('pieces', String(Math.max(1, n - 1)))} aria-label="Moins" style={stepBtn}><Icon name="minus" size={18} /></button>
              <input inputMode="numeric" value={g.pieces} onChange={e => setGG('pieces', e.target.value.replace(/\D/g, ''))} style={{ ...inputStyle, textAlign: 'center', fontSize: 20, fontWeight: 600 }} />
              <button onClick={() => setGG('pieces', String(n + 1))} aria-label="Plus" style={stepBtn}><Icon name="plus" size={18} /></button>
            </div>
          </Field>
          <Field label="Prix total payé par le client (€)" hint={ok ? `soit ${(t / n).toFixed(2).replace('.', ',')} € la pièce` : undefined}>
            <input autoFocus inputMode="decimal" value={g.amount} onChange={e => setGG('amount', e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} placeholder="ex. 25" style={{ ...inputStyle, fontSize: 20, fontWeight: 600 }} />
          </Field>
        </Sheet>); })()}
      {sheet === 'prise' && (
        <Sheet title="➖ J'ai pris sur l'argent du jour" subtitle="Ça baisse l'argent d'aujourd'hui et ton cash" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !(Number(g.amount) > 0)} onClick={() => void post('/api/mon-argent/prise', { amount: Number(g.amount), why: g.why }, r => { setSheet(''); setG(v => ({ ...v, amount: '', why: '' })); flash(`✅ ${r.message}`); })} style={{ width: '100%' }}>Valider</Btn>}>
          <Field label="Montant pris (€)"><input inputMode="decimal" autoFocus value={g.amount} onChange={e => setG(v => ({ ...v, amount: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
          <Field label="Pour quoi (facultatif)"><input value={g.why} placeholder="essence, manger…" onChange={e => setG(v => ({ ...v, why: e.target.value }))} style={inputStyle} /></Field>
        </Sheet>
      )}
      {sheet === 'jour' && o?.today.day && (
        <Sheet title="✏️ Montant d'aujourd'hui" subtitle={`Noté maintenant : ${fm(o.today.day.net)}. Mets ce que tu as vraiment, l'écart est ajouté comme correction (le stock ne bouge pas).`} onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || g.amount === '' || !(Number(g.amount) >= 0)} onClick={() => void post('/api/mon-argent/jour', { amount: Number(g.amount) }, r => { setSheet(''); flash(`✅ ${r.message}`); })} style={{ width: '100%' }}>Enregistrer</Btn>}>
          <Field label="J'ai vraiment aujourd'hui (€)" hint={g.amount !== '' && Number(g.amount) >= 0 ? `Écart : ${Number(g.amount) - o.today.day.net >= 0 ? '+' : '−'}${fm(Math.abs(Number(g.amount) - o.today.day.net))}` : undefined}>
            <input inputMode="decimal" autoFocus value={g.amount} onChange={e => setG(v => ({ ...v, amount: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
        </Sheet>
      )}
      {(sheet === 'appartement' || sheet === 'vente-voiture' || sheet === 'autre') && (
        <GainSheet cat={sheet} onClose={() => setSheet('')} onSaved={(m, ov) => { setSheet(''); if (ov) setO(ov as MonArgent); flash(`✅ ${m}`); }} />
      )}
      {sheet === 'objectifs' && (
        <Sheet title="🎯 Tes objectifs" onClose={() => setSheet('')} footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/settings', { dayPieces: Number(g.dayPieces || 0), monthEur: Number(g.monthEur || 0) }, () => { setSheet(''); flash('✅ Objectifs enregistrés'); })} style={{ width: '100%' }}>Enregistrer</Btn>}>
          <Field label="Pièces de snus par jour" hint="0 = pas d'objectif"><input inputMode="numeric" value={g.dayPieces} onChange={e => setGG('dayPieces', e.target.value.replace(/\D/g, ''))} style={inputStyle} /></Field>
          <Field label="Gagné dans le mois (€, tout confondu hors salaire)" hint="0 = pas d'objectif"><input inputMode="numeric" value={g.monthEur} onChange={e => setGG('monthEur', e.target.value.replace(/\D/g, ''))} style={inputStyle} /></Field>
        </Sheet>
      )}
      {sheet === 'arrivage' && (
        <Sheet title="📦 Arrivage de snus" subtitle="Ce que tu viens de recevoir et ce que tu as payé" onClose={() => setSheet('')} footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/arrivage', { pieces: Number(g.pieces), cost: Number(g.cost), cash: g.cash }, r => { setSheet(''); flash(`✅ ${r.message}`); })} style={{ width: '100%' }}>Enregistrer</Btn>}>
          <Field label="Pièces reçues"><input inputMode="numeric" value={g.pieces} onChange={e => setGG('pieces', e.target.value.replace(/\D/g, ''))} style={inputStyle} /></Field>
          <Field label="Prix payé (€)" hint={Number(g.pieces) > 0 && Number(g.cost) > 0 ? `${(Number(g.cost) / Number(g.pieces)).toFixed(2).replace('.', ',')} € la pièce` : undefined}><input inputMode="decimal" value={g.cost} onChange={e => setGG('cost', e.target.value.replace(',', '.'))} style={inputStyle} /></Field>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 2px' }}><span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>Payé avec le cash<div style={{ fontSize: 12.5, color: T.muted, fontWeight: 400 }}>Le cash baisse</div></span><Toggle on={g.cash} onChange={() => setGG('cash', !g.cash)} colorOff={T.faint} /></div>
        </Sheet>
      )}
      {sheet === 'stock' && (
        <Sheet title="📦 Compter mon stock" subtitle="Combien de pièces il te reste maintenant ? Ensuite chaque vente le fait baisser." onClose={() => setSheet('')} footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/stock', { pieces: Number(g.pieces) }, () => { setSheet(''); flash('✅ Stock enregistré'); })} style={{ width: '100%' }}>Enregistrer</Btn>}>
          <Field label="Pièces en stock"><input inputMode="numeric" value={g.pieces} onChange={e => setGG('pieces', e.target.value.replace(/\D/g, ''))} style={inputStyle} /></Field>
        </Sheet>
      )}
      {sheet === 'depense' && x && (
        <Sheet title={g.cash ? '💸 J\'ai pris du cash' : '🧾 Nouvelle dépense'} subtitle="Choisis pour quoi, tape le montant : ton cash baisse" onClose={() => setSheet('')} footer={<Btn variant="primary" disabled={busy || !(Number(g.amount) > 0)} onClick={() => void post('/api/mon-argent/depense', { cat: g.cat, amount: Number(g.amount), cash: g.cash, label: g.why }, r => { setSheet(''); setG(v => ({ ...v, amount: '', why: '' })); flash(`✅ ${r.message}`); })} style={{ width: '100%' }}>Enregistrer</Btn>}>
          {/* 30/11 Kouider : raccourcis « j'ai pris du cash » */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: 6, marginBottom: 10 }}>
            {CASH_SHORTCUTS.map(c => { const on = g.cat === c.id; return <button key={c.id} onClick={() => { setGG('cat', c.id); setGG('cash', true); }} style={{ padding: '12px 2px 10px', borderRadius: 16, border: `1px solid ${on ? tone(T.accent, 0.6) : 'var(--dz-card-line)'}`, background: on ? tone(T.accent, 0.12) : 'var(--dz-card)', color: on ? T.text : T.muted, fontSize: 11.5, fontWeight: 600, fontFamily: T.font, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7 }}><IconTile i={DEP_ICON[c.id] ?? c.icon} color={on ? T.accent : T.muted} size={32} />{c.label}</button>; })}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {x.depCats.filter(c => !CASH_SHORTCUTS.some(k => k.id === c.id)).map(c => <Pill key={c.id} on={g.cat === c.id} onClick={() => setGG('cat', c.id)}>{c.label}</Pill>)}
          </div>
          <Field label="Montant (€)"><input autoFocus inputMode="decimal" value={g.amount} onChange={e => setGG('amount', e.target.value.replace(',', '.'))} style={inputStyle} /></Field>
          <Field label="Note (facultatif)"><input value={g.why} onChange={e => setGG('why', e.target.value)} placeholder="ex. carrelage de la douche" style={inputStyle} /></Field>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 2px' }}><span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>Payé en cash<div style={{ fontSize: 12.5, color: T.muted, fontWeight: 400 }}>Le cash baisse</div></span><Toggle on={g.cash} onChange={() => setGG('cash', !g.cash)} colorOff={T.faint} /></div>
        </Sheet>
      )}
      {sheet === 'entree' && (
        <Sheet title="➕ Ajouter de l'argent" subtitle="Argent qui arrive (pas une vente) : il s'ajoute au compte ou au cash, sans compter dans « gagné »" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !(Number(g.amount) > 0)} onClick={() => void post('/api/mon-argent/entree', { amount: Number(g.amount), to: inc.to, label: [inc.type === 'Autre' ? '' : inc.type, inc.note.trim()].filter(Boolean).join(' — ') || 'Autre', monthly: inc.monthly, day: Number(inc.day) || undefined }, r => { setSheet(''); setG(v => ({ ...v, amount: '' })); flash(`✅ ${r.message}`); })} style={{ width: '100%' }}>{inc.to === 'cash' ? 'Ajouter au cash' : 'Ajouter au compte'}{inc.monthly ? ' · chaque mois' : ''}</Btn>}>
          <div style={{ marginBottom: 14 }}><Segmented value={inc.to} onChange={v => setInc(s => ({ ...s, to: v }))} items={[{ id: 'compte', label: '🏦 Sur le compte' }, { id: 'cash', label: '💵 En cash' }]} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: 6, marginBottom: 14 }}>
            {INCOME_TYPES.map(t => { const on = inc.type === t.id; return <button key={t.id} onClick={() => setInc(s => ({ ...s, type: t.id, monthly: t.id === 'Virement mensuel' ? true : t.id === 'Heures sup' || t.id === 'Remboursement' ? false : s.monthly }))} style={{ padding: '12px 2px 10px', borderRadius: 16, border: `1px solid ${on ? tone(T.ok, 0.6) : 'var(--dz-card-line)'}`, background: on ? tone(T.ok, 0.12) : 'var(--dz-card)', color: on ? T.text : T.muted, fontSize: 11, fontWeight: 600, fontFamily: T.font, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, lineHeight: 1.15 }}><IconTile i={t.icon} color={on ? T.ok : T.muted} size={32} />{t.id}</button>; })}
          </div>
          <Field label="Montant (€)"><input autoFocus inputMode="decimal" value={g.amount} onChange={e => setGG('amount', e.target.value.replace(',', '.'))} style={inputStyle} /></Field>
          <Field label="Note (facultatif)"><input value={inc.note} onChange={e => setInc(s => ({ ...s, note: e.target.value }))} placeholder={inc.type === 'Heures sup' ? 'ex. dimanche 7 décembre' : 'ex. novembre'} style={inputStyle} /></Field>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 2px' }}><span style={{ flex: 1, fontSize: 14.5, fontWeight: 500 }}>Chaque mois<div style={{ fontSize: 12.5, color: T.muted, fontWeight: 400 }}>Ajouté maintenant, puis tout seul chaque mois (tu reçois un message)</div></span><Toggle on={inc.monthly} onChange={() => setInc(s => ({ ...s, monthly: !s.monthly }))} colorOff={T.faint} /></div>
          {inc.monthly && <Field label="Le combien du mois ?" hint="1 à 28"><input inputMode="numeric" value={inc.day} onChange={e => setInc(s => ({ ...s, day: e.target.value.replace(/\D/g, '').slice(0, 2) }))} style={inputStyle} /></Field>}
          {(o?.incomes?.recurrents.length ?? 0) > 0 && <div style={{ marginTop: 16 }}>
            <div style={subLabel}>Ajoutés chaque mois</div>
            <List>{o!.incomes!.recurrents.map(r => <Item key={r.id} icon="repeat" color={T.ok} title={r.label} sub={`le ${r.day} de chaque mois · ${r.to === 'cash' ? 'cash' : 'compte'}`} value={`+${fm(r.amount)}`}
              right={<button aria-label="Arrêter" onClick={async () => { if ((await askOk(`Arrêter « ${r.label} » chaque mois ?`))) void post('/api/mon-argent/recurrent/delete', { id: r.id }, x => flash(`✅ ${x.message}`)); }} style={iconBtn}><Icon name="x" size={14} stroke={2.2} /></button>} />)}</List>
          </div>}
          {(o?.incomes?.entrees.length ?? 0) > 0 && <div style={{ marginTop: 16 }}>
            <div style={subLabel}>Derniers ajouts · touche une ligne pour la modifier ou la supprimer</div>
            <List>{o!.incomes!.entrees.slice(0, 8).map((e, i) => <Item key={e.at || i} icon={e.to === 'cash' ? 'coins' : 'card'} color={T.muted} title={e.label || 'Ajout'} sub={`${dm(e.d)} · ${e.to === 'cash' ? 'cash' : 'compte'}${e.auto ? ' · auto' : ''}`} value={`+${fm(e.amount)}`}
              chevron={!!e.at} onClick={e.at ? () => setEd({ at: e.at, amount: String(e.amount), to: e.to, label: e.label }) : undefined} />)}</List>
          </div>}
        </Sheet>
      )}
      {ed && (
        <Sheet z={70} title="✏️ Modifier l'ajout" subtitle="Change le montant ou l'endroit (compte ↔ cash) : tes soldes sont corrigés tout seuls" onClose={() => setEd(null)}
          footer={<div style={{ display: 'flex', gap: 8, width: '100%' }}>
            <Btn disabled={busy} onClick={async () => { if ((await askOk('Supprimer cet ajout ?'))) void post('/api/mon-argent/entree/delete', { at: ed.at }, r => { setEd(null); flash(`✅ ${r.message}`); }); }} style={{ flex: 1, color: T.bad }}>Supprimer</Btn>
            <Btn variant="primary" disabled={busy || !(Number(ed.amount) > 0)} onClick={() => void post('/api/mon-argent/entree/edit', { at: ed.at, amount: Number(ed.amount), to: ed.to, label: ed.label }, r => { setEd(null); flash(`✅ ${r.message}`); })} style={{ flex: 2 }}>Enregistrer</Btn>
          </div>}>
          <div style={{ marginBottom: 14 }}><Segmented value={ed.to} onChange={v => setEd(s => s && { ...s, to: v })} items={[{ id: 'compte', label: '🏦 Sur le compte' }, { id: 'cash', label: '💵 En cash' }]} /></div>
          <Field label="Montant (€)"><input inputMode="decimal" value={ed.amount} onChange={e => { const v = e.target.value.replace(',', '.'); setEd(s => s && { ...s, amount: v }); }} style={inputStyle} /></Field>
          <Field label="Libellé"><input value={ed.label} onChange={e => { const v = e.target.value; setEd(s => s && { ...s, label: v }); }} style={inputStyle} /></Field>
        </Sheet>
      )}
      {(sheet === 'depot' || sheet === 'retrait') && (
        <Sheet title={sheet === 'depot' ? '🏦 Déposer du cash sur le compte' : '💵 Retirer du compte en cash'} subtitle={sheet === 'depot' ? 'Le cash baisse, le compte monte' : 'Le compte baisse, le cash monte'} onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || !(Number(g.amount) > 0)} onClick={() => void post('/api/mon-argent/transfert', { kind: sheet, amount: Number(g.amount), why: g.why }, r => { setSheet(''); setG(v => ({ ...v, amount: '', why: '' })); flash(`✅ ${r.message}`); })} style={{ width: '100%' }}>Valider</Btn>}>
          <Field label="Montant (€)"><input autoFocus inputMode="decimal" value={g.amount} onChange={e => setGG('amount', e.target.value.replace(',', '.'))} style={inputStyle} /></Field>
          <Field label="Pourquoi (facultatif)"><input value={g.why} onChange={e => setGG('why', e.target.value)} placeholder={sheet === 'retrait' ? 'ex. carrelage de la douche' : 'ex. surplus de la caisse'} style={inputStyle} /></Field>
        </Sheet>
      )}
      {sheet === 'soldes' && (
        <Sheet title="Mes soldes" subtitle="Ce que tu as maintenant sur ton compte et en cash" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy} onClick={() => void post('/api/mon-argent/balances', { ...(f.compte !== '' ? { compte: Number(f.compte) } : {}), ...(f.cash !== '' ? { cash: Number(f.cash) } : {}) }, () => { setSheet(''); flash('✅ Soldes mis à jour'); })} style={{ width: '100%' }}>Enregistrer</Btn>}>
          <Field label="Sur le compte (€)"><input inputMode="decimal" value={f.compte} onChange={e => setFF('compte', e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} style={inputStyle} /></Field>
          <Field label="En cash (€)"><input inputMode="decimal" value={f.cash} onChange={e => setFF('cash', e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} style={inputStyle} /></Field>
        </Sheet>
      )}
      {sheet === 'conseil' && (
        <Sheet title="💡 Ton conseiller" subtitle="Ton idée, ton achat ou ta question d'argent" onClose={() => setSheet('')}
          footer={<Btn variant="primary" disabled={busy || f.q.trim().length < 5} onClick={() => { setAnswer(''); void post('/api/mon-argent/advise', { question: f.q }, r => setAnswer(r.answer ?? '')); }} style={{ width: '100%' }}>{busy ? 'Il cherche et calcule… (≈ 1 min)' : 'Demander'}</Btn>}>
          <textarea aria-label="Ex. : acheter ma propre voiture pour la louer sur FIK, ça vaut le coup ? / lancer un lavage auto à Oran ? / acheter le terrain avant 2028 ?" value={f.q} onChange={e => setFF('q', e.target.value)} rows={4} placeholder="Ex. : acheter ma propre voiture pour la louer sur FIK, ça vaut le coup ? / lancer un lavage auto à Oran ? / acheter le terrain avant 2028 ?" style={{ ...inputStyle, resize: 'vertical', minHeight: 90 }} />
          {answer && <div style={{ marginTop: 12, fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{answer}</div>}
        </Sheet>
      )}
    </Screen>
  );
}
