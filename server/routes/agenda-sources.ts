import type { Express, Request } from 'express'
import ICAL from 'ical.js'
import { z } from 'zod'
import type { CalendarSource } from '../../shared/api.ts'
import { decrypt, encrypt, hash } from '../lib/crypto.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { conflict, HttpError, notFound, parse, throttle, zText } from '../lib/http.ts'
import { addJob } from '../lib/jobs.ts'
import { safeFetch } from '../lib/safe-fetch.ts'
import { addDays, isTimeZone, localToUtc, midnight } from './dates.ts'

const MAX_SLOTS = 2000
const FAILED = "Impossible de lire cet agenda. Vérifie que l'adresse est bien un lien d'abonnement iCal public (https ou webcal)."
const badUrl = () => new HttpError(400, 'agenda.url_refusee', FAILED)

interface Slot { starts_at: string; ends_at: string; all_day: number; details: { title?: string; description?: string; locationName?: string } }
/** Créneaux occupés d'un fichier ICS. Les participants ne sont pas lus ; les textes sont chiffrés au rangement. */
export function parseIcs(text: string, userTz: string): Slot[] {
  const root = new ICAL.Component(ICAL.parse(text) as any)
  if (root.name !== 'vcalendar') throw new Error('pas un agenda')
  const from = new Date(Date.now() - 90 * 864e5).toISOString(), to = new Date(Date.now() + 365 * 864e5).toISOString()
  const out: Slot[] = []
  const texts = (c: ICAL.Component): Slot['details'] => {
    const of = (name: string, max: number) => { const v = c.getFirstPropertyValue(name); return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined }
    return { title: of('summary', 200), description: of('description', 2000), locationName: of('location', 200) }
  }
  const instant = (t: ICAL.Time, tzid: string | null) => {
    if (!t.isDate && t.zone.tzid !== 'floating') return t.toJSDate().toISOString()
    return localToUtc(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second), tzid && isTimeZone(tzid) ? tzid : userTz)
  }
  const add = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    const c = item.component
    if (c.getFirstPropertyValue('transp') === 'TRANSPARENT' || c.getFirstPropertyValue('status') === 'CANCELLED') return
    const tzid = (c.getFirstProperty('dtstart')?.getParameter('tzid') as string | undefined) ?? null
    let a: string, b: string
    if (start.isDate) {
      const day = (t: ICAL.Time) => t.toString().slice(0, 10)
      const first = day(start), last = day(end) > first ? addDays(day(end), -1) : first
      a = midnight(first, userTz); b = midnight(last, userTz)
      if (midnight(addDays(last, 1), userTz) <= from || a >= to) return
    } else {
      a = instant(start, tzid); b = instant(end, tzid)
      if (b <= a || b <= from || a >= to) return
    }
    if (out.length < MAX_SLOTS) out.push({ starts_at: a, ends_at: b, all_day: Number(start.isDate), details: texts(c) })
  }
  const events = root.getAllSubcomponents('vevent').filter((c) => c.hasProperty('dtstart'))
  const exceptions = new Map<string, ICAL.Component[]>()
  const masters = new Set(events.filter((c) => !c.hasProperty('recurrence-id')).map((c) => String(c.getFirstPropertyValue('uid'))))
  for (const c of events) if (c.hasProperty('recurrence-id')) {
    const key = String(c.getFirstPropertyValue('uid'))
    exceptions.set(key, [...(exceptions.get(key) ?? []), c])
  }
  let steps = 50_000 // borne le développement d'une règle abusive
  for (const c of events) {
    const id = String(c.getFirstPropertyValue('uid'))
    if (c.hasProperty('recurrence-id') && masters.has(id)) continue
    const event = new ICAL.Event(c, { exceptions: c.hasProperty('recurrence-id') ? [] : exceptions.get(id) ?? [], strictExceptions: true })
    const freq = (c.getFirstPropertyValue('rrule') as ICAL.Recur | null)?.freq
    if (!event.isRecurring() || freq === 'SECONDLY' || freq === 'MINUTELY') { add(event, event.startDate, event.endDate); continue }
    const it = event.iterator()
    for (let next = it.next(); next && steps-- > 0 && out.length < MAX_SLOTS; next = it.next()) {
      if (next.toJSDate().toISOString() >= to) break
      const o = event.getOccurrenceDetails(next)
      add(o.item, o.startDate, o.endDate)
    }
  }
  return out
}

