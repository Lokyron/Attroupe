// Contrat partagé entre le serveur et le client. Toute réponse JSON suit ces types.
// Instants : ISO 8601 UTC ("2026-12-31T19:00:00.000Z"). Jours : "AAAA-MM-JJ".
// Montants : entiers en unités mineures (centimes), toujours avec leur devise.

import type { Priority, TicketKind } from './demandes.ts'

export type Id = string
export type Presence = 'yes' | 'maybe' | 'no'

export type Role = 'admin' | 'member'
export type Visibility = 'none' | 'busy' | 'details'
export type Sirop = 'menthe' | 'grenadine' | 'pastis' | 'curacao' | 'peche' | 'cassis'
export const SIROPS: Sirop[] = ['menthe', 'grenadine', 'pastis', 'curacao', 'peche', 'cassis']

export interface ApiError { error: { code: string; message: string; details?: unknown } }

// ---------- Comptes
export interface Me {
  id: Id; email: string; username: string; displayName: string
  avatarUrl: string | null; birthday: string | null; timeZone: string
  emailVerified: boolean; emailService: 'active' | 'off'
  agendaVisibility: Visibility; crossLinksVisible: boolean
  groups: GroupSummary[]
  pendingInvitations: number; unreadNotifications: number; unreadMessages: number
}
export interface Session { id: Id; label: string; createdAt: string; lastSeenAt: string; current: boolean }

// ---------- Groupes
export interface GroupSummary {
  id: Id; name: string; emoji: string | null; color: Sirop; coverUrl: string | null
  currency: string; timeZone: string; memberCount: number
  myRole: Role; myMembershipId: Id
}
export interface Member {
  id: Id // identifiant d'appartenance (membership), propre au groupe
  userId: Id; displayName: string; avatarUrl: string | null
  role: Role; status: 'active' | 'left' | 'removed'; joinedAt: string; birthday: string | null
}
export interface Group extends GroupSummary { members: Member[]; immichConnected: boolean }
/** Référence courte vers un membre, embarquée dans les autres objets. */
export interface MemberRef { id: Id; userId: Id; displayName: string; avatarUrl: string | null; former: boolean }

export interface InvitationSent {
  id: Id; kind: 'email' | 'username' | 'link'; target: string | null; role: Role
  status: 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired'
  url: string | null // seulement kind = 'link' (partageable, affichable en QR)
  createdAt: string; expiresAt: string
}
export interface InvitationReceived {
  id: Id; groupName: string; groupEmoji: string | null; groupColor: Sirop
  invitedBy: string; memberCount: number; message: string | null; createdAt: string
}
export interface InvitationPreview { groupName: string; groupEmoji: string | null; groupColor: Sirop; invitedBy: string; memberCount: number }

/** Tout ce que l'accueil affiche, tous groupes confondus. */
export interface Home {
  nextEvents: EventSummary[]          // 10 prochains, non annulés
  toBring: { item: ListItem; listId: Id; listTitle: string; groupId: Id; eventTitle: string | null }[]
  myTasks: Task[]
  openPolls: PollSummary[]            // ouverts où je n'ai pas encore voté
  balances: { groupId: Id; currency: string; netMinor: number }[] // > 0 : on me doit
  birthdays: { groupId: Id; member: MemberRef; date: string }[]   // 30 prochains jours
  memories: { groupId: Id; album: AlbumSummary; yearsAgo: number }[]
}
export interface GroupStats {
  eventsCount: number
  topOrganizers: { member: MemberRef; count: number }[]
  attendance: { member: MemberRef; yes: number; total: number }[]
  totalSpent: { currency: string; minor: number }[]
}

// ---------- Événements
export interface EventSummary {
  id: Id; groupId: Id; title: string; startsAt: string; endsAt: string | null
  allDay: boolean; timeZone: string; locationName: string | null
  status: 'published' | 'cancelled'
  author: MemberRef // qui l'a créé : « Mon anniv » ne dit pas de qui
  going: MemberRef[]; maybeCount: number; noCount: number; expected: number // oui + invités
  myPresence: Presence | null
}
export interface Attendance { member: MemberRef; status: Presence; guests: number; comment: string | null }
export interface EventDetail extends EventSummary {
  description: string | null; locationAddress: string | null; arrivalNote: string | null
  capacity: number | null; currency: string
  host: MemberRef | null; organizers: MemberRef[]
  attendances: Attendance[]; noAnswer: MemberRef[]
  canEdit: boolean; threadId: Id; closed: boolean
  counts: { lists: number; itemsTotal: number; itemsDone: number; tasksOpen: number; expenses: number; albums: number; unread: number }
}
export interface EventInput {
  title: string; startsAt: string; endsAt?: string | null; allDay?: boolean; timeZone?: string
  description?: string | null; locationName?: string | null; locationAddress?: string | null
  arrivalNote?: string | null; hostMembershipId?: Id | null; capacity?: number | null; currency?: string
}

