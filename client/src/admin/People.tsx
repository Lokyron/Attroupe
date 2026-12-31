import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { AdminAccount, AdminGroup, AdminLogEntry, AdminPage, AdminTrash } from '../../../shared/api.ts'
import { api, useGet, useSend, type ApiFailure } from '../lib/api.ts'
import { plural } from '../lib/format.ts'
import { Button } from '../ui/kit.tsx'
import { toast } from '../ui/toast.tsx'
import { nb } from './charts.tsx'
import { Choice, Dialog, Page, Pager, Problem, stamp, Wait } from './parts.tsx'

const usePage = <T,>(path: string, params: Record<string, string>) => useQuery<AdminPage<T>, ApiFailure>({ queryKey: ['admin', path, params], queryFn: () => api('GET', `/admin/${path}?${new URLSearchParams(params)}`), placeholderData: keepPreviousData })
const Search = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <input type="search" className="saisie" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} />
const restore = (what: 'comptes' | 'groupes' | 'demandes', id: string) => api('POST', `/admin/${what}/${id}/restauration`)

export function Accounts() {
  const [q, setQ] = useState(''); const [state, setState] = useState<'tous' | 'actifs' | 'inactifs' | 'suspendus'>('tous'); const [sort, setSort] = useState<'recent' | 'vu' | 'nom'>('recent'); const [page, setPage] = useState(0)
  const [asked, setAsked] = useState<{ what: 'suspend' | 'delete'; who: AdminAccount } | null>(null)
  const list = usePage<AdminAccount>('comptes', { q, etat: state, tri: sort, page: String(page) }), close = () => setAsked(null)
  const suspend = useSend((v: { who: AdminAccount; on: boolean }) => api('PUT', `/admin/comptes/${v.who.id}/suspension`, { on: v.on }), { refreshes: ['/admin'], onSuccess: (_, v) => { close(); toast(v.on ? `Compte de ${v.who.name} suspendu` : `${v.who.name} peut de nouveau se connecter`) } })
  const back = useSend((id: string) => restore('comptes', id), { refreshes: ['/admin'], done: 'Compte rétabli' })
  const remove = useSend((who: AdminAccount) => api('DELETE', `/admin/comptes/${who.id}`), { refreshes: ['/admin'], onSuccess: (_, who) => { close(); toast(`Compte de ${who.name} mis à la corbeille`, { action: { label: 'Annuler', run: () => back.mutate(who.id) } }) } })
  return (
    <Page title="Comptes">
      <div className="adm-outils"><Search label="Chercher un nom, un pseudo ou un e-mail" value={q} onChange={(v) => { setQ(v); setPage(0) }} />
        <Choice label="État" value={state} onChange={(v) => { setState(v); setPage(0) }} options={[{ value: 'tous', label: 'Tous' }, { value: 'actifs', label: 'Venus en 30 jours' }, { value: 'inactifs', label: 'Pas venus' }, { value: 'suspendus', label: 'Suspendus' }]} />
        <Choice label="Tri" value={sort} onChange={setSort} options={[{ value: 'recent', label: 'Plus récents' }, { value: 'vu', label: 'Dernière visite' }, { value: 'nom', label: 'Nom' }]} /></div>
      {list.isPending ? <Wait /> : !list.data ? <Problem error={list.error!} retry={() => void list.refetch()} /> : !list.data.rows.length ? <p className="doux">Aucun compte ne correspond.</p> : <>
        <div className="adm-table"><table>
          <thead><tr><th>Nom</th><th>E-mail</th><th className="n">Groupes</th><th>Inscrit</th><th>Dernière visite</th><th>État</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{list.data.rows.map((u) => <tr key={u.id}>
            <td><strong>{u.name}</strong><br /><span className="doux">{u.username}</span></td><td>{u.email}{!u.verified && <><br /><span className="doux">Non confirmé</span></>}</td><td className="n">{nb(u.groups)}</td><td>{stamp(u.createdAt, false)}</td><td>{u.lastSeenAt ? stamp(u.lastSeenAt, false) : 'Inconnue'}</td>
            <td>{u.suspendedAt ? <span className="adm-suspendu">Suspendu le {stamp(u.suspendedAt, false)}</span> : 'Ouvert'}</td>
            <td className="adm-actions">{u.suspendedAt ? <Button short look="creux" disabled={suspend.isPending} onClick={() => suspend.mutate({ who: u, on: false })}>Rouvrir</Button> : <Button short look="creux" onClick={() => setAsked({ what: 'suspend', who: u })}>Suspendre</Button>}<Button short look="danger" onClick={() => setAsked({ what: 'delete', who: u })}>Supprimer</Button></td>
          </tr>)}</tbody></table></div>
        <Pager page={page} total={list.data.total} size={list.data.pageSize} onPage={setPage} /></>}
      <Dialog open={!!asked} onClose={close} title={asked?.what === 'delete' ? `Supprimer le compte de ${asked.who.name} ?` : `Suspendre le compte de ${asked?.who.name} ?`}>
        {asked?.what === 'delete' ? <><p>Le compte est fermé tout de suite et quitte ses groupes. Tu as 30 jours pour le rétablir depuis la corbeille, avec ses groupes et son agenda.</p><p className="doux">S’il était le seul admin d’un groupe, le plus ancien membre prend le relais. Un groupe dont il est le seul membre part à la corbeille avec lui.</p></>
          : <p>Cette personne est déconnectée et ne peut plus entrer ni recevoir de notifications. Elle reste visible dans ses groupes. Tu peux rouvrir son compte quand tu veux.</p>}
        <div className="adm-boutons"><Button look="creux" onClick={close}>Annuler</Button>{asked && <Button busy={remove.isPending || suspend.isPending} onClick={() => asked.what === 'delete' ? remove.mutate(asked.who) : suspend.mutate({ who: asked.who, on: true })}>{asked.what === 'delete' ? 'Supprimer' : 'Suspendre'}</Button>}</div>
      </Dialog>
    </Page>
  )
}
export function Groups() {
  const [q, setQ] = useState(''); const [sort, setSort] = useState<'recent' | 'taille' | 'activite' | 'nom'>('recent'); const [page, setPage] = useState(0)
  const list = usePage<AdminGroup>('groupes', { q, tri: sort, page: String(page) })
  return (
    <Page title="Groupes">
      <p className="doux">Nom, taille et dates. Ce qui se dit et se partage dans un groupe n’est pas accessible d’ici.</p>
      <div className="adm-outils"><Search label="Chercher un groupe" value={q} onChange={(v) => { setQ(v); setPage(0) }} />
        <Choice label="Tri" value={sort} onChange={setSort} options={[{ value: 'recent', label: 'Plus récents' }, { value: 'activite', label: 'Dernière activité' }, { value: 'taille', label: 'Taille' }, { value: 'nom', label: 'Nom' }]} /></div>
      {list.isPending ? <Wait /> : !list.data ? <Problem error={list.error!} retry={() => void list.refetch()} /> : !list.data.rows.length ? <p className="doux">Aucun groupe ne correspond.</p> : <>
        <div className="adm-table"><table><thead><tr><th>Nom</th><th className="n">Membres</th><th>Créé</th><th>Dernière activité</th></tr></thead>
          <tbody>{list.data.rows.map((g) => <tr key={g.id}><td><strong>{g.name}</strong></td><td className="n">{nb(g.members)}</td><td>{stamp(g.createdAt, false)}</td><td>{g.lastActivityAt ? stamp(g.lastActivityAt, false) : 'Aucune'}</td></tr>)}</tbody></table></div>
        <Pager page={page} total={list.data.total} size={list.data.pageSize} onPage={setPage} /></>}
    </Page>
  )
}
export function Trash() {
  const q = useGet<AdminTrash>('/admin/corbeille'), t = q.data
  const back = useSend((v: { what: 'comptes' | 'groupes' | 'demandes'; id: string }) => restore(v.what, v.id), { refreshes: ['/admin'], done: 'Rétabli' })
  const left = (n: number) => `${plural(n, 'jour')}`
  const button = (what: 'comptes' | 'groupes' | 'demandes', id: string) => <td className="adm-actions"><Button short look="creux" disabled={back.isPending} onClick={() => back.mutate({ what, id })}>Rétablir</Button></td>
  return (
    <Page title="Corbeille">
      <p className="doux">Ce qui est supprimé reste ici 30 jours, puis disparaît pour de bon.</p>
      {q.isPending ? <Wait /> : !t ? <Problem error={q.error!} retry={() => void q.refetch()} /> : <>
        <section><h2>Comptes</h2>{!t.accounts.length ? <p className="doux">Aucun compte supprimé.</p> : <div className="adm-table"><table><thead><tr><th>Nom</th><th>E-mail</th><th>Supprimé par</th><th>Le</th><th>Reste</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{t.accounts.map((a) => <tr key={a.id}><td><strong>{a.name}</strong></td><td>{a.email}</td><td>{a.by === 'user' ? 'La personne' : 'Un administrateur'}</td><td>{stamp(a.deletedAt)}</td><td>{left(a.daysLeft)}</td>{button('comptes', a.id)}</tr>)}</tbody></table></div>}</section>
        <section><h2>Groupes</h2>{!t.groups.length ? <p className="doux">Aucun groupe supprimé.</p> : <div className="adm-table"><table><thead><tr><th>Nom</th><th className="n">Membres</th><th>Supprimé le</th><th>Reste</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{t.groups.map((g) => <tr key={g.id}><td><strong>{g.name}</strong></td><td className="n">{nb(g.members)}</td><td>{stamp(g.deletedAt)}</td><td>{left(g.daysLeft)}</td>{g.members ? button('groupes', g.id) : <td className="doux">Revient avec le compte de son membre</td>}</tr>)}</tbody></table></div>}</section>
        <section><h2>Demandes</h2>{!t.tickets.length ? <p className="doux">Aucune demande supprimée.</p> : <div className="adm-table"><table><thead><tr><th>N°</th><th>Demande</th><th>Supprimée le</th><th>Reste</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{t.tickets.map((d) => <tr key={d.id}><td className="num">{d.number}</td><td><strong>{d.title}</strong></td><td>{stamp(d.deletedAt)}</td><td>{left(d.daysLeft)}</td>{button('demandes', d.id)}</tr>)}</tbody></table></div>}</section>
      </>}
    </Page>
  )
}
export function History() {
  const q = useGet<AdminLogEntry[]>('/admin/historique')
  return <Page title="Historique"><p className="doux">Les 200 dernières actions faites depuis cet espace.</p>
    {q.isPending ? <Wait /> : !q.data ? <Problem error={q.error!} retry={() => void q.refetch()} /> : !q.data.length ? <p>Aucune action pour l’instant.</p> : <div className="adm-table"><table><thead><tr><th>Quand</th><th>Action</th><th>Par</th></tr></thead><tbody>{q.data.map((l) => <tr key={l.id}><td>{stamp(l.createdAt)}</td><td>{l.text}</td><td>{l.login}</td></tr>)}</tbody></table></div>}</Page>
}
