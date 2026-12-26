/** Vue agrégée d'une réaction sur un message (fil de groupe ou message direct). */
export interface ReactionMessage {
  readonly emoji: string;
  readonly count: number;
  readonly reacted: boolean;
  readonly authors: readonly string[];
}

export interface LigneReactionBrute {
  readonly message_id: string;
  readonly emoji: string;
  readonly actor_id: string;
  readonly author_name: string;
}

/**
 * Regroupe les lignes brutes de réactions par `message_id` puis par `emoji`,
 * en conservant l'ordre de première apparition de chaque emoji.
 */
export function regrouperReactions(
  lignes: readonly LigneReactionBrute[],
  acteurCourantId: string,
): Map<string, ReactionMessage[]> {
  const parMessage = new Map<string, Map<string, { count: number; reacted: boolean; authors: string[] }>>();

  for (const ligne of lignes) {
    let parEmoji = parMessage.get(ligne.message_id);
    if (parEmoji === undefined) {
      parEmoji = new Map();
      parMessage.set(ligne.message_id, parEmoji);
    }
    let entree = parEmoji.get(ligne.emoji);
    if (entree === undefined) {
      entree = { count: 0, reacted: false, authors: [] };
      parEmoji.set(ligne.emoji, entree);
    }
    entree.count += 1;
    if (ligne.actor_id === acteurCourantId) entree.reacted = true;
    if (ligne.author_name !== '') entree.authors.push(ligne.author_name);
  }

  const resultat = new Map<string, ReactionMessage[]>();
  for (const [messageId, parEmoji] of parMessage.entries()) {
    const liste: ReactionMessage[] = [];
    for (const [emoji, entree] of parEmoji.entries()) {
      liste.push({
        emoji,
        count: entree.count,
        reacted: entree.reacted,
        authors: entree.authors,
      });
    }
    resultat.set(messageId, liste);
  }
  return resultat;
}
