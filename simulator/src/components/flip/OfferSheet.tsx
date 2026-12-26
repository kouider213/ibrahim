import { useState } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, tone, money, Btn, Sheet, Field, inputStyle } from '../ui/Kit.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Panel, List, Item, Pill, Ring, StatStrip } from '../ui/Pro.tsx';
import ShareSheet from './ShareSheet.tsx';
import { Bullets, ErrBox, HasChips, Line, Seg, Sep, Small, VC, Warn, boite, copyText, days, dmy, go, km, post, scoreCol, signed, site, type Offer, type Statut } from './shared.tsx';

export function LinkSheet({ analyse, onClose, onDone }: { analyse: (b: { url: string }) => Promise<Offer>; onClose: () => void; onDone: (o: Offer) => void }) {
  const [u, setU] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const run = async () => { if (busy) return; setBusy(true); setErr(''); try { onDone(await analyse({ url: u })); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return <Sheet title="Analyser une annonce" subtitle="AutoScout24 ou 2ememain" onClose={onClose} footer={<Btn variant="primary" disabled={busy || !u.trim()} onClick={() => void run()} style={{ flex: 1 }}>{busy ? 'Je lis l\'annonce…' : 'Analyser'}</Btn>}>
    <ErrBox t={err} />
    <Field label="Lien de l'annonce" hint="Je lis tout le texte, la fiche et les photos, puis je compare les prix. Compte jusqu'à une minute."><input value={u} onChange={e => setU(e.target.value)} placeholder="https://…" inputMode="url" autoCapitalize="none" style={inputStyle} /></Field>
  </Sheet>;
}

const STATUTS: Array<[Statut, string]> = [['envoyee', 'Envoyée'], ['plait', 'Lui plaît'], ['visite', 'Visite'], ['refusee', 'Refusée']], WHY = ['Prix', 'Kilomètres', 'Couleur', 'Options', 'Année', 'État', 'Autre'];
type Tab = 'resume' | 'calcul' | 'nego' | 'fiche';
export default function OfferSheet({ o: first, dispo, nom, label, say, analyse, onClose, onHide, onFollow, onStatut }: { o: Offer; dispo?: number; nom: string; label: (id: string) => string; onStatut: () => Promise<void>; say: (t: string) => void; analyse: (b: { id: string; order?: string }) => Promise<Offer>; onClose: () => void; onHide: () => void; onFollow: () => void }) {
  const [o, setO] = useState(first), [m, setM] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [pic, setPic] = useState(0), [tab, setTab] = useState<Tab>('resume'), [sharing, setSharing] = useState(false), [why, setWhy] = useState(false);
  const statut = async (x: Statut | '', w?: string) => { setErr(''); try { const z = await post<{ message: string }>(`/client/${o.order}/statut`, { offre: o.id, s: x, why: w }); say(z.message); setWhy(false); setO({ ...o, statut: x || null }); await onStatut(); if (x === 'refusee') onClose(); } catch (e) { setErr(errText(e)); } };
  const deep = async () => { if (busy) return; setBusy(true); setErr(''); try { setO({ ...await analyse({ id: o.id, order: o.order }), ...(o.order ? { order: o.order, kit: o.kit, statut: o.statut } : {}) }); setM(0); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const e = o.est, a = o.ana, r = o.rep, f = o.fiche, full = r?.by === 'ia' && r.photos > 0, col = VC[o.verdict.k], on = days(f?.since), pics = f?.photos?.length ? f.photos : o.img ? [o.img] : [], msg = o.messages[m] ?? o.messages[0]!;
  const info: Array<[string, string | undefined | false]> = [['Première mise en circulation', f?.firstReg], ['Moteur', [f?.cc, f?.hp && `${f.hp} ch`].filter(Boolean).join(', ') || undefined], ['Boîte', boite(f?.boite) || undefined], ['Norme', f?.euro], ['Propriétaires avant', f?.owners ? String(f.owners) : undefined], ['Carnet complet', f?.carnet && 'annoncé'], ['Dernier entretien', f?.entretien], ['Distribution faite', f?.courroie], ['Accident', f?.accident === 'non' ? 'aucun, selon l\'annonce' : f?.accident === 'repare' ? 'réparé' : undefined], ['Garantie', f?.garantie], ['Couleur', f?.couleur], ['Intérieur', [f?.garn, f?.inter].filter(Boolean).join(', ') || undefined], ['Portes et places', [f?.portes && `${f.portes} portes`, f?.places && `${f.places} places`].filter(Boolean).join(', ') || undefined], ['En ligne depuis', on != null && (on ? `${on} jours` : 'aujourd\'hui')], ['Vues et favoris', f?.views || f?.saves ? `${f?.views ?? '?'} vues, ${f?.saves ?? 0} favoris` : undefined], ['Meilleure offre publique', f?.offre ? `${money(f.offre)}${f.nOffres && f.nOffres > 1 ? ` (${f.nOffres} offres)` : ''}` : undefined], ['Contrôle technique', r?.ct]];
  return (
    <Sheet title={`${o.model || o.title} ${o.year ?? ''}`} subtitle={[km(o.km), o.city, o.pro === true ? 'garage' : o.priv ? 'particulier' : ''].filter(Boolean).join(' · ')} onClose={onClose} footer={<>
      <Btn variant="ghost" onClick={() => go(o.url)} style={{ flex: 1, padding: '0 8px' }}>Annonce</Btn>{o.order ? <><Btn variant="ghost" onClick={onFollow} style={{ flex: 1, padding: '0 8px' }}>Je la suis</Btn><Btn variant="primary" onClick={() => setSharing(true)} style={{ flex: 1.2, padding: '0 8px' }}><Icon name="send" size={16} />Envoyer</Btn></> : <><Btn variant="ghost" onClick={() => setSharing(true)} style={{ flex: 1, padding: '0 8px' }}>Envoyer</Btn><Btn variant="primary" onClick={onFollow} style={{ flex: 1.2, padding: '0 8px' }}>Je la suis</Btn></>}</>}>
      {sharing && <ShareSheet o={o} nom={nom} say={say} onClose={() => setSharing(false)} />}
      <Seg<Tab> items={[['resume', 'Résumé'], ['calcul', 'Calcul'], ['nego', o.order ? 'Client' : 'Négocier'], ['fiche', 'Fiche']]} value={tab} onChange={setTab} />
      {tab === 'resume' && pics.length > 0 && <div style={{ position: 'relative', marginBottom: 12 }}><div className="dz-scroll" onScroll={ev => { const x = ev.currentTarget, i = Math.round(x.scrollLeft / Math.max(1, x.clientWidth)); if (i !== pic) setPic(i); }} style={{ display: 'flex', overflowX: 'auto', scrollSnapType: 'x mandatory', borderRadius: 18, background: 'var(--dz-line)', overscrollBehaviorX: 'contain' }}>{pics.map((u, i) => <img key={u} src={u} alt={i ? '' : o.title} loading={i > 1 ? 'lazy' : undefined} referrerPolicy="no-referrer" onClick={ev => { const x = ev.currentTarget.parentElement!; x.scrollTo({ left: i + 1 < pics.length ? x.clientWidth * (i + 1) : 0, behavior: 'smooth' }); }} style={{ width: '100%', height: 232, flexShrink: 0, objectFit: 'cover', scrollSnapAlign: 'start', scrollSnapStop: 'always', display: 'block' }} />)}</div>{pics.length > 1 && <span className="dz-num" style={{ position: 'absolute', right: 10, bottom: 10, padding: '4px 10px', borderRadius: 12, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 12 }}>{pic + 1}/{pics.length}</span>}</div>}
      {tab !== 'fiche' && <div className="dz-num" style={{ display: 'flex', alignItems: 'flex-end', gap: 12, margin: '2px 2px 14px' }}>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13, color: T.muted }}>{o.start ? 'Prix de départ du vendeur' : 'Le vendeur demande'}</div><div style={{ fontSize: 36, fontWeight: 660, letterSpacing: '-0.045em', lineHeight: 1.1, whiteSpace: 'nowrap' }}>{o.price ? money(o.price) : 'Non dit'}</div>{o.was ? <div style={{ fontSize: 13, color: T.ok, marginTop: 2 }}>Baissé, avant {money(o.was)}</div> : null}</div>
        {e && <div style={{ textAlign: 'right' }}><div style={{ fontSize: 13, color: T.muted }}>Ne paie pas plus de</div><div style={{ fontSize: 23, fontWeight: 660, letterSpacing: '-0.035em', color: e.max >= o.price ? T.ok : T.warn, whiteSpace: 'nowrap' }}>{money(e.max)}</div></div>}</div>}
      {tab === 'resume' && <Panel><div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 18, fontWeight: 660, color: col, lineHeight: 1.25 }}>{o.verdict.titre}</div><div style={{ fontSize: 14.5, lineHeight: 1.45, marginTop: 4, overflowWrap: 'anywhere' }}>{o.verdict.why}</div>{dispo != null && a && !e?.client && dispo < a.cash && <div className="dz-num" style={{ fontSize: 13.5, color: T.muted, marginTop: 6 }}>Il te manque {money(a.cash - dispo)} pour celle-ci, frais compris.</div>}</div>
        {a && <Ring pct={a.score} size={62} stroke={6} color={scoreCol(a.score)}><span className="dz-num" style={{ fontSize: 18, fontWeight: 660 }}>{a.score}</span><span style={{ fontSize: 11, color: T.muted, marginTop: -2 }}>sur 100</span></Ring>}</div></Panel>}
      {tab === 'resume' && o.has && Object.keys(o.has).length > 0 && <Panel title={`Ce que veut ton client${o.match != null ? ` (${o.match} %)` : ''}`}><HasChips has={o.has} label={label} />{o.presque && <div style={{ fontSize: 14, color: T.warn, marginTop: 10 }}>Différence : {o.presque}</div>}</Panel>}
      <ErrBox t={err} />

      {tab === 'resume' && <>
        {e && a && <StatStrip items={[{ label: 'Il te reste', value: signed(e.profit), sub: 'frais enlevés', color: e.profit > 0 ? T.ok : T.bad }, { label: e.client ? 'Client paie' : 'Se revend', value: money(e.client ?? e.resale), sub: e.client ? 'maximum' : 'prudemment' }, { label: 'Pour vendre', value: `${e.delai.jours} j`, sub: 'environ' }]} />}
        {!full && <Btn variant="primary" disabled={busy} onClick={() => void deep()} style={{ width: '100%', marginBottom: 12 }}>{busy ? 'Je lis tout, jusqu\'à une minute…' : 'Lire à fond, photos comprises'}</Btn>}
        {r?.resume && <Panel title="En bref"><div style={{ fontSize: 14.5, lineHeight: 1.5 }}>{r.resume}</div></Panel>}
        <Panel title="Défauts et réparations">
          {o.flags.length > 0 && <Warn l={o.flags.map(x => x[0]!.toUpperCase() + x.slice(1))} col={T.bad} />}
          {r?.repairs.map((x, i) => <div key={x.id + i} style={{ padding: '8px 0', borderTop: i || o.flags.length ? '1px solid var(--dz-line)' : undefined }}><div className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5, fontWeight: 600 }}><span>{x.label}</span><span style={{ whiteSpace: 'nowrap' }}>{x.min} à {x.max} €</span></div><div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{x.src === 'photo' ? 'Vu sur une photo, à confirmer' : 'Écrit dans l\'annonce'} : « {x.quote} »</div></div>)}
          {!o.flags.length && !r?.repairs.length && <div style={{ fontSize: 14, lineHeight: 1.45 }}>{o.checked ? 'Aucun défaut écrit dans l\'annonce. Ça ne veut pas dire qu\'il n\'y en a pas.' : 'Annonce pas encore ouverte : lis-la à fond.'}</div>}
          {!!r?.repairs.length && <Small>Prix indicatifs d'un garage indépendant. Demande un devis avant d'acheter.</Small>}
        </Panel>
        {o.care.length > 0 && <Panel title="À surveiller"><Warn l={o.care} /></Panel>}
        {!!a?.faibles.length && <Panel title="Points faibles connus"><Bullets l={a.faibles} icon="search" col={T.warn} /></Panel>}
      </>}

      {tab === 'calcul' && (e && a ? <>
        <Panel title="Le vrai calcul">
          {e.client ? <Line l="Ton client paie" v={money(e.client)} why={e.marche ? `Prix du marché : environ ${money(e.marche)}` : undefined} /> : <Line l="Vente prudente" v={`≈ ${money(e.resale)}`} />}<Line l={o.start ? 'Prix de départ' : 'Prix demandé'} v={`− ${money(o.price)}`} />
          {e.couts.map(c => <Line key={c.k} l={c.label} v={`− ${money(c.eur)}`} why={c.why} />)}
          {e.rep.mid > 0 && <Line l={`Réparations (${money(e.rep.min)} à ${money(e.rep.max)})`} v={`− ${money(e.rep.mid)}`} />}
          <Sep><Line strong l="Il te reste" v={`≈ ${signed(e.profit)}`} col={e.profit > 0 ? T.ok : T.bad} />{a.net != null && <Line l="Après impôts (ton réglage)" v={`≈ ${money(a.net)}`} />}{e.marge && !e.client && <Line l="Selon le vrai prix du marché" v={`${signed(e.marge.lo)} à ${signed(e.marge.hi)}`} />}{!!e.tva && e.net != null && e.net !== e.profit && <Line l="Si tu es inscrit comme vendeur" v={`≈ ${signed(e.net)}`} why={`TVA de ${money(e.tva)} sur ta marge`} />}<Line l={e.client ? 'Si ton client se désiste' : 'Si tout va mal'} v={signed(e.pire)} col={e.pire < 0 ? T.bad : undefined} /></Sep>
        </Panel>
        {o.kit && <Panel title="Sans acheter la voiture"><Line strong l="Ta commission possible" v={`≈ ${signed(o.kit.commission)}`} /><Small>Ton client paie le vendeur et te donne la différence. Pas d'argent à avancer, ni plaque, ni assurance.</Small></Panel>}
        <Panel title="Ton argent"><Line strong l="À sortir en tout" v={money(a.cash)} why="Prix, frais et réparations compris" />{dispo != null && !e.client && <Line l={dispo >= a.cash ? 'Il te restera' : 'Il te manque'} v={money(Math.abs(dispo - a.cash))} col={dispo >= a.cash ? undefined : T.bad} why={dispo >= a.cash ? `Sur ${money(dispo)} disponibles dans ton capital` : 'Ton capital ne suffit pas pour celle-ci'} />}<Line l="Pour 100 € mis" v={`${a.rendement >= 0 ? '+' : '−'} ${money(Math.abs(a.rendement))}`} /><Line l="Gagné par jour d'attente" v={signed(a.parJour)} /><Line l="Prix où tu ne gagnes rien" v={money(a.zero)} /></Panel>
        {!e.client && <Panel title="Prix de vente conseillé"><Line strong l="Affiche-la à" v={money(e.affiche)} /><Line l="Accepte jusqu'à" v={money(e.resale)} /><Line l="Pour la vendre vite" v={money(e.rapide)} />{e.delai.why.length > 0 && <Small>Environ {e.delai.jours} jours : {e.delai.why.join(', ')}.</Small>}</Panel>}
        {!e.client && <Panel title="Si elle met plus de temps">{a.scen.map(s => <Line key={s.jours} l={`${s.jours} jours, vendue ${money(s.prix)}`} v={signed(s.gain)} col={s.gain < 0 ? T.bad : undefined} />)}<Small>Plus elle attend, plus tu paies l'assurance et plus tu baisses le prix.</Small></Panel>}
        {(!e.client || e.n >= 5) && <Panel title={`Estimation ${a.confiance}`}><div style={{ fontSize: 14, lineHeight: 1.5 }}>Comparée à {e.n} voitures semblables, la plupart entre {money(e.bas)} et {money(e.haut)}{e.median ? `. AutoScout24 estime ${money(e.median)}` : ''}.</div>{a.pourquoi.length > 0 && <Small>À savoir : {a.pourquoi.join(', ')}.</Small>}{!!e.moins && <Small>Moins chère que {e.moins} % des voitures semblables.{e.garage ? ` Un garage en demanderait environ ${money(e.garage)}.` : ''}{e.err ? ` Précision mesurée sur ce modèle : ${Math.round(e.err * 100)} % près.` : ''}</Small>}<Small>Ce sont des prix demandés, pas des ventes. Avant impôts.</Small></Panel>}
        {!!e.ref?.length && <List title="Les voitures comparées">{e.ref.map((x, i) => <Item key={i} title={money(x.p)} sub={`${x.y} · ${km(x.km)} · ${x.priv ? 'particulier' : 'garage'}`} onClick={x.u ? () => go(x.u!) : undefined} chevron={!!x.u} />)}</List>}
      </> : <Panel><div style={{ fontSize: 14.5, lineHeight: 1.5 }}>Moins de 5 voitures semblables en vente : je préfère ne pas inventer un prix.</div></Panel>)}

      {tab === 'nego' && <>
        {o.order && <Panel title="Réponse de ton client"><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{STATUTS.map(([x, l]) => <Pill key={x} on={o.statut === x || (x === 'refusee' && why)} onClick={() => x === 'refusee' ? setWhy(y => !y) : void statut(o.statut === x ? '' : x)}>{l}</Pill>)}</div>{why && <><Small>Pourquoi ? J'en tiens compte et je ne la montre plus.</Small><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>{WHY.map(x => <Pill key={x} on={false} onClick={() => void statut('refusee', x)}>{x}</Pill>)}</div></>}</Panel>}
        {o.kit && <Panel title="Avec ton client">
          <Line strong l="Acompte à demander" v={money(o.kit.acompte)} why={o.kit.perte ? `S'il se désiste, tu perdrais environ ${money(o.kit.perte)} en la revendant vite.` : 'Avant d\'acheter la voiture, jamais après.'} />
          <Sep><div style={{ fontSize: 14.5, lineHeight: 1.5, userSelect: 'text', whiteSpace: 'pre-line', overflowWrap: 'anywhere', paddingTop: 8 }}>{o.kit.msg}</div></Sep>
          <Btn variant="primary" onClick={() => void copyText(o.kit!.msg, say, 'Message pour ton client copié')} style={{ width: '100%', marginTop: 12 }}>Copier pour mon client</Btn>
          <Small>Ni le lien, ni la ville, ni ton prix d'achat n'y sont.</Small></Panel>}
        {!!a?.offres.length && <Panel title="Tes offres, dans l'ordre">{a.offres.map((x, i) => <div key={x.label} style={{ display: 'flex', gap: 12, padding: '9px 0', borderTop: i ? '1px solid var(--dz-line)' : undefined }}><span className="dz-num" style={{ width: 26, height: 26, borderRadius: 13, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 660, background: T.ink, color: T.onInk }}>{i + 1}</span><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14.5, fontWeight: 600 }}>{x.label}</div><div style={{ fontSize: 13, color: T.muted, lineHeight: 1.4 }}>{x.dire}</div></div><div className="dz-num" style={{ fontSize: 17, fontWeight: 660, whiteSpace: 'nowrap' }}>{money(x.eur)}</div></div>)}
          {e && a.offres[0]!.eur < o.price && <Small>Si la première passe, il te reste ≈ {signed(e.profit + o.price - a.offres[0]!.eur)}.</Small>}</Panel>}
        {!!a?.args.length && <Panel title="Tes arguments"><Bullets l={a.args.map(x => x[0]!.toUpperCase() + x.slice(1))} icon="bolt" col={T.accent} /></Panel>}
        <Panel title="Messages au vendeur">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{o.messages.map((x, i) => <Pill key={x.k} on={m === i} onClick={() => setM(i)}>{x.label}</Pill>)}</div>
          <div style={{ fontSize: 14.5, lineHeight: 1.5, userSelect: 'text', whiteSpace: 'pre-line' }}>{msg.text}</div>
          <Btn onClick={() => void copyText(msg.text, say, 'Message copié')} style={{ width: '100%', marginTop: 12 }}>Copier</Btn>
        </Panel>
      </>}

      {tab === 'fiche' && <>
        {info.some(([, v]) => v) && <Panel title="La voiture">{info.filter((x): x is [string, string] => !!x[1]).map(([l, v]) => <Line key={l} l={l} v={v.length > 26 ? '' : v} why={v.length > 26 ? v : undefined} />)}</Panel>}
        {o.hist && o.hist.length > 1 && <Panel title="Son prix dans le temps">{o.hist.map((h, i) => <Line key={h.d + i} l={dmy(h.d)} v={money(h.p)} />)}</Panel>}
        {o.atouts.length > 0 && <Panel title="Ses atouts pour la revendre"><Bullets l={o.atouts} /></Panel>}
        {!!r?.done.length && <Panel title="Déjà fait"><Bullets l={r.done} /></Panel>}
        {!!f?.equip?.length && <Panel title={`Équipement (${f.equip.length})`}><div style={{ fontSize: 14, lineHeight: 1.6 }}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{f.equip.map(x => <span key={x} style={{ padding: '5px 10px', borderRadius: 9, fontSize: 13, background: 'rgba(var(--dz-ink-rgb),0.06)' }}>{x}</span>)}</div></div></Panel>}
      </>}
      <List>{[
        ...(o.carpass && /^https:\/\//.test(o.carpass) ? [<Item key="cp" icon="shield" color="#12b76a" title="Voir le Car-Pass" sub="Suis la voiture, puis colle le texte : je contrôle" onClick={() => go(o.carpass!)} chevron />] : []),
        ...(o.aussi ? [<Item key="au" icon="link" color="#0ea5e9" title="Aussi sur l'autre site" sub="La même voiture, parfois à un autre prix" onClick={() => go(o.aussi!)} chevron />] : []),
        ...(a?.maps ? [<Item key="mp" icon="route" color="#3d6bff" title="Itinéraire" sub={o.dist != null ? `Environ ${o.dist} km depuis Bruxelles` : o.city} onClick={() => go(a.maps!)} chevron />] : []),
        <Item key="s" icon="share" color="#8b5cf6" title="Photos et résumé à envoyer" sub={`À ton client ou à ${nom}`} onClick={() => setSharing(true)} chevron />,
        <Item key="h" icon="x" color="#94a3b8" title={o.link ? 'Retirer de mes analyses' : 'Ne plus me la montrer'} onClick={onHide} />]}</List>
      <Small>Trouvée sur {site(o.site)}. Estimation : va voir la voiture avant de payer.</Small>
    </Sheet>
  );
}

/** Deux ou trois voitures côte à côte ; la meilleure valeur de chaque ligne ressort. */
export function CompareSheet({ l, onClose, onOpen }: { l: Offer[]; onClose: () => void; onOpen: (o: Offer) => void }) {
  const rows: Array<[string, (o: Offer) => number | null | undefined, (n: number) => string, 'haut' | 'bas' | '']> = [
    ['Note', o => o.ana?.score, n => `${n}`, 'haut'], ['Prix', o => o.price, money, 'bas'], ['Il te reste', o => o.est?.profit, signed, 'haut'], ['Si tout va mal', o => o.est?.pire, signed, 'haut'], ['À sortir', o => o.ana?.cash, money, 'bas'], ['Prix maximum', o => o.est?.max, money, ''], ['Pour vendre', o => o.est?.delai.jours, n => `${n} j`, 'bas'], ['Kilomètres', o => o.km, n => n.toLocaleString('fr-FR'), 'bas'], ['Distance', o => o.dist, n => `${n} km`, 'bas'], ['Réparations', o => o.est?.rep.mid, money, 'bas'], ['Comparées à', o => o.est?.n, n => `${n}`, 'haut']];
  return <Sheet title="Comparer" subtitle={`${l.length} voitures`} onClose={onClose}>
    <div style={{ display: 'grid', gridTemplateColumns: `92px repeat(${l.length}, minmax(0,1fr))`, fontSize: 13.5 }}>
      <div />{l.map(o => <button key={o.id} onClick={() => onOpen(o)} style={{ border: 'none', background: 'none', padding: '0 4px 10px', cursor: 'pointer', fontFamily: T.font, color: T.text, textAlign: 'center', minWidth: 0 }}>{o.img && <img src={o.img} alt="" referrerPolicy="no-referrer" style={{ width: '100%', height: 62, objectFit: 'cover', borderRadius: 12 }} />}<div style={{ fontSize: 13, fontWeight: 650, lineHeight: 1.25, marginTop: 6 }}>{o.model} {o.year}</div><div style={{ fontSize: 11.5, color: VC[o.verdict.k], lineHeight: 1.3, marginTop: 3 }}>{o.verdict.titre}</div></button>)}
      {rows.map(([label, get, fmt, best]) => { const v = l.map(get), nums = v.filter((x): x is number => x != null), top = best && nums.length > 1 && new Set(nums).size > 1 ? (best === 'haut' ? Math.max(...nums) : Math.min(...nums)) : null;
        return [<div key={label} style={{ padding: '10px 0', borderTop: '1px solid var(--dz-line)', color: T.muted }}>{label}</div>, ...v.map((x, i) => <div key={`${label}${i}`} className="dz-num" style={{ padding: '10px 4px', borderTop: '1px solid var(--dz-line)', textAlign: 'center', whiteSpace: 'nowrap', fontWeight: x != null && x === top ? 640 : 500, color: x != null && x === top ? T.ok : T.text }}>{x != null ? fmt(x) : '—'}</div>)]; })}
    </div>
    <Small>En vert, la meilleure de chaque ligne. Touche une voiture pour ouvrir son analyse.</Small>
  </Sheet>;
}
