import { appeler, booleen, champ, liste, nombre, texte, texteOuNul } from './client';
import {
  parserApercuReponse,
  parserPiecesJointes,
  parserReactions,
  type ApercuReponseMessage,
  type PieceJointeEnvoi,
  type PieceJointeMessage,
  type ReactionMessage,
} from './fils';

export interface ContactMessagerie {
  readonly id: string;
  readonly display_name: string;
  readonly username: string;
  readonly avatar_url: string | null;
  readonly groupes: ReadonlyArray<{ readonly group_id: string; readonly name: string }>;
}

export interface ConversationFilVue {
  readonly type: 'thread';
  readonly id: string;
  readonly thread_id: string;
  readonly group_id: string;
  readonly group_name: string;
  readonly kind: 'event' | 'free';
  readonly title: string | null;
  readonly event_id: string | null;
  readonly event_title: string | null;
  readonly event_starts_at: string | null;
  readonly event_all_day: boolean | null;
  readonly event_time_zone: string | null;
  readonly last_message_at: string | null;
  readonly last_message_preview: string | null;
  readonly last_message_author_name: string | null;
  readonly unread_count: number;
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
  readonly created_at: string;
}

export interface AutreUtilisateur {
  readonly id: string;
  readonly display_name: string;
  readonly username: string;
  readonly avatar_url: string | null;
}

export interface ConversationDirecteVue {
  readonly type: 'direct';
  readonly id: string;
  readonly conversation_id: string;
  readonly other_user: AutreUtilisateur;
  readonly last_message_at: string | null;
  readonly last_message_preview: string | null;
  readonly last_message_author_name: string | null;
  readonly unread_count: number;
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
  readonly created_at: string;
}

export type ConversationGlobaleVue = ConversationFilVue | ConversationDirecteVue;

export interface MessageDirect {
  readonly id: string;
  readonly conversation_id: string;
  readonly author_user_id: string;
  readonly author_name: string;
  readonly author_avatar_url: string | null;
  readonly body: string;
  readonly reply_to_message_id: string | null;
  readonly reply_to: ApercuReponseMessage | null;
  readonly created_at: string;
  readonly edited_at: string | null;
  readonly reactions: readonly ReactionMessage[];
  readonly attachments: readonly PieceJointeMessage[];
}

export interface PageMessagesDirects {
  readonly messages: MessageDirect[];
  readonly suivant: string | null;
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
}

export interface EtatLectureConversation {
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
}

function booleenOuNul(valeur: unknown): boolean | null {
  return valeur === null ? null : booleen(valeur);
}

function autreUtilisateur(u: unknown): AutreUtilisateur {
  return {
    id: texte(champ(u, 'id')),
    display_name: texte(champ(u, 'display_name')),
    username: texte(champ(u, 'username')),
    avatar_url: texteOuNul(champ(u, 'avatar_url')),
  };
}

function conversationDirecte(c: unknown): ConversationDirecteVue {
  return {
    type: 'direct',
    id: texte(champ(c, 'id')),
    conversation_id: texte(champ(c, 'conversation_id')),
    other_user: autreUtilisateur(champ(c, 'other_user')),
    last_message_at: texteOuNul(champ(c, 'last_message_at')),
    last_message_preview: texteOuNul(champ(c, 'last_message_preview')),
    last_message_author_name: texteOuNul(champ(c, 'last_message_author_name')),
    unread_count: nombre(champ(c, 'unread_count')),
    last_read_message_id: texteOuNul(champ(c, 'last_read_message_id')),
    last_read_at: texteOuNul(champ(c, 'last_read_at')),
    created_at: texte(champ(c, 'created_at')),
  };
}

function conversationGlobale(c: unknown): ConversationGlobaleVue {
  const type = champ(c, 'type');
  if (type === 'direct') return conversationDirecte(c);
  if (type !== 'thread') throw new Error('Type de conversation inconnu.');
  const kind = champ(c, 'kind');
  if (kind !== 'event' && kind !== 'free') throw new Error('Genre de fil inconnu.');
  return {
    type: 'thread',
    id: texte(champ(c, 'id')),
    thread_id: texte(champ(c, 'thread_id')),
    group_id: texte(champ(c, 'group_id')),
    group_name: texte(champ(c, 'group_name')),
    kind,
    title: texteOuNul(champ(c, 'title')),
    event_id: texteOuNul(champ(c, 'event_id')),
    event_title: texteOuNul(champ(c, 'event_title')),
    event_starts_at: texteOuNul(champ(c, 'event_starts_at')),
    event_all_day: booleenOuNul(champ(c, 'event_all_day')),
    event_time_zone: texteOuNul(champ(c, 'event_time_zone')),
    last_message_at: texteOuNul(champ(c, 'last_message_at')),
    last_message_preview: texteOuNul(champ(c, 'last_message_preview')),
    last_message_author_name: texteOuNul(champ(c, 'last_message_author_name')),
    unread_count: nombre(champ(c, 'unread_count')),
    last_read_message_id: texteOuNul(champ(c, 'last_read_message_id')),
    last_read_at: texteOuNul(champ(c, 'last_read_at')),
    created_at: texte(champ(c, 'created_at')),
  };
}

