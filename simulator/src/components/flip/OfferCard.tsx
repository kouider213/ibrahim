import { T, money, tone } from '../ui/Kit.tsx';
import { HasChips, VC, boite, km, scoreCol, signed, site, type Offer } from './shared.tsx';

// Carte d'une voiture (20/12, Kouider : « le prix doit être plus visible, je vois pas combien en veut le vendeur »).
// Ordre de lecture : la photo, le prix demandé en gros, la fiche courte, puis ce qu'il gagne.
const DIT: Record<string, string> = { envoyee: 'Envoyée au client', plait: 'Lui plaît', visite: 'Visite prévue', refusee: 'Refusée' };
export default function OfferCard({ o, on, fresh, label, big, onClick }: { o: Offer; big?: boolean; on?: boolean; fresh: boolean; label: (id: string) => string; onClick: () => void }) {
  const e = o.est, spec = [boite(o.fiche?.boite ?? o.boite), o.fuel, o.fiche?.hp ? `${o.fiche.hp} ch` : ''].filter(Boolean).join(' · ');
  // La meilleure du moment : la photo en grand, trois chiffres, rien d'autre
  if (big) return <div role="button" tabIndex={0} onClick={onClick} className="dz-press" style={{ borderRadius: 22, overflow: 'hidden', border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', marginBottom: 18, cursor: 'pointer' }}>
    <div style={{ position: 'relative', height: 206, background: 'var(--dz-line)' }}>
      {o.img && <img src={o.fiche?.photos?.[0] ?? o.img} alt="" referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,.38) 0%, rgba(0,0,0,0) 34%, rgba(0,0,0,0) 46%, rgba(0,0,0,.82) 100%)' }} />
      <span style={{ position: 'absolute', left: 12, top: 11, padding: '5px 10px', borderRadius: 10, background: 'rgba(0,0,0,.72)', color: '#fff', fontSize: 13, fontWeight: 650 }}>La meilleure du moment</span>
      {o.ana && <span className="dz-num" aria-label={`Note ${o.ana.score} sur 100`} style={{ position: 'absolute', right: 12, top: 11, padding: '4px 10px', borderRadius: 10, background: scoreCol(o.ana.score), color: '#fff', fontSize: 14.5, fontWeight: 740 }}>{o.ana.score}<span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>/100</span></span>}
      <div style={{ position: 'absolute', left: 14, right: 14, bottom: 12, color: '#fff' }}><div style={{ fontSize: 21, fontWeight: 720, letterSpacing: '-0.03em', lineHeight: 1.2, overflowWrap: 'anywhere' }}>{o.model || o.title} {o.year ?? ''}</div><div className="dz-num" style={{ fontSize: 13, opacity: 0.88, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[km(o.km), boite(o.fiche?.boite ?? o.boite), o.city, o.dist != null ? `${o.dist} km` : ''].filter(Boolean).join(' · ')}</div></div>
    </div>
    <div className="dz-num" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '13px 14px 14px' }}>
      <div><div style={{ fontSize: 12.5, color: T.muted }}>{o.start ? 'Prix de départ' : 'Le vendeur demande'}</div><div style={{ fontSize: 25, fontWeight: 740, letterSpacing: '-0.045em', whiteSpace: 'nowrap' }}>{o.price ? money(o.price) : 'Non dit'}</div></div>
      {e && <div style={{ textAlign: 'right' }}><div style={{ fontSize: 12.5, color: T.muted }}>Il te reste environ</div><div style={{ fontSize: 25, fontWeight: 740, letterSpacing: '-0.045em', color: e.profit > 0 ? T.ok : T.bad, whiteSpace: 'nowrap' }}>{signed(e.profit)}</div></div>}</div>
  </div>;
  return <div role="button" tabIndex={0} onClick={onClick} className="dz-press" style={{ padding: 12, cursor: 'pointer', background: on ? tone(T.accent, 0.1) : undefined }}>
    <div style={{ display: 'flex', gap: 13 }}>
      <div style={{ position: 'relative', width: 122, height: 104, flexShrink: 0, borderRadius: 14, overflow: 'hidden', background: 'var(--dz-line)', outline: on ? `3px solid ${T.accent}` : 'none' }}>
        {o.img && <img src={o.img} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
        {o.ana && <span className="dz-num" aria-label={`Note ${o.ana.score} sur 100`} style={{ position: 'absolute', left: 6, top: 6, minWidth: 26, boxSizing: 'border-box', padding: '2px 6px', borderRadius: 8, background: scoreCol(o.ana.score), color: '#fff', fontSize: 12.5, fontWeight: 700, textAlign: 'center' }}>{o.ana.score}</span>}
        {fresh && <span style={{ position: 'absolute', left: 6, bottom: 6, padding: '2px 7px', borderRadius: 7, background: 'rgba(0,0,0,.72)', color: '#fff', fontSize: 11, fontWeight: 650 }}>Nouvelle</span>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 600, letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.model || o.title} {o.year ?? ''}</div>
        <div className="dz-num" style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 1, whiteSpace: 'nowrap' }}><span style={{ fontSize: 23, fontWeight: 720, letterSpacing: '-0.04em' }}>{o.price ? money(o.price) : 'Prix non dit'}</span>{o.was ? <span style={{ fontSize: 12.5, color: T.muted, textDecoration: 'line-through' }}>{money(o.was)}</span> : o.price ? <span style={{ fontSize: 12, color: T.muted }}>{o.start ? 'départ' : 'demandé'}</span> : null}</div>
        <div className="dz-num" style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.4, marginTop: 2 }}>{km(o.km)}{spec ? ` · ${spec}` : ''}</div>
        <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[o.pro === true ? 'Garage' : o.priv ? 'Particulier' : site(o.site), o.city, o.dist != null ? `${o.dist} km` : ''].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
    <div className="dz-num" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13 }}>
      <span style={{ flex: 1, minWidth: 0, fontWeight: 600, color: o.presque ? T.warn : VC[o.verdict.k], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.statut ? DIT[o.statut] : o.presque ?? o.verdict.titre}</span>
      {e && <span style={{ whiteSpace: 'nowrap', color: T.muted }}>pour toi <b style={{ fontSize: 15, fontWeight: 700, color: e.profit > 0 ? T.ok : T.bad }}>{signed(e.profit)}</b></span>}
    </div>
    {o.has && Object.keys(o.has).length > 0 && <div style={{ marginTop: 8 }}><HasChips has={o.has} label={label} max={4} /></div>}
  </div>;
}
