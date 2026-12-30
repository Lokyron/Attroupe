// Espace d'administration. Session à part, posée sur /api/admin seulement : elle n'ouvre ni /api/moi ni /api/groupes.
// Aucune route d'ici ne lit un message, un titre d'événement, une liste, une dépense ou une photo.
import type { Express, NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import type { AdminAccount, AdminGroup, AdminLive, AdminTicket, AdminTrash } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { hash, hashPassword, newToken, verifyPassword } from '../lib/crypto.ts'
import { all, get, insert, now, run, uid, update, type Row } from '../lib/db.ts'
import { emit, journal, notify, online } from '../lib/domain.ts'
import { clearThrottle, conflict, HttpError, notFound, parse, throttle, zText, zTextOrNull } from '../lib/http.ts'
import { addJob } from '../lib/jobs.ts'
import { recordPresence } from '../lib/mesures.ts'
import { platformStats } from '../lib/statistiques.ts'
import { quote } from '../lib/textes.ts'
import { zPassword } from './auth.ts'
import { deleteAccount, identityOf, restoreAccount, setSuspended } from './comptes.ts'
import { cutoff, daysLeft } from './groupes.ts'
import { reply, ticketDetail, ticketView, zReply } from './suggestions.ts'

const COOKIE = 'attroupe_admin', HOURS = 12
const cookie = { httpOnly: true, sameSite: 'strict', secure: config.baseUrl.startsWith('https:'), path: '/api/admin' } as const
const dummy = await hashPassword(newToken())
const PAGE = 50
const STATUS: Record<AdminTicket['status'], string> = { new: 'nouvelle', doing: 'en cours', done: 'faite', declined: 'non retenue' }

const tokenOf = (req: Request) => /(?:^|;\s*)attroupe_admin=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]
function requirePlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = tokenOf(req)
  const a = token && get('SELECT a.* FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?', hash(token), now())
  if (!a) throw new HttpError(401, 'admin.session', 'Connecte-toi à l’espace administrateur.')
  res.locals.admin = a
  next()
}
const log = (res: Response, text: string) => insert('admin_log', { id: uid(), admin_login: res.locals.admin.login, text, created_at: now() })
const like = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`

const SEEN = "(SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id)", SEEN_DAY = '(SELECT max(day) FROM active_days d WHERE d.user_id = u.id)'
const account = (u: Row): AdminAccount => ({
  id: u.id, name: u.display_name, username: u.username, email: u.email, createdAt: u.created_at, lastSeenAt: u.seen, suspendedAt: u.suspended_at, google: !!u.google_sub, verified: !!u.email_verified_at, groups: u.groups,
})
const adminTicket = (t: Row): AdminTicket => ({ ...ticketView(t), author: get('SELECT display_name FROM users WHERE id = ?', t.user_id)!.display_name, waiting: !get('SELECT 1 FROM ticket_replies WHERE ticket_id = ?', t.id) ? t.status === 'new' : !get('SELECT from_admin f FROM ticket_replies WHERE ticket_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', t.id)!.f })
const ticketOf = (req: Request) => {
  const t = get('SELECT * FROM tickets WHERE id = ?', String(req.params.id))
  if (!t) throw notFound('demande.introuvable', 'Cette demande est introuvable.')
  return t
}
const fullTicket = (id: string) => { const t = get('SELECT * FROM tickets WHERE id = ?', id)!; return { ...adminTicket(t), ...ticketDetail(t), note: t.admin_note as string | null } }
const tell = (t: Row, title: string, body: string) => {
  if (get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', t.user_id)) notify({ users: [t.user_id], kind: 'ticket_updated', groupId: null, title, body, link: `/moi/suggestions/${t.id}`, actorId: null, subject: `ticket:${t.id}` })
}

export function adminRoutes(app: Express): void {
  app.post('/api/admin/connexion', async (req, res) => {
    const b = parse(z.strictObject({ login: zText(60), password: z.string().min(1).max(200) }), req.body)
    const key = `admin:${req.ip}`
    throttle(key, 8); throttle('admin:tous', 60)
    const a = get('SELECT * FROM admins WHERE login = ?', b.login)
    if (!(await verifyPassword(b.password, a?.password_hash ?? dummy)) || !a) throw new HttpError(401, 'identifiants.refuses', 'Identifiant ou mot de passe incorrect.')
    clearThrottle(key)
    const token = newToken()
    run('DELETE FROM admin_sessions WHERE expires_at < ?', now())
    insert('admin_sessions', { token_hash: hash(token), admin_id: a.id, created_at: now(), expires_at: new Date(Date.now() + HOURS * 36e5).toISOString() })
    res.cookie(COOKIE, token, { ...cookie, maxAge: HOURS * 36e5 }).json({ login: a.login })
  })
  app.use('/api/admin', requirePlatformAdmin)
  app.get('/api/admin/session', (_req, res) => void res.json({ login: res.locals.admin.login }))
  app.post('/api/admin/deconnexion', (req, res) => { run('DELETE FROM admin_sessions WHERE token_hash = ?', hash(tokenOf(req)!)); res.clearCookie(COOKIE, cookie).json({ ok: true }) })
  app.post('/api/admin/mot-de-passe', async (req, res) => {
    const b = parse(z.strictObject({ current: z.string().max(200), password: zPassword }), req.body), a = res.locals.admin as Row
    throttle(`admin-motdepasse:${a.id}`, 8)
    if (!(await verifyPassword(b.current, a.password_hash))) throw new HttpError(403, 'mot_de_passe.faux', 'Mot de passe actuel incorrect.')
    update('admins', { password_hash: await hashPassword(b.password) }, 'id = ?', a.id)
    run('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash <> ?', a.id, hash(tokenOf(req)!))
    log(res, 'Mot de passe administrateur changé')
    res.json({ ok: true })
  })

  app.get('/api/admin/direct', (_req, res) => {
    const live: AdminLive = { ...online(), newTickets: get("SELECT count(*) n FROM tickets WHERE status = 'new'")!.n }
    res.json(live)
  })
  app.get('/api/admin/stats', async (req, res) => void res.json(await platformStats(Number(parse(z.object({ jours: z.enum(['7', '30', '90', '365']).default('30') }), req.query).jours))))

  // ---------- Comptes
  app.get('/api/admin/comptes', (req, res) => {
    const q = parse(z.object({ q: z.string().trim().max(100).default(''), etat: z.enum(['tous', 'actifs', 'inactifs', 'suspendus']).default('tous'), tri: z.enum(['recent', 'vu', 'nom']).default('recent'), page: z.coerce.number().int().min(0).max(10_000).default(0) }), req.query)
    const month = new Date(Date.now() - 30 * 864e5).toISOString()
    const base = `SELECT u.*, coalesce(${SEEN}, ${SEEN_DAY}) seen, (SELECT count(*) FROM memberships m JOIN groups g ON g.id = m.group_id AND g.deleted_at IS NULL WHERE m.user_id = u.id AND m.status = 'active') groups FROM users u WHERE u.deleted_at IS NULL AND (u.display_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')`
    const state = { tous: '1', suspendus: 'suspended_at IS NOT NULL', actifs: `suspended_at IS NULL AND seen >= '${month}'`, inactifs: `suspended_at IS NULL AND (seen IS NULL OR seen < '${month}')` }[q.etat]
    const order = { recent: 'created_at DESC', vu: 'seen DESC NULLS LAST', nom: 'display_name COLLATE NOCASE' }[q.tri], p = like(q.q)
    res.json({ total: get(`SELECT count(*) n FROM (${base}) WHERE ${state}`, p, p, p)!.n, pageSize: PAGE, rows: all(`SELECT * FROM (${base}) WHERE ${state} ORDER BY ${order} LIMIT ${PAGE} OFFSET ?`, p, p, p, q.page * PAGE).map(account) })
  })
  app.put('/api/admin/comptes/:id/suspension', (req, res) => {
    const { on } = parse(z.strictObject({ on: z.boolean() }), req.body)
    const name = setSuspended(String(req.params.id), on)
    log(res, on ? `Compte de ${name} suspendu` : `Suspension de ${name} levée`)
    res.json({ ok: true })
  })
  app.delete('/api/admin/comptes/:id', async (req, res) => {
    const name = get('SELECT display_name n FROM users WHERE id = ?', String(req.params.id))?.n
    await deleteAccount(String(req.params.id), 'admin')
    log(res, `Compte de ${name} mis à la corbeille`)
    res.json({ ok: true })
  })
  app.post('/api/admin/comptes/:id/restauration', (req, res) => { log(res, `Compte de ${restoreAccount(String(req.params.id))} rétabli`); res.json({ ok: true }) })

  // ---------- Groupes : nom, taille et dates, rien de l'intérieur
  app.get('/api/admin/groupes', (req, res) => {
    const q = parse(z.object({ q: z.string().trim().max(100).default(''), tri: z.enum(['recent', 'taille', 'activite', 'nom']).default('recent'), page: z.coerce.number().int().min(0).max(10_000).default(0) }), req.query)
    const order = { recent: 'created_at DESC', taille: 'members DESC', activite: 'active DESC NULLS LAST', nom: 'name COLLATE NOCASE' }[q.tri]
    const last = ['events', 'polls', 'lists', 'list_items', 'tasks', 'messages', 'expenses', 'photos'].map((t) => `SELECT max(created_at) c FROM ${t} WHERE group_id = g.id`).join(' UNION ALL ')
    const rows = all(`SELECT g.id, g.name, g.created_at, (SELECT count(*) FROM memberships m WHERE m.group_id = g.id AND m.status = 'active') members, (SELECT max(c) FROM (${last})) active
      FROM groups g WHERE g.deleted_at IS NULL AND g.name LIKE ? ESCAPE '\\' ORDER BY ${order} LIMIT ${PAGE} OFFSET ?`, like(q.q), q.page * PAGE)
    res.json({ total: get("SELECT count(*) n FROM groups WHERE deleted_at IS NULL AND name LIKE ? ESCAPE '\\'", like(q.q))!.n, pageSize: PAGE, rows: rows.map((g): AdminGroup => ({ id: g.id, name: g.name, members: g.members, createdAt: g.created_at, lastActivityAt: g.active })) })
  })
  app.post('/api/admin/groupes/:id/restauration', (req, res) => {
    const g = get('SELECT * FROM groups WHERE id = ? AND deleted_at >= ?', String(req.params.id), cutoff())
    if (!g) throw notFound('groupe.introuvable', 'Ce groupe ne peut plus être restauré.')
    if (!get("SELECT 1 FROM memberships WHERE group_id = ? AND status = 'active'", g.id)) throw conflict('groupe.vide', 'Ce groupe est parti avec le compte de son seul membre. Rétablis ce compte, le groupe reviendra avec.')
    update('groups', { deleted_at: null }, 'id = ?', g.id)
    journal(g.id, null, 'Le groupe a été restauré par l’administrateur de la plateforme.')
    log(res, `Groupe ${quote(g.name)} restauré`); emit(g.id, { topic: 'group', id: g.id })
    res.json({ ok: true })
  })

  app.get('/api/admin/corbeille', (_req, res) => {
    const trash: AdminTrash = {
      accounts: all('SELECT * FROM deleted_users WHERE deleted_at >= ? ORDER BY deleted_at DESC', cutoff()).map((r) => { const i = identityOf(r); return { id: r.user_id, name: i.display_name!, email: i.email!, by: r.deleted_by, deletedAt: r.deleted_at, daysLeft: daysLeft(r.deleted_at) } }),
      groups: all("SELECT g.*, (SELECT count(*) FROM memberships m WHERE m.group_id = g.id AND m.status = 'active') members FROM groups g WHERE g.deleted_at >= ? ORDER BY g.deleted_at DESC", cutoff()).map((g) => ({ id: g.id, name: g.name, members: g.members, deletedAt: g.deleted_at, daysLeft: daysLeft(g.deleted_at) })),
    }
    res.json(trash)
  })
  app.get('/api/admin/historique', (_req, res) => res.json(all('SELECT id, admin_login login, text, created_at createdAt FROM admin_log ORDER BY created_at DESC, rowid DESC LIMIT 200')))

  // ---------- Demandes
  app.get('/api/admin/demandes', (_req, res) => res.json(all('SELECT * FROM tickets ORDER BY updated_at DESC LIMIT 1000').map(adminTicket)))
  app.get('/api/admin/demandes/:id', (req, res) => void res.json(fullTicket(ticketOf(req).id)))
  app.patch('/api/admin/demandes/:id', (req, res) => {
    const t = ticketOf(req), b = parse(z.strictObject({ status: z.enum(['new', 'doing', 'done', 'declined']).optional(), note: zTextOrNull(4000).optional() }), req.body)
    update('tickets', { status: b.status, admin_note: b.note, ...(b.status && b.status !== t.status ? { updated_at: now() } : {}) }, 'id = ?', t.id)
    if (b.status && b.status !== t.status) { log(res, `Demande ${quote(t.title)} : ${STATUS[b.status]}`); if (b.status !== 'new') tell(t, `Ta suggestion est ${STATUS[b.status]}`, t.title) }
    res.json(fullTicket(t.id))
  })
  app.post('/api/admin/demandes/:id/reponses', (req, res) => {
    const t = ticketOf(req), b = parse(zReply, req.body)
    reply(t.id, true, b.body)
    tell(t, 'Réponse à ta suggestion', t.title)
    res.status(201).json(fullTicket(t.id))
  })
}
addJob({ name: 'presence', everyMs: 60_000, run: () => { recordPresence(online().users); run('DELETE FROM presence WHERE at < ?', new Date(Date.now() - 800 * 864e5).toISOString()) } })
