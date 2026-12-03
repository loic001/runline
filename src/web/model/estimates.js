// The estimates of the state, and how they are said. Computed again when the state
// changes or a minute passes; the draws are seeded, so the words do not flicker.

import { forecast } from '../../core/eta.js';
import { clock, day, span } from './time.js';

const MINUTE = 60_000;
let held = { state: null, minute: null, people: null, value: null };

/** `forecast` of the core, kept while nothing changes. */
export function estimatesOf(state, now, people = []) {
  const minute = Math.floor(now / MINUTE);
  const key = people.join('\n');
  if (held.state !== state || held.minute !== minute || held.people !== key) {
    held = { state, minute, people: key, value: forecast(state, { now: minute * MINUTE, people }) };
  }
  return held.value;
}

/** A clock time; `tomorrow` before it when it falls on the next day, its date when later. */
export function around(t, now) {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  const on = new Date(t).toDateString();
  if (on === new Date(now).toDateString()) return clock(t);
  return on === next.toDateString() ? `tomorrow ${clock(t)}` : `${day(t)} ${clock(t)}`;
}

/** `finishes around 18:40 (P90 21:10) · based on 23 tasks · medium`, or why there is none. */
export function finishWords(est, now) {
  if (!est.eta) return est.says;
  const { p50At, p90At, basedOn, confidence } = est.eta;
  return `finishes around ${around(p50At, now)} (P90 ${around(p90At, now)}) · based on ${basedOn} ${basedOn === 1 ? 'task' : 'tasks'} · ${confidence}`;
}

/** The same in durations: `in about 2 h 10 min, 4 h at worst in 9 runs of 10`. */
export function durationWords(est) {
  if (!est.eta) return null;
  return `in about ${span(est.eta.p50)}, ${span(est.eta.p90)} in 9 runs of 10`;
}

/** Pace and agents: `4.2 tasks an hour lately · 3 at work`. */
export function paceWords(est) {
  const rate = est.pace.perHour;
  const told = rate === 0 ? 'no task ticked in 6 h' : `${rate < 10 ? rate.toFixed(1) : Math.round(rate)} tasks an hour lately`;
  return `${told} · ${est.lanes} at work`;
}

/** `done/total`, then the finish. */
export const countWords = (est) => `${est.done}/${est.total}`;
