import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Acquaintances } from '../../../../shared/api.ts'
import { api, useGet, useMyself, useSend } from '../../lib/api.ts'
import { initials } from '../../lib/format.ts'
import { Block, Empty, Failed, Loading, Screen, Section, Switch } from '../../ui/kit.tsx'
import { Avatar, colorOf } from '../../ui/people.tsx'
import './groups.css'

export function CrossLinksSwitch() {
  const me = useMyself()
  const save = useSend((crossLinksVisible: boolean) => api('PATCH', '/moi', { crossLinksVisible }), { done: 'Réglage enregistré' })
  return <Switch label="Montrer les liens croisés" detail="Deux de tes amis voient qu’ils se connaissent ailleurs, sans savoir par quel groupe." checked={save.isPending ? save.variables! : me.crossLinksVisible} onChange={(v) => save.mutate(v)} />
}
function Graph({ data, picked, pick }: { data: Acquaintances; picked: string | null; pick: (id: string | null) => void }) {
  const me = useMyself(); const n = data.people.length; const two = n > 12; const r = n > 24 ? 13 : two ? 17 : 23
  const color = (groupId?: string) => `var(--${me.groups.find((g) => g.id === groupId)?.color ?? 'menthe'})`
  const at = new Map(data.people.map((p, i) => {
    const a = (i / n) * 2 * Math.PI - Math.PI / 2; const d = two && i % 2 ? 98 : 145
    return [p.userId, { x: 180 + d * Math.cos(a), y: 180 + d * Math.sin(a) }]
  }))
  const lit = (a: string, b?: string) => !picked || picked === a || picked === b
  return (
    <svg className="gr-graphe" viewBox="0 0 360 372" role="img" aria-label={`Carte de tes connaissances, ${n} personnes. La liste en dessous dit la même chose.`}>
      {data.people.map((p) => { const q = at.get(p.userId)!; return <line key={p.userId} x1="180" y1="180" x2={q.x} y2={q.y} stroke={color(p.groupIds[0])} strokeWidth="4" strokeLinecap="round" opacity={lit(p.userId) ? 1 : .15} /> })}
      {data.links.map((l) => { const a = at.get(l.a); const b = at.get(l.b); return a && b && <line key={l.a + l.b} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--texte-2)" strokeWidth={picked && lit(l.a, l.b) ? 2.5 : 1.5} strokeDasharray="4 5" opacity={lit(l.a, l.b) ? 1 : .12} /> })}
      <circle cx="180" cy="180" r="30" fill="var(--action)" /><text x="180" y="180" className="gr-moi">Moi</text>
      {data.people.map((p) => { const q = at.get(p.userId)!; return (
        <g key={p.userId} className="gr-noeud" onClick={() => pick(picked === p.userId ? null : p.userId)} opacity={lit(p.userId) || data.links.some((l) => picked && ((l.a === picked && l.b === p.userId) || (l.b === picked && l.a === p.userId))) ? 1 : .3}>
          <circle cx={q.x} cy={q.y} r={r} fill={colorOf(p)} />
          <text x={q.x} y={q.y} className="gr-initiale">{initials(p.displayName)}</text>
          {n <= 24 && <text x={q.x} y={q.y + r + 11} className="gr-nom">{p.displayName.split(' ')[0]!.slice(0, 10)}</text>}
        </g>) })}
    </svg>
  )
}
export function ConnectionsScreen() {
  const q = useGet<Acquaintances>('/moi/connaissances'); const me = useMyself(); const [picked, setPicked] = useState<string | null>(null)
  const data = q.data
  const name = (id: string) => data?.people.find((p) => p.userId === id)?.displayName
  const knows = (id: string) => data!.links.flatMap((l) => l.a === id ? [name(l.b)] : l.b === id ? [name(l.a)] : []).filter(Boolean).join(', ')
  return (
    <Screen title="Connaissances" back="/moi">
      {q.isPending ? <Loading height={200} /> : q.isError && !data ? <Failed error={q.error} retry={() => void q.refetch()} />
        : <div className="pile-l">
          {!data?.people.length ? <Empty title="Personne pour l’instant" text="Rejoins ou crée un groupe, la carte se dessine toute seule." action={<Link className="btn" to="/groupes">Voir mes groupes</Link>} /> : <>
            <div><Graph data={data} picked={picked} pick={setPicked} /><p className="doux petit marge gr-centre">Trait plein : vous partagez un groupe. Pointillé : ils se connaissent aussi ailleurs.</p></div>
            <Section title="En liste"><Block>{data.people.map((p) => (
              <button type="button" key={p.userId} className="rang" aria-pressed={picked === p.userId} onClick={() => setPicked(picked === p.userId ? null : p.userId)}>
                <Avatar person={p} />
                <span className="pousse"><strong>{p.displayName}</strong>
                  <span className="detail">{p.groupIds.map((id) => me.groups.find((g) => g.id === id)?.name).filter(Boolean).join(', ')}</span>
                  {knows(p.userId) && <span className="detail">Connaît aussi {knows(p.userId)}</span>}</span>
              </button>))}</Block></Section>
          </>}
          <div className="marge"><Block><CrossLinksSwitch /></Block></div>
        </div>}
    </Screen>
  )
}
