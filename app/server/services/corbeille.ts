import type { PorteeUtilisateur } from '../db/portee-utilisateur.js';
import {
  lireAlbumSupprime,
  lireArticleSupprime,
  lireDepenseSupprimee,
  lireEvenementSupprime,
  lireListeSupprimee,
  lireRemboursementSupprime,
  lireSondageSupprime,
  lireTacheSupprimee,
  listerCorbeilleGroupe,
  restaurerAlbum,
  restaurerArticle,
  restaurerDepense,
  restaurerEvenement,
  restaurerListe,
  restaurerRemboursement,
  restaurerSondage,
  restaurerTache,
  supprimerAlbumDefinitivement,
  supprimerArticleDefinitivement,
  supprimerDepenseDefinitivement,
  supprimerEvenementDefinitivement,
  supprimerListeDefinitivement,
  supprimerRemboursementDefinitivement,
  supprimerSondageDefinitivement,
  supprimerTacheDefinitivement,
  type AlbumSupprime,
  type ArticleSupprime,
  type CorbeilleGroupe,
  type DepenseSupprimee,
  type EvenementSupprime,
  type ListeSupprimee,
  type RemboursementSupprime,
  type SondageSupprime,
  type TacheSupprimee,
} from '../db/queries/corbeille.js';
import { lireCloture, lireDepense, lireRemboursement } from '../db/queries/depenses.js';
import { lireEvenement } from '../db/queries/evenements.js';
import { lireAlbumParEvenement } from '../db/queries/immich.js';
import { enregistrerActionGroupe } from '../db/queries/journal.js';
import { lireListe } from '../db/queries/listes.js';
import type { DestinatairePush } from '../db/queries/notifications.js';
import {
  mesGroupesSupprimes,
  purgerGroupeDefinitivement,
  restaurerGroupeAvecJournal,
  type GroupeSupprimeDeLUtilisateur,
} from '../db/queries/transverse.js';
import type { GroupScope } from '../db/scope.js';
import { depuisInstant, JOUR_MS, plus, versInstant } from '../domain/instant.js';
import type { Contexte } from '../http/contexte.js';
import { ErreurHttp } from '../http/erreurs.js';
import { membresConcernes, notifierMouvementSolde } from './depenses.js';
import { libelleNotificationPush, pousserNotificationsWebPush } from './notifications.js';

// Cas d'usage de la corbeille par groupe et des groupes supprimés (rétention 30 jours).
// Tout membre actif d'un groupe peut restaurer ou purger un élément de la corbeille de CE groupe ;
// la restauration ou purge définitive d'un groupe supprimé exige d'en être administrateur actif.

export const DUREE_RETENTION_CORBEILLE_JOURS = 30;
const DUREE_RETENTION_CORBEILLE_MS = DUREE_RETENTION_CORBEILLE_JOURS * JOUR_MS;

export type TypeElementCorbeille =
  | 'evenement'
  | 'liste'
  | 'article'
  | 'tache'
  | 'depense'
  | 'remboursement'
  | 'sondage'
  | 'album';

export type ElementCorbeilleEnrichi<T extends { readonly deleted_at: string }> = T & {
  readonly expires_at: string;
  readonly jours_restants: number;
};

export interface CorbeilleGroupePublique {
  readonly evenements: ElementCorbeilleEnrichi<EvenementSupprime>[];
  readonly listes: ElementCorbeilleEnrichi<ListeSupprimee>[];
  readonly articles: ElementCorbeilleEnrichi<ArticleSupprime>[];
  readonly taches: ElementCorbeilleEnrichi<TacheSupprimee>[];
  readonly depenses: ElementCorbeilleEnrichi<DepenseSupprimee>[];
  readonly remboursements: ElementCorbeilleEnrichi<RemboursementSupprime>[];
  readonly sondages: ElementCorbeilleEnrichi<SondageSupprime>[];
  readonly albums: ElementCorbeilleEnrichi<AlbumSupprime>[];
}

export type GroupeSupprimePublic = ElementCorbeilleEnrichi<GroupeSupprimeDeLUtilisateur>;

