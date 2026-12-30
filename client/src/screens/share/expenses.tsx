import { Lock, LockOpen, PencilSimple, Plus, Trash } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom'
import type { Balances, EventDetail, Expense, MemberRef, Settlement } from '../../../../shared/api.ts'
import { api, buzz, useGet, useSend } from '../../lib/api.ts'
import { dayLabel, money, plural } from '../../lib/format.ts'
import { Button, Confirm, Empty, Failed, Loading, Row, Screen, Section } from '../../ui/kit.tsx'
import { Avatar, Crowd } from '../../ui/people.tsx'
import { useGroupSummary } from './common.ts'
import { ExpenseSheet } from './expense-form.tsx'
import './share.css'

type Block_ = Balances['byCurrency'][number]
type Transfer = Block_['transfers'][number]
const who = (m: MemberRef, mine: string) => (m.id === mine ? 'toi' : m.displayName)
const Who = (m: MemberRef, mine: string) => (m.id === mine ? 'Toi' : m.displayName)

function headline(b: Block_, mine: string): { text: string; tone: string } {
  const net = b.members.find((m) => m.member.id === mine)?.netMinor ?? 0
  if (net > 0) return { text: `On te doit ${money(net, b.currency)}`, tone: 'ok' }
  if (net === 0) return { text: 'Tu es quitte', tone: '' }
  const due = b.transfers.filter((t) => t.from.id === mine)
  if (due.length === 1) return { text: `Tu dois ${money(due[0]!.amountMinor, b.currency)} à ${due[0]!.to.displayName}`, tone: 'alerte' }
  return { text: `Tu dois ${money(-net, b.currency)}`, tone: 'alerte' }
}

