import { useEffect, useRef, type ReactNode } from 'react'
import type { ApiFailure } from '../lib/api.ts'
import { Button } from '../ui/kit.tsx'

export const stamp = (iso: string, hour = true) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', ...(hour ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso))
export function Page({ title, actions, className = '', children }: { title: string; className?: string; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | Administration Attroupe` }, [title])
  return <main className={`adm-page ${className}`}><header><h1>{title}</h1>{actions}</header>{children}</main>
}
export const Wait = () => <p className="doux" role="status">Chargement</p>
export const Problem = ({ error, retry }: { error: ApiFailure; retry: () => void }) => <div className="pile" role="alert"><p>{error.message}</p><div><Button short look="creux" onClick={retry}>Réessayer</Button></div></div>
export function Choice<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: readonly { value: T; label: string }[] }) {
  return <div className="adm-choix" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open && !ref.current!.open) ref.current!.showModal(); if (!open) ref.current!.close() }, [open])
  return <dialog ref={ref} className="adm-dialogue" onClose={onClose} aria-label={title} onClick={(e) => { if (e.target === ref.current) onClose() }}>{open && <div className="pile"><h2>{title}</h2>{children}</div>}</dialog>
}
export const Pager = ({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) => total <= size ? null
  : <nav className="adm-pages" aria-label="Pages"><Button short look="creux" disabled={!page} onClick={() => onPage(page - 1)}>Précédents</Button><span className="doux">{page * size + 1} à {Math.min(total, (page + 1) * size)} sur {total}</span><Button short look="creux" disabled={(page + 1) * size >= total} onClick={() => onPage(page + 1)}>Suivants</Button></nav>
