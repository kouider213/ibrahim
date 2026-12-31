// 27/12 Kouider : « un calendrier, et je peux choisir quelle vidéo partager à quelle date si je veux ».
// Toucher un jour → choisir la vidéo, changer l'heure, déplacer ou retirer. 1 vidéo par jour : si le jour est pris, le serveur échange les dates.
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { business, type PubCalendarData } from '../../services/api.ts';
import { errMsg } from '../../services/errors.ts';
import { Sheet } from '../ui/Kit.tsx';
import { askOk } from '../ui/Dialog.tsx';
import { Label, Icon } from '../ui/Icon.tsx';
import { C, card, btn, ghost, title, sub, input } from '../ui/studioStyle.ts';
import { uploadFile } from './MontageEditor.tsx';

const key = (d: Date | string) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const hm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const long = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const short = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const up = (s: string) => s.replace(/^./, c => c.toUpperCase());
const nav: CSSProperties = { width: 44, height: 44, borderRadius: 13, border: `1px solid ${C.border}`, background: 'transparent', color: C.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const video: CSSProperties = { width: '100%', maxHeight: 340, borderRadius: 14, background: '#000', display: 'block' };

export function PubCalendar({ say, tick }: { say: (t: string) => void; tick: number }) {
  const [data, setData] = useState<PubCalendarData | null>(null);
  const [failed, setFailed] = useState(false);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [day, setDay] = useState<string | null>(null);
  const load = useCallback(() => { setFailed(false); business.studioPlanned().then(setData).catch(() => setFailed(true)); }, []);
  useEffect(load, [load, tick]);
  const close = useCallback(() => setDay(null), []);

  if (!data) return <div style={card}><div style={title}><Label>📅 Calendrier TikTok</Label></div>
    {failed ? <button style={ghost} onClick={load}>Pas chargé. Réessayer</button> : <div style={sub}>Chargement…</div>}</div>;

  const today = key(new Date()), first = (month.getDay() + 6) % 7, count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array<null>(first).fill(null), ...Array.from({ length: count }, (_, i) => key(new Date(month.getFullYear(), month.getMonth(), i + 1)))];
  const planned = new Map(data.planned.map(p => [key(p.at), p])), posted = new Set(data.posted.map(p => key(p.at)));
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (<div style={card}>
    <div style={title}><Label>📅 Calendrier TikTok</Label></div>
    <div style={sub}>1 vidéo par jour. Touche un jour pour choisir la vidéo.</div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
      <button style={nav} aria-label="Mois précédent" onClick={() => move(-1)}><Icon name="chevronLeft" size={18} /></button>
      <div aria-live="polite" style={{ fontSize: 15, fontWeight: 600, color: C.text }}>{up(month.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }))}</div>
      <button style={nav} aria-label="Mois suivant" onClick={() => move(1)}><Icon name="chevronRight" size={18} /></button>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
      {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <div key={i} aria-hidden style={{ textAlign: 'center', fontSize: 12, color: C.muted, padding: '2px 0' }}>{d}</div>)}
      {cells.map((k, i) => {
        if (!k) return <div key={`v${i}`} />;
        const p = planned.get(k), done = posted.has(k), past = k < today, color = p ? C.accent : done ? C.green : '';
        return <button key={k} onClick={() => setDay(k)} disabled={past && !done} className="dz-press"
          aria-label={`${long(k)}${p ? `, prévue : ${p.title}` : ''}${done ? ', vidéo publiée' : ''}${!p && !done && !past ? ', libre' : ''}`}
          style={{ height: 48, borderRadius: 12, border: `1px solid ${k === today ? C.text : p ? 'transparent' : C.border}`, background: p ? C.accent : 'transparent', color: p ? '#fff' : past ? C.muted : C.text, opacity: past && !done ? 0.45 : 1, cursor: past && !done ? 'default' : 'pointer', fontFamily: C.font, fontSize: 14, fontWeight: 600, padding: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
          {Number(k.slice(8))}
          {p ? <span style={{ fontSize: 10.5, fontWeight: 560 }}>{hm(p.at)}</span> : <span style={{ width: 6, height: 6, borderRadius: 3, background: color || 'transparent' }} />}
        </button>;
      })}
    </div>
    <div style={{ display: 'flex', gap: 16, fontSize: 12.5, color: C.muted, margin: '12px 0 4px' }}>
      <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: C.accent, marginRight: 6 }} />Prévue</span>
      <span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: C.green, marginRight: 6 }} />Publiée</span>
    </div>
    {data.planned.map(p => <button key={p.id} onClick={() => setDay(key(p.at))} className="dz-press" style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', border: 'none', borderTop: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontFamily: C.font, textAlign: 'left', cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
        <span style={{ fontSize: 12.5, color: C.muted }}>{up(short(p.at))} à {hm(p.at)}{p.mode !== 'publish' ? ', à choisir' : ''}</span>
      </span><Icon name="chevronRight" size={16} />
    </button>)}
    {!data.planned.length && <div style={{ ...sub, margin: '10px 0 0' }}>Aucune vidéo prévue pour le moment.</div>}
    {day && <DaySheet key={day} day={day} data={data} say={say} onClose={close} onData={setData} reload={load} />}
  </div>);
}

