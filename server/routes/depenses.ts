import type { Request, Router } from 'express'
import { z } from 'zod'
import type { Balances, Expense, MemberRef, Settlement, SplitMode } from '../../shared/api.ts'
import { CODES, convert, CURRENCIES, split, transfers } from '../lib/argent.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { canEditEvent, emit, journal, markSubjectRead, memberRefs, notify, userIdOf } from '../lib/domain.ts'
import { conflict, forbidden, HttpError, notFound, parse, zDay, zText, zTextOrNull } from '../lib/http.ts'
import { eventIn, eventTitle, memberIn } from '../lib/portee.ts'
import { quote } from '../lib/textes.ts'

const closureOf = (groupId: string, eventId: string | null) =>
  eventId ? get('SELECT * FROM closures WHERE group_id = ? AND event_id = ? AND reopened_at IS NULL', groupId, eventId) : undefined
function assertOpen(groupId: string, eventId: string | null): void {
  if (closureOf(groupId, eventId)) throw conflict('comptes.clos', 'Les comptes de cet événement sont clos. Demande à un organisateur de les rouvrir.')
}
const canTouch = (req: Request, e: Row) => req.member.role === 'admin' || e.created_by === req.member.id || e.payer_id === req.member.id
const shareRows = (e: Row) => all('SELECT * FROM expense_shares WHERE group_id = ? AND expense_id = ? ORDER BY membership_id', e.group_id, e.id)

function expenseView(req: Request, e: Row, refs: Map<string, MemberRef>): Expense {
  return {
    id: e.id, groupId: e.group_id, eventId: e.event_id, eventTitle: eventTitle(e.group_id, e.event_id), label: e.label, spentOn: e.spent_on,
    payer: refs.get(e.payer_id)!, amountMinor: e.amount_minor, currency: e.currency, targetCurrency: e.target_currency, ratePpm: e.rate_ppm,
    amountTargetMinor: e.amount_target_minor, splitMode: e.split_mode as SplitMode,
    shares: shareRows(e).map((s) => ({ member: refs.get(s.membership_id)!, weight: s.weight, shareMinor: s.share_minor, shareTargetMinor: s.share_target_minor })),
    note: e.note, canEdit: canTouch(req, e) && !closureOf(e.group_id, e.event_id), createdAt: e.created_at,
  }
}
function findExpense(req: Request): Row {
  const e = get('SELECT * FROM expenses WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, String(req.params.d))
  if (!e) throw notFound('depense.introuvable', "Cette dépense n'existe plus.")
  return e
}

const zAmount = z.int().positive().max(1_000_000_000_000)
const zCurrency = z.enum(CODES)
const expenseFields = {
  label: zText(160), amountMinor: zAmount, currency: zCurrency, ratePpm: z.int().positive().max(1_000_000_000_000), payerMembershipId: z.string(),
  spentOn: zDay, eventId: z.string().nullable(), note: zTextOrNull(2000), splitMode: z.enum(['equal', 'weights', 'exact']),
  shares: z.array(z.strictObject({ membershipId: z.string(), weight: z.int().min(0).max(10_000).optional(), shareMinor: z.int().min(0).optional() })).min(1).max(200),
}
type Input = z.output<z.ZodObject<typeof expenseFields>>
const money = (minor: number, code: string) => {
  const exp = CURRENCIES.find((c) => c.code === code)?.exponent ?? 2
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: code }).format(minor / 10 ** exp)
}

