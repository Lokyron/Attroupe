import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import sharp from 'sharp'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-b-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
const { app } = await import('../app.ts')
const { get, insert, now, uid } = await import('../lib/db.ts')
const { hash, newToken } = await import('../lib/crypto.ts')
const { convert, split, transfers } = await import('../lib/argent.ts')
const { flushAll } = await import('../lib/lots.ts')
const { exifDate } = await import('../routes/albums.ts')

const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const origin = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })

// ---------- Jeu de données, inséré directement en base
function user(name: string) {
  const id = uid(); const token = newToken()
  insert('users', { id, email: `${name}@exemple.test`, username: name, password_hash: 'x', display_name: name, created_at: now() })
  insert('sessions', { id: uid(), user_id: id, token_hash: hash(token), label: 'test', created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() })
  return { id, name, cookie: `attroupe=${token}` }
}
type User = ReturnType<typeof user>
function group(name: string, ...users: User[]) {
  const id = uid()
  insert('groups', { id, name, created_at: now() })
  const members = users.map((u, i) => { const m = uid(); insert('memberships', { id: m, group_id: id, user_id: u.id, role: i ? 'member' : 'admin', joined_at: now() }); return m })
  return { id, members }
}
function event(g: { id: string; members: string[] }) {
  const id = uid(); const t = now()
  insert('events', { id, group_id: g.id, title: 'Raclette', starts_at: t, time_zone: 'Europe/Paris', created_by: g.members[0]!, created_at: t, updated_at: t })
  return id
}
const marie = user('Marie'); const paul = user('Paul'); const lea = user('Lea'); const zoe = user('Zoe')
const g = group('Les copains', marie, paul, lea)
const autre = group('Ailleurs', zoe)
const ev = event(g); const evAutre = event(autre)
const G = `/api/groupes/${g.id}`; const A = `/api/groupes/${autre.id}`

