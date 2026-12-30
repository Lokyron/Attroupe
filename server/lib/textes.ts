// Mots des notifications : qui a fait quoi, lisible sans ouvrir l'application.
import type { Row } from './db.ts'

export const short = (s: string, max = 60) => { const c = [...s.replace(/\s+/g, ' ').trim()]; return c.length > max ? `${c.slice(0, max - 1).join('').trimEnd()}…` : c.join('') }
export const quote = (s: string, max?: number) => `« ${short(s, max)} »`
/** « A, B, C et 4 autres » */
export function some(labels: string[], max = 4): string {
  const shown = labels.slice(0, labels.length === max + 1 ? max + 1 : max).map((l) => short(l, 40))
  const left = labels.length - shown.length
  if (left) return `${shown.join(', ')} et ${left} autres`
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} et ${shown.at(-1)}` : (shown[0] ?? '')
}
/** « mercredi 30 décembre à 20 h 30 », à l'heure du lieu. */
export function when(iso: string, timeZone: string, allDay = false): string {
  const d = new Date(iso)
  const year = (x: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone, year: 'numeric' }).format(x)
  const date = new Intl.DateTimeFormat('fr-FR', { timeZone, weekday: 'long', day: 'numeric', month: 'long', ...(year(d) === year(new Date()) ? {} : { year: 'numeric' }) }).format(d).replace(/ 1 /, ' 1er ')
  if (allDay) return date
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]))
  return `${date} à ${Number(p.hour)} h${p.minute === '00' ? '' : ` ${p.minute}`}`
}
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const eventWhen = (e: Row) => when(e.starts_at, e.time_zone, !!e.all_day)
