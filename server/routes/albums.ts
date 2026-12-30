import { open, readFile, rename } from 'node:fs/promises'
import type { Request, Router } from 'express'
import { z } from 'zod'
import sharp from 'sharp'
import type { Album, AlbumSummary, ImmichState, Photo } from '../../shared/api.ts'
import { encrypt, mediaUrl } from '../lib/crypto.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { emit, markSubjectRead, memberRefs } from '../lib/domain.ts'
import { filePath, removeFile, saveImage, upload } from '../lib/files.ts'
import { forbidden, HttpError, notFound, parse, requireAdmin, throttle, zText } from '../lib/http.ts'
import { addToAlbum, createAlbum, immichOf, testImmich, uploadAsset } from '../lib/immich.ts'
import { gesture, seen, type Gesture } from '../lib/lots.ts'
import { eventIn } from '../lib/portee.ts'
import { quote } from '../lib/textes.ts'

const photoRows = (albumId: string, groupId: string) =>
  all('SELECT * FROM photos WHERE group_id = ? AND album_id = ? AND deleted_at IS NULL ORDER BY coalesce(taken_at, created_at), created_at', groupId, albumId)

export function albumSummary(row: Row, groupId: string): AlbumSummary {
  const photos = photoRows(row.id, groupId)
  const cover = photos.find((p) => p.kind === 'photo') ?? photos[0]
  const event = row.event_id ? get('SELECT starts_at FROM events WHERE group_id = ? AND id = ?', groupId, row.event_id) : undefined
  return {
    id: row.id, groupId, eventId: row.event_id, title: row.title, count: photos.length,
    coverUrl: cover ? mediaUrl('photo', cover.id, 'thumb') : null, date: event?.starts_at ?? row.created_at,
  }
}
function albumView(req: Request, row: Row): Album {
  const refs = memberRefs(req.group.id)
  return {
    ...albumSummary(row, req.group.id),
    photos: photoRows(row.id, req.group.id).map((p): Photo => ({
      id: p.id, kind: p.kind, thumbUrl: mediaUrl('photo', p.id, 'thumb'), url: mediaUrl('photo', p.id), width: p.width, height: p.height,
      takenAt: p.taken_at, addedBy: refs.get(p.added_by)!, canDelete: p.added_by === req.member.id || req.member.role === 'admin',
    })),
  }
}
function find(req: Request): Row {
  const a = get('SELECT * FROM albums WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, String(req.params.a))
  if (!a) throw notFound('album.introuvable', "Cet album n'existe plus.")
  return a
}

// ---------- Reconnaissance des fichiers
/** Vidéo d'après les octets d'en-tête (jamais d'après le type annoncé) ; null = à traiter comme image. */
async function videoMime(path: string): Promise<string | null> {
  const h = Buffer.alloc(12)
  const f = await open(path)
  try { await f.read(h, 0, 12, 0) } finally { await f.close() }
  if (h.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm'
  if (h.toString('latin1', 4, 8) !== 'ftyp') return null
  const brand = h.toString('latin1', 8, 12)
  if (/^(hei|hev|mif1|msf1|avi[fs])/.test(brand)) return null
  return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4'
}
/** Date de prise de vue (DateTimeOriginal) lue dans le bloc EXIF ; null si absente ou illisible. */
export function exifDate(exif: Buffer | undefined): string | null {
  if (!exif) return null
  try {
    const t = exif.toString('latin1', 0, 4) === 'Exif' ? exif.subarray(6) : exif
    const le = t.toString('latin1', 0, 2) === 'II'
    const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o))
    const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o))
    const entry = (ifd: number, tag: number) => { for (let i = 0; i < u16(ifd); i++) if (u16(ifd + 2 + i * 12) === tag) return ifd + 2 + i * 12 }
    const sub = entry(u32(4), 0x8769)
    const e = sub === undefined ? undefined : entry(u32(sub + 8), 0x9003)
    if (e === undefined) return null
    const s = t.toString('latin1', u32(e + 8), u32(e + 8) + 19)
    const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(s)
    return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`).toISOString() : null
  } catch { return null }
}

interface Stored { kind: 'photo' | 'video'; storage: 'local' | 'immich'; ref: string; mime: string; width: number | null; height: number | null; takenAt: string | null }
const unreadable = () => new HttpError(400, 'image.invalide', 'Un fichier est illisible. Envoie des photos (JPEG, PNG, WebP) ou des vidéos (MP4, MOV, WebM).')
export const thumbName = (ref: string) => `${ref}.vignette`

async function storeLocal(f: Express.Multer.File): Promise<Stored> {
  const video = await videoMime(f.path)
  if (video) {
    await rename(f.path, filePath(`${f.filename}.video`))
    return { kind: 'video', storage: 'local', ref: `${f.filename}.video`, mime: video, width: null, height: null, takenAt: null }
  }
  const meta = await sharp(f.path).metadata().catch(() => { throw unreadable() })
  const main = await saveImage(f.path, 2560)
  const thumb = await saveImage(filePath(main.file), 480)
  await rename(filePath(thumb.file), filePath(thumbName(main.file)))
  return { kind: 'photo', storage: 'local', ref: main.file, mime: 'image/webp', width: main.width, height: main.height, takenAt: exifDate(meta.exif) }
}
async function storeImmich(c: NonNullable<ReturnType<typeof immichOf>>, f: Express.Multer.File, name: string): Promise<Stored> {
  const video = await videoMime(f.path)
  const meta = video ? null : await sharp(f.path).metadata().catch(() => { throw unreadable() })
  const takenAt = exifDate(meta?.exif)
  const mime = video ?? `image/${meta!.format}`
  const ref = await uploadAsset(c, await readFile(f.path), name, mime, takenAt ?? now())
  const turned = (meta?.orientation ?? 1) >= 5
  return { kind: video ? 'video' : 'photo', storage: 'immich', ref, mime, width: (turned ? meta?.height : meta?.width) ?? null, height: (turned ? meta?.width : meta?.height) ?? null, takenAt }
}
const dropLocal = (p: { storage: string; ref: string }) => (p.storage === 'local' ? Promise.all([removeFile(p.ref), removeFile(thumbName(p.ref))]) : null)

const zTitle = zText(120)
const receive = upload(100, 20).any()

function announce(req: Request, albumId: string, g: Gesture[]) {
  const a = get('SELECT * FROM albums WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, albumId)
  if (!a) return null
  const n = (kind: string, word: string) => { const c = g.filter((x) => x.what === kind).length; return c ? `${c} ${word}${c > 1 ? 's' : ''}` : '' }
  return { kind: 'photos_added' as const, title: `${req.user.display_name} a ajouté ${[n('photo', 'photo'), n('video', 'vidéo')].filter(Boolean).join(' et ')}`, body: `Dans l’album ${quote(a.title)}`, link: `/g/${req.group.id}/albums/${a.id}` }
}

export function albumRoutes(g: Router): void {
  g.get('/albums', (req, res) => {
    const rows = all('SELECT * FROM albums WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', req.group.id)
    res.json(rows.map((r) => albumSummary(r, req.group.id)).sort((a, b) => b.date.localeCompare(a.date)))
  })
  g.post('/albums', (req, res) => {
    const b = parse(z.strictObject({ title: zTitle, eventId: z.string().nullish() }), req.body)
    if (b.eventId) eventIn(req.group.id, b.eventId)
    const id = uid()
    insert('albums', { id, group_id: req.group.id, event_id: b.eventId ?? null, title: b.title, created_by: req.member.id, created_at: now() })
    emit(req.group.id, { topic: 'album', id })
    res.status(201).json(albumView(req, get('SELECT * FROM albums WHERE group_id = ? AND id = ?', req.group.id, id)!))
  })
  g.get('/albums/:a', (req, res) => {
    const a = find(req)
    markSubjectRead(req.user.id, `album:${a.id}`); seen(req.user.id, `album:${a.id}`)
    res.json(albumView(req, a))
  })
  g.patch('/albums/:a', (req, res) => {
    const a = find(req)
    const b = parse(z.strictObject({ title: zTitle.optional(), eventId: z.string().nullable().optional() }), req.body)
    if (b.eventId) eventIn(req.group.id, b.eventId)
    update('albums', { title: b.title, event_id: b.eventId }, 'group_id = ? AND id = ?', req.group.id, a.id)
    emit(req.group.id, { topic: 'album', id: a.id })
    res.json(albumView(req, find(req)))
  })
  g.delete('/albums/:a', (req, res) => {
    const a = find(req)
    update('albums', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, a.id)
    emit(req.group.id, { topic: 'album', id: a.id })
    res.json({ ok: true })
  })

  g.post('/albums/:a/photos', (req, _res, next) => { find(req); next() }, receive, async (req, res) => {
    const files = (req.files ?? []) as Express.Multer.File[]
    const done: Stored[] = []
    try {
      const a = find(req)
      if (!files.length) throw new HttpError(400, 'requete.invalide', 'Choisis au moins une photo ou une vidéo.')
      const immich = immichOf(req.group)
      let remote: string | null = a.immich_album_id
      if (immich && !remote) {
        remote = await createAlbum(immich, a.title)
        update('albums', { immich_album_id: remote }, 'group_id = ? AND id = ?', req.group.id, a.id)
      }
      for (const f of files) done.push(immich ? await storeImmich(immich, f, Buffer.from(f.originalname, 'latin1').toString('utf8')) : await storeLocal(f))
      if (immich) await addToAlbum(immich, remote!, done.map((p) => p.ref))
      tx(() => done.forEach((p) => insert('photos', {
        id: uid(), album_id: a.id, group_id: req.group.id, kind: p.kind, storage: p.storage, ref: p.ref, mime: p.mime,
        width: p.width, height: p.height, taken_at: p.takenAt, added_by: req.member.id, created_at: now(),
      })))
      emit(req.group.id, { topic: 'album', id: a.id })
      done.forEach((p) => gesture({ groupId: req.group.id, actorId: req.user.id, subject: `album:${a.id}`, item: p.ref, what: p.kind, label: '', text: (g) => announce(req, a.id, g) }))
      res.status(201).json(albumView(req, a))
    } catch (e) {
      await Promise.all(done.map(dropLocal))
      throw e
    } finally {
      // Les fichiers gardés ont été renommés ; le reste est temporaire.
      await Promise.all(files.map((f) => removeFile(f.filename)))
    }
  })
  g.delete('/albums/:a/photos/:p', async (req, res) => {
    const a = find(req)
    const p = get('SELECT * FROM photos WHERE group_id = ? AND album_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, a.id, String(req.params.p))
    if (!p) throw notFound('photo.introuvable', "Cette photo n'existe plus.")
    if (p.added_by !== req.member.id && req.member.role !== 'admin') throw forbidden('droit.requis', 'Seuls la personne qui a déposé la photo et les admins peuvent la supprimer.')
    update('photos', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, p.id)
    await dropLocal(p as any)
    emit(req.group.id, { topic: 'album', id: a.id })
    res.json(albumView(req, a))
  })

  // ---------- Branchement Immich
  const state = (req: Request): ImmichState => {
    const x = get('SELECT immich_url, immich_key_enc, immich_status FROM groups WHERE id = ?', req.group.id)!
    const connected = !!(x.immich_url && x.immich_key_enc)
    return { connected, url: req.member.role === 'admin' ? x.immich_url : null, status: connected ? (x.immich_status ?? 'ok') : null }
  }
  g.get('/immich', (req, res) => void res.json(state(req)))
  g.put('/immich', requireAdmin, async (req, res) => {
    const b = parse(z.strictObject({ url: z.url({ protocol: /^https?$/ }).max(500), apiKey: zText(200).regex(/^[\x21-\x7e]+$/) }), req.body)
    throttle(`immich:${req.group.id}`, 20)
    const url = b.url.replace(/\/+$/, '').replace(/\/api$/, '')
    await testImmich({ url, key: b.apiKey, groupId: '' })
    tx(() => {
      // Les albums distants n'ont plus de sens sur un autre serveur.
      if (req.group.immich_url !== url) run('UPDATE albums SET immich_album_id = NULL WHERE group_id = ?', req.group.id)
      update('groups', { immich_url: url, immich_key_enc: encrypt(b.apiKey), immich_status: 'ok' }, 'id = ?', req.group.id)
    })
    emit(req.group.id, { topic: 'group', id: req.group.id })
    res.json(state(req))
  })
  g.delete('/immich', requireAdmin, (req, res) => {
    update('groups', { immich_url: null, immich_key_enc: null, immich_status: null }, 'id = ?', req.group.id)
    emit(req.group.id, { topic: 'group', id: req.group.id })
    res.json(state(req))
  })
}
