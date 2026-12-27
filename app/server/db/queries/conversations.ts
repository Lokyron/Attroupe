import { z } from 'zod';
import { tronquerApercuMessage, type ApercuReponseMessage } from '../../domain/messages.js';
import {
  estMimeImage,
  type PieceJointeDecodee,
  type PieceJointeVue,
} from '../../domain/pieces-jointes.js';
import { regrouperReactions, type ReactionMessage } from '../../domain/reactions.js';
import type { Base } from '../base.js';
import { nouvelIdentifiant } from '../identifiant.js';
import { baseDe, type PorteeUtilisateur } from '../portee-utilisateur.js';
import { preparer } from '../sql.js';
import { urlAvatar } from './avatar.js';
import { mesGroupes } from './transverse.js';

// Messagerie globale (fils de groupes + conversations privées 1-à-1) et suivi de lecture (`conversation_reads`).
// Cloisonnement :
//  - Les fils de groupe ne sont lus que pour les groupes où le compte courant a une appartenance ACTIVE (`mesGroupes(portee)`).
//  - Les conversations directes exigent que le compte courant soit `user_a_id` ou `user_b_id`, et la création exige au moins un
//    groupe actif en commun avec un compte actif.

const ligneLecture = z.object({
  target_type: z.enum(['thread', 'direct']),
  target_id: z.string(),
  last_read_message_id: z.string().nullable(),
  last_read_at: z.string(),
});

export interface EtatLectureConversation {
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
}

const ligneFilBrut = z.object({
  id: z.string(),
  kind: z.enum(['event', 'free']),
  title: z.string().nullable(),
  event_id: z.string().nullable(),
  event_title: z.string().nullable(),
  event_starts_at: z.string().nullable(),
  event_all_day: z.union([z.literal(0), z.literal(1)]).nullable(),
  event_time_zone: z.string().nullable(),
  last_message_at: z.string().nullable(),
  created_at: z.string(),
});

const ligneDernierMessage = z.object({
  body: z.string(),
  author_name: z.string(),
  created_at: z.string(),
});

const ligneConversationDirecte = z.object({
  id: z.string(),
  user_a_id: z.string(),
  user_b_id: z.string(),
  created_at: z.string(),
  last_message_at: z.string().nullable(),
});

const ligneUtilisateur = z.object({
  id: z.string(),
  display_name: z.string(),
  username: z.string(),
  avatar_updated_at: z.string().nullable(),
});

const ligneMessageDirect = z.object({
  id: z.string(),
  conversation_id: z.string(),
  author_user_id: z.string(),
  author_name: z.string(),
  author_avatar_updated_at: z.string().nullable(),
  body: z.string(),
  reply_to_message_id: z.string().nullable(),
  parent_author_name: z.string().nullable(),
  parent_body: z.string().nullable(),
  parent_deleted_at: z.string().nullable(),
  created_at: z.string(),
  edited_at: z.string().nullable(),
});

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
  readonly attachments: readonly PieceJointeVue[];
}

export interface PageMessagesDirects {
  readonly messages: MessageDirect[];
  readonly suivant: string | null;
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
}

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

export interface ConversationDirecteVue {
  readonly type: 'direct';
  readonly id: string;
  readonly conversation_id: string;
  readonly other_user: {
    readonly id: string;
    readonly display_name: string;
    readonly username: string;
    readonly avatar_url: string | null;
  };
  readonly last_message_at: string | null;
  readonly last_message_preview: string | null;
  readonly last_message_author_name: string | null;
  readonly unread_count: number;
  readonly last_read_message_id: string | null;
  readonly last_read_at: string | null;
  readonly created_at: string;
}

export type ConversationGlobaleVue = ConversationFilVue | ConversationDirecteVue;

function apercuMessage(body: string): string {
  const propre = body.replace(/\s+/g, ' ').trim();
  return propre.length > 120 ? `${propre.slice(0, 117)}…` : propre;
}

