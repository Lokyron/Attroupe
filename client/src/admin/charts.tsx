// Graphiques sans bibliothèque : une seule teinte, une seule échelle, survol et tableau de repli.
import { useState } from 'react'

export const nb = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
export const pct = (r: number | null) => (r === null ? 'Aucune donnée' : new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 }).format(r))
/** Graduation ronde au-dessus du maximum. */
function ceiling(max: number): number {
  if (max <= 4) return Math.max(max, 1)
  const p = 10 ** Math.floor(Math.log10(max))
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((v) => v >= max && Number.isInteger(v))!
}
export interface Bar { label: string; /** Sous l'axe. */ tick?: string; value: number }
export function Bars({ data, unit, height = 180 }: { data: Bar[]; unit: string; height?: number }) {
  const [at, setAt] = useState<number | null>(null)
  const top = ceiling(Math.max(...data.map((d) => d.value))), on = at === null ? null : data[at]
  return (
    <figure className="adm-barres">
      <p className="adm-lecture" aria-live="off">{on ? <><strong>{nb(on.value)}</strong> {unit}, {on.label}</> : <span className="doux">Survole le graphique pour lire chaque valeur</span>}</p>
      <div className="adm-trace" style={{ height }} onPointerLeave={() => setAt(null)}>
        <span className="adm-repere" style={{ bottom: '100%' }}>{nb(top)}</span>{top % 2 === 0 && <span className="adm-repere" style={{ bottom: '50%' }}>{nb(top / 2)}</span>}
        <div className="adm-colonnes" data-serre={data.length > 60 || undefined} aria-hidden="true">{data.map((d, i) => <span key={i} data-vu={at === i || undefined} onPointerEnter={() => setAt(i)}><i style={{ height: `${(d.value / top) * 100}%` }} /></span>)}</div>
      </div>
      <div className="adm-axe" aria-hidden="true">{data.map((d, i) => d.tick && <span key={i} style={{ left: `${((i + .5) / data.length) * 100}%` }} data-bord={i / data.length > .94 ? 'fin' : i / data.length < .04 ? 'debut' : undefined}>{d.tick}</span>)}</div>
      <details><summary>Voir les chiffres</summary><div className="adm-chiffres"><table><thead><tr><th>Période</th><th className="n">{unit}</th></tr></thead><tbody>{data.map((d, i) => <tr key={i}><td>{d.label}</td><td className="n">{nb(d.value)}</td></tr>)}</tbody></table></div></details>
    </figure>
  )
}
export function Ranking({ rows, max }: { rows: { label: string; value: number }[]; max?: number }) {
  const top = max || Math.max(...rows.map((r) => r.value), 1)
  return <ul className="adm-rangs">{rows.map((r) => <li key={r.label}><span>{r.label}</span><b className="n">{nb(r.value)}</b><i><u style={{ width: `${Math.min(100, (r.value / top) * 100)}%` }} /></i></li>)}</ul>
}
const day = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
/** Une barre par jour, ou par semaine au-delà de 90 jours. `join` : additionner (créations) ou garder le plus haut (personnes). */
export function daily(days: string[], values: number[], join: 'sum' | 'max' = 'sum'): Bar[] {
  const short = { day: 'numeric', month: 'short' } as const
  if (days.length <= 90) {
    const every = days.length <= 7 ? 1 : days.length <= 30 ? 7 : 15
    return days.map((d, i) => ({ label: day(d, { weekday: 'long', day: 'numeric', month: 'long' }), tick: (days.length - 1 - i) % every ? undefined : day(d, short), value: values[i]! }))
  }
  const out: Bar[] = []
  for (let end = days.length; end > 0; end -= 7) {
    const start = Math.max(0, end - 7), part = values.slice(start, end)
    out.unshift({ label: `du ${day(days[start]!, short)} au ${day(days[end - 1]!, { ...short, year: 'numeric' })}`, tick: out.length % 8 ? undefined : day(days[start]!, { ...short }), value: join === 'sum' ? part.reduce((a, b) => a + b, 0) : Math.max(...part) })
  }
  return out
}
