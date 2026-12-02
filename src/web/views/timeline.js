import { h } from '../lib/h.js';
import { LOOKS, isLive, why, word } from '../model/words.js';
import { PRESETS, presetOf } from '../model/layout.js';
import { clock, span, when } from '../model/time.js';
import { laterWords } from '../model/stopped.js';
import { markTitle } from './marks.js';
import { emptyList } from './gaps.js';
import { machineChip } from './machines.js';

const PRESET_WORDS = { '30m': '30 min', '2h': '2 h', all: 'All' };
const px = (n) => `${n.toFixed(2)}px`;

export function timeline(p) {
  return h('section', { class: 'timeline' }, tools(p),
    h('div', { class: 'chart', ref: p.act.chart },
      axis(p), overlay(p),
      p.lanes.map((lane) => laneRow(lane, p)),
      nothing(p)),
    p.lanes.length && p.hiddenLanes ? h('p', { class: 'more' },
      h('button', { class: 'link', onclick: () => p.act.preset(null) }, `${p.hiddenLanes} ${p.hiddenLanes === 1 ? 'lane has' : 'lanes have'} nothing in this period. Show all`)) : null);
}

const isOn = ({ text, looks, run, machine }) => Boolean(text || looks.length || run || machine);
const onlyRun = (state, id) => {
  const run = state.runs.find((r) => r.id === id);
  return run ? `Only ${run.title}` : 'Only one run';
};

/** The legend is the filter. */
function tools({ state, board, here = board.counts, filter, view, act }) {
  const preset = presetOf(view);
  return h('div', { class: 'tools' },
    h('h2', null, 'Timeline'),
    h('div', { class: 'legend', role: 'group', 'aria-label': 'Show only' }, LOOKS.filter((l) => board.counts[l] || filter.looks.includes(l)).map((l) => {
      const on = filter.looks.includes(l);
      return h('button', { key: l, class: filter.looks.length && !on ? 'chip off' : 'chip', 'aria-pressed': String(on), title: `${on ? 'Stop showing' : 'Show'} only ${word(l)}`, onclick: () => act.filter({ looks: on ? filter.looks.filter((x) => x !== l) : [...filter.looks, l] }) },
        h('i', { class: `swatch ${l}` }), l === 'ended' ? 'ended' : word(l), h('span', { class: 'soft' }, here[l] === board.counts[l] ? String(board.counts[l]) : `${here[l]} of ${board.counts[l]}`));
    })),
    isOn(filter) ? h('div', { key: 'filters', class: 'filters' },
      filter.run ? h('button', { class: 'chip', title: 'Show every run', onclick: () => act.filter({ run: null }) }, `${onlyRun(state, filter.run)} ×`) : null,
      filter.machine ? h('button', { class: 'chip', title: 'Show every machine', onclick: () => act.filter({ machine: null }) }, `Only on ${filter.machine} ×`) : null,
      h('button', { class: 'link', onclick: () => act.clear() }, 'Clear the filters')) : null,
    h('div', { key: 'controls', class: 'controls' },
      h('input', { id: 'search', type: 'search', placeholder: 'Search agents', 'aria-label': 'Search agents', autocomplete: 'off', spellcheck: 'false', value: filter.text, oninput: (e) => act.filter({ text: e.target.value }) }),
      h('div', { class: 'segments', role: 'group', 'aria-label': 'Period' },
        PRESETS.map(([name, ms]) => h('button', { key: name, 'aria-pressed': String(preset === name), onclick: () => act.preset(ms) }, PRESET_WORDS[name])),
        h('button', { 'aria-label': 'Zoom out', onclick: () => act.zoom(1.6) }, '−'),
        h('button', { 'aria-label': 'Zoom in', onclick: () => act.zoom(1 / 1.6) }, '+')),
      h('button', { class: 'follow', 'aria-pressed': String(view.end === null), onclick: () => act.follow() }, 'Follow now')));
}

function axis({ win, width, ticks, marks, now, act }) {
  const x = (t) => ((t - win.from) / (win.to - win.from)) * width;
  const nowX = x(now);
  const seen = now >= win.from && now <= win.to;
  return h('div', { class: 'axis', role: 'group', 'aria-label': 'Interruptions and commits' },
    ticks.filter((t) => !seen || Math.abs(x(t.at) - nowX) > 44).map((t) => h('span', { key: t.at, 'aria-hidden': 'true', class: 'tick', style: { left: px(x(t.at)) } }, t.label)),
    seen ? h('span', { key: 'now', 'aria-hidden': 'true', class: 'tick now', style: { left: px(nowX) } }, clock(now)) : null,
    marks.toSorted((a, b) => a.x - b.x).map((m, i) => h('button', {
      key: `mark ${m.id}`, 'data-mark': m.id, class: `mark ${m.kind}`, style: { left: px(m.x) }, tabindex: i === marks.length - 1 ? 0 : -1,
      'aria-label': markLines(m, now).join('. '), onclick: (e) => act.selectMarks(m.marks.map((one) => one.id), e),
      ...hovering(act, () => markLines(m, now)),
    })));
}

