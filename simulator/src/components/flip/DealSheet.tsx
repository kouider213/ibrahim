import { useState } from 'react';
import { askOk } from '../ui/Dialog.tsx';
import { errMsg as errText } from '../../services/errors.ts';
import { T, money, Btn, Sheet, Field, inputStyle, Badge } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill, StatStrip } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import SoundPanel from './SoundPanel.tsx';
import { Bullets, ETAT, ErrBox, Line, Seg, Sep, Small, Stages, Tick, Warn, copyText, dmy, go, num, post, saveFile, signed, type Data, type Deal, type Who } from './shared.tsx';

type Form = 'achetee' | 'frais' | 'en_vente' | 'vendue' | 'visite' | 'offre' | 'modifier' | 'carpass' | 'note' | 'contrat';
type Tab = 'suivi' | 'controle' | 'argent' | 'vendre';
interface Annonce { titre: string; fr: string; nl: string; photos: string[]; prix: number | null; manque: string[] }
const TITRE: Record<Form, string> = { achetee: 'Enregistrer', frais: 'Ajouter les frais', en_vente: 'Enregistrer le prix', vendue: 'Confirmer la vente', visite: 'Noter la visite', offre: 'Noter l\'offre', modifier: 'Enregistrer', carpass: 'Contrôler', note: 'Garder la note', contrat: 'Créer le contrat' };
const today = () => new Date().toLocaleDateString('en-CA');

