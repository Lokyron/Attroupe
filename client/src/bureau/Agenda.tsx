import { CaretLeft, CaretRight, Plus, UserCircleGear } from '@phosphor-icons/react'
import { Fragment, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AgendaPills, memory, monthName, monthStart, shiftMonth, Upcoming, useEntries, type Entry } from '../screens/plan/agenda.tsx'
import { mondayOf } from '../screens/plan/bits.tsx'
import { useMyself } from '../lib/api.ts'
import { addDays, dayLabel, today } from '../lib/format.ts'
import { Button, Failed, IconButton, Screen, Segmented, Sheet } from '../ui/kit.tsx'
import { sirop } from '../ui/people.tsx'

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'], SHOWN = 3

function Chip({ entry: e, day }: { entry: Entry; day: string }) {
  const off = e.event?.status === 'cancelled', ask = e.event?.status === 'published' && !e.event.myPresence && e.event.startsAt > new Date().toISOString()
  return <Link to={e.to} title={[e.title, e.hour, e.detail].filter(Boolean).join(', ')} className={`or-evt${e.group && !off ? ' sirop' : ''}${off ? ' annule' : ''}`} style={e.group && sirop(e.group.color)}>
    <span className="num">{e.first < day ? 'Suite' : e.hour}</span><strong className="coupe">{e.title}</strong>{ask && <i aria-label="À toi de répondre" title="À toi de répondre" />}
  </Link>
}
function Month({ day, setDay, filter }: { day: string; setDay: (d: string) => void; filter: string }) {
  const first = monthStart(day), from = mondayOf(first), to = addDays(mondayOf(addDays(shiftMonth(day, 1), -1)), 6), x = useEntries(from, to, filter)
  const count = (Date.parse(to) - Date.parse(from)) / 864e5 + 1; const [, setParams] = useSearchParams(); const [open, setOpen] = useState<string | null>(null)
  return <>
    <div className="or-mois"><h2 aria-live="polite">{monthName(day)}</h2>
      <IconButton label="Mois précédent" onClick={() => setDay(shiftMonth(day, -1))}><CaretLeft size={22} weight="bold" /></IconButton><IconButton label="Mois suivant" onClick={() => setDay(shiftMonth(day, 1))}><CaretRight size={22} weight="bold" /></IconButton>
      <Button look="creux" short disabled={day.slice(0, 7) === today().slice(0, 7)} onClick={() => setDay(today())}>Aujourd'hui</Button></div>
    {x.failed ? <Failed error={x.failed.error!} retry={() => void x.failed!.refetch()} /> :
      <div className="or-grille" aria-busy={x.pending} style={{ gridTemplateRows: `auto repeat(${count / 7}, minmax(112px, 1fr))` }}>
        {DAYS.map((d) => <span key={d} className="or-jour-nom">{d}</span>)}
        {Array.from({ length: count }, (_, i) => { const d = addDays(from, i), all = x.on(d), shown = all.length > SHOWN ? all.slice(0, SHOWN - 1) : all
          return <div key={d} className={`or-jour${d.slice(0, 7) !== first.slice(0, 7) ? ' hors' : ''}`} aria-current={d === today() ? 'date' : undefined}>
            <header><b className="num" aria-label={dayLabel(d)}>{Number(d.slice(8))}</b>{d >= today() && <button type="button" aria-label={`Proposer une soirée, ${dayLabel(d)}`} title="Proposer une soirée ce jour-là" onClick={() => setParams({ creer: 'evenement', jour: d }, { replace: true })}><Plus size={16} weight="bold" /></button>}</header>
            {shown.map((e) => <Chip key={e.id} entry={e} day={d} />)}
            {all.length > shown.length && <button type="button" className="or-autres" onClick={() => setOpen(d)}>{all.length - shown.length} autres</button>}
          </div> })}
      </div>}
    <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? dayLabel(open) : ''}><div className="or-tout">{open && x.on(open).map((e) => <Fragment key={e.id}><Chip entry={e} day={open} /></Fragment>)}</div></Sheet>
  </>
}
export function AgendaDesk() {
  const me = useMyself(), nav = useNavigate(); const [s, set] = useState({ ...memory, day: memory.day || today() })
  const patch = (p: Partial<typeof memory>) => { Object.assign(memory, s, p); set({ ...memory }) }
  const filter = s.filter === 'perso' || me.groups.some((g) => g.id === s.filter) ? s.filter : ''; const list = s.view === 'liste'
  return (
    <Screen title="Agenda" big className="or-agenda" actions={<>
      <Segmented label="Affichage" value={list ? 'liste' : 'mois'} onChange={(view) => patch({ view })} options={[{ value: 'mois', label: 'Mois' }, { value: 'liste', label: 'Liste' }]} />
      <Button look="creux" short onClick={() => nav('/moi/agenda-perso')}><UserCircleGear size={22} />Mon agenda perso</Button></>}>
      <AgendaPills filter={filter} onChange={(f) => patch({ filter: f })} />
      {list ? <div className="pile-l or-colonne"><Upcoming filter={filter} /></div> : <Month day={s.day} setDay={(day) => patch({ day })} filter={filter} />}
    </Screen>
  )
}
