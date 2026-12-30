import { ArrowsClockwise, CalendarPlus, Copy, Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import type { CalendarFeed, CalendarFeedCreated, CalendarSource, Me, PersonalEvent, Visibility } from '../../../../shared/api.ts'
import { api, buzz, useGet, useMyself, useSend } from '../../lib/api.ts'
import { ago, dayLabel, plural, time, today } from '../../lib/format.ts'
import { Block, Button, Confirm, Failed, Field, Loading, Row, Screen, Section, Segmented, Select, Sheet, Switch } from '../../ui/kit.tsx'
import { toast } from '../../ui/toast.tsx'
import { copy, daysOf, optimistic, until, useQuick } from './bits.tsx'
import { SlotForm } from './forms.tsx'

const VISIBILITY: Record<Visibility, string> = {
  none: "Tes groupes ne voient rien. Tu n'apparais pas dans « Qui est libre ».",
  busy: 'Tes groupes voient quand tu es pris, jamais pourquoi.',
  details: 'Tes groupes voient tes créneaux avec leur titre. Ceux des agendas importés restent « Occupé ».',
}
function Slots() {
  const me = useMyself(); const [all, setAll] = useState(false); const q = useGet<PersonalEvent[]>(`/moi/agenda?du=${today()}`); const [slot, setSlot] = useState<PersonalEvent | null>(null); const [removing, setRemoving] = useState(false)
  const remove = useSend((id: string) => api('DELETE', `/moi/agenda/${id}`), { done: 'Créneau supprimé', refreshes: ['/moi/agenda'], onSuccess: () => { setRemoving(false); setSlot(null) } })
  const own = q.data?.filter((s) => !s.sourceId) ?? []; const shown = all ? own : own.slice(0, 6)
  const when = (s: PersonalEvent) => { const [a, b] = daysOf({ ...s, timeZone: me.timeZone }); return `${dayLabel(a)}${b > a ? `, ${until(b)}` : ''}${s.allDay ? '' : `, ${time(s.startsAt)}${s.endsAt ? ` à ${time(s.endsAt)}` : ''}`}` }
  return (
    <Section title="Mes créneaux">
      {q.isPending ? <Loading rows={2} height={60} /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : !own.length ? <p className="doux">Rien à venir. Note ici tes empêchements, le groupe évitera ces jours-là.</p>
        : <div className="pile"><Block>{shown.map((s) => <Row key={s.id} title={s.title} detail={[when(s), s.locationName].filter(Boolean).join(', ')} onClick={() => setSlot(s)} />)}</Block>{own.length > shown.length && <Button look="creux" onClick={() => setAll(true)}>Voir les {own.length} créneaux</Button>}</div>}
      <Sheet open={!!slot && !removing} onClose={() => setSlot(null)} title="Modifier le créneau">{slot && <><SlotForm key={slot.id} slot={slot} onDone={() => setSlot(null)} /><Button wide look="danger" onClick={() => setRemoving(true)}>Supprimer le créneau</Button></>}</Sheet>
      <Confirm open={removing} onClose={() => setRemoving(false)} title="Supprimer ce créneau ?" text="Il disparaît de ton agenda et de tes disponibilités." action="Supprimer le créneau" busy={remove.isPending} onConfirm={() => slot && remove.mutate(slot.id)} />
    </Section>
  )
}

function AddSource({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState(''); const [label, setLabel] = useState('')
  const save = useSend(() => api('POST', '/moi/agenda-sources', { url: url.trim(), ...(label.trim() ? { label: label.trim() } : {}) }), { done: 'Agenda branché', onSuccess: onDone })
  return (
    <form className="plan-form" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <p>Il faut l'adresse iCal de ton agenda. Attroupe n'en garde que les heures prises, jamais les titres.</p>
      <Block>
        <div className="rang"><span className="pousse"><strong>Google Agenda</strong><span className="detail">Sur ordinateur : Paramètres, puis ton agenda, « Intégrer l'agenda », « Adresse secrète au format iCal ».</span></span></div>
        <div className="rang"><span className="pousse"><strong>Outlook</strong><span className="detail">Sur outlook.com : Paramètres, Calendrier, « Calendriers partagés », « Publier un calendrier », puis le lien ICS.</span></span></div>
        <div className="rang"><span className="pousse"><strong>iCloud</strong><span className="detail">Apple ne fournit pas d'adresse privée. Son seul lien est celui d'un calendrier public, lisible par quiconque le reçoit. Mieux vaut noter tes créneaux ici.</span></span></div>
      </Block>
      <Field label="Adresse de l'agenda" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… ou webcal://…" maxLength={2000} required hint="Garde-la pour toi : elle donne accès à ton agenda." />
      <Field label="Nom" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Boulot" maxLength={60} autoComplete="off" />
      <Button type="submit" wide busy={save.isPending} disabled={!url.trim()}>{save.isPending ? "Lecture de l'agenda" : "Brancher l'agenda"}</Button>
    </form>
  )
}
function SourceSheet({ source, onClose }: { source: CalendarSource; onClose: () => void }) {
  const path = `/moi/agenda-sources/${source.id}`; const [label, setLabel] = useState(source.label); const [removing, setRemoving] = useState(false); const refreshes = ['/moi/agenda-sources', '/moi/agenda']
  const sync = useSend(() => api<CalendarSource>('POST', `${path}/synchronisation`), { refreshes, onSuccess: (s) => toast(s.status === 'error' ? s.error ?? 'Agenda illisible.' : 'Agenda mis à jour', { bad: s.status === 'error' }) })
  const patch = useSend((b: { label?: string; disabled?: boolean }) => api('PATCH', path, b), { done: 'Agenda modifié', refreshes }); const remove = useSend(() => api('DELETE', path), { done: 'Agenda retiré', refreshes, onSuccess: onClose })
  if (removing) return <Confirm open onClose={() => setRemoving(false)} title="Retirer cet agenda ?" text="Ses créneaux disparaissent d'Attroupe. Ton agenda d'origine ne change pas." action="Retirer l'agenda" busy={remove.isPending} onConfirm={() => remove.mutate()} />
  return (
    <Sheet open onClose={onClose} title={source.label}><div className="plan-form">
      {source.error && <p className="plan-note">{source.error}</p>}
      <Switch label="Compter ces créneaux" detail={plural(source.eventCount, 'créneau lu', 'créneaux lus')} checked={source.status !== 'disabled'} onChange={(on) => patch.mutate({ disabled: !on })} />
      <form className="plan-form" onSubmit={(e) => { e.preventDefault(); patch.mutate({ label: label.trim() }) }}><Field label="Nom" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} required />{label.trim() && label.trim() !== source.label && <Button type="submit" wide busy={patch.isPending}>Renommer</Button>}</form>
      <Button wide look="creux" busy={sync.isPending} disabled={source.status === 'disabled'} onClick={() => sync.mutate()}><ArrowsClockwise size={20} weight="bold" />Mettre à jour</Button><Button wide look="danger" onClick={() => setRemoving(true)}>Retirer l'agenda</Button>
    </div></Sheet>
  )
}
function Sources() {
  const q = useGet<CalendarSource[]>('/moi/agenda-sources'); const [adding, setAdding] = useState(false); const [openId, setOpen] = useState<string | null>(null); const opened = q.data?.find((s) => s.id === openId)
  const state = (s: CalendarSource) => (s.status === 'error' ? <span className="alerte">Illisible, touche pour réparer</span> : s.status === 'disabled' ? 'En pause' : `${plural(s.eventCount, 'créneau', 'créneaux')}${s.lastSyncAt ? `, lu ${ago(s.lastSyncAt).toLowerCase()}` : ''}`)
  return (
    <Section title="Agendas externes"><div className="pile">
      <p className="doux">Branche Google ou Outlook pour que tes disponibilités se remplissent seules.</p>
      {q.isPending ? <Loading rows={1} height={60} /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : q.data.length > 0 && <Block>{q.data.map((s) => <Row key={s.id} title={s.label} detail={state(s)} onClick={() => setOpen(s.id)} />)}</Block>}
      <Button look="creux" onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Brancher un agenda</Button></div>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Brancher un agenda"><AddSource onDone={() => setAdding(false)} /></Sheet>
      {opened && <SourceSheet key={opened.id} source={opened} onClose={() => setOpen(null)} />}
    </Section>
  )
}

function NewFeed() {
  const me = useMyself(); const [groupId, setGroupId] = useState(''); const [personal, setPersonal] = useState(false); const [feed, setFeed] = useState<CalendarFeedCreated | null>(null)
  const save = useSend(() => api<CalendarFeedCreated>('POST', '/moi/flux-ical', { groupId: groupId || null, includePersonal: personal }), { refreshes: ['/moi/flux-ical'], onSuccess: setFeed })
  if (feed) return (
    <div className="plan-form">
      <p className="plan-note">Cette adresse ne sera plus jamais affichée. Ajoute-la maintenant, et ne la partage pas : elle montre tes soirées sans mot de passe.</p>
      <a className="btn large" href={feed.webcalUrl}><CalendarPlus size={22} weight="bold" />Ajouter à mon calendrier</a>
      <Field label="Adresse" readOnly value={feed.url} onFocus={(e) => e.target.select()} />
      <Button wide look="creux" onClick={async () => { buzz(); if (await copy(feed.url)) toast('Adresse copiée'); else toast("Copie refusée. Touche l'adresse et copie-la à la main.", { bad: true }) }}><Copy size={20} weight="bold" />Copier l'adresse</Button>
      <p className="doux petit">Pour Google Agenda, colle l'adresse sur ordinateur dans « Autres agendas », « À partir de l'URL ».</p>
    </div>
  )
  return <div className="plan-form"><p className="doux">Tes soirées Attroupe apparaissent dans le calendrier de ton téléphone et se mettent à jour seules.</p><Select label="Soirées de" value={groupId} onChange={setGroupId} options={[{ value: '', label: 'Tous mes groupes' }, ...me.groups.map((g) => ({ value: g.id, label: g.name }))]} /><Switch label="Avec mes créneaux perso" checked={personal} onChange={setPersonal} /><Button wide busy={save.isPending} onClick={() => save.mutate()}>Créer l'abonnement</Button></div>
}
function Feeds() {
  const q = useGet<CalendarFeed[]>('/moi/flux-ical'); const [adding, setAdding] = useState(false); const [cut, setCut] = useState<CalendarFeed | null>(null)
  const remove = useSend((id: string) => api('DELETE', `/moi/flux-ical/${id}`), { done: 'Abonnement coupé', refreshes: ['/moi/flux-ical'], onSuccess: () => setCut(null) })
  return (
    <Section title="Dans mon calendrier"><div className="pile">
      <p className="doux">Retrouve tes soirées dans l'app Calendrier de ton téléphone.</p>
      {q.isPending ? <Loading rows={1} height={60} /> : q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : q.data.length > 0 && <Block>{q.data.map((f) => <Row key={f.id} title={f.label} detail={`${f.includePersonal ? 'Avec mes créneaux. ' : ''}${f.lastUsedAt ? `Lu ${ago(f.lastUsedAt).toLowerCase()}` : 'Jamais lu'}`} onClick={() => setCut(f)} />)}</Block>}
      <Button look="creux" onClick={() => setAdding(true)}><CalendarPlus size={20} weight="bold" />Créer un abonnement</Button></div>
      <Sheet open={adding} onClose={() => setAdding(false)} title="S'abonner à mes soirées"><NewFeed /></Sheet>
      <Confirm open={!!cut} onClose={() => setCut(null)} title={`Couper « ${cut?.label ?? ''} » ?`} text="Les calendriers qui utilisent cette adresse ne recevront plus rien. Il faudra en créer une autre." action="Couper l'abonnement" busy={remove.isPending} onConfirm={() => cut && remove.mutate(cut.id)} />
    </Section>
  )
}

export function PersonalAgendaScreen() {
  const me = useMyself(); const quick = useQuick(); const [adding, setAdding] = useState(false)
  const see = (agendaVisibility: Visibility) => quick(() => optimistic<Me>('/moi', (m) => ({ ...m, agendaVisibility }), () => api<Me>('PATCH', '/moi', { agendaVisibility })))
  return (
    <Screen title="Mon agenda perso" back="/agenda" footer={<Button wide onClick={() => setAdding(true)}><Plus size={20} weight="bold" />Ajouter un créneau</Button>}>
      <div className="pile-l" style={{ paddingTop: 10 }}>
        <Section title="Ce que voient mes groupes"><div className="pile"><Segmented label="Visibilité de mon agenda" value={me.agendaVisibility} onChange={see} options={[{ value: 'none', label: 'Rien' }, { value: 'busy', label: 'Occupé' }, { value: 'details', label: 'Détails' }]} /><p className="doux" aria-live="polite">{VISIBILITY[me.agendaVisibility]}</p></div></Section>
        <Slots /><Sources /><Feeds />
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Nouveau créneau"><SlotForm onDone={() => setAdding(false)} /></Sheet>
    </Screen>
  )
}
