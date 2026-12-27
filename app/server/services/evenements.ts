import { ErreurHttp } from '../http/erreurs.js';
import type { Contexte } from '../http/contexte.js';
import {
  ajouterOrganisateur as ajouterOrganisateurEnBase,
  auteurDe,
  annulerEvenement as annulerEvenementEnBase,
  creerEvenement as creerEvenementEnBase,
  filDeEvenement,
  lireEvenement,
  lirePresences,
  listerEvenements as listerEvenementsEnBase,
  listerOrganisateurs,
  maPresence,
  modifierEvenement as modifierEvenementEnBase,
  peutModifierEvenement,
  repondre,
  retirerOrganisateur as retirerOrganisateurEnBase,
  supprimerEvenement as supprimerEvenementEnBase,
  verifierReferences,
  type ChampsEvenement,
  type Evenement,
  type ModificationEvenement,
  type Organisateur,
  type Presence,
  type Presences,
} from '../db/queries/evenements.js';
import { enregistrerActionGroupe } from '../db/queries/journal.js';
import { listerMembres } from '../db/queries/membres.js';
import { notifierMembresGroupe, type DestinatairePush } from '../db/queries/notifications.js';
import type { GroupScope } from '../db/scope.js';
import { champsHoraireInvalides } from '../domain/evenements.js';
import { versInstant } from '../domain/instant.js';
import { libelleNotificationPush, pousserNotificationsWebPush } from './notifications.js';

// Cas d'usage de l'agenda du groupe (lot 4). Deux vérifications, jamais confondues (architecture §4) :
//  1. le cloisonnement : un événement qui n'est pas de CE groupe n'existe pas → 404 `evenement.introuvable` ;
//  2. le droit : un événement de mon groupe que je ne peux pas modifier → 403 `droit.organisateur_requis`.
// L'ordre est toujours : trouver (404), puis autoriser (403).

/** L'événement tel que l'API le rend : `all_day` booléen, aucune colonne réservée V2, aucune colonne de purge. */
export type EvenementPublic = Omit<Evenement, 'all_day'> & {
  readonly all_day: boolean;
  readonly created_by_name: string;
};

export interface DetailEvenement extends EvenementPublic {
  readonly thread_id: string | null;
  /** Organisateur principal : l'auteur (il peut modifier sans être co-organisateur). */
  readonly auteur: Organisateur;
  readonly organisateurs: Organisateur[];
  readonly peut_modifier: boolean;
  readonly ma_presence: Presence | null;
}

function publier(evenement: Evenement, noms: ReadonlyMap<string, string>): EvenementPublic {
  return {
    ...evenement,
    all_day: evenement.all_day === 1,
    created_by_name: noms.get(evenement.created_by_membership_id) ?? '',
  };
}

function trouver(scope: GroupScope, evenementId: string): Evenement {
  const evenement = lireEvenement(scope, evenementId);
  if (evenement === undefined) throw new ErreurHttp(404, 'evenement.introuvable');
  return evenement;
}

function trouverModifiable(scope: GroupScope, evenementId: string): Evenement {
  const evenement = trouver(scope, evenementId);
  if (!peutModifierEvenement(scope, evenement)) throw new ErreurHttp(403, 'droit.organisateur_requis');
  return evenement;
}

function refuserReference(scope: GroupScope, champs: Parameters<typeof verifierReferences>[1]): void {
  const probleme = verifierReferences(scope, champs);
  if (probleme === 'hote_introuvable') throw new ErreurHttp(404, 'membre.introuvable');
  if (probleme === 'hote_inactif') throw new ErreurHttp(409, 'membre.inactif');
  if (probleme === 'devise_inconnue') throw new ErreurHttp(400, 'evenement.devise_inconnue');
}

export function listerEvenements(scope: GroupScope, fenetre: { du?: string | undefined; au?: string | undefined }): EvenementPublic[] {
  const noms = new Map(listerMembres(scope).map((m) => [m.id, m.display_name]));
  return listerEvenementsEnBase(scope, fenetre).map((e) => publier(e, noms));
}

