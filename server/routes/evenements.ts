import type { Express, Request, Router } from 'express'
import { z } from 'zod'
import type { Attendance, EventDetail, EventSummary, Presence } from '../../shared/api.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { canEditEvent, emit, groupUserIds, journal, markSubjectRead, memberRefs, myGroups, notify, userIdOf } from '../lib/domain.ts'
import { conflict, forbidden, HttpError, notFound, parse, zDay, zInstant, zText, zTextOrNull } from '../lib/http.ts'
import { capital, eventWhen, quote, short } from '../lib/textes.ts'
import { inRange, zTimeZone } from './dates.ts'

export const zRange = z.strictObject({ du: zDay.optional(), au: zDay.optional(), evenement: z.string().optional() })

function summary(row: Row, me: Row, refs = memberRefs(row.group_id), answers = all('SELECT * FROM attendances WHERE event_id = ? AND group_id = ?', row.id, row.group_id)): EventSummary {
  // Pour un événement à venir, les anciens membres ne comptent plus.
  const live = row.starts_at > now() ? answers.filter((a) => !refs.get(a.membership_id)!.former) : answers
  const by = (s: Presence) => live.filter((a) => a.status === s)
  return {
    id: row.id, groupId: row.group_id, title: row.title, startsAt: row.starts_at, endsAt: row.ends_at, allDay: !!row.all_day,
    timeZone: row.time_zone, locationName: row.location_name, status: row.status,
    author: refs.get(row.created_by)!,
    going: by('yes').map((a) => refs.get(a.membership_id)!), maybeCount: by('maybe').length, noCount: by('no').length,
    expected: by('yes').reduce((n, a) => n + 1 + a.guests, 0),
    myPresence: answers.find((a) => a.membership_id === me.id)?.status ?? null,
  }
}
/** `me` = mon appartenance dans le groupe de l'événement. */
export const eventSummary = (row: Row, me: Row): EventSummary => summary(row, me)

export function eventDetail(row: Row, me: Row): EventDetail {
  const refs = memberRefs(row.group_id)
  const answers = all('SELECT * FROM attendances WHERE event_id = ? AND group_id = ? ORDER BY responded_at', row.id, row.group_id)
  const answered = new Set(answers.map((a) => a.membership_id))
  const thread = get('SELECT id FROM threads WHERE event_id = ? AND group_id = ?', row.id, row.group_id)!
  const count = (sql: string) => get(sql, row.group_id, row.id)!.n as number
  const items = 'SELECT count(*) n FROM list_items i JOIN lists l ON l.id = i.list_id WHERE l.group_id = ? AND l.event_id = ? AND l.deleted_at IS NULL AND i.deleted_at IS NULL'
  return {
    ...summary(row, me, refs, answers),
    description: row.description, locationAddress: row.location_address, arrivalNote: row.arrival_note, capacity: row.capacity,
    currency: row.currency ?? get('SELECT currency FROM groups WHERE id = ?', row.group_id)!.currency,
    host: row.host_id ? refs.get(row.host_id)! : null,
    organizers: all('SELECT membership_id FROM event_organizers WHERE event_id = ? AND group_id = ?', row.id, row.group_id).map((o) => refs.get(o.membership_id)!),
    attendances: answers.map((a): Attendance => ({ member: refs.get(a.membership_id)!, status: a.status, guests: a.guests, comment: a.comment })),
    noAnswer: [...refs.values()].filter((r) => !r.former && !answered.has(r.id)),
    canEdit: canEditEvent(row, me), threadId: thread.id,
    closed: !!get('SELECT 1 FROM closures WHERE event_id = ? AND group_id = ? AND reopened_at IS NULL', row.id, row.group_id),
    counts: {
      lists: count('SELECT count(*) n FROM lists WHERE group_id = ? AND event_id = ? AND deleted_at IS NULL'),
      itemsTotal: count(items), itemsDone: count(`${items} AND i.done = 1`),
      tasksOpen: count("SELECT count(*) n FROM tasks WHERE group_id = ? AND event_id = ? AND deleted_at IS NULL AND status IN ('todo','doing')"),
      expenses: count('SELECT count(*) n FROM expenses WHERE group_id = ? AND event_id = ? AND deleted_at IS NULL'),
      albums: count('SELECT count(*) n FROM albums WHERE group_id = ? AND event_id = ? AND deleted_at IS NULL'),
      unread: get(`SELECT count(*) n FROM messages x LEFT JOIN reads r ON r.user_id = ? AND r.target_type = 'thread' AND r.target_id = x.thread_id
        WHERE x.thread_id = ? AND x.group_id = ? AND x.deleted_at IS NULL AND x.author_id <> ? AND x.created_at > coalesce(r.last_read_at, ?)`, me.user_id, thread.id, row.group_id, me.user_id, me.joined_at)!.n,
    },
  }
}

