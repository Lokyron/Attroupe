import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErreurApi, SESSION_EXPIREE } from './api/client';
import { deconnecter, lireMoi, type Moi } from './api/groupes';
import { lireVersion, type InfoVersion } from './api/version';
import {
  IconeCalendrier,
  IconeCloche,
  IconeConnaissances,
  IconeDeconnexion,
  IconeGroupes,
  IconeListe,
  IconeMessage,
  IconePlus,
  IconeQrCode,
  IconeRecu,
  IconeSondage,
  IconeTableauDeBord,
  IconeUtilisateur,
} from './components/Icones';
import { Erreur, messageDe } from './components/Erreur';
import { BanniereInstallation } from './components/BanniereInstallation';
import { BanniereNotificationsPush } from './components/BanniereNotificationsPush';
import { FeuilleCreation } from './components/FeuilleCreation';
import { FournisseurGroupe } from './components/FournisseurGroupe';
import { ScannerQrDialog } from './components/ScannerQrDialog';
import { useModeInterface } from './hooks/useModeInterface';
import { t } from './i18n';
import {
  codeQrALArrivee,
  effacerCodeQrEnAttente,
  effacerInvitationEnAttente,
  jetonALArrivee,
  lireCodeQrEnAttente,
  lireInvitationEnAttente,
} from './invitationEnAttente';
import { pageDuLien } from './lien';
import { Compte } from './pages/Compte';
import { Connaissances } from './pages/Connaissances';
import { Connexion } from './pages/Connexion';
import { Landing } from './pages/Landing';
import { MentionsLegales } from './pages/MentionsLegales';
import { Agenda } from './pages/Agenda';
import { Albums } from './pages/Albums';
import { Depenses } from './pages/Depenses';
import { Evenement, NouvelEvenement } from './pages/Evenement';
import { EvenementPersonnel } from './pages/EvenementPersonnel';
import { Exploitation } from './pages/Exploitation';
import { Fil } from './pages/Fil';
import { Fils } from './pages/Fils';
import { Groupe } from './pages/Groupe';
import { InvitationLien } from './pages/InvitationLien';
import { Reinitialisation } from './pages/Reinitialisation';
import { VerificationEmail } from './pages/VerificationEmail';
import { Liste } from './pages/Liste';
import { Listes } from './pages/Listes';
import { Invitations } from './pages/Invitations';
import { Notifications } from './pages/Notifications';
import { NouveauGroupe } from './pages/NouveauGroupe';
import { Sondage } from './pages/Sondage';
import { Sondages } from './pages/Sondages';
import { TableauDeBord } from './pages/TableauDeBord';
import { COULEURS_GROUPES } from './pages/tableau/selecteurs';
import { aFormeDIdentifiant, decoderSegment, estFragmentDeRoute, separerFragment } from './lib/fragment-route';
import { initialesDe } from './lib/initiales';

type Route =
  | { type: 'accueil' }
  | { type: 'groupes' }
  | { type: 'nouveau' }
  | { type: 'invitations' }
  | { type: 'notifications' }
  | { type: 'connaissances' }
  | { type: 'compte' }
  | { type: 'agenda-perso'; creneauId: string }
  | { type: 'exploitation' }
  | { type: 'connexion' }
  | { type: 'inscription' }
  | { type: 'mentions-legales' }
  | { type: 'confidentialite' }
  | { type: 'groupe'; id: string }
  | { type: 'agenda'; id: string }
  | { type: 'listes'; id: string }
  | { type: 'liste'; id: string; listeId: string }
  | { type: 'sondages'; id: string }
  | { type: 'sondage'; id: string; sondageId: string }
  | { type: 'depenses'; id: string }
  | { type: 'fils'; id: string }
  | { type: 'fil'; id: string; filId: string }
  | { type: 'albums'; id: string; albumId?: string }
  | { type: 'evenement'; id: string; evenementId: string }
  | { type: 'evenement-nouveau'; id: string }
  | { type: 'introuvable' };

type Etat = { type: 'chargement' } | { type: 'anonyme' } | { type: 'connecte'; moi: Moi } | { type: 'erreur'; message: string };

