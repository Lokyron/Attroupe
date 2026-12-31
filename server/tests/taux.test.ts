import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-taux-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
const { app } = await import('../app.ts')
const { insert, now, uid } = await import('../lib/db.ts')
const { hash, newToken } = await import('../lib/crypto.ts')

// Fausse BCE : aucun appel ne sort.
const XML = `<Envelope><Cube>
<Cube time="2026-12-31"><Cube currency="USD" rate="1.25"/><Cube currency="JPY" rate="160"/></Cube>
<Cube time="2026-12-24"><Cube currency="USD" rate="1.6"/><Cube currency="JPY" rate="200"/></Cube></Cube></Envelope>`
const real = globalThis.fetch
let calls = 0, broken = true
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  if (!String(url).includes('ecb.europa.eu')) return real(url, init)
  calls++
  return broken ? new Response('', { status: 503 }) : new Response(XML)
}) as typeof fetch

const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const base = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { globalThis.fetch = real; server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
const id = uid(), token = newToken()
insert('users', { id, email: 'a@exemple.test', username: 'a', password_hash: 'x', display_name: 'A', created_at: now() })
insert('sessions', { id: uid(), user_id: id, token_hash: hash(token), label: 'test', created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() })
const ask = async (de: string, vers: string, jour: string) => { const r = await real(`${base}/api/taux?de=${de}&vers=${vers}&jour=${jour}`, { headers: { cookie: `attroupe=${token}` } }); return { status: r.status, body: await r.json() as any } }

test('taux officiel : panne, jour publié, week-end, devises croisées, absences', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  assert.equal((await real(`${base}/api/taux?de=USD&vers=EUR&jour=2026-12-31`)).status, 401)
  assert.deepEqual((await ask('USD', 'EUR', '2026-12-31')).body, { ratePpm: null, day: null })
  broken = false
  await ask('USD', 'EUR', '2026-12-31')
  assert.equal(calls, 1, 'après une panne, on attend avant de redemander')
  t.mock.timers.tick(300_001)
  const same = await Promise.all([ask('USD', 'EUR', '2026-12-31'), ask('USD', 'EUR', '2026-12-31')])
  assert.deepEqual(same.map((x) => x.body), Array(2).fill({ ratePpm: 800_000, day: '2026-12-31' }))
  assert.equal(calls, 2, 'un seul téléchargement pour des demandes simultanées')
  assert.deepEqual((await ask('EUR', 'USD', '2026-12-27')).body, { ratePpm: 1_600_000, day: '2026-12-24' })
  assert.deepEqual((await ask('JPY', 'USD', '2026-12-31')).body, { ratePpm: 7_813, day: '2026-12-31' })
  assert.equal((await ask('MAD', 'EUR', '2026-12-31')).body.ratePpm, null)
  assert.equal((await ask('USD', 'EUR', '2026-01-01')).body.ratePpm, null)
  assert.equal((await ask('ABC', 'EUR', '2026-12-31')).status, 400)
  assert.equal((await ask('USD', 'EUR', 'hier')).status, 400)
  broken = true; t.mock.timers.tick(3_600_001)
  assert.equal((await ask('USD', 'EUR', '2026-12-31')).body.ratePpm, 800_000, 'pendant une panne, le dernier taux connu sert encore')
  assert.equal(calls, 3)
})
