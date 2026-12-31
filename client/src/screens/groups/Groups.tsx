import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { GroupSummary, InvitationReceived, Sirop } from '../../../../shared/api.ts'
import { api, useGet, useGroup, useMyself, useSend } from '../../lib/api.ts'
import { plural } from '../../lib/format.ts'
import { Block, Button, Empty, Field, Row, Screen, Section, Sheet } from '../../ui/kit.tsx'
import { Crowd, sirop } from '../../ui/people.tsx'
import { CurrencySelect, InvitationCard, SiropPicker } from './parts.tsx'

function Plate({ group }: { group: GroupSummary }) {
  const members = useGroup(group.id).data?.members.filter((m) => m.status === 'active') ?? []
  return (
    <Link className="sirop gr-aplat" style={sirop(group.color)} to={`/g/${group.id}`}>
      <span className="ligne"><h2 className="pousse">{group.name}</h2>{group.emoji && <span className="gr-emoji" aria-hidden="true">{group.emoji}</span>}</span>
      <span>{plural(group.memberCount, 'membre')}{group.myRole === 'admin' && ', tu es admin'}</span>
      <Crowd people={members.slice(0, 8)} avoid={group.color} size={36} label={members.length ? undefined : plural(group.memberCount, 'membre')} />
    </Link>
  )
}
function CreateGroup({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const [name, setName] = useState(''); const [emoji, setEmoji] = useState(''); const [color, setColor] = useState<Sirop>('menthe'); const [currency, setCurrency] = useState('EUR')
  const create = useSend(() => api<GroupSummary>('POST', '/groupes', { name: name.trim(), emoji: emoji.trim() || null, color, currency, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    { done: 'Groupe créé', onSuccess: (g) => nav(`/g/${g.id}`, { replace: true }) })
  return (
    <Sheet open={open} onClose={onClose} title="Nouveau groupe">
      <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate() }}>
        <Field label="Nom de la bande" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} enterKeyHint="next" />
        <Field label="Son emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={8} hint="Celui du clavier, si tu en veux un." />
        <SiropPicker value={color} onChange={setColor} />
        <CurrencySelect value={currency} onChange={setCurrency} />
        <Button wide type="submit" busy={create.isPending} disabled={!name.trim()}>Créer le groupe</Button>
      </form>
    </Sheet>
  )
}
function Deleted() {
  const [open, setOpen] = useState(false)
  const gone = useGet<{ id: string; name: string; deletedAt: string; daysLeft: number }[]>('/moi/groupes-supprimes')
  const restore = useSend((id: string) => api('POST', `/moi/groupes-supprimes/${id}/restauration`), { done: 'Groupe restauré' })
  if (!gone.data?.length) return null
  return <div className="marge gr-centre">
    <button type="button" className="gr-discret" onClick={() => setOpen(true)}>Groupes supprimés ({gone.data.length})</button>
    <Sheet open={open} onClose={() => setOpen(false)} title="Groupes supprimés">
      <Block>{gone.data.map((g) => <Row key={g.id} title={g.name} detail={`Effacé pour de bon dans ${plural(g.daysLeft, 'jour')}`} end={<Button short look="creux" busy={restore.isPending && restore.variables === g.id} onClick={() => restore.mutate(g.id)}>Restaurer</Button>} />)}</Block>
    </Sheet>
  </div>
}
export function GroupsScreen() {
  const me = useMyself(); const [params, setParams] = useSearchParams()
  const invitations = useGet<InvitationReceived[]>('/moi/invitations')
  const open = params.has('nouveau'); const set = (v: boolean) => setParams(v ? { nouveau: '' } : {}, { replace: true })
  return (
    <Screen tabs big title="Groupes" actions={me.groups.length > 0 && <Button short onClick={() => set(true)}>Créer</Button>}>
      <div className="pile-l">
        {invitations.data?.length ? <Section title="On t'invite"><div className="pile">{invitations.data.map((i) => <InvitationCard key={i.id} inv={i} />)}</div></Section> : null}
        {me.groups.length ? <div className="pile marge">{me.groups.map((g) => <Plate key={g.id} group={g} />)}</div>
          : <Empty title="Aucun groupe" text="Crée le tien, puis fais venir la bande avec un lien." action={<Button onClick={() => set(true)}>Créer un groupe</Button>} />}
        <Deleted />
      </div>
      <CreateGroup open={open} onClose={() => set(false)} />
    </Screen>
  )
}
