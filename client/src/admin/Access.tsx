import { useQuery } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { useState, type FormEvent } from 'react'
import type { AdminMe, AdminPerson } from '../../../shared/api.ts'
import { api, ApiFailure, queryClient, useGet, useSend } from '../lib/api.ts'
import { plural } from '../lib/format.ts'
import { Button, Field } from '../ui/kit.tsx'
import { Wordmark } from '../ui/logo.tsx'
import { toast } from '../ui/toast.tsx'
import { Dialog, Page, Problem, stamp, Wait } from './parts.tsx'

const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string> }
const copy = async (text: string, done: string) => { try { await navigator.clipboard.writeText(text); toast(done) } catch { toast('Copie refusée. Sélectionne le texte à la main.', { bad: true }) } }
const enter = (me: AdminMe) => { queryClient.setQueryData(['admin', 'session'], me) }
const Current = () => <Field label="Ton mot de passe actuel" name="current" type="password" required autoComplete="current-password" />
const Code = ({ hint }: { hint?: string }) => <Field label="Code à 6 chiffres" name="code" required maxLength={40} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} autoFocus hint={hint} />

/** E-mail et mot de passe, puis le code si la double authentification est active. */
export function Login() {
  const [first, setFirst] = useState<Record<string, string> | null>(null)
  const send = useSend(async (v: Record<string, string>) => {
    try { return await api<AdminMe>('POST', '/admin/connexion', { ...first, ...v }) } catch (e) { if (e instanceof ApiFailure && e.code === 'code.requis') { setFirst(v); return null } throw e }
  }, { refreshes: ['/admin'], onSuccess: (me) => { if (me) enter(me) } })
  return <main className="adm-entree"><Wordmark size={36} /><form className="pile" key={first ? 'code' : 'acces'} onSubmit={(e) => send.mutate(values(e))}><h1>{first ? 'Ton code' : 'Administration'}</h1>
    {first ? <Code hint="Dans ton application d’authentification. Tu peux aussi taper un code de secours." />
      : <><Field label="E-mail" name="email" inputMode="email" required autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus /><Field label="Mot de passe" name="password" type="password" required autoComplete="current-password" /></>}
    <Button wide type="submit" busy={send.isPending}>Me connecter</Button>
    {first ? <Button wide look="creux" onClick={() => setFirst(null)}>Retour</Button> : <p className="doux petit">Un compte Attroupe ordinaire n’ouvre pas cet espace.</p>}</form></main>
}
/** Arrivée par le lien d'invitation : la personne choisit son mot de passe. */
export function Invitation({ token, onDone }: { token: string; onDone: () => void }) {
  const send = useSend((v: Record<string, string>) => api<AdminMe>('POST', '/admin/invitation', { token, ...v }), { refreshes: ['/admin'], onSuccess: (me) => { enter(me); onDone() } })
  return <main className="adm-entree"><Wordmark size={36} /><form className="pile" onSubmit={(e) => send.mutate(values(e))}><h1>Ton accès</h1><p>Choisis le mot de passe qui ouvrira l’administration.</p>
    <Field label="Mot de passe" name="password" type="password" required minLength={10} autoComplete="new-password" autoFocus hint="10 caractères au moins." />
    <Button wide type="submit" busy={send.isPending}>Ouvrir mon accès</Button><Button wide look="creux" onClick={onDone}>J’ai déjà un mot de passe</Button></form></main>
}

