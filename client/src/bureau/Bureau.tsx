import { Bell, CalendarDots, ChatsCircle, HouseSimple, Plus, UsersThree, type Icon } from '@phosphor-icons/react'
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { Me } from '../../../shared/api.ts'
import type { RouteList } from '../App.tsx'
import { GroupDot } from '../screens/groups/parts.tsx'
import { Wordmark } from '../ui/logo.tsx'
import { Avatar } from '../ui/people.tsx'
import { AgendaDesk } from './Agenda.tsx'
import { MessagesDesk } from './Messages.tsx'
import './bureau.css'

const Badge = ({ n, label }: { n: number; label: string }) => n > 0 && <span className="or-puce" aria-label={`${n} ${label}`}>{n > 99 ? '99+' : n}</span>

function Side({ me, onCreate }: { me: Me; onCreate: () => void }) {
  const item = (to: string, label: string, I: Icon, n = 0, what = 'à voir') => <NavLink to={to} end={to === '/' || to === '/groupes'} className="or-lien">{({ isActive }) => <><I size={24} weight={isActive ? 'fill' : 'regular'} /><span className="pousse">{label}</span><Badge n={n} label={what} /></>}</NavLink>
  return (
    <aside className="or-cote">
      <Link to="/" className="or-marque" aria-label="Attroupe, accueil"><Wordmark size={27} /></Link>
      <button type="button" className="btn pastis large" onClick={onCreate}><Plus size={20} weight="bold" />Créer</button>
      <nav aria-label="Principal">
        {item('/', 'Accueil', HouseSimple)}{item('/agenda', 'Agenda', CalendarDots)}{item('/messages', 'Messages', ChatsCircle, me.unreadMessages, 'non lus')}{item('/groupes', 'Groupes', UsersThree, me.pendingInvitations, 'invitations')}
      </nav>
      <nav className="or-groupes" aria-label="Mes groupes">
        {me.groups.map((g) => <NavLink key={g.id} to={`/g/${g.id}`} className="or-lien"><GroupDot group={g} size={30} /><span className="pousse coupe">{g.name}</span></NavLink>)}
        <Link to="/groupes?nouveau" className="or-lien or-discret"><span className="or-plus"><Plus size={16} weight="bold" /></span>Nouveau groupe</Link>
      </nav>
      <nav className="or-bas" aria-label="Mon compte">
        {item('/notifications', 'Notifications', Bell, me.unreadNotifications, 'non lues')}
        <NavLink to="/moi" className="or-lien"><Avatar person={{ ...me, userId: me.id }} size={30} /><span className="pousse coupe">{me.displayName}</span></NavLink>
      </nav>
    </aside>
  )
}

/** L'application sur ordinateur : mêmes écrans et mêmes données, menu à gauche, agenda et messages en grand. */
export default function Bureau({ me, list, onCreate }: { me: Me; list: RouteList; onCreate: () => void }) {
  const loc = useLocation()
  // Les messages gardent leur liste en place quand on change de conversation.
  const key = loc.pathname.startsWith('/messages') ? '/messages' : loc.pathname
  return (
    <div className="or-page">
      <Side me={me} onCreate={onCreate} />
      <div className="or-ecran">
        <Routes location={loc} key={key}>
          <Route path="/agenda" element={<AgendaDesk />} /><Route path="/messages/*" element={<MessagesDesk />} />
          {list.filter(([p]) => p !== '/agenda' && !p.startsWith('/messages')).map(([path, C]) => <Route key={path} path={path} element={<C />} />)}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  )
}
