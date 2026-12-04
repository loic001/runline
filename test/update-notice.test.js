// What a person sees of a new version: the line of the terminal, `update` in the state, a line on the page,
// and that a one-shot command or a hub's reading never goes to the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { cachePath, currentVersion } from '../src/update/check.js';
import { NOTHING, receive } from '../src/web/model/live.js';
import { header } from '../src/web/views/header.js';
import { textOf } from './web/fake-dom.js';
import { workplace } from './places.js';
import { release } from './update-places.js';

const BIN = join(import.meta.dirname, '../bin/runline.js');
const CURRENT = currentVersion();
const LINE = `runline 9.9.9 is out (this is ${CURRENT}). runline update\n`;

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

function setup(t, cache = { checkedAt: 1, latest: '9.9.9' }) {
  const w = workplace(t);
  const git = watchedGit(w.top);
  if (cache) {
    mkdirSync(join(w.home, '.runline'));
    writeFileSync(cachePath(w.home), JSON.stringify(cache));
  }
  const root = w.folder('work');
  writeFileSync(join(root, 'runline.needs.md'), '- [ ] Choose a colour\n');
  const env = { PATH: git.path, HOME: w.home, USERPROFILE: w.home };
  const run = (args, more = {}) => spawnSync(process.execPath, [BIN, ...args], { cwd: root, env: { ...env, ...more }, encoding: 'utf8', timeout: 30_000 });
  return { ...w, ...git, root, env, run };
}

test('--json carries the notice, and a stale cache is only read: git is never asked', (t) => {
  const p = setup(t);
  const got = p.run(['--json']);
  assert.deepEqual([got.status, got.stderr], [0, '']);
  assert.deepEqual(JSON.parse(got.stdout).update, { current: CURRENT, latest: '9.9.9' });
  assert.equal(p.asked(), '');
});

test('--json has no update when nothing newer is known, when it is off, or with no cache', (t) => {
  const p = setup(t, { checkedAt: 1, latest: CURRENT });
  assert.equal('update' in JSON.parse(p.run(['--json']).stdout), false);
  assert.equal('update' in JSON.parse(setup(t, null).run(['--json']).stdout), false);
  assert.equal('update' in JSON.parse(setup(t).run(['--json'], { RUNLINE_UPDATE_CHECK: 'off' }).stdout), false);
});

test('--json --metrics never reads the cache and never asks', (t) => {
  const p = setup(t);
  const got = p.run(['--json', '--metrics', '--root', p.root]);
  assert.deepEqual([got.status, got.stderr], [0, '']);
  assert.equal(got.stdout.includes('9.9.9'), false);
  assert.equal(p.asked(), '');
});

test('--help and --version say nothing of versions', (t) => {
  const p = setup(t);
  for (const args of [['--help'], ['--version']]) assert.equal(p.run(args).stderr, '', args[0]);
  assert.equal(p.asked(), '');
});

test('runline work, one-shot: the line is said once on the terminal, read from the cache', (t) => {
  const p = setup(t);
  const got = p.run(['work', 'check']);
  assert.ok(got.stderr.startsWith(LINE), got.stderr);
  assert.equal(got.stderr.split(LINE).length, 2);
  assert.equal(p.asked(), '');
  assert.equal(p.run(['work', 'check'], { RUNLINE_UPDATE_CHECK: 'off' }).stderr.includes('is out'), false);
});

/** A page of runline, started as a person does; gives what it said and the first state event of its stream. */
async function page(t, p, more = {}) {
  const child = spawn(process.execPath, [BIN, '--no-open', '--port', '0'], { cwd: p.root, env: { ...p.env, ...more }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  const p = setup(t);
  const got = await page(t, p);
  assert.deepEqual(got.state.update, { current: CURRENT, latest: '9.9.9' });
  assert.equal(got.said(), LINE);
});

test('a page server asks in the background when the day is over, says it once, and shows it to the next page', async (t) => {
  const w = workplace(t);
  const { source } = release(w.top, ['0.0.1', '9.9.9']);
  const p = setup(t, null);
  const first = await page(t, p, { RUNLINE_SOURCE: source, PATH: process.env.PATH });
  assert.equal(first.state.update, null, 'the start does not wait for the network');
  for (let i = 0; i < 100 && !first.said(); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.equal(first.said(), LINE);
  assert.equal(JSON.parse(readFileSync(cachePath(p.home), 'utf8')).latest, '9.9.9');
  const second = await page(t, p, { RUNLINE_SOURCE: source, PATH: process.env.PATH });
  assert.deepEqual(second.state.update, { current: CURRENT, latest: '9.9.9' });
});

test('a failing check never stops the server and is said in one line', async (t) => {
  const p = setup(t, null);
  const got = await page(t, p, { RUNLINE_SOURCE: join(p.top, 'missing.git'), PATH: process.env.PATH });
  for (let i = 0; i < 100 && !got.said(); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.match(got.said(), /^the check for a new version failed: .*\n$/);
  assert.equal(existsSync(cachePath(p.home)), true);
});

test('RUNLINE_UPDATE_CHECK=off: the server asks nothing and says nothing', async (t) => {
  const p = setup(t, null);
  const got = await page(t, p, { RUNLINE_UPDATE_CHECK: 'off' });
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual([got.said(), got.state.update, p.asked(), existsSync(cachePath(p.home))], ['', null, '', false]);
});

test('the page says it in its top line, and only when a newer version is out', () => {
  const NOW = 1_800_000_000_000;
  const top = (update) => textOf(header({ title: 'harbour', status: 'live', readAt: NOW, now: NOW, bad: [], update }));
  assert.match(top({ current: '0.1.0', latest: '0.2.0' }), /runline 0\.2\.0 is out \(this is 0\.1\.0\)\. Run runline update/);
  assert.doesNotMatch(top(null), /is out/);
  assert.doesNotMatch(textOf(header({ title: null, status: 'live', readAt: null, now: NOW, bad: [] })), /is out/);
});

test('the page knows the notice of each state it receives, and forgets it when the server stops sending it', () => {
  const state = { now: 5 };
  const news = { current: '0.1.0', latest: '0.2.0' };
  const one = receive(NOTHING, 'state', { schema: 1, rev: 0, pending: [], update: news, state }, 1);
  assert.deepEqual(one.update, news);
  assert.equal(receive(one, 'state', { schema: 1, rev: 1, pending: [], update: null, state }, 2).update, null);
  assert.equal(receive(one, 'state', { schema: 1, rev: 1, pending: [], state }, 2).update, null);
});
