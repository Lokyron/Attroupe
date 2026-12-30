// Chaque notification dit qui a fait quoi. On passe par l'API, puis on lit ce que chacun a reçu.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import sharp from 'sharp'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-n-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
const { app } = await import('../app.ts')
const { all, insert, now, run, uid } = await import('../lib/db.ts')
const { hash, newToken } = await import('../lib/crypto.ts')
const { flushAll } = await import('../lib/lots.ts')
const { setPushSender } = await import('../lib/deliver.ts')
const pushed: any[] = []
setPushSender(async (d) => void pushed.push(d))

const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const origin = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })

function user(name: string) {
  const id = uid(), token = newToken()
  insert('users', { id, email: `${name}@exemple.test`, username: name.toLowerCase(), password_hash: 'x', display_name: name, created_at: now() })
  insert('sessions', { id: uid(), user_id: id, token_hash: hash(token), label: 'test', created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() })
  return { id, name, cookie: `attroupe=${token}` }
}
type User = ReturnType<typeof user>
const marie = user('Marie'), paul = user('Paul'), lea = user('Léa'), zoe = user('Zoé')
const gid = uid(); insert('groups', { id: gid, name: 'Les copains', created_at: now() })
const [mMarie, mPaul, mLea] = [marie, paul, lea].map((u, i) => { const id = uid(); insert('memberships', { id, group_id: gid, user_id: u.id, role: i ? 'member' : 'admin', joined_at: now() }); return id }) as [string, string, string]
const G = `/api/groupes/${gid}`
async function ok(who: User, method: string, url: string, body?: unknown) {
  const form = body instanceof FormData
  const r = await fetch(origin + url, { method, headers: { origin, cookie: who.cookie, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined })
  const text = await r.text()
  assert.ok(r.ok, `${method} ${url} ${r.status} ${text}`)
  return JSON.parse(text)
}
const got = (u: User) => { flushAll(); return all('SELECT title, body FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY rowid', u.id).map((n) => [n.title, n.body]) }
beforeEach(() => { flushAll(); run('DELETE FROM notifications'); pushed.length = 0 })

test('listes : nominatif, regroupé, sans bruit inutile', async () => {
  let l = await ok(marie, 'POST', `${G}/listes`, { title: 'Courses' })
  for (const label of ['Pain', 'Vin', 'Sel']) l = await ok(marie, 'POST', `${G}/listes/${l.id}/articles`, { label })
  assert.deepEqual(got(paul), [['Marie a créé la liste « Courses »', 'Pain, Vin et Sel']])
  assert.deepEqual(got(marie), [])
  run('DELETE FROM notifications')
  const item = (i: number) => `${G}/listes/${l.id}/articles/${l.items[i].id}`
  await ok(paul, 'PUT', `${item(0)}/preneur`, { take: true })
  assert.deepEqual(got(marie), [['Paul s’occupe de « Pain »', 'Dans la liste « Courses »']])
  run('DELETE FROM notifications')
  for (const i of [0, 1, 2]) await ok(paul, 'PUT', `${item(i)}/fait`, { done: true })
  assert.deepEqual(got(marie), [['Paul a coché 3 articles', 'Pain, Vin et Sel, dans la liste « Courses »']])
  run('DELETE FROM notifications')
  await ok(paul, 'POST', `${G}/listes/${l.id}/articles`, { label: 'Riz' }); await ok(paul, 'DELETE', item(1))
  assert.deepEqual(got(marie), [['Paul a mis à jour la liste « Courses »', 'Ajouté : Riz. Retiré : Vin.']])
  run('DELETE FROM notifications')
  // Fait puis défait : rien à dire. Et qui regarde la liste n'est pas prévenu.
  await ok(paul, 'PUT', `${item(0)}/fait`, { done: false }); assert.equal(got(marie).length, 1)
  run('DELETE FROM notifications')
  await ok(paul, 'PUT', `${item(0)}/fait`, { done: true }); await ok(paul, 'PUT', `${item(0)}/fait`, { done: false })
  assert.deepEqual(got(marie), [])
  await ok(paul, 'POST', `${G}/listes/${l.id}/articles`, { label: 'Thé' }); await ok(marie, 'GET', `${G}/listes/${l.id}`)
  assert.deepEqual(got(marie), []); assert.deepEqual(got(lea), [['Paul a ajouté « Thé »', 'Dans la liste « Courses »']])
  run('DELETE FROM notifications')
  await ok(marie, 'DELETE', `${G}/listes/${l.id}`)
  assert.deepEqual(got(paul), [['Marie a supprimé la liste « Courses »', 'Les copains']])
})

test('événements et sondages', async () => {
  const e = await ok(marie, 'POST', `${G}/evenements`, { title: 'Raclette', startsAt: '2031-01-15T19:30:00.000Z', timeZone: 'Europe/Paris', locationName: 'Chez Léa' })
  assert.deepEqual(got(paul), [['Marie a programmé « Raclette »', 'Mercredi 15 janvier 2031 à 20 h 30, Chez Léa']])
  run('DELETE FROM notifications')
  await ok(paul, 'PUT', `${G}/evenements/${e.id}/ma-presence`, { status: 'maybe' }); await ok(paul, 'PUT', `${G}/evenements/${e.id}/ma-presence`, { status: 'yes', guests: 2 })
  assert.deepEqual(got(marie), [['Paul vient à « Raclette »', 'Avec 2 invités.']])
  run('DELETE FROM notifications')
  await ok(marie, 'PATCH', `${G}/evenements/${e.id}`, { startsAt: '2031-01-16T19:00:00.000Z' })
  assert.deepEqual(got(paul), [['Marie a changé la date de « Raclette »', 'Nouvelle date : jeudi 16 janvier 2031 à 20 h.']])
  run('DELETE FROM notifications')
  await ok(marie, 'PATCH', `${G}/evenements/${e.id}`, { locationName: 'Chez Paul' })
  assert.deepEqual(got(paul), [['Marie a changé le lieu de « Raclette »', 'Nouveau lieu : Chez Paul.']])
  run('DELETE FROM notifications')
  await ok(marie, 'DELETE', `${G}/evenements/${e.id}`)
  assert.deepEqual(got(paul), [['Marie a annulé « Raclette »', 'C’était prévu jeudi 16 janvier 2031 à 20 h.']])
  run('DELETE FROM notifications')
  await ok(paul, 'POST', `${G}/sondages`, { kind: 'choice', title: 'On part où ?', options: [{ label: 'Lisbonne' }, { label: 'Vercors' }] })
  const s = await ok(paul, 'POST', `${G}/sondages`, { kind: 'date', title: 'Ciné', options: [{ startsAt: '2031-02-01T20:00:00.000Z' }, { startsAt: '2031-02-02T20:00:00.000Z' }] })
  await ok(paul, 'POST', `${G}/sondages/${s.id}/conversion`, { optionId: s.options[0].id })
  assert.deepEqual(got(lea), [['Paul demande ton avis : « On part où ? »', 'Au choix : Lisbonne et Vercors.'], ['Paul demande ton avis : « Ciné »', '2 dates proposées.'], ['Paul a fixé la date de « Ciné »', 'Samedi 1er février 2031 à 21 h']])
})

test('messages : le dernier remplace le précédent, un seul e-mail, le privé reste privé', async () => {
  const f = await ok(marie, 'POST', `${G}/fils`, { title: 'Le bistrot' }); const M = `${G}/fils/${f.id}/messages`
  const m = await ok(marie, 'POST', M, { body: 'Qui vient ?' }); await ok(paul, 'POST', M, { body: 'Moi !', replyTo: m.id })
  assert.deepEqual(got(lea), [['Paul a écrit dans « Le bistrot »', 'Moi !']])
  assert.deepEqual(got(marie), [['Paul t’a répondu dans « Le bistrot »', 'Moi !']])
  const mine = pushed.filter((p) => p.userId === lea.id)
  assert.equal(mine.length, 2); assert.equal(mine[0].tag, mine[1].tag); assert.deepEqual(mine.map((p) => p.email), [true, false])
  run('DELETE FROM notifications')
  await ok(paul, 'PUT', `${M}/${m.id}/reaction`, { emoji: '🎉' }); await ok(lea, 'PUT', `${M}/${m.id}/reaction`, { emoji: '👍' })
  assert.deepEqual(got(marie), [['Paul a réagi 🎉 à ton message', '« Qui vient ? »'], ['Léa a réagi 👍 à ton message', '« Qui vient ? »']])
  run('DELETE FROM notifications')
  const d = await ok(marie, 'POST', '/api/moi/conversations/direct', { userId: paul.id })
  await ok(marie, 'POST', `/api/moi/conversations/direct/${d.id}/messages`, { body: 'secret' })
  assert.equal(got(paul)[0]![0], 'Marie t’a écrit en privé'); assert.ok(!JSON.stringify(got(paul)).includes('secret'))
})

const clean = (rows: string[][]) => rows.map((r) => r.map((x) => x.replace(/\s/g, ' ')))
test('argent et tâches', async () => {
  const b = { label: 'Boissons', amountMinor: 3000, currency: 'EUR', payerMembershipId: mMarie, spentOn: '2026-12-30', splitMode: 'equal', shares: [mMarie, mPaul, mLea].map((membershipId) => ({ membershipId })) }
  const e = await ok(marie, 'POST', `${G}/depenses`, b)
  assert.deepEqual(clean(got(paul)), [['Marie a ajouté la dépense « Boissons » (30,00 €)', 'Payé par Marie. Ta part : 10,00 €.']])
  run('DELETE FROM notifications')
  await ok(marie, 'PATCH', `${G}/depenses/${e.id}`, { note: 'ticket' }); assert.deepEqual(got(paul), [])
  await ok(marie, 'PATCH', `${G}/depenses/${e.id}`, { amountMinor: 6000 }); await ok(marie, 'DELETE', `${G}/depenses/${e.id}`)
  assert.deepEqual(clean(got(paul)), [['Marie a modifié la dépense « Boissons »', '60,00 € au lieu de 30,00 €. Payé par Marie. Ta part : 20,00 €.'], ['Marie a supprimé la dépense « Boissons » (60,00 €)', 'Payé par Marie. Ta part : 20,00 €.']])
  run('DELETE FROM notifications')
  const s = await ok(paul, 'POST', `${G}/remboursements`, { toMembershipId: mMarie, amountMinor: 2000, currency: 'EUR' }); await ok(marie, 'POST', `${G}/remboursements/${s.id}/confirmation`)
  assert.deepEqual(clean(got(marie)), [['Paul t’a remboursé 20,00 €', 'Confirme quand tu as bien reçu l’argent']])
  assert.deepEqual(clean(got(paul)), [['Marie a bien reçu tes 20,00 €', 'Remboursement confirmé']])
  run('DELETE FROM notifications')
  const t = await ok(marie, 'POST', `${G}/taches`, { title: 'Réserver', assigneeMembershipId: mPaul }); await ok(paul, 'PATCH', `${G}/taches/${t.id}`, { status: 'done' })
  assert.deepEqual(got(paul), [['Marie t’a confié « Réserver »', 'Une tâche pour toi']]); assert.deepEqual(got(marie), [['Paul a terminé « Réserver »', 'Tâche faite']])
})

test('photos par lots, invitation, arrivée, groupe précisé si on en a plusieurs', async () => {
  const al = await ok(marie, 'POST', `${G}/albums`, { title: 'Soirée' })
  const jpeg = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#c33' } }).jpeg().toBuffer()
  for (let i = 0; i < 2; i++) { const f = new FormData(); for (const n of ['a', 'b']) f.append('files', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), `${n}.jpg`); await ok(marie, 'POST', `${G}/albums/${al.id}/photos`, f) }
  assert.deepEqual(got(paul), [['Marie a ajouté 4 photos', 'Dans l’album « Soirée »']])
  run('DELETE FROM notifications')
  await ok(marie, 'POST', `${G}/invitations`, { username: 'zoé' })
  assert.equal(got(zoe)[0]![0], 'Marie t’invite dans « Les copains »')
  const inv = (await ok(zoe, 'GET', '/api/moi/invitations'))[0]
  await ok(zoe, 'POST', `/api/moi/invitations/${inv.id}/acceptation`)
  assert.deepEqual(got(paul), [['Zoé a rejoint « Les copains »', 'Souhaite-lui la bienvenue !']])
  await ok(paul, 'POST', '/api/groupes', { name: 'Foot' }); run('DELETE FROM notifications')
  await ok(zoe, 'POST', `${G}/taches`, { title: 'Ballon', assigneeMembershipId: mPaul })
  assert.deepEqual(got(paul), [['Zoé t’a confié « Ballon »', 'Une tâche pour toi (Les copains)']])
})
