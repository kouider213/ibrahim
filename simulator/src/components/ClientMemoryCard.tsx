// Mémoire de Dzaryx dans la fiche client (27/12) : la chose à faire, ce qu'on sait, ce qu'il a refusé, et toute la discussion.
// Rien n'est envoyé au client d'ici. Une info fausse se retire avec la croix.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { business, type ClientFact, type ClientMemory } from '../services/api.ts';
import { errMsg } from '../services/errors.ts';
import { T, tone, btnStyle } from './ui/Kit.tsx';
import { Icon } from './ui/Icon.tsx';

const TODO: Record<string, [string, string]> = { answer: ['reply', T.accent], promise: ['handshake', T.warn], passport: ['file', T.bad], flag: ['bell', T.bad] };
const GROUPS: Array<[ClientFact, string, string]> = [['refused', 'A refusé', T.bad], ['quoted', 'Prix déjà donnés', T.warn], ['prefs', 'Ce qu\'il aime', T.ok], ['cars', 'Voitures demandées', T.accent],
  ['dates', 'Dates demandées', T.accent], ['family', 'Avec lui', T.accent], ['flags', 'Alertes', T.bad], ['notes', 'Notes', T.muted]];
const CH: Record<string, string> = { wa: 'WhatsApp', tt: 'TikTok', site: 'Site', note: 'Note', call: 'Appel' };
const day = (t: number) => new Date(t).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const hour = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

