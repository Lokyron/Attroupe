import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { GroupSummary, InvitationPreview } from '../../../../shared/api.ts'
import { api, useMe, useSend, type ApiFailure } from '../../lib/api.ts'
import { plural } from '../../lib/format.ts'
import { Button, Failed, Loading } from '../../ui/kit.tsx'
import { sirop } from '../../ui/people.tsx'
import { dropInvite, GuestScreen, keepInvite, pendingInvite, useHashToken } from './common.tsx'

export function Verify() {
  const token = useHashToken(); const me = useMe().data; const [done, setDone] = useState(false)
  const send = useSend(() => api('POST', '/auth/email/verification', { token }), { onSuccess: () => setDone(true) })
  return (
    <GuestScreen title="Ton adresse" back={me ? '/' : '/bienvenue'} footer={!done && token ? <Button wide busy={send.isPending} onClick={() => send.mutate()}>Confirmer mon adresse</Button> : undefined}>
      <h2>{done ? 'Adresse confirmée' : token ? 'Encore un geste' : 'Lien incomplet'}</h2>
      <p className="doux">{done ? 'Tout est en ordre.' : token ? 'Confirme que cette adresse est bien la tienne.' : 'Ouvre à nouveau le lien reçu par e-mail.'}</p>
      {(done || !token) && <Link className="gst-lien" to={me ? '/' : '/connexion'}>{me ? "Revenir à l'accueil" : 'Me connecter'}</Link>}
    </GuestScreen>
  )
}
export function Invitation() {
  const fresh = useHashToken(); const me = useMe().data; const nav = useNavigate()
  const [token] = useState(() => fresh || pendingInvite())
  useEffect(() => { if (fresh) keepInvite(fresh) }, [fresh])
  const preview = useQuery<InvitationPreview, ApiFailure>({ queryKey: ['apercu-invitation', token], queryFn: () => api('POST', '/invitations/apercu', { token }), enabled: !!token, retry: false, staleTime: Infinity })
  const dead = preview.error?.status === 410
  useEffect(() => { if (dead) dropInvite() }, [dead])
  const join = useSend(() => api<GroupSummary>('POST', '/invitations/acceptation', { token }), {
    refreshes: ['/moi'], onSuccess: (g) => { dropInvite(); nav(`/g/${g.id}`, { replace: true }) },
  })
  const later = () => { dropInvite(); nav(me ? '/' : '/bienvenue', { replace: true }) }
  const p = preview.data
  const footer = !p ? undefined : me
    ? <div className="pile"><Button wide busy={join.isPending} onClick={() => join.mutate()}>Rejoindre le groupe</Button><Button wide look="creux" onClick={later}>Pas maintenant</Button></div>
    : <div className="pile"><Button wide onClick={() => nav('/inscription')}>Créer mon compte</Button><Button wide look="creux" onClick={() => nav('/connexion')}>J'ai déjà un compte</Button></div>
  return (
    <GuestScreen title="Invitation" back={me ? '/' : '/bienvenue'} footer={footer}>
      {!token ? <><h2>Lien incomplet</h2><p className="doux">Ouvre à nouveau le lien qu'on t'a envoyé.</p></>
        : preview.isPending ? <Loading rows={1} height={220} />
          : preview.isError ? <Failed error={preview.error} retry={dead ? undefined : () => void preview.refetch()} />
            : <>
              <h2>{p!.invitedBy} t'invite</h2>
              <div className="sirop gst-invite" style={sirop(p!.groupColor)}>
                {p!.groupEmoji && <span className="gst-emoji" aria-hidden="true">{p!.groupEmoji}</span>}
                <h3 style={{ fontSize: 30 }}>{p!.groupName}</h3>
                <p>{plural(p!.memberCount, 'personne')} dans la bande</p>
              </div>
            </>}
    </GuestScreen>
  )
}
