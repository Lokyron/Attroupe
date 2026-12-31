import { Archive, ArrowCounterClockwise, NotePencil, PencilSimple, Trash } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import type { Contact, Conversation, GroupSummary } from '../../../../shared/api.ts'
import { api, useGet, useMyself, useSend } from '../../lib/api.ts'
import { ago, plural } from '../../lib/format.ts'
import { Block, Button, Confirm, Empty, Failed, Field, IconButton, Loading, Row, Screen, Segmented, Sheet } from '../../ui/kit.tsx'
import { Avatar, sirop } from '../../ui/people.tsx'
import { Thread } from './thread.tsx'

type Filtre = 'tout' | 'event' | 'free' | 'direct'
const useConversations = () => useGet<Conversation[]>('/moi/conversations')
const pathOf = (c: Conversation) => (c.type === 'direct' ? `/messages/d/${c.id}` : `/messages/t/${c.groupId}/${c.id}`)
const GroupMark = ({ group }: { group?: GroupSummary }) =>
  <span className="sh-marque sirop" style={sirop(group?.color ?? 'menthe')} aria-hidden="true">{group?.emoji ?? group?.name.charAt(0).toUpperCase() ?? ''}</span>

export function MessagesPage() {
  const me = useMyself(); const q = useConversations()
  const [filtre, setFiltre] = useState<Filtre>(() => (sessionStorage.getItem('sh-filtre') as Filtre | null) ?? 'tout')
  const [showArchived, setShowArchived] = useState(false)
  const [writing, setWriting] = useState(false)
  const visible = (q.data ?? []).filter((c) => (filtre === 'tout' || c.type === filtre) && (c.type !== 'event' || c.lastMessage)) // une soirée muette n'encombre pas la liste
  const archivedCount = visible.filter((c) => c.archived).length
  const shown = visible.filter((c) => (showArchived ? c.archived : !c.archived))
  return (
    <Screen title="Messages" big tabs className="sh-messages"
      footer={<Button onClick={() => setWriting(true)}><NotePencil size={22} weight="bold" />Écrire</Button>}>
      <div className="pile">
        <div className="marge">
          <Segmented<Filtre> label="Filtrer les conversations" value={filtre} onChange={(v) => { setFiltre(v); sessionStorage.setItem('sh-filtre', v) }}
            options={[{ value: 'tout', label: 'Tout' }, { value: 'event', label: 'Soirées' }, { value: 'free', label: 'Groupes' }, { value: 'direct', label: 'Privés' }]} />
        </div>
        {showArchived && (
          <div className="marge ligne">
            <Button short look="creux" onClick={() => setShowArchived(false)}>Retour aux discussions</Button>
            <span className="petit doux">{plural(archivedCount, 'archivée')}</span>
          </div>
        )}
        {q.isError && !q.data ? <Failed error={q.error} retry={() => void q.refetch()} />
          : !q.data ? <Loading rows={6} height={68} />
            : !shown.length ? (
              showArchived
                ? <Empty title="Aucune discussion archivée" text="Les discussions que tu archives apparaissent ici." action={<Button look="creux" onClick={() => setShowArchived(false)}>Retour aux discussions</Button>} />
                : archivedCount > 0
                  ? <Empty title="Tout est archivé" text="Aucune discussion active dans ce filtre." action={<Button look="creux" onClick={() => setShowArchived(true)}>Voir les archivées ({archivedCount})</Button>} />
                  : <Empty title="Aucune conversation" text="Lance la discussion avec quelqu’un ou avec un groupe." action={<Button look="creux" onClick={() => setWriting(true)}>Écrire un message</Button>} />
            )
              : (
                <>
                  <ul className="sh-convs">
                    {shown.map((c) => {
                      const group = me.groups.find((g) => g.id === c.groupId)
                      return (
                        <li key={`${c.type}${c.id}`}>
                          <NavLink to={pathOf(c)} className={`sh-conv${c.unread ? ' sh-nonlu' : ''}`}>
                            {c.type === 'direct' ? <Avatar person={{ displayName: c.title, avatarUrl: c.avatarUrl }} size={52} /> : <GroupMark group={group} />}
                            <span className="pousse">
                              <span className="ligne"><strong className="coupe pousse">{c.title}</strong><time className="petit" dateTime={c.activityAt}>{ago(c.activityAt)}</time></span>
                              <span className="ligne">
                                <span className="coupe pousse sh-extrait">{c.lastMessage ? (c.type === 'direct' ? c.lastMessage.excerpt : `${c.lastMessage.authorName} : ${c.lastMessage.excerpt}`) : 'Pas encore de message'}</span>
                                {c.unread > 0 && <span className="sh-puce" aria-label={`${c.unread} non lus`}>{c.unread > 99 ? '99+' : c.unread}</span>}
                              </span>
                              {group && <span className="petit doux coupe sh-groupe-nom">{group.name}</span>}
                            </span>
                          </NavLink>
                        </li>
                      )
                    })}
                  </ul>
                  {!showArchived && archivedCount > 0 && (
                    <div className="marge">
                      <Block>
                        <Row icon={<Archive size={20} weight="bold" className="doux" />} title="Discussions archivées" end={<span className="petit doux">{archivedCount}</span>} onClick={() => setShowArchived(true)} chevron />
                      </Block>
                    </div>
                  )}
                </>
              )}
      </div>
      <NewConversation open={writing} onClose={() => setWriting(false)} />
    </Screen>
  )
}