export default function ClientMemoryCard({ name, phone, box, title }: { name: string; phone?: string | null; box: CSSProperties; title: (t: string, right?: ReactNode) => ReactNode }) {
  const [m, setM] = useState<ClientMemory | null>(null);
  const [all, setAll] = useState(false);
  const [add, setAdd] = useState<ClientFact | null>(null);
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let off = false; setM(null); setAll(false); setErr('');
    business.fetchClientMemory(name, phone).then(r => { if (!off) setM(r); }).catch(e => { if (!off) setErr(errMsg(e, 'Mémoire de Dzaryx pas chargée. Rouvre la fiche.')); });
    return () => { off = true; };
  }, [name, phone]);

  const edit = async (e: { action: 'ajoute' | 'retire' | 'promesses'; kind?: ClientFact; text?: string }) => {
    setBusy(true); setErr('');
    try { setM(await business.editClientMemory(name, phone, e)); if (e.action === 'ajoute') { setAdd(null); setTxt(''); } }
    catch (x) { setErr(errMsg(x, 'Pas enregistré. Réessaie.')); }
    finally { setBusy(false); }
  };

  const error = err ? <div role="alert" style={{ fontSize: 13.5, color: T.bad, marginTop: 8 }}>{err}</div> : null;
  if (!m) return err ? <div style={box}>{title('Ce que Dzaryx sait')}{error}</div> : null;
  const groups = GROUPS.filter(([k]) => m.facts[k]?.length);
  const shown = all ? m.msgs : m.msgs.slice(-4);
  const who = [m.from && `Vit à ${m.from}`, m.job, m.lang, m.referral && `De la part de ${m.referral}`, m.tiktok?.length ? `TikTok : ${m.tiktok.join(', ')}` : ''].filter(Boolean).join(' · ');

  return (<>
    {m.todos.length > 0 && (
      <div style={{ ...box, border: `1px solid ${tone(TODO[m.todos[0]!.kind]![1], 0.45)}` }}>
        {title('À faire')}
        {m.todos.map((t, i) => { const [ic, col] = TODO[t.kind]!; return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '7px 0', fontSize: i ? 14 : 15.5, fontWeight: i ? 500 : 650, color: T.text, lineHeight: 1.4 }}>
            <span style={{ width: 32, height: 32, borderRadius: 10, display: 'grid', placeItems: 'center', flexShrink: 0, background: tone(col, 0.13) }}><Icon name={ic} size={17} color={col} /></span>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{t.text}</span>
            {t.kind === 'promise' && <button disabled={busy} onClick={() => void edit({ action: 'promesses' })} style={{ ...btnStyle('ghost'), minHeight: 44, padding: '0 12px', fontSize: 13.5 }}>C'est fait</button>}
          </div>); })}
      </div>
    )}

    <div style={box}>
      {title('Ce que Dzaryx sait', <button aria-label="Ajouter une info" onClick={() => setAdd(add ? null : 'notes')} style={{ width: 44, height: 44, margin: '-10px -8px -10px 0', background: 'none', border: 'none', cursor: 'pointer', color: T.accent, display: 'grid', placeItems: 'center' }}><Icon name={add ? 'x' : 'plus'} size={19} stroke={2.2} /></button>)}
      {m.summary && <div style={{ fontSize: 14.5, lineHeight: 1.5, color: T.text }}>{m.summary}</div>}
      {who && <div style={{ fontSize: 13, color: T.muted, marginTop: m.summary ? 6 : 0, lineHeight: 1.45 }}>{who}</div>}
      {!m.summary && !who && groups.length === 0 && !add && <div style={{ fontSize: 14, color: T.muted, lineHeight: 1.45 }}>Rien de noté pour l'instant. Touche + pour ajouter une info, Dzaryx s'en servira dans ses réponses.</div>}
      {add && (
        <form onSubmit={e => { e.preventDefault(); if (txt.trim()) void edit({ action: 'ajoute', kind: add, text: txt.trim() }); }} style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            {([['notes', 'Note'], ['refused', 'Il a refusé'], ['prefs', 'Il aime'], ['flags', 'Alerte']] as Array<[ClientFact, string]>).map(([k, l]) => (
              <button type="button" key={k} aria-pressed={add === k} onClick={() => setAdd(k)} style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, fontFamily: T.font, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', border: `1px solid ${add === k ? T.accent : T.line}`, background: add === k ? tone(T.accent, 0.13) : 'transparent', color: add === k ? T.accent : T.text }}>{l}</button>))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input autoFocus aria-label="Info à retenir" value={txt} onChange={e => setTxt(e.target.value)} maxLength={400} placeholder={add === 'refused' ? 'Ex. : la Clio, trop petite' : add === 'prefs' ? 'Ex. : boîte automatique' : add === 'flags' ? 'Ex. : paie en retard' : 'Ex. : arrive toujours avec 4 valises'}
              style={{ flex: 1, minWidth: 0, minHeight: 46, borderRadius: 12, border: `1px solid ${T.line}`, background: 'var(--dz-card)', color: T.text, padding: '0 13px', fontSize: 16, fontFamily: T.font }} />
            <button type="submit" disabled={busy || !txt.trim()} style={{ ...btnStyle('primary'), minHeight: 46, padding: '0 16px', opacity: busy || !txt.trim() ? 0.5 : 1 }}>Retenir</button>
          </div>
        </form>
      )}
      {groups.map(([k, label, col]) => (
        <div key={k} style={{ marginTop: 13 }}>
          <div style={{ fontSize: 12.5, fontWeight: 640, color: col, marginBottom: 3 }}>{label}</div>
          {m.facts[k]!.map(x => (
            <div key={x} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14.5, color: T.text, lineHeight: 1.4 }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{x}</span>
              <button aria-label={`Retirer : ${x}`} disabled={busy} onClick={() => void edit({ action: 'retire', kind: k, text: x })} style={{ width: 44, height: 40, marginRight: -10, background: 'none', border: 'none', cursor: 'pointer', color: T.faint, display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name="x" size={14} /></button>
            </div>))}
        </div>))}
      {error}
    </div>

    {m.msgs.length > 0 && (
      <div style={box}>
        {title('Discussion', <span style={{ fontSize: 12.5, color: T.muted }}>{m.count} message{m.count > 1 ? 's' : ''}</span>)}
        {shown.map((x, i) => { const p = shown[i - 1], head = !p || day(p.at) !== day(x.at) || p.ch !== x.ch, me = x.dir === 'out'; return (
          <div key={`${x.at}-${i}`}>
            {head && <div style={{ textAlign: 'center', fontSize: 12, color: T.muted, margin: '10px 0 6px' }}>{day(x.at)} · {CH[x.ch] ?? x.ch}</div>}
            <div style={{ display: 'flex', justifyContent: me ? 'flex-end' : 'flex-start', marginBottom: 6 }}>
              <div dir="auto" style={{ maxWidth: '84%', padding: '8px 12px 6px', borderRadius: 16, borderBottomRightRadius: me ? 5 : 16, borderBottomLeftRadius: me ? 16 : 5, fontSize: 14.5, lineHeight: 1.42, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: T.text, background: me ? tone(T.accent, 0.15) : 'rgba(var(--dz-ink-rgb),0.07)' }}>
                {x.text}<div dir="ltr" style={{ fontSize: 11, color: T.muted, textAlign: 'right', marginTop: 2 }}>{me ? 'FIK · ' : ''}{hour(x.at)}</div>
              </div>
            </div>
          </div>); })}
        {m.msgs.length > 4 && <button onClick={() => setAll(!all)} style={{ ...btnStyle('ghost'), width: '100%', minHeight: 44, marginTop: 4, fontSize: 14 }}>{all ? 'Réduire' : `Voir les ${m.msgs.length} derniers messages`}</button>}
      </div>
    )}
  </>);
}