function DaySheet({ day, data, say, onClose, onData, reload }: { day: string; data: PubCalendarData; say: (t: string) => void; onClose: () => void; onData: (d: PubCalendarData) => void; reload: () => void }) {
  const cur = data.planned.find(p => key(p.at) === day), done = data.posted.filter(p => key(p.at) === day), today = key(new Date());
  const [time, setTime] = useState(cur ? hm(cur.at) : data.best?.[day] ? hm(data.best[day]!) : '20:30');
  const [date, setDate] = useState(day);
  const [pick, setPick] = useState(!cur);
  const [seen, setSeen] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const iso = (d: string) => new Date(`${d}T${time || '20:30'}:00`).toISOString();
  const run = async (id: string, at: string | null) => {
    setBusy(id); setErr('');
    try { const r = await business.studioPubCalendar(id, at); onData(r); say(r.message.split('\n')[0]!); onClose(); }
    catch (e) { setErr(errMsg(e)); setBusy(''); }
  };
  const add = async (f?: File) => {
    if (!f) return;
    setErr(''); setBusy('Envoi… 0 %');
    try {
      const url = await uploadFile(f, p => setBusy(`Envoi… ${p} %`)); setBusy('Dzaryx écrit la légende…');
      const r = await business.studioMyPub(url, '', iso(day)); reload();
      if (/⛔|⚠️/.test(r.text)) { setErr(r.text.split('\n').slice(0, 3).join(' ')); setBusy(''); } else { say('Vidéo programmée'); onClose(); }
    } catch (e) { setErr(errMsg(e, 'La vidéo n\'est pas partie. Réessaie.')); setBusy(''); }
  };
  const remove = async () => { if (cur && await askOk(`Retirer « ${cur.title} » du calendrier ?\nLa vidéo n'est pas supprimée : tu peux la remettre quand tu veux.`)) await run(cur.id, null); };
  const others = [...(data.ready ?? []).map(r => ({ ...r, at: '' })), ...data.planned.filter(p => p.id !== cur?.id && p.mode === 'publish')];
  const changed = !!cur && (date !== day || time !== hm(cur.at));
  return (
    <Sheet title={up(long(day))} subtitle={cur ? `Prévue à ${hm(cur.at)}` : day < today ? 'Jour passé' : done.length ? 'Une vidéo est déjà partie ce jour-là' : 'Aucune vidéo prévue'} onClose={onClose}>
      {err && <div role="alert" style={{ ...card, borderColor: C.red, fontSize: 14, color: C.text }}>{err}</div>}
      {done.map(p => <div key={(p.id ?? '') + p.at} style={{ fontSize: 14.5, color: C.text, padding: '8px 0' }}><Label>{`✅ Publiée à ${hm(p.at)}${p.title ? ` : ${p.title}` : ''}`}</Label></div>)}
      {day >= today && <>
        {cur && <>
          <div style={{ fontSize: 16, fontWeight: 600, color: C.text, margin: '4px 0 10px' }}>{cur.title}</div>
          {cur.url && <video src={cur.url} controls playsInline preload="metadata" style={video} />}
          {cur.caption && <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap', color: C.muted, margin: '10px 0', lineHeight: 1.5 }}>{cur.caption}</div>}
        </>}
        <div style={{ display: 'flex', gap: 10, margin: '12px 0' }}>
          {cur && <label style={{ flex: 1.4, minWidth: 0, fontSize: 13, color: C.muted }}>Date<input type="date" value={date} min={today} onChange={e => setDate(e.target.value || day)} style={{ ...input, marginTop: 6, minHeight: 48 }} /></label>}
          <label style={{ flex: 1, minWidth: 0, fontSize: 13, color: C.muted }}>Heure<input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ ...input, marginTop: 6, minHeight: 48 }} /></label>
        </div>
        {cur && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 9 }}>
          {changed && <button style={btn(C.accent, '#fff')} disabled={!!busy} onClick={() => void run(cur.id, iso(date))}>{busy === cur.id ? 'Enregistrement…' : 'Enregistrer la nouvelle date'}</button>}
          {!pick && <button style={ghost} disabled={!!busy} onClick={() => setPick(true)}>Mettre une autre vidéo ce jour-là</button>}
          <button style={{ ...ghost, color: C.red }} disabled={!!busy} onClick={() => void remove()}>Retirer du calendrier</button>
        </div>}
        {pick && <>
          <div style={{ ...title, marginTop: 20 }}>Choisis la vidéo</div>
          {!others.length && <div style={sub}>Aucune autre vidéo prête. Ajoute la tienne juste en dessous.</div>}
          {others.map(o => <div key={o.id} style={{ borderTop: `1px solid ${C.border}`, padding: '4px 0' }}>
            <button onClick={() => setSeen(seen === o.id ? '' : o.id)} aria-expanded={seen === o.id} style={{ width: '100%', minHeight: 50, border: 'none', background: 'transparent', color: C.text, fontFamily: C.font, textAlign: 'left', cursor: 'pointer', padding: '6px 0' }}>
              <span style={{ display: 'block', fontSize: 14.5, fontWeight: 600 }}>{o.title}</span>
              <span style={{ fontSize: 12.5, color: C.muted }}>{o.at ? `Prévue ${short(o.at)}` : 'Prête, pas programmée'}</span>
            </button>
            {seen === o.id && <div style={{ display: 'grid', gap: 9, paddingBottom: 12 }}>
              {o.url && <video src={o.url} controls playsInline preload="metadata" style={video} />}
              {cur && <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.45 }}>{o.at ? `Les deux vidéos échangent leur date.` : `« ${cur.title} » passera au prochain jour libre.`}</div>}
              <button style={btn(C.accent, '#fff')} disabled={!!busy} onClick={() => void run(o.id, iso(day))}>{busy === o.id ? 'Enregistrement…' : `Publier celle-ci ${short(`${day}T12:00:00`)} à ${time}`}</button>
            </div>}
          </div>)}
          <label style={{ ...ghost, marginTop: 12, opacity: busy ? 0.6 : 1 }}>
            {/^(Envoi|Dzaryx)/.test(busy) ? busy : 'Ajouter une vidéo de mon téléphone'}
            <input type="file" accept="video/*" disabled={!!busy} onChange={e => { void add(e.target.files?.[0]); e.target.value = ''; }} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
          </label>
        </>}
      </>}
    </Sheet>);
}
