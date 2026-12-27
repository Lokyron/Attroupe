import type { PorteeUtilisateur } from '../db/portee-utilisateur.js';
import {
  basculerReactionMessageDirect,
  creerMessageDirect,
  creerOuLireConversationDirecte,
  enregistrerLectureConversation,
  filEstAccessibleAuCompte,
  lireContenuPieceJointeDirecte,
  lireConversationDirecte,
  lireMessageDirect,
  listerContactsMessagerie,
  listerMessagesDirects,
  listerToutesConversations,
  modifierMessageDirect,
  partagentGroupeActif,
  supprimerMessageDirect,
  type ContactMessagerie,
  type ConversationDirecteVue,
  type ConversationGlobaleVue,
  type EtatLectureConversation,
  type MessageDirect,
  type PageMessagesDirects,
} from '../db/queries/conversations.js';
import { marquerNotificationsParSujetLues } from '../db/queries/notifications.js';
import { versInstant } from '../domain/instant.js';
import { modificationAutoriseeDansDelai } from '../domain/messages.js';
import {
  validerPieceJointe,
  type PieceJointeDecodee,
  type PieceJointeEntree,
} from '../domain/pieces-jointes.js';
import type { ReactionMessage } from '../domain/reactions.js';
import type { Contexte } from '../http/contexte.js';
import { ErreurHttp } from '../http/erreurs.js';
import { libelleNotificationPush, pousserNotificationsWebPush } from './notifications.js';

export function listerMesConversations(portee: PorteeUtilisateur): ConversationGlobaleVue[] {
  return listerToutesConversations(portee);
}

export function listerMesContactsMessagerie(portee: PorteeUtilisateur): ContactMessagerie[] {
  return listerContactsMessagerie(portee);
}

export function ouvrirConversationDirecte(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  recipientUserId: string,
): { readonly conversation: ConversationDirecteVue; readonly creee: boolean } {
  if (recipientUserId === portee.userId) {
    throw new ErreurHttp(400, 'conversation.destinataire_invalide');
  }
  if (!partagentGroupeActif(portee, recipientUserId)) {
    throw new ErreurHttp(404, 'utilisateur.introuvable');
  }
  const maintenant = versInstant(contexte.horloge());
  return creerOuLireConversationDirecte(portee, recipientUserId, maintenant);
}

export function listerMessagesConversationDirecte(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  conversationId: string,
  avant?: string,
  limite?: number,
): PageMessagesDirects {
  const conv = lireConversationDirecte(portee, conversationId);
  if (conv === undefined) throw new ErreurHttp(404, 'conversation.introuvable');
  const page = listerMessagesDirects(portee, conversationId, avant, limite);
  if (avant === undefined) {
    marquerNotificationsParSujetLues(portee, { conversationId }, versInstant(contexte.horloge()));
  }
  return page;
}

export function posterMessageConversationDirecte(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  conversationId: string,
  body: string,
  replyToMessageId?: string,
  attachments: readonly PieceJointeEntree[] = [],
): MessageDirect {
  const conv = lireConversationDirecte(portee, conversationId);
  if (conv === undefined) throw new ErreurHttp(404, 'conversation.introuvable');
  if (replyToMessageId !== undefined && lireMessageDirect(portee, conversationId, replyToMessageId) === undefined) {
    throw new ErreurHttp(404, 'message.introuvable');
  }
  const piecesValidees: PieceJointeDecodee[] = [];
  for (const entree of attachments) {
    const res = validerPieceJointe(entree);
    if (res === 'trop_volumineux') throw new ErreurHttp(413, 'piece_jointe.trop_volumineuse');
    if (res === 'invalide') throw new ErreurHttp(400, 'piece_jointe.invalide');
    piecesValidees.push(res);
  }
  const otherUserId = conv.user_a_id === portee.userId ? conv.user_b_id : conv.user_a_id;
  const maintenant = versInstant(contexte.horloge());
  const message = creerMessageDirect(
    portee,
    conversationId,
    otherUserId,
    body,
    maintenant,
    replyToMessageId,
    piecesValidees,
  );
  pousserNotificationsWebPush(
    contexte,
    [
      {
        compteId: otherUserId,
        titre: 'Message privé',
        lien: `/#/messages?direct=${encodeURIComponent(conversationId)}`,
        tag: `direct:${conversationId}`,
      },
    ],
    libelleNotificationPush('direct_message_posted', { author_name: message.author_name }),
  );
  return message;
}

