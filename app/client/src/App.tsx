import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErreurApi, SESSION_EXPIREE } from './api/client';
import { listerConversations } from './api/conversations';
import { deconnecter, lireMoi, type Moi } from './api/groupes';
import { lireVersion, type InfoVersion } from './api/version';
import {
  IconeCalendrier,
  IconeCamera,
  IconeCloche,
  IconeConnaissances,
  IconeDeconnexion,
  IconeGroupes,
  IconeListe,
  IconeMessage,
  IconePlus,
  IconeQrCode,
  IconeRecu,
  IconeRetour,
  IconeSondage,
  IconeTableauDeBord,
  IconeUtilisateur,
} from './components/Icones';
import { Erreur, messageDe } from './components/Erreur';
import { BanniereInstallation } from './components/BanniereInstallation';
import { BanniereNotificationsPush } from './components/BanniereNotificationsPush';
import { CreationEvenementModal, type ResultatCreationEvenement } from './components/CreationEvenementModal';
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
import { Conversations, type SelectionConversation } from './pages/Conversations';
import { Landing } from './pages/Landing';
import { MentionsLegales } from './pages/MentionsLegales';
import { Agenda } from './pages/Agenda';
import { AgendaGlobal } from './pages/AgendaGlobal';
import { Albums } from './pages/Albums';
import { AlbumsGlobaux } from './pages/AlbumsGlobaux';
import { Depenses } from './pages/Depenses';
import { Documentation } from './pages/Documentation';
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
import { SelecteurGroupeDesktop } from './components/SelecteurGroupeDesktop';
import { aFormeDIdentifiant, decoderSegment, estFragmentDeRoute, separerFragment } from './lib/fragment-route';
import { badgeDeGroupe } from './lib/icone-groupe';
import { initialesDe } from './lib/initiales';
import { cleAccord } from './lib/pluriel';
import { enregistrerPreferenceTheme, lirePreferenceTheme, resoudreThemeEffectif } from './lib/theme';

type Route =
  | { type: 'accueil' }
  | { type: 'agenda-global' }
  | { type: 'albums-globaux' }
  | { type: 'groupes' }
  | { type: 'nouveau' }
  | { type: 'invitations' }
  | { type: 'notifications' }
  | { type: 'conversations'; selection?: SelectionConversation | undefined }
  | { type: 'connaissances' }
  | { type: 'compte' }
  | { type: 'agenda-perso'; creneauId: string }
  | { type: 'exploitation' }
  | { type: 'connexion' }
  | { type: 'inscription' }
  | { type: 'mentions-legales' }
  | { type: 'confidentialite' }
  | { type: 'documentation' }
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
  if (premier === 'albums') return { type: 'albums-globaux' };
  if (premier === 'nouveau') return { type: 'nouveau' };
  if (premier === 'invitations') return { type: 'invitations' };
  if (premier === 'notifications') return { type: 'notifications' };
  if (premier === 'conversations') {
    if (second === undefined || second === '') return { type: 'conversations' };
    if (second === 'fil' && troisieme !== undefined && troisieme !== '' && quatrieme !== undefined && quatrieme !== '') {
      const groupId = decoderSegment(troisieme);
      const filId = decoderSegment(quatrieme);
      if (groupId !== null && filId !== null) {
        return { type: 'conversations', selection: { type: 'thread', groupId, filId } };
      }
    }
    if (second === 'direct' && troisieme !== undefined && troisieme !== '' && (quatrieme === undefined || quatrieme === '')) {
      const conversationId = decoderSegment(troisieme);
      if (conversationId !== null) {
        return { type: 'conversations', selection: { type: 'direct', conversationId } };
      }
    }
    return { type: 'introuvable' };
  }
  if (premier === 'connaissances') return { type: 'connaissances' };
  if (premier === 'compte') return { type: 'compte' };
  if (premier === 'agenda') {
    if (second === undefined || second === '') return { type: 'agenda-global' };
    const creneauId = decoderSegment(second);
    // Un segment qui n'a pas la forme d'un identifiant (`#/agenda/sources`) n'est pas un créneau : « introuvable » plutôt qu'une erreur générique.
    return creneauId === null || !aFormeDIdentifiant(creneauId) ? { type: 'introuvable' } : { type: 'agenda-perso', creneauId };
  }
  if (premier === 'exploitation') return { type: 'exploitation' };
  if (premier === 'connexion') return { type: 'connexion' };
  if (premier === 'inscription') return { type: 'inscription' };
  if (premier === 'mentions-legales') return { type: 'mentions-legales' };
  if (premier === 'confidentialite') return { type: 'confidentialite' };
  if (premier === 'documentation') return { type: 'documentation' };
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
    case 'agenda-global':
      return t('agenda.titre');
    case 'albums-globaux':
      return t('photos.tous_albums_titre');
    case 'groupes':
      return t('nav.mes_groupes');
    case 'nouveau':
      return t('nav.nouveau_groupe');
    case 'invitations':
      return t('nav.invitations');
    case 'notifications':
      return t('nav.notifications');
    case 'conversations':
      return t('conversations.titre');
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
    case 'documentation':
      return t('doc.lien');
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

function estPageRacineMobile(route: Route): boolean {
  return (
    route.type === 'accueil' ||
    route.type === 'agenda-global' ||
    route.type === 'groupes' ||
    (route.type === 'conversations' && route.selection === undefined) ||
    route.type === 'connexion' ||
    route.type === 'inscription'
  );
}

