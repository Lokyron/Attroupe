import type { Express, Request, Router } from 'express'
import { z } from 'zod'
import type { KnownItem, List, ListItem, ListKind, ListSummary, MemberRef } from '../../shared/api.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { emit, markSubjectRead, memberRefs, myGroups, notify } from '../lib/domain.ts'
import { conflict, notFound, parse, zText, zTextOrNull } from '../lib/http.ts'
import { gesture, seen, type Gesture } from '../lib/lots.ts'
import { eventIn, others, tooMany } from '../lib/portee.ts'
import { quote, some } from '../lib/textes.ts'

const MAX_ITEMS = 500
const TEMPLATES: Record<'apero' | 'barbecue' | 'weekend', [string, string?][]> = {
  apero: [['Chips', '3 paquets'], ['Cacahuètes'], ['Olives'], ['Saucisson', '2'], ['Houmous'], ['Fromage en cubes'], ['Bières', '12'], ['Vin', '2 bouteilles'], ['Jus de fruits'], ['Glaçons', '1 sac'], ['Gobelets']],
  barbecue: [['Charbon de bois', '1 sac'], ['Allume-feu'], ['Saucisses', '12'], ['Merguez', '12'], ['Brochettes'], ['Légumes à griller'], ['Pain', '3 baguettes'], ['Salade composée'], ['Sauces'], ['Boissons fraîches'], ['Assiettes et couverts'], ['Sacs poubelle']],
  weekend: [['Draps ou sac de couchage'], ['Serviette de toilette'], ['Trousse de toilette'], ['Café et thé'], ['Petit-déjeuner'], ['Pâtes et sauce'], ['Huile, sel, poivre'], ['Papier toilette'], ['Éponge et liquide vaisselle'], ['Jeux de société'], ['Trousse de secours']],
}

export const listItemView = (row: Row, refs: Map<string, MemberRef>): ListItem => ({
  id: row.id, label: row.label, quantity: row.quantity, takenBy: row.taken_by ? (refs.get(row.taken_by) ?? null) : null, done: !!row.done, position: row.position,
})
function summary(l: Row): ListSummary {
  const c = get('SELECT count(*) total, coalesce(sum(done), 0) done, coalesce(sum(taken_by IS NULL AND done = 0), 0) untaken FROM list_items WHERE group_id = ? AND list_id = ? AND deleted_at IS NULL', l.group_id, l.id)!
  const e = l.event_id ? get('SELECT title, starts_at, ends_at, all_day, status FROM events WHERE group_id = ? AND id = ?', l.group_id, l.event_id) : undefined
  // Sans heure de fin, une soirée dure six heures ; à la journée, jusqu'au lendemain.
  const past = !!e && (e.status === 'cancelled' || Date.parse(e.ends_at ?? e.starts_at) + (e.all_day ? 864e5 : e.ends_at ? 0 : 6 * 36e5) < Date.now())
  return { id: l.id, groupId: l.group_id, eventId: l.event_id, eventTitle: e?.title ?? null, eventStartsAt: e?.starts_at ?? null, over: past || (c.total > 0 && c.done === c.total), title: l.title, kind: l.kind as ListKind, total: c.total, done: c.done, untaken: c.untaken }
}
const itemRows = (l: Row) => all('SELECT * FROM list_items WHERE group_id = ? AND list_id = ? AND deleted_at IS NULL ORDER BY position, created_at', l.group_id, l.id)
function view(l: Row): List {
  const refs = memberRefs(l.group_id)
  return { ...summary(l), items: itemRows(l).map((r) => listItemView(r, refs)) }
}

