import { Check, Minus, Plus } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import type { Currency, EventDetail, EventSummary, Expense, ExpenseInput, Group, OfficialRate, SplitMode } from '../../../../shared/api.ts'
import { api, buzz, useGet, useGroup, useSend } from '../../lib/api.ts'
import { exponentOf, money, parseMoney, plural, today } from '../../lib/format.ts'
import { Button, Failed, Field, Area, Loading, Segmented, Select, Sheet } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'

/** Même calcul que le serveur : arrondi au plus proche, puis plus grand reste. */
function convert(minor: number, from: string, to: string, ppm: number): number {
  const num = BigInt(minor) * BigInt(ppm) * 10n ** BigInt(exponentOf(to))
  const den = 1_000_000n * 10n ** BigInt(exponentOf(from))
  return Number((2n * num + den) / (2n * den))
}
function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, w) => a + BigInt(w), 0n)
  if (sum === 0n) return weights.map(() => 0)
  const exact = weights.map((w, i) => ({ i, q: (BigInt(total) * BigInt(w)) / sum, r: (BigInt(total) * BigInt(w)) % sum }))
  let rest = BigInt(total) - exact.reduce((a, x) => a + x.q, 0n)
  for (const x of [...exact].sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1))) {
    if (rest <= 0n) break
    x.q++; rest--
  }
  return exact.map((x) => Number(x.q))
}
const parseRate = (t: string) => {
  const m = /^(\d{1,6})(?:[.,](\d{0,6}))?$/.exec(t.replace(/\s/g, ''))
  return m ? Number(m[1]) * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0')) : 0
}
const rateText = (ppm: number) => (ppm / 1e6).toFixed(6).replace(/\.?0+$/, '').replace('.', ',')
const plain = (minor: number, currency: string) => { const x = exponentOf(currency); return (minor / 10 ** x).toFixed(x).replace('.', ',') }

export function ExpenseSheet({ open, onClose, groupId, eventId, expense }: { open: boolean; onClose: () => void; groupId: string; eventId?: string; expense?: Expense }) {
  const group = useGroup(groupId)
  return (
    <Sheet open={open} onClose={onClose} title={expense ? 'Modifier la dépense' : 'Ajouter une dépense'}>
      {group.isError && !group.data ? <Failed error={group.error} retry={() => void group.refetch()} />
        : !group.data ? <Loading />
          : <Form group={group.data} eventId={eventId} expense={expense} onClose={onClose} />}
    </Sheet>
  )
}

