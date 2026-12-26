import { z } from 'zod';
import fr from '../i18n/fr.json' with { type: 'json' };
import type { PorteeUtilisateur } from '../db/portee-utilisateur.js';
import {
  compterNotificationsAVoir,
  definirPreferenceNotification,
  lirePreferencesNotifications,
  listerMesNotifications,
  marquerNotificationsLues,
  marquerNotificationsParSujetLues,
  reprendreReglageGlobal,
  type CibleMarquageLecture,
  type DestinatairePush,
  type EmailMode,
  type NotificationKind,
  type ListeNotifications,
  type OptionsListeNotifications,
  type PreferenceNotificationVue,
} from '../db/queries/notifications.js';
import { versInstant } from '../domain/instant.js';
import type { Contexte } from '../http/contexte.js';
import { ErreurHttp } from '../http/erreurs.js';
import { envoyerNotificationPush } from './push.js';

const LIBELLES_PUSH = z
  .object({
    member_joined: z.string(),
    event_created: z.string(),
    rsvp_going: z.string(),
    rsvp_declined_maybe: z.string(),
    item_claimed: z.string(),
    item_unclaimed: z.string(),
    item_added: z.string(),
    expense_added: z.string(),
    expense_updated: z.string(),
    expense_deleted: z.string(),
    settlement_created: z.string(),
    settlement_confirmed: z.string(),
    photos_added: z.string(),
    group_cover_updated: z.string(),
  })
  .parse(fr.notifications_push);

export function mesNotifications(contexte: Contexte, portee: PorteeUtilisateur, options?: OptionsListeNotifications): ListeNotifications {
  return listerMesNotifications(portee, options, versInstant(contexte.horloge()));
}

/** Pastille de l'entrée « Notifs » : non lues + invitations en attente sans notification (jamais deux fois la même invitation). */
export function pastilleNotifications(portee: PorteeUtilisateur, invitationsEnAttente: readonly string[]): number {
  return compterNotificationsAVoir(portee, invitationsEnAttente);
}

export function marquerLues(contexte: Contexte, portee: PorteeUtilisateur, ids?: readonly string[]): number {
  return marquerNotificationsLues(portee, ids, versInstant(contexte.horloge()));
}

export function marquerSujetLu(contexte: Contexte, portee: PorteeUtilisateur, cible: CibleMarquageLecture): number {
  return marquerNotificationsParSujetLues(portee, cible, versInstant(contexte.horloge()));
}

export function mesPreferencesNotifications(portee: PorteeUtilisateur): PreferenceNotificationVue[] {
  return lirePreferencesNotifications(portee);
}

export function definirMaPreferenceNotification(
  portee: PorteeUtilisateur,
  groupIdOrStar: string,
  emailMode: EmailMode | undefined,
  mutedKinds?: readonly NotificationKind[],
): PreferenceNotificationVue[] {
  const resultat = definirPreferenceNotification(portee, groupIdOrStar, emailMode, mutedKinds);
  if (resultat === 'groupe_introuvable') throw new ErreurHttp(404, 'groupe.introuvable');
  return resultat;
}

/** Le groupe n'a plus de réglage propre : il suit de nouveau le réglage global, champ par champ. */
export function reprendreMonReglageGlobal(portee: PorteeUtilisateur, groupId: string): PreferenceNotificationVue[] {
  const resultat = reprendreReglageGlobal(portee, groupId);
  if (resultat === 'groupe_introuvable') throw new ErreurHttp(404, 'groupe.introuvable');
  return resultat;
}

