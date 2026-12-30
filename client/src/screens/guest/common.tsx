import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import type { Me } from '../../../../shared/api.ts'
import { queryClient, useGet, useMe } from '../../lib/api.ts'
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
/** Lien plein (pas de fetch) : Google doit s'ouvrir dans la page. Absent si le serveur n'a pas ses clés. */
export function GoogleButton() {
  const q = useGet<{ google: boolean }>('/auth/methodes')
  return q.data?.google ? <a className="btn large creux" href="/api/auth/google">Continuer avec Google</a> : null
}
export const GuestScreen = ({ title, back, footer, children }: { title: string; back?: string; footer?: ReactNode; children: ReactNode }) =>
  <Screen className="gst" title={title} back={back} footer={footer}><div className="gst-corps">{children}</div></Screen>
