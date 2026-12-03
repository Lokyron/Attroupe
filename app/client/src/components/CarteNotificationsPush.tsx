import { useCallback, useEffect, useState } from 'react';
import { ErreurApi, ErreurLocale } from '../api/client';
import { useSoumission } from '../hooks/useSoumission';
import {
  lireClePush,
  supprimerAbonnementPush,
  testerNotificationPush,
} from '../api/notifications';
import { t } from '../i18n';
import { cleAccord } from '../lib/pluriel';
import {
  activerAbonnementPush,
  EVENEMENT_PUSH_CHANGE,
  verifierAbonnementPush,
  type EtatPush,
} from '../lib/push-navigateur';
import { Erreur, messageDe } from './Erreur';

/** Carte réutilisable pour activer, tester et désactiver les notifications Push Web sur l'appareil courant. */
export function CarteNotificationsPush() {
  const [etat, setEtat] = useState<EtatPush>('chargement');
  const [abonnement, setAbonnement] = useState<PushSubscription | null>(null);
  const [nbAppareils, setNbAppareils] = useState<number | null>(null);
  const activation = useSoumission();
  const desactivation = useSoumission();
  const test = useSoumission();
  const enCours = activation.enCours || desactivation.enCours || test.enCours;
  const [info, setInfo] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const verifierEtat = useCallback(async (): Promise<void> => {
    const res = await verifierAbonnementPush({ lireCompteur: true });
    setEtat(res.etat);
    setAbonnement(res.abonnement);
    if (res.nbAppareils !== null) setNbAppareils(res.nbAppareils);
  }, []);

  // Le compteur est secondaire : son échec est journalisé mais ne remet pas en cause l'action qui vient de réussir.
  const rafraichirNbAppareils = async (): Promise<void> => {
    try {
      const cle = await lireClePush();
      setNbAppareils(cle.nb_appareils);
    } catch (err: unknown) {
      console.error('Push : nombre d\'appareils illisible', err);
    }
  };

  useEffect(() => {
    void verifierEtat();
    const surChangement = (): void => {
      void verifierEtat();
    };
    window.addEventListener(EVENEMENT_PUSH_CHANGE, surChangement);
    return () => window.removeEventListener(EVENEMENT_PUSH_CHANGE, surChangement);
  }, [verifierEtat]);

  const activer = (): void => {
    setErreur(null);
    setInfo(null);
    activation
      .lancer(async () => {
        const res = await activerAbonnementPush();
        if (res.statut !== 'active') {
          setEtat(res.statut === 'bloquee' ? 'bloquee' : 'inactive');
          setErreur(t('push.permission_refusee'));
          return;
        }
        setAbonnement(res.abonnement);
        setEtat('active');
        setInfo(t('push.activee'));
        await rafraichirNbAppareils();
      })
      .catch((err: unknown) => {
        console.error('Push : activation impossible', err);
        setErreur(err instanceof ErreurApi || err instanceof ErreurLocale ? messageDe(err) : t('push.erreur_abonnement'));
      });
  };

  const tester = (): void => {
    setErreur(null);
    setInfo(null);
    test
      .lancer(async () => {
        const res = await testerNotificationPush();
        if (res.appareils > 0) {
          setInfo(t(cleAccord('push.test_demande', res.appareils), { n: String(res.appareils) }));
        } else {
          setErreur(t('push.test_aucun_appareil'));
        }
      })
      .catch((err: unknown) => {
        console.error('Push : notification de test impossible', err);
        setErreur(messageDe(err));
      });
  };

  // Le serveur d'abord : s'il échoue, rien n'a bougé et l'interface reste « Activées », ce qui est vrai. Dans l'ordre
  // inverse, l'abonnement du navigateur serait déjà perdu alors que l'interface annoncerait encore des notifications.
  const desactiver = (): void => {
    setErreur(null);
    setInfo(null);
    desactivation
      .lancer(async () => {
        await supprimerAbonnementPush(abonnement?.endpoint);
        // Le serveur n'enverra plus rien : l'état devient « inactif » même si le navigateur refuse de se désabonner.
        setAbonnement(null);
        setEtat('inactive');
        setInfo(t('push.desactivee'));
        if (abonnement !== null) {
          try {
            await abonnement.unsubscribe();
          } catch (err: unknown) {
            console.error('Push : désabonnement du navigateur impossible', err);
          }
        }
        await rafraichirNbAppareils();
      })
      .catch((err: unknown) => {
        console.error('Push : désactivation impossible', err);
        setErreur(messageDe(err));
      });
  };

  const libelleEtat = (() => {
    switch (etat) {
      case 'chargement':
        return t('commun.chargement');
      case 'active':
        return t('push.etat_active');
      case 'bloquee':
        return t('push.etat_bloquee');
      case 'https_requis':
        return t('push.etat_https_requis');
      case 'non_supporte':
        return t('push.etat_non_supporte');
      default:
        return t('push.etat_inactive');
    }
  })();

  const classePilule =
    etat === 'active'
      ? 'pilule pilule-positif'
      : etat === 'bloquee' || etat === 'https_requis'
        ? 'pilule pilule-negatif'
        : 'pilule';

  return (
    <div className="carte carte-push">
      <div className="carte-entete">
        <h3>{t('push.titre')}</h3>
        <span className={classePilule}>{libelleEtat}</span>
      </div>
      <p className="texte-doux">{t('push.description')}</p>
      {nbAppareils !== null && nbAppareils > 0 && (
        <p className="texte-doux">
          {t(nbAppareils <= 1 ? 'push.appareils_singulier' : 'push.appareils_pluriel', {
            n: String(nbAppareils),
          })}
        </p>
      )}
      <Erreur message={erreur} />
      {info !== null && (
        <p role="status" className="message-succes">
          {info}
        </p>
      )}
      <div className="barre-compacte">
        {etat === 'inactive' && (
          <button type="button" className="bouton bouton-primaire" disabled={enCours} onClick={activer}>
            {t('push.activer')}
          </button>
        )}
        {etat === 'active' && (
          <>
            <button type="button" className="bouton bouton-primaire" disabled={enCours} onClick={tester}>
              {t('push.tester')}
            </button>
            <button
              type="button"
              className="bouton bouton-danger-discret"
              disabled={enCours}
              onClick={desactiver}
            >
              {t('push.desactiver')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
