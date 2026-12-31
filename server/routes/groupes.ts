import type { Express, Request, Router } from 'express'
import { z } from 'zod'
import { SIROPS, type Group, type GroupStats, type JournalEntry, type TrashItem } from '../../shared/api.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { activeMembers, emit, groupSummary, journal, memberRefs } from '../lib/domain.ts'
import { removeFile, saveImage, upload } from '../lib/files.ts'
import { conflict, HttpError, notFound, parse, requireAdmin, zText, zTextOrNull } from '../lib/http.ts'
import { addJob } from '../lib/jobs.ts'
import { thumbName } from './albums.ts'
import { zTimeZone } from './dates.ts'
import { revokeInvitations } from './invitations.ts'

const KEEP = 30
export const cutoff = () => new Date(Date.now() - KEEP * 864e5).toISOString()
export const daysLeft = (deletedAt: string) => Math.max(0, Math.ceil(KEEP - (Date.now() - Date.parse(deletedAt)) / 864e5))

const fields = {
  name: zText(60), emoji: zTextOrNull(16).optional(), color: z.enum(SIROPS as [string, ...string[]]).optional(),
  currency: z.string().refine((c) => Intl.supportedValuesOf('currency').includes(c)).optional(), timeZone: zTimeZone.optional(),
}

function groupView(groupId: string, me: Row): Group {
  const g = get('SELECT * FROM groups WHERE id = ?', groupId)!
  const refs = memberRefs(groupId)
  const members = all('SELECT m.*, u.birthday FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.joined_at', groupId).map((m) => {
    const r = refs.get(m.id)!
    return { id: m.id, userId: m.user_id, displayName: r.displayName, avatarUrl: r.avatarUrl, role: m.role, status: m.status, joinedAt: m.joined_at, birthday: m.status === 'active' ? m.birthday : null }
  })
  return { ...groupSummary(g, get('SELECT * FROM memberships WHERE id = ? AND group_id = ?', me.id, groupId)!), members, immichConnected: !!(g.immich_url && g.immich_key_enc) }
}
const changed = (groupId: string) => emit(groupId, { topic: 'group', id: groupId })

/** Refuse de retirer au groupe son dernier admin. À appeler dans la transaction. */
function keepAnAdmin(groupId: string, m: Row) {
  if (m.role === 'admin' && !activeMembers(groupId).some((x) => x.id !== m.id && x.role === 'admin'))
    throw conflict('groupe.dernier_admin', "C'est le dernier admin du groupe. Nommes-en un autre d'abord, ou supprime le groupe.")
}
/** Fin d'appartenance : invitations créées par ce membre et invitations le visant sont annulées. */
function endMembership(groupId: string, m: Row, status: 'left' | 'removed') {
  keepAnAdmin(groupId, m)
  update('memberships', { status, ended_at: now() }, 'id = ? AND group_id = ?', m.id, groupId)
  revokeInvitations(groupId, m.id)
  run("UPDATE invitations SET status = 'revoked' WHERE group_id = ? AND status = 'pending' AND (target_user_id = ? OR target_email = (SELECT lower(email) FROM users WHERE id = ?))", groupId, m.user_id, m.user_id)
}
const activeMember = (req: Request) => {
  const m = get("SELECT * FROM memberships WHERE id = ? AND group_id = ? AND status = 'active'", String(req.params.m), req.group.id)
  if (!m) throw notFound('membre.introuvable', "Ce membre n'est pas dans le groupe.")
  return m
}

function stats(groupId: string): GroupStats {
  const refs = memberRefs(groupId)
  const events = all("SELECT * FROM events WHERE group_id = ? AND status = 'published'", groupId)
  const past = events.filter((e) => e.starts_at <= now())
  const answers = all('SELECT * FROM attendances WHERE group_id = ?', groupId)
  const byAuthor = new Map<string, number>()
  for (const e of events) byAuthor.set(e.created_by, (byAuthor.get(e.created_by) ?? 0) + 1)
  return {
    eventsCount: events.length,
    topOrganizers: [...byAuthor].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, count]) => ({ member: refs.get(id)!, count })),
    attendance: activeMembers(groupId).map((m) => {
      const mine = new Map(answers.filter((a) => a.membership_id === m.id).map((a) => [a.event_id, a.status]))
      const counted = past.filter((e) => e.starts_at >= m.joined_at || mine.has(e.id))
      return { member: refs.get(m.id)!, yes: counted.filter((e) => mine.get(e.id) === 'yes').length, total: counted.length }
    }),
    totalSpent: all('SELECT target_currency currency, sum(amount_target_minor) minor FROM expenses WHERE group_id = ? AND deleted_at IS NULL GROUP BY target_currency', groupId) as GroupStats['totalSpent'],
  }
}