function lireRoute(): Route {
  const hash = window.location.hash;
  if (hash === '' || hash === '#' || hash === '#/') return { type: 'accueil' };
  // État de consultation dans l'URL : chaîne de requête après le chemin (`#/groupe/g1/agenda?vue=semaine&date=2027-03-12`),
  // lue par la page elle-même ; seul le chemin est routé ici. Un album ouvert est un SEGMENT (`…/albums/:albumId`).
  const [premier, second, troisieme, quatrieme] = separerFragment(hash).segments;
  if (premier === undefined || premier === '') return { type: 'accueil' };
  if (premier === 'groupes') return { type: 'groupes' };
  if (premier === 'nouveau') return { type: 'nouveau' };
  if (premier === 'invitations') return { type: 'invitations' };
  if (premier === 'notifications') return { type: 'notifications' };
  if (premier === 'connaissances') return { type: 'connaissances' };
  if (premier === 'compte') return { type: 'compte' };
  if (premier === 'agenda' && second !== undefined && second !== '') {
    const creneauId = decoderSegment(second);
    // Un segment qui n'a pas la forme d'un identifiant (`#/agenda/sources`) n'est pas un créneau : « introuvable » plutôt qu'une erreur générique.
    return creneauId === null || !aFormeDIdentifiant(creneauId) ? { type: 'introuvable' } : { type: 'agenda-perso', creneauId };
  }
  if (premier === 'exploitation') return { type: 'exploitation' };
  if (premier === 'connexion') return { type: 'connexion' };
  if (premier === 'inscription') return { type: 'inscription' };
  if (premier === 'mentions-legales') return { type: 'mentions-legales' };
  if (premier === 'confidentialite') return { type: 'confidentialite' };
  if (premier === 'groupe' && second !== undefined && second !== '') {
    // Un `%` mal formé dans un segment n'est pas une route : `decoderSegment` rend `null` au lieu de lever.
    const id = decoderSegment(second);
    if (id === null) return { type: 'introuvable' };
    if (troisieme === undefined || troisieme === '') return { type: 'groupe', id };
    if (troisieme === 'agenda') return { type: 'agenda', id };
    if (troisieme === 'listes') return { type: 'listes', id };
    if (troisieme === 'sondages') return { type: 'sondages', id };
    if (troisieme === 'depenses') return { type: 'depenses', id };
    if (troisieme === 'fils') return { type: 'fils', id };
    if (troisieme === 'evenement-nouveau') return { type: 'evenement-nouveau', id };
    const sousId = quatrieme !== undefined && quatrieme !== '' ? decoderSegment(quatrieme) : undefined;
    if (sousId === null) return { type: 'introuvable' };
    if (troisieme === 'albums') return sousId !== undefined ? { type: 'albums', id, albumId: sousId } : { type: 'albums', id };
    if (sousId === undefined) return { type: 'introuvable' };
    if (troisieme === 'liste') return { type: 'liste', id, listeId: sousId };
    if (troisieme === 'sondage') return { type: 'sondage', id, sondageId: sousId };
    if (troisieme === 'fil') return { type: 'fil', id, filId: sousId };
    if (troisieme === 'evenement') return { type: 'evenement', id, evenementId: sousId };
    return { type: 'introuvable' };
  }
  return { type: 'introuvable' };
}

function titreDeRoute(route: Route): string {
  switch (route.type) {
    case 'accueil':
      return t('nav.tableau_de_bord');
    case 'groupes':
      return t('nav.mes_groupes');
    case 'nouveau':
      return t('nav.nouveau_groupe');
    case 'invitations':
      return t('nav.invitations');
    case 'notifications':
      return t('nav.notifications');
    case 'connaissances':
      return t('connaissances.titre');
    case 'compte':
      return t('nav.compte');
    case 'agenda-perso':
      return t('agenda_perso.page_titre');
    case 'exploitation':
      return t('exploitation.lien');
    case 'connexion':
      return t('connexion.titre_connexion');
    case 'inscription':
      return t('connexion.titre_inscription');
    case 'mentions-legales':
      return t('legal.mentions_titre');
    case 'confidentialite':
      return t('legal.confidentialite_titre');
    case 'groupe':
      return t('nav.groupe');
    case 'agenda':
      return t('agenda.titre');
    case 'listes':
    case 'liste':
      return t('listes.titre');
    case 'sondages':
    case 'sondage':
      return t('sondages.titre');
    case 'depenses':
      return t('depenses.titre');
    case 'fils':
    case 'fil':
      return t('fils.titre');
    case 'albums':
      return t('photos.titre');
    case 'evenement':
    case 'evenement-nouveau':
      return t('agenda.titre');
    case 'introuvable':
      return t('introuvable.titre');
  }
}

function aller(hash: string): void {
  window.location.hash = hash;
}

