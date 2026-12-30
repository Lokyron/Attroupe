/** Panneaux du lot partage, intégrés dans la page d'un événement. Sans `eventId` : tout le groupe. */
import './share.css'
import { AlbumsList } from './albums.tsx'
import { Accounts } from './expenses.tsx'
import { Thread } from './thread.tsx'

export const ExpensesPanel = ({ groupId, eventId, canClose }: { groupId: string; eventId?: string; canClose?: boolean }) =>
  <Accounts key={`${groupId}/${eventId ?? ''}`} groupId={groupId} eventId={eventId} canClose={canClose} embedded />
export const AlbumsPanel = ({ groupId, eventId }: { groupId: string; eventId?: string }) => <AlbumsList groupId={groupId} eventId={eventId} embedded />
/** Occupe toute la hauteur disponible, avec sa zone de saisie en bas. */
export const ThreadView = ({ groupId, threadId }: { groupId: string; threadId: string }) =>
  <Thread key={threadId} groupId={groupId} base={`/groupes/${groupId}/fils/${threadId}/messages`} />
