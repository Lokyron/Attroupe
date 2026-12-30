// Argent : uniquement des entiers en unités mineures ; BigInt pour les taux.
import type { Currency } from '../../shared/api.ts'

export const CURRENCIES: Currency[] = ([
  ['EUR', 'Euro', '€'], ['USD', 'Dollar américain', '$'], ['GBP', 'Livre sterling', '£'], ['CHF', 'Franc suisse', 'CHF'], ['CAD', 'Dollar canadien', 'CA$'],
  ['JPY', 'Yen', '¥', 0], ['CNY', 'Yuan', 'CN¥'], ['MXN', 'Peso mexicain', 'MX$'], ['AUD', 'Dollar australien', 'A$'], ['SEK', 'Couronne suédoise', 'kr'],
  ['NOK', 'Couronne norvégienne', 'kr'], ['DKK', 'Couronne danoise', 'kr'], ['PLN', 'Zloty', 'zł'], ['CZK', 'Couronne tchèque', 'Kč'],
  ['MAD', 'Dirham marocain', 'DH'], ['THB', 'Baht', '฿'], ['TRY', 'Livre turque', '₺'],
] as [string, string, string, number?][]).map(([code, name, symbol, exponent = 2]) => ({ code, name, symbol, exponent }))
export const CODES = CURRENCIES.map((c) => c.code) as [string, ...string[]]
const exponent = (code: string) => CURRENCIES.find((c) => c.code === code)?.exponent ?? 2

/** ratePpm : valeur d'une unité de `from` en unités de `to`, en millionièmes. Arrondi au plus proche. */
export function convert(amountMinor: number, from: string, to: string, ratePpm: number): number {
  const num = BigInt(amountMinor) * BigInt(ratePpm) * 10n ** BigInt(exponent(to))
  const den = 1_000_000n * 10n ** BigInt(exponent(from))
  return Number((2n * num + den) / (2n * den))
}

/** Plus grand reste : les parts sont entières et leur somme vaut exactement `total`. À égalité, l'ordre d'entrée départage. */
export function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, w) => a + BigInt(w), 0n)
  const exact = weights.map((w, i) => ({ i, q: (BigInt(total) * BigInt(w)) / sum, r: (BigInt(total) * BigInt(w)) % sum }))
  let rest = BigInt(total) - exact.reduce((a, x) => a + x.q, 0n)
  for (const x of [...exact].sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1))) {
    if (rest <= 0n) break
    x.q++; rest--
  }
  return exact.map((x) => Number(x.q))
}

/** Virements qui soldent tout le monde (glouton : le plus gros débiteur paie le plus gros créancier). */
export function transfers(nets: { id: string; net: number }[]): { from: string; to: string; amount: number }[] {
  const left = nets.filter((n) => n.net !== 0).map((n) => ({ ...n }))
  const out: { from: string; to: string; amount: number }[] = []
  for (;;) {
    left.sort((a, b) => b.net - a.net || a.id.localeCompare(b.id))
    const to = left[0]; const from = left.at(-1)
    if (!to || !from || to.net <= 0 || from.net >= 0) return out
    const amount = Math.min(to.net, -from.net)
    out.push({ from: from.id, to: to.id, amount })
    to.net -= amount; from.net += amount
  }
}
