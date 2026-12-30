import { useMyself } from '../../lib/api.ts'

export const useGroupSummary = (g: string) => useMyself().groups.find((x) => x.id === g)