function versMessageDirect(
  ligne: z.infer<typeof ligneMessageDirect>,
  reactions: readonly ReactionMessage[] = [],
  attachments: readonly PieceJointeVue[] = [],
): MessageDirect {
  const corpsVisible = ligne.body === '\u200B' ? '' : ligne.body;
  const replyTo: ApercuReponseMessage | null =
    ligne.reply_to_message_id === null
      ? null
      : {
          id: ligne.reply_to_message_id,
          author_name: ligne.parent_author_name ?? '',
          body_preview:
            ligne.parent_deleted_at !== null || ligne.parent_body === null
              ? ''
              : tronquerApercuMessage(ligne.parent_body === '\u200B' ? '' : ligne.parent_body),
          deleted: ligne.parent_deleted_at !== null || ligne.parent_body === null,
        };
  return {
    id: ligne.id,
    conversation_id: ligne.conversation_id,
    author_user_id: ligne.author_user_id,
    author_name: ligne.author_name,
    author_avatar_url: urlAvatar(ligne.author_user_id, ligne.author_avatar_updated_at),
    body: corpsVisible,
    reply_to_message_id: ligne.reply_to_message_id,
    reply_to: replyTo,
    created_at: ligne.created_at,
    edited_at: ligne.edited_at,
    reactions,
    attachments,
  };
}

const lignePieceJointeDirecte = z.object({
  id: z.string(),
  message_id: z.string(),
  filename: z.string(),
  mime: z.string(),
  size_bytes: z.number(),
});

function lirePiecesJointesDirectes(
  base: Base,
  conversationId: string,
  messageIds: readonly string[],
): Map<string, PieceJointeVue[]> {
  const carte = new Map<string, PieceJointeVue[]>();
  if (messageIds.length === 0) return carte;
  const placeholders = messageIds.map(() => '?').join(', ');
  const lignes = preparer(
    base,
    `SELECT id, message_id, filename, mime, size_bytes
     FROM direct_message_attachments
     WHERE message_id IN (${placeholders})
     ORDER BY created_at ASC, id ASC`,
  )
    .all(...messageIds)
    .map((l) => lignePieceJointeDirecte.parse(l));

  for (const l of lignes) {
    let liste = carte.get(l.message_id);
    if (liste === undefined) {
      liste = [];
      carte.set(l.message_id, liste);
    }
    liste.push({
      id: l.id,
      filename: l.filename,
      mime: l.mime,
      size_bytes: l.size_bytes,
      is_image: estMimeImage(l.mime),
      url: `/api/moi/conversations/direct/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(l.message_id)}/pieces-jointes/${encodeURIComponent(l.id)}`,
    });
  }
  return carte;
}

const ligneContenuPieceJointeDirecte = z.object({
  filename: z.string(),
  mime: z.string(),
  data: z.instanceof(Buffer),
});

export function lireContenuPieceJointeDirecte(
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  pieceId: string,
): { readonly filename: string; readonly mime: string; readonly data: Buffer } | undefined {
  const ligne = preparer(
    baseDe(portee),
    `SELECT a.filename, a.mime, a.data
     FROM direct_message_attachments AS a
     JOIN direct_messages AS dm ON dm.id = a.message_id
     WHERE a.id = ? AND a.message_id = ? AND dm.conversation_id = ? AND dm.deleted_at IS NULL`,
  ).get(pieceId, messageId, conversationId);
  return ligne === undefined ? undefined : ligneContenuPieceJointeDirecte.parse(ligne);
}

const ligneReactionDirecte = z.object({
  message_id: z.string(),
  emoji: z.string(),
  actor_id: z.string(),
  author_name: z.string(),
});

function lireReactionsMessagesDirects(
  base: Base,
  utilisateurCourantId: string,
  messageIds: readonly string[],
): Map<string, ReactionMessage[]> {
  if (messageIds.length === 0) return new Map();
  const placeholders = messageIds.map(() => '?').join(', ');
  const lignes = preparer(
    base,
    `SELECT r.message_id, r.emoji, r.user_id AS actor_id, u.display_name AS author_name
     FROM direct_message_reactions AS r
     JOIN users AS u ON u.id = r.user_id
     WHERE r.message_id IN (${placeholders})
     ORDER BY r.created_at ASC, r.id ASC`,
  )
    .all(...messageIds)
    .map((l) => ligneReactionDirecte.parse(l));
  return regrouperReactions(lignes, utilisateurCourantId);
}

function genreDirectCoupe(base: Base, userId: string, genre: string): boolean {
  const prefGlobale = preparer(
    base,
    'SELECT muted_kinds FROM notification_preferences WHERE user_id = ? AND group_id = ?',
  ).get(userId, '*') as { muted_kinds: string | null } | undefined;
  if (prefGlobale?.muted_kinds === undefined || prefGlobale.muted_kinds === null) return false;
  try {
    const parsed: unknown = JSON.parse(prefGlobale.muted_kinds);
    return Array.isArray(parsed) && parsed.includes(genre);
  } catch {
    return false;
  }
}

