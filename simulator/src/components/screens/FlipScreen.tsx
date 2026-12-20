import { errMsg as errText } from '../../services/errors.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, money, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, HeadBtn, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill, Tabs, StatStrip } from '../ui/Pro.tsx';
import { SkeletonCards, SearchPill } from '../ui/Premium.tsx';
import OfferSheet, { CompareSheet, LinkSheet } from '../flip/OfferSheet.tsx';
import DealSheet from '../flip/DealSheet.tsx';
import { ClientPanel } from '../flip/ClientSearch.tsx';
import ClientForm from '../flip/ClientForm.tsx';
import OfferCard from '../flip/OfferCard.tsx';
import CapitalPanel from '../flip/CapitalPanel.tsx';
import { Estimer, Marche } from '../flip/Outils.tsx';
import { ETAT, ErrBox, Small, Thumb, Warn, ago, cap, num, optName, post, saveFile, signed, type Cfg, type Client, type Data, type Deal, type Etat, type Offer, type Who } from '../flip/shared.tsx';

// ACHAT-REVENTE (18/12, Kouider : « que Dzaryx cherche sur AutoScout et 2ememain des voitures pas chères et les revendre, avec Karim » ;
// 19/12 : « boost au maximum, le plus pro possible »). Quatre vues : à saisir, ses voitures, estimer, marché. Fiches dans components/flip/.
type Tab = 'capital' | 'affaires' | 'clients' | 'voitures' | 'estimer' | 'marche';
type Sort = 'note' | 'gain' | 'vite' | 'prix' | 'pres';
const SORTS: Array<[Sort, string, (o: Offer) => number]> = [['note', 'Meilleure note', o => -(o.ana?.score ?? 0)], ['gain', 'Plus gros bénéfice', o => -(o.est?.profit ?? -9999)], ['vite', 'Plus vite vendue', o => o.est?.delai.jours ?? 99], ['prix', 'Moins chère', o => o.price], ['pres', 'Plus proche', o => o.dist ?? 9999]];

