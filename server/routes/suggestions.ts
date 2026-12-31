// Demandes à la personne qui gère Attroupe, côté utilisateur : écrire, joindre des captures, répondre, dire si c'est réglé.
import type { Express, NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import type { TicketHome } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { all, get, type Row } from '../lib/db.ts'
import { addPost, byId, checkQuota, create, left, moveTo, spend, ticketDetail, ticketView } from '../lib/demandes.ts'
import { markSubjectRead } from '../lib/domain.ts'
import { removeFile, saveImage, upload } from '../lib/files.ts'
import { conflict, notFound, parse, zText } from '../lib/http.ts'

const REPLIES = 50, SHOTS = 4
const mine = (req: Request): Row => {
  const t = get('SELECT * FROM requests WHERE id = ? AND user_id = ? AND deleted_at IS NULL', String(req.params.id), req.user.id)
  if (!t) throw notFound('suggestion.introuvable', 'Cette demande est introuvable.')
  return t
}
/** Captures jointes, converties. Ce qui n'a pas servi est effacé, même en cas d'erreur. */
async function withShots(req: Request, save: (files: string[]) => void): Promise<void> {
  const sent = (req.files ?? []) as Express.Multer.File[], kept: string[] = []; let done = false
  try {
    for (const f of sent) kept.push((await saveImage(f.path, 2000)).file)
    save(kept); done = true
  } finally { await Promise.all([...sent.map((f) => f.filename), ...(done ? [] : kept)].map(removeFile)) }
}
export function suggestionRoutes(app: Express): void {
  const shots = upload(15, SHOTS).array('files', SHOTS)
  /** Refusé avant d'écrire quoi que ce soit sur le disque. */
  const limit = (what: 'new' | 'reply', max: number) => (req: Request, _res: Response, next: NextFunction) => { if (req.params.id) mine(req); checkQuota(req.user.id, what, max); next() }

  app.get('/api/moi/suggestions', (req, res) => {
    const home: TicketHome = { left: left(req.user.id, 'new', config.ticketsPerDay), perDay: config.ticketsPerDay, rows: all('SELECT * FROM requests WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500', req.user.id).map(ticketView) }
    res.json(home)
  })
  app.post('/api/moi/suggestions', limit('new', config.ticketsPerDay), shots, async (req, res) => {
    let id = ''
    await withShots(req, (files) => {
      const b = parse(z.strictObject({ kind: z.enum(['suggestion', 'bug']), title: zText(120), body: zText(4000), context: z.string().trim().max(300).optional() }), req.body)
      id = create({ userId: req.user.id, openedBy: null, who: req.user.display_name, kind: b.kind, title: b.title, body: b.body, context: (b.kind === 'bug' && b.context) || null, files })
    })
    res.status(201).json(ticketDetail(byId(id)!))
  })
  app.get('/api/moi/suggestions/:id', (req, res) => { const t = mine(req); markSubjectRead(req.user.id, `ticket:${t.id}`); res.json(ticketDetail(t)) })
  app.post('/api/moi/suggestions/:id/reponses', limit('reply', REPLIES), shots, async (req, res) => {
    const t = mine(req)
    await withShots(req, (files) => {
      const b = parse(z.strictObject({ body: zText(4000) }), req.body)
      spend(req.user.id, 'reply', REPLIES)
      addPost(t, { author: req.user.display_name, fromAdmin: false, body: b.body, files })
    })
    res.status(201).json(ticketDetail(byId(t.id)!))
  })
  /** Problème « à vérifier » : la personne confirme, ou renvoie en correction. */
  app.post('/api/moi/suggestions/:id/verification', (req, res) => {
    const t = mine(req), { fixed } = parse(z.strictObject({ fixed: z.boolean() }), req.body)
    if (t.kind !== 'bug' || t.step !== 'check' || t.duplicate_of) throw conflict('demande.etape', 'Cette demande a changé d’étape entre-temps.')
    spend(req.user.id, 'reply', REPLIES)
    moveTo(t, fixed ? 'fixed' : 'fixing', req.user.display_name, false)
    if (!fixed) addPost(t, { author: req.user.display_name, fromAdmin: false, body: 'Le problème est toujours là.' })
    res.json(ticketDetail(byId(t.id)!))
  })
}
