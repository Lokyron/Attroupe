import { ArrowBendUpLeft, ArrowClockwise, Copy, DotsThree, File as FileIcon, Image as ImageIcon, Paperclip, PaperPlaneRight, PencilSimple, Trash, X } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent } from 'react'
import type { Message, MessagePage } from '../../../../shared/api.ts'
import { api, ApiFailure, buzz, keyOf, queryClient, useMyself } from '../../lib/api.ts'
import { dayLabel, dayOf, time } from '../../lib/format.ts'
import { Button, Confirm, Empty, Failed, Loading, Sheet } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'
import { toast } from '../../ui/toast.tsx'
import './share.css'

interface Pending { tmp: string; body: string; files: File[]; replyTo: Message | null; failed: boolean }
/** Les envois en cours ou ratés survivent à la navigation. */
const outbox = new Map<string, Pending[]>()
const NONE: Pending[] = []
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l) }
const setPending = (base: string, f: (p: Pending[]) => Pending[]) => { outbox.set(base, f(outbox.get(base) ?? NONE)); listeners.forEach((l) => l()) }
const drafts = new Map<string, string>()
const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🎉']
const MAX_FILES = 5
const MAX_SIZE = 15 * 1024 * 1024

const order = (a: Message, b: Message) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
function merge(old: Message[], add: Message[]): Message[] {
  const m = new Map(old.map((x) => [x.id, x]))
  for (const x of add) m.set(x.id, x)
  return [...m.values()].sort(order)
}
export const refreshBadges = () => {
  void queryClient.invalidateQueries({ queryKey: ['moi'], exact: true })
  void queryClient.invalidateQueries({ queryKey: ['moi', 'conversations'], exact: true })
}
const fail = (e: unknown) => toast(e instanceof ApiFailure ? e.message : 'Ça n’a pas marché. Réessaie.', { bad: true })

