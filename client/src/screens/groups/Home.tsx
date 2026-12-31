import { Bell, Check, Plus } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Home, InvitationReceived, List, Task } from '../../../../shared/api.ts'
import { api, buzz, queryClient, useGet, useHome, useMyself, useSend } from '../../lib/api.ts'
import { useOverlay } from '../../lib/attente.ts'
import { dayLabel, money, plural } from '../../lib/format.ts'
import { Block, Button, Empty, Failed, Loading, Row, Screen, Section } from '../../ui/kit.tsx'
import { Avatar, sirop } from '../../ui/people.tsx'
import { toast } from '../../ui/toast.tsx'
import { EventTicket, ListRow } from '../plan/panels.tsx'
import { GroupDot, InvitationCard } from './parts.tsx'

function TaskRow({ task, group }: { task: Task; group: string }) {
  const done = task.status === 'done'
  const set = useSend((status: Task['status']) => api('PATCH', `/groupes/${task.groupId}/taches/${task.id}`, { status }),
    { refreshes: ['/moi/accueil', `/groupes/${task.groupId}/taches`, `/groupes/${task.groupId}/evenements`] })
  const mark = (status: Task['status']) => {
    queryClient.setQueryData<Home>(['moi', 'accueil'], (h) => h && { ...h, myTasks: h.myTasks.map((t) => t.id === task.id ? { ...t, status } : t) })
    set.mutate(status)
  }
  const toggle = () => { buzz(); if (done) return mark('todo'); mark('done'); toast('Tâche faite', { action: { label: 'Annuler', run: () => mark(task.status) } }) }
  return (
    <button type="button" className="rang" role="checkbox" aria-checked={done} onClick={toggle}>
      <span className="gr-case">{done && <Check size={18} weight="bold" />}</span>
      <span className="pousse"><strong className={done ? 'gr-barre' : undefined}>{task.title}</strong>
        <span className="detail">{[group, task.dueAt && `pour ${dayLabel(task.dueAt, true).toLowerCase()}`].filter(Boolean).join(', ')}</span></span>
    </button>
  )
}
/** Listes en cours de tous mes groupes : les dernières qui ont bougé d'abord. */
function OpenLists({ nameOf, dot }: { nameOf: (id: string) => string; dot: (id: string) => ReactNode }) {
  const lists = useGet<List[]>('/moi/listes').data ?? []; const show = useOverlay(); const [all, setAll] = useState(false); const many = useMyself().groups.length > 1
  if (!lists.length) return null
  const shown = all ? lists : lists.slice(0, 3)
  return <Section title="Listes en cours"><Block>
    {shown.map((l) => <ListRow key={l.id} list={show(l)} icon={many ? dot(l.groupId) : undefined} detail={l.eventTitle ?? (many ? nameOf(l.groupId) : null)} />)}
    {lists.length > shown.length && <Row title={`Voir les ${lists.length} listes`} onClick={() => setAll(true)} />}
  </Block></Section>
}
export function HomeScreen() {
  const me = useMyself(); const home = useHome(); const nav = useNavigate()
  const invitations = useGet<InvitationReceived[]>(me.pendingInvitations ? '/moi/invitations' : null)
  const groupOf = (id: string) => me.groups.find((g) => g.id === id)
  const nameOf = (id: string) => groupOf(id)?.name ?? ''
  const h = home.data
  const balances = h?.balances.filter((b) => b.netMinor !== 0) ?? []
  const [next, ...later] = h?.nextEvents ?? []
  const calm = h && !next && ![h.toBring, h.myTasks, h.openPolls, balances, h.birthdays, h.memories].some((l) => l.length)
  return (
    <Screen tabs big title={`Salut ${me.displayName.split(' ')[0]}`} actions={<>
      <Link className="rond" to="/notifications" aria-label={me.unreadNotifications ? `Notifications, ${me.unreadNotifications} non lues` : 'Notifications'}>
        <Bell size={26} weight="bold" />{me.unreadNotifications > 0 && <span className="puce" aria-hidden="true">{me.unreadNotifications > 99 ? '99+' : me.unreadNotifications}</span>}
      </Link>
      <Link className="rond" to="/moi" aria-label="Mon compte"><Avatar person={{ ...me, userId: me.id }} size={40} /></Link>
    </>}>
      <div className="pile-l">
        {invitations.data?.length ? <div className="pile marge">{invitations.data.map((i) => <InvitationCard key={i.id} inv={i} />)}</div> : null}
        {me.groups.length === 0 ? (
          <Empty title="Pas encore de bande" text={me.pendingInvitations ? 'Rejoins celle qui t’invite, ou crée la tienne.' : 'Crée ton groupe, ou attends qu’on t’invite. Ton pseudo suffit pour ça.'}
            action={<div className="pile"><Button onClick={() => nav('/groupes?nouveau')}>Créer un groupe</Button><p>Ton pseudo : <strong>{me.username}</strong></p></div>} />
        ) : <>
          <nav className="glisse gr-ronds" aria-label="Mes groupes">
            {me.groups.map((g) => <Link key={g.id} to={`/g/${g.id}`}><GroupDot group={g} size={66} /><span className="coupe">{g.name}</span></Link>)}
            <Link to="/groupes?nouveau"><span className="gr-rond gr-plus"><Plus size={26} weight="bold" /></span><span>Nouveau</span></Link>
          </nav>
          {home.isPending ? <Loading rows={3} height={110} /> : home.isError && !h ? <Failed error={home.error} retry={() => void home.refetch()} /> : h && <>
            <div className="pile-l gr-principal">
            {next && <div className="marge"><h2 className="sr">Prochain événement</h2><EventTicket event={next} hero /></div>}
            {later.length > 0 && <section><h2 className="marge gr-titre">Ensuite</h2><div className="glisse">{later.map((e) => <div key={e.id} className="gr-suivant"><EventTicket event={e} /></div>)}</div></section>}
            {calm && <Empty title="Rien à l'horizon" text="Propose une date, la bande suivra." action={<Button onClick={() => nav(`/?creer=${Date.now()}`, { replace: true })}>Proposer quelque chose</Button>} />}
            </div>
            <div className="pile-l gr-annexe">
            <OpenLists nameOf={nameOf} dot={(id) => groupOf(id) && <GroupDot group={groupOf(id)!} size={40} />} />
            {h.toBring.length > 0 && <Section title="Tu apportes"><Block>{h.toBring.map((b) => <Row key={b.item.id} to={`/g/${b.groupId}/listes/${b.listId}`} title={b.item.quantity ? `${b.item.label}, ${b.item.quantity}` : b.item.label} detail={b.eventTitle ?? b.listTitle} />)}</Block></Section>}
            {h.myTasks.length > 0 && <Section title="À faire"><Block>{h.myTasks.map((t) => <TaskRow key={t.id} task={t} group={nameOf(t.groupId)} />)}</Block></Section>}
            {h.openPolls.length > 0 && <Section title="Ton vote manque"><div className="pile">{h.openPolls.map((p) => (
              <Link key={p.id} className="sirop gr-vote" style={sirop(groupOf(p.groupId)?.color ?? 'menthe')} to={`/g/${p.groupId}/sondages/${p.id}`}>
                <h3>{p.title}</h3><span>{nameOf(p.groupId)}, {p.voterCount ? `${plural(p.voterCount, 'vote')} pour le moment` : 'personne n’a encore voté'}</span>
              </Link>))}</div></Section>}
            {balances.length > 0 && <Section title="Les comptes"><Block>{balances.map((b) => (
              <Row key={`${b.groupId}${b.currency}`} to={`/g/${b.groupId}/comptes`} icon={groupOf(b.groupId) && <GroupDot group={groupOf(b.groupId)!} size={40} />}
                title={<span className={`num ${b.netMinor > 0 ? 'ok' : 'alerte'}`}>{b.netMinor > 0 ? 'On te doit' : 'Tu dois'} {money(Math.abs(b.netMinor), b.currency)}</span>} detail={nameOf(b.groupId)} />
            ))}</Block></Section>}
            {h.birthdays.length > 0 && <Section title="Anniversaires"><Block>{h.birthdays.map((b) => (
              <Row key={`${b.groupId}${b.member.id}`} icon={<Avatar person={b.member} />} title={b.member.displayName} detail={`${dayLabel(b.date)}, ${nameOf(b.groupId)}`} />
            ))}</Block></Section>}
            {h.memories.length > 0 && <section><h2 className="marge gr-titre">Souvenirs</h2><div className="glisse">{h.memories.map((m) => (
              <Link key={m.album.id} className="gr-souvenir sirop" style={sirop(groupOf(m.groupId)?.color ?? 'menthe')} to={`/g/${m.groupId}/albums/${m.album.id}`}>
                {m.album.coverUrl && <img src={m.album.coverUrl} alt="" />}
                <span><strong>{m.album.title}</strong>Il y a {plural(m.yearsAgo, 'an')}</span>
              </Link>))}</div></section>}
            </div>
          </>}
        </>}
      </div>
    </Screen>
  )
}