function Form({ group, eventId, expense, onClose }: { group: Group; eventId?: string; expense?: Expense; onClose: () => void }) {
  const g = group.id
  const active = group.members.filter((m) => m.status === 'active')
  const people = group.members.filter((m) => m.status === 'active' || expense?.shares.some((s) => s.member.id === m.id) || expense?.payer.id === m.id)
  const [amount, setAmount] = useState(expense ? plain(expense.amountMinor, expense.currency) : '')
  const [label, setLabel] = useState(expense?.label ?? '')
  const [payer, setPayer] = useState(expense?.payer.id ?? group.myMembershipId)
  const [chosen, setChosen] = useState<string[]>(expense ? expense.shares.map((s) => s.member.id) : active.map((m) => m.id))
  const [mode, setMode] = useState<SplitMode>(expense?.splitMode ?? 'equal')
  const [weights, setWeights] = useState<Record<string, number>>(() => Object.fromEntries(expense?.shares.map((s) => [s.member.id, s.weight]) ?? []))
  const [exact, setExact] = useState<Record<string, string>>(() => Object.fromEntries(expense?.splitMode === 'exact' ? expense.shares.map((s) => [s.member.id, plain(s.shareMinor, expense.currency)]) : []))
  const [currency, setCurrency] = useState(expense?.currency ?? '')
  /* Taux tapé à la main ou déjà enregistré : il ne vaut que pour ces deux devises. Sinon, le taux officiel. */
  const [typed, setTyped] = useState(expense && expense.currency !== expense.targetCurrency ? { pair: `${expense.currency}>${expense.targetCurrency}`, text: rateText(expense.ratePpm) } : null)
  const [date, setDate] = useState(expense?.spentOn ?? today())
  const [event, setEvent] = useState(expense ? expense.eventId ?? '' : eventId ?? '')
  const [note, setNote] = useState(expense?.note ?? '')

  /* Après la feuille, qui prend le focus à l'ouverture. */
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { if (expense) return; const h = setTimeout(() => first.current?.focus({ preventScroll: true }), 60); return () => clearTimeout(h) }, [expense])

  const currencies = useGet<Currency[]>('/devises')
  const events = useGet<EventSummary[]>(`/groupes/${g}/evenements`)
  const detail = useGet<EventDetail>(event ? `/groupes/${g}/evenements/${event}` : null)
  const target = expense && (expense.eventId ?? '') === event ? expense.targetCurrency : (event ? detail.data?.currency : undefined) ?? group.currency
  const cur = currency || target
  const total = parseMoney(amount, cur)
  const foreign = cur !== target
  const pair = `${cur}>${target}`
  const official = useGet<OfficialRate>(foreign && date ? `/taux?de=${cur}&vers=${target}&jour=${date}` : null)
  const officialPpm = foreign ? official.data?.ratePpm ?? 0 : 0
  const mine = typed?.pair === pair ? typed.text : null
  const rate = mine ?? (officialPpm ? rateText(officialPpm) : '')
  const ppm = foreign ? parseRate(rate) : 1_000_000
  const rateHint = [
    official.isLoading ? 'Recherche du taux officiel.'
      : !officialPpm ? 'Pas de taux officiel pour cette devise ou cette date. Indique-le.'
        : ppm === officialPpm ? `Taux officiel de la Banque centrale européenne du ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(new Date(`${official.data!.day}T12:00:00`))}.` : 'Taux personnalisé.',
    total && ppm ? `Soit ${money(convert(total, cur, target, ppm), target)}.` : '',
  ].filter(Boolean).join(' ')

  const ids = [...chosen].sort((a, b) => a.localeCompare(b))
  const own = total === null ? ids.map(() => 0)
    : mode === 'exact' ? ids.map((id) => parseMoney(exact[id] || '0', cur) ?? 0)
      : split(total, ids.map((id) => (mode === 'weights' ? weights[id] ?? 1 : 1)))
  const rest = (total ?? 0) - own.reduce((a, b) => a + b, 0)
  const unreadable = mode === 'exact' && ids.some((id) => exact[id] && parseMoney(exact[id]!, cur) === null)

  const problem = !total ? 'Indique le montant.'
    : !label.trim() ? 'Donne un nom à la dépense.'
      : !ids.length ? 'Choisis au moins une personne.'
        : unreadable ? 'Un montant est illisible.'
          : rest !== 0 ? (rest > 0 ? `Reste ${money(rest, cur)} à répartir.` : `${money(-rest, cur)} en trop.`)
            : foreign && !ppm ? (official.isLoading ? 'Recherche du taux officiel.' : 'Indique le taux de change.')
              : !date ? 'Choisis la date.'
                : null

  const save = useSend(() => {
    const body: ExpenseInput = {
      label: label.trim(), amountMinor: total!, currency: cur, ...(foreign ? { ratePpm: ppm } : {}), payerMembershipId: payer, spentOn: date,
      eventId: event || null, note: note.trim() || null, splitMode: mode,
      shares: ids.map((id, i) => ({ membershipId: id, ...(mode === 'weights' ? { weight: weights[id] ?? 1 } : mode === 'exact' ? { shareMinor: own[i]! } : {}) })),
    }
    return api(expense ? 'PATCH' : 'POST', `/groupes/${g}/depenses${expense ? `/${expense.id}` : ''}`, body)
  }, { done: expense ? 'Dépense modifiée' : 'Dépense ajoutée', onSuccess: () => { buzz(); onClose() } })

  const present = detail.data?.attendances.filter((a) => a.status === 'yes').map((a) => a.member.id) ?? []
  const toggle = (id: string) => { buzz(6); setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])) }
  const name = (id: string) => (id === group.myMembershipId ? 'Moi' : group.members.find((m) => m.id === id)?.displayName ?? '')

  return (
    <form className="pile-l" noValidate onSubmit={(e) => { e.preventDefault(); if (!problem && !save.isPending) save.mutate() }}>
      <div className="pile">
        <label className="sh-montant">
          <span className="sr">Montant</span>
          <input inputMode="decimal" autoComplete="off" enterKeyHint="next" placeholder="0" ref={first} value={amount} onChange={(e) => setAmount(e.target.value)} size={Math.max(1, amount.length)} />
          <select aria-label="Devise" value={cur} onChange={(e) => setCurrency(e.target.value)}>
            {(currencies.data?.map((c) => c.code) ?? [cur]).map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        {foreign && (
          <Field label={`1 ${cur} vaut combien de ${target}`} inputMode="decimal" autoComplete="off" value={rate} onChange={(e) => setTyped({ pair, text: e.target.value })} hint={rateHint} />
        )}
        {officialPpm > 0 && ppm !== officialPpm && <div className="sh-choix"><button type="button" className="pastille" onClick={() => setTyped(null)}>Utiliser le taux officiel</button></div>}
        <Field label="Pour quoi" value={label} maxLength={160} enterKeyHint="done" placeholder="Courses, essence, pizzas" onChange={(e) => setLabel(e.target.value)} />
      </div>

      <fieldset className="sh-groupe-champ">
        <legend>Payé par</legend>
        <div className="sh-choix">
          {people.map((m) => <button type="button" key={m.id} className="pastille" aria-pressed={m.id === payer} onClick={() => setPayer(m.id)}>{name(m.id)}</button>)}
        </div>
      </fieldset>

      <fieldset className="sh-groupe-champ">
        <legend>Pour qui ({plural(ids.length, 'personne')})</legend>
        <div className="sh-visages">
          {people.map((m) => (
            <button type="button" key={m.id} aria-pressed={chosen.includes(m.id)} onClick={() => toggle(m.id)}>
              <span className="sh-visage"><Avatar person={m} size={50} />{chosen.includes(m.id) && <span className="sh-coche"><Check size={13} weight="bold" /></span>}</span>
              <span className="coupe">{name(m.id)}</span>
            </button>
          ))}
        </div>
        <div className="sh-choix">
          <button type="button" className="pastille" onClick={() => setChosen(chosen.length === active.length ? [] : active.map((m) => m.id))}>{chosen.length === active.length ? 'Personne' : 'Tout le monde'}</button>
          {present.length > 0 && <button type="button" className="pastille" onClick={() => setChosen(present)}>Ceux qui venaient</button>}
        </div>
      </fieldset>

      <div className="pile">
        <Segmented<SplitMode> label="Répartition" value={mode} onChange={setMode} options={[{ value: 'equal', label: 'Égal' }, { value: 'weights', label: 'Parts' }, { value: 'exact', label: 'Montants' }]} />
        {ids.length > 0 && (
          <ul className="bloc sh-creux">
            {people.filter((m) => chosen.includes(m.id)).map((m) => {
              const i = ids.indexOf(m.id); const w = weights[m.id] ?? 1
              return (
                <li key={m.id} className="rang">
                  <span className="pousse"><strong>{name(m.id)}</strong>{mode === 'weights' && <span className="detail num">{money(own[i]!, cur)}</span>}</span>
                  {mode === 'equal' && <span className="num">{money(own[i]!, cur)}</span>}
                  {mode === 'weights' && (
                    <span className="sh-pas">
                      <button type="button" className="rond" aria-label={`Une part de moins pour ${m.displayName}`} disabled={w <= 1} onClick={() => setWeights({ ...weights, [m.id]: w - 1 })}><Minus size={18} weight="bold" /></button>
                      <span className="num" aria-label={plural(w, 'part')}>{w}</span>
                      <button type="button" className="rond" aria-label={`Une part de plus pour ${m.displayName}`} onClick={() => setWeights({ ...weights, [m.id]: w + 1 })}><Plus size={18} weight="bold" /></button>
                    </span>
                  )}
                  {mode === 'exact' && <input className="saisie sh-part num" inputMode="decimal" autoComplete="off" placeholder="0" aria-label={`Part de ${m.displayName}`} value={exact[m.id] ?? ''} onChange={(e) => setExact({ ...exact, [m.id]: e.target.value })} />}
                </li>
              )
            })}
          </ul>
        )}
        {mode === 'exact' && total !== null && (
          <p className={`sh-reste ${rest === 0 ? 'ok' : 'alerte'}`} role="status">{rest === 0 ? 'Tout est réparti' : rest > 0 ? `Reste ${money(rest, cur)} à répartir` : `${money(-rest, cur)} en trop`}</p>
        )}
      </div>

      <div className="pile">
        <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Select label="Soirée" value={event} onChange={setEvent} options={[{ value: '', label: 'Aucune, dépense du groupe' }, ...(events.data ?? []).map((e) => ({ value: e.id, label: e.title })), ...(event && !events.data?.some((e) => e.id === event) ? [{ value: event, label: detail.data?.title ?? expense?.eventTitle ?? 'Cette soirée' }] : [])]} />
        <Area label="Note (facultative)" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div className="sh-valider">
        {problem && <p className="doux petit" role="status">{problem}</p>}
        <Button type="submit" wide busy={save.isPending} disabled={!!problem || (!!event && !detail.data)}>{expense ? 'Enregistrer' : 'Ajouter la dépense'}</Button>
      </div>
    </form>
  )
}
