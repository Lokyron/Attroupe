// Remplit une instance locale avec une bande fictive, en passant par l'API : `npm run seed`.
// Comptes de démonstration : lou, sam, noa, ines, malo, zoe — mot de passe DEMO ci-dessous.
import sharp from 'sharp'
const BASE = process.env.SEED_URL ?? 'http://localhost:3080'
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) throw new Error('Le jeu de démonstration ne se charge que sur une instance locale.')
export const DEMO = 'attroupe-demo'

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
const at = (days: number, h: number, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.toISOString() }
const day = (n: number) => at(n, 12).slice(0, 10)
const people = { lou: 'Lou', sam: 'Sam', noa: 'Noa', ines: 'Inès', malo: 'Malo', zoe: 'Zoé' }
const c = {} as Record<keyof typeof people, Call>
for (const [username, displayName] of Object.entries(people)) {
  c[username as 'lou'] = client()
  await c[username as 'lou']('POST', '/auth/inscription', { email: `${username}@exemple.test`, username, displayName, password: DEMO })
}
const { lou, sam, noa, ines, malo, zoe } = c
await sam('PATCH', '/moi', { birthday: `1994-${day(9).slice(5)}` })
await noa('PATCH', '/moi', { agendaVisibility: 'details' })

async function makeGroup(by: Call, g: object, others: Call[]) {
  const group = await by('POST', '/groupes', g)
  const link = await by('POST', `/groupes/${group.id}/invitations`, { link: true })
  for (const o of others) await o('POST', '/invitations/acceptation', { token: link.url.split('#jeton=')[1] })
  const full = await by('GET', `/groupes/${group.id}`)
  return { p: `/groupes/${group.id}`, m: Object.fromEntries(full.members.map((x: any) => [x.displayName, x.id])) as Record<string, string> }
}
const bande = await makeGroup(lou, { name: 'Les Culs Brisés', emoji: '🪑', color: 'pastis' }, [sam, noa, ines, malo, zoe])
const coloc = await makeGroup(sam, { name: 'Coloc rue Oberkampf', emoji: '🛋️', color: 'curacao' }, [lou, malo])
const rando = await makeGroup(ines, { name: 'Rando du dimanche', emoji: '🥾', color: 'peche' }, [lou, noa, zoe])
const g = bande.p

const raclette = await lou('POST', `${g}/evenements`, { title: 'Raclette chez Malo', startsAt: at(4, 19, 30), endsAt: at(5, 1), locationName: 'Chez Malo', locationAddress: '14 rue des Lilas, Lyon', arrivalNote: "L'interphone est mort, appelle en arrivant.", hostMembershipId: bande.m.Malo, description: 'On sort les deux appareils. Prévoyez des chaussettes propres.' })
const pres = (who: Call, e: any, group: string, status: string, x = {}) => who('PUT', `${group}/evenements/${e.id}/ma-presence`, { status, ...x })
await pres(sam, raclette, g, 'yes', { guests: 1, comment: "J'arrive vers 21 h" }); await pres(noa, raclette, g, 'yes'); await pres(malo, raclette, g, 'yes'); await pres(ines, raclette, g, 'maybe', { comment: 'Je dépends du dernier train' })
const chalet = await sam('POST', `${g}/evenements`, { title: 'Week-end au chalet', startsAt: at(23, 0), endsAt: at(25, 0), allDay: true, locationName: 'Les Aillons', currency: 'CHF', capacity: 8 })
await pres(lou, chalet, g, 'yes'); await pres(zoe, chalet, g, 'yes'); await pres(ines, chalet, g, 'yes')
const match = await noa('POST', `${g}/evenements`, { title: 'Match au Ninkasi', startsAt: at(9, 20, 45), locationName: 'Ninkasi Gerland' }); await pres(malo, match, g, 'yes')
const karaoke = await zoe('POST', `${g}/evenements`, { title: 'Karaoké des vingt-neuf ans', startsAt: at(-16, 21), locationName: 'Le Tcha Tcha' })
for (const w of [lou, sam, noa, ines]) await pres(w, karaoke, g, 'yes')
const crete = await ines('POST', `${rando.p}/evenements`, { title: 'Crêt de la Neige', startsAt: at(12, 8), endsAt: at(12, 17), locationName: 'Parking de Lélex', arrivalNote: 'Départ à 8 h pile, café dans le thermos.' }); await pres(lou, crete, rando.p, 'yes'); await pres(noa, crete, rando.p, 'yes')

