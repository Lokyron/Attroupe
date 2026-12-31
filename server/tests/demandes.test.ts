// Demandes : reprise de l'ancienne version, parcours par type, conversation, doublons, archives, corbeille, limites.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import sharp from 'sharp'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-d-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
delete process.env.ATTROUPE_DEMANDES_PAR_JOUR
// Une base laissée par la version précédente
{
  const old = new DatabaseSync(join(dir, 'attroupe.sqlite'))
  old.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL);
    CREATE TABLE tickets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE ticket_replies (id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL REFERENCES tickets(id), from_admin INTEGER NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO users VALUES ('v', 'v@exemple.test', 'vieux', 'Vieux');`)
  const kinds = ['idea', 'change', 'bug'], states = ['new', 'doing', 'done', 'declined']; let n = 0
  for (const k of kinds) for (const s of states) old.prepare('INSERT INTO tickets VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(`${k}-${s}`, 'v', k, k, 'texte', s, n ? null : 'note gardée', `2026-12-0${1 + Math.floor(n / 4)}T10:0${n++ % 10}:00.000Z`, '2026-12-20T10:00:00.000Z')
  old.exec("INSERT INTO ticket_replies VALUES ('r1', 'idea-new', 1, 'Merci', '2026-12-10'), ('r2', 'idea-new', 0, 'De rien', '2026-12-11')")
  // La vraie table users a plus de colonnes : on la laisse au schéma, avec la même ligne.
  old.exec('PRAGMA foreign_keys = OFF; DROP TABLE users'); const { readFileSync } = await import('node:fs'); old.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  old.exec("INSERT INTO users (id, email, username, password_hash, display_name, created_at) VALUES ('v', 'v@exemple.test', 'vieux', 'x', 'Vieux', '2026-01-01')"); old.close()
}
const { app } = await import('../app.ts')
const { all, get, insert, now, run, uid } = await import('../lib/db.ts')
const { hash, hashPassword, newToken } = await import('../lib/crypto.ts')
const { purgeRequests } = await import('../lib/demandes.ts')
const { FLOW, KINDS, stepsOf } = await import('../../shared/demandes.ts')
const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const origin = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
function user(name: string) {
  const id = uid(), token = newToken()
  insert('users', { id, email: `${name}@exemple.test`, username: name, password_hash: 'x', display_name: name, created_at: now() })
  insert('sessions', { id: uid(), user_id: id, token_hash: hash(token), label: 'iPhone', created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() })
  return { id, cookie: `attroupe=${token}` }
}
const admin = async (login: string) => { const id = uid(); insert('admins', { id, login, password_hash: await hashPassword('x'), created_at: now() }); const t = newToken(); insert('admin_sessions', { token_hash: hash(t), admin_id: id, created_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() }); return { id, cookie: `attroupe_admin=${t}` } }
async function call(who: { cookie: string }, method: string, url: string, body?: unknown) {
  const form = body instanceof FormData
  const r = await fetch(`${origin}/api${url}`, { method, headers: { origin, cookie: who.cookie, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await r.json() as any }
}
const paul = user('paul'), lou = user('lou'), chef = await admin('chef@exemple.test'), aide = await admin('aide@exemple.test')
const send = (who: { cookie: string }, kind: string, title: string) => call(who, 'POST', '/moi/suggestions', { kind, title, body: 'Du texte.' })
const told = (id: string) => all('SELECT title FROM notifications WHERE user_id = ? ORDER BY rowid', id).map((n) => n.title as string)
const files = () => readdirSync(join(dir, 'files')).length

test('reprise des anciennes demandes', () => {
  const now = Object.fromEntries(all("SELECT id, kind || ' ' || step s FROM requests").map((r) => [r.id, r.s]))
  assert.deepEqual(now, { 'idea-new': 'suggestion unread', 'idea-doing': 'evolution dev', 'idea-done': 'evolution live', 'idea-declined': 'suggestion refused', 'change-new': 'suggestion unread', 'change-doing': 'evolution dev', 'change-done': 'evolution live', 'change-declined': 'suggestion refused', 'bug-new': 'bug reported', 'bug-doing': 'bug fixing', 'bug-done': 'bug fixed', 'bug-declined': 'bug notbug' })
  assert.deepEqual(all("SELECT body FROM request_posts WHERE request_id = 'idea-new' ORDER BY private, created_at").map((p) => p.body), ['Merci', 'De rien', 'note gardée']); assert.equal(get("SELECT private p FROM request_posts WHERE body = 'note gardée'")!.p, 1)
  assert.equal(get("SELECT count(*) n FROM sqlite_master WHERE name IN ('tickets', 'ticket_replies')")!.n, 0)
  for (const r of all('SELECT kind, step FROM requests')) assert.ok(stepsOf(r.kind).some((s) => s.id === r.step))
  run('DELETE FROM requests')
})
test('suggestion : retenue, elle devient une évolution, jusqu’à la mise en ligne', async () => {
  const t = (await send(paul, 'suggestion', 'Compte à rebours')).body, url = `/admin/demandes/${t.id}`
  assert.deepEqual([t.number, t.state, t.steps, t.at], [13, 'À lire', ['À lire', 'En discussion', 'Retenue'], 0]); assert.equal((await call(chef, 'GET', '/admin/direct')).body.newTickets, 1)
  assert.equal((await send(paul, 'evolution', 'Non')).status, 400); assert.equal((await call(lou, 'GET', `/moi/suggestions/${t.id}`)).status, 404)
  assert.equal((await call(chef, 'PATCH', url, { step: 'dev' })).status, 400) // étape d'un autre parcours
  assert.equal((await call(chef, 'PATCH', url, { step: 'talk' })).body.step, 'talk')
  const e = (await call(chef, 'PATCH', url, { kind: 'evolution' })).body; assert.deepEqual([e.kind, e.step, e.number], ['evolution', 'study', 13])
  for (const s of FLOW.evolution.steps.slice(1)) await call(chef, 'PATCH', url, { step: s.id })
  const seen = (await call(paul, 'GET', `/moi/suggestions/${t.id}`)).body; assert.deepEqual([seen.state, seen.closed, seen.at], ['En ligne', true, 4])
  assert.deepEqual(told(paul.id), ['Ta demande est passée à « En discussion »', 'Ta suggestion est retenue', 'Ta demande est passée à « Prévue »', 'Ta demande est passée à « En développement »', 'Ta demande est passée à « En test »', 'Ta demande est passée à « En ligne »'])
  assert.equal(get('SELECT count(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', paul.id)!.n, 0)
})
test('problème : captures, notes privées, attente, vérification', async () => {
  const png = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#f00' } }).png().toBuffer(), before = files()
  const f = new FormData(); f.set('kind', 'bug'); f.set('title', 'Photo couchée'); f.set('body', 'Elle tourne.'); f.set('context', 'iPhone, Safari'); f.append('files', new Blob([png], { type: 'image/png' }), 'a.png'); f.append('files', new Blob([png]), 'b.png')
  const t = (await call(lou, 'POST', '/moi/suggestions', f)).body, url = `/admin/demandes/${t.id}`; assert.equal(t.files.length, 2); assert.equal(t.context, 'iPhone, Safari'); assert.equal(files(), before + 2)
  const image = await fetch(origin + t.files[0].url); assert.deepEqual([image.status, image.headers.get('content-type')], [200, 'image/webp']); assert.equal((await fetch(origin + t.files[0].url.replace('sig=', 'sig=x'))).status, 403)
  const bad = new FormData(); bad.set('kind', 'bug'); bad.set('title', 'x'); bad.set('body', 'x'); bad.append('files', new Blob(['pas une image']), 'a.png'); assert.equal((await call(lou, 'POST', '/moi/suggestions', bad)).status, 400); assert.equal(files(), before + 2)
  await call(chef, 'POST', `${url}/reponses`, { body: 'Entre nous', private: true }); let d = (await call(chef, 'POST', `${url}/reponses`, { body: 'Quel modèle ?', waiting: true })).body
  assert.deepEqual([d.waiting, d.unanswered, d.thread.map((p: any) => p.private)], [true, false, [true, false]])
  await call(chef, 'PATCH', url, { priority: 'high', assigneeId: aide.id }); await call(chef, 'PATCH', url, { waiting: true })
  const seen = (await call(lou, 'GET', `/moi/suggestions/${t.id}`)).body; assert.equal(seen.waiting, true); assert.ok(!/Entre nous|high|exemple\.test|aide/.test(JSON.stringify(seen)))
  await call(lou, 'POST', `/moi/suggestions/${t.id}/reponses`, { body: 'Un 15' }); d = (await call(chef, 'GET', url)).body; assert.deepEqual([d.waiting, d.unanswered, d.priority, d.assignee.email], [false, true, 'high', 'aide@exemple.test'])
  assert.equal((await call(lou, 'POST', `/moi/suggestions/${t.id}/verification`, { fixed: true })).status, 409)
  await call(chef, 'PATCH', url, { step: 'check' }); assert.equal((await call(lou, 'GET', `/moi/suggestions/${t.id}`)).body.toCheck, true)
  assert.equal((await call(lou, 'POST', `/moi/suggestions/${t.id}/verification`, { fixed: false })).body.state, 'En correction')
  await call(chef, 'PATCH', url, { step: 'check' }); assert.equal((await call(lou, 'POST', `/moi/suggestions/${t.id}/verification`, { fixed: true })).body.state, 'Résolu')
  assert.ok((await call(chef, 'GET', url)).body.history.some((h: any) => h.who === 'lou' && h.text === 'Étape : Résolu'))
  await call(chef, 'DELETE', `/admin/admins/${aide.id}`); run('DELETE FROM admins WHERE id = ?', aide.id); assert.equal((await call(chef, 'GET', url)).body.assignee, null)
})
test('doublons : la demande rattachée suit l’autre, et sa personne est prévenue à la fin', async () => {
  const a = (await send(paul, 'bug', 'Ça plante')).body, b = (await send(lou, 'suggestion', 'Plantage')).body, u = (id: string) => `/admin/demandes/${id}`
  assert.equal((await call(chef, 'PUT', `${u(b.id)}/doublon`, { number: b.number })).status, 409); assert.equal((await call(chef, 'PUT', `${u(b.id)}/doublon`, { number: 9999 })).status, 404)
  assert.equal((await call(chef, 'PUT', `${u(b.id)}/doublon`, { number: a.number })).body.duplicateOf, a.number); assert.equal((await call(chef, 'PUT', `${u(a.id)}/doublon`, { number: b.number })).status, 409)
  assert.equal((await call(chef, 'PATCH', u(b.id), { step: 'talk' })).status, 409)
  const n = told(lou.id).length; await call(chef, 'PATCH', u(a.id), { step: 'fixing' }); assert.equal(told(lou.id).length, n)
  await call(chef, 'PATCH', u(a.id), { step: 'fixed' }); assert.equal(told(lou.id).at(-1), 'Ta demande est passée à « Résolu »')
  const seen = (await call(lou, 'GET', `/moi/suggestions/${b.id}`)).body; assert.deepEqual([seen.state, seen.closed, seen.merged], ['Résolu', true, true]); assert.ok(!JSON.stringify(seen).includes('Ça plante'))
  assert.equal((await call(chef, 'GET', u(a.id))).body.linked[0].number, b.number); await call(chef, 'DELETE', u(a.id)); assert.equal((await call(chef, 'GET', u(b.id))).body.duplicateOf, null)
  await call(chef, 'POST', `${u(a.id)}/restauration`)
})
test('archiver, supprimer, rétablir, purger', async () => {
  const f = new FormData(); f.set('kind', 'bug'); f.set('title', 'À ranger'); f.set('body', 'x'); f.append('files', new Blob([await sharp({ create: { width: 9, height: 9, channels: 3, background: '#0f0' } }).png().toBuffer()]), 'a.png')
  const t = (await call(paul, 'POST', '/moi/suggestions', f)).body, url = `/admin/demandes/${t.id}`, ids = async (q = '') => (await call(chef, 'GET', `/admin/demandes${q}`)).body.map((x: any) => x.id)
  await call(chef, 'PUT', `${url}/archive`, { on: true }); assert.ok(!(await ids()).includes(t.id)); assert.ok((await ids('?archives=1')).includes(t.id)); assert.equal((await call(paul, 'GET', `/moi/suggestions/${t.id}`)).status, 200)
  await call(paul, 'POST', `/moi/suggestions/${t.id}/reponses`, { body: 'Encore là' }); assert.ok((await ids()).includes(t.id)) // une réponse la ressort
  await call(chef, 'DELETE', url); assert.equal((await call(paul, 'GET', `/moi/suggestions/${t.id}`)).status, 404); assert.equal((await fetch(origin + t.files[0].url)).status, 404); assert.equal((await call(chef, 'GET', url)).status, 404)
  assert.equal((await call(chef, 'GET', '/admin/corbeille')).body.tickets[0].title, 'À ranger'); await call(chef, 'POST', `${url}/restauration`); assert.equal((await call(paul, 'GET', `/moi/suggestions/${t.id}`)).status, 200)
  await call(chef, 'DELETE', url); const file = get('SELECT file f FROM request_files WHERE request_id = ?', t.id)!.f as string; await purgeRequests(); assert.ok(get('SELECT 1 FROM requests WHERE id = ?', t.id))
  run("UPDATE requests SET deleted_at = '2026-01-01' WHERE id = ?", t.id); await purgeRequests(); for (const q of ['requests WHERE id', 'request_posts WHERE request_id', 'request_log WHERE request_id', 'request_files WHERE request_id']) assert.equal(get(`SELECT count(*) n FROM ${q} = ?`, t.id)!.n, 0); assert.ok(!existsSync(join(dir, 'files', file)))
})
test('limite : 10 demandes par personne et par jour, même en rafale ou après suppression', async () => {
  const zoe = user('zoe'); assert.deepEqual([(await call(zoe, 'GET', '/moi/suggestions')).body.left, (await call(zoe, 'GET', '/moi/suggestions')).body.perDay], [10, 10])
  await send(zoe, 'bug', ''); assert.equal((await call(zoe, 'GET', '/moi/suggestions')).body.left, 10) // un envoi refusé ne compte pas
  const got = await Promise.all(Array.from({ length: 14 }, (_, i) => send(zoe, 'suggestion', `n° ${i}`))); assert.equal(got.filter((r) => r.status === 201).length, 10); assert.equal(got.find((r) => r.status !== 201)!.body.error.code, 'demande.limite')
  await call(chef, 'DELETE', `/admin/demandes/${got.find((r) => r.status === 201)!.body.id}`); assert.equal((await send(zoe, 'bug', 'encore')).status, 429); assert.equal((await send(lou, 'bug', 'moi oui')).status, 201)
  const before = files(), f = new FormData(); f.set('kind', 'bug'); f.set('title', 'x'); f.set('body', 'x'); f.append('files', new Blob([new Uint8Array(1e5)]), 'a.png'); assert.equal((await call(zoe, 'POST', '/moi/suggestions', f)).status, 429); assert.equal(files(), before)
  run("UPDATE request_quota SET day = '2026-01-01' WHERE user_id = ?", zoe.id); assert.equal((await send(zoe, 'bug', 'demain')).status, 201)
  assert.equal((await call(chef, 'POST', '/admin/demandes', { kind: 'evolution', title: 'De moi', body: 'x', priority: 'urgent' })).body.openedBy, 'chef@exemple.test')
})
test('fermé aux autres', async () => {
  assert.equal(KINDS.length, 3)
  for (const [m, u] of [['GET', ''], ['POST', ''], ['PATCH', '/x'], ['DELETE', '/x'], ['PUT', '/x/archive'], ['PUT', '/x/doublon'], ['POST', '/x/restauration'], ['POST', '/x/reponses']] as const) assert.equal((await call(paul, m, `/admin/demandes${u}`)).status, 401)
})
