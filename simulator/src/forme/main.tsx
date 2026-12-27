import '../services/numSpace.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { applyTheme } from '../services/theme.ts';
applyTheme();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
void import('./emojiPass.ts').then(m => m.startEmojiPass(document.body));   // body : les fiches et feuilles s'ouvrent en portail hors de #root

// 13/11 : FORME s'ouvre aussi sans réseau (sous-sol de la salle) — même service worker que l'app Dzaryx
if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/ibrahim/sw.js', { scope: '/ibrahim/' }).catch(() => {}); });
