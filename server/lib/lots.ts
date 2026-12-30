// Regroupe les petits gestes d'une même personne (dix articles cochés, quarante photos) en une seule notification précise.
import { get } from './db.ts'
import { notify, type NotifyInput } from './domain.ts'
import { others } from './portee.ts'

export interface Gesture { what: string; label: string }
type Text = Pick<NotifyInput, 'kind' | 'title' | 'body' | 'link'>
interface Batch {
  groupId: string; actorId: string; subject: string; startedAt: number; timer?: NodeJS.Timeout
  gestures: Map<string, Gesture & { order: number }>; seen: Map<string, number>; text: (g: Gesture[]) => Text | null
}
const QUIET = 45_000, LONGEST = 10 * 60_000
const batches = new Map<string, Batch>()
let order = 0

/** Un geste par objet : le dernier l'emporte. `undoes` : si ce geste-là attend encore, les deux s'annulent. */
export function gesture(o: { groupId: string; actorId: string; subject: string; item: string; text: Batch['text'] } & Gesture, undoes?: string): void {
  const key = `${o.subject}:${o.actorId}`
  const b: Batch = batches.get(key) ?? { groupId: o.groupId, actorId: o.actorId, subject: o.subject, startedAt: Date.now(), gestures: new Map(), seen: new Map(), text: o.text }
  batches.set(key, b)
  b.text = o.text
  const last = b.gestures.get(o.item)?.what
  if (undoes && last === undoes) b.gestures.delete(o.item)
  else if (last === 'added' || (last && o.what === 'edited')) { /* un article tout juste ajouté reste une nouveauté */ }
  else b.gestures.set(o.item, { what: o.what, label: o.label, order: ++order })
  clearTimeout(b.timer)
  b.timer = setTimeout(() => flush(key), Math.max(0, Math.min(QUIET, b.startedAt + LONGEST - Date.now())))
  b.timer.unref()
}
/** Quelqu'un regarde la page : inutile de lui annoncer ce qu'il vient de voir. */
export function seen(userId: string, subject: string): void {
  for (const b of batches.values()) if (b.subject === subject) b.seen.set(userId, order)
}
function flush(key: string): void {
  const b = batches.get(key)
  if (!b) return
  clearTimeout(b.timer); batches.delete(key)
  try {
    if (!get('SELECT 1 FROM groups WHERE id = ? AND deleted_at IS NULL', b.groupId)) return
    for (const userId of others(b.groupId, b.actorId)) {
      const fresh = [...b.gestures.values()].filter((g) => g.order > (b.seen.get(userId) ?? 0))
      const text = fresh.length ? b.text(fresh) : null
      if (text) notify({ ...text, users: [userId], groupId: b.groupId, actorId: b.actorId, subject: b.subject })
    }
  } catch (e) { console.error('[notifications]', (e as Error).message) }
}
/** Envoie tout de suite ce qui attend (arrêt du serveur, tests). Renvoie le nombre de lots partis. */
export function flushAll(): number {
  const keys = [...batches.keys()]
  keys.forEach(flush)
  return keys.length
}
