import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import { config } from './lib/config.ts'
import { get } from './lib/db.ts'
import { subscribe, userChannel } from './lib/domain.ts'
import { checkOrigin, HttpError, readSession, requireMember, requireUser } from './lib/http.ts'
import { health } from './lib/mesures.ts'
import { adminRoutes } from './routes/admin.ts'
import * as A from './routes/a.ts'
import * as B from './routes/b.ts'

export const app = express()
app.disable('x-powered-by')
if (config.trustProxy) app.set('trust proxy', 1)
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  })
  next()
})
app.get('/api/sante', (_req, res) => { get('SELECT 1'); res.json({ ok: true, version: '1.0.0' }) })
app.use(express.json({ limit: '256kb' }))
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() }, checkOrigin, readSession)

A.publicRoutes(app); B.publicRoutes(app)          // sans session (dont /ical et /media)
adminRoutes(app)                                  // /api/admin/*, session à part
app.use('/api/moi', requireUser)
app.use('/api/groupes', requireUser)
app.get('/api/moi/temps-reel', (req, res) => subscribe(userChannel(req.user.id), { res, userId: req.user.id, sessionId: req.session!.id }))
A.meRoutes(app); B.meRoutes(app)                  // /api/moi/* et POST /api/groupes
const group = express.Router({ mergeParams: true }) // tout ce qui est sous un groupe
app.use('/api/groupes/:g', requireMember, group)
group.get('/temps-reel', (req, res) => subscribe(req.group.id, { res, userId: req.user.id, sessionId: req.session!.id }))
A.groupRoutes(group); B.groupRoutes(group)
app.use('/api', () => { throw new HttpError(404, 'route.introuvable', "Cette adresse n'existe pas.") })

const dist = resolve('client/dist')
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, setHeaders: (res, p) => res.set('Cache-Control', p.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') }))
  app.get('/{*path}', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(join(dist, 'index.html')))
}
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return void res.end()
  if (err instanceof HttpError) return void res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } })
  if (err?.name === 'MulterError') return void res.status(413).json({ error: { code: 'fichier.refuse', message: 'Fichier trop lourd ou trop de fichiers à la fois.' } })
  if (err?.type?.startsWith?.('entity.')) return void res.status(400).json({ error: { code: 'requete.invalide', message: 'Requête illisible.' } })
  health.errors++; console.error(err)
  res.status(500).json({ error: { code: 'serveur.erreur', message: 'Le serveur a eu un souci. Réessaie dans un instant.' } })
})
