import { askOk } from '../ui/Dialog.tsx';
import { errMsg as errText } from '../../services/errors.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, money, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, HeadBtn, Badge, Toggle } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill, Tabs, StatStrip } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// ACHAT-REVENTE (18/12, Kouider : « que Dzaryx cherche sur AutoScout et 2ememain des voitures pas chères et les revendre, avec Karim »).
// Trois vues : les affaires trouvées, ses voitures, le calcul rapide. Tous les chiffres viennent du serveur (/api/flip), sauf le calcul libre.

type Who = 'kouider' | 'karim';
type Etat = 'a_voir' | 'achetee' | 'en_vente' | 'vendue' | 'laissee';
interface Offer { id: string; site: string; url: string; model: string; title: string; price: number; year: number | null; km: number | null; fuel: string; city: string; priv: boolean; img?: string; start?: boolean; carpass?: string;
  est: { resale: number; n: number; sure: boolean; frais: number; profit: number; max: number; affiche: number; rapide: number; bas: number; haut: number; couts: Array<{ k: string; label: string; eur: number; why?: string }>; rep: { min: number; max: number; mid: number }; delai: { jours: number; why: string[] }; pire: number; median?: number } | null;
  verdict: { k: 'oui' | 'negocier' | 'verifier' | 'non'; titre: string; why: string }; was?: number; link?: boolean;
  fiche?: { photos: string[]; hp?: number; boite?: string; euro?: string; owners?: number; carnet?: boolean; entretien?: string; since?: string; views?: number; saves?: number; accident?: string; firstReg?: string; couleur?: string; equip?: string[]; garantie?: string };
  rep?: { repairs: Array<{ id: string; label: string; min: number; max: number; quote: string; src: 'texte' | 'photo'; grave: boolean }>; plus: string[]; done: string[]; questions: string[]; ct?: string; resume?: string; by: 'ia' | 'simple'; photos: number };
  flags: string[]; care: string[]; seenAt: string; checked: boolean; good: boolean; offer: number; messages: Array<{ k: string; label: string; text: string }> }
interface Deal { id: string; title: string; url?: string; year?: number | null; km?: number | null; etat: Etat; solo: boolean; shared: boolean; demande?: number; achat?: number; frais: Array<{ id: string; label: string; eur: number; par: Who; d: string }>; prix?: number; vendu?: number; checks?: string[]; note?: string; avant?: number; partie?: string;
  plan?: { affiche: number; resale: number; rapide: number; frais: number; rep: number; profit: number; jours: number; max: number };
  math: { cout: number; gain: number | null; prevu: number | null; paye: Record<Who, number>; parts: Record<Who, number> | null; rendre: Record<Who, number> | null; jours: number | null } }
interface Cfg { budget: number; kmMax: number; yearMin: number; frais: number; minProfit: number; alerts: boolean; models: string[]; garde: 'rue' | 'prive'; assurance: number }
interface Data { cfg: Cfg; at: string | null; looked: number; notes: string[]; scanning: boolean; offers: Offer[]; links: Offer[]; deals: Deal[]; checks: Array<{ id: string; label: string }>; me: Who; associe: string | null; total: { vendues: number; gain: number; moyen: number | null; jours: number | null; bloque: number } }

const ETAT: Record<Etat, { label: string; col: string }> = { a_voir: { label: 'À voir', col: '#3d6bff' }, achetee: { label: 'Achetée', col: '#f59e0b' }, en_vente: { label: 'En vente', col: '#f97316' }, vendue: { label: 'Vendue', col: '#12b76a' }, laissee: { label: 'Laissée', col: '#94a3b8' } };
const num = (s: string) => { const n = Number(s.replace(/\s|€/g, '').replace(',', '.')); return s.trim() && Number.isFinite(n) ? n : null; };
const km = (n?: number | null) => (n ? `${n.toLocaleString('fr-FR')} km` : 'km ?');
const site = (s: string) => (s === 'autoscout24' ? 'AutoScout24' : '2ememain');
const ago = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3600_000; return h < 1 ? 'il y a moins d\'une heure' : h < 24 ? `il y a ${Math.floor(h)} h` : `il y a ${Math.floor(h / 24)} j`; };
const post = <X,>(p: string, b: unknown = {}) => apiFetch<X>(`/api/flip${p}`, { method: 'POST', body: JSON.stringify(b) });
const Warn = ({ l, col = T.warn }: { l: string[]; col?: string }) => l.length ? <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>{l.map(x => <div key={x} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.4, color: T.text }}><span style={{ color: col, flexShrink: 0, marginTop: 1 }}><Icon name="alert" size={15} /></span>{x}</div>)}</div> : null;

const VC = { oui: T.ok, negocier: T.warn, verifier: '#3d6bff', non: T.bad };
const days = (iso?: string) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)) : null);
type Sort = 'gain' | 'vite' | 'prix';

