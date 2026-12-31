import { Check, Plus } from '@phosphor-icons/react'
import { useState, type CSSProperties } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { Availability } from '../../../../shared/api.ts'
import { useGet } from '../../lib/api.ts'
import { addDays, dayLabel, dayOf, plural, time, today } from '../../lib/format.ts'
import { Block, Button, Empty, Failed, Loading, Row, Sheet } from '../../ui/kit.tsx'
import { Avatar, Crowd, sirop } from '../../ui/people.tsx'
import { GroupScreen, mondayOf, WeekHead } from './bits.tsx'
import { EventForm, PollForm } from './forms.tsx'

export function AvailabilityScreen() {
  const { g = '' } = useParams(); const nav = useNavigate(); const t = today(); const end = addDays(mondayOf(t), 41)
  const q = useGet<Availability>(`/groupes/${g}/disponibilites?du=${t}&au=${end}`)
  const [focus, setFocus] = useState<string | null>(null); const [kept, setKept] = useState<string[]>([]); const [sheet, setSheet] = useState<'event' | 'poll' | null>(null)
  const days = q.data?.days ?? []; const day = days.find((d) => d.day === focus); const known = days[0] ? days[0].free.length + days[0].busy.length : 0
  const slots = day && q.data ? q.data.slots.filter((s) => dayOf(s.startsAt) <= day.day && dayOf(new Date(Date.parse(s.endsAt) - 1)) >= day.day) : []
  const keep = (d: string) => setKept(kept.includes(d) ? kept.filter((x) => x !== d) : [...kept, d].sort())
  const chosen = kept.length === 1 ? kept[0]! : focus
  const footer = !known ? undefined : kept.length > 1 ? <Button wide onClick={() => setSheet('poll')}>Lancer un sondage avec {kept.length} jours</Button> : chosen ? <Button wide onClick={() => setSheet('event')}>Créer une soirée, {dayLabel(chosen, true).toLowerCase()}</Button> : <p className="doux">Choisis un jour pour voir qui est libre.</p>
  return (
    <GroupScreen title="Qui est libre" footer={footer}>
      {(group) => <div className="plan-corps pile-l" style={sirop(group.color)}>
        {q.isPending ? <Loading rows={5} height={76} /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : !known ? <Empty title="Aucun agenda partagé" text="Commence par montrer quand tu es occupé, les autres suivront." action={<Button onClick={() => nav('/moi/agenda-perso')}>Régler mon agenda</Button>} /> : <>
          <div className="plan-verres"><WeekHead />{Array.from({ length: (Date.parse(t) - Date.parse(mondayOf(t))) / 864e5 }, (_, i) => <i key={i} />)}{days.map((d) => (
            <button type="button" key={d.day} className={`plan-verre${kept.includes(d.day) ? ' retenu' : ''}`} aria-pressed={focus === d.day} aria-label={`${dayLabel(d.day)}, ${plural(d.free.length, 'libre')} sur ${known}${kept.includes(d.day) ? ', retenu' : ''}`} onClick={() => setFocus(d.day)} style={{ '--plein': `${(d.free.length / known) * 100}%` } as CSSProperties}>
              <span>{Number(d.day.slice(8))}</span><i /><strong>{d.free.length}</strong>
            </button>
          ))}</div>
          {day && <section className="marge pile">
            <div className="ligne"><h2 className="pousse">{dayLabel(day.day)}</h2><button type="button" className="pastille" aria-pressed={kept.includes(day.day)} onClick={() => keep(day.day)}>{kept.includes(day.day) ? <><Check size={18} weight="bold" />Retenu</> : <><Plus size={18} weight="bold" />Retenir</>}</button></div>
            {day.free.length > 0 && <div><p>{day.free.length === known ? 'Tout le monde est libre' : plural(day.free.length, 'personne libre', 'personnes libres')}</p><div style={{ overflow: 'hidden' }}><Crowd people={day.free} size={40} max={7} /></div><p className="doux petit" style={{ paddingTop: 8 }}>{day.free.map((m) => m.displayName).join(', ')}</p></div>}
            {day.busy.length > 0 && <Block>{day.busy.map((m) => <Row key={m.id} icon={<Avatar person={m} />} title={m.displayName} detail={slots.filter((s) => s.member.id === m.id).map((s) => `${s.title ?? 'Occupé'}${s.allDay ? ' toute la journée' : `, de ${time(s.startsAt)} à ${time(s.endsAt)}`}`).join(' ; ') || 'Occupé'} />)}</Block>}
          </section>}
          {group.memberCount > known && <p className="marge doux petit">{plural(group.memberCount - known, 'personne garde son agenda pour elle', 'personnes gardent leur agenda pour elles')} et ne {group.memberCount - known > 1 ? 'comptent' : 'compte'} pas ici.</p>}
        </>}
        <Sheet open={sheet === 'event'} onClose={() => setSheet(null)} title="Nouvelle soirée"><EventForm group={group} day={chosen ?? undefined} onDone={(e) => nav(`/g/${g}/e/${e.id}`)} /></Sheet>
        <Sheet open={sheet === 'poll'} onClose={() => setSheet(null)} title="Quel jour ?"><PollForm group={group} days={kept} onDone={(p) => nav(`/g/${g}/sondages/${p.id}`)} /></Sheet>
      </div>}
    </GroupScreen>
  )
}
