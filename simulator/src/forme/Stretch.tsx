// 26/12 — ÉTIREMENTS APRÈS LA SÉANCE (FORME) : 5 gestes choisis selon les muscles travaillés, 30 s chacun, guidés à la voix.
// Photos : même banque que les exercices (free-exercise-db). Aucune donnée envoyée, marche sans réseau une fois les photos vues.
import { useEffect, useRef, useState } from 'react';
import { F, card, btn, ghostBtn, Sheet, Ring } from './ui.tsx';
import { Anim } from './Exercises.tsx';
import { Ico } from '../components/ui/Icon.tsx';
import { vibrate } from './api.ts';

interface St { id: string; name: string; how: string; sides: boolean; for: string[] }
const LIST: St[] = [
  { id: 'Elbows_Back', name: 'Ouverture des pecs', how: 'Debout, mains dans le bas du dos, doigts vers le bas. Rapproche doucement les coudes derrière toi.', sides: false, for: ['pecs', 'epaules'] },
  { id: 'Upper_Back_Stretch', name: 'Haut du dos', how: 'Croise les doigts devant toi, arrondis les épaules et pousse les mains loin devant.', sides: false, for: ['dos'] },
  { id: 'Side-Lying_Floor_Stretch', name: 'Côté du dos', how: 'Allongé sur le côté, bras du dessus tendu au-dessus de la tête. Tire doucement sur le poignet.', sides: true, for: ['dos'] },
  { id: 'Shoulder_Stretch', name: 'Épaule', how: 'Passe un bras tendu devant la poitrine et garde-le avec l’autre bras.', sides: true, for: ['epaules', 'pecs', 'dos'] },
  { id: 'Triceps_Stretch', name: 'Triceps', how: 'Main derrière la tête, attrape le coude avec l’autre main et tire doucement.', sides: true, for: ['bras', 'pecs', 'epaules'] },
  { id: 'Standing_Biceps_Stretch', name: 'Biceps', how: 'Mains croisées dans le dos, bras tendus, paumes vers le bas. Monte un peu les bras.', sides: false, for: ['bras', 'dos'] },
  { id: 'Kneeling_Forearm_Stretch', name: 'Avant-bras', how: 'À genoux, paumes au sol, doigts vers les genoux. Recule doucement.', sides: false, for: ['bras'] },
  { id: 'On_Your_Side_Quad_Stretch', name: 'Avant de la cuisse', how: 'Allongé sur le côté, attrape ton pied derrière toi et avance un peu la hanche.', sides: true, for: ['jambes', 'cardio'] },
  { id: 'Ankle_On_The_Knee', name: 'Fessiers', how: 'Sur le dos, cheville posée sur l’autre genou. Ramène la cuisse vers toi.', sides: true, for: ['jambes'] },
  { id: 'Calf_Stretch_Hands_Against_Wall', name: 'Mollet', how: 'Mains au mur, une jambe derrière, talon au sol. Penche-toi vers le mur.', sides: true, for: ['jambes', 'cardio'] },
  { id: 'Overhead_Stretch', name: 'Ventre', how: 'Debout, doigts croisés, paumes vers le plafond. Grandis-toi, épaules basses.', sides: false, for: ['abdos'] },
  { id: 'Childs_Pose', name: 'Repos du dos', how: 'À genoux, fesses sur les talons, front au sol. Respire lentement.', sides: false, for: ['*'] },
];
const SEC = 30, READY = 5;
const img = (id: string) => [0, 1].map(n => `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${id}/${n}.jpg`);

/** 4 gestes pour les muscles travaillés (à tour de rôle, pour n'en oublier aucun) + le repos du dos à la fin. */
export function stretchesFor(muscles: string[]): St[] {
  const m = [...new Set(muscles.filter(x => LIST.some(s => s.for.includes(x))))], out: St[] = [], end = LIST[LIST.length - 1]!;
  for (let round = 0; round < 4 && out.length < 4; round++) for (const x of m) { const s = LIST.find(y => y.for.includes(x) && !out.includes(y)); if (s && out.length < 4) out.push(s); }
  for (const s of LIST) if (out.length < 4 && s !== end && !out.includes(s) && s.for.some(x => ['pecs', 'dos', 'epaules'].includes(x))) out.push(s);
  return [...out, end];
}

