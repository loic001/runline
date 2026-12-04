// The newcomer's path, as README.md and docs/work.md tell it, in a fresh clone of the demo project
// harbour with its scripted agents: `runline work init`, `runline work local --as maya` takes every
// task that does not wait for a person through dev and staging, maya approves production at the
// keyboard; then `runline work plan` writes a small change (a group on the Codex stand-in, a script
// task, a research task, a named check that fails once), the person lists it in run, and
// `runline work local --as maya` takes it to production; `runline work report` shows the evidence,
// the fix round and the waits. It runs the real command, real git, the demo's real stages (local
// services on free ports), and takes minutes, so it runs only when RUNLINE_DEMO names a checkout:
//   RUNLINE_DEMO=../runline-demo node --test test/work/newcomer.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { localFolder } from '../../src/work/local.js';

const DEMO = process.env.RUNLINE_DEMO ? resolve(process.env.RUNLINE_DEMO) : null;
const BIN = join(import.meta.dirname, '../../bin/runline.js');
const PLANS = ['berth-inventory', 'booking-flow', 'service-surface'];

const freePort = () => new Promise((done) => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => done(port));
  });
});

/** `runline <args>` in `cwd`, as a person types it: its output and exit code, and how long it took. */
function runline(args, { cwd, env }) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(process.execPath, [BIN, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('close', (code) => done({ code, out, ms: Date.now() - started }));
  });
}

