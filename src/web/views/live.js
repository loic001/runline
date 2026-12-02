import { h } from '../lib/h.js';
import { NO_FILTER } from '../model/lanes.js';
import { isStuck } from '../model/overview.js';
import { span } from '../model/time.js';
import { emptyList, shortList } from './gaps.js';
import { machineChip } from './machines.js';

const FIRST = 10; // rows shown before a click

/**
 * The agents at work, one line each. `show`: 'all' or 'stuck'; `filter.machine`: one
 * machine; `machines`: the list, for the choice of one; `all`: every row, not the first ten.
 */
export function liveList({ live, now, status, pending, failed, act, many = false, machines = [], filter = NO_FILTER, show = 'all', all = false }) {
  const reading = status === 'live' || status === 'opening';
  const gaps = reading ? { pending, failed } : {};
  const stuck = live.filter((b) => isStuck(b.look));
  const chosen = (show === 'stuck' ? stuck : live).filter((b) => !filter.machine || b.machine === filter.machine);
  const shown = all ? chosen : chosen.slice(0, FIRST);
  return h('section', { class: 'live', id: 'agents', 'aria-labelledby': 'agents-title' },
    h('div', { class: 'section-head' },
      h('h2', { id: 'agents-title' }, live.length ? `Agents at work (${live.length})` : 'Agents at work'),
      live.length ? choices({ live, stuck, show, filter, machines, many, act }) : null),
    shown.length ? h('ul', { class: 'rows' }, shown.map((b) => h('li', { key: b.id },
      h('button', { class: 'row', title: [b.label, b.lane, b.run].filter(Boolean).join(', '), onclick: (e) => act.select(b.agentId, b.id, e) },
        h('span', { class: 'row-name' }, machineChip(b.machine, many), h('i', { class: `dot ${b.look}`, 'aria-hidden': 'true' }), h('b', null, b.label)),
        h('span', { class: 'row-doing' }, firstLine(b.attempt.doing)),
        h('span', { class: 'row-time' }, span(now - b.from)),
        h('span', { class: `row-sign ${isStuck(b.look) ? 'bad' : ''}` }, sign(b, now))))))
      : live.length ? h('p', { class: 'none' }, show === 'stuck' ? `No agent stuck${filter.machine ? ` on ${filter.machine}` : ''}.` : `No agent at work on ${filter.machine}.`)
        : emptyList({ ...gaps, nothing: status === 'opening' ? 'Reading.' : reading ? 'No agent at work.' : 'What agents do now is not known: the reading stopped.' }),
    shown.length < chosen.length || (all && chosen.length > FIRST) ? h('button', { class: 'link all', 'aria-expanded': String(all), onclick: () => act.fold('agents') }, all ? 'Show less' : `Show ${chosen.length - shown.length} more`) : null,
    live.length ? shortList(gaps) : null);
}

/** All, stuck, then each machine that has agents at work. */
function choices({ live, stuck, show, filter, machines, many, act }) {
  const count = (n) => h('span', { class: 'count' }, String(n));
  const on = (yes) => String(Boolean(yes));
  const names = many ? machines.map((m) => m.name).filter((name) => name === filter.machine || live.some((b) => b.machine === name)) : [];
  return h('div', { class: 'segments', role: 'group', 'aria-label': 'Show agents' },
    h('button', { key: 'all', 'aria-pressed': on(show !== 'stuck' && !filter.machine), onclick: () => {
      if (filter.machine) act.filter({ machine: null });
      act.showAgents('all');
    } }, 'All', count(live.length)),
    h('button', { key: 'stuck', class: stuck.length ? 'bad' : null, 'aria-pressed': on(show === 'stuck'), onclick: () => act.showAgents(show === 'stuck' ? 'all' : 'stuck') }, 'Stuck', count(stuck.length)),
    names.map((name) => h('button', { key: `m ${name}`, 'aria-pressed': on(filter.machine === name), onclick: () => act.filter({ machine: filter.machine === name ? null : name }) },
      name, count(live.filter((b) => b.machine === name).length))));
}

const firstLine = (text) => (text ?? '').split('\n').find((l) => l.trim())?.trim() ?? '';

const sign = (b, now) => {
  const ago = span(now - (b.attempt.lastSignAt ?? b.from));
  return isStuck(b.look) ? `stuck, no sign for ${ago}` : `last sign ${ago} ago`;
};