export function modifierMessageConversationDirecte(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  body: string,
): MessageDirect {
  const conv = lireConversationDirecte(portee, conversationId);
  if (conv === undefined) throw new ErreurHttp(404, 'conversation.introuvable');
  const existant = lireMessageDirect(portee, conversationId, messageId);
  if (existant === undefined) throw new ErreurHttp(404, 'message.introuvable');
  if (existant.author_user_id !== portee.userId) throw new ErreurHttp(403, 'droit.message_requis');
  const maintenant = versInstant(contexte.horloge());
  if (!modificationAutoriseeDansDelai(existant.created_at, maintenant)) {
    throw new ErreurHttp(409, 'message.delai_modification_depasse');
  }
  const modifie = modifierMessageDirect(portee, conversationId, messageId, body, maintenant);
  if (modifie === undefined) throw new ErreurHttp(404, 'message.introuvable');
  return modifie;
}

export function supprimerMessageConversationDirecte(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
): void {
  const conv = lireConversationDirecte(portee, conversationId);
  if (conv === undefined) throw new ErreurHttp(404, 'conversation.introuvable');
  const existant = lireMessageDirect(portee, conversationId, messageId);
  if (existant === undefined) throw new ErreurHttp(404, 'message.introuvable');
  if (existant.author_user_id !== portee.userId) throw new ErreurHttp(403, 'droit.message_requis');
  if (!supprimerMessageDirect(portee, conversationId, messageId, versInstant(contexte.horloge()))) {
    throw new ErreurHttp(404, 'message.introuvable');
  }
}

export function basculerReactionMessageConversationDirecte(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  emoji: string,
): { readonly action: 'ajoutee' | 'retiree'; readonly reactions: ReactionMessage[] } {
  const conv = lireConversationDirecte(portee, conversationId);
  if (conv === undefined) throw new ErreurHttp(404, 'conversation.introuvable');
  const existant = lireMessageDirect(portee, conversationId, messageId);
  if (existant === undefined) throw new ErreurHttp(404, 'message.introuvable');

  const maintenant = versInstant(contexte.horloge());
  const { action, reactions, notifie, actorName } = basculerReactionMessageDirect(
    portee,
    conversationId,
    messageId,
    existant.author_user_id,
    emoji,
    maintenant,
  );

  if (notifie) {
    pousserNotificationsWebPush(
      contexte,
      [
        {
          compteId: existant.author_user_id,
          titre: 'Message privé',
          lien: `/#/messages?direct=${encodeURIComponent(conversationId)}`,
          tag: `direct:${conversationId}`,
        },
      ],
      libelleNotificationPush('direct_message_reaction', { author_name: actorName, emoji }),
    );
  }

  return { action, reactions };
}

export function recupererPieceJointeDirecte(
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  pieceId: string,
): { readonly filename: string; readonly mime: string; readonly data: Buffer } {
  if (lireConversationDirecte(portee, conversationId) === undefined) {
    throw new ErreurHttp(404, 'conversation.introuvable');
  }
  if (lireMessageDirect(portee, conversationId, messageId) === undefined) {
    throw new ErreurHttp(404, 'message.introuvable');
  }
  const piece = lireContenuPieceJointeDirecte(portee, conversationId, messageId, pieceId);
  if (piece === undefined) throw new ErreurHttp(404, 'piece_jointe.introuvable');
  return piece;
}

export function marquerConversationLue(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  targetType: 'thread' | 'direct',
  targetId: string,
  lastReadMessageId?: string,
): EtatLectureConversation {
  if (targetType === 'thread') {
    if (!filEstAccessibleAuCompte(portee, targetId)) {
      throw new ErreurHttp(404, 'fil.introuvable');
    }
  } else {
    if (lireConversationDirecte(portee, targetId) === undefined) {
      throw new ErreurHttp(404, 'conversation.introuvable');
    }
  }
  const maintenant = versInstant(contexte.horloge());
  const etat = enregistrerLectureConversation(portee, targetType, targetId, lastReadMessageId ?? null, maintenant);
  marquerNotificationsParSujetLues(
    portee,
    targetType === 'thread' ? { threadId: targetId } : { conversationId: targetId },
    maintenant,
  );
  return etat;
}
