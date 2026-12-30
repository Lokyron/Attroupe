// Gestes sur les listes gardés sur le téléphone jusqu'à ce que le serveur les ait reçus : on coche au fond du magasin, ça part au retour du réseau.
import { useSyncExternalStore } from 'react'
import type { List } from '../../../shared/api.ts'
import { toast } from '../ui/toast.tsx'
import { merge, nextBatch, overlay, type ListOp } from './attente-regles.ts'
import { api, ApiFailure, keyOf, queryClient, refresh } from './api.ts'

const KEY = 'attente-listes'
let ops: ListOp[] = [], owner: string | null = null, sending: ReadonlySet<string> = new Set(), busy = false, stuck = false, fails = 0
let timer: ReturnType<typeof setTimeout> | undefined
const watchers = new Set<() => void>()
const tell = () => watchers.forEach((w) => w())
const read = (): ListOp[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return ops } }
/** Repart toujours de ce qui est écrit : un autre onglet a pu avancer. */
const change = (f: (o: ListOp[]) => ListOp[]) => { ops = f(read()); try { localStorage.setItem(KEY, JSON.stringify(ops)) } catch { /* stockage refusé : la file ne vit qu'en mémoire */ } tell() }

export const newId = (): string => {
  if (crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6]! & 15) | 64; b[8] = (b[8]! & 63) | 128
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('')
}
const pathOf = (o: ListOp) => `/groupes/${o.group}/listes/${o.list}`
function call(batch: ListOp[]): Promise<List> {
  const o = batch[0]!
  const items = `${pathOf(o)}/articles`, signal = AbortSignal.timeout(10_000)
  const added = (x: ListOp) => ({ id: x.item, label: x.label, ...(x.quantity ? { quantity: x.quantity } : {}) })
  if (batch.length > 1) return api('POST', `${items}/lot`, { items: batch.map(added) }, signal)
  if (o.kind === 'add') return api('POST', items, added(o), signal)
  if (o.kind === 'remove') return api('DELETE', `${items}/${o.item}`, undefined, signal)
  return o.kind === 'done' ? api('PUT', `${items}/${o.item}/fait`, { done: !!o.value }, signal) : api('PUT', `${items}/${o.item}/preneur`, { take: !!o.value }, signal)
}
/** Réseau absent, proxy sans serveur derrière, session expirée : on garde le geste. Un vrai refus se jette. */
const temporary = (e: unknown) => !(e instanceof ApiFailure) || e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || (e.status >= 500 && e.code === 'inconnu')

async function drain(): Promise<void> {
  const touched = new Map<string, ListOp>(); let errors = 0
  for (;;) {
    ops = read()
    const batch = owner ? nextBatch(ops, owner) : [], op = batch[0]
    if (!op) { stuck = false; fails = 0; break }
    sending = new Set(batch.map((o) => o.id))
    if (batch.some((o) => !o.tried)) change((l) => l.map((o) => (sending.has(o.id) ? { ...o, tried: true } : o)))
    try {
      const after = await call(batch)
      if (!after?.items) throw new ApiFailure(0, 'reseau', '')
      const path = pathOf(op), key = keyOf(path)
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      queryClient.setQueryData(key, after)
      // La copie hors ligne doit suivre, sinon une coupure ferait revenir l'ancien état.
      if ('caches' in window) await caches.open('data-1').then((c) => c.put(`/api${path}`, new Response(JSON.stringify(after), { headers: { 'content-type': 'application/json' } }))).catch(() => {})
      stuck = false; fails = 0; errors = 0
    } catch (e) {
      if (temporary(e) || ((e as ApiFailure).status >= 500 && ++errors < 3)) { stuck = true; fails++; break }
      const f = e as ApiFailure, listGone = f.status === 404 && f.code !== 'article.introuvable'
      if (listGone) change((l) => l.filter((o) => o.list !== op.list || o.user !== op.user))
      if (!(op.kind === 'remove' && f.status === 404)) toast(`${batch.length > 1 ? `${batch.length} articles` : `« ${op.label} »`} : ${f.message}`, { bad: true })
    }
    sending = new Set()
    change((l) => l.filter((o) => !batch.some((b) => b.id === o.id))); touched.set(op.list, op)
  }
  sending = new Set()
  if (touched.size) void refresh('/moi/listes', '/moi/accueil', ...[...touched.values()].flatMap((o) => [`/groupes/${o.group}/listes`, `/groupes/${o.group}/evenements`]))
}
/** Envoie la file, dans l'ordre, un seul onglet à la fois. */
export async function flush(): Promise<void> {
  if (busy || !owner || !read().some((o) => o.user === owner)) return
  busy = true; clearTimeout(timer)
  try { await (navigator.locks ? navigator.locks.request('attente-listes', drain) : drain()) } finally { busy = false; tell() }
  if (owner && read().some((o) => o.user === owner)) timer = setTimeout(() => void flush(), Math.min(30_000, 2000 * 2 ** Math.min(fails, 4)))
}
export function enqueue(...list: Omit<ListOp, 'id' | 'user' | 'tried'>[]): void {
  if (!owner) return
  change((l) => list.reduce((all, op) => merge(all, { ...op, id: newId(), user: owner! }, sending), l))
  void flush()
}
/** Démarre pour ce compte ; rend de quoi arrêter. */
export function startQueue(userId: string): () => void {
  owner = userId; ops = read(); tell(); void flush()
  const wake = () => { tell(); void flush() }
  const visible = () => { if (!document.hidden) wake() }
  const other = (e: StorageEvent) => { if (e.key === KEY) { ops = read(); tell() } }
  addEventListener('online', wake); addEventListener('direct', wake); addEventListener('offline', tell); addEventListener('storage', other); document.addEventListener('visibilitychange', visible)
  return () => { owner = null; clearTimeout(timer); removeEventListener('online', wake); removeEventListener('direct', wake); removeEventListener('offline', tell); removeEventListener('storage', other); document.removeEventListener('visibilitychange', visible) }
}
/** À la déconnexion : rien ne reste sur le téléphone. */
export const forgetQueue = () => { try { localStorage.removeItem(KEY) } catch { /* rien à oublier */ } ops = []; tell() }

const watch = (w: () => void) => { watchers.add(w); return () => void watchers.delete(w) }
const useOps = () => useSyncExternalStore(watch, () => ops)
export function useOverlay(): <T extends List>(l: T) => T {
  const all = useOps()
  return (l) => overlay(l, all.filter((o) => o.user === owner))
}
/** Nombre de gestes en attente pour cette liste, et si le réseau manque. */
export function useWaiting(listId: string): { count: number; offline: boolean } {
  const count = useOps().filter((o) => o.list === listId && o.user === owner).length
  const offline = useSyncExternalStore(watch, () => !navigator.onLine || stuck)
  return { count, offline }
}
