import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { taskOf } from '../src/adapters/claude/task.js';
import { merge } from '../src/core/index.js';
import { listStores, parseRegistry, parseStoreList, readProjects } from '../src/projects/config.js';
import { projectAdapters, withProject } from '../src/projects/adapters.js';
import { projectSources } from '../src/projects/index.js';
import { NOW, workplace } from './places.js';

const { folder, copy, top } = workplace(test);
const BIN = join(import.meta.dirname, '..', 'bin/runline.js');
const LIST = JSON.stringify({ stores: [{ id: 'crm', root: '/plans/crm' }, { id: 'ops', root: '/plans/ops' }, { id: 'bad', root: 'relative' }, { root: '/x' }], status: [] });

test('the stores of openspec store list, and of its registry when the command is not there', async () => {
  assert.deepEqual(parseStoreList(LIST), [{ id: 'crm', root: '/plans/crm' }, { id: 'ops', root: '/plans/ops' }]);
  assert.equal(parseStoreList('not json'), null);
  const registry = 'version: 1\nstores:\n  crm:\n    backend:\n      type: git\n      local_path: /plans/crm\n  ops:\n    backend:\n      local_path: "/plans/ops"\nother:\n  x:\n    local_path: /nope\n';
  assert.deepEqual(parseRegistry(registry), [{ id: 'crm', root: '/plans/crm' }, { id: 'ops', root: '/plans/ops' }]);

  const asked = [];
  const runner = async (command, args, options) => {
    asked.push([command, args, options.timeout, options.env.OPENSPEC_TELEMETRY]);
    return LIST;
  };
  assert.deepEqual((await listStores({ home: '/h', runner })).from, 'openspec store list');
  assert.deepEqual(asked, [['openspec', ['store', 'list', '--json'], 10_000, '0']]);

  const home = folder('store-home');
  mkdirSync(join(home, '.local/share/openspec/stores'), { recursive: true });
  writeFileSync(join(home, '.local/share/openspec/stores/registry.yaml'), registry);
  for (const runner of [async () => null, async () => { throw new Error('failed'); }, async () => 'garbage']) {
    const got = await listStores({ home, env: {}, runner });
    assert.deepEqual([got.from, got.stores.length], ['the openspec registry', 2]);
  }
  assert.deepEqual(await listStores({ home: folder('bare-home'), env: {}, runner: async () => null }), { stores: [], from: null });
});

test('runline.projects.json: stores, their code, plain folders, people', async () => {
  const root = folder('config');
  const stores = async () => ({ stores: [{ id: 'crm', root: '/plans/crm' }, { id: 'ops', root: '/plans/ops' }], from: 'openspec store list' });
  assert.equal(await readProjects({ root, stores }), null, 'no file: one folder, as before');

  writeFileSync(join(root, 'runline.projects.json'), JSON.stringify({
    stores: 'all',
    projects: [{ id: 'crm', code: ['../crm-app', '~/code/crm-api'] }, { id: 'Runline', path: 'runline' }, { id: 'gone' }],
    people: ['JB', '', 3],
  }));
  const got = await readProjects({ root, home: '/home/me', stores });
  assert.deepEqual(got.projects, [
    { id: 'crm', label: 'crm', folders: ['/plans/crm', join(top, 'crm-app'), '/home/me/code/crm-api'] },
    { id: 'ops', label: 'ops', folders: ['/plans/ops'] },
    { id: 'runline', label: 'runline', folders: [join(root, 'runline')] },
  ]);
  assert.deepEqual(got.people, ['JB']);
  assert.deepEqual(got.problems, ['gone is not a registered OpenSpec store']);

  // Folders only: the store list is not asked.
  writeFileSync(join(root, 'only.json'), JSON.stringify({ projects: [{ path: 'Site One' }] }));
  const never = async () => assert.fail('asked the stores');
  assert.deepEqual((await readProjects({ root, file: 'only.json', stores: never })).projects.map((p) => p.id), ['site-one']);

  for (const [text, why] of [['{', /not JSON/], ['[]', /object/], ['{"projects":{}}', /list/], ['{"stores":3}', /stores/], ['{"projects":[{"path":"x","code":"y"}]}', /code/], ['{"projects":[{"id":"!!"}]}', /id/]]) {
    writeFileSync(join(root, 'wrong.json'), text);
    await assert.rejects(readProjects({ root, file: 'wrong.json', stores }), why, text);
  }
  await assert.rejects(readProjects({ root, file: 'missing.json', stores }), /cannot be read/);
});

