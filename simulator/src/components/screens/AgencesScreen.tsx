import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { agencies, apiFetch, getAssoc, type Agency, type AgenciesView } from '../../services/api.ts';
import { T, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, HeadBtn, Toggle, Badge } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill, StatStrip } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SearchPill, SkeletonCards } from '../ui/Premium.tsx';
import { askChoice, askOk } from '../ui/Dialog.tsx';
import { CondSheet, type CondTarget } from './CondSheet.tsx';
import { CityContent, GoalsSheet, PartnerSheet, karimOf, karimLabel, type KarimMode } from './AgencyCity.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// AGENCES (19/12, Kouider : « on va se développer de partout, il faut déjà tout préparer »).
// Une ville se prépare ici en privé : infos, voitures, vérifications. Les clients ne la voient qu'une fois ouverte.

const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const de = (c: string) => (/^le /i.test(c) ? `du ${c.slice(3)}` : /^[aeiouyhàâéèêîïôùû]/i.test(c) ? `d'${c}` : `de ${c}`);
const many = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
type Form = Record<string, string>;
const FIELDS = ['address', 'maps_url', 'airport', 'whatsapp', 'phone', 'email', 'manager', 'manager_phone', 'court', 'city', 'city_es', 'city_en', 'city_ar', 'notes'] as const;
const toForm = (a: Agency): Form => ({ ...Object.fromEntries(FIELDS.map(k => [k, String(a[k] ?? '')])) });

