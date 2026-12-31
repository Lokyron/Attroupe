// Fait vivre la démonstration locale : crée le compte de test, étoffe la bande, puis anime les faux amis.
// `docker compose --profile demo up -d demo` ; suppose `npm run seed` déjà passé.
import sharp from 'sharp'
import { hashPassword } from './lib/crypto.ts'
import { all, db, get, insert, now, run, uid } from './lib/db.ts'
import { parisDay } from './lib/mesures.ts'

const BASE = process.env.SEED_URL ?? 'http://localhost:3080'
const DEMO = 'attroupe-demo' // même mot de passe que server/seed.ts
const MINUTES = Number(process.env.DEMO_MINUTES ?? 240)
if (!['localhost', '127.0.0.1', 'attroupe'].includes(new URL(BASE).hostname)) throw new Error('Démonstration réservée à une instance locale.')
if (!get("SELECT 1 FROM users WHERE username = 'lou' AND email = 'lou@exemple.test'")) throw new Error('Lance d’abord `npm run seed`.')

type Call = (method: string, path: string, body?: unknown) => Promise<any>
function client(): Call {
  let cookie = ''
  return async (method, path, body) => {
    const form = body instanceof FormData
    const r = await fetch(`${BASE}/api${path}`, { method, headers: { origin: BASE, cookie, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined })
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie
    const data = await r.json()
    if (!r.ok) throw new Error(`${method} ${path} : ${r.status} ${JSON.stringify(data)}`)
    return data
  }
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]!
const at = (days: number, h: number, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.toISOString() }
const day = (n: number) => at(n, 12).slice(0, 10)
/** Vieillit une ligne pour que l'historique ne date pas d'il y a cinq minutes. Noms de table fixes. */
const age = (table: 'messages' | 'expenses' | 'albums' | 'photos', id: string, when: string) => run(`UPDATE ${table} SET created_at = ? WHERE id = ?`, when, id)

const names: Record<string, string> = { lou: 'Lou', sam: 'Sam', noa: 'Noa', ines: 'Inès', malo: 'Malo', zoe: 'Zoé', jade: 'Jade', remi: 'Rémi', theo: 'Théo' }
const c: Record<string, Call> = {}
for (const [u, displayName] of Object.entries(names)) {
  c[u] = client()
  if (get('SELECT 1 FROM users WHERE username = ?', u)) await c[u]!('POST', '/auth/connexion', { login: u, password: DEMO })
  else await c[u]!('POST', '/auth/inscription', { email: `${u}@exemple.test`, username: u, displayName, password: DEMO })
}
const friends = Object.keys(names).filter((u) => u !== 'theo')
const groups = async (u: string): Promise<any[]> => (await c[u]!('GET', '/moi')).groups

// ---------- Espace administrateur : compte « admin », quelques suggestions et une fréquentation inventée
if (!get("SELECT 1 FROM admins WHERE login = 'admin'")) insert('admins', { id: uid(), login: 'admin', password_hash: await hashPassword(DEMO), created_at: now() })
if (!get('SELECT 1 FROM requests')) {
  await c.lou!('POST', '/moi/suggestions', { kind: 'suggestion', title: 'Un compte à rebours avant les soirées', body: 'Ce serait sympa de voir les jours restants sur la page du groupe, surtout pour les week-ends.' })
  await c.sam!('POST', '/moi/suggestions', { kind: 'bug', context: 'iPhone, Safari, écran 390 × 844', title: 'Photo de profil à l’envers', body: 'J’ai pris la photo avec le téléphone couché et elle s’affiche tournée.' })
  await c.jade!('POST', '/moi/suggestions', { kind: 'suggestion', title: 'Trier les dépenses par personne', body: 'Pour l’instant c’est par date. Par personne, on s’y retrouverait mieux à la fin du séjour.' })
}
if (get('SELECT count(*) n FROM active_days')!.n < 50) {
  const users = all('SELECT id FROM users WHERE deleted_at IS NULL').map((u) => u.id as string)
  for (let d = 45; d > 0; d--) {
    const date = new Date(Date.now() - d * 864e5), weekend = [0, 5, 6].includes(date.getDay())
    for (const u of users) if (Math.random() < (weekend ? .8 : .45)) run('INSERT OR IGNORE INTO active_days (day, user_id) VALUES (?, ?)', parisDay(date), u)
  }
  for (let h = 45 * 24; h > 0; h--) {
    const t = new Date(Date.now() - h * 36e5), busy = [.1, 0, 0, 0, 0, 0, .1, .3, .4, .3, .3, .4, .7, .5, .3, .3, .4, .5, .8, 1, 1, .9, .6, .3][t.getHours()]!
    run('INSERT OR IGNORE INTO presence (at, users) VALUES (?, ?)', `${t.toISOString().slice(0, 13)}:00:00.000Z`, Math.round(Math.random() * busy * users.length * .7))
  }
}

// ---------- Images dessinées (aucune vraie personne)
const pal = ['#8fe3be', '#ff6b7d', '#ffd23f', '#8abfff', '#ffaa7a', '#dda8ec']; const ink = '#06281e'
const face = (i: number) => {
  const bg = pal[i % 6]!; const hair = [ink, '#7a3b1d', '#c9772b', '#3b1d4a', '#5a1626', '#1f4e79', '#0b3d2e', '#a33a2a'][i % 8]!; const skin = ['#f6c9a4', '#8d5a3b', '#e9b08a', '#c98a5e'][i % 4]!
  const top = i % 3 === 0 ? `<path d="M130 235a126 126 0 0 1 252 0c-60-50-150-62-252 0z" fill="${hair}"/>` : i % 3 === 1 ? `<path d="M118 330V230a138 138 0 0 1 276 0v100c-30-20-26-110-50-126-60 34-130 30-176 0-24 20-20 106-50 126z" fill="${hair}"/>` : `<circle cx="256" cy="112" r="52" fill="${hair}"/><path d="M130 240a126 118 0 0 1 252 0c-80-70-172-70-252 0z" fill="${hair}"/>`
  const eyes = i % 2 ? `<circle cx="212" cy="262" r="30" fill="none" stroke="${ink}" stroke-width="9"/><circle cx="300" cy="262" r="30" fill="none" stroke="${ink}" stroke-width="9"/><path d="M242 262h28" stroke="${ink}" stroke-width="9"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${bg}"/><rect x="116" y="400" width="280" height="300" rx="140" fill="${pal[(i + 3) % 6]}"/><circle cx="256" cy="260" r="124" fill="${skin}"/>${top}<circle cx="212" cy="262" r="11" fill="${ink}"/><circle cx="300" cy="262" r="11" fill="${ink}"/>${eyes}<path d="M212 316q44 ${26 + (i % 3) * 14} 88 0" stroke="${ink}" stroke-width="11" stroke-linecap="round" fill="none"/></svg>`
}
const people = (n: number, y: number, r: number, w = 1200) => Array.from({ length: n }, (_, k) => { const x = ((k + .5) * w) / n; const dy = ((k * 61) % 90) - 45; const col = pal[(k * 5 + n) % 6]; return `<circle cx="${x}" cy="${y + dy}" r="${r}" fill="${col}"/><rect x="${x - r}" y="${y + dy + r * 1.15}" width="${r * 2}" height="1200" rx="${r}" fill="${col}"/>` }).join('')
const scenes: Record<string, (i: number) => string> = {
  montagne: (i) => `<rect width="1200" height="900" fill="${['#8abfff', '#ffaa7a', '#bfe0ff'][i % 3]}"/><circle cx="${250 + i * 190}" cy="190" r="80" fill="#ffd23f"/><path d="M-50 900 330 ${280 + i * 30} 560 560 820 ${220 + i * 25} 1300 900z" fill="#0b3d2e"/><path d="M-50 900 260 610 520 760 900 560 1300 900z" fill="#2b6a55"/>${i % 2 ? people(4, 690, 34, 700) : ''}`,
  table: (i) => `<rect width="1200" height="900" fill="${['#5a1626', '#3b1d4a', '#0b3d2e'][i % 3]}"/>${people(6, 300, 62)}<rect y="560" width="1200" height="340" fill="#ffd23f"/>${Array.from({ length: 5 }, (_, k) => `<circle cx="${150 + k * 225}" cy="${700 + (k % 2) * 50}" r="78" fill="#fff"/><circle cx="${150 + k * 225}" cy="${700 + (k % 2) * 50}" r="${34 + ((k + i) % 3) * 9}" fill="${pal[(k + i) % 6]}"/>`).join('')}`,
  plage: (i) => `<rect width="1200" height="900" fill="${['#ffaa7a', '#8abfff', '#dda8ec'][i % 3]}"/><circle cx="${880 - i * 170}" cy="330" r="120" fill="#ffd23f"/><rect y="440" width="1200" height="220" fill="#1f6f8b"/><rect y="630" width="1200" height="270" fill="#f3d9a4"/>${people(3 + i, 600, 40, 1000)}`,
}
async function shots(kind: string, n: number): Promise<FormData> {
  const form = new FormData()
  for (let i = 0; i < n; i++) form.append('files', new Blob([new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">${scenes[kind]!(i)}</svg>`)).jpeg().toBuffer())], { type: 'image/jpeg' }), `${kind}-${i + 1}.jpg`)
  return form
}

// ---------- Étoffer, une seule fois
async function enrich() {
  for (const [i, u] of friends.entries()) if (u !== 'noa') { const f = new FormData(); f.append('file', new Blob([new Uint8Array(await sharp(Buffer.from(face(i))).png().toBuffer())], { type: 'image/png' }), 'avatar.png'); await c[u]!('PUT', '/moi/avatar', f) }
  const join = async (owner: string, id: string, users: string[]) => { const l = await c[owner]!('POST', `/groupes/${id}/invitations`, { link: true }); for (const u of users) await c[u]!('POST', '/invitations/acceptation', { token: l.url.split('#jeton=')[1] }) }
  const named = async (u: string, name: string) => (await groups(u)).find((g) => g.name === name)
  const bande = await named('lou', 'Les Culs Brisés'); const coloc = await named('sam', 'Coloc rue Oberkampf'); const rando = await named('ines', 'Rando du dimanche')
  await join('lou', bande.id, ['theo', 'jade', 'remi']); await join('sam', coloc.id, ['theo']); await join('ines', rando.id, ['theo', 'jade'])
  const foot = await c.remi!('POST', '/groupes', { name: 'Foot du mardi', emoji: '⚽', color: 'menthe' }); await join('remi', foot.id, ['theo', 'malo', 'sam', 'noa'])
  const jeux = await c.jade!('POST', '/groupes', { name: 'Soirées jeux', emoji: '🎲', color: 'cassis' }); await join('jade', jeux.id, ['zoe', 'noa', 'lou'])
  await c.jade!('POST', `/groupes/${jeux.id}/invitations`, { username: 'theo', message: 'On cherche un cinquième pour Catan.' })
  const M = async (g: any) => Object.fromEntries((await c.theo!('GET', `/groupes/${g.id}`)).members.map((m: any) => [m.displayName, m.id])) as Record<string, string>
  const mb = await M(bande), mc = await M(coloc), mr = await M(rando), mf = await M(foot)

  const event = async (by: string, g: any, input: object, yes: string[], other: Record<string, 'maybe' | 'no'> = {}) => {
    const e = await c[by]!('POST', `/groupes/${g.id}/evenements`, input)
    for (const u of yes) if (u !== by) await c[u]!('PUT', `/groupes/${g.id}/evenements/${e.id}/ma-presence`, { status: 'yes' })
    for (const [u, status] of Object.entries(other)) await c[u]!('PUT', `/groupes/${g.id}/evenements/${e.id}/ma-presence`, { status })
    return e
  }
  const talk = async (g: any, thread: string, ago: number, lines: [string, string][]) => {
    for (const [i, [u, body]] of lines.entries()) { const m = await c[u]!('POST', `/groupes/${g.id}/fils/${thread}/messages`, { body }); age('messages', m.id, new Date(Date.now() - ago * 36e5 + i * 7 * 6e4).toISOString()) }
    run('UPDATE threads SET last_message_at = (SELECT max(created_at) FROM messages WHERE thread_id = ?) WHERE id = ?', thread, thread)
  }
  const spend = async (g: any, m: Record<string, string>, payer: string, label: string, amountMinor: number, ago: number, who: string[], eventId?: string) => {
    const u = Object.keys(names).find((k) => names[k] === payer)!
    const e = await c[u]!('POST', `/groupes/${g.id}/depenses`, { label, amountMinor, currency: 'EUR', payerMembershipId: m[payer], spentOn: day(-ago), eventId, splitMode: 'equal', shares: who.map((w) => ({ membershipId: m[w] })) })
    age('expenses', e.id, at(-ago, 20))
  }
  const album = async (by: string, g: any, title: string, kind: string, n: number, when: number, eventId?: string) => {
    const a = await c[by]!('POST', `/groupes/${g.id}/albums`, { title, ...(eventId ? { eventId } : {}) }); await c[by]!('POST', `/groupes/${g.id}/albums/${a.id}/photos`, await shots(kind, n)); age('albums', a.id, at(when, 22))
  }

  // La bande : du passé, du proche, du lointain
  const gite = await event('zoe', bande, { title: 'Gîte en Ardèche', startsAt: at(-74, 0), endsAt: at(-72, 0), allDay: true, locationName: 'Vallon-Pont-d’Arc' }, ['theo', 'lou', 'sam', 'malo', 'jade'], { noa: 'no' })
  await spend(bande, mb, 'Zoé', 'Gîte, deux nuits', 42000, 74, ['Théo', 'Lou', 'Sam', 'Malo', 'Jade', 'Zoé'], gite.id); await spend(bande, mb, 'Théo', 'Canoës', 15600, 73, ['Théo', 'Lou', 'Sam', 'Malo', 'Jade', 'Zoé'], gite.id); await spend(bande, mb, 'Jade', 'Courses du samedi', 11840, 73, ['Théo', 'Lou', 'Sam', 'Malo', 'Jade', 'Zoé'], gite.id)
  await album('jade', bande, 'Ardèche', 'plage', 4, -72, gite.id)
  const anniv = await event('noa', bande, { title: 'Crémaillère de Noa', startsAt: at(-38, 20), locationName: 'Chez Noa' }, ['theo', 'lou', 'zoe', 'remi', 'ines'], { sam: 'no' }); await album('zoe', bande, 'Crémaillère', 'table', 3, -38, anniv.id)
  await album('lou', bande, 'Réveillon, l’an dernier', 'table', 3, -365)
  const quiz = await event('remi', bande, { title: 'Blind test au Troquet', startsAt: at(1, 20, 30), locationName: 'Le Troquet', locationAddress: '8 place Sathonay, Lyon', arrivalNote: 'Table au fond, au nom de Rémi.', capacity: 8 }, ['zoe', 'jade', 'lou', 'malo'], { ines: 'maybe', noa: 'no' })
  await talk(bande, quiz.threadId, 5, [['remi', 'Table de huit réservée, on est les Culs Brisés sur l’ardoise.'], ['jade', 'Je prends les années 90, personne ne me les vole'], ['malo', 'Et moi les génériques de dessins animés'], ['zoe', 'Théo tu viens ? Il nous faut quelqu’un sur le rock']])
  const raclette = (await c.theo!('GET', `/groupes/${bande.id}/evenements?du=${day(0)}`)).find((e: any) => e.title === 'Raclette chez Malo')
  if (raclette) { await c.theo!('PUT', `/groupes/${bande.id}/evenements/${raclette.id}/ma-presence`, { status: 'yes' }); await c.jade!('PUT', `/groupes/${bande.id}/evenements/${raclette.id}/ma-presence`, { status: 'yes', comment: 'J’amène la plancha au cas où' })
    const t = await c.malo!('POST', `/groupes/${bande.id}/taches`, { title: 'Ramener deux chaises pliantes', eventId: raclette.id, dueAt: at(3, 19) }); await c.malo!('PUT', `/groupes/${bande.id}/taches/${t.id}/assignation`, { membershipId: mb['Théo'] }) }
  await c.jade!('POST', `/groupes/${bande.id}/sondages`, { kind: 'choice', title: 'On part où en août ?', options: [{ label: 'Pays basque' }, { label: 'Lisbonne' }, { label: 'Le Vercors, au frais' }, { label: 'Chez les parents de Malo' }] }).then(async (p: any) => { for (const [u, i, value] of [['lou', 0, 'yes'], ['zoe', 1, 'yes'], ['malo', 3, 'no'], ['noa', 0, 'yes'], ['remi', 2, 'maybe'], ['sam', 0, 'maybe']] as const) await c[u]!('PUT', `/groupes/${bande.id}/sondages/${p.id}/options/${p.options[i].id}/mon-vote`, { value }) })
  await c.lou!('POST', `/groupes/${bande.id}/listes`, { title: 'Bagages chalet', kind: 'affaires', template: 'weekend' })
  const vrac = await c.malo!('POST', `/groupes/${bande.id}/fils`, { title: 'Le bistrot' })
  await talk(bande, vrac.id, 30, [['malo', 'Qui a gardé ma doudoune bleue depuis la crémaillère ?'], ['noa', 'Elle est chez moi, elle sert de panier au chat'], ['ines', 'Paix à son âme'], ['malo', 'Je la récupère samedi, chat compris'], ['lou', 'Photo exigée']])

  // La coloc, la rando, le foot
  await spend(coloc, mc, 'Théo', 'Internet', 2999, 12, Object.keys(mc)); await spend(coloc, mc, 'Malo', 'Produits ménagers', 2375, 6, Object.keys(mc))
  const menage = await c.malo!('POST', `/groupes/${coloc.id}/listes`, { title: 'Courses de la semaine', kind: 'courses' }); for (const [label, quantity] of [['Café', '2 paquets'], ['Papier toilette', '12 rouleaux'], ['Œufs', '12'], ['Liquide vaisselle', '1'], ['Pâtes', '2 kg']]) await c.sam!('POST', `/groupes/${coloc.id}/listes/${menage.id}/articles`, { label, quantity })
  const evier = await c.sam!('POST', `/groupes/${coloc.id}/fils`, { title: 'L’évier' }); await talk(coloc, evier.id, 20, [['sam', 'L’évier refuit. Le plombier passe jeudi entre 8 h et 12 h.'], ['malo', 'Je télétravaille, je m’en charge'], ['lou', 'Tu es un saint']])
  await event('sam', coloc, { title: 'Plombier', startsAt: at(2, 8), endsAt: at(2, 12), locationName: 'À la maison' }, ['malo'])
  const pilat = await event('ines', rando, { title: 'Crêt de la Perdrix', startsAt: at(-23, 9), locationName: 'Le Bessat' }, ['theo', 'noa', 'jade']); await album('ines', rando, 'Pilat sous la neige', 'montagne', 5, -23, pilat.id); await spend(rando, mr, 'Inès', 'Essence et péage', 3860, 23, ['Théo', 'Noa', 'Jade', 'Inès'], pilat.id)
  for (const w of [0, 7, 14, -7, -14]) { const d = ((2 - new Date().getDay() + 7) % 7) + w; const m = await event('remi', foot, { title: 'Five, Gerland', startsAt: at(d, 19), endsAt: at(d, 20), locationName: 'Le Five Gerland', capacity: 10 }, w < 0 ? ['theo', 'malo', 'sam'] : ['malo', 'sam'], w === 7 ? { noa: 'maybe' } : {}); if (w < 0) await spend(foot, mf, 'Rémi', 'Terrain', 6000, -d, ['Rémi', 'Théo', 'Malo', 'Sam'], m.id) }

  // Le compte de test : quelques créneaux, un peu de courrier
  await c.theo!('POST', '/moi/agenda', { title: 'Kiné', startsAt: at(3, 18), endsAt: at(3, 19) }); await c.theo!('POST', '/moi/agenda', { title: 'Train pour Paris', startsAt: at(8, 7, 30), endsAt: at(8, 10) })
  const id = (await c.theo!('GET', '/moi')).id
  for (const [u, body] of [['zoe', 'Dis, on fait quoi pour l’anniversaire de Sam ? Il ne se doute de rien.'], ['remi', 'Tu me remplaces au goal mardi ?']] as const) { const d = await c[u]!('POST', '/moi/conversations/direct', { userId: id }); await c[u]!('POST', `/moi/conversations/direct/${d.id}/messages`, { body }) }
  // L'historique ne doit pas arriver en avalanche : on ne garde non lu que le plus récent.
  run('UPDATE notifications SET read_at = created_at WHERE user_id = ? AND id NOT IN (SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 6) AND kind <> ?', id, id, 'invitation_received')
}
if (!get("SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.username = 'theo'")) { await enrich(); console.log('Bande étoffée. Compte de test : theo (mot de passe : constante DEMO).') }

// ---------- Animer : un geste d'un faux ami toutes les 20 à 60 secondes
const chat = ['J’arrive avec du renfort', 'Quelqu’un a une rallonge ?', 'Je confirme pour samedi', 'Haha non mais sérieusement', 'Je passe prendre du pain en route', 'On se retrouve où déjà ?', 'Validé', 'Je peux déposer deux personnes au retour', 'Qui a le numéro de l’interphone ?', 'Moi je dis que c’est une excellente idée', 'Je ramène l’enceinte, elle est chargée cette fois', 'Pas avant 20 h pour moi', 'Il reste de la place dans ma voiture', 'J’ai retrouvé des bougies']
const replies = ['Ah, enfin quelqu’un de raisonnable', 'Bien vu Théo', 'Pareil pour moi', 'Je note', 'Tu me sauves la vie', 'On fait comme ça', 'D’accord avec Théo, pour une fois']
const extras = ['Glaçons', 'Pain de campagne', 'Jus de pomme', 'Chips', 'Serviettes', 'Dessert surprise', 'Eau gazeuse', 'Comté']
const buys: [string, number][] = [['Boissons', 1840], ['Pain et dessert', 1260], ['Parking', 900], ['Glaces', 1575], ['Taxi du retour', 2230]]
const ago = (iso: string) => Date.now() - Date.parse(iso)
async function gesture(): Promise<string> {
  const u = pick(friends); const me = c[u]!; const theirs = await groups(u)
  const theo = new Set((await groups('theo')).map((g) => g.id)); const g = pick(theirs.filter((x) => theo.has(x.id))); if (!g) return ''
  const p = `/groupes/${g.id}`; const upcoming = (await me('GET', `${p}/evenements?du=${day(0)}`)).filter((e: any) => e.status === 'published')
  const dice = Math.random()
  if (dice < .45) {
    const conv = (await me('GET', '/moi/conversations')).filter((x: any) => x.groupId === g.id); if (!conv.length) return ''
    await me('POST', `${p}/fils/${pick(conv as any[]).id}/messages`, { body: pick(chat) }); return `${u} écrit`
  }
  if (dice < .62) { const e = pick(upcoming as any[]); if (!e || e.myPresence === 'yes') return ''; await me('PUT', `${p}/evenements/${e.id}/ma-presence`, { status: pick(['yes', 'yes', 'maybe']) }); return `${u} répond à ${e.title}` }
  if (dice < .85) {
    const l = pick((await me('GET', `${p}/listes`)) as any[]); if (!l) return ''
    const full = await me('GET', `${p}/listes/${l.id}`); const mine = full.items.find((i: any) => i.takenBy?.id === g.myMembershipId && !i.done); const free = full.items.filter((i: any) => !i.takenBy && !i.done)
    if (mine && Math.random() < .4) await me('PUT', `${p}/listes/${l.id}/articles/${mine.id}/fait`, { done: true })
    else if (free.length > 2) await me('PUT', `${p}/listes/${l.id}/articles/${pick(free as any[]).id}/preneur`, { take: true })
    else if (full.items.length < 14) { const label = pick(extras); if (!full.items.some((i: any) => i.label === label)) await me('POST', `${p}/listes/${l.id}/articles`, { label }) }
    return `${u} s'occupe de ${l.title}`
  }
  if (dice < .95) { const s = pick(((await me('GET', `${p}/sondages`)) as any[]).filter((x) => x.status === 'open')); if (!s) return ''; const full = await me('GET', `${p}/sondages/${s.id}`); await me('PUT', `${p}/sondages/${s.id}/options/${pick(full.options as any[]).id}/mon-vote`, { value: pick(['yes', 'maybe']) }); return `${u} vote` }
  const recent = (await me('GET', `${p}/depenses`))[0]; if (recent && ago(recent.createdAt) < 30 * 6e4) return ''
  const [label, amountMinor] = pick(buys); const members = (await me('GET', p)).members.filter((m: any) => m.status === 'active')
  await me('POST', `${p}/depenses`, { label, amountMinor, currency: 'EUR', payerMembershipId: g.myMembershipId, spentOn: day(0), splitMode: 'equal', shares: members.map((m: any) => ({ membershipId: m.id })) }); return `${u} note une dépense`
}
/** Quand le testeur écrit, quelqu'un réagit puis répond. */
const answered = new Set<string>()
async function answerTester(): Promise<void> {
  const rows = db.prepare("SELECT m.id, m.thread_id, m.group_id, m.direct_id FROM messages m JOIN users u ON u.id = m.author_id WHERE u.username = 'theo' AND m.deleted_at IS NULL AND m.created_at > ?").all(new Date(Date.now() - 60_000).toISOString()) as any[]
  for (const m of rows) {
    if (answered.has(m.id)) continue
    answered.add(m.id)
    let who: string | undefined; let base: string
    if (m.direct_id) { who = get("SELECT u.username FROM direct_conversations d JOIN users u ON u.id IN (d.user_a, d.user_b) WHERE d.id = ? AND u.username <> 'theo'", m.direct_id)?.username; base = `/moi/conversations/direct/${m.direct_id}` }
    else { who = get("SELECT u.username FROM memberships x JOIN users u ON u.id = x.user_id WHERE x.group_id = ? AND x.status = 'active' AND u.username <> 'theo' ORDER BY random() LIMIT 1", m.group_id)?.username; base = `/groupes/${m.group_id}/fils/${m.thread_id}` }
    if (!who || !c[who]) continue
    await wait(2500); await c[who]!('PUT', `${base}/messages/${m.id}/reaction`, { emoji: pick(['👍', '😂', '❤️', '🔥']) })
    await wait(3500); await c[who]!('POST', `${base}/messages`, { body: pick(replies) })
  }
}
const end = Date.now() + MINUTES * 6e4; let next = Date.now() + 5000
console.log(`Animation en cours pour ${MINUTES} minutes.`)
while (Date.now() < end) {
  try {
    await answerTester()
    if (Date.now() > next) { const what = await gesture(); if (what) { console.log(what); next = Date.now() + 20_000 + Math.random() * 40_000 } else next = Date.now() + 2000 }
  } catch (e) { console.error((e as Error).message); next = Date.now() + 15_000 }
  await wait(3000)
}
console.log('Animation terminée.')
