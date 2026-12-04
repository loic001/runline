import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readArgs } from '../src/cli/args.js';
import { opener } from '../src/cli/open.js';
import { workplace } from './places.js';

const ROOT = join(import.meta.dirname, '..');
const BIN = join(ROOT, 'bin/runline.js');
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
// A page that starts asks for a new version in the background: not in a test.
const env = (home) => ({ PATH: process.env.PATH, HOME: home, USERPROFILE: home, RUNLINE_UPDATE_CHECK: 'off' });

test('options', () => {
  const plain = { demo: false, json: false, metrics: false, open: true, port: null, readOnly: false, hosts: null, root: null, projects: null, plans: 'pstack', timeoutMs: null, help: false, version: false };
  assert.deepEqual(readArgs([]), plain);
  assert.deepEqual(readArgs(['--demo', '--port', '5000', '--no-open']), { ...plain, demo: true, port: 5000, open: false });
  assert.deepEqual(readArgs(['--json', '--port=0']), { ...plain, json: true, port: 0 });
  assert.deepEqual(readArgs(['--read-only']), { ...plain, readOnly: true });
  assert.deepEqual(readArgs(['--projects', 'runline.projects.json']), { ...plain, projects: 'runline.projects.json' });
  assert.equal(readArgs(['--plans', 'superpowers']).plans, 'superpowers');
  assert.equal(readArgs(['--plans=all']).plans, 'all');
  assert.equal(readArgs(['--read-timeout', '90']).timeoutMs, 90_000);
  assert.deepEqual([readArgs(['--help']).help, readArgs(['-h']).help, readArgs(['--version']).version], [true, true, true]);
});

test('what cannot be understood is refused with its reason', () => {
  for (const [args, why] of [[['--plans', 'jira'], /--plans takes pstack, superpowers, all, not jira/], [['--plans', ''], /--plans/], [['--read-timeout', '0'], /--read-timeout takes seconds, 1 to 3600, not 0/], [['--read-timeout', '2.5'], /--read-timeout/], [['--read-timeout', '3601'], /--read-timeout/], [['--read-timeout', ''], /--read-timeout/], [['--port', 'x'], /port/], [['--port', '80'], /port/], [['--port', '65536'], /port/], [['--port', '5000.5'], /port/], [['--port', '0x1000'], /port/], [['--port'], /port/], [['--host', '0.0.0.0'], /--host/], [['--nothing'], /--nothing/], [['folder'], /folder/], [['--demo=yes'], /--demo/]]) {
    assert.throws(() => readArgs(args), why, args.join(' '));
  }
});

test('the browser is opened without a shell', () => {
  const url = 'http://127.0.0.1:5000/?token=x';
  assert.deepEqual(opener('darwin', url), ['open', [url]]);
  assert.deepEqual(opener('linux', url), ['xdg-open', [url]]);
  assert.deepEqual(opener('win32', url), ['rundll32', ['url.dll,FileProtocolHandler', url]]);
});

test('--help and --version', () => {
  const help = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  for (const name of ['--demo', '--port', '--no-open', '--json', '--read-only', '--hosts', '--root', '--metrics', '--plans', '--read-timeout', 'runline.answers.md']) assert.ok(help.stdout.includes(name), name);
  assert.deepEqual([help.status, help.stderr], [0, '']);
  assert.equal(spawnSync(process.execPath, [BIN, '--version'], { encoding: 'utf8' }).stdout, `${PACKAGE.version}\n`);
});

test('a wrong option ends with 2 and one short message', () => {
  const got = spawnSync(process.execPath, [BIN, '--nothing'], { encoding: 'utf8' });
  assert.deepEqual([got.status, got.stdout], [2, '']);
  assert.match(got.stderr, /--nothing/);
  assert.doesNotMatch(got.stderr, /\n\s+at /);
});

