import { describe, expect, it } from 'vitest';
import { genererMatriceQr } from '../../client/src/lib/qr-svg.js';

function verifierMotifReperage(matrice: readonly (readonly boolean[])[], r0: number, c0: number): void {
  for (let dr = 0; dr < 7; dr++) {
    for (let dc = 0; dc < 7; dc++) {
      const attendu =
        dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
      expect(matrice[r0 + dr]?.[c0 + dc]).toBe(attendu);
    }
  }
}

describe('genererMatriceQr', () => {
  it('produit une matrice carrée valide avec les 3 motifs de repérage aux coins', () => {
    const matrice = genererMatriceQr('https://attroupe.fr/invitation#code=abc123');
    const taille = matrice.length;

    expect(taille).toBeGreaterThanOrEqual(21);
    expect((taille - 17) % 4).toBe(0);
    for (const ligne of matrice) {
      expect(ligne.length).toBe(taille);
    }

    // Haut-gauche, haut-droite, bas-gauche
    verifierMotifReperage(matrice, 0, 0);
    verifierMotifReperage(matrice, 0, taille - 7);
    verifierMotifReperage(matrice, taille - 7, 0);
  });

  it('supporte une URL longue (~150 octets) sans erreur', () => {
    const urlLongue = `https://attroupe.example.org/invitation#code=${'a'.repeat(100)}`;
    const matrice = genererMatriceQr(urlLongue);
    const taille = matrice.length;

    expect(taille).toBeGreaterThanOrEqual(45);
    verifierMotifReperage(matrice, 0, 0);
    verifierMotifReperage(matrice, 0, taille - 7);
    verifierMotifReperage(matrice, taille - 7, 0);
  });
});
