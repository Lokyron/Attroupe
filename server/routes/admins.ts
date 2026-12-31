// Qui entre dans l'espace d'administration : connexion, double authentification, comptes administrateurs.
import type { Express, NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import type { AdminMe, AdminPerson } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { decrypt, encrypt, hash, hashPassword, newToken, verifyPassword } from '../lib/crypto.ts'
import { all, get, insert, now, run, uid, update, type Row } from '../lib/db.ts'
import { sendMail } from '../lib/deliver.ts'
import { clearThrottle, conflict, HttpError, notFound, parse, throttle, zText } from '../lib/http.ts'
import { matchStep, newSecret, otpUrl, recoveryCodes } from '../lib/totp.ts'
import { zEmail, zPassword } from './auth.ts'

const COOKIE = 'attroupe_admin', HOURS = 12, INVITE_HOURS = 48
const cookie = { httpOnly: true, sameSite: 'strict', secure: config.baseUrl.startsWith('https:'), path: '/api/admin' } as const
const dummy = await hashPassword(newToken()) // mot de passe que personne ne connaît
const later = (hours: number) => new Date(Date.now() + hours * 36e5).toISOString()

const tokenOf = (req: Request) => /(?:^|;\s*)attroupe_admin=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]
export function requirePlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = tokenOf(req)
  const a = token && get('SELECT a.* FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?', hash(token), now())
  if (!a) throw new HttpError(401, 'admin.session', 'Connecte-toi à l’espace administrateur.')
  res.locals.admin = a
  next()
}
export const log = (res: Response, text: string) => insert('admin_log', { id: uid(), admin_login: res.locals.admin.login, text, created_at: now() })

const me = (a: Row): AdminMe => ({ id: a.id, email: a.login, twoFactor: !!a.totp_enc, recoveryLeft: a.recovery_json ? JSON.parse(a.recovery_json).length : 0 })
function open(res: Response, a: Row): void {
  const token = newToken()
  run('DELETE FROM admin_sessions WHERE expires_at < ?', now())
  insert('admin_sessions', { token_hash: hash(token), admin_id: a.id, created_at: now(), expires_at: later(HOURS) })
  res.cookie(COOKIE, token, { ...cookie, maxAge: HOURS * 36e5 }).json(me(a))
}
const closeOthers = (req: Request, id: string) => run('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash <> ?', id, hash(tokenOf(req)!))
/** Vérifie et consomme un code : celui de l'application, ou un code de secours. */
function useCode(id: string, typed: string): boolean {
  throttle(`admin-code:${id}`, 10)
  const a = get('SELECT * FROM admins WHERE id = ?', id)!, code = typed.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (/^\d{6}$/.test(code)) {
    const step = matchStep(decrypt(a.totp_enc), code, Number(a.totp_step ?? 0))
    if (step === null) return false
    update('admins', { totp_step: String(step) }, 'id = ?', id)
  } else {
    const left = JSON.parse(a.recovery_json ?? '[]') as string[], h = hash(code)
    if (!left.includes(h)) return false
    update('admins', { recovery_json: JSON.stringify(left.filter((x) => x !== h)) }, 'id = ?', id)
  }
  clearThrottle(`admin-code:${id}`)
  return true
}
const badCode = () => new HttpError(403, 'code.faux', 'Ce code ne marche pas. Attends le suivant et réessaie.')
async function checkPassword(a: Row, password: string): Promise<void> {
  throttle(`admin-motdepasse:${a.id}`, 8)
  if (!(await verifyPassword(password, a.password_hash))) throw new HttpError(403, 'mot_de_passe.faux', 'Mot de passe actuel incorrect.')
  clearThrottle(`admin-motdepasse:${a.id}`)
}
const zNow = z.string().min(1).max(200)
const free = (email: string, id = '') => { if (get('SELECT 1 FROM admins WHERE login = ? AND id <> ?', email, id)) throw conflict('admin.existe', 'Cette adresse a déjà un accès administrateur.') }

