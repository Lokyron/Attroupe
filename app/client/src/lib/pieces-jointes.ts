import type { PieceJointeEnvoi } from '../api/fils';

export const MAX_PIECES_PAR_MESSAGE = 4;
export const TAILLE_MAX_PIECE_OCTETS = 5 * 1024 * 1024; // 5 Mio
const DIMENSION_MAX_IMAGE = 1600;
const QUALITE_COMPRESSION_IMAGE = 0.84;
const SEUIL_COMPRESSION_OCTETS = 300 * 1024;

const MIMES_IMAGES_COMPRESSIBLES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const MIMES_ACCEPTES_INPUT =
  'image/jpeg,image/png,image/webp,image/gif,.pdf,.txt,.csv,.json,.zip,.docx,.xlsx,.pptx';

function tableauVersBase64(octets: Uint8Array): string {
  let binaire = '';
  const tailleBloc = 0x8000;
  for (let i = 0; i < octets.length; i += tailleBloc) {
    binaire += String.fromCharCode(...octets.subarray(i, i + tailleBloc));
  }
  return btoa(binaire);
}

function chargerImage(fichier: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Impossible de décoder cette image.'));
    };
    img.src = url;
  });
}

async function compresserImage(fichier: File): Promise<PieceJointeEnvoi> {
  const img = await chargerImage(fichier);
  const ratio = Math.min(1, DIMENSION_MAX_IMAGE / Math.max(img.width || 1, img.height || 1));
  const largeur = Math.max(1, Math.round(img.width * ratio));
  const hauteur = Math.max(1, Math.round(img.height * ratio));

  // Si l'image est déjà légère et dans les dimensions, on évite de la re-compresser inutilement.
  if (ratio === 1 && fichier.size <= SEUIL_COMPRESSION_OCTETS) {
    const buf = new Uint8Array(await fichier.arrayBuffer());
    return {
      filename: fichier.name || 'image',
      mime: fichier.type,
      data_base64: tableauVersBase64(buf),
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = largeur;
  canvas.height = hauteur;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('Canvas indisponible.');
  ctx.drawImage(img, 0, 0, largeur, hauteur);

  let dataUrl = canvas.toDataURL('image/webp', QUALITE_COMPRESSION_IMAGE);
  let mime = 'image/webp';
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', QUALITE_COMPRESSION_IMAGE);
    mime = 'image/jpeg';
  }
  const idx = dataUrl.indexOf(',');
  const base64 = idx === -1 ? '' : dataUrl.slice(idx + 1);
  const nomBase = fichier.name.replace(/\.[^.]+$/, '') || 'photo';
  const ext = mime === 'image/webp' ? 'webp' : 'jpg';
  return {
    filename: `${nomBase}.${ext}`,
    mime,
    data_base64: base64,
  };
}

function deduireMimeDocument(fichier: File): string {
  if (fichier.type !== '') return fichier.type;
  const nom = fichier.name.toLowerCase();
  if (nom.endsWith('.pdf')) return 'application/pdf';
  if (nom.endsWith('.txt')) return 'text/plain';
  if (nom.endsWith('.csv')) return 'text/csv';
  if (nom.endsWith('.json')) return 'application/json';
  if (nom.endsWith('.zip')) return 'application/zip';
  if (nom.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (nom.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (nom.endsWith('.pptx')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return '';
}

export interface BrouillonPieceJointe extends PieceJointeEnvoi {
  readonly idLocal: string;
  readonly previewUrl: string | null;
  readonly size_bytes: number;
}

/** Prépare (et compresse si image) un fichier sélectionné pour l'envoi en pièce jointe. */
export async function preparerPieceJointe(fichier: File): Promise<BrouillonPieceJointe> {
  if (MIMES_IMAGES_COMPRESSIBLES.has(fichier.type)) {
    const compresse = await compresserImage(fichier);
    const tailleApprox = Math.floor((compresse.data_base64.length * 3) / 4);
    if (tailleApprox > TAILLE_MAX_PIECE_OCTETS) {
      throw new Error('Fichier trop volumineux (max 5 Mo).');
    }
    return {
      ...compresse,
      idLocal: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      previewUrl: `data:${compresse.mime};base64,${compresse.data_base64}`,
      size_bytes: tailleApprox,
    };
  }

  if (fichier.size > TAILLE_MAX_PIECE_OCTETS) {
    throw new Error('Fichier trop volumineux (max 5 Mo).');
  }
  const mime = deduireMimeDocument(fichier);
  if (mime === '') {
    throw new Error('Format de fichier non pris en charge.');
  }
  const octets = new Uint8Array(await fichier.arrayBuffer());
  return {
    filename: fichier.name || 'document',
    mime,
    data_base64: tableauVersBase64(octets),
    idLocal: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    previewUrl: mime === 'image/gif' ? URL.createObjectURL(fichier) : null,
    size_bytes: octets.length,
  };
}

export function formaterTailleFichier(octets: number): string {
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}
