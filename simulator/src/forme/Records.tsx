import { ymdBxl } from '../services/today.ts';
// 30/11 — MES RECORDS (FORME › Progrès, Kouider).
// Kouider : « je dois pouvoir noter des records personnels, ex. 2 tractions au poids du corps, et en faire plus tard plusieurs
// et parfaitement ; il doit me noter tous les records que je fais dans les séances aussi ».
// Données : GET/POST/DELETE /api/sport/records (backend forme-records.ts) — records des séances calculés + notés à la main.
import { askOk } from '../components/ui/Dialog.tsx';
import { useEffect, useMemo, useState } from 'react';
import { get, postJson, del, errText, vibrate } from './api.ts';
import { Retry, F, Section, card, btn, ghostBtn, Sheet, Spinner, input, Chip } from './ui.tsx';
import { Ico } from '../components/ui/Icon.tsx';

type Kind = 'reps' | 'kg' | 'time' | 'distance';
interface Point { date: string; value: number; reps?: number; source: 'séance' | 'noté'; clean?: boolean; id?: string; note?: string }
interface Rec { key: string; name: string; kind: Kind; best: Point; progression: Point[]; times: number; last?: string; since?: number }

const KINDS: Array<{ id: Kind; label: string; e: string }> = [
  { id: 'reps', label: 'Poids du corps', e: '💪' },
  { id: 'kg', label: 'Charge', e: '🏋️' },
  { id: 'time', label: 'Temps', e: '⏱️' },
  { id: 'distance', label: 'Distance', e: '📏' },
];
const QUICK: Array<{ name: string; kind: Kind }> = [
  { name: 'Tractions', kind: 'reps' }, { name: 'Pompes', kind: 'reps' }, { name: 'Dips', kind: 'reps' },
  { name: 'Gainage', kind: 'time' }, { name: 'Développé couché', kind: 'kg' }, { name: 'Course', kind: 'distance' },
];
const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
export function fmt(kind: Kind, p: { value: number; reps?: number }): string {
  if (kind === 'kg') return `${String(p.value).replace('.', ',')} kg${p.reps ? ` × ${p.reps}` : ''}`;
  if (kind === 'reps') return `${p.value} rép.`;
  if (kind === 'time') return p.value >= 60 ? `${Math.floor(p.value / 60)} min ${String(p.value % 60).padStart(2, '0')}` : `${p.value} s`;
  return p.value >= 1000 ? `${String(+(p.value / 1000).toFixed(2)).replace('.', ',')} km` : `${p.value} m`;
}

