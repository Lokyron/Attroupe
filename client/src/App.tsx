import { CalendarDots, ChatsCircle, HouseSimple, Plus, UsersThree } from '@phosphor-icons/react'
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { openLive, useMe } from './lib/api.ts'
import { startQueue } from './lib/attente.ts'
import { useDesktop } from './lib/ordi.ts'
import { CreateSheet } from './screens/CreateSheet.tsx'
import { groupRoutes } from './screens/groups.routes.tsx'
import { planRoutes } from './screens/plan.routes.tsx'
import { shareRoutes } from './screens/share.routes.tsx'
import { guestRoutes } from './screens/guest.routes.tsx'
import { Direction, Failed } from './ui/kit.tsx'
import { Symbol } from './ui/logo.tsx'
import { Toaster } from './ui/toast.tsx'

/** [chemin, écran]. Les écrans des onglets passent `tabs` à <Screen>. */
export type RouteList = [path: string, screen: ComponentType][]
/** Page restée ouverte pendant une mise à jour : ce fichier a changé de nom, on recharge une seule fois. */
const stale = (e: unknown) => {
  const last = Number(sessionStorage.getItem('attroupe-recharge') ?? 0)
  if (Date.now() - last < 60_000) throw e
  sessionStorage.setItem('attroupe-recharge', String(Date.now())); location.reload()
  return new Promise<never>(() => {})
}
/** Interface d'ordinateur et page de présentation : le téléphone ne les télécharge jamais. */
const Bureau = lazy(() => import('./bureau/Bureau.tsx').catch(stale))
const Vitrine = lazy(() => import('./bureau/Vitrine.tsx').catch(stale))
const TABS = ['/', '/agenda', '/messages', '/groupes']

function TabBar({ onPlus }: { onPlus: () => void }) {
  const me = useMe().data!
  const tab = (to: string, label: string, Icon: typeof Plus, badge = 0) => (
    <NavLink to={to} end replace>{({ isActive }) => <><Icon size={26} weight={isActive ? 'fill' : 'regular'} />{label}{badge > 0 && <span className="puce" aria-label={`${badge} à voir`}>{badge > 99 ? '99+' : badge}</span>}</>}</NavLink>
  )
  return <nav className="onglets" aria-label="Principal">{tab('/', 'Accueil', HouseSimple)}{tab('/agenda', 'Agenda', CalendarDots)}<button className="plus" aria-label="Créer" onClick={onPlus}><Plus size={30} weight="bold" /></button>{tab('/messages', 'Messages', ChatsCircle, me.unreadMessages)}{tab('/groupes', 'Groupes', UsersThree, me.pendingInvitations)}</nav>
}
export function App() {
  const me = useMe(); const loc = useLocation(); const type = useNavigationType(); const last = useRef(loc.pathname)
  const [creating, setCreating] = useState(false); const desk = useDesktop()
  const isTab = TABS.includes(loc.pathname); const sens = last.current === loc.pathname || (isTab && TABS.includes(last.current)) || type === 'REPLACE' ? 'aucun' : type === 'POP' ? 'arriere' : 'avant'
  useEffect(() => { last.current = loc.pathname }, [loc.pathname])
  const account = me.data?.id
  useEffect(() => { if (!account) return; const stops = [startQueue(account), openLive()]; return () => stops.forEach((s) => s()) }, [account])
  useEffect(() => { if (me.data && new URLSearchParams(loc.search).has('creer')) setCreating(true) }, [me.data, loc.search])

  const splash = <div style={{ height: '100%', display: 'grid', placeItems: 'center', background: 'var(--bouteille)' }}><Symbol size={112} title="Attroupe" /></div>
  if (me.isPending) return splash
  if (me.isError && me.data === undefined) return <Failed error={me.error} retry={() => void me.refetch()} />
  const list = [...guestRoutes, ...(me.data ? [...groupRoutes, ...planRoutes, ...shareRoutes] : [])]
  // Une invitation s'ouvre en plein écran, comme les pages d'entrée.
  if (desk && me.data && loc.pathname !== '/invitation' && loc.pathname !== '/verification') return <Direction.Provider value="aucun">
    <Suspense fallback={splash}><Bureau me={me.data} list={list} onCreate={() => setCreating(true)} /></Suspense>
    <CreateSheet open={creating} onClose={() => setCreating(false)} /><Toaster />
  </Direction.Provider>
  if (desk && !me.data && loc.pathname === '/bienvenue') return <Suspense fallback={splash}><Vitrine /></Suspense>
  return (
    <Direction.Provider value={sens}>
      <Routes location={loc} key={loc.pathname}>{list.map(([path, C]) => <Route key={path} path={path} element={<C />} />)}<Route path="*" element={<Navigate to={me.data ? '/' : '/bienvenue'} replace />} /></Routes>
      {me.data && isTab && <TabBar onPlus={() => setCreating(true)} />}
      {me.data && <CreateSheet open={creating} onClose={() => setCreating(false)} />}
      <Toaster />
    </Direction.Provider>
  )
}
