import { appeler, booleen, champ, liste, nombre, texte, texteOuNul } from './client';

export interface ReactionMessage {
  readonly emoji: string;
  readonly count: number;
  readonly reacted: boolean;
  readonly authors: readonly string[];
}

export function parserReactions(valeur: unknown): ReactionMessage[] {
  if (valeur === undefined) return [];
  return liste(valeur).map((r) => ({
    emoji: texte(champ(r, 'emoji')),
    count: nombre(champ(r, 'count')),
    reacted: booleen(champ(r, 'reacted')),
    authors: liste(champ(r, 'authors')).map(texte),
  }));
}

export interface Fil {
  id: string;
  event_id: string | null;
  title: string | null;
  kind: 'event' | 'free';
  is_locked: boolean;
  last_message_at: string | null;
  created_by_membership_id: string;
  created_at: string;
  updated_at: string;
  event_title: string | null;
}

export interface ApercuReponseMessage {
  readonly id: string;
  readonly author_name: string;
  readonly body_preview: string;
  readonly deleted: boolean;
}

export function parserApercuReponse(valeur: unknown): ApercuReponseMessage | null {
  if (valeur === null || valeur === undefined) return null;
  return {
    id: texte(champ(valeur, 'id')),
    author_name: texte(champ(valeur, 'author_name')),
    body_preview: texte(champ(valeur, 'body_preview')),
    deleted: booleen(champ(valeur, 'deleted')),
  };
}

export interface PieceJointeMessage {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly size_bytes: number;
  readonly is_image: boolean;
  readonly url: string;
}

export interface PieceJointeEnvoi {
  readonly filename: string;
  readonly mime: string;
  readonly data_base64: string;
}

export function parserPiecesJointes(valeur: unknown): PieceJointeMessage[] {
  if (valeur === undefined || valeur === null) return [];
  return liste(valeur).map((p) => ({
    id: texte(champ(p, 'id')),
    filename: texte(champ(p, 'filename')),
    mime: texte(champ(p, 'mime')),
    size_bytes: nombre(champ(p, 'size_bytes')),
    is_image: booleen(champ(p, 'is_image')),
    url: texte(champ(p, 'url')),
  }));
}

export interface Message {
  id: string;
  thread_id: string;
  author_membership_id: string;
  author_name: string;
  body: string;
  reply_to_message_id: string | null;
  reply_to: ApercuReponseMessage | null;
  created_at: string;
  edited_at: string | null;
  reactions: ReactionMessage[];
  attachments: PieceJointeMessage[];
}

export interface PageMessages {
  messages: Message[];
  suivant: string | null;
  last_read_message_id: string | null;
  last_read_at: string | null;
}

function fil(f: unknown): Fil {
  const kind = champ(f, 'kind');
  if (kind !== 'event' && kind !== 'free') throw new Error('Genre de fil inconnu.');
  return {
    id: texte(champ(f, 'id')),
    event_id: texteOuNul(champ(f, 'event_id')),
    title: texteOuNul(champ(f, 'title')),
    kind,
    is_locked: booleen(champ(f, 'is_locked')),
    last_message_at: texteOuNul(champ(f, 'last_message_at')),
    created_by_membership_id: texte(champ(f, 'created_by_membership_id')),
    created_at: texte(champ(f, 'created_at')),
    updated_at: texte(champ(f, 'updated_at')),
    event_title: texteOuNul(champ(f, 'event_title')),
  };
}

function message(m: unknown): Message {
  return {
    id: texte(champ(m, 'id')),
    thread_id: texte(champ(m, 'thread_id')),
    author_membership_id: texte(champ(m, 'author_membership_id')),
    author_name: texte(champ(m, 'author_name')),
    body: texte(champ(m, 'body')),
    reply_to_message_id: texteOuNul(champ(m, 'reply_to_message_id')),
    reply_to: parserApercuReponse(champ(m, 'reply_to')),
    created_at: texte(champ(m, 'created_at')),
    edited_at: texteOuNul(champ(m, 'edited_at')),
    reactions: parserReactions(champ(m, 'reactions')),
    attachments: parserPiecesJointes(champ(m, 'attachments')),
  };
}

export async function listerFils(groupId: string): Promise<Fil[]> {
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}/fils`);
  return liste(champ(r, 'fils')).map(fil);
}

export async function creerFilLibre(groupId: string, title: string): Promise<Fil> {
  const r = await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/fils`, { title });
  return fil(r);
}

export async function listerMessages(groupId: string, filId: string, avant?: string): Promise<PageMessages> {
  const requete = avant === undefined ? '' : `?avant=${encodeURIComponent(avant)}`;
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}/fils/${encodeURIComponent(filId)}/messages${requete}`);
  return {
    messages: liste(champ(r, 'messages')).map(message),
    suivant: texteOuNul(champ(r, 'suivant')),
    last_read_message_id: texteOuNul(champ(r, 'last_read_message_id')),
    last_read_at: texteOuNul(champ(r, 'last_read_at')),
  };
}

export async function posterMessage(
  groupId: string,
  filId: string,
  body: string,
  replyToMessageId?: string,
  attachments?: readonly PieceJointeEnvoi[],
): Promise<Message> {
  const r = await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/fils/${encodeURIComponent(filId)}/messages`, {
    body,
    ...(replyToMessageId !== undefined ? { reply_to_message_id: replyToMessageId } : {}),
    ...(attachments !== undefined && attachments.length > 0 ? { attachments } : {}),
  });
  return message(r);
}

export async function modifierMessage(groupId: string, filId: string, messageId: string, body: string): Promise<Message> {
  const r = await appeler(
    'PATCH',
    `/api/groupes/${encodeURIComponent(groupId)}/fils/${encodeURIComponent(filId)}/messages/${encodeURIComponent(messageId)}`,
    { body },
  );
  return message(r);
}

export async function supprimerMessage(groupId: string, filId: string, messageId: string): Promise<void> {
  await appeler(
    'DELETE',
    `/api/groupes/${encodeURIComponent(groupId)}/fils/${encodeURIComponent(filId)}/messages/${encodeURIComponent(messageId)}`,
  );
}

export async function basculerReactionMessage(
  groupId: string,
  filId: string,
  messageId: string,
  emoji: string,
): Promise<{ action: 'ajoutee' | 'retiree'; reactions: ReactionMessage[] }> {
  const r = await appeler(
    'POST',
    `/api/groupes/${encodeURIComponent(groupId)}/fils/${encodeURIComponent(filId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    { emoji },
  );
  const action = champ(r, 'action');
  if (action !== 'ajoutee' && action !== 'retiree') throw new Error('Action de réaction inconnue.');
  return {
    action,
    reactions: parserReactions(champ(r, 'reactions')),
  };
}
