import { h } from '../lib/h.js';
import { around, durationWords, finishWords, paceWords } from '../model/estimates.js';
import { word } from '../model/words.js';

const FIRST = 6; // open plans shown before a click

/**
 * One row per plan, from planRows: done, at work, stuck, finish. `all`: every plan,
 * else the first open ones. `project`: id -> label, when plans of several projects show.
 */
export function planTable({ rows, now, act, all = false, project = null }) {
  if (!rows.length) return null;
  const open = rows.filter((r) => !r.done);
  const shown = all ? rows : open.slice(0, FIRST);
  return h('section', { class: 'plans', 'aria-labelledby': 'plans-title' },
    h('h2', { id: 'plans-title' }, `Plans (${open.length} open of ${rows.length})`),
    shown.length ? h('table', { class: 'table plan-table' },
      h('thead', null, h('tr', null, ['Plan', 'Done', 'At work', 'Stuck', 'Finishes'].map((name) => h('th', { scope: 'col', key: name }, name)))),
      h('tbody', null, shown.map((r) => row(r, now, act, project)))) : h('p', { class: 'none' }, 'Every plan is done.'),
    shown.length < rows.length || all ? h('button', { class: 'link all', 'aria-expanded': String(all), onclick: () => act.fold('plans') },
      all ? 'Show the open plans only' : `Show all ${rows.length} plans`) : null);
}

function row({ plan, est, working, stuck, waits, done }, now, act, project) {
  return h('tr', { key: plan.id, class: stuck ? 'prow stuck' : done ? 'prow done' : 'prow' },
    h('th', { scope: 'row' },
      h('button', { class: 'plan', onclick: (e) => act.selectPlan(plan.id, e) }, plan.title),
      project && plan.project ? [' ', h('span', { class: 'mchip' }, project(plan.project))] : null,
      waits ? [' ', h('span', { class: 'plan-waits' }, `${waits} ${waits === 1 ? 'waits' : 'wait'} for a person`)] : null),
    h('td', { class: 'num' }, h('span', { class: 'plan-count' }, `${plan.done}/${plan.total}`), track(plan)),
    h('td', { class: 'num' }, working ? String(working) : h('span', { class: 'soft' }, '0')),
    h('td', { class: stuck ? 'num bad' : 'num' }, stuck ? `${stuck} stuck` : h('span', { class: 'soft' }, '0')),
    h('td', { class: est?.eta ? 'plan-eta' : 'plan-eta soft' }, est ? shortFinish(est, now) : 'not known'));
}

/** `~18:40 (P90 21:10)`, or why there is none. */
export const shortFinish = (est, now) => (est.eta ? `~${around(est.eta.p50At, now)} (P90 ${around(est.eta.p90At, now)})` : est.says);

const track = ({ done, total }) => h('span', { class: 'track', 'aria-hidden': 'true' }, h('i', { style: { width: `${total ? (100 * done) / total : 0}%` } }));

/** One plan in the drawer. */
export function planView({ plan, state, board, act, est = null, now }) {
  const tasks = state.tasks.filter((t) => t.planId === plan.id);
  const workers = Map.groupBy(state.agents.filter((a) => a.taskId), (a) => a.taskId);
  const waits = new Map((est?.waiting ?? []).map((w) => [w.task.id, w.why]));
  const groups = [['Open', tasks.filter((t) => !t.done && !waits.has(t.id))], ['Waits for a person', tasks.filter((t) => !t.done && waits.has(t.id))], ['Done', tasks.filter((t) => t.done)]];
  return h('div', { class: 'drawer-body' },
    h('p', null, `${plan.done} of ${plan.total} done`), track(plan),
    est ? h('div', { class: 'plan-finish' },
      h('p', null, finishWords(est, now)),
      h('p', { class: 'soft' }, [durationWords(est), paceWords(est), ...est.limits].filter(Boolean).join(' · '))) : null,
    groups.map(([title, list]) => (list.length ? h('section', { key: title }, h('h3', null, `${title} (${list.length})`),
      h('ul', { class: 'rows' }, list.map((t) => h('li', { class: 'task', key: t.id },
        h('span', null, t.title),
        waits.has(t.id) ? h('span', { class: 'soft' }, `waits for a person: ${waits.get(t.id)}`) : null,
        where(t),
        (workers.get(t.id) ?? []).map((a) => h('button', { class: 'link', key: a.id, onclick: (e) => act.select(a.id, null, e) },
          h('i', { class: `dot ${board.looks.get(a.id)}` }), `${a.label}, ${word(board.looks.get(a.id))}`)))))) : null)));
}

const names = (list) => (list.length > 3 ? `${list.slice(0, 2).join(', ')} and ${list.length - 2} other folders` : list.join(', '));
const where = ({ done, doneIn, openIn }) => (done && openIn.length
  ? h('span', { class: 'soft' }, `done in ${names(doneIn)}, not yet in ${names(openIn)}`) : null);