export function detailEvenement(scope: GroupScope, evenementId: string): DetailEvenement {
  const evenement = trouver(scope, evenementId);
  const auteur = auteurDe(scope, evenement);
  return {
    ...publier(evenement, new Map([[auteur.membership_id, auteur.display_name]])),
    thread_id: filDeEvenement(scope, evenement.id) ?? null,
    auteur,
    organisateurs: listerOrganisateurs(scope, evenement.id),
    peut_modifier: peutModifierEvenement(scope, evenement),
    ma_presence: maPresence(scope, evenement.id) ?? null,
  };
}

/**
 * Notifie les autres membres actifs qu'un événement existe (`event_created`). À appeler DANS la transaction qui crée l'événement
 * (création manuelle ou conversion d'un sondage) ; rend les destinataires du Web Push, à envoyer APRÈS le commit.
 */
export function notifierEvenementCree(contexte: Contexte, scope: GroupScope, evenementId: string, maintenant: string): DestinatairePush[] {
  return notifierMembresGroupe(scope, {
    kind: 'event_created',
    subjectType: 'event',
    subjectId: evenementId,
    payload: { event_id: evenementId },
    baseUrl: contexte.env.ATTROUPE_BASE_URL,
    lienChemin: `/#/groupe/${encodeURIComponent(scope.groupId)}/evenement/${encodeURIComponent(evenementId)}`,
    maintenant,
    gabaritEmail: 'notification_evenement',
  });
}

/**
 * Crée l'événement et prévient les autres membres actifs du groupe (`event_created`), dans UNE transaction : si l'écriture échoue,
 * aucune notification ne reste. Le Web Push part après le commit, comme pour les messages (services/fils.ts).
 */
export function creerEvenement(contexte: Contexte, scope: GroupScope, champs: ChampsEvenement): DetailEvenement {
  refuserReference(scope, champs);
  const maintenant = versInstant(contexte.horloge());
  const { id, destinataires } = scope.transaction(() => {
    const cree = creerEvenementEnBase(scope, champs);
    enregistrerActionGroupe(scope, {
      action: 'event.created',
      resourceType: 'event',
      resourceId: cree.id,
      summary: `Événement « ${champs.title} » créé`,
      createdAt: maintenant,
    });
    return { id: cree.id, destinataires: notifierEvenementCree(contexte, scope, cree.id, maintenant) };
  });
  // Web Push seulement une fois la transaction validée.
  pousserNotificationsWebPush(contexte, destinataires, libelleNotificationPush('event_created', {}));
  return detailEvenement(scope, id);
}

export function modifierEvenement(scope: GroupScope, evenementId: string, champs: ModificationEvenement): DetailEvenement {
  const evenement = trouverModifiable(scope, evenementId);
  // L'horaire se juge sur l'événement fusionné : passer en « journée entière » sans nouvelle date est une erreur 400, pas un 500.
  const horaire = {
    all_day: champs.all_day ?? evenement.all_day === 1,
    starts_at: champs.starts_at ?? evenement.starts_at,
    ends_at: champs.ends_at === undefined ? evenement.ends_at : champs.ends_at,
  };
  const invalides = champsHoraireInvalides(horaire);
  if (invalides.length > 0) throw new ErreurHttp(400, 'requete.invalide', undefined, invalides);
  refuserReference(scope, champs);
  scope.transaction(() => {
    if (!modifierEvenementEnBase(scope, evenement.id, champs)) throw new ErreurHttp(404, 'evenement.introuvable');
    enregistrerActionGroupe(scope, {
      action: 'event.updated',
      resourceType: 'event',
      resourceId: evenement.id,
      summary: `Événement « ${champs.title ?? evenement.title} » modifié`,
    });
  });
  return detailEvenement(scope, evenement.id);
}

/** DELETE = annulation (`status = 'cancelled'`), idempotente. L'événement reste lisible. */
export function annulerEvenement(scope: GroupScope, evenementId: string): DetailEvenement {
  const evenement = trouverModifiable(scope, evenementId);
  if (evenement.status !== 'cancelled') {
    scope.transaction(() => {
      if (!annulerEvenementEnBase(scope, evenement.id)) throw new ErreurHttp(404, 'evenement.introuvable');
      enregistrerActionGroupe(scope, {
        action: 'event.cancelled',
        resourceType: 'event',
        resourceId: evenement.id,
        summary: `Événement « ${evenement.title} » annulé`,
      });
    });
  }
  return detailEvenement(scope, evenement.id);
}

