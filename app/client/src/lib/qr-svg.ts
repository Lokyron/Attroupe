import { createElement } from 'react';

// Encodeur QR Code ISO/IEC 18004 (mode octet, correction d'erreur M, versions 1 à 10) sans dépendance externe.

interface SpecVersion {
  readonly version: number;
  readonly octetsDonnees: number;
  readonly ecParBloc: number;
  readonly nbBlocsG1: number;
  readonly donneesBlocG1: number;
  readonly nbBlocsG2: number;
  readonly donneesBlocG2: number;
  readonly alignement: readonly number[];
}

// Niveau de correction M (~15 %), adapté aux URLs d'invitation sur écran de téléphone.
const VERSIONS_M: readonly SpecVersion[] = [
  { version: 1, octetsDonnees: 16, ecParBloc: 10, nbBlocsG1: 1, donneesBlocG1: 16, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [] },
  { version: 2, octetsDonnees: 28, ecParBloc: 16, nbBlocsG1: 1, donneesBlocG1: 28, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [6, 18] },
  { version: 3, octetsDonnees: 44, ecParBloc: 26, nbBlocsG1: 1, donneesBlocG1: 44, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [6, 22] },
  { version: 4, octetsDonnees: 64, ecParBloc: 18, nbBlocsG1: 2, donneesBlocG1: 32, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [6, 26] },
  { version: 5, octetsDonnees: 86, ecParBloc: 24, nbBlocsG1: 2, donneesBlocG1: 43, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [6, 30] },
  { version: 6, octetsDonnees: 108, ecParBloc: 16, nbBlocsG1: 4, donneesBlocG1: 27, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [6, 34] },
  { version: 7, octetsDonnees: 124, ecParBloc: 18, nbBlocsG1: 4, donneesBlocG1: 31, nbBlocsG2: 0, donneesBlocG2: 0, alignement: [6, 22, 38] },
  { version: 8, octetsDonnees: 154, ecParBloc: 22, nbBlocsG1: 2, donneesBlocG1: 38, nbBlocsG2: 2, donneesBlocG2: 39, alignement: [6, 24, 42] },
  { version: 9, octetsDonnees: 182, ecParBloc: 22, nbBlocsG1: 3, donneesBlocG1: 36, nbBlocsG2: 2, donneesBlocG2: 37, alignement: [6, 26, 46] },
  { version: 10, octetsDonnees: 216, ecParBloc: 26, nbBlocsG1: 4, donneesBlocG1: 43, nbBlocsG2: 1, donneesBlocG2: 44, alignement: [6, 28, 50] },
];

// Tables GF(256) pour le polynôme primitif 0x11D.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if ((x & 0x100) !== 0) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function polynomeGenerateur(degre: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degre; i++) {
    const suivant = new Uint8Array(poly.length + 1);
    const racine = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j++) {
      suivant[j] = (suivant[j] ?? 0) ^ (poly[j] ?? 0);
      suivant[j + 1] = (suivant[j + 1] ?? 0) ^ gfMul(poly[j] ?? 0, racine);
    }
    poly = suivant;
  }
  return poly;
}

function calculerReedSolomon(donnees: Uint8Array, nbEc: number): Uint8Array {
  const gen = polynomeGenerateur(nbEc);
  const reste = new Uint8Array(nbEc);
  for (let i = 0; i < donnees.length; i++) {
    const facteur = (donnees[i] ?? 0) ^ (reste[0] ?? 0);
    for (let j = 0; j < nbEc - 1; j++) {
      reste[j] = reste[j + 1] ?? 0;
    }
    reste[nbEc - 1] = 0;
    if (facteur !== 0) {
      for (let j = 0; j < nbEc; j++) {
        reste[j] = (reste[j] ?? 0) ^ gfMul(gen[j + 1] ?? 0, facteur);
      }
    }
  }
  return reste;
}

