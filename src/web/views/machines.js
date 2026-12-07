// The machines: a row each on the board, one in the drawer, a chip on agents.

import { h } from '../lib/h.js';
import { span, when } from '../model/time.js';
import { word } from '../model/words.js';
import { machineWord, percent, size } from '../model/machines.js';
import { leaseWords, paceWords, slotsWords } from '../model/work.js';
import { coordinatorNote } from './work.js';

/** The machine of an agent, small. Nothing when there is one machine. */
export const machineChip = (name, many) => (many && name ? h('span', { class: 'mchip', title: `On ${name}` }, name) : null);

/** The last samples as small bars; `of` picks the value, 0 to 1. */
export function spark(history, of, label) {
  const points = history.slice(-60);
  return h('span', { class: 'spark', role: 'img', 'aria-label': label },
    points.map((p, i) => {
      const v = of(p);
      return h('i', { key: String(i), class: v === null ? 'gap' : v >= 1 ? 'over' : null, style: { height: `${v === null ? 0 : Math.max(4, Math.round(Math.min(1, v) * 100))}%` } });
    }));
}
const loadPart = (p) => (p.load === null ? null : p.load / 1.5); // full at saturation

/** One row per machine: its state in words, CPU, load for its cores, its agents. Then where to send the next task. */
export function machineList({ machines, filter, now, act }) {
  const { list, many, next, coordinator } = machines;
  if (!list.length) return null;
  const works = Boolean(coordinator?.answering); // a column for the work, when the coordinator is heard
  return h('section', { class: 'machines', 'aria-labelledby': 'machines-title' },
    h('h2', { id: 'machines-title' }, many ? `Machines (${list.length})` : 'This machine'),
    h('table', { class: 'table machine-table' },
      h('thead', null, h('tr', null, ['Machine', 'State', 'CPU', 'Load', 'Agents', ...(works ? ['Work'] : [])].map((name) => h('th', { scope: 'col', key: name }, name)))),
      h('tbody', null, list.map((m) => machineRow(m, { filter, now, act, works })))),
    coordinatorNote({ work: coordinator, now }),
    next ? h('p', { class: next.name ? 'next' : 'next none-free' }, h('b', null, 'Next task: '), next.why) : null);
}

function machineRow(m, { filter, now, act, works }) {
  const only = filter.machine === m.name;
  const down = m.look === 'unreachable';
  const state = down ? `unreachable since ${when(m.downSince, now)}` : machineWord(m.look);
  const crew = down ? 'not known' : crewOf(m);
  return h('tr', { key: m.name, class: `mrow ${m.look}${only ? ' only' : ''}` },
    h('th', { scope: 'row' },
      h('button', { class: 'machine-open', 'aria-label': `${m.name}, ${state}, ${crew}. Open the machine`, onclick: (e) => act.openMachine(m.name, e) },
        h('i', { class: `mdot ${m.look}`, 'aria-hidden': 'true' }), h('b', null, m.name)),
      m.local ? h('span', { class: 'soft' }, ' here') : null),
    h('td', { class: `mstate ${m.look}` }, down ? 'unreachable' : machineWord(m.look)),
    h('td', { class: 'num' }, percent(m.cpu)),
    h('td', { class: 'num' }, m.metrics?.load && m.metrics.cores ? `load ${m.metrics.load[0].toFixed(1)} / ${m.metrics.cores}` : '–'),
    h('td', { class: 'mcrew' }, crew || 'none'),
    works ? h('td', { class: 'mwork' }, m.work ? slotsWords(m.work) : '–') : null);
}

/** `2 at work, 1 stuck`. */
const crewOf = ({ working, quiet }) => [working && `${working} at work`, quiet && `${quiet} stuck`].filter(Boolean).join(', ');

