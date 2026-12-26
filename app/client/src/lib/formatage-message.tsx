import type { ReactNode } from 'react';

export const EMOJIS_RAPIDES = ['👍', '❤️', '😂', '😮', '🎉'] as const;

export interface EntreeEmoji {
  readonly emoji: string;
  readonly motsCles: string;
}

export const CATALOGUE_EMOJIS: readonly EntreeEmoji[] = [
  { emoji: '👍', motsCles: 'pouce ok bien top oui' },
  { emoji: '❤️', motsCles: 'coeur amour aime' },
  { emoji: '😂', motsCles: 'rire mdr lol drole' },
  { emoji: '😮', motsCles: 'surpris wow oh' },
  { emoji: '🎉', motsCles: 'fete bravo super celebration' },
  { emoji: '🔥', motsCles: 'feu chaud top' },
  { emoji: '🙌', motsCles: 'bravo top mains' },
  { emoji: '🥳', motsCles: 'fete anniversaire' },
  { emoji: '😍', motsCles: 'adore coeur yeux' },
  { emoji: '🤔', motsCles: 'reflechit question' },
  { emoji: '😅', motsCles: 'oups sueur' },
  { emoji: '🙏', motsCles: 'merci svp priere' },
  { emoji: '👏', motsCles: 'applaudir bravo' },
  { emoji: '😎', motsCles: 'cool lunettes' },
  { emoji: '✨', motsCles: 'etoiles super' },
  { emoji: '💯', motsCles: 'cent parfait' },
  { emoji: '🍷', motsCles: 'vin verre apero' },
  { emoji: '🍺', motsCles: 'biere apero' },
  { emoji: '🍕', motsCles: 'pizza repas' },
  { emoji: '🧀', motsCles: 'fromage raclette miam' },
  { emoji: '🥐', motsCles: 'croissant matin' },
  { emoji: '🚗', motsCles: 'voiture covoiturage trajet' },
  { emoji: '📍', motsCles: 'lieu adresse carte' },
  { emoji: '🎶', motsCles: 'musique soiree playlist' },
];

const MOTIF_JETON = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'\]])/g;

/**
 * Transforme le texte brut d'un message en nœuds React sûrs (aucun HTML brut) :
 * `code`, **gras**, *italique* et liens http(s) cliquables.
 */
export function formaterCorpsMessage(texte: string): ReactNode[] {
  const morceaux: ReactNode[] = [];
  let dernierIndex = 0;
  let cle = 0;

  for (const match of texte.matchAll(MOTIF_JETON)) {
    const index = match.index ?? 0;
    if (index > dernierIndex) {
      morceaux.push(texte.slice(dernierIndex, index));
    }
    const jeton = match[0];
    if (jeton.startsWith('`') && jeton.endsWith('`')) {
      morceaux.push(<code key={cle++}>{jeton.slice(1, -1)}</code>);
    } else if (jeton.startsWith('**') && jeton.endsWith('**')) {
      morceaux.push(<strong key={cle++}>{jeton.slice(2, -2)}</strong>);
    } else if (jeton.startsWith('*') && jeton.endsWith('*')) {
      morceaux.push(<em key={cle++}>{jeton.slice(1, -1)}</em>);
    } else {
      morceaux.push(
        <a key={cle++} href={jeton} target="_blank" rel="noopener noreferrer">
          {jeton}
        </a>,
      );
    }
    dernierIndex = index + jeton.length;
  }

  if (dernierIndex < texte.length) {
    morceaux.push(texte.slice(dernierIndex));
  }
  return morceaux;
}
