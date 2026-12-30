import { createPortal } from 'react-dom';
import { useEffect, useRef } from 'react';

// MON MONDE (30/12) : le jeu éducatif du petit, page à part (monde/index.html, installable seule), ouverte ici en plein écran.
export default function MondeScreen({ onExit }: { onExit: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const base = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL) ?? '/ibrahim/';
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && (e.data as { type?: string })?.type === 'monde:exit') onExit(); };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onExit]);
  return createPortal(
    <iframe ref={frame} src={`${base}monde/`} title="Mon monde" allow="microphone; autoplay; fullscreen; screen-wake-lock"
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', border: 0, zIndex: 9999, background: '#2f9bff' }} />,
    document.body,
  );
}
