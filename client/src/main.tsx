import './styles.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App.tsx'
import { queryClient } from './lib/api.ts'

// Liens de l'ancienne version (e-mails, notifications, raccourcis) : /#/groupe/<g>/evenement/<e> devient /g/<g>/e/<e>.
const old = /^#\/(?:groupe\/([\w-]+)(?:\/(evenement|fil|liste|albums|depenses)(?:\/([\w-]+))?)?)?/.exec(location.hash)
if (old) {
  const [, g, kind, id] = old
  const rest = { evenement: `/e/${id}`, liste: `/listes/${id}`, albums: id ? `/albums/${id}` : '/albums', depenses: '/comptes' }[kind ?? '']
  history.replaceState(null, '', !g ? '/' : kind === 'fil' ? `/messages/t/${g}/${id}` : `/g/${g}${rest ?? ''}`)
}
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js').catch(() => {})
// L'administration est une page d'ordinateur à part : l'application du téléphone ne la télécharge jamais.
const Admin = lazy(() => import('./admin/Admin.tsx'))
const admin = /^\/admin(\/|$)/.test(location.pathname)
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter>{admin ? <Suspense><Admin /></Suspense> : <div id="telephone"><App /></div>}</BrowserRouter></QueryClientProvider>)
