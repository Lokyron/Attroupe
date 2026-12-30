import type { Express, Request, Router } from 'express'
import { z } from 'zod'
import type { Availability, BusySlot, Conflict, PersonalEvent } from '../../shared/api.ts'
import { decrypt } from '../lib/crypto.ts'
import { all, get, insert, now, uid, update, type Row } from '../lib/db.ts'
import { memberRefs, myGroups } from '../lib/domain.ts'
import { conflict, HttpError, notFound, parse, zDay, zInstant, zText, zTextOrNull } from '../lib/http.ts'
import { addDays, dayIn, inRange, midnight, overlaps, span } from './dates.ts'
import { zRange } from './evenements.ts'

/** Textes d'un créneau importé. À n'appeler que pour son propriétaire. */
function details(r: Row): { title?: string; description?: string; locationName?: string } {
  try { return r.details_enc ? JSON.parse(decrypt(r.details_enc)) : {} } catch { return {} }
}
const view = (r: Row): PersonalEvent => ({ id: r.id, title: r.title, description: r.description, locationName: r.location_name, ...(r.source_id ? { title: 'Occupé', ...details(r) } : {}), startsAt: r.starts_at, endsAt: r.ends_at, allDay: !!r.all_day, sourceId: r.source_id })
const zPersonal = z.strictObject({ title: zText(120), startsAt: zInstant, endsAt: zInstant.nullable().optional(), allDay: z.boolean().optional(), description: zTextOrNull(2000).optional(), locationName: zTextOrNull(200).optional() })
const columns = (b: Partial<z.output<typeof zPersonal>>) => ({ title: b.title, starts_at: b.startsAt, ends_at: b.endsAt, all_day: b.allDay === undefined ? undefined : Number(b.allDay), description: b.description, location_name: b.locationName })
const ordered = (start: string, end: string | null | undefined) => { if (end && end < start) throw new HttpError(400, 'dates.inversees', 'La fin est avant le début. Corrige les dates.') }

const mine = (req: Request) => {
  const r = get('SELECT * FROM personal_events WHERE id = ? AND user_id = ? AND deleted_at IS NULL', String(req.params.id), req.user.id)
  if (!r) throw notFound('creneau.introuvable', "Ce créneau n'existe pas.")
  return r
}
const writable = (req: Request) => {
  const r = mine(req)
  if (r.source_id) throw conflict('creneau.importe', "Ce créneau vient d'un agenda importé. Modifie-le à la source.")
  return r
}

