// Listes : lien avec une soirée, listes en cours, renvoi sans doublon, et règles de la file d'attente hors réseau.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-l-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
const { app } = await import('../app.ts')
const { all, get, insert, now, run, uid } = await import('../lib/db.ts')
const { hash, newToken } = await import('../lib/crypto.ts')
const server = app.listen(0)
await new Promise((ok) => server.once('listening', ok))
const origin = `http://localhost:${(server.address() as AddressInfo).port}`
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
const { hashPassword } = await import('../lib/crypto.ts')
const { deleteAccount, purgeAccounts } = await import('../routes/comptes.ts')
const { purge } = await import('../routes/groupes.ts')
const PASS = 'mot-de-passe-de-test', secret = await hashPassword(PASS)
function user(name: string) {
  const id = uid(), token = newToken()
  insert('users', { id, email: `${name}@exemple.test`, username: name, password_hash: secret, display_name: name, birthday: '1990-01-02', created_at: now() })
  insert('sessions', { id: uid(), user_id: id, token_hash: hash(token), label: 'iPhone', created_at: now(), last_seen_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() })
  return { id, cookie: `attroupe=${token}` }
}
type User = { id?: string; cookie: string }
function group(name: string, ...users: { id: string }[]) {
  const id = uid(); insert('groups', { id, name, created_at: now() })
  return { id, members: users.map((u, i) => { const m = uid(); insert('memberships', { id: m, group_id: id, user_id: u.id, role: i ? 'member' : 'admin', joined_at: new Date(Date.now() - 1e6 + i * 1000).toISOString() }); return m }) }
}
async function call(who: User, method: string, url: string, body?: unknown) {
  const r = await fetch(origin + url, { method, headers: { origin, cookie: who.cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await r.json() as any, cookie: r.headers.get('set-cookie') ?? '' }
}
const nobody = { cookie: '' }, marie = user('marie'), paul = user('paul'), zoe = user('zoe')
const g = group('Copains', marie, paul, zoe), solo = group('Rien que moi', marie)
insert('admins', { id: uid(), login: 'chef', password_hash: secret, created_at: now() })
const entry = await call(nobody, 'POST', '/api/admin/connexion', { login: 'chef', password: PASS })
const chef = { cookie: entry.cookie.split(';')[0]! }
const login = (name: string) => call(nobody, 'POST', '/api/auth/connexion', { login: name, password: PASS })
const active = (m: string) => get('SELECT status, role FROM memberships WHERE id = ?', m)!

test('cloison : un compte n’administre pas, un administrateur n’entre dans aucun groupe', async () => {
  assert.equal(entry.status, 200); assert.match(entry.cookie, /Path=\/api\/admin/); assert.match(entry.cookie, /HttpOnly/); assert.match(entry.cookie, /SameSite=Strict/)
  for (const [m, u] of [['GET', 'session'], ['GET', 'stats'], ['GET', 'direct'], ['GET', 'comptes'], ['GET', 'groupes'], ['GET', 'corbeille'], ['GET', 'demandes'], ['GET', 'historique'], ['DELETE', `comptes/${paul.id}`], ['PUT', `comptes/${paul.id}/suspension`], ['POST', `groupes/${g.id}/restauration`]] as const)
    for (const who of [nobody, marie, { cookie: marie.cookie.replace('attroupe=', 'attroupe_admin=') }]) assert.equal((await call(who, m, `/api/admin/${u}`)).status, 401, `${m} ${u}`)
  for (const u of ['/api/moi', `/api/groupes/${g.id}`, `/api/groupes/${g.id}/fils`, `/api/groupes/${g.id}/listes`]) for (const who of [chef, { cookie: chef.cookie.replace('attroupe_admin', 'attroupe') }]) assert.equal((await call(who, 'GET', u)).status, 401, u)
  assert.equal((await call(nobody, 'POST', '/api/admin/connexion', { login: 'marie', password: PASS })).status, 401)
  const outside = await fetch(`${origin}/api/admin/comptes/${paul.id}`, { method: 'DELETE', headers: { cookie: chef.cookie, origin: 'https://ailleurs.test' } }); assert.equal(outside.status, 403)
})
test('suspendre coupe l’accès, rouvrir le rend, rien ne bouge dans le groupe', async () => {
  assert.equal((await call(chef, 'PUT', `/api/admin/comptes/${paul.id}/suspension`, { on: true })).status, 200)
  assert.equal((await call(paul, 'GET', '/api/moi')).status, 401); const no = await login('paul'); assert.deepEqual([no.status, no.body.error.code], [403, 'compte.suspendu'])
  assert.equal((await call(nobody, 'POST', '/api/auth/connexion', { login: 'paul', password: 'faux-mot-de-passe' })).status, 401)
  assert.equal(active(g.members[1]!).status, 'active'); assert.equal((await call(chef, 'GET', '/api/admin/comptes?etat=suspendus')).body.rows[0].name, 'paul')
  await call(chef, 'PUT', `/api/admin/comptes/${paul.id}/suspension`, { on: false }); const back = await login('paul'); assert.equal(back.status, 200); paul.cookie = back.cookie.split(';')[0]!
})
test('supprimer puis rétablir rend tout : identité, groupes, rôle, agenda', async () => {
  insert('personal_events', { id: uid(), user_id: marie.id, title: 'Dentiste', starts_at: now(), created_at: now(), updated_at: now() })
  const before = get('SELECT * FROM users WHERE id = ?', marie.id)!
  assert.equal((await call(chef, 'DELETE', `/api/admin/comptes/${marie.id}`)).status, 200)
  assert.equal((await login('marie')).status, 401); assert.equal((await call(marie, 'GET', '/api/moi')).status, 401)
  const seen = (await call(zoe, 'GET', `/api/groupes/${g.id}`)).body.members; assert.ok(!JSON.stringify(seen).includes('marie')) // anonyme pour les autres, tout de suite
  assert.equal(active(g.members[1]!).role, 'admin') // le groupe garde un admin
  const trash = (await call(chef, 'GET', '/api/admin/corbeille')).body
  assert.deepEqual([trash.accounts[0].name, trash.accounts[0].by, trash.accounts[0].daysLeft, trash.groups[0].name, trash.groups[0].members], ['marie', 'admin', 30, 'Rien que moi', 0])
  assert.equal((await call(chef, 'POST', `/api/admin/groupes/${solo.id}/restauration`)).status, 409)
  assert.ok(!JSON.stringify(trash).includes('password'))
  assert.equal((await call(chef, 'POST', `/api/admin/comptes/${marie.id}/restauration`)).status, 200)
  assert.deepEqual(get('SELECT * FROM users WHERE id = ?', marie.id), before)
  assert.deepEqual([{ ...active(g.members[0]!) }, active(g.members[1]!).role], [{ status: 'active', role: 'admin' }, 'member'])
  const back = await login('marie'); marie.cookie = back.cookie.split(';')[0]!
  assert.deepEqual(back.body.groups.map((x: any) => x.name).sort(), ['Copains', 'Rien que moi']); assert.equal(get('SELECT count(*) n FROM personal_events WHERE user_id = ?', marie.id)!.n, 1)
  assert.equal((await call(chef, 'POST', `/api/admin/comptes/${marie.id}/restauration`)).status, 404)
})
test('suppression par la personne : seul admin refusé, sinon rétablissable ; adresse reprise signalée', async () => {
  assert.equal((await call(marie, 'DELETE', '/api/moi', { password: PASS })).status, 409)
  assert.equal((await call(zoe, 'DELETE', '/api/moi', { password: PASS })).status, 200)
  const again = await call(nobody, 'POST', '/api/auth/inscription', { email: 'zoe@exemple.test', username: 'zoe', displayName: 'Zoé bis', password: PASS }); assert.equal(again.status, 201)
  assert.equal((await call(chef, 'POST', `/api/admin/comptes/${zoe.id}/restauration`)).status, 409)
  await deleteAccount(again.body.id, 'admin'); assert.equal((await call(chef, 'POST', `/api/admin/comptes/${zoe.id}/restauration`)).status, 200); assert.equal((await login('zoe')).body.displayName, 'zoe')
})
test('au bout de 30 jours : effacé pour de bon', async () => {
  const leo = user('leo'), own = group('À Léo', leo); await deleteAccount(leo.id, 'user')
  const old = new Date(Date.now() - 31 * 864e5).toISOString(); run('UPDATE deleted_users SET deleted_at = ? WHERE user_id = ?', old, leo.id); run('UPDATE groups SET deleted_at = ? WHERE id = ?', old, own.id)
  assert.equal((await call(chef, 'POST', `/api/admin/comptes/${leo.id}/restauration`)).status, 404)
  await purgeAccounts(); await purge(); assert.equal(get('SELECT 1 FROM deleted_users WHERE user_id = ?', leo.id), undefined); assert.equal(get('SELECT 1 FROM groups WHERE id = ?', own.id), undefined)
  assert.ok(!JSON.stringify(all('SELECT * FROM users WHERE id = ?', leo.id)).includes('leo'))
})
test('groupe supprimé par son admin, restauré par la plateforme', async () => {
  assert.equal((await call(marie, 'DELETE', `/api/groupes/${g.id}`)).status, 200); assert.equal((await call(paul, 'GET', `/api/groupes/${g.id}`)).status, 404)
  assert.equal((await call(chef, 'POST', `/api/admin/groupes/${g.id}/restauration`)).status, 200); assert.equal((await call(paul, 'GET', `/api/groupes/${g.id}`)).status, 200)
})
test('suggestions : envoi, réponse, statut, notification, note privée', async () => {
  const t = (await call(paul, 'POST', '/api/moi/suggestions', { kind: 'idea', title: 'Mode avion', body: 'Ce serait bien.' })).body, url = `/api/admin/demandes/${t.id}`
  assert.equal((await call(marie, 'GET', `/api/moi/suggestions/${t.id}`)).status, 404); assert.equal((await call(chef, 'GET', '/api/admin/direct')).body.newTickets, 1)
  await call(chef, 'PATCH', url, { note: 'Secret interne' }); await call(chef, 'PATCH', url, { status: 'doing' }); const full = (await call(chef, 'POST', `${url}/reponses`, { body: 'Bonne idée' })).body
  assert.deepEqual([full.author, full.status, full.note, full.waiting], ['paul', 'doing', 'Secret interne', false])
  assert.deepEqual(all('SELECT title FROM notifications WHERE user_id = ? ORDER BY rowid', paul.id).map((n) => n.title), ['Ta suggestion est en cours', 'Réponse à ta suggestion'])
  const seen = (await call(paul, 'GET', `/api/moi/suggestions/${t.id}`)).body; assert.equal(seen.thread[0].body, 'Bonne idée'); assert.ok(!JSON.stringify(seen).includes('Secret'))
  assert.equal(get('SELECT count(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', paul.id)!.n, 0)
  await call(paul, 'POST', `/api/moi/suggestions/${t.id}/reponses`, { body: 'Merci' }); assert.equal((await call(chef, 'GET', url)).body.waiting, true)
})
test('statistiques justes, sans contenu ; personnes en ligne', async () => {
  const f = (await call(marie, 'POST', `/api/groupes/${g.id}/listes`, { title: 'Titre privé' })).body; await call(marie, 'POST', `/api/groupes/${g.id}/listes/${f.id}/articles`, { label: 'Article privé' })
  const stop = new AbortController(), live = await fetch(`${origin}/api/moi/temps-reel`, { headers: { cookie: marie.cookie }, signal: stop.signal }); assert.equal(live.status, 200)
  assert.deepEqual((await call(chef, 'GET', '/api/admin/direct')).body, { users: 1, screens: 1, newTickets: 0 })
  for (const span of ['7', '30', '90', '365']) {
    const { status, body: s } = await call(chef, 'GET', `/api/admin/stats?jours=${span}`); assert.equal(status, 200); assert.equal(s.days.length, Number(span))
    const of = (k: string) => s.series.find((x: any) => x.key === k); assert.deepEqual([of('listes').period, of('articles').period, of('articles').values.at(-1)], [1, 1, 1])
    assert.equal(s.accounts.total, get('SELECT count(*) n FROM users WHERE deleted_at IS NULL')!.n); assert.ok(s.accounts.active1 >= 2 && s.actives.at(-1) >= 1); assert.equal(s.peaks.at(-1), 1); assert.equal(s.last24.at(-1).users, 1)
    assert.equal(s.groups.total, 2); assert.equal(s.groups.active, 1); assert.ok(!/Titre privé|Article privé|Copains|marie/i.test(JSON.stringify(s)))
  }
  stop.abort(); await new Promise((ok) => setTimeout(ok, 50)); assert.equal((await call(chef, 'GET', '/api/admin/direct')).body.users, 0)
  const list = (await call(chef, 'GET', '/api/admin/groupes?tri=activite')).body; assert.deepEqual([list.rows[0].name, list.rows[0].members], ['Copains', 3]); assert.deepEqual(Object.keys(list.rows[0]).sort(), ['createdAt', 'id', 'lastActivityAt', 'members', 'name'])
  assert.equal((await call(chef, 'GET', '/api/admin/comptes?q=%25')).body.total, 0); assert.equal((await call(chef, 'GET', '/api/admin/comptes?q=mari&tri=vu')).body.total, 1)
  assert.ok((await call(chef, 'GET', '/api/admin/historique')).body.length >= 6)
})
test('mot de passe administrateur et déconnexion', async () => {
  assert.equal((await call(chef, 'POST', '/api/admin/mot-de-passe', { current: 'faux', password: 'un-nouveau-secret' })).status, 403)
  assert.equal((await call(chef, 'POST', '/api/admin/mot-de-passe', { current: PASS, password: 'un-nouveau-secret' })).status, 200)
  assert.equal((await call(chef, 'POST', '/api/admin/deconnexion')).status, 200); assert.equal((await call(chef, 'GET', '/api/admin/session')).status, 401)
  for (let i = 0; i < 9; i++) await call(nobody, 'POST', '/api/admin/connexion', { login: 'chef', password: 'faux' }); assert.equal((await call(nobody, 'POST', '/api/admin/connexion', { login: 'chef', password: 'un-nouveau-secret' })).status, 429)
})