function lienRetourMobile(route: Route): string {
  switch (route.type) {
    case 'groupe':
    case 'nouveau':
      return '#/groupes';
    case 'agenda':
    case 'listes':
    case 'sondages':
    case 'depenses':
    case 'fils':
      return `#/groupe/${encodeURIComponent(route.id)}`;
    case 'albums':
      return route.albumId !== undefined
        ? `#/groupe/${encodeURIComponent(route.id)}/albums`
        : `#/groupe/${encodeURIComponent(route.id)}`;
    case 'liste':
      return `#/groupe/${encodeURIComponent(route.id)}/listes`;
    case 'sondage':
      return `#/groupe/${encodeURIComponent(route.id)}/sondages`;
    case 'fil':
      return `#/groupe/${encodeURIComponent(route.id)}/fils`;
    case 'evenement':
    case 'evenement-nouveau':
      return `#/groupe/${encodeURIComponent(route.id)}/agenda`;
    case 'agenda-perso':
      return '#/agenda';
    case 'conversations':
      return '#/conversations';
    default:
      return '#/';
  }
}

function IconeSoleil({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function IconeLune({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function IconeChevronDroit({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function IconeFermer({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function IconeInfo({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" />
    </svg>
  );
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
  const [tiroirCompteOuvert, setTiroirCompteOuvert] = useState(false);
  const boutonAvatarMobile = useRef<HTMLButtonElement>(null);
  const [themeEffectif, setThemeEffectif] = useState<'clair' | 'sombre'>(() =>
    resoudreThemeEffectif(lirePreferenceTheme()),
  );
  const [avis, setAvis] = useState<string | null>(null);
  const [badgeConversations, setBadgeConversations] = useState(0);
  const [creationEvtOptions, setCreationEvtOptions] = useState<{
    readonly groupeInitial?: string | undefined;
    readonly dateInitiale?: string | undefined;
    readonly heureInitiale?: string | undefined;
    readonly finInitiale?: string | undefined;
    readonly journeeInitiale?: boolean | undefined;
  } | null>(null);
  const [versionAgenda, setVersionAgenda] = useState(0);

  const ouvrirCreationEvenement = useCallback(
    (options?: {
      readonly groupeInitial?: string | undefined;
      readonly dateInitiale?: string | undefined;
      readonly heureInitiale?: string | undefined;
      readonly finInitiale?: string | undefined;
      readonly journeeInitiale?: boolean | undefined;
    }): void => {
      setCreationEvtOptions(options ?? {});
    },
    [],
  );

  const rafraichirBadgeConversations = useCallback((): void => {
    listerConversations()
      .then((convs) => setBadgeConversations(convs.reduce((acc, c) => acc + c.unread_count, 0)))
      .catch(() => undefined);
  }, []);

  const basculerTheme = (): void => {
    const suivant = themeEffectif === 'sombre' ? 'clair' : 'sombre';
    enregistrerPreferenceTheme(suivant);
    setThemeEffectif(suivant);
  };

  useEffect(() => {
    setThemeEffectif(resoudreThemeEffectif(lirePreferenceTheme()));
  }, [route]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const surChangementSysteme = (): void => {
      setThemeEffectif(resoudreThemeEffectif(lirePreferenceTheme()));
    };
    media.addEventListener('change', surChangementSysteme);
    return () => media.removeEventListener('change', surChangementSysteme);
  }, []);

  useEffect(() => {
    if (!tiroirCompteOuvert) return;
    const surTouche = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setTiroirCompteOuvert(false);
        boutonAvatarMobile.current?.focus();
      }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [tiroirCompteOuvert]);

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
    rafraichirBadgeConversations();
  }, [rafraichirBadgeConversations]);

  const recharger = useCallback((): void => {
    // Depuis l'écran d'erreur, « Réessayer » repasse par le chargement ; ailleurs on ne démonte rien.
    setEtat((actuel): Etat => (actuel.type === 'erreur' ? { type: 'chargement' } : actuel));
    lireMoi()
      .then((moi) => {
        setEtat({ type: 'connecte', moi });
        rafraichirBadgeConversations();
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
  }, [rafraichirBadgeConversations]);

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
      setTiroirCompteOuvert(false);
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
    if (route.type === 'documentation') {
      return <Documentation />;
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
  const enConversations = route.type === 'conversations';

  const groupeActifObj = moi.groupes.find((g) => g.group_id === groupeCourant);
  const couleurGroupeActif =
    groupeActifObj !== undefined
      ? (COULEURS_GROUPES[moi.groupes.indexOf(groupeActifObj) % COULEURS_GROUPES.length] ?? 'indigo')
      : 'indigo';
  const initiales = initialesDe(moi.display_name);
  const libelleTousGroupes = t('nav.selecteur_tous', { n: String(moi.groupes.length) });
  const gererDeconnexion = (): void => {
    // Le jeton d'invitation est un secret porteur de droits : effacé du stockage ici, et déjà retiré de l'URL à l'arrivée.
    oublierInvitation();
    setInvitationOuverte(false);
    void deconnecter().then(() => setEtat({ type: 'anonyme' }));
  };

  const fermerTiroirCompte = (): void => {
    setTiroirCompteOuvert(false);
    boutonAvatarMobile.current?.focus();
  };

  const estTelephone = modeInterface === 'telephone';
  const cleTransition =
    route.type === 'connexion' || route.type === 'inscription' ? 'accueil' : `${route.type}:${groupeCourant}`;

  const contenuRoutes = (
    <>
      {avis !== null && (
        <p role="status" className="message-avertissement">
          {avis}
        </p>
      )}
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
      {!invitationOuverte && route.type === 'agenda-global' && (
        <AgendaGlobal
          moi={moi}
          versionAgenda={versionAgenda}
          onOuvrirCreationEvenement={ouvrirCreationEvenement}
        />
      )}
      {!invitationOuverte && route.type === 'albums-globaux' && <AlbumsGlobaux />}
      {!invitationOuverte &&
        route.type === 'groupes' &&
        (estTelephone ? (
          <section className="m-stack">
            <div className="m-row-between m-wrap">
              <div>
                <h2 className="fw-700" style={{ fontSize: 'var(--taille-xl)' }}>
                  {t('nav.mes_groupes')}
                </h2>
                <p className="text-xs m-muted">
                  {t(cleAccord('groupes.sous_titre', moi.groupes.length), { n: String(moi.groupes.length) })}
                </p>
              </div>
              <div className="m-row">
                <button type="button" className="m-btn m-btn--compact" onClick={() => setScannerOuvert(true)}>
                  <IconeQrCode className="icone-sm" />
                  <span>{t('groupes.rejoindre')}</span>
                </button>
                <a href="#/nouveau" className="m-btn m-btn--primary m-btn--compact">
                  <IconePlus className="icone-sm" />
                  <span>{t('nav.creer_mobile')}</span>
                </a>
              </div>
            </div>
            {moi.groupes.length === 0 ? (
              <div className="m-empty">
                <p>{t('tableau.groupes_vide')}</p>
                <a href="#/nouveau" className="m-btn m-btn--primary">
                  {t('nav.nouveau_groupe')}
                </a>
              </div>
            ) : (
              <div className="m-stack">
                {moi.groupes.map((g, index) => {
                  const base = `#/groupe/${encodeURIComponent(g.group_id)}`;
                  const couleur = COULEURS_GROUPES[index % COULEURS_GROUPES.length] ?? 'indigo';
                  return (
                    <article key={g.group_id} className={`m-carte couleur-${couleur}`}>
                      <div className="m-row-between">
                        <a href={base} className="m-row m-grow" style={{ textDecoration: 'none', color: 'var(--texte)' }}>
                          <span className="m-dot" style={{ background: 'var(--c, var(--primaire))', width: '0.75rem', height: '0.75rem' }} aria-hidden="true" />
                          <span className="fw-700 m-truncate" style={{ fontSize: 'var(--taille-base)' }}>
                            {g.name}
                          </span>
                        </a>
                        <span className={`m-badge${g.role === 'admin' ? ' m-badge--primary' : ''}`}>
                          {t(g.role === 'admin' ? 'tableau.role_admin' : 'tableau.role_member')}
                        </span>
                      </div>
                      <div className="m-row m-wrap">
                        <a href={`${base}/agenda`} className="m-badge m-badge--agenda" style={{ textDecoration: 'none' }}>
                          {t('tableau.raccourci_agenda')}
                        </a>
                        <a href={`${base}/listes`} className="m-badge m-badge--primary" style={{ textDecoration: 'none' }}>
                          {t('tableau.raccourci_listes')}
                        </a>
                        <a href={`${base}/depenses`} className="m-badge m-badge--positif" style={{ textDecoration: 'none' }}>
                          {t('tableau.raccourci_depenses')}
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="d-col-stack">
            <div className="d-carte-head">
              <div>
                <h2 className="d-carte-title">
                  <IconeGroupes />
                  <span>{t('nav.mes_groupes')}</span>
                </h2>
                <p className="text-xs text-muted">
                  {t(cleAccord('groupes.sous_titre', moi.groupes.length), { n: String(moi.groupes.length) })}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setScannerOuvert(true)}>
                  <IconeQrCode className="icone-sm" />
                  <span>{t('groupes.rejoindre')}</span>
                </button>
                <a href="#/nouveau" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
                  <IconePlus className="icone-sm" />
                  <span>{t('nav.creer')}</span>
                </a>
              </div>
            </div>
            {moi.groupes.length === 0 ? (
              <div className="empty-state">
                <p>{t('tableau.groupes_vide')}</p>
                <a href="#/nouveau" className="btn btn-primary btn-sm">
                  {t('nav.nouveau_groupe')}
                </a>
              </div>
            ) : (
              <div className="d-group-cartes-grid">
                {moi.groupes.map((g, index) => {
                  const base = `#/groupe/${encodeURIComponent(g.group_id)}`;
                  const couleur = COULEURS_GROUPES[index % COULEURS_GROUPES.length] ?? 'indigo';
                  return (
                    <article key={g.group_id} className={`d-carte couleur-${couleur}`}>
                      <div className="d-carte-head">
                        <a href={base} className="flex gap-2" style={{ textDecoration: 'none', color: 'var(--texte)', minWidth: 0 }}>
                          <span className="d-group-dot" aria-hidden="true" />
                          <h3 className="d-carte-title truncate">{g.name}</h3>
                        </a>
                        <span className={`badge${g.role === 'admin' ? ' badge-primary' : ''}`}>
                          {t(g.role === 'admin' ? 'tableau.role_admin' : 'tableau.role_member')}
                        </span>
                      </div>
                      <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                        <a href={`${base}/agenda`} className="pill">
                          {t('tableau.raccourci_agenda')}
                        </a>
                        <a href={`${base}/listes`} className="pill">
                          {t('tableau.raccourci_listes')}
                        </a>
                        <a href={`${base}/depenses`} className="pill">
                          {t('tableau.raccourci_depenses')}
                        </a>
                      </div>
                      <div className="flex-between gap-2">
                        <a href={base} className="btn btn-primary btn-sm">
                          {t('tableau.ouvrir')}
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ))}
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
      {!invitationOuverte && route.type === 'conversations' && (
        <Conversations selection={route.selection} onLecture={rafraichirNotifications} />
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
      {!invitationOuverte && route.type === 'documentation' && <Documentation connecte />}
      {!invitationOuverte && route.type === 'introuvable' && (
        <section className={estTelephone ? 'm-carte' : 'd-carte'}>
          <h2>{t('introuvable.titre')}</h2>
          <p>{t('introuvable.message')}</p>
          <p>
            <a href="#/" className={estTelephone ? 'm-btn m-btn--primary' : 'btn btn-primary'}>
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
              groupes={moi.groupes}
              serviceEmail={moi.service_email}
              versionAgenda={versionAgenda}
              onOuvrirCreationEvenement={ouvrirCreationEvenement}
              onQuitte={() => {
                recharger();
                aller('#/');
              }}
              onGroupeModifie={recharger}
            />
          )}
          {route.type === 'agenda' && (
            <Agenda
              key={route.id}
              groupId={route.id}
              versionAgenda={versionAgenda}
              onOuvrirCreationEvenement={ouvrirCreationEvenement}
            />
          )}
          {route.type === 'listes' && <Listes key={route.id} groupId={route.id} />}
          {route.type === 'liste' && (
            <Liste key={route.listeId} groupId={route.id} listeId={route.listeId} onNotificationsLues={rafraichirNotifications} />
          )}
          {route.type === 'sondages' && <Sondages key={route.id} groupId={route.id} />}
          {route.type === 'sondage' && (
            <Sondage
              key={route.sondageId}
              groupId={route.id}
              sondageId={route.sondageId}
              onNotificationsLues={rafraichirNotifications}
            />
          )}
          {route.type === 'depenses' && (
            <Depenses key={route.id} groupId={route.id} onNotificationsLues={rafraichirNotifications} />
          )}
          {route.type === 'fils' && <Fils key={route.id} groupId={route.id} onNotificationsLues={rafraichirNotifications} />}
          {route.type === 'fil' && (
            <Fil key={route.filId} groupId={route.id} filId={route.filId} onNotificationsLues={rafraichirNotifications} />
          )}
          {route.type === 'albums' && (
            <Albums key={route.id} groupId={route.id} albumId={route.albumId} onNotificationsLues={rafraichirNotifications} />
          )}
          {route.type === 'evenement-nouveau' && <NouvelEvenement key={route.id} groupId={route.id} />}
          {route.type === 'evenement' && (
            <Evenement
              key={route.evenementId}
              groupId={route.id}
              evenementId={route.evenementId}
              onNotificationsLues={rafraichirNotifications}
            />
          )}
        </FournisseurGroupe>
      )}
    </>
  );

  const gererEvenementCree = (resultat: ResultatCreationEvenement): void => {
    setCreationEvtOptions(null);
    setVersionAgenda((v) => v + 1);
    if (route.type !== 'agenda-global' && route.type !== 'agenda' && route.type !== 'groupe') {
      if (resultat.sorte === 'group' && resultat.groupId !== undefined) {
        aller(`#/groupe/${encodeURIComponent(resultat.groupId)}/evenement/${encodeURIComponent(resultat.id)}`);
      } else {
        aller(`#/agenda/${encodeURIComponent(resultat.id)}`);
      }
    }
  };

  const dialoguesGlobaux = (
    <>
      <FeuilleCreation
        ouvert={feuilleOuverte}
        groupes={moi.groupes}
        groupeInitial={groupeCourant}
        boutonsOuvrants={boutonsOuvrants}
        onFermer={() => setFeuilleOuverte(false)}
        onOuvrirCreationEvenement={(groupeCibleId) =>
          ouvrirCreationEvenement(groupeCibleId !== undefined ? { groupeInitial: groupeCibleId } : undefined)
        }
      />
      <CreationEvenementModal
        ouvert={creationEvtOptions !== null}
        groupes={moi.groupes}
        groupeInitial={creationEvtOptions?.groupeInitial}
        dateInitiale={creationEvtOptions?.dateInitiale}
        heureInitiale={creationEvtOptions?.heureInitiale}
        finInitiale={creationEvtOptions?.finInitiale}
        journeeInitiale={creationEvtOptions?.journeeInitiale}
        fuseauDefaut={moi.time_zone}
        estTelephone={estTelephone}
        onFermer={() => setCreationEvtOptions(null)}
        onCree={gererEvenementCree}
      />
      <ScannerQrDialog ouvert={scannerOuvert} onFermer={() => setScannerOuvert(false)} />
      <BanniereInstallation />
    </>
  );

  if (estTelephone) {
    const racine = estPageRacineMobile(route);
    const titreEntete = route.type === 'groupe' ? (groupeActifObj?.name ?? titreDeRoute(route)) : titreDeRoute(route);
    const sousTitreEntete =
      route.type === 'groupe'
        ? t(groupeActifObj?.role === 'admin' ? 'groupe.role_admin_court' : 'groupe.role_member_court')
        : route.type === 'compte'
          ? moi.display_name
          : groupeActifObj?.name;

    return (
      <div className="m-app" data-interface-mode={modeInterface}>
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

        <header className="m-header">
          <div className="m-header-left">
            {racine ? (
              <a href="#/" className="m-brand" aria-label={t('nav.accueil')}>
                <img src="/icons/logo.png" alt={''} className="m-brand-logo" aria-hidden="true" />
                <span className="m-brand-name">{t('app.nom')}</span>
                {route.type !== 'accueil' && route.type !== 'connexion' && route.type !== 'inscription' && (
                  <span className="m-badge m-badge--primary">{titreDeRoute(route)}</span>
                )}
              </a>
            ) : (
              <>
                <a href={lienRetourMobile(route)} className="m-header-back" aria-label={t('commun.retour')}>
                  <IconeRetour className="icone" />
                </a>
                <div className="m-header-titles">
                  <p className="m-header-title">{titreEntete}</p>
                  {sousTitreEntete !== undefined && (
                    <span className={`m-header-subtitle couleur-${couleurGroupeActif}`}>
                      {groupeActifObj !== undefined && (
                        <span className="m-dot" style={{ background: 'var(--c, var(--primaire))' }} aria-hidden="true" />
                      )}
                      <span className="m-truncate">{sousTitreEntete}</span>
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
          <div className="m-header-right">
            <button
              type="button"
              className="m-header-icon-btn"
              aria-label={t('scanner_qr.ouvrir')}
              title={t('scanner_qr.ouvrir')}
              onClick={() => setScannerOuvert(true)}
            >
              <IconeQrCode className="icone" />
            </button>
            <button
              type="button"
              className="m-header-icon-btn"
              aria-label={t('app.basculer_theme')}
              title={t('app.basculer_theme')}
              onClick={basculerTheme}
            >
              {themeEffectif === 'sombre' ? <IconeSoleil className="icone" /> : <IconeLune className="icone" />}
            </button>
            <button
              ref={boutonAvatarMobile}
              type="button"
              className="m-avatar-trigger"
              aria-haspopup="dialog"
              aria-expanded={tiroirCompteOuvert}
              aria-label={t('nav.menu_compte', { nom: moi.display_name })}
              onClick={() => setTiroirCompteOuvert(true)}
            >
              {moi.avatar_url !== null ? (
                <img
                  src={moi.avatar_url}
                  alt={''}
                  className="m-avatar m-avatar--sm"
                  style={{ objectFit: 'cover' }}
                  aria-hidden="true"
                />
              ) : (
                <span className="m-avatar m-avatar--sm" aria-hidden="true">
                  {initiales}
                </span>
              )}
              {(moi.invitations_en_attente > 0 || badgeNotifications > 0) && (
                <span className="m-avatar-trigger-dot" aria-label={t('nav.notifications')} />
              )}
            </button>
          </div>
        </header>

        <main
          id="contenu-principal"
          tabIndex={-1}
          className={`m-main${route.type === 'conversations' && route.selection !== undefined ? ' m-main--chat' : ''}`}
        >
          <h1 className="sr-only">{titreDeRoute(route)}</h1>
          <div key={cleTransition} className="m-page m-page--enter">
            <BanniereNotificationsPush />
            {contenuRoutes}
          </div>
        </main>

        {(route.type !== 'conversations' || route.selection === undefined) && route.type !== 'fil' && (
          <nav className="m-tabbar" aria-label={t('nav.mobile')}>
          <a
            href="#/"
            className={`m-tab${route.type === 'accueil' ? ' m-is-active' : ''}`}
            aria-current={route.type === 'accueil' ? 'page' : undefined}
          >
            <span className="m-tab-icon-wrap" aria-hidden="true">
              <IconeTableauDeBord />
            </span>
            <span>{t('nav.accueil')}</span>
          </a>
          <a
            href="#/agenda"
            className={`m-tab${route.type === 'agenda-global' || route.type === 'agenda-perso' ? ' m-is-active' : ''}`}
            aria-current={route.type === 'agenda-global' ? 'page' : undefined}
          >
            <span className="m-tab-icon-wrap" aria-hidden="true">
              <IconeCalendrier />
            </span>
            <span>{t('agenda.titre')}</span>
          </a>
          <button
            type="button"
            ref={boutonCreer}
            className={`m-tab m-tab--create${route.type === 'nouveau' ? ' m-is-active' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={feuilleOuverte && origineFeuille === 'bandeau'}
            onClick={() => ouvrirFeuille('bandeau')}
          >
            <span className="m-tab-create-orb" aria-hidden="true">
              <IconePlus />
            </span>
            <span>{t('nav.creer_mobile')}</span>
          </button>
          <a
            href="#/groupes"
            className={`m-tab${route.type === 'groupes' || route.type === 'nouveau' || groupeCourant !== '' ? ' m-is-active' : ''}`}
            aria-current={route.type === 'groupes' ? 'page' : undefined}
          >
            <span className="m-tab-icon-wrap" aria-hidden="true">
              <IconeGroupes />
            </span>
            <span>{t('nav.groupes_mobile')}</span>
          </a>
          <a
            href="#/conversations"
            className={`m-tab${enConversations ? ' m-is-active' : ''}`}
            aria-current={enConversations ? 'page' : undefined}
          >
            <span className="m-tab-icon-wrap">
              <IconeMessage />
              {badgeConversations > 0 && (
                <span className="m-tab-badge">{badgeConversations > 99 ? '99+' : badgeConversations}</span>
              )}
            </span>
            <span>{t('nav.conversations_court')}</span>
          </a>
        </nav>
        )}

        {tiroirCompteOuvert && (
          <div
            className="m-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={t('nav.menu_compte', { nom: moi.display_name })}
            onClick={(e) => {
              if (e.target === e.currentTarget) fermerTiroirCompte();
            }}
          >
            <div className="m-sheet">
              <div className="m-sheet-handle" aria-hidden="true" />
              <div className="m-row-between">
                <div className="m-row">
                  {moi.avatar_url !== null ? (
                    <img
                      src={moi.avatar_url}
                      alt={''}
                      className="m-avatar m-avatar--lg"
                      style={{ objectFit: 'cover' }}
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="m-avatar m-avatar--lg" aria-hidden="true">
                      {initiales}
                    </span>
                  )}
                  <div>
                    <div className="fw-700">{moi.display_name}</div>
                    <div className="text-xs m-muted">{t('nav.pseudo', { pseudo: moi.username })}</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="m-header-back"
                  style={{ margin: 0 }}
                  aria-label={t('creation.fermer')}
                  onClick={fermerTiroirCompte}
                >
                  <IconeFermer />
                </button>
              </div>
              <div className="m-stack-sm">
                <a href="#/notifications" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={() => setTiroirCompteOuvert(false)}>
                  <span className="m-row">
                    <IconeCloche />
                    <span>{t('nav.notifications')}</span>
                  </span>
                  {badgeNotifications > 0 ? (
                    <span className="count-badge">{badgeNotifications}</span>
                  ) : (
                    <IconeChevronDroit />
                  )}
                </a>
                <a href="#/albums" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={() => setTiroirCompteOuvert(false)}>
                  <span className="m-row">
                    <IconeCamera />
                    <span>{t('photos.tous_albums_titre')}</span>
                  </span>
                  <IconeChevronDroit />
                </a>
                <a href="#/compte" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={() => setTiroirCompteOuvert(false)}>
                  <span className="m-row">
                    <IconeUtilisateur />
                    <span>{t('nav.compte')}</span>
                  </span>
                  <IconeChevronDroit />
                </a>
                <a href="#/invitations" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={() => setTiroirCompteOuvert(false)}>
                  <span className="m-row">
                    <IconeQrCode />
                    <span>{t('nav.invitations')}</span>
                  </span>
                  {moi.invitations_en_attente > 0 ? (
                    <span className="count-badge">{moi.invitations_en_attente}</span>
                  ) : (
                    <IconeChevronDroit />
                  )}
                </a>
                <a href="#/connaissances" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={() => setTiroirCompteOuvert(false)}>
                  <span className="m-row">
                    <IconeConnaissances />
                    <span>{t('nav.connaissances')}</span>
                  </span>
                  <IconeChevronDroit />
                </a>
                <a href="#/exploitation" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={() => setTiroirCompteOuvert(false)}>
                  <span className="m-row">
                    <IconeInfo />
                    <span>{t('exploitation.lien')}</span>
                  </span>
                  <IconeChevronDroit />
                </a>
                <button type="button" className="m-menu-item" onClick={basculerTheme}>
                  <span className="m-row">
                    {themeEffectif === 'sombre' ? <IconeSoleil /> : <IconeLune />}
                    <span>
                      {t('app.theme_courant', {
                        libelle: t('compte.apparence_titre'),
                        theme: t(themeEffectif === 'sombre' ? 'compte.theme_sombre' : 'compte.theme_clair'),
                      })}
                    </span>
                  </span>
                  <span className="m-badge">{t(themeEffectif === 'sombre' ? 'compte.theme_clair' : 'compte.theme_sombre')}</span>
                </button>
                <button
                  type="button"
                  className="m-menu-item"
                  onClick={() => {
                    setTiroirCompteOuvert(false);
                    gererDeconnexion();
                  }}
                >
                  <span className="m-row">
                    <IconeDeconnexion />
                    <span>{t('nav.deconnexion')}</span>
                  </span>
                  <IconeChevronDroit />
                </button>
                <p className="m-menu-propulse">{t('pied.propulse')}</p>
              </div>
            </div>
          </div>
        )}

        {dialoguesGlobaux}
      </div>
    );
  }

  const titreTopbar =
    route.type === 'accueil'
      ? t('tableau.bonjour', { nom: moi.display_name })
      : route.type === 'groupe' && groupeActifObj !== undefined
        ? groupeActifObj.name
        : titreDeRoute(route);

  return (
    <div className="d-app" data-interface-mode={modeInterface}>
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

      <aside className="d-sidebar" aria-label={t('nav.laterale')}>
        <div className="d-sidebar-scroll">
          <a href="#/" className="d-brand" style={{ textDecoration: 'none' }}>
            <span className="d-brand-logo-wrap" aria-hidden="true">
              <img src="/icons/logo.png" alt={''} className="d-brand-logo" />
            </span>
            <span className="d-brand-text">
              <span className="d-brand-name">{t('app.nom')}</span>
              <span className="d-brand-sub">{t('app.accroche')}</span>
            </span>
          </a>

          <button
            type="button"
            ref={boutonCreerLateral}
            className="d-create-btn"
            aria-haspopup="dialog"
            aria-expanded={feuilleOuverte && origineFeuille === 'laterale'}
            onClick={() => ouvrirFeuille('laterale')}
          >
            <IconePlus />
            <span>{t('nav.creer')}</span>
          </button>

          <nav className="d-nav-section" aria-label={t('nav.principale')}>
            <div className="d-nav-heading">
              <span>{t('nav.espace_personnel')}</span>
            </div>
            <a
              href="#/"
              className={`d-nav-item${route.type === 'accueil' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'accueil' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeTableauDeBord />
                <span>{t('nav.tableau_de_bord')}</span>
              </span>
            </a>
            <a
              href="#/agenda"
              className={`d-nav-item${route.type === 'agenda-global' || route.type === 'agenda-perso' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'agenda-global' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeCalendrier />
                <span>{t('agenda.titre')}</span>
              </span>
            </a>
            <a
              href="#/albums"
              className={`d-nav-item${route.type === 'albums-globaux' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'albums-globaux' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeCamera />
                <span>{t('nav.albums')}</span>
              </span>
            </a>
            <a
              href="#/conversations"
              className={`d-nav-item${route.type === 'conversations' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'conversations' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeMessage />
                <span>{t('nav.conversations')}</span>
              </span>
              {badgeConversations > 0 && <span className="count-badge">{badgeConversations}</span>}
            </a>
            <a
              href="#/notifications"
              className={`d-nav-item${route.type === 'notifications' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'notifications' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeCloche />
                <span>{t('nav.notifications')}</span>
              </span>
              {badgeNotifications > 0 && <span className="count-badge">{badgeNotifications}</span>}
            </a>
            <a
              href="#/invitations"
              className={`d-nav-item${route.type === 'invitations' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'invitations' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeQrCode />
                <span>{t('nav.invitations')}</span>
              </span>
              {moi.invitations_en_attente > 0 && <span className="count-badge">{moi.invitations_en_attente}</span>}
            </a>
            <a
              href="#/connaissances"
              className={`d-nav-item${route.type === 'connaissances' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={route.type === 'connaissances' ? 'page' : undefined}
            >
              <span className="d-nav-item-main">
                <IconeConnaissances />
                <span>{t('nav.connaissances')}</span>
              </span>
            </a>
          </nav>

          <nav className="d-nav-section" aria-label={t('nav.mes_groupes')}>
            <div className="d-nav-heading">
              <span>{t('nav.mes_groupes')}</span>
              <a
                href="#/groupes"
                className="d-nav-heading-btn"
                aria-label={t('nav.mes_groupes')}
                title={t('nav.mes_groupes')}
              >
                <IconeChevronDroit className="icone-sm" />
              </a>
            </div>
            {moi.groupes.map((g, index) => {
              const actif = groupeCourant === g.group_id;
              const couleur = COULEURS_GROUPES[index % COULEURS_GROUPES.length] ?? 'indigo';
              const badge = badgeDeGroupe(g.icon, g.name);
              const baseGroupe = `#/groupe/${encodeURIComponent(g.group_id)}`;
              const sousLiens = [
                {
                  id: 'apercu',
                  href: baseGroupe,
                  libelle: t('groupe_nav.apercu'),
                  icone: <IconeGroupes className="icone-sm" />,
                  courant: route.type === 'groupe',
                },
                {
                  id: 'agenda',
                  href: `${baseGroupe}/agenda`,
                  libelle: t('groupe_nav.agenda'),
                  icone: <IconeCalendrier className="icone-sm" />,
                  courant: route.type === 'agenda' || route.type === 'evenement' || route.type === 'evenement-nouveau',
                },
                {
                  id: 'listes',
                  href: `${baseGroupe}/listes`,
                  libelle: t('groupe_nav.listes'),
                  icone: <IconeListe className="icone-sm" />,
                  courant: route.type === 'listes' || route.type === 'liste',
                },
                {
                  id: 'sondages',
                  href: `${baseGroupe}/sondages`,
                  libelle: t('groupe_nav.sondages'),
                  icone: <IconeSondage className="icone-sm" />,
                  courant: route.type === 'sondages' || route.type === 'sondage',
                },
                {
                  id: 'depenses',
                  href: `${baseGroupe}/depenses`,
                  libelle: t('groupe_nav.depenses'),
                  icone: <IconeRecu className="icone-sm" />,
                  courant: route.type === 'depenses',
                },
                {
                  id: 'fils',
                  href: `${baseGroupe}/fils`,
                  libelle: t('groupe_nav.fils'),
                  icone: <IconeMessage className="icone-sm" />,
                  courant: route.type === 'fils' || route.type === 'fil',
                },
                {
                  id: 'albums',
                  href: `${baseGroupe}/albums`,
                  libelle: t('groupe_nav.photos'),
                  icone: <IconeCamera className="icone-sm" />,
                  courant: route.type === 'albums',
                },
              ];
              return (
                <div key={g.group_id} className={`d-group-block couleur-${couleur}`}>
                  <a
                    href={baseGroupe}
                    className={`d-group-btn${actif ? ' is-active' : ''}`}
                    style={{ textDecoration: 'none' }}
                    aria-current={actif && route.type === 'groupe' ? 'page' : undefined}
                  >
                    <span className="d-nav-item-main">
                      <span
                        className={`d-group-badge${badge.estEmoji ? ' est-emoji' : ''}`}
                        aria-hidden="true"
                      >
                        {badge.texte}
                      </span>
                      <span>{g.name}</span>
                    </span>
                    <span className="d-group-count">
                      {t(g.role === 'admin' ? 'groupe.role_admin_court' : 'groupe.role_member_court')}
                    </span>
                  </a>
                  {actif && (
                    <div className="d-group-subnav">
                      {sousLiens.map((s) => (
                        <a
                          key={s.id}
                          href={s.href}
                          className={`d-group-sublink${s.courant ? ' is-active' : ''}`}
                          style={{ textDecoration: 'none' }}
                          aria-current={s.courant ? 'page' : undefined}
                        >
                          <span className="d-sublink-left">
                            {s.icone}
                            <span>{s.libelle}</span>
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {moi.groupes.length === 0 && (
              <a href="#/nouveau" className="d-nav-item" style={{ textDecoration: 'none' }}>
                <span className="d-nav-item-main">
                  <IconePlus />
                  <span>{t('nav.nouveau_groupe')}</span>
                </span>
              </a>
            )}
          </nav>
        </div>

        <div className="d-sidebar-footer">
          <a href="#/compte" className={`d-user-btn${route.type === 'compte' ? ' is-active' : ''}`} style={{ textDecoration: 'none' }}>
            {moi.avatar_url !== null ? (
              <img
                src={moi.avatar_url}
                alt={t('avatar.alt', { nom: moi.display_name })}
                className="avatar avatar-sm"
                style={{ objectFit: 'cover' }}
              />
            ) : (
              <span className="avatar avatar-sm" aria-hidden="true">
                {initiales}
              </span>
            )}
            <span className="d-user-meta">
              <span className="d-user-name">{moi.display_name}</span>
              <span className="d-user-email">{t('nav.pseudo', { pseudo: moi.username })}</span>
            </span>
          </a>
          <div className="d-footer-links">
            <a
              href="#/exploitation"
              className={`d-footer-pill${route.type === 'exploitation' ? ' is-active' : ''}`}
              style={{ textDecoration: 'none' }}
            >
              <IconeInfo className="icone-sm" />
              <span>{t('exploitation.lien')}</span>
            </a>
            <button type="button" className="d-footer-pill" onClick={basculerTheme} title={t('app.basculer_theme')}>
              {themeEffectif === 'sombre' ? <IconeSoleil className="icone-sm" /> : <IconeLune className="icone-sm" />}
              <span>{t(themeEffectif === 'sombre' ? 'compte.theme_clair' : 'compte.theme_sombre')}</span>
            </button>
          </div>
          <button
            type="button"
            className="d-footer-pill"
            aria-label={t('nav.deconnexion')}
            onClick={gererDeconnexion}
          >
            <IconeDeconnexion className="icone-sm" />
            <span>{t('nav.deconnexion')}</span>
          </button>
          <p className="d-sidebar-propulse">{t('pied.propulse')}</p>
        </div>
      </aside>

      <main id="contenu-principal" tabIndex={-1} className="d-main">
        <h1 className="sr-only">{titreDeRoute(route)}</h1>

        <header className="d-topbar">
          <div className="d-topbar-left">
            <div className="d-breadcrumbs">
              <a href="#/" className="d-crumb-btn" style={{ textDecoration: 'none' }}>
                {t('app.nom')}
              </a>
              {groupeActifObj !== undefined ? (
                <>
                  <span aria-hidden="true">{t('nav.fil_ariane_separateur')}</span>
                  <a href="#/groupes" className="d-crumb-btn" style={{ textDecoration: 'none' }}>
                    {t('nav.mes_groupes')}
                  </a>
                  <span aria-hidden="true">{t('nav.fil_ariane_separateur')}</span>
                  {route.type === 'groupe' ? (
                    <span>{groupeActifObj.name}</span>
                  ) : (
                    <>
                      <a
                        href={`#/groupe/${encodeURIComponent(groupeActifObj.group_id)}`}
                        className="d-crumb-btn"
                        style={{ textDecoration: 'none' }}
                      >
                        {groupeActifObj.name}
                      </a>
                      <span aria-hidden="true">{t('nav.fil_ariane_separateur')}</span>
                      <span>{titreDeRoute(route)}</span>
                    </>
                  )}
                </>
              ) : (
                route.type !== 'accueil' && (
                  <>
                    <span aria-hidden="true">{t('nav.fil_ariane_separateur')}</span>
                    <span>{titreDeRoute(route)}</span>
                  </>
                )
              )}
            </div>
            <div className="d-topbar-title-row">
              <p className="d-page-title">{titreTopbar}</p>
              {groupeActifObj !== undefined && (
                <span className="badge badge-primary">
                  {t(groupeActifObj.role === 'admin' ? 'groupe.role_admin_court' : 'groupe.role_member_court')}
                </span>
              )}
            </div>
          </div>

          <div className="d-topbar-actions">
            <SelecteurGroupeDesktop
              groupes={moi.groupes}
              groupeCourant={groupeCourant}
              libelleTousGroupes={libelleTousGroupes}
              onChoisir={aller}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setScannerOuvert(true)}>
              <IconeQrCode className="icone-sm" />
              <span>{t('scanner_qr.ouvrir')}</span>
            </button>
            {(groupeCourant !== '' || route.type === 'agenda-global') && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  ouvrirCreationEvenement(groupeCourant !== '' ? { groupeInitial: groupeCourant } : undefined)
                }
              >
                <IconePlus className="icone-sm" />
                <span>{t('agenda.nouvel_evenement')}</span>
              </button>
            )}
          </div>
        </header>

        <div key={cleTransition} className="d-content transition-page">
          <BanniereNotificationsPush />
          {contenuRoutes}
        </div>
      </main>

      {dialoguesGlobaux}
    </div>
  );
}
