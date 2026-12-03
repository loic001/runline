// `runline work report` (task 6b.2, not given to a builder yet): from the record of a run, tasks
// per hour, ready to merged, merged to each stage, idle slot time, failed attempts, usage, and
// the time waited by cause, which add up to the run. Pure: the `events` table in, numbers out.

/**
 * @param {{ events: { at: number, item: string, state: string, cause: string | null, machine?: string, stage?: string }[], attempts: object[], usage: object[], slots: number, from: number, to: number }} record
 * @returns {{ tasksPerHour: number, readyToMerged: number[], mergedToStage: Record<string, number[]>, idleSlotShare: number, failedAttempts: number, waits: Record<string, number> }}
 */
export function reportOf(record) {
  throw new Error('not built: 6b.2');
}
