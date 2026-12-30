import { Check, DotsThree, Plus, Tilde, X } from '@phosphor-icons/react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { EventDetail, GroupSummary, MemberRef, Poll, PollOption, Presence } from '../../../../shared/api.ts'
import { api, buzz, useGet, useSend } from '../../lib/api.ts'
import { addDays, dayLabel, dayOf, plural, time, today, toInstant } from '../../lib/format.ts'
import { Area, Button, Confirm, Empty, Failed, Field, IconButton, Loading, Row, Select, Sheet, Switch } from '../../ui/kit.tsx'
import { Avatar, sirop } from '../../ui/people.tsx'
import { toast } from '../../ui/toast.tsx'
import { GroupScreen, optimistic, until, useMyRef, useQuick } from './bits.tsx'
import { PollForm, slotOption } from './forms.tsx'
import { PollsPanel } from './panels.tsx'

export function PollsScreen() {
  const { g = '' } = useParams(); const nav = useNavigate(); const [adding, setAdding] = useState(false)
  return <GroupScreen title="Sondages" footer={<Button wide onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Nouveau sondage</Button>}>{(group) => <div className="plan-corps">
    <PollsPanel groupId={g} bare />
    <Sheet open={adding} onClose={() => setAdding(false)} title="Nouveau sondage"><PollForm group={group} onDone={(p) => nav(`/g/${g}/sondages/${p.id}`)} /></Sheet>
  </div>}</GroupScreen>
}

