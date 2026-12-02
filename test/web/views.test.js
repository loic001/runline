import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../../src/demo/index.js';
import { boardOf } from '../../src/web/model/board.js';
import { place, windowOf } from '../../src/web/model/layout.js';
import { agentView } from '../../src/web/views/agent.js';
import { header } from '../../src/web/views/header.js';
import { liveList } from '../../src/web/views/live.js';
import { needsList } from '../../src/web/views/needs.js';
import { planRows } from '../../src/web/model/overview.js';
import { planTable, planView } from '../../src/web/views/plans.js';
import { stoppedList } from '../../src/web/views/stopped.js';
import { markView } from '../../src/web/views/marks.js';
import { runStrips } from '../../src/web/views/runs.js';
import { timeline } from '../../src/web/views/timeline.js';
import { findAll, textOf } from './fake-dom.js';

const NOW = 1_800_000_000_000;
const demo = await demoState(NOW);
const board = boardOf(demo);
const calls = [];
const act = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
const win = windowOf({ span: null, end: null }, { now: NOW, first: NOW - 4 * 3_600_000 });
const placed = board.lanes.map((lane) => ({ ...lane, ...place(lane.bars, win, 1000, (t) => t.length * 6) }));
const drawn = (more) => timeline({ state: demo, board, lanes: placed, hiddenLanes: 0, win, width: 1000, ticks: [], marks: [], now: NOW, view: { span: null, end: null }, filter: { text: '', looks: [], run: null }, selected: null, pick: null, pending: [], act, ...more });
const buttons = (v, text) => findAll(v, (n) => n.tag === 'button' && textOf(n).includes(text));

test('header: reading, stopped, locked', () => {
  const say = (status) => textOf(header({ title: 'harbour', status, readAt: NOW, now: NOW, bad: [] }));
  assert.match(say('live'), /runline.*harbour.*Updated \d\d:\d\d:\d\d/);
  assert.match(say('late'), /Reading stopped at \d\d:\d\d:\d\d/);
  assert.match(say('late'), /Reading stopped/);
  assert.match(say('locked'), /address printed in the terminal/);
});

test('at work: nobody is said in words', () => {
  assert.match(textOf(liveList({ live: [], now: NOW, status: 'live', act })), /No agent at work/);
  assert.match(textOf(liveList({ live: [], now: NOW, status: 'late', act })), /not known/);
  const full = liveList({ live: board.live, now: NOW, status: 'live', act });
  assert.match(textOf(full), /Agents at work \(3\).*All 3.*Stuck 1.*stuck, no sign for 12 min/s);
  assert.match(textOf(liveList({ live: board.live.filter((b) => b.look === 'quiet'), now: NOW, status: 'live', act })), /^Agents at work \(1\)/);
  buttons(full, 'assemble')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'select');
});

test('nothing is stated before every source is read, or when one cannot be', () => {
  const none = { now: NOW, status: 'live', act, live: [], needs: [], crew: { working: 0, quiet: 0 } };
  for (const view of [liveList, needsList]) {
    const says = (more) => textOf(view({ ...none, ...more }));
    assert.match(says({ pending: ['claude'] }), /Reading\./);
    assert.match(says({ failed: ['Claude Code'] }), /Not known: Claude Code cannot be read/);
    for (const more of [{ pending: ['claude'] }, { failed: ['Claude Code'] }]) assert.doesNotMatch(says(more), /Nothing|No agent/);
  }
  assert.match(textOf(liveList({ ...none, live: board.live, failed: ['Git'] })), /Git cannot be read.*may be more/s);
  assert.match(textOf(needsList({ ...none, needs: board.needs, pending: ['git'] })), /[Ss]till reading.*may be more/s);
  assert.match(textOf(drawn({ board: { ...board, bars: [] }, lanes: [], failed: ['Claude Code'] })), /Not known: Claude Code/);
});

