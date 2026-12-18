import { askOk } from '../ui/Dialog';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Badge, Empty, HeadBtn, waLink } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Choice, Pill } from '../ui/Pro.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';

// GESTION DE BIENS (04/12, Kouider) : les propriétaires qui veulent nous confier leur appartement / maison.
// Grille (modifiable, connue de Dzaryx partout), simulateur « combien je gagne », message prêt FR / darija / arabe,
// suivi des propriétaires intéressés (remplis tout seuls depuis WhatsApp). PRIVÉ : /api/gestion (compte Kouider).

interface Grille { pct: number; pctMulti: number; multiFrom: number; rienSiVide: boolean; menage: string; longueRecherche: string; longueGestion: string; inclus: string[]; meuble: string; note: string }
type PStatus = 'nouveau' | 'offre envoyée' | 'en discussion' | 'signé' | 'perdu';
interface Prospect { chat: string; text: string; at: string; updated: string; status: PStatus; biens?: number; note?: string; source: string }
interface Sim { biens: number; prixNuit: number; occupation: number; devise: 'DZD' | 'EUR'; pct: number; nuitsMois: number; loyerMois: number; commissionMois: number; proprioMois: number; proprioAn: number; commissionAn: number; parBienMois: number }
type Lang = 'fr' | 'dz' | 'ar';

