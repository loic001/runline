// Where a run is. A phase is done only when all its agents are, none was refused,
// and something shows it is over: a later phase began, or the run ended.
//   todo, active, stopped (someone did not finish), idle (nothing says it is over), done

export function withPhases(run, agents, someRefused) {
  const started = run.phases.map((p) => agents.filter((a) => a.phaseId === p.id));
  const phases = run.phases.map((phase, i) => {
    const states = started[i].map((a) => a.state);
    const over = !someRefused && (run.endedAt !== null || started.slice(i + 1).some((later) => later.length));
    return { ...phase, state: phaseState(states, over) };
  });
  const current = ['active', 'stopped', 'idle', 'todo'].map((s) => phases.find((p) => p.state === s)).find(Boolean);
  const onlyLeftovers = run.endedAt !== null && current?.state === 'todo';
  return { ...run, phases, phaseId: current && !onlyLeftovers ? current.id : null };
}

function phaseState(states, over) {
  if (!states.length) return 'todo';
  if (states.some((s) => s === 'running' || s === 'quiet')) return 'active';
  if (states.some((s) => s !== 'done')) return 'stopped';
  return over ? 'done' : 'idle';
}
