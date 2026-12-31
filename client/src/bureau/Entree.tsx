import { ArrowLeft } from '@phosphor-icons/react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Wordmark } from '../ui/logo.tsx'
import { Crowd } from '../ui/people.tsx'
import { INES, JADE, LOU, MALO, NOA, REMI, SAM, ZOE } from './bande.ts'
import './entree.css'

/** Connexion, inscription, invitation… sur ordinateur : le formulaire à gauche, la bande à droite. */
export default function Entree({ title, back, footer, aside, children }: { title: string; back?: string; footer?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  const nav = useNavigate(), form = useRef<HTMLDivElement>(null)
  useEffect(() => { document.title = `${title} | Attroupe`; form.current?.querySelector('input')?.focus() }, [title])
  return <div className="gst en">
    <header className="en-large">{back && <button type="button" className="en-retour" onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav(back, { replace: true }))}><ArrowLeft size={22} weight="bold" />Retour</button>}<Wordmark size={28} /></header>
    <main className="en-large"><h1 className="sr">{title}</h1><div className="en-form" ref={form}>{children}{footer}{aside}</div></main>
    <div className="en-bande" aria-hidden="true"><div className="en-large"><div><Crowd people={[ZOE, REMI, NOA, INES]} size={96} /><Crowd people={[MALO, SAM, LOU, JADE]} size={128} /></div></div></div>
  </div>
}
