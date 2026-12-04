// The work of a fleet as the page says it. Pure: the state in, words and lists out.
// The state carries `work` on the source that read status.json (docs/contract.md, "The work of a fleet").

import { span, when } from './time.js';

/** Why an item is where it is, in words. A cause that is not here is said as it is written. */
const CAUSES = {
  slots: 'no slot is free',
  machine: 'no machine can take it now',
  usage: 'the account is at its limit',
  owner: 'another item holds its folders',
  person: 'it waits for a person',
  head: 'the project has no integration branch yet',
  order: 'it waits for the item before it',
  depends: 'it waits for what it depends on',
};
export const causeWords = (cause) => (cause ? CAUSES[cause] ?? cause : null);

/** `{ answering, at, coordinator, machines, items, merged, limited }`, or null when no source of the state read any work. */
export function workOf(state) {
  const source = state.sources.filter((s) => s.work).toSorted((a, b) => (b.work.at ?? -1) - (a.work.at ?? -1))[0];
  if (!source) return null;
  const { work } = source;
  const titles = new Map(work.items.map((i) => [i.id, i.title]));
  return {
    // A source that cannot be read keeps its last work: that is not an answer.
    answering: work.answering && source.status === 'ok',
    at: work.at, coordinator: work.coordinator,
    machines: new Map(work.machines.map((m) => [m.name, { ...m, items: m.items.map((id) => ({ id, title: titles.get(id) ?? null })) }])), items: work.items, merged: work.merged,
    limited: limitedOf(work.machines, state.now),
  };
}

/** The pace of an account, in words. */
export function paceWords(pace, now) {
  const until = (t) => (t === null || t === undefined ? '' : ` until ${when(t, now)}`);
  switch (pace.kind) {
    case 'half': return `half pace: ${pace.percent} % of its ${pace.window} used`;
    case 'none': return `no room left: ${pace.percent} % of its ${pace.window} used${until(pace.resetAt)}`;
    case 'paused': return `paused${until(pace.resetAt)}`;
    case 'unread': return 'its usage is not read';
    default: return 'full pace';
  }
}

/** The accounts that are the bottleneck of the estimate: at half pace, with no room, or paused, with machines at work on them. */
function limitedOf(machines, now) {
  const slowed = machines.filter((m) => m.account && m.slots > 0 && ['half', 'none', 'paused'].includes(m.pace.kind));
  return [...Map.groupBy(slowed, (m) => m.account)].map(([account, own]) => {
    const { pace } = own[0];
    const said = {
      half: `${account} is at half pace: ${pace.percent} % of its ${pace.window} used`,
      none: `${account} has no room left: ${pace.percent} % of its ${pace.window} used${pace.resetAt ? ` until ${when(pace.resetAt, now)}` : ''}`,
      paused: `${account} is paused${pace.resetAt ? ` until ${when(pace.resetAt, now)}` : ''}`,
    };
    return { account, pace, machines: own.map((m) => m.name), words: said[pace.kind] };
  });
}

/** What a machine of the fleet does, in the cell of its row. */
export function slotsWords(m) {
  if (m.slots === 0) return 'shown only';
  return [`${m.running} of ${m.slots} slots`, m.drained && `drained by ${m.drained.by}`, m.away && `away, ${m.away}`, m.pace.kind !== 'free' && m.account && paceShort(m.pace)].filter(Boolean).join(', ');
}
const paceShort = (pace) => ({ half: 'half pace', none: 'no room left', paused: 'paused', unread: 'usage not read' })[pace.kind] ?? null;

/** `running on alpha, attempt 2, 1 failed try`, or its wait or its hold. */
export function itemWords(item) {
  const attempt = item.attempt?.match(/\/a(\d+)$/)?.[1];
  const tries = item.failures ? `${item.failures} failed ${item.failures === 1 ? 'try' : 'tries'}` : null;
  const parts = item.state === 'running'
    ? [`running on ${item.machine ?? 'a machine'}`, attempt && `attempt ${attempt}`, tries]
    : [item.state, ...(item.state === 'held' || item.state === 'stopped' ? [item.cause] : [causeWords(item.cause)]), tries];
  return parts.filter(Boolean).join(', ');
}

/** How long a lease has left, or that it is gone. */
export const leaseWords = (lease, now) => (lease.expiresAt > now ? `until ${when(lease.expiresAt, now)}` : `lost ${span(now - lease.expiresAt)} ago`);

/** What a list of evidence says at a glance: `tested: 2 commands, green`, or `tested: 1 of 2 red`. */
export function testedWords(evidence) {
  const red = evidence.filter((e) => e.code !== 0).length;
  const n = evidence.length;
  return red ? `tested: ${red} of ${n} red` : `tested: ${n} command${n === 1 ? '' : 's'}, green`;
}
