import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { Me } from '../../../../shared/api.ts'
import { api, useSend } from '../../lib/api.ts'
import { Button, Field } from '../../ui/kit.tsx'
import { enter, GoogleButton, GuestScreen, pendingInvite, Switch, useHashToken } from './common.tsx'

const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string> }

const GOOGLE_ERRORS: Record<string, string> = {
  annule: 'Connexion Google annulée.', adresse: "Google n'a pas confirmé cette adresse. Connecte-toi avec ton mot de passe.", suspendu: 'Ton compte est suspendu. Écris à la personne qui gère Attroupe pour en savoir plus.', echec: 'La connexion Google a échoué. Réessaie.',
}
export function Login() {
  const failed = GOOGLE_ERRORS[useSearchParams()[0].get('google') ?? '']
  const send = useSend((v: Record<string, string>) => api<Me>('POST', '/auth/connexion', v), { onSuccess: enter })
  return (
    <GuestScreen title="Connexion" back="/bienvenue" footer={<><Button wide type="submit" form="gst-connexion" busy={send.isPending}>Me connecter</Button><GoogleButton /></>}
      aside={<Switch ask="Pas encore de compte ?" to="/inscription">Créer mon compte</Switch>}>
      <h2>Te revoilà</h2>
      {failed && <p role="alert">{failed}</p>}
      {pendingInvite() && <p className="doux">Ton invitation t'attend juste après.</p>}
      <form id="gst-connexion" className="pile" onSubmit={(e) => send.mutate(values(e))}>
        <Field label="E-mail ou pseudo" name="login" required autoComplete="username" autoCapitalize="none" spellCheck={false} enterKeyHint="next" />
        <Field label="Mot de passe" name="password" type="password" required autoComplete="current-password" enterKeyHint="go" />
      </form>
      <Link className="gst-lien" to="/oubli">Mot de passe oublié</Link>
    </GuestScreen>
  )
}
export function Signup() {
  const send = useSend((v: Record<string, string>) => api<Me>('POST', '/auth/inscription', v), { onSuccess: enter })
  return (
    <GuestScreen title="Inscription" back="/bienvenue" footer={<><Button wide type="submit" form="gst-inscription" busy={send.isPending}>Créer mon compte</Button><GoogleButton /></>}
      aside={<Switch ask="Déjà un compte ?" to="/connexion">Me connecter</Switch>}>
      <h2>Fais-toi une place</h2>
      {pendingInvite() && <p className="doux">Ton invitation t'attend juste après.</p>}
      <form id="gst-inscription" className="pile" onSubmit={(e) => send.mutate(values(e))}>
        <Field label="Ton prénom ou surnom" name="displayName" required maxLength={60} autoComplete="nickname" enterKeyHint="next" hint="C'est ce que la bande verra." />
        <Field label="Pseudo" name="username" required minLength={3} maxLength={30} autoComplete="username" autoCapitalize="none" spellCheck={false} enterKeyHint="next" hint="Pour te retrouver et t'inviter." />
        <Field label="E-mail" name="email" type="email" inputMode="email" required autoComplete="email" enterKeyHint="next" />
        <Field label="Mot de passe" name="password" type="password" required minLength={10} autoComplete="new-password" enterKeyHint="go" hint="10 caractères au moins." />
      </form>
    </GuestScreen>
  )
}
export function Forgot() {
  const [sent, setSent] = useState(false)
  const send = useSend((v: Record<string, string>) => api('POST', '/auth/mot-de-passe/oubli', v), { onSuccess: () => setSent(true) })
  if (sent) return <GuestScreen title="Mot de passe" back="/connexion"><h2>Regarde tes e-mails</h2><p className="doux">Si un compte existe avec cette adresse, un lien vient de partir. Il marche pendant une heure.</p><Link className="gst-lien" to="/connexion">Revenir à la connexion</Link></GuestScreen>
  return (
    <GuestScreen title="Mot de passe" back="/connexion" footer={<Button wide type="submit" form="gst-oubli" busy={send.isPending}>Recevoir un lien</Button>}>
      <h2>Mot de passe oublié</h2>
      <p className="doux">Donne ton adresse, on t'envoie de quoi en choisir un nouveau.</p>
      <form id="gst-oubli" onSubmit={(e) => send.mutate(values(e))}><Field label="E-mail" name="email" type="email" inputMode="email" required autoComplete="email" enterKeyHint="send" /></form>
    </GuestScreen>
  )
}
export function Reset() {
  const token = useHashToken(); const [done, setDone] = useState(false)
  const send = useSend((v: Record<string, string>) => api('POST', '/auth/mot-de-passe/reinitialisation', { token, password: v.password }), { onSuccess: () => setDone(true) })
  if (done || !token) return (
    <GuestScreen title="Nouveau mot de passe" back="/connexion">
      <h2>{done ? 'Mot de passe changé' : 'Lien incomplet'}</h2>
      <p className="doux">{done ? 'Tous tes appareils ont été déconnectés. Connecte-toi avec le nouveau.' : 'Ouvre à nouveau le lien reçu par e-mail, ou demandes-en un autre.'}</p>
      <Link className="gst-lien" to={done ? '/connexion' : '/oubli'}>{done ? 'Me connecter' : 'Demander un lien'}</Link>
    </GuestScreen>
  )
  return (
    <GuestScreen title="Nouveau mot de passe" back="/connexion" footer={<Button wide type="submit" form="gst-reinit" busy={send.isPending}>Changer mon mot de passe</Button>}>
      <h2>Choisis-en un nouveau</h2>
      <form id="gst-reinit" onSubmit={(e) => send.mutate(values(e))}><Field label="Nouveau mot de passe" name="password" type="password" required minLength={10} autoComplete="new-password" enterKeyHint="done" hint="10 caractères au moins." /></form>
    </GuestScreen>
  )
}
