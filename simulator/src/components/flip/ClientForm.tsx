import { useMemo, useState, type ReactNode } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, Btn, Sheet, Field, Toggle, inputStyle, tone } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ErrBox, Small, cap, num, optName, post, price, type Catalogue, type Cfg, type Client, type Crit } from './shared.tsx';

// FORMULAIRE D'UN CLIENT (20/12, Kouider : « comme AutoScout, où je peux tout rajouter »). Les mêmes filtres que le site, plus ce que le site
// n'a pas : obligatoire ou « en plus », mots interdits, autres voitures acceptées. Une phrase peut tout remplir d'un coup.
const VIDE: Crit = { yearMax: null, boite: '', must: [], plus: [], couleurs: [], carros: [], hp: null, portes: null, vendeur: '', dist: null, lez: false, finition: '', sans: '', aussi: [], avant: null, note: '', places: null, owners: null, euro: null, inter: [], since: null };
const TEINTE: Record<string, string> = { noir: '#15181d', blanc: '#f4f5f7', gris: '#9aa1ab', bleu: '#2f5fd0', rouge: '#cf2e2e', vert: '#2f8f57', brun: '#7a5233', jaune: '#eab308', beige: '#d9c7a3' };
interface Dit { model: string; year: number | null; must: string[]; finition: string; fuel: string; boite: '' | 'a' | 'm'; couleurs: string[]; km?: number; client?: number; yearMin?: number; yearMax?: number }

