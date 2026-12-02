// The log of one attempt, the latest first. Commands and outputs come on demand.

import { h } from '../lib/h.js';
import { clock, span, when } from '../model/time.js';

const SAID = { error: 'The log could not be read. Trying again.', gone: 'The log is no longer there.', locked: 'This page is no longer allowed.' };

export function activity({ log, opened, live, logFilter, now, act }) {
  return h('section', { class: 'activity' },
    h('div', { class: 'activity-head' }, h('h3', null, 'Activity'), log?.entries.length ? h('div', { class: 'activity-tools' }, openAll(log.entries, opened, logFilter, act), choice(log.entries, logFilter, act)) : null),
    body({ log, opened, live, logFilter, now, act }));
}

const kept = (entries, logFilter) => entries.filter((e) => logFilter !== 'failed' || e.ok === false);

/** Commands stay closed until asked. */
function openAll(entries, opened, logFilter, act) {
  const ids = kept(entries, logFilter).filter((e) => e.more).map((e) => e.id);
  if (!ids.length) return null;
  const all = ids.every((id) => opened[id]);
  return h('button', { class: 'link', onclick: () => (all ? act.closeAll() : act.openAll(ids)) }, all ? 'Close all' : 'Open all');
}

function choice(entries, chosen, act) {
  const failed = entries.filter((e) => e.ok === false).length;
  if (!failed && chosen !== 'failed') return null;
  return h('div', { class: 'segments', role: 'group', 'aria-label': 'Entries' }, [['all', 'All'], ['failed', `Failed (${failed})`]].map(([id, text]) =>
    h('button', { key: id, 'aria-pressed': String(chosen === id), onclick: () => act.logFilter(id) }, text)));
}

function body({ log, opened, live, logFilter, now, act }) {
  if (!log) return h('p', { class: 'none' }, 'Reading.');
  if (!log.available && log.machine) return h('p', { class: 'none' }, `Its log stays on ${log.machine}: open runline there to read it.`);
  if (!log.available) return h('p', { class: 'none' }, 'This source keeps no log.');
  const wrong = SAID[log.status] ? h('p', { class: 'note bad' }, SAID[log.status]) : null;
  if (!log.entries.length) return wrong ?? h('p', { class: 'none' }, 'Nothing recorded yet.');
  const entries = kept(log.entries, logFilter).toReversed();
  return [wrong,
    h('ol', { class: 'entries', key: 'entries' }, entries.map((e) => entry(e, opened[e.id], { live, now, act }))),
    entries.length ? null : h('p', { class: 'none' }, 'No failure in what is loaded.'),
    log.earlier ? h('button', { class: 'link', key: 'earlier', onclick: () => act.earlier() }, 'Show earlier activity') : null,
    log.skipped ? h('p', { class: 'soft', key: 'skipped' }, `${log.skipped} ${log.skipped === 1 ? 'line' : 'lines'} could not be shown.`) : null];
}

function entry(e, open, { live, now, act }) {
  const line = [
    h('time', { title: e.at === null ? null : when(e.at, now) }, e.at === null ? '' : clock(e.at, true)),
    h('span', { class: 'what' }, e.tool ? h('b', null, e.tool) : null, h('span', null, e.title ?? (e.tool ? '' : 'No title'))),
    h('span', { class: 'took' }, outcome(e, live)),
  ];
  return h('li', { key: e.id, class: e.ok === false ? 'entry failed' : 'entry', 'data-entry': e.id },
    e.more ? h('button', { class: 'line', 'aria-expanded': String(Boolean(open)), onclick: () => act.toggle(e.id) }, line) : h('div', { class: 'line' }, line),
    open ? h('div', { class: 'opened' }, inside(open)) : null);
}

function outcome({ ok, tool, durationMs }, live) {
  const time = durationMs === null ? '' : durationMs < 1000 ? '< 1 s' : span(durationMs);
  if (ok === false) return ['failed', time].filter(Boolean).join(', ');
  return ok === null && tool ? (live ? 'running' : 'no answer') : time;
}

const OPENED = { loading: 'Reading.', gone: 'It is no longer there.', error: 'It could not be read.', locked: 'This page is no longer allowed.' };

function inside(open) {
  if (open.status !== 'ok') return h('p', { class: 'none' }, OPENED[open.status]);
  return [
    h('h4', null, 'Command'), h('pre', { tabindex: 0 }, open.input ?? 'Not recorded.'),
    h('h4', null, 'Output'), h('pre', { tabindex: 0 }, open.output ?? 'Not recorded.'),
    h('p', { class: 'soft' }, 'Secrets are hidden as far as they are recognised.'),
  ];
}
