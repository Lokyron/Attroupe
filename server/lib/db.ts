import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { config } from './config.ts'

export const db = new DatabaseSync(process.env.ATTROUPE_DB ?? join(config.dataDir, 'attroupe.sqlite'))
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))

// Colonnes ajoutées après la première version : CREATE TABLE IF NOT EXISTS ne les pose pas sur une base existante.
for (const [table, column] of [['users', 'google_sub'], ['users', 'suspended_at'], ['personal_events', 'details_enc']] as const)
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`)
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_users_google ON users(google_sub) WHERE google_sub IS NOT NULL')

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
