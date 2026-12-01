// Attempts stopped in the same second are one event. Only recorded stops count:
// after a restart, the moment of the cut is not known.

export function interruptions(attempts) {
  const groups = [];
  const cuts = attempts.filter((t) => t.reason === 'stopped' && t.endedAt !== null).sort((a, b) => a.endedAt - b.endedAt);
  for (const { id, endedAt, cause } of cuts) {
    let group = groups.at(-1);
    if (!group || endedAt - group.at > 1000) groups.push((group = { id: `stop:${id}`, at: endedAt, attemptIds: [], causes: [] }));
    group.attemptIds.push(id);
    if (cause && !group.causes.includes(cause)) group.causes.push(cause);
  }
  return groups;
}
