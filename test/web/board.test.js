import test from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../../src/demo/index.js';
import { boardOf, sourceNotes } from '../../src/web/model/board.js';

const NOW = 1_800_000_000_000;
const demo = await demoState(NOW);
const board0 = boardOf(demo);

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
    ['Contract', 'idle', ''],
    ['Build', 'active', '1 at work, 1 quiet, 4 not finished'],
    ['Assemble', 'active', '1 at work'],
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

test('a step whose agents are all quiet is not at work', async () => {
  const later = boardOf({ ...demo, agents: demo.agents.map((a) => (a.state === 'running' ? { ...a, state: 'quiet' } : a)) });
  assert.deepEqual(later.runs[0].phases.slice(1, 3).map((p) => [p.look, p.here, p.note.split(',')[0]]), [['quiet', true, '2 quiet'], ['quiet', true, '1 quiet']]);
  assert.deepEqual(board0.crew, { working: 2, quiet: 1 });
});

test('a run says how it ended', () => {
  const killed = boardOf({ ...demo, runs: demo.runs.map((r) => ({ ...r, outcome: 'killed' })) });
  assert.equal(killed.runs[0].outcome, 'killed');
});

const MIN = 60_000;
/** Agents [label, run, from, to, state, more]; one attempt each. */
function stateOf(rows, runs = [{ id: 'x:r1', title: 'Lamps', startedAt: NOW - 600 * MIN }, { id: 'x:r2', title: 'Pier', startedAt: NOW - 300 * MIN }]) {
  const agents = rows.map(([label, runId, , , state, more], i) => ({ id: `x:a${i}`, label, runId, taskId: null, lane: null, phaseId: null, state, ...more }));
  const attempts = rows.map(([, , from, to, state, , reason], i) => ({
    id: `x:a${i}.1`, agentId: `x:a${i}`, number: 1, startedAt: NOW - from * MIN, lastSignAt: NOW - to * MIN, endedAt: state === 'running' ? null : NOW - to * MIN,
    state, reason: reason ?? (state === 'done' ? 'result' : state === 'running' ? 'recent-sign' : 'stopped'), cause: null, evidence: [], doing: null,
  }));
  return { now: NOW, sources: [], runs: runs.map((r) => ({ phases: [], phaseId: null, endedAt: null, outcome: null, ...r })), agents, attempts, plans: [], tasks: [], needs: [], events: [], interruptions: [] };
}
const stoppedOf = (rows) => {
  const { stopped } = boardOf(stateOf(rows));
  return Object.fromEntries(Object.entries(stopped).map(([group, list]) => [group, list.map((b) => [b.label, b.later])]));
};

test('what stopped, the latest first', () => {
  assert.deepEqual(board0.stopped.open.map((b) => [b.label, b.look]), [['tide alerts', 'blocked'], ['map layers', 'partial'], ['weather line', 'unknown'], ['offline copy', 'cut']]);
  assert.deepEqual([board0.stopped.again, board0.stopped.older], [[], []]);
  assert.deepEqual(boardOf(demo, { stale: true }).stopped.open.map((b) => b.label), board0.stopped.open.map((b) => b.label), 'the reading that stopped stops nobody');
});

test('a later agent of the same run and name, or of the same task, is told and leaves the main list', () => {
  const [cut, done] = [['build', 'x:r1', 100, 90, 'cut'], ['build', 'x:r1', 80, 70, 'done']];
  assert.deepEqual(stoppedOf([cut, done]), { open: [], again: [['build', 'same name ran later: done']], older: [] });
  assert.deepEqual(stoppedOf([cut, ['build', 'x:r1', 80, 70, 'cut']]), { open: [['build', null]], again: [['build', 'same name ran later: cut']], older: [] }, 'told once');
  assert.deepEqual(stoppedOf([['a', 'x:r1', 100, 90, 'cut', { taskId: 't:1' }], ['b', 'x:r2', 80, 70, 'done', { taskId: 't:1' }]]).again, [['a', 'same task ran later: done']]);
  assert.deepEqual(stoppedOf([['build', 'x:r1', 100, 60, 'cut'], done]).open, [['build', null]], 'one beside it is not a later try');
  assert.deepEqual(stoppedOf([['Agent', 'x:r1', 100, 90, 'cut'], ['Agent', 'x:r1', 80, 70, 'done']]).open, [['Agent', null]], 'the name of who has none');
});

