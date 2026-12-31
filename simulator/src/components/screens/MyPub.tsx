import { errMsg } from '../../services/errors.ts';
import { useEffect, useState } from 'react';
import { business, type PubCalendarData } from '../../services/api.ts';
import { getSimActor } from '../../services/api.ts';
import PubStats from './PubStats.tsx';
import { PubCalendar } from './PubCalendar.tsx';
import { uploadFile } from './MontageEditor.tsx';
import { C, card, btn as baseBtn, ghost, title, sub, input } from '../ui/studioStyle.ts';
import { Label } from '../ui/Icon.tsx';
import { Segmented } from '../ui/Kit.tsx';
const wbtn = (bg: string, color: string) => ({ ...baseBtn(bg, color), width: '100%' });

// 📤 30/11 Kouider : « je vais rajouter une musique moi-même, je dois pouvoir les renvoyer à Dzaryx, il la partage au bon moment »
// + « il doit pouvoir créer le même style de vidéo, je dois pouvoir choisir selon plusieurs propositions ».

/** La prochaine pub, comme elle sera vue sur TikTok : l'image, la date, le compte à rebours. */
function NextPub({ tick }: { tick: number }) {
  const [d, setD] = useState<PubCalendarData | null>(null), [play, setPlay] = useState(false);
  useEffect(() => { let off = false; setPlay(false); business.studioPlanned().then(x => { if (!off) setD(x); }).catch(() => undefined); return () => { off = true; }; }, [tick]);   // l'erreur est dite par le calendrier juste dessous
  if (!d) return null;
  const next = [...d.planned].filter(p => Date.parse(p.at) > Date.now()).sort((a, b) => a.at.localeCompare(b.at))[0], n = d.planned.length;
  if (!next) return <div style={card}><div style={title}>Rien de programmé</div><div style={{ ...sub, marginBottom: 0 }}>{d.ready?.length ? `${d.ready.length} vidéo${d.ready.length > 1 ? 's sont prêtes' : ' est prête'} : touche un jour du calendrier pour la placer.` : 'Ajoute une vidéo, Dzaryx choisit le meilleur moment.'}</div></div>;
  const at = new Date(next.at), h = Math.max(0, Math.round((at.getTime() - Date.now()) / 36e5)), when = h < 1 ? 'dans moins d’une heure' : h < 48 ? `dans ${h} h` : `dans ${Math.round(h / 24)} jours`;
  const lastDay = [...d.planned].sort((a, b) => b.at.localeCompare(a.at))[0]!;
  return <div style={{ ...card, display: 'flex', gap: 14, alignItems: 'stretch' }}>
    <div style={{ width: 104, flexShrink: 0, aspectRatio: '9 / 16', borderRadius: 14, overflow: 'hidden', background: '#000', position: 'relative' }}>
      {next.url && <video key={String(play)} src={play ? next.url : `${next.url}#t=1.5`} playsInline preload="metadata" controls={play} autoPlay={play} style={{ width: '100%', height: '100%', objectFit: play ? 'contain' : 'cover', display: 'block' }} />}
      {next.url && !play && <button aria-label="Voir la vidéo" onClick={() => setPlay(true)} style={{ position: 'absolute', inset: 0, border: 0, background: 'rgba(0,0,0,.18)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><span style={{ width: 44, height: 44, borderRadius: 22, background: 'rgba(255,255,255,.94)', display: 'grid', placeItems: 'center' }}><svg width="16" height="18" viewBox="0 0 16 18" aria-hidden><path d="M2 1.5v15l12.5-7.5z" fill="#111" /></svg></span></button>}
    </div>
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ fontSize: 13, color: C.muted }}>Prochaine pub, {when}</div>
      <div style={{ fontSize: 17, fontWeight: 640, letterSpacing: '-0.025em', lineHeight: 1.28, color: C.text, margin: '4px 0 6px', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{next.title}</div>
      <div style={{ fontSize: 14, color: C.text }}>{at.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase())} à {at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.45, marginTop: 'auto', paddingTop: 10 }}>{n > 1 ? `${n} pubs programmées, jusqu’au ${new Date(lastDay.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.` : 'C’est la seule programmée.'}{d.ready?.length ? ` ${d.ready.length} autre${d.ready.length > 1 ? 's' : ''} prête${d.ready.length > 1 ? 's' : ''}, sans date.` : ''}</div>
    </div>
  </div>;
}

type Tab = 'publier' | 'chiffres' | 'creer';
export default function MyPub({ say }: { say: (t: string) => void }) {
  const [pct, setPct] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [idea, setIdea] = useState('');
  const [busy, setBusy] = useState('');
  const [answer, setAnswer] = useState('');

  const [tick, setTick] = useState(0);
  const [step, setStep] = useState('');
  const boss = getSimActor() === 'kouider', [tab, setTab] = useState<Tab>('publier');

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
      setTick(t => t + 1);
    } catch (e) { say(`❌ ${errMsg(e, 'envoi raté')}`); }
    finally { setPct(null); setBusy(''); setStep(''); }
  };
  const act = async (action: 'pub_ideas' | 'pub_mg' | 'pub_skip') => {
    setBusy(action); setAnswer('');
    try { const r = await business.studioPubAction(action, idea); setAnswer(r.text); }
    catch (e) { say(`❌ ${errMsg(e)}`); }
    finally { setBusy(''); }
  };

  return (<>
    <div style={{ marginBottom: 12 }}><Segmented<Tab> gap={8} value={tab} onChange={setTab} items={[{ id: 'publier', label: 'Publier' }, ...(boss ? [{ id: 'chiffres' as const, label: 'Résultats' }] : []), { id: 'creer', label: 'Créer' }]} /></div>
    {tab === 'publier' && <>
    <NextPub tick={tick} />
    <div style={card}>
      <div style={title}>Ajouter une pub</div>
      <div style={sub}>Choisis tes vidéos finies, avec leur musique. Dzaryx écrit la légende et en publie une par jour, au meilleur moment. Écris « maintenant » pour publier tout de suite.</div>
      <input aria-label="Un mot sur la pub (facultatif)" value={note} onChange={e => setNote(e.target.value)} placeholder="Un mot sur la pub (facultatif)"
        style={{ ...input, marginBottom: 10 }} />
      <label style={{ ...wbtn(C.accent, '#fff'), display: 'flex', textAlign: 'center', opacity: pct !== null || busy ? 0.6 : 1 }}>
        <Label>{`${pct !== null ? `${step}Envoi… ${pct} %` : busy === 'mine' ? `${step}Dzaryx prépare ta pub…` : '🎬 Choisir mes vidéos'}`}</Label>
        <input type="file" accept="video/*" multiple style={{ display: 'none' }} disabled={pct !== null || !!busy} onChange={e => void send(e.target.files)} />
      </label>
    </div>

    {answer && <div style={{ ...card, whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5, color: C.text }}>{answer}</div>}
    <PubCalendar say={say} tick={tick} />
    </>}

    {tab === 'chiffres' && boss && <PubStats tick={tick} />}

    {tab === 'creer' && <>
    <div style={card}>
      <div style={title}>Une pub faite par Dzaryx</div>
      <div style={sub}>Voix naturelle, textes animés, tes vraies voitures. Gratuite, prête en 10 à 15 minutes {getSimActor() === 'karim' ? '(tu reçois une notification)' : 'sur Telegram (avec et sans musique)'}.</div>
      <input aria-label="Ton idée (facultatif) : ex. les packs pour l'été" value={idea} onChange={e => setIdea(e.target.value)} placeholder="Ton idée (facultatif) : ex. les packs pour l'été"
        style={{ ...input, marginBottom: 10 }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 7 }}>
        <button style={wbtn(C.accent, '#fff')} disabled={!!busy} onClick={() => void act('pub_ideas')}><Label>{busy === 'pub_ideas' ? 'Dzaryx réfléchit…' : '💡 Propose-moi 3 idées'}</Label></button>
        <button style={ghost} disabled={!!busy} onClick={() => void act('pub_mg')}><Label>{busy === 'pub_mg' ? 'Écriture du script…' : '⚡ Fais-la direct'}</Label></button>
        <button style={{ ...ghost, fontWeight: 600, color: C.muted }} disabled={!!busy} onClick={() => void act('pub_skip')}><Label>🚫 Pas de pub aujourd'hui</Label></button>
      </div>
    </div>

    {answer && <div style={{ ...card, whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5, color: C.text }}>{answer}</div>}
    </>}
  </>);
}