/** Lit l'état de lecture (`last_read_message_id`, `last_read_at`) d'un fil ou d'une conversation directe pour ce compte. */
export function lireLectureConversation(
  portee: PorteeUtilisateur,
  targetType: 'thread' | 'direct',
  targetId: string,
): EtatLectureConversation {
  const lignes = portee.tous<unknown>('conversation_reads', [
    { colonne: 'target_type', operateur: '=', valeur: targetType },
    { colonne: 'target_id', operateur: '=', valeur: targetId },
  ]);
  const premiere = lignes[0];
  if (premiere === undefined) return { last_read_message_id: null, last_read_at: null };
  const parsed = ligneLecture.parse(premiere);
  return { last_read_message_id: parsed.last_read_message_id, last_read_at: parsed.last_read_at };
}

/** Met à jour (ou crée) la ligne `conversation_reads` pour le compte courant. */
export function enregistrerLectureConversation(
  portee: PorteeUtilisateur,
  targetType: 'thread' | 'direct',
  targetId: string,
  lastReadMessageId: string | null,
  maintenant: string,
): EtatLectureConversation {
  return portee.transaction(() => {
    const existante = portee.tous<unknown>('conversation_reads', [
      { colonne: 'target_type', operateur: '=', valeur: targetType },
      { colonne: 'target_id', operateur: '=', valeur: targetId },
    ]);
    let dateLecture = maintenant;
    if (lastReadMessageId !== null) {
      if (targetType === 'direct') {
        const msg = preparer(baseDe(portee), 'SELECT created_at FROM direct_messages WHERE id = ? AND conversation_id = ?').get(
          lastReadMessageId,
          targetId,
        ) as { created_at: string } | undefined;
        if (msg !== undefined && msg.created_at > dateLecture) dateLecture = msg.created_at;
      } else {
        const reqMsg = preparer(baseDe(portee), 'SELECT created_at FROM messages WHERE id = ? AND thread_id = ? AND group_id = ?');
        for (const g of mesGroupes(portee)) {
          const msg = reqMsg.get(lastReadMessageId, targetId, g.group_id) as { created_at: string } | undefined;
          if (msg !== undefined) {
            if (msg.created_at > dateLecture) dateLecture = msg.created_at;
            break;
          }
        }
      }
    }
    if (existante.length > 0) {
      portee.modifierPar(
        'conversation_reads',
        { target_type: targetType, target_id: targetId },
        { last_read_message_id: lastReadMessageId, last_read_at: dateLecture },
      );
    } else {
      portee.inserer('conversation_reads', {
        target_type: targetType,
        target_id: targetId,
        last_read_message_id: lastReadMessageId,
        last_read_at: dateLecture,
      });
    }
    return { last_read_message_id: lastReadMessageId, last_read_at: dateLecture };
  });
}

/** Vérifie qu'un fil non supprimé appartient à un des groupes actifs du compte. */
export function filEstAccessibleAuCompte(portee: PorteeUtilisateur, threadId: string): boolean {
  const base = baseDe(portee);
  const req = preparer(base, 'SELECT 1 FROM threads WHERE id = ? AND group_id = ? AND deleted_at IS NULL');
  for (const g of mesGroupes(portee)) {
    if (req.get(threadId, g.group_id) !== undefined) return true;
  }
  return false;
}

/** Co-membres actifs partageant au moins un groupe actif avec le compte courant, dédupliqués par `user_id`. */
export function listerContactsMessagerie(portee: PorteeUtilisateur): ContactMessagerie[] {
  const base = baseDe(portee);
  const groupes = mesGroupes(portee);
  const parUtilisateur = new Map<
    string,
    {
      id: string;
      display_name: string;
      username: string;
      avatar_url: string | null;
      groupes: Array<{ group_id: string; name: string }>;
    }
  >();
  const req = preparer(
    base,
    `SELECT u.id, u.display_name, u.username, u.avatar_updated_at
     FROM memberships AS m
     JOIN users AS u ON u.id = m.user_id
     WHERE m.group_id = ? AND m.status = 'active' AND u.disabled_at IS NULL AND u.anonymized_at IS NULL
     ORDER BY u.display_name ASC`,
  );
  for (const g of groupes) {
    const lignes = req.all(g.group_id).map((l) => ligneUtilisateur.parse(l));
    for (const u of lignes) {
      if (u.id === portee.userId) continue;
      let entree = parUtilisateur.get(u.id);
      if (entree === undefined) {
        entree = {
          id: u.id,
          display_name: u.display_name,
          username: u.username,
          avatar_url: urlAvatar(u.id, u.avatar_updated_at),
          groupes: [],
        };
        parUtilisateur.set(u.id, entree);
      }
      entree.groupes.push({ group_id: g.group_id, name: g.name });
    }
  }
  return [...parUtilisateur.values()].sort((a, b) => a.display_name.localeCompare(b.display_name, 'fr'));
}

