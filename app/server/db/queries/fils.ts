import { z } from 'zod';
import { tronquerApercuMessage, type ApercuReponseMessage } from '../../domain/messages.js';
import {
  estMimeImage,
  type PieceJointeDecodee,
  type PieceJointeVue,
} from '../../domain/pieces-jointes.js';
import { regrouperReactions, type ReactionMessage } from '../../domain/reactions.js';
import { baseDeScope, type GroupScope } from '../scope.js';
import { preparer } from '../sql.js';

// Fils de discussion et messages d'un groupe (modèle §3.9). Tout passe par le GroupScope :
// un fil ou un message d'un autre groupe est invisible (undefined → 404).

const ligneFil = z.object({
  id: z.string(),
  event_id: z.string().nullable(),
  title: z.string().nullable(),
  kind: z.enum(['event', 'free']),
  is_locked: z.union([z.literal(0), z.literal(1)]).transform((v) => v === 1),
  last_message_at: z.string().nullable(),
  created_by_membership_id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  event_title: z.string().nullable().optional().default(null),
});

export type Fil = z.infer<typeof ligneFil>;

const ligneMessage = z.object({
  id: z.string(),
  thread_id: z.string(),
  author_membership_id: z.string(),
  author_name: z.string(),
  body: z.string(),
  reply_to_message_id: z.string().nullable(),
  parent_author_name: z.string().nullable(),
  parent_body: z.string().nullable(),
  parent_deleted_at: z.string().nullable(),
  created_at: z.string(),
  edited_at: z.string().nullable(),
});

export type Message = {
  readonly id: string;
  readonly thread_id: string;
  readonly author_membership_id: string;
  readonly author_name: string;
  readonly body: string;
  readonly reply_to_message_id: string | null;
  readonly reply_to: ApercuReponseMessage | null;
  readonly created_at: string;
  readonly edited_at: string | null;
  readonly reactions: readonly ReactionMessage[];
  readonly attachments: readonly PieceJointeVue[];
};

function versMessage(
  ligne: z.infer<typeof ligneMessage>,
  reactions: readonly ReactionMessage[] = [],
  attachments: readonly PieceJointeVue[] = [],
): Message {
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
    thread_id: ligne.thread_id,
    author_membership_id: ligne.author_membership_id,
    author_name: ligne.author_name,
    body: corpsVisible,
    reply_to_message_id: ligne.reply_to_message_id,
    reply_to: replyTo,
    created_at: ligne.created_at,
    edited_at: ligne.edited_at,
    reactions,
    attachments,
  };
}

const lignePieceJointe = z.object({
  id: z.string(),
  message_id: z.string(),
  filename: z.string(),
  mime: z.string(),
  size_bytes: z.number(),
});

/** Charge les métadonnées des pièces jointes pour une liste de messages du fil. */
export function lirePiecesJointesMessages(
  scope: GroupScope,
  filId: string,
  messageIds: readonly string[],
): Map<string, PieceJointeVue[]> {
  const carte = new Map<string, PieceJointeVue[]>();
  if (messageIds.length === 0) return carte;
  const placeholders = messageIds.map(() => '?').join(', ');
  const lignes = preparer(
    baseDeScope(scope),
    `SELECT id, message_id, filename, mime, size_bytes
     FROM message_attachments
     WHERE group_id = ? AND message_id IN (${placeholders})
     ORDER BY created_at ASC, id ASC`,
  )
    .all(scope.groupId, ...messageIds)
    .map((l) => lignePieceJointe.parse(l));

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
      url: `/api/groupes/${encodeURIComponent(scope.groupId)}/fils/${encodeURIComponent(filId)}/messages/${encodeURIComponent(l.message_id)}/pieces-jointes/${encodeURIComponent(l.id)}`,
    });
  }
  return carte;
}

const ligneContenuPieceJointe = z.object({
  filename: z.string(),
  mime: z.string(),
  data: z.instanceof(Buffer),
});

