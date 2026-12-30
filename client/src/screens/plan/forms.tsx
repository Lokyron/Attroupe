import { Plus, X } from '@phosphor-icons/react'
import { useState, type FormEvent } from 'react'
import type { Currency, EventDetail, EventInput, EventSummary, GroupSummary, List, ListKind, PersonalEvent, PersonalEventInput, Poll, PollInput, PollOptionInput } from '../../../../shared/api.ts'
import { api, useGet, useGroup, useSend } from '../../lib/api.ts'
import { addDays, dayLabel, dayOf, toInstant, today } from '../../lib/format.ts'
import { Area, Button, Field, IconButton, Segmented, Select, Switch } from '../../ui/kit.tsx'
import { ConflictNote, mondayOf, More, phoneZone, spanOf, whenOf, type When } from './bits.tsx'

const submit = (run: () => void) => (e: FormEvent) => { e.preventDefault(); run() }
const orNull = (s: string) => s.trim() || null
/** Prochain samedi (aujourd'hui compris) : le jour le plus probable d'une soirée. */
const saturday = () => { const s = addDays(mondayOf(today()), 5); return s < today() ? addDays(s, 7) : s }

/** Création (sans `event`) ou modification d'un événement. */
export function EventForm({ group, event, day, onDone }: { group: GroupSummary; event?: EventDetail; day?: string; onDone: (e: EventDetail) => void }) {
  const members = useGroup(group.id).data?.members.filter((m) => m.status === 'active') ?? []
  const currencies = useGet<Currency[]>('/devises').data
  const [w, setW] = useState<When>(() => (event ? whenOf(event) : { day: day ?? saturday(), start: '20:00', end: '', endDay: '', allDay: false }))
  const [f, setF] = useState({
    title: event?.title ?? '', place: event?.locationName ?? '', address: event?.locationAddress ?? '', arrival: event?.arrivalNote ?? '', host: event?.host?.id ?? '',
    capacity: event?.capacity ? String(event.capacity) : '', currency: event?.currency ?? group.currency, description: event?.description ?? '',
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const when = (p: Partial<When>) => setW({ ...w, ...p })
  const span = spanOf(w); const capacity = Number.parseInt(f.capacity, 10)
  const save = useSend((b: EventInput) => (event ? api<EventDetail>('PATCH', `/groupes/${group.id}/evenements/${event.id}`, b) : api<EventDetail>('POST', `/groupes/${group.id}/evenements`, b)), { done: event ? 'Soirée modifiée' : 'Soirée créée', onSuccess: onDone })
  const go = () => span && save.mutate({
    title: f.title.trim(), ...span, timeZone: phoneZone(), locationName: orNull(f.place), locationAddress: orNull(f.address), arrivalNote: orNull(f.arrival),
    hostMembershipId: f.host || null, capacity: capacity > 0 ? capacity : null, currency: f.currency, description: orNull(f.description),
  })
  const codes = currencies?.some((c) => c.code === f.currency) ? currencies : [{ code: f.currency, name: f.currency }, ...(currencies ?? [])]
  return (
    <form className="plan-form" onSubmit={submit(go)}>
      <Field label="Quoi" value={f.title} onChange={set('title')} placeholder="Apéro sur les quais" maxLength={120} required enterKeyHint="next" autoComplete="off" />
      <div className="plan-deux">
        <Field label="Jour" type="date" value={w.day} onChange={(e) => when({ day: e.target.value })} required />
        {!w.allDay && <Field label="Heure" type="time" value={w.start} onChange={(e) => when({ start: e.target.value })} required />}
      </div>
      <Field label="Où" value={f.place} onChange={set('place')} placeholder="Chez Lou" maxLength={120} enterKeyHint="done" autoComplete="off" />
      <ConflictNote span={span} exclude={event?.id} />
      <More initial={!!event}>
        <Switch label="Toute la journée" checked={w.allDay} onChange={(allDay) => when({ allDay })} />
        <div className="plan-deux">
          {!w.allDay && <Field label="Heure de fin" type="time" value={w.end} onChange={(e) => when({ end: e.target.value })} />}
          <Field label="Dernier jour" type="date" value={w.endDay} min={w.day} onChange={(e) => when({ endDay: e.target.value })} />
        </div>
        <Field label="Adresse" value={f.address} onChange={set('address')} placeholder="12 rue des Lilas, Nantes" maxLength={300} autoComplete="street-address" />
        <Area label="Pour arriver" value={f.arrival} onChange={set('arrival')} placeholder="Code 14B7, 3e étage" maxLength={1000} />
        <Select label="Qui reçoit" value={f.host} onChange={(host) => setF({ ...f, host })} options={[{ value: '', label: 'Personne en particulier' }, ...members.map((m) => ({ value: m.id, label: m.displayName }))]} />
        <Field label="Nombre de places" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" placeholder="Sans limite" />
        <Select label="Devise des comptes" value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={codes.map((c) => ({ value: c.code, label: `${c.name} (${c.code})` }))} />
        <Area label="Description" value={f.description} onChange={set('description')} maxLength={4000} />
      </More>
      <Button type="submit" wide busy={save.isPending} disabled={!f.title.trim() || !span}>{event ? 'Enregistrer' : 'Créer la soirée'}</Button>
    </form>
  )
}

interface Slot { day: string; time: string }
export const slotOption = (s: Slot): PollOptionInput => ({ startsAt: toInstant(s.day, s.time || '00:00'), allDay: !s.time })
/** Vendredi soir, samedi soir et dimanche midi des deux prochains week-ends. */
function quickSlots(): Slot[] {
  const friday = addDays(mondayOf(today()), 4)
  return [0, 7, 14].flatMap((n) => [{ day: addDays(friday, n), time: '20:00' }, { day: addDays(friday, n + 1), time: '20:00' }, { day: addDays(friday, n + 2), time: '12:30' }]).filter((s) => s.day > today()).slice(0, 6)
}
export function PollForm({ group, days, onDone }: { group: GroupSummary; days?: string[]; onDone: (p: Poll) => void }) {
  const [kind, setKind] = useState<'date' | 'choice'>('date')
  const [title, setTitle] = useState(''); const [slots, setSlots] = useState<Slot[]>(() => days?.map((day) => ({ day, time: '20:00' })) ?? [])
  const [texts, setTexts] = useState(['', '']); const [description, setDescription] = useState(''); const [until, setUntil] = useState(''); const [open, setOpen] = useState(true)
  const filled = texts.map((t) => t.trim()).filter(Boolean); const dated = slots.filter((s) => s.day)
  const options = kind === 'date' ? [...dated].sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)).map(slotOption) : filled.map((label) => ({ label }))
  const save = useSend((b: PollInput) => api<Poll>('POST', `/groupes/${group.id}/sondages`, b), { done: 'Sondage lancé', onSuccess: onDone })
  const same = (a: Slot, b: Slot) => a.day === b.day && a.time === b.time
  const patch = (i: number, p: Partial<Slot>) => setSlots(slots.map((s, n) => (n === i ? { ...s, ...p } : s)))
  const add = () => { const last = slots.at(-1); setSlots([...slots, last?.day ? { day: addDays(last.day, 1), time: last.time } : { day: saturday(), time: '20:00' }]) }
  const type = (i: number, v: string) => { const next = texts.map((t, n) => (n === i ? v : t)); if (next.at(-1)!.trim() && next.length < 30) next.push(''); setTexts(next) }
  return (
    <form className="plan-form" onSubmit={submit(() => save.mutate({ kind, title: title.trim(), description: orNull(description), closesAt: until ? toInstant(until, '23:59') : null, allowMemberOptions: open, options }))}>
      {!days && <Segmented label="Type de sondage" value={kind} onChange={setKind} options={[{ value: 'date', label: 'Une date' }, { value: 'choice', label: 'Autre chose' }]} />}
      <Field label={kind === 'date' ? 'Pour quoi' : 'Ta question'} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'date' ? 'Crémaillère' : 'On mange quoi ?'} maxLength={120} required autoComplete="off" enterKeyHint="next" />
      {kind === 'date' ? <div className="plan-options">
        {!days && <div className="glisse plan-bords" role="group" aria-label="Créneaux rapides">{quickSlots().map((q) => { const on = slots.some((s) => same(s, q)); return <button type="button" key={q.day} className="pastille" aria-pressed={on} onClick={() => setSlots(on ? slots.filter((s) => !same(s, q)) : [...slots, q])}>{dayLabel(q.day, true)} {q.time === '20:00' ? 'soir' : 'midi'}</button> })}</div>}
        {slots.map((s, i) => <div className="plan-creneau" key={i}><input className="saisie" type="date" aria-label={`Jour du créneau ${i + 1}`} value={s.day} onChange={(e) => patch(i, { day: e.target.value })} /><input className="saisie" type="time" aria-label={`Heure du créneau ${i + 1}`} value={s.time} onChange={(e) => patch(i, { time: e.target.value })} /><IconButton label={`Retirer le créneau ${i + 1}`} onClick={() => setSlots(slots.filter((_, n) => n !== i))}><X size={20} weight="bold" /></IconButton></div>)}
        <Button look="creux" onClick={add} disabled={slots.length >= 30}><Plus size={20} weight="bold" />Ajouter un créneau</Button>
        <small className="doux">Sans heure, le créneau dure toute la journée.</small>
      </div> : <div className="plan-options" role="group" aria-label="Réponses possibles">{texts.map((t, i) => <input key={i} className="saisie" aria-label={`Réponse ${i + 1}`} placeholder={`Réponse ${i + 1}`} value={t} maxLength={120} onChange={(e) => type(i, e.target.value)} autoComplete="off" enterKeyHint="next" />)}</div>}
      <More>
        <Area label="Précisions" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
        <Field label="Dernier jour pour voter" type="date" min={today()} value={until} onChange={(e) => setUntil(e.target.value)} />
        <Switch label="Chacun peut ajouter une option" checked={open} onChange={setOpen} />
      </More>
      <Button type="submit" wide busy={save.isPending} disabled={!title.trim() || options.length < 2}>{options.length < 2 ? 'Il faut au moins deux options' : 'Lancer le sondage'}</Button>
    </form>
  )
}

