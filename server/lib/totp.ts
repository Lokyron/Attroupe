// Codes à usage unique (RFC 6238 : SHA-1, 6 chiffres, 30 s), ceux des applications d'authentification.
import { createHmac, randomBytes, randomInt } from 'node:crypto'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', PERIOD = 30
export const newSecret = () => Array.from(randomBytes(32), (b) => B32[b & 31]).join('')
export function fromBase32(text: string): Buffer {
  let bits = 0, value = 0; const out: number[] = []
  for (const c of text) { value = ((value << 5) | B32.indexOf(c)) & 0xfff; bits += 5; if (bits >= 8) { bits -= 8; out.push((value >> bits) & 255) } }
  return Buffer.from(out)
}
export const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / PERIOD)
export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', fromBase32(secret)).update(counter).digest()
  return String((h.readUInt32BE(h[19]! & 15) & 0x7fffffff) % 1e6).padStart(6, '0')
}
/** Tranche de 30 s qui correspond au code, à une près (horloge décalée), ou null. Une tranche déjà servie ne ressert pas. */
export function matchStep(secret: string, code: string, after = 0): number | null {
  const at = stepAt()
  for (const s of [at, at - 1, at + 1]) if (s > after && codeAt(secret, s) === code) return s
  return null
}
export const otpUrl = (secret: string, account: string) => `otpauth://totp/${encodeURIComponent(`Attroupe admin:${account}`)}?secret=${secret}&issuer=${encodeURIComponent('Attroupe admin')}`
const SAFE = 'abcdefghjkmnpqrstuvwxyz23456789' // sans les signes qui se confondent
export const recoveryCodes = () => Array.from({ length: 10 }, () => Array.from({ length: 10 }, (_, i) => (i === 5 ? '-' : '') + SAFE[randomInt(SAFE.length)]).join(''))