/** Lit le contenu binaire d'une pièce jointe d'un message non supprimé du fil. */
export function lireContenuPieceJointeMessage(
  scope: GroupScope,
  filId: string,
  messageId: string,
  pieceId: string,
): { readonly filename: string; readonly mime: string; readonly data: Buffer } | undefined {
  const ligne = preparer(
    baseDeScope(scope),
    `SELECT a.filename, a.mime, a.data
     FROM message_attachments AS a
     JOIN messages AS m ON m.id = a.message_id AND m.group_id = a.group_id
     WHERE a.group_id = ? AND a.id = ? AND a.message_id = ? AND m.thread_id = ? AND m.deleted_at IS NULL`,
  ).get(scope.groupId, pieceId, messageId, filId);
  return ligne === undefined ? undefined : ligneContenuPieceJointe.parse(ligne);
}

const ligneReaction = z.object({
  message_id: z.string(),
  emoji: z.string(),
  actor_id: z.string(),
  author_name: z.string(),
});

/** Charge les réactions agrégées pour une liste de messages du groupe. */
export function lireReactionsMessages(
  scope: GroupScope,
  messageIds: readonly string[],
): Map<string, ReactionMessage[]> {
  if (messageIds.length === 0) return new Map();
  const placeholders = messageIds.map(() => '?').join(', ');
  const lignes = preparer(
    baseDeScope(scope),
    `SELECT r.message_id, r.emoji, r.membership_id AS actor_id, u.display_name AS author_name
     FROM message_reactions AS r
     JOIN memberships AS mem ON mem.id = r.membership_id AND mem.group_id = r.group_id
     JOIN users AS u ON u.id = mem.user_id
     WHERE r.group_id = ? AND r.message_id IN (${placeholders})
     ORDER BY r.created_at ASC, r.id ASC`,
  )
    .all(scope.groupId, ...messageIds)
    .map((l) => ligneReaction.parse(l));
  return regrouperReactions(lignes, scope.membershipId);
}

export interface PageMessages {
  readonly messages: Message[];
  readonly suivant: string | null;
}

/** Fils non supprimés du groupe, triés par dernière activité décroissante. */
export function listerFils(scope: GroupScope): Fil[] {
  return preparer(
    baseDeScope(scope),
    `SELECT t.id, t.event_id, t.title, t.kind, t.is_locked, t.last_message_at,
            t.created_by_membership_id, t.created_at, t.updated_at,
            e.title AS event_title
     FROM threads AS t
     LEFT JOIN events AS e ON e.id = t.event_id AND e.group_id = t.group_id AND e.deleted_at IS NULL
     WHERE t.group_id = ? AND t.deleted_at IS NULL
     ORDER BY COALESCE(t.last_message_at, t.created_at) DESC, t.id DESC`,
  )
    .all(scope.groupId)
    .map((ligne) => ligneFil.parse(ligne));
}

/** Un fil du groupe, ou `undefined` s'il n'existe pas dans ce groupe. */
export function lireFil(scope: GroupScope, filId: string): Fil | undefined {
  const brut = scope.un<Record<string, unknown>>('threads', filId);
  if (brut === undefined) return undefined;
  return ligneFil.parse(brut);
}

/** Crée un fil de discussion libre (`kind = 'free'`) dans le groupe. */
export function creerFilLibre(scope: GroupScope, title: string): Fil {
  const id = scope.inserer('threads', { kind: 'free', event_id: null, title });
  const cree = lireFil(scope, id);
  if (cree === undefined) throw new Error('Fil introuvable après insertion.');
  return cree;
}

/**
 * Messages d'un fil, paginés par curseur (`avant`), ordonnés du plus ancien au plus récent dans la page.
 * `suivant` contient l'identifiant du message le plus ancien de la page s'il existe une page précédente.
 */