const Label = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, margin: '0 0 8px' }}>{children}</div>;
const Wrap = ({ children }: { children: ReactNode }) => <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>{children}</div>;
/** Un choix parmi plusieurs ; retoucher = enlever. */
function One<V extends string | number>({ label, items, value, onChange }: { label: string; items: Array<[V, string]>; value: V | null; onChange: (v: V | null) => void }) {
  return <><Label>{label}</Label><Wrap>{items.map(([v, l]) => <Pill key={String(v)} on={value === v} onClick={() => onChange(value === v ? null : v)}>{l}</Pill>)}</Wrap></>;
}
/** Partie repliable : le titre dit déjà ce qui est choisi dedans. */
function Part({ title, sum, open, onToggle, children }: { title: string; sum: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return <section style={{ border: '1px solid var(--dz-card-line)', borderRadius: 18, background: 'var(--dz-card)', marginBottom: 10, overflow: 'hidden' }}>
    <button aria-expanded={open} onClick={onToggle} style={{ width: '100%', minHeight: 58, padding: '10px 15px', display: 'flex', alignItems: 'center', gap: 10, border: 'none', background: 'none', color: T.text, fontFamily: T.font, textAlign: 'left', cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 620, letterSpacing: '-0.015em' }}>{title}</span><span style={{ display: 'block', fontSize: 12.5, color: sum ? T.accent : T.muted, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sum || 'Peu importe'}</span></span>
      <span style={{ color: T.muted, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s', display: 'flex' }}><Icon name="chevronDown" size={18} /></span>
    </button>
    {open && <div style={{ padding: '4px 15px 2px' }}>{children}</div>}
  </section>;
}

export default function ClientForm({ c, cfg, cat, mine, onClose, onDone }: { c: Client | null; cfg: Cfg; cat: Catalogue; mine: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [k, setK] = useState<Crit>({ ...VIDE, ...(c?.crit ?? {}) }), s = (n?: number | null) => (n ? String(n) : '');
  const [v, setV] = useState({ nom: c?.nom ?? '', model: c?.model ?? '', y1: s(c?.year ?? c?.yearMin), y2: s(c?.year ?? c?.crit?.yearMax), km: s(c?.kmMax), client: s(c?.client), gain: String(c?.gain ?? cfg.minProfit), hp: s(c?.crit?.hp), dist: s(c?.crit?.dist), aussi: (c?.crit?.aussi ?? []).join(', ') });
  const [fuel, setFuel] = useState(c?.fuel ?? ''), [suivi, setSuivi] = useState(c?.suivi !== false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [phrase, setPhrase] = useState(''), [reading, setReading] = useState(false), [part, setPart] = useState<string>(c ? '' : 'options'), [q, setQ] = useState(''), [g, setG] = useState('Confort');
  const set = (x: Partial<Crit>) => setK(p => ({ ...p, ...x })), flip = (key: 'couleurs' | 'carros' | 'inter', id: string) => set({ [key]: k[key].includes(id) ? k[key].filter(x => x !== id) : [...k[key], id] });
  const label = (id: string) => optName(cat, id), groups = useMemo(() => [...new Set(cat.options.map(o => o.g))], [cat]);
  // Un geste = obligatoire, deux = en plus, trois = enlevé
  const tap = (id: string) => setK(p => p.must.includes(id) ? { ...p, must: p.must.filter(x => x !== id), plus: [...p.plus, id] } : p.plus.includes(id) ? { ...p, plus: p.plus.filter(x => x !== id) } : { ...p, must: [...p.must, id] });
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), shown = q.trim() ? cat.options.filter(o => norm(o.label).includes(norm(q.trim()))) : cat.options.filter(o => o.g === g);
  // Pas dans la liste : il l'ajoute avec ses mots, je la cherche dans le texte des annonces
  const mot = q.replace(/[^\p{L}\p{N} .'’+/-]/gu, '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().slice(0, 40), libre = mot.length > 1 && !cat.options.some(o => norm(o.label) === norm(mot)) && ![...k.must, ...k.plus].includes(`x:${mot}`) ? mot : '';
  const opt = (id: string) => { const m = k.must.includes(id), p = k.plus.includes(id);
    return <button key={id} aria-label={`${label(id)}${m ? ', obligatoire' : p ? ', en plus' : ''}`} onClick={() => tap(id)} style={{ minHeight: 40, padding: '6px 13px', borderRadius: 12, cursor: 'pointer', fontFamily: T.font, fontSize: 13.5, fontWeight: 600, textAlign: 'left', display: 'inline-flex', alignItems: 'center', gap: 6, color: m ? T.onInk : p ? T.accent : T.text, background: m ? T.ink : p ? tone(T.accent, 0.12) : 'var(--dz-card)', border: `1px solid ${m ? 'transparent' : p ? T.accent : 'var(--dz-card-line)'}` }}>{m ? <Icon name="check" size={13} stroke={2.8} /> : p ? <Icon name="plus" size={13} stroke={2.8} /> : null}{label(id)}</button>; };
  const fill = async () => {
    if (reading || !phrase.trim()) return; setReading(true); setErr('');
    try {
      const r = await post<Dit>('/client/lire', { texte: phrase });
      setV(p => ({ ...p, ...(r.model ? { model: r.model } : {}), ...(r.year ? { y1: String(r.year), y2: String(r.year) } : {}), ...(r.yearMin || r.yearMax ? { y1: s(r.yearMin), y2: s(r.yearMax) } : {}), ...(r.km ? { km: String(r.km) } : {}), ...(r.client ? { client: String(r.client) } : {}) }));
      if (r.fuel) setFuel(r.fuel); setK(p => ({ ...p, must: [...new Set([...p.must, ...r.must])], plus: p.plus.filter(x => !r.must.includes(x)), ...(r.boite ? { boite: r.boite } : {}), ...(r.finition ? { finition: r.finition } : {}), ...(r.couleurs.length ? { couleurs: r.couleurs } : {}) })); setPhrase('');
    } catch (e) { setErr(errText(e)); } finally { setReading(false); }
  };
  const run = async () => {
    if (busy) return; setBusy(true); setErr('');
    const y1 = num(v.y1), y2 = num(v.y2), one = y1 && y2 && y1 === y2;
    try { await post('/client', { id: c?.id, model: v.model, ...(one ? { year: y1 } : { annee_min: y1 ?? undefined }), km: num(v.km) ?? undefined, client: price(v.client) ?? undefined, gain: price(v.gain) ?? undefined, fuel, nom: v.nom, suivi, crit: { ...k, yearMax: one ? null : y2, hp: num(v.hp), dist: num(v.dist), aussi: v.aussi.split(',').map(x => x.trim()).filter(Boolean) } }); await onDone(); } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  const f = (key: keyof typeof v, l: string, ph: string, hint?: string, text = false) => <Field label={l} hint={hint}><input value={v[key]} onChange={e => setV({ ...v, [key]: e.target.value })} placeholder={ph} inputMode={text ? undefined : 'numeric'} style={inputStyle} /></Field>;
  const two = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 } as const, join = (l: Array<string | false | 0 | null | undefined>) => l.filter(Boolean).join(', ');
  const sMoteur = join([v.hp && `${v.hp} ch minimum`, k.euro && `Euro ${k.euro} minimum`]), sOpt = join([k.must.length > 0 && `${k.must.length} obligatoire${k.must.length > 1 ? 's' : ''}`, k.plus.length > 0 && `${k.plus.length} en plus`]);
  const sLook = join([...k.carros.map(x => cat.carros.find(y => y.id === x)?.label), ...k.couleurs.map(cap), k.inter.length > 0 && `intérieur ${k.inter.join(' ou ')}`, k.portes && `${k.portes === 4 ? '4 ou 5' : '2 ou 3'} portes`, k.places && `${k.places} places`]), sVend = join([k.vendeur === 'P' ? 'Particulier' : k.vendeur === 'D' && 'Garage', v.dist && `${v.dist} km maximum`, k.owners && `${k.owners} propriétaire${k.owners > 1 ? 's' : ''} maximum`, k.since && `en ligne depuis ${k.since} j maximum`, k.lez && 'autorisée à Bruxelles']), sPlus = join([k.finition, v.aussi && `ou ${v.aussi}`, k.sans && `sans « ${k.sans} »`, k.avant && `avant le ${k.avant.slice(8)}/${k.avant.slice(5, 7)}`, k.note && 'note']);
  const toggle = (x: string) => () => setPart(p => (p === x ? '' : x)), dots = (key: 'couleurs' | 'inter', l: string[]) => <Wrap>{l.map(x => <button key={x} aria-pressed={k[key].includes(x)} onClick={() => flip(key, x)} style={{ minHeight: 40, padding: '6px 13px 6px 8px', borderRadius: 12, cursor: 'pointer', fontFamily: T.font, fontSize: 13.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8, color: k[key].includes(x) ? T.onInk : T.text, background: k[key].includes(x) ? T.ink : 'var(--dz-card)', border: '1px solid var(--dz-card-line)' }}><span style={{ width: 22, height: 22, borderRadius: 11, background: TEINTE[x] ?? '#888', border: '1px solid rgba(128,128,128,.5)' }} />{cap(x)}</button>)}</Wrap>;
  const nb = [k.boite, fuel, sMoteur, sLook, sVend, sPlus].filter(Boolean).length + k.must.length + k.plus.length;

  return <Sheet title={c ? 'Modifier la recherche' : 'Chercher pour un client'} subtitle="Choisis tout ce qu'il veut, comme sur AutoScout24" onClose={onClose} footer={<>{nb > 0 && <Btn variant="ghost" onClick={() => { setK({ ...VIDE }); setFuel(''); setV(p => ({ ...p, hp: '', dist: '', aussi: '' })); }} style={{ flex: 0.8, padding: '0 10px' }}>Tout enlever</Btn>}<Btn variant="primary" disabled={busy || !v.model.trim()} onClick={() => void run()} style={{ flex: 1.4 }}>{busy ? 'Je lance…' : 'Chercher'}</Btn></>}>
    <ErrBox t={err} />
    <Panel title="Écris tout d'un coup"><textarea aria-label="Audi A3 2017 à 2019 automatique, toit ouvrant, cuir, noire, max 12k" value={phrase} onChange={e => setPhrase(e.target.value)} rows={2} placeholder="Audi A3 2017 à 2019 automatique, toit ouvrant, cuir, noire, max 12k" style={{ ...inputStyle, height: 'auto', padding: '12px 14px', lineHeight: 1.45, resize: 'none' }} /><Btn disabled={reading || !phrase.trim()} onClick={() => void fill()} style={{ width: '100%', marginTop: 10 }}>{reading ? 'Je lis…' : 'Remplir les cases'}</Btn></Panel>
    {f('model', 'Marque et modèle', 'Audi A3', undefined, true)}
    <div style={two}>{f('y1', 'Année, de', '2016')}{f('y2', 'à', '2019')}</div>
    <div style={two}>{f('km', 'Km maximum', 'Peu importe')}{f('client', 'Il paie au maximum (€)', '12 000', undefined, true)}</div>
    <div style={two}>{f('gain', 'Ton bénéfice (€)', '450', undefined, true)}{f('nom', 'Nom du client', 'Facultatif', undefined, true)}</div>

    <div style={{ marginTop: 4 }}>
      <One label="Boîte de vitesses" items={[['a', 'Automatique'], ['m', 'Manuelle']]} value={k.boite || null} onChange={x => set({ boite: (x ?? '') as Crit['boite'] })} />
      <One label="Carburant" items={[['essence', 'Essence'], ['diesel', 'Diesel'], ['hybride', 'Hybride'], ['electrique', 'Électrique']]} value={fuel || null} onChange={x => setFuel(x ?? '')} />
    </div>
    <Part title="Puissance et norme" sum={sMoteur} open={part === 'moteur'} onToggle={toggle('moteur')}>
      {f('hp', 'Puissance minimum (ch)', 'Peu importe')}
      <One label="Norme Euro minimum" items={[[4, 'Euro 4'], [5, 'Euro 5'], [6, 'Euro 6']]} value={k.euro} onChange={euro => set({ euro })} />
    </Part>

    <Part title="Options et équipement" sum={sOpt} open={part === 'options'} onToggle={toggle('options')}>
      {k.must.length + k.plus.length > 0 && <><Label>Choisies</Label><Wrap>{[...k.must, ...k.plus].map(opt)}</Wrap></>}
      <Label>Choix rapides</Label>
      <div className="dz-scroll" style={{ display: 'flex', gap: 8, margin: '0 -15px 14px', padding: '0 15px', overflowX: 'auto' }}>{cat.packs.map(p => { const on = p.opts.every(x => k.must.includes(x)); return <Pill key={p.id} on={on} onClick={() => setK(z => on ? { ...z, must: z.must.filter(x => !p.opts.includes(x)) } : { ...z, must: [...new Set([...z.must, ...p.opts])], plus: z.plus.filter(x => !p.opts.includes(x)) })}>{p.label}</Pill>; })}</div>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cherche ou écris la tienne" aria-label="Chercher une option" style={{ ...inputStyle, marginBottom: 12 }} />
      {!q.trim() && <div className="dz-scroll" role="tablist" style={{ display: 'flex', gap: 18, margin: '0 -15px 12px', padding: '0 15px', overflowX: 'auto', borderBottom: '1px solid var(--dz-line)' }}>{groups.map(x => <button key={x} role="tab" aria-selected={g === x} onClick={() => setG(x)} style={{ flexShrink: 0, minHeight: 40, padding: 0, border: 'none', borderBottom: `2px solid ${g === x ? T.text : 'transparent'}`, background: 'none', cursor: 'pointer', fontFamily: T.font, fontSize: 14, fontWeight: g === x ? 650 : 500, color: g === x ? T.text : T.muted }}>{x}</button>)}</div>}
      <Wrap>{shown.map(o => opt(o.id))}{libre && <Btn onClick={() => { setK(p => ({ ...p, must: [...p.must, `x:${libre}`] })); setQ(''); }}><Icon name="plus" size={15} />Ajouter « {libre} »</Btn>}</Wrap>
      <div style={{ marginTop: -8, marginBottom: 14 }}><Small>Touche une fois : obligatoire. Deux fois : en plus si possible. Trois fois : enlevée. Si l'annonce n'en parle pas, je te donne la question à poser au vendeur.</Small></div>
    </Part>

    <Part title="Couleur et carrosserie" sum={sLook} open={part === 'look'} onToggle={toggle('look')}>
      <Label>Carrosserie</Label><Wrap>{cat.carros.map(x => <Pill key={x.id} on={k.carros.includes(x.id)} onClick={() => flip('carros', x.id)}>{x.label}</Pill>)}</Wrap>
      <Label>Couleur</Label>{dots('couleurs', cat.couleurs)}
      <Label>Couleur de l'intérieur</Label>{dots('inter', cat.inter)}
      <One label="Portes" items={[[2, '2 ou 3'], [4, '4 ou 5']]} value={k.portes} onChange={portes => set({ portes })} />
      <One label="Places minimum" items={[[4, '4'], [5, '5'], [7, '7']]} value={k.places} onChange={places => set({ places })} />
    </Part>

    <Part title="Vendeur et état" sum={sVend} open={part === 'vendeur'} onToggle={toggle('vendeur')}>
      <One label="Vendue par" items={[['P', 'Un particulier'], ['D', 'Un garage']]} value={k.vendeur || null} onChange={x => set({ vendeur: (x ?? '') as Crit['vendeur'] })} />
      <One label="Propriétaires avant, au maximum" items={[[1, '1'], [2, '2'], [3, '3']]} value={k.owners} onChange={owners => set({ owners })} />
      <One label="Annonce en ligne depuis" items={[[1, 'Aujourd\'hui'], [3, '3 jours'], [7, '1 semaine'], [14, '2 semaines']]} value={k.since} onChange={since => set({ since })} />
      {f('dist', 'Distance maximum depuis Bruxelles (km)', 'Peu importe')}
      <Wrap><Pill on={k.lez} onClick={() => set({ lez: !k.lez })}>Autorisée à Bruxelles</Pill></Wrap>
    </Part>

    <Part title="Autres demandes" sum={sPlus} open={part === 'plus'} onToggle={toggle('plus')}>
      <Field label="Version ou finition"><input value={k.finition} onChange={e => set({ finition: e.target.value })} placeholder="S line, GTI, AMG…" style={inputStyle} /></Field>
      {f('aussi', 'Il accepte aussi', 'BMW Serie 1, Volkswagen Golf', 'Trois modèles au maximum, séparés par une virgule.', true)}
      <Field label="Il ne veut pas" hint="Les annonces avec ces mots sont enlevées."><input value={k.sans} onChange={e => set({ sans: e.target.value })} placeholder="fumeur, taxi" style={inputStyle} /></Field>
      <Field label="Il la veut avant le"><input type="date" value={k.avant ?? ''} onChange={e => set({ avant: e.target.value || null })} style={inputStyle} /></Field>
      <Field label="Ta note"><input value={k.note} onChange={e => set({ note: e.target.value })} placeholder="Veut venir la voir avec moi" style={inputStyle} /></Field>
    </Part>
    {mine && <List style={{ marginTop: 14 }}><Item icon="bell" color="#f97316" title="Continuer à chercher" sub="Toutes les 30 minutes en journée, pendant 30 jours. Je t'écris dès qu'une voiture colle." right={<Toggle on={suivi} onChange={() => setSuivi(x => !x)} label="Continuer à chercher" />} /></List>}
  </Sheet>;
}