test('a folder belongs to one project only: the second that names it is told', async () => {
  const root = folder('config-shared');
  const stores = async () => ({ stores: [{ id: 'acme', root: '/plans/acme' }, { id: 'platform', root: '/plans/platform' }], from: 'openspec store list' });
  writeFileSync(join(root, 'runline.projects.json'), JSON.stringify({
    projects: [{ id: 'acme', code: ['/code/mono'] }, { id: 'platform', code: ['/code/mono/', '/code/infra'] }, { id: 'again', path: '/plans/acme' }],
  }));
  const got = await readProjects({ root, stores });
  assert.deepEqual(got.projects, [
    { id: 'acme', label: 'acme', folders: ['/plans/acme', '/code/mono'] },
    { id: 'platform', label: 'platform', folders: ['/plans/platform', '/code/infra'] },
  ]);
  assert.deepEqual(got.problems, ['/code/mono is already in acme: left out of platform', '/plans/acme is already in acme: left out of again']);
});

/** A fake adapter: one agent per folder, and one agent seen from both folders. */
const fake = () => {
  const read = async (ctx) => {
    if (ctx.root.endsWith('broken')) throw new Error('nope');
    const name = ctx.root.split('/').pop();
    return {
      schema: 1, source: { id: 'acme', label: 'Acme', status: 'ok', skipped: 1, readAt: ctx.now() },
      agents: [{ id: `acme:${name}`, label: name, taskId: 'plan:p:1.1' }, { id: 'acme:shared', label: 'shared' }],
      attempts: [{ id: `acme:${name}.1`, agentId: `acme:${name}`, startedAt: NOW - 1000, lastSignAt: NOW }],
    };
  };
  return [{ id: 'acme', label: 'Acme', detect: async (ctx) => !ctx.root.endsWith('empty'), read, activity: async (ctx, id) => (id === `acme:${ctx.root.split('/').pop()}.1` ? [{ id: 'acme:e1', title: ctx.root }] : null) },
    { id: 'plan', label: 'Plan', detect: async () => true, read: async (ctx) => ({ schema: 1, source: { id: 'plan', label: 'Plan', status: 'ok', readAt: ctx.now() }, plans: [{ id: 'plan:p', title: 'P' }], tasks: [{ id: 'plan:p:1.1', planId: 'plan:p', title: '1.1 Draw', done: false }] }) }];
};
const ctx = { root: '/', home: '/', now: () => NOW };

test('one source per kind of adapter and project, ids and entries of the project', async () => {
  const adapters = projectAdapters([{ id: 'crm', label: 'crm', folders: ['/w/one', '/w/two'] }, { id: 'ops', label: 'ops', folders: ['/w/empty'] }], fake);
  assert.deepEqual(adapters.map((a) => [a.id, a.label]), [['acme-crm', 'Acme, crm'], ['plan-crm', 'Plan, crm'], ['acme-ops', 'Acme, ops'], ['plan-ops', 'Plan, ops']]);
  const [acme, plan] = adapters;
  const snapshot = await acme.read(ctx);
  assert.deepEqual(snapshot.agents.map((a) => [a.id, a.project, a.taskId ?? null]), [['acme-crm:one', 'crm', 'plan-crm:p:1.1'], ['acme-crm:shared', 'crm', null], ['acme-crm:two', 'crm', 'plan-crm:p:1.1']]);
  assert.deepEqual([snapshot.source.project, snapshot.source.skipped], ['crm', 2]);
  const state = merge([snapshot, await plan.read(ctx)], { now: NOW });
  assert.deepEqual(state.agents.map((a) => a.taskId), ['plan-crm:p:1.1', 'plan-crm:p:1.1', null]);
  assert.deepEqual(state.plans.map((p) => [p.id, p.project]), [['plan-crm:p', 'crm']]);
  assert.equal(state.sources[0].skipped, 2, 'the agent seen from both folders is kept once');
  // The activity goes to the folder that knows the attempt, with its own id.
  assert.deepEqual(await acme.activity(ctx, 'acme-crm:two.1'), [{ id: 'acme:e1', title: '/w/two' }]);
  assert.equal(await acme.activity(ctx, 'acme-crm:nothing'), null);
  assert.equal(await adapters[2].detect(ctx), false);
});