const zEvent = z.strictObject({
  title: zText(120), startsAt: zInstant, endsAt: zInstant.nullable().optional(), allDay: z.boolean().optional(), timeZone: zTimeZone.optional(),
  description: zTextOrNull(4000).optional(), locationName: zTextOrNull(120).optional(), locationAddress: zTextOrNull(300).optional(),
  arrivalNote: zTextOrNull(1000).optional(), hostMembershipId: z.string().nullable().optional(),
  capacity: z.int().min(1).max(10_000).nullable().optional(), currency: z.string().refine((c) => Intl.supportedValuesOf('currency').includes(c)).optional(),
})
type EventBody = z.output<typeof zEvent>

const columns = (b: Partial<EventBody>) => ({
  title: b.title, starts_at: b.startsAt, ends_at: b.endsAt, all_day: b.allDay === undefined ? undefined : Number(b.allDay), time_zone: b.timeZone,
  description: b.description, location_name: b.locationName, location_address: b.locationAddress, arrival_note: b.arrivalNote,
  host_id: b.hostMembershipId, capacity: b.capacity, currency: b.currency,
})
function check(groupId: string, startsAt: string, endsAt: string | null | undefined, hostId: string | null | undefined) {
  if (endsAt && endsAt < startsAt) throw new HttpError(400, 'dates.inversees', 'La fin est avant le début. Corrige les dates.')
  if (hostId && !get("SELECT 1 FROM memberships WHERE id = ? AND group_id = ? AND status = 'active'", hostId, groupId))
    throw new HttpError(400, 'membre.introuvable', 'Choisis un hôte parmi les membres du groupe.')
}

/** Crée l'événement, son fil, les présences (créateur présent d'office) et la ligne de journal. */
export function createEvent(group: Row, me: Row, b: EventBody, answers: Map<string, Presence> = new Map(), pollId: string | null = null): Row {
  check(group.id, b.startsAt, b.endsAt, b.hostMembershipId)
  const id = uid()
  tx(() => {
    const set = Object.fromEntries(Object.entries(columns(b)).filter(([, v]) => v !== undefined)) as Record<string, string | number | null>
    insert('events', { time_zone: group.time_zone, ...set, id, group_id: group.id, poll_id: pollId, created_by: me.id, created_at: now(), updated_at: now() })
    insert('threads', { id: uid(), group_id: group.id, event_id: id, created_by: me.id, created_at: now() })
    for (const [member, status] of new Map([[me.id as string, 'yes' as Presence], ...answers]))
      insert('attendances', { event_id: id, group_id: group.id, membership_id: member, status, responded_at: now(), updated_at: now() })
    journal(group.id, me.id, `Événement créé : ${b.title}`)
  })
  return get('SELECT * FROM events WHERE id = ? AND group_id = ?', id, group.id)!
}

