import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import type { Express, NextFunction, Request, Response, Router } from 'express'
import { z } from 'zod'
import type { Contact, Conversation, MemberRef, Message, MessagePage } from '../../shared/api.ts'
import { mediaUrl } from '../lib/crypto.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { avatarUrl, emit, groupUserIds, markSubjectRead, memberRefs, myGroups, notify } from '../lib/domain.ts'
import { filePath, removeFile, saveImage, upload } from '../lib/files.ts'
import { forbidden, HttpError, notFound, parse, zText } from '../lib/http.ts'
import { others } from '../lib/portee.ts'
import { quote } from '../lib/textes.ts'

/** Un fil de groupe et une conversation directe se traitent pareil : c'est une « boîte » de messages. */
interface Box { type: 'thread' | 'direct'; id: string; groupId: string | null; row: Row }
const column = (b: Box) => (b.type === 'thread' ? 'thread_id' : 'direct_id')
const subject = (b: Box) => `${b.type}:${b.id}`
const otherUser = (c: Row, me: string): string => (c.user_a === me ? c.user_b : c.user_a)
const userRow = (id: string) => get('SELECT * FROM users WHERE id = ?', id)!
const excerpt = (body: string) => (body.length > 120 ? `${body.slice(0, 117)}…` : body)
const fileName = (f: Express.Multer.File) => Buffer.from(f.originalname, 'latin1').toString('utf8')

function threadBox(req: Request): Box {
  const row = get('SELECT * FROM threads WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, String(req.params.f))
  if (!row) throw notFound('conversation.introuvable', "Cette conversation n'existe plus.")
  return { type: 'thread', id: row.id, groupId: req.group.id, row }
}
function directBox(req: Request): Box {
  const row = get('SELECT * FROM direct_conversations WHERE id = ? AND (user_a = ? OR user_b = ?)', String(req.params.c), req.user.id, req.user.id)
  if (!row) throw notFound('conversation.introuvable', "Cette conversation n'existe pas.")
  return { type: 'direct', id: row.id, groupId: null, row }
}

function authorRefs(b: Box): (userId: string) => MemberRef {
  if (b.groupId) {
    const refs = new Map([...memberRefs(b.groupId).values()].map((r) => [r.userId, r]))
    return (u) => refs.get(u)!
  }
  return (id) => {
    const u = userRow(id)
    return { id, userId: id, displayName: u.display_name, avatarUrl: avatarUrl(u), former: !!u.deleted_at }
  }
}
function messageView(m: Row, me: string, ref: (userId: string) => MemberRef): Message {
  const quoted = m.reply_to ? get('SELECT * FROM messages WHERE id = ?', m.reply_to) : undefined
  return {
    id: m.id, author: ref(m.author_id), mine: m.author_id === me, body: m.body, createdAt: m.created_at, editedAt: m.edited_at, deleted: !!m.deleted_at,
    replyTo: quoted ? { id: quoted.id, authorName: ref(quoted.author_id).displayName, excerpt: excerpt(quoted.body) } : null,
    reactions: all('SELECT emoji, count(*) count, sum(user_id = ?) mine FROM message_reactions WHERE message_id = ? GROUP BY emoji ORDER BY min(rowid)', me, m.id)
      .map((r) => ({ emoji: r.emoji, count: r.count, mine: !!r.mine })),
    attachments: all('SELECT * FROM message_files WHERE message_id = ? ORDER BY rowid', m.id)
      .map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, url: mediaUrl('file', f.id), isImage: f.mime === 'image/webp' })),
  }
}
function findMessage(b: Box, id: string): Row {
  const m = get(`SELECT * FROM messages WHERE ${column(b)} = ? AND id = ?`, b.id, id)
  if (!m) throw notFound('message.introuvable', "Ce message n'existe pas dans cette conversation.")
  return m
}
const one = (req: Request, b: Box, id: string) => messageView(findMessage(b, id), req.user.id, authorRefs(b))
const changed = (b: Box) => { if (b.groupId) emit(b.groupId, { topic: 'thread', id: b.id }) }

