// 27/12 : calendrier d'un bien à louer. Toucher un jour libre puis un autre = bloquer ou réserver ; toucher un jour pris = voir, annuler.
import { useEffect, useState, type CSSProperties } from 'react';
import { T, Btn, Sheet, Field, inputStyle } from './ui/Kit.tsx';
import { Ic } from './ui/Pro.tsx';
import { askOk } from './ui/Dialog.tsx';
import { apiFetch } from '../services/api.ts';
import { errMsg } from '../services/errors.ts';
import { readNum } from '../services/photoFile.ts';

export interface Stay {
  id: string; property_id: string; title: string; status: 'PENDING' | 'CONFIRMED' | 'BLOCKED' | 'REJECTED' | 'CANCELLED'; from: string; to: string; length: string;
  total_txt: string | null; name: string | null; phone: string | null; guests: number | null; notes: string | null; wa: string | null;
}
export interface StayReply { already?: boolean; stay: Stay; emailed?: boolean; agenda?: boolean | null }
export const fetchStays = (property?: string) => apiFetch<{ stays: Stay[] }>(`/api/immo/stays${property ? `?property=${encodeURIComponent(property)}` : ''}`).then(r => r.stays ?? []);
export const postStay = (body: Record<string, unknown>) => apiFetch<StayReply>('/api/immo/stays', { method: 'POST', body: JSON.stringify(body) });

const iso = (t: number) => new Date(t).toISOString().slice(0, 10), noon = (d: string) => Date.parse(`${d}T12:00:00Z`);
export const todayOran = () => iso(Date.now() + 3_600_000);
const add = (d: string, n: number) => iso(noon(d) + n * 86_400_000);
const month = (m: string, n: number) => { const [y, k] = m.split('-').map(Number) as [number, number]; return iso(Date.UTC(y, k - 1 + n, 1, 12)); };
export const dfr = (d: string, y = false) => new Date(noon(d)).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(y || d.slice(0, 4) !== todayOran().slice(0, 4) ? { year: 'numeric' } : {}) });
const HOLD = ['CONFIRMED', 'BLOCKED'];

/** Accepter ou refuser une demande, ici et dans la liste. Renvoie la phrase à afficher. */
export async function decide(s: Stay, action: 'accept' | 'refuse' | 'cancel'): Promise<string | null> {
  const q = action === 'accept' ? `Accepter ${s.name} du ${dfr(s.from)} au ${dfr(s.to)} ? Les dates seront prises sur le site.`
    : action === 'refuse' ? `Refuser la demande de ${s.name} ?` : s.status === 'BLOCKED' ? `Débloquer du ${dfr(s.from)} au ${dfr(s.to)} ?` : `Annuler la réservation de ${s.name} ? Les dates redeviennent libres.`;
  if (!(await askOk(q, action === 'accept' ? { ok: 'Accepter' } : { ok: action === 'refuse' ? 'Refuser' : s.status === 'BLOCKED' ? 'Débloquer' : 'Annuler la réservation', no: 'Retour', danger: s.status !== 'BLOCKED' }))) return null;
  const r = await postStay({ action, id: s.id });
  if (r.stay.wa && s.status !== 'BLOCKED' && await askOk('C\'est fait. Ouvrir WhatsApp avec le message déjà écrit ?', { ok: 'Ouvrir WhatsApp', no: 'Plus tard' })) window.open(r.stay.wa, '_blank');
  return `✅ ${action === 'accept' ? 'Accepté, dates prises' : action === 'refuse' ? 'Refusé' : s.status === 'BLOCKED' ? 'Débloqué' : 'Annulé'}${r.emailed ? ' · e-mail envoyé' : ''}`;
}

