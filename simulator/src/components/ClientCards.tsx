// Blocs communs aux deux fiches client (27/12) : messages prêts, carte d'une location, pièces d'identité.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { T, tone, Badge, btnStyle, waLink, money } from './ui/Kit.tsx';
import { Icon } from './ui/Icon.tsx';
import { daysCheck, msgLang, type MsgLang, type ReadyMsg } from '../services/clientMessages.ts';

const dS = (d?: string | null, y = false) => d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: y ? 'numeric' : undefined }) : '—';
const oran = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Algiers' });

export function ReadyMessages({ list, phone, lang }: { list: ReadyMsg[]; phone?: string | null; lang?: string | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const [lg, setLg] = useState<MsgLang>(msgLang(lang));
  const [txt, setTxt] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { setLg(msgLang(lang)); }, [lang]);
  if (!list.length) return null;
  const show = (m: ReadyMsg, l: MsgLang) => { setOpen(m.id); setLg(l); setTxt(m.text[l]); setCopied(false); };
  const wa = waLink(phone);
  return (
    <div>
      {list.map((m, i) => { const on = open === m.id; return (
        <div key={m.id} style={{ borderTop: i ? `1px solid ${T.line}` : 'none' }}>
          <button aria-expanded={on} onClick={() => on ? setOpen(null) : show(m, lg)} style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 58, padding: '8px 0', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', color: T.text, fontFamily: T.font }}>
            <span style={{ width: 36, height: 36, borderRadius: 12, display: 'grid', placeItems: 'center', flexShrink: 0, background: 'rgba(var(--dz-ink-rgb),0.06)' }}><Icon name={m.icon} size={18} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 15, fontWeight: 620, letterSpacing: '-0.01em' }}>{m.title}</span>
              <span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 1 }}>{m.why}</span>
            </span>
            <span style={{ transform: on ? 'rotate(90deg)' : 'none', transition: 'transform .2s', display: 'flex', color: T.muted }}><Icon name="chevronRight" size={17} /></span>
          </button>
          {on && (
            <div style={{ paddingBottom: 14 }}>
              <div role="group" aria-label="Langue du message" style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                {([['fr', 'Français'], ['ar', 'Arabe'], ['es', 'Espagnol'], ['en', 'Anglais']] as Array<[MsgLang, string]>).map(([l, n]) => (
                  <button key={l} aria-pressed={lg === l} onClick={() => show(m, l)} style={{ flex: 1, minHeight: 40, borderRadius: 11, border: 'none', cursor: 'pointer', fontFamily: T.font, fontSize: 12.5, fontWeight: 600, background: lg === l ? 'rgba(var(--dz-ink-rgb),0.12)' : 'transparent', color: lg === l ? T.text : T.muted }}>{n}</button>))}
              </div>
              <textarea aria-label="Message à envoyer" dir="auto" value={txt} onChange={e => { setTxt(e.target.value); setCopied(false); }} rows={Math.min(9, 2 + txt.split('\n').length + Math.floor(txt.length / 42))}
                style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', borderRadius: 14, border: `1px solid ${T.line}`, background: 'var(--dz-card)', color: T.text, padding: '11px 13px', fontSize: 16, lineHeight: 1.42, fontFamily: T.font }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                {wa && <a href={`${wa}${wa.includes('?') ? '&' : '?'}text=${encodeURIComponent(txt)}`} target="_blank" rel="noreferrer" style={{ ...btnStyle('primary'), flex: 1, minWidth: 0, padding: '0 10px', whiteSpace: 'nowrap', textDecoration: 'none' }}><Icon name="whatsapp" size={18} />Ouvrir dans WhatsApp</a>}
                <button onClick={() => { void navigator.clipboard?.writeText(txt).then(() => setCopied(true)).catch(() => {}); }} style={{ ...btnStyle('ghost'), padding: '0 14px', flex: wa ? undefined : 1 }}>{copied ? 'Copié' : 'Copier'}</button>
              </div>
            </div>
          )}
        </div>); })}
    </div>
  );
}