function conflicts(req: Request): Conflict[] {
  const q = parse(z.strictObject({ debut: zInstant, fin: zInstant.optional(), journee: z.enum(['true', 'false', '1', '0']).optional(), exclure: z.string().optional() }), req.query)
  const tz = req.user.time_zone
  const [from, to] = span({ starts_at: q.debut, ends_at: q.fin, all_day: q.journee === 'true' || q.journee === '1' }, tz)
  const out: Conflict[] = []
  for (const { group, member } of myGroups(req.user.id)) {
    for (const e of all(`SELECT e.* FROM events e JOIN attendances a ON a.event_id = e.id AND a.membership_id = ? AND a.status = 'yes'
        WHERE e.group_id = ? AND e.status = 'published'`, member.id, group.id))
      if (e.id !== q.exclure && overlaps(span(e, e.time_zone), from, to)) out.push({ kind: 'group', title: e.title, startsAt: e.starts_at, endsAt: e.ends_at, groupId: group.id })
  }
  for (const p of all('SELECT * FROM personal_events WHERE user_id = ? AND deleted_at IS NULL', req.user.id))
    if (p.id !== q.exclure && overlaps(span(p, tz), from, to)) out.push({ kind: 'personal', title: view(p).title, startsAt: p.starts_at, endsAt: p.ends_at, groupId: null })
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

function availability(group: Row, du: string, au: string): Availability {
  const tz = group.time_zone
  const from = midnight(du, tz), to = midnight(addDays(au, 1), tz)
  const refs = memberRefs(group.id)
  const members = all(`SELECT m.id, m.user_id, u.time_zone, u.agenda_visibility visibility FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.group_id = ? AND m.status = 'active' AND u.agenda_visibility <> 'none'`, group.id)
  const slots: (BusySlot & { days: [string, string] })[] = []
  for (const m of members) {
    const details = m.visibility === 'details'
    // « Occupé » : le titre n'est même pas lu. Les créneaux importés n'en ont jamais.
    const personal = all(`SELECT starts_at, ends_at, all_day${details ? ', CASE WHEN source_id IS NULL THEN title END title' : ''}
      FROM personal_events WHERE user_id = ? AND deleted_at IS NULL AND starts_at < ?`, m.user_id, to).map((r) => [r, m.time_zone] as const)
    const events = all(`SELECT e.starts_at, e.ends_at, e.all_day, e.time_zone${details ? ', e.title' : ''} FROM events e
      JOIN attendances a ON a.event_id = e.id AND a.membership_id = ? AND a.status = 'yes'
      WHERE e.group_id = ? AND e.status = 'published' AND e.starts_at < ?`, m.id, group.id, to).map((r) => [r, r.time_zone] as const)
    for (const [r, zone] of [...personal, ...events]) {
      const [a, b] = span(r, zone)
      // Une journée entière reste le même jour quel que soit le fuseau.
      const days: [string, string] = r.all_day ? [dayIn(a, zone), addDays(dayIn(b, zone), -1)] : [dayIn(a, tz), dayIn(new Date(Math.max(Date.parse(a), Date.parse(b) - 1)).toISOString(), tz)]
      if (r.all_day ? days[1] >= du && days[0] <= au : overlaps([a, b], from, to))
        slots.push({ member: refs.get(m.id)!, startsAt: a, endsAt: b, allDay: !!r.all_day, title: r.title ?? null, days })
    }
  }
  slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const days: Availability['days'] = []
  for (let day = du; day <= au; day = addDays(day, 1)) {
    const busy = new Set(slots.filter((s) => s.days[0] <= day && s.days[1] >= day).map((s) => s.member.id))
    days.push({ day, free: members.filter((m) => !busy.has(m.id)).map((m) => refs.get(m.id)!), busy: [...busy].map((id) => refs.get(id)!) })
  }
  return { slots: slots.map(({ days: _days, ...s }) => s), days }
}

export function agendaRoutes(app: Express): void {
  app.get('/api/moi/agenda', (req, res) => {
    const { du, au } = parse(zRange, req.query)
    res.json(all('SELECT * FROM personal_events WHERE user_id = ? AND deleted_at IS NULL ORDER BY starts_at', req.user.id)
      .filter((r) => inRange(r, req.user.time_zone, du, au)).map(view))
  })
  app.post('/api/moi/agenda', (req, res) => {
    const b = parse(zPersonal, req.body)
    ordered(b.startsAt, b.endsAt)
    const id = uid()
    insert('personal_events', { id, user_id: req.user.id, title: b.title, starts_at: b.startsAt, ends_at: b.endsAt ?? null, all_day: Number(!!b.allDay), description: b.description ?? null, location_name: b.locationName ?? null, created_at: now(), updated_at: now() })
    res.status(201).json(view(get('SELECT * FROM personal_events WHERE id = ?', id)!))
  })
  app.get('/api/moi/agenda/conflits', (req, res) => res.json(conflicts(req)))
  app.get('/api/moi/agenda/:id', (req, res) => res.json(view(mine(req))))
  app.patch('/api/moi/agenda/:id', (req, res) => {
    const r = writable(req)
    const b = parse(zPersonal.partial(), req.body)
    ordered(b.startsAt ?? r.starts_at, b.endsAt === undefined ? r.ends_at : b.endsAt)
    update('personal_events', { ...columns(b), updated_at: now() }, 'id = ? AND user_id = ?', r.id, req.user.id)
    res.json(view(mine(req)))
  })
  app.delete('/api/moi/agenda/:id', (req, res) => {
    update('personal_events', { deleted_at: now() }, 'id = ? AND user_id = ?', writable(req).id, req.user.id)
    res.json({ ok: true })
  })
}

export function availabilityRoutes(group: Router): void {
  group.get('/disponibilites', (req, res) => {
    const { du, au } = parse(z.strictObject({ du: zDay, au: zDay }), req.query)
    if (au < du || au >= addDays(du, 60)) throw new HttpError(400, 'periode.invalide', 'Choisis une période de 60 jours au plus.')
    res.json(availability(req.group, du, au))
  })
}