export function Thread({ base, groupId }: { base: string; groupId: string | null }) {
  const me = useMyself()
  const admin = me.groups.find((g) => g.id === groupId)?.myRole === 'admin'
  const q = useQuery<MessagePage, ApiFailure>({ queryKey: keyOf(base), queryFn: () => api<MessagePage>('GET', base), gcTime: 0, refetchInterval: groupId ? 20_000 : 8_000, refetchOnWindowFocus: 'always' })
  const [messages, setMessages] = useState<Message[]>([])
  const [before, setBefore] = useState<string | null>(null)
  const [readAt, setReadAt] = useState<string | null | undefined>(undefined)
  const [loadingOld, setLoadingOld] = useState(false)
  const pending = useSyncExternalStore(subscribe, () => outbox.get(base) ?? NONE)
  const [menu, setMenu] = useState<Message | null>(null)
  const [erase, setErase] = useState<Message | null>(null)
  const [reply, setReply] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const list = useRef<HTMLDivElement>(null); const content = useRef<HTMLDivElement>(null)
  const stick = useRef(true); const keep = useRef<number | null>(null); const placed = useRef(false); const known = useRef(new Set<string>())

  useEffect(() => {
    const page = q.data
    if (!page) return
    const fresh = page.messages.some((m) => !known.current.has(m.id) && !m.mine)
    const overlap = page.messages.some((m) => known.current.has(m.id))
    const reset = known.current.size === 0 || (!overlap && page.messages.length > 0)
    if (reset) { known.current = new Set(); setBefore(page.nextBefore) }
    for (const m of page.messages) known.current.add(m.id)
    setMessages((old) => merge(reset ? [] : old, page.messages))
    setReadAt((r) => (r === undefined ? page.lastReadAt : r))
    if (fresh || !placed.current) refreshBadges()
  }, [q.data])

  const bottom = () => { const el = list.current; if (el) el.scrollTop = el.scrollHeight }
  const firstNew = readAt ? messages.find((m) => !m.mine && m.createdAt > readAt)?.id : undefined

  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null }
    else if (!placed.current && messages.length) {
      placed.current = true
      const mark = el.querySelector<HTMLElement>('.sh-nouveaux')
      if (mark) { el.scrollTop += mark.getBoundingClientRect().top - el.getBoundingClientRect().top - 8; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }
      else bottom()
    } else if (stick.current) bottom()
  }, [messages, pending])
  /* Images qui arrivent, clavier qui s'ouvre, saisie qui grandit : on reste collé en bas. */
  useEffect(() => {
    const el = list.current
    if (!el || !content.current) return
    const o = new ResizeObserver(() => { if (stick.current && placed.current) bottom() })
    o.observe(el); o.observe(content.current)
    return () => o.disconnect()
  }, [q.isPending])

  async function older() {
    if (!before || loadingOld) return
    setLoadingOld(true)
    try {
      const page = await api<MessagePage>('GET', `${base}?avant=${encodeURIComponent(before)}`)
      const el = list.current
      if (el) keep.current = el.scrollHeight - el.scrollTop
      stick.current = false
      for (const m of page.messages) known.current.add(m.id)
      setMessages((old) => merge(old, page.messages)); setBefore(page.nextBefore)
    } catch (e) { fail(e) } finally { setLoadingOld(false) }
  }
  function onScroll() {
    const el = list.current!
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    if (el.scrollTop < 160 && placed.current) void older()
  }

  async function deliver(p: Pending) {
    setPending(base, (all) => all.map((x) => (x.tmp === p.tmp ? { ...x, failed: false } : x)))
    let body: unknown = { body: p.body, ...(p.replyTo ? { replyTo: p.replyTo.id } : {}) }
    if (p.files.length) {
      const f = new FormData()
      f.set('body', p.body)
      if (p.replyTo) f.set('replyTo', p.replyTo.id)
      for (const file of p.files) f.append('files', file)
      body = f
    }
    try {
      const m = await api<Message>('POST', base, body)
      known.current.add(m.id)
      setPending(base, (all) => all.filter((x) => x.tmp !== p.tmp))
      setMessages((old) => merge(old, [m]))
      refreshBadges()
    } catch (e) {
      setPending(base, (all) => all.map((x) => (x.tmp === p.tmp ? { ...x, failed: true } : x)))
      fail(e)
    }
  }
  function send(body: string, files: File[]) {
    if (editing) {
      const id = editing.id; setEditing(null)
      api<Message>('PATCH', `${base}/${id}`, { body }).then((m) => setMessages((old) => merge(old, [m])), fail)
      return
    }
    const p: Pending = { tmp: `t${Date.now()}${Math.random()}`, body, files, replyTo: reply, failed: false }
    setReply(null); stick.current = true
    setPending(base, (all) => [...all, p])
    void deliver(p)
  }
  function react(m: Message, emoji: string) {
    buzz(); setMenu(null)
    const had = m.reactions.find((r) => r.emoji === emoji)
    const reactions = had?.mine
      ? m.reactions.map((r) => (r.emoji === emoji ? { ...r, mine: false, count: r.count - 1 } : r)).filter((r) => r.count > 0)
      : had ? m.reactions.map((r) => (r.emoji === emoji ? { ...r, mine: true, count: r.count + 1 } : r))
        : [...m.reactions, { emoji, mine: true, count: 1 }]
    setMessages((old) => merge(old, [{ ...m, reactions }]))
    api<Message>('PUT', `${base}/${m.id}/reaction`, { emoji }).then(
      (x) => setMessages((old) => merge(old, [x])),
      (e) => { setMessages((old) => merge(old, [m])); fail(e) },
    )
  }
  const startReply = (m: Message) => { setEditing(null); setReply(m) }
  const jump = (id: string) => {
    const el = list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    else toast('Ce message est plus haut. Remonte pour le charger.')
  }

  return (
    <div className="sh-fil">
      <div className="sh-msgs" ref={list} onScroll={onScroll}>
        <div ref={content} className="sh-msgs-in">
          {q.isError && !messages.length ? <Failed error={q.error} retry={() => void q.refetch()} />
            : q.isPending && !messages.length ? <Loading rows={4} height={52} />
              : !messages.length && !pending.length ? <Empty title="Rien pour l’instant" text="Écris le premier message, la bande répondra." />
                : null}
          {before && <button type="button" className="sh-plus-anciens" onClick={() => void older()} disabled={loadingOld}>{loadingOld ? 'Chargement' : 'Messages précédents'}</button>}
          {messages.map((m, i) => {
            const prev = messages[i - 1]; const next = messages[i + 1]
            const near = (a: Message, b: Message) => a.author.id === b.author.id && dayOf(a.createdAt) === dayOf(b.createdAt) && Math.abs(Date.parse(b.createdAt) - Date.parse(a.createdAt)) < 5 * 60_000
            const day = !prev || dayOf(prev.createdAt) !== dayOf(m.createdAt)
            const first = !prev || !near(prev, m) || m.id === firstNew
            const last = !next || !near(m, next) || next.id === firstNew
            return (
              <div key={m.id}>
                {day && <p className="sh-jour">{dayLabel(m.createdAt)}</p>}
                {m.id === firstNew && <p className="sh-nouveaux">Nouveaux messages</p>}
                <Bubble m={m} first={first} last={last} group={!!groupId} onMenu={() => setMenu(m)} onReply={() => startReply(m)} onReact={(e) => react(m, e)} onJump={jump} />
              </div>
            )
          })}
          {pending.map((p) => (
            <div key={p.tmp} className="sh-rang-msg sh-moi sh-debut">
              <div className="sh-col">
                <div className={`sh-bulle${p.failed ? ' sh-ratee' : ' sh-envoi'}`}>
                  {p.replyTo && <span className="sh-citation"><strong>{p.replyTo.author.displayName}</strong>{p.replyTo.body || 'Pièce jointe'}</span>}
                  {p.files.map((f, i) => <span key={i} className="sh-doc"><FileIcon size={20} weight="bold" />{f.name}</span>)}
                  {p.body && <p>{p.body}</p>}
                </div>
                {p.failed ? (
                  <div className="sh-echec">
                    <span className="alerte">Pas envoyé</span>
                    <button type="button" onClick={() => void deliver(p)}><ArrowClockwise size={18} weight="bold" />Réessayer</button>
                    <button type="button" onClick={() => setPending(base, (all) => all.filter((x) => x.tmp !== p.tmp))}>Abandonner</button>
                  </div>
                ) : <span className="sh-heure">Envoi</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      <Composer base={base} reply={reply} editing={editing} cancel={() => { setReply(null); setEditing(null) }} send={send} />

      <Sheet open={!!menu} onClose={() => setMenu(null)} title="Ce message">
        {menu && (
          <div className="pile">
            <div className="sh-rapides">
              {QUICK.map((e) => <button type="button" key={e} aria-label={`Réagir ${e}`} aria-pressed={menu.reactions.some((r) => r.emoji === e && r.mine)} onClick={() => react(menu, e)}>{e}</button>)}
            </div>
            <AnyEmoji onPick={(e) => react(menu, e)} />
            <div className="bloc sh-creux">
              <button type="button" className="rang" onClick={() => { startReply(menu); setMenu(null) }}><ArrowBendUpLeft size={22} weight="bold" />Répondre</button>
              {menu.body && <button type="button" className="rang" onClick={() => { navigator.clipboard.writeText(menu.body).then(() => toast('Message copié'), () => toast('Impossible de copier ici.', { bad: true })); setMenu(null) }}><Copy size={22} weight="bold" />Copier</button>}
              {menu.mine && <button type="button" className="rang" onClick={() => { setReply(null); setEditing(menu); setMenu(null) }}><PencilSimple size={22} weight="bold" />Modifier</button>}
              {(menu.mine || admin) && <button type="button" className="rang alerte" onClick={() => { setErase(menu); setMenu(null) }}><Trash size={22} weight="bold" />Supprimer</button>}
            </div>
          </div>
        )}
      </Sheet>
      <Confirm open={!!erase} onClose={() => setErase(null)} title="Supprimer ce message ?" text="Il disparaît pour tout le monde." action="Supprimer"
        onConfirm={() => {
          const m = erase!; setErase(null)
          api<Message>('DELETE', `${base}/${m.id}`).then((x) => { setMessages((old) => merge(old, [x])); toast('Message supprimé'); refreshBadges() }, fail)
        }} />
    </div>
  )
}

const linkify = (text: string) => text.split(/(https?:\/\/[^\s<]+)/g).map((s, i) => (i % 2 ? <a key={i} href={s} target="_blank" rel="noreferrer noopener">{s}</a> : s))

function Bubble({ m, first, last, group, onMenu, onReply, onReact, onJump }: {
  m: Message; first: boolean; last: boolean; group: boolean; onMenu: () => void; onReply: () => void; onReact: (e: string) => void; onJump: (id: string) => void
}) {
  const row = useRef<HTMLDivElement>(null)
  const g = useRef<{ x: number; y: number; dx: number; axis: '' | 'x' | 'y'; timer: ReturnType<typeof setTimeout> } | null>(null)
  const eaten = useRef(false)
  const slide = (dx: number) => { const el = row.current; if (el) { el.style.transform = dx ? `translateX(${dx}px)` : ''; el.style.transition = dx ? 'none' : 'transform .2s var(--elan)' } }
  const end = (commit: boolean) => {
    const s = g.current; g.current = null
    if (!s) return
    clearTimeout(s.timer); slide(0)
    if (commit && s.axis === 'x' && s.dx >= 56) onReply()
  }
  useEffect(() => () => clearTimeout(g.current?.timer), [])
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (m.deleted || e.button !== 0 || e.pointerType === 'mouse') return // à la souris : clic droit ou bouton au survol
    eaten.current = false
    g.current = { x: e.clientX, y: e.clientY, dx: 0, axis: '', timer: setTimeout(() => { eaten.current = true; g.current = null; buzz(); onMenu() }, 450) }
  }
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const s = g.current
    if (!s) return
    const dx = e.clientX - s.x; const dy = e.clientY - s.y
    if (!s.axis && Math.hypot(dx, dy) > 9) { clearTimeout(s.timer); s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; if (s.axis === 'x') e.currentTarget.setPointerCapture(e.pointerId) }
    if (s.axis !== 'x') return
    const next = Math.max(0, Math.min(84, dx))
    if (next >= 56 && s.dx < 56) buzz()
    s.dx = next; eaten.current = true; slide(next)
  }
  return (
    <div className={`sh-rang-msg${m.mine ? ' sh-moi' : ''}${first ? ' sh-debut' : ''}`} data-id={m.id}>
      {!m.mine && group && <span className="sh-tete">{last && <Avatar person={m.author} size={30} />}</span>}
      <div className="sh-col" ref={row}>
        {first && !m.mine && group && <span className="sh-auteur">{m.author.displayName}{m.author.former && ' (parti du groupe)'}</span>}
        <div className={`sh-bulle${m.deleted ? ' sh-effacee' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}
          onClickCapture={(e) => { if (eaten.current) { e.preventDefault(); e.stopPropagation(); eaten.current = false } }}
          onContextMenu={(e) => { if (!m.deleted) { e.preventDefault(); if (!eaten.current) { end(false); onMenu() } } }}>
          {m.deleted ? <p>Message supprimé</p> : (
            <>
              {m.replyTo && <button type="button" className="sh-citation" onClick={() => onJump(m.replyTo!.id)}><strong>{m.replyTo.authorName}</strong>{m.replyTo.excerpt || 'Message sans texte'}</button>}
              {m.attachments.map((a) => a.isImage
                ? <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="sh-image"><img src={a.url} alt={a.name} draggable={false} /></a>
                : <a key={a.id} href={a.url} download={a.name} className="sh-doc"><FileIcon size={20} weight="bold" /><span className="coupe">{a.name}</span></a>)}
              {m.body && <p>{linkify(m.body)}</p>}
            </>
          )}
        </div>
        {!m.deleted && <button type="button" className="sh-actions" onClick={onMenu}><DotsThree size={20} weight="bold" /><span className="sr">Actions sur le message de {m.author.displayName}</span></button>}
        {m.reactions.length > 0 && (
          <div className="sh-reactions">
            {m.reactions.map((r) => <button type="button" key={r.emoji} aria-pressed={r.mine} aria-label={`${r.emoji} ${r.count}${r.mine ? ', dont toi' : ''}`} onClick={() => onReact(r.emoji)}><span>{r.emoji} {r.count}</span></button>)}
          </div>
        )}
        {last && <span className="sh-heure">{time(m.createdAt)}{m.editedAt && !m.deleted ? ', modifié' : ''}</span>}
      </div>
    </div>
  )
}

function AnyEmoji({ onPick }: { onPick: (e: string) => void }) {
  return (
    <input className="saisie" aria-label="Un autre emoji" placeholder="Un autre emoji" autoComplete="off" enterKeyHint="done"
      onChange={(e) => {
        const first = [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(e.target.value.trim())][0]?.segment
        if (first && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(first)) onPick(first)
      }} />
  )
}

function Composer({ base, reply, editing, cancel, send }: { base: string; reply: Message | null; editing: Message | null; cancel: () => void; send: (body: string, files: File[]) => void }) {
  const [text, setText] = useState(() => drafts.get(base) ?? '')
  const [files, setFiles] = useState<{ file: File; url: string | null }[]>([])
  const [attach, setAttach] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null); const images = useRef<HTMLInputElement>(null); const docs = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])
  useEffect(() => {
    if (editing) setText(editing.body); else setText(drafts.get(base) ?? '')
    if (editing) area.current?.focus()
  }, [editing, base])
  useEffect(() => { if (reply) area.current?.focus() }, [reply])
  useLayoutEffect(() => { const a = area.current; if (a) { a.style.height = 'auto'; a.style.height = `${Math.min(a.scrollHeight, 132)}px` } }, [text])

  const pick = (input: HTMLInputElement) => {
    const chosen = [...(input.files ?? [])]; input.value = ''
    const ok = chosen.filter((f) => f.size <= MAX_SIZE)
    if (ok.length < chosen.length) toast('15 Mo maximum par fichier.', { bad: true })
    if (files.length + ok.length > MAX_FILES) toast('5 pièces jointes maximum par message.', { bad: true })
    setFiles([...files, ...ok.map((file) => { const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : null; if (url) urls.current.add(url); return { file, url } })].slice(0, MAX_FILES))
  }
  const ready = !!text.trim() || (editing ? editing.attachments.length > 0 : files.length > 0)
  const submit = () => {
    if (!ready) return
    send(text.trim(), editing ? [] : files.map((f) => f.file))
    if (!editing) { setText(''); setFiles([]); drafts.delete(base) }
    area.current?.focus()
  }
  return (
    <form className="sh-saisie" onSubmit={(e) => { e.preventDefault(); submit() }}>
      {(reply || editing) && (
        <div className="sh-contexte">
          <span className="pousse"><strong>{editing ? 'Tu modifies ton message' : `Réponse à ${reply!.author.displayName}`}</strong><span className="coupe doux">{(editing ?? reply)!.body || 'Pièce jointe'}</span></span>
          <button type="button" className="rond" aria-label="Annuler" onClick={cancel}><X size={20} weight="bold" /></button>
        </div>
      )}
      {!editing && files.length > 0 && (
        <ul className="sh-apercus">
          {files.map((f, i) => (
            <li key={i}>
              {f.url ? <img src={f.url} alt={f.file.name} /> : <span><FileIcon size={22} weight="bold" /><span className="coupe">{f.file.name}</span></span>}
              <button type="button" aria-label={`Retirer ${f.file.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={16} weight="bold" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="sh-barre">
        {!editing && <button type="button" className="rond" aria-label="Joindre un fichier" onClick={() => setAttach(true)}><Paperclip size={24} weight="bold" /></button>}
        <textarea ref={area} rows={1} value={text} aria-label="Message" placeholder="Ton message" enterKeyHint="enter"
          onChange={(e) => { setText(e.target.value); if (!editing) drafts.set(base, e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); submit() } }} />
        <button type="submit" className="sh-envoyer" aria-label={editing ? 'Enregistrer' : 'Envoyer'} disabled={!ready} onPointerDown={(e) => e.preventDefault()}><PaperPlaneRight size={22} weight="fill" /></button>
      </div>
      <input ref={images} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target)} />
      <input ref={docs} type="file" multiple hidden onChange={(e) => pick(e.target)} />
      <Sheet open={attach} onClose={() => setAttach(false)} title="Joindre">
        <div className="pile">
          <Button wide onClick={() => { images.current?.click(); setAttach(false) }}><ImageIcon size={22} weight="bold" />Choisir une image</Button>
          <Button wide look="creux" onClick={() => { docs.current?.click(); setAttach(false) }}><FileIcon size={22} weight="bold" />Choisir un document</Button>
        </div>
      </Sheet>
    </form>
  )
}