export interface RentalView { id: string; car: string; start?: string | null; end?: string | null; days?: number | null; total?: number | null; rest: number; perDay?: number | null; ownerDay?: number | null; margin?: number | null; currency?: string | null; status?: string | null }
const ST: Record<string, [string, string]> = { confirmed: ['Confirmée', T.accent], accepted: ['Confirmée', T.accent], active: ['En cours', T.ok], completed: ['Terminée', T.muted], pending: ['En attente', T.warn], rejected: ['Refusée', T.bad], cancelled: ['Annulée', T.bad] };
/** Une location : tout se lit d'un coup d'œil, avec l'avancement quand la voiture est dehors. */
export function RentalCard({ r, money: showMoney = true, children }: { r: RentalView; money?: boolean; children?: ReactNode }) {
  const st = (r.status ?? '').toLowerCase(), today = oran(), s = String(r.start ?? '').slice(0, 10), e = String(r.end ?? '').slice(0, 10), dead = /rejected|cancelled/.test(st);
  const out = !dead && !/pending|completed/.test(st) && s && s <= today && e >= today;
  const [lab, col] = out ? ['En cours', T.ok] : ST[st] ?? [r.status ?? '', T.muted];
  const ccy = r.currency === 'DZD' ? 'DZD' : '€', span = Math.max(1, (Date.parse(e) - Date.parse(s)) / 864e5), done = out ? Math.min(1, Math.max(0.04, (Date.parse(today) - Date.parse(s)) / span)) : 0;
  const left = Math.round((Date.parse(e) - Date.parse(today)) / 864e5), to = Math.round((Date.parse(s) - Date.parse(today)) / 864e5), warn = dead ? '' : daysCheck(r.start, r.end, r.days);
  const cell = (l: string, v: ReactNode, c?: string) => (
    <div style={{ minWidth: 0 }}><div style={{ fontSize: 12, color: T.muted }}>{l}</div><div className="dz-num" style={{ fontSize: 14.5, fontWeight: 620, marginTop: 2, color: c ?? T.text, whiteSpace: 'nowrap' }}>{v}</div></div>);
  return (
    <div style={{ padding: 14, borderRadius: 18, background: 'rgba(var(--dz-ink-rgb),0.035)', border: `1px solid ${out ? tone(T.ok, 0.35) : T.line}`, opacity: dead ? 0.6 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 650, letterSpacing: '-0.02em', overflowWrap: 'anywhere' }}>{r.car}</div>
          <div style={{ fontSize: 13.5, color: T.muted, marginTop: 3 }}>{dS(r.start, !!r.end && s.slice(0, 4) !== e.slice(0, 4))} → {dS(r.end, true)}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div className="dz-num" style={{ fontSize: 19, fontWeight: 660, letterSpacing: '-0.03em' }}>{r.total != null ? money(r.total, ccy) : '—'}</div>
          <div style={{ marginTop: 4 }}><Badge color={col}>{lab}</Badge></div>
        </div>
      </div>
      {out && <div style={{ marginTop: 12 }}>
        <div style={{ height: 6, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.09)', overflow: 'hidden' }}><div style={{ width: `${done * 100}%`, height: '100%', borderRadius: 3, background: T.ok }} /></div>
        <div style={{ fontSize: 12.5, color: T.muted, marginTop: 6 }}>{left <= 0 ? 'Retour aujourd\'hui' : left === 1 ? 'Retour demain' : `Retour dans ${left} jours`}</div>
      </div>}
      {!out && !dead && to > 0 && <div style={{ fontSize: 13, color: T.accent, fontWeight: 600, marginTop: 10 }}>{to === 1 ? 'Départ demain' : `Départ dans ${to} jours`}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '9px 10px', marginTop: 12, paddingTop: 11, borderTop: `1px solid ${T.line}` }}>
        {cell('Durée', r.days ? `${r.days} jour${r.days > 1 ? 's' : ''}` : '—')}
        {r.perDay != null && cell('Par jour', money(r.perDay, ccy))}
        {showMoney && r.margin != null && cell('Ma marge', money(r.margin, ccy), T.warn)}
        {!dead && cell('Paiement', r.rest > 0 ? `Reste ${money(r.rest, ccy)}` : 'Tout payé', r.rest > 0 ? T.bad : T.ok)}
      </div>
      {warn && <div style={{ fontSize: 12.5, color: T.warn, marginTop: 9, display: 'flex', gap: 6, alignItems: 'center' }}><Icon name="bell" size={14} color={T.warn} />{warn}</div>}
      {children}
    </div>
  );
}