/** À poser avant requirePlatformAdmin. */
export function adminEntry(app: Express): void {
  app.post('/api/admin/connexion', async (req, res) => {
    const b = parse(z.strictObject({ email: zText(200), password: zNow, code: z.string().trim().max(40).optional() }), req.body)
    const key = `admin:${req.ip}`
    throttle(key, 12); throttle('admin:tous', 60)
    const a = get('SELECT * FROM admins WHERE login = ?', b.email)
    if (!(await verifyPassword(b.password, a?.password_hash ?? dummy)) || !a) throw new HttpError(401, 'identifiants.refuses', 'E-mail ou mot de passe incorrect.')
    if (a.totp_enc) {
      if (!b.code) throw new HttpError(401, 'code.requis', 'Entre le code de ton application d’authentification.')
      if (!useCode(a.id, b.code)) throw badCode()
    }
    clearThrottle(key)
    open(res, get('SELECT * FROM admins WHERE id = ?', a.id)!)
  })
  app.post('/api/admin/invitation', async (req, res) => {
    const b = parse(z.strictObject({ token: zText(200), password: zPassword }), req.body)
    throttle(`admin-invitation:${req.ip}`, 10)
    const password_hash = await hashPassword(b.password), h = hash(b.token)
    const a = get('SELECT * FROM admins WHERE invite_hash = ? AND invite_until > ?', h, now())
    if (!a) throw new HttpError(410, 'invitation.perimee', 'Ce lien a expiré ou a déjà servi. Demande-en un nouveau.')
    update('admins', { password_hash, invite_hash: null, invite_until: null }, 'id = ?', a.id)
    insert('admin_log', { id: uid(), admin_login: a.login, text: 'Accès administrateur activé', created_at: now() })
    open(res, a)
  })
}
export function adminPeople(app: Express): void {
  app.get('/api/admin/session', (_req, res) => void res.json(me(res.locals.admin)))
  app.post('/api/admin/deconnexion', (req, res) => { run('DELETE FROM admin_sessions WHERE token_hash = ?', hash(tokenOf(req)!)); res.clearCookie(COOKIE, cookie).json({ ok: true }) })
  app.post('/api/admin/mot-de-passe', async (req, res) => {
    const b = parse(z.strictObject({ current: zNow, password: zPassword }), req.body), a = res.locals.admin as Row
    await checkPassword(a, b.current)
    update('admins', { password_hash: await hashPassword(b.password) }, 'id = ?', a.id)
    closeOthers(req, a.id)
    log(res, 'Mot de passe administrateur changé')
    res.json({ ok: true })
  })
  app.post('/api/admin/email', async (req, res) => {
    const b = parse(z.strictObject({ email: zEmail, current: zNow }), req.body), a = res.locals.admin as Row
    await checkPassword(a, b.current)
    free(b.email, a.id)
    log(res, `Adresse de connexion changée pour ${b.email}`)
    update('admins', { login: b.email }, 'id = ?', a.id)
    res.json({ ok: true })
  })

  // ---------- Double authentification
  app.post('/api/admin/2fa', async (req, res) => {
    const b = parse(z.strictObject({ current: zNow }), req.body), a = res.locals.admin as Row
    await checkPassword(a, b.current)
    if (get('SELECT totp_enc t FROM admins WHERE id = ?', a.id)!.t) throw conflict('2fa.active', 'La double authentification est déjà active.')
    const secret = newSecret()
    update('admins', { totp_pending_enc: encrypt(secret) }, 'id = ?', a.id)
    res.json({ secret, url: otpUrl(secret, a.login) })
  })
  app.post('/api/admin/2fa/activation', (req, res) => {
    const b = parse(z.strictObject({ code: z.string().trim().max(20) }), req.body), a = res.locals.admin as Row
    throttle(`admin-code:${a.id}`, 10)
    if (!a.totp_pending_enc || a.totp_enc) throw conflict('2fa.etape', 'Recommence depuis le début.')
    const step = matchStep(decrypt(a.totp_pending_enc), b.code.replace(/\D/g, ''))
    if (step === null) throw badCode()
    clearThrottle(`admin-code:${a.id}`)
    const codes = recoveryCodes()
    update('admins', { totp_enc: a.totp_pending_enc, totp_pending_enc: null, totp_step: String(step), recovery_json: JSON.stringify(codes.map((c) => hash(c.replace('-', '')))) }, 'id = ?', a.id)
    closeOthers(req, a.id)
    log(res, 'Double authentification activée')
    res.json({ codes })
  })
  app.post('/api/admin/2fa/arret', async (req, res) => {
    const b = parse(z.strictObject({ current: zNow, code: zText(40) }), req.body), a = res.locals.admin as Row
    await checkPassword(a, b.current)
    if (!a.totp_enc) throw conflict('2fa.inactive', 'La double authentification n’est pas active.')
    if (!useCode(a.id, b.code)) throw badCode()
    update('admins', { totp_enc: null, totp_step: null, recovery_json: null }, 'id = ?', a.id)
    log(res, 'Double authentification arrêtée')
    res.json({ ok: true })
  })

  // ---------- Les administrateurs
  /** Lien valable une fois, où la personne choisit son mot de passe. Il part par e-mail et s'affiche aussi, à copier. */
  function invite(id: string, email: string): { url: string } {
    const token = newToken(), url = `${config.baseUrl}/admin#invitation=${token}`
    update('admins', { invite_hash: hash(token), invite_until: later(INVITE_HOURS) }, 'id = ?', id)
    void sendMail(email, 'Ton accès administrateur Attroupe', `Tu as maintenant accès à l’administration d’Attroupe. Choisis ton mot de passe avec ce lien, valable 48 h :\n${url}`)
    return { url }
  }
  app.get('/api/admin/admins', (_req, res) => res.json(all('SELECT a.*, (SELECT max(created_at) FROM admin_sessions s WHERE s.admin_id = a.id) seen FROM admins a ORDER BY a.created_at').map((a): AdminPerson => ({
    id: a.id, email: a.login, twoFactor: !!a.totp_enc, createdAt: a.created_at, invited: a.invite_hash ? (a.invite_until > now() ? 'pending' : 'expired') : null, me: a.id === res.locals.admin.id,
  }))))
  app.post('/api/admin/admins', async (req, res) => {
    const b = parse(z.strictObject({ email: zEmail, current: zNow }), req.body)
    await checkPassword(res.locals.admin, b.current)
    free(b.email)
    const id = uid(); insert('admins', { id, login: b.email, password_hash: dummy, created_at: now() })
    log(res, `Administrateur ${b.email} ajouté`)
    res.status(201).json(invite(id, b.email))
  })
  app.post('/api/admin/admins/:id/invitation', (req, res) => {
    const a = get('SELECT * FROM admins WHERE id = ? AND invite_hash IS NOT NULL', String(req.params.id))
    if (!a) throw notFound('admin.introuvable', 'Cette personne a déjà activé son accès.')
    log(res, `Nouveau lien d’accès pour ${a.login}`)
    res.json(invite(a.id, a.login))
  })
  app.post('/api/admin/admins/:id/retrait', async (req, res) => {
    const b = parse(z.strictObject({ current: zNow }), req.body)
    await checkPassword(res.locals.admin, b.current)
    const a = get('SELECT * FROM admins WHERE id = ?', String(req.params.id))
    if (!a) throw notFound('admin.introuvable', 'Cet administrateur est introuvable.')
    if (a.id === res.locals.admin.id) throw conflict('admin.soi', 'Tu ne peux pas retirer ton propre accès. Demande à un autre administrateur.')
    run('DELETE FROM admins WHERE id = ?', a.id) // ses sessions partent avec
    log(res, `Accès administrateur de ${a.login} retiré`)
    res.json({ ok: true })
  })
}
