import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import multer from 'multer'
import sharp from 'sharp'
import { config } from './config.ts'
import { HttpError } from './http.ts'

export const filePath = (name: string) => join(config.filesDir, name)
/** Téléversement vers le disque (nom tiré au hasard, jamais celui du client). */
export const upload = (maxMb: number, maxFiles: number) =>
  multer({ storage: multer.diskStorage({ destination: config.filesDir, filename: (_r, _f, cb) => cb(null, randomUUID()) }), limits: { fileSize: maxMb * 1024 * 1024, files: maxFiles } })
export const removeFile = (name: string | null) => (name ? unlink(filePath(name)).catch(() => {}) : Promise.resolve())

/** Réencode une image (EXIF et GPS effacés, orientation appliquée). Rejette ce qui n'est pas une image. */
export async function saveImage(source: string, max: number, square = false): Promise<{ file: string; width: number; height: number }> {
  const file = `${randomUUID()}.webp`
  try {
    const i = await sharp(source).rotate().resize({ width: max, height: square ? max : undefined, fit: square ? 'cover' : 'inside', withoutEnlargement: !square }).webp({ quality: 82 }).toFile(filePath(file))
    return { file, width: i.width, height: i.height }
  } catch { throw new HttpError(400, 'image.invalide', "Cette image n'est pas lisible. Essaie en JPEG, PNG ou WebP.") }
}
