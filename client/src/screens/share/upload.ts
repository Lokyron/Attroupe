import { useSyncExternalStore } from 'react'
import { refresh } from '../../lib/api.ts'
import { toast } from '../../ui/toast.tsx'

export interface Upload { done: number; total: number; ratio: number; running: boolean; error: string | null; left: File[] }
/** Par album, hors des écrans : l'envoi continue quand on change de page. */
const jobs = new Map<string, Upload>()
const listeners = new Set<() => void>()
const set = (key: string, u: Upload | null) => { if (u) jobs.set(key, u); else jobs.delete(key); listeners.forEach((l) => l()) }
export const useUpload = (key: string) => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l) }, () => jobs.get(key))
export const dropUpload = (key: string) => set(key, null)

function send(url: string, files: File[], progress: (ratio: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    const body = new FormData()
    for (const f of files) body.append('files', f)
    x.open('POST', url)
    x.upload.onprogress = (e) => { if (e.lengthComputable) progress(e.loaded / e.total) }
    x.onload = () => {
      if (x.status < 300) return resolve()
      let message = x.status === 413 ? 'Fichier trop lourd, 100 Mo maximum.' : 'Le serveur a eu un souci. Réessaie dans un instant.'
      try { message = JSON.parse(x.responseText).error.message } catch { /* réponse sans JSON */ }
      reject(new Error(message))
    }
    x.onerror = () => reject(new Error('Pas de réseau. Vérifie ta connexion et réessaie.'))
    x.send(body)
  })
}
export async function startUpload(groupId: string, albumId: string, files: File[]) {
  if (!files.length || jobs.get(albumId)?.running) return
  const bytes = Math.max(1, files.reduce((a, f) => a + f.size, 0))
  let done = 0; let sent = 0
  const state = (more: Partial<Upload>) => set(albumId, { done, total: files.length, ratio: sent / bytes, running: true, error: null, left: files.slice(done), ...more })
  state({})
  try {
    while (done < files.length) {
      const batch = files.slice(done, done + 5)
      const size = batch.reduce((a, f) => a + f.size, 0)
      await send(`/api/groupes/${groupId}/albums/${albumId}/photos`, batch, (r) => state({ ratio: (sent + size * r) / bytes }))
      done += batch.length; sent += size
      state({})
      void refresh(`/groupes/${groupId}/albums`)
    }
    set(albumId, null)
    toast(files.length > 1 ? `${files.length} fichiers ajoutés` : 'Fichier ajouté')
    void refresh(`/groupes/${groupId}/evenements`, '/moi/accueil')
  } catch (e) {
    const error = e instanceof Error ? e.message : 'L’envoi a échoué.'
    state({ running: false, error })
    toast(error, { bad: true })
  }
}
