import { useQuery } from '@tanstack/react-query'
import { Copy, ShareNetwork } from '@phosphor-icons/react'
import QRCode from 'qrcode'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Conversation, Group, InvitationSent, Member, Role } from '../../../../shared/api.ts'
import { api, useGet, useGroup, useMyself, useSend } from '../../lib/api.ts'
import { dayLabel, plural } from '../../lib/format.ts'
import { Area, Block, Button, Confirm, Failed, Field, Loading, Row, Screen, Section, Segmented, Sheet, Switch } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'
import { toast } from '../../ui/toast.tsx'
import './groups.css'

const birthday = (d: string) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))

function LinkShare({ url, name }: { url: string; name: string }) {
  const qr = useQuery({ queryKey: ['qr', url], queryFn: () => QRCode.toDataURL(url, { width: 480, margin: 2 }), staleTime: Infinity })
  const copy = () => navigator.clipboard?.writeText(url).then(() => toast('Lien copié'), () => toast('Copie impossible. Sélectionne le lien à la main.', { bad: true }))
  const share = () => void navigator.share({ title: 'Attroupe', text: `Rejoins ${name} sur Attroupe`, url }).catch(() => {})
  return (
    <div className="pile gr-centre">
      {qr.data && <img className="gr-qr" src={qr.data} alt={`Code QR pour rejoindre ${name}`} />}
      <p className="doux petit gr-url">{url}</p>
      {'share' in navigator && <Button wide onClick={share}><ShareNetwork size={20} weight="bold" />Partager le lien</Button>}
      <Button wide look="creux" onClick={copy}><Copy size={20} weight="bold" />Copier le lien</Button>
    </div>
  )
}
function Invite({ group, open, onClose }: { group: Group; open: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<'link' | 'emails' | 'username'>('link'); const [admin, setAdmin] = useState(false)
  const [emails, setEmails] = useState(''); const [username, setUsername] = useState(''); const [url, setUrl] = useState<string | null>(null)
  const role: Role = admin ? 'admin' : 'member'
  const list = emails.split(/[\s,;]+/).filter(Boolean)
  const send = useSend(() => api<InvitationSent>('POST', `/groupes/${group.id}/invitations`, mode === 'link' ? { link: true, role } : mode === 'emails' ? { emails: list, role } : { username: username.trim(), role }), {
    done: mode === 'link' ? 'Lien créé' : 'Invitation envoyée', refreshes: [`/groupes/${group.id}/invitations`],
    onSuccess: (r) => { if (mode === 'link') setUrl(r.url); else { setEmails(''); setUsername('') } },
  })
  return (
    <Sheet open={open} onClose={onClose} title="Inviter">
      <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate() }}>
        <Segmented label="Façon d'inviter" value={mode} onChange={setMode} options={[{ value: 'link', label: 'Lien' }, { value: 'emails', label: 'E-mails' }, { value: 'username', label: 'Pseudo' }]} />
        {mode === 'emails' && <Area label="Adresses" value={emails} onChange={(e) => setEmails(e.target.value)} inputMode="email" autoCapitalize="none" hint={list.length > 20 ? '20 adresses au plus à la fois.' : 'Sépare-les par un espace ou une virgule.'} />}
        {mode === 'username' && <Field label="Son pseudo" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} enterKeyHint="send" />}
        {mode === 'link' && url ? <LinkShare url={url} name={group.name} /> : <>
          <Block><Switch label="Avec les droits d'admin" checked={admin} onChange={setAdmin} /></Block>
          {mode === 'link' && <p className="doux petit">Toute personne qui a le lien pourra s'en servir pour te rejoindre.</p>}
          <Button wide type="submit" busy={send.isPending} disabled={mode === 'emails' ? !list.length || list.length > 20 : mode === 'username' && !username.trim()}>{mode === 'link' ? 'Créer un lien' : 'Envoyer l’invitation'}</Button>
        </>}
      </form>
    </Sheet>
  )
}
function Pending({ group }: { group: Group }) {
  const q = useGet<InvitationSent[]>(`/groupes/${group.id}/invitations`); const [shown, setShown] = useState<InvitationSent | null>(null)
  const revoke = useSend((id: string) => api('DELETE', `/groupes/${group.id}/invitations/${id}`), { done: 'Invitation révoquée', onSuccess: () => setShown(null) })
  const list = q.data?.filter((i) => i.status === 'pending') ?? []
  if (!list.length) return null
  const name = (i: InvitationSent) => i.kind === 'link' ? 'Lien partageable' : i.target ?? 'Invitation'
  return (
    <Section title="En attente">
      <Block>{list.map((i) => <Row key={i.id} onClick={() => setShown(i)} chevron title={name(i)} detail={`Expire le ${dayLabel(i.expiresAt, true).toLowerCase()}`} />)}</Block>
      <Sheet open={!!shown} onClose={() => setShown(null)} title={shown ? name(shown) : ''}>
        {shown && <div className="pile">{shown.url && <LinkShare url={shown.url} name={group.name} />}<Button wide look="danger" busy={revoke.isPending} onClick={() => revoke.mutate(shown.id)}>Révoquer l’invitation</Button></div>}
      </Sheet>
    </Section>
  )
}
function MemberSheet({ group, member, onClose }: { group: Group; member: Member | null; onClose: () => void }) {
  const me = useMyself(); const nav = useNavigate(); const [removing, setRemoving] = useState(false)
  const write = useSend(() => api<Conversation>('POST', '/moi/conversations/direct', { userId: member!.userId }), { onSuccess: (c) => nav(`/messages/d/${c.id}`) })
  const setRole = useSend((role: Role) => api('PATCH', `/groupes/${group.id}/membres/${member!.id}`, { role }), { done: 'Rôle changé', onSuccess: onClose })
  const remove = useSend(() => api('DELETE', `/groupes/${group.id}/membres/${member!.id}`), { done: 'Membre retiré', onSuccess: () => { setRemoving(false); onClose() } })
  const mine = member?.userId === me.id; const admin = group.myRole === 'admin' && member?.status === 'active' && !mine
  return <>
    <Sheet open={!!member && !removing} onClose={onClose} title={member?.displayName ?? ''}>
      {member && <div className="pile">
        <div className="ligne"><Avatar person={member} size={72} /><p className="doux">{member.status !== 'active' ? 'Ne fait plus partie du groupe' : member.role === 'admin' ? 'Admin du groupe' : 'Membre'}{member.birthday && <><br />Anniversaire le {birthday(member.birthday)}</>}</p></div>
        {mine ? <Link className="btn large" to="/moi">Voir mon compte</Link> : member.status === 'active' && <Button wide busy={write.isPending} onClick={() => write.mutate()}>Écrire en privé</Button>}
        {admin && <><Button wide look="creux" busy={setRole.isPending} onClick={() => setRole.mutate(member.role === 'admin' ? 'member' : 'admin')}>{member.role === 'admin' ? 'Retirer les droits d’admin' : 'Nommer admin'}</Button>
          <Button wide look="danger" onClick={() => setRemoving(true)}>Retirer du groupe</Button></>}
      </div>}
    </Sheet>
    <Confirm open={removing} onClose={() => setRemoving(false)} title={`Retirer ${member?.displayName ?? ''}`} text="Cette personne n’aura plus accès au groupe. Ce qu’elle a fait reste dans l’historique." action="Retirer du groupe" busy={remove.isPending} onConfirm={() => remove.mutate()} />
  </>
}
export function MembersScreen() {
  const { g = '' } = useParams(); const q = useGroup(g); const [params, setParams] = useSearchParams(); const [picked, setPicked] = useState<string | null>(null)
  const group = q.data; const admin = group?.myRole === 'admin'
  const invite = (v: boolean) => setParams(v ? { inviter: '' } : {}, { replace: true })
  const active = group?.members.filter((m) => m.status === 'active') ?? []; const gone = group?.members.filter((m) => m.status !== 'active') ?? []
  const row = (m: Member) => <Row key={m.id} onClick={() => setPicked(m.id)} icon={<Avatar person={m} size={46} />} title={m.displayName} detail={m.status !== 'active' ? (m.status === 'left' ? 'A quitté le groupe' : 'Retiré du groupe') : m.role === 'admin' ? 'Admin' : undefined} />
  return (
    <Screen title="La bande" back={`/g/${g}`} footer={admin && <Button wide onClick={() => invite(true)}>Inviter quelqu’un</Button>}>
      {!group ? (q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading />) : <div className="pile-l">
        <Section title={plural(active.length, 'membre')}><Block>{active.map(row)}</Block></Section>
        {admin && <Pending group={group} />}
        {gone.length > 0 && <Section title="Anciens"><Block>{gone.map(row)}</Block></Section>}
        <MemberSheet group={group} member={group.members.find((m) => m.id === picked) ?? null} onClose={() => setPicked(null)} />
        {admin && <Invite group={group} open={params.has('inviter')} onClose={() => invite(false)} />}
      </div>}
    </Screen>
  )
}