export default function FlipScreen() {
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState(''), [tab, setTab] = useState<Tab>('affaires'), [all, setAll] = useState(false), [toast, setToast] = useState('');
  const [offer, setOffer] = useState<Offer | null>(null), [dealId, setDealId] = useState<string | null>(null), [cfgOpen, setCfgOpen] = useState(false), [adding, setAdding] = useState(false), [linking, setLinking] = useState(false), [cmd, setCmd] = useState<Client | 'new' | null>(null);
  const [sort, setSort] = useState<Sort>('note'), [q, setQ] = useState(''), [fresh, setFresh] = useState(false), [mine, setMine] = useState(false), [pick, setPick] = useState<string[] | null>(null), [comparing, setComparing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: string) => { if (timer.current) clearTimeout(timer.current); setToast(t); timer.current = setTimeout(() => setToast(''), 3200); }, []);
  const load = useCallback(async () => { try { setD(await apiFetch<Data>('/api/flip')); setErr(''); } catch (e) { setErr(errText(e)); } }, []);
  useEffect(() => { void load(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [load]);
  const busyScan = !!d?.scanning || !!d?.clients?.some(c => c.scanning);
  // Recherche en cours : on regarde toutes les 8 s si elle est finie
  useEffect(() => { if (!busyScan) return; const t = setInterval(() => void load(), 8000); return () => clearInterval(t); }, [busyScan, load]);

  const scan = async () => { try { await post('/scan'); setD(x => x && { ...x, scanning: true }); } catch (e) { say(`❌ ${errText(e)}`); } };
  const hide = async (o: Offer) => { try { await post('/hide', { id: o.id, order: o.order }); if (o.order) { setOffer(null); await load(); say('Retirée de la liste'); return; } setD(x => x && { ...x, offers: x.offers.filter(y => y.id !== o.id), links: x.links.filter(y => y.id !== o.id), caches: x.caches + (o.link ? 0 : 1) }); setOffer(null); say('Retirée de la liste'); } catch (e) { say(`❌ ${errText(e)}`); } };
  const drop = async (c: Client) => { try { await post(`/client/${c.id}/supprimer`); await load(); say('Recherche effacée'); } catch (e) { say(`❌ ${errText(e)}`); } };
  const unhide = async () => { try { const r = await post<{ message: string }>('/unhide'); await load(); say(r.message); } catch (e) { say(`❌ ${errText(e)}`); } };
  const follow = async (o: Offer) => { try { const r = await post<{ message: string; deal: Deal }>('/deals', { offer: o.id, order: o.order }); setOffer(null); await load(); setTab('voitures'); setDealId(r.deal.id); say(r.message); } catch (e) { say(`❌ ${errText(e)}`); } };
  const registre = async () => { try { const r = await post<{ name: string; base64: string }>('/registre'); await saveFile(r.name, r.base64, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); } catch (e) { say(`❌ ${errText(e)}`); } };
  // L'analyse à fond prend 20 à 60 s : le serveur répond « en cours », on redemande
  const analyse = useCallback(async (b: { id?: string; url?: string; order?: string }): Promise<Offer> => {
    for (let i = 0; i < 8; i++) { const r = await post<{ offer?: Offer; pending?: boolean }>('/analyse', b); if (r.offer) { void load(); return r.offer; } }
    throw new Error('C\'est trop long cette fois. Réessaie dans une minute.');
  }, [load]);

  const dispo = d?.capital?.on ? d.capital.dispo : 0, nMine = dispo > 0 ? d!.offers.filter(o => o.verdict.k !== 'non' && (o.ana?.cash ?? Infinity) <= dispo).length : 0;   // ce qu'il peut vraiment payer, frais compris
  const list = useMemo(() => { const by = SORTS.find(s => s[0] === sort)![2], w = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return [...(d?.offers ?? [])].filter(o => (!fresh || o.neuf) && (!mine || (o.ana?.cash ?? Infinity) <= dispo) && w.every(x => `${o.model} ${o.title} ${o.year} ${o.city} ${o.fuel}`.toLowerCase().includes(x))).sort((a, b) => by(a) - by(b)); }, [d, sort, q, fresh, mine, dispo]);
  const good = list.filter(o => o.good), nego = list.filter(o => !o.good && o.verdict.k !== 'non'), rest = list.filter(o => o.verdict.k === 'non');
  const star = !q && !pick && sort === 'note' ? good[0] : undefined;   // une seule mise en avant, jamais pendant une recherche
  const deal = d?.deals.find(x => x.id === dealId) ?? null, nNew = d?.offers.filter(o => o.neuf).length ?? 0, known = [...(d?.offers ?? []), ...(d?.links ?? []), ...(d?.clients ?? []).flatMap(c => c.offers)], chosen = (pick ?? []).map(id => known.find(o => o.id === id)).filter((o): o is Offer => !!o);
  const tap = (o: Offer) => { if (!pick) { setOffer(o); return; } if (!pick.includes(o.id) && pick.length >= 3) { say('Trois voitures au maximum'); return; } setPick(pick.includes(o.id) ? pick.filter(x => x !== o.id) : [...pick, o.id]); };
  const label = useCallback((id: string) => optName(d?.catalogue, id), [d]), many = nNew < (d?.offers.length ?? 0);
  const row = (o: Offer) => <OfferCard key={`${o.order ?? ''}${o.id}`} o={o} on={pick?.includes(o.id)} fresh={o.neuf && (many || !!o.order) && !o.link} label={label} onClick={() => tap(o)} />;

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="AutoScout24 et 2ememain" title="Achat-revente" compact subtitle={d ? (d.scanning ? 'Recherche en cours, 6 à 10 minutes' : d.at ? `${cap(ago(d.at))} · ${d.looked.toLocaleString('fr-FR')} annonces` : 'Aucune recherche encore faite') : 'Voitures pas chères à revendre'}
        right={<div style={{ display: 'flex', gap: 8 }}>{d?.me === 'kouider' && <HeadBtn icon="⚙️" label="Réglages de la recherche" onClick={() => setCfgOpen(true)} />}<HeadBtn icon="↻" label="Relancer la recherche" busy={!!d?.scanning} onClick={() => { if (!d?.scanning) void scan(); }} /></div>} />
      {d && <Tabs<Tab> items={[{ id: 'affaires', label: 'À saisir', count: d.offers.filter(o => o.good).length }, { id: 'clients', label: 'Clients', count: d.clients?.length ?? 0 }, { id: 'voitures', label: d.associe ? 'Nos voitures' : 'Mes voitures', count: d.deals.filter(x => x.etat !== 'laissee').length }, ...(d.me === 'kouider' ? [{ id: 'capital' as const, label: 'Capital' }] : []), { id: 'estimer', label: 'Estimer' }, { id: 'marche', label: 'Marché' }]} value={tab} onChange={setTab} />}
    </>}>
      {err && !d ? <Empty icon="⚠️" title="Page indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !d ? <SkeletonCards count={6} height={78} /> : <>
      <ErrBox t={err} />
      {tab === 'capital' ? <CapitalPanel d={d} say={say} reload={load} onSearch={() => setTab('affaires')} />
      : tab === 'affaires' ? <>
        {d.notes.length > 0 && <Panel><Warn l={d.notes} /></Panel>}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}><Btn variant="primary" onClick={() => setLinking(true)} style={{ flex: 1.6 }}>Analyser un lien</Btn>{d.offers.length > 1 && <Btn onClick={() => setPick(p => (p ? null : []))} style={{ flex: 1 }}>{pick ? 'Annuler' : 'Comparer'}</Btn>}</div>
        {pick && <Panel><div style={{ fontSize: 14.5, lineHeight: 1.45, marginBottom: chosen.length ? 10 : 0 }}>{chosen.length ? chosen.map(o => `${o.model} ${o.year ?? ''}`).join(', ') : 'Touche 2 ou 3 voitures dans la liste.'}</div>{chosen.length > 0 && <Btn variant="primary" disabled={chosen.length < 2} onClick={() => setComparing(true)} style={{ width: '100%' }}>{chosen.length < 2 ? 'Encore une' : `Comparer les ${chosen.length}`}</Btn>}</Panel>}
        {d.links.length > 0 && <List title="Tes annonces analysées">{d.links.slice(0, 5).map(row)}</List>}
        {d.offers.length > 1 && <>
          {d.offers.length > 8 && <SearchPill value={q} onChange={setQ} placeholder="Modèle, année, ville" />}
          <div className="dz-scroll" style={{ display: 'flex', gap: 8, margin: '10px -20px 12px', padding: '0 20px', overflowX: 'auto' }}>{nNew > 0 && nNew < d.offers.length && <Pill on={fresh} onClick={() => setFresh(x => !x)}>Nouvelles ({nNew})</Pill>}{dispo > 0 && <Pill on={mine} onClick={() => setMine(x => !x)}>Dans mon capital ({nMine})</Pill>}{SORTS.map(([k, l]) => <Pill key={k} on={sort === k} onClick={() => setSort(k)}>{l}</Pill>)}</div></>}
        {star && <OfferCard o={star} big fresh={false} label={label} onClick={() => tap(star)} />}
        {good.length ? (good.length > (star ? 1 : 0) && <List title={star ? `À aller voir aussi (${good.length - 1})` : `À aller voir (${good.length})`}>{good.filter(o => o !== star).map(row)}</List>)
          : q || fresh || mine ? (!nego.length && !rest.length ? <Empty icon="🔎" title="Rien avec ce filtre" action={<Btn onClick={() => { setQ(''); setFresh(false); setMine(false); }}>Tout afficher</Btn>} /> : null)
          : <Empty icon="🚘" title={d.scanning ? 'Je cherche…' : 'Pas de vraie bonne affaire'} text={d.scanning ? 'Je compare les prix des deux sites et je lis les annonces. Tu peux quitter la page.' : `Rien ne te laisse ${money(d.cfg.minProfit)} une fois tous les frais enlevés. Je regarde les nouveautés toutes les heures en journée.`} action={!d.scanning && !d.at ? <Btn variant="primary" onClick={() => void scan()}>Chercher maintenant</Btn> : undefined} />}
        {nego.length > 0 && <List title={`À négocier ou à vérifier (${nego.length})`}>{(all || q ? nego : nego.slice(0, 8)).map(row)}</List>}
        {(all || q) && rest.length > 0 && <List title={`À laisser (${rest.length})`}>{rest.map(row)}</List>}
        {!q && (nego.length > 8 || rest.length > 0) && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : 'Voir toutes les annonces'}</Btn>}
        {d.offers.length > 0 && <Small>En gros, le prix du vendeur. Sur la photo, la note sur 100. « Pour toi » : ce qu'il te reste une fois le transport, la plaque, l'assurance, le contrôle technique et les réparations payés, avant impôts. C'est une estimation : va voir la voiture avant de payer.</Small>}
      </> : tab === 'clients' ? <ClientPanel l={d.clients ?? []} row={row} label={label} onNew={() => setCmd('new')} onEdit={setCmd} onDelete={c => void drop(c)} />
      : tab === 'voitures' ? <>
        <StatStrip items={[{ label: 'Bénéfice', value: money(d.total.gain), sub: `${d.total.vendues} vendue${d.total.vendues > 1 ? 's' : ''}`, color: d.total.gain > 0 ? T.ok : undefined }, { label: 'Bloqué', value: money(d.total.bloque) }, { label: 'Durée', value: d.total.jours != null ? `${d.total.jours} j` : '—' }]} />
        {(['en_vente', 'achetee', 'a_voir', 'vendue', 'laissee'] as Etat[]).map(e => { const l = d.deals.filter(x => x.etat === e); return l.length ? <List key={e} title={ETAT[e].label}>{l.map(x => { const g = x.math.gain ?? x.math.prevu;
          return <Item key={x.id} lead={<Thumb img={x.infos?.img} col={ETAT[e].col} />} title={x.title} onClick={() => setDealId(x.id)} sub={[x.visite && e === 'a_voir' ? `visite ${new Date(`${x.visite.d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} à ${x.visite.h.replace(':', 'h')}` : '', x.conseil ? `baisse conseillée : ${money(x.conseil.prix)}` : x.achat != null ? `coût ${money(x.math.cout)}` : x.partie ? 'annonce retirée' : x.avant && x.demande && x.demande < x.avant ? `baissée à ${money(x.demande)}` : x.demande != null ? `demandée ${money(x.demande)}` : 'prix à noter', x.math.jours != null ? `${x.math.jours} j` : '', x.shared ? `avec ${d.associe}` : ''].filter(Boolean).join(' · ')}
            value={g != null ? signed(g) : x.max != null && e === 'a_voir' ? money(x.max) : undefined} valueSub={g != null ? (x.math.gain != null ? (g < 0 ? 'perte' : 'bénéfice') : 'prévu') : x.max != null && e === 'a_voir' ? 'maximum' : undefined} valueColor={g != null ? (g > 0 ? T.ok : T.bad) : undefined} chevron />; })}</List> : null; })}
        {!d.deals.length && <Empty icon="🔑" title="Aucune voiture suivie" text="Suis une affaire de la liste, ou ajoute une voiture que tu as trouvée toi-même." />}
        <Btn variant="primary" onClick={() => setAdding(true)} style={{ width: '100%', marginBottom: 12 }}>Ajouter une voiture</Btn>
        {d.deals.some(x => x.achat != null) && <List><Item icon="file" color="#12b76a" title="Registre en Excel" sub="Tous tes achats et ventes, pour le comptable" onClick={() => void registre()} chevron /></List>}
        <Panel title="Avant la première"><div style={{ fontSize: 13.5, lineHeight: 1.5, color: T.text }}>Acheter des voitures pour les revendre régulièrement est un métier réglementé à Bruxelles : il faut être inscrit et avoir le droit d'exercer. Pose la question à un guichet d'entreprises avant d'acheter.</div></Panel>
      </> : tab === 'estimer' ? <Estimer cfg={d.cfg} associe={d.associe} /> : <Marche d={d} onModel={m => { setQ(m); setFresh(false); setMine(false); setTab('affaires'); }} onUnhide={() => void unhide()} />}</>}

      {comparing && chosen.length > 1 && <CompareSheet l={chosen} onClose={() => setComparing(false)} onOpen={o => { setComparing(false); setPick(null); setOffer(o); }} />}
      {offer && d && <OfferSheet key={offer.id} dispo={d.capital?.on ? d.capital.dispo : undefined} o={offer} nom={d.me === 'karim' ? 'Kouider' : d.associe ?? 'Karim'} label={label} onStatut={load} say={say} analyse={analyse} onClose={() => setOffer(null)} onHide={() => void hide(offer)} onFollow={() => void follow(offer)} />}
      {deal && d && <DealSheet key={deal.id} d={deal} data={d} say={say} reload={load} onClose={() => setDealId(null)} />}
      {cmd && d && <ClientForm c={cmd === 'new' ? null : cmd} cfg={d.cfg} cat={d.catalogue} mine={d.me === 'kouider'} onClose={() => setCmd(null)} onDone={async () => { setCmd(null); await load(); setTab('clients'); say('Je cherche, 1 à 3 minutes'); }} />}
      {linking && <LinkSheet analyse={analyse} onClose={() => setLinking(false)} onDone={o => { setLinking(false); setOffer(o); }} />}
      {cfgOpen && d && <CfgSheet cfg={d.cfg} onClose={() => setCfgOpen(false)} onSaved={async () => { setCfgOpen(false); await load(); say('Réglages gardés. Relance la recherche pour les utiliser.'); }} />}
      {adding && d && <AddSheet associe={d.associe} me={d.me} onClose={() => setAdding(false)} onDone={async (id, m) => { setAdding(false); await load(); setDealId(id); say(m); }} />}
    </Screen>
  );
}

function AddSheet({ associe, me, onClose, onDone }: { associe: string | null; me: Who; onClose: () => void; onDone: (id: string, m: string) => Promise<void> }) {
  const [v, setV] = useState({ title: '', demande: '', url: '', year: '', km: '' }), [solo, setSolo] = useState(true), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(''); try { const r = await post<{ message: string; deal: Deal }>('/deals', { ...v, title: v.year && !v.title.includes(v.year) ? `${v.title.trim()} ${v.year}` : v.title, km: num(v.km) ?? undefined, solo }); await onDone(r.deal.id, r.message); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return <Sheet title="Ajouter une voiture" subtitle="Trouvée ailleurs, ou par quelqu'un" onClose={onClose} footer={<Btn variant="primary" disabled={busy || !v.title.trim()} onClick={() => void save()} style={{ flex: 1 }}>{busy ? 'J\'enregistre…' : 'Ajouter'}</Btn>}>
    <ErrBox t={err} />
    <Field label="Voiture"><input value={v.title} onChange={e => setV({ ...v, title: e.target.value })} placeholder="Toyota Yaris" style={inputStyle} /></Field>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><Field label="Année"><input value={v.year} onChange={e => setV({ ...v, year: e.target.value })} inputMode="numeric" placeholder="2010" style={inputStyle} /></Field><Field label="Kilomètres"><input value={v.km} onChange={e => setV({ ...v, km: e.target.value })} inputMode="numeric" placeholder="120 000" style={inputStyle} /></Field></div>
    <Field label="Prix demandé (€)"><input value={v.demande} onChange={e => setV({ ...v, demande: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
    <Field label="Lien de l'annonce (facultatif)"><input value={v.url} onChange={e => setV({ ...v, url: e.target.value })} placeholder="https://…" style={inputStyle} /></Field>
    {associe && me === 'kouider' && <div style={{ display: 'flex', gap: 8 }}><Pill on={!solo} onClick={() => setSolo(false)}>Avec {associe}</Pill><Pill on={solo} onClick={() => setSolo(true)}>À moi seul</Pill></div>}
  </Sheet>;
}

function CfgSheet({ cfg, onClose, onSaved }: { cfg: Cfg; onClose: () => void; onSaved: () => Promise<void> }) {
  const [c, setC] = useState(cfg), [add, setAdd] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [n, setN] = useState<Record<string, string>>({ budget: String(cfg.budget), minProfit: String(cfg.minProfit), frais: String(cfg.frais), kmMax: String(cfg.kmMax), yearMin: String(cfg.yearMin), assurance: String(cfg.assurance), distMax: cfg.distMax ? String(cfg.distMax) : '', impot: cfg.impot ? String(cfg.impot) : '' });
  const save = async () => { const models = add.trim() ? [...c.models, add.trim()] : c.models; setBusy(true); setErr(''); try { await post('/cfg', { ...Object.fromEntries(Object.entries(n).map(([k, x]) => [k, num(x)])), distMax: num(n['distMax'] ?? '') ?? 0, impot: num(n['impot'] ?? '') ?? 0, alerts: c.alerts, notif: c.notif, inscrit: c.inscrit, essence: c.essence, particulier: c.particulier, auto: c.auto, lez: c.lez, garde: c.garde, models }); await onSaved(); } catch (e) { setErr(errText(e)); setBusy(false); } };
  const f = (k: string, label: string, hint?: string) => <Field label={label} hint={hint}><input value={n[k]} onChange={e => setN({ ...n, [k]: e.target.value })} inputMode="numeric" style={inputStyle} /></Field>;
  return <Sheet title="Ce que je cherche" onClose={onClose} footer={<Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 1 }}>{busy ? 'J\'enregistre…' : 'Enregistrer'}</Btn>}>
    <ErrBox t={err} />
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('budget', 'Prix maximum (€)')}{f('minProfit', 'Bénéfice net voulu (€)')}{f('kmMax', 'Km maximum')}{f('yearMin', 'Année minimum')}{f('distMax', 'Distance maximum (km)', 'Vide = partout')}{f('impot', 'Impôts à compter (%)', 'Vide = aucun')}</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8 }}>Seulement</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>{([['essence', 'Pas de diesel'], ['particulier', 'Vendeurs particuliers'], ['auto', 'Boîte automatique'], ['lez', 'Autorisées à Bruxelles']] as const).map(([k, l]) => <Pill key={k} on={c[k]} onClick={() => setC({ ...c, [k]: !c[k] })}>{l}</Pill>)}</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8 }}>En attendant de la vendre, je la gare</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}><Pill on={c.garde === 'rue'} onClick={() => setC({ ...c, garde: 'rue' })}>Dans la rue</Pill><Pill on={c.garde === 'prive'} onClick={() => setC({ ...c, garde: 'prive' })}>Sur un terrain privé</Pill></div>
    <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, marginBottom: 14 }}>{c.garde === 'rue' ? 'Je compte la plaque, la taxe et l\'assurance.' : 'Pas de plaque ni d\'assurance, mais je compte le transport sur plateau.'}</div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{c.garde === 'rue' && f('assurance', 'Assurance par mois (€)')}{f('frais', 'Réserve imprévus (€)')}</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8 }}>Modèles (touche pour enlever)</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{c.models.map(m => <Pill key={m} on onClick={() => setC({ ...c, models: c.models.filter(x => x !== m) })}>{m} ×</Pill>)}</div>
    <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><input value={add} onChange={e => setAdd(e.target.value)} placeholder="Marque et modèle" style={{ ...inputStyle, flex: 1, minWidth: 0 }} /><Btn disabled={!add.trim()} onClick={() => { setC({ ...c, models: [...c.models, add.trim()] }); setAdd(''); }}>Ajouter</Btn></div>
    <List><Item icon="bell" color="#f97316" title="Chercher tout seul" sub="Nouveautés toutes les heures de 8 h à 21 h, tout relire 4 fois par jour." right={<Toggle on={c.alerts} onChange={() => setC({ ...c, alerts: !c.alerts })} />} />
      <Item icon="file" color="#12b76a" title="Inscrit comme vendeur" sub="Je compte aussi la TVA sur ta marge." right={<Toggle on={c.inscrit} onChange={() => setC({ ...c, inscrit: !c.inscrit })} />} /></List>
    {c.alerts && <><div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, margin: '14px 0 8px' }}>M'envoyer un message sur Telegram pour</div><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{([['belles', 'Les belles affaires'], ['tout', 'Aussi celles à négocier'], ['groupe', 'Rien tout de suite, message groupé']] as const).map(([k, l]) => <Pill key={k} on={c.notif === k} onClick={() => setC({ ...c, notif: k })}>{l}</Pill>)}</div></>}
  </Sheet>;
}
