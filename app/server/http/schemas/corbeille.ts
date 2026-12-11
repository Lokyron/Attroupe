import { z } from 'zod';
import type { TypeElementCorbeille } from '../../services/corbeille.js';

// Entrées de /api/groupes/:groupId/corbeille. Objets STRICTS : un champ inattendu est refusé.

const identifiant = z.string().min(1).max(64);

const TYPES_ELEMENT = [
  'evenement',
  'liste',
  'article',
  'tache',
  'depense',
  'remboursement',
  'sondage',
  'album',
] as const satisfies readonly TypeElementCorbeille[];

const schemaTypeElement = z.enum(TYPES_ELEMENT);

/** Corps de `POST /restaurer` : identifie l'élément de corbeille à restaurer par son type et son identifiant. */
export const schemaRestaurationCorbeille = z.strictObject({
  type: schemaTypeElement,
  id: identifiant,
});

/** Paramètre de requête de `DELETE /:elementId?type=…` : type de l'élément à supprimer définitivement. */
export const schemaTypeCorbeilleRequete = z.strictObject({
  type: schemaTypeElement,
});
