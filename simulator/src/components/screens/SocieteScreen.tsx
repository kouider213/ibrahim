import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Badge, Empty, money, HeadBtn } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Pill } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// MA SOCIÉTÉ (06/12, Kouider) : « je rajoute le numéro et il se rajoute partout ». Une fiche → site (pied de page, mentions
// légales, CGV), devis, contrats, bons de réservation, factures. /api/company (compte Kouider). Aucun numéro dans ce code.

type Status = 'aucun' | 'auto_entrepreneur' | 'personne_physique' | 'eurl' | 'sarl' | 'snc' | 'spa';
interface Company { status: Status; raison?: string; nomCommercial?: string; gerant?: string; capital?: string; siege?: string; rc?: string; nif?: string; nis?: string; ai?: string; carteAE?: string; tva?: 0 | 9 | 19; rib?: string; banque?: string; emailPro?: string; dateCreation?: string; prep?: string[] }
interface Inv { no: string; bookingId: string; date: string; client: string; ttc: number; currency: string; url?: string; kind: 'facture' | 'recu' }
interface View {
  company: Company; statusLabels: Record<Status, string>; legal: string; tax: string; warnings: string[];
  steps: Array<{ key: string; label: string; done: boolean; why: string; manual?: boolean; phase?: 'avant' | 'creation' | 'apres' }>; obligations: string[]; invoices: Inv[];
  ae: { ca: number; ceiling: number; pct: number };
}

