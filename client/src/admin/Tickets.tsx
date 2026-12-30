import { CheckCircle, CircleDashed, CircleHalf, Prohibit } from '@phosphor-icons/react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { AdminTicket, AdminTicketDetail, TicketStatus } from '../../../shared/api.ts'
import { api, useGet, useSend } from '../lib/api.ts'
import { KIND_LABEL, STATUS_LABEL } from '../lib/suggestions-libelles.ts'
import { Area, Button } from '../ui/kit.tsx'
import { Choice, Page, Problem, stamp, Wait } from './parts.tsx'

const ICON = { new: CircleDashed, doing: CircleHalf, done: CheckCircle, declined: Prohibit }
const State = ({ status }: { status: TicketStatus }) => { const I = ICON[status]; return <span className="adm-etat"><I size={18} weight={status === 'done' ? 'fill' : 'bold'} />{STATUS_LABEL[status]}</span> }
const STATES = (Object.keys(STATUS_LABEL) as TicketStatus[]).map((value) => ({ value, label: STATUS_LABEL[value] }))

function Detail({ id }: { id: string }) {
  const q = useGet<AdminTicketDetail>(`/admin/demandes/${id}`), t = q.data; const [text, setText] = useState(''); const [note, setNote] = useState('')
  useEffect(() => setNote(t?.note ?? ''), [t?.id, t?.note])
  const change = useSend((b: { status?: TicketStatus; note?: string | null }) => api('PATCH', `/admin/demandes/${id}`, b), { refreshes: ['/admin'], done: 'Enregistré' })
  const send = useSend(() => api('POST', `/admin/demandes/${id}/reponses`, { body: text.trim() }), { refreshes: ['/admin'], done: 'Réponse envoyée', onSuccess: () => setText('') })
  if (q.isPending) return <Wait />
  if (!t) return <Problem error={q.error!} retry={() => void q.refetch()} />
  return <article className="adm-demande">
    <header><h2>{t.title}</h2><p className="doux">{KIND_LABEL[t.kind]} de {t.author}, le {stamp(t.createdAt)}</p></header>
    <Choice label="Statut" value={t.status} onChange={(status) => change.mutate({ status })} options={STATES} />
    <p className="adm-texte">{t.body}</p>
    {t.thread.length > 0 && <ul>{t.thread.map((r) => <li key={r.id} data-admin={r.fromAdmin || undefined}><p className="doux petit">{r.fromAdmin ? 'Toi' : t.author}, {stamp(r.createdAt)}</p><p className="adm-texte">{r.body}</p></li>)}</ul>}
    <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate() }}><Area label={`Répondre à ${t.author}`} rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} hint="La personne reçoit une notification." /><div><Button short type="submit" busy={send.isPending} disabled={!text.trim()}>Envoyer la réponse</Button></div></form>
    <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); change.mutate({ note: note.trim() || null }) }}><Area label="Note privée" rows={2} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} hint="Visible seulement ici." />{note !== (t.note ?? '') && <div><Button short look="creux" type="submit" busy={change.isPending}>Enregistrer la note</Button></div>}</form>
  </article>
}
type Filter = 'ouvertes' | 'toutes' | TicketStatus
export function Tickets() {
  const q = useGet<AdminTicket[]>('/admin/demandes'), id = useParams().id; const [filter, setFilter] = useState<Filter>('ouvertes')
  const keep = (t: AdminTicket, f: Filter) => f === 'toutes' || (f === 'ouvertes' ? t.status === 'new' || t.status === 'doing' : t.status === f)
  const all = q.data ?? [], rows = all.filter((t) => keep(t, filter)), count = (f: Filter) => all.filter((t) => keep(t, f)).length
  const options = ([['ouvertes', 'À traiter'], ['done', 'Faites'], ['declined', 'Non retenues'], ['toutes', 'Toutes']] as [Filter, string][]).map(([value, label]) => ({ value, label: `${label} ${count(value)}` }))
  return (
    <Page title="Demandes" actions={<Choice label="Filtre" value={filter} onChange={setFilter} options={options} />}>
      {q.isPending ? <Wait /> : q.isError ? <Problem error={q.error} retry={() => void q.refetch()} /> : <div className="adm-courrier" data-ouvert={id || undefined}>
        <nav aria-label="Demandes">{!rows.length ? <p className="doux">{all.length ? 'Aucune demande ici.' : 'Aucune demande pour l’instant. Elles arrivent depuis « Suggestions », dans Mon compte.'}</p>
          : rows.map((t) => <Link key={t.id} to={`/admin/demandes/${t.id}`} aria-current={t.id === id ? 'page' : undefined}><strong>{t.title}</strong><span className="doux">{t.author}, {stamp(t.updatedAt, false)}</span><span><State status={t.status} />{t.waiting && t.status !== 'new' && <b>Attend ta réponse</b>}</span></Link>)}</nav>
        <div>{id ? <><Link className="adm-retour" to="/admin/demandes">Toutes les demandes</Link><Detail key={id} id={id} /></> : rows.length > 0 && <p className="doux">Choisis une demande pour la lire.</p>}</div>
      </div>}
    </Page>
  )
}
