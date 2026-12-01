import { useEffect, useState } from 'react';
import { t } from '../i18n';
import {
  abonnerEvenementInstallation,
  CLE_BANNIERE_INSTALLATION,
  declencherInstallation,
  detecterPlateforme,
  doitAfficherBanniereInstallation,
  obtenirEvenementInstallation,
  reinitialiserEvenementInstallation,
  type EvenementInstallation,
} from '../lib/banniere-installation';

/** Superposition fermable expliquant ou déclenchant l'installation de l'application sur iOS et Android. */
export function BanniereInstallation() {
  const [visible, setVisible] = useState<boolean>(() => doitAfficherBanniereInstallation());
  const [plateforme] = useState(() => detecterPlateforme());
  const [evenementInstallation, setEvenementInstallation] = useState<EvenementInstallation | null>(
    () => obtenirEvenementInstallation(),
  );
  const [enCoursInstallation, setEnCoursInstallation] = useState<boolean>(false);

  useEffect(() => {
    const desabonner = abonnerEvenementInstallation(setEvenementInstallation);
    const surAppInstallee = (): void => {
      setVisible(false);
    };
    window.addEventListener('appinstalled', surAppInstallee);
    return () => {
      desabonner();
      window.removeEventListener('appinstalled', surAppInstallee);
    };
  }, []);

  if (!visible) return null;

  const fermer = (): void => {
    try {
      localStorage.setItem(CLE_BANNIERE_INSTALLATION, '1');
    } catch {
      // Navigation privée ou stockage bloqué : on ferme au moins pour la session en cours.
    }
    setVisible(false);
  };

  const installer = async (): Promise<void> => {
    if (!evenementInstallation || enCoursInstallation) return;
    setEnCoursInstallation(true);
    try {
      const choix = await declencherInstallation(evenementInstallation);
      reinitialiserEvenementInstallation();
      if (choix === 'accepted') {
        setVisible(false);
      }
    } catch {
      reinitialiserEvenementInstallation();
    } finally {
      setEnCoursInstallation(false);
    }
  };

  const installationDirecte = evenementInstallation !== null;
  const afficherIos = plateforme === 'ios' || plateforme === 'autre';
  const afficherAndroidManuel =
    plateforme === 'autre' || (plateforme === 'android' && !installationDirecte);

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
      <p className="banniere-installation-intro">
        {installationDirecte ? t('installation.intro_direct') : t('installation.intro')}
      </p>
      {installationDirecte && (
        <button
          type="button"
          className="bouton-primaire banniere-installation-bouton"
          disabled={enCoursInstallation}
          onClick={() => void installer()}
        >
          {t('installation.bouton_installer')}
        </button>
      )}
      {(afficherIos || afficherAndroidManuel) && (
        <ul className="banniere-installation-liste">
          {afficherIos && <li>{t('installation.ios')}</li>}
          {afficherAndroidManuel && <li>{t('installation.android')}</li>}
        </ul>
      )}
    </aside>
  );
}