export default function DealSheet({ d, data, say, reload, onClose }: { d: Deal; data: Data; say: (t: string) => void; reload: () => Promise<void>; onClose: () => void }) {
  const left = d.etat === 'a_voir' || d.etat === 'laissee', done = d.etat === 'vendue';
  const [form, setForm] = useState<Form | null>(null), [v, setV] = useState<Record<string, string>>({}), [par, setPar] = useState<Who>(data.me), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>(left ? 'suivi' : 'argent'), [ad, setAd] = useState<Annonce | null>(null), [lang, setLang] = useState<'fr' | 'nl'>('fr'), [type, setType] = useState<'achat' | 'vente'>(left || d.etat === 'achetee' ? 'achat' : 'vente'), [more, setMore] = useState(false), [plus, setPlus] = useState(false);
  const act = async (a: string, b: unknown = {}, o: { close?: boolean; quiet?: boolean } = {}) => {
    if (busy) return; setBusy(true); setErr('');
    try { const r = await post<{ message: string }>(`/deals/${d.id}/${a}`, b); setForm(null); setV({}); if (o.close) onClose(); await reload(); if (!o.quiet) say(r.message); if (a === 'achetee' || a === 'vendue') setTab('argent'); if (a === 'en_vente') setTab('vendre'); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const open = (f: Form) => { setErr(''); setForm(f); setV(f === 'achetee' ? { achat: String(d.achat ?? d.demande ?? ''), le: d.achatLe ?? today() } : f === 'vendue' ? { vendu: String(d.prix ?? '') } : f === 'en_vente' ? { prix: String(d.conseil?.prix ?? d.prix ?? d.plan?.affiche ?? '') } : f === 'visite' ? { d: d.visite?.d ?? (new Date().getHours() >= 17 ? new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE') : today()), h: d.visite?.h ?? '18:00' }
    : f === 'modifier' ? { title: d.title, year: String(d.year ?? ''), km: String(d.km ?? ''), demande: String(d.demande ?? '') } : f === 'note' ? { note: d.note ?? '' } : f === 'contrat' ? { prix: String((left ? d.demande : done ? d.vendu : d.prix ?? d.achat) ?? '') } : {}); };
  const contrat = async () => { if (busy) return; setBusy(true); setErr(''); try { const r = await post<{ name: string; base64: string }>(`/deals/${d.id}/contrat`, { ...v, type, prix: num(v['prix'] ?? '') }); await saveFile(r.name, r.base64, 'application/pdf'); setForm(null); say('Contrat prêt : deux exemplaires à signer'); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const send = () => form === 'contrat' ? void contrat() : form ? void act(form, form === 'frais' ? { ...v, par } : v) : undefined;
  const annonce = async () => { setErr(''); try { setAd(await post<Annonce>(`/deals/${d.id}/annonce`)); } catch (e) { setErr(errText(e)); } };
  const inp = (k: string, ph = '', kind: 'num' | 'text' | 'date' | 'time' = 'num') => <input aria-label={ph} value={v[k] ?? ''} onChange={e => setV(s => ({ ...s, [k]: e.target.value }))} placeholder={ph} type={kind === 'date' || kind === 'time' ? kind : 'text'} inputMode={kind === 'num' ? 'decimal' : undefined} style={inputStyle} />;
  const area = (k: string, ph: string, rows = 6) => <textarea aria-label={ph} value={v[k] ?? ''} onChange={e => setV(s => ({ ...s, [k]: e.target.value }))} placeholder={ph} rows={rows} style={{ ...inputStyle, height: 'auto', padding: '12px 14px', lineHeight: 1.45, resize: 'vertical' }} />;
  const A = data.associe ?? '', m = d.math;
  // Ce que la voiture coûte pendant qu'elle attend (plaque dans la rue) : proposé en un geste, jamais ajouté tout seul
  const wait = !done && d.achat != null && data.cfg.garde === 'rue' && m.jours && !d.frais.some(x => /assurance/i.test(x.label)) ? Math.round((data.cfg.assurance + 10) * m.jours / 30) : 0;
  const sale = num(v['vendu'] ?? ''), margin = sale != null ? sale - m.cout : null, best = d.offres?.length ? [...d.offres].sort((a, b) => b.eur - a.eur)[0]! : null;
  const main: [Form, string] = left ? ['achetee', 'Je l\'ai achetée'] : d.etat === 'achetee' ? ['en_vente', 'Je la mets en vente'] : ['vendue', 'Elle est vendue'];
  const steps = data.etapes.filter(s => (s.q === 'apres') === done && (data.cfg.garde === 'rue' || !s.rue)), stepsDone = steps.filter(s => d.etapes?.includes(s.id)).length, groups = [...new Set(data.checks.map(c => c.g))];
  const tabs: Array<[Tab, string]> = left ? [['suivi', 'Suivi'], ['controle', 'Sur place']] : done ? [['argent', 'Argent'], ['suivi', 'À faire']] : [['argent', 'Argent'], ['suivi', 'À faire'], ['vendre', 'Vendre']];
  const cur = tabs.some(([k]) => k === tab) ? tab : tabs[0]![0];
  const row = (id: string, label: string, on: boolean, f: () => void) => <Item key={id} title={<span style={{ whiteSpace: 'normal', fontSize: 14, lineHeight: 1.4 }}>{label}</span>} onClick={f} right={<Tick on={on} label={label} />} />;

  return (
    <Sheet title={d.title} subtitle={<Badge color={ETAT[d.etat].col}>{ETAT[d.etat].label}</Badge>} onClose={onClose} footer={form ? <>
      <Btn onClick={() => { setForm(null); setErr(''); }} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} style={{ flex: 1.5 }} onClick={send}>{busy ? 'Un instant…' : TITRE[form]}</Btn>
    </> : done ? undefined : <Btn variant="primary" onClick={() => open(main[0])} style={{ flex: 1 }}>{main[1]}</Btn>}>
      <ErrBox t={err} />
      {form === 'achetee' && <><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><Field label="Prix payé (€)">{inp('achat')}</Field><Field label="Achetée le">{inp('le', '', 'date')}</Field></div>{d.max != null && num(v['achat'] ?? '') != null && num(v['achat']!)! > d.max && <Panel><Warn l={[`C'est ${money(num(v['achat']!)! - d.max)} de plus que le maximum conseillé.`]} /></Panel>}{d.shared && <Field label={`Dont payé par ${A} (€)`} hint="Vide ou 0 = Kouider a tout payé">{inp('karim', '0')}</Field>}</>}
      {form === 'frais' && <><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{['Contrôle technique', 'Car-Pass', 'Pneus', 'Vidange', 'Nettoyage', 'Transport', 'Plaque'].map(x => <Pill key={x} on={v['label'] === x} onClick={() => setV(s => ({ ...s, label: x }))}>{x}</Pill>)}</div><Field label="Pour quoi ?">{inp('label', 'Ou écris autre chose', 'text')}</Field><Field label="Montant (€)">{inp('eur')}</Field>
        {d.shared && <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><Pill on={par === 'kouider'} onClick={() => setPar('kouider')}>Payé par Kouider</Pill><Pill on={par === 'karim'} onClick={() => setPar('karim')}>Payé par {A}</Pill></div>}</>}
      {form === 'en_vente' && <Field label="Prix affiché (€)" hint={num(v['prix'] ?? '') != null ? `Bénéfice à ce prix : ${signed(num(v['prix']!)! - m.cout)}` : `Coût total : ${money(m.cout)}`}>{inp('prix')}</Field>}
      {form === 'vendue' && <><Field label="Prix reçu (€)">{inp('vendu')}</Field>{margin != null && <Panel><Line strong l={margin >= 0 ? 'Bénéfice' : 'Perte'} v={money(Math.abs(margin))} col={margin >= 0 ? T.ok : T.bad} /><Small>{margin > 0 ? `Noté dans l'argent${d.shared ? ` et partagé en deux avec ${A}` : ''}. On ne peut pas revenir en arrière ici.` : 'Pas notée dans l\'argent. On ne peut pas revenir en arrière ici.'}</Small></Panel>}</>}
      {form === 'visite' && <><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><Field label="Jour">{inp('d', '', 'date')}</Field><Field label="Heure">{inp('h', '', 'time')}</Field></div>{data.me === 'kouider' && <Small>Elle ira aussi dans ton agenda.</Small>}</>}
      {form === 'offre' && <Field label="On te propose (€)" hint={num(v['eur'] ?? '') != null ? `Si tu acceptes : ${signed(num(v['eur']!)! - m.cout)}` : `Coût total : ${money(m.cout)}`}>{inp('eur')}</Field>}
      {form === 'modifier' && <><Field label="Voiture">{inp('title', '', 'text')}</Field><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><Field label="Année">{inp('year')}</Field><Field label="Kilomètres">{inp('km')}</Field></div>{left && <Field label="Prix demandé (€)">{inp('demande')}</Field>}</>}
      {form === 'carpass' && <Field label="Texte du Car-Pass" hint="Ouvre le Car-Pass, sélectionne toute la page, copie, puis colle ici. Je cherche un compteur reculé, un trou ou un accident.">{area('texte', '98 519   09/11/2026…', 8)}</Field>}
      {form === 'note' && <Field label="Note">{area('note', 'Vendeur sympa, voiture visible le soir…', 4)}</Field>}
      {form === 'contrat' && <><div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><Pill on={type === 'achat'} onClick={() => setType('achat')}>J'achète</Pill><Pill on={type === 'vente'} onClick={() => setType('vente')}>Je vends</Pill></div><Field label="Prix (€)">{inp('prix')}</Field><Field label="Vendeur (facultatif)">{inp('vendeur', 'Nom et prénom', 'text')}</Field><Field label="Acheteur (facultatif)">{inp('acheteur', 'Nom et prénom', 'text')}</Field><Field label="Numéro de châssis (facultatif)">{inp('chassis', '17 caractères', 'text')}</Field>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}><Pill on={v['paiement'] !== 'cash'} onClick={() => setV(s => ({ ...s, paiement: 'virement' }))}>Virement instantané</Pill><Pill on={v['paiement'] === 'cash'} onClick={() => setV(s => ({ ...s, paiement: 'cash' }))}>Espèces</Pill></div><Small>Ce qui est vide reste à remplir au stylo. Les noms ne sont pas gardés. C'est un modèle simple, pas un avis juridique.</Small></>}

      {!form && <>
        {d.infos?.img && <img src={d.infos.img} alt={d.title} referrerPolicy="no-referrer" style={{ width: '100%', height: 168, objectFit: 'cover', borderRadius: 18, display: 'block', marginBottom: 12, background: 'var(--dz-line)' }} />}
        {d.etat !== 'laissee' && <Stages at={d.etat} jours={m.jours} />}
        <Seg<Tab> items={tabs} value={cur} onChange={setTab} />
        {left && cur === 'suivi' && <>
          {d.partie && d.etat === 'a_voir' && <Panel><Warn l={['L\'annonce a disparu : la voiture est sans doute vendue.']} /></Panel>}
          {d.visite ? <Panel title="Visite"><div className="dz-num" style={{ fontSize: 18, fontWeight: 650 }}>{new Date(`${d.visite.d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, {d.visite.h.replace(':', 'h')}</div><div style={{ display: 'flex', gap: 8, marginTop: 12 }}><Btn onClick={() => open('visite')} style={{ flex: 1 }}>Déplacer</Btn><Btn onClick={() => void act('visite_retirer')} style={{ flex: 1 }}>Annuler</Btn></div></Panel> : <Btn onClick={() => open('visite')} style={{ width: '100%', marginBottom: 12 }}>Prévoir une visite</Btn>}
          {d.plan && <Panel title="Ce que dit l'analyse"><Line strong l="Ne paie pas plus de" v={money(d.max)} />{d.demande != null && <Line l={d.avant ? `Prix demandé (avant ${money(d.avant)})` : 'Prix demandé'} v={money(d.demande)} />}{d.trouveEur > 0 && <Line l="Défauts trouvés sur place" v={`− ${money(d.trouveEur)}`} />}<Line l="Affiche-la ensuite à" v={money(d.plan.affiche)} /><Line l="Frais et réparations prévus" v={money(d.plan.frais + d.plan.rep)} /><Line l="Temps pour vendre" v={`≈ ${d.plan.jours} jours`} /></Panel>}
          {d.carpass && <Panel title="Car-Pass"><div style={{ fontSize: 16, fontWeight: 650, color: d.carpass.ok ? T.ok : T.bad, marginBottom: 8 }}>{d.carpass.titre}</div><Warn l={d.carpass.alertes} col={T.bad} />{d.carpass.lignes.map(x => <Small key={x}>{x}</Small>)}</Panel>}
          {!!d.infos?.faibles?.length && <Panel title="Points faibles connus"><Bullets l={d.infos.faibles} icon="search" col={T.warn} /></Panel>}
        </>}
        {cur === 'controle' && <>
          <SoundPanel d={d} data={data} reload={reload} />
          <Panel title="J'ai trouvé un défaut" right={d.trouveEur > 0 ? <span className="dz-num" style={{ fontSize: 14, fontWeight: 650, color: T.bad }}>− {money(d.trouveEur)}</span> : undefined}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{(more ? data.pieces : data.pieces.filter(p => ['pneus', 'freins', 'embrayage', 'distribution', 'carrosserie', 'rouille', 'voyant_moteur', 'fuite_huile', 'clim'].includes(p.id) || d.trouve?.includes(p.id))).map(p => <Pill key={p.id} on={!!d.trouve?.includes(p.id)} onClick={() => void act('defaut', { piece: p.id })}>{p.label}</Pill>)}<Pill on={false} onClick={() => setMore(x => !x)}>{more ? 'Moins' : 'Autres…'}</Pill></div>
            {d.max != null ? <Sep><Line strong l="Ne paie plus que" v={money(d.max)} col={d.max <= 0 ? T.bad : undefined} /><Small>Le prix maximum baisse du coût moyen de chaque réparation. Montre les défauts au vendeur avant de faire ton offre.</Small></Sep> : <Small>Analyse l'annonce avec son lien pour avoir aussi un prix maximum.</Small>}
          </Panel>
          {groups.map(g => { const l = data.checks.filter(c => c.g === g); return <List key={g} title={`${g} (${l.filter(c => d.checks?.includes(c.id)).length}/${l.length})`}>{l.map(c => row(c.id, c.label, !!d.checks?.includes(c.id), () => void act('check', { check: c.id }, { quiet: true })))}</List>; })}
        </>}
        {cur === 'argent' && d.achat != null && <>
          <Panel title="L'argent">
            <Line l={d.achatLe ? `Achat, le ${dmy(d.achatLe)}` : 'Achat'} v={money(d.achat)} />{d.frais.map(x => <div key={x.id} style={{ display: 'flex', alignItems: 'center' }}><div style={{ flex: 1, minWidth: 0 }}><Line l={d.shared ? `${x.label} (${x.par === 'karim' ? A : 'Kouider'})` : x.label} v={money(x.eur)} /></div>{!done && <button aria-label={`Retirer ${x.label}`} onClick={() => void act('frais_retirer', { frais: x.id })} style={{ width: 40, height: 40, marginRight: -10, border: 'none', background: 'none', color: T.faint, cursor: 'pointer' }}><Icon name="x" size={15} /></button>}</div>)}
            <Sep><Line strong l="Coût total" v={money(m.cout)} />{(d.vendu ?? d.prix) != null && <Line l={done ? 'Vendue' : 'Prix affiché'} v={money(d.vendu ?? d.prix)} />}{(m.gain ?? m.prevu) != null && <Line strong l={m.gain != null ? (m.gain < 0 ? 'Perte' : 'Bénéfice') : 'Bénéfice prévu'} v={signed((m.gain ?? m.prevu)!)} col={(m.gain ?? m.prevu)! > 0 ? T.ok : T.bad} />}</Sep>
            {!done && <Btn onClick={() => open('frais')} style={{ width: '100%', marginTop: 10 }}>Ajouter des frais</Btn>}
          </Panel>
          {d.plan && <Panel title="Prévu et réel"><Line l="Frais prévus" v={money(d.plan.frais + d.plan.rep)} /><Line l="Frais notés" v={money(d.frais.reduce((z, x) => z + x.eur, 0))} /><Line l="Bénéfice prévu au départ" v={signed(d.plan.profit)} />{d.math.jours != null && <Line l="En cours depuis" v={`${d.math.jours} j sur ${d.plan.jours} prévus`} />}</Panel>}
          {d.shared && <Panel title={`Entre Kouider et ${A}`}><Line l="Kouider a payé" v={money(m.paye.kouider)} /><Line l={`${A} a payé`} v={money(m.paye.karim)} />
            {m.rendre ? <Sep><Line strong l="Kouider reprend" v={money(m.rendre.kouider)} /><Line strong l={`${A} reprend`} v={money(m.rendre.karim)} /><Small>Chacun reprend ce qu'il a payé, plus la moitié du bénéfice.</Small></Sep> : (m.gain ?? m.prevu ?? 0) < 0 ? <Small>Perte : décidez ensemble comment la partager.</Small> : null}</Panel>}
        </>}
        {!left && cur === 'suivi' && <>{(['achat', 'vente', 'apres'] as const).map(q => { const l = steps.filter(s => s.q === q); return l.length ? <List key={q} title={q === 'achat' ? 'Papiers et remise en état' : q === 'vente' ? 'Avant de la publier' : `Après la vente (${stepsDone}/${steps.length})`}>{l.map(s => row(s.id, s.label, !!d.etapes?.includes(s.id), () => void act('etape', { etape: s.id }, { quiet: true })))}</List> : null; })}</>}
        {cur === 'vendre' && <>
          {d.conseil && <Panel style={{ borderColor: T.warn }}><div style={{ fontSize: 17, fontWeight: 650 }}>Baisse à {money(d.conseil.prix)}</div><Small>En vente depuis {d.conseil.jours} jours. À ce prix : {signed(d.conseil.prix - m.cout)}.</Small><Btn variant="primary" disabled={busy} onClick={() => void act('en_vente', { prix: d.conseil!.prix })} style={{ width: '100%', marginTop: 12 }}>Noter ce prix</Btn></Panel>}
          {best && <Panel title="Offres reçues"><StatStrip items={[{ label: 'Meilleure offre', value: money(best.eur) }, { label: 'Il te resterait', value: signed(best.eur - m.cout), color: best.eur > m.cout ? T.ok : T.bad }]} />{d.offres!.map(x => <div key={x.id} style={{ display: 'flex', alignItems: 'center' }}><div style={{ flex: 1 }}><Line l={dmy(x.d)} v={money(x.eur)} /></div><button aria-label="Retirer cette offre" onClick={() => void act('offre_retirer', { offre: x.id })} style={{ width: 40, height: 40, marginRight: -10, border: 'none', background: 'none', color: T.faint, cursor: 'pointer' }}><Icon name="x" size={15} /></button></div>)}</Panel>}
          <Btn onClick={() => open('offre')} style={{ width: '100%', marginBottom: 12 }}>On me fait une offre</Btn>
          {d.paliers.length > 0 && <Panel title="Si elle ne part pas">{d.paliers.map(p => <Line key={p.jour} l={`Après ${p.jour} jours`} v={money(p.prix)} why={p.perte ? 'En dessous de ce qu\'elle t\'a coûté' : undefined} />)}</Panel>}
          {!ad ? <Btn onClick={() => void annonce()} style={{ width: '100%', marginBottom: 12 }}>Préparer mon annonce</Btn> : <Panel title="Ton annonce" right={<div style={{ display: 'flex', gap: 6 }}><Pill on={lang === 'fr'} onClick={() => setLang('fr')}>FR</Pill><Pill on={lang === 'nl'} onClick={() => setLang('nl')}>NL</Pill></div>}>
            <div style={{ fontSize: 15.5, fontWeight: 650, marginBottom: 8 }}>{ad.titre}</div><div style={{ fontSize: 14.5, lineHeight: 1.5, whiteSpace: 'pre-line', userSelect: 'text' }}>{ad[lang]}</div>
            {ad.manque.length > 0 && <div style={{ marginTop: 12 }}><Warn l={[`Il manque encore : ${ad.manque.join(', ')}.`]} /></div>}
            <Btn variant="primary" onClick={() => void copyText(ad[lang], say, 'Annonce copiée')} style={{ width: '100%', marginTop: 12 }}>Copier</Btn><Small>Les photos à prendre : {ad.photos.join(', ').toLowerCase()}.</Small></Panel>}
        </>}
        {d.note && <Panel title="Note" onClick={() => open('note')}><div style={{ fontSize: 14.5, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{d.note}</div></Panel>}
        <List>{[
          ...(wait ? [<Item key="w" icon="shield" color="#f59e0b" title={`Ajouter l'assurance : ${money(wait)}`} sub={`${m.jours} jours d'attente, pas encore comptés`} onClick={() => void act('frais', { eur: wait, label: `Assurance et taxe (${m.jours} j)`, par: data.me })} chevron />] : []),
          ...(!done ? [<Item key="cp" icon="scan" color="#12b76a" title={d.carpass ? 'Recontrôler le Car-Pass' : 'Contrôler le Car-Pass'} sub="Colle le texte : compteur reculé, trous, accident" onClick={() => open('carpass')} chevron />] : []),
          <Item key="ct" icon="file" color="#8b5cf6" title="Contrat en PDF" sub="Achat ou vente, prêt à signer" onClick={() => open('contrat')} chevron />,
          ...(d.infos?.maps && left ? [<Item key="m" icon="route" color="#3d6bff" title="Itinéraire" onClick={() => go(d.infos!.maps!)} chevron />] : []),
          ...(d.etat === 'en_vente' ? [<Item key="p" icon="tag" color="#f97316" title="Changer le prix affiché" onClick={() => open('en_vente')} chevron />] : d.etat === 'achetee' ? [<Item key="v" icon="check" color="#12b76a" title="Déjà vendue" onClick={() => open('vendue')} chevron />] : []),
          ...(d.etat === 'laissee' ? [<Item key="r" icon="undo" color="#3d6bff" title="La remettre à voir" onClick={() => void act('a_voir')} />] : []),
          ...(d.url ? [<Item key="u" icon="link" color="#0ea5e9" title="Voir l'annonce" onClick={() => go(d.url!)} chevron />] : []),
          ...(d.etat === 'a_voir' ? [<Item key="l" icon="x" color="#94a3b8" title="Je la laisse" onClick={() => void act('laissee', {}, { close: true })} />] : []),
          <Item key="plus" icon="more" color="#94a3b8" title={plus ? 'Moins d\'options' : 'Plus d\'options'} sub={plus ? undefined : 'Corriger, note, supprimer'} onClick={() => setPlus(x => !x)} />,
        ]}</List>
        {plus && <List>{[
          ...(!done && !left ? [<Item key="a" icon="edit" color="#3d6bff" title="Corriger l'achat" onClick={() => open('achetee')} chevron />] : []),
          ...(!done ? [<Item key="e" icon="car" color="#64748b" title="Corriger la fiche" sub="Modèle, année, kilomètres" onClick={() => open('modifier')} chevron />] : []),
          ...(!d.note ? [<Item key="n" icon="pen" color="#94a3b8" title="Ajouter une note" onClick={() => open('note')} chevron />] : []),
          ...(!done && data.associe && data.me === 'kouider' ? [<Item key="s" icon="handshake" color="#8b5cf6" title={d.solo ? 'À moi seul' : `Partagée avec ${A}`} sub="Touche pour changer" onClick={() => void act('solo', { solo: !d.solo })} />] : []),
          ...(!done ? [<Item key="d" icon="trash" color={T.bad} title="Supprimer" onClick={async () => { if (await askOk(`Supprimer ${d.title} et ses montants ?`)) void act('supprimer', {}, { close: true }); }} />] : []),
        ]}</List>}
      </>}
    </Sheet>
  );
}
