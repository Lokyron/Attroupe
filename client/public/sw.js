// Coquille en cache, lecture hors ligne des dernières données vues, notifications push.
const SHELL = 'shell-1', DATA = 'data-1'
// Réseau qui traîne (fond de magasin) : au bout de 4 s, on montre la copie gardée plutôt que d'attendre. Les lectures suivantes n'attendent
// presque plus, jusqu'à ce que le réseau réponde de nouveau.
let slow = false
const orCopy = (network, copy) => Promise.race([
  network.then((r) => { slow = false; return r }),
  new Promise((ok) => setTimeout(async () => { const h = await copy(); if (h) { slow = true; ok(h) } }, slow ? 300 : 4000)),
]).catch(async () => (await copy()) || Response.error())
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then(async (c) => { await c.add('/'); const page = await (await c.match('/')).text(); await c.addAll([...new Set(page.match(/\/assets\/[\w.-]+/g) || [])]) })); self.skipWaiting() })
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => ![SHELL, DATA].includes(n)).map((n) => caches.delete(n)))).then(() => self.clients.claim())))
self.addEventListener('message', (e) => { if (e.data === 'oublier') e.waitUntil(caches.delete(DATA)) })
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('/temps-reel') || u.pathname.startsWith('/media') || u.pathname.startsWith('/ical') || u.pathname === '/api/moi/export' || u.pathname.startsWith('/api/admin')) return
  if (e.request.mode === 'navigate') { e.respondWith(orCopy(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then((x) => x.put('/', c)) } return r }), () => caches.match('/'))); return }
  const api = u.pathname.startsWith('/api/')
  if (!api && u.pathname.startsWith('/assets/')) { e.respondWith(caches.match(e.request).then((h) => h || fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then((x) => x.put(e.request, c)) } return r }))); return }
  if (!api) return
  const network = fetch(e.request).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(DATA).then((x) => x.put(e.request, c)) }
    if (r.status === 401) caches.delete(DATA)
    // Le proxy répond mais pas l'application derrière : même chose qu'une coupure.
    if (r.status >= 502 && r.status <= 504) throw new Error('indisponible')
    return r
  })
  const copy = () => caches.match(e.request)
  e.respondWith(/\/listes(\/|$)|^\/api\/moi$/.test(u.pathname) ? orCopy(network, copy) : network.catch(async () => (await copy()) || Response.error()))
})
self.addEventListener('push', (e) => { const d = e.data ? e.data.json() : {}; e.waitUntil(self.registration.showNotification(d.title || 'Attroupe', { body: d.body, tag: d.tag, icon: '/icons/icon-192.png', data: { link: d.link || '/' } })) })
self.addEventListener('notificationclick', (e) => { e.notification.close(); const link = new URL(e.notification.data.link, location.origin); if (link.origin !== location.origin) return
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((w) => (w[0] ? w[0].focus().then((c) => c.navigate(link.href)) : self.clients.openWindow(link.href)))) })
