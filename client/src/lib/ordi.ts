import { useSyncExternalStore } from 'react'

/**
 * L'interface d'ordinateur est réservée aux ordinateurs : grande fenêtre, vraie souris, et ni téléphone ni tablette,
 * même en paysage, en mode « site pour ordinateur » ou avec un stylet. Une petite fenêtre garde l'interface du téléphone.
 */
const agent = navigator.userAgent, touchMac = /Macintosh/.test(agent) && navigator.maxTouchPoints > 1 // un iPad se présente comme un Mac
const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(agent) || touchMac || (navigator as { userAgentData?: { mobile: boolean } }).userAgentData?.mobile === true
const wide = matchMedia('(min-width: 1024px) and (any-hover: hover) and (any-pointer: fine)')
const listen = (f: () => void) => { wide.addEventListener('change', f); return () => wide.removeEventListener('change', f) }
export const useDesktop = () => useSyncExternalStore(listen, () => !mobile && wide.matches)

/** Page restée ouverte pendant une mise à jour : ce fichier a changé de nom, on recharge une seule fois. */
export const stale = (e: unknown) => {
  const last = Number(sessionStorage.getItem('attroupe-recharge') ?? 0)
  if (Date.now() - last < 60_000) throw e
  sessionStorage.setItem('attroupe-recharge', String(Date.now())); location.reload()
  return new Promise<never>(() => {})
}
