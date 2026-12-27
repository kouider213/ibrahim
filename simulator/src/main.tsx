import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './services/numSpace.ts';
import './index.css';
import { forceTheme } from './services/theme.ts';
forceTheme('dark');
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
// 07/12 (Kouider : « rends tout le reste plus pro ») — même passe que FORME : plus aucun emoji couleur dans l'app,
// chaque emoji devient une icône au trait (body : fiches et feuilles en portail). Les jeux de Fennou sont en iframe → intacts.
void import('./forme/emojiPass.ts').then(m => m.startEmojiPass(document.body));