/** One machine in the drawer: its load with history, its agents, its sources. */
export function machineView({ machine: m, notes, now, act, filter }) {
  const metrics = m.metrics;
  const fact = (name, value) => (value === null || value === undefined ? null : h('div', { key: name }, h('dt', null, name), h('dd', null, value)));
  const series = (title, of, value) => h('section', { class: 'series', key: title },
    h('h3', null, title, h('span', { class: 'soft' }, ` ${value}`)), spark(m.history, of, `${title}, the last ${m.history.length} readings`));
  const groups = [
    ['At work', m.agents.filter((b) => b.look === 'running')],
    ['Quiet', m.agents.filter((b) => b.look === 'quiet')],
    ['Ended or stopped', m.agents.filter((b) => b.look !== 'running' && b.look !== 'quiet')],
  ];
  const only = filter.machine === m.name;
  return h('div', { class: 'drawer-body machine' },
    h('p', { class: 'why' }, h('b', { class: `mstate ${m.look}` }, machineWord(m.look)),
      m.look === 'unreachable' ? ` since ${when(m.downSince, now)}.${metrics ? ' Its last state is shown, greyed.' : ''}` : ` ${m.why}`),
    m.error ? h('p', { class: 'note bad' }, m.error) : null,
    h('dl', { class: 'facts' },
      fact('Where', m.local ? 'This machine, read here' : m.via === 'sync' ? `Read from its sync with the coordinator, no ssh (${m.ssh})` : m.via === 'sync-load' ? `Not reached over ssh as ${m.ssh}: its load is the one its last sync told the coordinator, its agents are not shown` : `Read over ssh as ${m.ssh}`),
      fact('Host', metrics && [metrics.hostname, metrics.os].filter(Boolean).join(', ')),
      fact('Last read', m.lastReadAt === null ? 'never' : `${when(m.lastReadAt, now)}, ${span(now - m.lastReadAt)} ago`),
      m.look === 'unreachable' ? fact('Tries', `${m.failures} failed, next at ${when(m.nextAt, now)}`) : null,
      Math.abs(m.skew ?? 0) > 60_000 ? fact('Clock', `${span(Math.abs(m.skew))} ${m.skew > 0 ? 'ahead' : 'behind'}`) : null,
      fact('Up for', metrics?.uptime === null || !metrics ? null : span(metrics.uptime * 1000))),
    h('button', { class: 'link', 'aria-pressed': String(only), onclick: () => act.filter({ machine: only ? null : m.name }) }, only ? 'Show every machine' : 'Show only its agents'),
    m.work ? workFacts(m.work, now) : null,
    metrics ? [
      series('CPU', (p) => p.cpu, percent(metrics.cpu)),
      series('RAM used', (p) => p.ram, metrics.ram ? `${size(metrics.ram.total - metrics.ram.available)} of ${size(metrics.ram.total)}${metrics.ram.pressure ? `, pressure ${metrics.ram.pressure}` : ''}` : 'not known'),
      series('Load by core', loadPart, metrics.load ? `${metrics.load.map((l) => l.toFixed(1)).join(' / ')} over 1, 5, 15 min, ${metrics.cores} cores` : 'not known'),
      h('dl', { class: 'facts', key: 'more' },
        fact('Swap', metrics.swap ? `${size(metrics.swap.used)} of ${size(metrics.swap.total)}` : 'not known'),
        fact('Disk', metrics.disk ? `${size(metrics.disk.total - metrics.disk.available)} used of ${size(metrics.disk.total)}, ${size(metrics.disk.available)} free` : 'not known'),
        fact('Processes', metrics.processes ? `${metrics.processes.claude ?? '–'} Claude Code, ${metrics.processes.tests ?? '–'} of tests` : 'not known')),
    ] : h('p', { class: 'none' }, m.look === 'unreachable' ? 'It never answered.' : 'Not read yet.'),
    groups.map(([title, list]) => (list.length ? h('section', { key: title }, h('h3', null, `${title} (${list.length})`),
      h('ul', { class: 'rows' }, list.map((b) => h('li', { key: b.id },
        h('button', { class: 'link', onclick: (e) => act.select(b.agentId, b.id, e) }, h('i', { class: `dot ${b.look}` }), b.label),
        h('span', { class: 'soft' }, ` ${[b.run, word(b.look)].filter(Boolean).join(', ')}`))))) : null)),
    m.agents.length ? null : h('p', { class: 'none' }, 'No agent of this folder was seen on it.'),
    h('section', null, h('h3', null, 'Sources'), notes.length
      ? h('ul', { class: 'sources' }, notes.map((n) => h('li', { key: n.id, class: n.tone }, h('b', null, n.label), ` ${n.text}`)))
      : h('p', { class: 'none' }, 'None read yet.')));
}

/** What the coordinator says of a machine: its slots, its account and pace, who drained it, its items and leases. */
function workFacts(w, now) {
  const fact = (name, value) => (value ? h('div', { key: name }, h('dt', null, name), h('dd', null, value)) : null);
  return h('section', { class: 'work-facts', key: 'work' }, h('h3', null, 'Work'),
    h('dl', { class: 'facts' },
      fact('Slots', w.slots === 0 ? 'none: shown only' : `${w.running} of ${w.slots} in use, ${w.free ? `${w.free} free` : 'none free'}`),
      fact('Account', w.account),
      w.slots ? fact('Pace', paceWords(w.pace, now)) : null,
      fact('Drained', w.drained && `by ${w.drained.by}: ${w.drained.why}`),
      fact('Away', w.away),
      fact('Items', w.items.length ? h('ul', { class: 'plain' }, w.items.map(({ id, title }) => h('li', { key: id }, [id, title].filter(Boolean).join(' ')))) : null),
      fact('Leases', w.leases.length ? h('ul', { class: 'plain' }, w.leases.map((l) => h('li', { key: l.attempt }, `${l.attempt} ${leaseWords(l, now)}`))) : null)));
}
