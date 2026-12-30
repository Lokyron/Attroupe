import { QueryClient, useMutation, useQuery, type QueryKey } from '@tanstack/react-query'
import type { Group, Home, LiveSignal, Me } from '../../../shared/api.ts'
import { toast } from '../ui/toast.tsx'

export class ApiFailure extends Error {
  status: number; code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}
export async function api<T = { ok: true }>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api${path}`, { method, credentials: 'same-origin', signal, ...(body instanceof FormData ? { body } : body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) })
  } catch { throw new ApiFailure(0, 'reseau', 'Pas de réseau. Vérifie ta connexion et réessaie.') }
  const data = await r.json().catch(() => null)
  if (!r.ok) {
    if (r.status === 401 && path !== '/auth/connexion' && path !== '/moi') queryClient.setQueryData(['moi'], null)
    throw new ApiFailure(r.status, data?.error?.code ?? 'inconnu', data?.error?.message ?? 'Le serveur a eu un souci. Réessaie dans un instant.')
  }
  return data as T
}
export const queryClient = new QueryClient({ // 'always' : sans réseau, la lecture va quand même jusqu'à la copie gardée par sw.js, et une écriture échoue avec un message au lieu d'attendre en silence.
  defaultOptions: { mutations: { networkMode: 'always' }, queries: { networkMode: 'always', staleTime: 10_000, retry: (n, e) => n < 2 && !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) } } })

/** Lecture : la clé EST le chemin découpé, ex. useGet<List>(`/groupes/${g}/listes/${l}`). */
export const keyOf = (path: string): QueryKey => path.split(/[/?]/).filter(Boolean)
export const useGet = <T>(path: string | null) => useQuery<T, ApiFailure>({ queryKey: path ? keyOf(path) : ['rien'], queryFn: () => api<T>('GET', path!), enabled: path !== null })
/** Rafraîchit toutes les lectures dont le chemin commence ainsi ; sans argument, tout. */
export const refresh = (...paths: string[]) => paths.length ? Promise.all(paths.map((p) => queryClient.invalidateQueries({ queryKey: keyOf(p) }))) : queryClient.invalidateQueries()
/**
 * Écriture. `call` fait l'appel ; ensuite tout le cache est rafraîchi, sauf si `refreshes` précise quoi.
 * Une erreur s'affiche d'office en message éclair.
 */
export function useSend<V = void, R = unknown>(call: (v: V) => Promise<R>, o: { done?: string; refreshes?: string[]; onSuccess?: (r: R, v: V) => void } = {}) {
  return useMutation<R, ApiFailure, V>({
    mutationFn: call,
    onSuccess: (r, v) => { if (o.done) toast(o.done); o.onSuccess?.(r, v); void refresh(...(o.refreshes ?? [])) },
    onError: (e) => toast(e.message, { bad: true }),
  })
}
export const useMe = () => useQuery<Me | null, ApiFailure>({ queryKey: ['moi'], queryFn: () => api<Me>('GET', '/moi').catch((e) => { if (e.status === 401) return null; throw e }), refetchInterval: 60_000 })
/** Mon compte, garanti présent sur les écrans protégés. */
export const useMyself = (): Me => useMe().data!
export const useHome = () => useGet<Home>('/moi/accueil')
export const useGroup = (g: string) => useGet<Group>(`/groupes/${g}`)

/** Flux temps réel du compte, un seul pour tous les groupes : chaque signal invalide les lectures concernées. */
export function openLive(): () => void {
  let es: EventSource, again: ReturnType<typeof setTimeout> | undefined
  const under = { event: 'evenements', poll: 'sondages', list: 'listes', task: 'taches', thread: 'fils', expense: '', album: 'albums', group: '' } as const
  let first = true
  const open = () => {
    clearTimeout(again)
    es = new EventSource('/api/moi/temps-reel')
    es.onopen = () => { if (!first) void refresh(); first = false; dispatchEvent(new Event('direct')) }
    // Serveur en cours de mise à jour : le navigateur abandonne pour de bon, on rouvre nous-mêmes.
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) again = setTimeout(open, 5000) }
    es.onmessage = receive
  }
  const receive = (m: MessageEvent) => {
    const s = JSON.parse(m.data) as LiveSignal; const u = under[s.topic]; const g = s.groupId!
    void refresh(u ? `/groupes/${g}/${u}` : `/groupes/${g}`, ...(s.topic === 'thread' ? ['/moi/conversations'] : ['/moi/accueil']), ...(s.topic === 'list' || s.topic === 'group' || s.topic === 'event' ? ['/moi/listes'] : []), ...(['list', 'task', 'expense', 'album'].includes(s.topic) ? [`/groupes/${g}/evenements`] : []))
  }
  const leave = () => { clearTimeout(again); es.close() }
  const back = (e: PageTransitionEvent) => { if (e.persisted) open() }
  open()
  addEventListener('pagehide', leave); addEventListener('pageshow', back)
  return () => { removeEventListener('pagehide', leave); removeEventListener('pageshow', back); leave() }
}
export const buzz = (ms = 12) => { try { navigator.vibrate?.(ms) } catch { /* non pris en charge */ } }
