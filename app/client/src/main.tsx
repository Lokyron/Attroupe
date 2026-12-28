import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initialiserTheme } from './lib/theme';
import './styles.css';
import './styles/mobile.css';
import './styles/desktop.css';
import './styles/new-interface.css';

initialiserTheme();

const racine = document.getElementById('racine');
if (racine === null) throw new Error("Élément #racine introuvable dans index.html.");

createRoot(racine).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js');
  });
}
