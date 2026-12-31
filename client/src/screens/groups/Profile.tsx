import { Camera } from '@phosphor-icons/react'
import { useState, type FormEvent } from 'react'
import { api, queryClient, useMyself, useSend } from '../../lib/api.ts'
import { forgetQueue } from '../../lib/attente.ts'
import { Block, Button, Field, Row, Screen, Section, Sheet } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'
import { CrossLinksSwitch } from './Connections.tsx'

async function currentSubscription() {
  const reg = await navigator.serviceWorker?.getRegistration()
  return reg?.pushManager?.getSubscription() ?? null
}
/** Oublie tout ce qui est à moi sur ce téléphone. */
function forget() {
  navigator.serviceWorker?.controller?.postMessage('oublier')
  forgetQueue()
  sessionStorage.clear()
  queryClient.setQueryData(['moi'], null)
  queryClient.removeQueries({ predicate: (q) => q.queryKey.join() !== 'moi' })
}
async function dropPush() {
  try {
    const sub = await currentSubscription()
    if (!sub) return
    await api('DELETE', '/moi/push/abonnement', sub.toJSON()).catch(() => {})
    await sub.unsubscribe()
  } catch { /* pas de push sur ce téléphone */ }
}
export function ProfileScreen() {
  const me = useMyself(); const [name, setName] = useState(me.displayName); const [birthday, setBirthday] = useState(me.birthday ?? '')
  const [deleting, setDeleting] = useState(false); const [password, setPassword] = useState('')
  const save = useSend(() => api('PATCH', '/moi', { displayName: name.trim(), birthday: birthday || null }), { done: 'Profil enregistré' })
  const photo = useSend((file: File) => { const body = new FormData(); body.append('file', file); return api('PUT', '/moi/avatar', body) }, { done: 'Photo changée' })
  const verify = useSend(() => api('POST', '/moi/email/verification'), { done: 'Lien envoyé', refreshes: ['/moi'] })
  const logout = useSend(async () => { await dropPush(); return api('POST', '/auth/deconnexion') }, { refreshes: ['/moi'], onSuccess: forget })
  const remove = useSend(async () => { await api('DELETE', '/moi', { password }); await currentSubscription().then((s) => s?.unsubscribe()).catch(() => {}) }, { done: 'Compte supprimé', refreshes: ['/moi'], onSuccess: forget })
  const dirty = name.trim() !== me.displayName || birthday !== (me.birthday ?? '')
  return (
    <Screen title="Mon compte" back="/">
      <div className="pile-l">
        <div className="gr-profil">
          <Avatar person={{ ...me, userId: me.id }} size={112} />
          <label className="btn creux court gr-fichier"><Camera size={20} weight="bold" />{photo.isPending ? 'Envoi en cours' : 'Changer la photo'}
            <input type="file" accept="image/*" className="sr" disabled={photo.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) photo.mutate(f); e.target.value = '' }} /></label>
          <p className="doux petit">{me.username}, {me.email}</p>
          {!me.emailVerified && <p className="petit">Ton adresse n’est pas encore confirmée. <button type="button" className="gr-discret" disabled={verify.isPending} onClick={() => verify.mutate()}>Renvoyer le lien</button></p>}
        </div>
        <form className="pile marge" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }}>
          <Field label="Nom affiché" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="nickname" enterKeyHint="done" />
          <Field label="Anniversaire" type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} autoComplete="bday" />
          {dirty && <Button wide type="submit" busy={save.isPending} disabled={!name.trim()}>Enregistrer</Button>}
        </form>
        <div className="marge"><Block>
          <Row to="/moi/agenda-perso" title="Mon agenda perso" />
          <Row to="/moi/notifications" title="Notifications" />
          <Row to="/moi/securite" title="Sécurité" />
          <Row to="/connaissances" title="Mes connaissances" />
          <CrossLinksSwitch />
        </Block></div>
        <div className="marge"><Block><Row to="/moi/suggestions" title="Suggestions et problèmes" detail="Écris-nous, et suis où ça en est" /></Block></div>
        <Section title="Mes données"><Block>
          <a className="rang" href="/api/moi/export" download><span className="pousse"><strong>Exporter mes données</strong><span className="detail">Un fichier avec tout ce qui te concerne</span></span></a>
          <button type="button" className="rang alerte" onClick={() => setDeleting(true)}><strong>Supprimer mon compte</strong></button>
        </Block></Section>
        <div className="marge"><Button wide look="creux" busy={logout.isPending} onClick={() => logout.mutate()}>Me déconnecter</Button></div>
      </div>
      <Sheet open={deleting} onClose={() => { setDeleting(false); setPassword('') }} title="Supprimer mon compte">
        <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); remove.mutate() }}>
          <p className="doux">Ton compte est fermé tout de suite : ton nom et ta photo disparaissent, ce que tu as fait dans les groupes reste. Tes données sont effacées pour de bon au bout de 30 jours. D’ici là, la personne qui gère Attroupe peut rétablir ton compte si tu changes d’avis.</p>
          <Field label="Ton mot de passe" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          <Button wide type="submit" busy={remove.isPending} disabled={!password}>Supprimer mon compte</Button>
          <Button wide look="creux" onClick={() => setDeleting(false)}>Annuler</Button>
        </form>
      </Sheet>
    </Screen>
  )
}
export { currentSubscription }