// ---------- Agenda personnel
export interface PersonalEvent {
  id: Id; title: string; description: string | null; locationName: string | null
  startsAt: string; endsAt: string | null; allDay: boolean; sourceId: Id | null
}
export interface PersonalEventInput { title: string; startsAt: string; endsAt?: string | null; allDay?: boolean; description?: string | null; locationName?: string | null }
export interface Conflict { kind: 'group' | 'personal'; title: string; startsAt: string; endsAt: string | null; groupId: Id | null }
/** Créneau d'un membre vu par le groupe ; title = null quand il est seulement « occupé ». */
export interface BusySlot { member: MemberRef; startsAt: string; endsAt: string; allDay: boolean; title: string | null }
export interface Availability { slots: BusySlot[]; days: { day: string; free: MemberRef[]; busy: MemberRef[] }[] }
export interface CalendarSource { id: Id; label: string; host: string; status: 'ok' | 'error' | 'disabled'; lastSyncAt: string | null; eventCount: number; error: string | null }
export interface CalendarFeed { id: Id; label: string; groupId: Id | null; includePersonal: boolean; createdAt: string; lastUsedAt: string | null }
export interface CalendarFeedCreated extends CalendarFeed { url: string; webcalUrl: string }

// ---------- Sondages
export interface PollOption {
  id: Id; label: string | null; startsAt: string | null; endsAt: string | null; allDay: boolean
  votes: { member: MemberRef; value: Presence }[]; myVote: Presence | null
  score: number // oui = 2, peut-être = 1
}
export interface PollSummary {
  id: Id; groupId: Id; kind: 'date' | 'choice'; title: string
  status: 'open' | 'closed' | 'converted' | 'cancelled'; closesAt: string | null
  optionCount: number; voterCount: number; iVoted: boolean; leader: string | null; createdAt: string
}
export interface Poll extends PollSummary {
  description: string | null; allowMemberOptions: boolean; author: MemberRef
  canEdit: boolean; options: PollOption[]; bestOptionId: Id | null; eventId: Id | null
}
export interface PollInput {
  kind: 'date' | 'choice'; title: string; description?: string | null; closesAt?: string | null
  allowMemberOptions?: boolean; options: PollOptionInput[]
}
export interface PollOptionInput { label?: string; startsAt?: string; endsAt?: string | null; allDay?: boolean }

// ---------- Listes et tâches
export type ListKind = 'courses' | 'affaires' | 'taches'
export interface ListItem { id: Id; label: string; quantity: string | null; takenBy: MemberRef | null; done: boolean; position: number }
/** `over` : tout est fait, ou l'événement est passé ou annulé. */
export interface ListSummary { id: Id; groupId: Id; eventId: Id | null; eventTitle: string | null; eventStartsAt: string | null; over: boolean; title: string; kind: ListKind; total: number; done: number; untaken: number }
/** Article déjà utilisé dans le groupe, et combien de fois. */
export interface KnownItem { label: string; uses: number }
export interface List extends ListSummary { items: ListItem[] }
export interface Task {
  id: Id; groupId: Id; eventId: Id | null; eventTitle: string | null; title: string; details: string | null
  assignee: MemberRef | null; author: MemberRef; dueAt: string | null; status: 'todo' | 'doing' | 'done' | 'dropped'
}

// ---------- Messages
export interface Reaction { emoji: string; count: number; mine: boolean }
export interface Attachment { id: Id; name: string; mime: string; size: number; url: string; isImage: boolean }
export interface Message {
  id: Id; author: MemberRef; mine: boolean; body: string // vide si supprimé
  createdAt: string; editedAt: string | null; deleted: boolean
  replyTo: { id: Id; authorName: string; excerpt: string } | null
  reactions: Reaction[]; attachments: Attachment[]
}
export interface MessagePage { messages: Message[]; nextBefore: string | null; lastReadAt: string | null } // du plus ancien au plus récent
export interface Conversation {
  type: 'event' | 'free' | 'direct'
  id: Id // fil ou conversation directe
  groupId: Id | null; eventId: Id | null; title: string; avatarUrl: string | null
  lastMessage: { authorName: string; excerpt: string; createdAt: string } | null
  unread: number; archived: boolean; activityAt: string
}
export interface Contact { userId: Id; displayName: string; avatarUrl: string | null; groupNames: string[] }

