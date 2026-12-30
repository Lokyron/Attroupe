import type { Express, Router } from 'express'
import { requireUser } from '../lib/http.ts'
import { CURRENCIES } from '../lib/argent.ts'
import { albumRoutes } from './albums.ts'
import { depenseRoutes } from './depenses.ts'
import { listeRoutes, myListRoutes } from './listes.ts'
import { mediaRoutes } from './media.ts'
import { filRoutes, meMessageRoutes } from './messages.ts'
import { notificationRoutes } from './notifications.ts'
import { suggestionRoutes } from './suggestions.ts'
import { pushRoutes } from './push.ts'
import { tacheRoutes } from './taches.ts'

// Agrège les modules du domaine ; un fichier par ressource dans ce dossier.
export function publicRoutes(app: Express): void {
  mediaRoutes(app)
}
export function meRoutes(app: Express): void {
  app.get('/api/devises', requireUser, (_req, res) => void res.json(CURRENCIES))
  meMessageRoutes(app); myListRoutes(app); notificationRoutes(app); pushRoutes(app); suggestionRoutes(app)
}
export function groupRoutes(group: Router): void {
  listeRoutes(group); tacheRoutes(group); filRoutes(group); depenseRoutes(group); albumRoutes(group)
}
