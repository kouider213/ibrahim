import { errMsg as errText } from '../../services/errors.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, money, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, HeadBtn, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill, Tabs, StatStrip } from '../ui/Pro.tsx';
import { firstLoad, useLive } from '../ui/live.ts';
import { Icon } from '../ui/Icon.tsx';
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
// 19/12 : « boost au maximum, le plus pro possible »). 26/12 « beaucoup plus pro » : quatre onglets, les outils (lien, estimer, comparer, marché) à portée de pouce, tri et filtres dans une feuille. Fiches dans components/flip/.
type Tab = 'capital' | 'affaires' | 'clients' | 'voitures';
/** Filtres de la liste : gardés seulement le temps de la visite. */
interface Filtre { neuves: boolean; capital: boolean; particulier: boolean; boite: '' | 'a' | 'm'; fuel: string; prix: string; km: string }
const VIDE: Filtre = { neuves: false, capital: false, particulier: false, boite: '', fuel: '', prix: '', km: '' };
const nFiltres = (f: Filtre) => Object.values(f).filter(Boolean).length;
type Sort = 'note' | 'gain' | 'vite' | 'prix' | 'pres';
const SORTS: Array<[Sort, string, (o: Offer) => number]> = [['note', 'Meilleure note', o => -(o.ana?.score ?? 0)], ['gain', 'Plus gros bénéfice', o => -(o.est?.profit ?? -9999)], ['vite', 'Plus vite vendue', o => o.est?.delai.jours ?? 99], ['prix', 'Moins chère', o => o.price], ['pres', 'Plus proche', o => o.dist ?? 9999]];

