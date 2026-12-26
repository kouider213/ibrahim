import { useState } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, money, Btn, Field, inputStyle, Empty } from '../ui/Kit.tsx';
import { Panel, List, Item, Meter, Pill, StatStrip } from '../ui/Pro.tsx';
import { Bullets, ErrBox, Line, Sep, Small, km, num, post, signed, type Cfg, type Data, type Est } from './shared.tsx';

interface Cote { model: string; year: number; km: number | null; price: number | null; est: Est; faibles: string[] }
/** « Combien elle vaut ? » : sans annonce, pour une voiture proposée dans la rue ou par un ami. */
export function Estimer({ cfg, associe }: { cfg: Cfg; associe: string | null }) {
  const [v, setV] = useState({ model: '', year: '', km: '', price: '' }), [fuel, setFuel] = useState('Essence'), [r, setR] = useState<Cote | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const run = async () => { if (busy) return; setBusy(true); setErr(''); try { setR(await post<Cote>('/cote', { ...v, price: num(v.price) ?? undefined, fuel })); } catch (e) { setErr(errText(e)); setR(null); } finally { setBusy(false); } };
  const f = (k: keyof typeof v, label: string, ph: string, text = false) => <Field label={label}><input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} placeholder={ph} inputMode={text ? undefined : 'numeric'} list={text ? 'flip-models' : undefined} style={inputStyle} /></Field>;
  return <>
    <Panel title="Combien elle vaut ?">
      {f('model', 'Marque et modèle', 'Toyota Yaris', true)}<datalist id="flip-models">{cfg.models.map(m => <option key={m} value={m} />)}</datalist>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }}>{f('year', 'Année', '2012')}{f('km', 'Km', '140000')}{f('price', 'Prix (€)', '')}</div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>{['Essence', 'Diesel', 'Hybride'].map(x => <Pill key={x} on={fuel === x} onClick={() => setFuel(x)}>{x}</Pill>)}</div>
      <Btn variant="primary" disabled={busy || !v.model.trim() || !v.year.trim()} onClick={() => void run()} style={{ width: '100%' }}>{busy ? 'Je compare les annonces…' : 'Estimer'}</Btn>
    </Panel>
    <ErrBox t={err} />
    {r && <><StatStrip items={[{ label: 'Elle se vend', value: money(r.est.resale), sub: 'prudent' }, { label: 'Paie au plus', value: money(r.est.max), color: T.ok }, { label: 'Pour vendre', value: `${r.est.delai.jours} j`, sub: 'environ' }]} />
      <Panel title={`${r.model} ${r.year}, ${km(r.km)}`}><Line l="À afficher" v={money(r.est.affiche)} /><Line l="Pour vendre vite" v={money(r.est.rapide)} /><Line l="Frais entre l'achat et la vente" v={money(r.est.frais)} />{r.price != null && <Sep><Line strong l={`Si tu la paies ${money(r.price)}`} v={signed(r.est.profit)} col={r.est.profit > 0 ? T.ok : T.bad} /></Sep>}<Small>{r.est.n} voitures semblables en vente, la plupart entre {money(r.est.bas)} et {money(r.est.haut)}. Sans réparation et avant impôts.</Small></Panel>
      {r.faibles.length > 0 && <Panel title="À vérifier sur ce modèle"><Bullets l={r.faibles} icon="search" col={T.warn} /></Panel>}</>}
    <Calc cfg={cfg} associe={associe} />
  </>;
}

function Calc({ cfg, associe }: { cfg: Cfg; associe: string | null }) {
  const [v, setV] = useState({ achat: '', frais: String(cfg.frais + 151 + (cfg.garde === 'rue' ? 130 + cfg.assurance + 10 : 150)), vente: '', lui: '' });
  const a = num(v.achat), fr = num(v.frais) ?? 0, s = num(v.vente), lui = Math.min(num(v.lui) ?? 0, a ?? 0), g = a != null && s != null ? s - a - fr : null;
  const f = (k: keyof typeof v, label: string) => <Field label={label}><input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>;
  return <Panel title="Calcul libre"><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('vente', 'Revente (€)')}{f('frais', 'Frais (€)')}{f('achat', 'Prix payé (€)')}{associe && f('lui', `Payé par ${associe} (€)`)}</div>
    {s != null && <Sep><Line strong l="Ne paie pas plus de" v={money(Math.max(0, s - fr - cfg.minProfit))} why={`Pour garder ${money(cfg.minProfit)} de bénéfice`} />
      {g != null && <Line strong l={g >= 0 ? 'Bénéfice' : 'Perte'} v={money(Math.abs(g))} col={g > 0 ? T.ok : T.bad} />}
      {associe && g != null && g > 0 && <><Line l="Kouider reprend" v={money(a! - lui + fr + g / 2)} /><Line l={`${associe} reprend`} v={money(lui + g / 2)} /></>}</Sep>}
  </Panel>;
}