export function listerMessages(scope: GroupScope, filId: string, avant?: string, limite = 50): PageMessages {
  const base = baseDeScope(scope);
  const plafond = Math.max(1, Math.min(limite, 100));
  let lignes: unknown[];

  if (avant !== undefined && avant.includes('T')) {
    lignes = preparer(
      base,
      `SELECT m.id, m.thread_id, m.author_membership_id, u.display_name AS author_name,
              m.body, m.reply_to_message_id, pu.display_name AS parent_author_name,
              parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
              m.created_at, m.edited_at
       FROM messages AS m
       JOIN memberships AS mem ON mem.id = m.author_membership_id AND mem.group_id = m.group_id
       JOIN users AS u ON u.id = mem.user_id
       LEFT JOIN messages AS parent ON parent.id = m.reply_to_message_id AND parent.group_id = m.group_id AND parent.thread_id = m.thread_id
       LEFT JOIN memberships AS pmem ON pmem.id = parent.author_membership_id AND pmem.group_id = parent.group_id
       LEFT JOIN users AS pu ON pu.id = pmem.user_id
       WHERE m.group_id = ? AND m.thread_id = ? AND m.deleted_at IS NULL AND m.created_at < ?
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ?`,
    ).all(scope.groupId, filId, avant, plafond + 1);
  } else if (avant !== undefined) {
    lignes = preparer(
      base,
      `SELECT m.id, m.thread_id, m.author_membership_id, u.display_name AS author_name,
              m.body, m.reply_to_message_id, pu.display_name AS parent_author_name,
              parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
              m.created_at, m.edited_at
       FROM messages AS m
       JOIN memberships AS mem ON mem.id = m.author_membership_id AND mem.group_id = m.group_id
       JOIN users AS u ON u.id = mem.user_id
       LEFT JOIN messages AS parent ON parent.id = m.reply_to_message_id AND parent.group_id = m.group_id AND parent.thread_id = m.thread_id
       LEFT JOIN memberships AS pmem ON pmem.id = parent.author_membership_id AND pmem.group_id = parent.group_id
       LEFT JOIN users AS pu ON pu.id = pmem.user_id
       WHERE m.group_id = ? AND m.thread_id = ? AND m.deleted_at IS NULL AND m.id < ?
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ?`,
    ).all(scope.groupId, filId, avant, plafond + 1);
  } else {
    lignes = preparer(
      base,
      `SELECT m.id, m.thread_id, m.author_membership_id, u.display_name AS author_name,
              m.body, m.reply_to_message_id, pu.display_name AS parent_author_name,
              parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
              m.created_at, m.edited_at
       FROM messages AS m
       JOIN memberships AS mem ON mem.id = m.author_membership_id AND mem.group_id = m.group_id
       JOIN users AS u ON u.id = mem.user_id
       LEFT JOIN messages AS parent ON parent.id = m.reply_to_message_id AND parent.group_id = m.group_id AND parent.thread_id = m.thread_id
       LEFT JOIN memberships AS pmem ON pmem.id = parent.author_membership_id AND pmem.group_id = parent.group_id
       LEFT JOIN users AS pu ON pu.id = pmem.user_id
       WHERE m.group_id = ? AND m.thread_id = ? AND m.deleted_at IS NULL
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT ?`,
    ).all(scope.groupId, filId, plafond + 1);
  }

  const aSuite = lignes.length > plafond;
  const bruts = (aSuite ? lignes.slice(0, plafond) : lignes).map((l) => ligneMessage.parse(l)).reverse();
  const ids = bruts.map((m) => m.id);
  const reactionsParMessage = lireReactionsMessages(scope, ids);
  const piecesParMessage = lirePiecesJointesMessages(scope, filId, ids);
  const page: Message[] = bruts.map((m) =>
    versMessage(m, reactionsParMessage.get(m.id) ?? [], piecesParMessage.get(m.id) ?? []),
  );
  const premier = page[0];
  return {
    messages: page,
    suivant: aSuite && premier !== undefined ? premier.id : null,
  };
}

/** Un message d'un fil du groupe, ou `undefined` s'il n'existe pas ou n'appartient pas à ce fil. */
export function lireMessage(scope: GroupScope, filId: string, messageId: string): Message | undefined {
  const brut = scope.un<{ thread_id: string }>('messages', messageId);
  if (brut === undefined || brut.thread_id !== filId) return undefined;
  const ligne = preparer(
    baseDeScope(scope),
    `SELECT m.id, m.thread_id, m.author_membership_id, u.display_name AS author_name,
            m.body, m.reply_to_message_id, pu.display_name AS parent_author_name,
            parent.body AS parent_body, parent.deleted_at AS parent_deleted_at,
            m.created_at, m.edited_at
     FROM messages AS m
     JOIN memberships AS mem ON mem.id = m.author_membership_id AND mem.group_id = m.group_id
     JOIN users AS u ON u.id = mem.user_id
     LEFT JOIN messages AS parent ON parent.id = m.reply_to_message_id AND parent.group_id = m.group_id AND parent.thread_id = m.thread_id
     LEFT JOIN memberships AS pmem ON pmem.id = parent.author_membership_id AND pmem.group_id = parent.group_id
     LEFT JOIN users AS pu ON pu.id = pmem.user_id
     WHERE m.group_id = ? AND m.id = ? AND m.thread_id = ? AND m.deleted_at IS NULL`,
  ).get(scope.groupId, messageId, filId);
  if (ligne === undefined) return undefined;
  const parsed = ligneMessage.parse(ligne);
  const reactions = lireReactionsMessages(scope, [parsed.id]).get(parsed.id) ?? [];
  const pieces = lirePiecesJointesMessages(scope, filId, [parsed.id]).get(parsed.id) ?? [];
  return versMessage(parsed, reactions, pieces);
}

