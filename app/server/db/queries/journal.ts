import { z } from 'zod';
import type { Base } from '../base.js';
import { nouvelIdentifiant } from '../identifiant.js';
import { instantUtc } from '../moteur.js';
import { baseDeScope, type GroupScope } from '../scope.js';
import { preparer } from '../sql.js';

// Journal d'activité d'un groupe (`group_audit_logs`, migration 0014).
// Soumis au cloisonnement structurel : `enregistrerActionGroupe` et `listerJournalGroupe` passent par
// un `GroupScope` ; `enregistrerActionSysteme` est réservée aux tâches de fond (purge automatique).

const ligneJournal = z.object({
  id: z.string(),
  actor_membership_id: z.string().nullable(),
  actor_display_name: z.string().nullable(),
  action: z.string(),
  resource_type: z.string(),
  resource_id: z.string().nullable(),
  summary: z.string(),
  created_at: z.string(),
});

export type JournalEntree = z.infer<typeof ligneJournal>;

export interface EntreeJournal {
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId?: string | null | undefined;
  readonly summary: string;
  readonly createdAt?: string | undefined;
}

export interface OptionsJournalGroupe {
  readonly limit?: number | undefined;
  readonly before?: string | undefined;
}

const DEFAUT_LIMITE = 50;
const MAX_LIMITE = 500;

const SELECT_JOURNAL = `SELECT l.id AS id, l.actor_membership_id AS actor_membership_id, u.display_name AS actor_display_name,
       l.action AS action, l.resource_type AS resource_type, l.resource_id AS resource_id,
       l.summary AS summary, l.created_at AS created_at
     FROM group_audit_logs AS l
     LEFT JOIN memberships AS m ON m.id = l.actor_membership_id AND m.group_id = l.group_id
     LEFT JOIN users AS u ON u.id = m.user_id`;

const ligneCurseur = z.object({ created_at: z.string() });

/** Enregistre une action effectuée par le membre du scope dans le journal du groupe. */
export function enregistrerActionGroupe(scope: GroupScope, entree: EntreeJournal): void {
  scope.inserer('group_audit_logs', {
    actor_membership_id: scope.membershipId,
    action: entree.action,
    resource_type: entree.resourceType,
    resource_id: entree.resourceId ?? null,
    summary: entree.summary,
    ...(entree.createdAt !== undefined ? { created_at: entree.createdAt } : {}),
  });
}

/**
 * Enregistre une action système (sans auteur membre, ex. purge automatique de la corbeille).
 * Réservée aux tâches de fond ; la garde du SQL brut vérifie l'insertion avec `group_id`.
 */
export function enregistrerActionSysteme(base: Base, groupId: string, entree: EntreeJournal): void {
  const creeLe = entree.createdAt ?? instantUtc();
  preparer(
    base,
    `INSERT INTO group_audit_logs (id, group_id, actor_membership_id, action, resource_type, resource_id, summary, created_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`,
  ).run(
    nouvelIdentifiant(),
    groupId,
    entree.action,
    entree.resourceType,
    entree.resourceId ?? null,
    entree.summary,
    creeLe,
  );
}

/**
 * Liste les entrées du journal du groupe, les plus récentes d'abord (`created_at DESC, id DESC`).
 * `before` accepte un curseur `created_at|id`, un identifiant d'entrée existante ou un instant ISO (`T`).
 */
export function listerJournalGroupe(scope: GroupScope, options?: OptionsJournalGroupe): JournalEntree[] {
  const base = baseDeScope(scope);
  const limite = Math.max(1, Math.min(Math.trunc(options?.limit ?? DEFAUT_LIMITE), MAX_LIMITE));
  const before = options?.before;

  if (before === undefined) {
    return preparer(
      base,
      `${SELECT_JOURNAL}
       WHERE l.group_id = ?
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ?`,
    )
      .all(scope.groupId, limite)
      .map((ligne) => ligneJournal.parse(ligne));
  }

  let avantDate: string;
  let avantId: string;

  if (before.includes('|')) {
    const sep = before.indexOf('|');
    avantDate = before.slice(0, sep);
    avantId = before.slice(sep + 1);
  } else if (!before.includes('T')) {
    const ref = preparer(base, 'SELECT created_at FROM group_audit_logs WHERE id = ? AND group_id = ?').get(before, scope.groupId);
    if (ref === undefined) {
      return preparer(
        base,
        `${SELECT_JOURNAL}
         WHERE l.group_id = ? AND l.id < ?
         ORDER BY l.created_at DESC, l.id DESC
         LIMIT ?`,
      )
        .all(scope.groupId, before, limite)
        .map((ligne) => ligneJournal.parse(ligne));
    }
    avantDate = ligneCurseur.parse(ref).created_at;
    avantId = before;
  } else {
    return preparer(
      base,
      `${SELECT_JOURNAL}
       WHERE l.group_id = ? AND l.created_at < ?
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ?`,
    )
      .all(scope.groupId, before, limite)
      .map((ligne) => ligneJournal.parse(ligne));
  }

  // La garde du SQL brut interdit `OR` : la pagination sur (created_at, id) se fait en deux lectures sans disjonction.
  const memeDate = preparer(
    base,
    `${SELECT_JOURNAL}
     WHERE l.group_id = ? AND l.created_at = ? AND l.id < ?
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ?`,
  )
    .all(scope.groupId, avantDate, avantId, limite)
    .map((ligne) => ligneJournal.parse(ligne));

  if (memeDate.length >= limite) return memeDate;

  const plusAnciennes = preparer(
    base,
    `${SELECT_JOURNAL}
     WHERE l.group_id = ? AND l.created_at < ?
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ?`,
  )
    .all(scope.groupId, avantDate, limite - memeDate.length)
    .map((ligne) => ligneJournal.parse(ligne));

  return [...memeDate, ...plusAnciennes];
}
