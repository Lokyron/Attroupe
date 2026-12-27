export const MIMES_IMAGES_PJ = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;

export const MIMES_DOCUMENTS_PJ = [
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;

export const MIMES_PIECES_JOINTES = [...MIMES_IMAGES_PJ, ...MIMES_DOCUMENTS_PJ] as const;
export type MimePieceJointe = (typeof MIMES_PIECES_JOINTES)[number];

export const TAILLE_MAX_PIECE_JOINTE = 5 * 1024 * 1024; // 5 Mio
export const MAX_PIECES_JOINTES_PAR_MESSAGE = 4;

export interface PieceJointeEntree {
  readonly filename: string;
  readonly mime: MimePieceJointe;
  readonly data_base64: string;
}

export interface PieceJointeDecodee {
  readonly filename: string;
  readonly mime: MimePieceJointe;
  readonly size_bytes: number;
  readonly data: Buffer;
}

export interface PieceJointeVue {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly size_bytes: number;
  readonly is_image: boolean;
  readonly url: string;
}

export function estMimeImage(mime: string): boolean {
  return (MIMES_IMAGES_PJ as readonly string[]).includes(mime);
}

const ENTETE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ENTETE_PDF = Buffer.from('%PDF-', 'ascii');
const ENTETE_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

function signatureValide(mime: MimePieceJointe, data: Buffer): boolean {
  if (mime === 'image/jpeg') {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (mime === 'image/png') {
    return data.length >= ENTETE_PNG.length && data.subarray(0, ENTETE_PNG.length).equals(ENTETE_PNG);
  }
  if (mime === 'image/webp') {
    return (
      data.length >= 12 &&
      data.subarray(0, 4).toString('ascii') === 'RIFF' &&
      data.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/gif') {
    const entete = data.subarray(0, 6).toString('ascii');
    return entete === 'GIF87a' || entete === 'GIF89a';
  }
  if (mime === 'application/pdf') {
    return data.length >= ENTETE_PDF.length && data.subarray(0, ENTETE_PDF.length).equals(ENTETE_PDF);
  }
  if (
    mime === 'application/zip' ||
    mime.startsWith('application/vnd.openxmlformats-officedocument.')
  ) {
    return data.length >= ENTETE_ZIP.length && data.subarray(0, ENTETE_ZIP.length).equals(ENTETE_ZIP);
  }
  return true;
}

/** Nettoie un nom de fichier pour un stockage et un en-tête Content-Disposition sûrs. */
export function nettoyerNomFichier(brut: string): string {
  const propre = brut
    .replace(/[\r\n\t\0/\\"]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (propre.length === 0) return 'piece-jointe';
  return propre.length > 180 ? propre.slice(0, 180) : propre;
}

/** Décode et valide une pièce jointe envoyée en base64 (taille, format et octets magiques). */
export function validerPieceJointe(entree: PieceJointeEntree): PieceJointeDecodee | 'invalide' | 'trop_volumineux' {
  const propre = entree.data_base64.replace(/\s+/g, '');
  if (propre.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(propre)) return 'invalide';
  const data = Buffer.from(propre, 'base64');
  if (data.length === 0) return 'invalide';
  if (data.length > TAILLE_MAX_PIECE_JOINTE) return 'trop_volumineux';
  if (!signatureValide(entree.mime, data)) return 'invalide';
  return {
    filename: nettoyerNomFichier(entree.filename),
    mime: entree.mime,
    size_bytes: data.length,
    data,
  };
}
