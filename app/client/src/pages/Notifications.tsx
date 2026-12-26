import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { listerInvitationsRecues, type GroupeResume, type InvitationRecue } from '../api/groupes';
import {
  listerNotifications,
  marquerNotificationsLues,
  type FiltreNotifications,
  type Notification,
} from '../api/notifications';
import { CarteNotificationsPush } from '../components/CarteNotificationsPush';
import { Erreur, messageDe } from '../components/Erreur';
import {
  IconeBalance,
  IconeCalendrier,
  IconeCamera,
  IconeCloche,
  IconeCoche,
  IconeGroupes,
  IconeListe,
  IconeMessage,
  IconeParametres,
  IconeRecu,
  IconeSondage,
} from '../components/Icones';
import { ReponseInvitation } from '../components/ReponseInvitation';
import { useModeInterface } from '../hooks/useModeInterface';
import { t, type CleTexte } from '../i18n';
import { cleStatutInvitation, detailInvitation, invitationActionnable, invitationsSansNotification } from '../lib/notifications-vue';
import { cleAccord } from '../lib/pluriel';
import { couleursParGroupe } from './tableau/selecteurs';

const TAILLE_PAGE = 20;
const FILTRES: readonly FiltreNotifications[] = ['non_lues', 'toutes'];

type CategorieNotification = 'toutes' | 'evenements' | 'depenses' | 'messages' | 'autres';
type IconeNotification = 'calendrier' | 'depense' | 'reglement' | 'message' | 'liste' | 'sondage' | 'groupe' | 'photos';

interface MetaNotification {
  readonly categorie: Exclude<CategorieNotification, 'toutes'>;
  readonly bg: string;
  readonly fg: string;
  readonly icone: IconeNotification;
}

interface DescriptionNotification {
  readonly titre: string;
  readonly corps: string | null;
  readonly nomGroupe: string;
}

const CATEGORIES_PC: ReadonlyArray<{ readonly id: CategorieNotification; readonly cle: CleTexte }> = [
  { id: 'toutes', cle: 'notifications.categorie_toutes' },
  { id: 'evenements', cle: 'notifications.categorie_evenements' },
  { id: 'depenses', cle: 'notifications.categorie_depenses' },
  { id: 'messages', cle: 'notifications.categorie_messages' },
  { id: 'autres', cle: 'notifications.categorie_autres' },
];

const CLES_ACTIONS: Readonly<Record<string, CleTexte>> = {
  member_joined: 'notifications.action_member_joined',
  photos_added: 'notifications.action_photos_added',
  group_cover_updated: 'notifications.action_group_cover_updated',
  event_created: 'notifications.action_event_created',
  event_updated: 'notifications.action_event_updated',
  event_cancelled: 'notifications.action_event_cancelled',
  rsvp_going: 'notifications.action_rsvp_going',
  item_claimed: 'notifications.action_item_claimed',
  item_unclaimed: 'notifications.action_item_unclaimed',
  item_added: 'notifications.action_item_added',
  task_assigned: 'notifications.action_task_assigned',
  expense_added: 'notifications.action_expense_added',
  expense_created: 'notifications.action_expense_added',
  expense_updated: 'notifications.action_expense_updated',
  expense_deleted: 'notifications.action_expense_deleted',
  settlement_created: 'notifications.action_settlement_created',
  settlement_confirmed: 'notifications.action_settlement_confirmed',
  accounts_closed: 'notifications.action_accounts_closed',
  message_posted: 'notifications.action_message_posted',
  message_created: 'notifications.action_message_posted',
  message_reaction: 'notifications.action_message_reaction',
  direct_message_posted: 'notifications.action_direct_message_posted',
  direct_message_reaction: 'notifications.action_direct_message_reaction',
  poll_opened: 'notifications.action_poll_opened',
  poll_created: 'notifications.action_poll_opened',
  poll_closing: 'notifications.action_poll_closing',
};

