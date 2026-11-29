import { useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, tone, Sheet, Field, Btn, inputStyle, money } from '../ui/Kit.tsx';

// 29/11 (Kouider : « vente de voiture et appartement connectés avec le reste de Dzaryx : les demandes de clients, les leads,
// notre site… et on fait appartement ET maison, pas que appartement »).
// Une seule fenêtre « Tu as gagné combien ? » : ouverte depuis MON ARGENT (boutons Appart / maison, Vente voiture, Autre)
// ET depuis DEMANDES quand une demande est conclue. Elle relie le gain à la demande / au lead / au bien du site,
// peut clore la demande et passer le bien « loué / vendu » sur le site. Montants : serveur seulement (/api/mon-argent).

export type GainCat = 'appartement' | 'vente-voiture' | 'autre';
export type GainRef = { src: string; id: string; title?: string; kind?: string; closed?: boolean };
type Demande = { id: string; source: string; title: string; client_name?: string; status?: string; kind?: string; created_at?: string };
type Prop = { id: string; title?: string; type?: string; transaction?: string; status?: string; city?: string };

const KINDS = [['appartement', '🏢 Appartement'], ['maison', '🏠 Maison'], ['villa', '🏡 Villa'], ['studio', '🛏️ Studio']] as const;
const CLOSED = new Set(['perdu', 'conclu', 'sans suite', 'lost', 'won', 'refuse', 'refusé', 'CANCELLED', 'DELIVERED', 'FINALIZED', 'COMPLETED', 'REJECTED', 'DECLINED']);
const rawId = (id: string) => id.replace(/^(booking|dossier|import|lead|whatsapp|tiktok)-/, '');
/** Statut « gagné » de chaque source (mêmes codes que DEMANDES / le site). */
export const wonStatus = (src: string, kind?: string) =>
  src === 'dossier' ? (kind === 'immo' ? 'FINALIZED' : kind === 'pack' ? 'COMPLETED' : 'DELIVERED') : src === 'import' ? 'DELIVERED' : 'conclu';
const IMMO = /appart|maison|villa|studio|logement|immo|f[1-6]\b|chambre|s[ée]jour/i;
const CAR = /voiture|v[ée]hicule|auto|achat|clio|golf|import|tomobil/i;