function findList(req: Request): Row {
  const l = get('SELECT * FROM lists WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, String(req.params.l))
  if (!l) throw notFound('liste.introuvable', "Cette liste n'existe plus.")
  return l
}
function findItem(l: Row, id: string): Row {
  const i = get('SELECT * FROM list_items WHERE group_id = ? AND list_id = ? AND id = ? AND deleted_at IS NULL', l.group_id, l.id, id)
  if (!i) throw notFound('article.introuvable', "Cet article n'est plus dans la liste.")
  return i
}
function addItem(req: Request, listId: string, label: string, quantity: string | null, position: number, id: string = uid()): string {
  const t = now()
  insert('list_items', { id, list_id: listId, group_id: req.group.id, label, quantity, position, created_by: req.member.id, created_at: t, updated_at: t })
  return id
}
type What = 'created' | 'added' | 'taken' | 'released' | 'done' | 'undone' | 'removed' | 'edited'
const UNDOES: Partial<Record<What, What>> = { released: 'taken', undone: 'done', removed: 'added' }
/** Prépare la notification : les gestes rapprochés n'en font qu'une. */
function told(req: Request, l: Row, what: What, item?: { id: string; label: string }): void {
  gesture({ groupId: req.group.id, actorId: req.user.id, subject: `list:${l.id}`, item: item?.id ?? 'liste', what, label: item?.label ?? '', text: (g) => announce(req, l.id, g) }, UNDOES[what])
}
/** Prévient les écrans ouverts et, s'il y a un geste, le reste du groupe. */
function changed(req: Request, l: Row, what?: What, item?: { id: string; label: string }): void {
  if (what) told(req, l, what, item)
  emit(req.group.id, { topic: 'list', id: l.id })
}
function announce(req: Request, listId: string, g: Gesture[]) {
  const l = get('SELECT * FROM lists WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, listId)
  if (!l) return null
  const name = quote(l.title), who: string = req.user.display_name
  const of = (w: What) => g.filter((x) => x.what === w).map((x) => x.label)
  const out = (title: string, body: string) => ({ kind: 'list_changed' as const, title: `${who} ${title}`, body, link: `/g/${req.group.id}/listes/${l.id}` })
  if (g.some((x) => x.what === 'created')) return out(`a créé la liste ${name}`, of('added').length ? some(of('added')) : '')
  const verbs: [What, string, string][] = [['added', 'a ajouté', 'Ajouté'], ['taken', 's’occupe de', 'Pris en charge'], ['done', 'a coché', 'Coché'], ['removed', 'a retiré', 'Retiré'],
    ['edited', 'a modifié', 'Modifié'], ['released', 'ne s’occupe plus de', 'À reprendre'], ['undone', 'a décoché', 'Décoché']]
  const used = verbs.filter(([w]) => of(w).length)
  if (used.length > 1) return out(`a mis à jour la liste ${name}`, `${used.map(([w, , noun]) => `${noun} : ${some(of(w), 3)}`).join('. ')}.`)
  const [w, verb] = used[0]!, labels = of(w)
  return labels.length === 1 ? out(`${verb} ${quote(labels[0]!)}`, `Dans la liste ${name}`) : out(`${verb} ${labels.length} articles`, `${some(labels)}, dans la liste ${name}`)
}

const zTitle = zText(120)
const zKind = z.enum(['courses', 'affaires', 'taches'])
const zLabel = zText(200)
const zItemId = z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
const zQuantity = zTextOrNull(60)

/** Mes listes en cours, tous groupes confondus et avec leurs articles : l'accueil les montre, le téléphone les garde pour les moments sans réseau. */
export function myListRoutes(app: Express): void {
  app.get('/api/moi/listes', (req, res) => {
    const rows = myGroups(req.user.id).flatMap(({ group }) => all(`SELECT l.*, max(l.updated_at, coalesce((SELECT max(i.updated_at) FROM list_items i WHERE i.group_id = l.group_id AND i.list_id = l.id), '')) moved
      FROM lists l WHERE l.group_id = ? AND l.deleted_at IS NULL`, group.id))
    res.json(rows.sort((a, b) => b.moved.localeCompare(a.moved)).map(view).filter((l) => !l.over).slice(0, 30))
  })
}

export function listeRoutes(g: Router): void {
  g.get('/listes', (req, res) => {
    const { evenement } = parse(z.strictObject({ evenement: z.string().optional() }), req.query)
    if (evenement) eventIn(req.group.id, evenement)
    const rows = all('SELECT * FROM lists WHERE group_id = ? AND deleted_at IS NULL AND (? IS NULL OR event_id = ?) ORDER BY created_at DESC', req.group.id, evenement ?? null, evenement ?? null)
    res.json(rows.map(summary))
  })
  g.post('/listes', (req, res) => {
    const b = parse(z.strictObject({ title: zTitle, kind: zKind.default('courses'), eventId: z.string().nullish(), template: z.enum(['apero', 'barbecue', 'weekend']).optional() }), req.body)
    if (b.eventId) eventIn(req.group.id, b.eventId)
    const id = uid()
    tx(() => {
      insert('lists', { id, group_id: req.group.id, event_id: b.eventId ?? null, title: b.title, kind: b.kind, created_by: req.member.id, created_at: now(), updated_at: now() })
      if (b.template) TEMPLATES[b.template].forEach(([label, q], i) => addItem(req, id, label, q ?? null, i + 1))
    })
    const l = get('SELECT * FROM lists WHERE group_id = ? AND id = ?', req.group.id, id)!
    changed(req, l, 'created')
    res.status(201).json(view(l))
  })
  /** Habitudes du groupe, pour proposer pendant la saisie. Rien ne vient d'un autre groupe. */
  g.get('/articles-connus', (req, res) => {
    const rows = all(`SELECT i.label, count(*) uses FROM list_items i JOIN lists l ON l.id = i.list_id AND l.group_id = i.group_id AND l.kind <> 'taches'
      WHERE i.group_id = ? AND i.deleted_at IS NULL AND length(i.label) <= 60 GROUP BY lower(i.label) ORDER BY uses DESC, max(i.created_at) DESC LIMIT 400`, req.group.id)
    res.json(rows.map((r): KnownItem => ({ label: r.label, uses: r.uses })))
  })
  g.get('/listes/:l', (req, res) => {
    const l = findList(req)
    markSubjectRead(req.user.id, `list:${l.id}`); seen(req.user.id, `list:${l.id}`)
    res.json(view(l))
  })
  g.patch('/listes/:l', (req, res) => {
    const l = findList(req)
    const b = parse(z.strictObject({ title: zTitle.optional(), kind: zKind.optional(), eventId: z.string().nullable().optional() }), req.body)
    if (b.eventId) eventIn(req.group.id, b.eventId)
    update('lists', { title: b.title, kind: b.kind, event_id: b.eventId, updated_at: now() }, 'group_id = ? AND id = ?', req.group.id, l.id)
    changed(req, l)
    res.json(view(findList(req)))
  })
  g.delete('/listes/:l', (req, res) => {
    const l = findList(req)
    update('lists', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, l.id)
    changed(req, l)
    notify({ users: others(req.group.id, req.user.id), kind: 'list_changed', groupId: req.group.id, title: `${req.user.display_name} a supprimé la liste ${quote(l.title)}`, body: '', link: `/g/${req.group.id}/listes`, actorId: req.user.id })
    res.json({ ok: true })
  })

  /** Note collée : tout ou rien, et renvoyer le même lot ne double rien. */
  g.post('/listes/:l/articles/lot', (req, res) => {
    const l = findList(req)
    const { items } = parse(z.strictObject({ items: z.array(z.strictObject({ id: zItemId, label: zLabel, quantity: zQuantity.optional() })).min(1).max(100) }), req.body)
    const fresh = [...new Map(items.map((i) => [i.id, i])).values()].filter((i) => {
      const known = get('SELECT group_id, list_id FROM list_items WHERE id = ?', i.id)
      if (known && (known.group_id !== req.group.id || known.list_id !== l.id)) throw conflict('article.existe', 'Cet article existe déjà ailleurs.')
      return !known
    })
    const c = get('SELECT count(*) n, coalesce(max(position), 0) p FROM list_items WHERE group_id = ? AND list_id = ? AND deleted_at IS NULL', req.group.id, l.id)!
    if (c.n + fresh.length > MAX_ITEMS) throw tooMany(`Cette liste n'a plus que ${MAX_ITEMS - c.n} places. Retire des articles ou crée une autre liste.`)
    tx(() => fresh.forEach((i, n) => addItem(req, l.id, i.label, i.quantity ?? null, c.p + 1 + n, i.id)))
    fresh.forEach((i) => told(req, l, 'added', i))
    if (fresh.length) emit(req.group.id, { topic: 'list', id: l.id })
    res.status(201).json(view(l))
  })
  g.post('/listes/:l/articles', (req, res) => {
    const l = findList(req)
    const b = parse(z.strictObject({ id: zItemId.optional(), label: zLabel, quantity: zQuantity.optional() }), req.body)
    // L'identifiant vient du téléphone : renvoyer le même ajout après une coupure ne crée pas de doublon.
    const known = b.id && get('SELECT group_id, list_id FROM list_items WHERE id = ?', b.id)
    if (known) {
      if (known.group_id !== req.group.id || known.list_id !== l.id) throw conflict('article.existe', 'Cet article existe déjà ailleurs.')
      return void res.json(view(l))
    }
    const c = get('SELECT count(*) n, coalesce(max(position), 0) p FROM list_items WHERE group_id = ? AND list_id = ? AND deleted_at IS NULL', req.group.id, l.id)!
    if (c.n >= MAX_ITEMS) throw tooMany(`Cette liste est pleine (${MAX_ITEMS} articles). Retires-en ou crée une autre liste.`)
    const id = addItem(req, l.id, b.label, b.quantity ?? null, c.p + 1, b.id)
    changed(req, l, 'added', { id, label: b.label })
    res.status(201).json(view(l))
  })
  g.patch('/listes/:l/articles/:i', (req, res) => {
    const l = findList(req); const item = findItem(l, String(req.params.i))
    const b = parse(z.strictObject({ label: zLabel.optional(), quantity: zQuantity.optional(), afterItemId: z.string().nullable().optional() }), req.body)
    if (b.afterItemId) findItem(l, b.afterItemId)
    tx(() => {
      update('list_items', { label: b.label, quantity: b.quantity, updated_at: now() }, 'group_id = ? AND id = ?', req.group.id, item.id)
      if (b.afterItemId === undefined || b.afterItemId === item.id) return
      const ids = itemRows(l).map((r) => r.id as string).filter((id) => id !== item.id)
      ids.splice(b.afterItemId ? ids.indexOf(b.afterItemId) + 1 : 0, 0, item.id)
      ids.forEach((id, n) => run('UPDATE list_items SET position = ? WHERE group_id = ? AND id = ?', n + 1, req.group.id, id))
    })
    const edited = (b.label !== undefined && b.label !== item.label) || (b.quantity !== undefined && b.quantity !== item.quantity)
    changed(req, l, edited ? 'edited' : undefined, { id: item.id, label: b.label ?? item.label })
    res.json(view(l))
  })
  g.delete('/listes/:l/articles/:i', (req, res) => {
    const l = findList(req); const item = findItem(l, String(req.params.i))
    update('list_items', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, item.id)
    changed(req, l, 'removed', item as any)
    res.json(view(l))
  })
  g.put('/listes/:l/articles/:i/preneur', (req, res) => {
    const l = findList(req); const item = findItem(l, String(req.params.i))
    const { take } = parse(z.strictObject({ take: z.boolean() }), req.body)
    const t = now()
    // Condition dans le UPDATE : deux personnes ne peuvent pas prendre le même article.
    const n = run(`UPDATE list_items SET taken_by = ?, taken_at = ?, updated_at = ? WHERE group_id = ? AND id = ?
      AND (taken_by IS NULL OR taken_by = ? OR taken_by IN (SELECT id FROM memberships WHERE group_id = ? AND status <> 'active'))`,
      take ? req.member.id : null, take ? t : null, t, req.group.id, item.id, req.member.id, req.group.id)
    if (!n) {
      const who = memberRefs(req.group.id).get(findItem(l, item.id).taken_by)
      throw conflict('article.deja_pris', `Déjà pris par ${who?.displayName ?? "quelqu'un"}.`)
    }
    const mine = item.taken_by === req.member.id
    changed(req, l, take ? (mine ? undefined : 'taken') : mine ? 'released' : undefined, item as any)
    res.json(view(l))
  })
  g.put('/listes/:l/articles/:i/fait', (req, res) => {
    const l = findList(req); const item = findItem(l, String(req.params.i))
    const { done } = parse(z.strictObject({ done: z.boolean() }), req.body)
    update('list_items', { done: done ? 1 : 0, done_at: done ? now() : null, updated_at: now() }, 'group_id = ? AND id = ?', req.group.id, item.id)
    changed(req, l, done === !!item.done ? undefined : done ? 'done' : 'undone', item as any)
    res.json(view(l))
  })
}
