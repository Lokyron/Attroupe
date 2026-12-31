import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-photos-'))
process.env.ATTROUPE_DATA_DIR = dir
const { filePath, saveImage } = await import('../lib/files.ts')
after(() => rmSync(dir, { recursive: true, force: true }))
const sample = (name: string) => join(import.meta.dirname, 'photos', name)
/** Couleur dominante d'un point : « r » ou « b ». Les photos d'essai sont rouges à gauche, bleues à droite. */
async function tint(file: string, left: number, top: number) {
  const [r, , b] = await sharp(filePath(file)).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer()
  return r! > b! ? 'r' : 'b'
}
// ImageMagick est dans l'image Docker ; sans lui, seuls les formats de sharp se vérifient.
const skip = spawnSync('magick', ['-version']).status === 0 ? false : 'ImageMagick absent'

test('photos : JPEG, PNG, GIF, TIFF, AVIF et WebP deviennent du WebP', async () => {
  for (const f of ['jpeg', 'png', 'gif', 'tiff', 'avif', 'webp'] as const) {
    const source = join(dir, `source.${f}`)
    await sharp({ create: { width: 900, height: 600, channels: 3, background: '#e02020' } }).toFormat(f).toFile(source)
    const i = await saveImage(source, 512, true)
    assert.deepEqual([i.width, i.height, (await sharp(filePath(i.file)).metadata()).format], [512, 512, 'webp'], f)
  }
})
test('photos : HEIC, BMP, JPEG 2000 et Photoshop aussi', { skip }, async () => {
  // Reconnus à leur contenu : le fichier reçu n'a pas d'extension.
  await Promise.all(['photo.heic', 'photo.bmp', 'photo.jp2', 'photo.psd'].map(async (name, n) => {
    const received = join(dir, `recu-${n}`); copyFileSync(sample(name), received)
    const i = await saveImage(received, 1600)
    assert.deepEqual([i.width, i.height, await tint(i.file, 5, 30), await tint(i.file, 90, 30)], [96, 64, 'r', 'b'], name)
  }))
  const turned = await saveImage(sample('tournee.heic'), 1600)
  assert.deepEqual([turned.width, turned.height, await tint(turned.file, 30, 5), await tint(turned.file, 30, 90)], [64, 96, 'r', 'b'], 'photo prise debout')
})
test('photos : un fichier qui n’en est pas une est refusé, sans rien laisser', async () => {
  const before = readdirSync(filePath('.')).length
  for (const content of ['bonjour', 'BMxxxxxxxxxxxxxxxxxx', '\0\0\0\x18ftypheic\0\0\0\0', '']) {
    writeFileSync(join(dir, 'faux'), content, 'latin1')
    await assert.rejects(saveImage(join(dir, 'faux'), 512), { status: 400 })
  }
  assert.equal(readdirSync(filePath('.')).length, before)
})
