import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { agencies, type Agency, type AgenciesView } from '../../services/api.ts';
import { T, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, HeadBtn, Toggle, Badge } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SearchPill, SkeletonCards } from '../ui/Premium.tsx';
import { askOk } from '../ui/Dialog.tsx';

// AGENCES (19/12, Kouider : « on va se développer de partout, il faut déjà tout préparer »).
// Une ville se prépare ici en privé : infos, voitures, vérifications. Les clients ne la voient qu'une fois ouverte.

const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const de = (c: string) => (/^le /i.test(c) ? `du ${c.slice(3)}` : /^[aeiouyhàâéèêîïôùû]/i.test(c) ? `d'${c}` : `de ${c}`);
const many = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
type Form = Record<string, string>;
const FIELDS = ['address', 'maps_url', 'airport', 'whatsapp', 'manager', 'manager_phone', 'court', 'city', 'city_es', 'city_en', 'city_ar', 'notes'] as const;
const toForm = (a: Agency): Form => ({ ...Object.fromEntries(FIELDS.map(k => [k, String(a[k] ?? '')])), min_age: a.min_age == null ? '' : String(a.min_age), passport: a.passport == null ? '' : a.passport ? 'oui' : 'non' });

export default function AgencesScreen() {
  const [v, setV] = useState<AgenciesView | null>(null);
  const [err, setErr] = useState(''), [toast, setToast] = useState(''), [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false), [q, setQ] = useState(''), [country, setCountry] = useState('DZ');
  const [sel, setSel] = useState<string | null>(null), [edit, setEdit] = useState<Form | null>(null), [pick, setPick] = useState(false);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const load = useCallback(() => { agencies.view().then(x => { setV(x); setErr(''); }).catch(e => setErr(errMsg(e))); }, []);
  useEffect(() => { load(); }, [load]);
  /** Chaque action renvoie la liste à jour. */
  const run = async (f: () => Promise<AgenciesView>, ok: string): Promise<boolean> => {
    setBusy(true);
    try { setV(await f()); say(ok); return true; } catch (e) { say(errMsg(e)); return false; } finally { setBusy(false); }
  };

  const header = <PageHeader eyebrow="Développement" title="Agences" subtitle="Prépare une ville, puis ouvre-la aux clients" right={<HeadBtn icon="↻" label="Actualiser" onClick={load} />} />;
  if (err && !v) return <Screen header={header}><Empty icon="⚠️" title="Agences indisponibles" text={err} action={<Btn onClick={load}>Réessayer</Btn>} /></Screen>;
  if (!v) return <Screen header={header}><SkeletonCards /></Screen>;

  const a = v.list.find(x => x.id === sel) ?? null, done = a ? a.steps.filter(s => s.ok).length : 0, ready = !!a && done === a.steps.length;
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
    if (target && !target.open && !(await askOk(`${car.name} : elle disparaît du site tant que ${target.city} n'est pas ouverte aux clients.`, { ok: `Mettre à ${target.city}` }))) return;
    await run(() => agencies.car(car.id, to), `${car.name} : ${cityOf(to)}`);
  };
  const save = async () => {
    if (!a || !edit) return;
    const b: Record<string, unknown> = Object.fromEntries(FIELDS.filter(k => edit[k] !== String(a[k] ?? '')).map(k => [k, edit[k]]));
    if (edit.min_age !== (a.min_age == null ? '' : String(a.min_age))) b.min_age = edit.min_age || null;
    b.passport = edit.passport === '' ? null : edit.passport === 'oui';
    if (await run(() => agencies.edit(a.id, b), 'Enregistré')) setEdit(null);
  };
  const input = (k: string, ph = '', mode?: 'tel' | 'numeric' | 'url') => <input value={edit?.[k] ?? ''} inputMode={mode} placeholder={ph} onChange={e => setEdit(f => ({ ...f, [k]: e.target.value }))} style={inputStyle} />;

  return (
    <Screen header={header} toast={toast}>
      <List title="Mes villes">
        <Item icon="pin" color={T.ok} title="Oran" sub={`Agence principale · ${many(v.oran.cars, 'voiture')} · ${many(v.oran.bookings, 'location')}`} right={<Badge color={T.ok}>Ouverte</Badge>} />
        {v.list.map(x => {
          const ok = x.steps.filter(s => s.ok).length;
          return <Item key={x.id} icon="pin" color={x.open ? T.ok : T.warn} title={x.city} onClick={() => setSel(x.id)} chevron
            sub={`${x.country_name} · ${x.open ? `${many(x.cars.length, 'voiture')} · ${many(x.bookings, 'location')}` : `${ok} sur ${x.steps.length} prêts`}`}
            right={<Badge color={x.open ? T.ok : T.warn}>{x.open ? 'Ouverte' : 'En préparation'}</Badge>} />;
        })}
      </List>
      <Btn variant="primary" onClick={() => setAdding(true)} style={{ width: '100%', marginBottom: 14 }}><Icon name="plus" size={17} /> Ajouter une ville</Btn>
      <Panel title="Comment ça marche">
        <div style={{ fontSize: 14, lineHeight: 1.55, color: T.muted }}>
          Une ville en préparation reste privée : ni le site, ni les réponses aux clients, ni Google n'en parlent. Une fois ouverte, ses voitures, son adresse, son aéroport et son contrat suivent partout.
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

      {a && !edit && !pick && (
        <Sheet title={a.city} subtitle={`${a.country_name} · ${a.open ? 'ouverte aux clients' : 'en préparation, invisible pour les clients'}`} onClose={() => setSel(null)}
          footer={a.open
            ? <Btn variant="danger" disabled={busy} style={{ flex: 1 }} onClick={async () => { if (await askOk(`Fermer ${a.city} ? Les clients ne verront plus cette ville ni ses voitures.`, { ok: 'Fermer la ville', danger: true })) await run(() => agencies.close(a.id), `${a.city} est fermée`); }}>Fermer aux clients</Btn>
            : <Btn variant="primary" disabled={busy || !ready} style={{ flex: 1 }} onClick={async () => { if (await askOk(`Ouvrir ${a.city} ? La ville et ses voitures deviennent visibles sur le site et dans les réponses aux clients.`, { ok: 'Ouvrir la ville' })) await run(() => agencies.open(a.id), `${a.city} est ouverte`); }}>{ready ? 'Ouvrir aux clients' : `Encore ${many(a.steps.length - done, 'point')} à régler`}</Btn>}>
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
            <Item icon="car" color={T.accent} title="Voitures" sub={a.cars.length ? v.cars.filter(c => a.cars.includes(c.id)).map(c => c.name).join(', ') : 'Aucune pour l\'instant'} onClick={() => setPick(true)} chevron />
          </List>
          {!a.open && <Btn variant="ghost" disabled={busy} style={{ width: '100%', color: T.bad }} onClick={async () => { if (await askOk(`Supprimer ${a.city} de la liste ?`, { ok: 'Supprimer', danger: true }) && await run(() => agencies.del(a.id), `${a.city} supprimée`)) setSel(null); }}>Supprimer cette ville</Btn>}
        </Sheet>
      )}

      {a && edit && (
        <Sheet title={`Infos ${de(a.city)}`} onClose={() => setEdit(null)} footer={<><Btn variant="ghost" onClick={() => setEdit(null)} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} onClick={() => void save()} style={{ flex: 1 }}>Enregistrer</Btn></>}>
          <Field label="Adresse de l'agence" hint="Écrite sur le site, le bon de réservation et le contrat">{input('address', 'Rue, code postal, ville')}</Field>
          <Field label="Lien Google Maps">{input('maps_url', 'https://maps.app.goo.gl/…', 'url')}</Field>
          <Field label="Aéroport où on livre" hint="Proposition de départ : vérifie que c'est le bon">{input('airport', 'Alger')}</Field>
          <Field label="WhatsApp de cette ville" hint="Vide = ton numéro FIK habituel">{input('whatsapp', `${v.countries.find(c => c.id === a.country)?.prefix ?? ''} …`, 'tel')}</Field>
          <Field label="Responsable sur place" hint="Privé : jamais montré aux clients">{input('manager', 'Prénom et nom')}</Field>
          <Field label="Téléphone du responsable">{input('manager_phone', '', 'tel')}</Field>
          <Field label="Âge minimum du conducteur" hint="Vide = ta règle générale">{input('min_age', 'Règle générale', 'numeric')}</Field>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 7 }}>Passeport du client</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>{([['', 'Règle générale'], ['oui', 'Gardé pendant la location'], ['non', 'Vérifié puis rendu']] as const).map(([k, l]) => <Pill key={k} on={edit.passport === k} onClick={() => setEdit(f => ({ ...f, passport: k }))}>{l}</Pill>)}</div>
          {a.country !== 'DZ' && <Field label="Tribunal compétent" hint="Donné par ton professionnel, écrit dans le contrat">{input('court', `les tribunaux ${de(a.city)}`)}</Field>}
          <Field label="Nom de la ville en français">{input('city')}</Field>
          <Field label="En arabe">{input('city_ar')}</Field>
          <Field label="En anglais">{input('city_en')}</Field>
          <Field label="En espagnol">{input('city_es')}</Field>
          <Field label="Notes privées"><textarea value={edit.notes} rows={3} onChange={e => setEdit(f => ({ ...f, notes: e.target.value }))} style={{ ...inputStyle, padding: '12px 15px', resize: 'vertical' }} /></Field>
        </Sheet>
      )}

      {a && pick && (
        <Sheet title={`Voitures ${de(a.city)}`} subtitle="Une voiture est dans une seule ville. Coche celles qui sont là-bas." onClose={() => setPick(false)}>
          {v.cars.length ? <List>{v.cars.map(c => {
            const here = c.agency === a.id;
            return <Item key={c.id} title={c.name} sub={`${here ? a.city : `Actuellement : ${cityOf(c.agency)}`}${c.ready ? '' : ' · photo ou prix manquant'}`}
              lead={<div style={{ width: 52, height: 38, borderRadius: 10, overflow: 'hidden', flexShrink: 0, background: 'var(--dz-track)' }}>{c.image_url && <img src={c.image_url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}</div>}
              right={<Toggle on={here} colorOff={T.muted} busy={busy} label={`${c.name} à ${a.city}`} onChange={() => void move(c, here ? 'oran' : a.id)} />} />;
          })}</List> : <Empty icon="🚗" title="Aucune voiture" text="Ajoute d'abord une voiture dans PARC." />}
        </Sheet>
      )}
    </Screen>
  );
}
