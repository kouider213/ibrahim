import { useState } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, tone, money, Btn, Sheet, Field, inputStyle, Empty } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Panel, List, Item, Meter, Ring, Sparkline, StatStrip } from '../ui/Pro.tsx';
import { ErrBox, Line, Sep, Small, Warn, dmy, num, post, signed, type Capital, type Data, type Mv } from './shared.tsx';

// MON CAPITAL (20/12, Kouider : « construire un capital avec l'achat-revente, ensuite construire FIK Conciergerie »). Kouider seul.
// Tout vient du serveur (flip-capital.ts) : l'argent qu'il dit avoir mis, ses achats et ses ventes. Jamais son épargne.
type On = Extract<Capital, { on: true }>;
type Ask = 'depart' | 'mis' | 'repris' | 'fik' | 'but';
const ASK: Record<Ask, { t: string; sub?: string; label: string; hint?: string; ok: string }> = {
  depart: { t: 'Commencer', sub: 'Pour acheter des voitures', label: 'Argent prêt aujourd\'hui (€)', hint: 'Seulement ce que tu mets pour les voitures, pas ton épargne. Ne compte pas l\'argent déjà mis dans une voiture. 0 marche aussi.', ok: 'Commencer' },
  mis: { t: 'Ajouter de l\'argent', label: 'Montant (€)', hint: 'Tes ventes s\'ajoutent toutes seules. Note ici seulement l\'argent que tu mets en plus.', ok: 'Ajouter' },
  repris: { t: 'Reprendre de l\'argent', label: 'Montant (€)', ok: 'Reprendre' },
  fik: { t: 'Mettre dans FIK', sub: 'Compté dans ton objectif', label: 'Montant (€)', ok: 'Noter' },
  but: { t: 'Ton objectif', sub: 'Pour construire FIK Conciergerie', label: 'Il me faut (€)', hint: 'Tu peux le changer quand tu veux.', ok: 'Garder' },
};
const MV: Record<Mv['k'], { t: string; i: string; c: string }> = { mis: { t: 'Argent ajouté', i: 'plus', c: '#12b76a' }, repris: { t: 'Argent repris', i: 'minus', c: '#94a3b8' }, fik: { t: 'Mis dans FIK', i: 'building', c: '#3d6bff' } };

