import { CaretDown, CaretLeft, WarningCircle } from '@phosphor-icons/react'
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { Conflict, GroupSummary, MemberRef } from '../../../../shared/api.ts'
import { api, buzz, keyOf, queryClient, refresh, useGet, useMyself, useSend } from '../../lib/api.ts'
import { addDays, dayLabel, dayOf, initials, time, toInstant } from '../../lib/format.ts'
import { Empty, Screen } from '../../ui/kit.tsx'
import { sirop } from '../../ui/people.tsx'
import { toast } from '../../ui/toast.tsx'
import './plan.css'

// ---------- Groupe courant et écrans teintés
export const useGroupSummary = (g: string): GroupSummary | undefined => useMyself().groups.find((x) => x.id === g)
export const useMyRef = (g: string): MemberRef => {
  const me = useMyself()
  return { id: me.groups.find((x) => x.id === g)?.myMembershipId ?? '', userId: me.id, displayName: me.displayName, avatarUrl: me.avatarUrl, former: false }
}
export function BackButton({ to }: { to: string }) {
  const nav = useNavigate(); const { key } = useLocation()
  return <button type="button" className="rond" aria-label="Retour" onClick={() => (key === 'default' ? nav(to, { replace: true }) : nav(-1))}><CaretLeft size={24} weight="bold" /></button>
}
/** Écran d'un groupe : en-tête au sirop du groupe, son nom sous le titre. */
export function GroupScreen({ title, sub, back, actions, footer, className, quiet, children }: { title: string; /** Titre déjà affiché en grand dans la page. */ quiet?: boolean; sub?: ReactNode; back?: string; actions?: ReactNode; footer?: ReactNode; className?: string; children: (group: GroupSummary) => ReactNode }) {
  const { g = '' } = useParams(); const group = useGroupSummary(g)
  if (!group) return <Screen title="Groupe introuvable" back="/groupes"><Empty title="Groupe introuvable" text="Il n'existe plus, ou tu n'en fais pas partie." /></Screen>
  return (
    <Screen title={title} className={className} footer={footer} header={
      <header className="tete sirop" style={sirop(group.color)}><BackButton to={back ?? `/g/${g}`} /><div className="plan-tete">{!quiet && <h1 className="coupe">{title}</h1>}<span className="coupe">{sub ?? group.name}</span></div>{actions}</header>
    }>{children(group)}</Screen>
  )
}
export const GroupDot = ({ group }: { group: GroupSummary }) => <span className="plan-groupe sirop" style={sirop(group.color)} aria-hidden="true">{group.emoji ?? initials(group.name)}</span>

// ---------- Écritures optimistes
const running = new Map<string, number>()
/** Applique `change` tout de suite, appelle le serveur, puis garde sa réponse ou revient en arrière. */
export async function optimistic<T>(path: string, change: (d: T) => T, call: () => Promise<T | void>, ...also: string[]): Promise<void> {
  const key = keyOf(path); const k = key.join('/')
  running.set(k, (running.get(k) ?? 0) + 1)
  await queryClient.cancelQueries({ queryKey: key, exact: true })
  const before = queryClient.getQueryData<T>(key)
  if (before !== undefined) queryClient.setQueryData<T>(key, change(before))
  let after: T | void = undefined; let failed = false
  try { after = await call() } catch (e) { failed = true; throw e } finally {
    const left = running.get(k)! - 1; running.set(k, left)
    // Tant qu'un autre geste est en vol, on ne réécrit pas l'écran sous le doigt.
    if (!left) { if (failed && before !== undefined) queryClient.setQueryData<T>(key, before); else if (after) queryClient.setQueryData<T>(key, after); void refresh(path, ...also) }
  }
}
export const useQuick = () => useSend((run: () => Promise<unknown>) => run(), { refreshes: ['/moi/accueil'] }).mutate

