import { useEffect, useState } from 'react';

export type PreferenceInterface = 'classique' | 'moderne';

const CLE_STOCKAGE = 'attroupe_interface';
const EVENEMENT_CHANGEMENT = 'attroupe:interface-change';

/** Lit la préférence d'interface enregistrée localement (`classique` par défaut). */
export function lirePreferenceInterface(): PreferenceInterface {
  try {
    const brut = window.localStorage.getItem(CLE_STOCKAGE);
    if (brut === 'classique' || brut === 'moderne') return brut;
  } catch {
    // Stockage indisponible (navigation privée stricte) : repli sur classique.
  }
  return 'classique';
}

export function appliquerInterface(preference: PreferenceInterface): PreferenceInterface {
  document.documentElement.dataset['interface'] = preference;
  return preference;
}

export function enregistrerPreferenceInterface(preference: PreferenceInterface): void {
  try {
    window.localStorage.setItem(CLE_STOCKAGE, preference);
  } catch {
    // Ignoré si le stockage est bloqué.
  }
  appliquerInterface(preference);
  window.dispatchEvent(new CustomEvent(EVENEMENT_CHANGEMENT, { detail: preference }));
}

export function initialiserInterface(): void {
  appliquerInterface(lirePreferenceInterface());
}

/** Hook réactif pour adapter le rendu JSX lorsque l'utilisateur bascule d'interface. */
export function usePreferenceInterface(): PreferenceInterface {
  const [preference, setPreference] = useState<PreferenceInterface>(() => lirePreferenceInterface());

  useEffect(() => {
    const surChangement = () => setPreference(lirePreferenceInterface());
    window.addEventListener(EVENEMENT_CHANGEMENT, surChangement);
    window.addEventListener('storage', surChangement);
    return () => {
      window.removeEventListener(EVENEMENT_CHANGEMENT, surChangement);
      window.removeEventListener('storage', surChangement);
    };
  }, []);

  return preference;
}
