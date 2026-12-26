import { useState, useEffect, useMemo } from 'react';
import { business, apiFetch, getSimActor, type Booking } from '../../services/api.ts';
import { SkeletonCards } from '../ui/Premium.tsx';
import { T, tone, Screen, PageHeader, HeadBtn, Segmented, Badge, Btn, Sheet, Field, Toggle, inputStyle as kitInput } from '../ui/Kit.tsx';
import { Panel, List, Item, IconTile, StatStrip, Pill } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { firstLoad, useLive, isQuiet } from '../ui/live.ts';

type Source = 'fik' | 'kouider' | 'houari';
type Filter = 'all' | Source;

interface CalEvent {
  id?: string;
  summary: string;
  description?: string;
  start: { dateTime?: string; date?: string };
  end:   { dateTime?: string; date?: string };
  source: Source;
  routine?: boolean;   // planning de vie : affiché, jamais compté comme un rendez-vous
}

const SOURCE_COL: Record<Source, string> = { fik: T.accent, kouider: T.ok, houari: T.violet };
const SOURCE_LABEL: Record<Source, string> = { fik: 'FIK', kouider: 'Kouider', houari: 'Houari' };
const STATUS_COL: Record<string, string> = { CONFIRMED: T.ok, PENDING: T.warn, ACTIVE: T.accent, COMPLETED: T.faint, REJECTED: T.bad };
const STATUS_FR: Record<string, string> = { CONFIRMED: 'Confirmée', PENDING: 'En attente', ACTIVE: 'En cours', COMPLETED: 'Terminée', REJECTED: 'Refusée' };
const stKey = (s: string) => (s ?? '').toUpperCase();

const DAY_LABELS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MONTH_FR   = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

