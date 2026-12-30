import type { RouteList } from '../App.tsx'
import { Forgot, Login, Reset, Signup } from './guest/Auth.tsx'
import { GuestOnly } from './guest/common.tsx'
import { Invitation, Verify } from './guest/Links.tsx'
import { Welcome } from './guest/Welcome.tsx'

export const guestRoutes: RouteList = [
  ['/bienvenue', () => <GuestOnly><Welcome /></GuestOnly>],
  ['/connexion', () => <GuestOnly><Login /></GuestOnly>],
  ['/inscription', () => <GuestOnly><Signup /></GuestOnly>],
  ['/oubli', Forgot],
  ['/reinitialisation', Reset],
  ['/verification', Verify],
  ['/invitation', Invitation],
]