/** Texte d'une notification Web Push d'après le genre et le contenu de la notification en application (clés fournies par l'appelant). */
export function libelleNotificationPush(kind: NotificationKind, payload: Readonly<Record<string, string>>): string {
  const filTitre = payload['thread_title'];
  if (kind === 'message_posted') {
    return filTitre !== undefined && filTitre !== '' ? `Nouveau message dans « ${filTitre} »` : 'Nouveau message dans le groupe';
  }
  if (kind === 'message_reaction') {
    const acteurReaction = payload['actor_name'];
    const emoji = payload['emoji'];
    if (acteurReaction !== undefined && acteurReaction !== '' && emoji !== undefined && emoji !== '') {
      return `${acteurReaction} a réagi ${emoji} à votre message`;
    }
    return 'Nouvelle réaction à votre message';
  }
  if (kind === 'direct_message_posted') {
    const auteur = payload['author_name'];
    return auteur !== undefined && auteur !== '' ? `Nouveau message privé de ${auteur}` : 'Nouveau message privé';
  }
  if (kind === 'direct_message_reaction') {
    const auteur = payload['author_name'];
    const emoji = payload['emoji'];
    if (auteur !== undefined && auteur !== '' && emoji !== undefined && emoji !== '') {
      return `${auteur} a réagi ${emoji} à votre message privé`;
    }
    return 'Nouvelle réaction à votre message privé';
  }
  const acteur = payload['actor_name'];
  const titre = payload['title'];
  const cible = titre !== undefined && titre !== '' ? ` « ${titre} »` : ' un événement';
  if (kind === 'rsvp_going') {
    if (acteur !== undefined && acteur !== '') {
      return `${acteur} participe à${cible}`;
    }
    return LIBELLES_PUSH.rsvp_going;
  }
  if (kind === 'rsvp_declined_maybe') {
    if (acteur !== undefined && acteur !== '') {
      const statut = payload['rsvp_status'];
      if (statut === 'maybe') return `${acteur} a mis « Peut-être » pour${cible}`;
      if (statut === 'no') return `${acteur} ne vient pas à${cible}`;
      return `${acteur} a mis à jour sa présence pour${cible}`;
    }
    return LIBELLES_PUSH.rsvp_declined_maybe;
  }
  // Libellés génériques : ni titre, ni montant, ni nom (même discipline que le message, dont le texte ne part jamais).
  if (kind === 'member_joined') return LIBELLES_PUSH.member_joined;
  if (kind === 'event_created') return LIBELLES_PUSH.event_created;
  if (kind === 'item_claimed') return LIBELLES_PUSH.item_claimed;
  if (kind === 'item_unclaimed') return LIBELLES_PUSH.item_unclaimed;
  if (kind === 'item_added') return LIBELLES_PUSH.item_added;
  if (kind === 'expense_added') return LIBELLES_PUSH.expense_added;
  if (kind === 'expense_updated') return LIBELLES_PUSH.expense_updated;
  if (kind === 'expense_deleted') return LIBELLES_PUSH.expense_deleted;
  if (kind === 'settlement_created') return LIBELLES_PUSH.settlement_created;
  if (kind === 'settlement_confirmed') return LIBELLES_PUSH.settlement_confirmed;
  if (kind === 'photos_added') return LIBELLES_PUSH.photos_added;
  if (kind === 'group_cover_updated') return LIBELLES_PUSH.group_cover_updated;
  return 'Nouvelle activité dans le groupe';
}

/**
 * Envoie les notifications Web Push d'une action de groupe, EN ARRIÈRE-PLAN et APRÈS le commit de la transaction qui a créé les
 * notifications (jamais depuis db/ ni depuis l'intérieur d'une transaction). Ne bloque pas la réponse HTTP ; tout échec est journalisé
 * (jamais avalé) : un service push lent ou en panne ne doit ni retarder ni faire échouer l'action de l'utilisateur.
 */
export function pousserNotificationsWebPush(
  contexte: Contexte,
  destinataires: readonly DestinatairePush[],
  libelle: string,
): void {
  for (const dest of destinataires) {
    envoyerNotificationPush(
      contexte.base,
      dest.compteId,
      { title: dest.titre, body: libelle, url: dest.lien, tag: dest.tag },
      { env: contexte.env, journal: contexte.journal, maintenant: contexte.horloge() },
    ).then(
      (resultat) => {
        if (resultat.echecs > 0) contexte.journal.warn('push.envoi_partiel', { envoyes: resultat.envoyes, echecs: resultat.echecs });
      },
      (erreur: unknown) => {
        contexte.journal.error('push.envoi_impossible', { erreur: erreur instanceof Error ? erreur.message : String(erreur) });
      },
    );
  }
}
