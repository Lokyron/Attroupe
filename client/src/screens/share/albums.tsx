import { DotsThree, ImagesSquare, PencilSimple, Play, Plus, Trash, UploadSimple } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Album, AlbumSummary, EventSummary } from '../../../../shared/api.ts'
import { api, useGet, useSend } from '../../lib/api.ts'
import { dayLabel, plural } from '../../lib/format.ts'
import { Button, Confirm, Empty, Failed, Field, IconButton, Loading, Screen, Select, Sheet } from '../../ui/kit.tsx'
import { useGroupSummary } from './common.ts'
import { dropUpload, startUpload, useUpload } from './upload.ts'
import { Viewer } from './viewer.tsx'
import './share.css'

export function AlbumsList({ groupId, eventId, embedded, creating, setCreating }: { groupId: string; eventId?: string; embedded?: boolean; creating?: boolean; setCreating?: (v: boolean) => void }) {
  const q = useGet<AlbumSummary[]>(`/groupes/${groupId}/albums`)
  const [own, setOwn] = useState(false)
  const open = creating ?? own; const set = setCreating ?? setOwn
  const albums = (q.data ?? []).filter((a) => !eventId || a.eventId === eventId)
  return (
    <div className="pile">
      {q.isError && !q.data ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !q.data ? <Loading rows={2} height={160} />
          : !albums.length ? <Empty title="Pas encore de photos" text="Crée un album et videz vos pellicules dedans." action={embedded ? <Button onClick={() => set(true)}>Créer un album</Button> : undefined} />
            : (
              <ul className="marge sh-couvertures">
                {albums.map((a) => (
                  <li key={a.id}>
                    <Link to={`/g/${groupId}/albums/${a.id}`}>
                      <span className="sh-couv">{a.coverUrl ? <img src={a.coverUrl} alt="" loading="lazy" /> : <ImagesSquare size={40} weight="bold" />}</span>
                      <strong>{a.title}</strong>
                      <span className="doux petit">{plural(a.count, 'photo')}, {dayLabel(a.date, true)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
      {embedded && albums.length > 0 && <div className="marge"><Button wide look="creux" onClick={() => set(true)}><Plus size={20} weight="bold" />Créer un album</Button></div>}
      {open && <NewAlbum groupId={groupId} eventId={eventId} onClose={() => set(false)} />}
    </div>
  )
}

function NewAlbum({ groupId, eventId, onClose }: { groupId: string; eventId?: string; onClose: () => void }) {
  const nav = useNavigate()
  const [title, setTitle] = useState(''); const [event, setEvent] = useState(eventId ?? '')
  const events = useGet<EventSummary[]>(`/groupes/${groupId}/evenements`)
  const create = useSend(() => api<Album>('POST', `/groupes/${groupId}/albums`, { title: title.trim(), eventId: event || null }),
    { done: 'Album créé', onSuccess: (a) => { onClose(); nav(`/g/${groupId}/albums/${a.id}`) } })
  return (
    <Sheet open onClose={onClose} title="Nouvel album">
      <form className="pile" onSubmit={(e) => { e.preventDefault(); if (title.trim() && !create.isPending) create.mutate() }}>
        <Field label="Nom de l’album" value={title} maxLength={120} enterKeyHint="done" onChange={(e) => setTitle(e.target.value)} />
        <Select label="Soirée" value={event} onChange={(v) => { setEvent(v); const e = events.data?.find((x) => x.id === v); if (e && !title.trim()) setTitle(e.title) }}
          options={[{ value: '', label: 'Aucune, album libre' }, ...(events.data ?? []).map((e) => ({ value: e.id, label: e.title }))]} />
        <Button type="submit" wide busy={create.isPending} disabled={!title.trim()}>Créer l’album</Button>
      </form>
    </Sheet>
  )
}

export function AlbumsPage() {
  const { g = '' } = useParams(); const group = useGroupSummary(g)
  const [creating, setCreating] = useState(false)
  return (
    <Screen title="Photos" back={`/g/${g}`} className={`sh-s-${group?.color ?? 'menthe'}`}
      footer={<Button wide onClick={() => setCreating(true)}><Plus size={22} weight="bold" />Créer un album</Button>}>
      <div className="sh-haut"><AlbumsList groupId={g} creating={creating} setCreating={setCreating} /></div>
    </Screen>
  )
}

export function AlbumPage() {
  const { g = '', a = '' } = useParams(); const nav = useNavigate(); const location = useLocation()
  const group = useGroupSummary(g)
  const q = useGet<Album>(`/groupes/${g}/albums/${a}`)
  const [params, setParams] = useSearchParams()
  const current = params.get('photo')
  const input = useRef<HTMLInputElement>(null)
  const upload = useUpload(a)
  const [menu, setMenu] = useState(false); const [erase, setErase] = useState(false); const [title, setTitle] = useState('')
  const rename = useSend(() => api('PATCH', `/groupes/${g}/albums/${a}`, { title: title.trim() }), { done: 'Album renommé', onSuccess: () => setMenu(false) })
  const remove = useSend(() => api('DELETE', `/groupes/${g}/albums/${a}`), { done: 'Album supprimé', onSuccess: () => nav(`/g/${g}/albums`, { replace: true }) })
  const album = q.data
  const index = album && current ? album.photos.findIndex((p) => p.id === current) : -1

  /* La visionneuse vit dans l'URL : le bouton retour du téléphone la ferme. */
  const show = (id: string, replace = false) => setParams({ photo: id }, { replace, state: replace ? location.state : { viewer: true } })
  const close = () => { if ((location.state as { viewer?: boolean } | null)?.viewer) nav(-1); else setParams({}, { replace: true }) }
  useEffect(() => { if (album && current && index < 0) setParams({}, { replace: true }) }, [album, current, index, setParams])

  const pick = () => input.current?.click()
  return (
    <Screen title={album?.title ?? 'Album'} back={`/g/${g}/albums`} className={`sh-s-${group?.color ?? 'menthe'}`}
      actions={album && <IconButton label="Renommer ou supprimer l’album" onClick={() => { setTitle(album.title); setMenu(true) }}><DotsThree size={28} weight="bold" /></IconButton>}
      footer={album && (
        upload?.running ? (
          <div className="sh-envoi-photos" role="status">
            <span>Envoi en cours, {upload.done} sur {upload.total}</span>
            <progress max={1} value={upload.ratio} />
          </div>
        ) : upload ? (
          <div className="pile">
            <p className="alerte petit">{upload.error} Il reste {plural(upload.left.length, 'fichier')}.</p>
            <Button wide onClick={() => void startUpload(g, a, upload.left)}>Réessayer</Button>
            <Button wide short look="creux" onClick={() => dropUpload(a)}>Abandonner</Button>
          </div>
        ) : <Button wide onClick={pick}><UploadSimple size={22} weight="bold" />Ajouter des photos</Button>
      )}>
      <input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void startUpload(g, a, files) }} />
      {q.isError && !album ? <Failed error={q.error} retry={() => void q.refetch()} />
        : !album ? <Loading rows={4} height={110} />
          : !album.photos.length ? <Empty title="Album vide" text="Ajoute les premières photos depuis ta pellicule." />
            : (
              <>
                <p className="doux petit marge sh-compte">{plural(album.photos.length, 'souvenir')}, {dayLabel(album.date).toLocaleLowerCase('fr')}</p>
                <ul className="sh-grille">
                  {album.photos.map((p, i) => (
                    <li key={p.id}>
                      <button type="button" aria-label={`${p.kind === 'video' ? 'Vidéo' : 'Photo'} ${i + 1} de ${album.photos.length}, ajoutée par ${p.addedBy.displayName}`} onClick={() => show(p.id)}>
                        <img src={p.thumbUrl} alt="" loading="lazy" />
                        {p.kind === 'video' && <span className="sh-video"><Play size={16} weight="fill" /></span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
      {album && index >= 0 && <Viewer groupId={g} albumId={a} photos={album.photos} index={index} onGo={(i) => show(album.photos[i]!.id, true)} onClose={close} />}
      <Sheet open={menu} onClose={() => setMenu(false)} title="Cet album">
        <form className="pile" onSubmit={(e) => { e.preventDefault(); if (title.trim()) rename.mutate() }}>
          <Field label="Nom de l’album" value={title} maxLength={120} enterKeyHint="done" onChange={(e) => setTitle(e.target.value)} />
          <Button type="submit" wide busy={rename.isPending} disabled={!title.trim()}><PencilSimple size={20} weight="bold" />Renommer</Button>
          <Button wide look="danger" onClick={() => { setMenu(false); setErase(true) }}><Trash size={20} weight="bold" />Supprimer l’album</Button>
        </form>
      </Sheet>
      <Confirm open={erase} onClose={() => setErase(false)} title="Supprimer cet album ?" text="Il disparaît pour tout le groupe. Un admin peut le restaurer depuis la corbeille." action="Supprimer l’album" busy={remove.isPending} onConfirm={() => remove.mutate()} />
    </Screen>
  )
}