const eventRow = (req: Request) => {
  const e = get('SELECT * FROM events WHERE id = ? AND group_id = ?', String(req.params.e), req.group.id)
  if (!e) throw notFound('evenement.introuvable', "Cet événement n'existe pas.")
  return e
}
const editable = (req: Request) => {
  const e = eventRow(req)
  if (!canEditEvent(e, req.member)) throw forbidden('droit.orga_requis', "Seuls les organisateurs de l'événement peuvent faire ça.")
  return e
}
const signal = (e: Row) => emit(e.group_id, { topic: 'event', id: e.id })
function tell(req: Request, e: Row, users: string[], kind: 'event_created' | 'event_updated' | 'event_cancelled' | 'attendance_changed', title: string, body: string) {
  notify({ users, kind, groupId: req.group.id, title: `${req.user.display_name} ${title}`, body, link: `/g/${req.group.id}/e/${e.id}`, actorId: req.user.id, subject: `event:${e.id}`, ...(kind === 'attendance_changed' && { replaces: 'actor' }) })
}
const facts = (e: Row) => [capital(eventWhen(e)), e.location_name && short(e.location_name)].filter(Boolean).join(', ')
const concerned = (e: Row) => all(`SELECT m.user_id FROM attendances a JOIN memberships m ON m.id = a.membership_id
  WHERE a.event_id = ? AND a.group_id = ? AND a.status <> 'no' AND m.status = 'active'`, e.id, e.group_id).map((r) => r.user_id as string)

export function myEventRoutes(app: Express): void {
  app.get('/api/moi/evenements', (req, res) => {
    const { du, au } = parse(zRange, req.query)
    const out = myGroups(req.user.id).flatMap(({ group, member }) => {
      const refs = memberRefs(group.id)
      return all('SELECT * FROM events WHERE group_id = ?', group.id).filter((e) => inRange(e, e.time_zone, du, au)).map((e) => summary(e, member, refs))
    })
    res.json(out.sort((a, b) => a.startsAt.localeCompare(b.startsAt)))
  })
}