test('--json prints the state of the folder once, and leaves', (t) => {
  const { folder, home } = workplace(t);
  const root = folder('work');
  writeFileSync(join(root, 'runline.needs.md'), '- [ ] Choose a colour\n');
  const got = spawnSync(process.execPath, [BIN, '--json'], { cwd: root, env: env(home), encoding: 'utf8', timeout: 20_000 });
  assert.equal(got.stderr, '');
  const state = JSON.parse(got.stdout);
  assert.deepEqual([state.schema, state.needs[0].title], [1, 'Choose a colour']);
  assert.equal(got.status, 0);
});

test('machines: options, and what a hub reads of this one', (t) => {
  assert.deepEqual([readArgs(['--json', '--metrics', '--root', '/srv/app']).root, readArgs(['--hosts', 'h.json']).hosts], ['/srv/app', 'h.json']);
  assert.throws(() => readArgs(['--metrics']), /--metrics goes with --json/);
  assert.throws(() => readArgs(['--root=']), /--root needs a path/);
  const { folder, home } = workplace(t);
  const root = folder('work');
  writeFileSync(join(root, 'runline.needs.md'), '- [ ] Choose a colour\n');
  // Given by --root, and a hosts file there is never read: no machine asks a third one.
  writeFileSync(join(root, 'runline.hosts.json'), '[{"name":"loop","ssh":"x@y","root":"/","runline":"/r.js"}]');
  const got = spawnSync(process.execPath, [BIN, '--json', '--metrics', '--root', root], { cwd: home, env: env(home), encoding: 'utf8', timeout: 20_000 });
  assert.deepEqual([got.status, got.stderr], [0, '']);
  const answer = JSON.parse(got.stdout);
  assert.deepEqual([answer.schema, answer.kind, typeof answer.now], [1, 'machine', 'number']);
  for (const key of ['hostname', 'cores', 'load', 'ram', 'disk', 'uptime', 'readAt']) assert.ok(answer.metrics[key] !== null && answer.metrics[key] !== undefined, key);
  assert.deepEqual(answer.snapshots.find((x) => x.source.id === 'needs').needs.map((n) => n.title), ['Choose a colour']);
  assert.equal(got.stdout.trim().split('\n').length, 1);
});

test('machines and projects: --projects with --hosts, and a hub reads the projects of the other machine', (t) => {
  assert.deepEqual(readArgs(['--hosts', 'h.json', '--projects', 'p.json']), { ...readArgs([]), hosts: 'h.json', projects: 'p.json' });
  assert.throws(() => readArgs(['--projects=']), /--projects needs a path/);
  const { folder, home } = workplace(t);
  const root = folder('work');
  writeFileSync(join(root, 'runline.needs.md'), '- [ ] Choose a colour\n');
  writeFileSync(join(root, 'runline.projects.json'), '{"projects":[{"id":"harbour","path":"."}]}');
  const got = spawnSync(process.execPath, [BIN, '--json', '--metrics', '--root', root], { cwd: home, env: env(home), encoding: 'utf8', timeout: 20_000 });
  assert.deepEqual([got.status, got.stderr], [0, '']);
  const needs = JSON.parse(got.stdout).snapshots.find((x) => x.source.id === 'needs');
  assert.deepEqual([needs.source.project, needs.needs.map((n) => [n.title, n.project])], ['harbour', [['Choose a colour', 'harbour']]]);
});

test('a hosts file that cannot be read stops runline with its reason, before any server', (t) => {
  const { folder, home } = workplace(t);
  const root = folder('work');
  writeFileSync(join(root, 'runline.hosts.json'), '[{"name":"forge","ssh":"ubuntu@forge; reboot","root":"/srv","runline":"/r.js"}]');
  const bad = spawnSync(process.execPath, [BIN, '--no-open', '--port', '0'], { cwd: root, env: env(home), encoding: 'utf8', timeout: 20_000 });
  assert.deepEqual([bad.status, bad.stdout], [2, '']);
  assert.match(bad.stderr, /runline\.hosts\.json: forge: ssh takes user@host/);
  const missing = spawnSync(process.execPath, [BIN, '--no-open', '--port', '0', '--hosts', join(root, 'none.json')], { cwd: root, env: env(home), encoding: 'utf8', timeout: 20_000 });
  assert.deepEqual([missing.status, missing.stderr], [2, '--hosts cannot be read (ENOENT)\n']);
});

