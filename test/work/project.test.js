// Reading a project from git (task 2.1): its work file, the tasks of its listed changes, its numbered folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readProject } from '../../src/work/project.js';
import { dirname, join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { fakeRepo, gitSync, tasksMd } from './fakes/repo.js';

const WORK = `version: 1
project: atlas
integration: integ/main
run:
  - billing
  - change: search
people: [maya]
tests:
  full: npm test
numbered:
  migrations: { folder: packages/db/migrations, name: "NNNN_*.sql" }
agents:
  rules: .runline/rules.md
`;
const repo = (files = {}) => fakeRepo({
  files: {
    '.runline/work.yaml': WORK,
    '.runline/rules.md': 'Never deploy.\n',
    'openspec/changes/billing/tasks.md': tasksMd([['1. Store', ['1.1 Make it', true], ['1.2 Fill it', false]]]),
    'packages/db/migrations/0013_a.sql': '', 'packages/db/migrations/0014_b.sql': '',
    ...files,
  },
});

test('reads the work file, the tasks of listed changes, the numbered files and the rules from the integration branch', async () => {
  const r = repo();
  r.commit('atlas: work file', 'integ/main');
  r.git('push', '-q', 'origin', 'integ/main');
  const snap = await readProject(r.folder);
  assert.equal(snap.folder, r.folder);
  assert.equal(snap.remote, r.remote);
  assert.equal(snap.integrationHead, r.head('origin/integ/main'));
  assert.equal(snap.work.project, 'atlas');
  assert.deepEqual(snap.problems, []);
  assert.equal(snap.tasks.billing, tasksMd([['1. Store', ['1.1 Make it', true], ['1.2 Fill it', false]]]));
  assert.equal(snap.tasks.search, null, 'a listed change without tasks.md is null');
  assert.deepEqual(snap.numberedFiles, { migrations: ['0013_a.sql', '0014_b.sql'] });
  assert.equal(snap.rules, 'Never deploy.\n');
});

test('fetches first: a tick pushed from another clone shows at the next read', async () => {
  const r = repo();
  r.commit('atlas: work file', 'integ/main');
  r.git('push', '-q', 'origin', 'integ/main');
  const elsewhere = join(dirname(r.folder), 'sam');
  gitSync(dirname(r.folder), 'clone', '-q', '-b', 'integ/main', r.remote, elsewhere);
  writeFileSync(join(elsewhere, 'openspec/changes/billing/tasks.md'), tasksMd([['1. Store', ['1.1 Make it', true], ['1.2 Fill it', true]]]));
  gitSync(elsewhere, 'commit', '-q', '-am', 'atlas: tick 1.2');
  gitSync(elsewhere, 'push', '-q', 'origin', 'integ/main');
  const snap = await readProject(r.folder);
  assert.match(snap.tasks.billing, /\[x\] 1\.2/);
});

test('a refused work file gives work null and its problems, and no tasks', async () => {
  const r = repo({ '.runline/work.yaml': 'version: 1\nproject: atlas\n' });
  r.commit('atlas: bad work file', 'integ/main');
  r.git('push', '-q', 'origin', 'integ/main');
  const snap = await readProject(r.folder);
  assert.equal(snap.work, null);
  assert.ok(snap.problems.length > 0);
  assert.deepEqual(snap.tasks, {});
});

test('no work file, a missing integration branch or a failed fetch stops that project with a reason, and throws nothing', async () => {
  const none = fakeRepo();
  assert.equal((await readProject(none.folder)).work, null);
  assert.match((await readProject(none.folder)).problems[0].message, /work\.yaml/);

  const r = repo({ '.runline/work.yaml': WORK.replace('integ/main', 'integ/other') });
  r.commit('atlas: points elsewhere', 'integ/main');
  r.git('push', '-q', 'origin', 'integ/main');
  const missing = await readProject(r.folder);
  assert.equal(missing.work, null);
  assert.match(missing.problems[0].message, /integ\/other/);

  const down = await readProject(r.folder, { git: async () => ({ code: 128, out: '', err: 'network is down' }) });
  assert.equal(down.work, null);
  assert.match(down.problems[0].message, /network is down/);
});

test('rules named by the work file but absent from the integration branch refuse the project', async () => {
  const r = repo();
  r.git('rm', '-q', '-f', '.runline/rules.md');
  r.commit('atlas: no rules', 'integ/main');
  r.git('push', '-q', 'origin', 'integ/main');
  const snap = await readProject(r.folder);
  assert.equal(snap.work, null);
  assert.match(snap.problems[0].message, /rules\.md/);
});

test('a rules file larger than an order carries is refused at reading, with the size said: a machine would refuse every order', async () => {
  const r = repo({ '.runline/rules.md': `${'r'.repeat(66_000)}\n` });
  const snap = await readProject(r.folder);
  assert.equal(snap.work, null);
  assert.deepEqual([snap.problems[0].key, snap.problems[0].message], ['agents.rules', '.runline/rules.md holds 66001 characters, 65536 at most: an order carries the rules to the machine, and a machine refuses a larger one']);
  const fits = await readProject(repo({ '.runline/rules.md': 'r'.repeat(65_536) }).folder);
  assert.equal(fits.rules.length, 65_536);
});