function enrichirExpiration<T extends { readonly deleted_at: string }>(
  element: T,
  maintenant: Date,
): ElementCorbeilleEnrichi<T> {
  const expiration = plus(depuisInstant(element.deleted_at), DUREE_RETENTION_CORBEILLE_MS);
  const restantMs = expiration.getTime() - maintenant.getTime();
  return {
    ...element,
    expires_at: versInstant(expiration),
    jours_restants: restantMs <= 0 ? 0 : Math.ceil(restantMs / JOUR_MS),
  };
}

/** Liste les éléments présents dans la corbeille du groupe, enrichis avec `expires_at` et `jours_restants`. */
export function listerCorbeilleService(contexte: Contexte, scope: GroupScope): CorbeilleGroupePublique {
  const maintenant = contexte.horloge();
  const corbeille = listerCorbeilleGroupe(scope);
  return {
    evenements: corbeille.evenements.map((e) => enrichirExpiration(e, maintenant)),
    listes: corbeille.listes.map((l) => enrichirExpiration(l, maintenant)),
    articles: corbeille.articles.map((a) => enrichirExpiration(a, maintenant)),
    taches: corbeille.taches.map((t) => enrichirExpiration(t, maintenant)),
    depenses: corbeille.depenses.map((d) => enrichirExpiration(d, maintenant)),
    remboursements: corbeille.remboursements.map((r) => enrichirExpiration(r, maintenant)),
    sondages: corbeille.sondages.map((s) => enrichirExpiration(s, maintenant)),
    albums: corbeille.albums.map((a) => enrichirExpiration(a, maintenant)),
  };
}

interface NotificationRestauration {
  readonly kind: 'expense_added' | 'settlement_created' | 'settlement_confirmed';
  readonly destinataires: readonly DestinatairePush[];
}

interface ResultatRestauration {
  readonly ressourceSse: string;
  readonly typeSse: string;
  readonly parentIdSse: string | null;
  readonly notification?: NotificationRestauration | undefined;
}

interface EntreeRegistreCorbeille {
  readonly restaurerDansTransaction: (
    contexte: Contexte,
    scope: GroupScope,
    id: string,
    maintenant: string,
  ) => ResultatRestauration;
  readonly purgerDansTransaction: (scope: GroupScope, id: string) => void;
}

interface DescripteurCorbeille<T extends { readonly id: string }> {
  readonly cleIntrouvable: string;
  readonly resourceType: string;
  readonly ressourceSse: string;
  readonly typeSseRestauration: string;
  readonly actionRestauration: string;
  readonly lireSupprime: (scope: GroupScope, id: string) => T | undefined;
  readonly libelle: (element: T) => string;
  readonly parentSse: (element: T) => string | null;
  readonly verifierParents?: ((scope: GroupScope, element: T) => void) | undefined;
  readonly restaurer: (scope: GroupScope, id: string) => boolean;
  readonly supprimerDefinitivement: (scope: GroupScope, id: string) => boolean;
  readonly apresRestauration?:
    | ((contexte: Contexte, scope: GroupScope, id: string, maintenant: string) => NotificationRestauration)
    | undefined;
}

function verifierEvenementParentActif(scope: GroupScope, eventId: string | null): void {
  if (eventId !== null && lireEvenement(scope, eventId) === undefined) {
    throw new ErreurHttp(409, 'evenement.supprime');
  }
}

function verifierEvenementFinancierOuvert(scope: GroupScope, eventId: string | null): void {
  if (eventId === null) return;
  verifierEvenementParentActif(scope, eventId);
  if (lireCloture(scope, eventId) !== undefined) {
    throw new ErreurHttp(409, 'evenement.cloture');
  }
}

