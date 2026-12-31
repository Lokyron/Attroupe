import type { Express, Request, Response } from 'express'
import { config } from '../lib/config.ts'
import { checkMediaUrl } from '../lib/crypto.ts'
import { get } from '../lib/db.ts'
import { HttpError, notFound } from '../lib/http.ts'
import { call, immichDown, immichOf } from '../lib/immich.ts'
import { thumbName } from './albums.ts'

const VIDEO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480"><rect width="480" height="480" fill="#3a3f45"/><path d="M190 150v180l150-90z" fill="#e8eaed"/></svg>'
const missing = () => notFound('media.introuvable', "Ce fichier n'existe plus.")

/** sendFile gère les requêtes Range (lecture et avance rapide des vidéos). */
function send(res: Response, file: string, mime: string): void {
  res.sendFile(file, { root: config.filesDir, cacheControl: false, headers: { 'Content-Type': mime } }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: { code: 'media.introuvable', message: "Ce fichier n'existe plus." } })
  })
}
async function fromImmich(req: Request, res: Response, p: Record<string, any>, size: string): Promise<void> {
  const group = get('SELECT * FROM groups WHERE id = ?', p.group_id)!
  const c = immichOf(group)
  if (!c) throw immichDown("Immich n'est plus branché à ce groupe : cette photo n'est pas disponible.")
  const original = size === 'full' && p.kind === 'video'
  const range = original ? req.get('range') : undefined
  const r = await call(c, `/api/assets/${encodeURIComponent(p.ref)}/${original ? 'original' : `thumbnail?size=${size === 'full' ? 'preview' : 'thumbnail'}`}`,
    { maxBytes: 110_000_000, timeoutMs: 120_000, headers: range ? { range } : {} })
  const type = String(r.headers['content-type'] ?? '')
  res.status(r.status)
  if (r.headers['content-range']) res.set('Content-Range', String(r.headers['content-range']))
  if (original) res.set('Accept-Ranges', 'bytes')
  // Le type annoncé par un serveur tiers n'est repris que s'il est inoffensif.
  res.set('Content-Type', original ? p.mime : /^image\/(jpeg|png|webp|gif)$/.test(type) ? type : 'image/jpeg').end(r.body)
}

export function mediaRoutes(app: Express): void {
  app.get('/media/:kind/:id/:size', async (req, res) => {
    const { kind, id, size } = req.params as Record<string, string>
    if (!checkMediaUrl(req.path, req.query.exp, req.query.sig)) throw new HttpError(403, 'media.lien_expire', 'Ce lien a expiré. Recharge la page.')
    res.set('Cache-Control', 'private, max-age=43200')
    if (kind === 'avatar') {
      const u = get('SELECT avatar_file FROM users WHERE id = ?', id!)
      if (!u?.avatar_file) throw missing()
      return send(res, u.avatar_file, 'image/webp')
    }
    if (kind === 'cover') {
      const g = get('SELECT cover_file FROM groups WHERE id = ?', id!)
      if (!g?.cover_file) throw missing()
      return send(res, g.cover_file, 'image/webp')
    }
    if (kind === 'file') {
      const f = get('SELECT * FROM message_files WHERE id = ?', id!)
      if (!f) throw missing()
      // Seules les images que nous avons réencodées s'affichent dans la page.
      if (f.mime === 'image/webp') return send(res, f.file, f.mime)
      res.attachment(f.name)
      return send(res, f.file, f.mime)
    }
    if (kind === 'demande') {
      const f = get('SELECT f.file FROM request_files f JOIN requests r ON r.id = f.request_id WHERE f.id = ? AND r.deleted_at IS NULL', id!)
      if (!f) throw missing()
      return send(res, f.file, 'image/webp')
    }
    if (kind !== 'photo') throw missing()
    const p = get('SELECT * FROM photos WHERE id = ? AND deleted_at IS NULL', id!)
    if (!p) throw missing()
    if (p.storage === 'immich') return fromImmich(req, res, p, size!)
    if (size !== 'thumb') return send(res, p.ref, p.mime)
    if (p.kind === 'video') return void res.type('image/svg+xml').send(VIDEO_SVG)
    send(res, thumbName(p.ref), 'image/webp')
  })
}