function choisirVersion(nbOctets: number): SpecVersion {
  for (const spec of VERSIONS_M) {
    const bitsCompteur = spec.version <= 9 ? 8 : 16;
    const bitsUtiles = 4 + bitsCompteur + nbOctets * 8;
    if (bitsUtiles <= spec.octetsDonnees * 8) return spec;
  }
  throw new Error('Texte trop long pour le encodeur QR (maximum ~213 octets).');
}

function pousserBits(flux: number[], valeur: number, longueur: number): void {
  for (let i = longueur - 1; i >= 0; i--) {
    flux.push((valeur >>> i) & 1);
  }
}

function encoderFluxDonnees(octets: Uint8Array, spec: SpecVersion): Uint8Array {
  const bits: number[] = [];
  // Mode octet : 0100
  pousserBits(bits, 0b0100, 4);
  pousserBits(bits, octets.length, spec.version <= 9 ? 8 : 16);
  for (const b of octets) {
    pousserBits(bits, b, 8);
  }
  const capaciteBits = spec.octetsDonnees * 8;
  const terminateur = Math.min(4, capaciteBits - bits.length);
  pousserBits(bits, 0, terminateur);
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  const codewords = new Uint8Array(spec.octetsDonnees);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) {
      v = (v << 1) | (bits[i + j] ?? 0);
    }
    codewords[idx++] = v;
  }
  let bourrage = 0xec;
  while (idx < spec.octetsDonnees) {
    codewords[idx++] = bourrage;
    bourrage = bourrage === 0xec ? 0x11 : 0xec;
  }
  return codewords;
}

function entrelacerBlocs(codewords: Uint8Array, spec: SpecVersion): number[] {
  const blocsDonnees: Uint8Array[] = [];
  const blocsEc: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.nbBlocsG1; i++) {
    const bloc = codewords.subarray(offset, offset + spec.donneesBlocG1);
    blocsDonnees.push(bloc);
    blocsEc.push(calculerReedSolomon(bloc, spec.ecParBloc));
    offset += spec.donneesBlocG1;
  }
  for (let i = 0; i < spec.nbBlocsG2; i++) {
    const bloc = codewords.subarray(offset, offset + spec.donneesBlocG2);
    blocsDonnees.push(bloc);
    blocsEc.push(calculerReedSolomon(bloc, spec.ecParBloc));
    offset += spec.donneesBlocG2;
  }

  const resultat: number[] = [];
  const maxDonnees = Math.max(spec.donneesBlocG1, spec.donneesBlocG2);
  for (let i = 0; i < maxDonnees; i++) {
    for (const bloc of blocsDonnees) {
      if (i < bloc.length) resultat.push(bloc[i] ?? 0);
    }
  }
  for (let i = 0; i < spec.ecParBloc; i++) {
    for (const ec of blocsEc) {
      resultat.push(ec[i] ?? 0);
    }
  }
  return resultat;
}

function creerMatriceVide(taille: number): boolean[][] {
  return Array.from({ length: taille }, () => Array.from({ length: taille }, () => false));
}

function lireCellule(matrice: readonly (readonly boolean[])[], r: number, c: number): boolean {
  return matrice[r]?.[c] ?? false;
}

function ecrireCellule(matrice: boolean[][], r: number, c: number, valeur: boolean): void {
  const ligne = matrice[r];
  if (ligne !== undefined && c >= 0 && c < ligne.length) {
    ligne[c] = valeur;
  }
}

function placerMotifReperage(
  modules: boolean[][],
  fonction: boolean[][],
  ligne: number,
  colonne: number,
): void {
  const taille = modules.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = ligne + dr;
      const c = colonne + dc;
      if (r < 0 || r >= taille || c < 0 || c >= taille) continue;
      const dansBord = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const sombre =
        dansBord &&
        (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      ecrireCellule(modules, r, c, sombre);
      ecrireCellule(fonction, r, c, true);
    }
  }
}