export default function FlipScreen() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'affaires' | 'voitures' | 'calcul'>('affaires');
  const [all, setAll] = useState(false);
  const [toast, setToast] = useState('');
  const [offer, setOffer] = useState<Offer | null>(null);
  const [dealId, setDealId] = useState<string | null>(null);
  const [cfgOpen, setCfgOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  const [sort, setSort] = useState<Sort>('gain');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: string) => { if (timer.current) clearTimeout(timer.current); setToast(t); timer.current = setTimeout(() => setToast(''), 3200); }, []);
  const load = useCallback(async () => { try { setD(await apiFetch<Data>('/api/flip')); setErr(''); } catch (e) { setErr(errText(e)); } }, []);
  useEffect(() => { void load(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [load]);
  // Recherche en cours : on regarde toutes les 8 s si elle est finie
  useEffect(() => { if (!d?.scanning) return; const t = setInterval(() => void load(), 8000); return () => clearInterval(t); }, [d?.scanning, load]);

  const scan = async () => { try { await post('/scan'); setD(x => x && { ...x, scanning: true }); } catch (e) { say(`❌ ${errText(e)}`); } };
  const hide = async (o: Offer) => { try { await post('/hide', { id: o.id }); setD(x => x && { ...x, offers: x.offers.filter(y => y.id !== o.id) }); setOffer(null); say('Retirée de la liste'); } catch (e) { say(`❌ ${errText(e)}`); } };
  const follow = async (o: Offer) => { try { const r = await post<{ message: string; deal: Deal }>('/deals', { offer: o.id }); setOffer(null); await load(); setTab('voitures'); setDealId(r.deal.id); say(r.message); } catch (e) { say(`❌ ${errText(e)}`); } };

  // L'analyse à fond prend 20 à 60 s : le serveur répond « en cours », on redemande
  const analyse = useCallback(async (b: { id?: string; url?: string }): Promise<Offer> => {
    for (let i = 0; i < 8; i++) { const r = await post<{ offer?: Offer; pending?: boolean }>('/analyse', b); if (r.offer) { void load(); return r.offer; } }
    throw new Error('C\'est trop long cette fois. Réessaie dans une minute.');
  }, [load]);
  const sorted = useMemo(() => [...(d?.offers ?? [])].sort((a, b) => sort === 'prix' ? a.price - b.price : sort === 'vite' ? (a.est?.delai.jours ?? 99) - (b.est?.delai.jours ?? 99) : (b.est?.profit ?? 0) - (a.est?.profit ?? 0)), [d, sort]);
  const good = useMemo(() => sorted.filter(o => o.good), [sorted]);
  const nego = useMemo(() => sorted.filter(o => o.verdict.k === 'negocier' || o.verdict.k === 'verifier'), [sorted]);
  const rest = useMemo(() => sorted.filter(o => o.verdict.k === 'non'), [sorted]);
  const deal = d?.deals.find(x => x.id === dealId) ?? null;
  const row = (o: Offer) => (
    <Item key={o.id} onClick={() => setOffer(o)}
      lead={o.img ? <img src={o.img} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: 72, height: 54, borderRadius: 12, objectFit: 'cover', flexShrink: 0, background: 'var(--dz-line)' }} /> : undefined} icon="car" color="#f97316"
      title={`${o.model || o.title} ${o.year ?? ''}`} sub={<>{o.price ? money(o.price) : 'prix non dit'}{o.start ? ' (départ)' : ''}{o.was ? <span style={{ color: T.ok }}> au lieu de {money(o.was)}</span> : null} · {km(o.km)}<br />{o.verdict.k === 'oui' ? `${o.city || site(o.site)} · ${o.est!.delai.jours} j pour vendre` : <span style={{ color: VC[o.verdict.k] }}>{o.verdict.titre}</span>}</>}
      value={o.est ? `≈ ${money(o.est.profit)}` : '—'} valueColor={o.good ? T.ok : T.muted} valueSub="net" />
  );

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="AutoScout24 et 2ememain" title="Achat-revente" compact subtitle={d ? (d.scanning ? 'Recherche en cours, 3 à 7 minutes' : d.at ? `${d.looked} annonces regardées ${ago(d.at)}` : 'Aucune recherche encore faite') : 'Voitures pas chères à revendre'}
        right={<div style={{ display: 'flex', gap: 8 }}>{d?.me === 'kouider' && <HeadBtn icon="⚙️" label="Réglages de la recherche" onClick={() => setCfgOpen(true)} />}<HeadBtn icon="↻" label="Relancer la recherche" busy={!!d?.scanning} onClick={() => { if (!d?.scanning) void scan(); }} /></div>} />
      {d && <Tabs<'affaires' | 'voitures' | 'calcul'> items={[{ id: 'affaires', label: 'À saisir', count: good.length }, { id: 'voitures', label: d.associe ? 'Nos voitures' : 'Mes voitures', count: d.deals.filter(x => x.etat !== 'laissee').length }, { id: 'calcul', label: 'Calcul' }]} value={tab} onChange={setTab} />}
    </>}>
      {err && !d ? <Empty icon="⚠️" title="Page indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !d ? <SkeletonCards count={6} height={78} /> : tab === 'affaires' ? <>
        {d.notes.length > 0 && <Panel><Warn l={d.notes} /></Panel>}
        <Btn onClick={() => setLinking(true)} style={{ width: '100%', marginBottom: 12 }}>Analyser un lien d'annonce</Btn>
        {d.links.length > 0 && <List title="Tes annonces analysées">{d.links.slice(0, 5).map(row)}</List>}
        {d.offers.length > 1 && <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>{([['gain', 'Plus gros bénéfice'], ['vite', 'Plus vite vendue'], ['prix', 'Moins chère']] as Array<[Sort, string]>).map(([k, l]) => <Pill key={k} on={sort === k} onClick={() => setSort(k)}>{l}</Pill>)}</div>}
        {good.length ? <List title={`À aller voir (${good.length})`}>{good.map(row)}</List>
          : <Empty icon="🚘" title={d.scanning ? 'Je cherche…' : 'Pas de vraie bonne affaire'} text={d.scanning ? 'Je compare les prix des deux sites et je lis les annonces. Tu peux quitter la page.' : `Rien ne te laisse ${money(d.cfg.minProfit)} une fois tous les frais enlevés. Je regarde 4 fois par jour.`} action={!d.scanning && !d.at ? <Btn variant="primary" onClick={() => void scan()}>Chercher maintenant</Btn> : undefined} />}
        {nego.length > 0 && <List title={`À négocier ou à vérifier (${nego.length})`}>{(all ? nego : nego.slice(0, 8)).map(row)}</List>}
        {all && rest.length > 0 && <List title={`À laisser (${rest.length})`}>{rest.map(row)}</List>}
        {(nego.length > 8 || rest.length > 0) && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : 'Voir toutes les annonces'}</Btn>}
        {d.offers.length > 0 && <p style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.5, margin: '4px 4px 16px' }}>Le montant « net » est ce qu'il te reste une fois le transport, la plaque, l'assurance, le contrôle technique et les réparations payés, avant impôts. C'est une estimation : va voir la voiture avant de payer.</p>}
      </> : tab === 'voitures' ? <>
        <StatStrip items={[{ label: 'Bénéfice', value: money(d.total.gain), sub: `${d.total.vendues} vendue${d.total.vendues > 1 ? 's' : ''}`, color: d.total.gain > 0 ? T.ok : undefined }, { label: 'Argent bloqué', value: money(d.total.bloque) }, { label: 'Durée moyenne', value: d.total.jours != null ? `${d.total.jours} j` : '—' }]} />
        <div style={{ height: 12 }} />
        {(['en_vente', 'achetee', 'a_voir', 'vendue', 'laissee'] as Etat[]).map(e => { const l = d.deals.filter(x => x.etat === e); return l.length ? <List key={e} title={ETAT[e].label}>{l.map(x => { const g = x.math.gain ?? x.math.prevu;
          return <Item key={x.id} icon="car" color={ETAT[e].col} title={x.title} onClick={() => setDealId(x.id)} sub={[x.achat != null ? `coût ${money(x.math.cout)}` : x.partie ? 'annonce retirée' : x.avant && x.demande && x.demande < x.avant ? `baissée à ${money(x.demande)}` : x.demande != null ? `demandée ${money(x.demande)}` : 'prix à noter', x.math.jours != null ? `${x.math.jours} j` : '', x.shared ? `avec ${d.associe}` : ''].filter(Boolean).join(' · ')}
            value={g != null ? money(g) : undefined} valueSub={g != null ? (x.math.gain != null ? (g < 0 ? 'perte' : 'bénéfice') : 'prévu') : undefined} valueColor={g != null ? (g > 0 ? T.ok : T.bad) : undefined} chevron />; })}</List> : null; })}
        {!d.deals.length && <Empty icon="🔑" title="Aucune voiture suivie" text="Suis une affaire de la liste, ou ajoute une voiture que tu as trouvée toi-même." />}
        <Btn variant="primary" onClick={() => setAdding(true)} style={{ width: '100%', marginBottom: 12 }}>Ajouter une voiture</Btn>
        <Panel title="Avant la première"><div style={{ fontSize: 13.5, lineHeight: 1.5, color: T.text }}>Acheter des voitures pour les revendre régulièrement est un métier réglementé à Bruxelles : il faut être inscrit et avoir le droit d'exercer. Pose la question à un guichet d'entreprises avant d'acheter.</div></Panel>
      </> : <Calc cfg={d.cfg} associe={d.associe} />}

      {offer && d && <OfferSheet key={offer.id} o={offer} say={say} analyse={analyse} onClose={() => setOffer(null)} onHide={() => void hide(offer)} onFollow={() => void follow(offer)} />}
      {deal && d && <DealSheet key={deal.id} d={deal} data={d} say={say} reload={load} onClose={() => setDealId(null)} />}
      {linking && <LinkSheet analyse={analyse} onClose={() => setLinking(false)} onDone={o => { setLinking(false); setOffer(o); }} />}
      {cfgOpen && d && <CfgSheet cfg={d.cfg} onClose={() => setCfgOpen(false)} onSaved={async () => { setCfgOpen(false); await load(); say('Réglages gardés. Relance la recherche pour les utiliser.'); }} />}
      {adding && d && <AddSheet associe={d.associe} me={d.me} onClose={() => setAdding(false)} onDone={async (id, m) => { setAdding(false); await load(); setDealId(id); say(m); }} />}
    </Screen>
  );
}

