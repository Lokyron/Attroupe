import type { Express, Router } from 'express'
import { z } from 'zod'
import { CODES, CURRENCIES } from '../lib/argent.ts'
import { parse, requireUser, zDay } from '../lib/http.ts'
import { officialRate } from '../lib/taux.ts'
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
  app.get('/api/taux', requireUser, async (req, res) => {
    const q = parse(z.object({ de: z.enum(CODES), vers: z.enum(CODES), jour: zDay }), req.query)
    res.json((await officialRate(q.de, q.vers, q.jour)) ?? { ratePpm: null, day: null })
  })
  meMessageRoutes(app); myListRoutes(app); notificationRoutes(app); pushRoutes(app); suggestionRoutes(app)
}
export function groupRoutes(group: Router): void {
  listeRoutes(group); tacheRoutes(group); filRoutes(group); depenseRoutes(group); albumRoutes(group)
}
