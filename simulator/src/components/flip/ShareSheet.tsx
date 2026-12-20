import { useEffect, useRef, useState } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, Btn, Sheet } from '../ui/Kit.tsx';
import { Panel } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ErrBox, Seg, Small, copyText, go, post, type Offer } from './shared.tsx';

// ENVOYER UNE VOITURE (20/12, Kouider : « les photos que je peux télécharger pour envoyer au client, et tout le résumé à Karim »).
// Deux textes jamais mélangés : le client ne voit ni le lien, ni la ville, ni le prix d'achat. L'associé voit tout.
interface Partage { photos: string[]; client: string | null; associe: string; partie: boolean }
const small = (u: string) => u.replace(/\/1280x960\.jpg$/, '/400x300.jpg').replace(/\$_86/, '$_83');
export default function ShareSheet({ o, nom, say, onClose }: { o: Offer; nom: string; say: (t: string) => void; onClose: () => void }) {
  const [d, setD] = useState<Partage | null>(null), [err, setErr] = useState(''), [to, setTo] = useState<'client' | 'associe'>('client'), [pick, setPick] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false), [n, setN] = useState(0), files = useRef(new Map<string, File>()), alive = useRef(true);
  const base = `${o.model} ${o.year ?? ''}`.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-');
  // Les photos arrivent en avance : le partage de l'iPhone refuse de s'ouvrir si on attend trop après le clic
  useEffect(() => {
    alive.current = true;
    void (async () => {
      try {
        const x = await post<Partage>('/partage', { id: o.id, order: o.order }); if (!alive.current) return; setD(x); setPick(new Set(x.photos.slice(0, 10))); if (!x.client) setTo('associe');
        const q = x.photos.map((u, i) => [u, i] as const), work = async () => { for (let j = q.shift(); j && alive.current; j = q.shift()) { try { const p = await post<{ base64: string; mime: string }>('/photo', { u: j[0] }); files.current.set(j[0], new File([Uint8Array.from(atob(p.base64), c => c.charCodeAt(0))], `${base}-${j[1] + 1}.${/png/.test(p.mime) ? 'png' : /webp/.test(p.mime) ? 'webp' : 'jpg'}`, { type: p.mime })); } catch { files.current.delete(j[0]); } if (alive.current) setN(k => k + 1); } };
        await Promise.all([work(), work(), work(), work()]);
      } catch (e) { if (alive.current) setErr(errText(e)); }
    })();
    return () => { alive.current = false; };
  }, [o.id, o.order, base]);
  const text = to === 'client' ? d?.client ?? '' : d?.associe ?? '', all = d?.photos ?? [], chosen = all.filter(u => pick.has(u)), ready = chosen.map(u => files.current.get(u)).filter((f): f is File => !!f), loading = !!d && n < all.length;
  const save = async () => {
    if (!ready.length || busy) return; setBusy(true);
    try {
      if (navigator.canShare?.({ files: ready })) { try { await navigator.share({ files: ready }); } catch (e) { if ((e as Error).name !== 'AbortError') throw e; } }
      else { for (const f of ready) { const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60_000); await new Promise(r => setTimeout(r, 250)); } say(`${ready.length} photo${ready.length > 1 ? 's' : ''} téléchargée${ready.length > 1 ? 's' : ''}`); }
    } catch { say('❌ Le partage n\'a pas marché. Choisis moins de photos'); } finally { setBusy(false); }
  };
  return <Sheet z={70} title="Envoyer" subtitle={`${o.model} ${o.year ?? ''}`} onClose={onClose} footer={<>
    <Btn variant="ghost" disabled={!ready.length || busy} onClick={() => void save()} style={{ flex: 1, padding: '0 10px' }}><Icon name="download" size={17} />{ready.length < chosen.length && loading ? `Photos ${ready.length}/${chosen.length}` : `${ready.length} photo${ready.length > 1 ? 's' : ''}`}</Btn>
    <Btn variant="primary" disabled={!text} onClick={() => go(`https://wa.me/?text=${encodeURIComponent(text)}`)} style={{ flex: 1.2, padding: '0 10px' }}><Icon name="whatsapp" size={17} />Le texte</Btn></>}>
    <ErrBox t={err} />
    {!d && !err && <Panel><div style={{ fontSize: 14.5 }}>Je rouvre l'annonce et je récupère les photos…</div></Panel>}
    {d && <>
      {d.client && <Seg<'client' | 'associe'> items={[['client', 'Pour le client'], ['associe', `Pour ${nom}`]]} value={to} onChange={setTo} />}
      {d.partie && <Panel><div style={{ fontSize: 14, color: T.warn }}>L'annonce a disparu : la voiture est sans doute vendue. Voici ce que j'avais gardé.</div></Panel>}
      <Panel title={`Photos (${chosen.length} sur ${all.length})`} right={all.length > 1 ? <button onClick={() => setPick(chosen.length === all.length ? new Set() : new Set(all))} style={{ border: 'none', background: 'none', color: T.accent, fontFamily: T.font, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 36 }}>{chosen.length === all.length ? 'Aucune' : 'Toutes'}</button> : undefined}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 }}>{all.map((u, i) => { const on = pick.has(u);
          return <button key={u} aria-label={`Photo ${i + 1}`} aria-pressed={on} onClick={() => setPick(s => { const x = new Set(s); if (on) x.delete(u); else x.add(u); return x; })} style={{ position: 'relative', aspectRatio: '4 / 3', padding: 0, border: 'none', borderRadius: 12, overflow: 'hidden', cursor: 'pointer', background: 'var(--dz-line)' }}><img src={small(u)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { if (e.currentTarget.src !== u) e.currentTarget.src = u; }} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: on ? 1 : 0.4 }} />
            <span style={{ position: 'absolute', right: 6, top: 6, width: 22, height: 22, borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', background: on ? T.accent : 'rgba(0,0,0,.45)', border: '1.5px solid #fff', color: '#fff' }}>{on && <Icon name="check" size={12} stroke={3} />}</span></button>; })}</div>
        {!all.length && <div style={{ fontSize: 14 }}>Pas de photo dans cette annonce.</div>}
        {to === 'client' && all.length > 0 && <Small>Regarde-les avant d'envoyer : enlève celles où on voit la plaque ou le nom du garage, sinon ton client peut retrouver le vendeur.</Small>}
      </Panel>
      <Panel title={to === 'client' ? 'Message pour ton client' : `Résumé complet pour ${nom}`} right={<button onClick={() => void copyText(text, say, 'Texte copié')} style={{ border: 'none', background: 'none', color: T.accent, fontFamily: T.font, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 36, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Icon name="copy" size={14} />Copier</button>}>
        <div style={{ fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere', userSelect: 'text' }}>{text.split('\n').map((x, i) => x ? <div key={i} style={{ padding: '1.5px 0' }}>{x}</div> : <div key={i} style={{ height: 10 }} />)}</div></Panel>
      <Small>{to === 'client' ? 'Ni le lien, ni la ville, ni ton prix d\'achat n\'y sont.' : `Attention : ce texte contient le lien et ton bénéfice. Seulement pour ${nom}.`} Les photos et le texte partent en deux fois.</Small>
    </>}
  </Sheet>;
}
