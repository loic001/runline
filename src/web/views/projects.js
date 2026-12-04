import { h } from '../lib/h.js';
import { countWords, durationWords, finishWords, paceWords } from '../model/estimates.js';

/** All projects, then each, with what works and what is open. Nothing for one folder. */
export function projectSwitch({ choices, chosen, act }) {
  if (!choices.length) return null;
  return h('nav', { class: 'projects', 'aria-label': 'Projects' },
    h('ul', null, choices.map((c) => h('li', { key: c.id ?? '*' },
      h('button', { class: 'project', 'aria-pressed': String(c.id === chosen), onclick: () => act.project(c.id) },
        h('b', null, c.label),
        c.open === undefined ? null : h('span', { class: 'project-count' }, counts(c)))))));
}

const counts = ({ working, open, unread }) => [working ? `${working} at work` : null, `${open} open`, unread ? `${unread} ${unread === 1 ? 'source' : 'sources'} not read` : null].filter(Boolean).join(' · ');

/**
 * When the work should end: one line per project in view, and for all of them.
 * `lines`: `[{ key, label, est }]`.
 */
export function finishLines({ lines, now }) {
  if (!lines.length) return null;
  return h('section', { class: 'finish', 'aria-label': 'When the work ends' },
    h('ul', null, lines.map(({ key, label, est }) => h('li', { key, class: 'finish-line' },
      h('p', null, h('b', null, label), ` ${countWords(est)} · `, h('span', { class: est.eta ? 'finish-eta' : 'soft' }, finishWords(est, now))),
      h('p', { class: 'soft' }, [durationWords(est), paceWords(est), ...est.limits].filter(Boolean).join(' · '))))),
    howPanel());
}

/** The method, in a few lines; docs/estimates.md has it all. */
export function howPanel() {
  return h('details', { class: 'how' },
    h('summary', null, 'How the finish is estimated'),
    h('ul', null,
      h('li', null, 'Measured, never guessed: a finished task lasts from the first sign of the agent that took it (or the start written in its lane file) to the commit that ticked its box. Tasks without both ends are left out; from 20 durations on, those above the 95th percentile are dropped.'),
      h('li', null, 'Left to do: open tasks, less those that wait for a person (their title names a person, Loïc, a decision, a signature or an approval, or their lane file says blocked). Those are listed apart and never in the estimate.'),
      h('li', null, 'A thousand runs draw a duration for each task left from those measured (of the plan when it has 8, else of its project, else of all), and share them among the agents at work now. P50: half of the runs end before; P90: nine of ten.'),
      h('li', null, 'Confidence: low under 10 durations, medium under 30, high from 30. Under 3, no estimate. The pace is the tasks ticked an hour over the last 6 hours, the last hours weighing more.')));
}
