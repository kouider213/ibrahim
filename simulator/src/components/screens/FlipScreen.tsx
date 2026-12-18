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
  est: { resale: number; n: number; sure: boolean; frais: number; profit: number; max: number }; flags: string[]; care: string[]; seenAt: string; checked: boolean; good: boolean; offer: number; messages: Array<{ k: string; label: string; text: string }> }
interface Deal { id: string; title: string; url?: string; year?: number | null; km?: number | null; etat: Etat; solo: boolean; shared: boolean; demande?: number; achat?: number; frais: Array<{ id: string; label: string; eur: number; par: Who; d: string }>; prix?: number; vendu?: number; checks?: string[]; note?: string;
  math: { cout: number; gain: number | null; prevu: number | null; paye: Record<Who, number>; parts: Record<Who, number> | null; rendre: Record<Who, number> | null; jours: number | null } }
interface Cfg { budget: number; kmMax: number; yearMin: number; frais: number; minProfit: number; alerts: boolean; models: string[] }
interface Data { cfg: Cfg; at: string | null; looked: number; notes: string[]; scanning: boolean; offers: Offer[]; deals: Deal[]; checks: Array<{ id: string; label: string }>; me: Who; associe: string | null; total: { vendues: number; gain: number; moyen: number | null; jours: number | null; bloque: number } }