test('stopped: each with its run, its cause and since when; five, then all', () => {
  const view = (more, expanded = new Set()) => stoppedList({ stopped: { ...board.stopped, ...more }, now: NOW, expanded, act });
  assert.match(textOf(view()), /Stopped \(4\).*no later try found.*tide alerts.*blocked.*47 min ago.*map layers.*partial.*offline copy.*stopped by a person/is);
  assert.doesNotMatch(textOf(view()), /not resumed/i);
  buttons(view(), 'offline copy')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'select');
  assert.equal(view({ open: [] }), null);
  const named = (list, name) => list.map((b) => ({ ...b, id: `${name}:${b.id}`, label: `${name} ${b.label}` }));
  const more = { open: [...board.stopped.open, ...named(board.stopped.open, 'x')], again: named(board.stopped.open.slice(0, 2), 'twice').map((b) => ({ ...b, later: 'same name ran later: done' })), older: named(board.stopped.open.slice(0, 1), 'past') };
  const rows = (v) => findAll(v, (n) => n.tag === 'li').length;
  assert.equal(rows(view(more)), 5);
  assert.match(textOf(view(more)), /Show 3 more, 2 with a later try, 1 older/);
  const all = view(more, new Set(['stopped']));
  assert.equal(rows(all), 11);
  assert.match(textOf(all), /With a later try.*same name ran later: done.*Older.*past tide alerts/s);
  const only = { open: [], again: more.again };
  assert.match(textOf(view(only)), /Stopped \(0\).*Show 2 with a later try/s);
});

test('the beginning of a need is read without a click', () => {
  const need = { ...board.needs[0], detail: 'one\ntwo\nthree' };
  const v = needsList({ needs: [need], now: NOW, act });
  const [summary] = findAll(v, (n) => n.tag === 'summary');
  assert.match(textOf(summary), /one.*two/s);
  assert.doesNotMatch(textOf(summary), /three/);
  assert.match(textOf(v), /three/);
  assert.equal(findAll(needsList({ needs: [{ ...need, detail: 'one' }], now: NOW, act }), (n) => n.tag === 'details').length, 0);
});

test('a chip says how many are in the period; a mark can be reached, named and opened', () => {
  const v = drawn({ here: { ...board.counts, cut: 0 } });
  const [chip] = findAll(v, (n) => n.tag === 'button' && n.props.class?.startsWith('chip') && textOf(n).trim().startsWith('cut'));
  assert.match(textOf(chip), new RegExp(`0 of ${board.counts.cut}`));
  const cut = board.marks.find((m) => m.ids.length === 3);
  const commits = board.marks.filter((m) => m.kind === 'commit');
  const marked = drawn({ marks: [{ id: cut.id, kind: 'cut', x: 9, marks: [cut] }, { id: 'c', kind: 'commit', x: 50, marks: commits }] });
  const marks = findAll(marked, (n) => n.props['data-mark']);
  assert.deepEqual(marks.map((m) => [m.tag, m.props.tabindex]), [['button', -1], ['button', 0]]);
  assert.match(marks[0].props['aria-label'], /\d\d:\d\d:\d\d.*3 agents cut: stopped by a person/);
  marks[0].props.onclick({});
  assert.deepEqual(calls.pop().slice(0, 2), ['selectMarks', [cut.id]]);
  assert.equal(findAll(marked, (n) => n.props['aria-hidden'] === 'true' && findAll(n.kids, (k) => k.props['data-mark']).length).length, 0);
  const listed = markView({ marks: [cut], board, now: NOW, act });
  assert.match(textOf(listed), /stopped by a person.*tide store.*map layers.*offline copy/s);
  buttons(listed, 'offline copy')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'select');
});

test('a cut tells by its words if it was resumed', () => {
  const words = (label) => findAll(drawn(), (n) => n.props['data-bar'] && n.props['aria-label'].startsWith(label))[0].props;
  assert.match(words('tide store, attempt 1')['aria-label'], /Resumed later/);
  assert.match(words('tide store, attempt 1').class, /resumed/);
  assert.match(words('offline copy')['aria-label'], /No later try found/);
  const lanes = placed.map((l) => ({ ...l, placed: l.placed.map((b) => ({ ...b, later: b.label === 'offline copy' ? 'same name ran later: done' : b.later })) }));
  const told = findAll(drawn({ lanes }), (n) => n.props['data-bar'] && n.props['aria-label'].startsWith('offline copy'))[0];
  assert.match(told.props['aria-label'], /Same name ran later: done/);
});

test('needs: nothing waits, or each with its agent', () => {
  assert.match(textOf(needsList({ needs: [], now: NOW, act })), /Nothing/);
  assert.match(textOf(needsList({ needs: board.needs, now: NOW, act })), /Choose the sound.*tide alerts.*47 min/s);
});

