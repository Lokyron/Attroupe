import { CalendarCheck, CaretLeft, ChartBar, ChatsCircle, CheckSquare, GearSix, Images, ListChecks, UserPlus, Wallet } from '@phosphor-icons/react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { AlbumSummary, Conversation, EventSummary, ListSummary, PollSummary, Task } from '../../../../shared/api.ts'
import { api, useGet, useGroup, useHome, useSend } from '../../lib/api.ts'
import { addDays, eventWhen, money, plural, today } from '../../lib/format.ts'
import { Block, Button, Failed, Field, Loading, Row, Screen, Section, Sheet } from '../../ui/kit.tsx'
import { Crowd, sirop } from '../../ui/people.tsx'
import { EventTicket } from '../plan/panels.tsx'
import './groups.css'

/** Retour : l'historique d'abord, sinon le repli. */
function Back({ to }: { to: string }) {
  const nav = useNavigate()
  return <button type="button" className="rond" aria-label="Retour" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(to, { replace: true }))}><CaretLeft size={24} weight="bold" /></button>
}
const eventRow = (g: string, e: EventSummary) => <Row key={e.id} to={`/g/${g}/e/${e.id}`} title={<span className={e.status === 'cancelled' ? 'gr-barre' : undefined}>{e.title}</span>}
  detail={`${eventWhen(e, true)}${e.status === 'cancelled' ? ', annulé' : e.going.length ? `, ${e.going.length} ${e.going.length > 1 ? 'viennent' : 'vient'}` : ''}`} />

