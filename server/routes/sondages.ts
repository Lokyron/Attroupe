import type { Request, Router } from 'express'
import { z } from 'zod'
import type { Poll, PollOption, PollSummary, Presence } from '../../shared/api.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { emit, groupUserIds, markSubjectRead, memberRefs, notify } from '../lib/domain.ts'
import { conflict, forbidden, HttpError, notFound, parse, zInstant, zText, zTextOrNull } from '../lib/http.ts'
import { capital, eventWhen, quote, some } from '../lib/textes.ts'
import { createEvent, eventDetail } from './evenements.ts'

const statusOf = (p: Row) => (p.status === 'open' && p.closes_at && p.closes_at <= now() ? 'closed' : p.status) as PollSummary['status']

function options(p: Row, me: Row): PollOption[] {
  const refs = memberRefs(p.group_id)
  const votes = all('SELECT v.* FROM poll_votes v JOIN poll_options o ON o.id = v.option_id WHERE o.poll_id = ? AND v.group_id = ?', p.id, p.group_id)
  return all('SELECT * FROM poll_options WHERE poll_id = ? AND group_id = ? ORDER BY position', p.id, p.group_id).map((o) => {
    const mine = votes.filter((v) => v.option_id === o.id)
    return {
      id: o.id, label: o.label, startsAt: o.starts_at, endsAt: o.ends_at, allDay: !!o.all_day,
      votes: mine.map((v) => ({ member: refs.get(v.membership_id)!, value: v.value as Presence })),
      myVote: mine.find((v) => v.membership_id === me.id)?.value ?? null,
      score: mine.reduce((n, v) => n + (v.value === 'yes' ? 2 : v.value === 'maybe' ? 1 : 0), 0),
    }
  })
}
/** Score, puis nombre de oui, puis ordre des options (le tri est stable). */
const best = (opts: PollOption[]) => {
  const yes = (o: PollOption) => o.votes.filter((v) => v.value === 'yes').length
  return [...opts].sort((a, b) => b.score - a.score || yes(b) - yes(a))[0]
}
function summarize(p: Row, opts: PollOption[]): PollSummary {
  const top = best(opts)
  const tz = get('SELECT time_zone FROM groups WHERE id = ?', p.group_id)!.time_zone
  const leader = !top?.score ? null : top.label ?? new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', ...(top.allDay ? {} : { hour: '2-digit', minute: '2-digit' }) }).format(new Date(top.startsAt!)).replace(/, 0?(\d+):(\d\d)$/, (_x, h, m) => `, ${h} h${m === '00' ? '' : ` ${m}`}`)
  return {
    id: p.id, groupId: p.group_id, kind: p.kind, title: p.title, status: statusOf(p), closesAt: p.closes_at, createdAt: p.created_at,
    optionCount: opts.length, voterCount: new Set(opts.flatMap((o) => o.votes.map((v) => v.member.id))).size,
    iVoted: opts.some((o) => o.myVote), leader,
  }
}
/** `me` = mon appartenance dans le groupe du sondage. */
export const pollSummary = (row: Row, me: Row): PollSummary => summarize(row, options(row, me))

function pollView(p: Row, me: Row): Poll {
  const opts = options(p, me)
  return {
    ...summarize(p, opts), description: p.description, allowMemberOptions: !!p.allow_member_options,
    author: memberRefs(p.group_id).get(p.created_by)!, canEdit: me.role === 'admin' || p.created_by === me.id,
    options: opts, bestOptionId: best(opts)?.score ? best(opts)!.id : null, eventId: p.event_id,
  }
}

const zOption = z.strictObject({ label: zText(120).optional(), startsAt: zInstant.optional(), endsAt: zInstant.nullable().optional(), allDay: z.boolean().optional() })
function addOption(p: { id: string; group_id: string; kind: string }, o: z.output<typeof zOption>, position: number) {
  const date = p.kind === 'date'
  if (date ? !o.startsAt || o.label : !o.label || o.startsAt) throw new HttpError(400, 'option.invalide', date ? 'Chaque option doit être une date.' : 'Chaque option doit être un texte.')
  if (o.startsAt && o.endsAt && o.endsAt < o.startsAt) throw new HttpError(400, 'dates.inversees', 'La fin est avant le début. Corrige les dates.')
  insert('poll_options', { id: uid(), poll_id: p.id, group_id: p.group_id, label: o.label ?? null, starts_at: o.startsAt ?? null, ends_at: o.endsAt ?? null, all_day: Number(!!o.allDay), position })
}

