import { ClipboardText, DotsThree, Plus } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { List, ListKind } from '../../../../shared/api.ts'
import { api, useSend } from '../../lib/api.ts'
import { Button, Confirm, Empty, Failed, Field, IconButton, Loading, Row, Segmented, Sheet } from '../../ui/kit.tsx'
import { sirop } from '../../ui/people.tsx'
import { GroupScreen } from './bits.tsx'
import { EventChoice, KINDS, ListForm } from './forms.tsx'
import { BurstField, Items, OfflineNote, Progress, useList } from './list-items.tsx'
import { NoteSheet } from './note-import.tsx'
import { ListsPanel } from './panels.tsx'

export function ListsScreen() {
  const { g = '' } = useParams(); const nav = useNavigate(); const [adding, setAdding] = useState(false)
  return <GroupScreen title="Listes" footer={<Button wide onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Nouvelle liste</Button>}>{() => <div className="plan-corps">
    <ListsPanel groupId={g} bare />
    <Sheet open={adding} onClose={() => setAdding(false)} title="Nouvelle liste"><ListForm groupId={g} onDone={(l, note) => nav(`/g/${g}/listes/${l.id}`, { state: { note } })} /></Sheet>
  </div>}</GroupScreen>
}

function EditList({ list, path, onDone }: { list: List; path: string; onDone: () => void }) {
  const [title, setTitle] = useState(list.title); const [kind, setKind] = useState<ListKind>(list.kind); const [event, setEvent] = useState(list.eventId ?? '')
  const save = useSend(() => api('PATCH', path, { title: title.trim(), kind, eventId: event || null }), { done: 'Liste modifiée', refreshes: [`/groupes/${list.groupId}/listes`, `/groupes/${list.groupId}/evenements`, '/moi/listes', '/moi/accueil'], onSuccess: onDone })
  return <form className="plan-form" onSubmit={(e) => { e.preventDefault(); save.mutate() }}><Field label="Nom de la liste" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /><EventChoice groupId={list.groupId} value={event} current={list.eventId ? { id: list.eventId, title: list.eventTitle ?? 'Soirée' } : null} onChange={setEvent} /><Segmented label="Type de liste" value={kind} onChange={setKind} options={KINDS} /><Button type="submit" wide busy={save.isPending} disabled={!title.trim()}>Enregistrer</Button></form>
}
export function ListScreen() {
  const { g = '', l = '' } = useParams(); const nav = useNavigate(); const list = useList(g, l); const data = list.q.data
  const [sheet, setSheet] = useState<'menu' | 'edit' | 'remove' | null>(null); const close = () => setSheet(null)
  // Arrivée depuis « Créer et coller une note » : la feuille s'ouvre une fois, pas à chaque retour.
  const loc = useLocation(); const asked = !!(loc.state as { note?: boolean } | null)?.note; const [note, setNote] = useState<string | null>(asked ? '' : null)
  useEffect(() => { if (asked) nav(loc.pathname, { replace: true, state: null }) }, [asked])
  const remove = useSend(() => api('DELETE', list.path), { done: 'Liste supprimée', refreshes: [`/groupes/${g}/listes`, `/groupes/${g}/evenements`, '/moi/listes', '/moi/accueil'], onSuccess: () => nav(`/g/${g}/listes`, { replace: true }) })
  return (
    <GroupScreen title={data?.title ?? 'Liste'} sub={data?.eventTitle} back={`/g/${g}/listes`} actions={data && <><IconButton label="Coller une note" onClick={() => setNote('')}><ClipboardText size={25} weight="bold" /></IconButton><IconButton label="Options de la liste" onClick={() => setSheet('menu')}><DotsThree size={28} weight="bold" /></IconButton></>}
      footer={data && <BurstField label="Ajouter un article" onAdd={list.add} onNote={setNote} suggest={list.suggest} />}>
      {(group) => <div className="plan-corps">
        {list.q.isPending ? <Loading rows={6} height={60} /> : !data ? <Failed error={list.q.error!} retry={() => void list.q.refetch()} /> : (
          <div className="marge pile" style={sirop(group.color)}>
            <OfflineNote listId={l} />
            {data.total > 0 && <div><strong>{data.done === data.total ? 'Tout est prêt' : `${data.done} sur ${data.total} prêts`}</strong>{data.untaken > 0 && <span className="doux">, {data.untaken} à prendre</span>}<Progress done={data.done} total={data.total} /></div>}
            {data.items.length ? <Items list={list} data={data} /> : <Empty title="Rien sur la liste" text="Écris un article en bas et valide. Le champ reste ouvert pour le suivant." action={<Button look="creux" onClick={() => setNote('')}><ClipboardText size={20} weight="bold" />Coller une note</Button>} />}
          </div>
        )}
        {data && <NoteSheet note={note} items={data.items} onAdd={list.addAll} onClose={() => setNote(null)} />}
        <Sheet open={sheet === 'menu'} onClose={close} title={data?.title ?? ''}><Row title="Modifier" detail={data?.eventId ? 'Nom, type, soirée liée' : 'Nom, type, lier à une soirée'} onClick={() => setSheet('edit')} />{data?.eventId && <Row title="Voir la soirée" to={`/g/${g}/e/${data.eventId}`} />}<Row title={<span className="alerte">Supprimer</span>} onClick={() => setSheet('remove')} /></Sheet>
        <Sheet open={sheet === 'edit'} onClose={close} title="Modifier la liste">{data && <EditList list={data} path={list.path} onDone={close} />}</Sheet>
        <Confirm open={sheet === 'remove'} onClose={close} title="Supprimer cette liste ?" text="Elle part à la corbeille du groupe. Un admin peut la remettre." action="Supprimer la liste" busy={remove.isPending} onConfirm={() => remove.mutate()} />
      </div>}
    </GroupScreen>
  )
}
