import { useEffect, useState } from 'react';

export type ModeInterface = 'telephone' | 'pc';

function lireModeDepuisCss(): ModeInterface {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') {
    return 'telephone';
  }
  const valeur = getComputedStyle(document.documentElement).getPropertyValue('--interface-mode').trim();
  return valeur === 'pc' ? 'pc' : 'telephone';
}

/**
 * Retourne le mode d'interface actif (`'telephone'` ou `'pc'`), lu depuis le jeton CSS `--interface-mode`
 * afin de ne jamais dupliquer le seuil d'affichage entre CSS et JavaScript.
 */
export function useModeInterface(): ModeInterface {
  const [mode, setMode] = useState<ModeInterface>(() => lireModeDepuisCss());

  useEffect(() => {
    const actualiser = (): void => {
      const suivant = lireModeDepuisCss();
      setMode((courant) => (courant === suivant ? courant : suivant));
    };
    actualiser();
    window.addEventListener('resize', actualiser, { passive: true });
    return () => window.removeEventListener('resize', actualiser);
  }, []);

  return mode;
}
