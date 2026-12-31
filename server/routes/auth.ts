import type { Express } from 'express'
import { z } from 'zod'
import { config } from '../lib/config.ts'
import { hash, hashPassword, newToken, verifyPassword } from '../lib/crypto.ts'
import { get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { sendMail } from '../lib/deliver.ts'
import { clearThrottle, closeSession, conflict, HttpError, openSession, parse, suspended, throttle, zText } from '../lib/http.ts'
import { meView } from './moi.ts'

export const zPassword = z.string().min(10).max(200)
export const zEmail = z.string().trim().toLowerCase().pipe(z.email().max(200))
const dummy = await hashPassword(newToken()) // vérifié quand le compte n'existe pas : temps constant

export function sendVerification(user: Row): void {
  const token = newToken()
  insert('user_tokens', { token_hash: hash(token), user_id: user.id, kind: 'verify', expires_at: new Date(Date.now() + 2 * 864e5).toISOString() })
  void sendMail(user.email, 'Confirme ton adresse', `Confirme ton adresse e-mail pour Attroupe :\n${config.baseUrl}/verification#jeton=${token}`)
}
/** Consomme un jeton à usage unique et rend le compte concerné. */
function useToken(token: string, kind: 'verify' | 'reset'): string {
  const t = get('SELECT * FROM user_tokens WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ?', hash(token), kind, now())
  if (!t) throw new HttpError(410, 'jeton.mort', "Ce lien n'est plus valable. Demandes-en un nouveau.")
  run('UPDATE user_tokens SET used_at = ? WHERE token_hash = ?', now(), t.token_hash)
  return t.user_id
}

export function authRoutes(app: Express): void {
  app.post('/api/auth/inscription', async (req, res) => {
    throttle(`inscription:${req.ip}`, 20)
    const b = parse(z.strictObject({ email: zEmail, username: z.string().trim().regex(/^[\w.-]{3,30}$/), password: zPassword, displayName: zText(60) }), req.body)
    const passwordHash = await hashPassword(b.password)
    if (get('SELECT 1 FROM users WHERE email = ?', b.email)) throw conflict('compte.existe', 'Un compte existe déjà avec cette adresse. Connecte-toi.')
    if (get('SELECT 1 FROM users WHERE username = ?', b.username)) throw conflict('nom.pris', 'Ce pseudo est pris. Choisis-en un autre.')
    const id = uid()
    insert('users', { id, email: b.email, username: b.username, password_hash: passwordHash, display_name: b.displayName, email_verified_at: config.brevoKey ? null : now(), created_at: now() })
    const user = get('SELECT * FROM users WHERE id = ?', id)!
    if (config.brevoKey) sendVerification(user)
    openSession(req, res, id)
    res.status(201).json(meView(user))
  })
  app.post('/api/auth/connexion', async (req, res) => {
    const b = parse(z.strictObject({ login: zText(200), password: z.string().min(1).max(200) }), req.body)
    const key = `connexion:${req.ip}:${b.login.toLowerCase()}`
    throttle(key, 10); throttle(`connexion:${req.ip}`, 50)
    const user = get('SELECT * FROM users WHERE (email = ? OR username = ?) AND deleted_at IS NULL', b.login, b.login)
    const ok = await verifyPassword(b.password, user?.password_hash || dummy)
    if (!user || !ok) throw new HttpError(401, 'identifiants.refuses', 'Identifiant ou mot de passe incorrect. Vérifie et réessaie.')
    clearThrottle(key)
    if (user.suspended_at) throw suspended()
    openSession(req, res, user.id)
    res.json(meView(user))
  })
  app.post('/api/auth/deconnexion', (req, res) => { closeSession(req, res); res.json({ ok: true }) })
  app.post('/api/auth/mot-de-passe/oubli', (req, res) => {
    throttle(`oubli:${req.ip}`, 5)
    const b = parse(z.strictObject({ email: zEmail }), req.body)
    const user = get('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL', b.email)
    if (user) {
      const token = newToken()
      insert('user_tokens', { token_hash: hash(token), user_id: user.id, kind: 'reset', expires_at: new Date(Date.now() + 3_600_000).toISOString() })
      void sendMail(user.email, 'Nouveau mot de passe', `Choisis un nouveau mot de passe (lien valable 1 h) :\n${config.baseUrl}/reinitialisation#jeton=${token}`)
    }
    res.status(202).json({ ok: true })
  })
  app.post('/api/auth/mot-de-passe/reinitialisation', async (req, res) => {
    const b = parse(z.strictObject({ token: zText(200), password: zPassword }), req.body)
    const passwordHash = await hashPassword(b.password)
    tx(() => {
      const userId = useToken(b.token, 'reset')
      update('users', { password_hash: passwordHash }, 'id = ?', userId)
      run('UPDATE users SET email_verified_at = coalesce(email_verified_at, ?) WHERE id = ?', now(), userId)
      run('DELETE FROM sessions WHERE user_id = ?', userId)
      run("UPDATE user_tokens SET used_at = ? WHERE user_id = ? AND kind = 'reset' AND used_at IS NULL", now(), userId)
    })
    res.json({ ok: true })
  })
  app.post('/api/auth/email/verification', (req, res) => {
    const b = parse(z.strictObject({ token: zText(200) }), req.body)
    tx(() => update('users', { email_verified_at: now() }, 'id = ?', useToken(b.token, 'verify')))
    res.json({ ok: true })
  })
}