const ETAT: Record<Etat, { label: string; col: string }> = { a_voir: { label: 'À voir', col: '#3d6bff' }, achetee: { label: 'Achetée', col: '#f59e0b' }, en_vente: { label: 'En vente', col: '#f97316' }, vendue: { label: 'Vendue', col: '#12b76a' }, laissee: { label: 'Laissée', col: '#94a3b8' } };
const num = (s: string) => { const n = Number(s.replace(/\s|€/g, '').replace(',', '.')); return s.trim() && Number.isFinite(n) ? n : null; };
const km = (n?: number | null) => (n ? `${n.toLocaleString('fr-FR')} km` : 'km ?');
const site = (s: string) => (s === 'autoscout24' ? 'AutoScout24' : '2ememain');
const ago = (iso: string) => { const h = (Date.now() - Date.parse(iso)) / 3600_000; return h < 1 ? 'il y a moins d\'une heure' : h < 24 ? `il y a ${Math.floor(h)} h` : `il y a ${Math.floor(h / 24)} j`; };
const errText = (e: unknown) => {
  const raw = e instanceof Error ? e.message : String(e);
  try { const i = raw.indexOf('{'); if (i >= 0) return (JSON.parse(raw.slice(i)) as { error?: string }).error ?? raw; } catch { /* texte simple */ }
  return raw || 'Ça n\'a pas marché, réessaie.';
};
const post = <X,>(p: string, b: unknown = {}) => apiFetch<X>(`/api/flip${p}`, { method: 'POST', body: JSON.stringify(b) });
const Warn = ({ l, col = T.warn }: { l: string[]; col?: string }) => l.length ? <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>{l.map(x => <div key={x} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.4, color: T.text }}><span style={{ color: col, flexShrink: 0, marginTop: 1 }}><Icon name="alert" size={15} /></span>{x}</div>)}</div> : null;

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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: string) => { if (timer.current) clearTimeout(timer.current); setToast(t); timer.current = setTimeout(() => setToast(''), 3200); }, []);
  const load = useCallback(async () => { try { setD(await apiFetch<Data>('/api/flip')); setErr(''); } catch (e) { setErr(errText(e)); } }, []);
  useEffect(() => { void load(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [load]);
  // Recherche en cours : on regarde toutes les 8 s si elle est finie
  useEffect(() => { if (!d?.scanning) return; const t = setInterval(() => void load(), 8000); return () => clearInterval(t); }, [d?.scanning, load]);

  const scan = async () => { try { await post('/scan'); setD(x => x && { ...x, scanning: true }); } catch (e) { say(`❌ ${errText(e)}`); } };
  const hide = async (o: Offer) => { try { await post('/hide', { id: o.id }); setD(x => x && { ...x, offers: x.offers.filter(y => y.id !== o.id) }); setOffer(null); say('Retirée de la liste'); } catch (e) { say(`❌ ${errText(e)}`); } };
  const follow = async (o: Offer) => { try { const r = await post<{ message: string; deal: Deal }>('/deals', { offer: o.id }); setOffer(null); await load(); setTab('voitures'); setDealId(r.deal.id); say(r.message); } catch (e) { say(`❌ ${errText(e)}`); } };

  const good = useMemo(() => d?.offers.filter(o => o.good) ?? [], [d]);
  const rest = useMemo(() => d?.offers.filter(o => !o.good) ?? [], [d]);
  const deal = d?.deals.find(x => x.id === dealId) ?? null;
  const row = (o: Offer) => (
    <Item key={o.id} onClick={() => setOffer(o)}
      lead={o.img ? <img src={o.img} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: 72, height: 54, borderRadius: 12, objectFit: 'cover', flexShrink: 0, background: 'var(--dz-line)' }} /> : undefined} icon="car" color="#f97316"
      title={`${o.model} ${o.year ?? ''}`} sub={<>{money(o.price)}{o.start ? ' (départ)' : ''} · {km(o.km)}<br />{o.flags[0] ? <span style={{ color: T.bad }}>{o.flags[0]}</span> : `${site(o.site)} · ${o.city || 'ville non dite'}`}</>}
      value={`≈ ${money(o.est.profit)}`} valueColor={o.good ? T.ok : T.muted} valueSub="à gagner" />
  );

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="AutoScout24 et 2ememain" title="Achat-revente" compact subtitle={d ? (d.scanning ? 'Recherche en cours, 1 à 4 minutes' : d.at ? `${d.looked} annonces regardées ${ago(d.at)}` : 'Aucune recherche encore faite') : 'Voitures pas chères à revendre'}
        right={<div style={{ display: 'flex', gap: 8 }}>{d?.me === 'kouider' && <HeadBtn icon="⚙️" label="Réglages de la recherche" onClick={() => setCfgOpen(true)} />}<HeadBtn icon="↻" label="Relancer la recherche" busy={!!d?.scanning} onClick={() => { if (!d?.scanning) void scan(); }} /></div>} />
      {d && <Tabs<'affaires' | 'voitures' | 'calcul'> items={[{ id: 'affaires', label: 'À saisir', count: good.length }, { id: 'voitures', label: d.associe ? 'Nos voitures' : 'Mes voitures', count: d.deals.filter(x => x.etat !== 'laissee').length }, { id: 'calcul', label: 'Calcul' }]} value={tab} onChange={setTab} />}
    </>}>
      {err && !d ? <Empty icon="⚠️" title="Page indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !d ? <SkeletonCards count={6} height={78} /> : tab === 'affaires' ? <>
        {d.notes.length > 0 && <Panel><Warn l={d.notes} /></Panel>}
        {good.length ? <List title="Les meilleures">{good.map(row)}</List>
          : <Empty icon="🚘" title={d.scanning ? 'Je cherche…' : 'Pas de vraie bonne affaire'} text={d.scanning ? 'Je compare les prix des deux sites. Tu peux quitter la page.' : `Rien ne laisse ${money(d.cfg.minProfit)} de bénéfice sans défaut annoncé. Je regarde 4 fois par jour.`} action={!d.scanning && !d.at ? <Btn variant="primary" onClick={() => void scan()}>Chercher maintenant</Btn> : undefined} />}
        {rest.length > 0 && <List title={`À vérifier (${rest.length})`}>{(all ? rest : rest.slice(0, 6)).map(row)}</List>}
        {rest.length > 6 && <Btn onClick={() => setAll(x => !x)} style={{ width: '100%', marginBottom: 12 }}>{all ? 'Voir moins' : `Voir les ${rest.length - 6} autres`}</Btn>}
        {d.offers.length > 0 && <p style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.5, margin: '4px 4px 16px' }}>Bénéfice estimé d'après les prix demandés dans des annonces semblables, moins {money(d.cfg.frais)} de frais. Une voiture moins chère a souvent une raison : va la voir avant de payer.</p>}
      </> : tab === 'voitures' ? <>
        <StatStrip items={[{ label: 'Bénéfice', value: money(d.total.gain), sub: `${d.total.vendues} vendue${d.total.vendues > 1 ? 's' : ''}`, color: d.total.gain > 0 ? T.ok : undefined }, { label: 'Argent bloqué', value: money(d.total.bloque) }, { label: 'Durée moyenne', value: d.total.jours != null ? `${d.total.jours} j` : '—' }]} />
        <div style={{ height: 12 }} />
        {(['en_vente', 'achetee', 'a_voir', 'vendue', 'laissee'] as Etat[]).map(e => { const l = d.deals.filter(x => x.etat === e); return l.length ? <List key={e} title={ETAT[e].label}>{l.map(x => { const g = x.math.gain ?? x.math.prevu;
          return <Item key={x.id} icon="car" color={ETAT[e].col} title={x.title} onClick={() => setDealId(x.id)} sub={[x.achat != null ? `coût ${money(x.math.cout)}` : x.demande != null ? `demandée ${money(x.demande)}` : 'prix à noter', x.math.jours != null ? `${x.math.jours} j` : '', x.shared ? `avec ${d.associe}` : ''].filter(Boolean).join(' · ')}
            value={g != null ? money(g) : undefined} valueSub={g != null ? (x.math.gain != null ? (g < 0 ? 'perte' : 'bénéfice') : 'prévu') : undefined} valueColor={g != null ? (g > 0 ? T.ok : T.bad) : undefined} chevron />; })}</List> : null; })}
        {!d.deals.length && <Empty icon="🔑" title="Aucune voiture suivie" text="Suis une affaire de la liste, ou ajoute une voiture que tu as trouvée toi-même." />}
        <Btn variant="primary" onClick={() => setAdding(true)} style={{ width: '100%', marginBottom: 12 }}>Ajouter une voiture</Btn>
        <Panel title="Avant la première"><div style={{ fontSize: 13.5, lineHeight: 1.5, color: T.text }}>Acheter des voitures pour les revendre régulièrement est un métier réglementé à Bruxelles : il faut être inscrit et avoir le droit d'exercer. Pose la question à un guichet d'entreprises avant d'acheter.</div></Panel>
      </> : <Calc cfg={d.cfg} associe={d.associe} />}

      {offer && d && <OfferSheet o={offer} say={say} onClose={() => setOffer(null)} onHide={() => void hide(offer)} onFollow={() => void follow(offer)} />}
      {deal && d && <DealSheet key={deal.id} d={deal} data={d} say={say} reload={load} onClose={() => setDealId(null)} />}
      {cfgOpen && d && <CfgSheet cfg={d.cfg} onClose={() => setCfgOpen(false)} onSaved={async () => { setCfgOpen(false); await load(); say('Réglages gardés. Relance la recherche pour les utiliser.'); }} />}
      {adding && d && <AddSheet associe={d.associe} me={d.me} onClose={() => setAdding(false)} onDone={async (id, m) => { setAdding(false); await load(); setDealId(id); say(m); }} />}
    </Screen>
  );
}