// ---------- Dépenses
export interface Currency { code: string; name: string; symbol: string; exponent: number }
/** Taux de référence de la BCE. `day` : jour de publication. Null si aucun taux officiel n'est disponible. */
export interface OfficialRate { ratePpm: number | null; day: string | null }
export type SplitMode = 'equal' | 'weights' | 'exact'
export interface Expense {
  id: Id; groupId: Id; eventId: Id | null; eventTitle: string | null; label: string; spentOn: string
  payer: MemberRef; amountMinor: number; currency: string
  targetCurrency: string; ratePpm: number; amountTargetMinor: number
  splitMode: SplitMode; shares: { member: MemberRef; weight: number; shareMinor: number; shareTargetMinor: number }[]
  note: string | null; canEdit: boolean; createdAt: string
}
export interface ExpenseInput {
  label: string; amountMinor: number; currency: string; ratePpm?: number // obligatoire si devise différente
  payerMembershipId: Id; spentOn: string; eventId?: Id | null; note?: string | null
  splitMode: SplitMode
  shares: { membershipId: Id; weight?: number; shareMinor?: number }[]
}
export interface Balances {
  byCurrency: {
    currency: string; totalMinor: number
    members: { member: MemberRef; paidMinor: number; owedMinor: number; netMinor: number }[]
    transfers: { from: MemberRef; to: MemberRef; amountMinor: number }[]
  }[]
  closed: boolean; closedAt: string | null
}
export interface Settlement {
  id: Id; eventId: Id | null; from: MemberRef; to: MemberRef; amountMinor: number; currency: string
  settledOn: string; note: string | null; confirmed: boolean; canConfirm: boolean; canCancel: boolean
}

// ---------- Photos
export interface AlbumSummary { id: Id; groupId: Id; eventId: Id | null; title: string; count: number; coverUrl: string | null; date: string }
export interface Photo { id: Id; kind: 'photo' | 'video'; thumbUrl: string; url: string; width: number | null; height: number | null; takenAt: string | null; addedBy: MemberRef; canDelete: boolean }
export interface Album extends AlbumSummary { photos: Photo[] }
export interface ImmichState { connected: boolean; url: string | null; status: 'ok' | 'error' | null }

// ---------- Notifications, journal, corbeille
export type NotificationKind =
  | 'invitation_received' | 'event_created' | 'event_updated' | 'event_cancelled' | 'attendance_changed'
  | 'poll_created' | 'poll_converted' | 'list_changed' | 'task_assigned' | 'message_posted'
  | 'member_joined' | 'direct_message_posted' | 'reaction_added' | 'expense_created' | 'settlement_created' | 'photos_added' | 'ticket_updated'
export interface Notification {
  id: Id; kind: NotificationKind; title: string; body: string; groupId: Id | null; groupName: string | null
  link: string // chemin du client, ex. /g/<groupe>/e/<événement>
  read: boolean; createdAt: string; actor: { displayName: string; avatarUrl: string | null } | null
}
export interface NotificationPrefs {
  global: { emailMode: 'instant' | 'daily' | 'off'; mutedKinds: NotificationKind[] }
  groups: { groupId: Id; emailMode: 'instant' | 'daily' | 'off' | null; mutedKinds: NotificationKind[] | null }[] // null : hérite
}
export interface JournalEntry { id: Id; actor: MemberRef | null; text: string; createdAt: string }
export interface TrashItem { type: 'list' | 'task' | 'expense' | 'album' | 'poll' | 'thread'; id: Id; title: string; deletedAt: string; daysLeft: number }
export interface Acquaintances {
  people: { userId: Id; displayName: string; avatarUrl: string | null; groupIds: Id[] }[]
  links: { a: Id; b: Id }[] // se connaissent par un groupe dont je ne fais pas partie
}

