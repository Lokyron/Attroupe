// Demandes des utilisateurs : ce que le côté utilisateur et le côté administration ont en commun.
import type { AdminTicket, Ticket, TicketDetail, TicketPost } from '../../shared/api.ts'
import { FLOW, isClosed, stepLabel, type TicketKind } from '../../shared/demandes.ts'
import { config } from './config.ts'
import { mediaUrl } from './crypto.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from './db.ts'
import { notify } from './domain.ts'
import { removeFile } from './files.ts'
import { HttpError } from './http.ts'
import { addJob } from './jobs.ts'
import { parisDay } from './mesures.ts'

export const byId = (id: string) => get('SELECT * FROM requests WHERE id = ?', id)
const filesOf = (requestId: string, postId: string | null) => all('SELECT id FROM request_files WHERE request_id = ? AND post_id IS ? ORDER BY rowid', requestId, postId).map((f) => ({ id: f.id as string, url: mediaUrl('demande', f.id) }))
const posts = (id: string, inside: boolean): TicketPost[] => all(`SELECT * FROM request_posts WHERE request_id = ? ${inside ? '' : 'AND private = 0'} ORDER BY created_at, rowid`, id)
  .map((p) => ({ id: p.id, fromAdmin: !!p.from_admin, private: !!p.private, by: inside ? p.author : null, body: p.body, files: filesOf(id, p.id), createdAt: p.created_at }))
/** Une demande regroupée avance avec celle qu'elle rejoint. */
const leading = (t: Row): Row => (t.duplicate_of && byId(t.duplicate_of)) || t

export function ticketView(t: Row): Ticket {
  const l = leading(t)
  return { id: t.id, number: t.number, kind: t.kind, title: t.title, state: stepLabel(l.kind, l.step), closed: isClosed(l.kind, l.step), waiting: !!t.waiting, createdAt: t.created_at, updatedAt: t.updated_at }
}
export function ticketDetail(t: Row): TicketDetail {
  const l = leading(t), steps = FLOW[l.kind as TicketKind].steps, at = steps.findIndex((s) => s.id === l.step)
  return { ...ticketView(t), body: t.body, context: t.context, files: filesOf(t.id, null), thread: posts(t.id, false), steps: at < 0 ? [] : steps.map((s) => s.label), at, toCheck: t.kind === 'bug' && t.step === 'check' && !t.duplicate_of, merged: !!t.duplicate_of }
}
export function adminTicket(t: Row): AdminTicket {
  const last = get('SELECT from_admin f FROM request_posts WHERE request_id = ? AND private = 0 ORDER BY created_at DESC, rowid DESC LIMIT 1', t.id)
  return {
    id: t.id, number: t.number, kind: t.kind, step: t.step, priority: t.priority, title: t.title, author: t.user_id ? get('SELECT display_name FROM users WHERE id = ?', t.user_id)!.display_name : null,
    openedBy: t.opened_by, assignee: t.assignee_id ? { id: t.assignee_id, email: get('SELECT login FROM admins WHERE id = ?', t.assignee_id)!.login } : null,
    waiting: !!t.waiting, unanswered: !!t.user_id && (last ? !last.f : !isClosed(t.kind, t.step)), closed: isClosed(t.kind, t.step), archived: !!t.archived_at,
    duplicates: get('SELECT count(*) n FROM requests WHERE duplicate_of = ? AND deleted_at IS NULL', t.id)!.n, duplicateOf: t.duplicate_of ? get('SELECT number FROM requests WHERE id = ?', t.duplicate_of)!.number : null, createdAt: t.created_at, updatedAt: t.updated_at,
  }
}
export const adminDetail = (t: Row) => ({
  ...adminTicket(t), body: t.body as string, context: t.context as string | null, files: filesOf(t.id, null), thread: posts(t.id, true),
  linked: all('SELECT * FROM requests WHERE duplicate_of = ? AND deleted_at IS NULL ORDER BY number', t.id).map((d) => ({ id: d.id as string, number: d.number as number, title: d.title as string })),
  history: all('SELECT id, who, text, created_at createdAt FROM request_log WHERE request_id = ? ORDER BY created_at DESC, rowid DESC', t.id) as { id: string; who: string; text: string; createdAt: string }[],
})