function NewConversation({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMyself(); const nav = useNavigate()
  const [kind, setKind] = useState<'direct' | 'fil'>('direct')
  const [group, setGroup] = useState<string>(me.groups[0]?.id ?? '')
  const [title, setTitle] = useState(''); const [search, setSearch] = useState('')
  const contacts = useGet<Contact[]>(open ? '/moi/conversations/contacts' : null)
  const go = (c: Conversation) => { onClose(); setTitle(''); nav(pathOf(c)) }
  const direct = useSend((userId: string) => api<Conversation>('POST', '/moi/conversations/direct', { userId }), { refreshes: ['/moi/conversations'], onSuccess: go })
  const thread = useSend(() => api<Conversation>('POST', `/groupes/${group}/fils`, { title: title.trim() }), { done: 'Fil créé', refreshes: ['/moi/conversations'], onSuccess: go })
  const found = (contacts.data ?? []).filter((c) => c.displayName.toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr')))
  return (
    <Sheet open={open} onClose={onClose} title="Nouvelle conversation">
      <div className="pile">
        <Segmented label="Type de conversation" value={kind} onChange={setKind} options={[{ value: 'direct', label: 'En privé' }, { value: 'fil', label: 'Fil de groupe' }]} />
        {kind === 'direct' ? (
          contacts.isError ? <Failed error={contacts.error} retry={() => void contacts.refetch()} />
            : !contacts.data ? <Loading height={60} />
              : !contacts.data.length ? <Empty title="Personne à qui écrire" text="Rejoins ou crée un groupe pour discuter avec tes potes." />
                : (
                  <>
                    <input className="saisie" type="search" aria-label="Chercher quelqu’un" placeholder="Chercher un prénom" enterKeyHint="search" value={search} onChange={(e) => setSearch(e.target.value)} />
                    <div className="bloc sh-creux">
                      {found.map((c) => (
                        <button type="button" className="rang" key={c.userId} disabled={direct.isPending} onClick={() => direct.mutate(c.userId)}>
                          <Avatar person={c} size={44} /><span className="pousse"><strong>{c.displayName}</strong><span className="detail coupe">{c.groupNames.join(', ')}</span></span>
                        </button>
                      ))}
                      {!found.length && <p className="rang doux">Personne à ce nom.</p>}
                    </div>
                  </>
                )
        ) : !me.groups.length ? <Empty title="Pas encore de groupe" text="Crée un groupe pour ouvrir un fil." />
          : (
            <form className="pile" onSubmit={(e) => { e.preventDefault(); if (title.trim()) thread.mutate() }}>
              <div className="sh-choix" role="group" aria-label="Groupe">
                {me.groups.map((g) => <button type="button" key={g.id} className="pastille" aria-pressed={g.id === group} onClick={() => setGroup(g.id)}>{g.emoji} {g.name}</button>)}
              </div>
              <Field label="Sujet du fil" value={title} maxLength={120} enterKeyHint="go" onChange={(e) => setTitle(e.target.value)} />
              <Button type="submit" wide busy={thread.isPending} disabled={!title.trim() || !group}>Créer le fil</Button>
            </form>
          )}
      </div>
    </Sheet>
  )
}

export function ThreadPage() {
  const { g = '', fil = '' } = useParams(); const nav = useNavigate()
  const me = useMyself(); const q = useConversations()
  const c = q.data?.find((x) => x.id === fil)
  const group = me.groups.find((x) => x.id === g)
  const [menu, setMenu] = useState(false); const [erase, setErase] = useState(false); const [name, setName] = useState('')
  const rename = useSend(() => api('PATCH', `/groupes/${g}/fils/${fil}`, { title: name.trim() }), { done: 'Fil renommé', refreshes: ['/moi/conversations'], onSuccess: () => setMenu(false) })
  const remove = useSend(() => api('DELETE', `/groupes/${g}/fils/${fil}`), { done: 'Fil supprimé', onSuccess: () => nav('/messages', { replace: true }) })
  const archive = useSend((archived: boolean) => api('PUT', `/groupes/${g}/fils/${fil}/archive`, { archived }), {
    done: c?.archived ? 'Discussion désarchivée' : 'Discussion archivée', refreshes: ['/moi/conversations'],
    onSuccess: () => { setMenu(false); if (!c?.archived) nav('/messages', { replace: true }) },
  })
  const label = <><strong className="coupe">{c?.title ?? 'Discussion'}</strong>{group && <span className="coupe">{group.emoji} {group.name}</span>}</>
  return (
    <Screen back="/messages" className={`sh-page sh-s-${group?.color ?? 'menthe'}`}
      actions={c && <IconButton label={c.archived ? 'Désarchiver la discussion' : 'Archiver la discussion'} disabled={archive.isPending} onClick={() => archive.mutate(!c.archived)}>{c.archived ? <ArrowCounterClockwise size={22} weight="bold" /> : <Archive size={22} weight="bold" />}</IconButton>}
      title={c?.type === 'event' && c.eventId
        ? <Link className="sh-titre" to={`/g/${g}/e/${c.eventId}`} aria-label={`${c.title}, ouvrir la soirée`}>{label}</Link>
        : c?.type === 'free'
          ? <button type="button" className="sh-titre" aria-label={`${c.title}, renommer ou supprimer le fil`} onClick={() => { setName(c.title); setMenu(true) }}>{label}</button>
          : <span className="sh-titre">{label}</span>}>
      <Thread key={fil} groupId={g} base={`/groupes/${g}/fils/${fil}/messages`} />
      <Sheet open={menu} onClose={() => setMenu(false)} title="Ce fil">
        <form className="pile" onSubmit={(e) => { e.preventDefault(); if (name.trim()) rename.mutate() }}>
          <Field label="Sujet du fil" value={name} maxLength={120} enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
          <Button type="submit" wide busy={rename.isPending} disabled={!name.trim()}><PencilSimple size={20} weight="bold" />Renommer</Button>
          {c && <Button wide look="creux" busy={archive.isPending} onClick={() => archive.mutate(!c.archived)}>{c.archived ? <ArrowCounterClockwise size={20} weight="bold" /> : <Archive size={20} weight="bold" />}{c.archived ? 'Désarchiver le fil' : 'Archiver le fil'}</Button>}
          <Button wide look="danger" onClick={() => { setMenu(false); setErase(true) }}><Trash size={20} weight="bold" />Supprimer le fil</Button>
        </form>
      </Sheet>
      <Confirm open={erase} onClose={() => setErase(false)} title="Supprimer ce fil ?" text="Ses messages disparaissent pour tout le groupe. Un admin peut le restaurer depuis la corbeille." action="Supprimer le fil" busy={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSettled: () => setErase(false) })} />
    </Screen>
  )
}

export function DirectPage() {
  const { conv = '' } = useParams(); const nav = useNavigate(); const q = useConversations()
  const c = q.data?.find((x) => x.id === conv)
  const archive = useSend((archived: boolean) => api('PUT', `/moi/conversations/direct/${conv}/archive`, { archived }), {
    done: c?.archived ? 'Discussion désarchivée' : 'Discussion archivée', refreshes: ['/moi/conversations'],
    onSuccess: () => { if (!c?.archived) nav('/messages', { replace: true }) },
  })
  return (
    <Screen back="/messages" className="sh-page"
      actions={c && <IconButton label={c.archived ? 'Désarchiver la discussion' : 'Archiver la discussion'} disabled={archive.isPending} onClick={() => archive.mutate(!c.archived)}>{c.archived ? <ArrowCounterClockwise size={22} weight="bold" /> : <Archive size={22} weight="bold" />}</IconButton>}
      title={<span className="sh-titre sh-direct">{c && <Avatar person={{ displayName: c.title, avatarUrl: c.avatarUrl }} size={34} />}<strong className="coupe">{c?.title ?? 'Conversation'}</strong></span>}>
      <Thread key={conv} groupId={null} base={`/moi/conversations/direct/${conv}/messages`} />
    </Screen>
  )
}
