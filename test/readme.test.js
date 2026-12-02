// The example of the README is run as it is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { start } from '../src/start.js';
import { workplace } from './places.js';

const ROOT = join(import.meta.dirname, '..');
const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
const blocks = new Map([...README.matchAll(/```js\n\/\/ (\S+)\n([^]*?)```/g)].map(([, name, code]) => [name, code]));

test('an adapter written outside is checked by the kit and shown by the server', async (t) => {
  const { folder, home } = workplace(t);
  const mine = folder('mine');
  mkdirSync(join(mine, 'node_modules'));
  symlinkSync(ROOT, join(mine, 'node_modules/runline'));
  assert.deepEqual([...blocks.keys()], ['jobs.js', 'jobs.test.js', 'runline.js']);
  for (const [name, code] of blocks) writeFileSync(join(mine, name), code);
  writeFileSync(join(mine, 'package.json'), '{"type":"module"}');

  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const kit = spawnSync(process.execPath, ['--test', 'jobs.test.js'], { cwd: mine, env, encoding: 'utf8', timeout: 20_000 });
  assert.equal(kit.status, 0, kit.stdout);
  assert.match(kit.stdout, /pass 13/);

  const work = folder('work');
  writeFileSync(join(work, 'jobs.json'), '[{"name":"paint","state":"done","at":1800000000000}]');
  const child = spawn(process.execPath, [join(mine, 'runline.js')], { cwd: work, env: { PATH: env.PATH, HOME: home }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  let text = '';
  child.stdout.on('data', (d) => { text += d; });
  while (!/token=[\w-]{43}/.test(text)) await once(child.stdout, 'data');
  const address = new URL(text.match(/http:\S+/)[0]);
  const ask = (path, headers = {}) => new Promise((resolve, reject) => request(new URL(path, address), { headers, agent: false }, resolve).on('error', reject).end());
  const { location, 'set-cookie': [given] } = (await ask(address)).headers;
  const cookie = given.split(';')[0];
  const stream = await ask(location.replace('web/', 'api/stream'), { cookie });
  stream.on('error', () => {});
  let told = '';
  for await (const part of stream) if ((told += part).includes('"label":"paint"')) break;
  assert.match(told, /"label":"paint"/);
  assert.equal((await ask(location, { cookie })).statusCode, 200);
});

test('two adapters of one name are refused', async () => {
  const one = { id: 'acme', label: 'A', detect: () => false, read: async () => ({}) };
  await assert.rejects(start({ adapters: [one, one], print: () => {} }), /two adapters are called acme/);
});

test('the README tells what is read, every state and every key', () => {
  for (const word of ['best effort', '~/.claude/projects', 'runline --demo', 'done', 'partial', 'blocked', 'cut', 'quiet', 'unknown', 'ended', 'Esc', 'runline.answers.md', '--read-only', 'Apply']) assert.ok(README.includes(word), word);
});
