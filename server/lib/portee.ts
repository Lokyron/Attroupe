// Contrôles de portée et petits utilitaires partagés par les ressources d'un groupe.
import { get, type Row } from './db.ts'
import { groupUserIds } from './domain.ts'
import { HttpError, notFound } from './http.ts'

export function eventIn(groupId: string, id: string): Row {
  const e = get('SELECT * FROM events WHERE group_id = ? AND id = ?', groupId, id)
  if (!e) throw notFound('evenement.introuvable', "Cet événement n'existe pas dans ce groupe.")
  return e
}
export const eventTitle = (groupId: string, id: string | null): string | null =>
  id ? (get('SELECT title FROM events WHERE group_id = ? AND id = ?', groupId, id)?.title ?? null) : null

export function memberIn(groupId: string, id: string, activeOnly = false): Row {
  const m = get('SELECT * FROM memberships WHERE group_id = ? AND id = ?', groupId, id)
  if (!m || (activeOnly && m.status !== 'active')) throw notFound('membre.introuvable', "Cette personne n'est pas dans le groupe. Choisis-en une autre.")
  return m
}

export const others = (groupId: string, userId: string) => groupUserIds(groupId).filter((u) => u !== userId)

export const tooMany = (message: string) => new HttpError(409, 'limite.atteinte', message)
