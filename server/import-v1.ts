// Reprend la base de l'Attroupe d'origine dans une base neuve, puis compare les deux.
//   V1_CLE=<ATTROUPE_ENCRYPTION_KEY d'origine> node server/import-v1.ts /chemin/copie.sqlite [--essai]
// --essai : ne reprend ni les appareils ni la clé des notifications, pour qu'un essai ne prévienne personne.
// Tout ou rien : la moindre donnée non prévue arrête l'import. Aucun contenu n'est affiché.
import { createDecipheriv } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { config } from './lib/config.ts'
import { encrypt, hash } from './lib/crypto.ts'
import { db, get, insert, tx, type Row } from './lib/db.ts'
import { filePath, saveImage } from './lib/files.ts'
import { midnight } from './routes/dates.ts'

const [path, flag] = process.argv.slice(2)
const trial = flag === '--essai'
if (!path || !existsSync(path) || (flag && !trial)) throw new Error('Usage : node server/import-v1.ts copie.sqlite [--essai]')
const master = Buffer.from(process.env.V1_CLE ?? '', 'base64')
if (master.length !== 32) throw new Error('V1_CLE doit être la clé ATTROUPE_ENCRYPTION_KEY d’origine.')
if (get('SELECT 1 FROM users')) throw new Error('La base de destination contient déjà des comptes. Pars d’un volume vide.')

const v1 = new DatabaseSync(path, { readOnly: true })
const rows = (sql: string) => v1.prepare(sql).all() as Row[]
const from = (table: string) => rows(`SELECT * FROM ${table}`)
const one = (sql: string) => (v1.prepare(sql).get() as Row).n as number

// ---------- Ce que la nouvelle version ne sait pas représenter : on s'arrête plutôt que de perdre en silence.
const blockers: [string, string][] = [
  ['événements récurrents', 'SELECT count(*) n FROM events WHERE recurrence_rule IS NOT NULL OR recurrence_parent_id IS NOT NULL'],
  ['événements supprimés ou en brouillon', "SELECT count(*) n FROM events WHERE deleted_at IS NOT NULL OR status = 'draft'"],
  ['créneaux personnels récurrents', 'SELECT count(*) n FROM personal_events WHERE recurrence_rule IS NOT NULL AND deleted_at IS NULL'],
  ['tickets de dépense', 'SELECT count(*) n FROM expenses WHERE receipt_path IS NOT NULL'],
  ['clôtures de comptes', 'SELECT count(*) n FROM expense_closures'],
  ['remboursements en devise étrangère', 'SELECT count(*) n FROM settlements WHERE currency_code <> target_currency_code'],
  ['fils verrouillés', 'SELECT count(*) n FROM threads WHERE is_locked = 1'],
  ['groupes archivés', 'SELECT count(*) n FROM groups WHERE archived_at IS NOT NULL'],
  ['avatars sur disque', 'SELECT count(*) n FROM users WHERE avatar_path IS NOT NULL AND avatar_data IS NULL'],
]
const found = blockers.map(([what, sql]) => [what, one(sql)] as const).filter(([, n]) => n)
if (found.length) throw new Error(`Données non prévues, rien n'a été importé : ${found.map(([w, n]) => `${w} (${n})`).join(', ')}`)

// ---------- Conversions
const iso = (s: string | null) => (s ? new Date(s).toISOString() : null)
const when = (s: string | null, allDay: number, tz: string) => (s ? (allDay ? midnight(s, tz) : iso(s)) : null)
function open(cipher: Uint8Array, nonce: Uint8Array): string {
  const d = createDecipheriv('aes-256-gcm', master, nonce)
  d.setAuthTag(cipher.subarray(-16))
  return Buffer.concat([d.update(cipher.subarray(0, -16)), d.final()]).toString('utf8')
}
function password(stored: string | null): string {
  if (!stored) return '' // compte Google
  const m = /^scrypt\$32768\$8\$1\$([\w-]+)\$([\w-]+)$/.exec(stored)
  if (!m) throw new Error('Format de mot de passe inconnu.')
  return m.slice(1).map((x) => Buffer.from(x, 'base64url').toString('base64')).join(':')
}
const KINDS: Record<string, string> = {
  invitation_received: 'invitation_received', event_created: 'event_created', event_updated: 'event_updated', event_cancelled: 'event_cancelled',
  rsvp_going: 'attendance_changed', rsvp_declined_maybe: 'attendance_changed', poll_opened: 'poll_created', item_claimed: 'list_changed', item_unclaimed: 'list_changed', item_added: 'list_changed',
  task_assigned: 'task_assigned', message_posted: 'message_posted', direct_message_posted: 'direct_message_posted', message_reaction: 'reaction_added', direct_message_reaction: 'reaction_added',
  expense_added: 'expense_created', settlement_created: 'settlement_created', photos_added: 'photos_added',
}
const COLORS = ['pastis', 'menthe', 'curacao', 'peche', 'grenadine', 'cassis']

