import { CaretLeft, CaretRight, DownloadSimple, ShareNetwork, Trash, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Photo } from '../../../../shared/api.ts'
import { api, buzz, useSend } from '../../lib/api.ts'
import { dayLabel, time } from '../../lib/format.ts'
import { Confirm } from '../../ui/kit.tsx'
import { toast } from '../../ui/toast.tsx'

type Point = { x: number; y: number }
const fileName = (p: Photo, mime?: string) => `attroupe-${p.id}.${(mime?.split('/')[1] ?? (p.kind === 'video' ? 'mp4' : 'webp')).replace('quicktime', 'mov').replace('jpeg', 'jpg')}`

async function share(p: Photo) {
  try {
    const blob = await (await fetch(p.url)).blob()
    const file = new File([blob], fileName(p, blob.type), { type: blob.type })
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] })
    else if (navigator.share) await navigator.share({ url: new URL(p.url, location.href).href })
    else { await navigator.clipboard.writeText(new URL(p.url, location.href).href); toast('Lien copié') }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') toast('Le partage n’a pas marché. Télécharge le fichier.', { bad: true })
  }
}

export function Viewer({ groupId, albumId, photos, index, onGo, onClose }: { groupId: string; albumId: string; photos: Photo[]; index: number; onGo: (i: number) => void; onClose: () => void }) {
  const p = photos[index]!
  const root = useRef<HTMLDivElement>(null); const media = useRef<HTMLDivElement>(null)
  const view = useRef({ s: 1, x: 0, y: 0 })
  const points = useRef(new Map<number, Point>())
  const gesture = useRef<{ start: Point; from: { s: number; x: number; y: number }; dist: number; axis: '' | 'x' | 'y' | 'pan' | 'pinch' } | null>(null)
  const tap = useRef(0)
  const [erase, setErase] = useState(false)
  const remove = useSend(() => api('DELETE', `/groupes/${groupId}/albums/${albumId}/photos/${p.id}`), {
    done: 'Fichier supprimé',
    onSuccess: () => { setErase(false); if (photos.length === 1) onClose(); else onGo(index === photos.length - 1 ? index - 1 : index + 1) },
  })

  const apply = (x: number, y: number, s: number, animate = false) => {
    const el = media.current
    if (el) { el.style.transition = animate ? 'transform .22s var(--elan)' : 'none'; el.style.transform = `translate(${x}px, ${y}px) scale(${s})` }
  }
  const zoom = (s: number, x = 0, y = 0) => { view.current = { s, x, y }; apply(x, y, s, true) }
  const fade = (v: number) => root.current?.style.setProperty('--sh-fond', String(v))
  const go = (d: number) => { const i = index + d; if (i >= 0 && i < photos.length) { buzz(6); onGo(i) } }

  useEffect(() => { view.current = { s: 1, x: 0, y: 0 }; apply(0, 0, 1); fade(1); points.current.clear(); gesture.current = null }, [p.id])
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (erase) return
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  const two = () => { const [a, b] = [...points.current.values()]; return Math.hypot(a!.x - b!.x, a!.y - b!.y) }
  const down = (e: RPointerEvent) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (points.current.size === 2) gesture.current = { start: { x: e.clientX, y: e.clientY }, from: { ...view.current }, dist: two(), axis: 'pinch' }
    else if (points.current.size === 1) gesture.current = { start: { x: e.clientX, y: e.clientY }, from: { ...view.current }, dist: 0, axis: '' }
  }
  const move = (e: RPointerEvent) => {
    const g = gesture.current
    if (!points.current.has(e.pointerId) || !g) return
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (g.axis === 'pinch') {
      if (points.current.size < 2) return
      const s = Math.max(1, Math.min(4, g.from.s * (two() / (g.dist || 1))))
      view.current = { s, x: s === 1 ? 0 : g.from.x, y: s === 1 ? 0 : g.from.y }
      apply(view.current.x, view.current.y, s)
      return
    }
    const dx = e.clientX - g.start.x; const dy = e.clientY - g.start.y
    if (!g.axis && Math.hypot(dx, dy) > 8) g.axis = g.from.s > 1 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    if (g.axis === 'pan') {
      const max = (size: number) => (size * (g.from.s - 1)) / 2
      const box = media.current!
      view.current = { s: g.from.s, x: Math.max(-max(box.clientWidth), Math.min(max(box.clientWidth), g.from.x + dx)), y: Math.max(-max(box.clientHeight), Math.min(max(box.clientHeight), g.from.y + dy)) }
      apply(view.current.x, view.current.y, view.current.s)
    } else if (g.axis === 'x') apply(dx, 0, 1)
    else if (g.axis === 'y') { apply(0, Math.max(0, dy), 1); fade(Math.max(.3, 1 - Math.max(0, dy) / 400)) }
  }
  const up = (e: RPointerEvent) => {
    const g = gesture.current
    points.current.delete(e.pointerId)
    if (!g) return
    if (points.current.size) { if (g.axis === 'pinch') gesture.current = null; return }
    gesture.current = null
    const dx = e.clientX - g.start.x; const dy = e.clientY - g.start.y
    if (g.axis === 'x') { if (Math.abs(dx) > 60 && photos[index + (dx < 0 ? 1 : -1)]) go(dx < 0 ? 1 : -1); else apply(0, 0, 1, true) }
    else if (g.axis === 'y') { if (dy > 110) { buzz(); onClose() } else { apply(0, 0, 1, true); fade(1) } }
    else if (!g.axis && e.type === 'pointerup' && p.kind === 'photo') {
      const now = Date.now()
      if (now - tap.current < 300) {
        const r = e.currentTarget.getBoundingClientRect()
        if (view.current.s > 1) zoom(1)
        else zoom(2.5, (r.left + r.width / 2 - e.clientX) * 1.5, (r.top + r.height / 2 - e.clientY) * 1.5)
        tap.current = 0
      } else tap.current = now
    }
  }

  const when = p.takenAt
  return createPortal(
    <div ref={root} className="sh-vue" role="dialog" aria-modal="true" aria-label={`${p.kind === 'video' ? 'Vidéo' : 'Photo'} ${index + 1} sur ${photos.length}`} tabIndex={-1}>
      <header>
        <button type="button" className="rond" aria-label="Fermer" onClick={onClose}><X size={26} weight="bold" /></button>
        <span className="pousse"><strong className="coupe">Par {p.addedBy.displayName}</strong><span>{when ? `${dayLabel(when, true)}, ${time(when)}` : `${index + 1} sur ${photos.length}`}</span></span>
      </header>
      <div className="sh-scene" onPointerDown={p.kind === 'video' ? undefined : down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div ref={media} className="sh-media">
          {p.kind === 'video'
            ? <video key={p.id} src={p.url} controls playsInline preload="metadata" />
            : <img key={p.id} src={p.url} alt={`Photo ajoutée par ${p.addedBy.displayName}`} draggable={false} />}
        </div>
      </div>
      <footer>
        <button type="button" className="rond" aria-label="Précédente" disabled={index === 0} onClick={() => go(-1)}><CaretLeft size={26} weight="bold" /></button>
        <a className="rond" aria-label="Télécharger" href={p.url} download={fileName(p)}><DownloadSimple size={26} weight="bold" /></a>
        <button type="button" className="rond" aria-label="Partager" onClick={() => void share(p)}><ShareNetwork size={26} weight="bold" /></button>
        {p.canDelete && <button type="button" className="rond" aria-label="Supprimer" onClick={() => setErase(true)}><Trash size={26} weight="bold" /></button>}
        <button type="button" className="rond" aria-label="Suivante" disabled={index === photos.length - 1} onClick={() => go(1)}><CaretRight size={26} weight="bold" /></button>
      </footer>
      <Confirm open={erase} onClose={() => setErase(false)} title="Supprimer ce fichier ?" text="Il disparaît de l’album pour tout le monde." action="Supprimer" busy={remove.isPending} onConfirm={() => remove.mutate()} />
    </div>,
    document.getElementById('telephone')!,
  )
}
