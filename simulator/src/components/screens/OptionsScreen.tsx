import { errMsg as errText } from '../../services/errors.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../services/api.ts';
import { T, PageHeader, Screen, Btn, Sheet, Field, inputStyle, Empty, HeadBtn, waLink } from '../ui/Kit.tsx';
import { Panel, List, Item, Pill, Tabs } from '../ui/Pro.tsx';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { SearchPill, SkeletonCards } from '../ui/Premium.tsx';
import { firstLoad, useLive } from '../ui/live.ts';

// OPTIONS (18/12, Kouider : « rajoute des options auxquelles j'aurais pas pensé, au moins 70 »).
// Une seule page : on touche, ça répond. Tout est calculé par le serveur (/api/options) et rien n'est jamais envoyé tout seul.

type FieldType = 'voiture' | 'nombre' | 'date' | 'texte' | 'client' | 'langue' | 'mois';
interface FieldDef { k: string; label: string; type: FieldType; def?: string | number; opt?: boolean }
interface Opt { id: string; cat: string; title: string; hint: string; fields?: FieldDef[]; auto?: boolean }
type Freq = 'jour' | 'lundi';
interface Prefs { fav: string[]; auto: Record<string, Freq> }
interface Data { cats: string[]; options: Opt[]; prefs: Prefs; choices: { cars: string[]; clients: Array<{ id: string; label: string }> }; canAuto: boolean }
interface Result { title: string; text: string; message?: string; phone?: string }

const CAT: Record<string, { icon: IconName; col: string }> = {
  'Argent': { icon: 'coins', col: '#12b76a' }, 'Voitures': { icon: 'car', col: '#3d6bff' }, 'Clients': { icon: 'users', col: '#6366f1' }, 'Messages prêts': { icon: 'chat', col: '#22c55e' },
  'Partenaires': { icon: 'handshake', col: '#0d9488' }, 'Immobilier': { icon: 'home', col: '#a855f7' },
  'Terrain': { icon: 'key', col: '#f97316' }, 'Site et avis': { icon: 'globe', col: '#0ea5e9' }, 'Publicité': { icon: 'megaphone', col: '#ec4899' }, 'Prospects': { icon: 'send', col: '#14b8a6' },
  'Mon année': { icon: 'calendar', col: '#f59e0b' }, 'Mon temps': { icon: 'clock', col: '#3d6bff' }, 'Ma forme': { icon: 'dumbbell', col: '#ef4444' }, 'Mon argent': { icon: 'coins', col: '#12b76a' }, 'Ma famille': { icon: 'home', col: '#ec4899' }, 'Calculs rapides': { icon: 'calc', col: '#0ea5e9' }, 'Mon Dzaryx': { icon: 'sparkles', col: '#8b5cf6' },
  'Équipe': { icon: 'handshake', col: '#8b5cf6' }, 'Contrôles': { icon: 'shield', col: '#f59e0b' }, 'Calendrier': { icon: 'calendar', col: '#ef4444' },
};
const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Résultat lisible : titres, puces et numéros alignés. */
function Lines({ text }: { text: string }) {
  return <div className="dz-num" style={{ fontSize: 14.5, lineHeight: 1.5, color: T.text, overflowWrap: 'anywhere' }}>
    {text.split('\n').map((l, i) => {
      if (!l.trim()) return <div key={i} style={{ height: 10 }} />;
      const m = l.match(/^(•|☐|\d+\.)\s+(.*)$/);
      return m ? <div key={i} style={{ display: 'flex', gap: 9, padding: '3px 0' }}><span style={{ color: T.muted, flexShrink: 0, minWidth: m[1]!.length > 1 ? 20 : 8 }}>{m[1]}</span><span style={{ minWidth: 0 }}>{m[2]}</span></div> : <div key={i}>{l}</div>;
    })}
  </div>;
}

