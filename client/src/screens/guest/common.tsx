import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import type { Me } from '../../../../shared/api.ts'
import { queryClient, useGet, useMe } from '../../lib/api.ts'
import { stale, useDesktop } from '../../lib/ordi.ts'
import { Screen } from '../../ui/kit.tsx'
import './guest.css'

const INVITE = 'attroupe-invitation'
export const pendingInvite = () => sessionStorage.getItem(INVITE) ?? ''
export const keepInvite = (token: string) => sessionStorage.setItem(INVITE, token)
export const dropInvite = () => sessionStorage.removeItem(INVITE)

/** Lit le jeton dans `#jeton=` puis l'efface de la barre d'adresse. */
export function useHashToken(): string {
  const { hash, pathname } = useLocation(); const nav = useNavigate()
  const [token] = useState(() => new URLSearchParams(hash.slice(1)).get('jeton') ?? '')
  useEffect(() => { if (hash) nav(pathname, { replace: true }) }, [hash, pathname, nav])
  return token
}
/** Après connexion : on repart d'un cache propre, la redirection suit toute seule. */
export function enter(me: Me) {
  queryClient.removeQueries({ predicate: (q) => q.queryKey.join() !== 'moi' })
  queryClient.setQueryData(['moi'], me)
}
export function GuestOnly({ children }: { children: ReactNode }) {
  return useMe().data ? <Navigate to={pendingInvite() ? '/invitation' : '/'} replace /> : children
}
/** Le « G » officiel, dans ses couleurs : Google demande de ne pas le modifier. */
const GoogleLogo = () => <svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
</svg>
/** Lien plein (pas de fetch) : Google doit s'ouvrir dans la page. Absent si le serveur n'a pas ses clés. */
export function GoogleButton() {
  const q = useGet<{ google: boolean }>('/auth/methodes')
  return q.data?.google ? <><p className="gst-ou">ou</p><a className="btn large gst-google" href="/api/auth/google"><GoogleLogo />Continuer avec Google</a></> : null
}
/** Passer de la connexion à l'inscription, et retour. Remplace la page : « Retour » ramène toujours à l'accueil. */
export const Switch = ({ ask, to, children }: { ask: string; to: string; children: ReactNode }) => <p className="gst-autre">{ask} <Link className="gst-lien" to={to} replace>{children}</Link></p>

const Entree = lazy(() => import('../../bureau/Entree.tsx').catch(stale))
interface GuestProps { title: string; back?: string; footer?: ReactNode; /** Ce qui vient après l'action principale. */ aside?: ReactNode; children: ReactNode }
export function GuestScreen(p: GuestProps) {
  if (useDesktop()) return <Suspense fallback={<div className="gst-attente" />}><Entree {...p} /></Suspense>
  return <Screen className="gst" title={p.title} back={p.back} footer={p.footer}><div className="gst-corps">{p.children}{p.aside}</div></Screen>
}