function Events({ g }: { g: string }) {
  const [past, setPast] = useState(false); const nav = useNavigate()
  const next = useGet<EventSummary[]>(`/groupes/${g}/evenements?du=${today()}`)
  const before = useGet<EventSummary[]>(past ? `/groupes/${g}/evenements?au=${addDays(today(), -1)}` : null)
  return (
    <Section title="Événements" action={<button type="button" aria-expanded={past} onClick={() => setPast(!past)}>{past ? 'Masquer les passés' : 'Voir les passés'}</button>}>
      <div className="pile">
        {next.isPending ? <div className="attente" style={{ height: 64 }} /> : next.isError && !next.data ? <Failed error={next.error} retry={() => void next.refetch()} />
          : next.data?.length ? <Block>{next.data.map((e) => eventRow(g, e))}</Block>
            : <div className="gr-creux"><p>Rien de prévu pour le moment.</p><Button short onClick={() => nav(`?creer=${Date.now()}`, { replace: true })}>Proposer une date</Button></div>}
        {past && <><h3>Passés</h3>{before.isPending ? <div className="attente" style={{ height: 64 }} /> : before.data?.length ? <Block>{[...before.data].reverse().map((e) => eventRow(g, e))}</Block> : <p className="doux">Aucun événement passé.</p>}</>}
      </div>
    </Section>
  )
}
function Threads({ g, open, onClose }: { g: string; open: boolean; onClose: () => void }) {
  const nav = useNavigate(); const [title, setTitle] = useState('')
  const all = useGet<Conversation[]>(open ? '/moi/conversations' : null)
  const create = useSend(() => api<Conversation>('POST', `/groupes/${g}/fils`, { title: title.trim() }), { onSuccess: (c) => nav(`/messages/t/${g}/${c.id}`) })
  const list = all.data?.filter((c) => c.groupId === g && c.type !== 'direct') ?? []
  return (
    <Sheet open={open} onClose={onClose} title="Discussions">
      <div className="pile">
        {all.isPending ? <div className="attente" style={{ height: 64 }} /> : list.length
          ? <Block>{list.map((c) => <Row key={c.id} to={`/messages/t/${g}/${c.id}`} title={c.title} detail={c.lastMessage ? `${c.lastMessage.authorName} : ${c.lastMessage.excerpt}` : 'Pas encore de message'} end={c.unread > 0 && <span className="gr-nonlu" aria-label={plural(c.unread, 'non lu')}>{c.unread}</span>} />)}</Block>
          : <p className="doux">Aucune discussion. Lance la première.</p>}
        <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate() }}>
          <Field label="Nouvelle discussion" placeholder="De quoi on parle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} enterKeyHint="go" required />
          <Button wide type="submit" busy={create.isPending} disabled={!title.trim()}>Lancer la discussion</Button>
        </form>
      </div>
    </Sheet>
  )
}
export function GroupScreen() {
  const { g = '' } = useParams(); const q = useGroup(g); const [threads, setThreads] = useState(false)
  const upcoming = useGet<EventSummary[]>(`/groupes/${g}/evenements?du=${today()}`)
  const polls = useGet<PollSummary[]>(`/groupes/${g}/sondages`)
  const lists = useGet<ListSummary[]>(`/groupes/${g}/listes`)
  const tasks = useGet<Task[]>(`/groupes/${g}/taches`)
  const albums = useGet<AlbumSummary[]>(`/groupes/${g}/albums`)
  const conversations = useGet<Conversation[]>('/moi/conversations')
  const home = useHome()
  const group = q.data
  if (!group) return <Screen title="Groupe" back="/groupes">{q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading height={140} />}</Screen>

  const members = group.members.filter((m) => m.status === 'active')
  const next = upcoming.data?.find((e) => e.status === 'published')
  const open = polls.data?.filter((p) => p.status === 'open') ?? []; const waiting = open.filter((p) => !p.iVoted).length
  const untaken = lists.data?.reduce((n, l) => n + l.untaken, 0) ?? 0
  const todo = tasks.data?.filter((t) => t.status === 'todo' || t.status === 'doing').length ?? 0
  const photos = albums.data?.reduce((n, a) => n + a.count, 0) ?? 0
  const cover = albums.data?.find((a) => a.coverUrl)?.coverUrl
  const balance = home.data?.balances.find((b) => b.groupId === g && b.currency === group.currency)?.netMinor ?? 0
  const unread = conversations.data?.filter((c) => c.groupId === g).reduce((n, c) => n + c.unread, 0) ?? 0

  return (
    <Screen title={group.name} back="/groupes" header={
      <header className="tete sirop gr-tete" style={sirop(group.color)}><Back to="/groupes" /><span className="pousse" />
        <Link className="rond" to={`/g/${g}/reglages`} aria-label="Réglages du groupe"><GearSix size={24} weight="bold" /></Link></header>}>
      <div className="pile-l gr-groupe">
        <div className="sirop gr-hero" style={sirop(group.color)}>
          {group.coverUrl && <img className="gr-couverture" src={group.coverUrl} alt="" />}
          <div className="ligne marge"><h1 className="pousse">{group.name}</h1>{group.emoji && <span className="gr-emoji" aria-hidden="true">{group.emoji}</span>}</div>
          <Link className="gr-bande marge" to={`/g/${g}/membres`} aria-label={`Voir les ${members.length} membres`}>
            <Crowd people={members.slice(0, 6)} avoid={group.color} size={38} />
            <strong>{plural(members.length, 'membre')}</strong>
          </Link>
        </div>
        {members.length === 1 && group.myRole === 'admin' && <div className="marge gr-inviter"><Link className="btn large" to={`/g/${g}/membres?inviter`}><UserPlus size={22} weight="bold" />Faire venir la bande</Link></div>}
        {next && <div className="marge gr-prochain"><h2 className="sr">Prochain événement</h2><EventTicket event={next} hero /></div>}
        <div className="pile-l gr-annexe">
        <nav className="marge gr-tuiles" aria-label="Dans ce groupe">
          <Link className="gr-tuile gr-large gr-comptes" to={`/g/${g}/comptes`}><Wallet size={28} weight="fill" /><span><strong>Comptes</strong>
            <span className="num">{balance > 0 ? `On te doit ${money(balance, group.currency)}` : balance < 0 ? `Tu dois ${money(-balance, group.currency)}` : 'Qui a payé quoi'}</span></span></Link>
          <Link className="gr-tuile gr-haute sirop" style={sirop(group.color)} to={`/g/${g}/sondages`}><ChartBar size={30} weight="fill" /><span><strong>Sondages</strong>
            {waiting ? `${waiting} ${waiting > 1 ? 'attendent' : 'attend'} ton vote` : open.length ? `${open.length} en cours` : 'Demander son avis à la bande'}</span></Link>
          <Link className="gr-tuile" to={`/g/${g}/listes`}><ListChecks size={26} weight="fill" /><span><strong>Listes</strong>{untaken ? `${untaken} à prendre` : 'Qui apporte quoi'}</span></Link>
          <Link className="gr-tuile" to={`/g/${g}/taches`}><CheckSquare size={26} weight="fill" /><span><strong>Tâches</strong>{todo ? `${todo} à faire` : 'Se répartir le boulot'}</span></Link>
          <Link className={`gr-tuile gr-large gr-photos${cover ? ' gr-avec-image' : ''}`} to={`/g/${g}/albums`}>{cover ? <img src={cover} alt="" /> : <Images size={28} weight="fill" />}<span><strong>Photos</strong>{photos ? plural(photos, 'souvenir') : 'Les souvenirs de la bande'}</span></Link>
        </nav>
        <div className="marge"><Block>
          <Row onClick={() => setThreads(true)} chevron icon={<ChatsCircle size={26} weight="fill" />} title="Discussions" detail={unread ? plural(unread, 'message non lu', 'messages non lus') : 'Parler de tout et du reste'} />
          <Row to={`/g/${g}/disponibilites`} icon={<CalendarCheck size={26} weight="fill" />} title="Trouver une date" detail="Voir qui est libre et quand" />
        </Block></div>
        </div>
        <Events g={g} />
      </div>
      <Threads g={g} open={threads} onClose={() => setThreads(false)} />
    </Screen>
  )
}
