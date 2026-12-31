import { ChatCircleText, Check, DotsThree, MapPin, Minus, Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type { Attendance, EventDetail, MemberRef, Presence } from '../../../../shared/api.ts'
import { api, buzz, useGet, useGroup, useSend } from '../../lib/api.ts'
import { plural } from '../../lib/format.ts'
import { Area, Block, Button, Failed, IconButton, Loading, Row, Sheet, Switch } from '../../ui/kit.tsx'
import { Avatar, Crowd, sirop } from '../../ui/people.tsx'
import { AlbumsPanel, ExpensesPanel, ThreadView } from '../share/panels.tsx'
import { GroupScreen, longWhen, mapsLink, optimistic, useMyRef, useQuick } from './bits.tsx'
import { EventForm } from './forms.tsx'
import { ListsPanel } from './panels.tsx'
import { TasksPanel } from './tasks.tsx'

const VIEWS = ['infos', 'apporte', 'comptes', 'discussion', 'photos'] as const
type Answer = { status: Presence; guests?: number; comment?: string | null }
function withAnswer(e: EventDetail, me: MemberRef, a: Answer): EventDetail {
  const old = e.attendances.find((x) => x.member.id === me.id)
  const mine: Attendance = { member: me, status: a.status, guests: a.guests ?? old?.guests ?? 0, comment: a.comment === undefined ? old?.comment ?? null : a.comment }
  const attendances = old ? e.attendances.map((x) => (x === old ? mine : x)) : [...e.attendances, mine]; const by = (s: Presence) => attendances.filter((x) => x.status === s)
  return { ...e, attendances, myPresence: a.status, noAnswer: e.noAnswer.filter((m) => m.id !== me.id), going: by('yes').map((x) => x.member), maybeCount: by('maybe').length, noCount: by('no').length, expected: by('yes').reduce((n, x) => n + 1 + x.guests, 0) }
}
const ANSWERS: [Presence, string][] = [['yes', 'Je viens'], ['maybe', 'Peut-être'], ['no', 'Pas là']]
function PresenceBar({ mine, onAnswer, onMore }: { mine?: Attendance; onAnswer: (s: Presence) => void; onMore: () => void }) {
  const extra = mine && [mine.status === 'yes' && mine.guests > 0 && `Avec ${plural(mine.guests, 'invité')}`, mine.comment && `« ${mine.comment} »`].filter(Boolean).join(', ')
  return (
    <>
      <div className="plan-presence" role="group" aria-label="Ta réponse">{ANSWERS.map(([s, label]) => <button type="button" key={s} className={s === 'yes' ? 'oui' : ''} aria-pressed={mine?.status === s} onClick={() => onAnswer(s)}>{mine?.status === s && <Check size={18} weight="bold" />}{label}</button>)}</div>
      {mine && <button type="button" className="plan-mot" onClick={onMore}><ChatCircleText size={20} weight="bold" /><span className="coupe">{extra || (mine.status === 'yes' ? 'Invités et petit mot' : 'Laisser un petit mot')}</span></button>}
    </>
  )
}
function AnswerSheet({ mine, onSave }: { mine: Attendance; onSave: (a: Answer) => void }) {
  const [guests, setGuests] = useState(mine.guests); const [comment, setComment] = useState(mine.comment ?? '')
  return (
    <form className="plan-form" onSubmit={(e) => { e.preventDefault(); onSave({ status: mine.status, guests, comment: comment.trim() || null }) }}>
      {mine.status === 'yes' && <div className="champ"><span>Combien de personnes tu amènes</span><div className="plan-pas"><IconButton label="Un de moins" disabled={guests === 0} onClick={() => setGuests(guests - 1)}><Minus size={22} weight="bold" /></IconButton><output aria-live="polite">{guests}</output><IconButton label="Un de plus" disabled={guests === 20} onClick={() => setGuests(guests + 1)}><Plus size={22} weight="bold" /></IconButton></div></div>}
      <Area label="Petit mot" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} placeholder="J'arrive vers 21 h" />
      <Button type="submit" wide>Enregistrer</Button>
    </form>
  )
}
function Answers({ e }: { e: EventDetail }) {
  return (
    <section className="marge pile"><h2>Les réponses</h2>
      {ANSWERS.map(([s]) => { const l = e.attendances.filter((a) => a.status === s); const title = { yes: 'Viennent', maybe: 'Peut-être', no: 'Pas là' }[s]
        return l.length ? <div key={s} className="pile" style={{ gap: 6 }}><h3>{title}, {l.length}</h3><Block>{l.map((a) => <Row key={a.member.id} icon={<Avatar person={a.member} />} title={a.member.displayName} detail={a.comment} end={a.status === 'yes' && a.guests > 0 ? <strong className="num" aria-label={`avec ${plural(a.guests, 'invité')}`}>+{a.guests}</strong> : undefined} />)}</Block></div> : null })}
      {e.noAnswer.length > 0 && <div className="pile"><h3>Sans réponse, {e.noAnswer.length}</h3><div className="plan-gens doux">{e.noAnswer.map((m) => <span key={m.id}><Avatar person={m} size={30} />{m.displayName}</span>)}</div></div>}
    </section>
  )
}
function Organizers({ e, path }: { e: EventDetail; path: string }) {
  const group = useGroup(e.groupId); const quick = useQuick()
  const toggle = (m: MemberRef, on: boolean) => quick(() => optimistic<EventDetail>(path, (d) => ({ ...d, organizers: on ? [...d.organizers, m] : d.organizers.filter((o) => o.id !== m.id) }), () => api(on ? 'POST' : 'DELETE', `${path}/organisateurs/${m.id}`)))
  if (group.isPending) return <Loading rows={3} height={60} />
  if (group.isError) return <Failed error={group.error} retry={() => void group.refetch()} />
  const members = group.data.members.filter((m) => m.status === 'active' && m.id !== e.author.id)
  return <div className="plan-form"><p className="doux">Ils peuvent modifier la soirée, l'annuler et clore les comptes. {e.author.displayName} l'a créée et le peut toujours.</p><div>{members.length ? members.map((m) => <Switch key={m.id} label={m.displayName} checked={e.organizers.some((o) => o.id === m.id)} onChange={(on) => toggle({ id: m.id, userId: m.userId, displayName: m.displayName, avatarUrl: m.avatarUrl, former: false }, on)} />) : <p>Il n'y a personne d'autre dans le groupe.</p>}</div></div>
}