export function eventRoutes(group: Router): void {
  group.get('/evenements', (req, res) => {
    const { du, au } = parse(zRange, req.query)
    const refs = memberRefs(req.group.id)
    res.json(all('SELECT * FROM events WHERE group_id = ? ORDER BY starts_at', req.group.id)
      .filter((e) => inRange(e, e.time_zone, du, au)).map((e) => summary(e, req.member, refs)))
  })
  group.post('/evenements', (req, res) => {
    const e = createEvent(req.group, req.member, parse(zEvent, req.body))
    signal(e)
    tell(req, e, groupUserIds(req.group.id), 'event_created', `a programmé ${quote(e.title)}`, facts(e))
    res.status(201).json(eventDetail(e, req.member))
  })
  group.get('/evenements/:e', (req, res) => {
    const e = eventRow(req)
    markSubjectRead(req.user.id, `event:${e.id}`)
    res.json(eventDetail(e, req.member))
  })
  group.patch('/evenements/:e', (req, res) => {
    const before = editable(req)
    if (before.status === 'cancelled') throw conflict('evenement.annule', 'Cet événement est annulé, il ne se modifie plus.')
    const b = parse(zEvent.partial(), req.body)
    check(req.group.id, b.startsAt ?? before.starts_at, b.endsAt === undefined ? before.ends_at : b.endsAt, b.hostMembershipId)
    tx(() => update('events', { ...columns(b), updated_at: now() }, 'id = ? AND group_id = ?', before.id, req.group.id))
    const e = eventRow(req)
    signal(e)
    const moved = ['starts_at', 'ends_at', 'all_day'].some((k) => e[k] !== before[k]), elsewhere = ['location_name', 'location_address'].some((k) => e[k] !== before[k])
    const news = [
      e.title !== before.title && `Avant : ${quote(before.title)}`,
      moved && (e.starts_at !== before.starts_at || e.all_day !== before.all_day ? `Nouvelle date : ${eventWhen(e)}` : 'L’heure de fin a changé'),
      elsewhere && (e.location_name || e.location_address ? `Nouveau lieu : ${short(e.location_name || e.location_address)}` : 'Le lieu a été retiré'),
    ].filter(Boolean)
    if (news.length) tell(req, e, concerned(e), 'event_updated', `${news.length > 1 ? 'a modifié' : moved ? 'a changé la date de' : elsewhere ? 'a changé le lieu de' : 'a renommé'} ${quote(e.title)}`, `${news.join('. ')}.`)
    res.json(eventDetail(e, req.member))
  })
  group.delete('/evenements/:e', (req, res) => {
    const e = editable(req)
    if (e.status !== 'cancelled') {
      tx(() => {
        update('events', { status: 'cancelled', updated_at: now() }, 'id = ? AND group_id = ?', e.id, req.group.id)
        journal(req.group.id, req.member.id, `Événement annulé : ${e.title}`)
      })
      signal(e)
      tell(req, e, concerned(e), 'event_cancelled', `a annulé ${quote(e.title)}`, `C’était prévu ${eventWhen(e)}.`)
    }
    res.json(eventDetail(eventRow(req), req.member))
  })
  group.put('/evenements/:e/ma-presence', (req, res) => {
    const e = eventRow(req)
    if (e.status === 'cancelled') throw conflict('evenement.annule', 'Cet événement est annulé : plus besoin de répondre.')
    const b = parse(z.strictObject({ status: z.enum(['yes', 'maybe', 'no']), guests: z.int().min(0).max(20).optional(), comment: zTextOrNull(300).optional() }), req.body)
    const old = get('SELECT * FROM attendances WHERE event_id = ? AND membership_id = ? AND group_id = ?', e.id, req.member.id, req.group.id)
    const guests = b.guests ?? old?.guests ?? 0
    const comment = b.comment === undefined ? old?.comment ?? null : b.comment
    run(`INSERT INTO attendances (event_id, group_id, membership_id, status, guests, comment, responded_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (event_id, membership_id) DO UPDATE SET status = excluded.status, guests = excluded.guests, comment = excluded.comment, updated_at = excluded.updated_at`,
      e.id, req.group.id, req.member.id, b.status, guests, comment, now(), now())
    signal(e)
    if (old?.status !== b.status) {
      const orgas = [e.created_by, ...all('SELECT membership_id FROM event_organizers WHERE event_id = ? AND group_id = ?', e.id, req.group.id).map((o) => o.membership_id)]
      const active = orgas.filter((m) => get("SELECT 1 FROM memberships WHERE id = ? AND group_id = ? AND status = 'active'", m, req.group.id))
      tell(req, e, active.map((m) => userIdOf(req.group.id, m)), 'attendance_changed', `${{ yes: 'vient à', maybe: 'viendra peut-être à', no: 'ne vient pas à' }[b.status]} ${quote(e.title)}`,
        [b.status !== 'no' && guests ? `Avec ${guests} invité${guests > 1 ? 's' : ''}.` : '', comment ? quote(comment, 120) : ''].filter(Boolean).join(' '))
    }
    res.json(eventDetail(e, req.member))
  })
  group.post('/evenements/:e/organisateurs/:m', (req, res) => {
    const e = editable(req), m = String(req.params.m)
    if (!get("SELECT 1 FROM memberships WHERE id = ? AND group_id = ? AND status = 'active'", m, req.group.id)) throw notFound('membre.introuvable', "Ce membre n'est pas dans le groupe.")
    run('INSERT OR IGNORE INTO event_organizers (event_id, group_id, membership_id) VALUES (?, ?, ?)', e.id, req.group.id, m)
    signal(e)
    res.json(eventDetail(e, req.member))
  })
  group.delete('/evenements/:e/organisateurs/:m', (req, res) => {
    const e = editable(req)
    if (!run('DELETE FROM event_organizers WHERE event_id = ? AND group_id = ? AND membership_id = ?', e.id, req.group.id, String(req.params.m)))
      throw notFound('membre.introuvable', "Ce membre n'est pas co-organisateur.")
    signal(e)
    res.json(eventDetail(e, req.member))
  })
}
