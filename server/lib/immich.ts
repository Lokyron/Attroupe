// Client Immich minimal. Tous les appels passent par safeFetch ; toute panne devient un 502.
import { config } from './config.ts'
import { decrypt } from './crypto.ts'
import { run, type Row } from './db.ts'
import { HttpError } from './http.ts'
import { safeFetch, type SafeOptions } from './safe-fetch.ts'

export interface Immich { url: string; key: string; groupId: string }
export const immichOf = (group: Row): Immich | null =>
  group.immich_url && group.immich_key_enc ? { url: group.immich_url, key: decrypt(group.immich_key_enc), groupId: group.id } : null
export const immichDown = (message = 'Immich ne répond pas. Réessaie plus tard ou vérifie la connexion dans les réglages du groupe.') =>
  new HttpError(502, 'immich.indisponible', message)

export async function call(c: Immich, path: string, o: SafeOptions = {}) {
  let r
  try {
    r = await safeFetch(c.url + path, { ...o, headers: { 'x-api-key': c.key, accept: '*/*', ...o.headers }, allowPrivate: config.immichAllowPrivate })
  } catch { setStatus(c, 'error'); throw immichDown() }
  if (r.status < 200 || r.status > 299) { setStatus(c, 'error'); throw immichDown() }
  setStatus(c, 'ok')
  return r
}
const setStatus = (c: Immich, s: 'ok' | 'error') => { if (c.groupId) run('UPDATE groups SET immich_status = ? WHERE id = ?', s, c.groupId) }

async function json(c: Immich, path: string, method = 'GET', body?: unknown): Promise<any> {
  const r = await call(c, path, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
  try { return JSON.parse(r.body.toString('utf8') || 'null') } catch { throw immichDown("Cette adresse ne répond pas comme un serveur Immich. Vérifie l'URL.") }
}
export async function testImmich(c: Immich): Promise<void> {
  if ((await json(c, '/api/server/ping'))?.res !== 'pong') throw immichDown("Cette adresse ne répond pas comme un serveur Immich. Vérifie l'URL.")
  await json(c, '/api/users/me')
}
const safeId = (x: unknown) => { if (typeof x !== 'string' || !/^[\w-]+$/.test(x)) throw immichDown(); return x }
export const createAlbum = async (c: Immich, albumName: string) => safeId((await json(c, '/api/albums', 'POST', { albumName }))?.id)
export async function uploadAsset(c: Immich, data: Buffer, name: string, mime: string, takenAt: string): Promise<string> {
  const f = new FormData()
  f.set('deviceAssetId', `attroupe-${crypto.randomUUID()}`); f.set('deviceId', 'attroupe')
  f.set('fileCreatedAt', takenAt); f.set('fileModifiedAt', takenAt)
  f.set('assetData', new Blob([new Uint8Array(data)], { type: mime }), name)
  const encoded = new Response(f)
  const r = await call(c, '/api/assets', { method: 'POST', body: Buffer.from(await encoded.arrayBuffer()), headers: { 'content-type': encoded.headers.get('content-type')! }, timeoutMs: 120_000 })
  try { return safeId(JSON.parse(r.body.toString('utf8')).id) } catch { throw immichDown() }
}
export const addToAlbum = async (c: Immich, album: string, ids: string[]) => void (await json(c, `/api/albums/${safeId(album)}/assets`, 'PUT', { ids }))