/** Hour lines, now, interruptions, and the period being drawn. */
function overlay({ win, width, ticks, marks, now, pick, act }) {
  const x = (t) => ((t - win.from) / (win.to - win.from)) * width;
  return h('div', { class: 'overlay', 'aria-hidden': 'true' },
    ticks.map((t) => h('i', { key: t.at, class: 'hour', style: { left: px(x(t.at)) } })),
    marks.filter((m) => m.kind === 'cut').map((m) => h('i', { key: m.id, class: 'cut-line', style: { left: px(m.x) } })),
    now >= win.from && now <= win.to ? h('i', { key: 'now', class: 'now-line', style: { left: px(x(now)) } }) : null,
    pick ? h('i', { key: 'pick', class: 'pick', style: { left: px(Math.min(pick.a, pick.b)), width: px(Math.abs(pick.a - pick.b)) } }) : null);
}

function laneRow(lane, p) {
  return h('div', { class: 'lane', key: lane.id, role: 'group', 'aria-label': [lane.title, lane.run].filter(Boolean).join(', ') },
    h('div', { class: 'lane-name' }, h('b', { title: lane.title }, machineChip(lane.machine, p.many), lane.title), lane.run && p.manyRuns ? h('span', { title: lane.run }, lane.run) : null),
    h('div', { class: 'lane-rows', style: { '--rows': String(lane.rows) } }, lane.placed.map((b) => bar(b, p))));
}

function bar(b, p) {
  const { selected, act } = p;
  const on = selected === b.id;
  const kin = !on && (p.kin === b.agentId);
  const first = selected && p.lanes.some((l) => l.placed.some((x) => x.id === selected)) ? selected : lastPlaced(p.lanes);
  return h('button', {
    key: b.id, 'data-bar': b.id, class: `bar ${b.look} ${b.side}${kin ? ' kin' : ''}${b.look === 'cut' && b.resumed ? ' resumed' : ''}`, tabindex: first === b.id ? 0 : -1,
    'aria-pressed': String(on), 'aria-label': barLines(b, p).join('. '),
    style: { left: px(b.x), width: px(b.w), '--at': String(b.row), '--tail': px(b.tailW), '--most': px(b.most) },
    onclick: (e) => act.select(b.agentId, b.id, e, { show: true }),
    ...hovering(act, () => barLines(b, p), b.agentId),
  }, b.tailW ? h('i', { class: 'tail' }) : null, h('span', { class: 'tag' }, b.text));
}

const lastPlaced = (lanes) => lanes.flatMap((l) => l.placed).reduce((a, b) => (a && a.from > b.from ? a : b), null)?.id;

/** The words of a bar: for the hover, and for a screen reader. */
function barLines(b, { now, stale, board }) {
  const total = board.tries.get(b.agentId);
  const name = total > 1 ? `${b.label}, attempt ${b.attempt.number} of ${total}` : b.label;
  const end = b.look === 'running' ? 'now' : when(b.to, now);
  const state = [word(b.look), b.note.replace(`${b.look}`, '').replace(/^, /, '')].filter(Boolean).join(', ');
  return [name, state, `${when(b.from, now)} to ${end}, ${span(b.to - b.from)}`, why(b.attempt, stale)].concat(after(b)).concat(isLive(b.look) && b.attempt.doing ? [b.attempt.doing] : []);
}

const after = (b) => (b.resumed && ['cut', 'partial', 'blocked'].includes(b.look) ? ['Resumed later.'] : [laterWords(b)].filter(Boolean));

function markLines({ kind, marks }, now) {
  if (kind === 'cut') return marks.map((m) => `${when(m.at, now)}  ${m.text}`);
  const shown = marks.slice(-6).map((m) => `${when(m.at, now)}  ${m.text}`);
  return [markTitle(marks), ...shown, ...(marks.length > 6 ? [`and ${marks.length - 6} before`] : [])];
}

const hovering = (act, lines, agentId = null) => {
  const show = (e) => act.hover({ lines: lines(), agentId, box: e.currentTarget.getBoundingClientRect(), x: e.clientX || null });
  return {
    onpointerenter: (e) => e.pointerType === 'mouse' && show(e),
    onpointerleave: () => act.hover(null),
    onfocus: (e) => e.currentTarget.matches(':focus-visible') && show(e),
    onblur: () => act.hover(null),
  };
};

function nothing({ board, lanes, hiddenLanes, filter, pending, failed, matches = board.shown.length, act }) {
  if (lanes.length) return null;
  if (!board.bars.length) return emptyList({ pending, failed, nothing: 'No agent was seen at work in this folder in the last days. An agent appears here once it works here.' });
  if (isOn(filter) && !matches) return h('p', { class: 'none' }, 'Nothing matches.');
  return hiddenLanes ? h('p', { class: 'none' }, 'Nothing in this period. ', h('button', { class: 'link', onclick: () => act.preset(null) }, 'Show all')) : null;
}