export function StretchSheet({ open, muscles, onClose, say }: { open: boolean; muscles: string[]; onClose: () => void; say: (t: string) => void }) {
  const list = useRef<St[]>([]);
  const [i, setI] = useState(0);
  const [end, setEnd] = useState(0);        // heure de fin du geste (reste juste même si l'écran s'est éteint)
  const [left, setLeft] = useState(0);      // secondes restantes quand c'est en pause
  const [, tick] = useState(0);
  const said = useRef('');
  const done = i >= list.current.length;
  const st = list.current[i];

  useEffect(() => {
    if (!open) return;
    list.current = stretchesFor(muscles); setI(0); setLeft(SEC); setEnd(0); said.current = ''; tick(x => x + 1);
    let lock: { release: () => Promise<void> } | null = null, off = false;
    void (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').then(l => { if (off) void l.release(); else lock = l; }).catch(() => {});
    return () => { off = true; void lock?.release().catch(() => {}); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (k: number, sec = SEC) => { const s = list.current[k]; setI(k); if (!s) { setEnd(0); vibrate(80); say('Étirements terminés. Bien joué.'); return; } setEnd(Date.now() + (sec + (sec === SEC ? READY : 0)) * 1000); if (sec === SEC) { said.current = ''; say(`${s.name}. ${s.how}`); } };
  const now = Date.now(), rest = end ? Math.max(0, Math.ceil((end - now) / 1000)) : left;
  const ready = !!end && rest > SEC;

  useEffect(() => {
    if (!open || !end) return;
    const t = setInterval(() => {
      const r = Math.ceil((end - Date.now()) / 1000);
      if (list.current[i]?.sides && r <= SEC / 2 && r > 0 && said.current !== `side${i}`) { said.current = `side${i}`; vibrate(40); say('Change de côté.'); }
      if (r <= 0) { vibrate(60); start(i + 1); } else tick(x => x + 1);
    }, 250);
    return () => clearInterval(t);
  }, [open, end, i]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { try { speechSynthesis.cancel(); } catch { /* */ } onClose(); };
  return (
    <Sheet open={open} onClose={close} title="Étirements" z={80}>
      {done || !st ? <div style={{ textAlign: 'center', padding: '14px 4px 6px' }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>C’est fait</div>
        <div style={{ fontSize: 14, color: F.muted, margin: '6px 0 18px' }}>Bois un verre d’eau et profite de ta récupération.</div>
        <button onClick={close} style={{ ...btn, width: '100%' }}>Fermer</button>
      </div> : <>
        <div style={{ display: 'flex', gap: 5, marginBottom: 12 }} aria-hidden>{list.current.map((s, k) => <span key={s.id} style={{ flex: 1, height: 4, borderRadius: 2, background: k < i ? F.green : k === i ? F.accent : F.line }} />)}</div>
        <div style={{ ...card, padding: 8, background: F.tile }}><Anim img={img(st.id)} alt={st.name} h={190} /></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 14 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: F.accent }}>{i + 1} sur {list.current.length}{st.sides ? ' · 15 s de chaque côté' : ''}</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>{st.name}</div>
            <div style={{ fontSize: 14, color: F.muted, marginTop: 4, lineHeight: 1.45 }}>{st.how}</div>
          </div>
          <Ring value={SEC - Math.min(SEC, rest)} max={SEC} size={84} stroke={7} track="var(--f-line)"><span role="timer" style={{ fontSize: ready ? 13 : 24, fontWeight: 700, color: F.ink, fontVariantNumeric: 'tabular-nums' }}>{ready ? 'Prêt ?' : Math.ceil(rest)}</span></Ring>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button onClick={() => { if (end) { setLeft(Math.min(SEC - 0.01, rest)); setEnd(0); } else start(i, left); }} style={{ ...btn, flex: 2 }}>{end ? 'Pause' : left < SEC ? 'Reprendre' : 'Commencer'}</button>
          <button onClick={() => { if (end) start(i + 1); else { setI(i + 1); setLeft(SEC); } }} style={{ ...ghostBtn, flex: 1 }}>Passer</button>
        </div>
        <div style={{ fontSize: 12.5, color: F.muted, textAlign: 'center', marginTop: 12, lineHeight: 1.45 }}><Ico e="💡" />Tu dois sentir que ça tire, jamais une douleur. Si ça fait mal, passe ce geste.</div>
      </>}
    </Sheet>
  );
}
