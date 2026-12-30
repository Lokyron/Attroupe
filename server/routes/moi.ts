import type { Express, Request } from 'express'
import { z } from 'zod'
import type { Acquaintances, Me, Session } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { hashPassword, newToken, verifyPassword } from '../lib/crypto.ts'
import { all, get, now, run, tx, update, type Row } from '../lib/db.ts'
import { avatarUrl, emit, groupSummary, journal, myGroups } from '../lib/domain.ts'
import { removeFile, saveImage, upload } from '../lib/files.ts'
import { closeSession, conflict, HttpError, notFound, parse, throttle, zDay, zText } from '../lib/http.ts'
import { sendVerification, zPassword } from './auth.ts'
import { zTimeZone } from './dates.ts'
import { revokeInvitations, receivedInvitations } from './invitations.ts'

const unreadMessages = (userId: string): number =>
  get(`SELECT count(*) n FROM messages x JOIN threads t ON t.id = x.thread_id
      JOIN memberships m ON m.group_id = t.group_id AND m.user_id = ? AND m.status = 'active'
      JOIN groups g ON g.id = t.group_id AND g.deleted_at IS NULL
      LEFT JOIN reads r ON r.user_id = m.user_id AND r.target_type = 'thread' AND r.target_id = t.id
      WHERE t.deleted_at IS NULL AND x.deleted_at IS NULL AND x.author_id <> m.user_id AND x.created_at > coalesce(r.last_read_at, m.joined_at)`, userId)!.n +
  get(`SELECT count(*) n FROM messages x JOIN direct_conversations d ON d.id = x.direct_id
      LEFT JOIN reads r ON r.user_id = ? AND r.target_type = 'direct' AND r.target_id = d.id
      WHERE (d.user_a = ? OR d.user_b = ?) AND x.deleted_at IS NULL AND x.author_id <> ? AND x.created_at > coalesce(r.last_read_at, '')`, userId, userId, userId, userId)!.n

export function meView(u: Row): Me {
  return {
    id: u.id, email: u.email, username: u.username, displayName: u.display_name, avatarUrl: avatarUrl(u), birthday: u.birthday,
    timeZone: u.time_zone, emailVerified: !!u.email_verified_at, emailService: config.brevoKey ? 'active' : 'off',
    agendaVisibility: u.agenda_visibility, crossLinksVisible: !!u.cross_links_visible,
    groups: myGroups(u.id).map((x) => groupSummary(x.group, x.member)),
    pendingInvitations: receivedInvitations(u).length,
    unreadNotifications: get('SELECT count(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', u.id)!.n,
    unreadMessages: unreadMessages(u.id),
  }
}
const fresh = (req: Request) => meView(get('SELECT * FROM users WHERE id = ?', req.user.id)!)

async function checkPassword(user: Row, password: string) {
  throttle(`motdepasse:${user.id}`, 10)
  if (!user.password_hash) throw new HttpError(403, 'mot_de_passe.absent', "Ton compte passe par Google et n'a pas de mot de passe. Déconnecte-toi, puis choisis « Mot de passe oublié » pour en créer un.")
  if (!(await verifyPassword(password, user.password_hash))) throw new HttpError(403, 'mot_de_passe.faux', 'Mot de passe actuel incorrect. Réessaie.')
}

function acquaintances(user: Row): Acquaintances {
  const rows = all(`SELECT m2.group_id, u.id, u.display_name, u.avatar_file, u.cross_links_visible FROM memberships m
      JOIN groups g ON g.id = m.group_id AND g.deleted_at IS NULL
      JOIN memberships m2 ON m2.group_id = m.group_id AND m2.status = 'active' AND m2.user_id <> m.user_id
      JOIN users u ON u.id = m2.user_id WHERE m.user_id = ? AND m.status = 'active'`, user.id)
  const people = new Map<string, Acquaintances['people'][number]>()
  for (const r of rows) {
    const p: Acquaintances['people'][number] = people.get(r.id) ?? { userId: r.id, displayName: r.display_name, avatarUrl: avatarUrl(r), groupIds: [] }
    p.groupIds.push(r.group_id); people.set(r.id, p)
  }
  const links: Acquaintances['links'] = []
  const open = [...new Set(rows.filter((r) => r.cross_links_visible).map((r) => r.id as string))]
  if (user.cross_links_visible && open.length > 1) {
    const marks = open.map(() => '?').join(',')
    links.push(...all(`SELECT DISTINCT a.user_id a, b.user_id b FROM memberships a
        JOIN memberships b ON b.group_id = a.group_id AND b.status = 'active' AND a.user_id < b.user_id
        JOIN groups g ON g.id = a.group_id AND g.deleted_at IS NULL
        WHERE a.status = 'active' AND a.user_id IN (${marks}) AND b.user_id IN (${marks})
          AND a.group_id NOT IN (SELECT group_id FROM memberships WHERE user_id = ? AND status = 'active')`, ...open, ...open, user.id)
      .map((r) => ({ a: r.a as string, b: r.b as string })))
  }
  return { people: [...people.values()], links }
}