async function req(who: User | null, method: string, url: string, body?: unknown) {
  const form = body instanceof FormData
  const r = await fetch(origin + url, {
    method, headers: { origin, ...(who ? { cookie: who.cookie } : {}), ...(body && !form ? { 'content-type': 'application/json' } : {}) },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  return { status: r.status, body: (r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as any, headers: r.headers }
}
async function ok(who: User, method: string, url: string, body?: unknown) {
  const r = await req(who, method, url, body)
  assert.ok(r.status < 300, `${method} ${url} → ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}
const status = async (who: User | null, method: string, url: string, body?: unknown) => (await req(who, method, url, body)).status

test('listes : modèle, preneur unique, ordre', async () => {
  const l = await ok(marie, 'POST', `${G}/listes`, { title: 'Apéro', template: 'apero', eventId: ev })
  assert.ok(l.total > 5 && l.eventTitle === 'Raclette')
  const item = `${G}/listes/${l.id}/articles/${l.items[0].id}`
  const [a, b] = await Promise.all([req(marie, 'PUT', `${item}/preneur`, { take: true }), req(paul, 'PUT', `${item}/preneur`, { take: true })])
  assert.deepEqual([a.status, b.status].sort(), [200, 409])
  const [win, lose] = a.status === 200 ? [marie, paul] : [paul, marie]
  const again = await req(lose, 'PUT', `${item}/preneur`, { take: true })
  assert.equal(again.body.error.message, `Déjà pris par ${win.name}.`)
  assert.equal(await status(lose, 'PUT', `${item}/preneur`, { take: false }), 409)
  await ok(win, 'PUT', `${item}/preneur`, { take: false })
  const moved = await ok(marie, 'PATCH', item, { afterItemId: l.items[2].id })
  assert.equal(moved.items[2].id, l.items[0].id)
  await ok(marie, 'POST', `${G}/listes/${l.id}/articles`, { label: 'Citrons' })
  flushAll()
  assert.equal(get("SELECT count(*) n FROM notifications WHERE user_id = ? AND kind = 'list_changed' AND subject = ?", paul.id, `list:${l.id}`)!.n, 1)
})

test('tâches : assignation protégée', async () => {
  const t = await ok(marie, 'POST', `${G}/taches`, { title: 'Réserver' })
  await ok(marie, 'PUT', `${G}/taches/${t.id}/assignation`, { membershipId: g.members[1] })
  assert.equal(await status(lea, 'PUT', `${G}/taches/${t.id}/assignation`, { membershipId: null }), 403)
  assert.equal(await status(marie, 'PUT', `${G}/taches/${t.id}/assignation`, { membershipId: autre.members[0] }), 404)
  assert.equal((await ok(paul, 'PATCH', `${G}/taches/${t.id}`, { status: 'done' })).status, 'done')
})

test('argent : arrondis', () => {
  assert.deepEqual(split(100, [1, 1, 1]), [34, 33, 33])
  assert.deepEqual(split(1, [1, 1, 1]), [1, 0, 0])
  assert.equal(convert(1000, 'JPY', 'EUR', 6_250), 625) // 1000 ¥ × 0,00625 = 6,25 €
  assert.equal(convert(625, 'EUR', 'JPY', 160_000_000), 1000)
  assert.equal(transfers([{ id: 'a', net: 10 }, { id: 'b', net: -4 }, { id: 'c', net: -6 }]).length, 2)
})

test('dépenses aléatoires : parts exactes, soldes à zéro après virements', async () => {
  let seed = 7
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const cur = ['EUR', 'USD', 'JPY', 'CHF']
  for (let i = 0; i < 40; i++) {
    const currency = cur[rnd(4)]!; const amountMinor = 1 + rnd(100_000)
    const splitMode = (['equal', 'weights', 'exact'] as const)[rnd(3)]!
    const people = g.members.slice(0, 1 + rnd(3))
    const exact = split(amountMinor, people.map(() => 1 + rnd(5)))
    const e = await ok(marie, 'POST', `${G}/depenses`, {
      label: `d${i}`, amountMinor, currency, ratePpm: currency === 'JPY' ? 6_100 : 930_000 + rnd(100_000), payerMembershipId: g.members[rnd(3)], spentOn: '2026-12-01', splitMode,
      shares: people.map((m, k) => ({ membershipId: m, weight: 1 + rnd(4), shareMinor: exact[k] })),
    }).catch((err) => { if (currency === 'JPY' && amountMinor < 2) return null; throw err })
    if (!e) continue
    assert.equal(e.shares.reduce((s: number, x: any) => s + x.shareMinor, 0), amountMinor)
    assert.equal(e.shares.reduce((s: number, x: any) => s + x.shareTargetMinor, 0), e.amountTargetMinor)
  }
  let bal = await ok(marie, 'GET', `${G}/soldes`)
  assert.equal(bal.byCurrency.length, 1)
  const by: Record<string, User> = { [g.members[0]!]: marie, [g.members[1]!]: paul, [g.members[2]!]: lea }
  assert.equal(bal.byCurrency[0].members.reduce((s: number, m: any) => s + m.netMinor, 0), 0)
  for (const t of bal.byCurrency[0].transfers) await ok(by[t.from.id]!, 'POST', `${G}/remboursements`, { toMembershipId: t.to.id, amountMinor: t.amountMinor, currency: 'EUR' })
  bal = await ok(marie, 'GET', `${G}/soldes`)
  assert.ok(bal.byCurrency[0].members.every((m: any) => m.netMinor === 0))
  assert.equal(bal.byCurrency[0].transfers.length, 0)
})

test('écart en mode exact, taux obligatoire, clôture, remboursement confirmé', async () => {
  const input = { label: 'Fromage', amountMinor: 3000, currency: 'EUR', payerMembershipId: g.members[1], spentOn: '2026-12-02', eventId: ev, splitMode: 'exact', shares: [{ membershipId: g.members[0], shareMinor: 2000 }] }
  const bad = await req(paul, 'POST', `${G}/depenses`, input)
  assert.equal(bad.status, 400); assert.match(bad.body.error.message, /Il manque 10,00/)
  assert.equal(await status(paul, 'POST', `${G}/depenses`, { ...input, currency: 'USD', splitMode: 'equal' }), 400)
  const e = await ok(paul, 'POST', `${G}/depenses`, { ...input, splitMode: 'equal' })
  assert.equal(await status(lea, 'DELETE', `${G}/depenses/${e.id}`), 403)
  assert.equal(await status(lea, 'POST', `${G}/evenements/${ev}/cloture`), 403)
  assert.equal((await ok(marie, 'POST', `${G}/evenements/${ev}/cloture`)).closed, true)
  for (const [m, url, body] of [['POST', `${G}/depenses`, { ...input, splitMode: 'equal' }], ['PATCH', `${G}/depenses/${e.id}`, { label: 'x' }], ['PATCH', `${G}/depenses/${e.id}`, { eventId: null }], ['DELETE', `${G}/depenses/${e.id}`, undefined]] as const)
    assert.equal((await req(paul, m, url, body)).body.error?.code, 'comptes.clos')
  assert.equal((await ok(marie, 'DELETE', `${G}/evenements/${ev}/cloture`)).closed, false)
  assert.equal((await ok(paul, 'PATCH', `${G}/depenses/${e.id}`, { label: 'Fromages' })).label, 'Fromages')
  const s = await ok(marie, 'POST', `${G}/remboursements`, { toMembershipId: g.members[1], amountMinor: 100, currency: 'EUR' })
  assert.equal(await status(marie, 'POST', `${G}/remboursements/${s.id}/confirmation`), 403)
  await ok(paul, 'POST', `${G}/remboursements/${s.id}/confirmation`)
  assert.equal(await status(marie, 'DELETE', `${G}/remboursements/${s.id}`), 409)
})

let threadId = ''; let directId = ''
test('messages : fil, pièces jointes, réactions, pagination, conversation directe', async () => {
  threadId = (await ok(marie, 'POST', `${G}/fils`, { title: 'Vacances' })).id
  const base = `${G}/fils/${threadId}/messages`
  const first = await ok(marie, 'POST', base, { body: 'Salut' })
  const form = new FormData()
  form.append('body', 'Voici'); form.append('replyTo', first.id)
  form.append('files[]', new Blob(['bonjour'], { type: 'text/plain' }), 'été à Nîmes.txt')
  const withFile = await ok(paul, 'POST', base, form)
  assert.equal(withFile.attachments[0].name, 'été à Nîmes.txt')
  assert.equal(withFile.replyTo.authorName, 'Marie')
  const dl = await req(null, 'GET', withFile.attachments[0].url)
  assert.equal(dl.body, 'bonjour')
  assert.match(dl.headers.get('content-disposition')!, /^attachment; .*filename\*=UTF-8''/)
  assert.equal((await ok(marie, 'PUT', `${base}/${withFile.id}/reaction`, { emoji: '👍' })).reactions[0].count, 1)
  assert.equal((await ok(marie, 'PUT', `${base}/${withFile.id}/reaction`, { emoji: '👍' })).reactions.length, 0)
  assert.equal(await status(marie, 'PUT', `${base}/${withFile.id}/reaction`, { emoji: 'abc' }), 400)
  const page = await ok(lea, 'GET', `${base}?limite=1`)
  assert.equal(page.messages[0].id, withFile.id)
  assert.equal((await ok(lea, 'GET', `${base}?limite=1&avant=${page.nextBefore}`)).messages[0].id, first.id)
  assert.equal(await status(lea, 'PATCH', `${base}/${first.id}`, { body: 'x' }), 403)
  const gone = await ok(marie, 'DELETE', `${base}/${withFile.id}`) // admin
  assert.ok(gone.deleted && gone.body === '' && !gone.attachments.length)
  assert.equal(await status(null, 'GET', withFile.attachments[0].url), 404)

  directId = (await ok(marie, 'POST', '/api/moi/conversations/direct', { userId: paul.id })).id
  await ok(marie, 'POST', `/api/moi/conversations/direct/${directId}/messages`, { body: 'secret' })
  assert.equal(get("SELECT title FROM notifications WHERE user_id = ? AND kind = 'direct_message_posted'", paul.id)!.title, 'Marie t’a écrit en privé')
  assert.equal((await ok(paul, 'GET', '/api/moi/conversations')).find((c: any) => c.id === directId).unread, 1)
  await ok(paul, 'GET', `/api/moi/conversations/direct/${directId}/messages`)
  assert.equal((await ok(paul, 'GET', '/api/moi/conversations')).find((c: any) => c.id === directId).unread, 0)
  assert.equal(await status(marie, 'POST', '/api/moi/conversations/direct', { userId: zoe.id }), 404)
  for (const who of [lea, zoe]) {
    assert.equal(await status(who, 'GET', `/api/moi/conversations/direct/${directId}/messages`), 404)
    assert.equal(await status(who, 'POST', `/api/moi/conversations/direct/${directId}/messages`, { body: 'x' }), 404)
  }
  assert.equal((await ok(paul, 'GET', '/api/moi/conversations/contacts')).length, 2)

  assert.deepEqual(await ok(marie, 'PUT', `${G}/fils/${threadId}/archive`, { archived: true }), { ok: true, archived: true })
  assert.equal((await ok(marie, 'GET', '/api/moi/conversations')).find((c: any) => c.id === threadId).archived, true)
  assert.equal((await ok(paul, 'GET', '/api/moi/conversations')).find((c: any) => c.id === threadId).archived, false)
  assert.equal(await status(zoe, 'PUT', `${G}/fils/${threadId}/archive`, { archived: true }), 404)
  await ok(paul, 'POST', `${G}/fils/${threadId}/messages`, { body: 'Relance' })
  assert.equal((await ok(marie, 'GET', '/api/moi/conversations')).find((c: any) => c.id === threadId).archived, false)
  assert.deepEqual(await ok(paul, 'PUT', `/api/moi/conversations/direct/${directId}/archive`, { archived: true }), { ok: true, archived: true })
  assert.equal((await ok(paul, 'GET', '/api/moi/conversations')).find((c: any) => c.id === directId).archived, true)
  assert.deepEqual(await ok(paul, 'PUT', `/api/moi/conversations/direct/${directId}/archive`, { archived: false }), { ok: true, archived: false })
  assert.equal((await ok(paul, 'GET', '/api/moi/conversations')).find((c: any) => c.id === directId).archived, false)
})

test('photos : envoi réel, URL signée, vidéo avec Range, temporaires nettoyés', async () => {
  const al = await ok(marie, 'POST', `${G}/albums`, { title: 'Soirée', eventId: ev })
  const jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#c33' } }).withExif({ IFD2: { DateTimeOriginal: '2024:07:14 21:30:00' } }).jpeg().toBuffer()
  const video = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(100, 1)])
  const form = new FormData()
  form.append('files[]', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'a.jpg')
  form.append('files[]', new Blob([new Uint8Array(video)], { type: 'video/mp4' }), 'b.mp4')
  const out = await ok(marie, 'POST', `${G}/albums/${al.id}/photos`, form)
  assert.equal(out.count, 2)
  const photo = out.photos.find((p: any) => p.kind === 'photo'); const vid = out.photos.find((p: any) => p.kind === 'video')
  assert.equal(photo.takenAt, '2024-07-14T21:30:00.000Z')
  const thumb = await fetch(origin + photo.thumbUrl)
  assert.equal(thumb.status, 200)
  assert.equal((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width, 480)
  const part = await fetch(origin + vid.url, { headers: { range: 'bytes=0-9' } })
  assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 10)
  assert.match((await req(null, 'GET', vid.thumbUrl)).headers.get('content-type')!, /svg/)
  assert.equal(await status(null, 'GET', photo.url.slice(0, -2) + 'zz'), 403)
  assert.equal(await status(null, 'GET', photo.url.replace('/full', '/thumb')), 403)

  const count = () => readdirSync(join(dir, 'files')).length
  const before = count()
  const bad = new FormData()
  bad.append('files[]', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'ok.jpg')
  bad.append('files[]', new Blob(['pas une image'], { type: 'image/jpeg' }), 'ko.jpg')
  assert.equal(await status(marie, 'POST', `${G}/albums/${al.id}/photos`, bad), 400)
  assert.equal(await status(zoe, 'POST', `${G}/albums/${al.id}/photos`, bad), 404)
  assert.equal(count(), before)
  assert.equal(await status(paul, 'DELETE', `${G}/albums/${al.id}/photos/${photo.id}`), 403)
  await ok(marie, 'DELETE', `${G}/albums/${al.id}/photos/${photo.id}`)
  assert.equal(await status(null, 'GET', photo.url), 404)
  assert.equal(exifDate(Buffer.from('nimporte quoi')), null)
})

test('cloisonnement : étranger et identifiants forgés', async () => {
  const l = await ok(marie, 'POST', `${G}/listes`, { title: 'L', template: 'weekend' })
  const t = await ok(marie, 'POST', `${G}/taches`, { title: 'T' })
  const al = await ok(marie, 'POST', `${G}/albums`, { title: 'A' })
  const d = (await ok(marie, 'GET', `${G}/depenses`))[0]
  const s = (await ok(marie, 'GET', `${G}/remboursements`))[0]
  const m = (await ok(marie, 'GET', `${G}/fils/${threadId}/messages`)).messages[0]
  const paths: [string, string, unknown?][] = [
    ['GET', `/listes/${l.id}`], ['PATCH', `/listes/${l.id}`, { title: 'x' }], ['DELETE', `/listes/${l.id}`], ['POST', `/listes/${l.id}/articles`, { label: 'x' }],
    ['PUT', `/listes/${l.id}/articles/${l.items[0].id}/preneur`, { take: true }], ['PATCH', `/taches/${t.id}`, { title: 'x' }], ['DELETE', `/taches/${t.id}`],
    ['GET', `/albums/${al.id}`], ['DELETE', `/albums/${al.id}`], ['GET', `/depenses/${d.id}`], ['PATCH', `/depenses/${d.id}`, { label: 'x' }], ['DELETE', `/depenses/${d.id}`],
    ['POST', `/remboursements/${s.id}/confirmation`], ['DELETE', `/remboursements/${s.id}`], ['GET', `/fils/${threadId}/messages`], ['POST', `/fils/${threadId}/messages`, { body: 'x' }],
    ['PATCH', `/fils/${threadId}`, { title: 'x' }], ['PUT', `/fils/${threadId}/messages/${m.id}/reaction`, { emoji: '👍' }], ['DELETE', `/fils/${threadId}/messages/${m.id}`],
    ['POST', `/evenements/${ev}/cloture`], ['GET', `/soldes?evenement=${ev}`], ['GET', `/listes?evenement=${ev}`],
  ]
  for (const [method, path, body] of paths) {
    assert.equal(await status(zoe, method, G + path, body), 404, `étranger ${method} ${path}`)
    assert.equal(await status(zoe, method, A + path, body), 404, `autre groupe ${method} ${path}`)
  }
  const forged: [string, string, unknown][] = [
    ['POST', '/listes', { title: 'x', eventId: evAutre }], ['POST', '/taches', { title: 'x', assigneeMembershipId: autre.members[0] }],
    ['POST', '/albums', { title: 'x', eventId: evAutre }], ['PATCH', `/listes/${l.id}/articles/${l.items[0].id}`, { afterItemId: uid() }],
    ['POST', '/depenses', { label: 'x', amountMinor: 1, currency: 'EUR', payerMembershipId: autre.members[0], spentOn: '2026-01-01', splitMode: 'equal', shares: [{ membershipId: g.members[0] }] }],
    ['POST', '/depenses', { label: 'x', amountMinor: 1, currency: 'EUR', payerMembershipId: g.members[0], spentOn: '2026-01-01', splitMode: 'equal', shares: [{ membershipId: autre.members[0] }] }],
    ['POST', '/remboursements', { toMembershipId: autre.members[0], amountMinor: 1, currency: 'EUR' }],
    ['POST', `/fils/${threadId}/messages`, { body: 'x', replyTo: (get('SELECT id FROM messages WHERE direct_id = ?', directId)!).id }],
  ]
  for (const [method, path, body] of forged) assert.equal(await status(marie, method, G + path, body), 404, `forgé ${method} ${path}`)
})

test('notifications, préférences, push', async () => {
  const n = await ok(paul, 'GET', '/api/moi/notifications?filtre=non_lues')
  assert.ok(n.unread > 0 && n.notifications.length > 0)
  await ok(paul, 'POST', '/api/moi/notifications/lecture', {})
  assert.equal((await ok(paul, 'GET', '/api/moi/notifications')).unread, 0)
  await ok(paul, 'PUT', '/api/moi/preferences-notifications', { groupId: '*', emailMode: 'daily' })
  const p = await ok(paul, 'PUT', '/api/moi/preferences-notifications', { groupId: g.id, mutedKinds: ['list_changed'] })
  assert.deepEqual([p.global.emailMode, p.groups[0].emailMode, p.groups[0].mutedKinds], ['daily', null, ['list_changed']])
  assert.equal(await status(paul, 'PUT', '/api/moi/preferences-notifications', { groupId: autre.id, emailMode: 'off' }), 404)
  const key = await ok(paul, 'GET', '/api/moi/push/cle')
  assert.ok(key.key.length > 60 && key.devices === 0)
  assert.equal(statSync(join(dir, 'vapid.json')).mode & 0o777, 0o600)
  const sub = { keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }
  for (const endpoint of ['http://exemple.com/x', 'https://127.0.0.1/x', 'https://8.8.8.8:8443/x']) assert.equal(await status(paul, 'POST', '/api/moi/push/abonnement', { ...sub, endpoint }), 400)
  await ok(paul, 'POST', '/api/moi/push/abonnement', { ...sub, endpoint: 'https://8.8.8.8/x' })
  await ok(paul, 'DELETE', '/api/moi/push/abonnement', { endpoint: 'https://8.8.8.8/x' })
  assert.equal((await ok(paul, 'GET', '/api/devises')).length, 17)
})
