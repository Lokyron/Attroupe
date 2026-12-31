// Espace d'administration. Session à part, posée sur /api/admin seulement : elle n'ouvre ni /api/moi ni /api/groupes.
// Aucune route d'ici ne lit un message, un titre d'événement, une liste, une dépense ou une photo.
import type { Express } from 'express'
import { z } from 'zod'
import type { AdminAccount, AdminGroup, AdminLive, AdminTrash } from '../../shared/api.ts'
import { all, get, run, update, type Row } from '../lib/db.ts'
import { emit, journal, online } from '../lib/domain.ts'
import { conflict, notFound, parse } from '../lib/http.ts'
import { addJob } from '../lib/jobs.ts'
import { recordPresence } from '../lib/mesures.ts'
import { platformStats } from '../lib/statistiques.ts'
import { quote } from '../lib/textes.ts'
import { adminAnnouncementRoutes } from './admin-annonces.ts'
import { adminTicketRoutes } from './admin-demandes.ts'
import { adminEntry, adminPeople, log, requirePlatformAdmin } from './admins.ts'
import { deleteAccount, identityOf, restoreAccount, setSuspended } from './comptes.ts'
import { cutoff, daysLeft } from './groupes.ts'

const PAGE = 50

const like = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`

const SEEN = "(SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id)", SEEN_DAY = '(SELECT max(day) FROM active_days d WHERE d.user_id = u.id)'
const account = (u: Row): AdminAccount => ({
  id: u.id, name: u.display_name, username: u.username, email: u.email, createdAt: u.created_at, lastSeenAt: u.seen, suspendedAt: u.suspended_at, google: !!u.google_sub, verified: !!u.email_verified_at, groups: u.groups,
})

export function adminRoutes(app: Express): void {
  adminEntry(app)
  app.use('/api/admin', requirePlatformAdmin)
  adminPeople(app)

  app.get('/api/admin/direct', (_req, res) => {
    const live: AdminLive = { ...online(), newTickets: get("SELECT count(*) n FROM requests WHERE user_id IS NOT NULL AND step IN ('unread','reported') AND duplicate_of IS NULL AND archived_at IS NULL AND deleted_at IS NULL")!.n }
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
      tickets: all('SELECT * FROM requests WHERE deleted_at >= ? ORDER BY deleted_at DESC', cutoff()).map((t) => ({ id: t.id, number: t.number, title: t.title, deletedAt: t.deleted_at, daysLeft: daysLeft(t.deleted_at) })),
    }
    res.json(trash)
  })
  app.get('/api/admin/historique', (_req, res) => res.json(all('SELECT id, admin_login login, text, created_at createdAt FROM admin_log ORDER BY created_at DESC, rowid DESC LIMIT 200')))

  adminTicketRoutes(app)
  adminAnnouncementRoutes(app)
}
addJob({ name: 'presence', everyMs: 60_000, run: () => { recordPresence(online().users); run('DELETE FROM presence WHERE at < ?', new Date(Date.now() - 800 * 864e5).toISOString()) } })
