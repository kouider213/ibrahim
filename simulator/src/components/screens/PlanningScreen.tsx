import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, getSimActor } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, SectionTitle, Btn, Sheet, Field, inputStyle, Badge, Empty, Card, Kpi, KpiGrid, money, HeadBtn } from '../ui/Kit.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// PLANNING HAUTE SAISON (01/12) : chaque voiture sur une ligne, chaque jour en colonne. Doubles réservations en rouge,
// paiement de chaque location (vert payé / orange acompte / gris rien), hors dispo hachuré, trous, remplissage par jour,
// prévision du chiffre, fiches à compléter, voitures libres sur des dates (pour Kouider seulement), liste d'attente.
// Données : GET /api/planning (compte Kouider seulement).

type PayState = 'payé' | 'acompte' | 'rien';
interface Segment { id: string; client: string; phone: string | null; start: string; end: string; days: number; pay: PayState; due: number; acompte: number; conflict: boolean; hors?: boolean; note?: string }
interface Row { car: { id: string; name: string; available?: boolean | null; resale_price?: number | null }; segments: Segment[]; bookedDays: number; gaps: Array<{ from: string; to: string; days: number }> }
interface Wait { id: string; name: string; phone?: string; from: string; to: string; want?: string }
interface Planning {
  from: string; to: string; days: string[]; rows: Row[];
  fill: Array<{ d: string; pct: number; busy: number; cars: number; moves: number }>;
  conflicts: Array<{ car: string; a: string; b: string; from: string; to: string }>;
  turnarounds: Array<{ d: string; car: string; out: string; in: string }>;
  heavyDays: Array<{ d: string; arrivals: string[]; returns: string[] }>;
  incomplete: Array<{ id: string; client: string; car: string; start: string; missing: string[] }>;
  forecast: { ca: number; profit: number; owners: number; due: number; bookings: number; missingPrice: number; byMonth: Array<{ m: string; ca: number; profit: number }> };
  waitlist: Wait[];
}

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const WD = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const wd = (d: string) => WD[new Date(`${d}T12:00:00Z`).getUTCDay()];
const PAY: Record<PayState, string> = { 'payé': T.ok, acompte: T.warn, rien: '#8a8f98' };
const CELL = 30, NAME_W = 96;