export function GainSheet({ cat: cat0, ref0, onClose, onSaved }: { cat: GainCat; ref0?: GainRef; onClose: () => void; onSaved: (message: string, overview?: unknown) => void }) {
  const [cat, setCat] = useState<GainCat>(cat0);
  const [kind, setKind] = useState<string>(ref0?.kind && KINDS.some(k => k[0] === ref0.kind) ? ref0.kind : 'appartement');
  const [f, setF] = useState({ client: '', owner: '', amount: '', label: '' });
  const [ref, setRef] = useState<GainRef | null>(ref0 ?? null);
  const [dem, setDem] = useState<Demande[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [closeDem, setCloseDem] = useState(true);
  const [markProp, setMarkProp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    apiFetch<{ demandes: Demande[] }>('/api/demandes').then(r => setDem((r.demandes ?? []).filter(d => d.source !== 'booking' && !(d.status && CLOSED.has(d.status))))).catch(() => setDem([]));
    apiFetch<{ properties: Prop[] }>('/api/immo/properties').then(r => setProps((r.properties ?? []).filter(p => p.status !== 'vendu'))).catch(() => setProps([]));
  }, []);

  // Liens proposés : les demandes ouvertes qui parlent de logement (ou de voiture) d'abord, + les biens du site pour un logement
  const txt = (d: Demande) => `${d.title} ${d.kind ?? ''}`;
  const demFit = dem.filter(d => cat === 'appartement' ? IMMO.test(txt(d)) || d.kind === 'immo' : cat === 'vente-voiture' ? (CAR.test(txt(d)) || d.kind === 'voiture') && d.kind !== 'immo' : true);
  const demOther = dem.filter(d => !demFit.includes(d));
  const links: GainRef[] = [
    ...(cat === 'appartement' ? props.map(p => ({ src: 'property', id: String(p.id), title: [p.title, p.city].filter(Boolean).join(' · '), kind: p.type })) : []),
    ...[...demFit, ...demOther].slice(0, 25).map(d => ({ src: d.source, id: rawId(d.id), title: [d.client_name, d.title].filter(Boolean).join(' · ').slice(0, 70), kind: d.kind })),
  ];
  const ICON: Record<string, string> = { property: '🏠', lead: '🔔', dossier: '📁', import: '🛳️', whatsapp: '💬', tiktok: '🎵' };

  const gain = cat === 'appartement' ? Math.max(0, Number(f.client || 0) - Number(f.owner || 0)) : Number(f.amount || 0);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const refOut = ref ? { src: ref.src, id: ref.id, title: ref.title } : undefined;
      const body = cat === 'appartement' ? { cat, client: Number(f.client), owner: Number(f.owner || 0), kind, label: f.label, ref: refOut }
        : { cat, amount: Number(f.amount), label: f.label || (cat === 'autre' ? 'Heures sup' : ''), ref: refOut };
      const r = await apiFetch<{ message?: string; overview?: unknown }>('/api/mon-argent/add', { method: 'POST', body: JSON.stringify(body) });
      const extra: string[] = [];
      // Relié au reste : la demande passe « conclue » (WhatsApp / TikTok / lead / dossier du site), le bien passe loué / vendu sur le site
      if (ref && ref.src !== 'property' && closeDem && !ref.closed) {
        await apiFetch('/api/demandes/update', { method: 'POST', body: JSON.stringify({ source: ref.src, id: ref.id, status: wonStatus(ref.src, ref.kind) }) })
          .then(() => extra.push('demande conclue')).catch(() => extra.push('⚠️ demande pas mise à jour'));
      }
      if (ref && ref.src === 'property' && markProp) {
        const p = props.find(x => String(x.id) === ref.id);
        await apiFetch(`/api/immo/properties/${encodeURIComponent(ref.id)}`, { method: 'PATCH', body: JSON.stringify({ status: p?.transaction === 'vente' ? 'vendu' : 'loué' }) })
          .then(() => extra.push(p?.transaction === 'vente' ? 'bien « vendu » sur le site' : 'bien « loué » sur le site')).catch(() => extra.push('⚠️ site pas mis à jour'));
      }
      onSaved(`${r.message ?? 'Enregistré'}${extra.length ? ` · ${extra.join(' · ')}` : ''}`, r.overview);
    } catch (e) { setErr(e instanceof Error ? e.message.replace(/^API \d+: /, '').replace(/^\{"error":"|"\}$/g, '') : 'Erreur'); }
    finally { setBusy(false); }
  };
  const ok = cat === 'appartement' ? Number(f.client) > 0 && Number(f.owner || 0) <= Number(f.client) : Number(f.amount) > 0;
  const chip = (on: boolean) => ({ flexShrink: 0, padding: '8px 12px', borderRadius: 12, border: `1.5px solid ${on ? T.accent : T.line}`, background: on ? tone(T.accent, 0.14) : 'transparent', color: T.text, fontSize: 13.5, fontWeight: 700, fontFamily: T.font, cursor: 'pointer' } as const);

  return (
    <Sheet title="💰 Tu as gagné combien ?" subtitle={ref0 ? `Lié à : ${ref0.title ?? 'la demande'}` : 'Ça va dans MON ARGENT (privé)'} onClose={onClose}
      footer={<Btn variant="primary" disabled={busy || !ok} onClick={() => void save()} style={{ width: '100%' }}>{busy ? '…' : gain > 0 ? `Enregistrer ${money(gain)}` : 'Enregistrer'}</Btn>}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 12, overflowX: 'auto' }}>
        {([['appartement', '🏠 Appart / maison'], ['vente-voiture', '🚘 Vente voiture'], ['autre', '⏱️ Autre']] as const).map(([id, l]) => (
          <button key={id} onClick={() => setCat(id)} style={chip(cat === id)}>{l}</button>))}
      </div>
      {cat === 'appartement' ? <>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12, overflowX: 'auto' }}>
          {KINDS.map(([id, l]) => <button key={id} onClick={() => setKind(id)} style={chip(kind === id)}>{l}</button>)}
        </div>
        <Field label="Prix payé par le client (€)"><input inputMode="decimal" value={f.client} onChange={e => setF(s => ({ ...s, client: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
        <Field label="Prix du propriétaire (€)" hint={Number(f.client) > 0 ? `Ton bénéfice : ${money(gain)}` : 'Si c\'est ton bien, laisse 0'}><input inputMode="decimal" value={f.owner} onChange={e => setF(s => ({ ...s, owner: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>
      </> : <Field label={cat === 'vente-voiture' ? 'Ce que tu as gagné sur la vente (€)' : 'Montant gagné (€)'}><input inputMode="decimal" value={f.amount} onChange={e => setF(s => ({ ...s, amount: e.target.value.replace(',', '.') }))} style={inputStyle} /></Field>}

      {cat !== 'autre' && !ref0 && <>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: T.muted, margin: '4px 0 7px' }}>LIÉ À (demande, lead, bien du site) — facultatif</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 210, overflowY: 'auto', marginBottom: 12 }}>
          <button onClick={() => setRef(null)} style={{ ...chip(!ref), textAlign: 'left' }}>Rien</button>
          {links.map(l => (
            <button key={`${l.src}:${l.id}`} onClick={() => { setRef(l); if (l.src === 'property' && l.kind && KINDS.some(k => k[0] === l.kind)) setKind(l.kind); }} style={{ ...chip(ref?.src === l.src && ref.id === l.id), textAlign: 'left', fontWeight: 600 }}>
              {ICON[l.src] ?? '📌'} {l.title || 'Sans titre'}
            </button>))}
          {!links.length && <div style={{ fontSize: 13, color: T.muted }}>Aucune demande ouverte ni bien du site.</div>}
        </div>
      </>}
      {ref && ref.src !== 'property' && !ref.closed && <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginBottom: 10 }}><input type="checkbox" checked={closeDem} onChange={e => setCloseDem(e.target.checked)} /> Marquer la demande « conclue »</label>}
      {ref && ref.src === 'property' && <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginBottom: 10 }}><input type="checkbox" checked={markProp} onChange={e => setMarkProp(e.target.checked)} /> Le retirer des dispos du site (loué / vendu)</label>}
      <Field label="Note (facultatif)"><input value={f.label} placeholder={cat === 'autre' ? 'Heures sup' : cat === 'appartement' ? 'Quel logement, quel client' : 'Quelle voiture'} onChange={e => setF(s => ({ ...s, label: e.target.value }))} style={inputStyle} /></Field>
      {err && <div style={{ color: T.bad, fontSize: 13.5, fontWeight: 600 }}>{err}</div>}
    </Sheet>
  );
}
