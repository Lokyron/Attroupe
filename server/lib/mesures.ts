// Fréquentation : qui est venu quel jour (jamais montré par personne) et combien de monde en même temps.
import { run } from './db.ts'

const paris = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' })
export const parisDay = (d: Date | string = new Date()) => paris.format(new Date(d))
export const markActive = (userId: string) => void run('INSERT OR IGNORE INTO active_days (day, user_id) VALUES (?, ?)', parisDay(), userId)
export function recordPresence(users: number): void {
  const at = `${new Date().toISOString().slice(0, 15)}0:00.000Z` // tranche de dix minutes
  run('INSERT INTO presence (at, users) VALUES (?, ?) ON CONFLICT (at) DO UPDATE SET users = max(users, excluded.users)', at, users)
}
/** Erreurs 500 depuis le démarrage. */
export const health = { errors: 0, since: new Date().toISOString() }