const Line = ({ l, v, strong, col }: { l: string; v: string; strong?: boolean; col?: string }) => <div className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', fontSize: strong ? 16 : 14.5, fontWeight: strong ? 700 : 500, color: col ?? T.text }}><span style={{ color: strong ? T.text : T.muted, fontWeight: strong ? 700 : 500 }}>{l}</span><span>{v}</span></div>;

const Small = ({ children }: { children: React.ReactNode }) => <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, marginTop: 6 }}>{children}</div>;
const Bullets = ({ l, icon = 'check', col = T.ok }: { l: string[]; icon?: string; col?: string }) => <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{l.map(x => <div key={x} style={{ display: 'flex', gap: 8, fontSize: 14, lineHeight: 1.4 }}><span style={{ color: col, flexShrink: 0, marginTop: 2 }}><Icon name={icon as 'check'} size={14} /></span>{x}</div>)}</div>;

function LinkSheet({ analyse, onClose, onDone }: { analyse: (b: { url: string }) => Promise<Offer>; onClose: () => void; onDone: (o: Offer) => void }) {
  const [u, setU] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async () => { if (busy) return; setBusy(true); setErr(''); try { onDone(await analyse({ url: u })); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return <Sheet title="Analyser une annonce" subtitle="AutoScout24 ou 2ememain" onClose={onClose} footer={<Btn variant="primary" disabled={busy || !u.trim()} onClick={() => void go()} style={{ flex: 1 }}>{busy ? 'Je lis l\'annonce…' : 'Analyser'}</Btn>}>
    {err && <Panel><div role="alert" style={{ color: T.bad, fontSize: 14 }}>{err}</div></Panel>}
    <Field label="Lien de l'annonce" hint="Je lis le texte, la fiche et les photos, puis je compare les prix. Compte jusqu'à une minute."><input value={u} onChange={e => setU(e.target.value)} placeholder="https://…" inputMode="url" autoCapitalize="none" style={inputStyle} /></Field>
  </Sheet>;
}

function OfferSheet({ o: first, say, analyse, onClose, onHide, onFollow }: { o: Offer; say: (t: string) => void; analyse: (b: { id: string }) => Promise<Offer>; onClose: () => void; onHide: () => void; onFollow: () => void }) {
  const [o, setO] = useState(first), [m, setM] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [pic, setPic] = useState(0);
  const copy = async () => { try { await navigator.clipboard.writeText(o.messages[m]!.text); say('Message copié'); } catch { say('❌ Copie refusée : appuie longtemps sur le texte'); } };
  const deep = async () => { if (busy) return; setBusy(true); setErr(''); try { setO(await analyse({ id: o.id })); setM(0); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const e = o.est, r = o.rep, f = o.fiche, full = r?.by === 'ia' && r.photos > 0, col = VC[o.verdict.k], on = days(f?.since), pics = f?.photos?.length ? f.photos : o.img ? [o.img] : [];
  const info = [f?.firstReg && `1re mise en circulation ${f.firstReg}`, f?.hp && `${f.hp} ch`, f?.boite, f?.euro, f?.owners && `${f.owners} propriétaire${f.owners > 1 ? 's' : ''} avant`, f?.carnet && 'carnet complet annoncé', f?.entretien && `entretien ${f.entretien}`, f?.accident === 'non' && 'annoncée sans accident', f?.garantie, f?.couleur, on != null && (on ? `en ligne depuis ${on} j` : 'mise en ligne aujourd\'hui'), f?.views && `${f.views} vues`, f?.saves && `${f.saves} favoris`].filter(Boolean) as string[];
  return (
    <Sheet title={`${o.model || o.title} ${o.year ?? ''}`} subtitle={[km(o.km), o.fuel, o.city, o.priv ? 'particulier' : 'garage'].filter(Boolean).join(' · ')} onClose={onClose} footer={<>
      <Btn onClick={onFollow} style={{ flex: 1 }}>Je la suis</Btn><Btn variant="primary" onClick={() => window.open(o.url, '_blank', 'noopener')} style={{ flex: 1.3 }}>Voir l'annonce</Btn></>}>
      {pics.length > 0 && <div style={{ position: 'relative', marginBottom: 12 }}><img src={pics[pic] ?? pics[0]} alt={o.title} referrerPolicy="no-referrer" onClick={() => setPic(x => (x + 1) % pics.length)} style={{ width: '100%', height: 210, objectFit: 'cover', borderRadius: 18, background: 'var(--dz-line)', display: 'block' }} />{pics.length > 1 && <span className="dz-num" style={{ position: 'absolute', right: 10, bottom: 10, padding: '4px 10px', borderRadius: 12, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 12 }}>{pic + 1}/{pics.length}</span>}</div>}
      <Panel style={{ borderColor: tone(col, 0.45) }}><div style={{ fontSize: 18, fontWeight: 700, color: col }}>{o.verdict.titre}</div><div style={{ fontSize: 14.5, lineHeight: 1.45, marginTop: 4 }}>{o.verdict.why}</div>{r?.resume && <div style={{ fontSize: 14, lineHeight: 1.5, color: T.muted, marginTop: 8 }}>{r.resume}</div>}</Panel>
      {!full && <><Btn variant="primary" disabled={busy} onClick={() => void deep()} style={{ width: '100%', marginBottom: 12 }}>{busy ? 'Je lis tout, jusqu\'à une minute…' : 'Lire à fond, photos comprises'}</Btn></>}
      {err && <Panel><div role="alert" style={{ color: T.bad, fontSize: 14 }}>{err}</div></Panel>}
      {e && <Panel title="Le vrai calcul">
        <Line l="Vente prudente" v={`≈ ${money(e.resale)}`} /><Line l={o.start ? 'Prix de départ' : 'Prix demandé'} v={`− ${money(o.price)}`} />
        {e.couts.map(c => <div key={c.k}><Line l={c.label} v={`− ${money(c.eur)}`} />{c.why && <div style={{ fontSize: 12, color: T.faint, marginTop: -6, paddingBottom: 4 }}>{c.why}</div>}</div>)}
        {e.rep.mid > 0 && <Line l={`Réparations (${money(e.rep.min)} à ${money(e.rep.max)})`} v={`− ${money(e.rep.mid)}`} />}
        <div style={{ borderTop: '1px solid var(--dz-line)', marginTop: 4, paddingTop: 4 }}><Line strong l="Il te reste" v={`≈ ${money(e.profit)}`} col={e.profit > 0 ? T.ok : T.bad} /><Line l="Si tout va mal" v={money(e.pire)} col={e.pire < 0 ? T.bad : undefined} /></div>
        <Small>Avant impôts. Comparée à {e.n} annonces semblables{e.sure ? '' : ' : c\'est peu, le chiffre est fragile'}, la plupart entre {money(e.bas)} et {money(e.haut)}{e.median ? `. AutoScout24 estime ${money(e.median)}` : ''}.</Small>
      </Panel>}
      {e && <Panel title="Prix de vente conseillé">
        <Line strong l="Affiche-la à" v={money(e.affiche)} /><Line l="Accepte jusqu'à" v={money(e.resale)} /><Line l="Pour la vendre vite" v={money(e.rapide)} /><Line l="Temps pour vendre" v={`≈ ${e.delai.jours} jours`} />
        {e.delai.why.length > 0 && <Small>{e.delai.why.join(', ')}. C'est une estimation.</Small>}
      </Panel>}
      {e && <Panel title="Pour l'acheter"><Line strong l="Ne paie pas plus de" v={money(e.max)} />{o.offer > 0 && o.offer < o.price && <><Line l="Première offre" v={money(o.offer)} /><Line l="Bénéfice si acceptée" v={`≈ ${money(e.profit + o.price - o.offer)}`} /></>}</Panel>}
      <Panel title="Défauts et réparations">
        {o.flags.length > 0 && <Warn l={o.flags.map(x => x[0]!.toUpperCase() + x.slice(1))} col={T.bad} />}
        {r?.repairs.map((x, i) => <div key={x.id + i} style={{ padding: '8px 0', borderTop: i || o.flags.length ? '1px solid var(--dz-line)' : undefined }}><div className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14.5, fontWeight: 600 }}><span>{x.label}</span><span style={{ whiteSpace: 'nowrap' }}>{x.min} à {x.max} €</span></div><div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>{x.src === 'photo' ? 'Vu sur une photo, à confirmer' : 'Écrit dans l\'annonce'} : « {x.quote} »</div></div>)}
        {!o.flags.length && !r?.repairs.length && <div style={{ fontSize: 14, lineHeight: 1.45 }}>{o.checked ? 'Aucun défaut écrit dans l\'annonce. Ça ne veut pas dire qu\'il n\'y en a pas.' : 'Annonce pas encore ouverte : lis-la à fond.'}</div>}
        {!!r?.repairs.length && <Small>Prix indicatifs d'un garage indépendant. Demande un devis avant d'acheter.</Small>}
      </Panel>
      {o.care.length > 0 && <Panel title="À surveiller"><Warn l={o.care} /></Panel>}
      {!!r?.done.length && <Panel title="Déjà fait"><Bullets l={r.done} /></Panel>}
      {!!r?.plus.length && <Panel title="Ses atouts pour la revendre"><Bullets l={r.plus} /></Panel>}
      {(info.length > 0 || r?.ct) && <Panel title="La fiche">{info.length > 0 && <div style={{ fontSize: 14, lineHeight: 1.6 }}>{info.join(' · ')}</div>}{r?.ct && <Small>Contrôle technique : {r.ct}</Small>}{!!f?.equip?.length && <Small>{f.equip.join(', ')}</Small>}</Panel>}
      <Panel title="Messages au vendeur">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{o.messages.map((x, i) => <Pill key={x.k} on={m === i} onClick={() => setM(i)}>{x.label}</Pill>)}</div>
        <div style={{ fontSize: 14.5, lineHeight: 1.5, userSelect: 'text', whiteSpace: 'pre-line' }}>{o.messages[m]!.text}</div>
        <Btn onClick={() => void copy()} style={{ width: '100%', marginTop: 12 }}>Copier</Btn>
      </Panel>
      <List>{[...(o.carpass && /^https:\/\//.test(o.carpass) ? [<Item key="cp" icon="shield" color="#12b76a" title="Voir le Car-Pass" sub="Les vrais kilomètres, relevés par les garages" onClick={() => window.open(o.carpass, '_blank', 'noopener')} chevron />] : []),
        <Item key="h" icon="x" color="#94a3b8" title={o.link ? 'Retirer de mes analyses' : 'Ne plus me la montrer'} onClick={onHide} />]}</List>
    </Sheet>
  );
}

function DealSheet({ d, data, say, reload, onClose }: { d: Deal; data: Data; say: (t: string) => void; reload: () => Promise<void>; onClose: () => void }) {
  const [form, setForm] = useState<'achetee' | 'frais' | 'en_vente' | 'vendue' | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [par, setPar] = useState<Who>(data.me);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const act = async (a: string, b: unknown = {}, close = false) => {
    if (busy) return; setBusy(true); setErr('');
    try { const r = await post<{ message: string }>(`/deals/${d.id}/${a}`, b); setForm(null); setV({}); if (close) onClose(); await reload(); if (a !== 'check') say(r.message); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const open = (f: NonNullable<typeof form>) => { setErr(''); setV(f === 'achetee' ? { achat: String(d.achat ?? d.demande ?? '') } : f === 'vendue' ? { vendu: String(d.prix ?? '') } : f === 'en_vente' ? { prix: String(d.prix ?? d.plan?.affiche ?? '') } : {}); setForm(f); };
  const inp = (k: string, ph = '', text = false) => <input value={v[k] ?? ''} onChange={e => setV(s => ({ ...s, [k]: e.target.value }))} placeholder={ph} inputMode={text ? undefined : 'decimal'} style={inputStyle} />;
  const A = data.associe ?? '', m = d.math, done = d.etat === 'vendue';
  // Ce que la voiture coûte pendant qu'elle attend (plaque dans la rue) : proposé en un geste, jamais ajouté tout seul
  const wait = !done && d.achat != null && data.cfg.garde === 'rue' && m.jours && !d.frais.some(x => /assurance/i.test(x.label)) ? Math.round((data.cfg.assurance + 10) * m.jours / 30) : 0;
  const left = d.etat === 'a_voir' || d.etat === 'laissee';
  const sale = num(v['vendu'] ?? ''), margin = sale != null ? sale - m.cout : null;
  const main: [NonNullable<typeof form>, string] = left ? ['achetee', 'Je l\'ai achetée'] : d.etat === 'achetee' ? ['en_vente', 'Je la mets en vente'] : ['vendue', 'Elle est vendue'];
  return (
    <Sheet title={d.title} subtitle={<Badge color={ETAT[d.etat].col}>{ETAT[d.etat].label}</Badge>} onClose={onClose} footer={done ? undefined : form ? <>
      <Btn onClick={() => { setForm(null); setErr(''); }} style={{ flex: 1 }}>Annuler</Btn>
      <Btn variant="primary" disabled={busy} style={{ flex: 1.5 }} onClick={() => void act(form, form === 'frais' ? { ...v, par } : v)}>{busy ? 'J\'enregistre…' : form === 'vendue' ? 'Confirmer la vente' : 'Enregistrer'}</Btn>
    </> : <Btn variant="primary" onClick={() => open(main[0])} style={{ flex: 1 }}>{main[1]}</Btn>}>
      {err && <Panel><div role="alert" style={{ color: T.bad, fontSize: 14 }}>{err}</div></Panel>}
      {form === 'achetee' && <><Field label="Prix payé (€)">{inp('achat')}</Field>{d.shared && <Field label={`Dont payé par ${A} (€)`} hint="Vide ou 0 = Kouider a tout payé">{inp('karim', '0')}</Field>}</>}
      {form === 'frais' && <><Field label="Pour quoi ?">{inp('label', 'Contrôle technique, pneus, nettoyage…', true)}</Field><Field label="Montant (€)">{inp('eur')}</Field>
        {d.shared && <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><Pill on={par === 'kouider'} onClick={() => setPar('kouider')}>Payé par Kouider</Pill><Pill on={par === 'karim'} onClick={() => setPar('karim')}>Payé par {A}</Pill></div>}</>}
      {form === 'en_vente' && <Field label="Prix affiché (€)" hint={num(v['prix'] ?? '') != null ? `Bénéfice si tu la vends à ce prix : ${money(num(v['prix']!)! - m.cout)}` : `Coût total : ${money(m.cout)}`}>{inp('prix')}</Field>}
      {form === 'vendue' && <><Field label="Prix reçu (€)">{inp('vendu')}</Field>
        {margin != null && <Panel><Line strong l={margin >= 0 ? 'Bénéfice' : 'Perte'} v={money(Math.abs(margin))} col={margin >= 0 ? T.ok : T.bad} /><div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45 }}>{margin > 0 ? `Noté dans l'argent${d.shared ? ` et partagé en deux avec ${A}` : ''}. On ne peut pas revenir en arrière ici.` : 'Pas notée dans l\'argent. On ne peut pas revenir en arrière ici.'}</div></Panel>}</>}

      {!form && <>
        {d.partie && d.etat === 'a_voir' && <Panel><Warn l={['L\'annonce a disparu : la voiture est sans doute vendue.']} /></Panel>}
        {d.plan && left && <Panel title="Ce que dit l'analyse"><Line strong l="Ne paie pas plus de" v={money(d.plan.max)} />{d.demande != null && <Line l={d.avant ? `Prix demandé (avant ${money(d.avant)})` : 'Prix demandé'} v={money(d.demande)} />}<Line l="Affiche-la ensuite à" v={money(d.plan.affiche)} /><Line l="Frais et réparations prévus" v={money(d.plan.frais + d.plan.rep)} /><Line l="Temps pour vendre" v={`≈ ${d.plan.jours} jours`} /></Panel>}
        {d.plan && !left && <Panel title="Prévu et réel"><Line l="Prix conseillé" v={`${money(d.plan.affiche)}, jusqu'à ${money(d.plan.resale)}`} /><Line l="Frais prévus" v={money(d.plan.frais + d.plan.rep)} /><Line l="Frais notés" v={money(d.frais.reduce((z, x) => z + x.eur, 0))} /><Line l="Bénéfice prévu au départ" v={money(d.plan.profit)} /></Panel>}
        {d.achat != null && <Panel title="L'argent">
          <Line l="Achat" v={money(d.achat)} />{d.frais.map(x => <div key={x.id} style={{ display: 'flex', alignItems: 'center' }}><div style={{ flex: 1 }}><Line l={d.shared ? `${x.label} (${x.par === 'karim' ? A : 'Kouider'})` : x.label} v={money(x.eur)} /></div>{!done && <button aria-label={`Retirer ${x.label}`} onClick={() => void act('frais_retirer', { frais: x.id })} style={{ width: 40, height: 40, marginRight: -10, border: 'none', background: 'none', color: T.faint, cursor: 'pointer' }}><Icon name="x" size={15} /></button>}</div>)}
          <div style={{ borderTop: '1px solid var(--dz-line)', marginTop: 4, paddingTop: 4 }}><Line strong l="Coût total" v={money(m.cout)} />{(d.vendu ?? d.prix) != null && <Line l={done ? 'Vendue' : 'Prix affiché'} v={money(d.vendu ?? d.prix)} />}{(m.gain ?? m.prevu) != null && <Line strong l={m.gain != null ? (m.gain < 0 ? 'Perte' : 'Bénéfice') : 'Bénéfice prévu'} v={money(m.gain ?? m.prevu)} col={(m.gain ?? m.prevu)! > 0 ? T.ok : T.bad} />}</div>
        </Panel>}
        {d.shared && d.achat != null && <Panel title={`Entre Kouider et ${A}`}>
          <Line l="Kouider a payé" v={money(m.paye.kouider)} /><Line l={`${A} a payé`} v={money(m.paye.karim)} />
          {m.rendre ? <div style={{ borderTop: '1px solid var(--dz-line)', marginTop: 4, paddingTop: 4 }}><Line strong l="Kouider reprend" v={money(m.rendre.kouider)} /><Line strong l={`${A} reprend`} v={money(m.rendre.karim)} /><div style={{ fontSize: 12.5, color: T.muted, marginTop: 4 }}>Chacun reprend ce qu'il a payé, plus la moitié du bénéfice.</div></div>
            : (m.gain ?? m.prevu ?? 0) < 0 ? <div style={{ fontSize: 13, color: T.muted, marginTop: 4 }}>Perte : décidez ensemble comment la partager.</div> : null}
        </Panel>}
        {left && <List title={`À contrôler sur place (${d.checks?.length ?? 0}/${data.checks.length})`}>{data.checks.map(c => { const on = d.checks?.includes(c.id);
          return <Item key={c.id} title={<span style={{ whiteSpace: 'normal', fontSize: 14, lineHeight: 1.4 }}>{c.label}</span>} onClick={() => void act('check', { check: c.id })} right={<span aria-label={on ? 'Contrôlé' : 'À contrôler'} style={{ width: 24, height: 24, borderRadius: 12, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1.5px solid ${on ? T.ok : T.faint}`, background: on ? T.ok : 'transparent', color: '#fff' }}>{on && <Icon name="check" size={14} />}</span>} />; })}</List>}
        <List>{[
          ...(wait ? [<Item key="w" icon="shield" color="#f59e0b" title={`Ajouter l'assurance : ${money(wait)}`} sub={`${m.jours} jours d'attente, pas encore comptés`} onClick={() => void act('frais', { eur: wait, label: `Assurance et taxe (${m.jours} j)`, par: data.me })} chevron />] : []),
          ...(!done && d.achat != null ? [<Item key="f" icon="receipt" color="#f59e0b" title="Ajouter des frais" sub="Contrôle technique, réparation, nettoyage" onClick={() => open('frais')} chevron />] : []),
          ...(!done && !left ? [<Item key="a" icon="edit" color="#3d6bff" title="Corriger le prix d'achat" onClick={() => open('achetee')} chevron />] : []),
          ...(d.etat === 'en_vente' ? [<Item key="p" icon="tag" color="#f97316" title="Changer le prix affiché" onClick={() => open('en_vente')} chevron />] : d.etat === 'achetee' ? [<Item key="v" icon="check" color="#12b76a" title="Déjà vendue" onClick={() => open('vendue')} chevron />] : []),
          ...(d.url ? [<Item key="u" icon="link" color="#0ea5e9" title="Voir l'annonce" onClick={() => window.open(d.url, '_blank', 'noopener')} chevron />] : []),
          ...(!done && data.associe && data.me === 'kouider' ? [<Item key="s" icon="handshake" color="#8b5cf6" title={d.solo ? 'À moi seul' : `Partagée avec ${A}`} sub="Touche pour changer" onClick={() => void act('solo', { solo: !d.solo })} />] : []),
          ...(d.etat === 'a_voir' ? [<Item key="l" icon="x" color="#94a3b8" title="Je la laisse" onClick={() => void act('laissee', {}, true)} />] : []),
          ...(!done ? [<Item key="d" icon="trash" color={T.bad} title="Supprimer" onClick={async () => { if ((await askOk(`Supprimer ${d.title} et ses montants ?`))) void act('supprimer', {}, true); }} />] : []),
        ]}</List>
      </>}
    </Sheet>
  );
}

function AddSheet({ associe, me, onClose, onDone }: { associe: string | null; me: Who; onClose: () => void; onDone: (id: string, m: string) => Promise<void> }) {
  const [v, setV] = useState({ title: '', demande: '', url: '' }), [solo, setSolo] = useState(true), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(''); try { const r = await post<{ message: string; deal: Deal }>('/deals', { ...v, solo }); await onDone(r.deal.id, r.message); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return <Sheet title="Ajouter une voiture" subtitle="Trouvée ailleurs, ou par quelqu'un" onClose={onClose} footer={<Btn variant="primary" disabled={busy || !v.title.trim()} onClick={() => void save()} style={{ flex: 1 }}>{busy ? 'J\'enregistre…' : 'Ajouter'}</Btn>}>
    {err && <Panel><div role="alert" style={{ color: T.bad, fontSize: 14 }}>{err}</div></Panel>}
    <Field label="Voiture"><input value={v.title} onChange={e => setV({ ...v, title: e.target.value })} placeholder="Toyota Yaris 2010" style={inputStyle} /></Field>
    <Field label="Prix demandé (€)"><input value={v.demande} onChange={e => setV({ ...v, demande: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>
    <Field label="Lien de l'annonce (facultatif)"><input value={v.url} onChange={e => setV({ ...v, url: e.target.value })} placeholder="https://…" style={inputStyle} /></Field>
    {associe && me === 'kouider' && <div style={{ display: 'flex', gap: 8 }}><Pill on={!solo} onClick={() => setSolo(false)}>Avec {associe}</Pill><Pill on={solo} onClick={() => setSolo(true)}>À moi seul</Pill></div>}
  </Sheet>;
}

function CfgSheet({ cfg, onClose, onSaved }: { cfg: Cfg; onClose: () => void; onSaved: () => Promise<void> }) {
  const [c, setC] = useState(cfg), [add, setAdd] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [n, setN] = useState<Record<string, string>>({ budget: String(cfg.budget), minProfit: String(cfg.minProfit), frais: String(cfg.frais), kmMax: String(cfg.kmMax), yearMin: String(cfg.yearMin), assurance: String(cfg.assurance) });
  const save = async () => { const models = add.trim() ? [...c.models, add.trim()] : c.models; setBusy(true); setErr(''); try { await post('/cfg', { ...Object.fromEntries(Object.entries(n).map(([k, x]) => [k, num(x)])), alerts: c.alerts, garde: c.garde, models }); await onSaved(); } catch (e) { setErr(errText(e)); setBusy(false); } };
  const f = (k: string, label: string, hint?: string) => <Field label={label} hint={hint}><input value={n[k]} onChange={e => setN({ ...n, [k]: e.target.value })} inputMode="numeric" style={inputStyle} /></Field>;
  return <Sheet title="Ce que je cherche" onClose={onClose} footer={<Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 1 }}>{busy ? 'J\'enregistre…' : 'Enregistrer'}</Btn>}>
    {err && <Panel><div role="alert" style={{ color: T.bad, fontSize: 14 }}>{err}</div></Panel>}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('budget', 'Prix maximum (€)')}{f('minProfit', 'Bénéfice net voulu (€)')}{f('kmMax', 'Km maximum')}{f('yearMin', 'Année minimum')}</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8 }}>En attendant de la vendre, je la gare</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}><Pill on={c.garde === 'rue'} onClick={() => setC({ ...c, garde: 'rue' })}>Dans la rue</Pill><Pill on={c.garde === 'prive'} onClick={() => setC({ ...c, garde: 'prive' })}>Sur un terrain privé</Pill></div>
    <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, marginBottom: 14 }}>{c.garde === 'rue' ? 'Je compte la plaque, la taxe et l\'assurance.' : 'Pas de plaque ni d\'assurance, mais je compte le transport sur plateau.'}</div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{c.garde === 'rue' && f('assurance', 'Assurance par mois (€)')}{f('frais', 'Réserve imprévus (€)')}</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8 }}>Modèles (touche pour enlever)</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{c.models.map(m => <Pill key={m} on onClick={() => setC({ ...c, models: c.models.filter(x => x !== m) })}>{m} ×</Pill>)}</div>
    <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><input value={add} onChange={e => setAdd(e.target.value)} placeholder="Marque et modèle" style={{ ...inputStyle, flex: 1, minWidth: 0 }} /><Btn disabled={!add.trim()} onClick={() => { setC({ ...c, models: [...c.models, add.trim()] }); setAdd(''); }}>Ajouter</Btn></div>
    <List><Item icon="bell" color="#f97316" title="Chercher tout seul" sub={<>4 fois par jour. Les nouvelles affaires vont dans le message groupé.</>} right={<Toggle on={c.alerts} onChange={() => setC({ ...c, alerts: !c.alerts })} />} /></List>
  </Sheet>;
}

function Calc({ cfg, associe }: { cfg: Cfg; associe: string | null }) {
  const [v, setV] = useState({ achat: '', frais: String(cfg.frais + 151 + (cfg.garde === 'rue' ? 130 + cfg.assurance + 10 : 150)), vente: '', lui: '' });
  const a = num(v.achat), fr = num(v.frais) ?? 0, s = num(v.vente), lui = Math.min(num(v.lui) ?? 0, a ?? 0), g = a != null && s != null ? s - a - fr : null;
  const f = (k: keyof typeof v, label: string) => <Field label={label}><input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} inputMode="decimal" style={inputStyle} /></Field>;
  return <>
    <Panel title="Avant d'acheter"><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('vente', 'Revente (€)')}{f('frais', 'Frais (€)')}{f('achat', 'Prix payé (€)')}{associe && f('lui', `Payé par ${associe} (€)`)}</div></Panel>
    {s != null && <Panel title="Résultat">
      <Line strong l="Ne paie pas plus de" v={money(Math.max(0, s - fr - cfg.minProfit))} /><div style={{ fontSize: 12.5, color: T.muted, marginBottom: 6 }}>Pour garder {money(cfg.minProfit)} de bénéfice.</div>
      {g != null && <Line strong l={g >= 0 ? 'Bénéfice' : 'Perte'} v={money(Math.abs(g))} col={g > 0 ? T.ok : T.bad} />}
      {g != null && a != null && a + fr > 0 && <Line l="Pour 100 € mis" v={`${g >= 0 ? '+' : '−'}${money(Math.abs(Math.round(g / (a + fr) * 100)))}`} />}
      {associe && g != null && g > 0 && <div style={{ borderTop: '1px solid var(--dz-line)', marginTop: 4, paddingTop: 4 }}><Line l="Kouider reprend" v={money(a! - lui + fr + g / 2)} /><Line l={`${associe} reprend`} v={money(lui + g / 2)} /><div style={{ fontSize: 12.5, color: T.muted }}>Frais payés par Kouider dans ce calcul.</div></div>}
    </Panel>}
  </>;
}
