// Jours et fuseaux. Un « jour » est une chaîne AAAA-MM-JJ, un instant est en ISO UTC.
import { z } from 'zod'

export const isTimeZone = (tz: string) => { try { new Intl.DateTimeFormat('fr', { timeZone: tz }); return true } catch { return false } }
export const zTimeZone = z.string().max(64).refine(isTimeZone)
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)

const parts = (t: number, tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(t).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, utc: Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) }
}
export const dayIn = (iso: string, tz: string) => parts(Date.parse(iso), tz).day
/** Instant UTC d'une heure « murale » (exprimée comme si elle était UTC) dans le fuseau donné. */
export function localToUtc(wall: number, tz: string): string {
  const offset = (t: number) => parts(t, tz).utc - t
  return new Date(wall - offset(wall - offset(wall))).toISOString()
}
export const midnight = (day: string, tz: string) => localToUtc(Date.parse(day), tz)

/** Intervalle occupé par une ligne (événement ou créneau). Journée entière : dernier jour inclus ; sans fin : 2 h. */
export function span(r: Record<string, any>, tz: string): [string, string] {
  if (r.all_day) return [midnight(dayIn(r.starts_at, tz), tz), midnight(addDays(dayIn(r.ends_at ?? r.starts_at, tz), 1), tz)]
  return [r.starts_at, r.ends_at ?? new Date(Date.parse(r.starts_at) + 7_200_000).toISOString()]
}
export const overlaps = ([a, b]: [string, string], from: string, to: string) => a < to && b > from
/** Filtre ?du&au (jours inclus) ; sans borne, tout passe. */
export function inRange(r: Record<string, any>, tz: string, du?: string, au?: string): boolean {
  const [a, b] = span(r, tz)
  return (!du || b > midnight(du, tz)) && (!au || a < midnight(addDays(au, 1), tz))
}