// ---------- Conversations
function conversation(userId: string, b: Box, joinedAt = ''): Conversation {
  const ref = authorRefs(b)
  const last = get(`SELECT * FROM messages WHERE ${column(b)} = ? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`, b.id)
  const read = get('SELECT last_read_at FROM reads WHERE user_id = ? AND target_type = ? AND target_id = ?', userId, b.type, b.id)?.last_read_at ?? joinedAt
  const unread = get(`SELECT count(*) n FROM messages WHERE ${column(b)} = ? AND deleted_at IS NULL AND author_id <> ? AND created_at > ?`, b.id, userId, read)!.n
  const archived = !!get('SELECT 1 FROM conversation_archives WHERE user_id = ? AND target_type = ? AND target_id = ?', userId, b.type, b.id)
  const event = b.row.event_id ? get('SELECT title FROM events WHERE group_id = ? AND id = ?', b.groupId!, b.row.event_id) : undefined
  const other = b.type === 'direct' ? userRow(otherUser(b.row, userId)) : null
  return {
    type: other ? 'direct' : b.row.event_id ? 'event' : 'free', id: b.id, groupId: b.groupId, eventId: b.row.event_id ?? null,
    title: other ? other.display_name : (event?.title ?? b.row.title ?? 'Discussion'), avatarUrl: other ? avatarUrl(other) : null,
    lastMessage: last ? { authorName: ref(last.author_id).displayName, excerpt: excerpt(last.body || 'Pièce jointe'), createdAt: last.created_at } : null,
    unread, archived, activityAt: b.row.last_message_at ?? b.row.created_at,
  }
}

function setArchived(req: Request, b: Box): { ok: true; archived: boolean } {
  const { archived } = parse(z.strictObject({ archived: z.boolean() }), req.body)
  if (archived) run('INSERT OR REPLACE INTO conversation_archives (user_id, target_type, target_id, archived_at) VALUES (?, ?, ?, ?)', req.user.id, b.type, b.id, now())
  else run('DELETE FROM conversation_archives WHERE user_id = ? AND target_type = ? AND target_id = ?', req.user.id, b.type, b.id)
  return { ok: true, archived }
}

// ---------- Envoi
function receive(box: (req: Request) => Box) {
  const files = upload(15, 5).any()
  // Le droit d'accès est vérifié avant d'écrire quoi que ce soit sur le disque.
  return [(req: Request, _res: Response, next: NextFunction) => { box(req); next() }, files]
}
const INLINE = /^image\/(jpeg|png|webp|gif|avif|tiff|heic|heif)$/
async function post(req: Request, res: Response, box: (req: Request) => Box): Promise<void> {
  const files = (req.files ?? []) as Express.Multer.File[]
  const stored: { name: string; mime: string; size: number; file: string }[] = []
  let saved = false
  try {
    const b = box(req)
    const input = parse(z.strictObject({ body: z.string().trim().max(8000).default(''), replyTo: z.string().optional() }), req.body)
    if (!input.body && !files.length) throw new HttpError(400, 'message.vide', 'Écris un message ou joins un fichier.')
    if (input.replyTo) findMessage(b, input.replyTo)
    for (const f of files) {
      const name = fileName(f).slice(-200) || 'fichier'
      if (INLINE.test(f.mimetype)) {
        const image = await saveImage(f.path, 1600)
        const base = name.slice(0, name.length - extname(name).length) || 'image'
        stored.push({ name: `${base}.webp`, mime: 'image/webp', size: (await stat(filePath(image.file))).size, file: image.file })
      } else {
        const mime = /^[\w.+-]+\/[\w.+-]+$/.test(f.mimetype) ? f.mimetype : 'application/octet-stream'
        stored.push({ name, mime, size: f.size, file: f.filename })
      }
    }
    const id = uid(); const t = now()
    tx(() => {
      insert('messages', { id, thread_id: b.type === 'thread' ? b.id : null, group_id: b.groupId, direct_id: b.type === 'direct' ? b.id : null, author_id: req.user.id, body: input.body, reply_to: input.replyTo || null, created_at: t })
      for (const s of stored) insert('message_files', { id: uid(), message_id: id, ...s })
      update(b.type === 'thread' ? 'threads' : 'direct_conversations', { last_message_at: t }, 'id = ?', b.id)
      run('DELETE FROM conversation_archives WHERE target_type = ? AND target_id = ?', b.type, b.id)
    })
    saved = true
    changed(b)
    announce(req, b, input.body, stored.length, input.replyTo || undefined)
    res.status(201).json(one(req, b, id))
  } finally {
    const keep = new Set(saved ? stored.map((s) => s.file) : [])
    await Promise.all([...files.map((f) => f.filename), ...stored.map((s) => s.file)].filter((f) => !keep.has(f)).map(removeFile))
  }
}
function announce(req: Request, b: Box, body: string, files: number, replyTo?: string): void {
  const name: string = req.user.display_name
  if (b.type === 'direct') {
    // Le contenu d'un message privé ne s'affiche pas sur un écran verrouillé.
    notify({ users: [otherUser(b.row, req.user.id)], kind: 'direct_message_posted', groupId: null, title: `${name} t’a écrit en privé`, body: 'Ouvre la conversation pour lire son message.', link: `/messages/d/${b.id}`, actorId: req.user.id, subject: subject(b), replaces: 'subject' })
    return
  }
  const quoted = replyTo ? findMessage(b, replyTo).author_id : null
  const where = quote(conversation(req.user.id, b).title)
  const text = body ? excerpt(body) : files > 1 ? `${files} fichiers joints` : 'Un fichier joint'
  for (const u of others(b.groupId!, req.user.id))
    notify({ users: [u], kind: 'message_posted', groupId: b.groupId, title: `${name} ${u === quoted ? 't’a répondu' : 'a écrit'} dans ${where}`, body: text, link: `/messages/t/${b.groupId}/${b.id}`, actorId: req.user.id, subject: subject(b), replaces: 'subject' })
}

