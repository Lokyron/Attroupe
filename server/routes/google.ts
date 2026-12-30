import type { Express, Response } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { config } from '../lib/config.ts'
import { newToken } from '../lib/crypto.ts'
import { get, insert, now, run, tx, uid, update } from '../lib/db.ts'
import { notFound, openSession, throttle } from '../lib/http.ts'

const COOKIE = 'attroupe_google'
const cookie = { httpOnly: true, sameSite: 'lax', secure: config.baseUrl.startsWith('https:'), path: '/api/auth/google' } as const
const back = () => `${config.baseUrl}/api/auth/google/retour`
const zProfile = z.object({ sub: z.string().min(1).max(255), email: z.email().max(200), email_verified: z.boolean().default(false), name: z.string().optional() })

async function profileOf(code: string): Promise<z.output<typeof zProfile>> {
  const signal = AbortSignal.timeout(10_000)
  const t = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal, body: new URLSearchParams({ client_id: config.googleId!, client_secret: config.googleSecret!, code, redirect_uri: back(), grant_type: 'authorization_code' }),
  })
  if (!t.ok) throw new Error(`jeton refusé (${t.status})`)
  const { access_token } = z.object({ access_token: z.string().min(1) }).parse(await t.json())
  const p = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { signal, headers: { authorization: `Bearer ${access_token}` } })
  if (!p.ok) throw new Error(`profil refusé (${p.status})`)
  return zProfile.parse(await p.json())
}

function freeUsername(email: string): string {
  const root = email.split('@')[0]!.normalize('NFD').replace(/[^\w.-]/g, '').slice(0, 24).padEnd(3, '_')
  for (let n = 1; ; n++) { const name = n === 1 ? root : `${root}${n}`; if (!get('SELECT 1 FROM users WHERE username = ?', name)) return name }
}
/** Compte lié à cette identité Google : déjà lié, sinon même adresse attestée par Google, sinon nouveau. Null = adresse non attestée. */
function accountOf(p: z.output<typeof zProfile>): string | null {
  return tx(() => {
    const linked = get('SELECT id FROM users WHERE google_sub = ? AND deleted_at IS NULL', p.sub)
    if (linked) return linked.id
    if (!p.email_verified) return null
    const same = get('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL', p.email)
    if (same) {
      // Adresse jamais confirmée ici : quelqu'un d'autre a pu créer ce compte. Son mot de passe et ses sessions tombent.
      if (!same.email_verified_at) { update('users', { password_hash: '' }, 'id = ?', same.id); run('DELETE FROM sessions WHERE user_id = ?', same.id) }
      update('users', { google_sub: p.sub, email_verified_at: same.email_verified_at ?? now() }, 'id = ?', same.id)
      return same.id
    }
    const id = uid()
    insert('users', { id, email: p.email.toLowerCase(), username: freeUsername(p.email), password_hash: '', google_sub: p.sub, display_name: (p.name?.trim() || p.email.split('@')[0]!).slice(0, 60), email_verified_at: now(), created_at: now() })
    return id
  })
}

export function googleRoutes(app: Express): void {
  app.get('/api/auth/methodes', (_req, res) => void res.json({ google: !!config.googleId }))
  app.get('/api/auth/google', (req, res) => {
    if (!config.googleId) throw notFound('google.absent', "La connexion Google n'est pas activée ici.")
    throttle(`google:${req.ip}`, 50)
    const state = newToken()
    res.cookie(COOKIE, state, { ...cookie, maxAge: 600_000 })
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: config.googleId, redirect_uri: back(), response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' })}`)
  })
  app.get('/api/auth/google/retour', async (req, res) => {
    const fail = (r: Response, why: string) => r.redirect(`/connexion?google=${why}`)
    if (!config.googleId) return fail(res, 'echec')
    throttle(`google:${req.ip}`, 50)
    const expected = Buffer.from(/(?:^|;\s*)attroupe_google=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '')
    const given = Buffer.from(typeof req.query.state === 'string' ? req.query.state : '')
    res.clearCookie(COOKIE, cookie)
    if (req.query.error) return fail(res, 'annule')
    if (!expected.length || expected.length !== given.length || !timingSafeEqual(expected, given) || typeof req.query.code !== 'string') return fail(res, 'echec')
    try {
      const id = accountOf(await profileOf(req.query.code))
      if (!id) return fail(res, 'adresse')
      if (get('SELECT suspended_at FROM users WHERE id = ?', id)!.suspended_at) return fail(res, 'suspendu')
      openSession(req, res, id)
      res.redirect('/')
    } catch (e) { console.error('[google]', (e as Error).message); fail(res, 'echec') }
  })
}
