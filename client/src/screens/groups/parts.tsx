import { useNavigate } from 'react-router-dom'
import { SIROPS, type Currency, type GroupSummary, type InvitationReceived, type Sirop } from '../../../../shared/api.ts'
import { api, buzz, useGet, useSend } from '../../lib/api.ts'
import { plural } from '../../lib/format.ts'
import { Button, Select } from '../../ui/kit.tsx'
import { sirop } from '../../ui/people.tsx'
import './groups.css'

export const SIROP_NAMES: Record<Sirop, string> = { menthe: 'Menthe', grenadine: 'Grenadine', pastis: 'Pastis', curacao: 'Curaçao', peche: 'Pêche', cassis: 'Cassis' }

export const GroupDot = ({ group, size = 56 }: { group: { name: string; emoji: string | null; color: Sirop }; size?: number }) =>
  <span className="sirop gr-rond" style={{ ...sirop(group.color), width: size, height: size, fontSize: size * .46 }} aria-hidden="true">{group.emoji || group.name.charAt(0).toUpperCase()}</span>

export const SiropPicker = ({ value, onChange }: { value: Sirop; onChange: (s: Sirop) => void }) => (
  <fieldset className="gr-sirops"><legend>Sirop du groupe</legend>
    {SIROPS.map((s) => <button type="button" key={s} className="sirop" style={sirop(s)} aria-pressed={s === value} onClick={() => { buzz(); onChange(s) }}>{SIROP_NAMES[s]}</button>)}
  </fieldset>
)
export function CurrencySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const list = useGet<Currency[]>('/devises').data ?? []
  const options = list.map((c) => ({ value: c.code, label: `${c.name} (${c.symbol})` }))
  if (!list.some((c) => c.code === value)) options.unshift({ value, label: value })
  return <Select label="Devise des comptes" value={value} onChange={onChange} options={options} />
}
export function InvitationCard({ inv }: { inv: InvitationReceived }) {
  const nav = useNavigate()
  const accept = useSend(() => api<GroupSummary>('POST', `/moi/invitations/${inv.id}/acceptation`), { done: 'Tu as rejoint le groupe', onSuccess: (g) => nav(`/g/${g.id}`) })
  const refuse = useSend(() => api('POST', `/moi/invitations/${inv.id}/refus`), { done: 'Invitation refusée' })
  return (
    <article className="sirop gr-invit" style={sirop(inv.groupColor)}>
      <h3>{inv.groupEmoji} {inv.groupName}</h3>
      <p>{inv.invitedBy} t'invite, {plural(inv.memberCount, 'membre')}</p>
      {inv.message && <p className="gr-mot">« {inv.message} »</p>}
      <div className="ligne">
        <Button short className="gr-encre" busy={accept.isPending} onClick={() => { buzz(); accept.mutate() }}>Rejoindre</Button>
        <Button short look="danger" className="gr-refus" busy={refuse.isPending} onClick={() => refuse.mutate()}>Refuser</Button>
      </div>
    </article>
  )
}