/** `vie` = page MES OUTILS (01/01/2027) : même page, 100 réponses sur sa vie (/api/mes-outils, Kouider seul). */
export default function OptionsScreen({ vie = false }: { vie?: boolean }) {
  const api = vie ? '/api/mes-outils' : '/api/options';
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('Tout');
  const [open, setOpen] = useState<Opt | null>(null);

  const load = useCallback(async () => { try { setD(await apiFetch<Data>(api)); setErr(''); } catch (e) { setErr(errText(e)); } }, [api]);
  useEffect(() => { firstLoad(load); }, [load]);
  useLive(load);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 2600); };
  const pref = async (id: string, body: { fav?: boolean; auto?: Freq | null }) => {
    try { const r = await apiFetch<{ prefs: Prefs }>(`${api}/prefs`, { method: 'POST', body: JSON.stringify({ id, ...body }) }); setD(x => x && { ...x, prefs: r.prefs }); return true; } catch (e) { say(`❌ ${errText(e)}`); return false; }
  };

  const shown = useMemo(() => {
    if (!d) return [];
    const w = norm(q).split(/\s+/).filter(Boolean);
    return d.options.filter(o => (w.length ? w.every(x => norm(`${o.title} ${o.hint} ${o.cat}`).includes(x)) : cat === 'Tout' || o.cat === cat));
  }, [d, q, cat]);
  const row = (o: Opt) => {
    const fav = d!.prefs.fav.includes(o.id), auto = d!.prefs.auto[o.id], c = CAT[o.cat];
    return <Item key={o.id} icon={c?.icon} color={c?.col} title={<span style={{ whiteSpace: 'normal' }}>{o.title}</span>} sub={auto ? `${o.hint} · ${auto === 'jour' ? 'chaque jour' : 'chaque lundi'}` : o.hint} onClick={() => setOpen(o)}
      right={<button aria-label={fav ? `Retirer ${o.title} des favoris` : `Mettre ${o.title} en favori`} aria-pressed={fav} onClick={e => { e.stopPropagation(); void pref(o.id, { fav: !fav }); }}
        style={{ width: 44, height: 44, margin: '-4px -8px -4px 0', border: 'none', background: 'none', cursor: 'pointer', color: fav ? '#facc15' : T.faint, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon name="star" size={18} fill={fav ? '#facc15' : undefined} /></button>} />;
  };
  const favs = d ? d.prefs.fav.map(id => d.options.find(o => o.id === id)).filter((o): o is Opt => !!o) : [];

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow={vie ? 'Rien que pour toi' : 'FIK Conciergerie'} title={vie ? 'Mes outils' : 'Options'} compact subtitle={d ? `${d.options.length} réponses en un geste, sur tes vrais chiffres` : vie ? 'Ton année, ton temps, ta forme, ton argent' : 'Calculs, contrôles, messages prêts'} right={<HeadBtn icon="↻" label="Actualiser" onClick={() => void load()} />} />
      <div style={{ padding: '0 16px 10px' }}><SearchPill value={q} onChange={setQ} placeholder={vie ? 'Sommeil, travail, férié, stock…' : 'Remise, retour, passeport, pub…'} /></div>
      {d && !q && <Tabs items={['Tout', ...d.cats].map(c => ({ id: c, label: c, count: c === 'Tout' ? d.options.length : d.options.filter(o => o.cat === c).length }))} value={cat} onChange={setCat} />}
    </>}>
      {err && !d ? <Empty icon="⚠️" title="Page indisponible" text={err} action={<Btn onClick={() => void load()}>Réessayer</Btn>} /> : !d ? <SkeletonCards count={7} height={60} /> : <>
        {!q && cat === 'Tout' && favs.length > 0 && <List title="Mes favoris">{favs.map(row)}</List>}
        {(q || cat !== 'Tout' ? [...new Set(shown.map(o => o.cat))] : d.cats).map(c => { const l = shown.filter(o => o.cat === c); return l.length ? <List key={c} title={c}>{l.map(row)}</List> : null; })}
        {!shown.length && <Empty icon="🔍" title={vie ? 'Aucun outil ne correspond' : 'Aucune option ne correspond'} text={vie ? 'Essaie un mot plus simple, par exemple « poids » ou « travail ».' : 'Essaie un mot plus simple, par exemple « prix » ou « client ».'} />}
      </>}
      {open && d && <OptionSheet key={open.id} api={api} page={vie ? 'Mes outils' : 'Options'} o={open} d={d} onClose={() => setOpen(null)} say={say} pref={pref} />}
    </Screen>
  );
}

