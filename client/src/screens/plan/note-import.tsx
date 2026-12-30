import { CaretDown } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import type { ListItem } from '../../../../shared/api.ts'
import { parseNote, sameKey } from '../../lib/note.ts'
import { Area, Button, Field, Sheet } from '../../ui/kit.tsx'
import { CheckButton } from './list-items.tsx'

export interface NoteItem { label: string; quantity: string | null }
interface Line extends NoteItem { key: number; raw: string; on: boolean; why: string }
const ROOM = 500 // même limite que le serveur

/** Reconnaît les articles, et décoche ce qui ferait doublon ou n'en est sans doute pas un. */
function linesOf(text: string, items: ListItem[]): Line[] {
  const there = new Set(items.filter((i) => !i.done).map((i) => sameKey(i.label))), seen = new Set<string>()
  return parseNote(text).map((l, key) => {
    const k = sameKey(l.label)
    const why = l.heading ? 'Semble être un titre' : there.has(k) ? 'Déjà dans la liste' : seen.has(k) ? 'En double dans la note' : l.checked ? 'Déjà coché dans la note' : ''
    if (!l.heading && !l.checked) seen.add(k)
    return { key, raw: l.raw, label: l.label, quantity: l.quantity, on: !why, why }
  })
}
function Import({ first, items, onAdd, onClose }: { first: string; items: ListItem[]; onAdd: (list: NoteItem[]) => void; onClose: () => void }) {
  const [text, setText] = useState(first); const [lines, setLines] = useState<Line[] | null>(() => (first ? linesOf(first, items) : null)); const [open, setOpen] = useState<number | null>(null)
  const found = useMemo(() => parseNote(text).length, [text])
  const edit = (key: number, p: Partial<Line>) => setLines((l) => l!.map((x) => (x.key === key ? { ...x, ...p } : x)))
  if (!lines) return (
    <form className="plan-form" onSubmit={(e) => { e.preventDefault(); if (found) setLines(linesOf(text, items)) }}>
      <Area label="Ta note, un article par ligne" value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={'Pain\n2 kg de pommes\nLait x3'} hint="Puces, cases et quantités sont reconnues. Tu vérifies avant d’ajouter." />
      <Button type="submit" wide disabled={!found}>{found > 1 ? `Vérifier les ${found} lignes` : 'Vérifier'}</Button>
    </form>
  )
  const chosen = lines.filter((l) => l.on && l.label.trim()), room = ROOM - items.length
  const add = () => { onAdd(chosen.map((l) => ({ label: l.label.trim(), quantity: l.quantity?.trim() || null }))); onClose() }
  return (
    <div className="plan-form">
      <div className="bloc"><ul>{lines.map((l) => <li key={l.key} className="plan-note-ligne">
        <div>
          <CheckButton checked={l.on} label={`Ajouter ${l.label}`} onClick={() => edit(l.key, { on: !l.on })} />
          <button type="button" className="plan-nom" aria-expanded={open === l.key} onClick={() => setOpen(open === l.key ? null : l.key)}><strong>{l.label}</strong>{(l.quantity || l.why) && <span>{[l.quantity, l.why].filter(Boolean).join(', ')}</span>}</button>
          <CaretDown size={18} weight="bold" className="doux" aria-hidden="true" />
        </div>
        {open === l.key && <div className="plan-note-edit">
          <Field label="Article" value={l.label} onChange={(e) => edit(l.key, { label: e.target.value })} maxLength={200} autoComplete="off" />
          <Field label="Quantité" value={l.quantity ?? ''} onChange={(e) => edit(l.key, { quantity: e.target.value || null })} maxLength={60} autoComplete="off" />
          {(l.label !== l.raw || l.quantity) && <Button look="creux" onClick={() => edit(l.key, { label: l.raw.slice(0, 200), quantity: null })}>Remettre « {l.raw.length > 30 ? `${l.raw.slice(0, 29)}…` : l.raw} »</Button>}
        </div>}
      </li>)}</ul></div>
      {!lines.length && <p className="doux">Aucun article reconnu dans cette note.</p>}
      {chosen.length > room && <p className="alerte" role="alert">Il reste {Math.max(0, room)} places dans cette liste. Décoche des articles.</p>}
      <div className="plan-note-pied">
        <Button wide disabled={!chosen.length || chosen.length > room} onClick={add}>{chosen.length > 1 ? `Ajouter ${chosen.length} articles` : chosen.length ? 'Ajouter 1 article' : 'Rien à ajouter'}</Button>
        <Button wide look="creux" onClick={() => { setLines(null); setOpen(null) }}>Modifier la note</Button>
      </div>
    </div>
  )
}
/** `note` : null fermé, '' à coller, sinon texte déjà collé, montré tout de suite. */
export const NoteSheet = ({ note, items, onAdd, onClose }: { note: string | null; items: ListItem[]; onAdd: (list: NoteItem[]) => void; onClose: () => void }) =>
  <Sheet open={note !== null} onClose={onClose} title="Coller une note">{note !== null && <Import first={note} items={items} onAdd={onAdd} onClose={onClose} />}</Sheet>
