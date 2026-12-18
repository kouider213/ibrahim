/**
 * 18/12 soir : ce que l'associé voit. Par défaut RIEN : Kouider choisit, chose par chose (AssocBtn sur les fiches)
 * ou par rubrique (AssocScope dans Réglages › Associé). Le serveur applique la même règle (auth/assoc-scope.ts).
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch, getSimActor } from '../services/api.ts';
import { useAssoc } from './useAssoc.ts';
import { T, tone, ActionBtn, Sheet, Toggle, btnStyle } from './ui/Kit.tsx';
import { Icon } from './ui/Icon.tsx';
import { askOk } from './ui/Dialog.tsx';

type Mode = 'mine' | 'voir' | '50' | null;
type Kind = 'client' | 'location' | 'voiture' | 'bien' | 'voiture_a_vendre' | 'demande' | 'partenaire';
const post = <R,>(body: object) => apiFetch<R>('/api/auth/assoc-scope', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const why = (e: unknown) => { const m = e instanceof Error ? e.message : ''; return m && m.length < 160 && !/^HTTP|fetch/i.test(m) ? m : 'Ça n’a pas marché. Vérifie ta connexion et réessaie.'; };

export function AssocBtn({ kind, id, onDone, wide, plain }: { kind: Kind; id: string; onDone?: () => void; wide?: boolean; plain?: boolean }) {
  const a = useAssoc(), [open, setOpen] = useState(false);
  if (getSimActor() !== 'kouider' || !a.active) return null;
  return <>
    {wide || plain
      ? <button onClick={() => setOpen(true)} style={wide ? { ...btnStyle('ghost'), width: '100%', minHeight: 40, fontSize: 13, gap: 7 }
        : { flex: 1, minHeight: 46, padding: '0 6px', border: 'none', background: 'transparent', color: T.text, fontFamily: T.font, fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Icon name="users" size={15} />{wide ? `Montrer à ${a.name}` : a.name}</button>
      : <ActionBtn icon="👥" label={a.name} color="#12b76a" onClick={() => setOpen(true)} />}
    {open && createPortal(<ShareSheet kind={kind} id={id} name={a.name} onClose={() => setOpen(false)} onDone={onDone} />, document.querySelector('[data-tour="page"]') ?? document.body)}
  </>;
}

function ShareSheet({ kind, id, name, onClose, onDone }: { kind: Kind; id: string; name: string; onClose: () => void; onDone?: () => void }) {
  const [st, setSt] = useState<{ label: string; mode: Mode } | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { apiFetch<{ label: string; mode: Mode }>(`/api/auth/assoc-scope?kind=${kind}&id=${encodeURIComponent(id)}`).then(setSt).catch(e => setMsg({ ok: false, text: why(e) })); }, [kind, id]);
  const set = async (mode: 'voir' | '50' | null) => {
    setBusy(true); setMsg(null);
    try { const r = await post<{ message: string }>({ kind, id, mode }); setSt(s => s && { ...s, mode }); setMsg({ ok: true, text: r.message }); onDone?.(); }
    catch (e) { setMsg({ ok: false, text: why(e) }); } finally { setBusy(false); }
  };
  const rows: Array<[('voir' | '50' | null), string, string, string]> = [
    [null, 'lock', 'Caché', `${name} ne voit rien, le bénéfice est à toi`],
    ['voir', 'eye', 'Il le voit', `${name} peut s’en occuper, le bénéfice reste à toi`],
    ['50', 'handshake', 'Il le voit, en 50/50', 'Le bénéfice est partagé en deux'],
  ];
  return (
    <Sheet title={st ? st.label : `Montrer à ${name}`} subtitle={`Ce que ${name} voit`} onClose={onClose} z={80}>
      {st?.mode === 'mine' ? <div style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.45, padding: '6px 2px 12px' }}>C’est {name} qui l’a ajouté : il le voit toujours, et le bénéfice est partagé 50/50.</div>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {rows.map(([m, icon, title, sub]) => { const on = !!st && st.mode === m; return (
            <button key={String(m)} disabled={busy || !st} aria-pressed={on} onClick={() => void set(m)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 14px', minHeight: 60, borderRadius: 16, textAlign: 'left', cursor: busy ? 'wait' : 'pointer', fontFamily: T.font, color: T.text,
              background: on ? tone('#12b76a', 0.12) : 'var(--dz-card)', border: `1px solid ${on ? tone('#12b76a', 0.55) : T.line}`, opacity: busy || !st ? 0.6 : 1 }}>
              <Icon name={icon} size={20} color={on ? '#12b76a' : 'var(--dz-muted)'} />
              <span style={{ flex: 1 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 650 }}>{title}</span><span style={{ display: 'block', fontSize: 13, color: T.muted, marginTop: 2 }}>{sub}</span></span>
              {on && <Icon name="check" size={18} color="#12b76a" />}
            </button>); })}
        </div>}
      {msg && <div role="status" style={{ fontSize: 13.5, color: msg.ok ? T.ok : T.bad, marginTop: 12, lineHeight: 1.4 }}>{msg.text}</div>}
      <div style={{ fontSize: 12.5, color: T.faint, marginTop: 12, lineHeight: 1.45 }}>{kind === 'voiture' || kind === 'partenaire' ? 'Les nouvelles locations suivent toutes seules. Les anciennes restent cachées.' : kind === 'demande' || kind === 'client' ? 'Sa discussion et ses locations suivent.' : 'Rien d’autre n’est montré.'}</div>
    </Sheet>
  );
}

type State = { name: string; sections: Array<{ id: string; label: string; sub: string; open: boolean }>; items: Array<{ kind: string; id: string; label: string; mode: Mode }>; partners: Array<{ id: string; name: string; mode: Mode }>; counts: { voitures: number; locations: number; demandes: number } };
const TXT: Record<string, string> = { mine: 'ajouté par lui · 50/50', voir: 'il le voit', '50': '50/50' };

export function AssocScope() {
  const [s, setS] = useState<State | null>(null), [open, setOpen] = useState(false), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => { setMsg(null); apiFetch<State>('/api/auth/assoc-scope').then(setS).catch(e => setMsg({ ok: false, text: why(e) })); };
  useEffect(load, []);
  const act = async (key: string, body: object) => {
    setBusy(key); setMsg(null);
    try { const r = await post<{ message: string; state: State }>(body); setS(r.state); setMsg({ ok: true, text: r.message }); } catch (e) { setMsg({ ok: false, text: why(e) }); } finally { setBusy(''); }
  };
  const n = s ? s.counts.voitures + s.counts.locations + s.counts.demandes + s.sections.filter(x => x.open).length + s.items.length : 0, pt = s?.partners.filter(p => p.mode) ?? [];
  const pl = (k: number, w: string) => `${k} ${w}${k > 1 ? 's' : ''}`;
  const sum = !s ? (msg ? 'Pas chargé, touche pour réessayer' : 'Chargement…') : !n && !pt.length ? 'Rien pour l’instant : tout est caché' : `${pl(s.counts.voitures, 'voiture')}, ${pl(s.counts.locations, 'location')}, ${pl(s.counts.demandes, 'demande')}`;
  const line = { display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderTop: '1px solid var(--dz-line)', minHeight: 54 } as const, head = { fontSize: 12, fontWeight: 650, color: T.muted, padding: '14px 14px 8px', borderTop: '1px solid var(--dz-line)' } as const;
  return <>
    <div role="button" tabIndex={0} aria-expanded={open} className="dz-press" onClick={() => { if (!s) load(); setOpen(o => !o); }} style={{ ...line, cursor: 'pointer' }}>
      <span style={{ width: 32, height: 32, borderRadius: 9, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', background: 'linear-gradient(145deg, #12b76a, #0b7a47)' }}><Icon name="eye" size={17} stroke={2} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>Ce qu’il voit</span><span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 2 }}>{sum}</span></span>
      <Icon name="chevronRight" size={16} color="var(--dz-faint)" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
    </div>
    {msg && <div role="status" style={{ fontSize: 13, color: msg.ok ? T.ok : T.bad, padding: '10px 14px', borderTop: '1px solid var(--dz-line)' }}>{msg.text}</div>}
    {open && s && <>
      <div style={{ fontSize: 13, color: T.muted, padding: '10px 14px', lineHeight: 1.45, borderTop: '1px solid var(--dz-line)' }}>{s.name} voit ce qu’il ajoute lui-même et ce que tu partages. Pour partager une seule chose, touche le bouton « {s.name} » sur une demande, une location, une voiture ou un bien.</div>
      {(s.items.length > 0 || pt.length > 0) && <div style={head}>Partagé avec lui</div>}
      {pt.map(p => <div key={p.id} style={line}><span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 14.5 }}>{p.name}</b><span style={{ display: 'block', fontSize: 12.5, color: T.muted }}>Partenaire · {TXT[p.mode!]}</span></span>
        <button disabled={!!busy} onClick={() => void act(p.id, { kind: 'partenaire', id: p.id, mode: null })} style={{ ...btnStyle('ghost'), minHeight: 44, fontSize: 13 }}>{busy === p.id ? '…' : 'Cacher'}</button></div>)}
      {s.items.map(i => <div key={i.id} style={line}><span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 14.5 }}>{i.label}</b><span style={{ display: 'block', fontSize: 12.5, color: T.muted }}>{i.kind} · {TXT[i.mode!]}</span></span>
        {i.mode !== 'mine' && <button disabled={!!busy} onClick={() => void act(i.id, { remove: i.id })} style={{ ...btnStyle('ghost'), minHeight: 44, fontSize: 13 }}>{busy === i.id ? '…' : 'Cacher'}</button>}</div>)}
      <div style={head}>Ouvrir toute une rubrique</div>
      {s.sections.map(x => <div key={x.id} style={line}><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 14.5, fontWeight: 600 }}>{x.label}</span><span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>{x.sub}</span></span>
        <Toggle on={x.open} busy={busy === x.id} label={x.label} onChange={() => void act(x.id, { section: x.id, open: !x.open })} colorOn={T.ok} colorOff="#94a3b8" /></div>)}
      <div style={{ padding: 14, borderTop: '1px solid var(--dz-line)' }}><button disabled={!!busy} onClick={() => void askOk(`Tout cacher à ${s.name} ?\n\nToutes les rubriques et tout ce que tu as partagé se referment. Il garde ce qu’il a ajouté lui-même et les partenaires en 50/50.`).then(ok => { if (ok) void act('all', { closeAll: true }); })} style={{ ...btnStyle('ghost'), width: '100%', minHeight: 46, color: T.bad }}>Tout cacher</button></div>
    </>}
  </>;
}