const TEMPLATES = [{ value: '', label: 'Vide', title: '', kind: 'courses' }, { value: 'apero', label: 'Apéro', title: 'Apéro', kind: 'courses' }, { value: 'barbecue', label: 'Barbecue', title: 'Barbecue', kind: 'courses' }, { value: 'weekend', label: 'Week-end', title: 'Affaires du week-end', kind: 'affaires' }] as const
export const KINDS: { value: ListKind; label: string }[] = [{ value: 'courses', label: 'Courses' }, { value: 'affaires', label: 'Affaires' }, { value: 'taches', label: 'À faire' }]
/** Soirées à venir du groupe, plus celle déjà choisie même si elle est passée. */
export function EventChoice({ groupId, value, current, onChange }: { groupId: string; value: string; current?: { id: string; title: string } | null; onChange: (id: string) => void }) {
  const events = (useGet<EventSummary[]>(`/groupes/${groupId}/evenements?du=${today()}`).data ?? []).filter((e) => e.status !== 'cancelled' && e.id !== current?.id)
  return <Select label="Pour une soirée ?" value={value} onChange={onChange} options={[{ value: '', label: 'Non, liste indépendante' }, ...(current ? [{ value: current.id, label: current.title }] : []), ...events.map((e) => ({ value: e.id, label: `${e.title}, ${dayLabel(e.startsAt, true).toLowerCase()}` }))]} />
}
export function ListForm({ groupId, eventId, onDone }: { groupId: string; /** Créée depuis une soirée : le lien est déjà choisi. */ eventId?: string; /** `note` : ouvrir ensuite la liste pour y coller une note. */ onDone: (l: List, note: boolean) => void }) {
  const [title, setTitle] = useState(''); const [kind, setKind] = useState<ListKind>('courses'); const [template, setTemplate] = useState(''); const [event, setEvent] = useState(eventId ?? '')
  const save = useSend((_note: boolean) => api<List>('POST', `/groupes/${groupId}/listes`, { title: title.trim(), kind, eventId: event || null, ...(template ? { template } : {}) }), { done: 'Liste créée', refreshes: [`/groupes/${groupId}/listes`, `/groupes/${groupId}/evenements`, '/moi/listes'], onSuccess: onDone })
  const pick = (t: (typeof TEMPLATES)[number]) => { if (!title.trim() || TEMPLATES.some((x) => x.title === title)) setTitle(t.title); setTemplate(t.value); setKind(t.kind) }
  return (
    <form className="plan-form" onSubmit={submit(() => save.mutate(false))}>
      <Field label="Nom de la liste" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Courses de samedi" maxLength={120} required autoComplete="off" enterKeyHint="done" />
      {!eventId && <EventChoice groupId={groupId} value={event} onChange={setEvent} />}
      <More label="Modèle et type de liste">
        <div className="champ"><span>Partir de</span><div className="glisse plan-bords" role="group" aria-label="Modèle de liste">{TEMPLATES.map((t) => <button type="button" key={t.value} className="pastille" aria-pressed={template === t.value} onClick={() => pick(t)}>{t.label}</button>)}</div></div>
        <Segmented label="Type de liste" value={kind} onChange={setKind} options={KINDS} />
      </More>
      <Button type="submit" wide busy={save.isPending} disabled={!title.trim()}>Créer la liste</Button>
      <Button wide look="creux" disabled={!title.trim() || save.isPending} onClick={() => save.mutate(true)}>Créer et coller une note</Button>
    </form>
  )
}

