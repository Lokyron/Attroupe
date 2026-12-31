// Parcours des demandes : une suggestion se discute, une évolution se développe, un problème se répare. Lu par le serveur et par l'interface.
export type TicketKind = 'suggestion' | 'evolution' | 'bug'
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
interface Step { id: string; label: string }
const s = (id: string, label: string): Step => ({ id, label })
/** `steps` : le chemin normal, la dernière étape termine la demande. `ends` : les autres fins. */
export const FLOW: Record<TicketKind, { label: string; plural: string; steps: Step[]; ends: Step[] }> = {
  suggestion: { label: 'Suggestion', plural: 'Suggestions', steps: [s('unread', 'À lire'), s('talk', 'En discussion'), s('kept', 'Retenue')], ends: [s('refused', 'Non retenue')] },
  evolution: { label: 'Évolution', plural: 'Évolutions', steps: [s('study', 'À étudier'), s('planned', 'Prévue'), s('dev', 'En développement'), s('testing', 'En test'), s('live', 'En ligne')], ends: [s('dropped', 'Abandonnée')] },
  bug: { label: 'Problème', plural: 'Problèmes', steps: [s('reported', 'Signalé'), s('confirmed', 'Confirmé'), s('fixing', 'En correction'), s('check', 'À vérifier'), s('fixed', 'Résolu')], ends: [s('unseen', 'Pas reproduit'), s('notbug', 'Pas un bug')] },
}
export const KINDS = Object.keys(FLOW) as TicketKind[]
export const PRIORITY: Record<Priority, string> = { urgent: 'Urgente', high: 'Haute', normal: 'Normale', low: 'Basse' }
export const PRIORITIES = Object.keys(PRIORITY) as Priority[]
export const stepsOf = (kind: TicketKind) => [...FLOW[kind].steps, ...FLOW[kind].ends]
export const firstStep = (kind: TicketKind) => FLOW[kind].steps[0]!.id
export const stepLabel = (kind: TicketKind, step: string) => stepsOf(kind).find((x) => x.id === step)?.label ?? step
export const isClosed = (kind: TicketKind, step: string) => FLOW[kind].steps.at(-1)!.id === step || FLOW[kind].ends.some((x) => x.id === step)
