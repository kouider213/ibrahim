import { useState } from 'react';
import { business } from '../../services/api.ts';
import { uploadFile } from './MontageEditor.tsx';

// 📤 30/11 Kouider : « je vais rajouter une musique moi-même, je dois pouvoir les renvoyer à Dzaryx, il la partage au bon moment »
// + « il doit pouvoir créer le même style de vidéo, je dois pouvoir choisir selon plusieurs propositions ».

const C = { surface: 'var(--dz-surface)', border: 'rgba(var(--dz-ink-rgb),0.16)', accent: '#3d6bff', gold: '#b86e00', text: 'var(--dz-text)', muted: 'var(--dz-muted)',
  font: '-apple-system, "Segoe UI", Roboto, sans-serif' };
const card = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, padding: 12, marginBottom: 10 } as const;
const btn = (bg: string, color: string) => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '11px 13px', fontSize: 13.5, fontWeight: 800, cursor: 'pointer', fontFamily: C.font, width: '100%' } as const);
const ghost = { ...btn('rgba(var(--dz-ink-rgb),0.05)', 'var(--dz-text)'), border: `1px solid ${C.border}` } as const;
const title = { fontSize: 15, fontWeight: 800, color: C.text, marginBottom: 4 } as const;
const sub = { fontSize: 12.5, color: C.muted, lineHeight: 1.45, marginBottom: 10 } as const;

export default function MyPub({ say }: { say: (t: string) => void }) {
  const [pct, setPct] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [idea, setIdea] = useState('');
  const [busy, setBusy] = useState('');
  const [answer, setAnswer] = useState('');

  const send = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('video/')) { say('Choisis une vidéo'); return; }
    setPct(0); setAnswer('');
    try {
      const url = await uploadFile(f, setPct);
      setBusy('mine');
      const r = await business.studioMyPub(url, note);
      setAnswer(r.text); say('🎬 Pub reçue : les boutons pour la publier arrivent sur Telegram');
    } catch (e) { say(`❌ ${e instanceof Error ? e.message : 'envoi raté'}`); }
    finally { setPct(null); setBusy(''); }
  };

  const act = async (action: 'pub_ideas' | 'pub_mg' | 'pub_skip') => {
    setBusy(action); setAnswer('');
    try { const r = await business.studioPubAction(action, idea); setAnswer(r.text); }
    catch (e) { say(`❌ ${e instanceof Error ? e.message : 'erreur'}`); }
    finally { setBusy(''); }
  };

  return (<>
    <div style={card}>
      <div style={title}>📤 Envoie ta pub</div>
      <div style={sub}>Ta vidéo finie (avec ta musique). Dzaryx écrit la légende, elle remplace sa pub du jour, et il te propose de la publier maintenant ou au meilleur moment. Ensuite il te fait le bilan des vues.</div>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Un mot sur la pub (facultatif)"
        style={{ width: '100%', boxSizing: 'border-box', padding: '10px 11px', borderRadius: 10, border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontSize: 14, marginBottom: 8, fontFamily: C.font }} />
      <label style={{ ...btn(C.accent, '#fff'), display: 'block', textAlign: 'center', opacity: pct !== null || busy ? 0.6 : 1 }}>
        {pct !== null ? `Envoi… ${pct} %` : busy === 'mine' ? 'Dzaryx prépare ta pub…' : '🎬 Choisir ma vidéo'}
        <input type="file" accept="video/*" style={{ display: 'none' }} disabled={pct !== null || !!busy} onChange={e => void send(e.target.files?.[0])} />
      </label>
    </div>

    <div style={card}>
      <div style={title}>✨ Pub animée par Dzaryx</div>
      <div style={sub}>Même style que « Tout Oran » : voix naturelle, textes animés, vraies voitures, vidéo du site. 0 €, prête en 10 à 15 min sur Telegram (avec et sans musique).</div>
      <input value={idea} onChange={e => setIdea(e.target.value)} placeholder="Ton idée (facultatif) : ex. les packs pour l'été"
        style={{ width: '100%', boxSizing: 'border-box', padding: '10px 11px', borderRadius: 10, border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontSize: 14, marginBottom: 8, fontFamily: C.font }} />
      <div style={{ display: 'grid', gap: 7 }}>
        <button style={btn(C.gold, '#fff')} disabled={!!busy} onClick={() => void act('pub_ideas')}>{busy === 'pub_ideas' ? 'Dzaryx réfléchit…' : '💡 Propose-moi 3 idées'}</button>
        <button style={ghost} disabled={!!busy} onClick={() => void act('pub_mg')}>{busy === 'pub_mg' ? 'Écriture du script…' : '⚡ Fais-la direct'}</button>
        <button style={{ ...ghost, fontWeight: 600, color: C.muted }} disabled={!!busy} onClick={() => void act('pub_skip')}>🚫 Pas de pub aujourd'hui</button>
      </div>
    </div>

    {answer && <div style={{ ...card, whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5, color: C.text }}>{answer}</div>}
  </>);
}
