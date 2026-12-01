export const CLE_BANNIERE_INSTALLATION = 'attroupe:banniere-installation-fermee';

export type PlateformeInstallation = 'ios' | 'android' | 'autre';

export interface EvenementInstallation {
  readonly prompt: () => Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }>;
}

export interface ContexteInstallation {
  readonly matchMedia?: (requete: string) => { readonly matches: boolean };
  readonly navigatorStandalone?: boolean;
  readonly stockage?: Pick<Storage, 'getItem' | 'setItem'>;
  readonly userAgent?: string;
  readonly platform?: string;
  readonly maxTouchPoints?: number;
}

function estEvenementInstallation(evenement: Event): evenement is Event & EvenementInstallation {
  return (
    'prompt' in evenement &&
    typeof evenement.prompt === 'function' &&
    'userChoice' in evenement
  );
}

let evenementCapture: EvenementInstallation | null = null;
const abonnees = new Set<(evenement: EvenementInstallation | null) => void>();

function notifierAbonnees(): void {
  for (const ecouteur of abonnees) {
    ecouteur(evenementCapture);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (evenement) => {
    if (!estEvenementInstallation(evenement)) return;
    evenement.preventDefault();
    evenementCapture = evenement;
    notifierAbonnees();
  });

  window.addEventListener('appinstalled', () => {
    evenementCapture = null;
    notifierAbonnees();
  });
}

/** Retourne l'événement d'installation natif capturé s'il est disponible. */
export function obtenirEvenementInstallation(): EvenementInstallation | null {
  return evenementCapture;
}

/** Réinitialise l'événement capturé après utilisation ou annulation. */
export function reinitialiserEvenementInstallation(): void {
  if (evenementCapture === null) return;
  evenementCapture = null;
  notifierAbonnees();
}

/** Abonne un composant aux changements de disponibilité du prompt d'installation natif. */
export function abonnerEvenementInstallation(
  ecouteur: (evenement: EvenementInstallation | null) => void,
): () => void {
  abonnees.add(ecouteur);
  return () => {
    abonnees.delete(ecouteur);
  };
}

/** Détecte la plateforme mobile (iOS, Android ou autre) à partir des indices du navigateur. */
export function detecterPlateforme(contexte?: ContexteInstallation): PlateformeInstallation {
  const userAgent =
    contexte?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const platform =
    contexte?.platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '');
  const maxTouchPoints =
    contexte?.maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0);

  if (/android/i.test(userAgent)) {
    return 'android';
  }
  if (
    /iPad|iPhone|iPod/i.test(userAgent) ||
    ((platform === 'MacIntel' || /Macintosh/i.test(userAgent)) && maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  return 'autre';
}

/** Déclenche la fenêtre d'installation native et retourne le choix de l'utilisateur. */
export async function declencherInstallation(
  evenement: EvenementInstallation,
): Promise<'accepted' | 'dismissed'> {
  await evenement.prompt();
  const choix = await evenement.userChoice;
  return choix.outcome;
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
