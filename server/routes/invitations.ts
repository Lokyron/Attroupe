import type { Express, Router } from 'express'
import { z } from 'zod'
import type { InvitationPreview, InvitationReceived, InvitationSent } from '../../shared/api.ts'
import { config } from '../lib/config.ts'
import { decrypt, encrypt, hash, newToken } from '../lib/crypto.ts'
import { all, get, insert, now, run, tx, uid, update, type Row } from '../lib/db.ts'
import { sendMail } from '../lib/deliver.ts'
import { emit, groupSummary, groupUserIds, journal, markSubjectRead, notify } from '../lib/domain.ts'
import { forbidden, HttpError, notFound, parse, requireAdmin, requireUser, throttle, zText, zTextOrNull } from '../lib/http.ts'
import { quote } from '../lib/textes.ts'

const TTL = 14 * 864e5
const linkUrl = (token: string) => `${config.baseUrl}/invitation#jeton=${token}`

/** Annule les invitations en attente créées par ce membre (départ, retrait, rétrogradation). */
export const revokeInvitations = (groupId: string, membershipId: string) =>
  run("UPDATE invitations SET status = 'revoked' WHERE group_id = ? AND created_by = ? AND status = 'pending'", groupId, membershipId)

const sent = (i: Row): InvitationSent => {
  const status = i.status === 'pending' && i.expires_at <= now() ? 'expired' : i.status
  return { id: i.id, kind: i.kind, target: i.target_label, role: i.role, status, url: i.kind === 'link' && status === 'pending' ? linkUrl(decrypt(i.token_enc)) : null, createdAt: i.created_at, expiresAt: i.expires_at }
}

const PENDING = `SELECT i.*, g.name, g.emoji, g.color, u.display_name inviter,
    (SELECT count(*) FROM memberships x WHERE x.group_id = g.id AND x.status = 'active') members
  FROM invitations i JOIN groups g ON g.id = i.group_id AND g.deleted_at IS NULL
  JOIN memberships m ON m.id = i.created_by JOIN users u ON u.id = m.user_id
  WHERE i.status = 'pending' AND i.expires_at > ?`
const preview = (r: Row): InvitationPreview => ({ groupName: r.name, groupEmoji: r.emoji, groupColor: r.color, invitedBy: r.inviter, memberCount: r.members })

/** Invitations par pseudo qui m'attendent. Celles par e-mail ne s'acceptent qu'avec le jeton reçu. */
export const receivedInvitations = (user: Row) =>
  all(`${PENDING} AND i.kind = 'username' AND i.target_user_id = ?
    AND NOT EXISTS (SELECT 1 FROM memberships y WHERE y.group_id = i.group_id AND y.user_id = i.target_user_id AND y.status = 'active')
    ORDER BY i.created_at DESC`, now(), user.id)
const received = (user: Row, id: string) => {
  const i = receivedInvitations(user).find((x) => x.id === id)
  if (!i) throw notFound('invitation.introuvable', "Cette invitation n'est plus disponible.")
  return i
}

/** Fait entrer le compte dans le groupe (réactive l'ancienne appartenance s'il y en a une). */
function join(invitation: Row, user: Row) {
  const groupId = invitation.group_id as string
  const joined = tx(() => {
    const m = get('SELECT * FROM memberships WHERE group_id = ? AND user_id = ?', groupId, user.id)
    const id = m?.id ?? uid()
    if (m?.status !== 'active') {
      if (m) update('memberships', { status: 'active', role: invitation.role, joined_at: now(), ended_at: null }, 'id = ? AND group_id = ?', id, groupId)
      else insert('memberships', { id, group_id: groupId, user_id: user.id, role: invitation.role, joined_at: now() })
      journal(groupId, id, `${user.display_name} a rejoint le groupe.`)
    }
    if (invitation.kind !== 'link') update('invitations', { status: 'accepted' }, 'id = ? AND group_id = ?', invitation.id, groupId)
    return m?.status !== 'active'
  })
  markSubjectRead(user.id, `invitation:${invitation.id}`)
  if (joined) {
    emit(groupId, { topic: 'group', id: groupId })
    const g = get('SELECT name FROM groups WHERE id = ?', groupId)!
    notify({ users: groupUserIds(groupId), kind: 'member_joined', groupId, title: `${user.display_name} a rejoint ${quote(g.name)}`, body: 'Souhaite-lui la bienvenue !', link: `/g/${groupId}/membres`, actorId: user.id, subject: `member:${user.id}` })
  }
  return groupSummary(get('SELECT * FROM groups WHERE id = ?', groupId)!, get('SELECT * FROM memberships WHERE group_id = ? AND user_id = ?', groupId, user.id)!)
}