/** Quels modèles rapportent, d'après les annonces lues. */
type M = Data['marche'][number];
export function Marche({ d, onModel, onUnhide }: { d: Data; onModel: (m: string) => void; onUnhide: () => void }) {
  const l = d.marche.filter(m => m.annonces || m.offres), mois = d.bilan.mois;
  const [all, setAll] = useState(false), by = (x: M, y: M) => (y.gain ?? -9999) - (x.gain ?? -9999), bon = l.filter(m => m.bonnes > 0).sort(by), autres = l.filter(m => !m.bonnes).sort(by), top = Math.max(1, ...l.map(m => m.gain ?? 0));
  const row = (m: M) => <div key={m.model} role={m.offres ? 'button' : undefined} onClick={m.offres ? () => onModel(m.model) : undefined} className={m.offres ? 'dz-press' : undefined} style={{ padding: '12px 14px', cursor: m.offres ? 'pointer' : undefined }}>
    <div className="dz-num" style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><span style={{ flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: 600, letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.model}</span><span style={{ fontSize: 16, fontWeight: 680, color: m.gain == null || m.gain < d.cfg.minProfit ? T.muted : m.gain > 0 ? T.ok : T.bad, whiteSpace: 'nowrap' }}>{m.gain != null ? signed(m.gain) : '—'}</span></div>
    <div style={{ margin: '8px 0 6px' }}><Meter pct={Math.max(0, m.gain ?? 0) / top * 100} color={m.bonnes ? T.ok : 'rgba(var(--dz-ink-rgb),0.28)'} height={5} /></div>
    <div className="dz-num" style={{ fontSize: 12.5, color: T.muted }}>{[m.offres ? `${m.offres} annonce${m.offres > 1 ? 's' : ''} repérée${m.offres > 1 ? 's' : ''}` : 'rien en ce moment', m.prix ? `prix courant ${money(m.prix)}` : '', m.jours != null ? `parties en ${m.jours}\u00a0j` : ''].filter(Boolean).join(' · ')}</div></div>;
  if (!l.length) return <Empty icon="📊" title="Pas encore de chiffres" text="Lance une recherche : je classerai les modèles qui rapportent le plus." />;
  return <>
    {bon.length > 0 && <List title="À aller voir maintenant">{bon.map(row)}</List>}
    {autres.length > 0 && <List title={bon.length ? 'À surveiller' : 'Les modèles qui rapportent'}>{(all ? autres : autres.slice(0, 6)).map(row)}</List>}
    {autres.length > 6 && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : `Voir les ${autres.length} modèles`}</Btn>}
    <Small>Bénéfice net du milieu, sur les trois meilleures annonces du moment. « À surveiller » : il reste un point à vérifier ou un prix à négocier. « Parties » : annonces disparues ces 30 derniers jours, sans doute vendues.</Small>
    {d.total.vendues > 0 && <Panel title="Tes ventes" style={{ marginTop: 14 }}><Line strong l="Bénéfice total" v={signed(d.total.gain)} col={d.total.gain > 0 ? T.ok : T.bad} />{d.bilan.rendement != null && <Line l="Pour 100 € mis" v={`${d.bilan.rendement >= 0 ? '+' : '−'} ${money(Math.abs(d.bilan.rendement))}`} />}{d.total.moyen != null && <Line l="Par voiture" v={signed(d.total.moyen)} />}{d.bilan.ecart != null && <Line l="Écart avec mes prévisions" v={`${d.bilan.ecart >= 0 ? '+' : '−'} ${money(Math.abs(d.bilan.ecart))}`} />}{d.bilan.mieux && <Line l={`Meilleure : ${d.bilan.mieux.title}`} v={signed(d.bilan.mieux.gain)} />}{d.bilan.pertes > 0 && <Line l="Vendues à perte" v={String(d.bilan.pertes)} />}{mois.length > 1 && <Sep>{mois.map(x => <Line key={x.m} l={new Date(`${x.m}-15`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })} v={signed(x.gain)} />)}</Sep>}</Panel>}
    {!!d.journal?.length && <Panel title="Ce que j'ai fait" style={{ marginTop: 14 }}>{d.journal.slice(0, 6).map(j => <Line key={j.at} l={new Date(j.at).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} v={`${j.vues.toLocaleString('fr-FR')} annonces`} why={`${j.quoi === 'complet' ? 'Tout relu' : 'Nouveautés'} : ${j.neuves} nouvelle${j.neuves > 1 ? 's' : ''}, ${j.bonnes} à aller voir`} />)}</Panel>}
    {d.caches > 0 && <List style={{ marginTop: 14 }}><Item icon="undo" color="#94a3b8" title="Remettre les annonces cachées" sub={`${d.caches} que tu ne voulais plus voir`} onClick={onUnhide} /></List>}
  </>;
}