/** Vrai si `otherUserId` est un compte actif qui partage au moins un groupe actif avec le compte courant. */
export function partagentGroupeActif(portee: PorteeUtilisateur, otherUserId: string): boolean {
  if (otherUserId === portee.userId) return false;
  const base = baseDe(portee);
  const actif = preparer(
    base,
    'SELECT 1 FROM users WHERE id = ? AND disabled_at IS NULL AND anonymized_at IS NULL',
  ).get(otherUserId);
  if (actif === undefined) return false;
  const req = preparer(base, "SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ? AND status = 'active'");
  for (const g of mesGroupes(portee)) {
    if (req.get(g.group_id, otherUserId) !== undefined) return true;
  }
  return false;
}

/** Lit une conversation directe par identifiant si et seulement si le compte courant y participe. */
export function lireConversationDirecte(
  portee: PorteeUtilisateur,
  conversationId: string,
): { readonly id: string; readonly user_a_id: string; readonly user_b_id: string; readonly created_at: string; readonly last_message_at: string | null } | undefined {
  const brute = preparer(
    baseDe(portee),
    'SELECT id, user_a_id, user_b_id, created_at, last_message_at FROM direct_conversations WHERE id = ?',
  ).get(conversationId);
  if (brute === undefined) return undefined;
  const conv = ligneConversationDirecte.parse(brute);
  if (conv.user_a_id !== portee.userId && conv.user_b_id !== portee.userId) return undefined;
  return conv;
}

/** Crée ou retrouve la conversation directe canonique entre le compte courant et `recipientUserId`. */
export function creerOuLireConversationDirecte(
  portee: PorteeUtilisateur,
  recipientUserId: string,
  maintenant: string,
): { readonly conversation: ConversationDirecteVue; readonly creee: boolean } {
  const base = baseDe(portee);
  const [userA, userB] = portee.userId < recipientUserId ? [portee.userId, recipientUserId] : [recipientUserId, portee.userId];
  const existante = preparer(
    base,
    'SELECT id, user_a_id, user_b_id, created_at, last_message_at FROM direct_conversations WHERE user_a_id = ? AND user_b_id = ?',
  ).get(userA, userB);

  let conv: z.infer<typeof ligneConversationDirecte>;
  let creee = false;
  if (existante !== undefined) {
    conv = ligneConversationDirecte.parse(existante);
  } else {
    const id = nouvelIdentifiant();
    preparer(
      base,
      'INSERT INTO direct_conversations (id, user_a_id, user_b_id, created_at, last_message_at) VALUES (?, ?, ?, ?, NULL)',
    ).run(id, userA, userB, maintenant);
    conv = { id, user_a_id: userA, user_b_id: userB, created_at: maintenant, last_message_at: null };
    creee = true;
  }

  const lecture = lireLectureConversation(portee, 'direct', conv.id);
  const vue = construireVueConversationDirecte(portee, conv, lecture);
  return { conversation: vue, creee };
}

