import { useNavigate } from 'react-router-dom'
import { Button, Screen } from '../../ui/kit.tsx'
import { Wordmark } from '../../ui/logo.tsx'
import { Crowd } from '../../ui/people.tsx'
import { GoogleButton } from './common.tsx'
import './guest.css'

const band = (names: string) => names.split(' ').map((displayName) => ({ displayName, avatarUrl: null }))
const BACK = band('Ines Malo Zoé Rémi Jade Nino Aby Paul Lina Yanis')
const FRONT = band('Lou Sam Noa Mia Tom Eva Ali Léo Sacha')

export function Welcome() {
  const nav = useNavigate()
  return (
    <Screen className="gst gst-accueil" title="Bienvenue" header={<></>}>
      <div className="gst-haut"><h1><Wordmark size={38} /></h1><p>La prochaine soirée de la bande commence ici.</p></div>
      <div className="gst-actions">
        <Button wide onClick={() => nav('/inscription')}>Créer mon compte</Button>
        <Button wide look="creux" onClick={() => nav('/connexion')}>J'ai déjà un compte</Button>
        <GoogleButton />
      </div>
      <div className="gst-bande" aria-hidden="true"><Crowd people={BACK} size={66} max={7} /><Crowd people={FRONT} size={92} max={5} /></div>
    </Screen>
  )
}
