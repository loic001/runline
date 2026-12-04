import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openspecAdapter } from '../src/adapters/openspec.js';
import { parseLane } from '../src/adapters/lib/lanes.js';
import { parseTicks, readTicks, tickKey } from '../src/adapters/lib/ticks.js';
import { merge } from '../src/core/index.js';
import { git, NOW, workplace } from './places.js';

const { folder, ctx } = workplace(test);
const at = (iso) => Date.parse(iso);

test('a tick is the author time of the commit that added its [x] line', () => {
  const log = [
    '\x00aaa\x00100', '', 'diff --git a/openspec/changes/maps/tasks.md b/openspec/changes/maps/tasks.md', '--- a/openspec/changes/maps/tasks.md', '+++ b/openspec/changes/maps/tasks.md',
    '@@ -1 +1 @@', '-- [ ] 1.1 Draw', '+- [x] 1.1 Draw', '@@ -2 +2 @@', '-- [ ] 1.2 Paint', '+- [x] 1.2 Paint',
    '\x00bbb\x00200', '', '--- a/openspec/changes/maps/tasks.md', '+++ b/openspec/changes/maps/tasks.md', '-- [x] 1.2 Paint', '+- [ ] 1.2 Paint',
    '\x00ccc\x00300', '', '--- a/openspec/changes/maps/tasks.md', '+++ b/openspec/changes/maps/tasks.md', '-- [x] 1.1 Draw', '+- [x] 1.1 Draw ', // the same words, moved
    '\x00ddd\x00400', '', '--- a/README.md', '+++ b/README.md', '+- [x] 9.9 Not a task file',
    '\x00eee\x00500', '', '--- /dev/null', '+++ b/openspec/changes/archive/2027-01-02-maps/tasks.md', '+- [x] 1.3 Archived with its tick',
    '\x00fff\x00nope',
  ].join('\n');
  const { ticks, skipped } = parseTicks(log);
  assert.deepEqual([...ticks], [[tickKey('maps', '1.1 Draw'), 100_000], [tickKey('maps', '1.3 Archived with its tick'), 500_000]]);
  assert.equal(skipped, 1);
});

test('read from the history of every branch, ticked, taken back, ticked again', async () => {
  const root = folder('history');
  const file = join(root, 'openspec/changes/maps/tasks.md');
  mkdirSync(join(root, 'openspec/changes/maps'), { recursive: true });
  const write = (a, b) => writeFileSync(file, `- [${a}] 1.1 Draw the coast\n- [${b}] 1.2 Paint the sea\n`);
  const commit = (message, date) => {
    git(root, ['add', '-A']);
    git(root, ['commit', '-q', '-m', message], date);
  };
  git(root, ['init', '-q', '-b', 'main']);
  write(' ', ' ');
  commit('plan', '2027-01-15T08:00:00Z');
  write('x', ' ');
  commit('1.1', '2027-01-15T09:00:00Z');
  git(root, ['checkout', '-q', '-b', 'lane/sea']);
  write('x', 'x');
  commit('1.2', '2027-01-15T10:00:00Z');
  write('x', ' ');
  commit('untick 1.2', '2027-01-15T10:30:00Z');
  write('x', 'x');
  commit('1.2 again', '2027-01-15T11:00:00Z');
  git(root, ['checkout', '-q', 'main']);
  const { ticks } = await readTicks({ root });
  assert.equal(ticks.get(tickKey('maps', '1.1 Draw the coast')), at('2027-01-15T09:00:00Z'));
  assert.equal(ticks.get(tickKey('maps', '1.2 Paint the sea')), at('2027-01-15T11:00:00Z'));
  assert.equal(await readTicks({ root: folder('not-a-repository') }).catch(() => 'refused'), 'refused');
});

test('lane files: a status line with its time starts a task, a Blocked heading blocks one', () => {
  const text = [
    '# Lane trust',
    'Change buyer-trust-score, base 2bdf426.',
    '## Progress',
    '- 2.1 started 2027-01-15T09:00:00Z',
    '- buyer-trust-score 2.2: started at 2027-01-15 09:30',
    '- 2.3 (2027-01-15): done, no time of day', // a date alone is not a start
    '- 2.4: blocked, no key for the sandbox',
    '## Blocked',
    '- 3.1 needs a person to sign the labels.',
    '- The command exits until then.',
    '## Decisions',
    '- 3.2 is simple.',
  ].join('\n');
  const { starts, blocked } = parseLane(text, ['buyer-trust-score', 'maps']);
  assert.deepEqual(starts, [
    { change: 'buyer-trust-score', id: '2.1', at: at('2027-01-15T09:00:00Z') },
    { change: 'buyer-trust-score', id: '2.2', at: new Date(2027, 0, 15, 9, 30).getTime() },
  ]);
  assert.deepEqual(blocked, [
    { change: 'buyer-trust-score', id: '2.4', text: 'no key for the sandbox' },
    { change: 'buyer-trust-score', id: '3.1', text: 'needs a person to sign the labels.' },
  ]);
  // A lane that names two changes as often: a line without its change cannot be told.
  assert.deepEqual(parseLane('maps and buyer-trust-score\n## Blocked\n- 1.1 waits\n- maps 1.2 waits\n- buyer-trust-score 2.1 waits', ['buyer-trust-score', 'maps']).blocked.map((b) => [b.change, b.id]), [[null, '1.1'], ['maps', '1.2'], ['buyer-trust-score', '2.1']]);
  // One named more than the others is the change of the lane.
  assert.deepEqual(parseLane('- maps 1.1 (2027-01-15): drawn\n- maps 1.2: begun\nSee buyer-trust-score.\n## Blocked\n- 1.3 waits', ['buyer-trust-score', 'maps']).blocked.map((b) => [b.change, b.id]), [['maps', '1.3']]);
});