function construireVueConversationDirecte(
  portee: PorteeUtilisateur,
  conv: z.infer<typeof ligneConversationDirecte>,
  lecture: EtatLectureConversation | undefined,
): ConversationDirecteVue {
  const base = baseDe(portee);
  const otherId = conv.user_a_id === portee.userId ? conv.user_b_id : conv.user_a_id;
  const autreBrut = preparer(base, 'SELECT id, display_name, username, avatar_updated_at FROM users WHERE id = ?').get(otherId);
  const autre =
    autreBrut === undefined
      ? { id: otherId, display_name: '', username: '', avatar_url: null }
      : (() => {
          const u = ligneUtilisateur.parse(autreBrut);
          return { id: u.id, display_name: u.display_name, username: u.username, avatar_url: urlAvatar(u.id, u.avatar_updated_at) };
        })();

  const dernierBrut = preparer(
    base,
    `SELECT dm.body, u.display_name AS author_name, dm.created_at
     FROM direct_messages AS dm
     JOIN users AS u ON u.id = dm.author_user_id
     WHERE dm.conversation_id = ? AND dm.deleted_at IS NULL
     ORDER BY dm.created_at DESC, dm.id DESC
     LIMIT 1`,
  ).get(conv.id);
  const dernier = dernierBrut === undefined ? undefined : ligneDernierMessage.parse(dernierBrut);

  const nonLus =
    lecture?.last_read_at !== undefined && lecture.last_read_at !== null
      ? (preparer(
          base,
          'SELECT count(*) FROM direct_messages WHERE conversation_id = ? AND deleted_at IS NULL AND author_user_id <> ? AND created_at > ?',
        )
          .pluck()
          .get(conv.id, portee.userId, lecture.last_read_at) as number)
      : (preparer(
          base,
          'SELECT count(*) FROM direct_messages WHERE conversation_id = ? AND deleted_at IS NULL AND author_user_id <> ?',
        )
          .pluck()
          .get(conv.id, portee.userId) as number);

  return {
    type: 'direct',
    id: conv.id,
    conversation_id: conv.id,
    other_user: autre,
    last_message_at: conv.last_message_at,
    last_message_preview: dernier === undefined ? null : apercuMessage(dernier.body),
    last_message_author_name: dernier === undefined ? null : dernier.author_name,
    unread_count: nonLus,
    last_read_message_id: lecture?.last_read_message_id ?? null,
    last_read_at: lecture?.last_read_at ?? null,
    created_at: conv.created_at,
  };
}

/** Liste toutes les conversations (fils de groupes actifs + conversations privées 1-à-1) triées par date décroissante. */
export function listerToutesConversations(portee: PorteeUtilisateur): ConversationGlobaleVue[] {
  const base = baseDe(portee);
  const lectures = new Map<string, EtatLectureConversation>();
  for (const brut of portee.tous<unknown>('conversation_reads')) {
    const l = ligneLecture.parse(brut);
    lectures.set(`${l.target_type}:${l.target_id}`, {
      last_read_message_id: l.last_read_message_id,
      last_read_at: l.last_read_at,
    });
  }

  const resultat: ConversationGlobaleVue[] = [];

  // 1. Fils de groupes actifs
  const reqFils = preparer(
    base,
    `SELECT t.id, t.kind, t.title, t.event_id,
            e.title AS event_title, e.starts_at AS event_starts_at, e.all_day AS event_all_day, e.time_zone AS event_time_zone,
            t.last_message_at, t.created_at
     FROM threads AS t
     LEFT JOIN events AS e ON e.id = t.event_id AND e.group_id = t.group_id AND e.deleted_at IS NULL
     WHERE t.group_id = ? AND t.deleted_at IS NULL`,
  );
  const reqMembership = preparer(
    base,
    "SELECT id FROM memberships WHERE group_id = ? AND user_id = ? AND status = 'active'",
  );
  const reqDernierMsgFil = preparer(
    base,
    `SELECT m.body, u.display_name AS author_name, m.created_at
     FROM messages AS m
     JOIN memberships AS mem ON mem.id = m.author_membership_id AND mem.group_id = m.group_id
     JOIN users AS u ON u.id = mem.user_id
     WHERE m.group_id = ? AND m.thread_id = ? AND m.deleted_at IS NULL
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1`,
  );
  const reqNonLusFilSansDate = preparer(
    base,
    'SELECT count(*) FROM messages WHERE group_id = ? AND thread_id = ? AND deleted_at IS NULL AND author_membership_id <> ?',
  );
  const reqNonLusFilAvecDate = preparer(
    base,
    'SELECT count(*) FROM messages WHERE group_id = ? AND thread_id = ? AND deleted_at IS NULL AND author_membership_id <> ? AND created_at > ?',
  );

  for (const g of mesGroupes(portee)) {
    const monMembre = reqMembership.get(g.group_id, portee.userId) as { id: string } | undefined;
    if (monMembre === undefined) continue;
    const fils = reqFils.all(g.group_id).map((l) => ligneFilBrut.parse(l));
    for (const f of fils) {
      const lecture = lectures.get(`thread:${f.id}`);
      const dernierBrut = reqDernierMsgFil.get(g.group_id, f.id);
      const dernier = dernierBrut === undefined ? undefined : ligneDernierMessage.parse(dernierBrut);
      const nonLus =
        lecture?.last_read_at !== undefined && lecture.last_read_at !== null
          ? (reqNonLusFilAvecDate.pluck().get(g.group_id, f.id, monMembre.id, lecture.last_read_at) as number)
          : (reqNonLusFilSansDate.pluck().get(g.group_id, f.id, monMembre.id) as number);

      resultat.push({
        type: 'thread',
        id: f.id,
        thread_id: f.id,
        group_id: g.group_id,
        group_name: g.name,
        kind: f.kind,
        title: f.title,
        event_id: f.event_id,
        event_title: f.event_title,
        event_starts_at: f.event_starts_at,
        event_all_day: f.event_all_day === null ? null : f.event_all_day === 1,
        event_time_zone: f.event_time_zone,
        last_message_at: f.last_message_at,
        last_message_preview: dernier === undefined ? null : apercuMessage(dernier.body),
        last_message_author_name: dernier === undefined ? null : dernier.author_name,
        unread_count: nonLus,
        last_read_message_id: lecture?.last_read_message_id ?? null,
        last_read_at: lecture?.last_read_at ?? null,
        created_at: f.created_at,
      });
    }
  }

  // 2. Conversations directes
  const convsA = preparer(
    base,
    'SELECT id, user_a_id, user_b_id, created_at, last_message_at FROM direct_conversations WHERE user_a_id = ?',
  )
    .all(portee.userId)
    .map((l) => ligneConversationDirecte.parse(l));
  const convsB = preparer(
    base,
    'SELECT id, user_a_id, user_b_id, created_at, last_message_at FROM direct_conversations WHERE user_b_id = ?',
  )
    .all(portee.userId)
    .map((l) => ligneConversationDirecte.parse(l));

  for (const conv of [...convsA, ...convsB]) {
    const lecture = lectures.get(`direct:${conv.id}`);
    resultat.push(construireVueConversationDirecte(portee, conv, lecture));
  }

  return resultat.sort((a, b) => {
    const da = a.last_message_at ?? a.created_at;
    const db = b.last_message_at ?? b.created_at;
    return db < da ? -1 : db > da ? 1 : 0;
  });
}

