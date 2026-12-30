import type { Express, Router } from 'express'
// Agrège les modules du domaine ; un fichier par ressource dans ce dossier.
import { homeRoutes } from './accueil.ts'
import { calendarSourceRoutes } from './agenda-sources.ts'
import { agendaRoutes, availabilityRoutes } from './agenda.ts'
import { authRoutes } from './auth.ts'
import { googleRoutes } from './google.ts'
import { eventRoutes, myEventRoutes } from './evenements.ts'
import { groupResourceRoutes, myGroupRoutes } from './groupes.ts'
import { calendarFeedRoutes, icalPublicRoutes } from './ical.ts'
import { invitationPublicRoutes, invitationRoutes, myInvitationRoutes } from './invitations.ts'
import { accountRoutes } from './moi.ts'
import { pollRoutes } from './sondages.ts'

export function publicRoutes(app: Express): void {
  authRoutes(app); googleRoutes(app); invitationPublicRoutes(app); icalPublicRoutes(app)
}
export function meRoutes(app: Express): void {
  accountRoutes(app); myGroupRoutes(app); myInvitationRoutes(app); myEventRoutes(app)
  agendaRoutes(app); calendarSourceRoutes(app); calendarFeedRoutes(app); homeRoutes(app)
}
export function groupRoutes(group: Router): void {
  groupResourceRoutes(group); invitationRoutes(group); eventRoutes(group); availabilityRoutes(group); pollRoutes(group)
}
