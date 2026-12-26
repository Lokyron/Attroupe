import { z } from 'zod';

const SEGMENTEUR_GRAPHEMES = new Intl.Segmenter('fr', { granularity: 'grapheme' });
const MOTIF_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;

/** Vérifie qu'une chaîne est un unique emoji (y compris séquences ZWJ, variantes de peau et drapeaux). */
export function estEmojiValide(valeur: string): boolean {
  if (valeur.length === 0 || valeur.length > 32) return false;
  if (/\s/.test(valeur)) return false;
  const segments = [...SEGMENTEUR_GRAPHEMES.segment(valeur)];
  if (segments.length !== 1) return false;
  return MOTIF_EMOJI.test(valeur);
}

export const schemaReaction = z.strictObject({
  emoji: z.string().trim().refine(estEmojiValide, 'Emoji invalide'),
});