const VOTES = [['yes', 'Oui', Check], ['maybe', 'Peut-être', Tilde], ['no', 'Non', X]] as const
const nameOf = (o: PollOption, short = true) => o.label ?? `${dayLabel(o.startsAt!, short)}${o.allDay ? '' : `, ${time(o.startsAt!)}`}`
const who = (o: PollOption, v: Presence) => o.votes.filter((x) => x.value === v).map((x) => x.member)
/** Même calcul que le serveur : score, puis nombre de oui, puis ordre des options. */
function withVote(p: Poll, optionId: string, me: MemberRef, value: Presence | null): Poll {
  const options = p.options.map((o) => {
    if (o.id !== optionId) return o
    const votes = [...o.votes.filter((v) => v.member.id !== me.id), ...(value ? [{ member: me, value }] : [])]
    return { ...o, votes, myVote: value, score: votes.reduce((n, v) => n + (v.value === 'yes' ? 2 : v.value === 'maybe' ? 1 : 0), 0) }
  })
  const top = [...options].sort((a, b) => b.score - a.score || who(b, 'yes').length - who(a, 'yes').length)[0]
  return { ...p, options, bestOptionId: top?.score ? top.id : null, iVoted: options.some((o) => o.myVote), voterCount: new Set(options.flatMap((o) => o.votes.map((v) => v.member.id))).size }
}
function Option({ option: o, best, poll, group, onVote, onOpen }: { option: PollOption; best: boolean; poll: Poll; group: GroupSummary; onVote: (v: Presence | null) => void; onOpen: () => void }) {
  const yes = who(o, 'yes'), maybe = who(o, 'maybe')
  return (
    <li className={`plan-option${best ? ' sirop' : ''}`} style={best ? sirop(group.color) : undefined}>
      <button type="button" onClick={onOpen}><h3>{nameOf(o)}</h3>
        <span className="bilan">{best && <strong>{poll.status === 'open' ? 'En tête, ' : 'Choix du groupe, '}</strong>}{yes.length} oui{maybe.length ? `, ${maybe.length} peut-être` : ''}</span>
        {yes.length > 0 && <span className="plan-faces" aria-hidden="true">{yes.slice(0, 5).map((m) => <Avatar key={m.id} person={m} size={26} avoid={best ? group.color : undefined} />)}</span>}<span className="sr">Voir qui a voté quoi</span></button>
      {poll.status === 'open' && <div className="plan-vote" role="group" aria-label={`Ton vote pour ${nameOf(o, false)}`}>{VOTES.map(([v, label, Icon]) => <button type="button" key={v} aria-label={label} aria-pressed={o.myVote === v} onClick={() => { buzz(); onVote(o.myVote === v ? null : v) }}><Icon size={22} weight="bold" /></button>)}</div>}
    </li>
  )
}
function AddOption({ poll, path, onDone }: { poll: Poll; path: string; onDone: () => void }) {
  const last = poll.options.at(-1)?.startsAt
  const [label, setLabel] = useState(''); const [day, setDay] = useState(last ? addDays(dayOf(last), 1) : today()); const [hour, setHour] = useState('20:00'); const date = poll.kind === 'date'
  const save = useSend(() => api('POST', `${path}/options`, date ? slotOption({ day, time: hour }) : { label: label.trim() }), { done: 'Option ajoutée', onSuccess: onDone })
  return <form className="plan-form" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
    {date ? <div className="plan-deux"><Field label="Jour" type="date" value={day} onChange={(e) => setDay(e.target.value)} required /><Field label="Heure" type="time" value={hour} onChange={(e) => setHour(e.target.value)} hint="Vide : toute la journée." /></div> : <Field label="Ta proposition" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} required autoComplete="off" />}
    <Button type="submit" wide busy={save.isPending} disabled={date ? !day : !label.trim()}>Ajouter l'option</Button>
  </form>
}
function EditPoll({ poll, path, onDone }: { poll: Poll; path: string; onDone: () => void }) {
  const [title, setTitle] = useState(poll.title); const [description, setDescription] = useState(poll.description ?? ''); const [until, setUntil] = useState(poll.closesAt ? dayOf(poll.closesAt) : ''); const [open, setOpen] = useState(poll.allowMemberOptions)
  const save = useSend(() => api('PATCH', path, { title: title.trim(), description: description.trim() || null, closesAt: until ? toInstant(until, '23:59') : null, allowMemberOptions: open }), { done: 'Sondage modifié', onSuccess: onDone })
  return <form className="plan-form" onSubmit={(e) => { e.preventDefault(); save.mutate() }}><Field label="Question" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /><Area label="Précisions" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /><Field label="Dernier jour pour voter" type="date" value={until} onChange={(e) => setUntil(e.target.value)} /><Switch label="Chacun peut ajouter une option" checked={open} onChange={setOpen} /><Button type="submit" wide busy={save.isPending} disabled={!title.trim()}>Enregistrer</Button></form>
}
function Convert({ poll, path, onDone }: { poll: Poll; path: string; onDone: (e: EventDetail) => void }) {
  const [id, setId] = useState(poll.bestOptionId ?? poll.options[0]?.id ?? ''); const yes = who(poll.options.find((o) => o.id === id) ?? poll.options[0]!, 'yes')
  const go = useSend(() => api<EventDetail>('POST', `${path}/conversion`, { optionId: id }), { done: 'Soirée créée', onSuccess: onDone })
  return <div className="plan-form"><Select label="Date retenue" value={id} onChange={setId} options={poll.options.map((o) => ({ value: o.id, label: `${nameOf(o, false)} (${who(o, 'yes').length} oui)` }))} /><p className="doux">{yes.length ? `${yes.map((m) => m.displayName).join(', ')} ${yes.length > 1 ? 'seront inscrits' : 'sera inscrit'} d'office. ` : ''}Le sondage se ferme et le groupe est prévenu.</p><Button wide busy={go.isPending} onClick={() => go.mutate()}>Créer la soirée</Button></div>
}

