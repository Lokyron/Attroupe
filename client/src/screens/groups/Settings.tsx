import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { Group, ImmichState } from '../../../../shared/api.ts'
import { api, queryClient, useGet, useGroup, useSend } from '../../lib/api.ts'
import { Block, Button, Confirm, Failed, Field, Loading, Row, Screen, Section } from '../../ui/kit.tsx'
import { CurrencySelect, SiropPicker } from './parts.tsx'

function Identity({ group }: { group: Group }) {
  const [name, setName] = useState(group.name); const [emoji, setEmoji] = useState(group.emoji ?? ''); const [color, setColor] = useState(group.color); const [currency, setCurrency] = useState(group.currency)
  const save = useSend(() => api('PATCH', `/groupes/${group.id}`, { name: name.trim(), emoji: emoji.trim() || null, color, currency }), { done: 'Groupe enregistré' })
  const cover = useSend((file: File | null) => { if (!file) return api('DELETE', `/groupes/${group.id}/couverture`); const body = new FormData(); body.append('file', file); return api('PUT', `/groupes/${group.id}/couverture`, body) }, { done: 'Couverture mise à jour' })
  const dirty = name.trim() !== group.name || emoji.trim() !== (group.emoji ?? '') || color !== group.color || currency !== group.currency
  return <>
    <form className="pile marge" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate() }}>
      <Field label="Nom" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} enterKeyHint="done" />
      <Field label="Emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={8} />
      <SiropPicker value={color} onChange={setColor} />
      <CurrencySelect value={currency} onChange={setCurrency} />
      {dirty && <Button wide type="submit" busy={save.isPending} disabled={!name.trim()}>Enregistrer</Button>}
    </form>
    <Section title="Couverture">
      <div className="pile">
        {group.coverUrl && <img className="gr-apercu" src={group.coverUrl} alt="Couverture actuelle" />}
        <label className="btn creux large gr-fichier">{cover.isPending ? 'Envoi en cours' : group.coverUrl ? 'Changer la photo' : 'Choisir une photo'}
          <input type="file" accept="image/*" className="sr" disabled={cover.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) cover.mutate(f); e.target.value = '' }} /></label>
        {group.coverUrl && <Button wide look="danger" onClick={() => cover.mutate(null)}>Enlever la couverture</Button>}
      </div>
    </Section>
  </>
}
function Immich({ g }: { g: string }) {
  const q = useGet<ImmichState>(`/groupes/${g}/immich`); const [url, setUrl] = useState(''); const [apiKey, setKey] = useState('')
  const connect = useSend(() => api('PUT', `/groupes/${g}/immich`, { url: url.trim(), apiKey: apiKey.trim() }), { done: 'Immich connecté', onSuccess: () => { setUrl(''); setKey('') } })
  const cut = useSend(() => api('DELETE', `/groupes/${g}/immich`), { done: 'Immich déconnecté' })
  return (
    <Section title="Immich">
      {q.data?.connected ? <div className="pile">
        <Block><Row title={q.data.url ?? 'Connecté'} detail={q.data.status === 'error' ? 'Le serveur ne répond pas' : 'Les photos sont reliées'} /></Block>
        <Button wide look="creux" busy={cut.isPending} onClick={() => cut.mutate()}>Déconnecter Immich</Button>
      </div> : <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); connect.mutate() }}>
        <p className="doux petit">Si tu as ton propre serveur de photos Immich, le groupe peut s’y relier.</p>
        <Field label="Adresse du serveur" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} required autoCapitalize="none" />
        <Field label="Clé d’API" type="password" value={apiKey} onChange={(e) => setKey(e.target.value)} required autoComplete="off" />
        <Button wide look="creux" type="submit" busy={connect.isPending}>Connecter Immich</Button>
      </form>}
    </Section>
  )
}
export function SettingsScreen() {
  const { g = '' } = useParams(); const q = useGroup(g); const nav = useNavigate(); const [ask, setAsk] = useState<'quit' | 'delete' | null>(null)
  const out = () => { queryClient.removeQueries({ queryKey: ['groupes', g] }); nav('/groupes', { replace: true }) }
  const quit = useSend(() => api('POST', `/groupes/${g}/depart`), { done: 'Tu as quitté le groupe', refreshes: ['/moi'], onSuccess: out })
  const del = useSend(() => api('DELETE', `/groupes/${g}`), { done: 'Groupe supprimé', refreshes: ['/moi'], onSuccess: out })
  const group = q.data; const admin = group?.myRole === 'admin'
  return (
    <Screen title="Réglages du groupe" back={`/g/${g}`}>
      {!group ? (q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading />) : <div className="pile-l">
        {admin && <><Identity key={group.id} group={group} /><Immich g={g} /></>}
        <div className="marge"><Block>
          <Row to={`/g/${g}/membres`} title="La bande" />
          <Row to={`/g/${g}/stats`} title="Les chiffres du groupe" />
          {admin && <><Row to={`/g/${g}/journal`} title="Journal" /><Row to={`/g/${g}/corbeille`} title="Corbeille" /></>}
        </Block></div>
        <div className="pile marge">
          <Button wide look="danger" onClick={() => setAsk('quit')}>Quitter le groupe</Button>
          {admin && <Button wide look="danger" onClick={() => setAsk('delete')}>Supprimer le groupe</Button>}
        </div>
        <Confirm open={ask === 'quit'} onClose={() => setAsk(null)} title="Quitter le groupe" text={`Tu n’auras plus accès à ${group.name}. Il faudra une nouvelle invitation pour revenir.`} action="Quitter le groupe" busy={quit.isPending} onConfirm={() => quit.mutate()} />
        <Confirm open={ask === 'delete'} onClose={() => setAsk(null)} title="Supprimer le groupe" text={`${group.name} disparaît pour tout le monde. Tu as 30 jours pour le restaurer depuis l’onglet Groupes.`} action="Supprimer le groupe" busy={del.isPending} onConfirm={() => del.mutate()} />
      </div>}
    </Screen>
  )
}
