import type { RouteList } from '../App.tsx'
import { ConnectionsScreen } from './groups/Connections.tsx'
import { JournalScreen, StatsScreen, TrashScreen } from './groups/Extras.tsx'
import { GroupScreen } from './groups/Group.tsx'
import { GroupsScreen } from './groups/Groups.tsx'
import { HomeScreen } from './groups/Home.tsx'
import { InvitationsScreen, NotificationsScreen } from './groups/Inbox.tsx'
import { MembersScreen } from './groups/Members.tsx'
import { ProfileScreen } from './groups/Profile.tsx'
import { PrefsScreen } from './groups/ProfilePrefs.tsx'
import { SecurityScreen } from './groups/Security.tsx'
import { SuggestionScreen, SuggestionsScreen } from './groups/Suggestions.tsx'
import { SettingsScreen } from './groups/Settings.tsx'

export const groupRoutes: RouteList = [
  ['/', HomeScreen], ['/groupes', GroupsScreen], ['/invitations', InvitationsScreen], ['/notifications', NotificationsScreen],
  ['/connaissances', ConnectionsScreen], ['/moi', ProfileScreen], ['/moi/notifications', PrefsScreen], ['/moi/securite', SecurityScreen], ['/moi/suggestions', SuggestionsScreen], ['/moi/suggestions/:id', SuggestionScreen],
  ['/g/:g', GroupScreen], ['/g/:g/membres', MembersScreen], ['/g/:g/reglages', SettingsScreen],
  ['/g/:g/journal', JournalScreen], ['/g/:g/corbeille', TrashScreen], ['/g/:g/stats', StatsScreen],
]
