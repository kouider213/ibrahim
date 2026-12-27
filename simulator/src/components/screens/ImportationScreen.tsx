import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { askOk } from '../ui/Dialog.tsx';
import { T, PageHeader, Screen, Segmented, Btn, Sheet, Field, inputStyle, Badge, Empty, HeadBtn, waLink, tone } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Pill, LinkBtn, Meter, Choice, More } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';
import { GainSheet } from './GainSheet.tsx';

// IMPORTATION (26/12, Kouider) : chaque voiture importée, de la demande à la livraison. L'étape et le lien de suivi sont vus par le client (site) ;
// les coûts, paiements, marge, bateau et papiers restent ici (/api/importation, Kouider). Calculs et alertes : serveur seulement.
type Cur = 'EUR' | 'DZD';
interface Line { id: string; label: string; amount: number; cur: Cur; paid: boolean; direct: boolean }
interface Pay { id: string; d: string; amount: number; cur: Cur; note?: string }
interface Priv { lines: Line[]; pays: Pay[]; docs: string[]; price?: number; priceCur?: Cur; company?: string; bl?: string; from?: string; to?: string; etd?: string; eta?: string; forwarder?: string; forwarderTel?: string; vin?: string; firstReg?: string; quote?: { no: string; d: string; total: number }; regime?: 'moins3' | 'ccr'; resident?: boolean | null; first3y?: boolean | null; note?: string }
interface Money { price: number | null; cost: number; margin: number | null; received: number; due: number | null; direct: number; toPay: number; noRate: boolean }
interface Order { id: string; ref: string; status: string; client: string; phone: string; brand: string; model: string; year: number | null; fuel: string; country: string; notesClient: string; budget: number | null; currency: string; priv: Priv; money: Money; alerts: Array<{ level: 'bad' | 'warn'; text: string }>; limit: string | null; track: string }
interface Rates { petit: number; gros: number; electrique: number; utilitaire: number; square?: number; service?: number; checked: string }
interface View { law?: { text: string; checked: string }; orders: Order[]; totals: { active: number; sea: number; due: number; margin: number; alerts: number }; rates: Rates; euro: { square: number | null; official: number | null }; docs: Array<{ k: string; label: string; hint?: string }>; stages: Array<{ k: string; label: string }> }
interface Calc { base: number; service: number; left: number | null; pct: number; dutyDzd: number | null; duty: number; total: number; totalDzd: number | null; square: number | null }
interface Check { ok: boolean | null; lines: string[]; limit: string | null; calc: Calc | null }
type Engine = 'petit' | 'gros' | 'electrique' | 'utilitaire';
const ENG: Array<[Engine, string]> = [['petit', 'Jusqu\'à 1,8 L'], ['gros', 'Plus de 1,8 L'], ['electrique', 'Électrique'], ['utilitaire', 'Utilitaire']];
const COSTS = ['Voiture', 'Transport', 'Douane', 'Transitaire', 'Assurance', 'Contrôle', 'Autre'];
const FUEL = ['essence', 'hybride', 'électrique', 'diesel'];
/** Ce qu'il reste sur son prix après le transport (son prix comprend transport, papiers et bénéfice). */
const leftOf = (service: unknown, transport: unknown) => { const n = (v: unknown) => Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')) || 0, s = n(service), t = n(transport); return s ? ` Il te reste environ ${(s - t).toLocaleString('fr-FR')} € après le transport, avant les papiers.` : ''; };
const e0 = (n: number | null) => (n == null ? 'À noter' : `${n.toLocaleString('fr-FR')} €`);
const am = (n: number, c: Cur) => `${n.toLocaleString('fr-FR')} ${c === 'EUR' ? '€' : 'DA'}`;
const fr = (d?: string) => (d ? d.split('-').reverse().join('/') : '');
const name = (o: Order) => [o.brand, o.model, o.year].filter(Boolean).join(' ') || 'Voiture à trouver';
const colOf = (s: string) => (s === 'DELIVERED' ? T.ok : s === 'CANCELLED' ? T.muted : ['SHIPPING', 'CUSTOMS'].includes(s) ? T.violet : T.accent);
const closed = (o: Order) => ['DELIVERED', 'CANCELLED'].includes(o.status);
const two = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 10 } as const, wrap = { display: 'flex', gap: 8, flexWrap: 'wrap' } as const;
// Ce qu'il y a à faire maintenant, selon l'étape (la barre montre où en est la voiture)
const NEXT: Record<string, string> = { REQUESTED: 'Vérifie ses droits, puis fais le devis', SEARCHING: 'Trouve la voiture et contrôle les papiers', FOUND: 'Fais valider le devis avant de payer', PURCHASED: 'Réserve le bateau', SHIPPING: 'Prépare les papiers pour la douane', CUSTOMS: 'Suis le transitaire', READY: 'Organise la remise des clés', DELIVERED: 'Livrée au client' };
const PATH = ['REQUESTED', 'SEARCHING', 'FOUND', 'PURCHASED', 'SHIPPING', 'CUSTOMS', 'READY', 'DELIVERED'];
const Track = ({ s }: { s: string }) => <span aria-hidden style={{ display: 'flex', gap: 3, marginTop: 8 }}>{PATH.map((k, i) => <span key={k} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= PATH.indexOf(s) ? colOf(s) : T.line }} />)}</span>;
type F = Record<string, string>;
type Pop = { k: 'new' | 'line' | 'pay' | 'car' | 'ship' | 'price' | 'rates' | 'msg' | 'quote'; f: F; id?: string; paid?: boolean; direct?: boolean; cur?: Cur };

