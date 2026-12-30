import { ArrowDown, ArrowUp, CaretRight, Check, CloudSlash, Plus, Trash } from '@phosphor-icons/react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { KnownItem, List, ListItem, ListSummary } from '../../../../shared/api.ts'
import { api, buzz, useGet, useSend } from '../../lib/api.ts'
import { CATALOG } from '../../lib/articles.ts'
import type { ListOp } from '../../lib/attente-regles.ts'
import { enqueue, newId, useOverlay, useWaiting } from '../../lib/attente.ts'
import { suggest, type Suggestion } from '../../lib/suggestions.ts'
import { Button, Failed, Field, Loading, Sheet } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'
import { NoteSheet } from './note-import.tsx'
import { optimistic, removeLater, useGone, useMyRef, useQuick, useSwipe } from './bits.tsx'

export const Progress = ({ done, total }: { done: number; total: number }) => <span className="plan-avance" style={{ display: 'block', marginTop: 8 }} role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></span>

/** Ligne qu'on balaie vers la gauche pour supprimer. Le même geste existe toujours dans sa feuille. */
export function SwipeRow({ onRemove, className = '', children }: { onRemove: () => void; className?: string; children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null)
  const swipe = useSwipe((way) => { if (way === 1) onRemove() }, {
    min: 110,
    onMove: (dx) => { top.current?.classList.remove('lache'); if (top.current) top.current.style.transform = `translateX(${Math.min(0, dx)}px)` },
    onEnd: () => { top.current?.classList.add('lache'); if (top.current) top.current.style.transform = '' },
  })
  return <li className={`plan-balaie ${className}`}><span className="dessous" aria-hidden="true"><Trash size={20} weight="bold" />Supprimer</span><div ref={top} className="dessus" {...swipe}>{children}</div></li>
}
export const CheckButton = ({ checked, doing, label, onClick, disabled }: { checked: boolean; doing?: boolean; label: string; onClick: () => void; disabled?: boolean }) =>
  <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className={`plan-coche${doing ? ' encours' : ''}`} disabled={disabled} onClick={() => { buzz(); onClick() }}><i>{checked && <Check size={18} weight="bold" />}</i></button>
/** Saisie en rafale : on valide, le champ se vide et garde le clavier. */
export function BurstField({ label, onAdd, onNote, suggest, max = 200 }: { label: string; onAdd: (text: string, quantity?: string | null) => void; /** Propositions pour ce qui est tapé, montrées au-dessus du champ. */ suggest?: (text: string) => Suggestion[]; /** Plusieurs lignes collées d'un coup. */ onNote?: (text: string) => void; max?: number }) {
  const [text, set] = useState(''); const input = useRef<HTMLInputElement>(null)
  const go = (e: FormEvent) => { e.preventDefault(); if (!text.trim()) return; onAdd(text.trim()); set(''); input.current?.focus() }
  const ideas = suggest && text.trim() ? suggest(text) : []
  const take = (s: Suggestion) => { buzz(); onAdd(s.label, s.quantity); set(''); input.current?.focus() }
  const form = <form className="plan-rafale" onSubmit={go}><input ref={input} className="saisie" aria-label={label} placeholder={label} value={text} maxLength={max} onChange={(e) => set(e.target.value)} onPaste={(e) => { const note = e.clipboardData.getData('text'); if (onNote && note.trim().split(/[\r\n]+/).length > 1) { e.preventDefault(); onNote(note) } }} enterKeyHint="send" autoComplete="off" /><button type="submit" className="rond" aria-label="Ajouter" disabled={!text.trim()} onPointerDown={(e) => e.preventDefault()}><Plus size={24} weight="bold" /></button></form>
  if (!suggest) return form
  return <div className="plan-saisie">
    {ideas.length > 0 && <div className="glisse plan-idees" role="group" aria-label="Propositions">{ideas.map((s) => <button type="button" key={s.label} className="pastille" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => take(s)}><span className="sr">Ajouter </span>{s.label}{s.quantity && <span className="doux">{s.quantity}</span>}</button>)}</div>}
    {form}
  </div>
}

