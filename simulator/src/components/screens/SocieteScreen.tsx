import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { saveContact, showPhone, type FikContact } from '../../services/contact.ts';
import { T, PageHeader, Screen, Segmented, Btn, Sheet, Field, inputStyle, Badge, Empty, money, HeadBtn } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Pill, LinkBtn, Meter } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';
import PhonesList, { type ExtraPhone } from './PhonesSheet.tsx';
import WaNumberSheet, { loadWa, waStatus, type WaLink } from './WaNumberSheet.tsx';

// MA SOCIÉTÉ (06/12, Kouider) : « je rajoute le numéro et il se rajoute partout ». Une fiche → site, devis, contrats, bons, factures.
// 26/12 : coordonnées réglables ici aussi, chaque ligne se touche pour être changée, trois onglets. /api/company (Kouider). Aucun numéro dans ce code.

type Status = 'aucun' | 'auto_entrepreneur' | 'personne_physique' | 'eurl' | 'sarl' | 'snc' | 'spa';
interface Company { status: Status; raison?: string; nomCommercial?: string; gerant?: string; capital?: string; siege?: string; rc?: string; nif?: string; nis?: string; ai?: string; carteAE?: string; tva?: 0 | 9 | 19; rib?: string; banque?: string; titulaire?: string; bic?: string; refVirement?: string; numTva?: string; dateCreation?: string; prep?: string[] }
interface Contact extends FikContact { maps_url: string; instagram: string; tiktok: string; facebook: string }
interface Inv { no: string; bookingId: string; date: string; client: string; ttc: number; currency: string; url?: string; kind: 'facture' | 'recu' }
interface Step { key: string; label: string; done: boolean; why: string; manual?: boolean; phase?: 'avant' | 'creation' | 'apres' }
interface View { account?: string; company: Company; contact?: Contact; phones?: ExtraPhone[]; statusLabels: Record<Status, string>; legal: string; tax: string; warnings: string[]; steps: Step[]; obligations: string[]; invoices: Inv[]; ae: { ca: number; ceiling: number; pct: number } }

type CK = Exclude<keyof Company, 'prep' | 'tva' | 'status'>;
type Def<K> = { k: K; label: string; icon: string; hint?: string; ph?: string; mode?: 'numeric' | 'tel' | 'email' | 'url'; show?: (s: Status) => boolean };
const ID_FIELDS: Array<Def<CK>> = [
  { k: 'raison', label: 'Raison sociale', icon: 'building', ph: 'EURL FIK Conciergerie', show: s => s !== 'aucun' },
  { k: 'nomCommercial', label: 'Nom commercial', icon: 'tag', ph: 'FIK Conciergerie' },
  { k: 'gerant', label: 'Gérant', icon: 'user', ph: 'Prénom Nom', show: s => s !== 'aucun' },
  { k: 'capital', label: 'Capital social', icon: 'coins', ph: '100 000 DA', show: s => ['eurl', 'sarl', 'spa'].includes(s) },
  { k: 'siege', label: 'Siège social', icon: 'pin', hint: 'Seulement s\'il est différent de l\'adresse de l\'agence. Il s\'affiche alors sur les documents et les mentions légales.', ph: 'Adresse du siège' },
  { k: 'dateCreation', label: 'Date de création', icon: 'calendar', ph: 'JJ/MM/AAAA', show: s => s !== 'aucun' },
];
const NUM_FIELDS: Array<Def<CK>> = [
  { k: 'carteAE', label: 'Carte auto-entrepreneur', icon: 'card', show: s => s === 'auto_entrepreneur' },
  { k: 'rc', label: 'RC, registre du commerce', icon: 'book', show: s => s !== 'auto_entrepreneur' },
  { k: 'nif', label: 'NIF, identifiant fiscal', icon: 'file', hint: 'En général 15 chiffres.' },
  { k: 'nis', label: 'NIS, identifiant statistique', icon: 'chart', hint: 'En général 15 chiffres.' },
  { k: 'ai', label: 'Article d\'imposition', icon: 'receipt', show: s => s !== 'auto_entrepreneur' },
  { k: 'numTva', label: 'Numéro de TVA', icon: 'receipt', hint: 'Le numéro. Le taux se règle dans « Changer le statut ».' },
];
const BANK_FIELDS: Array<Def<CK>> = [
  { k: 'rib', label: 'IBAN ou RIB', icon: 'card', hint: 'Il remplace le compte donné aux clients et s\'imprime sur les factures. Commence par lui : un nouveau numéro efface l\'ancien titulaire, le BIC et la référence. Vide = retour au compte provisoire.' },
  { k: 'titulaire', label: 'Titulaire du compte', icon: 'user', ph: 'Nom exact du compte' },
  { k: 'bic', label: 'BIC', icon: 'globe', ph: 'Code de la banque' },
  { k: 'banque', label: 'Banque', icon: 'wallet' },
  { k: 'refVirement', label: 'Référence du virement', icon: 'tag', hint: 'Ce que le client écrit sur son virement. Écris « numero » pour utiliser le numéro de réservation.', ph: 'Service rendu' },
];
const CT_FIELDS: Array<Def<keyof Contact>> = [
  { k: 'whatsapp', label: 'WhatsApp principal', icon: 'whatsapp', mode: 'tel', ph: '+213 5…' },
  { k: 'phone', label: 'Téléphone algérien', icon: 'phone', mode: 'tel', ph: '+213 …', hint: 'Laisse vide pour ne rien afficher.' },
  { k: 'email', label: 'Email', icon: 'mail', mode: 'email', hint: 'L\'adresse affichée. La boîte mail elle-même ne change pas.' },
  { k: 'address', label: 'Adresse de l\'agence', icon: 'pin', hint: 'Le plan Google Maps suit la nouvelle adresse.' },
  { k: 'maps_url', label: 'Lien Google Maps', icon: 'route', mode: 'url' },
  { k: 'instagram', label: 'Instagram', icon: 'camera', ph: '@nom ou lien' },
  { k: 'tiktok', label: 'TikTok', icon: 'film', ph: '@nom ou lien' },
  { k: 'facebook', label: 'Facebook', icon: 'globe', mode: 'url' },
];
const ORDER: Status[] = ['aucun', 'auto_entrepreneur', 'personne_physique', 'eurl', 'sarl', 'snc', 'spa'];
const WHERE = ['Site', 'Mentions légales', 'Emails', 'Devis', 'Bons', 'Contrats', 'Factures', 'RIB aux clients', 'Réponses de Dzaryx'];
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const short = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
type Tab = 'fiche' | 'etapes' | 'pieces';
type Edit = { group: 'company' | 'contact'; k: string; label: string; hint?: string; ph?: string; mode?: Def<string>['mode']; value: string };