export const trace = (id: string, who: string, text: string) => insert('request_log', { id: uid(), request_id: id, who, text, created_at: now() })
export function create(t: { userId: string | null; openedBy: string | null; who: string; kind: TicketKind; priority?: string; title: string; body: string; context: string | null; files?: string[] }): string {
  const id = uid(), at = now()
  tx(() => {
    if (t.userId) spend(t.userId, 'new', config.ticketsPerDay)
    insert('requests', { id, user_id: t.userId, opened_by: t.openedBy, kind: t.kind, step: FLOW[t.kind].steps[0]!.id, priority: t.priority ?? 'normal', title: t.title, body: t.body, context: t.context, created_at: at, updated_at: at })
    for (const file of t.files ?? []) insert('request_files', { id: uid(), request_id: id, post_id: null, file })
    trace(id, t.who, 'Demande ouverte')
  })
  return id
}
export function addPost(t: Row, p: { author: string; fromAdmin: boolean; private?: boolean; body: string; files?: string[] }): void {
  tx(() => {
    const id = uid(), at = now()
    insert('request_posts', { id, request_id: t.id, author: p.author, from_admin: Number(p.fromAdmin), private: Number(!!p.private), body: p.body, created_at: at })
    for (const file of p.files ?? []) insert('request_files', { id: uid(), request_id: t.id, post_id: id, file })
    // La personne a répondu : on ne l'attend plus, et une demande rangée revient sous les yeux.
    if (!p.private) update('requests', { updated_at: at, ...(p.fromAdmin ? {} : { waiting: 0, archived_at: null }) }, 'id = ?', t.id)
  })
}
/** Passe à une étape, garde la trace, et prévient les personnes concernées (celle-ci et les demandes regroupées). */
export function moveTo(t: Row, step: string, who: string, tellAuthor = true): void {
  if (step === t.step) return
  const label = stepLabel(t.kind, step)
  update('requests', { step, updated_at: now(), waiting: 0 }, 'id = ?', t.id)
  trace(t.id, who, `Étape : ${label}`)
  if (step === FLOW[t.kind as TicketKind].steps[0]!.id) return
  if (tellAuthor) tell(t, `Ta demande est passée à « ${label} »`)
  if (isClosed(t.kind, step)) for (const d of all('SELECT * FROM requests WHERE duplicate_of = ? AND deleted_at IS NULL', t.id)) tell(d, `Ta demande est passée à « ${label} »`)
}
export function tell(t: Row, title: string): void {
  if (t.user_id && !t.deleted_at && get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', t.user_id)) notify({ users: [t.user_id], kind: 'ticket_updated', groupId: null, title, body: t.title, link: `/moi/suggestions/${t.id}`, actorId: null, subject: `ticket:${t.id}` })
}

// ---------- Limites par personne et par jour. Le compte est gardé à part : supprimer une demande n'en rend pas une de plus.
const MESSAGE = { new: (n: number) => `Tu as déjà envoyé ${n} demandes aujourd’hui. Tu pourras en écrire d’autres demain.`, reply: (n: number) => `Tu as déjà envoyé ${n} réponses aujourd’hui. Reviens demain.` }
export function left(userId: string, what: 'new' | 'reply', max: number): number {
  return Math.max(0, max - (get('SELECT n FROM request_quota WHERE user_id = ? AND day = ? AND what = ?', userId, parisDay(new Date()), what)?.n ?? 0))
}
export function checkQuota(userId: string, what: 'new' | 'reply', max: number): void { if (!left(userId, what, max)) throw new HttpError(429, 'demande.limite', MESSAGE[what](max)) }
export function spend(userId: string, what: 'new' | 'reply', max: number): void {
  checkQuota(userId, what, max)
  run('INSERT INTO request_quota (user_id, day, what, n) VALUES (?, ?, ?, 1) ON CONFLICT (user_id, day, what) DO UPDATE SET n = n + 1', userId, parisDay(new Date()), what)
}

/** Trente jours après la suppression : la demande, sa conversation et ses captures disparaissent pour de bon. */
export async function purgeRequests(): Promise<void> {
  const old = new Date(Date.now() - 30 * 864e5).toISOString()
  const files = tx(() => all('SELECT id FROM requests WHERE deleted_at < ?', old).flatMap(({ id }) => {
    const names = all('SELECT file FROM request_files WHERE request_id = ?', id).map((f) => f.file as string)
    run('UPDATE requests SET duplicate_of = NULL WHERE duplicate_of = ?', id)
    run('DELETE FROM requests WHERE id = ?', id) // le reste suit
    return names
  }))
  run('DELETE FROM request_quota WHERE day < ?', parisDay(new Date(Date.now() - 7 * 864e5)))
  for (const f of files) await removeFile(f)
}
addJob({ name: 'purge-demandes', everyMs: 3_600_000, run: purgeRequests })
