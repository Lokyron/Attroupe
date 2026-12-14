export const ICONES_GROUPES = [
  '🍕',
  '🏔️',
  '🏠',
  '⚽',
  '🎉',
  '🍻',
  '🏖️',
  '🎸',
  '🚗',
  '🏕️',
  '🎮',
  '✈️',
  '🎂',
  '🍽️',
] as const;

/** Extrait 1 ou 2 initiales majuscules à partir du nom d'un groupe. */
export function initialesGroupe(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return 'G';
  if (mots.length === 1) return (mots[0] ?? 'G').slice(0, 2).toUpperCase();
  return `${(mots[0] ?? '')[0] ?? ''}${(mots[1] ?? '')[0] ?? ''}`.toUpperCase();
}

/** Retourne l'émoji choisi s'il existe, sinon les initiales du nom du groupe. */
export function badgeDeGroupe(
  icone: string | null | undefined,
  nom: string,
): { estEmoji: boolean; texte: string } {
  const propre = icone?.trim() ?? '';
  if (propre !== '') return { estEmoji: true, texte: propre };
  return { estEmoji: false, texte: initialesGroupe(nom) };
}
