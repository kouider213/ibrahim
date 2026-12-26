import { useEffect, useRef, useState } from 'react';
import { post, type Lang } from './shared.tsx';

// Son et micro de la page LANGUES. Le micro s'éteint après chaque phrase (sinon l'iPhone joue le son tout bas) et rien n'est gardé.
// ── Son : un seul lecteur, débloqué au premier toucher (iPhone refuse un son lancé après une attente réseau) ──
const player = typeof Audio !== 'undefined' ? new Audio() : null;
let unlocked = false;
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
export const unlock = () => { if (unlocked || !player) return; unlocked = true; player.src = SILENCE; player.play().catch(() => { unlocked = false; }); };
const clips = new Map<string, Promise<string | null>>();
let turn = 0;
export const clip = (lang: Lang, text: string) => {
  const k = `${lang}:${text}`;
  if (!clips.has(k)) clips.set(k, post<{ audio: string | null }>('voice', { lang, text }).then(r => { if (!r.audio) clips.delete(k); return r.audio; }).catch(() => { clips.delete(k); return null; }));
  return clips.get(k)!;
};
export async function playB64(b64: string, rate = 1) { if (!player) return; player.src = `data:audio/mpeg;base64,${b64}`; player.defaultPlaybackRate = rate; player.playbackRate = rate; await player.play().catch(() => {}); }
export const hush = () => { turn++; player?.pause(); try { speechSynthesis.cancel(); } catch { /* absent */ } };
export async function speak(lang: Lang, text: string, rate = 1) {
  hush(); const me = turn, a = await clip(lang, text);
  if (me !== turn) return;
  if (a) return playB64(a, rate);
  try { const u = new SpeechSynthesisUtterance(text); u.lang = lang === 'es' ? 'es-ES' : 'en-GB'; u.rate = rate; speechSynthesis.speak(u); } catch { /* pas de voix */ }
}

// ── Micro : un toucher pour parler, un toucher pour finir ──
export function useMic(onDone: (b64: string, mime: string) => void, onError: (t: string) => void) {
  const [on, setOn] = useState(false), [sec, setSec] = useState(0);
  const r = useRef<{ rec?: MediaRecorder; stream?: MediaStream; timer?: number; tick?: number; drop?: boolean; opening?: boolean }>({});
  const cb = useRef(onDone); cb.current = onDone;
  const free = () => { clearTimeout(r.current.timer); clearInterval(r.current.tick); r.current.stream?.getTracks().forEach(t => t.stop()); r.current = {}; };
  const stop = (drop = false) => { r.current.drop = drop; if (r.current.rec?.state === 'recording') r.current.rec.stop(); };
  const start = async () => {
    if (r.current.opening) return;
    hush();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onError('Micro indisponible ici. Tu peux écrire à la place.'); return; }
    const cur: typeof r.current = { opening: true }; r.current = cur;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (cur.drop) { stream.getTracks().forEach(t => t.stop()); r.current = {}; return; }   // page quittée pendant la demande d'accès
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => MediaRecorder.isTypeSupported(m)) ?? '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), parts: Blob[] = [];
      Object.assign(cur, { stream, rec, opening: false });
      rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => {
        const drop = cur.drop, type = (rec.mimeType || mime || 'audio/mp4').split(';')[0]!; free(); setOn(false);
        const blob = new Blob(parts, { type }); if (drop) return;
        if (blob.size < 1200) { onError('Je n\'ai rien entendu. Parle après avoir touché le micro.'); return; }
        const fr = new FileReader(); fr.onload = () => cb.current(String(fr.result).replace(/^data:[^,]+,/, ''), type); fr.readAsDataURL(blob);
      };
      rec.start(); setOn(true); setSec(0); cur.tick = window.setInterval(() => setSec(x => x + 1), 1000); cur.timer = window.setTimeout(() => stop(), 40_000);
    } catch { free(); setOn(false); onError('Je n\'ai pas accès au micro. Autorise-le dans les réglages de l\'iPhone, ou écris.'); }
  };
  useEffect(() => () => stop(true), []); 
  return { on, sec, toggle: () => { if (on) stop(); else void start(); } };
}