/** Crée un message dans le fil (avec pièces jointes éventuelles) et met à jour `threads.last_message_at`. */
export function creerMessage(
  scope: GroupScope,
  filId: string,
  body: string,
  maintenant: string,
  replyToMessageId?: string,
  attachments: readonly PieceJointeDecodee[] = [],
): Message {
  return scope.transaction(() => {
    const corpsStocke = body === '' && attachments.length > 0 ? '\u200B' : body;
    const id = scope.inserer('messages', {
      thread_id: filId,
      body: corpsStocke,
      reply_to_message_id: replyToMessageId ?? null,
    });
    for (const pj of attachments) {
      scope.inserer('message_attachments', {
        message_id: id,
        filename: pj.filename,
        mime: pj.mime,
        size_bytes: pj.size_bytes,
        data: pj.data,
      });
    }
    scope.modifier('threads', filId, { last_message_at: maintenant });
    const message = lireMessage(scope, filId, id);
    if (message === undefined) throw new Error('Message introuvable après insertion.');
    return message;
  });
}

/** Modifie le corps d'un message et pose `edited_at`. */
export function modifierMessage(scope: GroupScope, filId: string, messageId: string, body: string, maintenant: string): Message | undefined {
  const modifie = scope.modifier('messages', messageId, { body, edited_at: maintenant });
  if (!modifie) return undefined;
  return lireMessage(scope, filId, messageId);
}

/** Suppression douce d'un message avec effacement du corps (modèle §3.9). */
export function supprimerMessage(scope: GroupScope, messageId: string): boolean {
  return scope.transaction(() => {
    const supprime = scope.supprimerDoux('messages', messageId);
    if (!supprime) return false;
    // Effacement après `deleted_at` pour satisfaire CHECK (deleted_at IS NOT NULL OR length(body) >= 1).
    preparer(baseDeScope(scope), "UPDATE messages SET body = '' WHERE id = ? AND group_id = ?").run(messageId, scope.groupId);
    preparer(baseDeScope(scope), 'DELETE FROM message_attachments WHERE group_id = ? AND message_id = ?').run(
      scope.groupId,
      messageId,
    );
    return true;
  });
}

/** Nom d'affichage du membre courant dans le groupe. */
export function nomMembreActuel(scope: GroupScope): string {
  const ligne = preparer(
    baseDeScope(scope),
    `SELECT u.display_name
     FROM memberships AS mem
     JOIN users AS u ON u.id = mem.user_id
     WHERE mem.id = ? AND mem.group_id = ?`,
  ).get(scope.membershipId, scope.groupId);
  if (ligne === undefined) return '';
  return z.object({ display_name: z.string() }).parse(ligne).display_name;
}

/** Ajoute ou retire une réaction emoji du membre courant sur un message du groupe. */
export function basculerReactionMessage(
  scope: GroupScope,
  messageId: string,
  emoji: string,
): { readonly action: 'ajoutee' | 'retiree'; readonly reactions: ReactionMessage[] } {
  return scope.transaction(() => {
    const existant = preparer(
      baseDeScope(scope),
      'SELECT id FROM message_reactions WHERE group_id = ? AND message_id = ? AND membership_id = ? AND emoji = ?',
    ).get(scope.groupId, messageId, scope.membershipId, emoji);

    let action: 'ajoutee' | 'retiree';
    if (existant !== undefined) {
      const { id } = z.object({ id: z.string() }).parse(existant);
      scope.supprimer('message_reactions', { id });
      action = 'retiree';
    } else {
      scope.inserer('message_reactions', { message_id: messageId, emoji });
      action = 'ajoutee';
    }

    return {
      action,
      reactions: lireReactionsMessages(scope, [messageId]).get(messageId) ?? [],
    };
  });
}
