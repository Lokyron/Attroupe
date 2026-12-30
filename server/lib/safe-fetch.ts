import { lookup } from 'node:dns/promises'
import https from 'node:https'
import http from 'node:http'
import { BlockList, isIP } from 'node:net'

const blocked = new BlockList()
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) blocked.addSubnet(a, p, 'ipv4')
// En IPv6, seul l'espace global 2000::/3 est accepté, moins les préfixes qui encapsulent de l'IPv4.
const v6ok = new BlockList(); v6ok.addSubnet('2000::', 3, 'ipv6')
const v6no = new BlockList(); v6no.addSubnet('2002::', 16, 'ipv6'); v6no.addSubnet('2001::', 23, 'ipv6'); v6no.addSubnet('2001:db8::', 32, 'ipv6')
export const isPublicIp = (ip: string) => (isIP(ip) === 4 ? !blocked.check(ip, 'ipv4') : v6ok.check(ip, 'ipv6') && !v6no.check(ip, 'ipv6'))

export interface SafeOptions { method?: string; headers?: Record<string, string>; body?: Buffer | string; maxBytes?: number; timeoutMs?: number; allowPrivate?: boolean }
/**
 * SEUL chemin autorisé vers une URL fournie par un utilisateur. Une résolution DNS, connexion épinglée
 * sur l'adresse vérifiée (pas de rebinding), aucune redirection suivie, taille et durée bornées.
 */
export async function safeFetch(raw: string, o: SafeOptions = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const url = new URL(raw)
  if (url.username || url.password) throw new Error('url refusée')
  if (!o.allowPrivate && (url.protocol !== 'https:' || (url.port && url.port !== '443'))) throw new Error('url refusée')
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('url refusée')
  const addrs = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true })
  if (!addrs.length || (!o.allowPrivate && addrs.some((a) => !isPublicIp(a.address)))) throw new Error('url refusée')
  const pinned = addrs[0]!
  const lib = url.protocol === 'https:' ? https : http
  return new Promise((ok, ko) => {
    const req = lib.request(url, {
      method: o.method ?? 'GET', headers: o.headers, signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
      lookup: (_h, opt, cb) => (opt.all ? (cb as any)(null, [pinned]) : (cb as any)(null, pinned.address, pinned.family)),
    }, (res) => {
      const chunks: Buffer[] = []; let size = 0
      res.on('data', (c: Buffer) => { size += c.length; size > (o.maxBytes ?? 5_000_000) ? req.destroy(new Error('réponse trop lourde')) : chunks.push(c) })
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
      res.on('error', ko)
    })
    req.on('error', ko); req.end(o.body)
  })
}
