import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { open, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import multer from 'multer'
import sharp from 'sharp'
import { config } from './config.ts'
import { HttpError } from './http.ts'

export const filePath = (name: string) => join(config.filesDir, name)
/** Téléversement vers le disque (nom tiré au hasard, jamais celui du client). */
export const upload = (maxMb: number, maxFiles: number) =>
  multer({ storage: multer.diskStorage({ destination: config.filesDir, filename: (_r, _f, cb) => cb(null, randomUUID()) }), limits: { fileSize: maxMb * 1024 * 1024, files: maxFiles } })
export const removeFile = (name: string | null) => (name ? unlink(filePath(name)).catch(() => {}) : Promise.resolve())

/** Formats que sharp ne sait pas décoder, reconnus à leur contenu et jamais à leur nom : HEIC (iPhone, Samsung), JPEG XL, JPEG 2000, BMP, Photoshop. */
async function exotic(source: string): Promise<string | null> {
  const f = await open(source); const b = Buffer.alloc(16)
  try { await f.read(b, 0, 16, 0) } finally { await f.close() }
  const at = (from: number, to: number) => b.toString('latin1', from, to)
  if (at(4, 8) === 'ftyp' && /^(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(at(8, 12))) return 'heic'
  if (b.readUInt16BE(0) === 0xff0a || at(4, 8) === 'JXL ') return 'jxl'
  if (at(4, 8) === 'jP  ') return 'jp2'
  if (at(0, 4) === '8BPS') return 'psd'
  return at(0, 2) === 'BM' ? 'bmp' : null
}
let queue: Promise<unknown> = Promise.resolve()
/** Passe par ImageMagick (présent dans l'image Docker), une photo à la fois : une grande photo décodée pèse lourd en mémoire. */
function convert(format: string, source: string, target: string): Promise<unknown> {
  const run = () => promisify(execFile)('magick', ['-limit', 'memory', '256MiB', '-limit', 'map', '512MiB', '-limit', 'disk', '4GiB', '-limit', 'thread', '2',
    `${format}:${source}[0]`, '-auto-orient', '-resize', '2560x2560>', `png:${target}`], { timeout: 60_000, env: { ...process.env, MAGICK_TEMPORARY_PATH: config.filesDir } })
  const mine = queue.then(run); queue = mine.catch(() => {}); return mine
}

/** Réencode une image en WebP (EXIF et GPS effacés, orientation appliquée). Rejette ce qui n'est pas une image. */
export async function saveImage(source: string, max: number, square = false): Promise<{ file: string; width: number; height: number }> {
  const file = `${randomUUID()}.webp`
  const encode = async (from: string) => {
    const i = await sharp(from).rotate().resize({ width: max, height: square ? max : undefined, fit: square ? 'cover' : 'inside', withoutEnlargement: !square }).webp({ quality: 82 }).toFile(filePath(file))
    return { file, width: i.width, height: i.height }
  }
  const png = filePath(`${randomUUID()}.png`)
  try {
    const format = await exotic(source)
    if (!format) return await encode(source)
    await convert(format, source, png)
    return await encode(png)
  } catch { throw new HttpError(400, 'image.invalide', "Cette photo n'est pas lisible. Elle est peut-être abîmée, essaies-en une autre.") } finally { await unlink(png).catch(() => {}) }
}
