import { z } from 'zod';

// Paramètres de requête de GET /api/groupes/:groupId/journal. Objets STRICTS.

export const LIMITE_MAX_JOURNAL = 500;

/** `?limit=…&before=…` : `limit` borné (1..500), `before` accepte un curseur `created_at|id`, un identifiant ou un instant ISO. */
export const schemaRequeteJournal = z.strictObject({
  limit: z.coerce.number().int().min(1).max(LIMITE_MAX_JOURNAL).optional(),
  before: z.string().trim().min(1).max(160).optional(),
});