/** Liste les messages d'une conversation directe, paginés par curseur (`avant`), ordonnés du plus ancien au plus récent. */
export function listerMessagesDirects(
  portee: PorteeUtilisateur,
  conversationId: string,
  avant?: string,
  limite = 50,
): PageMessagesDirects {
  const base = baseDe(portee);
  const plafond = Math.max(1, Math.min(limite, 100));
  let lignes: unknown[];

  if (avant !== undefined && avant.includes('T')) {
    lignes = preparer(
      base,
      `SELECT dm.id, dm.conversation_id, dm.author_user_id, u.display_name AS author_name,
              u.avatar_updated_at AS author_avatar_updated_at, dm.body,
              dm.reply_to_message_id, pu.display_name AS parent_author_name,
              parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
              dm.created_at, dm.edited_at
       FROM direct_messages AS dm
       JOIN users AS u ON u.id = dm.author_user_id
       LEFT JOIN direct_messages AS parent ON parent.id = dm.reply_to_message_id AND parent.conversation_id = dm.conversation_id
       LEFT JOIN users AS pu ON pu.id = parent.author_user_id
       WHERE dm.conversation_id = ? AND dm.deleted_at IS NULL AND dm.created_at < ?
       ORDER BY dm.created_at DESC, dm.id DESC
       LIMIT ?`,
    ).all(conversationId, avant, plafond + 1);
  } else if (avant !== undefined) {
    lignes = preparer(
      base,
      `SELECT dm.id, dm.conversation_id, dm.author_user_id, u.display_name AS author_name,
              u.avatar_updated_at AS author_avatar_updated_at, dm.body,
              dm.reply_to_message_id, pu.display_name AS parent_author_name,
              parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
              dm.created_at, dm.edited_at
       FROM direct_messages AS dm
       JOIN users AS u ON u.id = dm.author_user_id
       LEFT JOIN direct_messages AS parent ON parent.id = dm.reply_to_message_id AND parent.conversation_id = dm.conversation_id
       LEFT JOIN users AS pu ON pu.id = parent.author_user_id
       WHERE dm.conversation_id = ? AND dm.deleted_at IS NULL AND dm.id < ?
       ORDER BY dm.created_at DESC, dm.id DESC
       LIMIT ?`,
    ).all(conversationId, avant, plafond + 1);
  } else {
    lignes = preparer(
      base,
      `SELECT dm.id, dm.conversation_id, dm.author_user_id, u.display_name AS author_name,
              u.avatar_updated_at AS author_avatar_updated_at, dm.body,
              dm.reply_to_message_id, pu.display_name AS parent_author_name,
              parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
              dm.created_at, dm.edited_at
       FROM direct_messages AS dm
       JOIN users AS u ON u.id = dm.author_user_id
       LEFT JOIN direct_messages AS parent ON parent.id = dm.reply_to_message_id AND parent.conversation_id = dm.conversation_id
       LEFT JOIN users AS pu ON pu.id = parent.author_user_id
       WHERE dm.conversation_id = ? AND dm.deleted_at IS NULL
       ORDER BY dm.created_at DESC, dm.id DESC
       LIMIT ?`,
    ).all(conversationId, plafond + 1);
  }

  const aSuite = lignes.length > plafond;
  const bruts = (aSuite ? lignes.slice(0, plafond) : lignes).map((l) => ligneMessageDirect.parse(l)).reverse();
  const ids = bruts.map((m) => m.id);
  const reactionsParMessage = lireReactionsMessagesDirects(base, portee.userId, ids);
  const piecesParMessage = lirePiecesJointesDirectes(base, conversationId, ids);
  const page = bruts.map((m) =>
    versMessageDirect(m, reactionsParMessage.get(m.id) ?? [], piecesParMessage.get(m.id) ?? []),
  );
  const premier = page[0];
  const lecture = lireLectureConversation(portee, 'direct', conversationId);
  return {
    messages: page,
    suivant: aSuite && premier !== undefined ? premier.id : null,
    last_read_message_id: lecture.last_read_message_id,
    last_read_at: lecture.last_read_at,
  };
}