/** Créneau de mon agenda personnel. */
export function SlotForm({ slot, day, onDone }: { slot?: PersonalEvent; day?: string; onDone: () => void }) {
  const [w, setW] = useState<When>(() => (slot ? whenOf(slot) : { day: day ?? dayOf(new Date()), start: '18:00', end: '20:00', endDay: '', allDay: false }))
  const [title, setTitle] = useState(slot?.title ?? ''); const [place, setPlace] = useState(slot?.locationName ?? ''); const [description, setDescription] = useState(slot?.description ?? '')
  const when = (p: Partial<When>) => setW({ ...w, ...p }); const span = spanOf(w)
  const save = useSend((b: PersonalEventInput) => (slot ? api('PATCH', `/moi/agenda/${slot.id}`, b) : api('POST', '/moi/agenda', b)), { done: slot ? 'Créneau modifié' : 'Créneau ajouté', onSuccess: onDone })
  return (
    <form className="plan-form" onSubmit={submit(() => span && save.mutate({ title: title.trim(), ...span, locationName: orNull(place), description: orNull(description) }))}>
      <Field label="Quoi" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Dentiste" maxLength={120} required autoComplete="off" enterKeyHint="next" />
      <Field label="Jour" type="date" value={w.day} onChange={(e) => when({ day: e.target.value })} required />
      {!w.allDay && <div className="plan-deux"><Field label="De" type="time" value={w.start} onChange={(e) => when({ start: e.target.value })} required /><Field label="À" type="time" value={w.end} onChange={(e) => when({ end: e.target.value })} /></div>}
      <Switch label="Toute la journée" checked={w.allDay} onChange={(allDay) => when({ allDay })} />
      <ConflictNote span={span} exclude={slot?.id} />
      <More initial={!!(slot?.locationName || slot?.description || w.endDay)}>
        <Field label="Dernier jour" type="date" min={w.day} value={w.endDay} onChange={(e) => when({ endDay: e.target.value })} hint="Si ça dure plusieurs jours." />
        <Field label="Où" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} autoComplete="off" />
        <Area label="Notes" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
      </More>
      <Button type="submit" wide busy={save.isPending} disabled={!title.trim() || !span}>{slot ? 'Enregistrer' : 'Ajouter le créneau'}</Button>
    </form>
  )
}
