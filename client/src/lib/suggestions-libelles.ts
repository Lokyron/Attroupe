import type { TicketKind, TicketStatus } from '../../../shared/api.ts'
export const KIND_LABEL: Record<TicketKind, string> = { idea: 'Idée', change: 'Modification', bug: 'Problème' }
export const STATUS_LABEL: Record<TicketStatus, string> = { new: 'Nouvelle', doing: 'En cours', done: 'Faite', declined: 'Non retenue' }
