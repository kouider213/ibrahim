// 20/12 — Écoute le moteur : enregistrement sans filtre de voix (l'iPhone efface sinon le bruit), réponse ici et sur Telegram.
import { useEffect, useRef, useState } from 'react';
import { errMsg } from '../../services/errors.ts';
import { T, Btn } from '../ui/Kit.tsx';
import { Panel } from '../ui/Pro.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ErrBox, Small, post, type Data, type Deal } from './shared.tsx';

type Quand = 'demarrage' | 'ralenti';
const STEPS: Record<Quand, { label: string; s: number; dire: string[] }> = {
  demarrage: { label: 'Démarrage', s: 8, dire: ['Fais démarrer la voiture maintenant', 'Laisse tourner'] },
  ralenti: { label: 'Au ralenti', s: 16, dire: ['Laisse au ralenti, sans parler', 'Fais accélérer doucement, 2 fois'] },
};
const NIV: Record<NonNullable<Deal['sons']>[number]['niveau'], string> = { probable: 'Problème probable', possible: 'Problème possible', rien: 'Rien d\'anormal entendu', doute: 'Pas sûr, à refaire' };

export default function SoundPanel({ d, data, reload }: { d: Deal; data: Data; reload: () => Promise<void> }) {
  const [rec, setRec] = useState<Quand | null>(null), [left, setLeft] = useState(0), [wait, setWait] = useState(false), [err, setErr] = useState(''), [out, setOut] = useState('');
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const start = async (q: Quand) => {
    setErr(''); setOut('');
    let st: MediaStream | null = null;
    try { st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch { setErr('Le micro est bloqué. Autorise-le pour l\'app dans les réglages du téléphone.'); return; }
    const mr = new MediaRecorder(st), parts: Blob[] = []; let dead = false;
    const t0 = Date.now(), S = STEPS[q].s, tick = setInterval(() => { const l = Math.max(0, S - Math.floor((Date.now() - t0) / 1000)); setLeft(l); if (!l && mr.state === 'recording') mr.stop(); }, 250);
    const off = () => { clearInterval(tick); st!.getTracks().forEach(t => t.stop()); stop.current = null; };
    stop.current = () => { dead = true; if (mr.state === 'recording') mr.stop(); off(); };
    mr.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    mr.onstop = async () => {
      off(); if (dead) return; setRec(null); setWait(true);
      try {
        const b64 = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => ko(new Error('Enregistrement illisible')); r.readAsDataURL(new Blob(parts, { type: mr.mimeType })); });
        const r = await post<{ text: string }>(`/deals/${d.id}/bruit`, { audio: b64, quand: q }); setOut(r.text); await reload();
      } catch (e) { setErr(errMsg(e)); } finally { setWait(false); }
    };
    setLeft(S); setRec(q); mr.start(1000);
  };
  const last = d.sons?.[d.sons.length - 1];
  return (
    <Panel title="Écoute le moteur" right={last && !rec && !wait ? <span style={{ fontSize: 12.5, color: last.niveau === 'probable' ? T.bad : last.niveau === 'possible' ? T.warn : T.muted }}>{NIV[last.niveau]}</span> : undefined}>
      {rec ? <div style={{ textAlign: 'center', padding: '6px 0 2px' }}>
        <div className="dz-num" aria-live="polite" style={{ fontFamily: T.display, fontSize: 44, fontWeight: 650, letterSpacing: '-0.04em' }}>{left}</div>
        <div style={{ fontSize: 16, fontWeight: 600, margin: '2px 0 14px' }}>{STEPS[rec].dire[left > STEPS[rec].s / 2 ? 0 : 1]}</div>
        <Btn onClick={() => { stop.current?.(); setRec(null); }} style={{ width: '100%' }}>Annuler</Btn>
      </div> : <>
        <div style={{ display: 'flex', gap: 8 }}>{(Object.keys(STEPS) as Quand[]).map(q => <Btn key={q} disabled={wait} onClick={() => void start(q)} style={{ flex: '1 1 0', minWidth: 0, padding: '0 8px' }}>{STEPS[q].label}</Btn>)}</div>
        <Small>{wait ? 'J\'écoute, quelques secondes…' : `Capot ouvert, téléphone à 50 cm, sans parler.${data.me === 'kouider' ? ' La réponse arrive aussi sur Telegram.' : ''}`}</Small>
      </>}
      <ErrBox t={err} />
      {out && <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 14, background: 'var(--dz-track)', fontSize: 14.5, lineHeight: 1.5, whiteSpace: 'pre-line', userSelect: 'text' }}>{out}</div>}
      {out && <button onClick={() => setOut('')} style={{ background: 'none', border: 'none', color: T.muted, fontFamily: T.font, fontSize: 13.5, fontWeight: 600, minHeight: 44, padding: '0 2px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="x" size={14} />Cacher la réponse</button>}
    </Panel>
  );
}