function placerMotifAlignement(
  modules: boolean[][],
  fonction: boolean[][],
  centreR: number,
  centreC: number,
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      if (lireCellule(fonction, centreR + dr, centreC + dc)) return;
    }
  }
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const sombre = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      ecrireCellule(modules, centreR + dr, centreC + dc, sombre);
      ecrireCellule(fonction, centreR + dr, centreC + dc, true);
    }
  }
}

function bchFormat(masque: number): number {
  // Niveau M = 00 -> bits de données = masque (0..7)
  const donnees = masque << 10;
  let reste = donnees;
  for (let i = 14; i >= 10; i--) {
    if (((reste >>> i) & 1) !== 0) {
      reste ^= 0x537 << (i - 10);
    }
  }
  return (donnees | reste) ^ 0x5412;
}

function bchVersion(version: number): number {
  const donnees = version << 12;
  let reste = donnees;
  for (let i = 17; i >= 12; i--) {
    if (((reste >>> i) & 1) !== 0) {
      reste ^= 0x1f25 << (i - 12);
    }
  }
  return donnees | reste;
}

function appliquerInfoFormat(modules: boolean[][], fonction: boolean[][], masque: number): void {
  const taille = modules.length;
  const bits = bchFormat(masque);
  const coordsHautGauche: readonly [number, number][] = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
    [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ];
  const coordsAutres: readonly [number, number][] = [
    [8, taille - 1], [8, taille - 2], [8, taille - 3], [8, taille - 4],
    [8, taille - 5], [8, taille - 6], [8, taille - 7], [8, taille - 8],
    [taille - 7, 8], [taille - 6, 8], [taille - 5, 8], [taille - 4, 8],
    [taille - 3, 8], [taille - 2, 8], [taille - 1, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const bit = ((bits >>> i) & 1) === 1;
    const c1 = coordsHautGauche[i];
    const c2 = coordsAutres[i];
    if (c1 !== undefined) {
      ecrireCellule(modules, c1[0], c1[1], bit);
      ecrireCellule(fonction, c1[0], c1[1], true);
    }
    if (c2 !== undefined) {
      ecrireCellule(modules, c2[0], c2[1], bit);
      ecrireCellule(fonction, c2[0], c2[1], true);
    }
  }
}

function appliquerInfoVersion(modules: boolean[][], fonction: boolean[][], version: number): void {
  if (version < 7) return;
  const taille = modules.length;
  const bits = bchVersion(version);
  for (let i = 0; i < 18; i++) {
    const bit = ((bits >>> i) & 1) === 1;
    const a = Math.floor(i / 3);
    const b = taille - 11 + (i % 3);
    ecrireCellule(modules, a, b, bit);
    ecrireCellule(fonction, a, b, true);
    ecrireCellule(modules, b, a, bit);
    ecrireCellule(fonction, b, a, true);
  }
}

function conditionMasque(masque: number, r: number, c: number): boolean {
  switch (masque) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function scorePenalite(modules: readonly (readonly boolean[])[]): number {
  const n = modules.length;
  let score = 0;

  // N1 : suites horizontales et verticales de 5+ modules identiques
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (lireCellule(modules, r, c) === lireCellule(modules, r, c - 1)) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (lireCellule(modules, r, c) === lireCellule(modules, r - 1, c)) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // N2 : blocs 2×2 uniformes
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = lireCellule(modules, r, c);
      if (
        v === lireCellule(modules, r, c + 1) &&
        v === lireCellule(modules, r + 1, c) &&
        v === lireCellule(modules, r + 1, c + 1)
      ) {
        score += 3;
      }
    }
  }

  // N4 : équilibre clair / sombre
  let sombres = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (lireCellule(modules, r, c)) sombres++;
    }
  }
  const pourcent = (sombres * 100) / (n * n);
  const ecart = Math.abs(pourcent - 50);
  score += Math.floor(ecart / 5) * 10;

  return score;
}

