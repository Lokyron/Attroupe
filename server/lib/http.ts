import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { config } from './config.ts'
import { hash, newToken } from './crypto.ts'
import { get, insert, now, run, uid, type Row } from './db.ts'
import { markActive } from './mesures.ts'

export class HttpError extends Error {
  status: number; code: string; details?: unknown
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message); this.status = status; this.code = code; this.details = details
  }
}
export const notFound = (code: string, message: string) => new HttpError(404, code, message)
export const forbidden = (code = 'droit.requis', message = "Tu n'as pas le droit de faire ça ici.") => new HttpError(403, code, message)
export const suspended = () => new HttpError(403, 'compte.suspendu', 'Ton compte est suspendu. Écris à la personne qui gère Attroupe pour en savoir plus.')
export const conflict = (code: string, message: string, details?: unknown) => new HttpError(409, code, message, details)

/** Valide un corps ou des paramètres. Utiliser des schémas `z.strictObject`. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input ?? {})
  if (r.success) return r.data
  const first = r.error.issues[0]
  throw new HttpError(400, 'requete.invalide', `Vérifie le champ « ${first?.path.join('.') || 'formulaire'} ».`, r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })))
}
export const zInstant = z.iso.datetime({ offset: true }).transform((s) => new Date(s).toISOString())
export const zDay = z.iso.date()
export const zText = (max: number) => z.string().trim().min(1).max(max)
export const zTextOrNull = (max: number) => z.string().trim().max(max).nullable().transform((s) => s || null)

// ---------- Session
const DAYS = 60
const COOKIE = 'attroupe'
export function openSession(req: Request, res: Response, userId: string): void {
  const token = newToken(); const ua = req.get('user-agent') ?? ''
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Autre appareil'
  insert('sessions', { id: uid(), user_id: userId, token_hash: hash(token), label: device, created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + DAYS * 864e5).toISOString() })
  markActive(userId)
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https:'), maxAge: DAYS * 864e5, path: '/' })
}
export function closeSession(req: Request, res: Response): void {
  if (req.session) run('DELETE FROM sessions WHERE id = ?', req.session.id)
  res.clearCookie(COOKIE, { path: '/' })
}

declare global {
  namespace Express {
    interface Request { user: Row; session: Row | undefined; group: Row; member: Row }
  }
}
export function readSession(req: Request, _res: Response, next: NextFunction): void {
  const token = /(?:^|;\s*)attroupe=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]
  if (token) {
    const s = get('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?', hash(token), now())
    const u = s && get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND suspended_at IS NULL', s.user_id)
    if (s && u) {
      req.session = s; req.user = u
      if (Date.now() - Date.parse(s.last_seen_at) > 300_000) { run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', now(), s.id); markActive(u.id) }
    }
  }
  next()
}
export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw new HttpError(401, 'session.requise', 'Connecte-toi pour continuer.')
  next()
}
/** Posé une seule fois sur /api/groupes/:g : req.group et req.member (mon appartenance active). */
export function requireMember(req: Request, _res: Response, next: NextFunction): void {
  const g = String(req.params.g)
  const m = get("SELECT * FROM memberships WHERE group_id = ? AND user_id = ? AND status = 'active'", g, req.user.id)
  const group = m && get('SELECT * FROM groups WHERE id = ? AND deleted_at IS NULL', g)
  if (!m || !group) throw notFound('groupe.introuvable', "Ce groupe n'existe pas, ou tu n'en fais pas partie.")
  req.group = group; req.member = m
  next()
}
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (req.member.role !== 'admin') throw forbidden('droit.admin_requis', 'Seul un admin du groupe peut faire ça.')
  next()
}
/** Protection CSRF : toute écriture doit venir de notre propre origine. */
export function checkOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  let host = ''
  try { host = new URL(req.get('origin') ?? '').host } catch { /* origine absente */ }
  if (host !== req.get('host') && host !== new URL(config.baseUrl).host) throw new HttpError(403, 'origine.refusee', 'Requête refusée : origine inconnue.')
  next()
}

// ---------- Cadence en mémoire
const hits = new Map<string, { n: number; until: number }>()
/** Lève 429 au-delà de `max` appels par fenêtre de 15 min pour cette clé. */
export function throttle(key: string, max: number, cost = 1): void {
  const t = Date.now(); let h = hits.get(key)
  if (!h || h.until < t) hits.set(key, (h = { n: 0, until: t + 900_000 }))
  if (h.n + cost > max) throw new HttpError(429, 'cadence.depassee', 'Trop de tentatives. Réessaie dans quelques minutes.')
  h.n += cost
}
export const clearThrottle = (key: string) => void hits.delete(key)
setInterval(() => { const t = Date.now(); for (const [k, h] of hits) if (h.until < t) hits.delete(k) }, 300_000).unref()