test('strips: the step in progress is marked for screen readers too', () => {
  const v = runStrips({ runs: board.runs, filter: { run: null }, now: NOW, act });
  assert.equal(findAll(v, (n) => n.props['aria-current'] === 'step').length, 2);
});

test('each bar says who, its state and exact times without its colour', () => {
  const bars = findAll(drawn(), (n) => n.props['data-bar']);
  assert.equal(bars.length, demo.attempts.length);
  const cut = bars.find((b) => b.props['aria-label'].startsWith('tide store, attempt 1 of 2'));
  assert.match(cut.props['aria-label'], /cut.*\d\d:\d\d:\d\d to \d\d:\d\d:\d\d, 13 min/);
});

test('one bar only is in the tab order; arrows do the rest', () => {
  assert.equal(findAll(drawn(), (n) => n.props['data-bar'] && n.props.tabindex === 0).length, 1);
  const selected = demo.attempts[3].id;
  const v = drawn({ selected });
  const bar = findAll(v, (n) => n.props['data-bar'] === selected)[0];
  assert.deepEqual([bar.props.tabindex, bar.props['aria-pressed']], [0, 'true']);
});

test('an empty timeline says why and what to do', () => {
  const none = { ...board, bars: [], lanes: [], counts: Object.fromEntries(Object.keys(board.counts).map((k) => [k, 0])) };
  const empty = (more) => textOf(drawn({ board: none, lanes: [], ...more }));
  assert.match(empty({ pending: ['claude'] }), /Reading/);
  assert.match(empty(), /No agent was seen at work in this folder/);
  assert.match(textOf(drawn({ board, lanes: [], filter: { text: 'zz', looks: [], run: null }, matches: 0 })), /Clear the filters.*Nothing matches/s);
  assert.match(textOf(drawn({ lanes: [], hiddenLanes: 4 })), /Nothing in this period/);
  assert.match(textOf(drawn({ hiddenLanes: 2 })), /2 lanes have nothing in this period/);
});

test('plans: each opens; tasks say where they are done and where not', () => {
  assert.match(textOf(planTable({ rows: planRows({ plans: board.plans, state: demo, board }), now: NOW, act })), /Tide tables.*2\/5/s);
  const plan = board.plans.find((p) => p.title === 'Tide tables');
  assert.match(textOf(planView({ plan, state: demo, board, act })), /Seven days of tides.*not yet in map/s);
});

const open = (label, log, more) => {
  const agent = demo.agents.find((a) => a.label === label);
  const attempts = demo.attempts.filter((t) => t.agentId === agent.id);
  return agentView({ detail: { status: 'ok', agentId: agent.id, attemptId: attempts.at(-1).id, agent, attempts, log, opened: {}, ...more }, state: demo, board, now: NOW, stale: false, logFilter: 'all', act });
};
const log = { status: 'ok', available: true, entries: [{ id: 'd:1', at: NOW, tool: 'Shell', title: 'Run the tests', durationMs: 4200, ok: false, more: true }], earlier: null, skipped: 0 };

test('an agent: asked, result, interruptions, files, activity', () => {
  const text = textOf(open('tide store', log));
  for (const part of [/Store seven days/, /All points are built/, /cut, stopped by a person/, /src\/tides\/store.js/, /Run the tests/, /failed/]) assert.match(text, part);
});

test('a result shows what is missing and more; files that are not known are said so', () => {
  assert.match(textOf(open('map layers', log)), /Missing.*list of icons.*Checks.*npm test/s);
  assert.match(textOf(open('map search', log)), /Files not recorded/);
  assert.match(textOf(open('tide store', log, { attemptId: 'demo-agents:tide-store.1' })), /Cut at the same time as.*map layers.*offline copy/s);
});

test('from a list, the timeline is one click away; every entry can be opened at once', () => {
  const v = open('assemble', log);
  buttons(v, 'Show in timeline')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'showInTimeline');
  buttons(v, 'Open all')[0].props.onclick({});
  assert.equal(calls.pop()[0], 'openAll');
  assert.equal(buttons(open('assemble', log, { opened: { 'd:1': { status: 'ok' } } }), 'Close all').length, 1);
});