export function StayCard({ s, onDone, flash, showTitle }: { s: Stay; onDone: () => void; flash: (m: string) => void; showTitle?: boolean }) {
  const [busy, setBusy] = useState(false);
  const go = async (a: 'accept' | 'refuse' | 'cancel') => { setBusy(true); try { const m = await decide(s, a); if (m) { flash(m); onDone(); } } catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setBusy(false); } };
  const col = s.status === 'PENDING' ? T.warn : s.status === 'CONFIRMED' ? T.ok : T.muted;
  return (
    <div style={{ background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', borderRadius: 16, padding: 14, marginBottom: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 620, color: T.text }}>{s.status === 'BLOCKED' ? s.notes || 'Bloqué' : s.name}</div>
        <span style={{ fontSize: 13, fontWeight: 600, color: col }}>{s.status === 'PENDING' ? 'À décider' : s.status === 'CONFIRMED' ? 'Confirmé' : 'Bloqué'}</span>
      </div>
      {showTitle && <div style={{ fontSize: 13.5, color: T.text, marginTop: 3 }}>{s.title}</div>}
      <div style={{ fontSize: 13.5, color: T.muted, marginTop: 4, lineHeight: 1.5 }}>{dfr(s.from)} → {dfr(s.to)} · {s.length}{s.total_txt ? ` · ${s.total_txt}` : ''}{s.guests ? ` · ${s.guests} pers.` : ''}</div>
      {s.status !== 'BLOCKED' && s.notes && <div style={{ fontSize: 13, color: T.muted, marginTop: 4, overflowWrap: 'anywhere' }}>« {s.notes} »</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {s.status === 'PENDING' && <><Btn variant="primary" disabled={busy} onClick={() => void go('accept')} style={{ flex: 1 }}>Accepter</Btn><Btn variant="ghost" disabled={busy} onClick={() => void go('refuse')} style={{ flex: 1 }}>Refuser</Btn></>}
        {s.phone && <Btn variant="ghost" onClick={() => { window.location.href = `tel:${s.phone!.replace(/[^\d+]/g, '')}`; }} style={{ flex: 1 }}>Appeler</Btn>}
        {s.status === 'CONFIRMED' && s.wa && <Btn variant="ghost" onClick={() => window.open(s.wa!, '_blank')} style={{ flex: 1 }}>WhatsApp</Btn>}
        {s.status !== 'PENDING' && <Btn variant="ghost" disabled={busy} onClick={() => void go('cancel')} style={{ flex: 1 }}>{s.status === 'BLOCKED' ? 'Débloquer' : 'Annuler'}</Btn>}
      </div>
    </div>
  );
}

export default function StaysSheet({ property, onClose, onChange, flash: outer }: { property: { id: string; title: string; currency?: string | null }; onClose: () => void; onChange: () => void; flash: (m: string) => void }) {
  const today = todayOran(), [note, setNote] = useState('');
  const flash = (m: string) => { outer(m); setNote(m); setTimeout(() => setNote(''), 4000); };   // le message de la page est caché derrière la feuille
  const [stays, setStays] = useState<Stay[] | null>(null), [err, setErr] = useState('');
  const [m, setM] = useState(`${today.slice(0, 7)}-01`), [from, setFrom] = useState(''), [to, setTo] = useState(''), [seen, setSeen] = useState<string | null>(null);
  const [mode, setMode] = useState<'block' | 'add'>('add'), [f, setF] = useState({ name: '', phone: '', total: '', notes: '' }), [saving, setSaving] = useState(false);
  const load = () => fetchStays(property.id).then(l => { setStays(l.filter(s => s.to > today && ['PENDING', ...HOLD].includes(s.status))); setErr(''); }).catch(e => setErr(errMsg(e)));
  useEffect(() => { void load(); }, [property.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const held = (stays ?? []).filter(s => HOLD.includes(s.status)), wait = (stays ?? []).filter(s => s.status === 'PENDING');
  const on = (d: string, l: Stay[]) => l.find(s => d >= s.from && d < s.to);
  const hits = (a: string, z: string) => held.some(s => a < s.to && z > s.from);
  const pick = (d: string) => {
    if (from && !to && d > from && !hits(from, d)) { setTo(d); return; }
    const s = on(d, held);
    if (s) { setSeen(s.id); setFrom(''); setTo(''); return; }
    setSeen(null); setFrom(d); setTo('');
  };
  const done = () => { setFrom(''); setTo(''); setSeen(null); setF({ name: '', phone: '', total: '', notes: '' }); void load(); onChange(); };
  const save = async () => {
    if (mode === 'add' && !f.name.trim()) { flash('❌ Il manque le nom du client'); return; }
    const total = f.total.trim() ? readNum(f.total) : null;
    if (f.total.trim() && total == null) { flash('❌ Prix pas compris'); return; }
    setSaving(true);
    try { await postStay({ action: mode, property_id: property.id, from, to, name: mode === 'add' ? f.name.trim() : undefined, phone: f.phone.trim() || undefined, notes: f.notes.trim() || undefined, ...(total != null && mode === 'add' ? { total } : {}) }); flash(mode === 'add' ? '✅ Réservé, dates prises sur le site' : '✅ Dates bloquées sur le site'); done(); }
    catch (e) { flash(`❌ ${errMsg(e)}`); } finally { setSaving(false); }
  };
  const lead = (new Date(noon(m)).getUTCDay() + 6) % 7, count = new Date(noon(add(month(m, 1), -1))).getUTCDate();
  const days = Array.from({ length: count }, (_, i) => `${m.slice(0, 8)}${String(i + 1).padStart(2, '0')}`);
  const nav: CSSProperties = { width: 44, height: 44, borderRadius: 14, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: T.text, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' };
  const shown = seen ? held.find(s => s.id === seen) : undefined;
  return (
    <Sheet title="Calendrier" subtitle={property.title} onClose={onClose}
      footer={from && to ? <><Btn variant="ghost" onClick={() => { setFrom(''); setTo(''); }} style={{ flex: 1 }}>Effacer</Btn><Btn variant="primary" disabled={saving} onClick={() => void save()} style={{ flex: 1.5 }}>{saving ? 'Un instant…' : mode === 'add' ? 'Réserver' : 'Bloquer'}</Btn></> : undefined}>
      {note && <div role="status" style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--dz-surface2)', border: '1px solid var(--dz-card-line)', borderRadius: 14, padding: '11px 14px', marginBottom: 12, fontSize: 14, fontWeight: 600, color: T.text }}>{note}</div>}
      {err ? <div style={{ textAlign: 'center', padding: '24px 0' }}><div role="alert" style={{ color: T.muted, fontSize: 14, marginBottom: 12 }}>{err}</div><Btn onClick={() => void load()}>Réessayer</Btn></div>
        : !stays ? <div style={{ textAlign: 'center', padding: 40, color: T.muted, fontSize: 14 }}>Chargement…</div> : <>
        {wait.map(s => <StayCard key={s.id} s={s} onDone={done} flash={flash} />)}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '4px 0 10px' }}>
          <button aria-label="Mois précédent" disabled={m.slice(0, 7) <= today.slice(0, 7)} onClick={() => setM(month(m, -1))} style={{ ...nav, opacity: m.slice(0, 7) <= today.slice(0, 7) ? 0.3 : 1 }}><Ic i="chevronLeft" /></button>
          <div aria-live="polite" style={{ fontSize: 16, fontWeight: 640, color: T.text }}>{new Date(noon(m)).toLocaleDateString('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase())}</div>
          <button aria-label="Mois suivant" onClick={() => setM(month(m, 1))} style={nav}><Ic i="chevronRight" /></button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', rowGap: 4 }}>
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i} aria-hidden style={{ textAlign: 'center', fontSize: 12, color: T.muted, paddingBottom: 4 }}>{d}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`v${i}`} />)}
          {days.map(d => {
            const h = on(d, held), w = on(d, wait), past = d < today, edge = d === from || d === to, mid = !!from && !!to && d > from && d < to;
            const c = h ? (h.status === 'BLOCKED' ? T.muted : T.bad) : undefined;
            return (
              <button key={d} disabled={past} onClick={() => pick(d)} aria-label={`${dfr(d, true)}, ${h ? (h.status === 'BLOCKED' ? 'bloqué' : `pris, ${h.name}`) : w ? 'demande en attente' : 'libre'}`} aria-pressed={edge || undefined}
                style={{ height: 44, margin: '0 1px', borderRadius: 12, border: d === today ? '1px solid var(--dz-line-strong)' : '1px solid transparent', cursor: past ? 'default' : 'pointer', fontFamily: T.font, fontSize: 15, fontWeight: edge ? 700 : 500, position: 'relative',
                  background: edge ? T.accent : mid ? `color-mix(in srgb, ${T.accent} 22%, transparent)` : c ? `color-mix(in srgb, ${c} 20%, transparent)` : 'transparent', color: edge ? '#fff' : T.text, opacity: past ? 0.28 : 1, textDecoration: h ? 'line-through' : 'none' }}>
                {Number(d.slice(8))}
                {w && !h && <i style={{ position: 'absolute', bottom: 5, left: '50%', width: 5, height: 5, marginLeft: -2.5, borderRadius: 3, background: T.warn }} />}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', margin: '12px 0 16px', fontSize: 12.5, color: T.muted }}>
          {([['Pris', T.bad], ['Bloqué', T.muted], ['Demande', T.warn]] as const).map(([l, c]) => <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: 5, background: c }} />{l}</span>)}
        </div>
        {shown && <StayCard s={shown} onDone={done} flash={flash} />}
        {!from && !shown && <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5 }}>Touche l'arrivée puis le départ pour réserver ou bloquer. Touche un jour pris pour voir qui c'est.</div>}
        {from && !to && <div style={{ fontSize: 14, color: T.text }}>Arrivée le {dfr(from, true)}. Touche le jour du départ.</div>}
        {from && to && <div>
          <div style={{ fontSize: 15, fontWeight: 620, color: T.text, marginBottom: 12 }}>{dfr(from, true)} → {dfr(to, true)} · {Math.round((noon(to) - noon(from)) / 86_400_000)} nuits</div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>{([['add', 'Pour un client'], ['block', 'Bloquer']] as const).map(([k, l]) => <Btn key={k} variant={mode === k ? 'soft' : 'ghost'} onClick={() => setMode(k)} style={{ flex: 1, ...(mode === k ? { borderColor: T.accent } : {}) }}>{l}</Btn>)}</div>
          {mode === 'add' && <>
            <Field label="Client"><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Nom" style={inputStyle} /></Field>
            <Field label="Téléphone"><input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} type="tel" placeholder="Pour WhatsApp" style={inputStyle} /></Field>
            <Field label={`Prix total (${property.currency === 'EUR' ? '€' : 'DA'})`} hint="Vide = calculé avec le prix du bien"><input value={f.total} onChange={e => setF({ ...f, total: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
          </>}
          <Field label={mode === 'add' ? 'Remarque' : 'Raison'}><input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} placeholder={mode === 'add' ? 'Facultatif' : 'Travaux, propriétaire…'} style={inputStyle} /></Field>
        </div>}
      </>}
    </Sheet>
  );
}