const pollRow = (req: Request) => {
  const p = get('SELECT * FROM polls WHERE id = ? AND group_id = ? AND deleted_at IS NULL', String(req.params.s), req.group.id)
  if (!p) throw notFound('sondage.introuvable', "Ce sondage n'existe pas.")
  return p
}
const editable = (req: Request) => {
  const p = pollRow(req)
  if (req.member.role !== 'admin' && p.created_by !== req.member.id) throw forbidden('droit.auteur_requis', "Seuls l'auteur du sondage ou un admin peuvent faire ça.")
  return p
}
const stillOpen = (p: Row) => { if (statusOf(p) !== 'open') throw conflict('sondage.ferme', 'Ce sondage est fermé.') }
const optionIn = (p: Row, id: string) => {
  const o = get('SELECT * FROM poll_options WHERE id = ? AND poll_id = ? AND group_id = ?', id, p.id, p.group_id)
  if (!o) throw notFound('option.introuvable', "Cette option n'existe pas.")
  return o
}
const mayEditOptions = (req: Request) => {
  const p = pollRow(req)
  if (!p.allow_member_options) editable(req)
  stillOpen(p)
  return p
}
function done(req: Request, p: Row): Poll {
  emit(req.group.id, { topic: 'poll', id: p.id })
  return pollView(pollRow(req), req.member)
}

