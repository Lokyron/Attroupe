import { z } from 'zod';
import { MAX_PIECES_JOINTES_PAR_MESSAGE, MIMES_PIECES_JOINTES } from '../../domain/pieces-jointes.js';

export const schemaPieceJointe = z.strictObject({
  filename: z.string().trim().min(1).max(255),
  mime: z.enum(MIMES_PIECES_JOINTES),
  data_base64: z.string().min(1),
});

export const schemaListePiecesJointes = z.array(schemaPieceJointe).max(MAX_PIECES_JOINTES_PAR_MESSAGE);