test('a run that is over says so, and has no current step', () => {
  const [run] = board.runs;
  const strip = (more) => textOf(runStrips({ runs: [{ ...run, ...more }], filter: { run: null }, now: NOW, act }));
  const over = { live: false, last: true, crew: { working: 0, quiet: 0 }, phases: run.phases.map((p) => ({ ...p, here: false })) };
  assert.match(strip({ ...over, endedAt: NOW, outcome: 'killed' }), /Last run, ended \d\d:\d\d:\d\d, killed/);
  assert.match(strip({ ...over, endedAt: null }), /Last run, no end recorded/);
  assert.doesNotMatch(strip({ ...over, endedAt: NOW, outcome: 'killed' }), /Step \d of/);
});

test('a run without steps shows its name and who is at work', () => {
  assert.match(textOf(runStrips({ runs: [{ ...board.runs[0], phases: [], crew: { working: 2, quiet: 0 } }], filter: { run: null }, now: NOW, act })), /Harbour guide.*2 at work/s);
});

test('a run filter is seen and can be taken away, whatever the strips show', () => {
  const v = drawn({ filter: { text: '', looks: [], run: 'demo-agents:ferry' } });
  const [chip] = buttons(v, 'Only Ferry times');
  chip.props.onclick({});
  assert.deepEqual(calls.pop(), ['filter', { run: null }]);
  assert.equal(buttons(drawn(), 'Clear the filters').length, 0);
  for (const filter of [{ text: 'x', looks: [], run: null }, { text: '', looks: ['cut'], run: null }, { text: '', looks: [], run: 'gone' }]) {
    buttons(drawn({ filter }), 'Clear the filters')[0].props.onclick({});
    assert.equal(calls.pop()[0], 'clear');
  }
  assert.match(textOf(drawn({ filter: { text: '', looks: [], run: 'gone' } })), /Only one run/);
});

test('what it does now is told only for a live agent', () => {
  assert.match(textOf(open('tide chart', log)), /Doing now.*Run the chart tests/s);
  assert.doesNotMatch(textOf(open('tide store', log)), /Doing now/);
});

test('a log that is missing, empty or unreadable is said', () => {
  assert.match(textOf(open('assemble', { ...log, available: false, entries: [] })), /keeps no log/);
  assert.match(textOf(open('assemble', { ...log, entries: [] })), /Nothing recorded yet/);
  assert.match(textOf(open('assemble', { ...log, status: 'error', entries: [] })), /could not be read/);
  assert.match(textOf(open('assemble', { ...log, skipped: 3 })), /3 lines? could not be shown/);
});

test('an opened entry shows its command and output, said to be redacted', () => {
  const text = textOf(open('assemble', log, { opened: { 'd:1': { status: 'ok', input: 'npm test', output: '24 passed' } } }));
  assert.match(text, /npm test.*24 passed/s);
  assert.match(text, /[Ss]ecrets are hidden as far as they are recognised/);
});

test('an agent that stopped tells what is known of a later try', () => {
  assert.match(textOf(open('offline copy', log)), /Later.*No later try found/s);
  assert.doesNotMatch(textOf(open('tide store', log)), /later try/);
});

test('an agent that is gone', () => {
  assert.match(textOf(agentView({ detail: { status: 'gone' }, state: demo, board, now: NOW, act })), /no longer/);
});

test('stopped before anything was read', () => {
  const text = textOf(header({ title: null, status: 'lost', readAt: null, now: NOW, bad: [] }));
  assert.match(text, /Reading stopped\. Trying again/);
});

const lamp = { id: 'needs:aaaa-1', question: 'qa', title: 'Lamp', detail: 'Green or white.', since: null, agent: null, choices: ['Green', 'White'], answer: null };
const pier = { id: 'needs:bbbb-1', question: 'qb', title: 'Pier', detail: null, since: null, agent: null, choices: [], answer: null };
const inputs = (v, type) => findAll(v, (n) => n.tag === 'input' && n.props.type === type);