export function App() {
  const [etat, setEtat] = useState<Etat>({ type: 'chargement' });
  const [route, setRoute] = useState<Route>(lireRoute);
  const modeInterface = useModeInterface();
  const [feuilleOuverte, setFeuilleOuverte] = useState(false);
  const boutonCreer = useRef<HTMLButtonElement>(null);
  const boutonCreerLateral = useRef<HTMLButtonElement>(null);
  // Déclencheur qui a ouvert la feuille : le focus lui revient (et l'autre sert de repli si un redimensionnement le masque).
  const [origineFeuille, setOrigineFeuille] = useState<'bandeau' | 'laterale'>('bandeau');
  const boutonsOuvrants = useMemo(
    () => (origineFeuille === 'laterale' ? [boutonCreerLateral, boutonCreer] : [boutonCreer, boutonCreerLateral]),
    [origineFeuille],
  );
  const ouvrirFeuille = (origine: 'bandeau' | 'laterale'): void => {
    setOrigineFeuille(origine);
    setFeuilleOuverte(true);
  };
  const [infoVersion, setInfoVersion] = useState<InfoVersion | null>(null);
  // Les pages à jeton se reconnaissent au CHEMIN, pas au fragment : le routeur, lui, route sur le hash.
  const lien = pageDuLien(window.location.pathname);
  // Invitation par lien. Le jeton est lu une fois à l'arrivée et gardé pour l'onglet : un clic de menu change le
  // fragment, donc l'efface de l'URL, et la page ne doit pas perdre l'invitation pour autant.
  const [jetonInvitation, setJetonInvitation] = useState<string | null>(() =>
    lien === 'invitation' ? jetonALArrivee(window.location.hash) : lireInvitationEnAttente(),
  );
  const [codeQrInvitation, setCodeQrInvitation] = useState<string | null>(() =>
    lien === 'invitation' ? codeQrALArrivee(window.location.hash) : lireCodeQrEnAttente(),
  );
  // L'écran d'invitation est ouvert tant qu'on n'a pas navigué ailleurs ou qu'on ne l'a pas fermé.
  const [invitationOuverte, setInvitationOuverte] = useState(lien === 'invitation');
  const [scannerOuvert, setScannerOuvert] = useState(false);
  const [avis, setAvis] = useState<string | null>(null);

  // Le jeton est désormais gardé : il quitte la barre d'adresse, donc l'historique du navigateur. Sans cela, après une
  // déconnexion ou une acceptation, un rechargement ou « Précédent » sur un poste partagé le remettrait en stockage.
  // Dans un effet (idempotent) et non dans l'initialiseur d'état, que StrictMode appelle deux fois.
  useEffect(() => {
    if (pageDuLien(window.location.pathname) === 'invitation' && window.location.hash !== '') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  // La pastille de « Notifs » vient du serveur (`moi.notifications_a_voir`) : on relit `moi`, sans toucher à l'écran en cas d'échec.
  const rafraichirNotifications = useCallback((): void => {
    lireMoi()
      .then((moi) => setEtat((actuel): Etat => (actuel.type === 'connecte' ? { type: 'connecte', moi } : actuel)))
      .catch((erreur: unknown) => {
        if (erreur instanceof ErreurApi && erreur.statut === 401) setEtat({ type: 'anonyme' });
        else console.error(erreur);
      });
  }, []);

  const recharger = useCallback((): void => {
    // Depuis l'écran d'erreur, « Réessayer » repasse par le chargement ; ailleurs on ne démonte rien.
    setEtat((actuel): Etat => (actuel.type === 'erreur' ? { type: 'chargement' } : actuel));
    lireMoi()
      .then((moi) => {
        setEtat({ type: 'connecte', moi });
      })
      .catch((erreur: unknown) => {
        if (erreur instanceof ErreurApi && erreur.statut === 401) setEtat({ type: 'anonyme' });
        else {
          // Coupure réseau, 500, 502 pendant un redéploiement… : on ne reste pas sur « Chargement… ».
          console.error(erreur);
          // Mais `recharger` sert aussi APRÈS la connexion (photo de profil changée, groupe créé
          // ou quitté, invitation acceptée) : y basculer sur l'écran d'erreur démonterait tout
          // l'arbre connecté, et avec lui les formulaires en cours et l'adresse de flux iCal, qui
          // n'est affichée qu'une fois. Un utilisateur déjà connecté garde donc son écran.
          setEtat((actuel): Etat =>
            actuel.type === 'connecte'
              ? actuel
              : { type: 'erreur', message: navigator.onLine ? messageDe(erreur) : t('app.hors_ligne') },
          );
        }
      });
  }, []);

  useEffect(recharger, [recharger]);

  // Session expirée pendant l'usage : `api/client.ts` émet l'événement sur n'importe quel 401, et
  // la coque est le seul endroit qui sait quoi en faire. La garde `connecte` est essentielle : un
  // 401 sur `lireMoi` au démarrage, ou sur une connexion au mauvais mot de passe, est un refus
  // normal que cet écouteur ne doit pas transformer en déconnexion.
  useEffect(() => {
    const surExpiration = (): void =>
      setEtat((actuel): Etat => (actuel.type === 'connecte' ? { type: 'anonyme' } : actuel));
    window.addEventListener(SESSION_EXPIREE, surExpiration);
    return () => window.removeEventListener(SESSION_EXPIREE, surExpiration);
  }, []);

  useEffect(() => {
    document.title = `${titreDeRoute(route)} — ${t('app.nom')}`;
  }, [route]);

  useEffect(() => {
    const surChangement = (): void => {
      // Une ancre de page (lien d'évitement) n'est pas une route : sans ce garde, `#contenu-principal` serait lu
      // comme « accueil » et ferait perdre sa saisie à l'utilisateur au clavier.
      if (!estFragmentDeRoute(window.location.hash)) return;
      setRoute(lireRoute());
      setAvis(null);
      setFeuilleOuverte(false);
      // Toute navigation ferme l'écran d'invitation, y compris après « Reprendre l'invitation » (le chemin est alors
      // déjà `/`). Le jeton reste gardé : la bannière propose de la reprendre.
      setInvitationOuverte(false);
      // Premier clic : le chemin `/invitation` repasse à `/`, pour que la coque retrouve son routage par fragment.
      if (pageDuLien(window.location.pathname) === 'invitation') {
        history.replaceState(null, '', `/${window.location.search}${window.location.hash}`);
      }
      window.scrollTo(0, 0);
      document.getElementById('contenu-principal')?.focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', surChangement);
    return () => window.removeEventListener('hashchange', surChangement);
  }, []);

  useEffect(() => {
    lireVersion().then(setInfoVersion).catch((erreur: unknown) => console.error(erreur));
  }, []);

  useEffect(() => {
    if (etat.type === 'connecte' && (route.type === 'connexion' || route.type === 'inscription')) {
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`);
      setRoute({ type: 'accueil' });
    }
  }, [etat.type, route.type]);

  const oublierInvitation = useCallback((): void => {
    effacerInvitationEnAttente();
    effacerCodeQrEnAttente();
    setJetonInvitation(null);
    setCodeQrInvitation(null);
  }, []);

  const refuserInvitation = (): void => {
    oublierInvitation();
    setInvitationOuverte(false);
    history.replaceState(null, '', '/#/');
    setRoute(lireRoute());
    setAvis(t('lien.refusee'));
  };

  const accepterInvitation = (groupId?: string): void => {
    oublierInvitation();
    recharger();
    if (groupId !== undefined) {
      setInvitationOuverte(false);
      history.replaceState(null, '', `/#/groupe/${encodeURIComponent(groupId)}`);
      setRoute(lireRoute());
    }
  };

  // Confirmation d'adresse et réinitialisation ne dépendent pas de la session : elles s'affichent seules,
  // sans attendre `lireMoi` et sans la coquille de l'application.
  if (lien === 'verification-email') return <VerificationEmail />;
  if (lien === 'reinitialisation') return <Reinitialisation />;

  if (etat.type === 'chargement') return <p className="accueil">{t('commun.chargement')}</p>;
  if (etat.type === 'erreur') {
    return (
      <div className="accueil">
        <Erreur message={etat.message} onReessayer={recharger} />
      </div>
    );
  }
  if (etat.type === 'anonyme') {
    if (route.type === 'mentions-legales') {
      return <MentionsLegales onglet="mentions" />;
    }
    if (route.type === 'confidentialite') {
      return <MentionsLegales onglet="confidentialite" />;
    }
    const afficherFormulaireConnexion =
      invitationOuverte || route.type === 'connexion' || route.type === 'inscription';
    return (
      <>
        {avis !== null && <p role="status" className="message-avertissement">{avis}</p>}
        {invitationOuverte && (
          <InvitationLien
            jeton={jetonInvitation}
            codeQr={codeQrInvitation}
            connecte={false}
            onAcceptee={accepterInvitation}
            onRefusee={refuserInvitation}
            onAbandon={oublierInvitation}
          />
        )}
        {afficherFormulaireConnexion ? (
          <div key={route.type} className="transition-page">
            <Connexion
              onConnecte={recharger}
              modeInitial={route.type === 'inscription' ? 'inscription' : 'connexion'}
              afficherRetourAccueil={!invitationOuverte}
            />
          </div>
        ) : (
          <div key="landing" className="transition-page">
            <Landing />
          </div>
        )}
        <BanniereInstallation />
      </>
    );
  }

  const { moi } = etat;
  const groupeCourant =
    route.type === 'groupe' ||
    route.type === 'agenda' ||
    route.type === 'listes' ||
    route.type === 'liste' ||
    route.type === 'sondages' ||
    route.type === 'sondage' ||
    route.type === 'depenses' ||
    route.type === 'fils' ||
    route.type === 'fil' ||
    route.type === 'albums' ||
    route.type === 'evenement' ||
    route.type === 'evenement-nouveau'
      ? route.id
      : '';

  // Le serveur compte les non lues et les invitations en attente sans notification (jamais deux fois la même) ; `#/invitations` (lien des e-mails) en dépend aussi.
  const badgeNotifications = moi.notifications_a_voir;
  const enNotifications = route.type === 'notifications' || route.type === 'invitations';

  const groupeActifObj = moi.groupes.find((g) => g.group_id === groupeCourant);
  const initiales = initialesDe(moi.display_name);
  const libelleTousGroupes = t('nav.selecteur_tous', { n: String(moi.groupes.length) });
  const gererDeconnexion = (): void => {
    // Le jeton d'invitation est un secret porteur de droits : effacé du stockage ici, et déjà retiré de l'URL à l'arrivée.
    oublierInvitation();
    setInvitationOuverte(false);
    void deconnecter().then(() => setEtat({ type: 'anonyme' }));
  };

  return (
    <div className="coque-app" data-interface-mode={modeInterface}>
      <a
        href="#contenu-principal"
        className="lien-evitement"
        onClick={(e) => {
          // Pas de changement de fragment : l'historique reste intact et le routeur n'est pas sollicité.
          e.preventDefault();
          document.getElementById('contenu-principal')?.focus();
        }}
      >
        {t('nav.evitement')}
      </a>
      <aside className="barre-laterale" aria-label={t('nav.laterale')}>
        <div className="barre-laterale-haut">
          <div className="barre-laterale-entete">
            <a href="#/" className="marque">
              <span className="marque-logo-boite" aria-hidden="true">
                <img src="/icons/logo.png" alt={''} className="marque-logo" aria-hidden="true" />
              </span>
              <span className="marque-texte-pile">
                <span className="marque-nom">{t('app.nom')}</span>
                <span className="marque-accroche">{t('app.accroche')}</span>
              </span>
            </a>
            <button
              type="button"
              ref={boutonCreerLateral}
              className="bouton-creer-principal"
              aria-haspopup="dialog"
              aria-expanded={feuilleOuverte && origineFeuille === 'laterale'}
              onClick={() => ouvrirFeuille('laterale')}
            >
              <IconePlus className="nav-laterale-icone" />
              <span>{t('nav.creer')}</span>
            </button>
          </div>

          <nav className="nav-laterale" aria-label={t('nav.principale')}>
            <a
              href="#/"
              className={`nav-laterale-lien${route.type === 'accueil' ? ' actif' : ''}`}
              aria-current={route.type === 'accueil' ? 'page' : undefined}
            >
              <span className="nav-laterale-lien-principal">
                <IconeTableauDeBord className="nav-laterale-icone" />
                <span>{t('nav.accueil')}</span>
              </span>
            </a>
            <a
              href="#/notifications"
              className={`nav-laterale-lien${enNotifications ? ' actif' : ''}`}
              aria-current={enNotifications ? 'page' : undefined}
            >
              <span className="nav-laterale-lien-principal">
                <IconeCloche className="nav-laterale-icone" />
                <span>{t('nav.notifications')}</span>
              </span>
              {badgeNotifications > 0 && <span className="badge-alerte nav-laterale-badge">{badgeNotifications}</span>}
            </a>
            <a
              href="#/invitations"
              className={`nav-laterale-lien${route.type === 'invitations' ? ' actif' : ''}`}
              aria-current={route.type === 'invitations' ? 'page' : undefined}
            >
              <span className="nav-laterale-lien-principal">
                <IconeQrCode className="nav-laterale-icone" />
                <span>{t('nav.invitations')}</span>
              </span>
              {moi.invitations_en_attente > 0 && (
                <span className="badge-alerte nav-laterale-badge">{moi.invitations_en_attente}</span>
              )}
            </a>
            <a
              href="#/connaissances"
              className={`nav-laterale-lien${route.type === 'connaissances' ? ' actif' : ''}`}
              aria-current={route.type === 'connaissances' ? 'page' : undefined}
            >
              <span className="nav-laterale-lien-principal">
                <IconeConnaissances className="nav-laterale-icone" />
                <span>{t('nav.connaissances')}</span>
              </span>
            </a>
            <a
              href="#/compte"
              className={`nav-laterale-lien${route.type === 'compte' ? ' actif' : ''}`}
              aria-current={route.type === 'compte' ? 'page' : undefined}
            >
              <span className="nav-laterale-lien-principal">
                <IconeUtilisateur className="nav-laterale-icone" />
                <span>{t('nav.compte')}</span>
              </span>
            </a>
          </nav>

          <div className="bloc-groupe-actif">
            <div className="bloc-groupe-actif-entete">
              <p className="bloc-groupe-actif-titre">{t('nav.mes_groupes')}</p>
              <a
                href="#/nouveau"
                className="bloc-groupe-actif-ajouter"
                aria-label={t('nav.nouveau_groupe')}
                title={t('nav.nouveau_groupe')}
              >
                <IconePlus className="icone-mini" />
              </a>
            </div>
            <nav className="nav-laterale-groupe" aria-label={t('nav.mes_groupes')}>
              {moi.groupes.map((g, index) => {
                const actif = groupeCourant === g.group_id;
                const couleur = COULEURS_GROUPES[index % COULEURS_GROUPES.length] ?? 'indigo';
                const baseGroupe = `#/groupe/${encodeURIComponent(g.group_id)}`;
                const afficherSousNav = modeInterface === 'pc' && actif;
                const sousLiens = [
                  {
                    id: 'apercu',
                    href: baseGroupe,
                    libelle: t('groupe_nav.apercu'),
                    icone: <IconeGroupes className="icone-mini" />,
                    courant: route.type === 'groupe',
                  },
                  {
                    id: 'agenda',
                    href: `${baseGroupe}/agenda`,
                    libelle: t('groupe_nav.agenda'),
                    icone: <IconeCalendrier className="icone-mini" />,
                    courant: route.type === 'agenda' || route.type === 'evenement' || route.type === 'evenement-nouveau',
                  },
                  {
                    id: 'listes',
                    href: `${baseGroupe}/listes`,
                    libelle: t('groupe_nav.listes'),
                    icone: <IconeListe className="icone-mini" />,
                    courant: route.type === 'listes' || route.type === 'liste',
                  },
                  {
                    id: 'sondages',
                    href: `${baseGroupe}/sondages`,
                    libelle: t('groupe_nav.sondages'),
                    icone: <IconeSondage className="icone-mini" />,
                    courant: route.type === 'sondages' || route.type === 'sondage',
                  },
                  {
                    id: 'depenses',
                    href: `${baseGroupe}/depenses`,
                    libelle: t('groupe_nav.depenses'),
                    icone: <IconeRecu className="icone-mini" />,
                    courant: route.type === 'depenses',
                  },
                  {
                    id: 'fils',
                    href: `${baseGroupe}/fils`,
                    libelle: t('groupe_nav.fils'),
                    icone: <IconeMessage className="icone-mini" />,
                    courant: route.type === 'fils' || route.type === 'fil',
                  },
                ];
                return (
                  <div key={g.group_id} className={`nav-laterale-groupe-bloc bordure-${couleur}`}>
                    <a
                      href={baseGroupe}
                      className={`nav-laterale-lien${actif ? ' actif' : ''}`}
                      aria-current={actif && !afficherSousNav ? 'page' : undefined}
                    >
                      <span className="nav-laterale-lien-principal">
                        <span className={`groupe-pastille-nav couleur-${couleur}`} aria-hidden="true" />
                        <span className="nav-groupe-nom">{g.name}</span>
                      </span>
                    </a>
                    {afficherSousNav && (
                      <div className="nav-laterale-sous-groupe">
                        {sousLiens.map((s) => (
                          <a
                            key={s.id}
                            href={s.href}
                            className={`nav-laterale-sous-lien${s.courant ? ' actif' : ''}`}
                            aria-current={s.courant ? 'page' : undefined}
                          >
                            {s.icone}
                            <span>{s.libelle}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {moi.groupes.length === 0 && (
                <a href="#/nouveau" className="nav-laterale-lien">
                  <span className="nav-laterale-lien-principal">
                    <IconePlus className="nav-laterale-icone" />
                    <span>{t('nav.nouveau_groupe')}</span>
                  </span>
                </a>
              )}
            </nav>
          </div>
        </div>

        <div className="barre-laterale-pied">
          <a href="#/compte" className={`barre-laterale-utilisateur${route.type === 'compte' ? ' actif' : ''}`}>
            {moi.avatar_url !== null ? (
              <img src={moi.avatar_url} alt={t('avatar.alt', { nom: moi.display_name })} className="avatar-photo" />
            ) : (
              <span className="avatar-initiales" aria-hidden="true">
                {initiales}
              </span>
            )}
            <span className="barre-laterale-utilisateur-texte">
              <strong className="barre-laterale-utilisateur-nom">{moi.display_name}</strong>
              <span className="barre-laterale-utilisateur-pseudo">{t('nav.pseudo', { pseudo: moi.username })}</span>
            </span>
          </a>
          <button
            type="button"
            className="bouton-deconnexion-laterale"
            aria-label={t('nav.deconnexion')}
            onClick={gererDeconnexion}
          >
            <IconeDeconnexion className="nav-laterale-icone" />
            <span>{t('nav.deconnexion')}</span>
          </button>
        </div>
      </aside>

      <main id="contenu-principal" tabIndex={-1} className="contenu-principal">
        <h1 className="sr-only">{titreDeRoute(route)}</h1>
        <header className="entete">
          <a href="#/" className="marque">
            <span className="marque-logo-boite" aria-hidden="true">
              <img src="/icons/logo.png" alt={''} className="marque-logo" aria-hidden="true" />
            </span>
            <span className="marque-texte">{t('app.nom')}</span>
          </a>
          <select
            className="selecteur-groupe"
            aria-label={t('nav.selecteur')}
            value={groupeCourant}
            onChange={(e) => aller(e.target.value === '' ? '#/' : `#/groupe/${encodeURIComponent(e.target.value)}`)}
          >
            <option value="">{libelleTousGroupes}</option>
            {moi.groupes.map((g) => (
              <option key={g.group_id} value={g.group_id}>
                {g.name}
              </option>
            ))}
          </select>
          <div className="entete-actions-mobile">
            <button
              type="button"
              className="bouton-icone-entete"
              aria-label={t('scanner_qr.ouvrir')}
              onClick={() => setScannerOuvert(true)}
            >
              <IconeQrCode className="icone-bouton" />
            </button>
            <a
              href="#/connaissances"
              className={`bouton-icone-entete${route.type === 'connaissances' ? ' actif' : ''}`}
              aria-label={t('nav.connaissances')}
              aria-current={route.type === 'connaissances' ? 'page' : undefined}
            >
              <IconeConnaissances className="icone-bouton" />
            </a>
          </div>
        </header>
        <BanniereNotificationsPush />

        <div
          key={
            route.type === 'connexion' || route.type === 'inscription'
              ? 'accueil'
              : `${route.type}:${groupeCourant}`
          }
          className="accueil transition-page"
        >
          {avis !== null && <p role="status" className="message-avertissement">{avis}</p>}
          {invitationOuverte && (
            <InvitationLien
              jeton={jetonInvitation}
              codeQr={codeQrInvitation}
              connecte
              onAcceptee={accepterInvitation}
              onRefusee={refuserInvitation}
              onAbandon={oublierInvitation}
            />
          )}
          {!invitationOuverte && (jetonInvitation !== null || codeQrInvitation !== null) && (
            <div className="message-avertissement">
              <p>{t('lien.en_attente')}</p>
              <button type="button" className="bouton-primaire" onClick={() => setInvitationOuverte(true)}>
                {t('lien.reprendre')}
              </button>
            </div>
          )}
          {!invitationOuverte &&
            (route.type === 'accueil' || route.type === 'connexion' || route.type === 'inscription') && (
              <TableauDeBord moi={moi} />
            )}
          {!invitationOuverte && route.type === 'groupes' && (
            <section className="page-groupes-mobile">
              <div className="page-entete-ligne">
                <h2 className="page-titre-visible">{t('nav.mes_groupes')}</h2>
                <a href="#/nouveau" className="bouton bouton-primaire">
                  <IconePlus />
                  <span>{t('nav.nouveau_groupe')}</span>
                </a>
              </div>
              {moi.groupes.length === 0 ? (
                <p className="discret">{t('tableau.groupes_vide')}</p>
              ) : (
                <div className={`liste-groupes-compacte${modeInterface === 'pc' ? ' liste-groupes-grille' : ''}`}>
                  {moi.groupes.map((g, index) => {
                    const base = `#/groupe/${encodeURIComponent(g.group_id)}`;
                    const couleur = COULEURS_GROUPES[index % COULEURS_GROUPES.length] ?? 'indigo';
                    return (
                      <article key={g.group_id} className={`tuile-groupe bordure-${couleur}`}>
                        <div className="tuile-groupe-haut">
                          <a href={base} className="tuile-groupe-nom">
                            <span
                              className={`groupe-pastille-nav couleur-${couleur}`}
                              aria-hidden="true"
                            />
                            <span>{g.name}</span>
                          </a>
                          <span className={`pilule pilule-role-${g.role}`}>
                            {t(g.role === 'admin' ? 'tableau.role_admin' : 'tableau.role_member')}
                          </span>
                        </div>
                        <div className="tuile-groupe-liens">
                          <a href={`${base}/agenda`} className="pilule-lien pilule-lien-agenda">
                            {t('tableau.raccourci_agenda')}
                          </a>
                          <a href={`${base}/listes`} className="pilule-lien">
                            {t('tableau.raccourci_listes')}
                          </a>
                          <a href={`${base}/depenses`} className="pilule-lien pilule-lien-depenses">
                            {t('tableau.raccourci_depenses')}
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
          {!invitationOuverte && route.type === 'nouveau' && (
            <NouveauGroupe
              onCree={(id) => {
                recharger();
                aller(`#/groupe/${encodeURIComponent(id)}`);
              }}
            />
          )}
          {!invitationOuverte && route.type === 'invitations' && <Invitations onChange={recharger} />}
          {!invitationOuverte && route.type === 'notifications' && (
            <Notifications groupes={moi.groupes} onChange={rafraichirNotifications} onInvitationRepondue={recharger} />
          )}
          {!invitationOuverte && route.type === 'connaissances' && <Connaissances />}
          {!invitationOuverte && route.type === 'compte' && (
            <Compte
              moi={moi}
              groupes={moi.groupes}
              infoVersion={infoVersion}
              onProfilChange={recharger}
              onDeconnexion={gererDeconnexion}
            />
          )}
          {!invitationOuverte && route.type === 'agenda-perso' && (
            <EvenementPersonnel key={route.creneauId} creneauId={route.creneauId} />
          )}
          {!invitationOuverte && route.type === 'exploitation' && <Exploitation serviceEmail={moi.service_email} />}
          {!invitationOuverte && route.type === 'introuvable' && (
            <section className="carte">
              <h2>{t('introuvable.titre')}</h2>
              <p>{t('introuvable.message')}</p>
              <p>
                <a href="#/" className="bouton bouton-primaire">
                  {t('introuvable.retour')}
                </a>
              </p>
            </section>
          )}
          {!invitationOuverte && groupeCourant !== '' && (
            <FournisseurGroupe key={groupeCourant} groupId={groupeCourant} nomInitial={groupeActifObj?.name}>
              {route.type === 'groupe' && (
                <Groupe
                  key={route.id}
                  groupId={route.id}
                  serviceEmail={moi.service_email}
                  onQuitte={() => {
                    recharger();
                    aller('#/');
                  }}
                />
              )}
              {route.type === 'agenda' && <Agenda key={route.id} groupId={route.id} />}
              {route.type === 'listes' && <Listes key={route.id} groupId={route.id} />}
              {route.type === 'liste' && <Liste key={route.listeId} groupId={route.id} listeId={route.listeId} />}
              {route.type === 'sondages' && <Sondages key={route.id} groupId={route.id} />}
              {route.type === 'sondage' && (
                <Sondage key={route.sondageId} groupId={route.id} sondageId={route.sondageId} />
              )}
              {route.type === 'depenses' && <Depenses key={route.id} groupId={route.id} />}
              {route.type === 'fils' && <Fils key={route.id} groupId={route.id} />}
              {route.type === 'fil' && <Fil key={route.filId} groupId={route.id} filId={route.filId} />}
              {route.type === 'albums' && <Albums key={route.id} groupId={route.id} albumId={route.albumId} />}
              {route.type === 'evenement-nouveau' && <NouvelEvenement key={route.id} groupId={route.id} />}
              {route.type === 'evenement' && (
                <Evenement key={route.evenementId} groupId={route.id} evenementId={route.evenementId} />
              )}
            </FournisseurGroupe>
          )}
        </div>
      </main>

      <nav className="nav-mobile" aria-label={t('nav.mobile')}>
        <a
          href="#/"
          className={`nav-mobile-lien${route.type === 'accueil' ? ' actif' : ''}`}
          aria-current={route.type === 'accueil' ? 'page' : undefined}
        >
          <span className="nav-mobile-icone-boite">
            <IconeTableauDeBord className="nav-mobile-icone" />
          </span>
          <span>{t('nav.accueil')}</span>
        </a>
        <a
          href="#/groupes"
          className={`nav-mobile-lien${route.type === 'groupes' || groupeCourant !== '' ? ' actif' : ''}`}
          aria-current={route.type === 'groupes' ? 'page' : undefined}
        >
          <span className="nav-mobile-icone-boite">
            <IconeGroupes className="nav-mobile-icone" />
          </span>
          <span>{t('nav.groupes_mobile')}</span>
        </a>
        <button
          type="button"
          ref={boutonCreer}
          className={`nav-mobile-lien nav-mobile-bouton nav-mobile-bouton-central${route.type === 'nouveau' ? ' actif' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={feuilleOuverte && origineFeuille === 'bandeau'}
          onClick={() => ouvrirFeuille('bandeau')}
        >
          <span className="nav-mobile-cercle-plus" aria-hidden="true">
            <IconePlus className="nav-mobile-icone" />
          </span>
          <span>{t('nav.creer_mobile')}</span>
        </button>
        <a
          href="#/notifications"
          className={`nav-mobile-lien${enNotifications ? ' actif' : ''}`}
          aria-current={enNotifications ? 'page' : undefined}
        >
          <span className="nav-mobile-icone-boite">
            <IconeCloche className="nav-mobile-icone" />
            {badgeNotifications > 0 && <span className="badge-alerte nav-mobile-badge">{badgeNotifications}</span>}
          </span>
          <span>{t('nav.notifs_mobile')}</span>
        </a>
        <a
          href="#/compte"
          className={`nav-mobile-lien${route.type === 'compte' ? ' actif' : ''}`}
          aria-current={route.type === 'compte' ? 'page' : undefined}
        >
          <span className="nav-mobile-icone-boite">
            <IconeUtilisateur className="nav-mobile-icone" />
          </span>
          <span>{t('nav.compte_mobile')}</span>
        </a>
      </nav>
      <FeuilleCreation
        ouvert={feuilleOuverte}
        groupes={moi.groupes}
        groupeInitial={groupeCourant}
        boutonsOuvrants={boutonsOuvrants}
        onFermer={() => setFeuilleOuverte(false)}
      />
      <ScannerQrDialog ouvert={scannerOuvert} onFermer={() => setScannerOuvert(false)} />
      <BanniereInstallation />
    </div>
  );
}