export function lireMessageDirect(portee: PorteeUtilisateur, conversationId: string, messageId: string): MessageDirect | undefined {
  const brute = preparer(
    baseDe(portee),
    `SELECT dm.id, dm.conversation_id, dm.author_user_id, u.display_name AS author_name,
            u.avatar_updated_at AS author_avatar_updated_at, dm.body,
            dm.reply_to_message_id, pu.display_name AS parent_author_name,
            parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
            dm.created_at, dm.edited_at
     FROM direct_messages AS dm
     JOIN users AS u ON u.id = dm.author_user_id
     LEFT JOIN direct_messages AS parent ON parent.id = dm.reply_to_message_id AND parent.conversation_id = dm.conversation_id
     LEFT JOIN users AS pu ON pu.id = parent.author_user_id
     WHERE dm.conversation_id = ? AND dm.id = ? AND dm.deleted_at IS NULL`,
  ).get(conversationId, messageId);
  if (brute === undefined) return undefined;
  const parsed = ligneMessageDirect.parse(brute);
  const base = baseDe(portee);
  const reactions = lireReactionsMessagesDirects(base, portee.userId, [parsed.id]).get(parsed.id) ?? [];
  const pieces = lirePiecesJointesDirectes(base, conversationId, [parsed.id]).get(parsed.id) ?? [];
  return versMessageDirect(parsed, reactions, pieces);
}

