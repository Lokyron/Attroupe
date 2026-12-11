import { z } from 'zod';
import type { Base } from '../base.js';
import { instantUtc } from '../moteur.js';
import { baseDeScope, type GroupScope, type TableAvecId, type TableSupprimable } from '../scope.js';
import { executerEnTransaction, preparer } from '../sql.js';
import { listerIdsGroupes } from './transverse.js';

// Corbeille par groupe (suppression douce, restauration et suppression définitive) et purge automatique.
// Toutes les opérations de groupe passent par `GroupScope` ; la purge planifiée `purgerCorbeilleGroupe`
// parcourt les groupes via `listerIdsGroupes` (transverse.ts) puis exécute des requêtes cloisonnées par `group_id = ?`.

const ORDRE_CORBEILLE = [
  { colonne: 'deleted_at', sens: 'DESC' as const },
  { colonne: 'id', sens: 'DESC' as const },
] as const;

const ligneEvenementSupprime = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  location_name: z.string().nullable(),
  location_address: z.string().nullable(),
  location_lat: z.number().nullable(),
  location_lon: z.number().nullable(),
  all_day: z.union([z.literal(0), z.literal(1)]),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  time_zone: z.string(),
  arrival_note: z.string().nullable(),
  host_membership_id: z.string().nullable(),
  currency_code: z.string().nullable(),
  capacity: z.number().nullable(),
  status: z.enum(['draft', 'published', 'cancelled']),
  source_date_poll_id: z.string().nullable(),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type EvenementSupprime = z.infer<typeof ligneEvenementSupprime>;

