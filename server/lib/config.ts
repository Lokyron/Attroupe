import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dataDir = resolve(process.env.ATTROUPE_DATA_DIR ?? 'data')
mkdirSync(join(dataDir, 'files'), { recursive: true })

/** Le secret est tiré au premier démarrage et gardé dans le volume : rien à configurer pour essayer. */
function secret(): Buffer {
  if (process.env.ATTROUPE_SECRET) return Buffer.from(process.env.ATTROUPE_SECRET)
  const path = join(dataDir, 'secret')
  if (!existsSync(path)) writeFileSync(path, randomBytes(48).toString('base64'), { mode: 0o600 })
  return Buffer.from(readFileSync(path, 'utf8'))
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dataDir,
  filesDir: join(dataDir, 'files'),
  baseUrl: (process.env.ATTROUPE_BASE_URL ?? 'http://localhost:3080').replace(/\/$/, ''),
  secret: secret(),
  brevoKey: process.env.ATTROUPE_BREVO_API_KEY || null,
  mailFrom: process.env.ATTROUPE_MAIL_FROM || null,
  brevoList: process.env.ATTROUPE_BREVO_LISTE?.trim() || null,
  googleId: (process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CLIENT_ID) || null,
  googleSecret: process.env.GOOGLE_CLIENT_SECRET || null,
  trustProxy: process.env.ATTROUPE_TRUST_PROXY === '1',
  ticketsPerDay: Math.max(1, Number(process.env.ATTROUPE_DEMANDES_PAR_JOUR) || 10),
  immichAllowPrivate: process.env.ATTROUPE_IMMICH_ALLOW_PRIVATE === '1',
}
