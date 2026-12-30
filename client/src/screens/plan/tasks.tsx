import { useState } from 'react'
import { useParams } from 'react-router-dom'
import type { Task } from '../../../../shared/api.ts'
import { api, buzz, useGet, useGroup, useSend } from '../../lib/api.ts'
import { dayLabel, dayOf, toInstant } from '../../lib/format.ts'
import { Area, Button, Empty, Failed, Field, Loading, Segmented, Select, Sheet } from '../../ui/kit.tsx'
import { Avatar } from '../../ui/people.tsx'
import { GroupScreen, optimistic, removeLater, useGone, useMyRef, useQuick } from './bits.tsx'
import { BurstField, CheckButton, SwipeRow } from './list-items.tsx'

const STATUS: { value: Task['status']; label: string }[] = [{ value: 'todo', label: 'À faire' }, { value: 'doing', label: 'En cours' }, { value: 'done', label: 'Fait' }, { value: 'dropped', label: 'Annulé' }]
function useTasks(groupId: string, eventId?: string) {
  const base = `/groupes/${groupId}/taches`; const path = `${base}${eventId ? `?evenement=${eventId}` : ''}`
  const q = useGet<Task[]>(path); const quick = useQuick(); const me = useMyRef(groupId); const also = [base, `/groupes/${groupId}/evenements`]
  const change = (f: (t: Task[]) => Task[], call: () => Promise<unknown>) => quick(() => optimistic<Task[]>(path, f, () => call().then(() => undefined), ...also))
  const one = (id: string, p: Partial<Task>) => (l: Task[]) => l.map((t) => (t.id === id ? { ...t, ...p } : t))
  return {
    q, me, base, also,
    add: (title: string) => change((l) => [...l, { id: `local-${Date.now()}-${Math.random()}`, groupId, eventId: eventId ?? null, eventTitle: null, title, details: null, assignee: null, author: me, dueAt: null, status: 'todo' }], () => api('POST', base, { title, eventId: eventId ?? null })),
    status: (t: Task, status: Task['status']) => change(one(t.id, { status }), () => api('PATCH', `${base}/${t.id}`, { status })),
    mine: (t: Task) => change(one(t.id, { assignee: me }), () => api('PUT', `${base}/${t.id}/assignation`, { membershipId: me.id })),
    remove: (t: Task) => removeLater(t.id, `${base}/${t.id}`, `« ${t.title} » supprimée`, also),
  }
}
type Tasks = ReturnType<typeof useTasks>