// ---------- Images et pièces jointes : écrites avant la transaction, qui reste synchrone
const written: string[] = []
async function image(data: Uint8Array, max: number, square = false): Promise<string> {
  const source = filePath(`import-${written.length}`)
  await writeFile(source, data)
  try { const { file } = await saveImage(source, max, square); written.push(file); return file } finally { await unlink(source) }
}
const avatars = new Map<string, string>(), covers = new Map<string, string>(), files: Row[] = []
for (const u of rows('SELECT id, avatar_data FROM users WHERE avatar_data IS NOT NULL')) avatars.set(u.id, await image(u.avatar_data, 512, true))
for (const g of rows('SELECT id, cover_data FROM groups WHERE cover_data IS NOT NULL')) covers.set(g.id, await image(g.cover_data, 1600))
for (const f of [...from('message_attachments'), ...from('direct_message_attachments')]) {
  const picture = /^image\/(jpeg|png|webp|gif)$/.test(f.mime)
  const file = picture ? await image(f.data, 1600) : `piece-${f.id}`
  if (!picture) { await writeFile(filePath(file), f.data); written.push(file) }
  files.push({ id: f.id, message_id: f.message_id, name: f.filename, mime: picture ? 'image/webp' : f.mime, size: f.size_bytes, file })
}

// ---------- Tables
const put = (table: string, list: Row[], map: (r: Row, i: number) => Record<string, SQLInputValue>) => list.forEach((r, i) => insert(table, map(r, i)))
const userOf = new Map(from('memberships').map((m) => [m.id as string, m.user_id as string]))
const groups = new Map(from('groups').map((g) => [g.id as string, g]))
const immich = new Map(from('group_immich_configs').map((c) => [c.group_id as string, c]))
const stamps = (r: Row) => ({ created_at: iso(r.created_at), updated_at: iso(r.updated_at) })