export function useList(groupId: string, listId: string) {
  const path = `/groupes/${groupId}/listes/${listId}`; const me = useMyRef(groupId); const show = useOverlay()
  const read = useGet<List>(path); const known = useGet<List[]>('/moi/listes')
  // Jamais ouverte sur ce téléphone et pas de réseau : l'accueil en a gardé une copie.
  const base = read.data ?? (read.isError && read.error.status === 0 ? known.data?.find((l) => l.id === listId) : undefined)
  const data = base && show(base)
  const send = (item: { id: string; label: string }, op: Pick<ListOp, 'kind' | 'value' | 'quantity'>) => enqueue({ group: groupId, list: listId, item: item.id, label: item.label, me, ...op })
  const move = useQuick(); const habits = useGet<KnownItem[]>(`/groupes/${groupId}/articles-connus`)
  return {
    q: { data, error: read.error, isPending: read.isPending, isError: read.isError && !data, refetch: read.refetch }, me, path, listId,
    add: (label: string, quantity?: string | null) => send({ id: newId(), label }, { kind: 'add', quantity }),
    suggest: (text: string) => (!data || data.kind === 'taches' ? [] : suggest(text, habits.data ?? [], CATALOG[data.kind], data.items.filter((i) => !i.done).map((i) => i.label))),
    addAll: (items: { label: string; quantity: string | null }[]) => enqueue(...items.map((i) => ({ group: groupId, list: listId, item: newId(), me, kind: 'add' as const, ...i }))),
    take: (i: ListItem, value: boolean) => send(i, { kind: 'take', value }),
    done: (i: ListItem, value: boolean) => send(i, { kind: 'done', value }),
    move: (i: ListItem, afterItemId: string | null) => move(() => optimistic<List>(path, (l) => { const rest = l.items.filter((x) => x.id !== i.id); rest.splice(afterItemId ? rest.findIndex((x) => x.id === afterItemId) + 1 : 0, 0, i); return { ...l, items: rest } }, () => api('PATCH', `${path}/articles/${i.id}`, { afterItemId }))),
    remove: (i: ListItem) => removeLater(i.id, `${path}/articles/${i.id}`, `« ${i.label} » retiré`, [], () => send(i, { kind: 'remove' })),
  }
}
/** Dit ce qui se passe quand le réseau manque, et rien le reste du temps. */
export function OfflineNote({ listId }: { listId: string }) {
  const { count, offline } = useWaiting(listId)
  return <div role="status">{offline && <p className="plan-note"><CloudSlash size={22} weight="fill" /><span>{count ? `Pas de réseau. ${count > 1 ? `${count} changements partiront` : 'Ton changement partira'} dès son retour.` : 'Pas de réseau. Continue, tout partira à son retour.'}</span></p>}</div>
}
type ListActions = ReturnType<typeof useList>

function ItemSheet({ item, todo, list, onClose }: { item: ListItem; todo: ListItem[]; list: ListActions; onClose: () => void }) {
  const [label, setLabel] = useState(item.label); const [quantity, setQuantity] = useState(item.quantity ?? ''); const at = todo.findIndex((i) => i.id === item.id)
  const save = useSend(() => api('PATCH', `${list.path}/articles/${item.id}`, { label: label.trim(), quantity: quantity.trim() || null }), { done: 'Article modifié', refreshes: [list.path], onSuccess: onClose })
  return (
    <Sheet open onClose={onClose} title={item.label}>
      <form className="plan-form" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Article" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} required autoComplete="off" />
        <Field label="Quantité" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="2 paquets" maxLength={60} autoComplete="off" />
        {at >= 0 && todo.length > 1 && <div className="plan-deux"><Button look="creux" disabled={at === 0} onClick={() => list.move(item, todo[at - 2]?.id ?? null)}><ArrowUp size={20} weight="bold" />Monter</Button><Button look="creux" disabled={at === todo.length - 1} onClick={() => list.move(item, todo[at + 1]!.id)}><ArrowDown size={20} weight="bold" />Descendre</Button></div>}
        <Button type="submit" wide busy={save.isPending} disabled={!label.trim()}>Enregistrer</Button>
        <Button wide look="danger" onClick={() => { onClose(); list.remove(item) }}>Supprimer l'article</Button>
      </form>
    </Sheet>
  )
}

