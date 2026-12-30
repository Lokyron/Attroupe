import type { RouteList } from '../App.tsx'
import { AgendaScreen } from './plan/agenda.tsx'
import { AvailabilityScreen } from './plan/availability.tsx'
import { EventScreen } from './plan/event.tsx'
import { ListScreen, ListsScreen } from './plan/lists.tsx'
import { PersonalAgendaScreen } from './plan/personal.tsx'
import { PollScreen, PollsScreen } from './plan/polls.tsx'
import { TasksScreen } from './plan/tasks.tsx'

export const planRoutes: RouteList = [
  ['/agenda', AgendaScreen], ['/moi/agenda-perso', PersonalAgendaScreen], ['/g/:g/e/:e', EventScreen],
  ['/g/:g/sondages', PollsScreen], ['/g/:g/sondages/:s', PollScreen], ['/g/:g/disponibilites', AvailabilityScreen],
  ['/g/:g/listes', ListsScreen], ['/g/:g/listes/:l', ListScreen], ['/g/:g/taches', TasksScreen],
]