function OptionSheet({ api, page, o, d, onClose, say, pref }: { api: string; page: string; o: Opt; d: Data; onClose: () => void; say: (t: string) => void; pref: (id: string, b: { fav?: boolean; auto?: Freq | null }) => Promise<boolean> }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries((o.fields ?? []).map(f => [f.k, f.def != null ? String(f.def) : ''])));
  const [r, setR] = useState<Result | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const missing = (o.fields ?? []).filter(f => !f.opt && !v[f.k]?.trim());
  const run = async () => {
    setBusy(true); setErr('');
    try { setR(await apiFetch<Result>(`${api}/run`, { method: 'POST', body: JSON.stringify({ id: o.id, args: v }) })); } catch (e) { setR(null); setErr(errText(e)); } finally { setBusy(false); }
  };
  useEffect(() => { if (!missing.length) void run(); }, []);   // rien à choisir → la réponse arrive toute seule
  const set = (k: string, x: string) => setV(s => ({ ...s, [k]: x }));
  const out = r ? r.message ?? `${r.title}\n\n${r.text}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(out); say('Copié'); } catch { say('❌ Copie refusée par le téléphone : appuie longtemps sur le texte'); } };
  const share = async () => { if (!navigator.share) { await copy(); return; } try { await navigator.share({ text: out }); } catch { /* annulé */ } };
  const wa = r?.message ? waLink(r.phone, r.message) : null;
  const fav = d.prefs.fav.includes(o.id), auto = d.prefs.auto[o.id] ?? null;

  const input = (f: FieldDef) => {
    if (f.type === 'langue') return <div style={{ display: 'flex', gap: 8 }}>{([['fr', 'Français'], ['en', 'Anglais'], ['ar', 'Arabe']] as const).map(([id, n]) => <Pill key={id} on={v[f.k] === id} onClick={() => set(f.k, id)}>{n}</Pill>)}</div>;
    if (f.type === 'voiture' || f.type === 'client') {
      const l = f.type === 'voiture' ? d.choices.cars.map(c => ({ id: c, label: c })) : d.choices.clients;
      return <select value={v[f.k]} onChange={e => set(f.k, e.target.value)} style={inputStyle}><option value="">{l.length ? 'Choisir…' : f.type === 'voiture' ? 'Aucune voiture visible' : 'Aucun client enregistré'}</option>{l.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>;
    }
    return <input value={v[f.k]} onChange={e => set(f.k, e.target.value)} style={inputStyle} type={f.type === 'date' ? 'date' : f.type === 'mois' ? 'month' : 'text'} inputMode={f.type === 'nombre' ? 'decimal' : undefined} />;
  };

  return (
    <Sheet title={o.title} subtitle={o.hint} onClose={onClose} footer={r ? <>
      <Btn variant={wa ? 'soft' : 'primary'} onClick={() => void copy()} style={{ flex: 1 }}>Copier</Btn>
      {wa ? <Btn variant="primary" onClick={() => window.open(wa, '_blank')} style={{ flex: 1.4 }}>Ouvrir WhatsApp</Btn> : <Btn onClick={() => void share()} style={{ flex: 1 }}>Partager</Btn>}
    </> : undefined}>
      {o.fields?.map(f => f.type === 'langue' ? <div key={f.k} style={{ marginBottom: 14 }}><div style={{ fontSize: 12.5, fontWeight: 600, color: T.muted, marginBottom: 7 }}>{f.label}</div>{input(f)}</div> : <Field key={f.k} label={f.label}>{input(f)}</Field>)}
      {!!o.fields?.length && <Btn variant={r ? 'soft' : 'primary'} disabled={busy || missing.length > 0} onClick={() => void run()} style={{ width: '100%', marginBottom: 14 }}>{busy ? 'Calcul…' : r ? 'Recalculer' : 'Voir le résultat'}</Btn>}
      {busy && !r && !o.fields?.length && <SkeletonCards count={3} height={44} />}
      {err && <Panel><div role="alert" style={{ fontSize: 14, color: T.bad, lineHeight: 1.45 }}>{err}</div>{!o.fields?.length && <Btn onClick={() => void run()} style={{ marginTop: 12 }}>Réessayer</Btn>}</Panel>}
      {r && <div aria-live="polite" style={{ opacity: busy ? 0.5 : 1 }}>
        <Panel><Lines text={r.text} /></Panel>
        {r.message && <Panel title="À copier"><div dir="auto" style={{ userSelect: 'text' }}><Lines text={r.message} /></div></Panel>}
      </div>}
      <List style={{ marginTop: 4 }}>
        <Item icon="star" color="#f59e0b" title={fav ? 'Dans tes favoris' : 'Ajouter aux favoris'} sub={`En haut de la page ${page}`} onClick={() => void pref(o.id, { fav: !fav })} right={fav ? <Icon name="check" size={18} color={T.ok} /> : undefined} />
      </List>
      {o.auto && d.canAuto && <Panel title="La recevoir toute seule">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{([[null, 'Jamais'], ['jour', 'Chaque jour'], ['lundi', 'Chaque lundi']] as const).map(([id, n]) => <Pill key={n} on={auto === id} onClick={() => void pref(o.id, { auto: id })}>{n}</Pill>)}</div>
        <div style={{ fontSize: 12.5, color: T.muted, marginTop: 10, lineHeight: 1.4 }}>Dans le message groupé de 12h30 sur Telegram, jamais un message de plus.</div>
      </Panel>}
    </Sheet>
  );
}