export default function CapitalPanel({ d, say, reload, onSearch }: { d: Data; say: (t: string) => void; reload: () => Promise<void>; onSearch: () => void }) {
  const [ask, setAsk] = useState<Ask | null>(null), [mv, setMv] = useState<Mv | null>(null), [busy, setBusy] = useState(false), c = d.capital;
  const sheet = <>{ask && <AskSheet k={ask} now={c?.on ? c : null} onClose={() => setAsk(null)} onDone={async m => { setAsk(null); await reload(); say(m); }} />}
    {mv && <MvSheet m={mv} onClose={() => setMv(null)} onDone={async m => { setMv(null); await reload(); say(m); }} />}</>;
  if (!c) return <Empty icon="⚠️" title="Capital indisponible" text="Je n'ai pas pu le lire. Rien n'est perdu." action={<Btn onClick={() => void reload()}>Réessayer</Btn>} />;
  if (!c.on) return <>
    <Panel><div style={{ fontSize: 24, fontWeight: 660, letterSpacing: '-0.035em', lineHeight: 1.2 }}>Des voitures, puis FIK Conciergerie</div>
      <div style={{ fontSize: 15, lineHeight: 1.5, color: T.muted, margin: '8px 0 16px' }}>Dis-moi avec combien tu commences. Chaque vente fait grandir ton capital, et tu vois ce qu'il reste à faire.</div>
      <Btn variant="primary" onClick={() => setAsk('depart')} style={{ width: '100%' }}>Commencer</Btn></Panel>
    <Small>Toi seul vois cette page.</Small>{sheet}</>;

  const trop = c.acheter >= 500 && d.cfg.budget > c.acheter, limit = async () => { if (busy) return; setBusy(true); try { await post('/cfg', { budget: c.acheter }); await reload(); say(`Je cherche jusqu'à ${money(c.acheter)}`); onSearch(); } catch (e) { say(`❌ ${errText(e)}`); } finally { setBusy(false); } };
  return <>
    <Panel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13, color: T.muted }}>Capital voitures</div>
          <div className="dz-num" style={{ fontSize: 'clamp(30px, 11vw, 42px)', fontWeight: 660, letterSpacing: '-0.05em', lineHeight: 1.1, whiteSpace: 'nowrap' }}>{money(c.total)}</div>
          {c.gain !== 0 && <div className="dz-num" style={{ fontSize: 14, color: c.gain > 0 ? T.ok : T.bad, marginTop: 3 }}>{signed(c.gain)} grâce à tes ventes</div>}</div>
        {c.pct != null && <Ring pct={c.pct} size={68} stroke={7} color={T.ok}><span className="dz-num" style={{ fontSize: 17, fontWeight: 660 }}>{c.pct} %</span></Ring>}</div>
      {c.courbe.length > 1 && <div style={{ marginTop: 14 }}><Sparkline values={c.courbe} height={54} id="cap" /></div>}
    </Panel>
    <StatStrip items={[{ label: 'Disponible', value: money(c.dispo), color: c.dispo < 0 ? T.bad : undefined }, { label: 'Dans des voitures', value: money(c.bloque) }]} />
    {c.suivant && <Panel style={{ borderColor: tone(c.dispo < 0 ? T.bad : T.ok, 0.4) }}><div style={{ fontSize: 13, color: T.muted, marginBottom: 4 }}>Maintenant</div><div style={{ fontSize: 17, fontWeight: 650, lineHeight: 1.35, letterSpacing: '-0.02em' }}>{c.suivant}</div></Panel>}
    <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}><Btn variant="primary" onClick={() => setAsk('mis')} style={{ flex: 1.3 }}>Ajouter</Btn><Btn onClick={() => setAsk('repris')} style={{ flex: 1 }}>Reprendre</Btn></div>

    <Panel title="Le chemin">{c.etapes.map((e, i) => <div key={e.id} style={{ display: 'flex', gap: 12, padding: '10px 0', borderTop: i ? '1px solid var(--dz-line)' : undefined }}>
      <span style={{ width: 26, height: 26, borderRadius: 13, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 660, background: e.fait ? T.ok : 'var(--dz-line)', color: e.fait ? '#fff' : T.muted }}>{e.fait ? <Icon name="check" size={15} stroke={3} /> : i + 1}</span>
      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15.5, fontWeight: 620, lineHeight: 1.3 }}>{e.titre}</div><div className="dz-num" style={{ fontSize: 13, color: T.muted, lineHeight: 1.4, marginTop: 2 }}>{e.sub}</div>{!e.fait && e.pct > 0 && <div style={{ marginTop: 8 }}><Meter pct={e.pct} color={T.ok} /></div>}</div></div>)}
      {c.but == null && <Btn variant="primary" onClick={() => setAsk('but')} style={{ width: '100%', marginTop: 8 }}>Choisir mon objectif</Btn>}</Panel>

    {c.but != null && <Panel title="Pour FIK Conciergerie" right={<button onClick={() => setAsk('but')} style={{ background: 'none', border: 0, color: T.muted, fontSize: 14, padding: '8px 4px', cursor: 'pointer' }}>Changer</button>}>
      <Line l="Objectif" v={money(c.but)} />{c.fik > 0 && <Line l="Déjà mis dans FIK" v={money(c.fik)} />}<Line strong l="Il reste" v={money(c.reste ?? 0)} />
      {!!c.reste && c.ventes != null && <Sep><Line l="Ventes à faire" v={`environ ${c.ventes}`} why={c.vrai ? `À ${money(c.parVente)} net, la moyenne de tes ventes` : `Si tu gagnes ${money(c.parVente)} à chaque fois, ton minimum. Après 3 ventes, je compte avec tes vrais chiffres.`} />{c.mois != null && <Line l="Durée" v={`environ ${c.mois} mois`} why={`Une voiture à la fois, ${c.jours} jours chacune`} />}</Sep>}
      {!!c.reste && c.ventes == null && <Warn l={['Tes ventes ne laissent rien en moyenne. Achète moins cher avant de continuer.']} />}
      {c.dispo > 0 && <Btn onClick={() => setAsk('fik')} style={{ width: '100%', marginTop: 10 }}>Mettre de l'argent dans FIK</Btn>}</Panel>}

    <Panel title="Ta prochaine voiture">
      <Line strong l="Prix maximum" v={money(c.acheter)} why={`Je garde ${money(c.frais)} pour les frais`} />{c.garder > 0 && <Line l="Mis de côté pour les impôts" v={money(c.garder)} why="Déjà enlevé de ton disponible" />}
      {trop && <><Warn l={[`Ta recherche va jusqu'à ${money(d.cfg.budget)}, plus que ce que tu peux payer.`]} /><Btn variant="primary" disabled={busy} onClick={() => void limit()} style={{ width: '100%', marginTop: 12 }}>Chercher jusqu'à {money(c.acheter)}</Btn></>}</Panel>
    {c.mv.length > 0 && <List title="Mouvements">{c.mv.map(m => <Item key={m.id} icon={MV[m.k].i} color={MV[m.k].c} title={MV[m.k].t} sub={dmy(m.d)} value={signed(m.k === 'mis' ? m.eur : -m.eur)} onClick={() => setMv(m)} chevron />)}</List>}
    <Small>Tes achats et tes ventes viennent de « {d.associe ? 'Nos voitures' : 'Mes voitures'} ». Toi seul vois cette page.</Small>{sheet}
  </>;
}

function AskSheet({ k, now, onClose, onDone }: { k: Ask; now: On | null; onClose: () => void; onDone: (m: string) => Promise<void> }) {
  const a = ASK[k], [v, setV] = useState(k === 'but' && now?.but ? String(now.but) : ''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), n = num(v);
  const save = async () => { if (busy || n == null) return; setBusy(true); setErr(''); try { await onDone((await post<{ message: string }>('/capital', { quoi: k, eur: n })).message); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return <Sheet title={a.t} subtitle={a.sub} onClose={onClose} footer={<Btn variant="primary" disabled={busy || n == null || n < 0 || (n === 0 && k !== 'depart')} onClick={() => void save()} style={{ flex: 1 }}>{busy ? 'J\'enregistre…' : a.ok}</Btn>}>
    <ErrBox t={err} /><Field label={a.label} hint={a.hint ?? (now && (k === 'repris' || k === 'fik') ? `Disponible : ${money(now.dispo)}` : undefined)}><input value={v} onChange={e => setV(e.target.value)} inputMode="decimal" autoFocus style={inputStyle} /></Field>
  </Sheet>;
}
function MvSheet({ m, onClose, onDone }: { m: Mv; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const del = async () => { if (busy) return; setBusy(true); setErr(''); try { await onDone((await post<{ message: string }>('/capital', { quoi: 'retirer', id: m.id })).message); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return <Sheet title={MV[m.k].t} subtitle={dmy(m.d)} onClose={onClose} footer={<Btn variant="ghost" color={T.bad} disabled={busy} onClick={() => void del()} style={{ flex: 1 }}>{busy ? 'Je retire…' : 'Retirer cette ligne'}</Btn>}><ErrBox t={err} /><Line strong l="Montant" v={money(m.eur)} /><Small>Noté par erreur ? Retire-la, le calcul se refait.</Small></Sheet>;
}