// ---------- Suppression avec « Annuler » : l'appel part quand le message disparaît
const waiting = new Map<string, { path: string; keep?: () => void; timer: ReturnType<typeof setTimeout> }>()
let gone: ReadonlySet<string> = new Set(); const watchers = new Set<() => void>()
const mark = (id: string, hidden: boolean) => { const s = new Set(gone); if (hidden) s.add(id); else s.delete(id); gone = s; watchers.forEach((w) => w()) }
export const useGone = () => useSyncExternalStore((w) => { watchers.add(w); return () => watchers.delete(w) }, () => gone, () => gone)
/** `keep` : au lieu d'appeler le serveur, confie le retrait à la file d'attente (listes). */
export function removeLater(id: string, path: string, message: string, refreshes: string[], keep?: () => void) {
  buzz(20); mark(id, true)
  const timer = setTimeout(() => {
    waiting.delete(id)
    if (keep) { keep(); return mark(id, false) }
    api('DELETE', path).then(async () => { await refresh(...refreshes, '/moi/accueil') }).catch((e: Error) => toast(e.message, { bad: true })).finally(() => mark(id, false))
  }, 6200)
  waiting.set(id, { path, keep, timer })
  toast(message, { action: { label: 'Annuler', run: () => { clearTimeout(timer); if (waiting.delete(id)) mark(id, false) } } })
}
addEventListener('pagehide', () => { for (const [id, w] of waiting) { clearTimeout(w.timer); waiting.delete(id); w.keep?.(); void fetch(`/api${w.path}`, { method: 'DELETE', credentials: 'same-origin', keepalive: true }) } })

/** Balayage horizontal ; rend les gestionnaires à poser et avale le toucher qui le termine. */
export function useSwipe(onSwipe: (way: 1 | -1) => void, o: { min?: number; onMove?: (dx: number) => void; onEnd?: () => void } = {}) {
  const from = useRef<{ x: number; y: number } | null>(null); const live = useRef(false)
  const stop = (dx: number) => { if (live.current) { o.onEnd?.(); if (Math.abs(dx) > (o.min ?? 48)) onSwipe(dx < 0 ? 1 : -1) } from.current = null }
  return {
    onPointerDown: (e: React.PointerEvent) => { from.current = { x: e.clientX, y: e.clientY }; live.current = false },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!from.current) return
      const dx = e.clientX - from.current.x
      if (!live.current && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(e.clientY - from.current.y)) { live.current = true; e.currentTarget.setPointerCapture(e.pointerId) }
      if (live.current) o.onMove?.(dx)
    },
    onPointerUp: (e: React.PointerEvent) => stop(from.current ? e.clientX - from.current.x : 0),
    onPointerCancel: () => stop(0),
    onClickCapture: (e: React.MouseEvent) => { if (live.current) { e.stopPropagation(); e.preventDefault(); live.current = false } },
  }
}

