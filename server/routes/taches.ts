import type { Request, Router } from 'express'
import { z } from 'zod'
import type { Task } from '../../shared/api.ts'
import { all, get, insert, now, uid, update, type Row } from '../lib/db.ts'
import { emit, markSubjectRead, memberRef, notify, userIdOf } from '../lib/domain.ts'
import { forbidden, notFound, parse, zInstant, zText, zTextOrNull } from '../lib/http.ts'
import { eventIn, eventTitle, memberIn } from '../lib/portee.ts'
import { quote, when } from '../lib/textes.ts'

export function taskView(row: Row, groupId: string): Task {
  return {
    id: row.id, groupId, eventId: row.event_id, eventTitle: eventTitle(groupId, row.event_id), title: row.title, details: row.details,
    assignee: row.assignee_id ? memberRef(groupId, row.assignee_id) : null, author: memberRef(groupId, row.created_by), dueAt: row.due_at, status: row.status,
  }
}
function find(req: Request): Row {
  const t = get('SELECT * FROM tasks WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, String(req.params.t))
  if (!t) throw notFound('tache.introuvable', "Cette tâche n'existe plus.")
  return t
}
const fields = {
  title: zText(160), details: zTextOrNull(4000), eventId: z.string().nullable(), dueAt: zInstant.nullable(),
  status: z.enum(['todo', 'doing', 'done', 'dropped']),
}
const doneAt = (status?: string) => (status === undefined ? undefined : status === 'done' ? now() : null)
function assigned(req: Request, taskId: string, title: string, membershipId: string, dueAt: string | null): void {
  notify({ users: [userIdOf(req.group.id, membershipId)], kind: 'task_assigned', groupId: req.group.id, title: `${req.user.display_name} t’a confié ${quote(title)}`, body: dueAt ? `À faire avant ${when(dueAt, req.group.time_zone)}` : 'Une tâche pour toi', link: `/g/${req.group.id}/taches`, actorId: req.user.id, subject: `task:${taskId}` })
}

export function tacheRoutes(g: Router): void {
  g.get('/taches', (req, res) => {
    const { evenement } = parse(z.strictObject({ evenement: z.string().optional() }), req.query)
    if (evenement) eventIn(req.group.id, evenement)
    else markAll(req)
    const rows = all('SELECT * FROM tasks WHERE group_id = ? AND deleted_at IS NULL AND (? IS NULL OR event_id = ?) ORDER BY due_at IS NULL, due_at, created_at', req.group.id, evenement ?? null, evenement ?? null)
    res.json(rows.map((r) => taskView(r, req.group.id)))
  })
  g.post('/taches', (req, res) => {
    const b = parse(z.strictObject({
      title: fields.title, details: fields.details.optional(), eventId: fields.eventId.optional(), dueAt: fields.dueAt.optional(),
      status: fields.status.default('todo'), assigneeMembershipId: z.string().nullable().optional(),
    }), req.body)
    if (b.eventId) eventIn(req.group.id, b.eventId)
    if (b.assigneeMembershipId) memberIn(req.group.id, b.assigneeMembershipId, true)
    const id = uid()
    insert('tasks', {
      id, group_id: req.group.id, event_id: b.eventId ?? null, title: b.title, details: b.details ?? null, assignee_id: b.assigneeMembershipId ?? null,
      due_at: b.dueAt ?? null, status: b.status, done_at: doneAt(b.status) ?? null, created_by: req.member.id, created_at: now(), updated_at: now(),
    })
    emit(req.group.id, { topic: 'task', id })
    if (b.assigneeMembershipId) assigned(req, id, b.title, b.assigneeMembershipId, b.dueAt ?? null)
    res.status(201).json(taskView(get('SELECT * FROM tasks WHERE group_id = ? AND id = ?', req.group.id, id)!, req.group.id))
  })
  g.patch('/taches/:t', (req, res) => {
    const t = find(req)
    const b = parse(z.strictObject(fields).partial(), req.body)
    if (b.eventId) eventIn(req.group.id, b.eventId)
    update('tasks', { title: b.title, details: b.details, event_id: b.eventId, due_at: b.dueAt, status: b.status, done_at: doneAt(b.status), updated_at: now() }, 'group_id = ? AND id = ?', req.group.id, t.id)
    emit(req.group.id, { topic: 'task', id: t.id })
    if (b.status === 'done' && t.status !== 'done') {
      const users = [t.created_by, t.assignee_id].filter(Boolean).map((m) => memberIn(req.group.id, m)).filter((m) => m.status === 'active').map((m) => m.user_id as string)
      notify({ users, kind: 'task_assigned', groupId: req.group.id, title: `${req.user.display_name} a terminé ${quote(b.title ?? t.title)}`, body: 'Tâche faite', link: `/g/${req.group.id}/taches`, actorId: req.user.id, subject: `task:${t.id}` })
    }
    res.json(taskView(find(req), req.group.id))
  })
  g.delete('/taches/:t', (req, res) => {
    const t = find(req)
    update('tasks', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, t.id)
    emit(req.group.id, { topic: 'task', id: t.id })
    res.json({ ok: true })
  })
  g.put('/taches/:t/assignation', (req, res) => {
    const t = find(req)
    const { membershipId } = parse(z.strictObject({ membershipId: z.string().nullable() }), req.body)
    if (membershipId) memberIn(req.group.id, membershipId, true)
    const current = t.assignee_id ? memberIn(req.group.id, t.assignee_id) : null
    if (current?.status === 'active' && current.id !== req.member.id && t.created_by !== req.member.id && req.member.role !== 'admin')
      throw forbidden('droit.requis', "Cette tâche est à quelqu'un d'autre. Demande à cette personne, à l'auteur ou à un admin.")
    update('tasks', { assignee_id: membershipId, updated_at: now() }, 'group_id = ? AND id = ?', req.group.id, t.id)
    emit(req.group.id, { topic: 'task', id: t.id })
    if (membershipId && membershipId !== t.assignee_id) assigned(req, t.id, t.title, membershipId, t.due_at)
    res.json(taskView(find(req), req.group.id))
  })
}
/** Ouvrir l'écran des tâches éteint les notifications de tâches de ce groupe. */
function markAll(req: Request): void {
  for (const t of all('SELECT id FROM tasks WHERE group_id = ? AND (assignee_id = ? OR created_by = ?)', req.group.id, req.member.id, req.member.id)) markSubjectRead(req.user.id, `task:${t.id}`)
}
