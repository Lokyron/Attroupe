import { Route, Routes, useLocation } from 'react-router-dom'
import { DirectPage, MessagesPage, ThreadPage } from '../screens/share/messages.tsx'
import { Empty } from '../ui/kit.tsx'

/** Liste à gauche, conversation à droite. */
export function MessagesDesk() {
  const { pathname } = useLocation()
  return (
    <div className="or-messages">
      <div className="or-volet"><MessagesPage /></div>
      <div className="or-volet"><Routes key={pathname}>
        <Route path="t/:g/:fil" element={<ThreadPage />} /><Route path="d/:conv" element={<DirectPage />} />
        <Route path="*" element={<div className="or-centre"><Empty title="Choisis une conversation" text="Elle s'ouvre ici, à côté de la liste." /></div>} />
      </Routes></div>
    </div>
  )
}