function convert(): void {
  db.exec('PRAGMA defer_foreign_keys = ON')
  put('users', from('users'), (u) => ({
    id: u.id, email: u.email, username: u.username, password_hash: password(u.password_hash), google_sub: u.google_sub, display_name: u.display_name,
    avatar_file: avatars.get(u.id) ?? null, birthday: u.birthday, time_zone: u.time_zone, email_verified_at: iso(u.email_verified_at),
    agenda_visibility: u.personal_agenda_visibility, cross_links_visible: u.cross_group_links_visible, created_at: iso(u.created_at), deleted_at: iso(u.anonymized_at ?? u.disabled_at),
  }))
  put('groups', rows('SELECT * FROM groups ORDER BY deleted_at IS NOT NULL, created_at'), (g, i) => {
    const c = immich.get(g.id)
    return {
      id: g.id, name: g.name, emoji: g.icon, color: COLORS[i % COLORS.length]!, cover_file: covers.get(g.id) ?? null, currency: g.default_currency_code, time_zone: g.time_zone,
      immich_url: c ? c.base_url.replace(/\/+$/, '').replace(/\/api$/, '') : null, immich_key_enc: c ? encrypt(open(c.api_key_cipher, c.api_key_nonce)) : null, immich_status: c ? 'ok' : null,
      created_at: iso(g.created_at), deleted_at: iso(g.deleted_at),
    }
  })
  put('memberships', from('memberships'), (m) => ({ id: m.id, group_id: m.group_id, user_id: m.user_id, role: m.role, status: m.status, joined_at: iso(m.joined_at), ended_at: iso(m.ended_at) }))
  const names = new Map(from('users').map((u) => [u.id as string, u.username as string]))
  put('invitations', from('invitations'), (i) => ({
    id: i.id, group_id: i.group_id, kind: i.kind === 'email' ? 'email' : 'username', target_email: i.email?.toLowerCase() ?? null, target_user_id: i.target_user_id,
    target_label: i.email ?? names.get(i.target_user_id) ?? null, token_hash: i.token_hash, role: i.role, message: i.message, status: i.status,
    created_by: i.invited_by_membership_id, created_at: iso(i.created_at), expires_at: iso(i.expires_at),
  }))
  put('events', from('events'), (e) => ({
    id: e.id, group_id: e.group_id, title: e.title, description: e.description, location_name: e.location_name, location_address: e.location_address, arrival_note: e.arrival_note,
    host_id: e.host_membership_id, all_day: e.all_day, starts_at: when(e.starts_at, e.all_day, e.time_zone), ends_at: when(e.ends_at, e.all_day, e.time_zone), time_zone: e.time_zone,
    currency: e.currency_code, capacity: e.capacity, status: e.status, poll_id: e.source_date_poll_id, created_by: e.created_by_membership_id, ...stamps(e),
  }))
  put('event_organizers', from('event_organizers'), (o) => ({ event_id: o.event_id, group_id: o.group_id, membership_id: o.membership_id }))
  put('attendances', from('event_attendances'), (a) => ({ event_id: a.event_id, group_id: a.group_id, membership_id: a.membership_id, status: a.status, guests: a.guests_count, comment: a.comment, responded_at: iso(a.responded_at), updated_at: iso(a.updated_at) }))

  put('calendar_sources', from('calendar_sources'), (s) => {
    const url = new URL(open(s.url_cipher, s.url_nonce).replace(/^webcal:/i, 'https:')).href
    return { id: s.id, user_id: s.user_id, label: s.label, url_enc: encrypt(url), url_hash: hash(url), host: s.url_host, status: s.disabled_at ? 'disabled' : 'ok', last_sync_at: iso(s.last_success_at), created_at: iso(s.created_at) }
  })
  put('personal_events', rows('SELECT p.*, u.time_zone user_tz FROM personal_events p JOIN users u ON u.id = p.user_id WHERE p.recurrence_rule IS NULL'), (p) => {
    const d = p.details_cipher ? JSON.parse(open(p.details_cipher, p.details_nonce)) : null
    return {
      id: p.id, user_id: p.user_id, title: p.title, description: p.description, location_name: p.location_name, all_day: p.all_day,
      starts_at: when(p.starts_at, p.all_day, p.user_tz), ends_at: when(p.ends_at, p.all_day, p.user_tz), source_id: p.calendar_source_id,
      details_enc: d ? encrypt(JSON.stringify({ title: d.titre, description: d.description, locationName: d.lieu })) : null, ...stamps(p), deleted_at: iso(p.deleted_at),
    }
  })
  put('calendar_feeds', from('calendar_feed_tokens'), (f) => ({
    id: f.id, user_id: f.user_id, token_hash: f.token_hash, label: f.label ?? groups.get(f.group_id)?.name ?? 'Tous mes groupes', group_id: f.group_id, include_personal: f.include_personal,
    created_at: iso(f.created_at), last_used_at: iso(f.last_used_at), revoked_at: iso(f.revoked_at),
  }))

  put('polls', from('date_polls'), (p) => ({ id: p.id, group_id: p.group_id, kind: p.kind, title: p.title, description: p.description, status: p.status, closes_at: iso(p.closes_at), allow_member_options: p.allow_member_options, event_id: p.resulting_event_id, created_by: p.created_by_membership_id, ...stamps(p), deleted_at: iso(p.deleted_at) }))
  put('poll_options', from('date_poll_options'), (o) => { const tz = groups.get(o.group_id)!.time_zone; return { id: o.id, poll_id: o.date_poll_id, group_id: o.group_id, label: o.label, starts_at: when(o.starts_at, o.all_day, tz), ends_at: when(o.ends_at, o.all_day, tz), all_day: o.all_day, position: o.position } })
  put('poll_votes', from('date_poll_votes'), (v) => ({ option_id: v.date_poll_option_id, group_id: v.group_id, membership_id: v.membership_id, value: v.value }))

  put('lists', from('shopping_lists'), (l) => ({ id: l.id, group_id: l.group_id, event_id: l.event_id, title: l.title, kind: l.kind, created_by: l.created_by_membership_id, ...stamps(l), deleted_at: iso(l.deleted_at) }))
  put('list_items', from('shopping_items'), (i) => ({ id: i.id, list_id: i.shopping_list_id, group_id: i.group_id, label: i.label, quantity: i.quantity, taken_by: i.claimed_by_membership_id, taken_at: iso(i.claimed_at), done: i.is_done, done_at: iso(i.done_at), position: i.position, created_by: i.created_by_membership_id, ...stamps(i), deleted_at: iso(i.deleted_at) }))
  put('tasks', rows('SELECT * FROM event_tasks ORDER BY position'), (t) => ({ id: t.id, group_id: t.group_id, event_id: t.event_id, title: t.title, details: t.details, assignee_id: t.assignee_membership_id, due_at: iso(t.due_at), status: t.status, done_at: iso(t.done_at), created_by: t.created_by_membership_id, ...stamps(t), deleted_at: iso(t.deleted_at) }))

  put('threads', from('threads'), (t) => ({ id: t.id, group_id: t.group_id, event_id: t.event_id, title: t.title, last_message_at: iso(t.last_message_at), created_by: t.created_by_membership_id, created_at: iso(t.created_at), deleted_at: iso(t.deleted_at) }))
  put('direct_conversations', from('direct_conversations'), (d) => ({ id: d.id, user_a: d.user_a_id, user_b: d.user_b_id, created_at: iso(d.created_at), last_message_at: iso(d.last_message_at) }))
  const message = (m: Row) => ({ id: m.id, body: m.body, reply_to: m.reply_to_message_id, created_at: iso(m.created_at), edited_at: iso(m.edited_at), deleted_at: iso(m.deleted_at) })
  put('messages', rows('SELECT * FROM messages ORDER BY created_at, id'), (m) => ({ ...message(m), thread_id: m.thread_id, group_id: m.group_id, author_id: userOf.get(m.author_membership_id)! }))
  put('messages', rows('SELECT * FROM direct_messages ORDER BY created_at, id'), (m) => ({ ...message(m), direct_id: m.conversation_id, author_id: m.author_user_id }))
  put('message_reactions', from('message_reactions'), (r) => ({ message_id: r.message_id, user_id: userOf.get(r.membership_id)!, emoji: r.emoji }))
  put('message_reactions', from('direct_message_reactions'), (r) => ({ message_id: r.message_id, user_id: r.user_id, emoji: r.emoji }))
  put('message_files', files, (f) => f)
  put('reads', from('conversation_reads'), (r) => ({ user_id: r.user_id, target_type: r.target_type, target_id: r.target_id, last_read_at: iso(r.last_read_at) }))

  put('expenses', from('expenses'), (x) => ({ id: x.id, group_id: x.group_id, event_id: x.event_id, label: x.label, spent_on: x.spent_on, payer_id: x.payer_membership_id, amount_minor: x.amount_minor, currency: x.currency_code, target_currency: x.target_currency_code, rate_ppm: x.rate_ppm, amount_target_minor: x.amount_target_minor, split_mode: x.split_mode, note: x.note, created_by: x.created_by_membership_id, ...stamps(x), deleted_at: iso(x.deleted_at) }))
  put('expense_shares', from('expense_shares'), (s) => ({ expense_id: s.expense_id, group_id: s.group_id, membership_id: s.membership_id, weight: s.weight, share_minor: s.share_minor, share_target_minor: s.share_target_minor }))
  put('settlements', from('settlements'), (s) => ({ id: s.id, group_id: s.group_id, event_id: s.event_id, from_id: s.from_membership_id, to_id: s.to_membership_id, amount_minor: s.amount_minor, currency: s.currency_code, settled_on: s.settled_on, note: s.method_note, recorded_by: s.recorded_by_membership_id, confirmed_at: s.confirmed_by_membership_id ? iso(s.updated_at) : null, created_at: iso(s.created_at), deleted_at: iso(s.deleted_at) }))

  put('albums', from('albums'), (a) => ({ id: a.id, group_id: a.group_id, event_id: a.event_id, title: a.title, immich_album_id: a.immich_album_id, created_by: a.created_by_membership_id, created_at: iso(a.created_at), deleted_at: iso(a.deleted_at) }))
  put('photos', rows('SELECT x.*, a.created_by_membership_id owner FROM album_assets x JOIN albums a ON a.id = x.album_id'), (p) => ({
    id: hash(`${p.album_id}:${p.immich_asset_id}`).slice(0, 32), album_id: p.album_id, group_id: p.group_id, kind: p.kind === 'video' ? 'video' : 'photo', storage: 'immich', ref: p.immich_asset_id,
    mime: p.kind === 'video' ? 'video/mp4' : 'image/jpeg', width: p.width, height: p.height, taken_at: iso(p.taken_at), added_by: p.uploaded_by_membership_id ?? p.owner, created_at: iso(p.created_at), deleted_at: iso(p.removed_at),
  }))
  put('notification_prefs', from('notification_preferences'), (p) => ({
    user_id: p.user_id, group_id: p.group_id, email_mode: p.channel_email === null || p.digest === null ? null : p.channel_email === 0 ? 'off' : p.digest,
    muted_kinds: p.muted_kinds === null ? null : JSON.stringify([...new Set((JSON.parse(p.muted_kinds) as string[]).map((k) => KINDS[k]).filter(Boolean))]),
  }))
  put('journal', from('group_audit_logs'), (j) => ({ id: j.id, group_id: j.group_id, actor_id: j.actor_membership_id, text: j.summary, created_at: iso(j.created_at) }))
  if (!trial) put('push_subscriptions', from('push_subscriptions'), (s) => ({ id: s.id, user_id: s.user_id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, created_at: iso(s.created_at) }))
}

