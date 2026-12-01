import { describe, expect, it } from 'vitest';
import { adressesDeSaisie, premiereAdresseInvalide } from '../../client/src/lib/adresses-saisies.js';

describe('adressesDeSaisie', () => {
  it('découpe sur virgule, point-virgule, espace et retour à la ligne', () => {
    expect(adressesDeSaisie('a@x.test, b@x.test;c@x.test d@x.test\ne@x.test\r\nf@x.test')).toEqual([
      'a@x.test',
      'b@x.test',
      'c@x.test',
      'd@x.test',
      'e@x.test',
      'f@x.test',
    ]);
  });

  it('normalise la casse, écarte vides et doublons, garde l’ordre', () => {
    expect(adressesDeSaisie(' B@x.test,,; a@x.test  b@X.TEST ')).toEqual(['b@x.test', 'a@x.test']);
    expect(adressesDeSaisie('  \n ')).toEqual([]);
  });
});

describe('premiereAdresseInvalide', () => {
  it('nomme la première adresse mal formée', () => {
    expect(premiereAdresseInvalide(['a@x.test', 'b@x', 'c'])).toBe('b@x');
    expect(premiereAdresseInvalide(['a@x.test', 'b@y.test'])).toBeUndefined();
    expect(premiereAdresseInvalide([])).toBeUndefined();
  });
});
