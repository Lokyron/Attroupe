import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-brevo-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
process.env.ATTROUPE_BREVO_API_KEY = 'cle-de-test'
process.env.ATTROUPE_BREVO_LISTE = 'Attroupe'
const { insert, run } = await import('../lib/db.ts')
const { contactEmails, syncContacts } = await import('../routes/comptes.ts')

// Faux Brevo en mémoire : aucun appel ne sort.
let lists: { id: number; name: string }[], members: Set<string>, calls: { method: string; path: string; body: any }[], broken = false
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string, init: RequestInit) => {
  const u = new URL(url), path = u.pathname.replace('/v3', ''), method = init.method!, body = init.body ? JSON.parse(init.body as string) : undefined
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
  assert.equal(u.host, 'api.brevo.com')
  if (broken) return json({ code: 'unauthorized', message: 'secret@exemple.test' }, 401)
  if (method !== 'GET') calls.push({ method, path, body })
  const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'))
  if (method === 'GET' && path === '/contacts/lists') return json({ lists: lists.slice(offset, offset + limit) })
  if (method === 'GET' && path === '/contacts/folders') return json({ folders: [{ id: 1 }] })
  if (method === 'GET') return json({ contacts: [...members].slice(offset, offset + limit).map((email) => ({ email })) })
  if (path === '/contacts/lists') { lists.push({ id: 7, name: body.name }); return json({ id: 7 }, 201) }
  if (path === '/contacts') { members.add(body.email); return new Response(null, { status: 204 }) }
  for (const e of body.emails) members.delete(e)
  return json({}, 201)
}) as typeof fetch
after(() => { globalThis.fetch = realFetch; rmSync(dir, { recursive: true, force: true }) })

const user = (name: string, more = {}) => insert('users', { id: name, email: `${name}@exemple.test`, username: name, password_hash: '', display_name: name, email_verified_at: '2026-01-01', created_at: '2026-01-01', ...more })
beforeEach(() => { run('DELETE FROM users'); lists = [{ id: 2, name: 'Autre' }]; members = new Set(); calls = []; broken = false })

test('la liste est créée puis remplie avec les seules adresses confirmées et actives', async () => {
  user('lea'); user('max'); user('nina', { email_verified_at: null }); user('paul', { suspended_at: '2026-01-02' }); user('zoe', { deleted_at: '2026-01-02' })
  assert.deepEqual(contactEmails().sort(), ['lea@exemple.test', 'max@exemple.test'])
  await syncContacts()
  assert.deepEqual([...members].sort(), ['lea@exemple.test', 'max@exemple.test'])
  assert.deepEqual(calls.find((c) => c.path === '/contacts')!.body, { email: 'lea@exemple.test', listIds: [7], updateEnabled: true })
  calls = []; await syncContacts()
  assert.deepEqual(calls, [], 'rien à écrire quand tout est à jour')
})
test('un compte parti sort de la liste, sans effacer le contact', async () => {
  lists.push({ id: 7, name: 'Attroupe' }); user('lea'); members = new Set(['lea@exemple.test', 'parti@exemple.test'])
  await syncContacts()
  assert.deepEqual(calls, [{ method: 'POST', path: '/contacts/lists/7/contacts/remove', body: { emails: ['parti@exemple.test'] } }])
})
test('au-delà de 500 contacts, toutes les pages sont lues', async () => {
  lists.push({ id: 7, name: 'Attroupe' }); user('lea')
  members = new Set([...Array.from({ length: 700 }, (_, i) => `x${i}@exemple.test`), 'lea@exemple.test'])
  await syncContacts()
  assert.deepEqual([...members], ['lea@exemple.test'])
})
test('une base vide ne vide pas la liste, une panne ne cite aucune adresse', async () => {
  members = new Set(['lea@exemple.test']); await syncContacts(); assert.equal(members.size, 1)
  user('lea'); broken = true
  await assert.rejects(syncContacts(), (e: Error) => /401 \(unauthorized\)/.test(e.message) && !e.message.includes('@'))
})