// ---------- Contrôle : mêmes nombres de lignes, mêmes empreintes de contenu, mêmes soldes
const digest = (list: Row[]) => hash(JSON.stringify(list.map((r) => Object.values(r)).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))))
const BALANCE = (paid: string, target: string, from_: string, to: string) => `SELECT m.id,
  (SELECT coalesce(sum(x.${target}), 0) FROM expenses x WHERE x.${paid} = m.id AND x.deleted_at IS NULL)
  - (SELECT coalesce(sum(s.share_target_minor), 0) FROM expense_shares s JOIN expenses x ON x.id = s.expense_id WHERE s.membership_id = m.id AND x.deleted_at IS NULL)
  + (SELECT coalesce(sum(r.amount_minor), 0) FROM settlements r WHERE r.${from_} = m.id AND r.deleted_at IS NULL)
  - (SELECT coalesce(sum(r.amount_minor), 0) FROM settlements r WHERE r.${to} = m.id AND r.deleted_at IS NULL) n FROM memberships m`
const checks: [string, string, string][] = [
  ['comptes', 'SELECT id, email, username, display_name, google_sub, password_hash IS NULL g, avatar_data IS NOT NULL a FROM users', "SELECT id, email, username, display_name, google_sub, password_hash = '' g, avatar_file IS NOT NULL a FROM users"],
  ['groupes', 'SELECT id, name, icon, deleted_at IS NULL d, cover_data IS NOT NULL c FROM groups', 'SELECT id, name, emoji, deleted_at IS NULL d, cover_file IS NOT NULL c FROM groups'],
  ['membres', 'SELECT id, group_id, user_id, role, status FROM memberships', 'SELECT id, group_id, user_id, role, status FROM memberships'],
  ['événements', 'SELECT id, title, description, location_name, location_address, arrival_note, status, capacity FROM events', 'SELECT id, title, description, location_name, location_address, arrival_note, status, capacity FROM events'],
  ['dates', "SELECT id, CASE all_day WHEN 0 THEN unixepoch(starts_at) END s, CASE all_day WHEN 0 THEN unixepoch(ends_at) END e FROM events", "SELECT id, CASE all_day WHEN 0 THEN unixepoch(starts_at) END s, CASE all_day WHEN 0 THEN unixepoch(ends_at) END e FROM events"],
  ['présences', 'SELECT event_id, membership_id, status, guests_count, comment FROM event_attendances', 'SELECT event_id, membership_id, status, guests, comment FROM attendances'],
  ['agenda perso', 'SELECT id, user_id, title, description, all_day, calendar_source_id FROM personal_events', 'SELECT id, user_id, title, description, all_day, source_id FROM personal_events'],
  ['liens iCal', 'SELECT user_id, group_id, token_hash, revoked_at IS NULL r FROM calendar_feed_tokens', 'SELECT user_id, group_id, token_hash, revoked_at IS NULL r FROM calendar_feeds'],
  ['sondages', 'SELECT p.title, p.status, o.id, o.label FROM date_polls p JOIN date_poll_options o ON o.date_poll_id = p.id', 'SELECT p.title, p.status, o.id, o.label FROM polls p JOIN poll_options o ON o.poll_id = p.id'],
  ['votes', 'SELECT date_poll_option_id, membership_id, value FROM date_poll_votes', 'SELECT option_id, membership_id, value FROM poll_votes'],
  ['articles', 'SELECT id, label, quantity, claimed_by_membership_id, is_done, deleted_at IS NULL d FROM shopping_items', 'SELECT id, label, quantity, taken_by, done, deleted_at IS NULL d FROM list_items'],
  ['tâches', 'SELECT id, title, details, assignee_membership_id, status, deleted_at IS NULL d FROM event_tasks', 'SELECT id, title, details, assignee_id, status, deleted_at IS NULL d FROM tasks'],
  ['messages', 'SELECT x.id, x.body, x.thread_id, x.reply_to_message_id, m.user_id, unixepoch(x.created_at) t, x.deleted_at IS NULL d FROM messages x JOIN memberships m ON m.id = x.author_membership_id', 'SELECT id, body, thread_id, reply_to, author_id, unixepoch(created_at) t, deleted_at IS NULL d FROM messages WHERE thread_id IS NOT NULL'],
  ['messages privés', 'SELECT id, body, conversation_id, author_user_id FROM direct_messages', 'SELECT id, body, direct_id, author_id FROM messages WHERE direct_id IS NOT NULL'],
  ['réactions', 'SELECT r.message_id, m.user_id, r.emoji FROM message_reactions r JOIN memberships m ON m.id = r.membership_id UNION ALL SELECT message_id, user_id, emoji FROM direct_message_reactions', 'SELECT message_id, user_id, emoji FROM message_reactions'],
  ['dépenses', 'SELECT id, label, amount_minor, payer_membership_id, spent_on, deleted_at IS NULL d FROM expenses', 'SELECT id, label, amount_minor, payer_id, spent_on, deleted_at IS NULL d FROM expenses'],
  ['remboursements', 'SELECT id, from_membership_id, to_membership_id, amount_minor, confirmed_by_membership_id IS NULL c FROM settlements', 'SELECT id, from_id, to_id, amount_minor, confirmed_at IS NULL c FROM settlements'],
  ['soldes', BALANCE('payer_membership_id', 'amount_target_minor', 'from_membership_id', 'to_membership_id'), BALANCE('payer_id', 'amount_target_minor', 'from_id', 'to_id')],
  ['albums', 'SELECT id, title, immich_album_id, deleted_at IS NULL d FROM albums', 'SELECT id, title, immich_album_id, deleted_at IS NULL d FROM albums'],
  ['photos', 'SELECT album_id, immich_asset_id, removed_at IS NULL d FROM album_assets', 'SELECT album_id, ref, deleted_at IS NULL d FROM photos'],
]
try {
  tx(() => {
    convert()
    let wrong = 0
    for (const [what, a, b] of checks) {
      const before = rows(a), after = db.prepare(b).all() as Row[]
      const same = before.length === after.length && digest(before) === digest(after)
      if (!same) wrong++
      console.log(`${same ? 'OK   ' : 'ÉCART'} ${what} : ${before.length} → ${after.length}`)
    }
    const orphans = db.prepare('PRAGMA foreign_key_check').all().length
    if (wrong || orphans) throw new Error(`Import annulé : ${wrong} écart(s), ${orphans} lien(s) cassé(s).`)
  })
} catch (e) {
  await Promise.all(written.map((f) => unlink(filePath(f)).catch(() => {})))
  throw e
}
if (!trial) {
  const c = v1.prepare('SELECT * FROM push_config').get() as Row | undefined
  if (c) writeFileSync(join(config.dataDir, 'vapid.json'), JSON.stringify({ publicKey: c.public_key, privateKey: open(c.private_key_cipher, c.private_key_nonce) }), { mode: 0o600 })
}
console.log(`Import terminé${trial ? ' (essai : aucun appareil repris pour les notifications)' : ''}. Non repris : historique des notifications, sessions, anciens QR.`)
db.close()