const courses = await lou('POST', `${g}/listes`, { title: 'Courses raclette', kind: 'courses', eventId: raclette.id })
const items: [string, string | null, Call | null, boolean][] = [['Fromage à raclette', '1,6 kg', malo, true], ['Pommes de terre', '3 kg', sam, false], ['Charcuterie', 'pour 8', noa, true], ['Vin blanc de Savoie', '4 bouteilles', lou, false], ['Cornichons', '2 bocaux', null, false], ['Salade verte', null, null, false], ['Option sans porc pour Inès', null, ines, false]]
for (const [label, quantity] of items) await lou('POST', `${g}/listes/${courses.id}/articles`, { label, ...(quantity ? { quantity } : {}) })
const full = await lou('GET', `${g}/listes/${courses.id}`)
for (const [label, , who, done] of items) { const i = full.items.find((x: any) => x.label === label); const u = `${g}/listes/${courses.id}/articles/${i.id}`; if (who) await who('PUT', `${u}/preneur`, { take: true }); if (done) await who!('PUT', `${u}/fait`, { done: true }) }
const t = await sam('POST', `${g}/taches`, { title: "Emprunter le deuxième appareil", eventId: raclette.id, dueAt: at(3, 18) }); await lou('PUT', `${g}/taches/${t.id}/assignation`, { membershipId: bande.m.Lou })
await sam('POST', `${g}/taches`, { title: 'Réserver le chalet', eventId: chalet.id })

const poll = await ines('POST', `${g}/sondages`, { kind: 'date', title: 'On fête les 30 ans de Sam quand ?', options: [{ startsAt: at(31, 19) }, { startsAt: at(32, 19) }, { startsAt: at(38, 19) }] })
const vote = (w: Call, i: number, value: string) => w('PUT', `${g}/sondages/${poll.id}/options/${poll.options[i].id}/mon-vote`, { value })
await vote(noa, 0, 'yes'); await vote(noa, 1, 'maybe'); await vote(malo, 0, 'no'); await vote(malo, 1, 'yes'); await vote(zoe, 1, 'yes'); await vote(zoe, 2, 'yes'); await vote(ines, 1, 'yes')
const resto = await malo('POST', `${g}/sondages`, { kind: 'choice', title: 'Cadeau commun pour Zoé', options: [{ label: 'Un cours de poterie' }, { label: 'Une plancha' }, { label: 'Rien, on lui paie son verre' }] }); await sam('PUT', `${g}/sondages/${resto.id}/options/${resto.options[0].id}/mon-vote`, { value: 'yes' })

const M = bande.m; const eq = (...n: string[]) => ({ splitMode: 'equal', shares: n.map((x) => ({ membershipId: M[x] })) })
await sam('POST', `${g}/depenses`, { label: 'Location de la salle', amountMinor: 9000, currency: 'EUR', payerMembershipId: M.Sam, spentOn: day(-16), eventId: karaoke.id, ...eq('Lou', 'Sam', 'Noa', 'Inès', 'Zoé') })
await lou('POST', `${g}/depenses`, { label: 'Tournée générale', amountMinor: 6450, currency: 'EUR', payerMembershipId: M.Lou, spentOn: day(-16), eventId: karaoke.id, ...eq('Lou', 'Sam', 'Noa', 'Inès', 'Zoé') })
await malo('POST', `${g}/depenses`, { label: 'Fromage', amountMinor: 3890, currency: 'EUR', payerMembershipId: M.Malo, spentOn: day(-1), eventId: raclette.id, ...eq('Lou', 'Sam', 'Noa', 'Malo') })
await sam('POST', `${coloc.p}/depenses`, { label: 'Électricité', amountMinor: 11240, currency: 'EUR', payerMembershipId: coloc.m.Sam, spentOn: day(-3), splitMode: 'equal', shares: Object.values(coloc.m).map((membershipId) => ({ membershipId })) })

