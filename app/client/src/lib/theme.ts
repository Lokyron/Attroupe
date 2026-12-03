export type PreferenceTheme = 'clair' | 'sombre' | 'auto';

const CLE_STOCKAGE = 'attroupe_theme';
const COULEUR_CLAIRE = '#c84b31';
const COULEUR_SOMBRE = '#1b1613';

/** Lit la préférence enregistrée localement (`clair` par défaut). */
export function lirePreferenceTheme(): PreferenceTheme {
  try {
    const brut = window.localStorage.getItem(CLE_STOCKAGE);
    if (brut === 'clair' || brut === 'sombre' || brut === 'auto') return brut;
  } catch {
    // Stockage indisponible (navigation privée stricte) : repli sur clair.
  }
  return 'clair';
}

export function resoudreThemeEffectif(preference: PreferenceTheme): 'clair' | 'sombre' {
  if (preference === 'sombre') return 'sombre';
  if (preference === 'auto' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
  }
  return 'clair';
}

export function appliquerTheme(preference: PreferenceTheme): 'clair' | 'sombre' {
  const effectif = resoudreThemeEffectif(preference);
  document.documentElement.dataset['theme'] = effectif;
  const couleur = effectif === 'sombre' ? COULEUR_SOMBRE : COULEUR_CLAIRE;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute('content', couleur);
  }
  return effectif;
}

export function enregistrerPreferenceTheme(preference: PreferenceTheme): void {
  try {
    window.localStorage.setItem(CLE_STOCKAGE, preference);
  } catch {
    // Ignoré si le stockage est bloqué.
  }
  appliquerTheme(preference);
}

/** Applique le thème initial (clair par défaut) et suit le système uniquement si l'utilisateur a choisi « auto ». */
export function initialiserTheme(): void {
  appliquerTheme(lirePreferenceTheme());
  if (typeof window.matchMedia !== 'function') return;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', () => {
    if (lirePreferenceTheme() === 'auto') {
      appliquerTheme('auto');
    }
  });
}
