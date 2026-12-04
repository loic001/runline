// The project chosen on the page, and the state seen through it. Pure.

/** Every list of the state that belongs to `project`; all of it for null. */
export function inProject(state, project) {
  if (project === null) return state;
  const mine = (x) => x.project === project;
  const agents = state.agents.filter(mine);
  const ids = new Set(agents.map((a) => a.id));
  const attempts = state.attempts.filter((t) => ids.has(t.agentId));
  const tries = new Set(attempts.map((t) => t.id));
  const interruptions = state.interruptions
    .map((i) => ({ ...i, attemptIds: i.attemptIds.filter((id) => tries.has(id)) }))
    .filter((i) => i.attemptIds.length);
  return {
    ...state, agents, attempts, interruptions,
    sources: state.sources.filter(mine), runs: state.runs.filter(mine), plans: state.plans.filter(mine),
    tasks: state.tasks.filter(mine), needs: state.needs.filter(mine), events: state.events.filter(mine),
  };
}

/**
 * The choices of the switcher: all projects, then each, with what is at work and open.
 * `told`: the projects the server reads, in its order. Empty when it reads one folder.
 */
export function projectChoices(told, state) {
  if (!told?.list?.length) return [];
  const count = (scope) => ({
    working: scope.agents.filter((a) => a.state === 'running').length,
    open: scope.tasks.filter((t) => !t.done).length,
    // A source not read holds tasks the count misses: it is said, never a quiet 0.
    unread: scope.sources.filter((s) => s.error).length,
  });
  const all = state ? count(state) : null;
  return [
    { id: null, label: 'All projects', ...all },
    ...told.list.map((p) => ({ id: p.id, label: p.label, ...(state ? count(inProject(state, p.id)) : null) })),
  ];
}

/** The chosen project, when the server reads it; else all. */
export const knownProject = (told, project) => (project && told?.list?.some((p) => p.id === project) ? project : null);