export function accountRoutes(app: Express): void {
  app.get('/api/moi', (req, res) => res.json(meView(req.user)))
  app.patch('/api/moi', (req, res) => {
    const b = parse(z.strictObject({ displayName: zText(60).optional(), birthday: zDay.nullable().optional(), timeZone: zTimeZone.optional(), agendaVisibility: z.enum(['none', 'busy', 'details']).optional(), crossLinksVisible: z.boolean().optional() }), req.body)
    update('users', { display_name: b.displayName, birthday: b.birthday, time_zone: b.timeZone, agenda_visibility: b.agendaVisibility, cross_links_visible: b.crossLinksVisible === undefined ? undefined : Number(b.crossLinksVisible) }, 'id = ?', req.user.id)
    res.json(fresh(req))
  })
  app.delete('/api/moi', async (req, res) => {
    const b = parse(z.strictObject({ password: z.string().max(200) }), req.body)
    await checkPassword(req.user, b.password)
    const id = req.user.id as string
    const groups = myGroups(id)
    const scrambled = await hashPassword(newToken())
    tx(() => {
      const alone: string[] = []
      for (const { group, member } of groups) {
        const others = all("SELECT role FROM memberships WHERE group_id = ? AND status = 'active' AND id <> ?", group.id, member.id)
        if (!others.length) alone.push(group.id)
        else if (member.role === 'admin' && !others.some((o) => o.role === 'admin'))
          throw conflict('groupe.dernier_admin', `Tu es le seul admin de « ${group.name} ». Nomme un autre admin avant de supprimer ton compte.`)
      }
      for (const g of alone) update('groups', { deleted_at: now() }, 'id = ?', g)
      for (const m of all('SELECT * FROM memberships WHERE user_id = ?', id)) {
        revokeInvitations(m.group_id, m.id)
        if (m.status === 'active') { update('memberships', { status: 'left', ended_at: now() }, 'id = ?', m.id); journal(m.group_id, m.id, 'Un membre a supprimé son compte.') }
      }
      for (const t of ['sessions', 'user_tokens', 'personal_events', 'calendar_sources', 'calendar_feeds', 'push_subscriptions', 'notification_prefs', 'notifications'])
        run(`DELETE FROM ${t} WHERE user_id = ?`, id)
      update('users', { email: `supprime-${id}@invalid`, username: `supprime-${id}`, display_name: 'Compte supprimé', password_hash: scrambled, google_sub: null, avatar_file: null, birthday: null, email_verified_at: null, deleted_at: now() }, 'id = ?', id)
    })
    await removeFile(req.user.avatar_file)
    for (const { group } of groups) emit(group.id, { topic: 'group', id: group.id })
    closeSession(req, res)
    res.json({ ok: true })
  })
  app.put('/api/moi/avatar', upload(10, 1).single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'fichier.manquant', 'Choisis une image à envoyer.')
    const image = await saveImage(req.file.path, 512, true).finally(() => removeFile(req.file!.filename))
    update('users', { avatar_file: image.file }, 'id = ?', req.user.id)
    await removeFile(req.user.avatar_file)
    res.json(fresh(req))
  })
  app.get('/api/moi/export', (req, res) => {
    const id = req.user.id
    const mine = (sql: string) => all(sql, id)
    const { password_hash: _secret, ...profile } = req.user
    res.attachment('attroupe-mes-donnees.json').json({
      profil: profile,
      groupes: mine('SELECT g.name, m.role, m.status, m.joined_at FROM memberships m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ?'),
      presences: mine('SELECT e.title, e.starts_at, a.status, a.guests, a.comment FROM attendances a JOIN events e ON e.id = a.event_id JOIN memberships m ON m.id = a.membership_id WHERE m.user_id = ?'),
      agenda: mine('SELECT title, description, location_name, starts_at, ends_at, all_day, source_id FROM personal_events WHERE user_id = ? AND deleted_at IS NULL'),
      messages: mine('SELECT body, created_at FROM messages WHERE author_id = ? AND deleted_at IS NULL'),
      votes: mine('SELECT p.title, o.label, o.starts_at, v.value FROM poll_votes v JOIN poll_options o ON o.id = v.option_id JOIN polls p ON p.id = o.poll_id JOIN memberships m ON m.id = v.membership_id WHERE m.user_id = ?'),
      depensesPayees: mine('SELECT x.label, x.spent_on, x.amount_minor, x.currency FROM expenses x JOIN memberships m ON m.id = x.payer_id WHERE m.user_id = ? AND x.deleted_at IS NULL'),
      taches: mine('SELECT t.title, t.status, t.due_at FROM tasks t JOIN memberships m ON m.id = t.assignee_id WHERE m.user_id = ? AND t.deleted_at IS NULL'),
    })
  })
  app.post('/api/moi/mot-de-passe', async (req, res) => {
    const b = parse(z.strictObject({ current: z.string().max(200), password: zPassword }), req.body)
    await checkPassword(req.user, b.current)
    update('users', { password_hash: await hashPassword(b.password) }, 'id = ?', req.user.id)
    run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.user.id, req.session!.id)
    run("DELETE FROM user_tokens WHERE user_id = ? AND kind = 'reset'", req.user.id)
    res.json({ ok: true })
  })
  app.post('/api/moi/email/verification', (req, res) => {
    throttle(`verification:${req.user.id}`, 3)
    if (!req.user.email_verified_at) sendVerification(req.user)
    res.json({ ok: true })
  })
  app.get('/api/moi/sessions', (req, res) => {
    res.json(all('SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC', req.user.id, now())
      .map((s): Session => ({ id: s.id, label: s.label, createdAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === req.session!.id })))
  })
  app.delete('/api/moi/sessions', (req, res) => { run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.user.id, req.session!.id); res.json({ ok: true }) })
  app.delete('/api/moi/sessions/:id', (req, res) => {
    if (!run('DELETE FROM sessions WHERE id = ? AND user_id = ?', String(req.params.id), req.user.id)) throw notFound('session.introuvable', "Cette session n'existe plus.")
    res.json({ ok: true })
  })
  app.get('/api/moi/connaissances', (req, res) => res.json(acquaintances(req.user)))
}
