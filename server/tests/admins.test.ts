// Comptes administrateurs : e-mail, double authentification, invitations.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-adm-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
const { app } = await import('../app.ts')
const { all, get, insert, now, run, uid } = await import('../lib/db.ts')
const { hashPassword } = await import('../lib/crypto.ts')
const { codeAt, stepAt } = await import('../lib/totp.ts')
const { clearThrottle } = await import('../lib/http.ts')
const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const origin = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
const PASS = 'mot-de-passe-de-test', MAIL = 'chef@exemple.test'
const id = uid(); insert('admins', { id, login: MAIL, password_hash: await hashPassword(PASS), created_at: now() })
async function call(cookie: string, method: string, url: string, body?: unknown) {
  const r = await fetch(`${origin}/api/admin${url}`, { method, headers: { origin, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await r.json() as any, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' }
}
const login = (code?: string, email = MAIL, password = PASS) => call('', 'POST', '/connexion', { email, password, ...(code ? { code } : {}) })
const fresh = () => run("UPDATE admins SET totp_step = '0' WHERE id = ?", id) // comme si 30 s étaient passées
const chef = (await login()).cookie; let secret = ''

test('codes conformes à la norme (RFC 6238)', () => {
  const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  for (const [t, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) assert.equal(codeAt(key, stepAt(t * 1000)), code)
})
test('activer : mot de passe, puis code ; les autres appareils sont déconnectés', async () => {
  const other = (await login()).cookie
  assert.equal((await call(chef, 'POST', '/2fa', { current: 'faux' })).status, 403)
  const start = await call(chef, 'POST', '/2fa', { current: PASS }); secret = start.body.secret; assert.match(start.body.url, /^otpauth:\/\/totp\/Attroupe%20admin%3Achef%40exemple\.test\?secret=[A-Z2-7]{32}&/)
  assert.equal((await login()).status, 200) // pas encore active tant que le code n'est pas confirmé
  assert.equal((await call(chef, 'POST', '/2fa/activation', { code: '000000' === codeAt(secret, stepAt()) ? '111111' : '000000' })).status, 403)
  const done = await call(chef, 'POST', '/2fa/activation', { code: codeAt(secret, stepAt()) }); assert.equal(done.body.codes.length, 10)
  assert.equal((await call(other, 'GET', '/session')).status, 401); assert.deepEqual((({ twoFactor, recoveryLeft }) => [twoFactor, recoveryLeft])((await call(chef, 'GET', '/session')).body), [true, 10])
  const row = get('SELECT * FROM admins WHERE id = ?', id)!; assert.ok(!JSON.stringify(row).includes(secret) && !JSON.stringify(row).includes(done.body.codes[0]))
  for (const u of ['/session', '/admins', '/historique']) assert.ok(!/totp|recovery_|password|invite_/.test(JSON.stringify((await call(chef, 'GET', u)).body)), u)
  // Code de secours : une seule fois
  assert.equal((await login(done.body.codes[0].toUpperCase())).status, 200); assert.equal((await login(done.body.codes[0])).status, 403)
  assert.equal((await call(chef, 'GET', '/session')).body.recoveryLeft, 9)
})
test('se connecter : code exigé, jamais deux fois le même, essais limités', async () => {
  const no = await login(); assert.deepEqual([no.status, no.body.error.code, no.cookie], [401, 'code.requis', ''])
  assert.equal((await login(undefined, MAIL, 'faux')).body.error.code, 'identifiants.refuses')
  fresh(); const code = codeAt(secret, stepAt()); assert.equal((await login(code)).status, 200); assert.equal((await login(code)).status, 403)
  fresh(); assert.equal((await login(codeAt(secret, stepAt() - 4))).status, 403)
  clearThrottle(`admin-code:${id}`); for (let i = 0; i < 10; i++) { await login('zzzzz-zzzzz'); for (const ip of ['::ffff:127.0.0.1', '::1', '127.0.0.1']) clearThrottle(`admin:${ip}`) }
  fresh(); assert.equal((await login(codeAt(secret, stepAt()))).status, 429); clearThrottle(`admin-code:${id}`); clearThrottle('admin:tous')
})
test('ajouter un administrateur, lien à usage unique, puis retirer', async () => {
  assert.equal((await call(chef, 'POST', '/admins', { email: 'lou@exemple.test', current: 'faux' })).status, 403); assert.equal((await call(chef, 'POST', '/admins', { email: 'pas-une-adresse', current: PASS })).status, 400)
  const add = await call(chef, 'POST', '/admins', { email: 'Lou@exemple.test', current: PASS }); assert.equal(add.status, 201)
  assert.equal((await call(chef, 'POST', '/admins', { email: 'lou@exemple.test', current: PASS })).status, 409)
  const list = (await call(chef, 'GET', '/admins')).body; assert.deepEqual(list.map((a: any) => [a.email, a.twoFactor, a.invited, a.me]), [[MAIL, true, null, true], ['lou@exemple.test', false, 'pending', false]])
  const tokenIn = (u: string) => u.split('#invitation=')[1]!, lou = list[1].id
  const again = await call(chef, 'POST', `/admins/${lou}/invitation`); assert.equal((await call('', 'POST', '/invitation', { token: tokenIn(add.body.url), password: 'mot-de-passe-de-lou' })).status, 410) // l'ancien lien ne marche plus
  assert.equal((await call('', 'POST', '/invitation', { token: tokenIn(again.body.url), password: 'court' })).status, 400)
  const inn = await call('', 'POST', '/invitation', { token: tokenIn(again.body.url), password: 'mot-de-passe-de-lou' }); assert.equal(inn.status, 200); assert.equal((await call(inn.cookie, 'GET', '/comptes')).status, 200)
  assert.equal((await call('', 'POST', '/invitation', { token: tokenIn(again.body.url), password: 'mot-de-passe-de-lou' })).status, 410); assert.equal((await call(chef, 'POST', `/admins/${lou}/invitation`)).status, 404)
  assert.equal((await login(undefined, 'lou@exemple.test', 'mot-de-passe-de-lou')).status, 200)
  assert.equal((await call(chef, 'POST', `/admins/${id}/retrait`, { current: PASS })).status, 409)
  assert.equal((await call(chef, 'POST', `/admins/${lou}/retrait`, { current: PASS })).status, 200); assert.equal((await call(inn.cookie, 'GET', '/session')).status, 401); assert.equal((await login(undefined, 'lou@exemple.test', 'mot-de-passe-de-lou')).status, 401)
  const late = await call(chef, 'POST', '/admins', { email: 'sam@exemple.test', current: PASS }); run("UPDATE admins SET invite_until = '2020-01-01' WHERE login = 'sam@exemple.test'"); assert.equal((await call('', 'POST', '/invitation', { token: tokenIn(late.body.url), password: 'mot-de-passe-de-sam' })).status, 410)
})
test('changer d’adresse, puis arrêter la double authentification', async () => {
  assert.equal((await call(chef, 'POST', '/email', { email: 'sam@exemple.test', current: PASS })).status, 409)
  assert.equal((await call(chef, 'POST', '/email', { email: 'Neuf@exemple.test', current: PASS })).status, 200); assert.equal((await call(chef, 'GET', '/session')).body.email, 'neuf@exemple.test')
  assert.equal((await call(chef, 'POST', '/2fa/arret', { current: PASS, code: 'zzzzz-zzzzz' })).status, 403)
  fresh(); assert.equal((await call(chef, 'POST', '/2fa/arret', { current: PASS, code: codeAt(secret, stepAt()) })).status, 200)
  assert.equal((await login(undefined, 'neuf@exemple.test')).status, 200); assert.ok(all('SELECT text FROM admin_log').length >= 8)
})