export interface DocView { id: string; type: string; file_url?: string | null; notes?: string | null }
const DOC: Record<string, string> = { passport: 'Passeport', license: 'Permis', contract: 'Contrat' };
/** Pièces : photo entière et lisible, ouverte dans l'app. La corbeille n'est plus collée à la photo (effacement par erreur). */
export function DocsGrid({ docs, passExp, onDelete, add }: { docs: DocView[]; passExp?: string | null; onDelete?: (id: string) => void; add?: (type: 'passport' | 'license', label: ReactNode) => ReactNode }) {
  const [view, setView] = useState<DocView | null>(null);
  const [bad, setBad] = useState<string[]>([]);
  useEffect(() => { if (!view) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setView(null); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [view]);
  const left = passExp ? Math.round((Date.parse(passExp.slice(0, 10)) - Date.now()) / 864e5) : null;
  const has = (t: string) => docs.some(d => d.type === t);
  const empty = (t: 'passport' | 'license') => add && !has(t) ? <div key={t}>{add(t, <span style={{ height: 108, borderRadius: 15, border: `1.5px dashed ${T.line}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 7, fontSize: 13.5, fontWeight: 600, color: T.muted }}><Icon name="plus" size={20} />Ajouter {t === 'passport' ? 'le passeport' : 'le permis'}</span>)}</div> : null;
  return (<>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
      {docs.map(d => { const ok = !!d.file_url && d.file_url.length > 4, name = DOC[d.type] ?? 'Document'; return (
        <button key={d.id} onClick={() => ok ? setView(d) : onDelete?.(d.id)} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', color: T.text, fontFamily: T.font, minWidth: 0 }}>
          <span style={{ height: 108, borderRadius: 15, overflow: 'hidden', display: 'grid', placeItems: 'center', background: 'rgba(var(--dz-ink-rgb),0.06)', border: `1px solid ${T.line}` }}>
            {ok && !bad.includes(d.id) ? <img src={d.file_url!} alt={name} loading="lazy" onError={() => setBad(b => [...b, d.id])} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : <Icon name="file" size={26} color={T.muted} />}
          </span>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 620, marginTop: 7 }}>{name}</span>
          <span style={{ display: 'block', fontSize: 12.5, color: d.type === 'passport' && left != null && left < 180 ? T.bad : T.muted, marginTop: 1 }}>{!ok ? 'Sans photo, toucher pour retirer' : d.type === 'passport' && passExp ? (left! < 0 ? `Périmé depuis le ${dS(passExp, true)}` : `Expire le ${dS(passExp, true)}`) : 'Toucher pour agrandir'}</span>
        </button>); })}
      {empty('passport')}{empty('license')}
    </div>
    {view && createPortal(
      <div role="dialog" aria-modal="true" aria-label={DOC[view.type] ?? 'Document'} onClick={e => { e.stopPropagation(); setView(null); }} style={{ position: 'fixed', inset: 0, zIndex: 400, background: 'rgba(0,0,0,0.94)', display: 'flex', flexDirection: 'column', padding: 'calc(env(safe-area-inset-top) + 14px) 16px calc(env(safe-area-inset-bottom) + 18px)', fontFamily: T.font }}>
        <div style={{ display: 'flex', alignItems: 'center', color: '#fff' }}>
          <span style={{ flex: 1, fontSize: 18, fontWeight: 650 }}>{DOC[view.type] ?? 'Document'}</span>
          <button aria-label="Fermer" onClick={() => setView(null)} style={{ width: 46, height: 46, borderRadius: 14, border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer' }}><Icon name="x" size={19} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', overflow: 'auto', touchAction: 'pinch-zoom' }}>
          {bad.includes(view.id) ? <span style={{ color: '#fff', opacity: 0.75, fontSize: 15, textAlign: 'center' }}>La photo ne s'affiche pas ici. Essaie « Ouvrir l'original ».</span> : <img src={view.file_url!} alt="" onClick={e => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 12 }} />}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }} onClick={e => e.stopPropagation()}>
          <a href={view.file_url!} target="_blank" rel="noreferrer" style={{ ...btnStyle('primary'), flex: 1, textDecoration: 'none', background: '#fff', color: '#111' }}>Ouvrir l'original</a>
          {onDelete && <button onClick={() => { const id = view.id; setView(null); onDelete(id); }} style={{ ...btnStyle('danger'), background: 'rgba(255,255,255,0.1)', color: '#ff7b7b', border: 'none' }}>Supprimer</button>}
        </div>
      </div>, document.body)}
  </>);
}
