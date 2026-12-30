// Chiffres de la plateforme : des totaux, jamais un contenu, un titre ou un montant.
import { statSync } from 'node:fs'
import { readdir, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import type { AdminStats, StatSeries } from '../../shared/api.ts'
import { config } from './config.ts'
import { all, get, now } from './db.ts'
import { online } from './domain.ts'
import { health, parisDay } from './mesures.ts'

/** Ce qui se compte par date de création. `group` : la table porte group_id, donc mesure aussi l'adoption par groupe. */
const COUNTED: { key: string; label: string; table: string; at?: string; where?: string; group?: boolean }[] = [
  { key: 'comptes', label: 'Nouveaux comptes', table: 'users' }, { key: 'groupes', label: 'Nouveaux groupes', table: 'groups' },
  { key: 'evenements', label: 'Événements', table: 'events', group: true }, { key: 'presences', label: 'Réponses de présence', table: 'attendances', at: 'responded_at', group: true },
  { key: 'sondages', label: 'Sondages', table: 'polls', group: true }, { key: 'listes', label: 'Listes', table: 'lists', group: true }, { key: 'articles', label: 'Articles de liste', table: 'list_items', group: true },
  { key: 'taches', label: 'Tâches', table: 'tasks', group: true }, { key: 'messages', label: 'Messages de groupe', table: 'messages', where: 'thread_id IS NOT NULL', group: true },
  { key: 'prives', label: 'Messages privés', table: 'messages', where: 'direct_id IS NOT NULL' },
  { key: 'depenses', label: 'Dépenses', table: 'expenses', group: true }, { key: 'remboursements', label: 'Remboursements', table: 'settlements', group: true },
  { key: 'photos', label: 'Photos et vidéos', table: 'photos', group: true }, { key: 'invitations', label: 'Invitations', table: 'invitations', group: true },
  { key: 'notifications', label: 'Notifications envoyées', table: 'notifications' }, { key: 'suggestions', label: 'Suggestions', table: 'tickets' },
]

const n = (sql: string, ...p: (string | number)[]) => Number(get(sql, ...p)!.n ?? 0)
const ratio = (a: number, b: number) => (b ? a / b : null)
const dayBefore = (day: string, k: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10) }
const hourOf = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString()
/** Comptes encore ouverts venus depuis cette date. Les sessions complètent les jours d'avant la mise en place des mesures. */
const activeSince = (days: number) => n(`SELECT count(*) n FROM users WHERE deleted_at IS NULL AND id IN (SELECT user_id FROM active_days WHERE day > ? UNION SELECT user_id FROM sessions WHERE last_seen_at >= ?)`, dayBefore(parisDay(), days), ago(days))

let disk: { at: number; bytes: number; files: number; free: number } | undefined
async function storage() {
  if (disk && Date.now() - disk.at < 300_000) return disk
  let bytes = 0, files = 0
  for (const f of await readdir(config.filesDir)) { const s = await stat(join(config.filesDir, f)).catch(() => null); if (s?.isFile()) { bytes += s.size; files++ } }
  const fs = await statfs(config.dataDir)
  return (disk = { at: Date.now(), bytes, files, free: fs.bavail * fs.bsize })
}