const byToken = (body: unknown) => {
  const { token } = parse(z.strictObject({ token: zText(200) }), body)
  const i = get(`${PENDING} AND i.token_hash = ?`, now(), hash(token))
  if (!i) throw new HttpError(410, 'invitation.morte', "Cette invitation n'est plus valable. Demande un nouveau lien.")
  return i
}

export function invitationPublicRoutes(app: Express): void {
  app.post('/api/invitations/apercu', (req, res) => res.json(preview(byToken(req.body))))
  app.post('/api/invitations/acceptation', requireUser, (req, res) => {
    const i = byToken(req.body)
    if (i.kind === 'email' && (!req.user.email_verified_at || req.user.email.toLowerCase() !== i.target_email))
      throw forbidden('invitation.autre_compte', "Cette invitation vise une autre adresse. Connecte-toi avec le compte de l'adresse invitée et confirme-la.")
    // Un lien partagé ne rouvre pas la porte à quelqu'un qu'on a retiré : il faut l'inviter nommément.
    if (i.kind === 'link' && get("SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ? AND status = 'removed'", i.group_id, req.user.id))
      throw forbidden('invitation.retire', "Tu as été retiré de ce groupe. Demande à un admin de t'inviter par ton pseudo.")
    res.json(join(i, req.user))
  })
}

export function myInvitationRoutes(app: Express): void {
  app.get('/api/moi/invitations', (req, res) => {
    res.json(receivedInvitations(req.user).map((i): InvitationReceived => ({ id: i.id, ...preview(i), message: i.message, createdAt: i.created_at })))
  })
  app.post('/api/moi/invitations/:id/acceptation', (req, res) => res.json(join(received(req.user, String(req.params.id)), req.user)))
  app.post('/api/moi/invitations/:id/refus', (req, res) => {
    const i = received(req.user, String(req.params.id))
    update('invitations', { status: 'declined' }, 'id = ?', i.id)
    markSubjectRead(req.user.id, `invitation:${i.id}`)
    res.json({ ok: true })
  })
}

export function invitationRoutes(group: Router): void {
  group.get('/invitations', requireAdmin, (req, res) => {
    res.json(all('SELECT * FROM invitations WHERE group_id = ? ORDER BY created_at DESC, rowid DESC', req.group.id).map(sent))
  })
  group.post('/invitations', requireAdmin, (req, res) => {
    const b = parse(z.strictObject({
      emails: z.array(z.string().trim().toLowerCase().pipe(z.email().max(200))).min(1).max(20).optional(),
      username: zText(30).optional(), link: z.literal(true).optional(),
      role: z.enum(['admin', 'member']).default('member'), message: zTextOrNull(500).optional(),
    }).refine((x) => [x.emails, x.username, x.link].filter(Boolean).length === 1 && !(x.link && x.role === 'admin')), req.body)
    throttle(`invitation:${req.user.id}`, 60, b.emails?.length ?? 1)
    const g = req.group
    const create = (row: Record<string, string | null>) => {
      const id = uid()
      insert('invitations', { id, group_id: g.id, role: b.role, message: b.message ?? null, created_by: req.member.id, created_at: now(), expires_at: new Date(Date.now() + TTL).toISOString(), ...row } as Record<string, string>)
      return id
    }
    if (b.link) {
      const token = newToken()
      const id = create({ kind: 'link', token_hash: hash(token), token_enc: encrypt(token) })
      return void res.status(201).json(sent(get('SELECT * FROM invitations WHERE id = ? AND group_id = ?', id, g.id)!))
    }
    if (b.emails) {
      for (const email of new Set(b.emails)) {
        const token = newToken()
        create({ kind: 'email', target_email: email, target_label: email, token_hash: hash(token) })
        void sendMail(email, `${req.user.display_name} t'invite dans « ${g.name} »`, `${b.message ? `${b.message}\n\n` : ''}Rejoins le groupe sur Attroupe :\n${linkUrl(token)}`)
      }
    } else {
      // La ligne est créée même si le pseudo n'existe pas : rien ne distingue les deux cas.
      const user = get('SELECT * FROM users WHERE username = ? AND deleted_at IS NULL', b.username!)
      const id = create({ kind: 'username', target_user_id: user?.id ?? null, target_label: b.username! })
      if (user && !get("SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ? AND status = 'active'", g.id, user.id))
        notify({ users: [user.id], kind: 'invitation_received', groupId: g.id, title: `${req.user.display_name} t’invite dans ${quote(g.name)}`, body: 'Accepte ou refuse l’invitation dans Attroupe.', link: '/invitations', actorId: req.user.id, subject: `invitation:${id}` })
    }
    res.status(202).json({ ok: true })
  })
  group.delete('/invitations/:id', requireAdmin, (req, res) => {
    if (!run("UPDATE invitations SET status = 'revoked' WHERE id = ? AND group_id = ?", String(req.params.id), req.group.id))
      throw notFound('invitation.introuvable', "Cette invitation n'existe pas.")
    res.json({ ok: true })
  })
}