function TwoFactor({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null); const [codes, setCodes] = useState<string[] | null>(null)
  const start = useSend((v: Record<string, string>) => api<{ secret: string; url: string }>('POST', '/admin/2fa', v), { refreshes: ['/rien'], onSuccess: setSetup })
  const confirm = useSend((v: Record<string, string>) => api<{ codes: string[] }>('POST', '/admin/2fa/activation', v), { refreshes: ['/admin'], onSuccess: (r) => setCodes(r.codes) })
  const qr = useQuery({ queryKey: ['qr', setup?.url], queryFn: () => QRCode.toDataURL(setup!.url, { width: 440, margin: 2 }), enabled: !!setup, gcTime: 0 })
  if (codes) return <><p>C’est activé. Garde ces codes de secours hors de ton téléphone : chacun remplace une fois le code de l’application si tu le perds. Ils ne seront plus affichés.</p>
    <ol className="adm-codes">{codes.map((c) => <li key={c}>{c}</li>)}</ol><div className="adm-boutons"><Button look="creux" onClick={() => void copy(codes.join('\n'), 'Codes copiés')}>Copier</Button><Button onClick={onDone}>Je les ai gardés</Button></div></>
  if (setup) return <form className="pile" onSubmit={(e) => confirm.mutate(values(e))}><p>Scanne ce code avec ton application d’authentification (Google Authenticator, 2FAS, Mots de passe d’Apple…), puis tape les 6 chiffres qu’elle affiche.</p>
    {qr.data && <img className="adm-qr" src={qr.data} alt="Code QR à scanner avec l’application d’authentification" />}<p className="doux petit">Pas de caméra ? Entre cette clé à la main : <b className="adm-cle">{setup.secret.match(/.{4}/g)!.join(' ')}</b></p>
    <Code /><div className="adm-boutons"><Button look="creux" onClick={onDone}>Annuler</Button><Button type="submit" busy={confirm.isPending}>Activer</Button></div></form>
  return <form className="pile" onSubmit={(e) => start.mutate(values(e))}><p>À chaque connexion, il faudra ton mot de passe et un code affiché par une application sur ton téléphone.</p><Current /><div className="adm-boutons"><Button look="creux" onClick={onDone}>Annuler</Button><Button type="submit" busy={start.isPending}>Continuer</Button></div></form>
}
type Asked = { what: 'email' | 'password' | '2fa' | 'stop' | 'add' } | { what: 'remove'; who: AdminPerson } | { what: 'link'; email: string; url: string }
const TITLES = { email: 'Changer d’adresse', password: 'Changer le mot de passe', '2fa': 'Double authentification', stop: 'Arrêter la double authentification ?', add: 'Ajouter un administrateur', remove: 'Retirer cet accès ?', link: 'Lien d’accès' }

