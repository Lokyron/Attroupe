export const CLE_BANNIERE_INSTALLATION = 'attroupe:banniere-installation-fermee';

export interface ContexteInstallation {
  readonly matchMedia?: (requete: string) => { readonly matches: boolean };
  readonly navigatorStandalone?: boolean;
  readonly stockage?: Pick<Storage, 'getItem' | 'setItem'>;
}

/** Indique si l'application tourne déjà en mode installé (PWA sur l'écran d'accueil). */
export function estApplicationInstallee(contexte?: ContexteInstallation): boolean {
  const matchMediaFn =
    contexte?.matchMedia ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? (q: string) => window.matchMedia(q)
      : undefined);
  if (matchMediaFn !== undefined && matchMediaFn('(display-mode: standalone)').matches) {
    return true;
  }
  const standalone =
    contexte?.navigatorStandalone ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { standalone?: boolean }).standalone
      : undefined);
  return standalone === true;
}

/** Détermine si la bannière d'installation doit être affichée au chargement. */
export function doitAfficherBanniereInstallation(contexte?: ContexteInstallation): boolean {
  if (estApplicationInstallee(contexte)) return false;
  try {
    const stockage = contexte?.stockage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return stockage?.getItem(CLE_BANNIERE_INSTALLATION) !== '1';
  } catch {
    return true;
  }
}
