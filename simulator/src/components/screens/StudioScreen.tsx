import { askOk } from '../ui/Dialog.tsx';
import { errMsg as errText } from '../../services/errors.ts';
import { useState, useEffect, useCallback } from 'react';
import { business, type StudioOptions, type StudioPlan, type StudioJob, type StudioShot } from '../../services/api.ts';
import { SkeletonCards } from '../ui/Premium.tsx';
import { T, Screen, PageHeader, Segmented, Badge } from '../ui/Kit.tsx';
import { StatStrip, Meter } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import MontageEditor, { uploadFile } from './MontageEditor.tsx';
import AiRetouche from './AiRetouche.tsx';
import MyPub from './MyPub.tsx';
import { Ico } from '../ui/Icon.tsx';
import { C, btn, chip, card, input, label } from '../ui/studioStyle.ts';
import { Label } from '../ui/Icon.tsx';

// « STUDIO VIDÉO » : vidéos virales 9:16 niveau Higgsfield. Dzaryx écrit le scénario, génère les plans IA
// (Kling 3.0, Veo 3.1, Seedance 2.0 via fal.ai) et fait le montage (voix off, sous-titres, musique, CTA).
// Le rendu tourne sur le serveur ; la vidéo arrive ici et sur Telegram.

const LANGS: Record<string, string> = { fr: '🇫🇷 Français', darija: '🇩🇿 Darija', ar: 'العربية', en: '🇬🇧 English' };
const RUNNING = ['queued', 'shots', 'audio', 'montage'];

function snap(durations: number[], d: number): number {
  return durations.reduce((best, v) => (Math.abs(v - d) < Math.abs(best - d) ? v : best), durations[0] ?? d);
}

