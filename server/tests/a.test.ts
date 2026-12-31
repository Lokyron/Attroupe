import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { AddressInfo, Server } from 'node:net'

const dir = mkdtempSync(join(tmpdir(), 'attroupe-a-'))
process.env.ATTROUPE_DATA_DIR = dir
delete process.env.ATTROUPE_DB
delete process.env.ATTROUPE_BREVO_API_KEY
const { app } = await import('../app.ts')
const { get, run } = await import('../lib/db.ts')

let server: Server, base: string
async function start() {
  server = app.listen(0)
  await new Promise((ok) => server.once('listening', ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
after(() => { (server as any).closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })

function client() {
  let cookie = ''
  return async (method: string, path: string, body?: unknown, origin = base) => {
    const r = await fetch(base + path, { method, headers: { origin, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]!
    const text = await r.text()
    return { status: r.status, body: (r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as any, headers: r.headers }
  }
}
type Client = ReturnType<typeof client>
async function signup(name: string) {
  const c = client()
  const r = await c('POST', '/api/auth/inscription', { email: `${name}@exemple.test`, username: name, password: 'motdepasse-de-test', displayName: name })
  assert.equal(r.status, 201)
  return { c, me: r.body }
}
const ok = async (c: Client, method: string, path: string, body?: unknown) => {
  const r = await c(method, path, body)
  assert.ok(r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}
const soon = (days: number, hour = 18) => { const d = new Date(Date.now() + days * 864e5); d.setUTCHours(hour, 0, 0, 0); return d.toISOString() }

let alice: Awaited<ReturnType<typeof signup>>, bob: typeof alice, eve: typeof alice
let g: string, other: string

before(async () => {
  await start()
  ;[alice, bob, eve] = [await signup('alice'), await signup('bob'), await signup('eve')]
  g = (await ok(alice.c, 'POST', '/api/groupes', { name: 'Les copains' })).id
  other = (await ok(eve.c, 'POST', '/api/groupes', { name: 'Ailleurs' })).id
})

test('inscription, connexion, origine refusée', async () => {
  assert.equal(alice.me.emailVerified, true)
  const c = client()
  assert.equal((await c('POST', '/api/auth/connexion', { login: 'alice', password: 'motdepasse-de-test' }, 'https://mechant.test')).status, 403)
  for (const login of ['alice', 'inconnu']) assert.equal((await c('POST', '/api/auth/connexion', { login, password: 'faux-faux-faux' })).status, 401)
  assert.equal((await c('POST', '/api/auth/connexion', { login: 'ALICE@exemple.test', password: 'motdepasse-de-test' })).status, 200)
  assert.equal((await c('GET', '/api/moi')).body.username, 'alice')
  assert.equal((await c('POST', '/api/auth/inscription', { email: 'alice@exemple.test', username: 'autre', password: 'motdepasse-de-test', displayName: 'x' })).body.error.code, 'compte.existe')
  await ok(c, 'POST', '/api/auth/deconnexion')
  assert.equal((await c('GET', '/api/moi')).status, 401)
})

test('invitations par lien et par pseudo', async () => {
  const link = await ok(alice.c, 'POST', `/api/groupes/${g}/invitations`, { link: true })
  const token = link.url.split('#jeton=')[1]
  assert.equal((await ok(client(), 'POST', '/api/invitations/apercu', { token })).groupName, 'Les copains')
  await ok(bob.c, 'POST', '/api/invitations/acceptation', { token })
  assert.equal((await bob.c('GET', `/api/groupes/${g}/invitations`)).status, 403)

  const carl = await signup('carl')
  const yes = await alice.c('POST', `/api/groupes/${g}/invitations`, { username: 'carl' })
  const no = await alice.c('POST', `/api/groupes/${g}/invitations`, { username: 'personne' })
  assert.deepEqual([yes.status, yes.body], [no.status, no.body])
  const [invitation] = await ok(carl.c, 'GET', '/api/moi/invitations')
  assert.equal((await eve.c('POST', `/api/moi/invitations/${invitation.id}/acceptation`)).status, 404)
  await ok(carl.c, 'POST', `/api/moi/invitations/${invitation.id}/acceptation`)
  assert.equal((await ok(alice.c, 'GET', `/api/groupes/${g}`)).members.length, 3)

  await ok(alice.c, 'POST', `/api/groupes/${g}/invitations`, { emails: ['eve@exemple.test'] })
  const [byEmail] = (await ok(alice.c, 'GET', `/api/groupes/${g}/invitations`)).filter((i: any) => i.kind === 'email')
  assert.equal((await eve.c('POST', `/api/moi/invitations/${byEmail.id}/acceptation`)).status, 404)
  await ok(alice.c, 'DELETE', `/api/groupes/${g}/invitations/${link.id}`)
  assert.equal((await eve.c('POST', '/api/invitations/acceptation', { token })).status, 410)
})

test('dernier admin', async () => {
  assert.equal((await alice.c('POST', `/api/groupes/${g}/depart`)).body.error.code, 'groupe.dernier_admin')
  const m = (await ok(alice.c, 'GET', `/api/groupes/${g}`)).myMembershipId
  assert.equal((await alice.c('PATCH', `/api/groupes/${g}/membres/${m}`, { role: 'member' })).status, 409)
  assert.equal((await alice.c('DELETE', `/api/groupes/${g}/membres/${m}`)).status, 409)
  assert.equal((await alice.c('DELETE', '/api/moi', { password: 'motdepasse-de-test' })).status, 409)
})

test('événement, présence, sondage converti, accueil', async () => {
  const e = await ok(alice.c, 'POST', `/api/groupes/${g}/evenements`, { title: 'Raclette', startsAt: soon(3) })
  assert.equal(e.myPresence, 'yes')
  assert.ok(e.threadId)
  const after = await ok(bob.c, 'PUT', `/api/groupes/${g}/evenements/${e.id}/ma-presence`, { status: 'yes', guests: 2 })
  assert.deepEqual([after.going.length, after.expected, after.canEdit], [2, 4, false])
  assert.equal((await bob.c('PATCH', `/api/groupes/${g}/evenements/${e.id}`, { title: 'x' })).status, 403)

  const poll = await ok(alice.c, 'POST', `/api/groupes/${g}/sondages`, { kind: 'date', title: 'Rando', options: [{ startsAt: soon(10) }, { startsAt: soon(11) }] })
  assert.equal((await ok(bob.c, 'GET', '/api/moi/accueil')).openPolls.length, 1)
  const voted = await ok(bob.c, 'PUT', `/api/groupes/${g}/sondages/${poll.id}/options/${poll.options[1].id}/mon-vote`, { value: 'yes' })
  assert.equal(voted.bestOptionId, poll.options[1].id)
  assert.ok(voted.leader)
  const converted = await ok(alice.c, 'POST', `/api/groupes/${g}/sondages/${poll.id}/conversion`, {})
  assert.equal(converted.startsAt, soon(11))
  assert.equal(converted.going.length, 2)
  assert.equal((await alice.c('POST', `/api/groupes/${g}/sondages/${poll.id}/conversion`, {})).status, 409)

  const home = await ok(bob.c, 'GET', '/api/moi/accueil')
  assert.equal(home.nextEvents.length, 2)
  // « Mon anniv » vu par un autre : la carte doit dire de qui.
  assert.ok(home.nextEvents.every((x: any) => x.author.userId === alice.me.id && x.author.displayName))
  await ok(alice.c, 'DELETE', `/api/groupes/${g}/evenements/${e.id}`)
  assert.equal((await bob.c('PUT', `/api/groupes/${g}/evenements/${e.id}/ma-presence`, { status: 'no' })).body.error.code, 'evenement.annule')
  await ok(bob.c, 'GET', '/api/moi/export')
  await ok(bob.c, 'GET', '/api/moi/connaissances')
  await ok(alice.c, 'GET', `/api/groupes/${g}/stats`)
  await ok(alice.c, 'GET', `/api/groupes/${g}/journal`)
})

test('visibilité « occupé » : le titre ne fuit pas', async () => {
  await ok(bob.c, 'POST', '/api/moi/agenda', { title: 'Dentiste secret', startsAt: soon(5, 9), endsAt: soon(5, 10) })
  const day = soon(5).slice(0, 10)
  const url = `/api/groupes/${g}/disponibilites?du=${day}&au=${day}`
  let r = await ok(alice.c, 'GET', url)
  assert.equal(r.slots.length, 1)
  assert.equal(r.slots[0].title, null)
  assert.equal(r.days[0].busy.length, 1)
  assert.ok(!JSON.stringify(r).includes('Dentiste'))
  await ok(bob.c, 'PATCH', '/api/moi', { agendaVisibility: 'details' })
  r = await ok(alice.c, 'GET', url)
  assert.equal(r.slots[0].title, 'Dentiste secret')
  await ok(bob.c, 'PATCH', '/api/moi', { agendaVisibility: 'none' })
  r = await ok(alice.c, 'GET', url)
  assert.equal(r.slots.length, 0)
  assert.ok(![...r.days[0].free, ...r.days[0].busy].some((m: any) => m.userId === bob.me.id))
  const conflicts = await ok(bob.c, 'GET', `/api/moi/agenda/conflits?debut=${soon(5, 9)}&fin=${soon(5, 11)}`)
  assert.equal(conflicts.length, 1)
})

test('ICS importé : textes à part des créneaux, récurrences, transparents ignorés', async () => {
  const { parseIcs } = await import('../routes/agenda-sources.ts')
  const at = (n: number) => soon(n, 8).replace(/[-:]|\.000/g, '')
  const ev = (uid: string, extra: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:secret\r\n${extra}\r\nEND:VEVENT\r\n`
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ev('a', `DTSTART:${at(1)}\r\nDURATION:PT1H\r\nRRULE:FREQ=DAILY;COUNT=3`)}${ev('b', `DTSTART:${at(2)}\r\nDTEND:${at(3)}\r\nTRANSP:TRANSPARENT`)}${ev('c', `DTSTART:${at(2)}\r\nDTEND:${at(3)}\r\nSTATUS:CANCELLED`)}END:VCALENDAR\r\n`
  const slots = parseIcs(ics, 'Europe/Paris')
  assert.equal(slots.length, 3)
  assert.ok(slots.every((s) => s.details.title === 'secret' && !JSON.stringify({ ...s, details: null }).includes('secret')))
  const r = await alice.c('POST', '/api/moi/agenda-sources', { url: 'webcal://127.0.0.1/x.ics' })
  assert.equal(r.body.error.code, 'agenda.url_refusee')
})

test('Google : état vérifié, liaison par adresse attestée, compte créé une seule fois', async () => {
  const { config } = await import('../lib/config.ts')
  const real = globalThis.fetch
  let profile: Record<string, unknown> = {}
  config.googleId = 'id'; config.googleSecret = 'secret'
  globalThis.fetch = (async (url: any, o: any) => String(url).startsWith('https://oauth2.googleapis.com/') ? Response.json({ access_token: 'x' })
    : String(url).startsWith('https://openidconnect.googleapis.com/') ? Response.json(profile) : real(url, o)) as typeof fetch
  const enter = async (p: Record<string, unknown>, forged = false) => {
    profile = p
    const a = await real(`${base}/api/auth/google`, { redirect: 'manual' })
    const state = new URL(a.headers.get('location')!).searchParams.get('state')
    const r = await real(`${base}/api/auth/google/retour?code=c&state=${forged ? 'faux' : state}`, { redirect: 'manual', headers: { cookie: a.headers.get('set-cookie')!.split(';')[0]! } })
    const session = r.headers.getSetCookie().find((c) => c.startsWith('attroupe=') && !c.startsWith('attroupe=;'))
    return { to: r.headers.get('location'), me: session ? await (await real(`${base}/api/moi`, { headers: { cookie: session.split(';')[0]! } })).json() as any : null }
  }
  try {
    const email = get('SELECT email FROM users ORDER BY created_at LIMIT 1')!.email
    const owner = get('SELECT id FROM users WHERE email = ?', email)!.id
    assert.equal((await enter({ sub: 'g0', email, email_verified: true }, true)).me, null)
    assert.deepEqual(await enter({ sub: 'g1', email, email_verified: false }), { to: '/connexion?google=adresse', me: null })
    assert.equal((await enter({ sub: 'g1', email, email_verified: true })).me.id, owner)
    assert.equal((await enter({ sub: 'g1', email: 'change@exemple.test', email_verified: false })).me.id, owner)
    const fresh = (await enter({ sub: 'g2', email: 'nouvelle.tete@exemple.test', email_verified: true, name: 'Nouvelle Tête' })).me
    assert.equal(fresh.displayName, 'Nouvelle Tête')
    assert.equal((await enter({ sub: 'g2', email: 'nouvelle.tete@exemple.test', email_verified: true })).me.id, fresh.id)
    assert.equal((await client()('POST', '/api/auth/connexion', { login: 'nouvelle.tete@exemple.test', password: 'x' })).status, 401)
    // Compte jamais confirmé : son mot de passe d'origine ne marche plus après la liaison.
    const c = client(); await c('POST', '/api/auth/inscription', { email: 'pre@exemple.test', username: 'preempte', displayName: 'P', password: 'motdepasse-long' })
    run("UPDATE users SET email_verified_at = NULL WHERE username = 'preempte'")
    assert.ok((await enter({ sub: 'g3', email: 'pre@exemple.test', email_verified: true })).me)
    assert.equal((await c('GET', '/api/moi')).status, 401)
    assert.equal((await client()('POST', '/api/auth/connexion', { login: 'preempte', password: 'motdepasse-long' })).status, 401)
  } finally { globalThis.fetch = real; config.googleId = null; config.googleSecret = null }
})

test('cloisonnement', async () => {
  const e = await ok(alice.c, 'POST', `/api/groupes/${g}/evenements`, { title: 'Privé', startsAt: soon(4) })
  const poll = await ok(alice.c, 'POST', `/api/groupes/${g}/sondages`, { kind: 'choice', title: 'Privé', options: [{ label: 'a' }, { label: 'b' }] })
  const group = await ok(alice.c, 'GET', `/api/groupes/${g}`)
  const m = group.myMembershipId
  const inv = (await ok(alice.c, 'GET', `/api/groupes/${g}/invitations`))[0].id
  const day = soon(1).slice(0, 10)
  const routes: [string, string, unknown?][] = [
    ['GET', ''], ['PATCH', '', { name: 'x' }], ['DELETE', ''], ['PUT', '/couverture'], ['DELETE', '/couverture'],
    ['PATCH', `/membres/${m}`, { role: 'member' }], ['DELETE', `/membres/${m}`], ['POST', '/depart'],
    ['GET', '/invitations'], ['POST', '/invitations', { link: true }], ['DELETE', `/invitations/${inv}`],
    ['GET', '/stats'], ['GET', '/journal'], ['GET', '/corbeille'], ['POST', `/corbeille/poll/${poll.id}/restauration`],
    ['GET', '/evenements'], ['POST', '/evenements', { title: 'x', startsAt: soon(1) }], ['GET', `/evenements/${e.id}`], ['PATCH', `/evenements/${e.id}`, { title: 'x' }],
    ['DELETE', `/evenements/${e.id}`], ['PUT', `/evenements/${e.id}/ma-presence`, { status: 'yes' }], ['POST', `/evenements/${e.id}/organisateurs/${m}`], ['DELETE', `/evenements/${e.id}/organisateurs/${m}`],
    ['GET', `/disponibilites?du=${day}&au=${day}`], ['GET', '/sondages'], ['POST', '/sondages', {}], ['GET', `/sondages/${poll.id}`], ['PATCH', `/sondages/${poll.id}`, { title: 'x' }], ['DELETE', `/sondages/${poll.id}`],
    ['POST', `/sondages/${poll.id}/options`, { label: 'c' }], ['DELETE', `/sondages/${poll.id}/options/${poll.options[0].id}`],
    ['PUT', `/sondages/${poll.id}/options/${poll.options[0].id}/mon-vote`, { value: 'yes' }], ['POST', `/sondages/${poll.id}/conversion`, {}], ['GET', '/temps-reel'],
  ]
  // eve est admin de son propre groupe : ni par le groupe d'Alice, ni en glissant ses identifiants dans le sien.
  for (const [method, path, body] of routes) assert.equal((await eve.c(method, `/api/groupes/${g}${path}`, body)).status, 404, `${method} ${path}`)
  const forged = routes.filter(([, path]) => [e.id, poll.id, inv, `/membres/${m}`, `/organisateurs/${m}`].some((id) => path.includes(id)))
  for (const [method, path, body] of forged) assert.equal((await eve.c(method, `/api/groupes/${other}${path}`, body)).status, 404, `forgé ${method} ${path}`)
  assert.equal((await eve.c('POST', `/api/groupes/${other}/evenements`, { title: 'x', startsAt: soon(1), hostMembershipId: m })).status, 400)
  const own = await ok(eve.c, 'POST', `/api/groupes/${other}/sondages`, { kind: 'date', title: 'à moi', options: [{ startsAt: soon(1) }, { startsAt: soon(2) }] })
  assert.equal((await eve.c('POST', `/api/groupes/${other}/sondages/${own.id}/conversion`, { optionId: poll.options[0].id })).status, 404)
  assert.equal((await eve.c('POST', '/api/moi/flux-ical', { groupId: g })).status, 404)
  assert.equal((await ok(alice.c, 'GET', `/api/groupes/${g}/evenements/${e.id}`)).title, 'Privé')
})

test('flux iCal : vide après retrait du membre ; corbeille et purge', async () => {
  const feed = await ok(bob.c, 'POST', '/api/moi/flux-ical', { groupId: g })
  const path = new URL(feed.url).pathname
  const first = await client()('GET', path)
  assert.match(first.body, /BEGIN:VEVENT/)
  assert.match(first.body, /STATUS:CANCELLED/)
  assert.ok(first.body.split('\r\n').every((l: string) => Buffer.byteLength(l) <= 75))
  // fetch ajouterait « Cache-Control: no-cache » : on interroge comme un agenda, avec node:http.
  const cached = await new Promise<number>((done) => request(base + path, { headers: { 'if-none-match': first.headers.get('etag')! } }, (r) => { r.resume(); done(r.statusCode!) }).end())
  assert.equal(cached, 304)

  const bobMember = (await ok(bob.c, 'GET', `/api/groupes/${g}`)).myMembershipId
  await ok(alice.c, 'DELETE', `/api/groupes/${g}/membres/${bobMember}`)
  assert.doesNotMatch((await client()('GET', path)).body, /BEGIN:VEVENT/)
  assert.equal((await bob.c('GET', `/api/groupes/${g}`)).status, 404)

  const poll = (await ok(alice.c, 'GET', `/api/groupes/${g}/sondages`))[0]
  await ok(alice.c, 'DELETE', `/api/groupes/${g}/sondages/${poll.id}`)
  assert.equal((await ok(alice.c, 'GET', `/api/groupes/${g}/corbeille`)).length, 1)
  await ok(alice.c, 'POST', `/api/groupes/${g}/corbeille/poll/${poll.id}/restauration`)
  await ok(alice.c, 'DELETE', `/api/groupes/${g}/sondages/${poll.id}`)

  const { purge } = await import('../routes/groupes.ts')
  await ok(alice.c, 'DELETE', `/api/groupes/${g}`)
  assert.equal((await ok(alice.c, 'GET', '/api/moi/groupes-supprimes')).length, 1)
  run('UPDATE groups SET deleted_at = ? WHERE id = ?', new Date(Date.now() - 31 * 864e5).toISOString(), g)
  await purge()
  assert.equal(get('SELECT 1 FROM groups WHERE id = ?', g), undefined)
  await ok(alice.c, 'DELETE', '/api/moi', { password: 'motdepasse-de-test' })
  assert.equal((await alice.c('GET', '/api/moi')).status, 401)
})

test('temps réel : un seul flux, limité à mes groupes', async () => {
  const [u, v] = [await signup('carla'), await signup('diego')]
  const mine = await ok(u.c, 'POST', '/api/groupes', { name: 'À moi' }); const his = await ok(v.c, 'POST', '/api/groupes', { name: 'À lui' })
  const login = await fetch(`${base}/api/auth/connexion`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ login: 'carla', password: 'motdepasse-de-test' }) })
  const stop = new AbortController()
  const reader = (await fetch(`${base}/api/moi/temps-reel`, { headers: { cookie: login.headers.get('set-cookie')!.split(';')[0]! }, signal: stop.signal })).body!.getReader()
  await ok(v.c, 'POST', `/api/groupes/${his.id}/evenements`, { title: 'Secret', startsAt: soon(3) })
  await ok(u.c, 'POST', `/api/groupes/${mine.id}/evenements`, { title: 'Visible', startsAt: soon(3) })
  let text = ''; while (!text.includes(mine.id)) text += new TextDecoder().decode((await reader.read()).value)
  stop.abort()
  assert.ok(!text.includes(his.id))
})

test("un membre retiré ne revient pas par un lien encore valide", async () => {
  const [alice, bob] = [await signup('anna'), await signup('basile')]
  const h = await ok(alice.c, 'POST', '/api/groupes', { name: 'Porte fermée' })
  const link = await ok(alice.c, 'POST', `/api/groupes/${h.id}/invitations`, { link: true })
  const token = link.url.split('#jeton=')[1]
  await ok(bob.c, 'POST', '/api/invitations/acceptation', { token })
  const m = (await ok(alice.c, 'GET', `/api/groupes/${h.id}`)).members.find((x: any) => x.userId === bob.me.id)
  await ok(alice.c, 'DELETE', `/api/groupes/${h.id}/membres/${m.id}`)
  assert.equal((await bob.c('POST', '/api/invitations/acceptation', { token })).status, 403)
  assert.equal((await bob.c('GET', `/api/groupes/${h.id}`)).status, 404)
})