export default function SocieteScreen() {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('fiche');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [status, setStatus] = useState<{ s: Status; tva: 0 | 9 | 19 } | null>(null);
  const [wa, setWa] = useState<WaLink | null>(null);
  const [waOpen, setWaOpen] = useState(false);
  const [inv, setInv] = useState<{ client: string; payment: string; nif: string } | null>(null);

  const put = (r: View) => { setV(r); if (r.contact) saveContact(r.contact); };
  const load = useCallback(async () => { try { put(await apiFetch<View>('/api/company')); setErr(''); } catch (e) { setErr(errMsg(e)); } loadWa().then(setWa).catch(() => {}); }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3200); };

  const save = async (body: Record<string, unknown>, done = 'Enregistré partout') => {
    setBusy(true);
    try { put(await apiFetch<View>('/api/company', { method: 'PUT', body: JSON.stringify(body) })); setEdit(null); setStatus(null); say(done); }
    catch (e) { say(errMsg(e)); } finally { setBusy(false); }
  };
  const savePhones = async (phones: ExtraPhone[], done: string): Promise<boolean> => {
    setBusy(true);
    try { put(await apiFetch<View>('/api/company', { method: 'PUT', body: JSON.stringify({ phones }) })); say(done); return true; } catch (e) { say(errMsg(e)); return false; } finally { setBusy(false); }
  };
  const saveWa = async (n: string): Promise<string | null> => {
    try { put(await apiFetch<View>('/api/company', { method: 'PUT', body: JSON.stringify({ contact: { whatsapp: n } }) })); return null; } catch (e) { return errMsg(e); }
  };
  const makeInvoice = async () => {
    if (!inv?.client.trim()) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ invoice: Inv; existing: boolean }>('/api/company/invoice', { method: 'POST', body: JSON.stringify({ client: inv.client, payment: inv.payment || undefined, clientNif: inv.nif || undefined }) });
      setInv(null); say(r.existing ? `Déjà faite : ${r.invoice.no}` : `${r.invoice.kind === 'facture' ? 'Facture' : 'Reçu'} ${r.invoice.no} créé`);
      void load();
    } catch (e) { say(errMsg(e)); } finally { setBusy(false); }
  };
  const toggle = (s: Step) => { const set = new Set(v?.company.prep ?? []); if (set.has(s.key)) set.delete(s.key); else set.add(s.key); void save({ prep: [...set] }, set.has(s.key) ? 'Étape faite' : 'Étape à refaire'); };

  const c = v?.company, ct = v?.contact;
  const registered = !!(c?.nif || c?.carteAE || c?.numTva);
  const done = v ? v.steps.filter(s => s.done).length : 0, next = v?.steps.find(s => !s.done);
  const line = (group: Edit['group'], d: Def<string>, val: string) => (
    <Item key={d.k} icon={d.icon} color={val ? T.accent : T.muted} title={d.label} sub={<span style={{ color: val ? T.text : T.faint, overflowWrap: 'anywhere' }}>{val ? (d.k === 'whatsapp' || d.k === 'phone' ? showPhone(val) : /^https?:/.test(val) ? short(val) : val) : 'À ajouter'}</span>}
      right={<Icon name={val ? 'pen' : 'plus'} size={15} color="var(--dz-faint)" />} onClick={() => setEdit({ group, k: d.k, label: d.label, hint: d.hint, ph: d.ph, mode: d.mode, value: val })} />
  );

  return (
    <Screen toast={toast} header={<PageHeader title="Ma société" compact subtitle="Tu changes ici, ça change partout" right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />} />}>
      {err && !v ? <Empty icon="🔒" title="Indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !v || !c ? <SkeletonCards count={4} height={90} /> : <>
        <Segmented<Tab> gap={14} value={tab} onChange={setTab} items={[{ id: 'fiche', label: 'Fiche' }, { id: 'etapes', label: `Étapes ${done}/${v.steps.length}` }, { id: 'pieces', label: registered ? 'Factures' : 'Reçus' }]} />

        {tab === 'fiche' && <>
          <Panel>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: T.display, fontSize: 21, fontWeight: 640, letterSpacing: '-0.03em', lineHeight: 1.2 }}>{c.raison || c.nomCommercial || 'FIK Conciergerie'}</div>
                {c.status !== 'aucun' && <div style={{ fontSize: 13.5, color: T.muted, marginTop: 4 }}>{v.statusLabels[c.status]}</div>}
              </div>
              <Badge color={registered ? T.ok : T.warn}>{registered ? 'Enregistrée' : 'Pas encore créée'}</Badge>
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: v.legal ? T.text : T.muted, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--dz-line)', overflowWrap: 'anywhere' }}>
              {v.legal || 'Aucun numéro d\'entreprise affiché pour le moment. Dès que tu ajoutes ton NIF ou ta carte auto-entrepreneur, il apparaît partout.'}
            </div>
            {v.warnings.map((w, i) => <div key={i} style={{ marginTop: 10, fontSize: 13, color: T.warn, display: 'flex', gap: 8, lineHeight: 1.45 }}><Icon name="alert" size={15} style={{ marginTop: 2 }} /><span>{w}</span></div>)}
            <Btn onClick={() => setStatus({ s: c.status, tva: c.tva ?? 0 })} style={{ width: '100%', marginTop: 14 }}>Changer le statut{c.status !== 'aucun' && c.status !== 'auto_entrepreneur' ? ' ou la TVA' : ''}</Btn>
          </Panel>

          {ct && <List title="Coordonnées">{CT_FIELDS.map(d => d.k === 'whatsapp'
            ? <Item key={d.k} icon="whatsapp" color={wa?.same === false || (wa && !wa.connected) ? T.bad : T.accent} title={d.label} sub={<span style={{ color: T.text }}>{showPhone(ct.whatsapp)}</span>} right={wa ? <Badge color={waStatus(wa).color}>{waStatus(wa).text}</Badge> : undefined} chevron onClick={() => setWaOpen(true)} />
            : line('contact', d, ct[d.k]))}</List>}
          {ct && <PhonesList phones={v.phones ?? []} busy={busy} onSave={savePhones} />}
          <List title="Identité">{ID_FIELDS.filter(d => !d.show || d.show(c.status)).map(d => line('company', d, String(c[d.k] ?? '')))}</List>
          <List title="Numéros officiels">{NUM_FIELDS.filter(d => !d.show || d.show(c.status)).map(d => line('company', d, String(c[d.k] ?? '')))}</List>

          <List title="Compte bancaire">{BANK_FIELDS.map(d => line('company', d, String(c[d.k] ?? '')))}</List>
          {v.account && <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.55, margin: '-4px 4px 16px', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{v.account}</div>}

          <Panel title="Où ça s'affiche">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{WHERE.map(w => <Badge key={w} color={T.muted}>{w}</Badge>)}</div>
            <div style={{ fontSize: 12.5, color: T.muted, marginTop: 12, lineHeight: 1.5 }}>Les nouveaux documents et les réponses de Dzaryx changent tout de suite, le site en quelques minutes. Les documents déjà envoyés ne changent pas.</div>
          </Panel>
        </>}

        {tab === 'etapes' && <>
          <Panel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
              <span style={{ fontSize: 14.5, fontWeight: 600 }}>{done === v.steps.length ? 'Tout est en règle' : `${v.steps.length - done} étape${v.steps.length - done > 1 ? 's' : ''} restante${v.steps.length - done > 1 ? 's' : ''}`}</span>
              <span className="dz-num" style={{ fontSize: 13, color: T.muted }}>{done}/{v.steps.length}</span>
            </div>
            <Meter pct={v.steps.length ? done / v.steps.length * 100 : 0} color={T.ok} height={8} />
            {next && <div style={{ fontSize: 13.5, color: T.muted, marginTop: 12, lineHeight: 1.5 }}><span style={{ color: T.text, fontWeight: 600 }}>Prochaine : {next.label}.</span> {next.why}</div>}
          </Panel>
          {([['avant', 'Avant de créer'], ['creation', 'La création'], ['apres', 'Juste après']] as const).map(([ph, t]) => {
            const l = v.steps.filter(s => (s.phase ?? 'creation') === ph);
            return l.length ? <List key={ph} title={t} right={<span className="dz-num" style={{ fontSize: 12.5, color: T.muted }}>{l.filter(s => s.done).length}/{l.length}</span>}>
              {l.map(s => <Item key={s.key} lead={<span aria-hidden style={{ width: 24, height: 24, borderRadius: 12, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: s.done ? T.ok : 'transparent', border: s.done ? 'none' : '1.5px solid var(--dz-line-strong)', color: '#fff' }}>{s.done && <Icon name="check" size={14} stroke={3} />}</span>}
                title={<span style={{ whiteSpace: 'normal' }}>{s.label}</span>} sub={s.done ? undefined : s.manual ? s.why : `${s.why} Se coche dès que le numéro est rempli.`}
                onClick={busy ? undefined : s.manual ? () => toggle(s) : () => setTab('fiche')} />)}
            </List> : null;
          })}
          {c.status === 'auto_entrepreneur' && <Panel title={`Plafond auto-entrepreneur ${new Date().getFullYear()}`}>
            <div className="dz-num" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, marginBottom: 8 }}><span>{v.ae.ca.toLocaleString('fr-FR')} DA</span><span style={{ color: T.muted }}>sur {v.ae.ceiling.toLocaleString('fr-FR')} DA</span></div>
            <Meter pct={v.ae.pct} color={v.ae.pct >= 80 ? T.bad : T.ok} height={8} />
            <div style={{ fontSize: 12.5, color: T.muted, marginTop: 10 }}>Je te préviens à 80 % et à 100 % du chiffre d'affaires.</div>
          </Panel>}
          <Panel title="Tes obligations">
            {v.obligations.map((o, i) => <div key={i} style={{ fontSize: 14, lineHeight: 1.5, padding: '9px 0', borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>{o}</div>)}
            <div style={{ fontSize: 12.5, color: T.muted, marginTop: 8 }}>Repères généraux, à valider avec ton comptable.</div>
          </Panel>
        </>}

        {tab === 'pieces' && <>
          <StatStrip items={[
            { label: registered ? 'Factures' : 'Reçus', value: v.invoices.length, sub: 'les 30 derniers' },
            { label: 'TVA', value: c.status === 'auto_entrepreneur' ? 'IFU' : c.tva ? `${c.tva} %` : 'Aucune', sub: registered ? 'sur les factures' : 'pas de NIF : reçus' },
          ]} />
          <List title="Pièces" right={<LinkBtn color={T.accent} onClick={() => setInv({ client: '', payment: '', nif: '' })}><Icon name="plus" size={13} stroke={2.4} /> {registered ? 'Facture' : 'Reçu'}</LinkBtn>}>
            {v.invoices.length ? v.invoices.map(r => <Item key={r.no} icon="receipt" color={r.kind === 'facture' ? T.accent : T.muted} title={r.client} sub={`${r.no} · ${dm(r.date)}`}
              value={money(r.ttc, /eur|€/i.test(r.currency) ? 'EUR' : 'DZD')} onClick={r.url ? () => window.open(r.url, '_blank') : undefined} chevron={!!r.url} />)
              : <div style={{ padding: 16, fontSize: 14, color: T.muted, lineHeight: 1.5 }}>Aucune pièce. Une par réservation, numérotée sans trou, gardée ici.</div>}
          </List>
        </>}
      </>}

      {edit && <Sheet title={edit.label} subtitle="Changé ici = changé partout" onClose={() => setEdit(null)}
        footer={<><Btn onClick={() => setEdit(null)} style={{ flex: 1 }}>Annuler</Btn><Btn variant="primary" disabled={busy} style={{ flex: 2 }} onClick={() => void save(edit.group === 'contact' ? { contact: { [edit.k]: edit.value } } : { [edit.k]: edit.value })}>{busy ? 'Enregistrement…' : 'Enregistrer partout'}</Btn></>}>
        <Field label={edit.label} hint={edit.hint}>
          {/address|siege/.test(edit.k) ? <textarea autoFocus rows={3} style={{ ...inputStyle, resize: 'none', lineHeight: 1.45 }} value={edit.value} placeholder={edit.ph} onChange={e => setEdit({ ...edit, value: e.target.value })} />
            : <input aria-label={edit.ph} autoFocus style={inputStyle} inputMode={edit.mode} value={edit.value} placeholder={edit.ph} onChange={e => setEdit({ ...edit, value: e.target.value })} />}
        </Field>
      </Sheet>}

      {waOpen && <WaNumberSheet link={wa} onLink={setWa} onSaveNumber={saveWa} onClose={() => setWaOpen(false)} />}

      {status && <Sheet title="Statut de la société" subtitle="Les champs demandés s'adaptent au statut" onClose={() => setStatus(null)}
        footer={<Btn variant="primary" disabled={busy} style={{ width: '100%' }} onClick={() => void save({ status: status.s, tva: status.tva })}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn>}>
        <Field label="Statut"><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{ORDER.map(s => <Pill key={s} on={status.s === s} onClick={() => setStatus({ ...status, s })}>{v?.statusLabels[s] ?? s}</Pill>)}</div></Field>
        {status.s !== 'aucun' && status.s !== 'auto_entrepreneur' && <Field label="TVA sur tes factures" hint="Le bon taux dépend de ton activité et de ton régime : demande à ton comptable avant de choisir.">
          <div style={{ display: 'flex', gap: 6 }}>{([0, 9, 19] as const).map(t => <Pill key={t} on={status.tva === t} onClick={() => setStatus({ ...status, tva: t })}>{t ? `${t} %` : 'Aucune'}</Pill>)}</div>
        </Field>}
        {status.s === 'auto_entrepreneur' && <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5 }}>Auto-entrepreneur : IFU sur le chiffre d'affaires, pas de TVA sur tes factures.</div>}
      </Sheet>}

      {inv && <Sheet title={registered ? 'Nouvelle facture' : 'Nouveau reçu'} subtitle={registered ? 'Depuis une réservation' : 'Sans NIF, c\'est un reçu et pas une facture'} onClose={() => setInv(null)}
        footer={<Btn variant="primary" onClick={() => void makeInvoice()} disabled={busy || !inv.client.trim()} style={{ width: '100%' }}>{busy ? 'Création…' : 'Créer le PDF'}</Btn>}>
        <Field label="Client" hint="Le nom noté dans la réservation. Une seule pièce par réservation."><input autoFocus style={inputStyle} value={inv.client} onChange={e => setInv({ ...inv, client: e.target.value })} /></Field>
        <Field label="Mode de paiement"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>{['Espèces', 'Virement', 'Wise'].map(x => <Pill key={x} on={inv.payment === x} onClick={() => setInv({ ...inv, payment: x })}>{x}</Pill>)}</div><input style={inputStyle} value={inv.payment} placeholder="Autre" onChange={e => setInv({ ...inv, payment: e.target.value })} /></Field>
        {registered && <Field label="NIF du client (entreprise)"><input style={inputStyle} inputMode="numeric" value={inv.nif} onChange={e => setInv({ ...inv, nif: e.target.value })} /></Field>}
      </Sheet>}
    </Screen>
  );
}