export default function ImportationScreen() {
  const [v, setV] = useState<View | null>(null), [err, setErr] = useState(''), [toast, setToast] = useState(''), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'live' | 'check' | 'calc' | 'rules'>('live'), [done, setDone] = useState(false), [openId, setOpenId] = useState(''), [pop, setPop] = useState<Pop | null>(null), [gain, setGain] = useState<Order | null>(null);
  const [c, setC] = useState<{ price: string; transport: string; service: string; engine: Engine }>({ price: '', transport: '1200', service: '', engine: 'petit' }), [r, setR] = useState<Calc | null>(null);
  const [a, setA] = useState<{ carburant: string; reg: string; resident: boolean | null; first3y: boolean | null; ccr: boolean; price: string }>({ carburant: 'essence', reg: '', resident: null, first3y: null, ccr: false, price: '' }), [chk, setChk] = useState<Check | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const say = (t: string) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 3000); };
  const load = useCallback(async () => { try { setV(await apiFetch<View>('/api/importation')); setErr(''); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  useEffect(() => {
    if (!c.price.trim()) { setR(null); return; }
    let on = true; const t = setTimeout(() => { apiFetch<Calc>('/api/importation/calc', { method: 'POST', body: JSON.stringify(c) }).then(x => on && setR(x)).catch(() => on && setR(null)); }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [c, v?.rates]);
  const call = async (path: string, method: string, body: unknown, ok = 'Enregistré') => {
    setBusy(true);
    try { setV(await apiFetch<View>(`/api/importation${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })); setPop(null); say(ok); return true; }
    catch (e) { say(errMsg(e)); return false; } finally { setBusy(false); }
  };
  const o = v?.orders.find(x => x.id === openId), p = o?.priv;
  const f = pop?.f ?? {}, set = (x: F) => setPop(q => (q ? { ...q, f: { ...q.f, ...x } } : q));
  const inp = (k: string, label: string, ph = '', mode?: 'decimal' | 'numeric' | 'tel' | 'email', hint?: string) => <Field label={label} hint={hint}><input style={inputStyle} inputMode={mode} value={f[k] ?? ''} placeholder={ph} onChange={x => set({ [k]: x.target.value })} /></Field>;
  const curPick = <Field label="Monnaie"><div style={wrap}>{(['EUR', 'DZD'] as const).map(x => <Pill key={x} on={(pop?.cur ?? 'EUR') === x} onClick={() => setPop(q => q && { ...q, cur: x })}>{x === 'EUR' ? 'Euros' : 'Dinars'}</Pill>)}</div></Field>;
  const stage = async (k: string) => { if (!o || k === o.status) return; const l = v!.stages.find(s => s.k === k)!.label; if (await askOk(`Passer à « ${l} » ? Le client le voit sur sa page de suivi${k === 'CANCELLED' ? '.' : ' et reçoit un email s\'il en a donné un.'}`, { ok: 'Changer', danger: k === 'CANCELLED' })) await call(`/${o.id}`, 'PUT', { pub: { status: k } }, `Étape : ${l}`); };
  const message = async (k = '') => { if (!o) return; try { setPop({ k: 'msg', f: { t: (await apiFetch<{ text: string }>(`/api/importation/${o.id}/message${k ? `?k=${k}` : ''}`)).text } }); } catch (e) { say(errMsg(e)); } };
  const upA = (x: Partial<typeof a>) => { setA(q => ({ ...q, ...x })); setChk(null); };
  const verify = async () => { setBusy(true); try { setChk(await apiFetch<Check>('/api/importation/check', { method: 'POST', body: JSON.stringify({ carburant: a.carburant, mise_en_circulation: a.reg, regime: a.ccr ? 'ccr' : 'moins3', resident: a.resident ?? undefined, pas_importe_3ans: a.first3y ?? undefined, price: a.price, transport: c.transport, engine: c.engine }) })); } catch (e) { say(errMsg(e)); } finally { setBusy(false); } };
  const openQuote = (x: F = {}) => setPop({ k: 'quote', f: { prix: a.price || c.price, transport: c.transport, service: c.service || (v?.rates.service ? String(v.rates.service) : ''), moteur: c.engine, regime: a.ccr ? 'ccr' : 'moins3', ...x } });
  const sendQuote = async () => { setBusy(true); try { await apiFetch('/api/importation/quote', { method: 'POST', body: JSON.stringify(f) }); setPop(null); void load(); say('Devis envoyé sur ton Telegram'); } catch (e) { say(errMsg(e)); } finally { setBusy(false); } };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); say('Copié'); } catch { say('Copie impossible'); } };
  const save = () => {
    if (!pop) return; const { k, id } = pop;
    if (k === 'new') return void call('', 'POST', f, 'Dossier créé');
    if (k === 'quote') return void sendQuote();
    if (k === 'rates') return void call('/rates', 'PUT', f, 'Taux enregistrés');
    if (!o) return;
    if (k === 'line') return void call(`/${o.id}/line`, 'POST', { id, label: f['label'], amount: f['amount'], cur: pop.cur, paid: !!pop.paid, direct: !!pop.direct });
    if (k === 'pay') return void call(`/${o.id}/pay`, 'POST', { amount: f['amount'], d: f['d'], note: f['note'], cur: pop.cur }, 'Paiement noté');
    if (k === 'price') return void call(`/${o.id}`, 'PUT', { price: f['price'], priceCur: pop.cur });
    if (k === 'ship') return void call(`/${o.id}`, 'PUT', f);
    if (k === 'car') { const { firstReg, vin, ...pub } = f; return void call(`/${o.id}`, 'PUT', { firstReg, vin, pub }); }
  };
  const yes = (k: 'resident' | 'first3y', q: string) => <Field label={q}><div style={wrap}>{([[true, 'Oui'], [false, 'Non']] as const).map(([x, l]) => <Pill key={l} on={p?.[k] === x} onClick={() => void call(`/${o!.id}`, 'PUT', { [k]: p?.[k] === x ? null : x })}>{l}</Pill>)}</div></Field>;
  const al = (a: { level: string; text: string }, i: number) => <div key={i} style={{ display: 'flex', gap: 9, fontSize: 13.5, lineHeight: 1.45, color: a.level === 'bad' ? T.bad : T.warn, padding: '5px 0' }}><Icon name="alert" size={15} style={{ marginTop: 2, flexShrink: 0 }} /><span>{a.text}</span></div>;

  const header = <PageHeader title="Importation" compact subtitle="De la demande à la livraison" right={<HeadBtn icon="＋" label="Nouveau dossier" onClick={() => setPop({ k: 'new', f: {} })} />} />;
  if (err && !v) return <Screen header={header}><Empty icon="⚠️" title="Chargement impossible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /></Screen>;
  if (!v) return <Screen header={header}><SkeletonCards /></Screen>;
  const shown = v.orders.filter(x => closed(x) === done);

  return <Screen toast={toast} header={header}>
    <Segmented gap={14} value={tab} onChange={setTab} items={[{ id: 'live', label: 'Dossiers', count: v.totals.active || undefined }, { id: 'check', label: 'Vérifier' }, { id: 'calc', label: 'Calculer' }, { id: 'rules', label: 'Règles' }]} />

    {tab === 'live' && <>
      {!!v.orders.length && <StatStrip items={[{ label: 'En cours', value: v.totals.active, sub: v.totals.sea ? `${v.totals.sea} en route` : 'aucune en route' }, { label: 'À encaisser', value: e0(v.totals.due), color: v.totals.due ? T.warn : undefined }, { label: 'Marge prévue', value: e0(v.totals.margin), color: v.totals.margin < 0 ? T.bad : v.totals.margin ? T.ok : undefined }]} />}
      {v.orders.some(closed) && <div style={{ ...wrap, marginBottom: 12 }}><Pill on={!done} onClick={() => setDone(false)}>En cours</Pill><Pill on={done} onClick={() => setDone(true)}>Terminés</Pill></div>}
      {!shown.length ? <Empty icon="🚢" title={done ? 'Aucun dossier terminé' : 'Aucune importation en cours'} text="Les demandes envoyées depuis le site arrivent ici toutes seules." action={<Btn variant="primary" onClick={() => setPop({ k: 'new', f: {} })}>Nouveau dossier</Btn>} />
        : <List>{shown.map(x => <Item key={x.id} icon="ship" color={colOf(x.status)} title={<span style={{ whiteSpace: 'normal' }}>{name(x)}</span>} chevron onClick={() => setOpenId(x.id)}
          sub={<><span style={x.alerts.length ? { color: x.alerts[0]!.level === 'bad' ? T.bad : T.warn } : undefined}>{x.alerts.length ? x.alerts[0]!.text : closed(x) ? x.client : `${x.client} · ${x.priv.eta ? `arrivée le ${fr(x.priv.eta)}` : NEXT[x.status]}`}</span>{!closed(x) && <Track s={x.status} />}</>}
          right={<Badge color={colOf(x.status)}>{v.stages.find(s => s.k === x.status)?.label ?? x.status}</Badge>} />)}</List>}
    </>}

    {tab === 'check' && <>
      <Panel title="Vérifier une annonce avant de payer">
        <Field label="Le client"><div style={wrap}><Pill on={!a.ccr} onClick={() => upA({ ccr: false })}>Réside en Algérie</Pill><Pill on={a.ccr} onClick={() => upA({ ccr: true })}>Retour définitif</Pill></div></Field>
        {!a.ccr && <>
          <Field label="Tu as vérifié qu'il réside en Algérie ?"><div style={wrap}><Pill on={a.resident === true} onClick={() => upA({ resident: true })}>Oui</Pill><Pill on={a.resident === false} onClick={() => upA({ resident: false })}>Non</Pill></div></Field>
          <Field label="Il a déjà importé une voiture depuis 3 ans ?"><div style={wrap}><Pill on={a.first3y === true} onClick={() => upA({ first3y: true })}>Non</Pill><Pill on={a.first3y === false} onClick={() => upA({ first3y: false })}>Oui</Pill></div></Field>
        </>}
        <Field label="Carburant"><div style={wrap}>{FUEL.map(x => <Pill key={x} on={a.carburant === x} onClick={() => upA({ carburant: x })}>{x[0]!.toUpperCase() + x.slice(1)}</Pill>)}</div></Field>
        <Field label="Moteur"><div style={wrap}>{ENG.map(([k, l]) => <Pill key={k} on={c.engine === k} onClick={() => { setC({ ...c, engine: k }); setChk(null); }}>{l}</Pill>)}</div></Field>
        <div style={two}><Field label="1re immatriculation"><input style={inputStyle} inputMode="numeric" value={a.reg} placeholder="JJ/MM/AAAA" onChange={x => upA({ reg: x.target.value.replace(/[^\d/]/g, '').replace(/^(\d{2})(\d)/, '$1/$2').replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2').slice(0, 10) })} /></Field><Field label="Prix, en €"><input style={inputStyle} inputMode="decimal" value={a.price} placeholder="15000" onChange={x => upA({ price: x.target.value })} /></Field></div>
        <Btn variant="primary" disabled={busy} style={{ width: '100%' }} onClick={() => void verify()}>{busy ? 'Vérification…' : 'Vérifier'}</Btn>
      </Panel>
      {chk && (() => { const col = chk.ok === true ? T.ok : chk.ok === false ? T.bad : T.warn; return <div aria-live="polite" style={{ background: tone(col, 0.09), borderRadius: 16, padding: '14px 16px', marginBottom: 14 }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: col, marginBottom: 8 }}>{chk.ok === true ? 'Cette voiture peut être importée' : chk.ok === false ? 'À ne pas acheter pour ce client' : 'Il manque encore des réponses'}</div>
        {chk.lines.map((l, i) => <div key={i} style={{ display: 'flex', gap: 9, fontSize: 14, lineHeight: 1.5, padding: '3px 0' }}><span style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, marginTop: 7, background: l.startsWith('🟢') ? T.ok : l.startsWith('🔴') ? T.bad : T.warn }} /><span>{l.replace(/^\S+\s*/, '')}</span></div>)}
        {chk.calc && <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 8 }}>Rendue à Oran : environ <b>{e0(a.ccr ? chk.calc.total - chk.calc.duty : chk.calc.total)}</b>{a.ccr ? ', sans droits de douane' : `, dont ${e0(chk.calc.duty)} de douane`}, ton prix compris.</div>}
        {chk.ok !== false && <Btn style={{ width: '100%', marginTop: 12 }} onClick={() => openQuote()}>Faire le devis PDF</Btn>}
      </div>; })()}
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, padding: '0 4px' }}>La date de 1re immatriculation est sur la carte grise étrangère, case B. La cylindrée est case P.1.</div>
    </>}

    {tab === 'calc' && <>
      <Panel title="Combien elle coûte rendue à Oran">
        <div style={two}><Field label="Prix hors taxe, en €"><input style={inputStyle} inputMode="decimal" value={c.price} placeholder="15000" onChange={x => setC({ ...c, price: x.target.value })} /></Field><Field label="Transport, en €"><input style={inputStyle} inputMode="decimal" value={c.transport} onChange={x => setC({ ...c, transport: x.target.value })} /></Field></div>
        <Field label="Moteur"><div style={wrap}>{ENG.map(([k, l]) => <Pill key={k} on={c.engine === k} onClick={() => setC({ ...c, engine: k })}>{l}</Pill>)}</div></Field>
        <Field label="Ton prix, transport et papiers compris, en €"><input style={inputStyle} inputMode="decimal" value={c.service} placeholder={v.rates.service ? `${v.rates.service.toLocaleString('fr-FR')} (ton prix habituel)` : 'Ce que tu gagnes'} onChange={x => setC({ ...c, service: x.target.value })} /></Field>
      </Panel>
      {r && <><StatStrip items={[{ label: 'Total estimé', value: e0(r.total), sub: r.totalDzd ? `${r.totalDzd.toLocaleString('fr-FR')} DA` : undefined }, { label: 'Dont douane', value: e0(r.duty), sub: `${r.pct.toLocaleString('fr-FR')} %${r.dutyDzd ? `, ${r.dutyDzd.toLocaleString('fr-FR')} DA` : ''}` }]} />
        <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, padding: '0 4px 14px' }}>{r.square ? `La douane se calcule au taux officiel. En euros, je la compte au square, ${r.square} DA pour 1 €.` : 'Taux du square inconnu : la douane est comptée au taux officiel.'} C'est une estimation : la douane peut retenir une autre valeur.</div></>}
      {r && r.left != null && <div style={{ fontSize: 14, lineHeight: 1.5, padding: '0 4px 14px' }}>Sur tes {e0(r.service)}, il te reste environ <b>{e0(r.left)}</b> après le transport, avant les papiers. Ton prix fait {Math.round(r.service / Math.max(1, Number(c.price.replace(/\s/g, '').replace(',', '.'))) * 100)} % du prix de la voiture.</div>}
      {r && <Btn variant="primary" style={{ width: '100%', marginBottom: 14 }} onClick={() => openQuote({ prix: c.price, regime: 'moins3' })}>Faire le devis PDF</Btn>}
      <List title="Taux utilisés" right={<LinkBtn color={T.accent} onClick={() => setPop({ k: 'rates', f: { ...Object.fromEntries(ENG.map(([k]) => [k, String(v.rates[k])])), square: v.rates.square ? String(v.rates.square) : '', service: v.rates.service ? String(v.rates.service) : '' } })}>Modifier</LinkBtn>}>{ENG.map(([k, l]) => <Item key={k} title={l} value={`${v.rates[k].toLocaleString('fr-FR')} %`} />)}</List>
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, padding: '0 4px 12px' }}>Taux vus dans la presse, notés le {fr(v.rates.checked)}. Vérifie-les avant de donner un prix.</div>
      <Btn style={{ width: '100%' }} onClick={() => window.open('https://alces.douane.gov.dz', '_blank')}>Simulateur officiel des douanes</Btn>
    </>}

    {tab === 'rules' && <>
      {v.law && <List title={`Loi suivie chaque jour, contrôlée le ${fr(v.law.checked)}`}>{v.law.text.split('\n').filter(l => l.startsWith('• ') && !/^• \d/.test(l)).map(l => { const k = l.slice(2).lastIndexOf(' : ') + 2; return <Item key={l} title={<span style={{ whiteSpace: 'normal' }}>{l.slice(2, k)}</span>} value={l.slice(k + 3)} />; })}</List>}
      {v.law && /Derniers changements|À confirmer/.test(v.law.text) && <Panel title="Ce qui a changé"><div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{v.law.text.split('\n').filter(l => /^• \d|^🟠/.test(l)).map(l => l.replace(/^(?:•|🟠)\s*/u, '')).join('\n')}</div></Panel>}
      <Panel title="Le plus important"><div style={{ fontSize: 14.5, lineHeight: 1.6 }}>Une voiture de moins de 3 ans s'importe au nom d'un particulier, jamais au nom d'une société. Tu es donc payé pour ton accompagnement, et la voiture est au nom du client.</div></Panel>
      <List title="À vérifier avant de payer">{([['user', 'Le client', 'Il réside en Algérie et n\'a pas importé de voiture depuis 3 ans.'], ['calendar', 'L\'âge', 'Moins de 3 ans, de la 1re immatriculation à la déclaration en douane.'], ['droplet', 'Le moteur', 'Essence, hybride ou électrique. Pas de diesel.'], ['file', 'Les papiers', 'Facture au nom du client et document de bon état de moins de 3 mois.'], ['lock', 'La revente', 'Encadrée pendant 36 mois après la douane.'], ['plane', 'Retour définitif', 'Le CCR est un autre régime : moins de 5 ans, avec ses propres conditions.'], ['globe', 'Depuis la Chine', 'Il faut passer par un exportateur autorisé.']] as const).map(([i, t, s]) => <Item key={t} icon={i} color={T.accent} title={t} sub={<span style={{ whiteSpace: 'normal' }}>{s}</span>} />)}</List>
      <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, padding: '0 4px' }}>Le site, tes devis et cette page changent ensemble quand la loi change, et tu reçois un message. Loi de finances 2027 : 6 mois de tolérance si la voiture avait moins de 3 ans le jour de l'expédition, avec 3 % des droits en plus par mois. Elles peuvent changer : fais confirmer chaque dossier par un transitaire.</div>
    </>}

    {o && p && !gain && <Sheet title={name(o)} subtitle={`${o.client} · ${o.ref}`} onClose={() => setOpenId('')}
      footer={<><Btn variant="primary" style={{ flex: 1 }} onClick={() => void message()}>Écrire au client</Btn><More title={name(o)} items={[{ icon: 'file', label: 'Demander les papiers au client', onClick: () => void message('papiers') }, ...(p.quote ? [{ icon: 'chat' as const, label: 'Relancer pour le devis', onClick: () => void message('relance') }] : []), { icon: 'link', label: 'Copier le lien de suivi', onClick: () => void copy(o.track) }, { icon: 'file', label: 'Faire le devis PDF', onClick: () => openQuote({ order: o.id, client: o.client, marque: o.brand, modele: o.model, annee: o.year ? String(o.year) : '', prix: '', regime: p.regime ?? 'moins3' }) }, o.status === 'DELIVERED' && { icon: 'coins', label: 'Noter le gain dans Mon argent', sub: o.money.margin != null ? `Marge du dossier : ${e0(o.money.margin)}` : undefined, onClick: () => setGain(o) }, o.status !== 'CANCELLED' && { icon: 'ban', label: 'Annuler la commande', danger: true, onClick: () => void stage('CANCELLED') }, { icon: 'trash', label: 'Supprimer le dossier', danger: true, onClick: () => void (async () => { if (await askOk(`Supprimer le dossier de ${o.client} ? Ses coûts et paiements sont effacés, et son lien de suivi ne marchera plus.`, { danger: true, ok: 'Supprimer' }) && await call(`/${o.id}`, 'DELETE', undefined, 'Dossier supprimé')) setOpenId(''); })() }]} /></>}>
      {!!o.alerts.length && <div style={{ background: tone(o.alerts.some(a => a.level === 'bad') ? T.bad : T.warn, 0.09), borderRadius: 16, padding: '9px 14px', marginBottom: 14 }}>{o.alerts.map(al)}</div>}
      {!closed(o) && <Panel title="À faire maintenant"><div style={{ fontSize: 15.5, fontWeight: 600, lineHeight: 1.4 }}>{NEXT[o.status]}</div><Track s={o.status} /></Panel>}
      <Field label="Étape, visible par le client"><div style={wrap}>{v.stages.filter(s => s.k !== 'CANCELLED' || o.status === 'CANCELLED').map(s => <Pill key={s.k} on={o.status === s.k} onClick={() => void stage(s.k)}>{s.label}</Pill>)}</div></Field>
      <StatStrip items={[{ label: 'Client paie', value: e0(o.money.price), onClick: () => setPop({ k: 'price', f: { price: p.price ? String(p.price) : '' }, cur: p.priceCur ?? 'EUR' }) }, { label: 'Tes coûts', value: e0(o.money.cost), sub: o.money.toPay ? `${e0(o.money.toPay)} à payer` : undefined }, { label: 'Ta marge', value: o.money.margin == null ? '?' : e0(o.money.margin), color: o.money.margin == null ? undefined : o.money.margin < 0 ? T.bad : T.ok }]} />
      {p.quote && <List><Item icon="file" title={`Devis ${p.quote.no}`} sub={`Fait le ${fr(p.quote.d)}`} value={e0(p.quote.total)} /></List>}
      <List title="Coûts" right={<LinkBtn color={T.accent} onClick={() => setPop({ k: 'line', f: {}, cur: 'EUR' })}>Ajouter</LinkBtn>}>{p.lines.length ? p.lines.map(l => <Item key={l.id} title={l.label} sub={l.direct ? 'Payé par le client, hors marge' : l.paid ? 'Payé' : 'À payer'} value={am(l.amount, l.cur)} valueColor={l.direct ? T.muted : undefined} onClick={() => setPop({ k: 'line', id: l.id, f: { label: l.label, amount: String(l.amount) }, cur: l.cur, paid: l.paid, direct: l.direct })} />) : <div style={{ padding: 16, fontSize: 14, color: T.muted }}>Voiture, transport, douane, transitaire…</div>}</List>
      <List title="Paiements du client" right={<LinkBtn color={T.accent} onClick={() => setPop({ k: 'pay', f: {}, cur: 'EUR' })}>Ajouter</LinkBtn>}>{p.pays.length ? p.pays.map(x => <Item key={x.id} title={am(x.amount, x.cur)} sub={[fr(x.d), x.note].filter(Boolean).join(' · ')} right={<LinkBtn color={T.muted} onClick={() => void (async () => { if (await askOk(`Effacer le paiement de ${am(x.amount, x.cur)} ?`, { danger: true, ok: 'Effacer' })) await call(`/${o.id}/pay`, 'POST', { id: x.id, remove: true }, 'Paiement effacé'); })()}>Effacer</LinkBtn>} />) : <div style={{ padding: 16, fontSize: 14, color: T.muted }}>Rien reçu pour l'instant.</div>}
        {o.money.due != null && !!p.pays.length && <Item title="Reste à encaisser" value={e0(o.money.due)} valueColor={o.money.due ? T.warn : T.ok} />}</List>
      <List title="Voiture" right={<LinkBtn color={T.accent} onClick={() => setPop({ k: 'car', f: { vehicle_brand: o.brand, vehicle_model: o.model, vehicle_year: o.year ? String(o.year) : '', vehicle_fuel: o.fuel, country_origin: o.country, firstReg: fr(p.firstReg), vin: p.vin ?? '', notes_client: o.notesClient } })}>Modifier</LinkBtn>}>
        <Item title="1re mise en circulation" value={fr(p.firstReg) || 'À noter'} valueSub={o.limit && !closed(o) ? `douane avant le ${fr(o.limit)}` : undefined} /><Item title="Moteur" value={o.fuel ? o.fuel[0]!.toUpperCase() + o.fuel.slice(1) : 'À noter'} /><Item title="Pays" value={o.country || 'À noter'} />{p.vin && <Item title="Châssis" value={p.vin} />}
      </List>
      <Panel title="Le client peut importer ?">
        <Field label="Régime"><div style={wrap}>{([['moins3', 'Moins de 3 ans'], ['ccr', 'Retour définitif']] as const).map(([k, l]) => <Pill key={k} on={(p.regime ?? 'moins3') === k} onClick={() => void call(`/${o.id}`, 'PUT', { regime: k })}>{l}</Pill>)}</div></Field>
        {p.regime !== 'ccr' ? <>{yes('resident', 'Il réside en Algérie')}{yes('first3y', "Il n'a rien importé depuis 3 ans")}</> : <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5 }}>Conditions du retour définitif à confirmer avec le transitaire.</div>}
      </Panel>
      <List title="Transport" right={<LinkBtn color={T.accent} onClick={() => setPop({ k: 'ship', f: { company: p.company ?? '', bl: p.bl ?? '', from: p.from ?? '', to: p.to ?? '', etd: fr(p.etd), eta: fr(p.eta), forwarder: p.forwarder ?? '', forwarderTel: p.forwarderTel ?? '' } })}>Modifier</LinkBtn>}>
        <Item title="Arrivée prévue" value={fr(p.eta) || 'À noter'} valueSub={p.to} />{(p.company || p.bl) && <Item title={p.company || 'Bateau'} value={p.bl} />}{p.forwarder && <Item title="Transitaire" value={p.forwarder} onClick={p.forwarderTel ? () => window.open(`tel:${p.forwarderTel}`) : undefined} chevron={!!p.forwarderTel} />}
      </List>
      <Panel title="Papiers" right={<span className="dz-num" style={{ fontSize: 13, color: T.muted }}>{p.docs.length}/{v.docs.length}</span>}>
        <div style={{ marginBottom: 10 }}><Meter pct={p.docs.length / v.docs.length * 100} color={T.ok} height={8} /></div>
        {v.docs.map(d => <Choice key={d.k} on={p.docs.includes(d.k)} onClick={() => void call(`/${o.id}/doc`, 'POST', { k: d.k, on: !p.docs.includes(d.k) }, p.docs.includes(d.k) ? 'Papier décoché' : 'Papier reçu')} title={d.label} sub={d.hint} />)}
      </Panel>
    </Sheet>}

    {pop && <Sheet z={70} title={{ new: 'Nouveau dossier', line: pop.id ? 'Modifier le coût' : 'Ajouter un coût', pay: 'Paiement reçu', car: 'La voiture', ship: 'Transport', price: 'Ce que le client te paie', rates: 'Taux de douane', msg: 'Message au client', quote: 'Devis PDF' }[pop.k]} subtitle={pop.k === 'new' ? 'Le client reçoit un lien de suivi' : o && pop.k !== 'rates' ? name(o) : undefined} onClose={() => setPop(null)}
      footer={pop.k === 'msg' ? <><Btn style={{ flex: 1 }} onClick={() => void copy(f['t'] ?? '')}>Copier</Btn>{o && waLink(o.phone) && <Btn variant="primary" style={{ flex: 1 }} onClick={() => window.open(waLink(o.phone, f['t']) ?? '', '_blank')}>WhatsApp</Btn>}</>
        : <>{pop.k === 'line' && pop.id && <Btn color={T.bad} disabled={busy} style={{ flex: 1 }} onClick={() => void (async () => { if (await askOk('Effacer ce coût ?', { danger: true, ok: 'Effacer' })) await call(`/${o!.id}/line`, 'POST', { id: pop.id, remove: true }, 'Coût effacé'); })()}>Effacer</Btn>}<Btn variant="primary" disabled={busy} style={{ flex: 2 }} onClick={save}>{pop.k === 'quote' ? (busy ? 'Fabrication…' : 'Recevoir le PDF') : busy ? 'Enregistrement…' : 'Enregistrer'}</Btn></>}>
      {pop.k === 'new' && <>{inp('client_name', 'Client', 'Prénom et nom')}{inp('client_phone', 'WhatsApp', '+213 …', 'tel')}{inp('client_email', 'Email', '', 'email', 'Il reçoit un email à chaque étape.')}<div style={two}>{inp('vehicle_brand', 'Marque', 'Volkswagen')}{inp('vehicle_model', 'Modèle', 'Golf 8')}</div><div style={two}>{inp('vehicle_year', 'Année', '2025', 'numeric')}{inp('budget', 'Budget en €', '20000', 'numeric')}</div>{inp('country_origin', 'Pays', 'Allemagne, France…')}</>}
      {(pop.k === 'new' || pop.k === 'car') && <Field label="Moteur"><div style={wrap}>{FUEL.map(x => <Pill key={x} on={f['vehicle_fuel']?.toLowerCase() === x} onClick={() => set({ vehicle_fuel: x })}>{x[0]!.toUpperCase() + x.slice(1)}</Pill>)}</div>{/diesel/i.test(f['vehicle_fuel'] ?? '') && <div style={{ fontSize: 13, color: T.bad, marginTop: 8 }}>Le diesel est refusé à l'importation.</div>}</Field>}
      {pop.k === 'car' && <><div style={two}>{inp('vehicle_brand', 'Marque')}{inp('vehicle_model', 'Modèle')}</div><div style={two}>{inp('vehicle_year', 'Année', '', 'numeric')}{inp('country_origin', 'Pays')}</div>{inp('firstReg', '1re mise en circulation', 'JJ/MM/AAAA', undefined, 'La date de la carte grise étrangère. Elle donne la limite pour la douane.')}{inp('vin', 'Numéro de châssis')}<Field label="Message sur la page de suivi" hint="Le client le lit. N'y mets ni coût ni marge."><textarea rows={3} style={{ ...inputStyle, resize: 'none', lineHeight: 1.45 }} value={f['notes_client'] ?? ''} onChange={x => set({ notes_client: x.target.value })} /></Field></>}
      {pop.k === 'line' && <><Field label="Quoi"><div style={{ ...wrap, marginBottom: 8 }}>{COSTS.map(x => <Pill key={x} on={f['label'] === x} onClick={() => set({ label: x })}>{x}</Pill>)}</div><input style={inputStyle} value={f['label'] ?? ''} placeholder="Ou écris un nom" onChange={x => set({ label: x.target.value })} /></Field>{inp('amount', 'Montant', '', 'decimal')}{curPick}<Choice on={!!pop.direct} onClick={() => setPop({ ...pop, direct: !pop.direct })} title="Le client le paie lui-même" sub="Noté pour mémoire, pas compté dans ta marge" />{!pop.direct && <Choice on={!!pop.paid} onClick={() => setPop({ ...pop, paid: !pop.paid })} title="Déjà payé" />}</>}
      {pop.k === 'pay' && <>{inp('amount', 'Montant', '', 'decimal')}{curPick}{inp('d', 'Date', "Aujourd'hui, ou JJ/MM/AAAA")}{inp('note', 'Note', 'Acompte, espèces, virement…')}</>}
      {pop.k === 'quote' && <>{inp('client', 'Client', 'Prénom et nom')}<div style={two}>{inp('marque', 'Marque', 'Peugeot')}{inp('modele', 'Modèle', '2008')}</div><div style={two}>{inp('annee', 'Année', '2025', 'numeric')}{inp('prix', 'Prix de la voiture, en €', '15000', 'decimal')}</div><div style={two}>{inp('service', 'Ton prix tout compris, en €', '', 'decimal')}{inp('transport', 'Dont transport, en €', '1200', 'decimal')}</div><div style={{ fontSize: 13, color: T.muted, lineHeight: 1.45, margin: '-4px 0 12px' }}>Ton prix comprend le transport, les papiers et ton bénéfice. Le client ne voit pas le détail.{leftOf(f['service'], f['transport'])}</div>
        <Field label="Moteur"><div style={wrap}>{ENG.map(([k, l]) => <Pill key={k} on={f['moteur'] === k} onClick={() => set({ moteur: k })}>{l}</Pill>)}</div></Field>
        <Field label="Régime"><div style={wrap}>{([['moins3', 'Moins de 3 ans'], ['ccr', 'Retour définitif']] as const).map(([k, l]) => <Pill key={k} on={f['regime'] === k} onClick={() => set({ regime: k })}>{l}</Pill>)}</div></Field>
        <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5 }}>Le PDF arrive sur ton Telegram. Relis-le, puis envoie-le toi-même au client.</div></>}
      {pop.k === 'price' && <>{inp('price', 'Prix total payé à FIK', '', 'decimal', "Tout ce que le client te donne : ton service, plus ce que tu avances pour lui. Ce qu'il paie lui-même n'entre pas ici.")}{curPick}</>}
      {pop.k === 'ship' && <><div style={two}>{inp('from', 'Port de départ', 'Marseille')}{inp('to', "Port d'arrivée", 'Oran')}</div><div style={two}>{inp('etd', 'Départ', 'JJ/MM/AAAA')}{inp('eta', 'Arrivée prévue', 'JJ/MM/AAAA')}</div>{inp('company', 'Compagnie ou bateau')}{inp('bl', 'Conteneur ou connaissement')}{inp('forwarder', 'Transitaire')}{inp('forwarderTel', 'Téléphone du transitaire', '+213 …', 'tel')}</>}
      {pop.k === 'rates' && <>{inp('service', 'Ton prix par voiture, en €', '', 'decimal', 'Transport, papiers et ton bénéfice compris, douane à part. Mis tout seul dans chaque devis, et tu peux le changer pour un client.')}{ENG.map(([k, l]) => <div key={k}>{inp(k, `${l}, en %`, '', 'decimal')}</div>)}{inp('square', "Taux de l'euro au square, en DA", v.euro.square ? String(v.euro.square) : '', 'decimal', 'Laisse vide pour suivre le taux du jour.')}</>}
      {pop.k === 'msg' && <textarea rows={7} style={{ ...inputStyle, resize: 'none', lineHeight: 1.5 }} value={f['t'] ?? ''} onChange={x => set({ t: x.target.value })} />}
    </Sheet>}
    {gain && <GainSheet cat="vente-voiture" ref0={{ src: 'import', id: gain.id, title: `${gain.client} · ${name(gain)}`, closed: true }} onClose={() => setGain(null)} onSaved={m => { setGain(null); say(m || 'Gain noté'); }} />}
  </Screen>;
}
