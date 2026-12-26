/** Durée maximale (15 minutes) pendant laquelle un auteur peut modifier son propre message. */
export const DELAI_MODIFICATION_MESSAGE_MS = 15 * 60 * 1000;

/** Vérifie si l'instant `maintenant` reste dans la fenêtre de 15 minutes suivant `createdAt`. */
export function modificationAutoriseeDansDelai(createdAt: string, maintenant: string): boolean {
  const creation = Date.parse(createdAt);
  const actuel = Date.parse(maintenant);
  if (Number.isNaN(creation) || Number.isNaN(actuel)) return false;
  return actuel - creation <= DELAI_MODIFICATION_MESSAGE_MS;
}

/** Aperçu du message parent auquel un message répond. */
export interface ApercuReponseMessage {
  readonly id: string;
  readonly author_name: string;
  readonly body_preview: string;
  readonly deleted: boolean;
}

/** Tronque le corps d'un message sur une seule ligne pour l'aperçu de réponse. */
export function tronquerApercuMessage(body: string): string {
  const propre = body.replace(/\s+/g, ' ').trim();
  return propre.length > 120 ? `${propre.slice(0, 117)}…` : propre;
}