const ST_COL: Record<PStatus, string> = { nouveau: T.accent, 'offre envoyée': T.warn, 'en discussion': T.violet, signé: T.ok, perdu: T.muted };
const STATUSES: PStatus[] = ['nouveau', 'offre envoyée', 'en discussion', 'signé', 'perdu'];
const SAISONS = [{ id: 35, label: 'Hiver ~35 %' }, { id: 50, label: 'Moyenne ~50 %' }, { id: 80, label: 'Été / fêtes ~80 %' }];
const amt = (n: number, d: 'DZD' | 'EUR') => `${Math.round(n).toLocaleString('fr-FR')} ${d === 'EUR' ? '€' : 'DA'}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

export default function GestionScreen() {
  const [g, setG] = useState<Grille | null>(null);
  const [ps, setPs] = useState<Prospect[]>([]);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2600); };
  // simulateur
  const [biens, setBiens] = useState('3');
  const [prix, setPrix] = useState('8000');
  const [devise, setDevise] = useState<'DZD' | 'EUR'>('DZD');
  const [occ, setOcc] = useState(50);
  const [sim, setSim] = useState<Sim | null>(null);
  // message
  const [lang, setLang] = useState<Lang>('fr');
  const [excuse, setExcuse] = useState(false);
  const [withSim, setWithSim] = useState(false);
  const [msg, setMsg] = useState('');
  // feuilles
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [open, setOpen] = useState<Prospect | null>(null);
  const [add, setAdd] = useState<{ chat: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await apiFetch<{ grille: Grille; prospects: Prospect[] }>('/api/gestion'); setG(r.grille); setPs(r.prospects); setErr(''); }
    catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const simBody = () => ({ biens: Number(biens) || 1, prixNuit: Number(prix.replace(/\s/g, '')) || 0, occupation: occ, devise });
  useEffect(() => {
    if (!g) return;
    const t = setTimeout(() => { apiFetch<{ sim: Sim }>('/api/gestion/simuler', { method: 'POST', body: JSON.stringify(simBody()) }).then(r => setSim(r.sim)).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [g, biens, prix, devise, occ]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!g) return;
    const t = setTimeout(() => {
      apiFetch<{ text: string }>('/api/gestion/message', { method: 'POST', body: JSON.stringify({ lang, excuse, withSim, ...(withSim ? simBody() : { biens: 0 }) }) })
        .then(r => setMsg(r.text)).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [g, lang, excuse, withSim, biens, prix, devise, occ]);   // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); flash('📋 Message copié'); } catch { flash('Copie impossible'); } };

  const saveGrille = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const body = { pct: Number(edit.pct), pctMulti: Number(edit.pctMulti), multiFrom: Number(edit.multiFrom), menage: edit.menage, longueRecherche: edit.longueRecherche,
        longueGestion: edit.longueGestion, meuble: edit.meuble, note: edit.note, inclus: (edit.inclus || '').split('\n') };
      const r = await apiFetch<{ grille: Grille }>('/api/gestion/grille', { method: 'PUT', body: JSON.stringify(body) });
      setG(r.grille); setEdit(null); flash('✅ Grille enregistrée — Dzaryx l\'utilise tout de suite');
    } catch (e) { flash(errMsg(e)); } finally { setBusy(false); }
  };
  const resetGrille = async () => {
    setBusy(true);
    try { const r = await apiFetch<{ grille: Grille }>('/api/gestion/grille/reset', { method: 'POST' }); setG(r.grille); setEdit(null); flash('Grille d\'origine remise'); }
    catch { flash('Erreur'); } finally { setBusy(false); }
  };
  const patchP = async (body: Record<string, unknown>, done = '✅ Enregistré') => {
    setBusy(true);
    try { const r = await apiFetch<{ prospects: Prospect[] }>('/api/gestion/prospects', { method: 'POST', body: JSON.stringify(body) }); setPs(r.prospects); flash(done); return r.prospects; }
    catch (e) { flash(errMsg(e)); return null; } finally { setBusy(false); }
  };

  if (err) return <Screen header={<PageHeader eyebrow="FIK" title="Gestion de biens" />}><Empty icon="⚠️" title="Chargement impossible" text={err} action={<Btn onClick={load}>Réessayer</Btn>} /></Screen>;
  if (!g) return <Screen header={<PageHeader eyebrow="FIK" title="Gestion de biens" />}><SkeletonCards /></Screen>;

  const active = ps.filter(p => p.status !== 'perdu' && p.status !== 'signé').length;
  const signed = ps.filter(p => p.status === 'signé').length;

  return (
    <Screen toast={toast} header={<PageHeader eyebrow="FIK · PROPRIÉTAIRES" title="Gestion de biens" subtitle="Ceux qui nous confient leur appartement ou leur maison"
      right={<HeadBtn icon="✏️" label="Grille" onClick={() => setEdit({ pct: String(g.pct), pctMulti: String(g.pctMulti), multiFrom: String(g.multiFrom), menage: g.menage, longueRecherche: g.longueRecherche, longueGestion: g.longueGestion, meuble: g.meuble, note: g.note, inclus: g.inclus.join('\n') })} />} />}>

      <StatStrip items={[
        { label: 'Commission', value: `${g.pct} %`, sub: `${g.pctMulti} % dès ${g.multiFrom} biens`, color: T.accent },
        { label: 'En cours', value: active, sub: 'propriétaires', color: T.warn },
        { label: 'Signés', value: signed, sub: 'biens gérés', color: T.ok },
      ]} />

      <List title="Propriétaires intéressés" right={<Btn onClick={() => setAdd({ chat: '', text: '' })}>+ Ajouter</Btn>}>
        {ps.length === 0 && <div style={{ padding: 16, color: T.muted, fontSize: 14 }}>Personne pour l'instant. Ceux qui écrivent sur WhatsApp pour confier un bien arrivent ici tout seuls.</div>}
        {ps.map(p => (
          <Item key={p.chat} icon="home" color={ST_COL[p.status]} title={p.chat} sub={p.text.slice(0, 90)}
            right={<div style={{ textAlign: 'right' }}><Badge color={ST_COL[p.status]}>{p.status}</Badge><div style={{ fontSize: 11, color: T.faint, marginTop: 4 }}>{day(p.updated)}{p.biens ? ` · ${p.biens} biens` : ''}</div></div>}
            onClick={() => setOpen(p)} />
        ))}
      </List>

      <Panel title="Notre grille" right={<span style={{ fontSize: 12, color: T.muted }}>Dzaryx la donne aux propriétaires</span>}>
        <div style={{ display: 'grid', gap: 10, fontSize: 14, lineHeight: 1.45 }}>
          <div><b>Courte durée</b> : {g.pct} % des loyers encaissés{g.rienSiVide ? ', rien si le bien n\'est pas loué' : ''}. Dès {g.multiFrom} biens : <b>{g.pctMulti} %</b>.</div>
          <div><b>Ménage</b> : {g.menage}.</div>
          <div><b>Compris</b> :<ul style={{ margin: '4px 0 0', paddingLeft: 18, color: T.muted }}>{g.inclus.map(x => <li key={x}>{x}</li>)}</ul></div>
          <div><b>À l'année</b> : recherche du locataire = {g.longueRecherche} ; gestion : {g.longueGestion}.</div>
          <div style={{ color: T.muted }}>{g.meuble}</div>
          {g.note && <div style={{ color: T.muted }}>{g.note}</div>}
        </div>
      </Panel>

      <Panel title="Simulateur : combien gagne le propriétaire ?">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10 }}>
          <Field label="Biens"><input style={inputStyle} inputMode="numeric" value={biens} onChange={e => setBiens(e.target.value)} /></Field>
          <Field label={`Prix / nuit (${devise === 'EUR' ? '€' : 'DA'})`}><input style={inputStyle} inputMode="numeric" value={prix} onChange={e => setPrix(e.target.value)} /></Field>
        </div>
        <div style={{ display: 'flex', gap: 6, margin: '8px 0', flexWrap: 'wrap' }}>
          <Pill on={devise === 'DZD'} onClick={() => setDevise('DZD')}>DA</Pill>
          <Pill on={devise === 'EUR'} onClick={() => setDevise('EUR')}>€</Pill>
          <span style={{ width: 8 }} />
          {SAISONS.map(s => <Pill key={s.id} on={occ === s.id} onClick={() => setOcc(s.id)}>{s.label}</Pill>)}
        </div>
        <Field label={`Remplissage : ${occ} % (≈ ${Math.round(30 * occ / 100)} nuits / mois)`}>
          <input type="range" min={10} max={100} step={5} value={occ} onChange={e => setOcc(Number(e.target.value))} style={{ width: '100%' }} />
        </Field>
        {sim && <>
          <StatStrip items={[
            { label: 'Propriétaire / mois', value: amt(sim.proprioMois, sim.devise), sub: `${amt(sim.parBienMois, sim.devise)} par bien`, color: T.ok },
            { label: `FIK ${sim.pct} % / mois`, value: amt(sim.commissionMois, sim.devise), sub: `${amt(sim.commissionAn, sim.devise)} / an`, color: T.accent },
          ]} />
          <div style={{ fontSize: 12, color: T.faint, marginTop: 6 }}>Loyers encaissés ≈ {amt(sim.loyerMois, sim.devise)} / mois. Estimation : le remplissage réel dépend de la saison.</div>
        </>}
      </Panel>

      <Panel title="Message prêt à envoyer">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <Pill on={lang === 'fr'} onClick={() => setLang('fr')}>Français</Pill>
          <Pill on={lang === 'dz'} onClick={() => setLang('dz')}>Darija</Pill>
          <Pill on={lang === 'ar'} onClick={() => setLang('ar')}>العربية</Pill>
        </div>
        <Choice on={excuse} onClick={() => setExcuse(!excuse)} title="S'excuser du retard" />
        <Choice on={withSim} onClick={() => setWithSim(!withSim)} title="Ajouter l'estimation du simulateur" sub="ce que LUI gagnerait (jamais notre commission en chiffres)" />
        <div dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5, background: T.surface2, border: `1px solid ${T.line}`, borderRadius: 14, padding: 12, margin: '10px 0' }}>{msg || '…'}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn variant="primary" onClick={() => copy(msg)}>Copier</Btn>
        </div>
        <div style={{ fontSize: 12, color: T.faint, marginTop: 8 }}>Pour l'envoyer à un propriétaire précis : touche-le dans la liste au-dessus → « Ouvrir WhatsApp ». Ou dis à Dzaryx : « envoie l'offre gestion à +213… ».</div>
      </Panel>

      {edit && (
        <Sheet title="Modifier la grille" subtitle="Dzaryx utilise ces tarifs partout (WhatsApp, nuit, Telegram)" onClose={() => setEdit(null)}
          footer={<div style={{ display: 'flex', gap: 8 }}><Btn onClick={resetGrille} disabled={busy}>Remettre d'origine</Btn><Btn variant="primary" onClick={saveGrille} disabled={busy}>Enregistrer</Btn></div>}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <Field label="Commission %"><input style={inputStyle} inputMode="decimal" value={edit.pct} onChange={e => setEdit({ ...edit, pct: e.target.value })} /></Field>
            <Field label="Multi %"><input style={inputStyle} inputMode="decimal" value={edit.pctMulti} onChange={e => setEdit({ ...edit, pctMulti: e.target.value })} /></Field>
            <Field label="Dès (biens)"><input style={inputStyle} inputMode="numeric" value={edit.multiFrom} onChange={e => setEdit({ ...edit, multiFrom: e.target.value })} /></Field>
          </div>
          <Field label="Ménage"><input style={inputStyle} value={edit.menage} onChange={e => setEdit({ ...edit, menage: e.target.value })} /></Field>
          <Field label="Compris (une ligne par service)"><textarea style={{ ...inputStyle, minHeight: 130 }} value={edit.inclus} onChange={e => setEdit({ ...edit, inclus: e.target.value })} /></Field>
          <Field label="À l'année : recherche du locataire"><input style={inputStyle} value={edit.longueRecherche} onChange={e => setEdit({ ...edit, longueRecherche: e.target.value })} /></Field>
          <Field label="À l'année : gestion mensuelle"><input style={inputStyle} value={edit.longueGestion} onChange={e => setEdit({ ...edit, longueGestion: e.target.value })} /></Field>
          <Field label="Bien vide / à meubler"><input style={inputStyle} value={edit.meuble} onChange={e => setEdit({ ...edit, meuble: e.target.value })} /></Field>
          <Field label="Note en plus (facultatif)"><input style={inputStyle} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></Field>
        </Sheet>
      )}

      {open && (
        <Sheet title={open.chat} subtitle={`Depuis le ${day(open.at)} · ${open.source}`} onClose={() => setOpen(null)}
          footer={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {waLink(open.chat) && <Btn variant="primary" onClick={() => window.open(waLink(open.chat, msg) ?? '', '_blank')}>Ouvrir WhatsApp + message</Btn>}
            <Btn variant="danger" onClick={async () => { if ((await askOk(`Supprimer ${open.chat} de la liste ?`)) && await patchP({ chat: open.chat, remove: true }, 'Supprimé')) setOpen(null); }} disabled={busy}>Supprimer</Btn>
          </div>}>
          <div style={{ fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap', marginBottom: 12 }}>« {open.text} »</div>
          <Field label="Où on en est">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {STATUSES.map(s => <Pill key={s} on={open.status === s} onClick={async () => { const l = await patchP({ chat: open.chat, status: s }, s === 'signé' ? '✅ Signé — il est maintenant dans PARTENAIRES (commission de la grille)' : '✅ Enregistré'); const n = l?.find(x => x.chat === open.chat); if (n) setOpen(n); }}>{s}</Pill>)}
            </div>
          </Field>
          <Field label="Nombre de biens"><input style={inputStyle} inputMode="numeric" defaultValue={open.biens ?? ''} onBlur={e => { const n = Number(e.target.value); if (n && n !== open.biens) void patchP({ chat: open.chat, biens: n }); }} /></Field>
          <Field label="Note"><textarea style={{ ...inputStyle, minHeight: 80 }} defaultValue={open.note ?? ''} onBlur={e => { if (e.target.value !== (open.note ?? '')) void patchP({ chat: open.chat, note: e.target.value }); }} /></Field>
        </Sheet>
      )}

      {add && (
        <Sheet title="Ajouter un propriétaire" onClose={() => setAdd(null)}
          footer={<Btn variant="primary" disabled={busy || !add.chat.trim() || !add.text.trim()} onClick={async () => { if (await patchP({ chat: add.chat.trim(), text: add.text.trim() }, '✅ Ajouté')) setAdd(null); }}>Ajouter</Btn>}>
          <Field label="Numéro ou nom"><input style={inputStyle} value={add.chat} placeholder="+213 …" onChange={e => setAdd({ ...add, chat: e.target.value })} /></Field>
          <Field label="Ce qu'il veut"><textarea style={{ ...inputStyle, minHeight: 90 }} value={add.text} placeholder="3 F3 neufs à Oran Est, gestion complète…" onChange={e => setAdd({ ...add, text: e.target.value })} /></Field>
        </Sheet>
      )}
    </Screen>
  );
}
