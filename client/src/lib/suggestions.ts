// Propositions pendant la saisie : les habitudes du groupe d'abord, puis le catalogue. Tout se calcule sur le téléphone, donc aussi sans réseau.
import type { KnownItem } from '../../../shared/api.ts'
import { sameKey, splitQuantity } from './note.ts'

export interface Suggestion { label: string; quantity: string | null }
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Nombre de fautes entre `typed` et le début de `word`, arrêté à 2. */
function slips(typed: string, word: string): number {
  let row = Array.from({ length: word.length + 1 }, (_, i) => i), before: number[] = []
  for (let i = 1; i <= typed.length; i++) {
    const next = [i]
    for (let j = 1; j <= word.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + Number(typed[i - 1] !== word[j - 1]))
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) next[j] = Math.min(next[j]!, before[j - 2]! + 1) // lettres inversées
    }
    before = row; row = next
  }
  return Math.min(2, ...row)
}
/** À égalité, l'ordre du catalogue décide : le plus courant y est placé devant. `present` : articles déjà dans la liste et pas encore faits, inutiles à proposer. */
export function suggest(text: string, known: KnownItem[], catalog: string[], present: string[], max = 6): Suggestion[] {
  const { label, quantity } = splitQuantity(text.trim()); const typed = plain(label)
  if (typed.length < 2) return []
  const there = new Set(present.map(sameKey)), pool = new Map<string, { label: string; text: string; uses: number }>()
  for (const c of catalog) pool.set(sameKey(c), { label: c, text: plain(c), uses: 0 })
  for (const k of known) { const key = sameKey(k.label), same = pool.get(key); if (same) same.uses += k.uses; else pool.set(key, { label: k.label, text: plain(k.label), uses: k.uses }) }
  const free = [...pool].map(([key, x], order) => ({ key, order, ...x })).filter((x) => !there.has(x.key)), me = sameKey(label)
  const rank = (x: (typeof free)[number]) => (x.key === me ? 0 : x.text.startsWith(typed) ? 1 : ` ${x.text}`.includes(` ${typed}`) ? 2 : 9)
  let found = free.map((x) => ({ ...x, rank: rank(x) })).filter((x) => x.rank < 9)
  // Rien ne commence ainsi : une seule faute de frappe est pardonnée, la première lettre devant être bonne.
  if (!found.length && typed.length >= 4) found = free.filter((x) => x.text[0] === typed[0] && slips(typed, x.text) < 2).map((x) => ({ ...x, rank: 3 }))
  return found.sort((a, b) => a.rank - b.rank || b.uses - a.uses || a.order - b.order).slice(0, max).map((x) => ({ label: x.label, quantity }))
}
