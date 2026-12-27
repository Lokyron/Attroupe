import { z } from 'zod';
import { schemaListePiecesJointes } from './piece-jointe.js';

export const schemaCreationFil = z.object({
  title: z.string().trim().min(1).max(200),
});

export const schemaRequeteMessages = z.object({
  avant: z.string().trim().min(1).optional(),
  limite: z.coerce.number().int().min(1).max(100).optional(),
});

export const schemaMessage = z.object({
  body: z.string().trim().min(1).max(8000),
});

export const schemaNouveauMessage = z
  .object({
    body: z.string().trim().max(8000).default(''),
    reply_to_message_id: z.string().trim().min(1).max(128).optional(),
    attachments: schemaListePiecesJointes.optional(),
  })
  .refine((v) => v.body.length > 0 || (v.attachments !== undefined && v.attachments.length > 0), {
    message: 'Le message doit contenir un texte ou au moins une pièce jointe.',
  });
