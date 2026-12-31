import './admin.css'
import { ChartBar, ClockCounterClockwise, EnvelopeSimple, Megaphone, ShieldCheck, Trash as Bin, User, UsersThree } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import type { AdminLive, AdminMe } from '../../../shared/api.ts'
import { api, queryClient, useSend, type ApiFailure } from '../lib/api.ts'
import { Button } from '../ui/kit.tsx'
import { Wordmark } from '../ui/logo.tsx'
import { Toaster } from '../ui/toast.tsx'
import { Admins, Invitation, Login } from './Access.tsx'
import { Announcements } from './Announcements.tsx'
import { Dashboard } from './Dashboard.tsx'
import { Accounts, Groups, History, Trash } from './People.tsx'
import { Tickets } from './Tickets.tsx'

function Space({ me }: { me: AdminMe }) {
  const live = useQuery<AdminLive, ApiFailure>({ queryKey: ['admin', 'direct'], queryFn: () => api('GET', '/admin/direct'), refetchInterval: 10_000 }).data
  const leave = useSend(() => api('POST', '/admin/deconnexion'), { refreshes: ['/rien'], onSuccess: () => { queryClient.removeQueries({ queryKey: ['admin'] }); queryClient.setQueryData(['admin', 'session'], null) } })
  const tab = (to: string, label: string, Icon: typeof User, badge = 0) => <NavLink to={to} end={to === '/admin'}><Icon size={22} weight="bold" />{label}{badge > 0 && <span className="adm-badge" aria-label={`${badge} nouvelles`}>{badge}</span>}</NavLink>
  return <div className="adm">
    <aside><Wordmark size={24} /><nav aria-label="Administration">{tab('/admin', 'Tableau de bord', ChartBar)}{tab('/admin/demandes', 'Demandes', EnvelopeSimple, live?.newTickets)}{tab('/admin/annonces', 'Annonces', Megaphone)}{tab('/admin/comptes', 'Comptes', User)}{tab('/admin/groupes', 'Groupes', UsersThree)}{tab('/admin/corbeille', 'Corbeille', Bin)}{tab('/admin/historique', 'Historique', ClockCounterClockwise)}{tab('/admin/administrateurs', 'Administrateurs', ShieldCheck)}</nav>
      <footer><p>{me.email}</p><button type="button" onClick={() => leave.mutate()}>Me déconnecter</button></footer></aside>
    <div className="adm-corps"><Routes><Route path="/admin" element={<Dashboard live={live} />} /><Route path="/admin/demandes" element={<Tickets me={me} />} /><Route path="/admin/demandes/:id" element={<Tickets me={me} />} /><Route path="/admin/annonces" element={<Announcements />} /><Route path="/admin/comptes" element={<Accounts />} /><Route path="/admin/groupes" element={<Groups />} /><Route path="/admin/corbeille" element={<Trash />} /><Route path="/admin/historique" element={<History />} /><Route path="/admin/administrateurs" element={<Admins me={me} />} /><Route path="*" element={<Navigate to="/admin" replace />} /></Routes></div>
  </div>
}
export default function Admin() {
  const me = useQuery<AdminMe | null, ApiFailure>({ queryKey: ['admin', 'session'], queryFn: () => api<AdminMe>('GET', '/admin/session').catch((e) => { if (e.status === 401) return null; throw e }), refetchInterval: 60_000 })
  // Le lien d'invitation porte son jeton après le # : il ne part pas vers le serveur, et on l'efface de la barre d'adresse.
  const [token, setToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get('invitation'))
  useEffect(() => { if (location.hash) history.replaceState(null, '', location.pathname) }, [])
  return <div id="admin">{token ? <Invitation token={token} onDone={() => setToken(null)} /> : me.data ? <Space me={me.data} /> : me.isPending ? null : me.isError ? <main className="adm-entree"><p role="alert">{me.error.message}</p><Button onClick={() => void me.refetch()}>Réessayer</Button></main> : <Login />}<Toaster /></div>
}
