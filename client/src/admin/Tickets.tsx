import { Archive, ArrowBendUpLeft, HourglassMedium, Plus, X } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { AdminMe, AdminPerson, AdminTicket, AdminTicketDetail } from '../../../shared/api.ts'
import { FLOW, KINDS, PRIORITIES, PRIORITY, stepLabel, stepsOf, type Priority, type TicketKind } from '../../../shared/demandes.ts'
import { api, queryClient, useGet, useSend, type ApiFailure } from '../lib/api.ts'
import { ago, plural } from '../lib/format.ts'
import { Area, Button, Field, IconButton, Select } from '../ui/kit.tsx'
import { toast } from '../ui/toast.tsx'
import { Choice, Dialog, Page, Problem, stamp, Wait } from './parts.tsx'

const KIND_OPTIONS = KINDS.map((value) => ({ value, label: FLOW[value].label })), PRIORITY_OPTIONS = PRIORITIES.map((value) => ({ value, label: PRIORITY[value] }))
const short = (email: string) => email.split('@')[0]!
const useTickets = (archives: boolean) => useQuery<AdminTicket[], ApiFailure>({ queryKey: ['admin', 'demandes', { archives }], queryFn: () => api('GET', `/admin/demandes?archives=${Number(archives)}`), refetchInterval: 15_000 })
type Change = { kind?: TicketKind; step?: string; priority?: Priority; assigneeId?: string | null; waiting?: boolean }
const Level = ({ value }: { value: Priority }) => value === 'normal' ? null : <span className="tk-niveau" data-niveau={value}>{PRIORITY[value]}</span>
const Flags = ({ t }: { t: AdminTicket }) => <>{t.unanswered && <span className="tk-marque"><ArrowBendUpLeft size={15} weight="bold" />À répondre</span>}{t.waiting && <span className="tk-marque attend"><HourglassMedium size={15} weight="bold" />Attend sa réponse</span>}</>