/** Crée ou remplace une dépense et ses parts, à partir d'une saisie complète. */
function save(req: Request, b: Omit<Input, 'ratePpm'> & { ratePpm?: number }, old?: Row): string {
  const eventId = b.eventId ?? null
  const event = eventId ? eventIn(req.group.id, eventId) : null
  if (old) assertOpen(req.group.id, old.event_id)
  assertOpen(req.group.id, eventId)
  // La devise cible et le taux restent figés tant qu'on ne change ni d'événement ni de devise.
  const target: string = old && old.event_id === eventId ? old.target_currency : (event?.currency ?? req.group.currency)
  let rate = 1_000_000
  if (b.currency !== target) {
    const kept = old && old.currency === b.currency && old.target_currency === target ? old.rate_ppm : undefined
    const r = b.ratePpm ?? kept
    if (!r) throw new HttpError(400, 'taux.requis', `Indique le taux de change de ${b.currency} vers ${target}.`)
    rate = r
  }
  const total = convert(b.amountMinor, b.currency, target, rate)
  if (total <= 0 || !Number.isSafeInteger(total)) throw new HttpError(400, 'montant.invalide', 'Une fois converti, ce montant est nul ou démesuré. Vérifie le taux.')

  memberIn(req.group.id, b.payerMembershipId)
  const shares = [...b.shares].sort((x, y) => x.membershipId.localeCompare(y.membershipId))
  if (new Set(shares.map((s) => s.membershipId)).size !== shares.length) throw new HttpError(400, 'parts.invalides', "Une personne apparaît deux fois. Garde une seule ligne par personne.")
  shares.forEach((s) => memberIn(req.group.id, s.membershipId))
  const weights = shares.map((s) => (b.splitMode === 'equal' ? 1 : b.splitMode === 'weights' ? (s.weight ?? 1) : (s.shareMinor ?? 0)))
  const sum = weights.reduce((a, w) => a + w, 0)
  if (b.splitMode === 'exact' && sum !== b.amountMinor) {
    const gap = b.amountMinor - sum
    throw new HttpError(400, 'parts.ecart', `${gap > 0 ? 'Il manque' : 'Il y a'} ${money(Math.abs(gap), b.currency)}${gap > 0 ? '' : ' en trop'}. Ajuste les parts pour tomber sur ${money(b.amountMinor, b.currency)}.`, { gapMinor: gap })
  }
  if (sum <= 0) throw new HttpError(400, 'parts.invalides', 'Donne au moins une part à quelqu\'un.')
  const own = b.splitMode === 'exact' ? weights : split(b.amountMinor, weights)
  const converted = split(total, weights)

  const id: string = old?.id ?? uid()
  const row = {
    event_id: eventId, label: b.label, spent_on: b.spentOn, payer_id: b.payerMembershipId, amount_minor: b.amountMinor, currency: b.currency,
    target_currency: target, rate_ppm: rate, amount_target_minor: total, split_mode: b.splitMode, note: b.note ?? null, updated_at: now(),
  }
  tx(() => {
    if (old) {
      update('expenses', row, 'group_id = ? AND id = ?', req.group.id, id)
      run('DELETE FROM expense_shares WHERE group_id = ? AND expense_id = ?', req.group.id, id)
    } else insert('expenses', { id, group_id: req.group.id, ...row, created_by: req.member.id, created_at: now() })
    shares.forEach((s, i) => insert('expense_shares', {
      expense_id: id, group_id: req.group.id, membership_id: s.membershipId, weight: b.splitMode === 'weights' ? weights[i]! : 1,
      share_minor: own[i]!, share_target_minor: converted[i]!,
    }))
  })
  return id
}

export function balances(groupId: string, eventId: string | null = null): Balances {
  const scope = 'group_id = ? AND deleted_at IS NULL AND (? IS NULL OR event_id = ?)'
  const books = new Map<string, { total: number; members: Map<string, { paid: number; owed: number; sent: number; received: number }> }>()
  const book = (c: string) => books.get(c) ?? books.set(c, { total: 0, members: new Map() }).get(c)!
  const line = (c: string, m: string) => book(c).members.get(m) ?? book(c).members.set(m, { paid: 0, owed: 0, sent: 0, received: 0 }).get(m)!
  for (const e of all(`SELECT * FROM expenses WHERE ${scope}`, groupId, eventId, eventId)) {
    book(e.target_currency).total += e.amount_target_minor
    line(e.target_currency, e.payer_id).paid += e.amount_target_minor
    for (const s of shareRows(e)) line(e.target_currency, s.membership_id).owed += s.share_target_minor
  }
  for (const s of all(`SELECT * FROM settlements WHERE ${scope}`, groupId, eventId, eventId)) {
    line(s.currency, s.from_id).sent += s.amount_minor
    line(s.currency, s.to_id).received += s.amount_minor
  }
  const refs = memberRefs(groupId)
  const closure = closureOf(groupId, eventId)
  return {
    closed: !!closure, closedAt: closure?.closed_at ?? null,
    byCurrency: [...books].sort(([a], [b]) => a.localeCompare(b)).map(([currency, k]) => {
      const members = [...k.members].map(([id, x]) => ({ member: refs.get(id)!, paidMinor: x.paid, owedMinor: x.owed, netMinor: x.paid - x.owed + x.sent - x.received }))
        .sort((a, b) => b.netMinor - a.netMinor || a.member.displayName.localeCompare(b.member.displayName))
      return {
        currency, totalMinor: k.total, members,
        transfers: transfers(members.map((m) => ({ id: m.member.id, net: m.netMinor }))).map((t) => ({ from: refs.get(t.from)!, to: refs.get(t.to)!, amountMinor: t.amount })),
      }
    }),
  }
}

