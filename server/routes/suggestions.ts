// Suggestions des utilisateurs à l'administrateur de la plateforme : leur côté.
import type { Express, Request } from 'express'
import { z } from 'zod'
import type { Ticket, TicketDetail } from '../../shared/api.ts'
import { all, get, insert, now, tx, uid, update, type Row } from '../lib/db.ts'
import { markSubjectRead } from '../lib/domain.ts'
import { notFound, parse, throttle, zText } from '../lib/http.ts'

export const ticketView = (t: Row): Ticket => ({ id: t.id, kind: t.kind, title: t.title, status: t.status, createdAt: t.created_at, updatedAt: t.updated_at, replies: get('SELECT count(*) n FROM ticket_replies WHERE ticket_id = ?', t.id)!.n })
export const ticketDetail = (t: Row): TicketDetail => ({
  ...ticketView(t), body: t.body,
  thread: all('SELECT * FROM ticket_replies WHERE ticket_id = ? ORDER BY created_at, rowid', t.id).map((r) => ({ id: r.id, fromAdmin: !!r.from_admin, body: r.body, createdAt: r.created_at })),
})
export function reply(ticketId: string, fromAdmin: boolean, body: string): void {
  tx(() => { const t = now(); insert('ticket_replies', { id: uid(), ticket_id: ticketId, from_admin: Number(fromAdmin), body, created_at: t }); update('tickets', { updated_at: t }, 'id = ?', ticketId) })
}
export const zReply = z.strictObject({ body: zText(4000) })
const mine = (req: Request) => {
  const t = get('SELECT * FROM tickets WHERE id = ? AND user_id = ?', String(req.params.id), req.user.id)
  if (!t) throw notFound('suggestion.introuvable', 'Cette suggestion est introuvable.')
  return t
}
export function suggestionRoutes(app: Express): void {
  app.get('/api/moi/suggestions', (req, res) => res.json(all('SELECT * FROM tickets WHERE user_id = ? ORDER BY updated_at DESC', req.user.id).map(ticketView)))
  app.post('/api/moi/suggestions', (req, res) => {
    const b = parse(z.strictObject({ kind: z.enum(['idea', 'change', 'bug']), title: zText(120), body: zText(4000) }), req.body)
    throttle(`suggestion:${req.user.id}`, 10)
    const id = uid(), t = now()
    insert('tickets', { id, user_id: req.user.id, ...b, created_at: t, updated_at: t })
    res.status(201).json(ticketDetail(get('SELECT * FROM tickets WHERE id = ?', id)!))
  })
  app.get('/api/moi/suggestions/:id', (req, res) => { const t = mine(req); markSubjectRead(req.user.id, `ticket:${t.id}`); res.json(ticketDetail(t)) })
  app.post('/api/moi/suggestions/:id/reponses', (req, res) => {
    const t = mine(req), b = parse(zReply, req.body)
    throttle(`suggestion-reponse:${req.user.id}`, 30)
    reply(t.id, false, b.body)
    res.status(201).json(ticketDetail(get('SELECT * FROM tickets WHERE id = ?', t.id)!))
  })
}
