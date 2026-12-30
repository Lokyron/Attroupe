import type { Express } from 'express'
import type { Home } from '../../shared/api.ts'
import { all, now, type Row } from '../lib/db.ts'
import { memberRefs, myGroups } from '../lib/domain.ts'
import { albumSummary } from './albums.ts'
import { addDays, dayIn, span } from './dates.ts'
import { eventSummary } from './evenements.ts'
import { listItemView } from './listes.ts'
import { pollSummary } from './sondages.ts'
import { taskView } from './taches.ts'

function home(user: Row): Home {
  const groups = myGroups(user.id)
  if (!groups.length) return { nextEvents: [], toBring: [], myTasks: [], openPolls: [], balances: [], birthdays: [], memories: [] }
  const groupIds = groups.map((x) => x.group.id as string)
  const mine = groups.map((x) => x.member.id as string)
  const me = new Map(groups.map((x) => [x.group.id as string, x.member]))
  const marks = groupIds.map(() => '?').join(',') // autant de groupes que d'appartenances
  const today = dayIn(now(), user.time_zone)
  const refs = new Map(groupIds.map((g) => [g, memberRefs(g)]))

  const nextEvents = all(`SELECT * FROM events WHERE group_id IN (${marks}) AND status = 'published' ORDER BY starts_at`, ...groupIds)
    .filter((e) => span(e, e.time_zone)[1] > now()).slice(0, 10).map((e) => eventSummary(e, me.get(e.group_id)!))

  const toBring = all(`SELECT i.*, l.title list_title, e.title event_title FROM list_items i
      JOIN lists l ON l.id = i.list_id AND l.group_id = i.group_id AND l.deleted_at IS NULL
      LEFT JOIN events e ON e.id = l.event_id
      WHERE i.taken_by IN (${marks}) AND i.done = 0 AND i.deleted_at IS NULL
        AND (e.id IS NULL OR (e.status = 'published' AND coalesce(e.ends_at, e.starts_at) > ?))
      ORDER BY e.starts_at, i.position`, ...mine, new Date(Date.now() - 864e5).toISOString())
    .map((i) => ({ item: listItemView(i, refs.get(i.group_id)!), listId: i.list_id, listTitle: i.list_title, groupId: i.group_id, eventTitle: i.event_title }))

  const myTasks = all(`SELECT * FROM tasks WHERE assignee_id IN (${marks}) AND status IN ('todo','doing') AND deleted_at IS NULL ORDER BY due_at IS NULL, due_at`, ...mine)
    .map((t) => taskView(t, t.group_id))

  const openPolls = all(`SELECT * FROM polls p WHERE group_id IN (${marks}) AND status = 'open' AND deleted_at IS NULL AND (closes_at IS NULL OR closes_at > ?)
      AND NOT EXISTS (SELECT 1 FROM poll_votes v JOIN poll_options o ON o.id = v.option_id WHERE o.poll_id = p.id AND v.membership_id IN (${marks}))
      ORDER BY created_at DESC`, ...groupIds, now(), ...mine)
    .map((p) => pollSummary(p, me.get(p.group_id)!))

  // payé − dû + remboursements envoyés − reçus
  const balances = all(`SELECT group_id, currency, sum(v) net FROM (
      SELECT group_id, target_currency currency, amount_target_minor v FROM expenses WHERE payer_id IN (${marks}) AND deleted_at IS NULL
      UNION ALL SELECT x.group_id, x.target_currency, -s.share_target_minor FROM expense_shares s JOIN expenses x ON x.id = s.expense_id AND x.deleted_at IS NULL WHERE s.membership_id IN (${marks})
      UNION ALL SELECT group_id, currency, amount_minor FROM settlements WHERE from_id IN (${marks}) AND deleted_at IS NULL
      UNION ALL SELECT group_id, currency, -amount_minor FROM settlements WHERE to_id IN (${marks}) AND deleted_at IS NULL
    ) GROUP BY group_id, currency HAVING net <> 0`, ...mine, ...mine, ...mine, ...mine)
    .map((r) => ({ groupId: r.group_id, currency: r.currency, netMinor: r.net }))

  const until = addDays(today, 30), year = Number(today.slice(0, 4))
  /** Date (AAAA-MM-JJ) du jour anniversaire `monthDay` l'année `y`. */
  const inYear = (y: number, day: string) => new Date(Date.UTC(y, Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))).toISOString().slice(0, 10)
  const birthdays = all(`SELECT m.id, m.group_id, u.birthday FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.group_id IN (${marks}) AND m.status = 'active' AND m.user_id <> ? AND u.birthday IS NOT NULL`, ...groupIds, user.id)
    .map((r) => {
      const date = [year, year + 1].map((y) => inYear(y, r.birthday)).find((d) => d >= today)!
      return { groupId: r.group_id, member: refs.get(r.group_id)!.get(r.id)!, date }
    })
    .filter((b) => b.date <= until).sort((a, b) => a.date.localeCompare(b.date))

  const memories = all(`SELECT a.*, coalesce(e.starts_at, a.created_at) moment, g.time_zone zone FROM albums a
      JOIN groups g ON g.id = a.group_id LEFT JOIN events e ON e.id = a.event_id
      WHERE a.group_id IN (${marks}) AND a.deleted_at IS NULL AND EXISTS (SELECT 1 FROM photos p WHERE p.album_id = a.id AND p.deleted_at IS NULL)`, ...groupIds)
    .flatMap((a) => {
      const day = dayIn(a.moment, a.zone)
      // Le 31 décembre et le 2 janvier sont voisins : on essaie les années autour.
      const y = [year - 1, year, year + 1].find((x) => Math.abs(Date.parse(inYear(x, day)) - Date.parse(today)) <= 3 * 864e5)
      const yearsAgo = y === undefined ? 0 : y - Number(day.slice(0, 4))
      return yearsAgo > 0 ? [{ groupId: a.group_id, album: albumSummary(a, a.group_id), yearsAgo }] : []
    })

  return { nextEvents, toBring, myTasks, openPolls, balances, birthdays, memories }
}

export function homeRoutes(app: Express): void {
  app.get('/api/moi/accueil', (req, res) => res.json(home(req.user)))
}