export async function platformStats(days: number): Promise<AdminStats> {
  const today = parisDay(), axis = Array.from({ length: days }, (_, i) => dayBefore(today, days - 1 - i)), index = new Map(axis.map((d, i) => [d, i]))
  const first = axis[0]!, before = dayBefore(first, days), hours = Array<number>(24).fill(0)
  const series: StatSeries[] = COUNTED.map((c) => {
    const at = c.at ?? 'created_at', where = c.where ? ` AND ${c.where}` : '', values = Array<number>(days).fill(0); let previous = 0
    for (const r of all(`SELECT substr(${at}, 1, 13) h, count(*) n FROM ${c.table} WHERE ${at} >= ?${where} GROUP BY h`, dayBefore(before, 1))) {
      const t = new Date(`${r.h}:00:00Z`), day = parisDay(t), i = index.get(day)
      if (i !== undefined) { values[i]! += r.n; if (!['notifications', 'comptes', 'suggestions'].includes(c.key)) hours[Number(hourOf.format(t).slice(0, 2))]! += r.n }
      else if (day >= before && day < first) previous += r.n
    }
    return { key: c.key, label: c.label, total: n(`SELECT count(*) n FROM ${c.table} WHERE 1${where}`), period: values.reduce((a, b) => a + b, 0), previous, values }
  })
  const since = n('SELECT count(*) n FROM active_days') ? (get('SELECT min(day) d FROM active_days')!.d as string) : null
  const fill = (rows: { d: string; n: number }[]) => { const v = Array<number>(days).fill(0); for (const r of rows) { const i = index.get(r.d); if (i !== undefined) v[i] = Math.max(v[i]!, r.n) } return v }
  const actives = fill(all('SELECT day d, count(*) n FROM active_days WHERE day >= ? GROUP BY day', first))
  const presence = all('SELECT at, users n FROM presence WHERE at >= ? ORDER BY at', new Date(`${dayBefore(first, 1)}T00:00:00Z`).toISOString()).map((r) => ({ at: r.at as string, d: parisDay(r.at), n: r.n as number }))
  const peaks = fill(presence)
  const start = Date.now() - 864e5, last24 = Array.from({ length: 24 }, (_, i) => ({ at: new Date(start + (i + 1) * 36e5).toISOString().slice(0, 13), users: 0 }))
  for (const p of presence) { const slot = last24.find((x) => x.at === p.at.slice(0, 13)); if (slot) slot.users = Math.max(slot.users, p.n) }

  const live = 'deleted_at IS NULL', accounts = n(`SELECT count(*) n FROM users WHERE ${live}`), groups = n(`SELECT count(*) n FROM groups WHERE ${live}`)
  const sizes = all(`SELECT (SELECT count(*) FROM memberships m WHERE m.group_id = g.id AND m.status = 'active') n FROM groups g WHERE g.${live}`).map((r) => r.n as number)
  const old = n(`SELECT count(*) n FROM users WHERE ${live} AND created_at < ?`, ago(30))
  const oldBack = n(`SELECT count(*) n FROM users WHERE ${live} AND created_at < ? AND id IN (SELECT user_id FROM active_days WHERE day > ? UNION SELECT user_id FROM sessions WHERE last_seen_at >= ?)`, ago(30), dayBefore(today, 30), ago(30))
  const from = new Date(`${dayBefore(first, 1)}T22:00:00Z`).toISOString(), touched = new Set<string>()
  const adoption = COUNTED.filter((c) => c.group).map((c) => {
    const ids = all(`SELECT DISTINCT group_id g FROM ${c.table} WHERE ${c.at ?? 'created_at'} >= ?${c.where ? ` AND ${c.where}` : ''} AND group_id IN (SELECT id FROM groups WHERE ${live})`, from)
    if (c.key !== 'invitations') for (const r of ids) touched.add(r.g)
    return { label: c.label, groups: ids.length }
  }).sort((a, b) => b.groups - a.groups)
  const day1 = activeSince(1), day30 = activeSince(30), sent = n('SELECT count(*) n FROM notifications WHERE created_at >= ?', from), store = await storage()
  const invited = n("SELECT count(*) n FROM invitations WHERE kind <> 'link'"), dbFile = join(config.dataDir, 'attroupe.sqlite')
  return {
    days: axis, measuredSince: since, series, actives, peaks, last24, hours, adoption,
    accounts: {
      total: accounts, active1: day1, active7: activeSince(7), active30: day30, stickiness: ratio(day1, day30), returning: ratio(oldBack, old),
      suspended: n(`SELECT count(*) n FROM users WHERE ${live} AND suspended_at IS NOT NULL`), inTrash: n('SELECT count(*) n FROM deleted_users'),
      verified: ratio(n(`SELECT count(*) n FROM users WHERE ${live} AND email_verified_at IS NOT NULL`), accounts), google: ratio(n(`SELECT count(*) n FROM users WHERE ${live} AND google_sub IS NOT NULL`), accounts),
      withGroup: ratio(n(`SELECT count(*) n FROM users WHERE ${live} AND id IN (SELECT m.user_id FROM memberships m JOIN groups g ON g.id = m.group_id AND g.${live} WHERE m.status = 'active')`), accounts),
      withPush: ratio(n(`SELECT count(*) n FROM users WHERE ${live} AND id IN (SELECT user_id FROM push_subscriptions)`), accounts),
    },
    groups: {
      total: groups, active: touched.size, inTrash: n('SELECT count(*) n FROM groups WHERE deleted_at IS NOT NULL'), averageSize: ratio(sizes.reduce((a, b) => a + b, 0), sizes.length),
      sizes: ([['1 membre', 0, 1], ['2 à 4', 2, 4], ['5 à 9', 5, 9], ['10 à 19', 10, 19], ['20 et plus', 20, Infinity]] as const).map(([label, lo, hi]) => ({ label, count: sizes.filter((s) => s >= lo && s <= hi).length })),
    },
    devices: all('SELECT label, count(DISTINCT user_id) count FROM sessions WHERE last_seen_at >= ? GROUP BY label ORDER BY count DESC', ago(30)).map((r) => ({ label: r.label, count: r.count })),
    engagement: {
      notificationsRead: ratio(n('SELECT count(*) n FROM notifications WHERE created_at >= ? AND read_at IS NOT NULL', from), sent),
      invitationsAccepted: ratio(n("SELECT count(*) n FROM invitations WHERE kind <> 'link' AND status = 'accepted'"), invited),
      itemsDone: ratio(n('SELECT count(*) n FROM list_items WHERE deleted_at IS NULL AND done = 1'), n('SELECT count(*) n FROM list_items WHERE deleted_at IS NULL')),
      tasksDone: ratio(n("SELECT count(*) n FROM tasks WHERE deleted_at IS NULL AND status = 'done'"), n('SELECT count(*) n FROM tasks WHERE deleted_at IS NULL')),
    },
    system: { databaseBytes: (() => { try { return statSync(process.env.ATTROUPE_DB ?? dbFile).size } catch { return 0 } })(), filesBytes: store.bytes, files: store.files, freeBytes: store.free, memoryBytes: process.memoryUsage().rss, errors: health.errors, startedAt: health.since },
    online: online(), generatedAt: now(),
  }
}
