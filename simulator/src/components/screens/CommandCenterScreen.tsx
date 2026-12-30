import Bord from '../Bord.tsx';
import { useState, useEffect, useCallback } from 'react';
import { openClient } from '../ClientSheet.tsx';
import { firstLoad, isQuiet, useFresh } from '../ui/live.ts';
import { business, apiFetch, type TodayItem, type Booking, type ProfitLedger, getAssoc } from '../../services/api.ts';
import { SkeletonCards } from '../ui/Premium.tsx';
import { MonArgentMini } from './MonArgentMini.tsx';
import type { MonArgent } from './MonArgentScreen.tsx';
import { T, tone, Screen, PageHeader, HeadBtn, SectionTitle, Row, Avatar, Badge, waLink, money, glass, CountUp } from '../ui/Kit.tsx';
import { Icon, Ico } from '../ui/Icon.tsx';
import MeCard from './MeCard.tsx';
import { InboxCard } from './InboxCard.tsx';
import { TachesCard, TachesFikCard } from './TachesCard.tsx';
import { PubsPrevuesCard } from './PubsPrevuesCard.tsx';
import { FocusCard, DayRibbon, type Focus, type Day } from './FocusCard.tsx';
import { IconTile } from '../ui/Pro.tsx';

const go = (p: string) => window.dispatchEvent(new CustomEvent('dz:go', { detail: p }));
const ymd = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });
const dayN = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);
const shortD = (x: string) => new Date(x).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

type Today = { date: string; departures: TodayItem[]; returns: TodayItem[]; toCollect: Array<TodayItem & { due: number }>; newDemands: number; pendingBookings: number };

const longDate = () => {
  const s = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const hello = () => { const h = new Date().getHours(); return h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir'; };

function WaBtn({ phone }: { phone: string | null }) {
  const href = waLink(phone);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{
      minHeight: 40, padding: '0 12px', borderRadius: 12, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none',
      background: 'rgba(10,154,94,0.13)', border: '1px solid rgba(10,154,94,0.4)', color: '#25D366', fontSize: 13, fontWeight: 620, flexShrink: 0,
    }}><Ico e="💬" />WhatsApp</a>
  );
}

type CalEv = { id?: string; summary: string; location?: string; source: string; start: { dateTime?: string; date?: string } };
// 20/12 : heure du TÉLÉPHONE. Avec l'heure d'Alger, l'été en Europe chaque rendez-vous était affiché 1 h trop tôt.
const evDay = (e: CalEv) => e.start.dateTime ? new Date(e.start.dateTime).toLocaleDateString('sv-SE') : (e.start.date ?? '');
const evTime = (e: CalEv) => e.start.dateTime ? new Date(e.start.dateTime).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'Journée';

type TkTask = { id: string; text: string; time?: string | null; done?: string | null };
type TkMove = { id: string; kind: 'arrivee' | 'retour'; client: string; time: string | null; date: string };
type Slot = { k: string; task?: boolean; time: string | null; icon: string; color: string; title: string; sub?: string; phone?: string | null; to?: () => void };
const nowHM = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
/** Créneaux de routine de l'agenda : ni des rendez-vous, ni à afficher comme tels. */
/** Mode Algérie : sa vie en Belgique reste dans l'agenda mais ne s'affiche plus ici (même liste que BELGIAN_EVENT côté serveur). */
const BELGIAN = /\b(travail|librairie|basic[- ]?fit|salle de sport|s[ée]ance|r[ée]veil|avant le travail|trajet|poubelles?|colruyt|lidl|aldi|delhaize)\b/i;
const FILLER = /libre\b|au lit|coucher|temps famille/i;

/** 27/11 soir (« améliore la page Aujourd'hui ») : TOUTE la journée dans l'ordre des heures — RDV agenda FIK, départs, retours,
 *  tâches à heure fixe, argent à encaisser — avec un repère « maintenant ». Avant, départs/retours/agenda étaient tout en bas. */
