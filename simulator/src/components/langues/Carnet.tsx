import { useState } from 'react';
import { errMsg as errText } from '../../services/errors.ts';
import { T, Btn, Empty, inputStyle } from '../ui/Kit.tsx';
import { List, Item, More, Panel } from '../ui/Pro.tsx';
import { speak } from './audio.ts';
import { NAME, PlayIcon, Round, post, wrap, type CardT, type Data, type Lang } from './shared.tsx';

// Carnet : « comment on dit ? », ses phrases corrigées ou ajoutées, et les mots que le micro ne reconnaît pas.
export default function Carnet({ lang, d, say, reload, onRun }: { lang: Lang; d: Data; say: (t: string) => void; reload: () => Promise<void>; onRun: (title: string, cards: CardT[]) => void }) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [r, setR] = useState<{ t: string; fr: string; tip: string } | null>(null), [kept, setKept] = useState(false);
  const ask = async () => { if (busy || !q.trim()) return; setBusy(true); setKept(false); try { const x = await post<{ t: string; fr: string; tip: string }>('dire', { lang, text: q.trim() }); setR(x); void speak(lang, x.t); } catch (e) { say(`❌ ${errText(e)}`); } setBusy(false); };
  const keep = async () => { if (!r) return; try { await post('garder', { lang, ...r }); setKept(true); await reload(); say('Gardée, elle arrive dans tes leçons'); } catch (e) { say(`❌ ${errText(e)}`); } };
  const drop = async (at: number) => { try { await post('oublier', { lang, at }); await reload(); say('Enlevée du carnet'); } catch (e) { say(`❌ ${errText(e)}`); } };
  const cards = d.mistakes.filter(m => m.fr).map(m => ({ id: `${lang}-m${m.at}`, t: m.fix, fr: m.fr, tip: m.why || undefined }));
  return <>
    <Panel title={`Comment on dit en ${NAME[lang]} ?`}>
      <form onSubmit={e => { e.preventDefault(); void ask(); }} style={{ display: 'flex', gap: 8 }}><input aria-label="Phrase en français" value={q} onChange={e => setQ(e.target.value)} placeholder="Je peux passer demain ?" enterKeyHint="search" style={{ ...inputStyle, flex: 1 }} /><Btn variant="primary" disabled={busy || !q.trim()} onClick={() => void ask()} style={{ minHeight: 50 }}>{busy ? 'Un instant' : 'Voir'}</Btn></form>
      {r && <div style={{ marginTop: 18 }}>
        <div style={{ fontSize: 14, color: T.muted }}>{r.fr}</div>
        <div lang={lang} style={{ fontSize: 24, fontWeight: 650, letterSpacing: '-0.03em', lineHeight: 1.25, marginTop: 4, overflowWrap: 'anywhere' }}>{r.t}</div>
        {r.tip && <div style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.45, marginTop: 8 }}>{r.tip}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}><Round icon="play" label="Écouter" onClick={() => void speak(lang, r.t)} /><Round icon="timer" label="Lentement" onClick={() => void speak(lang, r.t, 0.7)} /><Round icon={kept ? 'check' : 'plus'} label={kept ? 'Gardée' : 'Garder'} on={kept} onClick={() => { if (!kept) void keep(); }} /></div>
      </div>}
    </Panel>
    {d.mots.length > 0 && <List title="Mots que le micro ne reconnaît pas" right={<Btn onClick={() => onRun('Mots à retravailler', [...new Map(d.mots.map(m => [m.card.id, m.card])).values()])} style={{ minHeight: 36, padding: '0 13px', fontSize: 13.5 }}>M'entraîner</Btn>}>
      {d.mots.map(m => <Item key={m.w} title={<span lang={lang}>{m.w}</span>} sub={<span lang={lang} style={wrap}>{m.card.t}</span>} value={`${m.ko} fois`} right={<PlayIcon />} onClick={() => void speak(lang, m.w)} />)}</List>}
    {d.mistakes.length ? <List title={`Mes phrases (${d.mistakes.length})`} right={cards.length ? <Btn onClick={() => onRun('Mes phrases', cards.slice(0, 12))} style={{ minHeight: 36, padding: '0 13px', fontSize: 13.5 }}>M'entraîner</Btn> : undefined}>
      {d.mistakes.map(m => <Item key={m.at} title={<span lang={lang} style={wrap}>{m.fix}</span>} sub={<span style={wrap}>{m.said ? <>Tu as dit « {m.said} »{m.why ? `. ${m.why}` : ''}</> : m.fr}</span>} onClick={() => void speak(lang, m.fix)}
        right={<More title={m.fix} style={{ width: 40, height: 40, border: 'none', background: 'none' }} items={[{ icon: 'play', label: 'Écouter', onClick: () => void speak(lang, m.fix) }, { icon: 'timer', label: 'Écouter lentement', onClick: () => void speak(lang, m.fix, 0.7) }, { icon: 'trash', label: 'Enlever du carnet', danger: true, onClick: () => void drop(m.at) }]} />} />)}</List>
      : <Empty icon="📖" title="Ton carnet est vide" text="Les phrases corrigées en conversation et celles que tu gardes arrivent ici, puis dans tes leçons." />}
  </>;
}