// ---------- Corbeille
const TRASH = {
  list: { table: 'lists', title: 'title', topic: 'list', extra: '' },
  task: { table: 'tasks', title: 'title', topic: 'task', extra: '' },
  expense: { table: 'expenses', title: 'label', topic: 'expense', extra: '' },
  album: { table: 'albums', title: 'title', topic: 'album', extra: '' },
  poll: { table: 'polls', title: 'title', topic: 'poll', extra: '' },
  thread: { table: 'threads', title: 'title', topic: 'thread', extra: ' AND event_id IS NULL' },
} as const

/** Supprime les lignes visées, enfants d'abord ; `where` porte sur la table parente. Rend les fichiers à effacer. */
function purgeRows(table: (typeof TRASH)[keyof typeof TRASH]['table'], where: string, p: string): string[] {
  const ids = `SELECT id FROM ${table} WHERE ${where}`
  const files: string[] = []
  if (table === 'lists') run(`DELETE FROM list_items WHERE list_id IN (${ids})`, p)
  if (table === 'expenses') run(`DELETE FROM expense_shares WHERE expense_id IN (${ids})`, p)
  if (table === 'albums') {
    files.push(...all(`SELECT ref FROM photos WHERE storage = 'local' AND album_id IN (${ids})`, p).flatMap((r) => [r.ref, thumbName(r.ref)]))
    run(`DELETE FROM photos WHERE album_id IN (${ids})`, p)
  }
  if (table === 'polls') {
    run(`DELETE FROM poll_votes WHERE option_id IN (SELECT id FROM poll_options WHERE poll_id IN (${ids}))`, p)
    run(`DELETE FROM poll_options WHERE poll_id IN (${ids})`, p)
  }
  if (table === 'threads') {
    const messages = `SELECT id FROM messages WHERE thread_id IN (${ids})`
    files.push(...all(`SELECT file FROM message_files WHERE message_id IN (${messages})`, p).map((r) => r.file))
    run(`DELETE FROM message_files WHERE message_id IN (${messages})`, p)
    run(`DELETE FROM message_reactions WHERE message_id IN (${messages})`, p)
    run(`UPDATE messages SET reply_to = NULL WHERE thread_id IN (${ids})`, p)
    run(`DELETE FROM messages WHERE thread_id IN (${ids})`, p)
    run(`DELETE FROM reads WHERE target_type = 'thread' AND target_id IN (${ids})`, p)
    run(`DELETE FROM conversation_archives WHERE target_type = 'thread' AND target_id IN (${ids})`, p)
  }
  run(`DELETE FROM ${table} WHERE ${where}`, p)
  return files
}

export async function purge(): Promise<void> {
  const files = tx(() => {
    const out: (string | null)[] = []
    const old = cutoff()
    for (const t of Object.values(TRASH)) out.push(...purgeRows(t.table, 'deleted_at < ?', old))
    for (const g of all('SELECT id, cover_file FROM groups WHERE deleted_at < ?', old)) {
      for (const t of ['lists', 'expenses', 'albums', 'polls', 'threads'] as const) out.push(...purgeRows(t, 'group_id = ?', g.id))
      for (const t of ['tasks', 'settlements', 'closures', 'attendances', 'event_organizers', 'events', 'invitations', 'calendar_feeds', 'notifications', 'notification_prefs', 'journal', 'memberships'])
        run(`DELETE FROM ${t} WHERE group_id = ?`, g.id)
      run('DELETE FROM groups WHERE id = ?', g.id)
      out.push(g.cover_file)
    }
    return out
  })
  for (const f of files) await removeFile(f)
}
addJob({ name: 'purge-corbeille', everyMs: 864e5, run: purge })

// ---------- Routes
export function myGroupRoutes(app: Express): void {
  app.post('/api/groupes', (req, res) => {
    const b = parse(z.strictObject(fields), req.body)
    const id = uid(), member = uid()
    tx(() => {
      insert('groups', { id, name: b.name, emoji: b.emoji ?? null, color: b.color ?? 'menthe', currency: b.currency ?? 'EUR', time_zone: b.timeZone ?? req.user.time_zone, created_at: now() })
      insert('memberships', { id: member, group_id: id, user_id: req.user.id, role: 'admin', joined_at: now() })
      journal(id, member, `${req.user.display_name} a créé le groupe.`)
    })
    res.status(201).json(groupSummary(get('SELECT * FROM groups WHERE id = ?', id)!, get('SELECT * FROM memberships WHERE id = ?', member)!))
  })
  const deletedByMe = (userId: string) => all(`SELECT g.id, g.name, g.deleted_at FROM groups g JOIN memberships m ON m.group_id = g.id
    WHERE m.user_id = ? AND m.status = 'active' AND m.role = 'admin' AND g.deleted_at >= ?`, userId, cutoff())
  app.get('/api/moi/groupes-supprimes', (req, res) => {
    res.json(deletedByMe(req.user.id).map((g) => ({ id: g.id, name: g.name, deletedAt: g.deleted_at, daysLeft: daysLeft(g.deleted_at) })))
  })
  app.post('/api/moi/groupes-supprimes/:g/restauration', (req, res) => {
    const g = deletedByMe(req.user.id).find((x) => x.id === String(req.params.g))
    if (!g) throw notFound('groupe.introuvable', "Ce groupe ne peut plus être restauré.")
    update('groups', { deleted_at: null }, 'id = ?', g.id)
    journal(g.id, get('SELECT id FROM memberships WHERE group_id = ? AND user_id = ?', g.id, req.user.id)!.id, 'Le groupe a été restauré.')
    res.json({ ok: true })
  })
}