function DayCard({ d, evs: all, tasks, moves, day, dayBad, hide }: { d: Today | null; evs: CalEv[] | null; tasks: TkTask[]; moves: TkMove[]; day?: Day | null; dayBad?: boolean; hide?: boolean }) {
  const evs = (all ?? []).filter(e => !FILLER.test(e.summary ?? ''));
  const t = ymd();
  const mvTime = (client: string, kind: TkMove['kind']) => moves.find(m => m.kind === kind && m.date?.slice(0, 10) === t && m.client === client)?.time ?? null;
  const slots: Slot[] = [
    ...evs.map((e, i) => ({ k: `e${e.id ?? i}`, time: e.start.dateTime ? evTime(e) : null, icon: 'calendar', color: T.violet, title: e.summary, sub: e.location, to: () => go('calendar') })),
    ...(d?.departures ?? []).map(x => ({ k: `d${x.id}`, time: mvTime(x.client, 'arrivee'), icon: 'car', color: T.accent, title: `Départ · ${x.client}`, sub: x.car, phone: x.phone, to: () => openClient({ name: x.client, phone: x.phone }) })),
    ...(d?.returns ?? []).map(x => ({ k: `r${x.id}`, time: mvTime(x.client, 'retour'), icon: 'car', color: T.ok, title: `Retour · ${x.client}`, sub: x.car, phone: x.phone, to: () => openClient({ name: x.client, phone: x.phone }) })),
    ...tasks.filter(x => !x.done).map(x => ({ k: `t${x.id}`, time: x.time ?? null, icon: 'check', color: T.warn, title: x.text, sub: 'tâche', task: true })),
    ...(d?.toCollect ?? []).map(x => ({ k: `c${x.id}`, time: null, icon: 'wallet', color: T.warn, title: `Encaisser ${hide ? '•••• €' : money(x.due)} · ${x.client}`, sub: x.car, phone: x.phone, to: () => openClient({ name: x.client, phone: x.phone }) })),
  ].sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  // Départs et retours pas chargés → ne jamais écrire « Journée libre » (le message « toucher pour réessayer » est déjà au-dessus)
  if (!slots.length && !day) return !d || !all || dayBad ? null : (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: 18, border: `1px dashed ${T.lineStrong}`, color: T.muted, fontSize: 14, marginBottom: 18 }}>
      <Icon name="calendar" size={20} /> Aucun rendez-vous, aucun départ ni retour, rien à encaisser.
    </div>);
  const now = nowHM();
  const nowAt = slots.findIndex(x => x.time && x.time > now);
  const nowIdx = nowAt === -1 ? slots.filter(x => x.time).length : nowAt;
  const NowLine = () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
      <span style={{ fontFamily: T.mono, fontSize: 11.5, fontWeight: 620, color: T.bad, minWidth: 48 }}>{now}</span>
      <span style={{ width: 8, height: 8, borderRadius: 99, background: T.bad, boxShadow: `0 0 8px ${T.bad}` }} />
      <span style={{ flex: 1, height: 1.5, background: tone(T.bad, 0.5) }} />
      <span style={{ fontSize: 11, fontWeight: 620, color: T.bad }}>maintenant</span>
    </div>);
  return (
    <div style={{ marginBottom: 18 }}>
      <SectionTitle right={day?.meteo ? <span className="dz-num" style={{ fontSize: 13, color: T.muted }}>{day.meteo.temp}° · {day.meteo.label.toLowerCase()}</span> : undefined}><Ico e="📅" />Ta journée</SectionTitle>
      <div style={{ ...glass(), borderRadius: 20, padding: '8px 14px' }}>
        {day && <DayRibbon day={day} now={now} />}
        {!slots.length && <div style={{ borderTop: '1px solid var(--dz-line)', padding: '11px 0 6px', fontSize: 13.5, color: T.muted }}>{!all ? 'Agenda pas chargé pour le moment.' : d ? 'Aucun rendez-vous, aucun départ ni retour, rien à encaisser.' : 'Départs et retours pas chargés pour le moment.'}</div>}
        {slots.map((x, i) => {
          const past = !!x.time && x.time <= now, late = past && x.task;
          return (
            <div key={x.k}>
              {i === nowIdx && i > 0 && <NowLine />}
              {x.time === null && (i === 0 || slots[i - 1].time !== null) && <div style={{ fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: T.faint, padding: '8px 0 2px', borderTop: i ? `1px solid ${T.line}` : 'none' }}>Dans la journée</div>}
              <div className={x.to ? 'dz-press' : undefined} role={x.to ? 'button' : undefined} onClick={x.to} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', cursor: x.to ? 'pointer' : 'default', opacity: past && !late ? 0.5 : 1 }}>
                {x.time !== null && <span style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 600, color: x.color, minWidth: 48 }}>{x.time}</span>}
                <span style={{ width: 30, height: 30, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: x.color, background: tone(x.color, 0.14), flexShrink: 0 }}><Icon name={x.icon} size={15} stroke={2} /></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</div>
                  {x.sub && <div style={{ fontSize: 12.5, color: late ? T.bad : T.muted, fontWeight: late ? 640 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{late ? 'tâche en retard · pas encore faite' : x.sub}</div>}
                </div>
                {x.phone !== undefined && <WaBtn phone={x.phone} />}
              </div>
            </div>);
        })}
        {nowIdx === slots.length && slots.some(x => x.time) && <NowLine />}
      </div>
    </div>);
}