export default function StudioScreen() {
  const [opts, setOpts] = useState<StudioOptions | null>(null);
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [spent, setSpent] = useState(0);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'editor' | 'retouche' | 'ia' | 'tiktok' | 'mapub'>(() => { try { const t = sessionStorage.getItem('dz:studio-tab'); sessionStorage.removeItem('dz:studio-tab'); if (t === 'mapub') return 'mapub'; } catch { /* rien */ } return 'editor'; });

  // Création
  const [mode, setMode] = useState<'viral' | 'single'>('viral');
  const [idea, setIdea] = useState('');
  const [template, setTemplate] = useState('autolux');
  const [lang, setLang] = useState('fr');
  const [seconds, setSeconds] = useState(20);
  const [camera, setCamera] = useState('drone');
  const [single, setSingle] = useState(5);
  const [car, setCar] = useState<{ name: string; image_url: string } | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [upPct, setUpPct] = useState<number | null>(null);
  const pickPhoto = async (f: File | undefined) => {
    if (!f) return;
    setUpPct(0);
    try { const u = await uploadFile(f, setUpPct); setImageUrl(u); setCar(null); say('📸 Photo prête'); }
    catch (e) { say(`❌ ${errText(e)}`); }
    finally { setUpPct(null); }
  };

  // Plan + rendu
  const [plan, setPlan] = useState<StudioPlan | null>(null);
  const [model, setModel] = useState('gratuit');
  const [nativeAudio, setNativeAudio] = useState(false);
  const [voice, setVoice] = useState(true);
  const [music, setMusic] = useState(true);
  const [subtitles, setSubtitles] = useState(true);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 4000); };
  const loadJobs = useCallback(async () => {
    try { const r = await business.studioJobs(); setJobs(r.jobs); setSpent(r.spentUsd); } catch { /* garde l'affichage */ }
  }, []);
  useEffect(() => {
    business.studioOptions().then(o => { setOpts(o); setSpent(o.spentUsd); if (o.defaultModel) setModel(o.defaultModel); }).catch(e => say(`❌ ${errText(e)}`));
    void loadJobs();
  }, [loadJobs]);
  const anyRunning = jobs.some(j => RUNNING.includes(j.status));
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(() => void loadJobs(), 8000);
    return () => clearInterval(t);
  }, [anyRunning, loadJobs]);

  const startImage = imageUrl.trim() || car?.image_url || undefined;
  const makePlan = async () => {
    setBusy(true);
    try {
      const p = mode === 'viral'
        ? await business.studioPlan({ idea, template, lang, seconds, ...(startImage ? { imageUrl: startImage } : {}), ...(car && !imageUrl.trim() ? { carName: car.name } : {}) })
        : await business.studioPlan({ manual: { prompt: idea.trim() || 'Bring this photo to life: the car drives away smoothly on a sunny street, cinematic, people walking nearby', camera, duration: single, ...(startImage ? { imageUrl: startImage } : {}) } });
      setPlan(p); setVoice(!!p.voiceover); setMusic(!!p.voiceover);
    } catch (e) { say(`❌ ${errText(e)}`); }
    finally { setBusy(false); }
  };

  // Création en 1 clic : Dzaryx écrit le scénario puis lance tout de suite le rendu gratuit,
  // toujours avec voix off + sous-titres + signature FIK à la fin.
  const quickCreate = async () => {
    setBusy(true);
    try {
      say('✍️ Dzaryx écrit ta pub…');
      const p = await business.studioPlan({ idea, template, lang, seconds, ...(startImage ? { imageUrl: startImage } : {}), ...(car && !imageUrl.trim() ? { carName: car.name } : {}) });
      await business.studioRender(p, { model, nativeAudio: false, voice: true, music: model !== 'gratuit', subtitles: true });
      say(`🎬 C'est parti (${model === 'gratuit' ? 'Hugging Face gratuit' : 'Kling, puis gratuit si plus de crédit'}) : « ${p.title} » avec voix off et signature FIK. La vidéo arrive ici et sur Telegram.`);
      setIdea('');
      await loadJobs();
    } catch (e) { say(`❌ ${errText(e)}`); }
    finally { setBusy(false); }
  };

  const m = opts?.models.find(x => x.id === model);
  const costOf = (id: string) => {
    const md = opts?.models.find(x => x.id === id);
    if (!md || !plan) return 0;
    const rate = nativeAudio ? md.perSecAudio : md.perSec;
    return plan.shots.reduce((s, sh) => s + snap(md.durations, sh.duration) * rate, 0) + (music && id !== 'gratuit' ? 0.02 : 0);
  };
  const cost = costOf(model);

  const render = async () => {
    if (!plan) return;
    if ((model === 'veo31' || model === 'seedance2') && !(await askOk(`Lancer le rendu PAYANT avec ${m?.label ?? model} ?\nCoût estimé ≈ ${cost.toFixed(2).replace('.', ',')} $ sur ton crédit fal.ai.`))) return;
    setBusy(true);
    try {
      await business.studioRender(plan, { model, nativeAudio, voice, music: model === 'gratuit' ? false : music, subtitles });
      say(model === 'gratuit' ? `🎬 Rendu gratuit lancé : ≈ ${plan.shots.length + 2} min. La vidéo arrivera ici et sur Telegram.` : '🎬 Rendu lancé : 5 à 15 min. La vidéo arrivera ici et sur Telegram.');
      setPlan(null); setIdea('');
      await loadJobs();
    } catch (e) { say(`❌ ${errText(e)}`); }
    finally { setBusy(false); }
  };

  const setShot = (i: number, patch: Partial<StudioShot>) => plan && setPlan({ ...plan, shots: plan.shots.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const done = jobs.filter(j => j.status === 'done').length;
  // 02/12 Kouider : « rien marqué en cours alors qu'il y a des pubs qui vont arriver » → pubs programmées comptées et listées
  const [planned, setPlanned] = useState<Array<{ id: string; at: string; title: string; mode: string; url?: string }>>([]);
  useEffect(() => { business.studioPlanned().then(r => setPlanned(r.planned ?? [])).catch(() => setPlanned([])); }, [tab]);
  const [openJob, setOpenJob] = useState('');
  const isImg = (u: string) => /\.(jpe?g|png|webp)(\?|$)/i.test(u);
  const thumbSrc = (u: string) => (u.includes('#') ? u : `${u}#t=0.5`);
  const whenFr = (iso: string) => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const Thumb = ({ url, w = 58 }: { url?: string; w?: number }) => (
    <div style={{ width: w, height: Math.round(w * 16 / 9), borderRadius: 12, overflow: 'hidden', flexShrink: 0, background: '#000', border: '1px solid var(--dz-card-line)', position: 'relative' }}>
      {url ? (isImg(url) ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <video src={thumbSrc(url)} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }} />)
        : <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.35)' }}><Icon name="film" size={20} /></div>}
      {url && !isImg(url) && <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 26, height: 26, borderRadius: 13, background: 'rgba(0,0,0,0.55)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="play" size={12} stroke={2.4} /></span>}
    </div>
  );

  return (
    <Screen toast={toast} header={<>
      <PageHeader eyebrow="Studio vidéo" title="Montage" compact subtitle="Vidéos, retouche et pubs, gratuit" />
      <div style={{ padding: '0 16px 12px' }}>
        <Segmented value={tab === 'tiktok' ? 'editor' : tab} onChange={k => setTab(k)} items={[{ id: 'editor', label: '✂️ Éditeur' }, { id: 'retouche', label: '🪄 Retouche' }, { id: 'ia', label: '🤖 Pub IA' }, { id: 'mapub', label: '📤 Ma pub' }]} />
      </div>
    </>}>
        {!opts ? <SkeletonCards /> : (<>
          <StatStrip items={[
            { label: 'Vidéos', value: String(done) },
            { label: 'En fabrication', value: String(jobs.filter(j => RUNNING.includes(j.status)).length), color: anyRunning ? T.warn : undefined },
            { label: 'Pubs prévues', value: String(planned.length), sub: planned[0] ? whenFr(planned[0].at) : 'aucune', color: planned.length ? T.ok : undefined, onClick: () => setTab('mapub') },
          ]} />
          {tab === 'mapub' && <MyPub say={say} />}
          {tab === 'retouche' && <AiRetouche say={say} onLaunched={() => void loadJobs()} />}
          {tab === 'editor' && <MontageEditor say={say} onExported={() => void loadJobs()} />}

          {tab === 'ia' && !plan && (
            <div style={card}>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                <button style={{ ...chip(mode === 'viral'), flex: 1, minWidth: 0 }} onClick={() => setMode('viral')}><Ico e="🔥" />Vidéo virale</button>
                <button style={{ ...chip(mode === 'single'), flex: 1, minWidth: 0 }} onClick={() => setMode('single')}><Ico e="📸" />Photo → vidéo</button>
              </div>
              <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.45 }}>
                {mode === 'viral'
                  ? 'Dzaryx écrit le scénario, génère 3 à 6 plans IA et fait le montage : voix off, sous-titres animés, musique, accroche et appel à l\'action.'
                  : 'Façon Higgsfield : une simple photo (ou juste un texte) devient une vraie vidéo IA — la voiture roule, des gens, un lieu, la caméra bouge. Décris ce que tu veux voir.'}
              </div>

              <div style={label}>{mode === 'viral' ? 'Ton idée (facultatif)' : 'Ce que tu veux voir'}</div>
              <textarea aria-label={mode === 'viral' ? 'Ex. 3 raisons de louer chez FIK Conciergerie cet été, pour la diaspora qui arrive à Oran' : 'Ex. la voiture sort du parking et roule sur la corniche d\'Oran au coucher du soleil, des gens marchent'} style={input} rows={3} value={idea} onChange={e => setIdea(e.target.value)}
                placeholder={mode === 'viral' ? 'Ex. 3 raisons de louer chez FIK Conciergerie cet été, pour la diaspora qui arrive à Oran' : 'Ex. la voiture sort du parking et roule sur la corniche d\'Oran au coucher du soleil, des gens marchent'} />

              {mode === 'viral' ? (<>
                <div style={label}>Type de vidéo</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {opts.templates.map(t => <button key={t.id} style={chip(template === t.id)} onClick={() => setTemplate(t.id)}>{t.label}</button>)}
                </div>
                <div style={label}>Langue de la voix</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {opts.langs.map(l => <button key={l} style={chip(lang === l)} onClick={() => setLang(l)}>{LANGS[l] ?? l}</button>)}
                </div>
                <div style={label}>Durée</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {[15, 20, 30, 45].map(s => <button key={s} style={chip(seconds === s)} onClick={() => setSeconds(s)}>{s} s</button>)}
                </div>
              </>) : (<>
                <div style={label}>Mouvement de caméra</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {opts.cameras.map(c => <button key={c.id} style={chip(camera === c.id)} onClick={() => setCamera(c.id)}>{c.label}</button>)}
                </div>
                <div style={label}>Durée</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {[5, 8, 10].map(s => <button key={s} style={chip(single === s)} onClick={() => setSingle(s)}>{s} s</button>)}
                </div>
              </>)}

              <div style={label}>Photo de départ (facultatif)</div>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {opts.cars.map(c => (
                  <button key={c.id} onClick={() => setCar(car?.name === c.name ? null : c)}
                    style={{ flex: '0 0 auto', width: 86, background: 'none', border: `2px solid ${car?.name === c.name ? C.accent : C.border}`, borderRadius: 10, padding: 0, cursor: 'pointer', overflow: 'hidden' }}>
                    <img src={c.image_url} alt={c.name} style={{ width: '100%', height: 54, objectFit: 'cover', display: 'block' }} />
                    <div style={{ fontSize: 13.5, color: C.text, padding: '3px 4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</div>
                  </button>
                ))}
              </div>
              <label style={{ ...btn('var(--dz-card)', C.text), border: '1px solid var(--dz-line-strong)', display: 'flex', textAlign: 'center', marginTop: 8, opacity: upPct !== null ? 0.6 : 1 }}>
                <Label>{`${upPct !== null ? `📤 Envoi… ${upPct} %` : imageUrl ? '✅ Ta photo est prête — changer' : '📸 Envoyer une photo de mon téléphone'}`}</Label>
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => void pickPhoto(e.target.files?.[0])} />
              </label>
              {imageUrl && <img src={imageUrl} alt="" style={{ width: 90, borderRadius: 8, marginTop: 6, display: 'block' }} />}

              {mode === 'viral' ? (<>
                <button style={{ ...btn(C.accent, '#f2f2f5'), width: '100%', marginTop: 12, padding: '14px 13px', fontSize: 15, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={() => void quickCreate()}>
                  <Label>{`${busy ? '✍️ Dzaryx prépare…' : `🎬 Créer ma pub (1 clic${model === 'gratuit' ? ', gratuit' : ''})`}`}</Label>
                </button>
                <div style={{ fontSize: 11.5, color: C.muted, marginTop: 6, lineHeight: 1.4, textAlign: 'center' }}>
                  {model === 'gratuit' ? 'Mode gratuit (Hugging Face) : le crédit Kling est épuisé ou absent.' : 'Kling 3.0 en premier ; si le crédit fal.ai est épuisé, Dzaryx passe tout seul en gratuit (Hugging Face).'} Voix off, sous-titres et signature FIK automatiques. Pas d'idée ? Laisse vide.
                </div>
                <button style={{ ...btn('rgba(var(--dz-ink-rgb),0.054)', C.text), width: '100%', marginTop: 8, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={() => void makePlan()}>
                  <Label>{`✏️ Voir et modifier le scénario avant`}</Label>
                </button>
              </>) : (
                <button style={{ ...btn(C.accent, '#f2f2f5'), width: '100%', marginTop: 12, opacity: busy || (!idea.trim() && !startImage) ? 0.5 : 1 }} disabled={busy || (!idea.trim() && !startImage)} onClick={() => void makePlan()}>
                  <Label>{`${busy ? '✍️ Dzaryx prépare…' : '✍️ Préparer la vidéo IA (gratuit)'}`}</Label>
                </button>
              )}
            </div>
          )}

          {tab === 'ia' && plan && (<>
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input style={{ ...input, fontWeight: 600, fontSize: 15 }} value={plan.title} onChange={e => setPlan({ ...plan, title: e.target.value })} />
                <button style={btn('rgba(var(--dz-ink-rgb),0.072)', C.text)} onClick={() => setPlan(null)}><Label>✕</Label></button>
              </div>
              {plan.template !== 'manuel' && (<>
                <div style={label}>Accroche (2 premières secondes)</div>
                <input style={input} value={plan.hook} onChange={e => setPlan({ ...plan, hook: e.target.value })} />
                <div style={label}>Voix off</div>
                <textarea style={input} rows={4} value={plan.voiceover} onChange={e => setPlan({ ...plan, voiceover: e.target.value })} />
                <div style={label}>Appel à l'action (fin)</div>
                <input style={input} value={plan.cta} onChange={e => setPlan({ ...plan, cta: e.target.value })} />
              </>)}
            </div>

            {plan.shots.map((s, i) => (
              <div key={i} style={card}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, flex: 1 }}><Ico e="🎥" />Plan {i + 1}</div>
                  <select value={s.camera} onChange={e => setShot(i, { camera: e.target.value })} style={{ ...input, width: 'auto', padding: '6px 8px', fontSize: 12 }}>
                    {opts.cameras.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                  <select value={s.duration} onChange={e => setShot(i, { duration: Number(e.target.value) })} style={{ ...input, width: 'auto', padding: '6px 8px', fontSize: 12 }}>
                    {[3, 4, 5, 6, 7, 8, 10].map(d => <option key={d} value={d}>{d} s</option>)}
                  </select>
                  {plan.shots.length > 1 && <button style={btn('rgba(224,48,79,0.15)', C.red)} onClick={() => setPlan({ ...plan, shots: plan.shots.filter((_, k) => k !== i) })}><Label>🗑</Label></button>}
                </div>
                <textarea style={{ ...input, fontSize: 16 }} rows={3} value={s.prompt} onChange={e => setShot(i, { prompt: e.target.value })} />
                {plan.image_url && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: C.muted, marginTop: 6 }}>
                    <input type="checkbox" checked={!!s.use_image} onChange={e => setShot(i, { use_image: e.target.checked })} /> Partir de la photo
                  </label>
                )}
              </div>
            ))}

            <div style={card}>
              <div style={{ ...label, marginTop: 0 }}>MODÈLE IA</div>
              {opts.models.map(md => (
                <button key={md.id} onClick={() => setModel(md.id)}
                  style={{ display: 'block', width: '100%', textAlign: 'left', background: model === md.id ? 'rgba(214,51,138,0.12)' : 'rgba(var(--dz-ink-rgb),0.027)',
                    border: `1px solid ${model === md.id ? C.accent : C.border}`, borderRadius: 10, padding: 10, marginBottom: 6, color: C.text, cursor: 'pointer', fontFamily: C.font }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: 13 }}>
                    <span>{model === md.id ? '◉' : '○'} {md.label}</span><span style={{ color: md.id === 'gratuit' ? C.green : C.gold }}>{md.id === 'gratuit' ? '0 €' : `≈ ${costOf(md.id).toFixed(2).replace('.', ',')} $`}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: C.muted, marginTop: 2 }}>{md.note}</div>
                </button>
              ))}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {plan.voiceover && <button style={chip(voice)} onClick={() => setVoice(!voice)}><Ico e="🎙" />Voix off</button>}
                {model !== 'gratuit' && <button style={chip(music)} onClick={() => setMusic(!music)}><Ico e="🎵" />Musique IA</button>}
                {plan.voiceover && <button style={chip(subtitles)} onClick={() => setSubtitles(!subtitles)}><Ico e="💬" />Sous-titres</button>}
                {model !== 'gratuit' && <button style={chip(nativeAudio)} onClick={() => setNativeAudio(!nativeAudio)}><Ico e="🔊" />Son natif du modèle</button>}
              </div>
              <button style={{ ...btn(C.accent, '#f2f2f5'), width: '100%', marginTop: 12, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={() => void render()}>
                <Label>{`🎬 Lancer le rendu · ${model === 'gratuit' ? '0 €' : `≈ ${cost.toFixed(2).replace('.', ',')} $`}`}</Label>
              </button>
              <div style={{ fontSize: 11, color: C.muted, marginTop: 6, lineHeight: 1.4 }}>
                {model === 'gratuit' ? 'Gratuit : une image IA par plan, animée au montage. Rendu ≈ 1 min par plan, la vidéo arrive ici et sur Telegram.' : 'Payant : le coût est prélevé sur ton crédit fal.ai (prix publics, peuvent bouger). Rendu : 5 à 15 min.'}
              </div>
            </div>
          </>)}

          {tab !== 'mapub' && planned.length > 0 && <>
            <div style={{ ...label, margin: '22px 4px 10px' }}>Pubs prévues sur TikTok · {planned.length}</div>
            <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
              {planned.map((p, i) => (
                <div key={p.id + p.at} onClick={() => setTab('mapub')} role="button" className="dz-press" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderTop: i ? '1px solid var(--dz-line)' : 'none', cursor: 'pointer' }}>
                  <Thumb url={p.url} w={40} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.title}</div>
                    <div className="dz-num" style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>{whenFr(p.at)}</div>
                  </div>
                  <Badge color={p.mode === 'publish' ? T.ok : T.warn}>{p.mode === 'publish' ? 'Programmée' : 'À choisir'}</Badge>
                </div>
              ))}
            </div>
          </>}

          {jobs.length > 0 && <div style={{ ...label, margin: '22px 4px 10px' }}>Mes vidéos · {jobs.length}</div>}
          {jobs.map(j => {
            const run = RUNNING.includes(j.status);
            const kind = j.planId === 'montage' ? 'Montage' : j.planId === 'ai-edit' ? 'Retouche IA' : j.planId === 'pub' ? 'Pub' : (opts.models.find(x => x.id === j.model)?.label ?? j.model);
            const ready = j.status === 'done' && !!j.url;
            const open = openJob === j.id;
            return (
            <div key={j.id} style={card}>
              <div onClick={() => ready && setOpenJob(open ? '' : j.id)} role={ready ? 'button' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: ready ? 'pointer' : undefined }}>
                <Thumb url={ready ? j.url : undefined} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.015em', lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{j.title}</div>
                  <div className="dz-num" style={{ fontSize: 12.5, color: C.muted, marginTop: 4 }}>{kind} · {new Date(j.createdAt).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{j.model === 'gratuit' ? '' : ` · ${j.status === 'done' ? j.costUsd.toFixed(2) : `≈ ${j.estimateUsd.toFixed(2)}`} $`}</div>
                  <div style={{ marginTop: 8 }}><Badge color={j.status === 'done' ? T.ok : j.status === 'error' ? T.bad : T.warn}>{j.status === 'done' ? (ready ? (open ? 'Lecture' : 'Prête · toucher pour voir') : 'Prête') : j.status === 'error' ? 'Erreur' : `En fabrication · ${j.progress} %`}</Badge></div>
                </div>
              </div>
              {run && <div style={{ marginTop: 12 }}><Meter pct={j.progress} color={T.warn} height={4} /><div style={{ fontSize: 12, color: C.muted, marginTop: 7 }}>{j.step}</div></div>}
              {j.status === 'error' && <div style={{ fontSize: 12.5, color: T.bad, marginTop: 10, lineHeight: 1.45 }}>{j.error}</div>}
              {ready && open && (isImg(j.url!)
                ? <img src={j.url} alt="" style={{ width: '100%', maxHeight: 520, objectFit: 'contain', borderRadius: 14, marginTop: 12, background: '#000' }} />
                : <video src={thumbSrc(j.url!)} controls autoPlay playsInline preload="metadata" style={{ width: '100%', maxHeight: 520, borderRadius: 14, marginTop: 12, background: '#000' }} />)}
              {ready && (<>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <a href={j.url} target="_blank" rel="noreferrer" download style={{ ...btn('var(--dz-card)', C.text), border: '1px solid var(--dz-line-strong)', textDecoration: 'none', flex: 1 }}><Icon name="download" size={16} />Télécharger</a>
                  {j.caption && <button style={{ ...btn('var(--dz-card)', C.text), border: '1px solid var(--dz-line-strong)', flex: 1 }}
                    onClick={() => { void navigator.clipboard?.writeText(j.caption ?? '').then(() => say('📋 Légende copiée')).catch(() => say(j.caption ?? '')); }}><Icon name="copy" size={16} />Légende</button>}
                </div>
                {j.planId === 'pub' && (
                  <button style={{ ...btn(C.accent, ''), width: '100%', marginTop: 8 }}
                    onClick={() => { void business.studioPublishTiktok(j.id).then(r => say(r.message)).catch(() => say('❌ Publication impossible pour le moment')); }}>
                    <Icon name="send" size={16} />Valider et publier sur TikTok
                  </button>
                )}
              </>)}
            </div>
          ); })}
        </>)}
    </Screen>
  );
}
