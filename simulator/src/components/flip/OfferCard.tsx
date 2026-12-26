import { T, money, tone } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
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
      {o.ana && <span className="dz-num" aria-label={`Note ${o.ana.score} sur 100`} style={{ position: 'absolute', right: 12, top: 11, padding: '4px 10px', borderRadius: 10, background: 'rgba(0,0,0,.72)', color: '#fff', fontSize: 14, fontWeight: 640 }}><span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 4, background: scoreCol(o.ana.score), marginRight: 6, position: 'relative', top: -1 }} />{o.ana.score}<span style={{ fontSize: 12, fontWeight: 540, opacity: 0.8 }}>/100</span></span>}
      <div style={{ position: 'absolute', left: 14, right: 14, bottom: 12, color: '#fff' }}><div style={{ fontSize: 21, fontWeight: 660, letterSpacing: '-0.03em', lineHeight: 1.2, overflowWrap: 'anywhere' }}>{o.model || o.title} {o.year ?? ''}</div><div className="dz-num" style={{ fontSize: 13, opacity: 0.88, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[km(o.km), boite(o.fiche?.boite ?? o.boite), o.city, o.dist != null ? `${o.dist} km` : ''].filter(Boolean).join(' · ')}</div></div>
    </div>
    <div className="dz-num" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '13px 14px 14px' }}>
      <div><div style={{ fontSize: 12.5, color: T.muted }}>{o.start ? 'Prix de départ' : 'Le vendeur demande'}</div><div style={{ fontSize: 25, fontWeight: 660, letterSpacing: '-0.045em', whiteSpace: 'nowrap' }}>{o.price ? money(o.price) : 'Non dit'}</div></div>
      {e && <div style={{ textAlign: 'right' }}><div style={{ fontSize: 12.5, color: T.muted }}>Il te reste environ</div><div style={{ fontSize: 25, fontWeight: 660, letterSpacing: '-0.045em', color: e.profit > 0 ? T.ok : T.bad, whiteSpace: 'nowrap' }}>{signed(e.profit)}</div></div>}</div>
  </div>;
  // « Va la voir » est déjà le titre de la liste : on montre plutôt à combien elle se revend, et en combien de temps
  const dit = o.statut ? DIT[o.statut] : o.presque ?? (o.good && !o.order && !o.link && e ? '' : o.verdict.titre);
  return <div role="button" tabIndex={0} onClick={onClick} onKeyDown={ev => { if (ev.key === 'Enter') onClick(); }} className="dz-press" style={{ padding: '13px 14px', cursor: 'pointer', background: on ? tone(T.accent, 0.12) : undefined }}>
    <div style={{ display: 'flex', gap: 13 }}>
      <div style={{ position: 'relative', width: 104, height: 92, flexShrink: 0, borderRadius: 14, overflow: 'hidden', background: 'var(--dz-line)', outline: on ? `3px solid ${T.accent}` : 'none' }}>
        {o.img && <img src={o.img} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
        {o.ana && <span className="dz-num" aria-label={`Note ${o.ana.score} sur 100`} style={{ position: 'absolute', left: 6, top: 6, minWidth: 26, boxSizing: 'border-box', padding: '2px 6px', borderRadius: 8, background: 'rgba(0,0,0,.74)', color: '#fff', fontSize: 12.5, fontWeight: 640, textAlign: 'center' }}><span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 3, background: scoreCol(o.ana.score), marginRight: 5, verticalAlign: 'middle', position: 'relative', top: -1 }} />{o.ana.score}</span>}
        {on && <span style={{ position: 'absolute', right: 6, bottom: 6, width: 24, height: 24, borderRadius: 12, background: T.accent, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={14} stroke={2.8} /></span>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}><span style={{ fontSize: 14.5, fontWeight: 580, letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.model || o.title} {o.year ?? ''}</span>{fresh && <span style={{ flexShrink: 0, padding: '1px 7px', borderRadius: 7, background: tone(T.accent, 0.2), color: '#8fa9ff', fontSize: 11.5, fontWeight: 600 }}>Nouvelle</span>}</div>
        <div className="dz-num" style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 1, whiteSpace: 'nowrap' }}><span style={{ fontSize: 22, fontWeight: 660, letterSpacing: '-0.04em' }}>{o.price ? money(o.price) : 'Prix non dit'}</span>{o.was ? <span style={{ fontSize: 13, color: T.muted, textDecoration: 'line-through' }}>{money(o.was)}</span> : o.start ? <span style={{ fontSize: 12.5, color: T.muted }}>au départ</span> : null}
          {e && <span style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 640, letterSpacing: '-0.025em', color: o.verdict.k === 'non' ? T.muted : e.profit > 0 ? T.ok : T.bad }}>{e.profit > 0 ? '+ ' : ''}{signed(e.profit)}</span>}</div>
        <div className="dz-num" style={{ ...one, marginTop: 3 }}>{km(o.km)}{spec ? ` · ${spec}` : ''}</div>
        <div style={one}>{[o.pro === true ? 'Garage' : o.priv ? 'Particulier' : site(o.site), o.city, o.dist != null ? `${o.dist} km` : ''].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
    {dit ? <div style={{ marginTop: 9, fontSize: 13.5, fontWeight: 560, color: o.presque ? T.warn : VC[o.verdict.k] }}>{dit}</div> : e && <div className="dz-num" style={{ marginTop: 9, fontSize: 13.5, color: T.muted }}>Revente vers {money(e.resale)}, environ {e.delai.jours} jours</div>}
    {o.has && Object.keys(o.has).length > 0 && <div style={{ marginTop: 8 }}><HasChips has={o.has} label={label} max={4} /></div>}
  </div>;
}
const one = { fontSize: 13, color: T.muted, lineHeight: 1.45, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
