import { askOk } from '../ui/Dialog.tsx';
import { errMsg } from '../../services/errors.ts';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, PageHeader, Screen, Segmented, Btn, Sheet, Field, inputStyle, Badge, Empty, HeadBtn, Avatar, waLink } from '../ui/Kit.tsx';
import { Panel, List, Item, StatStrip, Choice, Pill, LinkBtn, More, IconTile } from '../ui/Pro.tsx';
import { SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// GESTION DE BIENS (04/12, Kouider) : les propriétaires qui veulent nous confier leur appartement / maison.
// Grille (modifiable, connue de Dzaryx partout), simulateur « combien je gagne », message prêt FR / darija / arabe,
// suivi des propriétaires intéressés (remplis tout seuls depuis WhatsApp). 26/12 : trois onglets, chaque fiche s'enregistre d'un bouton. PRIVÉ : /api/gestion (compte Kouider).

interface Grille { pct: number; pctMulti: number; multiFrom: number; rienSiVide: boolean; menage: string; longueRecherche: string; longueGestion: string; inclus: string[]; meuble: string; note: string }
type PStatus = 'nouveau' | 'offre envoyée' | 'en discussion' | 'signé' | 'perdu';
interface Prospect { chat: string; text: string; at: string; updated: string; status: PStatus; biens?: number; note?: string; source: string }
interface Sim { biens: number; prixNuit: number; occupation: number; devise: 'DZD' | 'EUR'; pct: number; nuitsMois: number; loyerMois: number; commissionMois: number; proprioMois: number; proprioAn: number; commissionAn: number; parBienMois: number }
type Lang = 'fr' | 'dz' | 'ar';

const ST_COL: Record<PStatus, string> = { nouveau: T.accent, 'offre envoyée': T.warn, 'en discussion': T.violet, signé: T.ok, perdu: T.muted };
const STATUSES: PStatus[] = ['nouveau', 'offre envoyée', 'en discussion', 'signé', 'perdu'];
const SAISONS = [{ id: 35, label: 'Hiver' }, { id: 50, label: 'Moyenne' }, { id: 80, label: 'Été et fêtes' }];
const amt = (n: number, d: 'DZD' | 'EUR') => `${Math.round(n).toLocaleString('fr-FR')} ${d === 'EUR' ? '€' : 'DA'}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export default function GestionScreen() {
  const [g, setG] = useState<Grille | null>(null);
  const [ps, setPs] = useState<Prospect[]>([]);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2600); };
  const [tab, setTab] = useState<'gens' | 'simu' | 'grille'>('gens');
  const [filter, setFilter] = useState<PStatus | 'tous'>('tous');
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
  const [d, setD] = useState<{ status: PStatus; biens: string; note: string; text: string }>({ status: 'nouveau', biens: '', note: '', text: '' });
  const [add, setAdd] = useState<{ chat: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await apiFetch<{ grille: Grille; prospects: Prospect[] }>('/api/gestion'); setG(r.grille); setPs(r.prospects); setErr(''); }
    catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);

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

  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); flash('Message copié'); } catch { flash('Copie impossible'); } };

  const saveGrille = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const body = { pct: Number(edit.pct), pctMulti: Number(edit.pctMulti), multiFrom: Number(edit.multiFrom), menage: edit.menage, longueRecherche: edit.longueRecherche,
        longueGestion: edit.longueGestion, meuble: edit.meuble, note: edit.note, inclus: (edit.inclus || '').split('\n') };
      const r = await apiFetch<{ grille: Grille }>('/api/gestion/grille', { method: 'PUT', body: JSON.stringify(body) });
      setG(r.grille); setEdit(null); flash('Grille enregistrée, Dzaryx l\'utilise tout de suite');
    } catch (e) { flash(errMsg(e)); } finally { setBusy(false); }
  };
  const resetGrille = async () => {
    if (!(await askOk('Remettre la grille d\'origine ? Tes changements seront perdus.', { danger: true, ok: 'Remettre' }))) return;
    setBusy(true);
    try { const r = await apiFetch<{ grille: Grille }>('/api/gestion/grille/reset', { method: 'POST' }); setG(r.grille); setEdit(null); flash('Grille d\'origine remise'); }
    catch (e) { flash(errMsg(e)); } finally { setBusy(false); }
  };
  const patchP = async (body: Record<string, unknown>, done = 'Enregistré') => {
    setBusy(true);
    try { const r = await apiFetch<{ prospects: Prospect[] }>('/api/gestion/prospects', { method: 'POST', body: JSON.stringify(body) }); setPs(r.prospects); flash(done); return r.prospects; }
    catch (e) { flash(errMsg(e)); return null; } finally { setBusy(false); }
  };
  const openP = (p: Prospect) => { setD({ status: p.status, biens: p.biens ? String(p.biens) : '', note: p.note ?? '', text: p.text }); setOpen(p); };
  const saveP = async () => {
    if (!open) return;
    const n = Number(d.biens) || 0;
    const body = { ...(d.status !== open.status ? { status: d.status } : {}), ...(n && n !== open.biens ? { biens: n } : {}), ...(d.note !== (open.note ?? '') ? { note: d.note } : {}), ...(d.text.trim() && d.text.trim() !== open.text ? { text: d.text.trim() } : {}) };
    if (!Object.keys(body).length) { setOpen(null); return; }
    if (await patchP({ chat: open.chat, ...body }, d.status === 'signé' && open.status !== 'signé' ? 'Signé : sa fiche est aussi dans Partenaires' : 'Enregistré')) setOpen(null);
  };
  const removeP = async (p: Prospect) => { if ((await askOk(`Supprimer ${p.chat} de la liste ?${p.status === 'signé' ? '\n\nSa fiche dans Partenaires reste.' : ''}`, { danger: true, ok: 'Supprimer' })) && await patchP({ chat: p.chat, remove: true }, 'Supprimé')) setOpen(null); };
  const editGrille = () => g && setEdit({ pct: String(g.pct), pctMulti: String(g.pctMulti), multiFrom: String(g.multiFrom), menage: g.menage, longueRecherche: g.longueRecherche, longueGestion: g.longueGestion, meuble: g.meuble, note: g.note, inclus: g.inclus.join('\n') });

  const header = <PageHeader title="Gestion de biens" compact subtitle="Les logements qu'on te confie" right={<HeadBtn icon="＋" label="Ajouter" onClick={() => setAdd({ chat: '', text: '' })} />} />;
  if (err && !g) return <Screen header={header}><Empty icon="⚠️" title="Chargement impossible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /></Screen>;
  if (!g) return <Screen header={header}><SkeletonCards /></Screen>;

  const count = (s: PStatus) => ps.filter(p => p.status === s).length;
  const active = ps.length - count('perdu') - count('signé'), biensSignes = ps.filter(p => p.status === 'signé').reduce((a, p) => a + (p.biens ?? 1), 0);
  const shown = filter === 'tous' ? ps : ps.filter(p => p.status === filter);
  const used = STATUSES.filter(count);
  const rows: Array<[string, string, string]> = [['calendar', 'Location courte durée', `${g.pct} % des loyers encaissés${g.rienSiVide ? ', rien si le bien n\'est pas loué' : ''}`], ['building', `Dès ${g.multiFrom} biens`, `${g.pctMulti} % sur chacun`], ['sparkles', 'Ménage', g.menage], ['key', 'À l\'année, trouver le locataire', g.longueRecherche], ['file', 'À l\'année, gestion', g.longueGestion], ['home', 'Bien vide ou à meubler', g.meuble], ...(g.note ? [['edit', 'Note', g.note] as [string, string, string]] : [])];

  return (
    <Screen toast={toast} header={header}>
      <StatStrip items={[
        { label: 'En cours', value: active, sub: active > 1 ? 'propriétaires' : 'propriétaire' },
        { label: 'Signés', value: count('signé'), sub: biensSignes ? `${biensSignes} bien${biensSignes > 1 ? 's' : ''}` : 'aucun bien', color: count('signé') ? T.ok : undefined },
        { label: 'Commission', value: `${g.pct} %`, sub: `${g.pctMulti} % dès ${g.multiFrom} biens` },
      ]} />
      <Segmented gap={14} value={tab} onChange={setTab} items={[{ id: 'gens', label: 'Propriétaires', count: ps.length || undefined }, { id: 'simu', label: 'Simuler' }, { id: 'grille', label: 'Grille' }]} />

      {tab === 'gens' && <>
        {used.length > 1 && <div className="dz-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', marginBottom: 12 }}><Pill on={filter === 'tous'} onClick={() => setFilter('tous')}>Tous</Pill>{used.map(s => <Pill key={s} on={filter === s} onClick={() => setFilter(s)}>{cap(s)} {count(s)}</Pill>)}</div>}
        {!ps.length ? <Empty icon="🏠" title="Personne pour l'instant" text="Ceux qui écrivent sur WhatsApp pour confier un bien arrivent ici tout seuls." action={<Btn variant="primary" onClick={() => setAdd({ chat: '', text: '' })}>Ajouter un propriétaire</Btn>} />
          : <List>{shown.map(p => <Item key={p.chat} lead={/[a-zà-ÿ]/i.test(p.chat) ? <Avatar name={p.chat} size={44} /> : <IconTile i="user" color={T.accent} size={44} />} title={p.chat} sub={p.text.slice(0, 80)} chevron onClick={() => openP(p)}
            right={<div style={{ textAlign: 'right' }}><Badge color={ST_COL[p.status]}>{cap(p.status)}</Badge><div style={{ fontSize: 11.5, color: T.faint, marginTop: 5 }}>{p.biens ? `${p.biens} bien${p.biens > 1 ? 's' : ''} · ` : ''}{day(p.updated)}</div></div>} />)}</List>}
      </>}

      {tab === 'simu' && <>
        <Panel title="Ce que le propriétaire gagne">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <Field label="Nombre de biens"><input style={inputStyle} inputMode="numeric" value={biens} onChange={e => setBiens(e.target.value.replace(/\D/g, '').slice(0, 3))} /></Field>
            <Field label="Prix par nuit"><input style={inputStyle} inputMode="numeric" value={prix} onChange={e => setPrix(e.target.value)} /></Field>
          </div>
          <Segmented gap={14} value={devise} onChange={setDevise} items={[{ id: 'DZD', label: 'Dinars' }, { id: 'EUR', label: 'Euros' }]} />
          <Field label={`Rempli à ${occ} %, environ ${Math.round(30 * occ / 100)} nuits par mois`}>
            <input type="range" aria-label="Remplissage" min={10} max={100} step={5} value={occ} onChange={e => setOcc(Number(e.target.value))} style={{ width: '100%', accentColor: T.accent }} />
          </Field>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{SAISONS.map(s => <Pill key={s.id} on={occ === s.id} onClick={() => setOcc(s.id)}>{s.label}</Pill>)}</div>
        </Panel>
        {sim && <StatStrip items={[
          { label: 'Lui, par mois', value: amt(sim.proprioMois, sim.devise), sub: sim.biens > 1 ? `${amt(sim.parBienMois, sim.devise)} par bien` : undefined, color: T.ok },
          { label: 'Toi, par mois', value: amt(sim.commissionMois, sim.devise), sub: `${sim.pct} %, soit ${amt(sim.commissionAn, sim.devise)} par an` },
        ]} />}
        <Panel title="Message prêt à envoyer" right={<LinkBtn color={T.accent} onClick={() => void copy(msg)}>Copier</LinkBtn>}>
          <Segmented gap={14} value={lang} onChange={setLang} items={[{ id: 'fr', label: 'Français' }, { id: 'dz', label: 'Darija' }, { id: 'ar', label: 'العربية' }]} />
          <div dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ whiteSpace: 'pre-wrap', fontSize: 14.5, lineHeight: 1.55, background: T.surface2, borderRadius: 16, padding: 14, marginBottom: 10 }}>{msg || '…'}</div>
          <Choice on={withSim} onClick={() => setWithSim(!withSim)} title="Ajouter l'estimation" sub="Ce que lui gagnerait, jamais ta commission en chiffres" />
          <Choice on={excuse} onClick={() => setExcuse(!excuse)} title="S'excuser du retard" />
        </Panel>
      </>}

      {tab === 'grille' && <>
        <List title="Ta grille" right={<LinkBtn color={T.accent} onClick={editGrille}>Modifier</LinkBtn>}>{rows.map(([i, l, v]) => <Item key={l} icon={i} color={T.accent} title={l} sub={<span style={{ whiteSpace: 'normal' }}>{cap(v)}</span>} onClick={editGrille} />)}</List>
        <Panel title="Compris dans la commission">{g.inclus.map(x => <div key={x} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: 14, lineHeight: 1.45 }}><span style={{ color: T.ok, flexShrink: 0 }}>✓</span>{cap(x)}</div>)}</Panel>
        <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, padding: '0 4px' }}>Dzaryx donne ces tarifs aux propriétaires, sur WhatsApp comme sur Telegram.</div>
      </>}

      {edit && (
        <Sheet title="Modifier la grille" subtitle="Dzaryx utilise ces tarifs partout" onClose={() => setEdit(null)}
          footer={<><Btn variant="primary" style={{ flex: 1 }} onClick={() => void saveGrille()} disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer partout'}</Btn><More title="Grille" items={[{ icon: 'refresh', label: 'Remettre la grille d\'origine', danger: true, onClick: () => void resetGrille() }]} /></>}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <Field label="Ma part %"><input style={inputStyle} inputMode="decimal" value={edit.pct} onChange={e => setEdit({ ...edit, pct: e.target.value })} /></Field>
            <Field label="Plusieurs %"><input style={inputStyle} inputMode="decimal" value={edit.pctMulti} onChange={e => setEdit({ ...edit, pctMulti: e.target.value })} /></Field>
            <Field label="Dès (biens)"><input style={inputStyle} inputMode="numeric" value={edit.multiFrom} onChange={e => setEdit({ ...edit, multiFrom: e.target.value })} /></Field>
          </div>
          <Field label="Ménage"><input style={inputStyle} value={edit.menage} onChange={e => setEdit({ ...edit, menage: e.target.value })} /></Field>
          <Field label="Compris, une ligne par service"><textarea style={{ ...inputStyle, minHeight: 150 }} value={edit.inclus} onChange={e => setEdit({ ...edit, inclus: e.target.value })} /></Field>
          <Field label="À l'année, trouver le locataire"><input style={inputStyle} value={edit.longueRecherche} onChange={e => setEdit({ ...edit, longueRecherche: e.target.value })} /></Field>
          <Field label="À l'année, gestion mensuelle"><input style={inputStyle} value={edit.longueGestion} onChange={e => setEdit({ ...edit, longueGestion: e.target.value })} /></Field>
          <Field label="Bien vide ou à meubler"><textarea style={{ ...inputStyle, minHeight: 80 }} value={edit.meuble} onChange={e => setEdit({ ...edit, meuble: e.target.value })} /></Field>
          <Field label="Note en plus"><input style={inputStyle} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></Field>
        </Sheet>
      )}

      {open && (
        <Sheet title={open.chat} subtitle={`Depuis le ${day(open.at)}${open.source === 'whatsapp' ? ', arrivé par WhatsApp' : ''}`} onClose={() => setOpen(null)}
          footer={<><Btn variant="primary" style={{ flex: 1 }} disabled={busy} onClick={() => void saveP()}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Btn>
            {waLink(open.chat) && <Btn style={{ flex: 1 }} onClick={() => window.open(waLink(open.chat, msg) ?? '', '_blank')}>WhatsApp</Btn>}
            <More title={open.chat} items={[{ icon: 'copy', label: 'Copier le message prêt', onClick: () => void copy(msg) }, { icon: 'trash', label: 'Supprimer', danger: true, onClick: () => void removeP(open) }]} /></>}>
          <Field label="Où on en est"><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{STATUSES.map(s => <Pill key={s} on={d.status === s} onClick={() => setD({ ...d, status: s })}>{cap(s)}</Pill>)}</div></Field>
          <Field label="Nombre de biens"><input style={inputStyle} inputMode="numeric" value={d.biens} onChange={e => setD({ ...d, biens: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></Field>
          <Field label="Ce qu'il veut"><textarea style={{ ...inputStyle, minHeight: 90 }} value={d.text} onChange={e => setD({ ...d, text: e.target.value })} /></Field>
          <Field label="Note pour toi"><textarea style={{ ...inputStyle, minHeight: 80 }} value={d.note} onChange={e => setD({ ...d, note: e.target.value })} /></Field>
          {waLink(open.chat) && <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5 }}>« WhatsApp » ouvre la conversation avec le message de l'onglet Simuler déjà écrit.</div>}
        </Sheet>
      )}

      {add && (
        <Sheet title="Ajouter un propriétaire" onClose={() => setAdd(null)}
          footer={<Btn variant="primary" style={{ width: '100%' }} disabled={busy || !add.chat.trim() || !add.text.trim()} onClick={() => void (async () => { if (await patchP({ chat: add.chat.trim(), text: add.text.trim() }, 'Ajouté')) setAdd(null); })()}>Ajouter</Btn>}>
          <Field label="Numéro ou nom"><input style={inputStyle} value={add.chat} placeholder="+213 …" onChange={e => setAdd({ ...add, chat: e.target.value })} /></Field>
          <Field label="Ce qu'il veut"><textarea style={{ ...inputStyle, minHeight: 100 }} value={add.text} placeholder="3 F3 neufs à Oran Est, gestion complète…" onChange={e => setAdd({ ...add, text: e.target.value })} /></Field>
        </Sheet>
      )}
    </Screen>
  );
}
