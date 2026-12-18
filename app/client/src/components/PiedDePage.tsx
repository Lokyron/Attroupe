import type { InfoVersion } from '../api/version';
import { t } from '../i18n';

interface PropsPiedDePage {
  connecte?: boolean;
  infoVersion?: InfoVersion | null;
}

/** Pied de page partagé entre les écrans publics (landing, connexion, légal) et l'application connectée. */
export function PiedDePage({ connecte = false, infoVersion = null }: PropsPiedDePage) {
  return (
    <footer className="pied">
      <div className="pied-gauche">
        {connecte && infoVersion !== null ? (
          <span>
            {t('exploitation.pied', {
              tag: infoVersion.tag,
              migration: infoVersion.migration ?? t('exploitation.aucune_migration'),
            })}
          </span>
        ) : (
          <span>{t('pied.resume')}</span>
        )}
        {connecte && <a href="#/exploitation">{t('exploitation.lien')}</a>}
      </div>

      <div className="pied-liens">
        <a href="#/documentation">{t('doc.lien')}</a>
        <a href="#/mentions-legales">{t('legal.mentions_lien')}</a>
        <a href="#/confidentialite">{t('legal.confidentialite_lien')}</a>
        <a href="https://github.com/Lokyron/Attroupe" target="_blank" rel="noreferrer">
          {t('exploitation.sources')}
        </a>
        <span className="pied-propulse">{t('pied.propulse')}</span>
      </div>
    </footer>
  );
}