export function creerMessageDirect(
  portee: PorteeUtilisateur,
  conversationId: string,
  otherUserId: string,
  body: string,
  maintenant: string,
  replyToMessageId?: string,
  attachments: readonly PieceJointeDecodee[] = [],
): MessageDirect {
  const base = baseDe(portee);
  return portee.transaction(() => {
    const id = nouvelIdentifiant();
    const corpsStocke = body === '' && attachments.length > 0 ? '\u200B' : body;
    preparer(
      base,
      'INSERT INTO direct_messages (id, conversation_id, author_user_id, body, reply_to_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, conversationId, portee.userId, corpsStocke, replyToMessageId ?? null, maintenant);
    for (const pj of attachments) {
      preparer(
        base,
        'INSERT INTO direct_message_attachments (id, message_id, filename, mime, size_bytes, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(nouvelIdentifiant(), id, pj.filename, pj.mime, pj.size_bytes, pj.data, maintenant);
    }
    preparer(base, 'UPDATE direct_conversations SET last_message_at = ? WHERE id = ?').run(maintenant, conversationId);

    const auteurLigne = preparer(base, 'SELECT display_name FROM users WHERE id = ?').get(portee.userId) as
      | { display_name: string }
      | undefined;
    const authorName = auteurLigne?.display_name ?? '';
    const preview = apercuMessage(body);

    // Vérifie que le destinataire n'a pas coupé 'direct_message_posted' dans ses préférences globales '*'
    if (!genreDirectCoupe(base, otherUserId, 'direct_message_posted')) {
      preparer(
        base,
        `INSERT INTO notifications (id, user_id, group_id, kind, subject_type, subject_id, payload_json, created_at, email_queued_at)
         VALUES (?, ?, NULL, 'direct_message_posted', 'direct_message', ?, ?, ?, NULL)`,
      ).run(
        nouvelIdentifiant(),
        otherUserId,
        id,
        JSON.stringify({ conversation_id: conversationId, author_name: authorName, preview }),
        maintenant,
      );
    }

    const msg = lireMessageDirect(portee, conversationId, id);
    if (msg === undefined) throw new Error('Message direct introuvable après insertion.');
    return msg;
  });
}

export function modifierMessageDirect(
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  body: string,
  maintenant: string,
): MessageDirect | undefined {
  const res = preparer(
    baseDe(portee),
    'UPDATE direct_messages SET body = ?, edited_at = ? WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL',
  ).run(body, maintenant, messageId, conversationId);
  if (res.changes === 0) return undefined;
  return lireMessageDirect(portee, conversationId, messageId);
}

export function supprimerMessageDirect(
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  maintenant: string,
): boolean {
  const base = baseDe(portee);
  const res = preparer(
    base,
    "UPDATE direct_messages SET deleted_at = ?, body = '' WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
  ).run(maintenant, messageId, conversationId);
  if (res.changes > 0) {
    preparer(base, 'DELETE FROM direct_message_attachments WHERE message_id = ?').run(messageId);
  }
  return res.changes > 0;
}

/** Ajoute ou retire une réaction emoji du compte courant sur un message direct et notifie l'auteur si pertinent. */
export function basculerReactionMessageDirect(
  portee: PorteeUtilisateur,
  conversationId: string,
  messageId: string,
  authorUserId: string,
  emoji: string,
  maintenant: string,
): { readonly action: 'ajoutee' | 'retiree'; readonly reactions: ReactionMessage[]; readonly notifie: boolean; readonly actorName: string } {
  const base = baseDe(portee);
  return portee.transaction(() => {
    const existant = preparer(
      base,
      'SELECT id FROM direct_message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?',
    ).get(messageId, portee.userId, emoji);

    let action: 'ajoutee' | 'retiree';
    if (existant !== undefined) {
      const { id } = z.object({ id: z.string() }).parse(existant);
      preparer(base, 'DELETE FROM direct_message_reactions WHERE id = ? AND user_id = ?').run(id, portee.userId);
      action = 'retiree';
    } else {
      preparer(
        base,
        'INSERT INTO direct_message_reactions (id, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(nouvelIdentifiant(), messageId, portee.userId, emoji, maintenant);
      action = 'ajoutee';
    }

    let actorName = '';
    let notifie = false;
    if (action === 'ajoutee' && authorUserId !== portee.userId) {
      const auteurLigne = preparer(base, 'SELECT display_name FROM users WHERE id = ?').get(portee.userId) as
        | { display_name: string }
        | undefined;
      actorName = auteurLigne?.display_name ?? '';
      if (!genreDirectCoupe(base, authorUserId, 'direct_message_reaction')) {
        preparer(
          base,
          `INSERT INTO notifications (id, user_id, group_id, kind, subject_type, subject_id, payload_json, created_at, email_queued_at)
           VALUES (?, ?, NULL, 'direct_message_reaction', 'direct_message', ?, ?, ?, NULL)`,
        ).run(
          nouvelIdentifiant(),
          authorUserId,
          messageId,
          JSON.stringify({ conversation_id: conversationId, message_id: messageId, emoji, author_name: actorName }),
          maintenant,
        );
        notifie = true;
      }
    }

    return {
      action,
      reactions: lireReactionsMessagesDirects(base, portee.userId, [messageId]).get(messageId) ?? [],
      notifie,
      actorName,
    };
  });
}