const Line = ({ l, v, strong, col }: { l: string; v: string; strong?: boolean; col?: string }) => <div className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0', fontSize: strong ? 16 : 14.5, fontWeight: strong ? 700 : 500, color: col ?? T.text }}><span style={{ color: strong ? T.text : T.muted, fontWeight: strong ? 700 : 500 }}>{l}</span><span>{v}</span></div>;

function OfferSheet({ o, say, onClose, onHide, onFollow }: { o: Offer; say: (t: string) => void; onClose: () => void; onHide: () => void; onFollow: () => void }) {
  const [m, setM] = useState(0);
  const copy = async () => { try { await navigator.clipboard.writeText(o.messages[m]!.text); say('Message copié'); } catch { say('❌ Copie refusée : appuie longtemps sur le texte'); } };
  return (
    <Sheet title={`${o.model} ${o.year ?? ''}`} subtitle={[km(o.km), o.fuel, o.city, o.priv ? 'particulier' : 'garage'].filter(Boolean).join(' · ')} onClose={onClose} footer={<>
      <Btn onClick={onFollow} style={{ flex: 1 }}>Je la suis</Btn><Btn variant="primary" onClick={() => window.open(o.url, '_blank', 'noopener')} style={{ flex: 1.3 }}>Voir l'annonce</Btn></>}>
      {o.img && <img src={o.img} alt={o.title} referrerPolicy="no-referrer" style={{ width: '100%', maxHeight: 210, objectFit: 'cover', borderRadius: 18, marginBottom: 12, background: 'var(--dz-line)' }} />}
      {o.flags.length > 0 && <Panel style={{ borderColor: tone(T.bad, 0.4) }} title="Défauts écrits dans l'annonce"><Warn l={o.flags.map(f => f[0]!.toUpperCase() + f.slice(1))} col={T.bad} /></Panel>}
      <Panel title="Le calcul">
        <Line l="Revente prudente" v={`≈ ${money(o.est.resale)}`} /><Line l={o.start ? 'Prix de départ' : 'Prix demandé'} v={`− ${money(o.price)}`} /><Line l="Frais prévus" v={`− ${money(o.est.frais)}`} />
        <div style={{ borderTop: '1px solid var(--dz-line)', marginTop: 4, paddingTop: 4 }}><Line strong l="À gagner" v={`≈ ${money(o.est.profit)}`} col={o.est.profit > 0 ? T.ok : T.bad} /></div>
        <div style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, marginTop: 6 }}>{o.est.n} annonces semblables comparées{o.est.sure ? '' : ' : c\'est peu, le chiffre est fragile'}. {o.checked ? 'Annonce lue en entier.' : 'Annonce pas encore lue en entier : lis-la avant d\'appeler.'}</div>
      </Panel>
      <Panel><Line strong l="Ne paie pas plus de" v={money(o.est.max)} />{o.offer > 0 && o.offer < o.price && <Line l="Première offre" v={money(o.offer)} />}<Warn l={o.care} /></Panel>
      <Panel title="Messages au vendeur">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{o.messages.map((x, i) => <Pill key={x.k} on={m === i} onClick={() => setM(i)}>{x.label}</Pill>)}</div>
        <div style={{ fontSize: 14.5, lineHeight: 1.5, userSelect: 'text' }}>{o.messages[m]!.text}</div>
        <Btn onClick={() => void copy()} style={{ width: '100%', marginTop: 12 }}>Copier</Btn>
      </Panel>
      <List>{[...(o.carpass && /^https:\/\//.test(o.carpass) ? [<Item key="cp" icon="shield" color="#12b76a" title="Voir le Car-Pass" sub="Les vrais kilomètres, relevés par les garages" onClick={() => window.open(o.carpass, '_blank', 'noopener')} chevron />] : []),
        <Item key="h" icon="x" color="#94a3b8" title="Ne plus me la montrer" onClick={onHide} />]}</List>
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
  const open = (f: NonNullable<typeof form>) => { setErr(''); setV(f === 'achetee' ? { achat: String(d.achat ?? d.demande ?? '') } : f === 'vendue' ? { vendu: String(d.prix ?? '') } : f === 'en_vente' ? { prix: String(d.prix ?? '') } : {}); setForm(f); };
  const inp = (k: string, ph = '', text = false) => <input value={v[k] ?? ''} onChange={e => setV(s => ({ ...s, [k]: e.target.value }))} placeholder={ph} inputMode={text ? undefined : 'decimal'} style={inputStyle} />;
  const A = data.associe ?? '', m = d.math, done = d.etat === 'vendue';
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
          ...(!done && d.achat != null ? [<Item key="f" icon="receipt" color="#f59e0b" title="Ajouter des frais" sub="Contrôle technique, réparation, nettoyage" onClick={() => open('frais')} chevron />] : []),
          ...(!done && !left ? [<Item key="a" icon="edit" color="#3d6bff" title="Corriger le prix d'achat" onClick={() => open('achetee')} chevron />] : []),
          ...(d.etat === 'en_vente' ? [<Item key="p" icon="tag" color="#f97316" title="Changer le prix affiché" onClick={() => open('en_vente')} chevron />] : d.etat === 'achetee' ? [<Item key="v" icon="check" color="#12b76a" title="Déjà vendue" onClick={() => open('vendue')} chevron />] : []),
          ...(d.url ? [<Item key="u" icon="link" color="#0ea5e9" title="Voir l'annonce" onClick={() => window.open(d.url, '_blank', 'noopener')} chevron />] : []),
          ...(!done && data.associe && data.me === 'kouider' ? [<Item key="s" icon="handshake" color="#8b5cf6" title={d.solo ? 'À moi seul' : `Partagée avec ${A}`} sub="Touche pour changer" onClick={() => void act('solo', { solo: !d.solo })} />] : []),
          ...(d.etat === 'a_voir' ? [<Item key="l" icon="x" color="#94a3b8" title="Je la laisse" onClick={() => void act('laissee', {}, true)} />] : []),
          ...(!done ? [<Item key="d" icon="trash" color={T.bad} title="Supprimer" onClick={() => { if (window.confirm(`Supprimer ${d.title} et ses montants ?`)) void act('supprimer', {}, true); }} />] : []),
        ]}</List>
      </>}
    </Sheet>
  );
}

