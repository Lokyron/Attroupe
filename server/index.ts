import { app } from './app.ts'
import { config } from './lib/config.ts'
import { db } from './lib/db.ts'
import { startJobs } from './lib/jobs.ts'
import { flushAll } from './lib/lots.ts'
import { syncContacts } from './routes/comptes.ts'

const server = app.listen(config.port, () => console.log(`Attroupe écoute sur le port ${config.port}`))
startJobs()
syncContacts().catch((e) => console.error('[liste Brevo]', e.message))
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { 
  const wait = flushAll() ? 2000 : 0 // le temps que les dernières notifications partent
  server.closeAllConnections(); server.close(() => setTimeout(() => { db.close(); process.exit(0) }, wait))
 })
