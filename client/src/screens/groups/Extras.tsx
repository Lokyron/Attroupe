import { useParams } from 'react-router-dom'
import type { GroupStats, JournalEntry, MemberRef, TrashItem } from '../../../../shared/api.ts'
import { api, useGet, useGroup, useSend } from '../../lib/api.ts'
import { ago, dayLabel, dayOf, money, plural, time } from '../../lib/format.ts'
import { Block, Button, Empty, Failed, Loading, Row, Screen, Section } from '../../ui/kit.tsx'
import { Avatar, colorOf, sirop } from '../../ui/people.tsx'
import './groups.css'

const TYPES: Record<TrashItem['type'], string> = { list: 'Liste', task: 'Tâche', expense: 'Dépense', album: 'Album', poll: 'Sondage', thread: 'Discussion' }

export function JournalScreen() {
  const { g = '' } = useParams(); const q = useGet<JournalEntry[]>(`/groupes/${g}/journal`)
  const days = new Map<string, JournalEntry[]>()
  for (const e of q.data ?? []) days.set(dayOf(e.createdAt), [...(days.get(dayOf(e.createdAt)) ?? []), e])
  return (
    <Screen title="Journal" back={`/g/${g}/reglages`}>
      {q.isPending ? <Loading /> : q.isError && !q.data ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !days.size ? <Empty title="Rien à raconter" text="Les changements du groupe s’inscriront ici." />
          : <div className="pile-l">{[...days].map(([day, list]) => <Section key={day} title={dayLabel(day)}><Block>{list.map((e) => (
            <Row key={e.id} icon={e.actor && <Avatar person={e.actor} size={36} />} title={e.text} detail={`${e.actor ? `${e.actor.displayName}, ` : ''}${time(e.createdAt)}`} />
          ))}</Block></Section>)}</div>}
    </Screen>
  )
}
export function TrashScreen() {
  const { g = '' } = useParams(); const q = useGet<TrashItem[]>(`/groupes/${g}/corbeille`)
  const restore = useSend((i: TrashItem) => api('POST', `/groupes/${g}/corbeille/${i.type}/${i.id}/restauration`), { done: 'Restauré' })
  return (
    <Screen title="Corbeille" back={`/g/${g}/reglages`}>
      {q.isPending ? <Loading /> : q.isError && !q.data ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !q.data?.length ? <Empty title="Corbeille vide" text="Ce qu’on supprime dans le groupe reste ici un moment." />
          : <div className="marge"><Block>{q.data.map((i) => <Row key={i.id} title={i.title} detail={`${TYPES[i.type]}, encore ${plural(i.daysLeft, 'jour')}`}
            end={<Button short look="creux" busy={restore.isPending && restore.variables?.id === i.id} onClick={() => restore.mutate(i)}>Restaurer</Button>} />)}</Block></div>}
    </Screen>
  )
}
function Bars({ rows }: { rows: { member: MemberRef; ratio: number; text: string }[] }) {
  return <ul className="pile">{rows.map((r) => (
    <li key={r.member.id} className="ligne"><Avatar person={r.member} size={40} />
      <span className="pousse"><span className="gr-legende"><strong className="coupe">{r.member.displayName}</strong><span className="num doux">{r.text}</span></span>
        <span className="gr-barre-fond" aria-hidden="true"><span style={{ width: `${Math.max(3, r.ratio * 100)}%`, background: colorOf(r.member) }} /></span></span>
    </li>))}</ul>
}
export function StatsScreen() {
  const { g = '' } = useParams(); const q = useGet<GroupStats>(`/groupes/${g}/stats`); const group = useGroup(g).data
  const s = q.data
  const top = [...(s?.topOrganizers ?? [])].sort((a, b) => b.count - a.count)
  const rate = (a: GroupStats['attendance'][number]) => a.total ? a.yes / a.total : 0
  const present = [...(s?.attendance ?? [])].filter((a) => a.total).sort((a, b) => rate(b) - rate(a))
  return (
    <Screen title="Les chiffres" back={`/g/${g}`}>
      {q.isPending ? <Loading height={140} /> : q.isError && !s ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !s || !s.eventsCount ? <Empty title="Pas encore de chiffres" text="Organisez une première soirée, on comptera ensuite." />
          : <div className="pile-l">
            <div className="marge"><div className="sirop gr-chiffre" style={sirop(group?.color ?? 'pastis')}><strong className="num">{s.eventsCount}</strong><span>{s.eventsCount > 1 ? 'fois que la bande s’est donné rendez-vous' : 'rendez-vous de la bande, et ce n’est qu’un début'}</span></div></div>
            {top.length > 0 && <Section title="Ceux qui lancent les plans"><p className="doux petit gr-sous">{top[0]!.member.displayName} mène la danse. Les autres, à vous de jouer.</p>
              <Bars rows={top.map((t) => ({ member: t.member, ratio: t.count / top[0]!.count, text: plural(t.count, 'plan') }))} /></Section>}
            {present.length > 0 && <Section title="Toujours là"><p className="doux petit gr-sous">{rate(present.at(-1)!) < .5 ? `${present.at(-1)!.member.displayName}, on garde ta chaise au chaud.` : 'Personne ne pose de lapin. Respect.'}</p>
              <Bars rows={present.map((a) => ({ member: a.member, ratio: rate(a), text: `${a.yes} sur ${a.total}` }))} /></Section>}
            {s.totalSpent.length > 0 && <Section title="Dépensé ensemble"><Block>{s.totalSpent.map((t) => <Row key={t.currency} title={<span className="num gr-somme">{money(t.minor, t.currency)}</span>} detail="Et de bons souvenirs avec" />)}</Block></Section>}
          </div>}
    </Screen>
  )
}
