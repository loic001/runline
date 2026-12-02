// The machines: a card each at the top, one in the drawer, a chip on agents.

import { h } from '../lib/h.js';
import { span, when } from '../model/time.js';
import { crewWords, word } from '../model/words.js';
import { loadWords, machineWord, percent, size } from '../model/machines.js';

/** The machine of an agent, small. Nothing when there is one machine. */
export const machineChip = (name, many) => (many && name ? h('span', { class: 'mchip', title: `On ${name}` }, name) : null);

/** A meter from 0 to 1; its words are given beside it. */
const meter = (part, look) => h('span', { class: `meter ${look}`, 'aria-hidden': 'true' },
  h('i', { style: { width: `${Math.round(Math.min(1, Math.max(0, part ?? 0)) * 100)}%` } }));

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

export function machineStrip({ machines, filter, now, act }) {
  const { list, many, next } = machines;
  if (!list.length) return null;
  return h('section', { class: 'machines', 'aria-label': 'Machines' },
    h('div', { class: 'machines-head' },
      h('h2', null, many ? `Machines (${list.length})` : 'This machine'),
      next ? h('p', { class: next.name ? 'next' : 'next none-free' }, h('b', null, 'Where to send the next task: '), next.name ? next.why : next.why) : null),
    h('ul', { class: 'cards' }, list.map((m) => card(m, { many, filter, now, act }))));
}

function card(m, { many, filter, now, act }) {
  const only = filter.machine === m.name;
  const down = m.look === 'unreachable';
  const state = down ? `unreachable since ${when(m.downSince, now)}` : machineWord(m.look);
  return h('li', { key: m.name, class: `card ${m.look}${only ? ' only' : ''}` },
    h('button', { class: 'card-open', 'aria-label': `${m.name}, ${state}. Open the machine`, onclick: (e) => act.openMachine(m.name, e) },
      h('span', { class: 'card-name' }, h('i', { class: `mdot ${m.look}` }), h('b', null, m.name), m.local ? h('span', { class: 'soft' }, ' here') : null),
      h('span', { class: `card-state ${m.look}` }, state)),
    h('div', { class: 'card-meters' },
      h('span', { class: 'card-label' }, 'CPU'), meter(m.cpu, m.look), h('span', { class: 'card-value' }, percent(m.cpu)),
      h('span', { class: 'card-label' }, 'RAM'), meter(m.ram, m.look), h('span', { class: 'card-value' }, percent(m.ram))),
    h('p', { class: 'card-load' }, loadWords(m)),
    h('p', { class: 'card-crew' }, down ? 'what its agents do is not known' : crewWords(m) || 'no agent at work'),
    spark(m.history, loadPart, `Load of the last ${m.history.length} readings`),
    many ? h('button', { class: 'card-only link', 'aria-pressed': String(only), onclick: () => act.filter({ machine: only ? null : m.name }) }, only ? 'Show every machine' : 'Only its agents') : null);
}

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
      fact('Where', m.local ? 'This machine, read here' : `Read over ssh as ${m.ssh}`),
      fact('Host', metrics && [metrics.hostname, metrics.os].filter(Boolean).join(', ')),
      fact('Last read', m.lastReadAt === null ? 'never' : `${when(m.lastReadAt, now)}, ${span(now - m.lastReadAt)} ago`),
      m.look === 'unreachable' ? fact('Tries', `${m.failures} failed, next at ${when(m.nextAt, now)}`) : null,
      Math.abs(m.skew ?? 0) > 60_000 ? fact('Clock', `${span(Math.abs(m.skew))} ${m.skew > 0 ? 'ahead' : 'behind'}`) : null,
      fact('Up for', metrics?.uptime === null || !metrics ? null : span(metrics.uptime * 1000))),
    h('button', { class: 'link', 'aria-pressed': String(only), onclick: () => act.filter({ machine: only ? null : m.name }) }, only ? 'Show every machine' : 'Show only its agents'),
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
