import { h } from '../lib/h.js';
import { phaseWord } from '../model/words.js';

/** Where each run is: its steps, the current one in the strong colour. */
export function runStrips({ runs, filter, act }) {
  return h('section', { class: 'runs', 'aria-label': 'Steps' }, runs.map((run) => {
    const chosen = filter.run === run.id;
    const at = run.phases.findIndex((p) => p.here);
    return h('div', { class: 'run', key: run.id },
      h('button', { class: 'run-name', 'aria-pressed': String(chosen), title: chosen ? 'Show every run' : 'Show only this run in the timeline', onclick: () => act.filter({ run: chosen ? null : run.id }) }, run.title, run.outcome && run.outcome !== 'completed' ? h('span', { class: 'run-end' }, run.outcome) : null),
      h('ol', { class: 'phases', style: { '--steps': String(run.phases.length) } }, run.phases.map((p) => h('li', {
        key: p.id, class: `phase ${p.look}${p.here ? ' here' : ''}`, 'aria-current': p.here ? 'step' : null, title: `${p.title}: ${phaseWord(p.look)}`,
      }, h('span', { class: 'phase-name' }, p.title), h('span', { class: 'phase-note' }, p.note || (p.look === 'todo' ? '' : phaseWord(p.look)))))),
      at >= 0 ? h('p', { class: 'phase-count' }, `Step ${at + 1} of ${run.phases.length}`) : null);
  }));
}