export default function PlanningScreen() {
  const [p, setP] = useState<Planning | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState('');
  const [sel, setSel] = useState<{ seg: Segment; car: string } | null>(null);
  const [free, setFree] = useState<{ from: string; to: string; cars: Array<{ name: string; price: number | null; margin: number }> | null }>({ from: '', to: '', cars: null });
  const [wait, setWait] = useState<{ open: boolean; name: string; phone: string; from: string; to: string; want: string }>({ open: false, name: '', phone: '', from: '', to: '', want: '' });
  const [owner, setOwner] = useState<string | null>(null);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const load = useCallback(() => {
    apiFetch<Planning>('/api/planning').then(x => { setP(x); setErr(''); }).catch(e => setErr(errMsg(e)));
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

  const post = async (path: string, body: object, label: string) => {
    setBusy(label);
    try { const r = await apiFetch<{ message?: string }>(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }); say(r.message?.split('\n')[0] ?? 'Fait'); load(); }
    catch (e) { say(errMsg(e)); }
    finally { setBusy(''); }
  };

  const avg = useMemo(() => p && p.fill.length ? Math.round(p.fill.reduce((s, x) => s + x.pct, 0) / p.fill.length) : 0, [p]);
  const gaps = useMemo(() => p ? p.rows.flatMap(r => r.gaps.filter(g => g.days >= 3).map(g => ({ car: r.car.name, ...g }))).sort((a, b) => a.from.localeCompare(b.from)) : [], [p]);
  const anyBooking = !!p?.rows.some(r => r.segments.some(s => !s.hors));

  const header = <PageHeader eyebrow="Haute saison" title="Planning" subtitle={p ? `${dm(p.from)} → ${dm(p.to)} · ${p.rows.filter(r => r.car.available !== false).length} voitures` : 'Chaque voiture, chaque jour'}
    right={<HeadBtn icon="↻" label="Actualiser" onClick={load} />} />;
  if (err) return <Screen header={header}><Empty icon="⚠️" title="Planning indisponible" text={err} action={<Btn onClick={load}>Réessayer</Btn>} /></Screen>;
  if (!p) return <Screen header={header}><SkeletonCards /></Screen>;

  return (
    <Screen header={header} toast={toast}>
      {/* 7 + 12 : remplissage et prévision */}
      <KpiGrid>
        <Kpi value={`${avg} %`} label="Remplissage moyen" color={avg >= 80 ? T.ok : avg >= 40 ? T.warn : T.bad} sub={(n => (n ? `${n} jour${n > 1 ? 's' : ''} complet${n > 1 ? 's' : ''}` : 'aucun jour complet'))(p.fill.filter(f => f.pct >= 100).length)} />
        <Kpi value={money(p.forecast.ca)} label="Chiffre prévu" sub={`${p.forecast.bookings} location${p.forecast.bookings > 1 ? 's' : ''}`} />
        <Kpi value={money(p.forecast.profit)} label="Bénéfice FIK prévu" color={T.ok} />
        <Kpi value={money(p.forecast.due)} label="Encore à encaisser" color={p.forecast.due > 0 ? T.warn : T.ok} sub={p.forecast.missingPrice ? `${p.forecast.missingPrice} sans prix` : undefined} />
      </KpiGrid>

      {!anyBooking && (
        <Card accent={T.warn} style={{ marginTop: 12 }}>
          <b>Aucune location enregistrée sur la saison.</b>
          <div style={{ color: T.muted, fontSize: 13, marginTop: 6 }}>Si tu as déjà des clients, écris-les à Dzaryx en une ligne chacun, par exemple :<br /><code>Duster 18-25/12 Samir 0661… 35 €</code><br />Le planning, le chiffre et l'Excel du mois deviendront justes.</div>
        </Card>
      )}

      {/* 5 + 10 + 11 + 13 : alertes */}
      {(p.conflicts.length > 0 || p.heavyDays.length > 0 || p.turnarounds.length > 0 || p.incomplete.length > 0) && <>
        <SectionTitle>À surveiller</SectionTitle>
        {p.conflicts.map((c, i) => <Card key={`c${i}`} accent={T.bad} style={{ marginBottom: 8 }}>🚨 <b>{c.car}</b> réservée deux fois : {c.a} et {c.b} ({dm(c.from)} → {dm(c.to)})</Card>)}
        {p.heavyDays.map(h => <Card key={`h${h.d}`} accent={T.warn} style={{ marginBottom: 8 }}>🧳 <b>{dm(h.d)}</b> : {h.arrivals.length} arrivée{h.arrivals.length > 1 ? 's' : ''}, {h.returns.length} retour{h.returns.length > 1 ? 's' : ''} à l'aéroport → prévois de l'aide</Card>)}
        {p.turnarounds.map((t, i) => <Card key={`t${i}`} style={{ marginBottom: 8 }}>⚡ <b>{dm(t.d)}</b> · {t.car} : rendue par {t.out}, reprise par {t.in} le même jour</Card>)}
        {p.incomplete.map(x => <Card key={`i${x.id}`} style={{ marginBottom: 8 }}>✏️ <b>{x.client}</b> ({x.car}, {dm(x.start)}) : manque {x.missing.join(', ')}</Card>)}
      </>}

      {/* 2 + 9 + 16 : la grille */}
      <SectionTitle right={<span style={{ display: 'flex', gap: 6 }}><Badge color={T.ok}>payé</Badge><Badge color={T.warn}>acompte</Badge><Badge color="#8a8f98">rien</Badge></span>}>Voitures × jours</SectionTitle>
      <div style={{ overflowX: 'auto', border: `1px solid ${T.line}`, borderRadius: 14, background: T.surface }}>
        <div style={{ width: NAME_W + p.days.length * CELL, position: 'relative' }}>
          <div style={{ display: 'flex', position: 'sticky', top: 0, background: T.surface, zIndex: 2 }}>
            <div style={{ width: NAME_W, flexShrink: 0, position: 'sticky', left: 0, background: T.surface, zIndex: 3 }} />
            {p.days.map(d => (
              <div key={d} style={{ width: CELL, flexShrink: 0, textAlign: 'center', fontSize: 11, color: d.slice(8) === '01' ? T.text : T.muted, borderLeft: d.slice(8) === '01' ? `2px solid ${T.lineStrong}` : undefined, padding: '4px 0' }}>
                <div>{wd(d)}</div><b style={{ fontSize: 11 }}>{Number(d.slice(8))}</b>
              </div>
            ))}
          </div>
          {/* remplissage du jour */}
          <div style={{ display: 'flex', borderTop: `1px solid ${T.line}` }}>
            <div style={{ width: NAME_W, flexShrink: 0, fontSize: 11, color: T.muted, padding: '4px 8px', position: 'sticky', left: 0, background: T.surface, zIndex: 1 }}>Rempli</div>
            {p.fill.map(f => <div key={f.d} title={`${f.busy}/${f.cars}`} style={{ width: CELL, flexShrink: 0, textAlign: 'center', fontSize: 11, fontWeight: 620, padding: '4px 0', color: f.pct >= 100 ? '#fff' : T.text, background: f.pct >= 100 ? T.bad : tone(T.accent, Math.min(0.6, f.pct / 160)) }}>{f.pct}</div>)}
          </div>
          {p.rows.map(r => {
            const off = r.car.available === false;
            return (
              <div key={r.car.id} style={{ display: 'flex', borderTop: `1px solid ${T.line}`, height: 34, position: 'relative', opacity: off ? 0.45 : 1 }}>
                <div style={{ width: NAME_W, flexShrink: 0, fontSize: 11.5, fontWeight: 620, padding: '0 8px', display: 'flex', alignItems: 'center', position: 'sticky', left: 0, background: T.surface, zIndex: 1, overflow: 'hidden', whiteSpace: 'nowrap' }}>{r.car.name}</div>
                {r.segments.map(s => {
                  const a = Math.max(0, p.days.indexOf(s.start) >= 0 ? p.days.indexOf(s.start) : s.start < p.from ? 0 : -1);
                  const endIdx = p.days.indexOf(s.end) >= 0 ? p.days.indexOf(s.end) : s.end >= p.to ? p.days.length : -1;
                  if (endIdx <= a || a < 0) return null;
                  const color = s.hors ? '#6b7280' : s.conflict ? T.bad : PAY[s.pay];
                  return (
                    <button key={s.id} onClick={() => setSel({ seg: s, car: r.car.name })} title={`${s.client} ${dm(s.start)} → ${dm(s.end)}`}
                      style={{ position: 'absolute', left: NAME_W + a * CELL + 1, width: (endIdx - a) * CELL - 2, top: 5, height: 24, borderRadius: 7, border: s.conflict ? `2px solid ${T.bad}` : 'none', cursor: 'pointer',
                        background: s.hors ? `repeating-linear-gradient(45deg, ${tone(color, 0.35)} 0 6px, ${tone(color, 0.15)} 6px 12px)` : tone(color, 0.85), color: '#fff', fontSize: 11, fontWeight: 620, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', padding: '0 6px', textAlign: 'left' }}>
                      {s.hors ? 'hors dispo' : s.client.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* 6 : trous */}
      {anyBooking && gaps.length > 0 && <>
        <SectionTitle>Trous à remplir (3 jours et +)</SectionTitle>
        {gaps.slice(0, 15).map((g, i) => <Card key={i} style={{ marginBottom: 6 }} pad={12}>🕳️ <b>{g.car}</b> libre du {dm(g.from)} au {dm(g.to)} · {g.days} j</Card>)}
      </>}

      {/* 18 : voitures libres sur des dates (pour Kouider) */}
      <SectionTitle>Qui est libre ?</SectionTitle>
      <Card>
        <div style={{ display: 'flex', gap: 8 }}>
          <input aria-label="Arrivée" type="date" value={free.from} onChange={e => setFree({ ...free, from: e.target.value, cars: null })} style={{ ...inputStyle, flex: 1 }} />
          <input aria-label="Retour" type="date" value={free.to} onChange={e => setFree({ ...free, to: e.target.value, cars: null })} style={{ ...inputStyle, flex: 1 }} />
        </div>
        <Btn style={{ marginTop: 8, width: '100%' }} disabled={!free.from || !free.to || free.to <= free.from || busy === 'free'} onClick={async () => {
          setBusy('free');
          try { const r = await apiFetch<{ cars: Array<{ name: string; price: number | null; margin: number }> }>(`/api/planning/libres?from=${free.from}&to=${free.to}`); setFree(f => ({ ...f, cars: r.cars })); }
          catch (e) { say(errMsg(e)); } finally { setBusy(''); }
        }}>Chercher</Btn>
        {free.cars && <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 11.5, color: T.muted, marginBottom: 6 }}>Pour toi seulement : ne l'annonce pas au client avant d'avoir vérifié.</div>
          {free.cars.length ? free.cars.map(c => <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderTop: `1px solid ${T.line}`, fontSize: 13 }}><span>{c.name}</span><span style={{ color: T.muted }}>{c.price ?? '?'} €/j · +{c.margin} €/j</span></div>)
            : <div style={{ color: T.bad }}>Aucune voiture libre sur ces dates.</div>}
        </div>}
      </Card>

      {/* 8 + 19 : liste d'attente */}
      <SectionTitle right={<Btn onClick={() => setWait({ ...wait, open: true })}>+ Ajouter</Btn>}>Liste d'attente</SectionTitle>
      {p.waitlist.length ? p.waitlist.map(w => (
        <Card key={w.id} style={{ marginBottom: 6 }} pad={12}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>⏳ <b>{w.name}</b> {w.phone && <span style={{ color: T.muted }}>· {w.phone}</span>}<div style={{ fontSize: 12, color: T.muted }}>{dm(w.from)} → {dm(w.to)}{w.want ? ` · ${w.want}` : ''}</div></div>
            <Btn variant="ghost" color={T.bad} onClick={() => post('/api/planning/attente/retirer', { id: w.id }, 'w')}>Retirer</Btn>
          </div>
        </Card>
      )) : <div style={{ color: T.muted, fontSize: 13 }}>Personne. Quand un client veut des dates où tout est pris, ajoute-le : Dzaryx te prévient dès qu'une voiture se libère.</div>}

      {/* 1 + 14 + 20 : actions */}
      <SectionTitle>Actions</SectionTitle>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {getSimActor() !== 'karim' && <Btn disabled={!!busy} onClick={() => post('/api/planning/oubliees', {}, 'oub')}>{busy === 'oub' ? 'Je lis tes discussions…' : '📝 Réservations oubliées ?'}</Btn>}
        <Btn disabled={!!busy} onClick={async () => { try { setOwner((await apiFetch<{ text: string }>('/api/planning/proprio')).text); } catch (e) { say(String(e)); } }}>📋 Planning propriétaires</Btn>
        {getSimActor() !== 'karim' && <Btn disabled={!!busy} onClick={() => post('/api/planning/telegram', {}, 'tg')}>✈️ Résumé sur Telegram</Btn>}
      </div>

      {/* Fiche d'une location */}
      {sel && (
        <Sheet title={sel.seg.hors ? 'Hors dispo' : sel.seg.client} subtitle={`${sel.car} · ${dm(sel.seg.start)} → ${dm(sel.seg.end)} · ${sel.seg.days} j`} onClose={() => setSel(null)}>
          {sel.seg.hors ? <div>Louée par le propriétaire en dehors de FIK{sel.seg.note ? ` (${sel.seg.note})` : ''}. Aucun euro pour FIK.</div> : <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge color={PAY[sel.seg.pay]} solid>{sel.seg.pay === 'payé' ? 'Payé' : sel.seg.pay === 'acompte' ? 'Acompte reçu' : 'Aucun acompte'}</Badge>
              {sel.seg.due > 0 && <Badge color={T.warn}>reste {money(sel.seg.due)}</Badge>}
              {sel.seg.pay === 'rien' && sel.seg.acompte > 0 && <Badge>acompte attendu {money(sel.seg.acompte)}</Badge>}
              {sel.seg.conflict && <Badge color={T.bad} solid>Double réservation</Badge>}
            </div>
            {sel.seg.phone && <div style={{ marginTop: 12 }}>📞 <a href={`tel:${sel.seg.phone}`} style={{ color: T.accent }}>{sel.seg.phone}</a></div>}
          </>}
        </Sheet>
      )}
      {owner !== null && (
        <Sheet title="Planning pour les propriétaires" onClose={() => setOwner(null)} footer={<Btn onClick={() => { void navigator.clipboard?.writeText(owner); say('Copié'); }}>Copier</Btn>}>
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: T.font, fontSize: 13, margin: 0 }}>{owner}</pre>
        </Sheet>
      )}
      {wait.open && (
        <Sheet title="Ajouter à la liste d'attente" onClose={() => setWait({ ...wait, open: false })}
          footer={<Btn disabled={!wait.name || !wait.from || !wait.to || wait.to <= wait.from} onClick={() => { void post('/api/planning/attente', { name: wait.name, phone: wait.phone || undefined, from: wait.from, to: wait.to, car: wait.want || undefined }, 'wa'); setWait({ open: false, name: '', phone: '', from: '', to: '', want: '' }); }}>Ajouter</Btn>}>
          <Field label="Client"><input value={wait.name} onChange={e => setWait({ ...wait, name: e.target.value })} style={inputStyle} /></Field>
          <Field label="Téléphone"><input value={wait.phone} onChange={e => setWait({ ...wait, phone: e.target.value })} style={inputStyle} inputMode="tel" /></Field>
          <div style={{ display: 'flex', gap: 8 }}>
            <Field label="Arrivée"><input type="date" value={wait.from} onChange={e => setWait({ ...wait, from: e.target.value })} style={inputStyle} /></Field>
            <Field label="Retour"><input type="date" value={wait.to} onChange={e => setWait({ ...wait, to: e.target.value })} style={inputStyle} /></Field>
          </div>
          <Field label="Voiture voulue (facultatif)" hint="Un modèle (Duster) ou une catégorie (SUV, citadine)"><input value={wait.want} onChange={e => setWait({ ...wait, want: e.target.value })} style={inputStyle} /></Field>
        </Sheet>
      )}
    </Screen>
  );
}
