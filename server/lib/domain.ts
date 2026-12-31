import type { Response } from 'express'
import type { GroupSummary, LiveSignal, MemberRef, NotificationKind } from '../../shared/api.ts'
import { mediaUrl } from './crypto.ts'
import { all, get, insert, now, run, uid, type Row } from './db.ts'
import { deliver } from './deliver.ts'
import { recordPresence } from './mesures.ts'

// ---------- Projections communes
/** L'adresse change avec le fichier : sinon le navigateur garde l'ancienne photo jusqu'à 12 h. */
const fresh = (url: string, file: string) => `${url}&v=${file.slice(0, 8)}`
export const avatarUrl = (u: Row) => (u.avatar_file ? fresh(mediaUrl('avatar', u.id, 'thumb'), u.avatar_file) : null)
const REF = `SELECT m.id, m.user_id, m.status, u.display_name, u.avatar_file FROM memberships m JOIN users u ON u.id = m.user_id`
const toRef = (r: Row): MemberRef => ({ id: r.id, userId: r.user_id, displayName: r.display_name, avatarUrl: avatarUrl({ id: r.user_id, avatar_file: r.avatar_file }), former: r.status !== 'active' })
/** Référence d'un membre ; la portée du groupe est obligatoire. */
export function memberRef(groupId: string, membershipId: string): MemberRef {
  const r = get(`${REF} WHERE m.group_id = ? AND m.id = ?`, groupId, membershipId)
  if (!r) throw new Error('membre hors du groupe')
  return toRef(r)
}
/** Tous les membres du groupe, anciens compris, indexés par identifiant d'appartenance. */
export const memberRefs = (groupId: string) => new Map(all(`${REF} WHERE m.group_id = ?`, groupId).map((r) => [r.id as string, toRef(r)]))
export const activeMembers = (groupId: string) => all("SELECT * FROM memberships WHERE group_id = ? AND status = 'active'", groupId)
export function groupSummary(g: Row, m: Row): GroupSummary {
  return {
    id: g.id, name: g.name, emoji: g.emoji, color: g.color, coverUrl: g.cover_file ? fresh(mediaUrl('cover', g.id), g.cover_file) : null,
    currency: g.currency, timeZone: g.time_zone, myRole: m.role, myMembershipId: m.id,
    memberCount: get("SELECT count(*) n FROM memberships WHERE group_id = ? AND status = 'active'", g.id)!.n,
  }
}
/** Mes groupes actifs : [groupe, mon appartenance]. */
export function myGroups(userId: string): { group: Row; member: Row }[] {
  return all("SELECT * FROM memberships WHERE user_id = ? AND status = 'active' ORDER BY joined_at", userId)
    .map((member) => ({ member, group: get('SELECT * FROM groups WHERE id = ? AND deleted_at IS NULL', member.group_id)! }))
    .filter((x) => x.group)
}
/** Auteur, co-organisateur ou admin du groupe. */
export const canEditEvent = (event: Row, member: Row) =>
  member.role === 'admin' || event.created_by === member.id ||
  !!get('SELECT 1 FROM event_organizers WHERE event_id = ? AND membership_id = ?', event.id, member.id)

// ---------- Temps réel
interface Client { res: Response; userId: string; sessionId: string }
const channels = new Map<string, Set<Client>>()
const stillAllowed = (groupId: string, c: Client) =>
  !!get("SELECT 1 FROM memberships m JOIN sessions s ON s.user_id = m.user_id JOIN groups g ON g.id = m.group_id WHERE m.group_id = ? AND m.user_id = ? AND m.status = 'active' AND s.id = ? AND g.deleted_at IS NULL", groupId, c.userId, c.sessionId)
