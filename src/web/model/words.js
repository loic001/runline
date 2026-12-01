// How a state is shown and said. Colour is never the only sign of it.

export const LOOKS = ['running', 'quiet', 'done', 'ended', 'partial', 'blocked', 'cut', 'unknown'];

const WORDS = {
  running: 'at work', quiet: 'quiet', done: 'done', ended: 'ended, result not stated',
  partial: 'partial', blocked: 'blocked', cut: 'cut', unknown: 'unknown',
};
export const word = (look) => WORDS[look];

export const isLive = (look) => look === 'running' || look === 'quiet';

/** `stale`: the reading stopped, so nobody can be said to be at work. */
export function attemptLook({ state, reason }, stale = false) {
  if (reason === 'no-outcome') return 'ended';
  return stale && isLive(state) ? 'unknown' : state;
}

export function agentLook(agent, attempts, stale = false) {
  if (agent.state === 'unknown' && attempts.at(-1)?.reason === 'no-outcome') return 'ended';
  return attemptLook({ state: agent.state }, stale);
}

/** `{ working, quiet }` in words; nothing when there is nobody. */
export const crewWords = ({ working, quiet }) => [working && `${working} at work`, quiet && `${quiet} quiet`].filter(Boolean).join(', ');

/** done, active, quiet, todo, idle, ended, stopped. Reviews end without a claim: that is not a stop. */
export function phaseLook(phase, agentLooks) {
  if (phase.state === 'active' && !agentLooks.some(isLive)) return 'stopped';
  if (phase.state === 'active' && !agentLooks.includes('running')) return 'quiet';
  const allEnded = agentLooks.length > 0 && agentLooks.every((l) => l === 'done' || l === 'ended');
  return phase.state === 'stopped' && allEnded ? 'ended' : phase.state;
}

const PHASES = {
  done: 'done', active: 'in progress', quiet: 'no recent sign', todo: 'to come', idle: 'done so far',
  ended: 'ended, result not stated', stopped: 'not finished',
};
export const phaseWord = (look) => PHASES[look];

/** Why an attempt stopped, in a few words. */
export function stoppedWhy({ state, cause, evidence }) {
  if (state === 'cut') return `cut, ${cause ?? 'cause unknown'}`;
  if (state === 'unknown') return 'no sign for a long time';
  return [state, evidence.findLast((e) => e.kind === 'result')?.note].filter(Boolean).join(', ');
}

const WHY = {
  result: 'The agent recorded this result.',
  restarted: 'It stopped without a result: a new try began after its last sign. Cause unknown.',
  'recent-sign': 'It gave a sign in the last minutes.',
  'no-recent-sign': 'No sign for a while. Nothing says that it ended.',
  'long-silence': 'No sign for a long time, and nothing says that it ended.',
  'no-sign': 'It never gave a sign.',
  clock: 'Its last sign is in the future: the clocks disagree.',
  'no-outcome': 'It ended. Its result does not say if the work is done.',
  'no-proof': 'It says done, without any proof.',
  'unread-evidence': 'A part of what it recorded cannot be read.',
  'source-error': 'Its source cannot be read now.',
};

export function why({ state, reason, cause }, stale = false) {
  if (stale && isLive(state)) return 'The reading stopped. What it does now is not known.';
  if (reason === 'stopped') return cause ? `${cause[0].toUpperCase()}${cause.slice(1).replace(/\.$/, '')}.` : 'It was stopped. Cause unknown.';
  return WHY[reason] ?? 'Nothing more is known.';
}
