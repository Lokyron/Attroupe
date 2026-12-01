import { useState } from 'react';
import { t } from '../i18n';
import { CLE_BANNIERE_INSTALLATION, doitAfficherBanniereInstallation } from '../lib/banniere-installation';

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
