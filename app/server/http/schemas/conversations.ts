import { z } from 'zod';

export const schemaNouvelleConversationDirecte = z.strictObject({
  recipient_user_id: z.string().trim().min(1).max(128),
});

export const schemaMessageDirect = z.strictObject({
  body: z.string().trim().min(1).max(4000),
  reply_to_message_id: z.string().trim().min(1).max(128).optional(),
});

export const schemaRequeteMessagesDirects = z.strictObject({
  avant: z.string().min(1).max(128).optional(),
  limite: z.coerce.number().int().min(1).max(100).optional(),
});

export const schemaLectureConversation = z.strictObject({
  target_type: z.enum(['thread', 'direct']),
  target_id: z.string().trim().min(1).max(128),
  last_read_message_id: z.string().trim().min(1).max(128).optional(),
});