/** Suppression logique de l'événement et de son fil de discussion (envoi en corbeille). */
export function supprimerEvenementService(contexte: Contexte, scope: GroupScope, evenementId: string): void {
  const evenement = trouverModifiable(scope, evenementId);
  const maintenant = versInstant(contexte.horloge());
  scope.transaction(() => {
    if (!supprimerEvenementEnBase(scope, evenement.id, maintenant)) {
      throw new ErreurHttp(404, 'evenement.introuvable');
    }
    enregistrerActionGroupe(scope, {
      action: 'event.deleted',
      resourceType: 'event',
      resourceId: evenement.id,
      summary: `Événement « ${evenement.title} » déplacé dans la corbeille`,
      createdAt: maintenant,
    });
  });
  contexte.diffuseur?.diffuser(scope, {
    type: 'evenement.supprime',
    ressource: 'evenement',
    id: evenement.id,
    parent_id: null,
  });
}

/** MA réponse, jamais celle d'un autre. Un événement annulé n'en reçoit plus. `capacity` est informatif : il ne bloque rien. */
export function repondrePresence(
  contexte: Contexte,
  scope: GroupScope,
  evenementId: string,
  reponse: { status: 'yes' | 'maybe' | 'no'; guests_count: number; comment: string | null },
): DetailEvenement {
  const evenement = trouver(scope, evenementId);
  if (evenement.status === 'cancelled') throw new ErreurHttp(409, 'evenement.annule');
  const maintenant = versInstant(contexte.horloge());
  const { destinataires, genre, payloadPush } = scope.transaction(() => {
    const precedente = maPresence(scope, evenement.id);
    repondre(scope, evenement.id, reponse, maintenant);
    if (precedente?.status === reponse.status) {
      return { destinataires: [] as DestinatairePush[], genre: null, payloadPush: {} as Readonly<Record<string, string>> };
    }
    const kind: 'rsvp_going' | 'rsvp_declined_maybe' = reponse.status === 'yes' ? 'rsvp_going' : 'rsvp_declined_maybe';
    const nomActeur = listerMembres(scope).find((m) => m.id === scope.membershipId)?.display_name;
    const payload: Readonly<Record<string, string>> = {
      event_id: evenement.id,
      title: evenement.title,
      rsvp_status: reponse.status,
      ...(nomActeur !== undefined ? { actor_name: nomActeur } : {}),
    };
    const dests = notifierMembresGroupe(scope, {
      kind,
      subjectType: 'event',
      subjectId: evenement.id,
      payload,
      baseUrl: contexte.env.ATTROUPE_BASE_URL,
      lienChemin: `/#/groupe/${encodeURIComponent(scope.groupId)}/evenement/${encodeURIComponent(evenement.id)}`,
      maintenant,
    });
    return { destinataires: dests, genre: kind, payloadPush: payload };
  });
  if (genre !== null) {
    pousserNotificationsWebPush(contexte, destinataires, libelleNotificationPush(genre, payloadPush));
  }
  return detailEvenement(scope, evenement.id);
}

export function presencesEvenement(scope: GroupScope, evenementId: string): Presences {
  return lirePresences(scope, trouver(scope, evenementId).id);
}

export function ajouterOrganisateur(contexte: Contexte, scope: GroupScope, evenementId: string, membreId: string): DetailEvenement {
  const evenement = trouverModifiable(scope, evenementId);
  const resultat = ajouterOrganisateurEnBase(scope, evenement.id, membreId, versInstant(contexte.horloge()));
  if (resultat === 'membre_introuvable') throw new ErreurHttp(404, 'membre.introuvable');
  if (resultat === 'membre_inactif') throw new ErreurHttp(409, 'membre.inactif');
  return detailEvenement(scope, evenement.id);
}

export function retirerOrganisateur(scope: GroupScope, evenementId: string, membreId: string): DetailEvenement {
  const evenement = trouverModifiable(scope, evenementId);
  if (retirerOrganisateurEnBase(scope, evenement.id, membreId) === 'membre_introuvable') throw new ErreurHttp(404, 'membre.introuvable');
  return detailEvenement(scope, evenement.id);
}