function creerEntreeCorbeille<T extends { readonly id: string }>(
  descripteur: DescripteurCorbeille<T>,
): EntreeRegistreCorbeille {
  return {
    restaurerDansTransaction: (contexte, scope, id, maintenant) => {
      const element = descripteur.lireSupprime(scope, id);
      if (element === undefined) throw new ErreurHttp(404, descripteur.cleIntrouvable);
      descripteur.verifierParents?.(scope, element);
      if (!descripteur.restaurer(scope, id)) {
        throw new ErreurHttp(404, descripteur.cleIntrouvable);
      }
      const libelle = descripteur.libelle(element);
      enregistrerActionGroupe(scope, {
        action: descripteur.actionRestauration,
        resourceType: descripteur.resourceType,
        resourceId: id,
        summary: `${libelle} restauré(e) depuis la corbeille`,
        createdAt: maintenant,
      });
      const notification = descripteur.apresRestauration?.(contexte, scope, id, maintenant);
      return {
        ressourceSse: descripteur.ressourceSse,
        typeSse: descripteur.typeSseRestauration,
        parentIdSse: descripteur.parentSse(element),
        notification,
      };
    },
    purgerDansTransaction: (scope, id) => {
      const element = descripteur.lireSupprime(scope, id);
      if (element === undefined || !descripteur.supprimerDefinitivement(scope, id)) {
        throw new ErreurHttp(404, descripteur.cleIntrouvable);
      }
      const libelle = descripteur.libelle(element);
      enregistrerActionGroupe(scope, {
        action: 'trash.purged',
        resourceType: descripteur.resourceType,
        resourceId: id,
        summary: `${libelle} supprimé(e) définitivement`,
      });
    },
  };
}

