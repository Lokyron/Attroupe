import type { EventSummary } from '../../../shared/api.ts'
const f = (o: Intl.DateTimeFormatOptions, tz?: string) => new Intl.DateTimeFormat('fr-FR', { ...o, timeZone: tz })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Jour local "AAAA-MM-JJ" d'un instant (fuseau du téléphone par défaut). */
export const dayOf = (iso: string | Date, tz?: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(new Date(iso))
export const today = () => dayOf(new Date())
/** Ajoute des jours à "AAAA-MM-JJ". */
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
/** Instant UTC à partir d'un jour et d'une heure saisis sur ce téléphone. */
export const toInstant = (day: string, time = '00:00') => new Date(`${day}T${time}:00`).toISOString()
export const time = (iso: string, tz?: string) => f({ hour: '2-digit', minute: '2-digit' }, tz).format(new Date(iso)).replace(':', ' h ').replace(/ 00$/, '').replace(/^0(?=\d)/, '')
/** « Aujourd'hui », « Demain », « Samedi 3 janvier » */
export function dayLabel(dayOrIso: string, short = false): string {
  const day = dayOrIso.length === 10 ? dayOrIso : dayOf(dayOrIso); const t = today()
  if (day === t) return "Aujourd'hui"
  if (day === addDays(t, 1)) return 'Demain'
  if (day === addDays(t, -1)) return 'Hier'
  const year = day.slice(0, 4) !== t.slice(0, 4) && Math.abs(Date.parse(day) - Date.parse(t)) > 300 * 864e5
  return cap(f({ weekday: short ? 'short' : 'long', day: 'numeric', month: short ? 'short' : 'long', ...(year ? { year: 'numeric' } : {}) }, 'UTC').format(new Date(`${day}T12:00:00Z`)))
}
export const eventWhen = (e: Pick<EventSummary, 'startsAt' | 'allDay'>, short = false) => dayLabel(e.startsAt, short) + (e.allDay ? '' : `, ${time(e.startsAt)}`)
/** « dans 3 jours », « dans 2 h » */
export function countdown(iso: string): string {
  const days = Math.round((Date.parse(dayOf(iso)) - Date.parse(today())) / 864e5)
  if (days > 1) return `dans ${days} jours`
  if (days === 1) return 'demain'
  const min = Math.round((Date.parse(iso) - Date.now()) / 60_000)
  return min <= 0 ? 'en ce moment' : min < 60 ? `dans ${min} min` : `dans ${Math.round(min / 60)} h`
}
export function ago(iso: string): string {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (min < 1) return "à l'instant"
  if (min < 60) return `${min} min`
  if (min < 1440 && dayOf(iso) === today()) return time(iso)
  return dayLabel(iso, true)
}
export const exponentOf = (currency: string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
export const money = (minor: number, currency: string, sign = false) => { const x = exponentOf(currency); return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', signDisplay: sign ? 'exceptZero' : 'auto', minimumFractionDigits: minor % 10 ** x ? x : 0 }).format(minor / 10 ** x) }
/** « 12,50 » → 1250 ; null si illisible. */
export function parseMoney(text: string, currency: string): number | null {
  const x = exponentOf(currency); const m = /^(\d{1,9})(?:[.,](\d*))?$/.exec(text.replace(/\s/g, ''))
  if (!m || (m[2]?.length ?? 0) > x) return null
  return Number(m[1]) * 10 ** x + (x ? Number((m[2] ?? '').padEnd(x, '0')) : 0)
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`
export const initials = (name: string) => name.trim().charAt(0).toUpperCase()
