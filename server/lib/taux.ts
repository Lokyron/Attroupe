// Taux de référence de la Banque centrale européenne : publiés chaque jour ouvré vers 16 h, pour 1 euro, sur 90 jours.
// Aucune donnée du groupe ne sort : le fichier est le même pour tout le monde.
const URL_BCE = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml'
const FRESH = 3_600_000, RETRY = 300_000

type Day = { day: string; rates: Map<string, number> }
let days: Day[] = [] // du plus récent au plus ancien
let nextTry = 0
let pending: Promise<void> | null = null

export function readRates(xml: string): Day[] {
  return [...xml.matchAll(/<Cube time=['"](\d{4}-\d{2}-\d{2})['"]>([\s\S]*?)<\/Cube>/g)].map(([, day, body]) => ({
    day: day!, rates: new Map([['EUR', 1], ...[...body!.matchAll(/currency=['"]([A-Z]{3})['"] rate=['"](\d+(?:\.\d+)?)['"]/g)].map((m) => [m[1]!, Number(m[2])] as [string, number]).filter(([, r]) => r > 0)]),
  })).sort((a, b) => b.day.localeCompare(a.day))
}
async function load(): Promise<void> {
  try {
    const r = await fetch(URL_BCE, { signal: AbortSignal.timeout(8_000) })
    if (!r.ok) throw new Error(`réponse ${r.status}`)
    const read = readRates(await r.text())
    if (!read.length) throw new Error('fichier illisible')
    days = read; nextTry = Date.now() + FRESH
  } catch (e) { nextTry = Date.now() + RETRY; console.error('[taux BCE]', (e as Error).message) } // les derniers taux connus restent utilisables
}

/** Taux du jour demandé, ou du dernier jour publié avant lui (week-end, jour férié). Null : devise non suivie, date trop ancienne ou BCE injoignable. */
export async function officialRate(from: string, to: string, day: string): Promise<{ ratePpm: number; day: string } | null> {
  if (Date.now() >= nextTry) await (pending ??= load().finally(() => { pending = null }))
  const found = days.find((d) => d.day <= day)
  const a = found?.rates.get(from), b = found?.rates.get(to)
  const ratePpm = a && b ? Math.round((b / a) * 1_000_000) : 0
  return ratePpm > 0 ? { ratePpm, day: found!.day } : null
}