export function Admins({ me }: { me: AdminMe }) {
  const q = useGet<AdminPerson[]>('/admin/admins'); const [asked, setAsked] = useState<Asked | null>(null), close = () => setAsked(null)
  const post = useSend((v: { path: string; body: Record<string, string>; done: string }) => api('POST', v.path, v.body), { refreshes: ['/admin'], onSuccess: (_, v) => { toast(v.done); close() } })
  const add = useSend((v: Record<string, string>) => api<{ url: string }>('POST', '/admin/admins', v), { refreshes: ['/admin'], onSuccess: (r, v) => setAsked({ what: 'link', email: v.email!, url: r.url }) })
  const again = useSend((a: AdminPerson) => api<{ url: string }>('POST', `/admin/admins/${a.id}/invitation`), { refreshes: ['/admin'], onSuccess: (r, a) => setAsked({ what: 'link', email: a.email, url: r.url }) })
  const submit = (path: string, done: string) => (e: FormEvent<HTMLFormElement>) => post.mutate({ path, body: values(e), done })
  const buttons = (label: string, busy = post.isPending) => <div className="adm-boutons"><Button look="creux" onClick={close}>Annuler</Button><Button type="submit" busy={busy}>{label}</Button></div>
  return (
    <Page title="Administrateurs" actions={<Button short onClick={() => setAsked({ what: 'add' })}>Ajouter</Button>}>
      <section><h2>Ton accès</h2><dl className="adm-acces">
        <div><dt>E-mail</dt><dd>{me.email}</dd><Button short look="creux" onClick={() => setAsked({ what: 'email' })}>Changer</Button></div>
        <div><dt>Mot de passe</dt><dd className="doux">Caché</dd><Button short look="creux" onClick={() => setAsked({ what: 'password' })}>Changer</Button></div>
        <div><dt>Double authentification</dt><dd>{me.twoFactor ? <>Active<br /><span className="doux">{me.recoveryLeft ? `Encore ${plural(me.recoveryLeft, 'code')} de secours` : 'Plus aucun code de secours. Arrête-la puis réactive-la pour en avoir de nouveaux.'}</span></> : 'Inactive'}</dd>{me.twoFactor ? <Button short look="creux" onClick={() => setAsked({ what: 'stop' })}>Arrêter</Button> : <Button short onClick={() => setAsked({ what: '2fa' })}>Activer</Button>}</div>
      </dl></section>
      <section><h2>Qui a accès</h2><p className="doux">Tous les administrateurs ont les mêmes droits, y compris ajouter et retirer un accès.</p>
        {q.isPending ? <Wait /> : !q.data ? <Problem error={q.error!} retry={() => void q.refetch()} /> : <div className="adm-table"><table><thead><tr><th>E-mail</th><th>Double authentification</th><th>Depuis</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{q.data.map((a) => <tr key={a.id}><td><strong>{a.email}</strong>{a.me && <><br /><span className="doux">Toi</span></>}{a.invited && <><br /><span className="doux">{a.invited === 'pending' ? 'N’a pas encore ouvert son lien' : 'Lien expiré'}</span></>}</td><td>{a.twoFactor ? 'Active' : 'Inactive'}</td><td>{stamp(a.createdAt, false)}</td>
            <td className="adm-actions">{a.invited && <Button short look="creux" disabled={again.isPending} onClick={() => again.mutate(a)}>Nouveau lien</Button>}{!a.me && <Button short look="danger" onClick={() => setAsked({ what: 'remove', who: a })}>Retirer</Button>}</td></tr>)}</tbody></table></div>}</section>
      <Dialog open={!!asked} onClose={close} title={asked ? TITLES[asked.what] : ''}>
        {asked?.what === 'email' && <form className="pile" onSubmit={submit('/admin/email', 'Adresse changée')}><Field label="Nouvelle adresse" name="email" type="email" required maxLength={200} autoComplete="email" autoFocus /><Current />{buttons('Changer')}</form>}
        {asked?.what === 'password' && <form className="pile" onSubmit={submit('/admin/mot-de-passe', 'Mot de passe changé')}><Current /><Field label="Nouveau mot de passe" name="password" type="password" required minLength={10} autoComplete="new-password" hint="10 caractères au moins. Tes autres appareils seront déconnectés." />{buttons('Changer')}</form>}
        {asked?.what === '2fa' && <TwoFactor onDone={close} />}
        {asked?.what === 'stop' && <form className="pile" onSubmit={submit('/admin/2fa/arret', 'Double authentification arrêtée')}><p>Ton mot de passe suffira de nouveau pour entrer. Tes codes de secours ne marcheront plus.</p><Current /><Field label="Code à 6 chiffres" name="code" required maxLength={40} autoComplete="one-time-code" autoCapitalize="none" hint="Ou un code de secours." />{buttons('Arrêter')}</form>}
        {asked?.what === 'add' && <form className="pile" onSubmit={(e) => add.mutate(values(e))}><p>La personne reçoit un lien valable 48 h pour choisir son mot de passe. Elle pourra tout faire ici, comme toi.</p><Field label="Son e-mail" name="email" type="email" required maxLength={200} autoComplete="off" autoFocus /><Current />{buttons('Ajouter', add.isPending)}</form>}
        {asked?.what === 'remove' && <form className="pile" onSubmit={submit(`/admin/admins/${asked.who.id}/retrait`, 'Accès retiré')}><p>{asked.who.email} est déconnecté tout de suite et ne pourra plus entrer ici.</p><Current />{buttons('Retirer')}</form>}
        {asked?.what === 'link' && <><p>Un e-mail part vers {asked.email}. Si rien n’arrive, envoie ce lien toi-même : il marche une seule fois, pendant 48 h.</p><p className="adm-lien">{asked.url}</p><div className="adm-boutons"><Button look="creux" onClick={() => void copy(asked.url, 'Lien copié')}>Copier le lien</Button><Button onClick={close}>Fermer</Button></div></>}
      </Dialog>
    </Page>
  )
}
