import { useState } from 'react';
import { t } from '../i18n';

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

/** Superposition fermable expliquant comment installer l'application sur iOS et Android. */
export function BanniereInstallation() {
  const [visible, setVisible] = useState<boolean>(() => doitAfficherBanniereInstallation());

  if (!visible) return null;

  const fermer = (): void => {
    try {
      localStorage.setItem(CLE_BANNIERE_INSTALLATION, '1');
    } catch {
      // Navigation privée ou stockage bloqué : on ferme au moins pour la session en cours.
    }
    setVisible(false);
  };

  return (
    <aside className="banniere-installation" aria-label={t('installation.titre')}>
      <div className="banniere-installation-entete">
        <div className="banniere-installation-marque">
          <img src="/icons/logo.png" alt={''} className="banniere-installation-logo" aria-hidden="true" />
          <p className="banniere-installation-titre">{t('installation.titre')}</p>
        </div>
        <button
          type="button"
          className="banniere-installation-fermer"
          aria-label={t('installation.fermer')}
          onClick={fermer}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>
      <p className="banniere-installation-intro">{t('installation.intro')}</p>
      <ul className="banniere-installation-liste">
        <li>{t('installation.ios')}</li>
        <li>{t('installation.android')}</li>
      </ul>
    </aside>
  );
}