const say = (w: Call, th: string, body: string, p = g) => w('POST', `${p}/fils/${th}/messages`, { body })
await say(malo, raclette.threadId, 'Le fromage est pris. Quelqu’un a un deuxième appareil ?'); const m2 = await say(lou, raclette.threadId, 'Ma sœur en a un, je lui demande demain.'); await say(sam, raclette.threadId, 'Je viens avec Camille, elle amène un dessert')
await malo('PUT', `${g}/fils/${raclette.threadId}/messages/${m2.id}/reaction`, { emoji: '🧀' }); await noa('PUT', `${g}/fils/${raclette.threadId}/messages/${m2.id}/reaction`, { emoji: '🧀' })
const fil = await zoe('POST', `${g}/fils`, { title: 'Idées pour cet été' }); await say(zoe, fil.id, 'Je vote pour le vélo le long de la Loire.'); await say(noa, fil.id, 'Avec un camion balai alors')
const louId = (await lou('GET', '/moi')).id; const dm = await noa('POST', '/moi/conversations/direct', { userId: louId }); await noa('POST', `/moi/conversations/direct/${dm.id}/messages`, { body: 'Tu peux me prendre en voiture samedi ?' })
await lou('POST', '/moi/agenda', { title: 'Dentiste', startsAt: at(2, 9), endsAt: at(2, 10) }); await noa('POST', '/moi/agenda', { title: 'Garde de nuit', startsAt: at(6, 20), endsAt: at(7, 8) })

// Souvenirs : des scènes dessinées, pas de photos de vraies personnes.
const album = await zoe('POST', `${g}/albums`, { title: 'Karaoké', eventId: karaoke.id }); const form = new FormData()
const pal = [['#3b1d4a', '#ff6b7d', '#ffd23f'], ['#0b3d2e', '#8fe3be', '#ffaa7a'], ['#12284f', '#8abfff', '#dda8ec'], ['#5a1626', '#ffd23f', '#8fe3be'], ['#06281e', '#dda8ec', '#ff6b7d']]
for (const [i, [bg, a, b]] of pal.entries()) {
  const heads = Array.from({ length: 5 + i }, (_, k) => { const x = 90 + k * (1000 / (5 + i)); const y = 520 + ((k * 97 + i * 53) % 150); return `<circle cx="${x + 60}" cy="${y}" r="66" fill="${k % 2 ? a : b}"/><rect x="${x}" y="${y + 78}" width="120" height="600" rx="60" fill="${k % 2 ? a : b}"/>` }).join('')
  const img = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${i % 2 ? 1500 : 900}"><rect width="1200" height="1500" fill="${bg}"/><path d="M${200 + i * 150} 0 L${i * 90} 1500 H${700 + i * 60} Z" fill="${a}" opacity=".22"/>${Array.from({ length: 12 }, (_, k) => `<circle cx="${k * 105 + 20}" cy="${90 + Math.sin(k + i) * 40}" r="13" fill="${b}"/>`).join('')}${heads}</svg>`)).jpeg().toBuffer()
  form.append('files', new Blob([new Uint8Array(img)], { type: 'image/jpeg' }), `karaoke-${i + 1}.jpg`)
}
await zoe('POST', `${g}/albums/${album.id}/photos`, form)
console.log('Bande de démonstration prête. Connecte-toi avec « lou » ; le mot de passe est la constante DEMO de server/seed.ts.')
