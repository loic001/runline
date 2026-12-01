import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../../src/demo/index.js';
import { boardOf, sourceNotes } from '../../src/web/model/board.js';

const NOW = 1_800_000_000_000;
const demo = await demoState(NOW);

test('agents at work, with what they do and since when', () => {
  const { live } = boardOf(demo);
  assert.deepEqual(live.map((b) => b.label), ['map search', 'tide chart', 'assemble']);
  assert.equal(live[2].attempt.doing, 'Read the test report');
  assert.deepEqual(boardOf(demo, { stale: true }).live, []);
});

test('the runs shown are those at work, else the last one', () => {
  assert.deepEqual(boardOf(demo).runs.map((r) => r.title), ['Harbour guide']);
  const late = boardOf(demo, { stale: true }).runs;
  assert.deepEqual(late.map((r) => [r.title, r.live]), [['Harbour guide', false]]);
  const empty = { ...demo, runs: [], agents: [], attempts: [] };
  assert.deepEqual(boardOf(empty).runs, []);
});

test('a phase tells who works and what is not finished', () => {
  const [{ phases }] = boardOf(demo).runs;
  assert.deepEqual(phases.map((p) => [p.title, p.look, p.note]), [
    ['Contract', 'done', ''],
    ['Build', 'active', '2 live, 4 not finished'],
    ['Assemble', 'active', '1 live'],
    ['Review', 'todo', ''],
    ['Release', 'todo', ''],
  ]);
  assert.deepEqual(phases.map((p) => p.here), [false, true, true, false, false]);
});

test('counts are of all looks, whatever looks are chosen', () => {
  const all = boardOf(demo).counts;
  assert.deepEqual(boardOf(demo, { filter: { text: '', looks: ['cut'], run: null } }).counts, all);
  assert.equal(boardOf(demo, { filter: { text: '', looks: ['cut'], run: null } }).lanes.flatMap((l) => l.bars).length, all.cut);
});

test('needs name the agent that waits, the oldest first', () => {
  const { needs } = boardOf(demo);
  assert.deepEqual(needs.map((n) => [n.title.slice(0, 6), n.agent.label]), [['Send t', 'map layers'], ['Choose', 'tide alerts']]);
});

test('sources: an error, what was not understood, a reading that is late', () => {
  const notes = sourceNotes(demo, [], NOW);
  assert.deepEqual(notes.map((n) => [n.label, n.tone]), [['Agents', 'part'], ['Commits', 'ok'], ['Notes', 'bad'], ['Plans', 'ok']]);
  assert.match(notes.find((n) => n.label === 'Agents').text, /2 lines? not understood/);
  assert.match(notes.find((n) => n.label === 'Notes').text, /not readable/);
  assert.match(sourceNotes(demo, [], NOW + 200_000).find((n) => n.label === 'Plans').text, /last read 3 min ago/i);
  assert.equal(sourceNotes({ ...demo, sources: [] }, ['claude'], NOW)[0].text, 'reading');
});