export function PollScreen() {
  const { g = '', s = '' } = useParams(); const path = `/groupes/${g}/sondages/${s}`; const nav = useNavigate(); const q = useGet<Poll>(path); const p = q.data; const me = useMyRef(g); const quick = useQuick()
  const [sheet, setSheet] = useState<'menu' | 'add' | 'edit' | 'convert' | 'remove' | null>(null); const [openId, setOpenId] = useState<string | null>(null); const close = () => setSheet(null)
  const status = useSend((v: 'open' | 'closed') => api<Poll>('PATCH', path, { status: v }), { onSuccess: (_, v) => { close(); toast(v === 'closed' ? 'Votes clos' : 'Votes rouverts') } })
  const remove = useSend(() => api('DELETE', path), { done: 'Sondage supprimé', refreshes: [`/groupes/${g}/sondages`, '/moi/accueil'], onSuccess: () => nav(`/g/${g}/sondages`, { replace: true }) })
  const drop = useSend((id: string) => api('DELETE', `${path}/options/${id}`), { done: 'Option retirée', onSuccess: () => setOpenId(null) })
  const vote = (o: PollOption, value: Presence | null) => quick(() => optimistic<Poll>(path, (d) => withVote(d, o.id, me, value), () => api('PUT', `${path}/options/${o.id}/mon-vote`, { value }), `/groupes/${g}/sondages`))
  const open = p?.status === 'open'; const canAdd = !!p && open && (p.allowMemberOptions || p.canEdit); const opened = p?.options.find((o) => o.id === openId)
  const convertible = !!p && p.kind === 'date' && p.canEdit && (open || p.status === 'closed')
  const footer = !p ? undefined : p.eventId ? <Button wide onClick={() => nav(`/g/${g}/e/${p.eventId}`)}>Voir la soirée</Button> : convertible && p.bestOptionId ? <Button wide onClick={() => setSheet('convert')}>En faire une soirée</Button> : canAdd ? <Button wide look="creux" onClick={() => setSheet('add')}><Plus size={20} weight="bold" />Ajouter une option</Button> : undefined
  return (
    <GroupScreen title={p?.title ?? 'Sondage'} back={`/g/${g}/sondages`} footer={footer} actions={p?.canEdit && <IconButton label="Options du sondage" onClick={() => setSheet('menu')}><DotsThree size={28} weight="bold" /></IconButton>}>
      {(group) => <div className="plan-corps">
        {q.isPending ? <Loading rows={4} /> : !p ? <Failed error={q.error!} retry={() => void q.refetch()} /> : <div className="marge pile">
          <h2>{p.title}</h2>
          {p.description && <p className="plan-texte">{p.description}</p>}
          <p className="doux">{p.status === 'converted' ? 'La date est fixée.' : p.status !== 'open' ? 'Les votes sont clos.' : p.closesAt ? `Vote ouvert ${until(p.closesAt)}.` : 'Un toucher vote, un deuxième retire ton vote.'} Proposé par {p.author.displayName}, {p.voterCount ? plural(p.voterCount, 'votant') : 'aucun vote'}.</p>
          {p.options.length ? <ul className="bloc">{p.options.map((o) => <Option key={o.id} option={o} best={o.id === p.bestOptionId} poll={p} group={group} onVote={(v) => vote(o, v)} onOpen={() => setOpenId(o.id)} />)}</ul> : <Empty title="Aucune option" text="Ajoute la première." />}
          {canAdd && convertible && p.bestOptionId && <Button look="creux" onClick={() => setSheet('add')}><Plus size={20} weight="bold" />Ajouter une option</Button>}
          <Sheet open={sheet === 'menu'} onClose={close} title="Ce sondage">
            {canAdd && <Row title="Ajouter une option" onClick={() => setSheet('add')} />}<Row title="Modifier" onClick={() => setSheet('edit')} />
            {open && <Row title="Clore les votes" onClick={() => status.mutate('closed')} />}{p.status === 'closed' && <Row title="Rouvrir les votes" onClick={() => status.mutate('open')} />}
            {convertible && <Row title="En faire une soirée" onClick={() => setSheet('convert')} />}<Row title={<span className="alerte">Supprimer</span>} onClick={() => setSheet('remove')} />
          </Sheet>
          <Sheet open={sheet === 'add'} onClose={close} title="Ajouter une option"><AddOption poll={p} path={path} onDone={close} /></Sheet>
          <Sheet open={sheet === 'edit'} onClose={close} title="Modifier le sondage"><EditPoll poll={p} path={path} onDone={close} /></Sheet>
          <Sheet open={sheet === 'convert'} onClose={close} title="En faire une soirée"><Convert poll={p} path={path} onDone={(e) => nav(`/g/${g}/e/${e.id}`)} /></Sheet>
          <Confirm open={sheet === 'remove'} onClose={close} title="Supprimer ce sondage ?" text="Il part à la corbeille du groupe avec ses votes. Un admin peut le remettre." action="Supprimer le sondage" busy={remove.isPending} onConfirm={() => remove.mutate()} />
          <Sheet open={!!opened} onClose={() => setOpenId(null)} title={opened ? nameOf(opened, false) : ''}>{opened && <div className="pile">
            {!opened.votes.length && <p className="doux">Personne n'a encore voté ici.</p>}
            {VOTES.map(([v, label]) => { const l = who(opened, v); return l.length ? <div key={v} className="pile"><h3>{label}</h3><div className="plan-gens">{l.map((m) => <span key={m.id}><Avatar person={m} size={32} />{m.displayName}</span>)}</div></div> : null })}
            {canAdd && p.options.length > 2 && <Button wide look="danger" busy={drop.isPending} onClick={() => drop.mutate(opened.id)}>Retirer cette option</Button>}
          </div>}</Sheet>
        </div>}
      </div>}
    </GroupScreen>
  )
}
