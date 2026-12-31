// Suspendre, supprimer et rétablir un compte. Rien n'est effacé pour de bon avant la fin de la corbeille.
import { syncList } from '../lib/brevo.ts'
import { config } from '../lib/config.ts'
import { hashPassword, newToken } from '../lib/crypto.ts'
import { all, get, insert, now, run, tx, update, type Row } from '../lib/db.ts'
import { emit, journal, myGroups } from '../lib/domain.ts'
import { removeFile } from '../lib/files.ts'
import { conflict, notFound } from '../lib/http.ts'
import { addJob } from '../lib/jobs.ts'
import { cutoff } from './groupes.ts'
import { revokeInvitations } from './invitations.ts'

const IDENTITY = ['email', 'username', 'display_name', 'password_hash', 'google_sub', 'avatar_file', 'birthday', 'email_verified_at', 'suspended_at'] as const
interface Kept { identity: Record<(typeof IDENTITY)[number], string | null>; memberships: string[]; groups: string[]; promoted: string[] }
export const identityOf = (r: Row) => (JSON.parse(r.data_json) as Kept).identity
const refreshGroups = (ids: string[]) => { for (const id of ids) emit(id, { topic: 'group', id }) }

export async function deleteAccount(id: string, by: 'user' | 'admin'): Promise<void> {
  const scrambled = await hashPassword(newToken())
  const touched = tx(() => {
    const user = get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', id)
    if (!user) throw notFound('compte.introuvable', 'Ce compte est introuvable ou déjà supprimé.')
    const t = now(), groups = myGroups(id)
    const kept: Kept = { identity: Object.fromEntries(IDENTITY.map((k) => [k, user[k] ?? null])) as Kept['identity'], memberships: [], groups: [], promoted: [] }
    for (const { group, member } of groups) {
      const others = all("SELECT * FROM memberships WHERE group_id = ? AND status = 'active' AND id <> ? ORDER BY joined_at", group.id, member.id)
      if (!others.length) kept.groups.push(group.id)
      else if (member.role === 'admin' && !others.some((o) => o.role === 'admin')) {
        if (by === 'user') throw conflict('groupe.dernier_admin', `Tu es le seul admin de « ${group.name} ». Nomme un autre admin avant de supprimer ton compte.`)
        // Suppression par la plateforme : le groupe ne reste pas sans admin, le plus ancien membre prend le relais.
        kept.promoted.push(others[0]!.id); update('memberships', { role: 'admin' }, 'id = ?', others[0]!.id)
        journal(group.id, others[0]!.id, 'Le plus ancien membre est devenu admin du groupe.')
      }
    }
    for (const g of kept.groups) update('groups', { deleted_at: t }, 'id = ?', g)
    for (const m of all('SELECT * FROM memberships WHERE user_id = ?', id)) {
      revokeInvitations(m.group_id, m.id)
      if (m.status === 'active') { kept.memberships.push(m.id); update('memberships', { status: 'left', ended_at: t }, 'id = ?', m.id); journal(m.group_id, m.id, by === 'user' ? 'Un membre a supprimé son compte.' : 'Le compte d’un membre a été supprimé.') }
    }
    for (const table of ['sessions', 'user_tokens', 'push_subscriptions']) run(`DELETE FROM ${table} WHERE user_id = ?`, id)
    insert('deleted_users', { user_id: id, data_json: JSON.stringify(kept), deleted_by: by, deleted_at: t })
    update('users', { email: `supprime-${id}@invalid`, username: `supprime-${id}`, display_name: 'Compte supprimé', password_hash: scrambled, google_sub: null, avatar_file: null, birthday: null, email_verified_at: null, suspended_at: null, deleted_at: t }, 'id = ?', id)
    return groups.map((g) => g.group.id as string)
  })
  refreshGroups(touched)
}