/** Signal temps réel (SSE) : jamais de contenu, le client recharge. */
export interface LiveSignal { topic: 'event' | 'poll' | 'list' | 'task' | 'thread' | 'expense' | 'album' | 'group'; id: Id; parentId?: Id; groupId?: Id } // groupId : présent sur /moi/temps-reel

// ---------- Suggestions à l'administrateur
export interface TicketFile { id: Id; url: string }
export interface TicketPost { id: Id; fromAdmin: boolean; /** Note vue seulement par les administrateurs. */ private: boolean; by: string | null; body: string; files: TicketFile[]; createdAt: string }
/** Vue par la personne : ni priorité, ni notes, ni responsable. */
export interface Ticket { id: Id; number: number; kind: TicketKind; title: string; state: string; closed: boolean; /** On attend sa réponse. */ waiting: boolean; createdAt: string; updatedAt: string }
export interface TicketDetail extends Ticket { body: string; context: string | null; files: TicketFile[]; thread: TicketPost[]; /** Chemin à montrer ; vide si la demande finit autrement. */ steps: string[]; at: number; toCheck: boolean; merged: boolean }
export interface TicketHome { left: number; perDay: number; rows: Ticket[] }

// ---------- Administration de la plateforme : des totaux, jamais l'intérieur d'un groupe
export interface AdminMe { id: Id; email: string; twoFactor: boolean; recoveryLeft: number }
export interface AdminPerson { id: Id; email: string; twoFactor: boolean; createdAt: string; /** Lien d'accès pas encore utilisé. */ invited: 'pending' | 'expired' | null; me: boolean }
export interface AdminLive { users: number; screens: number; newTickets: number }
export interface StatSeries { key: string; label: string; total: number; period: number; previous: number; values: number[] }
export interface AdminStats {
  days: string[]; measuredSince: string | null; series: StatSeries[]; actives: number[]; peaks: number[]
  last24: { at: string; users: number }[]; hours: number[]; adoption: { label: string; groups: number }[]
  accounts: { total: number; active1: number; active7: number; active30: number; stickiness: number | null; returning: number | null; suspended: number; inTrash: number; verified: number | null; google: number | null; withGroup: number | null; withPush: number | null }
  groups: { total: number; active: number; inTrash: number; averageSize: number | null; sizes: { label: string; count: number }[] }
  devices: { label: string; count: number }[]
  engagement: { notificationsRead: number | null; invitationsAccepted: number | null; itemsDone: number | null; tasksDone: number | null }
  system: { databaseBytes: number; filesBytes: number; files: number; freeBytes: number; memoryBytes: number; errors: number; startedAt: string }
  online: { users: number; screens: number }; generatedAt: string
}
export interface AdminPage<T> { total: number; pageSize: number; rows: T[] }
export interface AdminAccount { id: Id; name: string; username: string; email: string; createdAt: string; lastSeenAt: string | null; suspendedAt: string | null; google: boolean; verified: boolean; groups: number }
export interface AdminGroup { id: Id; name: string; members: number; createdAt: string; lastActivityAt: string | null }
export interface AdminTrash {
  tickets: { id: Id; number: number; title: string; deletedAt: string; daysLeft: number }[]
  accounts: { id: Id; name: string; email: string; by: 'user' | 'admin'; deletedAt: string; daysLeft: number }[]
  groups: { id: Id; name: string; members: number; deletedAt: string; daysLeft: number }[]
}
export interface AdminTicket {
  id: Id; number: number; kind: TicketKind; step: string; priority: Priority; title: string; /** null : ouverte par un administrateur. */ author: string | null; openedBy: string | null
  assignee: { id: Id; email: string } | null; waiting: boolean; /** La personne attend une réponse. */ unanswered: boolean; closed: boolean; archived: boolean; duplicates: number; duplicateOf: number | null; createdAt: string; updatedAt: string
}
export interface AdminTicketDetail extends AdminTicket { body: string; context: string | null; files: TicketFile[]; thread: TicketPost[]; linked: { id: Id; number: number; title: string }[]; history: { id: Id; who: string; text: string; createdAt: string }[] }
export interface AdminLogEntry { id: Id; login: string; text: string; createdAt: string }
export interface AdminAnnouncementPreset { id: string; label: string; subject: string; text: string; html: string }
export interface AdminAnnouncementInfo { recipients: number; configured: boolean; adminEmail: string; presets: AdminAnnouncementPreset[] }
export interface AdminAnnouncementResult { mode: 'test' | 'all'; total: number; sent: number; failed: number }