function horodatage(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

function lienNotification(n: Notification): string | null {
  if (n.kind === 'direct_message_posted' || n.kind === 'direct_message_reaction') {
    const convId = typeof n.payload['conversation_id'] === 'string' ? n.payload['conversation_id'] : null;
    return convId !== null ? `#/conversations/direct/${encodeURIComponent(convId)}` : '#/conversations';
  }
  if (n.group_id === null) return null;
  const g = encodeURIComponent(n.group_id);
  const eventId = typeof n.payload['event_id'] === 'string' ? n.payload['event_id'] : null;
  if (eventId !== null) return `#/groupe/${g}/evenement/${encodeURIComponent(eventId)}`;
  const listId = typeof n.payload['list_id'] === 'string' ? n.payload['list_id'] : null;
  if (listId !== null) return `#/groupe/${g}/liste/${encodeURIComponent(listId)}`;
  const threadId = typeof n.payload['thread_id'] === 'string' ? n.payload['thread_id'] : null;
  if (threadId !== null) return `#/groupe/${g}/fil/${encodeURIComponent(threadId)}`;
  const albumId = typeof n.payload['album_id'] === 'string' ? n.payload['album_id'] : null;
  if (albumId !== null) return `#/groupe/${g}/albums/${encodeURIComponent(albumId)}`;
  if (n.kind.startsWith('expense_') || n.kind.startsWith('settlement_') || n.kind === 'accounts_closed') return `#/groupe/${g}/depenses`;
  if (n.kind.startsWith('poll_') || n.kind.startsWith('date_poll_')) return `#/groupe/${g}/sondages`;
  if (n.kind.startsWith('list_') || n.kind.startsWith('item_')) return `#/groupe/${g}/listes`;
  return `#/groupe/${g}`;
}

function metaNotification(kind: string): MetaNotification {
  if (kind.startsWith('expense_') || kind === 'accounts_closed') {
    return {
      categorie: 'depenses',
      bg: 'var(--accent-positif-clair)',
      fg: 'var(--accent-positif-texte)',
      icone: 'depense',
    };
  }
  if (kind.startsWith('settlement_')) {
    return {
      categorie: 'depenses',
      bg: 'var(--accent-photos-clair)',
      fg: 'var(--accent-photos-texte)',
      icone: 'reglement',
    };
  }
  if (kind.startsWith('message_') || kind.startsWith('direct_message_')) {
    return {
      categorie: 'messages',
      bg: 'var(--accent-cyan-clair)',
      fg: 'var(--accent-cyan-texte)',
      icone: 'message',
    };
  }
  if (kind.startsWith('list_') || kind.startsWith('item_') || kind.startsWith('task_')) {
    return {
      categorie: 'autres',
      bg: 'var(--primaire-clair)',
      fg: 'var(--primaire-texte)',
      icone: 'liste',
    };
  }
  if (kind.startsWith('poll_') || kind.startsWith('date_poll_')) {
    return {
      categorie: 'autres',
      bg: 'var(--accent-perso-clair)',
      fg: 'var(--accent-perso-texte)',
      icone: 'sondage',
    };
  }
  if (kind === 'photos_added') {
    return {
      categorie: 'autres',
      bg: 'var(--accent-photos-clair)',
      fg: 'var(--accent-photos-texte)',
      icone: 'photos',
    };
  }
  if (kind === 'invitation_received' || kind === 'member_joined' || kind === 'group_cover_updated') {
    return {
      categorie: 'autres',
      bg: 'var(--primaire-clair)',
      fg: 'var(--primaire-texte)',
      icone: 'groupe',
    };
  }
  return {
    categorie: 'evenements',
    bg: 'var(--accent-agenda-clair)',
    fg: 'var(--accent-agenda-texte)',
    icone: 'calendrier',
  };
}

function rendreIconeNotification(icone: IconeNotification): ReactNode {
  switch (icone) {
    case 'depense':
      return <IconeRecu className="icone" />;
    case 'reglement':
      return <IconeBalance className="icone" />;
    case 'message':
      return <IconeMessage className="icone" />;
    case 'liste':
      return <IconeListe className="icone" />;
    case 'sondage':
      return <IconeSondage className="icone" />;
    case 'groupe':
      return <IconeGroupes className="icone" />;
    case 'photos':
      return <IconeCamera className="icone" />;
    case 'calendrier':
      return <IconeCalendrier className="icone" />;
  }
}

function lireChampTexte(payload: Readonly<Record<string, unknown>>, cle: string): string | null {
  const valeur = payload[cle];
  if (typeof valeur !== 'string') return null;
  const propre = valeur.trim();
  return propre === '' ? null : propre;
}

function decrireNotification(n: Notification): DescriptionNotification {
  const nomGroupe =
    n.kind === 'direct_message_posted'
      ? t('notifications.conversation_privee')
      : (lireChampTexte(n.payload, 'group_name') ?? n.group_name ?? t('notifications.groupe_inconnu'));

  if (n.kind === 'invitation_received') {
    const detail = detailInvitation(n);
    return {
      titre: t('notifications.action_invitation_received'),
      corps:
        detail !== null
          ? t('notifications.invitation_detail', {
              invitant: detail.invitant,
              groupe: detail.groupe,
              role: t(detail.role === 'admin' ? 'membres.role_admin' : 'membres.role_member'),
            })
          : t('notifications.invitation_generique'),
      nomGroupe: detail !== null ? detail.groupe : nomGroupe,
    };
  }

  const acteur = lireChampTexte(n.payload, 'actor_name') ?? lireChampTexte(n.payload, 'author_name');
  const cible =
    lireChampTexte(n.payload, 'title') ??
    lireChampTexte(n.payload, 'label') ??
    lireChampTexte(n.payload, 'thread_title');
  const rsvpStatut = lireChampTexte(n.payload, 'rsvp_status');

  const cleAction: CleTexte | undefined =
    n.kind === 'rsvp_declined_maybe'
      ? rsvpStatut === 'maybe'
        ? 'notifications.action_rsvp_maybe'
        : 'notifications.action_rsvp_no'
      : CLES_ACTIONS[n.kind];

  const actionLibelle = cleAction !== undefined ? t(cleAction) : t('notifications.action_defaut');
  const titre = acteur !== null ? t('notifications.titre_acteur_action', { acteur, action: actionLibelle }) : actionLibelle;
  const corps = cible !== null ? t('notifications.cible_guillemets', { cible }) : null;

  return { titre, corps, nomGroupe };
}

/**
 * Notifications : l'historique complet (filtre « Non lues » / « Toutes », pages de 20 accumulées à la demande par curseur)
 * et les invitations en attente, qui s'y répondent sur place. Adapté aux modes Téléphone et PC.
 * `onChange` relit le badge ; `onInvitationRepondue` relit aussi `moi` (groupes, invitations).
 */
export function Notifications({
  groupes,
  onChange,
  onInvitationRepondue,
}: {
  groupes: GroupeResume[];
  onChange?: () => void;
  onInvitationRepondue?: () => void;
}) {
  const modeInterface = useModeInterface();
  const estTelephone = modeInterface === 'telephone';

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecue[]>([]);
  const [nonLues, setNonLues] = useState(0);
  const [aSuite, setASuite] = useState(false);
  const [filtre, setFiltre] = useState<FiltreNotifications>('non_lues');
  const [categoriePc, setCategoriePc] = useState<CategorieNotification>('toutes');
  // Curseur de la page suivante (`null` : aucune) et indicateur de chargement du « Voir plus ».
  const [curseur, setCurseur] = useState<string | null>(null);
  const [chargementSuite, setChargementSuite] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Une réponse tardive (filtre changé entre-temps) ne doit pas remplacer la liste affichée.
  const generation = useRef(0);

  const couleurParGroupe = useMemo(() => couleursParGroupe(groupes), [groupes]);

  const charger = useCallback((): void => {
    generation.current += 1;
    const numero = generation.current;
    setErreur(null);
    setChargementSuite(false);
    // Toujours la première page : les suivantes s'ajoutent à la demande (`voirPlus`), sans jamais grossir la taille de page.
    Promise.all([listerNotifications(filtre, TAILLE_PAGE), listerInvitationsRecues()])
      .then(([notifs, recues]) => {
        if (numero !== generation.current) return;
        setNotifications(notifs.notifications);
        setNonLues(notifs.non_lues);
        setASuite(notifs.a_suite);
        setCurseur(notifs.curseur_suivant);
        setInvitations(recues);
      })
      .catch((err: unknown) => {
        if (numero === generation.current) setErreur(messageDe(err));
      });
  }, [filtre]);

  useEffect(charger, [charger]);

  const choisirFiltre = (f: FiltreNotifications): void => {
    setFiltre(f);
  };

  // Page suivante : accumulée à la suite des précédentes, repérée par le curseur (created_at, id) de la dernière ligne reçue.
  const voirPlus = (): void => {
    if (curseur === null || chargementSuite) return;
    const numero = generation.current;
    setErreur(null);
    setChargementSuite(true);
    listerNotifications(filtre, TAILLE_PAGE, curseur)
      .then((page) => {
        if (numero !== generation.current) return;
        // Forme fonctionnelle : une ligne marquée lue pendant le chargement ne doit pas être écrasée par une liste périmée.
        setNotifications((courantes) => {
          const connues = new Set(courantes.map((n) => n.id));
          return [...courantes, ...page.notifications.filter((n) => !connues.has(n.id))];
        });
        setNonLues(page.non_lues);
        setASuite(page.a_suite);
        setCurseur(page.curseur_suivant);
        setChargementSuite(false);
      })
      .catch((err: unknown) => {
        if (numero !== generation.current) return;
        setChargementSuite(false);
        setErreur(messageDe(err));
      });
  };

  const apresLecture = (): void => {
    charger();
    onChange?.();
  };

  const toutMarquerLu = (): void => {
    setErreur(null);
    marquerNotificationsLues()
      .then(apresLecture)
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const marquerUneLue = (id: string): void => {
    setErreur(null);
    marquerNotificationsLues([id])
      .then(() => {
        // Mise à jour sur place : relire la première page renverrait en haut d'une liste déjà dépliée.
        setNotifications((courantes) =>
          filtre === 'non_lues'
            ? courantes.filter((n) => n.id !== id)
            : courantes.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)),
        );
        setNonLues((n) => Math.max(0, n - 1));
        onChange?.();
      })
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const apresReponse = (): void => {
    charger();
    onChange?.();
    onInvitationRepondue?.();
  };

  const enAttente = invitationsSansNotification(invitations, notifications);

  const notificationsPc = useMemo(
    () =>
      categoriePc === 'toutes'
        ? notifications
        : notifications.filter((n) => metaNotification(n.kind).categorie === categoriePc),
    [notifications, categoriePc],
  );

  const libelleFiltre = (f: FiltreNotifications): string =>
    f === 'non_lues'
      ? t('notifications.filtre_non_lues_compte', { n: String(nonLues) })
      : t('notifications.filtre_toutes');

  if (estTelephone) {
    return (
      <section className="m-stack">
        <div className="m-row-between m-wrap">
          <div className="m-segmented" role="group" aria-label={t('notifications.filtre_label')} style={{ flex: '1 1 12rem' }}>
            {FILTRES.map((f) => {
              const actif = filtre === f;
              return (
                <button
                  key={f}
                  type="button"
                  className={`m-seg-btn${actif ? ' m-is-active' : ''}`}
                  aria-pressed={actif}
                  onClick={() => choisirFiltre(f)}
                >
                  {libelleFiltre(f)}
                </button>
              );
            })}
          </div>
          {nonLues > 0 && (
            <button type="button" className="m-btn m-btn--sm" onClick={toutMarquerLu}>
              <IconeCoche className="icone-sm" />
              <span>{t('notifications.tout_marquer_lu')}</span>
            </button>
          )}
        </div>

        <Erreur message={erreur} />

        <div className="m-notif-push-compact">
          <CarteNotificationsPush />
        </div>

        {enAttente.length > 0 && (
          <section className="m-stack-sm" aria-labelledby="notifications-invitations">
            <div className="m-section-head">
              <h2 id="notifications-invitations" className="m-section-title">
                <IconeGroupes className="icone-sm" />
                <span>{t('notifications.invitations_titre')}</span>
              </h2>
              <span className="m-badge m-badge--primary">{enAttente.length}</span>
            </div>
            <ul className="m-stack-sm m-notif-list">
              {enAttente.map((i) => (
                <li key={i.id} className="m-notif-carte m-is-unread">
                  <span
                    className="m-notif-icon"
                    style={{ background: 'var(--primaire-clair)', color: 'var(--primaire-texte)' }}
                    aria-hidden="true"
                  >
                    <IconeGroupes className="icone" />
                  </span>
                  <div className="m-grow m-stack-sm" style={{ gap: '0.2rem' }}>
                    <div className="m-row-between m-wrap">
                      <span className="fw-700 text-xs">{i.group_name}</span>
                      <span className="m-badge m-badge--primary">{t('nav.invitations')}</span>
                    </div>
                    <p className="text-xs" style={{ margin: 0, color: 'var(--texte)' }}>
                      {t('invitations_recues.texte', {
                        invitant: i.invited_by_name,
                        groupe: i.group_name,
                        role: t(i.role === 'admin' ? 'membres.role_admin' : 'membres.role_member'),
                      })}
                    </p>
                    {i.message !== null && (
                      <blockquote className="m-notif-quote text-xs m-muted">{i.message}</blockquote>
                    )}
                    <div className="m-notif-actions">
                      <ReponseInvitation invitationId={i.id} groupe={i.group_name} onRepondu={apresReponse} onErreur={setErreur} />
                    </div>
                  </div>
                  <span className="m-notif-unread-dot" aria-label={t('notifications.non_lue')} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {notifications.length === 0 ? (
          (enAttente.length === 0 || filtre === 'non_lues') && (
            <div className="m-empty">
              <IconeCloche className="icone-lg" />
              <p className="text-xs" style={{ margin: 0 }}>
                {t(filtre === 'non_lues' ? 'notifications.aucune_non_lue' : 'notifications.aucune')}
              </p>
              {filtre === 'non_lues' && (
                <button type="button" className="m-btn m-btn--sm" onClick={() => choisirFiltre('toutes')}>
                  {t('notifications.voir_lues')}
                </button>
              )}
            </div>
          )
        ) : (
          <div className="m-stack-sm">
            <ul className="m-stack-sm m-notif-list">
              {notifications.map((n) => {
                const lien = lienNotification(n);
                const lue = n.read_at !== null;
                const invitationId = invitationActionnable(n);
                const cleStatut = cleStatutInvitation(n);
                const meta = metaNotification(n.kind);
                const desc = decrireNotification(n);
                const couleurGroupe = n.group_id !== null ? (couleurParGroupe.get(n.group_id) ?? 'indigo') : 'indigo';
                const aActions = invitationId !== null || lien !== null || !lue;

                return (
                  <li key={n.id} className={`m-notif-carte${lue ? '' : ' m-is-unread'}`}>
                    <span
                      className="m-notif-icon"
                      style={{ background: meta.bg, color: meta.fg }}
                      aria-hidden="true"
                    >
                      {rendreIconeNotification(meta.icone)}
                    </span>
                    <div className="m-grow m-stack-sm" style={{ gap: '0.2rem' }}>
                      <div className="m-row-between m-wrap" style={{ gap: '0.25rem 0.5rem' }}>
                        <span className="fw-700 text-xs">
                          {!lue && (
                            <span className="sr-only">
                              {t('notifications.non_lue')}
                              {t('commun.separateur_tiret')}
                            </span>
                          )}
                          {desc.titre}
                        </span>
                        <time dateTime={n.created_at} className="text-xxs m-muted">
                          {horodatage(n.created_at)}
                        </time>
                      </div>
                      {desc.corps !== null && (
                        <p className="text-xs" style={{ margin: 0, color: 'var(--texte)' }}>
                          {desc.corps}
                        </p>
                      )}
                      <div className="m-row m-wrap" style={{ gap: '0.35rem' }}>
                        <span className={`m-badge couleur-${couleurGroupe}`}>
                          <span className="m-dot" style={{ background: 'var(--c, var(--primaire))' }} aria-hidden="true" />
                          <span>{desc.nomGroupe}</span>
                        </span>
                        {cleStatut !== null && <span className="m-badge m-badge--primary">{t(cleStatut)}</span>}
                      </div>
                      {aActions && (
                        <div className="m-notif-actions">
                          {invitationId !== null && (
                            <ReponseInvitation
                              invitationId={invitationId}
                              groupe={desc.nomGroupe}
                              onRepondu={apresReponse}
                              onErreur={setErreur}
                            />
                          )}
                          {lien !== null && (
                            <a
                              href={lien}
                              className="m-btn m-btn--primary m-btn--sm"
                              onClick={() => !lue && void marquerUneLue(n.id)}
                            >
                              <span>{t('notifications.ouvrir')}</span>
                            </a>
                          )}
                          {!lue && (
                            <button type="button" className="m-btn m-btn--sm" onClick={() => marquerUneLue(n.id)}>
                              {t('notifications.marquer_lue')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {!lue && <span className="m-notif-unread-dot" aria-hidden="true" />}
                  </li>
                );
              })}
            </ul>
            {aSuite && (
              <button type="button" className="m-btn m-btn--sm m-btn--block" disabled={chargementSuite} onClick={voirPlus}>
                {t('notifications.voir_plus_suite')}
              </button>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="d-notif-layout">
      <div className="d-col-stack">
        <section className="d-carte" aria-labelledby="notifications-categories-titre">
          <div className="d-carte-head">
            <h2 id="notifications-categories-titre" className="d-carte-title">
              <IconeCloche />
              <span>{t('notifications.categorie_label')}</span>
            </h2>
            <span className="badge badge-primary">
              {t(cleAccord('notifications.compteur_non_lues', nonLues), { n: String(nonLues) })}
            </span>
          </div>
          <div className="stack-sm">
            {CATEGORIES_PC.map((cat) => {
              const active = categoriePc === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  className={`d-subnav-btn${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setCategoriePc(cat.id)}
                >
                  <span>{t(cat.cle)}</span>
                </button>
              );
            })}
          </div>
        </section>

        <CarteNotificationsPush />

        <section className="d-carte" aria-labelledby="notifications-prefs-rappel">
          <div className="d-carte-head">
            <h2 id="notifications-prefs-rappel" className="d-carte-title">
              <IconeParametres />
              <span>{t('notifications.preferences_titre')}</span>
            </h2>
          </div>
          <p className="text-xs text-muted" style={{ margin: 0 }}>
            {t('notifications.preferences_rappel')}
          </p>
          <div>
            <a href="#/compte" className="btn btn-secondary btn-sm">
              <span>{t('notifications.lien_parametres')}</span>
            </a>
          </div>
        </section>
      </div>

      <div className="d-col-stack">
        <Erreur message={erreur} />

        {enAttente.length > 0 && (
          <section className="d-carte" aria-labelledby="notifications-invitations">
            <div className="d-carte-head">
              <h2 id="notifications-invitations" className="d-carte-title">
                <IconeGroupes />
                <span>{t('notifications.invitations_titre')}</span>
              </h2>
              <span className="badge badge-primary">{enAttente.length}</span>
            </div>
            <ul className="stack-sm d-notif-list">
              {enAttente.map((i) => (
                <li key={i.id} className="d-notif-row is-unread">
                  <div className="flex gap-3" style={{ alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
                    <span
                      className="d-notif-icon"
                      style={{ background: 'var(--primaire-clair)', color: 'var(--primaire-texte)' }}
                      aria-hidden="true"
                    >
                      <IconeGroupes className="icone" />
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="flex gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.2rem' }}>
                        <span className="fw-700 text-sm">{i.group_name}</span>
                        <span className="badge badge-primary">{t('nav.invitations')}</span>
                      </div>
                      <p className="text-xs text-muted" style={{ margin: 0 }}>
                        {t('invitations_recues.texte', {
                          invitant: i.invited_by_name,
                          groupe: i.group_name,
                          role: t(i.role === 'admin' ? 'membres.role_admin' : 'membres.role_member'),
                        })}
                      </p>
                      {i.message !== null && (
                        <blockquote className="d-notif-quote text-xs text-muted">{i.message}</blockquote>
                      )}
                      <div className="d-notif-actions">
                        <ReponseInvitation invitationId={i.id} groupe={i.group_name} onRepondu={apresReponse} onErreur={setErreur} />
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="d-carte" aria-labelledby="notifications-activite-titre">
          <div className="d-carte-head">
            <h2 id="notifications-activite-titre" className="d-carte-title">
              <IconeCloche />
              <span>{t('notifications.activite_titre')}</span>
            </h2>
            <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
              <div className="segmented" role="group" aria-label={t('notifications.filtre_label')}>
                {FILTRES.map((f) => {
                  const actif = filtre === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      className={`seg-btn${actif ? ' is-active' : ''}`}
                      aria-pressed={actif}
                      onClick={() => choisirFiltre(f)}
                    >
                      {libelleFiltre(f)}
                    </button>
                  );
                })}
              </div>
              {nonLues > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={toutMarquerLu}>
                  <IconeCoche className="icone-sm" />
                  <span>{t('notifications.tout_marquer_lu')}</span>
                </button>
              )}
            </div>
          </div>

          {notificationsPc.length === 0 ? (
            <div className="empty-state">
              <IconeCloche className="icone-lg" />
              <p className="text-sm" style={{ margin: 0 }}>
                {notifications.length > 0
                  ? t('notifications.aucune_categorie')
                  : t(filtre === 'non_lues' ? 'notifications.aucune_non_lue' : 'notifications.aucune')}
              </p>
              {notifications.length > 0 && categoriePc !== 'toutes' ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCategoriePc('toutes')}>
                  {t('notifications.categorie_toutes')}
                </button>
              ) : (
                filtre === 'non_lues' && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => choisirFiltre('toutes')}>
                    {t('notifications.voir_lues')}
                  </button>
                )
              )}
            </div>
          ) : (
            <ul className="stack-sm d-notif-list">
              {notificationsPc.map((n) => {
                const lien = lienNotification(n);
                const lue = n.read_at !== null;
                const invitationId = invitationActionnable(n);
                const cleStatut = cleStatutInvitation(n);
                const meta = metaNotification(n.kind);
                const desc = decrireNotification(n);
                const couleurGroupe = n.group_id !== null ? (couleurParGroupe.get(n.group_id) ?? 'indigo') : 'indigo';
                const aActions = invitationId !== null || lien !== null || !lue;

                return (
                  <li key={n.id} className={`d-notif-row${lue ? '' : ' is-unread'}`}>
                    <div className="flex gap-3" style={{ alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
                      <span
                        className="d-notif-icon"
                        style={{ background: meta.bg, color: meta.fg }}
                        aria-hidden="true"
                      >
                        {rendreIconeNotification(meta.icone)}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="flex gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.2rem' }}>
                          {!lue && (
                            <span className="sr-only">
                              {t('notifications.non_lue')}
                              {t('commun.separateur_tiret')}
                            </span>
                          )}
                          <span className="fw-700 text-sm">{desc.titre}</span>
                          <span className={`badge couleur-${couleurGroupe}`}>
                            <span className="d-group-dot" aria-hidden="true" />
                            <span>{desc.nomGroupe}</span>
                          </span>
                          {!lue && <span className="badge badge-primary">{t('notifications.badge_nouveau')}</span>}
                          {cleStatut !== null && <span className="badge">{t(cleStatut)}</span>}
                        </div>
                        {desc.corps !== null && (
                          <div className="text-xs text-muted">{desc.corps}</div>
                        )}
                        {aActions && (
                          <div className="d-notif-actions">
                            {invitationId !== null && (
                              <ReponseInvitation
                                invitationId={invitationId}
                                groupe={desc.nomGroupe}
                                onRepondu={apresReponse}
                                onErreur={setErreur}
                              />
                            )}
                            {lien !== null && (
                              <a
                                href={lien}
                                className="btn btn-secondary btn-xs"
                                onClick={() => !lue && void marquerUneLue(n.id)}
                              >
                                {t('notifications.ouvrir')}
                              </a>
                            )}
                            {!lue && (
                              <button type="button" className="btn btn-ghost btn-xs" onClick={() => marquerUneLue(n.id)}>
                                {t('notifications.marquer_lue')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <time dateTime={n.created_at} className="text-xxs text-muted d-notif-time">
                      {horodatage(n.created_at)}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}

          {aSuite && (
            <div>
              <button type="button" className="btn btn-secondary btn-sm" disabled={chargementSuite} onClick={voirPlus}>
                {t('notifications.voir_plus_suite')}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
