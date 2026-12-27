// « Ma photo ou le style du site ? » (27/12) : ses photos avant publication (ou une photo déjà en ligne), la version préparée
// à côté, il touche celle qu'il veut. Rien ne part sur le site avant « Mettre en ligne ».
import { useEffect, useRef, useState } from 'react';
import { business } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { T, tone, Btn } from './Kit.tsx';
import type { GalleryKind } from './PhotoGallery.tsx';

export interface Choice { src: string; styled?: string; style?: 'studio' | 'lumiere'; warn?: string | null; err?: string; use: 'mine' | 'styled' }

/** 2000 px au plus, à l'endroit : 15 photos d'iPhone passent en 4G. Format illisible ici → photo telle quelle. */
export async function shrinkPhoto(f: File, max = 2000): Promise<string> {
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }), s = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s); c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    return c.toDataURL('image/jpeg', 0.88);
  } catch {
    return await new Promise((ok, no) => { const r = new FileReader(); r.onloadend = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(f); });
  }
}

export default function PhotoChoice({ kind, items, setItems, online, busy, onPublish, onCancel }: {
  kind: GalleryKind; items: Choice[]; setItems: (f: (l: Choice[]) => Choice[]) => void; online: boolean; busy: boolean; onPublish: () => void; onCancel: () => void;
}) {
  const [work, setWork] = useState<string | null>(null), alive = useRef(true), started = useRef(false);
  const patch = (src: string, p: Partial<Choice>) => setItems(l => l.map(x => x.src === src ? { ...x, ...p } : x));
  const prepare = async (src: string) => {
    setWork(src); patch(src, { err: undefined });
    try { const r = await business.stylePhoto(kind, src); if (alive.current) patch(src, { styled: r.image, style: r.style, warn: r.warn }); }
    catch (e) { if (alive.current) patch(src, { err: errMsg(e, 'Préparation impossible. Réessaie.') }); }
    finally { if (alive.current) setWork(null); }
  };
  // La première photo (celle du site) se prépare toute seule ; les autres quand il le demande
  useEffect(() => { alive.current = true; if (!started.current && items[0]) { started.current = true; void prepare(items[0].src); } return () => { alive.current = false; }; }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  const name = (c: Choice) => (c.style ?? (kind === 'property' ? 'lumiere' : 'studio')) === 'studio' ? 'Style du site' : 'Photo éclaircie';
  const changed = items.some(x => x.use === 'styled');

  const tile = (c: Choice, which: 'mine' | 'styled') => {
    const on = c.use === which, img = which === 'mine' ? c.src : c.styled;
    return (
      <button key={which} disabled={!img || busy} aria-pressed={on} onClick={() => patch(c.src, { use: which })}
        style={{ padding: 0, border: `2px solid ${on ? T.accent : T.line}`, borderRadius: 15, overflow: 'hidden', background: T.surface2, cursor: img ? 'pointer' : 'default', fontFamily: T.font, minWidth: 0, textAlign: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: '4/3', background: 'rgba(127,127,127,0.12)' }}>
          {img ? <img src={img} alt={which === 'mine' ? 'Ma photo' : name(c)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            : <span style={{ padding: 10, fontSize: 13, lineHeight: 1.35, color: T.muted }}>{work === c.src ? 'Je prépare la photo… 10 à 20 secondes' : 'En attente'}</span>}
        </span>
        <span style={{ display: 'block', padding: '10px 6px', fontSize: 14, fontWeight: 620, color: on ? T.accent : T.text }}>{on ? '✓ ' : ''}{which === 'mine' ? 'Ma photo' : name(c)}</span>
      </button>
    );
  };

  return (
    <div>
      <div style={{ fontSize: 14.5, lineHeight: 1.45, color: T.muted, marginBottom: 14 }}>Touche la photo que tu veux sur le site. C'est toujours ta vraie {kind === 'property' ? 'photo' : 'voiture'}, rien n'est inventé.</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {items.map((c, i) => (
          <div key={c.src.slice(-60) + i}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
              {tile(c, 'mine')}
              {c.styled || work === c.src ? tile(c, 'styled') : (
                <button disabled={!!work || busy} onClick={() => void prepare(c.src)} style={{ borderRadius: 15, border: `1.5px dashed ${T.lineStrong}`, background: 'transparent', color: work ? T.faint : T.accent, fontSize: 14, fontWeight: 620, padding: 12, lineHeight: 1.35, fontFamily: T.font, cursor: 'pointer' }}>
                  {c.err ? 'Réessayer' : `Voir en ${kind === 'property' ? 'plus clair' : 'style du site'}`}
                </button>
              )}
            </div>
            {(c.err || c.warn) && <div style={{ marginTop: 8, padding: '9px 11px', borderRadius: 11, fontSize: 13, lineHeight: 1.4, color: T.text, background: tone(c.err ? T.bad : T.warn, 0.12) }}>{c.err ?? c.warn}</div>}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
        <Btn onClick={onCancel} disabled={busy} style={{ flex: 1 }}>Annuler</Btn>
        <Btn variant="primary" onClick={onPublish} disabled={busy || (online && !changed)} style={{ flex: 1.6 }}>{busy ? 'Envoi…' : 'Mettre en ligne'}</Btn>
      </div>
    </div>
  );
}