test('needs: each of runline.needs.md gets its choices, a field of its own and Apply', () => {
  const v = needsList({ needs: [lamp, pier], now: NOW, act, answering: { on: true, sent: {} } });
  const forms = findAll(v, (n) => n.tag === 'form');
  assert.equal(forms.length, 2);
  const radios = inputs(forms[0], 'radio');
  assert.deepEqual(radios.map((r) => r.props.value), ['0', '1', 'own']);
  assert.equal(new Set(radios.map((r) => r.props.name)).size, 1);
  assert.match(textOf(forms[0]), /Green.*White.*In my words/s);
  assert.equal(inputs(forms[1], 'radio').length, 0);
  for (const form of forms) {
    const [field] = inputs(form, 'text');
    assert.equal(field.props.maxlength, 1999);
    assert.ok(field.props['aria-label']);
    assert.equal(findAll(form, (n) => n.tag === 'button' && n.props.type === 'submit' && textOf(n) === 'Apply').length, 1);
    assert.equal(findAll(form, (n) => n.props.role === 'status').length, 1);
    assert.ok(findAll(form, (n) => n.tag === 'legend').length);
  }
});

test('needs: Apply hands the form to the page, which sends it', () => {
  const v = needsList({ needs: [lamp], now: NOW, act, answering: { on: true, sent: {} } });
  const [form] = findAll(v, (n) => n.tag === 'form');
  let stopped = false;
  form.props.onsubmit({ preventDefault: () => { stopped = true; }, currentTarget: 'the form' });
  assert.equal(stopped, true);
  assert.deepEqual(calls.pop(), ['answer', lamp, 'the form']);
});

test('needs: read only, or a need of an agent, has no form', () => {
  assert.equal(findAll(needsList({ needs: [lamp], now: NOW, act, answering: { on: false, sent: {} } }), (n) => n.tag === 'form').length, 0);
  assert.equal(findAll(needsList({ needs: [lamp], now: NOW, act }), (n) => n.tag === 'form').length, 0);
  assert.equal(findAll(needsList({ needs: board.needs, now: NOW, act, answering: { on: true, sent: {} } }), (n) => n.tag === 'form').length, 0);
});

test('needs: the last answer is shown, and can be given again', () => {
  const at = NOW - 60_000;
  const v = needsList({ needs: [{ ...lamp, answer: { text: 'White', at } }], now: NOW, act, answering: { on: true, sent: {} } });
  assert.match(textOf(v), new RegExp(`answered: White at ${new Date(at).toTimeString().slice(0, 8)}`));
  assert.equal(findAll(v, (n) => n.tag === 'form').length, 1);
  // Just sent, newer than the stream: the page shows it before the file is read again.
  const sent = { [lamp.id]: { state: 'done', question: 'qa', answer: { text: 'Green', at: NOW } } };
  assert.match(textOf(needsList({ needs: [{ ...lamp, answer: { text: 'White', at } }], now: NOW, act, answering: { on: true, sent } })), /answered: Green.*Saved/s);
  // Sent to other words that had this id then: not this question's answer.
  const other = textOf(needsList({ needs: [{ ...lamp, question: 'qz' }], now: NOW, act, answering: { on: true, sent } }));
  assert.doesNotMatch(other, /answered|Saved/);
});

test('needs: what is said while sending, when refused, and when saved', () => {
  const say = (state) => {
    const v = needsList({ needs: [lamp], now: NOW, act, answering: { on: true, sent: { [lamp.id]: state } } });
    const [status] = findAll(v, (n) => n.props.role === 'status');
    return [textOf(status), status.props.class];
  };
  assert.match(say({ state: 'sending' })[0], /Saving/);
  assert.deepEqual(say({ state: 'error', why: 'This choice is not one of the question.' }), ['Not saved: This choice is not one of the question.', 'answer-said bad']);
  assert.match(say({ state: 'done', question: 'qa', answer: { text: 'Green', at: NOW } })[0], /Saved in runline\.answers\.md/);
});

test('needs: a stream that is not live keeps the form and says so', () => {
  const v = needsList({ needs: [lamp], now: NOW, act, answering: { on: true, sent: {}, stale: true } });
  assert.equal(findAll(v, (n) => n.tag === 'form').length, 1);
  const [status] = findAll(v, (n) => n.props.role === 'status');
  assert.equal(textOf(status), 'Not connected, your answer is kept.');
  const error = needsList({ needs: [lamp], now: NOW, act, answering: { on: true, sent: { [lamp.id]: { state: 'error', why: 'x.' } }, stale: true } });
  assert.equal(textOf(findAll(error, (n) => n.props.role === 'status')[0]), 'Not saved: x.');
});
