import { useState, type FormEvent } from 'react'
import type { Session } from '../../../../shared/api.ts'
import { api, useGet, useMyself, useSend } from '../../lib/api.ts'
import { ago } from '../../lib/format.ts'
import { Block, Button, Failed, Field, Loading, Row, Screen, Section } from '../../ui/kit.tsx'

export function SecurityScreen() {
  const me = useMyself(); const [current, setCurrent] = useState(''); const [password, setPassword] = useState('')
  const q = useGet<Session[]>('/moi/sessions')
  const change = useSend(() => api('POST', '/moi/mot-de-passe', { current, password }), { done: 'Mot de passe changé', onSuccess: () => { setCurrent(''); setPassword('') } })
  const close = useSend((id: string) => api('DELETE', `/moi/sessions/${id}`), { done: 'Appareil déconnecté', refreshes: ['/moi/sessions'] })
  const others = useSend(() => api('DELETE', '/moi/sessions'), { done: 'Autres appareils déconnectés', refreshes: ['/moi/sessions'] })
  return (
    <Screen title="Sécurité" back="/moi">
      <div className="pile-l">
        <Section title="Mot de passe">
          <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); change.mutate() }}>
            <input type="text" className="sr" autoComplete="username" value={me.username} readOnly tabIndex={-1} aria-hidden="true" />
            <Field label="Mot de passe actuel" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" enterKeyHint="next" />
            <Field label="Nouveau mot de passe" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} autoComplete="new-password" enterKeyHint="done" hint="10 caractères au moins. Les autres appareils seront déconnectés." />
            <Button wide type="submit" busy={change.isPending} disabled={!current || password.length < 10}>Changer le mot de passe</Button>
          </form>
        </Section>
        <Section title="Appareils connectés">
          {q.isPending ? <Loading rows={2} /> : !q.data ? <Failed error={q.error!} retry={() => void q.refetch()} /> : <div className="pile">
            <Block>{q.data.map((s) => <Row key={s.id} title={s.label} detail={s.current ? 'Ce téléphone' : `Vu ${ago(s.lastSeenAt).toLowerCase()}`}
              end={!s.current && <Button short look="danger" busy={close.isPending && close.variables === s.id} onClick={() => close.mutate(s.id)}>Déconnecter</Button>} />)}</Block>
            {q.data.length > 1 && <Button wide look="creux" busy={others.isPending} onClick={() => others.mutate()}>Déconnecter tous les autres</Button>}
          </div>}
        </Section>
      </div>
    </Screen>
  )
}
