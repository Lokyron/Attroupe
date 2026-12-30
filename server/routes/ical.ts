import type { Express } from 'express'
import { z } from 'zod'
import type { CalendarFeed, CalendarFeedCreated } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { hash, newToken } from '../lib/crypto.ts'
import { all, get, insert, now, run, uid, type Row } from '../lib/db.ts'
import { myGroups } from '../lib/domain.ts'
import { notFound, parse, throttle, zText } from '../lib/http.ts'
import { addDays, dayIn } from './dates.ts'

const view = (f: Row): CalendarFeed => ({ id: f.id, label: f.label, groupId: f.group_id, includePersonal: !!f.include_personal, createdAt: f.created_at, lastUsedAt: f.last_used_at })

const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')
/** Pliage RFC 5545 : 75 octets par ligne, sans couper un caractère. */
function fold(line: string): string {
  let out = '', size = 0
  for (const c of line) {
    const n = Buffer.byteLength(c)
    if (size + n > 75) { out += '\r\n '; size = 1 }
    out += c; size += n
  }
  return out
}
const stamp = (iso: string) => iso.replace(/[-:]|\.\d{3}/g, '')

function vevent(r: Row, tz: string, summary: string): string[] {
  const date = (day: string) => day.replaceAll('-', '')
  const time = r.all_day
    ? [`DTSTART;VALUE=DATE:${date(dayIn(r.starts_at, tz))}`, `DTEND;VALUE=DATE:${date(addDays(dayIn(r.ends_at ?? r.starts_at, tz), 1))}`]
    : [`DTSTART:${stamp(r.starts_at)}`, ...(r.ends_at ? [`DTEND:${stamp(r.ends_at)}`] : [])]
  const location = [r.location_name, r.location_address].filter(Boolean).join(', ')
  return ['BEGIN:VEVENT', `UID:${r.id}@attroupe`, `DTSTAMP:${stamp(r.updated_at)}`, ...time, `SUMMARY:${escape(summary)}`,
    ...(r.description ? [`DESCRIPTION:${escape(r.description)}`] : []), ...(location ? [`LOCATION:${escape(location)}`] : []),
    ...(r.status === 'cancelled' ? ['STATUS:CANCELLED'] : []), 'END:VEVENT']
}

function calendar(feed: Row, user: Row): string {
  const since = new Date(Date.now() - 365 * 864e5).toISOString()
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Attroupe//FR', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escape(`Attroupe · ${feed.label}`)}`]
  for (const { group } of myGroups(user.id)) {
    if (feed.group_id && group.id !== feed.group_id) continue
    for (const e of all('SELECT * FROM events WHERE group_id = ? AND starts_at > ? ORDER BY starts_at', group.id, since))
      lines.push(...vevent(e, e.time_zone, `${e.title} (${group.name})`))
  }
  if (feed.include_personal)
    for (const p of all('SELECT * FROM personal_events WHERE user_id = ? AND source_id IS NULL AND deleted_at IS NULL AND starts_at > ? ORDER BY starts_at', user.id, since))
      lines.push(...vevent(p, user.time_zone, p.title))
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}

export function icalPublicRoutes(app: Express): void {
  app.get('/ical/:token.ics', (req, res) => {
    const feed = get('SELECT * FROM calendar_feeds WHERE token_hash = ? AND revoked_at IS NULL', hash(String(req.params.token)))
    const user = feed && get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND suspended_at IS NULL', feed.user_id)
    if (!feed || !user) return void res.status(404).type('text/plain').send('Flux introuvable.')
    run('UPDATE calendar_feeds SET last_used_at = ? WHERE id = ?', now(), feed.id)
    const body = calendar(feed, user)
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-cache', ETag: `"${hash(body).slice(0, 32)}"` }).send(body)
  })
}

export function calendarFeedRoutes(app: Express): void {
  app.get('/api/moi/flux-ical', (req, res) => res.json(all('SELECT * FROM calendar_feeds WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at', req.user.id).map(view)))
  app.post('/api/moi/flux-ical', (req, res) => {
    throttle(`flux:${req.user.id}`, 20)
    const b = parse(z.strictObject({ label: zText(60).optional(), groupId: z.string().nullable().optional(), includePersonal: z.boolean().optional() }), req.body)
    const group = b.groupId ? myGroups(req.user.id).find((x) => x.group.id === b.groupId)?.group : null
    if (b.groupId && !group) throw notFound('groupe.introuvable', "Ce groupe n'existe pas, ou tu n'en fais pas partie.")
    const id = uid(), token = newToken()
    insert('calendar_feeds', { id, user_id: req.user.id, token_hash: hash(token), label: b.label ?? group?.name ?? 'Tous mes groupes', group_id: group?.id ?? null, include_personal: Number(!!b.includePersonal), created_at: now() })
    const url = `${config.baseUrl}/ical/${token}.ics`
    const created: CalendarFeedCreated = { ...view(get('SELECT * FROM calendar_feeds WHERE id = ?', id)!), url, webcalUrl: url.replace(/^https?:/, 'webcal:') }
    res.status(201).json(created)
  })
  app.delete('/api/moi/flux-ical/:id', (req, res) => {
    if (!run('UPDATE calendar_feeds SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', now(), String(req.params.id), req.user.id))
      throw notFound('flux.introuvable', "Ce flux n'existe pas.")
    res.json({ ok: true })
  })
}