test('the newcomer\'s path: init, local --as maya, approve at the keyboard, plan a change, list it, local again to production, the report', { skip: DEMO ? false : 'RUNLINE_DEMO names no demo checkout', timeout: 40 * 60_000 }, async (t) => {
  const top = mkdtempSync(join(tmpdir(), 'runline-newcomer-'));
  const remote = join(top, 'harbour.git');
  const harbour = join(top, 'harbour');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  // the demo is only read: a bare copy stands for the remote a newcomer clones
  git(top, 'clone', '-q', '--bare', DEMO, remote);
  git(top, 'clone', '-q', remote, harbour);
  const env = {
    // each stage runs in a checkout of its own: ENVS_DIR puts the three services' folders in one place
    ...process.env, RUNLINE_UPDATE_CHECK: 'off', DEPLOY_TOKEN: 'harbour-local', SCRIPTED_MS: '300', SLOW: '0', ENVS_DIR: join(top, 'envs'),
    PORT_DEV: String(await freePort()), PORT_STAGING: String(await freePort()), PORT_PRODUCTION: String(await freePort()),
    // the fail-once knob of the demo: the first attempt of marina-hours 1.1 leaves the smoke check red
    SCRIPTED_FAULTS: JSON.stringify({ 'marina-hours/1.1': { smokeOnce: true } }),
  };
  t.after(() => {
    execFileSync(join(harbour, 'deploy/stop.sh'), ['all'], { cwd: harbour, env, stdio: 'ignore' });
    rmSync(localFolder(harbour), { recursive: true, force: true });
    rmSync(top, { recursive: true, force: true });
  });
  const timed = [];
  const step = async (name, args) => {
    const got = await runline(args, { cwd: harbour, env });
    timed.push([name, got.ms]);
    t.diagnostic(`${name}: ${(got.ms / 1000).toFixed(1)} s`);
    return got;
  };
  const live = (stage) => readFileSync(join(env.ENVS_DIR, stage, 'history'), 'utf8').trim().split('\n').at(-1);
  const approve = (commit) => step('approve production at the keyboard', ['work', 'ctl', 'approve', '--project', 'harbour', '--stage', 'production', '--commit', commit]);

  const init = await step('runline work init', ['work', 'init']);
  assert.equal(init.code, 0, init.out);
  assert.match(init.out, /^Wrote \.runline\/fleet\.yaml: this machine alone, .*, the coordinator, 2 agents at once on the accounts main and codex \(runner codex\)\.$/m);

  const first = await step('runline work local --as maya, first run', ['work', 'local', '--as', 'maya']);
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /approvals typed at this keyboard count as maya; /);
  const head = git(remote, 'rev-parse', 'integ/main');
  const open = PLANS.flatMap((plan) => git(remote, 'show', `integ/main:openspec/changes/${plan}/tasks.md`).split('\n').filter((line) => line.startsWith('- [ ] ')).map((line) => `${plan} ${line.split(' ')[3]}`));
  assert.deepEqual(open, ['booking-flow 4.1', 'booking-flow 4.2', 'service-surface 2.4', 'service-surface 2.5'], 'only the tasks of maya and those after them are open');
  assert.deepEqual([live('dev'), live('staging')], [head, head], 'dev and staging serve the head of integ/main');
  assert.equal(existsSync(join(env.ENVS_DIR, 'production/history')), false, 'nothing reaches production before maya approves');
  assert.match(first.out, /^integ\/main was not on the remote: made from its default branch at [0-9a-f]{12}; finished work is merged there$/m);
  assert.match(first.out, new RegExp(`waits for maya to approve it, here:\n +runline work ctl approve --project harbour --stage production --commit ${head}\n`));
  assert.match(first.out, /^29 tasks merged in /m);

  // at the keyboard, with no coordinator running: said at once, applied at the next start
  const asked = await approve(head);
  assert.equal(asked.code, 1, asked.out);
  assert.match(asked.out, /^no coordinator runs here: request #\d+ is queued and is applied at the next start/);
  assert.ok(asked.ms < 5_000, `ctl answered in ${asked.ms} ms`);

  const planned = await step('runline work plan', ['work', 'plan', 'Tell boat owners when the harbour office is open', '--change', 'marina-hours']);
  assert.equal(planned.code, 0, planned.out);
  assert.match(planned.out, /^openspec\/changes\/marina-hours\/: written by scripted, and it passed every check\.$/m);
  assert.match(planned.out, /^  start +marina-hours 1\.1, agent second$/m);
  assert.match(planned.out, /^ +marina-hours 2\.1, agent scripted$/m);

  // the person lists it in run, with the owners the plan printed, on the integration branch
  git(harbour, 'checkout', '-q', '-b', 'list-marina-hours', 'origin/integ/main');
  const work = readFileSync(join(harbour, '.runline/work.yaml'), 'utf8');
  const listed = work
    .replace(/(\n  - change: service-surface\n    waits: [^\n]*\n)/, '$1  - marina-hours\n')
    .replace(/(\nowners:[^\n]*\n)/, '$1  marina-hours:\n    "1": [packages/hours]\n    "2": [notes]\n');
  assert.notEqual(listed, work);
  writeFileSync(join(harbour, '.runline/work.yaml'), listed);
  const checked = await step('runline work check', ['work', 'check']);
  assert.equal(checked.code, 0, checked.out);
  git(harbour, 'add', '.runline/work.yaml', 'openspec/changes/marina-hours');
  git(harbour, '-c', 'user.name=Maya', '-c', 'user.email=maya@harbour.example', 'commit', '-q', '-m', 'List marina-hours in run');
  git(harbour, 'push', '-q', 'origin', 'HEAD:integ/main');
  git(harbour, 'checkout', '-q', 'main');

  const second = await step('runline work local --as maya, the planned change', ['work', 'local', '--as', 'maya']);
  assert.equal(second.code, 0, second.out);
  assert.equal(git(remote, 'rev-list', '-1', 'env/production'), head, 'maya\'s approval at the keyboard took the first head to production');
  assert.match(second.out, new RegExp(`^live +${head.slice(0, 12)} in production$`, 'm'));
  for (const task of ['1.1', '1.2', '2.1']) assert.match(second.out, new RegExp(`^merged +harbour/marina-hours/${task.replace('.', '\\.')} as [0-9a-f]{12}$`, 'm'));
  assert.match(second.out, /^failed +harbour\/marina-hours\/1\.1 work: named-check-red, a fix starts from its head$/m);
  assert.match(second.out, /^started +harbour\/marina-hours\/1\.1 fix on /m);
  const next = git(remote, 'rev-parse', 'integ/main');
  assert.equal(git(remote, 'show', `${next}:openspec/changes/marina-hours/research/2.1.md`).split('\n')[0], '# Which marinas near harbour publish winter hours');
  assert.match(git(remote, 'show', `${next}:packages/hours/HOURS.md`), /\| January \| winter \| 09:00 \| 17:00 \|/);
  assert.match(git(remote, 'log', '-1', '--format=%B', '--grep=marina-hours/1.1', next), /^Tested: npm run test:hours, exit 0, /m);

  const again = await approve(next);
  assert.equal(again.code, 1, again.out);
  const third = await step('runline work local --as maya, production', ['work', 'local', '--as', 'maya']);
  assert.equal(third.code, 0, third.out);
  assert.equal(live('production'), next);

  const report = await step('runline work report', ['work', 'report']);
  assert.equal(report.code, 0, report.out);
  assert.match(report.out, /^fix rounds: check 1$/m);
  assert.match(report.out, /^tested, per merged task:$/m);
  assert.match(report.out, /^  harbour\/marina-hours\/1\.1 +npm run test:hours: exit 0, .*node tools\/smoke\.mjs: exit 0/m);
  assert.match(report.out, /^where the time went, ready to merged, over \d+ items/m);
  assert.match(report.out, /codex \$0\.00 and \d+ tokens/);
  t.diagnostic(`steps: ${timed.map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)} s`).join('; ')}`);
  t.diagnostic(`report:\n${report.out}`);
});
