import { useCallback, useEffect, useState } from 'react';
import { ErreurApi, ErreurLocale } from '../api/client';
import { t } from '../i18n';
import {
  activerAbonnementPush,
  EVENEMENT_PUSH_CHANGE,
  verifierAbonnementPush,
} from '../lib/push-navigateur';
import { Erreur, messageDe } from './Erreur';
import { IconeCloche } from './Icones';

const CLE_REPORT_SESSION = 'attroupe_rappel_push_reporte';

function estReportePourSession(): boolean {
  try {
    return window.sessionStorage.getItem(CLE_REPORT_SESSION) === '1';
  } catch {
    return false;
  }
}

/**
 * Invite discrète affichée tant que l'utilisateur connecté n'a pas activé les notifications
 * sur cet appareil (sauf s'il les a bloquées dans le navigateur ou reportées pour la session).
 */
export function BanniereNotificationsPush() {
  const [visible, setVisible] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const verifier = useCallback(async (): Promise<void> => {
    if (estReportePourSession()) {
      setVisible(false);
      return;
    }
    const res = await verifierAbonnementPush();
    setVisible(res.etat === 'inactive');
  }, []);

  useEffect(() => {
    void verifier();
    const surChangement = (): void => {
      void verifier();
    };
    const surVisibilite = (): void => {
      if (document.visibilityState === 'visible') void verifier();
    };
    window.addEventListener(EVENEMENT_PUSH_CHANGE, surChangement);
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      window.removeEventListener(EVENEMENT_PUSH_CHANGE, surChangement);
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, [verifier]);

  if (!visible) return null;

  const reporter = (): void => {
    try {
      window.sessionStorage.setItem(CLE_REPORT_SESSION, '1');
    } catch {
      // Stockage bloqué : masqué pour le rendu courant.
    }
    setVisible(false);
  };

  const activer = async (): Promise<void> => {
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      const res = await activerAbonnementPush();
      if (res.statut === 'active' || res.statut === 'bloquee') {
        setVisible(false);
      } else {
        setErreur(t('push.permission_refusee'));
      }
    } catch (err: unknown) {
      setErreur(err instanceof ErreurApi || err instanceof ErreurLocale ? messageDe(err) : t('push.erreur_abonnement'));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <aside className="banniere-push" aria-label={t('push.banniere_titre')}>
      <div className="banniere-push-contenu">
        <span className="banniere-push-icone" aria-hidden="true">
          <IconeCloche className="icone-mini" />
        </span>
        <div className="banniere-push-texte">
          <strong>{t('push.banniere_titre')}</strong>
          <p className="discret">{t('push.banniere_texte')}</p>
          <Erreur message={erreur} />
        </div>
      </div>
      <div className="banniere-push-actions">
        <button type="button" className="bouton-compact" disabled={enCours} onClick={reporter}>
          {t('push.banniere_plus_tard')}
        </button>
        <button type="button" className="bouton-primaire bouton-compact" disabled={enCours} onClick={() => void activer()}>
          {enCours ? t('commun.chargement') : t('push.banniere_activer')}
        </button>
      </div>
    </aside>
  );
}