// 29/11 Kouider : « il a pas la page Aujourd'hui » → Karim a sa version FIK : départs, retours, RDV FIK, à encaisser,
// voitures dehors, demandes. Jamais : cash / Mon argent, tâches perso, carte « Toi », boîte « À traiter » (tous les WhatsApp).
export default function CommandCenterScreen({ actor = 'kouider' }: { actor?: string }) {
  const isK = actor === 'karim';
  const [d, setD] = useState<Today | null>(null);
  const [loading, setLoading] = useState(true);
  const [ledger, setLedger] = useState<ProfitLedger | null>(null);
  const [monthCA, setMonthCA] = useState<number | null>(null);
  // 27/11 soir : « il devrait me montrer tout l'argent cash, pas que des locations, et dire quoi est de quoi »
  // 27/11 (Kouider : « la 1re fois il reste à 127, il va pas direct au total ») : tant que /api/mon-argent n'avait pas répondu,
  // l'ancienne carte « À récupérer » (127 € chez Houari) s'affichait. → dernière réponse gardée sur le téléphone, affichée tout
  // de suite, et l'ancienne carte seulement si le serveur refuse (autre compte).
  const [ma, setMaState] = useState<MonArgent | null>(() => { try { return JSON.parse(localStorage.getItem('dz:ma:last') ?? 'null') as MonArgent | null; } catch { return null; } });
  const [maDenied, setMaDenied] = useState(false);
  const setMa = (v: MonArgent) => { setMaState(v); setFull(v); setMaDenied(false); try { localStorage.setItem('dz:ma:last', JSON.stringify({ balances: v.balances, today: v.today })); } catch { /* plein */ } };
  const [bks, setBks] = useState<Booking[]>([]);
  const [evs, setEvs] = useState<CalEv[] | null>(null);   // null = pas chargé : ne jamais dire « aucun rendez-vous »
  const [full, setFull] = useState<MonArgent | null>(null);
  const [now, setNow] = useState<{ focus: Focus; day: Day | null; algeria?: boolean } | null>(null);
  const [nowBad, setNowBad] = useState(false);
  const [hide, setHide] = useState(() => localStorage.getItem('dz:argent:hide') === '1');
  const [tick, setTick] = useState(0);
  const [tk, setTk] = useState<{ today: TkTask[]; late: TkTask[]; moves: TkMove[] }>({ today: [], late: [], moves: [] });

  const loadNow = useCallback(async () => {
    await Promise.all([
      apiFetch<{ focus: Focus; day: Day | null; algeria?: boolean }>('/api/jarvis/home-now').then(r => { setNow(r); setNowBad(false); }).catch(() => setNowBad(true)),
      apiFetch<{ today: TkTask[]; late: TkTask[]; moves: TkMove[] }>('/api/taches').then(r => setTk({ today: r.today ?? [], late: r.late ?? [], moves: r.moves ?? [] })).catch(() => {}),
    ]);
  }, []);

  const load = useCallback(async () => {
    const quiet = isQuiet();   // mise à jour silencieuse : les cartes du bas ont leur propre lecture
    if (!quiet) setLoading(true);
    const now = new Date();
    if (!isK) {
    business.fetchLedger().then(setLedger).catch(() => {});
    apiFetch<MonArgent>('/api/mon-argent').then(setMa).catch((e: unknown) => { if (/403|réservé/i.test(String((e as Error)?.message ?? e))) { setMaState(null); setMaDenied(true); } });
    business.fetchFinanceReport(now.getFullYear(), now.getMonth() + 1).then(r => setMonthCA(r.grossCA)).catch(() => {});
    }
    business.fetchBookings().then(r => setBks(r.bookings ?? [])).catch(() => {});
    apiFetch<{ events: CalEv[] }>('/api/calendar/all?actor=kouider').then(r => { const t = ymd(); setEvs((r.events ?? []).filter(e => e.source === 'fik' && evDay(e) === t)); }).catch(() => {});
    if (!isK) void loadNow();
    if (!quiet) setTick(x => x + 1);
    try { setD(await business.insightsToday()); } catch { setD(null); }
    finally { setLoading(false); }
  }, [isK, loadNow]);
  useEffect(() => { firstLoad(load); }, [load]);
  useFresh(load);
  // 20/12 : une tâche cochée ou un client traité plus bas → « Maintenant » et « Ta journée » suivent ; réglé depuis « Maintenant » → les cartes suivent
  useEffect(() => {
    if (isK) return;
    const changed = () => void loadNow(), refresh = () => { void loadNow(); setTick(x => x + 1); apiFetch<MonArgent>('/api/mon-argent').then(setMa).catch(() => {}); };
    window.addEventListener('dz:today:changed', changed); window.addEventListener('dz:today:refresh', refresh);
    return () => { window.removeEventListener('dz:today:changed', changed); window.removeEventListener('dz:today:refresh', refresh); };
  }, [isK, loadNow]);
  // Retour dans l'app (ou sur l'onglet) → la page se remet à jour toute seule (max 1 fois / 2 min)
  useEffect(() => {
    let last = Date.now();
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - last > 120_000) { last = Date.now(); void load(); } };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); };
  }, [load]);

  const due = d ? d.toCollect.reduce((s, x) => s + x.due, 0) : 0;
  const moves = d ? d.departures.length + d.returns.length : 0;
  const openTasks = tk.today.filter(x => !x.done).length, lateTasks = tk.late.length;
  // 06/12 : « 7 RDV » comptait les créneaux « Libre — RDV possibles », « Au lit », « temps famille » → seulement les vrais RDV
  const realEvs = (evs ?? []).filter(e => !FILLER.test(e.summary ?? '') && !(now?.algeria && BELGIAN.test(e.summary ?? ''))).length;
  // 20/12 : « Journée calme : rien de prévu » s'affichait un jour de travail avec 2 tâches en retard
  const hm = nowHM(), work = now?.day?.blocks.find(b => b.kind === 'work' && b.e > hm);
  const s = (n: number) => (n > 1 ? 's' : '');
  const summary = [work ? (work.s <= hm ? `Travail jusqu'à ${work.e.replace(':', 'h')}` : `Travail à ${work.s.replace(':', 'h')}`) : '', moves ? `${moves} voiture${s(moves)} qui bouge${moves > 1 ? 'nt' : ''}` : '', realEvs ? `${realEvs} RDV` : '',
    openTasks ? `${openTasks} tâche${s(openTasks)}` : '', lateTasks ? `${lateTasks} en retard` : '', due ? `${hide ? '••••' : money(due)} à encaisser` : '']
    .filter(Boolean).join(' · ') || (d && evs ? 'Rien de prévu aujourd\'hui.' : 'Une partie de ta journée n\'est pas chargée.');

  // En ce moment : voitures dehors (sans celles qui partent / rentrent aujourd'hui : elles sont déjà plus bas) + arrivées 7 j
  const t = ymd();
  const shownToday = new Set([...(d?.departures ?? []), ...(d?.returns ?? [])].map(x => x.id));
  const live = bks.filter(b => /^(confirmed|accepted|active)$/i.test(b.status ?? ''));
  const out = live.filter(b => b.start_date.slice(0, 10) <= t && b.end_date.slice(0, 10) >= t && !shownToday.has(b.id));
  const soon = live.filter(b => b.start_date.slice(0, 10) > t && dayN(t, b.start_date) <= 7).sort((a, b) => a.start_date.localeCompare(b.start_date));

  return (
    <Screen header={
      <PageHeader eyebrow={longDate()} title={`${hello()} ${isK ? getAssoc().name : 'Kouider'}`}
        subtitle={loading && !d ? 'Je prépare ta journée…' : summary}
        right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} busy={loading} />} />
    }>
      {loading && !d && (isK || !ma) ? <SkeletonCards count={4} /> : (
        <>
          {/* 27/11 : si /api/insights/today tombe, le reste de la page (argent, messages, tâches) s'affiche quand même */}
          {!d && !loading && <div className="dz-press" role="button" onClick={() => void load()} style={{ cursor: 'pointer', marginBottom: 14, padding: '10px 14px', borderRadius: 14, background: tone(T.warn, 0.1), border: `1px solid ${tone(T.warn, 0.35)}`, fontSize: 13.5, color: T.text }}>
            <Ico e="📡" /> Départs et retours pas chargés — <b>toucher pour réessayer</b></div>}
          {/* 20/12 : LA chose à faire (même moteur que le widget), puis l'argent, puis la journée */}
          {!isK && <FocusCard f={now?.focus ?? null} bad={nowBad} onRetry={() => void loadNow()} hide={hide} cash={full?.balances.cash ?? null} />}

          {!isK && now?.algeria && (
            <div className="dz-press" role="button" tabIndex={0} onClick={() => go('algerie')} style={{ ...glass(T.ok), borderRadius: 18, padding: '12px 14px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
              <IconTile i="flag" color={T.ok} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 600 }}>Mode Algérie</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 1 }}>Partenaires à voir et idées pour FIK</div></div>
              <Icon name="chevronRight" size={16} color={T.muted} />
            </div>)}

          {/* 27/11 soir : TOUT son cash (en main + chez Houari), chaque morceau nommé — privé (Kouider seulement), sinon l'ancienne carte */}
          {!isK && ma && (() => {
            const fm = (n: number) => (hide ? '•••• €' : money(n)), rec = ma.balances.aRecuperer ?? ledger?.toCollect ?? 0;
            const rows = [{ l: 'En main', v: fm(ma.balances.cash), to: 'argent' }, { l: 'Chez Houari', v: fm(rec), to: 'revenue' }];
            const eye = () => setHide(h => { try { localStorage.setItem('dz:argent:hide', h ? '0' : '1'); } catch { /* plein */ } return !h; });
            return (
              <div className="dz-press" onClick={() => go('argent')} role="button" tabIndex={0} aria-label="Mon argent, voir le détail" style={{ position: 'relative', overflow: 'hidden', borderRadius: 24, padding: '16px 18px', marginBottom: 14, cursor: 'pointer',
                background: 'radial-gradient(120% 90% at 100% 0%, rgba(34,211,238,0.34), transparent 52%), radial-gradient(110% 90% at 0% 100%, rgba(139,92,246,0.5), transparent 58%), linear-gradient(145deg, #2442ff 0%, #2a1878 100%)', boxShadow: '0 20px 38px -24px rgba(var(--dz-shadow-rgb),0.7)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'rgba(255,255,255,0.8)' }}>
                  <span style={{ flex: 1, fontSize: 13.5, fontWeight: 560 }}>Tout mon cash</span>
                  <button onClick={e => { e.stopPropagation(); eye(); }} aria-label={hide ? 'Montrer les montants' : 'Cacher les montants'} aria-pressed={hide} style={{ width: 44, height: 44, margin: '-10px -10px -10px 0', border: 'none', background: 'none', color: hide ? '#fff' : 'rgba(255,255,255,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><Icon name={hide ? 'lock' : 'eye'} size={19} /></button>
                </div>
                <div className="dz-num" style={{ fontFamily: T.display, fontSize: 40, fontWeight: 620, letterSpacing: '-0.05em', lineHeight: 1.05, color: '#ffffff', marginTop: 4 }}><CountUp value={fm(ma.balances.cash + rec)} /></div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8, marginTop: 14 }}>
                  {rows.map(x => (
                    <div key={x.l} role="button" tabIndex={0} onClick={e => { e.stopPropagation(); go(x.to); }} style={{ minWidth: 0, padding: '9px 12px', borderRadius: 14, background: 'rgba(8,10,40,0.28)' }}>
                      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)' }}>{x.l}</div>
                      <div className="dz-num" style={{ fontSize: 16.5, fontWeight: 650, color: '#fff', marginTop: 2, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}><CountUp value={x.v} /></div>
                    </div>
                  ))}
                </div>
                {(monthCA != null || ledger) && <div className="dz-num" style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 11, lineHeight: 1.4 }}>FIK{monthCA != null ? ` · CA du mois ${fm(monthCA)}` : ''}{ledger ? ` · gagné en tout ${fm(ledger.total)}` : ''}</div>}
              </div>);
          })()}
          {/* 27/11 Mon argent (privé, 403 pour un autre compte → caché) : snus +1 sans chercher la page */}
          {!isK && <MonArgentMini o={full} setO={setMa} />}
          {/* Carte argent (façon carte bancaire, à l'encre) : ce que je dois récupérer + CA du mois — pour les autres comptes */}
          {!isK && !ma && !maDenied && <div style={{ height: 170, borderRadius: 24, marginBottom: 14, background: 'linear-gradient(145deg, #2442ff 0%, #2a1878 100%)', opacity: loading ? 0.55 : 0.85, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 14 }}>{loading ? '' : 'Ton cash n\'est pas chargé pour le moment.'}</div>}
          {!isK && !ma && maDenied && <>
          <div className="dz-press" onClick={() => go('revenue')} role="button" style={{ position: 'relative', overflow: 'hidden', borderRadius: 28, padding: '20px 20px 18px', marginBottom: 18, cursor: 'pointer',
            background: 'radial-gradient(120% 90% at 100% 0%, rgba(34,211,238,0.42), transparent 52%), radial-gradient(110% 90% at 0% 100%, rgba(139,92,246,0.6), transparent 58%), linear-gradient(145deg, #2442ff 0%, #2a1878 100%)', boxShadow: '0 24px 44px -24px rgba(var(--dz-shadow-rgb),0.7)' }}>
            <div style={{ position: 'absolute', top: -70, right: -50, width: 220, height: 220, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.09)', pointerEvents: 'none' }} />
            <div style={{ position: 'absolute', top: -20, right: -100, width: 260, height: 260, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.06)', pointerEvents: 'none' }} />
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: 'rgba(255,255,255,0.75)' }}>À récupérer <span style={{ marginLeft: 'auto', fontSize: 12.5, fontWeight: 620, color: '#ffffff', background: 'rgba(255,255,255,0.14)', padding: '6px 12px', borderRadius: 99 }}>Détails ›</span></div>
            <div style={{ position: 'relative', fontFamily: T.display, fontSize: 52, fontWeight: 600, letterSpacing: '-0.055em', lineHeight: 1, color: '#ffffff', fontVariantNumeric: 'tabular-nums', marginTop: 10 }}><CountUp value={ledger ? money(ledger.toCollect) : '—'} /></div>
            <div style={{ position: 'relative', fontSize: 13, color: 'rgba(255,255,255,0.6)', marginTop: 6 }}>{ledger ? `${Math.round(ledger.toCollect * ledger.rate).toLocaleString('fr-FR')} DA` : ' '}</div>
            <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8, marginTop: 18, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,0.12)' }}>
              {[{ l: 'CA ce mois', v: monthCA != null ? money(monthCA) : '—', c: '#ffffff' }, { l: 'Gagné en tout', v: ledger ? money(ledger.total) : '—', c: '#ffffff' }, { l: 'Déjà récupéré', v: ledger ? money(ledger.collected) : '—', c: '#5fe0a8' }].map(x => (
                <div key={x.l} style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.55)', fontWeight: 600 }}>{x.l}</div>
                  <div style={{ fontFamily: T.display, fontSize: 17, fontWeight: 660, color: x.c, marginTop: 3, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}><CountUp value={x.v} /></div>
                </div>
              ))}
            </div>
          </div>

          </>}

          <DayCard d={d} evs={now?.algeria ? evs && evs.filter(e => !BELGIAN.test(e.summary ?? '')) : evs} tasks={tk.today} moves={tk.moves} day={isK ? null : now?.day} dayBad={!isK && nowBad} hide={!isK && hide} />

          {/* 27/11 À traiter : WhatsApp, TikTok, relances, réservations — avec les boutons (envoyer, dispo, complet, réécrire…) */}
          {!isK && <Bord tick={tick} hide={hide} />}
          {!isK && <InboxCard tick={tick} />}
          {isK && (
            <div className="dz-press" role="button" onClick={() => go('leads')} style={{ cursor: 'pointer', marginBottom: 18, padding: '14px 16px', borderRadius: 18, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', display: 'flex', alignItems: 'center', gap: 12, color: T.text }}>
              <IconTile i="inbox" size={38} />
              <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 15 }}>Demandes clients</div><div style={{ fontSize: 13, color: T.muted }}>{d && d.newDemands ? `${d.newDemands} nouvelle${d.newDemands > 1 ? 's' : ''} depuis hier` : 'WhatsApp, TikTok, site'}</div></div>
              <span style={{ color: T.muted, fontWeight: 620 }}>›</span>
            </div>
          )}

          {/* 27/11 Mes tâches : ce que je lui ai demandé de me rappeler (médecin, banque…) — cocher, demain, autre jour */}
          {isK && !getAssoc().open?.length && <div style={{ fontSize: 13.5, color: 'var(--dz-muted)', lineHeight: 1.45, margin: '0 4px 14px' }}>Ajoute un partenaire, une voiture ou un bien : les demandes et les chiffres arrivent ici.</div>}
          {isK ? <TachesFikCard tick={tick} /> : <TachesCard tick={tick} />}

          {/* 02/12 : pubs TikTok programmées (avant : seulement dans MONTAGE › Ma pub) */}
          {!isK && <PubsPrevuesCard tick={tick} />}

          {/* En ce moment : voitures dehors + arrivées des 7 prochains jours */}

          {(() => {
            if (!out.length && !soon.length) return null;
            return (
              <div style={{ marginBottom: 18 }}>
                <SectionTitle right={<Badge color={T.ok}>{out.length} dehors</Badge>}><Ico e="🚗" />En ce moment</SectionTitle>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {out.map(b => {
                    const tot = Math.max(1, dayN(b.start_date, b.end_date)), done = Math.min(tot, Math.max(0, dayN(b.start_date, t)));
                    const left = dayN(t, b.end_date);
                    return (
                      <div key={b.id} className="dz-press" role="button" onClick={() => openClient({ name: b.client_name, phone: b.client_phone })} style={{ ...glass(T.ok), borderRadius: 20, padding: 14, cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <Avatar name={b.client_name} color={T.ok} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 15.5, fontWeight: 620 }}>{b.client_name}</div>
                            <div style={{ fontSize: 13, color: T.muted }}>{b.cars?.name ?? 'Voiture'} · retour {shortD(b.end_date)}</div>
                          </div>
                          <Badge color={left <= 1 ? T.warn : T.ok}>{left <= 0 ? "Rend aujourd'hui" : left === 1 ? 'Rend demain' : `${left} j restants`}</Badge>
                        </div>
                        <div style={{ height: 6, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.053)', marginTop: 12, overflow: 'hidden' }}>
                          <div style={{ width: `${(done / tot) * 100}%`, height: '100%', borderRadius: 3, background: `linear-gradient(90deg, ${tone(T.ok, 0.5)}, ${T.ok})`, boxShadow: `0 0 10px ${tone(T.ok, 0.7)}` }} />
                        </div>
                        <div style={{ fontSize: 11.5, color: T.faint, marginTop: 5 }}>Jour {done} sur {tot}</div>
                      </div>
                    );
                  })}
                  {soon.map(b => (
                    <Row key={b.id} accent={T.accent} onClick={() => openClient({ name: b.client_name, phone: b.client_phone })}
                      left={<Avatar name={b.client_name} color={T.accent} />} title={b.client_name}
                      sub={<>Arrive {shortD(b.start_date)} · <span style={{ color: T.text }}>{b.cars?.name ?? ''}</span></>}
                      right={<Badge color={T.accent}>dans {dayN(t, b.start_date)} j</Badge>} />
                  ))}
                </div>
              </div>
            );
          })()}

          {!isK && <MeCard key={tick} />}

          {/* 20/12 : un seul bloc de raccourcis (avant : 3 tuiles + 4 ronds de styles différents). Karim garde ses 4 pages. */}
          <SectionTitle>Raccourcis</SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', rowGap: 14, columnGap: 4, marginBottom: 22 }}>
            {([['calendar', 'Locations', 'bookings'], ['users', 'Clients', 'clients'], ['car', 'Parc', 'fleet'], ['calc', 'Devis', 'devis'],
              ...(!isK && ma ? [['layers', 'Stock', 'stocksnus'], ['tag', 'Achat-revente', 'flip'], ['compass', 'Mon analyse', 'analyse'], ['plane', 'Voyages', 'voyages']] : [])] as Array<[string, string, string]>).map(([i, l, p]) => (
              <button key={p} onClick={() => go(p)} className="dz-press" style={{ background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer', fontFamily: T.font, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, color: T.text, minWidth: 0 }}>
                <span style={{ width: 52, height: 52, borderRadius: 17, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)' }}><Icon name={i} size={22} /></span>
                <span style={{ fontSize: 12, fontWeight: 560, color: T.muted, textAlign: 'center', lineHeight: 1.2 }}>{l}</span>
              </button>
            ))}
          </div>

          {/* 27/11 : agenda, départs, retours, à encaisser → carte « Ta journée » en haut ; résas à confirmer → « À traiter » */}
          {isK && d && d.pendingBookings > 0 && (
            <div className="dz-press" role="button" onClick={() => go('leads')} style={{ cursor: 'pointer', marginBottom: 18, padding: '12px 14px', borderRadius: 14, background: tone(T.warn, 0.1), border: `1px solid ${tone(T.warn, 0.35)}`, fontSize: 14, color: T.text, lineHeight: 1.4 }}>
              <Ico e="⏳" /> <b>{d.pendingBookings} réservation{d.pendingBookings > 1 ? 's' : ''}</b> en attente de confirmation — <b>ouvrir Demandes ›</b>
            </div>
          )}
        </>
      )}
    </Screen>
  );
}
