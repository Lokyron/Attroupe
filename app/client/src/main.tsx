import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initialiserInterface } from './lib/interface-apercu';
import { initialiserTheme } from './lib/theme';
import './styles.css';
import './styles/mobile.css';
import './styles/desktop.css';
import './styles/revolut-n26.css';

initialiserTheme();
initialiserInterface();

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