const REGISTRE_CORBEILLE: Readonly<Record<TypeElementCorbeille, EntreeRegistreCorbeille>> = {
  evenement: creerEntreeCorbeille({
    cleIntrouvable: 'evenement.introuvable',
    resourceType: 'event',
    ressourceSse: 'evenement',
    typeSseRestauration: 'evenement.restaure',
    actionRestauration: 'event.restored',
    lireSupprime: lireEvenementSupprime,
    libelle: (e) => `Événement « ${e.title} »`,
    parentSse: () => null,
    restaurer: restaurerEvenement,
    supprimerDefinitivement: supprimerEvenementDefinitivement,
  }),
  liste: creerEntreeCorbeille({
    cleIntrouvable: 'liste.introuvable',
    resourceType: 'shopping_list',
    ressourceSse: 'liste',
    typeSseRestauration: 'liste.restauree',
    actionRestauration: 'list.restored',
    lireSupprime: lireListeSupprimee,
    libelle: (l) => `Liste « ${l.title} »`,
    parentSse: (l) => l.event_id,
    verifierParents: (scope, l) => verifierEvenementParentActif(scope, l.event_id),
    restaurer: restaurerListe,
    supprimerDefinitivement: supprimerListeDefinitivement,
  }),
  article: creerEntreeCorbeille({
    cleIntrouvable: 'article.introuvable',
    resourceType: 'shopping_item',
    ressourceSse: 'article',
    typeSseRestauration: 'article.restaure',
    actionRestauration: 'item.restored',
    lireSupprime: lireArticleSupprime,
    libelle: (a) => `Article « ${a.label} »`,
    parentSse: (a) => a.shopping_list_id,
    verifierParents: (scope, a) => {
      if (lireListe(scope, a.shopping_list_id) === undefined) {
        throw new ErreurHttp(409, 'liste.supprimee');
      }
    },
    restaurer: restaurerArticle,
    supprimerDefinitivement: supprimerArticleDefinitivement,
  }),
  tache: creerEntreeCorbeille({
    cleIntrouvable: 'tache.introuvable',
    resourceType: 'event_task',
    ressourceSse: 'tache',
    typeSseRestauration: 'tache.restauree',
    actionRestauration: 'task.restored',
    lireSupprime: lireTacheSupprimee,
    libelle: (t) => `Tâche « ${t.title} »`,
    parentSse: (t) => t.event_id,
    verifierParents: (scope, t) => verifierEvenementParentActif(scope, t.event_id),
    restaurer: restaurerTache,
    supprimerDefinitivement: supprimerTacheDefinitivement,
  }),
  depense: creerEntreeCorbeille({
    cleIntrouvable: 'depense.introuvable',
    resourceType: 'expense',
    ressourceSse: 'depense',
    typeSseRestauration: 'depense.restauree',
    actionRestauration: 'expense.restored',
    lireSupprime: lireDepenseSupprimee,
    libelle: (d) => `Dépense « ${d.label} »`,
    parentSse: (d) => d.event_id,
    verifierParents: (scope, d) => verifierEvenementFinancierOuvert(scope, d.event_id),
    restaurer: restaurerDepense,
    supprimerDefinitivement: supprimerDepenseDefinitivement,
    apresRestauration: (contexte, scope, id, maintenant) => {
      const restauree = lireDepense(scope, id);
      if (restauree === undefined) throw new ErreurHttp(404, 'depense.introuvable');
      const destinataires = notifierMouvementSolde(contexte, scope, {
        kind: 'expense_added',
        subjectType: 'expense',
        subjectId: id,
        payload: { expense_id: id },
        destinataires: membresConcernes(restauree.payer_membership_id, restauree.shares),
        maintenant,
      });
      return { kind: 'expense_added', destinataires };
    },
  }),
  remboursement: creerEntreeCorbeille({
    cleIntrouvable: 'remboursement.introuvable',
    resourceType: 'settlement',
    ressourceSse: 'remboursement',
    typeSseRestauration: 'remboursement.restaure',
    actionRestauration: 'settlement.restored',
    lireSupprime: lireRemboursementSupprime,
    libelle: () => 'Règlement',
    parentSse: (r) => r.event_id,
    verifierParents: (scope, r) => verifierEvenementFinancierOuvert(scope, r.event_id),
    restaurer: restaurerRemboursement,
    supprimerDefinitivement: supprimerRemboursementDefinitivement,
    apresRestauration: (contexte, scope, id, maintenant) => {
      const restaure = lireRemboursement(scope, id);
      if (restaure === undefined) throw new ErreurHttp(404, 'remboursement.introuvable');
      const kind: 'settlement_created' | 'settlement_confirmed' =
        restaure.confirmed_by_membership_id !== null ? 'settlement_confirmed' : 'settlement_created';
      const destinataires = notifierMouvementSolde(contexte, scope, {
        kind,
        subjectType: 'settlement',
        subjectId: id,
        payload: { settlement_id: id },
        destinataires: new Set([restaure.from_membership_id, restaure.to_membership_id]),
        maintenant,
      });
      return { kind, destinataires };
    },
  }),
  sondage: creerEntreeCorbeille({
    cleIntrouvable: 'sondage.introuvable',
    resourceType: 'date_poll',
    ressourceSse: 'sondage',
    typeSseRestauration: 'sondage.restaure',
    actionRestauration: 'poll.restored',
    lireSupprime: lireSondageSupprime,
    libelle: (s) => `Sondage « ${s.title} »`,
    parentSse: () => null,
    restaurer: restaurerSondage,
    supprimerDefinitivement: supprimerSondageDefinitivement,
  }),
  album: creerEntreeCorbeille({
    cleIntrouvable: 'album.introuvable',
    resourceType: 'album',
    ressourceSse: 'album',
    typeSseRestauration: 'album.restaure',
    actionRestauration: 'album.restored',
    lireSupprime: lireAlbumSupprime,
    libelle: (a) => `Album « ${a.title} »`,
    parentSse: (a) => a.event_id,
    verifierParents: (scope, a) => {
      verifierEvenementParentActif(scope, a.event_id);
      if (a.event_id !== null && lireAlbumParEvenement(scope, a.event_id) !== undefined) {
        throw new ErreurHttp(409, 'album.conflit_evenement');
      }
    },
    restaurer: (scope, id) => {
      try {
        const ok = restaurerAlbum(scope, id);
        if (!ok) throw new ErreurHttp(409, 'album.conflit_evenement');
        return true;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new ErreurHttp(409, 'album.conflit_evenement');
        }
        throw erreur;
      }
    },
    supprimerDefinitivement: supprimerAlbumDefinitivement,
  }),
};

