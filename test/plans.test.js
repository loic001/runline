import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { adapters, PLANS } from '../src/adapters/index.js';
import { fixtures, workplace } from './places.js';

const BIN = join(import.meta.dirname, '../bin/runline.js');
const { copy, home } = workplace(test);
const both = copy('pstack/good', 'both');
cpSync(join(fixtures, 'superpowers/good'), both, { recursive: true });
const ids = (plans) => adapters({ plans }).map((a) => a.id);

test('pstack is the default, Superpowers is read only on request', () => {
  assert.deepEqual(PLANS, ['pstack', 'superpowers', 'all']);
  assert.ok(ids(undefined).includes('pstack') && !ids(undefined).includes('superpowers'));
  assert.ok(!ids('superpowers').includes('pstack') && ids('superpowers').includes('superpowers'));
  assert.ok(ids('all').includes('pstack') && ids('all').includes('superpowers'));
  assert.throws(() => adapters({ plans: 'jira' }), /plans is/);
});

test('--json shows the pstack plans, and the other method only with --plans', () => {
  const run = (...args) => {
    const got = spawnSync(process.execPath, [BIN, '--json', '--root', both, ...args], { cwd: both, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 30_000 });
    assert.equal(got.status, 0, got.stderr);
    return JSON.parse(got.stdout);
  };
  const titles = (...args) => run(...args).plans.map((p) => p.title).filter((title) => ['Harbour guide', 'Lamp', 'lamp-plan'].includes(title)).sort();
  assert.deepEqual(titles(), ['Harbour guide', 'Lamp']);
  assert.deepEqual(titles('--plans', 'superpowers'), ['lamp-plan']);
  assert.deepEqual(titles('--plans', 'all'), ['Harbour guide', 'Lamp', 'lamp-plan']);
  const bad = spawnSync(process.execPath, [BIN, '--plans', 'jira'], { encoding: 'utf8' });
  assert.deepEqual([bad.status, bad.stdout], [2, '']);
});