export function Accounts({ groupId, eventId, canClose, embedded, onAdd }: { groupId: string; eventId?: string; canClose?: boolean; embedded?: boolean; onAdd?: () => void }) {
  const mine = useGroupSummary(groupId)?.myMembershipId ?? ''
  const query = eventId ? `?evenement=${eventId}` : ''
  const balances = useGet<Balances>(`/groupes/${groupId}/soldes${query}`)
  const expenses = useGet<Expense[]>(`/groupes/${groupId}/depenses${query}`)
  const settlements = useGet<Settlement[]>(`/groupes/${groupId}/remboursements${query}`)
  const [adding, setAdding] = useState(false)
  const [paying, setPaying] = useState<{ t: Transfer; currency: string } | null>(null)
  const [confirming, setConfirming] = useState<Settlement | null>(null)
  const [cancelling, setCancelling] = useState<Settlement | null>(null)
  const [closing, setClosing] = useState(false)
  const rembs = `/groupes/${groupId}/remboursements`
  const settle = useSend(() => api('POST', rembs, { fromMembershipId: paying!.t.from.id, toMembershipId: paying!.t.to.id, amountMinor: paying!.t.amountMinor, currency: paying!.currency, ...(eventId ? { eventId } : {}) }),
    { done: 'Remboursement noté', onSuccess: () => { buzz(); setPaying(null) } })
  const confirm = useSend((id: string) => api('POST', `${rembs}/${id}/confirmation`), { done: 'Remboursement confirmé', onSuccess: () => { buzz(); setConfirming(null) } })
  const cancel = useSend((id: string) => api('DELETE', `${rembs}/${id}`), { done: 'Remboursement annulé', onSuccess: () => setCancelling(null) })
  const closed = balances.data?.closed ?? false
  const toggle = useSend(() => api(closed ? 'DELETE' : 'POST', `/groupes/${groupId}/evenements/${eventId}/cloture`), { done: closed ? 'Comptes rouverts' : 'Comptes clos', onSuccess: () => setClosing(false) })

  const failed = balances.error ?? expenses.error ?? settlements.error
  if (failed && !(balances.data && expenses.data)) return <Failed error={failed} retry={() => { void balances.refetch(); void expenses.refetch(); void settlements.refetch() }} />
  if (!balances.data || !expenses.data) return <Loading rows={4} />

  const blocks = balances.data.byCurrency
  const days = [...new Set(expenses.data.map((e) => e.spentOn))]
  const add = onAdd ?? (() => setAdding(true))
  const empty = !expenses.data.length && !settlements.data?.length

  return (
    <div className="pile-l sh-comptes">
      {empty ? (
        <Empty title="Aucune dépense" text={closed ? 'Les comptes de cette soirée sont clos.' : 'Note la première, les comptes se font tout seuls.'} action={closed || !embedded ? undefined : <Button onClick={add}>Ajouter une dépense</Button>} />
      ) : (
        <div className="marge pile">
          {blocks.map((b) => {
            const h = headline(b, mine)
            return (
              <div key={b.currency}>
                <p className={`sh-phrase ${h.tone}`}>{h.text}</p>
                <p className="doux petit">{money(b.totalMinor, b.currency)} dépensés {eventId ? 'pour cette soirée' : 'au total'}</p>
              </div>
            )
          })}
          {closed && <p className="sh-clos"><Lock size={20} weight="bold" />Comptes clos{balances.data.closedAt ? `, ${dayLabel(balances.data.closedAt).toLocaleLowerCase('fr')}` : ''}</p>}
          {embedded && !closed && <Button wide onClick={add}><Plus size={20} weight="bold" />Ajouter une dépense</Button>}
        </div>
      )}

      {blocks.some((b) => b.transfers.length) && (
        <Section title="Pour être quittes">
          <ul className="bloc">
            {blocks.flatMap((b) => b.transfers.map((t) => (
              <li key={`${b.currency}${t.from.id}${t.to.id}`} className="rang">
                <Avatar person={t.from} size={36} />
                <span className="pousse">
                  <strong className="num">{money(t.amountMinor, b.currency)}</strong>
                  <span className="detail">{t.from.id === mine ? 'Tu dois à' : `${t.from.displayName} doit à`} {t.to.id === mine ? 'toi' : t.to.displayName}</span>
                </span>
                <Button short look={t.from.id === mine || t.to.id === mine ? undefined : 'creux'} onClick={() => setPaying({ t, currency: b.currency })}>C’est réglé</Button>
              </li>
            )))}
          </ul>
          <p className="doux petit sh-note">L’argent circule hors de l’app : virement, espèces, comme tu veux. Ici on le note seulement.</p>
        </Section>
      )}

      {blocks.map((b) => {
        const max = Math.max(1, ...b.members.map((m) => Math.abs(m.netMinor)))
        return (
          <Section key={b.currency} title={blocks.length > 1 ? `Soldes en ${b.currency}` : 'Les soldes'}>
            <ul className="bloc sh-soldes">
              {b.members.map((m) => (
                <li key={m.member.id}>
                  <Avatar person={m.member} size={32} />
                  <span className="pousse">
                    <span className="ligne"><span className="coupe pousse">{Who(m.member, mine)}</span><strong className={`num ${m.netMinor > 0 ? 'ok' : m.netMinor < 0 ? 'alerte' : 'doux'}`}>{money(m.netMinor, b.currency, true)}</strong></span>
                    <span className="sh-balance" aria-hidden="true"><span className={m.netMinor < 0 ? 'sh-doit' : 'sh-recoit'} style={{ width: `${(Math.abs(m.netMinor) / max) * 50}%` }} /></span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )
      })}

      {days.map((d) => (
        <Section key={d} title={dayLabel(d)}>
          <div className="bloc">
            {expenses.data.filter((e) => e.spentOn === d).map((e) => (
              <Row key={e.id} to={`/g/${groupId}/comptes/${e.id}`} chevron={false} icon={<Avatar person={e.payer} size={38} />} title={e.label}
                detail={`${Who(e.payer, mine)}, pour ${plural(e.shares.length, 'personne')}${!eventId && e.eventTitle ? `, ${e.eventTitle}` : ''}`}
                end={<strong className="num">{money(e.amountMinor, e.currency)}</strong>} />
            ))}
          </div>
        </Section>
      ))}

      {!!settlements.data?.length && (
        <Section title="Remboursements">
          <ul className="bloc">
            {settlements.data.map((s) => (
              <li key={s.id} className="rang sh-remb">
                <span className="pousse">
                  <strong>{s.from.id === mine ? 'Tu as rendu à' : `${s.from.displayName} a rendu à`} {s.to.id === mine ? 'toi' : s.to.displayName}</strong>
                  <span className="detail">{money(s.amountMinor, s.currency)}, {dayLabel(s.settledOn, true)}, {s.confirmed ? 'confirmé' : 'à confirmer'}</span>
                </span>
                {s.canConfirm && <Button short onClick={() => setConfirming(s)}>Confirmer</Button>}
                {s.canCancel && <Button short look="danger" onClick={() => setCancelling(s)}>Annuler</Button>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {canClose && eventId && !(empty && !closed) && (
        <div className="marge">
          <Button wide look="creux" onClick={() => setClosing(true)}>{closed ? <LockOpen size={20} weight="bold" /> : <Lock size={20} weight="bold" />}{closed ? 'Rouvrir les comptes' : 'Clôturer les comptes'}</Button>
        </div>
      )}

      {!onAdd && adding && <ExpenseSheet open onClose={() => setAdding(false)} groupId={groupId} eventId={eventId} />}
      <Confirm open={!!paying} onClose={() => setPaying(null)} title="C’est réglé ?" busy={settle.isPending} action="Noter le remboursement" onConfirm={() => settle.mutate()}
        text={paying && `${Who(paying.t.from, mine)} a donné ${money(paying.t.amountMinor, paying.currency)} à ${who(paying.t.to, mine)}. L’app ne déplace pas d’argent, elle le note seulement.`} />
      <Confirm open={!!confirming} onClose={() => setConfirming(null)} title="Argent reçu ?" busy={confirm.isPending} action="Confirmer la réception" onConfirm={() => confirm.mutate(confirming!.id)}
        text={confirming && `Tu as bien reçu ${money(confirming.amountMinor, confirming.currency)} de ${confirming.from.displayName}. Ensuite, on ne pourra plus l’annuler.`} />
      <Confirm open={!!cancelling} onClose={() => setCancelling(null)} title="Annuler ce remboursement ?" busy={cancel.isPending} action="Annuler le remboursement" onConfirm={() => cancel.mutate(cancelling!.id)}
        text="Les soldes reviennent comme avant." />
      <Confirm open={closing} onClose={() => setClosing(false)} title={closed ? 'Rouvrir les comptes ?' : 'Clôturer les comptes ?'} busy={toggle.isPending} action={closed ? 'Rouvrir' : 'Clôturer'} onConfirm={() => toggle.mutate()}
        text={closed ? 'Les dépenses de la soirée redeviennent modifiables.' : 'Les dépenses de la soirée ne pourront plus changer. Les remboursements restent possibles.'} />
    </div>
  )
}

export function ComptesPage() {
  const { g = '' } = useParams()
  const group = useGroupSummary(g)
  const [params, setParams] = useSearchParams()
  const eventId = params.get('evenement') ?? undefined
  const [adding, setAdding] = useState(false)
  const all = useGet<Expense[]>(`/groupes/${g}/depenses`)
  const detail = useGet<EventDetail>(eventId ? `/groupes/${g}/evenements/${eventId}` : null)
  const balances = useGet<Balances>(`/groupes/${g}/soldes${eventId ? `?evenement=${eventId}` : ''}`)
  useEffect(() => {
    if (!params.has('ajouter')) return
    setAdding(true)
    setParams((p) => { p.delete('ajouter'); return p }, { replace: true })
  }, [params, setParams])

  const events = new Map<string, string>()
  for (const e of all.data ?? []) if (e.eventId) events.set(e.eventId, e.eventTitle ?? 'Soirée')
  if (eventId && detail.data) events.set(eventId, detail.data.title)
  const pick = (id?: string) => setParams(id ? { evenement: id } : {}, { replace: true })

  return (
    <Screen title="Comptes" back={`/g/${g}`} className={`sh-s-${group?.color ?? 'menthe'}`}
      footer={balances.data?.closed ? undefined : <Button wide onClick={() => setAdding(true)}><Plus size={22} weight="bold" />Ajouter une dépense</Button>}>
      <div className="pile sh-haut">
        {events.size > 0 && (
          <div className="glisse" role="group" aria-label="Filtrer par soirée">
            <button type="button" className="pastille" aria-pressed={!eventId} onClick={() => pick()}>Tout</button>
            {[...events].map(([id, title]) => <button type="button" key={id} className="pastille" aria-pressed={id === eventId} onClick={() => pick(id)}>{title}</button>)}
          </div>
        )}
        <Accounts key={eventId ?? ''} groupId={g} eventId={eventId} canClose={detail.data?.canEdit} onAdd={() => setAdding(true)} />
      </div>
      {adding && <ExpenseSheet open onClose={() => setAdding(false)} groupId={g} eventId={eventId} />}
    </Screen>
  )
}

export function ExpensePage() {
  const { g = '', d = '' } = useParams(); const nav = useNavigate()
  const group = useGroupSummary(g)
  const mine = group?.myMembershipId ?? ''
  const q = useGet<Expense>(`/groupes/${g}/depenses/${d}`)
  const [editing, setEditing] = useState(false); const [erase, setErase] = useState(false)
  const remove = useSend(() => api('DELETE', `/groupes/${g}/depenses/${d}`), { done: 'Dépense supprimée', onSuccess: () => nav(`/g/${g}/comptes`, { replace: true }) })
  const e = q.data
  return (
    <Screen title="Dépense" back={`/g/${g}/comptes`} className={`sh-s-${group?.color ?? 'menthe'}`}
      footer={e?.canEdit ? <Button wide onClick={() => setEditing(true)}><PencilSimple size={20} weight="bold" />Modifier</Button> : undefined}>
      {q.isError && !e ? <Failed error={q.error} retry={() => void q.refetch()} /> : !e ? <Loading rows={3} /> : (
        <div className="pile-l sh-haut">
          <div className="marge sh-recu">
            <h2>{e.label}</h2>
            <p className="sh-gros num">{money(e.amountMinor, e.currency)}</p>
            {e.currency !== e.targetCurrency && <p className="doux">Soit {money(e.amountTargetMinor, e.targetCurrency)}, au taux de {String(e.ratePpm / 1e6).replace('.', ',')}</p>}
            <p className="doux">{e.payer.id === mine ? 'Tu as payé' : `${e.payer.displayName} a payé`}, {dayLabel(e.spentOn).toLocaleLowerCase('fr')}</p>
            <Crowd people={e.shares.map((s) => s.member)} size={36} />
          </div>
          {e.eventId && <div className="marge"><Link className="pastille" to={`/g/${g}/e/${e.eventId}`}>{e.eventTitle}</Link></div>}
          <Section title={e.splitMode === 'equal' ? 'À parts égales' : e.splitMode === 'weights' ? 'Par parts' : 'Montants choisis'}>
            <div className="bloc">
              {e.shares.map((s) => (
                <Row key={s.member.id} icon={<Avatar person={s.member} size={36} />} title={Who(s.member, mine)} detail={e.splitMode === 'weights' ? plural(s.weight, 'part') : undefined}
                  end={<span className="num">{money(s.shareMinor, e.currency)}</span>} />
              ))}
            </div>
          </Section>
          {e.note && <Section title="Note"><p className="sh-texte">{e.note}</p></Section>}
          {e.canEdit && <div className="marge"><Button wide look="danger" onClick={() => setErase(true)}><Trash size={20} weight="bold" />Supprimer la dépense</Button></div>}
        </div>
      )}
      {editing && e && <ExpenseSheet open onClose={() => setEditing(false)} groupId={g} expense={e} />}
      <Confirm open={erase} onClose={() => setErase(false)} title="Supprimer cette dépense ?" text="Les soldes sont recalculés. Un admin peut la restaurer depuis la corbeille." action="Supprimer" busy={remove.isPending} onConfirm={() => remove.mutate()} />
    </Screen>
  )
}
