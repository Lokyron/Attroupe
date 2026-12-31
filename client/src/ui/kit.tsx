import { CaretLeft, CaretRight, X } from '@phosphor-icons/react'
import { createContext, useContext, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { ApiFailure } from '../lib/api.ts'
import { useDesktop } from '../lib/ordi.ts'
import { Crowd, type Person } from './people.tsx'

export const Direction = createContext<'avant' | 'arriere' | 'aucun'>('aucun')

/** Écran plein. `back` = chemin de repli si l'historique est vide. `big` = titre d'onglet. */
export function Screen({ title, back, big, actions, footer, children, tabs, header, className }: {
  title?: ReactNode; back?: string; big?: boolean; actions?: ReactNode; footer?: ReactNode; children: ReactNode; tabs?: boolean; header?: ReactNode; className?: string
}) {
  const sens = useContext(Direction); const nav = useNavigate(); const { key } = useLocation()
  useEffect(() => { if (typeof title === 'string') document.title = `${title} · Attroupe`.replace(' · ', ' | ') }, [title])
  return (
    <div className={`ecran${tabs ? ' avec-onglets' : ''} ${className ?? ''}`} data-sens={sens}>
      {header ?? (
        <header className={`tete${big ? ' grande' : ''}`}>
          {back && <button className="rond" aria-label="Retour" onClick={() => (key === 'default' ? nav(back, { replace: true }) : nav(-1))}><CaretLeft size={24} weight="bold" /></button>}
          <h1 className={big ? undefined : 'coupe'}>{title}</h1>{actions}
        </header>
      )}
      <main className="defile">{children}</main>
      {footer && <footer className="pied">{footer}</footer>}
    </div>
  )
}
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'creux' | 'pastis' | 'danger'; wide?: boolean; short?: boolean; busy?: boolean }
export const Button = ({ look, wide, short, busy, className, children, disabled, type = 'button', ...p }: BtnProps) =>
  <button {...p} type={type} disabled={disabled || busy} aria-busy={busy} className={`btn ${look ?? ''} ${wide ? 'large' : ''} ${short ? 'court' : ''} ${className ?? ''}`}>{children}</button>
export const IconButton = ({ label, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => <button type="button" className="rond" aria-label={label} {...p}>{children}</button>

export const Field = ({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) => <label className="champ"><span>{label}</span><input className="saisie" {...p} />{hint && <small>{hint}</small>}</label>
export const Area = ({ label, hint, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: ReactNode }) => <label className="champ"><span>{label}</span><textarea className="saisie" {...p} />{hint && <small>{hint}</small>}</label>
export const Select = ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) =>
  <label className="champ"><span>{label}</span><select className="saisie" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
export const Switch = ({ label, detail, checked, onChange }: { label: string; detail?: ReactNode; checked: boolean; onChange: (v: boolean) => void }) => {
  const id = useId()
  return <div className="rang"><span className="pousse" id={id}><strong>{label}</strong>{detail && <span className="detail">{detail}</span>}</span><button type="button" role="switch" aria-checked={checked} aria-labelledby={id} className="inter" onClick={() => onChange(!checked)} /></div>
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return <div className="segments" role="group" aria-label={label}>{options.map((o) => <button type="button" key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}
/** Ligne de liste : lien si `to`, bouton si `onClick`, sinon statique. À placer dans <Block>. */
export function Row({ to, onClick, icon, title, detail, end, chevron = !!to }: { to?: string; onClick?: () => void; icon?: ReactNode; title: ReactNode; detail?: ReactNode; end?: ReactNode; chevron?: boolean }) {
  const inner = <>{icon}<span className="pousse"><strong>{title}</strong>{detail && <span className="detail">{detail}</span>}</span>{end}{chevron && <CaretRight size={18} weight="bold" className="doux" />}</>
  return to ? <Link className="rang" to={to}>{inner}</Link> : onClick ? <button type="button" className="rang" onClick={onClick}>{inner}</button> : <div className="rang">{inner}</div>
}
export const Block = ({ children }: { children: ReactNode }) => <div className="bloc">{children}</div>
export const Section = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section className="section marge"><header><h2>{title}</h2>{action}</header>{children}</section>

/** Feuille montante, tirée vers le bas pour fermer ; fenêtre centrée sur ordinateur. Tous les formulaires et menus passent par elle. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const desk = useDesktop(); const ref = useRef<HTMLDivElement>(null); const from = useRef<number | null>(null); const close = useRef(onClose); close.current = onClose
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab' || !ref.current) return
      const f = [...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input,select,textarea')]; if (!f.length) return
      if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === ref.current)) { e.preventDefault(); f.at(-1)!.focus() }
      else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0]!.focus() }
    }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key); before?.focus?.({ preventScroll: true }) }
  }, [open])
  if (!open) return null
  const move = (y: number) => { if (ref.current && from.current !== null) ref.current.style.transform = `translateY(${Math.max(0, y - from.current)}px)` }
  return createPortal(<>
    <div className="voile" onClick={onClose} />
    <div ref={ref} className="feuille" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={{ outline: 0 }}>
      <div className="poignee" onPointerDown={(e) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={(e) => move(e.clientY)}
        onPointerUp={(e) => { const d = e.clientY - (from.current ?? e.clientY); from.current = null; if (d > 90) onClose(); else if (ref.current) ref.current.style.transform = '' }} />
      <header><h2>{title}</h2>{desk && <IconButton label="Fermer" onClick={onClose}><X size={22} weight="bold" /></IconButton>}</header><div className="contenu">{children}</div>
    </div>
  </>, document.getElementById('telephone')!)
}
/** Confirmation d'une action difficile à rattraper. `action` est le verbe du bouton. */
export const Confirm = ({ open, onClose, title, text, action, onConfirm, busy }: { open: boolean; onClose: () => void; title: string; text: ReactNode; action: string; onConfirm: () => void; busy?: boolean }) =>
  <Sheet open={open} onClose={onClose} title={title}><div className="pile"><p className="doux">{text}</p><Button wide busy={busy} onClick={onConfirm}>{action}</Button><Button wide look="creux" onClick={onClose}>Annuler</Button></div></Sheet>

const GHOSTS: Person[] = ['Lou', 'Sam', 'Noa'].map((n) => ({ displayName: n, avatarUrl: null }))
export const Empty = ({ title, text, action }: { title: string; text: string; action?: ReactNode }) => <div className="vide"><div aria-hidden="true"><Crowd people={GHOSTS} size={34} /></div><h3>{title}</h3><p>{text}</p>{action}</div>
export const Loading = ({ rows = 3, height = 72 }: { rows?: number; height?: number }) => <div className="pile marge" aria-busy="true" aria-label="Chargement">{Array.from({ length: rows }, (_, i) => <div key={i} className="attente" style={{ height }} />)}</div>
export const Failed = ({ error, retry }: { error: ApiFailure; retry?: () => void }) => <div className="vide"><h3>{error.status === 404 ? 'Introuvable' : 'Ça coince'}</h3><p>{error.message}</p>{retry && <Button look="creux" onClick={retry}>Réessayer</Button>}</div>