/** Télécharge et remplace les créneaux d'une source. Lève si l'agenda est illisible. */
async function download(url: string, userTz: string) {
  const r = await safeFetch(url, { maxBytes: 5_000_000, headers: { accept: 'text/calendar' } })
  if (r.status !== 200) throw new Error(`réponse ${r.status}`)
  return parseIcs(r.body.toString('utf8'), userTz)
}
function store(source: Row, slots: ReturnType<typeof parseIcs>) {
  tx(() => {
    if (!get("SELECT 1 FROM calendar_sources WHERE id = ? AND status <> 'disabled'", source.id)) return // supprimée ou désactivée entre-temps
    run('DELETE FROM personal_events WHERE source_id = ? AND user_id = ?', source.id, source.user_id)
    for (const { details, ...s } of slots) insert('personal_events', { id: uid(), user_id: source.user_id, title: '', ...s, source_id: source.id, details_enc: encrypt(JSON.stringify(details)), created_at: now(), updated_at: now() })
    update('calendar_sources', { status: 'ok', error: null, last_sync_at: now() }, 'id = ?', source.id)
  })
}
async function sync(source: Row) {
  try {
    const tz = get('SELECT time_zone FROM users WHERE id = ?', source.user_id)!.time_zone
    store(source, await download(decrypt(source.url_enc), tz))
  } catch {
    update('calendar_sources', { status: 'error', error: FAILED, last_sync_at: now() }, "id = ? AND status <> 'disabled'", source.id)
  }
}
addJob({
  name: 'agendas-importes', everyMs: 3_600_000,
  run: async () => { for (const s of all("SELECT s.* FROM calendar_sources s JOIN users u ON u.id = s.user_id WHERE s.status <> 'disabled' AND u.deleted_at IS NULL")) await sync(s) },
})

const view = (s: Row): CalendarSource => ({
  id: s.id, label: s.label, host: s.host, status: s.status, lastSyncAt: s.last_sync_at, error: s.error,
  eventCount: get('SELECT count(*) n FROM personal_events WHERE source_id = ?', s.id)!.n,
})
const mine = (req: Request) => {
  const s = get('SELECT * FROM calendar_sources WHERE id = ? AND user_id = ?', String(req.params.id), req.user.id)
  if (!s) throw notFound('agenda.introuvable', "Cet agenda n'existe pas.")
  return s
}

export function calendarSourceRoutes(app: Express): void {
  app.get('/api/moi/agenda-sources', (req, res) => res.json(all('SELECT * FROM calendar_sources WHERE user_id = ? ORDER BY created_at', req.user.id).map(view)))
  app.post('/api/moi/agenda-sources', async (req, res) => {
    throttle(`agenda:${req.user.id}`, 20)
    const b = parse(z.strictObject({ url: zText(2000), label: zText(60).optional() }), req.body)
    let url: URL
    try { url = new URL(b.url.replace(/^webcal:\/\//i, 'https://')) } catch { throw badUrl() }
    if (url.protocol !== 'https:') throw badUrl()
    const urlHash = hash(url.href)
    const free = () => {
      if (get('SELECT 1 FROM calendar_sources WHERE user_id = ? AND url_hash = ?', req.user.id, urlHash)) throw conflict('agenda.deja_ajoute', 'Tu as déjà ajouté cet agenda.')
      if (get('SELECT count(*) n FROM calendar_sources WHERE user_id = ?', req.user.id)!.n >= 5) throw conflict('agenda.trop', 'Tu as déjà 5 agendas. Retires-en un avant.')
    }
    free()
    const slots = await download(url.href, req.user.time_zone).catch(() => { throw badUrl() })
    free()
    const id = uid()
    insert('calendar_sources', { id, user_id: req.user.id, label: b.label ?? url.hostname, url_enc: encrypt(url.href), url_hash: urlHash, host: url.hostname, created_at: now() })
    store(get('SELECT * FROM calendar_sources WHERE id = ?', id)!, slots)
    res.status(201).json(view(get('SELECT * FROM calendar_sources WHERE id = ?', id)!))
  })
  app.get('/api/moi/agenda-sources/:id', (req, res) => res.json(view(mine(req))))
  app.patch('/api/moi/agenda-sources/:id', async (req, res) => {
    const s = mine(req)
    const b = parse(z.strictObject({ label: zText(60).optional(), disabled: z.boolean().optional() }), req.body)
    update('calendar_sources', { label: b.label, status: b.disabled === undefined ? undefined : b.disabled ? 'disabled' : 'ok' }, 'id = ? AND user_id = ?', s.id, req.user.id)
    if (b.disabled) run('DELETE FROM personal_events WHERE source_id = ? AND user_id = ?', s.id, req.user.id)
    else if (b.disabled === false && s.status === 'disabled') { throttle(`agenda:${req.user.id}`, 20); await sync(mine(req)) }
    res.json(view(mine(req)))
  })
  app.delete('/api/moi/agenda-sources/:id', (req, res) => {
    run('DELETE FROM calendar_sources WHERE id = ? AND user_id = ?', mine(req).id, req.user.id)
    res.json({ ok: true })
  })
  app.post('/api/moi/agenda-sources/:id/synchronisation', async (req, res) => {
    const s = mine(req)
    if (s.status === 'disabled') throw conflict('agenda.desactive', "Réactive cet agenda avant de le synchroniser.")
    throttle(`agenda:${req.user.id}`, 20)
    await sync(s)
    res.json(view(mine(req)))
  })
}
