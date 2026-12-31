import { CheckCircle, Plus } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { EventSummary, ListSummary, PollSummary } from '../../../../shared/api.ts'
import { useGet, useMyself } from '../../lib/api.ts'
import { countdown, dayLabel, eventWhen, plural } from '../../lib/format.ts'
import { Block, Button, Empty, Failed, Loading, Row, Sheet } from '../../ui/kit.tsx'
import { Avatar, Crowd, sirop } from '../../ui/people.tsx'
import { isPast, More, useGroupSummary } from './bits.tsx'
import { ListForm, PollForm } from './forms.tsx'
import { ListCard, Progress } from './list-items.tsx'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Le billet : aplat du sirop du groupe, les gens debout sur le bord bas. Sans marge extérieure. */
export function EventTicket({ event: e, hero }: { event: EventSummary; hero?: boolean }) {
  const me = useMyself(); const group = me.groups.find((g) => g.id === e.groupId); const off = e.status === 'cancelled'
  const place = [e.locationName, me.groups.length > 1 && group?.name].filter(Boolean).join(', ')
  return (
    <Link to={`/g/${e.groupId}/e/${e.id}`} className={`billet plan-billet${hero ? ' hero' : ''}${off ? ' annule' : ' sirop'}`} style={group && sirop(group.color)}>
      <h2>{e.title}</h2>
      {/* Absent des réponses gardées hors réseau par une version précédente. */}
      {e.author && <p className="plan-auteur"><Avatar person={e.author} size={hero ? 30 : 26} avoid={group?.color} /><span>Créé par <strong>{e.author.userId === me.id ? 'toi' : e.author.displayName}</strong></span></p>}
      <p className="quand">{eventWhen(e)}</p>
      {place && <p>{place}</p>}
      {!off && e.myPresence === null && !isPast(e) && <p><strong>À toi de répondre</strong></p>}
      {off ? <p className="marque">Annulé</p> : <>
        {hero && !isPast(e) && <p className="plan-compte">{cap(countdown(e.startsAt))}</p>}
        <div className="plan-bord">
          <Crowd people={e.going.slice(0, hero ? 5 : 6)} size={hero ? 44 : 38} avoid={group?.color} label={e.going.length ? `Viennent : ${e.going.map((p) => p.displayName).join(', ')}` : 'Personne pour le moment'} />
          <span className="plan-attendus"><strong className="num">{e.expected}</strong>{e.expected > 1 ? 'attendus' : 'attendu'}</span>
        </div>
      </>}
    </Link>
  )
}

/** Une liste en une ligne : où elle en est, et pour quoi (`detail`). */
export const ListRow = ({ list: l, detail, icon }: { list: ListSummary; detail?: ReactNode; icon?: ReactNode }) => <Row icon={icon} to={`/g/${l.groupId}/listes/${l.id}`} title={l.title} detail={<>
  {detail && <>{detail}<br /></>}{!l.total ? 'Encore vide' : l.done === l.total ? 'Tout est prêt' : l.untaken ? `${l.untaken} à prendre sur ${l.total}` : `Tout est pris, ${l.done} sur ${l.total} prêts`}
  {l.total > 0 && <Progress done={l.done} total={l.total} />}</>} />

/** Listes. Avec `eventId`, les articles sont directement prenables ; sans, un résumé par liste. Marges comprises. */
export function ListsPanel({ groupId, eventId, bare }: { groupId: string; eventId?: string; bare?: boolean }) {
  const q = useGet<ListSummary[]>(`/groupes/${groupId}/listes${eventId ? `?evenement=${eventId}` : ''}`)
  const [adding, setAdding] = useState(false); const nav = useNavigate(); const group = useGroupSummary(groupId)
  if (q.isPending) return <Loading rows={2} />
  if (q.isError) return <Failed error={q.error} retry={() => void q.refetch()} />
  const add = <Button look="creux" onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Nouvelle liste</Button>
  const over = q.data.filter((l) => l.over), open = q.data.filter((l) => !l.over), free = open.filter((l) => !l.eventId)
  const linked = open.filter((l) => l.eventId).sort((a, b) => a.eventStartsAt!.localeCompare(b.eventStartsAt!))
  return (
    <div className="marge pile" style={group && sirop(group.color)}>
      {!q.data.length ? <Empty title="Aucune liste" text="Note ce qu'il faut apporter, chacun prend sa part." action={add} />
        : eventId ? q.data.map((l) => <ListCard key={l.id} groupId={groupId} summary={l} />)
          : <>
            {!!free.length && <section className="pile"><h2>Listes du groupe</h2><Block>{free.map((l) => <ListRow key={l.id} list={l} />)}</Block></section>}
            {!!linked.length && <section className="pile"><h2>Pour une soirée</h2><Block>{linked.map((l) => <ListRow key={l.id} list={l} detail={`${l.eventTitle}, ${dayLabel(l.eventStartsAt!, true).toLowerCase()}`} />)}</Block></section>}
            {!!over.length && <More label={`Terminées ou passées (${over.length})`} hide="Masquer les terminées" initial={!free.length && !linked.length}><Block>{over.map((l) => <ListRow key={l.id} list={l} detail={l.eventTitle} />)}</Block></More>}
          </>}
      {!!q.data.length && !bare && add}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Nouvelle liste"><ListForm groupId={groupId} eventId={eventId} onDone={(l, note) => { setAdding(false); if (!eventId || note) nav(`/g/${groupId}/listes/${l.id}`, { state: { note } }) }} /></Sheet>
    </div>
  )
}

const pollDetail = (p: PollSummary) => {
  const votes = p.voterCount ? plural(p.voterCount, 'votant') : 'Aucun vote'
  if (p.status === 'converted') return 'Devenu une soirée'
  if (p.status === 'cancelled') return 'Abandonné'
  return p.leader ? `${votes}, ${p.status === 'open' ? 'en tête' : 'choisi'} : ${p.leader}` : votes
}
/** Sondages du groupe, ouverts d'abord. Marges comprises. */
export function PollsPanel({ groupId, bare }: { groupId: string; bare?: boolean }) {
  const q = useGet<PollSummary[]>(`/groupes/${groupId}/sondages`); const group = useGroupSummary(groupId)
  const [adding, setAdding] = useState(false); const nav = useNavigate()
  if (q.isPending) return <Loading rows={2} />
  if (q.isError) return <Failed error={q.error} retry={() => void q.refetch()} />
  const open = q.data.filter((p) => p.status === 'open'), over = q.data.filter((p) => p.status !== 'open')
  const add = <Button look="creux" onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Nouveau sondage</Button>
  const row = (p: PollSummary) => <Row key={p.id} to={`/g/${groupId}/sondages/${p.id}`} title={p.title} detail={pollDetail(p)} end={p.status !== 'open' ? undefined : p.iVoted ? <CheckCircle size={24} weight="fill" className="ok" aria-label="Tu as voté" /> : <span className="plan-nb neuf">À voter</span>} />
  return (
    <div className="marge pile">
      {!q.data.length && <Empty title="Aucun sondage" text="Trouve une date ou tranche un débat sans cent messages." action={add} />}
      {!!open.length && <Block>{open.map(row)}</Block>}
      {!!over.length && <><h3>Terminés</h3><Block>{over.map(row)}</Block></>}
      {!!q.data.length && !bare && add}
      {group && <Sheet open={adding} onClose={() => setAdding(false)} title="Nouveau sondage"><PollForm group={group} onDone={(p) => { setAdding(false); nav(`/g/${groupId}/sondages/${p.id}`) }} /></Sheet>}
    </div>
  )
}
