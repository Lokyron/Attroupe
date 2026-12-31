import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { config } from './config.ts'

const derive = (purpose: string) => createHmac('sha256', config.secret).update(purpose).digest()
const encKey = derive('chiffrement')
const urlKey = derive('url-signee')

export const newToken = () => randomBytes(32).toString('base64url')
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')

export function encrypt(text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', encKey, iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')
}
export function decrypt(blob: string): string {
  const raw = Buffer.from(blob, 'base64')
  const d = createDecipheriv('aes-256-gcm', encKey, raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}

const kdf = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, ko) => scrypt(password.normalize('NFKC'), salt, 64, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => (e ? ko(e) : ok(k))))
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}:${(await kdf(password, salt)).toString('base64')}`
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':')
  if (!salt || !key) return false
  const expected = Buffer.from(key, 'base64')
  const actual = await kdf(password, Buffer.from(salt, 'base64'))
  return expected.length === actual.length && timingSafeEqual(actual, expected)
}

/** URL de média signée. L'échéance est arrondie à l'heure pour que le cache du téléphone serve. */
export type MediaKind = 'avatar' | 'cover' | 'photo' | 'file' | 'demande'
const sign = (path: string, exp: number) => createHmac('sha256', urlKey).update(`${path}|${exp}`).digest('base64url')
export function mediaUrl(kind: MediaKind, id: string, size: 'thumb' | 'full' = 'full'): string {
  const path = `/media/${kind}/${id}/${size}`
  const exp = (Math.floor(Date.now() / 3_600_000) + 13) * 3600
  return `${path}?exp=${exp}&sig=${sign(path, exp)}`
}
export function checkMediaUrl(path: string, exp: unknown, sig: unknown): boolean {
  const e = Number(exp)
  if (!Number.isFinite(e) || e * 1000 < Date.now() || typeof sig !== 'string') return false
  const a = Buffer.from(sign(path, e)); const b = Buffer.from(sig)
  return a.length === b.length && timingSafeEqual(a, b)
}