export default function AgencesScreen() {
  const [v, setV] = useState<AgenciesView | null>(null);
  const [err, setErr] = useState(''), [toast, setToast] = useState(''), [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false), [q, setQ] = useState(''), [country, setCountry] = useState('DZ');
  const [sel, setSel] = useState<string | null>(null), [edit, setEdit] = useState<Form | null>(null), [pick, setPick] = useState(false);
  const [cond, setCond] = useState<CondTarget | null>(null);
  const [sub, setSub] = useState<'goals' | 'partners' | null>(null);   // feuille ouverte par-dessus une ville
  const [loose, setLoose] = useState<{ kind: 'partner' | 'property' | 'sale'; id: string; name: string; city: string } | null>(null);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const load = useCallback(() => { agencies.view().then(x => { setV(x); setErr(''); }).catch(e => setErr(errMsg(e))); }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  /** Chaque action renvoie la liste à jour. */
  const run = async (f: () => Promise<AgenciesView>, ok: string): Promise<boolean> => {
    setBusy(true);
    try { setV(await f()); say(ok); return true; } catch (e) { say(errMsg(e)); return false; } finally { setBusy(false); }
  };

  const header = <PageHeader eyebrow="Développement" title="Agences" subtitle="Prépare une ville, puis ouvre-la aux clients" right={<HeadBtn icon="↻" label="Actualiser" onClick={load} />} />;
  if (err && !v) return <Screen header={header}><Empty icon="⚠️" title="Agences indisponibles" text={err} action={<Btn onClick={load}>Réessayer</Btn>} /></Screen>;
  if (!v) return <Screen header={header}><SkeletonCards /></Screen>;

  const a = v.list.find(x => x.id === sel) ?? null, done = a ? a.steps.filter(s => s.ok).length : 0, ready = !!a && done === a.steps.length;
  const isOran = sel === 'oran', here = sel ? v.content?.cities[sel] ?? null : null, townName = isOran ? 'Oran' : a?.city ?? '';
  const inTown = sel ? v.cars.filter(c => c.agency === sel).map(c => c.name) : [];
  const unsorted = v.content ? [...v.content.loose.partners.map(p => ({ kind: 'partner' as const, id: p.id, name: p.name, city: p.city })), ...v.content.loose.properties.map(p => ({ kind: 'property' as const, id: p.id, name: p.title, city: p.city })), ...v.content.loose.sales.map(p => ({ kind: 'sale' as const, id: p.id, name: p.title, city: p.city }))] : [];
  const summary = (id: string) => { const c = v.content?.cities[id]; return c ? [many(c.partners.length, 'partenaire'), c.properties.length && many(c.properties.length, 'bien'), getAssoc().active && karimLabel(karimOf(c), getAssoc().name || 'Karim')].filter(Boolean).join(' · ') : ''; };
  /** 20/12 : ouvrir ou fermer une ville d'un seul geste, depuis la liste. Ouvrir demande que tout soit prêt. */
  const flip = async (x: Agency) => {
    if (x.open) { if (await askOk(`Fermer ${x.city} ? Les clients ne verront plus cette ville ni ses voitures. Tout reste enregistré : tu pourras la rouvrir.`, { ok: 'Fermer la ville', danger: true })) await run(() => agencies.close(x.id), `${x.city} est fermée aux clients`); return; }
    const left = x.steps.filter(st => !st.ok);
    if (left.length) { if (await askOk(`${x.city} n'est pas encore prête. Il reste : ${left.map(st => st.label.replace(/\.$/, '')).join(' ; ')}.`, { ok: 'Voir ce qu\'il manque' })) setSel(x.id); return; }
    if (await askOk(`Ouvrir ${x.city} ? La ville et ses voitures deviennent visibles sur le site et dans les réponses aux clients, avec ses conditions.`, { ok: 'Ouvrir la ville' })) await run(() => agencies.open(x.id), `${x.city} est ouverte aux clients`);
  };
  const openN = v.list.filter(x => x.open).length + 1, prepN = v.list.length + 1 - openN, carsN = v.oran.cars + v.list.reduce((n, x) => n + x.cars.length, 0);
  // 20/12 : Karim ville par ville (seulement si l'associé est activé par Kouider) = le réglage de chaque partenaire de la ville
  const assoc = getAssoc(), kName = assoc.name || 'Karim';
  const setKarim = async (m: KarimMode) => {
    if (!sel || !here) return;
    const l = here.partners.filter(p => p.home), town = townName;
    const msg = m === '50' ? `${kName} verra les partenaires ${de(town)}, leurs voitures et leurs locations, et le bénéfice sera partagé 50/50 sur les prochaines affaires. Continuer ?`
      : m === 'voir' ? `${kName} verra et gérera les partenaires ${de(town)} et leurs voitures. Le bénéfice reste à toi. Continuer ?`
      : `${kName} ne verra plus rien ${de(town)} : ni partenaires, ni voitures, ni locations. Continuer ?`;
    if (!(await askOk(msg, { ok: 'Oui, pour toute la ville' }))) return;
    await run(async () => { for (const p of l) await apiFetch(`/api/partners/${p.id}`, { method: 'PATCH', body: JSON.stringify({ share_karim: m === '50', show_karim: m === 'voir' }) }); return agencies.view(); },
      `${town} : ${karimLabel(m, kName)}`);
  };
  const cityBlock = here ? <CityContent c={here} cars={inTown} onCars={a ? () => setPick(true) : undefined} onGoals={() => setSub('goals')} onPartners={() => setSub('partners')} karim={assoc.active ? { name: kName, busy, set: m => void setKarim(m) } : undefined} />
    : <Empty icon="⚠️" title="Contenu de la ville indisponible" text="Réessaie dans un instant." action={<Btn onClick={load}>Réessayer</Btn>} />;
  const found = v.presets.filter(p => p.country === country && (!q.trim() || norm(p.city).includes(norm(q.trim()))));
  const exact = v.presets.some(p => p.country === country && norm(p.city) === norm(q.trim())) || v.list.some(x => norm(x.city) === norm(q.trim()));
  const add = async (city: string) => {
    const known = new Set(v.list.map(x => x.id));
    setBusy(true);
    try { const n = await agencies.add(city, country); setV(n); setAdding(false); setQ(''); setSel(n.list.find(x => !known.has(x.id))?.id ?? null); say(`${city} ajoutée, invisible pour les clients`); }
    catch (e) { say(errMsg(e)); } finally { setBusy(false); }
  };
  const cityOf = (id: string) => (id === 'oran' ? 'Oran' : v.list.find(x => x.id === id)?.city ?? 'Oran');
  const move = async (car: AgenciesView['cars'][number], to: string) => {
    const target = v.list.find(x => x.id === to);
    let hide: boolean | undefined;
    if (target && !target.open) {   // ville en préparation : rien ne bouge pour les clients, sauf s'il choisit de cacher la voiture
      const stay = await askChoice(`${car.name}, en attendant l'ouverture ${de(target.city)} ?`, { ok: 'La laisser louée à Oran', no: 'La cacher du site' });
      if (stay === null) return;
      hide = !stay;
    }
    await run(() => agencies.car(car.id, to, hide), target && !target.open ? `${car.name} : prévue pour ${target.city}${hide ? ', cachée du site' : ', toujours louée à Oran'}` : `${car.name} : ${cityOf(to)}`);
  };
  const general = (): CondTarget => ({
    title: 'Conditions générales', subtitle: 'Oran et toutes tes villes d\'Algérie', from: 'Règle d\'origine',
    min_age: v.oran.min_age === 35 ? null : v.oran.min_age, passport: v.oran.passport ? null : false, cond: v.oran.cond, base: { min_age: 35, passport: true, cond: v.origin },
    save: async b => (await askOk('Changer ces conditions ? Le site, les réponses aux clients et les prochains contrats suivent tout de suite.', { ok: 'Changer partout' })) && run(() => agencies.conditions(b), 'Conditions changées partout'),
  });
  const countryCond = (c: AgenciesView['countries'][number]): CondTarget => ({
    title: `Conditions · ${c.name}`, subtitle: 'Pour toutes tes villes de ce pays', from: 'Règle de départ', min_age: c.rule?.min_age ?? null, passport: c.rule?.passport ?? null, cond: c.rule?.cond ?? {},
    base: { min_age: 35, passport: false, cond: v.origin }, save: b => run(() => agencies.country(c.id, b), `Conditions enregistrées : ${c.name}`),
  });
  const cityCond = (x: Agency): CondTarget => ({
    title: `Conditions ${de(x.city)}`, subtitle: x.open ? 'Ville ouverte : les clients voient le changement tout de suite' : 'Sans effet tant que la ville n\'est pas ouverte',
    from: x.country === 'DZ' ? 'Règle générale' : 'Règle du pays', min_age: x.min_age, passport: x.passport, cond: x.cond, base: x.base, save: b => run(() => agencies.edit(x.id, b), 'Conditions enregistrées'),
  });
  const abroad = v.countries.filter(c => c.id !== 'DZ' && (c.rule || v.list.some(x => x.country === c.id)));
  const save = async () => {
    if (!a || !edit) return;
    const b: Record<string, unknown> = Object.fromEntries(FIELDS.filter(k => edit[k] !== String(a[k] ?? '')).map(k => [k, edit[k]]));
    if (!Object.keys(b).length) { setEdit(null); return; }
    if (await run(() => agencies.edit(a.id, b), 'Enregistré')) setEdit(null);
  };
  const input = (k: string, ph = '', mode?: 'tel' | 'email' | 'url') => <input aria-label={ph} value={edit?.[k] ?? ''} inputMode={mode} placeholder={ph} onChange={e => setEdit(f => ({ ...f, [k]: e.target.value }))} style={inputStyle} />;

  return (
    <Screen header={header} toast={toast}>
      <StatStrip items={[{ label: 'Ouvertes', value: openN, sub: openN > 1 ? 'villes' : 'ville' }, { label: 'En préparation', value: prepN, sub: 'invisibles' }, { label: 'Voitures', value: carsN, sub: 'toutes villes' }]} />
      <div style={{ height: 14 }} />
      <List title="Mes villes">
        <Item icon="pin" color={T.ok} title="Oran" sub={['Agence principale', many(v.oran.cars, 'voiture'), many(v.oran.bookings, 'location'), summary('oran')].filter(Boolean).join(' · ')} onClick={() => setSel('oran')} chevron right={<Badge color={T.ok}>Ouverte</Badge>} />
        {v.list.map(x => {
          const ok = x.steps.filter(s => s.ok).length;
          return <Item key={x.id} icon="pin" color={x.open ? T.ok : T.warn} title={x.city} onClick={() => setSel(x.id)} chevron
            sub={`${x.country_name} · ${x.open ? `${many(x.cars.length, 'voiture')} · ${many(x.bookings, 'location')}` : `${ok} sur ${x.steps.length} prêts · ${many(x.cars.length, 'voiture')}`}${summary(x.id) ? ` · ${summary(x.id)}` : ''}`}
            right={<div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Badge color={x.open ? T.ok : T.warn}>{x.open ? 'Ouverte' : 'En préparation'}</Badge><Toggle on={x.open} colorOff={T.muted} busy={busy} label={`${x.city} ouverte aux clients`} onChange={() => void flip(x)} /></div>} />;
        })}
      </List>
      <Btn variant="primary" onClick={() => setAdding(true)} style={{ width: '100%', marginBottom: 14 }}><Icon name="plus" size={17} /> Ajouter une ville</Btn>
      {unsorted.length > 0 && <List title="À ranger dans une ville">{unsorted.map(u => <Item key={u.kind + u.id} icon={u.kind === 'partner' ? 'handshake' : u.kind === 'property' ? 'home' : 'tag'} color={T.warn} title={u.name} sub={`« ${u.city} » n'est pas dans tes villes`} onClick={() => setLoose(u)} chevron />)}</List>}
      <List title="Conditions de location">
        <Item icon="file" color={T.accent} title="Algérie" sub={v.oran.lines.slice(0, 3).join(' ')} onClick={() => setCond(general())} chevron />
        {abroad.map(c => <Item key={c.id} icon="file" color={T.accent} title={c.name} sub={c.lines.slice(0, 3).join(' ')} onClick={() => setCond(countryCond(c))} chevron />)}
      </List>
      <Panel title="Comment ça marche">
        <div style={{ fontSize: 14, lineHeight: 1.55, color: T.muted }}>
          Chaque ville a ses voitures, ses biens, ses partenaires et ses objectifs. Touche une ville pour les voir. Tant que tu n'ouvres pas une ville, rien ne change : ni sur le site, ni dans les réponses aux clients, et ses voitures restent louées à Oran. Une fois ouverte, son adresse, ses numéros, ses conditions et son contrat suivent partout.
        </div>
      </Panel>

      {adding && (
        <Sheet title="Ajouter une ville" subtitle="Elle reste invisible pour les clients" onClose={() => { setAdding(false); setQ(''); }}>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 12 }}>{v.countries.map(c => <Pill key={c.id} on={country === c.id} onClick={() => setCountry(c.id)}>{c.name}</Pill>)}</div>
          <SearchPill value={q} onChange={setQ} placeholder="Nom de la ville" />
          <div style={{ height: 12 }} />
          {q.trim().length > 1 && !exact && <Btn variant="soft" disabled={busy} onClick={() => void add(q.trim())} style={{ width: '100%', marginBottom: 12 }}>Ajouter « {q.trim()} »</Btn>}
          {found.length > 0 ? <List>{found.map(p => <Item key={p.id} icon="pin" color={T.accent} title={p.city} sub={`Aéroport : ${p.airport}`} onClick={() => { if (!busy) void add(p.city); }} chevron />)}</List>
            : !q.trim() && <Empty icon="📍" title="Écris le nom de la ville" text="Pour ce pays, tu ajoutes la ville à la main." />}
        </Sheet>
      )}

      {loose && (
        <Sheet title={loose.name} subtitle="Dans quelle ville ?" onClose={() => setLoose(null)}>
          <List>{[{ id: 'oran', city: 'Oran' }, ...v.list].map(x => <Item key={x.id} icon="pin" color={T.accent} title={x.city} onClick={async () => { if (!busy && await run(() => agencies.assign(loose.kind, loose.id, x.id), `${loose.name} : ${x.city}`)) setLoose(null); }} chevron />)}</List>
        </Sheet>
      )}

      {isOran && !sub && <Sheet title="Oran" subtitle="Agence principale, ouverte aux clients" onClose={() => setSel(null)}>{cityBlock}</Sheet>}

      {sel && here && sub === 'goals' && <GoalsSheet title={de(townName)} c={here} busy={busy} onClose={() => setSub(null)} onSave={async b => { if (await run(() => agencies.goals(sel, b), 'Objectifs enregistrés')) setSub(null); }} />}
      {sel && sub === 'partners' && <PartnerSheet id={sel} city={de(townName)} v={v} busy={busy} onClose={() => setSub(null)}
        karimName={assoc.active ? kName : undefined}
        onCreate={async p => { const { karim, ...rest } = p; if (await run(() => agencies.newPartner({ ...rest, city: townName, ...(assoc.active ? { share_karim: karim === '50', show_karim: karim === 'voir' } : {}) }), `${p.name.trim()} ajouté : ${townName}`)) setSub(null); }}
        onMove={(pid, name, to) => void run(() => agencies.assign('partner', pid, to), `${name} : ${cityOf(to)}`)} />}

      {a && !edit && !pick && !cond && !sub && (
        <Sheet title={a.city} subtitle={`${a.country_name} · ${a.open ? 'ouverte aux clients' : 'en préparation, invisible pour les clients'}`} onClose={() => setSel(null)}
          footer={a.open
            ? <Btn variant="danger" disabled={busy} style={{ flex: 1 }} onClick={async () => { if (await askOk(`Fermer ${a.city} ? Les clients ne verront plus cette ville ni ses voitures.`, { ok: 'Fermer la ville', danger: true })) await run(() => agencies.close(a.id), `${a.city} est fermée`); }}>Fermer aux clients</Btn>
            : <Btn variant="primary" disabled={busy || !ready} style={{ flex: 1 }} onClick={async () => { if (await askOk(`Ouvrir ${a.city} ? La ville et ses voitures deviennent visibles sur le site et dans les réponses aux clients.`, { ok: 'Ouvrir la ville' })) await run(() => agencies.open(a.id), `${a.city} est ouverte`); }}>{ready ? 'Ouvrir aux clients' : `Encore ${many(a.steps.length - done, 'point')} à régler`}</Btn>}>
          {a.open && cityBlock}
          <List title={`Pour ouvrir · ${done} sur ${a.steps.length}`}>
            {a.steps.map(s => {
              const act = s.kind === 'info' ? () => setEdit(toForm(a)) : s.kind === 'cars' ? () => setPick(true) : undefined;
              return (
                <div key={s.id} onClick={act} role={act ? 'button' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', minHeight: 56, boxSizing: 'border-box', cursor: act ? 'pointer' : undefined }}>
                  <Icon name={s.ok ? 'check' : 'clock'} size={18} color={s.ok ? T.ok : T.warn} />
                  <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.4, color: T.text }}>{s.label}</div>
                  {s.kind === 'check' ? <Toggle on={s.ok} colorOff={T.muted} busy={busy} label={s.label} onChange={() => void run(() => agencies.edit(a.id, { checks: { [s.id]: !s.ok } }), s.ok ? 'Décoché' : 'Vérifié')} /> : <Icon name="chevronRight" size={15} color="var(--dz-faint)" stroke={2.2} />}
                </div>
              );
            })}
          </List>
          {a.country !== 'DZ' && <div style={{ fontSize: 13, lineHeight: 1.5, color: T.muted, margin: '0 4px 14px' }}>Assurance, société, contrat et passeport : à faire valider par un professionnel du pays. Ne coche qu'après sa réponse.</div>}
          <List title="Réglages">
            <Item icon="edit" color={T.accent} title="Infos de l'agence" sub={a.address || 'Adresse, aéroport, WhatsApp, responsable'} onClick={() => setEdit(toForm(a))} chevron />
            <Item icon="file" color={T.accent} title="Conditions de location" sub={a.lines.join(' ')} onClick={() => setCond(cityCond(a))} chevron />
            <Item icon="car" color={T.accent} title="Voitures" sub={a.cars.length ? v.cars.filter(c => a.cars.includes(c.id)).map(c => c.name).join(', ') : 'Aucune pour l\'instant'} onClick={() => setPick(true)} chevron />
          </List>
          {!a.open && cityBlock}
          {!a.open && <Btn variant="ghost" disabled={busy} style={{ width: '100%', color: T.bad }} onClick={async () => { if (await askOk(`Supprimer ${a.city} de la liste ?`, { ok: 'Supprimer', danger: true }) && await run(() => agencies.del(a.id), `${a.city} supprimée`)) setSel(null); }}>Supprimer cette ville</Btn>}
        </Sheet>
      )}

      {a && edit && (
        <Sheet title={`Infos ${de(a.city)}`} onClose={() => setEdit(null)} footer={<><Btn variant="ghost" onClick={() => setEdit(null)} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 1 }}>Enregistrer</Btn></>}>
          <Field label="Adresse de l'agence" hint="Écrite sur le site, le bon de réservation et le contrat">{input('address', 'Rue, code postal, ville')}</Field>
          <Field label="Lien Google Maps">{input('maps_url', 'https://maps.app.goo.gl/…', 'url')}</Field>
          <Field label="Aéroport où on livre" hint="Proposition de départ : vérifie que c'est le bon">{input('airport', 'Alger')}</Field>
          <Field label="WhatsApp de cette ville" hint="Vide = ton numéro FIK habituel">{input('whatsapp', `${v.countries.find(c => c.id === a.country)?.prefix ?? ''} …`, 'tel')}</Field>
          <Field label="Téléphone de cette ville" hint="Affiché aux clients. Vide = pas de téléphone, seulement WhatsApp">{input('phone', '', 'tel')}</Field>
          <Field label="E-mail de cette ville" hint="Vide = ton adresse FIK habituelle">{input('email', '', 'email')}</Field>
          <Field label="Responsable sur place" hint="Privé : jamais montré aux clients">{input('manager', 'Prénom et nom')}</Field>
          <Field label="Téléphone du responsable">{input('manager_phone', '', 'tel')}</Field>
          {a.country !== 'DZ' && <Field label="Tribunal compétent" hint="Donné par ton professionnel, écrit dans le contrat">{input('court', `les tribunaux ${de(a.city)}`)}</Field>}
          <Field label="Nom de la ville en français">{input('city')}</Field>
          <Field label="En arabe">{input('city_ar')}</Field>
          <Field label="En anglais">{input('city_en')}</Field>
          <Field label="En espagnol">{input('city_es')}</Field>
          <Field label="Notes privées"><textarea value={edit.notes} rows={3} onChange={e => setEdit(f => ({ ...f, notes: e.target.value }))} style={{ ...inputStyle, padding: '12px 15px', resize: 'vertical' }} /></Field>
        </Sheet>
      )}

      {cond && <CondSheet t={cond} busy={busy} onClose={() => setCond(null)} />}

      {a && pick && (
        <Sheet title={`Voitures ${de(a.city)}`} subtitle="Une voiture est dans une seule ville. Coche celles qui sont là-bas." onClose={() => setPick(false)}>
          {v.cars.length ? <List>{v.cars.map(c => {
            const here = c.agency === a.id;
            return <Item key={c.id} title={c.name} sub={`${here ? (a.open ? a.city : c.hidden ? 'Cachée du site' : `Louée à Oran jusqu'à l'ouverture`) : `Actuellement : ${cityOf(c.agency)}`}${c.ready ? '' : ' · photo ou prix manquant'}`}
              lead={<div style={{ width: 52, height: 38, borderRadius: 10, overflow: 'hidden', flexShrink: 0, background: 'var(--dz-track)' }}>{c.image_url && <img src={c.image_url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}</div>}
              right={<Toggle on={here} colorOff={T.muted} busy={busy} label={`${c.name} à ${a.city}`} onChange={() => void move(c, here ? 'oran' : a.id)} />} />;
          })}</List> : <Empty icon="🚗" title="Aucune voiture" text="Ajoute d'abord une voiture dans PARC." />}
        </Sheet>
      )}
    </Screen>
  );
}