function settlementView(req: Request, s: Row, refs = memberRefs(req.group.id)): Settlement {
  return {
    id: s.id, eventId: s.event_id, from: refs.get(s.from_id)!, to: refs.get(s.to_id)!, amountMinor: s.amount_minor, currency: s.currency,
    settledOn: s.settled_on, note: s.note, confirmed: !!s.confirmed_at,
    canConfirm: !s.confirmed_at && s.to_id === req.member.id,
    canCancel: !s.confirmed_at && (s.recorded_by === req.member.id || req.member.role === 'admin'),
  }
}
function findSettlement(req: Request): Row {
  const s = get('SELECT * FROM settlements WHERE group_id = ? AND id = ? AND deleted_at IS NULL', req.group.id, String(req.params.r))
  if (!s) throw notFound('remboursement.introuvable', "Ce remboursement n'existe plus.")
  return s
}
const eventQuery = (req: Request): string | null => {
  const { evenement } = parse(z.strictObject({ evenement: z.string().optional() }), req.query)
  if (evenement) eventIn(req.group.id, evenement)
  return evenement ?? null
}

export function depenseRoutes(g: Router): void {
  const listView = (req: Request, rows: Row[]) => { const refs = memberRefs(req.group.id); return rows.map((e) => expenseView(req, e, refs)) }
  const one = (req: Request, id: string) => expenseView(req, get('SELECT * FROM expenses WHERE group_id = ? AND id = ?', req.group.id, id)!, memberRefs(req.group.id))

  g.get('/depenses', (req, res) => {
    const ev = eventQuery(req)
    res.json(listView(req, all('SELECT * FROM expenses WHERE group_id = ? AND deleted_at IS NULL AND (? IS NULL OR event_id = ?) ORDER BY spent_on DESC, created_at DESC', req.group.id, ev, ev)))
  })
  g.post('/depenses', (req, res) => {
    const b = parse(z.strictObject({ ...expenseFields, ratePpm: expenseFields.ratePpm.optional(), eventId: expenseFields.eventId.optional(), note: expenseFields.note.optional() }), req.body)
    const id = save(req, { ...b, eventId: b.eventId ?? null, note: b.note ?? null })
    emit(req.group.id, { topic: 'expense', id })
    tellExpense(req, row(req, id), `a ajouté la dépense ${quote(b.label)} (${money(b.amountMinor, b.currency)})`)
    res.status(201).json(one(req, id))
  })
  g.get('/depenses/:d', (req, res) => {
    const e = findExpense(req)
    markSubjectRead(req.user.id, `expense:${e.id}`)
    res.json(one(req, e.id))
  })
  g.patch('/depenses/:d', (req, res) => {
    const old = findExpense(req)
    if (!canTouch(req, old)) throw forbidden('droit.requis', "Seuls l'auteur, le payeur et les admins peuvent modifier cette dépense.")
    const p = parse(z.strictObject(expenseFields).partial(), req.body)
    const before = parties(old)
    const id = save(req, {
      label: old.label, amountMinor: old.amount_minor, currency: old.currency, payerMembershipId: old.payer_id, spentOn: old.spent_on,
      eventId: old.event_id, note: old.note, splitMode: old.split_mode,
      shares: shareRows(old).map((s) => ({ membershipId: s.membership_id, weight: s.weight, shareMinor: s.share_minor })),
      ...p,
    }, old)
    emit(req.group.id, { topic: 'expense', id })
    const e = row(req, id); const after = parties(e)
    const amount = e.amount_minor !== old.amount_minor || e.currency !== old.currency
    if (amount || e.label !== old.label || e.payer_id !== old.payer_id || after.length !== before.length || after.some((m) => !before.includes(m)) || p.shares || p.splitMode)
      tellExpense(req, e, `a modifié la dépense ${quote(e.label)}`, amount ? `${money(e.amount_minor, e.currency)} au lieu de ${money(old.amount_minor, old.currency)}.` : '', before)
    res.json(one(req, id))
  })
  g.delete('/depenses/:d', (req, res) => {
    const e = findExpense(req)
    if (!canTouch(req, e)) throw forbidden('droit.requis', "Seuls l'auteur, le payeur et les admins peuvent supprimer cette dépense.")
    assertOpen(req.group.id, e.event_id)
    update('expenses', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, e.id)
    emit(req.group.id, { topic: 'expense', id: e.id })
    tellExpense(req, e, `a supprimé la dépense ${quote(e.label)} (${money(e.amount_minor, e.currency)})`)
    res.json({ ok: true })
  })

  /** Chacun voit sa propre part. Sont prévenus : qui a payé et qui participe, avant comme après la modification. */
  function tellExpense(req: Request, e: Row, did: string, detail = '', before: string[] = []): void {
    const shares = new Map(shareRows(e).filter((s) => s.share_minor > 0).map((s) => [s.membership_id as string, s.share_minor as number]))
    const payer = memberRefs(req.group.id).get(e.payer_id)?.displayName
    for (const m of new Set([e.payer_id as string, ...shares.keys(), ...before])) {
      const share = shares.get(m)
      const body = [detail, m === e.payer_id ? 'Payé par toi.' : `Payé par ${payer}.`, share ? `Ta part : ${money(share, e.currency)}.` : ''].filter(Boolean).join(' ')
      notify({ users: [userIdOf(req.group.id, m)], kind: 'expense_created', groupId: req.group.id, title: `${req.user.display_name} ${did}`, body, link: `/g/${req.group.id}/comptes`, actorId: req.user.id, subject: `expense:${e.id}` })
    }
  }
  function tellSettlement(req: Request, s: Row, members: string[], words: (m: string) => [string, string]): void {
    for (const m of members) {
      const [did, body] = words(m)
      notify({ users: [userIdOf(req.group.id, m)], kind: 'settlement_created', groupId: req.group.id, title: `${req.user.display_name} ${did}`, body, link: `/g/${req.group.id}/comptes`, actorId: req.user.id })
    }
  }
  const route = (req: Request, s: Row) => { const refs = memberRefs(req.group.id); return `De ${refs.get(s.from_id)?.displayName} à ${refs.get(s.to_id)?.displayName}` }
  const parties = (e: Row) => [e.payer_id as string, ...shareRows(e).map((s) => s.membership_id as string)]
  const row = (req: Request, id: string) => get('SELECT * FROM expenses WHERE group_id = ? AND id = ?', req.group.id, id)!

  g.get('/soldes', (req, res) => void res.json(balances(req.group.id, eventQuery(req))))

  g.get('/remboursements', (req, res) => {
    const ev = eventQuery(req); const refs = memberRefs(req.group.id)
    res.json(all('SELECT * FROM settlements WHERE group_id = ? AND deleted_at IS NULL AND (? IS NULL OR event_id = ?) ORDER BY settled_on DESC, created_at DESC', req.group.id, ev, ev)
      .map((s) => settlementView(req, s, refs)))
  })
  g.post('/remboursements', (req, res) => {
    const b = parse(z.strictObject({ toMembershipId: z.string(), fromMembershipId: z.string().optional(), amountMinor: zAmount, currency: zCurrency, settledOn: zDay.optional(), eventId: z.string().nullish(), note: zTextOrNull(500).optional() }), req.body)
    const from = b.fromMembershipId ?? req.member.id
    memberIn(req.group.id, from); memberIn(req.group.id, b.toMembershipId)
    if (from === b.toMembershipId) throw new HttpError(400, 'requete.invalide', 'Choisis deux personnes différentes.')
    if (b.eventId) eventIn(req.group.id, b.eventId)
    const id = uid()
    insert('settlements', { id, group_id: req.group.id, event_id: b.eventId ?? null, from_id: from, to_id: b.toMembershipId, amount_minor: b.amountMinor, currency: b.currency, settled_on: b.settledOn ?? now().slice(0, 10), note: b.note ?? null, recorded_by: req.member.id, created_at: now() })
    emit(req.group.id, { topic: 'expense', id })
    const s = get('SELECT * FROM settlements WHERE group_id = ? AND id = ?', req.group.id, id)!; const sum = money(b.amountMinor, b.currency)
    tellSettlement(req, s, [from, b.toMembershipId], (m) =>
      m === s.to_id && from === req.member.id ? [`t’a remboursé ${sum}`, 'Confirme quand tu as bien reçu l’argent'] : m === from && s.to_id === req.member.id ? [`a noté que tu lui as remboursé ${sum}`, ''] : [`a noté un remboursement de ${sum}`, route(req, s)])
    res.status(201).json(settlementView(req, get('SELECT * FROM settlements WHERE group_id = ? AND id = ?', req.group.id, id)!))
  })
  g.post('/remboursements/:r/confirmation', (req, res) => {
    const s = findSettlement(req)
    if (s.to_id !== req.member.id) throw forbidden('droit.requis', "Seule la personne qui reçoit l'argent peut confirmer.")
    if (!s.confirmed_at) {
      update('settlements', { confirmed_at: now() }, 'group_id = ? AND id = ?', req.group.id, s.id)
      tellSettlement(req, s, [s.from_id], () => [`a bien reçu tes ${money(s.amount_minor, s.currency)}`, 'Remboursement confirmé'])
    }
    emit(req.group.id, { topic: 'expense', id: s.id })
    res.json(settlementView(req, findSettlement(req)))
  })
  g.delete('/remboursements/:r', (req, res) => {
    const s = findSettlement(req)
    if (s.recorded_by !== req.member.id && req.member.role !== 'admin') throw forbidden('droit.requis', "Seuls la personne qui l'a noté et les admins peuvent l'annuler.")
    if (s.confirmed_at) throw conflict('remboursement.confirme', 'Ce remboursement est confirmé : on ne peut plus l\'annuler. Note le remboursement inverse.')
    update('settlements', { deleted_at: now() }, 'group_id = ? AND id = ?', req.group.id, s.id)
    tellSettlement(req, s, [s.from_id, s.to_id], () => [`a annulé un remboursement de ${money(s.amount_minor, s.currency)}`, route(req, s)])
    emit(req.group.id, { topic: 'expense', id: s.id })
    res.json({ ok: true })
  })

  const organised = (req: Request): Row => {
    const e = eventIn(req.group.id, String(req.params.e))
    if (!canEditEvent(e, req.member)) throw forbidden('droit.requis', 'Seuls les organisateurs de cet événement peuvent clore ou rouvrir les comptes.')
    return e
  }
  g.post('/evenements/:e/cloture', (req, res) => {
    const e = organised(req)
    if (!closureOf(req.group.id, e.id)) {
      tx(() => {
        const snapshot = { ...balances(req.group.id, e.id), closed: true, closedAt: now() }
        insert('closures', { id: uid(), group_id: req.group.id, event_id: e.id, snapshot_json: JSON.stringify(snapshot), closed_by: req.member.id, closed_at: snapshot.closedAt })
        journal(req.group.id, req.member.id, `a clos les comptes de « ${e.title} »`)
      })
      emit(req.group.id, { topic: 'expense', id: e.id })
    }
    res.json(balances(req.group.id, e.id))
  })
  g.delete('/evenements/:e/cloture', (req, res) => {
    const e = organised(req)
    if (run('UPDATE closures SET reopened_at = ? WHERE group_id = ? AND event_id = ? AND reopened_at IS NULL', now(), req.group.id, e.id)) {
      journal(req.group.id, req.member.id, `a rouvert les comptes de « ${e.title} »`)
      emit(req.group.id, { topic: 'expense', id: e.id })
    }
    res.json(balances(req.group.id, e.id))
  })
}