test('the work of a fleet, read in a folder of a project, reaches the page: the newest status of the folders, with its project', async () => {
  const work = (at, name) => ({ answering: true, at, coordinator: name, machines: [], items: [], merged: [] });
  const folderWork = { '/w/one': work(NOW - 20_000, 'old'), '/w/two': work(NOW - 5_000, 'new'), '/w/none': null };
  const make = () => [{
    id: 'work', label: 'Work', detect: () => true,
    read: async ({ root }) => ({ schema: 1, source: { id: 'work', label: 'Work', status: 'ok', readAt: NOW }, ...(folderWork[root] && { work: folderWork[root] }), agents: [{ id: `work:${root.slice(3)}`, label: root, machine: 'beta' }] }),
  }];
  const [adapter] = projectAdapters([{ id: 'crm', label: 'crm', folders: ['/w/one', '/w/two', '/w/none'] }], make);
  const snapshot = await adapter.read(ctx);
  assert.equal(snapshot.work.coordinator, 'new');
  assert.deepEqual(snapshot.agents.map((a) => [a.id, a.machine]), [['work-crm:one', 'beta'], ['work-crm:two', 'beta'], ['work-crm:none', 'beta']], 'where an agent runs is kept');
  assert.equal(merge([snapshot], { now: NOW }).sources[0].work.coordinator, 'new');
  const [alone] = projectAdapters([{ id: 'crm', label: 'crm', folders: ['/w/none'] }], make);
  assert.equal('work' in (await alone.read(ctx)), false);
  assert.equal((await withProject(make()[0], 'crm').read({ ...ctx, root: '/w/two' })).work.coordinator, 'new');
});

test('a folder that cannot be read is counted, the others are read', async () => {
  const [acme] = projectAdapters([{ id: 'crm', label: 'crm', folders: ['/w/one', '/w/broken'] }], fake);
  const snapshot = await acme.read(ctx);
  // Read, but not whole: the folder is said, so that no count passes for whole.
  assert.deepEqual([snapshot.source.status, snapshot.source.skipped, snapshot.agents.length, snapshot.source.error], ['ok', 1, 2, '1 of 2 folders not read: nope']);
  const [alone] = projectAdapters([{ id: 'crm', label: 'crm', folders: ['/w/broken'] }], fake);
  const bad = await alone.read(ctx);
  assert.deepEqual([bad.source.status, bad.source.error], ['error', 'nope']);
});

test('the needs of the folder runline runs in stay the plain needs source, with its project', async () => {
  const sources = projectSources({ projects: [{ id: 'crm', label: 'crm', folders: ['/w/crm', '/w/app'] }] }, '/w/app/sub', () => [{ id: 'needs', label: 'Needs', detect: async () => true, read: async () => ({}) }]);
  assert.deepEqual(sources.map((a) => a.id), ['needs-crm', 'needs']);
  const tagged = withProject({ id: 'x', read: async () => ({ schema: 1, source: { id: 'x' }, needs: [{ id: 'x:1' }] }) }, 'crm');
  assert.deepEqual((await tagged.read(ctx)).needs, [{ id: 'x:1', project: 'crm' }]);
});

test('an agent asked "Task 2.3 of a-change" works on that OpenSpec task', () => {
  assert.equal(taskOf('Work ONLY in x.\nTask 2.3 of buyer-trust-score. Use TDD.'), 'openspec:buyer-trust-score:2.3');
  assert.equal(taskOf('Task 4 of maps'), 'openspec:maps:4');
  assert.equal(taskOf('Full run of lane/x'), null);
  assert.equal(taskOf(null), null);
});

test('--json with runline.projects.json: every entry carries its project', () => {
  const root = folder('two-projects');
  copy('openspec/good', 'two-projects/harbour');
  copy('openspec/good', 'two-projects/ferry');
  writeFileSync(join(root, 'runline.projects.json'), JSON.stringify({ projects: [{ path: 'harbour' }, { path: 'ferry' }], people: ['Ana'] }));
  const home = folder('json-home');
  const got = spawnSync(process.execPath, [BIN, '--json'], { cwd: root, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 30_000 });
  assert.equal(got.stderr, '');
  const state = JSON.parse(got.stdout);
  assert.deepEqual(state.projects, { list: [{ id: 'harbour', label: 'harbour' }, { id: 'ferry', label: 'ferry' }], people: ['Ana'] });
  assert.deepEqual(state.plans.map((p) => [p.id, p.project]).sort(), [
    ['openspec-ferry:harbour-map', 'ferry'], ['openspec-ferry:tide-tables', 'ferry'], ['openspec-harbour:harbour-map', 'harbour'], ['openspec-harbour:tide-tables', 'harbour'],
  ]);
  assert.ok(state.tasks.every((t) => t.project === 'harbour' || t.project === 'ferry'));
  assert.ok(state.sources.some((s) => s.id === 'openspec-harbour' && s.project === 'harbour'));
  const wrong = spawnSync(process.execPath, [BIN, '--json', '--projects', 'missing.json'], { cwd: root, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
  assert.deepEqual([wrong.status, wrong.stderr], [2, 'missing.json cannot be read\n']);
});