export default function RecordsCard({ toast }: { toast: (t: string) => void }) {
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState('');

  const [bad, setBad] = useState(false);
  const loadR = () => { setBad(false); get<{ records: Rec[] }>('/api/sport/records').then(r => setRecs(r.records)).catch(() => setBad(true)); };
  useEffect(loadR, []);

  const shown = useMemo(() => {
    const l = (recs ?? []).filter(r => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()));
    return all || q.trim() ? l : l.slice(0, 6);
  }, [recs, all, q]);

  // 26/12 : ce qui n'avance plus, et ce qu'il n'a plus fait (jambes : seulement s'il les demande)
  const ago = (d: string) => Math.round((Date.parse(`${today()}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86_400_000);
  const LEGS = /squat|presse|jambe|cuisse|mollet|fente|fessier|ischio|quadri|hip thrust|leg /i;
  const gym = (recs ?? []).filter(r => r.last && (r.kind === 'kg' || r.kind === 'reps'));
  const stuck = gym.filter(r => (r.since ?? 0) >= 3 && ago(r.best.date) - off >= 14 && ago(r.last!) - off <= 21).sort((a, b) => (b.since ?? 0) - (a.since ?? 0)).slice(0, 3);
  // 01/01/2027 : compté depuis sa DERNIÈRE séance, pas depuis aujourd'hui → après une maladie ou des vacances, tout n'est pas « oublié »
  const off = gym.length ? Math.min(...gym.map(r => ago(r.last!))) : 0;
  const gone = gym.filter(r => r.times >= 3 && ago(r.last!) - off > 21 && ago(r.last!) - off <= 120 && !LEGS.test(r.name)).sort((a, b) => b.times - a.times).slice(0, 3);

  // Tous les records dans un fichier Excel / Numbers (point-virgule + BOM = accents justes)
  const exportAll = async () => {
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^([=+@-])/, "'$1").replace(/"/g, '""')}"`;
    const rows = (recs ?? []).flatMap(r => r.progression.map(p => [r.name, KINDS.find(k => k.id === r.kind)?.label, p.date.split('-').reverse().join('/'), fmt(r.kind, p), p === r.progression[r.progression.length - 1] ? 'record actuel' : '', p.note]));
    const file = new File(['\ufeff' + [['Exercice', 'Type', 'Date', 'Résultat', '', 'Note'], ...rows].map(l => l.map(cell).join(';')).join('\r\n')], `mes-records-${today()}.csv`, { type: 'text/csv' });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    } catch (e) { if ((e as Error).name !== 'AbortError') toast(errText(e)); }
  };

  const remove = async (id: string) => {
    if (!(await askOk('Effacer ce record noté ?'))) return;
    try { const r = await del<{ records: Rec[] }>(`/api/sport/records/${id}`); setRecs(r.records); toast('🗑️ Record effacé'); } catch (e) { toast(errText(e)); }
  };

  return (
    <>
      <Section a="Mes" b="records" right="+ Noter" onRight={() => setAdding(true)} />
      <div style={{ ...card }}>
        <div style={{ fontSize: 13, color: F.muted, lineHeight: 1.4, marginBottom: 10 }}>
          Tes records des séances sont notés tout seuls 🏆. Note aussi ce que tu fais ailleurs (tractions, pompes, gainage…) : à chaque fois que tu fais mieux, la progression s’affiche.
        </div>
        {bad && recs == null ? <Retry onRetry={loadR} /> : recs == null ? <div style={{ display: 'flex', justifyContent: 'center', padding: 12 }}><Spinner /></div> : <>
          {recs.length > 6 && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un exercice" style={{ ...input, marginBottom: 10 }} />}
          {!recs.length && <div style={{ fontSize: 14, padding: '6px 0' }}>Aucun record pour l’instant.</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {shown.map(r => {
              const isOpen = open === r.key;
              const newRec = r.best.date >= ymdBxl(Date.now() - 7 * 86_400_000) && r.progression.length > 1;
              return (
                <div key={r.key} style={{ border: `1px solid ${F.line}`, borderRadius: 16, overflow: 'hidden' }}>
                  <button onClick={() => setOpen(isOpen ? null : r.key)} style={{ width: '100%', background: 'none', border: 'none', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', color: F.ink, fontFamily: 'inherit', cursor: 'pointer' }}>
                    <span style={{ fontSize: 22 }}>{KINDS.find(k => k.id === r.kind)?.e}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: 15, lineHeight: 1.25 }}>{r.name}</span>
                      <span style={{ display: 'block', fontSize: 12.5, color: F.muted, marginTop: 2 }}>
                        {fr(r.best.date)}{r.best.source === 'noté' ? ' · noté ✍️' : ''}{r.best.clean ? ' · propre ✨' : ''}{r.progression.length > 1 ? ` · battu ${r.progression.length - 1}×` : ''}
                      </span>
                    </span>
                    <span style={{ textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}>
                      <span style={{ display: 'block', fontWeight: 680, fontSize: 17, color: F.gold }}>{fmt(r.kind, r.best)}</span>
                      {newRec && <span style={{ fontSize: 11, fontWeight: 700, color: F.green }}>🆕 record</span>}
                    </span>
                  </button>
                  {isOpen && (
                    <div style={{ padding: '0 14px 12px', borderTop: `1px solid ${F.line}` }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: F.muted, margin: '10px 0 6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Progression</div>
                      {[...r.progression].reverse().map((p, i) => (
                        <div key={`${p.date}${i}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', fontSize: 14 }}>
                          <span style={{ width: 46, color: F.muted }}>{fr(p.date)}</span>
                          <span style={{ flex: 1, fontWeight: i === 0 ? 800 : 500 }}>{fmt(r.kind, p)}{p.clean ? ' ✨' : ''}{p.note ? <span style={{ color: F.muted, fontWeight: 400 }}> · {p.note}</span> : null}</span>
                          <span style={{ fontSize: 12, color: F.muted }}>{p.source === 'noté' ? '✍️' : '🏋️'}</span>
                          {p.id && <button onClick={() => void remove(p.id!)} aria-label="Effacer" style={{ background: 'none', border: 'none', color: F.red, fontSize: 15, cursor: 'pointer', padding: 4 }}>🗑️</button>}
                        </div>
                      ))}
                      <button onClick={() => { setAdding(true); setOpen(r.key); }} style={{ ...ghostBtn, width: '100%', marginTop: 8 }}><Ico e="🏆" />J’ai fait mieux</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {recs.length > 6 && !q.trim() && <button onClick={() => setAll(a => !a)} style={{ ...ghostBtn, width: '100%', marginTop: 10 }}>{all ? 'Voir moins' : `Voir les ${recs.length} records`}</button>}
          <button onClick={() => setAdding(true)} style={{ ...btn, width: '100%', marginTop: 12 }}><Ico e="🏆" />Noter un record</button>
        </>}
      </div>
      {(stuck.length > 0 || gone.length > 0) && <div style={{ ...card, marginTop: 10 }}>
        {([[stuck, 'N’avance plus', 'Prochaine fois : 4 séries de 8 avec 1 min 30 de repos, ou une variante pendant 2 semaines. Si tu es en sèche, garder ta charge est déjà bien.'], [gone, 'Plus fait depuis un moment', 'Remets-en un dans ta prochaine séance si tu veux continuer à progresser dessus.']] as Array<[Rec[], string, string]>).filter(([l]) => l.length).map(([l, title, tip], k) => (
          <div key={title} style={{ marginTop: k ? 16 : 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
            {l.map(r => <button key={r.key} onClick={() => { setQ(''); setAll(true); setOpen(r.key); }} style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'baseline', background: 'none', border: 'none', borderBottom: `1px solid ${F.line}`, padding: '11px 0', cursor: 'pointer', color: F.ink, fontFamily: 'inherit', textAlign: 'start', fontSize: 14 }}>
              <span style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>{r.name}</span>
              <span style={{ color: F.muted, fontSize: 13, whiteSpace: 'nowrap' }}>{l === stuck ? `${fmt(r.kind, r.best)}, ${r.since} séances` : `${Math.floor(ago(r.last!) / 7)} semaines`}</span></button>)}
            <div style={{ fontSize: 13, color: F.muted, marginTop: 8, lineHeight: 1.45 }}>{tip}</div>
          </div>))}
      </div>}
      {!!recs?.length && <button onClick={() => void exportAll()} style={{ ...ghostBtn, width: '100%', marginTop: 10 }}>Exporter mes records (Excel)</button>}
      <AddRecord open={adding} onClose={() => setAdding(false)} preset={recs?.find(r => r.key === open) ?? null} names={(recs ?? []).map(r => r.name)}
        onSaved={(list, msg) => { setRecs(list); setAdding(false); toast(msg); vibrate(60); }} toast={toast} />
    </>
  );
}

function AddRecord({ open, onClose, preset, names, onSaved, toast }: { open: boolean; onClose: () => void; preset: Rec | null; names: string[]; onSaved: (l: Rec[], msg: string) => void; toast: (t: string) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('reps');
  const [val, setVal] = useState('');
  const [reps, setReps] = useState('');
  const [min, setMin] = useState('');
  const [date, setDate] = useState(today());
  const [clean, setClean] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(preset?.name ?? ''); setKind(preset?.kind ?? 'reps'); setVal(''); setReps(''); setMin(''); setDate(today()); setClean(false); setNote('');
  }, [open, preset]);

  const num = (s: string) => Number(s.replace(',', '.'));
  const value = kind === 'time' ? (num(min || '0') * 60 + num(val || '0')) : kind === 'distance' ? num(val) * 1000 : num(val);
  const sugg = names.filter(n => name.trim().length >= 2 && n.toLowerCase().includes(name.trim().toLowerCase()) && n !== name).slice(0, 4);

  const save = async () => {
    if (!name.trim() || !(value > 0)) { toast('Il manque l’exercice ou le chiffre'); return; }
    setBusy(true);
    try {
      const r = await postJson<{ isRecord: boolean; beat: Point | null; records: Rec[] }>('/api/sport/records', { name: name.trim(), kind, value, reps: kind === 'kg' && reps ? num(reps) : undefined, date, clean, note: note.trim() || undefined });
      const now = fmt(kind, { value, reps: kind === 'kg' && reps ? num(reps) : undefined });
      onSaved(r.records, !r.beat ? `🏆 Premier record : ${name.trim()} — ${now}` : r.isRecord ? `🏆 NOUVEAU RECORD : ${now} (avant ${fmt(kind, r.beat)})` : `✅ Noté. Ton record reste ${fmt(kind, r.beat)}`);
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };

  const lab = (t: string) => <div style={{ fontSize: 13, fontWeight: 700, margin: '14px 0 6px' }}>{t}</div>;
  return (
    <Sheet open={open} onClose={onClose} title="Noter un record">
      {lab('Exercice')}
      <input value={name} onChange={e => setName(e.target.value)} placeholder="ex. Tractions" style={input} />
      {!!sugg.length && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{sugg.map(s => <Chip key={s} onClick={() => setName(s)}>{s}</Chip>)}</div>}
      {!name && <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginTop: 8, paddingBottom: 2 }}>{QUICK.map(x => <Chip key={x.name} onClick={() => { setName(x.name); setKind(x.kind); }}>{x.name}</Chip>)}</div>}
      {lab('Type')}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {KINDS.map(k => <Chip key={k.id} on={kind === k.id} onClick={() => setKind(k.id)}>{k.e} {k.label}</Chip>)}
      </div>
      {lab(kind === 'reps' ? 'Répétitions (d’affilée)' : kind === 'kg' ? 'Charge et répétitions' : kind === 'time' ? 'Temps tenu' : 'Distance')}
      {kind === 'kg' ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <input inputMode="decimal" value={val} onChange={e => setVal(e.target.value)} placeholder="kg" style={input} />
          <input inputMode="numeric" value={reps} onChange={e => setReps(e.target.value)} placeholder="répétitions" style={input} />
        </div>
      ) : kind === 'time' ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <input inputMode="numeric" value={min} onChange={e => setMin(e.target.value)} placeholder="min" style={input} />
          <input inputMode="numeric" value={val} onChange={e => setVal(e.target.value)} placeholder="secondes" style={input} />
        </div>
      ) : (
        <input inputMode="decimal" value={val} onChange={e => setVal(e.target.value)} placeholder={kind === 'reps' ? 'ex. 2' : 'km, ex. 5'} style={input} />
      )}
      {preset && preset.kind === kind && <div style={{ fontSize: 12.5, color: F.muted, marginTop: 6 }}>Record actuel : <b style={{ color: F.gold }}>{fmt(kind, preset.best)}</b> (le {fr(preset.best.date)})</div>}
      {lab('Date')}
      <input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} style={input} />
      <button onClick={() => setClean(c => !c)} style={{ ...ghostBtn, width: '100%', marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderColor: clean ? F.green : F.line }}>
        <span>✨ Fait parfaitement (exécution propre)</span><span style={{ fontWeight: 680, color: clean ? F.green : F.muted }}>{clean ? 'Oui' : 'Non'}</span>
      </button>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (facultatif) : prise large, lesté…" style={{ ...input, marginTop: 10 }} />
      <button disabled={busy} onClick={() => void save()} style={{ ...btn, width: '100%', marginTop: 16, opacity: busy ? 0.6 : 1 }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
    </Sheet>
  );
}