export default function FlipScreen() {
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState(''), [tab, setTab] = useState<Tab>('affaires'), [all, setAll] = useState(false), [toast, setToast] = useState('');
  const [offer, setOffer] = useState<Offer | null>(null), [dealId, setDealId] = useState<string | null>(null), [cfgOpen, setCfgOpen] = useState(false), [adding, setAdding] = useState(false), [linking, setLinking] = useState(false), [cmd, setCmd] = useState<Client | 'new' | null>(null);
  const [sort, setSort] = useState<Sort>('note'), [q, setQ] = useState(''), [f, setF] = useState<Filtre>(VIDE), [filtering, setFiltering] = useState(false), [tool, setTool] = useState<'estimer' | 'marche' | null>(null), [pick, setPick] = useState<string[] | null>(null), [comparing, setComparing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: string) => { if (timer.current) clearTimeout(timer.current); setToast(t); timer.current = setTimeout(() => setToast(''), 3200); }, []);
  const load = useCallback(async () => { try { setD(await apiFetch<Data>('/api/flip')); setErr(''); } catch (e) { setErr(errText(e)); } }, []);
  useEffect(() => { firstLoad(load); return () => { if (timer.current) clearTimeout(timer.current); }; }, [load]);
  const busyScan = !!d?.scanning || !!d?.clients?.some(c => c.scanning);
  // Recherche en cours : on regarde toutes les 8 s si elle est finie
  useLive(load);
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
  const match = useCallback((o: Offer, f: Filtre) => { const b = o.fiche?.boite ?? o.boite ?? '', px = num(f.prix), k = num(f.km);
    return (!f.neuves || o.neuf) && (!f.capital || (o.ana?.cash ?? Infinity) <= dispo) && (!f.particulier || (o.priv && o.pro !== true)) && (!f.boite || (f.boite === 'a' ? /auto/i : /manu/i).test(b)) && (!f.fuel || o.fuel === f.fuel) && (px == null || (o.price > 0 && o.price <= px)) && (k == null || (o.km != null && o.km <= k)); }, [dispo]);
  const list = useMemo(() => { const by = SORTS.find(s => s[0] === sort)![2], w = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return [...(d?.offers ?? [])].filter(o => match(o, f) && w.every(x => `${o.model} ${o.title} ${o.year} ${o.city} ${o.fuel}`.toLowerCase().includes(x))).sort((a, b) => by(a) - by(b)); }, [d, sort, q, f, match]);
  const nf = nFiltres(f), narrowed = !!q || nf > 0;
  const good = list.filter(o => o.good), nego = list.filter(o => !o.good && o.verdict.k !== 'non'), rest = list.filter(o => o.verdict.k === 'non');
  const star = !narrowed && !pick && sort === 'note' ? good[0] : undefined;   // une seule mise en avant, jamais pendant une recherche
  const deal = d?.deals.find(x => x.id === dealId) ?? null, nNew = d?.offers.filter(o => o.neuf).length ?? 0, known = [...(d?.offers ?? []), ...(d?.links ?? []), ...(d?.clients ?? []).flatMap(c => c.offers)], chosen = (pick ?? []).map(id => known.find(o => o.id === id)).filter((o): o is Offer => !!o);
  const tap = (o: Offer) => { if (!pick) { setOffer(o); return; } if (!pick.includes(o.id) && pick.length >= 3) { say('Trois voitures au maximum'); return; } setPick(pick.includes(o.id) ? pick.filter(x => x !== o.id) : [...pick, o.id]); };
  const label = useCallback((id: string) => optName(d?.catalogue, id), [d]), many = nNew < (d?.offers.length ?? 0);
  const row = (o: Offer) => <OfferCard key={`${o.order ?? ''}${o.id}`} o={o} on={pick?.includes(o.id)} fresh={o.neuf && (many || !!o.order) && !o.link} label={label} onClick={() => tap(o)} />;

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="AutoScout24 et 2ememain" title="Achat-revente" subtitle={d ? (d.scanning ? 'Recherche en cours, 6 à 10 minutes' : d.at ? `${cap(ago(d.at))}, ${d.looked.toLocaleString('fr-FR')} annonces lues` : 'Aucune recherche encore faite') : 'Voitures pas chères à revendre'}
        right={<div style={{ display: 'flex', gap: 8 }}>{d?.me === 'kouider' && <HeadBtn icon="⚙️" label="Réglages de la recherche" onClick={() => setCfgOpen(true)} />}<HeadBtn icon="↻" label="Relancer la recherche" busy={!!d?.scanning} onClick={() => { if (!d?.scanning) void scan(); }} /></div>} />
      {d && <Tabs<Tab> items={[{ id: 'affaires', label: 'À saisir', count: d.offers.filter(o => o.good).length }, { id: 'clients', label: 'Clients', count: d.clients?.length ?? 0 }, { id: 'voitures', label: 'Voitures', count: d.deals.filter(x => x.etat !== 'laissee').length }, ...(d.me === 'kouider' ? [{ id: 'capital' as const, label: 'Capital' }] : [])]} value={tab} onChange={setTab} />}
    </>}>
      {err && !d ? <Empty icon="⚠️" title="Page indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !d ? <SkeletonCards count={6} height={78} /> : <>
      <ErrBox t={err} />
      {tab === 'capital' ? <CapitalPanel d={d} say={say} reload={load} onSearch={() => setTab('affaires')} />
      : tab === 'affaires' ? <>
        {d.notes.length > 0 && <Panel><Warn l={d.notes} /></Panel>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, margin: '4px 0 16px' }}>{([['link', 'Analyser', 'Analyser le lien d\'une annonce', () => setLinking(true), false], ['calc', 'Estimer', 'Estimer le prix d\'une voiture', () => setTool('estimer'), false], ['columns', 'Comparer', 'Comparer des voitures', () => setPick(p => (p ? null : [])), !!pick], ['chart', 'Marché', 'Les prix du marché par modèle', () => setTool('marche'), false]] as const).map(([i, l, long, f, on]) =>
          <button key={l} type="button" aria-label={long} aria-pressed={l === 'Comparer' ? on : undefined} onClick={f} className="dz-press" style={{ minHeight: 74, borderRadius: 18, border: '1px solid var(--dz-card-line)', background: on ? T.ink : 'var(--dz-card)', color: on ? T.onInk : T.text, fontFamily: T.font, fontSize: 13, fontWeight: 560, letterSpacing: '-0.01em', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Icon name={i} size={20} />{l}</button>)}</div>
        {pick && <Panel><div style={{ fontSize: 14.5, lineHeight: 1.45, marginBottom: chosen.length ? 10 : 0 }}>{chosen.length ? chosen.map(o => `${o.model} ${o.year ?? ''}`).join(', ') : 'Touche 2 ou 3 voitures dans la liste.'}</div>{chosen.length > 0 && <Btn variant="primary" disabled={chosen.length < 2} onClick={() => setComparing(true)} style={{ width: '100%' }}>{chosen.length < 2 ? 'Choisis-en encore une' : `Comparer les ${chosen.length}`}</Btn>}</Panel>}
        {d.links.length > 0 && <List title="Tes annonces analysées">{d.links.slice(0, 5).map(row)}</List>}
        {d.offers.length > 1 && <div style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><div style={{ flex: 1, minWidth: 0 }}><SearchPill value={q} onChange={setQ} placeholder="Modèle, année, ville" /></div>
            <button type="button" aria-label={`Trier et filtrer${nf ? `, ${nf} filtre${nf > 1 ? 's' : ''} actif${nf > 1 ? 's' : ''}` : ''}`} onClick={() => setFiltering(true)} style={{ width: 48, height: 48, borderRadius: 16, flexShrink: 0, border: '1px solid var(--dz-card-line)', background: nf ? T.ink : 'var(--dz-card)', color: nf ? T.onInk : T.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{nf ? <span className="dz-num" style={{ fontSize: 16, fontWeight: 640 }}>{nf}</span> : <Icon name="sliders" size={19} />}</button></div>
          {(narrowed || sort !== 'note') && <div className="dz-num" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 14, color: T.muted, marginTop: 6, minHeight: 40 }}><span>{list.length} voiture{list.length > 1 ? 's' : ''}, {SORTS.find(x => x[0] === sort)![1].toLowerCase()} d'abord</span><button type="button" onClick={() => { setQ(''); setF(VIDE); setSort('note'); }} style={{ border: 'none', background: 'none', color: T.text, fontFamily: T.font, fontSize: 14, fontWeight: 580, minHeight: 40, padding: '0 4px', cursor: 'pointer' }}>Effacer</button></div>}</div>}
        {star && <OfferCard o={star} big fresh={false} label={label} onClick={() => tap(star)} />}
        {good.length ? (good.length > (star ? 1 : 0) && <List title={star ? `À aller voir aussi (${good.length - 1})` : `À aller voir (${good.length})`}>{good.filter(o => o !== star).map(row)}</List>)
          : narrowed ? (!nego.length && !rest.length ? <Empty icon="🔎" title="Rien avec ce filtre" action={<Btn onClick={() => { setQ(''); setF(VIDE); }}>Tout afficher</Btn>} /> : null)
          : <Empty icon="🚘" title={d.scanning ? 'Je cherche…' : 'Pas de vraie bonne affaire'} text={d.scanning ? 'Je compare les prix des deux sites et je lis les annonces. Tu peux quitter la page.' : `Rien ne te laisse ${money(d.cfg.minProfit)} une fois tous les frais enlevés. Je regarde les nouveautés toutes les heures en journée.`} action={!d.scanning && !d.at ? <Btn variant="primary" onClick={() => void scan()}>Chercher maintenant</Btn> : undefined} />}
        {nego.length > 0 && <List title={`À négocier ou à vérifier (${nego.length})`}>{(all || narrowed ? nego : nego.slice(0, 8)).map(row)}</List>}
        {(all || narrowed) && rest.length > 0 && <List title={`À laisser (${rest.length})`}>{rest.map(row)}</List>}
        {!narrowed && (nego.length > 8 || rest.length > 0) && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : 'Voir toutes les annonces'}</Btn>}
        {d.offers.length > 0 && <Small>En blanc, le prix du vendeur. Sur la photo, la note sur 100. En vert, ce qu'il te reste une fois le transport, la plaque, l'assurance, le contrôle technique et les réparations payés, avant impôts. C'est une estimation : va voir la voiture avant de payer.</Small>}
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
      </> : null}</>}

      {tool === 'estimer' && d && <Sheet title="Estimer une voiture" subtitle="À quel prix l'acheter, à quel prix la revendre" onClose={() => setTool(null)}><Estimer cfg={d.cfg} associe={d.associe} /></Sheet>}
      {tool === 'marche' && d && <Sheet title="Marché" subtitle="Touche un modèle pour voir ses annonces" onClose={() => setTool(null)}><Marche d={d} onModel={m => { setQ(m); setF(VIDE); setTool(null); }} onUnhide={() => void unhide()} /></Sheet>}
      {filtering && d && <FilterSheet f={f} sort={sort} offers={d.offers} dispo={dispo} nMine={nMine} nNew={nNew} count={x => d.offers.filter(o => match(o, x)).length} onClose={() => setFiltering(false)} onDone={(x, s) => { setF(x); setSort(s); setFiltering(false); }} />}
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

/** Tri et filtres : le bouton dit combien de voitures il restera avant de valider. */
function FilterSheet({ f, sort, offers, dispo, nMine, nNew, count, onClose, onDone }: { f: Filtre; sort: Sort; offers: Offer[]; dispo: number; nMine: number; nNew: number; count: (f: Filtre) => number; onClose: () => void; onDone: (f: Filtre, s: Sort) => void }) {
  const [x, setX] = useState(f), [s, setS] = useState(sort), n = count(x), fuels = [...new Set(offers.map(o => o.fuel).filter(Boolean))];
  const titre = (t: string) => <div style={{ fontSize: 14, fontWeight: 600, margin: '20px 0 10px' }}>{t}</div>, row = { display: 'flex', gap: 8, flexWrap: 'wrap' } as const;
  return <Sheet title="Trier et filtrer" onClose={onClose} footer={<><Btn variant="ghost" onClick={() => { setX(VIDE); setS('note'); }} style={{ flex: 1 }}>Tout effacer</Btn><Btn variant="primary" onClick={() => onDone(x, s)} style={{ flex: 1.6 }}>{n ? `Voir ${n} voiture${n > 1 ? 's' : ''}` : 'Aucune voiture'}</Btn></>}>
    {titre('Trier par')}<div style={row}>{SORTS.map(([k, l]) => <Pill key={k} on={s === k} onClick={() => setS(k)}>{l}</Pill>)}</div>
    {titre('Garder seulement')}<div style={row}>{nNew > 0 && <Pill on={x.neuves} onClick={() => setX({ ...x, neuves: !x.neuves })}>Nouvelles ({nNew})</Pill>}{dispo > 0 && <Pill on={x.capital} onClick={() => setX({ ...x, capital: !x.capital })}>Dans mon capital ({nMine})</Pill>}<Pill on={x.particulier} onClick={() => setX({ ...x, particulier: !x.particulier })}>Particuliers</Pill></div>
    {titre('Boîte')}<div style={row}>{([['', 'Toutes'], ['m', 'Manuelle'], ['a', 'Automatique']] as const).map(([k, l]) => <Pill key={l} on={x.boite === k} onClick={() => setX({ ...x, boite: k })}>{l}</Pill>)}</div>{x.boite && <Small>Les annonces qui ne disent pas la boîte sont cachées.</Small>}
    {fuels.length > 1 && <>{titre('Carburant')}<div style={row}><Pill on={!x.fuel} onClick={() => setX({ ...x, fuel: '' })}>Tous</Pill>{fuels.map(k => <Pill key={k} on={x.fuel === k} onClick={() => setX({ ...x, fuel: k })}>{k}</Pill>)}</div></>}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 22 }}><Field label="Prix maximum (€)"><input value={x.prix} onChange={e => setX({ ...x, prix: e.target.value })} inputMode="numeric" placeholder="3 000" style={inputStyle} /></Field><Field label="Km maximum"><input value={x.km} onChange={e => setX({ ...x, km: e.target.value })} inputMode="numeric" placeholder="150 000" style={inputStyle} /></Field></div>
  </Sheet>;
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
    <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><input aria-label="Marque et modèle" value={add} onChange={e => setAdd(e.target.value)} placeholder="Marque et modèle" style={{ ...inputStyle, flex: 1, minWidth: 0 }} /><Btn disabled={!add.trim()} onClick={() => { setC({ ...c, models: [...c.models, add.trim()] }); setAdd(''); }}>Ajouter</Btn></div>
    <List><Item icon="bell" color="#f97316" title="Chercher tout seul" sub="Nouveautés toutes les heures de 8 h à 21 h, tout relire 4 fois par jour." right={<Toggle on={c.alerts} onChange={() => setC({ ...c, alerts: !c.alerts })} />} />
      <Item icon="file" color="#12b76a" title="Inscrit comme vendeur" sub="Je compte aussi la TVA sur ta marge." right={<Toggle on={c.inscrit} onChange={() => setC({ ...c, inscrit: !c.inscrit })} />} /></List>
    {c.alerts && <><div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, margin: '14px 0 8px' }}>M'envoyer un message sur Telegram pour</div><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{([['belles', 'Les belles affaires'], ['tout', 'Aussi celles à négocier'], ['groupe', 'Rien tout de suite, message groupé']] as const).map(([k, l]) => <Pill key={k} on={c.notif === k} onClick={() => setC({ ...c, notif: k })}>{l}</Pill>)}</div></>}
  </Sheet>;
}
