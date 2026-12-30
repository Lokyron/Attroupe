import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { NotificationKind, NotificationPrefs } from '../../../../shared/api.ts'
import { api, useGet, useMyself, useSend } from '../../lib/api.ts'
import { Block, Button, Failed, Loading, Row, Screen, Section, Segmented, Sheet, Switch } from '../../ui/kit.tsx'
import { toast } from '../../ui/toast.tsx'
import { GroupDot } from './parts.tsx'
import { currentSubscription } from './Profile.tsx'

type Mode = NotificationPrefs['global']['emailMode']
const MODES: { value: Mode; label: string }[] = [{ value: 'instant', label: 'Aussitôt' }, { value: 'daily', label: 'Un par jour' }, { value: 'off', label: 'Aucun' }]
const KINDS: Record<NotificationKind, string> = {
  invitation_received: 'Invitations', member_joined: 'Arrivées dans le groupe', event_created: 'Nouveaux événements', event_updated: 'Événements modifiés', event_cancelled: 'Événements annulés',
  attendance_changed: 'Réponses de présence', poll_created: 'Nouveaux sondages', poll_converted: 'Dates retenues', list_changed: 'Listes modifiées',
  task_assigned: 'Tâches confiées ou terminées', message_posted: 'Messages de groupe', direct_message_posted: 'Messages privés', reaction_added: 'Réactions',
  expense_created: 'Dépenses', settlement_created: 'Remboursements', photos_added: 'Photos ajoutées', ticket_updated: 'Réponses à tes suggestions',
}
function Choices({ mode, muted, change }: { mode: Mode; muted: NotificationKind[]; change: (p: { emailMode?: Mode; mutedKinds?: NotificationKind[] }) => void }) {
  return <div className="pile">
    <h3>E-mails</h3>
    <Segmented label="E-mails" value={mode} onChange={(emailMode) => change({ emailMode })} options={MODES} />
    <h3>Ce qui te prévient</h3>
    <div className="bloc gr-genres">{(Object.keys(KINDS) as NotificationKind[]).map((k) => <Switch key={k} label={KINDS[k]} checked={!muted.includes(k)} onChange={(on) => change({ mutedKinds: on ? muted.filter((m) => m !== k) : [...muted, k] })} />)}</div>
  </div>
}
const decode = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

function Push() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const server = useGet<{ key: string; devices: number }>('/moi/push/cle')
  const sub = useQuery({ queryKey: ['push-ici'], queryFn: async () => !!(await currentSubscription()), enabled: supported })
  const on = useSend(async () => {
    if (await window.Notification.requestPermission() !== 'granted') throw new Error('refus')
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg) throw new Error('absent')
    const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(server.data!.key) })
    await api('POST', '/moi/push/abonnement', s.toJSON()).catch(async (e) => { await s.unsubscribe(); toast(e.message, { bad: true }); throw e })
    toast('Notifications activées')
  }, { refreshes: ['/moi/push'], onSuccess: () => void sub.refetch() })
  const off = useSend(async () => { const s = await currentSubscription(); if (!s) return; await api('DELETE', '/moi/push/abonnement', s.toJSON()); await s.unsubscribe() },
    { done: 'Notifications coupées', refreshes: ['/moi/push'], onSuccess: () => void sub.refetch() })
  const test = useSend(() => api('POST', '/moi/push/test'), { done: 'Essai envoyé', refreshes: ['/moi/push'] })
  // Les erreurs du navigateur n'ont pas de message lisible : on les traduit ici.
  const activate = () => on.mutate(undefined, { onError: (e) => { if (!('status' in e)) toast((e as Error).message === 'refus' ? 'Autorise les notifications dans les réglages du téléphone, puis réessaie.' : 'Ce navigateur n’a pas pu activer les notifications.', { bad: true }) } })
  return (
    <Section title="Sur ce téléphone">
      <div className="pile">
        {ios && !installed ? <p className="gr-creux">Sur iPhone, ajoute d’abord Attroupe à l’écran d’accueil : touche Partager dans Safari, puis « Sur l’écran d’accueil ». Ouvre ensuite l’app depuis son icône et reviens ici.</p>
          : !supported ? <p className="gr-creux">Ce navigateur ne sait pas recevoir de notifications.</p>
            : sub.data ? <><Button wide look="creux" busy={test.isPending} onClick={() => test.mutate()}>Envoyer un essai</Button><Button wide look="danger" busy={off.isPending} onClick={() => off.mutate()}>Couper sur ce téléphone</Button></>
              : <><p className="doux petit">Reçois les nouvelles même quand l’app est fermée.</p><Button wide busy={on.isPending} disabled={!server.data} onClick={activate}>Activer les notifications</Button></>}
      </div>
    </Section>
  )
}
export function PrefsScreen() {
  const me = useMyself(); const q = useGet<NotificationPrefs>('/moi/preferences-notifications'); const [picked, setPicked] = useState<string | null>(null)
  const put = useSend((v: { groupId: string; emailMode?: Mode | null; mutedKinds?: NotificationKind[] | null }) => api('PUT', '/moi/preferences-notifications', v), { refreshes: ['/moi/preferences-notifications'] })
  const reset = useSend((g: string) => api('DELETE', `/moi/preferences-notifications/${g}`), { done: 'Réglage général repris', refreshes: ['/moi/preferences-notifications'] })
  const prefs = q.data
  const own = (g: string) => prefs?.groups.find((p) => p.groupId === g && (p.emailMode !== null || p.mutedKinds !== null))
  const group = me.groups.find((g) => g.id === picked); const mine = picked ? own(picked) : undefined
  return (
    <Screen title="Notifications" back="/moi">
      <div className="pile-l">
        <Push />
        {me.emailService === 'off' && <p className="marge gr-creux">L’envoi d’e-mails n’est pas en service sur ce serveur.</p>}
        {q.isPending ? <Loading /> : !prefs ? <Failed error={q.error!} retry={() => void q.refetch()} /> : <>
          <Section title="Réglage général"><Choices mode={prefs.global.emailMode} muted={prefs.global.mutedKinds} change={(p) => put.mutate({ groupId: '*', ...p })} /></Section>
          {me.groups.length > 0 && <Section title="Groupe par groupe"><Block>{me.groups.map((g) => <Row key={g.id} onClick={() => setPicked(g.id)} chevron icon={<GroupDot group={g} size={40} />} title={g.name} detail={own(g.id) ? 'Réglage à part' : 'Suit le réglage général'} />)}</Block></Section>}
        </>}
      </div>
      <Sheet open={!!group} onClose={() => setPicked(null)} title={group?.name ?? ''}>
        {group && prefs && <div className="pile">
          <Block><Switch label="Suit le réglage général" checked={!mine} onChange={(follow) => follow ? reset.mutate(group.id) : put.mutate({ groupId: group.id, emailMode: prefs.global.emailMode, mutedKinds: prefs.global.mutedKinds })} /></Block>
          {mine && <Choices mode={mine.emailMode ?? prefs.global.emailMode} muted={mine.mutedKinds ?? prefs.global.mutedKinds} change={(p) => put.mutate({ groupId: group.id, ...p })} />}
        </div>}
      </Sheet>
    </Screen>
  )
}