export function restoreAccount(id: string): string {
  const { name, touched } = tx(() => {
    const row = get('SELECT * FROM deleted_users WHERE user_id = ? AND deleted_at >= ?', id, cutoff())
    if (!row) throw notFound('compte.introuvable', 'Ce compte ne peut plus être rétabli.')
    const { identity, memberships, groups, promoted } = JSON.parse(row.data_json) as Kept
    if (get('SELECT 1 FROM users WHERE email = ? OR (google_sub IS NOT NULL AND google_sub = ?)', identity.email, identity.google_sub))
      throw conflict('compte.adresse_reprise', 'Cette personne a recréé un compte avec la même adresse. Supprime d’abord le nouveau compte, puis rétablis celui-ci.')
    let username = identity.username!
    for (let n = 2; get('SELECT 1 FROM users WHERE username = ?', username); n++) username = `${identity.username!.slice(0, 27)}${n}`
    update('users', { ...identity, username, deleted_at: null }, 'id = ?', id)
    for (const g of groups) update('groups', { deleted_at: null }, 'id = ? AND deleted_at = ?', g, row.deleted_at)
    const back = new Set<string>()
    for (const m of memberships) {
      if (!update('memberships', { status: 'active', ended_at: null }, "id = ? AND status = 'left'", m)) continue
      const group = get('SELECT group_id FROM memberships WHERE id = ?', m)!.group_id as string
      back.add(group); journal(group, m, `${identity.display_name} est de retour : son compte a été rétabli.`)
    }
    for (const p of promoted) {
      const m = get('SELECT * FROM memberships WHERE id = ?', p)
      if (m && back.has(m.group_id)) update('memberships', { role: 'member' }, 'id = ?', p)
    }
    run('DELETE FROM deleted_users WHERE user_id = ?', id)
    return { name: identity.display_name!, touched: [...back] }
  })
  refreshGroups(touched)
  return name
}

/** Suspendu : plus de connexion ni de notifications, mais tout reste en place. */
export function setSuspended(id: string, on: boolean): string {
  const user = get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', id)
  if (!user) throw notFound('compte.introuvable', 'Ce compte est introuvable ou supprimé.')
  tx(() => {
    update('users', { suspended_at: on ? (user.suspended_at ?? now()) : null }, 'id = ?', id)
    if (on) for (const table of ['sessions', 'user_tokens']) run(`DELETE FROM ${table} WHERE user_id = ?`, id)
  })
  return user.display_name
}

export async function purgeAccounts(): Promise<void> {
  const files = tx(() => all('SELECT * FROM deleted_users WHERE deleted_at < ?', cutoff()).map((row) => {
    for (const table of ['personal_events', 'calendar_sources', 'calendar_feeds', 'notification_prefs', 'notifications', 'active_days', 'conversation_archives']) run(`DELETE FROM ${table} WHERE user_id = ?`, row.user_id)
    run('DELETE FROM deleted_users WHERE user_id = ?', row.user_id)
    return identityOf(row).avatar_file
  }))
  for (const f of files) await removeFile(f)
}
addJob({ name: 'purge-comptes', everyMs: 3_600_000, run: purgeAccounts })

/** Inscrits à qui on peut écrire : adresse confirmée, compte ni suspendu ni supprimé. */
export const contactEmails = (): string[] =>
  all('SELECT email FROM users WHERE email_verified_at IS NOT NULL AND deleted_at IS NULL AND suspended_at IS NULL').map((u) => u.email as string)
/** Sans ATTROUPE_BREVO_LISTE, rien ne part. Une base vide ne vide pas la liste. */
export async function syncContacts(): Promise<void> {
  const emails = contactEmails()
  if (!config.brevoKey || !config.brevoList || !emails.length) return
  const r = await syncList(config.brevoKey, config.brevoList, emails)
  if (r.added || r.removed) console.log(`[liste Brevo] ${r.added} ajout(s), ${r.removed} retrait(s), ${r.total} contact(s)`)
}
addJob({ name: 'liste-brevo', everyMs: 3_600_000, run: syncContacts })