// ---------- Tableau : une colonne par étape, les autres fins dans la dernière
function Card({ t, open, to }: { t: AdminTicket; open: boolean; to: string }) {
  return <Link to={to} className="tk-carte" draggable aria-current={open || undefined} onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move' }}>
    <span className="tk-haut"><span>n° {t.number}</span><Level value={t.priority} /></span>
    <strong>{t.title}</strong>
    <span className="doux">{t.author ?? short(t.openedBy!)}, {ago(t.updatedAt).toLowerCase()}{t.duplicates > 0 && `, ${plural(t.duplicates, 'doublon')}`}{t.assignee && <><br />Confiée à {short(t.assignee.email)}</>}</span>
    <Flags t={t} />
  </Link>
}
function Zone({ step, label, rows, ...p }: { step: string; label: string; rows: AdminTicket[]; open?: string; link: (id: string) => string; onDrop: (id: string, step: string) => void }) {
  const [over, setOver] = useState(false)
  return <section className="tk-zone" data-dessus={over || undefined} aria-label={`${label}, ${rows.length}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={(e) => { e.preventDefault(); setOver(false); p.onDrop(e.dataTransfer.getData('text/plain'), step) }}>
    <h2>{label}<span>{rows.length}</span></h2>{rows.map((t) => <Card key={t.id} t={t} open={t.id === p.open} to={p.link(t.id)} />)}
  </section>
}
const weight = (p: Priority) => PRIORITIES.indexOf(p)
function Board({ kind, rows, open, link }: { kind: TicketKind; rows: AdminTicket[]; open?: string; link: (id: string) => string }) {
  const move = useSend((v: { id: string; step: string }) => api('PATCH', `/admin/demandes/${v.id}`, { step: v.step }), { refreshes: ['/admin'] })
  const drop = (id: string, step: string) => {
    const t = rows.find((x) => x.id === id); if (!t || t.step === step) return
    queryClient.setQueryData<AdminTicket[]>(['admin', 'demandes', { archives: false }], (l) => l?.map((x) => (x.id === id ? { ...x, step } : x)))
    move.mutate({ id, step }, { onSuccess: () => toast(`n° ${t.number} : ${stepLabel(kind, step)}`), onError: () => void queryClient.invalidateQueries({ queryKey: ['admin'] }) })
  }
  const zone = (s: { id: string; label: string }) => <Zone key={s.id} step={s.id} label={s.label} rows={rows.filter((t) => t.step === s.id).sort((a, b) => weight(a.priority) - weight(b.priority))} open={open} link={link} onDrop={drop} />
  return <div className="tk-tableau" style={{ '--colonnes': FLOW[kind].steps.length + 1 } as React.CSSProperties}>{FLOW[kind].steps.map(zone)}<div className="tk-fins">{FLOW[kind].ends.map(zone)}</div></div>
}

// ---------- Liste
function List({ rows, open, link }: { rows: AdminTicket[]; open?: string; link: (id: string) => string }) {
  if (!rows.length) return <p className="doux">Aucune demande ici.</p>
  return <div className="adm-table"><table className="tk-liste"><thead><tr><th>N°</th><th>Demande</th><th>Type</th><th>Étape</th><th>Priorité</th><th>Confiée à</th><th>Dernier mouvement</th></tr></thead>
    <tbody>{rows.map((t) => <tr key={t.id} aria-current={t.id === open || undefined}><td className="num">{t.number}</td><td><Link to={link(t.id)}><strong>{t.title}</strong></Link><br /><span className="doux">{t.author ?? short(t.openedBy!)}{t.duplicateOf && `, rattachée au n° ${t.duplicateOf}`}</span> <Flags t={t} /></td>
      <td>{FLOW[t.kind].label}</td><td>{stepLabel(t.kind, t.step)}</td><td>{PRIORITY[t.priority]}</td><td>{t.assignee ? short(t.assignee.email) : <span className="doux">Personne</span>}</td><td>{ago(t.updatedAt)}</td></tr>)}</tbody></table></div>
}

// ---------- Une demande
export const Shots = ({ files }: { files: { id: string; url: string }[] }) => files.length > 0 && <div className="tk-captures">{files.map((f, i) => <a key={f.id} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={`Capture ${i + 1}, ouvrir en grand`} loading="lazy" /></a>)}</div>
function Detail({ id, close, link }: { id: string; close: () => void; link: (id: string) => string }) {
  const path = `/admin/demandes/${id}`, q = useQuery<AdminTicketDetail, ApiFailure>({ queryKey: ['admin', 'demandes', id], queryFn: () => api('GET', path), refetchInterval: 15_000 }), t = q.data
  const people = useGet<AdminPerson[]>('/admin/admins').data ?? []
  const [mode, setMode] = useState<'reply' | 'note'>('reply'); const [text, setText] = useState(''); const [wait, setWait] = useState(false); const [asked, setAsked] = useState<'delete' | 'link' | null>(null)
  const change = useSend((b: Change) => api('PATCH', path, b), { refreshes: ['/admin'], done: 'Enregistré' })
  const note = !t?.author || mode === 'note'
  const send = useSend(() => api('POST', `${path}/reponses`, { body: text.trim(), private: note, waiting: !note && wait }), { refreshes: ['/admin'], done: note ? 'Note gardée' : 'Réponse envoyée', onSuccess: () => { setText(''); setWait(false) } })
  const archive = useSend((on: boolean) => api('PUT', `${path}/archive`, { on }), { refreshes: ['/admin'], onSuccess: (_, on) => { if (!on) return toast('Sortie des archives'); close(); toast(`Demande n° ${t!.number} archivée`, { action: { label: 'Annuler', run: () => archive.mutate(false) } }) } })
  const restore = useSend(() => api('POST', `${path}/restauration`), { refreshes: ['/admin'], done: 'Demande rétablie' })
  const remove = useSend(() => api('DELETE', path), { refreshes: ['/rien'], onSuccess: () => { close(); queryClient.removeQueries({ queryKey: ['admin', 'demandes', id] }); void queryClient.invalidateQueries({ queryKey: ['admin'] }); toast(`Demande n° ${t!.number} mise à la corbeille`, { action: { label: 'Annuler', run: () => restore.mutate() } }) } })
  const join = useSend((number: number | null) => api('PUT', `${path}/doublon`, { number }), { refreshes: ['/admin'], done: 'Enregistré', onSuccess: () => setAsked(null) })
  const panel = useRef<HTMLElement>(null)
  useEffect(() => { panel.current?.focus() }, [])
  const top = <IconButton label="Fermer la demande" onClick={close}><X size={22} weight="bold" /></IconButton>
  return <aside ref={panel} tabIndex={-1} className="tk-fiche" aria-label="Demande" onKeyDown={(e) => { if (e.key === 'Escape' && !asked) close() }}>
    {!t ? <header><div>{q.isPending ? <Wait /> : <Problem error={q.error!} retry={() => void q.refetch()} />}</div>{top}</header> : <>
      <header><div><p className="doux">n° {t.number}, {t.author ? `de ${t.author}` : `ouverte par ${short(t.openedBy!)}`}, le {stamp(t.createdAt)}{t.archived && ', archivée'}</p><h2>{t.title}</h2></div>{top}</header>
      <div className="tk-reglages">
        <Select label="Type" value={t.kind} onChange={(kind) => change.mutate({ kind: kind as TicketKind })} options={KIND_OPTIONS} />
        {t.duplicateOf ? <div className="champ"><span>Étape</span><p>Suit la demande n° {t.duplicateOf}. <button type="button" className="adm-souligne" onClick={() => join.mutate(null)}>Détacher</button></p></div> : <Select label="Étape" value={t.step} onChange={(step) => change.mutate({ step })} options={stepsOf(t.kind).map((s) => ({ value: s.id, label: s.label }))} />}
        <Select label="Priorité" value={t.priority} onChange={(priority) => change.mutate({ priority: priority as Priority })} options={PRIORITY_OPTIONS} />
        <Select label="Confiée à" value={t.assignee?.id ?? ''} onChange={(v) => change.mutate({ assigneeId: v || null })} options={[{ value: '', label: 'Personne' }, ...people.filter((p) => !p.invited).map((p) => ({ value: p.id, label: p.me ? `${short(p.email)} (toi)` : short(p.email) }))]} />
      </div>
      {t.kind === 'suggestion' && !t.duplicateOf && <div className="tk-suite"><p>Tu veux la réaliser ? Elle garde son numéro et sa conversation, et passe dans les évolutions.</p><Button short busy={change.isPending} onClick={() => change.mutate({ kind: 'evolution' })}>En faire une évolution</Button></div>}
      <div className="tk-message"><p className="adm-texte">{t.body}</p>{t.context && <p className="doux petit">{t.context}</p>}<Shots files={t.files} /></div>
      {t.linked.length > 0 && <div><h3>Demandes rattachées</h3><ul>{t.linked.map((l) => <li key={l.id}><Link className="adm-souligne" to={link(l.id)}>n° {l.number}, {l.title}</Link></li>)}</ul></div>}
      {t.thread.map((p) => <div key={p.id} className="tk-message" data-qui={p.private ? 'note' : p.fromAdmin ? 'admin' : undefined}><p className="doux petit">{p.private && 'Note privée, '}{p.by ? (p.fromAdmin ? short(p.by) : p.by) : 'L’administration'}, {stamp(p.createdAt)}</p><p className="adm-texte">{p.body}</p><Shots files={p.files} /></div>)}
      {t.waiting && <p className="tk-suite"><span>On attend la réponse de {t.author}.</span><Button short look="creux" onClick={() => change.mutate({ waiting: false })}>Ne plus attendre</Button></p>}
      <form className="pile" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate() }}>
        {t.author && <Choice label="Écrire" value={mode} onChange={setMode} options={[{ value: 'reply', label: `Répondre à ${t.author}` }, { value: 'note', label: 'Note privée' }]} />}
        <Area label={note ? 'Note privée' : 'Ta réponse'} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} hint={note ? 'Visible seulement par les administrateurs.' : 'La personne reçoit une notification.'} />
        {!note && <label className="tk-case"><input type="checkbox" checked={wait} onChange={(e) => setWait(e.target.checked)} />J’attends sa réponse pour avancer</label>}
        <div><Button short type="submit" busy={send.isPending} disabled={!text.trim()}>{note ? 'Garder la note' : 'Envoyer la réponse'}</Button></div>
      </form>
      <details><summary>Historique</summary><ul className="tk-histoire">{t.history.map((h) => <li key={h.id}><span className="doux">{stamp(h.createdAt)}</span><span>{h.text}<br /><span className="doux">{h.who.includes('@') ? short(h.who) : h.who}</span></span></li>)}</ul></details>
      <footer>{!t.duplicateOf && <Button short look="creux" onClick={() => setAsked('link')}>C’est un doublon</Button>}<Button short look="creux" busy={archive.isPending} onClick={() => archive.mutate(!t.archived)}>{t.archived ? 'Sortir des archives' : 'Archiver'}</Button><Button short look="danger" onClick={() => setAsked('delete')}>Supprimer</Button></footer>
      <Dialog open={!!asked} onClose={() => setAsked(null)} title={asked === 'delete' ? `Supprimer la demande n° ${t.number} ?` : 'De quelle demande est-ce le doublon ?'}>
        {asked === 'delete' ? <><p>{t.author ? `${t.author} ne la verra plus non plus. ` : ''}Elle reste 30 jours dans la corbeille, puis disparaît avec sa conversation et ses captures.</p><p className="doux">Pour la ranger sans la retirer à la personne, archive-la plutôt.</p><div className="adm-boutons"><Button look="creux" onClick={() => setAsked(null)}>Annuler</Button><Button busy={remove.isPending} onClick={() => remove.mutate()}>Supprimer</Button></div></>
          : <form className="pile" onSubmit={(e) => { e.preventDefault(); join.mutate(Number(new FormData(e.currentTarget).get('number'))) }}><p>Celle-ci suivra l’étape de l’autre, et la personne sera prévenue quand ce sera fini.</p><Field label="Numéro de l’autre demande" name="number" type="number" min={1} required autoFocus /><div className="adm-boutons"><Button look="creux" onClick={() => setAsked(null)}>Annuler</Button><Button type="submit" busy={join.isPending}>Rattacher</Button></div></form>}
      </Dialog></>}
  </aside>
}
function NewTicket({ kind: start, onDone, onCancel }: { kind: TicketKind; onDone: (t: AdminTicketDetail) => void; onCancel: () => void }) {
  const [kind, setKind] = useState(start); const [priority, setPriority] = useState<Priority>('normal'); const [title, setTitle] = useState(''); const [body, setBody] = useState('')
  const send = useSend(() => api<AdminTicketDetail>('POST', '/admin/demandes', { kind, priority, title: title.trim(), body: body.trim() }), { refreshes: ['/admin'], done: 'Demande créée', onSuccess: onDone })
  return <form className="pile" onSubmit={(e) => { e.preventDefault(); send.mutate() }}><div className="tk-reglages"><Select label="Type" value={kind} onChange={(v) => setKind(v as TicketKind)} options={KIND_OPTIONS} /><Select label="Priorité" value={priority} onChange={(v) => setPriority(v as Priority)} options={PRIORITY_OPTIONS} /></div>
    <Field label="En quelques mots" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required autoFocus /><Area label="Détails" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} required hint="Seuls les administrateurs verront cette demande." />
    <div className="adm-boutons"><Button look="creux" onClick={onCancel}>Annuler</Button><Button type="submit" busy={send.isPending} disabled={!title.trim() || !body.trim()}>Créer</Button></div></form>
}

type Filter = 'toutes' | 'moi' | 'repondre' | 'urgentes' | 'archives'
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function Tickets({ me }: { me: AdminMe }) {
  const id = useParams().id, nav = useNavigate(); const [params, setParams] = useSearchParams(); const [adding, setAdding] = useState(false); const [text, setText] = useState('')
  const view = params.get('vue') === 'liste' ? 'liste' : 'tableau', kind = KINDS.find((k) => k === params.get('type')) ?? 'suggestion', filter = (params.get('filtre') ?? 'toutes') as Filter
  const set = (p: Record<string, string>) => setParams((old) => ({ ...Object.fromEntries(old), ...p }), { replace: true })
  const q = useTickets(false), old = useTickets(true), rows = q.data ?? [], search = params.size ? `?${params}` : ''
  const link = (x: string) => `/admin/demandes/${x}${search}`, close = () => nav(`/admin/demandes${search}`)
  const live = rows.filter((t) => !t.duplicateOf), keep: Record<Filter, AdminTicket[]> = { toutes: rows, moi: rows.filter((t) => t.assignee?.id === me.id && !t.closed), repondre: rows.filter((t) => t.unanswered), urgentes: rows.filter((t) => t.priority === 'urgent' && !t.closed), archives: old.data ?? [] }
  const found = (keep[filter] ?? rows).filter((t) => !text.trim() || String(t.number) === text.trim().replace(/^(n°|#)\s*/i, '') || plain(`${t.title} ${t.author ?? ''}`).includes(plain(text.trim())))
  const names: [Filter, string][] = [['toutes', 'Toutes'], ['moi', 'À moi'], ['repondre', 'À répondre'], ['urgentes', 'Urgentes'], ['archives', 'Archives']]
  return (
    <Page title="Demandes" className="tk-page" actions={<div className="ligne"><Choice label="Affichage" value={view} onChange={(vue) => set({ vue })} options={[{ value: 'tableau', label: 'Tableau' }, { value: 'liste', label: 'Liste' }]} /><Button short onClick={() => setAdding(true)}><Plus size={18} weight="bold" />Nouvelle</Button></div>}>
      {q.isPending ? <Wait /> : q.isError ? <Problem error={q.error} retry={() => void q.refetch()} /> : view === 'tableau' ? <>
        <Choice label="Type de demande" value={kind} onChange={(type) => set({ type })} options={KINDS.map((value) => ({ value, label: `${FLOW[value].plural} ${live.filter((t) => t.kind === value && !t.closed).length}` }))} />
        <Board kind={kind} rows={live.filter((t) => t.kind === kind)} open={id} link={link} />
        {keep.archives.length > 0 && <p><button type="button" className="adm-souligne tk-archives" onClick={() => set({ vue: 'liste', filtre: 'archives' })}><Archive size={18} />{plural(keep.archives.length, 'demande archivée', 'demandes archivées')}</button></p>}
      </> : <><div className="adm-outils"><input type="search" className="saisie" aria-label="Chercher une demande" placeholder="Chercher un titre, une personne, un numéro" value={text} onChange={(e) => setText(e.target.value)} />
        <Choice label="Filtre" value={filter} onChange={(filtre) => set({ filtre })} options={names.map(([value, label]) => ({ value, label: `${label} ${keep[value].length}` }))} /></div><List rows={found} open={id} link={link} /></>}
      {id && <Detail key={id} id={id} close={close} link={link} />}
      <Dialog open={adding} onClose={() => setAdding(false)} title="Nouvelle demande"><NewTicket kind={kind} onCancel={() => setAdding(false)} onDone={(t) => { setAdding(false); nav(`/admin/demandes/${t.id}?type=${t.kind}${view === 'liste' ? '&vue=liste' : ''}`) }} /></Dialog>
    </Page>
  )
}