// Format une Date en YYYY-MM-DD dans le fuseau LOCAL (jamais toISOString = UTC,
// qui décale d'un jour en Algérie UTC+1). Source unique de vérité des jours.
function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Parse une date-only "YYYY-MM-DD" en minuit LOCAL (new Date(str) la lirait en UTC).
function parseYmd(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function eventDate(e: CalEvent): string {
  return (e.start.dateTime ?? e.start.date ?? '').slice(0, 10);
}

function fmtTime(e: CalEvent): string {
  if (!e.start.dateTime) return 'Journée';
  const d = new Date(e.start.dateTime);
  return `${String(d.getHours()).padStart(2,'0')}h${String(d.getMinutes()).padStart(2,'0')}`;
}

export default function CalendarScreen() {
  const actor = getSimActor();

  const [bookings, setBookings]     = useState<Booking[]>([]);
  const [calEvents, setCalEvents]   = useState<CalEvent[]>([]);
  const [loading, setLoading]       = useState(true);
  const [selected, setSelected]     = useState<string | null>(() => isoDate(new Date()));
  const [viewDate, setViewDate]     = useState(new Date());
  const [filter, setFilter]         = useState<Filter>('all');
  const [showAdd, setShowAdd]       = useState(false);
  const [addForm, setAddForm]       = useState({ title: '', date: '', time: '09:00', duration: '1', calendar: (actor === 'houari' ? 'houari' : actor === 'karim' ? 'fik' : 'kouider') as 'fik' | 'kouider' | 'houari', allDay: false });
  const [addSaving, setAddSaving]   = useState(false);
  const [toast, setToast]           = useState<string | null>(null);

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 2500); };

  const today = useMemo(() => isoDate(new Date()), []);

  const tabs: Array<{ id: Filter; label: string; col: string }> = useMemo(() => {
    const base: Array<{ id: Filter; label: string; col: string }> = [
      { id: 'all',     label: 'Tout',    col: T.text },
      { id: 'fik',     label: 'FIK',     col: SOURCE_COL.fik },
      { id: 'houari',  label: 'Houari',  col: SOURCE_COL.houari },
    ];
    if (actor === 'kouider') {
      base.splice(2, 0, { id: 'kouider', label: 'Kouider', col: SOURCE_COL.kouider });
    }
    if (actor === 'karim') return base.filter(x => x.id !== 'houari');   // 29/11 (6) : Karim = agenda FIK seulement
    return base;
  }, [actor]);

  const load = async () => {
    if (!isQuiet()) setLoading(true);
    try {
      const [bkRes, gcRes] = await Promise.all([
        business.fetchBookings(),
        apiFetch<{ events: CalEvent[] }>(`/api/calendar/all?actor=${actor}`),
      ]);
      setBookings(bkRes.bookings ?? []);
      setCalEvents(gcRes.events ?? []);
    } catch {
      setBookings([]);
      setCalEvents([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { firstLoad(load); }, []);
  useLive(load);

  const year      = viewDate.getFullYear();
  const month     = viewDate.getMonth();
  const monthStart   = new Date(year, month, 1);
  const daysInMonth  = new Date(year, month + 1, 0).getDate();
  const startDow     = (monthStart.getDay() + 6) % 7;

  // booking dots by day (Supabase)
  const bookingsByDay = useMemo(() => {
    const map: Record<string, Booking[]> = {};
    for (const b of bookings) {
      if (b.status === 'REJECTED') continue;
      const cur = parseYmd(b.start_date);
      const end = parseYmd(b.end_date);
      while (cur <= end) {
        const k = isoDate(cur);
        (map[k] ??= []).push(b);
        cur.setDate(cur.getDate() + 1);
      }
    }
    return map;
  }, [bookings]);

  // Google Calendar events by day
  const gcByDay = useMemo(() => {
    const map: Record<string, CalEvent[]> = {};
    for (const e of calEvents) {
      const k = eventDate(e);
      if (k) (map[k] ??= []).push(e);
    }
    return map;
  }, [calEvents]);

  const filteredGcByDay = useMemo(() => {
    if (filter === 'all') return gcByDay;
    const map: Record<string, CalEvent[]> = {};
    for (const [day, evts] of Object.entries(gcByDay)) {
      const f = evts.filter(e => e.source === filter);
      if (f.length) map[day] = f;
    }
    return map;
  }, [gcByDay, filter]);

  const cells: Array<{ day: number | null; iso: string | null }> = [];
  for (let i = 0; i < startDow; i++) cells.push({ day: null, iso: null });
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, iso: isoDate(new Date(year, month, d)) });
  }

  const selectedBookings = selected ? (bookingsByDay[selected] ?? []) : [];
  const selectedGc = selected
    ? (filter === 'all' ? (gcByDay[selected] ?? []) : (filteredGcByDay[selected] ?? []))
    : [];

  const prevMonth = () => setViewDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  const nextMonth = () => setViewDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1));

  const handleAddSubmit = async () => {
    if (!addForm.title || !addForm.date) return;
    setAddSaving(true);
    try {
      let startDateTime: string;
      let endDateTime: string;
      if (addForm.allDay) {
        startDateTime = addForm.date;
        const next = parseYmd(addForm.date); next.setDate(next.getDate() + 1);
        endDateTime   = isoDate(next);   // Google : fin d'une journée entière = le lendemain
      } else {
        startDateTime = `${addForm.date}T${addForm.time}:00`;
        // 20/12 : la fin partait en heure de Londres (RDV de 9 h à 9 h) → même calcul que le début, en heure écrite
        const endMs   = Date.parse(`${startDateTime}Z`) + (parseFloat(addForm.duration.replace(',', '.')) || 1) * 3600_000;
        endDateTime   = new Date(endMs).toISOString().slice(0, 19);
      }
      const r = await apiFetch<{ success: boolean }>('/api/calendar/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          calendar: addForm.calendar,
          title: addForm.title,
          startDateTime,
          endDateTime,
          allDay: addForm.allDay,
        }),
      });
      if (!r.success) throw new Error('Google n\'a pas enregistré l\'événement');
      setShowAdd(false);
      setAddForm({ title: '', date: '', time: '09:00', duration: '1', calendar: actor === 'houari' ? 'houari' : actor === 'karim' ? 'fik' : 'kouider', allDay: false });
      showToast('✅ Événement ajouté');
      void load();
    } catch {
      showToast('❌ Erreur lors de l\'ajout');
    } finally {
      setAddSaving(false);
    }
  };

  const dayTitle = (iso: string) => {
    const s = parseYmd(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    return (iso === today ? "Aujourd'hui · " : '') + s.charAt(0).toUpperCase() + s.slice(1);
  };
  const shortD = (x: string) => parseYmd(x).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const pfx = `${year}-${String(month + 1).padStart(2, '0')}`;
  const countSt = (st: string) => bookings.filter(b => stKey(b.status) === st && (b.start_date.startsWith(pfx) || b.end_date.startsWith(pfx))).length;
  const monthEvents = calEvents.filter(e => !e.routine && eventDate(e).startsWith(pfx)).length;
  const monthBks = bookings
    .filter(b => stKey(b.status) !== 'REJECTED' && (b.start_date.slice(0, 7) === pfx || b.end_date.slice(0, 7) === pfx || (b.start_date <= `${pfx}-31` && b.end_date >= `${pfx}-01`)))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const showBookings = filter === 'all' || filter === 'fik';
  const navBtn = { width: 34, height: 34, borderRadius: 10, border: '1px solid var(--dz-card-line)', background: 'var(--dz-track)', color: T.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } as const;

  const BookingItem = ({ b, onClick }: { b: Booking; onClick?: () => void }) => {
    const col = STATUS_COL[stKey(b.status)] ?? T.faint;
    const sd = parseYmd(b.start_date);
    return (
      <Item onClick={onClick}
        lead={<div style={{ width: 42, height: 46, borderRadius: 12, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--dz-track)', border: '1px solid var(--dz-card-line)' }}>
          <span style={{ fontFamily: T.mono, fontSize: 11, letterSpacing: '0.06em', color: col, textTransform: 'uppercase' }}>{sd.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}</span>
          <span className="dz-num" style={{ fontSize: 17, fontWeight: 650, letterSpacing: '-0.03em', lineHeight: 1.1 }}>{sd.getDate()}</span>
        </div>}
        title={b.client_name} sub={`${b.cars?.name ?? '—'} · ${shortD(b.start_date)} → ${shortD(b.end_date)}`}
        right={<Badge color={col}>{STATUS_FR[stKey(b.status)] ?? b.status}</Badge>} />
    );
  };
  const weeks = Math.ceil(cells.length / 7);
  const dayItems = [
    ...selectedGc.map((e, idx) => ({ k: `g${e.id ?? idx}`, time: fmtTime(e), sort: e.start.dateTime ?? '', col: SOURCE_COL[e.source], title: e.summary, sub: e.description, tag: SOURCE_LABEL[e.source] })),
    ...(showBookings ? selectedBookings.map(b => {
      const st = b.start_date.slice(0, 10) === selected, en = b.end_date.slice(0, 10) === selected;
      return { k: `b${b.id}`, time: st ? 'Départ' : en ? 'Retour' : 'En cours', sort: st || en ? '0' : '~', col: STATUS_COL[stKey(b.status)] ?? T.faint, title: `${b.client_name}`, sub: `${b.cars?.name ?? '—'} · ${shortD(b.start_date)} → ${shortD(b.end_date)}`, tag: STATUS_FR[stKey(b.status)] ?? b.status };
    }) : []),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  return (
    <Screen toast={toast ?? ''} header={<>
      <PageHeader eyebrow={actor === "kouider" ? "FIK · perso · Houari" : "Agenda partagé"} title="Agenda" compact
        subtitle={loading ? 'Chargement…' : `${monthBks.length} location${monthBks.length > 1 ? "s" : ""} · ${monthEvents} rendez-vous en ${MONTH_FR[month].toLowerCase()}`}
        right={<div style={{ display: 'flex', gap: 8 }}>
          <HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} busy={loading} />
          <button onClick={() => { setAddForm(f => ({ ...f, date: selected ?? today })); setShowAdd(true); }} aria-label="Ajouter" style={{ width: 44, height: 44, borderRadius: 14, border: 'none', background: T.ink, color: T.onInk, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" size={20} stroke={2.2} /></button>
        </div>} />
      <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '0 16px 12px' }}>
        {tabs.map(t => <Pill key={t.id} on={filter === t.id} onClick={() => setFilter(t.id)}>{t.id !== 'all' && <span style={{ width: 7, height: 7, borderRadius: 4, background: t.col }} />}{t.label}</Pill>)}
      </div>
    </>}>
      {/* Mois */}
      <Panel pad={14}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, padding: '0 2px' }}>
          <div style={{ flex: 1, fontSize: 16, fontWeight: 600, letterSpacing: '-0.02em' }}>{MONTH_FR[month]} <span style={{ color: T.muted, fontWeight: 500 }}>{year}</span></div>
          {(selected !== today || month !== new Date().getMonth()) && <button onClick={() => { setSelected(today); setViewDate(new Date()); }} style={{ ...navBtn, width: 'auto', padding: '0 12px', fontSize: 13, fontWeight: 600, color: T.text, fontFamily: T.font }}>Aujourd'hui</button>}
          <button onClick={prevMonth} aria-label="Mois précédent" style={navBtn}><Icon name="chevronLeft" size={17} stroke={2.2} /></button>
          <button onClick={nextMonth} aria-label="Mois suivant" style={navBtn}><Icon name="chevronRight" size={17} stroke={2.2} /></button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', marginBottom: 4 }}>
          {DAY_LABELS.map((l, i) => <div key={i} style={{ textAlign: 'center', fontFamily: T.mono, fontSize: 11, color: i >= 5 ? T.faint : T.muted, padding: '2px 0 6px' }}>{l}</div>)}
        </div>
        {loading && !bookings.length ? <SkeletonCards count={1} height={250} /> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', gridTemplateRows: `repeat(${weeks}, 54px)`, rowGap: 2 }}>
            {cells.map((cell, i) => {
              if (!cell.day || !cell.iso) return <div key={i} />;
              const bks    = showBookings ? (bookingsByDay[cell.iso] ?? []) : [];
              const gcEvts = filteredGcByDay[cell.iso] ?? [];
              const isToday = cell.iso === today;
              const isSel   = cell.iso === selected;
              const dow = i % 7;
              const bars = bks.slice(0, 2).map(bk => ({ id: bk.id, col: STATUS_COL[stKey(bk.status)] ?? T.faint,
                st: bk.start_date.slice(0, 10) === cell.iso || dow === 0 || cell.day === 1, en: bk.end_date.slice(0, 10) === cell.iso || dow === 6 || cell.day === daysInMonth }));
              const gcDots = [...new Set(gcEvts.map(e => SOURCE_COL[e.source]))].slice(0, 3);
              return (
                <button key={cell.iso} onClick={() => setSelected(cell.iso)} style={{ position: 'relative', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: T.font, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', paddingTop: 3 }}>
                  <span className="dz-num" style={{ width: 32, height: 32, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: isSel || isToday ? 650 : 500, letterSpacing: '-0.02em',
                    background: isSel ? T.ink : 'transparent', color: isSel ? T.onInk : isToday ? T.accent : dow >= 5 ? T.muted : T.text, boxShadow: isToday && !isSel ? `inset 0 0 0 1.5px ${tone(T.accent, 0.7)}` : 'none' }}>{cell.day}</span>
                  {bars.map((b, bi) => <span key={b.id} style={{ position: 'absolute', bottom: 7 + bi * 6, left: b.st ? 6 : 0, right: b.en ? 6 : 0, height: 4, background: tone(b.col, 0.8), borderRadius: `${b.st ? 2 : 0}px ${b.en ? 2 : 0}px ${b.en ? 2 : 0}px ${b.st ? 2 : 0}px` }} />)}
                  {gcDots.length > 0 && <span style={{ position: 'absolute', bottom: 8 + bars.length * 6, display: 'flex', gap: 2.5 }}>{gcDots.map((c, di) => <span key={di} style={{ width: 4, height: 4, borderRadius: 2, background: c }} />)}</span>}
                </button>
              );
            })}
          </div>
        )}
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 10, paddingTop: 12, borderTop: '1px solid var(--dz-line)' }}>
          {([['Confirmée', T.ok, 'bar'], ['En cours', T.accent, 'bar'], ['En attente', T.warn, 'bar'], ...((Object.entries(SOURCE_COL) as Array<[Source, string]>).filter(([k]) => actor !== 'karim' || k === 'fik').map(([k, c]) => [SOURCE_LABEL[k], c, 'dot']))] as Array<[string, string, string]>).map(([l, c, k]) => (
            <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: T.muted }}><span style={k === 'bar' ? { width: 12, height: 4, borderRadius: 2, background: c } : { width: 5, height: 5, borderRadius: 3, background: c }} />{l}</span>
          ))}
        </div>
      </Panel>

      {/* Programme du jour */}
      {selected && <>
        <div style={{ padding: '14px 4px 10px' }}>
          <div style={{ fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: selected === today ? T.accent : T.muted }}>{selected === today ? "Aujourd'hui" : 'Programme'}{dayItems.length ? ` · ${dayItems.length} élément${dayItems.length > 1 ? 's' : ''}` : ''}</div>
          <div style={{ fontFamily: T.display, fontSize: 20, fontWeight: 600, letterSpacing: '-0.03em', marginTop: 5 }}>{dayTitle(selected).replace("Aujourd'hui · ", '')}</div>
        </div>
        {dayItems.length === 0 ? (
          <Panel><div style={{ display: 'flex', alignItems: 'center', gap: 12, color: T.muted, fontSize: 14 }}><IconTile i="calendar" color={T.muted} size={36} />Rien de prévu ce jour-là.</div></Panel>
        ) : (
          <List>
            {dayItems.map(it => (
              <div key={it.k} style={{ display: 'flex', alignItems: 'stretch', gap: 12, padding: '13px 14px' }}>
                <span className="dz-num" style={{ width: 58, flexShrink: 0, fontFamily: T.mono, fontSize: 11.5, color: T.muted, paddingTop: 2, whiteSpace: 'nowrap' }}>{it.time}</span>
                <span style={{ width: 3, borderRadius: 2, background: it.col, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 560, letterSpacing: '-0.015em' }}>{it.title}</div>
                  {it.sub && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.sub}</div>}
                </div>
                <span style={{ alignSelf: 'center', fontSize: 11.5, fontWeight: 600, color: it.col, whiteSpace: 'nowrap' }}>{it.tag}</span>
              </div>
            ))}
          </List>
        )}
      </>}

      {!loading && <>
        <div style={{ padding: '14px 4px 8px', fontSize: 13, fontWeight: 560, letterSpacing: '-0.005em', color: T.muted }}>Ce mois-ci</div>
        <StatStrip items={[
          { label: 'Confirmées', value: countSt('CONFIRMED'), color: T.ok },
          { label: 'Attente', value: countSt('PENDING'), color: countSt('PENDING') ? T.warn : undefined },
          { label: 'En cours', value: countSt('ACTIVE') },
          { label: 'RDV', value: monthEvents },
        ]} />
        {showBookings && monthBks.length > 0 && (
          <List title="Locations du mois">
            {monthBks.map(b => <BookingItem key={b.id} b={b} onClick={() => setSelected(b.start_date.slice(0, 10))} />)}
          </List>
        )}
      </>}

      {/* Nouvel événement */}
      {showAdd && (
        <Sheet title="Nouvel événement" onClose={() => setShowAdd(false)} footer={<>
          <Btn variant="ghost" onClick={() => setShowAdd(false)} style={{ flex: 1 }}>Annuler</Btn>
          <Btn variant="primary" onClick={() => void handleAddSubmit()} disabled={addSaving || !addForm.title || !addForm.date} style={{ flex: 2 }}>{addSaving ? 'Ajout…' : 'Ajouter à l\'agenda'}</Btn>
        </>}>
          <Field label="Agenda">
            <Segmented<'fik' | 'kouider' | 'houari'> value={addForm.calendar} onChange={cal => setAddForm(f => ({ ...f, calendar: cal }))}
              items={(actor === 'karim' ? (['fik'] as const) : (['fik', actor === 'houari' ? 'houari' : 'kouider'] as const)).map(c => ({ id: c, label: SOURCE_LABEL[c] }))} />
          </Field>
          <Field label="Titre"><input type="text" placeholder="Ex. Livraison Clio à l'aéroport" value={addForm.title} onChange={e => setAddForm(f => ({ ...f, title: e.target.value }))} style={kitInput} /></Field>
          <Field label="Date"><input type="date" value={addForm.date} onChange={e => setAddForm(f => ({ ...f, date: e.target.value }))} style={{ ...kitInput, colorScheme: 'dark' }} /></Field>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>Toute la journée</span>
            <Toggle on={addForm.allDay} onChange={() => setAddForm(f => ({ ...f, allDay: !f.allDay }))} colorOff={T.faint} />
          </div>
          {!addForm.allDay && (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
              <Field label="Heure"><input type="time" value={addForm.time} onChange={e => setAddForm(f => ({ ...f, time: e.target.value }))} style={{ ...kitInput, colorScheme: 'dark' }} /></Field>
              <Field label="Durée (heures)"><input inputMode="decimal" type="number" min="0.5" max="24" step="0.5" value={addForm.duration} onChange={e => setAddForm(f => ({ ...f, duration: e.target.value }))} style={kitInput} /></Field>
            </div>
          )}
        </Sheet>
      )}
    </Screen>
  );
}
