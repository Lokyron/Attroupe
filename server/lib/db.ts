import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { config } from './config.ts'

export const db = new DatabaseSync(process.env.ATTROUPE_DB ?? join(config.dataDir, 'attroupe.sqlite'))
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))

// Colonnes ajoutées après la première version : CREATE TABLE IF NOT EXISTS ne les pose pas sur une base existante.
for (const [table, column] of [['users', 'google_sub'], ['users', 'suspended_at'], ['personal_events', 'details_enc'],
  ['admins', 'totp_enc'], ['admins', 'totp_pending_enc'], ['admins', 'totp_step'], ['admins', 'recovery_json'], ['admins', 'invite_hash'], ['admins', 'invite_until']] as const)
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`)
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_users_google ON users(google_sub) WHERE google_sub IS NOT NULL')

// Première version des demandes (tables tickets et ticket_replies) : reprise une seule fois, puis retirée.
if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'tickets'").get()) {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`
      INSERT INTO requests (id, user_id, kind, step, title, body, created_at, updated_at) SELECT id, user_id,
        CASE WHEN kind = 'bug' THEN 'bug' WHEN status IN ('doing','done') THEN 'evolution' ELSE 'suggestion' END,
        CASE WHEN kind = 'bug' THEN CASE status WHEN 'new' THEN 'reported' WHEN 'doing' THEN 'fixing' WHEN 'done' THEN 'fixed' ELSE 'notbug' END
          ELSE CASE status WHEN 'new' THEN 'unread' WHEN 'doing' THEN 'dev' WHEN 'done' THEN 'live' ELSE 'refused' END END,
        title, body, created_at, updated_at FROM tickets ORDER BY created_at, rowid;
      INSERT INTO request_posts (id, request_id, author, from_admin, body, created_at) SELECT r.id, r.ticket_id, CASE WHEN r.from_admin THEN NULL ELSE u.display_name END, r.from_admin, r.body, r.created_at FROM ticket_replies r JOIN tickets t ON t.id = r.ticket_id JOIN users u ON u.id = t.user_id ORDER BY r.created_at, r.rowid;
      INSERT INTO request_posts (id, request_id, from_admin, private, body, created_at) SELECT 'note-' || id, id, 1, 1, admin_note, updated_at FROM tickets WHERE admin_note IS NOT NULL;
      INSERT INTO request_log (id, request_id, who, text, created_at) SELECT 'ouverture-' || t.id, t.id, u.display_name, 'Demande ouverte', t.created_at FROM tickets t JOIN users u ON u.id = t.user_id;
      DROP TABLE ticket_replies; DROP TABLE tickets; COMMIT`)
  } catch (e) { db.exec('ROLLBACK'); throw e }
}

export type Row = Record<string, any>
type Params = SQLInputValue[]
const cache = new Map<string, ReturnType<typeof db.prepare>>()
const prep = (sql: string) => {
  let s = cache.get(sql)
  if (!s) cache.set(sql, (s = db.prepare(sql)))
  return s
}
export const all = <T = Row>(sql: string, ...p: Params) => prep(sql).all(...p) as T[]
export const get = <T = Row>(sql: string, ...p: Params) => prep(sql).get(...p) as T | undefined
export const run = (sql: string, ...p: Params) => Number(prep(sql).run(...p).changes)

/** Insère un objet ; les noms de colonnes viennent toujours du code, jamais d'une requête. */
export function insert(table: string, row: Record<string, SQLInputValue>): void {
  const k = Object.keys(row)
  run(`INSERT INTO ${table} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`, ...Object.values(row))
}
/** Met à jour les colonnes données (undefined = inchangé) ; `where` porte ses propres paramètres. */
export function update(table: string, set: Record<string, SQLInputValue | undefined>, where: string, ...p: Params): number {
  const e = Object.entries(set).filter((x): x is [string, SQLInputValue] => x[1] !== undefined)
  if (!e.length) return 0
  return run(`UPDATE ${table} SET ${e.map(([k]) => `${k} = ?`).join(', ')} WHERE ${where}`, ...e.map(([, v]) => v), ...p)
}

let depth = 0
/** Transaction synchrone, imbricable. Ne jamais y attendre une promesse. */
export function tx<T>(fn: () => T): T {
  const name = `s${depth}`
  db.exec(depth ? `SAVEPOINT ${name}` : 'BEGIN IMMEDIATE'); depth++
  try {
    const r = fn(); depth--
    db.exec(depth ? `RELEASE ${name}` : 'COMMIT')
    return r
  } catch (e) {
    depth--
    db.exec(depth ? `ROLLBACK TO ${name}; RELEASE ${name}` : 'ROLLBACK')
    throw e
  }
}
export const uid = () => randomUUID()
export const now = () => new Date().toISOString()