function TaskSheet({ task, tasks, onClose }: { task: Task; tasks: Tasks; onClose: () => void }) {
  const members = useGroup(task.groupId).data?.members.filter((m) => m.status === 'active') ?? []
  const [title, setTitle] = useState(task.title); const [details, setDetails] = useState(task.details ?? ''); const [due, setDue] = useState(task.dueAt ? dayOf(task.dueAt) : ''); const [status, setStatus] = useState(task.status); const [who, setWho] = useState(task.assignee?.id ?? '')
  const save = useSend(async () => {
    if (who !== (task.assignee?.id ?? '')) await api('PUT', `${tasks.base}/${task.id}/assignation`, { membershipId: who || null })
    await api('PATCH', `${tasks.base}/${task.id}`, { title: title.trim(), details: details.trim() || null, status, dueAt: !due ? null : task.dueAt && dayOf(task.dueAt) === due ? task.dueAt : toInstant(due, '23:59') })
  }, { done: 'Tâche modifiée', refreshes: [...tasks.also, '/moi/accueil'], onSuccess: onClose })
  const people = [{ value: '', label: 'Personne pour le moment' }, ...members.map((m) => ({ value: m.id, label: m.displayName }))]
  if (task.assignee && members.length && !members.some((m) => m.id === task.assignee!.id)) people.push({ value: task.assignee.id, label: `${task.assignee.displayName} (parti)` })
  return (
    <Sheet open onClose={onClose} title={task.title}>
      <form className="plan-form" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Segmented label="Avancement" value={status} onChange={setStatus} options={STATUS} />
        <Select label="Qui s'en occupe" value={who} onChange={setWho} options={people} />
        <Field label="Pour quel jour" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        <Field label="Tâche" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required autoComplete="off" />
        <Area label="Détails" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={4000} />
        <Button type="submit" wide busy={save.isPending} disabled={!title.trim()}>Enregistrer</Button>
        <Button wide look="danger" onClick={() => { onClose(); tasks.remove(task) }}>Supprimer la tâche</Button>
      </form>
    </Sheet>
  )
}
function TaskRows({ list, tasks, showEvent, foot }: { list: Task[]; tasks: Tasks; showEvent?: boolean; foot?: boolean }) {
  const [openId, setOpen] = useState<string | null>(null); const opened = tasks.q.data?.find((t) => t.id === openId)
  return (
    <>
      <div className="bloc"><ul>{list.map((t) => {
        const local = t.id.startsWith('local-'); const over = t.status === 'done' || t.status === 'dropped'; const late = !over && t.dueAt && Date.parse(t.dueAt) < Date.now(); const free = !t.assignee || t.assignee.former
        return (
          <SwipeRow key={t.id} className={over ? 'plan-fait' : ''} onRemove={() => !local && tasks.remove(t)}>
            <CheckButton checked={t.status === 'done'} doing={t.status === 'doing'} label={t.title} disabled={local} onClick={() => tasks.status(t, t.status === 'done' ? 'todo' : 'done')} />
            <button type="button" className="plan-nom" disabled={local} onClick={() => setOpen(t.id)}><strong>{t.title}</strong>
              {t.dueAt && <span className={late ? 'alerte' : ''}>{late ? 'En retard, ' : 'Pour '}{dayLabel(t.dueAt).toLowerCase()}</span>}{t.status === 'doing' && <span>En cours</span>}{t.status === 'dropped' && <span>Annulé</span>}{showEvent && t.eventTitle && <span>{t.eventTitle}</span>}</button>
            {!free ? <span className="plan-pris"><Avatar person={t.assignee!} size={30} /><span className="coupe">{t.assignee!.id === tasks.me.id ? 'Toi' : t.assignee!.displayName}</span></span> : !over && <button type="button" className="plan-prends" disabled={local} onClick={() => { buzz(); tasks.mine(t) }}>Je gère</button>}
          </SwipeRow>
        )
      })}</ul>{foot && <div className={list.length ? 'plan-bloc-pied' : ''} style={list.length ? undefined : { padding: 10 }}><BurstField label="Ajouter une tâche" max={160} onAdd={tasks.add} /></div>}</div>
      {opened && <TaskSheet key={opened.id} task={opened} tasks={tasks} onClose={() => setOpen(null)} />}
    </>
  )
}
const order = (l: Task[]) => [...l].sort((a, b) => Number(a.status === 'done' || a.status === 'dropped') - Number(b.status === 'done' || b.status === 'dropped'))

/** Tâches d'une soirée, avec ajout en rafale. Marges comprises. */
export function TasksPanel({ groupId, eventId }: { groupId: string; eventId: string }) {
  const tasks = useTasks(groupId, eventId); const gone = useGone(); const { q } = tasks
  if (q.isPending) return <Loading rows={1} />
  if (q.isError) return <Failed error={q.error} retry={() => void q.refetch()} />
  return <section className="marge pile"><h2>À faire</h2><TaskRows list={order(q.data.filter((t) => !gone.has(t.id)))} tasks={tasks} foot /></section>
}
export function TasksScreen() {
  const { g = '' } = useParams(); const tasks = useTasks(g); const gone = useGone(); const { q } = tasks
  const [view, setView] = useState<'open' | 'mine' | 'over'>('open')
  const over = (t: Task) => t.status === 'done' || t.status === 'dropped'
  const list = (q.data ?? []).filter((t) => !gone.has(t.id) && (view === 'over' ? over(t) : !over(t) && (view === 'open' || t.assignee?.id === tasks.me.id)))
  const none = { open: ['Rien à faire', 'Ajoute une tâche en bas, quelqu\'un la prendra.'], mine: ['Rien pour toi', 'Les tâches que tu prends arrivent ici.'], over: ['Rien de fini', 'Les tâches cochées arrivent ici.'] }[view] as [string, string]
  return (
    <GroupScreen title="Tâches" footer={q.data && view !== 'over' && <BurstField label="Ajouter une tâche" max={160} onAdd={(t) => { setView('open'); tasks.add(t) }} />}>
      {() => <div className="plan-corps pile">
        <div className="marge"><Segmented label="Afficher" value={view} onChange={setView} options={[{ value: 'open', label: 'À faire' }, { value: 'mine', label: 'Pour moi' }, { value: 'over', label: 'Finies' }]} /></div>
        {q.isPending ? <Loading rows={5} height={60} /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : list.length ? <div className="marge"><TaskRows list={list} tasks={tasks} showEvent /></div> : <Empty title={none[0]} text={none[1]} />}
      </div>}
    </GroupScreen>
  )
}
