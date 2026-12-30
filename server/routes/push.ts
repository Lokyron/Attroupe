import { lookup } from 'node:dns/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Express } from 'express'
import * as webpush from 'web-push'
import { z } from 'zod'
import { config } from '../lib/config.ts'
import { all, get, insert, now, run, tx, uid } from '../lib/db.ts'
import { setPushSender } from '../lib/deliver.ts'
import { HttpError, parse, throttle } from '../lib/http.ts'
import { isPublicIp, safeFetch } from '../lib/safe-fetch.ts'

const MAX_DEVICES = 10
let keys: { publicKey: string; privateKey: string } | undefined
function vapid() {
  if (!keys) {
    const path = join(config.dataDir, 'vapid.json')
    if (!existsSync(path)) writeFileSync(path, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600 })
    keys = JSON.parse(readFileSync(path, 'utf8'))
  }
  return keys!
}

async function send(userId: string, payload: { title: string; body: string; link: string; tag: string }): Promise<void> {
  const subs = all('SELECT * FROM push_subscriptions WHERE user_id = ?', userId)
  if (!subs.length) return
  const vapidDetails = { subject: config.baseUrl.startsWith('https:') ? config.baseUrl : 'mailto:contact@attroupe.invalid', ...vapid() }
  await Promise.all(subs.map(async (s) => {
    try {
      const r = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...payload, url: payload.link }), { // `url` : téléphones qui ont encore l'ancienne application
         vapidDetails, TTL: 86_400 })
      const headers = Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k, String(v)]))
      const { status } = await safeFetch(r.endpoint, { method: r.method, headers, body: r.body ?? undefined, maxBytes: 100_000 })
      if (status === 404 || status === 410) run('DELETE FROM push_subscriptions WHERE id = ?', s.id)
    } catch (e) { console.error('[push]', (e as Error).message) }
  }))
}
setPushSender((d) => send(d.userId, { title: d.title, body: d.body, link: d.link, tag: d.tag }))

async function publicEndpoint(endpoint: string): Promise<boolean> {
  try {
    const u = new URL(endpoint)
    if (u.protocol !== 'https:' || (u.port && u.port !== '443') || u.username || u.password) return false
    const addrs = await lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true })
    return addrs.length > 0 && addrs.every((a) => isPublicIp(a.address))
  } catch { return false }
}
const state = (userId: string) => ({ key: vapid().publicKey, devices: get('SELECT count(*) n FROM push_subscriptions WHERE user_id = ?', userId)!.n })

export function pushRoutes(app: Express): void {
  app.get('/api/moi/push/cle', (req, res) => void res.json(state(req.user.id)))
  app.post('/api/moi/push/abonnement', async (req, res) => {
    const b = parse(z.strictObject({
      endpoint: z.string().max(2000), expirationTime: z.number().nullish(),
      keys: z.strictObject({ p256dh: z.string().regex(/^[\w-]{80,100}={0,2}$/), auth: z.string().regex(/^[\w-]{16,32}={0,2}$/) }),
    }), req.body)
    throttle(`push-abonnement:${req.user.id}`, 30)
    if (!(await publicEndpoint(b.endpoint))) throw new HttpError(400, 'push.adresse', "Ce navigateur propose une adresse de notification refusée. Essaie avec un autre navigateur.")
    tx(() => {
      run('DELETE FROM push_subscriptions WHERE endpoint = ?', b.endpoint)
      if (state(req.user.id).devices >= MAX_DEVICES) throw new HttpError(409, 'push.limite', `Tu as déjà ${MAX_DEVICES} appareils abonnés. Désactive les notifications sur l'un d'eux.`)
      insert('push_subscriptions', { id: uid(), user_id: req.user.id, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth, created_at: now() })
    })
    res.json({ ok: true })
  })
  app.delete('/api/moi/push/abonnement', (req, res) => {
    const { endpoint } = parse(z.strictObject({ endpoint: z.string(), expirationTime: z.number().nullish(), keys: z.unknown().optional() }), req.body)
    run('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', req.user.id, endpoint)
    res.json({ ok: true })
  })
  app.post('/api/moi/push/test', async (req, res) => {
    throttle(`push-test:${req.user.id}`, 5)
    await send(req.user.id, { title: 'Attroupe', body: 'Les notifications fonctionnent sur cet appareil.', link: '/', tag: 'essai' })
    res.json({ ok: true })
  })
}
