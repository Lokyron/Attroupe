// Liste de contacts Brevo, pour écrire à tous les inscrits. Seule l'adresse e-mail est envoyée.
const API = 'https://api.brevo.com/v3'
export interface ListSync { listId: number; added: number; removed: number; total: number }

/**
 * Aligne la liste sur les adresses données : ajoute les manquantes, retire les autres de la liste.
 * Une personne désinscrite dans Brevo le reste : on ne touche jamais à ce réglage.
 */
export async function syncList(key: string, name: string, emails: string[]): Promise<ListSync> {
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const r = await fetch(API + path, { method, headers: { 'api-key': key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000), body: body ? JSON.stringify(body) : undefined })
    // Le message de Brevo peut contenir une adresse : seul son code va dans les journaux.
    if (!r.ok) throw new Error(`Brevo a répondu ${r.status} (${((await r.json().catch(() => ({}))) as any).code ?? 'sans code'}) à ${method} ${path.split('?')[0]}`)
    return r.status === 204 ? null : r.json().catch(() => null)
  }
  const pages = async (path: string, field: string, size: number): Promise<any[]> => {
    const found: any[] = []
    for (;;) {
      const page = (await call('GET', `${path}?limit=${size}&offset=${found.length}`))?.[field] ?? []
      found.push(...page)
      if (page.length < size) return found
    }
  }
  let listId = (await pages('/contacts/lists', 'lists', 50)).find((l) => l.name === name)?.id as number | undefined
  if (!listId) {
    const folderId = (await pages('/contacts/folders', 'folders', 50))[0]?.id ?? (await call('POST', '/contacts/folders', { name })).id
    listId = (await call('POST', '/contacts/lists', { name, folderId })).id as number
  }
  const wanted = new Set(emails.map((e) => e.toLowerCase()))
  const present = new Set((await pages(`/contacts/lists/${listId}/contacts`, 'contacts', 500)).filter((c) => c.email).map((c) => (c.email as string).toLowerCase()))
  const missing = [...wanted].filter((e) => !present.has(e)), extra = [...present].filter((e) => !wanted.has(e))
  for (const email of missing) await call('POST', '/contacts', { email, listIds: [listId], updateEnabled: true })
  for (let i = 0; i < extra.length; i += 150) await call('POST', `/contacts/lists/${listId}/contacts/remove`, { emails: extra.slice(i, i + 150) })
  return { listId, added: missing.length, removed: extra.length, total: wanted.size }
}