test('the same name in another run is told, and stays in the main list', () => {
  assert.deepEqual(stoppedOf([['build', 'x:r1', 100, 90, 'cut'], ['build', 'x:r2', 80, 70, 'done']]).open, [['build', 'same name ran later in Pier: done']]);
});

test('those of long before the last activity are apart', () => {
  const rows = [['old', 'x:r1', 60 * 48, 60 * 47, 'cut'], ['new', 'x:r2', 100, 90, 'cut']];
  assert.deepEqual(stoppedOf(rows), { open: [['new', null]], again: [], older: [['old', null]] });
  assert.deepEqual(stoppedOf(rows.slice(0, 1)).older, [], 'the last activity, not the clock');
});

test('the strips show who is at work, also in a run without steps', () => {
  const steps = { phases: [{ id: 'b', title: 'Build', state: 'stopped' }], phaseId: 'b' };
  const runs = [{ id: 'x:r1', title: 'Lamps', startedAt: 1, ...steps, endedAt: NOW - 200 * MIN, outcome: 'killed' }, { id: 'x:r2', title: 'Session', startedAt: 2 }];
  const dead = ['build', 'x:r1', 400, 210, 'cut', { phaseId: 'b' }];
  const strips = (rows) => boardOf(stateOf(rows, runs)).runs.map((r) => [r.title, r.live, r.crew, r.last, r.phases.map((p) => p.here)]);
  assert.deepEqual(strips([dead, ['a', 'x:r2', 10, 0, 'running'], ['b', 'x:r2', 10, 0, 'running']]), [['Session', true, { working: 2, quiet: 0 }, false, []]]);
  assert.deepEqual(strips([dead, ['a', 'x:r2', 10, 5, 'done']]), [['Lamps', false, { working: 0, quiet: 0 }, true, [false]]]);
  assert.deepEqual(strips([dead, ['a', null, 10, 0, 'running']]), [], 'work that belongs to no run');
});

test('needs of a file keep the order of the file, after those that have a time', () => {
  const at = (rank, id, since = null) => ({ id, title: id, detail: null, since, agentId: null, choices: [], answer: null, rank });
  const state = { ...demo, needs: [at(2, 'needs:a-1'), at(null, 'x:old', 5), at(0, 'needs:b-1'), at(1, 'needs:c-1')] };
  assert.deepEqual(boardOf(state).needs.map((n) => n.id), ['x:old', 'needs:b-1', 'needs:c-1', 'needs:a-1']);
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

test('a need seen on several machines is one need, with where it was seen; the copy that can be answered stands for it', () => {
  const need = (id, more = {}) => ({ id, question: `q ${id}`, title: 'Deploy on Friday?', detail: 'Three words more.', since: null, agentId: null, choices: ['Yes', 'No'], answer: null, rank: 0, ...more });
  const machines = [{ name: 'mac', local: true }, { name: 'forge' }, { name: 'vps' }];
  const sources = [{ id: 'needs', machine: 'mac' }, { id: 'forge--needs', machine: 'forge' }, { id: 'vps--ralph', machine: 'vps' }];
  const state = {
    ...demo, machines, sources,
    needs: [
      need('forge--needs:a-1', { rank: 0 }),
      need('needs:a-1'),
      need('vps--ralph:x', { detail: 'Three   words more.\n' }),
      need('forge--needs:b-1', { title: 'Another', rank: 1 }),
    ],
  };
  const { needs } = boardOf(state);
  assert.deepEqual(needs.map((n) => [n.id, n.seen]), [['needs:a-1', ['mac', 'forge', 'vps']], ['forge--needs:b-1', ['forge']]]);
  assert.deepEqual(needs[0].copies.map((c) => c.id), ['forge--needs:a-1', 'needs:a-1', 'vps--ralph:x']);
  // One machine: nothing to say about where.
  assert.deepEqual(boardOf({ ...demo, needs: [need('needs:a-1')] }).needs.map((n) => n.seen), [[]]);
});
