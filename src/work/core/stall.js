// A stalled project: nothing runs or merges while open tasks remain (2026-12-06: a project sat
// idle for a day, every open task held behind a person or a refused change, and nothing said so).
// Pure: the queue, what is active and the state of each item in, the stall or null out.

/** After this long stalled, the coordinator says it; a stall shorter than this is the gap between two attempts. */
export const STALL_SAY_MS = 10 * 60_000;
/** A stall that lasts is said again this often. */
export const STALL_AGAIN_MS = 60 * 60_000;

/**
 * @param {{ queue: import('./types.js').Queue, active: string[], items: Record<string, { state: string, cause: string | null }>, paused: string | null }} input
 * @returns {{ open: number, why: string[] } | null}
 */
export function stallOf({ queue, active, items, paused }) {
  const open = queue.items.length + queue.persons.length;
  if (active.length > 0 || open === 0) return null;
  const counts = new Map();
  const count = (line) => counts.set(line, (counts.get(line) ?? 0) + 1);
  for (const item of queue.items) {
    const row = items[item.id];
    if (row?.state === 'stopped' || row?.state === 'held') count(`${row.state}`);
    else if (item.wait) count(`waiting: ${item.wait.kind}`);
    else count(`ready, not started${row?.cause ? `: ${row.cause}` : ''}`);
  }
  const why = [
    ...(paused ? [`the project is paused by ${paused}`] : []),
    ...[...counts].map(([line, n]) => `${n} ${line}`),
    ...(queue.persons.length ? [`${queue.persons.length} for a person`] : []),
    ...queue.refused.map((r) => `${r.change} refused: ${r.reason}`),
  ];
  return { open, why };
}
