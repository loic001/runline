// The fakes the builders share do what they say: the scripted agent commits and ticks, the clock
// moves only when told, the transport goes silent when cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeClock } from './fakes/clock.js';
import { fakeRepo, tasksMd } from './fakes/repo.js';
import { fakeTransport } from './fakes/ssh.js';

const AGENT = join(import.meta.dirname, 'fakes/agent.mjs');

test('the scripted agent commits in its first folder and ticks its task, and reads nothing on stdin', () => {
  const repo = fakeRepo({ files: { 'openspec/changes/billing/tasks.md': tasksMd([['2. Store', ['2.1 Make the table', true], ['2.2 Fill the table', false]]]) } });
  const file = join(repo.folder, '..', 'instructions.md');
  const seen = join(repo.folder, '..', 'seen.json');
  writeFileSync(file, 'project: atlas\nchange: billing\ntask: 2.2\nkind: work\nfolders: packages/db\n\nFill the table.\n');
  const before = repo.head();
  const got = spawnSync(process.execPath, [AGENT, file], { cwd: repo.folder, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env: { ...process.env, FAKE_AGENT: JSON.stringify({ commit: true, tick: true, report: seen, stream: [{ type: 'result' }] }) } });
  assert.equal(got.status, 0, got.stderr);
  assert.equal(got.stdout, '{"type":"result"}\n');
  assert.notEqual(repo.head(), before);
  assert.match(readFileSync(join(repo.folder, 'openspec/changes/billing/tasks.md'), 'utf8'), /- \[x\] 2\.2 Fill the table/);
  assert.equal(readFileSync(join(repo.folder, 'packages/db/task-2.2.txt'), 'utf8'), 'billing 2.2\n');
  assert.ok(['', null].includes(JSON.parse(readFileSync(seen, 'utf8')).stdin));
  const failing = spawnSync(process.execPath, [AGENT, file], { cwd: repo.folder, env: { ...process.env, FAKE_AGENT: '{"exit":3}' } });
  assert.equal(failing.status, 3);
});

test('the fake clock moves only when told, and wakes the sleepers it passes', async () => {
  const clock = fakeClock(1_000);
  let woke = false;
  clock.sleep(500).then(() => {
    woke = true;
  });
  await clock.advance(499);
  assert.deepEqual([clock.now(), woke], [1_499, false]);
  await clock.advance(1);
  assert.deepEqual([clock.now(), woke], [1_500, true]);
});

test('the fake transport hands the line to the handler with the machine of its key, until cut', async () => {
  const ssh = fakeTransport('beta', (machine, line) => `${machine}:${line}`);
  assert.equal(await ssh.exchange('{}'), 'beta:{}');
  ssh.cut();
  await assert.rejects(ssh.exchange('{}'), /timed out/);
  ssh.mend();
  assert.deepEqual(ssh.sent, ['{}']);
  assert.equal(await ssh.exchange('x'), 'beta:x');
});
