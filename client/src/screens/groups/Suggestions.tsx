import { Bug, Lightbulb, PaperPlaneRight, PencilSimple, Plus } from '@phosphor-icons/react'
import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { Ticket, TicketDetail, TicketKind } from '../../../../shared/api.ts'
import { api, useGet, useSend } from '../../lib/api.ts'
import { ago } from '../../lib/format.ts'
import { KIND_LABEL, STATUS_LABEL } from '../../lib/suggestions-libelles.ts'
import { Area, Block, Button, Empty, Failed, Field, IconButton, Loading, Row, Screen, Segmented, Sheet } from '../../ui/kit.tsx'

const ICONS = { idea: Lightbulb, change: PencilSimple, bug: Bug }
const HINT: Record<TicketKind, string> = { idea: 'Ce qui manque, et à quoi ça te servirait.', change: 'Ce qui existe déjà, et ce que tu changerais.', bug: 'Ce que tu faisais, et ce qui s’est passé.' }

function NewSuggestion({ onDone }: { onDone: (t: TicketDetail) => void }) {
  const [kind, setKind] = useState<TicketKind>('idea'); const [title, setTitle] = useState(''); const [body, setBody] = useState('')
  const send = useSend(() => api<TicketDetail>('POST', '/moi/suggestions', { kind, title: title.trim(), body: body.trim() }), { done: 'Suggestion envoyée', refreshes: ['/moi/suggestions'], onSuccess: onDone })
  return <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate() }}>
    <Segmented label="Type" value={kind} onChange={setKind} options={(Object.keys(KIND_LABEL) as TicketKind[]).map((value) => ({ value, label: KIND_LABEL[value] }))} />
    <Field label="En quelques mots" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required enterKeyHint="next" />
    <Area label="Explique" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={5} required hint={HINT[kind]} />
    <Button wide type="submit" busy={send.isPending} disabled={!title.trim() || !body.trim()}>Envoyer</Button>
  </form>
}
export function SuggestionsScreen() {
  const q = useGet<Ticket[]>('/moi/suggestions'); const nav = useNavigate(); const [adding, setAdding] = useState(false)
  return (
    <Screen title="Suggestions" back="/moi" actions={<IconButton label="Nouvelle suggestion" onClick={() => setAdding(true)}><Plus size={26} weight="bold" /></IconButton>}>
      {q.isPending ? <Loading /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !q.data.length ? <Empty title="Une idée pour Attroupe ?" text="Propose une nouveauté, un changement, ou signale un problème. La personne qui gère Attroupe te répond ici." action={<Button onClick={() => setAdding(true)}>Écrire une suggestion</Button>} />
        : <div className="marge"><Block>{q.data.map((t) => { const Icon = ICONS[t.kind]; return <Row key={t.id} to={`/moi/suggestions/${t.id}`} icon={<Icon size={24} />} title={t.title} detail={`${STATUS_LABEL[t.status]}, ${ago(t.updatedAt)}`} /> })}</Block></div>}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Nouvelle suggestion"><NewSuggestion onDone={(t) => { setAdding(false); nav(`/moi/suggestions/${t.id}`) }} /></Sheet>
    </Screen>
  )
}
export function SuggestionScreen() {
  const id = useParams().id!; const q = useGet<TicketDetail>(`/moi/suggestions/${id}`); const [text, setText] = useState('')
  const send = useSend(() => api('POST', `/moi/suggestions/${id}/reponses`, { body: text.trim() }), { refreshes: ['/moi/suggestions'], onSuccess: () => setText('') })
  const t = q.data
  return (
    <Screen title="Suggestion" back="/moi/suggestions" footer={t && <form className="ligne" onSubmit={(e: FormEvent) => { e.preventDefault(); if (text.trim()) send.mutate() }}>
      <input className="saisie" aria-label="Ajouter une précision" placeholder="Ajouter une précision" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} enterKeyHint="send" />
      <IconButton type="submit" label="Envoyer" disabled={!text.trim() || send.isPending}><PaperPlaneRight size={25} weight="fill" /></IconButton></form>}>
      {q.isPending ? <Loading /> : !t ? <Failed error={q.error!} retry={() => void q.refetch()} /> : <div className="pile-l marge">
        <div className="pile"><h2>{t.title}</h2><p className="doux">{KIND_LABEL[t.kind]}, {STATUS_LABEL[t.status].toLowerCase()}</p><p className="gr-texte">{t.body}</p></div>
        {t.thread.length > 0 && <ul className="pile">{t.thread.map((r) => <li key={r.id} className={`gr-reponse${r.fromAdmin ? ' admin' : ''}`}><p className="petit doux">{r.fromAdmin ? 'Attroupe' : 'Toi'}, {ago(r.createdAt)}</p><p className="gr-texte">{r.body}</p></li>)}</ul>}
      </div>}
    </Screen>
  )
}
