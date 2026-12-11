import {
  listerJournalGroupe,
  type JournalEntree,
  type OptionsJournalGroupe,
} from '../db/queries/journal.js';
import type { GroupScope } from '../db/scope.js';

// Cas d'usage du journal d'activité par groupe (`group_audit_logs`, migration 0014).
// Le cloisonnement est porté par le `GroupScope` : aucune donnée d'un autre groupe n'est accessible.

/** Entrée du journal d'activité telle que l'API l'expose. */
export type EntreeJournalPublic = JournalEntree;

export type { OptionsJournalGroupe };

/** Liste les entrées du journal du groupe, les plus récentes d'abord, paginées par curseur `before`. */
export function listerJournalService(
  scope: GroupScope,
  options?: OptionsJournalGroupe,
): EntreeJournalPublic[] {
  return listerJournalGroupe(scope, options);
}