function contact(c: unknown): ContactMessagerie {
  return {
    id: texte(champ(c, 'id')),
    display_name: texte(champ(c, 'display_name')),
    username: texte(champ(c, 'username')),
    avatar_url: texteOuNul(champ(c, 'avatar_url')),
    groupes: liste(champ(c, 'groupes')).map((g) => ({
      group_id: texte(champ(g, 'group_id')),
      name: texte(champ(g, 'name')),
    })),
  };
}

function messageDirect(m: unknown): MessageDirect {
  return {
    id: texte(champ(m, 'id')),
    conversation_id: texte(champ(m, 'conversation_id')),
    author_user_id: texte(champ(m, 'author_user_id')),
    author_name: texte(champ(m, 'author_name')),
    author_avatar_url: texteOuNul(champ(m, 'author_avatar_url')),
    body: texte(champ(m, 'body')),
    reply_to_message_id: texteOuNul(champ(m, 'reply_to_message_id')),
    reply_to: parserApercuReponse(champ(m, 'reply_to')),
    created_at: texte(champ(m, 'created_at')),
    edited_at: texteOuNul(champ(m, 'edited_at')),
    reactions: parserReactions(champ(m, 'reactions')),
    attachments: parserPiecesJointes(champ(m, 'attachments')),
  };
}

export async function listerConversations(): Promise<ConversationGlobaleVue[]> {
  const r = await appeler('GET', '/api/moi/conversations');
  return liste(champ(r, 'conversations')).map(conversationGlobale);
}

export async function listerContactsMessagerie(): Promise<ContactMessagerie[]> {
  const r = await appeler('GET', '/api/moi/conversations/contacts');
  return liste(champ(r, 'contacts')).map(contact);
}

export async function ouvrirConversationDirecte(recipientUserId: string): Promise<ConversationDirecteVue> {
  const r = await appeler('POST', '/api/moi/conversations/direct', { recipient_user_id: recipientUserId });
  return conversationDirecte(r);
}

export async function listerMessagesDirects(
  conversationId: string,
  avant?: string,
  limite?: number,
): Promise<PageMessagesDirects> {
  const params = new URLSearchParams();
  if (avant !== undefined) params.set('avant', avant);
  if (limite !== undefined) params.set('limite', String(limite));
  const q = params.toString();
  const suffixe = q === '' ? '' : `?${q}`;
  const r = await appeler(
    'GET',
    `/api/moi/conversations/direct/${encodeURIComponent(conversationId)}/messages${suffixe}`,
  );
  return {
    messages: liste(champ(r, 'messages')).map(messageDirect),
    suivant: texteOuNul(champ(r, 'suivant')),
    last_read_message_id: texteOuNul(champ(r, 'last_read_message_id')),
    last_read_at: texteOuNul(champ(r, 'last_read_at')),
  };
}

export async function posterMessageDirect(
  conversationId: string,
  body: string,
  replyToMessageId?: string,
  attachments?: readonly PieceJointeEnvoi[],
): Promise<MessageDirect> {
  const r = await appeler('POST', `/api/moi/conversations/direct/${encodeURIComponent(conversationId)}/messages`, {
    body,
    ...(replyToMessageId !== undefined ? { reply_to_message_id: replyToMessageId } : {}),
    ...(attachments !== undefined && attachments.length > 0 ? { attachments } : {}),
  });
  return messageDirect(r);
}

export async function modifierMessageDirect(
  conversationId: string,
  messageId: string,
  body: string,
): Promise<MessageDirect> {
  const r = await appeler(
    'PATCH',
    `/api/moi/conversations/direct/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { body },
  );
  return messageDirect(r);
}

export async function supprimerMessageDirect(conversationId: string, messageId: string): Promise<void> {
  await appeler(
    'DELETE',
    `/api/moi/conversations/direct/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
  );
}

export async function basculerReactionMessageDirect(
  conversationId: string,
  messageId: string,
  emoji: string,
): Promise<{ action: 'ajoutee' | 'retiree'; reactions: ReactionMessage[] }> {
  const r = await appeler(
    'POST',
    `/api/moi/conversations/direct/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    { emoji },
  );
  const action = champ(r, 'action');
  if (action !== 'ajoutee' && action !== 'retiree') throw new Error('Action de réaction inconnue.');
  return {
    action,
    reactions: parserReactions(champ(r, 'reactions')),
  };
}

export async function marquerConversationLue(
  targetType: 'thread' | 'direct',
  targetId: string,
  lastReadMessageId?: string,
): Promise<EtatLectureConversation> {
  const r = await appeler('POST', '/api/moi/conversations/lecture', {
    target_type: targetType,
    target_id: targetId,
    ...(lastReadMessageId !== undefined ? { last_read_message_id: lastReadMessageId } : {}),
  });
  return {
    last_read_message_id: texteOuNul(champ(r, 'last_read_message_id')),
    last_read_at: texteOuNul(champ(r, 'last_read_at')),
  };
}