test('--json output of any size reaches a pipe whole, with --demo too', () => {
  const got = spawnSync(process.execPath, [BIN, '--json', '--demo'], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(JSON.parse(got.stdout).agents.length, 15, 'the 13 agents of the demo and the 2 of its work');
});

test('--demo serves the page at the address it prints, and stops on a signal', async (t) => {
  const { folder, home } = workplace(t);
  const child = spawn(process.execPath, [BIN, '--demo', '--no-open', '--port', '0'], { cwd: folder('work'), env: env(home), stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let text = '';
  child.stdout.on('data', (d) => { text += d; });
  while (!/token=[\w-]{43}/.test(text)) await once(child.stdout, 'data');
  const address = text.match(/http:\S+/)[0];
  const get = (url, headers = {}) => new Promise((resolve, reject) => request(url, { headers, agent: false }, (res) => { res.resume(); resolve(res); }).on('error', reject).end());
  const opened = await get(address);
  const cookie = opened.headers['set-cookie'][0].split(';')[0];
  const at = new URL(opened.headers.location, address);
  const page = await get(at, { cookie });
  assert.deepEqual([page.statusCode, page.headers['content-type']], [200, 'text/html; charset=utf-8']);
  assert.equal((await get(new URL('../core/index.js', at), { cookie })).statusCode, 200);
  const token = await get(new URL('../api/token', at), { cookie });
  assert.equal(token.statusCode, 200); // the demo is never written to
  const stream = await get(new URL('../api/stream', at), { cookie });
  stream.on('error', () => {});
  child.kill('SIGINT');
  assert.deepEqual(await once(child, 'exit'), [0, null]);
});

async function tokenOf(t, args) {
  const { folder, home } = workplace(t);
  const child = spawn(process.execPath, [BIN, '--no-open', '--port', '0', ...args], { cwd: folder('work'), env: env(home), stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let text = '';
  child.stdout.on('data', (d) => { text += d; });
  while (!/token=[\w-]{43}/.test(text)) await once(child.stdout, 'data');
  const address = text.match(/http:\S+/)[0];
  const ask = (url, headers = {}) => new Promise((resolve, reject) => request(url, { headers, agent: false }, async (res) => {
    let body = '';
    for await (const part of res) body += part;
    resolve({ res, body });
  }).on('error', reject).end());
  const { res } = await ask(address);
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  return JSON.parse((await ask(new URL('../api/token', new URL(res.headers.location, address)), { cookie })).body).token;
}

test('answers can be written, but not with --read-only nor --demo', async (t) => {
  assert.match(await tokenOf(t, []), /^[\w-]{43}$/);
  assert.equal(await tokenOf(t, ['--read-only']), null);
  assert.equal(await tokenOf(t, ['--demo']), null);
});

test('a port already in use is told in one line', async (t) => {
  const { createServer } = await import('node:http');
  const other = createServer().listen(0, '127.0.0.1');
  t.after(() => other.close());
  await once(other, 'listening');
  const child = spawn(process.execPath, [BIN, '--demo', '--no-open', '--port', String(other.address().port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  child.stderr.on('data', (d) => { text += d; });
  const [code] = await once(child, 'close');
  assert.equal(code, 1);
  assert.match(text, /^Port \d+ is already in use\..*\n$/);
});

test('the package gives the command and all its files', () => {
  assert.deepEqual(PACKAGE.bin, { runline: 'bin/runline.js' });
  assert.deepEqual(PACKAGE.files, ['bin', 'src']);
  assert.match(readFileSync(BIN, 'utf8'), /^#!\/usr\/bin\/env node\n/);
  assert.equal(PACKAGE.dependencies, undefined);
});