export function groupResourceRoutes(group: Router): void {
  group.get('/', (req, res) => res.json(groupView(req.group.id, req.member)))
  group.patch('/', requireAdmin, (req, res) => {
    const b = parse(z.strictObject({ ...fields, name: fields.name.optional() }), req.body)
    tx(() => {
      update('groups', { name: b.name, emoji: b.emoji, color: b.color, currency: b.currency, time_zone: b.timeZone }, 'id = ?', req.group.id)
      journal(req.group.id, req.member.id, 'Les réglages du groupe ont été modifiés.')
    })
    changed(req.group.id)
    res.json(groupView(req.group.id, req.member))
  })
  group.delete('/', requireAdmin, (req, res) => {
    tx(() => {
      update('groups', { deleted_at: now() }, 'id = ?', req.group.id)
      journal(req.group.id, req.member.id, 'Le groupe a été supprimé.')
    })
    changed(req.group.id)
    res.json({ ok: true })
  })
  const setCover = (req: Request, file: string | null) => {
    update('groups', { cover_file: file }, 'id = ?', req.group.id)
    void removeFile(req.group.cover_file)
    changed(req.group.id)
  }
  group.put('/couverture', requireAdmin, upload(40, 1).single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'fichier.manquant', 'Choisis une image à envoyer.')
    const image = await saveImage(req.file.path, 1600).finally(() => removeFile(req.file!.filename))
    setCover(req, image.file)
    res.json(groupView(req.group.id, req.member))
  })
  group.delete('/couverture', requireAdmin, (req, res) => { setCover(req, null); res.json(groupView(req.group.id, req.member)) })

  group.patch('/membres/:m', requireAdmin, (req, res) => {
    const { role } = parse(z.strictObject({ role: z.enum(['admin', 'member']) }), req.body)
    tx(() => {
      const m = activeMember(req)
      if (m.role === role) return
      if (role === 'member') { keepAnAdmin(req.group.id, m); revokeInvitations(req.group.id, m.id) }
      update('memberships', { role }, 'id = ? AND group_id = ?', m.id, req.group.id)
      journal(req.group.id, req.member.id, `${memberRefs(req.group.id).get(m.id)!.displayName} est désormais ${role === 'admin' ? 'admin' : 'membre'}.`)
    })
    changed(req.group.id)
    res.json(groupView(req.group.id, req.member))
  })
  group.delete('/membres/:m', requireAdmin, (req, res) => {
    tx(() => {
      const m = activeMember(req)
      endMembership(req.group.id, m, 'removed')
      journal(req.group.id, req.member.id, `${memberRefs(req.group.id).get(m.id)!.displayName} a été retiré du groupe.`)
    })
    changed(req.group.id)
    res.json(groupView(req.group.id, req.member))
  })
  group.post('/depart', (req, res) => {
    tx(() => {
      endMembership(req.group.id, req.member, 'left')
      journal(req.group.id, req.member.id, `${req.user.display_name} a quitté le groupe.`)
    })
    changed(req.group.id)
    res.json({ ok: true })
  })

  group.get('/stats', (req, res) => res.json(stats(req.group.id)))
  group.get('/journal', requireAdmin, (req, res) => {
    const refs = memberRefs(req.group.id)
    res.json(all('SELECT * FROM journal WHERE group_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200', req.group.id)
      .map((j): JournalEntry => ({ id: j.id, actor: refs.get(j.actor_id) ?? null, text: j.text, createdAt: j.created_at })))
  })
  group.get('/corbeille', requireAdmin, (req, res) => {
    const items = Object.entries(TRASH).flatMap(([type, t]) =>
      all(`SELECT id, ${t.title} title, deleted_at FROM ${t.table} WHERE group_id = ? AND deleted_at >= ?${t.extra}`, req.group.id, cutoff())
        .map((r): TrashItem => ({ type: type as TrashItem['type'], id: r.id, title: r.title ?? 'Sans titre', deletedAt: r.deleted_at, daysLeft: daysLeft(r.deleted_at) })))
    res.json(items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)))
  })
  group.post('/corbeille/:type/:id/restauration', requireAdmin, (req, res) => {
    const type = String(req.params.type), id = String(req.params.id)
    const t = Object.hasOwn(TRASH, type) ? TRASH[type as keyof typeof TRASH] : undefined
    if (!t || !run(`UPDATE ${t.table} SET deleted_at = NULL WHERE id = ? AND group_id = ? AND deleted_at >= ?${t.extra}`, id, req.group.id, cutoff()))
      throw notFound('corbeille.introuvable', "Cet élément n'est plus dans la corbeille.")
    emit(req.group.id, { topic: t.topic, id })
    res.json({ ok: true })
  })
}