export function pollRoutes(group: Router): void {
  group.get('/sondages', (req, res) => {
    res.json(all('SELECT * FROM polls WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', req.group.id).map((p) => pollSummary(p, req.member)))
  })
  group.post('/sondages', (req, res) => {
    const b = parse(z.strictObject({ kind: z.enum(['date', 'choice']), title: zText(120), description: zTextOrNull(2000).optional(), closesAt: zInstant.nullable().optional(), allowMemberOptions: z.boolean().optional(), options: z.array(zOption).min(2).max(30) }), req.body)
    const id = uid()
    tx(() => {
      insert('polls', { id, group_id: req.group.id, kind: b.kind, title: b.title, description: b.description ?? null, closes_at: b.closesAt ?? null, allow_member_options: Number(b.allowMemberOptions ?? true), created_by: req.member.id, created_at: now(), updated_at: now() })
      b.options.forEach((o, i) => addOption({ id, group_id: req.group.id, kind: b.kind }, o, i))
    })
    emit(req.group.id, { topic: 'poll', id })
    notify({ users: groupUserIds(req.group.id), kind: 'poll_created', groupId: req.group.id, title: `${req.user.display_name} demande ton avis : ${quote(b.title)}`,
      body: b.kind === 'choice' ? `Au choix : ${some(b.options.map((o) => o.label ?? '').filter(Boolean))}.` : `${b.options.length} dates proposées.`, link: `/g/${req.group.id}/sondages/${id}`, actorId: req.user.id, subject: `poll:${id}` })
    res.status(201).json(pollView(get('SELECT * FROM polls WHERE id = ? AND group_id = ?', id, req.group.id)!, req.member))
  })
  group.get('/sondages/:s', (req, res) => {
    const p = pollRow(req)
    markSubjectRead(req.user.id, `poll:${p.id}`)
    res.json(pollView(p, req.member))
  })
  group.patch('/sondages/:s', (req, res) => {
    const p = editable(req)
    const b = parse(z.strictObject({ title: zText(120).optional(), description: zTextOrNull(2000).optional(), closesAt: zInstant.nullable().optional(), allowMemberOptions: z.boolean().optional(), status: z.enum(['open', 'closed']).optional() }), req.body)
    if (b.status && (p.status === 'converted' || p.status === 'cancelled')) throw conflict('sondage.ferme', 'Ce sondage est terminé.')
    // Rouvrir un sondage échu efface l'ancienne échéance.
    const closesAt = b.closesAt === undefined && b.status === 'open' && p.closes_at && p.closes_at <= now() ? null : b.closesAt
    update('polls', { title: b.title, description: b.description, closes_at: closesAt, status: b.status, allow_member_options: b.allowMemberOptions === undefined ? undefined : Number(b.allowMemberOptions), updated_at: now() }, 'id = ? AND group_id = ?', p.id, req.group.id)
    res.json(done(req, p))
  })
  group.delete('/sondages/:s', (req, res) => {
    const p = editable(req)
    update('polls', { deleted_at: now() }, 'id = ? AND group_id = ?', p.id, req.group.id)
    emit(req.group.id, { topic: 'poll', id: p.id })
    res.json({ ok: true })
  })
  group.post('/sondages/:s/options', (req, res) => {
    const p = mayEditOptions(req)
    const b = parse(zOption, req.body)
    const n = get('SELECT count(*) n, coalesce(max(position), -1) last FROM poll_options WHERE poll_id = ? AND group_id = ?', p.id, req.group.id)!
    if (n.n >= 30) throw conflict('sondage.trop_options', 'Ce sondage a déjà 30 options.')
    addOption(p as any, b, n.last + 1)
    res.status(201).json(done(req, p))
  })
  group.delete('/sondages/:s/options/:o', (req, res) => {
    const p = mayEditOptions(req)
    const o = optionIn(p, String(req.params.o))
    if (get('SELECT count(*) n FROM poll_options WHERE poll_id = ? AND group_id = ?', p.id, req.group.id)!.n <= 2) throw conflict('sondage.deux_options', 'Un sondage garde au moins deux options.')
    run('DELETE FROM poll_options WHERE id = ? AND group_id = ?', o.id, req.group.id)
    res.json(done(req, p))
  })
  group.put('/sondages/:s/options/:o/mon-vote', (req, res) => {
    const p = pollRow(req)
    const o = optionIn(p, String(req.params.o))
    stillOpen(p)
    const { value } = parse(z.strictObject({ value: z.enum(['yes', 'maybe', 'no']).nullable() }), req.body)
    if (value === null) run('DELETE FROM poll_votes WHERE option_id = ? AND membership_id = ? AND group_id = ?', o.id, req.member.id, req.group.id)
    else run('INSERT INTO poll_votes (option_id, group_id, membership_id, value) VALUES (?, ?, ?, ?) ON CONFLICT (option_id, membership_id) DO UPDATE SET value = excluded.value', o.id, req.group.id, req.member.id, value)
    res.json(done(req, p))
  })
  group.post('/sondages/:s/conversion', (req, res) => {
    const p = editable(req)
    const b = parse(z.strictObject({ optionId: z.string().optional() }), req.body)
    if (p.kind !== 'date') throw conflict('sondage.pas_de_date', 'Seul un sondage de dates devient un événement.')
    if (p.status === 'converted' || p.status === 'cancelled') throw conflict('sondage.ferme', 'Ce sondage est terminé.')
    const id = b.optionId ?? best(options(p, req.member))!.id
    const o = optionIn(p, id)
    // Les oui deviennent présents ; si je convertis après avoir voté autre chose, mon vote est gardé.
    const active = `SELECT v.membership_id, v.value FROM poll_votes v JOIN memberships m ON m.id = v.membership_id AND m.status = 'active'
      WHERE v.option_id = ? AND v.group_id = ? AND (v.value = 'yes' OR v.membership_id = ?)`
    const answers = new Map(all(active, o.id, req.group.id, req.member.id).map((v) => [v.membership_id as string, v.value as Presence]))
    const event = tx(() => {
      const e = createEvent(req.group, req.member, { title: p.title, description: p.description, startsAt: o.starts_at, endsAt: o.ends_at, allDay: !!o.all_day }, answers, p.id)
      update('polls', { status: 'converted', event_id: e.id, updated_at: now() }, 'id = ? AND group_id = ?', p.id, req.group.id)
      return e
    })
    emit(req.group.id, { topic: 'poll', id: p.id })
    emit(req.group.id, { topic: 'event', id: event.id })
    notify({ users: groupUserIds(req.group.id), kind: 'poll_converted', groupId: req.group.id, title: `${req.user.display_name} a fixé la date de ${quote(p.title)}`, body: capital(eventWhen(event)), link: `/g/${req.group.id}/e/${event.id}`, actorId: req.user.id, subject: `event:${event.id}` })
    res.status(201).json(eventDetail(event, req.member))
  })
}
