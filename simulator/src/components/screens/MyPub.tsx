import { useEffect, useState } from 'react';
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

  type Planned = Awaited<ReturnType<typeof business.studioPlanned>>;
  const [plan, setPlan] = useState<Planned | null>(null);
  const [open, setOpen] = useState('');
  const [step, setStep] = useState('');
  const loadPlan = () => business.studioPlanned().then(setPlan).catch(() => {});
  useEffect(() => { void loadPlan(); }, []);

  // 01/12 : plusieurs vidéos d'un coup → envoyées une par une, chacune programmée 1 par jour au meilleur moment
  const send = async (list: FileList | null) => {
    const files = [...(list ?? [])].filter(f => f.type.startsWith('video/'));
    if (!files.length) { say('Choisis une ou plusieurs vidéos'); return; }
    setAnswer('');
    const out: string[] = [];
    try {
      for (const [i, f] of files.entries()) {
        setStep(files.length > 1 ? `Pub ${i + 1}/${files.length} · ` : '');
        setPct(0);
        const url = await uploadFile(f, setPct);
        setPct(null); setBusy('mine');
        const r = await business.studioMyPub(url, note);
        out.push(r.text.split('\n\n').slice(0, 2).join('\n'));
        setBusy('');
      }
      setAnswer(out.join('\n\n')); say(`🎬 ${files.length > 1 ? `${files.length} pubs programmées` : 'Pub programmée'}`);
      void loadPlan();
    } catch (e) { say(`❌ ${e instanceof Error ? e.message : 'envoi raté'}`); }
    finally { setPct(null); setBusy(''); setStep(''); }
  };
  const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const act = async (action: 'pub_ideas' | 'pub_mg' | 'pub_skip') => {
    setBusy(action); setAnswer('');
    try { const r = await business.studioPubAction(action, idea); setAnswer(r.text); }
    catch (e) { say(`❌ ${e instanceof Error ? e.message : 'erreur'}`); }
    finally { setBusy(''); }
  };

  return (<>
    <div style={card}>
      <div style={title}>📤 Envoie ta pub</div>
      <div style={sub}>Une ou plusieurs vidéos finies (avec ta musique). Dzaryx écrit la légende et les publie tout seul sur TikTok, 1 par jour au meilleur moment (écris « maintenant » pour publier tout de suite). Ensuite il te fait le bilan des vues.</div>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Un mot sur la pub (facultatif)"
        style={{ width: '100%', boxSizing: 'border-box', padding: '10px 11px', borderRadius: 10, border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontSize: 14, marginBottom: 8, fontFamily: C.font }} />
      <label style={{ ...btn(C.accent, '#fff'), display: 'block', textAlign: 'center', opacity: pct !== null || busy ? 0.6 : 1 }}>
        {pct !== null ? `${step}Envoi… ${pct} %` : busy === 'mine' ? `${step}Dzaryx prépare ta pub…` : '🎬 Choisir mes vidéos (1 ou plusieurs)'}
        <input type="file" accept="video/*" multiple style={{ display: 'none' }} disabled={pct !== null || !!busy} onChange={e => void send(e.target.files)} />
      </label>
    </div>

    <div style={card}>
      <div style={title}>📅 Mes pubs prévues{plan ? ` (${plan.planned.length})` : ''}</div>
      {!plan ? <div style={sub}>Chargement…</div> : !plan.planned.length ? <div style={sub}>Aucune pub programmée.</div> : plan.planned.map(p => (
        <div key={p.id + p.at} style={{ borderTop: `1px solid ${C.border}`, padding: '9px 0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, cursor: 'pointer' }} onClick={() => setOpen(open === p.id ? '' : p.id)}>
            <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>« {p.title} »</div>
            <div style={{ fontSize: 12, color: p.mode === 'publish' ? C.accent : C.muted, whiteSpace: 'nowrap' }}>{p.mode === 'publish' ? '⏰ programmée' : '❔ à choisir'}</div>
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>{when(p.at)}</div>
          {open === p.id && <>
            {p.url && <video src={p.url} controls playsInline style={{ width: '100%', maxHeight: 360, borderRadius: 10, marginTop: 8, background: '#000' }} />}
            {p.caption && <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', color: C.text, marginTop: 6, lineHeight: 1.45 }}>{p.caption}</div>}
          </>}
        </div>))}
      {!!plan?.posted.length && <>
        <div style={{ ...sub, marginTop: 10, fontWeight: 600 }}>✅ Publiées ces 7 jours</div>
        {plan.posted.map(p => <div key={(p.id ?? '') + p.at} style={{ fontSize: 12.5, color: C.muted, padding: '3px 0' }}>{p.title ? `« ${p.title} » · ` : ''}{when(p.at)}</div>)}
      </>}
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