/** Génère la matrice booléenne (true = module sombre) d'un QR Code ISO/IEC 18004. */
export function genererMatriceQr(texte: string): boolean[][] {
  const octets = new TextEncoder().encode(texte);
  const spec = choisirVersion(octets.length);
  const flux = entrelacerBlocs(encoderFluxDonnees(octets, spec), spec);
  const taille = 17 + 4 * spec.version;

  const baseModules = creerMatriceVide(taille);
  const fonction = creerMatriceVide(taille);

  placerMotifReperage(baseModules, fonction, 0, 0);
  placerMotifReperage(baseModules, fonction, 0, taille - 7);
  placerMotifReperage(baseModules, fonction, taille - 7, 0);

  for (let i = 8; i < taille - 8; i++) {
    const sombre = i % 2 === 0;
    ecrireCellule(baseModules, 6, i, sombre);
    ecrireCellule(fonction, 6, i, true);
    ecrireCellule(baseModules, i, 6, sombre);
    ecrireCellule(fonction, i, 6, true);
  }

  // Module sombre fixe
  ecrireCellule(baseModules, 4 * spec.version + 9, 8, true);
  ecrireCellule(fonction, 4 * spec.version + 9, 8, true);

  for (const r of spec.alignement) {
    for (const c of spec.alignement) {
      placerMotifAlignement(baseModules, fonction, r, c);
    }
  }

  appliquerInfoFormat(baseModules, fonction, 0);
  appliquerInfoVersion(baseModules, fonction, spec.version);

  // Placement des bits de données en zigzag de droite à gauche
  let indexBit = 0;
  const totalBits = flux.length * 8;
  let versLeHaut = true;
  for (let colDroite = taille - 1; colDroite >= 1; colDroite -= 2) {
    if (colDroite === 6) colDroite = 5;
    for (let pas = 0; pas < taille; pas++) {
      const r = versLeHaut ? taille - 1 - pas : pas;
      for (let decalage = 0; decalage < 2; decalage++) {
        const c = colDroite - decalage;
        if (lireCellule(fonction, r, c)) continue;
        let bit = false;
        if (indexBit < totalBits) {
          const octet = flux[indexBit >>> 3] ?? 0;
          bit = ((octet >>> (7 - (indexBit & 7))) & 1) === 1;
          indexBit++;
        }
        ecrireCellule(baseModules, r, c, bit);
      }
    }
    versLeHaut = !versLeHaut;
  }

  let meilleureMatrice = baseModules;
  let meilleurScore = Number.POSITIVE_INFINITY;

  for (let masque = 0; masque < 8; masque++) {
    const candidate = baseModules.map((ligne, r) =>
      ligne.map((val, c) => (lireCellule(fonction, r, c) ? val : conditionMasque(masque, r, c) ? !val : val)),
    );
    appliquerInfoFormat(candidate, fonction, masque);
    const score = scorePenalite(candidate);
    if (score < meilleurScore) {
      meilleurScore = score;
      meilleureMatrice = candidate;
    }
  }

  return meilleureMatrice;
}

/** Affiche un QR Code SVG net et accessible à partir d'une chaîne (URL d'invitation). */
export function QrCodeSvg({
  valeur,
  taille = 180,
  label,
}: {
  valeur: string;
  taille?: number;
  label: string;
}) {
  const matrice = genererMatriceQr(valeur);
  const marge = 4;
  const cote = matrice.length + marge * 2;
  const segments: string[] = [];

  for (let r = 0; r < matrice.length; r++) {
    const ligne = matrice[r];
    if (ligne === undefined) continue;
    for (let c = 0; c < ligne.length; c++) {
      if (ligne[c] === true) {
        segments.push(`M${c + marge},${r + marge}h1v1h-1z`);
      }
    }
  }

  return createElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `0 0 ${cote} ${cote}`,
      width: taille,
      height: taille,
      role: 'img',
      'aria-label': label,
      shapeRendering: 'crispEdges',
    },
    createElement('rect', { width: cote, height: cote, fill: '#ffffff' }),
    createElement('path', { d: segments.join(''), fill: '#000000' }),
  );
}
