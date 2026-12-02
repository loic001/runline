// What is chosen, in the part of the address after #. It can be kept or sent.

import { LOOKS } from './words.js';

const YEAR = 366 * 24 * 3_600_000;
/** What folds and opens on the board. */
export const FOLDS = ['plans', 'needs', 'agents', 'stopped', 'timeline'];

/**
 * `only`: the machine filter; `machine`: the machine open in the drawer; `project`: the project chosen.
 * `open`: the sections opened (FOLDS); `agents`: 'stuck' when only those are shown.
 */
export function writeAddress({ agent, attempt, plan, machine = null, text, looks, run, only = null, view, project = null, open = [], agents = 'all' }) {
  const out = new URLSearchParams();
  const set = (name, value) => value && out.set(name, value);
  set('p', project);
  set('agent', agent);
  set('attempt', attempt);
  set('plan', plan);
  set('machine', machine);
  set('q', text);
  set('show', looks.join(','));
  set('run', run);
  set('only', only);
  if (view) set('span', view.span === null ? 'all' : String(Math.round(view.span)));
  if (view?.end) set('end', String(Math.round(view.end)));
  set('open', FOLDS.filter((f) => open.includes(f)).join(','));
  if (agents === 'stuck') set('agents', agents);
  return out.size ? `#${out}` : '';
}

export function readAddress(hash) {
  const all = new URLSearchParams(hash.slice(1));
  return {
    agent: all.get('agent'), attempt: all.get('attempt'), plan: all.get('plan'), machine: all.get('machine'), project: all.get('p') || null,
    text: all.get('q') ?? '', run: all.get('run'), only: all.get('only'),
    looks: (all.get('show') ?? '').split(',').filter((l) => LOOKS.includes(l)),
    view: readView(all.get('span'), all.get('end')),
    open: (all.get('open') ?? '').split(',').filter((f) => FOLDS.includes(f)),
    agents: all.get('agents') === 'stuck' ? 'stuck' : 'all',
  };
}

function readView(span, end) {
  if (span === 'all') return { span: null, end: null };
  const fine = (v) => Number.isFinite(v) && v > 0;
  const [ms, to] = [Number(span), end === null ? null : Number(end)];
  return fine(ms) && ms < YEAR && (to === null || fine(to)) ? { span: ms, end: to } : null;
}
