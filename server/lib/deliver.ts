import { config } from './config.ts'
import { get } from './db.ts'

export interface Delivery { id: string; userId: string; title: string; body: string; link: string; tag: string; email: boolean }
type PushSender = (d: Delivery) => Promise<void>
let push: PushSender = async () => {}
/** Le module push s'enregistre ici (évite une dépendance circulaire). */
export const setPushSender = (fn: PushSender) => void (push = fn)

/** Envoi en arrière-plan : une panne de canal ne casse jamais l'action de l'utilisateur. */
export function deliver(d: Delivery): void {
  if (!get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND suspended_at IS NULL', d.userId)) return
  push(d).catch((e) => console.error('[push]', e?.message))
  if (!d.email) return
  const u = get('SELECT email FROM users WHERE id = ? AND email_verified_at IS NOT NULL AND deleted_at IS NULL', d.userId)
  if (u) void sendMail(u.email, d.title, `${d.title}\n${d.body}\n\n${config.baseUrl}${d.link}`)
}
/** Sans clé Brevo, l'e-mail est écrit dans les journaux du conteneur (pratique en local). */
export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<boolean> {
  if (!config.brevoKey || !config.mailFrom) { console.log(`[e-mail non envoyé, Brevo absent] à ${to} : ${subject}\n${text}`); return true }
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': config.brevoKey, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ sender: { name: 'Attroupe', email: config.mailFrom }, to: [{ email: to }], subject, textContent: text, ...(html ? { htmlContent: html } : {}) }),
    })
    if (!r.ok) { console.error('[e-mail] Brevo a répondu', r.status); return false }
    return true
  } catch (e) { console.error('[e-mail]', (e as Error).message); return false }
}
