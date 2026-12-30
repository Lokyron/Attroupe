import { useInfiniteQuery } from '@tanstack/react-query'
import { GearSix } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { InvitationReceived, Notification } from '../../../../shared/api.ts'
import { api, useGet, useMyself, useSend, type ApiFailure } from '../../lib/api.ts'
import { ago, dayLabel, dayOf } from '../../lib/format.ts'
import { Block, Button, Empty, Failed, Loading, Screen, Section, Segmented } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'
import { Symbol } from '../../ui/logo.tsx'
import { InvitationCard } from './parts.tsx'

export function InvitationsScreen() {
  const q = useGet<InvitationReceived[]>('/moi/invitations'); const me = useMyself()
  return (
    <Screen title="Invitations" back="/groupes">
      {q.isPending ? <Loading height={140} /> : q.isError && !q.data ? <Failed error={q.error} retry={() => void q.refetch()} />
        : q.data?.length ? <div className="pile marge">{q.data.map((i) => <InvitationCard key={i.id} inv={i} />)}</div>
          : <Empty title="Aucune invitation" text={`Donne ton pseudo, ${me.username}, à qui veut t’inviter.`} action={<Link className="btn" to="/groupes">Voir mes groupes</Link>} />}
    </Screen>
  )
}
interface Page { notifications: Notification[]; unread: number; nextBefore: string | null }
export function NotificationsScreen() {
  const nav = useNavigate(); const [filter, setFilter] = useState<'non_lues' | 'toutes'>('non_lues')
  const q = useInfiniteQuery<Page, ApiFailure, { pages: Page[] }, string[], string | null>({
    queryKey: ['moi', 'notifications', filter], initialPageParam: null, getNextPageParam: (p) => p.nextBefore,
    queryFn: ({ pageParam }) => api('GET', `/moi/notifications?filtre=${filter}${pageParam ? `&avant=${encodeURIComponent(pageParam)}` : ''}`),
  })
  const read = useSend((id: string | undefined) => api('POST', '/moi/notifications/lecture', id ? { id } : {}), { refreshes: ['/moi'] })
  const all = q.data?.pages.flatMap((p) => p.notifications) ?? []
  const days = new Map<string, Notification[]>()
  for (const n of all) days.set(dayOf(n.createdAt), [...(days.get(dayOf(n.createdAt)) ?? []), n])
  const open = (n: Notification) => {
    if (!n.read) read.mutate(n.id)
    if (n.link.startsWith('/') && !n.link.startsWith('//')) nav(n.link)
  }
  return (
    <Screen title="Notifications" back="/" actions={<Link className="rond" to="/moi/notifications" aria-label="Réglages des notifications"><GearSix size={24} weight="bold" /></Link>}
      footer={(q.data?.pages[0]?.unread ?? 0) > 0 && <Button wide busy={read.isPending && read.variables === undefined} onClick={() => read.mutate(undefined)}>Tout marquer comme lu</Button>}>
      <div className="pile-l">
        <div className="marge"><Segmented label="Filtre" value={filter} onChange={setFilter} options={[{ value: 'non_lues', label: 'Non lues' }, { value: 'toutes', label: 'Toutes' }]} /></div>
        {q.isPending ? <Loading /> : q.isError && !q.data ? <Failed error={q.error} retry={() => void q.refetch()} />
          : !all.length ? <Empty title="Tout est lu" text={filter === 'non_lues' ? 'Rien de neuf. Tu peux relire les anciennes.' : 'Les nouvelles de tes groupes arriveront ici.'} action={filter === 'non_lues' ? <Button look="creux" onClick={() => setFilter('toutes')}>Voir toutes les notifications</Button> : undefined} />
            : [...days].map(([day, list]) => <Section key={day} title={dayLabel(day)}><Block>{list.map((n) => (
              <button type="button" key={n.id} className={`rang${n.read ? '' : ' gr-neuve'}`} onClick={() => open(n)}>
                {n.actor ? <Avatar person={n.actor} /> : <Symbol size={40} />}
                <span className="pousse"><strong>{n.title}</strong><span className="detail">{n.body}</span><span className="detail">{ago(n.createdAt)}</span></span>
                {!n.read && <span className="gr-point" role="img" aria-label="Non lue" />}
              </button>))}</Block></Section>)}
        {q.hasNextPage && <div className="marge"><Button wide look="creux" busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Voir les plus anciennes</Button></div>}
      </div>
    </Screen>
  )
}