/** Les articles d'une liste chargée. `foot` se place dans le bloc, sous les articles. */
export function Items({ list, data, foot }: { list: ListActions; data: List; foot?: ReactNode }) {
  const gone = useGone(); const [openId, setOpen] = useState<string | null>(null); const quick = data.kind === 'taches' ? "Je m'en charge" : 'Je prends'
  const items = data.items.filter((i) => !gone.has(i.id)); const todo = items.filter((i) => !i.done); const opened = items.find((i) => i.id === openId)
  const row = (i: ListItem) => {
    const mine = i.takenBy?.id === list.me.id; const other = i.takenBy && !mine && !i.takenBy.former ? i.takenBy : null
    const detail = [i.quantity, i.takenBy?.former && !i.done && `Laissé par ${i.takenBy.displayName}`].filter(Boolean).join(', ')
    return (
      <SwipeRow key={i.id} className={i.done ? 'plan-fait' : ''} onRemove={() => list.remove(i)}>
        <CheckButton checked={i.done} label={i.label} onClick={() => list.done(i, !i.done)} />
        <button type="button" className="plan-nom" onClick={() => setOpen(i.id)}><strong>{i.label}</strong>{detail && <span>{detail}</span>}</button>
        {other ? <span className="plan-pris"><Avatar person={other} size={30} /><span className="coupe"><span className="sr">Pris par </span>{other.displayName}</span></span>
          : (!i.done || mine) && <button type="button" className="plan-prends" aria-pressed={mine} onClick={() => { buzz(); list.take(i, !mine) }}>{mine ? <><Check size={16} weight="bold" />Pour moi</> : quick}</button>}
      </SwipeRow>
    )
  }
  return (
    <>
      {(items.length > 0 || foot) && <div className="bloc"><ul>{todo.map(row)}{items.filter((i) => i.done).map(row)}</ul>{foot && <div className={items.length ? 'plan-bloc-pied' : ''} style={items.length ? undefined : { padding: 10 }}>{foot}</div>}</div>}
      {opened && <ItemSheet key={opened.id} item={opened} todo={todo} list={list} onClose={() => setOpen(null)} />}
    </>
  )
}

/** Une liste entière posée dans la page d'une soirée. */
export function ListCard({ groupId, summary }: { groupId: string; summary: ListSummary }) {
  const list = useList(groupId, summary.id); const [note, setNote] = useState<string | null>(null); const l = list.q.data ?? summary
  return (
    <section className="pile">
      <Link className="ligne" to={`/g/${groupId}/listes/${summary.id}`} style={{ minHeight: 44 }}><h2 className="pousse">{l.title}</h2><span className="doux num">{l.total ? `${l.done} sur ${l.total}` : 'Vide'}</span><CaretRight size={18} weight="bold" className="doux" /></Link>
      {list.q.isPending ? <Loading rows={1} height={120} /> : !list.q.data ? <Failed error={list.q.error!} retry={() => void list.q.refetch()} /> : <><OfflineNote listId={summary.id} /><Items list={list} data={list.q.data} foot={<BurstField label="Ajouter un article" onAdd={list.add} onNote={setNote} suggest={list.suggest} />} /><NoteSheet note={note} items={list.q.data.items} onAdd={list.addAll} onClose={() => setNote(null)} /></>}
    </section>
  )
}
