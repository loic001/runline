// Where a run is. A phase is done only when the run is recorded as completed, all
// its agents are done and none was refused. A later phase says nothing: they loop.
//   todo, active, stopped (someone did not finish), idle (done so far), done

export function withPhases(run, agents, someRefused) {
  const over = !someRefused && run.endedAt !== null && run.outcome === 'completed';
  const phases = run.phases.map((phase) => ({ ...phase, state: phaseState(agents.filter((a) => a.phaseId === phase.id).map((a) => a.state), over) }));
  const first = (state) => phases.find((p) => p.state === state);
  const waiting = run.endedAt === null ? phases.findLast((p) => p.state === 'idle') ?? first('todo') : null;
  return { ...run, phases, phaseId: (first('active') ?? first('stopped') ?? waiting)?.id ?? null };
}

function phaseState(states, over) {
  if (!states.length) return 'todo';
  if (states.some((s) => s === 'running' || s === 'quiet')) return 'active';
  if (states.some((s) => s !== 'done')) return 'stopped';
  return over ? 'done' : 'idle';
}