const sessionAlive = (c: Client) => !!get('SELECT 1 FROM sessions WHERE id = ? AND user_id = ?', c.sessionId, c.userId)
export function subscribe(groupId: string, c: Client): void {
  c.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' })
  c.res.write(': ok\n\n')
  const set = channels.get(groupId) ?? new Set<Client>(); channels.set(groupId, set); set.add(c)
  if (groupId === userChannel(c.userId)) recordPresence(online().users)
  const beat = setInterval(() => ((groupId === userChannel(c.userId) ? sessionAlive(c) : stillAllowed(groupId, c)) ? c.res.write(': battement\n\n') : c.res.end()), 25_000)
  c.res.on('close', () => { clearInterval(beat); set.delete(c); if (!set.size) channels.delete(groupId) })
}
/** Flux unique du compte, tous groupes confondus : HTTP/1.1 ne laisse que six connexions par site au navigateur. */
export const userChannel = (userId: string) => `compte:${userId}`
/** Personnes qui ont l'application ouverte en ce moment, et sur combien d'écrans. */
export function online(): { users: number; screens: number } {
  let users = 0, screens = 0
  for (const [k, set] of channels) if (k.startsWith('compte:') && set.size) { users++; screens += set.size }
  return { users, screens }
}
/** Prévient les écrans ouverts du groupe. À appeler APRÈS la transaction. */
export function emit(groupId: string, signal: LiveSignal): void {
  for (const m of activeMembers(groupId)) for (const c of channels.get(userChannel(m.user_id)) ?? []) sessionAlive(c) ? c.res.write(`data: ${JSON.stringify({ ...signal, groupId })}\n\n`) : c.res.end()
  for (const c of channels.get(groupId) ?? []) stillAllowed(groupId, c) ? c.res.write(`data: ${JSON.stringify(signal)}\n\n`) : c.res.end()
}

// ---------- Notifications et journal
export interface NotifyInput {
  users: string[]            // comptes destinataires ; l'acteur est retiré d'office
  kind: NotificationKind; groupId: string | null; title: string; body: string
  link: string; actorId: string | null
  subject?: string           // ex. "event:<id>" : permet markSubjectRead et le regroupement
  /** Prend la place de la précédente non lue du même sujet ('actor' : seulement si elle vient de la même personne). Un seul e-mail pour la série. */
  replaces?: 'subject' | 'actor'
}
/** Enregistre et distribue (push, e-mail) selon les préférences, héritées champ par champ. */
export function notify(n: NotifyInput): void {
  for (const userId of new Set(n.users)) {
    if (userId === n.actorId) continue
    const pref = (g: string) => get('SELECT * FROM notification_prefs WHERE user_id = ? AND group_id = ?', userId, g)
    const global = pref('*'); const own = n.groupId ? pref(n.groupId) : undefined
    const muted: string[] = JSON.parse(own?.muted_kinds ?? global?.muted_kinds ?? '[]')
    if (muted.includes(n.kind)) continue
    const emailMode: string = own?.email_mode ?? global?.email_mode ?? 'instant'
    const id = uid()
    const replaced = n.replaces && n.subject
      ? run(`DELETE FROM notifications WHERE user_id = ? AND kind = ? AND subject = ? AND read_at IS NULL ${n.replaces === 'actor' ? 'AND actor_id = ?' : ''}`, userId, n.kind, n.subject, ...(n.replaces === 'actor' ? [n.actorId] : []))
      : 0
    const tag = n.replaces ? `${n.kind}:${n.subject}${n.replaces === 'actor' ? `:${n.actorId}` : ''}` : id
    // Le nom du groupe n'apprend rien à qui n'en a qu'un, sauf s'il n'y a rien d'autre à dire.
    const groups = n.groupId ? all("SELECT g.id, g.name FROM memberships m JOIN groups g ON g.id = m.group_id AND g.deleted_at IS NULL WHERE m.user_id = ? AND m.status = 'active'", userId) : []
    const groupName: string | undefined = n.body && groups.length < 2 ? undefined : groups.find((g) => g.id === n.groupId)?.name
    const body = n.body && groupName ? `${n.body} (${groupName})` : n.body || groupName || ''
    insert('notifications', { id, user_id: userId, group_id: n.groupId, kind: n.kind, title: n.title, body, link: n.link, actor_id: n.actorId, subject: n.subject ?? null, emailed: emailMode === 'daily' ? 0 : 1, created_at: now() })
    deliver({ id, userId, title: n.title, body, link: n.link, tag, email: emailMode === 'instant' && !replaced })
  }
}
export const groupUserIds = (groupId: string) => activeMembers(groupId).map((m) => m.user_id as string)
export const userIdOf = (groupId: string, membershipId: string) => get('SELECT user_id FROM memberships WHERE group_id = ? AND id = ?', groupId, membershipId)!.user_id as string
/** Consulter une ressource éteint ses notifications. */
export function markSubjectRead(userId: string, subject: string): void {
  run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND subject = ? AND read_at IS NULL', now(), userId, subject)
}
export const journal = (groupId: string, actorMembershipId: string | null, text: string) =>
  insert('journal', { id: uid(), group_id: groupId, actor_id: actorMembershipId, text, created_at: now() })
