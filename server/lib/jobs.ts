type Job = { name: string; everyMs: number; run: () => void | Promise<void> }
const jobs: Job[] = []
export const addJob = (j: Job) => void jobs.push(j)
export function startJobs(): void {
  for (const j of jobs) setInterval(async () => { try { await j.run() } catch (e) { console.error(`[tâche ${j.name}]`, (e as Error).message) } }, j.everyMs).unref()
}