const ligneListeSupprimee = z.object({
  id: z.string(),
  event_id: z.string().nullable(),
  title: z.string(),
  kind: z.enum(['courses', 'affaires', 'taches']),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type ListeSupprimee = z.infer<typeof ligneListeSupprimee>;

const ligneArticleSupprime = z.object({
  id: z.string(),
  shopping_list_id: z.string(),
  label: z.string(),
  quantity: z.string().nullable(),
  claimed_by_membership_id: z.string().nullable(),
  claimed_at: z.string().nullable(),
  is_done: z.union([z.literal(0), z.literal(1)]),
  done_at: z.string().nullable(),
  position: z.number().int(),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type ArticleSupprime = z.infer<typeof ligneArticleSupprime>;

const ligneTacheSupprimee = z.object({
  id: z.string(),
  event_id: z.string().nullable(),
  title: z.string(),
  details: z.string().nullable(),
  assignee_membership_id: z.string().nullable(),
  due_at: z.string().nullable(),
  status: z.enum(['todo', 'doing', 'done', 'dropped']),
  done_at: z.string().nullable(),
  position: z.number().int(),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type TacheSupprimee = z.infer<typeof ligneTacheSupprimee>;

const ligneDepenseSupprimee = z.object({
  id: z.string(),
  event_id: z.string().nullable(),
  label: z.string(),
  spent_on: z.string(),
  payer_membership_id: z.string(),
  amount_minor: z.number().int(),
  currency_code: z.string(),
  target_currency_code: z.string(),
  rate_ppm: z.number().int(),
  rate_source: z.enum(['identity', 'manual', 'provider']),
  rate_fetched_at: z.string().nullable(),
  amount_target_minor: z.number().int(),
  split_mode: z.enum(['equal', 'weights', 'exact']),
  note: z.string().nullable(),
  receipt_path: z.string().nullable(),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type DepenseSupprimee = z.infer<typeof ligneDepenseSupprimee>;

const ligneRemboursementSupprime = z.object({
  id: z.string(),
  event_id: z.string().nullable(),
  from_membership_id: z.string(),
  to_membership_id: z.string(),
  amount_minor: z.number().int(),
  currency_code: z.string(),
  target_currency_code: z.string(),
  rate_ppm: z.number().int(),
  amount_target_minor: z.number().int(),
  settled_on: z.string(),
  method_note: z.string().nullable(),
  recorded_by_membership_id: z.string(),
  confirmed_by_membership_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type RemboursementSupprime = z.infer<typeof ligneRemboursementSupprime>;

const ligneSondageSupprime = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status: z.enum(['open', 'closed', 'converted', 'cancelled']),
  closes_at: z.string().nullable(),
  resulting_event_id: z.string().nullable(),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type SondageSupprime = z.infer<typeof ligneSondageSupprime>;

const ligneAlbumSupprime = z.object({
  id: z.string(),
  group_id: z.string(),
  event_id: z.string().nullable(),
  title: z.string(),
  immich_album_id: z.string(),
  cover_immich_asset_id: z.string().nullable(),
  asset_count: z.number(),
  last_synced_at: z.string().nullable(),
  sync_status: z.enum(['ok', 'pending', 'error', 'orphan']),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string(),
});

export type AlbumSupprime = z.infer<typeof ligneAlbumSupprime>;

export interface CorbeilleGroupe {
  readonly evenements: EvenementSupprime[];
  readonly listes: ListeSupprimee[];
  readonly articles: ArticleSupprime[];
  readonly taches: TacheSupprimee[];
  readonly depenses: DepenseSupprimee[];
  readonly remboursements: RemboursementSupprime[];
  readonly sondages: SondageSupprime[];
  readonly albums: AlbumSupprime[];
}

function lireTableSupprimee<T>(
  scope: GroupScope,
  table: TableSupprimable & TableAvecId,
  id: string,
  schema: z.ZodType<T>,
): T | undefined {
  const ligne = scope.unSupprime<unknown>(table, id);
  return ligne === undefined ? undefined : schema.parse(ligne);
}

function listerTableSupprimee<T>(
  scope: GroupScope,
  table: TableSupprimable,
  schema: z.ZodType<T>,
): T[] {
  return scope
    .tousSupprimes<unknown>(table, [], { ordre: ORDRE_CORBEILLE })
    .map((ligne) => schema.parse(ligne));
}

export function lireEvenementSupprime(scope: GroupScope, id: string): EvenementSupprime | undefined {
  return lireTableSupprimee(scope, 'events', id, ligneEvenementSupprime);
}

export function lireListeSupprimee(scope: GroupScope, id: string): ListeSupprimee | undefined {
  return lireTableSupprimee(scope, 'shopping_lists', id, ligneListeSupprimee);
}

export function lireArticleSupprime(scope: GroupScope, id: string): ArticleSupprime | undefined {
  return lireTableSupprimee(scope, 'shopping_items', id, ligneArticleSupprime);
}

export function lireTacheSupprimee(scope: GroupScope, id: string): TacheSupprimee | undefined {
  return lireTableSupprimee(scope, 'event_tasks', id, ligneTacheSupprimee);
}

export function lireDepenseSupprimee(scope: GroupScope, id: string): DepenseSupprimee | undefined {
  return lireTableSupprimee(scope, 'expenses', id, ligneDepenseSupprimee);
}

export function lireRemboursementSupprime(scope: GroupScope, id: string): RemboursementSupprime | undefined {
  return lireTableSupprimee(scope, 'settlements', id, ligneRemboursementSupprime);
}

export function lireSondageSupprime(scope: GroupScope, id: string): SondageSupprime | undefined {
  return lireTableSupprimee(scope, 'date_polls', id, ligneSondageSupprime);
}

export function lireAlbumSupprime(scope: GroupScope, id: string): AlbumSupprime | undefined {
  return lireTableSupprimee(scope, 'albums', id, ligneAlbumSupprime);
}

export function listerEvenementsSupprimes(scope: GroupScope): EvenementSupprime[] {
  return listerTableSupprimee(scope, 'events', ligneEvenementSupprime);
}

export function listerListesSupprimees(scope: GroupScope): ListeSupprimee[] {
  return listerTableSupprimee(scope, 'shopping_lists', ligneListeSupprimee);
}

export function listerArticlesSupprimes(scope: GroupScope): ArticleSupprime[] {
  return listerTableSupprimee(scope, 'shopping_items', ligneArticleSupprime);
}

export function listerTachesSupprimees(scope: GroupScope): TacheSupprimee[] {
  return listerTableSupprimee(scope, 'event_tasks', ligneTacheSupprimee);
}

export function listerDepensesSupprimees(scope: GroupScope): DepenseSupprimee[] {
  return listerTableSupprimee(scope, 'expenses', ligneDepenseSupprimee);
}

export function listerRemboursementsSupprimes(scope: GroupScope): RemboursementSupprime[] {
  return listerTableSupprimee(scope, 'settlements', ligneRemboursementSupprime);
}

export function listerSondagesSupprimes(scope: GroupScope): SondageSupprime[] {
  return listerTableSupprimee(scope, 'date_polls', ligneSondageSupprime);
}

export function listerAlbumsSupprimes(scope: GroupScope): AlbumSupprime[] {
  return listerTableSupprimee(scope, 'albums', ligneAlbumSupprime);
}

/** Liste tous les éléments présents dans la corbeille du groupe, classés par type. */
export function listerCorbeilleGroupe(scope: GroupScope): CorbeilleGroupe {
  return {
    evenements: listerEvenementsSupprimes(scope),
    listes: listerListesSupprimees(scope),
    articles: listerArticlesSupprimes(scope),
    taches: listerTachesSupprimees(scope),
    depenses: listerDepensesSupprimees(scope),
    remboursements: listerRemboursementsSupprimes(scope),
    sondages: listerSondagesSupprimes(scope),
    albums: listerAlbumsSupprimes(scope),
  };
}

// --- Restauration ---------------------------------------------------------------------------------------

export function restaurerEvenement(scope: GroupScope, evenementId: string): boolean {
  return scope.transaction(() => {
    const ev = scope.unSupprime<{ id: string; deleted_at: string }>('events', evenementId);
    if (ev === undefined) return false;
    if (!scope.restaurer('events', evenementId)) return false;
    // Si le fil de l'événement avait été supprimé au même instant que lui, on le restaure s'il n'y a pas déjà un fil actif.
    const filsActifs = scope.tous('threads', [
      { colonne: 'event_id', operateur: '=', valeur: evenementId },
      { colonne: 'kind', operateur: '=', valeur: 'event' },
    ]);
    if (filsActifs.length === 0) {
      preparer(
        baseDeScope(scope),
        "UPDATE threads SET deleted_at = NULL, updated_at = ? WHERE event_id = ? AND group_id = ? AND kind = 'event' AND deleted_at = ?",
      ).run(instantUtc(), evenementId, scope.groupId, ev.deleted_at);
    }
    return true;
  });
}

/**
 * Restaure une liste et uniquement les articles supprimés exactement au même instant qu'elle
 * (un article supprimé individuellement plus tôt reste dans la corbeille).
 */
export function restaurerListe(scope: GroupScope, listeId: string): boolean {
  return scope.transaction(() => {
    const liste = scope.unSupprime<{ id: string; deleted_at: string }>('shopping_lists', listeId);
    if (liste === undefined) return false;
    if (!scope.restaurer('shopping_lists', listeId)) return false;
    preparer(
      baseDeScope(scope),
      'UPDATE shopping_items SET deleted_at = NULL, updated_at = ? WHERE shopping_list_id = ? AND group_id = ? AND deleted_at = ?',
    ).run(instantUtc(), listeId, scope.groupId, liste.deleted_at);
    return true;
  });
}

/** Restaure un article uniquement si sa liste parente est active (`deleted_at IS NULL`). */
export function restaurerArticle(scope: GroupScope, articleId: string): boolean {
  return scope.transaction(() => {
    const article = scope.unSupprime<{ id: string; shopping_list_id: string }>('shopping_items', articleId);
    if (article === undefined) return false;
    if (scope.un('shopping_lists', article.shopping_list_id) === undefined) return false;
    return scope.restaurer('shopping_items', articleId);
  });
}

export function restaurerTache(scope: GroupScope, tacheId: string): boolean {
  return scope.restaurer('event_tasks', tacheId);
}

export function restaurerDepense(scope: GroupScope, depenseId: string): boolean {
  return scope.restaurer('expenses', depenseId);
}

export function restaurerRemboursement(scope: GroupScope, remboursementId: string): boolean {
  return scope.restaurer('settlements', remboursementId);
}

export function restaurerSondage(scope: GroupScope, sondageId: string): boolean {
  return scope.restaurer('date_polls', sondageId);
}

/** Restaure un album s'il n'entre pas en conflit d'unicité avec un album actif sur le même événement. */
export function restaurerAlbum(scope: GroupScope, albumId: string): boolean {
  return scope.transaction(() => {
    const album = scope.unSupprime<{ id: string; event_id: string | null }>('albums', albumId);
    if (album === undefined) return false;
    if (album.event_id !== null) {
      const dejaActif = scope.tous('albums', [{ colonne: 'event_id', operateur: '=', valeur: album.event_id }]);
      if (dejaActif.length > 0) return false;
    }
    return scope.restaurer('albums', albumId);
  });
}

// --- Suppression définitive (respect strict des clés étrangères composites) -----------------------------

const ligneId = z.object({ id: z.string() });

function existeDansCorbeille(base: Base, table: TableCorbeille, groupId: string, id: string): boolean {
  return (
    preparer(base, `SELECT 1 FROM ${table} WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL`).get(id, groupId) !==
    undefined
  );
}

function purgerEvenementParId(base: Base, groupId: string, evenementId: string): boolean {
  if (!existeDansCorbeille(base, 'events', groupId, evenementId)) return false;

  const fils = preparer(base, 'SELECT id FROM threads WHERE event_id = ? AND group_id = ?')
    .all(evenementId, groupId)
    .map((ligne) => ligneId.parse(ligne).id);
  for (const filId of fils) {
    preparer(base, 'UPDATE messages SET reply_to_message_id = NULL WHERE thread_id = ? AND group_id = ?').run(filId, groupId);
    preparer(base, 'DELETE FROM messages WHERE thread_id = ? AND group_id = ?').run(filId, groupId);
  }
  preparer(base, 'DELETE FROM threads WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'DELETE FROM event_organizers WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'DELETE FROM event_attendances WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'DELETE FROM expense_closures WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);

  // Ressources autonomes rattachées facultativement : on rompt le lien sans perdre ni listes ni historique financier.
  preparer(base, 'UPDATE shopping_lists SET event_id = NULL WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'UPDATE event_tasks SET event_id = NULL WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'UPDATE expenses SET event_id = NULL WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'UPDATE settlements SET event_id = NULL WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'UPDATE albums SET event_id = NULL WHERE event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'UPDATE date_polls SET resulting_event_id = NULL WHERE resulting_event_id = ? AND group_id = ?').run(evenementId, groupId);
  preparer(base, 'UPDATE events SET recurrence_parent_id = NULL, occurrence_date = NULL WHERE recurrence_parent_id = ? AND group_id = ?').run(
    evenementId,
    groupId,
  );

  return preparer(base, 'DELETE FROM events WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(evenementId, groupId).changes > 0;
}

function purgerListeParId(base: Base, groupId: string, listeId: string): boolean {
  if (!existeDansCorbeille(base, 'shopping_lists', groupId, listeId)) return false;
  preparer(base, 'DELETE FROM shopping_items WHERE shopping_list_id = ? AND group_id = ?').run(listeId, groupId);
  return preparer(base, 'DELETE FROM shopping_lists WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(listeId, groupId).changes > 0;
}

function purgerArticleParId(base: Base, groupId: string, articleId: string): boolean {
  return preparer(base, 'DELETE FROM shopping_items WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(articleId, groupId).changes > 0;
}

function purgerTacheParId(base: Base, groupId: string, tacheId: string): boolean {
  return preparer(base, 'DELETE FROM event_tasks WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(tacheId, groupId).changes > 0;
}

function purgerDepenseParId(base: Base, groupId: string, depenseId: string): boolean {
  if (!existeDansCorbeille(base, 'expenses', groupId, depenseId)) return false;
  preparer(base, 'DELETE FROM expense_shares WHERE expense_id = ? AND group_id = ?').run(depenseId, groupId);
  return preparer(base, 'DELETE FROM expenses WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(depenseId, groupId).changes > 0;
}

function purgerRemboursementParId(base: Base, groupId: string, remboursementId: string): boolean {
  return preparer(base, 'DELETE FROM settlements WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(remboursementId, groupId).changes > 0;
}

function purgerSondageParId(base: Base, groupId: string, sondageId: string): boolean {
  if (!existeDansCorbeille(base, 'date_polls', groupId, sondageId)) return false;
  preparer(base, 'UPDATE events SET source_date_poll_id = NULL WHERE source_date_poll_id = ? AND group_id = ?').run(sondageId, groupId);
  const options = preparer(base, 'SELECT id FROM date_poll_options WHERE date_poll_id = ? AND group_id = ?')
    .all(sondageId, groupId)
    .map((ligne) => ligneId.parse(ligne).id);
  for (const optionId of options) {
    preparer(base, 'DELETE FROM date_poll_votes WHERE date_poll_option_id = ? AND group_id = ?').run(optionId, groupId);
  }
  preparer(base, 'DELETE FROM date_poll_options WHERE date_poll_id = ? AND group_id = ?').run(sondageId, groupId);
  return preparer(base, 'DELETE FROM date_polls WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(sondageId, groupId).changes > 0;
}

function purgerAlbumParId(base: Base, groupId: string, albumId: string): boolean {
  if (!existeDansCorbeille(base, 'albums', groupId, albumId)) return false;
  preparer(base, 'DELETE FROM album_assets WHERE album_id = ? AND group_id = ?').run(albumId, groupId);
  return preparer(base, 'DELETE FROM albums WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(albumId, groupId).changes > 0;
}

export function supprimerEvenementDefinitivement(scope: GroupScope, evenementId: string): boolean {
  return scope.transaction(() => purgerEvenementParId(baseDeScope(scope), scope.groupId, evenementId));
}

export function supprimerListeDefinitivement(scope: GroupScope, listeId: string): boolean {
  return scope.transaction(() => purgerListeParId(baseDeScope(scope), scope.groupId, listeId));
}

export function supprimerArticleDefinitivement(scope: GroupScope, articleId: string): boolean {
  return scope.supprimerDefinitivement('shopping_items', articleId);
}

export function supprimerTacheDefinitivement(scope: GroupScope, tacheId: string): boolean {
  return scope.supprimerDefinitivement('event_tasks', tacheId);
}

export function supprimerDepenseDefinitivement(scope: GroupScope, depenseId: string): boolean {
  return scope.transaction(() => purgerDepenseParId(baseDeScope(scope), scope.groupId, depenseId));
}

export function supprimerRemboursementDefinitivement(scope: GroupScope, remboursementId: string): boolean {
  return scope.supprimerDefinitivement('settlements', remboursementId);
}

export function supprimerSondageDefinitivement(scope: GroupScope, sondageId: string): boolean {
  return scope.transaction(() => purgerSondageParId(baseDeScope(scope), scope.groupId, sondageId));
}

export function supprimerAlbumDefinitivement(scope: GroupScope, albumId: string): boolean {
  return scope.transaction(() => purgerAlbumParId(baseDeScope(scope), scope.groupId, albumId));
}

// --- Purge automatique (tâche de fond, rétention 30 jours) ---------------------------------------------

type TableCorbeille =
  | 'shopping_items'
  | 'shopping_lists'
  | 'event_tasks'
  | 'expenses'
  | 'settlements'
  | 'albums'
  | 'events'
  | 'date_polls';

const PURGEURS: ReadonlyArray<readonly [TableCorbeille, (base: Base, groupId: string, id: string) => boolean]> = [
  ['shopping_items', purgerArticleParId],
  ['shopping_lists', purgerListeParId],
  ['event_tasks', purgerTacheParId],
  ['expenses', purgerDepenseParId],
  ['settlements', purgerRemboursementParId],
  ['albums', purgerAlbumParId],
  ['events', purgerEvenementParId],
  ['date_polls', purgerSondageParId],
];

function idsExpires(base: Base, table: TableCorbeille, groupId: string, avant: string): string[] {
  return preparer(base, `SELECT id FROM ${table} WHERE group_id = ? AND deleted_at < ?`)
    .all(groupId, avant)
    .map((ligne) => ligneId.parse(ligne).id);
}

/**
 * Supprime définitivement les éléments de corbeille de tous les groupes dont `deleted_at < avant`.
 * Renvoie le nombre total d'éléments purgés (et notifie facultativement par groupe si > 0).
 */
export function purgerCorbeilleGroupe(
  base: Base,
  avant: string,
  surPurgeGroupe?: (groupId: string, nombrePurges: number) => void,
): number {
  const groupeIds = listerIdsGroupes(base);
  return executerEnTransaction(base, () => {
    let total = 0;
    for (const groupId of groupeIds) {
      let dansGroupe = 0;
      for (const [table, purger] of PURGEURS) {
        for (const id of idsExpires(base, table, groupId, avant)) {
          if (purger(base, groupId, id)) dansGroupe++;
        }
      }
      if (dansGroupe > 0) {
        total += dansGroupe;
        surPurgeGroupe?.(groupId, dansGroupe);
      }
    }
    return total;
  });
}