/** Les mêmes routes de messages, pour un fil (`/fils/:f`) ou une conversation directe. */
function messageRoutes(router: Router, base: string, box: (req: Request) => Box): void {
  router.get(`${base}/messages`, (req: Request, res: Response) => {
    const b = box(req)
    const q = parse(z.strictObject({ avant: z.string().optional(), limite: z.coerce.number().int().min(1).max(100).default(40) }), req.query)
    const cursor = q.avant ? findMessage(b, q.avant) : null
    const rows = all(`SELECT * FROM messages WHERE ${column(b)} = ? ${cursor ? 'AND (created_at, id) < (?, ?)' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
      b.id, ...(cursor ? [cursor.created_at, cursor.id] : []), q.limite + 1)
    const page = rows.slice(0, q.limite).reverse()
    const lastReadAt = get('SELECT last_read_at FROM reads WHERE user_id = ? AND target_type = ? AND target_id = ?', req.user.id, b.type, b.id)?.last_read_at ?? null
    if (!q.avant) {
      run('INSERT INTO reads (user_id, target_type, target_id, last_read_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET last_read_at = excluded.last_read_at', req.user.id, b.type, b.id, now())
      markSubjectRead(req.user.id, subject(b))
    }
    const ref = authorRefs(b)
    const out: MessagePage = { messages: page.map((m) => messageView(m, req.user.id, ref)), nextBefore: rows.length > q.limite ? page[0]!.id : null, lastReadAt }
    res.json(out)
  })
  router.post(`${base}/messages`, ...receive(box), (req: Request, res: Response) => post(req, res, box))
  router.patch(`${base}/messages/:m`, (req: Request, res: Response) => {
    const b = box(req); const m = findMessage(b, String(req.params.m))
    if (m.deleted_at) throw notFound('message.introuvable', 'Ce message a été supprimé.')
    if (m.author_id !== req.user.id) throw forbidden('droit.requis', 'Tu ne peux modifier que tes messages.')
    const { body } = parse(z.strictObject({ body: z.string().trim().max(8000) }), req.body)
    if (!body && !get('SELECT 1 FROM message_files WHERE message_id = ?', m.id)) throw new HttpError(400, 'message.vide', 'Écris quelque chose, ou supprime le message.')
    update('messages', { body, edited_at: now() }, 'id = ?', m.id)
    changed(b)
    res.json(one(req, b, m.id))
  })
  router.delete(`${base}/messages/:m`, async (req: Request, res: Response) => {
    const b = box(req); const m = findMessage(b, String(req.params.m))
    if (m.author_id !== req.user.id && !(b.type === 'thread' && req.member.role === 'admin'))
      throw forbidden('droit.requis', 'Tu ne peux supprimer que tes messages.')
    const files = all('SELECT file FROM message_files WHERE message_id = ?', m.id)
    tx(() => {
      run('DELETE FROM message_files WHERE message_id = ?', m.id)
      run('DELETE FROM message_reactions WHERE message_id = ?', m.id)
      update('messages', { body: '', deleted_at: m.deleted_at ?? now() }, 'id = ?', m.id)
    })
    await Promise.all(files.map((f) => removeFile(f.file)))
    changed(b)
    res.json(one(req, b, m.id))
  })
  router.put(`${base}/messages/:m/reaction`, (req: Request, res: Response) => {
    const b = box(req); const m = findMessage(b, String(req.params.m))
    if (m.deleted_at) throw notFound('message.introuvable', 'Ce message a été supprimé.')
    const { emoji } = parse(z.strictObject({ emoji: z.string().min(1).max(16).regex(/^(?=.*(\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3))[^\p{L}\s]+$/u) }), req.body)
    const added = !run('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', m.id, req.user.id, emoji)
    if (added) insert('message_reactions', { message_id: m.id, user_id: req.user.id, emoji })
    changed(b)
    const stillThere = !b.groupId || groupUserIds(b.groupId).includes(m.author_id)
    if (added && stillThere) notify({
      users: [m.author_id], kind: 'reaction_added', groupId: b.groupId, title: `${req.user.display_name} a réagi ${emoji} à ton message${b.groupId ? '' : ' privé'}`, body: b.groupId && m.body ? quote(m.body, 120) : '',
      link: b.groupId ? `/messages/t/${b.groupId}/${b.id}` : `/messages/d/${b.id}`, actorId: req.user.id, subject: subject(b), replaces: 'actor',
    })
    res.json(one(req, b, m.id))
  })
}

export function meMessageRoutes(app: Express): void {
  app.get('/api/moi/conversations', (req, res) => {
    const threads = myGroups(req.user.id).flatMap(({ group, member }) =>
      all('SELECT * FROM threads WHERE group_id = ? AND deleted_at IS NULL', group.id).map((row) => conversation(req.user.id, { type: 'thread', id: row.id, groupId: group.id, row }, member.joined_at)))
    const directs = all('SELECT * FROM direct_conversations WHERE user_a = ? OR user_b = ?', req.user.id, req.user.id)
      .map((row) => conversation(req.user.id, { type: 'direct', id: row.id, groupId: null, row }))
    res.json([...threads, ...directs].sort((a, b) => b.activityAt.localeCompare(a.activityAt)))
  })
  const shared = `FROM memberships me JOIN groups g ON g.id = me.group_id AND g.deleted_at IS NULL
    JOIN memberships m ON m.group_id = g.id AND m.status = 'active' AND m.user_id <> me.user_id
    JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL WHERE me.user_id = ? AND me.status = 'active'`
  app.get('/api/moi/conversations/contacts', (req, res) => {
    const out = new Map<string, Contact>()
    for (const r of all(`SELECT u.id, u.display_name, u.avatar_file, g.name ${shared} ORDER BY u.display_name COLLATE NOCASE, g.name`, req.user.id)) {
      const c: Contact = out.get(r.id) ?? { userId: r.id, displayName: r.display_name, avatarUrl: avatarUrl(r), groupNames: [] }
      c.groupNames.push(r.name); out.set(r.id, c)
    }
    res.json([...out.values()])
  })
  app.post('/api/moi/conversations/direct', (req, res) => {
    const { userId } = parse(z.strictObject({ userId: z.string() }), req.body)
    if (!get(`SELECT 1 ${shared} AND u.id = ?`, req.user.id, userId)) throw notFound('contact.introuvable', 'Tu ne peux écrire qu\'aux personnes qui partagent un groupe avec toi.')
    const [a, b] = [req.user.id as string, userId].sort() as [string, string]
    const find = () => get('SELECT * FROM direct_conversations WHERE user_a = ? AND user_b = ?', a, b)
    let row = find()
    const created = !row
    if (!row) { insert('direct_conversations', { id: uid(), user_a: a, user_b: b, created_at: now() }); row = find()! }
    res.status(created ? 201 : 200).json(conversation(req.user.id, { type: 'direct', id: row.id, groupId: null, row }))
  })
  app.put('/api/moi/conversations/direct/:c/archive', (req, res) => void res.json(setArchived(req, directBox(req))))
  messageRoutes(app as unknown as Router, '/api/moi/conversations/direct/:c', directBox)
}

export function filRoutes(g: Router): void {
  const zTitle = z.strictObject({ title: zText(120) })
  const view = (req: Request, b: Box) => conversation(req.user.id, b, req.member.joined_at)
  const editable = (req: Request): Box => {
    const b = threadBox(req)
    if (b.row.event_id) throw forbidden('droit.requis', "La discussion d'un événement suit l'événement : elle ne se modifie pas.")
    if (b.row.created_by !== req.member.id && req.member.role !== 'admin') throw forbidden('droit.requis', "Seuls l'auteur du fil et les admins peuvent le modifier.")
    return b
  }
  g.post('/fils', (req, res) => {
    const { title } = parse(zTitle, req.body)
    const id = uid()
    insert('threads', { id, group_id: req.group.id, title, created_by: req.member.id, created_at: now() })
    emit(req.group.id, { topic: 'thread', id })
    res.status(201).json(view(req, { type: 'thread', id, groupId: req.group.id, row: get('SELECT * FROM threads WHERE group_id = ? AND id = ?', req.group.id, id)! }))
  })
  g.patch('/fils/:f', (req, res) => {
    const b = editable(req)
    const { title } = parse(zTitle, req.body)
    update('threads', { title }, 'group_id = ? AND id = ?', req.group.id, b.id)
    changed(b)
    res.json(view(req, threadBox(req)))
  })
  g.delete('/fils/:f', (req, res) => {
    const b = editable(req)
    const out = view(req, b)
    update('threads', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, b.id)
    changed(b)
    res.json(out)
  })
  g.put('/fils/:f/archive', (req, res) => void res.json(setArchived(req, threadBox(req))))
  messageRoutes(g, '/fils/:f', threadBox)
}
