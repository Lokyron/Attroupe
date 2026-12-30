import type { Express } from 'express'
import { z } from 'zod'
import type { Notification, NotificationKind, NotificationPrefs } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { all, get, now, run, type Row } from '../lib/db.ts'
import { sendMail } from '../lib/deliver.ts'
import { avatarUrl, myGroups } from '../lib/domain.ts'
import { notFound, parse } from '../lib/http.ts'
import { addJob } from '../lib/jobs.ts'

const KINDS = ['invitation_received', 'member_joined', 'event_created', 'event_updated', 'event_cancelled', 'attendance_changed', 'poll_created', 'poll_converted', 'list_changed',
  'task_assigned', 'message_posted', 'direct_message_posted', 'reaction_added', 'expense_created', 'settlement_created', 'photos_added', 'ticket_updated'] as const satisfies readonly NotificationKind[]
const PAGE = 30

function view(n: Row): Notification {
  const actor = n.actor_id ? get('SELECT * FROM users WHERE id = ?', n.actor_id) : undefined
  return {
    id: n.id, kind: n.kind, title: n.title, body: n.body, groupId: n.group_id,
    groupName: n.group_id ? (get('SELECT name FROM groups WHERE id = ?', n.group_id)?.name ?? null) : null,
    link: n.link, read: !!n.read_at, createdAt: n.created_at, actor: actor ? { displayName: actor.display_name, avatarUrl: avatarUrl(actor) } : null,
  }
}
function prefs(userId: string): NotificationPrefs {
  const rows = new Map(all('SELECT * FROM notification_prefs WHERE user_id = ?', userId).map((r) => [r.group_id as string, r]))
  const global = rows.get('*')
  return {
    global: { emailMode: global?.email_mode ?? 'instant', mutedKinds: JSON.parse(global?.muted_kinds ?? '[]') },
    groups: myGroups(userId).map(({ group }) => {
      const r = rows.get(group.id)
      return { groupId: group.id, emailMode: r?.email_mode ?? null, mutedKinds: r?.muted_kinds ? JSON.parse(r.muted_kinds) : null }
    }),
  }
}
function prefScope(userId: string, groupId: string): void {
  if (groupId !== '*' && !myGroups(userId).some((g) => g.group.id === groupId)) throw notFound('groupe.introuvable', "Ce groupe n'existe pas, ou tu n'en fais pas partie.")
}

/** Un e-mail par personne avec ce qu'elle n'a pas encore lu (réglage « résumé quotidien »). */
export async function sendDigests(): Promise<void> {
  const pending = all(`SELECT n.*, u.email FROM notifications n JOIN users u ON u.id = n.user_id
    WHERE n.emailed = 0 AND u.email_verified_at IS NOT NULL AND u.deleted_at IS NULL AND u.suspended_at IS NULL ORDER BY n.created_at`)
  run('UPDATE notifications SET emailed = 1 WHERE emailed = 0')
  const byUser = Map.groupBy(pending.filter((n) => !n.read_at), (n) => n.email as string)
  for (const [email, list] of byUser) {
    const text = list.map((n) => `• ${n.title} : ${n.body}\n  ${config.baseUrl}${n.link}`).join('\n\n')
    await sendMail(email, `Ton résumé Attroupe (${list.length})`, text)
  }
}
let lastDigest = ''
addJob({
  name: 'résumé quotidien', everyMs: 3_600_000,
  run: async () => {
    const [day, hour] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(new Date()).split(' ') as [string, string]
    if (Number(hour.slice(0, 2)) < 18 || lastDigest === day) return
    lastDigest = day
    await sendDigests()
  },
})

export function notificationRoutes(app: Express): void {
  app.get('/api/moi/notifications', (req, res) => {
    const q = parse(z.strictObject({ filtre: z.enum(['non_lues', 'toutes']).default('toutes'), avant: z.string().optional() }), req.query)
    const cursor = q.avant ? get('SELECT * FROM notifications WHERE user_id = ? AND id = ?', req.user.id, q.avant) : undefined
    if (q.avant && !cursor) throw notFound('notification.introuvable', "Cette notification n'existe plus. Recharge la page.")
    const rows = all(`SELECT * FROM notifications WHERE user_id = ? ${q.filtre === 'non_lues' ? 'AND read_at IS NULL' : ''} ${cursor ? 'AND (created_at, id) < (?, ?)' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
      req.user.id, ...(cursor ? [cursor.created_at, cursor.id] : []), PAGE + 1)
    const page = rows.slice(0, PAGE)
    res.json({
      notifications: page.map(view), unread: get('SELECT count(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', req.user.id)!.n,
      nextBefore: rows.length > PAGE ? page.at(-1)!.id : null,
    })
  })
  app.post('/api/moi/notifications/lecture', (req, res) => {
    const { id } = parse(z.strictObject({ id: z.string().optional() }), req.body)
    if (id && !get('SELECT 1 FROM notifications WHERE user_id = ? AND id = ?', req.user.id, id)) throw notFound('notification.introuvable', "Cette notification n'existe plus.")
    run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND (? IS NULL OR id = ?)', now(), req.user.id, id ?? null, id ?? null)
    res.json({ ok: true })
  })
  app.get('/api/moi/preferences-notifications', (req, res) => void res.json(prefs(req.user.id)))
  app.put('/api/moi/preferences-notifications', (req, res) => {
    const b = parse(z.strictObject({ groupId: z.string(), emailMode: z.enum(['instant', 'daily', 'off']).nullable().optional(), mutedKinds: z.array(z.enum(KINDS)).max(KINDS.length).nullable().optional() }), req.body)
    prefScope(req.user.id, b.groupId)
    const old = get('SELECT * FROM notification_prefs WHERE user_id = ? AND group_id = ?', req.user.id, b.groupId)
    // undefined : inchangé ; null : revenir à la valeur héritée.
    const mode = b.emailMode === undefined ? (old?.email_mode ?? null) : b.emailMode
    const muted = b.mutedKinds === undefined ? (old?.muted_kinds ?? null) : b.mutedKinds && JSON.stringify(b.mutedKinds)
    run('INSERT OR REPLACE INTO notification_prefs (user_id, group_id, email_mode, muted_kinds) VALUES (?, ?, ?, ?)', req.user.id, b.groupId, mode, muted)
    res.json(prefs(req.user.id))
  })
  app.delete('/api/moi/preferences-notifications/:g', (req, res) => {
    run('DELETE FROM notification_prefs WHERE user_id = ? AND group_id = ?', req.user.id, String(req.params.g))
    res.json(prefs(req.user.id))
  })
}
