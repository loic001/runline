// The newcomer's path, as README.md and docs/work.md tell it: in a fresh clone of the demo project
// harbour, `runline work init` then `runline work local`, with its scripted agent, takes every task
// that does not wait for a person to merged and through dev and staging; once maya approves through
// her key, `runline work local` again takes production. No file is edited by hand. It runs the real
// command, real git, the demo's real stages (local services on free ports), and takes minutes, so it
// runs only when RUNLINE_DEMO names a checkout of the demo:
//   RUNLINE_DEMO=../runline-demo node --test test/work/newcomer.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

test('the newcomer\'s path: init then local on a fresh clone of harbour merges every task for agents and takes it through the stages', { skip: DEMO ? false : 'RUNLINE_DEMO names no demo checkout', timeout: 40 * 60_000 }, async (t) => {
  const top = mkdtempSync(join(tmpdir(), 'runline-newcomer-'));
  const remote = join(top, 'harbour.git');
  const harbour = join(top, 'harbour');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  // the demo is only read: a bare copy stands for the remote a newcomer clones
  git(top, 'clone', '-q', '--bare', DEMO, remote);
  git(top, 'clone', '-q', remote, harbour);
  const env = {
    // each stage runs in a checkout of its own: ENVS_DIR puts the three services' folders in one place
    ...process.env, DEPLOY_TOKEN: 'harbour-local', SCRIPTED_MS: '300', SLOW: '0', ENVS_DIR: join(top, 'envs'),
    PORT_DEV: String(await freePort()), PORT_STAGING: String(await freePort()), PORT_PRODUCTION: String(await freePort()),
  };
  t.after(() => {
    execFileSync(join(harbour, 'deploy/stop.sh'), ['all'], { cwd: harbour, env, stdio: 'ignore' });
    rmSync(localFolder(harbour), { recursive: true, force: true });
    rmSync(top, { recursive: true, force: true });
  });

  const init = await runline(['work', 'init'], { cwd: harbour, env });
  assert.equal(init.code, 0, init.out);
  assert.match(init.out, /^Wrote \.runline\/fleet\.yaml: this machine alone, .*, the coordinator, 2 agents at once on the account main\.$/m);

  const first = await runline(['work', 'local'], { cwd: harbour, env });
  t.diagnostic(`runline work local, first run: ${(first.ms / 1000).toFixed(0)} s`);
  assert.equal(first.code, 0, first.out);
  const head = git(remote, 'rev-parse', 'integ/main');
  const open = PLANS.flatMap((plan) => git(remote, 'show', `integ/main:openspec/changes/${plan}/tasks.md`).split('\n').filter((line) => line.startsWith('- [ ] ')).map((line) => `${plan} ${line.split(' ')[3]}`));
  assert.deepEqual(open, ['booking-flow 4.1', 'booking-flow 4.2', 'service-surface 2.4', 'service-surface 2.5'], 'only the tasks of maya and those after them are open');
  const live = (stage) => readFileSync(join(env.ENVS_DIR, stage, 'history'), 'utf8').trim().split('\n').at(-1);
  assert.deepEqual([live('dev'), live('staging')], [head, head], 'dev and staging serve the head of integ/main');
  assert.equal(existsSync(join(env.ENVS_DIR, 'production/history')), false, 'nothing reaches production before maya approves');
  assert.match(first.out, /^integ\/main was not on the remote: made from its default branch at [0-9a-f]{12}; finished work is merged there$/m);
  assert.match(first.out, /^merged +harbour\/berth-inventory\/1\.1 as [0-9a-f]{12}$/m);
  assert.match(first.out, new RegExp(`^ +runline work ctl approve --project harbour --stage production --commit ${head}$`, 'm'));
  assert.match(first.out, /^29 tasks merged in /m);

  // maya's key forces `runline work ctl --as maya`; sshd gives what she asked in SSH_ORIGINAL_COMMAND
  const approve = await runline(['work', 'ctl', '--as', 'maya'], { cwd: harbour, env: { ...env, SSH_ORIGINAL_COMMAND: `runline work ctl approve --project harbour --stage production --commit ${head}` } });
  assert.match(approve.out, /stays queued and is applied when it runs/);
  const second = await runline(['work', 'local'], { cwd: harbour, env });
  t.diagnostic(`runline work local, after the approval: ${(second.ms / 1000).toFixed(0)} s`);
  assert.equal(second.code, 0, second.out);
  assert.equal(live('production'), head);
  assert.match(second.out, new RegExp(`^live +${head.slice(0, 12)} in production$`, 'm'));

  assert.equal(git(harbour, 'status', '--porcelain', '--untracked-files=no'), '', 'no tracked file of the clone was changed');
});