/** Au montage seulement : amène la rubrique ouverte par un lien direct sous les yeux. */
const centerCurrent = (nav: HTMLElement | null) => nav?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' })

export function EventScreen() {
  const { g = '', e: id = '' } = useParams(); const path = `/groupes/${g}/evenements/${id}`; const q = useGet<EventDetail>(path); const e = q.data; const me = useMyRef(g); const quick = useQuick()
  const [params, setParams] = useSearchParams(); const view = VIEWS.find((v) => v === params.get('vue')) ?? 'infos'
  const [sheet, setSheet] = useState<'menu' | 'edit' | 'orga' | 'cancel' | 'answer' | null>(null); const close = () => setSheet(null); const [jumps, setJumps] = useState(0)
  const cancel = useSend(() => api('DELETE', path), { done: 'Soirée annulée', onSuccess: close })
  const off = e?.status === 'cancelled'; const mine = e?.attendances.find((a) => a.member.id === me.id)
  const answer = (a: Answer) => { buzz(a.status === 'yes' ? 30 : 12); if (a.status === 'yes') setJumps((n) => n + 1); quick(() => optimistic<EventDetail>(path, (d) => withAnswer(d, me, a), () => api('PUT', `${path}/ma-presence`, a), `/groupes/${g}/evenements`, '/moi/evenements')) }
  const show = (v: string) => { const p = new URLSearchParams(params); if (v === 'infos') p.delete('vue'); else p.set('vue', v); setParams(p, { replace: true }) }
  const c = e?.counts; const tabs: [string, string, React.ReactNode?][] = [['infos', 'Infos'], ['apporte', 'Qui apporte quoi', c && c.itemsTotal > 0 && <span className="plan-nb">{c.itemsDone}/{c.itemsTotal}</span>], ['comptes', 'Comptes', !!c?.expenses && <span className="plan-nb">{c.expenses}</span>], ['discussion', 'Discussion', !!c?.unread && view !== 'discussion' && <span className="plan-nb neuf" aria-label={`${c.unread} non lus`}>{c.unread}</span>], ['photos', 'Photos']]
  const place = e?.locationAddress ?? e?.locationName; const guests = e ? e.expected - e.going.length : 0
  const infos = view === 'infos'
  return (
    <GroupScreen title={e?.title ?? 'Soirée'} quiet={!!e && infos} sub={e && !infos ? longWhen(e) : undefined} className={view === 'discussion' ? 'plan-fil' : undefined}
      actions={e?.canEdit && !off && <IconButton label="Organiser" onClick={() => setSheet('menu')}><DotsThree size={28} weight="bold" /></IconButton>}
      footer={e && infos && !off ? <PresenceBar mine={mine} onAnswer={(status) => answer({ status })} onMore={() => setSheet('answer')} /> : undefined}>
      {(group) => q.isPending ? <div className="plan-corps"><Loading rows={4} /></div> : !e ? <Failed error={q.error!} retry={() => void q.refetch()} /> : <>
        {infos && <div className={`plan-affiche sirop${off ? ' annule' : ''} ${jumps ? (jumps % 2 ? 'plan-saut-a' : 'plan-saut-b') : ''}`} style={sirop(group.color)}>
          {off && <p className="marque">Annulé</p>}
          <h1>{e.title}</h1><p className="quand">{longWhen(e)}</p>
          {place && <a className="plan-lien" href={mapsLink(place)} target="_blank" rel="noreferrer"><MapPin size={20} weight="fill" />{e.locationName ?? e.locationAddress}<span className="sr">, ouvrir le plan</span></a>}
          {!off && <Crowd people={e.going} size={46} max={6} more={guests} avoid={group.color} label={e.going.length ? `${e.expected} attendus : ${e.going.map((p) => p.displayName).join(', ')}${guests ? ` et ${plural(guests, 'invité')}` : ''}` : 'Personne pour le moment'} />}
        </div>}
        <nav ref={centerCurrent} className="glisse plan-onglets" aria-label="Rubriques de la soirée">{tabs.map(([v, label, n]) => <button type="button" key={v} className="pastille" aria-current={view === v ? 'page' : undefined} onClick={(ev) => { ev.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); show(v) }}>{label}{n}</button>)}</nav>
        {infos && <div className="pile-l plan-infos" style={{ paddingTop: 10 }}>
          <section className="marge pile">
            <h2>{off ? "Cette soirée n'aura pas lieu" : e.expected ? `${plural(e.expected, 'personne attendue', 'personnes attendues')}${e.capacity ? ` pour ${e.capacity} places` : ''}` : 'Personne pour le moment'}</h2>
            {!off && e.capacity !== null && e.expected >= e.capacity && <p className="plan-note">{e.expected > e.capacity ? "Il y a plus de monde que de places. Vois avec l'organisation." : "C'est complet. Tu peux quand même répondre."}</p>}
            {e.description && <p className="plan-texte">{e.description}</p>}
          </section>
          <div className="marge"><Block>
            {e.locationAddress && <a className="rang" href={mapsLink(e.locationAddress)} target="_blank" rel="noreferrer"><span className="pousse"><strong>{e.locationAddress}</strong><span className="detail">Voir sur la carte</span></span><MapPin size={22} weight="fill" /></a>}
            {e.arrivalNote && <Row title="Pour arriver" detail={<span className="plan-texte">{e.arrivalNote}</span>} />}
            {e.host && <Row icon={<Avatar person={e.host} />} title={e.host.displayName} detail="Reçoit" />}
            <Row icon={<Avatar person={e.author} />} title={[e.author, ...e.organizers.filter((o) => o.id !== e.author.id)].map((o) => o.displayName).join(', ')} detail={e.organizers.some((o) => o.id !== e.author.id) ? 'Organisent' : 'Organise'} />
          </Block></div>
          <Answers e={e} />
        </div>}
        {view === 'apporte' && <div className="pile-l" style={{ paddingTop: 10 }}><ListsPanel groupId={g} eventId={id} /><TasksPanel groupId={g} eventId={id} /></div>}
        {view === 'comptes' && <div style={{ paddingTop: 10 }}><ExpensesPanel groupId={g} eventId={id} canClose={e.canEdit} /></div>}
        {view === 'photos' && <div style={{ paddingTop: 10 }}><AlbumsPanel groupId={g} eventId={id} /></div>}
        {view === 'discussion' && <div className="plan-plein"><ThreadView groupId={g} threadId={e.threadId} /></div>}

        <Sheet open={sheet === 'menu'} onClose={close} title="Organiser"><Row title="Modifier la soirée" onClick={() => setSheet('edit')} /><Row title="Co-organisateurs" detail={e.organizers.map((o) => o.displayName).join(', ') || 'Personne pour le moment'} onClick={() => setSheet('orga')} /><Row title={<span className="alerte">Annuler la soirée</span>} onClick={() => setSheet('cancel')} /></Sheet>
        <Sheet open={sheet === 'edit'} onClose={close} title="Modifier la soirée"><EventForm group={group} event={e} onDone={close} /></Sheet>
        <Sheet open={sheet === 'orga'} onClose={close} title="Co-organisateurs"><Organizers e={e} path={path} /></Sheet>
        <Sheet open={sheet === 'answer' && !!mine} onClose={close} title={mine?.status === 'yes' ? 'Invités et petit mot' : 'Petit mot'}>{mine && <AnswerSheet mine={mine} onSave={(a) => { close(); answer(a) }} />}</Sheet>
        <Sheet open={sheet === 'cancel'} onClose={close} title="Annuler la soirée ?"><div className="pile"><p className="doux">Tous ceux qui ont répondu oui ou peut-être sont prévenus. Une soirée annulée ne se rouvre pas.</p><Button wide busy={cancel.isPending} onClick={() => cancel.mutate()}>Annuler la soirée</Button><Button wide look="creux" onClick={close}>La garder</Button></div></Sheet>
      </>}
    </GroupScreen>
  )
}