const FIELDS: Array<{ k: keyof Company; label: string; hint?: string; ph?: string; show?: (c: Company) => boolean }> = [
  { k: 'raison', label: 'Raison sociale', ph: 'SARL FIK CONCIERGERIE', show: c => c.status !== 'aucun' },
  { k: 'nomCommercial', label: 'Nom commercial (enseigne)', ph: 'Fik Conciergerie' },
  { k: 'gerant', label: 'Gérant', ph: 'Prénom Nom', show: c => c.status !== 'aucun' },
  { k: 'capital', label: 'Capital social', ph: '100 000 DA', show: c => ['eurl', 'sarl', 'spa'].includes(c.status) },
  { k: 'siege', label: 'Siège (si différent de l\'agence)', ph: 'Adresse du siège' },
  { k: 'carteAE', label: 'N° carte auto-entrepreneur', show: c => c.status === 'auto_entrepreneur' },
  { k: 'rc', label: 'RC — registre du commerce', show: c => c.status !== 'auto_entrepreneur' },
  { k: 'nif', label: 'NIF — identifiant fiscal', hint: 'En général 15 chiffres.' },
  { k: 'nis', label: 'NIS — identifiant statistique', hint: 'En général 15 chiffres.' },
  { k: 'ai', label: 'Article d\'imposition', show: c => c.status !== 'auto_entrepreneur' },
  { k: 'rib', label: 'RIB (compte pro)', hint: '20 chiffres — imprimé sur les factures pour les virements.' },
  { k: 'banque', label: 'Banque', ph: 'BNA, CPA, BEA…' },
  { k: 'emailPro', label: 'Email pro', ph: 'contact@fikconciergerie.com' },
];
const ORDER: Status[] = ['aucun', 'auto_entrepreneur', 'personne_physique', 'eurl', 'sarl', 'snc', 'spa'];
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function SocieteScreen() {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Company | null>(null);
  const [inv, setInv] = useState<{ client: string; payment: string; nif: string } | null>(null);

  const load = useCallback(async () => {
    try { setV(await apiFetch<View>('/api/company')); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 2600); };

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const r = await apiFetch<View>('/api/company', { method: 'PUT', body: JSON.stringify(edit) });
      setV(r); setEdit(null); say('Enregistré — c\'est maintenant partout (site, devis, contrats, factures)');
    } catch (e) { say(e instanceof Error ? e.message : 'Erreur'); } finally { setBusy(false); }
  };
  const makeInvoice = async () => {
    if (!inv?.client.trim()) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ invoice: Inv; existing: boolean }>('/api/company/invoice', { method: 'POST', body: JSON.stringify({ client: inv.client, payment: inv.payment || undefined, clientNif: inv.nif || undefined }) });
      setInv(null); say(r.existing ? `Déjà faite : ${r.invoice.no}` : `${r.invoice.kind === 'facture' ? 'Facture' : 'Reçu'} ${r.invoice.no} créé`);
      if (r.invoice.url) window.open(r.invoice.url, '_blank');
      void load();
    } catch (e) { say(e instanceof Error ? e.message : 'Erreur'); } finally { setBusy(false); }
  };

  const toggle = async (key: string) => {
    if (!v) return;
    const set = new Set(v.company.prep ?? []); if (set.has(key)) set.delete(key); else set.add(key);
    try { setV(await apiFetch<View>('/api/company', { method: 'PUT', body: JSON.stringify({ prep: [...set] }) })); } catch (e) { say(e instanceof Error ? e.message : 'Erreur'); }
  };
  const c = v?.company;
  const registered = !!(c?.nif || c?.carteAE);
  const done = v ? v.steps.filter(s => s.done).length : 0;

  return (
    <Screen toast={toast} header={<PageHeader eyebrow="Privé · toi seul" title="Ma société" compact
      subtitle={c ? `${v!.statusLabels[c.status]}${c.raison ? ` · ${c.raison}` : ''}` : 'Tes numéros, partout tout seuls'}
      right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />} />}>
      {err ? <Empty icon="🔒" title="Indisponible" text={err} /> : !v || !c ? <SkeletonCards count={4} height={90} /> : <>

        <StatStrip items={[
          { label: 'Statut', value: c.status === 'aucun' ? '—' : v.statusLabels[c.status].replace(' (commerçant)', ''), sub: registered ? 'enregistrée' : 'pas encore', color: registered ? T.ok : T.warn },
          { label: 'Étapes', value: `${done}/${v.steps.length}`, sub: 'pour être en règle' },
          { label: 'Documents', value: registered ? 'Factures' : 'Reçus', sub: v.tax ? (c.status === 'auto_entrepreneur' ? 'IFU' : c.tva ? `TVA ${c.tva} %` : 'sans TVA') : 'sans numéro' },
        ]} />

        <Panel title="Ce qui s'affiche partout" right={<Btn variant="primary" onClick={() => setEdit({ ...c })}><Icon name="edit" size={14} /> Modifier</Btn>}>
          <div style={{ fontSize: 14, lineHeight: 1.55, color: v.legal ? T.text : T.muted }}>
            {v.legal || 'Rien pour l\'instant : aucun numéro sur le site ni sur les documents. Dès que tu ajoutes ton NIF (ou ta carte auto-entrepreneur), il apparaît partout tout seul.'}
          </div>
          <div style={{ fontSize: 12.5, color: T.faint, marginTop: 10, lineHeight: 1.45 }}>
            Site (pied de page, mentions légales, CGV, emails) · devis · bons de réservation · contrats · factures.
          </div>
          {v.warnings.map((w, i) => <div key={i} style={{ marginTop: 8, fontSize: 12.5, color: T.warn }}>⚠️ {w}</div>)}
        </Panel>

        {([['avant', 'Avant de créer'], ['creation', 'La création'], ['apres', 'Juste après']] as const).map(([ph, t]) => {
          const list = v.steps.filter(s => (s.phase ?? 'creation') === ph);
          return list.length ? <List key={ph} title={`${t} · ${list.filter(s => s.done).length}/${list.length}`}>
            {list.map(s => <Item key={s.key} icon={s.done ? 'checkCircle' : 'clock'} color={s.done ? T.ok : T.muted} title={s.label}
              sub={<>{s.why}{s.manual && <span style={{ color: T.faint }}> · {s.done ? 'touche pour décocher' : 'touche quand c\'est fait'}</span>}{!s.manual && !s.done && <span style={{ color: T.faint }}> · se coche quand tu ajoutes le numéro</span>}</>}
              onClick={s.manual ? () => void toggle(s.key) : undefined} />)}
          </List> : null;
        })}

        {c.status === 'auto_entrepreneur' && <Panel title={`Plafond auto-entrepreneur ${new Date().getFullYear()}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, marginBottom: 8 }}>
            <span>{v.ae.ca.toLocaleString('fr-FR')} DA</span><span style={{ color: T.muted }}>/ {v.ae.ceiling.toLocaleString('fr-FR')} DA</span>
          </div>
          <div style={{ height: 8, borderRadius: 8, background: tone(T.text, 0.08), overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, v.ae.pct)}%`, height: '100%', background: v.ae.pct >= 80 ? T.bad : T.ok }} />
          </div>
          <div style={{ fontSize: 12, color: T.faint, marginTop: 8 }}>Je te préviens à 80 % et à 100 % (chiffre d'affaires, pas bénéfice).</div>
        </Panel>}

        <Panel title="Tes obligations">
          {v.obligations.map((o, i) => <div key={i} style={{ fontSize: 13.5, lineHeight: 1.5, padding: '5px 0', borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>• {o}</div>)}
          <div style={{ fontSize: 12, color: T.faint, marginTop: 8 }}>Repères généraux — à valider avec ton comptable (la loi de finances change chaque année).</div>
        </Panel>

        <List title={registered ? 'Factures' : 'Reçus'} right={<Btn variant="soft" onClick={() => setInv({ client: '', payment: '', nif: '' })}><Icon name="plus" size={13} /> {registered ? 'Facture' : 'Reçu'}</Btn>}>
          {v.invoices.length ? v.invoices.map(r => <Item key={r.no} icon="file" color={r.kind === 'facture' ? T.accent : T.muted} title={`${r.no} · ${r.client}`} sub={dm(r.date)}
            value={money(r.ttc, /eur/i.test(r.currency) ? 'EUR' : 'DZD')} onClick={r.url ? () => window.open(r.url, '_blank') : undefined} chevron={!!r.url} />)
            : <div style={{ padding: 14, fontSize: 13, color: T.muted, lineHeight: 1.5 }}>Numérotées sans trou (FIK-{new Date().getFullYear()}-0001…), une par réservation, archivées. Tu peux aussi dire à Dzaryx : « fais la facture de Belarbi ».</div>}
        </List>
      </>}

      {edit && <Sheet title="Ma société" subtitle="Ce que tu remplis apparaît partout" onClose={() => setEdit(null)}
        footer={<Btn variant="primary" onClick={() => void save()} disabled={busy} style={{ width: '100%' }}>{busy ? 'Enregistrement…' : 'Enregistrer partout'}</Btn>}>
        <Field label="Statut">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {ORDER.map(s => <Pill key={s} on={edit.status === s} onClick={() => setEdit({ ...edit, status: s })}>{v?.statusLabels[s] ?? s}</Pill>)}
          </div>
        </Field>
        {FIELDS.filter(f => !f.show || f.show(edit)).map(f => (
          <Field key={f.k} label={f.label} hint={f.hint}>
            <input style={inputStyle} value={String(edit[f.k] ?? '')} placeholder={f.ph} onChange={e => setEdit({ ...edit, [f.k]: e.target.value })} />
          </Field>
        ))}
        {edit.status !== 'auto_entrepreneur' && edit.status !== 'aucun' && <Field label="TVA sur tes factures" hint="19 % = taux normal · 9 % = certains services touristiques (jusqu'à fin 2027) · 0 = demande à ton comptable.">
          <div style={{ display: 'flex', gap: 6 }}>
            {([0, 9, 19] as const).map(t => <Pill key={t} on={(edit.tva ?? 0) === t} onClick={() => setEdit({ ...edit, tva: t })}>{t ? `${t} %` : 'Aucune'}</Pill>)}
          </div>
        </Field>}
        {edit.status === 'auto_entrepreneur' && <div style={{ fontSize: 12.5, color: T.muted, marginBottom: 12 }}>Auto-entrepreneur : IFU sur le chiffre d'affaires, pas de TVA sur tes factures.</div>}
      </Sheet>}

      {inv && <Sheet title={registered ? 'Nouvelle facture' : 'Nouveau reçu'} subtitle={registered ? 'Depuis une réservation' : 'Sans NIF : un reçu, pas une facture'} onClose={() => setInv(null)}
        footer={<Btn variant="primary" onClick={() => void makeInvoice()} disabled={busy || !inv.client.trim()} style={{ width: '100%' }}>{busy ? 'Création…' : 'Créer le PDF'}</Btn>}>
        <Field label="Client (nom de la réservation)"><input style={inputStyle} value={inv.client} placeholder="Belarbi" onChange={e => setInv({ ...inv, client: e.target.value })} /></Field>
        <Field label="Mode de paiement"><input style={inputStyle} value={inv.payment} placeholder="Espèces, virement, Wise…" onChange={e => setInv({ ...inv, payment: e.target.value })} /></Field>
        {registered && <Field label="NIF du client (si c'est une entreprise)"><input style={inputStyle} value={inv.nif} onChange={e => setInv({ ...inv, nif: e.target.value })} /></Field>}
        <Badge color={T.muted}>Une seule pièce par réservation : la numérotation reste sans trou.</Badge>
      </Sheet>}
    </Screen>
  );
}
