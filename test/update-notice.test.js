// What a person sees of a new version: the line of the terminal, `update` in the state, a line on the page,
// and that a one-shot command or a hub's reading never goes to the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { cachePath } from '../src/update/check.js';
import { install, layout } from '../src/update/install.js';
import { NOTHING, receive } from '../src/web/model/live.js';
import { header } from '../src/web/views/header.js';
import { textOf } from './web/fake-dom.js';
import { workplace } from './places.js';
import { branch, short } from './update-places.js';

const LATER = 'f'.repeat(40);

// A git that writes down every ls-remote it is asked and fails, so a test can say none was made.
function watchedGit(top) {
  const bin = join(top, 'gitbin');
  const log = join(top, 'ls-remote.log');
  mkdirSync(bin);
  writeFileSync(log, '');
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do [ "$a" = ls-remote ] && echo "$*" >> "${log}"; done\nexit 128\n`);
  chmodSync(join(bin, 'git'), 0o755);
  return { path: `${bin}:${process.env.PATH}`, asked: () => readFileSync(log, 'utf8').trim() };
}

/**
 * runline installed from a local main into the home of the test, run from its folder as ~/.runline/current
 * would run it: only such a copy (with REVISION) is told main moved. `cache`: the kept answer, fresh.
 */
async function setup(t, { cache = LATER } = {}) {
  const w = workplace(t);
  const git = watchedGit(w.top);
  const main = branch(w.top);
  const installed = await install({ home: w.home, source: main.source });
  if (cache) writeFileSync(cachePath(w.home), JSON.stringify({ checkedAt: Date.now(), latest: cache }));
  const bin = join(installed.dir, 'bin/runline.js');
  const root = w.folder('work');
  writeFileSync(join(root, 'runline.needs.md'), '- [ ] Choose a colour\n');
  const env = { PATH: git.path, HOME: w.home, USERPROFILE: w.home, RUNLINE_SOURCE: main.source };
  const run = (args, more = {}) => spawnSync(process.execPath, [bin, ...args], { cwd: root, env: { ...env, ...more }, encoding: 'utf8', timeout: 30_000 });
  const current = installed.name;
  return { ...w, ...git, main, bin, root, env, run, current, line: `runline ${short(LATER)} is on main (this is ${current}). runline update\n` };
}

test('--json carries the notice, and the cache is only read: git is never asked', async (t) => {
  const p = await setup(t);
  writeFileSync(cachePath(p.home), JSON.stringify({ checkedAt: 1, latest: LATER }));
  const got = p.run(['--json']);
  assert.deepEqual([got.status, got.stderr], [0, '']);
  assert.deepEqual(JSON.parse(got.stdout).update, { current: p.current, latest: short(LATER) });
  assert.equal(p.asked(), '');
});

test('--json has no update when main has not moved, when it is off, with no cache, or from a clone', async (t) => {
  const p = await setup(t);
  assert.equal('update' in JSON.parse(p.run(['--json'], { RUNLINE_UPDATE_CHECK: 'off' }).stdout), false);
  const clone = spawnSync(process.execPath, [join(import.meta.dirname, '../bin/runline.js'), '--json'], { cwd: p.root, env: p.env, encoding: 'utf8', timeout: 30_000 });
  assert.equal('update' in JSON.parse(clone.stdout), false, 'a clone is not told');
  writeFileSync(cachePath(p.home), JSON.stringify({ checkedAt: Date.now(), latest: p.main.commits[0] }));
  assert.equal('update' in JSON.parse(p.run(['--json']).stdout), false);
  const none = await setup(t, { cache: null });
  assert.equal('update' in JSON.parse(none.run(['--json']).stdout), false);
  assert.equal(p.asked() + none.asked(), '');
});

test('--json --metrics never reads the cache and never asks', async (t) => {
  const p = await setup(t);
  const got = p.run(['--json', '--metrics', '--root', p.root]);
  assert.deepEqual([got.status, got.stderr], [0, '']);
  assert.equal(got.stdout.includes(short(LATER)), false);
  assert.equal(p.asked(), '');
});

test('--help and --version say nothing of versions', async (t) => {
  const p = await setup(t);
  for (const args of [['--help'], ['--version']]) assert.equal(p.run(args).stderr, '', args[0]);
  assert.equal(p.asked(), '');
});

test('runline work, one-shot: the line is said once on the terminal, read from the cache', async (t) => {
  const p = await setup(t);
  writeFileSync(cachePath(p.home), JSON.stringify({ checkedAt: 1, latest: LATER }));
  const got = p.run(['work', 'check']);
  assert.ok(got.stderr.startsWith(p.line), got.stderr);
  assert.equal(got.stderr.split(p.line).length, 2);
  assert.equal(p.asked(), '');
  assert.equal(p.run(['work', 'check'], { RUNLINE_UPDATE_CHECK: 'off' }).stderr.includes('is on main'), false);
});

/** A page of runline, started as a person does; gives what it said and the first state event of its stream. */
async function page(t, p, more = {}) {
  const child = spawn(process.execPath, [p.bin, '--no-open', '--port', '0'], { cwd: p.root, env: { ...p.env, ...more }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  while (!/token=[\w-]{43}/.test(out)) await once(child.stdout, 'data');
  const address = out.match(/http:\S+/)[0];
  const ask = (url, headers = {}) => new Promise((resolve, reject) => request(url, { headers, agent: false }, resolve).on('error', reject).end());
  const opened = await ask(address);
  opened.resume();
  const cookie = opened.headers['set-cookie'][0].split(';')[0];
  const stream = await ask(new URL('../api/stream', new URL(opened.headers.location, address)), { cookie });
  t.after(() => stream.destroy());
  let text = '';
  for await (const part of stream) if (/\n\n/.test(text += part)) break;
  const [, data] = text.match(/^event: state\ndata: (.*)$/m);
  return { state: JSON.parse(data), said: () => err };
}

test('the page server says the line at the start, and its state carries the notice', async (t) => {
  const p = await setup(t);
  const got = await page(t, p, { RUNLINE_UPDATE_CHECK: 'off' });
  assert.equal(got.state.update, null, 'off: no notice');
  const on = await page(t, p);
  assert.deepEqual([on.state.update.current, on.state.update.latest], [p.current, short(LATER)]);
  assert.ok(on.said().startsWith(p.line), on.said());
  assert.equal(p.asked(), '', 'the kept answer is fresh: nothing is asked');
});

test('a page server run from an install asks in the background, installs the new head of main and says to restart', async (t) => {
  const p = await setup(t, { cache: null });
  const next = p.main.commit();
  const first = await page(t, p, { PATH: process.env.PATH });
  assert.equal(first.state.update, null, 'the start does not wait for the network');
  const said = `runline ${short(next)} is on main and installed: restart to run it\n`;
  for (let i = 0; i < 200 && !first.said(); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.equal(first.said(), said);
  assert.equal(readlinkSync(layout(p.home).current), `versions/${short(next)}`);
  assert.equal(JSON.parse(readFileSync(cachePath(p.home), 'utf8')).latest, next);
  const second = await page(t, p, { PATH: process.env.PATH });
  assert.deepEqual([second.state.update.current, second.state.update.latest], [p.current, short(next)]);
});

test('a failing check never stops the server and is said in one line', async (t) => {
  const p = await setup(t, { cache: null });
  const got = await page(t, p, { RUNLINE_SOURCE: join(p.top, 'missing.git'), PATH: process.env.PATH });
  for (let i = 0; i < 100 && !got.said(); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.match(got.said(), /^the check for a new version failed: .*\n$/);
  assert.equal(existsSync(cachePath(p.home)), true);
});

test('RUNLINE_UPDATE_CHECK=off: the server asks nothing, installs nothing and says nothing', async (t) => {
  const p = await setup(t, { cache: null });
  p.main.commit();
  const got = await page(t, p, { RUNLINE_UPDATE_CHECK: 'off', PATH: process.env.PATH });
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual([got.said(), got.state.update, existsSync(cachePath(p.home)), readlinkSync(layout(p.home).current)], ['', null, false, `versions/${p.current}`]);
});

test('the page says it in its top line, and only when main moved', () => {
  const NOW = 1_800_000_000_000;
  const top = (update) => textOf(header({ title: 'harbour', status: 'live', readAt: NOW, now: NOW, bad: [], update }));
  assert.match(top({ current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' }), /runline bbbbbbbbbbbb is on main \(this is aaaaaaaaaaaa\): restart runline to run it, it is installed/);
  assert.doesNotMatch(top(null), /is on main/);
  assert.doesNotMatch(textOf(header({ title: null, status: 'live', readAt: null, now: NOW, bad: [] })), /is on main/);
});

test('the page knows the notice of each state it receives, and forgets it when the server stops sending it', () => {
  const state = { now: 5 };
  const news = { current: 'aaaaaaaaaaaa', latest: 'bbbbbbbbbbbb' };
  const one = receive(NOTHING, 'state', { schema: 1, rev: 0, pending: [], update: news, state }, 1);
  assert.deepEqual(one.update, news);
  assert.equal(receive(one, 'state', { schema: 1, rev: 1, pending: [], update: null, state }, 2).update, null);
  assert.equal(receive(one, 'state', { schema: 1, rev: 1, pending: [], state }, 2).update, null);
});