/** Restaure un élément de la corbeille du groupe, vérifie les invariants parents, journalise et notifie après commit. */
export function restaurerElementService(
  contexte: Contexte,
  scope: GroupScope,
  type: TypeElementCorbeille,
  id: string,
): void {
  const maintenant = versInstant(contexte.horloge());
  const resultat = scope.transaction(() =>
    REGISTRE_CORBEILLE[type].restaurerDansTransaction(contexte, scope, id, maintenant),
  );
  if (resultat.notification !== undefined && resultat.notification.destinataires.length > 0) {
    pousserNotificationsWebPush(
      contexte,
      resultat.notification.destinataires,
      libelleNotificationPush(resultat.notification.kind, {}),
    );
  }
  contexte.diffuseur?.diffuser(scope, {
    type: resultat.typeSse,
    ressource: resultat.ressourceSse,
    id,
    parent_id: resultat.parentIdSse,
  });
}

/** Supprime définitivement un élément de la corbeille du groupe (404 s'il n'est pas en corbeille) et trace `trash.purged`. */
export function supprimerDefinitivementService(
  scope: GroupScope,
  type: TypeElementCorbeille,
  id: string,
): void {
  scope.transaction(() => {
    REGISTRE_CORBEILLE[type].purgerDansTransaction(scope, id);
  });
}

const ORDRE_VIDAGE: ReadonlyArray<
  readonly [keyof CorbeilleGroupe, (scope: GroupScope, id: string) => boolean]
> = [
  ['articles', supprimerArticleDefinitivement],
  ['listes', supprimerListeDefinitivement],
  ['taches', supprimerTacheDefinitivement],
  ['depenses', supprimerDepenseDefinitivement],
  ['remboursements', supprimerRemboursementDefinitivement],
  ['albums', supprimerAlbumDefinitivement],
  ['evenements', supprimerEvenementDefinitivement],
  ['sondages', supprimerSondageDefinitivement],
];

/** Supprime définitivement tous les éléments de la corbeille du groupe et trace `trash.emptied` si au moins un a été purgé. */
export function viderCorbeilleService(scope: GroupScope): number {
  return scope.transaction(() => {
    const contenu = listerCorbeilleGroupe(scope);
    let total = 0;
    for (const [cle, purger] of ORDRE_VIDAGE) {
      for (const element of contenu[cle]) {
        if (purger(scope, element.id)) total++;
      }
    }
    if (total > 0) {
      enregistrerActionGroupe(scope, {
        action: 'trash.emptied',
        resourceType: 'group',
        resourceId: scope.groupId,
        summary: `Corbeille vidée (${total} élément${total > 1 ? 's' : ''})`,
      });
    }
    return total;
  });
}

// --- Corbeille des groupes (PorteeUtilisateur) ----------------------------------------------------------

/** Liste les groupes supprimés dont le compte est administrateur actif, avec `expires_at` et `jours_restants`. */
export function listerGroupesSupprimesService(
  contexte: Contexte,
  portee: PorteeUtilisateur,
): GroupeSupprimePublic[] {
  const maintenant = contexte.horloge();
  return mesGroupesSupprimes(portee).map((g) => enrichirExpiration(g, maintenant));
}

/** Restaure un groupe supprimé (si admin actif) et enregistre `group.restored` dans son journal d'activité. */
export function restaurerGroupeService(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  groupId: string,
): void {
  const maintenant = versInstant(contexte.horloge());
  if (!restaurerGroupeAvecJournal(portee, groupId, maintenant)) {
    throw new ErreurHttp(404, 'groupe.introuvable');
  }
}

/** Purge définitivement un groupe déjà en corbeille et toutes ses dépendances (si admin actif). */
export function purgerGroupeDefinitivementService(portee: PorteeUtilisateur, groupId: string): void {
  if (!purgerGroupeDefinitivement(portee, groupId)) {
    throw new ErreurHttp(404, 'groupe.introuvable');
  }
}
