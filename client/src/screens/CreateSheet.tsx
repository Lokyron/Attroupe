import { CalendarPlus, ChartBarHorizontal, ListChecks, Receipt, UserCircle } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMyself } from '../lib/api.ts'
import { Block, Button, Row, Sheet } from '../ui/kit.tsx'
import { GroupDot } from './plan/bits.tsx'
import { EventForm, ListForm, PollForm, SlotForm } from './plan/forms.tsx'

export { EventForm } from './plan/forms.tsx'

const KINDS = {
  evenement: { label: 'Une soirée', title: 'Nouvelle soirée', Icon: CalendarPlus }, sondage: { label: 'Un sondage', title: 'Nouveau sondage', Icon: ChartBarHorizontal },
  depense: { label: 'Une dépense', title: 'Nouvelle dépense', Icon: Receipt }, liste: { label: 'Une liste', title: 'Nouvelle liste', Icon: ListChecks }, creneau: { label: 'Un créneau perso', title: 'Nouveau créneau', Icon: UserCircle },
} as const
type Kind = keyof typeof KINDS

function Flow({ onClose }: { onClose: () => void }) {
  const me = useMyself(); const nav = useNavigate(); const loc = useLocation(); const params = new URLSearchParams(loc.search)
  const asked = params.get('creer') ?? ''; const here = /^\/g\/([^/]+)/.exec(loc.pathname)?.[1] ?? params.get('groupe')
  const [kind, setKind] = useState<Kind | null>(Object.hasOwn(KINDS, asked) ? (asked as Kind) : null)
  const [groupId, setGroupId] = useState(() => me.groups.find((g) => g.id === here)?.id ?? (me.groups.length === 1 ? me.groups[0]!.id : null))
  const group = me.groups.find((g) => g.id === groupId)
  /** Ferme, retire ?creer de l'adresse, puis va éventuellement voir ce qui vient d'être créé. */
  const leave = (to?: string, state?: { note: boolean }) => {
    onClose()
    if (params.has('creer')) { for (const k of ['creer', 'groupe', 'jour']) params.delete(k); nav({ pathname: loc.pathname, search: params.toString() }, { replace: true }) }
    if (to) nav(to, { state })
  }
  const expense = (g: string) => leave(`/g/${g}/comptes?ajouter=1`)
  const choose = (k: Kind) => { if (k === 'depense' && group) expense(group.id); else setKind(k) }
  const pickGroup = (g: string) => { if (kind === 'depense') expense(g); else setGroupId(g) }
  useEffect(() => { if (kind === 'depense' && group) expense(group.id) }, []) // ouvert par ?creer=depense, groupe déjà connu
  const day = params.get('jour') ?? undefined

  if (!kind) return <Sheet open onClose={() => leave()} title="Créer"><div className="plan-choix">{(Object.keys(KINDS) as Kind[]).map((k) => { const { Icon, label } = KINDS[k]; return <button type="button" key={k} onClick={() => choose(k)}><Icon size={k === 'evenement' ? 36 : 28} weight={k === 'evenement' ? 'fill' : 'bold'} />{label}</button> })}</div></Sheet>
  const { title } = KINDS[kind]
  if (kind === 'creneau') return <Sheet open onClose={() => leave()} title={title}><SlotForm day={day} onDone={() => leave()} /></Sheet>
  if (!me.groups.length) return <Sheet open onClose={() => leave()} title={title}><div className="pile"><p className="doux">Il te faut d'abord un groupe : c'est là que tout se passe.</p><Button wide onClick={() => leave('/groupes')}>Voir mes groupes</Button></div></Sheet>
  if (!group || kind === 'depense') return <Sheet open onClose={() => leave()} title="Avec quel groupe ?"><Block>{me.groups.map((g) => <Row key={g.id} icon={<GroupDot group={g} />} title={g.name} onClick={() => pickGroup(g.id)} chevron />)}</Block></Sheet>
  return (
    <Sheet open onClose={() => leave()} title={title}>
      <div className="plan-form">
        {me.groups.length > 1 && <div className="ligne"><GroupDot group={group} /><strong className="pousse coupe">{group.name}</strong><Button look="creux" short onClick={() => setGroupId(null)}>Changer</Button></div>}
        {kind === 'evenement' ? <EventForm group={group} day={day} onDone={(e) => leave(`/g/${group.id}/e/${e.id}`)} />
          : kind === 'sondage' ? <PollForm group={group} onDone={(p) => leave(`/g/${group.id}/sondages/${p.id}`)} />
            : <ListForm key={group.id} groupId={group.id} onDone={(l, note) => leave(`/g/${group.id}/listes/${l.id}`, { note })} />}
      </div>
    </Sheet>
  )
}
/** Le « + » : quoi, avec qui, puis un formulaire court. S'ouvre aussi par ?creer=evenement (&jour=, &groupe=). */
export const CreateSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => (open ? <Flow onClose={onClose} /> : null)
