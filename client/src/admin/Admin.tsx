import './admin.css'
import { ChartBar, ClockCounterClockwise, EnvelopeSimple, Trash as Bin, User, UsersThree } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import type { AdminLive } from '../../../shared/api.ts'
import { api, queryClient, useSend, type ApiFailure } from '../lib/api.ts'
import { Button, Field } from '../ui/kit.tsx'
import { Wordmark } from '../ui/logo.tsx'
import { Toaster } from '../ui/toast.tsx'
import { Dashboard } from './Dashboard.tsx'
import { Dialog } from './parts.tsx'
import { Accounts, Groups, History, Trash } from './People.tsx'
import { Tickets } from './Tickets.tsx'

const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string> }
function Login() {
  const send = useSend((v: Record<string, string>) => api<{ login: string }>('POST', '/admin/connexion', v), { refreshes: ['/admin'], onSuccess: (r) => queryClient.setQueryData(['admin', 'session'], r) })
  return <main className="adm-entree"><Wordmark size={36} /><form className="pile" onSubmit={(e) => send.mutate(values(e))}><h1>Administration</h1>
    <Field label="Identifiant" name="login" required autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus /><Field label="Mot de passe" name="password" type="password" required autoComplete="current-password" />
    <Button wide type="submit" busy={send.isPending}>Me connecter</Button><p className="doux petit">Un compte Attroupe ordinaire n’ouvre pas cet espace.</p></form></main>
}
function Password({ onDone }: { onDone: () => void }) {
  const send = useSend((v: Record<string, string>) => api('POST', '/admin/mot-de-passe', v), { done: 'Mot de passe changé', refreshes: ['/admin/historique'], onSuccess: onDone })
  return <form className="pile" onSubmit={(e) => send.mutate(values(e))}><Field label="Mot de passe actuel" name="current" type="password" required autoComplete="current-password" /><Field label="Nouveau mot de passe" name="password" type="password" required minLength={10} autoComplete="new-password" hint="10 caractères au moins." />
    <div className="adm-boutons"><Button look="creux" onClick={onDone}>Annuler</Button><Button type="submit" busy={send.isPending}>Changer</Button></div></form>
}
function Space({ login }: { login: string }) {
  const [changing, setChanging] = useState(false)
  const live = useQuery<AdminLive, ApiFailure>({ queryKey: ['admin', 'direct'], queryFn: () => api('GET', '/admin/direct'), refetchInterval: 10_000 }).data
  const leave = useSend(() => api('POST', '/admin/deconnexion'), { refreshes: ['/rien'], onSuccess: () => { queryClient.removeQueries({ queryKey: ['admin'] }); queryClient.setQueryData(['admin', 'session'], null) } })
  const tab = (to: string, label: string, Icon: typeof User, badge = 0) => <NavLink to={to} end={to === '/admin'}><Icon size={22} weight="bold" />{label}{badge > 0 && <span className="adm-badge" aria-label={`${badge} nouvelles`}>{badge}</span>}</NavLink>
  return <div className="adm">
    <aside><Wordmark size={24} /><nav aria-label="Administration">{tab('/admin', 'Tableau de bord', ChartBar)}{tab('/admin/demandes', 'Demandes', EnvelopeSimple, live?.newTickets)}{tab('/admin/comptes', 'Comptes', User)}{tab('/admin/groupes', 'Groupes', UsersThree)}{tab('/admin/corbeille', 'Corbeille', Bin)}{tab('/admin/historique', 'Historique', ClockCounterClockwise)}</nav>
      <footer><p>{login}</p><button type="button" onClick={() => setChanging(true)}>Changer le mot de passe</button><button type="button" onClick={() => leave.mutate()}>Me déconnecter</button></footer></aside>
    <div className="adm-corps"><Routes><Route path="/admin" element={<Dashboard live={live} />} /><Route path="/admin/demandes" element={<Tickets />} /><Route path="/admin/demandes/:id" element={<Tickets />} /><Route path="/admin/comptes" element={<Accounts />} /><Route path="/admin/groupes" element={<Groups />} /><Route path="/admin/corbeille" element={<Trash />} /><Route path="/admin/historique" element={<History />} /><Route path="*" element={<Navigate to="/admin" replace />} /></Routes></div>
    <Dialog open={changing} onClose={() => setChanging(false)} title="Changer le mot de passe"><Password onDone={() => setChanging(false)} /></Dialog>
  </div>
}
export default function Admin() {
  const me = useQuery<{ login: string } | null, ApiFailure>({ queryKey: ['admin', 'session'], queryFn: () => api<{ login: string }>('GET', '/admin/session').catch((e) => { if (e.status === 401) return null; throw e }), refetchInterval: 60_000 })
  return <div id="admin">{me.data ? <Space login={me.data.login} /> : me.isPending ? null : me.isError ? <main className="adm-entree"><p role="alert">{me.error.message}</p><Button onClick={() => void me.refetch()}>Réessayer</Button></main> : <Login />}<Toaster /></div>
}
