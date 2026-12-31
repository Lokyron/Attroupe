import { CaretLeft, CaretRight, Check, Question, UserCircleGear, X } from '@phosphor-icons/react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { EventSummary, GroupSummary, PersonalEvent } from '../../../../shared/api.ts'
import { useGet, useMyself } from '../../lib/api.ts'
import { addDays, dayLabel, time, today } from '../../lib/format.ts'
import { Block, Button, Empty, Failed, IconButton, Loading, Row, Screen, Segmented } from '../../ui/kit.tsx'
import { sirop } from '../../ui/people.tsx'
import { daysOf, mondayOf, useSwipe, WeekHead } from './bits.tsx'

export interface Entry { id: string; to: string; title: string; detail: string; hour: string; first: string; last: string; at: string; group?: GroupSummary; event?: EventSummary }
type View = 'mois' | 'semaine' | 'liste'
// Se souvient de la vue et du jour quand on revient d'une soirée.
export const memory = { view: 'mois' as View, day: '', filter: '' }
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`
export const shiftMonth = (day: string, n: number) => { const d = new Date(`${monthStart(day)}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) }
export const monthName = (day: string) => { const s = new Intl.DateTimeFormat('fr-FR', { month: 'long', ...(day.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)); return s.charAt(0).toUpperCase() + s.slice(1) }

export function useEntries(from: string, to: string, filter: string) {
  const me = useMyself(); const events = useGet<EventSummary[]>(`/moi/evenements?du=${from}&au=${to}`); const slots = useGet<PersonalEvent[]>(`/moi/agenda?du=${from}&au=${to}`)
  const list: Entry[] = []
  for (const e of events.data ?? []) {
    const group = me.groups.find((g) => g.id === e.groupId); if (filter && filter !== e.groupId) continue
    const [first, last] = daysOf(e)
    list.push({ id: e.id, to: `/g/${e.groupId}/e/${e.id}`, title: e.title, detail: [e.status === 'cancelled' && 'Annulé', group?.name, e.locationName].filter(Boolean).join(', '), hour: e.allDay ? 'Journée' : time(e.startsAt), first, last, at: e.startsAt, group, event: e })
  }
  if (!filter || filter === 'perso') for (const s of slots.data ?? []) {
    const [first, last] = daysOf({ ...s, timeZone: me.timeZone })
    list.push({ id: s.id, to: '/moi/agenda-perso', title: s.title, detail: [s.sourceId ? 'Agenda importé' : 'Perso', s.locationName].filter(Boolean).join(', '), hour: s.allDay ? 'Journée' : time(s.startsAt), first, last, at: s.startsAt })
  }
  list.sort((a, b) => a.at.localeCompare(b.at))
  const failed = events.isError ? events : slots.isError ? slots : null
  return { on: (day: string) => list.filter((e) => e.first <= day && e.last >= day), list, pending: events.isPending || slots.isPending, failed }
}
const PRESENCE = { yes: [Check, 'Tu viens'], maybe: [Question, 'Peut-être'], no: [X, 'Tu ne viens pas'] } as const
function EntryRow({ entry: e, day }: { entry: Entry; day: string }) {
  const p = e.event?.myPresence; const [Icon, label] = p ? PRESENCE[p] : [null, '']
  return <Row to={e.to} chevron={false} icon={<span className={`plan-heure${e.group ? ' sirop' : ''}`} style={e.group && sirop(e.group.color)}>{e.first < day ? 'Suite' : e.hour}</span>} title={<span className={e.event?.status === 'cancelled' ? 'plan-barre' : ''}>{e.title}</span>} detail={e.detail}
    end={Icon ? <Icon size={20} weight="bold" className="doux" aria-label={label} /> : e.event?.status === 'published' && e.event.startsAt > new Date().toISOString() ? <span className="plan-nb neuf">Répondre</span> : undefined} />
}
const DayBlock = ({ day, entries }: { day: string; entries: Entry[] }) => <section className="plan-journee marge"><h3>{dayLabel(day)}</h3><Block>{entries.map((e) => <EntryRow key={e.id} entry={e} day={day} />)}</Block></section>

function Mover({ title, onMove, onToday }: { title: string; onMove: (n: 1 | -1) => void; onToday?: () => void }) {
  return <div className="plan-mois"><h2 aria-live="polite">{title}</h2>{onToday && <button type="button" className="plan-lien" onClick={onToday}>Aujourd'hui</button>}<IconButton label="Précédent" onClick={() => onMove(-1)}><CaretLeft size={22} weight="bold" /></IconButton><IconButton label="Suivant" onClick={() => onMove(1)}><CaretRight size={22} weight="bold" /></IconButton></div>
}
function Month({ day, setDay, filter }: { day: string; setDay: (d: string) => void; filter: string }) {
  const first = monthStart(day); const from = mondayOf(first); const to = addDays(mondayOf(addDays(shiftMonth(day, 1), -1)), 6); const x = useEntries(from, to, filter); const [way, setWay] = useState<1 | -1 | 0>(0); const [, setParams] = useSearchParams()
  const move = (n: 1 | -1) => { const next = shiftMonth(day, n); setWay(n); setDay(next.slice(0, 7) === today().slice(0, 7) ? today() : next) }
  const swipe = useSwipe(move); const mine = x.on(day); const count = (Date.parse(to) - Date.parse(from)) / 864e5 + 1
  return (
    <>
      <div><Mover title={monthName(day)} onMove={move} onToday={day.slice(0, 7) !== today().slice(0, 7) ? () => { setWay(day > today() ? -1 : 1); setDay(today()) } : undefined} />
        <div style={{ overflow: 'hidden' }} {...swipe}><div key={first} className={`plan-jours ${way === 1 ? 'plan-vers-avant' : way === -1 ? 'plan-vers-arriere' : ''}`}><WeekHead />{Array.from({ length: count }, (_, i) => {
          const d = addDays(from, i); const all = x.on(d).filter((e) => e.event?.status !== 'cancelled'); const dots = [...new Set(all.map((e) => e.group?.color ?? ''))].slice(0, 4)
          return <button type="button" key={d} className={`plan-jour${d.slice(0, 7) !== first.slice(0, 7) ? ' hors' : ''}`} aria-current={d === today() ? 'date' : undefined} aria-pressed={d === day} aria-label={`${dayLabel(d)}${all.length ? `, ${all.length} au programme` : ''}`} onClick={() => { setWay(0); setDay(d) }}><b>{Number(d.slice(8))}</b><span className="plan-points">{dots.map((c) => <span key={c} className="plan-point" style={c ? sirop(c) : undefined} />)}</span></button>
        })}</div></div></div>
      {x.failed ? <Failed error={x.failed.error!} retry={() => void x.failed!.refetch()} /> : x.pending ? <Loading rows={2} /> : mine.length ? <DayBlock day={day} entries={mine} />
        : <section className="marge pile"><div><h3>{dayLabel(day)}</h3><p className="doux">Rien de prévu.</p></div>{day >= today() && <Button look="creux" onClick={() => setParams({ creer: 'evenement', jour: day }, { replace: true })}>Proposer une soirée ce jour-là</Button>}</section>}
    </>
  )
}
function Week({ day, setDay, filter }: { day: string; setDay: (d: string) => void; filter: string }) {
  const from = mondayOf(day); const x = useEntries(from, addDays(from, 6), filter); const [way, setWay] = useState<1 | -1 | 0>(0)
  const move = (n: 1 | -1) => { setWay(n); setDay(addDays(from, 7 * n)) }
  const swipe = useSwipe(move); const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)); const short = (d: string) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
  return (
    <div {...swipe} style={{ touchAction: 'pan-y', minHeight: 420 }}><Mover title={`${short(from)} au ${short(days[6]!)}`} onMove={move} onToday={from !== mondayOf(today()) ? () => { setWay(from > today() ? -1 : 1); setDay(today()) } : undefined} />
      {x.failed ? <Failed error={x.failed.error!} retry={() => void x.failed!.refetch()} /> : x.pending ? <Loading rows={3} /> : !days.some((d) => x.on(d).length) ? <Empty title="Semaine libre" text="Rien de prévu ces sept jours." />
        : <div key={from} className={`pile-l ${way === 1 ? 'plan-vers-avant' : way === -1 ? 'plan-vers-arriere' : ''}`}>{days.map((d) => { const l = x.on(d); return l.length ? <DayBlock key={d} day={d} entries={l} /> : <p key={d} className="marge ligne doux"><strong className="pousse">{dayLabel(d)}</strong>Libre</p> })}</div>}
    </div>
  )
}
export function Upcoming({ filter }: { filter: string }) {
  const [span, setSpan] = useState(90); const from = today(); const x = useEntries(from, addDays(from, span), filter)
  const days = [...new Set(x.list.map((e) => (e.first < from ? from : e.first)))].sort()
  if (x.failed) return <Failed error={x.failed.error!} retry={() => void x.failed!.refetch()} />
  if (x.pending) return <Loading rows={5} />
  return <>{days.length ? days.map((d) => <DayBlock key={d} day={d} entries={x.list.filter((e) => (e.first < from ? from : e.first) === d)} />) : <Empty title="Rien à venir" text="Propose une soirée avec le bouton +." />}{span < 360 && <div className="marge"><Button wide look="creux" onClick={() => setSpan(span + 90)}>Voir plus loin</Button></div>}</>
}
/** Un seul filtre à la fois : tout, un groupe, ou l'agenda perso. */
export function AgendaPills({ filter, onChange }: { filter: string; onChange: (f: string) => void }) {
  const me = useMyself(); const pill = (id: string, label: string, dot?: React.ReactNode) => <button type="button" key={id} className="pastille" aria-pressed={filter === id} onClick={() => onChange(filter === id ? '' : id)}>{dot}{label}</button>
  return <div className="glisse" role="group" aria-label="Filtrer">{pill('', 'Tout')}{me.groups.map((g) => pill(g.id, g.name, <span className="plan-point" style={sirop(g.color)} />))}{pill('perso', 'Perso', <span className="plan-point" />)}</div>
}
export function AgendaScreen() {
  const me = useMyself(); const nav = useNavigate(); const [s, set] = useState({ ...memory, day: memory.day || today() })
  const patch = (p: Partial<typeof memory>) => { Object.assign(memory, s, p); set({ ...memory }) }
  const filter = s.filter === 'perso' || me.groups.some((g) => g.id === s.filter) ? s.filter : ''
  return (
    <Screen title="Agenda" big tabs actions={<IconButton label="Mon agenda perso" onClick={() => nav('/moi/agenda-perso')}><UserCircleGear size={28} /></IconButton>}>
      <div className="pile">
        <div className="marge"><Segmented label="Affichage" value={s.view} onChange={(view) => patch({ view })} options={[{ value: 'mois', label: 'Mois' }, { value: 'semaine', label: 'Semaine' }, { value: 'liste', label: 'Liste' }]} /></div>
        <AgendaPills filter={filter} onChange={(f) => patch({ filter: f })} />
        <div className="pile-l">{s.view === 'mois' ? <Month day={s.day} setDay={(day) => patch({ day })} filter={filter} /> : s.view === 'semaine' ? <Week day={s.day} setDay={(day) => patch({ day })} filter={filter} /> : <Upcoming filter={filter} />}</div>
      </div>
    </Screen>
  )
}
