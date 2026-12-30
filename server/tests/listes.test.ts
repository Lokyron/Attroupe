// Listes : lien avec une soirée, listes en cours, renvoi sans doublon, et règles de la file d'attente hors réseau.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { merge, nextBatch, overlay, type ListOp } from '../../client/src/lib/attente-regles.ts'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-l-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
const { app } = await import('../app.ts')
const { all, insert, now, run, uid } = await import('../lib/db.ts')
const { flushAll } = await import('../lib/lots.ts')
const { hash, newToken } = await import('../lib/crypto.ts')
const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const origin = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
function user(name: string) {
  const id = uid(), token = newToken()
  insert('users', { id, email: `${name}@exemple.test`, username: name, password_hash: 'x', display_name: name, created_at: now() })
  insert('sessions', { id: uid(), user_id: id, token_hash: hash(token), label: 'test', created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() })
  return { id, cookie: `attroupe=${token}` }
}
type User = ReturnType<typeof user>
function group(name: string, ...users: User[]) {
  const id = uid(); insert('groups', { id, name, created_at: now() })
  return { id, members: users.map((u, i) => { const m = uid(); insert('memberships', { id: m, group_id: id, user_id: u.id, role: i ? 'member' : 'admin', joined_at: now() }); return m }) }
}
function event(g: { id: string; members: string[] }, title: string, startsAt: string) {
  const id = uid(); insert('events', { id, group_id: g.id, title, starts_at: startsAt, time_zone: 'Europe/Paris', created_by: g.members[0]!, created_at: now(), updated_at: now() }); return id
}
const marie = user('marie'), paul = user('paul'), zoe = user('zoe'), g = group('Copains', marie, paul), other = group('Ailleurs', zoe)
const soon = event(g, 'Raclette', new Date(Date.now() + 864e5).toISOString()), gone = event(g, 'Vieux', '2020-01-01T20:00:00.000Z'), foreign = event(other, 'X', now())
const G = `/api/groupes/${g.id}`
async function call(who: User, method: string, url: string, body?: unknown) {
  const r = await fetch(origin + url, { method, headers: { origin, cookie: who.cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await r.json() as any }
}
const open = async (u: User) => (await call(u, 'GET', '/api/moi/listes')).body.map((l: any) => l.title)

test('lier, changer, détacher, sans perdre les articles', async () => {
  const l = (await call(marie, 'POST', `${G}/listes`, { title: 'Courses' })).body
  assert.equal(l.eventId, null)
  await call(marie, 'POST', `${G}/listes/${l.id}/articles`, { label: 'Pain' })
  const set = async (eventId: string | null) => (await call(paul, 'PATCH', `${G}/listes/${l.id}`, { eventId })).body
  const linked = await set(soon); assert.deepEqual([linked.eventTitle, linked.over, linked.items.length], ['Raclette', false, 1])
  assert.equal((await call(marie, 'GET', `${G}/listes?evenement=${soon}`)).body.length, 1)
  assert.equal((await call(paul, 'PATCH', `${G}/listes/${l.id}`, { eventId: foreign })).status, 404)
  assert.equal((await call(paul, 'PATCH', `${G}/listes/${l.id}`, { title: 'Courses du soir' })).body.eventId, soon) // renommer garde le lien
  assert.deepEqual(await open(paul), ['Courses du soir']); assert.deepEqual(await open(zoe), [])
  assert.equal((await set(gone)).over, true); assert.deepEqual(await open(paul), [])
  const free = await set(null); assert.deepEqual([free.eventId, free.items.length], [null, 1]); assert.deepEqual(await open(paul), ['Courses du soir'])
  await call(paul, 'PUT', `${G}/listes/${l.id}/articles/${free.items[0].id}/fait`, { done: true }); assert.deepEqual(await open(paul), [])
})
test('un ajout renvoyé après une coupure ne fait pas de doublon', async () => {
  const l = (await call(marie, 'POST', `${G}/listes`, { title: 'A' })).body, id = crypto.randomUUID(), url = `${G}/listes/${l.id}/articles`
  await call(marie, 'POST', url, { id, label: 'Vin' }); const again = await call(marie, 'POST', url, { id, label: 'Vin' })
  assert.equal(again.status, 200); assert.equal(again.body.items.length, 1); assert.equal(again.body.items[0].id, id)
  await call(paul, 'DELETE', `${url}/${id}`); assert.equal((await call(marie, 'POST', url, { id, label: 'Vin' })).body.items.length, 0) // retiré entre-temps : il ne revient pas
  const l2 = (await call(zoe, 'POST', `/api/groupes/${other.id}/listes`, { title: 'B' })).body
  assert.equal((await call(zoe, 'POST', `/api/groupes/${other.id}/listes/${l2.id}/articles`, { id, label: 'Vin' })).status, 409)
  assert.equal((await call(marie, 'POST', url, { id: 'nimporte', label: 'Vin' })).status, 400)
})
test('note collée : un lot, une fois, une notification', async () => {
  const l = (await call(marie, 'POST', `${G}/listes`, { title: 'Note' })).body, url = `${G}/listes/${l.id}/articles/lot`
  flushAll(); run('DELETE FROM notifications')
  const items = Array.from({ length: 12 }, (_, i) => ({ id: crypto.randomUUID(), label: `Article ${i + 1}`, ...(i ? {} : { quantity: '2 kg' }) }))
  assert.equal((await call(marie, 'POST', url, { items })).status, 201); const again = await call(marie, 'POST', url, { items })
  assert.deepEqual(again.body.items.map((i: any) => i.label), items.map((i) => i.label)); assert.equal(again.body.items[0].quantity, '2 kg')
  flushAll(); assert.deepEqual(all('SELECT title FROM notifications WHERE user_id = ?', paul.id).map((n) => n.title), ['marie a ajouté 12 articles'])
  const many = () => Array.from({ length: 100 }, () => ({ id: crypto.randomUUID(), label: 'x' }))
  for (let i = 0; i < 4; i++) assert.equal((await call(marie, 'POST', url, { items: many() })).status, 201)
  assert.equal((await call(marie, 'POST', url, { items: many() })).status, 409); assert.equal((await call(marie, 'GET', `${G}/listes/${l.id}`)).body.total, 412)
  assert.equal((await call(zoe, 'POST', url, { items: many() })).status, 404); assert.equal((await call(marie, 'POST', url, { items: [] })).status, 400)
})
test('articles connus : ceux du groupe seulement, les plus utilisés d\'abord', async () => {
  const l = (await call(paul, 'POST', `${G}/listes`, { title: 'Habitudes' })).body
  for (const label of ['Tofu fumé', 'tofu fumé', 'Kombucha']) await call(paul, 'POST', `${G}/listes/${l.id}/articles`, { label })
  const known = (await call(marie, 'GET', `${G}/articles-connus`)).body as { label: string; uses: number }[]
  assert.equal(known.find((k) => k.label.toLowerCase() === 'tofu fumé')!.uses, 2); assert.ok(known.some((k) => k.label === 'Kombucha'))
  assert.equal((await call(zoe, 'GET', `${G}/articles-connus`)).status, 404); assert.ok(!(await call(zoe, 'GET', `/api/groupes/${other.id}/articles-connus`)).body.some((k: any) => k.label === 'Kombucha'))
})
test('file d\'attente : fusion et affichage', () => {
  const me = { id: 'm' } as any; let n = 0
  const op = (kind: ListOp['kind'], item: string, value?: boolean, more: Partial<ListOp> = {}): ListOp => ({ id: `o${++n}`, user: 'u', group: 'g', list: 'l', item, label: item, me, kind, value, ...more })
  const kinds = (o: ListOp[]) => o.map((x) => `${x.kind}:${x.item}:${x.value}`)
  assert.deepEqual(kinds(merge(merge([], op('done', 'a', true)), op('done', 'a', false))), ['done:a:false'])
  const flying = op('done', 'a', true); assert.equal(merge([flying], op('done', 'a', false), new Set([flying.id])).length, 2)
  assert.deepEqual(merge(merge([op('add', 'x')], op('done', 'x', true)), op('remove', 'x')), [])
  assert.deepEqual(kinds(merge([op('add', 'x', undefined, { tried: true }), op('done', 'x', true)], op('remove', 'x'))), ['add:x:undefined', 'remove:x:undefined'])
  const queue = [op('add', 'a'), op('add', 'b'), op('add', 'c', undefined, { list: 'autre' }), op('done', 'a', true)]
  assert.deepEqual([nextBatch(queue, 'u').length, nextBatch(queue.slice(2), 'u').length, nextBatch(queue.slice(3), 'u').length, nextBatch(queue, 'autre').length], [2, 1, 1, 0])
  const list = { id: 'l', items: [{ id: 'a', label: 'a', quantity: null, takenBy: null, done: false, position: 1 }, { id: 'b', label: 'b', quantity: null, takenBy: null, done: false, position: 2 }] } as any
  const seen = overlay(list, [op('done', 'a', true), op('remove', 'b'), op('add', 'c'), op('take', 'c', true), op('done', 'z', true, { list: 'autre' })])
  assert.deepEqual([seen.items.map((i: any) => i.id), seen.total, seen.done, seen.untaken], [['a', 'c'], 2, 1, 0])
})