function AddSheet({ associe, me, onClose, onDone }: { associe: string | null; me: Who; onClose: () => void; onDone: (id: string, m: string) => Promise<void> }) {
  const [v, setV] = useState({ title: '', demande: '', url: '' }), [solo, setSolo] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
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
  const [n, setN] = useState<Record<string, string>>({ budget: String(cfg.budget), minProfit: String(cfg.minProfit), frais: String(cfg.frais), kmMax: String(cfg.kmMax), yearMin: String(cfg.yearMin) });
  const save = async () => { const models = add.trim() ? [...c.models, add.trim()] : c.models; setBusy(true); setErr(''); try { await post('/cfg', { ...Object.fromEntries(Object.entries(n).map(([k, x]) => [k, num(x)])), alerts: c.alerts, models }); await onSaved(); } catch (e) { setErr(errText(e)); setBusy(false); } };
  const f = (k: string, label: string, hint?: string) => <Field label={label} hint={hint}><input value={n[k]} onChange={e => setN({ ...n, [k]: e.target.value })} inputMode="numeric" style={inputStyle} /></Field>;
  return <Sheet title="Ce que je cherche" onClose={onClose} footer={<Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 1 }}>{busy ? 'J\'enregistre…' : 'Enregistrer'}</Btn>}>
    {err && <Panel><div role="alert" style={{ color: T.bad, fontSize: 14 }}>{err}</div></Panel>}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{f('budget', 'Prix maximum (€)')}{f('minProfit', 'Bénéfice voulu (€)')}{f('kmMax', 'Km maximum')}{f('yearMin', 'Année minimum')}</div>
    {f('frais', 'Frais par voiture (€)', 'Contrôle technique, petites réparations, nettoyage, annonce')}
    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 8 }}>Modèles (touche pour enlever)</div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>{c.models.map(m => <Pill key={m} on onClick={() => setC({ ...c, models: c.models.filter(x => x !== m) })}>{m} ×</Pill>)}</div>
    <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}><input value={add} onChange={e => setAdd(e.target.value)} placeholder="Marque et modèle" style={{ ...inputStyle, flex: 1, minWidth: 0 }} /><Btn disabled={!add.trim()} onClick={() => { setC({ ...c, models: [...c.models, add.trim()] }); setAdd(''); }}>Ajouter</Btn></div>
    <List><Item icon="bell" color="#f97316" title="Chercher tout seul" sub={<>4 fois par jour. Les nouvelles affaires vont dans le message groupé.</>} right={<Toggle on={c.alerts} onChange={() => setC({ ...c, alerts: !c.alerts })} />} /></List>
  </Sheet>;
}

function Calc({ cfg, associe }: { cfg: Cfg; associe: string | null }) {
  const [v, setV] = useState({ achat: '', frais: String(cfg.frais), vente: '', lui: '' });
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