// ---------- Dates d'un formulaire
export interface When { day: string; start: string; end: string; endDay: string; allDay: boolean }
export const phoneZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone
const clock = (iso: string) => new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
type Span = { startsAt: string; endsAt: string | null; allDay: boolean; timeZone?: string }
/** Premier et dernier jour touchés. Une soirée qui finit avant 6 h reste au jour où elle a commencé. */
export function daysOf(e: Span): [string, string] {
  const zone = e.allDay ? e.timeZone : undefined; const first = dayOf(e.startsAt, zone)
  if (!e.endsAt) return [first, first]
  const last = e.allDay ? dayOf(e.endsAt, zone) : dayOf(new Date(Date.parse(e.endsAt) - 6 * 36e5))
  return [first, last > first ? last : first]
}
export function whenOf(e: Span): When {
  const day = daysOf(e)[0]
  if (e.allDay) return { day, start: '20:00', end: '', endDay: daysOf(e)[1] > day ? daysOf(e)[1] : '', allDay: true }
  const start = clock(e.startsAt), end = e.endsAt ? clock(e.endsAt) : '', endDay = e.endsAt ? dayOf(e.endsAt) : ''
  const implied = endDay === (end <= start ? addDays(day, 1) : day)
  return { day, start, end, endDay: implied ? '' : endDay, allDay: false }
}
/** null tant que la saisie est incomplète. Une fin plus tôt que le début tombe le lendemain. */
export function spanOf(w: When): { startsAt: string; endsAt: string | null; allDay: boolean } | null {
  if (!w.day || (!w.allDay && !w.start)) return null
  const lastDay = w.endDay > w.day ? w.endDay : w.day
  if (w.allDay) return { startsAt: toInstant(w.day), endsAt: lastDay > w.day ? toInstant(lastDay) : null, allDay: true }
  const end = w.end || (lastDay > w.day ? w.start : '')
  return { startsAt: toInstant(w.day, w.start), endsAt: end ? toInstant(lastDay === w.day && end <= w.start ? addDays(w.day, 1) : lastDay, end) : null, allDay: false }
}
/** « jusqu'à demain », « jusqu'au lundi 4 janvier » */
export const until = (dayOrIso: string) => { const l = dayLabel(dayOrIso); return /\d/.test(l) ? `jusqu'au ${l.toLowerCase()}` : `jusqu'à ${l.toLowerCase()}` }
/** « Samedi 3 janvier, de 20 h à 2 h » */
export function longWhen(e: Span): string {
  const [first, last] = daysOf(e)
  if (e.allDay) return last > first ? `${dayLabel(first)}, ${until(last)}` : `${dayLabel(first)}, toute la journée`
  if (!e.endsAt) return `${dayLabel(first)}, ${time(e.startsAt)}`
  return last > first ? `${dayLabel(first)}, ${time(e.startsAt)}, ${until(last)}, ${time(e.endsAt)}` : `${dayLabel(first)}, de ${time(e.startsAt)} à ${time(e.endsAt)}`
}
export const isPast = (e: Span) => Date.parse(e.endsAt ?? e.startsAt) + (e.allDay ? 864e5 : e.endsAt ? 0 : 6 * 36e5) < Date.now()
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7))
export const WEEK = [['L', 'Lundi'], ['M', 'Mardi'], ['M', 'Mercredi'], ['J', 'Jeudi'], ['V', 'Vendredi'], ['S', 'Samedi'], ['D', 'Dimanche']] as const
export const WeekHead = () => <>{WEEK.map(([short, long]) => <span key={long} aria-label={long}>{short}</span>)}</>

/** Prévient d'un chevauchement, sans jamais bloquer. */
export function ConflictNote({ span, exclude }: { span: { startsAt: string; endsAt: string | null; allDay: boolean } | null; exclude?: string }) {
  const q = span && new URLSearchParams({ debut: span.startsAt, ...(span.endsAt ? { fin: span.endsAt } : {}), ...(span.allDay ? { journee: 'true' } : {}), ...(exclude ? { exclure: exclude } : {}) })
  const { data } = useGet<Conflict[]>(q ? `/moi/agenda/conflits?${q}` : null)
  return <div role="status">{!!data?.length && <p className="plan-note"><WarningCircle size={22} weight="fill" /><span>Tu as déjà {data.slice(0, 2).map((c) => (c.kind === 'personal' && c.title === 'Occupé' ? 'un créneau pris' : `« ${c.title} »`)).join(' et ')}{data.length > 2 ? ` et ${data.length - 2} de plus` : ''} à ce moment-là. Tu peux continuer quand même.</span></p>}</div>
}
export function More({ label = "Plus d'options", hide = "Moins d'options", initial = false, children }: { label?: string; hide?: string; initial?: boolean; children: ReactNode }) {
  const [open, set] = useState(initial)
  return <><button type="button" className="plan-replie" aria-expanded={open} onClick={() => set(!open)}>{open ? hide : label}<CaretDown size={18} weight="bold" /></button>{open && children}</>
}
export const mapsLink = (place: string) => (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'https://maps.apple.com/?q=' : 'https://www.google.com/maps/search/?api=1&query=') + encodeURIComponent(place)
/** Copie, ou rend faux si le téléphone le refuse (page sans https). */
export const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); return true } catch { return false } }
