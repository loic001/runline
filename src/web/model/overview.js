// The board at a glance: the figures of the top and one row per plan. Pure.

/** An agent at work that gave no sign for five minutes or more is stuck. */
export const isStuck = (look) => look === 'quiet';

/** `est`: the estimate of what is in view (a project, or all); `board`: from boardOf. */
export function summaryOf({ est, board }) {
  return {
    est,
    done: est?.done ?? 0,
    total: est?.total ?? 0,
    working: board.crew.working,
    stuck: board.crew.quiet,
    waits: board.needs.length,
  };
}

/**
 * One row per plan: `{ plan, est, working, stuck, waits }`. Stuck: its open tasks that are
 * blocked in their lane file, or whose agents at work all gave no sign for a while.
 * The stuck first, then the latest finish, then those with no estimate, the done last.
 */
export function planRows({ plans, estimates = new Map(), state, board }) {
  const live = Map.groupBy(board.live.filter((b) => b.agent.taskId), (b) => b.agent.taskId);
  const tasks = Map.groupBy(state.tasks, (t) => t.planId);
  const rows = plans.map((plan) => {
    const est = estimates.get(plan.id) ?? null;
    const open = (tasks.get(plan.id) ?? []).filter((t) => !t.done);
    const stuck = open.filter((t) => t.blocked || (live.get(t.id)?.length && live.get(t.id).every((b) => isStuck(b.look)))).length;
    const working = est?.lanes ?? new Set(open.filter((t) => live.get(t.id)?.some((b) => !isStuck(b.look))).map((t) => t.id)).size;
    return { plan, est, working, stuck, waits: est?.waiting.length ?? 0, done: plan.total > 0 && plan.done >= plan.total && !open.length };
  });
  const finish = (r) => r.est?.eta?.p50At ?? -Infinity;
  return rows.sort((a, b) => Number(a.done) - Number(b.done) || b.stuck - a.stuck || finish(b) - finish(a) || a.plan.title.localeCompare(b.plan.title));
}
