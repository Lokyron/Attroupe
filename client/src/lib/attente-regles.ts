// Règles de la file d'attente des listes, sans navigateur ni réseau : testables seules.
import type { List, MemberRef } from '../../../shared/api.ts'

/** `value` ne sert qu'à prendre (`take`) et cocher (`done`). `tried` : déjà parti au moins une fois, peut-être reçu. */
export interface ListOp { id: string; user: string; group: string; list: string; item: string; label: string; me: MemberRef; kind: 'add' | 'remove' | 'take' | 'done'; value?: boolean; quantity?: string | null; tried?: boolean }

/** Ajoute un geste. Un geste jamais parti est remplacé par le suivant du même genre ; `sending` : ceux qui sont en route, on n'y touche plus. */
export function merge(ops: ListOp[], op: ListOp, sending: ReadonlySet<string> = new Set()): ListOp[] {
  const free = (o: ListOp) => !sending.has(o.id) && o.user === op.user && o.list === op.list && o.item === op.item
  if (op.kind === 'remove') {
    // Ajouté puis retiré avant d'être parti : le serveur n'a rien à savoir.
    const neverLeft = ops.some((o) => free(o) && o.kind === 'add' && !o.tried)
    const rest = ops.filter((o) => !free(o) || (o.kind === 'add' && o.tried))
    return neverLeft ? rest : [...rest, op]
  }
  return [...ops.filter((o) => !(free(o) && o.kind === op.kind)), op]
}
/** Ce qui part au prochain envoi : les ajouts qui se suivent dans une même liste (note collée) voyagent ensemble. */
export function nextBatch(ops: ListOp[], user: string, max = 100): ListOp[] {
  const mine = ops.filter((o) => o.user === user), first = mine[0]
  if (!first || first.kind !== 'add') return mine.slice(0, 1)
  const end = mine.findIndex((o) => o.kind !== 'add' || o.list !== first.list)
  return mine.slice(0, Math.min(max, end < 0 ? mine.length : end))
}
/** Ce que l'écran montre : la liste du serveur, plus mes gestes en attente. */
export function overlay<T extends List>(list: T, ops: ListOp[]): T {
  const mine = ops.filter((o) => o.list === list.id)
  if (!mine.length) return list
  let items = list.items
  for (const o of mine) {
    if (o.kind === 'add') { if (!items.some((i) => i.id === o.item)) items = [...items, { id: o.item, label: o.label, quantity: o.quantity ?? null, takenBy: null, done: false, position: items.length + 1 }] }
    else if (o.kind === 'remove') items = items.filter((i) => i.id !== o.item)
    else items = items.map((i) => (i.id !== o.item ? i : o.kind === 'done' ? { ...i, done: !!o.value } : { ...i, takenBy: o.value ? o.me : null }))
  }
  return { ...list, items, total: items.length, done: items.filter((i) => i.done).length, untaken: items.filter((i) => !i.done && !i.takenBy).length }
}
