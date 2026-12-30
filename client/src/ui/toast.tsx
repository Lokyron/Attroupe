import { useEffect, useState } from 'react'
interface T { id: number; text: string; bad?: boolean; action?: { label: string; run: () => void } }
let push: (t: T) => void = () => {}
/** Message éclair en haut d'écran ; `action` sert surtout à « Annuler ». */
export const toast = (text: string, o: Omit<T, 'id' | 'text'> = {}) => push({ id: Date.now() + Math.random(), text, ...o })
export function Toaster() {
  const [t, set] = useState<T | null>(null)
  useEffect(() => { push = set }, [])
  useEffect(() => { if (!t) return; const h = setTimeout(() => set(null), t.action ? 6000 : 3200); return () => clearTimeout(h) }, [t])
  return <div role="status" aria-live="polite">{t && <div key={t.id} className={`eclair${t.bad ? ' rate' : ''}`}><span>{t.text}</span>{t.action && <button onClick={() => { t.action!.run(); set(null) }}>{t.action.label}</button>}</div>}</div>
}