test('the openspec adapter gives each task its tick, its lane start and its block', async () => {
  const root = folder('plans');
  mkdirSync(join(root, 'openspec/changes/maps'), { recursive: true });
  mkdirSync(join(root, 'loop/lanes'), { recursive: true });
  const tasks = (b) => writeFileSync(join(root, 'openspec/changes/maps/tasks.md'), `- [x] 1.1 Draw the coast\n- [${b}] 1.2 Paint the sea\n- [ ] 1.3 A person signs the map\n- [ ] 1.4 Name the bays\n`);
  git(root, ['init', '-q', '-b', 'main']);
  tasks(' ');
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'plan'], '2027-01-15T08:00:00Z');
  tasks('x');
  git(root, ['commit', '-q', '-am', '1.2'], '2027-01-15T10:00:00Z');
  writeFileSync(join(root, 'loop/lanes/sea.md'), '# Lane sea\n- 1.2 started 2027-01-15T09:15:00Z\n## Blocked\n- 1.4 no list of names yet\n');
  const snapshot = await openspecAdapter({ list: async () => null }).read(ctx(root));
  const byId = new Map(merge([snapshot], { now: NOW }).tasks.map((t) => [t.id.split(':').pop(), t]));
  assert.equal(byId.get('1.1').tickedAt, at('2027-01-15T08:00:00Z'));
  assert.deepEqual([byId.get('1.2').tickedAt, byId.get('1.2').laneAt], [at('2027-01-15T10:00:00Z'), at('2027-01-15T09:15:00Z')]);
  assert.equal(byId.get('1.4').blocked, 'no list of names yet');
  assert.equal(byId.get('1.3').tickedAt, undefined);
  assert.equal(snapshot.source.skipped, 0);
});

test('a lane file read again says what it says now, and a change added later is told', async () => {
  const root = folder('lanes-again');
  const change = (name) => {
    mkdirSync(join(root, `openspec/changes/${name}`), { recursive: true });
    writeFileSync(join(root, `openspec/changes/${name}/tasks.md`), '- [ ] 1.1 Draw\n- [ ] 1.2 Paint\n');
  };
  change('maps');
  mkdirSync(join(root, 'loop/lanes'), { recursive: true });
  const lane = join(root, 'loop/lanes/sea.md');
  writeFileSync(lane, '# Lane maps\n- 1.1 started 2027-01-15T09:15:00Z\n');
  const adapter = openspecAdapter({ list: async () => null, ticks: async () => null });
  const laneOf = async () => Object.fromEntries((await adapter.read(ctx(root))).tasks.filter((t) => t.laneAt || t.blocked).map((t) => [t.id, [t.laneAt ?? null, t.blocked ?? null]]));
  assert.deepEqual(await laneOf(), { 'openspec:maps:1.1': [at('2027-01-15T09:15:00Z'), null] });
  writeFileSync(lane, '# Lane maps\n- 1.1 started 2027-01-15T09:15:00Z\n## Blocked\n- 1.2 no paint left\n');
  assert.deepEqual(await laneOf(), { 'openspec:maps:1.1': [at('2027-01-15T09:15:00Z'), null], 'openspec:maps:1.2': [null, 'no paint left'] });
  // The same file, unchanged, now names the change of a second plan most: its lines go there.
  change('v2.sea');
  writeFileSync(join(root, 'loop/lanes/v2.md'), 'v2.sea v2.sea\n- 1.1 started 2027-01-16T08:00:00Z\n');
  const second = Object.entries(await laneOf()).filter(([id]) => !id.startsWith('openspec:maps:'));
  assert.deepEqual(second.map(([id, said]) => [id.split(':').pop(), said]), [['1.1', [at('2027-01-16T08:00:00Z'), null]]]);
});

test('the same tick committed again later keeps its first time', async () => {
  const log = [
    '\x00aaa\x001', '', '--- a/openspec/changes/maps/tasks.md', '+++ b/openspec/changes/maps/tasks.md', '-- [ ] 1.1 Do it', '+- [x] 1.1 Do it',
    '\x00bbb\x005', '', '--- a/openspec/changes/maps/tasks.md', '+++ b/openspec/changes/maps/tasks.md', '-- [ ] 1.1 Do it', '+- [x] 1.1 Do it',
  ].join('\n');
  assert.equal(parseTicks(log).ticks.get(tickKey('maps', '1.1 Do it')), 1000);

  // A lane branch ticks at 10:00; main gets the same line in its own commit at 12:00.
  const root = folder('two-branches');
  const file = join(root, 'openspec/changes/maps/tasks.md');
  mkdirSync(join(root, 'openspec/changes/maps'), { recursive: true });
  const commit = (box, date) => {
    writeFileSync(file, `- [${box}] 1.1 Draw the coast\n`);
    git(root, ['add', '-A']);
    git(root, ['commit', '-q', '-m', `box ${box}`], date);
  };
  git(root, ['init', '-q', '-b', 'main']);
  commit(' ', '2027-01-15T08:00:00Z');
  git(root, ['checkout', '-q', '-b', 'lane/coast']);
  commit('x', '2027-01-15T10:00:00Z');
  git(root, ['checkout', '-q', 'main']);
  commit('x', '2027-01-15T12:00:00Z');
  const { ticks } = await readTicks({ root });
  assert.equal(ticks.get(tickKey('maps', '1.1 Draw the coast')), at('2027-01-15T10:00:00Z'));
});
