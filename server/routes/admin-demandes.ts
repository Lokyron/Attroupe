// Demandes, côté administration : tableau, étapes, priorité, notes, doublons, archives, corbeille.
import type { Express, Request, Response } from 'express'
import { z } from 'zod'
import type { AdminTicketDetail } from '../../shared/api.ts'
import { firstStep, FLOW, KINDS, PRIORITIES, PRIORITY, stepLabel, stepsOf } from '../../shared/demandes.ts'
import { all, get, now, run, tx, update, type Row } from '../lib/db.ts'
import { addPost, adminDetail, adminTicket, byId, create, moveTo, tell, trace } from '../lib/demandes.ts'
import { conflict, HttpError, notFound, parse, zText } from '../lib/http.ts'
import { log } from './admins.ts'

const zKind = z.enum(KINDS), zPriority = z.enum(PRIORITIES)
export function adminTicketRoutes(app: Express): void {
  const find = (req: Request): Row => {
    const t = get('SELECT * FROM requests WHERE id = ? AND deleted_at IS NULL', String(req.params.id))
    if (!t) throw notFound('demande.introuvable', 'Cette demande est introuvable.')
    return t
  }
  const back = (res: Response, id: string, status = 200) => { const d: AdminTicketDetail = adminDetail(byId(id)!); res.status(status).json(d) }
  const who = (res: Response) => res.locals.admin.login as string

  app.get('/api/admin/demandes', (req, res) => {
    const { archives } = parse(z.object({ archives: z.enum(['0', '1']).default('0') }), req.query)
    res.json(all(`SELECT * FROM requests WHERE deleted_at IS NULL AND archived_at IS ${archives === '1' ? 'NOT ' : ''}NULL ORDER BY updated_at DESC LIMIT 2000`).map(adminTicket))
  })
  app.post('/api/admin/demandes', (req, res) => {
    const b = parse(z.strictObject({ kind: zKind, title: zText(120), body: zText(4000), priority: zPriority.default('normal') }), req.body)
    back(res, create({ userId: null, openedBy: who(res), who: who(res), kind: b.kind, priority: b.priority, title: b.title, body: b.body, context: null }), 201)
  })
  app.get('/api/admin/demandes/:id', (req, res) => back(res, find(req).id))
  app.patch('/api/admin/demandes/:id', (req, res) => {
    const t = find(req), me = who(res)
    const b = parse(z.strictObject({ kind: zKind.optional(), step: z.string().max(20).optional(), priority: zPriority.optional(), assigneeId: z.string().max(60).nullable().optional(), waiting: z.boolean().optional() }), req.body)
    const kind = b.kind ?? t.kind
    if (b.step && !stepsOf(kind).some((s) => s.id === b.step)) throw new HttpError(400, 'demande.etape', 'Cette étape n’existe pas pour ce type de demande.')
    if (b.step && t.duplicate_of) throw conflict('demande.doublon', 'Cette demande suit celle à laquelle elle est rattachée. Détache-la d’abord.')
    const assignee = b.assigneeId ? get('SELECT * FROM admins WHERE id = ?', b.assigneeId) : null
    if (b.assigneeId && !assignee) throw notFound('admin.introuvable', 'Cet administrateur est introuvable.')
    tx(() => {
      if (kind !== t.kind) {
        update('requests', { kind, step: firstStep(kind), waiting: 0, updated_at: now() }, 'id = ?', t.id)
        trace(t.id, me, `Type : ${FLOW[t.kind as keyof typeof FLOW].label} devient ${FLOW[kind as keyof typeof FLOW].label}`)
        if (t.kind === 'suggestion' && kind === 'evolution') tell(t, 'Ta suggestion est retenue')
      }
      if (b.priority && b.priority !== t.priority) { update('requests', { priority: b.priority }, 'id = ?', t.id); trace(t.id, me, `Priorité : ${PRIORITY[b.priority]}`) }
      if (b.assigneeId !== undefined && b.assigneeId !== t.assignee_id) { update('requests', { assignee_id: b.assigneeId }, 'id = ?', t.id); trace(t.id, me, assignee ? `Confiée à ${assignee.login}` : 'Plus confiée à personne') }
      if (b.step && b.step !== byId(t.id)!.step) { moveTo(byId(t.id)!, b.step, me); log(res, `Demande n° ${t.number} : ${stepLabel(kind, b.step)}`) }
      if (b.waiting !== undefined && b.waiting !== !!byId(t.id)!.waiting) { update('requests', { waiting: Number(b.waiting) }, 'id = ?', t.id); trace(t.id, me, b.waiting ? 'Attend la réponse de la personne' : 'N’attend plus de réponse') }
    })
    back(res, t.id)
  })
  app.post('/api/admin/demandes/:id/reponses', (req, res) => {
    const t = find(req), b = parse(z.strictObject({ body: zText(4000), private: z.boolean().default(false), waiting: z.boolean().default(false) }), req.body)
    if (!t.user_id && !b.private) throw conflict('demande.interne', 'Personne n’attend de réponse ici. Écris plutôt une note.')
    tx(() => {
      addPost(t, { author: who(res), fromAdmin: true, private: b.private, body: b.body })
      if (!b.private) { update('requests', { waiting: Number(b.waiting) }, 'id = ?', t.id); tell(t, b.waiting ? 'On a besoin de ta réponse' : 'Réponse à ta demande') }
    })
    back(res, t.id, 201)
  })
  app.put('/api/admin/demandes/:id/doublon', (req, res) => {
    const t = find(req), { number } = parse(z.strictObject({ number: z.number().int().positive().nullable() }), req.body)
    const o = number === null ? null : get('SELECT * FROM requests WHERE number = ? AND deleted_at IS NULL', number)
    if (number !== null && !o) throw notFound('demande.introuvable', `Il n’y a pas de demande n° ${number}.`)
    if (o && (o.id === t.id || o.duplicate_of === t.id)) throw conflict('demande.boucle', 'Une demande ne peut pas être son propre doublon.')
    if (o?.duplicate_of) throw conflict('demande.boucle', `La demande n° ${number} est elle-même un doublon. Choisis celle qu’elle a rejointe.`)
    tx(() => {
      update('requests', { duplicate_of: o?.id ?? null, updated_at: now() }, 'id = ?', t.id)
      if (o) run('UPDATE requests SET duplicate_of = ? WHERE duplicate_of = ?', o.id, t.id) // ses propres doublons la suivent
      trace(t.id, who(res), o ? `Rattachée à la demande n° ${o.number}` : 'Détachée')
      if (o) trace(o.id, who(res), `La demande n° ${t.number} s’y rattache`)
    })
    back(res, t.id)
  })
  app.put('/api/admin/demandes/:id/archive', (req, res) => {
    const t = find(req), { on } = parse(z.strictObject({ on: z.boolean() }), req.body)
    if (on !== !!t.archived_at) tx(() => { update('requests', { archived_at: on ? now() : null }, 'id = ?', t.id); trace(t.id, who(res), on ? 'Archivée' : 'Sortie des archives') })
    back(res, t.id)
  })
  app.delete('/api/admin/demandes/:id', (req, res) => {
    const t = find(req)
    tx(() => {
      run('UPDATE requests SET duplicate_of = NULL WHERE duplicate_of = ?', t.id) // les demandes rattachées reviennent au tableau
      update('requests', { deleted_at: now(), duplicate_of: null }, 'id = ?', t.id)
      run('DELETE FROM notifications WHERE subject = ?', `ticket:${t.id}`)
      trace(t.id, who(res), 'Supprimée'); log(res, `Demande n° ${t.number} mise à la corbeille`)
    })
    res.json({ ok: true })
  })
  app.post('/api/admin/demandes/:id/restauration', (req, res) => {
    const t = get('SELECT * FROM requests WHERE id = ? AND deleted_at IS NOT NULL', String(req.params.id))
    if (!t) throw notFound('demande.introuvable', 'Cette demande ne peut plus être rétablie.')
    update('requests', { deleted_at: null }, 'id = ?', t.id); trace(t.id, who(res), 'Rétablie'); log(res, `Demande n° ${t.number} rétablie`)
    res.json({ ok: true })
  })
}
