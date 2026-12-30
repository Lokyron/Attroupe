import type { CSSProperties } from 'react'
import { SIROPS, type Sirop } from '../../../shared/api.ts'
import { initials, plural } from '../lib/format.ts'

export interface Person { id?: string; userId?: string; displayName: string; avatarUrl: string | null }
const seed = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h }
const keyOf = (p: Person) => p.userId ?? p.displayName
/** Couleur stable d'une personne ; `avoid` évite de la fondre dans l'aplat du groupe. */
export function colorOf(p: Person, avoid?: Sirop): string {
  const set = SIROPS.filter((s) => s !== avoid)
  return `var(--${set[seed(keyOf(p)) % set.length]})`
}
export const sirop = (c: Sirop) => ({ '--sirop': `var(--${c})` }) as CSSProperties

export function Avatar({ person, size = 40, avoid }: { person: Person; size?: number; avoid?: Sirop }) {
  return <span className="visage" style={{ width: size, height: size, background: colorOf(person, avoid), fontSize: size * .42 }} aria-hidden="true">{person.avatarUrl ? <img src={person.avatarUrl} alt="" /> : initials(person.displayName)}</span>
}
/**
 * La bande : chacun a une tête et un corps en gélule, comme dans le logo, debout sur le bord bas du
 * conteneur. C'est l'élément signature : le réserver aux gens qui viennent ou qui composent un groupe.
 */
export function Crowd({ people, size = 38, max = 8, avoid, label, more = 0 }: { people: Person[]; size?: number; max?: number; avoid?: Sirop; label?: string; more?: number }) {
  const shown = people.slice(0, max); const rest = people.length - shown.length + more
  return (
    <div className="foule" role="img" aria-label={label ?? (people.length ? people.map((p) => p.displayName).join(', ') : 'Personne pour le moment')}>
      {shown.map((p, i) => {
        const h = seed(keyOf(p)); const tall = size * (.62 + (h % 5) * .13); const lean = ((h >> 3) % 9) - 4
        return (
          <span key={keyOf(p)} className="bonhomme arrive" style={{ marginLeft: i ? -size * .05 : 0, rotate: `${lean}deg`, zIndex: h % 3, animationDelay: `${i * 35}ms`, animationFillMode: 'backwards' }}>
            <Avatar person={p} size={size} avoid={avoid} />
            <span className="corps" style={{ width: size * .94, height: tall, marginTop: size * .07, marginBottom: -6, background: colorOf(p, avoid) }} />
          </span>
        )
      })}
      {rest > 0 && <strong style={{ font: `800 ${size * .55}px/1 var(--titre)`, marginLeft: 8, paddingBottom: 14 }} aria-label={`et ${plural(rest, 'autre')}`}>+{rest}</strong>}
    </div>
  )
}
