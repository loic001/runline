import { h } from '../lib/h.js';
import { span } from '../model/time.js';
import { stoppedWhy } from '../model/words.js';
import { machineChip } from './machines.js';

const FIRST = 5;

/** Agents whose last attempt did not finish. Nothing at all when there is none. */
/** `bare`: without its title, which the fold around it gives. */
export function stoppedList({ stopped: { open, again, older }, now, expanded, act, many = false, bare = false }) {
  if (!open.length && !again.length && !older.length) return null;
  const all = expanded.has('stopped');
  const row = (b) => h('li', { key: b.id },
    h('button', { class: 'row', onclick: (e) => act.select(b.agentId, b.id, e) },
      h('span', { class: 'row-lane' }, machineChip(b.machine, many), b.run ?? b.lane ?? ''),
      h('span', { class: 'row-name' }, h('i', { class: `dot ${b.look}` }), h('b', null, b.label)),
      h('span', { class: 'row-doing' }, [stoppedWhy(b.attempt), b.later].filter(Boolean).join(', ')),
      h('span', { class: 'row-time' }, `${span(now - b.to)} ago`)));
  const part = (title, list) => (all && list.length ? [h('h3', { key: title }, title), h('ul', { key: `${title} rows`, class: 'rows' }, list.map(row))] : []);
  const hidden = [
    open.length > FIRST && `${open.length - FIRST} more`,
    again.length && `${again.length} with a later try`,
    older.length && `${older.length} older`,
  ].filter(Boolean).join(', ');
  return h('section', { class: 'stopped' },
    bare ? null : h('h2', null, `Stopped (${open.length})`, open.length ? h('span', { class: 'soft' }, ' no later try found in their run') : null),
    h('ul', { key: 'open', class: 'rows' }, (all ? open : open.slice(0, FIRST)).map(row)),
    part('With a later try', again), part('Older', older),
    hidden ? h('button', { class: 'link all', 'aria-expanded': String(all), onclick: () => act.expand('stopped') }, all ? 'Show less' : `Show ${hidden}`) : null);
}
